"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { AmountField } from "@/components/shared/AmountField";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ModalShell } from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge, KpiStatCard, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Eye,
  ListChecks,
  Plus,
  ShieldCheck,
  SystemIcons,
} from "@/components/system/icons";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import {
  centsToPesos,
  filterAdministrativeMovements,
  getAdministrativeMovementsSummary,
  getV2CategoryAccountingHint,
  getV2CategoryLabel,
  parseCurrencyToCents,
} from "@/lib/administrativeMovements";
import type { AdministrativeMovementCategory } from "@/lib/api-v2/types";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import {
  focusFirstInvalidField,
  getValidationFieldProps,
} from "@/lib/formValidationFocus";
import type {
  AdministrativeMovement,
  AdministrativeMovementFilters,
  AdministrativeResource,
} from "@/types/administrativeMovement";
import { AdministrativeMovementDetailsModal } from "./AdministrativeMovementDetailsModal";
import { useBusinessFunds } from "./BusinessFundsContext";

type CreatableV2Category =
  | "funding_in"
  | "expense_out"
  | "transfer_internal"
  | "owner_capital_injection"
  | "owner_drawing_withdrawal";

type FormState = {
  category: CreatableV2Category;
  originResourceId: string;
  destinationResourceId: string;
  amount: string;
  reasonMode: "" | "preset" | "custom";
  explanation: string;
};

type FormErrors = Partial<
  Record<
    | "category"
    | "originResourceId"
    | "destinationResourceId"
    | "amount"
    | "explanation",
    string
  >
>;

const defaultFilters: AdministrativeMovementFilters = {
  search: "",
  movementType: "all",
  v2Category: "all",
  resourceId: "all",
  userName: "all",
  date: "",
};

const movementFormFieldOrder = [
  "category",
  "originResourceId",
  "destinationResourceId",
  "amount",
  "explanation",
] as const;

const CATEGORY_OPTIONS: {
  value: CreatableV2Category;
  label: string;
  shortDesc: string;
  ownerOnly: boolean;
  needsOrigin: boolean;
  needsDestination: boolean;
  presets: string[];
}[] = [
  {
    value: "funding_in",
    label: "Fondeo",
    shortDesc: "Entrada para operar",
    ownerOnly: false,
    needsOrigin: false,
    needsDestination: true,
    presets: [
      "Refuerzo de caja para operar",
      "Fondeo de cuenta bancaria",
      "Cambio / morralla para caja",
    ],
  },
  {
    value: "expense_out",
    label: "Gasto operativo",
    shortDesc: "Resta en Ganancias",
    ownerOnly: false,
    needsOrigin: true,
    needsDestination: false,
    presets: [
      "Pago de servicios (luz, agua, internet)",
      "Papelería e insumos del negocio",
      "Renta o mantenimiento",
      "Pago a proveedor",
    ],
  },
  {
    value: "transfer_internal",
    label: "Traslado interno",
    shortDesc: "Caja 1 ↔ Caja 2 ↔ Bancos",
    ownerOnly: false,
    needsOrigin: true,
    needsDestination: true,
    presets: [
      "Traspaso entre Caja 1 y Caja 2",
      "Traspaso de Caja 2 a banco",
      "Depósito de efectivo de caja a banco",
      "Retiro de banco para surtir caja",
      "Traspaso entre cuentas bancarias",
    ],
  },
  {
    value: "owner_capital_injection",
    label: "Aportación de capital",
    shortDesc: "Inyección del dueño",
    ownerOnly: true,
    needsOrigin: false,
    needsDestination: true,
    presets: [
      "Aportación de capital del dueño",
      "Capital adicional de trabajo",
    ],
  },
  {
    value: "owner_drawing_withdrawal",
    label: "Retiro del dueño",
    shortDesc: "Utilidades / resguardo",
    ownerOnly: true,
    needsOrigin: true,
    needsDestination: false,
    presets: [
      "Retiro de ganancias del día",
      "Retiro personal del dueño",
      "Resguardo de efectivo fuera de caja",
    ],
  },
];

function getCategoryMeta(category: CreatableV2Category) {
  return (
    CATEGORY_OPTIONS.find((item) => item.value === category) ??
    CATEGORY_OPTIONS[0]
  );
}

export function BusinessFundsPage() {
  const { authenticatedUser, getActiveParticipation } = useMockSession();
  const terminalSession = useTerminalSession();
  const { movements, resources, registerMovement } = useBusinessFunds();
  const { currentShift } = useShift();
  const { showSuccess } = useNotification();

  const [filters, setFilters] =
    useState<AdministrativeMovementFilters>(defaultFilters);
  const [form, setForm] = useState<FormState | null>(null);
  const [detail, setDetail] = useState<AdministrativeMovement | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const prefillAppliedRef = useRef(false);

  const isOwner = authenticatedUser?.systemRole === "owner";
  const isEmployee = authenticatedUser?.systemRole === "employee";
  const activeParticipation = authenticatedUser
    ? getActiveParticipation(authenticatedUser.userId)
    : undefined;

  const hasOpenShift =
    terminalSession.hasOpenShift || currentShift?.status === "open";
  const isPostCutOwnerMode = !hasOpenShift && isOwner;
  const canCreateMovement =
    (hasOpenShift && (isOwner || Boolean(activeParticipation))) ||
    isPostCutOwnerMode;

  useEffect(() => {
    if (
      prefillAppliedRef.current ||
      !isOwner ||
      !canCreateMovement ||
      resources.length === 0 ||
      typeof window === "undefined"
    ) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("action") !== "owner_drawing_withdrawal") {
      return;
    }

    prefillAppliedRef.current = true;

    const rawAmount = params.get("amount");
    const parsedAmount = rawAmount ? Number(rawAmount) : NaN;
    const prefilledAmount =
      Number.isFinite(parsedAmount) && parsedAmount > 0
        ? parsedAmount.toFixed(2)
        : "";
    const shiftFolio = params.get("shift")?.trim() ?? "";

    const defaultCash1 =
      resources.find(
        (r) => r.type === "cash" && !r.name.toLowerCase().includes("caja 2"),
      ) ?? resources.find((r) => r.type === "cash");

    setFormError(null);
    setFormErrors({});
    setConfirming(false);
    setIsSubmitting(false);
    setForm({
      category: "owner_drawing_withdrawal",
      originResourceId: defaultCash1?.id ?? "",
      destinationResourceId: "",
      amount: prefilledAmount,
      reasonMode: shiftFolio ? "custom" : "preset",
      explanation: shiftFolio
        ? `Retiro de ganancias del turno ${shiftFolio}`
        : "Retiro de ganancias del día",
    });

    window.history.replaceState({}, "", window.location.pathname);
  }, [canCreateMovement, isOwner, resources]);

  const availableCategories = useMemo(
    () =>
      CATEGORY_OPTIONS.filter((opt) => {
        if (!isOwner && opt.ownerOnly) return false;
        if (!hasOpenShift) {
          return opt.ownerOnly;
        }
        return true;
      }),
    [hasOpenShift, isOwner],
  );

  const summary = useMemo(
    () => getAdministrativeMovementsSummary(movements),
    [movements],
  );
  const filteredMovements = useMemo(
    () => filterAdministrativeMovements(movements, filters),
    [movements, filters],
  );
  const users = useMemo(
    () =>
      Array.from(
        new Set(movements.map((movement) => movement.createdByUserName)),
      ),
    [movements],
  );

  const activeCategoryMeta = form ? getCategoryMeta(form.category) : null;
  const originResource = form?.originResourceId
    ? resources.find((r) => r.id === form.originResourceId)
    : undefined;
  const destinationResource = form?.destinationResourceId
    ? resources.find((r) => r.id === form.destinationResourceId)
    : undefined;
  const amountCents = form ? parseCurrencyToCents(form.amount) : null;

  const originBalanceAfterCents =
    originResource && amountCents !== null
      ? originResource.availableCents - amountCents
      : null;
  const destinationBalanceAfterCents =
    destinationResource && amountCents !== null
      ? destinationResource.availableCents + amountCents
      : null;

  const confirmationDescription = useMemo(() => {
    if (!form || !activeCategoryMeta || amountCents === null) return "";
    const amountLabel = formatCents(amountCents);
    const reasonText = form.explanation.trim()
      ? ` Motivo: ${form.explanation.trim()}.`
      : "";

    if (form.category === "transfer_internal") {
      return `Se trasladarán ${amountLabel} desde ${originResource?.name ?? "origen"} hacia ${destinationResource?.name ?? "destino"}.${reasonText} Saldos disponibles resultantes: ${originResource?.name ?? "Origen"} ${originBalanceAfterCents !== null ? formatCents(originBalanceAfterCents) : "—"} · ${destinationResource?.name ?? "Destino"} ${destinationBalanceAfterCents !== null ? formatCents(destinationBalanceAfterCents) : "—"}.`;
    }

    if (activeCategoryMeta.needsDestination && destinationResource) {
      return `Se registrará "${activeCategoryMeta.label}" por ${amountLabel} hacia ${destinationResource.name}.${reasonText} Saldo disponible después: ${destinationBalanceAfterCents !== null ? formatCents(destinationBalanceAfterCents) : "—"}.`;
    }

    if (activeCategoryMeta.needsOrigin && originResource) {
      return `Se registrará "${activeCategoryMeta.label}" por ${amountLabel} desde ${originResource.name}.${reasonText} Saldo disponible después: ${originBalanceAfterCents !== null ? formatCents(originBalanceAfterCents) : "—"}.`;
    }

    return "";
  }, [
    form,
    activeCategoryMeta,
    amountCents,
    originResource,
    destinationResource,
    originBalanceAfterCents,
    destinationBalanceAfterCents,
  ]);

  if (!authenticatedUser) {
    return null;
  }

  function openCreateForm() {
    if (!canCreateMovement) {
      setFormError(
        !hasOpenShift
          ? "Inicia un turno para registrar movimientos de fondos."
          : "Activa tu participación para registrar movimientos de fondos.",
      );
      return;
    }

    setFormError(null);
    setFormErrors({});
    setConfirming(false);
    setIsSubmitting(false);
    setForm({
      category: hasOpenShift ? "funding_in" : "owner_drawing_withdrawal",
      originResourceId: "",
      destinationResourceId: "",
      amount: "",
      reasonMode: "",
      explanation: "",
    });
  }

  function requestConfirm() {
    if (!form || !activeCategoryMeta) return;

    const validation = validateForm({
      form,
      meta: activeCategoryMeta,
      originResource,
      destinationResource,
      amountCents,
      canCreateMovement,
    });

    setFormErrors(validation.errors);
    setFormError(validation.formError);

    if (!validation.isValid) {
      focusFirstInvalidField({
        errors: validation.errors,
        fieldOrder: movementFormFieldOrder,
        fieldSelector: {
          explanation:
            form.reasonMode === "custom"
              ? "#business-funds-explanation"
              : '[data-validation-field="explanation"]',
        },
      });
      return;
    }

    setConfirming(true);
  }

  async function submitMovement() {
    if (
      !canCreateMovement ||
      isSubmitting ||
      !form ||
      !activeCategoryMeta ||
      !authenticatedUser
    ) {
      return;
    }

    const parsedAmountCents = parseCurrencyToCents(form.amount);
    if (parsedAmountCents === null || parsedAmountCents <= 0) {
      setFormErrors({ amount: "Ingresa un monto válido mayor a cero." });
      setConfirming(false);
      return;
    }

    setIsSubmitting(true);
    const result = await registerMovement({
      v2Category: form.category,
      originResourceId: activeCategoryMeta.needsOrigin
        ? form.originResourceId
        : null,
      destinationResourceId: activeCategoryMeta.needsDestination
        ? form.destinationResourceId
        : null,
      amountCents: parsedAmountCents,
      explanation: form.explanation,
      createdByUserId: authenticatedUser.userId,
      createdByUserName: authenticatedUser.userName,
      businessId: terminalSession.businessId || undefined,
      workstationId: terminalSession.workstationId || undefined,
      sessionToken: terminalSession.sessionToken,
    });

    if (!result.success) {
      setFormError(
        result.error ??
          "No fue posible registrar el movimiento en el libro mayor.",
      );
      setConfirming(false);
      setIsSubmitting(false);
      return;
    }

    if (terminalSession.businessId && terminalSession.workstationId) {
      await terminalSession.refreshStatus(
        terminalSession.businessId,
        terminalSession.workstationId,
      );
    }
    setForm(null);
    setConfirming(false);
    setFormError(null);
    setFormErrors({});
    setIsSubmitting(false);
    showSuccess("Movimiento registrado correctamente.");
  }

  return (
    <div>
      <PageHeader
        title="Fondos del negocio"
        description={
          isEmployee
            ? "Registra fondeos, gastos operativos y traslados internos de dinero entre Caja 1, Caja 2 y bancos."
            : "Control contable de fondeos, gastos operativos, traslados internos, aportaciones de capital y retiros del dueño."
        }
        action={
          <div className="flex flex-col items-start gap-2 lg:items-end">
            <button
              type="button"
              className="btn-primary"
              onClick={openCreateForm}
              disabled={!canCreateMovement}
            >
              <Plus className="h-4 w-4" />
              {isPostCutOwnerMode
                ? "Retiro del dueño / Capital"
                : "Nuevo movimiento"}
            </button>
            {isPostCutOwnerMode && (
              <p className="max-w-xs text-xs font-medium text-blue-700 dark:text-sky-300">
                Turno cerrado: puedes registrar{" "}
                <strong>Retiro del dueño</strong> o{" "}
                <strong>Aportación de capital</strong> antes del siguiente
                turno.
              </p>
            )}
            {!canCreateMovement && (
              <p className="max-w-xs text-sm font-medium text-amber-700 dark:text-amber-300">
                {!hasOpenShift
                  ? "Inicia un turno para registrar movimientos de fondos."
                  : "Activa tu participación para registrar movimientos de fondos."}
              </p>
            )}
          </div>
        }
      />

      <div className="space-y-6">
        {isOwner && (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <KpiStatCard
              label="Entradas y fondeos hoy"
              value={formatCents(summary.incomeTodayCents)}
              meta="Fondeos y aportaciones de capital"
              icon={ArrowDownToLine}
              tone="mint"
            />
            <KpiStatCard
              label="Salidas y retiros hoy"
              value={formatCents(summary.withdrawalTodayCents)}
              meta={
                summary.expensesTodayCents > 0
                  ? `Incluye ${formatCents(summary.expensesTodayCents)} en gastos operativos`
                  : "Gastos operativos y retiros del dueño"
              }
              icon={ArrowUpFromLine}
              tone="rose"
            />
            <KpiStatCard
              label="Traslados internos hoy"
              value={formatCents(summary.transfersTodayCents)}
              meta="Caja 1 ↔ Caja 2 ↔ Bancos (neutro)"
              icon={ArrowLeftRight}
              tone="blue"
            />
            <KpiStatCard
              label="Movimientos hoy"
              value={String(summary.movementsToday)}
              meta={`Balance neto: ${formatCents(summary.netTodayCents)}`}
              metaTone={summary.netTodayCents >= 0 ? "mint" : "rose"}
              icon={ListChecks}
              tone="violet"
            />
          </section>
        )}

        <section className="cc-surface-card p-4">
          <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
            <input
              className="field-input"
              placeholder="Buscar por folio, motivo, recurso o usuario"
              value={filters.search}
              onChange={(event) =>
                setFilters({ ...filters, search: event.target.value })
              }
            />
            <Select
              value={filters.v2Category ?? "all"}
              onChange={(v2Category) =>
                setFilters({
                  ...filters,
                  v2Category:
                    v2Category as AdministrativeMovementFilters["v2Category"],
                })
              }
              options={[
                ["all", "Todas las categorías"],
                ["funding_in", "Fondeo"],
                ["expense_out", "Gasto operativo"],
                ["transfer_internal", "Traslado interno"],
                ["owner_capital_injection", "Aportación de capital"],
                ["owner_drawing_withdrawal", "Retiro del dueño"],
                ["reconciliation_adjustment", "Ajuste de conciliación"],
              ]}
            />
            <Select
              value={filters.resourceId}
              onChange={(resourceId) => setFilters({ ...filters, resourceId })}
              options={[
                ["all", "Todos los recursos"],
                ...resources.map(
                  (resource) => [resource.id, resource.name] as const,
                ),
              ]}
            />
            <Select
              value={filters.userName}
              onChange={(userName) => setFilters({ ...filters, userName })}
              options={[
                ["all", "Realizado por"],
                ...users.map((user) => [user, user] as const),
              ]}
            />
            <input
              className="field-input"
              type="date"
              value={filters.date}
              onChange={(event) =>
                setFilters({ ...filters, date: event.target.value })
              }
            />
          </div>
        </section>

        <SurfaceCard
          title="Movimientos de fondos"
          subtitle={`${filteredMovements.length} ${filteredMovements.length === 1 ? "movimiento encontrado" : "movimientos encontrados"}`}
          icon={SystemIcons.fundsTransfer}
          iconTone="blue"
          noPadding
        >
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Fecha y hora</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3">Recurso</th>
                  <th className="px-4 py-3">Monto</th>
                  <th className="px-4 py-3">Realizado por</th>
                  <th className="px-4 py-3">Motivo</th>
                  <th className="px-4 py-3 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {filteredMovements.map((movement) => (
                  <MovementRow
                    key={movement.id}
                    movement={movement}
                    onView={() => setDetail(movement)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-700/70 lg:hidden">
            {filteredMovements.map((movement) => (
              <div key={movement.id} className="p-4">
                <MovementCard
                  movement={movement}
                  onView={() => setDetail(movement)}
                />
              </div>
            ))}
          </div>
          {filteredMovements.length === 0 && (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No se encontraron movimientos de fondos con los filtros
              seleccionados.
            </p>
          )}
        </SurfaceCard>

        <div className="cc-panel-inset flex items-start gap-3 rounded-xl border-dashed px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
          <IconBadge icon={ShieldCheck} tone="blue" size="xs" />
          <p>
            <strong className="font-semibold text-slate-800 dark:text-white">
              Contabilidad inmutable:{" "}
            </strong>
            Los{" "}
            <strong className="font-medium text-slate-900 dark:text-white">
              Gastos operativos
            </strong>{" "}
            descuentan automáticamente de la utilidad en{" "}
            <em>Ganancias y reportes</em>. Los fondeos, traslados internos,
            aportaciones de capital y retiros del dueño ajustan tu liquidez sin
            alterar la ganancia del día. Por auditoría contable, los movimientos
            no se editan; si requieres corregir un monto, registra un
            contra-movimiento.
          </p>
        </div>
      </div>

      {form && !confirming && activeCategoryMeta && (
        <MovementFormModal
          form={form}
          meta={activeCategoryMeta}
          availableCategories={availableCategories}
          formError={formError}
          formErrors={formErrors}
          resources={resources}
          originResource={originResource}
          destinationResource={destinationResource}
          originBalanceAfterCents={originBalanceAfterCents}
          destinationBalanceAfterCents={destinationBalanceAfterCents}
          onChange={(updates) =>
            setForm((current) => {
              setFormError(null);
              setFormErrors({});
              return current ? { ...current, ...updates } : current;
            })
          }
          onClose={() => setForm(null)}
          onSubmit={requestConfirm}
        />
      )}

      <ConfirmDialog
        isOpen={confirming && Boolean(form && activeCategoryMeta)}
        title={
          activeCategoryMeta
            ? `Confirmar ${activeCategoryMeta.label.toLowerCase()}`
            : "Confirmar movimiento"
        }
        description={confirmationDescription}
        confirmLabel="Registrar movimiento"
        cancelLabel="Cancelar"
        onConfirm={submitMovement}
        onCancel={() => {
          setConfirming(false);
          setIsSubmitting(false);
        }}
        isConfirmDisabled={isSubmitting || !canCreateMovement}
      />

      <AdministrativeMovementDetailsModal
        movement={detail}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}

function validateForm({
  form,
  meta,
  originResource,
  destinationResource,
  amountCents,
  canCreateMovement,
}: {
  form: FormState;
  meta: (typeof CATEGORY_OPTIONS)[number];
  originResource: AdministrativeResource | undefined;
  destinationResource: AdministrativeResource | undefined;
  amountCents: number | null;
  canCreateMovement: boolean;
}): { isValid: boolean; errors: FormErrors; formError: string | null } {
  const errors: FormErrors = {};
  let formError: string | null = null;

  if (!canCreateMovement) {
    formError =
      "Inicia un turno y activa tu participación para registrar movimientos de fondos.";
  }

  if (meta.needsOrigin && !originResource) {
    errors.originResourceId = "Selecciona el recurso de origen.";
  }

  if (meta.needsDestination && !destinationResource) {
    errors.destinationResourceId = "Selecciona el recurso de destino.";
  }

  if (
    form.category === "transfer_internal" &&
    originResource &&
    destinationResource &&
    originResource.id === destinationResource.id
  ) {
    errors.destinationResourceId =
      "El recurso de destino debe ser distinto al de origen.";
  }

  if (form.amount.trim() === "") {
    errors.amount = "El monto es obligatorio.";
  } else if (amountCents === null) {
    errors.amount = "Ingresa un monto válido.";
  } else if (amountCents <= 0) {
    errors.amount = "El monto debe ser mayor que cero.";
  }

  if (
    meta.needsOrigin &&
    originResource &&
    amountCents !== null &&
    amountCents > originResource.availableCents
  ) {
    errors.amount = `Fondos insuficientes en ${originResource.name} (disponible: ${formatCents(originResource.availableCents)}).`;
  }

  if (form.reasonMode === "") {
    errors.explanation = "Selecciona un motivo.";
  } else if (form.reasonMode === "custom" && !form.explanation.trim()) {
    errors.explanation = "Escribe el motivo del movimiento.";
  } else if (!form.explanation.trim()) {
    errors.explanation = "Selecciona un motivo.";
  }

  return {
    isValid: Object.keys(errors).length === 0 && formError === null,
    errors,
    formError,
  };
}

function MovementRow({
  movement,
  onView,
}: {
  movement: AdministrativeMovement;
  onView: () => void;
}) {
  const isTransfer = movement.v2Category === "transfer_internal";
  const isIncome = movement.movementType === "income";

  return (
    <tr className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/60">
      <td className="px-4 py-4 text-slate-600 dark:text-slate-300">
        <div>{formatDateTime(movement.createdAt)}</div>
        {movement.folio && (
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 dark:text-slate-500">
            {movement.folio}
          </div>
        )}
      </td>
      <td className="px-4 py-4">
        <CategoryBadge
          category={movement.v2Category}
          fallbackType={movement.movementType}
        />
      </td>
      <td className="px-4 py-4 font-semibold text-slate-900 dark:text-white">
        {isTransfer ? (
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeftRight className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            {movement.resourceName}
          </span>
        ) : (
          movement.resourceName
        )}
      </td>
      <td
        className={`px-4 py-4 font-bold tabular-nums ${
          isTransfer
            ? "text-sky-700 dark:text-sky-400"
            : isIncome
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-rose-700 dark:text-rose-400"
        }`}
      >
        {isTransfer ? "" : isIncome ? "+" : "-"}
        {formatCents(movement.amountCents)}
      </td>
      <td className="px-4 py-4 text-slate-600 dark:text-slate-300">
        {movement.createdByUserName}
      </td>
      <td className="max-w-xs truncate px-4 py-4 text-slate-600 dark:text-slate-300">
        {movement.explanation ?? "Sin motivo"}
      </td>
      <td className="px-4 py-4">
        <div className="flex justify-end">
          <button
            type="button"
            aria-label="Ver detalle"
            title="Ver detalle"
            onClick={onView}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <Eye className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}

function MovementCard({
  movement,
  onView,
}: {
  movement: AdministrativeMovement;
  onView: () => void;
}) {
  const isTransfer = movement.v2Category === "transfer_internal";
  const isIncome = movement.movementType === "income";

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CategoryBadge
            category={movement.v2Category}
            fallbackType={movement.movementType}
          />
          <p className="mt-2 font-semibold text-slate-950 dark:text-white">
            {movement.resourceName}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {formatDateTime(movement.createdAt)}
            {movement.folio ? ` · ${movement.folio}` : ""}
          </p>
        </div>
        <p
          className={`font-bold tabular-nums ${
            isTransfer
              ? "text-sky-700 dark:text-sky-400"
              : isIncome
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-700 dark:text-rose-400"
          }`}
        >
          {isTransfer ? "" : isIncome ? "+" : "-"}
          {formatCents(movement.amountCents)}
        </p>
      </div>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {movement.explanation ?? "Sin motivo"}
      </p>
      <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Realizado por: {movement.createdByUserName}</span>
        <button
          type="button"
          className="font-semibold text-blue-600 underline dark:text-sky-400"
          onClick={onView}
        >
          Ver detalle
        </button>
      </div>
    </div>
  );
}

function MovementFormModal({
  form,
  meta,
  availableCategories,
  formError,
  formErrors,
  resources,
  originResource,
  destinationResource,
  originBalanceAfterCents,
  destinationBalanceAfterCents,
  onChange,
  onClose,
  onSubmit,
}: {
  form: FormState;
  meta: (typeof CATEGORY_OPTIONS)[number];
  availableCategories: typeof CATEGORY_OPTIONS;
  formError: string | null;
  formErrors: FormErrors;
  resources: AdministrativeResource[];
  originResource: AdministrativeResource | undefined;
  destinationResource: AdministrativeResource | undefined;
  originBalanceAfterCents: number | null;
  destinationBalanceAfterCents: number | null;
  onChange: (updates: Partial<FormState>) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const destinationOptions =
    form.category === "transfer_internal" && form.originResourceId
      ? resources.filter((r) => r.id !== form.originResourceId)
      : resources;

  return (
    <ModalShell
      title="Nuevo movimiento de fondos"
      description="Registra entradas, gastos operativos, traslados internos o movimientos patrimoniales del negocio."
      onClose={onClose}
      maxWidth="lg"
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-primary" onClick={onSubmit}>
            Continuar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {formError && (
          <div className="cc-panel-inset flex items-center gap-2.5 rounded-xl border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-500/40 dark:text-rose-300">
            <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
            <span>{formError}</span>
          </div>
        )}

        <div>
          <span className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-200">
            Categoría del movimiento
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {availableCategories.map((option) => {
              const selected = form.category === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() =>
                    onChange({
                      category: option.value,
                      originResourceId: "",
                      destinationResourceId: "",
                      reasonMode: "",
                      explanation: "",
                    })
                  }
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    selected
                      ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                      : "cc-panel-inset text-slate-800 hover:border-slate-300 dark:text-slate-100 dark:hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">
                      {option.label}
                    </span>
                    {option.ownerOnly && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          selected
                            ? "bg-white/20 text-white"
                            : "bg-indigo-50 text-indigo-700 dark:bg-violet-500/20 dark:text-violet-300"
                        }`}
                      >
                        Dueño
                      </span>
                    )}
                  </div>
                  <p
                    className={`mt-0.5 text-xs ${
                      selected
                        ? "text-blue-100"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {option.shortDesc}
                  </p>
                </button>
              );
            })}
          </div>
          <p
            className={`cc-panel-inset mt-2 rounded-lg px-3 py-2 text-xs ${
              form.category === "expense_out"
                ? "border-amber-200 text-amber-900 dark:border-amber-500/35 dark:text-amber-300"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {getV2CategoryAccountingHint(form.category)}
          </p>
        </div>

        <div
          className={`grid gap-3 ${
            meta.needsOrigin && meta.needsDestination ? "sm:grid-cols-2" : ""
          }`}
        >
          {meta.needsOrigin && (
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              {meta.needsDestination
                ? "Recurso origen (sale dinero)"
                : "Recurso de donde sale el dinero"}
              <select
                className="field-input mt-1.5"
                value={form.originResourceId}
                {...getValidationFieldProps("originResourceId")}
                onChange={(event) => {
                  const nextOrigin = event.target.value;
                  onChange({
                    originResourceId: nextOrigin,
                    destinationResourceId:
                      form.destinationResourceId === nextOrigin
                        ? ""
                        : form.destinationResourceId,
                  });
                }}
              >
                <option value="">Selecciona un recurso</option>
                {resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.name} (Disp:{" "}
                    {formatCents(resource.availableCents)})
                  </option>
                ))}
              </select>
              {formErrors.originResourceId && (
                <FieldError message={formErrors.originResourceId} />
              )}
            </label>
          )}

          {meta.needsDestination && (
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              {meta.needsOrigin
                ? "Recurso destino (entra dinero)"
                : "Recurso al que entra el dinero"}
              <select
                className="field-input mt-1.5"
                value={form.destinationResourceId}
                {...getValidationFieldProps("destinationResourceId")}
                onChange={(event) =>
                  onChange({ destinationResourceId: event.target.value })
                }
              >
                <option value="">Selecciona un recurso</option>
                {destinationOptions.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.name} (Disp:{" "}
                    {formatCents(resource.availableCents)})
                  </option>
                ))}
              </select>
              {formErrors.destinationResourceId && (
                <FieldError message={formErrors.destinationResourceId} />
              )}
            </label>
          )}
        </div>

        <div {...getValidationFieldProps("amount")}>
          <AmountField
            id="business-funds-amount"
            label="Monto"
            value={form.amount}
            onChange={(amount) => onChange({ amount })}
            placeholder="0.00"
            error={formErrors.amount}
          />
        </div>

        {(originResource || destinationResource) && (
          <div className="cc-panel-inset space-y-2 rounded-xl p-3 text-xs text-slate-600 dark:text-slate-300">
            {originResource && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-slate-800 dark:text-white">
                    {originResource.name}
                  </strong>{" "}
                  (actual: {formatCents(originResource.availableCents)})
                </span>
                {originBalanceAfterCents !== null && (
                  <span
                    className={`font-semibold tabular-nums ${
                      originBalanceAfterCents < 0
                        ? "text-rose-700 dark:text-rose-400"
                        : "text-slate-900 dark:text-white"
                    }`}
                  >
                    Después: {formatCents(originBalanceAfterCents)}
                  </span>
                )}
              </div>
            )}
            {destinationResource && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-slate-800 dark:text-white">
                    {destinationResource.name}
                  </strong>{" "}
                  (actual: {formatCents(destinationResource.availableCents)})
                </span>
                {destinationBalanceAfterCents !== null && (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    Después: {formatCents(destinationBalanceAfterCents)}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <div>
          <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
            Motivo
          </span>
          <div
            className="mt-2 flex flex-wrap gap-2"
            data-validation-field="explanation"
          >
            {meta.presets.map((preset) => {
              const selected =
                form.reasonMode === "preset" && form.explanation === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    onChange({ reasonMode: "preset", explanation: preset })
                  }
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "cc-panel-inset text-slate-700 hover:border-slate-300 dark:text-slate-200 dark:hover:border-slate-600"
                  }`}
                >
                  {preset}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() =>
                onChange({
                  reasonMode: "custom",
                  explanation:
                    form.reasonMode === "custom" ? form.explanation : "",
                })
              }
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                form.reasonMode === "custom"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "cc-panel-inset text-slate-700 hover:border-slate-300 dark:text-slate-200 dark:hover:border-slate-600"
              }`}
            >
              Otro motivo
            </button>
          </div>

          {form.reasonMode === "custom" && (
            <textarea
              id="business-funds-explanation"
              rows={2}
              className="field-input mt-2"
              placeholder="Describe brevemente el motivo de este movimiento..."
              value={form.explanation}
              onChange={(event) =>
                onChange({ explanation: event.target.value })
              }
            />
          )}
          {formErrors.explanation && (
            <FieldError message={formErrors.explanation} />
          )}
        </div>
      </div>
    </ModalShell>
  );
}

function CategoryBadge({
  category,
  fallbackType,
}: {
  category?: AdministrativeMovementCategory;
  fallbackType?: "income" | "withdrawal";
}) {
  const label = getV2CategoryLabel(category, fallbackType);
  let style =
    "bg-slate-100 text-slate-700 dark:bg-slate-700/60 dark:text-slate-200";

  if (category === "funding_in" || category === "owner_capital_injection") {
    style =
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30";
  } else if (category === "expense_out") {
    style =
      "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30";
  } else if (category === "owner_drawing_withdrawal") {
    style =
      "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30";
  } else if (category === "transfer_internal") {
    style =
      "bg-sky-50 text-sky-700 ring-1 ring-sky-200/70 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30";
  } else if (category === "reconciliation_adjustment") {
    style =
      "bg-purple-50 text-purple-700 ring-1 ring-purple-200/70 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-500/30";
  } else if (fallbackType === "income") {
    style =
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300";
  } else if (fallbackType === "withdrawal") {
    style = "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300";
  }

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}
    >
      {label}
    </span>
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly (readonly [string, string])[];
}) {
  return (
    <select
      className="field-input"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map(([optionValue, label]) => (
        <option key={optionValue} value={optionValue}>
          {label}
        </option>
      ))}
    </select>
  );
}

function FieldError({ message }: { message: string }) {
  return (
    <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
      {message}
    </p>
  );
}

function formatCents(value: number): string {
  return formatCurrency(centsToPesos(value));
}
