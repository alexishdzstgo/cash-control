"use client";

import { ModalShell } from "@/components/shared/ModalShell";
import { Button } from "@/components/ui/button";

interface EndParticipationModalProps {
  isEnding: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function EndParticipationModal({
  isEnding,
  onClose,
  onConfirm,
}: EndParticipationModalProps) {
  return (
    <ModalShell
      title="Finalizar participación"
      onClose={onClose}
      closeOnOverlayClick
      maxWidth="sm"
      labelledById="end-participation-title"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={isEnding}>
            Cancelar
          </Button>
          <Button onClick={onConfirm} disabled={isEnding} className="gap-2">
            {isEnding ? "Finalizando..." : "Finalizar participación"}
          </Button>
        </div>
      }
    >
      <div className="cc-panel-inset rounded-xl p-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          ¿Deseas finalizar tu participación?
        </p>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Dejarás de aparecer como participante activo y tendrás que iniciar una
          nueva participación para volver a registrar operaciones.
        </p>
      </div>
    </ModalShell>
  );
}
