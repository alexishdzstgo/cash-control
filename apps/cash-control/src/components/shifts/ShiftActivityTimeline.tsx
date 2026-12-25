"use client";

import { useState } from "react";
import { SurfaceCard, SystemIcons } from "@/components/system";
import type { ShiftActivity } from "@/types/shift";
import { ShiftActivityList } from "./ShiftActivityList";
import { ShiftActivityModal } from "./ShiftActivityModal";

export function ShiftActivityTimeline({
  activities,
  folio,
}: {
  activities: ShiftActivity[];
  folio: string;
}) {
  const [showAll, setShowAll] = useState(false);

  return (
    <SurfaceCard
      title="Actividad reciente del turno"
      subtitle="Últimos eventos de la jornada actual"
      icon={SystemIcons.history}
      iconTone="blue"
      action={
        activities.length > 0 ? (
          <button
            type="button"
            className="text-xs font-semibold text-blue-600 transition-colors hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300"
            onClick={() => setShowAll(true)}
          >
            Ver toda la actividad
          </button>
        ) : undefined
      }
    >
      {activities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No hay actividad registrada en este turno.
          </p>
        </div>
      ) : (
        <ShiftActivityList activities={activities.slice(0, 5)} />
      )}
      {showAll && (
        <ShiftActivityModal
          folio={folio}
          activities={activities}
          onClose={() => setShowAll(false)}
        />
      )}
    </SurfaceCard>
  );
}
