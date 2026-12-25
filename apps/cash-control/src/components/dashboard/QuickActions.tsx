"use client";

import Link from "next/link";
import { useMockSession } from "@/components/session/MockSessionContext";
import { ACTION_BUTTON_CARD_CLASSES } from "@/components/shared/actionButtonStyles";
import { useShift } from "@/components/shifts/ShiftContext";
import {
  IconBadge,
  SurfaceCard,
  type SystemIcon,
  SystemIcons,
  type SystemTone,
} from "@/components/system";
import { ArrowRight, Repeat } from "@/components/system/icons";

type QuickActionItem = {
  title: string;
  description: string;
  href: string;
  icon: SystemIcon;
  tone: SystemTone;
  requiresOpenShift?: boolean;
};

const baseQuickActions: QuickActionItem[] = [
  {
    title: "Nuevo depósito",
    description: "Registrar depósito",
    href: "/deposits",
    icon: SystemIcons.deposit,
    tone: "blue",
    requiresOpenShift: true,
  },
  {
    title: "Nuevo retiro",
    description: "Registrar retiro",
    href: "/withdrawals",
    icon: SystemIcons.withdrawal,
    tone: "mint",
    requiresOpenShift: true,
  },
  {
    title: "Otros",
    description: "Cobro o pago de tienda",
    href: "/other-movements",
    icon: Repeat,
    tone: "amber",
    requiresOpenShift: true,
  },
  {
    title: "Fondos del negocio",
    description: "Traslados, fondeos y gastos",
    href: "/business-funds",
    icon: SystemIcons.fundsTransfer,
    tone: "violet",
    requiresOpenShift: true,
  },
];

export function QuickActions() {
  const { currentShift } = useShift();
  const { hasActiveParticipation, authenticatedUser } = useMockSession();
  const isOwner = authenticatedUser?.systemRole === "owner";
  const userHasActiveParticipation = authenticatedUser
    ? hasActiveParticipation(authenticatedUser.userId)
    : false;
  const hasOpenShift = currentShift?.status === "open";

  const actions: QuickActionItem[] = [
    ...baseQuickActions,
    isOwner
      ? {
          title: "Ganancias y reportes",
          description: "Resumen, cortes e incidencias",
          href: "/reports",
          icon: SystemIcons.profit,
          tone: "mint",
          requiresOpenShift: false,
        }
      : {
          title: "Historial",
          description: "Buscar operación",
          href: "/history",
          icon: SystemIcons.history,
          tone: "blue",
          requiresOpenShift: false,
        },
  ];

  return (
    <SurfaceCard
      title="Acciones rápidas"
      subtitle="Accede a las tareas más utilizadas"
    >
      {!hasOpenShift ? (
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
          Inicia un turno para registrar operaciones.
        </p>
      ) : !userHasActiveParticipation ? (
        <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
          Activa tu participación para registrar operaciones.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {actions.map((action) => {
          // El dueño puede acceder a Fondos del negocio incluso con turno cerrado (Retiro del dueño / Capital)
          const allowWithoutShift =
            !action.requiresOpenShift ||
            (isOwner && action.href === "/business-funds");
          const disabled =
            !allowWithoutShift &&
            (!userHasActiveParticipation || !hasOpenShift);

          const content = (
            <>
              <IconBadge
                icon={action.icon}
                tone={disabled ? "neutral" : action.tone}
                size="md"
              />

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  {action.title}
                </p>

                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {action.description}
                </p>
              </div>

              <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-slate-600 dark:group-hover:text-slate-300" />
            </>
          );
          return disabled ? (
            <div
              key={action.href}
              aria-disabled="true"
              className={ACTION_BUTTON_CARD_CLASSES.disabled}
            >
              {content}
            </div>
          ) : (
            <Link
              key={action.href}
              href={action.href}
              className={ACTION_BUTTON_CARD_CLASSES.interactive}
            >
              <span
                className={ACTION_BUTTON_CARD_CLASSES.leftIndicator}
                aria-hidden="true"
              />
              {content}
            </Link>
          );
        })}
      </div>
    </SurfaceCard>
  );
}
