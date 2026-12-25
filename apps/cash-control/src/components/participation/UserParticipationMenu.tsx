"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useNotification } from "@/components/shared/NotificationProvider";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge, SystemIcons } from "@/components/system";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
} from "@/components/system/icons";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";
import { AssumeResponsibilityModal } from "./AssumeResponsibilityModal";
import { EndParticipationModal } from "./EndParticipationModal";
import { TransferResponsibilityModal } from "./TransferResponsibilityModal";
import { useAssumeResponsibility } from "./useAssumeResponsibility";
import {
  type TransferSuccessPayload,
  useResponsibilityTransfer,
} from "./useResponsibilityTransfer";

export function UserParticipationMenu() {
  const router = useRouter();
  const { showSuccess } = useNotification();
  const { isShiftOpen, currentShift } = useShift();
  const terminalSession = useTerminalSession();
  const shiftIsOpen = isShiftOpen() || terminalSession.hasOpenShift;
  const activeShiftFolio =
    terminalSession.shiftFolio || currentShift?.folio || null;
  const {
    authenticatedUser,
    getUserAvatar,
    participants,
    activateParticipation,
    updateAuthenticatedUser,
    lockSession,
    addActivityEvent,
    refreshSessionData,
  } = useMockSession();

  const [isOpen, setIsOpen] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  const [isEnding, setIsEnding] = useState(false);

  const activeParticipants = participants.filter((p) => p.status === "active");
  const otherActiveParticipants = activeParticipants.filter(
    (p) => p.userId !== authenticatedUser?.userId,
  );

  // Solo se puede transferir el turno a compañeros que tengan participación activa en el turno
  const eligibleUsers = otherActiveParticipants.map((p) => ({
    userId: p.userId,
    userName: p.userName,
  }));

  const handleTransferSuccess = useCallback(
    async ({
      newResponsible,
      endedOwnParticipation,
    }: TransferSuccessPayload) => {
      addActivityEvent(
        `Responsabilidad del turno transferida a ${newResponsible.userName}`,
      );

      if (endedOwnParticipation) {
        showSuccess(
          `Turno transferido a ${newResponsible.userName}. Tu participación ha finalizado.`,
        );
        setIsOpen(false);
        setShowEndModal(false);
        try {
          await fetch("/api/v2/workstation/lock-session", { method: "POST" });
        } catch {}
        lockSession();
        router.push("/workstation");
      } else {
        // Regla 16.7: Se mantiene la sesión del emisor sin cambio silencioso de cuenta
        showSuccess(
          `Turno transferido a ${newResponsible.userName}. Ahora participas como apoyo.`,
        );
      }
    },
    [addActivityEvent, showSuccess, lockSession, router],
  );

  const {
    showTransferModal,
    selectedTransferUser,
    transferPin,
    transferError,
    endMyParticipation,
    isEnding: isTransferEnding,
    openTransfer,
    closeTransfer,
    selectUser,
    clearSelectedUser,
    handlePinChange,
    handleEndMyParticipationChange,
    handleTransferConfirm,
  } = useResponsibilityTransfer(
    eligibleUsers,
    refreshSessionData,
    handleTransferSuccess,
  );

  const menuRef = useRef<HTMLDivElement>(null);

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleEscape);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  const activeParticipation = authenticatedUser?.hasActiveParticipation
    ? activeParticipants.find((p) => p.userId === authenticatedUser.userId)
    : undefined;

  const {
    showAssumeModal,
    assumePin,
    assumeError,
    isAssuming,
    openAssume,
    closeAssume,
    handlePinChange: handleAssumePinChange,
    handleAssumeConfirm,
  } = useAssumeResponsibility(
    authenticatedUser?.userId || "",
    refreshSessionData,
  );

  const hasAnyResponsible = participants.some(
    (p) => p.participationType === "responsible" && p.status === "active",
  );
  const noOneIsResponsible = !hasAnyResponsible;

  const isResponsible =
    activeParticipation?.participationType === "responsible";

  const getStatusText = () => {
    if (!activeParticipation) return "Sin participación";
    if (isResponsible) return "Responsable del turno";
    return "Participación activa";
  };

  const getCompactRoleLabel = () => {
    if (!activeParticipation) return "Sin participación activa";
    if (isResponsible) return "Responsable";
    return "Apoyo operativo";
  };

  const formatCompactFolio = (folio: string | null) => {
    if (!folio) return null;
    if (folio.length <= 16) return folio;
    return `${folio.slice(0, 11)}…${folio.slice(-5)}`;
  };

  const currentUserAvatar = getUserAvatar(authenticatedUser?.userId ?? "");

  const [isActivating, setIsActivating] = useState(false);

  const handleStartParticipation = useCallback(async () => {
    if (!authenticatedUser || isActivating) return;

    setIsActivating(true);

    try {
      const result = await activateParticipation();

      if (!result.ok) {
        alert(result.error ?? "No se pudo activar la participación.");
        return;
      }

      setIsOpen(false);
    } catch (error) {
      console.error("Error activando participación:", error);
      alert("No se pudo activar la participación.");
    } finally {
      setIsActivating(false);
    }
  }, [authenticatedUser, isActivating, activateParticipation]);

  const handleLockSession = useCallback(async () => {
    setIsOpen(false);
    setShowEndModal(false);
    closeTransfer();
    try {
      await fetch("/api/v2/workstation/lock-session", { method: "POST" });
    } catch {}
    lockSession();
    router.push("/workstation");
  }, [lockSession, router, closeTransfer]);

  const handleProfileNavigation = useCallback(
    (href: string) => {
      setIsOpen(false);
      router.push(href);
    },
    [router],
  );

  const handleEndParticipation = useCallback(async () => {
    if (!authenticatedUser) return;

    setIsEnding(true);

    try {
      const response = await fetch("/api/v2/workstation/end-participation", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ memberId: authenticatedUser.userId }),
      });

      const result = await response.json();

      if (!response.ok || !result.ok) {
        alert(result.error ?? "No se pudo finalizar la participación.");
        return;
      }

      updateAuthenticatedUser({
        hasActiveParticipation: false,
      });

      await refreshSessionData();

      setShowEndModal(false);

      addActivityEvent(
        `${authenticatedUser.userName} finalizó su participación`,
      );

      setIsOpen(false);
    } catch (error) {
      console.error("Error finalizando participación:", error);
      alert("No se pudo finalizar la participación.");
    } finally {
      setIsEnding(false);
    }
  }, [
    authenticatedUser,
    addActivityEvent,
    refreshSessionData,
    updateAuthenticatedUser,
  ]);

  // Only render if authenticated
  if (!authenticatedUser) {
    return null;
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        title={`${authenticatedUser.userName} · ${getStatusText()}`}
        className="inline-flex h-[46px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700/80 @[1280px]/header:gap-2.5 @[1280px]/header:px-2.5 @[1280px]/header:pr-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        aria-expanded={isOpen}
        aria-haspopup="menu"
      >
        <div className="relative shrink-0">
          <UserAvatar
            name={authenticatedUser.userName}
            avatar={currentUserAvatar}
            size="sm"
            className="ring-2 ring-slate-100 dark:ring-slate-700"
          />
          <span
            className={`absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-800 ${
              shiftIsOpen
                ? "cc-status-ok-dot"
                : "bg-slate-400 dark:bg-slate-500"
            }`}
            title={shiftIsOpen ? "Turno abierto" : "Sin turno abierto"}
          />
        </div>

        <span className="hidden max-w-[130px] truncate font-semibold text-slate-800 dark:text-slate-100 @[1280px]/header:inline">
          {authenticatedUser.userName}
        </span>

        {activeParticipation ? (
          <span className="cc-status-ok cc-status-ok-text hidden @[1460px]/header:inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold">
            <span className="cc-status-ok-dot h-1.5 w-1.5 rounded-full" />
            {getStatusText()}
          </span>
        ) : (
          <span className="hidden @[1460px]/header:inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700/70 dark:text-slate-300">
            {getStatusText()}
          </span>
        )}
        <ChevronDown
          className={`hidden h-3.5 w-3.5 text-slate-400 transition-transform duration-150 @[1280px]/header:inline ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          className="absolute right-0 top-full z-50 mt-2 max-h-[calc(100vh-5rem)] w-[336px] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-800"
          role="menu"
        >
          {/* Cabecera del usuario — limpia y sin repeticiones */}
          <div className="border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <UserAvatar
                name={authenticatedUser.userName}
                avatar={currentUserAvatar}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                    {authenticatedUser.userName}
                  </p>
                  <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {authenticatedUser.systemRole === "owner"
                      ? "Dueño"
                      : "Cajero"}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      activeParticipation
                        ? "cc-status-ok-dot"
                        : "bg-slate-400 dark:bg-slate-500"
                    }`}
                  />
                  <span
                    className={
                      activeParticipation
                        ? "cc-status-ok-text font-medium"
                        : "text-slate-500 dark:text-slate-400"
                    }
                  >
                    {getCompactRoleLabel()}
                  </span>
                  {activeParticipation && (
                    <span className="text-slate-400 dark:text-slate-500">
                      · desde {activeParticipation.startedAt}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bloque de Turno + Acción principal (tarjetas neutras + íconos squircle) */}
          <div className="space-y-2.5 p-3">
            {/* Estado del turno */}
            <div className="cc-panel-inset flex items-center gap-3 rounded-xl p-3">
              <IconBadge
                icon={SystemIcons.shiftClock}
                tone={shiftIsOpen ? "mint" : "neutral"}
                size="md"
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                    {shiftIsOpen ? "Turno abierto" : "Sin turno abierto"}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      router.push("/shifts");
                    }}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-600 transition hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                  >
                    {shiftIsOpen ? "Ver turno" : "Abrir"}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
                <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {shiftIsOpen
                    ? (formatCompactFolio(activeShiftFolio) ?? "Turno activo")
                    : "Inicia un turno para operar"}
                </p>
              </div>
            </div>

            {/* Acción operativa de custodia / participación */}
            {!activeParticipation ? (
              shiftIsOpen ? (
                <button
                  type="button"
                  onClick={handleStartParticipation}
                  disabled={isActivating}
                  className="cc-panel-inset flex w-full items-center gap-3 rounded-xl p-3 text-left transition hover:border-emerald-400/50 disabled:cursor-not-allowed disabled:opacity-60"
                  role="menuitem"
                >
                  <IconBadge
                    icon={SystemIcons.userActive}
                    tone="mint"
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                      {isActivating
                        ? "Activando participación..."
                        : "Activar participación"}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Únete al turno abierto para operar
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    router.push("/shifts");
                  }}
                  className="btn-primary w-full justify-center py-2.5 text-xs"
                  role="menuitem"
                >
                  <SystemIcons.shiftStart className="h-4 w-4" />
                  Ir a abrir turno
                </button>
              )
            ) : isResponsible ? (
              otherActiveParticipants.length > 0 ? (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      openTransfer();
                    }}
                    className="cc-panel-inset flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:brightness-98 dark:hover:brightness-110"
                    role="menuitem"
                  >
                    <IconBadge
                      icon={SystemIcons.custodyShield}
                      tone="violet"
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                        Transferir turno
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Entregar custodia a un compañero activo
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                  {!isShiftOpen() && (
                    <button
                      type="button"
                      onClick={() => {
                        closeTransfer();
                        setShowEndModal(true);
                      }}
                      className="cc-panel-inset flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:brightness-98 dark:hover:brightness-110"
                      role="menuitem"
                    >
                      <IconBadge
                        icon={SystemIcons.userEnd}
                        tone="rose"
                        size="md"
                      />
                      <span className="flex-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        Finalizar participación
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="cc-panel-inset space-y-2.5 rounded-xl p-3">
                  <div className="flex items-start gap-3">
                    <IconBadge
                      icon={SystemIcons.warning}
                      tone="amber"
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                        Sin compañeros para transferir
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Para finalizar tu custodia de caja, realiza el corte del
                        turno.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      router.push("/cash-closing");
                    }}
                    className="btn-primary w-full justify-center py-2 text-xs"
                  >
                    <SystemIcons.receipt className="h-3.5 w-3.5" />
                    Realizar corte de caja
                  </button>
                </div>
              )
            ) : noOneIsResponsible ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    openAssume();
                  }}
                  className="cc-panel-inset flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:brightness-98 dark:hover:brightness-110"
                  role="menuitem"
                >
                  <IconBadge
                    icon={SystemIcons.custodyShield}
                    tone="violet"
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                      Asumir responsabilidad
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tomar custodia del turno actual
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeTransfer();
                    setShowEndModal(true);
                  }}
                  className="cc-panel-inset flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:brightness-98 dark:hover:brightness-110"
                  role="menuitem"
                >
                  <IconBadge icon={SystemIcons.userEnd} tone="rose" size="md" />
                  <span className="flex-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Finalizar participación
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  closeTransfer();
                  setShowEndModal(true);
                }}
                className="cc-panel-inset flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:brightness-98 dark:hover:brightness-110"
                role="menuitem"
              >
                <IconBadge icon={SystemIcons.userEnd} tone="rose" size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                    Finalizar participación
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Salir del turno como apoyo
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
            )}
          </div>

          {/* Cuenta: Mi perfil y Cerrar sesión bien diferenciados con íconos squircle */}
          <div className="space-y-1 border-t border-slate-100 p-2.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handleProfileNavigation("/profile")}
              className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/80"
              role="menuitem"
            >
              <IconBadge icon={SystemIcons.profile} tone="blue" size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Mi perfil
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Correo, contraseña y PIN
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
            </button>

            <button
              type="button"
              onClick={handleLockSession}
              className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-rose-50/70 dark:hover:bg-rose-500/10"
              role="menuitem"
            >
              <IconBadge icon={SystemIcons.logout} tone="rose" size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 group-hover:text-rose-700 dark:text-slate-100 dark:group-hover:text-rose-300">
                  Cerrar sesión
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Bloquear estación de trabajo
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      )}

      {showEndModal && (
        <EndParticipationModal
          isEnding={isEnding}
          onClose={() => setShowEndModal(false)}
          onConfirm={handleEndParticipation}
        />
      )}

      {showTransferModal && (
        <TransferResponsibilityModal
          isEnding={isTransferEnding}
          eligibleUsers={eligibleUsers}
          selectedParticipant={selectedTransferUser}
          transferPin={transferPin}
          transferError={transferError}
          endMyParticipation={endMyParticipation}
          onEndMyParticipationChange={handleEndMyParticipationChange}
          onSelectUser={selectUser}
          onClearSelectedUser={clearSelectedUser}
          onClose={closeTransfer}
          onPinChange={handlePinChange}
          onConfirm={handleTransferConfirm}
        />
      )}

      {showAssumeModal && (
        <AssumeResponsibilityModal
          isAssuming={isAssuming}
          assumePin={assumePin}
          assumeError={assumeError}
          onClose={closeAssume}
          onPinChange={handleAssumePinChange}
          onConfirm={handleAssumeConfirm}
          userName={authenticatedUser?.userName || ""}
        />
      )}
    </div>
  );
}
