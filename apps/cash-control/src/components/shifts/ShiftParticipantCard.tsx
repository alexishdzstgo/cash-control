"use client";

import { UserAvatar } from "@/components/shared/UserAvatar";
import { SystemIcons } from "@/components/system";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ShiftParticipant } from "@/types/shift";

interface ShiftParticipantCardProps {
  participant: ShiftParticipant;
  isResponsible: boolean;
  canRemove: boolean;
  canReceiveResponsibility: boolean;
  onRemove?: () => void;
  onTransfer?: () => void;
}

const systemRoleLabels: Record<string, string> = {
  owner: "Dueño",
  employee: "Empleado",
};

const systemRoleBadgeVariants: Record<string, "brand" | "neutral"> = {
  owner: "brand",
  employee: "neutral",
};

export function ShiftParticipantCard({
  participant,
  isResponsible,
  canRemove,
  canReceiveResponsibility,
  onRemove,
  onTransfer,
}: ShiftParticipantCardProps) {
  const joinedAt = new Date(participant.joinedAt).toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const showActions = !isResponsible && (canRemove || canReceiveResponsibility);

  return (
    <div className="cc-panel-inset rounded-xl p-4 transition-colors hover:border-slate-300 dark:hover:border-slate-600">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <UserAvatar
              name={participant.name}
              avatar={participant.avatar}
              size="sm"
            />
            <h4 className="font-bold text-slate-900 dark:text-white">
              {participant.name}
            </h4>
            <Badge
              variant={
                systemRoleBadgeVariants[participant.systemRole] ?? "neutral"
              }
            >
              {systemRoleLabels[participant.systemRole]}
            </Badge>
            {isResponsible ? (
              <Badge variant="success">
                <SystemIcons.custodyShield className="h-3 w-3" />
                Responsable del turno
              </Badge>
            ) : (
              <Badge variant="neutral">Apoyo</Badge>
            )}
          </div>

          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Incorporado a las {joinedAt}
          </p>
        </div>

        {showActions && (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {canReceiveResponsibility && onTransfer && (
              <Button
                variant="outline"
                size="sm"
                onClick={onTransfer}
                className="w-full sm:w-auto"
              >
                <SystemIcons.userActive className="mr-1.5 h-3.5 w-3.5 text-violet-500 dark:text-violet-400" />
                Entregar responsabilidad
              </Button>
            )}
            {canRemove && onRemove && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onRemove}
                className="w-full text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-500/15 sm:w-auto"
              >
                <SystemIcons.userEnd className="mr-1.5 h-3.5 w-3.5" />
                Retirar del turno
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
