"use client";

import { SurfaceCard, SystemIcons } from "@/components/system";
import { Button } from "@/components/ui/button";
import type { ShiftParticipant, ShiftViewModel } from "@/types/shift";
import { ShiftParticipantCard } from "./ShiftParticipantCard";

interface ShiftParticipantsProps {
  shift: ShiftViewModel;
  canAddParticipants: boolean;
  canRemoveParticipants: boolean;
  canTransferResponsibility: boolean;
  onAddParticipant: () => void;
  onRemoveParticipant: (participantId: string) => void;
  onTransferResponsibility: (participant: ShiftParticipant) => void;
}

export function ShiftParticipants({
  shift,
  canAddParticipants,
  canRemoveParticipants,
  canTransferResponsibility,
  onAddParticipant,
  onRemoveParticipant,
  onTransferResponsibility,
}: ShiftParticipantsProps) {
  const activeParticipants = shift.participants.filter(
    (p) => p.status === "active",
  );
  const leftParticipants = shift.participants.filter(
    (p) => p.status === "left",
  );

  const subtitle = `${activeParticipants.length} activo${
    activeParticipants.length !== 1 ? "s" : ""
  }${
    leftParticipants.length > 0
      ? ` · ${leftParticipants.length} retirado${
          leftParticipants.length !== 1 ? "s" : ""
        }`
      : ""
  }`;

  return (
    <SurfaceCard
      title="Participantes"
      subtitle={subtitle}
      icon={SystemIcons.users}
      iconTone="violet"
      action={
        canAddParticipants ? (
          <Button variant="outline" size="sm" onClick={onAddParticipant}>
            Agregar participante
          </Button>
        ) : undefined
      }
    >
      {activeParticipants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No hay participantes activos en este turno.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {activeParticipants.map((participant) => (
            <ShiftParticipantCard
              key={participant.id}
              participant={participant}
              isResponsible={participant.userId === shift.responsibleUserId}
              canRemove={
                canRemoveParticipants &&
                participant.userId !== shift.responsibleUserId
              }
              canReceiveResponsibility={
                canTransferResponsibility &&
                participant.status === "active" &&
                participant.userId !== shift.responsibleUserId
              }
              onRemove={() => onRemoveParticipant(participant.id)}
              onTransfer={() => onTransferResponsibility(participant)}
            />
          ))}
        </div>
      )}

      {leftParticipants.length > 0 && (
        <div className="mt-6 border-t border-[var(--border)] pt-4">
          <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Participantes retirados
          </h4>
          <div className="space-y-3">
            {leftParticipants.map((participant) => (
              <ShiftParticipantCard
                key={participant.id}
                participant={participant}
                isResponsible={false}
                canRemove={false}
                canReceiveResponsibility={false}
              />
            ))}
          </div>
        </div>
      )}
    </SurfaceCard>
  );
}
