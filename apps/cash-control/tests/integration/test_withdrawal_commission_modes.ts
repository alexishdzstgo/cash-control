import assert from "node:assert";
import { Pool } from "pg";
import { POST as customerOperationRoute } from "../../src/app/api/v2/operations/customer/route";
import { POST as openShiftRoute } from "../../src/app/api/v2/shift/open/route";
import { POST as closeShiftRoute } from "../../src/app/api/v2/shift/close/route";
import { createOwnerSessionToken } from "../../src/lib/api-v2/server/auth";
import { getV2LocalPool } from "../../src/lib/api-v2/server/db";
import type { CustomerOperationResult } from "../../src/lib/api-v2/types";

const BIZ_ID = "b9000000-0000-0000-0000-000000000001";
const WORKSTATION_ID = "ca900000-0000-0000-0000-000000000001";
const OWNER_AUTH = "a9000000-0000-0000-0000-000000000001";
const OPERATOR_MEMBER_ID = "ba900000-0000-0000-0000-000000000001";
const OPERATOR_PIN = "0000";
const CASH_RESOURCE_ID = "cc900000-0000-0000-0000-000000000001"; // CAJA-FISICA
const BANK_RESOURCE_ID = "cc900000-0000-0000-0000-000000000002"; // BANCO

async function runWithdrawalCommissionModesTest() {
  console.log("=".repeat(80));
  console.log("CASH-CONTROL V2: PRUEBAS DE INTEGRACIÓN DE MODOS DE COMISIÓN EN RETIROS");
  console.log("  - deposited: Banco +$510, Caja -$500, Rev +$10");
  console.log("  - cash:      Banco +$500, Caja -$490, Rev +$10");
  console.log("  - deducted:  Banco +$500, Caja -$490, Rev +$10");
  console.log("=".repeat(80));

  const adminPool = new Pool({
    host: "172.30.48.235",
    port: 5433,
    database: "cash_control_test",
    user: "postgres",
    password: "postgres_local_v2",
  });

  const appPool = getV2LocalPool();

  try {
    // 1. Sincronizar tarifario comercial oficial
    console.log("1. Sincronizando tarifario comercial...");
    const { syncCommercialCommissions } = await import("./helpers/sync_commercial_commissions");
    await syncCommercialCommissions();

    // 2. Preparar sesión operativa y saldos iniciales conocidos ($100,000 MXN en cada recurso)
    console.log("\n2. Preparando turno operativo y saldos iniciales...");
    await adminPool.query("UPDATE public.shifts SET status = 'closed', closed_at = clock_timestamp() WHERE status = 'open';");
    await adminPool.query("UPDATE public.terminal_operator_sessions SET revoked_at = clock_timestamp(), revoked_reason = 'TEST_COMM_MODES' WHERE revoked_at IS NULL;");
    await adminPool.query(`
      UPDATE public.treasury_resources
      SET current_balance_cents = 10000000
      WHERE id IN ('${CASH_RESOURCE_ID}', '${BANK_RESOURCE_ID}');
    `);

    const ownerToken = createOwnerSessionToken({ ownerUserId: OWNER_AUTH, businessId: BIZ_ID });
    const openReq = new Request("http://localhost:3000/api/v2/shift/open", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        operatorMemberId: OPERATOR_MEMBER_ID,
        pin: OPERATOR_PIN,
        folio: `FOLIO-MODES-${Date.now()}`,
      }),
    });

    const openRes = await openShiftRoute(openReq);
    assert(openRes.status === 200, `Abrir turno debe responder 200, recibido: ${openRes.status}`);
    const openData = (await openRes.json()) as { ok: boolean; data: { session_token: string; shift_id: string } };
    assert(openData.ok === true, "Apertura de turno debe ser exitosa");
    const terminalToken = openData.data.session_token;
    console.log(`   ✓ Turno abierto: ${openData.data.shift_id}`);

    // Helper para crear requests con nuevo body stream
    function makeOpRequest(payload: object): Request {
      return new Request("http://localhost:3000/api/v2/operations/customer", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-terminal-session": terminalToken },
        body: JSON.stringify(payload),
      });
    }

    // Helper para consultar saldos actuales de Caja y Banco
    async function getBalances(): Promise<{ cash: number; bank: number }> {
      const res = await adminPool.query(`
        SELECT id, current_balance_cents
        FROM public.treasury_resources
        WHERE id IN ('${CASH_RESOURCE_ID}', '${BANK_RESOURCE_ID}');
      `);
      const map = new Map<string, number>(res.rows.map((r) => [r.id, Number(r.current_balance_cents)]));
      return {
        cash: map.get(CASH_RESOURCE_ID) || 0,
        bank: map.get(BANK_RESOURCE_ID) || 0,
      };
    }

    // Helper para verificar balance contable del journal entry
    async function assertJournalBalanced(journalEntryId: string) {
      const res = await adminPool.query(
        "SELECT public.fn_validate_journal_balance($1::uuid) as is_valid;",
        [journalEntryId],
      );
      assert(res.rows[0].is_valid === true, `El asiento contable ${journalEntryId} no pasó la validación canónica de balance.`);
    }

    // -------------------------------------------------------------------------
    // TEST 1: Retiro de $500.00 en modo "deposited"
    // -------------------------------------------------------------------------
    console.log("\n3. TEST 1: Retiro $500.00 en modo 'deposited' (comisión $10.00 en banco)");
    const balBefore1 = await getBalances();
    const idemKey1 = `test-wit-deposited-${Date.now()}`;
    const payload1 = {
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: idemKey1,
      type: "withdrawal",
      amountCents: 50000, // $500.00
      sourceResourceId: BANK_RESOURCE_ID,
      destinationResourceId: CASH_RESOURCE_ID,
      senderName: "Cliente Retiro 1",
      receiverName: "Cliente Retiro 1",
      commissionMode: "deposited",
      customerAccountRef: "REF-DEP-001",
      bankFolio: "FOL-DEP-001",
      notes: "Prueba retiro comisión depositada",
    };

    const res1 = await customerOperationRoute(makeOpRequest(payload1));
    assert(res1.status === 200, `Retiro deposited debe responder 200, recibido: ${res1.status}`);
    const data1 = (await res1.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(data1.ok === true, "Respuesta debe ser ok: true");
    const op1 = data1.data;

    console.log(`   - Folio: ${op1.folio}`);
    console.log(`   - Monto: $${op1.amount_cents / 100}, Comisión: $${op1.commission_cents / 100}, Total: $${op1.total_cents / 100}`);
    console.log(`   - Origen (Banco): ${op1.source_resource.direction} $${op1.source_resource.amount_cents / 100}`);
    console.log(`   - Destino (Caja): ${op1.destination_resource.direction} $${op1.destination_resource.amount_cents / 100}`);

    assert.strictEqual(op1.amount_cents, 50000, "amount_cents debe ser 50000");
    assert.strictEqual(op1.commission_cents, 1000, "commission_cents debe ser 1000");
    assert.strictEqual(op1.total_cents, 51000, "total_cents debe ser 51000");
    assert.strictEqual(op1.source_resource.amount_cents, 51000, "Banco debe recibir total_cents (51000)");
    assert.strictEqual(op1.destination_resource.amount_cents, 50000, "Caja debe entregar amount_cents (50000)");

    const balAfter1 = await getBalances();
    console.log(`   - Cambio Caja: $${(balAfter1.cash - balBefore1.cash) / 100} (esperado -$500.00)`);
    console.log(`   - Cambio Banco: $${(balAfter1.bank - balBefore1.bank) / 100} (esperado +$510.00)`);
    assert.strictEqual(balAfter1.cash - balBefore1.cash, -50000, "Saldo de caja debe disminuir exactamente 50000 céntimos");
    assert.strictEqual(balAfter1.bank - balBefore1.bank, 51000, "Saldo de banco debe aumentar exactamente 51000 céntimos");

    await assertJournalBalanced(op1.journal_entry_id);

    // Idempotencia test 1 con request fresco
    const retryRes1 = await customerOperationRoute(makeOpRequest(payload1));
    assert(retryRes1.status === 200, "Reintento de idempotencia debe responder 200");
    const retryData1 = (await retryRes1.json()) as { ok: boolean; data: CustomerOperationResult };
    assert.strictEqual(retryData1.data.operation_id, op1.operation_id, "Idempotencia debe retornar el mismo operation_id");
    const balRetry1 = await getBalances();
    assert.strictEqual(balRetry1.cash, balAfter1.cash, "Idempotencia no debe alterar el saldo de caja");
    assert.strictEqual(balRetry1.bank, balAfter1.bank, "Idempotencia no debe alterar el saldo de banco");
    console.log("   ✓ TEST 1 completado exitosamente con idempotencia verificada.");

    // -------------------------------------------------------------------------
    // TEST 2: Retiro de $500.00 en modo "cash"
    // -------------------------------------------------------------------------
    console.log("\n4. TEST 2: Retiro $500.00 en modo 'cash' (comisión $10.00 pagada en efectivo)");
    const balBefore2 = await getBalances();
    const idemKey2 = `test-wit-cash-${Date.now()}`;
    const payload2 = {
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: idemKey2,
      type: "withdrawal",
      amountCents: 50000, // $500.00
      sourceResourceId: BANK_RESOURCE_ID,
      destinationResourceId: CASH_RESOURCE_ID,
      senderName: "Cliente Retiro 2",
      receiverName: "Cliente Retiro 2",
      commissionMode: "cash",
      customerAccountRef: "REF-CASH-002",
      bankFolio: "FOL-CASH-002",
      notes: "Prueba retiro comisión pagada en efectivo",
    };

    const res2 = await customerOperationRoute(makeOpRequest(payload2));
    assert(res2.status === 200, `Retiro cash debe responder 200, recibido: ${res2.status}`);
    const data2 = (await res2.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(data2.ok === true, "Respuesta debe ser ok: true");
    const op2 = data2.data;

    console.log(`   - Folio: ${op2.folio}`);
    console.log(`   - Monto: $${op2.amount_cents / 100}, Comisión: $${op2.commission_cents / 100}, Total: $${op2.total_cents / 100}`);
    console.log(`   - Origen (Banco): ${op2.source_resource.direction} $${op2.source_resource.amount_cents / 100}`);
    console.log(`   - Destino (Caja): ${op2.destination_resource.direction} $${op2.destination_resource.amount_cents / 100}`);

    assert.strictEqual(op2.amount_cents, 50000, "amount_cents debe ser 50000");
    assert.strictEqual(op2.commission_cents, 1000, "commission_cents debe ser 1000");
    assert.strictEqual(op2.source_resource.amount_cents, 50000, "Banco debe recibir amount_cents (50000)");
    assert.strictEqual(op2.destination_resource.amount_cents, 49000, "Caja debe entregar amount_cents - commission_cents (49000)");

    const balAfter2 = await getBalances();
    console.log(`   - Cambio Caja: $${(balAfter2.cash - balBefore2.cash) / 100} (esperado -$490.00)`);
    console.log(`   - Cambio Banco: $${(balAfter2.bank - balBefore2.bank) / 100} (esperado +$500.00)`);
    assert.strictEqual(balAfter2.cash - balBefore2.cash, -49000, "Saldo de caja debe disminuir exactamente 49000 céntimos (neto entregado)");
    assert.strictEqual(balAfter2.bank - balBefore2.bank, 50000, "Saldo de banco debe aumentar exactamente 50000 céntimos (transferencia cliente)");

    await assertJournalBalanced(op2.journal_entry_id);

    // Idempotencia test 2 con request fresco
    const retryRes2 = await customerOperationRoute(makeOpRequest(payload2));
    assert(retryRes2.status === 200, "Reintento de idempotencia debe responder 200");
    const retryData2 = (await retryRes2.json()) as { ok: boolean; data: CustomerOperationResult };
    assert.strictEqual(retryData2.data.operation_id, op2.operation_id, "Idempotencia debe retornar el mismo operation_id");
    const balRetry2 = await getBalances();
    assert.strictEqual(balRetry2.cash, balAfter2.cash, "Idempotencia no debe alterar el saldo de caja");
    assert.strictEqual(balRetry2.bank, balAfter2.bank, "Idempotencia no debe alterar el saldo de banco");
    console.log("   ✓ TEST 2 completado exitosamente con idempotencia verificada.");

    // -------------------------------------------------------------------------
    // TEST 3: Retiro de $500.00 en modo "deducted"
    // -------------------------------------------------------------------------
    console.log("\n5. TEST 3: Retiro $500.00 en modo 'deducted' (comisión $10.00 descontada del retiro)");
    const balBefore3 = await getBalances();
    const idemKey3 = `test-wit-deducted-${Date.now()}`;
    const payload3 = {
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: idemKey3,
      type: "withdrawal",
      amountCents: 50000, // $500.00
      sourceResourceId: BANK_RESOURCE_ID,
      destinationResourceId: CASH_RESOURCE_ID,
      senderName: "Cliente Retiro 3",
      receiverName: "Cliente Retiro 3",
      commissionMode: "deducted",
      customerAccountRef: "REF-DED-003",
      bankFolio: "FOL-DED-003",
      notes: "Prueba retiro comisión descontada del retiro",
    };

    const res3 = await customerOperationRoute(makeOpRequest(payload3));
    assert(res3.status === 200, `Retiro deducted debe responder 200, recibido: ${res3.status}`);
    const data3 = (await res3.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(data3.ok === true, "Respuesta debe ser ok: true");
    const op3 = data3.data;

    console.log(`   - Folio: ${op3.folio}`);
    console.log(`   - Monto: $${op3.amount_cents / 100}, Comisión: $${op3.commission_cents / 100}, Total: $${op3.total_cents / 100}`);
    console.log(`   - Origen (Banco): ${op3.source_resource.direction} $${op3.source_resource.amount_cents / 100}`);
    console.log(`   - Destino (Caja): ${op3.destination_resource.direction} $${op3.destination_resource.amount_cents / 100}`);

    assert.strictEqual(op3.amount_cents, 50000, "amount_cents debe ser 50000");
    assert.strictEqual(op3.commission_cents, 1000, "commission_cents debe ser 1000");
    assert.strictEqual(op3.source_resource.amount_cents, 50000, "Banco debe recibir amount_cents (50000)");
    assert.strictEqual(op3.destination_resource.amount_cents, 49000, "Caja debe entregar amount_cents - commission_cents (49000)");

    const balAfter3 = await getBalances();
    console.log(`   - Cambio Caja: $${(balAfter3.cash - balBefore3.cash) / 100} (esperado -$490.00)`);
    console.log(`   - Cambio Banco: $${(balAfter3.bank - balBefore3.bank) / 100} (esperado +$500.00)`);
    assert.strictEqual(balAfter3.cash - balBefore3.cash, -49000, "Saldo de caja debe disminuir exactamente 49000 céntimos");
    assert.strictEqual(balAfter3.bank - balBefore3.bank, 50000, "Saldo de banco debe aumentar exactamente 50000 céntimos");

    await assertJournalBalanced(op3.journal_entry_id);
    console.log("   ✓ TEST 3 completado exitosamente.");

    // -------------------------------------------------------------------------
    // TEST 4: Retiro de $1,500.00 en modo "deducted" (Rango 3: $20.00 comisión)
    // -------------------------------------------------------------------------
    console.log("\n6. TEST 4: Retiro $1,500.00 en modo 'deducted' (Rango 3: comisión $20.00)");
    const balBefore4 = await getBalances();
    const idemKey4 = `test-wit-rango3-${Date.now()}`;
    const payload4 = {
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: idemKey4,
      type: "withdrawal",
      amountCents: 150000, // $1,500.00
      sourceResourceId: BANK_RESOURCE_ID,
      destinationResourceId: CASH_RESOURCE_ID,
      senderName: "Cliente Retiro Rango 3",
      receiverName: "Cliente Retiro Rango 3",
      commissionMode: "deducted",
      customerAccountRef: "REF-R3-004",
      bankFolio: "FOL-R3-004",
      notes: "Prueba retiro rango 3 tarifa comercial",
    };

    const res4 = await customerOperationRoute(makeOpRequest(payload4));
    assert(res4.status === 200, `Retiro rango 3 debe responder 200, recibido: ${res4.status}`);
    const data4 = (await res4.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(data4.ok === true, "Respuesta debe ser ok: true");
    const op4 = data4.data;

    assert.strictEqual(op4.amount_cents, 150000, "amount_cents debe ser 150000");
    assert.strictEqual(op4.commission_cents, 1500, "commission_cents debe ser 1500 según tarifario oficial ($1001 a $3000 = $15)");
    assert.strictEqual(op4.source_resource.amount_cents, 150000, "Banco recibe 150000");
    assert.strictEqual(op4.destination_resource.amount_cents, 148500, "Caja entrega 148500 (1500 - 15)");

    const balAfter4 = await getBalances();
    assert.strictEqual(balAfter4.cash - balBefore4.cash, -148500, "Saldo caja -$1485.00");
    assert.strictEqual(balAfter4.bank - balBefore4.bank, 150000, "Saldo banco +$1500.00");
    await assertJournalBalanced(op4.journal_entry_id);
    console.log("   ✓ TEST 4 completado exitosamente (Tarifa comercial de $15.00 aplicada correctamente).");

    // -------------------------------------------------------------------------
    // TEST 5: Compatibilidad con Depósito ($500.00, comisión $10.00)
    // -------------------------------------------------------------------------
    console.log("\n7. TEST 5: Depósito $500.00 (Comisión $10.00: Caja +$510, Banco -$500)");
    const balBefore5 = await getBalances();
    const idemKey5 = `test-dep-compat-${Date.now()}`;
    const payload5 = {
      businessId: BIZ_ID,
      workstationId: WORKSTATION_ID,
      idempotencyKey: idemKey5,
      type: "deposit",
      amountCents: 50000, // $500.00
      sourceResourceId: CASH_RESOURCE_ID,
      destinationResourceId: BANK_RESOURCE_ID,
      senderName: "Cliente Depósito Compat",
      receiverName: "Cliente Depósito Compat",
      customerAccountRef: "REF-DEP-COMPAT",
      notes: "Verificación compatibilidad depósitos",
    };

    const res5 = await customerOperationRoute(makeOpRequest(payload5));
    assert(res5.status === 200, `Depósito debe responder 200, recibido: ${res5.status}`);
    const data5 = (await res5.json()) as { ok: boolean; data: CustomerOperationResult };
    assert(data5.ok === true, "Respuesta depósito debe ser ok: true");
    const op5 = data5.data;

    assert.strictEqual(op5.amount_cents, 50000, "amount_cents 50000");
    assert.strictEqual(op5.commission_cents, 1000, "commission_cents 1000");
    assert.strictEqual(op5.total_cents, 51000, "total_cents 51000");
    assert.strictEqual(op5.source_resource.amount_cents, 51000, "Caja recibe 51000");
    assert.strictEqual(op5.destination_resource.amount_cents, 50000, "Banco entrega 50000");

    const balAfter5 = await getBalances();
    assert.strictEqual(balAfter5.cash - balBefore5.cash, 51000, "Saldo caja +$510.00");
    assert.strictEqual(balAfter5.bank - balBefore5.bank, -50000, "Saldo banco -$500.00");
    await assertJournalBalanced(op5.journal_entry_id);
    console.log("   ✓ TEST 5 completado exitosamente (Compatibilidad de depósitos 100% verificada).");

    // 8. Cierre de turno limpio
    console.log("\n8. Cerrando turno operativo de prueba...");
    const closeReq = new Request("http://localhost:3000/api/v2/shift/close", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        operatorMemberId: OPERATOR_MEMBER_ID,
        pin: OPERATOR_PIN,
      }),
    });
    const closeRes = await closeShiftRoute(closeReq);
    assert(closeRes.status === 200, `Cierre de turno debe responder 200, recibido: ${closeRes.status}`);
    console.log("   ✓ Turno cerrado limpiamente.");

    console.log("\n" + "=".repeat(80));
    console.log("¡TODAS LAS PRUEBAS DE MODOS DE COMISIÓN EN RETIROS PASARON AL 100%!");
    console.log("=".repeat(80));
  } finally {
    await adminPool.end();
  }
}

runWithdrawalCommissionModesTest().catch((err) => {
  console.error("FATAL ERROR EN PRUEBAS:", err);
  process.exit(1);
});
