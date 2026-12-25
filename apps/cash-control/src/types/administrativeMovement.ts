import type { AdministrativeMovementCategory } from "@/lib/api-v2/types";

export type AdministrativeMovementType = "income" | "withdrawal";

export type AdministrativeResourceType = "cash" | "bank";

export type AdministrativeMovementStatus = "active" | "corrected";

export type AdministrativeMovement = {
  id: string;
  folio?: string;
  v2Category?: AdministrativeMovementCategory;
  movementType: AdministrativeMovementType;
  resourceType: AdministrativeResourceType;
  resourceId: string;
  resourceName: string;
  originResourceId?: string | null;
  originResourceName?: string | null;
  originResourceType?: AdministrativeResourceType | null;
  originBalanceBeforeCents?: number | null;
  originBalanceAfterCents?: number | null;
  destinationResourceId?: string | null;
  destinationResourceName?: string | null;
  destinationResourceType?: AdministrativeResourceType | null;
  destinationBalanceBeforeCents?: number | null;
  destinationBalanceAfterCents?: number | null;
  amountCents: number;
  balanceBeforeCents: number;
  balanceAfterCents: number;
  explanation?: string;
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
  shiftId?: string;
  status: AdministrativeMovementStatus;
  isEdited: boolean;
  editedAt?: string;
  editedByUserId?: string;
  editedByUserName?: string;
  editReason?: string;
  registeredResourceName?: string;
  correctionBalances?: {
    resourceId: string;
    resourceName: string;
    deltaCents: number;
    realBalanceAfterCents: number;
    availableAfterCents: number;
  }[];
  previousAmountCents?: number;
  previousResourceId?: string;
  previousResourceName?: string;
  previousMovementType?: AdministrativeMovementType;
};

export type AdministrativeResource = {
  id: string;
  name: string;
  type: AdministrativeResourceType;
  availableCents: number;
  realBalanceCents: number;
  reservedCents: number;
};

export type AdministrativeMovementFilters = {
  search: string;
  movementType: "all" | AdministrativeMovementType;
  v2Category?: "all" | AdministrativeMovementCategory;
  resourceId: "all" | string;
  userName: "all" | string;
  date: string;
};

export type AdministrativeMovementSummary = {
  incomeTodayCents: number;
  withdrawalTodayCents: number;
  transfersTodayCents: number;
  expensesTodayCents: number;
  netTodayCents: number;
  movementsToday: number;
};
