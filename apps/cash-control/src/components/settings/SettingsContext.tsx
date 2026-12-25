"use client";

import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import type { SettingsState } from "@/types/settings";

const defaultSettingsState: SettingsState = {
  business: {
    businessName: "Control de Efectivo",
    shortName: "CE",
    address: "",
    phone: "",
    logoPlaceholder: "CE",
  },
  system: {
    language: "Español (México)",
    currency: "MXN ($)",
    timezone: "America/Mexico_City",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "12 horas",
  },
  operation: {
    carryFinalCashToNextShift: true,
    depositPrefix: "DEP",
    withdrawalPrefix: "RET",
    otherPrefix: "OTR",
    folioLength: 6,
    depositPreview: "DEP-000125",
    withdrawalPreview: "RET-000231",
    otherPreview: "OTR-000042",
  },
};

type SettingsContextValue = {
  settings: SettingsState;
  setSettings: Dispatch<SetStateAction<SettingsState>>;
  saveSettings: (
    nextSettings: SettingsState,
  ) => Promise<{ ok: boolean; error?: string }>;
  isLoading: boolean;
  isSaving: boolean;
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { authenticatedUser } = useMockSession();
  const [settings, setSettings] = useState<SettingsState>(defaultSettingsState);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const authUserId = authenticatedUser?.userId ?? null;

  useEffect(() => {
    if (!authUserId) {
      setSettings(defaultSettingsState);
      return;
    }

    let cancelled = false;

    async function hydrateSettings() {
      const sessionRes = await v2Client.getOwnerSession();
      if (cancelled || !sessionRes.ok || !sessionRes.data) return;

      setIsLoading(true);
      try {
        const res = await v2Client.getBusinessSettings();
        if (!cancelled && res.ok && res.data?.settings) {
          setSettings(res.data.settings);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void hydrateSettings();
    return () => {
      cancelled = true;
    };
  }, [authUserId]);

  const saveSettings = useCallback(
    async (
      nextSettings: SettingsState,
    ): Promise<{ ok: boolean; error?: string }> => {
      setIsSaving(true);
      try {
        const res = await v2Client.saveBusinessSettings(nextSettings);
        if (!res.ok) {
          return {
            ok: false,
            error: res.message || "No se pudo guardar la configuración.",
          };
        }
        if (res.data?.settings) {
          setSettings(res.data.settings);
        } else {
          setSettings(nextSettings);
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Error al guardar la configuración.",
        };
      } finally {
        setIsSaving(false);
      }
    },
    [],
  );

  return (
    <SettingsContext.Provider
      value={{ settings, setSettings, saveSettings, isLoading, isSaving }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error("useSettings must be used within SettingsProvider");
  }
  return context;
}
