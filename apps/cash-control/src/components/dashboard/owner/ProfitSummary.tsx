"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useShift } from "@/components/shifts/ShiftContext";
import { SurfaceCard, SystemIcons } from "@/components/system";
import { ArrowRight } from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import { formatCurrency } from "@/lib/formatters";
import type { Operation } from "@/types/operation";

interface MonthlyReportSnapshot {
  todayCommissionsPesos: number;
  todayOperationsCount: number;
  monthCommissionsPesos: number;
  monthNetProfitPesos: number;
  monthOperationsCount: number;
}

function getLocalTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isBankCommission(operation: Operation): boolean {
  if (operation.commissionLocation === "bank") return true;
  if (operation.commissionLocation === "cash") return false;
  return (
    operation.type === "retiro" &&
    operation.withdrawalCommissionMode === "deposited"
  );
}

export function ProfitSummary() {
  const { operations } = useBusinessFunds();
  const { currentShift } = useShift();
  const [snapshot, setSnapshot] = useState<MonthlyReportSnapshot | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const openShiftId =
    currentShift?.status === "open" ? currentShift.id : undefined;

  useEffect(() => {
    let cancelled = false;

    async function loadMonthSnapshot() {
      setLoadingHistory(true);
      try {
        // Una sola consulta de mes actual (en lugar de 3 reportes paralelos)
        const monthRes = await v2Client.getReportsSummary({ preset: "month" });
        if (cancelled) return;

        if (monthRes.ok && monthRes.data) {
          const todayKey = getLocalTodayKey();
          const todayRow = monthRes.data.dailyBreakdown.find(
            (day) => day.date === todayKey,
          );
          setSnapshot({
            todayCommissionsPesos: (todayRow?.commissionsCents ?? 0) / 100,
            todayOperationsCount: todayRow?.operationsCount ?? 0,
            monthCommissionsPesos:
              monthRes.data.profit.commissionsRevenueCents / 100,
            monthNetProfitPesos: monthRes.data.profit.netProfitCents / 100,
            monthOperationsCount: monthRes.data.operations.totalCount,
          });
        }
      } finally {
        if (!cancelled) {
          setLoadingHistory(false);
        }
      }
    }

    void loadMonthSnapshot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Comisiones estrictamente del turno abierto actual
  const shiftCompletedOperations = openShiftId
    ? operations.filter(
        (operation) =>
          operation.shiftId === openShiftId &&
          (operation.status === "entregado" ||
            operation.status === "completado"),
      )
    : [];

  const totalCommission = shiftCompletedOperations.reduce(
    (sum, operation) => sum + operation.commission,
    0,
  );

  const bankCommissions = shiftCompletedOperations
    .filter((operation) => isBankCommission(operation))
    .reduce((sum, operation) => sum + operation.commission, 0);

  const cashCommissions = shiftCompletedOperations
    .filter((operation) => !isBankCommission(operation))
    .reduce((sum, operation) => sum + operation.commission, 0);

  const depositCommissions = shiftCompletedOperations
    .filter((operation) => operation.type === "deposito")
    .reduce((sum, operation) => sum + operation.commission, 0);

  const withdrawalCommissions = shiftCompletedOperations
    .filter((operation) => operation.type === "retiro")
    .reduce((sum, operation) => sum + operation.commission, 0);

  return (
    <SurfaceCard
      title="Comisiones y ganancias"
      subtitle={
        openShiftId
          ? `Comisiones del turno actual (${currentShift?.folio ?? ""})`
          : "Sin turno abierto · Consulta el acumulado del mes"
      }
      icon={SystemIcons.profit}
      iconTone="mint"
      action={
        <Link
          href="/reports"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
        >
          Ver reportes
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      <p className="amount-secondary text-slate-900 dark:text-white">
        {formatCurrency(totalCommission)}
      </p>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
        {openShiftId
          ? `${shiftCompletedOperations.length} ${shiftCompletedOperations.length === 1 ? "operación completada" : "operaciones completadas"} en el turno`
          : "Abre un turno para acumular comisiones en vivo"}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="cc-panel-inset rounded-xl p-3.5">
          <div className="flex items-center gap-2">
            <SystemIcons.wallet
              className="h-3.5 w-3.5 text-emerald-500"
              aria-hidden="true"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              En Caja 1
            </p>
          </div>
          <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(cashCommissions)}
          </p>
        </div>
        <div className="cc-panel-inset rounded-xl p-3.5">
          <div className="flex items-center gap-2">
            <SystemIcons.bank
              className="h-3.5 w-3.5 text-sky-500"
              aria-hidden="true"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              En bancos
            </p>
          </div>
          <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(bankCommissions)}
          </p>
        </div>
        <div className="cc-panel-inset rounded-xl p-3.5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Comisiones de depósitos
          </p>
          <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(depositCommissions)}
          </p>
        </div>
        <div className="cc-panel-inset rounded-xl p-3.5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Comisiones de retiros
          </p>
          <p className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(withdrawalCommissions)}
          </p>
        </div>
      </div>

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Resumen real (BD)
        </h3>
        <div className="mt-3 space-y-2">
          <div className="cc-panel-inset flex items-center justify-between rounded-xl px-4 py-2.5">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Comisiones de hoy
              </p>
              {snapshot && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {snapshot.todayOperationsCount}{" "}
                  {snapshot.todayOperationsCount === 1
                    ? "operación"
                    : "operaciones"}
                </p>
              )}
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {loadingHistory
                ? "Cargando..."
                : snapshot
                  ? formatCurrency(snapshot.todayCommissionsPesos)
                  : "$0.00"}
            </p>
          </div>

          <div className="cc-panel-inset flex items-center justify-between rounded-xl px-4 py-2.5">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Comisiones del mes
              </p>
              {snapshot && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {snapshot.monthOperationsCount}{" "}
                  {snapshot.monthOperationsCount === 1
                    ? "operación"
                    : "operaciones"}
                </p>
              )}
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {loadingHistory
                ? "Cargando..."
                : snapshot
                  ? formatCurrency(snapshot.monthCommissionsPesos)
                  : "$0.00"}
            </p>
          </div>

          <div className="cc-panel-inset flex items-center justify-between rounded-xl px-4 py-2.5">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Ganancia neta del mes
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Comisiones menos gastos y pérdidas
              </p>
            </div>
            <p
              className={`text-sm font-bold tabular-nums ${
                snapshot && snapshot.monthNetProfitPesos < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {loadingHistory
                ? "Cargando..."
                : snapshot
                  ? `${snapshot.monthNetProfitPesos < 0 ? "-" : ""}${formatCurrency(Math.abs(snapshot.monthNetProfitPesos))}`
                  : "$0.00"}
            </p>
          </div>
        </div>
      </div>
    </SurfaceCard>
  );
}
