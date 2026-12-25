-- Migración Paso 4: Historial, Auditoría (Correcciones y Aclaraciones) y Retiros Pendientes 100% V2

-- 1. Asegurar cuenta contable de control para retiros pendientes de entrega en todas las empresas existentes
INSERT INTO public.chart_of_accounts (business_id, code, name, type)
SELECT b.id, 'CLEARING_PENDING_WITHDRAWALS', 'Retiros Pendientes por Entregar', 'clearing_control'
FROM public.businesses b
WHERE NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts coa
    WHERE coa.business_id = b.id AND coa.code = 'CLEARING_PENDING_WITHDRAWALS'
);

-- 2. Tabla de entregas de retiros pendientes (vincula el asiento contable de Etapa 2 sin colisionar con idx_journal_entries_unique_source)
CREATE TABLE IF NOT EXISTS public.pending_withdrawal_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    operation_id UUID NOT NULL,
    shift_id UUID NOT NULL,
    receiver_name TEXT NOT NULL,
    commission_mode TEXT NOT NULL CHECK (commission_mode IN ('deposited', 'cash', 'deducted')),
    commission_cents BIGINT NOT NULL CHECK (commission_cents >= 0),
    operator_member_id UUID NOT NULL,
    auth_user_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_pending_withdrawal_deliveries_operation UNIQUE (business_id, operation_id),
    CONSTRAINT fk_pwd_operation FOREIGN KEY (business_id, operation_id)
        REFERENCES public.operations(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pwd_shift FOREIGN KEY (business_id, shift_id)
        REFERENCES public.shifts(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_pwd_operator FOREIGN KEY (business_id, operator_member_id)
        REFERENCES public.business_members(business_id, id) ON DELETE RESTRICT
);

GRANT SELECT ON TABLE public.pending_withdrawal_deliveries TO authenticated, service_role, cash_control_app;

-- Ampliar CHECK constraint de journal_entries.source_entity para incluir pending_withdrawal_deliveries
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
            'pending_withdrawal_deliveries'
        ));
END;
$$;

-- 3. Tabla inmutable de aclaraciones operativas vinculadas a operaciones de cliente
CREATE TABLE IF NOT EXISTS public.operation_clarifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    operation_id UUID NOT NULL,
    shift_id UUID NULL,
    reason TEXT NOT NULL,
    note TEXT NOT NULL,
    reference TEXT NULL,
    operator_member_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_op_clarifications_operation FOREIGN KEY (business_id, operation_id)
        REFERENCES public.operations(business_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_op_clarifications_operator FOREIGN KEY (business_id, operator_member_id)
        REFERENCES public.business_members(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_op_clarifications_business_op
    ON public.operation_clarifications (business_id, operation_id, created_at DESC);

GRANT SELECT ON TABLE public.operation_clarifications TO authenticated, service_role, cash_control_app;

-- 4. Actualizar validador de partida doble para soportar Retiros Pendientes (Etapa 1 registro y Etapa 2 entrega)
CREATE OR REPLACE FUNCTION public.fn_validate_journal_balance(p_journal_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_journal RECORD;
    v_fin_sum pg_catalog.int8;
    v_fin_count pg_catalog.int8;
    v_econ_sum pg_catalog.int8;
    v_econ_count pg_catalog.int8;
    v_total_count pg_catalog.int8;
    v_delta pg_catalog.int8;
    v_op RECORD;
    v_adm RECORD;
    v_res RECORD;
    v_count RECORD;
    v_inc_resource pg_catalog.uuid;
BEGIN
    -- 1. Verificar existencia del asiento cabecera (No omitir integridad si fue eliminado)
    SELECT j.id, j.entry_number, j.entry_type, j.business_id, j.source_entity, j.source_id
    INTO v_journal
    FROM public.journal_entries j
    WHERE j.id = p_journal_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Violación de integridad: El asiento contable con ID % referenciado en la transacción no existe o ha sido eliminado.', p_journal_id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- 2. Agregar sumas y conteos por separado para prevenir producto cartesiano (N x M)
    --    COALESCE es palabra clave de expresión SQL y no debe llevar prefijo de esquema.
    SELECT
        (SELECT COALESCE(pg_catalog.sum(fl.signed_amount_cents), 0) FROM public.financial_ledger_entries fl WHERE fl.journal_entry_id = p_journal_id),
        (SELECT pg_catalog.count(fl.id) FROM public.financial_ledger_entries fl WHERE fl.journal_entry_id = p_journal_id),
        (SELECT COALESCE(pg_catalog.sum(el.signed_amount_cents), 0) FROM public.economic_ledger_entries el WHERE el.journal_entry_id = p_journal_id),
        (SELECT pg_catalog.count(el.id) FROM public.economic_ledger_entries el WHERE el.journal_entry_id = p_journal_id)
    INTO v_fin_sum, v_fin_count, v_econ_sum, v_econ_count;

    v_total_count := v_fin_count + v_econ_count;

    -- 3. Validación de Asiento Vacío o Incompleto (< 2 líneas en total)
    IF v_total_count = 0 THEN
        RAISE EXCEPTION 'Violación contable: El asiento contable ID % (Número %, Tipo %) está vacío (0 líneas en financial_ledger_entries y economic_ledger_entries). Todo journal_entry debe tener líneas contables asociadas.',
            v_journal.id, v_journal.entry_number, v_journal.entry_type
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    IF v_total_count < 2 THEN
        RAISE EXCEPTION 'Violación contable: El asiento contable ID % (Número %, Tipo %) contiene solo % línea(s). La partida doble requiere al menos 2 líneas para balancearse.',
            v_journal.id, v_journal.entry_number, v_journal.entry_type, v_total_count
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- 4. Validación Semántica Estricta por Tipo y Subtipo de Hecho Contable

    -- 4.1 Operaciones de Clientes (customer_operation)
    IF v_journal.entry_type = 'customer_operation' THEN
        IF v_journal.source_entity NOT IN ('operations', 'pending_withdrawal_deliveries') THEN
            RAISE EXCEPTION 'Violación semántica: Los asientos customer_operation deben referenciar a operations o pending_withdrawal_deliveries (source_entity actual: %).',
                v_journal.source_entity
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_journal.source_entity = 'pending_withdrawal_deliveries' THEN
            SELECT op.type, op.origin, op.status, op.amount_cents, op.commission_cents, op.total_cents, op.source_resource_id, op.destination_resource_id, op.commission_snapshot
            INTO v_op
            FROM public.pending_withdrawal_deliveries pwd
            JOIN public.operations op
              ON op.id = pwd.operation_id AND op.business_id = pwd.business_id
            WHERE pwd.id = v_journal.source_id AND pwd.business_id = v_journal.business_id;
        ELSE
            SELECT op.type, op.origin, op.status, op.amount_cents, op.commission_cents, op.total_cents, op.source_resource_id, op.destination_resource_id, op.commission_snapshot
            INTO v_op
            FROM public.operations op
            WHERE op.id = v_journal.source_id AND op.business_id = v_journal.business_id;
        END IF;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Violación de integridad: La operación de cliente origen (ID %) no existe o pertenece a otro negocio.',
                v_journal.source_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        -- Validar op.status
        IF v_op.status IN ('cancelled', 'corrected') THEN
            RAISE EXCEPTION 'Violación semántica: La operación de cliente está en estado % y no admite nuevos asientos directos.',
                v_op.status
                USING ERRCODE = 'integrity_constraint_violation';
        ELSIF v_op.status NOT IN ('completed', 'pending_cash_delivery') THEN
            RAISE EXCEPTION 'Violación semántica: Estado de operación de cliente no reconocido o no operativo: %.',
                v_op.status
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        -- Validar op.type y op.origin
        IF v_op.type NOT IN ('deposit', 'withdrawal') THEN
            RAISE EXCEPTION 'Violación semántica: Tipo de operación de cliente no reconocido: %.',
                v_op.type
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_op.origin NOT IN ('NORMAL', 'AUDIT_ADJUSTMENT', 'AUDIT_RECLASSIFICATION') THEN
            RAISE EXCEPTION 'Violación semántica: Origen de operación no reconocido: %.',
                v_op.origin
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_op.origin = 'AUDIT_RECLASSIFICATION' THEN
            -- Excepción legítima puramente económica: Efectivo ya contado previamente
            IF v_fin_count != 0 THEN
                RAISE EXCEPTION 'Violación semántica: Las operaciones AUDIT_RECLASSIFICATION no deben tener líneas de tesorería (N=0 obligatorio, detectadas: %). El efectivo ya fue arqueado previamente.',
                    v_fin_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF v_op.commission_cents > 0 THEN
                IF v_econ_count != 2 THEN
                    RAISE EXCEPTION 'Violación semántica: Las operaciones AUDIT_RECLASSIFICATION con comisión requieren exactamente 2 líneas económicas (M=2, detectadas: %).',
                        v_econ_count
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                -- Cuentas concretas, signos e importes (debe registrar la comisión, no el capital del cliente)
                IF NOT EXISTS (
                    SELECT 1 FROM public.economic_ledger_entries el
                    JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                    WHERE el.journal_entry_id = p_journal_id
                      AND coa.code = 'CUSTODY_DISCREPANCY_SUSPENSE'
                      AND el.direction = 'DEBIT'
                      AND el.amount_cents = v_op.commission_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: AUDIT_RECLASSIFICATION exige DEBIT a CUSTODY_DISCREPANCY_SUSPENSE por la comisión ganada (% céntimos).',
                        v_op.commission_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM public.economic_ledger_entries el
                    JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                    WHERE el.journal_entry_id = p_journal_id
                      AND (coa.code = 'REV_COMMISSIONS' OR coa.type = 'revenue')
                      AND el.direction = 'CREDIT'
                      AND el.amount_cents = v_op.commission_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: AUDIT_RECLASSIFICATION exige CREDIT a REV_COMMISSIONS por la comisión ganada (% céntimos).',
                        v_op.commission_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            ELSE
                -- Sin comisión: ambos cortes ya reconocieron la realidad física y de banco, M=0
                IF v_econ_count != 0 THEN
                    RAISE EXCEPTION 'Violación semántica: AUDIT_RECLASSIFICATION con comisión cero no debe tener líneas económicas (M=0 obligatorio, detectadas: %).',
                        v_econ_count
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            END IF;

        ELSIF v_journal.source_entity = 'operations' AND v_op.type = 'withdrawal' AND v_op.status = 'pending_cash_delivery' THEN
            -- Etapa 1 de retiro pendiente: el dinero entra al banco y se registra pasivo transitorio (el efectivo sigue físicamente en caja, apartado).
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: Un retiro pendiente requiere 1 línea financiera (INFLOW banco) y 1 línea económica (CREDIT CLEARING_PENDING_WITHDRAWALS). Detectadas fin=%, econ=%.',
                    v_fin_count, v_econ_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id
                  AND fl.resource_id = v_op.source_resource_id
                  AND fl.direction = 'INFLOW'
                  AND fl.amount_cents = v_op.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: Retiro pendiente exige INFLOW en banco origen % por % céntimos.',
                    v_op.source_resource_id, v_op.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.code = 'CLEARING_PENDING_WITHDRAWALS'
                  AND el.direction = 'CREDIT'
                  AND el.amount_cents = v_op.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: Retiro pendiente exige CREDIT en CLEARING_PENDING_WITHDRAWALS por % céntimos.',
                    v_op.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_journal.source_entity = 'pending_withdrawal_deliveries' THEN
            -- Etapa 2 de retiro pendiente: entrega física del efectivo, liberación de CLEARING_PENDING_WITHDRAWALS y reconocimiento de comisión.
            DECLARE
                v_comm_mode pg_catalog.text := COALESCE(v_op.commission_snapshot->>'commission_mode', 'deposited');
                v_expected_cash_out pg_catalog.int8;
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM public.economic_ledger_entries el
                    JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                    WHERE el.journal_entry_id = p_journal_id
                      AND coa.code = 'CLEARING_PENDING_WITHDRAWALS'
                      AND el.direction = 'DEBIT'
                      AND el.amount_cents = v_op.amount_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: La entrega de retiro pendiente exige DEBIT en CLEARING_PENDING_WITHDRAWALS por % céntimos.',
                        v_op.amount_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                IF v_comm_mode IN ('cash', 'deducted') THEN
                    v_expected_cash_out := v_op.amount_cents - v_op.commission_cents;
                ELSE
                    v_expected_cash_out := v_op.amount_cents;
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM public.financial_ledger_entries fl
                    WHERE fl.journal_entry_id = p_journal_id
                      AND fl.resource_id = v_op.destination_resource_id
                      AND fl.direction = 'OUTFLOW'
                      AND fl.amount_cents = v_expected_cash_out
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: La entrega de retiro pendiente exige OUTFLOW en caja % por % céntimos.',
                        v_op.destination_resource_id, v_expected_cash_out
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                IF v_op.commission_cents > 0 THEN
                    IF NOT EXISTS (
                        SELECT 1 FROM public.economic_ledger_entries el
                        JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                        WHERE el.journal_entry_id = p_journal_id
                          AND (coa.code = 'REV_COMMISSIONS' OR coa.type = 'revenue')
                          AND el.direction = 'CREDIT'
                          AND el.amount_cents = v_op.commission_cents
                    ) THEN
                        RAISE EXCEPTION 'Violación semántica: La entrega de retiro pendiente con comisión exige CREDIT en REV_COMMISSIONS por % céntimos.',
                            v_op.commission_cents
                            USING ERRCODE = 'integrity_constraint_violation';
                    END IF;

                    IF v_comm_mode = 'deposited' AND NOT EXISTS (
                        SELECT 1 FROM public.financial_ledger_entries fl
                        WHERE fl.journal_entry_id = p_journal_id
                          AND fl.resource_id = v_op.source_resource_id
                          AND fl.direction = 'INFLOW'
                          AND fl.amount_cents = v_op.commission_cents
                    ) THEN
                        RAISE EXCEPTION 'Violación semántica: La entrega de retiro pendiente con comisión depositada exige INFLOW en banco % por % céntimos.',
                            v_op.source_resource_id, v_op.commission_cents
                            USING ERRCODE = 'integrity_constraint_violation';
                    END IF;
                END IF;
            END;

        ELSE
            -- Operaciones ordinarias (NORMAL, AUDIT_ADJUSTMENT):
            -- Validar cardinalidad financiera: exactamente 2 líneas de tesorería (entrada y salida)
            IF v_fin_count != 2 THEN
                RAISE EXCEPTION 'Violación semántica: Las operaciones ordinarias de cliente (% - %) requieren exactamente 2 líneas de tesorería (N=2, detectadas: %).',
                    v_op.type, v_op.origin, v_fin_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Determinar importes esperados según tipo de operación y modo de comisión
            DECLARE
                v_expected_src_cents pg_catalog.int8;
                v_expected_dst_cents pg_catalog.int8;
                v_comm_mode pg_catalog.text;
            BEGIN
                v_comm_mode := COALESCE(v_op.commission_snapshot->>'commission_mode', 'deposited');

                IF v_op.type = 'withdrawal' AND v_comm_mode IN ('cash', 'deducted') THEN
                    -- Retiro con comisión pagada en efectivo o descontada del retiro:
                    -- Banco (origen) recibe amount_cents (el cliente transfiere solo el monto solicitado)
                    -- Caja (destino) entrega amount_cents - commission_cents (neto entregado en ventanilla)
                    v_expected_src_cents := v_op.amount_cents;
                    v_expected_dst_cents := v_op.amount_cents - v_op.commission_cents;
                ELSE
                    -- Depósitos y retiros con comisión depositada en banco:
                    -- Origen recibe total_cents (amount_cents + commission_cents)
                    -- Destino entrega amount_cents
                    v_expected_src_cents := v_op.total_cents;
                    v_expected_dst_cents := v_op.amount_cents;
                END IF;

                -- Validar recurso origen (INFLOW de v_expected_src_cents)
                IF NOT EXISTS (
                    SELECT 1 FROM public.financial_ledger_entries fl
                    WHERE fl.journal_entry_id = p_journal_id
                      AND fl.resource_id = v_op.source_resource_id
                      AND fl.direction = 'INFLOW'
                      AND fl.amount_cents = v_expected_src_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: La operación de cliente exige INFLOW en el recurso origen % por % céntimos.',
                        v_op.source_resource_id, v_expected_src_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                -- Validar recurso destino (OUTFLOW de v_expected_dst_cents)
                IF NOT EXISTS (
                    SELECT 1 FROM public.financial_ledger_entries fl
                    WHERE fl.journal_entry_id = p_journal_id
                      AND fl.resource_id = v_op.destination_resource_id
                      AND fl.direction = 'OUTFLOW'
                      AND fl.amount_cents = v_expected_dst_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: La operación de cliente exige OUTFLOW en el recurso destino % por % céntimos.',
                        v_op.destination_resource_id, v_expected_dst_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            END;

            -- Validar comisión económica
            IF v_op.commission_cents > 0 THEN
                IF v_econ_count != 1 THEN
                    RAISE EXCEPTION 'Violación semántica: Las operaciones de cliente con comisión (% céntimos) requieren exactamente 1 línea económica (M=1, detectadas: %).',
                        v_op.commission_cents, v_econ_count
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM public.economic_ledger_entries el
                    JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                    WHERE el.journal_entry_id = p_journal_id
                      AND (coa.code = 'REV_COMMISSIONS' OR coa.type = 'revenue')
                      AND el.direction = 'CREDIT'
                      AND el.amount_cents = v_op.commission_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: La operación exige CREDIT a cuenta de ingreso (REV_COMMISSIONS) por la comisión (% céntimos).',
                        v_op.commission_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            ELSE
                -- Comisión cero (promocional / sin cobro de tarifa)
                IF v_econ_count != 0 THEN
                    RAISE EXCEPTION 'Violación semántica: Las operaciones de cliente con comisión cero no deben tener líneas económicas (M=0 obligatorio, detectadas: %).',
                        v_econ_count
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            END IF;
        END IF;

    -- 4.2 Movimientos Administrativos (administrative_movement)
    ELSIF v_journal.entry_type = 'administrative_movement' THEN
        IF v_journal.source_entity != 'administrative_movements' THEN
            RAISE EXCEPTION 'Violación semántica: Los asientos administrative_movement deben referenciar a administrative_movements (source_entity actual: %).',
                v_journal.source_entity
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        SELECT adm.category, adm.amount_cents, adm.origin_resource_id, adm.destination_resource_id
        INTO v_adm
        FROM public.administrative_movements adm
        WHERE adm.id = v_journal.source_id AND adm.business_id = v_journal.business_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Violación de integridad: El movimiento administrativo origen (ID %) no existe o pertenece a otro negocio.',
                v_journal.source_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_adm.category = 'transfer_internal' THEN
            -- Exige al menos dos líneas financieras y cero líneas económicas
            IF v_econ_count != 0 THEN
                RAISE EXCEPTION 'Violación semántica: Los traslados internos (transfer_internal) son puramente financieros y no deben tener líneas económicas (M=0 obligatorio, detectadas: %).',
                    v_econ_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_fin_count < 2 THEN
                RAISE EXCEPTION 'Violación semántica: Los traslados internos (transfer_internal) requieren al menos dos líneas financieras (detectadas: %).',
                    v_fin_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Recursos distintos válidos del mismo negocio
            IF v_adm.origin_resource_id IS NULL OR v_adm.destination_resource_id IS NULL THEN
                RAISE EXCEPTION 'Violación semántica: Los traslados internos requieren recurso de origen y de destino obligatorios.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_adm.origin_resource_id = v_adm.destination_resource_id THEN
                RAISE EXCEPTION 'Violación semántica: Los traslados internos requieren que el recurso de origen y destino sean distintos.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Salida e ingreso por el mismo importe
            DECLARE
                v_out_amount pg_catalog.int8;
                v_in_amount pg_catalog.int8;
            BEGIN
                SELECT fl.amount_cents INTO v_out_amount
                FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id 
                  AND fl.resource_id = v_adm.origin_resource_id 
                  AND fl.direction = 'OUTFLOW';

                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Violación semántica: El traslado interno carece de la línea de salida (OUTFLOW) del recurso origen %.',
                        v_adm.origin_resource_id
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                SELECT fl.amount_cents INTO v_in_amount
                FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id 
                  AND fl.resource_id = v_adm.destination_resource_id 
                  AND fl.direction = 'INFLOW';

                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Violación semántica: El traslado interno carece de la línea de entrada (INFLOW) al recurso destino %.',
                        v_adm.destination_resource_id
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;

                IF v_out_amount != v_in_amount OR v_out_amount != v_adm.amount_cents THEN
                    RAISE EXCEPTION 'Violación semántica: En un traslado interno la salida (% céntimos) y la entrada (% céntimos) deben ser idénticas y coincidir con el monto declarado (% céntimos).',
                        v_out_amount, v_in_amount, v_adm.amount_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            END;

        ELSIF v_adm.category = 'funding_in' THEN
            -- Fondeo de tesorería: Entrada a destination_resource_id y contrapartida patrimonial o clearing
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: funding_in requiere exactamente 1 línea de tesorería (N=1) y 1 línea económica (M=1).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_adm.destination_resource_id IS NULL THEN
                RAISE EXCEPTION 'Violación semántica: funding_in requiere destination_resource_id obligatorio.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id
                  AND fl.resource_id = v_adm.destination_resource_id
                  AND fl.direction = 'INFLOW'
                  AND fl.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: funding_in exige INFLOW al recurso destino % por % céntimos.',
                    v_adm.destination_resource_id, v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.type IN ('equity', 'clearing_control')
                  AND el.direction = 'CREDIT'
                  AND el.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: funding_in exige CREDIT a cuenta de patrimonio o clearing por % céntimos.',
                    v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_adm.category = 'expense_out' THEN
            -- Gasto operativo pagado: Salida de origin_resource_id y contrapartida de gasto
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: expense_out requiere exactamente 1 línea de salida de tesorería (N=1) y 1 línea de gasto (M=1).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_adm.origin_resource_id IS NULL THEN
                RAISE EXCEPTION 'Violación semántica: expense_out requiere origin_resource_id obligatorio.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id
                  AND fl.resource_id = v_adm.origin_resource_id
                  AND fl.direction = 'OUTFLOW'
                  AND fl.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: expense_out exige OUTFLOW del recurso origen % por % céntimos.',
                    v_adm.origin_resource_id, v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.type = 'expense'
                  AND el.direction = 'DEBIT'
                  AND el.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: expense_out exige DEBIT a cuenta de gasto por % céntimos.',
                    v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_adm.category = 'owner_capital_injection' THEN
            -- Aportación de capital: Entrada a destination_resource_id y crédito a patrimonio (equity)
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: owner_capital_injection requiere exactamente 1 línea de tesorería (N=1) y 1 línea de patrimonio (M=1).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_adm.destination_resource_id IS NULL THEN
                RAISE EXCEPTION 'Violación semántica: owner_capital_injection requiere destination_resource_id obligatorio.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id
                  AND fl.resource_id = v_adm.destination_resource_id
                  AND fl.direction = 'INFLOW'
                  AND fl.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: owner_capital_injection exige INFLOW al recurso destino % por % céntimos.',
                    v_adm.destination_resource_id, v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.type = 'equity'
                  AND el.direction = 'CREDIT'
                  AND el.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: owner_capital_injection exige CREDIT a cuenta de patrimonio (equity) por % céntimos.',
                    v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_adm.category = 'owner_drawing_withdrawal' THEN
            -- Retiro de utilidades del dueño: Salida de origin_resource_id y débito a patrimonio (equity)
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: owner_drawing_withdrawal requiere exactamente 1 línea de tesorería (N=1) y 1 línea de patrimonio (M=1).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_adm.origin_resource_id IS NULL THEN
                RAISE EXCEPTION 'Violación semántica: owner_drawing_withdrawal requiere origin_resource_id obligatorio.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id
                  AND fl.resource_id = v_adm.origin_resource_id
                  AND fl.direction = 'OUTFLOW'
                  AND fl.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: owner_drawing_withdrawal exige OUTFLOW del recurso origen % por % céntimos.',
                    v_adm.origin_resource_id, v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.type = 'equity'
                  AND el.direction = 'DEBIT'
                  AND el.amount_cents = v_adm.amount_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: owner_drawing_withdrawal exige DEBIT a cuenta de patrimonio (equity) por % céntimos.',
                    v_adm.amount_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_adm.category = 'reconciliation_adjustment' THEN
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: reconciliation_adjustment requiere exactamente N=1 y M=1.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_adm.origin_resource_id IS NOT NULL THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.financial_ledger_entries fl
                    WHERE fl.journal_entry_id = p_journal_id
                      AND fl.resource_id = v_adm.origin_resource_id
                      AND fl.direction = 'OUTFLOW'
                      AND fl.amount_cents = v_adm.amount_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: reconciliation_adjustment de salida exige OUTFLOW de origin_resource_id por % céntimos.',
                        v_adm.amount_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            ELSIF v_adm.destination_resource_id IS NOT NULL THEN
                IF NOT EXISTS (
                    SELECT 1 FROM public.financial_ledger_entries fl
                    WHERE fl.journal_entry_id = p_journal_id
                      AND fl.resource_id = v_adm.destination_resource_id
                      AND fl.direction = 'INFLOW'
                      AND fl.amount_cents = v_adm.amount_cents
                ) THEN
                    RAISE EXCEPTION 'Violación semántica: reconciliation_adjustment de entrada exige INFLOW a destination_resource_id por % céntimos.',
                        v_adm.amount_cents
                        USING ERRCODE = 'integrity_constraint_violation';
                END IF;
            END IF;
        ELSE
            RAISE EXCEPTION 'Violación semántica: Categoría administrativa no reconocida: %.',
                v_adm.category
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

    -- 4.3 Cortes y Conciliaciones (cut_reconciliation)
    ELSIF v_journal.entry_type = 'cut_reconciliation' THEN
        IF v_journal.source_entity != 'cuts' THEN
            RAISE EXCEPTION 'Violación semántica: Los asientos cut_reconciliation deben referenciar a cuts (source_entity actual: %).',
                v_journal.source_entity
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        DECLARE
            v_cut RECORD;
            v_expected_adjustments_count pg_catalog.int8 := 0;
        BEGIN
            SELECT c.status
            INTO v_cut
            FROM public.cuts c
            WHERE c.id = v_journal.source_id AND c.business_id = v_journal.business_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Violación de integridad: El corte origen (ID %) no existe o pertenece a otro negocio.',
                    v_journal.source_id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF v_cut.status NOT IN ('completed', 'completed_with_issues') THEN
                RAISE EXCEPTION 'Violación semántica: Solo se permite emitir reconciliación para cortes con estado completed o completed_with_issues (estado actual: %).',
                    v_cut.status
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF v_fin_count < 1 OR v_econ_count < 1 THEN
                RAISE EXCEPTION 'Violación semántica: Los cortes (cut_reconciliation) requieren obligatoriamente ajustar un recurso de tesorería (N >= 1) contra la cuenta de suspenso (M >= 1).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Todas las líneas económicas deben imputarse a CUSTODY_DISCREPANCY_SUSPENSE
            IF EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.code != 'CUSTODY_DISCREPANCY_SUSPENSE'
            ) THEN
                RAISE EXCEPTION 'Violación semántica: En cut_reconciliation todas las líneas económicas deben registrarse exclusivamente en la cuenta CUSTODY_DISCREPANCY_SUSPENSE.'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Validar correspondencia con arqueos físicos (cut_cash_counts) y conciliaciones bancarias (bank_audits)
            FOR v_count IN (
                SELECT resource_id, difference_cents
                FROM public.cut_cash_counts
                WHERE cut_id = v_journal.source_id AND difference_cents != 0
                UNION ALL
                SELECT resource_id, difference_cents
                FROM public.bank_audits
                WHERE cut_id = v_journal.source_id AND difference_cents != 0
            ) LOOP
                v_expected_adjustments_count := v_expected_adjustments_count + 1;

                IF v_count.difference_cents < 0 THEN
                    IF NOT EXISTS (
                        SELECT 1 FROM public.financial_ledger_entries fl
                        WHERE fl.journal_entry_id = p_journal_id
                          AND fl.resource_id = v_count.resource_id
                          AND fl.direction = 'OUTFLOW'
                          AND fl.amount_cents = pg_catalog.abs(v_count.difference_cents)
                    ) THEN
                        RAISE EXCEPTION 'Violación semántica: El corte exige ajuste de salida (OUTFLOW) en el recurso % por el faltante de % céntimos.',
                            v_count.resource_id, pg_catalog.abs(v_count.difference_cents)
                            USING ERRCODE = 'integrity_constraint_violation';
                    END IF;
                ELSIF v_count.difference_cents > 0 THEN
                    IF NOT EXISTS (
                        SELECT 1 FROM public.financial_ledger_entries fl
                        WHERE fl.journal_entry_id = p_journal_id
                          AND fl.resource_id = v_count.resource_id
                          AND fl.direction = 'INFLOW'
                          AND fl.amount_cents = v_count.difference_cents
                    ) THEN
                        RAISE EXCEPTION 'Violación semántica: El corte exige ajuste de entrada (INFLOW) en el recurso % por el sobrante de % céntimos.',
                            v_count.resource_id, v_count.difference_cents
                            USING ERRCODE = 'integrity_constraint_violation';
                    END IF;
                END IF;
            END LOOP;

            -- Si hubo conteos con diferencias registradas, verificar que no existan líneas financieras espurias
            IF v_expected_adjustments_count > 0 AND v_fin_count != v_expected_adjustments_count THEN
                RAISE EXCEPTION 'Violación semántica: La cantidad de líneas de tesorería del corte (%) difiere de la cantidad de discrepancias auditadas (%).',
                    v_fin_count, v_expected_adjustments_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
        END;

    -- 4.4 Resoluciones de Incidencia (incidence_resolution)
    ELSIF v_journal.entry_type = 'incidence_resolution' THEN
        IF v_journal.source_entity != 'incidence_resolutions' THEN
            RAISE EXCEPTION 'Violación semántica: Los asientos incidence_resolution deben referenciar a incidence_resolutions (source_entity actual: %).',
                v_journal.source_entity
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        SELECT res.event_type, res.amount_resolved_cents, res.incidence_id
        INTO v_res
        FROM public.incidence_resolutions res
        WHERE res.id = v_journal.source_id AND res.business_id = v_journal.business_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Violación de integridad: La resolución de incidencia origen (ID %) no existe o pertenece a otro negocio.',
                v_journal.source_id
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        IF v_res.event_type = 'confirmed_loss' THEN
            IF v_fin_count != 0 THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_loss no debe mover tesorería (N=0 obligatorio, detectadas: %).',
                    v_fin_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_econ_count != 2 THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_loss requiere exactamente 2 líneas económicas (M=2, detectadas: %).',
                    v_econ_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND (coa.code = 'EXP_CONFIRMED_LOSS' OR coa.type = 'expense')
                  AND el.direction = 'DEBIT'
                  AND el.amount_cents = v_res.amount_resolved_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_loss exige DEBIT a cuenta de gasto por % céntimos.',
                    v_res.amount_resolved_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.code = 'CUSTODY_DISCREPANCY_SUSPENSE'
                  AND el.direction = 'CREDIT'
                  AND el.amount_cents = v_res.amount_resolved_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_loss exige CREDIT a CUSTODY_DISCREPANCY_SUSPENSE por % céntimos.',
                    v_res.amount_resolved_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_res.event_type = 'confirmed_surplus' THEN
            IF v_fin_count != 0 THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_surplus no debe mover tesorería (N=0 obligatorio, detectadas: %).',
                    v_fin_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
            IF v_econ_count != 2 THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_surplus requiere exactamente 2 líneas económicas (M=2, detectadas: %).',
                    v_econ_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.code = 'CUSTODY_DISCREPANCY_SUSPENSE'
                  AND el.direction = 'DEBIT'
                  AND el.amount_cents = v_res.amount_resolved_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_surplus exige DEBIT a CUSTODY_DISCREPANCY_SUSPENSE por % céntimos.',
                    v_res.amount_resolved_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.type = 'revenue'
                  AND el.direction = 'CREDIT'
                  AND el.amount_cents = v_res.amount_resolved_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: confirmed_surplus exige CREDIT a cuenta de ingreso por % céntimos.',
                    v_res.amount_resolved_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_res.event_type IN ('reintegration_partial', 'reintegration_final') THEN
            IF v_fin_count != 1 OR v_econ_count != 1 THEN
                RAISE EXCEPTION 'Violación semántica: Los reintegros de faltantes requieren exactamente 1 línea de tesorería (N=1) y 1 línea económica (M=1).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Obtener el recurso original de la incidencia para validar que el dinero ingrese a la caja/banco correcta
            SELECT inc.origin_resource_id INTO v_inc_resource
            FROM public.incidences inc
            WHERE inc.id = v_res.incidence_id AND inc.business_id = v_journal.business_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Violación de integridad: La incidencia asociada (ID %) no existe o pertenece a otro negocio.',
                    v_res.incidence_id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.financial_ledger_entries fl
                WHERE fl.journal_entry_id = p_journal_id
                  AND fl.resource_id = v_inc_resource
                  AND fl.direction = 'INFLOW'
                  AND fl.amount_cents = v_res.amount_resolved_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: El reintegro exige INFLOW en el recurso original de la incidencia (%) por % céntimos.',
                    v_inc_resource, v_res.amount_resolved_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM public.economic_ledger_entries el
                JOIN public.chart_of_accounts coa ON coa.id = el.account_id
                WHERE el.journal_entry_id = p_journal_id
                  AND coa.code = 'CUSTODY_DISCREPANCY_SUSPENSE'
                  AND el.direction = 'CREDIT'
                  AND el.amount_cents = v_res.amount_resolved_cents
            ) THEN
                RAISE EXCEPTION 'Violación semántica: El reintegro exige CREDIT a CUSTODY_DISCREPANCY_SUSPENSE por % céntimos.',
                    v_res.amount_resolved_cents
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

        ELSIF v_res.event_type = 'explained_by_operation' THEN
            RAISE EXCEPTION 'Violación semántica: Las resoluciones explained_by_operation no emiten asiento propio (el hecho contable corresponde a la operación explicativa).'
                USING ERRCODE = 'integrity_constraint_violation';
        ELSE
            RAISE EXCEPTION 'Violación semántica: Tipo de resolución de incidencia desconocido: %.',
                v_res.event_type
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

    -- 4.5 Correcciones de Operación (operation_correction)
    ELSIF v_journal.entry_type = 'operation_correction' THEN
        IF v_journal.source_entity != 'operation_corrections' THEN
            RAISE EXCEPTION 'Violación semántica: Los asientos operation_correction deben referenciar a operation_corrections (source_entity actual: %).',
                v_journal.source_entity
                USING ERRCODE = 'integrity_constraint_violation';
        END IF;

        DECLARE
            v_corr RECORD;
            v_orig_journal RECORD;
            v_mismatch_count pg_catalog.int8;
            v_orig_fin_count pg_catalog.int8;
            v_orig_econ_count pg_catalog.int8;
        BEGIN
            SELECT corr.original_operation_id, corr.reversal_operation_id, corr.replacement_operation_id
            INTO v_corr
            FROM public.operation_corrections corr
            WHERE corr.id = v_journal.source_id AND corr.business_id = v_journal.business_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Violación de integridad: El registro de corrección origen (ID %) no existe o pertenece a otro negocio.',
                    v_journal.source_id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Localizar el asiento original
            SELECT j.id, j.entry_number, j.entry_type
            INTO v_orig_journal
            FROM public.journal_entries j
            WHERE j.source_entity = 'operations' 
              AND j.source_id = v_corr.original_operation_id 
              AND j.business_id = v_journal.business_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Violación de integridad: No se encontró el asiento de diario original correspondiente a la operación %.',
                    v_corr.original_operation_id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Impedir revertir dos veces el mismo asiento original
            SELECT pg_catalog.count(j.id)
            INTO v_mismatch_count
            FROM public.journal_entries j
            JOIN public.operation_corrections oc ON oc.id = j.source_id
            WHERE j.entry_type = 'operation_correction'
              AND j.business_id = v_journal.business_id
              AND oc.original_operation_id = v_corr.original_operation_id
              AND j.id != v_journal.id;

            IF v_mismatch_count > 0 THEN
                RAISE EXCEPTION 'Violación de integridad: El asiento original (Operación %) ya fue revertido por otro asiento. No se permite doble reversión.',
                    v_corr.original_operation_id
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Reversión fiel espejo: misma cardinalidad total (incluyendo entrega Etapa 2 si fue retiro pendiente)
            SELECT pg_catalog.count(fl.id) INTO v_orig_fin_count
            FROM public.financial_ledger_entries fl
            WHERE fl.journal_entry_id = v_orig_journal.id
               OR fl.journal_entry_id IN (
                   SELECT j2.id FROM public.journal_entries j2
                   JOIN public.pending_withdrawal_deliveries pwd ON pwd.id = j2.source_id
                   WHERE j2.business_id = v_journal.business_id
                     AND j2.source_entity = 'pending_withdrawal_deliveries'
                     AND pwd.operation_id = v_corr.original_operation_id
               );
            SELECT pg_catalog.count(el.id) INTO v_orig_econ_count
            FROM public.economic_ledger_entries el
            WHERE el.journal_entry_id = v_orig_journal.id
               OR el.journal_entry_id IN (
                   SELECT j2.id FROM public.journal_entries j2
                   JOIN public.pending_withdrawal_deliveries pwd ON pwd.id = j2.source_id
                   WHERE j2.business_id = v_journal.business_id
                     AND j2.source_entity = 'pending_withdrawal_deliveries'
                     AND pwd.operation_id = v_corr.original_operation_id
               );

            IF v_fin_count != v_orig_fin_count OR v_econ_count != v_orig_econ_count THEN
                RAISE EXCEPTION 'Violación semántica: La reversión no es fiel. Cardinalidad original (Fin: %, Econ: %) difiere de reversión (Fin: %, Econ: %).',
                    v_orig_fin_count, v_orig_econ_count, v_fin_count, v_econ_count
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Reversión fiel: cada línea financiera original con dirección invertida y misma multiplicidad (Multiconjunto Biyectivo)
            SELECT pg_catalog.count(*)
            INTO v_mismatch_count
            FROM (
                SELECT resource_id, amount_cents,
                       CASE WHEN direction = 'INFLOW' THEN 'OUTFLOW'::public.financial_direction ELSE 'INFLOW'::public.financial_direction END AS exp_direction,
                       pg_catalog.count(*) AS cnt
                FROM public.financial_ledger_entries
                WHERE journal_entry_id = v_orig_journal.id
                   OR journal_entry_id IN (
                       SELECT j2.id FROM public.journal_entries j2
                       JOIN public.pending_withdrawal_deliveries pwd ON pwd.id = j2.source_id
                       WHERE j2.business_id = v_journal.business_id
                         AND j2.source_entity = 'pending_withdrawal_deliveries'
                         AND pwd.operation_id = v_corr.original_operation_id
                   )
                GROUP BY resource_id, amount_cents, direction
            ) o
            FULL OUTER JOIN (
                SELECT resource_id, amount_cents, direction, pg_catalog.count(*) AS cnt
                FROM public.financial_ledger_entries
                WHERE journal_entry_id = v_journal.id
                GROUP BY resource_id, amount_cents, direction
            ) r ON o.resource_id = r.resource_id
               AND o.amount_cents = r.amount_cents
               AND o.exp_direction = r.direction
            WHERE o.cnt IS DISTINCT FROM r.cnt;

            IF v_mismatch_count > 0 THEN
                RAISE EXCEPTION 'Violación semántica: La reversión financiera no es espejo multiconjunto exacto del asiento original (cardinalidades, montos, recursos o direcciones no coinciden).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;

            -- Reversión fiel: cada línea económica original con dirección invertida y misma multiplicidad (Multiconjunto Biyectivo)
            SELECT pg_catalog.count(*)
            INTO v_mismatch_count
            FROM (
                SELECT account_id, amount_cents,
                       CASE WHEN direction = 'DEBIT' THEN 'CREDIT'::public.economic_direction ELSE 'DEBIT'::public.economic_direction END AS exp_direction,
                       pg_catalog.count(*) AS cnt
                FROM public.economic_ledger_entries
                WHERE journal_entry_id = v_orig_journal.id
                   OR journal_entry_id IN (
                       SELECT j2.id FROM public.journal_entries j2
                       JOIN public.pending_withdrawal_deliveries pwd ON pwd.id = j2.source_id
                       WHERE j2.business_id = v_journal.business_id
                         AND j2.source_entity = 'pending_withdrawal_deliveries'
                         AND pwd.operation_id = v_corr.original_operation_id
                   )
                GROUP BY account_id, amount_cents, direction
            ) o
            FULL OUTER JOIN (
                SELECT account_id, amount_cents, direction, pg_catalog.count(*) AS cnt
                FROM public.economic_ledger_entries
                WHERE journal_entry_id = v_journal.id
                GROUP BY account_id, amount_cents, direction
            ) r ON o.account_id = r.account_id
               AND o.amount_cents = r.amount_cents
               AND o.exp_direction = r.direction
            WHERE o.cnt IS DISTINCT FROM r.cnt;

            IF v_mismatch_count > 0 THEN
                RAISE EXCEPTION 'Violación semántica: La reversión económica no es espejo multiconjunto exacto del asiento original (cardinalidades, montos, cuentas o direcciones no coinciden).'
                    USING ERRCODE = 'integrity_constraint_violation';
            END IF;
        END;

    ELSE
        RAISE EXCEPTION 'Violación semántica: Tipo de asiento no reconocido: %.',
            v_journal.entry_type
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- 5. Invariante Universal de Conservación: SUM(financial) + SUM(economic) = 0
    v_delta := v_fin_sum + v_econ_sum;
    IF v_delta != 0 THEN
        RAISE EXCEPTION 'Violación de balance contable: El asiento contable ID % (Número %, Tipo %) está desbalanceado. Suma tesorería: % céntimos, Suma económica: % céntimos, Descuadre neto: % céntimos (debe ser 0).',
            v_journal.id, v_journal.entry_number, v_journal.entry_type, v_fin_sum, v_econ_sum, v_delta
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    RETURN true;
END;
$function$;

-- 5. RPC: Registrar Retiro Pendiente de Entrega (Etapa 1)
CREATE OR REPLACE FUNCTION public.rpc_register_pending_withdrawal(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_amount_cents BIGINT,
    p_source_bank_resource_id UUID,
    p_destination_cash_resource_id UUID,
    p_bank_folio TEXT,
    p_pending_reason TEXT,
    p_pending_reason_details TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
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
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_clean_folio TEXT := trim(COALESCE(p_bank_folio, ''));
    v_clean_reason TEXT := trim(COALESCE(p_pending_reason, ''));
    v_cash_balance_cents BIGINT;
    v_pending_reserved_cents BIGINT;
    v_clearing_account_id UUID;
    v_folio TEXT;
    v_entry_num BIGINT;
    v_operation_id UUID;
    v_journal_id UUID;
    v_bank_move RECORD;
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
            RAISE EXCEPTION 'NO_OPEN_SHIFT: Inicia un turno en la estación para registrar retiros pendientes.';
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
                    RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno para registrar retiros pendientes.'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id AND bm.role = 'owner' AND bm.status = 'active'
            ORDER BY bm.created_at ASC LIMIT 1;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa, token de terminal o credenciales de operador.';
    END IF;

    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_req_payload := jsonb_build_object(
        'amount_cents', p_amount_cents,
        'source_bank_resource_id', p_source_bank_resource_id,
        'destination_cash_resource_id', p_destination_cash_resource_id,
        'bank_folio', v_clean_folio,
        'pending_reason', v_clean_reason
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_register_pending_withdrawal', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_register_pending_withdrawal' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para otra operación.'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros distintos.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando esta clave.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
        RAISE EXCEPTION 'INVALID_AMOUNT: El monto del retiro pendiente debe ser mayor a cero.'
            USING ERRCODE = 'check_violation';
    END IF;

    IF v_clean_folio = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El folio o referencia bancaria es obligatorio.';
    END IF;

    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Selecciona el motivo por el cual el retiro queda pendiente.';
    END IF;

    -- Evitar duplicado de referencia bancaria activa en el mismo banco
    IF EXISTS (
        SELECT 1 FROM public.operations op
        WHERE op.business_id = p_business_id
          AND op.type = 'withdrawal'
          AND op.source_resource_id = p_source_bank_resource_id
          AND op.status IN ('completed', 'pending_cash_delivery')
          AND lower(trim(COALESCE(op.bank_folio, ''))) = lower(v_clean_folio)
          AND op.folio NOT LIKE 'REV-%'
    ) THEN
        RAISE EXCEPTION 'DUPLICATE_BANK_REFERENCE: Ya existe un retiro registrado con esta referencia bancaria en el banco seleccionado.';
    END IF;

    -- Bloquear caja física para validar que haya efectivo disponible suficiente para apartar
    SELECT current_balance_cents INTO v_cash_balance_cents
    FROM public.treasury_resources
    WHERE id = p_destination_cash_resource_id AND business_id = p_business_id AND type = 'cash_box' AND is_active = true
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'RESOURCE_NOT_FOUND: Caja física activa no encontrada.';
    END IF;

    SELECT COALESCE(SUM(amount_cents), 0) INTO v_pending_reserved_cents
    FROM public.operations
    WHERE business_id = p_business_id
      AND type = 'withdrawal'
      AND status = 'pending_cash_delivery';

    IF (v_cash_balance_cents - v_pending_reserved_cents) < p_amount_cents THEN
        RAISE EXCEPTION 'INSUFFICIENT_FUNDS: No hay efectivo disponible suficiente en caja física para apartar este retiro pendiente.';
    END IF;

    -- Obtener o crear cuenta CLEARING_PENDING_WITHDRAWALS
    SELECT id INTO v_clearing_account_id
    FROM public.chart_of_accounts
    WHERE business_id = p_business_id AND code = 'CLEARING_PENDING_WITHDRAWALS'
    LIMIT 1;
    IF NOT FOUND THEN
        INSERT INTO public.chart_of_accounts (business_id, code, name, type)
        VALUES (p_business_id, 'CLEARING_PENDING_WITHDRAWALS', 'Retiros Pendientes por Entregar', 'clearing_control')
        RETURNING id INTO v_clearing_account_id;
    END IF;

    v_folio := 'OP-' || to_char(clock_timestamp(), 'YYYYMMDD-HH24MISS-') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);

    INSERT INTO public.operations (
        business_id, shift_id, folio, type, origin, status,
        amount_cents, commission_cents,
        sender_name, receiver_name, customer_account_ref, bank_folio,
        source_resource_id, destination_resource_id,
        commission_snapshot, operator_member_id, auth_user_id, notes, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_folio, 'withdrawal', 'NORMAL', 'pending_cash_delivery',
        p_amount_cents, 0,
        'Retiro pendiente', 'Por entregar', v_clean_folio, v_clean_folio,
        p_source_bank_resource_id, p_destination_cash_resource_id,
        jsonb_build_object(
            'commission_mode', 'pending',
            'pending_reason', v_clean_reason,
            'pending_reason_details', NULLIF(trim(COALESCE(p_pending_reason_details, '')), '')
        ),
        v_operator_id, v_owner_user_id, NULLIF(trim(COALESCE(p_notes, '')), ''), clock_timestamp()
    ) RETURNING id INTO v_operation_id;

    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'customer_operation',
        'operations', v_operation_id, 'Retiro pendiente (apartado): ' || v_clean_folio,
        v_operator_id, v_owner_user_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_journal_id;

    -- 1. Banco recibe el importe transferido por el cliente
    SELECT * INTO v_bank_move FROM public.fn_post_financial_movement(
        p_business_id, v_journal_id, p_source_bank_resource_id, p_amount_cents, 'INFLOW'
    );

    -- 2. Pasivo transitorio en CLEARING_PENDING_WITHDRAWALS (el efectivo físico sigue en caja como apartado)
    PERFORM public.fn_post_economic_movement(
        p_business_id, v_journal_id, v_clearing_account_id, p_amount_cents, 'CREDIT'
    );

    v_response := jsonb_build_object(
        'success', true,
        'operation_id', v_operation_id,
        'folio', v_folio,
        'status', 'pending_cash_delivery',
        'journal_entry_id', v_journal_id,
        'entry_number', v_entry_num,
        'amount_cents', p_amount_cents,
        'bank_balance_after_cents', v_bank_move.balance_after_cents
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
REVOKE ALL ON FUNCTION public.rpc_register_pending_withdrawal FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_register_pending_withdrawal TO authenticated, service_role, cash_control_app;

-- 6. RPC: Entregar Retiro Pendiente (Etapa 2)
CREATE OR REPLACE FUNCTION public.rpc_deliver_pending_withdrawal(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_operation_id UUID,
    p_receiver_name TEXT,
    p_commission_mode TEXT DEFAULT 'deposited',
    p_commission_override_cents BIGINT DEFAULT NULL,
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
    v_operator_name TEXT;
    v_shift_id UUID;
    v_member_role public.business_member_role;
    v_member_status TEXT;
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_op RECORD;
    v_rule RECORD;
    v_clean_receiver TEXT := trim(COALESCE(p_receiver_name, ''));
    v_comm_mode TEXT := COALESCE(NULLIF(trim(p_commission_mode), ''), 'deposited');
    v_commission_cents BIGINT := 0;
    v_cash_out_cents BIGINT;
    v_clearing_account_id UUID;
    v_rev_account_id UUID;
    v_delivery_id UUID;
    v_entry_num BIGINT;
    v_journal_id UUID;
    v_cash_move RECORD;
    v_new_snapshot JSONB;
    v_delivered_at TIMESTAMPTZ := clock_timestamp();
    v_response JSONB;
BEGIN
    IF v_comm_mode NOT IN ('deposited', 'cash', 'deducted') THEN
        RAISE EXCEPTION 'INVALID_COMMISSION_MODE: Modo de comisión inválido (%).', v_comm_mode;
    END IF;

    IF v_clean_receiver = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Captura el nombre de quien recibe el efectivo.';
    END IF;

    SELECT owner_user_id INTO v_owner_user_id
    FROM public.businesses WHERE id = p_business_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'BUSINESS_NOT_FOUND: Empresa % no encontrada.', p_business_id;
    END IF;

    IF v_auth_uid IS NOT NULL AND v_auth_uid != v_owner_user_id THEN
        RAISE EXCEPTION 'FORBIDDEN_BUSINESS_ACCESS: Usuario autenticado no tiene acceso a esta empresa.'
            USING ERRCODE = 'insufficient_privilege';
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
            RAISE EXCEPTION 'NO_OPEN_SHIFT: Inicia un turno abierto para entregar retiros pendientes.';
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
                    RAISE EXCEPTION 'OPERATOR_NOT_ACTIVE: Activa tu participación en el turno para entregar este retiro.'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id AND bm.role = 'owner' AND bm.status = 'active'
            ORDER BY bm.created_at ASC LIMIT 1;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere sesión activa, token de terminal o credenciales de operador.';
    END IF;

    SELECT full_name INTO v_operator_name
    FROM public.business_members WHERE id = v_operator_id AND business_id = p_business_id;

    -- Idempotencia
    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_req_payload := jsonb_build_object(
        'operation_id', p_operation_id,
        'receiver_name', v_clean_receiver,
        'commission_mode', v_comm_mode,
        'commission_override_cents', p_commission_override_cents
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_deliver_pending_withdrawal', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_deliver_pending_withdrawal' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para otra operación.'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros distintos.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando esta entrega.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    -- Bloquear operación pendiente
    SELECT * INTO v_op
    FROM public.operations
    WHERE id = p_operation_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ORIGINAL_OPERATION_NOT_FOUND: El retiro pendiente no existe.';
    END IF;

    IF v_op.type != 'withdrawal' OR v_op.status != 'pending_cash_delivery' THEN
        RAISE EXCEPTION 'OPERATION_NOT_PENDING: Este retiro ya fue entregado o no se encuentra pendiente (estado: %).', v_op.status;
    END IF;

    -- Calcular comisión
    IF p_commission_override_cents IS NOT NULL AND p_commission_override_cents >= 0 THEN
        v_commission_cents := p_commission_override_cents;
        v_new_snapshot := COALESCE(v_op.commission_snapshot, '{}'::jsonb) || jsonb_build_object(
            'commission_mode', v_comm_mode,
            'calculated_cents', v_commission_cents,
            'delivered_at', v_delivered_at,
            'delivered_by_member_id', v_operator_id,
            'delivered_by_name', COALESCE(v_operator_name, 'Operador'),
            'delivered_shift_id', v_shift_id
        );
    ELSE
        SELECT id, fixed_fee_cents, percentage_fee_bps
        INTO v_rule
        FROM public.commission_rules
        WHERE business_id = p_business_id
          AND operation_type = 'withdrawal'
          AND is_active = true
          AND v_op.amount_cents >= min_amount_cents
          AND v_op.amount_cents <= max_amount_cents
          AND effective_from <= v_delivered_at
          AND (effective_to IS NULL OR effective_to > v_delivered_at)
        ORDER BY effective_from DESC, min_amount_cents DESC, created_at DESC, id ASC
        LIMIT 1;

        IF FOUND THEN
            v_commission_cents := v_rule.fixed_fee_cents + (v_op.amount_cents * v_rule.percentage_fee_bps) / 10000;
            v_new_snapshot := COALESCE(v_op.commission_snapshot, '{}'::jsonb) || jsonb_build_object(
                'rule_id', v_rule.id,
                'fixed_fee_cents', v_rule.fixed_fee_cents,
                'percentage_fee_bps', v_rule.percentage_fee_bps,
                'calculated_cents', v_commission_cents,
                'commission_mode', v_comm_mode,
                'delivered_at', v_delivered_at,
                'delivered_by_member_id', v_operator_id,
                'delivered_by_name', COALESCE(v_operator_name, 'Operador'),
                'delivered_shift_id', v_shift_id
            );
        ELSE
            RAISE EXCEPTION 'NO_COMMISSION_RULE_FOR_AMOUNT: No existe regla de comisión configurada para el monto % en retiro.', v_op.amount_cents;
        END IF;
    END IF;

    IF v_comm_mode IN ('cash', 'deducted') THEN
        IF v_op.amount_cents < v_commission_cents THEN
            RAISE EXCEPTION 'INVALID_AMOUNT: El monto del retiro no puede ser menor que la comisión.';
        END IF;
        v_cash_out_cents := v_op.amount_cents - v_commission_cents;
    ELSE
        v_cash_out_cents := v_op.amount_cents;
    END IF;

    SELECT id INTO v_clearing_account_id
    FROM public.chart_of_accounts
    WHERE business_id = p_business_id AND code = 'CLEARING_PENDING_WITHDRAWALS'
    LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Cuenta CLEARING_PENDING_WITHDRAWALS no configurada.';
    END IF;

    -- Actualizar cabecera de operación a completed (entregado)
    UPDATE public.operations
    SET status = 'completed',
        receiver_name = v_clean_receiver,
        commission_cents = v_commission_cents,
        commission_snapshot = v_new_snapshot
    WHERE id = v_op.id;

    -- Registrar entidad de entrega
    INSERT INTO public.pending_withdrawal_deliveries (
        business_id, operation_id, shift_id, receiver_name,
        commission_mode, commission_cents, operator_member_id, auth_user_id, created_at
    ) VALUES (
        p_business_id, v_op.id, v_shift_id, v_clean_receiver,
        v_comm_mode, v_commission_cents, v_operator_id, v_owner_user_id, v_delivered_at
    ) RETURNING id INTO v_delivery_id;

    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'customer_operation',
        'pending_withdrawal_deliveries', v_delivery_id,
        'Entrega de retiro pendiente: ' || COALESCE(v_op.bank_folio, v_op.folio) || ' -> ' || v_clean_receiver,
        v_operator_id, v_owner_user_id, v_delivered_at, v_delivered_at
    ) RETURNING id INTO v_journal_id;

    -- 1. Liberar pasivo transitorio CLEARING_PENDING_WITHDRAWALS (+amount)
    PERFORM public.fn_post_economic_movement(
        p_business_id, v_journal_id, v_clearing_account_id, v_op.amount_cents, 'DEBIT'
    );

    -- 2. Salida de efectivo físico en caja (-v_cash_out_cents)
    SELECT * INTO v_cash_move FROM public.fn_post_financial_movement(
        p_business_id, v_journal_id, v_op.destination_resource_id, v_cash_out_cents, 'OUTFLOW'
    );

    -- 3. Si comisión depositada en banco y > 0, registrar entrada de comisión al banco (+comm)
    IF v_commission_cents > 0 AND v_comm_mode = 'deposited' THEN
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_journal_id, v_op.source_resource_id, v_commission_cents, 'INFLOW'
        );
    END IF;

    -- 4. Reconocer ganancia de comisión en REV_COMMISSIONS (-comm)
    IF v_commission_cents > 0 THEN
        SELECT id INTO v_rev_account_id
        FROM public.chart_of_accounts
        WHERE business_id = p_business_id AND (code = 'REV_COMMISSIONS' OR type = 'revenue')
        ORDER BY CASE WHEN code = 'REV_COMMISSIONS' THEN 1 ELSE 2 END
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Cuenta REV_COMMISSIONS no configurada.';
        END IF;

        PERFORM public.fn_post_economic_movement(
            p_business_id, v_journal_id, v_rev_account_id, v_commission_cents, 'CREDIT'
        );
    END IF;

    v_response := jsonb_build_object(
        'success', true,
        'operation_id', v_op.id,
        'delivery_id', v_delivery_id,
        'folio', v_op.folio,
        'status', 'completed',
        'journal_entry_id', v_journal_id,
        'entry_number', v_entry_num,
        'amount_cents', v_op.amount_cents,
        'commission_cents', v_commission_cents,
        'commission_mode', v_comm_mode,
        'cash_balance_after_cents', v_cash_move.balance_after_cents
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
REVOKE ALL ON FUNCTION public.rpc_deliver_pending_withdrawal FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_deliver_pending_withdrawal TO authenticated, service_role, cash_control_app;

-- 7. RPC: Registrar Aclaración Inmutable sobre una Operación
CREATE OR REPLACE FUNCTION public.rpc_add_operation_clarification(
    p_business_id UUID,
    p_operation_id UUID,
    p_reason TEXT,
    p_note TEXT,
    p_reference TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_shift_id UUID DEFAULT NULL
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
    v_operator_name TEXT;
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_clean_note TEXT := trim(COALESCE(p_note, ''));
    v_clean_ref TEXT := NULLIF(trim(COALESCE(p_reference, '')), '');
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

    IF v_clean_reason = '' OR v_clean_note = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: El motivo y el detalle de la aclaración son obligatorios.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.operations WHERE id = p_operation_id AND business_id = p_business_id
    ) THEN
        RAISE EXCEPTION 'ORIGINAL_OPERATION_NOT_FOUND: La operación indicada no existe.';
    END IF;

    IF p_operator_member_id IS NOT NULL THEN
        SELECT id, full_name INTO v_operator_id, v_operator_name
        FROM public.business_members
        WHERE id = p_operator_member_id AND business_id = p_business_id AND status = 'active';
    END IF;
    IF v_operator_id IS NULL THEN
        SELECT id, full_name INTO v_operator_id, v_operator_name
        FROM public.business_members
        WHERE business_id = p_business_id AND role = 'owner' AND status = 'active'
        ORDER BY created_at ASC LIMIT 1;
    END IF;

    INSERT INTO public.operation_clarifications (
        business_id, operation_id, shift_id, reason, note, reference, operator_member_id
    ) VALUES (
        p_business_id, p_operation_id, p_shift_id, v_clean_reason, v_clean_note, v_clean_ref, v_operator_id
    ) RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'id', v_row.id,
        'operationId', v_row.operation_id,
        'shiftId', v_row.shift_id,
        'reason', v_row.reason,
        'note', v_row.note,
        'reference', v_row.reference,
        'createdAt', v_row.created_at,
        'createdBy', COALESCE(v_operator_name, 'Usuario')
    );
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_add_operation_clarification FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_add_operation_clarification TO authenticated, service_role, cash_control_app;

-- 8. Actualizar rpc_correct_operation: soporte sesión web Dueño/Co-Dueño + reversión completa (incluyendo Etapa 2 entrega) + respeto a commission_mode
CREATE OR REPLACE FUNCTION public.rpc_correct_operation(
    p_business_id UUID,
    p_workstation_id UUID,
    p_idempotency_key TEXT,
    p_original_operation_id UUID,
    p_reason TEXT,
    p_replacement_amount_cents BIGINT,
    p_replacement_source_resource_id UUID,
    p_replacement_destination_resource_id UUID,
    p_replacement_sender_name TEXT,
    p_replacement_receiver_name TEXT,
    p_session_token TEXT DEFAULT NULL,
    p_operator_member_id UUID DEFAULT NULL,
    p_operator_pin TEXT DEFAULT NULL,
    p_replacement_customer_account_ref TEXT DEFAULT NULL,
    p_replacement_bank_folio TEXT DEFAULT NULL,
    p_replacement_commission_override_cents BIGINT DEFAULT NULL,
    p_supervisor_pin TEXT DEFAULT NULL,
    p_supervisor_member_id UUID DEFAULT NULL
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
    v_orig_op RECORD;
    v_orig_jrn RECORD;
    v_reversal_op_id UUID;
    v_reversal_jrn_id UUID;
    v_replacement_op_id UUID;
    v_replacement_jrn_id UUID;
    v_correction_id UUID;
    v_rev_folio TEXT;
    v_rep_folio TEXT;
    v_entry_num BIGINT;
    v_req_payload JSONB;
    v_req_hash TEXT;
    v_idem_id UUID;
    v_idem_status TEXT;
    v_idem_rpc TEXT;
    v_idem_hash TEXT;
    v_idem_payload JSONB;
    v_is_insert BOOLEAN;
    v_line RECORD;
    v_comm_mode TEXT;
    v_rep_comm_cents BIGINT;
    v_rep_src_cents BIGINT;
    v_rep_dst_cents BIGINT;
    v_rep_snapshot JSONB;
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

    -- Resolver identidad de operador y turno abierto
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
            RAISE EXCEPTION 'NO_OPEN_SHIFT: No existe un turno abierto para registrar la corrección.';
        END IF;

        IF p_operator_member_id IS NOT NULL THEN
            SELECT bm.id, bm.role, bm.status INTO v_operator_id, v_member_role, v_member_status
            FROM public.business_members bm
            WHERE bm.id = p_operator_member_id AND bm.business_id = p_business_id;
            IF NOT FOUND OR v_member_status != 'active' THEN
                RAISE EXCEPTION 'INVALID_OPERATOR_CREDENTIALS: El operador no existe o está inactivo.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        ELSE
            SELECT bm.id, bm.role INTO v_operator_id, v_member_role
            FROM public.business_members bm
            WHERE bm.business_id = p_business_id AND bm.role = 'owner' AND bm.status = 'active'
            ORDER BY bm.created_at ASC LIMIT 1;
        END IF;
    ELSE
        RAISE EXCEPTION 'AUTH_REQUIRED: Se requiere token de sesión o credenciales de operador.';
    END IF;

    -- Validar operación original y bloquearla
    SELECT * INTO v_orig_op
    FROM public.operations
    WHERE id = p_original_operation_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ORIGINAL_OPERATION_NOT_FOUND: Operación original % no existe.', p_original_operation_id;
    END IF;

    -- Corrección permitida a dueño/co-dueño o al mismo cajero activo en el turno actual (o con PIN de supervisor)
    IF v_member_role NOT IN ('manager', 'owner') THEN
        IF v_orig_op.shift_id != v_shift_id OR v_orig_op.operator_member_id != v_operator_id THEN
            IF p_supervisor_member_id IS NULL OR p_supervisor_pin IS NULL THEN
                RAISE EXCEPTION 'SUPERVISOR_REQUIRED_FOR_CORRECTION: Las correcciones de operaciones de otro usuario exigen autorización de supervisor/dueño.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF NOT public.fn_verify_member_pin(p_business_id, p_supervisor_member_id, p_supervisor_pin) THEN
                RAISE EXCEPTION 'INVALID_SUPERVISOR_PIN: PIN de supervisor inválido.'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        END IF;
    END IF;

    -- Idempotencia
    IF p_idempotency_key IS NULL OR trim(p_idempotency_key) = '' THEN
        RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED: Se requiere clave de idempotencia.'
            USING ERRCODE = 'check_violation';
    END IF;

    v_req_payload := jsonb_build_object(
        'original_operation_id', p_original_operation_id,
        'replacement_amount_cents', p_replacement_amount_cents,
        'replacement_source_resource_id', p_replacement_source_resource_id,
        'replacement_destination_resource_id', p_replacement_destination_resource_id
    );
    v_req_hash := pg_catalog.encode(pg_catalog.sha256(v_req_payload::text::bytea), 'hex');

    INSERT INTO public.idempotency_records (
        business_id, idempotency_key, rpc_name, request_hash, status, locked_by_pid
    ) VALUES (
        p_business_id, p_idempotency_key, 'rpc_correct_operation', v_req_hash, 'PROCESSING', pg_backend_pid()
    )
    ON CONFLICT (business_id, idempotency_key) DO UPDATE
        SET locked_by_pid = pg_backend_pid()
    RETURNING id, status, rpc_name, request_hash, response_payload, (xmax = 0)
    INTO v_idem_id, v_idem_status, v_idem_rpc, v_idem_hash, v_idem_payload, v_is_insert;

    IF NOT v_is_insert THEN
        IF v_idem_status = 'COMPLETED' THEN
            IF v_idem_rpc != 'rpc_correct_operation' THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_RPC: Clave reutilizada para RPC distinto.'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF v_idem_hash != v_req_hash THEN
                RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: Clave reutilizada con parámetros diferentes.'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN v_idem_payload;
        ELSE
            RAISE EXCEPTION 'CONCURRENT_REQUEST_PROCESSING: Otra transacción está procesando esta clave.'
                USING ERRCODE = 'active_sql_transaction';
        END IF;
    END IF;

    IF v_orig_op.status != 'completed' THEN
        RAISE EXCEPTION 'ORIGINAL_NOT_COMPLETED: Solo se pueden corregir operaciones en estado completado (estado actual: %).', v_orig_op.status;
    END IF;

    IF EXISTS (SELECT 1 FROM public.operation_corrections WHERE original_operation_id = p_original_operation_id) THEN
        RAISE EXCEPTION 'ALREADY_CORRECTED: La operación % ya ha sido corregida previamente.', p_original_operation_id;
    END IF;

    SELECT id INTO v_orig_jrn
    FROM public.journal_entries
    WHERE source_entity = 'operations' AND source_id = p_original_operation_id AND business_id = p_business_id
    ORDER BY created_at ASC LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ORIGINAL_JOURNAL_NOT_FOUND: No se encontró el asiento contable original de la operación.';
    END IF;

    v_comm_mode := COALESCE(NULLIF(v_orig_op.commission_snapshot->>'commission_mode', ''), 'deposited');
    IF v_comm_mode NOT IN ('deposited', 'cash', 'deducted') THEN
        v_comm_mode := 'deposited';
    END IF;

    v_rep_comm_cents := COALESCE(p_replacement_commission_override_cents, v_orig_op.commission_cents);
    v_rep_snapshot := COALESCE(v_orig_op.commission_snapshot, '{}'::jsonb) || jsonb_build_object(
        'commission_mode', v_comm_mode,
        'calculated_cents', v_rep_comm_cents
    );

    -- 1. Crear operación de reversión
    v_rev_folio := 'REV-' || substr(v_orig_op.folio, 4) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
    INSERT INTO public.operations (
        business_id, shift_id, folio, type, origin, status,
        amount_cents, commission_cents, sender_name, receiver_name,
        source_resource_id, destination_resource_id, commission_snapshot,
        operator_member_id, auth_user_id, notes, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_rev_folio, v_orig_op.type, v_orig_op.origin, 'completed',
        v_orig_op.amount_cents, v_orig_op.commission_cents, v_orig_op.sender_name, v_orig_op.receiver_name,
        v_orig_op.source_resource_id, v_orig_op.destination_resource_id, v_orig_op.commission_snapshot,
        v_operator_id, v_owner_user_id, 'Reversión por corrección: ' || p_reason, clock_timestamp()
    ) RETURNING id INTO v_reversal_op_id;

    -- 2. Crear operación de reemplazo
    v_rep_folio := 'REP-' || substr(v_orig_op.folio, 4) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
    INSERT INTO public.operations (
        business_id, shift_id, folio, type, origin, status,
        amount_cents, commission_cents, sender_name, receiver_name,
        customer_account_ref, bank_folio,
        source_resource_id, destination_resource_id, commission_snapshot,
        operator_member_id, auth_user_id, notes, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_rep_folio, v_orig_op.type, 'NORMAL', 'completed',
        p_replacement_amount_cents, v_rep_comm_cents,
        p_replacement_sender_name, p_replacement_receiver_name,
        p_replacement_customer_account_ref, p_replacement_bank_folio,
        p_replacement_source_resource_id, p_replacement_destination_resource_id, v_rep_snapshot,
        v_operator_id, v_owner_user_id, v_orig_op.notes, clock_timestamp()
    ) RETURNING id INTO v_replacement_op_id;

    -- 3. Registrar vínculo de corrección inmutable
    INSERT INTO public.operation_corrections (
        business_id, original_operation_id, reversal_operation_id, replacement_operation_id,
        reason, authorized_by_member_id, auth_user_id, created_at
    ) VALUES (
        p_business_id, p_original_operation_id, v_reversal_op_id, v_replacement_op_id,
        p_reason, COALESCE(p_supervisor_member_id, v_operator_id), v_owner_user_id, clock_timestamp()
    ) RETURNING id INTO v_correction_id;

    -- 4. Asiento de Reversión Espejo (invierte TODAS las líneas de Etapa 1 y, si aplica, Etapa 2 de entrega)
    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'operation_correction',
        'operation_corrections', v_correction_id, 'Reversión contable operación: ' || v_orig_op.folio,
        v_operator_id, v_owner_user_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_reversal_jrn_id;

    FOR v_line IN (
        SELECT fl.resource_id, fl.amount_cents, fl.direction
        FROM public.financial_ledger_entries fl
        JOIN public.journal_entries je ON je.id = fl.journal_entry_id
        WHERE je.business_id = p_business_id
          AND (
              (je.source_entity = 'operations' AND je.source_id = p_original_operation_id)
              OR (
                  je.source_entity = 'pending_withdrawal_deliveries'
                  AND je.source_id IN (
                      SELECT pwd.id FROM public.pending_withdrawal_deliveries pwd
                      WHERE pwd.business_id = p_business_id AND pwd.operation_id = p_original_operation_id
                  )
              )
          )
    ) LOOP
        PERFORM public.fn_post_financial_movement(
            p_business_id, v_reversal_jrn_id, v_line.resource_id, v_line.amount_cents,
            CASE WHEN v_line.direction = 'INFLOW' THEN 'OUTFLOW'::public.financial_direction ELSE 'INFLOW'::public.financial_direction END
        );
    END LOOP;

    FOR v_line IN (
        SELECT el.account_id, el.amount_cents, el.direction
        FROM public.economic_ledger_entries el
        JOIN public.journal_entries je ON je.id = el.journal_entry_id
        WHERE je.business_id = p_business_id
          AND (
              (je.source_entity = 'operations' AND je.source_id = p_original_operation_id)
              OR (
                  je.source_entity = 'pending_withdrawal_deliveries'
                  AND je.source_id IN (
                      SELECT pwd.id FROM public.pending_withdrawal_deliveries pwd
                      WHERE pwd.business_id = p_business_id AND pwd.operation_id = p_original_operation_id
                  )
              )
          )
    ) LOOP
        PERFORM public.fn_post_economic_movement(
            p_business_id, v_reversal_jrn_id, v_line.account_id, v_line.amount_cents,
            CASE WHEN v_line.direction = 'CREDIT' THEN 'DEBIT'::public.economic_direction ELSE 'CREDIT'::public.economic_direction END
        );
    END LOOP;

    -- 5. Asiento de Reemplazo respetando commission_mode
    v_entry_num := public.fn_acquire_journal_entry_number(p_business_id);
    INSERT INTO public.journal_entries (
        business_id, shift_id, entry_number, entry_type,
        source_entity, source_id, concept,
        operator_member_id, auth_user_id, occurred_at, created_at
    ) VALUES (
        p_business_id, v_shift_id, v_entry_num, 'customer_operation',
        'operations', v_replacement_op_id, 'Reemplazo operación: ' || v_rep_folio,
        v_operator_id, v_owner_user_id, clock_timestamp(), clock_timestamp()
    ) RETURNING id INTO v_replacement_jrn_id;

    IF v_orig_op.type = 'withdrawal' AND v_comm_mode IN ('cash', 'deducted') THEN
        v_rep_src_cents := p_replacement_amount_cents;
        v_rep_dst_cents := p_replacement_amount_cents - v_rep_comm_cents;
    ELSE
        v_rep_src_cents := p_replacement_amount_cents + v_rep_comm_cents;
        v_rep_dst_cents := p_replacement_amount_cents;
    END IF;

    PERFORM public.fn_post_financial_movement(
        p_business_id, v_replacement_jrn_id, p_replacement_source_resource_id,
        v_rep_src_cents, 'INFLOW'
    );
    PERFORM public.fn_post_financial_movement(
        p_business_id, v_replacement_jrn_id, p_replacement_destination_resource_id,
        v_rep_dst_cents, 'OUTFLOW'
    );

    IF v_rep_comm_cents > 0 THEN
        DECLARE
            v_rev_id UUID;
        BEGIN
            SELECT id INTO v_rev_id FROM public.chart_of_accounts
            WHERE business_id = p_business_id AND (code = 'REV_COMMISSIONS' OR type = 'revenue')
            ORDER BY CASE WHEN code = 'REV_COMMISSIONS' THEN 1 ELSE 2 END
            LIMIT 1;
            PERFORM public.fn_post_economic_movement(
                p_business_id, v_replacement_jrn_id, v_rev_id,
                v_rep_comm_cents, 'CREDIT'
            );
        END;
    END IF;

    -- Marcar operación original como corrected
    UPDATE public.operations
    SET status = 'corrected'
    WHERE id = p_original_operation_id;

    v_response := jsonb_build_object(
        'success', true,
        'correction_id', v_correction_id,
        'original_operation_id', p_original_operation_id,
        'reversal_operation_id', v_reversal_op_id,
        'reversal_journal_id', v_reversal_jrn_id,
        'replacement_operation_id', v_replacement_op_id,
        'replacement_journal_id', v_replacement_jrn_id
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
REVOKE ALL ON FUNCTION public.rpc_correct_operation FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_correct_operation TO authenticated, service_role, cash_control_app;
