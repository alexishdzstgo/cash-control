-- ==============================================================================
-- Migración: Aprovisionamiento Atómico de Negocios y Administración Superadmin V2
-- Archivo: supabase/migrations/20261221130000_v2_superadmin_business_provisioning.sql
-- Descripción:
--   1. public.rpc_provision_business: crea en una sola transacción un negocio
--      completo listo para operar (auth.users con contraseña scrypt, businesses,
--      business_members owner con PIN SHA-256, estación principal, caja física,
--      catálogo contable base de 9 cuentas y preferencias iniciales).
--   2. public.rpc_superadmin_update_business_status: activa o suspende un negocio.
--   3. public.rpc_superadmin_reset_owner_credentials: actualiza nombre comercial,
--      correo web, contraseña scrypt y/o PIN del Dueño titular.
-- ==============================================================================

-- 1. Aprovisionar un negocio nuevo completo con su Dueño titular
DROP FUNCTION IF EXISTS public.rpc_provision_business(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.rpc_provision_business(
    p_commercial_name TEXT,
    p_legal_name TEXT,
    p_owner_full_name TEXT,
    p_owner_email TEXT,
    p_owner_password_hash TEXT,
    p_owner_pin TEXT,
    p_workstation_name TEXT DEFAULT 'Ventanilla Principal',
    p_cash_box_name TEXT DEFAULT 'Caja Principal',
    p_seed_default_commissions BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_commercial_name TEXT := trim(COALESCE(p_commercial_name, ''));
    v_legal_name TEXT := trim(COALESCE(p_legal_name, ''));
    v_owner_name TEXT := trim(COALESCE(p_owner_full_name, ''));
    v_owner_email TEXT := lower(trim(COALESCE(p_owner_email, '')));
    v_password_hash TEXT := trim(COALESCE(p_owner_password_hash, ''));
    v_pin TEXT := trim(COALESCE(p_owner_pin, ''));
    v_ws_name TEXT := COALESCE(NULLIF(trim(COALESCE(p_workstation_name, '')), ''), 'Ventanilla Principal');
    v_cash_name TEXT := COALESCE(NULLIF(trim(COALESCE(p_cash_box_name, '')), ''), 'Caja Principal');
    v_pin_hash TEXT;
    v_owner_uid UUID := gen_random_uuid();
    v_business_id UUID;
    v_member_id UUID;
    v_workstation_id UUID;
    v_cash_box_id UUID;
    v_created_at TIMESTAMPTZ;
BEGIN
    IF v_commercial_name = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El nombre comercial del negocio es obligatorio.';
    END IF;

    IF v_legal_name = '' THEN
        v_legal_name := v_commercial_name;
    END IF;

    IF v_owner_name = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El nombre completo del dueño titular es obligatorio.';
    END IF;

    IF v_owner_email = '' OR position('@' IN v_owner_email) <= 1 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El correo electrónico del dueño no es válido.';
    END IF;

    IF v_password_hash = '' OR left(v_password_hash, 7) <> 'scrypt:' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El hash de contraseña debe generarse en formato scrypt.';
    END IF;

    IF v_pin !~ '^[0-9]{4}$' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El PIN del dueño debe ser exactamente de 4 dígitos numéricos.';
    END IF;

    -- Verificar unicidad de correo en auth.users
    IF EXISTS (
        SELECT 1
        FROM auth.users u
        WHERE lower(u.email) = v_owner_email
    ) THEN
        RAISE EXCEPTION 'EMAIL_ALREADY_EXISTS: Ya existe un usuario registrado con el correo %.', v_owner_email;
    END IF;

    v_pin_hash := pg_catalog.encode(pg_catalog.sha256(v_pin::bytea), 'hex');

    -- 1. Crear identidad en auth.users
    INSERT INTO auth.users (
        id,
        email,
        encrypted_password,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at
    ) VALUES (
        v_owner_uid,
        v_owner_email,
        v_password_hash,
        jsonb_build_object('role', 'owner'),
        jsonb_build_object('full_name', v_owner_name),
        now()
    );

    -- 2. Crear negocio
    INSERT INTO public.businesses (
        legal_name,
        commercial_name,
        owner_user_id,
        status
    ) VALUES (
        v_legal_name,
        v_commercial_name,
        v_owner_uid,
        'active'
    )
    RETURNING id, created_at INTO v_business_id, v_created_at;

    -- Actualizar metadatos de auth.users con business_id
    UPDATE auth.users
    SET raw_app_meta_data = jsonb_build_object('role', 'owner', 'business_id', v_business_id)
    WHERE id = v_owner_uid;

    -- 3. Crear miembro Dueño titular
    INSERT INTO public.business_members (
        business_id,
        auth_user_id,
        full_name,
        role,
        pin_hash,
        status,
        internal_notes
    ) VALUES (
        v_business_id,
        v_owner_uid,
        v_owner_name,
        'owner',
        v_pin_hash,
        'active',
        'Dueño titular creado desde consola de administración.'
    )
    RETURNING id INTO v_member_id;

    -- 4. Crear estación de trabajo inicial
    INSERT INTO public.workstations (
        business_id,
        code,
        name,
        is_active
    ) VALUES (
        v_business_id,
        'WS-MAIN',
        v_ws_name,
        true
    )
    RETURNING id INTO v_workstation_id;

    -- 5. Crear caja física inicial
    INSERT INTO public.treasury_resources (
        business_id,
        code,
        name,
        type,
        currency,
        current_balance_cents,
        is_active
    ) VALUES (
        v_business_id,
        'CAJA-PRINCIPAL',
        v_cash_name,
        'cash_box',
        'MXN',
        0,
        true
    )
    RETURNING id INTO v_cash_box_id;

    -- 6. Crear catálogo contable canónico V2 (9 cuentas)
    INSERT INTO public.chart_of_accounts (business_id, code, name, type, is_active)
    VALUES
        (v_business_id, 'REV_COMMISSIONS', 'Ingresos por Comisiones', 'revenue', true),
        (v_business_id, 'REV_CONFIRMED_SURPLUS', 'Sobrantes Confirmados Extraordinarios', 'revenue', true),
        (v_business_id, 'EXP_OPERATIONAL', 'Gastos Operativos', 'expense', true),
        (v_business_id, 'EXP_CONFIRMED_LOSS', 'Pérdidas Operativas Confirmadas', 'expense', true),
        (v_business_id, 'EQUITY_OWNER', 'Capital y Patrimonio del Dueño', 'equity', true),
        (v_business_id, 'CLEARING_FUNDING', 'Fondeo de Tesorería en Tránsito', 'clearing_control', true),
        (v_business_id, 'CLEARING_PENDING_WITHDRAWALS', 'Retiros Pendientes por Entregar', 'clearing_control', true),
        (v_business_id, 'CLEARING_OTHER_MOVEMENTS', 'Puente de Otros Ingresos y Egresos (Sin Comisión)', 'clearing_control', true),
        (v_business_id, 'CUSTODY_DISCREPANCY_SUSPENSE', 'Cuenta de Descuadres y Arqueos', 'clearing_control', true);

    -- 7. Sembrar preferencias iniciales de configuración, alertas y comprobantes
    INSERT INTO public.business_general_settings (
        business_id,
        short_name
    ) VALUES (
        v_business_id,
        v_commercial_name
    )
    ON CONFLICT (business_id) DO NOTHING;

    INSERT INTO public.business_alert_settings (business_id)
    VALUES (v_business_id)
    ON CONFLICT (business_id) DO NOTHING;

    INSERT INTO public.business_receipt_settings (
        business_id,
        business_name
    ) VALUES (
        v_business_id,
        v_commercial_name
    )
    ON CONFLICT (business_id) DO NOTHING;

    -- 8. Opcional: precargar tarifario comercial base (20 rangos de depósito y 20 de retiro)
    IF COALESCE(p_seed_default_commissions, TRUE) THEN
        INSERT INTO public.commission_rules (
            business_id,
            operation_type,
            min_amount_cents,
            max_amount_cents,
            fixed_fee_cents,
            percentage_fee_bps,
            effective_from,
            is_active
        )
        SELECT
            v_business_id,
            'deposit'::public.operation_type,
            t.dep_min,
            t.max_c,
            t.fee_c,
            0,
            clock_timestamp() - INTERVAL '1 day',
            true
        FROM (VALUES
            (100, 1499, 300),
            (1500, 5099, 500),
            (5100, 10099, 800),
            (10100, 50099, 1000),
            (50100, 100099, 1200),
            (100100, 300099, 1500),
            (300100, 400099, 1800),
            (400100, 500099, 2000),
            (500100, 700099, 2400),
            (700100, 900099, 2700),
            (900100, 1100099, 3800),
            (1100100, 1300099, 4500),
            (1300100, 1500099, 4800),
            (1500100, 1700099, 5800),
            (1700100, 1900099, 6500),
            (1900100, 2100099, 7000),
            (2100100, 2300099, 8000),
            (2300100, 2500099, 9000),
            (2500100, 3000099, 9500),
            (3000100, 4000099, 10000)
        ) AS t(dep_min, max_c, fee_c);

        INSERT INTO public.commission_rules (
            business_id,
            operation_type,
            min_amount_cents,
            max_amount_cents,
            fixed_fee_cents,
            percentage_fee_bps,
            effective_from,
            is_active
        )
        SELECT
            v_business_id,
            'withdrawal'::public.operation_type,
            t.wd_min,
            t.max_c,
            t.fee_c,
            0,
            clock_timestamp() - INTERVAL '1 day',
            true
        FROM (VALUES
            (0, 1499, 300),
            (1500, 5099, 500),
            (5100, 10099, 800),
            (10100, 50099, 1000),
            (50100, 100099, 1200),
            (100100, 300099, 1500),
            (300100, 400099, 1800),
            (400100, 500099, 2000),
            (500100, 700099, 2400),
            (700100, 900099, 2700),
            (900100, 1100099, 3800),
            (1100100, 1300099, 4500),
            (1300100, 1500099, 4800),
            (1500100, 1700099, 5800),
            (1700100, 1900099, 6500),
            (1900100, 2100099, 7000),
            (2100100, 2300099, 8000),
            (2300100, 2500099, 9000),
            (2500100, 3000099, 9500),
            (3000100, 4000099, 10000)
        ) AS t(wd_min, max_c, fee_c);
    END IF;

    RETURN jsonb_build_object(
        'businessId', v_business_id,
        'commercialName', v_commercial_name,
        'legalName', v_legal_name,
        'status', 'active',
        'ownerUserId', v_owner_uid,
        'ownerMemberId', v_member_id,
        'ownerName', v_owner_name,
        'ownerEmail', v_owner_email,
        'workstationId', v_workstation_id,
        'cashBoxId', v_cash_box_id,
        'seededDefaultCommissions', COALESCE(p_seed_default_commissions, TRUE),
        'createdAt', v_created_at
    );
END;
$$;

-- 2. Actualizar estado del negocio (active / suspended / inactive)
CREATE OR REPLACE FUNCTION public.rpc_superadmin_update_business_status(
    p_business_id UUID,
    p_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_status TEXT := lower(trim(COALESCE(p_status, '')));
    v_row RECORD;
BEGIN
    IF v_status NOT IN ('active', 'suspended', 'inactive') THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Estado de negocio inválido (%). Usa active, suspended o inactive.', v_status;
    END IF;

    UPDATE public.businesses
    SET status = v_status,
        updated_at = now()
    WHERE id = p_business_id
    RETURNING id, commercial_name, legal_name, status, updated_at
    INTO v_row;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Negocio no encontrado.';
    END IF;

    RETURN jsonb_build_object(
        'businessId', v_row.id,
        'commercialName', v_row.commercial_name,
        'legalName', v_row.legal_name,
        'status', v_row.status,
        'updatedAt', v_row.updated_at
    );
END;
$$;

-- 3. Restablecer acceso / datos del Dueño titular y nombre comercial
CREATE OR REPLACE FUNCTION public.rpc_superadmin_reset_owner_credentials(
    p_business_id UUID,
    p_new_commercial_name TEXT DEFAULT NULL,
    p_new_owner_name TEXT DEFAULT NULL,
    p_new_email TEXT DEFAULT NULL,
    p_new_password_hash TEXT DEFAULT NULL,
    p_new_pin TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_biz RECORD;
    v_owner_member RECORD;
    v_clean_commercial TEXT := NULLIF(trim(COALESCE(p_new_commercial_name, '')), '');
    v_clean_owner_name TEXT := NULLIF(trim(COALESCE(p_new_owner_name, '')), '');
    v_clean_email TEXT := NULLIF(lower(trim(COALESCE(p_new_email, ''))), '');
    v_clean_pw TEXT := NULLIF(trim(COALESCE(p_new_password_hash, '')), '');
    v_clean_pin TEXT := NULLIF(trim(COALESCE(p_new_pin, '')), '');
    v_pin_hash TEXT;
BEGIN
    SELECT id, commercial_name, legal_name, owner_user_id, status
    INTO v_biz
    FROM public.businesses
    WHERE id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Negocio no encontrado.';
    END IF;

    SELECT id, full_name, auth_user_id
    INTO v_owner_member
    FROM public.business_members
    WHERE business_id = p_business_id AND role = 'owner'
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE;

    IF v_clean_email IS NOT NULL THEN
        IF position('@' IN v_clean_email) <= 1 THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El correo electrónico no es válido.';
        END IF;
        IF EXISTS (
            SELECT 1
            FROM auth.users u
            WHERE lower(u.email) = v_clean_email
              AND u.id <> v_biz.owner_user_id
        ) THEN
            RAISE EXCEPTION 'EMAIL_ALREADY_EXISTS: Ya existe otro usuario registrado con el correo %.', v_clean_email;
        END IF;

        UPDATE auth.users
        SET email = v_clean_email
        WHERE id = v_biz.owner_user_id;
    END IF;

    IF v_clean_pw IS NOT NULL THEN
        IF left(v_clean_pw, 7) <> 'scrypt:' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El hash de contraseña debe estar en formato scrypt.';
        END IF;

        UPDATE auth.users
        SET encrypted_password = v_clean_pw
        WHERE id = v_biz.owner_user_id;
    END IF;

    IF v_clean_pin IS NOT NULL THEN
        IF v_clean_pin !~ '^[0-9]{4}$' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El PIN debe ser exactamente de 4 dígitos numéricos.';
        END IF;
        v_pin_hash := pg_catalog.encode(pg_catalog.sha256(v_clean_pin::bytea), 'hex');
    END IF;

    IF v_owner_member.id IS NOT NULL AND (v_clean_owner_name IS NOT NULL OR v_pin_hash IS NOT NULL) THEN
        UPDATE public.business_members
        SET full_name = COALESCE(v_clean_owner_name, full_name),
            pin_hash = COALESCE(v_pin_hash, pin_hash),
            updated_at = now()
        WHERE id = v_owner_member.id;
    END IF;

    IF v_clean_commercial IS NOT NULL THEN
        UPDATE public.businesses
        SET commercial_name = v_clean_commercial,
            updated_at = now()
        WHERE id = p_business_id;
    END IF;

    RETURN jsonb_build_object(
        'businessId', p_business_id,
        'commercialName', COALESCE(v_clean_commercial, v_biz.commercial_name),
        'ownerName', COALESCE(v_clean_owner_name, v_owner_member.full_name),
        'ownerEmail', COALESCE(v_clean_email, (SELECT email FROM auth.users WHERE id = v_biz.owner_user_id)),
        'passwordUpdated', (v_clean_pw IS NOT NULL),
        'pinUpdated', (v_pin_hash IS NOT NULL)
    );
END;
$$;

-- Privilegios: solo disponibles para el rol de servidor/app y service_role (nunca para authenticated)
REVOKE ALL ON FUNCTION public.rpc_provision_business(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_provision_business(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO cash_control_app, service_role;

REVOKE ALL ON FUNCTION public.rpc_superadmin_update_business_status(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_superadmin_update_business_status(UUID, TEXT) TO cash_control_app, service_role;

REVOKE ALL ON FUNCTION public.rpc_superadmin_reset_owner_credentials(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_superadmin_reset_owner_credentials(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO cash_control_app, service_role;
