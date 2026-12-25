"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ModalShell } from "@/components/shared/ModalShell";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Link2,
  RotateCcw,
} from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import type {
  IncidenceResolutionType,
  ReportIncidenceItem,
  ReportRecentOperationItem,
} from "@/lib/api-v2/types";
import { formatCurrency, sanitizeCurrencyInputValue } from "@/lib/formatters";

export type ResolutionActionChoice =
  | "reintegration"
  | "explained_by_operation"
  | "confirmed_loss"
  | "confirmed_surplus";

type ResolveIncidenceModalProps = {
  incidence: ReportIncidenceItem | null;
  initialAction: ResolutionActionChoice;
  businessId: string;
  workstationId: string | null;
  recentOperations: ReportRecentOperationItem[];
  onClose: () => void;
  onResolved: () => Promise<void>;
};

export function ResolveIncidenceModal({
  incidence,
  initialAction,
  businessId,
  workstationId,
  recentOperations,
  onClose,
  onResolved,
}: ResolveIncidenceModalProps) {
  const [action, setAction] = useState<ResolutionActionChoice>(initialAction);
  const [amountStr, setAmountStr] = useState("");
  const [linkedOperationId, setLinkedOperationId] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (incidence) {
      setAction(initialAction);
      setAmountStr((incidence.unresolvedAmountCents / 100).toFixed(2));
      setLinkedOperationId("");
      setNotes("");
      setError(null);
    }
  }, [incidence, initialAction]);

  if (!incidence) return null;

  const isShortage = incidence.direction === "shortage";
  const maxPesos = incidence.unresolvedAmountCents / 100;
  const parsedPesos = Number(amountStr);
  const amountCents = Number.isFinite(parsedPesos)
    ? Math.round(parsedPesos * 100)
    : 0;
  const isFullResolution = amountCents === incidence.unresolvedAmountCents;

  const availableActions: Array<{
    key: ResolutionActionChoice;
    label: string;
    desc: string;
  }> = isShortage
    ? [
        {
          key: "reintegration",
          label: "Registrar dinero encontrado / recuperado",
          desc: `Suma el dinero de vuelta a ${incidence.resourceName} y reduce el faltante.`,
        },
        {
          key: "explained_by_operation",
          label: "Aclarar con operación registrada",
          desc: "Vincula una operación que explica el faltante sin alterar saldos actuales.",
        },
        {
          key: "confirmed_loss",
          label: "Confirmar como pérdida definitiva",
          desc: "No cambia caja/banco; descuenta el monto como pérdida en tus ganancias.",
        },
      ]
    : [
        {
          key: "explained_by_operation",
          label: "Aclarar con operación registrada",
          desc: "Vincula la operación que explica el sobrante sin duplicar saldos.",
        },
        {
          key: "confirmed_surplus",
          label: "Confirmar como sobrante definitivo",
          desc: "No cambia caja/banco; reconoce el monto como ingreso extraordinario.",
        },
      ];

  async function handleSubmit() {
    if (!incidence) return;
    setError(null);

    if (amountCents <= 0) {
      setError("Ingresa un monto válido mayor a $0.00.");
      return;
    }
    if (amountCents > incidence.unresolvedAmountCents) {
      setError(
        `El monto no puede superar el saldo pendiente (${formatCurrency(maxPesos)}).`,
      );
      return;
    }
    if (action === "explained_by_operation" && !linkedOperationId) {
      setError("Selecciona la operación que explica esta incidencia.");
      return;
    }
    if (!notes.trim()) {
      setError(
        "Escribe una nota o justificación breve para dejar constancia en la auditoría.",
      );
      return;
    }

    let eventType: IncidenceResolutionType;
    if (action === "reintegration") {
      eventType = isFullResolution
        ? "reintegration_final"
        : "reintegration_partial";
    } else {
      eventType = action;
    }

    setIsSubmitting(true);
    try {
      const idempotencyKey = `INC-RES-${incidence.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await v2Client.resolveIncidence({
        businessId,
        workstationId: workstationId ?? undefined,
        idempotencyKey,
        incidenceId: incidence.id,
        eventType,
        amountResolvedCents: amountCents,
        linkedOperationId:
          action === "explained_by_operation" ? linkedOperationId : null,
        notes: notes.trim(),
      });

      if (!res.ok) {
        setError(res.message || "No se pudo registrar la resolución.");
        return;
      }

      await onResolved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Error inesperado al resolver la incidencia.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ModalShell
      title={`Resolver incidencia ${incidence.folio}`}
      description={`${incidence.resourceName} · Saldo pendiente actual: ${formatCurrency(maxPesos)}`}
      headerTone={action === "confirmed_loss" ? "rose" : "amber"}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      maxWidth="lg"
      footer={
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="btn-secondary"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={isSubmitting}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white shadow-sm transition disabled:opacity-50 ${
              action === "confirmed_loss"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {isSubmitting ? "Aplicando ajuste..." : "Confirmar resolución"}
            </span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Selector de tipo de resolución */}
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            ¿Cómo deseas resolver este {isShortage ? "faltante" : "sobrante"}?
          </p>
          <div className="grid gap-2">
            {availableActions.map((opt) => {
              const selected = action === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setAction(opt.key)}
                  className={`rounded-xl border p-3 text-left transition ${
                    selected
                      ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/15 dark:border-blue-500 dark:bg-blue-500/15 dark:ring-blue-500/20"
                      : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900/70 dark:hover:bg-slate-800/80"
                  }`}
                >
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {opt.label}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Monto a resolver */}
        <div>
          <label
            htmlFor="resolve-incidence-amount"
            className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            Monto a resolver (máx. {formatCurrency(maxPesos)})
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-sm font-semibold text-slate-400">
              $
            </span>
            <input
              id="resolve-incidence-amount"
              type="text"
              inputMode="decimal"
              value={amountStr}
              onChange={(e) =>
                setAmountStr(sanitizeCurrencyInputValue(e.target.value))
              }
              disabled={isSubmitting}
              className="field-input w-full pl-7 font-bold tabular-nums"
              placeholder="0.00"
            />
          </div>
          {action === "reintegration" &&
            amountCents > 0 &&
            amountCents < incidence.unresolvedAmountCents && (
              <p className="mt-1 text-[11px] font-medium text-blue-700 dark:text-sky-300">
                Se registrará como abono / reintegro parcial. Quedará un saldo
                pendiente de{" "}
                {formatCurrency(
                  (incidence.unresolvedAmountCents - amountCents) / 100,
                )}
                .
              </p>
            )}
        </div>

        {/* Selección de operación vinculada si aplica */}
        {action === "explained_by_operation" && (
          <div className="cc-panel-inset space-y-2 rounded-xl p-3.5">
            <label
              htmlFor="resolve-linked-op"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
              <span>Operación que explica el descuadre</span>
            </label>
            <select
              id="resolve-linked-op"
              value={linkedOperationId}
              onChange={(e) => setLinkedOperationId(e.target.value)}
              disabled={isSubmitting}
              className="field-input w-full text-sm"
            >
              <option value="">Selecciona una operación registrada...</option>
              {recentOperations.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.folio} · {op.type === "deposit" ? "Depósito" : "Retiro"} ·{" "}
                  {formatCurrency(op.amountCents / 100)} ·{" "}
                  {op.senderName || op.receiverName}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              ¿La operación olvidada aún no está capturada? Puedes registrarla
              en{" "}
              <Link
                href="/deposits"
                className="inline-flex items-center gap-0.5 font-bold text-blue-700 hover:underline dark:text-sky-400"
              >
                Depósitos <ExternalLink className="h-2.5 w-2.5" />
              </Link>{" "}
              o{" "}
              <Link
                href="/withdrawals"
                className="inline-flex items-center gap-0.5 font-bold text-blue-700 hover:underline dark:text-sky-400"
              >
                Retiros <ExternalLink className="h-2.5 w-2.5" />
              </Link>{" "}
              y luego vincularla aquí.
            </p>
          </div>
        )}

        {/* Notas obligatorias */}
        <div>
          <label
            htmlFor="resolve-incidence-notes"
            className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            Justificación / notas de auditoría
          </label>
          <textarea
            id="resolve-incidence-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={isSubmitting}
            placeholder="Ej. El billete de $500 apareció en la carpeta de recibos al abrir hoy..."
            className="field-input w-full text-sm"
          />
        </div>

        {/* Vista previa de impacto contable */}
        <div className="cc-panel-inset flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-xs text-slate-700 dark:text-slate-300">
          <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
          <div>
            <p className="font-bold text-slate-900 dark:text-white">
              Impacto al confirmar:
            </p>
            {action === "reintegration" && (
              <p className="mt-0.5">
                Aumentará el saldo real de{" "}
                <strong className="text-slate-900 dark:text-white">
                  {incidence.resourceName}
                </strong>{" "}
                en{" "}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  +{formatCurrency(Math.max(0, amountCents / 100))}
                </strong>{" "}
                y cancelará el monto en suspenso. El corte histórico queda
                intacto.
              </p>
            )}
            {action === "explained_by_operation" && (
              <p className="mt-0.5">
                Vinculará la operación seleccionada a esta incidencia sin
                duplicar dinero en caja ni bancos.
              </p>
            )}
            {action === "confirmed_loss" && (
              <p className="mt-0.5">
                <strong className="text-slate-900 dark:text-white">
                  No modifica caja ni bancos
                </strong>{" "}
                (ya se ajustaron en el corte). Registrará{" "}
                <strong className="text-rose-700 dark:text-rose-400">
                  -{formatCurrency(Math.max(0, amountCents / 100))}
                </strong>{" "}
                como pérdida operativa definitiva en tus ganancias.
              </p>
            )}
            {action === "confirmed_surplus" && (
              <p className="mt-0.5">
                <strong className="text-slate-900 dark:text-white">
                  No modifica caja ni bancos
                </strong>{" "}
                (el dinero ya está contado). Registrará{" "}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  +{formatCurrency(Math.max(0, amountCents / 100))}
                </strong>{" "}
                como ingreso extraordinario en tus ganancias.
              </p>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
