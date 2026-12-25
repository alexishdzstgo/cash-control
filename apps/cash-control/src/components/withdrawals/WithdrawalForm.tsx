"use client";

import type { ReactNode } from "react";
import { AmountField } from "@/components/shared/AmountField";
import { BankSelect } from "@/components/shared/BankSelect";
import { PersonNameField } from "@/components/shared/PersonNameField";
import { SurfaceCard } from "@/components/system";
import { Clock3, SystemIcons } from "@/components/system/icons";
import { capitalizeWordsInput } from "@/lib/formatters";
import { getValidationFieldProps } from "@/lib/formValidationFocus";
import { pendingWithdrawalReasonOptions } from "@/lib/pendingWithdrawalReasons";
import type {
  WithdrawalCommissionMode,
  WithdrawalFormData,
  WithdrawalMode,
  WithdrawalPendingReason,
} from "@/types/withdrawal";

type WithdrawalFormProps = {
  mode: WithdrawalMode;
  formData: WithdrawalFormData;
  errors?: Partial<Record<keyof WithdrawalFormData, string>>;
  onFormDataChange: (data: WithdrawalFormData) => void;
  footer?: ReactNode;
};

const inputClass =
  "field-input px-4 py-3 disabled:cursor-not-allowed disabled:opacity-60";

const labelClass =
  "mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200";

const commissionModeOptions: Array<{
  value: WithdrawalCommissionMode;
  label: string;
  description: string;
}> = [
  {
    value: "deposited",
    label: "Comisión depositada por el cliente",
    description: "La comisión se recibió en el banco de recepción.",
  },
  {
    value: "cash",
    label: "Comisión pagada en efectivo",
    description: "La comisión se recibió en Caja 1.",
  },
  {
    value: "deducted",
    label: "Comisión descontada del retiro",
    description: "La comisión se descuenta del efectivo entregado.",
  },
];

export function WithdrawalForm({
  mode,
  formData,
  errors = {},
  onFormDataChange,
  footer,
}: WithdrawalFormProps) {
  function updateField<Key extends keyof WithdrawalFormData>(
    field: Key,
    value: WithdrawalFormData[Key],
  ) {
    onFormDataChange({
      ...formData,
      [field]: value,
    });
  }

  return (
    <SurfaceCard
      title="Datos del retiro"
      subtitle="Captura el identificador bancario y los datos del retiro."
      icon={mode === "pending" ? Clock3 : SystemIcons.withdrawal}
      iconTone={mode === "pending" ? "violet" : "mint"}
      className={
        mode === "pending" ? "border-violet-300 dark:border-violet-500/40" : ""
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <AmountField
          id="withdrawal-amount"
          value={formData.amount}
          onChange={(value) => updateField("amount", value)}
          label="Monto a retirar"
          placeholder="0.00"
          required
          min={0}
          step={0.01}
          colorVariant="withdrawal"
          error={errors.amount}
        />

        <div>
          <label htmlFor="withdrawal-bank-folio" className={labelClass}>
            Folio o referencia bancaria
            <span className="ml-1 text-rose-500">*</span>
          </label>
          <input
            id="withdrawal-bank-folio"
            type="text"
            value={formData.bankFolio}
            onChange={(event) => updateField("bankFolio", event.target.value)}
            placeholder="Ej. ABC123"
            className={inputClass}
            aria-invalid={errors.bankFolio ? true : undefined}
            aria-describedby={
              errors.bankFolio ? "withdrawal-bank-folio-error" : undefined
            }
          />
          {errors.bankFolio && (
            <p
              id="withdrawal-bank-folio-error"
              className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            >
              {errors.bankFolio}
            </p>
          )}
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Ingresa el identificador generado por la aplicación bancaria.
          </p>
        </div>

        <BankSelect
          id="withdrawal-bank"
          value={formData.bank}
          onChange={(value) => updateField("bank", value)}
          label="Banco de recepción"
          colorVariant="withdrawal"
          required
          error={errors.bank}
        />

        {mode === "delivered" && (
          <PersonNameField
            id="withdrawal-receiver"
            value={formData.receiverName}
            onChange={(value) =>
              updateField("receiverName", capitalizeWordsInput(value))
            }
            label="Nombre de quien recibe"
            placeholder="Nombre completo"
            required
            colorVariant="withdrawal"
            error={errors.receiverName}
          />
        )}

        {mode === "delivered" && (
          <fieldset
            className="md:col-span-2"
            aria-invalid={errors.commissionMode ? true : undefined}
            aria-describedby={
              errors.commissionMode
                ? "withdrawal-commission-mode-error"
                : undefined
            }
            {...getValidationFieldProps("commissionMode")}
          >
            <legend className={labelClass}>
              Forma de cobrar la comisión
              <span className="ml-1 text-rose-500">*</span>
            </legend>
            <div className="grid gap-3 lg:grid-cols-3">
              {commissionModeOptions.map((option) => {
                const isSelected = formData.commissionMode === option.value;
                return (
                  <label
                    key={option.value}
                    className={`cursor-pointer rounded-xl border p-4 text-sm transition ${
                      isSelected
                        ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 text-slate-950 dark:border-blue-500 dark:bg-blue-500/15 dark:text-white"
                        : "cc-panel-inset text-slate-700 hover:border-slate-300 dark:text-slate-200 dark:hover:border-slate-600"
                    }`}
                  >
                    <input
                      type="radio"
                      name="withdrawal-commission-mode"
                      value={option.value}
                      checked={isSelected}
                      onChange={() =>
                        updateField("commissionMode", option.value)
                      }
                      className="sr-only"
                    />
                    <span className="block font-semibold">{option.label}</span>
                    <span className="mt-1 block leading-5 text-slate-500 dark:text-slate-400">
                      {option.description}
                    </span>
                  </label>
                );
              })}
            </div>
            {errors.commissionMode && (
              <p
                id="withdrawal-commission-mode-error"
                className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
              >
                {errors.commissionMode}
              </p>
            )}
          </fieldset>
        )}

        {mode === "pending" && (
          <>
            <div>
              <label htmlFor="withdrawal-pending-reason" className={labelClass}>
                Motivo de pendiente
                <span className="ml-1 text-rose-500">*</span>
              </label>
              <select
                id="withdrawal-pending-reason"
                value={formData.pendingReason}
                onChange={(event) =>
                  updateField(
                    "pendingReason",
                    event.target.value as WithdrawalPendingReason | "",
                  )
                }
                className={inputClass}
                aria-invalid={errors.pendingReason ? true : undefined}
                aria-describedby={
                  errors.pendingReason
                    ? "withdrawal-pending-reason-error"
                    : undefined
                }
              >
                <option value="">Selecciona un motivo</option>
                {pendingWithdrawalReasonOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {errors.pendingReason && (
                <p
                  id="withdrawal-pending-reason-error"
                  className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
                >
                  {errors.pendingReason}
                </p>
              )}
            </div>

            {formData.pendingReason === "other" && (
              <div>
                <label
                  htmlFor="withdrawal-pending-reason-details"
                  className={labelClass}
                >
                  Especifica el motivo
                  <span className="ml-1 text-rose-500">*</span>
                </label>
                <textarea
                  id="withdrawal-pending-reason-details"
                  rows={3}
                  value={formData.pendingReasonDetails}
                  onChange={(event) =>
                    updateField("pendingReasonDetails", event.target.value)
                  }
                  placeholder="Especifica el motivo"
                  className={inputClass}
                  aria-invalid={errors.pendingReasonDetails ? true : undefined}
                  aria-describedby={
                    errors.pendingReasonDetails
                      ? "withdrawal-pending-reason-details-error"
                      : undefined
                  }
                />
                {errors.pendingReasonDetails && (
                  <p
                    id="withdrawal-pending-reason-details-error"
                    className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
                  >
                    {errors.pendingReasonDetails}
                  </p>
                )}
              </div>
            )}
          </>
        )}

        <div className="md:col-span-2">
          <label htmlFor="withdrawal-observations" className={labelClass}>
            Observaciones
            <span className="ml-1 font-normal text-slate-400 dark:text-slate-500">
              (opcional)
            </span>
          </label>
          <textarea
            id="withdrawal-observations"
            rows={3}
            value={formData.observations}
            onChange={(event) =>
              updateField("observations", event.target.value)
            }
            placeholder="Agrega alguna nota interna"
            className={inputClass}
          />
        </div>
      </div>

      {footer && (
        <div className="mt-6 border-t border-slate-200/80 pt-5 dark:border-slate-700/80">
          {footer}
        </div>
      )}
    </SurfaceCard>
  );
}
