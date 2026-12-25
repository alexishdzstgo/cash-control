"use client";

import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { v2Client } from "@/lib/api-v2/client";
import type {
  ReceiptBusinessIdentity,
  ReceiptPreferences,
} from "@/types/receipt";
import {
  initialBusinessIdentity,
  initialReceiptPreferences,
} from "./receiptMockData";

type SavedSnapshot = {
  businessIdentity: ReceiptBusinessIdentity;
  preferences: ReceiptPreferences;
};

type ReceiptPreferencesContextValue = {
  businessIdentity: ReceiptBusinessIdentity;
  setBusinessIdentity: Dispatch<SetStateAction<ReceiptBusinessIdentity>>;
  preferences: ReceiptPreferences;
  setPreferences: Dispatch<SetStateAction<ReceiptPreferences>>;
  isLoading: boolean;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  lastSavedAt: string | null;
  saveSettings: () => Promise<{ ok: boolean; error?: string }>;
  resetToSaved: () => void;
  reloadSettings: () => Promise<void>;
};

const ReceiptPreferencesContext =
  createContext<ReceiptPreferencesContextValue | null>(null);

function serializeSnapshot(snapshot: SavedSnapshot): string {
  return JSON.stringify({
    businessIdentity: {
      businessName: snapshot.businessIdentity.businessName ?? "",
      phone: snapshot.businessIdentity.phone ?? "",
      address: snapshot.businessIdentity.address ?? "",
    },
    preferences: {
      paperSize: snapshot.preferences.paperSize,
      copies: snapshot.preferences.copies,
      autoOpenAfterRegister: snapshot.preferences.autoOpenAfterRegister,
      fieldVisibility: snapshot.preferences.fieldVisibility,
      headerMessage: snapshot.preferences.headerMessage ?? "",
      footerMessage: snapshot.preferences.footerMessage ?? "",
      clarificationMessage: snapshot.preferences.clarificationMessage ?? "",
    },
  });
}

export function ReceiptPreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { authenticatedUser } = useMockSession();
  const [businessIdentity, setBusinessIdentity] =
    useState<ReceiptBusinessIdentity>(initialBusinessIdentity);
  const [preferences, setPreferences] = useState<ReceiptPreferences>(
    initialReceiptPreferences,
  );
  const [savedSnapshot, setSavedSnapshot] = useState<SavedSnapshot>({
    businessIdentity: initialBusinessIdentity,
    preferences: initialReceiptPreferences,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const reloadSettings = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await v2Client.getReceiptSettings();
      if (res.ok && res.data) {
        const nextSnapshot: SavedSnapshot = {
          businessIdentity: res.data.businessIdentity,
          preferences: res.data.preferences,
        };
        setBusinessIdentity(nextSnapshot.businessIdentity);
        setPreferences(nextSnapshot.preferences);
        setSavedSnapshot(nextSnapshot);
        setLastSavedAt(res.data.updatedAt ?? null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const authUserId = authenticatedUser?.userId ?? null;

  useEffect(() => {
    if (!authUserId) return;
    // Cargar solo cuando existe sesión de dueño activa (evita ruido 401 en /login)
    let cancelled = false;
    async function hydrateIfAuthenticated() {
      const sessionRes = await v2Client.getOwnerSession();
      if (cancelled || !sessionRes.ok || !sessionRes.data) return;
      await reloadSettings();
    }
    void hydrateIfAuthenticated();
    return () => {
      cancelled = true;
    };
  }, [authUserId, reloadSettings]);

  const hasUnsavedChanges = useMemo(
    () =>
      serializeSnapshot({ businessIdentity, preferences }) !==
      serializeSnapshot(savedSnapshot),
    [businessIdentity, preferences, savedSnapshot],
  );

  const saveSettings = useCallback(async () => {
    setIsSaving(true);
    try {
      const res = await v2Client.saveReceiptSettings({
        businessIdentity,
        preferences,
      });
      if (!res.ok) {
        return {
          ok: false,
          error:
            res.message ||
            "No se pudo guardar la configuración de comprobantes.",
        };
      }
      const nextSnapshot: SavedSnapshot = {
        businessIdentity: res.data.businessIdentity,
        preferences: res.data.preferences,
      };
      setBusinessIdentity(nextSnapshot.businessIdentity);
      setPreferences(nextSnapshot.preferences);
      setSavedSnapshot(nextSnapshot);
      setLastSavedAt(res.data.updatedAt ?? new Date().toISOString());
      return { ok: true };
    } finally {
      setIsSaving(false);
    }
  }, [businessIdentity, preferences]);

  const resetToSaved = useCallback(() => {
    setBusinessIdentity(savedSnapshot.businessIdentity);
    setPreferences(savedSnapshot.preferences);
  }, [savedSnapshot]);

  return (
    <ReceiptPreferencesContext.Provider
      value={{
        businessIdentity,
        setBusinessIdentity,
        preferences,
        setPreferences,
        isLoading,
        isSaving,
        hasUnsavedChanges,
        lastSavedAt,
        saveSettings,
        resetToSaved,
        reloadSettings,
      }}
    >
      {children}
    </ReceiptPreferencesContext.Provider>
  );
}

export function useReceiptPreferences(): ReceiptPreferencesContextValue {
  const context = useContext(ReceiptPreferencesContext);
  if (!context) {
    throw new Error(
      "useReceiptPreferences must be used within ReceiptPreferencesProvider",
    );
  }
  return context;
}
