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

export type ConfirmDialogTone = "amber" | "blue" | "mint" | "violet" | "rose";

type ConfirmDialogProps = {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isConfirmDisabled?: boolean;
  tone?: ConfirmDialogTone;
  icon?: AppIcon;
  onConfirm: () => void;
  onCancel: () => void;
};

const HERO_TONE_CLASS: Record<ConfirmDialogTone, string> = {
  amber:
    "bg-gradient-to-br from-amber-400 to-orange-500 shadow-[0_12px_32px_rgba(245,158,11,0.42)]",
  blue: "bg-gradient-to-br from-blue-500 to-indigo-600 shadow-[0_12px_32px_rgba(59,130,246,0.42)]",
  mint: "bg-gradient-to-br from-emerald-400 to-teal-500 shadow-[0_12px_32px_rgba(16,185,129,0.42)]",
  violet:
    "bg-gradient-to-br from-violet-500 to-purple-600 shadow-[0_12px_32px_rgba(139,92,246,0.42)]",
  rose: "bg-gradient-to-br from-rose-500 to-red-600 shadow-[0_12px_32px_rgba(244,63,94,0.42)]",
};

const CONFIRM_BTN_TONE_CLASS: Record<ConfirmDialogTone, string> = {
  amber:
    "bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-[0_8px_20px_rgba(245,158,11,0.34)] hover:from-amber-300 hover:to-orange-400",
  blue: "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_8px_20px_rgba(37,99,235,0.32)] hover:from-blue-500 hover:to-indigo-500",
  mint: "bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-[0_8px_20px_rgba(16,185,129,0.32)] hover:from-emerald-400 hover:to-teal-400",
  violet:
    "bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-[0_8px_20px_rgba(124,58,237,0.34)] hover:from-violet-500 hover:to-purple-500",
  rose: "bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-[0_8px_20px_rgba(244,63,94,0.34)] hover:from-rose-400 hover:to-red-500",
};

export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  isConfirmDisabled = false,
  tone = "amber",
  icon,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onCancel();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onCancel]);

  if (!isOpen || typeof document === "undefined") {
    return null;
  }

  const HeroIcon =
    icon ?? (tone === "mint" || tone === "blue" ? ShieldCheck : AlertTriangle);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Cerrar confirmación"
        onClick={onCancel}
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs"
      />

      <div className="relative z-10 w-full max-w-[440px] overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200 dark:border-slate-700/80 dark:bg-[#1B263B] dark:shadow-[0_24px_64px_rgba(0,0,0,0.58)]">
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar confirmación"
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700/60 dark:hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full text-white ${HERO_TONE_CLASS[tone]}`}
          >
            <HeroIcon className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2
            id="confirm-dialog-title"
            className="mt-4 text-xl font-extrabold tracking-tight text-slate-950 dark:text-white"
          >
            {title}
          </h2>
        </div>

        <div className="mt-4 rounded-2xl border border-slate-200/90 bg-slate-50/85 px-4 py-4 text-center text-sm leading-relaxed text-slate-600 dark:border-slate-700/80 dark:bg-[#23314A]/75 dark:text-slate-300">
          {description}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-950 dark:border-slate-600/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isConfirmDisabled}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${CONFIRM_BTN_TONE_CLASS[tone]}`}
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
