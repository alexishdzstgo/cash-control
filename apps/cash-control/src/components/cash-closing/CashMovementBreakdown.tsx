"use client";

import { Eye } from "@/components/system/icons";
import { CASH_CLOSING_CATEGORY_META } from "@/lib/cashClosing";
import { formatCurrency } from "@/lib/formatters";
import type { CashMovement, CashMovementCategory } from "@/types/cash-closing";

type CashMovementBreakdownProps = {
  movements: CashMovement[];
  title?: string;
  totalLabel?: string;
  total?: number;
  emptyMessage?: string;
  onViewCategory: (category: CashMovementCategory) => void;
};

type CategorySummary = {
  category: CashMovementCategory;
  label: string;
  helperText: string;
  total: number;
  count: number;
  direction: "in" | "out";
};

function buildCategorySummary(movements: CashMovement[]): CategorySummary[] {
  const map = new Map<CashMovementCategory, CategorySummary>();

  for (const movement of movements) {
    const existing = map.get(movement.category);

    if (existing) {
      existing.total += movement.amount;
      existing.count += 1;
      continue;
    }

    const meta = CASH_CLOSING_CATEGORY_META[movement.category];
    map.set(movement.category, {
      category: movement.category,
      label: meta.label,
      helperText: meta.helperText,
      total: movement.amount,
      count: 1,
      direction: meta.direction,
    });
  }

  return Array.from(map.values());
}

export function CashMovementBreakdown({
  movements,
  title = "Movimientos que explican esta parte",
  totalLabel,
  total,
  emptyMessage = "No hay movimientos registrados en este turno.",
  onViewCategory,
}: CashMovementBreakdownProps) {
  const categories = buildCategorySummary(movements);
  const direction = categories[0]?.direction ?? "in";
  const displayedTotal =
    total ?? categories.reduce((sum, category) => sum + category.total, 0);

  if (categories.length === 0) {
    return (
      <div className="cc-surface-card p-6 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {emptyMessage}
        </p>
      </div>
    );
  }

  return (
    <div className="cc-surface-card p-5">
      <h3 className="mb-4 text-sm font-bold uppercase tracking-wide text-slate-400 dark:text-slate-400">
        {title}
      </h3>

      <div className="space-y-3">
        {categories.map((category) => (
          <div
            key={category.category}
            className="cc-panel-inset flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {category.label}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {category.helperText}
              </p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                {category.count}{" "}
                {category.count === 1 ? "movimiento" : "movimientos"}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <span
                className={`text-sm font-semibold tabular-nums ${
                  category.direction === "in"
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-orange-700 dark:text-amber-400"
                }`}
              >
                {category.direction === "in" ? "+" : "-"}
                {formatCurrency(category.total)}
              </span>
              <button
                type="button"
                onClick={() => onViewCategory(category.category)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
              >
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>Ver movimientos</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {totalLabel && (
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {totalLabel}
          </span>
          <span
            className={`text-sm font-bold tabular-nums ${
              direction === "in"
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-orange-700 dark:text-amber-400"
            }`}
          >
            {direction === "in" ? "+" : "-"}
            {formatCurrency(displayedTotal)}
          </span>
        </div>
      )}
    </div>
  );
}
