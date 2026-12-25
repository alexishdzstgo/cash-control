"use client";

import Link from "next/link";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import { ArrowRight } from "@/components/system/icons";
import { formatDateTime } from "@/lib/formatters";

export function AuditSummary() {
  const { operations } = useBusinessFunds();
  const { currentShift } = useShift();
  const openShiftId =
    currentShift?.status === "open" ? currentShift.id : undefined;

  const editedOperations = openShiftId
    ? operations.filter(
        (operation) =>
          operation.isEdited === true && operation.shiftId === openShiftId,
      )
    : [];

  const latestEdit =
    editedOperations.length > 0
      ? [...editedOperations].sort(
          (a, b) =>
            new Date(b.editedAt ?? b.createdAt).getTime() -
            new Date(a.editedAt ?? a.createdAt).getTime(),
        )[0]
      : null;

  const latestReason =
    latestEdit?.corrections?.[0]?.reason ?? latestEdit?.observations;

  return (
    <SurfaceCard
      title="Correcciones del turno"
      subtitle={
        openShiftId
          ? "Operaciones modificadas durante el turno actual"
          : "Sin turno abierto"
      }
      icon={SystemIcons.edit}
      iconTone={editedOperations.length > 0 ? "blue" : "neutral"}
      action={
        <Link
          href="/audit"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
        >
          Ver auditoría
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {editedOperations.length === 0 ? (
        <div className="cc-panel-inset flex items-start gap-3 rounded-xl p-4">
          <IconBadge icon={SystemIcons.edit} tone="neutral" size="md" />
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">
              Sin correcciones
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {openShiftId
                ? "No hay operaciones modificadas registradas en el turno actual."
                : "Las correcciones del próximo turno aparecerán aquí."}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <IconBadge icon={SystemIcons.edit} tone="blue" size="md" />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                {editedOperations.length}
              </span>{" "}
              operación{editedOperations.length === 1 ? "" : "es"} editada
              {editedOperations.length === 1 ? "" : "s"}
            </p>
          </div>

          {latestEdit && (
            <div className="cc-panel-inset mt-4 rounded-xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Última corrección
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                Folio {latestEdit.folio ?? latestEdit.bankFolio} ·{" "}
                {latestEdit.type === "deposito" ? "Depósito" : "Retiro"}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {latestEdit.editedBy ?? latestEdit.createdBy} ·{" "}
                {latestEdit.editedAt
                  ? formatDateTime(latestEdit.editedAt)
                  : formatDateTime(latestEdit.createdAt)}
              </p>
              {latestReason && (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  {latestReason}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </SurfaceCard>
  );
}
