-- ==============================================================================
-- Cash-Control V2 — Folios Consecutivos Cortos (6 dígitos por defecto)
-- ==============================================================================
-- Genera folios consecutivos atómicos por empresa respetando el prefijo y la
-- longitud configurados en `public.business_general_settings`:
--   - Turnos:    TUR-000001
--   - Depósitos: DEP-000001 (o `deposit_prefix` configurado)
--   - Retiros:   RET-000001 (o `withdrawal_prefix` configurado; incluye pendientes)
--   - Otros:     OTR-000001
--
-- Los folios existentes no se sobrescriben y los folios de reversión (`REV-*`)
-- o folios manuales explícitos se preservan intactos.
-- ==============================================================================

ALTER TABLE public.business_general_settings
    ADD COLUMN IF NOT EXISTS other_prefix TEXT NOT NULL DEFAULT 'OTR';

CREATE TABLE IF NOT EXISTS public.business_folio_counters (
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    counter_key TEXT NOT NULL CHECK (counter_key IN ('shift', 'deposit', 'withdrawal', 'other')),
    last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (business_id, counter_key)
);

ALTER TABLE public.business_folio_counters ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'business_folio_counters'
          AND policyname = 'folio_counters_business_access'
    ) THEN
        CREATE POLICY folio_counters_business_access
            ON public.business_folio_counters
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

GRANT SELECT, INSERT, UPDATE ON public.business_folio_counters TO authenticated, service_role, cash_control_app;

-- ------------------------------------------------------------------------------
-- Función atómica generadora de folio consecutivo por empresa y tipo
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_next_business_folio(
    p_business_id UUID,
    p_kind TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_counter_key TEXT;
    v_prefix TEXT;
    v_length INTEGER := 6;
    v_next_num BIGINT;
    v_dep_prefix TEXT;
    v_ret_prefix TEXT;
    v_otr_prefix TEXT;
    v_cfg_len INTEGER;
BEGIN
    v_counter_key := lower(trim(COALESCE(p_kind, '')));

    IF v_counter_key NOT IN ('shift', 'deposit', 'withdrawal', 'other') THEN
        RAISE EXCEPTION 'INVALID_FOLIO_KIND: Tipo de folio no soportado: %', p_kind;
    END IF;

    -- Leer prefijos y longitud configurados en business_general_settings (si existen)
    SELECT deposit_prefix, withdrawal_prefix, other_prefix, folio_length
    INTO v_dep_prefix, v_ret_prefix, v_otr_prefix, v_cfg_len
    FROM public.business_general_settings
    WHERE business_id = p_business_id
    LIMIT 1;

    IF v_cfg_len IS NOT NULL AND v_cfg_len >= 1 AND v_cfg_len <= 12 THEN
        v_length := v_cfg_len;
    END IF;

    IF v_counter_key = 'shift' THEN
        v_prefix := 'TUR';
    ELSIF v_counter_key = 'deposit' THEN
        v_prefix := COALESCE(NULLIF(upper(trim(v_dep_prefix)), ''), 'DEP');
    ELSIF v_counter_key = 'withdrawal' THEN
        v_prefix := COALESCE(NULLIF(upper(trim(v_ret_prefix)), ''), 'RET');
    ELSE
        v_prefix := COALESCE(NULLIF(upper(trim(v_otr_prefix)), ''), 'OTR');
    END IF;

    INSERT INTO public.business_folio_counters (business_id, counter_key, last_number, updated_at)
    VALUES (p_business_id, v_counter_key, 1, clock_timestamp())
    ON CONFLICT (business_id, counter_key) DO UPDATE SET
        last_number = public.business_folio_counters.last_number + 1,
        updated_at = clock_timestamp()
    RETURNING last_number INTO v_next_num;

    RETURN v_prefix || '-' || lpad(v_next_num::text, v_length, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_next_business_folio(UUID, TEXT) TO authenticated, service_role, cash_control_app;

-- ------------------------------------------------------------------------------
-- Triggers BEFORE INSERT para asignar folios consecutivos automáticamente
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_shift_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^SH-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
    THEN
        NEW.folio := public.fn_next_business_folio(NEW.business_id, 'shift');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_shifts_consecutive_folio ON public.shifts;
CREATE TRIGGER trg_shifts_consecutive_folio
    BEFORE INSERT ON public.shifts
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_assign_consecutive_shift_folio();

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_operation_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    -- No alterar folios de reversión (REV-*)
    IF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^OP-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
    THEN
        IF NEW.type = 'deposit' THEN
            NEW.folio := public.fn_next_business_folio(NEW.business_id, 'deposit');
        ELSIF NEW.type = 'withdrawal' THEN
            NEW.folio := public.fn_next_business_folio(NEW.business_id, 'withdrawal');
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_operations_consecutive_folio ON public.operations;
CREATE TRIGGER trg_operations_consecutive_folio
    BEFORE INSERT ON public.operations
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_assign_consecutive_operation_folio();

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_other_movement_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^OTR-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
    THEN
        NEW.folio := public.fn_next_business_folio(NEW.business_id, 'other');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_other_movements_consecutive_folio ON public.other_movements;
CREATE TRIGGER trg_other_movements_consecutive_folio
    BEFORE INSERT ON public.other_movements
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_assign_consecutive_other_movement_folio();
