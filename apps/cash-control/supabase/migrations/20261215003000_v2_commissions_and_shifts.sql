-- Migración: Comisiones V2 (CRUD seguro sobre public.commission_rules) y soporte de lectura V2 para cash_control_app

GRANT SELECT ON TABLE public.commission_rules TO cash_control_app;

-- 1. Crear regla de comisión (con soporte atómico para reemplazar una regla previa)
CREATE OR REPLACE FUNCTION public.rpc_create_commission_rule(
    p_business_id UUID,
    p_operation_type public.operation_type,
    p_min_amount_cents BIGINT,
    p_max_amount_cents BIGINT DEFAULT NULL,
    p_fixed_fee_cents BIGINT DEFAULT 0,
    p_is_active BOOLEAN DEFAULT true,
    p_replace_rule_id UUID DEFAULT NULL,
    p_caller_member_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_owner_user_id UUID;
    v_caller RECORD;
    v_effective_max BIGINT := COALESCE(p_max_amount_cents, 999999999999);
    v_now TIMESTAMPTZ := clock_timestamp();
    v_row RECORD;
BEGIN
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses WHERE id = p_business_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa % no encontrada.', p_business_id;
    END IF;

    IF v_auth_uid IS NOT NULL AND v_auth_uid != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Sin autorización sobre esta empresa.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_caller_member_id IS NOT NULL THEN
        SELECT id, role, status INTO v_caller
        FROM public.business_members
        WHERE id = p_caller_member_id AND business_id = p_business_id;
        IF NOT FOUND OR v_caller.status != 'active' OR v_caller.role NOT IN ('owner', 'manager') THEN
            RAISE EXCEPTION 'OWNER_EXCLUSIVE: Solo el Dueño o Co-Dueño puede administrar reglas de comisión.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

    IF p_min_amount_cents IS NULL OR p_min_amount_cents < 0 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El monto mínimo debe ser mayor o igual a cero.';
    END IF;

    IF v_effective_max < p_min_amount_cents THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El monto máximo debe ser mayor o igual al monto mínimo.';
    END IF;

    IF p_fixed_fee_cents IS NULL OR p_fixed_fee_cents < 0 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: La comisión fija no puede ser negativa.';
    END IF;

    -- Si se reemplaza una regla previa, desactivarla atómicamente primero
    IF p_replace_rule_id IS NOT NULL THEN
        UPDATE public.commission_rules
        SET is_active = false,
            effective_to = GREATEST(v_now, effective_from + interval '1 millisecond')
        WHERE id = p_replace_rule_id AND business_id = p_business_id;
    END IF;

    -- Validar que no haya traslape con otras reglas activas del mismo tipo
    IF p_is_active THEN
        IF EXISTS (
            SELECT 1 FROM public.commission_rules cr
            WHERE cr.business_id = p_business_id
              AND cr.operation_type = p_operation_type
              AND cr.is_active = true
              AND (cr.effective_to IS NULL OR cr.effective_to > v_now)
              AND cr.min_amount_cents <= v_effective_max
              AND cr.max_amount_cents >= p_min_amount_cents
        ) THEN
            RAISE EXCEPTION 'COMMISSION_RANGE_OVERLAP: El rango indicado se traslapa con otra regla de comisión activa.';
        END IF;
    END IF;

    INSERT INTO public.commission_rules (
        business_id, operation_type, min_amount_cents, max_amount_cents,
        fixed_fee_cents, percentage_fee_bps, effective_from, effective_to, is_active, created_at
    ) VALUES (
        p_business_id, p_operation_type, p_min_amount_cents, v_effective_max,
        p_fixed_fee_cents, 0, v_now,
        CASE WHEN p_is_active THEN NULL ELSE v_now + interval '1 millisecond' END,
        p_is_active, v_now
    ) RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'operationType', v_row.operation_type,
        'minAmountCents', v_row.min_amount_cents,
        'maxAmountCents', CASE WHEN v_row.max_amount_cents >= 999999999999 THEN NULL ELSE v_row.max_amount_cents END,
        'fixedFeeCents', v_row.fixed_fee_cents,
        'isActive', v_row.is_active,
        'effectiveFrom', v_row.effective_from,
        'effectiveTo', v_row.effective_to,
        'createdAt', v_row.created_at
    );
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_create_commission_rule FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_commission_rule TO authenticated, service_role, cash_control_app;

-- 2. Actualizar regla de comisión (editar rangos si nunca fue aplicada, o activar/desactivar)
CREATE OR REPLACE FUNCTION public.rpc_update_commission_rule(
    p_business_id UUID,
    p_rule_id UUID,
    p_operation_type public.operation_type DEFAULT NULL,
    p_min_amount_cents BIGINT DEFAULT NULL,
    p_max_amount_cents BIGINT DEFAULT NULL,
    p_clear_max_amount BOOLEAN DEFAULT false,
    p_fixed_fee_cents BIGINT DEFAULT NULL,
    p_is_active BOOLEAN DEFAULT NULL,
    p_caller_member_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_owner_user_id UUID;
    v_caller RECORD;
    v_existing RECORD;
    v_has_history BOOLEAN;
    v_next_op_type public.operation_type;
    v_next_min BIGINT;
    v_next_max BIGINT;
    v_next_fee BIGINT;
    v_next_active BOOLEAN;
    v_next_effective_to TIMESTAMPTZ;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_row RECORD;
BEGIN
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses WHERE id = p_business_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa % no encontrada.', p_business_id;
    END IF;

    IF v_auth_uid IS NOT NULL AND v_auth_uid != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Sin autorización sobre esta empresa.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_caller_member_id IS NOT NULL THEN
        SELECT id, role, status INTO v_caller
        FROM public.business_members
        WHERE id = p_caller_member_id AND business_id = p_business_id;
        IF NOT FOUND OR v_caller.status != 'active' OR v_caller.role NOT IN ('owner', 'manager') THEN
            RAISE EXCEPTION 'OWNER_EXCLUSIVE: Solo el Dueño o Co-Dueño puede modificar reglas de comisión.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

    SELECT * INTO v_existing
    FROM public.commission_rules
    WHERE id = p_rule_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'COMMISSION_RULE_NOT_FOUND: La regla de comisión no existe.';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.operations op
        WHERE op.business_id = p_business_id
          AND op.commission_snapshot->>'rule_id' = p_rule_id::text
    ) INTO v_has_history;

    v_next_op_type := COALESCE(p_operation_type, v_existing.operation_type);
    v_next_min := COALESCE(p_min_amount_cents, v_existing.min_amount_cents);
    v_next_max := CASE
        WHEN p_clear_max_amount THEN 999999999999
        WHEN p_max_amount_cents IS NOT NULL THEN p_max_amount_cents
        ELSE v_existing.max_amount_cents
    END;
    v_next_fee := COALESCE(p_fixed_fee_cents, v_existing.fixed_fee_cents);
    v_next_active := COALESCE(p_is_active, v_existing.is_active);

    -- Si la regla ya fue aplicada en operaciones, impedir mutar montos/tarifa directamente
    IF v_has_history AND (
        v_next_op_type != v_existing.operation_type OR
        v_next_min != v_existing.min_amount_cents OR
        v_next_max != v_existing.max_amount_cents OR
        v_next_fee != v_existing.fixed_fee_cents
    ) THEN
        RAISE EXCEPTION 'RULE_HAS_HISTORY: Esta regla ya fue aplicada en operaciones históricas. Crea una versión de reemplazo en lugar de editar sus montos.';
    END IF;

    IF v_next_min < 0 OR v_next_max < v_next_min OR v_next_fee < 0 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Revisa los montos mínimo, máximo y tarifa fija de la regla.';
    END IF;

    IF v_next_active THEN
        IF EXISTS (
            SELECT 1 FROM public.commission_rules cr
            WHERE cr.business_id = p_business_id
              AND cr.id != p_rule_id
              AND cr.operation_type = v_next_op_type
              AND cr.is_active = true
              AND (cr.effective_to IS NULL OR cr.effective_to > v_now)
              AND cr.min_amount_cents <= v_next_max
              AND cr.max_amount_cents >= v_next_min
        ) THEN
            RAISE EXCEPTION 'COMMISSION_RANGE_OVERLAP: El rango se traslapa con otra regla de comisión activa.';
        END IF;
        v_next_effective_to := NULL;
    ELSE
        v_next_effective_to := GREATEST(v_now, v_existing.effective_from + interval '1 millisecond');
    END IF;

    UPDATE public.commission_rules
    SET operation_type = v_next_op_type,
        min_amount_cents = v_next_min,
        max_amount_cents = v_next_max,
        fixed_fee_cents = v_next_fee,
        is_active = v_next_active,
        effective_to = v_next_effective_to
    WHERE id = p_rule_id AND business_id = p_business_id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'operationType', v_row.operation_type,
        'minAmountCents', v_row.min_amount_cents,
        'maxAmountCents', CASE WHEN v_row.max_amount_cents >= 999999999999 THEN NULL ELSE v_row.max_amount_cents END,
        'fixedFeeCents', v_row.fixed_fee_cents,
        'isActive', v_row.is_active,
        'effectiveFrom', v_row.effective_from,
        'effectiveTo', v_row.effective_to,
        'createdAt', v_row.created_at
    );
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_update_commission_rule FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_commission_rule TO authenticated, service_role, cash_control_app;

-- 3. Eliminar regla de comisión (solo si nunca fue aplicada en operaciones)
CREATE OR REPLACE FUNCTION public.rpc_delete_commission_rule(
    p_business_id UUID,
    p_rule_id UUID,
    p_caller_member_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_auth_uid UUID := auth.uid();
    v_owner_user_id UUID;
    v_caller RECORD;
BEGIN
    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses WHERE id = p_business_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa % no encontrada.', p_business_id;
    END IF;

    IF v_auth_uid IS NOT NULL AND v_auth_uid != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Sin autorización sobre esta empresa.'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_caller_member_id IS NOT NULL THEN
        SELECT id, role, status INTO v_caller
        FROM public.business_members
        WHERE id = p_caller_member_id AND business_id = p_business_id;
        IF NOT FOUND OR v_caller.status != 'active' OR v_caller.role NOT IN ('owner', 'manager') THEN
            RAISE EXCEPTION 'OWNER_EXCLUSIVE: Solo el Dueño o Co-Dueño puede eliminar reglas de comisión.'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.commission_rules WHERE id = p_rule_id AND business_id = p_business_id
    ) THEN
        RAISE EXCEPTION 'COMMISSION_RULE_NOT_FOUND: La regla de comisión no existe.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.operations op
        WHERE op.business_id = p_business_id
          AND op.commission_snapshot->>'rule_id' = p_rule_id::text
    ) THEN
        RAISE EXCEPTION 'RULE_HAS_HISTORY: Esta regla de comisión ya fue aplicada en operaciones y no puede eliminarse por auditoría. Puedes desactivarla en su lugar.';
    END IF;

    DELETE FROM public.commission_rules
    WHERE id = p_rule_id AND business_id = p_business_id;

    RETURN jsonb_build_object('success', true, 'deletedId', p_rule_id);
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_delete_commission_rule FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_delete_commission_rule TO authenticated, service_role, cash_control_app;
