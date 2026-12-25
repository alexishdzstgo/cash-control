"use client";

import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";

type BankSelectProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  error?: string;
  /** @deprecated Sin efecto, todos los inputs usan el mismo estilo neutral */
  colorVariant?: "withdrawal" | "deposit" | "neutral";
};

export function BankSelect({
  id,
  value,
  onChange,
  label = "Banco",
  placeholder = "Selecciona un banco",
  disabled = false,
  required = false,
  className = "",
  error,
}: BankSelectProps) {
  const { banks } = useBusinessFunds();

  return (
    <div className={className}>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200"
      >
        {label}
        {required && <span className="ml-1 text-rose-500">*</span>}
      </label>

      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        required={required}
        className="field-input px-4 py-3"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="">{placeholder}</option>

        {banks.map((bank) => (
          <option key={bank.id} value={bank.id}>
            {bank.bankName}
          </option>
        ))}
      </select>

      {error && (
        <p
          id={`${id}-error`}
          className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
        >
          {error}
        </p>
      )}
    </div>
  );
}
