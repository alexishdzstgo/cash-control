-- ==============================================================================
-- Cash-Control V2 — Configuración de Plantilla de Comprobantes (Solo Retiros)
-- ==============================================================================
-- Almacena únicamente la configuración de plantilla por negocio (identidad,
-- papel, copias, campos visibles y mensajes). Los tickets individuales nunca se
-- almacenan en la base de datos: se generan y descargan en PDF al vuelo a partir
-- de los datos vigentes de cada retiro en `public.operations`.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.business_receipt_settings (
    business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
    business_name TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    paper_size TEXT NOT NULL DEFAULT '80mm' CHECK (paper_size IN ('58mm', '80mm', 'digital')),
    copies INTEGER NOT NULL DEFAULT 1 CHECK (copies >= 1 AND copies <= 5),
    auto_open_after_register BOOLEAN NOT NULL DEFAULT true,
    field_visibility JSONB NOT NULL DEFAULT '{}'::jsonb,
    header_message TEXT NOT NULL DEFAULT '',
    footer_message TEXT NOT NULL DEFAULT '',
    clarification_message TEXT NOT NULL DEFAULT '',
    updated_by_member_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.business_receipt_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'business_receipt_settings'
          AND policyname = 'receipt_settings_business_access'
    ) THEN
        CREATE POLICY receipt_settings_business_access
            ON public.business_receipt_settings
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

GRANT SELECT, INSERT, UPDATE ON public.business_receipt_settings TO authenticated, service_role, cash_control_app;
