# Guía de Despliegue a Producción — Cash-Control V2 (Supabase Cloud)

> **Regla de seguridad:** Crea un **proyecto nuevo en Supabase Cloud** exclusivo para **Cash-Control V2** (por ejemplo `cash-control-v2`). No ejecutes las migraciones V2 sobre el proyecto de producción actual de V1 (`cash-control`) para evitar cualquier conflicto con las tablas o datos en operación.

---

## 1. Crear el proyecto en Supabase Cloud

1. Entra a tu organización en Supabase Cloud (`xolobit`) y crea un nuevo proyecto (región más cercana a tus usuarios, ej. `us-east-1` o `us-west-1`).
2. Guarda en un lugar seguro la contraseña del usuario `postgres` de la base de datos.
3. En el menú superior pulsa **Connect** y copia la cadena de conexión PostgreSQL:
   - **Si despliegas en Vercel / Serverless:** usa **Transaction Pooler** (puerto `6543`):
     ```text
     postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres
     ```
   - **Si despliegas en VPS / Docker / servidor Node persistente:** usa **Session Pooler** o **Direct Connection** (puerto `5432`).

---

## 2. Aplicar las 22 migraciones V2 en orden exacto

Todas las migraciones vigentes viven en `supabase/migrations/`. Ejecútalas en orden estricto (ya sea con `supabase db push` vinculado al proyecto nuevo o desde el SQL Editor / `psql`):

1. `20261025160000_v2_bootstrap_roles.sql` — Bootstrap idempotente del rol interno `cash_control_app` (garantiza que todos los `GRANT` posteriores funcionen sin errores en un proyecto Supabase Cloud nuevo).
2. `20261025161000_v2_foundation.sql` — Esquema base, empresas, estaciones, recursos de tesorería, catálogo contable, asientos de doble partida y triggers diferidos.
3. `20261027150000_v2_fase_c_core.sql` — RPCs centrales de turnos, operaciones de clientes, correcciones, cortes de caja e incidencias.
4. `20261214002000_v2_owner_profit_reserve.sql` — Reserva de ganancias del dueño y movimientos de fondo de utilidad.
5. `20261214130000_v2_bank_management.sql` — Gestión de cuentas bancarias (alta, edición, desactivación y saldo inicial).
6. `20261214160000_v2_users_and_coowner.sql` — Gestión de miembros, roles (`owner`, `manager`, `operator`) y credenciales web de Co-Dueño.
7. `20261214213000_v2_admin_movements_web_auth.sql` — Movimientos administrativos (fondeo/retiro/transferencias) con autenticación web.
8. `20261214230000_v2_operations_history_pending_audit.sql` — Historial de operaciones, retiros pendientes y auditoría.
9. `20261215003000_v2_commissions_and_shifts.sql` — Tarifario de comisiones en BD y mejoras de cierre de turno.
10. `20261220234500_v2_other_movements.sql` — Módulo **Otros** (ingresos/egresos externos sin impacto en ganancias por comisiones).
11. `20261221013500_v2_receipt_settings.sql` — Plantilla persistente de comprobantes PDF (solo retiros; cero tickets guardados en BD).
12. `20261221015500_v2_customer_operation_web_auth.sql` — Soporte de sesión web autenticada en `rpc_register_customer_operation`.
13. `20261221103000_v2_business_preferences.sql` — Persistencia de umbrales de alertas (`business_alert_settings`) y configuración general (`business_general_settings`).
14. `20261221113000_v2_consecutive_folios.sql` — Contadores atómicos de folios consecutivos de 6 dígitos (`TUR-000001`, `DEP-000001`, `RET-000001`, `OTR-000001`).
15. `20261221121500_v2_unified_system_folios.sql` — Unificación de folios consecutivos de 6 dígitos para Fondos del negocio (`ADM-000001`, `CAP-000001`), Cortes de caja (`COR-000001`) e Incidencias (`INC-000001`).
16. `20261221130000_v2_superadmin_business_provisioning.sql` — RPCs atómicas de consola Superadministrador (`rpc_provision_business`, `rpc_superadmin_update_business_status` y `rpc_superadmin_reset_owner_credentials`).
17. `20261221210000_v2_owner_equity_post_cut.sql` — Permite a Dueño y Co-Dueño registrar `Retiro del dueño` y `Aportación de capital` después del corte (sin turno abierto).
18. `20261222092000_v2_deposit_whatsapp_last4.sql` — Campo opcional `whatsapp_last4` en `public.operations` y RPC `rpc_set_operation_whatsapp_last4` para guardar los últimos 4 dígitos de WhatsApp en depósitos.
19. `20261222101000_v2_other_movements_exchange.sql` — Modalidades atómicas Banco ↔ Caja en **Otros** (`bank_in_cash_out` cobro de tienda por banco y `bank_out_cash_in` pago de tienda desde banco) en un solo asiento contable neutro sin afectar comisiones.
20. `20261222123000_v2_clean_correction_folios.sql` — Asigna folios consecutivos limpios (`DEP-XXXXXX` / `RET-XXXXXX`) a los reemplazos vigentes de correcciones y normaliza las reversiones internas (`REV-DEP-XXXXXX` / `REV-RET-XXXXXX`).
21. `20261222143000_v2_cash_box_2_reserve.sql` — Estandariza `Caja 1` (`CASH-MAIN`) y crea `Caja 2` (`CASH-RESERVE`, colchón en efectivo dentro de tesorería) con blindaje contra uso directo en operaciones de clientes.
22. `20261225113000_v2_prod_hardening_and_cash2_guards.sql` — Blindaje de producción en Supabase Cloud (`id` explícito en `auth.users` para Co-Dueños, permiso `UPDATE commercial_name` en `public.businesses`, `GRANT EXECUTE` en `rpc_perform_cut_reconciliation`, selección estricta de `Caja 1` y bloqueo de `Caja 2` en *Otros*, y selección determinística de `EXP_OPERATIONAL` / `EQUITY_OWNER`).

> **Nota sobre `cash_control_app`:** la migración #1 crea automáticamente el rol `cash_control_app` (`NOLOGIN`) si no existe, por lo que no necesitas ejecutar ningún paso manual previo antes de correr `supabase db push` o aplicar los archivos en orden.

---

## 3. Variables de entorno en producción

Usa [.env.production.example](./.env.production.example) como base y configura estas variables en tu plataforma (Vercel / Railway / Docker / VPS):

| Variable | Obligatoria | Descripción |
| :--- | :---: | :--- |
| `NODE_ENV` | Sí | `production` |
| `V2_DATABASE_URL` | Sí | URI PostgreSQL del proyecto Supabase Cloud V2 (`pooler.supabase.com:6543` o `:5432`). |
| `V2_AUTH_SECRET` | Sí | Secreto HMAC-SHA256 aleatorio de al menos 64 caracteres (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`). |
| `V2_PG_SSL` | Opcional | `require` por defecto para hosts remotos (compatible con Supabase Cloud). |
| `V2_PG_POOL_MAX` | Opcional | Tamaño máximo del pool por instancia (recomendado `10` en VPS, `5` en serverless). |
| `V2_SUPERADMIN_EMAIL` | Sí | Correo maestro para acceder a la consola privada `/superadmin`. |
| `V2_SUPERADMIN_PASSWORD` | Sí | Contraseña maestra (texto plano o hash `scrypt:...`) para acceder a `/superadmin`. |

---

## 4. Dar de alta el primer negocio (ej. Adonai) y su usuario Dueño

Ya **no necesitas ejecutar SQL manual** para crear negocios ni dueños:

1. Entra directamente a **`https://tu-dominio.com/superadmin`** (en local: `http://localhost:3000/superadmin`).
2. Inicia sesión con las credenciales configuradas en `V2_SUPERADMIN_EMAIL` y `V2_SUPERADMIN_PASSWORD`.
3. Pulsa **`Nuevo negocio`**, captura el nombre comercial (ej. **Adonai**), nombre del Dueño titular, correo de acceso, contraseña inicial y PIN de 4 dígitos.
4. El sistema crea atómicamente el usuario en `auth.users` (`scrypt`), el negocio, el miembro titular (`owner`), la estación principal, **Caja 1 y Caja 2**, el catálogo contable completo de 9 cuentas y las preferencias iniciales.
5. Desde ese momento el Dueño titular ya puede iniciar sesión en `/workstation`, configurar sus bancos en **Caja y bancos**, sus comisiones en **Comisiones**, sus umbrales en **Alertas** y sus co-dueños o cajeros en **Usuarios**.

---

## 5. Checklist de verificación antes de abrir a usuarios

- [ ] Iniciar sesión en `/workstation` con cuenta de Dueño y confirmar que la cookie `cash_control_owner_session` se emite con `HttpOnly` y `Secure` sobre HTTPS.
- [ ] Abrir un turno, registrar un **Depósito**, un **Retiro** (verificar descarga del PDF) y un movimiento en **Otros** (verificar que no altera las ganancias por comisiones).
- [ ] Guardar un umbral en `/bank-alerts` y un dato del negocio en `/settings`, recargar la página (`F5`) y confirmar que ambos cambios persisten desde PostgreSQL.
- [ ] Ejecutar un **Corte de caja** completo (conteo físico + auditoría bancaria + cierre de turno) y revisar el resumen en **Ganancias y reportes**.
- [ ] Confirmar que `GET /api/v2/shift/status` y `GET /api/v2/shift/bank-movements` responden `401 Unauthorized` sin sesión activa.
