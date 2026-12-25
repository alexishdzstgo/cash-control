"use client";

import Link from "next/link";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useShift } from "@/components/shifts/ShiftContext";
import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import { ArrowRight } from "@/components/system/icons";

function formatTime(value?: string): string {
  if (!value) return "—";
  if (value.includes("T")) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat("es-MX", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
    }
  }
  return value;
}

export function OwnerShiftOverview() {
  const { currentShift } = useShift();
  const { participants } = useMockSession();

  const activeMembers = participants.filter(
    (participant) => participant.status === "active",
  );

  const responsible = activeMembers.find(
    (participant) =>
      participant.participationType === "responsible" ||
      participant.userId === currentShift?.responsibleUserId,
  );

  const hasActiveShift =
    currentShift !== null && currentShift.status === "open";

  return (
    <SurfaceCard
      title="Turno actual"
      subtitle="Estado del turno y participantes"
      icon={hasActiveShift ? SystemIcons.userActive : SystemIcons.critical}
      iconTone={hasActiveShift ? "mint" : "neutral"}
      action={
        <Link
          href="/shifts"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
        >
          {hasActiveShift ? "Ver turno" : "Gestionar turnos"}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {hasActiveShift ? (
        <>
          <div className="cc-panel-inset flex items-start gap-3 rounded-xl p-3.5">
            <IconBadge icon={SystemIcons.userActive} tone="mint" size="md" />
            <div className="min-w-0">
              <p className="font-bold text-slate-900 dark:text-white">
                Turno activo
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                Folio {currentShift.folio} · Abierto a las{" "}
                {formatTime(currentShift.openedAt)}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Responsable:{" "}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {currentShift.responsibleUserName ||
                    responsible?.userName ||
                    "Sin asignar"}
                </span>
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <SystemIcons.users className="h-4 w-4" aria-hidden="true" />
            {activeMembers.length} participante
            {activeMembers.length === 1 ? "" : "s"} activo
            {activeMembers.length === 1 ? "" : "s"}
          </div>

          {activeMembers.length > 0 ? (
            <div className="mt-3 space-y-2">
              {activeMembers.map((participant) => (
                <div
                  key={participant.id}
                  className="cc-panel-inset flex items-center justify-between rounded-xl px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="cc-icon-badge cc-icon-badge-blue h-8 w-8 rounded-full text-xs font-bold">
                      {participant.userName
                        .split(" ")
                        .map((part) => part[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {participant.userName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {participant.participationType === "responsible" ||
                        participant.userId === currentShift.responsibleUserId
                          ? "Responsable"
                          : "Operador"}{" "}
                        · Inició {formatTime(participant.startedAt)}
                      </p>
                    </div>
                  </div>
                  <span className="cc-status-ok cc-status-ok-text inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold">
                    <span className="cc-status-ok-dot h-1.5 w-1.5 rounded-full" />
                    Activo
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs italic text-slate-400">
              No hay operadores registrados en este momento.
            </p>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <IconBadge icon={SystemIcons.critical} tone="neutral" size="lg" />
          <p className="mt-3 font-bold text-slate-900 dark:text-white">
            No hay turno abierto
          </p>
          <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
            Actualmente no hay ninguna jornada de caja activa en el sistema.
          </p>
          <Link href="/shifts" className="btn-secondary mt-4 text-xs">
            Iniciar un turno
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}
    </SurfaceCard>
  );
}
