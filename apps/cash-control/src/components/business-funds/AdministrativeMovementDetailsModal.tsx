"use client";

import {
  ModalInfoItem,
  ModalSection,
  ModalShell,
} from "@/components/shared/ModalShell";
import {
  centsToPesos,
  getV2CategoryAccountingHint,
  getV2CategoryLabel,
} from "@/lib/administrativeMovements";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type { AdministrativeMovement } from "@/types/administrativeMovement";

type AdministrativeMovementDetailsModalProps = {
  movement: AdministrativeMovement | null;
  onClose: () => void;
};

export function AdministrativeMovementDetailsModal({
  movement,
  onClose,
}: AdministrativeMovementDetailsModalProps) {
  if (!movement) return null;

  const categoryLabel = getV2CategoryLabel(
    movement.v2Category,
    movement.movementType,
  );
  const isTransfer = movement.v2Category === "transfer_internal";

  return (
    <ModalShell
      title="Detalle del movimiento"
      description={`${categoryLabel} · ${movement.resourceName}`}
      onClose={onClose}
      maxWidth="lg"
      zIndex="high"
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <ModalSection>
          <div className="grid gap-3 md:grid-cols-2">
            <ModalInfoItem
              label="Folio"
              value={movement.folio ?? movement.id}
            />
            <ModalInfoItem label="Categoría contable" value={categoryLabel} />
            <ModalInfoItem
              label="Monto"
              value={formatCents(movement.amountCents)}
            />
            <ModalInfoItem
              label="Realizado por"
              value={movement.createdByUserName}
            />
            <ModalInfoItem
              label="Fecha y hora"
              value={formatDateTime(movement.createdAt)}
            />
            <ModalInfoItem
              label="Turno"
              value={movement.shiftId ?? "Saldo inicial / Sin turno"}
            />

            {isTransfer ? (
              <>
                <ModalInfoItem
                  label="Recurso origen (salida)"
                  value={movement.originResourceName ?? "Origen"}
                />
                <ModalInfoItem
                  label="Recurso destino (entrada)"
                  value={movement.destinationResourceName ?? "Destino"}
                />
                {movement.originBalanceBeforeCents !== null &&
                  movement.originBalanceBeforeCents !== undefined &&
                  movement.originBalanceAfterCents !== null &&
                  movement.originBalanceAfterCents !== undefined && (
                    <ModalInfoItem
                      label={`Saldo en ${movement.originResourceName ?? "origen"}`}
                      value={`${formatCents(movement.originBalanceBeforeCents)} → ${formatCents(movement.originBalanceAfterCents)}`}
                    />
                  )}
                {movement.destinationBalanceBeforeCents !== null &&
                  movement.destinationBalanceBeforeCents !== undefined &&
                  movement.destinationBalanceAfterCents !== null &&
                  movement.destinationBalanceAfterCents !== undefined && (
                    <ModalInfoItem
                      label={`Saldo en ${movement.destinationResourceName ?? "destino"}`}
                      value={`${formatCents(movement.destinationBalanceBeforeCents)} → ${formatCents(movement.destinationBalanceAfterCents)}`}
                    />
                  )}
              </>
            ) : (
              <>
                <ModalInfoItem label="Recurso" value={movement.resourceName} />
                <ModalInfoItem
                  label="Saldo anterior → Saldo posterior"
                  value={`${formatCents(movement.balanceBeforeCents)} → ${formatCents(movement.balanceAfterCents)}`}
                />
              </>
            )}

            <div className="md:col-span-2">
              <ModalInfoItem
                label="Motivo / Notas"
                value={movement.explanation ?? "Sin motivo registrado"}
              />
            </div>

            {movement.v2Category && (
              <div className="cc-panel-inset md:col-span-2 rounded-xl px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                <strong className="font-semibold text-slate-800 dark:text-white">
                  Impacto contable V2:{" "}
                </strong>
                {getV2CategoryAccountingHint(movement.v2Category)}
              </div>
            )}
          </div>
        </ModalSection>
      </div>
    </ModalShell>
  );
}

function formatCents(value: number): string {
  return formatCurrency(centsToPesos(value));
}
