import type { OtherMovementItem } from "@/lib/api-v2/types";
import type { AdministrativeMovement } from "@/types/administrativeMovement";
import type {
  AppliedCommissionSnapshot,
  CommissionLocation,
  CommissionStatus,
} from "@/types/commission";
import type { WithdrawalCommissionMode } from "@/types/withdrawal";

export type OperationType = "deposito" | "retiro";

export type HistoryOperationType =
  | OperationType
  | "otro_cobro_tienda"
  | "otro_pago_tienda"
  | "otro_ingreso"
  | "otro_egreso"
  | "fondo_ingreso"
  | "fondo_egreso"
  | "fondo_transferencia";

export type HistoryTypeFilter =
  | "todos"
  | OperationType
  | "otros"
  | "otro_cobro_tienda"
  | "otro_pago_tienda"
  | "otro_ingreso"
  | "otro_egreso"
  | "fondos"
  | "fondo_ingreso"
  | "fondo_egreso"
  | "fondo_transferencia";

export type OperationStatus =
  | "completado"
  | "pendiente"
  | "entregado"
  | "cancelado";

export type OperationClarification = {
  id: string;
  shiftId?: string;
  reason: string;
  note: string;
  reference?: string;
  createdAt: string;
  createdBy: string;
};

export type OperationCorrectionSnapshot = {
  amount: number;
  commission: number;
  total: number;
  folio?: string;
  bankFolio: string;
  bankReference?: string;
  bankResourceId?: string;
  bankFrom?: string;
  bankTo?: string;
  destinationAccountLast4?: string;
  destinationReference?: string;
  receiverName: string;
  withdrawalCommissionMode?: WithdrawalCommissionMode;
  customerCashReceived?: number;
  bankMovementAmount?: number;
  appliedCommissionSnapshot?: AppliedCommissionSnapshot;
};

export type OperationCorrection = {
  id: string;
  shiftId?: string;
  reason: string;
  createdAt: string;
  createdBy: string;
  before: OperationCorrectionSnapshot;
  after: OperationCorrectionSnapshot;
};

export type Operation = {
  id: string;
  shiftId?: string;
  type: OperationType;
  status: OperationStatus;

  folio?: string;
  bankFolio: string;
  bankReference?: string;
  amount: number;
  commission: number;
  total: number;
  appliedCommissionSnapshot?: AppliedCommissionSnapshot;
  commissionLocation?: CommissionLocation;
  commissionStatus?: CommissionStatus;

  senderName: string;
  receiverName: string;

  bankFrom?: string;
  bankTo?: string;
  bankResourceId?: string;

  destinationReference?: string;
  destinationAccountLast4?: string;
  whatsappLast4?: string;
  deliveryMethod?: "bank-transfer" | "cash-deposit";
  withdrawalCommissionMode?: WithdrawalCommissionMode;
  customerCashReceived?: number;
  bankMovementAmount?: number;

  pendingReason?: string;
  pendingReasonDetails?: string;

  observations?: string;

  createdAt: string;
  createdBy: string;
  createdByUserId?: string;
  pendingDelivery?: {
    deliveredAt: string;
    deliveredBy: string;
    deliveredByUserId?: string;
    shiftId: string;
  };

  isEdited?: boolean;
  editedAt?: string;
  editedBy?: string;
  clarifications?: OperationClarification[];
  corrections?: OperationCorrection[];
};

export type HistoryOperation = Omit<Operation, "type"> & {
  type: HistoryOperationType;
  otherMovement?: OtherMovementItem;
  administrativeMovement?: AdministrativeMovement;
};

export function isClientOperation(
  operation: HistoryOperation,
): operation is Operation {
  return operation.type === "deposito" || operation.type === "retiro";
}
