import type { ComponentType, ReactNode } from "react";

export type SystemIcon = ComponentType<{
  className?: string;
  "aria-hidden"?: boolean | "true" | "false";
}>;

export type SystemTone =
  | "mint"
  | "blue"
  | "violet"
  | "amber"
  | "rose"
  | "neutral";

const TONE_CLASS: Record<SystemTone, string> = {
  mint: "cc-icon-badge-mint",
  blue: "cc-icon-badge-blue",
  violet: "cc-icon-badge-violet",
  amber: "cc-icon-badge-amber",
  rose: "cc-icon-badge-rose",
  neutral: "cc-icon-badge-neutral",
};

const SIZE_CLASS: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-7 w-7 rounded-lg",
  sm: "h-8 w-8 rounded-xl",
  md: "h-10 w-10 rounded-xl",
  lg: "h-11 w-11 rounded-xl",
};

const ICON_SIZE_CLASS: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-3.5 w-3.5",
  sm: "h-4 w-4",
  md: "h-[18px] w-[18px]",
  lg: "h-5 w-5",
};

export interface IconBadgeProps {
  icon?: SystemIcon;
  children?: ReactNode;
  tone?: SystemTone;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

export function IconBadge({
  icon: Icon,
  children,
  tone = "blue",
  size = "md",
  className = "",
}: IconBadgeProps) {
  return (
    <span
      className={`cc-icon-badge ${SIZE_CLASS[size]} ${TONE_CLASS[tone]} ${className}`}
      aria-hidden="true"
    >
      {Icon ? <Icon className={ICON_SIZE_CLASS[size]} /> : children}
    </span>
  );
}
