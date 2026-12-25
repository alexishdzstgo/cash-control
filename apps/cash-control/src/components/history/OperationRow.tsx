import { ActionMenu } from "@/components/shared/ActionMenu";
import {
  ArrowLeftRight,
  CheckCircle2,
  Eye,
  FilePenLine,
  MessageSquareText,
  Pencil,
  ReceiptText,
  RotateCcw,
} from "@/components/system/icons";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import {
  type HistoryOperation,
  isClientOperation,
  type Operation,
} from "@/types/operation";
import { OperationStatusBadge } from "./OperationStatusBadge";
import { OperationTypeBadge } from "./OperationTypeBadge";

type OperationRowProps = {
  operation: HistoryOperation;
  onViewDetails: (operation: HistoryOperation) => void;
  canCorrect: boolean;
  onCorrectOperation: (operation: HistoryOperation) => void;
  onAddClarification: (operation: HistoryOperation) => void;
  canDeliver: boolean;
  onMarkAsDelivered: (operation: HistoryOperation) => void;
  onManageOtherMovement?: (operation: HistoryOperation) => void;
  onManageAdministrativeMovement?: (operation: HistoryOperation) => void;
  onOpenReceipt?: (operation: Operation) => void;
};

export function OperationRow({
  operation,
  onViewDetails,
  canCorrect,
  onCorrectOperation,
  onAddClarification,
  canDeliver,
  onMarkAsDelivered,
  onManageOtherMovement,
  onManageAdministrativeMovement,
  onOpenReceipt,
}: OperationRowProps) {
  const clarificationCount = operation.clarifications?.length ?? 0;
  const correctionCount = operation.corrections?.length ?? 0;
  const otherMovement = operation.otherMovement;
  const adminMovement = operation.administrativeMovement;
  const isClientOp = isClientOperation(operation);
  const isReversedOther = otherMovement?.status === "reversed";

  return (
    <tr className="group relative bg-white transition-colors duration-200 hover:bg-slate-50/70 dark:bg-transparent dark:hover:bg-slate-800/60">
      <td className="px-4 py-3">
        <OperationTypeBadge type={operation.type} />
      </td>

      <td className="px-4 py-3">
        <div className="font-mono font-medium tabular-nums text-slate-700 dark:text-slate-200">
          {otherMovement
            ? otherMovement.folio
            : adminMovement
              ? adminMovement.folio || operation.folio || operation.bankFolio
              : operation.folio || operation.bankFolio}
        </div>
        {!otherMovement &&
          !adminMovement &&
          operation.bankReference &&
          operation.bankReference !== (operation.folio || "") && (
            <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
              Ref. banco: {operation.bankReference}
            </div>
          )}
        {otherMovement && (
          <div
            className="mt-0.5 max-w-[260px] truncate text-xs text-slate-500 dark:text-slate-400"
            title={`${
              otherMovement.direction === "bank_in_cash_out"
                ? `${otherMovement.resourceName} (+) / ${otherMovement.counterpartResourceName || "Caja 1"} (-)`
                : otherMovement.direction === "bank_out_cash_in"
                  ? `${otherMovement.resourceName} (-) / ${otherMovement.counterpartResourceName || "Caja 1"} (+)`
                  : otherMovement.resourceName
            } · ${otherMovement.reason}${otherMovement.reference ? ` · Ref: ${otherMovement.reference}` : ""}`}
          >
            {otherMovement.direction === "bank_in_cash_out"
              ? `${otherMovement.resourceName} (+) · ${otherMovement.counterpartResourceName || "Caja 1"} (-)`
              : otherMovement.direction === "bank_out_cash_in"
                ? `${otherMovement.resourceName} (-) · ${otherMovement.counterpartResourceName || "Caja 1"} (+)`
                : otherMovement.resourceName}{" "}
            · {otherMovement.reason}
          </div>
        )}
        {adminMovement && (
          <div
            className="mt-0.5 max-w-[240px] truncate text-xs text-slate-500 dark:text-slate-400"
            title={
              adminMovement.v2Category === "transfer_internal"
                ? `${adminMovement.originResourceName ?? "Origen"} → ${adminMovement.destinationResourceName ?? "Destino"}${adminMovement.explanation ? ` · ${adminMovement.explanation}` : ""}`
                : `${adminMovement.resourceName}${adminMovement.explanation ? ` · ${adminMovement.explanation}` : ""}`
            }
          >
            {adminMovement.v2Category === "transfer_internal"
              ? `${adminMovement.originResourceName ?? "Origen"} → ${adminMovement.destinationResourceName ?? "Destino"}`
              : adminMovement.resourceName}
            {adminMovement.explanation ? ` · ${adminMovement.explanation}` : ""}
          </div>
        )}
      </td>

      <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
        {formatCurrency(operation.amount)}
      </td>

      <td className="px-4 py-3">
        <OperationStatusBadge status={operation.status} />
      </td>

      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
        {operation.createdBy}
      </td>

      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
        {formatDateTime(operation.createdAt)}
      </td>

      <td className="px-4 py-3">
        {isReversedOther ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300">
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Revertido
          </span>
        ) : correctionCount > 0 && clarificationCount > 0 ? (
          <span className="cc-status-neutral inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200">
            <FilePenLine aria-hidden="true" className="h-3.5 w-3.5" />
            {correctionCount} corr. · {clarificationCount} acl.
          </span>
        ) : correctionCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300">
            <FilePenLine aria-hidden="true" className="h-3.5 w-3.5" />
            {correctionCount === 1
              ? "Corregida"
              : `${correctionCount} correcciones`}
          </span>
        ) : clarificationCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300">
            <MessageSquareText aria-hidden="true" className="h-3.5 w-3.5" />
            {clarificationCount === 1
              ? "Tiene aclaración"
              : `${clarificationCount} aclaraciones`}
          </span>
        ) : operation.isEdited ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300">
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
            Editado
          </span>
        ) : (
          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
            Sin cambios
          </span>
        )}
      </td>

      <td className="px-4 py-3">
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            title="Ver detalle"
            aria-label={`Ver detalle de la operación ${operation.bankFolio}`}
            onClick={() => onViewDetails(operation)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <Eye aria-hidden="true" className="h-4 w-4" />
          </button>

          {isClientOp && canDeliver && operation.status === "pendiente" && (
            <button
              type="button"
              onClick={() => onMarkAsDelivered(operation)}
              className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm font-semibold text-amber-800 shadow-xs transition hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 shrink-0"
            >
              <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
              Entregar
            </button>
          )}

          {isClientOp ? (
            <ActionMenu
              items={[
                ...(onOpenReceipt &&
                operation.type === "retiro" &&
                operation.status !== "cancelado"
                  ? [
                      {
                        label: "Generar ticket (PDF)",
                        icon: (
                          <ReceiptText aria-hidden="true" className="h-4 w-4" />
                        ),
                        onClick: () => onOpenReceipt(operation),
                      },
                    ]
                  : []),
                ...(canCorrect
                  ? [
                      {
                        label: "Corregir operación",
                        icon: (
                          <FilePenLine aria-hidden="true" className="h-4 w-4" />
                        ),
                        onClick: () => onCorrectOperation(operation),
                      },
                    ]
                  : []),
                {
                  label: "Agregar aclaración",
                  icon: (
                    <MessageSquareText aria-hidden="true" className="h-4 w-4" />
                  ),
                  onClick: () => onAddClarification(operation),
                },
              ]}
            />
          ) : adminMovement && onManageAdministrativeMovement ? (
            <ActionMenu
              items={[
                {
                  label: "Ver en Fondos del negocio",
                  icon: (
                    <ArrowLeftRight aria-hidden="true" className="h-4 w-4" />
                  ),
                  onClick: () => onManageAdministrativeMovement(operation),
                },
              ]}
            />
          ) : otherMovement && onManageOtherMovement ? (
            <ActionMenu
              items={[
                {
                  label: "Gestionar en Otros",
                  icon: (
                    <ArrowLeftRight aria-hidden="true" className="h-4 w-4" />
                  ),
                  onClick: () => onManageOtherMovement(operation),
                },
              ]}
            />
          ) : null}
        </div>
      </td>
    </tr>
  );
}
