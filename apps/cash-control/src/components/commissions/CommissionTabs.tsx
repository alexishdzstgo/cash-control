import type { CommissionOperationType } from "@/types/commission";

type CommissionTabsProps = {
  value: CommissionOperationType;
  onChange: (value: CommissionOperationType) => void;
};

export function CommissionTabs({ value, onChange }: CommissionTabsProps) {
  return (
    <div className="cc-surface-card inline-flex rounded-xl p-1">
      {[
        { value: "deposito" as const, label: "Depósitos" },
        { value: "retiro" as const, label: "Retiros" },
      ].map((tab) => (
        <button
          key={tab.value}
          type="button"
          onClick={() => onChange(tab.value)}
          className={`min-h-9 rounded-lg px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
            value === tab.value
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700/60 dark:hover:text-white"
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
