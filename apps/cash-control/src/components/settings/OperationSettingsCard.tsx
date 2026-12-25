import { ClipboardCheck, Pencil } from "@/components/system/icons";
import type { OperationSettings } from "@/types/settings";
import { SettingsCard, SettingsRow } from "./SettingsCard";

type OperationSettingsCardProps = {
  settings: OperationSettings;
  onEdit: () => void;
};

export function OperationSettingsCard({
  settings,
  onEdit,
}: OperationSettingsCardProps) {
  return (
    <SettingsCard
      title="Operación"
      description="Parámetros operativos visibles sin modificar reglas actuales."
      icon={ClipboardCheck}
      iconTone="mint"
      action={
        <button type="button" className="btn-secondary" onClick={onEdit}>
          <Pencil className="h-4 w-4" />
          Editar
        </button>
      }
    >
      <SettingsRow
        label="Caja 1 final pasa automáticamente al siguiente turno"
        value={settings.carryFinalCashToNextShift ? "Sí" : "No"}
      />
      <SettingsRow label="Prefijo depósitos" value={settings.depositPrefix} />
      <SettingsRow label="Prefijo retiros" value={settings.withdrawalPrefix} />
      <SettingsRow
        label="Prefijo otros"
        value={settings.otherPrefix || "OTR"}
      />
      <SettingsRow
        label="Longitud del folio"
        value={String(settings.folioLength)}
      />
      <div className="cc-panel-inset rounded-xl px-3.5 py-2.5">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Vista previa
        </p>
        <p className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
          {settings.depositPreview} · {settings.withdrawalPreview} ·{" "}
          {settings.otherPreview || "OTR-000042"}
        </p>
      </div>
    </SettingsCard>
  );
}
