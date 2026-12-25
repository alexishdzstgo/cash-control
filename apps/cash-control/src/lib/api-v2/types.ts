/**
 * Contratos de tipos TypeScript para Cash-Control v2.
 *
 * Basado estrictamente en las funciones SQL reales de:
 * supabase/migrations/20261027150000_v2_fase_c_core.sql
 */

// -----------------------------------------------------------------------------
// Códigos de Error Normalizados
// -----------------------------------------------------------------------------

export type V2ErrorCode =
  // Validación de Entidades
  | "BUSINESS_NOT_FOUND"
  | "FORBIDDEN_BUSINESS_ACCESS"
  | "WORKSTATION_INACTIVE"
  | "WORKSTATION_ALREADY_HAS_OPEN_SHIFT"
  | "NO_OPEN_SHIFT"
  | "NO_ACTIVE_SHIFT"
  | "INVALID_OPERATOR_PIN"
  | "INVALID_OPERATOR_CREDENTIALS"
  | "OPERATOR_INACTIVE"
  | "OPERATOR_NOT_ACTIVE"
  | "OPERATIONAL_SESSION_EXPIRED"
  | "OPERATIONAL_SESSION_REVOKED"
  // Idempotencia y Concurrencia
  | "IDEMPOTENCY_CONFLICT"
  | "CONCURRENT_OPERATION_IN_PROGRESS"
  | "SEQUENCE_MISMATCH"
  | "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC"
  | "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD"
  // Reglas Financieras y Administrativas
  | "INSUFFICIENT_FUNDS"
  | "SUPERVISOR_APPROVAL_REQUIRED"
  | "SUPERVISOR_REQUIRED_FOR_CORRECTION"
  | "INVALID_SUPERVISOR_PIN"
  | "OWNER_EXCLUSIVE"
  | "INVALID_TRANSFER_RESOURCES"
  | "ORIGIN_REQUIRED"
  | "DESTINATION_REQUIRED"
  | "INVALID_AMOUNT"
  | "NO_COMMISSION_RULE_FOR_AMOUNT"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_INACTIVE"
  // Correcciones
  | "ORIGINAL_OPERATION_NOT_FOUND"
  | "ORIGINAL_NOT_COMPLETED"
  | "ALREADY_CORRECTED"
  // Cortes e Incidencias (Fase D5)
  | "SUSPENSE_ACCOUNT_NOT_FOUND"
  | "INCIDENCE_NOT_FOUND"
  | "INCIDENCE_ALREADY_RESOLVED"
  | "OVER_RESOLUTION"
  | "SHIFT_CLOSE_FAILED"
  // Errores Genéricos / Infraestructura
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "AUTH_REQUIRED"
  | "RATE_LIMITED"
  | "SHIFT_NOT_FOUND"
  | "LOCAL_DATABASE_UNAVAILABLE"
  | "INTERNAL_SERVER_ERROR"
  | "VALIDATION_ERROR";

export interface V2ApiError {
  ok: false;
  code: V2ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface V2ApiSuccess<T> {
  ok: true;
  data: T;
}

export type V2ApiResponse<T> = V2ApiSuccess<T> | V2ApiError;

// -----------------------------------------------------------------------------
// Contratos RPC: Turnos y Sesión Operativa (Fase D2)
// -----------------------------------------------------------------------------

export interface OpenShiftParams {
  businessId: string;
  workstationId: string;
  operatorMemberId: string;
  pin: string;
  folio?: string | null;
}

export interface OpenShiftResult {
  shift_id: string;
  folio: string;
  status: "open";
  operator_member_id: string;
  session_token: string;
  expires_at: string;
}

export interface JoinShiftParams {
  businessId: string;
  workstationId: string;
  operatorMemberId: string;
  pin: string;
}

export interface JoinShiftResult {
  shift_id: string;
  operator_member_id: string;
  session_token: string;
  joined_at: string;
}

export interface CloseShiftParams {
  businessId: string;
  workstationId: string;
  operatorMemberId: string;
  pin: string;
}

export interface CloseShiftResult {
  shift_id: string;
  status: "closed";
  closed_at: string;
}

// -----------------------------------------------------------------------------
// Estado de Sesión Operativa en Terminal
// -----------------------------------------------------------------------------

export interface TerminalSessionState {
  hasActiveSession: boolean;
  businessId: string | null;
  workstationId: string | null;
  shiftId: string | null;
  shiftFolio: string | null;
  operatorMemberId: string | null;
  operatorName: string | null;
  sessionToken: string | null;
  expiresAt: string | null;
  isShiftOpen: boolean;
}

export interface ShiftStatusResult {
  hasOpenShift: boolean;
  shift: {
    id: string;
    folio: string;
    status: string;
    opened_at: string;
    opened_by_member_id: string;
  } | null;
  participants: Array<{
    id: string;
    memberId: string;
    fullName: string;
    roleInShift: string;
    joinedAt: string;
  }>;
  sessionValid: boolean;
  operatorMemberId: string | null;
}

// -----------------------------------------------------------------------------
// Contratos RPC: Operaciones Financieras de Cliente (Fase D3 Piloto)
// -----------------------------------------------------------------------------

export type CustomerOperationType = "deposit" | "withdrawal";

export interface RegisterCustomerOperationParams {
  businessId: string;
  workstationId: string;
  idempotencyKey: string;
  type: CustomerOperationType;
  amountCents: number;
  sourceResourceId: string;
  destinationResourceId: string;
  senderName: string;
  receiverName: string;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
  customerAccountRef?: string | null;
  whatsappLast4?: string | null;
  bankFolio?: string | null;
  notes?: string | null;
  commissionOverrideCents?: number | null;
  supervisorPin?: string | null;
  supervisorMemberId?: string | null;
  commissionMode?: "deposited" | "cash" | "deducted" | null;
}

export interface CustomerOperationResourceEffect {
  resource_id: string;
  direction: "INFLOW" | "OUTFLOW";
  amount_cents: number;
  sequence: number;
  balance_after_cents: number;
}

export interface CustomerOperationResult {
  success: boolean;
  operation_id: string;
  folio: string;
  journal_entry_id: string;
  entry_number: number;
  amount_cents: number;
  commission_cents: number;
  total_cents: number;
  commission_mode?: "deposited" | "cash" | "deducted";
  source_resource: CustomerOperationResourceEffect;
  destination_resource: CustomerOperationResourceEffect;
  economic_ledger?: {
    account_code: string;
    amount_cents: number;
    direction: "CREDIT";
  };
  timestamp?: string;
}

// -----------------------------------------------------------------------------
// Contratos RPC: Movimientos Administrativos (Fase D4)
// -----------------------------------------------------------------------------

export type AdministrativeMovementCategory =
  | "transfer_internal"
  | "expense_out"
  | "funding_in"
  | "owner_capital_injection"
  | "owner_drawing_withdrawal"
  | "reconciliation_adjustment";

export interface RegisterAdministrativeMovementParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey: string;
  category: AdministrativeMovementCategory;
  amountCents: number;
  originResourceId?: string | null;
  destinationResourceId?: string | null;
  accountId?: string | null;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
  voucherUrl?: string | null;
  notes?: string | null;
  authorizedByMemberId?: string | null;
  supervisorPin?: string | null;
}

export interface V2AdministrativeMovementItem {
  id: string;
  folio: string;
  shiftId: string | null;
  category: AdministrativeMovementCategory;
  amountCents: number;
  originResourceId: string | null;
  originResourceName: string | null;
  originResourceType: "cash" | "bank" | null;
  originBalanceBeforeCents: number | null;
  originBalanceAfterCents: number | null;
  destinationResourceId: string | null;
  destinationResourceName: string | null;
  destinationResourceType: "cash" | "bank" | null;
  destinationBalanceBeforeCents: number | null;
  destinationBalanceAfterCents: number | null;
  notes: string | null;
  voucherUrl: string | null;
  operatorMemberId: string;
  operatorName: string;
  operatorRole: "owner" | "manager" | "cashier";
  createdAt: string;
}

export interface AdministrativeMovementResult {
  success: boolean;
  movement_id: string;
  folio: string;
  journal_entry_id: string;
  entry_number: number;
  category: AdministrativeMovementCategory;
  amount_cents: number;
}

// -----------------------------------------------------------------------------
// Contratos RPC: Corrección de Operaciones (Fase D4)
// -----------------------------------------------------------------------------

export interface CorrectOperationParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey: string;
  originalOperationId: string;
  reason: string;
  replacementAmountCents: number;
  replacementSourceResourceId: string;
  replacementDestinationResourceId: string;
  replacementSenderName: string;
  replacementReceiverName: string;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
  replacementCustomerAccountRef?: string | null;
  replacementBankFolio?: string | null;
  replacementCommissionOverrideCents?: number | null;
  supervisorPin?: string | null;
  supervisorMemberId?: string | null;
}

export interface RegisterPendingWithdrawalParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey: string;
  amountCents: number;
  sourceBankResourceId: string;
  destinationCashResourceId: string;
  bankFolio: string;
  pendingReason: string;
  pendingReasonDetails?: string | null;
  notes?: string | null;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
}

export interface RegisterPendingWithdrawalResult {
  success: boolean;
  operation_id: string;
  folio: string;
  status: "pending_cash_delivery";
  journal_entry_id: string;
  entry_number: number;
  amount_cents: number;
  bank_balance_after_cents: number;
}

export interface DeliverPendingWithdrawalParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey: string;
  operationId: string;
  receiverName: string;
  commissionMode: "deposited" | "cash" | "deducted";
  commissionOverrideCents?: number | null;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
}

export interface DeliverPendingWithdrawalResult {
  success: boolean;
  operation_id: string;
  folio: string;
  status: "completed";
  journal_entry_id: string;
  entry_number: number;
  amount_cents: number;
  commission_cents: number;
  commission_mode: "deposited" | "cash" | "deducted";
  cash_balance_after_cents: number;
}

export interface AddOperationClarificationParams {
  operationId: string;
  reason: string;
  note: string;
  reference?: string | null;
  operatorMemberId?: string | null;
  shiftId?: string | null;
}

export interface AddOperationClarificationResult {
  id: string;
  operationId: string;
  shiftId: string | null;
  reason: string;
  note: string;
  reference: string | null;
  createdAt: string;
  createdBy: string;
}

export interface CreateCommissionRuleParams {
  operationType: "deposito" | "retiro";
  minAmountCents: number;
  maxAmountCents: number | null;
  fixedAmountCents: number;
  status?: "active" | "inactive";
  replaceRuleId?: string | null;
}

export interface UpdateCommissionRuleParams {
  operationType?: "deposito" | "retiro";
  minAmountCents?: number;
  maxAmountCents?: number | null;
  fixedAmountCents?: number;
  status?: "active" | "inactive";
}

export interface CorrectOperationResult {
  success: boolean;
  correction_id: string;
  original_operation_id: string;
  reversal_operation_id: string;
  reversal_journal_id: string;
  replacement_operation_id: string;
  replacement_journal_id: string;
}

// -----------------------------------------------------------------------------
// Contratos RPC: Cortes de Turno y Conciliación (Fase D5)
// -----------------------------------------------------------------------------

export type DifferenceType = "exact" | "shortage" | "surplus";
export type CutStatus =
  | "in_progress"
  | "completed"
  | "completed_with_issues"
  | "cancelled";

export interface CashCountItem {
  resource_id: string;
  counted_amount_cents: number;
  notes?: string | null;
}

export interface BankAuditSubItem {
  bank_movement_ref: string;
  movement_date?: string | null;
  category: "deposit" | "withdrawal" | "other";
  amount_cents: number;
  verdict:
    | "coincide"
    | "falta_en_sistema"
    | "datos_incorrectos"
    | "otro_gasto_comision"
    | "genera_incidencia";
  notes?: string | null;
}

export interface BankAuditItem {
  resource_id: string;
  observed_balance_cents: number;
  evidence_url?: string | null;
  notes?: string | null;
  items?: BankAuditSubItem[];
}

export interface PerformCutParams {
  businessId: string;
  workstationId: string;
  idempotencyKey: string;
  auditedShiftIds?: string[];
  cashCounts?: CashCountItem[];
  bankAudits?: BankAuditItem[];
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
  notes?: string | null;
}

export interface PerformCutResult {
  success: boolean;
  cut_id: string;
  folio: string;
  status: CutStatus;
  journal_entry_id: string | null;
  has_differences: boolean;
}

// -----------------------------------------------------------------------------
// Contratos RPC: Resolución de Incidencias (Fase D5)
// -----------------------------------------------------------------------------

export type IncidenceResolutionType =
  | "reintegration_partial"
  | "reintegration_final"
  | "explained_by_operation"
  | "confirmed_loss"
  | "confirmed_surplus";

export interface ResolveIncidenceParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey: string;
  incidenceId: string;
  eventType: IncidenceResolutionType;
  amountResolvedCents: number;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
  linkedOperationId?: string | null;
  linkedAdminMovementId?: string | null;
  notes?: string | null;
  supervisorPin?: string | null;
  supervisorMemberId?: string | null;
}

export interface ResolveIncidenceResult {
  success: boolean;
  resolution_id: string;
  incidence_id: string;
  event_type: IncidenceResolutionType;
  amount_resolved_cents: number;
  unresolved_remaining_cents: number;
}

// -----------------------------------------------------------------------------
// Contratos de Autenticación de Dueño y Miembros de Negocio (E2E Integration)
// -----------------------------------------------------------------------------

export interface OwnerLoginParams {
  email: string;
  password?: string;
}

export interface OwnerWorkstationInfo {
  id: string;
  name: string;
  code: string;
}

export interface OwnerBusinessInfo {
  id: string;
  commercialName: string;
  legalName: string;
}

export interface OwnerLoginResult {
  ownerUserId: string;
  email: string;
  business: OwnerBusinessInfo;
  defaultWorkstation?: OwnerWorkstationInfo;
  sessionToken?: string;
}

export interface OwnerSessionInfo {
  ownerUserId: string;
  webAuthUserId?: string;
  memberId?: string;
  memberName?: string;
  memberRole?: "owner" | "manager";
  email: string;
  businessId: string;
  business: OwnerBusinessInfo;
  defaultWorkstation?: OwnerWorkstationInfo;
  expiresAt?: string;
}

export interface BusinessMemberItem {
  id: string;
  fullName: string;
  role: "owner" | "manager" | "cashier";
  status: "active" | "inactive" | "suspended";
  internalNotes?: string;
  hasPin?: boolean;
  email?: string | null;
  createdAt?: string;
}

export interface CreateBusinessMemberParams {
  fullName: string;
  role: "manager" | "cashier";
  pin: string;
  internalNotes?: string;
  webEmail?: string;
  webPassword?: string;
}

export interface UpdateBusinessMemberParams {
  fullName?: string;
  role?: "manager" | "cashier";
  status?: "active" | "suspended" | "inactive";
  pin?: string;
  internalNotes?: string;
  webEmail?: string;
  webPassword?: string;
  removeWebAccess?: boolean;
}

export interface UpdateOwnCredentialsParams {
  currentPassword: string;
  newEmail?: string;
  newPassword?: string;
  newPin?: string;
}

export interface VerifyMemberPinParams {
  memberId: string;
  pin: string;
}

export interface VerifyMemberPinResult {
  valid: boolean;
  memberId: string;
  fullName?: string;
  role?: string;
}

export interface TreasuryResourceItem {
  id: string;
  businessId: string;
  code: string;
  name: string;
  type: "cash_box" | "bank_account" | "suspense_account" | "other";
  currency: string;
  currentBalanceCents: number;
  currentBalancePesos: number;
  isUnderCutAudit: boolean;
  isActive: boolean;
  canDelete?: boolean;
  deleteBlockedReason?: string | null;
}

export interface CreateBankAccountParams {
  accountName: string;
  accountLastDigits: string;
  initialBalanceCents?: number;
}

export interface UpdateBankAccountParams {
  accountName?: string;
  accountLastDigits?: string;
  isActive?: boolean;
}

// -----------------------------------------------------------------------------
// Contratos de Conciliación Bancaria de Tres Fuentes (Fase 1.1)
// -----------------------------------------------------------------------------

export interface ShiftBankMovement {
  id: string;
  entrySequence: number;
  createdAt: string;
  direction: "INFLOW" | "OUTFLOW";
  amountCents: number;
  amountPesos: number;
  signedAmountCents: number;
  balanceAfterCents: number;
  balanceAfterPesos: number;
  concept: string;
  entryType: string;
  operatorName: string;
  operationId?: string | null;
  operationFolio?: string | null;
  operationType?: string | null;
  operationStatus?: string | null;
  operationAmountCents?: number | null;
  operationCommissionCents?: number | null;
  customerAccountRef?: string | null;
  sourceResourceId?: string | null;
  destinationResourceId?: string | null;
  commissionMode?: "deposited" | "cash" | "deducted" | null;
  isCorrected?: boolean;
  isReversal?: boolean;
  senderName?: string | null;
  receiverName?: string | null;
  bankFolio?: string | null;
}

export interface ShiftBankMovementsData {
  bank: {
    id: string;
    code: string;
    name: string;
    openingBalanceCents: number;
    openingBalancePesos: number;
    currentBalanceCents: number;
    currentBalancePesos: number;
  };
  movements: ShiftBankMovement[];
}

export type PhysicalVoucherStatus = "present" | "missing" | "discrepant";

export type BankAppMovementStatus =
  | "matched"
  | "not_found"
  | "different_amount"
  | "unknown_in_app"
  | "date_ref_diff";

export type DiscrepancyReason =
  | "comprobante_faltante"
  | "movimiento_no_localizado"
  | "importe_diferente"
  | "movimiento_desconocido"
  | "diferencia_fecha_referencia"
  | "otra_discrepancia";

export type MovementReviewStatus =
  | "pending"
  | "reviewed_ok"
  | "reviewed_with_difference";

export interface MovementVerificationState {
  movementId: string;
  systemConfirmed: boolean;
  inBankApp: boolean;
  hasPhysicalTicket: boolean;
  voucherStatus: PhysicalVoucherStatus;
  voucherRef: string;
  bankAppStatus: BankAppMovementStatus;
  bankAppRef: string;
  reviewStatus: MovementReviewStatus;
  discrepancyReason?: DiscrepancyReason;
  notes?: string;
}

export interface UnregisteredBankMovement {
  id: string;
  bankId: string;
  operationType: "deposito" | "retiro";
  amountPesos: number;
  bankReference: string;
  hasPhysicalTicket: boolean;
  ticketRef: string;
  notes: string;
  createdAt: string;
}

export type BankReconciliationOverallStatus =
  | "incomplete"
  | "reconciled"
  | "reviewed_with_differences";

export interface BankReconciliationSummary {
  bankId: string;
  totalMovements: number;
  reviewedMovements: number;
  pendingMovements: number;
  movementsWithDifferences: number;
  missingVouchers: number;
  unregisteredInSystemCount: number;
  expectedBalance: number;
  observedBalance: number | null;
  difference: number | null;
  status: BankReconciliationOverallStatus;
}

// -----------------------------------------------------------------------------
// Contratos del Módulo Ganancias y Reportes (Sección 17)
// -----------------------------------------------------------------------------

export type ReportPeriodPreset = "day" | "week" | "month" | "year" | "custom";

export type ReportChartGranularity = "hour" | "day" | "month";

export interface ReportChartBucketItem {
  key: string;
  label: string;
  fullLabel: string;
  revenueCents: number;
  expensesAndLossesCents: number;
  netProfitCents: number;
  operationsCount: number;
  depositsCount: number;
  withdrawalsCount: number;
  editedCount: number;
}

export interface ReportDailyBreakdownItem {
  date: string;
  operationsCount: number;
  depositsCount: number;
  withdrawalsCount: number;
  editedCount: number;
  commissionsCents: number;
  expensesAndLossesCents: number;
  confirmedSurplusCents: number;
  netProfitCents: number;
}

export interface ReportIncidenceResolutionItem {
  id: string;
  eventType: IncidenceResolutionType;
  amountResolvedCents: number;
  linkedOperationId: string | null;
  linkedOperationFolio: string | null;
  actorName: string;
  notes: string | null;
  createdAt: string;
}

export interface ReportIncidenceItem {
  id: string;
  folio: string;
  type:
    | "cash_shortage"
    | "cash_surplus"
    | "bank_discrepancy"
    | "unidentified_cash";
  direction: "shortage" | "surplus";
  status:
    | "OPEN"
    | "UNDER_REVIEW"
    | "PARTIALLY_RESOLVED"
    | "RESOLVED"
    | "CLOSED";
  originalAmountCents: number;
  unresolvedAmountCents: number;
  resourceId: string;
  resourceName: string;
  resourceType: string;
  originCutId: string | null;
  originCutFolio: string | null;
  reviewDeadline: string | null;
  notes: string | null;
  createdAt: string;
  closedAt: string | null;
  resolutions: ReportIncidenceResolutionItem[];
}

export interface ReportCutCashCountItem {
  resourceId: string;
  resourceName: string;
  theoreticalCents: number;
  countedCents: number;
  differenceCents: number;
  differenceType: "exact" | "shortage" | "surplus";
  notes: string | null;
}

export interface ReportCutBankAuditItemRow {
  id: string;
  bankMovementRef: string;
  movementDate: string;
  category: "deposit" | "withdrawal" | "other";
  amountCents: number;
  verdict: string;
  notes: string | null;
}

export interface ReportCutBankAuditItem {
  id: string;
  resourceId: string;
  resourceName: string;
  resourceCode: string;
  theoreticalCents: number;
  observedCents: number;
  differenceCents: number;
  differenceType: "exact" | "shortage" | "surplus";
  observations: string | null;
  items: ReportCutBankAuditItemRow[];
}

export interface ReportCutItem {
  id: string;
  folio: string;
  status: string;
  startedAt: string;
  closedAt: string | null;
  auditorName: string;
  notes: string | null;
  shiftFolios: string[];
  commissions: {
    totalCents: number;
    cashCents: number;
    bankCents: number;
    depositsCents: number;
    withdrawalsCents: number;
    operationsCount: number;
  };
  cashCounts: ReportCutCashCountItem[];
  bankAudits: ReportCutBankAuditItem[];
  originatedIncidences: Array<{
    id: string;
    folio: string;
    direction: "shortage" | "surplus";
    originalAmountCents: number;
    unresolvedAmountCents: number;
    status: string;
  }>;
}

export interface ReportRecentOperationItem {
  id: string;
  folio: string;
  type: "deposit" | "withdrawal";
  status: string;
  amountCents: number;
  commissionCents: number;
  senderName: string;
  receiverName: string;
  bankFolio: string | null;
  createdAt: string;
}

export interface ReportFinancialOverview {
  inOperationCashCents: number;
  inOperationCash1Cents?: number;
  inOperationCash2Cents?: number;
  inOperationBanksCents: number;
  inOperationTotalCents: number;
  systemCumulativeProfitCents: number;
  ownerDrawingsCents?: number;
  unwithdrawnSystemProfitCents?: number;
  totalAccumulatedProfitCents: number;
}

export interface ReportsSummaryData {
  businessId: string;
  workstationId: string | null;
  range: {
    preset: ReportPeriodPreset;
    from: string;
    to: string;
    label: string;
  };
  overview: ReportFinancialOverview;
  profit: {
    commissionsRevenueCents: number;
    confirmedSurplusCents: number;
    operationalExpensesCents: number;
    confirmedLossesCents: number;
    netProfitCents: number;
    pendingShortagesCents: number;
    pendingSurplusesCents: number;
    pendingIncidencesCount: number;
  };
  operations: {
    totalCount: number;
    depositsCount: number;
    withdrawalsCount: number;
    totalVolumeCents: number;
    totalCommissionsCents: number;
    editedCount: number;
    cutsCount: number;
  };
  dailyBreakdown: ReportDailyBreakdownItem[];
  chartGranularity: ReportChartGranularity;
  chartSeries: ReportChartBucketItem[];
  incidences: ReportIncidenceItem[];
  cuts: ReportCutItem[];
  recentOperations: ReportRecentOperationItem[];
}

// -----------------------------------------------------------------------------
// Módulo "Otros" (Ingresos y Egresos Externos sin Comisión)
// -----------------------------------------------------------------------------

export type OtherMovementDirection =
  | "bank_in_cash_out"
  | "bank_out_cash_in"
  | "income"
  | "expense";
export type OtherMovementStatus = "active" | "edited" | "reversed";

export interface OtherMovementSnapshot {
  folio: string;
  direction: OtherMovementDirection;
  resourceId: string;
  resourceName: string;
  counterpartResourceId?: string | null;
  counterpartResourceName?: string | null;
  amountCents: number;
  amountPesos: number;
  reason: string;
  reference: string | null;
}

export interface OtherMovementItem {
  id: string;
  shiftId: string;
  folio: string;
  direction: OtherMovementDirection;
  resourceId: string;
  resourceName: string;
  resourceCode: string;
  resourceType: "bank" | "cash";
  counterpartResourceId?: string | null;
  counterpartResourceName?: string | null;
  amountCents: number;
  amountPesos: number;
  reason: string;
  reference: string | null;
  status: OtherMovementStatus;
  createdByMemberId: string;
  createdByName: string;
  createdAt: string;
  replacesMovementId: string | null;
  replacedByMovementId: string | null;
  isEdited: boolean;
  editReason: string | null;
  editedAt: string | null;
  editedByName: string | null;
  reversedAt: string | null;
  reversedByName: string | null;
  reversalReason: string | null;
  previousSnapshot: OtherMovementSnapshot | null;
}

export interface RegisterOtherMovementParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey?: string;
  direction: OtherMovementDirection;
  resourceId: string;
  amountCents: number;
  reason: string;
  reference?: string | null;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
}

export interface RegisterOtherMovementResult {
  success: boolean;
  id: string;
  folio: string;
  shift_id: string;
  direction: OtherMovementDirection;
  resource_id: string;
  resource_name: string;
  counterpart_resource_id?: string | null;
  counterpart_resource_name?: string | null;
  amount_cents: number;
  balance_after_cents: number;
  journal_entry_id: string;
}

export interface EditOtherMovementParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey?: string;
  direction: OtherMovementDirection;
  resourceId: string;
  amountCents: number;
  reason: string;
  reference?: string | null;
  editReason: string;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
}

export interface EditOtherMovementResult {
  success: boolean;
  original_id: string;
  replacement_id: string;
  folio: string;
  direction: OtherMovementDirection;
  resource_id: string;
  resource_name: string;
  counterpart_resource_id?: string | null;
  counterpart_resource_name?: string | null;
  amount_cents: number;
  balance_after_cents: number;
  reversal_journal_entry_id: string;
  replacement_journal_entry_id: string;
}

export interface ReverseOtherMovementParams {
  businessId?: string;
  workstationId?: string;
  idempotencyKey?: string;
  reversalReason: string;
  sessionToken?: string | null;
  operatorMemberId?: string | null;
  operatorPin?: string | null;
}

export interface ReverseOtherMovementResult {
  success: boolean;
  id: string;
  folio: string;
  status: "reversed";
  reversal_journal_entry_id: string;
  balance_after_cents: number;
}

// -----------------------------------------------------------------------------
// Configuración de Comprobantes (Plantilla por negocio, sin guardar tickets)
// -----------------------------------------------------------------------------

import type { FinancialAlertConfig } from "@/lib/financialAlerts";
import type {
  ReceiptBusinessIdentity,
  ReceiptPreferences,
} from "@/types/receipt";
import type { SettingsState } from "@/types/settings";

export interface ReceiptSettingsData {
  businessIdentity: ReceiptBusinessIdentity;
  preferences: ReceiptPreferences;
  updatedAt?: string | null;
}

export interface AlertSettingsData {
  config: FinancialAlertConfig | null;
  updatedAt?: string | null;
}

export interface BusinessGeneralSettingsData {
  settings: SettingsState;
  updatedAt?: string | null;
}

// -----------------------------------------------------------------------------
// Monitor de Capital del Turno (Centro de control -> Estado actual)
// -----------------------------------------------------------------------------

export type CapitalMonitorPointStatus =
  | "opening"
  | "growth"
  | "neutral"
  | "capital_flow"
  | "flat_warning"
  | "expense"
  | "drop";

export interface CapitalMonitorPoint {
  id: string;
  occurredAt: string;
  folio: string;
  categoryLabel: string;
  detail: string | null;
  actorName: string;
  /** Impacto total en efectivo+bancos (incluye fondeos y retiros del dueño) */
  deltaCents: number;
  /** Saldo total propio en operación tras el movimiento (Caja 1 + Caja 2 + Bancos - Apartados) */
  balanceAfterCents: number;
  /** Impacto operativo real en el resultado del turno (comisiones - gastos - pérdidas; 0 en fondeos/retiros del dueño/traslados) */
  operationalDeltaCents: number;
  /** Resultado operativo acumulado del turno tras el movimiento (parte de $0.00 en la apertura) */
  operationalBalanceAfterCents: number;
  status: CapitalMonitorPointStatus;
}

export interface CapitalMonitorData {
  shift: {
    id: string;
    folio: string;
    status: "open" | "closed";
    openedAt: string;
    closedAt: string | null;
  } | null;
  openingTotalCents: number;
  /** Piso ajustado = openingTotalCents + fondeos/aportaciones - retiros del dueño en el turno */
  adjustedBaseCents: number;
  /** Suma neta de movimientos patrimoniales del turno (fondeos + aportaciones - retiros del dueño) */
  capitalAdjustmentsCents: number;
  currentTotalCents: number;
  liveTotalCents: number;
  /** Variación bruta total (currentTotalCents - openingTotalCents) */
  netVariationCents: number;
  /** Resultado operativo real del turno (currentTotalCents - adjustedBaseCents = comisiones - gastos - pérdidas) */
  operationalNetCents: number;
  breakdown: {
    commissionsCents: number;
    inflowsCents: number;
    ownerDrawingsCents: number;
    expensesCents: number;
    lossesCents: number;
    outflowsCents: number;
  };
  postCutOwnerDrawingsCents: number;
  postCutOwnerCapitalCents: number;
  points: CapitalMonitorPoint[];
  alertEvents: CapitalMonitorPoint[];
}
