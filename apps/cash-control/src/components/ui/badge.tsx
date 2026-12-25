import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
  {
    variants: {
      variant: {
        success: "cc-status-ok cc-status-ok-text",
        info: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
        alert: "cc-status-warn cc-status-warn-text",
        error: "cc-status-crit cc-status-crit-text",
        neutral:
          "bg-slate-100 text-slate-700 dark:bg-slate-700/80 dark:text-slate-200",
        brand:
          "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { badgeVariants };
