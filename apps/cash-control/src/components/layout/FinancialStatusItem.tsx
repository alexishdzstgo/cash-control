"use client";

import {
  GlowCard,
  type GlowTone,
  IconBadge,
  SystemIcons,
  type SystemTone,
} from "@/components/system";
import type { FinancialResourceStatus } from "@/lib/finance";
import { formatCurrency } from "@/lib/formatters";

type HealthStyle = {
  tone: Exclude<SystemTone, "neutral">;
  glowTone: GlowTone;
  labelClass: string;
};

const HEALTH_STYLES: Record<FinancialResourceStatus, HealthStyle> = {
  normal: {
    tone: "mint",
    glowTone: "mint",
    labelClass: "text-slate-500 dark:text-slate-400",
  },
  warning: {
    tone: "amber",
    glowTone: "amber",
    labelClass: "cc-status-warn-text",
  },
  critical: {
    tone: "rose",
    glowTone: "rose",
    labelClass: "cc-status-crit-text",
  },
};

const STATUS_LABELS: Record<FinancialResourceStatus, string> = {
  normal: "",
  warning: "Atención",
  critical: "Crítico",
};

export function FinancialStatusItem({
  label,
  value,
  emphasized = false,
  status = "normal",
}: {
  label: string;
  value: number;
  emphasized?: boolean;
  status?: FinancialResourceStatus;
}) {
  const style = HEALTH_STYLES[status];
  const statusLabel = STATUS_LABELS[status];

  return (
    <GlowCard
      tone={style.glowTone}
      radius="xl"
      className="min-w-0 shrink-0"
      contentClassName="flex h-[46px] min-w-0 items-center justify-between gap-3 px-3 py-1.5"
    >
      <div className="min-w-0">
        <p
          className={`truncate text-[11px] font-medium leading-3.5 ${style.labelClass}`}
        >
          {label}
          {statusLabel ? ` · ${statusLabel}` : ""}
        </p>
        <p
          className={`mt-0.5 truncate tabular-nums leading-4 text-sm font-extrabold text-slate-900 dark:text-white ${
            emphasized ? "text-[15px]" : ""
          }`}
        >
          {formatCurrency(value)}
        </p>
      </div>
      <IconBadge
        icon={status === "normal" ? SystemIcons.ok : SystemIcons.warning}
        tone={style.tone}
        size="xs"
      />
    </GlowCard>
  );
}
