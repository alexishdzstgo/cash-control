"use client";

import Link from "next/link";
import { useState } from "react";
import { IconBadge, SystemIcons } from "@/components/system";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpFromLine,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  TrendingUp,
} from "@/components/system/icons";
import { Badge } from "@/components/ui/badge";
import type { ReportCutItem } from "@/lib/api-v2/types";
import { formatCurrency, formatDateTime } from "@/lib/formatters";

type CutsHistoryTabProps = {
  cuts: ReportCutItem[];
  onInspectIncidence: (incidenceId: string) => void;
};

export function CutsHistoryTab({
  cuts,
  onInspectIncidence,
}: CutsHistoryTabProps) {
  const [expandedCutId, setExpandedCutId] = useState<string | null>(
    cuts[0]?.id ?? null,
  );

  if (cuts.length === 0) {
    return (
      <div className="cc-surface-card py-12 text-center">
        <div className="mb-3 flex justify-center">
          <IconBadge icon={Calculator} tone="neutral" size="lg" />
        </div>
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
          Sin cortes cerrados en este periodo
        </h4>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Prueba ampliar el rango de fechas (Semana o Mes) para consultar cortes
          anteriores.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {cuts.map((cut) => {
        const isExpanded = expandedCutId === cut.id;
        const hasDiff =
          cut.status === "completed_with_issues" ||
          cut.cashCounts.some((c) => c.differenceCents !== 0) ||
          cut.bankAudits.some((b) => b.differenceCents !== 0);
        const openIncsCount = cut.originatedIncidences.filter(
          (i) => i.unresolvedAmountCents > 0,
        ).length;

        return (
          <article
            key={cut.id}
            className={`cc-surface-card overflow-hidden transition ${
              isExpanded ? "border-blue-500/50 dark:border-sky-400/40" : ""
            }`}
          >
            {/* Cabecera clickeable del corte */}
            <button
              type="button"
              onClick={() => setExpandedCutId(isExpanded ? null : cut.id)}
              aria-expanded={isExpanded}
              className="flex w-full flex-col gap-3 px-5 py-4 text-left transition hover:bg-slate-50/70 dark:hover:bg-slate-700/30 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {cut.folio}
                  </span>
                  {hasDiff ? (
                    <Badge variant="alert">
                      <AlertTriangle className="h-3 w-3" />
                      Con diferencias
                    </Badge>
                  ) : (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" />
                      Cuadrado
                    </Badge>
                  )}
                  {openIncsCount > 0 && (
                    <span className="cc-status-warn cc-status-warn-text rounded-full px-2 py-0.5 text-[11px] font-bold">
                      {openIncsCount}{" "}
                      {openIncsCount === 1
                        ? "incidencia abierta"
                        : "incidencias abiertas"}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 tabular-nums dark:bg-emerald-500/15 dark:text-emerald-300">
                    <TrendingUp className="h-3 w-3" />
                    Comisiones:{" "}
                    {formatCurrency((cut.commissions?.totalCents ?? 0) / 100)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Auditor:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {cut.auditorName}
                  </strong>{" "}
                  &middot; {formatDateTime(cut.closedAt || cut.startedAt)}
                  {cut.shiftFolios.length > 0 && (
                    <>
                      {" "}
                      &middot; Turno:{" "}
                      <span className="font-mono">
                        {cut.shiftFolios.join(", ")}
                      </span>
                    </>
                  )}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-3 self-end sm:self-center">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {cut.cashCounts.length}{" "}
                  {cut.cashCounts.length === 1 ? "caja" : "cajas"} &middot;{" "}
                  {cut.bankAudits.length}{" "}
                  {cut.bankAudits.length === 1 ? "banco" : "bancos"}
                </span>
                <span className="cc-panel-inset rounded-lg p-1.5 text-slate-600 dark:text-slate-300">
                  {isExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </span>
              </div>
            </button>

            {/* Detalle desplegable: Esperado vs Contado + Movimientos bancarios auditados */}
            {isExpanded && (
              <div className="space-y-4 border-t border-[var(--border)] bg-[var(--panel-inset-bg)] p-5">
                {cut.notes && (
                  <p className="cc-surface-card rounded-xl px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-white">
                      Observaciones:
                    </strong>{" "}
                    {cut.notes}
                  </p>
                )}

                {/* Comisiones del turno */}
                {cut.commissions && (
                  <div className="cc-surface-card rounded-xl border-emerald-200/80 p-4 dark:border-emerald-500/30">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-2.5">
                        <IconBadge icon={TrendingUp} tone="mint" size="xs" />
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                            Comisiones del turno
                          </p>
                          <p className="text-lg font-extrabold text-emerald-700 tabular-nums dark:text-emerald-400">
                            {formatCurrency(cut.commissions.totalCents / 100)}
                          </p>
                        </div>
                      </div>
                      <Link
                        href={`/business-funds?action=owner_drawing_withdrawal&amount=${(cut.commissions.totalCents / 100).toFixed(2)}&shift=${encodeURIComponent(cut.shiftFolios[0] ?? cut.folio)}`}
                        className="btn-secondary inline-flex items-center gap-1.5 self-start text-xs font-semibold sm:self-center"
                      >
                        <ArrowUpFromLine className="h-3.5 w-3.5" />
                        <span>Registrar retiro de ganancias</span>
                      </Link>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div className="cc-panel-inset rounded-lg px-2.5 py-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          En Caja 1
                        </span>
                        <p className="font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatCurrency(cut.commissions.cashCents / 100)}
                        </p>
                      </div>
                      <div className="cc-panel-inset rounded-lg px-2.5 py-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          En Bancos
                        </span>
                        <p className="font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatCurrency(cut.commissions.bankCents / 100)}
                        </p>
                      </div>
                      <div className="cc-panel-inset rounded-lg px-2.5 py-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Depósitos
                        </span>
                        <p className="font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatCurrency(cut.commissions.depositsCents / 100)}
                        </p>
                      </div>
                      <div className="cc-panel-inset rounded-lg px-2.5 py-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Retiros
                        </span>
                        <p className="font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatCurrency(
                            cut.commissions.withdrawalsCents / 100,
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Efectivo */}
                {cut.cashCounts.length > 0 && (
                  <div className="cc-surface-card rounded-xl p-4">
                    <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      <IconBadge
                        icon={SystemIcons.wallet}
                        tone="mint"
                        size="xs"
                      />
                      <span>Arqueo de efectivo</span>
                    </h4>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[var(--border)] text-[11px] uppercase text-slate-400">
                          <tr>
                            <th className="py-2 pr-3">Caja</th>
                            <th className="px-3 py-2 text-right">Esperado</th>
                            <th className="px-3 py-2 text-right">Contado</th>
                            <th className="py-2 pl-3 text-right">Diferencia</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {cut.cashCounts.map((c) => (
                            <tr key={c.resourceId}>
                              <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                                {c.resourceName}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                {formatCurrency(c.theoreticalCents / 100)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                                {formatCurrency(c.countedCents / 100)}
                              </td>
                              <td
                                className={`py-2.5 pl-3 text-right font-bold tabular-nums ${
                                  c.differenceCents === 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : c.differenceCents < 0
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-sky-600 dark:text-sky-400"
                                }`}
                              >
                                {c.differenceCents > 0 ? "+" : ""}
                                {c.differenceCents < 0 ? "-" : ""}
                                {formatCurrency(
                                  Math.abs(c.differenceCents) / 100,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Bancos */}
                {cut.bankAudits.length > 0 && (
                  <div className="cc-surface-card rounded-xl p-4">
                    <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      <IconBadge
                        icon={SystemIcons.bank}
                        tone="blue"
                        size="xs"
                      />
                      <span>Conciliación bancaria</span>
                    </h4>
                    <div className="space-y-3">
                      {cut.bankAudits.map((b) => (
                        <div
                          key={b.id}
                          className="cc-panel-inset rounded-xl p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {b.resourceName}
                              </span>{" "}
                              <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                {b.resourceCode}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 tabular-nums">
                              <span className="text-slate-500 dark:text-slate-400">
                                Esperado:{" "}
                                <strong className="text-slate-900 dark:text-white">
                                  {formatCurrency(b.theoreticalCents / 100)}
                                </strong>
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                App:{" "}
                                <strong className="text-slate-900 dark:text-white">
                                  {formatCurrency(b.observedCents / 100)}
                                </strong>
                              </span>
                              <span
                                className={`font-bold ${
                                  b.differenceCents === 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : b.differenceCents < 0
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-sky-600 dark:text-sky-400"
                                }`}
                              >
                                Dif: {b.differenceCents > 0 ? "+" : ""}
                                {b.differenceCents < 0 ? "-" : ""}
                                {formatCurrency(
                                  Math.abs(b.differenceCents) / 100,
                                )}
                              </span>
                            </div>
                          </div>

                          {b.items.length > 0 && (
                            <div className="mt-2.5 border-t border-[var(--border)] pt-2">
                              <p className="mb-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                Movimientos auditados guardados (
                                {b.items.length}):
                              </p>
                              <div className="space-y-1">
                                {b.items.map((it) => (
                                  <div
                                    key={it.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--card)] px-2.5 py-1.5 text-[11px]"
                                  >
                                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                                      {it.bankMovementRef} ({it.movementDate})
                                    </span>
                                    <span className="text-slate-500 dark:text-slate-400">
                                      {it.category === "deposit"
                                        ? "Depósito"
                                        : it.category === "withdrawal"
                                          ? "Retiro"
                                          : "Otro"}{" "}
                                      &middot;{" "}
                                      <strong className="text-slate-900 dark:text-white tabular-nums">
                                        {formatCurrency(it.amountCents / 100)}
                                      </strong>{" "}
                                      &middot;{" "}
                                      <span
                                        className={`font-semibold ${
                                          it.verdict === "coincide"
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : it.verdict === "genera_incidencia"
                                              ? "text-rose-600 dark:text-rose-400"
                                              : "text-amber-600 dark:text-amber-400"
                                        }`}
                                      >
                                        {it.verdict === "coincide"
                                          ? "Coincide"
                                          : it.verdict === "falta_en_sistema"
                                            ? "No localizado en app"
                                            : it.verdict === "datos_incorrectos"
                                              ? "Datos diferentes"
                                              : it.verdict ===
                                                  "genera_incidencia"
                                                ? "Con incidencia"
                                                : it.verdict}
                                      </span>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Incidencias ligadas al corte */}
                {cut.originatedIncidences.length > 0 && (
                  <div className="cc-surface-card rounded-xl border-amber-500/35 p-4 dark:border-amber-400/30">
                    <div className="mb-2.5 flex items-center gap-2">
                      <IconBadge
                        icon={SystemIcons.warning}
                        tone="amber"
                        size="xs"
                      />
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Incidencias originadas en este corte
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      {cut.originatedIncidences.map((inc) => (
                        <div
                          key={inc.id}
                          className="cc-panel-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-slate-900 dark:text-white">
                              {inc.folio}
                            </span>
                            <span
                              className={`font-bold tabular-nums ${
                                inc.direction === "shortage"
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-sky-600 dark:text-sky-400"
                              }`}
                            >
                              {inc.direction === "shortage" ? "-" : "+"}
                              {formatCurrency(inc.originalAmountCents / 100)}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              (Pendiente:{" "}
                              {formatCurrency(inc.unresolvedAmountCents / 100)})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onInspectIncidence(inc.id)}
                            className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline dark:text-sky-400"
                          >
                            <span>
                              {inc.unresolvedAmountCents > 0
                                ? "Ir a resolver"
                                : "Ver resolución"}
                            </span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
