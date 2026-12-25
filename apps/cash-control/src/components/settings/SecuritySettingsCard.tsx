import Link from "next/link";
import { ArrowRight, ShieldCheck } from "@/components/system/icons";
import { SettingsCard, SettingsRow } from "./SettingsCard";

const securityRows = [
  ["Acceso web", "Contraseña cifrada (scrypt) + cookie HttpOnly"],
  ["Protección de terminal", "PIN de 4 dígitos con límite de intentos"],
  ["Inactividad", "Bloqueo automático a los 30 minutos"],
  ["Control de roles", "Dueño, Co-Dueño y Operador"],
] as const;

export function SecuritySettingsCard() {
  return (
    <SettingsCard
      title="Seguridad"
      description="Controles activos de sesión, credenciales y protección de terminal."
      icon={ShieldCheck}
      iconTone="amber"
      action={
        <Link href="/profile" className="btn-secondary">
          Mi perfil
          <ArrowRight className="h-4 w-4" />
        </Link>
      }
    >
      {securityRows.map(([label, value]) => (
        <SettingsRow key={label} label={label} value={value} />
      ))}
    </SettingsCard>
  );
}
