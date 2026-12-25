-- ==============================================================================
-- Migración: Retiro del dueño y Aportación de capital post-corte (sin turno abierto)
-- Archivo: supabase/migrations/20261221210000_v2_owner_equity_post_cut.sql
-- Descripción:
--   Permite al Dueño titular o Co-Dueño (owner / manager) registrar movimientos
--   patrimoniales (`owner_drawing_withdrawal` y `owner_capital_injection`) incluso
--   cuando no existe un turno abierto (por ejemplo, justo después de cerrar el
--   corte de caja para retirar las ganancias del día hacia Caja 2 / Resguardo sin
--   alterar la gráfica de crecimiento del turno).
--   Para Fondeo, Gasto operativo y Traslado interno sigue siendo obligatorio tener
--   un turno abierto.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.rpc_register_administrative_movement(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_category public.administrative_movement_category,
    p_amount_cents BIGINT,
    p_origin_resource_id UUID DEFAULT NULL,
    p_destination_resource_id UUID DEFAULT NULL,
    p_account_id UUID DEFAULT NULL,
    p_session_token TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_operator_pin TEXT DEFAULT NULL,
    p_voucher_url TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_authorized_by_member_id UUID DEFAULT NULL,
    p_supervisor_pin TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_owner_user_id UUID;
    v_operator_id UUID;
    v_shift_id UUID := NULL;
    v_member_role public.business_member_role;
    v_member_status TEXT;
    v_is_owner_equity BOOLEAN := (p_category IN ('owner_capital_injection', 'owner_drawing_withdrawal'));
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_entry_num BIGINT;
    v_movement_id UUID;
    v_journal_id UUID;
    v_target_account_id UUID := p_account_id;
    v_folio TEXT;
    v_response JSONB;
    v_out_res RECORD;
    v_in_res RECORD;
BEGIN
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses WHERE id = p_business_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa % no encontrada.', p_business_id;
    END IF;

    IF v_auth_uid IS NOT NULL AND v_auth_uid != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Usuario autenticado no tiene acceso a esta empresa.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Resolver identidad de operador y turno abierto (si existe)
    IF p_session_token IS NOT NULL AND trim(p_session_token) != '' THEN
        SELECT operator_member_id, shift_id, member_role
        INTO v_operator_id, v_shift_id, v_member_role
        FROM public.fn_verify_terminal_session(p_business_id, p_workstation_id, p_session_token, p_operator_member_id);
    ELSIF p_operator_member_id IS NOT NULL AND p_operator_pin IS NOT NULL AND trim(p_operator_pin) != '' THEN
        IF NOT public.fn_verify_member_pin(p_business_id, p_operator_member_id, p_operator_pin) THEN
            RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: PIN de operador incorrecto o miembro inactivo.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        SELECT bm.role INTO v_member_role
        FROM public.business_members bm
        WHERE bm.id = p_operator_member_id AND bm.business_id = p_business_id AND bm.status = 'active';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: Operador no encontrado o inactivo.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        LIMIT 1;

        IF v_shift_id IS NULL AND NOT (v_is_owner_equity AND v_member_role IN ('owner', 'manager')) THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación indicada.';
        END IF;

        v_operator_id := p_operator_member_id;
    ELSIF v_auth_uid IS NOT NULL AND v_auth_uid = v_owner_user_id THEN
        -- Sesión web autenticada (Dueño o Co-Dueño de la terminal)
        IF p_operator_member_id IS NOT NULL THEN
            SELECT bm.id, bm.role, bm.status
            INTO v_operator_id, v_member_role, v_member_status
            FROM public.business_members bm
            WHERE bm.id = p_operator_member_id
              AND bm.business_id = p_business_id;
            IF NOT FOUND OR v_member_status != 'active' THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: El operador indicado no existe o está inactivo.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id
              AND bm.role = 'owner'
              AND bm.status = 'active'
            ORDER BY bm.created_at ASC
            LIMIT 1;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: No se encontró un Dueño activo en la empresa.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        END IF;

        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id
          AND s.workstation_id = p_workstation_id
          AND s.status = 'open'
        LIMIT 1;

        IF v_shift_id IS NULL THEN
            IF NOT (v_is_owner_equity AND v_member_role IN ('owner', 'manager')) THEN
                RAISE EXCEPTION 'NO_OPEN_SHIFT: Inicia un turno en la estación para registrar fondeos, gastos o traslados internos.';
            END IF;
        ELSIF v_member_role NOT IN ('owner', 'manager') THEN
            -- Si es cajero, debe tener participación activa en el turno abierto
            IF NOT EXISTS (
                SELECT 1 FROM public.shift_participants sp
                WHERE sp.shift_id = v_shift_id
                  AND sp.member_id = v_operator_id
                  AND sp.status = 'active'
            ) THEN
                RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno actual para registrar movimientos de fondos.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa, token de terminal o credenciales de operador.';
    END IF;

    -- Permisos específicos por categoría patrimonial (Dueño y Co-Dueño)
    IF v_is_owner_equity THEN
        IF v_member_role NOT IN ('owner', 'manager') THEN
            RAISE EXCEPTION 'OWNER_EXCLUSIVE: Las aportaciones de capital y retiros de utilidades son exclusivas del Dueño o Co-Dueño.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

    -- Idempotencia
    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_req_payload := jsonb_build_object(
        'category', p_category,
        'amount_cents', p_amount_cents,
        'origin_resource_id', p_origin_resource_id,
        'destination_resource_id', p_destination_resource_id,
        'account_id', p_account_id
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_register_administrative_movement', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_register_administrative_movement' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para RPC %, original %.',
                    'rpc_register_administrative_movement', v_idem_rpc
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros diferentes.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando esta clave de idempotencia.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: El monto debe ser mayor a cero (recibido: %).', p_amount_cents
            USING ERRCODE = 'check_violation';
    END IF;

    -- Validar límites operativos
    PERFORM public.fn_evaluate_operational_limit(
        p_business_id, v_operator_id,
        CASE WHEN p_category = 'transfer_internal' THEN 'transfer'
             WHEN p_category = 'expense_out' THEN 'expense'
             WHEN p_category = 'owner_drawing_withdrawal' THEN 'owner_drawing'
             ELSE 'deposit' END,
        p_amount_cents, p_supervisor_pin, p_authorized_by_member_id
    );

    v_folio := 'ADM-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS-') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);

    -- Insertar administrative_movements (el trigger BEFORE INSERT asigna el folio consecutivo ADM-000001)
    INSERT INTO public.administrative_movements (
        business_id, shift_id, folio, category, amount_cents,
        origin_resource_id, destination_resource_id,
        voucher_url, notes, operator_member_id, auth_user_id, authorized_by_member_id, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, p_category, p_amount_cents,
        p_origin_resource_id, p_destination_resource_id,
        p_voucher_url, p_notes, v_operator_id, v_owner_user_id, p_authorized_by_member_id, clock_timestamp()
    ) RETURNING id, folio INTO v_movement_id, v_folio;

    -- Insertar journal_entry
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'administrative_movement',
        'administrative_movements', v_movement_id, 'Movimiento administrativo: ' || p_category::text,
        v_operator_id, v_owner_user_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_journal_id;

    -- Contabilización según categoría
    IF p_category = 'transfer_internal' THEN
        IF p_origin_resource_id IS NULL OR p_destination_resource_id IS NULL OR p_origin_resource_id = p_destination_resource_id THEN
            RAISE EXCEPTION 'INVALID_TRANSFER_RESOURCES: Traslado requiere origen y destino distintos.';
        END IF;

        SELECT * INTO v_out_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_origin_resource_id, p_amount_cents, 'OUTFLOW'
        );
        SELECT * INTO v_in_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_destination_resource_id, p_amount_cents, 'INFLOW'
        );

    ELSIF p_category = 'funding_in' THEN
        IF p_destination_resource_id IS NULL THEN
            RAISE EXCEPTION 'DESTINATION_REQUIRED: funding_in requiere destination_resource_id.';
        END IF;
        IF v_target_account_id IS NULL THEN
            SELECT id INTO v_target_account_id FROM public.chart_of_accounts
            WHERE business_id = p_business_id AND type IN ('clearing_control', 'equity')
            ORDER BY CASE WHEN type = 'clearing_control' THEN 0 ELSE 1 END
            LIMIT 1;
        END IF;

        SELECT * INTO v_in_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_destination_resource_id, p_amount_cents, 'INFLOW'
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_target_account_id, p_amount_cents, 'CREDIT'
        );

    ELSIF p_category = 'expense_out' THEN
        IF p_origin_resource_id IS NULL THEN
            RAISE EXCEPTION 'ORIGIN_REQUIRED: expense_out requiere origin_resource_id.';
        END IF;
        IF v_target_account_id IS NULL THEN
            SELECT id INTO v_target_account_id FROM public.chart_of_accounts
            WHERE business_id = p_business_id AND type = 'expense' LIMIT 1;
        END IF;

        SELECT * INTO v_out_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_origin_resource_id, p_amount_cents, 'OUTFLOW'
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_target_account_id, p_amount_cents, 'DEBIT'
        );

    ELSIF p_category = 'owner_capital_injection' THEN
        IF p_destination_resource_id IS NULL THEN
            RAISE EXCEPTION 'DESTINATION_REQUIRED: owner_capital_injection requiere destination_resource_id.';
        END IF;
        IF v_target_account_id IS NULL THEN
            SELECT id INTO v_target_account_id FROM public.chart_of_accounts
            WHERE business_id = p_business_id AND type = 'equity' LIMIT 1;
        END IF;

        SELECT * INTO v_in_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_destination_resource_id, p_amount_cents, 'INFLOW'
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_target_account_id, p_amount_cents, 'CREDIT'
        );

    ELSIF p_category = 'owner_drawing_withdrawal' THEN
        IF p_origin_resource_id IS NULL THEN
            RAISE EXCEPTION 'ORIGIN_REQUIRED: owner_drawing_withdrawal requiere origin_resource_id.';
        END IF;
        IF v_target_account_id IS NULL THEN
            SELECT id INTO v_target_account_id FROM public.chart_of_accounts
            WHERE business_id = p_business_id AND type = 'equity' LIMIT 1;
        END IF;

        SELECT * INTO v_out_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_origin_resource_id, p_amount_cents, 'OUTFLOW'
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_target_account_id, p_amount_cents, 'DEBIT'
        );

    ELSIF p_category = 'reconciliation_adjustment' THEN
        IF p_origin_resource_id IS NOT NULL THEN
            SELECT * INTO v_out_res FROM public.fn_post_financial_movement(
                p_business_id, v_journal_id, p_origin_resource_id, p_amount_cents, 'OUTFLOW'
            );
            IF v_target_account_id IS NULL THEN
                SELECT id INTO v_target_account_id FROM public.chart_of_accounts
                WHERE business_id = p_business_id AND code = 'CUSTODY_DISCREPANCY_SUSPENSE' LIMIT 1;
            END IF;
            PERFORM public.fn_post_economic_movement(
                p_business_id, v_journal_id, v_target_account_id, p_amount_cents, 'DEBIT'
            );
        ELSIF p_destination_resource_id IS NOT NULL THEN
            SELECT * INTO v_in_res FROM public.fn_post_financial_movement(
                p_business_id, v_journal_id, p_destination_resource_id, p_amount_cents, 'INFLOW'
            );
            IF v_target_account_id IS NULL THEN
                SELECT id INTO v_target_account_id FROM public.chart_of_accounts
                WHERE business_id = p_business_id AND code = 'CUSTODY_DISCREPANCY_SUSPENSE' LIMIT 1;
            END IF;
            PERFORM public.fn_post_economic_movement(
                p_business_id, v_journal_id, v_target_account_id, p_amount_cents, 'CREDIT'
            );
        END IF;
    END IF;

    v_response := jsonb_build_object(
        'success', true,
        'movement_id', v_movement_id,
        'folio', v_folio,
        'journal_entry_id', v_journal_id,
        'entry_number', v_entry_num,
        'category', p_category,
        'amount_cents', p_amount_cents
    );

    UPDATE public.idempotency_records
    SET status = 'COMPLETED',
        response_payload = v_response,
        completed_at = clock_timestamp(),
        locked_by_pid = NULL
    WHERE id = v_idem_id;

    RETURN v_response;
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_register_administrative_movement FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_register_administrative_movement TO authenticated, service_role, cash_control_app;
