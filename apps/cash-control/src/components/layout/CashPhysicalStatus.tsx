import { GlowCard, IconBadge, SystemIcons } from "@/components/system";
import type { FinancialResourceStatus, FinancialTotals } from "@/lib/finance";
import { formatCurrency } from "@/lib/formatters";

export function CashPhysicalStatus({
  totals,
  status = totals.cashBalanceStatus,
}: {
  totals: FinancialTotals;
  status?: FinancialResourceStatus;
}) {
  const isNegative = totals.cashAvailable < 0;
  const isCritical = isNegative || status === "critical";
  const isWarning = !isCritical && status === "warning";
  const hasIssue = isCritical || isWarning;

  const tone = isCritical ? "rose" : isWarning ? "amber" : "mint";

  const availableLabelClass = isCritical
    ? "cc-status-crit-text"
    : isWarning
      ? "cc-status-warn-text"
      : "text-slate-500 dark:text-slate-400";

  const statusSuffix = isCritical
    ? " · Crítico"
    : isWarning
      ? " · Atención"
      : "";

  return (
    <div className="flex shrink-0 items-center gap-2">
      <GlowCard
        tone={tone}
        radius="xl"
        className="shrink-0"
        contentClassName="flex h-[46px] items-center justify-between gap-3 px-3 py-1.5"
      >
        <div className="min-w-0">
          <p
            className={`truncate text-[11px] font-medium leading-3.5 ${availableLabelClass}`}
          >
            Caja 1{statusSuffix}
          </p>
          <p
            title={
              isNegative
                ? "Existe un faltante de efectivo respecto al dinero apartado."
                : undefined
            }
            className="mt-0.5 text-sm font-extrabold leading-4 tabular-nums text-slate-900 dark:text-white"
          >
            {formatCurrency(totals.cashAvailable)}
          </p>
        </div>
        <IconBadge
          icon={hasIssue ? SystemIcons.warning : SystemIcons.ok}
          tone={tone}
          size="xs"
        />
      </GlowCard>

      <GlowCard
        tone="violet"
        radius="xl"
        className="shrink-0"
        contentClassName="flex h-[46px] items-center justify-between gap-3 px-3 py-1.5"
      >
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium leading-3.5 text-slate-500 dark:text-slate-400">
            Caja 2
          </p>
          <p
            title="Caja 2 (colchón / respaldo en efectivo incluido en Disponible total)"
            className="mt-0.5 text-sm font-extrabold leading-4 tabular-nums text-slate-900 dark:text-white"
          >
            {formatCurrency(totals.cash2Balance)}
          </p>
        </div>
        <IconBadge icon={SystemIcons.savings} tone="violet" size="xs" />
      </GlowCard>

      <GlowCard
        tone="none"
        radius="xl"
        className="shrink-0"
        contentClassName="flex h-[46px] items-center justify-between gap-3 px-3 py-1.5"
      >
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium leading-3.5 text-slate-500 dark:text-slate-400">
            Apartado
          </p>
          <p className="mt-0.5 text-sm font-extrabold leading-4 tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(totals.cashReserved)}
          </p>
        </div>
        <IconBadge icon={SystemIcons.reserved} tone="neutral" size="xs" />
      </GlowCard>
    </div>
  );
}
