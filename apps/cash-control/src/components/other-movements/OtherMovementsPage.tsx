"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { AmountField } from "@/components/shared/AmountField";
import {
  ModalInfoItem,
  ModalSection,
  ModalShell,
} from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { SelectField } from "@/components/shared/SelectField";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge, KpiStatCard, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Eye,
  FilePenLine,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  XCircle,
} from "@/components/system/icons";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import type {
  OtherMovementDirection,
  OtherMovementItem,
} from "@/lib/api-v2/types";
import { parseCurrencyToCents } from "@/lib/commission";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import {
  getOtherMovementBadgeLabel,
  getOtherMovementLabel,
  isOtherMovementExchange,
} from "@/lib/otherMovements";

const BANK_IN_CASH_OUT_PRESETS = [
  "Venta papelería con transferencia",
  "Venta papelería con tarjeta",
  "Cobro de tienda por banco",
  "Cobro de servicio sin comisión",
] as const;

const BANK_OUT_CASH_IN_PRESETS = [
  "Pago a proveedor papelería (repuesto en caja)",
  "Compra de mercancía desde banco (efectivo a caja)",
  "Pago de servicio desde banco (repuesto en caja)",
] as const;

const INCOME_PRESETS = [
  "Abono externo a cuenta",
  "Depósito de terceros sin comisión",
  "Devolución recibida en cuenta",
] as const;

const EXPENSE_PRESETS = [
  "Pago directo sin reposición",
  "Devolución a cliente",
  "Cargo o ajuste bancario",
] as const;

type FormState = {
  direction: OtherMovementDirection;
  resourceId: string;
  amount: string;
  reason: string;
  reference: string;
};

type EditFormState = FormState & {
  editReason: string;
};

const EMPTY_FORM: FormState = {
  direction: "bank_in_cash_out",
  resourceId: "",
  amount: "",
  reason: "",
  reference: "",
};

export function OtherMovementsPage() {
  const { cash, banks, otherMovements, refreshFinancialData } =
    useBusinessFunds();
  const { authenticatedUser, getActiveParticipation } = useMockSession();
  const { currentShift, shifts } = useShift();
  const terminalSession = useTerminalSession();
  const { showSuccess } = useNotification();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Filtros de tabla
  const [search, setSearch] = useState("");
  const [shiftFilter, setShiftFilter] = useState<"current" | "all" | string>(
    "current",
  );
  const hasUserSelectedShiftRef = useRef(false);
  const [directionFilter, setDirectionFilter] = useState<
    "all" | OtherMovementDirection
  >("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "reversed"
  >("all");

  // Modales: Ver detalle / Editar / Revertir
  const [selectedMovement, setSelectedMovement] =
    useState<OtherMovementItem | null>(null);
  const [editingMovement, setEditingMovement] =
    useState<OtherMovementItem | null>(null);
  const [editForm, setEditForm] = useState<EditFormState | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [reversingMovement, setReversingMovement] =
    useState<OtherMovementItem | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [isReversing, setIsReversing] = useState(false);

  const activeShiftId = terminalSession.shiftId ?? currentShift?.id ?? null;
  const isShiftOpen = Boolean(
    terminalSession.hasOpenShift || currentShift?.status === "open",
  );

  useEffect(() => {
    if (hasUserSelectedShiftRef.current) return;
    setShiftFilter(activeShiftId ? "current" : "all");
  }, [activeShiftId]);

  const shiftOptions = useMemo(() => {
    const options: Array<{ value: string; label: string }> = [];
    if (activeShiftId && currentShift) {
      options.push({
        value: "current",
        label: `Turno actual (${currentShift.folio})`,
      });
    }
    options.push({ value: "all", label: "Todos los turnos" });
    for (const shift of shifts
      .filter((s) => s.id !== activeShiftId)
      .slice(0, 15)) {
      const openedDate = new Date(shift.openedAt);
      const shortDate = Number.isNaN(openedDate.getTime())
        ? ""
        : new Intl.DateTimeFormat("es-MX", {
            day: "2-digit",
            month: "short",
          }).format(openedDate);
      options.push({
        value: shift.id,
        label: shortDate ? `${shift.folio} · ${shortDate}` : shift.folio,
      });
    }
    return options;
  }, [activeShiftId, currentShift, shifts]);
  const isOwner = authenticatedUser?.systemRole === "owner";
  const hasActiveParticipation = Boolean(
    authenticatedUser &&
      (isOwner ||
        authenticatedUser.hasActiveParticipation ||
        getActiveParticipation(authenticatedUser.userId)),
  );
  const canOperate = isShiftOpen && hasActiveParticipation;

  // Opciones de cuenta: solo bancos activos (para canjes Banco ↔ Caja) y todas (para ingresos/egresos directos)
  const bankOnlyOptions = useMemo(
    () =>
      banks
        .filter((b) => b.status === "available")
        .map((b) => ({
          value: b.id,
          label: `${b.bankName} (${b.accountName}) · Saldo: ${formatCurrency(b.realBalance)}`,
        })),
    [banks],
  );

  const accountOptions = useMemo(() => {
    const cashOpt = cash.id
      ? [
          {
            value: cash.id,
            label: `Caja 1 · Saldo: ${formatCurrency(cash.physicalBalance)}`,
          },
        ]
      : [];
    return [...bankOnlyOptions, ...cashOpt];
  }, [bankOnlyOptions, cash.id, cash.physicalBalance]);

  // KPIs de los movimientos activos del turno actual (o todos si no hay turno abierto)
  const kpis = useMemo(() => {
    const scope = activeShiftId
      ? otherMovements.filter((m) => m.shiftId === activeShiftId)
      : otherMovements;
    const active = scope.filter((m) => m.status === "active");
    const exchangeMovs = active.filter((m) =>
      isOtherMovementExchange(m.direction),
    );
    const totalExchangeCents = exchangeMovs.reduce(
      (sum, m) => sum + m.amountCents,
      0,
    );
    const totalIncomeCents = active
      .filter((m) => m.direction === "income")
      .reduce((sum, m) => sum + m.amountCents, 0);
    const totalExpenseCents = active
      .filter((m) => m.direction === "expense")
      .reduce((sum, m) => sum + m.amountCents, 0);
    return {
      totalExchangePesos: totalExchangeCents / 100,
      exchangeCount: exchangeMovs.length,
      totalIncomePesos: totalIncomeCents / 100,
      totalExpensePesos: totalExpenseCents / 100,
      netPesos: (totalIncomeCents - totalExpenseCents) / 100,
      activeCount: active.length,
      reversedCount: scope.filter((m) => m.status === "reversed").length,
      scopeLabel: activeShiftId ? "En el turno actual" : "Histórico reciente",
    };
  }, [activeShiftId, otherMovements]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return otherMovements.filter((m) => {
      if (shiftFilter === "current") {
        if (activeShiftId && m.shiftId !== activeShiftId) return false;
      } else if (shiftFilter !== "all" && m.shiftId !== shiftFilter) {
        return false;
      }
      if (directionFilter !== "all" && m.direction !== directionFilter) {
        return false;
      }
      if (statusFilter !== "all" && m.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        m.folio.toLowerCase().includes(q) ||
        m.resourceName.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q) ||
        (m.reference ?? "").toLowerCase().includes(q) ||
        m.createdByName.toLowerCase().includes(q)
      );
    });
  }, [
    activeShiftId,
    directionFilter,
    otherMovements,
    search,
    shiftFilter,
    statusFilter,
  ]);

  const canModifyMovement = (m: OtherMovementItem) =>
    Boolean(
      canOperate &&
        m.status === "active" &&
        activeShiftId &&
        m.shiftId === activeShiftId,
    );

  const resolveOperatorContext = () => ({
    businessId: terminalSession.businessId || undefined,
    workstationId: terminalSession.workstationId || undefined,
    sessionToken: terminalSession.sessionToken || null,
    operatorMemberId:
      terminalSession.operatorMemberId || authenticatedUser?.userId || null,
  });

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canOperate || isSubmitting) return;
    setFormError(null);

    if (!form.resourceId) {
      setFormError(
        "Selecciona la cuenta bancaria o caja que se verá afectada.",
      );
      return;
    }

    const amountCents = parseCurrencyToCents(form.amount);
    if (amountCents === null || amountCents <= 0) {
      setFormError("Ingresa un monto válido mayor a $0.00.");
      return;
    }

    const cleanReason = form.reason.trim();
    if (cleanReason.length < 3) {
      setFormError(
        "Describe el motivo o concepto del movimiento (mínimo 3 caracteres).",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const ctx = resolveOperatorContext();
      const res = await v2Client.registerOtherMovement({
        ...ctx,
        idempotencyKey: `otr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        direction: form.direction,
        resourceId: form.resourceId,
        amountCents,
        reason: cleanReason,
        reference: form.reference.trim() || null,
      });

      if (!res.ok) {
        setFormError(
          res.message || "No se pudo registrar el movimiento en Otros.",
        );
        return;
      }

      await refreshFinancialData();
      setForm({
        ...EMPTY_FORM,
        direction: form.direction,
        resourceId: form.resourceId,
      });
      const amountLabel = formatCurrency(amountCents / 100);
      const successMsg =
        form.direction === "bank_in_cash_out"
          ? `Cobro de tienda registrado (${res.data.folio}): +${amountLabel} en ${res.data.resource_name} y -${amountLabel} en ${res.data.counterpart_resource_name || "Caja 1"} (sin comisión).`
          : form.direction === "bank_out_cash_in"
            ? `Pago de tienda registrado (${res.data.folio}): -${amountLabel} en ${res.data.resource_name} y +${amountLabel} en ${res.data.counterpart_resource_name || "Caja 1"} (sin comisión).`
            : `${form.direction === "income" ? "Ingreso" : "Egreso"} registrado en Otros (${res.data.folio}): ${amountLabel} aplicado en ${res.data.resource_name} sin comisión.`;
      showSuccess(successMsg);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Error inesperado al registrar el movimiento.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function openEditModal(m: OtherMovementItem) {
    if (!canModifyMovement(m)) return;
    setEditingMovement(m);
    setEditForm({
      direction: m.direction,
      resourceId: m.resourceId,
      amount: (m.amountCents / 100).toFixed(2),
      reason: m.reason,
      reference: m.reference ?? "",
      editReason: "",
    });
    setEditError(null);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingMovement || !editForm || isSavingEdit) return;
    setEditError(null);

    if (!editForm.resourceId) {
      setEditError("Selecciona una cuenta válida.");
      return;
    }
    const amountCents = parseCurrencyToCents(editForm.amount);
    if (amountCents === null || amountCents <= 0) {
      setEditError("Ingresa un monto válido mayor a $0.00.");
      return;
    }
    if (editForm.reason.trim().length < 3) {
      setEditError("El motivo o concepto debe tener al menos 3 caracteres.");
      return;
    }
    if (editForm.editReason.trim().length < 3) {
      setEditError(
        "Indica brevemente el motivo de la edición para auditoría (mínimo 3 caracteres).",
      );
      return;
    }

    setIsSavingEdit(true);
    try {
      const ctx = resolveOperatorContext();
      const res = await v2Client.editOtherMovement(editingMovement.id, {
        ...ctx,
        idempotencyKey: `otr-edit-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        direction: editForm.direction,
        resourceId: editForm.resourceId,
        amountCents,
        reason: editForm.reason.trim(),
        reference: editForm.reference.trim() || null,
        editReason: editForm.editReason.trim(),
      });

      if (!res.ok) {
        setEditError(res.message || "No se pudo guardar la edición.");
        return;
      }

      await refreshFinancialData();
      setEditingMovement(null);
      setEditForm(null);
      showSuccess(
        `Movimiento actualizado: se aplicó corrección espejo y quedó vigente el folio ${res.data.folio}.`,
      );
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Error inesperado al editar.",
      );
    } finally {
      setIsSavingEdit(false);
    }
  }

  function openReverseModal(m: OtherMovementItem) {
    if (!canModifyMovement(m)) return;
    setReversingMovement(m);
    setReversalReason("");
    setReversalError(null);
  }

  async function handleConfirmReverse(e: FormEvent) {
    e.preventDefault();
    if (!reversingMovement || isReversing) return;
    setReversalError(null);

    if (reversalReason.trim().length < 3) {
      setReversalError(
        "Indica el motivo de la reversión (mínimo 3 caracteres).",
      );
      return;
    }

    setIsReversing(true);
    try {
      const ctx = resolveOperatorContext();
      const res = await v2Client.reverseOtherMovement(reversingMovement.id, {
        ...ctx,
        idempotencyKey: `otr-rev-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        reversalReason: reversalReason.trim(),
      });

      if (!res.ok) {
        setReversalError(res.message || "No se pudo revertir el movimiento.");
        return;
      }

      await refreshFinancialData();
      const folio = reversingMovement.folio;
      setReversingMovement(null);
      setReversalReason("");
      showSuccess(
        `Movimiento ${folio} revertido con asiento espejo y saldo restaurado.`,
      );
    } catch (err) {
      setReversalError(
        err instanceof Error ? err.message : "Error inesperado al revertir.",
      );
    } finally {
      setIsReversing(false);
    }
  }

  const isFormExchange = isOtherMovementExchange(form.direction);
  const selectedBankForPreview = banks.find((b) => b.id === form.resourceId);
  const previewAmountCents = parseCurrencyToCents(form.amount) ?? 0;
  const previewAmountPesos = previewAmountCents / 100;

  const presets =
    form.direction === "bank_in_cash_out"
      ? BANK_IN_CASH_OUT_PRESETS
      : form.direction === "bank_out_cash_in"
        ? BANK_OUT_CASH_IN_PRESETS
        : form.direction === "income"
          ? INCOME_PRESETS
          : EXPENSE_PRESETS;

  function selectFormDirection(nextDirection: OtherMovementDirection) {
    setFormError(null);
    setForm((prev) => ({
      ...prev,
      direction: nextDirection,
      resourceId:
        isOtherMovementExchange(nextDirection) && prev.resourceId === cash.id
          ? ""
          : prev.resourceId,
    }));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Otros"
        description="Registra cobros o pagos de tienda con canje en caja (Banco ↔ Caja) y movimientos directos sin comisión, manteniendo exactos tus saldos al corte."
      />

      {/* Resumen KPI */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiStatCard
          label="Canjes de tienda"
          value={formatCurrency(kpis.totalExchangePesos)}
          meta={`${kpis.exchangeCount} ${kpis.exchangeCount === 1 ? "canje" : "canjes"} · Neutro en capital`}
          metaTone="blue"
          icon={ArrowLeftRight}
          tone="blue"
        />
        <KpiStatCard
          label="Ingresos directos"
          value={formatCurrency(kpis.totalIncomePesos)}
          meta={kpis.scopeLabel}
          metaTone="mint"
          icon={ArrowDownToLine}
          tone="mint"
        />
        <KpiStatCard
          label="Egresos directos"
          value={formatCurrency(kpis.totalExpensePesos)}
          meta={kpis.scopeLabel}
          metaTone="rose"
          icon={ArrowUpFromLine}
          tone="rose"
        />
        <KpiStatCard
          label="Impacto neto en capital"
          value={
            kpis.netPesos > 0
              ? `+${formatCurrency(kpis.netPesos)}`
              : formatCurrency(kpis.netPesos)
          }
          meta={
            kpis.reversedCount > 0
              ? `Canjes neutros · ${kpis.reversedCount} revertido(s)`
              : "Canjes neutros · Sin comisiones"
          }
          icon={ShieldCheck}
          tone="violet"
        />
      </div>

      {/* Formulario de registro */}
      <SurfaceCard
        title="Registrar movimiento en Otros (sin comisión)"
        subtitle="Elige si el movimiento es un canje entre banco y caja (ej. venta de papelería) o un ajuste directo a una sola cuenta."
        icon={Plus}
        iconTone="blue"
      >
        {!isShiftOpen ? (
          <div className="cc-panel-inset flex flex-col gap-3 rounded-xl border-amber-300/80 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/35">
            <div className="flex items-start gap-3">
              <IconBadge icon={AlertTriangle} tone="amber" size="sm" />
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <p className="font-bold text-sm text-amber-900 dark:text-amber-300">
                  No hay un turno abierto
                </p>
                <p className="mt-0.5">
                  Abre un turno en la estación para poder registrar, editar o
                  revertir movimientos en Otros.
                </p>
              </div>
            </div>
            <Link
              href="/shifts"
              className="btn-primary inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2 text-xs font-bold"
            >
              Ir a Turno actual
            </Link>
          </div>
        ) : !hasActiveParticipation ? (
          <div className="cc-panel-inset flex items-start gap-3 rounded-xl border-amber-300/80 p-4 dark:border-amber-500/35">
            <IconBadge icon={AlertTriangle} tone="amber" size="sm" />
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <p className="font-bold text-sm text-amber-900 dark:text-amber-300">
                Participación inactiva en el turno
              </p>
              <p className="mt-0.5">
                Activa tu participación desde el menú de usuario superior para
                registrar movimientos en el turno actual.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
            {/* Selector de modalidad (4 opciones: 2 canjes atómicos + 2 directos) */}
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => selectFormDirection("bank_in_cash_out")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                  form.direction === "bank_in_cash_out"
                    ? "border-emerald-500 bg-emerald-50/75 ring-2 ring-emerald-500/20 dark:border-emerald-400 dark:bg-emerald-500/15"
                    : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <IconBadge icon={ArrowLeftRight} tone="mint" size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Cobro de tienda por banco
                    </p>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                      Principal
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Banco (+) · Caja 1 (-)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Cliente paga al banco y sacas el efectivo de caja (ej. venta
                    de papelería).
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => selectFormDirection("bank_out_cash_in")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                  form.direction === "bank_out_cash_in"
                    ? "border-blue-500 bg-blue-50/75 ring-2 ring-blue-500/20 dark:border-sky-400 dark:bg-sky-500/15"
                    : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <IconBadge icon={ArrowLeftRight} tone="blue" size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Pago de tienda desde banco
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-blue-700 dark:text-sky-300">
                    Banco (-) · Caja 1 (+)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Pagas desde banco y la tienda repone el efectivo en caja.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => selectFormDirection("income")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                  form.direction === "income"
                    ? "border-teal-500 bg-teal-50/70 ring-2 ring-teal-500/20 dark:border-teal-400 dark:bg-teal-500/15"
                    : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <IconBadge icon={ArrowDownToLine} tone="mint" size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Solo ingreso a cuenta
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Suma solo a la cuenta elegida sin sacar efectivo de otro
                    lado.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => selectFormDirection("expense")}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                  form.direction === "expense"
                    ? "border-rose-500 bg-rose-50/70 ring-2 ring-rose-500/20 dark:border-rose-400 dark:bg-rose-500/15"
                    : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <IconBadge icon={ArrowUpFromLine} tone="rose" size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Solo egreso de cuenta
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Resta de la cuenta sin reposición (baja el capital total).
                  </p>
                </div>
              </button>
            </div>

            {/* Cuenta + Monto */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="other-account"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  {form.direction === "bank_in_cash_out"
                    ? "Banco donde entró el pago *"
                    : form.direction === "bank_out_cash_in"
                      ? "Banco desde donde se pagó *"
                      : "Cuenta afectada *"}
                </label>
                <SelectField
                  id="other-account"
                  value={form.resourceId}
                  onChange={(value) =>
                    setForm((prev) => ({ ...prev, resourceId: value }))
                  }
                  options={[
                    {
                      value: "",
                      label: isFormExchange
                        ? "Selecciona un banco..."
                        : "Selecciona una cuenta...",
                    },
                    ...(isFormExchange ? bankOnlyOptions : accountOptions),
                  ]}
                />
              </div>

              <AmountField
                id="other-amount"
                label="Monto *"
                value={form.amount}
                onChange={(value) =>
                  setForm((prev) => ({ ...prev, amount: value }))
                }
              />
            </div>

            {/* Motivo + Referencia */}
            <div className="grid gap-4 md:grid-cols-[1.4fr_0.6fr]">
              <div>
                <label
                  htmlFor="other-reason"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  Motivo / Concepto *
                </label>
                <input
                  id="other-reason"
                  type="text"
                  value={form.reason}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, reason: e.target.value }))
                  }
                  placeholder={
                    form.direction === "bank_in_cash_out"
                      ? "Ej. Venta papelería pagada con transferencia"
                      : form.direction === "bank_out_cash_in"
                        ? "Ej. Pago a proveedor papelería con reposición en caja"
                        : form.direction === "income"
                          ? "Ej. Abono directo a cuenta sin comisión"
                          : "Ej. Salida directa sin comisión"
                  }
                  className="field-input min-h-11 rounded-xl px-3.5 py-2.5 text-sm"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, reason: preset }))
                      }
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/15 dark:hover:text-sky-300"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="other-reference"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  Referencia / Folio (opcional)
                </label>
                <input
                  id="other-reference"
                  type="text"
                  value={form.reference}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, reference: e.target.value }))
                  }
                  placeholder="Ej. 9600 o Voucher #4821"
                  className="field-input min-h-11 rounded-xl px-3.5 py-2.5 text-sm"
                />
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Útil para identificarlo al auditar el banco en el corte.
                </p>
              </div>
            </div>

            {isFormExchange ? (
              <div className="cc-panel-inset rounded-xl border-blue-200/80 px-4 py-3 text-xs text-slate-600 dark:border-sky-500/35 dark:text-slate-300">
                <p className="font-bold text-slate-900 dark:text-white">
                  Resumen automático en 1 solo asiento (neutro · sin comisión):
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 tabular-nums">
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">
                      {selectedBankForPreview
                        ? selectedBankForPreview.bankName
                        : "Banco elegido"}
                      :
                    </strong>{" "}
                    <span
                      className={
                        form.direction === "bank_in_cash_out"
                          ? "font-bold text-emerald-700 dark:text-emerald-400"
                          : "font-bold text-rose-600 dark:text-rose-400"
                      }
                    >
                      {form.direction === "bank_in_cash_out" ? "+" : "-"}
                      {previewAmountPesos > 0
                        ? formatCurrency(previewAmountPesos)
                        : "$0.00"}
                    </span>
                  </span>
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">
                      Caja 1:
                    </strong>{" "}
                    <span
                      className={
                        form.direction === "bank_in_cash_out"
                          ? "font-bold text-rose-600 dark:text-rose-400"
                          : "font-bold text-emerald-700 dark:text-emerald-400"
                      }
                    >
                      {form.direction === "bank_in_cash_out" ? "-" : "+"}
                      {previewAmountPesos > 0
                        ? formatCurrency(previewAmountPesos)
                        : "$0.00"}
                    </span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Capital total: <strong>$0.00 (sin cambio)</strong> ·
                    Comisión: <strong>$0.00</strong>
                  </span>
                </div>
              </div>
            ) : (
              <div className="cc-panel-inset rounded-xl px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-white">
                  Sin comisión:
                </strong>{" "}
                este movimiento{" "}
                {form.direction === "income"
                  ? "sumará al saldo de la cuenta seleccionada"
                  : "restará del saldo sin reposición (baja el capital total y aparece en el monitor de Estado actual)"}{" "}
                y{" "}
                <strong className="text-slate-900 dark:text-white">
                  no modificará tus Ganancias por comisiones
                </strong>
                .
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="cc-panel-inset flex items-start gap-2.5 rounded-xl border-rose-300/90 p-3.5 text-xs font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Registrando...</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>
                      {form.direction === "bank_in_cash_out"
                        ? "Registrar cobro de tienda"
                        : form.direction === "bank_out_cash_in"
                          ? "Registrar pago de tienda"
                          : form.direction === "income"
                            ? "Registrar ingreso"
                            : "Registrar egreso"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </SurfaceCard>

      {/* Tabla de movimientos de Otros */}
      <SurfaceCard
        title="Movimientos registrados en Otros"
        subtitle={`${filteredMovements.length} ${filteredMovements.length === 1 ? "registro encontrado" : "registros encontrados"}`}
        icon={ArrowLeftRight}
        iconTone="violet"
        noPadding
      >
        {/* Barra de filtros */}
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_0.9fr_0.75fr_0.75fr] dark:border-slate-700/70">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por folio, cuenta, concepto o referencia..."
              className="field-input min-h-10 rounded-xl pl-10 pr-3 text-sm"
            />
          </div>

          <SelectField
            id="other-filter-shift"
            value={shiftFilter}
            onChange={(val) => {
              hasUserSelectedShiftRef.current = true;
              setShiftFilter(val);
            }}
            options={shiftOptions}
          />

          <SelectField
            id="other-filter-direction"
            value={directionFilter}
            onChange={(val) =>
              setDirectionFilter(val as "all" | OtherMovementDirection)
            }
            options={[
              { value: "all", label: "Todos los tipos" },
              {
                value: "bank_in_cash_out",
                label: "Cobro tienda (Banco + / Caja -)",
              },
              {
                value: "bank_out_cash_in",
                label: "Pago tienda (Banco - / Caja +)",
              },
              { value: "income", label: "Solo ingresos" },
              { value: "expense", label: "Solo egresos" },
            ]}
          />

          <SelectField
            id="other-filter-status"
            value={statusFilter}
            onChange={(val) =>
              setStatusFilter(val as "all" | "active" | "reversed")
            }
            options={[
              { value: "all", label: "Todos los estados" },
              { value: "active", label: "Activos" },
              { value: "reversed", label: "Revertidos" },
            ]}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-900/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Folio / Ref.</th>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-4 py-3">Concepto</th>
                <th className="px-4 py-3 text-right">Monto</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Usuario / Fecha</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {filteredMovements.map((m) => {
                const editable = canModifyMovement(m);
                const isExchange = isOtherMovementExchange(m.direction);
                const isIncome = m.direction === "income";
                const isBankIn = m.direction === "bank_in_cash_out";
                const badgeClass =
                  m.direction === "bank_in_cash_out" || isIncome
                    ? "cc-status-ok cc-status-ok-text"
                    : m.direction === "bank_out_cash_in"
                      ? "border border-blue-200 bg-blue-50 text-blue-700 dark:border-sky-500/35 dark:bg-sky-500/15 dark:text-sky-300"
                      : "cc-status-crit cc-status-crit-text";
                return (
                  <tr
                    key={m.id}
                    className={`transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/60 ${
                      m.status === "reversed" ? "opacity-65" : ""
                    }`}
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badgeClass}`}
                      >
                        {isExchange ? (
                          <ArrowLeftRight className="h-3.5 w-3.5" />
                        ) : isIncome ? (
                          <ArrowDownToLine className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpFromLine className="h-3.5 w-3.5" />
                        )}
                        {getOtherMovementBadgeLabel(m.direction)}
                      </span>
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {m.folio}
                      </div>
                      {m.reference && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Ref: {m.reference}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        {m.resourceName}
                        {isExchange && (
                          <span
                            className={`ml-1 text-xs font-bold ${
                              isBankIn
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            ({isBankIn ? "+" : "-"})
                          </span>
                        )}
                      </div>
                      {isExchange && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          ↔ {m.counterpartResourceName || "Caja 1"} (
                          {isBankIn ? "-" : "+"})
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 max-w-[240px]">
                      <p
                        className="truncate text-slate-700 dark:text-slate-200"
                        title={m.reason}
                      >
                        {m.reason}
                      </p>
                      {m.isEdited && (
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-sky-400">
                          <FilePenLine className="h-3 w-3" />
                          Editado
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right font-bold tabular-nums whitespace-nowrap">
                      <span
                        className={
                          m.status === "reversed"
                            ? "line-through text-slate-400 dark:text-slate-500"
                            : isExchange
                              ? "text-slate-900 dark:text-white"
                              : isIncome
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        {isExchange ? "" : isIncome ? "+" : "-"}
                        {formatCurrency(m.amountPesos)}
                      </span>
                      {isExchange && m.status !== "reversed" && (
                        <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          Neutro en capital
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      {m.status === "reversed" ? (
                        <span className="cc-status-crit cc-status-crit-text inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                          <XCircle className="h-3 w-3" />
                          Revertido
                        </span>
                      ) : (
                        <span className="cc-status-ok cc-status-ok-text inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                          Aplicado
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {m.createdByName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDateTime(m.createdAt)}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedMovement(m)}
                          title="Ver detalle"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>

                        {editable && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              title="Editar movimiento"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300 dark:hover:bg-blue-500/25"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>

                            <button
                              type="button"
                              onClick={() => openReverseModal(m)}
                              title="Revertir movimiento"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Revertir
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredMovements.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    No hay movimientos registrados en Otros con los filtros
                    actuales.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      {/* Modal: Ver detalle */}
      {selectedMovement && (
        <ModalShell
          title={`Folio ${selectedMovement.folio}`}
          description="Detalle de movimiento en Otros (sin comisión)"
          onClose={() => setSelectedMovement(null)}
          closeOnOverlayClick
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedMovement(null)}
                className="btn-secondary rounded-xl text-xs font-bold"
              >
                Cerrar
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <ModalSection>
              <div className="grid gap-4 sm:grid-cols-2">
                <ModalInfoItem
                  label="Tipo"
                  value={getOtherMovementBadgeLabel(selectedMovement.direction)}
                />
                <ModalInfoItem
                  label="Estado"
                  value={
                    selectedMovement.status === "reversed"
                      ? "Revertido (cancelado con espejo)"
                      : "Aplicado en cuenta"
                  }
                />
                {isOtherMovementExchange(selectedMovement.direction) ? (
                  <>
                    <ModalInfoItem
                      label="Banco afectado"
                      value={`${selectedMovement.resourceName} (${selectedMovement.direction === "bank_in_cash_out" ? "+" : "-"}${formatCurrency(selectedMovement.amountPesos)})`}
                    />
                    <ModalInfoItem
                      label="Contrapartida en caja"
                      value={`${selectedMovement.counterpartResourceName || "Caja 1"} (${selectedMovement.direction === "bank_in_cash_out" ? "-" : "+"}${formatCurrency(selectedMovement.amountPesos)})`}
                    />
                  </>
                ) : (
                  <>
                    <ModalInfoItem
                      label="Cuenta"
                      value={selectedMovement.resourceName}
                    />
                    <ModalInfoItem
                      label="Monto (sin comisión)"
                      value={formatCurrency(selectedMovement.amountPesos)}
                    />
                  </>
                )}
                <ModalInfoItem
                  label="Motivo / Concepto"
                  value={selectedMovement.reason}
                  className="sm:col-span-2"
                />
                <ModalInfoItem
                  label="Referencia / Folio"
                  value={selectedMovement.reference || "Sin referencia"}
                />
                <ModalInfoItem
                  label="Registrado por"
                  value={`${selectedMovement.createdByName} · ${formatDateTime(selectedMovement.createdAt)}`}
                />
              </div>
            </ModalSection>

            {selectedMovement.previousSnapshot && (
              <ModalSection>
                <p className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-sky-400">
                  Historial de edición (Antes → Después)
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Motivo de edición:{" "}
                  <strong>{selectedMovement.editReason || "—"}</strong>
                  {selectedMovement.editedByName
                    ? ` · Por ${selectedMovement.editedByName}`
                    : ""}
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="cc-panel-inset rounded-lg p-3">
                    <p className="font-bold text-slate-500 dark:text-slate-400">
                      Antes ({selectedMovement.previousSnapshot.folio})
                    </p>
                    <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                      {getOtherMovementLabel(
                        selectedMovement.previousSnapshot.direction,
                      )}{" "}
                      ·{" "}
                      {formatCurrency(
                        selectedMovement.previousSnapshot.amountPesos,
                      )}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      {selectedMovement.previousSnapshot.resourceName}
                      {selectedMovement.previousSnapshot.counterpartResourceName
                        ? ` ↔ ${selectedMovement.previousSnapshot.counterpartResourceName}`
                        : ""}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {selectedMovement.previousSnapshot.reason}
                    </p>
                  </div>
                  <div className="cc-panel-inset rounded-lg p-3">
                    <p className="font-bold text-blue-600 dark:text-sky-400">
                      Después ({selectedMovement.folio})
                    </p>
                    <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                      {getOtherMovementLabel(selectedMovement.direction)} ·{" "}
                      {formatCurrency(selectedMovement.amountPesos)}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      {selectedMovement.resourceName}
                      {selectedMovement.counterpartResourceName
                        ? ` ↔ ${selectedMovement.counterpartResourceName}`
                        : ""}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {selectedMovement.reason}
                    </p>
                  </div>
                </div>
              </ModalSection>
            )}

            {selectedMovement.status === "reversed" && (
              <ModalSection>
                <p className="text-xs font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                  Detalle de reversión
                </p>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
                  {selectedMovement.reversalReason || "Sin motivo especificado"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Revertido por {selectedMovement.reversedByName || "Operador"}
                  {selectedMovement.reversedAt
                    ? ` · ${formatDateTime(selectedMovement.reversedAt)}`
                    : ""}
                </p>
              </ModalSection>
            )}
          </div>
        </ModalShell>
      )}

      {/* Modal: Editar movimiento */}
      {editingMovement && editForm && (
        <ModalShell
          title={`Editar ${editingMovement.folio}`}
          description="El sistema revertirá el asiento original con un espejo exacto y registrará el nuevo movimiento actualizado."
          onClose={isSavingEdit ? undefined : () => setEditingMovement(null)}
          showCloseButton={!isSavingEdit}
        >
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                id="edit-other-direction"
                value={editForm.direction}
                onChange={(val) => {
                  const nextDir = val as OtherMovementDirection;
                  setEditForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          direction: nextDir,
                          resourceId:
                            isOtherMovementExchange(nextDir) &&
                            prev.resourceId === cash.id
                              ? ""
                              : prev.resourceId,
                        }
                      : prev,
                  );
                }}
                options={[
                  {
                    value: "bank_in_cash_out",
                    label: "Cobro tienda (Banco + / Caja -)",
                  },
                  {
                    value: "bank_out_cash_in",
                    label: "Pago tienda (Banco - / Caja +)",
                  },
                  { value: "income", label: "Solo ingreso a cuenta" },
                  { value: "expense", label: "Solo egreso de cuenta" },
                ]}
              />
              <SelectField
                id="edit-other-resource"
                value={editForm.resourceId}
                onChange={(val) =>
                  setEditForm((prev) =>
                    prev ? { ...prev, resourceId: val } : prev,
                  )
                }
                options={
                  isOtherMovementExchange(editForm.direction)
                    ? [
                        { value: "", label: "Selecciona un banco..." },
                        ...bankOnlyOptions,
                      ]
                    : accountOptions
                }
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <AmountField
                id="edit-other-amount"
                label="Monto *"
                value={editForm.amount}
                onChange={(val) =>
                  setEditForm((prev) =>
                    prev ? { ...prev, amount: val } : prev,
                  )
                }
              />
              <div>
                <label
                  htmlFor="edit-other-ref"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  Referencia / Folio (opcional)
                </label>
                <input
                  id="edit-other-ref"
                  type="text"
                  value={editForm.reference}
                  onChange={(e) =>
                    setEditForm((prev) =>
                      prev ? { ...prev, reference: e.target.value } : prev,
                    )
                  }
                  className="field-input min-h-11 rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-other-reason"
                className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Motivo / Concepto *
              </label>
              <input
                id="edit-other-reason"
                type="text"
                value={editForm.reason}
                onChange={(e) =>
                  setEditForm((prev) =>
                    prev ? { ...prev, reason: e.target.value } : prev,
                  )
                }
                className="field-input min-h-11 rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-other-edit-reason"
                className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Motivo de la edición (para auditoría) *
              </label>
              <input
                id="edit-other-edit-reason"
                type="text"
                value={editForm.editReason}
                onChange={(e) =>
                  setEditForm((prev) =>
                    prev ? { ...prev, editReason: e.target.value } : prev,
                  )
                }
                placeholder="Ej. Error de captura en monto o cuenta seleccionada"
                className="field-input min-h-11 rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>

            {editError && (
              <div
                role="alert"
                className="cc-panel-inset flex items-start gap-2 rounded-xl border-rose-300/90 p-3 text-xs font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>{editError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingMovement(null)}
                className="btn-secondary rounded-xl text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="btn-primary inline-flex items-center gap-2 rounded-xl text-xs font-bold disabled:opacity-60"
              >
                {isSavingEdit ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Guardando...</span>
                  </>
                ) : (
                  <span>Guardar cambios</span>
                )}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Modal: Revertir movimiento */}
      {reversingMovement && (
        <ModalShell
          title={`Revertir ${reversingMovement.folio}`}
          description="Se creará un asiento espejo inverso en el libro mayor y el saldo de la cuenta volverá exactamente a su estado anterior."
          headerTone="rose"
          onClose={isReversing ? undefined : () => setReversingMovement(null)}
          showCloseButton={!isReversing}
          maxWidth="md"
        >
          <form
            onSubmit={(e) => void handleConfirmReverse(e)}
            className="space-y-4"
          >
            <div className="cc-panel-inset rounded-xl p-3.5 text-xs space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">
                {getOtherMovementBadgeLabel(reversingMovement.direction)} ·{" "}
                {formatCurrency(reversingMovement.amountPesos)}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                {isOtherMovementExchange(reversingMovement.direction) ? (
                  <>
                    Cuentas:{" "}
                    <strong>
                      {reversingMovement.resourceName} ↔{" "}
                      {reversingMovement.counterpartResourceName || "Caja 1"}
                    </strong>{" "}
                    (se restaurarán ambos saldos)
                  </>
                ) : (
                  <>
                    Cuenta: <strong>{reversingMovement.resourceName}</strong>
                  </>
                )}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Concepto: {reversingMovement.reason}
              </p>
            </div>

            <div>
              <label
                htmlFor="reverse-other-reason"
                className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Motivo de la reversión *
              </label>
              <textarea
                id="reverse-other-reason"
                rows={3}
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                placeholder="Ej. Pago rechazado en terminal o registrado por duplicado"
                className="field-input w-full rounded-xl p-3 text-sm"
              />
            </div>

            {reversalError && (
              <div
                role="alert"
                className="cc-panel-inset flex items-start gap-2 rounded-xl border-rose-300/90 p-3 text-xs font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>{reversalError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isReversing}
                onClick={() => setReversingMovement(null)}
                className="btn-secondary rounded-xl text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isReversing}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
              >
                {isReversing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Revirtiendo...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Confirmar reversión</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
