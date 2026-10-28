import { Pool } from "pg";
import crypto from "node:crypto";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

async function main() {
  const adminPool = new Pool({
    connectionString: "postgresql://postgres:postgres_local_v2@127.0.0.1:5433/cash_control_test",
  });

  try {
    console.log("1. Adding encrypted_password column to auth.users if missing...");
    await adminPool.query(`
      ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS encrypted_password text;
    `);

    console.log("2. Hashing password 'test1234'...");
    const testHash = hashPassword("test1234");

    await adminPool.query(
      `UPDATE auth.users SET encrypted_password = $1 WHERE email IN ('dueno1@test.com', 'dueno2@test.com');`,
      [testHash]
    );

    console.log("3. Granting SELECT on auth.users to cash_control_app...");
    await adminPool.query(`
      GRANT SELECT (id, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at) ON auth.users TO cash_control_app;
    `);

    const res = await adminPool.query(`SELECT id, email, encrypted_password FROM auth.users;`);
    console.log("Updated auth.users:", res.rows);
  } finally {
    await adminPool.end();
  }
}

main().catch(console.error);
