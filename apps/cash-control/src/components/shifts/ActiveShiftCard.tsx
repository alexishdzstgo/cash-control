"use client";

import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import type { ShiftViewModel } from "@/types/shift";

interface ActiveShiftCardProps {
  shift: ShiftViewModel;
  onViewDetails: () => void;
  onManageParticipants: () => void;
  onTransferResponsibility: () => void;
  canTransferResponsibility: boolean;
}

export function ActiveShiftCard({
  shift,
  onViewDetails,
  onManageParticipants,
  onTransferResponsibility,
  canTransferResponsibility,
}: ActiveShiftCardProps) {
  const router = useRouter();
  const responsible = shift.participants.find(
    (p) => p.userId === shift.responsibleUserId,
  );
  const activeParticipants = shift.participants.filter(
    (p) => p.status === "active",
  );

  const openedDateLabel = new Date(shift.openedAt).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <SurfaceCard
      title="Jornada en curso"
      subtitle={`Iniciado el ${openedDateLabel}`}
      icon={SystemIcons.shiftClock}
      iconTone={shift.status === "open" ? "mint" : "neutral"}
      action={
        <Badge variant={shift.status === "open" ? "success" : "neutral"}>
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              shift.status === "open" ? "cc-status-ok-dot" : "bg-slate-400"
            }`}
          />
          {shift.status === "open" ? "Abierto" : "Cerrado"}
        </Badge>
      }
    >
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="cc-panel-inset flex items-center justify-between gap-3 rounded-xl p-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Responsable
            </p>
            {responsible ? (
              <div className="mt-2 flex items-center gap-2">
                <UserAvatar
                  name={responsible.name}
                  avatar={responsible.avatar}
                  size="sm"
                />
                <p className="min-w-0 truncate text-sm font-bold text-slate-900 dark:text-white">
                  {responsible.name}
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                Sin asignar
              </p>
            )}
          </div>
          <IconBadge icon={SystemIcons.custodyShield} tone="mint" size="sm" />
        </div>

        <div className="cc-panel-inset flex items-center justify-between gap-3 rounded-xl p-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Folio
            </p>
            <p className="mt-1.5 truncate font-mono text-sm font-bold text-slate-900 dark:text-white">
              {shift.folio}
            </p>
          </div>
          <IconBadge icon={SystemIcons.receipt} tone="blue" size="sm" />
        </div>

        <div className="cc-panel-inset flex items-center justify-between gap-3 rounded-xl p-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Participantes activos
            </p>
            <p className="mt-1.5 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {activeParticipants.length}
            </p>
          </div>
          <IconBadge icon={SystemIcons.users} tone="violet" size="sm" />
        </div>

        <div className="cc-panel-inset flex items-center justify-between gap-3 rounded-xl p-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Caja 1 al abrir
            </p>
            <p className="mt-1.5 text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(shift.openingBalances.cashPhysical)}
            </p>
          </div>
          <IconBadge icon={SystemIcons.wallet} tone="mint" size="sm" />
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="outline" onClick={onViewDetails}>
          Ver detalles
        </Button>
        <Button variant="outline" onClick={onManageParticipants}>
          Administrar participantes
        </Button>
        <Button
          variant="outline"
          onClick={onTransferResponsibility}
          disabled={!canTransferResponsibility}
        >
          Transferir responsabilidad
        </Button>
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Para cerrar el turno, debes procesar el corte de caja general.
        </p>
        <Button
          variant="default"
          className="shrink-0"
          onClick={() => router.push("/cash-closing")}
        >
          <SystemIcons.receipt className="h-3.5 w-3.5" />
          Ir a corte de caja
        </Button>
      </div>
    </SurfaceCard>
  );
}
