"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useFinancialAlerts } from "@/components/bank-alerts/FinancialAlertsContext";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useShift } from "@/components/shifts/ShiftContext";
import { GlowCard, IconBadge, SystemIcons } from "@/components/system";
import { ArrowRight } from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import type { CapitalMonitorData } from "@/lib/api-v2/types";
import { centsToPesos } from "@/lib/commission";
import { formatCurrency } from "@/lib/formatters";
import { CapitalGrowthMonitor } from "./CapitalGrowthMonitor";

const statusConfig = {
  normal: {
    icon: SystemIcons.ok,
    tone: "mint" as const,
    dotClass: "cc-status-ok-dot",
  },
  warning: {
    icon: SystemIcons.warning,
    tone: "amber" as const,
    dotClass: "cc-status-warn-dot",
  },
  critical: {
    icon: SystemIcons.critical,
    tone: "rose" as const,
    dotClass: "cc-status-crit-dot",
  },
};

export function CurrentStatusCard() {
  const { overview } = useFinancialAlerts();
  const { authenticatedUser } = useMockSession();
  const { operations, movements, otherMovements } = useBusinessFunds();
  const { currentShift } = useShift();

  const canViewCapitalMonitor = Boolean(authenticatedUser);
  const [capitalMonitor, setCapitalMonitor] =
    useState<CapitalMonitorData | null>(null);
  const [isLoadingMonitor, setIsLoadingMonitor] = useState(false);

  const monitorRefreshKey = `${currentShift?.id ?? "none"}:${currentShift?.status ?? "none"}:${operations.length}:${movements.length}:${otherMovements.length}`;

  useEffect(() => {
    if (!canViewCapitalMonitor) {
      setCapitalMonitor(null);
      return;
    }

    let cancelled = false;
    setIsLoadingMonitor(true);
    void monitorRefreshKey;
    v2Client
      .getCapitalMonitor()
      .then((res) => {
        if (!cancelled && res.ok) {
          setCapitalMonitor(res.data);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingMonitor(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canViewCapitalMonitor, monitorRefreshKey]);

  const relevantAlerts = useMemo(
    () =>
      overview.alerts
        .filter((alert) => alert.type !== "movement_limit_warning")
        .sort((a, b) => {
          if (a.severity === b.severity) return 0;
          return a.severity === "critical" ? -1 : 1;
        }),
    [overview.alerts],
  );

  const hasOpenMonitorShift = Boolean(
    canViewCapitalMonitor && capitalMonitor?.shift?.status === "open",
  );
  const isCapitalBelowBase = Boolean(
    hasOpenMonitorShift &&
      capitalMonitor &&
      capitalMonitor.operationalNetCents < 0,
  );
  const hasRealLossEvents = Boolean(
    hasOpenMonitorShift &&
      capitalMonitor &&
      capitalMonitor.alertEvents.some((ev) => ev.status === "drop"),
  );
  const hasCapitalDropEvents = Boolean(
    hasOpenMonitorShift &&
      capitalMonitor &&
      capitalMonitor.alertEvents.length > 0,
  );

  const totalIssuesCount =
    relevantAlerts.length +
    (isCapitalBelowBase ? 1 : hasCapitalDropEvents ? 1 : 0);

  const hasCritical =
    isCapitalBelowBase ||
    hasRealLossEvents ||
    relevantAlerts.some((alert) => alert.severity === "critical");

  const status =
    totalIssuesCount === 0 ? "normal" : hasCritical ? "critical" : "warning";
  const config = statusConfig[status];
  const title =
    totalIssuesCount === 0
      ? "Todo en orden."
      : isCapitalBelowBase
        ? "Alerta: el turno registra pérdida operativa."
        : `${totalIssuesCount} ${
            totalIssuesCount === 1
              ? "situación requiere"
              : "situaciones requieren"
          } atención.`;
  const description =
    totalIssuesCount === 0
      ? "No hay situaciones que requieran atención."
      : isCapitalBelowBase && capitalMonitor
        ? `El resultado operativo del turno está ${formatCurrency(
            Math.abs(centsToPesos(capitalMonitor.operationalNetCents)),
          )} por debajo del capital esperado. Revisa los eventos marcados en la gráfica.`
        : getStatusDescription(
            totalIssuesCount,
            hasCritical,
            hasCapitalDropEvents,
          );

  return (
    <section aria-label="Estado actual">
      <GlowCard tone={config.tone} radius="2xl" contentClassName="p-5 sm:p-6">
        <div className="mb-3 flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${config.dotClass}`}
            aria-hidden="true"
          />
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Estado actual
          </p>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <IconBadge icon={config.icon} tone={config.tone} size="lg" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {title}
              </h2>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                {description}
              </p>

              {(relevantAlerts.length > 0 || hasCapitalDropEvents) && (
                <ul className="mt-3 space-y-1.5">
                  {hasCapitalDropEvents && capitalMonitor && (
                    <li className="flex items-start gap-2 text-sm">
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          isCapitalBelowBase || hasRealLossEvents
                            ? "cc-status-crit-dot"
                            : "cc-status-warn-dot"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-slate-700 dark:text-slate-300">
                        {isCapitalBelowBase
                          ? `Pérdida operativa detectada en el turno (${capitalMonitor.alertEvents.length} ${capitalMonitor.alertEvents.length === 1 ? "evento marcado" : "eventos marcados"}).`
                          : hasRealLossEvents
                            ? `Se detectó un faltante o pérdida en el turno (${capitalMonitor.alertEvents.length} ${capitalMonitor.alertEvents.length === 1 ? "evento marcado" : "eventos marcados"}).`
                            : `Se registraron ${capitalMonitor.alertEvents.length} ${capitalMonitor.alertEvents.length === 1 ? "gasto u operación sin comisión" : "gastos u operaciones sin comisión"} en el turno.`}
                      </span>
                    </li>
                  )}
                  {relevantAlerts.slice(0, 3).map((alert) => (
                    <li
                      key={`${alert.resourceId}-${alert.type}`}
                      className="flex items-start gap-2 text-sm"
                    >
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          alert.severity === "critical"
                            ? "cc-status-crit-dot"
                            : "cc-status-warn-dot"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-slate-700 dark:text-slate-300">
                        {getAlertSummary(alert)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {relevantAlerts.length > 0 && (
            <Link
              href="/bank-alerts"
              className="btn-secondary shrink-0 text-xs"
            >
              Revisar alertas
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>

        {canViewCapitalMonitor && (
          <CapitalGrowthMonitor
            data={capitalMonitor}
            isLoading={isLoadingMonitor}
          />
        )}
      </GlowCard>
    </section>
  );
}

function getStatusDescription(
  alertCount: number,
  hasCritical: boolean,
  hasCapitalDropEvents: boolean,
): string {
  if (hasCapitalDropEvents && alertCount === 1) {
    return "Revisa en la gráfica inferior el movimiento que redujo o detuvo el crecimiento del saldo.";
  }
  if (alertCount === 1) {
    return hasCritical
      ? "Hay un recurso en estado crítico."
      : "Hay un recurso con saldo bajo.";
  }

  return hasCritical
    ? "Revisa los recursos críticos y las situaciones pendientes."
    : "Revisa los recursos con saldo bajo y movimientos pendientes.";
}

function getAlertSummary(
  alert: import("@/lib/financialAlerts").FinancialAlert,
): string {
  if (alert.type === "critical_balance") {
    return `${alert.resourceName} tiene saldo crítico.`;
  }
  if (alert.type === "low_balance") {
    return `${alert.resourceName} tiene poco saldo disponible.`;
  }
  if (alert.type === "movement_limit_reached") {
    return `${alert.resourceName} alcanzó el límite de movimientos visibles.`;
  }
  return `${alert.resourceName} está cerca del límite de movimientos visibles.`;
}
