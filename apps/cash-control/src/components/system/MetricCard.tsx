import Link from "next/link";
import { ArrowRight } from "@/components/system/icons";
import { GlowCard, type GlowTone } from "./GlowCard";
import { IconBadge, type SystemIcon, type SystemTone } from "./IconBadge";

interface MetricCardProps {
  title: string;
  value: string;
  description: string;
  secondaryText?: string;
  icon: SystemIcon;
  accentClass?: string;
  iconClass?: string;
  tone?: Exclude<SystemTone, "neutral">;
  className?: string;
  href?: string;
  featured?: boolean;
}

function resolveTone(
  explicitTone: MetricCardProps["tone"],
  accentClass = "",
): Exclude<SystemTone, "neutral"> {
  if (explicitTone) return explicitTone;
  if (accentClass.includes("pending") || accentClass.includes("amber")) {
    return "amber";
  }
  if (accentClass.includes("violet") || accentClass.includes("purple")) {
    return "violet";
  }
  if (accentClass.includes("rose") || accentClass.includes("red")) {
    return "rose";
  }
  if (accentClass.includes("blue") || accentClass.includes("sky")) {
    return "blue";
  }
  return "mint";
}

export function MetricCard({
  title,
  value,
  description,
  secondaryText,
  icon,
  accentClass,
  tone,
  className,
  href,
  featured = false,
}: MetricCardProps) {
  const resolvedTone = resolveTone(tone, accentClass);
  const glowTone: GlowTone = resolvedTone;

  const card = (
    <GlowCard
      tone={glowTone}
      radius="2xl"
      className={className}
      contentClassName={`p-5 sm:p-6 ${
        href
          ? "cursor-pointer transition-transform duration-200 group-hover:-translate-y-0.5"
          : ""
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
              {title}
            </p>
            {href && (
              <ArrowRight
                className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            )}
          </div>

          <p
            className={`mt-2 font-extrabold tracking-tight text-slate-900 dark:text-white tabular-nums ${
              featured ? "text-3xl md:text-4xl" : "text-2xl sm:text-3xl"
            }`}
          >
            {value}
          </p>

          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {description}
          </p>
        </div>

        <IconBadge icon={icon} tone={resolvedTone} size="lg" />
      </div>

      {secondaryText && (
        <div className="mt-4 border-t border-[var(--border)] pt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
          {secondaryText}
        </div>
      )}
    </GlowCard>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      >
        {card}
      </Link>
    );
  }

  return card;
}
