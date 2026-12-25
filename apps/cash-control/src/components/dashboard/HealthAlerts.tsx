"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { AlertTriangle, Clock3 } from "@/components/system/icons";
import { formatCurrency } from "@/lib/formatters";

export function HealthAlerts() {
  const { operations } = useBusinessFunds();

  const pendingWithdrawals = operations.filter(
    (operation) =>
      operation.type === "retiro" && operation.status === "pendiente",
  );

  const pendingDeposits = operations.filter(
    (operation) =>
      operation.type === "deposito" && operation.status === "pendiente",
  );

  const pendingWithdrawalsAmount = pendingWithdrawals.reduce(
    (total, operation) => total + operation.amount,
    0,
  );

  const pendingDepositsAmount = pendingDeposits.reduce(
    (total, operation) => total + operation.amount,
    0,
  );

  const operationalAlerts: Array<{ id: string; content: ReactNode }> = [];

  if (pendingWithdrawals.length > 0) {
    operationalAlerts.push({
      id: "pending-withdrawals",
      content: (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Tienes {pendingWithdrawals.length}{" "}
                {pendingWithdrawals.length === 1
                  ? "retiro pendiente"
                  : "retiros pendientes"}
              </p>
              <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
                {formatCurrency(pendingWithdrawalsAmount)} por entregar.
              </p>
            </div>
          </div>
          <Link
            href="/pending-withdrawals"
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#1D4ED8]"
          >
            <Clock3 className="h-4 w-4" />
            Ver retiros pendientes
          </Link>
        </div>
      ),
    });
  }

  if (pendingDeposits.length > 0) {
    operationalAlerts.push({
      id: "pending-deposits",
      content: (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Tienes {pendingDeposits.length}{" "}
                {pendingDeposits.length === 1
                  ? "depósito pendiente"
                  : "depósitos pendientes"}
              </p>
              <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
                {formatCurrency(pendingDepositsAmount)} por confirmar.
              </p>
            </div>
          </div>
        </div>
      ),
    });
  }

  if (operationalAlerts.length === 0) {
    return null;
  }

  return (
    <section className="space-y-4">
      {operationalAlerts.map((alert) => (
        <div key={alert.id} className="cc-surface-card rounded-xl p-5">
          {alert.content}
        </div>
      ))}
    </section>
  );
}
