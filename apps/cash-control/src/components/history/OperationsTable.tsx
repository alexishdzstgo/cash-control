import { Pagination } from "@/components/shared/Pagination";
import { SurfaceCard } from "@/components/system";
import { SystemIcons } from "@/components/system/icons";
import type { HistoryOperation, Operation } from "@/types/operation";
import { OperationRow } from "./OperationRow";

type OperationsTableProps = {
  operations: HistoryOperation[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onViewDetails: (operation: HistoryOperation) => void;
  canCorrectOperation: (operation: HistoryOperation) => boolean;
  onCorrectOperation: (operation: HistoryOperation) => void;
  onAddClarification: (operation: HistoryOperation) => void;
  canDeliver: boolean;
  onMarkAsDelivered: (operation: HistoryOperation) => void;
  onManageOtherMovement?: (operation: HistoryOperation) => void;
  onManageAdministrativeMovement?: (operation: HistoryOperation) => void;
  onOpenReceipt?: (operation: Operation) => void;
};

export function OperationsTable({
  operations,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onViewDetails,
  canCorrectOperation,
  onCorrectOperation,
  onAddClarification,
  canDeliver,
  onMarkAsDelivered,
  onManageOtherMovement,
  onManageAdministrativeMovement,
  onOpenReceipt,
}: OperationsTableProps) {
  return (
    <SurfaceCard
      title="Operaciones registradas"
      subtitle={`${totalItems} ${totalItems === 1 ? "operación encontrada" : "operaciones encontradas"}`}
      icon={SystemIcons.history}
      iconTone="violet"
      noPadding
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Folio</th>
              <th className="px-4 py-3 text-right">Monto</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Usuario</th>
              <th className="px-4 py-3">Fecha</th>
              <th className="px-4 py-3">Auditoría</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
            {operations.map((operation) => (
              <OperationRow
                key={operation.id}
                operation={operation}
                onViewDetails={onViewDetails}
                canCorrect={canCorrectOperation(operation)}
                onCorrectOperation={onCorrectOperation}
                onAddClarification={onAddClarification}
                canDeliver={canDeliver}
                onMarkAsDelivered={onMarkAsDelivered}
                onManageOtherMovement={onManageOtherMovement}
                onManageAdministrativeMovement={onManageAdministrativeMovement}
                onOpenReceipt={onOpenReceipt}
              />
            ))}

            {operations.length === 0 && (
              <tr>
                <td
                  colSpan={8}
                  className="px-4 py-10 text-center text-slate-500 dark:text-slate-400"
                >
                  No se encontraron operaciones.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        pageSize={pageSize}
        onPageChange={onPageChange}
      />
    </SurfaceCard>
  );
}
