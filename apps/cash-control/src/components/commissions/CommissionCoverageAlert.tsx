import { IconBadge } from "@/components/system";
import { AlertTriangle } from "@/components/system/icons";
import type { CommissionOperationType } from "@/types/commission";

export function CommissionCoverageAlert({
  warnings,
  currentOperationType,
}: {
  warnings: {
    code: string;
    message: string;
    operationType: CommissionOperationType;
  }[];
  currentOperationType: CommissionOperationType;
}) {
  const visibleWarnings = warnings.filter(
    (w) => w.operationType === currentOperationType,
  );

  if (visibleWarnings.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {visibleWarnings.map((warning) => (
        <section
          key={`${warning.code}-${warning.message}`}
          className="cc-panel-inset rounded-xl border-amber-200 px-4 py-3 text-sm dark:border-amber-500/35"
        >
          <div className="flex items-center gap-3">
            <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
            <p className="font-medium text-amber-900 dark:text-amber-200">
              {warning.message}
            </p>
          </div>
        </section>
      ))}
    </div>
  );
}
