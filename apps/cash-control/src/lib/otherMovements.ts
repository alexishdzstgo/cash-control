import type { OtherMovementDirection } from "@/lib/api-v2/types";

export const VALID_OTHER_MOVEMENT_DIRECTIONS: readonly OtherMovementDirection[] =
  ["bank_in_cash_out", "bank_out_cash_in", "income", "expense"] as const;

export function isValidOtherMovementDirection(
  value: unknown,
): value is OtherMovementDirection {
  return (
    value === "bank_in_cash_out" ||
    value === "bank_out_cash_in" ||
    value === "income" ||
    value === "expense"
  );
}

export function isOtherMovementExchange(
  direction: OtherMovementDirection,
): boolean {
  return direction === "bank_in_cash_out" || direction === "bank_out_cash_in";
}

export function getOtherMovementLabel(
  direction: OtherMovementDirection,
): string {
  switch (direction) {
    case "bank_in_cash_out":
      return "Cobro de tienda por banco";
    case "bank_out_cash_in":
      return "Pago de tienda desde banco";
    case "income":
      return "Ingreso a cuenta";
    case "expense":
      return "Egreso de cuenta";
  }
}

export function getOtherMovementBadgeLabel(
  direction: OtherMovementDirection,
): string {
  switch (direction) {
    case "bank_in_cash_out":
      return "Otro · Cobro tienda";
    case "bank_out_cash_in":
      return "Otro · Pago tienda";
    case "income":
      return "Otro · Ingreso";
    case "expense":
      return "Otro · Egreso";
  }
}

export function getOtherMovementShortImpact(
  direction: OtherMovementDirection,
  resourceName: string,
  counterpartName?: string | null,
): string {
  const cashLabel = counterpartName || "Caja 1";
  switch (direction) {
    case "bank_in_cash_out":
      return `${resourceName} (+) · ${cashLabel} (-)`;
    case "bank_out_cash_in":
      return `${resourceName} (-) · ${cashLabel} (+)`;
    case "income":
      return `${resourceName} (+)`;
    case "expense":
      return `${resourceName} (-)`;
  }
}
