-- ==============================================================================
-- Cash-Control V2 — Soporte de sesión web autenticada en rpc_register_customer_operation
-- ==============================================================================
-- Alinea Depósitos y Retiros con Fondos del negocio, Retiros pendientes y Otros:
-- acepta (1) token de sesión operativa de terminal, (2) PIN de operador o
-- (3) sesión web autenticada del Dueño/Co-Dueño (auth.uid() = owner_user_id)
-- verificando turno abierto y participación activa del operador.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.rpc_register_customer_operation(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_type public.operation_type,
    p_amount_cents BIGINT,
    p_source_resource_id UUID,
    p_destination_resource_id UUID,
    p_sender_name TEXT,
    p_receiver_name TEXT,
    p_session_token TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_operator_pin TEXT DEFAULT NULL,
    p_customer_account_ref TEXT DEFAULT NULL,
    p_bank_folio TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_commission_override_cents BIGINT DEFAULT NULL,
    p_supervisor_pin TEXT DEFAULT NULL,
    p_supervisor_member_id UUID DEFAULT NULL,
    p_commission_mode TEXT DEFAULT 'deposited'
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
    v_rule RECORD;
    v_commission_cents BIGINT;
    v_total_cents BIGINT;
    v_src_cents BIGINT;
    v_dst_cents BIGINT;
    v_commission_snapshot JSONB := '{}'::jsonb;
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_entry_num BIGINT;
    v_operation_id UUID;
    v_journal_id UUID;
    v_src_move RECORD;
    v_dst_move RECORD;
    v_rev_account_id UUID;
    v_folio TEXT;
    v_response JSONB;
BEGIN
    -- 0. Validar modo de comisión
    IF p_commission_mode IS NULL OR trim(p_commission_mode) = '' THEN
        p_commission_mode := 'deposited';
    ELSIF p_commission_mode NOT IN ('deposited', 'cash', 'deducted') THEN
        RAISE EXCEPTION 'INVALID_COMMISSION_MODE: Modo de comisión % no reconocido. Debe ser deposited, cash o deducted.', p_commission_mode
            USING ERRCODE = 'check_violation';
    END IF;

    -- 1. Validar empresa y sesión del dueño
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses WHERE id = p_business_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa % no encontrada.', p_business_id;
    END IF;

    IF v_auth_uid IS NOT NULL AND v_auth_uid != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Usuario autenticado no tiene acceso a esta empresa.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- 2. Resolver identidad de operador y turno activo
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
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación para este operador.';
        END IF;
        v_operator_id := p_operator_member_id;
    ELSIF v_auth_uid IS NOT NULL AND v_auth_uid = v_owner_user_id THEN
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id
          AND s.workstation_id = p_workstation_id
          AND s.status = 'open'
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación indicada.';
        END IF;

        IF p_operator_member_id IS NOT NULL THEN
            SELECT bm.id, bm.role, bm.status
            INTO v_operator_id, v_member_role, v_member_status
            FROM public.business_members bm
            WHERE bm.id = p_operator_member_id AND bm.business_id = p_business_id;
            IF NOT FOUND OR v_member_status != 'active' THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: Operador inactivo o no encontrado.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF v_member_role NOT IN ('owner', 'manager') THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.shift_participants sp
                    WHERE sp.shift_id = v_shift_id
                      AND sp.member_id = v_operator_id
                      AND sp.status = 'active'
                ) THEN
                    RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno para registrar operaciones.'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSE
            SELECT bm.id, bm.role
            INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id
              AND bm.role = 'owner'
              AND bm.status = 'active'
            LIMIT 1;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: No se encontró un operador titular activo.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa, token de terminal o credenciales de operador.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- 3. Normalizar payload y verificar protocolo de idempotencia
    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia no vacía.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_req_payload := jsonb_build_object(
        'type', p_type,
        'amount_cents', p_amount_cents,
        'source_resource_id', p_source_resource_id,
        'destination_resource_id', p_destination_resource_id,
        'sender_name', p_sender_name,
        'receiver_name', p_receiver_name,
        'commission_override_cents', p_commission_override_cents,
        'commission_mode', p_commission_mode
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_register_customer_operation', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_register_customer_operation' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para RPC %, original %.',
                    'rpc_register_customer_operation', v_idem_rpc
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

    -- 4. Validaciones de montos y recursos
    IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: El monto de la operación debe ser mayor a cero (recibido: %).', p_amount_cents
            USING ERRCODE = 'check_violation';
    END IF;

    IF p_source_resource_id = p_destination_resource_id THEN
        RAISE EXCEPTION 'DISTINCT_RESOURCES_REQUIRED: El recurso origen y destino deben ser distintos.'
            USING ERRCODE = 'check_violation';
    END IF;

    -- 5. Cálculo determinista de comisiones
    IF p_commission_override_cents IS NOT NULL THEN
        IF v_member_role = 'cashier' AND (p_supervisor_member_id IS NULL OR p_supervisor_pin IS NULL) THEN
            RAISE EXCEPTION 'SUPERVISOR_REQUIRED_FOR_COMMISSION_OVERRIDE: Cajero requiere PIN de supervisor para sobreescribir comisión.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
        v_commission_cents := p_commission_override_cents;
        v_commission_snapshot := jsonb_build_object(
            'type', 'manual_override',
            'amount_cents', v_commission_cents,
            'commission_mode', p_commission_mode
        );
    ELSE
        SELECT id, fixed_fee_cents, percentage_fee_bps
        INTO v_rule
        FROM public.commission_rules
        WHERE business_id = p_business_id
          AND operation_type = p_type
          AND is_active = true
          AND p_amount_cents >= min_amount_cents
          AND p_amount_cents <= max_amount_cents
          AND effective_from <= clock_timestamp()
          AND (effective_to IS NULL OR effective_to > clock_timestamp())
        ORDER BY effective_from DESC, min_amount_cents DESC, created_at DESC, id ASC
        LIMIT 1;

        IF FOUND THEN
            v_commission_cents := v_rule.fixed_fee_cents + (p_amount_cents * v_rule.percentage_fee_bps) / 10000;
            v_commission_snapshot := jsonb_build_object(
                'rule_id', v_rule.id,
                'fixed_fee_cents', v_rule.fixed_fee_cents,
                'percentage_fee_bps', v_rule.percentage_fee_bps,
                'calculated_cents', v_commission_cents,
                'commission_mode', p_commission_mode
            );
        ELSE
            RAISE EXCEPTION 'NO_COMMISSION_RULE_FOR_AMOUNT: No existe regla de comisión configurada para el monto % en operación %.', p_amount_cents, p_type
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    v_total_cents := p_amount_cents + v_commission_cents;

    -- 6. Validación de límites operativos
    PERFORM public.fn_evaluate_operational_limit(
        p_business_id, v_operator_id, p_type::text, p_amount_cents, p_supervisor_pin, p_supervisor_member_id
    );

    -- 7. Generar folios y número de asiento
    v_folio := 'OP-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS-') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);

    -- 8. Insertar cabecera de operación
    INSERT INTO public.operations (
        business_id, shift_id, folio, type, origin, status,
        amount_cents, commission_cents,
        sender_name, receiver_name, customer_account_ref, bank_folio,
        source_resource_id, destination_resource_id,
        commission_snapshot, operator_member_id, auth_user_id, notes, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, p_type, 'NORMAL', 'completed',
        p_amount_cents, v_commission_cents,
        p_sender_name, p_receiver_name, p_customer_account_ref, p_bank_folio,
        p_source_resource_id, p_destination_resource_id,
        v_commission_snapshot, v_operator_id, v_owner_user_id, p_notes, clock_timestamp()
    ) RETURNING id INTO v_operation_id;

    -- 9. Insertar asiento de diario (Journal Entry)
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'customer_operation',
        'operations', v_operation_id, p_type::text || ' cliente: ' || p_sender_name || ' -> ' || p_receiver_name,
        v_operator_id, v_owner_user_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_journal_id;

    -- 10. Determinar montos financieros según tipo y modo de comisión
    IF p_type = 'withdrawal' AND p_commission_mode IN ('cash', 'deducted') THEN
        IF p_amount_cents < v_commission_cents THEN
            RAISE EXCEPTION 'INVALID_OPERATION_AMOUNT: El monto del retiro (%) no puede ser menor a la comisión cobrada (%).', p_amount_cents, v_commission_cents
                USING ERRCODE = 'check_violation';
        END IF;
        v_src_cents := p_amount_cents;
        v_dst_cents := p_amount_cents - v_commission_cents;
    ELSE
        v_src_cents := v_total_cents;
        v_dst_cents := p_amount_cents;
    END IF;

    -- Origen: INFLOW de v_src_cents
    SELECT * INTO v_src_move
    FROM public.fn_post_financial_movement(
        p_business_id, v_journal_id, p_source_resource_id, v_src_cents, 'INFLOW'
    );

    -- Destino: OUTFLOW de v_dst_cents
    SELECT * INTO v_dst_move
    FROM public.fn_post_financial_movement(
        p_business_id, v_journal_id, p_destination_resource_id, v_dst_cents, 'OUTFLOW'
    );

    -- 11. Asentar comisión económica en REV_COMMISSIONS si existe
    IF v_commission_cents > 0 THEN
        SELECT id INTO v_rev_account_id
        FROM public.chart_of_accounts
        WHERE business_id = p_business_id AND (code = 'REV_COMMISSIONS' OR type = 'revenue')
        ORDER BY CASE WHEN code = 'REV_COMMISSIONS' THEN 1 ELSE 2 END
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Cuenta REV_COMMISSIONS no configurada para el negocio.'
                USING ERRCODE = 'foreign_key_violation';
        END IF;

        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_rev_account_id, v_commission_cents, 'CREDIT'
        );
    END IF;

    -- 12. Construir respuesta y guardar en idempotency_records
    v_response := jsonb_build_object(
        'success', true,
        'operation_id', v_operation_id,
        'folio', v_folio,
        'journal_entry_id', v_journal_id,
        'entry_number', v_entry_num,
        'amount_cents', p_amount_cents,
        'commission_cents', v_commission_cents,
        'total_cents', v_total_cents,
        'commission_mode', p_commission_mode,
        'source_resource', jsonb_build_object(
            'resource_id', p_source_resource_id,
            'direction', 'INFLOW',
            'amount_cents', v_src_cents,
            'sequence', v_src_move.entry_sequence,
            'balance_after_cents', v_src_move.balance_after_cents
        ),
        'destination_resource', jsonb_build_object(
            'resource_id', p_destination_resource_id,
            'direction', 'OUTFLOW',
            'amount_cents', v_dst_cents,
            'sequence', v_dst_move.entry_sequence,
            'balance_after_cents', v_dst_move.balance_after_cents
        )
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

REVOKE ALL ON FUNCTION public.rpc_register_customer_operation FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_register_customer_operation TO authenticated, service_role, cash_control_app;
