"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useCommissionRules } from "@/components/commissions/CommissionRulesContext";
import { useReceiptPreferences } from "@/components/receipts/ReceiptPreferencesContext";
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
  ArrowLeft,
  ArrowUpFromLine,
  CheckCircle2,
  Clock3,
  Download,
  Printer,
  ReceiptText,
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
import { normalizeWithdrawalBankReference } from "@/lib/finance";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import { focusFirstInvalidField } from "@/lib/formValidationFocus";
import { getPendingWithdrawalReasonLabel } from "@/lib/pendingWithdrawalReasons";
import { buildReceiptData } from "@/lib/receipt";
import {
  downloadWithdrawalReceiptPdf,
  printWithdrawalReceiptPdfInSameTab,
} from "@/lib/receiptPdf";
import type { Operation } from "@/types/operation";
import type { ReceiptData } from "@/types/receipt";
import {
  initialWithdrawalFormData,
  type WithdrawalCommissionMode,
  type WithdrawalFormData,
  type WithdrawalMode,
} from "@/types/withdrawal";
import { WithdrawalForm } from "./WithdrawalForm";

const commissionModeLabels: Record<WithdrawalCommissionMode, string> = {
  deposited: "Depositada en banco",
  cash: "Pagada en efectivo",
  deducted: "Descontada del retiro",
};

const withdrawalFieldOrder = [
  "bankFolio",
  "amount",
  "bank",
  "receiverName",
  "commissionMode",
  "pendingReason",
  "pendingReasonDetails",
] as const;

const SIMILAR_WITHDRAWAL_WINDOW_MS = 30 * 60 * 1000;

export function WithdrawalPage() {
  const router = useRouter();
  const { rules: commissionRules } = useCommissionRules();
  const {
    cash,
    banks,
    operations,
    addOperation,
    registerClientOperation,
    resetVersion,
    refreshFinancialData,
  } = useBusinessFunds();
  const { authenticatedUser } = useMockSession();
  const terminalSession = useTerminalSession();
  const [mode, setMode] = useState<WithdrawalMode>("delivered");
  const [formData, setFormData] = useState<WithdrawalFormData>(
    () => initialWithdrawalFormData,
  );
  const { currentShift, isShiftOpen } = useShift();
  const { businessIdentity, preferences: receiptPreferences } =
    useReceiptPreferences();
  const canOperate =
    Boolean(terminalSession.hasOpenShift && terminalSession.hasValidSession) ||
    currentShift?.status === "open";
  const { showSuccess, showError } = useNotification();
  const [operationError, setOperationError] = useState<string | null>(null);
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [exactDuplicate, setExactDuplicate] = useState<Operation | null>(null);
  const [similarWithdrawal, setSimilarWithdrawal] = useState<Operation | null>(
    null,
  );
  const [lastWithdrawalReceipt, setLastWithdrawalReceipt] =
    useState<ReceiptData | null>(null);
  const submitLockRef = useRef(false);

  const isPendingMode = mode === "pending";
  const deliveredBy =
    terminalSession.operatorName ||
    authenticatedUser?.userName ||
    "Usuario no disponible";
  const amountCents = parseCurrencyToCents(formData.amount) ?? 0;
  const amount = centsToPesos(amountCents);
  const commissionCalculation =
    amountCents > 0
      ? calculateCommission({
          amountCents,
          operationType: "retiro",
          rules: commissionRules,
        })
      : null;
  const commission =
    commissionCalculation === null
      ? null
      : centsToPesos(commissionCalculation.commissionAmountCents);
  const commissionAmount = commission ?? 0;
  const cashDeliveredToCustomer =
    formData.commissionMode === "deducted"
      ? Math.max(0, amount - commissionAmount)
      : amount;
  const validationErrors = showValidationErrors
    ? getWithdrawalValidationErrors({
        formData,
        amount,
        hasCommissionRule: commissionCalculation !== null,
        mode,
      })
    : {};

  useEffect(() => {
    if (resetVersion === 0) return;
    setFormData(initialWithdrawalFormData);
    setOperationError(null);
    setShowValidationErrors(false);
    setIsConfirmModalOpen(false);
    setExactDuplicate(null);
    setSimilarWithdrawal(null);
    setIsSubmitting(false);
    submitLockRef.current = false;
  }, [resetVersion]);

  function resetForm() {
    setFormData(initialWithdrawalFormData);
    setOperationError(null);
    setShowValidationErrors(false);
    setIsConfirmModalOpen(false);
  }

  function changeMode(nextMode: WithdrawalMode) {
    setMode(nextMode);
    resetForm();
    setExactDuplicate(null);
    setSimilarWithdrawal(null);
    setIsConfirmModalOpen(false);
  }

  async function handleRegister({ skipSimilarityCheck = false } = {}) {
    if (!isShiftOpen() || submitLockRef.current) return;

    const errors = getWithdrawalValidationErrors({
      formData,
      amount,
      hasCommissionRule: isPendingMode || commissionCalculation !== null,
      mode,
    });

    if (Object.keys(errors).length > 0) {
      setShowValidationErrors(true);
      focusFirstInvalidField({
        errors,
        fieldOrder: withdrawalFieldOrder,
        fieldSelector: {
          bankFolio: "#withdrawal-bank-folio",
          amount: "#withdrawal-amount",
          bank: "#withdrawal-bank",
          receiverName: "#withdrawal-receiver",
          commissionMode: '[data-validation-field="commissionMode"]',
          pendingReason: "#withdrawal-pending-reason",
          pendingReasonDetails: "#withdrawal-pending-reason-details",
        },
      });
      return;
    }

    if (authenticatedUser === null) {
      setOperationError("Inicia sesión para registrar el retiro.");
      return;
    }

    if (
      (!isPendingMode && commissionCalculation === null) ||
      (!isPendingMode && !isWithdrawalCommissionMode(formData.commissionMode))
    ) {
      setOperationError(
        "No se pudo registrar el retiro. Revisa los datos e inténtalo nuevamente.",
      );
      return;
    }

    const duplicate = findExactWithdrawalDuplicate({
      operations,
      bankId: formData.bank,
      bankReference: formData.bankFolio,
    });
    if (duplicate) {
      setExactDuplicate(duplicate);
      return;
    }

    if (!skipSimilarityCheck) {
      const similar = findSimilarWithdrawal({
        operations,
        formData,
        amount,
      });
      if (similar) {
        setSimilarWithdrawal(similar);
        return;
      }
    }

    setOperationError(null);
    setIsConfirmModalOpen(true);
  }

  async function registerWithdrawal(status: "entregado" | "pendiente") {
    if (!canOperate || submitLockRef.current) {
      return;
    }
    const isPendingRegistration = status === "pendiente";
    if (
      (!isPendingRegistration && commissionCalculation === null) ||
      (!isPendingRegistration &&
        !isWithdrawalCommissionMode(formData.commissionMode))
    ) {
      setOperationError(
        "No se pudo registrar el retiro. Revisa los datos e inténtalo nuevamente.",
      );
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setOperationError(null);
    setExactDuplicate(null);
    setSimilarWithdrawal(null);

    const now = new Date().toISOString();
    const bankLabel = getBankLabel(banks, formData.bank);
    const commissionMode =
      !isPendingRegistration &&
      isWithdrawalCommissionMode(formData.commissionMode)
        ? formData.commissionMode
        : undefined;
    const operationCashDelivered =
      !isPendingRegistration && commissionMode === "deducted"
        ? Math.max(0, amount - commissionAmount)
        : amount;

    // Si es modo pendiente, conservar el flujo y delegación previa
    if (isPendingRegistration) {
      const operation: Operation = {
        id: `operation-withdrawal-${Date.now()}`,
        type: "retiro",
        status: "pendiente",
        bankFolio: formData.bankFolio.trim(),
        amount,
        commission: 0,
        total: amount,
        commissionLocation: "pending",
        commissionStatus: "pending",
        senderName: "",
        receiverName: "",
        bankFrom: bankLabel,
        bankTo: "Caja física",
        bankResourceId: formData.bank,
        withdrawalCommissionMode: undefined,
        customerCashReceived: amount,
        bankMovementAmount: amount,
        pendingReason: formData.pendingReason,
        pendingReasonDetails: formData.pendingReasonDetails.trim() || undefined,
        observations: formData.observations.trim() || undefined,
        createdAt: now,
        createdBy: deliveredBy,
        createdByUserId:
          terminalSession.operatorMemberId || authenticatedUser?.userId,
        isEdited: false,
      };

      const result = await registerClientOperation(operation);
      if (!result.success) {
        setOperationError(result.error ?? "No se pudo registrar el retiro.");
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      setIsConfirmModalOpen(false);
      showSuccess("Retiro pendiente registrado correctamente.");
      resetForm();
      submitLockRef.current = false;
      setIsSubmitting(false);
      return;
    }

    // Modo entregado: invocar el núcleo financiero canónico v2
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

      // En retiro: El banco recibe el dinero (origen/inflow), la caja física entrega el efectivo (destino/outflow)
      const sourceBankId = formData.bank;
      if (!sourceBankId) {
        setOperationError("Selecciona el banco de recepción.");
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      let destCashId = cash.id;
      if (!destCashId) {
        const treasuryRes = await v2Client.getTreasuryResources();
        if (treasuryRes.ok && treasuryRes.data) {
          const cashBox =
            treasuryRes.data.find(
              (r) => r.type === "cash_box" && r.code !== "CASH-RESERVE",
            ) ?? treasuryRes.data.find((r) => r.type === "cash_box");
          if (cashBox) destCashId = cashBox.id;
        }
      }

      if (!destCashId) {
        setOperationError(
          "No se encontró una caja física activa en la tesorería.",
        );
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      const idempotencyKey = `cust-wit-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const receiverName = formData.receiverName.trim() || "Cliente retiro";
      const bankReference = formData.bankFolio.trim();

      const result = await v2Client.registerCustomerOperation({
        businessId: bId,
        workstationId: wId,
        idempotencyKey,
        type: "withdrawal",
        amountCents,
        sourceResourceId: sourceBankId,
        destinationResourceId: destCashId,
        senderName: receiverName,
        receiverName,
        sessionToken: token,
        operatorMemberId: opMemberId,
        customerAccountRef: bankReference,
        bankFolio: bankReference,
        notes: formData.observations.trim() || null,
        commissionMode: commissionMode || "deposited",
      });

      if (!result.ok) {
        setOperationError(
          result.message || "Error al procesar el retiro en el servidor.",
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
        type: "retiro",
        status: "entregado",
        folio: returnedFolio,
        bankFolio: bankReference || returnedFolio,
        bankReference: bankReference || undefined,
        amount: confirmedAmount,
        commission: confirmedCommission,
        total:
          commissionMode === "deposited" ? confirmedTotal : confirmedAmount,
        appliedCommissionSnapshot: {
          operationAmountCents: confirmedData.amount_cents,
          calculatedCommissionCents: confirmedData.commission_cents,
          finalCommissionCents: confirmedData.commission_cents,
          ruleId: "v2-db-rule",
          ruleVersion: 1,
          calculationType: "fixed",
          location: commissionMode === "deposited" ? "bank" : "cash",
          appliedAt: confirmedData.timestamp || new Date().toISOString(),
        },
        commissionLocation: commissionMode === "deposited" ? "bank" : "cash",
        commissionStatus: "realized",
        senderName: receiverName,
        receiverName,
        bankFrom: bankLabel,
        bankTo: "Caja física",
        bankResourceId: sourceBankId,
        withdrawalCommissionMode: commissionMode,
        customerCashReceived: operationCashDelivered,
        bankMovementAmount:
          commissionMode === "deposited" ? confirmedTotal : confirmedAmount,
        observations: formData.observations.trim() || undefined,
        createdAt: confirmedData.timestamp || new Date().toISOString(),
        createdBy: deliveredBy,
        createdByUserId: opMemberId ?? undefined,
        isEdited: false,
      };
      addOperation(confirmedOperation);

      const receipt = buildReceiptData({
        operation: confirmedOperation,
        registeredUser: deliveredBy,
        deliveredBy,
        responsibleUser: currentShift?.responsibleUserName,
      });
      setLastWithdrawalReceipt(receipt);

      const filename = downloadWithdrawalReceiptPdf({
        data: receipt,
        businessIdentity,
        preferences: receiptPreferences,
      });

      setIsConfirmModalOpen(false);
      showSuccess(
        `Retiro guardado correctamente (Folio: ${returnedFolio}). Ticket PDF descargado (${filename}).`,
      );
      resetForm();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Error inesperado registrando el retiro.";
      setOperationError(msg);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  const selectedBankLabel = getBankLabel(banks, formData.bank);
  const selectedCommissionMode = isWithdrawalCommissionMode(
    formData.commissionMode,
  )
    ? formData.commissionMode
    : null;

  return (
    <>
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <PageHeader
            title={isPendingMode ? "Nuevo retiro pendiente" : "Nuevo retiro"}
            description={
              isPendingMode
                ? "Registra un retiro cuyo efectivo todavía no ha sido entregado al cliente."
                : "Registra el depósito recibido en el banco del negocio y el efectivo entregado al cliente."
            }
            className="mb-0"
          />

          {isPendingMode ? (
            <button
              type="button"
              onClick={() => changeMode("delivered")}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-700 shadow-xs transition hover:border-violet-300 hover:bg-violet-100 hover:text-violet-800 dark:border-violet-500/35 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/25"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver a retiro normal
            </button>
          ) : (
            <button
              type="button"
              onClick={() => changeMode("pending")}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-700 shadow-xs transition hover:border-violet-300 hover:bg-violet-100 hover:text-violet-800 dark:border-violet-500/35 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/25"
            >
              <Clock3 className="h-4 w-4" aria-hidden="true" />
              Registrar retiro sin entregar
            </button>
          )}
        </div>

        <WithdrawalForm
          mode={mode}
          formData={formData}
          errors={validationErrors}
          onFormDataChange={(nextFormData) => {
            setOperationError(null);
            setFormData(nextFormData);
          }}
          footer={
            <div className="space-y-4">
              {!isPendingMode &&
                amount > 0 &&
                commissionCalculation === null && (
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
                    retiros.
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                  {!isPendingMode && (
                    <div>
                      <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                        Comisión
                      </span>
                      <span className="font-bold tabular-nums text-slate-800 dark:text-slate-100">
                        {commission === null ? "—" : formatCurrency(commission)}
                      </span>
                    </div>
                  )}
                  <div>
                    <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      {isPendingMode
                        ? "Efectivo a apartar en caja"
                        : "Efectivo a entregar"}
                    </span>
                    <span className="text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(
                        isPendingMode ? amount : cashDeliveredToCustomer,
                      )}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canOperate || isSubmitting}
                  onClick={() => void handleRegister()}
                  className="btn-primary min-h-11 px-6 py-2.5 sm:w-auto"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {isPendingMode
                    ? "Registrar retiro pendiente"
                    : "Registrar retiro"}
                </button>
              </div>
            </div>
          }
        />

        {lastWithdrawalReceipt && !isPendingMode && (
          <div className="cc-panel-inset mt-6 flex flex-col gap-3 rounded-2xl border-emerald-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-500/35">
            <div className="flex items-center gap-3">
              <IconBadge icon={ReceiptText} tone="mint" size="sm" />
              <div className="text-sm">
                <p className="font-bold text-slate-900 dark:text-white">
                  Último retiro registrado · Folio {lastWithdrawalReceipt.folio}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatCurrency(lastWithdrawalReceipt.amount)}
                  {lastWithdrawalReceipt.receiverName
                    ? ` · Recibió: ${lastWithdrawalReceipt.receiverName}`
                    : ""}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  try {
                    const filename = downloadWithdrawalReceiptPdf({
                      data: lastWithdrawalReceipt,
                      businessIdentity,
                      preferences: receiptPreferences,
                    });
                    showSuccess(`Ticket descargado (${filename}).`);
                  } catch (err) {
                    showError(
                      err instanceof Error
                        ? err.message
                        : "No se pudo descargar el ticket PDF.",
                    );
                  }
                }}
                className="btn-secondary"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Descargar PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    printWithdrawalReceiptPdfInSameTab({
                      data: lastWithdrawalReceipt,
                      businessIdentity,
                      preferences: receiptPreferences,
                    });
                  } catch (err) {
                    showError(
                      err instanceof Error
                        ? err.message
                        : "No se pudo imprimir el ticket PDF.",
                    );
                  }
                }}
                className="btn-primary"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Imprimir ticket
              </button>
            </div>
          </div>
        )}
      </div>

      <OperationConfirmModal
        isOpen={isConfirmModalOpen}
        tone={isPendingMode ? "violet" : "mint"}
        icon={isPendingMode ? Clock3 : ArrowUpFromLine}
        title={
          isPendingMode ? "Confirmar retiro pendiente" : "Confirmar retiro"
        }
        subtitle={
          isPendingMode
            ? "Revisa los datos antes de apartar el efectivo en caja"
            : "Revisa los datos antes de entregar el efectivo al cliente"
        }
        subjectTitle={
          isPendingMode
            ? selectedBankLabel
            : formData.receiverName.trim() || "Cliente retiro"
        }
        subjectSubtitle={
          isPendingMode
            ? `Referencia bancaria: ${formData.bankFolio.trim()}`
            : `${selectedBankLabel} · Ref. ${formData.bankFolio.trim()}`
        }
        amountLabel={
          isPendingMode
            ? "Efectivo a apartar en caja"
            : "Efectivo a entregar al cliente"
        }
        amountValue={isPendingMode ? amount : cashDeliveredToCustomer}
        details={
          isPendingMode
            ? [
                {
                  label: "Folio / referencia bancaria",
                  value: formData.bankFolio.trim(),
                  mono: true,
                },
                { label: "Banco de recepción", value: selectedBankLabel },
                {
                  label: "Motivo de pendiente",
                  value:
                    getPendingWithdrawalReasonLabel({
                      pendingReason: formData.pendingReason,
                      pendingReasonDetails: formData.pendingReasonDetails,
                    }) || "Sin especificar",
                },
                { label: "Registró", value: deliveredBy },
                ...(formData.observations.trim()
                  ? [
                      {
                        label: "Observaciones",
                        value: formData.observations.trim(),
                      },
                    ]
                  : []),
              ]
            : [
                {
                  label: "Folio / referencia bancaria",
                  value: formData.bankFolio.trim(),
                  mono: true,
                },
                { label: "Monto del retiro", value: formatCurrency(amount) },
                {
                  label: "Comisión",
                  value:
                    commission === null
                      ? "Sin regla"
                      : `${formatCurrency(commission)}${
                          selectedCommissionMode
                            ? ` · ${commissionModeLabels[selectedCommissionMode]}`
                            : ""
                        }`,
                },
                { label: "Banco de recepción", value: selectedBankLabel },
                { label: "Entrega el efectivo", value: deliveredBy },
                ...(formData.observations.trim()
                  ? [
                      {
                        label: "Observaciones",
                        value: formData.observations.trim(),
                      },
                    ]
                  : []),
              ]
        }
        infoMessage={
          isPendingMode
            ? "El dinero ingresará al banco y el efectivo quedará apartado en Caja 1 hasta que el cliente lo recoja."
            : "Al confirmar se guardará el retiro y el ticket PDF se descargará automáticamente sin salir de esta pantalla."
        }
        errorMessage={operationError}
        confirmLabel={
          isPendingMode ? "Confirmar pendiente" : "Confirmar y generar PDF"
        }
        confirmIcon={isPendingMode ? CheckCircle2 : Download}
        submittingLabel="Guardando..."
        isSubmitting={isSubmitting}
        onCancel={() => {
          if (!isSubmitting) {
            setIsConfirmModalOpen(false);
            setOperationError(null);
          }
        }}
        onConfirm={() => {
          if (isPendingMode) {
            void registerWithdrawal("pendiente");
          } else {
            void registerWithdrawal("entregado");
          }
        }}
      />

      <ExactWithdrawalDuplicateDialog
        operation={exactDuplicate}
        onClose={() => setExactDuplicate(null)}
        onViewPending={() => {
          setExactDuplicate(null);
          router.push("/pending-withdrawals");
        }}
      />

      <SimilarWithdrawalDialog
        operation={similarWithdrawal}
        onClose={() => setSimilarWithdrawal(null)}
        onConfirm={() => {
          setSimilarWithdrawal(null);
          void handleRegister({ skipSimilarityCheck: true });
        }}
        isSubmitting={isSubmitting}
      />
    </>
  );
}

function getWithdrawalValidationErrors({
  formData,
  amount,
  hasCommissionRule,
  mode,
}: {
  formData: WithdrawalFormData;
  amount: number;
  hasCommissionRule: boolean;
  mode: WithdrawalMode;
}): Partial<Record<keyof WithdrawalFormData, string>> {
  return {
    ...(formData.bankFolio.trim() === ""
      ? { bankFolio: "Ingresa el folio o referencia bancaria." }
      : {}),
    ...(amount <= 0 ? { amount: "Captura el monto a retirar." } : {}),
    ...(mode === "delivered" && !hasCommissionRule && amount > 0
      ? { amount: "No hay una regla de comisión para este monto." }
      : {}),
    ...(formData.bank === ""
      ? { bank: "Selecciona el banco de recepción." }
      : {}),
    ...(mode === "delivered" && formData.receiverName.trim() === ""
      ? { receiverName: "Captura el nombre de quien recibe." }
      : {}),
    ...(mode === "delivered" &&
    !isWithdrawalCommissionMode(formData.commissionMode)
      ? { commissionMode: "Selecciona cómo se cobrará la comisión." }
      : {}),
    ...(mode === "pending" && formData.pendingReason === ""
      ? { pendingReason: "Selecciona un motivo." }
      : {}),
    ...(mode === "pending" &&
    formData.pendingReason === "other" &&
    formData.pendingReasonDetails.trim() === ""
      ? { pendingReasonDetails: "Especifica el motivo." }
      : {}),
  };
}

function findExactWithdrawalDuplicate({
  operations,
  bankId,
  bankReference,
}: {
  operations: Operation[];
  bankId: string;
  bankReference: string;
}): Operation | null {
  const normalizedReference = normalizeWithdrawalBankReference(bankReference);
  if (!bankId || !normalizedReference) return null;

  // Exact protection: account + normalized reference blocks both delivered and
  // pending withdrawals. PostgreSQL should enforce this with a UNIQUE index.
  return (
    operations.find(
      (operation) =>
        operation.type === "retiro" &&
        operation.bankResourceId === bankId &&
        normalizeWithdrawalBankReference(operation.bankFolio) ===
          normalizedReference,
    ) ?? null
  );
}

function findSimilarWithdrawal({
  operations,
  formData,
  amount,
}: {
  operations: Operation[];
  formData: WithdrawalFormData;
  amount: number;
}): Operation | null {
  const now = Date.now();
  return (
    operations.find((operation) => {
      if (operation.type !== "retiro") return false;
      if (operation.bankResourceId !== formData.bank) return false;
      if (operation.amount !== amount) return false;

      const createdAt = new Date(operation.createdAt).getTime();
      if (Number.isNaN(createdAt)) return false;
      if (now - createdAt > SIMILAR_WITHDRAWAL_WINDOW_MS) return false;

      return true;
    }) ?? null
  );
}

function isWithdrawalCommissionMode(
  value: WithdrawalFormData["commissionMode"],
): value is WithdrawalCommissionMode {
  return value === "deposited" || value === "cash" || value === "deducted";
}

function ExactWithdrawalDuplicateDialog({
  operation,
  onClose,
  onViewPending,
}: {
  operation: Operation | null;
  onClose: () => void;
  onViewPending: () => void;
}) {
  if (!operation) return null;

  const isPending = operation.status === "pendiente";

  return (
    <ModalShell
      title={
        isPending
          ? "Este retiro ya está pendiente de entrega"
          : "Este retiro ya fue registrado"
      }
      description={
        isPending
          ? "Esta referencia bancaria ya corresponde a un retiro pendiente."
          : "Esta referencia bancaria ya corresponde a un retiro entregado."
      }
      onClose={onClose}
      maxWidth="lg"
      zIndex="high"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {isPending ? "Cerrar" : "Entendido"}
          </button>
          {isPending && (
            <button
              type="button"
              className="btn-primary"
              onClick={onViewPending}
            >
              Ver retiro pendiente
            </button>
          )}
        </div>
      }
    >
      <ModalSection className="cc-panel-inset border-amber-200 dark:border-amber-500/35">
        <div className="flex items-center gap-2.5">
          <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">
            Referencia {operation.bankFolio} en {operation.bankFrom}
          </p>
        </div>
      </ModalSection>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <ModalInfoItem label="Folio/referencia" value={operation.bankFolio} />
        <ModalInfoItem
          label="Banco"
          value={operation.bankFrom ?? "Banco no disponible"}
        />
        <ModalInfoItem label="Monto" value={formatCurrency(operation.amount)} />
        <ModalInfoItem
          label={isPending ? "Fecha de registro" : "Fecha/hora"}
          value={formatDateTime(operation.createdAt)}
        />
        {operation.receiverName && (
          <ModalInfoItem
            label="Persona que recibió"
            value={operation.receiverName}
          />
        )}
        {isPending && (
          <ModalInfoItem
            label="Motivo de pendiente"
            value={getPendingWithdrawalReasonLabel(operation)}
          />
        )}
        <ModalInfoItem
          label="Usuario que registró"
          value={operation.createdBy || "Usuario no disponible"}
        />
        <ModalInfoItem
          label="Estado"
          value={isPending ? "Pendiente" : "Entregado"}
        />
      </div>
    </ModalShell>
  );
}

function SimilarWithdrawalDialog({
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
      title="Encontramos un retiro similar reciente"
      description="Revisa que la referencia bancaria esté escrita correctamente antes de continuar."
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
            Volver y revisar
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
            Hay otro retiro reciente con el mismo banco y monto.
          </p>
        </div>
      </ModalSection>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <ModalInfoItem label="Monto" value={formatCurrency(operation.amount)} />
        <ModalInfoItem
          label="Banco"
          value={operation.bankFrom ?? "Banco no disponible"}
        />
        <ModalInfoItem label="Folio anterior" value={operation.bankFolio} />
        <ModalInfoItem
          label="Hora"
          value={formatDateTime(operation.createdAt)}
        />
        <ModalInfoItem
          label="Estado"
          value={operation.status === "pendiente" ? "Pendiente" : "Entregado"}
        />
      </div>
    </ModalShell>
  );
}
