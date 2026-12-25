/**
 * PRUEBA DE INTEGRACIÓN Y VERIFICACIÓN: RESOLUCIÓN Y SINCRONIZACIÓN DE SESIÓN OPERATIVA (E2)
 *
 * Valida que:
 * 1. Un operador puede incorporarse/reingresar a la estación con su PIN (POST /api/v2/shift/join).
 * 2. El token devuelto es válido (GET /api/v2/shift/status -> sessionValid: true).
 * 3. El token permite registrar depósitos (POST /api/v2/operations/customer, type: deposit) -> 200 OK.
 * 4. El token permite registrar retiros (POST /api/v2/operations/customer, type: withdrawal) -> 200 OK.
 * 5. Tras un relevo legítimo, el token anterior es revocado inmediatamente (HTTP 401 OPERATIONAL_SESSION_REVOKED)
 *    y el token nuevo procesa operaciones con total éxito e integridad financiera.
 */

import { POST as customerOperationRoute } from "../../src/app/api/v2/operations/customer/route";
import { POST as joinRoute } from "../../src/app/api/v2/shift/join/route";
import { POST as openRoute } from "../../src/app/api/v2/shift/open/route";
import { GET as statusRoute } from "../../src/app/api/v2/shift/status/route";
import { createOwnerSessionToken } from "../../src/lib/api-v2/server/auth";
import type { CustomerOperationResult, JoinShiftResult } from "../../src/lib/api-v2/types";

function assert(condition: boolean, msg: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runVerification() {
  console.log("================================================================================");
  console.log("CASH-CONTROL V2: VERIFICACIÓN DE CORRECCIÓN DE SESIÓN OPERATIVA (E2)");
  console.log("================================================================================");

  const BIZ_ID = "b9000000-0000-0000-0000-000000000001";
  const OWNER_AUTH = "a9000000-0000-0000-0000-000000000001";
  const WORKSTATION_ID = "ca900000-0000-0000-0000-000000000001";
  const OPERATOR_MEMBER_ID = "ba900000-0000-0000-0000-000000000001"; // PIN 0000
  const OPERATOR_PIN = "0000";

  const CASH_RESOURCE_ID = "cc900000-0000-0000-0000-000000000001"; // CAJA-CONCURRENCY
  const BANK_RESOURCE_ID = "cc900000-0000-0000-0000-000000000002"; // BANCO-CONCURRENCY

  const ownerToken = createOwnerSessionToken({
    ownerUserId: OWNER_AUTH,
    businessId: BIZ_ID,
  });

  const authHeaders = {
    "Content-Type": "application/json",
    cookie: `cash_control_owner_session=${ownerToken}`,
    authorization: `Bearer ${ownerToken}`,
  };

  // 0. Asegurar que haya un turno abierto para incorporarse
  console.log("\n0. Verificando/abriendo turno operativo...");
  await openRoute(
    new Request("http://localhost:3000/api/v2/shift/open", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        operatorMemberId: OPERATOR_MEMBER_ID,
        pin: OPERATOR_PIN,
        folio: `VERIF-OPEN-${Date.now()}`,
      }),
    })
  );

  // 1. Incorporarse/Activar operador en el turno abierto
  console.log("\n1. Incorporando operador en la estación de trabajo (joinShift)...");
  const joinReq = new Request("http://localhost:3000/api/v2/shift/join", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      operatorMemberId: OPERATOR_MEMBER_ID,
      pin: OPERATOR_PIN,
    }),
  });

  const joinRes = await joinRoute(joinReq);
  const joinJson = (await joinRes.json()) as { ok: boolean; data: JoinShiftResult; message?: string };
  assert(joinRes.status === 200, `joinShift status esperado 200, recibido ${joinRes.status}: ${joinJson.message}`);
  assert(joinJson.ok === true, "joinShift falló");
  const sessionToken1 = joinJson.data.session_token;
  assert(typeof sessionToken1 === "string" && sessionToken1.length > 30, "Token 1 inválido");
  console.log(`   OK -> Token 1 emitido: ${sessionToken1.slice(0, 12)}...`);

  // 2. Verificar que statusRoute reconoce el nuevo token como válido
  console.log("\n2. Validando estado del Token 1 con statusRoute...");
  const statusReq1 = new Request(
    `http://localhost:3000/api/v2/shift/status?businessId=${BIZ_ID}&workstationId=${WORKSTATION_ID}`,
    {
      method: "GET",
      headers: {
        "x-terminal-session": sessionToken1,
      },
    },
  );

  const statusRes1 = await statusRoute(statusReq1);
  const statusJson1 = (await statusRes1.json()) as { ok: boolean; data: { hasOpenShift: boolean; sessionValid: boolean } };
  assert(statusRes1.status === 200, "statusRoute falló");
  assert(statusJson1.data.hasOpenShift === true, "Debe haber turno abierto");
  assert(statusJson1.data.sessionValid === true, "El Token 1 debe ser sessionValid: true");
  console.log("   OK -> Status confirma: hasOpenShift=true, sessionValid=true");

  // 3. Registrar un depósito con Token 1
  console.log("\n3. Registrando depósito de cliente con Token 1...");
  const depIdemKey = `dep-verif-${Date.now()}`;
  const depReq = new Request("http://localhost:3000/api/v2/operations/customer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-terminal-session": sessionToken1,
    },
    body: JSON.stringify({
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: depIdemKey,
      type: "deposit",
      amountCents: 150000, // $1,500.00
      sourceResourceId: CASH_RESOURCE_ID,
      destinationResourceId: BANK_RESOURCE_ID,
      senderName: "Cliente Depósito Test",
      receiverName: "Beneficiario Cuenta 1234",
      sessionToken: sessionToken1,
      operatorMemberId: OPERATOR_MEMBER_ID,
    }),
  });

  const depRes = await customerOperationRoute(depReq);
  const depJson = (await depRes.json()) as { ok: boolean; data: CustomerOperationResult; message?: string };
  assert(depRes.status === 200, `Depósito falló con código ${depRes.status}: ${depJson.message}`);
  assert(depJson.ok === true, "Depósito ok debe ser true");
  assert(depJson.data.success === true, "Depósito debe tener success=true");
  console.log(`   OK -> Depósito procesado exitosamente. Folio: ${depJson.data.folio}, Total: $${depJson.data.total_cents / 100}`);

  // 4. Registrar un retiro con Token 1
  console.log("\n4. Registrando retiro de cliente con Token 1...");
  const witIdemKey = `wit-verif-${Date.now()}`;
  const witReq = new Request("http://localhost:3000/api/v2/operations/customer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-terminal-session": sessionToken1,
    },
    body: JSON.stringify({
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: witIdemKey,
      type: "withdrawal",
      amountCents: 80000, // $800.00
      sourceResourceId: BANK_RESOURCE_ID,
      destinationResourceId: CASH_RESOURCE_ID,
      senderName: "Cliente Retiro Test",
      receiverName: "Cliente Retiro Test",
      sessionToken: sessionToken1,
      operatorMemberId: OPERATOR_MEMBER_ID,
    }),
  });

  const witRes = await customerOperationRoute(witReq);
  const witJson = (await witRes.json()) as { ok: boolean; data: CustomerOperationResult; message?: string };
  assert(witRes.status === 200, `Retiro falló con código ${witRes.status}: ${witJson.message}`);
  assert(witJson.ok === true, "Retiro ok debe ser true");
  assert(witJson.data.success === true, "Retiro debe tener success=true");
  console.log(`   OK -> Retiro procesado exitosamente. Folio: ${witJson.data.folio}, Total: $${witJson.data.total_cents / 100}`);

  // 5. Simular nuevo relevo (handover) y verificar que el token anterior se revoca y el nuevo opera
  console.log("\n5. Simulando relevo/reingreso (joinShift) para emitir Token 2...");
  const joinReq2 = new Request("http://localhost:3000/api/v2/shift/join", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      operatorMemberId: OPERATOR_MEMBER_ID,
      pin: OPERATOR_PIN,
    }),
  });

  const joinRes2 = await joinRoute(joinReq2);
  const joinJson2 = (await joinRes2.json()) as { ok: boolean; data: JoinShiftResult };
  assert(joinRes2.status === 200, "joinShift 2 falló");
  const sessionToken2 = joinJson2.data.session_token;
  console.log(`   OK -> Token 2 emitido: ${sessionToken2.slice(0, 12)}...`);

  // Intentar usar Token 1 (ahora revocado por CASHIER_HANDOVER)
  console.log("\n6. Verificando que Token 1 fue revocado...");
  const revokedDepReq = new Request("http://localhost:3000/api/v2/operations/customer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-terminal-session": sessionToken1,
    },
    body: JSON.stringify({
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: `dep-revoked-${Date.now()}`,
      type: "deposit",
      amountCents: 10000,
      sourceResourceId: CASH_RESOURCE_ID,
      destinationResourceId: BANK_RESOURCE_ID,
      senderName: "Cliente Depósito Test",
      receiverName: "Beneficiario Cuenta 1234",
      sessionToken: sessionToken1,
      operatorMemberId: OPERATOR_MEMBER_ID,
    }),
  });

  const revokedDepRes = await customerOperationRoute(revokedDepReq);
  const revokedDepJson = (await revokedDepRes.json()) as { ok: boolean; code?: string; message?: string };
  assert(revokedDepRes.status === 401, `Se esperaba 401 para token revocado, recibido ${revokedDepRes.status}`);
  assert(revokedDepJson.code === "OPERATIONAL_SESSION_REVOKED", `Código esperado OPERATIONAL_SESSION_REVOKED, recibido ${revokedDepJson.code}`);
  console.log(`   OK -> Token 1 rechazado correctamente con 401: ${revokedDepJson.message}`);

  // Usar Token 2 (nuevo y activo)
  console.log("\n7. Registrando operación con Token 2 (nuevo y sincronizado)...");
  const activeDepReq = new Request("http://localhost:3000/api/v2/operations/customer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-terminal-session": sessionToken2,
    },
    body: JSON.stringify({
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: `dep-active-${Date.now()}`,
      type: "deposit",
      amountCents: 50000,
      sourceResourceId: CASH_RESOURCE_ID,
      destinationResourceId: BANK_RESOURCE_ID,
      senderName: "Cliente Depósito Test 2",
      receiverName: "Beneficiario Cuenta 5678",
      sessionToken: sessionToken2,
      operatorMemberId: OPERATOR_MEMBER_ID,
    }),
  });

  const activeDepRes = await customerOperationRoute(activeDepReq);
  const activeDepJson = (await activeDepRes.json()) as { ok: boolean; data: CustomerOperationResult };
  assert(activeDepRes.status === 200, "Depósito con Token 2 debe responder 200");
  assert(activeDepJson.ok === true, "Depósito con Token 2 debe ser exitoso");
  console.log(`   OK -> Operación confirmada con Token 2. Folio: ${activeDepJson.data.folio}`);

  console.log("\n================================================================================");
  console.log("¡TODAS LAS PRUEBAS DE VERIFICACIÓN PASARON SATISFACTORIAMENTE (100%)!");
  console.log("================================================================================");
}

runVerification().catch((err) => {
  console.error("FATAL EN PRUEBA DE VERIFICACIÓN:", err);
  process.exit(1);
});
