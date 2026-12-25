export type AlertTone = "success" | "warning" | "critical" | "review";

export const alertToneStyles: Record<
  AlertTone,
  {
    accentBorder: string;
    badge: string;
    border: string;
    icon: string;
    progress: string;
    softPanel: string;
    text: string;
  }
> = {
  success: {
    accentBorder: "border-l-emerald-400 dark:border-l-emerald-500",
    badge:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300",
    border: "border-slate-200 dark:border-slate-700",
    icon: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
    progress: "bg-emerald-500",
    softPanel: "cc-surface-card",
    text: "text-emerald-700 dark:text-emerald-400",
  },
  warning: {
    accentBorder: "border-l-amber-400 dark:border-l-amber-500",
    badge:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300",
    border: "border-amber-200 dark:border-amber-500/35",
    icon: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
    progress: "bg-amber-500",
    softPanel: "cc-surface-card",
    text: "text-amber-700 dark:text-amber-300",
  },
  critical: {
    accentBorder: "border-l-rose-400 dark:border-l-rose-500",
    badge:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300",
    border: "border-rose-200 dark:border-rose-500/40",
    icon: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400",
    progress: "bg-rose-500",
    softPanel: "cc-surface-card",
    text: "text-rose-700 dark:text-rose-400",
  },
  review: {
    accentBorder: "border-l-blue-400 dark:border-l-sky-500",
    badge:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-sky-300",
    border: "border-blue-200 dark:border-sky-500/35",
    icon: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-sky-400",
    progress: "bg-blue-500",
    softPanel: "cc-surface-card",
    text: "text-blue-700 dark:text-sky-400",
  },
};
