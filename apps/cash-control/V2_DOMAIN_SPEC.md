# Cash-Control v2 — Especificación Maestra del Modelo de Dominio Financiero y Operativo

> **Documento:** V2_DOMAIN_SPEC.md  
> **Estado:** Especificación Conceptual y Matemática v2 (Revisión Exhaustiva y Cierre de Reglas)  
> **Versión:** 2.3.0  
> **Rama de trabajo:** `v2/clean-core`  
> **Fecha:** Octubre 2026  
> **Propósito:** Definir con absoluto rigor contable, operativo, de auditoría y de seguridad las entidades, estados, reglas de negocio, modelos matemáticos, garantías transaccionales y matriz de impactos de Cash-Control v2 antes de codificar la base de datos o el backend.

---

## 1. Principios Fundamentales del Sistema

Cash-Control v2 se rige por los siguientes axiomas y reglas invariables de diseño:

### 1.1 Axiomas de Diseño
> **Axioma 1:** *"El saldo representa la realidad actual; el historial explica cómo llegamos a ella."*
> 
> **Axioma 2:** *"El corte fija la realidad financiera operativa del día. Las correcciones posteriores pueden explicar o corregir la historia del corte, pero no deben reescribir destructivamente la realidad de días posteriores ni duplicar impactos financieros."*
> 
> **Axioma 3:** *"Los saldos no son la historia. Los movimientos son la historia. El saldo es el resultado acumulado de esa historia."*
> 
> **Axioma 4:** *"Una misma realidad financiera nunca debe impactar dos veces el Estado Actual."*

### 1.2 Reglas Generales sobre Saldos y Cortes
> **Regla General de Saldos 1:** *"El Estado Actual se modifica únicamente cuando existe un cambio real en la disponibilidad financiera o cuando el corte establece una realidad física/bancaria diferente a la registrada."*
> 
> **Regla General de Saldos 2:** *"Una corrección histórica no debe volver a introducir dinero que ya estaba incluido en el Estado Actual."*
> 
> **Regla General de Saldos 3:** *"Una incidencia puede explicar una diferencia sin modificar nuevamente la tesorería."*
> 
> **Regla General de Cortes:** *"El corte fija la realidad operativa verificada del recurso en ese momento. Para caja: el efectivo contado manda. Para bancos: el saldo real observado en la cuenta manda. Pero en ambos casos: la diferencia respecto al saldo previamente registrado debe conservarse como evento histórico y, cuando corresponda, como incidencia pendiente de explicación."*

---

## 2. Dimensiones Contables del Sistema

El sistema separa con estricta independencia cuatro dimensiones que jamás deben colapsar en un solo número ni confundirse entre sí:

```
┌────────────────────────────────────────────────────────────────────────┐
│ 1. ESTADO ACTUAL (TESORERÍA OPERATIVA REAL)                            │
│    ¿Cuánto dinero líquido existe físicamente y en bancos en este instante?│
│    - Efectivo físico verificado en mostrador (Caja Física)             │
│    - Efectivo apartado en mostrador (Retiros Pendientes en sobre)      │
│    - Saldos operativos reales verificados en cuentas bancarias         │
│    - ÚNICA dimensión con la que se pueden realizar operaciones.        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│ 2. ESTADO ESPERADO (VISTA DERIVADA DE CONTROL Y RECUPERACIÓN)          │
│    ¿Qué saldo debería alcanzarse si se resolvieran las diferencias?    │
│    - NO es una cuenta de tesorería ni un recurso financiero.          │
│    - NO representa dinero disponible ni utilizable para operar.        │
│    - Vista analítica derivada: Estado Actual y expectativas calificadas│
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│ 3. RESULTADO ECONÓMICO (UTILIDAD / PÉRDIDA OPERATIVA DEL SERVICIO)     │
│    ¿Cuánto valor neto ha generado o perdido el negocio por operar?    │
│    - Ingresos por comisiones cobradas                                 │
│    - Pérdidas operativas confirmadas (faltantes dictaminados)         │
│    - Gastos operativos y comisiones bancarias comprobadas             │
│    - Sobrantes confirmados (ingresos extraordinarios dictaminados)     │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│ 4. CAPITAL Y PATRIMONIO DEL DUEÑO (VISTA PRIVADA EXCLUSIVA)           │
│    ¿Cuánto capital aportó el dueño y cuánto ha retirado de ganancias? │
│    - Capital inicial inyectado por el dueño                           │
│    - Inyecciones posteriores de capital                               │
│    - Retiros físicos de utilidades (Owner Drawings)                   │
│    - Utilidad neta retenida acumulada en el patrimonio                │
│    - PRIVADA: Los empleados no tienen visibilidad de esta dimensión.  │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Estado Actual vs. Estado Esperado

### 3.1 Estado Actual (Realidad Operativa)
* Representa el dinero comprobado que existe físicamente en las charolas/sobres y operativamente en las cuentas de banco.
* **Regla de Continuidad Operativa:** El corte establece la realidad verificada del recurso. **El siguiente turno/día comienza estrictamente con esa realidad.**
  - *Ejemplo en Caja:* Si el sistema calculaba $\$12,800$ y físicamente se contaron $\$12,500$ (faltante de $-\$300$), el saldo actual de la caja se fija en $\$12,500$. El siguiente turno abre con $\$12,500$.
  - *Ejemplo en Banco:* Si el sistema registraba $\$50,000$ y la aplicación bancaria muestra $\$49,500$ (diferencia de $-\$500$), el saldo actual del banco se fija en $\$49,500$.

### 3.2 Estado Esperado: Definición como Vista Derivada
* **Naturaleza Estricta:** El Estado Esperado **NO es una cuenta contable de activo**, NO es un recurso financiero y **NO es dinero disponible**.
* **Prohibición Operativa:** Queda terminantemente prohibido utilizar el Estado Esperado para autorizar, respaldar o despachar depósitos, retiros, transferencias, fondeos, pagos o gastos.
* **Función:** Es una **métrica analítica derivada de control** que le indica al dueño y a los auditores el saldo al que debería retornar el activo si todas las diferencias cuantificadas pendientes se aclararan o recuperaran satisfactoriamente.

### 3.3 Modelo Matemático del Estado Esperado
Para evitar distorsiones donde restar o sumar algebraicamente un número negativo produzca resultados invertidos, el Estado Esperado se define como:

$$\text{Estado Esperado} = \text{Estado Actual} - \sum_{i \in \mathcal{I}_{\text{calificadas}}} \Delta_i$$

Donde $\Delta_i$ representa el **impacto firmado registrado en el corte sobre el recurso** para la incidencia $i$:
* Para un **faltante** de $\$300$: el recurso bajó en el corte, por lo que su desviación firmada es $\Delta = -\$300$.
  $$\text{Estado Esperado} = \$12,500 - (-\$300) = \$12,500 + \$300 = \$12,800$$
* Para un **sobrante** de $\$300$: el recurso subió en el corte con dinero no aclarado, por lo que su desviación firmada es $\Delta = +\$300$.
  $$\text{Estado Esperado} = \$13,100 - (+\$300) = \$13,100 - \$300 = \$12,800$$
* Para una **diferencia bancaria no aclarada** de $-\$500$: el banco se fijó en $\$49,500$ ($\Delta = -\$500$).
  $$\text{Estado Esperado} = \$49,500 - (-\$500) = \$50,000$$

### 3.4 Condiciones Obligatorias para que una Incidencia Califique ($\mathcal{I}_{\text{calificadas}}$)
Una incidencia **NO se incluye automáticamente** en el cálculo del Estado Esperado. Debe satisfacer simultáneamente las siguientes 4 condiciones:

1. **Cuantificada:** Posee un importe numérico monetario exacto probado (`amount > 0`). Si una incidencia es cualitativa, informativa o está en proceso de determinación de monto, $\Delta = 0$ y **no afecta el Estado Esperado**.
2. **Dirección Económica Clara:** Está tipificada inequívocamente como faltante ($-\Delta$), sobrante ($+\Delta$) o descuadre bancario observado ($-\Delta$ o $+\Delta$).
3. **Expectativa Razonable de Resolución:** Representa una diferencia que razonablemente debe explicarse, recuperarse o resolverse administrativamente (no es una nota de bitácora).
4. **Estado Activo Pendiente:** Se encuentra estrictamente en estado `OPEN` o `UNDER_REVIEW`.

### 3.5 Salida de la Expectativa y Convergencia de Saldos
* **Si el dueño confirma una pérdida definitiva (`RESOLVED_CONFIRMED_LOSS`):**
  - La incidencia sale de $\mathcal{I}_{\text{calificadas}}$ porque ya no hay expectativa de recuperar el dinero.
  - El Estado Esperado converge naturalmente al Estado Actual (ej. de $\$10,000$ baja a $\$9,200$).
  - El Resultado Económico registra la pérdida de $-\$800$.
  - La tesorería **NO vuelve a cambiar** (permanece en $\$9,200$).
* **Si el dinero es realmente reintegrado (`RESOLVED_REINTEGRATED`):**
  - Entra dinero físico real: el Estado Actual sube a $\$10,000$.
  - La incidencia se marca como resuelta y sale de $\mathcal{I}_{\text{calificadas}}$.
  - El Estado Esperado se mantiene en $\$10,000$. Ambos saldos convergen de forma limpia.

---

## 4. Resultado Económico vs. Tesorería

La tesorería y el resultado económico son dimensiones ortogonales:

| Evento | ¿Afecta Tesorería (Estado Actual)? | ¿Afecta Resultado Económico? | Justificación Contable |
| :--- | :---: | :---: | :--- |
| **Cobro de Comisión** | Sí ($+\text{Caja/Banco}$) | Sí ($+\text{Ingreso}$) | Generación de valor genuino por el servicio prestado. |
| **Transferencia Caja $\rightarrow$ Banco** | No neto ($-\text{Caja}, +\text{Banco}$) | **No ($0$)** | Simple reubicación física de activos de tesorería. |
| **Aportación de Capital del Dueño** | Sí ($+\text{Caja/Banco}$) | **No ($0$)** | Inyección patrimonial; no es ganancia operativa del negocio. |
| **Retiro de Utilidades del Dueño** | Sí ($-\text{Caja/Banco}$) | **No ($0$)** | Distribución de dividendos; no es un gasto operativo. |
| **Faltante Detectado en Corte** | Sí ($-\text{Caja}$ a la realidad) | **No de inmediato ($0$)** | Se registra la realidad física; la diferencia queda como incidencia. |
| **Pérdida Confirmada por Dueño** | **No ($0$)** (ya ajustada en corte) | Sí ($-\text{Pérdida/Gasto}$) | Se asienta el quebranto económico sin duplicar la salida de tesorería. |
| **Sobrante Confirmado Extraordinario** | **No ($0$)** (ya sumado en corte) | Sí ($+\text{Ingreso Extraord.}$)| Se reconoce el beneficio económico sin duplicar la entrada física. |

---

## 5. El Proceso Integrado de Corte de Caja y Auditoría

> **Regla Fundamental:** *Corte de caja y Auditoría bancaria conforman un único proceso operativo integrado. No son dos sistemas separados.*

### 5.1 Flujo Operativo Secuencial del Corte
El responsable/auditor ejecuta el proceso de forma ordenada pasando por efectivo, conciliación bancaria y cierre definitivo:

```
[ INICIAR CORTE Y AUDITORÍA ]
              │
              ▼
   ┌────────────────────────────────────────────────────────┐
   │ 1. Arqueo Físico de Caja (Paso 1 obligatorio):         │
   │    - Saldo Teórico vs. Conteo Real (Charola + Sobres)  │
   │    - Cálculo de exacto, faltante o sobrante            │
   │    - El Estado Actual se fija a la cantidad contada    │
   │    - Registro de incidencia por cualquier diferencia   │
   └────────────────────────────────────────────────────────┘
              │
              ▼
   ┌────────────────────────────────────────────────────────┐
   │ 2. Conciliación y Auditoría Bancaria (Paso 2):         │
   │    - Consulta de saldo real en banca en línea          │
   │    - El Estado Actual bancario se fija al saldo real   │
   │    - Revisión movimiento a movimiento ("Auditar banco")│
   │      Depósitos | Retiros | OTRO                        │
   │    - Dictamen de cada movimiento observado             │
   └────────────────────────────────────────────────────────┘
              │
              ▼
   ┌────────────────────────────────────────────────────────┐
   │ 3. Identificación y Formalización de Incidencias:      │
   │    - Operaciones faltantes encontradas                 │
   │    - Movimientos bancarios no reconocidos              │
   │    - Asignación de responsable e inicio de SLA         │
   └────────────────────────────────────────────────────────┘
              │
              ▼
   ┌────────────────────────────────────────────────────────┐
   │ 4. Determinación de Resultado del Corte (Paso 3):      │
   │    - Balance de caja física verificado                 │
   │    - Balance bancario verificado                       │
   │    - Relación de incidencias abiertas                  │
   └────────────────────────────────────────────────────────┘
              │
              ▼
     [ FINALIZAR CORTE ] 
     (Estado: COMPLETED o COMPLETED_WITH_ISSUES)
```

### 5.2 Experiencia Guiada en 3 Pasos y Reglas de Interfaz del Corte de Caja
Para evitar sobrecarga visual, saltos accidentales o cierre con campos incompletos, el módulo `/cash-closing` se organiza bajo las siguientes reglas obligatorias de UX:
1. **Avance secuencial obligatorio con retroceso siempre libre:**
   - **Paso 1 — Efectivo en caja:** Conteo físico de caja (mostrando siempre tanto *Efectivo disponible en charola* como *Dinero apartado en sobres*). Para habilitar el avance al Paso 2 es obligatorio capturar los valores requeridos de efectivo.
   - **Paso 2 — Conciliación y Auditoría Bancaria:** Vista tabular compacta escalable (una fila por cuenta bancaria, con contador de avance y filtros rápidos automáticos cuando existen 4 o más cuentas), captura del saldo real de cada banco (con salto de foco mediante `Enter` entre cuentas) y botón individual **`Auditar banco`** en cada fila. Para habilitar el avance al Paso 3 es obligatorio capturar el saldo real de todos los bancos. Al pulsar **`Auditar banco`**, el detalle de auditoría de movimientos se **despliega en línea justo debajo de la fila del banco seleccionado** (en modo acordeón: solo un banco expandido a la vez, con scroll interno contenido y sin duplicar las tarjetas de saldo ya visibles en la fila del banco padre), manteniendo siempre a la vista el encabezado, la barra de los 3 pasos y el resto de las cuentas bancarias. Al concluir la revisión, el operador retrae el panel explícitamente mediante **`Terminar auditoría`** (o **`Ocultar auditoría`** en la fila del banco), o bien cambia directamente a otro banco al abrirlo.
   - **Autocompletado seguro tras auditoría sin diferencias:** Si un banco tiene uno o más movimientos en el turno, todos son marcados como auditados sin diferencias y el campo *Saldo real en app bancaria* aún está vacío, el sistema autocompleta dicho campo directamente en la fila del banco con el saldo en sistema (manteniéndolo siempre editable con aviso de verificación contra la app) y resalta el estado completado para que el operador confirme y retraiga el panel con **`Terminar auditoría`**. Si el banco no tuvo movimientos en el turno (`0`), no se autocompleta automáticamente y el operador debe confirmar el saldo real de su app.
   - **Paso 3 — Resumen y Cierre:** Única tabla comparativa consolidada (Caja + Bancos), observaciones y confirmación definitiva.
   - **Control explícito de avance y retroceso libre:** El usuario avanza voluntariamente mediante el botón **`Continuar →`** o la tecla **`Enter`** cuando el paso está completo (el sistema nunca salta de paso automáticamente a media escritura). El retroceso a pasos previos es **siempre libre** en cualquier momento sin perder el borrador temporal (`sessionStorage`).
2. **Eliminación de redundancias y guía explícita de pendientes:**
   - No se duplican tarjetas financieras repetidas ni tablas intermedias de solo lectura antes de la captura.
   - Si el botón de confirmación aún no está disponible, el sistema explica explícitamente qué dato falta por capturar (efectivo, banco específico u observación por diferencia) con acceso directo al paso correspondiente.
3. **Lenguaje claro de mostrador y confirmación explícita de cierre:**
   - Los textos orientados al operador utilizan lenguaje natural de caja (evitando jerga técnica interna como *"V2"* o *"estado OPEN"*).
   - El cuadro de confirmación final advierte explícitamente que confirmar **cierra definitivamente el turno actual, fija los saldos al dinero real contado y finaliza la responsabilidad del operador**.

---

## 6. Corte y Auditoría de Caja Física

1. El sistema presenta el **Saldo Teórico Esperado**.
2. El cajero/auditor cuenta físicamente el dinero en presencia de los testigos y captura la `cantidad_contada`:
   - Efectivo físico libre en charola (Disponible operativo).
   - Efectivo físico apartado en sobres (Retiros de clientes pendientes en cajón).
   - **Regla de Apartado Siempre Visible y Prellenado en `$0.00`:** Ambos campos (*Efectivo disponible en charola* y *Dinero apartado en sobres*) se muestran siempre visibles en el Paso 1 para garantizar la revisión consciente de ambos rubros. Cuando no existen retiros pendientes (`apartado esperado = $0.00`), el campo de apartado se muestra **prellenado automáticamente en `0.00`** (editable si físicamente se encontrara un sobre en caja, sin bloquear el cierre por campo vacío). Cuando `apartado esperado > $0.00`, el campo arranca vacío para obligar el conteo físico real de los sobres.
3. El sistema calcula en tiempo real:
   - `exacto`: Diferencia $= 0$.
   - `shortage` (faltante): Contado $<$ Esperado ($\Delta < 0$).
   - `surplus` (sobrante): Contado $>$ Esperado ($\Delta > 0$).
4. **Acciones Inmediatas al Corte:**
   - La caja física **fija su Estado Actual en la cantidad contada**.
   - Se crea una `Incidencia` formal permanente vinculada al corte por la diferencia.
   - **NO se convierte automáticamente la diferencia en pérdida ni en ganancia económica.**
   - El siguiente turno arranca con la cantidad contada real.

---

## 7. Conciliación Bancaria y Auditoría Individual

> **Regla Definitiva:** *El corte bancario fija el Estado Actual al saldo realmente verificado en la cuenta bancaria, pero toda diferencia debe conservar evidencia, causa o incidencia asociada.*

### 7.1 Fijación del Saldo Bancario y Trazabilidad Obligatoria
Si existe discrepancia entre Cash-Control y la banca en línea, **el saldo bancario real observado manda sobre el sistema**, pero jamás mediante una alteración silenciosa. Debe quedar un acta de conciliación estructurada:

```text
Saldo anterior registrado en sistema: $50,000
Saldo real observado en cuenta bancaria: $49,500
Diferencia cuantificada:               -$500
Estado Actual posterior al corte:      $49,500
Causa:                                 Pendiente de determinar (Incidencia creada)
```

### 7.2 Tratamiento de la Diferencia Posterior al Corte
* **Si se comprueba una causa legítima (ej. comisión bancaria o terminal):**
  - La incidencia se marca como `RESOLVED_EXPLAINED`.
  - Se genera un movimiento de categoría `OTRO` (`bank_fee`).
  - Resultado Económico registra el gasto por $-\$500$.
  - **El Estado Actual permanece en $\$49,500$** (el movimiento explica la diferencia; NO vuelve a descontar el dinero).
* **Si la diferencia permanece sin aclarar:**
  - La incidencia queda en estado `UNDER_REVIEW`.
  - El Estado Actual permanece en $\$49,500$ (reflejando la realidad bancaria líquida).
  - El Resultado Económico permanece en $\$0$ pendiente de investigación.

### 7.3 Categorías de Revisión y Categoría "OTRO"
La auditoría se realiza banco por banco clasificando los movimientos en:
* **Depósitos:** Entradas de efectivo en ventanilla enviadas por clientes.
* **Retiros:** Transferencias SPEI enviadas por clientes para retirar efectivo en mostrador.
* **OTRO:** Movimientos ajenos a clientes:
  - Cobros y liquidaciones de terminal POS / tarjeta.
  - Comisiones bancarias por manejo de cuenta o transferencias SPEI.
  - Pagos de servicios del local (luz, agua, internet) cargados a la cuenta.
  - Rendimientos / intereses devengados.
  - Ajustes directos de la institución bancaria.

### 7.4 Dictamen Individual de Movimientos Auditados
Cada movimiento del estado de cuenta bancario recibe uno de los siguientes estados:
1. `COINCIDE`: Existe en Cash-Control con importe, folio y cuentas idénticas.
2. `FALTA_EN_SISTEMA`: Ocurrió en el banco pero no fue capturado en Cash-Control.
3. `DATOS_INCORRECTOS`: Registrado con error tipográfico en importe, referencia o titular.
4. `MOVIMIENTO_OTRO`: Gasto o ajuste bancario (origina movimiento administrativo de conciliación).
5. `GENERA_INCIDENCIA`: Movimiento no identificado que exige investigación formal.

Todo movimiento revisado queda sellado con `is_audited = true`, timestamp y usuario auditor. Al confirmarse el corte definitivo, los dictámenes revisados por cada cuenta bancaria se persisten formalmente en `public.bank_audit_items` vinculados al acta `public.bank_audits` del corte.

---

## 8. Tratamiento de Operaciones Encontradas durante la Auditoría

### 8.1 Caso 1: Dinero NO incluido en el Saldo (`AUDIT_ADJUSTMENT`)
* Ocurrió un retiro o depósito real que no fue registrado en el sistema, y el saldo de la cuenta o caja estaba desfasado porque faltaba aplicar esa operación.
* **Regla:** Se utiliza exactamente el mismo flujo canónico de captura/confirmación que una operación normal.
* **Distinción:** Se etiqueta con `origin = 'AUDIT_ADJUSTMENT'`.
* **Impacto:** Afecta la tesorería (aplica el débito/crédito pendiente), registra la comisión correspondiente y vincula el registro a la auditoría activa.

### 8.2 Caso 2: Dinero YA incluido en el Saldo Contado/Conciliado (`AUDIT_RECLASSIFICATION`)
* **Regla de Regularización y No Duplicación:** Si durante la auditoría se descubre una operación que no estaba en el sistema, pero el dinero **ya fue contado en el corte o ya formaba parte del saldo real verificado del banco**, **QUEDA TERMINANTEMENTE PROHIBIDO VOLVER A SUMAR O RESTAR EL DINERO DE LA TESORERÍA**.
* **Propósito de `AUDIT_RECLASSIFICATION`:**
  - Es una **reclasificación y regularización histórica con impacto de tesorería neto $= 0$**.
  - Corrige la trazabilidad histórica de folios y clientes.
  - Registra el ingreso por comisión ganada en el Resultado Económico.
  - Genera un contra-asiento de neutralización en tesorería para evitar duplicar el saldo maestro.
* *Ejemplo:* Banco verificado en $\$50,000$. Se detecta un depósito no registrado de $\$1,000$ con comisión de $\$50$.
  - Saldo del banco: **permanece en $\$50,000$**.
  - Resultado Económico: se acredita la comisión de $+\$50$.
  - Se vincula a la auditoría con evidencia de respaldo.

---

## 9. Reintegraciones, Recuperaciones y Dinero sin Origen

### 9.1 Dinero Realmente Reintegrado o Recuperado
* Si en un corte previo se registró un faltante de $-\$800$ y la caja quedó en $\$9,200$, y días después el cajero o cliente devuelve físicamente los $\$800$:
* **Mecánica:**
  - El Estado Actual sube físicamente: $\$9,200 \rightarrow \$10,000$.
  - Se genera un asiento ledger de tesorería tipo `discrepancy_recovery`.
  - La incidencia original **NO se borra ni se sobreescribe**. Pasa a estado `RESOLVED_REINTEGRATED`.
  - El historial conserva: `Faltante original: -$800`, `Monto devuelto: +$800`, quién reintegró, fecha y turno activo.
  - El impacto financiero ocurre únicamente una vez.

### 9.2 Dinero Encontrado sin Origen Identificado (`REINTEGRO_SIN_ORIGEN`)
* Si aparece dinero físico en el mostrador o cajón y no existe evidencia de qué cliente u operación provino:
* **Prohibición:** Queda prohibido inventar una operación simulada de cliente.
* **Mecánica:**
  - Se registra formalmente como `REINTEGRO_SIN_ORIGEN` (`unidentified_cash_recovery`).
  - **Aumenta el Estado Actual** de la caja física (porque el dinero existe físicamente y se puede operar).
  - **Crea una incidencia** de tipo sobrante no identificado en estado `UNDER_REVIEW`.
  - **Resultado Económico $= \$0$** (no es ganancia hasta dictamen posterior).
  - Conserva quién lo halló, cuándo, monto exacto y expediente abierto de investigación.
  - Si con posterioridad se esclarece el origen, se reclasifica mediante un proceso trazable.

---

## 10. Ciclo de Vida de Incidencias, Turnos y Políticas de Operación

### 10.1 Ciclo de Vida Inmutable de Incidencias
Las incidencias son entidades históricas permanentes. **Jamás se eliminan de la base de datos.**

```mermaid
stateDiagram-v2
    [*] --> OPEN: Detectada en Corte o Auditoría
    OPEN --> UNDER_REVIEW: En investigación con responsable asignado
    UNDER_REVIEW --> RESOLVED_REINTEGRATED: Dinero devuelto o recuperado físicamente
    UNDER_REVIEW --> RESOLVED_EXPLAINED: Aclarada con movimiento u operación histórica
    UNDER_REVIEW --> RESOLVED_CONFIRMED_LOSS: Dictaminada como pérdida definitiva por dueño
    UNDER_REVIEW --> RESOLVED_CONFIRMED_SURPLUS: Dictaminada como sobrante definitivo por dueño
    RESOLVED_REINTEGRATED --> CLOSED: Auditoría final archivada
    RESOLVED_EXPLAINED --> CLOSED: Auditoría final archivada
    RESOLVED_CONFIRMED_LOSS --> CLOSED: Auditoría final archivada
    RESOLVED_CONFIRMED_SURPLUS --> CLOSED: Auditoría final archivada
```

### 10.2 Regla de Apertura del Siguiente Turno
* **La realidad física manda:** Si un turno cerró con un faltante severo (ej. $-\$5,000$) y la caja física verificada quedó en $\$20,000$, el responsable del siguiente turno **recibe exactamente $\$20,000$**.
* **No transmisión de deuda:** La incidencia de $-\$5,000$ pertenece al turno y custodios anteriores. No se transfiere como saldo negativo ni como responsabilidad financiera al nuevo cajero.
* **Política por Defecto:** **NO bloquear la apertura del siguiente turno** únicamente por la existencia de incidencias pendientes del turno previo.
* Se emiten alertas inmediatas al dueño y se mantiene la visibilidad de la incidencia en el panel de control.

### 10.3 SLAs y Plazos de Revisión Recomendados
* **Caja física:** Revisión sugerida dentro de las **72 horas**.
* **Bancos:** Revisión sugerida dentro de los **7 días** naturales.
* **Comportamiento del Sistema:** Los plazos son **alertas y recomendaciones configurables**. El sistema **NUNCA debe**:
  - Cerrar automáticamente una incidencia.
  - Convertirla automáticamente en pérdida o gasto.
  - Eliminarla u ocultarla.
  - Modificar los saldos de tesorería.

### 10.4 Política de Diferencias Menores (Tolerancia de Centavos)
* **Regla Inicial:** **Todo descuadre debe conservarse y ser trazable.**
* Incluso diferencias mínimas (ej. $\$0.50$ por redondeo de monedas) deben quedar registradas como hecho histórico inmutable en el corte.
* No se implementará por ahora absorción o condonación automática; la historia financiera permanece íntegra.

---

## 11. Diferencias Detectadas vs. Pérdidas y Sobrantes Confirmados

### 11.1 Faltantes en Corte
1. **Detección (Corte):** Faltante de $-\$800$.
   - Tesorería: La caja baja $-\$800$ (fijada a lo contado).
   - Incidencia: Nace en `OPEN` por $-\$800$.
   - Resultado Económico: **$\$0$ (Pendiente)**.
2. **Dictamen Posterior (Dueño):** El dueño confirma la pérdida definitiva.
   - Incidencia: Pasa a `RESOLVED_CONFIRMED_LOSS`.
   - Resultado Económico: Registra gasto/pérdida por $-\$800$.
   - Tesorería: **$\$0$ de cambio** (ya se había descontado en el corte).

### 11.2 Sobrantes en Corte
1. **Detección (Corte):** Sobrante de $+\$300$.
   - Tesorería: La caja sube $+\$300$ (fijada a lo contado).
   - Incidencia: Nace en `OPEN` por $+\$300$.
   - Resultado Económico: **$\$0$ (Pendiente)**.
2. **Dictamen Posterior (Dueño):** El dueño confirma que no hay reclamo pendiente y dictamina sobrante definitivo.
   - Incidencia: Pasa a `RESOLVED_CONFIRMED_SURPLUS`.
   - Resultado Económico: Se acredita a ingresos extraordinarios $+\$300$.
   - Tesorería: **$\$0$ de cambio** (el dinero físico ya estaba en caja).

---

## 12. Corrección No Destructiva de Operaciones y Política de Comisiones

### 12.1 Principio de Corrección Inmutable
1. La UI ofrece la acción *"Editar operación"*.
2. El backend ejecuta atómicamente:
   $$\text{Operación Original (status: corrected)} \longrightarrow \text{Contra-Asiento de Reversión} \longrightarrow \text{Nueva Operación Reemplazante}$$
3. Ambas operaciones quedan enlazadas por el registro inmutable de `operation_corrections`.

### 12.2 Política de Corrección de Comisiones
* **Regla:** *La comisión final de una operación corregida debe corresponder a la operación correcta según las reglas tarifarias vigentes al momento de la operación.*
* *Ejemplo:*
  - Operación original: Retiro por $\$500$, comisión cobrada $\$20$.
  - Corrección posterior: El retiro real fue de $\$300$, cuya tarifa vigente corresponde a $\$15$.
  - Procedimiento:
    1. Se revierte la operación original (reversa de $\$500$ de capital y $\$20$ de comisión).
    2. Se crea la nueva operación correcta ($\$300$ de capital y $\$15$ de comisión).
    3. El Resultado Económico ajusta limpiamente la diferencia neta ($-\$5$ en comisiones ganadas).
    4. La tesorería ajusta los $\$200$ de diferencia de capital y los $\$5$ de diferencia de comisión entregada/cobrada.
    5. Todo el historial de tarifas y folios permanece inalterado.

---

## 13. Movimientos Internos, Fondeos y Capital del Dueño

### 13.1 Transferencias Internas
* Movimientos entre Caja y Banco o entre Bancos (Caja $\leftrightarrow$ Banco, Banco A $\leftrightarrow$ Banco B).
* Solo reubican los saldos en `treasury_resources`.
* Resultado Económico $= 0$.
* Capital del Dueño $= 0$.

### 13.2 Fondeos
* Fondeo en turno `OPEN`: Edición controlada generando registro inmutable en `administrative_movement_edits`.
* Fondeo en turno `CLOSED`: Prohibido editar el turno cerrado; se aplica un movimiento correctivo compensatorio en el turno activo.

### 13.3 Aportaciones vs. Retiros de Utilidades del Dueño
* **Aportación de Capital:**
  - Tesorería: $+\$5,000$
  - Capital del Dueño: $+\$5,000$
  - Resultado Económico: $\$0$ (no es venta ni servicio).
* **Retiro de Utilidades (Owner Drawings):**
  - Tesorería: $-\$2,000$
  - Utilidades Retenidas Acumuladas: $-\$2,000$
  - Resultado Económico: $\$0$ (no es pérdida ni gasto operativo del negocio).

---

## 14. Matriz Conceptual de Impactos Financieros y de Auditoría

Esta matriz gobierna de forma exhaustiva todos los eventos del sistema:

| Evento | (1) ¿Afecta Estado Actual? | (2) ¿Afecta Estado Esperado? | (3) ¿Afecta Resultado Económico? | (4) ¿Genera Incidencia? | (5) ¿Es Dinero Nuevo Real? | (6) ¿Modifica Saldo Existente? | (7) ¿Ligado a un Corte? | (8) ¿Ligado a Incidencia? | (9) ¿Reversible / Corregible? | (10) Historial a Conservar |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Depósito de Cliente** | Sí ($+\text{Caja}, -\text{Banco}$) | No | Sí ($+\text{Comisión}$) | No | Sí (en caja) | Sí | Sí (turno) | No | Sí (vía reversión atómica) | Folio, cliente, cuentas, comisión, cajero, turno, timestamp |
| **Retiro de Cliente** | Sí ($+\text{Banco}, -\text{Caja}$) | No | Sí ($+\text{Comisión}$) | No | Sí (en banco) | Sí | Sí (turno) | No | Sí (vía reversión atómica) | Folio, cliente, cuentas, comisión, cajero, turno, timestamp |
| **Comisión Cobrada** | Sí (según medio de cobro) | No | Sí ($+\text{Ingreso}$) | No | Sí | Sí | Sí (turno) | No | Sí (con la op) | Regla aplicada, snapshot tarifario, monto, fecha |
| **Transferencia Interna (Caja $\leftrightarrow$ Banco)** | Sí (redistribución entre recursos) | No | **No ($0$)** | No | No | Sí | Sí (turno) | No | Sí (contra-movimiento) | Recurso origen, recurso destino, monto, actor, justificación |
| **Fondeo (Ingreso Interno Efectivo)** | Sí ($+\text{Recurso}$) | No | **No ($0$)** | No | Sí | Sí | Sí (turno) | No | Sí (edición controlada en turno) | Recurso, monto, actor, justificación, histórico de ediciones |
| **Gasto Operativo (de Caja o Banco)** | Sí ($-\text{Recurso}$) | No | Sí ($-\text{Gasto}$) | No | No (egreso) | Sí | Sí (turno) | No | Sí (contra-movimiento) | Recurso pagador, comprobante, concepto, cajero, turno |
| **Aportación de Capital del Dueño** | Sí ($+\text{Recurso}$) | No | **No ($0$)** | No | Sí | Sí | Sí (turno) | No | Sí (contra-movimiento firmado) | Cuenta receptora, monto, actor (dueño), fecha |
| **Retiro de Utilidad del Dueño** | Sí ($-\text{Recurso}$) | No | **No ($0$)** (baja retención) | No | No (salida) | Sí | Sí (turno) | No | Sí (contra-movimiento firmado) | Cuenta pagadora, monto, actor (dueño), fecha |
| **Faltante en Corte de Caja** | Sí ($-\text{Caja}$ fijada a lo contado) | Sí (espera recuperarse: $-\Delta$) | **No ($0$)** (pendiente dictamen) | **Sí** | No | Sí | **Sí** (corte caja) | **Sí** (es el origen) | No el corte; sí la incidencia | Teórico, contado, diferencia, cajero, auditor, turno |
| **Sobrante en Corte de Caja** | Sí ($+\text{Caja}$ fijada a lo contado) | Sí (espera aclararse: $+\Delta$) | **No ($0$)** (pendiente dictamen) | **Sí** | Sí (físico en mano) | Sí | **Sí** (corte caja) | **Sí** (es el origen) | No el corte; sí la incidencia | Teórico, contado, diferencia, cajero, auditor, turno |
| **Conciliación Bancaria (Corte de Banco)** | **Sí (Fija saldo a lo observado en banco)** | Sí (si hay diferencia: $\pm\Delta$) | **No de inmediato ($0$)** | **Sí (si hubo diferencia)** | No (ajuste a realidad) | **Sí (fija nuevo saldo)** | **Sí** (corte banco) | **Sí (si hay diferencia)** | No el corte; sí la incidencia | Saldo previo, saldo observado, diferencia, auditor, evidencia |
| **Ajuste Bancario Confirmado (OTRO)** | **No** (ya fijado en corte previo) | Sí (resuelve expectativa) | Sí ($-\text{Comisión/Gasto bancario}$) | **Sí** (la resuelve) | No | **No** (evita duplicar) | Sí (turno activo) | **Sí** (asociada) | Sí (contra-movimiento) | Acta de conciliación, movimiento administrativo, justificación |
| **Op. Faltante Encontrada (No en Saldo)** | Sí ($+\text{o} -\text{según op}$) | No | Sí ($+\text{Comisión}$) | Opcional | Sí | Sí | Sí (auditoría) | Opcional | Sí (vía reversión atómica) | `origin: AUDIT_ADJUSTMENT`, corte auditor, evidencia, autor |
| **Op. Encontrada YA en Saldo** | **No ($0$)** (Tesorería neutra) | Sí (explica descuadre) | Sí ($+\text{Comisión}$) | **Sí** (la aclara) | No | **No** (evita duplicar) | Sí (auditoría) | **Sí** (la aclara) | Sí (vía reclasificación) | `origin: AUDIT_RECLASSIFICATION`, corte, regularización |
| **Dinero Realmente Reintegrado** | Sí ($+\text{Caja}$ física devuelta) | Sí (resuelve expectativa) | **No ($0$)** (salvo pérdida previa) | **Sí** (la resuelve) | Sí | Sí | Sí (turno activo) | **Sí** (la resuelve) | No destructivo | Incidencia original, actor que devuelve, fecha, turno |
| **Dinero Hallado sin Origen** | Sí ($+\text{Caja}$ física existente) | Sí (abre expectativa) | **No ($0$)** | **Sí** (tipo sobrante) | Sí | Sí | Sí (turno activo) | **Sí** (la crea) | Sí (reclasificación posterior) | Arqueo, quién halló, monto, expediente de investigación |
| **Pérdida Confirmada por Dueño** | **No ($0$)** (ya ajustada en corte) | Sí (sale de expectativa) | Sí ($-\text{Pérdida}$) | **Sí** (la cierra) | No | **No** (evita duplicar) | No (es dictamen) | **Sí** (la resuelve) | No reversible | Incidencia asociada, dictamen, dueño, fecha, notas |
| **Corrección de Operación y Comisión** | Sí (ajusta diferencial neto) | No | Sí (ajusta tarifa correcta) | Opcional | Según diferencial | Sí | Sí (turno activo) | Opcional | Sí | Operación original, reversión, reemplazante, tarifa, motivo |

---

## 15. Catálogo de Entidades para el Diseño Relacional v2

1. **`businesses`:** Sucursal / Inquilino multi-empresa.
2. **`users`:** Cuentas Supabase Auth.
3. **`business_members`:** Perfiles con roles (`owner`, `employee`) y PIN criptográfico.
4. **`workstations`:** Terminales físicas de mostrador.
5. **`shifts`:** Turnos de custodia y cortes consolidados (`status`: `OPEN`, `COMPLETED`, `COMPLETED_WITH_ISSUES`).
6. **`shift_participants`:** Registro de asistencia y cajeros en turno.
7. **`shift_custody_handovers`:** Entregas-recepciones bilaterales firmadas por PIN.
8. **`treasury_resources`:** Cuentas de efectivo físico y cuentas bancarias operativas.
9. **`economic_accounts`:** Cuentas de resultado (comisiones ganadas, pérdidas dictaminadas, gastos, utilidades retenidas, capital aportado).
10. **`operations`:** Operaciones canónicas de depósito y retiro de clientes (`origin`: `NORMAL`, `AUDIT_ADJUSTMENT`, `AUDIT_RECLASSIFICATION`).
11. **`operation_corrections`:** Vínculo inmutable de reversión y reemplazo.
12. **`administrative_movements`:** Fondeos, gastos, aportaciones y retiros de utilidades del dueño.
13. **`administrative_movement_edits`:** Historial inmutable de ediciones de fondeos en turnos abiertos.
14. **`financial_ledger_entries`:** Libro mayor de tesorería (partidas de activos líquidos reales).
15. **`economic_ledger_entries`:** Libro mayor de resultado económico (ingresos, pérdidas y patrimonio).
16. **`incidences`:** Entidad universal permanente de control de faltantes, sobrantes, dineros no identificados y descuadres bancarios.
17. **`incidence_resolutions`:** Historial de dictámenes y eventos de resolución de incidencias.
18. **`bank_audits`:** Actas de conciliación bancaria con saldo registrado, saldo observado y diferencia.
19. **`bank_audit_items`:** Auditoría movimiento por movimiento con categorización (Depósitos, Retiros, OTRO) y dictamen (`COINCIDE`, `FALTA_EN_SISTEMA`, etc.).
20. **`commission_rules`:** Tarifarios versionados e inmutables.
21. **`audit_events`:** Pistas de auditoría forense de seguridad.

---

## 16. Arquitectura de Acceso, Estaciones de Trabajo y Ciclo de Vida de Participación

### 16.1 Inicio de Sesión del Negocio (Autenticación de la Estación de Trabajo)
1. Para operar la aplicación en una sucursal, el dueño de la empresa (`role: owner`) debe iniciar sesión primero con su correo electrónico y contraseña en la terminal.
2. Al autenticarse el dueño con éxito, la terminal queda asociada a la empresa (`business_id`) y se cargan exclusivamente los miembros dados de alta en ese negocio (`public.business_members`).
3. La estación de trabajo muestra el panel **"Control de usuarios ([Nombre de la Empresa])"**.

### 16.2 Estado Inicial y Prevención de Saturación Visual
* **Regla de oro de la pantalla de estación:** La estación de trabajo **NUNCA** lista por defecto a todos los empleados registrados del negocio. Si una empresa tiene 10 o 20 empleados dados de alta, mostrarlos a todos saturaría la pantalla e impediría una operación ágil.
* Al iniciar una jornada o estación sin operadores en turno:
  - La sección superior muestra: **`0 usuarios activos`** y el aviso **`No hay participantes activos. Inicia una jornada o incorpórate como participante.`**
  - La única acción visible para entrar es la tarjeta inferior: **`Activar usuario`** (*"Accede con una cuenta que aún no tiene participación activa en esta estación"*).

### 16.3 Nivel 1: Identificación de Operador en Estación (Estado "Sin participación")
1. Cuando un empleado llega a la terminal, hace clic en **`Activar usuario`**.
2. Se abre el modal **"Entrar con otro usuario"** donde se despliega el catálogo de miembros de ese negocio previamente dados de alta por el dueño.
3. El operador selecciona su nombre e ingresa su **PIN personal de 4 dígitos**.
4. Al validarse el PIN criptográfico (`fn_verify_member_pin`), el usuario accede al sistema pero **ESTRICTAMENTE EN ESTADO "SIN PARTICIPACIÓN"** (`hasActiveParticipation: false`). **Prohibición de apertura automática:** Validar el PIN en `/workstation` **NUNCA** debe abrir un turno de forma automática ni nombrar responsable al operador, incluso si no existe ningún turno abierto en la estación.
5. **Comportamiento en este nivel:**
   - En la cabecera superior se muestra su avatar y nombre con la leyenda: **`[Nombre] • Sin participación`**.
   - En la pantalla `/workstation`, este usuario **NO** aparece en las tarjetas superiores de participantes activos (porque aún no tiene una participación activa en el turno).
   - El usuario tiene un acceso de solo lectura o consulta general (ver Dashboard, consultar su perfil, consultar **Turnos**, etc.).
   - **Comportamiento cuando NO hay turno abierto:** Si la estación no tiene un turno abierto, el menú de usuario y las pantallas protegidas (`ParticipationGuard`) **NO** deben mostrar la acción *"Activar participación"* (ya que no existe turno al cual incorporarse); en su lugar indican claramente que no hay un turno abierto y ofrecen acceso directo a **Abrir turno** (`/shifts`).

### 16.4 Matriz de Restricciones Operativas Estrictas ("Sin participación")
Un usuario en estado **"Sin participación"** tiene **PROHIBIDO** alterar las finanzas del negocio. El sistema bloquea de manera taxativa las siguientes operaciones:

| Módulo / Acción | Ruta | Estado con "Sin participación" | Mecanismo de Bloqueo en Sistema |
| :--- | :--- | :--- | :--- |
| **Depósitos de Clientes** | `/deposits` | **BLOQUEADO** | `ParticipationGuard` reemplaza la pantalla completa con aviso bloqueante: *"No tienes una participación activa. Para registrar o gestionar operaciones debes iniciar tu participación."* |
| **Retiros de Clientes** | `/withdrawals` | **BLOQUEADO** | `ParticipationGuard` bloquea la interfaz completa impidiendo capturar montos o confirmar egresos. |
| **Retiros Pendientes** | `/pending-withdrawals` | **BLOQUEADO** | `ParticipationGuard` impide liberar, liquidar o entregar dinero reservado. |
| **Corte de Caja (Cierre de Turno)** | `/cash-closing` | **BLOQUEADO PARA CIERRE** | El usuario sin participación puede inspeccionar cifras, pero el botón **"Confirmar corte y cerrar turno"** permanece **inhabilitado (disabled)**, se despliega un aviso claro indicando que requiere participación activa y el envío es rechazado. Adicionalmente, si un **Participante de Apoyo** (activo, pero no responsable ni dueño) accede a `/cash-closing`, el sistema muestra un aviso claro en modo solo lectura indicando quién es el responsable titular actual autorizado para confirmar y cerrar el corte. |
| **Arqueo y Saldos de Caja** | `/balances` | **BLOQUEADO** | `ParticipationGuard` restringe acceso a la pantalla de balances de efectivo. |

### 16.5 Nivel 2: Apertura Manual de Turno, Requisitos e Incorporación Operativa
1. **Requisitos Obligatorios para Abrir un Turno (V2):**
   - La estación de trabajo debe estar vinculada a una empresa autenticada (sesión de dueño) y encontrarse activa (`workstations.is_active = true`).
   - **No debe existir otro turno abierto** en la estación (`status = 'open'`). Conforme a la Sección 10.2, la existencia de incidencias pendientes de turnos cerrados previos **NO** bloquea la apertura del siguiente turno.
   - El operador debe estar **identificado en la sesión** y activo como miembro del negocio (`business_members.status = 'active'`). **No** se requiere participación ni responsabilidad previa para abrir turno.
   - La apertura debe ejecutarse de forma explícita y manual desde el módulo **Turnos** (`/shifts` → **`Iniciar nuevo turno`**), revisando los saldos de arranque verificados (continuidad física del cierre previo) y rubricando con el **PIN personal de 4 dígitos** del operador (`POST /api/v2/shift/open` → `rpc_open_shift`).
2. **Regla de Oro de Asignación de Responsabilidad (Nacimiento del Responsable):**
   - **El usuario se convierte en Responsable del Turno ÚNICAMENTE en el momento exacto en que formaliza manualmente la APERTURA DEL TURNO.**
   - Iniciar sesión en `/workstation` o activar participación en un turno existente **NO** abre turno ni convierte a ningún usuario en responsable automáticamente.
   - Al confirmarse la apertura del turno, el sistema registra a ese usuario en `public.shifts` (`opened_by_member_id`), en `public.shift_participants` con `role_in_shift: 'responsible'` y genera su sesión operativa en `public.terminal_operator_sessions`, convirtiéndolo en el custodio titular oficial.
3. **Incorporación de Participantes de Apoyo (con turno ya abierto):**
   - Para poder operar, recibir dinero o entregar efectivo en un turno ya iniciado, otro operador debe formalizar su incorporación activa desde **`Activar participación`** / **`Iniciar participación`**.
   - Cualquier operador que active su participación mientras el turno ya está en curso se incorpora estrictamente con rol de **Participante de Apoyo** (`role_in_shift: 'participant'`).

### 16.6 Finalización de Participación, Imprevistos y Cierre Obligatorio mediante Corte de Caja
1. Al terminar su labor como participante de apoyo, el operador selecciona **`Finalizar participación`** en el menú de usuario (`status = 'left'`).
2. **Restricción de Abandono y Cierre por Imprevisto para el Responsable:**
   - Un usuario con rol de **Responsable del turno** tiene **PROHIBIDO** finalizar su participación dejando el turno abierto sin custodio.
   - Si no existe otro participante activo en el turno para recibir un relevo (por ejemplo, ante una salida anticipada o imprevisto y encontrarse solo en la estación), el responsable **NO puede transferir el turno**.
   - Para poder retirarse y finalizar su responsabilidad, **DEBE REALIZAR OBLIGATORIAMENTE EL CORTE DE CAJA (`/cash-closing`)**.
3. **Efectos Automáticos y Sincronización Inmediata del Corte de Caja:**
   - **En Base de Datos:** Al confirmar el corte de caja, el turno pasa de inmediato a `status = 'closed'`, todos los participantes activos pasan a `status = 'left'` (liberando la custodia y desvinculando automáticamente al responsable), y se revocan las sesiones operativas de terminal (`terminal_operator_sessions`).
   - **En Interfaz (Sincronización Inmediata):** Tras confirmarse el corte, la pantalla muestra el resumen en estado **`Turno cerrado`** y refresca de inmediato los contextos de sesión y turno (`MockSessionContext`, `TerminalSessionContext` y `ShiftContext`).
   - Como efecto inmediato en la barra superior y menú de usuario, el operador pasa automáticamente a **`Sin participación`** (desapareciendo al instante el distintivo de *Responsable del turno* y la acción de *Realizar corte de caja*), y la estación refleja que **no hay turno abierto**.
   - Si dicho usuario (u otro cajero) desea volver a operar o ser responsable más adelante, deberá **abrir un nuevo turno** manualmente desde el módulo **Turnos**.

### 16.7 Transferencia de Turno (Relevo entre Participantes Activos)
1. **Condición Obligatoria para Transferir Turno:**
   - La opción **`Transferir turno`** solo está disponible cuando existe al menos otro participante activo en el turno (`otherActiveParticipants.length > 0`).
   - Si el responsable es el único usuario activo en el turno, el sistema no permite transferir y le indica con claridad que debe efectuar el **Corte de Caja** para cerrar su guardia.
2. **Catálogo de Miembros V2:**
   - La transferencia utiliza estrictamente los miembros registrados en la empresa de la arquitectura V2 (`/api/v2/business/members`), garantizando que solo aparezcan los colaboradores reales de la sucursal.
3. **Mecanismo de Relevo y Preservación de Identidad de Sesión (Regla Anti-Suplantación):**
   - El Responsable selecciona al compañero activo que recibirá la caja (si solo existe uno, se preselecciona; si existen dos o más, el sistema despliega la lista de candidatos activos).
   - El compañero receptor introduce su **PIN personal de 4 dígitos** exclusivamente para **actualizar quién es el responsable titular del turno**. **El ingreso de este PIN NO funciona como un acceso ni como un inicio de sesión (login).**
   - **Prohibición de cambio de sesión (bidireccional):** El ingreso del PIN del receptor **NO cambia ni suplanta la sesión activa en la interfaz**, sin importar si transfiere el dueño a un cajero o un cajero al dueño. El usuario que transfiere permanece estrictamente en su propia sesión para evitar confusiones o registro accidental de operaciones a nombre del receptor.
   - **Opción explícita de retiro del emisor:** Antes de confirmar la transferencia, el modal ofrece la casilla opcional **`Finalizar también mi participación al transferir`**:
     - **Si NO se marca (comportamiento por defecto):** El receptor asume `role_in_shift = 'responsible'`, el emisor pasa a `role_in_shift = 'participant'` (participante de apoyo activo), la interfaz permanece en la sesión del emisor y el sistema muestra una notificación clara confirmando que la responsabilidad fue transferida y que ahora participa como apoyo.
     - **Si SÍ se marca:** En la misma operación atómica, el receptor asume `role_in_shift = 'responsible'`, la participación del emisor finaliza automáticamente (`status = 'left'`, `left_at = clock_timestamp()`), y el sistema bloquea/cierra automáticamente la sesión del emisor redirigiéndolo a la Estación de Trabajo (`/workstation`) para que el siguiente operador ingrese limpio.
   - Este comportamiento es estrictamente uniforme tanto desde el menú superior de usuario como desde el módulo **Turnos**.

---

## 17. Módulo de Ganancias, Reportes y Resolución Post-Corte (`/reports`)

Módulo exclusivo del dueño (`role = 'owner'`) que consolida la inteligencia financiera del negocio, el historial de cortes y la resolución formal de incidencias pendientes en un solo lugar, filtrable por periodo (**Hoy**, **Esta semana**, **Este mes**, **Este año** o **Rango personalizado**).

### 17.1 Regla de Separación Financiera en Ganancias y Reportes
1. **Fuente única de verdad contable:** Todas las cifras de ingresos, gastos, pérdidas y sobrantes confirmados se calculan directamente desde el libro mayor económico de PostgreSQL V2 (`public.economic_ledger_entries` + `public.chart_of_accounts`), garantizando que:
   - **Ganancia neta del periodo** $= \text{Ingresos (comisiones + sobrantes confirmados)} - \text{Gastos operativos} - \text{Pérdidas operativas confirmadas}$.
   - Las **aportaciones de capital** y **retiros de utilidades** del dueño (`EQUITY_OWNER`) **NO** alteran ni inflan la ganancia operativa del periodo.
2. **Separación obligatoria de descuadres pendientes:** Los faltantes y sobrantes aún abiertos (`incidences.unresolved_amount_cents > 0`, reflejados en `CUSTODY_DISCREPANCY_SUSPENSE`) se muestran en una tarjeta y bandeja independiente (**Descuadres pendientes por aclarar**) y **nunca** se descuentan ni suman automáticamente como pérdida o ganancia hasta que el dueño emita un dictamen formal.
3. **Métricas operativas, gráficas adaptativas y desglose temporal:** Para el periodo seleccionado se muestra el conteo total de operaciones (depósitos y retiros), volumen operado, cuántas operaciones fueron editadas/corregidas (`public.operation_corrections`), cuántos cortes se cerraron (`public.cuts`), **gráficas visuales interactivas** con granularidad automática según el filtro (por **hora** en *Hoy*, por **día** en *Esta semana* y *Este mes*, y por **mes** en *Este año*), desglose tabular y exportación a CSV.

### 17.2 Bandeja de Pendientes, Incidencias y Ajustes Post-Corte
Desde la pestaña **Pendientes e Incidencias**, el dueño puede consultar cualquier faltante o sobrante (de hoy o de días anteriores) y resolverlo formalmente incluso al día siguiente o sin necesidad de tener un turno abierto:
1. **Registrar dinero recuperado / encontrado (`reintegration_partial` / `reintegration_final`):** Para faltantes de caja o banco cuando el dinero aparece o se devuelve. Reintegra el monto directamente al recurso de tesorería origen (`treasury_resources`), cancela la cuenta en suspenso y actualiza el saldo pendiente de la incidencia sin borrar el historial del corte original.
2. **Aclarar con operación registrada / olvidada (`explained_by_operation`):** Vincula la incidencia con una operación existente del negocio (o permite registrar una operación omitida durante un turno activo y vincularla), reduciendo el saldo pendiente de la incidencia y dejando constancia de auditoría vinculada al asiento de la operación.
3. **Dictaminar pérdida o sobrante definitivo (`confirmed_loss` / `confirmed_surplus`):** Exclusivo del dueño. Mueve el monto desde `CUSTODY_DISCREPANCY_SUSPENSE` hacia `EXP_CONFIRMED_LOSS` (pérdida en P&L) o cuenta de ingresos extraordinarios (`revenue`) con **impacto en tesorería $= \$0$** (porque el dinero físico ya quedó ajustado en el corte original).

### 17.3 Historial de Cortes
La pestaña **Historial de Cortes** muestra los cortes cerrados del periodo con vista desplegable por corte que expone:
- Responsable/auditor, folio del corte y turno(s) auditados.
- Efectivo esperado vs. contado y diferencia (`cut_cash_counts`).
- Saldo esperado vs. observado por cada cuenta bancaria (`bank_audits`) junto con sus movimientos auditados (`bank_audit_items`).
- Acceso directo a las incidencias originadas en ese corte cuando aún tienen saldo pendiente por resolver.

### 17.4 Reserva de Ganancias Resguardadas del Dueño y Panorama de Capital
Para ofrecer al dueño una visión integral de todo lo que el negocio le ha generado sin contaminar la operación diaria:
1. **Panorama consolidado permanente (visible en *Resumen y Ganancias*):** Muestra claramente tres cifras separadas:
   - **Monto total de ganancias acumuladas:** Suma de las ganancias netas históricas registradas en el sistema (`economic_ledger_entries`) más el saldo de ganancias resguardadas fuera de operación, indicando desde qué mes/año lleva acumulado hasta hoy.
   - **Dinero en operación:** Suma en tiempo real del efectivo físico en caja y los saldos bancarios operativos activos (`treasury_resources`).
   - **Dinero resguardado (fuera de operación):** Saldo actual de la reserva personal/histórica de ganancias del dueño (`owner_profit_reserve_movements`), completamente invisible para cajeros y excluido de cortes de caja.
2. **Aislamiento contable estricto y regla de no contaminación diaria:**
   - Guardar o retirar dinero de la reserva del dueño **NUNCA** modifica los saldos de `treasury_resources` ni afecta el *Corte de caja*.
   - **Regla de periodos previos:** Si hoy se registran ganancias correspondientes al año pasado o a meses anteriores al uso del sistema, dichas cifras **JAMÁS** aparecen como ganancias del día ni del periodo operativo actual (*Hoy / Esta semana / Este mes*); únicamente incrementan el **Dinero resguardado** y el **Total de ganancias acumuladas**.
   - **Flujo operativo en 2 pasos para traspasar dinero de operación a resguardo:** Si el dueño desea sacar dinero que se encuentra en operación para resguardarlo, realiza primero la salida desde el módulo **Fondos del negocio** y posteriormente registra el monto en **Ganancias guardadas** (manteniendo la reserva del dueño desacoplada por diseño de la tesorería operativa).
3. **Trazabilidad obligatoria y reporte permanente en cada movimiento (`public.owner_profit_reserve_movements`, append-only):**
   - **Guardar / sumar ganancias (`deposit`):** Exige indicar el **mes inicio y mes fin** de las ganancias (`YYYY-MM`) para calcular el periodo acumulado al día de hoy, con nota opcional.
   - **Retirar / gastar ganancias (`withdrawal`):** Valida que el monto no exceda el saldo resguardado disponible, descuenta el importe del saldo disponible y exige especificar **destino/categoría** y **detalle obligatorio** de en qué o para dónde se gastará el dinero, dejando reporte histórico permanente.

---

## 18. Gestión de Cuentas Bancarias en Tesorería V2 (`/balances`)

La administración del catálogo de cuentas bancarias opera exclusivamente sobre `public.treasury_resources` (`type = 'bank_account'`) en PostgreSQL V2 y es exclusiva del dueño autenticado (`role = 'owner'`):
1. **Alta de cuenta bancaria con integridad contable:**
   - Requiere **nombre del banco/cuenta** y **últimos 4 dígitos** (4 dígitos numéricos exactos, preservados al final de `treasury_resources.code` garantizando unicidad por empresa).
   - **Saldo inicial:** Si el saldo inicial es `\$0.00`, la cuenta nace lista en cero. Si el dueño captura un saldo inicial mayor a `\$0.00`, en la misma transacción atómica se registra un asiento formal de aportación de capital inicial (`owner_capital_injection` → `INFLOW` al banco y `CREDIT` a `EQUITY_OWNER`) para que el libro mayor nazca 100% cuadrado sin alterar las ganancias del día.
2. **Edición controlada:** Permite modificar el nombre y los últimos 4 dígitos, pero **prohíbe editar el saldo directamente** después de creada la cuenta (todo ajuste posterior de saldo debe realizarse mediante operaciones formales o movimientos administrativos).
3. **Activación / Desactivación:**
   - Una cuenta bancaria **NO puede desactivarse mientras exista un turno abierto** en la sucursal ni mientras esté bajo auditoría de corte.
   - Las cuentas inactivas (`is_active = false`) dejan de mostrarse en operación diaria (Depósitos, Retiros, Corte de caja y barra superior), pero permanecen visibles en *Caja y bancos* para que el dueño pueda reactivarlas cuando lo necesite.
4. **Política de eliminación física vs. inmutabilidad histórica:**
   - Por trazabilidad contable, una cuenta bancaria que ya tenga **cualquier movimiento, operación, corte, incidencia o saldo distinto de `\$0.00`** **NO puede eliminarse físicamente**; el dueño debe desactivarla.
   - En la interfaz de *Caja y bancos*, la acción de **Eliminar** únicamente se muestra para cuentas nuevas con saldo `\$0.00` y cero movimientos o cortes registrados (`canDelete = true`). En las demás cuentas solo se ofrecen **Editar** y **Desactivar / Reactivar**.

---

## 19. Gestión de Usuarios, Co-Dueños y Credenciales de Acceso (`/users` y `/profile`)

La administración de personal y credenciales opera exclusivamente sobre `public.business_members`, `public.business_member_web_credentials` y `auth.users` en PostgreSQL V2:

### 19.1 Modelo de Roles en V2
1. **Dueño titular (`owner`):**
   - Existe exactamente **uno por empresa** (`businesses.owner_user_id`), actuando como ancla jurídica y contable multi-empresa.
   - Posee correo electrónico, contraseña y PIN opcional de 4 dígitos.
   - **Nunca** puede ser suspendido ni modificado por otros usuarios.
2. **Co-Dueño / Administrador (`manager`):**
   - Permite que un negocio tenga **dos o más administradores con acceso total** (por ejemplo, socio o cónyuge cuando el dueño titular está ausente).
   - Tiene acceso completo a **Ganancias y reportes**, **Ganancias guardadas**, **Caja y bancos**, **Auditoría**, **Comisiones**, **Usuarios**, **Fondos del negocio** y resolución de incidencias (incluyendo dictaminar pérdidas/sobrantes).
   - Opera en mostrador con su **PIN personal de 4 dígitos** y puede contar opcionalmente con **correo electrónico y contraseña propios** (`public.business_member_web_credentials` → `auth.users`) para iniciar sesión desde otro dispositivo sin depender de la sesión del titular. Toda acción queda trazada a su propio `member_id`.
   - No puede suspender ni editar las credenciales del **Dueño titular**.
3. **Cajero (`cashier`):**
   - Opera únicamente con **PIN de 4 dígitos** (sin `username`, sin correo ni contraseña web).
   - Acceso operativo a Depósitos, Retiros, Retiros pendientes, Historial, Alertas, Turnos y Corte de caja (cuando es responsable).

### 19.2 Reglas de Alta, Edición y Suspensión (`/users`)
- **Alta simplificada sin `username`:** Solo requiere **Nombre completo**, **Rol** (`Co-Dueño / Administrador` o `Cajero`), **PIN de 4 dígitos** (almacenado con hash `sha256` compatible con `fn_verify_member_pin`), **Notas internas** opcionales y, para `Co-Dueño / Administrador`, **correo y contraseña web opcionales**.
- **Cambio de PIN al editar:** Permite actualizar el PIN de 4 dígitos de cualquier empleado (o del propio titular) dejando el campo vacío si no se desea cambiar.
- **Protección de custodia al suspender:** Queda **prohibido suspender** a un usuario si actualmente figura como **Responsable del turno abierto** (`role_in_shift = 'responsible'`); primero debe transferir el turno o realizar el corte de caja.

### 19.3 Gestión de Credenciales Propias en `Mi perfil` (`/profile`)
- El **Dueño titular** y los **Co-Dueños con acceso web** pueden actualizar directamente en `/profile` su **correo electrónico**, su **contraseña** (verificando obligatoriamente la contraseña actual) y su **PIN de 4 dígitos**.
- Al actualizar el correo electrónico se valida unicidad global (insensible a mayúsculas) en `auth.users`.

---

## 20. Fondos del Negocio en Núcleo Contable V2 (`/business-funds`)

El módulo **Fondos del negocio** queda 100% conectado al libro mayor de PostgreSQL V2 (`public.administrative_movements` + `journal_entries` + `financial_ledger_entries` + `economic_ledger_entries`) mediante `GET/POST /api/v2/operations/administrative` y `rpc_register_administrative_movement` (desconectado definitivamente de la tabla legacy V1 `/api/movements`).

### 20.1 Categorías Contables Soportadas
Sustituye los tipos genéricos de V1 (`ingreso` / `retiro`) por las 5 categorías contables normativas de V2:
1. **`funding_in` (Fondeo):** Entrada de efectivo o banco para operar (`INFLOW` tesorería + `CREDIT` cuenta de control/patrimonio). **No afecta ganancias del día.**
2. **`expense_out` (Gasto operativo):** Salida para gastos del negocio (`OUTFLOW` tesorería + `DEBIT` cuenta de gasto `EXP_OPERATIONAL`). **Descuenta automáticamente en `Ganancias y reportes`.**
3. **`transfer_internal` (Traslado interno):** Mueve fondos entre dos recursos propios distintos (`Caja ↔ Banco` o `Banco A ↔ Banco B`, `OUTFLOW` origen + `INFLOW` destino). **Liquidez neta y ganancia del día en $0**; en Corte de Caja se refleja automáticamente en ambos recursos.
4. **`owner_capital_injection` (Aportación de capital):** Exclusiva de **Dueño titular** y **Co-Dueño (`manager`)**. `INFLOW` destino + `CREDIT EQUITY_OWNER`. **No afecta ganancias del día.**
5. **`owner_drawing_withdrawal` (Retiro del dueño):** Exclusiva de **Dueño titular** y **Co-Dueño (`manager`)**. `OUTFLOW` origen + `DEBIT EQUITY_OWNER`. **No afecta ganancias del día** (flujo oficial para retirar efectivo/banco de operación antes de anotarlo en `Ganancias guardadas`).

### 20.2 Requisitos de Turno, Permisos e Inmutabilidad
- **Turno abierto obligatorio:** Todo movimiento desde `/business-funds` exige un turno abierto (`NO_OPEN_SHIFT`) para asegurar trazabilidad en el Corte de Caja.
- **Permisos por rol:** Los **Cajeros** con participación activa en el turno pueden registrar `funding_in`, `expense_out` y `transfer_internal`; las categorías patrimoniales (`owner_capital_injection`, `owner_drawing_withdrawal`) son exclusivas de **Dueño titular** y **Co-Dueño** (`OWNER_EXCLUSIVE`), quienes además quedan exentos de límites operativos (`fn_evaluate_operational_limit`).
- **Inmutabilidad append-only:** Siguiendo la regla contable V2, ningún movimiento administrativo asentado en el libro mayor puede editarse ni borrarse destructivamente. Cualquier corrección se realiza registrando un contra-movimiento documentado.

---

## 21. Historial, Auditoría y Retiros Pendientes en Núcleo Contable V2 (`/history`, `/audit`, `/pending-withdrawals`)

Los módulos **Historial (`/history`)**, **Auditoría (`/audit`)** y **Retiros pendientes (`/pending-withdrawals`)** quedan 100% conectados a PostgreSQL V2 (`public.operations`, `public.operation_corrections`, `public.operation_clarifications`), eliminando por completo las llamadas legacy a `/api/operations` y `/api/operations/[id]`.

### 21.1 Ciclo Contable en Dos Etapas para Retiros Pendientes
1. **Etapa 1 — Registro de retiro pendiente (`POST /api/v2/operations/pending-withdrawal` → `rpc_register_pending_withdrawal`):**
   - Valida referencia bancaria única activa por banco (`DUPLICATE_BANK_REFERENCE`) y efectivo disponible suficiente en caja (`saldo físico - apartados previos >= monto`).
   - Crea la operación con `status = 'pending_cash_delivery'` y `commission_cents = 0`.
   - Asienta partida doble cuadrada: **`INFLOW`** en el banco receptor (`+monto`) y **`CREDIT`** en la cuenta transitoria `CLEARING_PENDING_WITHDRAWALS` (`-monto`). El efectivo físico de caja **no** sale todavía; se visualiza como **Apartado**.
2. **Etapa 2 — Entrega de retiro pendiente (`POST /api/v2/operations/pending-withdrawal/deliver` → `rpc_deliver_pending_withdrawal`):**
   - Exige turno abierto y operador activo (Dueño, Co-Dueño o Cajero con participación activa).
   - Calcula la comisión desde `public.commission_rules`, actualiza la operación a `status = 'completed'` guardando quién y en qué turno entregó el efectivo.
   - Asienta partida doble cuadrada: **`DEBIT`** en `CLEARING_PENDING_WITHDRAWALS` (`+monto`), **`OUTFLOW`** de efectivo en caja (`monto` si la comisión es `deposited`, o `monto - comisión` si es `cash`/`deducted`), **`INFLOW`** de comisión al banco si `deposited`, y **`CREDIT`** en `REV_COMMISSIONS` para que la utilidad aparezca en **Ganancias y reportes** el día de la entrega.

### 21.2 Correcciones Contables Espejo y Aclaraciones Inmutables (`/history` y `/audit`)
- **Corrección con reversión espejo (`POST /api/v2/operations/correction` → `rpc_correct_operation`):** Aplica exclusivamente sobre operaciones completadas/entregadas del turno abierto. En lugar de sobreescribir el registro original, genera una reversión espejo exacta (`REV-*`), una operación de reemplazo (`REP-*`) respetando el `commission_mode` original, y el vínculo inmutable en `public.operation_corrections`.
- **Visualización unificada en `/history` y `/audit`:** `GET /api/v2/operations` oculta los espejos internos `REV-*` y los originales sustituidos para evitar doble conteo en tablas y cortes, encadenando sus snapshots `Antes → Después` directamente sobre la operación vigente para su inspección inmediata en **Auditoría**.
- **Aclaraciones inmutables (`POST /api/v2/operations/clarification` → `rpc_add_operation_clarification`):** Permite anexar notas de aclaración (motivo, detalle y referencia opcional) en `public.operation_clarifications` sin alterar saldos, visibles tanto en el detalle de la operación en **Historial** como en el tablero de **Auditoría**.

---

## 22. Comisiones e Historial de Turnos 100% V2 (Desconexión Total de V1)

Se completó la desconexión total de las últimas dos dependencias legacy de V1 (`/api/commissions` y `/api/shifts`), logrando que toda la interfaz de Cash-Control opere exclusivamente contra PostgreSQL V2:

### 22.1 Tarifario de Comisiones V2 (`/commissions`)
- **APIs V2:** `GET/POST /api/v2/commissions` y `PATCH/DELETE /api/v2/commissions/[id]` respaldadas por `public.commission_rules` y las RPCs `rpc_create_commission_rule`, `rpc_update_commission_rule` y `rpc_delete_commission_rule`.
- **Protección de auditoría y traslapes:**
  - Solo **Dueño titular** y **Co-Dueño (`manager`)** pueden crear, editar, desactivar o eliminar reglas (`OWNER_EXCLUSIVE`).
  - Se impide el traslape de rangos entre reglas activas del mismo tipo de operación (`COMMISSION_RANGE_OVERLAP`).
  - Si una regla ya fue aplicada en al menos una operación (`operations.commission_snapshot->>'rule_id'`), queda **prohibido modificar sus montos o eliminarla** (`RULE_HAS_HISTORY`); solo puede desactivarse o reemplazarse atómicamente mediante una nueva versión.
  - Los rangos abiertos ("en adelante", `maxAmountCents = null`) se almacenan con techo centinela (`999999999999`) para compatibilidad directa con el motor de cálculo SQL.

### 22.2 Historial y Gestión de Turnos 100% V2 (`/shifts`)
- **`GET /api/v2/shifts`:** Consulta directamente `public.shifts` junto con `shift_participants`, `cut_audited_shifts`, `cuts`, `cut_cash_counts` y `bank_audits` para reconstruir tanto el turno abierto como el historial de turnos cerrados y sus resultados de corte.
- Se eliminaron todos los fallbacks legacy `POST/PATCH /api/shifts` y `/api/shifts/[id]/participants` en `ShiftContext` y `ShiftsPage`.

---

## 23. Seguridad Global de Sesiones, Blindaje de Cortes y Barra Financiera V2

### 23.1 Protección Global de Sesiones en 3 Capas (`AppSessionGuard` + `v2Client`)
Toda pantalla operativa o administrativa alojada bajo `src/app/(app)/` hereda automáticamente las tres capas de seguridad desde `src/app/(app)/layout.tsx` sin requerir validaciones repetidas en cada módulo nuevo:

1. **Capa 1 — Guard global en layout (`AppSessionGuard`):**
   - Antes de renderizar `<AppShell>` en cualquier ruta protegida, valida la sesión web del negocio (`GET /api/v2/auth/session`) y la sesión del operador activo.
   - Impide que pantallas sin sesión válida muestren saldos en `$0.00` o permanezcan abiertas hasta entrar al Dashboard; redirige automáticamente a `/workstation` (con aviso explícito cuando el motivo es expiración).
2. **Capa 2 — Detección automática de expiración (24 h web / 16 h terminal):**
   - `GET /api/v2/auth/session` expone `expiresAt` exacto de la cookie `HttpOnly` (`cash_control_owner_session`, vigencia fija de 24 horas).
   - `AppSessionGuard` programa un temporizador exacto al `expiresAt` y revalida la sesión al volver a enfocar la pestaña (`focus` / `visibilitychange`).
   - `v2Client` centraliza un interceptor `v2Fetch` sobre todas las peticiones `/api/v2/*`:
     - Si el servidor responde `401` con `UNAUTHORIZED` → limpia el estado local y redirige de inmediato a `/workstation?reason=session_expired`.
     - Si el servidor responde `401` con `OPERATIONAL_SESSION_EXPIRED`, `OPERATIONAL_SESSION_REVOKED` o `AUTH_REQUIRED` → solicita reingresar el PIN de 4 dígitos mediante el bloqueo en pantalla y renueva el token operativo (16 h) sin cerrar el turno ni descartar el trabajo en curso.
3. **Capa 3 — Bloqueo suave por inactividad (30 minutos con PIN):**
   - Tras **30 minutos continuos sin interacción** (mouse, teclado, toque o rueda, incluyendo suspensión del equipo verificada al regresar a la pestaña), `AppSessionGuard` superpone una pantalla de bloqueo que exige el **PIN de 4 dígitos** del operador actual (validado contra PostgreSQL V2) o permite cambiar de usuario en `/workstation`.
   - El bloqueo por inactividad **nunca cierra el turno abierto ni borra formularios/cortes en progreso**.
4. **Regla para módulos nuevos:**
   - Cualquier página nueva creada dentro de `src/app/(app)/` queda cubierta automáticamente por las 3 capas.
   - Todo Route Handler nuevo bajo `src/app/api/v2/` debe validar `getAuthenticatedOwner(request)` (retornando `401` + `code: "UNAUTHORIZED"` si falta o venció) y consumirse a través de `v2Client`.

### 23.2 Reglas de Integridad y Consistencia en Corte de Caja (`/cash-closing`)
- **Fuente única de saldo esperado (`balancesAreCurrent: true`):** El saldo en sistema mostrado en el corte de caja toma directamente `treasury_resources.current_balance_cents` (evitando el doble conteo de operaciones del turno actual) y reconstruye hacia atrás los saldos iniciales para el desglose y línea de tiempo.
- **Tolerancia a saldos bancarios negativos en sistema:** Dado que `public.treasury_resources` permite saldo negativo en `bank_account` (sobregiro/desfase operativo), tanto `validateShiftOpening()` como el cierre del corte permiten **saldos bancarios negativos en sistema**; la restricción `>= $0.00` aplica exclusivamente a efectivo físico, apartados y montos capturados.
- **Retroalimentación garantizada ante errores:** El modal de confirmación permanece abierto con estado de carga hasta recibir respuesta de `POST /api/v2/shift/cut`; cualquier error descriptivo (permisos, datos faltantes, validación o base de datos) se muestra dentro del propio modal, junto al botón del Paso 3 y en el encabezado (usando `scrollIntoView` dentro del contenedor `<main>`).
- **Cierre explícito del turno:** `POST /api/v2/shift/cut` registra `closed_by_member_id` al cerrar `public.shifts` y devuelve `500` (`SHIFT_CLOSE_FAILED`) con el folio del corte si fallara la actualización administrativa del turno, evitando fallos silenciosos.

### 23.3 Escalabilidad de la Barra Financiera Superior (`GlobalFinancialStatus`)
- En escritorio (`>= 760px`), las tarjetas principales (**Disponible total**, **Caja disponible** y **Apartado**) permanecen **fijas a la izquierda**, mientras que las cuentas bancarias activas (10 o más) ocupan un carrusel horizontal independiente con flechas `‹` / `›` y desplazamiento con rueda del mouse.
- En pantallas angostas (`< 760px`), el popover **Resumen financiero** agrupa las cuentas bancarias en una lista vertical con scroll interno (`max-h-64 overflow-y-auto`).

---

## 24. Módulo "Otros" — Ingresos y Egresos Directos Sin Comisión (`/other-movements`)

Permite a operadores activos durante un turno abierto (Dueño titular, Co-Dueño o Cajero con participación activa) registrar ingresos o egresos directos en cuentas bancarias o caja física que **no corresponden a depósitos/retiros con comisión** (por ejemplo, cobro con tarjeta de una compra en el negocio que cae a una cuenta bancaria, pagos a proveedor o ajustes operativos), asegurando que las cuentas cuadren en el corte de caja sin distorsionar las utilidades por comisiones.

### 24.1 Reglas Contables y Cero Impacto en Ganancias
- **Migración:** `supabase/migrations/20261220234500_v2_other_movements.sql`.
- **Tipo de póliza:** `journal_entry_type = 'other_movement'`, validado por `fn_validate_other_movement_journal(uuid)` desde el trigger `fn_trigger_validate_journal_balance()`.
- **Cuenta puente neutral:** `CLEARING_OTHER_MOVEMENTS` (`type = 'clearing_control'` en `public.chart_of_accounts`).
  - **Ingreso (`direction = 'income'`):** `INFLOW` en la cuenta elegida (`+monto`) + `CREDIT` en `CLEARING_OTHER_MOVEMENTS` (`-monto`). Solo suma al saldo real de la cuenta; **no infla "Ganancias por comisiones"** en `/reports`.
  - **Egreso (`direction = 'expense'`):** `OUTFLOW` en la cuenta elegida (`-monto`) + `DEBIT` en `CLEARING_OTHER_MOVEMENTS` (`+monto`). Solo resta del saldo real de la cuenta; **no descuenta "Ganancias por comisiones" ni "Gastos operativos"** en `/reports`.
  - Si la cuenta afectada es caja física (`cash_drawer`), un egreso exige efectivo disponible suficiente (`saldo físico - retiros apartados >= monto`).

### 24.2 Registro, Edición Espejo y Reversión Inmutable
- **Tabla:** `public.other_movements` (con `folio`, `direction`, `resource_id`, `amount_cents`, `reason`, `reference`, `status` (`active` | `edited` | `reversed`), vínculos `replaces_movement_id` / `replaced_by_movement_id` y metadatos de auditoría).
- **APIs V2:** `GET/POST /api/v2/other-movements`, `PATCH /api/v2/other-movements/[id]` y `POST /api/v2/other-movements/[id]/reverse`, protegidas por `getAuthenticatedOwner()` + sesión operativa.
- **RPCs atómicas (`SECURITY DEFINER`):**
  1. `rpc_register_other_movement`: registra el movimiento y su póliza cuadrada en el turno abierto.
  2. `rpc_reverse_other_movement`: solo durante el turno abierto del movimiento; genera asiento espejo exacto (`source_entity = 'other_movement_reversals'`), restaura el saldo y marca `status = 'reversed'` con `reversal_reason` obligatorio.
  3. `rpc_edit_other_movement`: solo durante el turno abierto; atómicamente revierte con espejo el movimiento original (`status = 'edited'`) y crea el reemplazo vigente (`replaces_movement_id`, `is_edited = true`, `edit_reason` obligatorio), conservando la trazabilidad `Antes → Después`.

### 24.3 Integración en Navegación, Historial y Auditoría Bancaria
- **Menú lateral:** Ubicado en `Operación` justo debajo de **Retiros** (`Otros`, ruta `/other-movements`, visible para `owner` y `employee`).
- **Historial (`/history`):** Los registros vigentes y revertidos de `Otros` aparecen integrados junto con depósitos y retiros con etiquetas `Otro · Ingreso` / `Otro · Egreso`, búsqueda por folio/referencia/concepto/cuenta y nuevos filtros en `HistoryFilters` (`Otros (todos)`, `Otros · Ingresos`, `Otros · Egresos` y estados `Completados` / `Cancelados / Revertidos`).
- **Auditoría bancaria y Corte de caja (`/cash-closing`):** `GET /api/v2/shift/bank-movements` enriquece los movimientos de `other_movements` (y sus reversiones espejo) con su folio `OTR-*`, referencia bancaria, concepto y tipo `other_income` / `other_expense`, mostrando el filtro `Otros` en la auditoría de cada banco, persistiendo su categoría como `other` en `bank_audit_items` e integrándose en `buildCashClosingStory` para la reconstrucción exacta de saldos y línea de tiempo sin tocar comisiones.

---

## 25. Comprobantes y Tickets PDF al Vuelo para Retiros (`/receipts`, `/withdrawals`, `/history`)

- **Cero almacenamiento de tickets en BD:** Ningún ticket individual ni archivo PDF se almacena en PostgreSQL ni en storage externo. Cada ticket se genera dinámicamente en el navegador (`jsPDF` vectorial en `src/lib/receiptPdf.ts`) combinando los datos vigentes del retiro en `public.operations` y la plantilla configurada del negocio.
- **Persistencia exclusiva de la plantilla por negocio (`public.business_receipt_settings`):**
  - Migración: `supabase/migrations/20261221013500_v2_receipt_settings.sql` con RLS por `business_id`.
  - APIs V2: `GET /api/v2/receipts/settings` y `PUT /api/v2/receipts/settings`, consumidas por `ReceiptPreferencesContext` y `/receipts` (`ReceiptsSettingsPage`, enfocada únicamente en Retiros).
  - Guarda identidad comercial (nombre, teléfono, dirección), formato (`58mm`, `80mm`, `digital`), copias (`1` a `5`), apertura automática tras registrar/entregar, visibilidad de campos y mensajes.
- **Alcance exclusivo en Retiros (PDF en nueva pestaña listo para imprimir, sin PNG):**
  - **Flujo unificado con modal de confirmación (`OperationConfirmModal`):** Tanto **Depósitos** (`/deposits`) como **Retiros** y **Retiros pendientes** (`/withdrawals`) presentan un formulario limpio de ancho cómodo (sin tarjeta lateral de resumen) con barra compacta de cálculo en vivo y botón de envío; al pulsarlo se abre el modal de confirmación con resumen visual y dos acciones.
  - **Nuevo retiro (`/withdrawals`):** El modal ofrece **`Cancelar`** y **`Confirmar y generar PDF`**; pre-abre la pestaña de forma síncrona al clic, guarda primero en PostgreSQL V2 y, si tiene éxito, carga el PDF vectorial del ticket en esa pestaña listo para imprimir (cerrándola automáticamente si ocurriera un error). También mantiene barra rápida para reabrir el PDF del último retiro.
  - **Entrega de retiro pendiente (`/pending-withdrawals` y `/history`):** Al confirmar entrega (`Confirmar y generar PDF`), guarda la entrega y abre el ticket PDF directamente en una nueva pestaña.
  - **Historial (`/history`):** Cualquier retiro activo/entregado cuenta con acción **`Generar ticket (PDF)`** en la fila y en su modal de detalle para abrir el PDF directamente en una nueva pestaña; además, al guardar una **corrección** de un retiro, abre automáticamente el ticket PDF actualizado en una nueva pestaña con la nueva información y el indicador de operación corregida.

---

## 26. Folios Consecutivos Unificados, Historial por Turno y Preferencias Persistentes

### 26.1 Numeración Consecutiva Atómica de 6 Dígitos en Todo el Sistema
- **Migraciones:** `20261221113000_v2_consecutive_folios.sql` y `20261221121500_v2_unified_system_folios.sql`.
- **Mecanismo atómico:** Tabla `public.business_folio_counters(business_id, scope, last_number)` operada vía `public.fn_next_business_folio(p_business_id, p_scope)` (`SECURITY DEFINER`, `INSERT ... ON CONFLICT DO UPDATE RETURNING`) e invocada por 6 triggers `BEFORE INSERT`:
  - **Turnos (`public.shifts`):** `TUR-000001`
  - **Depósitos (`public.operations`, `deposit`):** `DEP-000001` (respeta `deposit_prefix` y `folio_length` de `business_general_settings`)
  - **Retiros (`public.operations`, `withdrawal`):** `RET-000001` (respeta `withdrawal_prefix` y `folio_length`)
  - **Otros (`public.other_movements`):** `OTR-000001` (respeta `other_prefix` y `folio_length`)
  - **Fondos del negocio (`public.administrative_movements`):** `ADM-000001` (y `CAP-000001` para saldos iniciales al crear cuenta bancaria)
  - **Cortes de caja (`public.cuts`):** `COR-000001`
  - **Incidencias (`public.incidences`):** `INC-000001`
- **Separación estricta entre Folio interno y Referencia bancaria:**
  - En `public.operations`, `folio` almacena siempre el folio interno consecutivo (`DEP-000001` / `RET-000001`), mientras que `bank_folio` conserva exclusivamente la referencia bancaria capturada del cliente (visible por separado en Historial, Detalle, Corrección, Auditoría bancaria y Ticket PDF).

### 26.2 Filtro por Turno en Historial y Otros + Fondos del Negocio en Historial
- Tanto `/history` como `/other-movements` abren por defecto filtrados en **`Turno actual`** cuando existe un turno abierto, con selector para consultar **`Todos los turnos`** o cualquier turno cerrado reciente (expuesto en `GET /api/v2/operations`, `GET /api/v2/other-movements` y `GET /api/v2/operations/administrative` mediante `shiftId`).
- `/history` integra en una sola línea cronológica: **Depósitos**, **Retiros**, **Otros** (ingresos y egresos) y **Fondos del negocio** (`administrative_movements`: fondeos, gastos operativos, traslados internos, aportaciones y retiros del dueño), con filtros propios y modal de detalle dedicado.

### 26.3 Preferencias Persistentes de Alertas y Configuración General
- **Migración:** `20261221103000_v2_business_preferences.sql` (`public.business_alert_settings` y `public.business_general_settings` con RLS por `business_id`).
- **APIs V2:** `GET/PUT /api/v2/alerts/settings` y `GET/PUT /api/v2/settings`, ejecutadas mediante `withAuthenticatedDbClient(ownerSession.ownerUserId, ...)` para garantizar aislamiento RLS por negocio.
- **Bootstrap de despliegue en Supabase Cloud:** `20261025160000_v2_bootstrap_roles.sql` asegura de forma idempotente la existencia del rol `cash_control_app` (`NOLOGIN`) antes de las migraciones que ejecutan `GRANT ... TO cash_control_app`.









