"use client";

import { useEffect, useState } from "react";
import { ModalShell } from "@/components/shared/ModalShell";
import { Eye } from "@/components/system/icons";
import { formatCurrency } from "@/lib/formatters";
import type {
  FinancialTimeline,
  FinancialTimelineEvent,
  FinancialTimelineImpact,
} from "@/types/cash-closing";

export function TurnStoryHero({ expectedCash }: { expectedCash: number }) {
  return (
    <section className="cc-surface-card p-6">
      <p className="text-sm font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-400">
        Según los movimientos registrados
      </p>
      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-3xl font-bold text-slate-950 tabular-nums md:text-4xl dark:text-white">
            {formatCurrency(expectedCash)}
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Este es el efectivo que debería existir físicamente: lo que había al
            comenzar, más lo que entró y menos lo que salió.
          </p>
        </div>
        <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
          Reconstrucción histórica del turno para auditoría financiera.
        </div>
      </div>
    </section>
  );
}

export function FinancialTimelineCard({
  timeline,
}: {
  timeline: FinancialTimeline;
}) {
  const [selectedEvent, setSelectedEvent] =
    useState<FinancialTimelineEvent | null>(null);
  const visibleEvents = timeline.events.slice(0, 8);
  const hiddenCount = Math.max(
    0,
    timeline.events.length - visibleEvents.length,
  );

  return (
    <>
      <section className="cc-surface-card w-full p-5">
        <h3 className="text-lg font-bold text-slate-950 dark:text-white">
          Cómo llegamos a esta cantidad
        </h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Reconstruimos el dinero paso a paso usando todos los movimientos
          registrados.
        </p>

        {timeline.reconstructionIssues.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            {timeline.reconstructionIssues.map((issue) => (
              <p key={issue}>{issue}</p>
            ))}
          </div>
        )}

        <div className="mt-5 space-y-6">
          <TimelineStart timeline={timeline} />
          <section>
            <h4 className="text-sm font-bold uppercase tracking-wide text-slate-400">
              Lo que ocurrió
            </h4>
            <div className="relative mt-4 space-y-0 pl-6 before:absolute before:top-2 before:bottom-2 before:left-2 before:w-px before:bg-slate-200 dark:before:bg-slate-700">
              {visibleEvents.map((event) => (
                <TimelineEventCard
                  key={event.id}
                  event={event}
                  onView={() => setSelectedEvent(event)}
                />
              ))}
            </div>
            {hiddenCount > 0 && (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-semibold text-blue-700 dark:text-sky-400">
                  Ver {hiddenCount} movimientos más
                </summary>
                <div className="relative mt-4 space-y-0 pl-6 before:absolute before:top-2 before:bottom-2 before:left-2 before:w-px before:bg-slate-200 dark:before:bg-slate-700">
                  {timeline.events.slice(visibleEvents.length).map((event) => (
                    <TimelineEventCard
                      key={event.id}
                      event={event}
                      onView={() => setSelectedEvent(event)}
                    />
                  ))}
                </div>
              </details>
            )}
          </section>
          <TimelineFinal timeline={timeline} />
        </div>
      </section>

      <TimelineEventDetailsModal
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
      />
    </>
  );
}

export function TimelineStart({ timeline }: { timeline: FinancialTimeline }) {
  return (
    <section className="cc-panel-inset rounded-xl p-4">
      <h4 className="text-sm font-bold uppercase tracking-wide text-slate-400">
        Al comenzar
      </h4>
      <div className="mt-4 grid gap-5 lg:grid-cols-[0.9fr_1.4fr]">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Efectivo
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
            {formatCurrency(timeline.initialCash)}
          </p>
          <div className="mt-3 space-y-2 text-sm">
            <SplitRow label="Caja 1" value={timeline.initialAvailableCash} />
            <SplitRow
              label="Caja de retiros apartados"
              value={timeline.initialReservedCash}
            />
            <SplitRow
              label="Total en efectivo"
              value={timeline.initialCash}
              strong
            />
          </div>
        </div>
        <div className="border-t border-slate-200 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5 dark:border-slate-700/80">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Bancos
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {timeline.initialBanks.map((bank) => (
              <SplitRow
                key={bank.bankId}
                label={bank.bankName}
                value={bank.initialBalance}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function TimelineEventCard({
  event,
  onView,
}: {
  event: FinancialTimelineEvent;
  onView: () => void;
}) {
  const amount = getTimelineEventMainAmount(event);
  const badge = getTimelineEventBadge(event);
  const reference = getTimelineEventReference(event);

  return (
    <article className="relative pb-6 last:pb-0">
      <span className="absolute -left-[1.15rem] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-300 ring-1 ring-emerald-200 dark:border-slate-900 dark:bg-emerald-400 dark:ring-emerald-500/30" />
      <div className="rounded-xl border-b border-slate-100 bg-white/70 px-3 py-3 transition hover:bg-slate-50/80 sm:px-4 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:bg-slate-800/75">
        <div className="grid gap-2 sm:grid-cols-[4.5rem_8rem_minmax(0,1fr)_8rem_5.25rem] sm:items-center">
          <div className="flex items-center justify-between gap-3 sm:block">
            <span className="text-sm font-bold text-slate-500 tabular-nums dark:text-slate-400">
              {formatTimelineTime(event.occurredAt)}
            </span>
            <span className="sm:hidden">
              <TimelineBadge label={badge} />
            </span>
          </div>
          <div className="hidden sm:block">
            <TimelineBadge label={badge} />
          </div>
          <p className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-white">
            {reference}
          </p>
          <p className="row-start-3 text-sm font-bold text-slate-950 tabular-nums sm:row-auto sm:text-right dark:text-white">
            {amount}
          </p>
          <button
            type="button"
            title="Ver detalle del movimiento"
            aria-label={`Ver detalle del movimiento ${reference}`}
            onClick={onView}
            className="row-start-3 inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-1.5 justify-self-end rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2 sm:row-auto sm:h-9 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <Eye aria-hidden="true" className="h-4 w-4" />
            <span>VER</span>
          </button>
        </div>
      </div>
    </article>
  );
}

export function TimelineBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex w-fit rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-500 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
      {label}
    </span>
  );
}

export function TimelineEventDetailsModal({
  event,
  onClose,
}: {
  event: FinancialTimelineEvent | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!event) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(keyboardEvent: KeyboardEvent) {
      if (keyboardEvent.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [event, onClose]);

  if (!event) {
    return null;
  }

  const reference = getTimelineEventReference(event);
  const bank = getTimelineEventDetail(event, "Banco");
  const commission = getTimelineEventDetail(event, "Comisi");
  const reason = getTimelineEventDetail(event, "Motivo");
  const commissionLocation = getCommissionLocation(event.commissionInfo);

  return (
    <ModalShell
      title="Detalle del movimiento"
      description={getTimelineEventBadge(event)}
      onClose={onClose}
      closeOnOverlayClick
      maxWidth="xl"
      labelledById="timeline-event-detail-title"
      footer={
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cerrar
          </button>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TimelineDetailItem label="Tipo" value={getTimelineEventBadge(event)} />
        <TimelineDetailItem
          label="Fecha"
          value={formatTimelineCalendarDate(event.occurredAt)}
        />
        <TimelineDetailItem
          label="Hora"
          value={formatTimelineTime(event.occurredAt)}
        />
        <TimelineDetailItem
          label="Monto"
          value={getTimelineEventMainAmount(event)}
        />
        <TimelineDetailItem label="Persona/referencia" value={reference} />
        {bank && <TimelineDetailItem label="Banco" value={bank} />}
        {commission && (
          <TimelineDetailItem label="Comisión" value={commission} />
        )}
        {commissionLocation && (
          <TimelineDetailItem label="Quedó en" value={commissionLocation} />
        )}
        {reason && <TimelineDetailItem label="Motivo" value={reason} />}
        <TimelineDetailItem label="Registrado por" value={event.actor} />
      </div>

      {event.description && (
        <p className="cc-panel-inset mt-4 rounded-xl px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
          {event.description}
        </p>
      )}

      <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700/80 dark:bg-slate-900/70">
        <h3 className="text-sm font-bold uppercase tracking-wide text-slate-400">
          Impacto del movimiento
        </h3>
        <ImpactTable impacts={event.impacts} />
      </section>

      {(event.commissionInfo || event.note) && (
        <div className="mt-4 space-y-2 text-xs">
          {event.commissionInfo && (
            <p className="inline-flex rounded-lg border border-cyan-100 bg-cyan-50 px-3 py-2 text-cyan-800 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300">
              {event.commissionInfo}
            </p>
          )}
          {event.note && (
            <p className="cc-panel-inset rounded-lg px-3 py-2 text-slate-500 dark:text-slate-400">
              {event.note}
            </p>
          )}
        </div>
      )}
    </ModalShell>
  );
}

export function TimelineDetailItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="cc-panel-inset rounded-xl px-4 py-3">
      <p className="text-xs font-medium uppercase text-slate-400 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-1 break-words text-sm font-semibold text-slate-800 dark:text-slate-100">
        {value}
      </p>
    </div>
  );
}

export function ImpactTable({
  impacts,
}: {
  impacts: FinancialTimelineImpact[];
}) {
  return (
    <div className="mt-4 overflow-hidden rounded-lg border border-slate-100 dark:border-slate-800">
      <div className="hidden grid-cols-[1.2fr_1fr_1fr_1fr] bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-400 sm:grid dark:bg-slate-800/80">
        <span>Recurso</span>
        <span className="text-right">Antes</span>
        <span className="text-right">Cambio</span>
        <span className="text-right">Después</span>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {impacts.map((impact) => (
          <ImpactRow key={impact.resourceId} impact={impact} />
        ))}
      </div>
    </div>
  );
}

export function ImpactRow({ impact }: { impact: FinancialTimelineImpact }) {
  const isPositive = impact.amount > 0;
  const isNegative = impact.amount < 0;
  const valueClass = isPositive
    ? "text-emerald-700 dark:text-emerald-400"
    : isNegative
      ? "text-orange-700 dark:text-amber-400"
      : "text-slate-500 dark:text-slate-400";

  return (
    <div className="grid gap-2 bg-white px-3 py-3 text-sm sm:grid-cols-[1.2fr_1fr_1fr_1fr] sm:items-center dark:bg-slate-900/40">
      <div>
        <p className="font-semibold text-slate-900 dark:text-white">
          {impact.resourceName}
        </p>
        {impact.detail && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {impact.detail}
          </p>
        )}
      </div>
      <TimelineValue label="Antes" value={formatCurrency(impact.before)} />
      <TimelineValue
        label="Cambio"
        value={formatSignedCurrency(impact.amount)}
        className={valueClass}
      />
      <TimelineValue label="Después" value={formatCurrency(impact.after)} />
    </div>
  );
}

export function TimelineValue({
  label,
  value,
  className = "text-slate-800 dark:text-slate-200",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 sm:block sm:text-right">
      <span className="text-xs text-slate-400 sm:hidden">{label}</span>
      <span className={`font-semibold tabular-nums ${className}`}>{value}</span>
    </div>
  );
}

export function ImpactCard({ impact }: { impact: FinancialTimelineImpact }) {
  const isPositive = impact.amount > 0;
  const isNegative = impact.amount < 0;
  const valueClass = isPositive
    ? "text-emerald-700 dark:text-emerald-400"
    : isNegative
      ? "text-orange-700 dark:text-amber-400"
      : "text-slate-500 dark:text-slate-400";

  return (
    <div className="cc-surface-card p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-slate-950 dark:text-white">
          {impact.resourceName}
        </p>
        <span className="rounded-full bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
          {impact.resourceType === "bank" ? "Banco" : "Caja"}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <TinyTimelineMetric
          label="Antes"
          value={formatCurrency(impact.before)}
        />
        <TinyTimelineMetric
          label="Movimiento"
          value={formatSignedCurrency(impact.amount)}
          className={valueClass}
        />
        <TinyTimelineMetric
          label="Después"
          value={formatCurrency(impact.after)}
        />
      </div>
      {impact.detail && (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {impact.detail}
        </p>
      )}
    </div>
  );
}

export function TimelineFinal({ timeline }: { timeline: FinancialTimeline }) {
  return (
    <section className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-sky-500/30 dark:bg-sky-500/10">
      <h4 className="text-sm font-bold uppercase tracking-wide text-blue-700 dark:text-sky-300">
        Así quedó tu dinero
      </h4>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-blue-100 bg-white p-4 dark:border-slate-700/80 dark:bg-slate-900/75">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Efectivo
          </p>
          <SplitRow label="Caja 1" value={timeline.finalAvailableCash} />
          <SplitRow
            label="Caja de retiros apartados"
            value={timeline.finalReservedCash}
          />
          <SplitRow
            label="Total en efectivo"
            value={timeline.finalCash}
            strong
          />
        </div>
        <div className="rounded-xl border border-blue-100 bg-white p-4 dark:border-slate-700/80 dark:bg-slate-900/75">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Bancos
          </p>
          <div className="mt-3 space-y-2">
            {timeline.finalBanks.map((bank) => (
              <SplitRow
                key={bank.bankId}
                label={bank.bankName}
                value={bank.finalBalance}
              />
            ))}
            <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
              <SplitRow
                label="Total bancos"
                value={timeline.totalBanks}
                strong
              />
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 rounded-xl border border-blue-100 bg-white p-4 dark:border-slate-700/80 dark:bg-slate-900/75">
        <p className="text-sm font-bold text-slate-950 dark:text-white">
          Total controlado
        </p>
        <SplitRow label="Caja 1" value={timeline.finalAvailableCash} />
        <SplitRow
          label="Caja de retiros apartados"
          value={timeline.finalReservedCash}
        />
        <SplitRow label="Total bancos" value={timeline.totalBanks} />
        <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
          <SplitRow label="Total" value={timeline.totalControlled} strong />
        </div>
      </div>
    </section>
  );
}

export function SplitRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: number;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-600 dark:text-slate-300">{label}</span>
      <span
        className={`tabular-nums ${
          strong
            ? "font-bold text-slate-950 dark:text-white"
            : "font-semibold text-slate-800 dark:text-slate-200"
        }`}
      >
        {formatCurrency(value)}
      </span>
    </div>
  );
}

export function TinyTimelineMetric({
  label,
  value,
  className = "text-slate-900 dark:text-white",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-1 text-xs font-semibold tabular-nums ${className}`}>
        {value}
      </p>
    </div>
  );
}

export function getTimelineEventBadge(event: FinancialTimelineEvent): string {
  if (event.type === "business_fund_income") return "FONDOS · INGRESO";
  if (event.type === "business_fund_withdrawal") return "FONDOS · EGRESO";
  if (event.type === "other_movement_income") return "OTROS · INGRESO";
  if (event.type === "other_movement_expense") return "OTROS · EGRESO";
  if (event.type === "reserved_cash_allocation") return "RETIRO";
  return event.badge;
}

export function getTimelineEventReference(
  event: FinancialTimelineEvent,
): string {
  if (event.type === "business_fund_income") {
    return `Ingreso a ${formatTimelineResourceReference(event.description)}`;
  }

  if (event.type === "business_fund_withdrawal") {
    return `Retiro de ${formatTimelineResourceReference(event.description)}`;
  }

  return event.description || event.title;
}

export function formatTimelineResourceReference(resourceName: string): string {
  if (resourceName.toLowerCase().includes("caja")) {
    return "Caja";
  }

  return resourceName;
}

export function getTimelineEventMainAmount(
  event: FinancialTimelineEvent,
): string {
  const amountDetail =
    event.details.find((detail) =>
      detail.label.toLowerCase().includes("monto"),
    ) ?? event.details[0];

  if (amountDetail?.value) {
    return amountDetail.value;
  }

  const largestImpact = event.impacts.reduce<FinancialTimelineImpact | null>(
    (currentLargest, impact) =>
      !currentLargest ||
      Math.abs(impact.amount) > Math.abs(currentLargest.amount)
        ? impact
        : currentLargest,
    null,
  );

  return largestImpact ? formatCurrency(Math.abs(largestImpact.amount)) : "-";
}

export function getTimelineEventDetail(
  event: FinancialTimelineEvent,
  labelFragment: string,
): string | null {
  const normalizedFragment = labelFragment.toLowerCase();
  return (
    event.details.find((detail) =>
      detail.label.toLowerCase().includes(normalizedFragment),
    )?.value ?? null
  );
}

export function getCommissionLocation(commissionInfo?: string): string | null {
  if (!commissionInfo) return null;

  const locationMatch = commissionInfo.match(/qued\S* en (.+?)\.?$/i);
  return locationMatch?.[1] ?? null;
}

export function formatTimelineCalendarDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatTimelineTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatSignedCurrency(value: number): string {
  if (Number.isNaN(value)) return "—";
  return value > 0 ? `+${formatCurrency(value)}` : formatCurrency(value);
}

export function formatTimelineDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
