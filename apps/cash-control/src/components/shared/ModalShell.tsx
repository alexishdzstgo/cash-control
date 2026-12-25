"use client";

import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  type AppIcon,
  ArrowDownToLine,
  ArrowLeftRight,
  BadgeDollarSign,
  Banknote,
  BellRing,
  Calculator,
  Clock3,
  FilePenLine,
  FileSearch,
  Landmark,
  Layers3,
  Lock,
  MessageSquareText,
  ReceiptText,
  RotateCcw,
  UserPlus,
  UserRoundCheck,
  Users,
  WalletCards,
  X,
} from "@/components/system/icons";

type ModalMaxWidth = "sm" | "md" | "lg" | "xl" | "2xl";
type ModalZIndex = "default" | "high" | "top";
export type ModalHeaderTone = "blue" | "violet" | "mint" | "amber" | "rose";

type ModalShellProps = {
  title: string;
  description?: ReactNode;
  icon?: AppIcon;
  headerTone?: ModalHeaderTone;
  children?: ReactNode;
  footer?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  maxWidth?: ModalMaxWidth;
  zIndex?: ModalZIndex;
  labelledById?: string;
  closeOnOverlayClick?: boolean;
  showCloseButton?: boolean;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
};

const maxWidthClasses: Record<ModalMaxWidth, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  "2xl": "max-w-6xl",
};

const zIndexClasses: Record<ModalZIndex, string> = {
  default: "z-50",
  high: "z-[75]",
  top: "z-[90]",
};

const headerToneClasses: Record<ModalHeaderTone, string> = {
  blue: "bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600",
  violet: "bg-gradient-to-r from-indigo-500 via-violet-600 to-purple-600",
  mint: "bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600",
  amber: "bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600",
  rose: "bg-gradient-to-r from-rose-500 via-red-500 to-rose-600",
};

/**
 * Selecciona un ícono semántico de cabecera automáticamente cuando el modal
 * no especifica uno explícito, garantizando consistencia visual en todo el sistema.
 */
function resolveDefaultModalIcon(title: string): AppIcon {
  const t = title.toLowerCase();
  if (t.includes("revertir") || t.includes("reversi")) return RotateCcw;
  if (
    t.includes("duplicad") ||
    t.includes("similar") ||
    t.includes("incidencia") ||
    t.includes("faltante") ||
    t.includes("sobrante")
  ) {
    return AlertTriangle;
  }
  if (t.includes("alerta")) return BellRing;
  if (t.includes("banco") || t.includes("cuenta bancaria")) return Landmark;
  if (
    t.includes("nuevo usuario") ||
    t.includes("agregar usuario") ||
    t.includes("agregar participante")
  ) {
    return UserPlus;
  }
  if (
    t.includes("usuario") ||
    t.includes("participante") ||
    t.includes("estación") ||
    t.includes("estacion") ||
    t.includes("acceso")
  ) {
    return Users;
  }
  if (t.includes("corte") || t.includes("cierre")) return Calculator;
  if (t.includes("turno") || t.includes("responsable") || t.includes("relevo"))
    return UserRoundCheck;
  if (t.includes("comisi") || t.includes("rango")) return BadgeDollarSign;
  if (t.includes("aclaraci")) return MessageSquareText;
  if (t.includes("corregir") || t.includes("editar")) return FilePenLine;
  if (t.includes("apartad")) return Lock;
  if (t.includes("entrega") || t.includes("retiro") || t.includes("efectivo"))
    return Banknote;
  if (t.includes("depósito") || t.includes("deposito")) return ArrowDownToLine;
  if (
    t.includes("fondo") ||
    t.includes("ganancia") ||
    t.includes("resguardo") ||
    t.includes("capital")
  ) {
    return WalletCards;
  }
  if (t.includes("auditor")) return FileSearch;
  if (t.includes("movimiento") || t.includes("otro")) return ArrowLeftRight;
  if (t.includes("folio") || t.includes("ticket") || t.includes("comprobante"))
    return ReceiptText;
  if (t.includes("actividad") || t.includes("historial")) return Clock3;
  return Layers3;
}

export function ModalShell({
  title,
  description,
  icon,
  headerTone = "blue",
  children,
  footer,
  onClose,
  closeLabel = "Cerrar",
  maxWidth = "lg",
  zIndex = "default",
  labelledById = "modal-shell-title",
  closeOnOverlayClick = false,
  showCloseButton = true,
  className = "",
  headerClassName = "",
  bodyClassName = "",
  footerClassName = "",
}: ModalShellProps) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (typeof document === "undefined") {
    return null;
  }

  const HeaderIcon = icon ?? resolveDefaultModalIcon(title);

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClasses[zIndex]} flex items-center justify-center overflow-y-auto bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6`}
    >
      {closeOnOverlayClick && onClose && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={closeLabel}
          className="fixed inset-0 cursor-default"
          onClick={onClose}
        />
      )}

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledById}
        className={`relative z-10 ${className.includes("my-") ? "" : "my-4"} flex ${className.includes("max-h-") ? "" : "max-h-[90dvh]"} w-full ${maxWidthClasses[maxWidth]} flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200 dark:border-slate-700/80 dark:bg-[#1B263B] dark:shadow-[0_24px_64px_rgba(0,0,0,0.58)] ${className}`}
      >
        <header
          className={`flex shrink-0 items-center justify-between gap-4 px-5 py-4 sm:px-6 ${headerToneClasses[headerTone]} ${headerClassName}`}
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/18 text-white shadow-xs backdrop-blur-xs">
              <HeaderIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id={labelledById}
                className="text-lg font-extrabold tracking-tight text-white"
              >
                {title}
              </h2>
              {description && (
                <p className="mt-0.5 text-sm leading-5 text-white/85">
                  {description}
                </p>
              )}
            </div>
          </div>

          {showCloseButton && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              aria-label={closeLabel}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </header>

        {children && (
          <div
            className={`scrollbar-hidden min-h-0 flex-1 ${
              bodyClassName.includes("overflow-hidden") ? "" : "overflow-y-auto"
            } px-5 py-5 sm:px-6 ${bodyClassName}`}
          >
            {children}
          </div>
        )}

        {footer && (
          <footer
            className={`shrink-0 border-t border-slate-200/80 bg-slate-50/75 px-5 py-4 sm:px-6 dark:border-slate-700/80 dark:bg-[#162033]/85 ${footerClassName}`}
          >
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function ModalSection({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-slate-200/90 bg-slate-50/80 p-4 dark:border-slate-700/80 dark:bg-[#23314A]/70 ${className}`}
    >
      {children}
    </section>
  );
}

export function ModalInfoItem({
  label,
  value,
  className = "",
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <div className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-white">
        {value}
      </div>
    </div>
  );
}
