"use client";

import { useMemo, useRef, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { IconBadge } from "@/components/system";
import { AlertTriangle, Plus } from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import {
  hasCommissionRuleBeenApplied,
  validateCommissionRuleCandidate,
  validateCommissionRules,
} from "@/lib/commission";
import type {
  CommissionOperationType,
  CommissionRule,
} from "@/types/commission";
import { CommissionCoverageAlert } from "./CommissionCoverageAlert";
import { CommissionDeleteDialog } from "./CommissionDeleteDialog";
import { CommissionPreview } from "./CommissionPreview";
import {
  type CommissionDialogMode,
  CommissionRuleDialog,
  type CommissionRuleFormResult,
} from "./CommissionRuleDialog";
import { useCommissionRules } from "./CommissionRulesContext";
import { CommissionRulesTable } from "./CommissionRulesTable";
import { CommissionSummary } from "./CommissionSummary";
import { CommissionTabs } from "./CommissionTabs";

type DialogState = {
  mode: CommissionDialogMode;
  rule: CommissionRule | null;
} | null;

export function CommissionsPage() {
  const { showError, showSuccess } = useNotification();
  const [operationType, setOperationType] =
    useState<CommissionOperationType>("deposito");
  const { rules, refreshRules } = useCommissionRules();
  const { operations } = useBusinessFunds();
  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [ruleToDelete, setRuleToDelete] = useState<CommissionRule | null>(null);
  const [_isSubmitting, setIsSubmitting] = useState(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  const rulesWithUsage = useMemo(
    () =>
      rules.map((rule) => ({
        ...rule,
        hasBeenApplied:
          Boolean(rule.hasBeenApplied) ||
          hasCommissionRuleBeenApplied(rule.id, operations),
      })),
    [rules, operations],
  );

  const scopedRules = useMemo(
    () => rulesWithUsage.filter((rule) => rule.operationType === operationType),
    [rulesWithUsage, operationType],
  );

  const validation = useMemo(() => validateCommissionRules(rules), [rules]);

  function closeDialog() {
    setDialogState(null);
    lastTriggerRef.current?.focus();
  }

  function openDialog(nextDialogState: Exclude<DialogState, null>) {
    lastTriggerRef.current = document.activeElement as HTMLElement | null;
    setDialogState(nextDialogState);
  }

  function openDeleteDialog(rule: CommissionRule) {
    lastTriggerRef.current = document.activeElement as HTMLElement | null;
    setRuleToDelete(rule);
  }

  function closeDeleteDialog() {
    setRuleToDelete(null);
    lastTriggerRef.current?.focus();
  }

  async function saveRule(result: CommissionRuleFormResult) {
    const currentRule = dialogState?.rule;
    const normalizedStatus: "active" | "inactive" =
      result.status === "inactive" ? "inactive" : "active";

    setIsSubmitting(true);
    try {
      if (
        dialogState?.mode === "edit" &&
        currentRule &&
        !currentRule.hasBeenApplied
      ) {
        const res = await v2Client.updateCommissionRule(currentRule.id, {
          operationType: result.operationType,
          minAmountCents: result.minAmountCents,
          maxAmountCents: result.maxAmountCents,
          fixedAmountCents: result.fixedAmountCents,
          status: normalizedStatus,
        });
        if (!res.ok) {
          throw new Error(res.message || "Error al actualizar la regla");
        }
        showSuccess("Regla de comisión actualizada exitosamente");
      } else {
        const baseRule = currentRule;
        const replaceRuleId =
          baseRule &&
          (dialogState?.mode === "replace" || baseRule.hasBeenApplied)
            ? baseRule.id
            : null;

        const res = await v2Client.createCommissionRule({
          operationType: result.operationType,
          minAmountCents: result.minAmountCents,
          maxAmountCents: result.maxAmountCents,
          fixedAmountCents: result.fixedAmountCents,
          status: normalizedStatus,
          replaceRuleId,
        });
        if (!res.ok) {
          throw new Error(res.message || "Error al crear la nueva regla");
        }
        showSuccess(
          replaceRuleId
            ? "Nueva versión de regla creada correctamente"
            : "Nueva regla creada correctamente",
        );
      }

      await refreshRules();
      closeDialog();
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : "Ocurrió un error al guardar la comisión",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deactivateRule(ruleToDeactivate: CommissionRule) {
    try {
      const res = await v2Client.updateCommissionRule(ruleToDeactivate.id, {
        status: "inactive",
      });
      if (!res.ok) throw new Error(res.message);
      await refreshRules();
      showSuccess("Regla desactivada exitosamente");
    } catch (e) {
      showError(
        e instanceof Error ? e.message : "No se pudo desactivar la regla",
      );
    }
  }

  async function activateRule(ruleToActivate: CommissionRule) {
    const validationResult = validateCommissionRuleCandidate(
      {
        id: ruleToActivate.id,
        operationType: ruleToActivate.operationType,
        minAmountCents: ruleToActivate.minAmountCents,
        maxAmountCents: ruleToActivate.maxAmountCents,
        calculationType: "fixed",
        fixedAmountCents: ruleToActivate.fixedAmountCents,
        status: "active",
      },
      rules,
    );

    if (validationResult.errors.length > 0) {
      showError("Conflictos en los límites impiden la activación");
      return;
    }

    try {
      const res = await v2Client.updateCommissionRule(ruleToActivate.id, {
        status: "active",
      });
      if (!res.ok) throw new Error(res.message);
      await refreshRules();
      showSuccess("Regla activada de vuelta");
    } catch (e) {
      showError(e instanceof Error ? e.message : "No se pudo activar la regla");
    }
  }

  async function confirmDeleteRule() {
    if (
      !ruleToDelete ||
      ruleToDelete.hasBeenApplied ||
      ruleToDelete.replacedByRuleId
    ) {
      return;
    }

    try {
      const res = await v2Client.deleteCommissionRule(ruleToDelete.id);
      if (!res.ok) throw new Error(res.message);
      await refreshRules();
      showSuccess("Regla eliminada exitosamente");
    } catch (e) {
      showError(
        e instanceof Error ? e.message : "No se pudo eliminar la regla",
      );
    } finally {
      closeDeleteDialog();
    }
  }

  return (
    <div>
      <PageHeader
        title="Comisiones"
        description="Configura los importes que se cobran según el monto de cada operación."
        action={
          <button
            type="button"
            onClick={() => openDialog({ mode: "add", rule: null })}
            className="btn-primary inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Agregar rango
          </button>
        }
      />

      <div className="space-y-6">
        <CommissionCoverageAlert
          warnings={validation.warnings}
          currentOperationType={operationType}
        />

        <CommissionTabs value={operationType} onChange={setOperationType} />

        <CommissionSummary rules={rules} operationType={operationType} />

        {validation.errors.length > 0 && (
          <section className="cc-panel-inset rounded-xl border-rose-200 px-4 py-3 dark:border-rose-500/40">
            <div className="flex items-start gap-3">
              <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
              <div>
                <p className="text-sm font-semibold text-rose-800 dark:text-rose-300">
                  Hay problemas en la configuración actual.
                </p>
                <ul className="mt-1.5 space-y-1 text-sm text-rose-700 dark:text-rose-200">
                  {validation.errors.map((error, index) => (
                    <li key={`${error.code}-${index}`}>{error.message}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        <CommissionRulesTable
          rules={scopedRules}
          onView={(rule) => openDialog({ mode: "view", rule })}
          onEdit={(rule) =>
            openDialog({
              mode: rule.hasBeenApplied ? "replace" : "edit",
              rule,
            })
          }
          onReplace={(rule) => openDialog({ mode: "replace", rule })}
          onDeactivate={deactivateRule}
          onActivate={activateRule}
          onDelete={openDeleteDialog}
        />

        <CommissionPreview rules={rules} />
      </div>

      {dialogState && (
        <CommissionRuleDialog
          mode={dialogState.mode}
          rule={dialogState.rule}
          operationType={operationType}
          existingRules={rules}
          onClose={closeDialog}
          onSave={saveRule}
        />
      )}

      {ruleToDelete && (
        <CommissionDeleteDialog
          rule={ruleToDelete}
          onCancel={closeDeleteDialog}
          onConfirm={confirmDeleteRule}
        />
      )}
    </div>
  );
}
