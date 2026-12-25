import { KpiStatCard } from "@/components/system";
import {
  AlertOctagon,
  AlertTriangle,
  BellRing,
  CheckCircle2,
} from "@/components/system/icons";
import type { FinancialAlertsOverview } from "@/lib/financialAlerts";

type FinancialAlertsSummaryProps = {
  overview: FinancialAlertsOverview;
};

export function FinancialAlertsSummary({
  overview,
}: FinancialAlertsSummaryProps) {
  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <KpiStatCard
        icon={CheckCircle2}
        tone="mint"
        label="Recursos normales"
        value={overview.normalResources.toString()}
        meta="Con saldo saludable"
      />
      <KpiStatCard
        icon={AlertTriangle}
        tone="amber"
        label="En atención"
        value={overview.warningResources.toString()}
        meta="Saldo bajo o cerca de límite"
      />
      <KpiStatCard
        icon={AlertOctagon}
        tone="rose"
        label="Críticos"
        value={overview.criticalResources.toString()}
        meta="Requieren fondeo inmediato"
      />
      <KpiStatCard
        icon={BellRing}
        tone={overview.activeAlerts > 0 ? "amber" : "mint"}
        label="Alertas activas"
        value={overview.activeAlerts.toString()}
        meta={
          overview.activeAlerts > 0 ? "Pendientes de atender" : "Sin alertas"
        }
      />
    </section>
  );
}
