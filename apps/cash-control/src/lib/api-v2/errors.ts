import type { V2ApiError, V2ErrorCode } from "./types";

const ERROR_MAPPINGS: Record<
  string,
  { code: V2ErrorCode; userMessage: string }
> = {
  BUSINESS_NOT_FOUND: {
    code: "BUSINESS_NOT_FOUND",
    userMessage: "La empresa especificada no existe en el sistema.",
  },
  FORBIDDEN_BUSINESS_ACCESS: {
    code: "FORBIDDEN_BUSINESS_ACCESS",
    userMessage: "No tienes autorización sobre esta empresa.",
  },
  INVALID_OPERATOR_PIN: {
    code: "INVALID_OPERATOR_PIN",
    userMessage: "PIN de operador incorrecto o usuario inactivo.",
  },
  WORKSTATION_INACTIVE: {
    code: "WORKSTATION_INACTIVE",
    userMessage: "La estación de trabajo está inactiva o no existe.",
  },
  WORKSTATION_ALREADY_HAS_OPEN_SHIFT: {
    code: "WORKSTATION_ALREADY_HAS_OPEN_SHIFT",
    userMessage: "La estación ya cuenta con un turno abierto actualmente.",
  },
  NO_OPEN_SHIFT: {
    code: "NO_OPEN_SHIFT",
    userMessage: "No hay ningún turno abierto en esta estación de trabajo.",
  },
  NO_ACTIVE_SHIFT: {
    code: "NO_ACTIVE_SHIFT",
    userMessage: "No hay un turno activo en la estación.",
  },
  OPERATIONAL_SESSION_EXPIRED: {
    code: "OPERATIONAL_SESSION_EXPIRED",
    userMessage:
      "Tu sesión operativa de terminal ha expirado. Ingresa tu PIN para continuar.",
  },
  OPERATIONAL_SESSION_REVOKED: {
    code: "OPERATIONAL_SESSION_REVOKED",
    userMessage:
      "La sesión operativa fue revocada por cambio de cajero o cierre de turno.",
  },
  INVALID_OR_REVOKED_OPERATIONAL_SESSION: {
    code: "OPERATIONAL_SESSION_REVOKED",
    userMessage:
      "La sesión operativa no es válida, ha expirado o fue revocada en esta estación.",
  },
  IDEMPOTENCY_CONFLICT: {
    code: "IDEMPOTENCY_CONFLICT",
    userMessage:
      "Conflicto de idempotencia: los parámetros de la solicitud no coinciden con la clave enviada.",
  },
  CONCURRENT_OPERATION_IN_PROGRESS: {
    code: "CONCURRENT_OPERATION_IN_PROGRESS",
    userMessage:
      "Hay otra operación procesándose concurrentemente con la misma clave. Intenta de nuevo.",
  },
  INSUFFICIENT_FUNDS: {
    code: "INSUFFICIENT_FUNDS",
    userMessage:
      "Saldo insuficiente en la caja o recurso para realizar esta operación.",
  },
  SUPERVISOR_APPROVAL_REQUIRED: {
    code: "SUPERVISOR_APPROVAL_REQUIRED",
    userMessage: "Esta operación requiere autorización de un supervisor.",
  },
  RESOURCE_NOT_FOUND: {
    code: "RESOURCE_NOT_FOUND",
    userMessage: "El recurso de tesorería especificado no existe.",
  },
  RESOURCE_INACTIVE: {
    code: "RESOURCE_INACTIVE",
    userMessage: "El recurso de tesorería se encuentra inactivo.",
  },
  OWNER_EXCLUSIVE: {
    code: "OWNER_EXCLUSIVE",
    userMessage:
      "Las aportaciones de capital y retiros de utilidades son exclusivas del Dueño o Co-Dueño.",
  },
  OPERATOR_NOT_ACTIVE: {
    code: "OPERATOR_NOT_ACTIVE",
    userMessage:
      "Activa tu participación en el turno actual para registrar movimientos de fondos.",
  },
  INVALID_TRANSFER_RESOURCES: {
    code: "INVALID_TRANSFER_RESOURCES",
    userMessage:
      "El traslado interno requiere recursos de origen y destino distintos.",
  },
  ORIGIN_REQUIRED: {
    code: "ORIGIN_REQUIRED",
    userMessage: "Esta categoría requiere especificar el recurso de origen.",
  },
  DESTINATION_REQUIRED: {
    code: "DESTINATION_REQUIRED",
    userMessage: "Esta categoría requiere especificar el recurso de destino.",
  },
  INVALID_AMOUNT: {
    code: "INVALID_AMOUNT",
    userMessage: "El monto debe ser un entero positivo mayor a cero.",
  },
  NO_COMMISSION_RULE_FOR_AMOUNT: {
    code: "NO_COMMISSION_RULE_FOR_AMOUNT",
    userMessage:
      "No existe una regla de comisión configurada para este monto. Solicita al dueño agregar el rango correspondiente.",
  },
  SUPERVISOR_REQUIRED_FOR_CORRECTION: {
    code: "SUPERVISOR_REQUIRED_FOR_CORRECTION",
    userMessage:
      "Las correcciones de operaciones exigen autorización de un supervisor o dueño.",
  },
  INVALID_SUPERVISOR_PIN: {
    code: "INVALID_SUPERVISOR_PIN",
    userMessage: "PIN de supervisor inválido o no autorizado.",
  },
  ORIGINAL_OPERATION_NOT_FOUND: {
    code: "ORIGINAL_OPERATION_NOT_FOUND",
    userMessage:
      "La operación original a corregir no existe o no pertenece a esta empresa.",
  },
  ORIGINAL_NOT_COMPLETED: {
    code: "ORIGINAL_NOT_COMPLETED",
    userMessage: "Solo se pueden corregir operaciones en estado completado.",
  },
  ALREADY_CORRECTED: {
    code: "ALREADY_CORRECTED",
    userMessage: "Esta operación ya ha sido corregida previamente.",
  },
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: {
    code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC",
    userMessage:
      "La clave de idempotencia ya fue utilizada para un tipo de operación distinto.",
  },
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: {
    code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD",
    userMessage:
      "Conflicto de idempotencia: los parámetros no coinciden con el registro original.",
  },
  CONCURRENT_REQUEST_PROCESSING: {
    code: "CONCURRENT_OPERATION_IN_PROGRESS",
    userMessage:
      "Hay otra transacción procesando esta misma clave de idempotencia actualmente.",
  },
  INVALID_OPERATOR_CREDENTIALS: {
    code: "INVALID_OPERATOR_CREDENTIALS",
    userMessage: "PIN de operador incorrecto o miembro inactivo.",
  },
  AUTH_REQUIRED: {
    code: "AUTH_REQUIRED",
    userMessage:
      "Se requiere autenticación mediante token de terminal o credenciales de operador.",
  },
  uq_shifts_business_folio: {
    code: "VALIDATION_ERROR",
    userMessage: "El folio de turno especificado ya existe en el negocio.",
  },
  SUSPENSE_ACCOUNT_NOT_FOUND: {
    code: "SUSPENSE_ACCOUNT_NOT_FOUND",
    userMessage:
      "Cuenta contable de suspenso y discrepancias (CUSTODY_DISCREPANCY_SUSPENSE) no configurada.",
  },
  INCIDENCE_NOT_FOUND: {
    code: "INCIDENCE_NOT_FOUND",
    userMessage: "La incidencia especificada no existe en este negocio.",
  },
  INCIDENCE_ALREADY_RESOLVED: {
    code: "INCIDENCE_ALREADY_RESOLVED",
    userMessage: "La incidencia ya se encuentra totalmente resuelta.",
  },
  OVER_RESOLUTION: {
    code: "OVER_RESOLUTION",
    userMessage:
      "El monto a resolver supera el saldo no resuelto de la incidencia.",
  },
  BANK_HAS_HISTORY: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Esta cuenta bancaria ya tiene saldo, movimientos o cortes registrados y no puede eliminarse por auditoría. Puedes desactivarla en su lugar.",
  },
  SHIFT_OPEN_BLOCK: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Un banco no puede ser desactivado mientras exista un turno abierto.",
  },
  RESOURCE_UNDER_AUDIT: {
    code: "VALIDATION_ERROR",
    userMessage:
      "No se puede modificar el estado de una cuenta mientras está bajo auditoría de corte.",
  },
  LINKED_OPERATION_REQUIRED: {
    code: "VALIDATION_ERROR",
    userMessage: "Debes seleccionar la operación que explica esta incidencia.",
  },
  LINKED_OPERATION_NOT_FOUND: {
    code: "VALIDATION_ERROR",
    userMessage:
      "No se encontró el asiento contable de la operación seleccionada.",
  },
  DIRECTION_MISMATCH: {
    code: "VALIDATION_ERROR",
    userMessage:
      "El tipo de resolución elegido no corresponde a la dirección (faltante/sobrante) de esta incidencia.",
  },
  EMAIL_ALREADY_IN_USE: {
    code: "VALIDATION_ERROR",
    userMessage: "Ese correo electrónico ya está registrado en el sistema.",
  },
  CANNOT_MODIFY_OWNER: {
    code: "FORBIDDEN_BUSINESS_ACCESS",
    userMessage: "Solo el Dueño titular puede modificar su propio perfil.",
  },
  OWNER_CANNOT_BE_SUSPENDED: {
    code: "VALIDATION_ERROR",
    userMessage: "El Dueño titular no puede ser suspendido ni desactivado.",
  },
  MEMBER_IS_SHIFT_RESPONSIBLE: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Este usuario es el responsable del turno abierto; debe transferir el turno o cerrar corte antes de suspenderlo.",
  },
  MEMBER_NOT_FOUND: {
    code: "VALIDATION_ERROR",
    userMessage: "El usuario especificado no existe en esta empresa.",
  },
  DUPLICATE_BANK_REFERENCE: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Ya existe otro retiro registrado con esta referencia bancaria en el banco seleccionado.",
  },
  OPERATION_NOT_PENDING: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Este retiro ya fue entregado o ya no se encuentra en estado pendiente.",
  },
  COMMISSION_RANGE_OVERLAP: {
    code: "VALIDATION_ERROR",
    userMessage:
      "El rango de montos se traslapa con otra regla de comisión activa.",
  },
  COMMISSION_RULE_NOT_FOUND: {
    code: "VALIDATION_ERROR",
    userMessage: "La regla de comisión indicada no existe.",
  },
  RULE_HAS_HISTORY: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Esta regla de comisión ya fue aplicada en operaciones y no puede modificarse ni eliminarse por auditoría.",
  },
  IDEMPOTENCY_KEY_REQUIRED: {
    code: "VALIDATION_ERROR",
    userMessage:
      "No se generó la clave de idempotencia del corte. Intenta confirmar nuevamente.",
  },
  chk_treasury_resources_cash_non_negative: {
    code: "INSUFFICIENT_FUNDS",
    userMessage:
      "El ajuste contable dejaría la caja física con saldo negativo, lo cual no está permitido para efectivo.",
  },
  chk_cut_cash_counts_difference_consistency: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Inconsistencia interna al calcular la diferencia de efectivo del corte. Recarga la página e inténtalo de nuevo.",
  },
  chk_bank_audits_difference_consistency: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Inconsistencia interna al calcular la diferencia bancaria del corte. Recarga la página e inténtalo de nuevo.",
  },
  uq_cut_cash_counts_cut_resource: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Se envió la caja física duplicada dentro del mismo corte. Recarga la página e inténtalo de nuevo.",
  },
  uq_bank_audits_cut_resource: {
    code: "VALIDATION_ERROR",
    userMessage:
      "Se envió una cuenta bancaria duplicada dentro del mismo corte. Recarga la página e inténtalo de nuevo.",
  },
  SHIFT_CLOSE_FAILED: {
    code: "SHIFT_CLOSE_FAILED",
    userMessage:
      "El corte se registró, pero no se pudo actualizar el cierre del turno en base de datos.",
  },
  VALIDATION_ERROR: {
    code: "VALIDATION_ERROR",
    userMessage: "Los datos enviados no son válidos.",
  },
};

/**
 * Normaliza cualquier error de PostgreSQL, del driver pg o de la red en un objeto V2ApiError estandarizado.
 */
export function normalizeV2Error(error: unknown): V2ApiError {
  if (!error) {
    return {
      ok: false,
      code: "INTERNAL_SERVER_ERROR",
      message: "Ha ocurrido un error inesperado.",
    };
  }

  const rawMessage = error instanceof Error ? error.message : String(error);

  // Buscar coincidencia con prefijos de error SQL conocidos (ej. 'INVALID_OPERATOR_PIN: ...')
  for (const [key, mapping] of Object.entries(ERROR_MAPPINGS)) {
    if (rawMessage.includes(key)) {
      const prefixToken = `${key}:`;
      const idx = rawMessage.indexOf(prefixToken);
      const specificDetail =
        idx >= 0 ? rawMessage.slice(idx + prefixToken.length).trim() : "";

      const preserveSpecificDetail =
        key === "VALIDATION_ERROR" ||
        key === "BANK_HAS_HISTORY" ||
        key === "INSUFFICIENT_FUNDS" ||
        key === "RESOURCE_NOT_FOUND" ||
        key === "RESOURCE_INACTIVE" ||
        key === "SHIFT_CLOSE_FAILED";

      return {
        ok: false,
        code: mapping.code,
        message:
          specificDetail && preserveSpecificDetail
            ? specificDetail
            : mapping.userMessage,
        details: { raw: rawMessage },
      };
    }
  }

  // Errores de conexión local
  if (
    rawMessage.includes("ECONNREFUSED") ||
    rawMessage.includes("ETIMEDOUT") ||
    rawMessage.includes("SASL") ||
    rawMessage.includes("password authentication failed") ||
    rawMessage.includes("LOCAL_DATABASE_UNAVAILABLE")
  ) {
    return {
      ok: false,
      code: "LOCAL_DATABASE_UNAVAILABLE",
      message:
        "No fue posible conectar con la base de datos de pruebas local cash_control_test.",
      details: { raw: rawMessage },
    };
  }

  return {
    ok: false,
    code: "INTERNAL_SERVER_ERROR",
    message: "Error en el servidor al procesar la solicitud.",
    details: { raw: rawMessage },
  };
}
