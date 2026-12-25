/**
 * Cliente TypeScript para Cash-Control v2.
 *
 * Este cliente se ejecuta en el navegador y consume exclusivamente los Route Handlers
 * seguros bajo /api/v2/shift/*.
 *
 * GARANTÍAS DE SEGURIDAD:
 * 1. Nunca contiene claves service_role ni URLs de bases de datos.
 * 2. Valida los parámetros (PIN de 4 dígitos, UUIDs) antes de enviar las solicitudes.
 * 3. Normaliza las respuestas y errores para consumo directo por la interfaz.
 */

import type { CommissionRule } from "@/types/commission";
import type { Operation } from "@/types/operation";
import type { Shift } from "@/types/shift";
import { normalizeV2Error } from "./errors";
import { emitSessionAuthEvent } from "./sessionEvents";
import type {
  AddOperationClarificationParams,
  AddOperationClarificationResult,
  AdministrativeMovementResult,
  AlertSettingsData,
  BusinessGeneralSettingsData,
  BusinessMemberItem,
  CapitalMonitorData,
  CloseShiftParams,
  CloseShiftResult,
  CorrectOperationParams,
  CorrectOperationResult,
  CreateBankAccountParams,
  CreateBusinessMemberParams,
  CreateCommissionRuleParams,
  CustomerOperationResult,
  DeliverPendingWithdrawalParams,
  DeliverPendingWithdrawalResult,
  EditOtherMovementParams,
  EditOtherMovementResult,
  JoinShiftParams,
  JoinShiftResult,
  OpenShiftParams,
  OpenShiftResult,
  OtherMovementItem,
  OwnerLoginParams,
  OwnerLoginResult,
  OwnerSessionInfo,
  PerformCutParams,
  PerformCutResult,
  ReceiptSettingsData,
  RegisterAdministrativeMovementParams,
  RegisterCustomerOperationParams,
  RegisterOtherMovementParams,
  RegisterOtherMovementResult,
  RegisterPendingWithdrawalParams,
  RegisterPendingWithdrawalResult,
  ReportPeriodPreset,
  ReportsSummaryData,
  ResolveIncidenceParams,
  ResolveIncidenceResult,
  ReverseOtherMovementParams,
  ReverseOtherMovementResult,
  ShiftBankMovementsData,
  ShiftStatusResult,
  TreasuryResourceItem,
  UpdateBankAccountParams,
  UpdateBusinessMemberParams,
  UpdateCommissionRuleParams,
  UpdateOwnCredentialsParams,
  V2AdministrativeMovementItem,
  V2ApiResponse,
  VerifyMemberPinParams,
  VerifyMemberPinResult,
} from "./types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateParams(params: {
  businessId: string;
  workstationId: string;
  operatorMemberId: string;
  pin: string;
}): string | null {
  if (!params.businessId || !UUID_REGEX.test(params.businessId)) {
    return "El identificador de negocio no es válido.";
  }
  if (!params.workstationId || !UUID_REGEX.test(params.workstationId)) {
    return "El identificador de estación no es válido.";
  }
  if (!params.operatorMemberId || !UUID_REGEX.test(params.operatorMemberId)) {
    return "El identificador de operador no es válido.";
  }
  if (!params.pin || !/^\d{4}$/.test(params.pin)) {
    return "El PIN debe tener exactamente 4 dígitos numéricos.";
  }
  return null;
}

const AUTH_EXPIRY_SKIP_PREFIXES = [
  "/api/v2/auth/login",
  "/api/v2/auth/logout",
  "/api/v2/workstation/verify-pin",
];

async function v2Fetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (
    res.status === 401 &&
    !AUTH_EXPIRY_SKIP_PREFIXES.some((prefix) => input.startsWith(prefix))
  ) {
    try {
      const cloned = (await res.clone().json()) as {
        ok?: boolean;
        code?: string;
        message?: string;
      } | null;
      if (cloned && cloned.ok === false) {
        if (
          cloned.code === "OPERATIONAL_SESSION_EXPIRED" ||
          cloned.code === "OPERATIONAL_SESSION_REVOKED" ||
          cloned.code === "AUTH_REQUIRED"
        ) {
          emitSessionAuthEvent({
            kind: "operator_expired",
            code: cloned.code,
            message: cloned.message,
          });
        } else if (cloned.code === "UNAUTHORIZED") {
          emitSessionAuthEvent({
            kind: "owner_expired",
            code: cloned.code,
            message: cloned.message,
          });
        }
      }
    } catch {
      // Si el cuerpo no es JSON, igualmente notificar vencimiento web
      emitSessionAuthEvent({ kind: "owner_expired", code: "UNAUTHORIZED" });
    }
  }
  return res;
}

export const v2Client = {
  /**
   * Apertura de turno con PIN inicial y emisión de token de terminal.
   */
  async openShift(
    params: OpenShiftParams,
  ): Promise<V2ApiResponse<OpenShiftResult>> {
    const validationError = validateParams(params);
    if (validationError) {
      return { ok: false, code: "VALIDATION_ERROR", message: validationError };
    }

    try {
      const res = await v2Fetch("/api/v2/shift/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      const json = (await res.json()) as V2ApiResponse<OpenShiftResult>;
      return json;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Incorporación o relevo de cajero en el turno activo.
   */
  async joinShift(
    params: JoinShiftParams,
  ): Promise<V2ApiResponse<JoinShiftResult>> {
    const validationError = validateParams(params);
    if (validationError) {
      return { ok: false, code: "VALIDATION_ERROR", message: validationError };
    }

    try {
      const res = await v2Fetch("/api/v2/shift/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      const json = (await res.json()) as V2ApiResponse<JoinShiftResult>;
      return json;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Cierre de turno y revocación inmediata de sesiones de terminal.
   */
  async closeShift(
    params: CloseShiftParams,
  ): Promise<V2ApiResponse<CloseShiftResult>> {
    const validationError = validateParams(params);
    if (validationError) {
      return { ok: false, code: "VALIDATION_ERROR", message: validationError };
    }

    try {
      const res = await v2Fetch("/api/v2/shift/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      const json = (await res.json()) as V2ApiResponse<CloseShiftResult>;
      return json;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta el estado actual de turno y estación.
   */
  async getShiftStatus(
    businessId: string,
    workstationId: string,
    sessionToken?: string | null,
  ): Promise<V2ApiResponse<ShiftStatusResult>> {
    try {
      const headers: Record<string, string> = {};
      if (sessionToken) {
        headers["x-terminal-session"] = sessionToken;
      }

      const res = await v2Fetch(
        `/api/v2/shift/status?businessId=${encodeURIComponent(businessId)}&workstationId=${encodeURIComponent(workstationId)}`,
        { method: "GET", headers },
      );

      return (await res.json()) as V2ApiResponse<ShiftStatusResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Registra una operación financiera de cliente (depósito o retiro).
   */
  async registerCustomerOperation(
    params: RegisterCustomerOperationParams,
  ): Promise<V2ApiResponse<CustomerOperationResult>> {
    if (!params.businessId || !UUID_REGEX.test(params.businessId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "businessId debe ser un UUID válido.",
      };
    }
    if (!params.workstationId || !UUID_REGEX.test(params.workstationId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "workstationId debe ser un UUID válido.",
      };
    }
    if (!params.idempotencyKey || !params.idempotencyKey.trim()) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "idempotencyKey no puede estar vacío.",
      };
    }
    if (params.type !== "deposit" && params.type !== "withdrawal") {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "type debe ser 'deposit' o 'withdrawal'.",
      };
    }
    if (typeof params.amountCents !== "number" || params.amountCents <= 0) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "amountCents debe ser un número entero positivo.",
      };
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }

      const res = await v2Fetch("/api/v2/operations/customer", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<CustomerOperationResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Lista los movimientos administrativos registrados en PostgreSQL v2.
   */
  async getAdministrativeMovements(params?: {
    shiftId?: string;
    limit?: number;
  }): Promise<V2ApiResponse<V2AdministrativeMovementItem[]>> {
    try {
      const search = new URLSearchParams();
      if (params?.shiftId) {
        search.set("shiftId", params.shiftId);
      }
      if (params?.limit) {
        search.set("limit", String(params.limit));
      }
      const query = search.toString();
      const res = await v2Fetch(
        `/api/v2/operations/administrative${query ? `?${query}` : ""}`,
        { cache: "no-store" },
      );
      return (await res.json()) as V2ApiResponse<
        V2AdministrativeMovementItem[]
      >;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Registra un movimiento administrativo (traslado interno, gasto, aportación, retiro o ajuste).
   */
  async registerAdministrativeMovement(
    params: RegisterAdministrativeMovementParams,
  ): Promise<V2ApiResponse<AdministrativeMovementResult>> {
    if (params.businessId && !UUID_REGEX.test(params.businessId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "businessId debe ser un UUID válido.",
      };
    }
    if (params.workstationId && !UUID_REGEX.test(params.workstationId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "workstationId debe ser un UUID válido.",
      };
    }
    if (!params.idempotencyKey || !params.idempotencyKey.trim()) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "idempotencyKey no puede estar vacío.",
      };
    }
    if (typeof params.amountCents !== "number" || params.amountCents <= 0) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "amountCents debe ser un número entero positivo.",
      };
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }

      const res = await v2Fetch("/api/v2/operations/administrative", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<AdministrativeMovementResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Lista las operaciones de clientes (depósitos, retiros, retiros pendientes, correcciones y aclaraciones) desde PostgreSQL v2.
   */
  async getOperations(params?: {
    limit?: number;
  }): Promise<V2ApiResponse<Operation[]>> {
    try {
      const search = new URLSearchParams();
      if (params?.limit) {
        search.set("limit", String(params.limit));
      }
      const query = search.toString();
      const res = await v2Fetch(
        `/api/v2/operations${query ? `?${query}` : ""}`,
        {
          cache: "no-store",
        },
      );
      return (await res.json()) as V2ApiResponse<Operation[]>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Registra un retiro pendiente de entrega (Etapa 1 V2: entra al banco y aparta efectivo en caja).
   */
  async registerPendingWithdrawal(
    params: RegisterPendingWithdrawalParams,
  ): Promise<V2ApiResponse<RegisterPendingWithdrawalResult>> {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }
      const res = await v2Fetch("/api/v2/operations/pending-withdrawal", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });
      return (await res.json()) as V2ApiResponse<RegisterPendingWithdrawalResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Entrega un retiro pendiente (Etapa 2 V2: entrega efectivo físico, liquida apartado y reconoce comisión).
   */
  async deliverPendingWithdrawal(
    params: DeliverPendingWithdrawalParams,
  ): Promise<V2ApiResponse<DeliverPendingWithdrawalResult>> {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }
      const res = await v2Fetch(
        "/api/v2/operations/pending-withdrawal/deliver",
        {
          method: "POST",
          headers,
          body: JSON.stringify(params),
        },
      );
      return (await res.json()) as V2ApiResponse<DeliverPendingWithdrawalResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Registra una aclaración operativa inmutable vinculada a una operación de cliente.
   */
  async addOperationClarification(
    params: AddOperationClarificationParams,
  ): Promise<V2ApiResponse<AddOperationClarificationResult>> {
    try {
      const res = await v2Fetch("/api/v2/operations/clarification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return (await res.json()) as V2ApiResponse<AddOperationClarificationResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Registra una corrección de operación con reversión espejo y reemplazo.
   */
  async correctOperation(
    params: CorrectOperationParams,
  ): Promise<V2ApiResponse<CorrectOperationResult>> {
    if (params.businessId && !UUID_REGEX.test(params.businessId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "businessId debe ser un UUID válido.",
      };
    }
    if (params.workstationId && !UUID_REGEX.test(params.workstationId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "workstationId debe ser un UUID válido.",
      };
    }
    if (!params.idempotencyKey || !params.idempotencyKey.trim()) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "idempotencyKey no puede estar vacío.",
      };
    }
    if (
      !params.originalOperationId ||
      !UUID_REGEX.test(params.originalOperationId)
    ) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "originalOperationId debe ser un UUID válido.",
      };
    }
    if (!params.reason || !params.reason.trim()) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "reason no puede estar vacío.",
      };
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }

      const res = await v2Fetch("/api/v2/operations/correction", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<CorrectOperationResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Realiza un corte de turno y conciliación formal de saldos físicos y bancarios.
   */
  async performCut(
    params: PerformCutParams,
  ): Promise<V2ApiResponse<PerformCutResult>> {
    if (!params.businessId || !UUID_REGEX.test(params.businessId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "businessId debe ser un UUID válido.",
      };
    }
    if (!params.workstationId || !UUID_REGEX.test(params.workstationId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "workstationId debe ser un UUID válido.",
      };
    }
    if (!params.idempotencyKey || !params.idempotencyKey.trim()) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "idempotencyKey no puede estar vacío.",
      };
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }

      const res = await v2Fetch("/api/v2/shift/cut", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<PerformCutResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Resuelve una incidencia de faltante, sobrante o discrepancia bancaria.
   */
  async resolveIncidence(
    params: ResolveIncidenceParams,
  ): Promise<V2ApiResponse<ResolveIncidenceResult>> {
    if (params.businessId && !UUID_REGEX.test(params.businessId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "businessId debe ser un UUID válido.",
      };
    }
    if (params.workstationId && !UUID_REGEX.test(params.workstationId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "workstationId debe ser un UUID válido.",
      };
    }
    if (!params.idempotencyKey || !params.idempotencyKey.trim()) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "idempotencyKey no puede estar vacío.",
      };
    }
    if (!params.incidenceId || !UUID_REGEX.test(params.incidenceId)) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "incidenceId debe ser un UUID válido.",
      };
    }
    if (
      typeof params.amountResolvedCents !== "number" ||
      params.amountResolvedCents <= 0
    ) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "amountResolvedCents debe ser un entero positivo.",
      };
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }

      const res = await v2Fetch("/api/v2/shift/incident", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<ResolveIncidenceResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Autenticación del dueño en el servidor con email y password.
   */
  async loginOwner(
    params: OwnerLoginParams,
  ): Promise<V2ApiResponse<OwnerLoginResult>> {
    try {
      const res = await v2Fetch("/api/v2/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<OwnerLoginResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta el estado de sesión activa del dueño.
   */
  async getOwnerSession(): Promise<V2ApiResponse<OwnerSessionInfo | null>> {
    try {
      const res = await v2Fetch("/api/v2/auth/session", {
        method: "GET",
      });

      return (await res.json()) as V2ApiResponse<OwnerSessionInfo | null>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Cierra la sesión activa del dueño en el servidor.
   */
  async logoutOwner(): Promise<V2ApiResponse<{ loggedOut: boolean }>> {
    try {
      const res = await v2Fetch("/api/v2/auth/logout", {
        method: "POST",
      });

      return (await res.json()) as V2ApiResponse<{ loggedOut: boolean }>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta los miembros registrados en la empresa del dueño autenticado.
   */
  async getBusinessMembers(options?: {
    includeInactive?: boolean;
  }): Promise<V2ApiResponse<BusinessMemberItem[]>> {
    try {
      const qs = options?.includeInactive ? "?includeInactive=true" : "";
      const res = await v2Fetch(`/api/v2/business/members${qs}`, {
        method: "GET",
      });

      return (await res.json()) as V2ApiResponse<BusinessMemberItem[]>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Crea un nuevo usuario (Co-Dueño/Administrador o Cajero) en PostgreSQL V2.
   */
  async createBusinessMember(
    params: CreateBusinessMemberParams,
  ): Promise<V2ApiResponse<BusinessMemberItem>> {
    try {
      const res = await v2Fetch("/api/v2/business/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<BusinessMemberItem>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Edita datos, rol, PIN, acceso web o estado de un usuario en PostgreSQL V2.
   */
  async updateBusinessMember(
    memberId: string,
    params: UpdateBusinessMemberParams,
  ): Promise<V2ApiResponse<BusinessMemberItem>> {
    try {
      const res = await v2Fetch(
        `/api/v2/business/members/${encodeURIComponent(memberId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        },
      );

      return (await res.json()) as V2ApiResponse<BusinessMemberItem>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Actualiza correo electrónico, contraseña y/o PIN del dueño o co-dueño autenticado.
   */
  async updateOwnCredentials(
    params: UpdateOwnCredentialsParams,
  ): Promise<V2ApiResponse<{ updated: boolean; email: string }>> {
    try {
      const res = await v2Fetch("/api/v2/auth/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<{
        updated: boolean;
        email: string;
      }>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Valida el PIN de 4 dígitos de un operador contra la función fn_verify_member_pin en PostgreSQL.
   */
  async verifyMemberPin(
    params: VerifyMemberPinParams,
  ): Promise<V2ApiResponse<VerifyMemberPinResult>> {
    try {
      const res = await v2Fetch("/api/v2/workstation/verify-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<VerifyMemberPinResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta los recursos de tesorería (cajas físicas y cuentas bancarias) de la empresa autenticada.
   */
  async getTreasuryResources(options?: {
    includeInactive?: boolean;
  }): Promise<V2ApiResponse<TreasuryResourceItem[]>> {
    try {
      const qs = options?.includeInactive ? "?includeInactive=true" : "";
      const res = await v2Fetch(`/api/v2/treasury/resources${qs}`, {
        method: "GET",
      });

      return (await res.json()) as V2ApiResponse<TreasuryResourceItem[]>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Crea una cuenta bancaria en PostgreSQL V2 (con asiento de capital inicial si saldo > $0).
   */
  async createBankAccount(
    params: CreateBankAccountParams,
  ): Promise<V2ApiResponse<TreasuryResourceItem>> {
    try {
      const res = await v2Fetch("/api/v2/treasury/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });

      return (await res.json()) as V2ApiResponse<TreasuryResourceItem>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Edita nombre, últimos 4 dígitos o estado (activa/inactiva) de una cuenta bancaria V2.
   */
  async updateBankAccount(
    resourceId: string,
    params: UpdateBankAccountParams,
  ): Promise<V2ApiResponse<TreasuryResourceItem>> {
    try {
      const res = await v2Fetch(
        `/api/v2/treasury/resources/${encodeURIComponent(resourceId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        },
      );

      return (await res.json()) as V2ApiResponse<TreasuryResourceItem>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Elimina una cuenta bancaria V2 únicamente si nunca ha tenido movimientos ni saldo.
   */
  async deleteBankAccount(
    resourceId: string,
  ): Promise<V2ApiResponse<{ deleted: boolean; id: string }>> {
    try {
      const res = await v2Fetch(
        `/api/v2/treasury/resources/${encodeURIComponent(resourceId)}`,
        {
          method: "DELETE",
        },
      );

      return (await res.json()) as V2ApiResponse<{
        deleted: boolean;
        id: string;
      }>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta los movimientos bancarios del turno para conciliación de tres fuentes.
   */
  async getShiftBankMovements(
    shiftId: string,
    resourceId: string,
  ): Promise<V2ApiResponse<ShiftBankMovementsData>> {
    try {
      const res = await v2Fetch(
        `/api/v2/shift/bank-movements?shiftId=${encodeURIComponent(shiftId)}&resourceId=${encodeURIComponent(resourceId)}`,
        {
          method: "GET",
        },
      );

      return (await res.json()) as V2ApiResponse<ShiftBankMovementsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta el resumen de ganancias, actividad operativa, incidencias e historial de cortes (Dueño).
   */
  async getReportsSummary(params: {
    preset: ReportPeriodPreset;
    from?: string;
    to?: string;
  }): Promise<V2ApiResponse<ReportsSummaryData>> {
    try {
      const qs = new URLSearchParams({ preset: params.preset });
      if (params.from) qs.set("from", params.from);
      if (params.to) qs.set("to", params.to);

      const res = await v2Fetch(`/api/v2/reports/summary?${qs.toString()}`, {
        method: "GET",
      });

      return (await res.json()) as V2ApiResponse<ReportsSummaryData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Lista las reglas de comisión desde PostgreSQL v2.
   */
  async getCommissionRules(): Promise<V2ApiResponse<CommissionRule[]>> {
    try {
      const res = await v2Fetch("/api/v2/commissions", { cache: "no-store" });
      return (await res.json()) as V2ApiResponse<CommissionRule[]>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Crea una nueva regla de comisión (con soporte atómico de reemplazo) en PostgreSQL v2.
   */
  async createCommissionRule(
    params: CreateCommissionRuleParams,
  ): Promise<V2ApiResponse<CommissionRule>> {
    try {
      const res = await v2Fetch("/api/v2/commissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return (await res.json()) as V2ApiResponse<CommissionRule>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Actualiza o activa/desactiva una regla de comisión en PostgreSQL v2.
   */
  async updateCommissionRule(
    id: string,
    params: UpdateCommissionRuleParams,
  ): Promise<V2ApiResponse<CommissionRule>> {
    try {
      const res = await v2Fetch(
        `/api/v2/commissions/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        },
      );
      return (await res.json()) as V2ApiResponse<CommissionRule>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Elimina una regla de comisión nunca aplicada en PostgreSQL v2.
   */
  async deleteCommissionRule(
    id: string,
  ): Promise<V2ApiResponse<{ success: boolean; deletedId: string }>> {
    try {
      const res = await v2Fetch(
        `/api/v2/commissions/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );
      return (await res.json()) as V2ApiResponse<{
        success: boolean;
        deletedId: string;
      }>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Lista los turnos (abiertos y cerrados con su corte) desde PostgreSQL v2.
   */
  async getShifts(): Promise<V2ApiResponse<Shift[]>> {
    try {
      const res = await v2Fetch("/api/v2/shifts", { cache: "no-store" });
      return (await res.json()) as V2ApiResponse<Shift[]>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta los movimientos del módulo "Otros" (ingresos y egresos sin comisión).
   */
  async getOtherMovements(options?: {
    limit?: number;
    includeReplaced?: boolean;
  }): Promise<V2ApiResponse<OtherMovementItem[]>> {
    try {
      const qs = new URLSearchParams();
      if (options?.limit) qs.set("limit", String(options.limit));
      if (options?.includeReplaced) qs.set("includeReplaced", "true");
      const query = qs.toString();
      const res = await v2Fetch(
        `/api/v2/other-movements${query ? `?${query}` : ""}`,
        { cache: "no-store" },
      );
      return (await res.json()) as V2ApiResponse<OtherMovementItem[]>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Registra un ingreso o egreso sin comisión en el módulo "Otros".
   */
  async registerOtherMovement(
    params: RegisterOtherMovementParams,
  ): Promise<V2ApiResponse<RegisterOtherMovementResult>> {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }
      const res = await v2Fetch("/api/v2/other-movements", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });
      return (await res.json()) as V2ApiResponse<RegisterOtherMovementResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Edita (reversión espejo + reemplazo atómico) un movimiento de "Otros" del turno abierto.
   */
  async editOtherMovement(
    id: string,
    params: EditOtherMovementParams,
  ): Promise<V2ApiResponse<EditOtherMovementResult>> {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }
      const res = await v2Fetch(
        `/api/v2/other-movements/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify(params),
        },
      );
      return (await res.json()) as V2ApiResponse<EditOtherMovementResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Revierte (asiento espejo inverso) un movimiento de "Otros" del turno abierto.
   */
  async reverseOtherMovement(
    id: string,
    params: ReverseOtherMovementParams,
  ): Promise<V2ApiResponse<ReverseOtherMovementResult>> {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (params.sessionToken) {
        headers["x-terminal-session"] = params.sessionToken;
      }
      const res = await v2Fetch(
        `/api/v2/other-movements/${encodeURIComponent(id)}/reverse`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(params),
        },
      );
      return (await res.json()) as V2ApiResponse<ReverseOtherMovementResult>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta la configuración de plantilla de comprobantes del negocio.
   */
  async getReceiptSettings(): Promise<V2ApiResponse<ReceiptSettingsData>> {
    try {
      const res = await v2Fetch("/api/v2/receipts/settings", {
        method: "GET",
      });
      return (await res.json()) as V2ApiResponse<ReceiptSettingsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Guarda la configuración de plantilla de comprobantes del negocio.
   */
  async saveReceiptSettings(
    params: ReceiptSettingsData,
  ): Promise<V2ApiResponse<ReceiptSettingsData>> {
    try {
      const res = await v2Fetch("/api/v2/receipts/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return (await res.json()) as V2ApiResponse<ReceiptSettingsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta los umbrales de alertas financieras guardados del negocio.
   */
  async getAlertSettings(): Promise<V2ApiResponse<AlertSettingsData>> {
    try {
      const res = await v2Fetch("/api/v2/alerts/settings", {
        method: "GET",
      });
      return (await res.json()) as V2ApiResponse<AlertSettingsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Guarda los umbrales de alertas financieras del negocio en PostgreSQL.
   */
  async saveAlertSettings(
    config: NonNullable<AlertSettingsData["config"]>,
  ): Promise<V2ApiResponse<AlertSettingsData>> {
    try {
      const res = await v2Fetch("/api/v2/alerts/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config }),
      });
      return (await res.json()) as V2ApiResponse<AlertSettingsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta la configuración general del negocio desde PostgreSQL.
   */
  async getBusinessSettings(): Promise<
    V2ApiResponse<BusinessGeneralSettingsData>
  > {
    try {
      const res = await v2Fetch("/api/v2/settings", {
        method: "GET",
      });
      return (await res.json()) as V2ApiResponse<BusinessGeneralSettingsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Guarda la configuración general del negocio en PostgreSQL.
   */
  async saveBusinessSettings(
    settings: BusinessGeneralSettingsData["settings"],
  ): Promise<V2ApiResponse<BusinessGeneralSettingsData>> {
    try {
      const res = await v2Fetch("/api/v2/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      return (await res.json()) as V2ApiResponse<BusinessGeneralSettingsData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },

  /**
   * Consulta la evolución cronológica del capital del turno actual (o último cerrado).
   */
  async getCapitalMonitor(): Promise<V2ApiResponse<CapitalMonitorData>> {
    try {
      const res = await v2Fetch("/api/v2/dashboard/capital-monitor", {
        method: "GET",
      });
      return (await res.json()) as V2ApiResponse<CapitalMonitorData>;
    } catch (err) {
      return normalizeV2Error(err);
    }
  },
};
