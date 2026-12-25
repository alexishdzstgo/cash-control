-- ==============================================================================
-- Cash-Control V2 — Módulo "Otros" (Ingresos y Egresos Externos sin Comisión)
-- ==============================================================================
-- Permite registrar ingresos o egresos directos en cuentas bancarias o caja
-- física SIN cobrar comisión y SIN alterar Ganancias por comisiones ni Gastos
-- operativos en Reportes (contrapartida contable en `clearing_control`).
-- Soporta edición (corrección espejo atómica) y reversión durante turno abierto,
-- manteniendo 100% de inmutabilidad append-only en el libro mayor.
-- ==============================================================================

-- 1. Agregar tipo de asiento 'other_movement' al enum journal_entry_type
ALTER TYPE public.journal_entry_type ADD VALUE IF NOT EXISTS 'other_movement';

-- 1.1 Permitir 'other_movements' y 'other_movement_reversals' en journal_entries.source_entity
DO $$
DECLARE
    v_con_name TEXT;
BEGIN
    SELECT conname INTO v_con_name
    FROM pg_constraint
    WHERE conrelid = 'public.journal_entries'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%source_entity%';
    IF v_con_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.journal_entries DROP CONSTRAINT %I', v_con_name);
    END IF;
    ALTER TABLE public.journal_entries
        ADD CONSTRAINT journal_entries_source_entity_check
        CHECK (source_entity IN (
            'operations',
            'administrative_movements',
            'cuts',
            'incidence_resolutions',
            'operation_corrections',
            'pending_withdrawal_deliveries',
            'other_movements',
            'other_movement_reversals'
        ));
END;
$$;

-- 2. Garantizar cuenta contable puente (clearing_control) en todas las empresas existentes
INSERT INTO public.chart_of_accounts (business_id, code, name, type, is_active)
SELECT
    b.id,
    'CLEARING_OTHER_MOVEMENTS',
    'Puente de Otros Ingresos y Egresos (Sin Comisión)',
    'clearing_control'::public.chart_account_type,
    true
FROM public.businesses b
ON CONFLICT (business_id, code) DO NOTHING;

-- 3. Tabla principal: public.other_movements
CREATE TABLE IF NOT EXISTS public.other_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    shift_id UUID NOT NULL,
    folio TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('income', 'expense')),
    resource_id UUID NOT NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
    reference TEXT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'edited', 'reversed')),
    created_by_member_id UUID NOT NULL,
    journal_entry_id UUID NULL,
    replaces_movement_id UUID NULL REFERENCES public.other_movements(id) ON DELETE RESTRICT,
    replaced_by_movement_id UUID NULL REFERENCES public.other_movements(id) ON DELETE RESTRICT,
    edit_reason TEXT NULL,
    edited_at TIMESTAMPTZ NULL,
    edited_by_member_id UUID NULL,
    reversed_at TIMESTAMPTZ NULL,
    reversed_by_member_id UUID NULL,
    reversal_reason TEXT NULL,
    reversal_journal_entry_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_other_movements_business_folio UNIQUE (business_id, folio),
    CONSTRAINT uq_other_movements_business_id UNIQUE (business_id, id),
    CONSTRAINT fk_other_movements_shift FOREIGN KEY (business_id, shift_id)
        REFERENCES public.shifts(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_other_movements_resource FOREIGN KEY (business_id, resource_id)
        REFERENCES public.treasury_resources(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_other_movements_creator FOREIGN KEY (business_id, created_by_member_id)
        REFERENCES public.business_members(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_other_movements_editor FOREIGN KEY (business_id, edited_by_member_id)
        REFERENCES public.business_members(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_other_movements_reverser FOREIGN KEY (business_id, reversed_by_member_id)
        REFERENCES public.business_members(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_other_movements_business_created
    ON public.other_movements (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_other_movements_shift_resource
    ON public.other_movements (business_id, shift_id, resource_id);
CREATE INDEX IF NOT EXISTS idx_other_movements_status
    ON public.other_movements (business_id, status);

ALTER TABLE public.other_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS other_movements_tenant_select ON public.other_movements;
CREATE POLICY other_movements_tenant_select ON public.other_movements
    FOR SELECT TO authenticated
    USING (public.fn_is_business_owner(business_id));

DROP POLICY IF EXISTS other_movements_service_role ON public.other_movements;
CREATE POLICY other_movements_service_role ON public.other_movements
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS other_movements_app_select ON public.other_movements;
CREATE POLICY other_movements_app_select ON public.other_movements
    FOR SELECT TO cash_control_app USING (true);

GRANT SELECT ON TABLE public.other_movements TO authenticated, service_role, cash_control_app;

-- 4. Validador contable dedicado para asientos tipo 'other_movement'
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

    SELECT m.direction, m.resource_id, m.amount_cents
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

    IF v_fin_count != 1 OR v_econ_count != 1 THEN
        RAISE EXCEPTION 'Violación semántica: other_movement requiere exactamente 1 línea de tesorería (N=1) y 1 línea puente (M=1).'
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
        -- Reversión espejo exacta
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

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_validate_other_movement_journal(pg_catalog.uuid) FROM PUBLIC, anon, authenticated, service_role;

-- 5. Enrutar el trigger diferido de partida doble para soportar 'other_movement' sin duplicar el validador base
CREATE OR REPLACE FUNCTION public.fn_trigger_validate_journal_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_target_ids pg_catalog.uuid[] := ARRAY[]::pg_catalog.uuid[];
    v_jid pg_catalog.uuid;
    v_entry_type public.journal_entry_type;
BEGIN
    IF TG_TABLE_NAME = 'journal_entries' THEN
        IF TG_OP = 'INSERT' THEN
            v_target_ids := ARRAY[NEW.id];
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD.id != NEW.id THEN
                v_target_ids := ARRAY[OLD.id, NEW.id];
            ELSE
                v_target_ids := ARRAY[NEW.id];
            END IF;
        ELSIF TG_OP = 'DELETE' THEN
            v_target_ids := ARRAY[OLD.id];
        END IF;
    ELSE
        IF TG_OP = 'INSERT' THEN
            v_target_ids := ARRAY[NEW.journal_entry_id];
        ELSIF TG_OP = 'DELETE' THEN
            v_target_ids := ARRAY[OLD.journal_entry_id];
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD.journal_entry_id != NEW.journal_entry_id THEN
                v_target_ids := ARRAY[OLD.journal_entry_id, NEW.journal_entry_id];
            ELSE
                v_target_ids := ARRAY[NEW.journal_entry_id];
            END IF;
        END IF;
    END IF;

    FOREACH v_jid IN ARRAY v_target_ids LOOP
        SELECT j.entry_type INTO v_entry_type
        FROM public.journal_entries j
        WHERE j.id = v_jid;

        IF v_entry_type = 'other_movement'::public.journal_entry_type THEN
            PERFORM public.fn_validate_other_movement_journal(v_jid);
        ELSE
            PERFORM public.fn_validate_journal_balance(v_jid);
        END IF;
    END LOOP;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_trigger_validate_journal_balance() FROM PUBLIC, anon, authenticated, service_role;

-- 6. Helper interno: resolver o crear la cuenta CLEARING_OTHER_MOVEMENTS
CREATE OR REPLACE FUNCTION public.fn_get_other_movements_clearing_account(p_business_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_account_id UUID;
BEGIN
    SELECT id INTO v_account_id
    FROM public.chart_of_accounts
    WHERE business_id = p_business_id AND code = 'CLEARING_OTHER_MOVEMENTS'
    LIMIT 1;

    IF NOT FOUND THEN
        INSERT INTO public.chart_of_accounts (business_id, code, name, type, is_active)
        VALUES (
            p_business_id,
            'CLEARING_OTHER_MOVEMENTS',
            'Puente de Otros Ingresos y Egresos (Sin Comisión)',
            'clearing_control'::public.chart_account_type,
            true
        )
        ON CONFLICT (business_id, code) DO UPDATE SET is_active = true
        RETURNING id INTO v_account_id;
    END IF;

    RETURN v_account_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_other_movements_clearing_account(UUID) FROM PUBLIC, anon, authenticated, service_role;

-- 7. RPC 1: Registrar movimiento en "Otros" (Ingreso o Egreso sin comisión)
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
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_res RECORD;
    v_clearing_account_id UUID;
    v_folio TEXT;
    v_movement_id UUID;
    v_entry_num BIGINT;
    v_journal_id UUID;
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

    IF v_clean_direction NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El tipo de movimiento debe ser Ingreso (income) o Egreso (expense).'
            USING ERRCODE = 'check_violation';
    END IF;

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

    -- Bloquear y validar recurso de tesorería
    SELECT id, code, name, type, current_balance_cents, is_active
    INTO v_res
    FROM public.treasury_resources
    WHERE id = p_resource_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: La cuenta seleccionada no existe en esta empresa.';
    END IF;
    IF NOT v_res.is_active THEN
        RAISE EXCEPTION 'RESOURCE_INACTIVE: La cuenta "%" está inactiva y no puede recibir movimientos.', v_res.name;
    END IF;

    v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
    v_folio := 'OTR-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS-') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO public.other_movements (
        business_id, shift_id, folio, direction, resource_id, amount_cents,
        reason, reference, status, created_by_member_id, created_at, updated_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, v_clean_direction, p_resource_id, p_amount_cents,
        v_clean_reason, v_clean_reference, 'active', v_operator_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_movement_id;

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
        (CASE WHEN v_clean_direction = 'income' THEN 'Otro ingreso: ' ELSE 'Otro egreso: ' END) || v_clean_reason,
        v_operator_id,
        v_owner_user_id,
        clock_timestamp(),
        clock_timestamp()
    ) RETURNING id INTO v_journal_id;

    IF v_clean_direction = 'income' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_journal_id, p_resource_id, p_amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_clearing_account_id, p_amount_cents, 'CREDIT'::public.economic_direction
        );
    ELSE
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

-- 8. RPC 2: Revertir movimiento de "Otros" (espejo contable inmutable en turno abierto)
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

    PERFORM 1 FROM public.treasury_resources
    WHERE id = v_mov.resource_id AND business_id = p_business_id
    FOR UPDATE;

    v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);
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

    -- Espejo exacto inverso
    IF v_mov.direction = 'income' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_mov.resource_id, v_mov.amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rev_journal_id, v_clearing_account_id, v_mov.amount_cents, 'DEBIT'::public.economic_direction
        );
    ELSE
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

-- 9. RPC 3: Editar movimiento de "Otros" (reversión espejo + reemplazo atómico en turno abierto)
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
    v_clearing_account_id UUID;
    v_rev_entry_num BIGINT;
    v_rev_journal_id UUID;
    v_rep_folio TEXT;
    v_rep_id UUID;
    v_rep_entry_num BIGINT;
    v_rep_journal_id UUID;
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

    IF v_clean_direction NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El tipo de movimiento debe ser Ingreso (income) o Egreso (expense).'
            USING ERRCODE = 'check_violation';
    END IF;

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

    -- Bloquear recursos en orden determinístico para prevenir deadlocks
    PERFORM 1
    FROM public.treasury_resources
    WHERE business_id = p_business_id
      AND id IN (v_orig.resource_id, p_new_resource_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT id, name, is_active INTO v_new_res
    FROM public.treasury_resources
    WHERE id = p_new_resource_id AND business_id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: La nueva cuenta seleccionada no existe en esta empresa.';
    END IF;
    IF NOT v_new_res.is_active THEN
        RAISE EXCEPTION 'RESOURCE_INACTIVE: La cuenta "%" está inactiva.', v_new_res.name;
    END IF;

    v_clearing_account_id := public.fn_get_other_movements_clearing_account(p_business_id);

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

    IF v_orig.direction = 'income' THEN
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_rev_journal_id, v_orig.resource_id, v_orig.amount_cents, 'OUTFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rev_journal_id, v_clearing_account_id, v_orig.amount_cents, 'DEBIT'::public.economic_direction
        );
    ELSE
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
        business_id, shift_id, folio, direction, resource_id, amount_cents,
        reason, reference, status, created_by_member_id,
        replaces_movement_id, edit_reason, edited_at, edited_by_member_id,
        created_at, updated_at
    ) VALUES (
        p_business_id, v_shift_id, v_rep_folio, v_clean_direction, p_new_resource_id, p_new_amount_cents,
        v_clean_reason, v_clean_reference, 'active', v_orig.created_by_member_id,
        v_orig.id, v_clean_edit_reason, clock_timestamp(), v_operator_id,
        clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_rep_id;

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
        (CASE WHEN v_clean_direction = 'income' THEN 'Otro ingreso (editado): ' ELSE 'Otro egreso (editado): ' END) || v_clean_reason,
        v_operator_id,
        v_owner_user_id,
        clock_timestamp(),
        clock_timestamp()
    ) RETURNING id INTO v_rep_journal_id;

    IF v_clean_direction = 'income' THEN
        SELECT * INTO v_fin_res FROM public.fn_post_financial_movement(
            p_business_id, v_rep_journal_id, p_new_resource_id, p_new_amount_cents, 'INFLOW'::public.financial_direction
        );
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_rep_journal_id, v_clearing_account_id, p_new_amount_cents, 'CREDIT'::public.economic_direction
        );
    ELSE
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
