"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AdministrativeMovementDetailsModal } from "@/components/business-funds/AdministrativeMovementDetailsModal";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { OperationDetailsModal } from "@/components/history/OperationDetailsModal";
import { OperationStatusBadge } from "@/components/history/OperationStatusBadge";
import { OperationTypeBadge } from "@/components/history/OperationTypeBadge";
import {
  IconBadge,
  SurfaceCard,
  SystemIcons,
  type SystemTone,
} from "@/components/system";
import { Activity, ArrowRight, Repeat } from "@/components/system/icons";
import { centsToPesos } from "@/lib/administrativeMovements";
import type { OtherMovementItem } from "@/lib/api-v2/types";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { getOtherMovementBadgeLabel } from "@/lib/otherMovements";
import type { AdministrativeMovement } from "@/types/administrativeMovement";
import type { Operation } from "@/types/operation";

const MAX_RECENT_ACTIVITY = 5;

const operationTypeConfig: Record<
  "deposito" | "retiro",
  { icon: typeof SystemIcons.deposit; tone: SystemTone }
> = {
  deposito: {
    icon: SystemIcons.deposit,
    tone: "blue",
  },
  retiro: {
    icon: SystemIcons.withdrawal,
    tone: "mint",
  },
};

type OperationType = keyof typeof operationTypeConfig;

const fundMovementConfig: Record<
  "income" | "withdrawal",
  {
    icon: typeof SystemIcons.fundsTransfer;
    tone: SystemTone;
    label: string;
    amountPrefix: string;
  }
> = {
  income: {
    icon: SystemIcons.fundsTransfer,
    tone: "violet",
    label: "Fondo agregado",
    amountPrefix: "+",
  },
  withdrawal: {
    icon: SystemIcons.fundsTransfer,
    tone: "amber",
    label: "Fondo retirado",
    amountPrefix: "-",
  },
};

type RecentActivityItem =
  | {
      id: string;
      source: "operation";
      timestamp: string;
      operation: Operation;
    }
  | {
      id: string;
      source: "fund";
      timestamp: string;
      movement: AdministrativeMovement;
    }
  | {
      id: string;
      source: "other";
      timestamp: string;
      other: OtherMovementItem;
    };

export function ActivityFeed() {
  const [selectedOperation, setSelectedOperation] = useState<Operation | null>(
    null,
  );
  const [selectedMovement, setSelectedMovement] =
    useState<AdministrativeMovement | null>(null);
  const { operations, movements, otherMovements } = useBusinessFunds();

  const recentActivity = useMemo(() => {
    const operationItems: RecentActivityItem[] = operations.map(
      (operation) => ({
        id: `operation-${operation.id}`,
        source: "operation",
        timestamp: operation.createdAt,
        operation,
      }),
    );
    const movementItems: RecentActivityItem[] = movements.map((movement) => ({
      id: `fund-${movement.id}`,
      source: "fund",
      timestamp: movement.createdAt,
      movement,
    }));
    const otherItems: RecentActivityItem[] = otherMovements
      .filter((other) => other.status !== "reversed")
      .map((other) => ({
        id: `other-${other.id}`,
        source: "other",
        timestamp: other.createdAt,
        other,
      }));

    return [...operationItems, ...movementItems, ...otherItems]
      .sort(
        (firstItem, secondItem) =>
          new Date(secondItem.timestamp).getTime() -
          new Date(firstItem.timestamp).getTime(),
      )
      .slice(0, MAX_RECENT_ACTIVITY);
  }, [operations, movements, otherMovements]);

  return (
    <SurfaceCard
      title="Actividad reciente"
      subtitle="Últimos movimientos registrados en el negocio"
      icon={Activity}
      iconTone="blue"
      noPadding
      action={
        <Link
          href="/history"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
        >
          Ver historial de operaciones
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      <div className="divide-y divide-[var(--border)]">
        {recentActivity.map((item) =>
          item.source === "operation" ? (
            <OperationActivityRow
              key={item.id}
              operation={item.operation}
              onView={() => setSelectedOperation(item.operation)}
            />
          ) : item.source === "fund" ? (
            <FundActivityRow
              key={item.id}
              movement={item.movement}
              onView={() => setSelectedMovement(item.movement)}
            />
          ) : (
            <OtherActivityRow key={item.id} other={item.other} />
          ),
        )}

        {recentActivity.length === 0 && (
          <div className="px-6 py-12 text-center">
            <div className="mb-3 flex justify-center">
              <IconBadge icon={Activity} tone="neutral" size="lg" />
            </div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              No hay actividad reciente
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Los movimientos registrados aparecerán en esta sección.
            </p>
          </div>
        )}
      </div>

      <OperationDetailsModal
        operation={selectedOperation}
        onClose={() => setSelectedOperation(null)}
      />
      <AdministrativeMovementDetailsModal
        movement={selectedMovement}
        onClose={() => setSelectedMovement(null)}
      />
    </SurfaceCard>
  );
}

function OperationActivityRow({
  operation,
  onView,
}: {
  operation: Operation;
  onView: () => void;
}) {
  const typeConfig = operationTypeConfig[operation.type as OperationType];
  const resourceName =
    operation.type === "deposito"
      ? operation.bankTo
      : (operation.bankFrom ?? "Banco");

  return (
    <article className="group px-5 py-4 transition-colors duration-150 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 sm:px-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <IconBadge icon={typeConfig.icon} tone={typeConfig.tone} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <OperationTypeBadge type={operation.type} />
              <OperationStatusBadge status={operation.status} />

              {operation.isEdited && (
                <span className="cc-status-crit cc-status-crit-text inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                  <SystemIcons.edit className="h-3 w-3" aria-hidden="true" />
                  Editado
                </span>
              )}
            </div>

            <p className="mt-2 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(operation.amount)}
            </p>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>{resourceName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Folio {operation.bankFolio}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatDateTime(operation.createdAt)}</span>
            </div>
          </div>
        </div>

        <ActivityDetailButton onClick={onView} />
      </div>
    </article>
  );
}

function FundActivityRow({
  movement,
  onView,
}: {
  movement: AdministrativeMovement;
  onView: () => void;
}) {
  const typeConfig = fundMovementConfig[movement.movementType];
  const amount = `${typeConfig.amountPrefix}${formatCurrency(
    centsToPesos(movement.amountCents),
  )}`;

  return (
    <article className="group px-5 py-4 transition-colors duration-150 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 sm:px-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <IconBadge icon={typeConfig.icon} tone={typeConfig.tone} size="md" />
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
              {typeConfig.label}
            </span>

            <p className="mt-2 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {amount}
            </p>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>{movement.resourceName}</span>
              {movement.explanation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{movement.explanation}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Registró {movement.createdByUserName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDateTime(movement.createdAt)}</span>
            </div>
          </div>
        </div>

        <ActivityDetailButton onClick={onView} />
      </div>
    </article>
  );
}

function OtherActivityRow({ other }: { other: OtherMovementItem }) {
  const badgeLabel = getOtherMovementBadgeLabel(other.direction);
  return (
    <article className="group px-5 py-4 transition-colors duration-150 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 sm:px-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <IconBadge icon={Repeat} tone="amber" size="md" />
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              {badgeLabel}
            </span>

            <p className="mt-2 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(other.amountPesos)}
            </p>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>{other.resourceName}</span>
              <span aria-hidden="true">·</span>
              <span>{other.reason}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{other.folio}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDateTime(other.createdAt)}</span>
            </div>
          </div>
        </div>

        <Link
          href="/other-movements"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
        >
          Ver en Otros
          <ArrowRight
            className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      </div>
    </article>
  );
}

function ActivityDetailButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
    >
      Ver detalle
      <ArrowRight
        className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </button>
  );
}
