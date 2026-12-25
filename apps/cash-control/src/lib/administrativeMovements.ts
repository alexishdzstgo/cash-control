import type {
  AdministrativeMovementCategory,
  V2AdministrativeMovementItem,
} from "@/lib/api-v2/types";
import type {
  AdministrativeMovement,
  AdministrativeMovementFilters,
  AdministrativeMovementSummary,
  AdministrativeMovementType,
  AdministrativeResource,
} from "@/types/administrativeMovement";
import type {
  BankAccountBalance,
  CashBalance,
  CashReserveBalance,
} from "@/types/balance";

export function pesosToCents(value: number): number {
  return Math.round(value * 100);
}

export function centsToPesos(value: number): number {
  return value / 100;
}

export function parseCurrencyToCents(value: string): number | null {
  const trimmedValue = value.trim();
  if (trimmedValue === "") return null;

  const normalizedValue = trimmedValue.replaceAll(",", "");
  if (!/^\d+(\.\d{1,2})?$/.test(normalizedValue)) return null;

  const numericValue = Number(normalizedValue);
  if (!Number.isFinite(numericValue)) return null;

  return Math.round(numericValue * 100);
}

export function getAdministrativeResources(
  cash: CashBalance,
  banks: BankAccountBalance[],
  cashReserve?: CashReserveBalance | null,
): AdministrativeResource[] {
  const cashReservedCents = pesosToCents(
    cash.reservedOperations.reduce(
      (sum, operation) => sum + operation.amount,
      0,
    ),
  );
  const cashRealCents = pesosToCents(cash.physicalBalance);
  const cash2Cents = cashReserve ? pesosToCents(cashReserve.balance) : 0;

  return [
    {
      id: cash.id || "cash",
      name: cash.name || "Caja 1",
      type: "cash",
      realBalanceCents: cashRealCents,
      reservedCents: cashReservedCents,
      availableCents: cashRealCents - cashReservedCents,
    },
    ...(cashReserve?.id
      ? [
          {
            id: cashReserve.id,
            name: cashReserve.name || "Caja 2",
            type: "cash" as const,
            realBalanceCents: cash2Cents,
            reservedCents: 0,
            availableCents: cash2Cents,
          },
        ]
      : []),
    ...banks
      .filter((bank) => !["unavailable", "inconsistent"].includes(bank.status))
      .map((bank) => {
        const reservedCents = pesosToCents(
          bank.reservedOperations.reduce(
            (sum, operation) => sum + operation.amount,
            0,
          ),
        );
        const realBalanceCents = pesosToCents(bank.realBalance);
        return {
          id: bank.id,
          name: bank.bankName,
          type: "bank" as const,
          realBalanceCents,
          reservedCents,
          availableCents: realBalanceCents - reservedCents,
        };
      }),
  ];
}

export function getAdministrativeMovementsSummary(
  movements: AdministrativeMovement[],
  now = new Date(),
): AdministrativeMovementSummary {
  const today = getDateKey(now.toISOString());
  const movementsToday = movements.filter(
    (movement) => getDateKey(movement.createdAt) === today,
  );
  const nonTransfersToday = movementsToday.filter(
    (movement) => movement.v2Category !== "transfer_internal",
  );
  const incomeTodayCents = sumByType(nonTransfersToday, "income");
  const withdrawalTodayCents = sumByType(nonTransfersToday, "withdrawal");
  const transfersTodayCents = movementsToday
    .filter((movement) => movement.v2Category === "transfer_internal")
    .reduce((sum, movement) => sum + movement.amountCents, 0);
  const expensesTodayCents = movementsToday
    .filter((movement) => movement.v2Category === "expense_out")
    .reduce((sum, movement) => sum + movement.amountCents, 0);

  return {
    incomeTodayCents,
    withdrawalTodayCents,
    transfersTodayCents,
    expensesTodayCents,
    netTodayCents: incomeTodayCents - withdrawalTodayCents,
    movementsToday: movementsToday.length,
  };
}

export function filterAdministrativeMovements(
  movements: AdministrativeMovement[],
  filters: AdministrativeMovementFilters,
): AdministrativeMovement[] {
  const search = filters.search.trim().toLowerCase();

  return movements.filter((movement) => {
    const matchesSearch =
      search === "" ||
      movement.folio?.toLowerCase().includes(search) ||
      movement.explanation?.toLowerCase().includes(search) ||
      movement.resourceName.toLowerCase().includes(search) ||
      movement.originResourceName?.toLowerCase().includes(search) ||
      movement.destinationResourceName?.toLowerCase().includes(search) ||
      movement.createdByUserName.toLowerCase().includes(search);

    const matchesType =
      filters.movementType === "all" ||
      movement.movementType === filters.movementType;
    const matchesCategory =
      !filters.v2Category ||
      filters.v2Category === "all" ||
      movement.v2Category === filters.v2Category;
    const matchesResource =
      filters.resourceId === "all" ||
      movement.resourceId === filters.resourceId ||
      movement.originResourceId === filters.resourceId ||
      movement.destinationResourceId === filters.resourceId;
    const matchesUser =
      filters.userName === "all" ||
      movement.createdByUserName === filters.userName;
    const matchesDate =
      filters.date === "" || getDateKey(movement.createdAt) === filters.date;

    return (
      matchesSearch &&
      matchesType &&
      matchesCategory &&
      matchesResource &&
      matchesUser &&
      matchesDate
    );
  });
}

export function validateAdministrativeWithdrawal({
  movementType,
  resource,
  amountCents,
}: {
  movementType: AdministrativeMovementType;
  resource: AdministrativeResource;
  amountCents: number;
}): string | null {
  if (amountCents <= 0) {
    return "El monto debe ser mayor que cero.";
  }

  if (movementType === "withdrawal" && amountCents > resource.availableCents) {
    return `No hay fondos disponibles suficientes en ${resource.name} para realizar este retiro.`;
  }

  return null;
}

export function applyAdministrativeMovement({
  cash,
  banks,
  movement,
}: {
  cash: CashBalance;
  banks: BankAccountBalance[];
  movement: AdministrativeMovement;
}): { cash: CashBalance; banks: BankAccountBalance[] } {
  const deltaPesos = centsToPesos(
    movement.movementType === "income"
      ? movement.amountCents
      : -movement.amountCents,
  );

  if (movement.resourceType === "cash") {
    return {
      cash: {
        ...cash,
        physicalBalance: cash.physicalBalance + deltaPesos,
        updatedAt: "Ahora",
      },
      banks,
    };
  }

  return {
    cash,
    banks: banks.map((bank) =>
      bank.id === movement.resourceId
        ? { ...bank, realBalance: bank.realBalance + deltaPesos }
        : bank,
    ),
  };
}
type MovementImpact = Pick<
  AdministrativeMovement,
  "resourceId" | "movementType" | "amountCents"
>;
export function calculateAdministrativeCorrectionImpact({
  original,
  corrected,
}: {
  original: MovementImpact;
  corrected: MovementImpact;
}): { resourceId: string; deltaCents: number }[] {
  const impact = (movement: MovementImpact) =>
    movement.movementType === "income"
      ? movement.amountCents
      : -movement.amountCents;
  const deltas = new Map<string, number>();
  deltas.set(original.resourceId, -impact(original));
  deltas.set(
    corrected.resourceId,
    (deltas.get(corrected.resourceId) ?? 0) + impact(corrected),
  );
  return Array.from(deltas, ([resourceId, deltaCents]) => ({
    resourceId,
    deltaCents,
  }));
}
export const ADMINISTRATIVE_CORRECTION_FUNDS_ERROR =
  "No se puede aplicar esta corrección porque dejaría fondos disponibles insuficientes.";
export function previewAdministrativeCorrection({
  resources,
  original,
  corrected,
}: {
  resources: AdministrativeResource[];
  original: MovementImpact;
  corrected: MovementImpact;
}) {
  return calculateAdministrativeCorrectionImpact({ original, corrected }).map(
    ({ resourceId, deltaCents }) => {
      const resource = resources.find((item) => item.id === resourceId);
      return {
        resourceId,
        resourceName: resource?.name ?? resourceId,
        deltaCents,
        realBalanceAfterCents: resource
          ? resource.realBalanceCents + deltaCents
          : NaN,
        availableAfterCents: resource
          ? resource.availableCents + deltaCents
          : NaN,
      };
    },
  );
}
export function applyAdministrativeCorrection({
  cash,
  banks,
  original,
  corrected,
}: {
  cash: CashBalance;
  banks: BankAccountBalance[];
  original: MovementImpact;
  corrected: MovementImpact;
}) {
  const preview = previewAdministrativeCorrection({
    resources: getAdministrativeResources(cash, banks),
    original,
    corrected,
  });
  if (
    !Number.isSafeInteger(corrected.amountCents) ||
    corrected.amountCents <= 0
  ) {
    return {
      cash,
      banks,
      preview,
      error:
        "El monto debe ser mayor que cero y expresarse en centavos válidos.",
    };
  }
  if (preview.some((item) => !Number.isFinite(item.availableAfterCents))) {
    return { cash, banks, preview, error: "Recurso no disponible." };
  }
  if (
    preview.some(
      (item) => item.realBalanceAfterCents < 0 || item.availableAfterCents < 0,
    )
  ) {
    return {
      cash,
      banks,
      preview,
      error: ADMINISTRATIVE_CORRECTION_FUNDS_ERROR,
    };
  }
  const cashImpact = preview.find((item) => item.resourceId === "cash");
  return {
    cash: cashImpact
      ? {
          ...cash,
          physicalBalance: centsToPesos(cashImpact.realBalanceAfterCents),
          updatedAt: "Ahora",
        }
      : cash,
    banks: banks.map((bank) => {
      const impact = preview.find((item) => item.resourceId === bank.id);
      return impact
        ? { ...bank, realBalance: centsToPesos(impact.realBalanceAfterCents) }
        : bank;
    }),
    preview,
    error: null,
  };
}

export function getMovementTypeLabel(type: AdministrativeMovementType): string {
  return type === "income" ? "Ingreso" : "Retiro";
}

export function getV2CategoryLabel(
  category: AdministrativeMovementCategory | undefined,
  fallbackType?: AdministrativeMovementType,
): string {
  switch (category) {
    case "funding_in":
      return "Fondeo";
    case "expense_out":
      return "Gasto operativo";
    case "transfer_internal":
      return "Traslado interno";
    case "owner_capital_injection":
      return "Aportación de capital";
    case "owner_drawing_withdrawal":
      return "Retiro del dueño";
    case "reconciliation_adjustment":
      return "Ajuste de conciliación";
    default:
      return fallbackType ? getMovementTypeLabel(fallbackType) : "Movimiento";
  }
}

export function getV2CategoryAccountingHint(
  category: AdministrativeMovementCategory,
): string {
  switch (category) {
    case "funding_in":
      return "Suma saldo al recurso seleccionado para operar. No se contabiliza como ganancia del día.";
    case "expense_out":
      return "Solo para gastos reales del negocio (luz, renta, internet, insumos): descuenta del saldo y resta en Ganancias y reportes. Si solo vas a mover dinero entre tus bancos o caja, usa Traslado interno.";
    case "transfer_internal":
      return "Mueve dinero entre recursos del negocio (Caja 1 ↔ Caja 2 ↔ Bancos). El total disponible permanece igual.";
    case "owner_capital_injection":
      return "Inyección de capital patrimonial del dueño/co-dueño. Incrementa saldo sin alterar las ganancias del día.";
    case "owner_drawing_withdrawal":
      return "Retiro de utilidades o fondos del dueño/co-dueño fuera de operación. No altera las ganancias del día.";
    case "reconciliation_adjustment":
      return "Ajuste contable originado en una conciliación o auditoría.";
  }
}

export function isV2InflowCategory(
  category: AdministrativeMovementCategory,
  hasDestination = true,
): boolean {
  if (category === "funding_in" || category === "owner_capital_injection") {
    return true;
  }
  if (category === "reconciliation_adjustment") {
    return hasDestination;
  }
  return false;
}

export function mapV2AdministrativeMovement(
  item: V2AdministrativeMovementItem,
): AdministrativeMovement {
  const isTransfer = item.category === "transfer_internal";
  const isInflow = isV2InflowCategory(
    item.category,
    Boolean(item.destinationResourceId),
  );

  const primaryResourceId = isTransfer
    ? (item.originResourceId ?? item.destinationResourceId ?? "")
    : isInflow
      ? (item.destinationResourceId ?? item.originResourceId ?? "")
      : (item.originResourceId ?? item.destinationResourceId ?? "");

  const primaryResourceName = isTransfer
    ? `${item.originResourceName ?? "Origen"} → ${item.destinationResourceName ?? "Destino"}`
    : isInflow
      ? (item.destinationResourceName ?? item.originResourceName ?? "Recurso")
      : (item.originResourceName ?? item.destinationResourceName ?? "Recurso");

  const primaryResourceType = isTransfer
    ? (item.originResourceType ?? "cash")
    : isInflow
      ? (item.destinationResourceType ?? item.originResourceType ?? "cash")
      : (item.originResourceType ?? item.destinationResourceType ?? "cash");

  const balanceBeforeCents = isTransfer
    ? (item.originBalanceBeforeCents ?? 0)
    : isInflow
      ? (item.destinationBalanceBeforeCents ?? 0)
      : (item.originBalanceBeforeCents ?? 0);

  const balanceAfterCents = isTransfer
    ? (item.originBalanceAfterCents ?? 0)
    : isInflow
      ? (item.destinationBalanceAfterCents ?? 0)
      : (item.originBalanceAfterCents ?? 0);

  return {
    id: item.id,
    folio: item.folio,
    v2Category: item.category,
    movementType: isInflow ? "income" : "withdrawal",
    resourceType: primaryResourceType,
    resourceId: primaryResourceId,
    resourceName: primaryResourceName,
    originResourceId: item.originResourceId,
    originResourceName: item.originResourceName,
    originResourceType: item.originResourceType,
    originBalanceBeforeCents: item.originBalanceBeforeCents,
    originBalanceAfterCents: item.originBalanceAfterCents,
    destinationResourceId: item.destinationResourceId,
    destinationResourceName: item.destinationResourceName,
    destinationResourceType: item.destinationResourceType,
    destinationBalanceBeforeCents: item.destinationBalanceBeforeCents,
    destinationBalanceAfterCents: item.destinationBalanceAfterCents,
    amountCents: item.amountCents,
    balanceBeforeCents,
    balanceAfterCents,
    explanation: item.notes ?? undefined,
    createdByUserId: item.operatorMemberId,
    createdByUserName: item.operatorName,
    createdAt: item.createdAt,
    shiftId: item.shiftId ?? undefined,
    status: "active",
    isEdited: false,
  };
}

function sumByType(
  movements: AdministrativeMovement[],
  type: AdministrativeMovementType,
): number {
  return movements
    .filter((movement) => movement.movementType === type)
    .reduce((sum, movement) => sum + movement.amountCents, 0);
}

function getDateKey(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
