"use client";

import Link from "next/link";
import { useMockSession } from "@/components/session/MockSessionContext";
import { IconBadge, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  ArrowUpFromLine,
  CheckCircle2,
  ClipboardCheck,
  TrendingUp,
} from "@/components/system/icons";
import { formatCurrency, formatDateTime } from "@/lib/formatters";
import type { Shift } from "@/types/shift";

export const closingResultLabels = {
  balanced: "Cuadrado",
  shortage: "Faltante",
  surplus: "Sobrante",
};

export function CashClosingResult({
  shift,
  showHistoryLink = true,
}: {
  shift: Shift;
  showHistoryLink?: boolean;
}) {
  const { authenticatedUser } = useMockSession();
  const isOwner = authenticatedUser?.systemRole === "owner";
  const closing = shift.closing;
  if (!closing) return null;
  const commissions = closing.commissions ?? shift.commissions;
  const withdrawProfitHref =
    commissions && commissions.total > 0
      ? `/business-funds?action=owner_drawing_withdrawal&amount=${commissions.total.toFixed(2)}&shift=${encodeURIComponent(shift.folio)}`
      : `/business-funds?action=owner_drawing_withdrawal&shift=${encodeURIComponent(shift.folio)}`;
  const tone = {
    balanced: "text-emerald-700 dark:text-emerald-400",
    shortage: "text-rose-700 dark:text-rose-400",
    surplus: "text-blue-700 dark:text-sky-400",
  }[closing.status];
  const badgeTone = {
    balanced: "mint" as const,
    shortage: "rose" as const,
    surplus: "blue" as const,
  }[closing.status];
  const hasCash2 =
    closing.expectedCash2 !== undefined || closing.countedCash2 !== undefined;
  const expectedCash2 = closing.expectedCash2 ?? 0;
  const countedCash2 = closing.countedCash2 ?? 0;
  const rows = [
    {
      id: "cash",
      name: "Caja 1 (Operativa)",
      expected: closing.expectedCashPhysical,
      counted: closing.countedCashPhysical,
      difference: closing.countedCashPhysical - closing.expectedCashPhysical,
    },
    ...(closing.expectedReservedCash > 0 || closing.countedReservedCash > 0
      ? [
          {
            id: "reserved",
            name: "Apartado (incluido en Caja 1)",
            expected: closing.expectedReservedCash,
            counted: closing.countedReservedCash,
            difference:
              closing.countedReservedCash - closing.expectedReservedCash,
          },
        ]
      : []),
    ...(hasCash2
      ? [
          {
            id: "cash2",
            name: "Caja 2 (Colchón)",
            expected: expectedCash2,
            counted: countedCash2,
            difference: countedCash2 - expectedCash2,
          },
        ]
      : []),
    ...closing.banks.map((bank) => ({
      id: bank.bankId,
      name: bank.bankName,
      expected: bank.expectedBalance,
      counted: bank.countedBalance,
      difference: bank.difference,
    })),
  ];
  return (
    <div className="space-y-5">
      <SurfaceCard>
        <div className="flex items-start gap-3.5">
          <IconBadge
            icon={closing.status === "balanced" ? CheckCircle2 : AlertTriangle}
            tone={badgeTone}
            size="md"
          />
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Turno cerrado · {shift.folio}
            </p>
            <h2 className={`mt-0.5 text-2xl font-extrabold ${tone}`}>
              {closingResultLabels[closing.status]}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Cerrado el {formatDateTime(closing.closedAt)} por{" "}
              <strong className="text-slate-900 dark:text-white">
                {closing.closedByUserName}
              </strong>
              .
            </p>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              Responsable:{" "}
              <strong className="text-slate-900 dark:text-white">
                {shift.responsibleUserName}
              </strong>
            </p>
          </div>
        </div>
      </SurfaceCard>

      {commissions && (
        <SurfaceCard className="border-emerald-200/80 dark:border-emerald-500/30">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <IconBadge icon={TrendingUp} tone="mint" size="md" />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  Comisiones obtenidas en este turno
                </p>
                <p className="mt-1 text-3xl font-extrabold tracking-tight text-emerald-700 tabular-nums dark:text-emerald-400">
                  {formatCurrency(commissions.total)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Monto generado por las operaciones completadas del turno{" "}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {shift.folio}
                  </span>
                  .
                </p>
              </div>
            </div>

            {isOwner && (
              <Link
                href={withdrawProfitHref}
                className="btn-primary inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl px-4 py-2.5 text-sm font-bold"
              >
                <ArrowUpFromLine className="h-4 w-4" />
                <span>Registrar retiro de ganancias</span>
              </Link>
            )}
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 text-xs sm:grid-cols-4 dark:border-slate-700/70">
            <div className="cc-panel-inset rounded-xl px-3 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">En Caja 1</dt>
              <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                {formatCurrency(commissions.cash)}
              </dd>
            </div>
            <div className="cc-panel-inset rounded-xl px-3 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">En Bancos</dt>
              <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                {formatCurrency(commissions.bank)}
              </dd>
            </div>
            <div className="cc-panel-inset rounded-xl px-3 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">
                Por depósitos
              </dt>
              <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                {formatCurrency(commissions.deposits)}
              </dd>
            </div>
            <div className="cc-panel-inset rounded-xl px-3 py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">
                Por retiros
              </dt>
              <dd className="mt-1 text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                {formatCurrency(commissions.withdrawals)}
              </dd>
            </div>
          </dl>
        </SurfaceCard>
      )}

      <SurfaceCard
        title="Resultado del conteo"
        icon={ClipboardCheck}
        iconTone="blue"
      >
        <div className="space-y-3">
          {rows.map((row) => (
            <div key={row.id} className="cc-panel-inset rounded-xl p-3.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {row.name}
              </p>
              <dl className="mt-2 grid grid-cols-3 gap-2 text-xs tabular-nums sm:text-sm">
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">
                    Esperado
                  </dt>
                  <dd className="font-semibold text-slate-800 dark:text-slate-200">
                    {formatCurrency(row.expected)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">
                    Contado
                  </dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">
                    {formatCurrency(row.counted)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 dark:text-slate-400">
                    Diferencia
                  </dt>
                  <dd
                    className={`font-bold ${
                      row.difference === 0
                        ? "text-emerald-700 dark:text-emerald-400"
                        : row.difference < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-blue-700 dark:text-sky-400"
                    }`}
                  >
                    {formatCurrency(row.difference)}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>

        <p className="mt-4 flex justify-between gap-3 border-t border-slate-100 pt-4 text-sm font-bold text-slate-900 dark:border-slate-700/70 dark:text-white">
          Diferencia total{" "}
          <span className="tabular-nums">
            {formatCurrency(closing.totalDifference)}
          </span>
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Incluye Caja 1, Caja 2 y bancos. El apartado forma parte de Caja 1.
        </p>
        {closing.status !== "balanced" && closing.totalDifference === 0 && (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Hay diferencias entre recursos aunque la diferencia total sea cero.
          </p>
        )}
        {closing.observations && (
          <div className="cc-panel-inset mt-4 rounded-xl p-3.5 text-sm text-slate-700 dark:text-slate-300">
            <p className="font-bold text-slate-900 dark:text-white">
              Observaciones
            </p>
            <p className="mt-1 whitespace-pre-wrap">{closing.observations}</p>
          </div>
        )}
      </SurfaceCard>

      {showHistoryLink && (
        <Link href="/shifts" className="btn-secondary">
          Ver historial de turnos
        </Link>
      )}
    </div>
  );
}
