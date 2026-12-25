"use client";

import { ModalShell } from "@/components/shared/ModalShell";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { ArrowRight, ShieldCheck } from "@/components/system/icons";
import { Button } from "@/components/ui/button";
import type { TransferSummary } from "@/lib/transferSummary";

export interface TransferTarget {
  userId: string;
  userName: string;
}

interface TransferResponsibilityModalProps {
  isEnding: boolean;
  eligibleUsers?: TransferTarget[];
  selectedParticipant: TransferTarget | null | undefined;
  transferSummary?: TransferSummary | null;
  transferPin: string;
  transferError: string;
  endMyParticipation?: boolean;
  onEndMyParticipationChange?: (checked: boolean) => void;
  onSelectUser?: (user: TransferTarget) => void;
  onClearSelectedUser?: () => void;
  onClose: () => void;
  onPinChange: (pin: string) => void;
  onConfirm: () => void;
}

export function TransferResponsibilityModal({
  isEnding,
  eligibleUsers = [],
  selectedParticipant,
  transferSummary: _transferSummary,
  transferPin,
  transferError,
  endMyParticipation = false,
  onEndMyParticipationChange,
  onSelectUser,
  onClearSelectedUser,
  onClose,
  onPinChange,
  onConfirm,
}: TransferResponsibilityModalProps) {
  return (
    <ModalShell
      title="Transferir turno"
      description="Entrega formal de custodia de caja y turno a otro operador."
      onClose={onClose}
      closeOnOverlayClick
      maxWidth="sm"
      labelledById="transfer-responsibility-title"
      footer={
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isEnding}
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancelar
          </button>
          {selectedParticipant && (
            <Button
              onClick={onConfirm}
              disabled={isEnding || transferPin.length !== 4}
              className="gap-2"
            >
              <ShieldCheck className="h-4 w-4" />
              {isEnding ? "Transfiriendo..." : "Confirmar entrega"}
            </Button>
          )}
        </div>
      }
    >
      {!selectedParticipant ? (
        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Seleccionar nuevo responsable
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Elige al empleado que recibirá la custodia del turno:
            </p>
          </div>

          {eligibleUsers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No hay otros participantes activos en el turno para recibir la
              responsabilidad.
            </div>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {eligibleUsers.map((user) => (
                <button
                  key={user.userId}
                  type="button"
                  onClick={() => onSelectUser?.(user)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-brand-primary hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900/70 dark:hover:border-blue-500 dark:hover:bg-slate-800/80"
                >
                  <div className="flex items-center gap-3">
                    <UserAvatar name={user.userName} size="sm" />
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {user.userName}
                    </span>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-500/30 dark:bg-blue-500/10">
            <div className="flex items-center gap-3">
              <UserAvatar name={selectedParticipant.userName} size="md" />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                  Receptor del turno
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {selectedParticipant.userName}
                </p>
              </div>
            </div>
            {eligibleUsers.length > 1 && onClearSelectedUser && (
              <button
                type="button"
                onClick={onClearSelectedUser}
                disabled={isEnding}
                className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-60 dark:text-blue-400"
              >
                Cambiar
              </button>
            )}
          </div>

          <div className="cc-panel-inset rounded-xl p-4 text-center">
            <p className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              {selectedParticipant.userName}, ingresa tu PIN de 4 dígitos para
              confirmar la recepción del turno:
            </p>
            <input
              type="password"
              maxLength={4}
              value={transferPin}
              onChange={(e) => onPinChange(e.target.value)}
              placeholder="••••"
              className="field-input mx-auto w-36 py-2 text-center font-mono text-3xl tracking-[0.4em]"
            />
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              Este PIN solo actualiza quién es el responsable del turno; no
              inicia sesión ni cambia la cuenta actual.
            </p>
          </div>

          {onEndMyParticipationChange && (
            <label className="cc-panel-inset flex cursor-pointer items-start gap-3 rounded-xl p-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/70">
              <input
                type="checkbox"
                checked={endMyParticipation}
                onChange={(e) => onEndMyParticipationChange(e.target.checked)}
                disabled={isEnding}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-primary focus:ring-brand-primary dark:border-slate-600"
              />
              <span className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <strong className="block font-semibold text-slate-900 dark:text-slate-100">
                  Finalizar también mi participación al transferir
                </strong>
                {endMyParticipation
                  ? "Al confirmar, saldrás del turno y tu sesión se cerrará para que el siguiente operador acceda."
                  : "Si no marcas esta opción, seguirás en tu sesión actual como participante de apoyo."}
              </span>
            </label>
          )}

          {transferError && (
            <p className="text-center text-sm font-medium text-red-600 dark:text-red-400">
              {transferError}
            </p>
          )}
        </div>
      )}
    </ModalShell>
  );
}
