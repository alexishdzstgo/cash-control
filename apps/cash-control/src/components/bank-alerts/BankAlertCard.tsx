import { IconBadge } from "@/components/system";
import { Landmark, Wallet } from "@/components/system/icons";
import type { FinancialResourceView } from "@/lib/financialAlerts";
import { formatCurrency } from "@/lib/formatters";
import { alertToneStyles } from "./alertToneStyles";

type BankAlertCardProps = {
  resource: FinancialResourceView;
  showAmounts: boolean;
};

const statusConfig = {
  normal: {
    label: "Saldo saludable",
    badgeClass: alertToneStyles.success.badge,
    accentClass: alertToneStyles.success.accentBorder,
    iconTone: "mint" as const,
  },
  warning: {
    label: "Saldo bajo",
    badgeClass: alertToneStyles.warning.badge,
    accentClass: alertToneStyles.warning.accentBorder,
    iconTone: "amber" as const,
  },
  critical: {
    label: "Saldo crítico",
    badgeClass: alertToneStyles.critical.badge,
    accentClass: alertToneStyles.critical.accentBorder,
    iconTone: "rose" as const,
  },
};

export function BankAlertCard({ resource, showAmounts }: BankAlertCardProps) {
  const status = statusConfig[resource.status];
  const ResourceIcon = resource.type === "cash" ? Wallet : Landmark;

  return (
    <article className={`cc-surface-card border-l-4 p-5 ${status.accentClass}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <IconBadge icon={ResourceIcon} tone={status.iconTone} size="md" />
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {resource.name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {resource.type === "cash"
                ? "Efectivo en caja"
                : "Cuenta bancaria"}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${status.badgeClass}`}
        >
          {status.label}
        </span>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Metric
          label="Disponible para operar"
          value={
            showAmounts
              ? formatCurrency(resource.available)
              : getRestrictedValue(resource.status)
          }
        />
        <Metric
          label={
            resource.type === "cash"
              ? "Apartado para retiros"
              : "Apartado/reservado"
          }
          value={
            showAmounts ? formatCurrency(resource.reserved) : "Según permisos"
          }
        />
        <Metric label="Estado" value={status.label} />
      </div>

      {showAmounts &&
        resource.criticalBalanceThreshold !== undefined &&
        resource.lowBalanceThreshold !== undefined && (
          <p className="cc-panel-inset mt-4 rounded-xl px-3.5 py-2 text-xs text-slate-500 dark:text-slate-400">
            Crítico:{" "}
            <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(resource.criticalBalanceThreshold)}
            </span>{" "}
            · Saludable desde:{" "}
            <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(resource.lowBalanceThreshold)}
            </span>
          </p>
        )}
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="cc-panel-inset rounded-xl p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
        {value}
      </p>
    </div>
  );
}

function getRestrictedValue(status: FinancialResourceView["status"]): string {
  return statusConfig[status].label;
}
