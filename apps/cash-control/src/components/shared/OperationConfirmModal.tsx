"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  type AppIcon,
  Check,
  ShieldCheck,
  X,
} from "@/components/system/icons";

export type OperationConfirmTone = "mint" | "blue" | "amber" | "violet";

export type OperationConfirmDetailRow = {
  label: string;
  value: string;
  mono?: boolean;
};

export type OperationConfirmModalProps = {
  isOpen: boolean;
  tone?: OperationConfirmTone;
  icon: AppIcon;
  title: string;
  subtitle: string;
  subjectTitle: string;
  subjectSubtitle: string;
  subjectInitials?: string;
  amountLabel: string;
  amountValue: number;
  details: OperationConfirmDetailRow[];
  infoMessage?: string;
  errorMessage?: string | null;
  confirmLabel: string;
  confirmIcon?: AppIcon;
  cancelLabel?: string;
  isSubmitting?: boolean;
  submittingLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

const HERO_TONE_CLASS: Record<OperationConfirmTone, string> = {
  mint: "bg-gradient-to-br from-emerald-400 to-teal-500 shadow-[0_12px_32px_rgba(16,185,129,0.42)]",
  blue: "bg-gradient-to-br from-blue-500 to-indigo-600 shadow-[0_12px_32px_rgba(59,130,246,0.42)]",
  amber:
    "bg-gradient-to-br from-amber-400 to-orange-500 shadow-[0_12px_32px_rgba(245,158,11,0.42)]",
  violet:
    "bg-gradient-to-br from-violet-500 to-purple-600 shadow-[0_12px_32px_rgba(139,92,246,0.42)]",
};

const AVATAR_TONE_CLASS: Record<OperationConfirmTone, string> = {
  mint: "bg-gradient-to-br from-emerald-500 to-teal-600",
  blue: "bg-gradient-to-br from-indigo-500 to-blue-600",
  amber: "bg-gradient-to-br from-indigo-500 to-violet-600",
  violet: "bg-gradient-to-br from-violet-500 to-fuchsia-600",
};

const CONFIRM_BTN_TONE_CLASS: Record<OperationConfirmTone, string> = {
  mint: "bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_8px_20px_rgba(16,185,129,0.32)] hover:from-emerald-400 hover:to-teal-400",
  blue: "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_8px_20px_rgba(37,99,235,0.32)] hover:from-blue-500 hover:to-indigo-500",
  amber:
    "bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-[0_8px_20px_rgba(245,158,11,0.35)] hover:from-amber-300 hover:to-orange-400",
  violet:
    "bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-[0_8px_20px_rgba(124,58,237,0.34)] hover:from-violet-500 hover:to-purple-500",
};

const INFO_BANNER_TONE_CLASS: Record<OperationConfirmTone, string> = {
  mint: "border-emerald-200 bg-emerald-50/90 text-emerald-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300",
  blue: "border-blue-200 bg-blue-50/90 text-blue-800 dark:border-blue-500/25 dark:bg-blue-500/10 dark:text-sky-300",
  amber:
    "border-amber-200 bg-amber-50/90 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300",
  violet:
    "border-violet-200 bg-violet-50/90 text-violet-800 dark:border-violet-500/25 dark:bg-violet-500/10 dark:text-violet-300",
};

function getInitials(text: string): string {
  const parts = text
    .trim()
    .split(/\s+/)
    .filter((part) => /[a-zA-Z0-9ÁÉÍÓÚÑáéíóúñ]/.test(part));
  if (parts.length === 0) return "OP";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function splitCurrencyParts(value: number): {
  whole: string;
  decimals: string;
} {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  const dotIndex = formatted.lastIndexOf(".");
  if (dotIndex === -1) return { whole: formatted, decimals: "" };
  return {
    whole: formatted.slice(0, dotIndex),
    decimals: formatted.slice(dotIndex),
  };
}

export function OperationConfirmModal({
  isOpen,
  tone = "blue",
  icon: HeroIcon,
  title,
  subtitle,
  subjectTitle,
  subjectSubtitle,
  subjectInitials,
  amountLabel,
  amountValue,
  details,
  infoMessage,
  errorMessage,
  confirmLabel,
  confirmIcon: ConfirmIcon = Check,
  cancelLabel = "Cancelar",
  isSubmitting = false,
  submittingLabel = "Procesando...",
  onCancel,
  onConfirm,
}: OperationConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isSubmitting, onCancel]);

  if (!isOpen || typeof document === "undefined") {
    return null;
  }

  const initials = (subjectInitials || getInitials(subjectTitle)).slice(0, 2);
  const { whole, decimals } = splitCurrencyParts(amountValue);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="operation-confirm-modal-title"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Cerrar ventana"
        disabled={isSubmitting}
        onClick={onCancel}
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs"
      />
      <div className="relative z-10 w-full max-w-[460px] overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700/80 dark:bg-[#1B263B] dark:shadow-[0_24px_64px_rgba(0,0,0,0.55)]">
        {/* Botón cerrar superior derecho */}
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          aria-label="Cerrar ventana"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-700/60 dark:hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Encabezado centrado estilo D Bank Confirm Transfer */}
        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full text-white ${HERO_TONE_CLASS[tone]}`}
          >
            <HeroIcon className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2
            id="operation-confirm-modal-title"
            className="mt-4 text-xl font-extrabold tracking-tight text-slate-950 dark:text-white"
          >
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        </div>

        {/* Tarjeta interior con sujeto, monto protagonista y detalles compactos */}
        <div className="mt-5 rounded-2xl border border-slate-200/90 bg-slate-50/85 p-4 dark:border-slate-700/80 dark:bg-[#23314A]/75">
          <div className="flex items-center gap-3 pb-3.5 border-b border-slate-200/80 dark:border-slate-700/80">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white shadow-sm ${AVATAR_TONE_CLASS[tone]}`}
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1 text-left">
              <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {subjectTitle}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {subjectSubtitle}
              </p>
            </div>
          </div>

          <div className="py-4 text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {amountLabel}
            </p>
            <p className="mt-1 font-extrabold tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
              <span className="text-3xl sm:text-[2.15rem]">{whole}</span>
              {decimals && (
                <span className="text-xl sm:text-2xl opacity-85">
                  {decimals}
                </span>
              )}
            </p>
          </div>

          {details.length > 0 && (
            <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-700/80">
              {details.map((row) => (
                <div
                  key={row.label}
                  className="flex items-baseline justify-between gap-3 text-xs"
                >
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    {row.label}
                  </span>
                  <span
                    className={`text-right font-semibold text-slate-800 dark:text-slate-100 break-words ${
                      row.mono ? "font-mono tabular-nums" : "tabular-nums"
                    }`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Franja informativa inferior */}
        {infoMessage && (
          <div
            className={`mt-4 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${INFO_BANNER_TONE_CLASS[tone]}`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{infoMessage}</span>
          </div>
        )}

        {/* Error descriptivo si el servidor rechazó la operación */}
        {errorMessage && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Dos botones de ancho completo */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${CONFIRM_BTN_TONE_CLASS[tone]}`}
          >
            <ConfirmIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isSubmitting ? submittingLabel : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
