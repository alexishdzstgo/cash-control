import {
  IconBadge,
  SurfaceCard,
  type SystemIcon,
  SystemIcons,
  type SystemTone,
} from "@/components/system";
import { Activity, MessageSquareText } from "@/components/system/icons";
import type { ShiftActivitySummary as Summary } from "@/types/shift";

const metricMeta: Record<
  keyof Summary,
  { label: string; icon: SystemIcon; tone: SystemTone }
> = {
  deposits: { label: "Depósitos", icon: SystemIcons.deposit, tone: "blue" },
  withdrawals: {
    label: "Retiros",
    icon: SystemIcons.withdrawal,
    tone: "mint",
  },
  pendingWithdrawals: {
    label: "Retiros pendientes",
    icon: SystemIcons.shiftClock,
    tone: "amber",
  },
  fundsMovements: {
    label: "Movimientos de fondos",
    icon: SystemIcons.fundsTransfer,
    tone: "violet",
  },
  corrections: {
    label: "Correcciones",
    icon: SystemIcons.edit,
    tone: "rose",
  },
  clarifications: {
    label: "Aclaraciones",
    icon: MessageSquareText,
    tone: "neutral",
  },
};

export function ShiftActivitySummary({ summary }: { summary: Summary }) {
  return (
    <SurfaceCard
      title="Actividad del turno"
      subtitle="Resumen de operaciones y eventos registrados en esta jornada"
      icon={Activity}
      iconTone="blue"
    >
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {(Object.keys(metricMeta) as Array<keyof Summary>).map((key) => {
          const item = metricMeta[key];
          return (
            <div
              key={key}
              className="cc-panel-inset flex items-start justify-between gap-2 rounded-xl p-3.5"
            >
              <div className="min-w-0">
                <dt className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                  {item.label}
                </dt>
                <dd className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {summary[key]}
                </dd>
              </div>
              <IconBadge icon={item.icon} tone={item.tone} size="xs" />
            </div>
          );
        })}
      </dl>
    </SurfaceCard>
  );
}
