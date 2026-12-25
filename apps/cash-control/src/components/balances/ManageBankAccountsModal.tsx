"use client";

import { useEffect, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { ModalShell } from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { v2Client } from "@/lib/api-v2/client";

export type BankAccountRow = {
  id: string;
  accountName: string;
  accountLastDigits: string;
  realBalance: number;
};

type BankAccountFormModalProps = {
  isOpen: boolean;
  onClose: () => void;
  accountToEdit?: BankAccountRow | null;
  onSaved?: () => Promise<void>;
};

export function BankAccountFormModal({
  isOpen,
  onClose,
  accountToEdit,
  onSaved,
}: BankAccountFormModalProps) {
  const { showSuccess, showError } = useNotification();
  const { refreshFinancialData } = useBusinessFunds();

  const [accountName, setAccountName] = useState("");
  const [accountLastDigits, setAccountLastDigits] = useState("");
  const [realBalance, setRealBalance] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (accountToEdit) {
        setAccountName(accountToEdit.accountName);
        setAccountLastDigits(
          accountToEdit.accountLastDigits.replace(/\D/g, "").slice(-4),
        );
        setRealBalance(
          accountToEdit.realBalance
            ? accountToEdit.realBalance.toString()
            : "0",
        );
      } else {
        setAccountName("");
        setAccountLastDigits("");
        setRealBalance("");
      }
    }
  }, [isOpen, accountToEdit]);

  async function handleSave() {
    if (!accountName.trim() || !accountLastDigits.trim()) {
      showError("Por favor llena todos los campos obligatorios.");
      return;
    }
    if (!/^\d{4}$/.test(accountLastDigits)) {
      showError("Los últimos 4 dígitos deben ser exactamente 4 números.");
      return;
    }

    const parsedBalance = Number.parseFloat(realBalance.trim() || "0");
    if (!accountToEdit && (Number.isNaN(parsedBalance) || parsedBalance < 0)) {
      showError(
        "El saldo inicial debe ser un monto válido mayor o igual a $0.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (accountToEdit) {
        const res = await v2Client.updateBankAccount(accountToEdit.id, {
          accountName: accountName.trim(),
          accountLastDigits: accountLastDigits.trim(),
        });
        if (!res.ok) {
          throw new Error(res.message || "No se pudo actualizar la cuenta.");
        }
        showSuccess("Cuenta bancaria actualizada con éxito.");
      } else {
        const initialBalanceCents = Math.round(parsedBalance * 100);
        const res = await v2Client.createBankAccount({
          accountName: accountName.trim(),
          accountLastDigits: accountLastDigits.trim(),
          initialBalanceCents,
        });
        if (!res.ok) {
          throw new Error(res.message || "No se pudo registrar la cuenta.");
        }
        showSuccess("Cuenta bancaria registrada con éxito.");
      }

      await Promise.all([
        refreshFinancialData(),
        onSaved ? onSaved() : Promise.resolve(),
      ]);
      onClose();
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : "Error al conectar con el servidor.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isOpen) return null;

  return (
    <ModalShell
      title={accountToEdit ? "Editar cuenta bancaria" : "Agregar banco"}
      description="Llena los datos para continuar."
      onClose={onClose}
      maxWidth="sm"
      bodyClassName="bg-slate-50/50 dark:bg-slate-900/40"
      footer={
        <div className="flex justify-end gap-3">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleSave()}
            disabled={isSubmitting}
          >
            {isSubmitting ? "Guardando..." : "Guardar cuenta"}
          </button>
        </div>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        <div className="space-y-1.5">
          <label
            htmlFor="bank-account-name"
            className="text-sm font-semibold text-slate-700"
          >
            Nombre de la cuenta (Banco)
          </label>
          <input
            id="bank-account-name"
            type="text"
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            className="field-input"
            placeholder="Ej. BBVA Principal, Azteca..."
            maxLength={50}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="bank-account-last4"
            className="text-sm font-semibold text-slate-700"
          >
            Últimos 4 dígitos
          </label>
          <input
            id="bank-account-last4"
            type="text"
            value={accountLastDigits}
            onChange={(e) =>
              setAccountLastDigits(
                e.target.value.replace(/\D/g, "").slice(0, 4),
              )
            }
            className="field-input font-mono"
            placeholder="0000"
            maxLength={4}
          />
          <p className="text-xs text-slate-500">
            Obligatorio para identificar la cuenta al conciliar depósitos y
            retiros.
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="bank-account-balance"
            className="text-sm font-semibold text-slate-700"
          >
            {accountToEdit ? "Saldo actual" : "Saldo inicial"}
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <span className="text-slate-500 sm:text-sm">$</span>
            </div>
            <input
              id="bank-account-balance"
              type="text"
              inputMode="decimal"
              value={realBalance}
              onChange={(e) => {
                const cleaned = e.target.value
                  .replace(/[^0-9.]/g, "")
                  .replace(/(\..*)\./g, "$1");
                setRealBalance(cleaned);
              }}
              className="field-input tabular-nums"
              style={{ paddingLeft: "2.25rem" }}
              placeholder="0.00"
              disabled={Boolean(accountToEdit)}
            />
          </div>
          {accountToEdit ? (
            <p className="text-xs font-medium text-amber-600">
              El saldo no se puede editar directamente después de crear la
              cuenta. Para ajustarlo, registra movimientos formales.
            </p>
          ) : (
            <p className="text-xs text-slate-500">
              Si ingresas un saldo inicial mayor a $0, se registrará como
              capital inicial sin afectar las ganancias del día.
            </p>
          )}
        </div>
      </form>
    </ModalShell>
  );
}
