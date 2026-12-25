"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useShift } from "@/components/shifts/ShiftContext";
import {
  ArrowLeft,
  Loader2,
  PlayCircle,
  UserCheck,
} from "@/components/system/icons";
import { Button } from "@/components/ui/button";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";

interface ParticipationGuardProps {
  children: React.ReactNode;
}

export function ParticipationGuard({ children }: ParticipationGuardProps) {
  const router = useRouter();
  const { authenticatedUser, activateParticipation } = useMockSession();
  const { isShiftOpen } = useShift();
  const terminalSession = useTerminalSession();
  const [isActivating, setIsActivating] = useState(false);

  if (!authenticatedUser) {
    return null;
  }

  const hasActive = Boolean(authenticatedUser.hasActiveParticipation);
  const shiftIsOpen = isShiftOpen() || terminalSession.hasOpenShift;

  // If user has active participation and a shift is open, show the protected content
  if (hasActive && shiftIsOpen) {
    return <>{children}</>;
  }

  const handleStartParticipation = async () => {
    if (!authenticatedUser || isActivating) return;
    setIsActivating(true);
    try {
      const res = await activateParticipation();
      if (!res.ok) {
        alert(res.error ?? "No se pudo activar la participación.");
      }
    } finally {
      setIsActivating(false);
    }
  };

  // Regla 16.3 y 16.5: Si no existe ningún turno abierto, redirigir a abrir turno en lugar de activar participación
  if (!shiftIsOpen) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="cc-surface-card w-full max-w-md rounded-xl p-8">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <PlayCircle className="h-8 w-8" />
            </div>

            <h2 className="mt-4 text-xl font-semibold text-slate-900 dark:text-slate-100">
              No hay un turno abierto
            </h2>

            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Para registrar o gestionar operaciones primero debe abrirse un
              turno. Quien abra el turno asumirá automáticamente la
              responsabilidad titular.
            </p>

            <div className="mt-6 flex w-full flex-col gap-3">
              <Button
                onClick={() => router.push("/shifts")}
                className="w-full gap-2"
              >
                <PlayCircle className="h-4 w-4" />
                Ir a abrir turno
              </Button>

              <Button
                variant="outline"
                onClick={() => router.push("/")}
                className="w-full gap-2"
              >
                <ArrowLeft className="h-4 w-4" />
                Volver al Dashboard
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // If a shift IS open but user doesn't have active participation, show blocking screen to join as support
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
      <div className="cc-surface-card w-full max-w-md rounded-xl p-8">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <UserCheck className="h-8 w-8" />
          </div>

          <h2 className="mt-4 text-xl font-semibold text-slate-900 dark:text-slate-100">
            No tienes una participación activa
          </h2>

          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Para registrar o gestionar operaciones debes iniciar tu
            participación.
          </p>

          <div className="mt-6 flex w-full flex-col gap-3">
            <Button
              onClick={handleStartParticipation}
              disabled={isActivating}
              className="w-full gap-2"
            >
              {isActivating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Iniciando participación...
                </>
              ) : (
                <>
                  <UserCheck className="h-4 w-4" />
                  Iniciar participación
                </>
              )}
            </Button>

            <Button
              variant="outline"
              onClick={() => router.push("/")}
              disabled={isActivating}
              className="w-full gap-2"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver al Dashboard
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
