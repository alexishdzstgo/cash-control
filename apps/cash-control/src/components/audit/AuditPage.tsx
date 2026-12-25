"use client";

import { useMemo, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { PageHeader } from "@/components/shared/PageHeader";
import { SurfaceCard } from "@/components/system";
import { ShieldCheck } from "@/components/system/icons";
import {
  type AuditFilters as AuditFilterState,
  filterAuditOperations,
  getAuditSummary,
  type OperationAuditEvent,
} from "@/lib/audit";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type { Operation } from "@/types/operation";
import { AuditDetailsModal } from "./AuditDetailsModal";
import { AuditFilters } from "./AuditFilters";
import { AuditSummaryCards } from "./AuditSummaryCards";
import { AuditTable } from "./AuditTable";

const defaultFilters: AuditFilterState = {
  search: "",
  user: "todos",
  operationType: "todos",
  reason: "todos",
  date: "",
};

type AuditPageProps = {
  operations?: Operation[];
  initialUserFilter?: string;
};

export function AuditPage({ operations, initialUserFilter }: AuditPageProps) {
  const { movements, operations: contextOperations } = useBusinessFunds();
  const auditOperations = operations ?? contextOperations;
  const [filters, setFilters] = useState<AuditFilterState>({
    ...defaultFilters,
    user: initialUserFilter ?? "todos",
  });
  const [selectedEvent, setSelectedEvent] =
    useState<OperationAuditEvent | null>(null);

  const summary = useMemo(
    () => getAuditSummary(auditOperations),
    [auditOperations],
  );
  const filteredOperations = useMemo(
    () => filterAuditOperations(auditOperations, filters),
    [auditOperations, filters],
  );
  const correctedAdministrativeMovements = movements.filter(
    (movement) =>
      movement.isEdited &&
      (filters.user === "todos" || movement.editedByUserName === filters.user),
  );

  return (
    <div>
      <PageHeader
        title="Auditoría"
        description="Consulta las operaciones modificadas durante los turnos."
      />

      <div className="space-y-6">
        <AuditSummaryCards summary={summary} />

        <AuditFilters
          filters={filters}
          users={summary.correctionUsers}
          reasons={summary.correctionReasons}
          operationTypes={summary.operationTypes}
          dates={summary.availableDates}
          onChange={setFilters}
          onClear={() => setFilters(defaultFilters)}
        />

        <AuditTable
          events={filteredOperations}
          onViewDetails={setSelectedEvent}
        />

        {correctedAdministrativeMovements.length > 0 && (
          <SurfaceCard
            title="Movimientos administrativos"
            subtitle="Correcciones de fondos del negocio, separadas de operaciones de cliente."
            icon={ShieldCheck}
            iconTone="violet"
          >
            <div className="space-y-3">
              {correctedAdministrativeMovements.map((movement) => (
                <div
                  key={movement.id}
                  className="cc-panel-inset grid gap-3 rounded-xl border-amber-200 p-4 text-sm dark:border-amber-500/35 md:grid-cols-5"
                >
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                      Tipo
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Movimiento administrativo
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                      Recurso
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {movement.resourceName}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                      Monto
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatCurrency(movement.amountCents / 100)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                      Actor
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {movement.editedByUserName}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                      Fecha
                    </p>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {movement.editedAt
                        ? formatDateTime(movement.editedAt)
                        : "No disponible"}
                    </p>
                  </div>
                  <p className="md:col-span-5 text-slate-600 dark:text-slate-300">
                    Motivo: {movement.editReason ?? "Sin motivo registrado"}
                  </p>
                </div>
              ))}
            </div>
          </SurfaceCard>
        )}
      </div>

      <AuditDetailsModal
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
      />
    </div>
  );
}
