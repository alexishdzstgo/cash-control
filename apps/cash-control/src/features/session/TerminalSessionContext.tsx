"use client";

/**
 * Contexto de Sesión Operativa de Terminal para Cash-Control v2.
 *
 * MODELO DE SEGURIDAD Y JUSTIFICACIÓN:
 * 1. El token de sesión de terminal (session_token) se genera en PostgreSQL mediante rpc_open_shift
 *    o rpc_join_shift y únicamente se almacena su hash SHA-256 en la base de datos.
 * 2. En el cliente, el token se retiene primordialmente en memoria React (useState).
 * 3. Como mecanismo de resiliencia frente a recargas accidentales de página (F5) durante un turno activo,
 *    se sincroniza en `sessionStorage` con ámbito exclusivo a la pestaña actual del navegador.
 *    JUSTIFICACIÓN: `sessionStorage` es efímero (se destruye de inmediato al cerrar la pestaña), no es accesible
 *    por otras pestañas ni ventanas, y NUNCA se persiste en `localStorage` (evitando persistencia indefinida
 *    y riesgos de exfiltración persistente).
 * 4. Al ejecutar un cierre de turno (rpc_close_shift), relevo o detectar sesión revocada/expirada,
 *    el token se destruye de inmediato tanto de memoria como de `sessionStorage`.
 * 5. Se mantiene separación absoluta entre la identidad del dueño del negocio (Supabase Auth / JWT)
 *    y la sesión operativa del cajero de turno (token de terminal firmado por PIN en PostgreSQL).
 */

import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { v2Client } from "@/lib/api-v2/client";
import type {
  CloseShiftResult,
  JoinShiftResult,
  OpenShiftResult,
  V2ApiError,
} from "@/lib/api-v2/types";

const SESSION_STORAGE_KEY = "cash_control_v2_terminal_session";

interface TerminalSessionContextType {
  // Entidades asociadas
  businessId: string | null;
  workstationId: string | null;

  // Estado de turno
  hasOpenShift: boolean;
  shiftId: string | null;
  shiftFolio: string | null;
  shiftOpenedAt: string | null;

  // Estado de operador activo
  operatorMemberId: string | null;
  operatorName: string | null;
  sessionToken: string | null;
  hasValidSession: boolean;
  isLoading: boolean;
  error: string | null;

  // Participantes activos
  participants: Array<{
    id: string;
    memberId: string;
    fullName: string;
    roleInShift: string;
    joinedAt: string;
  }>;

  // Acciones operativas
  openShift: (params: {
    businessId: string;
    workstationId: string;
    operatorMemberId: string;
    operatorName: string;
    pin: string;
    folio?: string;
  }) => Promise<{ ok: true; data: OpenShiftResult } | V2ApiError>;

  joinShift: (params: {
    businessId: string;
    workstationId: string;
    operatorMemberId: string;
    operatorName: string;
    pin: string;
  }) => Promise<{ ok: true; data: JoinShiftResult } | V2ApiError>;

  closeShift: (params: {
    businessId: string;
    workstationId: string;
    operatorMemberId: string;
    pin: string;
  }) => Promise<{ ok: true; data: CloseShiftResult } | V2ApiError>;

  refreshStatus: (
    businessId: string,
    workstationId: string,
    explicitToken?: string | null,
  ) => Promise<void>;
  syncSessionFromStorage: () => string | null;
  clearSession: () => void;
}

const TerminalSessionContext = createContext<TerminalSessionContextType | null>(
  null,
);

export function TerminalSessionProvider({
  children,
  businessId: propBusinessId,
  workstationId: propWorkstationId,
}: {
  children: React.ReactNode;
  businessId?: string;
  workstationId?: string;
}) {
  const [effectiveBusinessId, setEffectiveBusinessId] = useState<string | null>(
    propBusinessId || null,
  );
  const [effectiveWorkstationId, setEffectiveWorkstationId] = useState<
    string | null
  >(propWorkstationId || null);

  const [hasOpenShift, setHasOpenShift] = useState(false);
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [shiftFolio, setShiftFolio] = useState<string | null>(null);
  const [shiftOpenedAt, setShiftOpenedAt] = useState<string | null>(null);

  const [operatorMemberId, setOperatorMemberId] = useState<string | null>(null);
  const [operatorName, setOperatorName] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [hasValidSession, setHasValidSession] = useState(false);

  const [participants, setParticipants] = useState<
    Array<{
      id: string;
      memberId: string;
      fullName: string;
      roleInShift: string;
      joinedAt: string;
    }>
  >([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sincronizar props entrantes si cambian
  useEffect(() => {
    if (propBusinessId) setEffectiveBusinessId(propBusinessId);
    if (propWorkstationId) setEffectiveWorkstationId(propWorkstationId);
  }, [propBusinessId, propWorkstationId]);

  // Si no se proporcionaron props, resolver automáticamente desde la sesión del dueño
  useEffect(() => {
    let cancelled = false;

    async function resolveEntities() {
      if (!effectiveBusinessId || !effectiveWorkstationId) {
        try {
          const sessionRes = await v2Client.getOwnerSession();
          if (cancelled) return;
          if (sessionRes.ok && sessionRes.data) {
            setEffectiveBusinessId(sessionRes.data.businessId);
            if (sessionRes.data.defaultWorkstation) {
              setEffectiveWorkstationId(sessionRes.data.defaultWorkstation.id);
            }
          }
        } catch {
          // Si no hay sesión de dueño activa, se mantendrá en null
        }
      }
    }

    void resolveEntities();

    return () => {
      cancelled = true;
    };
  }, [effectiveBusinessId, effectiveWorkstationId]);

  // Sincronizar token desde sessionStorage (aislado por pestaña)
  const syncSessionFromStorage = useCallback(() => {
    if (typeof window === "undefined") return null;
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.token) {
          if (
            !effectiveWorkstationId ||
            parsed.workstationId === effectiveWorkstationId
          ) {
            setSessionToken(parsed.token);
            setOperatorMemberId(parsed.operatorMemberId || null);
            setOperatorName(parsed.operatorName || null);
            if (!effectiveWorkstationId && parsed.workstationId) {
              setEffectiveWorkstationId(parsed.workstationId);
            }
            return parsed.token as string;
          }
        }
      }
    } catch {
      // Si sessionStorage no está disponible o falla el parseo, continuar en memoria
    }
    return null;
  }, [effectiveWorkstationId]);

  useEffect(() => {
    syncSessionFromStorage();
  }, [syncSessionFromStorage]);

  // Actualizar estado de turno y validar token contra PostgreSQL local
  const refreshStatus = useCallback(
    async (bId: string, wId: string, explicitToken?: string | null) => {
      setIsLoading(true);
      setError(null);

      // Determinar token a validar: explícito, estado en memoria, o lectura fresca de sessionStorage
      let activeToken =
        explicitToken !== undefined ? explicitToken : sessionToken;
      if (!activeToken && typeof window !== "undefined") {
        try {
          const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed.token) activeToken = parsed.token;
          }
        } catch {}
      }

      try {
        const res = await v2Client.getShiftStatus(bId, wId, activeToken);
        if (res.ok && res.data) {
          setHasOpenShift(res.data.hasOpenShift);
          if (res.data.shift) {
            setShiftId(res.data.shift.id);
            setShiftFolio(res.data.shift.folio);
            setShiftOpenedAt(res.data.shift.opened_at);
          } else {
            setShiftId(null);
            setShiftFolio(null);
            setShiftOpenedAt(null);
          }

          setParticipants(res.data.participants || []);

          if (res.data.sessionValid && activeToken) {
            setHasValidSession(true);
            setSessionToken(activeToken);
            if (res.data.operatorMemberId) {
              setOperatorMemberId(res.data.operatorMemberId);
            }
          } else {
            setHasValidSession(false);
            // Solo limpiar si lo que falló es el token activo y no hay un token más reciente en sessionStorage
            if (activeToken && !res.data.sessionValid) {
              let currentStoredToken: string | null = null;
              try {
                const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
                if (stored) {
                  currentStoredToken = JSON.parse(stored)?.token || null;
                }
              } catch {}

              // Si el token en storage es el mismo que falló, lo limpiamos; si es distinto (más nuevo), no lo tocamos
              if (!currentStoredToken || currentStoredToken === activeToken) {
                setSessionToken(null);
                setOperatorMemberId(null);
                setOperatorName(null);
                try {
                  sessionStorage.removeItem(SESSION_STORAGE_KEY);
                } catch {}
              }
            }
          }
        } else if (!res.ok) {
          setError(res.message);
        }
      } catch (_err) {
        setError(
          "Error de comunicación al actualizar el estado de la estación.",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [sessionToken],
  );

  useEffect(() => {
    if (effectiveBusinessId && effectiveWorkstationId) {
      void refreshStatus(effectiveBusinessId, effectiveWorkstationId);
    }
  }, [effectiveBusinessId, effectiveWorkstationId, refreshStatus]);

  // Escuchar eventos de actualización de sesión dentro de la misma ventana
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleSessionUpdate = () => {
      const token = syncSessionFromStorage();
      if (effectiveBusinessId && effectiveWorkstationId) {
        void refreshStatus(effectiveBusinessId, effectiveWorkstationId, token);
      }
    };
    window.addEventListener(
      "cash_control_session_updated",
      handleSessionUpdate,
    );
    return () => {
      window.removeEventListener(
        "cash_control_session_updated",
        handleSessionUpdate,
      );
    };
  }, [
    syncSessionFromStorage,
    effectiveBusinessId,
    effectiveWorkstationId,
    refreshStatus,
  ]);

  // Apertura de turno
  const openShift = useCallback(
    async (params: {
      businessId: string;
      workstationId: string;
      operatorMemberId: string;
      operatorName: string;
      pin: string;
      folio?: string;
    }) => {
      setError(null);
      const res = await v2Client.openShift({
        businessId: params.businessId,
        workstationId: params.workstationId,
        operatorMemberId: params.operatorMemberId,
        pin: params.pin,
        folio: params.folio,
      });

      if (res.ok) {
        setHasOpenShift(true);
        setShiftId(res.data.shift_id);
        setShiftFolio(res.data.folio);
        setOperatorMemberId(res.data.operator_member_id);
        setOperatorName(params.operatorName);
        setSessionToken(res.data.session_token);
        setHasValidSession(true);

        try {
          sessionStorage.setItem(
            SESSION_STORAGE_KEY,
            JSON.stringify({
              token: res.data.session_token,
              workstationId: params.workstationId,
              operatorMemberId: res.data.operator_member_id,
              operatorName: params.operatorName,
            }),
          );
        } catch {}

        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("cash_control_session_updated"));
        }

        await refreshStatus(
          params.businessId,
          params.workstationId,
          res.data.session_token,
        );
      } else {
        setError(res.message);
      }

      return res;
    },
    [refreshStatus],
  );

  // Relevo de cajero (joinShift)
  const joinShift = useCallback(
    async (params: {
      businessId: string;
      workstationId: string;
      operatorMemberId: string;
      operatorName: string;
      pin: string;
    }) => {
      setError(null);
      const res = await v2Client.joinShift({
        businessId: params.businessId,
        workstationId: params.workstationId,
        operatorMemberId: params.operatorMemberId,
        pin: params.pin,
      });

      if (res.ok) {
        setOperatorMemberId(res.data.operator_member_id);
        setOperatorName(params.operatorName);
        setSessionToken(res.data.session_token);
        setHasValidSession(true);

        try {
          sessionStorage.setItem(
            SESSION_STORAGE_KEY,
            JSON.stringify({
              token: res.data.session_token,
              workstationId: params.workstationId,
              operatorMemberId: res.data.operator_member_id,
              operatorName: params.operatorName,
            }),
          );
        } catch {}

        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("cash_control_session_updated"));
        }

        await refreshStatus(
          params.businessId,
          params.workstationId,
          res.data.session_token,
        );
      } else {
        setError(res.message);
      }

      return res;
    },
    [refreshStatus],
  );

  // Cierre de turno (closeShift)
  const closeShift = useCallback(
    async (params: {
      businessId: string;
      workstationId: string;
      operatorMemberId: string;
      pin: string;
    }) => {
      setError(null);
      const res = await v2Client.closeShift(params);

      if (res.ok) {
        setHasOpenShift(false);
        setShiftId(null);
        setShiftFolio(null);
        setOperatorMemberId(null);
        setOperatorName(null);
        setSessionToken(null);
        setHasValidSession(false);

        try {
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
        } catch {}

        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("cash_control_session_updated"));
        }

        await refreshStatus(params.businessId, params.workstationId, null);
      } else {
        setError(res.message);
      }

      return res;
    },
    [refreshStatus],
  );

  const clearSession = useCallback(() => {
    setSessionToken(null);
    setOperatorMemberId(null);
    setOperatorName(null);
    setHasValidSession(false);
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {}
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("cash_control_session_updated"));
    }
  }, []);

  return (
    <TerminalSessionContext.Provider
      value={{
        businessId: effectiveBusinessId,
        workstationId: effectiveWorkstationId,
        hasOpenShift,
        shiftId,
        shiftFolio,
        shiftOpenedAt,
        operatorMemberId,
        operatorName,
        sessionToken,
        hasValidSession,
        isLoading,
        error,
        participants,
        openShift,
        joinShift,
        closeShift,
        refreshStatus,
        syncSessionFromStorage,
        clearSession,
      }}
    >
      {children}
    </TerminalSessionContext.Provider>
  );
}

export function useTerminalSession(): TerminalSessionContextType {
  const context = useContext(TerminalSessionContext);
  if (!context) {
    throw new Error(
      "useTerminalSession debe utilizarse dentro de un TerminalSessionProvider",
    );
  }
  return context;
}
