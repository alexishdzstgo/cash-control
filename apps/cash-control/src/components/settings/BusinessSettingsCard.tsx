import { IconBadge } from "@/components/system";
import { Building2, ImageIcon, Pencil } from "@/components/system/icons";
import type { BusinessSettings } from "@/types/settings";
import { SettingsCard, SettingsRow } from "./SettingsCard";

type BusinessSettingsCardProps = {
  settings: BusinessSettings;
  onEdit: () => void;
};

export function BusinessSettingsCard({
  settings,
  onEdit,
}: BusinessSettingsCardProps) {
  return (
    <SettingsCard
      title="Negocio"
      description="Identidad básica que se mostrará en pantallas administrativas."
      icon={Building2}
      iconTone="blue"
      action={
        <button type="button" className="btn-secondary" onClick={onEdit}>
          <Pencil className="h-4 w-4" />
          Editar
        </button>
      }
    >
      <div className="cc-panel-inset mb-4 flex items-center gap-3 rounded-xl border-dashed p-4">
        <IconBadge icon={ImageIcon} tone="neutral" size="lg" />
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {settings.logoPlaceholder}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Preparado para carga de logo futura.
          </p>
        </div>
      </div>
      <SettingsRow label="Nombre comercial" value={settings.businessName} />
      <SettingsRow label="Nombre corto" value={settings.shortName} />
      <SettingsRow label="Dirección" value={settings.address} />
      <SettingsRow label="Teléfono" value={settings.phone} />
    </SettingsCard>
  );
}
