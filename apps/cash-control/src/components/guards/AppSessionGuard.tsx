"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { UserAvatar } from "@/components/shared/UserAvatar";
import {
  AlertTriangle,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from "@/components/system/icons";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import { subscribeSessionAuthEvent } from "@/lib/api-v2/sessionEvents";

const INACTIVITY_LOCK_MS = 30 * 60 * 1000; // 30 minutos sin actividad
const ACTIVITY_CHECK_INTERVAL_MS = 30 * 1000; // Comprobación ligera cada 30 s
const FOCUS_RECHECK_MIN_GAP_MS = 30 * 1000; // Evita revalidar en cada alt-tab rápido

type LockReason = {
  mode: "inactivity" | "operator_expired";
  title: string;
  message: string;
};

/**
 * Protección centralizada de sesión para todos los módulos bajo `src/app/(app)/`.
 *
 * Capas implementadas:
 * 1. Guard global de acceso: impide renderizar vistas con saldos en $0.00 si la sesión web/operador no es válida.
 * 2. Detección automática de expiración (24 h web / 16 h terminal): escucha eventos 401 de `v2Client`,
 *    programa temporizador exacto al `expiresAt` y revalida al volver a la pestaña.
 * 3. Bloqueo suave por inactividad (30 min): bloquea la pantalla pidiendo el PIN de 4 dígitos
 *    sin cerrar el turno abierto ni descartar el formulario en curso.
 */
export function AppSessionGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const {
    authenticatedUser,
    isSessionLoading,
    getUserAvatar,
    lockSession,
    refreshSessionData,
  } = useMockSession();
  const terminalSession = useTerminalSession();

  const [ownerAuthStatus, setOwnerAuthStatus] = useState<
    "checking" | "valid" | "expired"
  >("checking");
  const ownerAuthStatusRef = useRef<"checking" | "valid" | "expired">(
    "checking",
  );
  const [ownerExpiresAtMs, setOwnerExpiresAtMs] = useState<number | null>(null);
  const [lockReason, setLockReason] = useState<LockReason | null>(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const redirectingRef = useRef(false);
  const initialCheckDoneRef = useRef(false);
  const lastActivityRef = useRef<number>(Date.now());
  const lastOwnerCheckRef = useRef<number>(0);

  const redirectToWorkstation = useCallback(
    (reason?: "session_expired" | "unauthenticated") => {
      if (redirectingRef.current) return;
      redirectingRef.current = true;
      terminalSession.clearSession();
      lockSession();
      const target =
        reason === "session_expired"
          ? "/workstation?reason=session_expired"
          : "/workstation";
      router.replace(target);
    },
    [lockSession, router, terminalSession],
  );

  const verifyOwnerSession = useCallback(
    async (options?: { redirectOnExpired?: boolean }) => {
      lastOwnerCheckRef.current = Date.now();
      try {
        const res = await v2Client.getOwnerSession();
        if (res.ok && res.data) {
          ownerAuthStatusRef.current = "valid";
          setOwnerAuthStatus("valid");
          const parsedExp = res.data.expiresAt
            ? Date.parse(res.data.expiresAt)
            : NaN;
          setOwnerExpiresAtMs(Number.isFinite(parsedExp) ? parsedExp : null);
          return true;
        }
        ownerAuthStatusRef.current = "expired";
        setOwnerAuthStatus("expired");
        setOwnerExpiresAtMs(null);
        if (options?.redirectOnExpired !== false) {
          redirectToWorkstation("session_expired");
        }
        return false;
      } catch {
        // Error transitorio de red: no expulsar inmediatamente si ya había sesión válida
        return ownerAuthStatusRef.current === "valid";
      }
    },
    [redirectToWorkstation],
  );

  // Capa 1: Verificación inicial de sesión web al entrar a cualquier ruta protegida
  useEffect(() => {
    if (initialCheckDoneRef.current) return;
    initialCheckDoneRef.current = true;
    void verifyOwnerSession({ redirectOnExpired: true });
  }, [verifyOwnerSession]);

  // Capa 1 (operador): Si terminó de cargar sesión y no hay operador autenticado, salir a /workstation
  useEffect(() => {
    if (ownerAuthStatus === "expired") {
      redirectToWorkstation("session_expired");
      return;
    }
    if (!isSessionLoading && !authenticatedUser) {
      redirectToWorkstation("unauthenticated");
    }
  }, [
    authenticatedUser,
    isSessionLoading,
    ownerAuthStatus,
    redirectToWorkstation,
  ]);

  // Capa 2A: Escuchar eventos globales 401 emitidos por `v2Client` en cualquier módulo
  useEffect(() => {
    return subscribeSessionAuthEvent((event) => {
      if (event.kind === "owner_expired") {
        setOwnerAuthStatus("expired");
        redirectToWorkstation("session_expired");
        return;
      }

      if (event.kind === "operator_expired") {
        setPin("");
        setPinError(null);
        setLockReason({
          mode: "operator_expired",
          title: "Sesión de cajero expirada",
          message:
            event.message ||
            "Tu sesión operativa de terminal expiró o fue revocada. Ingresa tu PIN de 4 dígitos para continuar sin perder tu pantalla.",
        });
      }
    });
  }, [redirectToWorkstation]);

  // Capa 2B: Temporizador exacto al vencimiento `expiresAt` de la cookie web (24 h)
  useEffect(() => {
    if (!ownerExpiresAtMs || ownerAuthStatus !== "valid") return;

    const remainingMs = ownerExpiresAtMs - Date.now();
    if (remainingMs <= 0) {
      void verifyOwnerSession({ redirectOnExpired: true });
      return;
    }

    // Límite seguro para setTimeout en navegadores (2^31 - 1 ms)
    const delayMs = Math.min(remainingMs + 500, 2_147_483_647);
    const timer = window.setTimeout(() => {
      void verifyOwnerSession({ redirectOnExpired: true });
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [ownerAuthStatus, ownerExpiresAtMs, verifyOwnerSession]);

  // Capa 3 + Capa 2C: Seguimiento de actividad (30 min) y revalidación al volver a la pestaña
  useEffect(() => {
    if (ownerAuthStatus !== "valid" || !authenticatedUser) return;

    const markActivity = () => {
      if (lockReason) return;
      lastActivityRef.current = Date.now();
    };

    const checkInactivity = () => {
      if (lockReason) return;
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= INACTIVITY_LOCK_MS) {
        setPin("");
        setPinError(null);
        setLockReason({
          mode: "inactivity",
          title: "Pantalla bloqueada por inactividad",
          message:
            "Pasaron 30 minutos sin actividad en la terminal. Ingresa tu PIN de 4 dígitos para desbloquear. Tu turno abierto y los datos en pantalla siguen intactos.",
        });
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "hidden") return;

      // Si el equipo estuvo suspendido o la pestaña oculta >= 30 min, bloquear de inmediato
      checkInactivity();

      // Revalidar cookie web si pasaron al menos 30 s desde el último chequeo
      if (Date.now() - lastOwnerCheckRef.current >= FOCUS_RECHECK_MIN_GAP_MS) {
        void verifyOwnerSession({ redirectOnExpired: true });
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "mousemove",
      "touchstart",
      "wheel",
    ];

    for (const eventName of activityEvents) {
      window.addEventListener(eventName, markActivity, { passive: true });
    }
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    const intervalId = window.setInterval(
      checkInactivity,
      ACTIVITY_CHECK_INTERVAL_MS,
    );

    return () => {
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, markActivity);
      }
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [authenticatedUser, lockReason, ownerAuthStatus, verifyOwnerSession]);

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!authenticatedUser || isUnlocking) return;

    const cleanPin = pin.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setPinError("Ingresa tu PIN de 4 dígitos numéricos.");
      return;
    }

    setIsUnlocking(true);
    setPinError(null);

    try {
      // 1. Verificar primero que la sesión web de 24 h siga vigente
      const ownerStillValid = await verifyOwnerSession({
        redirectOnExpired: true,
      });
      if (!ownerStillValid) return;

      // 2. Validar PIN real contra PostgreSQL V2
      const pinRes = await v2Client.verifyMemberPin({
        memberId: authenticatedUser.userId,
        pin: cleanPin,
      });

      if (!pinRes.ok) {
        setPinError(
          pinRes.message || "No se pudo validar tu PIN. Intenta de nuevo.",
        );
        return;
      }

      if (!pinRes.data.valid) {
        setPinError(
          "PIN incorrecto. Verifica tus 4 dígitos o cambia de usuario en la estación.",
        );
        return;
      }

      // 3. Si el motivo fue sesión de operador expirada y hay turno abierto, renovar token de terminal (16 h)
      if (
        lockReason?.mode === "operator_expired" &&
        terminalSession.hasOpenShift &&
        terminalSession.businessId &&
        terminalSession.workstationId
      ) {
        const joinRes = await terminalSession.joinShift({
          businessId: terminalSession.businessId,
          workstationId: terminalSession.workstationId,
          operatorMemberId: authenticatedUser.userId,
          operatorName: authenticatedUser.userName,
          pin: cleanPin,
        });
        if (!joinRes.ok) {
          setPinError(
            joinRes.message ||
              "El PIN es válido, pero no se pudo renovar la sesión operativa de la terminal.",
          );
          return;
        }
      }

      await refreshSessionData();
      lastActivityRef.current = Date.now();
      setPin("");
      setPinError(null);
      setLockReason(null);
    } catch (err) {
      setPinError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error al desbloquear la sesión.",
      );
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleSwitchUser = () => {
    setLockReason(null);
    redirectToWorkstation("unauthenticated");
  };

  // Mientras valida sesión inicial, evitar destellos de saldos en $0.00
  if (ownerAuthStatus === "checking" || isSessionLoading) {
    return (
      <div className="app-surface flex h-screen w-full items-center justify-center p-6">
        <div className="cc-surface-card flex flex-col items-center gap-3 px-8 py-7 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-blue-600 dark:text-sky-400" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Verificando sesión activa...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Validando credenciales y estado de la estación.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (ownerAuthStatus === "expired" || !authenticatedUser) {
    return null;
  }

  const userAvatar = getUserAvatar(authenticatedUser.userId);

  return (
    <>
      {children}

      {lockReason && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="session-lock-title"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#1B263B] dark:shadow-[0_24px_64px_rgba(0,0,0,0.58)]">
            <div className="flex items-start gap-3.5 bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 px-6 py-5 text-white">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white backdrop-blur-xs">
                {lockReason.mode === "inactivity" ? (
                  <Lock className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <h2
                  id="session-lock-title"
                  className="text-base font-extrabold tracking-tight text-white"
                >
                  {lockReason.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-white/90">
                  {lockReason.message}
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleUnlockSubmit(e)}
              className="space-y-5 px-6 py-5"
            >
              {/* Usuario bloqueado */}
              <div className="cc-panel-inset flex items-center gap-3 rounded-xl p-3.5">
                <UserAvatar
                  name={authenticatedUser.userName}
                  avatar={userAvatar}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {authenticatedUser.userName}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    {authenticatedUser.systemRole === "owner"
                      ? "Dueño / Co-Dueño"
                      : "Operador en estación"}
                  </p>
                </div>
              </div>

              {/* Campo PIN */}
              <div className="space-y-1.5">
                <label
                  htmlFor="inactivity-unlock-pin"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  PIN de 4 dígitos para continuar
                </label>
                <input
                  id="inactivity-unlock-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={4}
                  value={pin}
                  disabled={isUnlocking}
                  onChange={(e) => {
                    const digits = e.target.value
                      .replace(/\D/g, "")
                      .slice(0, 4);
                    setPin(digits);
                    if (pinError) setPinError(null);
                  }}
                  placeholder="••••"
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-2xl font-bold tracking-[0.5em] text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              {pinError && (
                <div
                  role="alert"
                  className="cc-panel-inset flex items-start gap-2.5 rounded-xl border-rose-300/90 p-3 text-xs text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>{pinError}</span>
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={isUnlocking || pin.length !== 4}
                  className="btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isUnlocking ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Verificando PIN...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-4 w-4" />
                      <span>Desbloquear pantalla</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSwitchUser}
                  disabled={isUnlocking}
                  className="btn-secondary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Cambiar de usuario / Ir a Estación</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
