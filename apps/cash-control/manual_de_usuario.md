# Manual de Usuario - Cash Control

Bienvenido al sistema **Cash Control**, una plataforma diseñada para gestionar de forma estricta, auditable y segura el control del flujo de efectivo, saldos bancarios y operaciones diarias de tu negocio. A continuación se detallan los módulos principales y su uso correcto.

---

## 1. Acceso al Sistema y Estación de Trabajo (Workstation)
El sistema opera bajo un entorno de alta seguridad para proteger el efectivo y las cuentas del negocio.

### 1.1 Inicio de Sesión del Negocio (Dueño)
1. Para habilitar la terminal de cobro en una sucursal, el dueño debe ingresar primero su correo y contraseña.
2. Al iniciar sesión, la terminal carga exclusivamente los usuarios registrados de esa empresa.

### 1.2 Entrada a la Estación e Identificación con PIN
- **Estación sin usuarios activos:** Si nadie ha iniciado turno o participación, la estación mostrará **`0 usuarios activos`** y únicamente el botón **`Activar usuario`**. Esto evita saturar la pantalla con decenas de empleados registrados.
- **Acceso con PIN:** Al presionar *Activar usuario*, se despliega la lista de empleados del negocio. El operador selecciona su cuenta e introduce su PIN de 4 dígitos.
- **Ingreso en estado "Sin participación" (sin apertura automática):** Al validar el PIN en la Estación de Trabajo, el empleado entra al sistema identificado, pero **SIN PARTICIPACIÓN ACTIVA** y **sin abrir ningún turno automáticamente**. Puede navegar y consultar información general, pero tiene **estrictamente bloqueado** registrar depósitos, retiros, retiros pendientes o ejecutar cortes de caja.

### 1.3 Incorporación Operativa en el Turno
- **Si NO hay un turno abierto:** No es posible activar participación todavía; el menú de usuario y las pantallas de operación te indicarán que no hay turno abierto con un botón directo para ir a **Abrir turno** (`/shifts`).
- **Si YA existe un turno abierto:** Para comenzar a registrar movimientos o colaborar en el turno en curso, el operador debe pulsar **`Activar participación`** (en el menú superior o en la pantalla bloqueante de operaciones).
- Al incorporarse a un turno abierto, el usuario entra como **Participante de apoyo**.
- Su tarjeta aparecerá visible en la pantalla principal de la Estación de Trabajo como participante activo.
- Al terminar su guardia como apoyo, el operador pulsa **`Finalizar participación`** para salir del turno y volver al modo consulta.

### 1.4 Duración de Sesión, Expiración Automática y Bloqueo por Inactividad
Para proteger la caja y los saldos en todas las pantallas del sistema:
- **Bloqueo automático por inactividad (30 minutos):** Si nadie usa el teclado o el mouse durante **30 minutos**, la pantalla se bloquea automáticamente pidiendo el **PIN de 4 dígitos** del usuario actual (o permite cambiar de usuario en la Estación de Trabajo). Este bloqueo **no cierra el turno abierto ni borra formularios o cortes en progreso**.
- **Sesión operativa de cajero (16 horas):** El token de operación en terminal vence tras 16 horas o al cerrar la pestaña/turno. Si caduca mientras trabajas, el sistema te pedirá tu PIN en pantalla para renovarlo sin perder tu trabajo.
- **Sesión web del negocio (24 horas):** La sesión de Dueño/Co-Dueño vence a las 24 horas. Al caducar, el sistema te redirige automáticamente desde **cualquier módulo** a la Estación de Trabajo con un aviso claro de sesión expirada (manteniendo intacto cualquier turno abierto).

---

## 2. Gestión de Turnos (Apertura, Relevo y Cierre)
Las finanzas del día se controlan dividiendo el tiempo en "Turnos". Solo puede haber un turno abierto por estación.

### 2.1 Apertura Manual de Turno y Requisitos
- **El usuario se convierte en Responsable al abrir el turno:** Ningún usuario nace como responsable simplemente por entrar al sistema en la Estación de Trabajo. La responsabilidad se adquiere formalmente en el momento exacto en que se abre manualmente el turno.
- **Requisitos para abrir un turno:**
  1. La estación debe estar vinculada a la empresa (sesión del dueño) y activa.
  2. No debe existir otro turno abierto en la estación (las incidencias pendientes de turnos anteriores no bloquean abrir uno nuevo).
  3. El operador debe estar identificado y activo en la empresa (no necesita ser responsable ni participante previo).
- **Pasos para abrir turno (cuando no hay turno abierto):**
  1. El operador identificado va al módulo **Turnos**.
  2. Presiona **Iniciar nuevo turno**.
  3. Revisa los saldos iniciales verificados (continuidad física con la que cerró el turno anterior) e ingresa su **PIN de 4 dígitos** para confirmar.
  4. Al confirmar la apertura, **el sistema abre el turno y lo nombra automáticamente Responsable del turno**, confiriéndole la custodia titular de la caja y permisos para operar y ejecutar el corte.

### 2.2 Corte de Caja (Flujo Guiado en 3 Pasos y Cierre de Turno)
Al terminar la jornada de trabajo, o si el Responsable debe retirarse por un imprevisto y no hay otro usuario activo a quien transferirle el turno, **debe realizar el Corte de caja**. Solo el **Responsable actual del turno** (o el Dueño) puede confirmar y cerrar el corte; si entra un participante de **Apoyo**, verá la pantalla en modo solo lectura con un aviso indicando quién es el responsable titular.

El corte está organizado en **3 pasos secuenciales**: para avanzar al siguiente paso es obligatorio capturar los campos solicitados del paso actual (puedes continuar con el botón **`Continuar →`** o presionando **`Enter`**), mientras que **retroceder a un paso anterior es siempre libre** sin perder lo que ya capturaste:
1. **Paso 1 — Efectivo en caja:**
   - Siempre verás ambos rubros visibles: **Efectivo disponible en charola** y **Dinero apartado en sobres**, para asegurar la revisión completa de caja.
   - Si no hay retiros pendientes (`apartado = $0.00`), el campo de dinero apartado aparece **prellenado automáticamente en `0.00`** (puedes editarlo si encuentras un sobre físico y no bloquea el cierre). Si sí existen retiros pendientes, el campo arranca vacío para que cuentes físicamente los sobres e ingreses el monto real.
2. **Paso 2 — Conciliación y Auditoría Bancaria:**
   - Visualiza todas tus cuentas bancarias en una tabla compacta (si tienes 4 o más bancos aparecen filtros rápidos de *Pendientes* y *Con diferencia*) e ingresa el saldo real que muestra la app de cada banco (puedes presionar **`Enter`** para saltar al siguiente banco pendiente).
   - En cada banco dispones del botón **`Auditar banco`** para revisar movimiento por movimiento, marcar verificaciones y corregir operaciones si detectas un error. La vista de auditoría se **despliega directamente debajo de la fila de ese banco** (modo acordeón: solo un banco desplegado a la vez), manteniendo siempre visibles tus demás bancos, el saldo real de la fila superior, la cabecera y la barra de los 3 pasos. Al terminar de revisarlo, haz clic en **`Terminar auditoría`** (o **`Ocultar auditoría`**) para retraer la información y continuar con el siguiente banco.
   - **Autocompletado inteligente:** Cuando auditas todos los movimientos de un banco (con 1 o más movimientos) sin diferencias y aún no habías capturado su saldo, el sistema rellena automáticamente el *Saldo real en app bancaria* en la fila de ese banco con el saldo en sistema (siempre editable para verificarlo contra tu celular) y te indica que la auditoría está completa para que puedas retraer el panel con **`Terminar auditoría`**. Los movimientos revisados quedan guardados formalmente al confirmarse el corte.
3. **Paso 3 — Resumen y Cierre:**
   - Revisa la tabla consolidada final (Efectivo + Bancos) con el total bajo custodia y las diferencias detectadas (los saldos esperados en sistema coinciden directamente con la tesorería real; incluso si un banco presenta saldo esperado negativo por desfase, el sistema permite realizar el corte y ajustarlo al saldo real).
   - Si faltó algún dato, el sistema te indicará exactamente cuál falta con un botón directo para completarlo. Si hubo diferencias, ingresa una observación explicando el motivo.
   - Haz clic en **`Confirmar corte y cerrar turno`** y acepta la confirmación final. El modal mostrará *"Cerrando turno..."* mientras se procesa; si ocurriera algún error, permanecerá abierto indicando exactamente la causa para que puedas corregirla.
4. **Efecto automático e inmediato:** El turno queda cerrado formalmente (`Turno cerrado`), los saldos quedan fijados al dinero real contado, todos los participantes se desvinculan y **la interfaz se actualiza al instante mostrando tu usuario como "Sin participación"** (desapareciendo el estado de *Responsable del turno* y la opción de *Realizar corte de caja*). Si deseas volver a ser responsable más adelante, deberás abrir un nuevo turno manualmente en el módulo **Turnos**.

### 2.3 Transferencia y Relevo de Turno (Entrega de Caja)
Si durante la jornada el Responsable debe entregar la caja a otro compañero presente en el turno:
- **Condición:** Solo se puede transferir si hay al menos otro participante activo en el turno. Si no hay otro usuario activo disponible, el responsable **no podrá transferir** y deberá realizar el **Corte de caja** para cerrar el turno.
- **Procedimiento:**
  1. El Responsable abre su menú de usuario (o el módulo **Turnos**) y selecciona **`Transferir turno`**.
  2. Selecciona al compañero activo que recibirá la custodia (si solo hay uno activo, se selecciona automáticamente).
  3. Opcionalmente, si el Responsable ya se retira de su jornada, puede marcar la casilla **`Finalizar también mi participación al transferir`**.
  4. El compañero receptor introduce su **PIN de 4 dígitos** únicamente para confirmar y actualizar quién es el nuevo responsable del turno (**este PIN no funciona como acceso ni inicio de sesión**).
  5. **Resultado según la opción elegida (sin cambio de cuenta):**
     - **Sin marcar la casilla:** Se actualiza únicamente quién es el responsable del turno (sin cerrar el turno), pero **tu pantalla permanece en tu propia sesión** (ahora como **Participante de apoyo**) sin importar si transfieres de dueño a cajero o de cajero a dueño, y recibirás una notificación confirmando la transferencia. Esto evita confusiones u operar por error en la cuenta del otro usuario.
     - **Marcando "Finalizar también mi participación al transferir":** La responsabilidad pasa al compañero elegido, tu participación finaliza automáticamente y tu sesión se cierra/bloquea llevándote a la pantalla de **Estación de Trabajo** para que el siguiente operador acceda con su cuenta.



---

## 3. Módulos de Operación Diaria
Mientras el turno está abierto, los operadores pueden registrar movimientos del negocio:

- **Caja y Bancos:** Pantalla de supervisión de saldos actuales en tiempo real (caja física, apartados y cuentas bancarias). En la barra superior siempre permanecerán fijos **Disponible total**, **Caja disponible** y **Apartado**, mientras que tus cuentas bancarias (incluso si registras 10 o más) se recorren con flechas o rueda del mouse. Desde este módulo el Dueño puede **agregar bancos** (indicando nombre, últimos 4 dígitos y saldo inicial, que si es mayor a `\$0` se registra como capital inicial cuadrado en el sistema), **editar nombre/dígitos** (sin alterar saldos manualmente), **desactivar o reactivar cuentas** (no se puede desactivar un banco mientras exista un turno abierto) y eliminar únicamente cuentas nuevas que nunca hayan tenido movimientos ni saldo.
- **Depósitos y Retiros:** Registra todo el dinero que entra o sale del negocio a petición de los clientes desde un formulario limpio con cálculo en vivo y un **modal de confirmación** previo antes de guardar. Cada operación recibe automáticamente un **folio interno consecutivo de 6 dígitos** (`DEP-000001`, `RET-000001`), independiente de la **referencia bancaria** del cliente (la cual se conserva por separado en retiros para conciliación y tickets). En **Retiros** (y al confirmar la entrega de un **Retiro pendiente**), al pulsar **`Confirmar y generar PDF`** el sistema guarda primero la operación y genera el **ticket en PDF** listo para imprimir (sin guardar tickets en la base de datos), respetando la plantilla configurada en **Comprobantes**.
- **Otros (`/other-movements`, debajo de Retiros):** Permite registrar **ingresos** o **egresos** directos en tus cuentas bancarias o en caja física **sin comisión** (por ejemplo, cuando un cliente paga con tarjeta una compra del negocio y el monto cae a una cuenta bancaria), asignando un folio consecutivo (`OTR-000001`). Por defecto muestra los movimientos del **Turno actual**, con selector para consultar **Todos los turnos** o turnos cerrados anteriores.
  - Un **Ingreso** solo suma al saldo de la cuenta para que cuadre el corte, sin inflar las **Ganancias por comisiones**.
  - Un **Egreso** solo resta del saldo de la cuenta, sin alterar las ganancias por comisiones.
  - Durante el turno abierto puedes **editar** o **revertir** un movimiento capturado con motivo obligatorio; el sistema aplica asientos espejo automáticos y conserva el historial `Antes → Después`.
  - Todos estos movimientos aparecen integrados en **Historial** (con filtros propios de *Otros*, *Otros · Ingresos* y *Otros · Egresos*) y en la **Auditoría de bancos** del Corte de caja.
- **Retiros Pendientes (`/pending-withdrawals`):** Cuando el cliente ya depositó/transfirió al banco pero aún no recoge el efectivo, el retiro queda registrado como **Pendiente** (el dinero entra al banco y el efectivo queda **apartado** en caja física sin salir aún del cajón). Al presentarse el cliente en mostrador, cualquier operador activo (o Dueño/Co-Dueño) presiona **Confirmar entrega**, captura quién recibe y cómo se cobra la comisión; el sistema libera el apartado, descuenta el efectivo real de caja, reconoce la comisión en **Ganancias y reportes** y genera el ticket PDF de entrega.
- **Historial (`/history`) y Auditoría (`/audit`):** Muestra de forma unificada las operaciones reales del negocio: **Depósitos** (`DEP-000001`), **Retiros** (`RET-000001`), movimientos de **Otros** (`OTR-000001`) y movimientos de **Fondos del negocio** (`ADM-000001` / `CAP-000001`: fondeos, gastos operativos, traslados internos, aportaciones y retiros del dueño). Por defecto abre filtrado en el **Turno actual** (si hay un turno abierto), con selector rápido para cambiar a **Todos los turnos** o a cualquier turno cerrado reciente, además de filtros por fecha, tipo, estado y búsqueda por folio, referencia bancaria, concepto, cuenta o cliente. Durante el turno abierto es posible **corregir** una operación completada/entregada (el sistema crea automáticamente una reversión espejo y un reemplazo contable sin borrar evidencia) o anexar **aclaraciones inmutables** (motivo, nota y referencia). Para cualquier **Retiro**, puedes usar **`Generar ticket (PDF)`** en cualquier momento — y si corriges un retiro, se genera automáticamente un nuevo ticket con la información corregida. Todas las correcciones (`Antes → Después`) y aclaraciones quedan visibles en **Auditoría**.
- **Folios consecutivos en todo el sistema:** Todos los documentos operativos utilizan numeración consecutiva atómica de 6 dígitos por negocio: **Turnos** (`TUR-000001`), **Depósitos** (`DEP-000001`), **Retiros** (`RET-000001`), **Otros** (`OTR-000001`), **Fondos del negocio** (`ADM-000001` y `CAP-000001` para saldos iniciales), **Cortes de caja** (`COR-000001`) e **Incidencias** (`INC-000001`). Los prefijos operativos y longitud pueden ajustarse en **Configuración** (`/settings`).
- **Comprobantes (`/receipts`, solo Dueño/Co-Dueño):** Permite personalizar y guardar la plantilla del ticket de **Retiros** (nombre comercial, teléfono, dirección, tamaño `58mm`/`80mm`/`digital`, número de copias, campos visibles y mensajes) y descargar un PDF de prueba. Solo se guarda la plantilla de configuración; los tickets individuales nunca se almacenan en base de datos.
- **Comisiones (`/commissions`):** Configura los rangos de cobro fijo por monto tanto para depósitos como para retiros (exclusivo de Dueño titular y Co-Dueño). El sistema impide rangos traslapados y protege por auditoría las reglas que ya fueron aplicadas en operaciones (en ese caso se desactivan o se crea una nueva versión de reemplazo en lugar de borrarlas).
- **Alertas (`/bank-alerts`) y Configuración (`/settings`):** Permite definir umbrales mínimos de caja y bancos con guardado persistente en base de datos, así como los datos generales del negocio y prefijos de folios.

---

## 4. Módulo de Administración (Dueño titular y Co-Dueños)
Los usuarios con rol **`Dueño titular`** o **`Co-Dueño / Administrador`** tienen acceso completo a la administración y reportes del negocio:

- **Usuarios (`/users`):** Permite dar de alta, editar, cambiar el PIN de 4 dígitos y suspender o reactivar personal de la sucursal:
  - **Co-Dueño / Administrador:** Ideal para socios o familiares de confianza; tiene acceso total a reportes, ganancias, bancos y administración, con su propio PIN en mostrador y **correo + contraseña opcionales** para entrar desde otro dispositivo cuando el titular no esté. No puede modificar ni suspender al Dueño titular.
  - **Cajero:** Opera en ventanilla únicamente con su nombre y **PIN de 4 dígitos** (sin usuario ni contraseña).
  - Por seguridad, no se puede suspender a un usuario mientras sea el **Responsable del turno abierto** (debe transferir el turno o cerrar corte primero).
- **Mi perfil (`/profile`):** El Dueño titular y los Co-Dueños con acceso web pueden actualizar de forma segura su **correo electrónico**, su **contraseña** (confirmando su contraseña actual) y su **PIN de 4 dígitos**.
- **Fondos del negocio (`/business-funds`):** Registra movimientos internos de dinero con control contable en tiempo real durante un turno abierto:
  - **Fondeo:** Ingreso de efectivo o dinero en banco para operar (no cuenta como ganancia del día).
  - **Gasto operativo:** Pago de luz, internet, papelería, renta o insumos (se descuenta automáticamente de tu utilidad en **Ganancias y reportes**).
  - **Traslado interno:** Mueve dinero entre Caja física y Bancos o entre dos cuentas bancarias sin alterar el total de liquidez del negocio.
  - **Aportación de capital** y **Retiro del dueño** *(exclusivos de Dueño titular y Co-Dueño)*: Para inyectar capital o retirar utilidades fuera de operación (por ejemplo, antes de anotarlas en **Ganancias guardadas**) sin alterar la ganancia del día.
  - Por auditoría contable, los movimientos registrados son inmutables; si hubo un error en un monto, se compensa registrando un contra-movimiento.
- **Asignar Responsabilidad:** Permite rotar turnos si un responsable necesita retirarse antes de que se haga el Corte de Caja.
- **Ganancias y Reportes (`/reports`):** Panel exclusivo del dueño con filtro de periodo (**Hoy**, **Esta semana**, **Este mes**, **Este año** o **Personalizado**) dividido en 4 pestañas:
  1. **Resumen y Ganancias:** Muestra en la parte superior el panorama global (**Monto total de ganancias acumuladas**, **Dinero en operación** en caja y bancos, y **Dinero resguardado** fuera de operación), además de la ganancia neta real del periodo (comisiones ganadas menos gastos operativos y pérdidas confirmadas), **gráficas interactivas** de evolución financiera y distribución de operaciones (agrupadas automáticamente por hora en *Hoy*, por día en *Semana/Mes* y por mes en *Año*), el total de operaciones del periodo (depósitos y retiros), cuántas operaciones fueron editadas/corregidas, un desglose día por día, un resumen separado de descuadres aún pendientes por aclarar y exportación a CSV.
  2. **Ganancias guardadas (Resguardo del dueño):** Espacio exclusivo fuera de la operación diaria (no lo ven cajeros ni afecta cortes) para registrar ganancias acumuladas del negocio indicando **de qué meses provienen** (si registras hoy ganancias de meses o años anteriores, **nunca** aparecerán como ganancias del día actual), consultar cuánto se lleva acumulado desde esa fecha hasta hoy, y registrar **retiros o gastos** descontando del saldo disponible y especificando obligatoriamente **para dónde o en qué se gastó el dinero** (dejando historial/reporte permanente). Si deseas pasar dinero que hoy está en operación hacia tu resguardo, primero regístralo como retiro en **Fondos del negocio** y luego anótalo en **Ganancias guardadas**.
  3. **Pendientes e Incidencias:** Permite dar seguimiento y resolver faltantes o sobrantes de hoy o de días anteriores sin alterar cortes cerrados: registrar dinero encontrado/reintegrado (que vuelve a sumar a caja o banco), aclarar con una operación olvidada, o dictaminar una pérdida o sobrante definitivo para que impacte las ganancias del periodo.
  4. **Historial de Cortes:** Consulta todos los cortes cerrados del periodo con el detalle desplegable de efectivo esperado vs. contado, conciliación por banco y los movimientos bancarios auditados.

---

## Consejos de Seguridad 🔒
- Nunca compartas tu PIN con otros operadores.
- Cierra explícitamente tu sesión de la Estación de Trabajo presionando "Bloquear Estación" si te vas a retirar del escritorio para evitar que otro empleado realice un movimiento usando tu perfil.
- Sé detallado en las anotaciones: Trata de justificar explícitamente en el campo *Observaciones* cualquier movimiento anómalo, un centavo documentado vale el doble frente a una posterior auditoría.
