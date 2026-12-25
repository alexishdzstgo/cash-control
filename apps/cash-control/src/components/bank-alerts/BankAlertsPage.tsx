"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { PageHeader } from "@/components/shared/PageHeader";
import { IconBadge } from "@/components/system";
import {
  AlertCircle,
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Eye,
} from "@/components/system/icons";
import { getEditedOperations } from "@/lib/audit";
import type { FinancialAlert } from "@/lib/financialAlerts";
import { formatCurrency } from "@/lib/formatters";
import { AlertConfigurationSummary } from "./AlertConfigurationSummary";
import { alertToneStyles } from "./alertToneStyles";
import { BankAlertCard } from "./BankAlertCard";
import { useFinancialAlerts } from "./FinancialAlertsContext";
import { FinancialAlertsSummary } from "./FinancialAlertsSummary";
import { MovementVisibilityPanel } from "./MovementVisibilityPanel";

type AttentionLevel = "critical" | "warning" | "review";

type AttentionItem = {
  id: string;
  level: AttentionLevel;
  subject: string;
  title: string;
  detail: string;
  actionLabel: string;
  href: string;
};

export function BankAlertsPage() {
  const { operations } = useBusinessFunds();
  const { authenticatedUser } = useMockSession();
  const isOwner = authenticatedUser?.systemRole === "owner";
  const { config, overview, setConfig } = useFinancialAlerts();
  const editedOperations = useMemo(
    () => getEditedOperations(operations),
    [operations],
  );
  const attentionItems = buildAttentionItems({
    alerts: overview.alerts,
    editedOperationsCount: isOwner ? editedOperations.length : 0,
    showAmounts: isOwner,
  });

  return (
    <div>
      <PageHeader
        title="Alertas"
        description="Revisa situaciones que pueden afectar la operación del negocio."
        action={
          isOwner ? (
            <Link href="/balances" className="btn-secondary min-h-10">
              Ver Caja y bancos
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      />

      <div className="space-y-6">
        <FinancialAlertsSummary overview={overview} />

        <AttentionSection items={attentionItems} />

        <section>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Estado para operar
              </h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                Caja 1 y bancos evaluados con el dinero disponible para operar.
              </p>
            </div>
            {isOwner && (
              <AlertConfigurationSummary
                resources={overview.resources}
                config={config}
                onSave={setConfig}
              />
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            {overview.resources.map((resource) => (
              <BankAlertCard
                key={resource.id}
                resource={resource}
                showAmounts={isOwner}
              />
            ))}
          </div>
        </section>

        <MovementVisibilityPanel resources={overview.resources} />
      </div>
    </div>
  );
}

function AttentionSection({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) {
    return (
      <section className="cc-surface-card p-5 border-l-4 border-l-emerald-500">
        <div className="flex items-start gap-3">
          <IconBadge icon={CheckCircle2} tone="mint" size="sm" />
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Todo está en orden
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              No hay alertas que requieran atención.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const sortedItems = [...items].sort(
    (a, b) => levelWeight[a.level] - levelWeight[b.level],
  );

  return (
    <section>
      <div className="mb-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {items.length}{" "}
          {items.length === 1 ? "situación necesita" : "situaciones necesitan"}{" "}
          tu atención
        </h2>
      </div>
      <div className="space-y-3">
        {sortedItems.map((item) => (
          <article
            key={item.id}
            className={`cc-surface-card p-4 ${levelStyles[item.level].border}`}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex gap-3">
                <IconBadge
                  icon={
                    item.level === "critical"
                      ? AlertOctagon
                      : item.level === "review"
                        ? Eye
                        : AlertCircle
                  }
                  tone={
                    item.level === "critical"
                      ? "rose"
                      : item.level === "review"
                        ? "blue"
                        : "amber"
                  }
                  size="sm"
                />
                <div>
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase ${levelStyles[item.level].badge}`}
                  >
                    {levelStyles[item.level].label}
                  </span>
                  <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                    {item.subject}
                  </p>
                  <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {item.detail}
                  </p>
                </div>
              </div>
              <Link href={item.href} className="btn-secondary w-fit shrink-0">
                {item.actionLabel}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function buildAttentionItems({
  alerts,
  editedOperationsCount,
  showAmounts,
}: {
  alerts: FinancialAlert[];
  editedOperationsCount: number;
  showAmounts: boolean;
}): AttentionItem[] {
  const items = alerts.map((alert): AttentionItem => {
    const isCash = alert.resourceType === "cash";
    const isMovement =
      alert.type === "movement_limit_reached" ||
      alert.type === "movement_limit_warning";
    const title = getAlertTitle(alert);
    const detail = isMovement
      ? `${alert.remainingVisibleMovements ?? 0} movimientos visibles restantes.`
      : showAmounts
        ? `${formatCurrency(alert.available)} disponibles para operar. ${
            alert.threshold !== undefined
              ? `${alert.type === "critical_balance" ? "Crítico" : "Saludable desde"}: ${formatCurrency(alert.threshold)}`
              : "No configurado"
          }.`
        : "Saldo disponible bajo para operar.";

    return {
      id: `${alert.resourceId}-${alert.type}`,
      level: alert.severity === "critical" ? "critical" : "warning",
      subject: alert.resourceName,
      title,
      detail,
      actionLabel: showAmounts
        ? isCash
          ? "Ver Caja y bancos"
          : isMovement
            ? "Ver banco"
            : "Ver banco"
        : "Ir a Fondos",
      href: showAmounts ? "/balances" : "/business-funds",
    };
  });

  if (editedOperationsCount > 0) {
    items.push({
      id: "edited-operations",
      level: "review",
      subject: "Auditoría",
      title: `${editedOperationsCount} ${
        editedOperationsCount === 1
          ? "operación fue modificada"
          : "operaciones fueron modificadas"
      }`,
      detail: "Hay cambios realizados por empleados que requieren revisión.",
      actionLabel: "Revisar cambios",
      href: "/audit",
    });
  }

  return items;
}

function getAlertTitle(alert: FinancialAlert): string {
  if (alert.resourceType === "cash") {
    return alert.severity === "critical"
      ? "Caja 1 en estado crítico"
      : "Caja 1 con poco dinero disponible";
  }

  if (alert.type === "movement_limit_reached") {
    return "Límite de movimientos visibles alcanzado";
  }

  if (alert.type === "movement_limit_warning") {
    return "Banco cerca del límite de movimientos visibles";
  }

  return alert.severity === "critical"
    ? "Saldo disponible crítico"
    : "Saldo disponible bajo";
}

const levelWeight: Record<AttentionLevel, number> = {
  critical: 0,
  warning: 1,
  review: 2,
};

const levelStyles: Record<
  AttentionLevel,
  { badge: string; border: string; icon: string; label: string }
> = {
  critical: {
    badge: alertToneStyles.critical.badge,
    border: alertToneStyles.critical.border,
    icon: alertToneStyles.critical.icon,
    label: "Crítico",
  },
  warning: {
    badge: alertToneStyles.warning.badge,
    border: alertToneStyles.warning.border,
    icon: alertToneStyles.warning.icon,
    label: "Atención",
  },
  review: {
    badge: alertToneStyles.review.badge,
    border: alertToneStyles.review.border,
    icon: alertToneStyles.review.icon,
    label: "Revisión",
  },
};
