import type { BankAccountBalance } from "@/types/balance";

export type ShiftReconciliationInput = {
  countedCashPhysical: number;
  banks: Array<{ bankId: string; countedBalance: number }>;
};

export function validateShiftReconciliation(
  input: ShiftReconciliationInput,
  banks: BankAccountBalance[],
): string | null {
  if (
    !Number.isFinite(input.countedCashPhysical) ||
    input.countedCashPhysical < 0
  ) {
    return "El efectivo físico contado debe ser un importe numérico válido mayor o igual a $0.00.";
  }

  const invalidBankEntry = input.banks.find(
    (bank) => !Number.isFinite(bank.countedBalance) || bank.countedBalance < 0,
  );
  if (invalidBankEntry) {
    const matchedBank = banks.find((b) => b.id === invalidBankEntry.bankId);
    const label = matchedBank?.bankName ?? invalidBankEntry.bankId;
    return `El saldo contado para "${label}" debe ser un importe numérico válido mayor o igual a $0.00.`;
  }

  const ids = new Set(input.banks.map((bank) => bank.bankId));
  if (ids.size !== input.banks.length) {
    return "Se detectó una cuenta bancaria duplicada en el conteo del corte. Recarga la página e inténtalo de nuevo.";
  }

  const missingBanks = banks.filter((bank) => !ids.has(bank.id));
  if (missingBanks.length > 0) {
    const names = missingBanks.map((bank) => bank.bankName).join(", ");
    return `Falta incluir en el conteo las cuentas bancarias activas: ${names}. Recarga la página para actualizar la lista.`;
  }

  if (input.banks.length !== banks.length) {
    return "El conteo incluye cuentas bancarias que ya no están activas en el sistema. Recarga la página para sincronizar los bancos antes de cerrar.";
  }

  return null;
}
