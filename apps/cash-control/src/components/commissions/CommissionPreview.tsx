"use client";

import { useId, useMemo, useState } from "react";
import { SurfaceCard } from "@/components/system";
import { Calculator } from "@/components/system/icons";
import {
  calculateCommission,
  formatCents,
  NO_COMMISSION_RULE_MESSAGE,
  parseCurrencyToCents,
} from "@/lib/commission";
import type {
  CommissionOperationType,
  CommissionRule,
} from "@/types/commission";

type CommissionPreviewProps = {
  rules: CommissionRule[];
};

export function CommissionPreview({ rules }: CommissionPreviewProps) {
  const typeSelectId = useId();
  const amountInputId = useId();
  const [operationType, setOperationType] =
    useState<CommissionOperationType>("deposito");
  const [amount, setAmount] = useState("50.50");

  const result = useMemo(() => {
    const amountCents = parseCurrencyToCents(amount);
    if (amountCents === null) {
      return {
        amountCents,
        calculation: null,
        error: "Captura un monto válido.",
      };
    }

    try {
      return {
        amountCents,
        calculation: calculateCommission({
          amountCents,
          operationType,
          rules,
        }),
        error: null,
      };
    } catch (error) {
      return {
        amountCents,
        calculation: null,
        error:
          error instanceof Error
            ? error.message
            : "No se pudo calcular la comisión.",
      };
    }
  }, [amount, operationType, rules]);

  const appliedRule = result.calculation
    ? rules.find((rule) => rule.id === result.calculation?.ruleId)
    : null;

  return (
    <SurfaceCard
      title="Probar una comisión"
      subtitle="Verifica límites exactos y montos fuera de cobertura."
      icon={Calculator}
      iconTone="violet"
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label
            htmlFor={typeSelectId}
            className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Tipo
          </label>
          <select
            id={typeSelectId}
            value={operationType}
            onChange={(event) =>
              setOperationType(event.target.value as CommissionOperationType)
            }
            className={inputClass}
          >
            <option value="deposito">Depósito</option>
            <option value="retiro">Retiro</option>
          </select>
        </div>

        <div>
          <label
            htmlFor={amountInputId}
            className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Monto
          </label>
          <input
            id={amountInputId}
            type="text"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className={inputClass}
            placeholder="50.50"
          />
        </div>
      </div>

      <div className="cc-panel-inset mt-5 rounded-xl px-4 py-3.5">
        {result.calculation && result.amountCents !== null ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <PreviewItem
              label="Comisión calculada"
              value={formatCents(result.calculation.commissionAmountCents)}
            />
            <PreviewItem
              label="Monto total"
              value={formatCents(
                result.amountCents + result.calculation.commissionAmountCents,
              )}
            />
            <PreviewItem
              label="Rango aplicado"
              value={
                appliedRule
                  ? `${formatCents(appliedRule.minAmountCents)} - ${
                      appliedRule.maxAmountCents === null
                        ? "Sin límite"
                        : formatCents(appliedRule.maxAmountCents)
                    }`
                  : "No disponible"
              }
            />
            <PreviewItem
              label="Versión"
              value={`v${result.calculation.ruleVersion}`}
            />
          </div>
        ) : (
          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            {result.error ?? NO_COMMISSION_RULE_MESSAGE}
          </p>
        )}
      </div>
    </SurfaceCard>
  );
}

function PreviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase text-slate-400 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
        {value}
      </p>
    </div>
  );
}

const inputClass =
  "field-input rounded-xl px-4 py-3 text-sm outline-none transition";
