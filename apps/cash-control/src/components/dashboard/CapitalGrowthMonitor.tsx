"use client";

import Link from "next/link";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Loader2,
  TrendingDown,
  TrendingUp,
} from "@/components/system/icons";
import type {
  CapitalMonitorData,
  CapitalMonitorPoint,
  CapitalMonitorPointStatus,
} from "@/lib/api-v2/types";
import { centsToPesos } from "@/lib/commission";
import { formatCurrency } from "@/lib/formatters";

interface CapitalGrowthMonitorProps {
  data: CapitalMonitorData | null;
  isLoading: boolean;
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("es-MX", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatSignedCents(cents: number): string {
  if (cents === 0) return formatCurrency(0);
  const abs = formatCurrency(Math.abs(centsToPesos(cents)));
  return cents > 0 ? `+${abs}` : `-${abs}`;
}

function getPointVisualTone(status: CapitalMonitorPointStatus): {
  fill: string;
  halo: string;
  badgeDot: string;
  textClass: string;
} {
  switch (status) {
    case "drop":
      return {
        fill: "#ef4444",
        halo: "#f43f5e",
        badgeDot: "bg-rose-500",
        textClass: "text-rose-600 dark:text-rose-400",
      };
    case "expense":
    case "flat_warning":
      return {
        fill: "#f59e0b",
        halo: "#f59e0b",
        badgeDot: "bg-amber-500",
        textClass: "text-amber-600 dark:text-amber-400",
      };
    case "capital_flow":
      return {
        fill: "#0ea5e9",
        halo: "#38bdf8",
        badgeDot: "bg-sky-500",
        textClass: "text-sky-600 dark:text-sky-400",
      };
    case "opening":
      return {
        fill: "#64748b",
        halo: "#94a3b8",
        badgeDot: "bg-slate-400",
        textClass: "text-slate-500 dark:text-slate-400",
      };
    case "neutral":
      return {
        fill: "#64748b",
        halo: "#94a3b8",
        badgeDot: "bg-slate-400",
        textClass: "text-slate-500 dark:text-slate-400",
      };
    case "growth":
      return {
        fill: "#10b981",
        halo: "#10b981",
        badgeDot: "bg-emerald-500",
        textClass: "text-emerald-600 dark:text-emerald-400",
      };
  }
}

export function CapitalGrowthMonitor({
  data,
  isLoading,
}: CapitalGrowthMonitorProps) {
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [chartWidth, setChartWidth] = useState<number>(680);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Medir el ancho real del contenedor para que el SVG ocupe el 100% sin letterboxing
  // y la posición del cursor coincida al píxel exacto con cada punto.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const updateWidth = () => {
      const next = Math.max(300, Math.round(el.clientWidth));
      setChartWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const chartModel = useMemo(() => {
    if (!data || data.points.length === 0) return null;

    const width = chartWidth;
    const height = 184;
    const padLeft = 18;
    const padRight = 18;
    const padTop = 20;
    const padBottom = 26;
    const plotW = Math.max(width - padLeft - padRight, 40);
    const plotH = height - padTop - padBottom;

    // Graficamos el Resultado operativo acumulado del turno (parte de $0.00 en la apertura)
    // para que fondeos/Caja 2 o retiros del dueño no aplasten la escala de comisiones.
    const values = data.points.map((p) => p.operationalBalanceAfterCents);
    values.push(0);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const spread = rawMax - rawMin;
    const margin = spread > 0 ? Math.max(Math.round(spread * 0.18), 500) : 5000;
    const minVal = rawMin - margin;
    const maxVal = rawMax + margin;
    const range = Math.max(maxVal - minVal, 1);

    const count = data.points.length;
    const getX = (index: number) =>
      count <= 1
        ? padLeft + plotW / 2
        : padLeft + (index / (count - 1)) * plotW;
    const getY = (cents: number) =>
      padTop + (1 - (cents - minVal) / range) * plotH;

    const coords = data.points.map((point, idx) => ({
      point,
      index: idx,
      x: getX(idx),
      y: getY(point.operationalBalanceAfterCents),
    }));

    const zeroBaselineY = getY(0);

    const linePath = coords
      .map(
        (c, idx) =>
          `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`,
      )
      .join(" ");

    const areaPath =
      coords.length >= 2
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroBaselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${zeroBaselineY.toFixed(1)} Z`
        : "";

    const segments = coords.slice(1).map((curr, idx) => {
      const prev = coords[idx];
      const stroke =
        curr.point.status === "drop" ||
        curr.point.operationalBalanceAfterCents < 0
          ? "#f43f5e"
          : curr.point.status === "expense"
            ? "#f59e0b"
            : "#10b981";
      return {
        key: `${prev.point.id}-${curr.point.id}`,
        x1: prev.x,
        y1: prev.y,
        x2: curr.x,
        y2: curr.y,
        stroke,
      };
    });

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotH,
      zeroBaselineY,
      coords,
      linePath,
      areaPath,
      segments,
    };
  }, [data, chartWidth]);

  const activeCoord = useMemo(() => {
    if (!chartModel || chartModel.coords.length === 0) return null;
    if (selectedPointId) {
      const found = chartModel.coords.find(
        (c) => c.point.id === selectedPointId,
      );
      if (found) return found;
    }
    if (data && data.alertEvents.length > 0) {
      const lastAlertId = data.alertEvents[data.alertEvents.length - 1].id;
      const foundAlert = chartModel.coords.find(
        (c) => c.point.id === lastAlertId,
      );
      if (foundAlert) return foundAlert;
    }
    return chartModel.coords[chartModel.coords.length - 1];
  }, [chartModel, data, selectedPointId]);

  const activePoint: CapitalMonitorPoint | null = activeCoord?.point ?? null;

  const selectNearestPointFromPointer = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      if (!chartModel || chartModel.coords.length === 0) return;
      const svg = svgRef.current;
      if (!svg) return;

      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;

      // Conversión exacta 1:1 al sistema de coordenadas del viewBox
      const pointerX =
        ((event.clientX - rect.left) / rect.width) * chartModel.width;
      const pointerY =
        ((event.clientY - rect.top) / rect.height) * chartModel.height;

      let best = chartModel.coords[0];
      let bestScore = Number.POSITIVE_INFINITY;

      for (const coord of chartModel.coords) {
        const dx = Math.abs(coord.x - pointerX);
        const dy = Math.abs(coord.y - pointerY);
        // Priorizar la posición horizontal exacta del cursor, usando distancia vertical para empatar
        const score = dx + dy * 0.08;
        if (score < bestScore) {
          bestScore = score;
          best = coord;
        }
      }

      setSelectedPointId((prev) =>
        prev === best.point.id ? prev : best.point.id,
      );
    },
    [chartModel],
  );

  if (isLoading && !data) {
    return (
      <div className="mt-5 border-t border-slate-200/70 pt-4 dark:border-slate-800/80">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
          Cargando control de capital del turno...
        </div>
      </div>
    );
  }

  if (!data || !data.shift || data.shift.status !== "open") {
    return null;
  }

  const isLossNet = data.operationalNetCents < 0;
  const hasRealLossEvents = data.alertEvents.some((e) => e.status === "drop");
  const hasAlertEvents = data.alertEvents.length > 0;
  const hasCapitalAdjustments = data.capitalAdjustmentsCents !== 0;

  const visibleAlerts = showAllAlerts
    ? [...data.alertEvents].reverse()
    : [...data.alertEvents].slice(-4).reverse();

  return (
    <div className="mt-5 space-y-4 border-t border-slate-200/70 pt-4 dark:border-slate-800/80">
      {/* Encabezado del bloque de control de capital */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Control operativo del turno · {data.shift.folio}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              isLossNet || hasRealLossEvents
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                : hasAlertEvents
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
            }`}
          >
            {isLossNet ? (
              <>
                <TrendingDown className="h-3 w-3" />
                Pérdida operativa en el turno
              </>
            ) : hasRealLossEvents ? (
              <>
                <AlertTriangle className="h-3 w-3" />
                Faltante / pérdida detectada
              </>
            ) : hasAlertEvents ? (
              <>
                <AlertTriangle className="h-3 w-3" />
                {data.alertEvents.length}{" "}
                {data.alertEvents.length === 1
                  ? "gasto o mov. sin comisión"
                  : "gastos o movs. sin comisión"}
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3 w-3" />
                Sin pérdidas · Capital creciente
              </>
            )}
          </span>
        </div>

        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <Clock3 className="h-3 w-3" />
          Turno abierto en vivo
        </span>
      </div>

      {/* Comparativa numérica de 3 columnas */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="cc-panel-inset rounded-xl px-3.5 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {hasCapitalAdjustments
              ? "Capital esperado (piso ajustado)"
              : "Saldo inicial del turno"}
          </p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(centsToPesos(data.adjustedBaseCents))}
          </p>
          {hasCapitalAdjustments && (
            <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              Inicio {formatCurrency(centsToPesos(data.openingTotalCents))}{" "}
              {formatSignedCents(data.capitalAdjustmentsCents)} capital
            </p>
          )}
        </div>

        <div className="cc-panel-inset rounded-xl px-3.5 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Saldo actual en operación
          </p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(centsToPesos(data.currentTotalCents))}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Caja 1 + Caja 2 + Bancos (sin apartados)
          </p>
        </div>

        <div
          className={`rounded-xl border px-3.5 py-2.5 ${
            isLossNet
              ? "border-rose-300 bg-rose-50/70 dark:border-rose-500/40 dark:bg-rose-500/10"
              : "border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/10"
          }`}
        >
          <p
            className={`text-[11px] font-semibold uppercase tracking-wide ${
              isLossNet
                ? "text-rose-700 dark:text-rose-300"
                : "text-emerald-700 dark:text-emerald-300"
            }`}
          >
            Resultado real del turno
          </p>
          <div className="mt-0.5 flex items-center gap-1.5">
            {isLossNet ? (
              <TrendingDown className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            ) : (
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            )}
            <p
              className={`text-lg font-bold tabular-nums ${
                isLossNet
                  ? "text-rose-700 dark:text-rose-300"
                  : "text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {formatSignedCents(data.operationalNetCents)}
            </p>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {isLossNet
              ? "Debajo del capital esperado"
              : "Comisiones menos gastos y pérdidas"}
          </p>
        </div>
      </div>

      {/* Desglose compacto de variaciones */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        <span>
          Comisiones:{" "}
          <strong className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatSignedCents(data.breakdown.commissionsCents)}
          </strong>
        </span>
        {data.breakdown.expensesCents > 0 && (
          <span>
            Gastos operativos:{" "}
            <strong className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
              -{formatCurrency(centsToPesos(data.breakdown.expensesCents))}
            </strong>
          </span>
        )}
        {data.breakdown.lossesCents > 0 && (
          <span>
            Faltantes / Pérdidas:{" "}
            <strong className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">
              -{formatCurrency(centsToPesos(data.breakdown.lossesCents))}
            </strong>
          </span>
        )}
        {data.breakdown.inflowsCents > 0 && (
          <span>
            Fondeos / Aportaciones:{" "}
            <strong className="font-semibold tabular-nums text-sky-700 dark:text-sky-300">
              {formatSignedCents(data.breakdown.inflowsCents)}
            </strong>
          </span>
        )}
        {data.breakdown.ownerDrawingsCents > 0 && (
          <span>
            Retiros del dueño:{" "}
            <strong className="font-semibold tabular-nums text-sky-700 dark:text-sky-300">
              -{formatCurrency(centsToPesos(data.breakdown.ownerDrawingsCents))}
            </strong>
          </span>
        )}
      </div>

      {/* Gráfica interactiva de Resultado Operativo Acumulado (hover 1:1 exacto) */}
      {chartModel && data.points.length > 0 && (
        <div className="cc-panel-inset rounded-xl p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3 text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded bg-emerald-500" />
                Ganancia acumulada
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t border-dashed border-slate-400" />
                Equilibrio ($0.00)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-500/25" />
                Gasto / Sin comisión
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-rose-500/30" />
                Pérdida / Faltante
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-500" />
                Fondeo / Retiro dueño
              </span>
            </div>

            <span className="tabular-nums text-slate-400 dark:text-slate-500">
              {Math.max(0, data.points.length - 1)}{" "}
              {data.points.length - 1 === 1 ? "movimiento" : "movimientos"}
            </span>
          </div>

          <div ref={containerRef} className="relative w-full overflow-hidden">
            <svg
              ref={svgRef}
              width={chartModel.width}
              height={chartModel.height}
              viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
              className="block h-[184px] w-full cursor-crosshair select-none touch-none"
              role="img"
              aria-label="Gráfica de resultado operativo acumulado del turno"
              onPointerMove={selectNearestPointFromPointer}
              onPointerDown={selectNearestPointFromPointer}
            >
              <defs>
                <linearGradient
                  id="cc-capital-growth-fill"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor={isLossNet ? "#f43f5e" : "#10b981"}
                    stopOpacity="0.22"
                  />
                  <stop
                    offset="100%"
                    stopColor={isLossNet ? "#f43f5e" : "#10b981"}
                    stopOpacity="0.02"
                  />
                </linearGradient>
              </defs>

              {/* Área suave respecto a la línea de equilibrio $0.00 */}
              {chartModel.areaPath && (
                <path
                  d={chartModel.areaPath}
                  fill="url(#cc-capital-growth-fill)"
                />
              )}

              {/* Línea punteada de equilibrio ($0.00) */}
              <line
                x1={chartModel.padLeft}
                y1={chartModel.zeroBaselineY}
                x2={chartModel.width - chartModel.padRight}
                y2={chartModel.zeroBaselineY}
                stroke="currentColor"
                className="text-slate-400/70 dark:text-slate-500/70"
                strokeWidth="1.25"
                strokeDasharray="4 4"
              />

              {/* Guía vertical exacta (crosshair) sobre el punto señalado por el cursor */}
              {activeCoord && (
                <line
                  x1={activeCoord.x}
                  y1={chartModel.padTop - 4}
                  x2={activeCoord.x}
                  y2={chartModel.height - chartModel.padBottom + 4}
                  stroke="currentColor"
                  className="text-slate-400/60 dark:text-slate-500/60"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              )}

              {/* Segmentos de la línea */}
              {chartModel.segments.map((seg) => (
                <line
                  key={seg.key}
                  x1={seg.x1}
                  y1={seg.y1}
                  x2={seg.x2}
                  y2={seg.y2}
                  stroke={seg.stroke}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              ))}

              {/* Puntos visuales sobre la curva */}
              {chartModel.coords.map(({ point, x, y }, idx) => {
                const isSelected = activePoint?.id === point.id;
                const isAlert =
                  point.status === "drop" ||
                  point.status === "expense" ||
                  point.status === "flat_warning";
                const isCapital = point.status === "capital_flow";
                const isFirstOrLast =
                  idx === 0 || idx === chartModel.coords.length - 1;
                const showAllDots = chartModel.coords.length <= 45;

                if (
                  !isAlert &&
                  !isCapital &&
                  !isSelected &&
                  !isFirstOrLast &&
                  !showAllDots
                ) {
                  return null;
                }

                const tone = getPointVisualTone(point.status);
                const radius = isSelected
                  ? 5.5
                  : isAlert
                    ? 4.2
                    : isCapital
                      ? 3.5
                      : isFirstOrLast
                        ? 3.4
                        : 2.6;

                return (
                  <g key={point.id}>
                    {(isAlert || isSelected) && (
                      <circle
                        cx={x}
                        cy={y}
                        r={isSelected ? 9.5 : 7}
                        fill={tone.halo}
                        fillOpacity={isSelected ? 0.28 : 0.2}
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r={radius}
                      fill={tone.fill}
                      stroke="#ffffff"
                      strokeWidth={isSelected ? 2 : 1.3}
                    />
                  </g>
                );
              })}

              {/* Etiquetas de hora inicial y final */}
              <text
                x={chartModel.padLeft}
                y={chartModel.height - 6}
                className="fill-slate-400 text-[10px] dark:fill-slate-500"
              >
                {formatTimeShort(data.points[0].occurredAt)} · Inicio ($0.00)
              </text>
              {data.points.length > 1 && (
                <text
                  x={chartModel.width - chartModel.padRight}
                  y={chartModel.height - 6}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] dark:fill-slate-500"
                >
                  {formatTimeShort(
                    data.points[data.points.length - 1].occurredAt,
                  )}{" "}
                  · Ahora ({formatSignedCents(data.operationalNetCents)})
                </text>
              )}
            </svg>
          </div>

          {/* Barra de inspección del punto exactamente señalado */}
          {activePoint &&
            (() => {
              const tone = getPointVisualTone(activePoint.status);
              const isDrop = activePoint.status === "drop";
              const isWarn =
                activePoint.status === "expense" ||
                activePoint.status === "flat_warning";
              const isCapital = activePoint.status === "capital_flow";

              return (
                <div
                  className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    isDrop
                      ? "border-rose-200 bg-rose-50/70 dark:border-rose-500/35 dark:bg-rose-500/10"
                      : isWarn
                        ? "border-amber-200 bg-amber-50/70 dark:border-amber-500/35 dark:bg-amber-500/10"
                        : isCapital
                          ? "border-sky-200 bg-sky-50/60 dark:border-sky-500/35 dark:bg-sky-500/10"
                          : "border-slate-200/80 bg-white/80 dark:border-slate-700/70 dark:bg-slate-900/60"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${tone.badgeDot}`} />
                    <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      {formatTimeShort(activePoint.occurredAt)}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {activePoint.categoryLabel}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {activePoint.folio}
                    </span>
                    {activePoint.detail && (
                      <span className="text-slate-600 dark:text-slate-300">
                        · {activePoint.detail}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      ({activePoint.actorName})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 tabular-nums">
                    {activePoint.status !== "opening" && (
                      <span className={`font-bold ${tone.textClass}`}>
                        {isCapital
                          ? `${formatSignedCents(activePoint.deltaCents)} capital`
                          : activePoint.status === "flat_warning"
                            ? "$0.00 (sin comisión)"
                            : formatSignedCents(
                                activePoint.operationalDeltaCents,
                              )}
                      </span>
                    )}
                    <span className="text-slate-500 dark:text-slate-400">
                      Resultado:{" "}
                      <strong
                        className={`font-bold ${
                          activePoint.operationalBalanceAfterCents < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-700 dark:text-emerald-400"
                        }`}
                      >
                        {formatSignedCents(
                          activePoint.operationalBalanceAfterCents,
                        )}
                      </strong>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Saldo:{" "}
                      <strong className="font-bold text-slate-900 dark:text-white">
                        {formatCurrency(
                          centsToPesos(activePoint.balanceAfterCents),
                        )}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })()}
        </div>
      )}

      {/* Lista rápida de pérdidas, gastos o movimientos sin comisión */}
      {hasAlertEvents && (
        <div
          className={`rounded-xl border p-3 ${
            hasRealLossEvents || isLossNet
              ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/35 dark:bg-rose-500/10"
              : "border-amber-200 bg-amber-50/60 dark:border-amber-500/35 dark:bg-amber-500/10"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={`text-xs font-bold ${
                hasRealLossEvents || isLossNet
                  ? "text-rose-800 dark:text-rose-300"
                  : "text-amber-900 dark:text-amber-300"
              }`}
            >
              Eventos que redujeron o no sumaron al resultado del turno (
              {data.alertEvents.length}):
            </p>
            <div className="flex items-center gap-3">
              {data.alertEvents.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllAlerts((prev) => !prev)}
                  className="text-xs font-semibold text-slate-700 hover:underline dark:text-slate-200"
                >
                  {showAllAlerts
                    ? "Mostrar últimos 4"
                    : `Ver todos (${data.alertEvents.length})`}
                </button>
              )}
              <Link
                href="/history"
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline dark:text-rose-300"
              >
                Ver en Historial
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <div className="mt-2 space-y-1.5">
            {visibleAlerts.map((ev) => {
              const tone = getPointVisualTone(ev.status);
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedPointId(ev.id)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-left text-xs transition hover:bg-white dark:bg-slate-900/60 dark:hover:bg-slate-900"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${tone.badgeDot}`} />
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {formatTimeShort(ev.occurredAt)}
                    </span>
                    <strong className="text-slate-900 dark:text-white">
                      {ev.categoryLabel}
                    </strong>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.folio}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      ({ev.actorName})
                    </span>
                  </span>
                  <span className={`font-bold tabular-nums ${tone.textClass}`}>
                    {ev.status === "flat_warning"
                      ? "$0.00 (sin comisión)"
                      : formatSignedCents(ev.operationalDeltaCents)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
