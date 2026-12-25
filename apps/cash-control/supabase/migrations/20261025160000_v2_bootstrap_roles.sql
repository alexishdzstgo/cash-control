-- Migración bootstrap V2: garantiza la existencia del rol `cash_control_app`
-- para que todas las migraciones posteriores con `GRANT ... TO cash_control_app`
-- o políticas asociadas se ejecuten de forma idempotente en proyectos nuevos de
-- Supabase Cloud o PostgreSQL limpio.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cash_control_app') THEN
    CREATE ROLE cash_control_app NOLOGIN;
  END IF;
END
$$;
