"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import { computeFinancialTotalsFromBalances } from "@/lib/finance";
import {
  buildDefaultFinancialAlertConfig,
  type FinancialAlertConfig,
  type FinancialAlertsOverview,
  getFinancialAlertsOverview,
} from "@/lib/financialAlerts";

type FinancialAlertsContextValue = {
  config: FinancialAlertConfig;
  overview: FinancialAlertsOverview;
  setConfig: (config: FinancialAlertConfig) => void;
  isLoading: boolean;
  isSaving: boolean;
};

const FinancialAlertsContext =
  createContext<FinancialAlertsContextValue | null>(null);

function mergeWithDefaults(
  saved: FinancialAlertConfig | null,
  defaults: FinancialAlertConfig,
): FinancialAlertConfig {
  if (!saved) return defaults;

  const mergedBanks: FinancialAlertConfig["banks"] = { ...defaults.banks };
  for (const [bankId, bankCfg] of Object.entries(saved.banks)) {
    mergedBanks[bankId] = {
      ...defaults.banks[bankId],
      ...bankCfg,
    };
  }

  return {
    cash: {
      ...defaults.cash,
      ...saved.cash,
    },
    banks: mergedBanks,
  };
}

export function FinancialAlertsProvider({ children }: { children: ReactNode }) {
  const { authenticatedUser } = useMockSession();
  const { cash, banks } = useBusinessFunds();
  const [savedConfig, setSavedConfig] = useState<FinancialAlertConfig | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const defaultConfig = useMemo(
    () => buildDefaultFinancialAlertConfig({ cash, banks }),
    [cash, banks],
  );

  // Combinar configuración persistida con bancos recién cargados/creados
  const config = useMemo(
    () => mergeWithDefaults(savedConfig, defaultConfig),
    [savedConfig, defaultConfig],
  );

  const authUserId = authenticatedUser?.userId ?? null;

  useEffect(() => {
    if (!authUserId) {
      setSavedConfig(null);
      return;
    }

    let cancelled = false;

    async function hydrateAlertSettings() {
      const sessionRes = await v2Client.getOwnerSession();
      if (cancelled || !sessionRes.ok || !sessionRes.data) return;

      setIsLoading(true);
      try {
        const res = await v2Client.getAlertSettings();
        if (!cancelled && res.ok && res.data?.config) {
          setSavedConfig(res.data.config);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void hydrateAlertSettings();
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  const setConfig = useCallback((nextConfig: FinancialAlertConfig) => {
    setSavedConfig(nextConfig);
    setIsSaving(true);
    void v2Client
      .saveAlertSettings(nextConfig)
      .then((res) => {
        if (res.ok && res.data?.config) {
          setSavedConfig(res.data.config);
        }
      })
      .finally(() => {
        setIsSaving(false);
      });
  }, []);

  const totals = useMemo(
    () => computeFinancialTotalsFromBalances({ cash, banks }),
    [cash, banks],
  );

  const overview = useMemo(
    () =>
      getFinancialAlertsOverview({
        cash,
        banks,
        totals,
        movementAlerts: [],
        config,
      }),
    [cash, banks, totals, config],
  );

  return (
    <FinancialAlertsContext.Provider
      value={{ config, overview, setConfig, isLoading, isSaving }}
    >
      {children}
    </FinancialAlertsContext.Provider>
  );
}

export function useFinancialAlerts(): FinancialAlertsContextValue {
  const context = useContext(FinancialAlertsContext);
  if (!context) {
    throw new Error(
      "useFinancialAlerts must be used within FinancialAlertsProvider",
    );
  }
  return context;
}
