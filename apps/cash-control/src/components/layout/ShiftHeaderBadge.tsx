"use client";

import { Clock } from "lucide-react";
import { useTerminalSession } from "@/features/session/TerminalSessionContext";

export function ShiftHeaderBadge() {
  const { hasOpenShift, shiftFolio, operatorName } = useTerminalSession();

  if (hasOpenShift) {
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-xs shadow-xs transition animate-fade-in">
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>

        <span className="font-semibold text-emerald-950 tracking-tight">
          Turno {shiftFolio || "Activo"}
        </span>

        {operatorName && (
          <span className="hidden sm:inline border-l border-emerald-200 pl-2 font-medium text-emerald-800">
            {operatorName}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-500 shadow-xs">
      <Clock className="h-3 w-3 text-slate-400" />
      <span>Sin turno abierto</span>
    </div>
  );
}
