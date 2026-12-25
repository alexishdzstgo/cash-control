import { NextResponse } from "next/server";
import {
  getAuthenticatedOwner,
  requireOwnerOperator,
} from "@/lib/api-v2/server/auth";
import { executeV2Rpc, getV2LocalPool } from "@/lib/api-v2/server/db";
import type {
  CreateBankAccountParams,
  TreasuryResourceItem,
  V2ApiResponse,
} from "@/lib/api-v2/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
): Promise<NextResponse<V2ApiResponse<TreasuryResourceItem[]>>> {
  try {
    const ownerSession = await getAuthenticatedOwner(request);
    if (!ownerSession) {
      return NextResponse.json(
        {
          ok: false,
          code: "UNAUTHORIZED",
          message:
            "No autenticado. Se requiere una sesión válida del dueño en el servidor.",
        },
        { status: 401 },
      );
    }

    const url = new URL(request.url);
    const includeInactive = url.searchParams.get("includeInactive") === "true";

    const pool = getV2LocalPool();
    const query = includeInactive
      ? `
        SELECT
          tr.id,
          tr.business_id,
          tr.code,
          tr.name,
          tr.type,
          tr.currency,
          tr.current_balance_cents,
          tr.last_entry_sequence,
          tr.is_under_cut_audit,
          tr.is_active,
          (SELECT COUNT(*)::int FROM public.bank_audits ba WHERE ba.resource_id = tr.id) AS bank_audits_count,
          (
            EXISTS (SELECT 1 FROM public.financial_ledger_entries fle WHERE fle.resource_id = tr.id) OR
            EXISTS (SELECT 1 FROM public.operations op WHERE op.source_resource_id = tr.id OR op.destination_resource_id = tr.id) OR
            EXISTS (SELECT 1 FROM public.administrative_movements am WHERE am.origin_resource_id = tr.id OR am.destination_resource_id = tr.id) OR
            EXISTS (SELECT 1 FROM public.incidences inc WHERE inc.origin_resource_id = tr.id)
          ) AS has_movement_history
        FROM public.treasury_resources tr
        WHERE tr.business_id = $1
        ORDER BY tr.type ASC, tr.is_active DESC, tr.name ASC;
      `
      : `
        SELECT
          id,
          business_id,
          code,
          name,
          type,
          currency,
          current_balance_cents,
          is_under_cut_audit,
          is_active
        FROM public.treasury_resources
        WHERE business_id = $1 AND is_active = true
        ORDER BY type ASC, name ASC;
      `;

    const res = await pool.query(query, [ownerSession.businessId]);

    const resources: TreasuryResourceItem[] = res.rows.map((row) => {
      const balanceCents = Number(row.current_balance_cents);
      const base: TreasuryResourceItem = {
        id: row.id,
        businessId: row.business_id,
        code: row.code,
        name: row.name,
        type: row.type,
        currency: row.currency,
        currentBalanceCents: balanceCents,
        currentBalancePesos: balanceCents / 100,
        isUnderCutAudit: Boolean(row.is_under_cut_audit),
        isActive: Boolean(row.is_active),
      };

      if (includeInactive && row.type === "bank_account") {
        const auditsCount = Number(row.bank_audits_count ?? 0);
        const lastSeq = Number(row.last_entry_sequence ?? 0);
        const hasHistory = Boolean(row.has_movement_history) || lastSeq > 0;

        if (balanceCents !== 0) {
          base.canDelete = false;
          base.deleteBlockedReason =
            "Tiene saldo distinto de $0.00; solo puede editarse o desactivarse.";
        } else if (auditsCount > 0) {
          base.canDelete = false;
          base.deleteBlockedReason = `Participó en ${auditsCount} ${auditsCount === 1 ? "corte de caja" : "cortes de caja"}; solo puede desactivarse.`;
        } else if (hasHistory) {
          base.canDelete = false;
          base.deleteBlockedReason =
            "Ya tiene movimientos registrados; solo puede editarse o desactivarse.";
        } else {
          base.canDelete = true;
          base.deleteBlockedReason = null;
        }
      }

      return base;
    });

    return NextResponse.json(
      {
        ok: true as const,
        data: resources,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error consultando recursos de tesorería.";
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

export async function POST(
  request: Request,
): Promise<NextResponse<V2ApiResponse<TreasuryResourceItem>>> {
  try {
    const authCheck = await requireOwnerOperator(request);
    if (!authCheck.ok) {
      return authCheck.response as NextResponse<
        V2ApiResponse<TreasuryResourceItem>
      >;
    }
    const ownerSession = authCheck.ownerSession;

    const body = (await request.json()) as Partial<CreateBankAccountParams>;
    const accountName =
      typeof body.accountName === "string" ? body.accountName.trim() : "";
    const accountLastDigits =
      typeof body.accountLastDigits === "string"
        ? body.accountLastDigits.trim()
        : "";
    const initialBalanceCents =
      typeof body.initialBalanceCents === "number" &&
      Number.isInteger(body.initialBalanceCents)
        ? body.initialBalanceCents
        : 0;

    if (!accountName) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "El nombre de la cuenta bancaria es obligatorio.",
        },
        { status: 400 },
      );
    }

    if (!/^\d{4}$/.test(accountLastDigits)) {
      return NextResponse.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Los últimos 4 dígitos deben ser exactamente 4 números.",
        },
        { status: 400 },
      );
    }

    if (initialBalanceCents < 0) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_AMOUNT",
          message: "El saldo inicial no puede ser negativo.",
        },
        { status: 400 },
      );
    }

    const result = await executeV2Rpc<TreasuryResourceItem>(
      "rpc_create_bank_account",
      [
        ownerSession.businessId,
        accountName,
        accountLastDigits,
        initialBalanceCents,
        ownerSession.ownerUserId,
      ],
      { authenticatedUserId: ownerSession.ownerUserId },
    );

    if (!result.ok) {
      const statusCode =
        result.code === "FORBIDDEN_BUSINESS_ACCESS" ? 403 : 400;
      return NextResponse.json(result, { status: statusCode });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Error creando cuenta bancaria en tesorería V2.";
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
