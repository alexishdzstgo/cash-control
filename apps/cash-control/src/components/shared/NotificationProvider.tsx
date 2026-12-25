"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  type AppIcon,
  CheckCircle2,
  Clock3,
  X,
} from "@/components/system/icons";

export type NotificationType = "success" | "error" | "warning" | "info";

type ToastItem = {
  id: number;
  type: NotificationType;
  title: string;
  message: string;
  durationMs: number;
  closing: boolean;
};

type NotificationContextValue = {
  showSuccess: (message: string, title?: string) => void;
  showError: (message: string, title?: string) => void;
  showWarning: (message: string, title?: string) => void;
  showInfo: (message: string, title?: string) => void;
};

const DEFAULT_DURATION_MS = 3000;
const EXIT_ANIMATION_MS = 240;
const MAX_VISIBLE_TOASTS = 3;

const DEFAULT_TITLES: Record<NotificationType, string> = {
  success: "Operación registrada",
  error: "No se pudo completar",
  warning: "Atención",
  info: "Información",
};

const TOAST_STYLES: Record<
  NotificationType,
  {
    icon: AppIcon;
    leftBar: string;
    iconBg: string;
    iconColor: string;
    progressBar: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    leftBar: "bg-gradient-to-b from-emerald-400 to-teal-500",
    iconBg: "bg-emerald-500/15 dark:bg-emerald-400/15",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    progressBar: "bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400",
  },
  error: {
    icon: AlertCircle,
    leftBar: "bg-gradient-to-b from-rose-500 to-red-500",
    iconBg: "bg-rose-500/15 dark:bg-rose-400/15",
    iconColor: "text-rose-600 dark:text-rose-400",
    progressBar: "bg-gradient-to-r from-rose-500 via-red-400 to-orange-400",
  },
  warning: {
    icon: AlertTriangle,
    leftBar: "bg-gradient-to-b from-amber-400 to-orange-500",
    iconBg: "bg-amber-500/15 dark:bg-amber-400/15",
    iconColor: "text-amber-600 dark:text-amber-400",
    progressBar: "bg-gradient-to-r from-amber-400 via-orange-400 to-yellow-400",
  },
  info: {
    icon: Clock3,
    leftBar: "bg-gradient-to-b from-cyan-400 to-teal-400",
    iconBg: "bg-cyan-500/15 dark:bg-cyan-400/15",
    iconColor: "text-cyan-600 dark:text-cyan-400",
    progressBar: "bg-gradient-to-r from-cyan-400 via-teal-400 to-emerald-400",
  },
};

const NotificationContext = createContext<NotificationContextValue | null>(
  null,
);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const sequence = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) =>
      current.map((item) =>
        item.id === id ? { ...item, closing: true } : item,
      ),
    );
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, EXIT_ANIMATION_MS);
  }, []);

  const pushToast = useCallback(
    (type: NotificationType, message: string, title?: string) => {
      const next: ToastItem = {
        id: ++sequence.current,
        type,
        title: title?.trim() || DEFAULT_TITLES[type],
        message,
        durationMs: DEFAULT_DURATION_MS,
        closing: false,
      };
      setToasts((current) => [next, ...current].slice(0, MAX_VISIBLE_TOASTS));
    },
    [],
  );

  const showSuccess = useCallback(
    (message: string, title?: string) => pushToast("success", message, title),
    [pushToast],
  );
  const showError = useCallback(
    (message: string, title?: string) => pushToast("error", message, title),
    [pushToast],
  );
  const showWarning = useCallback(
    (message: string, title?: string) => pushToast("warning", message, title),
    [pushToast],
  );
  const showInfo = useCallback(
    (message: string, title?: string) => pushToast("info", message, title),
    [pushToast],
  );

  return (
    <NotificationContext.Provider
      value={{ showSuccess, showError, showWarning, showInfo }}
    >
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed left-4 right-4 top-20 z-[100] flex flex-col gap-3 sm:left-auto sm:right-6 sm:w-[370px]"
      >
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </NotificationContext.Provider>
  );
}

function ToastCard({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: number) => void;
}) {
  const [isPaused, setIsPaused] = useState(false);
  const remainingRef = useRef(toast.durationMs);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (toast.closing || isPaused) return;

    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(toast.id);
    }, remainingRef.current);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [isPaused, onDismiss, toast.closing, toast.id]);

  const style = TOAST_STYLES[toast.type];
  const Icon = style.icon;

  return (
    <output
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className={`pointer-events-auto relative block overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_14px_34px_rgba(15,23,42,0.14)] transition-all duration-200 dark:border-slate-700/80 dark:bg-[#1B263B] dark:shadow-[0_18px_42px_rgba(0,0,0,0.52)] ${
        toast.closing
          ? "translate-x-4 opacity-0 scale-[0.98]"
          : "cc-toast-enter"
      }`}
    >
      {/* Acento vertical izquierdo estilo D Bank */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-1.5 ${style.leftBar}`}
      />

      <div className="flex items-start gap-3.5 py-3.5 pl-5 pr-3.5">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${style.iconBg} ${style.iconColor}`}
        >
          <Icon aria-hidden="true" className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm font-bold leading-snug text-slate-900 dark:text-white">
            {toast.title}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-300">
            {toast.message}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Cerrar notificación"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700/70 dark:hover:text-white"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Barra inferior animada (With Progress) */}
      <div
        aria-hidden="true"
        className="h-[3.5px] w-full bg-slate-100 dark:bg-slate-800/80"
      >
        <div
          className={`cc-toast-progress-bar h-full w-full ${style.progressBar}`}
          style={{
            animationDuration: `${toast.durationMs}ms`,
            animationPlayState: isPaused ? "paused" : "running",
          }}
        />
      </div>
    </output>
  );
}

export function useNotification() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error("useNotification must be used within NotificationProvider");
  }
  return context;
}
