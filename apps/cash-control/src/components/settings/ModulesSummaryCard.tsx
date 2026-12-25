"use client";

import Link from "next/link";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useCommissionRules } from "@/components/commissions/CommissionRulesContext";
import { useReceiptPreferences } from "@/components/receipts/ReceiptPreferencesContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { ArrowRight, Layers3 } from "@/components/system/icons";
import { SettingsCard } from "./SettingsCard";

export function ModulesSummaryCard() {
  const { banks, movements } = useBusinessFunds();
  const { rules } = useCommissionRules();
  const { registeredUsers } = useMockSession();
  const { preferences } = useReceiptPreferences();

  const activeRulesCount = rules.filter(
    (rule) => rule.status === "active",
  ).length;
  const activeBanksCount = banks.length;

  const moduleSummaries = [
    {
      label: "Comisiones",
      detail: `${activeRulesCount} ${activeRulesCount === 1 ? "regla activa" : "reglas activas"}`,
      href: "/commissions",
    },
    {
      label: "Usuarios",
      detail: `${registeredUsers.length} ${registeredUsers.length === 1 ? "usuario registrado" : "usuarios registrados"}`,
      href: "/users",
    },
    {
      label: "Alertas",
      detail: `${activeBanksCount} ${activeBanksCount === 1 ? "banco configurado" : "bancos configurados"}`,
      href: "/bank-alerts",
    },
    {
      label: "Comprobantes",
      detail: `${preferences.copies} ${preferences.copies === 1 ? "copia predeterminada" : "copias predeterminadas"} (${preferences.paperSize})`,
      href: "/receipts",
    },
    {
      label: "Fondos del negocio",
      detail: `${movements.length} ${movements.length === 1 ? "movimiento registrado" : "movimientos registrados"}`,
      href: "/business-funds",
    },
  ];

  return (
    <SettingsCard
      title="Resumen de módulos"
      description="Accesos directos a las configuraciones operativas activas del negocio."
      icon={Layers3}
      iconTone="blue"
    >
      <div className="space-y-3">
        {moduleSummaries.map((module) => (
          <div
            key={module.href}
            className="cc-panel-inset flex flex-col gap-3 rounded-xl px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {module.label}
              </p>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                {module.detail}
              </p>
            </div>
            <Link href={module.href} className="btn-secondary w-full sm:w-auto">
              Administrar
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ))}
      </div>
    </SettingsCard>
  );
}
