import type {
  BankReconciliationOverallStatus,
  BankReconciliationSummary,
  DiscrepancyReason,
  MovementVerificationState,
  ShiftBankMovement,
  UnregisteredBankMovement,
} from "@/lib/api-v2/types";
import { normalizeWithdrawalBankReference } from "@/lib/finance";
import type { HistoryOperationType, Operation } from "@/types/operation";

export const DISCREPANCY_LABELS: Record<DiscrepancyReason, string> = {
  comprobante_faltante: "Comprobante físico faltante",
  movimiento_no_localizado: "No localizado en la app del banco",
  importe_diferente: "Importe diferente en la app",
  movimiento_desconocido: "Movimiento desconocido en banca",
  diferencia_fecha_referencia: "Diferencia de fecha o referencia",
  otra_discrepancia: "Otra discrepancia documentada",
};

/**
 * Normaliza el tipo de operación entre valores de PostgreSQL V2
 * ('deposit' / 'withdrawal' / 'other_income' / 'other_expense')
 * y valores del dominio UI ('deposito' / 'retiro' / 'otro_ingreso' / 'otro_egreso').
 */
export function getNormalizedBankOperationType(
  operationType?: string | null,
  direction?: "INFLOW" | "OUTFLOW",
): HistoryOperationType {
  const lower = (operationType || "").toLowerCase();
  if (lower === "fondo_transferencia" || lower === "transfer_internal") {
    return "fondo_transferencia";
  }
  if (lower === "fondo_ingreso") {
    return "fondo_ingreso";
  }
  if (lower === "fondo_egreso") {
    return "fondo_egreso";
  }
  if (lower === "other_bank_in_cash_out" || lower === "otro_cobro_tienda") {
    return "otro_cobro_tienda";
  }
  if (lower === "other_bank_out_cash_in" || lower === "otro_pago_tienda") {
    return "otro_pago_tienda";
  }
  if (lower === "other_income" || lower === "otro_ingreso") {
    return "otro_ingreso";
  }
  if (lower === "other_expense" || lower === "otro_egreso") {
    return "otro_egreso";
  }
  if (lower === "withdrawal" || lower === "retiro") return "retiro";
  if (lower === "deposit" || lower === "deposito") return "deposito";
  return direction === "INFLOW" ? "retiro" : "deposito";
}

/**
 * Crea el estado inicial de verificación para un movimiento bancario en el turno.
 */
export function createDefaultMovementVerification(
  movement: Pick<ShiftBankMovement, "id" | "bankFolio">,
): MovementVerificationState {
  return {
    movementId: movement.id,
    systemConfirmed: false,
    inBankApp: false,
    hasPhysicalTicket: false,
    voucherStatus: "present",
    voucherRef: movement.bankFolio || "",
    bankAppStatus: "matched",
    bankAppRef: "",
    reviewStatus: "pending",
  };
}

/**
 * Evalúa la transición de estado de auditoría combinando confirmación en App bancaria,
 * check de ticket en mano y excepciones documentadas.
 */
export function evaluateMovementVerification(
  current: MovementVerificationState,
  updates: Partial<MovementVerificationState>,
): MovementVerificationState {
  const next: MovementVerificationState = { ...current, ...updates };

  // Sincronización bidireccional intuitiva al resolver un faltante con los checks rápidos
  if (
    updates.hasPhysicalTicket === true &&
    current.voucherStatus !== "present"
  ) {
    next.voucherStatus = "present";
    if (next.bankAppStatus === "matched") {
      next.discrepancyReason = undefined;
    }
  }
  if (updates.inBankApp === true && current.bankAppStatus === "not_found") {
    next.bankAppStatus = "matched";
    if (next.voucherStatus === "present") {
      next.discrepancyReason = undefined;
    }
  }

  // Sincronización inversa cuando se reporta explícitamente una discrepancia
  if (
    updates.voucherStatus === "missing" ||
    updates.voucherStatus === "discrepant"
  ) {
    next.hasPhysicalTicket = false;
  }
  if (
    updates.bankAppStatus === "not_found" ||
    updates.bankAppStatus === "unknown_in_app"
  ) {
    next.inBankApp = false;
  }

  const hasExceptionStatus =
    next.voucherStatus !== "present" ||
    next.bankAppStatus !== "matched" ||
    Boolean(next.discrepancyReason);

  if (hasExceptionStatus) {
    next.systemConfirmed = true;
    next.reviewStatus = "reviewed_with_difference";
    if (!next.discrepancyReason) {
      if (next.voucherStatus === "missing") {
        next.discrepancyReason = "comprobante_faltante";
      } else if (next.bankAppStatus === "not_found") {
        next.discrepancyReason = "movimiento_no_localizado";
      } else if (next.bankAppStatus === "different_amount") {
        next.discrepancyReason = "importe_diferente";
      } else if (next.bankAppStatus === "unknown_in_app") {
        next.discrepancyReason = "movimiento_desconocido";
      } else if (next.bankAppStatus === "date_ref_diff") {
        next.discrepancyReason = "diferencia_fecha_referencia";
      } else {
        next.discrepancyReason = "otra_discrepancia";
      }
    }
    return next;
  }

  // Caso limpio: solo es Auditado (reviewed_ok) si tiene confirmación en App Y ticket físico en mano
  if (next.inBankApp && next.hasPhysicalTicket) {
    next.systemConfirmed = true;
    next.reviewStatus = "reviewed_ok";
    next.discrepancyReason = undefined;
    return next;
  }

  // Si falta alguno de los dos checks y no hay excepción reportada, permanece pendiente
  next.systemConfirmed = false;
  next.reviewStatus = "pending";
  next.discrepancyReason = undefined;
  return next;
}

/**
 * Determina si un movimiento bancario requiere auditoría contra la app del banco.
 * Las operaciones ya corregidas/editadas (`isCorrected`) y sus asientos espejo de
 * reversión (`isReversal`) se anulan contablemente entre sí y no aparecen como
 * movimientos vigentes en la app bancaria, por lo que no requieren palomeo manual.
 */
export function isBankMovementAuditable(
  movement: Pick<ShiftBankMovement, "isCorrected" | "isReversal">,
): boolean {
  return !movement.isCorrected && !movement.isReversal;
}

/**
 * Calcula el resumen consolidado y el estado final de la conciliación bancaria.
 */
export function computeBankReconciliationSummary({
  bankId,
  movements,
  verifications,
  unregisteredMovements,
  observedBalanceStr,
  expectedBalancePesos,
}: {
  bankId: string;
  movements: Pick<ShiftBankMovement, "id" | "isCorrected" | "isReversal">[];
  verifications: Record<string, MovementVerificationState>;
  unregisteredMovements: UnregisteredBankMovement[];
  observedBalanceStr: string;
  expectedBalancePesos: number;
}): BankReconciliationSummary {
  const auditableMovements = movements.filter(isBankMovementAuditable);
  let reviewed = 0;
  let pending = 0;
  let differences = 0;
  let missingVouchers = 0;

  for (const m of auditableMovements) {
    const v = verifications[m.id];
    if (!v || v.reviewStatus === "pending") {
      pending++;
    } else {
      reviewed++;
      if (v.reviewStatus === "reviewed_with_difference") {
        differences++;
      }
      if (v.voucherStatus === "missing") {
        missingVouchers++;
      }
    }
  }

  const missingTicketsInUnregistered = unregisteredMovements.filter(
    (u) => !u.hasPhysicalTicket,
  ).length;
  missingVouchers += missingTicketsInUnregistered;

  const obsNum = observedBalanceStr === "" ? null : Number(observedBalanceStr);
  const validObsNum = obsNum !== null && !Number.isNaN(obsNum) ? obsNum : null;
  const diff = validObsNum === null ? null : validObsNum - expectedBalancePesos;

  const unregisteredInSystemCount = unregisteredMovements.length;

  const status = resolveBankReconciliationStatus({
    pendingMovements: pending,
    movementsWithDifferences: differences,
    unregisteredInSystemCount,
    difference: diff,
  });

  return {
    bankId,
    totalMovements: auditableMovements.length,
    reviewedMovements: reviewed,
    pendingMovements: pending,
    movementsWithDifferences: differences,
    missingVouchers,
    unregisteredInSystemCount,
    expectedBalance: expectedBalancePesos,
    observedBalance: validObsNum,
    difference: diff,
    status,
  };
}

/**
 * Resuelve el estado consolidado de conciliación bancaria separando revisión vs cuadre financiero.
 */
export function resolveBankReconciliationStatus({
  pendingMovements,
  movementsWithDifferences,
  unregisteredInSystemCount,
  difference,
}: {
  pendingMovements: number;
  movementsWithDifferences: number;
  unregisteredInSystemCount: number;
  difference: number | null;
}): BankReconciliationOverallStatus {
  if (pendingMovements > 0) return "incomplete";
  const isBalanceExact =
    difference !== null && Math.round(difference * 100) === 0;
  if (
    movementsWithDifferences === 0 &&
    unregisteredInSystemCount === 0 &&
    isBalanceExact
  ) {
    return "reconciled";
  }
  return "reviewed_with_differences";
}

/**
 * Recalcula saldo observado, diferencia y estado cuando el saldo observado cambia desde la vista principal.
 */
export function recomputeSummaryObservedBalance(
  summary: BankReconciliationSummary,
  observedBalanceStr: string,
): BankReconciliationSummary {
  const obsNum = observedBalanceStr === "" ? null : Number(observedBalanceStr);
  const validObs = obsNum !== null && !Number.isNaN(obsNum) ? obsNum : null;
  const diff = validObs === null ? null : validObs - summary.expectedBalance;
  const status = resolveBankReconciliationStatus({
    pendingMovements: summary.pendingMovements,
    movementsWithDifferences: summary.movementsWithDifferences,
    unregisteredInSystemCount: summary.unregisteredInSystemCount,
    difference: diff,
  });
  return {
    ...summary,
    observedBalance: validObs,
    difference: diff,
    status,
  };
}

export type BankAuditSortField = "time" | "amount";
export type BankAuditSortDirection = "asc" | "desc";

/**
 * Ordena los movimientos bancarios por hora (secuencia de registro) o importe en pesos.
 */
export function sortBankMovements(
  movements: ShiftBankMovement[],
  sortBy: BankAuditSortField,
  sortDir: BankAuditSortDirection,
): ShiftBankMovement[] {
  const dir = sortDir === "asc" ? 1 : -1;
  return [...movements].sort((a, b) => {
    if (sortBy === "amount") {
      const amtDiff = a.amountPesos - b.amountPesos;
      if (amtDiff !== 0) return amtDiff * dir;
    }
    const timeDiff =
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff * dir;
    return (a.entrySequence - b.entrySequence) * dir;
  });
}

/**
 * Respaldo temporal en sessionStorage del avance de auditoría bancaria y conteo durante el turno.
 * Protege contra recargas accidentales (F5) sin persistir fuera de la pestaña activa ni tocar BD.
 */
export interface BankAuditDraftStore {
  countedAvailableCash: string;
  countedReservedCash: string;
  countedCash2?: string;
  countedBanks: Record<string, string>;
  observations: string;
  verificationsByBank: Record<
    string,
    Record<string, MovementVerificationState>
  >;
  unregisteredByBank: Record<string, UnregisteredBankMovement[]>;
  summariesByBank: Record<string, BankReconciliationSummary>;
  activeAuditBankId: string | null;
  updatedAt: string;
}

export function getBankAuditDraftStorageKey(shiftId: string): string {
  return `cash_control_v2_bank_audit_draft_${shiftId}`;
}

export function loadBankAuditDraft(
  shiftId: string,
): BankAuditDraftStore | null {
  if (typeof window === "undefined" || !shiftId) return null;
  try {
    const raw = sessionStorage.getItem(getBankAuditDraftStorageKey(shiftId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BankAuditDraftStore>;
    return {
      countedAvailableCash: parsed.countedAvailableCash ?? "",
      countedReservedCash: parsed.countedReservedCash ?? "",
      countedCash2: parsed.countedCash2 ?? "",
      countedBanks: parsed.countedBanks ?? {},
      observations: parsed.observations ?? "",
      verificationsByBank: parsed.verificationsByBank ?? {},
      unregisteredByBank: parsed.unregisteredByBank ?? {},
      summariesByBank: parsed.summariesByBank ?? {},
      activeAuditBankId: parsed.activeAuditBankId ?? null,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveBankAuditDraft(
  shiftId: string,
  draft: BankAuditDraftStore,
): void {
  if (typeof window === "undefined" || !shiftId) return;
  try {
    sessionStorage.setItem(
      getBankAuditDraftStorageKey(shiftId),
      JSON.stringify({
        ...draft,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Silenciar errores si el navegador restringe cuota de sessionStorage
  }
}

export function clearBankAuditDraft(shiftId: string): void {
  if (typeof window === "undefined" || !shiftId) return;
  try {
    sessionStorage.removeItem(getBankAuditDraftStorageKey(shiftId));
  } catch {}
}

/**
 * Marca o desmarca un movimiento con 1 solo check de auditoría ("Auditado").
 */
export function toggleMovementAudited(
  current: MovementVerificationState,
  isAudited: boolean,
): MovementVerificationState {
  if (isAudited) {
    return {
      ...current,
      systemConfirmed: true,
      inBankApp: true,
      hasPhysicalTicket: true,
      voucherStatus: "present",
      bankAppStatus: "matched",
      reviewStatus: "reviewed_ok",
      discrepancyReason: undefined,
    };
  }
  return {
    ...current,
    systemConfirmed: false,
    inBankApp: false,
    hasPhysicalTicket: false,
    voucherStatus: "present",
    bankAppStatus: "matched",
    reviewStatus: "pending",
    discrepancyReason: undefined,
  };
}

/**
 * Adapta un movimiento bancario V2 al contrato Operation usado por OperationCorrectionModal
 * (del módulo Historial), detectando automáticamente si es depósito o retiro.
 */
export function shiftBankMovementToOperation(
  movement: ShiftBankMovement,
  bankId: string,
  bankName: string,
  shiftId: string,
): Operation {
  const normalizedKind = getNormalizedBankOperationType(
    movement.operationType,
    movement.direction,
  );
  const opType: "deposito" | "retiro" =
    normalizedKind === "deposito" || normalizedKind === "retiro"
      ? normalizedKind
      : movement.direction === "INFLOW"
        ? "retiro"
        : "deposito";
  const amountPesos =
    movement.operationAmountCents != null
      ? movement.operationAmountCents / 100
      : movement.amountPesos;
  const commissionPesos =
    movement.operationCommissionCents != null
      ? movement.operationCommissionCents / 100
      : 0;
  const last4FromRef = (movement.customerAccountRef || "")
    .replace(/\D/g, "")
    .slice(-4);
  const last4FromReceiver = (movement.receiverName || "")
    .replace(/\D/g, "")
    .slice(-4);
  const destinationAccountLast4 =
    opType === "deposito"
      ? last4FromRef.length === 4
        ? last4FromRef
        : last4FromReceiver.length === 4
          ? last4FromReceiver
          : ""
      : undefined;

  const rawBankFolio = movement.bankFolio || movement.operationFolio || "";
  const normalizedBankFolio =
    opType === "retiro"
      ? normalizeWithdrawalBankReference(rawBankFolio)
      : rawBankFolio;

  return {
    id: movement.operationId || movement.id,
    shiftId,
    type: opType,
    status: opType === "deposito" ? "completado" : "entregado",
    bankFolio: normalizedBankFolio,
    amount: amountPesos,
    commission: commissionPesos,
    total: amountPesos + commissionPesos,
    senderName: movement.senderName || "Cliente",
    receiverName: movement.receiverName || "Beneficiario",
    bankFrom: opType === "deposito" ? "Caja fisica" : bankName,
    bankTo: opType === "deposito" ? bankName : "Caja fisica",
    bankResourceId:
      opType === "deposito"
        ? movement.destinationResourceId || bankId
        : movement.sourceResourceId || bankId,
    destinationAccountLast4,
    destinationReference: destinationAccountLast4
      ? `**** ${destinationAccountLast4}`
      : undefined,
    withdrawalCommissionMode:
      opType === "retiro"
        ? (movement.commissionMode ?? "deposited")
        : undefined,
    createdAt: movement.createdAt,
    createdBy: movement.operatorName || "Operador en turno",
  };
}
