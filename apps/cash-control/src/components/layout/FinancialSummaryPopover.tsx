"use client";

import { ChevronDown, Wallet } from "@/components/system/icons";
import type { FinancialTotals } from "@/lib/finance";
import { formatCurrency } from "@/lib/formatters";
import type { FinancialAlert } from "./FinancialAlertsPopover";
import { FinancialPopover } from "./FinancialPopover";

const STATUS_LABELS: Record<string, string> = {
  normal: "",
  warning: "Atención",
  critical: "Crítico",
};

export function FinancialSummaryPopover({
  totals,
  bankItems,
  alerts,
}: {
  totals: FinancialTotals;
  bankItems: Array<{
    id: string;
    name: string;
    available: number;
    reserved: number;
    status: "normal" | "warning" | "critical";
  }>;
  alerts: FinancialAlert[];
}) {
  const button = (
    <span className="flex items-center gap-1.5">
      <Wallet className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      Resumen
      <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
    </span>
  );

  return (
    <FinancialPopover
      button={button}
      title="Resumen financiero"
      buttonClassName="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700/60"
      align="start"
      mobileWidthClass="w-80"
    >
      <div className="space-y-1">
        <SummaryRow
          label="Disponible total"
          value={totals.totalAvailable}
          emphasized
        />
        <SummaryRow
          label="Caja 1"
          value={totals.cashAvailable}
          secondary={
            totals.cashAvailable < 0
              ? "Crítico · Faltante respecto a apartado"
              : STATUS_LABELS[totals.cashBalanceStatus] || undefined
          }
        />
        <SummaryRow
          label="Caja 2"
          value={totals.cash2Balance}
          secondary="Colchón / respaldo en efectivo"
        />
        <SummaryRow label="Apartado" value={totals.cashReserved} />

        {bankItems.length > 0 && (
          <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-700/80">
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Bancos ({bankItems.length})
            </p>
            <div className="max-h-64 space-y-0.5 overflow-y-auto pr-0.5">
              {bankItems.map((bank) => {
                const labelText = STATUS_LABELS[bank.status];
                return (
                  <SummaryRow
                    key={bank.id}
                    label={bank.name}
                    value={bank.available}
                    secondary={
                      [
                        labelText || "",
                        bank.reserved > 0
                          ? `${formatCurrency(bank.reserved)} reservado`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                        .trim() || undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
      {alerts.length > 0 && (
        <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-700/80">
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Alertas
          </p>
          <div className="space-y-1">
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className={`flex items-start gap-2 rounded-lg px-3 py-2 ${
                  alert.severity === "critical"
                    ? "bg-red-50 dark:bg-rose-500/15"
                    : "bg-amber-50 dark:bg-amber-500/15"
                }`}
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    {alert.title}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    {alert.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </FinancialPopover>
  );
}

function SummaryRow({
  label,
  value,
  emphasized = false,
  secondary,
}: {
  label: string;
  value: number;
  emphasized?: boolean;
  secondary?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-700/50">
      <div className="min-w-0">
        <p
          className={`truncate text-xs ${emphasized ? "font-bold text-slate-950 dark:text-white" : "font-semibold text-slate-900 dark:text-slate-100"}`}
        >
          {label}
        </p>
        {secondary && (
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            {secondary}
          </p>
        )}
      </div>
      <p
        className={`shrink-0 text-sm tabular-nums ${emphasized ? "font-bold text-slate-950 dark:text-white" : "font-semibold text-slate-900 dark:text-slate-100"}`}
      >
        {formatCurrency(value)}
      </p>
    </div>
  );
}
