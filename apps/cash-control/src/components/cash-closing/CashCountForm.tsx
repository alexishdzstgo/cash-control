"use client";

import type { ChangeEvent } from "react";
import { useId } from "react";
import { IconBadge, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  PiggyBank,
  Wallet,
} from "@/components/system/icons";
import { formatCurrency } from "@/lib/formatters";

type CashCountFormProps = {
  expectedAvailableCash: number;
  expectedReservedCash: number;
  expectedTotalCash: number;
  expectedCash2: number;
  pendingWithdrawalsCount?: number;
  countedAvailableCash: string;
  countedReservedCash: string;
  countedCash2: string;
  onCountedAvailableChange: (value: string) => void;
  onCountedReservedChange: (value: string) => void;
  onCountedCash2Change: (value: string) => void;
  onSubmitStep?: () => void;
  disabled?: boolean;
};

export function CashCountForm({
  expectedAvailableCash,
  expectedReservedCash,
  expectedTotalCash,
  expectedCash2,
  pendingWithdrawalsCount = 0,
  countedAvailableCash,
  countedReservedCash,
  countedCash2,
  onCountedAvailableChange,
  onCountedReservedChange,
  onCountedCash2Change,
  onSubmitStep,
  disabled = false,
}: CashCountFormProps) {
  const availableInputId = useId();
  const reservedInputId = useId();
  const cash2InputId = useId();

  const handleCurrencyChange = (
    event: ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void,
  ) => {
    const rawValue = event.target.value;
    if (rawValue === "") {
      setter("");
      return;
    }

    const sanitized = rawValue.replace(/[^0-9.]/g, "");
    const parts = sanitized.split(".");
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) {
      setter(`${parts[0]}.${parts[1].slice(0, 2)}`);
      return;
    }
    setter(sanitized);
  };

  const hasExpectedReserved = expectedReservedCash > 0;
  const hasExpectedCash2 = expectedCash2 > 0;

  const availableNumeric =
    countedAvailableCash === "" ? NaN : Number(countedAvailableCash);
  const effectiveReservedStr =
    countedReservedCash !== ""
      ? countedReservedCash
      : hasExpectedReserved
        ? ""
        : "0";
  const reservedNumeric =
    effectiveReservedStr === "" ? NaN : Number(effectiveReservedStr);
  const effectiveCash2Str =
    countedCash2 !== "" ? countedCash2 : hasExpectedCash2 ? "" : "0";
  const cash2Numeric =
    effectiveCash2Str === "" ? NaN : Number(effectiveCash2Str);

  const isAvailableCaptured =
    countedAvailableCash !== "" && !Number.isNaN(availableNumeric);
  const isReservedCaptured =
    effectiveReservedStr !== "" && !Number.isNaN(reservedNumeric);
  const isCash2Captured =
    effectiveCash2Str !== "" && !Number.isNaN(cash2Numeric);

  const totalCounted =
    isAvailableCaptured && isReservedCaptured && isCash2Captured
      ? availableNumeric + reservedNumeric + cash2Numeric
      : NaN;

  const cash1Difference =
    isAvailableCaptured && isReservedCaptured
      ? availableNumeric + reservedNumeric - expectedTotalCash
      : NaN;
  const cash2Difference = isCash2Captured ? cash2Numeric - expectedCash2 : NaN;
  const hasAnyIndividualDifference =
    (!Number.isNaN(cash1Difference) &&
      Math.round(cash1Difference * 100) !== 0) ||
    (!Number.isNaN(cash2Difference) && Math.round(cash2Difference * 100) !== 0);

  const totalDifference = !Number.isNaN(totalCounted)
    ? totalCounted - (expectedTotalCash + expectedCash2)
    : NaN;

  return (
    <SurfaceCard
      title="Paso 1: Conteo de Efectivo Físico (Caja 1 y Caja 2)"
      subtitle="Cuenta el efectivo físico de Caja 1 (disponible en charola y sobres apartados) y verifica el efectivo resguardado en Caja 2."
      icon={Banknote}
      iconTone="blue"
    >
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Input: Caja 1 — Efectivo disponible en charola */}
        <div className="cc-panel-inset rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={availableInputId}
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200"
            >
              <IconBadge icon={Wallet} tone="blue" size="xs" />
              Caja 1 · Charola
            </label>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              En sistema:{" "}
              <strong className="text-slate-900 dark:text-white">
                {formatCurrency(expectedAvailableCash)}
              </strong>
            </span>
          </div>

          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            Efectivo disponible en operación de ventanilla.
          </p>

          <div className="relative mt-2.5">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-base font-semibold text-slate-400 dark:text-slate-500">
              $
            </span>
            <input
              id={availableInputId}
              type="text"
              inputMode="decimal"
              value={countedAvailableCash}
              onChange={(e) =>
                handleCurrencyChange(e, onCountedAvailableChange)
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !disabled && onSubmitStep) {
                  e.preventDefault();
                  onSubmitStep();
                }
              }}
              disabled={disabled}
              placeholder="0.00"
              className="w-full rounded-xl border border-slate-200 bg-white py-3 pr-4 pl-8 text-lg font-bold text-slate-900 tabular-nums outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-600"
            />
          </div>

          {isAvailableCaptured && (
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Diferencia charola:
              </span>
              <span
                className={`font-bold tabular-nums ${
                  availableNumeric === expectedAvailableCash
                    ? "text-emerald-700 dark:text-emerald-400"
                    : availableNumeric < expectedAvailableCash
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-blue-700 dark:text-sky-400"
                }`}
              >
                {availableNumeric === expectedAvailableCash
                  ? "$0.00 (Exacto)"
                  : formatCurrency(availableNumeric - expectedAvailableCash)}
              </span>
            </div>
          )}
        </div>

        {/* Input: Caja 1 — Dinero apartado en sobres */}
        <div className="cc-panel-inset rounded-xl border-amber-200/90 p-4 dark:border-amber-500/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={reservedInputId}
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300"
            >
              <IconBadge icon={PiggyBank} tone="amber" size="xs" />
              Caja 1 · Apartado
            </label>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              En sistema:{" "}
              <strong className="text-amber-800 dark:text-amber-300">
                {formatCurrency(expectedReservedCash)}
              </strong>
            </span>
          </div>

          {hasExpectedReserved ? (
            <p className="mt-1.5 text-[11px] text-amber-800 dark:text-amber-300/90">
              {pendingWithdrawalsCount > 0
                ? `${pendingWithdrawalsCount} ${pendingWithdrawalsCount === 1 ? "retiro pendiente" : "retiros pendientes"} en sobres.`
                : "Efectivo físico reservado en sobres."}
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Prellenado en $0.00 · Sin retiros pendientes (editable).
            </p>
          )}

          <div className="relative mt-2.5">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-base font-semibold text-amber-600 dark:text-amber-400">
              $
            </span>
            <input
              id={reservedInputId}
              type="text"
              inputMode="decimal"
              value={countedReservedCash}
              onChange={(e) => handleCurrencyChange(e, onCountedReservedChange)}
              onBlur={() => {
                if (!hasExpectedReserved && countedReservedCash.trim() === "") {
                  onCountedReservedChange("0.00");
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !disabled && onSubmitStep) {
                  e.preventDefault();
                  onSubmitStep();
                }
              }}
              disabled={disabled}
              placeholder="0.00"
              className="w-full rounded-xl border border-amber-200 bg-white py-3 pr-4 pl-8 text-lg font-bold text-slate-900 tabular-nums outline-none transition placeholder:text-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-600"
            />
          </div>

          {isReservedCaptured && (
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Diferencia apartado:
              </span>
              <span
                className={`font-bold tabular-nums ${
                  reservedNumeric === expectedReservedCash
                    ? "text-emerald-700 dark:text-emerald-400"
                    : reservedNumeric < expectedReservedCash
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-blue-700 dark:text-sky-400"
                }`}
              >
                {reservedNumeric === expectedReservedCash
                  ? "$0.00 (Exacto)"
                  : formatCurrency(reservedNumeric - expectedReservedCash)}
              </span>
            </div>
          )}
        </div>

        {/* Input: Caja 2 — Colchón en efectivo */}
        <div className="cc-panel-inset rounded-xl border-violet-200/90 p-4 dark:border-violet-500/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={cash2InputId}
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-violet-900 dark:text-violet-300"
            >
              <IconBadge icon={Banknote} tone="violet" size="xs" />
              Caja 2 · Colchón
            </label>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              En sistema:{" "}
              <strong className="text-violet-800 dark:text-violet-300">
                {formatCurrency(expectedCash2)}
              </strong>
            </span>
          </div>

          {hasExpectedCash2 ? (
            <p className="mt-1.5 text-[11px] text-violet-800 dark:text-violet-300/90">
              Cuenta el efectivo físico de respaldo guardado en Caja 2.
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Prellenado en $0.00 · Sin saldo registrado en Caja 2 (editable).
            </p>
          )}

          <div className="relative mt-2.5">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-base font-semibold text-violet-600 dark:text-violet-400">
              $
            </span>
            <input
              id={cash2InputId}
              type="text"
              inputMode="decimal"
              value={countedCash2}
              onChange={(e) => handleCurrencyChange(e, onCountedCash2Change)}
              onBlur={() => {
                if (!hasExpectedCash2 && countedCash2.trim() === "") {
                  onCountedCash2Change("0.00");
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !disabled && onSubmitStep) {
                  e.preventDefault();
                  onSubmitStep();
                }
              }}
              disabled={disabled}
              placeholder="0.00"
              className="w-full rounded-xl border border-violet-200 bg-white py-3 pr-4 pl-8 text-lg font-bold text-slate-900 tabular-nums outline-none transition placeholder:text-slate-300 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-600"
            />
          </div>

          {isCash2Captured && (
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Diferencia Caja 2:
              </span>
              <span
                className={`font-bold tabular-nums ${
                  cash2Numeric === expectedCash2
                    ? "text-emerald-700 dark:text-emerald-400"
                    : cash2Numeric < expectedCash2
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-blue-700 dark:text-sky-400"
                }`}
              >
                {cash2Numeric === expectedCash2
                  ? "$0.00 (Exacto)"
                  : formatCurrency(cash2Numeric - expectedCash2)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Resumen del conteo de caja (Caja 1 + Caja 2) */}
      {!Number.isNaN(totalCounted) && (
        <div
          className={`cc-panel-inset mt-4 rounded-xl p-4 ${
            !hasAnyIndividualDifference
              ? "border-emerald-200 dark:border-emerald-500/35"
              : totalDifference < 0
                ? "border-rose-200 dark:border-rose-500/40"
                : totalDifference === 0
                  ? "border-amber-200 dark:border-amber-500/40"
                  : "border-blue-200 dark:border-sky-500/40"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <IconBadge
                icon={
                  !hasAnyIndividualDifference ? CheckCircle2 : AlertTriangle
                }
                tone={
                  !hasAnyIndividualDifference
                    ? "mint"
                    : totalDifference < 0
                      ? "rose"
                      : totalDifference === 0
                        ? "amber"
                        : "blue"
                }
                size="sm"
              />
              <div>
                <p
                  className={`text-sm font-bold ${
                    !hasAnyIndividualDifference
                      ? "text-emerald-800 dark:text-emerald-300"
                      : totalDifference < 0
                        ? "text-rose-800 dark:text-rose-300"
                        : totalDifference === 0
                          ? "text-amber-800 dark:text-amber-300"
                          : "text-blue-800 dark:text-sky-300"
                  }`}
                >
                  {!hasAnyIndividualDifference
                    ? "Efectivo cuadrado exacto ($0.00 en Caja 1 y Caja 2)"
                    : totalDifference === 0
                      ? "Diferencias cruzadas entre Caja 1 y Caja 2 (revisa cada caja)"
                      : totalDifference < 0
                        ? `Faltante de efectivo: -${formatCurrency(Math.abs(totalDifference))}`
                        : `Sobrante de efectivo: +${formatCurrency(totalDifference)}`}
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  {!hasAnyIndividualDifference
                    ? "El dinero contado en Caja 1 y Caja 2 coincide exactamente con el sistema."
                    : totalDifference === 0
                      ? "La suma coincide, pero Caja 1 y Caja 2 presentan diferencias opuestas que se registrarán por separado."
                      : totalDifference < 0
                        ? "Al confirmar el corte se ajustará el saldo al efectivo real y quedará registrada la diferencia."
                        : "Al confirmar el corte se ajustará el saldo al efectivo real y quedará registrado el sobrante."}
                </p>
              </div>
            </div>

            <div className="text-right tabular-nums shrink-0">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Total contado (Caja 1 + Caja 2):{" "}
              </span>
              <span className="text-base font-extrabold text-slate-900 dark:text-white">
                {formatCurrency(totalCounted)}
              </span>
            </div>
          </div>
        </div>
      )}
    </SurfaceCard>
  );
}
