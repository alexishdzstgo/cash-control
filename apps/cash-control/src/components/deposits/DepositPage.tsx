"use client";

import { useEffect, useRef, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useCommissionRules } from "@/components/commissions/CommissionRulesContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import {
  ModalInfoItem,
  ModalSection,
  ModalShell,
} from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { OperationConfirmModal } from "@/components/shared/OperationConfirmModal";
import { PageHeader } from "@/components/shared/PageHeader";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge } from "@/components/system";
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
} from "@/components/system/icons";
import { getBankLabel } from "@/config/banks";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import {
  calculateCommission,
  centsToPesos,
  NO_COMMISSION_RULE_MESSAGE,
  parseCurrencyToCents,
} from "@/lib/commission";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { focusFirstInvalidField } from "@/lib/formValidationFocus";
import { type DepositFormData, initialDepositFormData } from "@/types/deposit";
import type { Operation } from "@/types/operation";
import { DepositForm } from "./DepositForm";

const DUPLICATE_DEPOSIT_WINDOW_MS = 10 * 60 * 1000;
const depositFieldOrder = [
  "amount",
  "emissionBank",
  "destinationAccountLast4",
  "whatsappLast4",
] as const;

function buildInitialForm(): DepositFormData {
  return {
    ...initialDepositFormData,
    bankFolio: "Se asignará automáticamente",
  };
}

export function DepositPage() {
  const { rules: commissionRules } = useCommissionRules();
  const {
    banks,
    operations,
    addOperation,
    resetVersion,
    refreshFinancialData,
    cash,
  } = useBusinessFunds();
  const { authenticatedUser } = useMockSession();
  const terminalSession = useTerminalSession();
  const [formData, setFormData] = useState<DepositFormData>(() =>
    buildInitialForm(),
  );
  const { currentShift } = useShift();
  const canOperate =
    Boolean(terminalSession.hasOpenShift && terminalSession.hasValidSession) ||
    currentShift?.status === "open";
  const { showSuccess } = useNotification();
  const [operationError, setOperationError] = useState<string | null>(null);
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [possibleDuplicate, setPossibleDuplicate] = useState<Operation | null>(
    null,
  );
  const submitLockRef = useRef(false);

  const receivedBy =
    terminalSession.operatorName ||
    authenticatedUser?.userName ||
    "Usuario no disponible";
  const amountCents = parseCurrencyToCents(formData.amount) ?? 0;
  const amount = centsToPesos(amountCents);
  const commissionCalculation =
    amountCents > 0
      ? calculateCommission({
          amountCents,
          operationType: "deposito",
          rules: commissionRules,
        })
      : null;
  const commission =
    commissionCalculation === null
      ? null
      : centsToPesos(commissionCalculation.commissionAmountCents);

  const isAccountLast4Valid = /^\d{4}$/.test(formData.destinationAccountLast4);
  const isWhatsappLast4Valid =
    formData.whatsappLast4 === "" || /^\d{4}$/.test(formData.whatsappLast4);
  const isReadyToRegister =
    amount > 0 &&
    commissionCalculation !== null &&
    formData.emissionBank !== "" &&
    isAccountLast4Valid &&
    isWhatsappLast4Valid &&
    authenticatedUser !== null;
  const validationErrors = showValidationErrors
    ? getDepositValidationErrors({
        formData,
        amount,
        hasCommissionRule: commissionCalculation !== null,
      })
    : {};

  useEffect(() => {
    if (resetVersion === 0) return;
    setFormData(buildInitialForm());
    setOperationError(null);
    setShowValidationErrors(false);
    setIsConfirmModalOpen(false);
    setPossibleDuplicate(null);
    setIsSubmitting(false);
    submitLockRef.current = false;
  }, [resetVersion]);

  function resetForm() {
    setFormData(buildInitialForm());
    setOperationError(null);
    setShowValidationErrors(false);
    setIsConfirmModalOpen(false);
  }

  function handleRequestConfirmation({ skipDuplicateCheck = false } = {}) {
    if (!canOperate || submitLockRef.current) return;
    setOperationError(null);

    if (!isReadyToRegister || commissionCalculation === null) {
      const errors = getDepositValidationErrors({
        formData,
        amount,
        hasCommissionRule: commissionCalculation !== null,
      });
      setShowValidationErrors(true);
      focusFirstInvalidField({
        errors,
        fieldOrder: depositFieldOrder,
        fieldSelector: {
          amount: "#deposit-amount",
          emissionBank: "#deposit-bank",
          destinationAccountLast4: "#deposit-account-last-4",
          whatsappLast4: "#deposit-whatsapp-last-4",
        },
      });
      return;
    }

    if (!skipDuplicateCheck) {
      const duplicate = findPossibleDuplicateDeposit({
        operations,
        formData,
        amount,
      });
      if (duplicate) {
        setPossibleDuplicate(duplicate);
        return;
      }
    }

    setPossibleDuplicate(null);
    setIsConfirmModalOpen(true);
  }

  async function registerDeposit() {
    if (!canOperate || submitLockRef.current || commissionCalculation === null)
      return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setPossibleDuplicate(null);
    setOperationError(null);

    try {
      let bId = terminalSession.businessId;
      let wId = terminalSession.workstationId;
      let token = terminalSession.sessionToken;
      let opMemberId = terminalSession.operatorMemberId;

      // Sincronizar con el token activo en sessionStorage de la pestaña actual
      if (typeof window !== "undefined") {
        const raw = sessionStorage.getItem("cash_control_v2_terminal_session");
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed.token) {
              token = parsed.token;
            }
            if (parsed.workstationId) {
              wId = parsed.workstationId;
            }
            if (parsed.operatorMemberId) {
              opMemberId = parsed.operatorMemberId;
            }
          } catch {}
        }
      }

      if (!bId || !wId) {
        const ownerRes = await v2Client.getOwnerSession();
        if (ownerRes.ok && ownerRes.data) {
          if (!bId) bId = ownerRes.data.businessId;
          if (!wId && ownerRes.data.defaultWorkstation) {
            wId = ownerRes.data.defaultWorkstation.id;
          }
        }
      }

      if (!bId || !wId) {
        setOperationError(
          "No se pudo identificar la empresa o estación de trabajo activa.",
        );
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      let sourceCashId = cash.id;
      if (!sourceCashId) {
        const treasuryRes = await v2Client.getTreasuryResources();
        if (treasuryRes.ok && treasuryRes.data) {
          const cashBox =
            treasuryRes.data.find(
              (r) => r.type === "cash_box" && r.code !== "CASH-RESERVE",
            ) ?? treasuryRes.data.find((r) => r.type === "cash_box");
          if (cashBox) sourceCashId = cashBox.id;
        }
      }

      if (!sourceCashId) {
        setOperationError(
          "No se encontró una caja física activa en la tesorería.",
        );
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      const destinationBankId = formData.emissionBank;
      if (!destinationBankId) {
        setOperationError("Selecciona un banco de emisión.");
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      const idempotencyKey = `cust-dep-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const receiverName =
        formData.receiverName.trim() ||
        `Beneficiario cta ****${formData.destinationAccountLast4}`;

      const result = await v2Client.registerCustomerOperation({
        businessId: bId,
        workstationId: wId,
        idempotencyKey,
        type: "deposit",
        amountCents,
        sourceResourceId: sourceCashId,
        destinationResourceId: destinationBankId,
        senderName: "Cliente en efectivo",
        receiverName,
        sessionToken: token,
        operatorMemberId: opMemberId,
        customerAccountRef: `****${formData.destinationAccountLast4}`,
        whatsappLast4: formData.whatsappLast4.trim() || null,
        bankFolio: null,
        notes: formData.observations.trim() || null,
      });

      if (!result.ok) {
        setOperationError(
          result.message || "Error al procesar el depósito en el servidor.",
        );
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      const confirmedData = result.data;
      const returnedFolio = confirmedData.folio;
      const confirmedAmount = centsToPesos(confirmedData.amount_cents);
      const confirmedCommission = centsToPesos(confirmedData.commission_cents);
      const confirmedTotal = centsToPesos(confirmedData.total_cents);

      await refreshFinancialData();

      const confirmedOperation: Operation = {
        id: confirmedData.operation_id,
        shiftId: currentShift?.id,
        type: "deposito",
        status: "completado",
        folio: returnedFolio,
        bankFolio: returnedFolio,
        amount: confirmedAmount,
        commission: confirmedCommission,
        total: confirmedTotal,
        appliedCommissionSnapshot: {
          operationAmountCents: confirmedData.amount_cents,
          calculatedCommissionCents: confirmedData.commission_cents,
          finalCommissionCents: confirmedData.commission_cents,
          ruleId: "v2-db-rule",
          ruleVersion: 1,
          calculationType: "fixed",
          location: "cash",
          appliedAt: confirmedData.timestamp || new Date().toISOString(),
        },
        commissionLocation: "cash",
        commissionStatus: "realized",
        senderName: "Cliente en efectivo",
        receiverName,
        bankFrom: "Caja física",
        bankTo: getBankLabel(banks, destinationBankId),
        bankResourceId: destinationBankId,
        destinationReference: `**** ${formData.destinationAccountLast4}`,
        destinationAccountLast4: formData.destinationAccountLast4,
        whatsappLast4: formData.whatsappLast4.trim() || undefined,
        observations: formData.observations.trim() || undefined,
        createdAt: confirmedData.timestamp || new Date().toISOString(),
        createdBy: receivedBy,
        createdByUserId: opMemberId ?? undefined,
        isEdited: false,
      };
      addOperation(confirmedOperation);

      showSuccess(
        `Depósito registrado correctamente (Folio: ${returnedFolio}).`,
      );
      resetForm();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Error inesperado registrando el depósito.";
      setOperationError(msg);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  const totalReceived = amount + (commission ?? 0);
  const selectedBankLabel = getBankLabel(banks, formData.emissionBank);

  return (
    <>
      <div className="mx-auto max-w-4xl">
        <PageHeader
          title="Nuevo depósito"
          description="Registra el efectivo recibido del cliente y el banco desde donde se enviará el dinero."
        />

        <DepositForm
          formData={formData}
          errors={validationErrors}
          onFormDataChange={(nextFormData) => {
            setOperationError(null);
            setFormData(nextFormData);
          }}
          footer={
            <div className="space-y-4">
              {amount > 0 && commissionCalculation === null && (
                <div className="cc-panel-inset flex items-start gap-2.5 rounded-xl border-amber-200 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-500/35 dark:text-amber-300">
                  <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
                  <span>{NO_COMMISSION_RULE_MESSAGE}</span>
                </div>
              )}

              {!canOperate && (
                <div className="cc-panel-inset flex items-center gap-2.5 rounded-xl border-amber-200 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-500/35 dark:text-amber-300">
                  <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
                  <span>
                    No hay un turno abierto. Inicia un turno para registrar
                    depósitos.
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                  <div>
                    <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Comisión
                    </span>
                    <span className="font-bold tabular-nums text-slate-800 dark:text-slate-100">
                      {commission === null ? "—" : formatCurrency(commission)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Total a recibir en caja
                    </span>
                    <span className="text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(totalReceived)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canOperate || isSubmitting}
                  onClick={() => handleRequestConfirmation()}
                  className="btn-primary min-h-11 px-6 py-2.5 sm:w-auto"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Registrar depósito
                </button>
              </div>
            </div>
          }
        />
      </div>

      <OperationConfirmModal
        isOpen={isConfirmModalOpen}
        tone="blue"
        icon={ArrowDownToLine}
        title="Confirmar depósito"
        subtitle="Revisa los datos antes de confirmar la operación"
        subjectTitle={
          formData.receiverName.trim() ||
          `Cuenta **** ${formData.destinationAccountLast4}`
        }
        subjectSubtitle={`${selectedBankLabel} · **** ${formData.destinationAccountLast4}`}
        amountLabel="Total a recibir en caja"
        amountValue={totalReceived}
        details={[
          { label: "Monto a depositar", value: formatCurrency(amount) },
          {
            label: "Comisión",
            value:
              commission === null ? "Sin regla" : formatCurrency(commission),
          },
          { label: "Banco de emisión", value: selectedBankLabel },
          {
            label: "Cuenta destino",
            value: `**** ${formData.destinationAccountLast4}`,
            mono: true,
          },
          { label: "Recibió efectivo", value: receivedBy },
          ...(formData.whatsappLast4.trim()
            ? [
                {
                  label: "WhatsApp (últimos 4 dígitos)",
                  value: `**** ${formData.whatsappLast4.trim()}`,
                  mono: true,
                },
              ]
            : []),
          ...(formData.observations.trim()
            ? [
                {
                  label: "Observaciones",
                  value: formData.observations.trim(),
                },
              ]
            : []),
        ]}
        infoMessage={`Caja 1 aumenta ${formatCurrency(totalReceived)} y ${selectedBankLabel} disminuye ${formatCurrency(amount)}. No se genera ticket.`}
        errorMessage={operationError}
        confirmLabel="Confirmar depósito"
        submittingLabel="Registrando..."
        isSubmitting={isSubmitting}
        onCancel={() => {
          if (!isSubmitting) {
            setIsConfirmModalOpen(false);
            setOperationError(null);
          }
        }}
        onConfirm={() => {
          void registerDeposit();
        }}
      />

      <PossibleDuplicateDepositDialog
        operation={possibleDuplicate}
        onClose={() => setPossibleDuplicate(null)}
        onConfirm={() =>
          handleRequestConfirmation({ skipDuplicateCheck: true })
        }
        isSubmitting={isSubmitting}
      />
    </>
  );
}

function getDepositValidationErrors({
  formData,
  amount,
  hasCommissionRule,
}: {
  formData: DepositFormData;
  amount: number;
  hasCommissionRule: boolean;
}): Partial<Record<keyof DepositFormData, string>> {
  return {
    ...(amount <= 0 ? { amount: "Captura el monto a depositar." } : {}),
    ...(!hasCommissionRule && amount > 0
      ? { amount: "No hay una regla de comision para este monto." }
      : {}),
    ...(formData.emissionBank === ""
      ? { emissionBank: "Selecciona un banco de emisión." }
      : {}),
    ...(!/^\d{4}$/.test(formData.destinationAccountLast4)
      ? {
          destinationAccountLast4: "Captura exactamente los últimos 4 dígitos.",
        }
      : {}),
    ...(formData.whatsappLast4.length > 0 &&
    !/^\d{4}$/.test(formData.whatsappLast4)
      ? {
          whatsappLast4: "Si lo capturas, ingresa exactamente 4 dígitos.",
        }
      : {}),
  };
}

function findPossibleDuplicateDeposit({
  operations,
  formData,
  amount,
}: {
  operations: Operation[];
  formData: DepositFormData;
  amount: number;
}): Operation | null {
  // Heuristic warning only: bank + amount + last4 + time window is not a future
  // UNIQUE constraint because legitimate equal deposits can happen minutes apart.
  const now = Date.now();
  const normalizedReceiverName = formData.receiverName.trim().toLowerCase();

  return (
    operations.find((operation) => {
      if (operation.type !== "deposito") return false;
      if (operation.bankResourceId !== formData.emissionBank) return false;
      if (operation.amount !== amount) return false;
      if (
        operation.destinationAccountLast4 !== formData.destinationAccountLast4
      ) {
        return false;
      }

      const createdAt = new Date(operation.createdAt).getTime();
      if (Number.isNaN(createdAt)) return false;
      if (now - createdAt > DUPLICATE_DEPOSIT_WINDOW_MS) return false;

      const previousReceiverName = operation.receiverName.trim().toLowerCase();
      return (
        normalizedReceiverName === "" ||
        previousReceiverName === "" ||
        previousReceiverName === normalizedReceiverName
      );
    }) ?? null
  );
}

function PossibleDuplicateDepositDialog({
  operation,
  onClose,
  onConfirm,
  isSubmitting,
}: {
  operation: Operation | null;
  onClose: () => void;
  onConfirm: () => void;
  isSubmitting: boolean;
}) {
  if (!operation) return null;

  return (
    <ModalShell
      title="Posible depósito duplicado"
      description="Ya existe un depósito reciente con datos similares. Revisa la información antes de continuar."
      onClose={onClose}
      maxWidth="lg"
      zIndex="high"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={onConfirm}
            disabled={isSubmitting}
          >
            {isSubmitting ? "Registrando..." : "Registrar de todos modos"}
          </button>
        </div>
      }
    >
      <ModalSection className="cc-panel-inset border-amber-200 dark:border-amber-500/35">
        <div className="flex items-center gap-2.5">
          <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">
            Se encontró un depósito similar: {operation.bankFolio}.
          </p>
        </div>
      </ModalSection>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <ModalInfoItem label="Monto" value={formatCurrency(operation.amount)} />
        <ModalInfoItem
          label="Banco de emisión"
          value={operation.bankTo ?? "Banco no disponible"}
        />
        <ModalInfoItem
          label="Cuenta destino"
          value={`•••• ${operation.destinationAccountLast4 ?? "----"}`}
        />
        <ModalInfoItem
          label="Registro anterior"
          value={formatDateTime(operation.createdAt)}
        />
        {operation.receiverName && (
          <ModalInfoItem label="Destinatario" value={operation.receiverName} />
        )}
        <ModalInfoItem
          label="Registró"
          value={operation.createdBy || "Usuario no disponible"}
        />
      </div>
    </ModalShell>
  );
}
