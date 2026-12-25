"use client";

import { useMemo, useState } from "react";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import type {
  BusinessSettings,
  OperationSettings,
  SettingsState,
  SystemSettings,
} from "@/types/settings";
import { BusinessSettingsCard } from "./BusinessSettingsCard";
import { ConfigEditDialog } from "./ConfigEditDialog";
import { ModulesSummaryCard } from "./ModulesSummaryCard";
import { OperationSettingsCard } from "./OperationSettingsCard";
import { SecuritySettingsCard } from "./SecuritySettingsCard";
import { useSettings } from "./SettingsContext";
import { SystemInformationCard } from "./SystemInformationCard";
import { SystemSettingsCard } from "./SystemSettingsCard";

type EditableSection = "business" | "system" | "operation";

function buildFolioPreview(prefix: string, length: number, seed: number) {
  const cleanPrefix = prefix.trim().toUpperCase() || "OP";
  return `${cleanPrefix}-${String(seed).padStart(length, "0")}`;
}

export function SettingsPage() {
  const { settings, saveSettings, isSaving } = useSettings();
  const { showSuccess, showError } = useNotification();
  const [editingSection, setEditingSection] = useState<EditableSection | null>(
    null,
  );
  const [businessDraft, setBusinessDraft] = useState<BusinessSettings>(
    settings.business,
  );
  const [systemDraft, setSystemDraft] = useState<SystemSettings>(
    settings.system,
  );
  const [operationDraft, setOperationDraft] = useState<OperationSettings>(
    settings.operation,
  );

  const dialogTitle = useMemo(() => {
    if (editingSection === "business") {
      return "Editar negocio";
    }
    if (editingSection === "system") {
      return "Editar sistema";
    }
    if (editingSection === "operation") {
      return "Editar operación";
    }
    return "";
  }, [editingSection]);

  function openEditor(section: EditableSection) {
    if (section === "business") {
      setBusinessDraft(settings.business);
    }
    if (section === "system") {
      setSystemDraft(settings.system);
    }
    if (section === "operation") {
      setOperationDraft(settings.operation);
    }
    setEditingSection(section);
  }

  function closeEditor() {
    if (isSaving) return;
    setEditingSection(null);
  }

  async function handleSaveEditor() {
    let nextSettings: SettingsState = settings;

    if (editingSection === "business") {
      nextSettings = { ...settings, business: businessDraft };
    }
    if (editingSection === "system") {
      nextSettings = { ...settings, system: systemDraft };
    }
    if (editingSection === "operation") {
      const normalizedLength = Math.min(
        12,
        Math.max(1, operationDraft.folioLength),
      );
      const normalizedOperation: OperationSettings = {
        ...operationDraft,
        folioLength: normalizedLength,
        depositPreview: buildFolioPreview(
          operationDraft.depositPrefix,
          normalizedLength,
          125,
        ),
        withdrawalPreview: buildFolioPreview(
          operationDraft.withdrawalPrefix,
          normalizedLength,
          231,
        ),
        otherPrefix: operationDraft.otherPrefix || "OTR",
        otherPreview: buildFolioPreview(
          operationDraft.otherPrefix || "OTR",
          normalizedLength,
          42,
        ),
      };
      setOperationDraft(normalizedOperation);
      nextSettings = {
        ...settings,
        operation: normalizedOperation,
      };
    }

    const result = await saveSettings(nextSettings);
    if (!result.ok) {
      showError(result.error ?? "No se pudo guardar la configuración.");
      return;
    }

    setEditingSection(null);
    showSuccess("Configuración guardada correctamente en la base de datos.");
  }

  return (
    <>
      <PageHeader
        title="Centro de configuración"
        description="Personaliza la identidad del negocio, preferencias regionales y parámetros operativos guardados en el sistema."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <BusinessSettingsCard
          settings={settings.business}
          onEdit={() => openEditor("business")}
        />
        <SystemSettingsCard
          settings={settings.system}
          onEdit={() => openEditor("system")}
        />
        <OperationSettingsCard
          settings={settings.operation}
          onEdit={() => openEditor("operation")}
        />
        <ModulesSummaryCard />
        <SecuritySettingsCard />
        <SystemInformationCard />
      </div>

      <ConfigEditDialog
        isOpen={editingSection !== null}
        title={dialogTitle}
        description="Los cambios se guardarán de forma permanente en la configuración del negocio."
        onClose={closeEditor}
        onSave={() => void handleSaveEditor()}
      >
        {editingSection === "business" && (
          <BusinessSettingsFields
            draft={businessDraft}
            onChange={setBusinessDraft}
          />
        )}
        {editingSection === "system" && (
          <SystemSettingsFields draft={systemDraft} onChange={setSystemDraft} />
        )}
        {editingSection === "operation" && (
          <OperationSettingsFields
            draft={operationDraft}
            onChange={setOperationDraft}
          />
        )}
      </ConfigEditDialog>
    </>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

function TextField({ label, value, onChange }: FieldProps) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </span>
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="field-input mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm"
      />
    </label>
  );
}

function BusinessSettingsFields({
  draft,
  onChange,
}: {
  draft: BusinessSettings;
  onChange: (draft: BusinessSettings) => void;
}) {
  return (
    <div className="space-y-4">
      <TextField
        label="Nombre comercial"
        value={draft.businessName}
        onChange={(businessName) => onChange({ ...draft, businessName })}
      />
      <TextField
        label="Nombre corto"
        value={draft.shortName}
        onChange={(shortName) => onChange({ ...draft, shortName })}
      />
      <TextField
        label="Dirección"
        value={draft.address}
        onChange={(address) => onChange({ ...draft, address })}
      />
      <TextField
        label="Teléfono"
        value={draft.phone}
        onChange={(phone) => onChange({ ...draft, phone })}
      />
    </div>
  );
}

function SystemSettingsFields({
  draft,
  onChange,
}: {
  draft: SystemSettings;
  onChange: (draft: SystemSettings) => void;
}) {
  return (
    <div className="space-y-4">
      <TextField
        label="Idioma"
        value={draft.language}
        onChange={(language) => onChange({ ...draft, language })}
      />
      <TextField
        label="Moneda"
        value={draft.currency}
        onChange={(currency) => onChange({ ...draft, currency })}
      />
      <TextField
        label="Zona horaria"
        value={draft.timezone}
        onChange={(timezone) => onChange({ ...draft, timezone })}
      />
      <TextField
        label="Formato de fecha"
        value={draft.dateFormat}
        onChange={(dateFormat) => onChange({ ...draft, dateFormat })}
      />
      <TextField
        label="Formato de hora"
        value={draft.timeFormat}
        onChange={(timeFormat) => onChange({ ...draft, timeFormat })}
      />
    </div>
  );
}

function OperationSettingsFields({
  draft,
  onChange,
}: {
  draft: OperationSettings;
  onChange: (draft: OperationSettings) => void;
}) {
  const lengthValue = String(draft.folioLength);

  return (
    <div className="space-y-4">
      <label className="cc-panel-inset flex cursor-pointer items-start gap-3 rounded-xl px-3.5 py-3">
        <input
          type="checkbox"
          checked={draft.carryFinalCashToNextShift}
          onChange={(event) =>
            onChange({
              ...draft,
              carryFinalCashToNextShift: event.target.checked,
            })
          }
          className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <span>
          <span className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
            Caja 1 final pasa automáticamente al siguiente turno
          </span>
          <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">
            El saldo teórico de cierre sirve como apertura del siguiente turno.
          </span>
        </span>
      </label>
      <TextField
        label="Prefijo de depósitos"
        value={draft.depositPrefix}
        onChange={(depositPrefix) => onChange({ ...draft, depositPrefix })}
      />
      <TextField
        label="Prefijo de retiros"
        value={draft.withdrawalPrefix}
        onChange={(withdrawalPrefix) =>
          onChange({ ...draft, withdrawalPrefix })
        }
      />
      <TextField
        label="Prefijo de otros"
        value={draft.otherPrefix || "OTR"}
        onChange={(otherPrefix) => onChange({ ...draft, otherPrefix })}
      />
      <label className="block">
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Longitud del folio
        </span>
        <input
          type="number"
          min={1}
          max={12}
          value={lengthValue}
          onChange={(event) =>
            onChange({
              ...draft,
              folioLength: Number(event.target.value) || 1,
            })
          }
          className="field-input mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
        />
      </label>
    </div>
  );
}
