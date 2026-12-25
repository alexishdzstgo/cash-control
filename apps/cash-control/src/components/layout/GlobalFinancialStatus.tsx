"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useFinancialAlerts } from "@/components/bank-alerts/FinancialAlertsContext";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { ChevronLeft, ChevronRight } from "@/components/system/icons";
import { computeFinancialTotalsFromBalances } from "@/lib/finance";
import { formatCurrency } from "@/lib/formatters";
import { CashPhysicalStatus } from "./CashPhysicalStatus";
import {
  type FinancialAlert,
  FinancialAlertsPopover,
} from "./FinancialAlertsPopover";
import { FinancialStatusItem } from "./FinancialStatusItem";
import { FinancialSummaryPopover } from "./FinancialSummaryPopover";

export function GlobalFinancialStatus() {
  const { cash, cashReserve, banks } = useBusinessFunds();
  const totals = computeFinancialTotalsFromBalances({
    cash,
    banks,
    cash2Balance: cashReserve.balance,
  });
  const { overview } = useFinancialAlerts();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const cashResource = overview.resources.find(
    (resource) => resource.id === "cash",
  );
  const alerts: FinancialAlert[] = overview.alerts.map((alert) => ({
    id: `${alert.resourceId}-${alert.type}`,
    title: alert.resourceName,
    detail: getFinancialAlertDetail(alert),
    severity: alert.severity,
    icon:
      alert.type === "movement_limit_reached" ||
      alert.type === "movement_limit_warning"
        ? "movement"
        : "balance",
  }));

  // Sort: critical first, then warning
  const sortedAlerts = [...alerts].sort((a, b) => {
    if (a.severity === b.severity) return 0;
    return a.severity === "critical" ? -1 : 1;
  });

  const bankItems = overview.resources.filter(
    (resource) => resource.type === "bank",
  );

  const updateScrollIndicators = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const hasBanks = bankItems.length > 0;

  useEffect(() => {
    if (!hasBanks) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    updateScrollIndicators();

    const resizeObserver = new ResizeObserver(() => updateScrollIndicators());
    resizeObserver.observe(el);

    const mutationObserver = new MutationObserver(() =>
      updateScrollIndicators(),
    );
    mutationObserver.observe(el, { childList: true, subtree: true });

    window.addEventListener("resize", updateScrollIndicators);

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", updateScrollIndicators);
    };
  }, [hasBanks, updateScrollIndicators]);

  const handleWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      updateScrollIndicators();
    }
  };

  const scrollByAmount = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction === "right" ? 220 : -220,
      behavior: "smooth",
    });
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      {/* ── Desktop (>=760px en header): Totales y Caja fijos a la izquierda; solo Bancos hacen scroll horizontal ── */}
      <div className="hidden min-w-0 flex-1 items-center gap-2 @[760px]/header:flex">
        <div className="flex shrink-0 items-center gap-2">
          <FinancialStatusItem
            label="Disponible total"
            value={totals.totalAvailable}
            emphasized
          />
          <CashPhysicalStatus
            totals={totals}
            status={cashResource?.status ?? totals.cashBalanceStatus}
          />
        </div>

        {bankItems.length > 0 && (
          <>
            <span
              aria-hidden="true"
              className="h-7 w-px shrink-0 bg-slate-200/90 dark:bg-slate-700/80"
            />
            <div className="relative flex min-w-0 flex-1 items-center">
              {canScrollLeft && (
                <button
                  type="button"
                  onClick={() => scrollByAmount("left")}
                  aria-label="Ver bancos anteriores"
                  className="cc-chrome-control absolute left-0 z-10 flex h-7 w-7 items-center justify-center rounded-full shadow-md"
                >
                  <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                </button>
              )}

              <div
                ref={scrollRef}
                onScroll={updateScrollIndicators}
                onWheel={handleWheelScroll}
                className="scrollbar-hidden -my-2 flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-1 py-2"
              >
                {bankItems.map((bank) => (
                  <FinancialStatusItem
                    key={bank.id}
                    label={bank.name}
                    value={bank.available}
                    status={bank.status}
                  />
                ))}
              </div>

              {canScrollRight && (
                <button
                  type="button"
                  onClick={() => scrollByAmount("right")}
                  aria-label="Ver más bancos"
                  className="cc-chrome-control absolute right-0 z-10 flex h-7 w-7 items-center justify-center rounded-full shadow-md"
                >
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </>
        )}

        <FinancialAlertsPopover alerts={sortedAlerts} />
      </div>

      {/* ── Compacto (<760px en header): Disponible total + Resumen + Alertas compactas ── */}
      <div className="flex min-w-0 items-center gap-2 @[760px]/header:hidden">
        <FinancialStatusItem
          label="Disponible total"
          value={totals.totalAvailable}
          emphasized
        />
        <FinancialSummaryPopover
          totals={totals}
          bankItems={bankItems}
          alerts={sortedAlerts}
        />
        <FinancialAlertsPopover alerts={sortedAlerts} compact />
      </div>
    </div>
  );
}

function getFinancialAlertDetail(
  alert: import("@/lib/financialAlerts").FinancialAlert,
): string {
  if (alert.type === "critical_balance") {
    return `Saldo crítico: ${formatCurrency(alert.available)}`;
  }
  if (alert.type === "low_balance") {
    return `Saldo disponible bajo: ${formatCurrency(alert.available)}`;
  }
  if (alert.type === "movement_limit_reached") {
    return "Límite de movimientos visibles alcanzado";
  }
  return alert.remainingVisibleMovements !== undefined
    ? `${alert.remainingVisibleMovements} movimientos visibles restantes`
    : "Cerca del límite de movimientos";
}
