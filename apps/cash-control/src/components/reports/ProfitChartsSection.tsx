"use client";

import { useMemo, useState } from "react";
import { SurfaceCard } from "@/components/system";
import { BarChart3, PieChart } from "@/components/system/icons";
import type {
  ReportChartBucketItem,
  ReportChartGranularity,
  ReportsSummaryData,
} from "@/lib/api-v2/types";
import { formatCurrency } from "@/lib/formatters";

type ChartMode = "money" | "operations";

type ProfitChartsSectionProps = {
  data: ReportsSummaryData;
};

function formatCompactPesos(pesos: number): string {
  const abs = Math.abs(pesos);
  const sign = pesos < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${Math.round(abs)}`;
}

function getGranularityLabel(granularity: ReportChartGranularity): string {
  if (granularity === "hour") return "Agrupado por hora";
  if (granularity === "month") return "Agrupado por mes";
  return "Agrupado por día";
}

// Dimensiones base del viewBox SVG (escalado fluido al 100% del contenedor)
const SVG_W = 680;
const SVG_H = 250;
const PAD_L = 56;
const PAD_R = 16;
const PAD_T = 18;
const PAD_B = 34;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

export function ProfitChartsSection({ data }: ProfitChartsSectionProps) {
  const { chartSeries, chartGranularity, profit, operations } = data;
  const [mode, setMode] = useState<ChartMode>("money");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const hasMoneyData = useMemo(
    () =>
      chartSeries.some(
        (b) => b.revenueCents !== 0 || b.expensesAndLossesCents !== 0,
      ),
    [chartSeries],
  );

  const hasOpsData = useMemo(
    () => chartSeries.some((b) => b.operationsCount > 0 || b.editedCount > 0),
    [chartSeries],
  );

  const scaleInfo = useMemo(() => {
    if (mode === "money") {
      let maxVal = 0;
      let minVal = 0;
      for (const b of chartSeries) {
        maxVal = Math.max(
          maxVal,
          b.revenueCents / 100,
          b.expensesAndLossesCents / 100,
          b.netProfitCents / 100,
        );
        minVal = Math.min(minVal, b.netProfitCents / 100);
      }
      const niceMax = maxVal <= 0 ? 100 : maxVal * 1.15;
      const niceMin = minVal < 0 ? minVal * 1.15 : 0;
      const span = niceMax - niceMin || 1;
      const toY = (v: number) => PAD_T + ((niceMax - v) / span) * PLOT_H;
      const ticks = [
        { id: "max", value: niceMax, isBase: false },
        { id: "upper", value: niceMax - span * 0.33, isBase: false },
        { id: "lower", value: niceMax - span * 0.66, isBase: false },
        { id: "min", value: niceMin, isBase: true },
      ];
      return { max: niceMax, min: niceMin, zeroY: toY(0), toY, ticks };
    }

    let maxOps = 0;
    for (const b of chartSeries) {
      maxOps = Math.max(maxOps, b.operationsCount);
    }
    const niceMax = maxOps <= 0 ? 4 : Math.ceil(maxOps * 1.15);
    const toY = (v: number) => PAD_T + ((niceMax - v) / niceMax) * PLOT_H;
    const ticks = [
      { id: "max", value: niceMax, isBase: false },
      { id: "upper", value: Math.round(niceMax * 0.66), isBase: false },
      { id: "lower", value: Math.round(niceMax * 0.33), isBase: false },
      { id: "min", value: 0, isBase: true },
    ];
    return { max: niceMax, min: 0, zeroY: toY(0), toY, ticks };
  }, [chartSeries, mode]);

  const bucketCount = Math.max(1, chartSeries.length);
  const stepX = PLOT_W / bucketCount;
  const labelStride =
    bucketCount <= 12 ? 1 : bucketCount <= 20 ? 2 : Math.ceil(bucketCount / 10);

  const activeBucket: ReportChartBucketItem | null =
    hoveredIdx !== null ? (chartSeries[hoveredIdx] ?? null) : null;

  const handleSvgMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (chartSeries.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * SVG_W;
    if (svgX < PAD_L || svgX > SVG_W - PAD_R) {
      setHoveredIdx(null);
      return;
    }
    const idx = Math.floor((svgX - PAD_L) / stepX);
    if (idx >= 0 && idx < chartSeries.length) {
      setHoveredIdx(idx);
    } else {
      setHoveredIdx(null);
    }
  };

  // Puntos de línea de ganancia neta
  const netLinePoints = useMemo(() => {
    if (mode !== "money" || chartSeries.length === 0) return "";
    return chartSeries
      .map((b, idx) => {
        const cx = PAD_L + idx * stepX + stepX / 2;
        const cy = scaleInfo.toY(b.netProfitCents / 100);
        return `${cx.toFixed(1)},${cy.toFixed(1)}`;
      })
      .join(" ");
  }, [chartSeries, mode, stepX, scaleInfo]);

  // Datos del Donut (Depósitos vs Retiros)
  const totalOps = operations.totalCount;
  const depositsPct =
    totalOps > 0 ? Math.round((operations.depositsCount / totalOps) * 100) : 0;
  const withdrawalsPct = totalOps > 0 ? 100 - depositsPct : 0;
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const depositsDash =
    totalOps > 0
      ? (operations.depositsCount / totalOps) * donutCircumference
      : 0;
  const withdrawalsDash =
    totalOps > 0
      ? (operations.withdrawalsCount / totalOps) * donutCircumference
      : 0;

  // Balance proporcional Ingresos vs Gastos/Pérdidas
  const totalRevenueCents =
    profit.commissionsRevenueCents + profit.confirmedSurplusCents;
  const totalExpensesCents =
    profit.operationalExpensesCents + profit.confirmedLossesCents;
  const flowTotal = totalRevenueCents + totalExpensesCents;
  const revenueSharePct =
    flowTotal > 0 ? Math.round((totalRevenueCents / flowTotal) * 100) : 0;
  const marginPct =
    totalRevenueCents > 0
      ? Math.round((profit.netProfitCents / totalRevenueCents) * 100)
      : 0;

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      {/* GRÁFICA PRINCIPAL: EVOLUCIÓN EN EL PERIODO */}
      <SurfaceCard
        title={
          mode === "money"
            ? "Evolución de ingresos, gastos y ganancia neta"
            : "Actividad de operaciones en el periodo"
        }
        subtitle={`${getGranularityLabel(chartGranularity)} · Pasa el cursor sobre una barra para ver el detalle`}
        icon={BarChart3}
        iconTone="blue"
        className="xl:col-span-2"
        action={
          <div className="cc-panel-inset inline-flex rounded-xl p-1">
            <button
              type="button"
              onClick={() => setMode("money")}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                mode === "money"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              Ganancias ($)
            </button>
            <button
              type="button"
              onClick={() => setMode("operations")}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                mode === "operations"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              Operaciones (#)
            </button>
          </div>
        }
      >
        {/* Franja interactiva de lectura del punto activo o leyenda */}
        <div className="cc-panel-inset flex min-h-9 flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
          {activeBucket ? (
            <>
              <span className="font-bold text-slate-900 dark:text-white">
                {activeBucket.fullLabel}
              </span>
              {mode === "money" ? (
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Ingresos: +{formatCurrency(activeBucket.revenueCents / 100)}
                  </span>
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    Gastos/Pérd.: -
                    {formatCurrency(activeBucket.expensesAndLossesCents / 100)}
                  </span>
                  <span
                    className={`font-extrabold ${
                      activeBucket.netProfitCents >= 0
                        ? "text-sky-600 dark:text-sky-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    Neto: {activeBucket.netProfitCents < 0 ? "-" : ""}
                    {formatCurrency(
                      Math.abs(activeBucket.netProfitCents) / 100,
                    )}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="font-bold text-slate-900 dark:text-white">
                    Total: {activeBucket.operationsCount}
                  </span>
                  <span className="font-semibold text-sky-600 dark:text-sky-400">
                    Depósitos: {activeBucket.depositsCount}
                  </span>
                  <span className="font-semibold text-teal-600 dark:text-teal-400">
                    Retiros: {activeBucket.withdrawalsCount}
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    Editadas: {activeBucket.editedCount}
                  </span>
                </div>
              )}
            </>
          ) : mode === "money" ? (
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                Ingresos (comisiones + sobrantes)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-rose-400" />
                Gastos y pérdidas confirmadas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded bg-sky-500" />
                Ganancia neta
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-500" />
                Depósitos
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-teal-500" />
                Retiros
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Con ediciones
              </span>
            </div>
          )}
        </div>

        {/* Lienzo SVG responsivo */}
        {chartSeries.length === 0 ||
        (mode === "money" ? !hasMoneyData : !hasOpsData) ? (
          <div className="mt-4 flex h-[220px] items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel-inset-bg)] text-xs text-slate-500 dark:text-slate-400">
            Sin datos registrados para graficar en este periodo.
          </div>
        ) : (
          <div className="mt-3 w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="h-auto w-full min-w-[460px] select-none cursor-crosshair"
              role="img"
              aria-label={
                mode === "money"
                  ? "Gráfica de ingresos, gastos y ganancia neta"
                  : "Gráfica de depósitos y retiros"
              }
              onMouseMove={handleSvgMouseMove}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Líneas guía horizontales y etiquetas del eje Y */}
              {scaleInfo.ticks.map((tick) => {
                const y = scaleInfo.toY(tick.value);
                return (
                  <g key={tick.id}>
                    <line
                      x1={PAD_L}
                      x2={SVG_W - PAD_R}
                      y1={y}
                      y2={y}
                      stroke="var(--border)"
                      strokeDasharray={tick.isBase ? undefined : "3 3"}
                    />
                    <text
                      x={PAD_L - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-semibold"
                    >
                      {mode === "money"
                        ? formatCompactPesos(tick.value)
                        : String(Math.round(tick.value))}
                    </text>
                  </g>
                );
              })}

              {/* Línea base cero */}
              <line
                x1={PAD_L}
                x2={SVG_W - PAD_R}
                y1={scaleInfo.zeroY}
                y2={scaleInfo.zeroY}
                stroke="var(--surface-border-strong)"
                strokeWidth="1"
              />

              {/* Barras y zonas interactivas */}
              {chartSeries.map((b, idx) => {
                const slotX = PAD_L + idx * stepX;
                const cx = slotX + stepX / 2;
                const isHovered = hoveredIdx === idx;
                const showTickLabel =
                  idx % labelStride === 0 || idx === chartSeries.length - 1;

                if (mode === "money") {
                  const barW = Math.min(16, Math.max(4, stepX * 0.28));
                  const gap = Math.min(3, barW * 0.25);
                  const revVal = b.revenueCents / 100;
                  const expVal = b.expensesAndLossesCents / 100;
                  const revY = scaleInfo.toY(revVal);
                  const revH = Math.max(0, scaleInfo.zeroY - revY);
                  const expY = scaleInfo.toY(expVal);
                  const expH = Math.max(0, scaleInfo.zeroY - expY);

                  return (
                    <g key={b.key}>
                      <rect
                        x={slotX}
                        y={PAD_T}
                        width={stepX}
                        height={PLOT_H}
                        fill={isHovered ? "var(--accent-soft)" : "transparent"}
                        rx={4}
                      />
                      {revH > 0 && (
                        <rect
                          x={cx - barW - gap / 2}
                          y={revY}
                          width={barW}
                          height={revH}
                          rx={3}
                          fill={isHovered ? "#34D399" : "#10B981"}
                        />
                      )}
                      {expH > 0 && (
                        <rect
                          x={cx + gap / 2}
                          y={expY}
                          width={barW}
                          height={expH}
                          rx={3}
                          fill={isHovered ? "#F43F5E" : "#FB7185"}
                        />
                      )}
                      {showTickLabel && (
                        <text
                          x={cx}
                          y={SVG_H - 10}
                          textAnchor="middle"
                          className={`text-[10px] font-semibold ${
                            isHovered
                              ? "fill-sky-500"
                              : "fill-slate-400 dark:fill-slate-400"
                          }`}
                        >
                          {b.label}
                        </text>
                      )}
                    </g>
                  );
                }

                // Modo operaciones (barras apiladas Depósitos + Retiros)
                const barW = Math.min(26, Math.max(6, stepX * 0.52));
                const depTopY = scaleInfo.toY(b.depositsCount);
                const depH = Math.max(0, scaleInfo.zeroY - depTopY);
                const totalTopY = scaleInfo.toY(b.operationsCount);
                const wdH = Math.max(0, depTopY - totalTopY);

                return (
                  <g key={b.key}>
                    <rect
                      x={slotX}
                      y={PAD_T}
                      width={stepX}
                      height={PLOT_H}
                      fill={isHovered ? "var(--accent-soft)" : "transparent"}
                      rx={4}
                    />
                    {depH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={depTopY}
                        width={barW}
                        height={depH}
                        rx={wdH > 0 ? 0 : 3}
                        fill={isHovered ? "#60A5FA" : "#3B82F6"}
                      />
                    )}
                    {wdH > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={totalTopY}
                        width={barW}
                        height={wdH}
                        rx={3}
                        fill={isHovered ? "#2DD4BF" : "#14B8A6"}
                      />
                    )}
                    {b.editedCount > 0 && (
                      <circle
                        cx={cx}
                        cy={Math.max(PAD_T + 5, totalTopY - 6)}
                        r={3.5}
                        fill="#F59E0B"
                        stroke="var(--card)"
                        strokeWidth="1.5"
                      />
                    )}
                    {showTickLabel && (
                      <text
                        x={cx}
                        y={SVG_H - 10}
                        textAnchor="middle"
                        className={`text-[10px] font-semibold ${
                          isHovered ? "fill-sky-500" : "fill-slate-400"
                        }`}
                      >
                        {b.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Línea continua de Ganancia Neta */}
              {mode === "money" && netLinePoints && (
                <g className="pointer-events-none">
                  <polyline
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={netLinePoints}
                  />
                  {chartSeries.map((b, idx) => {
                    const hasActivity =
                      b.revenueCents !== 0 || b.expensesAndLossesCents !== 0;
                    const isHovered = hoveredIdx === idx;
                    if (!hasActivity && !isHovered) return null;
                    const cx = PAD_L + idx * stepX + stepX / 2;
                    const cy = scaleInfo.toY(b.netProfitCents / 100);
                    return (
                      <circle
                        key={`dot-${b.key}`}
                        cx={cx}
                        cy={cy}
                        r={isHovered ? 4.5 : 3}
                        fill={b.netProfitCents < 0 ? "#F43F5E" : "#38BDF8"}
                        stroke="var(--card)"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                </g>
              )}
            </svg>
          </div>
        )}
      </SurfaceCard>

      {/* GRÁFICA LATERAL: DISTRIBUCIÓN DE OPERACIONES Y MARGEN */}
      <SurfaceCard
        title="Distribución del periodo"
        subtitle="Proporción de operaciones y margen neto"
        icon={PieChart}
        iconTone="violet"
        bodyClassName="flex h-full flex-col justify-between gap-4"
      >
        <div>
          {/* Donut SVG Depósitos vs Retiros */}
          <div className="flex items-center justify-center gap-5 py-2">
            <div className="relative h-28 w-28 shrink-0">
              <svg
                viewBox="0 0 120 120"
                className="h-full w-full -rotate-90"
                role="img"
                aria-label="Distribución de depósitos y retiros"
              >
                <circle
                  cx="60"
                  cy="60"
                  r={donutRadius}
                  fill="none"
                  stroke="var(--secondary)"
                  strokeWidth="14"
                />
                {totalOps > 0 && (
                  <>
                    <circle
                      cx="60"
                      cy="60"
                      r={donutRadius}
                      fill="none"
                      stroke="#3B82F6"
                      strokeWidth="14"
                      strokeDasharray={`${depositsDash} ${donutCircumference}`}
                      strokeDashoffset={0}
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={donutRadius}
                      fill="none"
                      stroke="#14B8A6"
                      strokeWidth="14"
                      strokeDasharray={`${withdrawalsDash} ${donutCircumference}`}
                      strokeDashoffset={-depositsDash}
                    />
                  </>
                )}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {totalOps}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Ops
                </span>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-500" />
                  <span>Depósitos</span>
                </div>
                <p className="pl-4 text-slate-500 dark:text-slate-400 tabular-nums">
                  <strong className="text-slate-900 dark:text-white">
                    {operations.depositsCount}
                  </strong>{" "}
                  ({depositsPct}%)
                </p>
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                  <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
                  <span>Retiros</span>
                </div>
                <p className="pl-4 text-slate-500 dark:text-slate-400 tabular-nums">
                  <strong className="text-slate-900 dark:text-white">
                    {operations.withdrawalsCount}
                  </strong>{" "}
                  ({withdrawalsPct}%)
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Barra comparativa Ingresos vs Gastos/Pérdidas + Margen */}
        <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200">
              Relación Ingresos / Egresos
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                profit.netProfitCents >= 0
                  ? "cc-status-ok cc-status-ok-text"
                  : "cc-status-crit cc-status-crit-text"
              }`}
            >
              Margen {marginPct}%
            </span>
          </div>

          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
            {flowTotal > 0 ? (
              <>
                <div
                  className="bg-emerald-500 transition-all"
                  style={{ width: `${revenueSharePct}%` }}
                  title={`Ingresos: ${formatCurrency(totalRevenueCents / 100)}`}
                />
                <div
                  className="bg-rose-400 transition-all"
                  style={{ width: `${100 - revenueSharePct}%` }}
                  title={`Gastos y pérdidas: ${formatCurrency(totalExpensesCents / 100)}`}
                />
              </>
            ) : null}
          </div>

          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              +{formatCurrency(totalRevenueCents / 100)}
            </span>
            <span className="font-semibold text-rose-600 dark:text-rose-400">
              -{formatCurrency(totalExpensesCents / 100)}
            </span>
          </div>
        </div>
      </SurfaceCard>
    </div>
  );
}
