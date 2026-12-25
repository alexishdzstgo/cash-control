-- ==============================================================================
-- Migración V2 #20: Folios limpios en correcciones de Depósitos y Retiros
-- ==============================================================================
-- Corrige el formato residual `REP--0000XX-xxxx` / `REV--0000XX-xxxx` que
-- producía substr(folio, 4) sobre folios de 3 letras (DEP-/RET-):
--   - Operación de reemplazo vigente (REP-*): recibe el siguiente folio
--     consecutivo limpio de 6 dígitos (DEP-0000XX / RET-0000XX), uniforme con
--     el resto del sistema y listo para tickets PDF.
--   - Operación interna de reversión (REV--*): se normaliza a REV-DEP-0000XX /
--     REV-RET-0000XX sin doble guion.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.trg_assign_consecutive_operation_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_prefix TEXT;
    v_digits TEXT;
    v_candidate TEXT;
BEGIN
    -- 1. Normalizar folios internos de reversión con doble guion (REV--000030-xxxx -> REV-RET-000030)
    IF NEW.folio ~ '^REV--([0-9]{6})-[0-9a-f]{4}$' THEN
        v_prefix := CASE WHEN NEW.type = 'deposit' THEN 'DEP' ELSE 'RET' END;
        v_digits := substring(NEW.folio FROM '^REV--([0-9]{6})-');
        v_candidate := 'REV-' || v_prefix || '-' || v_digits;

        IF EXISTS (
            SELECT 1 FROM public.operations op
            WHERE op.business_id = NEW.business_id AND op.folio = v_candidate
        ) THEN
            NEW.folio := v_candidate || '-' || right(NEW.folio, 4);
        ELSE
            NEW.folio := v_candidate;
        END IF;
        RETURN NEW;
    END IF;

    -- 2. Operaciones normales y reemplazos vigentes de corrección (REP-*)
    --    reciben el siguiente folio consecutivo limpio de 6 dígitos (DEP-XXXXXX / RET-XXXXXX)
    IF NEW.folio IS NULL
       OR trim(NEW.folio) = ''
       OR NEW.folio ~ '^OP-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$'
       OR NEW.folio ~ '^REP-'
    THEN
        IF NEW.type = 'deposit' THEN
            NEW.folio := public.fn_next_business_folio(NEW.business_id, 'deposit');
        ELSIF NEW.type = 'withdrawal' THEN
            NEW.folio := public.fn_next_business_folio(NEW.business_id, 'withdrawal');
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
