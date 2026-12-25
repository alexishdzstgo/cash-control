"use client";

import { useMemo, useRef, useState } from "react";
import { SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileCheck2,
  HelpCircle,
} from "@/components/system/icons";
import type { BankReconciliationSummary } from "@/lib/api-v2/types";
import { formatCurrency, sanitizeCurrencyInputValue } from "@/lib/formatters";
import type { BankClosingStory } from "@/types/cash-closing";

type BankFilterTab = "all" | "pending" | "differences";

type BankReconciliationFormProps = {
  bankStories: BankClosingStory[];
  countedBanks: Record<string, string>;
  bankSummaries?: Record<string, BankReconciliationSummary>;
  expandedBankId?: string | null;
  onCountedBankChange: (bankId: string, value: string) => void;
  onOpenBankReconciliation: (bankId: string) => void;
  onSubmitStep?: () => void;
  disabled?: boolean;
  readOnly?: boolean;
};

export function BankReconciliationForm({
  bankStories,
  countedBanks,
  bankSummaries = {},
  expandedBankId = null,
  onCountedBankChange,
  onOpenBankReconciliation,
  onSubmitStep,
  disabled = false,
  readOnly = false,
}: BankReconciliationFormProps) {
  const [filterTab, setFilterTab] = useState<BankFilterTab>("all");
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const bankRows = useMemo(() => {
    return bankStories.map((bank) => {
      const rawCounted = countedBanks[bank.bankId] ?? "";
      const isCaptured = rawCounted !== "";
      const numericCounted = isCaptured ? Number(rawCounted) : NaN;
      const isValidNumber = isCaptured && !Number.isNaN(numericCounted);
      const difference = isValidNumber
        ? numericCounted - bank.expectedBalance
        : NaN;
      const isExact =
        !Number.isNaN(difference) && Math.round(difference * 100) === 0;
      const hasDiff = !Number.isNaN(difference) && !isExact;
      const summary = bankSummaries[bank.bankId];

      return {
        bank,
        rawCounted,
        isCaptured: isValidNumber,
        difference,
        isExact,
        hasDiff,
        summary,
      };
    });
  }, [bankStories, countedBanks, bankSummaries]);

  const capturedCount = bankRows.filter((r) => r.isCaptured).length;
  const pendingCount = bankRows.length - capturedCount;
  const diffCount = bankRows.filter((r) => r.hasDiff).length;
  const showQuickFilters = bankRows.length >= 4;

  const visibleRows = useMemo(() => {
    if (!showQuickFilters || filterTab === "all") return bankRows;
    if (filterTab === "pending") {
      return bankRows.filter(
        (r) => !r.isCaptured || r.bank.bankId === expandedBankId,
      );
    }
    return bankRows.filter(
      (r) => r.hasDiff || r.bank.bankId === expandedBankId,
    );
  }, [bankRows, filterTab, showQuickFilters, expandedBankId]);

  const handleBankInputEnter = (currentBankId: string) => {
    if (disabled || readOnly) return;

    // Buscar el siguiente banco pendiente (primero hacia abajo, luego desde el inicio)
    const currentIndex = bankRows.findIndex(
      (r) => r.bank.bankId === currentBankId,
    );
    const nextPendingAfter = bankRows
      .slice(currentIndex + 1)
      .find((r) => !r.isCaptured);
    const firstPendingBefore = bankRows
      .slice(0, currentIndex)
      .find((r) => !r.isCaptured);
    const nextTarget = nextPendingAfter ?? firstPendingBefore;

    if (nextTarget) {
      if (filterTab !== "all" && !visibleRows.includes(nextTarget)) {
        setFilterTab("all");
      }
      const el = inputRefs.current[nextTarget.bank.bankId];
      if (el) {
        el.focus();
        el.select();
        return;
      }
    }

    // Si todos los bancos ya están capturados, avanzar al Paso 3
    if (pendingCount === 0 && onSubmitStep) {
      onSubmitStep();
    }
  };

  return (
    <SurfaceCard
      title="Paso 2: Conciliación Bancaria"
      subtitle="Ingresa el saldo real de cada cuenta bancaria o utiliza Auditar banco para revisar y corregir movimientos."
      icon={Building2}
      iconTone="blue"
      action={
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
            pendingCount === 0 && bankRows.length > 0
              ? diffCount > 0
                ? "cc-status-warn cc-status-warn-text"
                : "cc-status-ok cc-status-ok-text"
              : "cc-status-neutral text-slate-600 dark:text-slate-300"
          }`}
        >
          {capturedCount} de {bankRows.length}{" "}
          {bankRows.length === 1 ? "banco capturado" : "bancos capturados"}
        </span>
      }
    >
      {/* Filtros rápidos automáticos cuando existen 4 o más cuentas bancarias */}
      {showQuickFilters && (
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => setFilterTab("all")}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
              filterTab === "all"
                ? "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-sky-300"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
            }`}
          >
            Todos ({bankRows.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab("pending")}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
              filterTab === "pending"
                ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
            }`}
          >
            Pendientes ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab("differences")}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
              filterTab === "differences"
                ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
            }`}
          >
            Con diferencia ({diffCount})
          </button>
        </div>
      )}

      {/* Tabla compacta escalable (1 fila por banco) */}
      {bankRows.length === 0 ? (
        <div className="cc-panel-inset rounded-xl border-dashed p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No hay cuentas bancarias configuradas para este turno.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Banco</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">
                  Saldo en sistema
                </th>
                <th className="px-4 py-3 whitespace-nowrap">
                  Saldo real en app
                </th>
                <th className="px-4 py-3 text-right whitespace-nowrap">
                  Diferencia
                </th>
                <th className="px-4 py-3 text-right whitespace-nowrap">
                  Auditoría
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {visibleRows.map(
                ({
                  bank,
                  rawCounted,
                  isCaptured,
                  difference,
                  isExact,
                  hasDiff,
                  summary,
                }) => {
                  const totalMovs =
                    summary?.totalMovements ??
                    bank.entries.length + bank.outputs.length;
                  const hasMovements = totalMovs > 0;
                  const reviewedMovs = summary?.reviewedMovements ?? 0;
                  const isExpanded = expandedBankId === bank.bankId;

                  return (
                    <tr
                      key={bank.bankId}
                      className={`transition ${
                        isExpanded
                          ? "bg-blue-50/50 dark:bg-blue-500/10"
                          : isExact
                            ? "bg-emerald-50/25 hover:bg-emerald-50/45 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/15"
                            : hasDiff
                              ? "bg-amber-50/30 hover:bg-amber-50/50 dark:bg-amber-500/10 dark:hover:bg-amber-500/15"
                              : "bg-white hover:bg-slate-50/70 dark:bg-transparent dark:hover:bg-slate-800/60"
                      }`}
                    >
                      {/* Banco + estado compacto */}
                      <td
                        className={`px-4 py-3 align-middle ${
                          isExpanded ? "border-l-4 border-l-blue-500" : ""
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {bank.bankName}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-700/70 dark:text-slate-300">
                            {bank.accountName}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {summary ? (
                            <span>
                              {reviewedMovs}/{totalMovs} movs. auditados
                            </span>
                          ) : totalMovs > 0 ? (
                            <span>
                              {totalMovs}{" "}
                              {totalMovs === 1 ? "movimiento" : "movimientos"}{" "}
                              en turno
                            </span>
                          ) : (
                            <span>Sin movimientos en turno</span>
                          )}
                        </div>
                      </td>

                      {/* Saldo en sistema */}
                      <td className="px-4 py-3 text-right align-middle font-semibold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {formatCurrency(bank.expectedBalance)}
                      </td>

                      {/* Input de saldo real */}
                      <td className="px-4 py-3 align-middle">
                        <div className="relative w-40 sm:w-44">
                          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
                            $
                          </span>
                          <input
                            ref={(el) => {
                              inputRefs.current[bank.bankId] = el;
                            }}
                            id={`bank-input-${bank.bankId}`}
                            aria-label={`Saldo real en app de ${bank.bankName}`}
                            type="text"
                            inputMode="decimal"
                            value={rawCounted}
                            onChange={(e) =>
                              onCountedBankChange(
                                bank.bankId,
                                sanitizeCurrencyInputValue(e.target.value),
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleBankInputEnter(bank.bankId);
                              }
                            }}
                            disabled={disabled || readOnly}
                            placeholder="0.00"
                            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-6 text-sm font-semibold text-slate-900 tabular-nums outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-600"
                          />
                        </div>
                      </td>

                      {/* Diferencia */}
                      <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                        {!isCaptured ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500">
                            <HelpCircle className="h-3.5 w-3.5" />
                            Pendiente
                          </span>
                        ) : isExact ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            $0.00
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                              difference < 0
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-blue-700 dark:text-sky-400"
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {difference < 0
                              ? `-${formatCurrency(Math.abs(difference))}`
                              : `+${formatCurrency(difference)}`}
                          </span>
                        )}
                      </td>

                      {/* Botón Auditar banco (abre modal amplio) */}
                      <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (!hasMovements) return;
                            onOpenBankReconciliation(bank.bankId);
                          }}
                          disabled={disabled || !hasMovements}
                          title={
                            !hasMovements
                              ? "Este banco no tiene movimientos registrados en este turno"
                              : `Abrir auditoría de movimientos de ${bank.bankName}`
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition shadow-xs disabled:cursor-not-allowed ${
                            !hasMovements
                              ? "border-slate-200 bg-slate-100 text-slate-400 shadow-none dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-500"
                              : isExpanded
                                ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                                : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:border-blue-300 disabled:opacity-50 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300 dark:hover:bg-blue-500/25"
                          }`}
                        >
                          <FileCheck2 className="h-3.5 w-3.5" />
                          <span>
                            {!hasMovements
                              ? "Sin movimientos"
                              : readOnly
                                ? "Ver movimientos"
                                : "Auditar banco"}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                },
              )}

              {visibleRows.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No hay cuentas bancarias en este filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </SurfaceCard>
  );
}
