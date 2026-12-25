-- Migración Paso 1: Gestión completa de cuentas bancarias en Tesorería V2 (Sección 18)
-- Permite crear bancos con saldo inicial cuadrado en doble partida (EQUITY_OWNER),
-- editar nombre/dígitos, activar/desactivar (bloqueado en turno abierto) y eliminar solo sin historial.

ALTER TABLE public.administrative_movements
    ALTER COLUMN shift_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.rpc_create_bank_account(
    p_business_id UUID,
    p_account_name TEXT,
    p_last_digits TEXT,
    p_initial_balance_cents BIGINT DEFAULT 0,
    p_auth_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_user_id UUID;
    v_owner_member_id UUID;
    v_clean_name TEXT := trim(COALESCE(p_account_name, ''));
    v_clean_digits TEXT := trim(COALESCE(p_last_digits, ''));
    v_base_slug TEXT;
    v_candidate_code TEXT;
    v_suffix INT := 1;
    v_resource_id UUID;
    v_shift_id UUID;
    v_equity_account_id UUID;
    v_movement_id UUID;
    v_journal_id UUID;
    v_entry_num BIGINT;
    v_folio TEXT;
    v_row RECORD;
BEGIN
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El nombre de la cuenta bancaria es obligatorio.';
    END IF;

    IF v_clean_digits !~ '^\d{4}$' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Los últimos 4 dígitos deben ser exactamente 4 números.';
    END IF;

    IF p_initial_balance_cents IS NULL OR p_initial_balance_cents < 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: El saldo inicial no puede ser negativo.';
    END IF;

    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses
    WHERE id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa no encontrada.';
    END IF;

    IF p_auth_user_id IS NULL OR p_auth_user_id != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Solo el dueño autenticado puede crear cuentas bancarias.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Construir código único terminado en los últimos 4 dígitos exactos
    v_base_slug := upper(regexp_replace(v_clean_name, '[^A-Za-z0-9]+', '-', 'g'));
    v_base_slug := trim(both '-' FROM left(v_base_slug, 18));
    IF v_base_slug = '' THEN
        v_base_slug := 'BANCO';
    END IF;

    v_candidate_code := v_base_slug || '-' || v_clean_digits;
    WHILE EXISTS (
        SELECT 1 FROM public.treasury_resources
        WHERE business_id = p_business_id AND code = v_candidate_code
    ) LOOP
        v_suffix := v_suffix + 1;
        v_candidate_code := v_base_slug || '-' || v_suffix::text || '-' || v_clean_digits;
    END LOOP;

    INSERT INTO public.treasury_resources (
        business_id,
        code,
        name,
        type,
        currency,
        current_balance_cents,
        last_entry_sequence,
        is_active
    ) VALUES (
        p_business_id,
        v_candidate_code,
        v_clean_name,
        'bank_account',
        'MXN',
        0,
        0,
        true
    )
    RETURNING id INTO v_resource_id;

    -- Si tiene saldo inicial > 0, registrar asiento formal de capital inicial en doble partida
    IF p_initial_balance_cents > 0 THEN
        SELECT id INTO v_owner_member_id
        FROM public.business_members
        WHERE business_id = p_business_id AND role = 'owner' AND status = 'active'
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'OWNER_MEMBER_NOT_FOUND: No se encontró el miembro dueño activo del negocio.';
        END IF;

        SELECT id INTO v_equity_account_id
        FROM public.chart_of_accounts
        WHERE business_id = p_business_id AND type = 'equity' AND is_active = true
        ORDER BY CASE WHEN code = 'EQUITY_OWNER' THEN 0 ELSE 1 END
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'EQUITY_ACCOUNT_NOT_FOUND: No se encontró la cuenta contable de patrimonio (EQUITY_OWNER).';
        END IF;

        -- Asociar al turno abierto si existe; si no, queda NULL (apertura fuera de turno)
        SELECT id INTO v_shift_id
        FROM public.shifts
        WHERE business_id = p_business_id AND status = 'open'
        ORDER BY opened_at DESC
        LIMIT 1;

        v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
        v_movement_id := gen_random_uuid();
        v_folio := 'CAP-BNK-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS') || '-' || substr(v_movement_id::text, 1, 6);

        INSERT INTO public.administrative_movements (
            id,
            business_id,
            shift_id,
            folio,
            category,
            amount_cents,
            origin_resource_id,
            destination_resource_id,
            notes,
            operator_member_id,
            auth_user_id,
            created_at
        ) VALUES (
            v_movement_id,
            p_business_id,
            v_shift_id,
            v_folio,
            'owner_capital_injection',
            p_initial_balance_cents,
            NULL,
            v_resource_id,
            'Saldo inicial de cuenta bancaria: ' || v_clean_name || ' (' || v_clean_digits || ')',
            v_owner_member_id,
            v_owner_user_id,
            clock_timestamp()
        );

        INSERT INTO public.journal_entries (
            business_id,
            shift_id,
            entry_number,
            entry_type,
            source_entity,
            source_id,
            concept,
            operator_member_id,
            auth_user_id,
            occurred_at,
            created_at
        ) VALUES (
            p_business_id,
            v_shift_id,
            v_entry_num,
            'administrative_movement',
            'administrative_movements',
            v_movement_id,
            'Saldo inicial cuenta bancaria: ' || v_clean_name,
            v_owner_member_id,
            v_owner_user_id,
            clock_timestamp(),
            clock_timestamp()
        )
        RETURNING id INTO v_journal_id;

        PERFORM public.fn_post_financial_movement(
            p_business_id,
            v_journal_id,
            v_resource_id,
            p_initial_balance_cents,
            'INFLOW'
        );

        PERFORM public.fn_post_economic_movement(
            p_business_id,
            v_journal_id,
            v_equity_account_id,
            p_initial_balance_cents,
            'CREDIT'
        );
    END IF;

    SELECT id, business_id, code, name, type, currency, current_balance_cents, is_under_cut_audit, is_active
    INTO v_row
    FROM public.treasury_resources
    WHERE id = v_resource_id;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'businessId', v_row.business_id,
        'code', v_row.code,
        'name', v_row.name,
        'type', v_row.type,
        'currency', v_row.currency,
        'currentBalanceCents', v_row.current_balance_cents,
        'currentBalancePesos', v_row.current_balance_cents::numeric / 100.0,
        'isUnderCutAudit', v_row.is_under_cut_audit,
        'isActive', v_row.is_active
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_bank_account(
    p_business_id UUID,
    p_resource_id UUID,
    p_auth_user_id UUID,
    p_account_name TEXT DEFAULT NULL,
    p_last_digits TEXT DEFAULT NULL,
    p_is_active BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_user_id UUID;
    v_res RECORD;
    v_next_name TEXT;
    v_next_code TEXT;
    v_next_active BOOLEAN;
    v_base_slug TEXT;
    v_suffix INT := 1;
    v_clean_digits TEXT;
BEGIN
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses
    WHERE id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa no encontrada.';
    END IF;

    IF p_auth_user_id IS NULL OR p_auth_user_id != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Solo el dueño autenticado puede editar cuentas bancarias.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT * INTO v_res
    FROM public.treasury_resources
    WHERE id = p_resource_id AND business_id = p_business_id AND type = 'bank_account'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: Cuenta bancaria no encontrada.';
    END IF;

    v_next_name := v_res.name;
    v_next_code := v_res.code;
    v_next_active := v_res.is_active;

    IF p_account_name IS NOT NULL THEN
        IF trim(p_account_name) = '' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El nombre de la cuenta bancaria es obligatorio.';
        END IF;
        v_next_name := trim(p_account_name);
    END IF;

    IF p_last_digits IS NOT NULL THEN
        v_clean_digits := trim(p_last_digits);
        IF v_clean_digits !~ '^\d{4}$' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: Los últimos 4 dígitos deben ser exactamente 4 números.';
        END IF;

        IF right(v_res.code, 4) != v_clean_digits OR v_next_name != v_res.name THEN
            v_base_slug := upper(regexp_replace(v_next_name, '[^A-Za-z0-9]+', '-', 'g'));
            v_base_slug := trim(both '-' FROM left(v_base_slug, 18));
            IF v_base_slug = '' THEN
                v_base_slug := 'BANCO';
            END IF;

            v_next_code := v_base_slug || '-' || v_clean_digits;
            WHILE EXISTS (
                SELECT 1 FROM public.treasury_resources
                WHERE business_id = p_business_id
                  AND code = v_next_code
                  AND id != p_resource_id
            ) LOOP
                v_suffix := v_suffix + 1;
                v_next_code := v_base_slug || '-' || v_suffix::text || '-' || v_clean_digits;
            END LOOP;
        END IF;
    END IF;

    IF p_is_active IS NOT NULL THEN
        IF p_is_active = false AND v_res.is_active = true THEN
            IF v_res.is_under_cut_audit THEN
                RAISE EXCEPTION 'RESOURCE_UNDER_AUDIT: No se puede desactivar una cuenta mientras está bajo auditoría de corte.';
            END IF;
            IF EXISTS (
                SELECT 1 FROM public.shifts
                WHERE business_id = p_business_id AND status = 'open'
            ) THEN
                RAISE EXCEPTION 'SHIFT_OPEN_BLOCK: Un banco no puede ser desactivado mientras exista un turno abierto.';
            END IF;
        END IF;
        v_next_active := p_is_active;
    END IF;

    UPDATE public.treasury_resources
    SET name = v_next_name,
        code = v_next_code,
        is_active = v_next_active,
        updated_at = clock_timestamp()
    WHERE id = p_resource_id
    RETURNING * INTO v_res;

    RETURN jsonb_build_object(
        'id', v_res.id,
        'businessId', v_res.business_id,
        'code', v_res.code,
        'name', v_res.name,
        'type', v_res.type,
        'currency', v_res.currency,
        'currentBalanceCents', v_res.current_balance_cents,
        'currentBalancePesos', v_res.current_balance_cents::numeric / 100.0,
        'isUnderCutAudit', v_res.is_under_cut_audit,
        'isActive', v_res.is_active
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_bank_account(
    p_business_id UUID,
    p_resource_id UUID,
    p_auth_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_user_id UUID;
    v_res RECORD;
    v_has_refs BOOLEAN;
BEGIN
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses
    WHERE id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa no encontrada.';
    END IF;

    IF p_auth_user_id IS NULL OR p_auth_user_id != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Solo el dueño autenticado puede eliminar cuentas bancarias.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT * INTO v_res
    FROM public.treasury_resources
    WHERE id = p_resource_id AND business_id = p_business_id AND type = 'bank_account'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: Cuenta bancaria no encontrada.';
    END IF;

    IF v_res.last_entry_sequence > 0 OR v_res.current_balance_cents != 0 THEN
        RAISE EXCEPTION 'BANK_HAS_HISTORY: Esta cuenta bancaria ya tiene movimientos o saldo y no puede eliminarse por auditoría. Puedes desactivarla en su lugar.';
    END IF;

    SELECT (
        EXISTS (SELECT 1 FROM public.financial_ledger_entries WHERE resource_id = p_resource_id) OR
        EXISTS (SELECT 1 FROM public.operations WHERE source_resource_id = p_resource_id OR destination_resource_id = p_resource_id) OR
        EXISTS (SELECT 1 FROM public.administrative_movements WHERE origin_resource_id = p_resource_id OR destination_resource_id = p_resource_id) OR
        EXISTS (SELECT 1 FROM public.bank_audits WHERE resource_id = p_resource_id) OR
        EXISTS (SELECT 1 FROM public.incidences WHERE origin_resource_id = p_resource_id)
    ) INTO v_has_refs;

    IF v_has_refs THEN
        RAISE EXCEPTION 'BANK_HAS_HISTORY: Esta cuenta bancaria ya tiene historial asociado y no puede eliminarse por auditoría. Puedes desactivarla en su lugar.';
    END IF;

    DELETE FROM public.treasury_resources
    WHERE id = p_resource_id AND business_id = p_business_id;

    RETURN jsonb_build_object('deleted', true, 'id', p_resource_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_bank_account FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_update_bank_account FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_delete_bank_account FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_create_bank_account TO cash_control_app, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_update_bank_account TO cash_control_app, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_delete_bank_account TO cash_control_app, authenticated, service_role;
