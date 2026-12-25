import Link from "next/link";
import type { ReactNode } from "react";
import { GlowCard, type GlowTone } from "./GlowCard";
import { IconBadge, type SystemIcon, type SystemTone } from "./IconBadge";

export interface KpiStatCardProps {
  label: string;
  value: string;
  meta?: ReactNode;
  metaTone?: "default" | "mint" | "amber" | "rose" | "blue";
  icon: SystemIcon;
  tone?: Exclude<SystemTone, "neutral">;
  href?: string;
  featured?: boolean;
  className?: string;
}

const META_TONE_CLASS: Record<
  NonNullable<KpiStatCardProps["metaTone"]>,
  string
> = {
  default: "text-slate-500 dark:text-slate-400",
  mint: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  rose: "text-rose-600 dark:text-rose-400",
  blue: "text-sky-600 dark:text-sky-400",
};

export function KpiStatCard({
  label,
  value,
  meta,
  metaTone = "default",
  icon,
  tone = "mint",
  href,
  featured = false,
  className = "",
}: KpiStatCardProps) {
  const glowTone: GlowTone = tone;

  const content = (
    <GlowCard
      tone={glowTone}
      radius="2xl"
      className={className}
      contentClassName={`p-5 ${href ? "transition-transform duration-150 group-hover:-translate-y-0.5" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <p
            className={`mt-1.5 truncate font-extrabold tabular-nums text-slate-900 dark:text-white ${
              featured ? "text-3xl sm:text-4xl" : "text-2xl"
            }`}
          >
            {value}
          </p>
          {meta && (
            <div
              className={`mt-1.5 flex items-center gap-1 text-xs font-semibold ${META_TONE_CLASS[metaTone]}`}
            >
              {meta}
            </div>
          )}
        </div>
        <IconBadge icon={icon} tone={tone} size="lg" />
      </div>
    </GlowCard>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        {content}
      </Link>
    );
  }

  return content;
}
