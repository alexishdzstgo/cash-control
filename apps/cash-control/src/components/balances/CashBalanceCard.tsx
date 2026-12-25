import { SurfaceCard, SystemIcons } from "@/components/system";
import { formatCurrency } from "@/lib/formatters";
import type { CashBalance, CashReserveBalance } from "@/types/balance";

type CashBalanceCardProps = {
  cash: CashBalance;
  cashReserve?: CashReserveBalance;
  onViewReserved: () => void;
};

export function CashBalanceCard({
  cash,
  cashReserve,
  onViewReserved,
}: CashBalanceCardProps) {
  const reservedBalance = cash.reservedOperations.reduce(
    (sum, op) => sum + op.amount,
    0,
  );
  const available = cash.physicalBalance - reservedBalance;
  const withdrawalCount = cash.reservedOperations.length;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <SurfaceCard
        title="Caja 1 (Operativa)"
        subtitle="Efectivo físico en charola de mostrador, apartado y disponible"
        icon={SystemIcons.wallet}
        iconTone="mint"
        action={
          withdrawalCount > 0 ? (
            <button
              type="button"
              onClick={onViewReserved}
              className="btn-secondary text-xs"
            >
              Ver retiros pendientes ({withdrawalCount})
            </button>
          ) : (
            <span className="cc-status-ok cc-status-ok-text inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold">
              <span className="cc-status-ok-dot h-1.5 w-1.5 rounded-full" />
              Sin fondos reservados
            </span>
          )
        }
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="cc-panel-inset rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Saldo físico
            </p>
            <p className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(cash.physicalBalance)}
            </p>
          </div>

          <div className="cc-panel-inset rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Reservado
            </p>
            <p className="mt-1 text-xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
              {formatCurrency(reservedBalance)}
            </p>
            {reservedBalance > 0 && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Comprometido en retiros pendientes
              </p>
            )}
          </div>

          <div className="cc-panel-inset rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Disponible
            </p>
            <p className="mt-1 text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatCurrency(available)}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-[var(--border)] pt-4 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Turno actual:{" "}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {cash.shiftName}
            </span>
          </span>
          <span>
            Responsable:{" "}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {cash.responsibleName}
            </span>
          </span>
          <span>
            Última actualización:{" "}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {cash.updatedAt}
            </span>
          </span>
        </div>
      </SurfaceCard>

      <SurfaceCard
        title={cashReserve?.name || "Caja 2"}
        subtitle="Colchón en efectivo incluido en Disponible total"
        icon={SystemIcons.savings}
        iconTone="violet"
      >
        <div className="cc-panel-inset rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Saldo físico en respaldo
          </p>
          <p className="mt-1 text-2xl font-extrabold text-violet-700 dark:text-violet-300 tabular-nums">
            {formatCurrency(cashReserve?.balance ?? 0)}
          </p>
        </div>

        <p className="mt-4 border-t border-[var(--border)] pt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Para mover efectivo desde o hacia{" "}
          <strong className="text-slate-700 dark:text-slate-200">Caja 2</strong>{" "}
          (hacia Caja 1 o a un banco), utiliza{" "}
          <strong className="text-slate-700 dark:text-slate-200">
            Fondos del negocio → Traslado interno
          </strong>
          . Se cuenta físicamente en el Corte de caja.
        </p>
      </SurfaceCard>
    </div>
  );
}
