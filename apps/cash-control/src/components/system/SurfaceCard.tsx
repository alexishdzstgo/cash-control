import type { ReactNode } from "react";
import { IconBadge, type SystemIcon, type SystemTone } from "./IconBadge";

export interface SurfaceCardProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  icon?: SystemIcon;
  iconTone?: SystemTone;
  action?: ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}

export function SurfaceCard({
  children,
  title,
  subtitle,
  icon,
  iconTone = "blue",
  action,
  className = "",
  bodyClassName = "",
  noPadding = false,
}: SurfaceCardProps) {
  const hasHeader = Boolean(title || subtitle || action || icon);

  return (
    <section className={`cc-surface-card overflow-hidden ${className}`}>
      {hasHeader && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {icon && <IconBadge icon={icon} tone={iconTone} size="sm" />}
            <div className="min-w-0">
              {title && (
                <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}

      <div
        className={noPadding ? bodyClassName : `p-5 sm:p-6 ${bodyClassName}`}
      >
        {children}
      </div>
    </section>
  );
}
