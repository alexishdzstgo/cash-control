/**
 * Estilos globales reutilizables para tarjetas y botones de acción rápida.
 * Proporciona affordance interactiva con:
 * 1. Fondo azul suave en hover (`hover:bg-primary-blue-soft/70` y `hover:border-blue-200`).
 * 2. Rectángulo/barra indicadora lateral azul en el borde izquierdo (`rounded-r-full`).
 */

export const ACTION_BUTTON_CARD_CLASSES = {
  /** Contenedor interactivo centralizado (Light & Dark — estilo D Bank) */
  interactive:
    "group relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-inset-bg)] px-4 py-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-400/50 hover:bg-[var(--card)] hover:shadow-md dark:hover:border-sky-400/40",

  /** Contenedor en estado deshabilitado */
  disabled:
    "flex cursor-not-allowed items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-inset-bg)] px-4 py-3.5 opacity-55",

  /** Rectángulo indicador azul vertical a la izquierda */
  leftIndicator:
    "absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-[var(--accent-primary)] opacity-0 transition-opacity duration-200 group-hover:opacity-100",
} as const;
