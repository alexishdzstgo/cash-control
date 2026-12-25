-- Migración Paso 2: Gestión de Usuarios V2, Co-Dueño / Administrador (manager) y Credenciales Web (Sección 19)

ALTER TABLE public.business_members
    ADD COLUMN IF NOT EXISTS internal_notes TEXT NULL;

CREATE TABLE IF NOT EXISTS public.business_member_web_credentials (
    member_id UUID PRIMARY KEY REFERENCES public.business_members(id) ON DELETE CASCADE,
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bm_web_credentials_business
    ON public.business_member_web_credentials (business_id);

GRANT SELECT ON TABLE public.business_member_web_credentials TO cash_control_app;

-- 1. Crear miembro (Co-Dueño / Administrador o Cajero)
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
        INSERT INTO auth.users (email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
        VALUES (
            v_clean_email,
            v_clean_pw,
            jsonb_build_object('role', 'manager', 'business_id', p_business_id),
            jsonb_build_object('full_name', v_clean_name)
        )
        RETURNING id INTO v_auth_uid;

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

-- 2. Editar miembro (nombre, rol, estado, cambio de PIN, notas y acceso web opcional para Co-Dueño)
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

    -- Protección del Dueño titular: un Co-Dueño nunca puede editar ni suspender al Dueño titular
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

    -- Manejo de credenciales web para Co-Dueño (manager)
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
                    INSERT INTO auth.users (email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
                    VALUES (
                        v_clean_email,
                        v_clean_pw,
                        jsonb_build_object('role', 'manager', 'business_id', p_business_id),
                        jsonb_build_object('full_name', v_next_name)
                    )
                    RETURNING id INTO v_new_web_uid;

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

-- 3. Actualizar credenciales propias (correo, contraseña y/o PIN) desde Mi perfil (/profile)
CREATE OR REPLACE FUNCTION public.rpc_update_own_credentials(
    p_business_id UUID,
    p_web_auth_user_id UUID,
    p_member_id UUID,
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
    v_clean_email TEXT := NULLIF(lower(trim(COALESCE(p_new_email, ''))), '');
    v_clean_pw TEXT := NULLIF(trim(COALESCE(p_new_password_hash, '')), '');
    v_clean_pin TEXT := NULLIF(trim(COALESCE(p_new_pin, '')), '');
    v_updated_email TEXT;
BEGIN
    IF v_clean_email IS NOT NULL THEN
        IF v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: Ingresa un correo electrónico válido.';
        END IF;
        IF EXISTS (
            SELECT 1 FROM auth.users
            WHERE lower(email) = v_clean_email AND id != p_web_auth_user_id
        ) THEN
            RAISE EXCEPTION 'EMAIL_ALREADY_IN_USE: Ese correo electrónico ya está siendo usado por otra cuenta.';
        END IF;

        UPDATE auth.users
        SET email = v_clean_email
        WHERE id = p_web_auth_user_id;
    END IF;

    IF v_clean_pw IS NOT NULL THEN
        UPDATE auth.users
        SET encrypted_password = v_clean_pw
        WHERE id = p_web_auth_user_id;
    END IF;

    IF v_clean_pin IS NOT NULL THEN
        IF v_clean_pin !~ '^\d{4}$' THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: El PIN debe tener exactamente 4 dígitos numéricos.';
        END IF;
        UPDATE public.business_members
        SET pin_hash = pg_catalog.encode(pg_catalog.sha256(v_clean_pin::bytea), 'hex'),
            updated_at = clock_timestamp()
        WHERE id = p_member_id AND business_id = p_business_id;
    END IF;

    SELECT email INTO v_updated_email FROM auth.users WHERE id = p_web_auth_user_id;

    RETURN jsonb_build_object(
        'updated', true,
        'email', v_updated_email
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_business_member FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_update_business_member FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_update_own_credentials FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_create_business_member TO cash_control_app, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_update_business_member TO cash_control_app, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_update_own_credentials TO cash_control_app, authenticated, service_role;
