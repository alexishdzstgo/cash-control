"use client";

import { useEffect, useMemo, useState } from "react";
import { OperationCorrectionModal } from "@/components/history/OperationCorrectionModal";
import { ModalShell } from "@/components/shared/ModalShell";
import { SelectField } from "@/components/shared/SelectField";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CheckCheck,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  HelpCircle,
  Landmark,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "@/components/system/icons";
import { Badge } from "@/components/ui/badge";
import type {
  BankReconciliationSummary,
  MovementVerificationState,
  ShiftBankMovement,
  ShiftBankMovementsData,
} from "@/lib/api-v2/types";
import {
  type BankAuditSortDirection,
  type BankAuditSortField,
  computeBankReconciliationSummary,
  createDefaultMovementVerification,
  getNormalizedBankOperationType,
  isBankMovementAuditable,
  shiftBankMovementToOperation,
  sortBankMovements,
  toggleMovementAudited,
} from "@/lib/bankReconciliation";
import { formatCurrency, sanitizeCurrencyInputValue } from "@/lib/formatters";
import type { Operation } from "@/types/operation";
import { BankAuditTableRow } from "./BankAuditTableRow";

type StatusFilterTab = "all" | "pending" | "reviewed";
type OpTypeFilterTab = "all" | "deposito" | "retiro" | "otros" | "fondos";

export interface BankSelectorItem {
  id: string;
  code: string;
  name: string;
  movementsCount?: number;
  isCaptured?: boolean;
  hasDifference?: boolean;
}

export interface BankCorrectionInput {
  amount: number;
  bankResourceId: string;
  bankFolio?: string;
  destinationAccountLast4?: string;
  receiverName?: string;
  reason: string;
  reasonDetails?: string;
}

export interface BankAuditSavePayload {
  observedBalance: string;
  verifications: Record<string, MovementVerificationState>;
  summary: BankReconciliationSummary;
}

interface BankReconciliationDetailViewProps {
  shiftId: string;
  bankData: ShiftBankMovementsData;
  banksList?: BankSelectorItem[];
  onSelectBank?: (bankId: string, currentDraft: BankAuditSavePayload) => void;
  initialObservedBalance: string;
  initialVerifications?: Record<string, MovementVerificationState>;
  onSyncDraft: (draft: BankAuditSavePayload) => void;
  onBackToClosing: (finalDraft: BankAuditSavePayload) => void;
  onCorrectOperation: (
    operation: Operation,
    input: BankCorrectionInput,
  ) => Promise<{ ok: boolean; error?: string }>;
  readOnly?: boolean;
}

function SortIndicator({
  active,
  direction,
}: {
  active: boolean;
  direction: BankAuditSortDirection;
}) {
  if (!active) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
  return direction === "asc" ? (
    <ArrowUp className="h-3 w-3 text-blue-600" />
  ) : (
    <ArrowDown className="h-3 w-3 text-blue-600" />
  );
}

export function BankReconciliationDetailView({
  shiftId,
  bankData,
  banksList = [],
  onSelectBank,
  initialObservedBalance,
  initialVerifications = {},
  onSyncDraft,
  onBackToClosing,
  onCorrectOperation,
  readOnly = false,
}: BankReconciliationDetailViewProps) {
  const { bank, movements } = bankData;

  const [observedBalanceStr, setObservedBalanceStr] = useState<string>(
    initialObservedBalance || "",
  );

  // Sincroniza cambios hechos directamente en el input de la fila del banco padre
  useEffect(() => {
    setObservedBalanceStr(initialObservedBalance || "");
  }, [initialObservedBalance]);

  const [verifications, setVerifications] = useState<
    Record<string, MovementVerificationState>
  >(() => {
    const map: Record<string, MovementVerificationState> = {};
    for (const m of movements) {
      map[m.id] = initialVerifications[m.id]
        ? { ...initialVerifications[m.id] }
        : createDefaultMovementVerification(m);
    }
    return map;
  });

  // Sincroniza nuevos movimientos (ej. tras una corrección de operación) sin perder checks ya marcados
  useEffect(() => {
    setVerifications((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const m of movements) {
        if (!next[m.id]) {
          next[m.id] = createDefaultMovementVerification(m);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [movements]);

  // Filtros y productividad para 50+ movimientos diarios
  const [typeFilter, setTypeFilter] = useState<OpTypeFilterTab>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilterTab>("all");
  const [hideAudited, setHideAudited] = useState(false);
  const [showAdjustedMovements, setShowAdjustedMovements] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<BankAuditSortField>("time");
  const [sortDir, setSortDir] = useState<BankAuditSortDirection>("asc");

  // Modal de corrección de operación (idéntico al módulo Historial)
  const [movementToCorrect, setMovementToCorrect] =
    useState<ShiftBankMovement | null>(null);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);
  const [correctionFeedback, setCorrectionFeedback] = useState<string | null>(
    null,
  );

  const operationToCorrect = useMemo(
    () =>
      movementToCorrect
        ? shiftBankMovementToOperation(
            movementToCorrect,
            bank.id,
            bank.name,
            shiftId,
          )
        : null,
    [movementToCorrect, bank.id, bank.name, shiftId],
  );

  const buildPayload = (
    nextObs: string,
    nextVerifs: Record<string, MovementVerificationState>,
  ): BankAuditSavePayload => ({
    observedBalance: nextObs,
    verifications: nextVerifs,
    summary: computeBankReconciliationSummary({
      bankId: bank.id,
      movements,
      verifications: nextVerifs,
      unregisteredMovements: [],
      observedBalanceStr: nextObs,
      expectedBalancePesos: bank.currentBalancePesos,
    }),
  });

  const summary = useMemo(
    () =>
      computeBankReconciliationSummary({
        bankId: bank.id,
        movements,
        verifications,
        unregisteredMovements: [],
        observedBalanceStr,
        expectedBalancePesos: bank.currentBalancePesos,
      }),
    [
      bank.id,
      bank.currentBalancePesos,
      movements,
      verifications,
      observedBalanceStr,
    ],
  );

  // Saldo acumulado auditado en vivo: Saldo inicial + entradas palomeadas - salidas palomeadas.
  // Se mantiene separado de "Saldo app" (Opción B) para no ocultar diferencias reales contra el celular.
  const auditedBalanceCents = useMemo(() => {
    let cents = bank.openingBalanceCents;
    for (const m of movements) {
      if (!isBankMovementAuditable(m)) continue;
      if (verifications[m.id]?.reviewStatus === "reviewed_ok") {
        cents += m.signedAmountCents;
      }
    }
    return cents;
  }, [bank.openingBalanceCents, movements, verifications]);
  const auditedBalancePesos = auditedBalanceCents / 100;

  const handleToggleAudited = (movementId: string, isAudited: boolean) => {
    if (readOnly) return;
    const current =
      verifications[movementId] ??
      createDefaultMovementVerification({ id: movementId, bankFolio: "" });
    const nextMap = {
      ...verifications,
      [movementId]: toggleMovementAudited(current, isAudited),
    };
    setVerifications(nextMap);
    onSyncDraft(buildPayload(observedBalanceStr, nextMap));
  };

  const handleAuditVisible = () => {
    if (readOnly) return;
    const nextMap = { ...verifications };
    for (const m of visibleSortedMovements) {
      if (!isBankMovementAuditable(m)) continue;
      const curr = nextMap[m.id] ?? createDefaultMovementVerification(m);
      nextMap[m.id] = toggleMovementAudited(curr, true);
    }
    setVerifications(nextMap);
    onSyncDraft(buildPayload(observedBalanceStr, nextMap));
  };

  const handleResetAll = () => {
    if (readOnly) return;
    const nextMap: Record<string, MovementVerificationState> = {};
    for (const m of movements) {
      nextMap[m.id] = createDefaultMovementVerification(m);
    }
    setVerifications(nextMap);
    setObservedBalanceStr("");
    onSyncDraft(buildPayload("", nextMap));
  };

  const handleApplyAuditedBalance = () => {
    if (readOnly) return;
    const nextVal = auditedBalancePesos.toFixed(2);
    setObservedBalanceStr(nextVal);
    onSyncDraft(buildPayload(nextVal, verifications));
  };

  const handleToggleSort = (field: BankAuditSortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir("desc");
    }
  };

  const handleOpenCorrection = (movement: ShiftBankMovement) => {
    if (readOnly) return;
    setCorrectionError(null);
    setCorrectionFeedback(null);
    setMovementToCorrect(movement);
  };

  const handleConfirmCorrection = async (input: BankCorrectionInput) => {
    if (!operationToCorrect) return;
    setIsSavingCorrection(true);
    setCorrectionError(null);
    try {
      const result = await onCorrectOperation(operationToCorrect, input);
      if (!result.ok) {
        setCorrectionError(
          result.error || "No se pudo guardar la corrección de la operación.",
        );
        return;
      }
      const folioLabel = operationToCorrect.bankFolio || operationToCorrect.id;
      setMovementToCorrect(null);
      setCorrectionFeedback(
        `Operación ${folioLabel} corregida correctamente. Los saldos y movimientos del turno fueron actualizados.`,
      );
    } catch (err) {
      setCorrectionError(
        err instanceof Error
          ? err.message
          : "Error inesperado al corregir la operación.",
      );
    } finally {
      setIsSavingCorrection(false);
    }
  };

  const auditableMovements = useMemo(
    () => movements.filter(isBankMovementAuditable),
    [movements],
  );
  const nonAuditableMovements = useMemo(
    () => movements.filter((m) => !isBankMovementAuditable(m)),
    [movements],
  );

  // Contadores de Depósitos vs Retiros vs Otros vs Fondos (solo movimientos vigentes que aparecen en la app bancaria)
  const typeCounts = useMemo(() => {
    let deposits = 0;
    let withdrawals = 0;
    let others = 0;
    let funds = 0;
    for (const m of auditableMovements) {
      const kind = getNormalizedBankOperationType(m.operationType, m.direction);
      if (kind === "deposito") deposits++;
      else if (kind === "retiro") withdrawals++;
      else if (
        kind === "fondo_ingreso" ||
        kind === "fondo_egreso" ||
        kind === "fondo_transferencia"
      ) {
        funds++;
      } else {
        others++;
      }
    }
    return {
      all: auditableMovements.length,
      deposits,
      withdrawals,
      others,
      funds,
    };
  }, [auditableMovements]);

  // Filtrado continuo + ocultado por defecto de anulados/espejo + ordenamiento por Hora o Monto
  const visibleSortedMovements = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = movements.filter((m) => {
      const auditable = isBankMovementAuditable(m);
      if (!auditable && !showAdjustedMovements) {
        return false;
      }

      const kind = getNormalizedBankOperationType(m.operationType, m.direction);
      if (auditable) {
        if (typeFilter === "otros") {
          if (
            kind !== "otro_ingreso" &&
            kind !== "otro_egreso" &&
            kind !== "otro_cobro_tienda" &&
            kind !== "otro_pago_tienda"
          ) {
            return false;
          }
        } else if (typeFilter === "fondos") {
          if (
            kind !== "fondo_ingreso" &&
            kind !== "fondo_egreso" &&
            kind !== "fondo_transferencia"
          ) {
            return false;
          }
        } else if (typeFilter !== "all" && kind !== typeFilter) {
          return false;
        }
      } else if (typeFilter !== "all") {
        return false;
      }

      const v = verifications[m.id];
      const isAudited = v?.reviewStatus === "reviewed_ok";

      if (auditable) {
        if (hideAudited && isAudited) return false;
        if (statusFilter === "pending" && isAudited) return false;
        if (statusFilter === "reviewed" && !isAudited) return false;
      } else if (statusFilter !== "all") {
        return false;
      }

      if (query) {
        const haystack = [
          m.operationFolio || "",
          m.bankFolio || "",
          m.customerAccountRef || "",
          m.concept || "",
          m.senderName || "",
          m.receiverName || "",
          m.operatorName || "",
          String(m.amountPesos),
          m.amountPesos.toFixed(2),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });

    return sortBankMovements(filtered, sortBy, sortDir);
  }, [
    movements,
    verifications,
    typeFilter,
    statusFilter,
    hideAudited,
    showAdjustedMovements,
    searchQuery,
    sortBy,
    sortDir,
  ]);

  const filteredSubtotalPesos = useMemo(
    () =>
      visibleSortedMovements
        .filter(isBankMovementAuditable)
        .reduce((sum, m) => sum + m.amountPesos, 0),
    [visibleSortedMovements],
  );

  const resolveObservedOnFinish = () => {
    if (
      !readOnly &&
      observedBalanceStr.trim() === "" &&
      summary.reviewedMovements > 0
    ) {
      return auditedBalancePesos.toFixed(2);
    }
    return observedBalanceStr;
  };

  const handleBankChange = (newBankId: string) => {
    if (newBankId === bank.id || !onSelectBank) return;
    const nextObs = resolveObservedOnFinish();
    if (nextObs !== observedBalanceStr) {
      setObservedBalanceStr(nextObs);
    }
    onSelectBank(newBankId, buildPayload(nextObs, verifications));
  };

  const handleCloseModal = () => {
    onBackToClosing(buildPayload(observedBalanceStr, verifications));
  };

  const handleFinishAudit = () => {
    const nextObs = resolveObservedOnFinish();
    if (nextObs !== observedBalanceStr) {
      setObservedBalanceStr(nextObs);
    }
    onBackToClosing(buildPayload(nextObs, verifications));
  };

  const nextPendingBank = useMemo(() => {
    if (!onSelectBank || banksList.length <= 1) return null;
    const isAuditablePending = (b: BankSelectorItem) =>
      b.id !== bank.id && !b.isCaptured && (b.movementsCount ?? 1) > 0;
    const currentIndex = banksList.findIndex((b) => b.id === bank.id);
    const after = banksList.slice(currentIndex + 1).find(isAuditablePending);
    if (after) return after;
    return (
      banksList.slice(0, Math.max(0, currentIndex)).find(isAuditablePending) ??
      null
    );
  }, [banksList, bank.id, onSelectBank]);

  const isAuditCompleteNoDiff =
    movements.length > 0 &&
    summary.pendingMovements === 0 &&
    summary.movementsWithDifferences === 0;

  const parsedObserved =
    observedBalanceStr.trim() === "" ? NaN : Number(observedBalanceStr);
  const isObservedCaptured = !Number.isNaN(parsedObserved);
  const balanceDifference = isObservedCaptured
    ? parsedObserved - bank.currentBalancePesos
    : NaN;
  const isBalanceExact =
    isObservedCaptured && Math.round(balanceDifference * 100) === 0;

  const handleObservedBalanceChange = (rawValue: string) => {
    if (readOnly) return;
    const sanitized = sanitizeCurrencyInputValue(rawValue);
    setObservedBalanceStr(sanitized);
    onSyncDraft(buildPayload(sanitized, verifications));
  };

  const isAuditedMatchingSystem =
    auditedBalanceCents === bank.currentBalanceCents &&
    summary.totalMovements > 0 &&
    summary.pendingMovements === 0;
  const canCopyAuditedToApp =
    !readOnly &&
    summary.reviewedMovements > 0 &&
    observedBalanceStr.trim() !== auditedBalancePesos.toFixed(2);

  return (
    <>
      <ModalShell
        title={`Auditar banco · ${bank.name}`}
        description={`${bank.code} · ${summary.reviewedMovements} de ${summary.totalMovements} auditados`}
        icon={Landmark}
        headerTone={
          isAuditCompleteNoDiff && isBalanceExact
            ? "mint"
            : isObservedCaptured && !isBalanceExact
              ? "amber"
              : "blue"
        }
        maxWidth="2xl"
        onClose={handleCloseModal}
        closeLabel="Cerrar sin aplicar saldo"
        className="my-1 h-[94dvh] max-h-[94dvh]"
        headerClassName="py-3!"
        bodyClassName="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-4 py-3 sm:px-5"
        footerClassName="py-2.5!"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {bank.name}:
              </span>
              {movements.length === 0 ? (
                <Badge variant="neutral">
                  <Clock className="h-3.5 w-3.5" />
                  Sin movimientos
                </Badge>
              ) : summary.status === "reconciled" ? (
                <Badge variant="success">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Conciliado
                </Badge>
              ) : summary.status === "reviewed_with_differences" ? (
                <Badge variant="alert">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Con diferencias
                </Badge>
              ) : (
                <Badge variant="neutral">
                  <Clock className="h-3.5 w-3.5" />
                  {summary.pendingMovements > 0
                    ? `${summary.pendingMovements} pendientes`
                    : "Por confirmar saldo"}
                </Badge>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                &bull; Mostrando{" "}
                <strong className="text-slate-800 dark:text-slate-100">
                  {visibleSortedMovements.length}
                </strong>{" "}
                ({formatCurrency(filteredSubtotalPesos)})
              </span>
              <span
                className="cc-status-ok-text hidden items-center gap-1 text-[11px] font-semibold lg:inline-flex"
                title="Tus avances se guardan automáticamente como borrador"
              >
                &bull; <ShieldCheck className="h-3 w-3 shrink-0" />
                Borrador automático
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {nextPendingBank && (
                <button
                  type="button"
                  onClick={() => handleBankChange(nextPendingBank.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition shrink-0 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300 dark:hover:bg-blue-500/25"
                >
                  <span>Siguiente: {nextPendingBank.name}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleFinishAudit}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-bold text-white transition shadow-xs shrink-0 ${
                  isAuditCompleteNoDiff
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                <FileCheck2 className="h-4 w-4" />
                <span>{readOnly ? "Cerrar" : "Terminar auditoría"}</span>
              </button>
            </div>
          </div>
        }
      >
        {/* FRANJA COMPACTA 1: EN SISTEMA · AUDITADO EN VIVO · SALDO APP · DIFERENCIA */}
        <div className="cc-panel-inset flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                En sistema:
              </span>
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                {formatCurrency(bank.currentBalancePesos)}
              </span>
              <span className="hidden text-[11px] text-slate-400 dark:text-slate-500 xl:inline">
                (Inicial {formatCurrency(bank.openingBalancePesos)})
              </span>
            </div>

            <button
              type="button"
              onClick={handleApplyAuditedBalance}
              disabled={readOnly || summary.reviewedMovements === 0}
              className="group flex items-baseline gap-1.5 rounded-lg px-1.5 py-0.5 tabular-nums transition enabled:cursor-pointer enabled:hover:bg-blue-50 disabled:cursor-default dark:enabled:hover:bg-blue-500/15"
              title={
                !readOnly && summary.reviewedMovements > 0
                  ? "Clic para copiar este saldo auditado a Saldo app (Saldo inicial + entradas auditadas - salidas auditadas)"
                  : "Saldo inicial del turno + entradas auditadas - salidas auditadas"
              }
            >
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Auditado:
              </span>
              <span
                className={`text-sm font-extrabold underline-offset-2 group-enabled:group-hover:underline ${
                  isAuditedMatchingSystem
                    ? "text-emerald-700 dark:text-emerald-400"
                    : summary.reviewedMovements > 0
                      ? "text-blue-700 dark:text-sky-400"
                      : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {formatCurrency(auditedBalancePesos)}
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor={`modal-bank-observed-${bank.id}`}
                className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                Saldo app:
              </label>
              <div className="relative w-32 sm:w-36">
                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
                  $
                </span>
                <input
                  id={`modal-bank-observed-${bank.id}`}
                  type="text"
                  inputMode="decimal"
                  value={observedBalanceStr}
                  onChange={(e) => handleObservedBalanceChange(e.target.value)}
                  disabled={readOnly}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1 pr-2.5 pl-6 text-sm font-bold text-slate-900 tabular-nums outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-600"
                />
              </div>
              {canCopyAuditedToApp && (
                <button
                  type="button"
                  onClick={handleApplyAuditedBalance}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300 dark:hover:bg-blue-500/25"
                  title="Copiar el saldo acumulado auditado al campo Saldo app (solo si coincide con tu app bancaria)"
                >
                  Usar auditado
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Dif:
              </span>
              {!isObservedCaptured ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 dark:text-slate-500">
                  <HelpCircle className="h-3.5 w-3.5" />
                  Pendiente
                </span>
              ) : isBalanceExact ? (
                <span className="inline-flex items-center gap-1 text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  $0.00 · Cuadra
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 text-sm font-extrabold tabular-nums ${
                    balanceDifference < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-blue-700 dark:text-sky-400"
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {balanceDifference < 0
                    ? `-${formatCurrency(Math.abs(balanceDifference))}`
                    : `+${formatCurrency(balanceDifference)}`}
                </span>
              )}
            </div>
          </div>

          {isAuditCompleteNoDiff && !readOnly && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {isObservedCaptured && isBalanceExact
                ? "Conciliado sin diferencias"
                : "Movimientos auditados · Confirma Saldo app"}
            </span>
          )}
        </div>

        {/* FEEDBACK DE CORRECCIÓN EXITOSA */}
        {correctionFeedback && (
          <output className="cc-panel-inset flex shrink-0 items-center justify-between gap-3 rounded-xl border-emerald-200 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 dark:border-emerald-500/35 dark:text-emerald-300">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {correctionFeedback}
            </span>
            <button
              type="button"
              onClick={() => setCorrectionFeedback(null)}
              className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-500/20 transition"
              aria-label="Cerrar notificación"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </output>
        )}

        {/* FRANJA COMPACTA 2: FILTROS Y ACCIONES EN UNA SOLA FILA */}
        {movements.length > 0 && (
          <section className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="relative min-w-[210px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                id={`bank-audit-search-${bank.id}`}
                aria-label="Buscar movimiento"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar monto, folio, cliente o concepto..."
                className="field-input history-search-input h-9 w-full rounded-xl py-1 pr-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="w-[155px] shrink-0">
              <SelectField
                id={`bank-audit-type-filter-${bank.id}`}
                ariaLabel="Tipo de operación"
                value={typeFilter}
                onChange={setTypeFilter}
                buttonClassName="min-h-9! py-1! text-xs!"
                options={[
                  {
                    value: "all",
                    label: `Todos (${typeCounts.all})`,
                  },
                  {
                    value: "deposito",
                    label: `Depósitos (${typeCounts.deposits})`,
                  },
                  {
                    value: "retiro",
                    label: `Retiros (${typeCounts.withdrawals})`,
                  },
                  {
                    value: "otros",
                    label: `Otros (${typeCounts.others})`,
                  },
                  {
                    value: "fondos",
                    label: `Fondos (${typeCounts.funds})`,
                  },
                ]}
              />
            </div>

            <div className="w-[160px] shrink-0">
              <SelectField
                id={`bank-audit-status-filter-${bank.id}`}
                ariaLabel="Estado de auditoría"
                value={statusFilter}
                onChange={(val) => {
                  setStatusFilter(val);
                  if (val === "reviewed") {
                    setHideAudited(false);
                  }
                }}
                buttonClassName="min-h-9! py-1! text-xs!"
                options={[
                  {
                    value: "all",
                    label: `Estados (${auditableMovements.length})`,
                  },
                  {
                    value: "pending",
                    label: `Pendientes (${summary.pendingMovements})`,
                  },
                  {
                    value: "reviewed",
                    label: `Auditados (${summary.reviewedMovements})`,
                  },
                ]}
              />
            </div>

            <label
              htmlFor={`toggle-hide-audited-${bank.id}`}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition select-none ${
                hideAudited
                  ? "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-sky-300"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
              }`}
              title="Ocultar movimientos que ya fueron palomeados como auditados"
            >
              <input
                id={`toggle-hide-audited-${bank.id}`}
                type="checkbox"
                checked={hideAudited}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setHideAudited(checked);
                  if (checked && statusFilter === "reviewed") {
                    setStatusFilter("all");
                  }
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <EyeOff className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ocultar auditados</span>
            </label>

            {nonAuditableMovements.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAdjustedMovements((prev) => !prev)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
                  showAdjustedMovements
                    ? "border-slate-400 bg-slate-100 text-slate-800 dark:border-slate-500 dark:bg-slate-700 dark:text-slate-100"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
                }`}
                title="Operaciones editadas/anuladas y sus asientos espejo: se cancelan contablemente, no aparecen en la app bancaria y no requieren auditoría."
              >
                {showAdjustedMovements ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                <span>Anulados ({nonAuditableMovements.length})</span>
              </button>
            )}

            {!readOnly && (
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAuditVisible}
                  disabled={visibleSortedMovements.length === 0}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition disabled:opacity-40 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                  title="Marca todas las filas visibles como Auditadas"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Auditar visibles</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetAll}
                  className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
                  title="Desmarcar todos los movimientos auditados de este banco"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Restablecer</span>
                </button>
              </div>
            )}
          </section>
        )}

        {/* ZONA ÚNICA DE SCROLL: TABLA DE MOVIMIENTOS */}
        {movements.length === 0 ? (
          <div className="cc-panel-inset flex flex-1 flex-col items-center justify-center rounded-xl px-6 py-10 text-center">
            <Building2 className="h-8 w-8 text-slate-400 dark:text-slate-500" />
            <h4 className="mt-2 text-sm font-bold text-slate-800 dark:text-white">
              Banco sin movimientos registrados durante este turno
            </h4>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Captura el saldo real de tu app bancaria en la barra superior para
              verificar que coincida con el saldo en sistema.
            </p>
          </div>
        ) : (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-700/80 dark:bg-slate-900/40">
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2.5">Tipo</th>
                    <th className="px-2.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleSort("time")}
                        className="inline-flex items-center gap-1 uppercase hover:text-slate-800 dark:hover:text-slate-200 transition"
                      >
                        <span>Folio / Hora</span>
                        <SortIndicator
                          active={sortBy === "time"}
                          direction={sortDir}
                        />
                      </button>
                    </th>
                    <th className="px-2.5 py-2.5">Ref. · Cliente / Concepto</th>
                    <th className="px-2.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleSort("amount")}
                        className="inline-flex items-center justify-end gap-1 uppercase hover:text-slate-800 dark:hover:text-slate-200 transition"
                      >
                        <span>Impacto Banco</span>
                        <SortIndicator
                          active={sortBy === "amount"}
                          direction={sortDir}
                        />
                      </button>
                    </th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">
                      Auditado
                    </th>
                    <th className="px-2.5 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleSortedMovements.map((m) => {
                    const v =
                      verifications[m.id] ??
                      createDefaultMovementVerification(m);
                    return (
                      <BankAuditTableRow
                        key={m.id}
                        movement={m}
                        verification={v}
                        readOnly={readOnly}
                        onToggleAudited={(checked) =>
                          handleToggleAudited(m.id, checked)
                        }
                        onCorrectOperation={handleOpenCorrection}
                      />
                    );
                  })}

                  {visibleSortedMovements.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                      >
                        {hideAudited && summary.pendingMovements === 0
                          ? "Todos los movimientos visibles ya fueron auditados. Desactiva 'Ocultar ya auditados' si deseas revisarlos nuevamente."
                          : "No se encontraron movimientos con los filtros actuales."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </ModalShell>

      {/* MODAL CANÓNICO DE CORRECCIÓN DE OPERACIÓN (POR ENCIMA DEL MODAL DE AUDITORÍA) */}
      <OperationCorrectionModal
        operation={operationToCorrect}
        error={correctionError}
        isSaving={isSavingCorrection}
        onClose={() => {
          if (isSavingCorrection) return;
          setMovementToCorrect(null);
          setCorrectionError(null);
        }}
        onConfirm={(input) => {
          void handleConfirmCorrection(input);
        }}
      />
    </>
  );
}
