import { IconBadge } from "@/components/system";
import { Eye } from "@/components/system/icons";
import type { FinancialResourceView } from "@/lib/financialAlerts";
import { alertToneStyles } from "./alertToneStyles";

type MovementVisibilityPanelProps = {
  resources: FinancialResourceView[];
};

export function MovementVisibilityPanel({
  resources,
}: MovementVisibilityPanelProps) {
  const bankResources = resources.filter(
    (resource) =>
      resource.type === "bank" &&
      resource.visibleMovementTrackingEnabled &&
      resource.visibleMovementLimit !== undefined &&
      resource.visibleMovementsUsed !== undefined,
  );

  if (bankResources.length === 0) {
    return null;
  }

  return (
    <section>
      <div className="mb-4 flex items-center gap-3">
        <IconBadge icon={Eye} tone="blue" size="sm" />
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Movimientos visibles
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Progreso por banco antes de alcanzar el límite visible.
          </p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {bankResources.map((resource) => {
          const limit = resource.visibleMovementLimit ?? 0;
          const used = resource.visibleMovementsUsed ?? 0;
          const remaining = resource.remainingVisibleMovements ?? 0;
          const percent = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
          const tone = getMovementTone(resource, remaining);

          return (
            <article key={resource.id} className="cc-surface-card p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {resource.name}
                  </h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                    {used} / {limit} utilizados
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${tone.badge}`}
                >
                  Quedan {remaining}
                </span>
              </div>

              <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700/70">
                <div
                  className={`h-full rounded-full ${tone.bar}`}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                {tone.label}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function getMovementTone(
  resource: FinancialResourceView,
  remaining: number,
): { badge: string; bar: string; label: string } {
  if (remaining <= 0) {
    return {
      badge: alertToneStyles.critical.badge,
      bar: alertToneStyles.critical.progress,
      label: "Límite alcanzado.",
    };
  }

  if (
    resource.movementWarningRemaining !== undefined &&
    remaining <= resource.movementWarningRemaining
  ) {
    return {
      badge: alertToneStyles.warning.badge,
      bar: alertToneStyles.warning.progress,
      label: "Cerca del límite configurado.",
    };
  }

  return {
    badge: alertToneStyles.success.badge,
    bar: alertToneStyles.success.progress,
    label: "Dentro del rango normal.",
  };
}
