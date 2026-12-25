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
import {
  buildInitialZeroBanks,
  buildInitialZeroCash,
} from "@/components/balances/balanceMockData";
import { useCommissionRules } from "@/components/commissions/CommissionRulesContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useShift } from "@/components/shifts/ShiftContext";
import { getBankLabel } from "@/config/banks";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import {
  getAdministrativeResources,
  mapV2AdministrativeMovement,
} from "@/lib/administrativeMovements";
import { v2Client } from "@/lib/api-v2/client";
import { generateIdempotencyKey } from "@/lib/api-v2/idempotency";
import type {
  AdministrativeMovementCategory,
  OtherMovementItem,
} from "@/lib/api-v2/types";
import {
  calculateCommission,
  centsToPesos,
  NO_COMMISSION_RULE_MESSAGE,
  pesosToCents,
} from "@/lib/commission";
import {
  type CorrectionActor,
  canCorrectRecord,
} from "@/lib/correctionPermissions";
import {
  applyOperationFinancialDelta,
  getOperationCorrectionSnapshot,
  getWithdrawalCashDeliveryAmount,
  normalizeWithdrawalBankReference,
  validateOperationFinancialImpact,
} from "@/lib/finance";
import {
  type ShiftReconciliationInput,
  validateShiftReconciliation,
} from "@/lib/shiftReconciliation";
import type {
  AdministrativeMovement,
  AdministrativeMovementType,
} from "@/types/administrativeMovement";
import type {
  BankAccountBalance,
  CashBalance,
  CashReserveBalance,
  ReservedOperation,
} from "@/types/balance";
import type {
  AppliedCommissionSnapshot,
  CommissionLocation,
  CommissionOperationType,
} from "@/types/commission";
import type { Operation, OperationCorrection } from "@/types/operation";
import type { WithdrawalCommissionMode } from "@/types/withdrawal";

export type RegisterAdministrativeMovementInput = {
  v2Category?: AdministrativeMovementCategory;
  movementType?: AdministrativeMovementType;
  resourceId?: string;
  originResourceId?: string | null;
  destinationResourceId?: string | null;
  amountCents: number;
  explanation?: string;
  createdByUserId: string;
  createdByUserName: string;
  businessId?: string;
  workstationId?: string;
  sessionToken?: string | null;
};
type CorrectAdministrativeMovementInput = CorrectionActor & {
  movementId: string;
  movementType: AdministrativeMovementType;
  resourceId: string;
  amountCents: number;
  explanation?: string;
  editReason: string;
};

type AddOperationClarificationInput = {
  operationId: string;
  reason: string;
  note: string;
  reference?: string;
  createdBy: string;
};
type CorrectClientOperationInput = CorrectionActor & {
  operationId: string;
  amount?: number;
  bankResourceId?: string;
  bankFolio?: string;
  destinationAccountLast4?: string;
  receiverName?: string;
  reason: string;
  reasonDetails?: string;
};

type BusinessFundsContextValue = {
  cash: CashBalance;
  cashReserve: CashReserveBalance;
  banks: BankAccountBalance[];
  operations: Operation[];
  movements: AdministrativeMovement[];
  otherMovements: OtherMovementItem[];
  resetVersion: number;
  resources: ReturnType<typeof getAdministrativeResources>;
  addOperation: (operation: Operation) => void;
  registerClientOperation: (operation: Operation) => Promise<{
    success: boolean;
    operation?: Operation;
    error?: string;
  }>;
  canDeliverPendingWithdrawal: () => boolean;
  deliverPendingWithdrawal: (input: {
    operationId: string;
    receiverName: string;
    commissionMode?: WithdrawalCommissionMode;
    commissionAmount?: number;
    customerCashReceived?: number;
    bankMovementAmount?: number;
    appliedCommissionSnapshot?: AppliedCommissionSnapshot;
  }) => Promise<{
    success: boolean;
    operation?: Operation;
    error?: string;
  }>;
  addOperationClarification: (
    input: AddOperationClarificationInput,
  ) => Promise<{
    success: boolean;
    operation?: Operation;
    error?: string;
  }>;
  correctClientOperation: (input: CorrectClientOperationInput) => Promise<{
    success: boolean;
    operation?: Operation;
    correction?: OperationCorrection;
    error?: string;
  }>;
  registerMovement: (input: RegisterAdministrativeMovementInput) => Promise<{
    success: boolean;
    movement?: AdministrativeMovement;
    error?: string;
  }>;
  correctMovement: (input: CorrectAdministrativeMovementInput) => Promise<{
    success: boolean;
    movement?: AdministrativeMovement;
    error?: string;
  }>;
  resetFinancialState: () => void;
  validateReconciliation: (input: ShiftReconciliationInput) => string | null;
  refreshFinancialData: () => Promise<void>;

  reconcileAfterShiftClosing: (input: ShiftReconciliationInput) => {
    success: boolean;
    error?: string;
  };
};

const BusinessFundsContext = createContext<BusinessFundsContextValue | null>(
  null,
);

export function BusinessFundsProvider({ children }: { children: ReactNode }) {
  const { getCurrentShift, resetShifts } = useShift();
  const { authenticatedUser, participants } = useMockSession();
  const terminalSession = useTerminalSession();

  const { rules: commissionRules } = useCommissionRules();
  const [cash, setCash] = useState<CashBalance>(() => buildInitialZeroCash());
  const [cashReserve, setCashReserve] = useState<CashReserveBalance>(() => ({
    id: "",
    code: "CASH-RESERVE",
    name: "Caja 2",
    balance: 0,
  }));
  const [banks, setBanks] = useState<BankAccountBalance[]>([]);
  const [movements, setMovements] = useState<AdministrativeMovement[]>([]);
  const [otherMovements, setOtherMovements] = useState<OtherMovementItem[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [resetVersion, setResetVersion] = useState(0);

  const latestBanks = useRef(banks);

  latestBanks.current = banks;
  const deliverySession = useRef({ authenticatedUser, participants });
  deliverySession.current = { authenticatedUser, participants };

  const refreshFinancialData = useCallback(async () => {
    try {
      // 1. Priorizar recursos de tesorería del Núcleo v2 (PostgreSQL local)
      try {
        const treasuryRes = await v2Client.getTreasuryResources();
        if (treasuryRes.ok && treasuryRes.data && treasuryRes.data.length > 0) {
          const cashBox =
            treasuryRes.data.find(
              (r) => r.type === "cash_box" && r.code !== "CASH-RESERVE",
            ) ?? treasuryRes.data.find((r) => r.type === "cash_box");
          if (cashBox) {
            setCash((current) => ({
              ...current,
              id: cashBox.id,
              name: cashBox.name || "Caja 1",
              physicalBalance: cashBox.currentBalancePesos,
            }));
          }

          const reserveBox = treasuryRes.data.find(
            (r) => r.type === "cash_box" && r.code === "CASH-RESERVE",
          );
          if (reserveBox) {
            setCashReserve({
              id: reserveBox.id,
              code: reserveBox.code,
              name: reserveBox.name || "Caja 2",
              balance: reserveBox.currentBalancePesos,
            });
          } else {
            setCashReserve({
              id: "",
              code: "CASH-RESERVE",
              name: "Caja 2",
              balance: 0,
            });
          }

          const bankAccounts = treasuryRes.data.filter(
            (r) => r.type === "bank_account",
          );
          setBanks(
            bankAccounts.map((b) => ({
              id: b.id,
              bankName: b.name,
              accountName: b.code,
              rawAccountName: b.name,
              rawAccountLastDigits: b.code.slice(-4),
              realBalance: b.currentBalancePesos,
              reservedOperations: [],
              status: b.isActive ? "available" : "unavailable",
            })),
          );
        }
      } catch (v2Err) {
        console.warn("No se pudieron cargar recursos v2:", v2Err);
      }

      const [v2MovesRes, v2OpsRes, v2OtherRes] = await Promise.all([
        v2Client.getAdministrativeMovements({ limit: 300 }).catch(() => null),
        v2Client.getOperations({ limit: 500 }).catch(() => null),
        v2Client.getOtherMovements({ limit: 300 }).catch(() => null),
      ]);

      if (v2MovesRes?.ok && Array.isArray(v2MovesRes.data)) {
        setMovements(v2MovesRes.data.map(mapV2AdministrativeMovement));
      }

      if (v2OtherRes?.ok && Array.isArray(v2OtherRes.data)) {
        setOtherMovements(v2OtherRes.data);
      }

      const reservedDocs: ReservedOperation[] = [];

      if (v2OpsRes?.ok && Array.isArray(v2OpsRes.data)) {
        setOperations(v2OpsRes.data);

        v2OpsRes.data.forEach((op: Operation) => {
          if (op.status === "pendiente" && op.type === "retiro") {
            reservedDocs.push({
              id: op.id,
              folio: op.bankFolio,
              type: "retiro",
              customerName: op.receiverName || op.bankFolio,
              amount: getWithdrawalCashDeliveryAmount(op),
              registeredAt: op.createdAt,
              registeredBy: op.createdBy,
              status: "pending",
            });
          }
        });
        setCash((current) => ({
          ...current,
          reservedOperations: reservedDocs,
        }));
      }
    } catch (e) {
      console.error("Failed to refresh financial data", e);
    }
  }, []);

  const authUserId = authenticatedUser?.userId ?? null;
  const activeBusinessId = terminalSession.businessId ?? null;

  useEffect(() => {
    if (!authUserId && !activeBusinessId) {
      setCash(buildInitialZeroCash());
      setCashReserve({
        id: "",
        code: "CASH-RESERVE",
        name: "Caja 2",
        balance: 0,
      });
      setBanks([]);
      setMovements([]);
      setOtherMovements([]);
      setOperations([]);
      return;
    }
    void refreshFinancialData();
  }, [authUserId, activeBusinessId, refreshFinancialData]);

  const resources = useMemo(
    () => getAdministrativeResources(cash, banks, cashReserve),
    [cash, banks, cashReserve],
  );

  async function registerMovement(
    input: RegisterAdministrativeMovementInput,
  ): Promise<{
    success: boolean;
    movement?: AdministrativeMovement;
    error?: string;
  }> {
    const category: AdministrativeMovementCategory =
      input.v2Category ??
      (input.movementType === "income" ? "funding_in" : "expense_out");

    const originResourceId =
      category === "transfer_internal" ||
      category === "expense_out" ||
      category === "owner_drawing_withdrawal"
        ? (input.originResourceId ?? input.resourceId ?? null)
        : null;

    const destinationResourceId =
      category === "transfer_internal" ||
      category === "funding_in" ||
      category === "owner_capital_injection"
        ? (input.destinationResourceId ?? input.resourceId ?? null)
        : null;

    if (input.amountCents <= 0) {
      return { success: false, error: "El monto debe ser mayor que cero." };
    }

    if (originResourceId) {
      const originRes = resources.find((item) => item.id === originResourceId);
      if (!originRes) {
        return { success: false, error: "Recurso de origen no disponible." };
      }
      if (input.amountCents > originRes.availableCents) {
        return {
          success: false,
          error: `No hay fondos disponibles suficientes en ${originRes.name} para realizar este movimiento.`,
        };
      }
    }

    if (destinationResourceId) {
      const destRes = resources.find(
        (item) => item.id === destinationResourceId,
      );
      if (!destRes) {
        return { success: false, error: "Recurso de destino no disponible." };
      }
    }

    if (
      category === "transfer_internal" &&
      originResourceId &&
      destinationResourceId &&
      originResourceId === destinationResourceId
    ) {
      return {
        success: false,
        error: "El recurso de origen y destino deben ser distintos.",
      };
    }

    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (originResourceId && !uuidRe.test(originResourceId)) {
      return {
        success: false,
        error:
          "Los recursos de tesorería aún están cargando. Espera un momento e intenta de nuevo.",
      };
    }
    if (destinationResourceId && !uuidRe.test(destinationResourceId)) {
      return {
        success: false,
        error:
          "Los recursos de tesorería aún están cargando. Espera un momento e intenta de nuevo.",
      };
    }

    try {
      const idempotencyKey = `adm-${generateIdempotencyKey()}`;
      const res = await v2Client.registerAdministrativeMovement({
        businessId: input.businessId,
        workstationId: input.workstationId,
        idempotencyKey,
        category,
        amountCents: input.amountCents,
        originResourceId,
        destinationResourceId,
        sessionToken: input.sessionToken ?? null,
        operatorMemberId: input.createdByUserId || null,
        notes: input.explanation?.trim() || null,
      });

      if (!res.ok) {
        return {
          success: false,
          error: res.message || "No fue posible registrar el movimiento.",
        };
      }

      await refreshFinancialData();
      return { success: true };
    } catch (error: unknown) {
      return {
        success: false,
        error:
          error instanceof Error && error.message
            ? `No se pudo completar el movimiento: ${error.message}`
            : "Falla de conectividad de red.",
      };
    }
  }

  const addOperation = useCallback((op: Operation) => {
    setOperations((prev) => [op, ...prev.filter((item) => item.id !== op.id)]);
  }, []);

  function readStoredTerminalToken(): string | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem("cash_control_v2_terminal_session");
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { token?: string };
      return parsed.token || null;
    } catch {
      return null;
    }
  }

  async function registerClientOperation(input: Operation): Promise<{
    success: boolean;
    operation?: Operation;
    error?: string;
  }> {
    const currentShift = getCurrentShift();
    if (!currentShift)
      return { success: false, error: "No hay un turno abierto." };
    const operationInput: Operation = {
      ...input,
      shiftId: currentShift.id,
      id: "",
    };

    const validation = validateOperationFinancialImpact({
      cash,
      banks,
      operation: operationInput,
    });
    if (validation) return { success: false, error: validation };

    try {
      if (input.type === "retiro" && input.status === "pendiente") {
        if (!input.bankResourceId) {
          return { success: false, error: "Selecciona el banco de recepción." };
        }
        if (!cash.id) {
          return {
            success: false,
            error: "No se encontró la caja física activa en tesorería.",
          };
        }

        const res = await v2Client.registerPendingWithdrawal({
          idempotencyKey: `pend-wit-${generateIdempotencyKey()}`,
          amountCents: pesosToCents(input.amount),
          sourceBankResourceId: input.bankResourceId,
          destinationCashResourceId: cash.id,
          bankFolio: input.bankFolio,
          pendingReason: input.pendingReason || "other",
          pendingReasonDetails: input.pendingReasonDetails ?? null,
          notes: input.observations ?? null,
          sessionToken: readStoredTerminalToken(),
          operatorMemberId:
            input.createdByUserId ||
            deliverySession.current.authenticatedUser?.userId ||
            null,
        });

        if (!res.ok) {
          return {
            success: false,
            error: res.message || "No se pudo registrar el retiro pendiente.",
          };
        }

        await refreshFinancialData();
        return {
          success: true,
          operation: {
            ...operationInput,
            id: res.data.operation_id,
          },
        };
      }

      return {
        success: false,
        error:
          "Las operaciones completadas deben registrarse mediante el núcleo financiero V2.",
      };
    } catch {
      return { success: false, error: "Falla de red en backend." };
    }
  }

  function canDeliverPendingWithdrawal() {
    const { authenticatedUser: actor, participants } = deliverySession.current;
    return Boolean(
      getCurrentShift()?.status === "open" &&
        actor &&
        (actor.systemRole === "owner" ||
          participants.some(
            (participant) =>
              participant.userId === actor.userId &&
              participant.status === "active",
          )),
    );
  }

  async function deliverPendingWithdrawal(input: {
    operationId: string;
    receiverName: string;
    commissionMode?: WithdrawalCommissionMode;
    commissionAmount?: number;
    customerCashReceived?: number;
    bankMovementAmount?: number;
    appliedCommissionSnapshot?: AppliedCommissionSnapshot;
  }): Promise<{ success: boolean; operation?: Operation; error?: string }> {
    const currentShift = getCurrentShift();
    if (!currentShift)
      return { success: false, error: "No hay un turno abierto." };
    const actor = deliverySession.current.authenticatedUser;
    if (!canDeliverPendingWithdrawal() || !actor)
      return {
        success: false,
        error: "No tienes una participación activa para entregar este retiro.",
      };
    const receiverName = input.receiverName.trim();
    if (!receiverName) {
      return {
        success: false,
        error: "Captura el nombre de quien recibe.",
      };
    }

    const original = operations.find(
      (operation) =>
        operation.id === input.operationId &&
        operation.type === "retiro" &&
        operation.status === "pendiente",
    );
    if (!original) {
      return { success: false, error: "Retiro pendiente no encontrado." };
    }

    if (
      !input.commissionMode ||
      input.commissionAmount === undefined ||
      input.customerCashReceived === undefined ||
      input.bankMovementAmount === undefined ||
      !input.appliedCommissionSnapshot
    ) {
      return {
        success: false,
        error: "Selecciona cómo se cobrará la comisión.",
      };
    }

    const amountToDeliver = input.customerCashReceived;
    const bankCommission =
      input.commissionMode === "deposited" ? input.commissionAmount : 0;

    if (cash.physicalBalance - amountToDeliver < 0) {
      return {
        success: false,
        error: "No hay efectivo físico suficiente para confirmar la entrega.",
      };
    }

    if (
      bankCommission > 0 &&
      !banks.some((bank) => bank.id === original.bankResourceId)
    ) {
      return { success: false, error: "Banco receptor no disponible." };
    }

    try {
      const res = await v2Client.deliverPendingWithdrawal({
        idempotencyKey: `deliv-wit-${generateIdempotencyKey()}`,
        operationId: original.id,
        receiverName,
        commissionMode: input.commissionMode,
        commissionOverrideCents: pesosToCents(input.commissionAmount),
        sessionToken: readStoredTerminalToken(),
        operatorMemberId: actor.userId,
      });

      if (!res.ok) {
        return {
          success: false,
          error: res.message || "No se pudo entregar el retiro pendiente.",
        };
      }

      await refreshFinancialData();

      return {
        success: true,
        operation: {
          ...original,
          status: "entregado",
          receiverName,
          commission: input.commissionAmount,
          total: input.bankMovementAmount,
          withdrawalCommissionMode: input.commissionMode,
          customerCashReceived: amountToDeliver,
          bankMovementAmount: input.bankMovementAmount,
        },
      };
    } catch {
      return { success: false, error: "Error de conexión." };
    }
  }

  async function addOperationClarification(
    input: AddOperationClarificationInput,
  ): Promise<{
    success: boolean;
    operation?: Operation;
    error?: string;
  }> {
    const reason = input.reason.trim();
    const note = input.note.trim();
    const reference = input.reference?.trim();

    if (!reason) {
      return {
        success: false,
        error: "Selecciona el motivo de la aclaración.",
      };
    }

    if (!note) {
      return { success: false, error: "Captura la nota de aclaración." };
    }

    const original = operations.find(
      (operation) => operation.id === input.operationId,
    );
    if (!original) {
      return { success: false, error: "Operación no encontrada." };
    }

    try {
      const res = await v2Client.addOperationClarification({
        operationId: original.id,
        reason,
        note,
        reference: reference || null,
        operatorMemberId:
          deliverySession.current.authenticatedUser?.userId || null,
        shiftId: getCurrentShift()?.id || null,
      });

      if (!res.ok) {
        return {
          success: false,
          error: res.message || "No se pudo registrar la aclaración.",
        };
      }

      await refreshFinancialData();
      return { success: true, operation: original };
    } catch {
      return { success: false, error: "Error de red al registrar aclaración." };
    }
  }

  function calculateOperationCommission({
    amount,
    operationType,
    effectiveAt,
    appliedAt,
    location,
  }: {
    amount: number;
    operationType: CommissionOperationType;
    effectiveAt: string;
    appliedAt: string;
    location: CommissionLocation;
  }): { commission: number; snapshot: AppliedCommissionSnapshot } | null {
    const calculation = calculateCommission({
      amountCents: pesosToCents(amount),
      operationType,
      rules: commissionRules,
      effectiveAt,
    });
    if (!calculation) return null;

    const commission = centsToPesos(calculation.commissionAmountCents);

    return {
      commission,
      snapshot: {
        operationAmountCents: calculation.operationAmountCents,
        calculatedCommissionCents: calculation.commissionAmountCents,
        finalCommissionCents: calculation.commissionAmountCents,
        ruleId: calculation.ruleId,
        ruleVersion: calculation.ruleVersion,
        calculationType: calculation.calculationType,
        location,
        appliedAt,
      },
    };
  }

  async function correctClientOperation(
    input: CorrectClientOperationInput,
  ): Promise<{
    success: boolean;
    operation?: Operation;
    correction?: OperationCorrection;
    error?: string;
  }> {
    const original = operations.find(
      (operation) => operation.id === input.operationId,
    );
    if (!original) {
      return { success: false, error: "Operación no encontrada." };
    }
    const activeShift = getCurrentShift();

    if (!activeShift || original.shiftId !== activeShift.id) {
      return {
        success: false,
        error:
          "Esta operación pertenece a un turno cerrado y ya no puede corregirse.",
      };
    }

    if (!canCorrectRecord(original, input)) {
      return {
        success: false,
        error: "No tienes permiso para corregir esta operación.",
      };
    }

    const reason = getCorrectionReason(input.reason, input.reasonDetails);
    if (!reason) {
      return { success: false, error: "Selecciona el motivo de corrección." };
    }
    const correctedBy = input.actorUserName.trim() || "Usuario no disponible";
    const now = new Date().toISOString();
    const amount =
      input.amount === undefined ? original.amount : roundMoney(input.amount);
    if (amount <= 0) {
      return { success: false, error: "Captura un monto válido." };
    }

    let corrected: Operation = {
      ...original,
      amount,
    };

    if (original.type === "deposito") {
      if (original.status !== "completado") {
        return {
          success: false,
          error: "Solo se pueden corregir depósitos completados.",
        };
      }

      const bankResourceId =
        input.bankResourceId?.trim() || original.bankResourceId;
      const destinationAccountLast4 =
        input.destinationAccountLast4?.trim() ??
        original.destinationAccountLast4 ??
        "";
      const receiverName =
        input.receiverName === undefined
          ? original.receiverName
          : input.receiverName.trim();

      if (!bankResourceId) {
        return { success: false, error: "Selecciona el banco de emisión." };
      }
      if (!/^\d{4}$/.test(destinationAccountLast4)) {
        return {
          success: false,
          error: "Captura exactamente los últimos 4 dígitos.",
        };
      }

      const commissionResult = calculateOperationCommission({
        amount,
        operationType: "deposito",
        effectiveAt: original.createdAt,
        appliedAt: original.appliedCommissionSnapshot?.appliedAt ?? now,
        location: "cash",
      });
      if (!commissionResult) {
        return { success: false, error: NO_COMMISSION_RULE_MESSAGE };
      }

      corrected = {
        ...corrected,
        bankResourceId,
        bankFrom: "Caja física",
        bankTo: getBankLabel(latestBanks.current, bankResourceId),
        destinationAccountLast4,
        destinationReference: `**** ${destinationAccountLast4}`,
        receiverName,
        commission: commissionResult.commission,
        total: amount + commissionResult.commission,
        appliedCommissionSnapshot: commissionResult.snapshot,
        commissionLocation: "cash",
        commissionStatus: "realized",
      };
    } else {
      if (original.status !== "entregado" && original.status !== "pendiente") {
        return {
          success: false,
          error: "Solo se pueden corregir retiros entregados o pendientes.",
        };
      }

      const bankResourceId =
        input.bankResourceId?.trim() || original.bankResourceId;
      const bankFolio = normalizeWithdrawalBankReference(
        input.bankFolio ?? original.bankFolio,
      );
      if (!bankFolio) {
        return {
          success: false,
          error: "Captura el folio o referencia bancaria.",
        };
      }
      if (!bankResourceId) {
        return { success: false, error: "Selecciona el banco receptor." };
      }

      const duplicatedReference = operations.some(
        (operation) =>
          operation.id !== original.id &&
          operation.type === "retiro" &&
          operation.bankResourceId === bankResourceId &&
          normalizeWithdrawalBankReference(operation.bankFolio) === bankFolio,
      );
      if (duplicatedReference) {
        return {
          success: false,
          error:
            "Ya existe otro retiro con esta referencia en el banco seleccionado.",
        };
      }

      corrected = {
        ...corrected,
        bankFolio,
        bankResourceId,
        bankFrom: getBankLabel(latestBanks.current, bankResourceId),
        bankTo: "Caja física",
      };

      if (original.status === "pendiente") {
        corrected = {
          ...corrected,
          commission: 0,
          total: amount,
          appliedCommissionSnapshot: undefined,
          commissionLocation: "pending",
          commissionStatus: "pending",
          withdrawalCommissionMode: undefined,
          customerCashReceived: amount,
          bankMovementAmount: amount,
        };
      } else {
        const commissionMode = original.withdrawalCommissionMode;
        if (!commissionMode) {
          return {
            success: false,
            error: "La forma de comisión original no está disponible.",
          };
        }

        const receiverName =
          input.receiverName === undefined
            ? original.receiverName
            : input.receiverName.trim();
        if (!receiverName) {
          return {
            success: false,
            error: "Captura el nombre de quien recibe.",
          };
        }

        const commissionResult = calculateOperationCommission({
          amount,
          operationType: "retiro",
          effectiveAt: original.createdAt,
          appliedAt: original.appliedCommissionSnapshot?.appliedAt ?? now,
          location: commissionMode === "deposited" ? "bank" : "cash",
        });
        if (!commissionResult) {
          return { success: false, error: NO_COMMISSION_RULE_MESSAGE };
        }

        const total =
          commissionMode === "deposited"
            ? amount + commissionResult.commission
            : amount;
        const customerCashReceived =
          commissionMode === "deducted"
            ? Math.max(0, amount - commissionResult.commission)
            : amount;

        corrected = {
          ...corrected,
          receiverName,
          commission: commissionResult.commission,
          total,
          appliedCommissionSnapshot: commissionResult.snapshot,
          commissionLocation: commissionMode === "deposited" ? "bank" : "cash",
          commissionStatus: "realized",
          withdrawalCommissionMode: commissionMode,
          customerCashReceived,
          bankMovementAmount: total,
        };
      }
    }

    if (!hasOperationCorrectionChanges(original, corrected)) {
      return {
        success: false,
        error: "No realizaste ningún cambio en la operación.",
      };
    }

    const nextBalances = applyOperationFinancialDelta({
      cash,
      banks,
      original,
      corrected,
    });
    if (nextBalances.error) {
      return { success: false, error: nextBalances.error };
    }

    const correction: OperationCorrection = {
      id: `op-correction-${Date.now()}-${generateIdempotencyKey()}`,
      shiftId: getCurrentShift()?.id,
      reason,
      createdAt: now,
      createdBy: correctedBy,
      before: getOperationCorrectionSnapshot(original),
      after: getOperationCorrectionSnapshot(corrected),
    };

    const correctedOperation: Operation = {
      ...corrected,
      isEdited: true,
      editedAt: now,
      editedBy: correctedBy,
      corrections: [correction, ...(original.corrections ?? [])],
    };

    if (original.status === "pendiente") {
      return {
        success: false,
        error:
          "En V2 los retiros pendientes se corrigen una vez entregados o mediante una aclaración operativa.",
      };
    }

    const targetBankId = corrected.bankResourceId ?? original.bankResourceId;
    if (!targetBankId || !cash.id) {
      return {
        success: false,
        error:
          "No se pudieron identificar los recursos de tesorería para la corrección.",
      };
    }

    const replacementSourceResourceId =
      original.type === "deposito" ? cash.id : targetBankId;
    const replacementDestinationResourceId =
      original.type === "deposito" ? targetBankId : cash.id;

    try {
      const res = await v2Client.correctOperation({
        idempotencyKey: `corr-op-${generateIdempotencyKey()}`,
        originalOperationId: original.id,
        reason,
        replacementAmountCents: pesosToCents(corrected.amount),
        replacementSourceResourceId,
        replacementDestinationResourceId,
        replacementSenderName:
          corrected.senderName?.trim() || original.senderName || "Cliente",
        replacementReceiverName:
          corrected.receiverName?.trim() || original.receiverName || "Cliente",
        replacementCustomerAccountRef:
          corrected.destinationAccountLast4 ||
          corrected.destinationReference ||
          null,
        replacementBankFolio: corrected.bankFolio || null,
        replacementCommissionOverrideCents: pesosToCents(corrected.commission),
        sessionToken: readStoredTerminalToken(),
        operatorMemberId: input.actorUserId || null,
      });

      if (!res.ok) {
        return {
          success: false,
          error: res.message || "No se pudo registrar la corrección contable.",
        };
      }

      await refreshFinancialData();

      return {
        success: true,
        operation: correctedOperation,
        correction,
      };
    } catch {
      return { success: false, error: "Error de red al registrar corrección." };
    }
  }

  async function correctMovement(
    _input: CorrectAdministrativeMovementInput,
  ): Promise<{
    success: boolean;
    movement?: AdministrativeMovement;
    error?: string;
  }> {
    return {
      success: false,
      error:
        "En el núcleo contable V2 los movimientos administrativos son inmutables. Para compensar un error, registra un contra-movimiento desde Nuevo movimiento.",
    };
  }

  function validateReconciliation(input: ShiftReconciliationInput) {
    return validateShiftReconciliation(input, latestBanks.current);
  }

  function reconcileAfterShiftClosing(input: ShiftReconciliationInput) {
    const error = validateReconciliation(input);

    if (error) return { success: false, error };

    const counted = new Map(
      input.banks.map((bank) => [bank.bankId, bank.countedBalance]),
    );

    // Counts update actual balances only; every outstanding obligation survives.

    setCash((current) => ({
      ...current,
      physicalBalance: input.countedCashPhysical,
      updatedAt: new Date().toISOString(),
    }));

    setBanks((current) =>
      current.map((bank) => ({
        ...bank,
        realBalance: counted.get(bank.id) ?? bank.realBalance,
      })),
    );

    return { success: true };
  }

  function resetFinancialState() {
    resetShifts();

    setCash(buildInitialZeroCash());
    setCashReserve({
      id: "",
      code: "CASH-RESERVE",
      name: "Caja 2",
      balance: 0,
    });
    setBanks(buildInitialZeroBanks());
    setMovements([]);
    setOtherMovements([]);
    setOperations([]);
    setResetVersion((current) => current + 1);
  }

  return (
    <BusinessFundsContext.Provider
      value={{
        cash,
        cashReserve,
        banks,
        operations,
        movements,
        otherMovements,
        resetVersion,
        resources,
        addOperation,
        registerClientOperation,
        canDeliverPendingWithdrawal,
        deliverPendingWithdrawal,
        addOperationClarification,
        correctClientOperation,
        registerMovement,
        correctMovement,
        resetFinancialState,
        validateReconciliation,
        reconcileAfterShiftClosing,
        refreshFinancialData,
      }}
    >
      {children}
    </BusinessFundsContext.Provider>
  );
}

export function useBusinessFunds(): BusinessFundsContextValue {
  const context = useContext(BusinessFundsContext);
  if (!context) {
    throw new Error(
      "useBusinessFunds must be used within BusinessFundsProvider",
    );
  }
  return context;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function getCorrectionReason(reason: string, reasonDetails?: string): string {
  const trimmedReason = reason.trim();
  const trimmedDetails = reasonDetails?.trim();

  if (!trimmedReason) return "";
  if (trimmedReason === "Otro") return trimmedDetails ?? "";

  return trimmedDetails ? `${trimmedReason}: ${trimmedDetails}` : trimmedReason;
}

function hasOperationCorrectionChanges(
  original: Operation,
  corrected: Operation,
): boolean {
  const originalSnapshot = getOperationCorrectionSnapshot(original);
  const correctedSnapshot = getOperationCorrectionSnapshot(corrected);

  return JSON.stringify(originalSnapshot) !== JSON.stringify(correctedSnapshot);
}
