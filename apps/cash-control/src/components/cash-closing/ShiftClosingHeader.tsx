"use client";

import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import { formatDateTime } from "@/lib/formatters";
import type { Shift } from "@/types/shift";

type ShiftClosingHeaderProps = {
  shift: Shift;
  isCounting?: boolean;
  isDone?: boolean;
  reconciliationStatus?: "pending" | "balanced" | "has_differences";
};

export function ShiftClosingHeader({
  shift,
  isDone = false,
  reconciliationStatus = "pending",
}: ShiftClosingHeaderProps) {
  const statusTone = isDone
    ? "neutral"
    : reconciliationStatus === "balanced"
      ? "mint"
      : reconciliationStatus === "has_differences"
        ? "rose"
        : "amber";

  const StatusIcon = isDone
    ? SystemIcons.ok
    : reconciliationStatus === "balanced"
      ? SystemIcons.ok
      : reconciliationStatus === "has_differences"
        ? SystemIcons.warning
        : SystemIcons.shiftClock;

  return (
    <SurfaceCard noPadding bodyClassName="p-4 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <IconBadge icon={StatusIcon} tone={statusTone} size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Turno · {shift.folio}
              </h2>

              {isDone ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                  <SystemIcons.ok className="h-3 w-3" />
                  Turno cerrado
                </span>
              ) : reconciliationStatus === "balanced" ? (
                <span className="cc-status-ok cc-status-ok-text inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                  <SystemIcons.ok className="h-3 w-3" />
                  Listo · Cuadrado exacto
                </span>
              ) : reconciliationStatus === "has_differences" ? (
                <span className="cc-status-crit cc-status-crit-text inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                  <SystemIcons.warning className="h-3 w-3" />
                  Listo · Con diferencias
                </span>
              ) : (
                <span className="cc-status-warn cc-status-warn-text inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                  <SystemIcons.shiftClock className="h-3 w-3" />
                  En progreso
                </span>
              )}
            </div>

            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Turno abierto el {formatDateTime(shift.openedAt)}
            </p>
          </div>
        </div>

        <div className="cc-panel-inset inline-flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
          <IconBadge icon={SystemIcons.profile} tone="blue" size="xs" />
          <span>
            <span className="font-medium text-slate-500 dark:text-slate-400">
              Responsable:
            </span>{" "}
            <span className="font-bold text-slate-900 dark:text-white">
              {shift.responsibleUserName || "Operador en turno"}
            </span>
          </span>
        </div>
      </div>
    </SurfaceCard>
  );
}
