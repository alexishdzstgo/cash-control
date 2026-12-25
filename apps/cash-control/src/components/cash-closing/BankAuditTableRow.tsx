"use client";

import Link from "next/link";
import { OperationTypeBadge } from "@/components/history/OperationTypeBadge";
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  FilePenLine,
  Pencil,
  RotateCcw,
} from "@/components/system/icons";
import type {
  MovementVerificationState,
  ShiftBankMovement,
} from "@/lib/api-v2/types";
import { getNormalizedBankOperationType } from "@/lib/bankReconciliation";
import { formatCurrency } from "@/lib/formatters";

type BankAuditTableRowProps = {
  movement: ShiftBankMovement;
  verification: MovementVerificationState;
  onToggleAudited: (isAudited: boolean) => void;
  onCorrectOperation: (movement: ShiftBankMovement) => void;
  readOnly?: boolean;
};

export function BankAuditTableRow({
  movement,
  verification,
  onToggleAudited,
  onCorrectOperation,
  readOnly = false,
}: BankAuditTableRowProps) {
  const opKind = getNormalizedBankOperationType(
    movement.operationType,
    movement.direction,
  );
  const isOtherMovement =
    opKind === "otro_ingreso" ||
    opKind === "otro_egreso" ||
    opKind === "otro_cobro_tienda" ||
    opKind === "otro_pago_tienda";
  const isAdminMovement =
    opKind === "fondo_ingreso" ||
    opKind === "fondo_egreso" ||
    opKind === "fondo_transferencia";
  const isOutflow = movement.direction === "OUTFLOW";
  const isAudited = verification.reviewStatus === "reviewed_ok";
  const isReversal = Boolean(movement.isReversal);
  const isCorrected = Boolean(movement.isCorrected);
  const isNonAuditable = isReversal || isCorrected;
  const canCorrect =
    !readOnly &&
    !isOtherMovement &&
    !isAdminMovement &&
    Boolean(movement.operationId) &&
    !isReversal &&
    !isCorrected &&
    (movement.operationStatus === "completed" ||
      movement.operationStatus == null);

  const formattedTime = new Date(movement.createdAt).toLocaleTimeString(
    "es-MX",
    {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    },
  );

  const extractLast4 = (raw?: string | null): string | null => {
    if (!raw) return null;
    const cleaned = raw.replace(/[^a-zA-Z0-9]/g, "").trim();
    if (!cleaned) return null;
    return cleaned.slice(-4);
  };

  const isClientOp =
    !isReversal && (opKind === "deposito" || opKind === "retiro");

  const primaryLast4 =
    opKind === "deposito"
      ? (extractLast4(movement.customerAccountRef) ??
        extractLast4(movement.bankFolio))
      : opKind === "retiro"
        ? extractLast4(
            movement.bankFolio && movement.bankFolio !== movement.operationFolio
              ? movement.bankFolio
              : movement.customerAccountRef,
          )
        : null;

  const clientNamesLabel = (() => {
    const sender = movement.senderName?.trim() || "";
    const receiver = movement.receiverName?.trim() || "";
    if (opKind === "deposito") {
      if (
        receiver &&
        sender &&
        sender.toLowerCase() !== "cliente en efectivo"
      ) {
        return sender.toLowerCase() === receiver.toLowerCase()
          ? receiver
          : `${sender} → ${receiver}`;
      }
      return receiver || sender || null;
    }
    if (sender && receiver) {
      return sender.toLowerCase() === receiver.toLowerCase()
        ? receiver
        : `${sender} → ${receiver}`;
    }
    return receiver || sender || null;
  })();

  const refBadgeText = isClientOp
    ? primaryLast4
      ? opKind === "deposito"
        ? `Cta. ${primaryLast4}`
        : `Ref. ${primaryLast4}`
      : null
    : null;

  const clientSummary = isClientOp
    ? (clientNamesLabel ?? (refBadgeText ? "" : "Sin referencia"))
    : movement.concept;

  const clientTooltip = isClientOp
    ? [refBadgeText, clientNamesLabel].filter(Boolean).join(" · ")
    : movement.concept;

  return (
    <tr
      className={`transition-colors duration-150 ${
        isNonAuditable
          ? "bg-slate-50/70 opacity-75 dark:bg-slate-900/40"
          : isAudited
            ? "bg-emerald-50/35 hover:bg-emerald-50/60 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/15"
            : "bg-white hover:bg-slate-50/80 dark:bg-transparent dark:hover:bg-slate-800/60"
      }`}
    >
      {/* Tipo (Depósito / Retiro / Otro / Reversión) */}
      <td className="px-2.5 py-2.5 align-middle whitespace-nowrap">
        {isReversal ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <RotateCcw className="h-3.5 w-3.5" />
            Reversión
          </span>
        ) : (
          <OperationTypeBadge type={opKind} />
        )}
      </td>

      {/* Folio y Hora */}
      <td className="px-2.5 py-2.5 align-middle whitespace-nowrap">
        <div className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100">
          {movement.operationFolio}
        </div>
        {isOtherMovement &&
          movement.bankFolio &&
          movement.bankFolio !== movement.operationFolio && (
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Ref: {movement.bankFolio}
            </div>
          )}
        <div className="text-[11px] text-slate-400 tabular-nums">
          {formattedTime}
        </div>
      </td>

      {/* Referencia (últimos 4 dígitos) + Cliente / Concepto */}
      <td className="px-2.5 py-2.5 align-middle max-w-[260px] xl:max-w-[320px]">
        <div className="flex items-center gap-1.5 min-w-0">
          {refBadgeText && (
            <span className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
              {refBadgeText}
            </span>
          )}
          {clientSummary && (
            <span
              className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate"
              title={clientTooltip}
            >
              {clientSummary}
            </span>
          )}
          {isCorrected && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300">
              <FilePenLine className="h-3 w-3" />
              {isOtherMovement ? "Editado" : "Corregida"}
            </span>
          )}
          {isReversal && (
            <span className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Reversión
            </span>
          )}
        </div>
        <div className="text-[11px] text-slate-400 truncate">
          {movement.operatorName}
        </div>
      </td>

      {/* Impacto en Banco */}
      <td className="px-2.5 py-2.5 text-right align-middle whitespace-nowrap">
        <span
          className={`text-sm font-bold tabular-nums ${
            isOutflow
              ? "text-blue-700 dark:text-sky-400"
              : "text-emerald-700 dark:text-emerald-400"
          }`}
        >
          {isOutflow ? "-" : "+"}
          {formatCurrency(movement.amountPesos)}
        </span>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {isOutflow ? "Salida banco" : "Entrada banco"}
        </div>
      </td>

      {/* Columna única unificada: Auditado / Pendiente (o exento si fue anulado/espejo) */}
      <td className="px-2.5 py-2.5 text-center align-middle whitespace-nowrap">
        {isNonAuditable ? (
          <span
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-400"
            title="Operación editada/anulada o asiento espejo: se cancela contablemente y no aparece en la app bancaria, por lo que no requiere auditoría."
          >
            No requiere auditoría
          </span>
        ) : (
          <label
            htmlFor={`chk-audited-${movement.id}`}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition select-none ${
              readOnly ? "cursor-not-allowed opacity-75" : "cursor-pointer"
            } ${
              isAudited
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 shadow-xs dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
            }`}
          >
            <input
              id={`chk-audited-${movement.id}`}
              type="checkbox"
              checked={isAudited}
              disabled={readOnly}
              onChange={(e) => onToggleAudited(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 disabled:cursor-not-allowed"
            />
            {isAudited ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Auditado</span>
              </>
            ) : (
              <>
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                <span>Pendiente</span>
              </>
            )}
          </label>
        )}
      </td>

      {/* Acción: Corregir operación / Gestionar en Otros */}
      <td className="px-2.5 py-2.5 text-right align-middle whitespace-nowrap">
        {canCorrect ? (
          <button
            type="button"
            onClick={() => onCorrectOperation(movement)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/15 dark:hover:text-sky-300"
            title={`Corregir ${opKind === "deposito" ? "depósito" : "retiro"} ${movement.operationFolio}`}
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Corregir operación</span>
          </button>
        ) : readOnly ? (
          <span className="text-xs font-medium text-slate-400">
            Solo lectura
          </span>
        ) : isReversal ? (
          <span className="text-xs font-medium text-slate-400">
            Asiento espejo
          </span>
        ) : isOtherMovement ? (
          <Link
            href="/other-movements"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/15 dark:hover:text-sky-300"
            title="Editar o revertir este movimiento desde el módulo Otros"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Ver en Otros</span>
          </Link>
        ) : isAdminMovement ? (
          <Link
            href="/business-funds"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/15 dark:hover:text-sky-300"
            title="Consultar este movimiento en Fondos del negocio"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Ver en Fondos</span>
          </Link>
        ) : isCorrected ? (
          <span className="text-xs font-medium text-slate-400">
            Ya corregida
          </span>
        ) : (
          <span className="text-xs font-medium text-slate-400">—</span>
        )}
      </td>
    </tr>
  );
}
