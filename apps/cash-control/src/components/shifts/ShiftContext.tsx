"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import {
  canCloseShift,
  getShiftResponsible,
  validateShiftOpening,
} from "@/lib/shifts";
import type { BankAccountBalance, CashBalance } from "@/types/balance";
import type { CloseShiftInput, Shift } from "@/types/shift";

type ShiftContextValue = {
  currentShift: Shift | null;
  shifts: Shift[];
  getCurrentShift: () => Shift | null;
  getShiftById: (id: string) => Shift | undefined;
  isShiftOpen: () => boolean;
  canCloseCurrentShift: () => boolean;
  canStartShift: () => boolean;
  resetShifts: () => void;
  refreshShifts: () => Promise<void>;
  startShift: (input: {
    cash: CashBalance;
    banks: BankAccountBalance[];
    pin?: string;
  }) => Promise<{
    success: boolean;
    shift?: Shift;
    error?: string;
  }>;
  closeCurrentShift: (input: CloseShiftInput) => Promise<{
    success: boolean;
    shift?: Shift;
    error?: string;
  }>;
};

const ShiftContext = createContext<ShiftContextValue | null>(null);

export function ShiftProvider({ children }: { children: ReactNode }) {
  const { participants, authenticatedUser, refreshSessionData } =
    useMockSession();
  const terminalSession = useTerminalSession();
  const [storedShifts, setStoredShifts] = useState<Shift[]>([]);
  const [v2OpeningBalancesByShift, setV2OpeningBalancesByShift] = useState<
    Record<string, Shift["openingBalances"]>
  >({});

  const refreshShifts = useCallback(async () => {
    try {
      const res = await v2Client.getShifts();
      if (res.ok && Array.isArray(res.data)) {
        setStoredShifts(res.data);
      }
    } catch (e) {
      console.error("Error cargando historial de turnos V2:", e);
    }
  }, []);

  const authUserId = authenticatedUser?.userId ?? null;
  const activeBusinessId = terminalSession.businessId ?? null;

  useEffect(() => {
    if (!authUserId && !activeBusinessId) {
      setStoredShifts([]);
      return;
    }
    void refreshShifts();
  }, [authUserId, activeBusinessId, refreshShifts]);

  const responsible = getShiftResponsible(participants);

  // Aislamiento V2: si la estación V2 está resuelta, el estado del turno abierto
  // se rige estrictamente por PostgreSQL V2 (TerminalSessionContext), evitando
  // contaminación con turnos abiertos legados de Supabase Cloud.
  const isV2Active = Boolean(
    terminalSession.businessId && terminalSession.workstationId,
  );

  const shifts = useMemo(() => {
    if (isV2Active) {
      const closedLegacyShifts = storedShifts.filter(
        (shift) => shift.status !== "open",
      );

      if (terminalSession.hasOpenShift && terminalSession.shiftId) {
        const v2OpenShift: Shift = {
          id: terminalSession.shiftId,
          folio: terminalSession.shiftFolio || "TURNO-ACTIVO",
          status: "open",
          openedAt: terminalSession.shiftOpenedAt || new Date().toISOString(),
          responsibleUserId:
            responsible?.userId ?? terminalSession.operatorMemberId ?? "",
          responsibleUserName:
            responsible?.userName ?? terminalSession.operatorName ?? "",
          openingBalances: v2OpeningBalancesByShift[
            terminalSession.shiftId
          ] ?? {
            cashPhysical: 0,
            cashReserved: 0,
            banks: [],
          },
        };
        return [v2OpenShift, ...closedLegacyShifts];
      }

      return closedLegacyShifts;
    }

    return storedShifts.map((shift) =>
      shift.status === "open"
        ? {
            ...shift,
            responsibleUserId: responsible?.userId ?? "",
            responsibleUserName: responsible?.userName ?? "",
          }
        : shift,
    );
  }, [
    isV2Active,
    storedShifts,
    terminalSession.hasOpenShift,
    terminalSession.shiftId,
    terminalSession.shiftFolio,
    terminalSession.shiftOpenedAt,
    terminalSession.operatorMemberId,
    terminalSession.operatorName,
    responsible?.userId,
    responsible?.userName,
    v2OpeningBalancesByShift,
  ]);

  const currentShift = shifts.find((shift) => shift.status === "open") ?? null;
  const closedIds = useRef(new Set<string>());
  const latest = useRef({
    currentShift,
    authenticatedUser,
    participants,
    shifts,
    hasOpenV2Shift: terminalSession.hasOpenShift,
  });
  latest.current = {
    currentShift,
    authenticatedUser,
    participants,
    shifts,
    hasOpenV2Shift: terminalSession.hasOpenShift,
  };

  function canStartShift() {
    const current = latest.current;
    return (
      !current.currentShift &&
      !current.hasOpenV2Shift &&
      Boolean(current.authenticatedUser)
    );
  }

  async function startShift(input: {
    cash: CashBalance;
    banks: BankAccountBalance[];
    pin?: string;
  }) {
    if (!canStartShift())
      return {
        success: false,
        error:
          "Ya existe un turno abierto o no hay un operador autenticado en la terminal.",
      };
    const operator = latest.current.authenticatedUser;
    if (!operator)
      return { success: false, error: "No hay un operador autenticado." };
    const error = validateShiftOpening(input);
    if (error) return { success: false, error };

    const openingBalances: Shift["openingBalances"] = {
      cashPhysical: input.cash.physicalBalance,
      cashReserved: input.cash.reservedOperations.reduce(
        (sum, res) => sum + res.amount,
        0,
      ),
      banks: input.banks.map((b) => ({
        bankId: b.id,
        bankName: b.bankName,
        balance: b.realBalance,
      })),
    };

    try {
      // Resolver entidades de la estación V2 (PostgreSQL Local)
      let bId = terminalSession.businessId;
      let wId = terminalSession.workstationId;

      if (!bId || !wId) {
        const ownerRes = await v2Client.getOwnerSession();
        if (ownerRes.ok && ownerRes.data) {
          if (!bId) bId = ownerRes.data.businessId;
          if (!wId && ownerRes.data.defaultWorkstation) {
            wId = ownerRes.data.defaultWorkstation.id;
          }
        }
      }

      if (bId && wId) {
        const pin = input.pin?.trim() ?? "";
        if (!/^\d{4}$/.test(pin)) {
          return {
            success: false,
            error: "Ingresa tu PIN de 4 dígitos para confirmar la apertura.",
          };
        }

        const openRes = await terminalSession.openShift({
          businessId: bId,
          workstationId: wId,
          operatorMemberId: operator.userId,
          operatorName: operator.userName,
          pin,
        });

        if (!openRes.ok) {
          return {
            success: false,
            error: openRes.message || "No se pudo abrir el turno en V2.",
          };
        }

        const openedShift: Shift = {
          id: openRes.data.shift_id,
          folio: openRes.data.folio,
          status: "open",
          openedAt: new Date().toISOString(),
          responsibleUserId: operator.userId,
          responsibleUserName: operator.userName,
          openingBalances,
        };

        setV2OpeningBalancesByShift((prev) => ({
          ...prev,
          [openRes.data.shift_id]: openingBalances,
        }));

        await Promise.all([refreshSessionData(), refreshShifts()]);
        return { success: true, shift: openedShift };
      }

      return {
        success: false,
        error:
          "No se pudo identificar la estación de trabajo V2 activa. Inicia sesión nuevamente.",
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : "Error iniciando turno",
      };
    }
  }

  function resetShifts() {
    latest.current = { ...latest.current, currentShift: null, shifts: [] };
    closedIds.current.clear();
    setStoredShifts([]);
  }

  function canCloseCurrentShift() {
    const current = latest.current;
    return Boolean(
      current.currentShift &&
        !closedIds.current.has(current.currentShift.id) &&
        canCloseShift(
          current.currentShift,
          current.authenticatedUser?.userId,
          current.participants,
        ),
    );
  }

  async function closeCurrentShift(input: CloseShiftInput) {
    const { currentShift: activeShift, authenticatedUser: actor } =
      latest.current;
    if (
      !canCloseCurrentShift() ||
      !activeShift ||
      !actor ||
      activeShift.id !== input.shiftId
    ) {
      return {
        success: false,
        error:
          "Solo el responsable actual de un turno abierto puede confirmar su corte.",
      };
    }

    closedIds.current.add(activeShift.id);
    await refreshShifts();
    return {
      success: true,
      shift: {
        ...activeShift,
        status: "closed" as const,
        closedAt: new Date().toISOString(),
      },
    };
  }

  return (
    <ShiftContext.Provider
      value={{
        currentShift,
        shifts,
        getCurrentShift: () => latest.current.currentShift,
        getShiftById: (id) => shifts.find((shift) => shift.id === id),
        isShiftOpen: () => latest.current.currentShift?.status === "open",
        canStartShift,
        startShift,
        resetShifts,
        refreshShifts,
        canCloseCurrentShift,
        closeCurrentShift,
      }}
    >
      {children}
    </ShiftContext.Provider>
  );
}

export function useShift(): ShiftContextValue {
  const context = useContext(ShiftContext);
  if (!context) throw new Error("useShift must be used within ShiftProvider");
  return context;
}
