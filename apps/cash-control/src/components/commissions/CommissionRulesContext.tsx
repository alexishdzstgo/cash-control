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
import type { CommissionRule } from "@/types/commission";

type CommissionRulesContextValue = {
  rules: CommissionRule[];
  setRules: Dispatch<SetStateAction<CommissionRule[]>>;
  isLoading: boolean;
  error: Error | null;
  refreshRules: () => Promise<void>;
};

const CommissionRulesContext =
  createContext<CommissionRulesContextValue | null>(null);

export function CommissionRulesProvider({ children }: { children: ReactNode }) {
  const { authenticatedUser } = useMockSession();
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const refreshRules = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const res = await v2Client.getCommissionRules();
      if (!res.ok) {
        if (res.code === "UNAUTHORIZED") {
          setRules([]);
          return;
        }
        throw new Error(res.message || "Error consultando reglas de comisión.");
      }
      setRules(res.data || []);
    } catch (err) {
      setError(err instanceof Error ? err : new Error("Error desconocido"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const authUserId = authenticatedUser?.userId ?? null;

  useEffect(() => {
    if (!authUserId) {
      setRules([]);
      setIsLoading(false);
      return;
    }
    void refreshRules();
  }, [authUserId, refreshRules]);

  return (
    <CommissionRulesContext.Provider
      value={{ rules, setRules, isLoading, error, refreshRules }}
    >
      {children}
    </CommissionRulesContext.Provider>
  );
}

export function useCommissionRules(): CommissionRulesContextValue {
  const context = useContext(CommissionRulesContext);
  if (!context) {
    throw new Error(
      "useCommissionRules must be used within CommissionRulesProvider",
    );
  }

  return context;
}
