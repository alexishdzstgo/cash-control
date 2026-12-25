import assert from "node:assert";
import { Pool } from "pg";
import { POST as customerOperationRoute } from "../../src/app/api/v2/operations/customer/route";
import { GET as commissionsGetRoute } from "../../src/app/api/v2/commissions/route";
import { POST as openShiftRoute } from "../../src/app/api/v2/shift/open/route";
import { POST as closeShiftRoute } from "../../src/app/api/v2/shift/close/route";
import { createOwnerSessionToken } from "../../src/lib/api-v2/server/auth";
import { getV2LocalPool } from "../../src/lib/api-v2/server/db";
import { calculateCommission } from "../../src/lib/commission";
import type { CommissionRule } from "../../src/types/commission";
import type { CustomerOperationResult } from "../../src/lib/api-v2/types";

const BIZ_ID = "b9000000-0000-0000-0000-000000000001";
const WORKSTATION_ID = "ca900000-0000-0000-0000-000000000001";
const OWNER_AUTH = "a9000000-0000-0000-0000-000000000001";
const OPERATOR_MEMBER_ID = "ba900000-0000-0000-0000-000000000001";
const OPERATOR_PIN = "0000";
const CASH_RESOURCE_ID = "cc900000-0000-0000-0000-000000000001"; // CAJA-FISICA
const BANK_RESOURCE_ID = "cc900000-0000-0000-0000-000000000002"; // BANCO

async function runCommissionsParityTest() {
  console.log("=".repeat(80));
  console.log("CASH-CONTROL V2: PRUEBAS DE PARIDAD DE TARIFARIO DE COMISIONES (UI vs DB)");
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
    // 1. Sincronizar tarifario comercial oficial en PostgreSQL
    console.log("1. Sincronizando tarifario comercial oficial...");
    const { syncCommercialCommissions } = await import("./helpers/sync_commercial_commissions");
    await syncCommercialCommissions();

    // 2. Consultar GET /api/v2/commissions y validar que devuelve las 40 reglas (20 dep + 20 ret)
    console.log("\n2. Validando que /api/v2/commissions consulta PostgreSQL v2...");
    const ownerToken = createOwnerSessionToken({ ownerUserId: OWNER_AUTH, businessId: BIZ_ID });
    const commReq = new Request("http://localhost:3000/api/v2/commissions", {
      method: "GET",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const commRes = await commissionsGetRoute(commReq);
    assert(commRes.status === 200, `GET /api/v2/commissions debe responder 200, recibido: ${commRes.status}`);
    const commData = (await commRes.json()) as { ok: boolean; data: CommissionRule[] };
    assert(commData.ok === true, "Respuesta de comisiones debe ser ok: true");
    const rules = commData.data;
    console.log(`   Reglas cargadas: ${rules.length} (esperadas 40)`);
    assert(rules.length === 40, `Se esperaban 40 reglas en total, encontradas: ${rules.length}`);

    const depRules = rules.filter((r) => r.operationType === "deposito" && r.status === "active");
    const retRules = rules.filter((r) => r.operationType === "retiro" && r.status === "active");
    assert(depRules.length === 20, `Se esperaban 20 reglas de depósito activas, encontradas: ${depRules.length}`);
    assert(retRules.length === 20, `Se esperaban 20 reglas de retiro activas, encontradas: ${retRules.length}`);
    console.log("   ✓ Módulo de comisiones conectado exitosamente a PostgreSQL local (Fuente Única de Verdad).");

    // 3. Preparar sesión operativa y fondos
    console.log("\n3. Preparando turno operativo y saldos iniciales...");
    await adminPool.query("UPDATE public.shifts SET status = 'closed', closed_at = clock_timestamp() WHERE status = 'open';");
    await adminPool.query("UPDATE public.terminal_operator_sessions SET revoked_at = clock_timestamp(), revoked_reason = 'PARITY_TEST' WHERE revoked_at IS NULL;");
    await adminPool.query(`
      UPDATE public.treasury_resources
      SET current_balance_cents = 50000000
      WHERE id IN ('${CASH_RESOURCE_ID}', '${BANK_RESOURCE_ID}');
    `);

    const openReq = new Request("http://localhost:3000/api/v2/shift/open", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        operatorMemberId: OPERATOR_MEMBER_ID,
        pin: OPERATOR_PIN,
        folio: `FOLIO-PARITY-${Date.now()}`,
      }),
    });
    const openRes = await openShiftRoute(openReq);
    const openJson = await openRes.json();
    assert(openRes.status === 200, `Apertura de turno debe responder 200, recibido: ${openRes.status} ${JSON.stringify(openJson)}`);
    const sessionToken = openJson.data.session_token as string;
    console.log(`   ✓ Turno abierto con sesión: ${sessionToken.substring(0, 12)}...`);

    // 4. Batería de pruebas de paridad en límites y rangos representativos
    console.log("\n4. Ejecutando batería de pruebas de paridad UI vs Base de Datos...");
    const testCases: Array<{
      desc: string;
      opType: "deposit" | "withdrawal";
      uiOpType: "deposito" | "retiro";
      amountCents: number;
      expectedFeeCents: number;
    }> = [
      { desc: "Límite inferior Rango 1 (Depósito)", opType: "deposit", uiOpType: "deposito", amountCents: 100, expectedFeeCents: 300 },
      { desc: "Límite superior Rango 1 (Depósito)", opType: "deposit", uiOpType: "deposito", amountCents: 1499, expectedFeeCents: 300 },
      { desc: "Límite inferior Rango 2 (Depósito)", opType: "deposit", uiOpType: "deposito", amountCents: 1500, expectedFeeCents: 500 },
      { desc: "Monto típico Rango 4 (Retiro $500.00)", opType: "withdrawal", uiOpType: "retiro", amountCents: 50000, expectedFeeCents: 1000 },
      { desc: "Monto típico Rango 5 (Depósito $1,000.00)", opType: "deposit", uiOpType: "deposito", amountCents: 100000, expectedFeeCents: 1200 },
      { desc: "Monto intermedio Rango 8 ($5,000.00)", opType: "deposit", uiOpType: "deposito", amountCents: 500000, expectedFeeCents: 2000 },
      { desc: "Monto alto Rango 18 (Retiro $25,000.00)", opType: "withdrawal", uiOpType: "retiro", amountCents: 2500000, expectedFeeCents: 9000 },
      { desc: "Límite superior Rango 20 ($40,000.99)", opType: "deposit", uiOpType: "deposito", amountCents: 4000099, expectedFeeCents: 10000 },
    ];

    for (const tc of testCases) {
      // A. Calcular comisión en la UI usando calculateCommission
      const uiCalc = calculateCommission({
        amountCents: tc.amountCents,
        operationType: tc.uiOpType,
        rules,
      });

      assert(uiCalc !== null, `UI debe calcular comisión para ${tc.desc}`);
      assert(
        uiCalc.commissionAmountCents === tc.expectedFeeCents,
        `UI: comisión calculada (${uiCalc.commissionAmountCents}) debe ser igual a la tarifa esperada (${tc.expectedFeeCents}) para ${tc.desc}`
      );

      // B. Ejecutar la operación real en PostgreSQL mediante el Route Handler
      const idemKey = `parity-${tc.opType}-${tc.amountCents}-${Date.now()}`;
      const srcId = tc.opType === "deposit" ? CASH_RESOURCE_ID : BANK_RESOURCE_ID;
      const dstId = tc.opType === "deposit" ? BANK_RESOURCE_ID : CASH_RESOURCE_ID;

      const opReq = new Request("http://localhost:3000/api/v2/operations/customer", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-terminal-session": sessionToken },
        body: JSON.stringify({
          businessId: BIZ_ID,
          workstationId: WORKSTATION_ID,
          idempotencyKey: idemKey,
          type: tc.opType,
          amountCents: tc.amountCents,
          sourceResourceId: srcId,
          destinationResourceId: dstId,
          senderName: "Cliente Prueba Paridad",
          receiverName: "Beneficiario Prueba Paridad",
          sessionToken,
          operatorMemberId: OPERATOR_MEMBER_ID,
        }),
      });

      const opRes = await customerOperationRoute(opReq);
      assert(opRes.status === 200, `Operación ${tc.desc} falló con status ${opRes.status}`);
      const opJson = (await opRes.json()) as { ok: boolean; data: CustomerOperationResult };
      assert(opJson.ok === true, `Operación ${tc.desc} no devolvió ok=true`);

      // C. Validar paridad exacta: UI === DB Response === Contabilidad
      assert(
        opJson.data.commission_cents === uiCalc.commissionAmountCents,
        `DISCREPANCIA DETECTADA en ${tc.desc}: UI calculó ${uiCalc.commissionAmountCents} cts pero DB registró ${opJson.data.commission_cents} cts`
      );

      // D. Validar registro en tabla operations
      const dbOp = await appPool.query(
        "SELECT id, amount_cents, commission_cents FROM public.operations WHERE id = $1;",
        [opJson.data.operation_id]
      );
      assert(dbOp.rows.length === 1, "Operación debe existir en public.operations");
      assert(
        Number(dbOp.rows[0].commission_cents) === tc.expectedFeeCents,
        "Comisión en tabla public.operations debe coincidir con tarifa oficial"
      );

      // E. Validar asiento contable en REV_COMMISSIONS (economic_ledger_entries)
      const journalEntry = await appPool.query(
        `SELECT je.id, je.concept, ele.amount_cents, coa.code as account_code
         FROM public.journal_entries je
         JOIN public.economic_ledger_entries ele ON ele.journal_entry_id = je.id
         JOIN public.chart_of_accounts coa ON coa.id = ele.account_id
         WHERE je.source_id = $1 AND coa.code = 'REV_COMMISSIONS';`,
        [opJson.data.operation_id]
      );
      assert(journalEntry.rows.length === 1, `Debe existir apunte en REV_COMMISSIONS para ${tc.desc}`);
      assert(
        Number(journalEntry.rows[0].amount_cents) === tc.expectedFeeCents,
        `Monto en REV_COMMISSIONS (${journalEntry.rows[0].amount_cents}) debe ser exactamente ${tc.expectedFeeCents}`
      );

      console.log(
        `   ✓ ${tc.desc} ($${(tc.amountCents / 100).toFixed(2)}): UI $${(uiCalc.commissionAmountCents / 100).toFixed(2)} === DB $${(opJson.data.commission_cents / 100).toFixed(2)} === Asiento Contable $${(Number(journalEntry.rows[0].amount_cents) / 100).toFixed(2)}`
      );
    }

    // 5. Verificación de montos fuera de rango (Sin regla configurada)
    console.log("\n5. Verificando comportamiento estricto para montos fuera de rango...");

    // Caso A: Depósito menor a $1.00 ($0.50 = 50 centavos)
    console.log("   Probando depósito bajo rango ($0.50 MXN)...");
    const uiLowDeposit = calculateCommission({
      amountCents: 50,
      operationType: "deposito",
      rules,
    });
    assert(uiLowDeposit === null, "La UI debe retornar null para montos menores a $1.00 (sin regla)");

    const lowDepReq = new Request("http://localhost:3000/api/v2/operations/customer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-terminal-session": sessionToken },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: `low-dep-${Date.now()}`,
        type: "deposit",
        amountCents: 50,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: BANK_RESOURCE_ID,
        senderName: "Cliente Fuera Rango",
        receiverName: "Beneficiario Fuera Rango",
        sessionToken,
        operatorMemberId: OPERATOR_MEMBER_ID,
      }),
    });
    const lowDepRes = await customerOperationRoute(lowDepReq);
    assert(lowDepRes.status === 400, `Depósito < $1.00 debe ser rechazado con 400 por DB, recibido: ${lowDepRes.status}`);
    const lowDepJson = await lowDepRes.json();
    assert(
      lowDepJson.code === "NO_COMMISSION_RULE_FOR_AMOUNT" ||
      lowDepJson.details?.raw?.includes("NO_COMMISSION_RULE_FOR_AMOUNT"),
      `Código debe ser NO_COMMISSION_RULE_FOR_AMOUNT, recibido: ${lowDepJson.code}`
    );
    console.log("   ✓ Depósito < $1.00 bloqueado tanto en UI como en PostgreSQL (NO_COMMISSION_RULE_FOR_AMOUNT).");

    // Caso B: Depósito mayor a $40,000.99 ($50,000.00 = 5,000,000 centavos)
    console.log("   Probando depósito sobre rango ($50,000.00 MXN)...");
    const uiHighDeposit = calculateCommission({
      amountCents: 5000000,
      operationType: "deposito",
      rules,
    });
    assert(uiHighDeposit === null, "La UI debe retornar null para montos mayores a $40,000.99 (sin regla)");

    const highDepReq = new Request("http://localhost:3000/api/v2/operations/customer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-terminal-session": sessionToken },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: `high-dep-${Date.now()}`,
        type: "deposit",
        amountCents: 5000000,
        sourceResourceId: CASH_RESOURCE_ID,
        destinationResourceId: BANK_RESOURCE_ID,
        senderName: "Cliente Fuera Rango",
        receiverName: "Beneficiario Fuera Rango",
        sessionToken,
        operatorMemberId: OPERATOR_MEMBER_ID,
      }),
    });
    const highDepRes = await customerOperationRoute(highDepReq);
    assert(highDepRes.status === 400, `Depósito > $40,000.99 debe ser rechazado con 400 por DB, recibido: ${highDepRes.status}`);
    const highDepJson = await highDepRes.json();
    assert(
      highDepJson.code === "NO_COMMISSION_RULE_FOR_AMOUNT" ||
      highDepJson.details?.raw?.includes("NO_COMMISSION_RULE_FOR_AMOUNT"),
      `Código debe ser NO_COMMISSION_RULE_FOR_AMOUNT, recibido: ${highDepJson.code}`
    );
    console.log("   ✓ Depósito > $40,000.99 bloqueado tanto en UI como en PostgreSQL (NO_COMMISSION_RULE_FOR_AMOUNT).");

    // Caso C: Retiro mayor a $40,000.99 ($45,000.00 = 4,500,000 centavos)
    console.log("   Probando retiro sobre rango ($45,000.00 MXN)...");
    const uiHighWit = calculateCommission({
      amountCents: 4500000,
      operationType: "retiro",
      rules,
    });
    assert(uiHighWit === null, "La UI debe retornar null para retiros mayores a $40,000.99");

    const highWitReq = new Request("http://localhost:3000/api/v2/operations/customer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-terminal-session": sessionToken },
      body: JSON.stringify({
        businessId: BIZ_ID,
        workstationId: WORKSTATION_ID,
        idempotencyKey: `high-wit-${Date.now()}`,
        type: "withdrawal",
        amountCents: 4500000,
        sourceResourceId: BANK_RESOURCE_ID,
        destinationResourceId: CASH_RESOURCE_ID,
        senderName: "Cliente Fuera Rango",
        receiverName: "Beneficiario Fuera Rango",
        sessionToken,
        operatorMemberId: OPERATOR_MEMBER_ID,
      }),
    });
    const highWitRes = await customerOperationRoute(highWitReq);
    assert(highWitRes.status === 400, `Retiro > $40,000.99 debe ser rechazado con 400 por DB, recibido: ${highWitRes.status}`);
    const highWitJson = await highWitRes.json();
    assert(
      highWitJson.code === "NO_COMMISSION_RULE_FOR_AMOUNT" ||
      highWitJson.details?.raw?.includes("NO_COMMISSION_RULE_FOR_AMOUNT"),
      `Código debe ser NO_COMMISSION_RULE_FOR_AMOUNT, recibido: ${highWitJson.code}`
    );
    console.log("   ✓ Retiro > $40,000.99 bloqueado tanto en UI como en PostgreSQL (NO_COMMISSION_RULE_FOR_AMOUNT).");

    // 6. Cerrar turno ordenadamente
    console.log("\n6. Cerrando turno operativo de pruebas...");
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
    assert(closeRes.status === 200, "Cierre de turno debe responder 200");
    console.log("   ✓ Turno cerrado limpiamente.");

    console.log("\n" + "=".repeat(80));
    console.log("✓ TODAS LAS PRUEBAS DE PARIDAD DE COMISIONES (UI vs DB) PASARON EXITOSAMENTE (100%)");
    console.log("=".repeat(80));
  } finally {
    await adminPool.end();
  }
}

if (require.main === module) {
  runCommissionsParityTest().catch((err) => {
    console.error("\n❌ ERROR EN PRUEBAS DE PARIDAD DE COMISIONES:", err);
    process.exit(1);
  });
}
