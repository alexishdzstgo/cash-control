import { formatCurrency } from "@/lib/formatters";
import type { Operation } from "@/types/operation";
import type {
  ReceiptData,
  ReceiptFieldVisibility,
  ReceiptOperationType,
  ReceiptPreferences,
  ReceiptStatus,
} from "@/types/receipt";

export type PrintableReceiptField = {
  label: string;
  value: string;
  line?: boolean;
};

export function buildReceiptData({
  operation,
  registeredUser,
  deliveredBy,
  responsibleUser,
}: {
  operation: Operation;
  registeredUser?: string;
  deliveredBy?: string;
  responsibleUser?: string;
}): ReceiptData {
  const isDeposit = operation.type === "deposito";
  const status = mapReceiptStatus(operation);
  const bankName = isDeposit ? operation.bankTo : operation.bankFrom;
  const receiptAmount =
    operation.type === "retiro" && operation.customerCashReceived !== undefined
      ? operation.customerCashReceived
      : operation.amount;

  const rawSender = operation.senderName?.trim() || "";
  const rawReceiver = operation.receiverName?.trim() || "";
  // En retiros, evitar duplicar el mismo nombre en "quien envía" y "quien recibe"
  const distinctSender =
    !isDeposit &&
    rawSender &&
    rawReceiver &&
    rawSender.toLowerCase() === rawReceiver.toLowerCase()
      ? undefined
      : rawSender || undefined;

  const resolvedDeliveredBy =
    deliveredBy ??
    operation.pendingDelivery?.deliveredBy ??
    (operation.status === "entregado" ? operation.createdBy : undefined);

  return {
    receiptId: operation.id,
    operationId: operation.id,
    folio: operation.folio || operation.bankFolio,
    operationType: isDeposit ? "deposit" : "withdrawal",
    status,
    createdAt: operation.createdAt,
    completedAt:
      status === "completed" || status === "delivered"
        ? (operation.pendingDelivery?.deliveredAt ??
          operation.editedAt ??
          operation.createdAt)
        : undefined,
    amount: receiptAmount,
    commission: operation.commission,
    total: operation.total,
    bankName,
    senderName: distinctSender,
    receiverName: rawReceiver || undefined,
    beneficiaryName: rawReceiver || distinctSender || undefined,
    registeredBy: registeredUser ?? operation.createdBy ?? "No disponible",
    deliveredBy: resolvedDeliveredBy,
    responsibleUser,
    wasEdited:
      operation.isEdited === true || (operation.corrections?.length ?? 0) > 0,
    lastEditedAt: operation.editedAt,
    observations: operation.observations,
    hasReceiptSnapshot: false,
  };
}

export function getReceiptFieldVisibility(
  preferences: ReceiptPreferences,
  operationType?: ReceiptOperationType,
): ReceiptFieldVisibility {
  if (!operationType) {
    return preferences.fieldVisibility;
  }

  return {
    ...preferences.fieldVisibility,
    ...preferences.operationTypeOverrides?.[operationType],
  };
}

export function getReceiptDateParts(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return { date: "Fecha no disponible", time: "Hora no disponible" };
  }

  return {
    date: new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Mexico_City",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(date),
    time: new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Mexico_City",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date),
  };
}

export function getReceiptOperationTypeLabel(data: ReceiptData): string {
  if (data.operationType === "deposit") {
    return data.status === "pending" ? "Depósito pendiente" : "Depósito";
  }

  return data.status === "pending" ? "Retiro pendiente" : "Retiro";
}

export function getReceiptStatusLabel(data: ReceiptData): string {
  if (data.status === "pending") return "Pendiente";
  if (data.status === "delivered") return "Entregado";
  return "Completado";
}

/**
 * Fuente única de campos imprimibles usada tanto por `ReceiptDocument` (vista previa / impresión)
 * como por `receiptPdf.ts` (descarga directa en PDF) para garantizar 100 % de paridad.
 */
export function buildPrintableReceiptFields(
  data: ReceiptData,
  preferences: ReceiptPreferences,
): PrintableReceiptField[] {
  const visibility = getReceiptFieldVisibility(preferences, data.operationType);
  const dateParts = getReceiptDateParts(data.createdAt);

  const rawFields: Array<{
    label: string;
    value?: string;
    line?: boolean;
  } | null> = [
    visibility.showOperationType
      ? {
          label: "TIPO DE OPERACIÓN",
          value: getReceiptOperationTypeLabel(data),
        }
      : null,
    visibility.showDate ? { label: "FECHA", value: dateParts.date } : null,
    visibility.showTime ? { label: "HORA", value: dateParts.time } : null,
    visibility.showAmount
      ? { label: "CANTIDAD", value: formatCurrency(data.amount) }
      : null,
    visibility.showCommission
      ? { label: "COMISIÓN", value: formatCurrency(data.commission) }
      : null,
    visibility.showTotal
      ? { label: "TOTAL", value: formatCurrency(data.total) }
      : null,
    visibility.showFolio ? { label: "FOLIO", value: data.folio } : null,
    visibility.showOperationId
      ? { label: "IDENTIFICADOR INTERNO", value: data.operationId }
      : null,
    visibility.showBank ? { label: "BANCO", value: data.bankName } : null,
    visibility.showSender
      ? {
          label: "NOMBRE DE QUIEN LO ENVÍA",
          value: data.senderName,
          line: true,
        }
      : null,
    visibility.showReceiver
      ? {
          label: "NOMBRE DE QUIEN RECIBE\nEL EFECTIVO COMPLETO",
          value: data.receiverName,
          line: true,
        }
      : null,
    visibility.showBeneficiary
      ? { label: "BENEFICIARIO", value: data.beneficiaryName, line: true }
      : null,
    visibility.showRegisteredBy
      ? { label: "USUARIO QUE REGISTRÓ", value: data.registeredBy }
      : null,
    visibility.showDeliveredBy
      ? { label: "PERSONA QUE ENTREGÓ", value: data.deliveredBy }
      : null,
    visibility.showResponsibleUser
      ? { label: "RESPONSABLE DEL TURNO", value: data.responsibleUser }
      : null,
    visibility.showStatus
      ? { label: "ESTADO", value: getReceiptStatusLabel(data) }
      : null,
    visibility.showEditedIndicator && data.wasEdited
      ? { label: "OPERACIÓN CORREGIDA", value: "SÍ" }
      : null,
    visibility.showObservations
      ? { label: "OBSERVACIONES", value: data.observations }
      : null,
  ];

  return rawFields.filter((field): field is PrintableReceiptField =>
    Boolean(field?.value),
  );
}

export function getReceiptConfigurationWarnings(
  visibility: ReceiptFieldVisibility,
): string[] {
  const warnings: string[] = [];

  if (!visibility.showFolio && !visibility.showOperationId) {
    warnings.push(
      "Este comprobante podría ser difícil de localizar posteriormente porque no contiene un folio ni un identificador.",
    );
  }

  if (!visibility.showAmount) {
    warnings.push("El comprobante no mostrará la cantidad de la operación.");
  }

  if (!visibility.showDate) {
    warnings.push("El comprobante no mostrará cuándo se realizó la operación.");
  }

  if (!visibility.showBusinessName) {
    warnings.push(
      "El comprobante se imprimirá sin identificar el establecimiento.",
    );
  }

  return warnings;
}

function mapReceiptStatus(operation: Operation): ReceiptStatus {
  if (operation.status === "pendiente") {
    return "pending";
  }
  if (operation.type === "retiro") {
    return "delivered";
  }
  return "completed";
}
