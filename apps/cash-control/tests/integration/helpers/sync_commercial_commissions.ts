import { Pool } from "pg";

const BIZ_ID = "b9000000-0000-0000-0000-000000000001";

const COMMERCIAL_COMMISSION_TIERS = [
  { minCents: 100, maxCents: 1499, feeCents: 300, withdrawalMinCents: 0 },
  { minCents: 1500, maxCents: 5099, feeCents: 500, withdrawalMinCents: 1500 },
  { minCents: 5100, maxCents: 10099, feeCents: 800, withdrawalMinCents: 5100 },
  { minCents: 10100, maxCents: 50099, feeCents: 1000, withdrawalMinCents: 10100 },
  { minCents: 50100, maxCents: 100099, feeCents: 1200, withdrawalMinCents: 50100 },
  { minCents: 100100, maxCents: 300099, feeCents: 1500, withdrawalMinCents: 100100 },
  { minCents: 300100, maxCents: 400099, feeCents: 1800, withdrawalMinCents: 300100 },
  { minCents: 400100, maxCents: 500099, feeCents: 2000, withdrawalMinCents: 400100 },
  { minCents: 500100, maxCents: 700099, feeCents: 2400, withdrawalMinCents: 500100 },
  { minCents: 700100, maxCents: 900099, feeCents: 2700, withdrawalMinCents: 700100 },
  { minCents: 900100, maxCents: 1100099, feeCents: 3800, withdrawalMinCents: 900100 },
  { minCents: 1100100, maxCents: 1300099, feeCents: 4500, withdrawalMinCents: 1100100 },
  { minCents: 1300100, maxCents: 1500099, feeCents: 4800, withdrawalMinCents: 1300100 },
  { minCents: 1500100, maxCents: 1700099, feeCents: 5800, withdrawalMinCents: 1500100 },
  { minCents: 1700100, maxCents: 1900099, feeCents: 6500, withdrawalMinCents: 1700100 },
  { minCents: 1900100, maxCents: 2100099, feeCents: 7000, withdrawalMinCents: 1900100 },
  { minCents: 2100100, maxCents: 2300099, feeCents: 8000, withdrawalMinCents: 2100100 },
  { minCents: 2300100, maxCents: 2500099, feeCents: 9000, withdrawalMinCents: 2300100 },
  { minCents: 2500100, maxCents: 3000099, feeCents: 9500, withdrawalMinCents: 2500100 },
  { minCents: 3000100, maxCents: 4000099, feeCents: 10000, withdrawalMinCents: 3000100 },
];

export async function syncCommercialCommissions() {
  const pool = new Pool({
    host: "172.30.48.235",
    port: 5433,
    database: "cash_control_test",
    user: "postgres",
    password: "postgres_local_v2",
  });

  try {
    console.log("Sincronizando tarifario comercial real en PostgreSQL...");

    // 1. Eliminar reglas de prueba anteriores para este negocio
    await pool.query(
      "DELETE FROM public.commission_rules WHERE business_id = $1;",
      [BIZ_ID]
    );

    // 2. Insertar las 20 reglas de depósito
    for (const tier of COMMERCIAL_COMMISSION_TIERS) {
      await pool.query(
        `INSERT INTO public.commission_rules (
          business_id, operation_type, min_amount_cents, max_amount_cents,
          fixed_fee_cents, percentage_fee_bps, effective_from, is_active
        ) VALUES ($1, 'deposit', $2, $3, $4, 0, clock_timestamp() - INTERVAL '1 day', true);`,
        [BIZ_ID, tier.minCents, tier.maxCents, tier.feeCents]
      );
    }

    // 3. Insertar las 20 reglas de retiro
    for (const tier of COMMERCIAL_COMMISSION_TIERS) {
      await pool.query(
        `INSERT INTO public.commission_rules (
          business_id, operation_type, min_amount_cents, max_amount_cents,
          fixed_fee_cents, percentage_fee_bps, effective_from, is_active
        ) VALUES ($1, 'withdrawal', $2, $3, $4, 0, clock_timestamp() - INTERVAL '1 day', true);`,
        [BIZ_ID, tier.withdrawalMinCents, tier.maxCents, tier.feeCents]
      );
    }

    const countRes = await pool.query(
      "SELECT operation_type, COUNT(*) as cnt FROM public.commission_rules WHERE business_id = $1 GROUP BY operation_type;",
      [BIZ_ID]
    );

    console.log("Reglas insertadas con éxito:", countRes.rows);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  syncCommercialCommissions().catch((err) => {
    console.error("Error al sincronizar comisiones:", err);
    process.exit(1);
  });
}
