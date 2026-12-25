"use client";

import { useCallback, useEffect, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import {
  AlertTriangle,
  Calculator,
  Calendar,
  ChartColumn,
  Download,
  RefreshCw,
} from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import type {
  ReportIncidenceItem,
  ReportPeriodPreset,
  ReportsSummaryData,
} from "@/lib/api-v2/types";
import { CutsHistoryTab } from "./CutsHistoryTab";
import { IncidencesTab } from "./IncidencesTab";
import { ProfitSummaryTab } from "./ProfitSummaryTab";
import {
  type ResolutionActionChoice,
  ResolveIncidenceModal,
} from "./ResolveIncidenceModal";

type ActiveReportTab = "profit" | "incidences" | "cuts";

function getLocalToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function ReportsPage() {
  const { refreshFinancialData } = useBusinessFunds();
  const { showSuccess } = useNotification();

  const [preset, setPreset] = useState<ReportPeriodPreset>("month");
  const [customFrom, setCustomFrom] = useState<string>(getLocalToday);
  const [customTo, setCustomTo] = useState<string>(getLocalToday);
  const [activeTab, setActiveTab] = useState<ActiveReportTab>("profit");

  const [data, setData] = useState<ReportsSummaryData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [highlightedIncidenceId, setHighlightedIncidenceId] = useState<
    string | null
  >(null);
  const [modalState, setModalState] = useState<{
    incidence: ReportIncidenceItem;
    action: ResolutionActionChoice;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await v2Client.getReportsSummary({
        preset,
        from: preset === "custom" ? customFrom : undefined,
        to: preset === "custom" ? customTo : undefined,
      });
      if (!res.ok) {
        setError(res.message || "No se pudo cargar el reporte de ganancias.");
        return;
      }
      setData(res.data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Error de conexión al consultar reportes.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [preset, customFrom, customTo]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  function handleExportCsv() {
    if (!data) return;

    const lines: string[] = [
      ["Reporte", "Cash-Control · Ganancias y Reportes"].join(","),
      ["Periodo", `"${data.range.label}"`].join(","),
      "",
      ["Panorama General", "Monto (MXN)"].join(","),
      [
        "Total de ganancias acumuladas",
        (data.overview.totalAccumulatedProfitCents / 100).toFixed(2),
      ].join(","),
      [
        "Dinero en operacion (Caja 1 + Caja 2 + Bancos)",
        (data.overview.inOperationTotalCents / 100).toFixed(2),
      ].join(","),
      "",
      ["Resumen del periodo", "Monto (MXN)"].join(","),
      [
        "Comisiones ganadas",
        (data.profit.commissionsRevenueCents / 100).toFixed(2),
      ].join(","),
      [
        "Sobrantes confirmados",
        (data.profit.confirmedSurplusCents / 100).toFixed(2),
      ].join(","),
      [
        "Gastos operativos",
        (data.profit.operationalExpensesCents / 100).toFixed(2),
      ].join(","),
      [
        "Perdidas confirmadas",
        (data.profit.confirmedLossesCents / 100).toFixed(2),
      ].join(","),
      ["Ganancia neta", (data.profit.netProfitCents / 100).toFixed(2)].join(
        ",",
      ),
      ["Operaciones totales", String(data.operations.totalCount)].join(","),
      ["Operaciones editadas", String(data.operations.editedCount)].join(","),
      ["Cortes realizados", String(data.operations.cutsCount)].join(","),
      "",
      [
        "Fecha",
        "Operaciones",
        "Depositos",
        "Retiros",
        "Editadas",
        "Comisiones (MXN)",
        "Gastos y Perdidas (MXN)",
        "Ganancia Neta (MXN)",
      ].join(","),
      ...data.dailyBreakdown.map((d) =>
        [
          d.date,
          d.operationsCount,
          d.depositsCount,
          d.withdrawalsCount,
          d.editedCount,
          ((d.commissionsCents + d.confirmedSurplusCents) / 100).toFixed(2),
          (d.expensesAndLossesCents / 100).toFixed(2),
          (d.netProfitCents / 100).toFixed(2),
        ].join(","),
      ),
    ];

    const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ganancias_${data.range.from}_a_${data.range.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ganancias y reportes"
        description="Consulta tus ganancias reales, actividad operativa, historial de cortes y resuelve faltantes o sobrantes pendientes."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSummary()}
              disabled={isLoading}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs font-bold"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              />
              <span>Actualizar</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!data}
              className="btn-primary inline-flex items-center gap-1.5 text-xs font-bold disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        }
      />

      {/* BARRA DE PERIODO GLOBAL (HOY | SEMANA | MES | PERSONALIZADO) */}
      <section className="cc-surface-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            <Calendar className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <span>Periodo:</span>
          </span>
          {(
            [
              { id: "day", label: "Hoy" },
              { id: "week", label: "Esta semana" },
              { id: "month", label: "Este mes" },
              { id: "year", label: "Este año" },
              { id: "custom", label: "Personalizado" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreset(item.id)}
              className={`rounded-xl border px-3.5 py-1.5 text-xs font-bold transition ${
                preset === item.id
                  ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                  : "border-[var(--border)] bg-[var(--panel-inset-bg)] text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700/70"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {preset === "custom" ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <span>Desde:</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="field-input w-auto px-2.5 py-1.5 text-xs font-semibold"
              />
            </label>
            <label className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <span>Hasta:</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="field-input w-auto px-2.5 py-1.5 text-xs font-semibold"
              />
            </label>
          </div>
        ) : (
          data && (
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Mostrando:{" "}
              <strong className="text-slate-800 dark:text-slate-100">
                {data.range.label}
              </strong>
            </p>
          )
        )}
      </section>

      {/* PESTAÑAS PRINCIPALES */}
      <nav
        aria-label="Secciones de Ganancias y Reportes"
        className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3"
      >
        <button
          type="button"
          onClick={() => setActiveTab("profit")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            activeTab === "profit"
              ? "bg-blue-600 text-white shadow-xs"
              : "border border-[var(--border)] bg-[var(--card)] text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/70"
          }`}
        >
          <ChartColumn className="h-4 w-4" />
          <span>Resumen y Ganancias</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setHighlightedIncidenceId(null);
            setActiveTab("incidences");
          }}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            activeTab === "incidences"
              ? "bg-blue-600 text-white shadow-xs"
              : "border border-[var(--border)] bg-[var(--card)] text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/70"
          }`}
        >
          <AlertTriangle className="h-4 w-4" />
          <span>Pendientes e Incidencias</span>
          {data && data.profit.pendingIncidencesCount > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                activeTab === "incidences"
                  ? "bg-white/20 text-white"
                  : "cc-status-warn cc-status-warn-text"
              }`}
            >
              {data.profit.pendingIncidencesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("cuts")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            activeTab === "cuts"
              ? "bg-blue-600 text-white shadow-xs"
              : "border border-[var(--border)] bg-[var(--card)] text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/70"
          }`}
        >
          <Calculator className="h-4 w-4" />
          <span>Historial de Cortes</span>
          {data && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                activeTab === "cuts"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
              }`}
            >
              {data.cuts.length}
            </span>
          )}
        </button>
      </nav>

      {/* ERROR / CARGA / CONTENIDO */}
      {error && (
        <div
          role="alert"
          className="cc-status-crit cc-status-crit-text rounded-2xl p-4 text-sm font-semibold"
        >
          {error}
        </div>
      )}

      {isLoading && !data ? (
        <div className="cc-surface-card py-16 text-center text-sm font-medium text-slate-500 dark:text-slate-400">
          Calculando ganancias, operaciones y cortes del periodo...
        </div>
      ) : data ? (
        <>
          {activeTab === "profit" && (
            <ProfitSummaryTab
              data={data}
              onGoToIncidences={() => setActiveTab("incidences")}
            />
          )}

          {activeTab === "incidences" && (
            <IncidencesTab
              incidences={data.incidences}
              highlightedIncidenceId={highlightedIncidenceId}
              onStartResolve={(incidence, action) =>
                setModalState({ incidence, action })
              }
            />
          )}

          {activeTab === "cuts" && (
            <CutsHistoryTab
              cuts={data.cuts}
              onInspectIncidence={(incidenceId) => {
                setHighlightedIncidenceId(incidenceId);
                setActiveTab("incidences");
              }}
            />
          )}

          <ResolveIncidenceModal
            incidence={modalState?.incidence ?? null}
            initialAction={modalState?.action ?? "reintegration"}
            businessId={data.businessId}
            workstationId={data.workstationId}
            recentOperations={data.recentOperations}
            onClose={() => setModalState(null)}
            onResolved={async () => {
              showSuccess("Incidencia resuelta y contabilizada correctamente.");
              await Promise.all([loadSummary(), refreshFinancialData()]);
            }}
          />
        </>
      ) : null}
    </div>
  );
}
