"use client";

import { useMemo, useState } from "react";
import { IconBadge, SystemIcons } from "@/components/system";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Link2,
  RotateCcw,
  ShieldAlert,
} from "@/components/system/icons";
import { Badge } from "@/components/ui/badge";
import type {
  IncidenceResolutionType,
  ReportIncidenceItem,
} from "@/lib/api-v2/types";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type { ResolutionActionChoice } from "./ResolveIncidenceModal";

type IncidencesTabProps = {
  incidences: ReportIncidenceItem[];
  highlightedIncidenceId?: string | null;
  onStartResolve: (
    incidence: ReportIncidenceItem,
    action: ResolutionActionChoice,
  ) => void;
};

type IncidenceFilter = "pending" | "resolved" | "all";

function getIncidenceTypeLabel(type: ReportIncidenceItem["type"]): string {
  switch (type) {
    case "cash_shortage":
      return "Faltante en caja";
    case "cash_surplus":
      return "Sobrante en caja";
    case "bank_discrepancy":
      return "Descuadre bancario";
    case "unidentified_cash":
      return "Dinero sin origen";
    default:
      return "Incidencia";
  }
}

function getResolutionEventLabel(eventType: IncidenceResolutionType): string {
  switch (eventType) {
    case "reintegration_partial":
      return "Reintegro parcial";
    case "reintegration_final":
      return "Reintegro total";
    case "explained_by_operation":
      return "Aclarada con operación";
    case "confirmed_loss":
      return "Pérdida confirmada";
    case "confirmed_surplus":
      return "Sobrante confirmado";
    default:
      return eventType;
  }
}

export function IncidencesTab({
  incidences,
  highlightedIncidenceId = null,
  onStartResolve,
}: IncidencesTabProps) {
  const [filter, setFilter] = useState<IncidenceFilter>("pending");

  const counts = useMemo(() => {
    const pending = incidences.filter(
      (i) => i.unresolvedAmountCents > 0,
    ).length;
    const resolved = incidences.length - pending;
    return { pending, resolved, all: incidences.length };
  }, [incidences]);

  const visibleIncidences = useMemo(() => {
    if (filter === "pending") {
      return incidences.filter((i) => i.unresolvedAmountCents > 0);
    }
    if (filter === "resolved") {
      return incidences.filter((i) => i.unresolvedAmountCents === 0);
    }
    return incidences;
  }, [incidences, filter]);

  return (
    <div className="space-y-4">
      {/* Cabecera de filtros */}
      <div className="cc-surface-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Pendientes, faltantes y ajustes post-corte
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Resuelve diferencias de hoy o días anteriores sin alterar cortes
            históricos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter("pending")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              filter === "pending"
                ? "cc-status-warn cc-status-warn-text border-amber-400/50"
                : "border-[var(--border)] bg-[var(--panel-inset-bg)] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Pendientes ({counts.pending})
          </button>
          <button
            type="button"
            onClick={() => setFilter("resolved")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              filter === "resolved"
                ? "cc-status-ok cc-status-ok-text border-emerald-400/50"
                : "border-[var(--border)] bg-[var(--panel-inset-bg)] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Resueltas ({counts.resolved})
          </button>
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              filter === "all"
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-[var(--border)] bg-[var(--panel-inset-bg)] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Todas ({counts.all})
          </button>
        </div>
      </div>

      {/* Lista de incidencias */}
      {visibleIncidences.length === 0 ? (
        <div className="cc-surface-card py-12 text-center">
          <div className="mb-3 flex justify-center">
            <IconBadge icon={SystemIcons.ok} tone="mint" size="lg" />
          </div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {filter === "pending"
              ? "Sin incidencias pendientes por resolver"
              : "No hay incidencias en esta vista"}
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {filter === "pending"
              ? "Todos los faltantes y sobrantes históricos están aclarados."
              : "Cambia el filtro superior para ver otros registros."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleIncidences.map((inc) => {
            const isPending = inc.unresolvedAmountCents > 0;
            const isShortage = inc.direction === "shortage";
            const isHighlighted = highlightedIncidenceId === inc.id;
            const isBank = inc.resourceType === "bank_account";

            return (
              <article
                key={inc.id}
                className={`cc-surface-card p-5 transition ${
                  isHighlighted
                    ? "border-blue-500 ring-2 ring-blue-500/20"
                    : isPending
                      ? "border-amber-500/40 dark:border-amber-400/35"
                      : ""
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  {/* Izquierda: Identidad y montos */}
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <IconBadge
                        icon={isBank ? SystemIcons.bank : SystemIcons.wallet}
                        tone={isShortage ? "rose" : "blue"}
                        size="sm"
                      />
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {inc.folio}
                      </span>
                      <Badge variant={isShortage ? "alert" : "neutral"}>
                        {getIncidenceTypeLabel(inc.type)}
                      </Badge>
                      {isPending ? (
                        <Badge variant="alert">
                          <Clock className="h-3 w-3" />
                          {inc.status === "PARTIALLY_RESOLVED"
                            ? "Resuelta parcialmente"
                            : "Pendiente"}
                        </Badge>
                      ) : (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" />
                          Resuelta
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        Recurso:{" "}
                        <strong className="text-slate-900 dark:text-white">
                          {inc.resourceName}
                        </strong>
                      </span>
                      <span>
                        Detectada:{" "}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {formatDateTime(inc.createdAt)}
                        </strong>
                      </span>
                      {inc.originCutFolio && (
                        <span>
                          Corte origen:{" "}
                          <strong className="font-mono text-slate-700 dark:text-slate-200">
                            {inc.originCutFolio}
                          </strong>
                        </span>
                      )}
                    </div>

                    {inc.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          Nota del corte:
                        </span>{" "}
                        {inc.notes}
                      </p>
                    )}
                  </div>

                  {/* Derecha: Cifras + acciones */}
                  <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
                    <div className="flex items-baseline gap-4">
                      <div className="text-left lg:text-right">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Original
                        </p>
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                          {isShortage ? "-" : "+"}
                          {formatCurrency(inc.originalAmountCents / 100)}
                        </p>
                      </div>
                      <div className="text-left lg:text-right">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Pendiente
                        </p>
                        <p
                          className={`text-lg font-extrabold tabular-nums ${
                            !isPending
                              ? "text-emerald-600 dark:text-emerald-400"
                              : isShortage
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-sky-600 dark:text-sky-400"
                          }`}
                        >
                          {formatCurrency(inc.unresolvedAmountCents / 100)}
                        </p>
                      </div>
                    </div>

                    {isPending && (
                      <div className="flex flex-wrap items-center gap-2">
                        {isShortage && (
                          <button
                            type="button"
                            onClick={() => onStartResolve(inc, "reintegration")}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/12 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Registrar dinero encontrado</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onStartResolve(inc, "explained_by_operation")
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600/12 px-3 py-1.5 text-xs font-bold text-sky-700 transition hover:bg-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Aclarar con operación</span>
                        </button>
                        {isShortage ? (
                          <button
                            type="button"
                            onClick={() =>
                              onStartResolve(inc, "confirmed_loss")
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600/12 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>Confirmar pérdida</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onStartResolve(inc, "confirmed_surplus")
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/12 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Confirmar sobrante</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Historial de resoluciones aplicadas a esta incidencia */}
                {inc.resolutions.length > 0 && (
                  <div className="mt-4 border-t border-[var(--border)] pt-3">
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Historial de resoluciones ({inc.resolutions.length})
                    </p>
                    <div className="space-y-1.5">
                      {inc.resolutions.map((res) => (
                        <div
                          key={res.id}
                          className="cc-panel-inset flex flex-col gap-1 rounded-xl px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              {getResolutionEventLabel(res.eventType)}
                            </span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {formatCurrency(res.amountResolvedCents / 100)}
                            </span>
                            {res.linkedOperationFolio && (
                              <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                                Op: {res.linkedOperationFolio}
                              </span>
                            )}
                            {res.notes && (
                              <span className="text-slate-500 dark:text-slate-400">
                                &mdash; {res.notes}
                              </span>
                            )}
                          </div>
                          <span className="whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                            {res.actorName} &middot;{" "}
                            {formatDateTime(res.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
