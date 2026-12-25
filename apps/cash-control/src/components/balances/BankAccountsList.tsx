import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import { Eye, EyeOff, Pencil, Trash2 } from "@/components/system/icons";
import { formatCurrency } from "@/lib/formatters";
import type { BalanceStatus, BankAccountBalance } from "@/types/balance";

type BankAccountsListProps = {
  accounts: BankAccountBalance[];
  onViewReserved: (account: BankAccountBalance) => void;
  onEdit: (account: BankAccountBalance) => void;
  onToggleStatus: (account: BankAccountBalance) => void;
  onDelete: (account: BankAccountBalance) => void;
};

const statusConfig: Record<
  BalanceStatus,
  { label: string; dotClass: string; pillClass: string }
> = {
  available: {
    label: "Activa",
    dotClass: "cc-status-ok-dot",
    pillClass: "cc-status-ok cc-status-ok-text",
  },
  low: {
    label: "Saldo bajo",
    dotClass: "cc-status-warn-dot",
    pillClass: "cc-status-warn cc-status-warn-text",
  },
  unavailable: {
    label: "Inactiva",
    dotClass: "cc-status-crit-dot",
    pillClass: "cc-status-crit cc-status-crit-text",
  },
  inconsistent: {
    label: "Revisión requerida",
    dotClass: "cc-status-warn-dot",
    pillClass: "cc-status-warn cc-status-warn-text",
  },
};

export function BankAccountsList({
  accounts,
  onViewReserved,
  onEdit,
  onToggleStatus,
  onDelete,
}: BankAccountsListProps) {
  if (accounts.length === 0) {
    return (
      <SurfaceCard
        title="Cuentas bancarias"
        subtitle="Consulta el saldo real, reservado y disponible de cada cuenta"
        icon={SystemIcons.bank}
        iconTone="blue"
      >
        <div className="py-6 text-center">
          <div className="mb-3 flex justify-center">
            <IconBadge icon={SystemIcons.bank} tone="neutral" size="lg" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Sin cuentas
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            No hay cuentas bancarias disponibles. Agrega una cuenta para operar.
          </p>
        </div>
      </SurfaceCard>
    );
  }

  return (
    <SurfaceCard
      title="Cuentas bancarias"
      subtitle="Consulta el saldo real, reservado y disponible. Las cuentas con historial solo pueden editarse o desactivarse para conservar la auditoría."
      icon={SystemIcons.bank}
      iconTone="blue"
      noPadding
    >
      {/* Desktop Table View */}
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--border)] bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/50 dark:text-slate-400">
            <tr>
              <th className="px-5 py-3.5">Banco</th>
              <th className="px-4 py-3.5">Cuenta</th>
              <th className="px-4 py-3.5 text-right">Saldo real</th>
              <th className="px-4 py-3.5 text-right">Reservado</th>
              <th className="px-4 py-3.5 text-right">Disponible</th>
              <th className="w-32 px-4 py-3.5 text-center">Estado</th>
              <th className="px-5 py-3.5 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {accounts.map((account) => {
              const reservedBalance = account.reservedOperations.reduce(
                (sum, op) => sum + op.amount,
                0,
              );
              const availableBalance = account.realBalance - reservedBalance;
              const status = statusConfig[account.status];

              return (
                <tr
                  key={account.id}
                  className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-700/30"
                >
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <IconBadge
                        icon={SystemIcons.bank}
                        tone={
                          account.status === "unavailable"
                            ? "neutral"
                            : availableBalance <= 0
                              ? "rose"
                              : "blue"
                        }
                        size="md"
                      />
                      <span className="font-bold text-slate-900 dark:text-white">
                        {account.bankName}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                    {account.accountName}
                  </td>
                  <td className="px-4 py-4 text-right font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(account.realBalance)}
                  </td>
                  <td className="px-4 py-4 text-right">
                    <div className="flex flex-col items-end">
                      <span className="font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                        {formatCurrency(reservedBalance)}
                      </span>
                      {reservedBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => onViewReserved(account)}
                          className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 dark:text-sky-400"
                        >
                          <Eye className="h-3 w-3" />
                          Ver pendientes
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-4 text-right">
                    <span
                      className={`font-extrabold tabular-nums ${
                        availableBalance <= 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {formatCurrency(availableBalance)}
                    </span>
                  </td>
                  <td className="w-32 px-4 py-4 text-center">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${status.pillClass}`}
                    >
                      <span
                        className={`inline-block h-1.5 w-1.5 rounded-full ${status.dotClass}`}
                        aria-hidden="true"
                      />
                      {status.label}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEdit(account)}
                        className="btn-icon"
                        aria-label={`Editar ${account.bankName}`}
                        title="Editar cuenta"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleStatus(account)}
                        className="btn-icon"
                        aria-label={`Activar o desactivar ${account.bankName}`}
                        title={
                          account.status === "available"
                            ? "Desactivar cuenta"
                            : "Activar cuenta"
                        }
                      >
                        {account.status === "available" ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                      {account.canDelete && (
                        <button
                          type="button"
                          onClick={() => onDelete(account)}
                          className="inline-flex items-center justify-center rounded-lg p-2 text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-500/15"
                          aria-label={`Eliminar ${account.bankName}`}
                          title="Eliminar cuenta sin movimientos"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile View */}
      <div className="divide-y divide-[var(--border)] lg:hidden">
        {accounts.map((account) => {
          const reservedBalance = account.reservedOperations.reduce(
            (sum, op) => sum + op.amount,
            0,
          );
          const availableBalance = account.realBalance - reservedBalance;
          const status = statusConfig[account.status];

          return (
            <div
              key={account.id}
              className="p-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-700/30 sm:p-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <IconBadge
                    icon={SystemIcons.bank}
                    tone={
                      account.status === "unavailable"
                        ? "neutral"
                        : availableBalance <= 0
                          ? "rose"
                          : "blue"
                    }
                    size="md"
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {account.bankName}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${status.pillClass}`}
                      >
                        <span
                          className={`inline-block h-1.5 w-1.5 rounded-full ${status.dotClass}`}
                          aria-hidden="true"
                        />
                        {status.label}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {account.accountName}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEdit(account)}
                    className="btn-icon"
                    aria-label={`Editar ${account.bankName}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleStatus(account)}
                    className="btn-icon"
                    aria-label={`Activar o desactivar ${account.bankName}`}
                  >
                    {account.status === "available" ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                  {account.canDelete && (
                    <button
                      type="button"
                      onClick={() => onDelete(account)}
                      className="inline-flex items-center justify-center rounded-lg p-2 text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15"
                      aria-label={`Eliminar ${account.bankName}`}
                      title="Eliminar cuenta sin movimientos"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <div className="cc-panel-inset rounded-xl p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Real
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {formatCurrency(account.realBalance)}
                  </p>
                </div>
                <div className="cc-panel-inset rounded-xl p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Reservado
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatCurrency(reservedBalance)}
                  </p>
                </div>
                <div className="cc-panel-inset rounded-xl p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Disponible
                  </p>
                  <p
                    className={`mt-1 text-sm font-extrabold tabular-nums ${
                      availableBalance <= 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {formatCurrency(availableBalance)}
                  </p>
                </div>
              </div>

              {reservedBalance > 0 && (
                <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                      {account.reservedOperations.length}
                    </span>{" "}
                    pendientes
                  </p>
                  <button
                    type="button"
                    onClick={() => onViewReserved(account)}
                    className="btn-secondary text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Ver
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </SurfaceCard>
  );
}
