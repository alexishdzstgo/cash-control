import { OperationStatusBadge } from "@/components/history/OperationStatusBadge";
import { OperationTypeBadge } from "@/components/history/OperationTypeBadge";
import { SurfaceCard } from "@/components/system";
import { Eye, FilePenLine } from "@/components/system/icons";
import {
  getCorrectionDate,
  getCorrectionReason,
  getCorrectionUser,
  type OperationAuditEvent,
} from "@/lib/audit";
import { formatDateTime } from "@/lib/formatters";

type AuditTableProps = {
  events: OperationAuditEvent[];
  onViewDetails: (event: OperationAuditEvent) => void;
};

export function AuditTable({ events, onViewDetails }: AuditTableProps) {
  return (
    <SurfaceCard
      title="Eventos de auditoría"
      subtitle={`${events.length} ${events.length === 1 ? "evento registrado" : "eventos registrados"}`}
      icon={FilePenLine}
      iconTone="amber"
      noPadding
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Fecha y hora</th>
              <th className="px-4 py-3">Folio</th>
              <th className="px-4 py-3">Operación</th>
              <th className="px-4 py-3">Usuario</th>
              <th className="px-4 py-3">Motivo</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
            {events.map((event) => (
              <tr
                key={event.id}
                className="bg-white transition-colors hover:bg-slate-50/70 dark:bg-transparent dark:hover:bg-slate-800/60"
              >
                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                  {formatDateTime(getCorrectionDate(event))}
                </td>
                <td className="px-4 py-3 font-mono font-medium tabular-nums text-slate-700 dark:text-slate-200">
                  {event.operation.bankFolio}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <OperationTypeBadge type={event.operation.type} />
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        event.kind === "correction"
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-300"
                          : "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                      }`}
                    >
                      {event.kind === "correction"
                        ? "Corrección"
                        : "Aclaración"}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                  {getCorrectionUser(event)}
                </td>
                <td className="max-w-[280px] px-4 py-3 text-slate-600 dark:text-slate-300">
                  <span className="line-clamp-2">
                    {getCorrectionReason(event)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <OperationStatusBadge status={event.operation.status} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      title="Ver detalle"
                      aria-label={`Ver detalle de la operación ${event.operation.bankFolio}`}
                      onClick={() => onViewDetails(event)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <Eye aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {events.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-slate-500 dark:text-slate-400"
                >
                  No se encontraron eventos de auditoría con los filtros
                  actuales.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </SurfaceCard>
  );
}
