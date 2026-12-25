import { KpiStatCard, SystemIcons } from "@/components/system";
import { formatCurrency } from "@/lib/formatters";
import type { BankAccountBalance, CashBalance } from "@/types/balance";

function computeTotals(
  cash: CashBalance,
  banks: BankAccountBalance[],
  cash2Balance = 0,
) {
  const totalCashPhysical = cash.physicalBalance + cash2Balance;
  const totalCashReserved = cash.reservedOperations.reduce(
    (sum, op) => sum + op.amount,
    0,
  );
  const totalBankReal = banks.reduce((sum, b) => sum + b.realBalance, 0);
  const totalBankReserved = banks.reduce(
    (sum, b) =>
      sum + b.reservedOperations.reduce((ops, op) => ops + op.amount, 0),
    0,
  );
  const totalControlled = totalCashPhysical + totalBankReal;
  const totalReserved = totalCashReserved + totalBankReserved;
  const totalAvailable = totalControlled - totalReserved;
  return { totalControlled, totalReserved, totalAvailable };
}

type BalanceSummaryProps = {
  cash: CashBalance;
  cash2Balance?: number;
  banks: BankAccountBalance[];
};

export function BalanceSummary({
  cash,
  cash2Balance = 0,
  banks,
}: BalanceSummaryProps) {
  const { totalControlled, totalReserved, totalAvailable } = computeTotals(
    cash,
    banks,
    cash2Balance,
  );

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <KpiStatCard
        label="Disponible para operar"
        value={formatCurrency(totalAvailable)}
        meta="Caja 1 + Caja 2 + bancos sin comprometer"
        metaTone="mint"
        icon={SystemIcons.wallet}
        tone="mint"
      />

      <KpiStatCard
        label="Total controlado"
        value={formatCurrency(totalControlled)}
        meta={`Caja 1 + Caja 2 + ${banks.length} ${banks.length === 1 ? "banco activo" : "bancos activos"}`}
        metaTone="blue"
        icon={SystemIcons.bank}
        tone="blue"
      />

      <KpiStatCard
        label="Fondos reservados"
        value={formatCurrency(totalReserved)}
        meta="Comprometido en retiros pendientes"
        metaTone="amber"
        icon={SystemIcons.reserved}
        tone="amber"
      />
    </div>
  );
}
