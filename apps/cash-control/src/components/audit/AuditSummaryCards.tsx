import { KpiStatCard } from "@/components/system";
import {
  CalendarClock,
  FilePenLine,
  MessageSquareText,
  Users,
} from "@/components/system/icons";
import { type AuditSummary, getCorrectionReason } from "@/lib/audit";
import { formatDateTime } from "@/lib/formatters";

type AuditSummaryCardsProps = {
  summary: AuditSummary;
};

export function AuditSummaryCards({ summary }: AuditSummaryCardsProps) {
  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <KpiStatCard
        icon={FilePenLine}
        tone="blue"
        label="Operaciones corregidas"
        value={summary.totalEdited.toString()}
        meta="Eventos registrados"
      />

      {summary.latestCorrection && (
        <KpiStatCard
          icon={CalendarClock}
          tone="violet"
          label="Última corrección"
          value={formatDateTime(summary.latestCorrection.createdAt)}
          meta={`Folio ${summary.latestCorrection.operation.bankFolio}`}
        />
      )}

      {summary.correctionUsers.length > 0 && (
        <KpiStatCard
          icon={Users}
          tone="mint"
          label="Personas que corrigieron"
          value={summary.correctionUsers.length.toString()}
          meta={summary.correctionUsers.join(", ")}
        />
      )}

      {summary.correctionReasons.length > 0 && (
        <KpiStatCard
          icon={MessageSquareText}
          tone="amber"
          label="Motivos registrados"
          value={summary.correctionReasons.length.toString()}
          meta={
            summary.latestCorrection
              ? getCorrectionReason(summary.latestCorrection)
              : undefined
          }
        />
      )}
    </section>
  );
}
