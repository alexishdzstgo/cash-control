"use client";

import { GlowCard, IconBadge, SystemIcons } from "@/components/system";
import { ChevronDown } from "@/components/system/icons";
import type { AttentionReason } from "@/lib/finance";
import { formatCurrency } from "@/lib/formatters";
import { FinancialPopover } from "./FinancialPopover";

export type FinancialAlert = {
  id: string;
  title: string;
  detail: string;
  severity: "critical" | "warning";
  icon: "balance" | "movement";
};

export function FinancialAlertsPopover({
  alerts,
  compact = false,
}: {
  alerts: FinancialAlert[];
  compact?: boolean;
}) {
  const hasAlerts = alerts.length > 0;
  const hasCritical = alerts.some((alert) => alert.severity === "critical");
  const totalAlerts = alerts.length;

  const tone = hasAlerts ? (hasCritical ? "rose" : "amber") : "mint";

  const textClass = hasAlerts
    ? hasCritical
      ? "cc-status-crit-text"
      : "cc-status-warn-text"
    : "text-slate-700 dark:text-slate-200";

  const button = (
    <GlowCard
      as="span"
      tone={tone}
      radius="xl"
      contentClassName={`flex h-[46px] items-center gap-2 py-1.5 ${
        compact ? "px-2.5" : "px-2.5 @[1240px]/header:px-3"
      }`}
    >
      {hasAlerts ? (
        <span className="flex items-center gap-1.5">
          <span
            className={`whitespace-nowrap text-xs font-bold tabular-nums ${textClass}`}
          >
            {compact ? (
              `${totalAlerts}`
            ) : (
              <>
                <span className="@[1240px]/header:hidden">{totalAlerts}</span>
                <span className="hidden @[1240px]/header:inline">
                  {totalAlerts === 1 ? "1 alerta" : `${totalAlerts} alertas`}
                </span>
              </>
            )}
          </span>
          <ChevronDown
            className={`h-3 w-3 opacity-70 ${textClass} ${
              compact ? "hidden" : "hidden @[1240px]/header:inline"
            }`}
            aria-hidden="true"
          />
        </span>
      ) : (
        !compact && (
          <span
            className={`hidden whitespace-nowrap text-xs font-semibold @[1240px]/header:inline ${textClass}`}
          >
            Todo bajo control
          </span>
        )
      )}

      <IconBadge
        icon={hasAlerts ? SystemIcons.warning : SystemIcons.ok}
        tone={tone}
        size="xs"
      />
    </GlowCard>
  );

  return (
    <FinancialPopover
      button={button}
      title="Alertas importantes"
      buttonClassName="shrink-0 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      align="start"
    >
      {hasAlerts ? (
        <div className="space-y-1.5">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className="cc-panel-inset flex items-start gap-2.5 rounded-xl px-3 py-2.5"
            >
              <IconBadge
                icon={
                  alert.icon === "balance"
                    ? SystemIcons.wallet
                    : SystemIcons.bank
                }
                tone={alert.severity === "critical" ? "rose" : "amber"}
                size="xs"
              />
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {alert.title}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {alert.detail}
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">
          No hay alertas activas.
        </p>
      )}
    </FinancialPopover>
  );
}

export function attentionReasonToDetail(
  reason: AttentionReason,
  bank: { bankName: string; available: number; remainingMovements?: number },
): {
  detail: string;
  severity: "critical" | "warning";
  icon: "balance" | "movement";
} {
  switch (reason) {
    case "critical_balance":
      return {
        detail: `Saldo crítico: ${formatCurrency(bank.available)}`,
        severity: "critical",
        icon: "balance",
      };
    case "low_balance":
      return {
        detail: `Saldo disponible bajo: ${formatCurrency(bank.available)}`,
        severity: "warning",
        icon: "balance",
      };
    case "movement_limit_reached":
      return {
        detail: "Límite de movimientos visibles alcanzado",
        severity: "critical",
        icon: "movement",
      };
    case "movement_limit_warning":
      return {
        detail:
          bank.remainingMovements !== undefined
            ? `${bank.remainingMovements} movimientos visibles restantes`
            : "Cerca del límite de movimientos",
        severity: "warning",
        icon: "movement",
      };
  }
}
