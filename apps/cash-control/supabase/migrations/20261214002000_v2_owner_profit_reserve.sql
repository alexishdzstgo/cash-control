-- Tabla append-only para la Reserva de Ganancias Resguardadas del Dueño (Sección 17.4)
-- Completamente separada de treasury_resources (operación diaria y cortes de caja).

CREATE TABLE IF NOT EXISTS public.owner_profit_reserve_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('deposit', 'withdrawal')),
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    period_from_month TEXT NULL CHECK (
        period_from_month IS NULL OR period_from_month ~ '^\d{4}-(0[1-9]|1[0-2])$'
    ),
    period_to_month TEXT NULL CHECK (
        period_to_month IS NULL OR period_to_month ~ '^\d{4}-(0[1-9]|1[0-2])$'
    ),
    destination_category TEXT NULL,
    description TEXT NULL,
    actor_member_id UUID NULL REFERENCES public.business_members(id) ON DELETE SET NULL,
    auth_user_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_owner_reserve_movement_fields CHECK (
        (
            movement_type = 'deposit'
            AND period_from_month IS NOT NULL
            AND period_to_month IS NOT NULL
            AND period_to_month >= period_from_month
        )
        OR (
            movement_type = 'withdrawal'
            AND destination_category IS NOT NULL
            AND length(trim(COALESCE(destination_category, ''))) > 0
            AND length(trim(COALESCE(description, ''))) > 0
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_owner_profit_reserve_business_created
    ON public.owner_profit_reserve_movements (business_id, created_at DESC);

COMMENT ON TABLE public.owner_profit_reserve_movements IS
    'Reserva histórica de ganancias resguardadas por el dueño fuera de la operación diaria. Append-only.';

GRANT SELECT, INSERT ON TABLE public.owner_profit_reserve_movements TO cash_control_app;
