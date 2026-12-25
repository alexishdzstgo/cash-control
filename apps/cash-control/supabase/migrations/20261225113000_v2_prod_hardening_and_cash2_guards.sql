-- ==============================================================================
-- Migración #22: Blindaje de Producción (Supabase Cloud) y Protección de Caja 2
-- Archivo: supabase/migrations/20261225113000_v2_prod_hardening_and_cash2_guards.sql
-- Descripción:
--   1. Garantiza columna auth.users.encrypted_password en PostgreSQL limpio.
--   2. Incluye `id = gen_random_uuid()` y `created_at` en INSERT INTO auth.users
--      dentro de rpc_create_business_member y rpc_update_business_member
--      (compatible con Supabase Cloud donde auth.users.id es NOT NULL sin default).
--   3. Permite al dueño autenticado actualizar `commercial_name` en public.businesses
--      desde /settings (GRANT UPDATE + política RLS FOR UPDATE).
--   4. Garantiza que rpc_register_other_movement y rpc_edit_other_movement siempre
--      elijan Caja 1 (`code != 'CASH-RESERVE'`) en canjes y rechacen Caja 2 en Otros.
--   5. Determinismo de cuenta contable en rpc_register_administrative_movement
--      (`EXP_OPERATIONAL` para gastos operativos y `EQUITY_OWNER` para patrimonio).
--   6. Agrega GRANT EXECUTE faltante para cash_control_app en rpc_perform_cut_reconciliation.
-- ==============================================================================

-- 1. Compatibilidad de auth.users en instalaciones PostgreSQL limpias (no-Supabase).
--    En Supabase Cloud `auth.users` pertenece a `supabase_auth_admin` y ya incluye `encrypted_password`.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'auth'
          AND table_name = 'users'
          AND column_name = 'encrypted_password'
    ) THEN
        ALTER TABLE auth.users ADD COLUMN encrypted_password TEXT;
    END IF;
END;
$$;

-- 2. Permitir actualización de commercial_name en public.businesses para el dueño autenticado
GRANT UPDATE (commercial_name, updated_at) ON TABLE public.businesses TO authenticated;

DROP POLICY IF EXISTS businesses_tenant_update ON public.businesses;
CREATE POLICY businesses_tenant_update
    ON public.businesses
    FOR UPDATE
    TO authenticated
    USING (owner_user_id = auth.uid())
    WITH CHECK (owner_user_id = auth.uid());

-- 3. GRANT EXECUTE faltante para cash_control_app en rpc_perform_cut_reconciliation
GRANT EXECUTE ON FUNCTION public.rpc_perform_cut_reconciliation TO authenticated, service_role, cash_control_app;

-- 4. rpc_create_business_member: incluir id explícito en auth.users para Supabase Cloud
CREATE OR REPLACE FUNCTION public.rpc_create_business_member(
    p_business_id UUID,
    p_full_name TEXT,
    p_role public.business_member_role,
    p_pin TEXT,
    p_internal_notes TEXT DEFAULT NULL,
    p_web_email TEXT DEFAULT NULL,
    p_web_password_hash TEXT DEFAULT NULL,
    p_caller_member_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean_name TEXT := trim(COALESCE(p_full_name, ''));
    v_clean_pin TEXT := trim(COALESCE(p_pin, ''));
    v_clean_notes TEXT := NULLIF(trim(COALESCE(p_internal_notes, '')), '');
    v_clean_email TEXT := NULLIF(lower(trim(COALESCE(p_web_email, ''))), '');
    v_clean_pw TEXT := NULLIF(trim(COALESCE(p_web_password_hash, '')), '');
    v_caller RECORD;
    v_member_id UUID;
    v_auth_uid UUID;
    v_pin_hash TEXT;
    v_row RECORD;
BEGIN
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El nombre completo es obligatorio.';
    END IF;

    IF p_role = 'owner' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Cada empresa tiene un único Dueño titular. Para otro administrador con acceso total utiliza el rol Co-Dueño / Administrador.';
    END IF;

    IF v_clean_pin !~ '^\d{4}$' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El PIN debe contener exactamente 4 dígitos numéricos.';
    END IF;

    IF p_caller_member_id IS NOT NULL THEN
        SELECT id, role, status INTO v_caller
        FROM public.business_members
        WHERE id = p_caller_member_id AND business_id = p_business_id;
        IF NOT FOUND OR v_caller.status != 'active' OR v_caller.role NOT IN ('owner', 'manager') THEN
            RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: No tienes permisos para dar de alta usuarios en esta empresa.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

    IF p_role = 'cashier' AND (v_clean_email IS NOT NULL OR v_clean_pw IS NOT NULL) THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Los cajeros operan únicamente con PIN de 4 dígitos y no requieren correo ni contraseña web.';
    END IF;

    IF v_clean_email IS NOT NULL AND v_clean_pw IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Si asignas un correo de acceso web al Co-Dueño, también debes definir una contraseña inicial.';
    END IF;

    IF v_clean_email IS NULL AND v_clean_pw IS NOT NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Si defines una contraseña web, también debes indicar el correo electrónico.';
    END IF;

    IF v_clean_email IS NOT NULL THEN
        IF v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: Ingresa un correo electrónico válido.';
        END IF;
        IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_clean_email) THEN
            RAISE EXCEPTION 'EMAIL_ALREADY_IN_USE: Ese correo electrónico ya está registrado en el sistema.';
        END IF;
    END IF;

    v_pin_hash := pg_catalog.encode(pg_catalog.sha256(v_clean_pin::bytea), 'hex');

    INSERT INTO public.business_members (
        business_id,
        auth_user_id,
        full_name,
        role,
        pin_hash,
        status,
        internal_notes
    ) VALUES (
        p_business_id,
        NULL,
        v_clean_name,
        p_role,
        v_pin_hash,
        'active',
        v_clean_notes
    )
    RETURNING id INTO v_member_id;

    IF p_role = 'manager' AND v_clean_email IS NOT NULL AND v_clean_pw IS NOT NULL THEN
        v_auth_uid := gen_random_uuid();
        INSERT INTO auth.users (
            id,
            email,
            encrypted_password,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at
        ) VALUES (
            v_auth_uid,
            v_clean_email,
            v_clean_pw,
            jsonb_build_object('role', 'manager', 'business_id', p_business_id),
            jsonb_build_object('full_name', v_clean_name),
            now()
        );

        INSERT INTO public.business_member_web_credentials (
            member_id,
            business_id,
            auth_user_id
        ) VALUES (
            v_member_id,
            p_business_id,
            v_auth_uid
        );
    END IF;

    SELECT
        bm.id,
        bm.full_name,
        bm.role,
        bm.status,
        bm.internal_notes,
        bm.created_at,
        (bm.pin_hash IS NOT NULL) AS has_pin,
        COALESCE(u_owner.email, u_web.email) AS email
    INTO v_row
    FROM public.business_members bm
    LEFT JOIN auth.users u_owner ON u_owner.id = bm.auth_user_id
    LEFT JOIN public.business_member_web_credentials wc ON wc.member_id = bm.id
    LEFT JOIN auth.users u_web ON u_web.id = wc.auth_user_id
    WHERE bm.id = v_member_id;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'fullName', v_row.full_name,
        'role', v_row.role,
        'status', v_row.status,
        'internalNotes', COALESCE(v_row.internal_notes, ''),
        'hasPin', v_row.has_pin,
        'email', v_row.email,
        'createdAt', v_row.created_at
    );
END;
$$;

-- 5. rpc_update_business_member: incluir id explícito en auth.users para Supabase Cloud
CREATE OR REPLACE FUNCTION public.rpc_update_business_member(
    p_business_id UUID,
    p_member_id UUID,
    p_caller_member_id UUID,
    p_full_name TEXT DEFAULT NULL,
    p_role public.business_member_role DEFAULT NULL,
    p_status public.business_member_status DEFAULT NULL,
    p_pin TEXT DEFAULT NULL,
    p_internal_notes TEXT DEFAULT NULL,
    p_web_email TEXT DEFAULT NULL,
    p_web_password_hash TEXT DEFAULT NULL,
    p_remove_web_access BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller RECORD;
    v_target RECORD;
    v_next_name TEXT;
    v_next_role public.business_member_role;
    v_next_status public.business_member_status;
    v_next_pin_hash TEXT;
    v_next_notes TEXT;
    v_clean_email TEXT := NULLIF(lower(trim(COALESCE(p_web_email, ''))), '');
    v_clean_pw TEXT := NULLIF(trim(COALESCE(p_web_password_hash, '')), '');
    v_existing_web_uid UUID;
    v_new_web_uid UUID;
    v_row RECORD;
BEGIN
    SELECT id, role, status INTO v_caller
    FROM public.business_members
    WHERE id = p_caller_member_id AND business_id = p_business_id;

    IF NOT FOUND OR v_caller.status != 'active' OR v_caller.role NOT IN ('owner', 'manager') THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: No tienes permisos para administrar usuarios.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT * INTO v_target
    FROM public.business_members
    WHERE id = p_member_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'MEMBER_NOT_FOUND: Usuario no encontrado en esta empresa.';
    END IF;

    IF v_target.role = 'owner' AND v_caller.role != 'owner' THEN
        RAISE EXCEPTION 'CANNOT_MODIFY_OWNER: Solo el Dueño titular puede modificar su propio perfil.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    v_next_name := v_target.full_name;
    v_next_role := v_target.role;
    v_next_status := v_target.status;
    v_next_pin_hash := v_target.pin_hash;
    v_next_notes := v_target.internal_notes;

    IF p_full_name IS NOT NULL THEN
        IF trim(p_full_name) = '' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El nombre completo es obligatorio.';
        END IF;
        v_next_name := trim(p_full_name);
    END IF;

    IF p_role IS NOT NULL AND p_role != v_target.role THEN
        IF v_target.role = 'owner' THEN
            RAISE EXCEPTION 'CANNOT_MODIFY_OWNER: No se puede cambiar el rol del Dueño titular.';
        END IF;
        IF p_role = 'owner' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: Cada empresa tiene un único Dueño titular. Usa el rol Co-Dueño / Administrador para acceso completo.';
        END IF;
        v_next_role := p_role;
    END IF;

    IF p_status IS NOT NULL AND p_status != v_target.status THEN
        IF v_target.role = 'owner' AND p_status != 'active' THEN
            RAISE EXCEPTION 'OWNER_CANNOT_BE_SUSPENDED: El Dueño titular no puede ser suspendido ni desactivado.';
        END IF;

        IF p_status != 'active' THEN
            IF EXISTS (
                SELECT 1
                FROM public.shift_participants sp
                JOIN public.shifts s ON s.id = sp.shift_id
                WHERE s.business_id = p_business_id
                  AND s.status = 'open'
                  AND sp.member_id = p_member_id
                  AND sp.status = 'active'
                  AND sp.role_in_shift = 'responsible'
            ) THEN
                RAISE EXCEPTION 'MEMBER_IS_SHIFT_RESPONSIBLE: Este usuario es el responsable del turno abierto; debe transferir el turno o realizar el corte de caja antes de suspenderlo.';
            END IF;
        END IF;

        v_next_status := p_status;
    END IF;

    IF p_pin IS NOT NULL AND trim(p_pin) != '' THEN
        IF trim(p_pin) !~ '^\d{4}$' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El PIN debe contener exactamente 4 dígitos numéricos.';
        END IF;
        v_next_pin_hash := pg_catalog.encode(pg_catalog.sha256(trim(p_pin)::bytea), 'hex');
    END IF;

    IF p_internal_notes IS NOT NULL THEN
        v_next_notes := NULLIF(trim(p_internal_notes), '');
    END IF;

    UPDATE public.business_members
    SET full_name = v_next_name,
        role = v_next_role,
        status = v_next_status,
        pin_hash = v_next_pin_hash,
        internal_notes = v_next_notes,
        updated_at = clock_timestamp()
    WHERE id = p_member_id;

    IF v_target.role != 'owner' THEN
        SELECT auth_user_id INTO v_existing_web_uid
        FROM public.business_member_web_credentials
        WHERE member_id = p_member_id;

        IF v_next_role = 'cashier' OR p_remove_web_access THEN
            IF v_existing_web_uid IS NOT NULL THEN
                DELETE FROM public.business_member_web_credentials WHERE member_id = p_member_id;
                DELETE FROM auth.users WHERE id = v_existing_web_uid;
            END IF;
        ELSIF v_next_role = 'manager' THEN
            IF v_clean_email IS NOT NULL THEN
                IF v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
                    RAISE EXCEPTION 'VALIDATION_ERROR: Ingresa un correo electrónico válido.';
                END IF;
                IF EXISTS (
                    SELECT 1 FROM auth.users
                    WHERE lower(email) = v_clean_email
                      AND (v_existing_web_uid IS NULL OR id != v_existing_web_uid)
                ) THEN
                    RAISE EXCEPTION 'EMAIL_ALREADY_IN_USE: Ese correo electrónico ya está registrado en el sistema.';
                END IF;

                IF v_existing_web_uid IS NOT NULL THEN
                    UPDATE auth.users
                    SET email = v_clean_email,
                        encrypted_password = COALESCE(v_clean_pw, encrypted_password)
                    WHERE id = v_existing_web_uid;
                ELSE
                    IF v_clean_pw IS NULL THEN
                        RAISE EXCEPTION 'VALIDATION_ERROR: Para habilitar acceso web por primera vez a un Co-Dueño debes establecer una contraseña.';
                    END IF;
                    v_new_web_uid := gen_random_uuid();
                    INSERT INTO auth.users (
                        id,
                        email,
                        encrypted_password,
                        raw_app_meta_data,
                        raw_user_meta_data,
                        created_at
                    ) VALUES (
                        v_new_web_uid,
                        v_clean_email,
                        v_clean_pw,
                        jsonb_build_object('role', 'manager', 'business_id', p_business_id),
                        jsonb_build_object('full_name', v_next_name),
                        now()
                    );

                    INSERT INTO public.business_member_web_credentials (
                        member_id,
                        business_id,
                        auth_user_id
                    ) VALUES (
                        p_member_id,
                        p_business_id,
                        v_new_web_uid
                    );
                END IF;
            ELSIF v_clean_pw IS NOT NULL AND v_existing_web_uid IS NOT NULL THEN
                UPDATE auth.users
                SET encrypted_password = v_clean_pw
                WHERE id = v_existing_web_uid;
            END IF;
        END IF;
    END IF;

    SELECT
        bm.id,
        bm.full_name,
        bm.role,
        bm.status,
        bm.internal_notes,
        bm.created_at,
        (bm.pin_hash IS NOT NULL) AS has_pin,
        COALESCE(u_owner.email, u_web.email) AS email
    INTO v_row
    FROM public.business_members bm
    LEFT JOIN auth.users u_owner ON u_owner.id = bm.auth_user_id
    LEFT JOIN public.business_member_web_credentials wc ON wc.member_id = bm.id
    LEFT JOIN auth.users u_web ON u_web.id = wc.auth_user_id
    WHERE bm.id = p_member_id;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'fullName', v_row.full_name,
        'role', v_row.role,
        'status', v_row.status,
        'internalNotes', COALESCE(v_row.internal_notes, ''),
        'hasPin', v_row.has_pin,
        'email', v_row.email,
        'createdAt', v_row.created_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_business_member FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_update_business_member FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_business_member TO cash_control_app, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_update_business_member TO cash_control_app, authenticated, service_role;

-- 6. rpc_register_other_movement: excluir Caja 2 (CASH-RESERVE) y elegir Caja 1 determinísticamente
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
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        ORDER BY s.opened_at DESC
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación indicada.';
        END IF;
        v_operator_id := p_operator_member_id;
    ELSIF v_auth_uid IS NOT NULL AND v_auth_uid = v_owner_user_id THEN
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        ORDER BY s.opened_at DESC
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
            ORDER BY bm.created_at ASC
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

    -- Resolver Caja 1 (excluyendo estrictamente Caja 2 / CASH-RESERVE) si es modalidad de canje Banco ↔ Caja
    IF v_is_exchange THEN
        SELECT id, name INTO v_cash_id, v_cash_name
        FROM public.treasury_resources
        WHERE business_id = p_business_id
          AND type = 'cash_box'
          AND code != 'CASH-RESERVE'
          AND is_active = true
        ORDER BY created_at ASC, id ASC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'RESOURCE_NOT_FOUND: No se encontró Caja 1 activa para completar el canje.';
        END IF;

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
    IF v_res.code = 'CASH-RESERVE' THEN
        RAISE EXCEPTION 'CASH_RESERVE_PROTECTED: Caja 2 solo puede moverse mediante Fondos del negocio.'
            USING ERRCODE = 'check_violation';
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

-- 7. rpc_edit_other_movement: excluir Caja 2 (CASH-RESERVE) y elegir Caja 1 determinísticamente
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
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        ORDER BY s.opened_at DESC
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación indicada.';
        END IF;
        v_operator_id := p_operator_member_id;
    ELSIF v_auth_uid IS NOT NULL AND v_auth_uid = v_owner_user_id THEN
        SELECT s.id INTO v_shift_id
        FROM public.shifts s
        WHERE s.business_id = p_business_id AND s.workstation_id = p_workstation_id AND s.status = 'open'
        ORDER BY s.opened_at DESC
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
            ORDER BY bm.created_at ASC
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

    IF v_orig.direction = v_clean_direction
       AND v_orig.resource_id = p_new_resource_id
       AND v_orig.amount_cents = p_new_amount_cents
       AND v_orig.reason = v_clean_reason
       AND COALESCE(v_orig.reference, '') = COALESCE(v_clean_reference, '') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: No se detectaron cambios respecto al movimiento original.';
    END IF;

    -- Resolver Caja 1 (excluyendo estrictamente Caja 2 / CASH-RESERVE) si la nueva modalidad es canje
    IF v_new_is_exchange THEN
        SELECT id, name INTO v_new_cp_id, v_new_cp_name
        FROM public.treasury_resources
        WHERE business_id = p_business_id
          AND type = 'cash_box'
          AND code != 'CASH-RESERVE'
          AND is_active = true
        ORDER BY created_at ASC, id ASC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'RESOURCE_NOT_FOUND: No se encontró Caja 1 activa para completar el canje.';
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

    SELECT id, code, name, type, is_active INTO v_new_res
    FROM public.treasury_resources
    WHERE id = p_new_resource_id AND business_id = p_business_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: La nueva cuenta seleccionada no existe en esta empresa.';
    END IF;
    IF NOT v_new_res.is_active THEN
        RAISE EXCEPTION 'RESOURCE_INACTIVE: La cuenta "%" está inactiva.', v_new_res.name;
    END IF;
    IF v_new_res.code = 'CASH-RESERVE' THEN
        RAISE EXCEPTION 'CASH_RESERVE_PROTECTED: Caja 2 solo puede moverse mediante Fondos del negocio.'
            USING ERRCODE = 'check_violation';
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

-- 8. rpc_register_administrative_movement: selección determinística de EXP_OPERATIONAL y EQUITY_OWNER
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
        ORDER BY s.opened_at DESC
        LIMIT 1;

        IF v_shift_id IS NULL AND NOT (v_is_owner_equity AND v_member_role IN ('owner', 'manager')) THEN
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe turno abierto en la estación indicada.';
        END IF;

        v_operator_id := p_operator_member_id;
    ELSIF v_auth_uid IS NOT NULL AND v_auth_uid = v_owner_user_id THEN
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
        ORDER BY s.opened_at DESC
        LIMIT 1;

        IF v_shift_id IS NULL THEN
            IF NOT (v_is_owner_equity AND v_member_role IN ('owner', 'manager')) THEN
                RAISE EXCEPTION 'NO_OPEN_SHIFT: Inicia un turno en la estación para registrar fondeos, gastos o traslados internos.';
            END IF;
        ELSIF v_member_role NOT IN ('owner', 'manager') THEN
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

    IF v_is_owner_equity THEN
        IF v_member_role NOT IN ('owner', 'manager') THEN
            RAISE EXCEPTION 'OWNER_EXCLUSIVE: Las aportaciones de capital y retiros de utilidades son exclusivas del Dueño o Co-Dueño.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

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

    INSERT INTO public.administrative_movements (
        business_id, shift_id, folio, category, amount_cents,
        origin_resource_id, destination_resource_id,
        voucher_url, notes, operator_member_id, auth_user_id, authorized_by_member_id, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, p_category, p_amount_cents,
        p_origin_resource_id, p_destination_resource_id,
        p_voucher_url, p_notes, v_operator_id, v_owner_user_id, p_authorized_by_member_id, clock_timestamp()
    ) RETURNING id, folio INTO v_movement_id, v_folio;

    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'administrative_movement',
        'administrative_movements', v_movement_id, 'Movimiento administrativo: ' || p_category::text,
        v_operator_id, v_owner_user_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_journal_id;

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
            ORDER BY CASE WHEN type = 'clearing_control' THEN 0 ELSE 1 END, created_at ASC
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
            WHERE business_id = p_business_id AND type = 'expense'
            ORDER BY CASE WHEN code = 'EXP_OPERATIONAL' THEN 0 ELSE 1 END, created_at ASC
            LIMIT 1;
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
            WHERE business_id = p_business_id AND type = 'equity'
            ORDER BY CASE WHEN code = 'EQUITY_OWNER' THEN 0 ELSE 1 END, created_at ASC
            LIMIT 1;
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
            WHERE business_id = p_business_id AND type = 'equity'
            ORDER BY CASE WHEN code = 'EQUITY_OWNER' THEN 0 ELSE 1 END, created_at ASC
            LIMIT 1;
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
                WHERE business_id = p_business_id AND code = 'CUSTODY_DISCREPANCY_SUSPENSE'
                ORDER BY created_at ASC
                LIMIT 1;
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
                WHERE business_id = p_business_id AND code = 'CUSTODY_DISCREPANCY_SUSPENSE'
                ORDER BY created_at ASC
                LIMIT 1;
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
