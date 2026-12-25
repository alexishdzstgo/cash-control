"use client";

import type { ReactNode } from "react";
import { AmountField } from "@/components/shared/AmountField";
import { BankSelect } from "@/components/shared/BankSelect";
import { PersonNameField } from "@/components/shared/PersonNameField";
import { SurfaceCard } from "@/components/system";
import { SystemIcons } from "@/components/system/icons";
import { capitalizeWordsInput } from "@/lib/formatters";
import type { DepositFormData } from "@/types/deposit";

type DepositFormProps = {
  formData: DepositFormData;
  errors?: Partial<Record<keyof DepositFormData, string>>;
  onFormDataChange: (formData: DepositFormData) => void;
  footer?: ReactNode;
};

const inputClass =
  "field-input px-4 py-3 disabled:cursor-not-allowed disabled:opacity-60";

const labelClass =
  "mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200";

export function DepositForm({
  formData,
  errors = {},
  onFormDataChange,
  footer,
}: DepositFormProps) {
  function updateField<Key extends keyof DepositFormData>(
    field: Key,
    value: DepositFormData[Key],
  ) {
    onFormDataChange({
      ...formData,
      [field]: value,
    });
  }

  return (
    <SurfaceCard
      title="Datos del depósito"
      subtitle="Captura solo los datos necesarios para registrar el envío."
      icon={SystemIcons.deposit}
      iconTone="blue"
    >
      <div className="grid gap-5 md:grid-cols-2">
        <AmountField
          id="deposit-amount"
          value={formData.amount}
          onChange={(value) => updateField("amount", value)}
          label="Monto a depositar"
          placeholder="0.00"
          min={0}
          step={0.01}
          required
          colorVariant="deposit"
          error={errors.amount}
        />

        <PersonNameField
          id="deposit-receiver"
          value={formData.receiverName}
          onChange={(value) =>
            updateField("receiverName", capitalizeWordsInput(value))
          }
          label="Nombre del destinatario (opcional)"
          placeholder="Nombre completo"
          colorVariant="deposit"
          error={errors.receiverName}
        />

        <BankSelect
          id="deposit-bank"
          value={formData.emissionBank}
          onChange={(value) => updateField("emissionBank", value)}
          label="Banco de emisión"
          colorVariant="deposit"
          required
          error={errors.emissionBank}
        />

        <div>
          <label htmlFor="deposit-account-last-4" className={labelClass}>
            Últimos 4 dígitos de la cuenta destino
            <span className="ml-1 text-rose-500">*</span>
          </label>
          <input
            id="deposit-account-last-4"
            type="text"
            inputMode="numeric"
            maxLength={4}
            value={formData.destinationAccountLast4}
            onChange={(event) =>
              updateField(
                "destinationAccountLast4",
                event.target.value.replace(/\D/g, "").slice(0, 4),
              )
            }
            placeholder="4821"
            className={inputClass}
            aria-invalid={errors.destinationAccountLast4 ? true : undefined}
            aria-describedby={
              errors.destinationAccountLast4
                ? "deposit-account-last-4-error"
                : undefined
            }
          />
          {errors.destinationAccountLast4 && (
            <p
              id="deposit-account-last-4-error"
              className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            >
              {errors.destinationAccountLast4}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="deposit-whatsapp-last-4" className={labelClass}>
            Últimos 4 dígitos de WhatsApp
            <span className="ml-1 font-normal text-slate-400 dark:text-slate-500">
              (opcional)
            </span>
          </label>
          <input
            id="deposit-whatsapp-last-4"
            type="text"
            inputMode="numeric"
            maxLength={4}
            value={formData.whatsappLast4}
            onChange={(event) =>
              updateField(
                "whatsappLast4",
                event.target.value.replace(/\D/g, "").slice(0, 4),
              )
            }
            placeholder="Ej. 3812"
            className={inputClass}
            aria-invalid={errors.whatsappLast4 ? true : undefined}
            aria-describedby={
              errors.whatsappLast4 ? "deposit-whatsapp-last-4-error" : undefined
            }
          />
          {errors.whatsappLast4 && (
            <p
              id="deposit-whatsapp-last-4-error"
              className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            >
              {errors.whatsappLast4}
            </p>
          )}
        </div>

        <div className="md:col-span-2">
          <label htmlFor="deposit-observations" className={labelClass}>
            Observaciones
            <span className="ml-1 font-normal text-slate-400 dark:text-slate-500">
              (opcional)
            </span>
          </label>
          <textarea
            id="deposit-observations"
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
