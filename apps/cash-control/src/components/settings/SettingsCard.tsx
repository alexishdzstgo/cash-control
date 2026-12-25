import type { ReactNode } from "react";
import { SurfaceCard } from "@/components/system";
import type { SystemIcon, SystemTone } from "@/components/system/IconBadge";

type SettingsCardProps = {
  title: string;
  description?: string;
  icon?: SystemIcon;
  iconTone?: SystemTone;
  action?: ReactNode;
  children: ReactNode;
};

export function SettingsCard({
  title,
  description,
  icon,
  iconTone = "blue",
  action,
  children,
}: SettingsCardProps) {
  return (
    <SurfaceCard
      title={title}
      subtitle={description}
      icon={icon}
      iconTone={iconTone}
      action={action}
    >
      <div className="space-y-3">{children}</div>
    </SurfaceCard>
  );
}

export function SettingsRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="cc-panel-inset flex items-center justify-between gap-4 rounded-xl px-3.5 py-2.5">
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-right text-sm font-semibold text-slate-900 dark:text-white">
        {value}
      </p>
    </div>
  );
}
