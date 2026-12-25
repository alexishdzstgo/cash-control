import { SelectField } from "@/components/shared/SelectField";
import { SurfaceCard } from "@/components/system";
import { RotateCcw, Search } from "@/components/system/icons";
import type { HistoryShiftFilter } from "@/hooks/useOperationsHistory";
import type { HistoryTypeFilter, OperationStatus } from "@/types/operation";

export type HistoryShiftOption = {
  value: HistoryShiftFilter;
  label: string;
};

type HistoryFiltersProps = {
  search: string;
  dateFrom: string;
  dateTo: string;
  statusFilter: "todos" | OperationStatus;
  typeFilter: HistoryTypeFilter;
  shiftFilter: HistoryShiftFilter;
  defaultShiftFilter: HistoryShiftFilter;
  shiftOptions: HistoryShiftOption[];
  onSearchChange: (value: string) => void;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
  onStatusFilterChange: (value: "todos" | OperationStatus) => void;
  onTypeFilterChange: (value: HistoryTypeFilter) => void;
  onShiftFilterChange: (value: HistoryShiftFilter) => void;
  onClearFilters: () => void;
};

export function HistoryFilters({
  search,
  dateFrom,
  dateTo,
  statusFilter,
  typeFilter,
  shiftFilter,
  defaultShiftFilter,
  shiftOptions,
  onSearchChange,
  onDateFromChange,
  onDateToChange,
  onStatusFilterChange,
  onTypeFilterChange,
  onShiftFilterChange,
  onClearFilters,
}: HistoryFiltersProps) {
  const isShiftCustom = shiftFilter !== defaultShiftFilter;
  const hasActiveFilters =
    search !== "" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    statusFilter !== "todos" ||
    typeFilter !== "todos" ||
    isShiftCustom;

  const activeFilterCount = [
    search !== "",
    dateFrom !== "",
    dateTo !== "",
    statusFilter !== "todos",
    typeFilter !== "todos",
    isShiftCustom,
  ].filter(Boolean).length;

  return (
    <SurfaceCard
      title="Buscar y filtrar operaciones"
      subtitle="Por defecto se muestra el turno actual; puedes cambiar de turno o filtrar depósitos, retiros, otros y fondos del negocio."
      icon={Search}
      iconTone="blue"
      action={
        activeFilterCount > 0 ? (
          <span className="cc-status-neutral inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
            {activeFilterCount}{" "}
            {activeFilterCount === 1 ? "filtro activo" : "filtros activos"}
          </span>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <div>
            <label htmlFor="history-search" className={labelClass}>
              Buscar operación
            </label>

            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />

              <input
                id="history-search"
                type="search"
                autoComplete="off"
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Buscar por folio, referencia bancaria, concepto, cuenta, remitente o destinatario"
                className="field-input history-search-input min-h-11 rounded-xl py-2.5 font-sans"
              />
            </div>
          </div>

          <div>
            <label htmlFor="operation-shift" className={labelClass}>
              Turno
            </label>

            <SelectField
              id="operation-shift"
              value={shiftFilter}
              onChange={onShiftFilterChange}
              options={shiftOptions}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_auto]">
          <div>
            <label htmlFor="operation-type" className={labelClass}>
              Tipo de operación
            </label>

            <SelectField
              id="operation-type"
              value={typeFilter}
              onChange={onTypeFilterChange}
              options={[
                {
                  value: "todos",
                  label: "Todos los tipos",
                },
                {
                  value: "deposito",
                  label: "Depósitos",
                },
                {
                  value: "retiro",
                  label: "Retiros",
                },
                {
                  value: "otros",
                  label: "Otros (todos)",
                },
                {
                  value: "otro_cobro_tienda",
                  label: "Otros · Cobro tienda (Banco + / Caja -)",
                },
                {
                  value: "otro_pago_tienda",
                  label: "Otros · Pago tienda (Banco - / Caja +)",
                },
                {
                  value: "otro_ingreso",
                  label: "Otros · Ingresos directos",
                },
                {
                  value: "otro_egreso",
                  label: "Otros · Egresos directos",
                },
                {
                  value: "fondos",
                  label: "Fondos del negocio (todos)",
                },
                {
                  value: "fondo_ingreso",
                  label: "Fondos · Ingresos / Capital",
                },
                {
                  value: "fondo_egreso",
                  label: "Fondos · Egresos / Gastos",
                },
                {
                  value: "fondo_transferencia",
                  label: "Fondos · Transferencias",
                },
              ]}
            />
          </div>

          <div>
            <label htmlFor="operation-status" className={labelClass}>
              Estado
            </label>

            <SelectField
              id="operation-status"
              value={statusFilter}
              onChange={onStatusFilterChange}
              options={[
                {
                  value: "todos",
                  label: "Todos los estados",
                },
                {
                  value: "completado",
                  label: "Completados",
                },
                {
                  value: "pendiente",
                  label: "Pendientes",
                },
                {
                  value: "entregado",
                  label: "Entregados",
                },
                {
                  value: "cancelado",
                  label: "Cancelados / Revertidos",
                },
              ]}
            />
          </div>

          <div>
            <label htmlFor="date-from" className={labelClass}>
              Fecha inicial
            </label>

            <input
              id="date-from"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(event) => onDateFromChange(event.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="date-to" className={labelClass}>
              Fecha final
            </label>

            <input
              id="date-to"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(event) => onDateToChange(event.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={onClearFilters}
              disabled={!hasActiveFilters}
              aria-label="Limpiar todos los filtros"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white xl:w-auto"
            >
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
              Limpiar
            </button>
          </div>
        </div>
      </div>
    </SurfaceCard>
  );
}

const labelClass = "cc-form-label mb-2 block text-sm font-semibold";

const inputClass = "field-input min-h-11 rounded-xl px-4 py-2.5 font-sans";
