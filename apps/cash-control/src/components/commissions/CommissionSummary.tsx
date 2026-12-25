import { KpiStatCard } from "@/components/system";
import {
  CalendarClock,
  Layers3,
  ListChecks,
  ShieldCheck,
} from "@/components/system/icons";
import type {
  CommissionOperationType,
  CommissionRule,
} from "@/types/commission";

type CommissionSummaryProps = {
  rules: CommissionRule[];
  operationType: CommissionOperationType;
};

export function CommissionSummary({
  rules,
  operationType,
}: CommissionSummaryProps) {
  const scopedRules = rules.filter(
    (rule) => rule.operationType === operationType,
  );
  const activeRules = scopedRules.filter((rule) => rule.status === "active");
  const latestVersion = Math.max(...scopedRules.map((rule) => rule.version), 1);
  const latestChange = scopedRules
    .map((rule) => rule.validFrom)
    .sort()
    .at(-1);

  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <KpiStatCard
        icon={ListChecks}
        tone="mint"
        label="Rangos activos"
        value={activeRules.length.toString()}
        meta={`${scopedRules.length} en total`}
      />
      <KpiStatCard
        icon={Layers3}
        tone="blue"
        label="Versión más reciente"
        value={`v${latestVersion}`}
        meta="Historial versionado"
      />
      <KpiStatCard
        icon={ShieldCheck}
        tone="violet"
        label="Tipo"
        value={operationType === "deposito" ? "Depósitos" : "Retiros"}
        meta="Tarifario seleccionado"
      />
      <KpiStatCard
        icon={CalendarClock}
        tone="amber"
        label="Último cambio"
        value={
          latestChange
            ? new Date(latestChange).toLocaleDateString("es-MX")
            : "Sin cambios"
        }
        meta="Vigencia más reciente"
      />
    </section>
  );
}
