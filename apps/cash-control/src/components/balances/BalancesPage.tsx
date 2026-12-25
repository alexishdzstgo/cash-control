"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { useShift } from "@/components/shifts/ShiftContext";
import { ArrowRight, Plus } from "@/components/system/icons";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import type { BankAccountBalance, ReservedOperation } from "@/types/balance";
import { BalanceSummary } from "./BalanceSummary";
import { BankAccountsList } from "./BankAccountsList";
import { CashBalanceCard } from "./CashBalanceCard";
import {
  BankAccountFormModal,
  type BankAccountRow,
} from "./ManageBankAccountsModal";
import { ReservedFundsModal } from "./ReservedFundsModal";

type ModalState =
  | { type: "cash"; operations: ReservedOperation[] }
  | {
      type: "bank";
      account: BankAccountBalance;
      operations: ReservedOperation[];
    }
  | null;

export function BalancesPage() {
  const { cash, cashReserve, banks, refreshFinancialData } = useBusinessFunds();
  const { currentShift } = useShift();
  const terminalSession = useTerminalSession();
  const [managedBanks, setManagedBanks] = useState<BankAccountBalance[] | null>(
    null,
  );
  const [modalState, setModalState] = useState<ModalState>(null);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [accountToEdit, setAccountToEdit] = useState<BankAccountRow | null>(
    null,
  );
  const [accountToDelete, setAccountToDelete] =
    useState<BankAccountBalance | null>(null);
  const { showSuccess, showError } = useNotification();

  // Cargar todas las cuentas bancarias V2 (activas e inactivas) para administración
  const loadManagedBanks = useCallback(async () => {
    try {
      const res = await v2Client.getTreasuryResources({
        includeInactive: true,
      });
      if (res.ok && res.data) {
        const bankRows: BankAccountBalance[] = res.data
          .filter((r) => r.type === "bank_account")
          .map((b) => ({
            id: b.id,
            bankName: b.name,
            accountName: b.code,
            rawAccountName: b.name,
            rawAccountLastDigits: b.code.slice(-4),
            realBalance: b.currentBalancePesos,
            reservedOperations: [],
            status: b.isActive ? "available" : "unavailable",
            canDelete: b.canDelete ?? false,
            deleteBlockedReason: b.deleteBlockedReason ?? null,
          }));
        setManagedBanks(bankRows);
      }
    } catch {
      // Fallback a la lista activa del contexto
    }
  }, []);

  useEffect(() => {
    void loadManagedBanks();
  }, [loadManagedBanks]);

  const displayedBanks = managedBanks ?? banks;
  const activeBanks = displayedBanks.filter((b) => b.status === "available");
  const hasOpenShift = Boolean(terminalSession.hasOpenShift || currentShift);

  const handleViewCashReserved = () => {
    setModalState({
      type: "cash",
      operations: cash.reservedOperations,
    });
  };

  const handleViewBankReserved = (account: BankAccountBalance) => {
    setModalState({
      type: "bank",
      account,
      operations: account.reservedOperations,
    });
  };

  const isModalOpen = modalState !== null;
  const modalResourceName =
    modalState?.type === "cash"
      ? "Caja 1"
      : modalState?.type === "bank"
        ? modalState.account.bankName
        : "";
  const modalResourceType = modalState?.type ?? "cash";
  const modalOperations = modalState?.operations ?? [];

  const confirmDeleteAccount = async () => {
    if (!accountToDelete) return;
    try {
      const res = await v2Client.deleteBankAccount(accountToDelete.id);
      if (!res.ok) {
        throw new Error(res.message || "No se pudo eliminar la cuenta.");
      }
      showSuccess("Cuenta bancaria eliminada correctamente.");
      await Promise.all([refreshFinancialData(), loadManagedBanks()]);
    } catch (e) {
      showError(
        e instanceof Error ? e.message : "Error al conectarse con el servidor.",
      );
    } finally {
      setAccountToDelete(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Caja y bancos"
        description="¿Dónde está mi dinero? Consulta el efectivo y los saldos bancarios disponibles para operar."
        action={
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-primary shadow-sm"
              onClick={() => {
                setAccountToEdit(null);
                setIsManageModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Agregar banco
            </button>
            <Link href="/business-funds" className="btn-secondary">
              Ver movimientos
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        }
      />

      <div className="space-y-6">
        <BalanceSummary
          cash={cash}
          cash2Balance={cashReserve.balance}
          banks={activeBanks}
        />

        <CashBalanceCard
          cash={cash}
          cashReserve={cashReserve}
          onViewReserved={handleViewCashReserved}
        />

        <BankAccountsList
          accounts={displayedBanks}
          onViewReserved={handleViewBankReserved}
          onToggleStatus={async (account) => {
            if (account.status === "available" && hasOpenShift) {
              showError(
                "Un banco no puede ser desactivado mientras exista un turno abierto.",
              );
              return;
            }
            const nextIsActive = account.status !== "available";
            try {
              const res = await v2Client.updateBankAccount(account.id, {
                isActive: nextIsActive,
              });
              if (!res.ok) {
                throw new Error(
                  res.message || "No se pudo cambiar el estado de la cuenta.",
                );
              }
              showSuccess(
                `Cuenta ${nextIsActive ? "activada" : "desactivada"} correctamente.`,
              );
              await Promise.all([refreshFinancialData(), loadManagedBanks()]);
            } catch (e) {
              showError(
                e instanceof Error
                  ? e.message
                  : "No se pudo cambiar el estado de la cuenta.",
              );
            }
          }}
          onEdit={(account) => {
            setAccountToEdit({
              id: account.id,
              accountName: account.rawAccountName,
              accountLastDigits: account.rawAccountLastDigits,
              realBalance: account.realBalance,
            });
            setIsManageModalOpen(true);
          }}
          onDelete={(account) => setAccountToDelete(account)}
        />
      </div>

      <ReservedFundsModal
        isOpen={isModalOpen}
        onClose={() => setModalState(null)}
        resourceName={modalResourceName}
        resourceType={modalResourceType}
        operations={modalOperations}
      />

      <BankAccountFormModal
        isOpen={isManageModalOpen}
        onClose={() => setIsManageModalOpen(false)}
        accountToEdit={accountToEdit}
        onSaved={loadManagedBanks}
      />

      <ConfirmDialog
        isOpen={accountToDelete !== null}
        title="Eliminar cuenta bancaria"
        description={`¿Deseas eliminar la cuenta "${accountToDelete?.bankName} (${accountToDelete?.accountName})"? Solo es posible eliminar cuentas nuevas sin saldo ni movimientos; si ya tuvo historial, usa la opción de desactivar para conservar la auditoría.`}
        confirmLabel="Eliminar cuenta"
        cancelLabel="Cancelar"
        onConfirm={() => void confirmDeleteAccount()}
        onCancel={() => setAccountToDelete(null)}
      />
    </div>
  );
}
