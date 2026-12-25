"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useCommissionRules } from "@/components/commissions/CommissionRulesContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { ModalShell } from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge } from "@/components/system";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  ShieldAlert,
} from "@/components/system/icons";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import type {
  BankAuditItem,
  BankAuditSubItem,
  BankReconciliationSummary,
  CashCountItem,
  MovementVerificationState,
  PerformCutParams,
  ShiftBankMovement,
  ShiftBankMovementsData,
  TreasuryResourceItem,
} from "@/lib/api-v2/types";
import {
  type BankAuditDraftStore,
  clearBankAuditDraft,
  computeBankReconciliationSummary,
  DISCREPANCY_LABELS,
  getNormalizedBankOperationType,
  loadBankAuditDraft,
  recomputeSummaryObservedBalance,
  saveBankAuditDraft,
} from "@/lib/bankReconciliation";
import { buildCashClosingStory } from "@/lib/cashClosing";
import {
  calculateCommission,
  parseCurrencyToCents,
  pesosToCents,
} from "@/lib/commission";
import { formatCurrency } from "@/lib/formatters";
import type {
  CashClosingStatus,
  CashMovement,
  CashMovementCategory,
} from "@/types/cash-closing";
import type { Operation } from "@/types/operation";
import type { Shift } from "@/types/shift";

import {
  type BankAuditSavePayload,
  type BankCorrectionInput,
  BankReconciliationDetailView,
} from "./BankReconciliationDetailView";
import { BankReconciliationForm } from "./BankReconciliationForm";
import { CashClosingConfirmationSection } from "./CashClosingConfirmationSection";
import { CashClosingResult } from "./CashClosingResult";
import { CashCountForm } from "./CashCountForm";
import { CommissionProfitCard } from "./historical/CommissionProfitCard";
import { FinancialTimelineCard } from "./historical/FinancialTimelineSection";
import { ShiftClosingHeader } from "./ShiftClosingHeader";

type CashClosingPageState = {
  status: CashClosingStatus;
  isCounting: boolean;
  isDone: boolean;
  closedShift: Shift | null;
  countedCash: string;
  countedAvailableCash: string;
  countedReservedCash: string;
  countedCash2: string;
  countedBanks: Record<string, string>;
  observations: string;
  activeDetail: {
    category: CashMovementCategory;
    movements: CashMovement[];
  } | null;
};

const INITIAL_STATE: CashClosingPageState = {
  status: "pending",
  isCounting: true,
  isDone: false,
  closedShift: null,
  countedCash: "",
  countedAvailableCash: "",
  countedReservedCash: "",
  countedCash2: "",
  countedBanks: {},
  observations: "",
  activeDetail: null,
};

export function CashClosingPage() {
  const {
    cash,
    cashReserve,
    banks,
    movements: administrativeMovements,
    operations,
    otherMovements,
    validateReconciliation,
    reconcileAfterShiftClosing,
    refreshFinancialData,
  } = useBusinessFunds();
  const {
    authenticatedUser,
    participants,
    activateParticipation,
    refreshSessionData,
  } = useMockSession();
  const { rules: commissionRules } = useCommissionRules();
  const terminalSession = useTerminalSession();
  const { currentShift, canCloseCurrentShift, refreshShifts } = useShift();
  const { showSuccess } = useNotification();
  const [closeError, setCloseError] = useState<string | null>(null);
  const [state, setState] = useState<CashClosingPageState>(INITIAL_STATE);
  const isOwner = authenticatedUser?.systemRole === "owner";
  const submitLockRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Paso activo del flujo guiado (1: Efectivo, 2: Bancos, 3: Resumen y cierre)
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);

  // Estados para Subvista de Auditoría Bancaria y respaldo temporal en sessionStorage
  const [bankSummaries, setBankSummaries] = useState<
    Record<string, BankReconciliationSummary>
  >({});
  const [bankVerifications, setBankVerifications] = useState<
    Record<string, Record<string, MovementVerificationState>>
  >({});
  const [bankMovementsByBank, setBankMovementsByBank] = useState<
    Record<string, ShiftBankMovement[]>
  >({});
  const [activeBankDetail, setActiveBankDetail] =
    useState<ShiftBankMovementsData | null>(null);
  const [expandedBankId, setExpandedBankId] = useState<string | null>(null);
  const [isLoadingBankDetail, setIsLoadingBankDetail] = useState(false);
  const latestBankRequestIdRef = useRef<string | null>(null);
  const hydratedShiftIdRef = useRef<string | null>(null);
  const pageTopRef = useRef<HTMLDivElement>(null);

  const scrollToTop = useCallback(() => {
    if (pageTopRef.current) {
      pageTopRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const activeResponsibleParticipant = useMemo(
    () =>
      participants.find(
        (p) => p.status === "active" && p.participationType === "responsible",
      ) ?? null,
    [participants],
  );

  // AISLAMIENTO V2: Priorizar la sesión operativa local V2 del turno abierto
  // para evitar la fuga o mezcla de datos con turnos remotos de Supabase Cloud.
  const effectiveShift = useMemo(() => {
    if (terminalSession.hasOpenShift && terminalSession.shiftId) {
      return {
        id: terminalSession.shiftId,
        folio: terminalSession.shiftFolio || "TURNO-ACTIVO",
        status: "open" as const,
        openedAt: terminalSession.shiftOpenedAt || new Date().toISOString(),
        responsibleUserId:
          activeResponsibleParticipant?.userId ||
          terminalSession.operatorMemberId ||
          "operador",
        responsibleUserName:
          activeResponsibleParticipant?.userName ||
          terminalSession.operatorName ||
          "Operador en turno",
        openingBalances: {
          cashPhysical: cash.physicalBalance || 0,
          cashReserved: 0,
          banks: banks.map((b) => ({
            bankId: b.id,
            bankName: b.bankName,
            balance: b.realBalance || 0,
          })),
        },
      };
    }
    return state.closedShift ?? currentShift;
  }, [
    terminalSession.hasOpenShift,
    terminalSession.shiftId,
    terminalSession.shiftFolio,
    terminalSession.shiftOpenedAt,
    terminalSession.operatorMemberId,
    terminalSession.operatorName,
    activeResponsibleParticipant?.userId,
    activeResponsibleParticipant?.userName,
    cash.physicalBalance,
    banks,
    state.closedShift,
    currentShift,
  ]);

  const closingShift = effectiveShift;
  const isV2CurrentBalanceSource = Boolean(
    terminalSession.hasOpenShift &&
    terminalSession.shiftId &&
    closingShift?.id === terminalSession.shiftId,
  );
  const story = useMemo(
    () =>
      closingShift
        ? buildCashClosingStory({
          shiftId: closingShift.id,
          openingBalances: closingShift.openingBalances,
          cash,
          banks,
          operations,
          administrativeMovements,
          otherMovements,
          balancesAreCurrent: isV2CurrentBalanceSource,
        })
        : null,
    [
      cash,
      banks,
      operations,
      administrativeMovements,
      otherMovements,
      closingShift,
      isV2CurrentBalanceSource,
    ],
  );

  const expectedReservedCashTotal = story?.reservedCash.total;
  const expectedCash2Balance = cashReserve.balance;

  // Hidratación única del borrador temporal desde sessionStorage al abrir el turno
  useEffect(() => {
    const shiftId = closingShift?.id;
    if (!shiftId || hydratedShiftIdRef.current === shiftId) return;
    hydratedShiftIdRef.current = shiftId;

    const shouldPrefillZeroReserved = expectedReservedCashTotal === 0;
    const shouldPrefillZeroCash2 = expectedCash2Balance === 0;
    const draft = loadBankAuditDraft(shiftId);
    if (!draft) {
      if (shouldPrefillZeroReserved || shouldPrefillZeroCash2) {
        setState((s) => ({
          ...s,
          countedReservedCash:
            shouldPrefillZeroReserved && s.countedReservedCash === ""
              ? "0.00"
              : s.countedReservedCash,
          countedCash2:
            shouldPrefillZeroCash2 && s.countedCash2 === ""
              ? "0.00"
              : s.countedCash2,
        }));
      }
      return;
    }

    setState((s) => ({
      ...s,
      countedAvailableCash:
        draft.countedAvailableCash !== ""
          ? draft.countedAvailableCash
          : s.countedAvailableCash,
      countedReservedCash:
        draft.countedReservedCash !== ""
          ? draft.countedReservedCash
          : shouldPrefillZeroReserved && s.countedReservedCash === ""
            ? "0.00"
            : s.countedReservedCash,
      countedCash2:
        draft.countedCash2 && draft.countedCash2 !== ""
          ? draft.countedCash2
          : shouldPrefillZeroCash2 && s.countedCash2 === ""
            ? "0.00"
            : s.countedCash2,
      countedBanks:
        Object.keys(draft.countedBanks).length > 0
          ? { ...s.countedBanks, ...draft.countedBanks }
          : s.countedBanks,
      observations:
        draft.observations !== "" ? draft.observations : s.observations,
    }));
    setBankVerifications(draft.verificationsByBank);
    setBankSummaries(draft.summariesByBank);

    if (draft.activeAuditBankId) {
      const targetBankId = draft.activeAuditBankId;
      latestBankRequestIdRef.current = targetBankId;
      setExpandedBankId(targetBankId);
      setIsLoadingBankDetail(true);
      void v2Client
        .getShiftBankMovements(shiftId, targetBankId)
        .then((res) => {
          if (latestBankRequestIdRef.current !== targetBankId) return;
          if (res.ok && res.data) {
            setActiveBankDetail(res.data);
            setBankMovementsByBank((prev) => ({
              ...prev,
              [targetBankId]: res.data.movements,
            }));
            setActiveStep(2);
          }
        })
        .finally(() => {
          if (latestBankRequestIdRef.current === targetBankId) {
            setIsLoadingBankDetail(false);
          }
        });
    }
  }, [closingShift?.id, expectedReservedCashTotal, expectedCash2Balance]);

  function persistDraftPatch(patch: Partial<BankAuditDraftStore>) {
    const shiftId = closingShift?.id;
    if (!shiftId) return;
    const prev = loadBankAuditDraft(shiftId);
    saveBankAuditDraft(shiftId, {
      countedAvailableCash:
        patch.countedAvailableCash ??
        prev?.countedAvailableCash ??
        state.countedAvailableCash,
      countedReservedCash:
        patch.countedReservedCash ??
        prev?.countedReservedCash ??
        state.countedReservedCash,
      countedCash2:
        patch.countedCash2 ?? prev?.countedCash2 ?? state.countedCash2,
      countedBanks:
        patch.countedBanks ?? prev?.countedBanks ?? state.countedBanks,
      observations:
        patch.observations ?? prev?.observations ?? state.observations,
      verificationsByBank:
        patch.verificationsByBank ??
        prev?.verificationsByBank ??
        bankVerifications,
      unregisteredByBank: patch.unregisteredByBank ?? {},
      summariesByBank:
        patch.summariesByBank ?? prev?.summariesByBank ?? bankSummaries,
      activeAuditBankId:
        patch.activeAuditBankId !== undefined
          ? patch.activeAuditBankId
          : (prev?.activeAuditBankId ?? expandedBankId),
      updatedAt: new Date().toISOString(),
    });
  }

  const isShiftResponsible = useMemo(() => {
    if (!authenticatedUser?.userId) return false;
    return participants.some(
      (p) =>
        p.userId === authenticatedUser.userId &&
        p.status === "active" &&
        p.participationType === "responsible",
    );
  }, [authenticatedUser?.userId, participants]);

  const hasActiveParticipation = useMemo(() => {
    if (!authenticatedUser?.userId) return false;
    const active = participants.some(
      (p) => p.userId === authenticatedUser.userId && p.status === "active",
    );
    return Boolean(active || authenticatedUser.hasActiveParticipation);
  }, [authenticatedUser, participants]);

  // Regla 16.4: Solo el responsable del turno o el dueño pueden confirmar el corte.
  // Un participante de apoyo ve la pantalla en modo solo lectura con aviso claro.
  const isReadOnlySupport = Boolean(
    hasActiveParticipation && !isShiftResponsible && !isOwner,
  );

  const canClose = Boolean(
    !isReadOnlySupport &&
    (canCloseCurrentShift() ||
      (terminalSession.hasOpenShift && (isShiftResponsible || isOwner))),
  );

  const [isActivatingParticipation, setIsActivatingParticipation] =
    useState(false);

  const handleActivateParticipationInClosing = useCallback(async () => {
    if (isActivatingParticipation) return;
    setIsActivatingParticipation(true);
    setCloseError(null);
    try {
      const res = await activateParticipation();
      if (!res.ok) {
        setCloseError(res.error ?? "No se pudo activar la participación.");
      }
    } finally {
      setIsActivatingParticipation(false);
    }
  }, [activateParticipation, isActivatingParticipation]);

  if (terminalSession.isLoading && !closingShift) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Corte de caja"
          description="Cargando información del turno abierto y saldos..."
        />
        <div className="cc-surface-card p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Cargando información del turno actual...
        </div>
      </div>
    );
  }

  if (!closingShift || !story) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Corte de caja"
          description="No hay un turno abierto para realizar el corte."
        />
        {closeError && (
          <p role="alert" className="text-sm text-red-600">
            {closeError}
          </p>
        )}
        <Link href="/shifts" className="btn-secondary">
          Ver historial de turnos
        </Link>
      </div>
    );
  }

  // Conteo de efectivo numérico (Caja 1: disponible + apartados; Caja 2: colchón)
  const hasExpectedReserved = story.reservedCash.total > 0;
  const hasExpectedCash2 = expectedCash2Balance > 0;
  const countedAvailableNumeric =
    state.countedAvailableCash === ""
      ? NaN
      : Number(state.countedAvailableCash);
  const effectiveReservedStr =
    state.countedReservedCash !== ""
      ? state.countedReservedCash
      : hasExpectedReserved
        ? ""
        : "0";
  const countedReservedNumeric =
    effectiveReservedStr === "" ? NaN : Number(effectiveReservedStr);
  const effectiveCash2Str =
    state.countedCash2 !== ""
      ? state.countedCash2
      : hasExpectedCash2
        ? ""
        : "0";
  const countedCash2Numeric =
    effectiveCash2Str === "" ? NaN : Number(effectiveCash2Str);

  const hasCash1Values =
    state.countedAvailableCash !== "" &&
    !Number.isNaN(countedAvailableNumeric) &&
    effectiveReservedStr !== "" &&
    !Number.isNaN(countedReservedNumeric);
  const hasCash2Value =
    effectiveCash2Str !== "" && !Number.isNaN(countedCash2Numeric);
  const hasCountedCashValues = hasCash1Values && hasCash2Value;

  const totalCountedCashNumeric = hasCash1Values
    ? countedAvailableNumeric + countedReservedNumeric
    : NaN;

  const cashDifference = hasCash1Values
    ? totalCountedCashNumeric - story.expectedCash
    : NaN;
  const cash2Difference = hasCash2Value
    ? countedCash2Numeric - expectedCash2Balance
    : NaN;

  // Bancos
  const bankDifferences = story.bankStories.map((bank) => {
    const countedVal = state.countedBanks[bank.bankId] ?? "";
    const counted = countedVal === "" ? NaN : Number(countedVal);
    return {
      bankId: bank.bankId,
      bankName: bank.bankName,
      accountName: bank.accountName,
      expectedBalance: bank.expectedBalance,
      countedBalance: Number.isNaN(counted) ? null : counted,
      difference: Number.isNaN(counted) ? null : counted - bank.expectedBalance,
      isPending: countedVal === "" || Number.isNaN(counted),
    };
  });

  const capturedBanksCount = bankDifferences.filter((b) => !b.isPending).length;
  const hasAllBankValues = bankDifferences.every((b) => !b.isPending);
  const hasBankDifference = bankDifferences.some(
    (b) => b.difference !== null && Math.round(b.difference * 100) !== 0,
  );
  const hasCash1Difference =
    !Number.isNaN(cashDifference) && Math.round(cashDifference * 100) !== 0;
  const hasCash2Difference =
    !Number.isNaN(cash2Difference) && Math.round(cash2Difference * 100) !== 0;
  const hasCashDifference = hasCash1Difference || hasCash2Difference;

  // Estado global de conciliación
  const hasAnyDifference = hasCashDifference || hasBankDifference;

  const isReconciliationPending = !hasCountedCashValues || !hasAllBankValues;

  const globalReconciliationStatus: "pending" | "balanced" | "has_differences" =
    isReconciliationPending
      ? "pending"
      : hasAnyDifference
        ? "has_differences"
        : "balanced";

  const missingItems: Array<{ label: string; step: 1 | 2 | 3 }> = [];
  if (!hasCountedCashValues) {
    missingItems.push({
      label: !hasCash1Values
        ? hasExpectedReserved
          ? "Capturar el efectivo de Caja 1 (charola y sobres apartados)."
          : "Capturar el efectivo físico contado en Caja 1."
        : "Capturar el efectivo físico contado en Caja 2.",
      step: 1,
    });
  }
  for (const bankDiff of bankDifferences) {
    if (bankDiff.isPending) {
      missingItems.push({
        label: `Capturar el saldo real en app bancaria de ${bankDiff.bankName}.`,
        step: 2,
      });
    }
  }
  if (hasAnyDifference && !state.observations.trim()) {
    missingItems.push({
      label:
        "Escribir una observación explicando el motivo de las diferencias.",
      step: 3,
    });
  }

  // Despliegue / retracción en línea (acordeón) de la auditoría debajo de la fila del banco
  async function handleOpenBankReconciliation(bankId: string) {
    if (!closingShift) return;

    // Si el mismo banco ya está desplegado, retraerlo
    if (expandedBankId === bankId) {
      latestBankRequestIdRef.current = null;
      setExpandedBankId(null);
      setActiveBankDetail(null);
      setIsLoadingBankDetail(false);
      persistDraftPatch({ activeAuditBankId: null });
      return;
    }

    latestBankRequestIdRef.current = bankId;
    setExpandedBankId(bankId);
    setActiveBankDetail(null);
    setIsLoadingBankDetail(true);
    setCloseError(null);

    try {
      const res = await v2Client.getShiftBankMovements(closingShift.id, bankId);
      if (latestBankRequestIdRef.current !== bankId) return;

      if (res.ok && res.data) {
        setActiveBankDetail(res.data);
        setBankMovementsByBank((prev) => ({
          ...prev,
          [bankId]: res.data.movements,
        }));
        setActiveStep(2);
        persistDraftPatch({ activeAuditBankId: bankId });
      } else {
        setExpandedBankId(null);
        setActiveBankDetail(null);
        setCloseError(
          !res.ok && res.message
            ? `No se pudieron cargar los movimientos bancarios: ${res.message}`
            : "No se pudieron cargar los movimientos bancarios del turno.",
        );
      }
    } catch (err) {
      if (latestBankRequestIdRef.current !== bankId) return;
      console.error("Error al obtener movimientos bancarios:", err);
      setExpandedBankId(null);
      setCloseError(
        "No se pudieron cargar los movimientos del banco seleccionado.",
      );
    } finally {
      if (latestBankRequestIdRef.current === bankId) {
        setIsLoadingBankDetail(false);
      }
    }
  }

  // Sincronización continua del borrador de auditoría hacia React y sessionStorage
  function syncBankAuditDraft(
    result: BankAuditSavePayload,
    activeAuditBankId?: string | null,
  ) {
    const { observedBalance, verifications, summary } = result;
    const bId = summary.bankId;

    const nextCountedBanks = { ...state.countedBanks, [bId]: observedBalance };
    const nextVerifs = { ...bankVerifications, [bId]: verifications };
    const nextSummaries = { ...bankSummaries, [bId]: summary };

    setState((s) => ({
      ...s,
      countedBanks: { ...s.countedBanks, [bId]: observedBalance },
    }));
    setBankVerifications(nextVerifs);
    setBankSummaries(nextSummaries);

    persistDraftPatch({
      countedBanks: nextCountedBanks,
      verificationsByBank: nextVerifs,
      unregisteredByBank: {},
      summariesByBank: nextSummaries,
      ...(activeAuditBankId !== undefined ? { activeAuditBankId } : {}),
    });
  }

  function handleBackFromAuditSubview(finalDraft: BankAuditSavePayload) {
    syncBankAuditDraft(finalDraft, null);
    latestBankRequestIdRef.current = null;
    setExpandedBankId(null);
    setActiveBankDetail(null);
    setIsLoadingBankDetail(false);
  }

  async function handleSwitchBankInSubview(
    newBankId: string,
    currentDraft: BankAuditSavePayload,
  ) {
    syncBankAuditDraft(currentDraft, newBankId);
    await handleOpenBankReconciliation(newBankId);
  }

  async function handleCorrectBankOperation(
    operation: Operation,
    input: BankCorrectionInput,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!closingShift) {
      return {
        ok: false,
        error: "No hay un turno activo para corregir esta operación.",
      };
    }

    const UUID_REGEX =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!operation.id || !UUID_REGEX.test(operation.id)) {
      return {
        ok: false,
        error: "El identificador de la operación original no es válido.",
      };
    }

    // 1. Resolver identificadores de sesión operativa y terminal
    let bId = terminalSession.businessId;
    let wId = terminalSession.workstationId;
    let token = terminalSession.sessionToken;
    let opMemberId = terminalSession.operatorMemberId;

    if (typeof window !== "undefined") {
      const raw = sessionStorage.getItem("cash_control_v2_terminal_session");
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed.token) token = parsed.token;
          if (parsed.workstationId) wId = parsed.workstationId;
          if (parsed.operatorMemberId) opMemberId = parsed.operatorMemberId;
        } catch { }
      }
    }

    if (!bId || !wId) {
      const ownerRes = await v2Client.getOwnerSession();
      if (ownerRes.ok && ownerRes.data) {
        if (!bId) bId = ownerRes.data.businessId;
        if (!wId && ownerRes.data.defaultWorkstation) {
          wId = ownerRes.data.defaultWorkstation.id;
        }
      }
    }

    if (!bId || !wId) {
      return {
        ok: false,
        error:
          "No se pudo identificar la empresa o estación de trabajo activa.",
      };
    }

    // 2. Resolver caja física y banco de reemplazo en tesorería V2
    let treasuryResources: TreasuryResourceItem[] = [];
    let cashBoxId = cash.id;
    let bankResourceId = input.bankResourceId;

    if (!UUID_REGEX.test(cashBoxId) || !UUID_REGEX.test(bankResourceId)) {
      const treasuryRes = await v2Client.getTreasuryResources();
      if (treasuryRes.ok && treasuryRes.data) {
        treasuryResources = treasuryRes.data;
      }
      if (!UUID_REGEX.test(cashBoxId)) {
        const cashBox =
          treasuryResources.find(
            (r) => r.type === "cash_box" && r.code !== "CASH-RESERVE",
          ) ?? treasuryResources.find((r) => r.type === "cash_box");
        if (cashBox) cashBoxId = cashBox.id;
      }
      if (!UUID_REGEX.test(bankResourceId)) {
        const matchedBank = treasuryResources.find(
          (r) =>
            r.type === "bank_account" &&
            (r.id === input.bankResourceId ||
              r.name.toLowerCase() === input.bankResourceId.toLowerCase() ||
              r.code.toLowerCase() === input.bankResourceId.toLowerCase()),
        );
        if (matchedBank) bankResourceId = matchedBank.id;
      }
    }

    if (!UUID_REGEX.test(cashBoxId)) {
      return {
        ok: false,
        error: "No se encontró el recurso de caja física en el sistema.",
      };
    }
    if (!UUID_REGEX.test(bankResourceId)) {
      return {
        ok: false,
        error: "El banco seleccionado no corresponde a un recurso válido.",
      };
    }

    // 3. Calcular monto y comisión de reemplazo según tipo de operación
    const replacementAmountCents = pesosToCents(input.amount);
    const commissionCalc = calculateCommission({
      amountCents: replacementAmountCents,
      operationType: operation.type,
      rules: commissionRules,
      effectiveAt: operation.createdAt,
    });
    const replacementCommissionOverrideCents = commissionCalc
      ? commissionCalc.commissionAmountCents
      : null;

    const isDeposit = operation.type === "deposito";
    const replacementSourceResourceId = isDeposit ? cashBoxId : bankResourceId;
    const replacementDestinationResourceId = isDeposit
      ? bankResourceId
      : cashBoxId;

    const reasonText =
      input.reason === "Otro" && input.reasonDetails?.trim()
        ? `${input.reason}: ${input.reasonDetails.trim()}`
        : input.reason.trim();

    const replacementSenderName = operation.senderName?.trim() || "Cliente";
    const replacementReceiverName =
      input.receiverName?.trim() ||
      operation.receiverName?.trim() ||
      "Beneficiario";
    const replacementCustomerAccountRef =
      isDeposit && input.destinationAccountLast4
        ? input.destinationAccountLast4
        : null;
    const replacementBankFolio =
      !isDeposit && input.bankFolio
        ? input.bankFolio
        : operation.bankFolio || null;

    // 4. Invocar RPC V2 canónica de corrección
    const idempotencyKey = `corr-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const correctionRes = await v2Client.correctOperation({
      businessId: bId,
      workstationId: wId,
      idempotencyKey,
      originalOperationId: operation.id,
      reason: reasonText,
      replacementAmountCents,
      replacementSourceResourceId,
      replacementDestinationResourceId,
      replacementSenderName,
      replacementReceiverName,
      sessionToken: token || null,
      operatorMemberId: opMemberId || null,
      replacementCustomerAccountRef,
      replacementBankFolio,
      replacementCommissionOverrideCents,
    });

    if (!correctionRes.ok) {
      return {
        ok: false,
        error:
          correctionRes.message ||
          `No se pudo corregir la operación (${correctionRes.code || "ERROR"}).`,
      };
    }

    // 5. Refrescar tesorería global y recargar los movimientos del banco activo
    await refreshFinancialData();

    if (activeBankDetail) {
      const bankIdToReload = activeBankDetail.bank.id;
      const refreshedRes = await v2Client.getShiftBankMovements(
        closingShift.id,
        bankIdToReload,
      );
      if (refreshedRes.ok && refreshedRes.data) {
        setActiveBankDetail(refreshedRes.data);
        setBankMovementsByBank((prev) => ({
          ...prev,
          [bankIdToReload]: refreshedRes.data.movements,
        }));
        const existingVerifs = bankVerifications[bankIdToReload] ?? {};
        const updatedSummary = computeBankReconciliationSummary({
          bankId: bankIdToReload,
          movements: refreshedRes.data.movements,
          verifications: existingVerifs,
          unregisteredMovements: [],
          observedBalanceStr: state.countedBanks[bankIdToReload] ?? "",
          expectedBalancePesos: refreshedRes.data.bank.currentBalancePesos,
        });
        const nextSummaries = {
          ...bankSummaries,
          [bankIdToReload]: updatedSummary,
        };
        setBankSummaries(nextSummaries);
        persistDraftPatch({ summariesByBank: nextSummaries });
      }
    }

    return { ok: true };
  }

  async function handleConfirm(observations: string): Promise<boolean> {
    if (state.isDone) return true;
    if (submitLockRef.current || isSubmitting) return false;

    const failWith = (message: string): false => {
      setCloseError(message);
      scrollToTop();
      return false;
    };

    if (isReadOnlySupport) {
      return failWith(
        `Tu participación actual es de apoyo (solo lectura). Solo el responsable actual del turno (${closingShift?.responsibleUserName || "Responsable del turno"}) o el Dueño pueden confirmar y cerrar el corte.`,
      );
    }

    if (!canClose) {
      return failWith(
        "No tienes permisos activos para cerrar este turno. Verifica que seas el responsable actual del turno o un Dueño con sesión vigente.",
      );
    }

    if (!story || !closingShift) {
      return failWith(
        "No se encontró un turno abierto cargado en pantalla para procesar el corte. Recarga la página e inténtalo de nuevo.",
      );
    }

    if (!hasActiveParticipation) {
      return failWith(
        "No se puede cerrar el corte porque tu usuario no tiene participación activa en el turno actual. Activa tu participación primero.",
      );
    }

    if (!hasCountedCashValues || !hasAllBankValues) {
      const missingDetails: string[] = [];
      if (!hasCountedCashValues) {
        missingDetails.push("conteo de efectivo físico en caja");
      }
      const missingBanks = bankDifferences
        .filter((b) => b.isPending)
        .map((b) => b.bankName);
      if (missingBanks.length > 0) {
        missingDetails.push(`saldo real de ${missingBanks.join(", ")}`);
      }
      return failWith(
        `Faltan datos obligatorios antes de cerrar el corte: ${missingDetails.join(" y ")}.`,
      );
    }

    if (hasAnyDifference && !observations.trim()) {
      return failWith(
        "Se detectaron diferencias entre el saldo en sistema y el conteo real. Es obligatorio escribir una observación explicando el motivo antes de cerrar el corte.",
      );
    }

    const reconciliation = {
      countedCashPhysical: totalCountedCashNumeric,
      banks: story.bankStories.map((bank) => ({
        bankId: bank.bankId,
        countedBalance: Number(state.countedBanks[bank.bankId] || 0),
      })),
    };

    const validationError = validateReconciliation(reconciliation);
    if (validationError) {
      return failWith(validationError);
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setCloseError(null);

    try {
      // 1. Resolver identificadores de sesión operativa y terminal
      let bId = terminalSession.businessId;
      let wId = terminalSession.workstationId;
      let token = terminalSession.sessionToken;
      let opMemberId = terminalSession.operatorMemberId;

      if (typeof window !== "undefined") {
        const raw = sessionStorage.getItem("cash_control_v2_terminal_session");
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed.token) token = parsed.token;
            if (parsed.workstationId) wId = parsed.workstationId;
            if (parsed.operatorMemberId) opMemberId = parsed.operatorMemberId;
          } catch { }
        }
      }

      if (!opMemberId && authenticatedUser?.userId) {
        opMemberId = authenticatedUser.userId;
      }

      if (!bId || !wId) {
        const ownerRes = await v2Client.getOwnerSession();
        if (ownerRes.ok && ownerRes.data) {
          if (!bId) bId = ownerRes.data.businessId;
          if (!wId && ownerRes.data.defaultWorkstation) {
            wId = ownerRes.data.defaultWorkstation.id;
          }
        }
      }

      if (!bId || !wId) {
        return failWith(
          "No se pudo identificar la empresa o la estación de trabajo activa para registrar el corte. Recarga la página o vuelve a iniciar sesión en la estación.",
        );
      }

      // 2. Obtener recursos de tesorería del Núcleo V2
      const UUID_REGEX =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      let treasuryResources: TreasuryResourceItem[] = [];
      const treasuryRes = await v2Client.getTreasuryResources();
      if (treasuryRes.ok && treasuryRes.data) {
        treasuryResources = treasuryRes.data;
      }

      let sourceCashId = cash.id;
      if (!sourceCashId || !UUID_REGEX.test(sourceCashId)) {
        const cashBox =
          treasuryResources.find(
            (r) => r.type === "cash_box" && r.code !== "CASH-RESERVE",
          ) ?? treasuryResources.find((r) => r.type === "cash_box");
        if (cashBox) sourceCashId = cashBox.id;
      }

      if (!sourceCashId || !UUID_REGEX.test(sourceCashId)) {
        return failWith(
          "No se encontró el recurso de tesorería de Caja 1 en el servidor. Verifica la configuración de tesorería o recarga la página.",
        );
      }

      let cash2ResourceId = cashReserve.id;
      if (!cash2ResourceId || !UUID_REGEX.test(cash2ResourceId)) {
        const cash2Box = treasuryResources.find(
          (r) => r.type === "cash_box" && r.code === "CASH-RESERVE",
        );
        if (cash2Box) cash2ResourceId = cash2Box.id;
      }

      // 3. Mapear conteo de efectivo (Caja 1 + Caja 2) a cashCounts en centavos enteros
      const countedAvailableCents =
        parseCurrencyToCents(state.countedAvailableCash) ??
        pesosToCents(countedAvailableNumeric);
      const countedReservedCents =
        parseCurrencyToCents(effectiveReservedStr) ??
        pesosToCents(countedReservedNumeric);
      const totalCountedCashCents =
        countedAvailableCents + countedReservedCents;
      const countedCash2Cents =
        parseCurrencyToCents(effectiveCash2Str) ??
        pesosToCents(countedCash2Numeric);

      if (
        !Number.isInteger(countedAvailableCents) ||
        countedAvailableCents < 0 ||
        !Number.isInteger(countedReservedCents) ||
        countedReservedCents < 0 ||
        totalCountedCashCents < 0 ||
        !Number.isInteger(totalCountedCashCents) ||
        !Number.isInteger(countedCash2Cents) ||
        countedCash2Cents < 0
      ) {
        return failWith(
          "El conteo de efectivo físico (Caja 1 y Caja 2) debe ser un monto válido mayor o igual a $0.00.",
        );
      }

      const cashCounts: CashCountItem[] = [
        {
          resource_id: sourceCashId,
          counted_amount_cents: totalCountedCashCents,
          notes: observations.trim() || null,
        },
      ];
      if (cash2ResourceId && UUID_REGEX.test(cash2ResourceId)) {
        cashCounts.push({
          resource_id: cash2ResourceId,
          counted_amount_cents: countedCash2Cents,
          notes: observations.trim() || null,
        });
      }

      // 4. Mapear saldos bancarios observados y movimientos auditados a bankAudits
      const bankAudits: BankAuditItem[] = [];
      for (const bankStory of story.bankStories) {
        let bankResourceId = bankStory.bankId;

        if (!UUID_REGEX.test(bankResourceId)) {
          const matchedBank = treasuryResources.find(
            (r) =>
              r.type === "bank_account" &&
              (r.name.toLowerCase() === bankStory.bankName.toLowerCase() ||
                r.code.toLowerCase() === bankStory.accountName.toLowerCase()),
          );
          if (matchedBank) {
            bankResourceId = matchedBank.id;
          }
        }

        if (!UUID_REGEX.test(bankResourceId)) {
          return failWith(
            `No se encontró en el servidor la cuenta bancaria "${bankStory.bankName}". Es posible que haya sido eliminada o desactivada; recarga la página para actualizar la lista.`,
          );
        }

        const rawValue = state.countedBanks[bankStory.bankId] ?? "";
        const parsedCents = parseCurrencyToCents(rawValue);
        const observedBalanceCents =
          parsedCents !== null
            ? parsedCents
            : pesosToCents(Number(rawValue) || 0);

        if (
          observedBalanceCents < 0 ||
          !Number.isInteger(observedBalanceCents)
        ) {
          return failWith(
            `El saldo real capturado para "${bankStory.bankName}" no es válido. Debe ser un importe mayor o igual a $0.00.`,
          );
        }

        // Mapear verificaciones revisadas del banco hacia public.bank_audit_items
        const verifsForBank = bankVerifications[bankStory.bankId] ?? {};
        const reviewedVerifs = Object.values(verifsForBank).filter(
          (v) => v.reviewStatus !== "pending",
        );

        let auditSubItems: BankAuditSubItem[] | undefined;
        if (reviewedVerifs.length > 0) {
          let movementsForBank = bankMovementsByBank[bankStory.bankId];
          if (!movementsForBank && closingShift.id) {
            const movRes = await v2Client.getShiftBankMovements(
              closingShift.id,
              bankStory.bankId,
            );
            if (movRes.ok && movRes.data) {
              movementsForBank = movRes.data.movements;
            }
          }

          const movementMap = new Map<string, ShiftBankMovement>(
            (movementsForBank ?? []).map((m) => [m.id, m]),
          );
          const storyMovementsMap = new Map(
            [...bankStory.entries, ...bankStory.outputs].map((m) => [m.id, m]),
          );

          auditSubItems = reviewedVerifs.map((v): BankAuditSubItem => {
            const v2Mov = movementMap.get(v.movementId);
            const fallbackMov = storyMovementsMap.get(v.movementId);

            let category: BankAuditSubItem["category"] = "other";
            if (v2Mov) {
              const normalized = getNormalizedBankOperationType(
                v2Mov.operationType,
                v2Mov.direction,
              );
              if (normalized === "deposito") {
                category = "deposit";
              } else if (normalized === "retiro") {
                category = "withdrawal";
              } else {
                category = "other";
              }
            } else if (fallbackMov) {
              category =
                fallbackMov.sourceType === "other_movement"
                  ? "other"
                  : fallbackMov.direction === "in"
                    ? "withdrawal"
                    : "deposit";
            }

            let verdict: BankAuditSubItem["verdict"] = "coincide";
            if (v.reviewStatus === "reviewed_with_difference") {
              if (v.discrepancyReason === "movimiento_no_localizado") {
                verdict = "falta_en_sistema";
              } else if (
                v.discrepancyReason === "importe_diferente" ||
                v.discrepancyReason === "diferencia_fecha_referencia"
              ) {
                verdict = "datos_incorrectos";
              } else {
                verdict = "genera_incidencia";
              }
            }

            const rawDate = v2Mov?.createdAt || fallbackMov?.registeredAt;
            const movementDate =
              rawDate && !Number.isNaN(Date.parse(rawDate))
                ? new Date(rawDate).toISOString().slice(0, 10)
                : null;

            const amountCents = v2Mov
              ? Math.abs(v2Mov.amountCents)
              : fallbackMov
                ? Math.abs(pesosToCents(fallbackMov.amount))
                : 0;

            const reasonLabel = v.discrepancyReason
              ? DISCREPANCY_LABELS[v.discrepancyReason]
              : null;
            const itemNote =
              [reasonLabel, v.notes?.trim()].filter(Boolean).join(" — ") ||
              null;

            return {
              bank_movement_ref:
                v.bankAppRef?.trim() ||
                v.voucherRef?.trim() ||
                v2Mov?.bankFolio ||
                v2Mov?.operationFolio ||
                fallbackMov?.folio ||
                v.movementId,
              movement_date: movementDate,
              category,
              amount_cents: amountCents,
              verdict,
              notes: itemNote,
            };
          });
        }

        const bankSummary = bankSummaries[bankStory.bankId];
        const bankNote = bankSummary
          ? `Auditoría bancaria: ${bankSummary.reviewedMovements}/${bankSummary.totalMovements} movimientos revisados${bankSummary.movementsWithDifferences > 0 ? ` (${bankSummary.movementsWithDifferences} con diferencia)` : ""}.`
          : null;

        bankAudits.push({
          resource_id: bankResourceId,
          observed_balance_cents: observedBalanceCents,
          notes: bankNote,
          ...(auditSubItems && auditSubItems.length > 0
            ? { items: auditSubItems }
            : {}),
        });
      }

      // 5. Clave de idempotencia única
      const idempotencyKey = `cut-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const auditedShiftIds =
        closingShift.id && UUID_REGEX.test(closingShift.id)
          ? [closingShift.id]
          : undefined;

      // 6. Invocar únicamente v2Client.performCut
      const cutParams: PerformCutParams = {
        businessId: bId,
        workstationId: wId,
        idempotencyKey,
        auditedShiftIds,
        cashCounts,
        bankAudits,
        sessionToken: token || null,
        operatorMemberId: opMemberId || null,
        notes: observations.trim() || null,
      };

      const cutResult = await v2Client.performCut(cutParams);

      if (!cutResult.ok) {
        const errMsg =
          cutResult.message ||
          `El servidor rechazó el cierre del corte (código: ${cutResult.code || "UNKNOWN"}).`;
        return failWith(errMsg);
      }

      const confirmedCut = cutResult.data;

      // 7. Refrescar datos contables locales
      reconcileAfterShiftClosing(reconciliation);
      await refreshFinancialData();

      // 8. Estado final de corte (considerando Caja 1 + Caja 2 + bancos)
      const totalDifference =
        (cashDifference || 0) +
        (cash2Difference || 0) +
        bankDifferences.reduce((sum, b) => sum + (b.difference || 0), 0);
      const hasAnyShortage =
        Math.round((cashDifference || 0) * 100) < 0 ||
        Math.round((cash2Difference || 0) * 100) < 0 ||
        bankDifferences.some(
          (b) => b.difference !== null && Math.round(b.difference * 100) < 0,
        );
      const closingStatus: "balanced" | "shortage" | "surplus" =
        confirmedCut.has_differences
          ? Math.round(totalDifference * 100) < 0
            ? "shortage"
            : Math.round(totalDifference * 100) > 0
              ? "surplus"
              : hasAnyShortage
                ? "shortage"
                : "surplus"
          : "balanced";

      const shiftCommissions = {
        total: story.commissionProfit.totalCommissionProfit,
        cash: story.commissionProfit.cashCommissionProfit,
        bank: story.commissionProfit.bankCommissionProfit,
        deposits: story.commissionProfit.depositCommissionProfit,
        withdrawals: story.commissionProfit.withdrawalCommissionProfit,
        operationsCount:
          story.commissionProfit.cashMovements.length +
          story.commissionProfit.bankMovements.length,
      };

      const closedShiftWithClosing: Shift = {
        ...closingShift,
        status: "closed",
        closedAt: new Date().toISOString(),
        commissions: shiftCommissions,
        closing: {
          status: closingStatus,
          closedAt: new Date().toISOString(),
          closedByUserId:
            authenticatedUser?.userId ?? closingShift.responsibleUserId,
          closedByUserName:
            authenticatedUser?.userName ?? closingShift.responsibleUserName,
          expectedCashPhysical: story.expectedCash,
          countedCashPhysical: totalCountedCashNumeric,
          expectedReservedCash: story.reservedCash.total,
          countedReservedCash: countedReservedNumeric,
          expectedCash2: expectedCash2Balance,
          countedCash2: countedCash2Numeric,
          banks: bankDifferences.map((b) => ({
            bankId: b.bankId,
            bankName: b.bankName,
            expectedBalance: b.expectedBalance,
            countedBalance: b.countedBalance ?? 0,
            difference: b.difference ?? 0,
          })),
          totalDifference,
          commissions: shiftCommissions,
          observations: observations.trim() || undefined,
        },
      };

      if (closingShift?.id) {
        clearBankAuditDraft(closingShift.id);
      }

      // Fijar vista de resultado antes de limpiar los contextos globales para evitar parpadeo
      setState((current) => ({
        ...current,
        status: closingStatus,
        isDone: true,
        closedShift: closedShiftWithClosing,
      }));

      const cutFolioLabel = confirmedCut.folio
        ? ` (Folio: ${confirmedCut.folio})`
        : "";
      const closingDetail =
        closingStatus === "balanced"
          ? "Saldos cuadrados sin diferencias."
          : closingStatus === "shortage"
            ? "Cerrado con faltante registrado en incidencias."
            : "Cerrado con sobrante registrado en incidencias.";
      showSuccess(
        `El turno ${closingShift.folio} se cerró correctamente${cutFolioLabel}. ${closingDetail} Comisiones del turno: ${formatCurrency(shiftCommissions.total)}.`,
        "Corte de caja finalizado",
      );

      // 9. Sincronizar de inmediato los contextos de sesión, terminal y turnos
      // para reflejar "Sin participación" y "Sin turno abierto" en toda la barra superior
      terminalSession.clearSession();
      await Promise.all([
        refreshSessionData(),
        refreshShifts(),
        terminalSession.refreshStatus(bId, wId, null),
      ]);
      return true;
    } catch (err) {
      return failWith(
        err instanceof Error
          ? `No se pudo completar el corte de caja: ${err.message}`
          : "Ocurrió un error inesperado de conexión o del sistema al registrar el corte de caja. Verifica tu conexión e inténtalo nuevamente.",
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  // Vista de éxito del corte confirmado
  if (state.isDone && state.closedShift) {
    return (
      <div className="space-y-6">
        <CashClosingResult shift={state.closedShift} />
      </div>
    );
  }

  // Avance secuencial obligatorio (Regla 5.2): completar Paso 1 antes de Paso 2,
  // y Paso 2 antes de Paso 3. Retroceso siempre libre.
  // En modo solo lectura (Apoyo), se permite recorrer los pasos para consulta sin editar.
  const canGoToStep2 = hasCountedCashValues || isReadOnlySupport;
  const canGoToStep3 =
    (hasCountedCashValues && hasAllBankValues) || isReadOnlySupport;

  const goToStep = (step: 1 | 2 | 3) => {
    const isMovingForward = step > activeStep;
    if (isMovingForward) {
      if (step === 2 && !canGoToStep2) return;
      if (step === 3 && !canGoToStep3) return;
    }

    if (step !== 2 && expandedBankId) {
      latestBankRequestIdRef.current = null;
      setExpandedBankId(null);
      setActiveBankDetail(null);
      setIsLoadingBankDetail(false);
      persistDraftPatch({ activeAuditBankId: null });
    }
    setActiveStep(step);
    scrollToTop();
  };

  const pendingBankNames = bankDifferences
    .filter((b) => b.isPending)
    .map((b) => b.bankName);

  return (
    <div ref={pageTopRef} className="space-y-6">
      <PageHeader
        title="Corte de caja"
        description="Verifica el efectivo físico, concilia tus cuentas bancarias y confirma el cierre del turno."
        className="mb-0"
      />

      {/* Alerta de error si ocurre */}
      {closeError && (
        <div
          role="alert"
          className="cc-panel-inset flex items-center gap-3 rounded-2xl border-rose-200 p-4 text-sm font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
        >
          <IconBadge icon={AlertTriangle} tone="rose" size="sm" />
          <span>{closeError}</span>
        </div>
      )}

      {/* Aviso de solo lectura para Participante de Apoyo (Regla 16.4) */}
      {isReadOnlySupport && (
        <div className="cc-panel-inset flex items-start gap-3 rounded-2xl border-amber-300/80 p-4 dark:border-amber-500/35">
          <IconBadge icon={ShieldAlert} tone="amber" size="sm" />
          <div className="text-sm text-slate-900 dark:text-white">
            <p className="font-bold text-amber-900 dark:text-amber-300">
              Modo solo lectura (Participante de apoyo)
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Solo el responsable actual del turno (
              <strong className="text-slate-900 dark:text-white">
                {closingShift.responsibleUserName || "Responsable del turno"}
              </strong>
              ) o el dueño pueden capturar y confirmar el corte de caja.
            </p>
          </div>
        </div>
      )}

      {/* Encabezado compacto del corte */}
      <ShiftClosingHeader
        shift={closingShift}
        isCounting={state.isCounting}
        isDone={state.isDone}
        reconciliationStatus={globalReconciliationStatus}
      />

      {/* Barra guiada de 3 pasos (navegable libremente según Sección 5.1) */}
      <nav
        aria-label="Pasos del corte de caja"
        className="grid gap-3 sm:grid-cols-3"
      >
        {/* Paso 1: Efectivo */}
        <button
          type="button"
          onClick={() => goToStep(1)}
          className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${activeStep === 1
            ? "border-blue-500 bg-white ring-2 ring-blue-500/25 shadow-sm dark:border-blue-500 dark:bg-slate-800"
            : "cc-surface-card hover:border-slate-300 dark:hover:border-slate-600"
            }`}
        >
          <IconBadge
            icon={
              hasCountedCashValues
                ? hasCashDifference
                  ? AlertTriangle
                  : CheckCircle2
                : Banknote
            }
            tone={
              hasCountedCashValues
                ? hasCashDifference
                  ? "amber"
                  : "mint"
                : activeStep === 1
                  ? "blue"
                  : "neutral"
            }
            size="md"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400">
              Paso 1
            </p>
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
              Efectivo en caja
            </p>
            <p
              className={`truncate text-xs font-medium ${!hasCountedCashValues
                ? "text-slate-500 dark:text-slate-400"
                : hasCashDifference
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-emerald-700 dark:text-emerald-400"
                }`}
            >
              {!hasCountedCashValues
                ? "Pendiente de contar"
                : hasCashDifference
                  ? "Capturado con diferencia"
                  : "Cuadrado exacto"}
            </p>
          </div>
        </button>

        {/* Paso 2: Bancos */}
        <button
          type="button"
          onClick={() => goToStep(2)}
          disabled={!canGoToStep2 && activeStep < 2}
          title={
            !canGoToStep2 && activeStep < 2
              ? "Completa primero el conteo de efectivo en el Paso 1"
              : undefined
          }
          className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${activeStep === 2
            ? "border-blue-500 bg-white ring-2 ring-blue-500/25 shadow-sm dark:border-blue-500 dark:bg-slate-800"
            : "cc-surface-card hover:border-slate-300 dark:hover:border-slate-600"
            }`}
        >
          <IconBadge
            icon={
              hasAllBankValues && bankDifferences.length > 0
                ? hasBankDifference
                  ? AlertTriangle
                  : CheckCircle2
                : Building2
            }
            tone={
              hasAllBankValues && bankDifferences.length > 0
                ? hasBankDifference
                  ? "amber"
                  : "mint"
                : activeStep === 2
                  ? "blue"
                  : "neutral"
            }
            size="md"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400">
              Paso 2
            </p>
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
              Bancos y auditoría
            </p>
            <p
              className={`truncate text-xs font-medium ${!hasAllBankValues
                ? "text-slate-500 dark:text-slate-400"
                : hasBankDifference
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-emerald-700 dark:text-emerald-400"
                }`}
            >
              {bankDifferences.length === 0
                ? "Sin cuentas bancarias"
                : !hasAllBankValues
                  ? `${capturedBanksCount} de ${bankDifferences.length} capturados`
                  : hasBankDifference
                    ? "Capturados con diferencia"
                    : "Todos cuadrados"}
            </p>
          </div>
        </button>

        {/* Paso 3: Resumen y cierre */}
        <button
          type="button"
          onClick={() => goToStep(3)}
          disabled={!canGoToStep3 && activeStep < 3}
          title={
            !canGoToStep3 && activeStep < 3
              ? "Completa primero los pasos de Efectivo y Bancos"
              : undefined
          }
          className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${activeStep === 3
            ? "border-blue-500 bg-white ring-2 ring-blue-500/25 shadow-sm dark:border-blue-500 dark:bg-slate-800"
            : "cc-surface-card hover:border-slate-300 dark:hover:border-slate-600"
            }`}
        >
          <IconBadge
            icon={ClipboardCheck}
            tone={
              !isReconciliationPending
                ? hasAnyDifference
                  ? "amber"
                  : "mint"
                : activeStep === 3
                  ? "blue"
                  : "neutral"
            }
            size="md"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-400">
              Paso 3
            </p>
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
              Resumen y cierre
            </p>
            <p
              className={`truncate text-xs font-medium ${isReconciliationPending
                ? "text-slate-500 dark:text-slate-400"
                : hasAnyDifference
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-emerald-700 dark:text-emerald-400"
                }`}
            >
              {isReconciliationPending
                ? `Faltan ${missingItems.filter((m) => m.step !== 3).length} por capturar`
                : "Listo para confirmar"}
            </p>
          </div>
        </button>
      </nav>

      {/* PASO 1: Conteo de Efectivo Físico */}
      {activeStep === 1 && (
        <div className="space-y-4">
          <CashCountForm
            expectedAvailableCash={story.availableCash}
            expectedReservedCash={story.reservedCash.total}
            expectedTotalCash={story.expectedCash}
            expectedCash2={expectedCash2Balance}
            pendingWithdrawalsCount={story.reservedCash.movements.length}
            countedAvailableCash={state.countedAvailableCash}
            countedReservedCash={state.countedReservedCash}
            countedCash2={state.countedCash2}
            onCountedAvailableChange={(val) => {
              setState((s) => ({ ...s, countedAvailableCash: val }));
              persistDraftPatch({ countedAvailableCash: val });
            }}
            onCountedReservedChange={(val) => {
              setState((s) => ({ ...s, countedReservedCash: val }));
              persistDraftPatch({ countedReservedCash: val });
            }}
            onCountedCash2Change={(val) => {
              setState((s) => ({ ...s, countedCash2: val }));
              persistDraftPatch({ countedCash2: val });
            }}
            onSubmitStep={() => {
              if (canGoToStep2) goToStep(2);
            }}
            disabled={isSubmitting || isReadOnlySupport}
          />

          <div className="cc-surface-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {hasCountedCashValues
                ? "Efectivo capturado. Presiona Continuar (o Enter) para pasar a Bancos."
                : "Ingresa el efectivo contado en caja para poder continuar al Paso 2."}
            </p>
            <button
              type="button"
              onClick={() => goToStep(2)}
              disabled={!canGoToStep2}
              className="btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Continuar a Bancos</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* PASO 2: Conciliación Bancaria (con auditoría bancaria en modal amplio) */}
      {activeStep === 2 && (
        <div className="space-y-4">
          <BankReconciliationForm
            bankStories={story.bankStories}
            countedBanks={state.countedBanks}
            bankSummaries={bankSummaries}
            expandedBankId={expandedBankId}
            onCountedBankChange={(bankId, val) => {
              const nextBanks = { ...state.countedBanks, [bankId]: val };
              setState((s) => ({ ...s, countedBanks: nextBanks }));

              const existingSum = bankSummaries[bankId];
              if (existingSum) {
                const nextSummaries = {
                  ...bankSummaries,
                  [bankId]: recomputeSummaryObservedBalance(existingSum, val),
                };
                setBankSummaries(nextSummaries);
                persistDraftPatch({
                  countedBanks: nextBanks,
                  summariesByBank: nextSummaries,
                });
              } else {
                persistDraftPatch({ countedBanks: nextBanks });
              }
            }}
            onOpenBankReconciliation={handleOpenBankReconciliation}
            onSubmitStep={() => {
              if (canGoToStep3) goToStep(3);
            }}
            disabled={isSubmitting}
            readOnly={isReadOnlySupport}
          />

          {/* Modal de Auditoría Bancaria (sin doble scroll y con contexto fijo del banco) */}
          {expandedBankId &&
            (!isLoadingBankDetail &&
              activeBankDetail &&
              activeBankDetail.bank.id === expandedBankId ? (
              <BankReconciliationDetailView
                key={activeBankDetail.bank.id}
                shiftId={closingShift.id}
                bankData={activeBankDetail}
                banksList={story.bankStories.map((b) => {
                  const diffInfo = bankDifferences.find(
                    (d) => d.bankId === b.bankId,
                  );
                  const movementsCount =
                    bankSummaries[b.bankId]?.totalMovements ??
                    b.entries.length + b.outputs.length;
                  return {
                    id: b.bankId,
                    code: b.accountName,
                    name: b.bankName,
                    movementsCount,
                    isCaptured: diffInfo ? !diffInfo.isPending : false,
                    hasDifference:
                      diffInfo?.difference !== null &&
                      diffInfo?.difference !== undefined &&
                      Math.round(diffInfo.difference * 100) !== 0,
                  };
                })}
                onSelectBank={handleSwitchBankInSubview}
                initialObservedBalance={
                  state.countedBanks[activeBankDetail.bank.id] ?? ""
                }
                initialVerifications={
                  bankVerifications[activeBankDetail.bank.id]
                }
                onSyncDraft={(draft) => syncBankAuditDraft(draft)}
                onBackToClosing={handleBackFromAuditSubview}
                onCorrectOperation={handleCorrectBankOperation}
                readOnly={isReadOnlySupport}
              />
            ) : (
              <ModalShell
                title={`Auditar banco · ${story.bankStories.find((b) => b.bankId === expandedBankId)
                  ?.bankName ?? "Cargando..."
                  }`}
                description="Consultando los movimientos bancarios del turno..."
                maxWidth="2xl"
                onClose={() => {
                  latestBankRequestIdRef.current = null;
                  setExpandedBankId(null);
                  setActiveBankDetail(null);
                  setIsLoadingBankDetail(false);
                  persistDraftPatch({ activeAuditBankId: null });
                }}
              >
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-sm font-semibold text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
                  <span>
                    Cargando movimientos de{" "}
                    {story.bankStories.find((b) => b.bankId === expandedBankId)
                      ?.bankName ?? "la cuenta"}
                    ...
                  </span>
                </div>
              </ModalShell>
            ))}

          <div className="cc-surface-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => goToStep(1)}
              className="btn-secondary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Volver a Efectivo</span>
            </button>

            <div className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
              {pendingBankNames.length > 0 && (
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  Falta capturar saldo de: {pendingBankNames.join(", ")}
                </p>
              )}
              <button
                type="button"
                onClick={() => goToStep(3)}
                disabled={!canGoToStep3}
                className="btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Continuar a Resumen</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PASO 3: Resumen Final, Confirmación y Trazabilidad */}
      {activeStep === 3 && (
        <div className="space-y-5">
          <CommissionProfitCard
            isOwner={isOwner}
            total={story.commissionProfit.totalCommissionProfit}
            depositTotal={story.commissionProfit.depositCommissionProfit}
            withdrawalTotal={story.commissionProfit.withdrawalCommissionProfit}
            cashTotal={story.commissionProfit.cashCommissionProfit}
            bankTotal={story.commissionProfit.bankCommissionProfit}
            bankBreakdown={story.commissionProfit.bankBreakdown}
          />

          <CashClosingConfirmationSection
            expectedCash={story.expectedCash}
            countedCash={totalCountedCashNumeric}
            cashDifference={cashDifference}
            expectedCash2={expectedCash2Balance}
            countedCash2={countedCash2Numeric}
            cash2Difference={cash2Difference}
            bankStories={story.bankStories}
            countedBanks={state.countedBanks}
            bankSummaries={bankSummaries}
            observations={state.observations}
            onObservationsChange={(val) => {
              setState((s) => ({ ...s, observations: val }));
              persistDraftPatch({ observations: val });
            }}
            canConfirm={canClose}
            hasActiveParticipation={hasActiveParticipation}
            isReadOnlySupport={isReadOnlySupport}
            responsibleName={closingShift.responsibleUserName}
            missingItems={missingItems}
            onGoToStep={goToStep}
            isActivatingParticipation={isActivatingParticipation}
            onActivateParticipation={handleActivateParticipationInClosing}
            isSubmitting={isSubmitting}
            closeError={closeError}
            onConfirm={handleConfirm}
          />

          <div className="flex justify-start">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Volver a Bancos</span>
            </button>
          </div>

          {/* Trazabilidad y línea de tiempo preservadas en desplegable discreto */}
          <details className="cc-surface-card group p-5 transition">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white">
              <span>
                Ver línea de tiempo y detalle de movimientos del turno
              </span>
              <span className="text-xs font-semibold text-blue-600 dark:text-sky-400 transition-transform group-open:rotate-180">
                ▼
              </span>
            </summary>
            <div className="mt-5 space-y-6 border-t border-slate-100 dark:border-slate-700/70 pt-5">
              <FinancialTimelineCard timeline={story.timeline} />
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
