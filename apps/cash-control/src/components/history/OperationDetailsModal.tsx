"use client";

import Link from "next/link";
import { useEffect } from "react";
import {
  ModalInfoItem,
  ModalSection,
  ModalShell,
} from "@/components/shared/ModalShell";
import { Download, Printer } from "@/components/system/icons";
import {
  getWithdrawalBankCreditAmount,
  getWithdrawalCashDeliveryAmount,
} from "@/lib/finance";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import {
  getOtherMovementLabel,
  isOtherMovementExchange,
} from "@/lib/otherMovements";
import { getPendingWithdrawalReasonLabel } from "@/lib/pendingWithdrawalReasons";
import {
  type HistoryOperation,
  isClientOperation,
  type Operation,
  type OperationCorrectionSnapshot,
} from "@/types/operation";
import type { WithdrawalCommissionMode } from "@/types/withdrawal";
import { OperationStatusBadge } from "./OperationStatusBadge";
import { OperationTypeBadge } from "./OperationTypeBadge";

type OperationDetailsModalProps = {
  operation: HistoryOperation | null;
  onClose: () => void;
  onOpenReceipt?: (operation: Operation) => void;
  onDownloadReceipt?: (operation: Operation) => void;
};

const withdrawalCommissionModeLabels: Record<WithdrawalCommissionMode, string> =
  {
    deposited: "Comisión depositada",
    cash: "Comisión pagada en efectivo",
    deducted: "Comisión descontada",
  };

export function OperationDetailsModal({
  operation,
  onClose,
  onOpenReceipt,
  onDownloadReceipt,
}: OperationDetailsModalProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    if (operation) {
      window.addEventListener("keydown", handleKeyDown);
    }

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [operation, onClose]);

  if (!operation) {
    return null;
  }

  if (operation.administrativeMovement) {
    const am = operation.administrativeMovement;
    const isTransfer = am.v2Category === "transfer_internal";
    const categoryLabel =
      am.v2Category === "transfer_internal"
        ? "Transferencia entre cuentas"
        : am.v2Category === "expense_out"
          ? "Gasto operativo"
          : am.v2Category === "owner_capital_injection"
            ? "Inyección de capital"
            : am.v2Category === "owner_drawing_withdrawal"
              ? "Retiro de fondos"
              : am.v2Category === "reconciliation_adjustment"
                ? "Ajuste administrativo"
                : am.movementType === "income"
                  ? "Fondeo / Ingreso administrativo"
                  : "Egreso administrativo";

    return (
      <ModalShell
        title={`Folio ${am.folio || operation.folio || operation.bankFolio}`}
        description="Detalle de movimiento en Fondos del negocio"
        onClose={onClose}
        closeOnOverlayClick
        maxWidth="lg"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/business-funds"
              onClick={onClose}
              className="btn-secondary"
            >
              Abrir Fondos del negocio
            </Link>
            <button type="button" onClick={onClose} className="btn-secondary">
              Cerrar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <ModalSection>
            <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Información principal
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              <ModalInfoItem
                label="Tipo"
                value={<OperationTypeBadge type={operation.type} />}
              />
              <ModalInfoItem label="Categoría" value={categoryLabel} />
              <ModalInfoItem
                label="Monto"
                value={formatCurrency(am.amountCents / 100)}
              />
              <ModalInfoItem
                label="Folio interno"
                value={am.folio || operation.folio || operation.bankFolio}
              />
              {isTransfer ? (
                <>
                  <ModalInfoItem
                    label="Cuenta origen"
                    value={am.originResourceName || "No disponible"}
                  />
                  <ModalInfoItem
                    label="Cuenta destino"
                    value={am.destinationResourceName || "No disponible"}
                  />
                </>
              ) : (
                <ModalInfoItem
                  label="Cuenta afectada"
                  value={`${am.resourceName} (${am.resourceType === "cash" ? "Efectivo" : "Banco"})`}
                />
              )}
            </div>
          </ModalSection>

          <ModalSection>
            <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Motivo y registro
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <ModalInfoItem
                  label="Notas / motivo"
                  value={am.explanation || "Sin notas adicionales"}
                />
              </div>
              <ModalInfoItem
                label="Usuario que registró"
                value={am.createdByUserName}
              />
              <ModalInfoItem
                label="Fecha y hora"
                value={formatDateTime(am.createdAt)}
              />
            </div>
          </ModalSection>
        </div>
      </ModalShell>
    );
  }

  if (operation.otherMovement || !isClientOperation(operation)) {
    const om = operation.otherMovement;
    const before = om?.previousSnapshot;

    return (
      <ModalShell
        title={`Folio ${om?.folio ?? operation.bankFolio}`}
        description="Detalle de movimiento en Otros (sin comisión)"
        onClose={onClose}
        closeOnOverlayClick
        maxWidth="lg"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/other-movements"
              onClick={onClose}
              className="btn-secondary"
            >
              Abrir módulo Otros
            </Link>
            <button type="button" onClick={onClose} className="btn-secondary">
              Cerrar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <ModalSection>
            <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Información principal
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              <ModalInfoItem
                label="Tipo"
                value={<OperationTypeBadge type={operation.type} />}
              />
              <ModalInfoItem
                label="Estado"
                value={<OperationStatusBadge status={operation.status} />}
              />
              <ModalInfoItem
                label="Monto"
                value={formatCurrency(operation.amount)}
              />
              <ModalInfoItem
                label="Comisión / impacto en ganancias"
                value="$0.00 (No afecta ganancias)"
              />
              {om && isOtherMovementExchange(om.direction) ? (
                <>
                  <ModalInfoItem
                    label="Banco afectado"
                    value={`${om.resourceName} (${om.direction === "bank_in_cash_out" ? "+" : "-"}${formatCurrency(om.amountPesos)})`}
                  />
                  <ModalInfoItem
                    label="Contrapartida en caja"
                    value={`${om.counterpartResourceName || "Caja 1"} (${om.direction === "bank_in_cash_out" ? "-" : "+"}${formatCurrency(om.amountPesos)})`}
                  />
                </>
              ) : (
                <ModalInfoItem
                  label="Cuenta afectada"
                  value={
                    om
                      ? `${om.resourceName} (${om.resourceType === "cash" ? "Efectivo" : "Banco"})`
                      : (operation.bankTo ??
                        operation.bankFrom ??
                        "No registrada")
                  }
                />
              )}
              <ModalInfoItem
                label="Referencia / folio bancario"
                value={om?.reference || "Sin referencia"}
              />
            </div>
          </ModalSection>

          <ModalSection>
            <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Motivo y registro
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <ModalInfoItem
                  label="Motivo / concepto"
                  value={om?.reason || operation.observations || "Sin motivo"}
                />
              </div>
              <ModalInfoItem
                label="Usuario que registró"
                value={operation.createdBy}
              />
              <ModalInfoItem
                label="Fecha y hora"
                value={formatDateTime(operation.createdAt)}
              />
            </div>
          </ModalSection>

          {om?.isEdited && (
            <ModalSection>
              <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
                Historial de edición
              </h3>
              <div className="cc-panel-inset space-y-2 rounded-xl border-blue-200 px-4 py-3 text-sm dark:border-sky-500/35">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {om.editedAt ? formatDateTime(om.editedAt) : "Fecha no disp."}{" "}
                  · {om.editedByName || "Operador"}
                </p>
                {om.editReason && (
                  <p className="text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">Motivo:</span>{" "}
                    {om.editReason}
                  </p>
                )}
                {before && (
                  <div className="mt-2 space-y-1.5 text-xs">
                    {before.direction !== om.direction && (
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Tipo:</span>{" "}
                        {getOtherMovementLabel(before.direction)} →{" "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {getOtherMovementLabel(om.direction)}
                        </span>
                      </p>
                    )}
                    {before.resourceId !== om.resourceId && (
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Cuenta:</span>{" "}
                        {before.resourceName || "Anterior"} →{" "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {om.resourceName}
                        </span>
                      </p>
                    )}
                    {before.amountCents !== om.amountCents && (
                      <p className="text-slate-600 dark:text-slate-300 tabular-nums">
                        <span className="font-semibold">Monto:</span>{" "}
                        {formatCurrency(before.amountPesos)} →{" "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatCurrency(om.amountPesos)}
                        </span>
                      </p>
                    )}
                    {before.reason !== om.reason && (
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Motivo:</span>{" "}
                        {before.reason} →{" "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {om.reason}
                        </span>
                      </p>
                    )}
                    {(before.reference ?? "") !== (om.reference ?? "") && (
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-semibold">Referencia:</span>{" "}
                        {before.reference || "Sin referencia"} →{" "}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {om.reference || "Sin referencia"}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            </ModalSection>
          )}

          {om?.status === "reversed" && (
            <ModalSection>
              <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
                Reversión registrada
              </h3>
              <div className="cc-panel-inset space-y-1.5 rounded-xl border-rose-200 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/40 dark:text-rose-300">
                <p className="text-xs font-medium opacity-85">
                  {om.reversedAt
                    ? formatDateTime(om.reversedAt)
                    : "Fecha no disp."}{" "}
                  · {om.reversedByName || "Operador"}
                </p>
                <p>
                  <span className="font-semibold">Motivo:</span>{" "}
                  {om.reversalReason || "Sin motivo registrado"}
                </p>
              </div>
            </ModalSection>
          )}
        </div>
      </ModalShell>
    );
  }

  const clarifications = [...(operation.clarifications ?? [])].sort(
    (firstClarification, secondClarification) =>
      new Date(secondClarification.createdAt).getTime() -
      new Date(firstClarification.createdAt).getTime(),
  );
  const corrections = [...(operation.corrections ?? [])].sort(
    (firstCorrection, secondCorrection) =>
      new Date(secondCorrection.createdAt).getTime() -
      new Date(firstCorrection.createdAt).getTime(),
  );

  return (
    <ModalShell
      title={`Folio ${operation.folio || operation.bankFolio}`}
      description="Detalle de operación"
      onClose={onClose}
      closeOnOverlayClick
      maxWidth="lg"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onDownloadReceipt &&
            operation.type === "retiro" &&
            operation.status !== "cancelado" && (
              <button
                type="button"
                onClick={() => onDownloadReceipt(operation)}
                className="btn-secondary"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Descargar PDF
              </button>
            )}
          {onOpenReceipt &&
            operation.type === "retiro" &&
            operation.status !== "cancelado" && (
              <button
                type="button"
                onClick={() => onOpenReceipt(operation)}
                className="btn-primary"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Imprimir ticket
              </button>
            )}
          <button type="button" onClick={onClose} className="btn-secondary">
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <ModalSection>
          <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
            Información principal
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            <ModalInfoItem
              label="Tipo"
              value={operation.type === "deposito" ? "Depósito" : "Retiro"}
            />
            <ModalInfoItem
              label="Estado"
              value={<OperationStatusBadge status={operation.status} />}
            />
            <ModalInfoItem
              label="Folio interno"
              value={operation.folio || operation.bankFolio}
            />
            {operation.bankReference &&
              operation.bankReference !== (operation.folio || "") && (
                <ModalInfoItem
                  label="Referencia bancaria"
                  value={operation.bankReference}
                />
              )}
            <ModalInfoItem
              label="Monto"
              value={formatCurrency(operation.amount)}
            />
            <ModalInfoItem
              label="Comisión"
              value={formatCurrency(operation.commission)}
            />
            <ModalInfoItem
              label={
                operation.type === "deposito"
                  ? "Banco de emisión"
                  : "Banco de recepción"
              }
              value={
                operation.type === "deposito"
                  ? operation.bankTo
                  : operation.bankFrom
              }
            />
            <ModalInfoItem
              label="Movimiento en caja"
              value={
                operation.type === "deposito"
                  ? "Efectivo recibido"
                  : "Efectivo entregado"
              }
            />
          </div>
        </ModalSection>

        <ModalSection>
          <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
            Personas y registro
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            {operation.senderName && (
              <ModalInfoItem
                label={
                  operation.type === "retiro"
                    ? "Persona que envía"
                    : "Nombre de quien envía"
                }
                value={operation.senderName}
              />
            )}
            {operation.receiverName && (
              <ModalInfoItem
                label={
                  operation.type === "retiro"
                    ? "Persona que recibe"
                    : "Nombre de quien recibe"
                }
                value={operation.receiverName}
              />
            )}
            {operation.status === "pendiente" && (
              <ModalInfoItem
                label="Motivo de pendiente"
                value={getPendingWithdrawalReasonLabel(operation)}
              />
            )}
            {operation.destinationAccountLast4 && (
              <ModalInfoItem
                label="Cuenta destino"
                value={`**** ${operation.destinationAccountLast4}`}
              />
            )}
            {operation.whatsappLast4 && (
              <ModalInfoItem
                label="WhatsApp (últimos 4 dígitos)"
                value={`**** ${operation.whatsappLast4}`}
              />
            )}
            {operation.withdrawalCommissionMode && (
              <ModalInfoItem
                label="Modo de comisión"
                value={
                  withdrawalCommissionModeLabels[
                    operation.withdrawalCommissionMode
                  ]
                }
              />
            )}
            {operation.customerCashReceived !== undefined && (
              <ModalInfoItem
                label="Efectivo entregado"
                value={formatCurrency(operation.customerCashReceived)}
              />
            )}
            <ModalInfoItem
              label="Usuario que registró"
              value={operation.createdBy}
            />
            <ModalInfoItem
              label="Fecha y hora"
              value={formatDateTime(operation.createdAt)}
            />
          </div>
        </ModalSection>

        {clarifications.length > 0 && (
          <ModalSection>
            <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Aclaraciones
            </h3>
            <div className="space-y-3">
              {clarifications.map((clarification) => (
                <div
                  key={clarification.id}
                  className="cc-panel-inset rounded-xl border-amber-200 px-4 py-3 dark:border-amber-500/35"
                >
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {clarification.reason}
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700 dark:text-slate-300">
                    {clarification.note}
                  </p>
                  {clarification.reference && (
                    <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-800 dark:text-white">
                        Referencia:
                      </span>{" "}
                      {clarification.reference}
                    </p>
                  )}
                  <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {clarification.createdBy} ·{" "}
                    {formatDateTime(clarification.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          </ModalSection>
        )}

        {corrections.length > 0 && (
          <ModalSection>
            <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Correcciones
            </h3>
            <div className="space-y-4">
              {corrections.map((correction) => {
                const changes = getCorrectionChanges(
                  correction.before,
                  correction.after,
                  operation.type,
                );

                return (
                  <div
                    key={correction.id}
                    className="cc-panel-inset rounded-xl border-blue-200 px-4 py-3 dark:border-sky-500/35"
                  >
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {formatDateTime(correction.createdAt)} ·{" "}
                      {correction.createdBy}
                    </p>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-800 dark:text-white">
                        Motivo:
                      </span>{" "}
                      {correction.reason}
                    </p>
                    <div className="mt-3 space-y-2">
                      {changes.map((change) => (
                        <div
                          key={change.label}
                          className={`grid gap-1 rounded-lg bg-white/80 px-3 py-2 text-sm dark:bg-slate-900/70 ${change.label === "Comisión recalculada automáticamente" ? "" : "md:grid-cols-[140px_1fr]"}`}
                        >
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {change.label}
                          </span>
                          <span
                            className={
                              operation.type === "retiro"
                                ? "text-slate-600 dark:text-slate-300 tabular-nums"
                                : "text-slate-600 dark:text-slate-300"
                            }
                          >
                            {change.before} →{" "}
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {change.after}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                    {operation.type === "retiro" && (
                      <WithdrawalCorrectionOutcome
                        operation={operation}
                        snapshot={correction.after}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </ModalSection>
        )}

        {operation.isEdited && corrections.length === 0 && (
          <div className="cc-panel-inset rounded-xl border-rose-200 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/40 dark:text-rose-300">
            Esta operación fue editada. Más adelante se mostrará aquí el
            historial de cambios.
          </div>
        )}
      </div>
    </ModalShell>
  );
}

function getCorrectionChanges(
  before: OperationCorrectionSnapshot,
  after: OperationCorrectionSnapshot,
  type: Operation["type"],
) {
  const changes: Array<{ label: string; before: string; after: string }> = [];

  if (type === "retiro") {
    addChange(
      changes,
      "Monto del retiro",
      before.amount,
      after.amount,
      formatCurrency,
    );
    addChange(changes, "Banco", before.bankFrom, after.bankFrom);
    addChange(changes, "Folio/referencia", before.bankFolio, after.bankFolio);
    addChange(
      changes,
      "Referencia",
      before.destinationReference,
      after.destinationReference,
    );
    addChange(
      changes,
      "Persona que recibe",
      before.receiverName,
      after.receiverName,
    );
    addChange(
      changes,
      "Comisión recalculada automáticamente",
      before.commission,
      after.commission,
      formatCurrency,
    );
    return changes;
  }

  addChange(changes, "Monto", before.amount, after.amount, formatCurrency);
  addChange(
    changes,
    "Comisión",
    before.commission,
    after.commission,
    formatCurrency,
  );
  addChange(changes, "Total", before.total, after.total, formatCurrency);
  addChange(changes, "Folio", before.bankFolio, after.bankFolio);
  addChange(changes, "Banco origen", before.bankFrom, after.bankFrom);
  addChange(changes, "Banco destino", before.bankTo, after.bankTo);
  addChange(
    changes,
    "Cuenta destino",
    before.destinationAccountLast4,
    after.destinationAccountLast4,
  );
  addChange(
    changes,
    "Referencia",
    before.destinationReference,
    after.destinationReference,
  );
  addChange(changes, "Quien recibe", before.receiverName, after.receiverName);
  addChange(
    changes,
    "Forma comisión",
    before.withdrawalCommissionMode,
    after.withdrawalCommissionMode,
  );
  addChange(
    changes,
    "Efectivo cliente",
    before.customerCashReceived,
    after.customerCashReceived,
    formatOptionalCurrency,
  );
  addChange(
    changes,
    "Movimiento banco",
    before.bankMovementAmount,
    after.bankMovementAmount,
    formatOptionalCurrency,
  );

  return changes;
}

function WithdrawalCorrectionOutcome({
  operation,
  snapshot,
}: {
  operation: Operation;
  snapshot: OperationCorrectionSnapshot;
}) {
  // Read this correction's saved amounts; use existing helpers for older records.
  const correctedOperation = {
    ...operation,
    ...snapshot,
    customerCashReceived: snapshot.customerCashReceived,
    withdrawalCommissionMode: snapshot.withdrawalCommissionMode,
  };
  const cashDelivered = formatCurrency(
    getWithdrawalCashDeliveryAmount(correctedOperation),
  );
  const bankReceived = formatCurrency(
    snapshot.bankMovementAmount ??
      getWithdrawalBankCreditAmount(correctedOperation),
  );
  const commission = formatCurrency(snapshot.commission);
  const pending = operation.status === "pendiente";

  return (
    <div className="mt-3 border-t border-slate-200/80 pt-3 text-sm leading-6 text-slate-700 dark:border-slate-700/80 dark:text-slate-300 tabular-nums">
      <h4 className="mb-1 font-semibold text-slate-900 dark:text-white">
        Cómo quedó el retiro
      </h4>
      <p>
        {pending ? "Monto del retiro pendiente" : "Monto del retiro"}:{" "}
        {formatCurrency(snapshot.amount)}
      </p>
      {operation.status === "cancelado" ? (
        <p>
          El retiro está cancelado; no mantiene efectivo apartado ni movimientos
          financieros activos.
        </p>
      ) : pending ? (
        <>
          <p>Efectivo apartado: {cashDelivered}.</p>
          <p>Banco receptor: {snapshot.bankFrom || "No registrado"}.</p>
          <p>
            La comisión todavía no se ha realizado porque el retiro sigue
            pendiente.
          </p>
        </>
      ) : snapshot.withdrawalCommissionMode === "deducted" ? (
        <>
          <p>Comisión: {commission}</p>
          <p>El cliente recibió físicamente: {cashDelivered}.</p>
          <p>El banco recibió: {bankReceived}.</p>
          <p>La comisión se descontó del efectivo entregado.</p>
        </>
      ) : (
        <>
          <p>El cliente recibió: {cashDelivered} en efectivo.</p>
          <p>El banco recibió: {bankReceived}.</p>
          {snapshot.withdrawalCommissionMode === "cash" ? (
            <p>La comisión de {commission} se cobró en efectivo.</p>
          ) : snapshot.withdrawalCommissionMode === "deposited" ? (
            <p>
              De ese importe, {commission} corresponden a la comisión
              depositada.
            </p>
          ) : (
            <p>Comisión: {commission}. Forma de cobro no registrada.</p>
          )}
        </>
      )}
    </div>
  );
}

function addChange<T>(
  changes: Array<{ label: string; before: string; after: string }>,
  label: string,
  beforeValue: T,
  afterValue: T,
  formatValue: (value: T) => string = formatOptionalValue,
) {
  if (beforeValue === afterValue) return;

  changes.push({
    label,
    before: formatValue(beforeValue),
    after: formatValue(afterValue),
  });
}

function formatOptionalValue(value: unknown): string {
  return value === undefined || value === "" ? "No registrado" : String(value);
}

function formatOptionalCurrency(value: number | undefined): string {
  return value === undefined ? "No registrado" : formatCurrency(value);
}
