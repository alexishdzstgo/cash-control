import { SurfaceCard } from "@/components/system";
import { ListChecks } from "@/components/system/icons";
import { Badge } from "@/components/ui/badge";
import { formatCents } from "@/lib/commission";
import type { CommissionRule } from "@/types/commission";

type CommissionRulesTableProps = {
  rules: CommissionRule[];
  onEdit: (rule: CommissionRule) => void;
  onReplace: (rule: CommissionRule) => void;
  onDeactivate: (rule: CommissionRule) => void;
  onActivate: (rule: CommissionRule) => void;
  onDelete: (rule: CommissionRule) => void;
  onView: (rule: CommissionRule) => void;
};

export function CommissionRulesTable({
  rules,
  onEdit,
  onReplace,
  onDeactivate,
  onActivate,
  onDelete,
  onView,
}: CommissionRulesTableProps) {
  const sortedRules = [...rules].sort(
    (first, second) =>
      first.minAmountCents - second.minAmountCents ||
      second.version - first.version,
  );

  return (
    <SurfaceCard
      title="Rangos configurados"
      subtitle="Administra los montos de comisión vigentes y su historial de versiones."
      icon={ListChecks}
      iconTone="blue"
      noPadding
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Desde</th>
              <th className="px-4 py-3">Hasta</th>
              <th className="px-4 py-3">Comisión</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Versión</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
            {sortedRules.map((rule) => {
              const cannotDelete =
                rule.hasBeenApplied || Boolean(rule.replacedByRuleId);
              const deleteReason = rule.hasBeenApplied
                ? "Esta regla ya fue aplicada a operaciones y debe conservarse para mantener el historial."
                : "Esta regla forma parte del histórico de versiones y no puede eliminarse.";

              return (
                <tr
                  key={rule.id}
                  className="bg-white transition-colors hover:bg-slate-50/70 dark:bg-transparent dark:hover:bg-slate-800/60"
                >
                  <td className="px-4 py-3 font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatCents(rule.minAmountCents)}
                  </td>
                  <td className="px-4 py-3 font-semibold tabular-nums text-slate-900 dark:text-white">
                    {rule.maxAmountCents === null
                      ? "Sin límite"
                      : formatCents(rule.maxAmountCents)}
                  </td>
                  <td className="px-4 py-3 font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatCents(rule.fixedAmountCents)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge rule={rule} />
                      {rule.replacedByRuleId && (
                        <Badge variant="alert">Reemplazada</Badge>
                      )}
                      {rule.hasBeenApplied && (
                        <Badge variant="info">Utilizada</Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                    v{rule.version}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <ActionButton
                        tone="secondary"
                        onClick={() => onView(rule)}
                      >
                        Ver detalle
                      </ActionButton>

                      {!rule.hasBeenApplied && (
                        <ActionButton
                          tone="secondary"
                          onClick={() => onEdit(rule)}
                        >
                          Editar
                        </ActionButton>
                      )}

                      {rule.hasBeenApplied && rule.status === "active" && (
                        <ActionButton
                          tone="secondary"
                          onClick={() => onReplace(rule)}
                        >
                          Reemplazar
                        </ActionButton>
                      )}

                      {rule.status === "active" && (
                        <ActionButton
                          tone="warning"
                          onClick={() => onDeactivate(rule)}
                        >
                          Desactivar
                        </ActionButton>
                      )}

                      {rule.status === "inactive" && !rule.hasBeenApplied && (
                        <ActionButton
                          tone="success"
                          onClick={() => onActivate(rule)}
                        >
                          Activar
                        </ActionButton>
                      )}

                      {cannotDelete ? (
                        <ActionButton
                          tone="disabled"
                          title={deleteReason}
                          onClick={() => undefined}
                        >
                          Eliminar
                          <span className="ml-1 font-normal">
                            No disponible
                          </span>
                        </ActionButton>
                      ) : (
                        <ActionButton
                          tone="destructive"
                          onClick={() => onDelete(rule)}
                        >
                          Eliminar
                        </ActionButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SurfaceCard>
  );
}

function ActionButton({
  children,
  tone,
  title,
  onClick,
}: {
  children: React.ReactNode;
  tone: "secondary" | "warning" | "success" | "destructive" | "disabled";
  title?: string;
  onClick: () => void;
}) {
  const disabled = tone === "disabled";
  const toneClass = {
    secondary:
      "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700/80 dark:hover:text-white",
    warning:
      "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25",
    success:
      "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25",
    destructive:
      "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25",
    disabled:
      "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-700/70 dark:bg-slate-800/40 dark:text-slate-500",
  }[tone];

  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      className={`inline-flex min-h-8 items-center rounded-lg border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${toneClass}`}
    >
      {children}
    </button>
  );
}

function StatusBadge({ rule }: { rule: CommissionRule }) {
  if (rule.status === "active") {
    return <Badge variant="success">Activa</Badge>;
  }
  if (rule.status === "scheduled") {
    return <Badge variant="info">Programada</Badge>;
  }
  if (rule.status === "expired") {
    return <Badge variant="neutral">Vencida</Badge>;
  }
  return <Badge variant="neutral">Inactiva</Badge>;
}
