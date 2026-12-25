-- ==============================================================================
-- Cash-Control V2 — Persistencia de Alertas Bancarias y Configuración General
-- ==============================================================================
-- 1. `public.business_alert_settings`: umbrales de alerta de caja física y bancos
--    (una fila por negocio, sin datos en memoria).
-- 2. `public.business_general_settings`: preferencias generales del negocio y
--    formato operativo persistidas por empresa.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.business_alert_settings (
    business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
    cash_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    bank_configs JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by_member_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.business_alert_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'business_alert_settings'
          AND policyname = 'alert_settings_business_access'
    ) THEN
        CREATE POLICY alert_settings_business_access
            ON public.business_alert_settings
            FOR ALL
            USING (
                business_id IN (
                    SELECT id FROM public.businesses WHERE owner_user_id = auth.uid()
                )
            )
            WITH CHECK (
                business_id IN (
                    SELECT id FROM public.businesses WHERE owner_user_id = auth.uid()
                )
            );
    END IF;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON public.business_alert_settings TO authenticated, service_role, cash_control_app;

-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.business_general_settings (
    business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
    short_name TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'Español (México)',
    currency TEXT NOT NULL DEFAULT 'MXN ($)',
    timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
    date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
    time_format TEXT NOT NULL DEFAULT '12 horas',
    carry_final_cash_to_next_shift BOOLEAN NOT NULL DEFAULT true,
    deposit_prefix TEXT NOT NULL DEFAULT 'DEP',
    withdrawal_prefix TEXT NOT NULL DEFAULT 'RET',
    folio_length INTEGER NOT NULL DEFAULT 6 CHECK (folio_length >= 1 AND folio_length <= 12),
    updated_by_member_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.business_general_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'business_general_settings'
          AND policyname = 'general_settings_business_access'
    ) THEN
        CREATE POLICY general_settings_business_access
            ON public.business_general_settings
            FOR ALL
            USING (
                business_id IN (
                    SELECT id FROM public.businesses WHERE owner_user_id = auth.uid()
                )
            )
            WITH CHECK (
                business_id IN (
                    SELECT id FROM public.businesses WHERE owner_user_id = auth.uid()
                )
            );
    END IF;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON public.business_general_settings TO authenticated, service_role, cash_control_app;
