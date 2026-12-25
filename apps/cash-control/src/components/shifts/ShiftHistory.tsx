"use client";

import { useState } from "react";
import {
  CashClosingResult,
  closingResultLabels,
} from "@/components/cash-closing/CashClosingResult";
import { ModalShell } from "@/components/shared/ModalShell";
import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { formatShiftDuration } from "@/lib/shifts";
import type { Shift } from "@/types/shift";

const closingResultVariants = {
  balanced: "success",
  surplus: "info",
  shortage: "error",
} as const;

export function ShiftHistory({ shifts }: { shifts: Shift[] }) {
  const [selectedShift, setSelectedShift] = useState<Shift | null>(null);

  return (
    <SurfaceCard
      title="Historial de turnos"
      subtitle="Jornadas anteriores cerradas y su resultado de corte"
      icon={SystemIcons.history}
      iconTone="neutral"
      noPadding
    >
      {shifts.length === 0 ? (
        <div className="py-12 text-center">
          <div className="mb-3 flex justify-center">
            <IconBadge icon={SystemIcons.history} tone="neutral" size="lg" />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Aún no hay turnos cerrados.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-900/50 dark:text-slate-400">
                <tr>
                  {[
                    "Turno",
                    "Responsable final",
                    "Inicio",
                    "Cierre",
                    "Duración",
                    "Comisiones",
                    "Resultado",
                    "Detalle",
                  ].map((label) => (
                    <th key={label} className="px-4 py-3 first:pl-5 last:pr-5">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {shifts.map((shift) => (
                  <tr
                    key={shift.id}
                    className="text-slate-600 transition-colors hover:bg-slate-50/70 dark:text-slate-300 dark:hover:bg-slate-700/30"
                  >
                    <td className="px-4 py-3.5 pl-5 font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {shift.folio}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-800 dark:text-slate-200">
                      {shift.responsibleUserName || "Sin asignar"}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {formatDateTime(shift.openedAt)}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {shift.closedAt ? formatDateTime(shift.closedAt) : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-xs tabular-nums">
                      {shift.closedAt
                        ? formatShiftDuration(shift.openedAt, shift.closedAt)
                        : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {formatCurrency(
                        shift.closing?.commissions?.total ??
                          shift.commissions?.total ??
                          0,
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {shift.closing ? (
                        <Badge
                          variant={closingResultVariants[shift.closing.status]}
                        >
                          {closingResultLabels[shift.closing.status]}
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-400">
                          Sin corte registrado
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 pr-5">
                      {shift.closing && (
                        <button
                          type="button"
                          className="btn-secondary text-xs"
                          onClick={() => setSelectedShift(shift)}
                        >
                          Ver corte
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 p-4 md:hidden">
            {shifts.map((shift) => (
              <div key={shift.id} className="cc-panel-inset rounded-xl p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                    {shift.folio}
                  </p>
                  <Badge variant="neutral">Cerrado</Badge>
                </div>
                {shift.closing && (
                  <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                    <Badge
                      variant={closingResultVariants[shift.closing.status]}
                    >
                      {closingResultLabels[shift.closing.status]}
                    </Badge>
                    <button
                      type="button"
                      className="btn-secondary text-xs"
                      onClick={() => setSelectedShift(shift)}
                    >
                      Ver corte
                    </button>
                  </div>
                )}
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Responsable:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {shift.responsibleUserName || "Sin asignar"}
                  </strong>
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Inicio: {formatDateTime(shift.openedAt)}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Cierre:{" "}
                  {shift.closedAt ? formatDateTime(shift.closedAt) : "—"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Comisiones del turno:{" "}
                  <strong className="font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                    {formatCurrency(
                      shift.closing?.commissions?.total ??
                        shift.commissions?.total ??
                        0,
                    )}
                  </strong>
                </p>
              </div>
            ))}
          </div>
        </>
      )}
      {selectedShift && (
        <ModalShell
          title={`Corte de ${selectedShift.folio}`}
          onClose={() => setSelectedShift(null)}
          closeOnOverlayClick
          maxWidth="lg"
        >
          <CashClosingResult shift={selectedShift} showHistoryLink={false} />
        </ModalShell>
      )}
    </SurfaceCard>
  );
}
