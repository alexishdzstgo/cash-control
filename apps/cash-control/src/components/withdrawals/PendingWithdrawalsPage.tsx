"use client";

import { useMemo, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { OperationDetailsModal } from "@/components/history/OperationDetailsModal";
import { useReceiptPreferences } from "@/components/receipts/ReceiptPreferencesContext";
import { PageHeader } from "@/components/shared/PageHeader";
import { useShift } from "@/components/shifts/ShiftContext";
import { KpiStatCard, SurfaceCard } from "@/components/system";
import {
  Banknote,
  CheckCircle2,
  Eye,
  ListChecks,
} from "@/components/system/icons";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { getPendingWithdrawalReasonLabel } from "@/lib/pendingWithdrawalReasons";
import { buildReceiptData } from "@/lib/receipt";
import { printWithdrawalReceiptPdfInSameTab } from "@/lib/receiptPdf";
import type { Operation } from "@/types/operation";
import { PendingWithdrawalDeliveryDialog } from "./PendingWithdrawalDeliveryDialog";

export function PendingWithdrawalsPage() {
  const { operations, canDeliverPendingWithdrawal } = useBusinessFunds();
  const { currentShift } = useShift();
  const { businessIdentity, preferences: receiptPreferences } =
    useReceiptPreferences();

  const [selectedOperation, setSelectedOperation] = useState<Operation | null>(
    null,
  );

  const [operationToDeliver, setOperationToDeliver] =
    useState<Operation | null>(null);
  const pendingWithdrawals = useMemo(() => {
    return operations
      .filter(
        (operation) =>
          operation.type === "retiro" && operation.status === "pendiente",
      )
      .sort(
        (firstOperation, secondOperation) =>
          new Date(secondOperation.createdAt).getTime() -
          new Date(firstOperation.createdAt).getTime(),
      );
  }, [operations]);

  const pendingAmount = useMemo(() => {
    return pendingWithdrawals.reduce(
      (total, operation) => total + operation.amount,
      0,
    );
  }, [pendingWithdrawals]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Retiros pendientes"
        description="Consulta los retiros apartados en sobres y confirma la entrega física del efectivo."
        className="mb-0"
      />

      <div className="grid gap-4 md:grid-cols-2">
        <KpiStatCard
          label="Retiros pendientes"
          value={String(pendingWithdrawals.length)}
          meta="Operaciones por entregar"
          icon={ListChecks}
          tone="amber"
        />

        <KpiStatCard
          label="Efectivo pendiente"
          value={formatCurrency(pendingAmount)}
          meta="Monto todavía no entregado"
          icon={Banknote}
          tone="violet"
        />
      </div>

      <SurfaceCard
        title="Listado de retiros pendientes"
        subtitle="Verifica el folio bancario y confirma cuando el cliente recoja el efectivo."
        icon={ListChecks}
        iconTone="amber"
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Folio</th>
                <th className="px-4 py-3 text-right">Monto</th>
                <th className="px-4 py-3">Banco</th>
                <th className="px-4 py-3">Motivo</th>
                <th className="px-4 py-3">Registró</th>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {pendingWithdrawals.map((operation) => (
                <tr
                  key={operation.id}
                  className="bg-white transition-colors duration-200 hover:bg-slate-50/70 dark:bg-transparent dark:hover:bg-slate-800/60"
                >
                  <td className="px-4 py-3 font-mono font-medium tabular-nums text-slate-800 dark:text-slate-100">
                    {operation.bankFolio}
                  </td>

                  <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(operation.amount)}
                  </td>

                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {operation.bankFrom}
                  </td>

                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                    {getPendingWithdrawalReasonLabel(operation)}
                  </td>

                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {operation.createdBy}
                  </td>

                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                    {formatDateTime(operation.createdAt)}
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        title="Ver detalle"
                        aria-label={`Ver detalle de la operación ${operation.bankFolio}`}
                        onClick={() => setSelectedOperation(operation)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <Eye aria-hidden="true" className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (canDeliverPendingWithdrawal())
                            setOperationToDeliver(operation);
                        }}
                        disabled={!canDeliverPendingWithdrawal()}
                        className="btn-primary h-9 shrink-0 whitespace-nowrap px-3"
                      >
                        <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                        Confirmar entrega
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {pendingWithdrawals.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-slate-500 dark:text-slate-400"
                  >
                    No hay retiros pendientes de entrega.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      <OperationDetailsModal
        operation={selectedOperation}
        onClose={() => setSelectedOperation(null)}
        onOpenReceipt={(operation) => {
          setSelectedOperation(null);
          printWithdrawalReceiptPdfInSameTab({
            data: buildReceiptData({
              operation,
              responsibleUser: currentShift?.responsibleUserName,
            }),
            businessIdentity,
            preferences: receiptPreferences,
          });
        }}
      />

      <PendingWithdrawalDeliveryDialog
        operation={operationToDeliver}
        onClose={() => setOperationToDeliver(null)}
      />
    </div>
  );
}
