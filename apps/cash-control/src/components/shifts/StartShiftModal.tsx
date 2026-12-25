"use client";

import { useState } from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { ModalShell } from "@/components/shared/ModalShell";
import { ShieldCheck } from "@/components/system/icons";
import { computeFinancialTotalsFromBalances } from "@/lib/finance";
import { formatCurrency } from "@/lib/formatters";
import { validateShiftOpening } from "@/lib/shifts";
import type { BankAccountBalance, CashBalance } from "@/types/balance";

import { useShift } from "./ShiftContext";

export function StartShiftModal({
  cash,
  banks,
  onClose,
  onSuccess,
}: {
  cash: CashBalance;
  banks: BankAccountBalance[];
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const { authenticatedUser } = useMockSession();
  const { canStartShift, startShift } = useShift();

  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const totals = computeFinancialTotalsFromBalances({ cash, banks });
  const validationError = validateShiftOpening({ cash, banks });

  async function confirm() {
    if (!/^\d{4}$/.test(pin)) {
      setError("Ingresa tu PIN de exactamente 4 dígitos.");
      return;
    }

    setError(null);
    setIsSubmitting(true);
    const result = await startShift({ cash, banks, pin });

    if (!result.success) {
      setError(result.error ?? "No se pudo iniciar el turno.");
      setIsSubmitting(false);
      return;
    }

    onSuccess?.();
    onClose();
  }

  return (
    <ModalShell
      title="Abrir nuevo turno"
      description="Confirma los saldos iniciales verificados e ingresa tu PIN para asumir la responsabilidad del turno."
      onClose={onClose}
      maxWidth="md"
      footer={
        <div className="flex justify-end gap-3">
          <button
            type="button"
            className="btn-secondary disabled:opacity-50"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
            onClick={confirm}
            disabled={
              !canStartShift() ||
              Boolean(validationError) ||
              pin.length !== 4 ||
              isSubmitting
            }
          >
            <ShieldCheck className="h-4 w-4" />
            {isSubmitting ? "Abriendo turno..." : "Confirmar y abrir turno"}
          </button>
        </div>
      }
    >
      <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/35 dark:bg-emerald-500/10">
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
          Responsable que abre el turno
        </p>
        <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
          {authenticatedUser?.userName ?? "Operador no identificado"}
        </p>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Al confirmar la apertura, asumirás automáticamente la responsabilidad
          titular de la caja.
        </p>
      </div>

      <dl className="space-y-4 text-sm">
        <div>
          <dt className="text-slate-500 dark:text-slate-400">Caja 1 inicial</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatCurrency(totals.cashPhysical)}
          </dd>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Disponible</dt>
            <dd
              className={`mt-1 font-semibold tabular-nums ${totals.cashAvailable < 0 ? "text-red-700 dark:text-red-400" : "text-slate-900 dark:text-slate-100"}`}
            >
              {formatCurrency(totals.cashAvailable)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">Apartado</dt>
            <dd className="mt-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(totals.cashReserved)}
            </dd>
          </div>
        </div>
      </dl>
      {totals.cashAvailable < 0 && (
        <p className="mt-4 text-sm text-amber-800 dark:text-amber-300">
          Existe un faltante de efectivo respecto al dinero apartado. El turno
          puede iniciar para que el responsable regularice los fondos.
        </p>
      )}
      <h3 className="mb-3 mt-6 text-sm font-semibold text-slate-900 dark:text-slate-100">
        Bancos
      </h3>
      <dl className="space-y-3 text-sm">
        {banks.map((bank) => (
          <div key={bank.id} className="flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">
              {bank.bankName}
            </dt>
            <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrency(bank.realBalance)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="cc-panel-inset mt-6 rounded-xl p-4 text-center">
        <p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">
          Ingresa tu PIN de 4 dígitos para confirmar la apertura:
        </p>
        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, "").slice(0, 4));
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && pin.length === 4 && !isSubmitting) {
              void confirm();
            }
          }}
          placeholder="••••"
          disabled={isSubmitting}
          className="field-input mx-auto w-36 py-2 text-center font-mono text-3xl tracking-[0.4em] disabled:opacity-60"
        />
      </div>

      {(error || validationError || !canStartShift()) && (
        <p
          role="alert"
          className="mt-4 text-center text-sm font-medium text-red-600 dark:text-red-400"
        >
          {error ??
            validationError ??
            "Ya existe un turno abierto o no hay una sesión activa."}
        </p>
      )}
    </ModalShell>
  );
}
