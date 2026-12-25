-- ==============================================================================
-- Migración V2 #21: Caja 1 (Operativa) y Caja 2 (Colchón / Respaldo en operación)
-- ==============================================================================
-- 1. Renombra la caja operativa principal a "Caja 1".
-- 2. Crea la segunda caja física de respaldo (CASH-RESERVE -> "Caja 2") para
--    todos los negocios existentes y automáticamente para negocios nuevos.
-- 3. Protege a Caja 2 a nivel de base de datos para que ninguna operación de
--    mostrador (Depósitos / Retiros de clientes ni canjes de Otros) pueda usar
--    Caja 2 como caja de mostrador: Caja 2 solo se mueve mediante Fondos del
--    negocio (Traslado interno, Fondeo, Aportación de capital, Retiro del dueño
--    o Gasto operativo) y se cuenta físicamente en el Corte de caja (Paso 1).
-- ==============================================================================

-- 1. Estandarizar nombre de Caja 1 en recursos existentes
UPDATE public.treasury_resources
SET name = 'Caja 1',
    updated_at = now()
WHERE type = 'cash_box'
  AND code != 'CASH-RESERVE'
  AND name IN ('Caja Principal', 'Caja física', 'Caja Principal Efectivo');

-- 2. Crear Caja 2 (CASH-RESERVE) para cada negocio existente que aún no la tenga
INSERT INTO public.treasury_resources (
    business_id,
    code,
    name,
    type,
    currency,
    current_balance_cents,
    is_active
)
SELECT
    b.id,
    'CASH-RESERVE',
    'Caja 2',
    'cash_box'::public.treasury_resource_type,
    'MXN',
    0,
    true
FROM public.businesses b
WHERE NOT EXISTS (
    SELECT 1
    FROM public.treasury_resources tr
    WHERE tr.business_id = b.id
      AND tr.code = 'CASH-RESERVE'
);

-- 3. Normalizar Caja 1 y crear Caja 2 automáticamente al aprovisionar negocios nuevos
CREATE OR REPLACE FUNCTION public.trg_ensure_business_cash_boxes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.type = 'cash_box'
       AND NEW.code != 'CASH-RESERVE'
       AND NEW.name IN ('Caja Principal', 'Caja física', 'Caja Principal Efectivo')
    THEN
        NEW.name := 'Caja 1';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_treasury_normalize_cash_box_1 ON public.treasury_resources;
CREATE TRIGGER trg_treasury_normalize_cash_box_1
    BEFORE INSERT ON public.treasury_resources
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_ensure_business_cash_boxes();

DROP TRIGGER IF EXISTS trg_businesses_provision_cash_box_2 ON public.businesses;

CREATE OR REPLACE FUNCTION public.trg_provision_cash_box_2()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.type = 'cash_box' AND NEW.code != 'CASH-RESERVE' THEN
        INSERT INTO public.treasury_resources (
            business_id,
            code,
            name,
            type,
            currency,
            current_balance_cents,
            is_active
        )
        VALUES (
            NEW.business_id,
            'CASH-RESERVE',
            'Caja 2',
            'cash_box'::public.treasury_resource_type,
            'MXN',
            0,
            true
        )
        ON CONFLICT (business_id, code) DO NOTHING;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_treasury_provision_cash_box_2 ON public.treasury_resources;
CREATE TRIGGER trg_treasury_provision_cash_box_2
    AFTER INSERT ON public.treasury_resources
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_provision_cash_box_2();

-- 4. Blindaje en BD: operaciones de cliente (depósitos/retiros) nunca pueden usar Caja 2 (CASH-RESERVE)
CREATE OR REPLACE FUNCTION public.trg_operations_protect_cash_reserve()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.treasury_resources tr
        WHERE tr.business_id = NEW.business_id
          AND tr.code = 'CASH-RESERVE'
          AND tr.id IN (NEW.source_resource_id, NEW.destination_resource_id)
    ) THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Caja 2 es de respaldo y no puede usarse directamente en operaciones de clientes. Realiza un Traslado interno hacia Caja 1 o un banco.'
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_operations_protect_cash_reserve ON public.operations;
CREATE TRIGGER trg_operations_protect_cash_reserve
    BEFORE INSERT ON public.operations
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_operations_protect_cash_reserve();
