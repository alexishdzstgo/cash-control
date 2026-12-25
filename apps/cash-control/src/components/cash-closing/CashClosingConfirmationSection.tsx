"use client";

import type { ChangeEvent } from "react";
import { useId, useState } from "react";
import { ModalShell } from "@/components/shared/ModalShell";
import { IconBadge, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  ClipboardCheck,
  Loader2,
  UserCheck,
  UserX,
} from "@/components/system/icons";
import type { BankReconciliationSummary } from "@/lib/api-v2/types";
import { formatCurrency } from "@/lib/formatters";
import type { BankClosingStory } from "@/types/cash-closing";

type MissingStepItem = {
  label: string;
  step: 1 | 2 | 3;
};

type CashClosingConfirmationSectionProps = {
  expectedCash: number;
  countedCash: number;
  cashDifference: number;
  expectedCash2?: number;
  countedCash2?: number;
  cash2Difference?: number;
  bankStories: BankClosingStory[];
  countedBanks: Record<string, string>;
  bankSummaries?: Record<string, BankReconciliationSummary>;
  observations: string;
  onObservationsChange: (value: string) => void;
  canConfirm: boolean;
  hasActiveParticipation?: boolean;
  isReadOnlySupport?: boolean;
  responsibleName?: string;
  missingItems?: MissingStepItem[];
  onGoToStep?: (step: 1 | 2 | 3) => void;
  isActivatingParticipation?: boolean;
  onActivateParticipation?: () => Promise<void>;
  isSubmitting: boolean;
  closeError?: string | null;
  onConfirm: (observations: string) => Promise<boolean> | boolean;
};

export function CashClosingConfirmationSection({
  expectedCash,
  countedCash,
  cashDifference,
  expectedCash2 = 0,
  countedCash2 = 0,
  cash2Difference = 0,
  bankStories,
  countedBanks,
  bankSummaries = {},
  observations,
  onObservationsChange,
  canConfirm,
  hasActiveParticipation = true,
  isReadOnlySupport = false,
  responsibleName,
  missingItems = [],
  onGoToStep,
  isActivatingParticipation = false,
  onActivateParticipation,
  isSubmitting,
  closeError = null,
  onConfirm,
}: CashClosingConfirmationSectionProps) {
  const obsInputId = useId();
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const bankDifferences = bankStories.map((bank) => {
    const rawVal = countedBanks[bank.bankId] ?? "";
    const counted = rawVal === "" ? NaN : Number(rawVal);
    const diff = Number.isNaN(counted) ? NaN : counted - bank.expectedBalance;
    const summary = bankSummaries[bank.bankId];
    return {
      bankId: bank.bankId,
      bankName: bank.bankName,
      expected: bank.expectedBalance,
      counted,
      diff,
      isPending: Number.isNaN(counted),
      summary,
    };
  });

  const hasPendingBanks = bankDifferences.some((b) => b.isPending);
  const isCash1Pending = Number.isNaN(countedCash);
  const isCash2Pending = Number.isNaN(countedCash2);
  const isCashPending = isCash1Pending || isCash2Pending;

  const hasCash1Diff =
    !isCash1Pending && Math.round(cashDifference * 100) !== 0;
  const hasCash2Diff =
    !isCash2Pending && Math.round(cash2Difference * 100) !== 0;
  const hasCashDiff = hasCash1Diff || hasCash2Diff;
  const hasBankDiff = bankDifferences.some(
    (b) => !b.isPending && Math.round(b.diff * 100) !== 0,
  );
  const hasAnyDifference = hasCashDiff || hasBankDiff;

  const hasIncompleteBankReview = bankDifferences.some(
    (b) => b.summary && b.summary.status === "incomplete",
  );

  const requiresObservations = hasAnyDifference && !observations.trim();

  function handleTriggerConfirm() {
    if (
      requiresObservations ||
      isSubmitting ||
      !canConfirm ||
      !hasActiveParticipation
    )
      return;
    setShowConfirmModal(true);
  }

  async function handleModalConfirm() {
    if (isSubmitting) return;
    const confirmed = await onConfirm(observations);
    if (confirmed) {
      setShowConfirmModal(false);
    }
  }

  return (
    <SurfaceCard
      title="Paso 3: Resumen Final y Cierre del Turno"
      subtitle="Revisa los saldos consolidados de efectivo y bancos antes de cerrar el turno definitivamente."
      icon={ClipboardCheck}
      iconTone="violet"
    >
      {/* Tabla comparativa de resultados */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Fondo</th>
              <th className="px-4 py-3 text-right">En sistema</th>
              <th className="px-4 py-3 text-right">Real contado</th>
              <th className="px-4 py-3 text-right">Diferencia</th>
              <th className="px-4 py-3 text-center">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
            {/* Fila de Caja 1 */}
            <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
              <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                Caja 1 (Operativa)
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                {formatCurrency(expectedCash)}
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-slate-900 dark:text-white font-semibold">
                {!isCash1Pending ? formatCurrency(countedCash) : "—"}
              </td>
              <td className="px-4 py-3 text-right tabular-nums font-bold">
                {isCash1Pending ? (
                  <span className="text-slate-400 dark:text-slate-500 font-normal">
                    Sin capturar
                  </span>
                ) : cashDifference === 0 ? (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    $0.00
                  </span>
                ) : cashDifference < 0 ? (
                  <span className="text-rose-600 dark:text-rose-400">
                    &minus;{formatCurrency(Math.abs(cashDifference))}
                  </span>
                ) : (
                  <span className="text-blue-700 dark:text-sky-400">
                    +{formatCurrency(cashDifference)}
                  </span>
                )}
              </td>
              <td className="px-4 py-3 text-center">
                {isCash1Pending ? (
                  <span className="cc-status-neutral rounded-full px-2.5 py-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    Pendiente
                  </span>
                ) : cashDifference === 0 ? (
                  <span className="cc-status-ok cc-status-ok-text rounded-full px-2.5 py-0.5 text-xs font-semibold">
                    Exacto
                  </span>
                ) : (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      cashDifference < 0
                        ? "cc-status-crit cc-status-crit-text"
                        : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-300"
                    }`}
                  >
                    {cashDifference < 0 ? "Faltante" : "Sobrante"}
                  </span>
                )}
              </td>
            </tr>

            {/* Fila de Caja 2 */}
            <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
              <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                Caja 2 (Colchón)
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                {formatCurrency(expectedCash2)}
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-slate-900 dark:text-white font-semibold">
                {!isCash2Pending ? formatCurrency(countedCash2) : "—"}
              </td>
              <td className="px-4 py-3 text-right tabular-nums font-bold">
                {isCash2Pending ? (
                  <span className="text-slate-400 dark:text-slate-500 font-normal">
                    Sin capturar
                  </span>
                ) : cash2Difference === 0 ? (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    $0.00
                  </span>
                ) : cash2Difference < 0 ? (
                  <span className="text-rose-600 dark:text-rose-400">
                    &minus;{formatCurrency(Math.abs(cash2Difference))}
                  </span>
                ) : (
                  <span className="text-blue-700 dark:text-sky-400">
                    +{formatCurrency(cash2Difference)}
                  </span>
                )}
              </td>
              <td className="px-4 py-3 text-center">
                {isCash2Pending ? (
                  <span className="cc-status-neutral rounded-full px-2.5 py-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    Pendiente
                  </span>
                ) : cash2Difference === 0 ? (
                  <span className="cc-status-ok cc-status-ok-text rounded-full px-2.5 py-0.5 text-xs font-semibold">
                    Exacto
                  </span>
                ) : (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      cash2Difference < 0
                        ? "cc-status-crit cc-status-crit-text"
                        : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-300"
                    }`}
                  >
                    {cash2Difference < 0 ? "Faltante" : "Sobrante"}
                  </span>
                )}
              </td>
            </tr>

            {/* Filas de bancos */}
            {bankDifferences.map((b) => (
              <tr
                key={b.bankId}
                className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50"
              >
                <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                  <div className="flex flex-col">
                    <span>{b.bankName}</span>
                    {b.summary && (
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        {b.summary.reviewedMovements} de{" "}
                        {b.summary.totalMovements} movs. auditados
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                  {formatCurrency(b.expected)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-900 dark:text-white font-semibold">
                  {!b.isPending ? formatCurrency(b.counted) : "—"}
                </td>
                <td className="px-4 py-3 text-right tabular-nums font-bold">
                  {b.isPending ? (
                    <span className="text-slate-400 dark:text-slate-500 font-normal">
                      Sin capturar
                    </span>
                  ) : b.diff === 0 ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      $0.00
                    </span>
                  ) : b.diff < 0 ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      &minus;{formatCurrency(Math.abs(b.diff))}
                    </span>
                  ) : (
                    <span className="text-blue-700 dark:text-sky-400">
                      +{formatCurrency(b.diff)}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-center">
                  {b.summary?.status === "reconciled" ? (
                    <span className="cc-status-ok cc-status-ok-text rounded-full px-2.5 py-0.5 text-xs font-semibold">
                      Conciliado
                    </span>
                  ) : b.summary?.status === "reviewed_with_differences" ? (
                    <span className="cc-status-warn cc-status-warn-text rounded-full px-2.5 py-0.5 text-xs font-semibold">
                      Rev. con dif.
                    </span>
                  ) : b.isPending ? (
                    <span className="cc-status-neutral rounded-full px-2.5 py-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                      Pendiente
                    </span>
                  ) : b.diff === 0 ? (
                    <span className="cc-status-ok cc-status-ok-text rounded-full px-2.5 py-0.5 text-xs font-semibold">
                      Exacto
                    </span>
                  ) : (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        b.diff < 0
                          ? "cc-status-crit cc-status-crit-text"
                          : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-300"
                      }`}
                    >
                      {b.diff < 0 ? "Diferencia (-)" : "Diferencia (+)"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50/80 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white">
            <tr>
              <td className="px-4 py-3">Total bajo custodia</td>
              <td className="px-4 py-3 text-right tabular-nums">
                {formatCurrency(
                  expectedCash +
                    expectedCash2 +
                    bankDifferences.reduce((acc, b) => acc + b.expected, 0),
                )}
              </td>
              <td className="px-4 py-3 text-right tabular-nums">
                {!isCashPending && !hasPendingBanks
                  ? formatCurrency(
                      countedCash +
                        countedCash2 +
                        bankDifferences.reduce((acc, b) => acc + b.counted, 0),
                    )
                  : "—"}
              </td>
              <td className="px-4 py-3 text-right tabular-nums">
                {!isCashPending && !hasPendingBanks
                  ? (() => {
                      const netDiff =
                        cashDifference +
                        cash2Difference +
                        bankDifferences.reduce((acc, b) => acc + b.diff, 0);
                      return Math.round(netDiff * 100) === 0 ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          $0.00
                        </span>
                      ) : netDiff < 0 ? (
                        <span className="text-rose-600 dark:text-rose-400">
                          &minus;{formatCurrency(Math.abs(netDiff))}
                        </span>
                      ) : (
                        <span className="text-blue-700 dark:text-sky-400">
                          +{formatCurrency(netDiff)}
                        </span>
                      );
                    })()
                  : "—"}
              </td>
              <td className="px-4 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isCashPending || hasPendingBanks
                  ? "Incompleto"
                  : hasAnyDifference
                    ? "Con diferencias"
                    : "Cuadrado"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Guía clara de qué falta completar antes de cerrar */}
      {missingItems.length > 0 && (
        <div className="cc-panel-inset mt-4 rounded-xl border-amber-200 p-4 dark:border-amber-500/35">
          <p className="text-xs font-bold text-amber-900 dark:text-amber-300">
            Antes de confirmar el corte, completa lo siguiente:
          </p>
          <ul className="mt-2 space-y-1.5">
            {missingItems.map((item) => (
              <li
                key={`${item.step}-${item.label}`}
                className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
              >
                <span>&bull; {item.label}</span>
                {onGoToStep && item.step !== 3 && (
                  <button
                    type="button"
                    onClick={() => onGoToStep(item.step)}
                    className="font-bold text-blue-600 hover:underline dark:text-sky-400"
                  >
                    Ir al Paso {item.step} &rarr;
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Alerta de conciliación bancaria incompleta */}
      {hasIncompleteBankReview && (
        <div className="cc-panel-inset mt-4 rounded-xl border-blue-200 p-4 dark:border-sky-500/35">
          <div className="flex items-start gap-3">
            <IconBadge icon={AlertTriangle} tone="blue" size="sm" />
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-bold text-blue-900 dark:text-sky-300">
                Nota informativa: Conciliación bancaria con movimientos
                pendientes
              </p>
              <p>
                Una o más cuentas bancarias tienen movimientos pendientes de
                auditar en el turno. Puedes abrir &quot;Auditar banco&quot; para
                completar la revisión.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Alerta de diferencias si hay descuadres */}
      {hasAnyDifference && (
        <div className="cc-panel-inset mt-4 rounded-xl border-amber-200 p-4 dark:border-amber-500/35">
          <div className="flex items-start gap-3">
            <IconBadge icon={AlertTriangle} tone="amber" size="sm" />
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-bold text-amber-900 dark:text-amber-300">
                Se detectaron diferencias en el corte
              </p>
              <p>
                Al cerrar el turno, el sistema ajustará los saldos al dinero
                real contado y dejará registrada la diferencia para seguimiento
                y revisión del dueño.
              </p>
              <p className="font-semibold text-slate-900 dark:text-white">
                Escribe una breve observación explicando el motivo para poder
                confirmar.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Campo de observaciones obligatorias en caso de descuadre */}
      <div className="mt-4 space-y-1.5">
        <label
          htmlFor={obsInputId}
          className="block text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          Observaciones del corte{" "}
          {hasAnyDifference && (
            <span className="text-rose-600 dark:text-rose-400 font-bold">
              (Obligatorio por diferencias detectadas)
            </span>
          )}
        </label>
        <textarea
          id={obsInputId}
          rows={3}
          value={observations}
          disabled={isSubmitting || isReadOnlySupport}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
            onObservationsChange(e.target.value)
          }
          placeholder="Describe la causa de cualquier diferencia detectada o notas pertinentes para la auditoría..."
          className={`w-full rounded-xl border p-3 text-sm text-slate-900 outline-none transition focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 dark:text-white dark:placeholder:text-slate-500 ${
            requiresObservations
              ? "border-rose-300 bg-rose-50/30 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-500/50 dark:bg-slate-900"
              : "border-slate-200 bg-white focus:border-blue-500 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900"
          }`}
        />
        {requiresObservations && (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
            Debes ingresar una observación para poder confirmar el corte con
            diferencias.
          </p>
        )}
      </div>

      {/* Alerta de participación inactiva */}
      {!hasActiveParticipation && (
        <div className="cc-panel-inset mt-4 rounded-xl border-amber-300/80 p-4 dark:border-amber-500/35">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <IconBadge icon={UserX} tone="amber" size="sm" />
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                <p className="font-bold text-sm text-amber-900 dark:text-amber-300">
                  Participación inactiva en el turno
                </p>
                <p>
                  Debes tener una participación activa en el turno para poder
                  confirmar el corte de caja.
                </p>
              </div>
            </div>
            {onActivateParticipation && (
              <button
                type="button"
                onClick={() => void onActivateParticipation()}
                disabled={isActivatingParticipation}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition disabled:opacity-60 shadow-sm shrink-0"
              >
                {isActivatingParticipation ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Activando...
                  </>
                ) : (
                  <>
                    <UserCheck className="h-3.5 w-3.5" />
                    Activar participación
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Error de cierre visible junto al botón principal */}
      {closeError && (
        <div
          role="alert"
          className="cc-panel-inset mt-4 flex items-start gap-3 rounded-xl border-rose-300/90 p-4 text-xs text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
        >
          <IconBadge icon={AlertTriangle} tone="rose" size="sm" />
          <div className="space-y-0.5">
            <p className="font-bold text-rose-900 dark:text-rose-200">
              No se pudo cerrar el corte de caja
            </p>
            <p className="leading-relaxed">{closeError}</p>
          </div>
        </div>
      )}

      {/* Botón principal de Confirmar Corte */}
      <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-end gap-3">
        {isReadOnlySupport ? (
          <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
            Solo el responsable actual (
            {responsibleName || "Responsable del turno"}) puede confirmar y
            cerrar el corte.
          </p>
        ) : !hasActiveParticipation ? (
          <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
            Se requiere participación activa en el turno para confirmar.
          </p>
        ) : null}
        <button
          type="button"
          onClick={handleTriggerConfirm}
          disabled={
            isCashPending ||
            hasPendingBanks ||
            requiresObservations ||
            isSubmitting ||
            !canConfirm ||
            !hasActiveParticipation ||
            isReadOnlySupport
          }
          className="btn-primary rounded-xl px-6 py-2.5 text-sm font-bold shadow-md transition disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting
            ? "Cerrando turno y registrando corte..."
            : "Confirmar corte y cerrar turno"}
        </button>
      </div>

      {/* Modal Shell de confirmación final */}
      {showConfirmModal && (
        <ModalShell
          onClose={isSubmitting ? undefined : () => setShowConfirmModal(false)}
          showCloseButton={!isSubmitting}
          title="¿Confirmar corte y cerrar turno?"
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Verifica el resumen final antes de cerrar el turno:
            </p>

            <div className="cc-panel-inset rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  Caja 1 contada:
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatCurrency(countedCash)}{" "}
                  <span
                    className={
                      cashDifference === 0
                        ? "text-emerald-700 dark:text-emerald-400"
                        : cashDifference < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-blue-700 dark:text-sky-400"
                    }
                  >
                    (
                    {cashDifference === 0
                      ? "Exacto"
                      : formatCurrency(cashDifference)}
                    )
                  </span>
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-1.5">
                <span className="text-slate-500 dark:text-slate-400">
                  Caja 2 contada:
                </span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatCurrency(countedCash2)}{" "}
                  <span
                    className={
                      cash2Difference === 0
                        ? "text-emerald-700 dark:text-emerald-400"
                        : cash2Difference < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-blue-700 dark:text-sky-400"
                    }
                  >
                    (
                    {cash2Difference === 0
                      ? "Exacto"
                      : formatCurrency(cash2Difference)}
                    )
                  </span>
                </span>
              </div>

              {bankDifferences.map((b) => (
                <div
                  key={b.bankId}
                  className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-1.5"
                >
                  <span className="text-slate-500 dark:text-slate-400">
                    {b.bankName}:
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatCurrency(b.counted)}{" "}
                    <span
                      className={
                        b.diff === 0
                          ? "text-emerald-700 dark:text-emerald-400"
                          : b.diff < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-blue-700 dark:text-sky-400"
                      }
                    >
                      ({b.diff === 0 ? "Exacto" : formatCurrency(b.diff)})
                    </span>
                  </span>
                </div>
              ))}
            </div>

            {hasAnyDifference && (
              <div className="cc-panel-inset rounded-lg border-amber-200 p-3 text-xs text-amber-800 dark:border-amber-500/35 dark:text-amber-300">
                <strong>Nota:</strong> Las diferencias detectadas quedarán
                registradas para revisión del dueño.
              </div>
            )}

            <div className="cc-panel-inset rounded-lg p-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong className="text-slate-900 dark:text-white">
                Efecto al confirmar:
              </strong>{" "}
              el turno actual se cerrará definitivamente, los saldos quedarán
              fijados al dinero real contado y dejarás de ser el responsable del
              turno.
            </div>

            {closeError && (
              <div
                role="alert"
                className="cc-panel-inset flex items-start gap-2.5 rounded-lg border-rose-300/90 p-3 text-xs text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="space-y-0.5">
                  <p className="font-bold text-rose-900 dark:text-rose-200">
                    No se pudo completar el cierre
                  </p>
                  <p className="leading-relaxed">{closeError}</p>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={isSubmitting}
                className="btn-secondary rounded-xl text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
              >
                Regresar
              </button>
              <button
                type="button"
                onClick={() => void handleModalConfirm()}
                disabled={isSubmitting}
                className="btn-primary inline-flex items-center gap-2 rounded-xl text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Cerrando turno...</span>
                  </>
                ) : (
                  <span>Sí, cerrar turno y confirmar</span>
                )}
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </SurfaceCard>
  );
}
