"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useReceiptPreferences } from "@/components/receipts/ReceiptPreferencesContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import {
  ModalInfoItem,
  ModalSection,
  ModalShell,
} from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge } from "@/components/system";
import { AlertTriangle } from "@/components/system/icons";
import { PendingWithdrawalDeliveryDialog } from "@/components/withdrawals/PendingWithdrawalDeliveryDialog";
import { useOperationsHistory } from "@/hooks/useOperationsHistory";
import type { OtherMovementItem } from "@/lib/api-v2/types";
import {
  type CorrectionActor,
  canCorrectRecord,
} from "@/lib/correctionPermissions";
import { formatCurrency } from "@/lib/formatters";
import { focusFirstInvalidField } from "@/lib/formValidationFocus";
import { buildReceiptData } from "@/lib/receipt";
import {
  downloadWithdrawalReceiptPdf,
  printWithdrawalReceiptPdfInSameTab,
} from "@/lib/receiptPdf";
import type { AdministrativeMovement } from "@/types/administrativeMovement";
import {
  type HistoryOperation,
  isClientOperation,
  type Operation,
} from "@/types/operation";
import { HistoryFilters, type HistoryShiftOption } from "./HistoryFilters";
import { OperationCorrectionModal } from "./OperationCorrectionModal";
import { OperationDetailsModal } from "./OperationDetailsModal";
import { OperationsTable } from "./OperationsTable";

function mapOtherMovementToHistoryOperation(
  item: OtherMovementItem,
): HistoryOperation {
  const historyType =
    item.direction === "bank_in_cash_out"
      ? "otro_cobro_tienda"
      : item.direction === "bank_out_cash_in"
        ? "otro_pago_tienda"
        : item.direction === "income"
          ? "otro_ingreso"
          : "otro_egreso";

  const cashName = item.counterpartResourceName || "Caja 1";

  return {
    id: `other:${item.id}`,
    shiftId: item.shiftId,
    type: historyType,
    status: item.status === "reversed" ? "cancelado" : "completado",
    folio: item.folio,
    bankFolio: item.reference
      ? `${item.folio} · ${item.reference}`
      : item.folio,
    bankReference: item.reference ?? undefined,
    amount: item.amountPesos,
    commission: 0,
    total: item.amountPesos,
    senderName: item.reason,
    receiverName: item.resourceName,
    bankFrom:
      item.direction === "bank_in_cash_out"
        ? cashName
        : item.direction === "bank_out_cash_in" || item.direction === "expense"
          ? item.resourceName
          : undefined,
    bankTo:
      item.direction === "bank_in_cash_out" || item.direction === "income"
        ? item.resourceName
        : item.direction === "bank_out_cash_in"
          ? cashName
          : undefined,
    bankResourceId: item.resourceId,
    observations: item.reason,
    createdAt: item.createdAt,
    createdBy: item.createdByName,
    createdByUserId: item.createdByMemberId,
    isEdited: item.isEdited,
    editedAt: item.editedAt ?? undefined,
    editedBy: item.editedByName ?? undefined,
    otherMovement: item,
  };
}

function mapAdministrativeMovementToHistoryOperation(
  item: AdministrativeMovement,
): HistoryOperation {
  const isTransfer = item.v2Category === "transfer_internal";
  const type = isTransfer
    ? "fondo_transferencia"
    : item.movementType === "income"
      ? "fondo_ingreso"
      : "fondo_egreso";

  const folio = item.folio?.trim() || item.id.slice(0, 8).toUpperCase();
  const amountPesos = item.amountCents / 100;
  const originName = item.originResourceName ?? undefined;
  const destName = item.destinationResourceName ?? undefined;

  return {
    id: `admin:${item.id}`,
    shiftId: item.shiftId,
    type,
    status: "completado",
    folio,
    bankFolio: folio,
    amount: amountPesos,
    commission: 0,
    total: amountPesos,
    senderName:
      item.explanation ||
      (isTransfer
        ? `${originName ?? "Origen"} → ${destName ?? "Destino"}`
        : item.resourceName),
    receiverName: destName ?? originName ?? item.resourceName,
    bankFrom:
      originName ??
      (item.movementType === "withdrawal" ? item.resourceName : undefined),
    bankTo:
      destName ??
      (item.movementType === "income" ? item.resourceName : undefined),
    bankResourceId: item.resourceId,
    observations: item.explanation,
    createdAt: item.createdAt,
    createdBy: item.createdByUserName,
    createdByUserId: item.createdByUserId,
    isEdited: item.isEdited,
    editedAt: item.editedAt,
    editedBy: item.editedByUserName,
    administrativeMovement: item,
  };
}

const clarificationReasons = [
  "Error de captura detectado",
  "Diferencia de monto detectada",
  "Referencia incorrecta",
  "Banco incorrecto",
  "Datos del cliente incorrectos",
  "Otro",
] as const;

type ClarificationField = "reason" | "note";
type ClarificationErrors = Partial<Record<ClarificationField, string>>;

export function OperationsHistoryPage() {
  const router = useRouter();
  const [operationToDeliver, setOperationToDeliver] =
    useState<Operation | null>(null);
  const [operationToClarify, setOperationToClarify] =
    useState<Operation | null>(null);
  const [operationToCorrect, setOperationToCorrect] =
    useState<Operation | null>(null);
  const [clarificationReason, setClarificationReason] = useState("");
  const [clarificationNote, setClarificationNote] = useState("");
  const [clarificationReference, setClarificationReference] = useState("");
  const [clarificationErrors, setClarificationErrors] =
    useState<ClarificationErrors>({});
  const [clarificationFormError, setClarificationFormError] = useState<
    string | null
  >(null);
  const [isSavingClarification, setIsSavingClarification] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);
  const { showSuccess, showError } = useNotification();
  const {
    operations,
    movements: administrativeMovements,
    otherMovements,
    canDeliverPendingWithdrawal,
    addOperationClarification,
    correctClientOperation,
  } = useBusinessFunds();
  const { authenticatedUser, getActiveParticipation } = useMockSession();
  const { businessIdentity, preferences: receiptPreferences } =
    useReceiptPreferences();
  const correctionActor: CorrectionActor = {
    actorUserId: authenticatedUser?.userId ?? "",
    actorUserName: authenticatedUser?.userName ?? "Usuario no disponible",
    actorSystemRole: authenticatedUser?.systemRole,
    actorHasActiveParticipation: Boolean(
      authenticatedUser && getActiveParticipation(authenticatedUser.userId),
    ),
  };
  const { currentShift, shifts } = useShift();
  const activeShiftId =
    currentShift?.status === "open" ? currentShift.id : null;
  const defaultShiftFilter = activeShiftId ? "current" : "todos";

  const shiftOptions = useMemo<HistoryShiftOption[]>(() => {
    const options: HistoryShiftOption[] = [];

    if (activeShiftId && currentShift) {
      options.push({
        value: "current",
        label: `Turno actual (${currentShift.folio})`,
      });
    }

    options.push({
      value: "todos",
      label: "Todos los turnos",
    });

    const closedShifts = shifts
      .filter((s) => s.id !== activeShiftId)
      .slice(0, 15);

    for (const shift of closedShifts) {
      const openedDate = new Date(shift.openedAt);
      const shortDate = Number.isNaN(openedDate.getTime())
        ? ""
        : new Intl.DateTimeFormat("es-MX", {
            day: "2-digit",
            month: "short",
          }).format(openedDate);
      options.push({
        value: shift.id,
        label: shortDate ? `${shift.folio} · ${shortDate}` : shift.folio,
      });
    }

    return options;
  }, [activeShiftId, currentShift, shifts]);

  const historyOperations = useMemo<HistoryOperation[]>(
    () => [
      ...operations,
      ...otherMovements.map(mapOtherMovementToHistoryOperation),
      ...administrativeMovements.map(
        mapAdministrativeMovementToHistoryOperation,
      ),
    ],
    [operations, otherMovements, administrativeMovements],
  );

  const canCorrectOperation = (operation: HistoryOperation) =>
    Boolean(
      isClientOperation(operation) &&
        currentShift?.status === "open" &&
        operation.shiftId === currentShift.id &&
        operation.status !== "pendiente" &&
        operation.status !== "cancelado" &&
        canCorrectRecord(operation, correctionActor),
    );

  const {
    search,
    dateFrom,
    dateTo,
    statusFilter,
    typeFilter,
    shiftFilter,
    currentPage,
    selectedOperationId,
    filteredOperations,
    paginatedOperations,
    totalPages,
    pageSize,
    setCurrentPage,
    setSelectedOperationId,
    updateSearch,
    updateDateFrom,
    updateDateTo,
    updateStatusFilter,
    updateTypeFilter,
    updateShiftFilter,
    clearFilters,
  } = useOperationsHistory(historyOperations, activeShiftId);

  const selectedOperation = useMemo(
    () =>
      selectedOperationId
        ? (historyOperations.find(
            (operation) => operation.id === selectedOperationId,
          ) ?? null)
        : null,
    [historyOperations, selectedOperationId],
  );

  function openClarificationDialog(operation: HistoryOperation) {
    if (!isClientOperation(operation)) return;
    setOperationToClarify(operation);
    setClarificationReason("");
    setClarificationNote("");
    setClarificationReference("");
    setClarificationErrors({});
    setClarificationFormError(null);
  }

  function openCorrectionDialog(operation: HistoryOperation) {
    if (!isClientOperation(operation) || !canCorrectOperation(operation))
      return;
    setOperationToCorrect(operation);
    setCorrectionError(null);
  }

  function closeCorrectionDialog() {
    if (isSavingCorrection) return;
    setOperationToCorrect(null);
    setCorrectionError(null);
  }

  async function saveCorrection(input: {
    amount: number;
    bankResourceId: string;
    bankFolio?: string;
    destinationAccountLast4?: string;
    receiverName?: string;
    reason: string;
    reasonDetails?: string;
  }) {
    if (!operationToCorrect || isSavingCorrection) return;

    const wasWithdrawal = operationToCorrect.type === "retiro";

    setIsSavingCorrection(true);
    const result = await correctClientOperation({
      operationId: operationToCorrect.id,
      amount: input.amount,
      bankResourceId: input.bankResourceId,
      bankFolio: input.bankFolio,
      destinationAccountLast4: input.destinationAccountLast4,
      receiverName: input.receiverName,
      reason: input.reason,
      reasonDetails: input.reasonDetails,
      ...correctionActor,
    });

    if (!result.success) {
      setCorrectionError(result.error ?? "No se pudo guardar la corrección.");
      setIsSavingCorrection(false);
      return;
    }

    setOperationToCorrect(null);
    setCorrectionError(null);
    setIsSavingCorrection(false);

    // Si se corrigió un retiro, descargar de inmediato el ticket PDF actualizado en segundo plano
    if (wasWithdrawal && result.operation) {
      const filename = downloadWithdrawalReceiptPdf({
        data: buildReceiptData({
          operation: result.operation,
          responsibleUser: currentShift?.responsibleUserName,
        }),
        businessIdentity,
        preferences: receiptPreferences,
      });
      showSuccess(
        `Retiro corregido correctamente. Ticket PDF actualizado descargado (${filename}).`,
      );
    } else {
      showSuccess("Corrección guardada correctamente.");
    }
  }

  function openWithdrawalReceipt(operation: Operation) {
    if (operation.type !== "retiro" || operation.status === "cancelado") return;
    setSelectedOperationId(null);
    try {
      printWithdrawalReceiptPdfInSameTab({
        data: buildReceiptData({
          operation,
          responsibleUser: currentShift?.responsibleUserName,
        }),
        businessIdentity,
        preferences: receiptPreferences,
      });
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "No se pudo imprimir el PDF del ticket.",
      );
    }
  }

  function downloadWithdrawalReceipt(operation: Operation) {
    if (operation.type !== "retiro" || operation.status === "cancelado") return;
    setSelectedOperationId(null);
    try {
      const filename = downloadWithdrawalReceiptPdf({
        data: buildReceiptData({
          operation,
          responsibleUser: currentShift?.responsibleUserName,
        }),
        businessIdentity,
        preferences: receiptPreferences,
      });
      showSuccess(`Ticket descargado (${filename}).`);
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "No se pudo descargar el PDF del ticket.",
      );
    }
  }

  function closeClarificationDialog() {
    if (isSavingClarification) return;
    setOperationToClarify(null);
    setClarificationReason("");
    setClarificationNote("");
    setClarificationReference("");
    setClarificationErrors({});
    setClarificationFormError(null);
  }

  async function saveClarification() {
    if (!operationToClarify || isSavingClarification) return;

    const nextErrors: ClarificationErrors = {};
    if (!clarificationReason.trim()) {
      nextErrors.reason = "Selecciona el motivo de la aclaración.";
    }
    if (!clarificationNote.trim()) {
      nextErrors.note = "Captura la nota de aclaración.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setClarificationErrors(nextErrors);
      setClarificationFormError("Revisa los campos obligatorios.");
      focusFirstInvalidField({
        errors: nextErrors,
        fieldOrder: ["reason", "note"],
        fieldSelector: {
          reason: "#history-clarification-reason",
          note: "#history-clarification-note",
        },
      });
      return;
    }

    setIsSavingClarification(true);
    const result = await addOperationClarification({
      operationId: operationToClarify.id,
      reason: clarificationReason,
      note: clarificationNote,
      reference: clarificationReference,
      createdBy: authenticatedUser?.userName ?? "Usuario no disponible",
    });

    if (!result.success) {
      setClarificationFormError(
        result.error ?? "No se pudo guardar la aclaración.",
      );
      setIsSavingClarification(false);
      return;
    }

    setOperationToClarify(null);
    setClarificationReason("");
    setClarificationNote("");
    setClarificationReference("");
    setClarificationErrors({});
    setClarificationFormError(null);
    setIsSavingClarification(false);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Historial de operaciones"
        description="Consulta, filtra, corrige o revisa depósitos, retiros y otros movimientos registrados."
        className="mb-0"
      />

      <HistoryFilters
        search={search}
        dateFrom={dateFrom}
        dateTo={dateTo}
        statusFilter={statusFilter}
        typeFilter={typeFilter}
        shiftFilter={shiftFilter}
        defaultShiftFilter={defaultShiftFilter}
        shiftOptions={shiftOptions}
        onSearchChange={updateSearch}
        onDateFromChange={updateDateFrom}
        onDateToChange={updateDateTo}
        onStatusFilterChange={updateStatusFilter}
        onTypeFilterChange={updateTypeFilter}
        onShiftFilterChange={updateShiftFilter}
        onClearFilters={clearFilters}
      />

      <OperationsTable
        operations={paginatedOperations}
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={filteredOperations.length}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onViewDetails={(operation) => setSelectedOperationId(operation.id)}
        canCorrectOperation={canCorrectOperation}
        onCorrectOperation={openCorrectionDialog}
        onAddClarification={openClarificationDialog}
        canDeliver={canDeliverPendingWithdrawal()}
        onMarkAsDelivered={(operation) => {
          if (isClientOperation(operation) && canDeliverPendingWithdrawal()) {
            setOperationToDeliver(operation);
          }
        }}
        onManageOtherMovement={() => router.push("/other-movements")}
        onManageAdministrativeMovement={() => router.push("/business-funds")}
        onOpenReceipt={downloadWithdrawalReceipt}
      />

      <OperationDetailsModal
        operation={selectedOperation}
        onClose={() => setSelectedOperationId(null)}
        onOpenReceipt={openWithdrawalReceipt}
        onDownloadReceipt={downloadWithdrawalReceipt}
      />

      <OperationCorrectionModal
        operation={operationToCorrect}
        error={correctionError}
        isSaving={isSavingCorrection}
        onClose={closeCorrectionDialog}
        onConfirm={saveCorrection}
      />

      <ClarificationDialog
        operation={operationToClarify}
        reason={clarificationReason}
        note={clarificationNote}
        reference={clarificationReference}
        errors={clarificationErrors}
        formError={clarificationFormError}
        isSaving={isSavingClarification}
        onReasonChange={(value) => {
          setClarificationReason(value);
          setClarificationErrors((current) => ({
            ...current,
            reason: undefined,
          }));
          setClarificationFormError(null);
        }}
        onNoteChange={(value) => {
          setClarificationNote(value);
          setClarificationErrors((current) => ({
            ...current,
            note: undefined,
          }));
          setClarificationFormError(null);
        }}
        onReferenceChange={setClarificationReference}
        onClose={closeClarificationDialog}
        onConfirm={saveClarification}
      />

      <PendingWithdrawalDeliveryDialog
        operation={operationToDeliver}
        onClose={() => setOperationToDeliver(null)}
      />
    </div>
  );
}

function ClarificationDialog({
  operation,
  reason,
  note,
  reference,
  errors,
  formError,
  isSaving,
  onReasonChange,
  onNoteChange,
  onReferenceChange,
  onClose,
  onConfirm,
}: {
  operation: Operation | null;
  reason: string;
  note: string;
  reference: string;
  errors: ClarificationErrors;
  formError: string | null;
  isSaving: boolean;
  onReasonChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onReferenceChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!operation) return null;

  return (
    <ModalShell
      title="Agregar aclaración"
      description="Registra información adicional sobre esta operación sin modificar sus datos originales."
      onClose={onClose}
      maxWidth="lg"
      zIndex="high"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={isSaving}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={onConfirm}
            disabled={isSaving}
          >
            {isSaving ? "Guardando..." : "Guardar aclaración"}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <ModalSection>
          <div className="grid gap-3 md:grid-cols-2">
            <ModalInfoItem label="Folio" value={operation.bankFolio} />
            <ModalInfoItem label="Tipo" value={operation.type} />
            <ModalInfoItem
              label="Monto"
              value={formatCurrency(operation.amount)}
            />
            <ModalInfoItem
              label="Usuario que registró"
              value={operation.createdBy}
            />
          </div>
        </ModalSection>

        <div>
          <label
            htmlFor="history-clarification-reason"
            className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Motivo de la aclaración
            <span className="ml-1 text-rose-500">*</span>
          </label>
          <select
            id="history-clarification-reason"
            value={reason}
            onChange={(event) => onReasonChange(event.target.value)}
            className="field-input px-4 py-3"
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={
              errors.reason ? "history-clarification-reason-error" : undefined
            }
          >
            <option value="">Selecciona un motivo</option>
            {clarificationReasons.map((reasonOption) => (
              <option key={reasonOption} value={reasonOption}>
                {reasonOption}
              </option>
            ))}
          </select>
          {errors.reason && (
            <p
              id="history-clarification-reason-error"
              className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            >
              {errors.reason}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="history-clarification-note"
            className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Nota de aclaración
            <span className="ml-1 text-rose-500">*</span>
          </label>
          <textarea
            id="history-clarification-note"
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
            className="field-input min-h-32 px-4 py-3"
            placeholder="Describe qué ocurrió y qué dato debería tomarse en cuenta al revisar esta operación."
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={
              errors.note ? "history-clarification-note-error" : undefined
            }
          />
          {errors.note && (
            <p
              id="history-clarification-note-error"
              className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            >
              {errors.note}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="history-clarification-reference"
            className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Referencia adicional
          </label>
          <input
            id="history-clarification-reference"
            type="text"
            value={reference}
            onChange={(event) => onReferenceChange(event.target.value)}
            className="field-input px-4 py-3"
            placeholder="Ej. folio correcto, número de ticket, referencia bancaria..."
          />
        </div>

        {formError && (
          <div className="cc-panel-inset flex items-center gap-2.5 rounded-xl border-rose-200 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-500/40 dark:text-rose-300">
            <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
            <span>{formError}</span>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
