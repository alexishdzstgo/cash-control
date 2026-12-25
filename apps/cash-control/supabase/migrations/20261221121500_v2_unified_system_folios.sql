-- ==============================================================================
-- Cash-Control V2 — Unificación Total de Folios Consecutivos (6 dígitos)
-- ==============================================================================
-- Extiende el contador atómico `public.business_folio_counters` y
-- `public.fn_next_business_folio` al resto de módulos con folio:
--   - Fondos del negocio (administrative_movements): ADM-000001
--   - Capital inicial de banco (administrative_movements): CAP-000001
--   - Cortes de caja (cuts): COR-000001
--   - Incidencias de corte (incidences): INC-000001
-- ==============================================================================

DO $$
DECLARE
    v_con_name TEXT;
BEGIN
    SELECT conname INTO v_con_name
    FROM pg_constraint
    WHERE conrelid = 'public.business_folio_counters'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%counter_key%';

    IF v_con_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.business_folio_counters DROP CONSTRAINT %I', v_con_name);
    END IF;

    ALTER TABLE public.business_folio_counters
        ADD CONSTRAINT business_folio_counters_counter_key_check
        CHECK (counter_key IN (
            'shift',
            'deposit',
            'withdrawal',
            'other',
            'administrative',
            'bank_capital',
            'cut',
            'incidence'
        ));
END;
$$;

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

    IF v_counter_key NOT IN (
        'shift',
        'deposit',
        'withdrawal',
        'other',
        'administrative',
        'bank_capital',
        'cut',
        'incidence'
    ) THEN
        RAISE EXCEPTION 'INVALID_FOLIO_KIND: Tipo de folio no soportado: %', p_kind;
    END IF;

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
    ELSIF v_counter_key = 'other' THEN
        v_prefix := COALESCE(NULLIF(upper(trim(v_otr_prefix)), ''), 'OTR');
    ELSIF v_counter_key = 'administrative' THEN
        v_prefix := 'ADM';
    ELSIF v_counter_key = 'bank_capital' THEN
        v_prefix := 'CAP';
    ELSIF v_counter_key = 'cut' THEN
        v_prefix := 'COR';
    ELSE
        v_prefix := 'INC';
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

-- ------------------------------------------------------------------------------
-- Triggers BEFORE INSERT para Fondos del negocio, Cortes e Incidencias
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_admin_movement_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.folio ~ '^CAP-BNK-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$' THEN
        NEW.folio := public.fn_next_business_folio(NEW.business_id, 'bank_capital');
    ELSIF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^ADM-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
    THEN
        NEW.folio := public.fn_next_business_folio(NEW.business_id, 'administrative');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_movements_consecutive_folio ON public.administrative_movements;
CREATE TRIGGER trg_admin_movements_consecutive_folio
    BEFORE INSERT ON public.administrative_movements
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_assign_consecutive_admin_movement_folio();

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_cut_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^CUT-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
    THEN
        NEW.folio := public.fn_next_business_folio(NEW.business_id, 'cut');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuts_consecutive_folio ON public.cuts;
CREATE TRIGGER trg_cuts_consecutive_folio
    BEFORE INSERT ON public.cuts
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_assign_consecutive_cut_folio();

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_incidence_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^INC-(FAL|SOB|BNK)-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
    THEN
        NEW.folio := public.fn_next_business_folio(NEW.business_id, 'incidence');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_incidences_consecutive_folio ON public.incidences;
CREATE TRIGGER trg_incidences_consecutive_folio
    BEFORE INSERT ON public.incidences
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_assign_consecutive_incidence_folio();
