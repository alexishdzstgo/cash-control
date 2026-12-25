"use client";

import { useMemo, useState } from "react";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { SelectField as SharedSelectField } from "@/components/shared/SelectField";
import { IconBadge, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  ListChecks,
  MessageSquareText,
  Printer,
  RotateCcw,
  Save,
} from "@/components/system/icons";
import { formatDateTime } from "@/lib/formatters";
import {
  buildReceiptData,
  getReceiptConfigurationWarnings,
  getReceiptFieldVisibility,
} from "@/lib/receipt";
import {
  downloadWithdrawalReceiptPdf,
  printWithdrawalReceiptPdfInSameTab,
} from "@/lib/receiptPdf";
import type { ReceiptFieldVisibility, ReceiptPaperSize } from "@/types/receipt";
import { ReceiptDocument } from "./ReceiptDocument";
import { useReceiptPreferences } from "./ReceiptPreferencesContext";
import { receiptPreviewOperations } from "./receiptMockData";

type FieldKey = keyof ReceiptFieldVisibility;
type WithdrawalPreviewKey = "deliveredWithdrawal" | "pendingWithdrawal";

const previewOptions: Array<{ label: string; value: WithdrawalPreviewKey }> = [
  { label: "Retiro entregado", value: "deliveredWithdrawal" },
  { label: "Retiro pendiente", value: "pendingWithdrawal" },
];

const paperSizeOptions: Array<{ label: string; value: ReceiptPaperSize }> = [
  { value: "58mm", label: "58mm (térmica angosta)" },
  { value: "80mm", label: "80mm (térmica estándar)" },
  { value: "digital", label: "Digital (PDF amplio)" },
];

const fieldGroups: Array<{
  title: string;
  fields: Array<{ key: FieldKey; label: string }>;
}> = [
  {
    title: "Información principal",
    fields: [
      { key: "showBusinessName", label: "Nombre del negocio" },
      { key: "showOperationType", label: "Tipo de operación" },
      { key: "showDate", label: "Fecha" },
      { key: "showTime", label: "Hora" },
      { key: "showAmount", label: "Cantidad entregada" },
      { key: "showCommission", label: "Comisión" },
      { key: "showTotal", label: "Total" },
      { key: "showFolio", label: "Folio" },
      { key: "showOperationId", label: "Identificador interno" },
    ],
  },
  {
    title: "Personas",
    fields: [
      {
        key: "showReceiver",
        label: "Nombre de quien recibe el efectivo completo",
      },
      { key: "showSender", label: "Nombre de quien envía (si difiere)" },
      { key: "showBeneficiary", label: "Beneficiario" },
      { key: "showRegisteredBy", label: "Usuario que registró" },
      { key: "showDeliveredBy", label: "Persona que entregó" },
      { key: "showResponsibleUser", label: "Responsable del turno" },
    ],
  },
  {
    title: "Operación",
    fields: [
      { key: "showBank", label: "Banco" },
      { key: "showStatus", label: "Estado" },
      { key: "showEditedIndicator", label: "Indicador de operación corregida" },
      { key: "showObservations", label: "Observaciones" },
    ],
  },
  {
    title: "Negocio y mensajes",
    fields: [
      { key: "showPhone", label: "Teléfono" },
      { key: "showAddress", label: "Dirección" },
      { key: "showHeaderMessage", label: "Mensaje superior" },
      { key: "showFooterMessage", label: "Mensaje final" },
      { key: "showClarificationMessage", label: "Aviso de aclaraciones" },
      { key: "showSignatureSpace", label: "Espacio para firma" },
    ],
  },
];

export function ReceiptsSettingsPage() {
  const {
    businessIdentity,
    setBusinessIdentity,
    preferences,
    setPreferences,
    isLoading,
    isSaving,
    hasUnsavedChanges,
    lastSavedAt,
    saveSettings,
    resetToSaved,
  } = useReceiptPreferences();
  const { showSuccess, showError } = useNotification();
  const [previewOption, setPreviewOption] = useState<WithdrawalPreviewKey>(
    "deliveredWithdrawal",
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  const previewOperation = receiptPreviewOperations[previewOption];
  const receiptData = useMemo(
    () => buildReceiptData({ operation: previewOperation }),
    [previewOperation],
  );
  const visibility = getReceiptFieldVisibility(
    preferences,
    receiptData.operationType,
  );
  const warnings = getReceiptConfigurationWarnings(visibility);

  function updateVisibility(key: FieldKey, checked: boolean) {
    setPreferences((current) => ({
      ...current,
      fieldVisibility: {
        ...current.fieldVisibility,
        [key]: checked,
      },
    }));
  }

  async function handleSave() {
    setSaveError(null);
    const result = await saveSettings();
    if (!result.ok) {
      const msg =
        result.error ?? "No se pudo guardar la configuración de comprobantes.";
      setSaveError(msg);
      showError(msg);
      return;
    }
    showSuccess(
      "Plantilla de comprobantes guardada. Aplicará a todos los tickets de Retiros.",
    );
  }

  function handlePrintSamplePdf() {
    try {
      printWithdrawalReceiptPdfInSameTab({
        data: receiptData,
        businessIdentity,
        preferences,
      });
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "No se pudo imprimir el PDF de prueba.",
      );
    }
  }

  function handleDownloadSamplePdf() {
    try {
      const filename = downloadWithdrawalReceiptPdf({
        data: receiptData,
        businessIdentity,
        preferences,
      });
      showSuccess(`PDF de prueba descargado (${filename}).`);
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "No se pudo descargar el PDF de prueba.",
      );
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Comprobantes de Retiros"
        description="Configura el formato y los campos visibles del ticket de Retiros. Los tickets se generan y descargan en PDF al vuelo sin almacenarse en la base de datos."
        className="mb-0"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {hasUnsavedChanges && (
              <button
                type="button"
                onClick={() => {
                  setSaveError(null);
                  resetToSaved();
                }}
                disabled={isSaving}
                className="btn-secondary"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Descartar
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading || !hasUnsavedChanges}
              className="btn-primary"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {isSaving ? "Guardando..." : "Guardar configuración"}
            </button>
          </div>
        }
      />

      {saveError && (
        <div className="cc-panel-inset flex items-center gap-2.5 rounded-xl border-rose-200 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-500/40 dark:text-rose-300">
          <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
          <span>{saveError}</span>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        <div className="space-y-6">
          <SurfaceCard
            title="Identidad del negocio"
            subtitle="Encabezado que aparecerá en los tickets generados para Retiros."
            icon={Building2}
            iconTone="blue"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                label="Nombre comercial"
                value={businessIdentity.businessName}
                onChange={(businessName) =>
                  setBusinessIdentity((current) => ({
                    ...current,
                    businessName,
                  }))
                }
              />
              <TextField
                label="Teléfono"
                value={businessIdentity.phone ?? ""}
                onChange={(phone) =>
                  setBusinessIdentity((current) => ({ ...current, phone }))
                }
              />
              <TextField
                label="Dirección"
                value={businessIdentity.address ?? ""}
                onChange={(address) =>
                  setBusinessIdentity((current) => ({ ...current, address }))
                }
              />
              <TextField
                label="Mensaje superior"
                value={preferences.headerMessage ?? ""}
                onChange={(headerMessage) =>
                  setPreferences((current) => ({ ...current, headerMessage }))
                }
              />
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="Formato de ticket y PDF"
            subtitle="Define el ancho del papel térmico o PDF, número de copias y apertura automática."
            icon={Printer}
            iconTone="violet"
          >
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Tamaño de papel
                </span>
                <SharedSelectField
                  id="receipt-paper-size"
                  value={preferences.paperSize}
                  onChange={(paperSize) =>
                    setPreferences((current) => ({
                      ...current,
                      paperSize,
                    }))
                  }
                  options={paperSizeOptions}
                />
              </div>
              <NumberField
                label="Copias (1 a 5)"
                value={preferences.copies}
                onChange={(copies) =>
                  setPreferences((current) => ({
                    ...current,
                    copies: Math.min(5, Math.max(1, copies)),
                  }))
                }
              />
              <div className="flex items-end">
                <CheckboxField
                  label="Abrir vista previa al registrar/entregar retiro"
                  checked={preferences.autoOpenAfterRegister}
                  onChange={(autoOpenAfterRegister) =>
                    setPreferences((current) => ({
                      ...current,
                      autoOpenAfterRegister,
                    }))
                  }
                />
              </div>
            </div>
            <div className="cc-panel-inset mt-4 flex items-center gap-2.5 rounded-xl border-amber-200 px-3.5 py-2.5 text-sm text-amber-800 dark:border-amber-500/35 dark:text-amber-300">
              <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
              <span>
                El PDF se genera exactamente en el ancho elegido (58mm, 80mm o
                digital). Si imprimes desde el navegador, elige ese mismo tamaño
                en tu impresora térmica.
              </span>
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="Contenido visible en el ticket"
            subtitle="Elige qué datos del retiro se imprimen sin alterar la información interna registrada."
            icon={ListChecks}
            iconTone="mint"
          >
            <div className="grid gap-4 lg:grid-cols-2">
              {fieldGroups.map((group) => (
                <div
                  key={group.title}
                  className="cc-panel-inset rounded-xl p-4"
                >
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {group.title}
                  </h3>
                  <div className="mt-3 grid gap-2">
                    {group.fields.map((field) => (
                      <CheckboxField
                        key={field.key}
                        label={field.label}
                        checked={preferences.fieldVisibility[field.key]}
                        onChange={(checked) =>
                          updateVisibility(field.key, checked)
                        }
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="Mensajes del ticket"
            subtitle="Notas opcionales al final del comprobante."
            icon={MessageSquareText}
            iconTone="blue"
          >
            <div className="grid gap-4">
              <TextField
                label="Mensaje final"
                value={preferences.footerMessage ?? ""}
                onChange={(footerMessage) =>
                  setPreferences((current) => ({ ...current, footerMessage }))
                }
              />
              <TextField
                label="Aviso de aclaraciones"
                value={preferences.clarificationMessage ?? ""}
                onChange={(clarificationMessage) =>
                  setPreferences((current) => ({
                    ...current,
                    clarificationMessage,
                  }))
                }
              />
            </div>
          </SurfaceCard>

          {warnings.length > 0 && (
            <section className="cc-panel-inset rounded-xl border-amber-200 p-4 text-sm dark:border-amber-500/35">
              <div className="flex items-start gap-3">
                <IconBadge icon={AlertTriangle} tone="amber" size="xs" />
                <div>
                  <h2 className="font-bold text-amber-900 dark:text-amber-300">
                    Advertencias
                  </h2>
                  <ul className="mt-2 space-y-1 text-amber-800 dark:text-amber-200">
                    {warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          <div className="cc-panel-inset flex flex-col gap-3 rounded-xl px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                {hasUnsavedChanges
                  ? "Tienes cambios sin guardar en la plantilla."
                  : lastSavedAt
                    ? `Plantilla guardada (${formatDateTime(lastSavedAt)}).`
                    : "Plantilla activa sincronizada con el negocio."}
              </span>
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading || !hasUnsavedChanges}
              className="btn-primary shrink-0"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {isSaving ? "Guardando..." : "Guardar configuración"}
            </button>
          </div>
        </div>

        <aside className="xl:sticky xl:top-6 xl:self-start">
          <SurfaceCard
            title="Vista previa (Retiros)"
            subtitle="Así se verá y descargará tu ticket."
            icon={Eye}
            iconTone="violet"
          >
            <div>
              <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">
                Ejemplo de retiro
              </span>
              <SharedSelectField
                id="receipt-preview-example"
                value={previewOption}
                onChange={setPreviewOption}
                options={previewOptions}
              />
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl bg-slate-100 p-4 dark:bg-slate-900/75">
              <div className="receipt-print-root mx-auto w-fit">
                <ReceiptDocument
                  data={receiptData}
                  businessIdentity={businessIdentity}
                  preferences={preferences}
                  copyLabel={
                    preferences.copies > 1
                      ? `COPIA 1 DE ${preferences.copies}`
                      : undefined
                  }
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handlePrintSamplePdf}
                className="btn-primary flex-1"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Imprimir prueba
              </button>
              <button
                type="button"
                onClick={handleDownloadSamplePdf}
                className="btn-secondary"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                PDF
              </button>
            </div>
          </SurfaceCard>
        </aside>
      </div>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </span>
      <input
        type="number"
        min={1}
        max={5}
        value={value}
        onChange={(event) => onChange(Number(event.target.value) || 1)}
        className={inputClass}
      />
    </label>
  );
}

function CheckboxField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-slate-600">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300 text-blue-600"
      />
      {label}
    </label>
  );
}

const inputClass =
  "field-input rounded-xl px-4 py-3 text-sm outline-none transition";
