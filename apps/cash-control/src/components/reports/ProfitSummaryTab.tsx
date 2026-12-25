"use client";

import {
  GlowCard,
  IconBadge,
  KpiStatCard,
  SurfaceCard,
  SystemIcons,
} from "@/components/system";
import {
  ArrowRight,
  Calculator,
  FileEdit,
  Repeat,
  TrendingDown,
} from "@/components/system/icons";
import type { ReportsSummaryData } from "@/lib/api-v2/types";
import { formatCurrency } from "@/lib/formatters";
import { ProfitChartsSection } from "./ProfitChartsSection";

type ProfitSummaryTabProps = {
  data: ReportsSummaryData;
  onGoToIncidences: () => void;
};

function centsToPesos(cents: number): number {
  return cents / 100;
}

export function ProfitSummaryTab({
  data,
  onGoToIncidences,
}: ProfitSummaryTabProps) {
  const { overview, profit, operations, dailyBreakdown } = data;
  const totalRevenueCents =
    profit.commissionsRevenueCents + profit.confirmedSurplusCents;
  const totalExpensesAndLossesCents =
    profit.operationalExpensesCents + profit.confirmedLossesCents;
  const isNetPositive = profit.netProfitCents >= 0;
  const isAccumulatedPositive = overview.totalAccumulatedProfitCents >= 0;
  const inOpCash1Cents =
    overview.inOperationCash1Cents ?? overview.inOperationCashCents;
  const inOpCash2Cents = overview.inOperationCash2Cents ?? 0;
  const ownerDrawingsCents = overview.ownerDrawingsCents ?? 0;

  return (
    <div className="space-y-6">
      {/* PANORAMA GLOBAL: TOTAL DE GANANCIAS Y DINERO EN OPERACIÓN (CAJA 1 + CAJA 2 + BANCOS) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Panorama general del negocio (acumulado al día de hoy)
          </h3>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* 1. Monto total de ganancias acumuladas */}
          <KpiStatCard
            label="Total de ganancias acumuladas"
            value={`${overview.totalAccumulatedProfitCents < 0 ? "-" : ""}${formatCurrency(
              Math.abs(centsToPesos(overview.totalAccumulatedProfitCents)),
            )}`}
            meta={
              ownerDrawingsCents > 0 ? (
                <span className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
                  Retirado por dueño:{" "}
                  <strong className="font-bold text-slate-700 dark:text-slate-200">
                    {formatCurrency(centsToPesos(ownerDrawingsCents))}
                  </strong>{" "}
                  &middot; En operación:{" "}
                  <strong className="font-bold text-slate-700 dark:text-slate-200">
                    {formatCurrency(
                      centsToPesos(
                        overview.unwithdrawnSystemProfitCents ??
                          overview.systemCumulativeProfitCents -
                            ownerDrawingsCents,
                      ),
                    )}
                  </strong>
                </span>
              ) : (
                <span className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
                  Comisiones netas históricas &minus; gastos y pérdidas
                </span>
              )
            }
            icon={SystemIcons.profit}
            tone={isAccumulatedPositive ? "mint" : "rose"}
          />

          {/* 2. Dinero en operación (Caja 1 + Caja 2 + Bancos) */}
          <KpiStatCard
            label="Dinero en operación"
            value={formatCurrency(centsToPesos(overview.inOperationTotalCents))}
            meta={
              <span className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
                Caja 1:{" "}
                <strong className="font-bold text-slate-700 dark:text-slate-200">
                  {formatCurrency(centsToPesos(inOpCash1Cents))}
                </strong>{" "}
                &middot; Caja 2:{" "}
                <strong className="font-bold text-slate-700 dark:text-slate-200">
                  {formatCurrency(centsToPesos(inOpCash2Cents))}
                </strong>{" "}
                &middot; Bancos:{" "}
                <strong className="font-bold text-slate-700 dark:text-slate-200">
                  {formatCurrency(centsToPesos(overview.inOperationBanksCents))}
                </strong>
              </span>
            }
            icon={SystemIcons.bank}
            tone="blue"
          />
        </div>
      </section>

      {/* SEPARADOR DEL PERIODO FILTRADO */}
      <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Resultados del periodo seleccionado ({data.range.label})
        </h3>
      </div>

      {/* KPIs PRINCIPALES DE GANANCIAS Y PENDIENTES */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Ganancia neta real */}
        <KpiStatCard
          label="Ganancia neta del periodo"
          value={`${profit.netProfitCents < 0 ? "-" : ""}${formatCurrency(
            Math.abs(centsToPesos(profit.netProfitCents)),
          )}`}
          meta={
            <span className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
              Ingresos ({formatCurrency(centsToPesos(totalRevenueCents))})
              &minus; Egresos (
              {formatCurrency(centsToPesos(totalExpensesAndLossesCents))})
            </span>
          }
          icon={isNetPositive ? SystemIcons.profit : TrendingDown}
          tone={isNetPositive ? "mint" : "rose"}
        />

        {/* Comisiones e ingresos */}
        <KpiStatCard
          label="Comisiones ganadas"
          value={formatCurrency(centsToPesos(profit.commissionsRevenueCents))}
          meta={
            profit.confirmedSurplusCents > 0
              ? `+ ${formatCurrency(centsToPesos(profit.confirmedSurplusCents))} en sobrantes`
              : "Ingresos netos por comisiones"
          }
          metaTone="blue"
          icon={SystemIcons.wallet}
          tone="blue"
        />

        {/* Gastos operativos y pérdidas confirmadas */}
        <KpiStatCard
          label="Gastos y pérdidas"
          value={formatCurrency(centsToPesos(totalExpensesAndLossesCents))}
          meta={
            <span className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
              Gastos:{" "}
              {formatCurrency(centsToPesos(profit.operationalExpensesCents))}{" "}
              &middot; Pérdidas:{" "}
              {formatCurrency(centsToPesos(profit.confirmedLossesCents))}
            </span>
          }
          icon={TrendingDown}
          tone="rose"
        />

        {/* Descuadres pendientes (separados de la ganancia hasta dictamen) */}
        <GlowCard
          tone={profit.pendingIncidencesCount > 0 ? "amber" : "mint"}
          radius="2xl"
          contentClassName="p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-500 dark:text-slate-400">
                Pendientes por aclarar
              </p>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {profit.pendingIncidencesCount}{" "}
                <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                  {profit.pendingIncidencesCount === 1
                    ? "incidencia"
                    : "incidencias"}
                </span>
              </p>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  Falt.:{" "}
                  {formatCurrency(centsToPesos(profit.pendingShortagesCents))}{" "}
                  &middot; Sobr.:{" "}
                  {formatCurrency(centsToPesos(profit.pendingSurplusesCents))}
                </span>
                {profit.pendingIncidencesCount > 0 && (
                  <button
                    type="button"
                    onClick={onGoToIncidences}
                    className="inline-flex items-center gap-1 font-bold text-amber-600 hover:underline dark:text-amber-400"
                  >
                    Resolver
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            <IconBadge
              icon={
                profit.pendingIncidencesCount > 0
                  ? SystemIcons.warning
                  : SystemIcons.ok
              }
              tone={profit.pendingIncidencesCount > 0 ? "amber" : "mint"}
              size="lg"
            />
          </div>
        </GlowCard>
      </div>

      {/* GRÁFICAS INTERACTIVAS DEL PERIODO */}
      <ProfitChartsSection data={data} />

      {/* RESUMEN DE ACTIVIDAD OPERATIVA DEL PERIODO */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="cc-surface-card flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Operaciones del periodo
            </p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {operations.totalCount}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {operations.depositsCount} depósitos &middot;{" "}
              {operations.withdrawalsCount} retiros
            </p>
          </div>
          <IconBadge icon={Repeat} tone="blue" size="sm" />
        </div>

        <div className="cc-surface-card flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Volumen movido
            </p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(centsToPesos(operations.totalVolumeCents))}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Total operado en ventanilla
            </p>
          </div>
          <IconBadge icon={SystemIcons.wallet} tone="mint" size="sm" />
        </div>

        <div className="cc-surface-card flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Operaciones editadas
            </p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {operations.editedCount}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Correcciones formales registradas
            </p>
          </div>
          <IconBadge icon={FileEdit} tone="amber" size="sm" />
        </div>

        <div className="cc-surface-card flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Cortes realizados
            </p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {operations.cutsCount}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Cierres registrados en el rango
            </p>
          </div>
          <IconBadge icon={Calculator} tone="violet" size="sm" />
        </div>
      </div>

      {/* DESGLOSE DÍA POR DÍA */}
      <SurfaceCard
        title="Desglose diario del periodo"
        subtitle="Aportaciones de capital y retiros del dueño no alteran la ganancia operativa; los faltantes solo restan al confirmarse como pérdida."
        icon={SystemIcons.history}
        iconTone="blue"
        noPadding
      >
        {dailyBreakdown.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            Sin actividad financiera registrada en el periodo seleccionado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-900/50 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Fecha</th>
                  <th className="px-4 py-3 text-right">Operaciones</th>
                  <th className="px-4 py-3 text-right">Editadas</th>
                  <th className="px-4 py-3 text-right">Comisiones</th>
                  <th className="px-4 py-3 text-right">Gastos / Pérdidas</th>
                  <th className="px-5 py-3 text-right">Ganancia neta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {dailyBreakdown.map((day) => {
                  const isPos = day.netProfitCents >= 0;
                  return (
                    <tr
                      key={day.date}
                      className="transition hover:bg-slate-50/70 dark:hover:bg-slate-700/30"
                    >
                      <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-900 dark:text-white">
                        {day.date}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {day.operationsCount}
                        </span>{" "}
                        <span className="text-xs text-slate-400">
                          ({day.depositsCount}D / {day.withdrawalsCount}R)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {day.editedCount > 0 ? (
                          <span className="cc-status-warn cc-status-warn-text rounded-md px-2 py-0.5 text-xs font-bold">
                            {day.editedCount}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +
                        {formatCurrency(
                          centsToPesos(
                            day.commissionsCents + day.confirmedSurplusCents,
                          ),
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                        {day.expensesAndLossesCents > 0
                          ? `-${formatCurrency(centsToPesos(day.expensesAndLossesCents))}`
                          : "$0.00"}
                      </td>
                      <td
                        className={`whitespace-nowrap px-5 py-3 text-right font-extrabold tabular-nums ${
                          isPos
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {day.netProfitCents < 0 ? "-" : ""}
                        {formatCurrency(
                          Math.abs(centsToPesos(day.netProfitCents)),
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
