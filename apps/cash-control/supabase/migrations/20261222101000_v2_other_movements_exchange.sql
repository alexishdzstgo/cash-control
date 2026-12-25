-- ==============================================================================
-- Migración V2 #19: Módulo "Otros" — Modalidades atómicas Banco ↔ Caja
-- ==============================================================================
-- Agrega soporte atómico en un solo folio OTR para:
--   1. 'bank_in_cash_out' (Cobro de tienda por banco: Banco + / Caja -)
--   2. 'bank_out_cash_in' (Pago de tienda desde banco: Banco - / Caja +)
-- manteniendo 100% compatibilidad con 'income' y 'expense'.
--
-- Contablemente, los canjes Banco ↔ Caja generan un asiento balanceado con
-- N=2 líneas financieras (+monto y -monto) y M=0 líneas económicas:
--   - Capital operativo total: $0.00 (neutro, sin falsos puntos rojos)
--   - Ganancias por comisiones: $0.00
--   - Auditoría bancaria: refleja exactamente el abono (+) o cargo (-) del banco
--   - Corte de caja: refleja automáticamente la salida (-) o entrada (+) en Caja
-- ==============================================================================

-- 1. Columna counterpart_resource_id y constraints en public.other_movements
ALTER TABLE public.other_movements
  ADD COLUMN IF NOT EXISTS counterpart_resource_id UUID NULL;

DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  -- Reemplazar check de direction para aceptar las 4 modalidades
  SELECT conname INTO v_con_name
  FROM pg_constraint
  WHERE conrelid = 'public.other_movements'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%direction%';
  IF v_con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.other_movements DROP CONSTRAINT %I', v_con_name);
  END IF;

  ALTER TABLE public.other_movements
    ADD CONSTRAINT other_movements_direction_check
    CHECK (direction IN ('income', 'expense', 'bank_in_cash_out', 'bank_out_cash_in'));

  -- FK compuesta de contrapartida (tenant-safe)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.other_movements'::regclass
      AND conname = 'fk_other_movements_counterpart_resource'
  ) THEN
    ALTER TABLE public.other_movements
      ADD CONSTRAINT fk_other_movements_counterpart_resource
      FOREIGN KEY (business_id, counterpart_resource_id)
      REFERENCES public.treasury_resources(business_id, id) ON DELETE RESTRICT;
  END IF;

  -- Invariante entre direction y counterpart_resource_id
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.other_movements'::regclass
      AND conname = 'chk_other_movements_counterpart'
  ) THEN
    ALTER TABLE public.other_movements
      DROP CONSTRAINT chk_other_movements_counterpart;
  END IF;

  ALTER TABLE public.other_movements
    ADD CONSTRAINT chk_other_movements_counterpart
    CHECK (
      (direction IN ('income', 'expense') AND counterpart_resource_id IS NULL)
      OR
      (
        direction IN ('bank_in_cash_out', 'bank_out_cash_in')
        AND counterpart_resource_id IS NOT NULL
        AND counterpart_resource_id != resource_id
      )
    );
END;
$$;

-- 2. Actualizar validador contable dedicado para asientos 'other_movement'
CREATE OR REPLACE FUNCTION public.fn_validate_other_movement_journal(p_journal_id pg_catalog.uuid)
RETURNS pg_catalog.bool
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_journal RECORD;
    v_mov RECORD;
    v_fin_sum pg_catalog.int8;
    v_fin_count pg_catalog.int8;
    v_econ_sum pg_catalog.int8;
    v_econ_count pg_catalog.int8;
    v_expected_fin_dir public.financial_direction;
    v_expected_cp_dir public.financial_direction;
    v_expected_econ_dir public.economic_direction;
BEGIN
    SELECT j.id, j.entry_number, j.entry_type, j.business_id, j.source_entity, j.source_id
    INTO v_journal
    FROM public.journal_entries j
    WHERE j.id = p_journal_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Violación de integridad: El asiento contable ID % no existe.', p_journal_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF v_journal.source_entity NOT IN ('other_movements', 'other_movement_reversals') THEN
        RAISE EXCEPTION 'Violación semántica: Los asientos other_movement deben referenciar a other_movements o other_movement_reversals (recibido: %).',
            v_journal.source_entity
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    SELECT m.direction, m.resource_id, m.counterpart_resource_id, m.amount_cents
    INTO v_mov
    FROM public.other_movements m
    WHERE m.id = v_journal.source_id AND m.business_id = v_journal.business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Violación de integridad: El movimiento Otros (ID %) no existe o pertenece a otro negocio.',
            v_journal.source_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    SELECT
        (SELECT COALESCE(pg_catalog.sum(fl.signed_amount_cents), 0) FROM public.financial_ledger_entries fl WHERE fl.journal_entry_id = p_journal_id),
        (SELECT pg_catalog.count(fl.id) FROM public.financial_ledger_entries fl WHERE fl.journal_entry_id = p_journal_id),
        (SELECT COALESCE(pg_catalog.sum(el.signed_amount_cents), 0) FROM public.economic_ledger_entries el WHERE el.journal_entry_id = p_journal_id),
        (SELECT pg_catalog.count(el.id) FROM public.economic_ledger_entries el WHERE el.journal_entry_id = p_journal_id)
    INTO v_fin_sum, v_fin_count, v_econ_sum, v_econ_count;

    IF v_mov.direction IN ('income', 'expense') THEN
        IF v_fin_count != 1 OR v_econ_count != 1 THEN
            RAISE EXCEPTION 'Violación semántica: other_movement directo requiere exactamente 1 línea de tesorería (N=1) y 1 línea puente (M=1).'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_journal.source_entity = 'other_movements' THEN
            IF v_mov.direction = 'income' THEN
                v_expected_fin_dir := 'INFLOW'::public.financial_direction;
                v_expected_econ_dir := 'CREDIT'::public.economic_direction;
            ELSE
                v_expected_fin_dir := 'OUTFLOW'::public.financial_direction;
                v_expected_econ_dir := 'DEBIT'::public.economic_direction;
            END IF;
        ELSE
            IF v_mov.direction = 'income' THEN
                v_expected_fin_dir := 'OUTFLOW'::public.financial_direction;
                v_expected_econ_dir := 'DEBIT'::public.economic_direction;
            ELSE
                v_expected_fin_dir := 'INFLOW'::public.financial_direction;
                v_expected_econ_dir := 'CREDIT'::public.economic_direction;
            END IF;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.financial_ledger_entries fl
            WHERE fl.journal_entry_id = p_journal_id
              AND fl.resource_id = v_mov.resource_id
              AND fl.direction = v_expected_fin_dir
              AND fl.amount_cents = v_mov.amount_cents
        ) THEN
            RAISE EXCEPTION 'Violación semántica: La línea de tesorería de other_movement no coincide con el recurso, dirección o monto.'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.economic_ledger_entries el
            JOIN public.chart_of_accounts coa ON coa.id = el.account_id
            WHERE el.journal_entry_id = p_journal_id
              AND coa.type = 'clearing_control'
              AND el.direction = v_expected_econ_dir
              AND el.amount_cents = v_mov.amount_cents
        ) THEN
            RAISE EXCEPTION 'Violación semántica: other_movement exige contrapartida clearing_control (sin afectar ganancias ni gastos).'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF (v_fin_sum + v_econ_sum) != 0 THEN
            RAISE EXCEPTION 'Violación de balance contable: El asiento other_movement ID % está desbalanceado.',
                v_journal.id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
    ELSE
        -- Modalidad canje atómico Banco ↔ Caja (N=2 líneas financieras, M=0 líneas económicas, suma neta = 0)
        IF v_fin_count != 2 OR v_econ_count != 0 THEN
            RAISE EXCEPTION 'Violación semántica: un canje Banco ↔ Caja en Otros requiere exactamente 2 líneas de tesorería (N=2) y 0 líneas económicas (M=0).'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_mov.counterpart_resource_id IS NULL THEN
            RAISE EXCEPTION 'Violación semántica: falta el recurso de contrapartida (Caja) en el canje de Otros.'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_journal.source_entity = 'other_movements' THEN
            IF v_mov.direction = 'bank_in_cash_out' THEN
                v_expected_fin_dir := 'INFLOW'::public.financial_direction;
                v_expected_cp_dir := 'OUTFLOW'::public.financial_direction;
            ELSE
                v_expected_fin_dir := 'OUTFLOW'::public.financial_direction;
                v_expected_cp_dir := 'INFLOW'::public.financial_direction;
            END IF;
        ELSE
            IF v_mov.direction = 'bank_in_cash_out' THEN
                v_expected_fin_dir := 'OUTFLOW'::public.financial_direction;
                v_expected_cp_dir := 'INFLOW'::public.financial_direction;
            ELSE
                v_expected_fin_dir := 'INFLOW'::public.financial_direction;
                v_expected_cp_dir := 'OUTFLOW'::public.financial_direction;
            END IF;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.financial_ledger_entries fl
            WHERE fl.journal_entry_id = p_journal_id
              AND fl.resource_id = v_mov.resource_id
              AND fl.direction = v_expected_fin_dir
              AND fl.amount_cents = v_mov.amount_cents
        ) THEN
            RAISE EXCEPTION 'Violación semántica: La línea bancaria del canje en Otros no coincide con recurso, dirección o monto.'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.financial_ledger_entries fl
            WHERE fl.journal_entry_id = p_journal_id
              AND fl.resource_id = v_mov.counterpart_resource_id
              AND fl.direction = v_expected_cp_dir
              AND fl.amount_cents = v_mov.amount_cents
        ) THEN
            RAISE EXCEPTION 'Violación semántica: La línea de caja del canje en Otros no coincide con recurso, dirección o monto.'
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_fin_sum != 0 THEN
            RAISE EXCEPTION 'Violación de balance contable: El asiento canje other_movement ID % no suma cero.',
                v_journal.id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;
    END IF;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validate_other_movement_journal(pg_catalog.uuid) FROM PUBLIC, anon, authenticated, service_role;

-- 3. Actualizar RPC 1: rpc_register_other_movement (misma firma de 11 argumentos)
CREATE OR REPLACE FUNCTION public.rpc_register_other_movement(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_direction TEXT,
    p_resource_id UUID,
    p_amount_cents BIGINT,
    p_reason TEXT,
    p_reference TEXT DEFAULT NULL,
    p_session_token TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_operator_pin TEXT DEFAULT NULL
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
    v_clean_direction TEXT := lower(trim(COALESCE(p_direction, '')));
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_clean_reference TEXT := NULLIF(trim(COALESCE(p_reference, '')), '');
    v_is_exchange BOOLEAN := false;
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_res RECORD;
    v_cash_id UUID := NULL;
    v_cash_name TEXT := NULL;
    v_clearing_account_id UUID;
    v_folio TEXT;
    v_movement_id UUID;
    v_entry_num BIGINT;
    v_journal_id UUID;
    v_journal_concept TEXT;
    v_fin_res RECORD;
    v_cp_fin_res RECORD;
    v_response JSONB;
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

    IF v_clean_direction NOT IN ('income', 'expense', 'bank_in_cash_out', 'bank_out_cash_in') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Tipo de movimiento inválido para Otros.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_is_exchange := v_clean_direction IN ('bank_in_cash_out', 'bank_out_cash_in');

    IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: El monto debe ser mayor a $0.00.'
            USING ERRCODE = 'check_violation';
    END IF;

    IF length(v_clean_reason) < 3 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Describe el motivo o concepto del movimiento (mínimo 3 caracteres).'
            USING ERRCODE = 'check_violation';
    END IF;

    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    -- Resolver operador y turno abierto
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
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: Abre un turno en la estación antes de registrar movimientos en Otros.';
        END IF;

        IF p_operator_member_id IS NOT NULL THEN
            SELECT bm.id, bm.role, bm.status INTO v_operator_id, v_member_role, v_member_status
            FROM public.business_members bm
            WHERE bm.id = p_operator_member_id AND bm.business_id = p_business_id;
            IF NOT FOUND OR v_member_status != 'active' THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: Operador inactivo o no encontrado.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF v_member_role NOT IN ('owner', 'manager') THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.shift_participants sp
                    WHERE sp.shift_id = v_shift_id AND sp.member_id = v_operator_id AND sp.status = 'active'
                ) THEN
                    RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno para registrar movimientos.'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id AND bm.role = 'owner' AND bm.status = 'active'
            LIMIT 1;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa para registrar el movimiento.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Idempotencia
    v_req_payload := jsonb_build_object(
        'direction', v_clean_direction,
        'resource_id', p_resource_id,
        'amount_cents', p_amount_cents,
        'reason', v_clean_reason,
        'reference', v_clean_reference
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_register_other_movement', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_register_other_movement' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para otra operación.'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros distintos.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando este movimiento.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    -- Resolver caja física si es modalidad de canje Banco ↔ Caja
    IF v_is_exchange THEN
        SELECT id, name INTO v_cash_id, v_cash_name
        FROM public.treasury_resources
        WHERE business_id = p_business_id
          AND type = 'cash_box'
          AND is_active = true
        ORDER BY created_at ASC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'RESOURCE_NOT_FOUND: No se encontró una caja física activa para completar el canje.';
        END IF;

        -- Bloquear ambos recursos en orden determinístico por ID para evitar deadlocks
        PERFORM 1
        FROM public.treasury_resources
        WHERE business_id = p_business_id
          AND id IN (p_resource_id, v_cash_id)
        ORDER BY id ASC
        FOR UPDATE;
    ELSE
        PERFORM 1
        FROM public.treasury_resources
        WHERE id = p_resource_id AND business_id = p_business_id
        FOR UPDATE;
    END IF;

    SELECT id, code, name, type, current_balance_cents, is_active
    INTO v_res
    FROM public.treasury_resources
    WHERE id = p_resource_id AND business_id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: La cuenta seleccionada no existe en esta empresa.';
    END IF;
    IF NOT v_res.is_active THEN
        RAISE EXCEPTION 'RESOURCE_INACTIVE: La cuenta "%" está inactiva y no puede recibir movimientos.', v_res.name;
    END IF;
    IF v_is_exchange AND v_res.type != 'bank_account' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Para un cobro o pago de tienda con canje en caja debes seleccionar una cuenta bancaria.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_folio := 'OTR-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS-') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO public.other_movements (
        business_id, shift_id, folio, direction, resource_id, counterpart_resource_id,
        amount_cents, reason, reference, status, created_by_member_id, created_at, updated_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, v_clean_direction, p_resource_id, v_cash_id,
        p_amount_cents, v_clean_reason, v_clean_reference, 'active', v_operator_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id, folio INTO v_movement_id, v_folio;

    v_journal_concept := CASE v_clean_direction
        WHEN 'bank_in_cash_out' THEN 'Cobro de tienda por banco: ' || v_clean_reason
        WHEN 'bank_out_cash_in' THEN 'Pago de tienda desde banco: ' || v_clean_reason
        WHEN 'income' THEN 'Otro ingreso: ' || v_clean_reason
        ELSE 'Otro egreso: ' || v_clean_reason
    END;

    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id,
        v_shift_id,
        v_entry_num,
        'other_movement'::public.journal_entry_type,
        'other_movements',
        v_movement_id,
        v_journal_concept,
        v_operator_id,
        v_owner_user_id,
        clock_timestamp(),
        clock_timestamp()
    ) RETURNING id INTO v_journal_id;

    IF v_clean_direction = 'bank_in_cash_out' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_resource_id, p_amount_cents, 'INFLOW'::public.financial_direction
        );
        SELECT * INTO v_cp_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, v_cash_id, p_amount_cents, 'OUTFLOW'::public.financial_direction
        );
    ELSIF v_clean_direction = 'bank_out_cash_in' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_resource_id, p_amount_cents, 'OUTFLOW'::public.financial_direction
        );
        SELECT * INTO v_cp_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, v_cash_id, p_amount_cents, 'INFLOW'::public.financial_direction
        );
    ELSIF v_clean_direction = 'income' THEN
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_resource_id, p_amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_clearing_account_id, p_amount_cents, 'CREDIT'::public.economic_direction
        );
    ELSE
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_resource_id, p_amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_clearing_account_id, p_amount_cents, 'DEBIT'::public.economic_direction
        );
    END IF;

    UPDATE public.other_movements
    SET journal_entry_id = v_journal_id,
        updated_at = clock_timestamp()
    WHERE id = v_movement_id;

    v_response := jsonb_build_object(
        'success', true,
        'id', v_movement_id,
        'folio', v_folio,
        'shift_id', v_shift_id,
        'direction', v_clean_direction,
        'resource_id', p_resource_id,
        'resource_name', v_res.name,
        'counterpart_resource_id', v_cash_id,
        'counterpart_resource_name', v_cash_name,
        'amount_cents', p_amount_cents,
        'balance_after_cents', v_fin_res.balance_after_cents,
        'journal_entry_id', v_journal_id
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

REVOKE ALL ON FUNCTION public.rpc_register_other_movement FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_register_other_movement TO authenticated, service_role, cash_control_app;

-- 4. Actualizar RPC 2: rpc_reverse_other_movement (misma firma de 8 argumentos)
CREATE OR REPLACE FUNCTION public.rpc_reverse_other_movement(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_movement_id UUID,
    p_reversal_reason TEXT,
    p_session_token TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_operator_pin TEXT DEFAULT NULL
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
    v_clean_reason TEXT := trim(COALESCE(p_reversal_reason, ''));
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_mov RECORD;
    v_clearing_account_id UUID;
    v_entry_num BIGINT;
    v_rev_journal_id UUID;
    v_fin_res RECORD;
    v_response JSONB;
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

    IF length(v_clean_reason) < 3 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Indica el motivo de la reversión (mínimo 3 caracteres).'
            USING ERRCODE = 'check_violation';
    END IF;

    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    -- Resolver operador y turno abierto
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
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: Solo se pueden revertir movimientos mientras existe un turno abierto.';
        END IF;

        IF p_operator_member_id IS NOT NULL THEN
            SELECT bm.id, bm.role, bm.status INTO v_operator_id, v_member_role, v_member_status
            FROM public.business_members bm
            WHERE bm.id = p_operator_member_id AND bm.business_id = p_business_id;
            IF NOT FOUND OR v_member_status != 'active' THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: Operador inactivo o no encontrado.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF v_member_role NOT IN ('owner', 'manager') THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.shift_participants sp
                    WHERE sp.shift_id = v_shift_id AND sp.member_id = v_operator_id AND sp.status = 'active'
                ) THEN
                    RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno para revertir movimientos.'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id AND bm.role = 'owner' AND bm.status = 'active'
            LIMIT 1;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa para revertir el movimiento.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Idempotencia
    v_req_payload := jsonb_build_object(
        'movement_id', p_movement_id,
        'reversal_reason', v_clean_reason
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_reverse_other_movement', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_reverse_other_movement' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para otra operación.'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros distintos.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando esta reversión.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    -- Bloquear movimiento y validar que pertenezca al turno abierto y siga activo
    SELECT * INTO v_mov
    FROM public.other_movements
    WHERE id = p_movement_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El movimiento indicado no existe en esta empresa.';
    END IF;
    IF v_mov.status != 'active' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Este movimiento ya fue editado o revertido previamente.';
    END IF;
    IF v_mov.shift_id != v_shift_id THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Este movimiento pertenece a un turno cerrado y ya no puede revertirse por auditoría.';
    END IF;

    -- Bloquear todos los recursos implicados en orden determinístico
    PERFORM 1 FROM public.treasury_resources
    WHERE business_id = p_business_id
      AND (id = v_mov.resource_id OR id = v_mov.counterpart_resource_id)
    ORDER BY id ASC
    FOR UPDATE;

    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);

    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id,
        v_shift_id,
        v_entry_num,
        'other_movement'::public.journal_entry_type,
        'other_movement_reversals',
        v_mov.id,
        'Reversión ' || v_mov.folio || ': ' || v_clean_reason,
        v_operator_id,
        v_owner_user_id,
        clock_timestamp(),
        clock_timestamp()
    ) RETURNING id INTO v_rev_journal_id;

    -- Espejo exacto inverso según modalidad
    IF v_mov.direction = 'bank_in_cash_out' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.resource_id, v_mov.amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.counterpart_resource_id, v_mov.amount_cents, 'INFLOW'::public.financial_direction
        );
    ELSIF v_mov.direction = 'bank_out_cash_in' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.resource_id, v_mov.amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.counterpart_resource_id, v_mov.amount_cents, 'OUTFLOW'::public.financial_direction
        );
    ELSIF v_mov.direction = 'income' THEN
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.resource_id, v_mov.amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rev_journal_id, v_clearing_account_id, v_mov.amount_cents, 'DEBIT'::public.economic_direction
        );
    ELSE
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.resource_id, v_mov.amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rev_journal_id, v_clearing_account_id, v_mov.amount_cents, 'CREDIT'::public.economic_direction
        );
    END IF;

    UPDATE public.other_movements
    SET status = 'reversed',
        reversed_at = clock_timestamp(),
        reversed_by_member_id = v_operator_id,
        reversal_reason = v_clean_reason,
        reversal_journal_entry_id = v_rev_journal_id,
        updated_at = clock_timestamp()
    WHERE id = v_mov.id;

    v_response := jsonb_build_object(
        'success', true,
        'id', v_mov.id,
        'folio', v_mov.folio,
        'status', 'reversed',
        'reversal_journal_entry_id', v_rev_journal_id,
        'balance_after_cents', v_fin_res.balance_after_cents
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

REVOKE ALL ON FUNCTION public.rpc_reverse_other_movement FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reverse_other_movement TO authenticated, service_role, cash_control_app;

-- 5. Actualizar RPC 3: rpc_edit_other_movement (misma firma de 13 argumentos)
CREATE OR REPLACE FUNCTION public.rpc_edit_other_movement(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_movement_id UUID,
    p_new_direction TEXT,
    p_new_resource_id UUID,
    p_new_amount_cents BIGINT,
    p_new_reason TEXT,
    p_new_reference TEXT DEFAULT NULL,
    p_edit_reason TEXT DEFAULT NULL,
    p_session_token TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_operator_pin TEXT DEFAULT NULL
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
    v_clean_direction TEXT := lower(trim(COALESCE(p_new_direction, '')));
    v_clean_reason TEXT := trim(COALESCE(p_new_reason, ''));
    v_clean_reference TEXT := NULLIF(trim(COALESCE(p_new_reference, '')), '');
    v_clean_edit_reason TEXT := trim(COALESCE(p_edit_reason, ''));
    v_new_is_exchange BOOLEAN := false;
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_orig RECORD;
    v_new_res RECORD;
    v_new_cp_id UUID := NULL;
    v_new_cp_name TEXT := NULL;
    v_clearing_account_id UUID;
    v_rev_entry_num BIGINT;
    v_rev_journal_id UUID;
    v_rep_folio TEXT;
    v_rep_id UUID;
    v_rep_entry_num BIGINT;
    v_rep_journal_id UUID;
    v_rep_concept TEXT;
    v_fin_res RECORD;
    v_response JSONB;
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

    IF v_clean_direction NOT IN ('income', 'expense', 'bank_in_cash_out', 'bank_out_cash_in') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Tipo de movimiento inválido para Otros.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_new_is_exchange := v_clean_direction IN ('bank_in_cash_out', 'bank_out_cash_in');

    IF p_new_amount_cents IS NULL OR p_new_amount_cents <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: El nuevo monto debe ser mayor a $0.00.'
            USING ERRCODE = 'check_violation';
    END IF;

    IF length(v_clean_reason) < 3 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El motivo o concepto es obligatorio (mínimo 3 caracteres).'
            USING ERRCODE = 'check_violation';
    END IF;

    IF length(v_clean_edit_reason) < 3 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Indica el motivo de la edición (mínimo 3 caracteres).'
            USING ERRCODE = 'check_violation';
    END IF;

    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    -- Resolver operador y turno abierto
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
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: Solo se pueden editar movimientos mientras existe un turno abierto.';
        END IF;

        IF p_operator_member_id IS NOT NULL THEN
            SELECT bm.id, bm.role, bm.status INTO v_operator_id, v_member_role, v_member_status
            FROM public.business_members bm
            WHERE bm.id = p_operator_member_id AND bm.business_id = p_business_id;
            IF NOT FOUND OR v_member_status != 'active' THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: Operador inactivo o no encontrado.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF v_member_role NOT IN ('owner', 'manager') THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.shift_participants sp
                    WHERE sp.shift_id = v_shift_id AND sp.member_id = v_operator_id AND sp.status = 'active'
                ) THEN
                    RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno para editar movimientos.'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id AND bm.role = 'owner' AND bm.status = 'active'
            LIMIT 1;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa para editar el movimiento.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- Idempotencia
    v_req_payload := jsonb_build_object(
        'movement_id', p_movement_id,
        'new_direction', v_clean_direction,
        'new_resource_id', p_new_resource_id,
        'new_amount_cents', p_new_amount_cents,
        'new_reason', v_clean_reason,
        'new_reference', v_clean_reference,
        'edit_reason', v_clean_edit_reason
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_edit_other_movement', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_edit_other_movement' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para otra operación.'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros distintos.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando esta edición.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    -- Bloquear registro original
    SELECT * INTO v_orig
    FROM public.other_movements
    WHERE id = p_movement_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El movimiento a editar no existe en esta empresa.';
    END IF;
    IF v_orig.status != 'active' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Este movimiento ya fue editado o revertido previamente.';
    END IF;
    IF v_orig.shift_id != v_shift_id THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Este movimiento pertenece a un turno cerrado y ya no puede editarse por auditoría.';
    END IF;

    -- Verificar que haya al menos un cambio real
    IF v_orig.direction = v_clean_direction
       AND v_orig.resource_id = p_new_resource_id
       AND v_orig.amount_cents = p_new_amount_cents
       AND v_orig.reason = v_clean_reason
       AND COALESCE(v_orig.reference, '') = COALESCE(v_clean_reference, '') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: No se detectaron cambios respecto al movimiento original.';
    END IF;

    -- Resolver caja física si la nueva modalidad es canje
    IF v_new_is_exchange THEN
        SELECT id, name INTO v_new_cp_id, v_new_cp_name
        FROM public.treasury_resources
        WHERE business_id = p_business_id
          AND type = 'cash_box'
          AND is_active = true
        ORDER BY created_at ASC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'RESOURCE_NOT_FOUND: No se encontró una caja física activa para completar el canje.';
        END IF;
    END IF;

    -- Bloquear todos los recursos implicados (originales y nuevos) en orden determinístico
    PERFORM 1
    FROM public.treasury_resources
    WHERE business_id = p_business_id
      AND (
        id = v_orig.resource_id
        OR id = v_orig.counterpart_resource_id
        OR id = p_new_resource_id
        OR id = v_new_cp_id
      )
    ORDER BY id ASC
    FOR UPDATE;

    SELECT id, name, type, is_active INTO v_new_res
    FROM public.treasury_resources
    WHERE id = p_new_resource_id AND business_id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: La nueva cuenta seleccionada no existe en esta empresa.';
    END IF;
    IF NOT v_new_res.is_active THEN
        RAISE EXCEPTION 'RESOURCE_INACTIVE: La cuenta "%" está inactiva.', v_new_res.name;
    END IF;
    IF v_new_is_exchange AND v_new_res.type != 'bank_account' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Para un cobro o pago de tienda con canje en caja debes seleccionar una cuenta bancaria.'
            USING ERRCODE = 'check_violation';
    END IF;

    -- Paso 1: Reversión espejo exacta del movimiento original
    v_rev_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id,
        v_shift_id,
        v_rev_entry_num,
        'other_movement'::public.journal_entry_type,
        'other_movement_reversals',
        v_orig.id,
        'Reversión por edición ' || v_orig.folio || ': ' || v_clean_edit_reason,
        v_operator_id,
        v_owner_user_id,
        clock_timestamp(),
        clock_timestamp()
    ) RETURNING id INTO v_rev_journal_id;

    IF v_orig.direction = 'bank_in_cash_out' THEN
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.resource_id, v_orig.amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.counterpart_resource_id, v_orig.amount_cents, 'INFLOW'::public.financial_direction
        );
    ELSIF v_orig.direction = 'bank_out_cash_in' THEN
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.resource_id, v_orig.amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.counterpart_resource_id, v_orig.amount_cents, 'OUTFLOW'::public.financial_direction
        );
    ELSIF v_orig.direction = 'income' THEN
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.resource_id, v_orig.amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rev_journal_id, v_clearing_account_id, v_orig.amount_cents, 'DEBIT'::public.economic_direction
        );
    ELSE
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.resource_id, v_orig.amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rev_journal_id, v_clearing_account_id, v_orig.amount_cents, 'CREDIT'::public.economic_direction
        );
    END IF;

    -- Paso 2: Crear movimiento de reemplazo con su nuevo asiento contable
    v_rep_folio := 'OTR-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS-') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO public.other_movements (
        business_id, shift_id, folio, direction, resource_id, counterpart_resource_id,
        amount_cents, reason, reference, status, created_by_member_id,
        replaces_movement_id, edit_reason, edited_at, edited_by_member_id,
        created_at, updated_at
    ) VALUES (
        p_business_id, v_shift_id, v_rep_folio, v_clean_direction, p_new_resource_id, v_new_cp_id,
        p_new_amount_cents, v_clean_reason, v_clean_reference, 'active', v_orig.created_by_member_id,
        v_orig.id, v_clean_edit_reason, clock_timestamp(), v_operator_id,
        clock_timestamp(), clock_timestamp()
    ) RETURNING id, folio INTO v_rep_id, v_rep_folio;

    v_rep_concept := CASE v_clean_direction
        WHEN 'bank_in_cash_out' THEN 'Cobro de tienda por banco (editado): ' || v_clean_reason
        WHEN 'bank_out_cash_in' THEN 'Pago de tienda desde banco (editado): ' || v_clean_reason
        WHEN 'income' THEN 'Otro ingreso (editado): ' || v_clean_reason
        ELSE 'Otro egreso (editado): ' || v_clean_reason
    END;

    v_rep_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id,
        v_shift_id,
        v_rep_entry_num,
        'other_movement'::public.journal_entry_type,
        'other_movements',
        v_rep_id,
        v_rep_concept,
        v_operator_id,
        v_owner_user_id,
        clock_timestamp(),
        clock_timestamp()
    ) RETURNING id INTO v_rep_journal_id;

    IF v_clean_direction = 'bank_in_cash_out' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, p_new_resource_id, p_new_amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, v_new_cp_id, p_new_amount_cents, 'OUTFLOW'::public.financial_direction
        );
    ELSIF v_clean_direction = 'bank_out_cash_in' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, p_new_resource_id, p_new_amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, v_new_cp_id, p_new_amount_cents, 'INFLOW'::public.financial_direction
        );
    ELSIF v_clean_direction = 'income' THEN
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, p_new_resource_id, p_new_amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rep_journal_id, v_clearing_account_id, p_new_amount_cents, 'CREDIT'::public.economic_direction
        );
    ELSE
        v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, p_new_resource_id, p_new_amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rep_journal_id, v_clearing_account_id, p_new_amount_cents, 'DEBIT'::public.economic_direction
        );
    END IF;

    UPDATE public.other_movements
    SET journal_entry_id = v_rep_journal_id,
        updated_at = clock_timestamp()
    WHERE id = v_rep_id;

    UPDATE public.other_movements
    SET status = 'edited',
        replaced_by_movement_id = v_rep_id,
        edit_reason = v_clean_edit_reason,
        edited_at = clock_timestamp(),
        edited_by_member_id = v_operator_id,
        reversal_journal_entry_id = v_rev_journal_id,
        updated_at = clock_timestamp()
    WHERE id = v_orig.id;

    v_response := jsonb_build_object(
        'success', true,
        'original_id', v_orig.id,
        'replacement_id', v_rep_id,
        'folio', v_rep_folio,
        'direction', v_clean_direction,
        'resource_id', p_new_resource_id,
        'resource_name', v_new_res.name,
        'counterpart_resource_id', v_new_cp_id,
        'counterpart_resource_name', v_new_cp_name,
        'amount_cents', p_new_amount_cents,
        'balance_after_cents', v_fin_res.balance_after_cents,
        'reversal_journal_entry_id', v_rev_journal_id,
        'replacement_journal_entry_id', v_rep_journal_id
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

REVOKE ALL ON FUNCTION public.rpc_edit_other_movement FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_edit_other_movement TO authenticated, service_role, cash_control_app;
