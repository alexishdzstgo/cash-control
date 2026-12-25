"use client";

import { useMockSession } from "@/components/session/MockSessionContext";
import { ModalSection } from "@/components/shared/ModalShell";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { Check } from "@/components/system/icons";
import type { RegisteredUser } from "./types";

interface UserSelectionStepProps {
  registeredUsers: RegisteredUser[];
  activeUserIds: string[];
  selectedUserId: string | null;
  onSelect: (userId: string) => void;
  onBack: () => void;
  onContinue: () => void;
}

export function UserSelectionStep({
  registeredUsers,
  activeUserIds,
  selectedUserId,
  onSelect,
  onBack,
  onContinue,
}: UserSelectionStepProps) {
  const { getUserAvatar } = useMockSession();
  const inactiveUsers = registeredUsers.filter(
    (u) => !activeUserIds.includes(u.userId),
  );

  return (
    <div className="space-y-6">
      <ModalSection>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Nuevo participante
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Selecciona tu perfil para incorporarte a la jornada actual.
        </p>
      </ModalSection>

      {inactiveUsers.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Todos los usuarios registrados ya están participando activamente.
        </p>
      ) : (
        <ul className="space-y-2" aria-label="Usuarios disponibles">
          {inactiveUsers.map((user) => {
            const isSelected = selectedUserId === user.userId;
            return (
              <li key={user.userId}>
                <button
                  type="button"
                  onClick={() => onSelect(user.userId)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-left transition ${
                    isSelected
                      ? "border-blue-500 bg-blue-50/80 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-500/15"
                      : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <UserAvatar
                    name={user.userName}
                    avatar={getUserAvatar(user.userId)}
                  />
                  <div className="flex-1">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {user.userName}
                    </p>
                  </div>
                  {isSelected && (
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white">
                      <Check className="h-3.5 w-3.5" />
                    </div>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-5 dark:border-slate-700">
        <button type="button" className="btn-secondary" onClick={onBack}>
          Cancelar
        </button>
        <button
          type="button"
          className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
          onClick={onContinue}
          disabled={!selectedUserId}
        >
          Continuar
        </button>
      </div>
    </div>
  );
}
