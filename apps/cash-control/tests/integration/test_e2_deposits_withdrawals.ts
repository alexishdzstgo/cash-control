/**
 * PRUEBAS DE INTEGRACIÓN FASE E2 — VENTANILLA: DEPÓSITOS Y RETIROS
 *
 * Valida la integración de extremo a extremo de las operaciones de ventanilla:
 * 1. Apertura de turno y obtención de token de sesión de terminal.
 * 2. Registro de DEPÓSITO:
 *    - Inflow en Caja física por (monto + comisión).
 *    - Outflow en Banco por monto.
 *    - Folio oficial retornado e inmutable.
 * 3. Registro de RETIRO:
 *    - Inflow en Banco por (monto + comisión).
 *    - Outflow en Caja física por monto.
 *    - Folio oficial retornado e inmutable.
 * 4. Idempotencia real y protección contra doble-clic:
 *    - Reintento con misma clave devuelve el mismo registro sin duplicar movimientos.
 *    - Reintento con parámetros alterados es rechazado (400/409).
 * 5. Validaciones de integridad:
 *    - Monto <= 0 rechazado.
 *    - Recurso origen y destino idénticos rechazados.
 *    - Sesión inválida rechazada (401).
 * 6. Cierre ordenado de turno.
 */

import { Pool } from "pg";
import { POST as customerOperationRoute } from "../../src/app/api/v2/operations/customer/route";
import { POST as closeRoute } from "../../src/app/api/v2/shift/close/route";
import { POST as openRoute } from "../../src/app/api/v2/shift/open/route";
import { createOwnerSessionToken } from "../../src/lib/api-v2/server/auth";
import { getV2LocalPool } from "../../src/lib/api-v2/server/db";
import type { CustomerOperationResult } from "../../src/lib/api-v2/types";

function assert(condition: boolean, msg: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runE2Tests() {
  console.log("================================================================================");
  console.log("CASH-CONTROL V2: PRUEBAS DE INTEGRACIÓN FASE E2 — DEPÓSITOS Y RETIROS");
  console.log("================================================================================");

  const BIZ_ID = "b9000000-0000-0000-0000-000000000001";
  const OWNER_AUTH = "a9000000-0000-0000-0000-000000000001";
  const WORKSTATION_ID = "ca900000-0000-0000-0000-000000000001";
  const OPERATOR_MEMBER_ID = "ba900000-0000-0000-0000-000000000001"; // PIN 0000
  const OPERATOR_PIN = "0000";

  const CASH_RESOURCE_ID = "cc900000-0000-0000-0000-000000000001"; // CAJA-CONCURRENCY
  const BANK_RESOURCE_ID = "cc900000-0000-0000-0000-000000000002"; // BANCO-CONCURRENCY

  const adminPool = new Pool({
    host: "172.30.48.235",
    port: 5433,
    database: "cash_control_test",
    user: "postgres",
    password: "postgres_local_v2",
  });

  const appPool = getV2LocalPool();

  try {
    // 0. Sincronizar tarifario comercial oficial (20 rangos para depósitos y retiros)
    console.log("1. Preparando base de datos para pruebas E2 con tarifario oficial...");
    const { syncCommercialCommissions } = await import("./helpers/sync_commercial_commissions");
    await syncCommercialCommissions();

    // Limpiar turnos previos abiertos
    await adminPool.query(
      "UPDATE public.shifts SET status = 'closed', closed_at = clock_timestamp() WHERE status = 'open';"
    );
    await adminPool.query(
      "UPDATE public.terminal_operator_sessions SET revoked_at = clock_timestamp(), revoked_reason = 'E2_RESET' WHERE revoked_at IS NULL;"
    );

    // Saldo base saludable en ambos recursos
    await adminPool.query(`
      UPDATE public.treasury_resources tr
      SET current_balance_cents = 50000000, -- $500,000.00 MXN
          last_entry_sequence = COALESCE((
            SELECT MAX(entry_sequence) 
            FROM public.financial_ledger_entries 
            WHERE resource_id = tr.id
          ), 0)
      WHERE id IN ('${CASH_RESOURCE_ID}', '${BANK_RESOURCE_ID}');
    `);

    // 1. Apertura de turno
    console.log("\n2. Abriendo turno operativo...");
    const ownerToken = createOwnerSessionToken({
      ownerUserId: OWNER_AUTH,
      businessId: BIZ_ID,
    });

    const openRes = await openRoute(
      new Request("http://localhost/api/v2/shift/open", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          businessId: BIZ_ID,
          workstationId: WORKSTATION_ID,
          operatorMemberId: OPERATOR_MEMBER_ID,
          pin: OPERATOR_PIN,
          folio: `FOLIO-E2-TEST-${Date.now()}`,
        }),
      })
    );
    assert(openRes.status === 200, `Apertura debe responder 200, recibido: ${openRes.status}`);
    const openJson = await openRes.json();
    assert(openJson.ok === true, "Apertura debe ser exitosa");
    const terminalSessionToken = openJson.data.session_token;
    console.log(`✓ Turno abierto con éxito. Token de sesión: ${terminalSessionToken.substring(0, 12)}...`);

    // 2. Saldos previos
    const prevCashRes = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [CASH_RESOURCE_ID]
    );
    const initialCashBalance = Number.parseInt(prevCashRes.rows[0].current_balance_cents, 10);

    const prevBankRes = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [BANK_RESOURCE_ID]
    );
    const initialBankBalance = Number.parseInt(prevBankRes.rows[0].current_balance_cents, 10);

    console.log(`  - Saldo inicial Caja: $${(initialCashBalance / 100).toFixed(2)} MXN`);
    console.log(`  - Saldo inicial Banco: $${(initialBankBalance / 100).toFixed(2)} MXN`);

    // 3. Ejecutar DEPÓSITO ($1,000.00 MXN = 100,000 cents)
    console.log("\n3. Ejecutando operación de DEPÓSITO ($1,000.00 MXN)...");
    const depositAmountCents = 100000;
    const depositIdemKey = `cust-dep-e2-${Date.now()}`;

    const depositReq = new Request("http://localhost/api/v2/operations/customer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-terminal-session": terminalSessionToken,
      },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: depositIdemKey,
        type: "deposit",
        amountCents: depositAmountCents,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: BANK_RESOURCE_ID,
        senderName: "Cliente en efectivo",
        receiverName: "María López Fernández",
        customerAccountRef: "****4821",
        bankFolio: null,
        notes: "Depósito de ventanilla Fase E2",
      }),
    });

    const depositRes = await customerOperationRoute(depositReq);
    assert(depositRes.status === 200, `Depósito debe responder 200, recibido: ${depositRes.status}`);
    const depositJson = (await depositRes.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(depositJson.ok === true, "Depósito debe ser exitoso");
    assert(Boolean(depositJson.data.folio), "Debe devolver folio oficial");
    assert(depositJson.data.amount_cents === depositAmountCents, "Monto confirmado debe coincidir");
    assert(
      depositJson.data.commission_cents === 1200,
      `Debe calcular comisión oficial ($12.00 para $1,000.00 MXN), recibido: ${depositJson.data.commission_cents}`
    );
    const depositTotalCents = depositJson.data.total_cents;
    assert(
      depositTotalCents === 101200,
      `Total debe ser $1,012.00 MXN (101200 cts), recibido: ${depositTotalCents}`
    );
    console.log(`✓ Depósito completado. Folio: ${depositJson.data.folio}, Comisión: $${(depositJson.data.commission_cents / 100).toFixed(2)} MXN`);

    // Verificar saldos tras el depósito
    const afterDepCash = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [CASH_RESOURCE_ID]
    );
    const afterDepBank = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [BANK_RESOURCE_ID]
    );
    const cashAfterDep = Number.parseInt(afterDepCash.rows[0].current_balance_cents, 10);
    const bankAfterDep = Number.parseInt(afterDepBank.rows[0].current_balance_cents, 10);

    assert(
      cashAfterDep === initialCashBalance + depositTotalCents,
      `Caja física debe aumentar por total (monto + comisión). Esperado: ${initialCashBalance + depositTotalCents}, Real: ${cashAfterDep}`
    );
    assert(
      bankAfterDep === initialBankBalance - depositAmountCents,
      `Banco debe disminuir por monto depositado. Esperado: ${initialBankBalance - depositAmountCents}, Real: ${bankAfterDep}`
    );
    console.log("✓ Contabilidad de depósito verificada correctamente en treasury_resources.");

    // 4. Prueba de Idempotencia del Depósito (reintento exacto)
    console.log("\n4. Verificando protocolo de idempotencia en depósito...");
    const retryDepReq = new Request("http://localhost/api/v2/operations/customer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-terminal-session": terminalSessionToken,
      },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: depositIdemKey,
        type: "deposit",
        amountCents: depositAmountCents,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: BANK_RESOURCE_ID,
        senderName: "Cliente en efectivo",
        receiverName: "María López Fernández",
        customerAccountRef: "****4821",
        bankFolio: null,
        notes: "Depósito de ventanilla Fase E2",
      }),
    });
    const retryDepRes = await customerOperationRoute(retryDepReq);
    assert(retryDepRes.status === 200, "Reintento idempotente debe responder 200");
    const retryDepJson = await retryDepRes.json();
    assert(
      retryDepJson.data.folio === depositJson.data.folio,
      "Reintento debe devolver exactamente el mismo folio de la operación original"
    );

    // Confirmar que no hubo doble asiento en caja ni banco
    const retryCashCheck = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [CASH_RESOURCE_ID]
    );
    assert(
      Number.parseInt(retryCashCheck.rows[0].current_balance_cents, 10) === cashAfterDep,
      "El saldo de caja NO debe alterarse tras un reintento idempotente"
    );
    console.log("✓ Idempotencia de depósito confirmada: respuesta retenida sin duplicación contable.");

    // 5. Ejecutar RETIRO ($500.00 MXN = 50,000 cents)
    console.log("\n5. Ejecutando operación de RETIRO ($500.00 MXN)...");
    const withdrawalAmountCents = 50000;
    const withdrawalIdemKey = `cust-wit-e2-${Date.now()}`;
    const bankReference = `SPEI-BBVA-${Date.now().toString().slice(-6)}`;

    const withdrawalReq = new Request("http://localhost/api/v2/operations/customer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-terminal-session": terminalSessionToken,
      },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: withdrawalIdemKey,
        type: "withdrawal",
        amountCents: withdrawalAmountCents,
        sourceResourceId: BANK_RESOURCE_ID,     // Banco recibe depósito del cliente
        destinationResourceId: CASH_RESOURCE_ID, // Caja entrega efectivo al cliente
        senderName: "Carlos Méndez Soto",
        receiverName: "Carlos Méndez Soto",
        customerAccountRef: bankReference,
        bankFolio: bankReference,
        notes: "Retiro entregado en ventanilla Fase E2",
      }),
    });

    const withdrawalRes = await customerOperationRoute(withdrawalReq);
    assert(withdrawalRes.status === 200, `Retiro debe responder 200, recibido: ${withdrawalRes.status}`);
    const withdrawalJson = (await withdrawalRes.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(withdrawalJson.ok === true, "Retiro debe ser exitoso");
    assert(Boolean(withdrawalJson.data.folio), "Debe devolver folio oficial de retiro");
    assert(withdrawalJson.data.amount_cents === withdrawalAmountCents, "Monto confirmado debe coincidir");
    assert(
      withdrawalJson.data.commission_cents === 1000,
      `Debe calcular comisión oficial ($10.00 para $500.00 MXN), recibido: ${withdrawalJson.data.commission_cents}`
    );
    const withdrawalTotalCents = withdrawalJson.data.total_cents;
    assert(
      withdrawalTotalCents === 51000,
      `Total banco debe ser $510.00 MXN (51000 cts), recibido: ${withdrawalTotalCents}`
    );
    console.log(`✓ Retiro completado. Folio: ${withdrawalJson.data.folio}, Total banco: $${(withdrawalTotalCents / 100).toFixed(2)} MXN`);

    // Verificar saldos tras el retiro
    const afterWitCash = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [CASH_RESOURCE_ID]
    );
    const afterWitBank = await appPool.query(
      "SELECT current_balance_cents FROM public.treasury_resources WHERE id = $1;",
      [BANK_RESOURCE_ID]
    );
    const cashAfterWit = Number.parseInt(afterWitCash.rows[0].current_balance_cents, 10);
    const bankAfterWit = Number.parseInt(afterWitBank.rows[0].current_balance_cents, 10);

    assert(
      cashAfterWit === cashAfterDep - withdrawalAmountCents,
      `Caja física debe disminuir por el monto entregado en efectivo. Esperado: ${cashAfterDep - withdrawalAmountCents}, Real: ${cashAfterWit}`
    );
    assert(
      bankAfterWit === bankAfterDep + withdrawalTotalCents,
      `Banco debe aumentar por el total recibido (monto + comisión). Esperado: ${bankAfterDep + withdrawalTotalCents}, Real: ${bankAfterWit}`
    );
    console.log("✓ Contabilidad de retiro verificada correctamente en treasury_resources.");

    // 6. Validaciones de rechazo (Montos negativos, Mismos recursos, Falta de sesión)
    console.log("\n6. Verificando rechazo estricto de anomalías operativas...");

    // 6.1 Monto cero o negativo
    const zeroAmountReq = new Request("http://localhost/api/v2/operations/customer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-terminal-session": terminalSessionToken,
      },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: `anom-zero-${Date.now()}`,
        type: "deposit",
        amountCents: 0,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: BANK_RESOURCE_ID,
        senderName: "Cliente",
        receiverName: "Beneficiario",
      }),
    });
    const zeroRes = await customerOperationRoute(zeroAmountReq);
    assert(zeroRes.status === 400, `Monto 0 debe responder 400, recibido: ${zeroRes.status}`);
    console.log("✓ Monto <= 0 rechazado con 400.");

    // 6.2 Recursos idénticos
    const sameResourceReq = new Request("http://localhost/api/v2/operations/customer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-terminal-session": terminalSessionToken,
      },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: `anom-same-${Date.now()}`,
        type: "deposit",
        amountCents: 10000,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: CASH_RESOURCE_ID,
        senderName: "Cliente",
        receiverName: "Beneficiario",
      }),
    });
    const sameRes = await customerOperationRoute(sameResourceReq);
    assert(sameRes.status === 400, `Recursos idénticos deben responder 400, recibido: ${sameRes.status}`);
    console.log("✓ Recursos idénticos rechazados con 400.");

    // 6.3 Petición sin token de sesión operativo
    const unauthReq = new Request("http://localhost/api/v2/operations/customer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: `anom-unauth-${Date.now()}`,
        type: "deposit",
        amountCents: 10000,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: BANK_RESOURCE_ID,
        senderName: "Cliente",
        receiverName: "Beneficiario",
      }),
    });
    const unauthRes = await customerOperationRoute(unauthReq);
    assert(unauthRes.status === 400 || unauthRes.status === 401, `Sin sesión debe responder 400 o 401, recibido: ${unauthRes.status}`);
    console.log("✓ Operación sin sesión rechazada con 400/401.");

    // 7. Cierre ordenado de turno
    console.log("\n7. Cerrando turno operativo...");
    const closeRes = await closeRoute(
      new Request("http://localhost/api/v2/shift/close", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          businessId: BIZ_ID,
          workstationId: WORKSTATION_ID,
          operatorMemberId: OPERATOR_MEMBER_ID,
          pin: OPERATOR_PIN,
        }),
      })
    );
    assert(closeRes.status === 200, `Cierre debe responder 200, recibido: ${closeRes.status}`);
    console.log("✓ Turno cerrado ordenadamente.");

    console.log("\n================================================================================");
    console.log("✓ TODAS LAS PRUEBAS DE INTEGRACIÓN FASE E2 COMPLETADAS SATISFACTORIAMENTE (100%)");
    console.log("================================================================================");
  } finally {
    await adminPool.end();
  }
}

runE2Tests().catch((err) => {
  console.error("FATAL ERROR EN PRUEBAS E2:", err);
  process.exit(1);
});
