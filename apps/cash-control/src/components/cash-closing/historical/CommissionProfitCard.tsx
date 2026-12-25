"use client";

import { formatCurrency } from "@/lib/formatters";

export function CommissionProfitCard({
  isOwner,
  total,
  depositTotal,
  withdrawalTotal,
  cashTotal,
  bankTotal,
  bankBreakdown,
}: {
  isOwner: boolean;
  total: number;
  depositTotal: number;
  withdrawalTotal: number;
  cashTotal: number;
  bankTotal: number;
  bankBreakdown: Array<{ id: string; label: string; amount: number }>;
}) {
  const title = "Comisiones obtenidas en el turno";

  return (
    <section className="cc-surface-card border-emerald-200 p-5 dark:border-emerald-500/30">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h3 className="text-lg font-bold text-slate-950 dark:text-white">
            {title}
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Total de comisiones generadas durante el turno que estás cerrando y
            dónde quedó distribuido ese dinero.
          </p>
        </div>
        <p className="text-3xl font-extrabold text-emerald-700 tabular-nums dark:text-emerald-400">
          {formatCurrency(total)}
        </p>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <MiniBreakdown
          title="De dónde salió"
          rows={[
            ["Depósitos", depositTotal],
            ["Retiros", withdrawalTotal],
          ]}
        />
        <MiniBreakdown
          title="Dónde quedó"
          rows={[
            ["Caja 1", cashTotal],
            ["Bancos", bankTotal],
            ...(isOwner
              ? bankBreakdown.map((bank) => [bank.label, bank.amount] as const)
              : []),
          ]}
        />
      </div>
    </section>
  );
}

export function MiniBreakdown({
  title,
  rows,
}: {
  title: string;
  rows: ReadonlyArray<readonly [string, number]>;
}) {
  return (
    <div className="cc-panel-inset rounded-xl p-4">
      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
        {title}
      </h4>
      <div className="mt-3 space-y-2">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-center justify-between gap-3 text-sm"
          >
            <span className="text-slate-600 dark:text-slate-300">{label}</span>
            <span className="font-semibold text-slate-950 tabular-nums dark:text-white">
              {formatCurrency(value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
