import { NextResponse } from "next/server";
import { getAuthenticatedOwner } from "@/lib/api-v2/server/auth";
import { getV2LocalPool } from "@/lib/api-v2/server/db";
import type { V2ApiResponse } from "@/lib/api-v2/types";
import type {
  Operation,
  OperationClarification,
  OperationCorrection,
  OperationCorrectionSnapshot,
  OperationStatus,
  OperationType,
} from "@/types/operation";
import type { WithdrawalCommissionMode } from "@/types/withdrawal";

export const dynamic = "force-dynamic";

type RawOperationRow = {
  id: string;
  shift_id: string;
  folio: string;
  type: "deposit" | "withdrawal";
  status: "completed" | "pending_cash_delivery" | "corrected" | "cancelled";
  amount_cents: string | number;
  commission_cents: string | number;
  total_cents: string | number;
  sender_name: string;
  receiver_name: string;
  customer_account_ref: string | null;
  whatsapp_last4: string | null;
  bank_folio: string | null;
  source_resource_id: string;
  source_resource_name: string | null;
  source_resource_type: string | null;
  destination_resource_id: string;
  destination_resource_name: string | null;
  destination_resource_type: string | null;
  commission_snapshot: Record<string, unknown> | null;
  operator_member_id: string;
  operator_name: string | null;
  notes: string | null;
  created_at: string | Date;
};

type RawCorrectionRow = {
  id: string;
  original_operation_id: string;
  reversal_operation_id: string;
  replacement_operation_id: string;
  reason: string;
  authorized_by_member_id: string;
  authorizer_name: string | null;
  created_at: string | Date;
};

type RawClarificationRow = {
  id: string;
  operation_id: string;
  shift_id: string | null;
  reason: string;
  note: string;
  reference: string | null;
  operator_name: string | null;
  created_at: string | Date;
};

function centsToPesos(value: string | number | null | undefined): number {
  return Number(value ?? 0) / 100;
}

function parseCommissionMode(
  snapshot: Record<string, unknown> | null,
): WithdrawalCommissionMode | undefined {
  const raw = snapshot?.commission_mode;
  if (raw === "deposited" || raw === "cash" || raw === "deducted") {
    return raw;
  }
  return undefined;
}

function mapRawToOperation(row: RawOperationRow): Operation {
  const isDeposit = row.type === "deposit";
  const uiType: OperationType = isDeposit ? "deposito" : "retiro";
  const amount = centsToPesos(row.amount_cents);
  const commission = centsToPesos(row.commission_cents);
  const snapshot = row.commission_snapshot ?? {};
  const commissionMode = isDeposit ? undefined : parseCommissionMode(snapshot);

  let uiStatus: OperationStatus;
  if (row.status === "cancelled") {
    uiStatus = "cancelado";
  } else if (row.status === "pending_cash_delivery") {
    uiStatus = "pendiente";
  } else {
    uiStatus = isDeposit ? "completado" : "entregado";
  }

  const bankResourceId = isDeposit
    ? row.destination_resource_id
    : row.source_resource_id;
  const bankName = isDeposit
    ? (row.destination_resource_name ?? "Banco")
    : (row.source_resource_name ?? "Banco");
  const cashName = isDeposit
    ? (row.source_resource_name ?? "Caja 1")
    : (row.destination_resource_name ?? "Caja 1");

  const total =
    !isDeposit && commissionMode && commissionMode !== "deposited"
      ? amount
      : amount + commission;

  const customerCashReceived = isDeposit
    ? total
    : uiStatus === "pendiente"
      ? amount
      : commissionMode === "deducted"
        ? Math.max(0, amount - commission)
        : amount;

  const bankMovementAmount = isDeposit
    ? amount
    : uiStatus === "pendiente"
      ? amount
      : commissionMode === "deposited"
        ? amount + commission
        : amount;

  const deliveredAt =
    typeof snapshot.delivered_at === "string"
      ? snapshot.delivered_at
      : undefined;
  const deliveredBy =
    typeof snapshot.delivered_by_name === "string"
      ? snapshot.delivered_by_name
      : undefined;
  const deliveredByUserId =
    typeof snapshot.delivered_by_member_id === "string"
      ? snapshot.delivered_by_member_id
      : undefined;
  const deliveredShiftId =
    typeof snapshot.delivered_shift_id === "string"
      ? snapshot.delivered_shift_id
      : undefined;

  const pendingReason =
    typeof snapshot.pending_reason === "string"
      ? snapshot.pending_reason
      : undefined;
  const pendingReasonDetails =
    typeof snapshot.pending_reason_details === "string"
      ? snapshot.pending_reason_details
      : undefined;

  return {
    id: row.id,
    shiftId: row.shift_id,
    type: uiType,
    status: uiStatus,
    folio: row.folio,
    bankFolio: row.bank_folio?.trim() || row.folio,
    bankReference: row.bank_folio?.trim() || undefined,
    amount,
    commission,
    total,
    commissionLocation:
      uiStatus === "pendiente"
        ? "pending"
        : isDeposit
          ? "cash"
          : commissionMode === "deposited"
            ? "bank"
            : "cash",
    commissionStatus: uiStatus === "pendiente" ? "pending" : "realized",
    senderName: row.sender_name,
    receiverName: row.receiver_name,
    bankFrom: isDeposit ? cashName : bankName,
    bankTo: isDeposit ? bankName : cashName,
    bankResourceId,
    destinationReference: row.customer_account_ref ?? undefined,
    destinationAccountLast4: isDeposit
      ? (row.customer_account_ref ?? undefined)
      : undefined,
    whatsappLast4: row.whatsapp_last4 ?? undefined,
    deliveryMethod: isDeposit ? "bank-transfer" : undefined,
    withdrawalCommissionMode: commissionMode,
    customerCashReceived,
    bankMovementAmount,
    pendingReason,
    pendingReasonDetails,
    observations: row.notes ?? undefined,
    createdAt: new Date(row.created_at).toISOString(),
    createdBy: row.operator_name ?? "Operador",
    createdByUserId: row.operator_member_id,
    pendingDelivery:
      deliveredAt && deliveredBy
        ? {
            deliveredAt,
            deliveredBy,
            deliveredByUserId,
            shiftId: deliveredShiftId ?? row.shift_id,
          }
        : undefined,
    isEdited: false,
    clarifications: [],
    corrections: [],
  };
}

function buildSnapshot(op: Operation): OperationCorrectionSnapshot {
  return {
    amount: op.amount,
    commission: op.commission,
    total: op.total,
    bankFolio: op.bankFolio,
    bankResourceId: op.bankResourceId,
    bankFrom: op.bankFrom,
    bankTo: op.bankTo,
    destinationAccountLast4: op.destinationAccountLast4,
    destinationReference: op.destinationReference,
    receiverName: op.receiverName,
    withdrawalCommissionMode: op.withdrawalCommissionMode,
    customerCashReceived: op.customerCashReceived,
    bankMovementAmount: op.bankMovementAmount,
    appliedCommissionSnapshot: op.appliedCommissionSnapshot,
  };
}

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<Operation[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Inicia sesión para consultar las operaciones.",
        },
        { status: 401 },
      );
    }

    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "400");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(Math.trunc(limitParam), 1), 1000)
      : 400;

    const pool = getV2LocalPool();

    const [opsRes, corrRes, clarRes] = await Promise.all([
      pool.query<RawOperationRow>(
        `
          SELECT
            op.id,
            op.shift_id,
            op.folio,
            op.type,
            op.status,
            op.amount_cents,
            op.commission_cents,
            op.total_cents,
            op.sender_name,
            op.receiver_name,
            op.customer_account_ref,
            op.whatsapp_last4,
            op.bank_folio,
            op.source_resource_id,
            src.name AS source_resource_name,
            src.type AS source_resource_type,
            op.destination_resource_id,
            dst.name AS destination_resource_name,
            dst.type AS destination_resource_type,
            op.commission_snapshot,
            op.operator_member_id,
            bm.full_name AS operator_name,
            op.notes,
            op.created_at
          FROM public.operations op
          LEFT JOIN public.treasury_resources src
            ON src.id = op.source_resource_id AND src.business_id = op.business_id
          LEFT JOIN public.treasury_resources dst
            ON dst.id = op.destination_resource_id AND dst.business_id = op.business_id
          LEFT JOIN public.business_members bm
            ON bm.id = op.operator_member_id AND bm.business_id = op.business_id
          WHERE op.business_id = $1
          ORDER BY op.created_at DESC
          LIMIT $2;
        `,
        [ownerSession.businessId, limit],
      ),
      pool.query<RawCorrectionRow>(
        `
          SELECT
            oc.id,
            oc.original_operation_id,
            oc.reversal_operation_id,
            oc.replacement_operation_id,
            oc.reason,
            oc.authorized_by_member_id,
            bm.full_name AS authorizer_name,
            oc.created_at
          FROM public.operation_corrections oc
          LEFT JOIN public.business_members bm
            ON bm.id = oc.authorized_by_member_id AND bm.business_id = oc.business_id
          WHERE oc.business_id = $1
          ORDER BY oc.created_at DESC;
        `,
        [ownerSession.businessId],
      ),
      pool.query<RawClarificationRow>(
        `
          SELECT
            cl.id,
            cl.operation_id,
            cl.shift_id,
            cl.reason,
            cl.note,
            cl.reference,
            bm.full_name AS operator_name,
            cl.created_at
          FROM public.operation_clarifications cl
          LEFT JOIN public.business_members bm
            ON bm.id = cl.operator_member_id AND bm.business_id = cl.business_id
          WHERE cl.business_id = $1
          ORDER BY cl.created_at DESC;
        `,
        [ownerSession.businessId],
      ),
    ]);

    const mappedById = new Map<string, Operation>();
    for (const row of opsRes.rows) {
      mappedById.set(row.id, mapRawToOperation(row));
    }

    // Indexar aclaraciones por operation_id
    const clarificationsByOpId = new Map<string, OperationClarification[]>();
    for (const cl of clarRes.rows) {
      const list = clarificationsByOpId.get(cl.operation_id) ?? [];
      list.push({
        id: cl.id,
        shiftId: cl.shift_id ?? undefined,
        reason: cl.reason,
        note: cl.note,
        reference: cl.reference ?? undefined,
        createdAt: new Date(cl.created_at).toISOString(),
        createdBy: cl.operator_name ?? "Operador",
      });
      clarificationsByOpId.set(cl.operation_id, list);
    }

    // Identificar reversiones espejo y originales reemplazados para encadenar historial de correcciones
    const hiddenIds = new Set<string>();
    const correctionByReplacementId = new Map<string, RawCorrectionRow>();
    const replacementByOriginalId = new Map<string, string>();

    for (const corr of corrRes.rows) {
      hiddenIds.add(corr.reversal_operation_id);
      hiddenIds.add(corr.original_operation_id);
      correctionByReplacementId.set(corr.replacement_operation_id, corr);
      replacementByOriginalId.set(
        corr.original_operation_id,
        corr.replacement_operation_id,
      );
    }

    // Construir lista final de operaciones vigentes (sin duplicar originales ni espejos REV-*)
    const result: Operation[] = [];
    for (const row of opsRes.rows) {
      if (row.folio.startsWith("REV-")) continue;
      if (hiddenIds.has(row.id)) continue;

      const op = mappedById.get(row.id);
      if (!op) continue;

      // Recorrer cadena de correcciones hacia atrás (por si una operación fue corregida más de una vez)
      const chainCorrections: OperationCorrection[] = [];
      const chainClarifications: OperationClarification[] = [
        ...(clarificationsByOpId.get(op.id) ?? []),
      ];

      let cursorId = op.id;
      const visited = new Set<string>([cursorId]);
      while (correctionByReplacementId.has(cursorId)) {
        const corr = correctionByReplacementId.get(cursorId);
        if (!corr || visited.has(corr.original_operation_id)) break;
        visited.add(corr.original_operation_id);

        const originalOp = mappedById.get(corr.original_operation_id);
        const replacementOp = mappedById.get(corr.replacement_operation_id);
        if (originalOp && replacementOp) {
          chainCorrections.push({
            id: corr.id,
            shiftId: replacementOp.shiftId,
            reason: corr.reason,
            createdAt: new Date(corr.created_at).toISOString(),
            createdBy: corr.authorizer_name ?? replacementOp.createdBy,
            before: buildSnapshot(originalOp),
            after: buildSnapshot(replacementOp),
          });
          chainClarifications.push(
            ...(clarificationsByOpId.get(originalOp.id) ?? []),
          );
        }
        cursorId = corr.original_operation_id;
      }

      if (chainCorrections.length > 0) {
        op.isEdited = true;
        op.editedAt = chainCorrections[0].createdAt;
        op.editedBy = chainCorrections[0].createdBy;
        op.corrections = chainCorrections;
      }

      if (chainClarifications.length > 0) {
        op.clarifications = chainClarifications.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      }

      result.push(op);
    }

    return NextResponse.json({ ok: true, data: result }, { status: 200 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error interno consultando el historial de operaciones.";
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_SERVER_ERROR",
        message,
      },
      { status: 500 },
    );
  }
}
