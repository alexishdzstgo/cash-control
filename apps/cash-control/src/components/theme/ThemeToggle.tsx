"use client";

import { Moon, Sun } from "@/components/system/icons";
import { useTheme } from "./ThemeProvider";

interface ThemeToggleProps {
  variant?: "header" | "dark-nav";
}

export function ThemeToggle({ variant = "header" }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const label = isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro";

  const buttonClasses =
    variant === "dark-nav"
      ? "inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 transition hover:border-slate-600 hover:bg-slate-700 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
      : "cc-chrome-control inline-flex h-10 w-10 items-center justify-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={label}
      aria-label={label}
      className={buttonClasses}
    >
      {isDark ? (
        <Sun className="h-[18px] w-[18px] text-amber-300 transition-transform duration-200" />
      ) : (
        <Moon className="h-[18px] w-[18px] transition-transform duration-200" />
      )}
    </button>
  );
}
