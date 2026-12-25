import { Database } from "@/components/system/icons";
import { SettingsCard, SettingsRow } from "./SettingsCard";

const isProduction = process.env.NODE_ENV === "production";

const systemRows = [
  ["Aplicación", "Cash-Control"],
  ["Contabilidad", "Libro mayor de doble partida"],
  ["Desarrollado por", "Xolobit"],
  ["Entorno", isProduction ? "Producción" : "Desarrollo"],
] as const;

const projectStatusRows = [
  ["Base de datos", "PostgreSQL activo"],
  ["Autenticación", "Sesión segura + PIN de operador"],
  ["Comprobantes", "PDF al vuelo (retiros)"],
] as const;

export function SystemInformationCard() {
  return (
    <SettingsCard
      title="Información del sistema"
      description="Estado operativo actual y servicios conectados."
      icon={Database}
      iconTone="neutral"
    >
      {systemRows.map(([label, value]) => (
        <SettingsRow key={label} label={label} value={value} />
      ))}

      <div className="cc-panel-inset mt-4 rounded-xl px-3.5 py-3">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">
          Servicios activos
        </p>
        <div className="mt-3 space-y-2">
          {projectStatusRows.map(([label, value]) => (
            <SettingsRow key={label} label={label} value={value} />
          ))}
        </div>
      </div>
    </SettingsCard>
  );
}
