-- Migración Paso 3: Fondos del negocio V2 (rpc_register_administrative_movement con soporte web Dueño/Co-Dueño y participantes activos)

-- 1. Actualizar fn_evaluate_operational_limit para exentar también a Co-Dueños (manager)
CREATE OR REPLACE FUNCTION public.fn_evaluate_operational_limit(
    p_business_id UUID,
    p_operator_member_id UUID,
    p_action_type TEXT,
    p_amount_cents BIGINT,
    p_supervisor_pin TEXT DEFAULT NULL,
    p_supervisor_member_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role public.business_member_role;
    v_limit RECORD;
    v_requires_supervisor BOOLEAN := false;
    v_cumulative_today BIGINT := 0;
BEGIN
    SELECT role INTO v_role
    FROM public.business_members
    WHERE id = p_operator_member_id AND business_id = p_business_id;

    -- Dueño y Co-Dueño (manager) no tienen restricciones de límite operativo
    IF v_role IN ('owner', 'manager') THEN
        RETURN p_operator_member_id;
    END IF;

    SELECT max_amount_per_event_cents, max_daily_cumulative_cents, requires_supervisor_approval
    INTO v_limit
    FROM public.business_operational_limits
    WHERE business_id = p_business_id AND role = v_role AND action_type = p_action_type;

    IF FOUND THEN
        IF p_amount_cents > v_limit.max_amount_per_event_cents THEN
            v_requires_supervisor := true;
        END IF;

        IF v_limit.requires_supervisor_approval THEN
            v_requires_supervisor := true;
        END IF;

        SELECT COALESCE(SUM(amount_cents), 0) INTO v_cumulative_today
        FROM public.operations
        WHERE business_id = p_business_id
          AND operator_member_id = p_operator_member_id
          AND created_at >= date_trunc('day', clock_timestamp())
          AND status IN ('completed', 'pending_cash_delivery');

        IF (v_cumulative_today + p_amount_cents) > v_limit.max_daily_cumulative_cents THEN
            v_requires_supervisor := true;
        END IF;
    END IF;

    IF v_requires_supervisor THEN
        IF p_supervisor_member_id IS NULL OR p_supervisor_pin IS NULL OR p_supervisor_pin = '' THEN
            RAISE EXCEPTION 'OPERATIONAL_LIMIT_EXCEEDED: Operación excede límites de rol % para % (monto: % céntimos). Requiere autorización y PIN de supervisor.',
                v_role, p_action_type, p_amount_cents
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.business_members bm
            WHERE bm.id = p_supervisor_member_id
              AND bm.business_id = p_business_id
              AND bm.role IN ('manager', 'owner')
              AND bm.status = 'active'
        ) THEN
            RAISE EXCEPTION 'INVALID_SUPERVISOR: El miembro autorizador no posee rango de supervisor/owner o no está activo.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        IF NOT public.fn_verify_member_pin(p_business_id, p_supervisor_member_id, p_supervisor_pin) THEN
            RAISE EXCEPTION 'INVALID_SUPERVISOR_PIN: PIN de supervisor inválido o no coincide.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        RETURN p_supervisor_member_id;
    END IF;

    RETURN p_operator_member_id;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_evaluate_operational_limit FROM PUBLIC, anon, authenticated, service_role;

-- 2. Actualizar rpc_register_administrative_movement:
--    - Soporta autenticación por sesión web de Dueño/Co-Dueño (v_auth_uid = v_owner_user_id)
--      validando que el operador sea Dueño/Co-Dueño activo o participante activo del turno abierto.
--    - Permite owner_capital_injection y owner_drawing_withdrawal a Dueño (owner) y Co-Dueño (manager).
--    - Mantiene compatibilidad total con p_session_token y p_operator_member_id + p_operator_pin.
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
    v_shift_id UUID;
    v_member_role public.business_member_role;
    v_member_status TEXT;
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

    -- Resolver identidad de operador y turno abierto
    IF p_session_token IS NOT NULL AND trim(p_session_token) != '' THEN
        SELECT operator_member_id, shift_id, member_role
        INTO v_operator_id, v_shift_id, v_member_role
        FROM public.fn_verify_terminal_session(p_business_id, p_workstation_id, p_session_token, p_operator_member_id);
    ELSIF p_operator_member_id IS NOT NULL AND p_operator_pin IS NOT NULL AND trim(p_operator_pin) != '' THEN
        IF NOT public.fn_verify_member_pin(p_business_id, p_operator_member_id, p_operator_pin) THEN
            RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: PIN de operador incorrecto o miembro inactivo.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
        SELECT s.id, bm.role INTO v_shift_id, v_member_role
        FROM public.shifts s
        JOIN public.business_members bm ON bm.id = p_operator_member_id AND bm.business_id = p_business_id
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación indicada.';
        END IF;
        v_operator_id := p_operator_member_id;
    ELSIF v_auth_uid IS NOT NULL AND v_auth_uid = v_owner_user_id THEN
        -- Sesión web autenticada (Dueño o Co-Dueño de la terminal)
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id
          AND s.workstation_id = p_workstation_id
          AND s.status = 'open'
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: Inicia un turno en la estación para registrar movimientos de fondos.';
        END IF;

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

            -- Si es cajero, debe tener participación activa en el turno abierto
            IF v_member_role NOT IN ('owner', 'manager') THEN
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
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa, token de terminal o credenciales de operador.';
    END IF;

    -- Permisos específicos por categoría patrimonial (Dueño y Co-Dueño)
    IF p_category IN ('owner_capital_injection', 'owner_drawing_withdrawal') THEN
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

    -- Insertar administrative_movements
    INSERT INTO public.administrative_movements (
        business_id, shift_id, folio, category, amount_cents,
        origin_resource_id, destination_resource_id,
        voucher_url, notes, operator_member_id, auth_user_id, authorized_by_member_id, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, p_category, p_amount_cents,
        p_origin_resource_id, p_destination_resource_id,
        p_voucher_url, p_notes, v_operator_id, v_owner_user_id, p_authorized_by_member_id, clock_timestamp()
    ) RETURNING id INTO v_movement_id;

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
