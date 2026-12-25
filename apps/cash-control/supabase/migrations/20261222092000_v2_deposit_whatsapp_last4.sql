-- ============================================================================
-- Migración V2 #18: Campo opcional "Últimos 4 dígitos de WhatsApp" en depósitos
-- ============================================================================
-- Permite guardar de forma opcional los últimos 4 dígitos del WhatsApp del
-- cliente en public.operations sin alterar la firma de rpc_register_customer_operation.
-- ============================================================================

ALTER TABLE public.operations
  ADD COLUMN IF NOT EXISTS whatsapp_last4 TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_operations_whatsapp_last4'
      AND conrelid = 'public.operations'::regclass
  ) THEN
    ALTER TABLE public.operations
      ADD CONSTRAINT chk_operations_whatsapp_last4
      CHECK (whatsapp_last4 IS NULL OR whatsapp_last4 ~ '^[0-9]{4}$');
  END IF;
END;
$$;

COMMENT ON COLUMN public.operations.whatsapp_last4 IS
  'Últimos 4 dígitos opcionales del número de WhatsApp del cliente (usado en depósitos para referencia rápida).';

CREATE OR REPLACE FUNCTION public.rpc_set_operation_whatsapp_last4(
  p_business_id UUID,
  p_operation_id UUID,
  p_whatsapp_last4 TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  v_clean := NULLIF(BTRIM(COALESCE(p_whatsapp_last4, '')), '');

  IF v_clean IS NOT NULL AND v_clean !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Los últimos 4 dígitos de WhatsApp deben ser exactamente 4 números.';
  END IF;

  UPDATE public.operations
  SET whatsapp_last4 = v_clean
  WHERE id = p_operation_id
    AND business_id = p_business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPERATION_NOT_FOUND: No se encontró la operación solicitada para esta empresa.';
  END IF;

  RETURN jsonb_build_object(
    'success', TRUE,
    'operation_id', p_operation_id,
    'whatsapp_last4', v_clean
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_set_operation_whatsapp_last4(UUID, UUID, TEXT)
  TO authenticated, service_role, cash_control_app;
