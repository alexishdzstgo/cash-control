import type { ReactNode } from "react";
import type { SystemTone } from "./IconBadge";

export type GlowTone = Exclude<SystemTone, "neutral"> | "none";

const GLOW_CLASS: Record<Exclude<GlowTone, "none">, string> = {
  mint: "cc-glow-mint",
  blue: "cc-glow-blue",
  violet: "cc-glow-violet",
  amber: "cc-glow-amber",
  rose: "cc-glow-rose",
};

const BORDER_ACCENT_CLASS: Partial<Record<GlowTone, string>> = {
  amber: "border-amber-500/35 dark:border-amber-400/35",
  rose: "border-rose-500/45 dark:border-rose-400/45",
};

export interface GlowCardProps {
  children: ReactNode;
  tone?: GlowTone;
  radius?: "xl" | "2xl";
  as?: "div" | "span";
  className?: string;
  contentClassName?: string;
}

export function GlowCard({
  children,
  tone = "mint",
  radius = "2xl",
  as = "div",
  className = "",
  contentClassName = "",
}: GlowCardProps) {
  const radiusClass = radius === "xl" ? "rounded-xl" : "rounded-2xl";
  const accentBorder = BORDER_ACCENT_CLASS[tone] ?? "";
  const Tag = as;
  const displayClass = as === "span" ? "block" : "";

  return (
    <Tag
      className={`cc-glow-wrap group ${displayClass} ${radiusClass} ${className}`}
    >
      {tone !== "none" && (
        <Tag
          className={`cc-glow-backdrop ${displayClass} ${GLOW_CLASS[tone]}`}
          aria-hidden="true"
        />
      )}
      <Tag
        className={`cc-kpi-card relative h-full ${displayClass} ${radiusClass} ${accentBorder} ${contentClassName}`}
      >
        {children}
      </Tag>
    </Tag>
  );
}
