import type { Participant } from "@/components/workstation/types";
import type { BankAccountBalance, CashBalance } from "@/types/balance";
import type { CloseShiftInput, Shift, ShiftClosing } from "@/types/shift";
import { computeFinancialTotalsFromBalances } from "./finance";

export function createInitialShift({
  id,
  folio = getNextShiftFolio([]),

  openedAt,
  responsible,
  cash,
  banks,
}: {
  id: string;
  folio?: string;

  openedAt: string;
  responsible: Pick<Participant, "userId" | "userName">;
  cash: CashBalance;
  banks: BankAccountBalance[];
}): Shift {
  const totals = computeFinancialTotalsFromBalances({ cash, banks });
  return {
    id,
    folio,

    status: "open",
    openedAt,
    responsibleUserId: responsible.userId,
    responsibleUserName: responsible.userName,
    openingBalances: {
      cashPhysical: totals.cashPhysical,
      cashReserved: totals.cashReserved,
      banks: banks.map((bank) => ({
        bankId: bank.id,
        bankName: bank.bankName,
        balance: bank.realBalance,
      })),
    },
  };
}

export function getShiftResponsible(participants: Participant[]) {
  return participants.find(
    (participant) =>
      participant.status === "active" &&
      participant.participationType === "responsible",
  );
}

export function canCloseShift(
  shift: Shift | null,
  userId: string | undefined,
  participants: Participant[],
): boolean {
  return Boolean(
    shift?.status === "open" &&
      userId &&
      participants.some(
        (participant) =>
          participant.userId === userId &&
          participant.status === "active" &&
          participant.participationType === "responsible",
      ),
  );
}

export function formatShiftDuration(openedAt: string, endedAt: string): string {
  const minutes = Math.max(
    0,
    Math.floor((Date.parse(endedAt) - Date.parse(openedAt)) / 60000),
  );
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function buildShiftClosing(
  input: CloseShiftInput,
  actor: { userId: string; userName: string },
  closedAt: string,
):
  | { closing: ShiftClosing; error?: never }
  | { closing?: never; error: string } {
  // Los saldos esperados pueden llegar a ser negativos en cuentas bancarias (sobregiro/descuadre);
  // únicamente se exige que sean números finitos.
  const expectedAmounts = [
    input.expectedCashPhysical,
    input.expectedReservedCash,
    ...input.banks.map((bank) => bank.expectedBalance),
  ];
  if (expectedAmounts.some((amount) => !Number.isFinite(amount))) {
    return {
      error:
        "Uno o más saldos esperados del sistema no son numéricos válidos. Recarga la página e inténtalo de nuevo.",
    };
  }

  // Los saldos contados/capturados físicamente deben ser finitos y mayores o iguales a cero.
  if (
    !Number.isFinite(input.countedCashPhysical) ||
    input.countedCashPhysical < 0 ||
    !Number.isFinite(input.countedReservedCash) ||
    input.countedReservedCash < 0
  ) {
    return {
      error:
        "El efectivo físico contado y el dinero apartado deben ser importes válidos mayores o iguales a $0.00.",
    };
  }

  const invalidBank = input.banks.find(
    (bank) => !Number.isFinite(bank.countedBalance) || bank.countedBalance < 0,
  );
  if (invalidBank) {
    return {
      error: `El saldo contado para "${invalidBank.bankName}" no es válido; debe ser un importe mayor o igual a $0.00.`,
    };
  }

  if (input.countedReservedCash > input.countedCashPhysical) {
    return {
      error:
        "El efectivo apartado en sobres no puede ser mayor que el total de efectivo físico contado, ya que el apartado forma parte del efectivo en caja.",
    };
  }
  if (
    new Set(input.banks.map((bank) => bank.bankId)).size !== input.banks.length
  ) {
    return { error: "Un banco no puede aparecer más de una vez en el corte." };
  }
  const round = (amount: number) => Math.round(amount * 100) / 100;
  const banks = input.banks.map((bank) => ({
    ...bank,
    difference: round(bank.countedBalance - bank.expectedBalance),
  }));
  const cashDifference = round(
    input.countedCashPhysical - input.expectedCashPhysical,
  );
  const reservedDifference = round(
    input.countedReservedCash - input.expectedReservedCash,
  );
  // Reserved cash is already included in physical cash; never add its difference twice.
  const totalDifference = round(
    cashDifference + banks.reduce((sum, bank) => sum + bank.difference, 0),
  );
  const differences = [
    cashDifference,
    reservedDifference,
    ...banks.map((bank) => bank.difference),
  ];
  const status = differences.every((difference) => difference === 0)
    ? "balanced"
    : totalDifference < 0
      ? "shortage"
      : totalDifference > 0
        ? "surplus"
        : differences.some((difference) => difference < 0)
          ? "shortage"
          : "surplus";
  return {
    closing: {
      status,
      closedAt,
      closedByUserId: actor.userId,
      closedByUserName: actor.userName,
      expectedCashPhysical: input.expectedCashPhysical,
      countedCashPhysical: input.countedCashPhysical,
      expectedReservedCash: input.expectedReservedCash,
      countedReservedCash: input.countedReservedCash,
      banks,
      totalDifference,
      observations: input.observations?.trim() || undefined,
    },
  };
}
export function getNextShiftFolio(shifts: Pick<Shift, "folio">[]): string {
  const largest = shifts.reduce((max, shift) => {
    const match = /^TUR-(\d+)$/.exec(shift.folio);

    return match ? (BigInt(match[1]) > max ? BigInt(match[1]) : max) : max;
  }, BigInt(0));

  return `TUR-${String(largest + BigInt(1)).padStart(6, "0")}`;
}

export function validateShiftOpening(input: {
  cash: CashBalance;
  banks: BankAccountBalance[];
}): string | null {
  if (!input) return "Los saldos iniciales tienen una estructura inválida.";
  const { cash, banks } = input;
  if (
    !cash ||
    !Array.isArray(cash.reservedOperations) ||
    !Array.isArray(banks) ||
    cash.reservedOperations.some(
      (reserve) => !reserve || typeof reserve !== "object",
    ) ||
    banks.some(
      (bank) =>
        !bank ||
        typeof bank !== "object" ||
        !Array.isArray(bank.reservedOperations) ||
        bank.reservedOperations.some(
          (reserve) => !reserve || typeof reserve !== "object",
        ),
    )
  )
    return "Los saldos iniciales tienen una estructura inválida.";
  if (!Number.isFinite(cash.physicalBalance) || cash.physicalBalance < 0)
    return "El saldo inicial de caja física debe ser un importe finito mayor o igual a $0.00.";

  const invalidCashReserve = cash.reservedOperations.find(
    (reserve) => !Number.isFinite(reserve.amount) || reserve.amount < 0,
  );
  if (invalidCashReserve)
    return "Los retiros pendientes apartados en caja deben tener importes finitos mayores o iguales a $0.00.";

  // En V2 las cuentas bancarias permiten saldos negativos (sobregiro/desfase),
  // por lo que solo se exige que el saldo inicial sea finito para no bloquear la apertura del turno.
  const invalidBankBalance = banks.find(
    (bank) => !Number.isFinite(bank.realBalance),
  );
  if (invalidBankBalance)
    return `El saldo inicial del banco "${invalidBankBalance.bankName}" no es un número válido.`;

  const invalidBankReserve = banks.find((bank) =>
    bank.reservedOperations.some(
      (reserve) => !Number.isFinite(reserve.amount) || reserve.amount < 0,
    ),
  );
  if (invalidBankReserve)
    return `Las reservas pendientes del banco "${invalidBankReserve.bankName}" deben tener importes finitos mayores o iguales a $0.00.`;

  const reserved = cash.reservedOperations.reduce(
    (sum, reserve) => sum + reserve.amount,
    0,
  );

  if (!Number.isFinite(reserved))
    return "El total de efectivo apartado debe ser un importe finito.";

  if (
    new Set(banks.map((bank) => bank.id)).size !== banks.length ||
    banks.some((bank) => typeof bank.id !== "string" || !bank.id.trim())
  )
    return "Los bancos iniciales deben tener identificadores únicos válidos.";

  return null;
}
