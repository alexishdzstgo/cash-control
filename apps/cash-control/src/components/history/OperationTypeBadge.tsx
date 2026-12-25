import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
} from "@/components/system/icons";
import { Badge } from "@/components/ui/badge";
import type { HistoryOperationType } from "@/types/operation";

type OperationTypeBadgeProps = {
  type: HistoryOperationType;
};

const typeConfig = {
  deposito: {
    label: "Depósito",
    icon: ArrowDownToLine,
    variant: "info" as const,
  },
  retiro: {
    label: "Retiro",
    icon: ArrowUpFromLine,
    variant: "neutral" as const,
  },
  otro_cobro_tienda: {
    label: "Otro · Cobro tienda",
    icon: ArrowLeftRight,
    variant: "success" as const,
  },
  otro_pago_tienda: {
    label: "Otro · Pago tienda",
    icon: ArrowLeftRight,
    variant: "info" as const,
  },
  otro_ingreso: {
    label: "Otro · Ingreso",
    icon: ArrowDownToLine,
    variant: "success" as const,
  },
  otro_egreso: {
    label: "Otro · Egreso",
    icon: ArrowUpFromLine,
    variant: "error" as const,
  },
  fondo_ingreso: {
    label: "Fondo · Ingreso",
    icon: ArrowDownToLine,
    variant: "success" as const,
  },
  fondo_egreso: {
    label: "Fondo · Egreso",
    icon: ArrowUpFromLine,
    variant: "error" as const,
  },
  fondo_transferencia: {
    label: "Transferencia",
    icon: ArrowLeftRight,
    variant: "info" as const,
  },
} satisfies Record<
  HistoryOperationType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    variant: "info" | "neutral" | "success" | "error";
  }
>;

export function OperationTypeBadge({ type }: OperationTypeBadgeProps) {
  const config = typeConfig[type];
  const Icon = config.icon;

  return (
    <Badge variant={config.variant}>
      <Icon className="h-3.5 w-3.5" />
      {config.label}
    </Badge>
  );
}
