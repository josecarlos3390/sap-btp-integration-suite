# Análisis de conexiones del iFlow `solicitudTransfSAPB1`

> Propósito: documentar detalladamente cómo están conectados los nodos del iFlow para replicar correctamente el patrón en futuros desarrollos y evitar nodos o conexiones huérfanas.

---

## 1. Estructura general del archivo `.iflw`

El iFlow es un archivo BPMN 2.0 con las siguientes secciones principales:

| Sección | Descripción |
|---------|-------------|
| `<bpmn2:collaboration>` | Define los participantes (Sender/Receiver externos) y los **Message Flows** que conectan tareas con sistemas externos. |
| `<bpmn2:process id="Process_1">` | Proceso principal: lectura de JMS, login, llamadas HTTP, DataStore de éxito. |
| `<bpmn2:process id="Process_24255">` | Local Integration Process `ManejoDeError`: router, mails, DataStore de error, cola JMS de error. |
| `<bpmndi:BPMNDiagram>` | Sección gráfica: coordenadas y edges visuales (no afecta ejecución, pero debe coincidir con la lógica). |

---

## 2. Participantes externos (`<bpmn2:participant>`)

| ID | Nombre | Tipo | ¿Conectado? | Uso |
|----|--------|------|-------------|-----|
| `Participant_1` | Sender | EndpointSender | ✅ Sí | JMS sender `Q_PurchaseRequests` |
| `Participant_2` | Receiver | EndpointRecevier | ❌ **NO** | **Participante huérfano** — no tiene Message Flow |
| `Participant_12` | LoginSL | EndpointRecevier | ✅ Sí | HTTP POST Login |
| `Participant_23` | InventoryTransferRequests | EndpointRecevier | ✅ Sí | HTTP GET InventoryTransferRequests |
| `Participant_30` | Receiver1 | EndpointRecevier | ✅ Sí | HTTP POST de prueba (httpbin.org/status/500) |
| `Participant_24300` | ErrorQueueReceiver | EndpointRecevier | ✅ Sí | JMS receiver `Q_PurchaseRequests_Error` |
| `Participant_24306` | Receiver2 | EndpointRecevier | ✅ Sí | SMTP mail primer error |
| `Participant_24308` | Receiver3 | EndpointRecevier | ✅ Sí | SMTP mail revisión manual |

### ⚠️ Hallazgo: participante huérfano

`Participant_2` (nombre `Receiver`) está declarado en la colaboración pero **no es referenciado por ningún `<bpmn2:messageFlow>`**. Esto no impide el deploy, pero:

- Genera ruido visual en el diagrama.
- Puede confundir al leer el archivo.
- En flujos futuros se debe eliminar o conectar a una tarea real.

---

## 3. Message Flows (`<bpmn2:messageFlow>`)

Conectan las tareas de servicio (`serviceTask` o `sendTask`) con los participantes externos.

| Message Flow | Origen (tarea) | Destino (sistema) | Protocolo | Notas |
|--------------|----------------|-------------------|-----------|-------|
| `MessageFlow_25` | `Participant_1` → `StartEvent_2` | Sender → Process | JMS | Mensaje de entrada desde `Q_PurchaseRequests` |
| `MessageFlow_14` | `ServiceTask_9` | `Participant_12` | HTTP | Login POST |
| `MessageFlow_24` | `ServiceTask_20` | `Participant_23` | HTTP | GET `InventoryTransferRequests` |
| `MessageFlow_31` | `ServiceTask_28` | `Participant_30` | HTTP | POST a endpoint de prueba (actualmente httpbin.org/status/500) |
| `MessageFlow_3` | `ServiceTask_24300` | `Participant_24300` | JMS | Envía a `Q_PurchaseRequests_Error` |
| `MessageFlow_24307` | `ServiceTask_24304` | `Participant_24306` | Mail | `MailPrimerError` |
| `MessageFlow_24312` | `ServiceTask_24310` | `Participant_24308` | Mail | `MailRevisionManual` |

> **Regla clave:** cada tarea que envía/recibe de un sistema externo debe tener **un y solo un** Message Flow que la conecte con un `<bpmn2:participant>`. Si sobran participantes, son huérfanos.

---

## 4. Proceso principal `Process_1` — "Solicitud de Traspaso"

### 4.1 Nodos

| ID | Nombre | Tipo | Script/Config |
|----|--------|------|---------------|
| `StartEvent_2` | Start | Message Start Event | Entrada JMS |
| `CallActivity_15` | Script: Extract Fields & Build Login | Groovy Script | `script2.groovy` |
| `ServiceTask_9` | Request-Reply: Login | ExternalCall / HTTP | POST Login |
| `CallActivity_17` | Script: Extract Cookie | Groovy Script | `script3.groovy` |
| `CallActivity_18` | Content Modifier 2 | Content Modifier | Setea `Cookie` y `x-api-key` |
| `ServiceTask_20` | Request Reply: InventoryTransferRequests | ExternalCall / HTTP | GET InventoryTransferRequests |
| `CallActivity_26` | Script: Transformar JSON | Groovy Script | `script4.groovy` |
| `ServiceTask_28` | Request Reply 1 | ExternalCall / HTTP | POST a httpbin.org/status/500 (prueba) |
| `CallActivity_32` | Groovy Script 1 | Groovy Script | `script5.groovy` |
| `CallActivity_34` | Write 1 | DataStore Write | `ControlSolicitudesCompra` |
| `EndEvent_2` | End | End Event | — |

### 4.2 Exception Subprocess `SubProcess_37`

| ID | Nombre | Tipo | Script/Config |
|----|--------|------|---------------|
| `StartEvent_38` | Error Start 1 | Error Start Event | Captura cualquier excepción |
| `CallActivity_24280` | Call ManejoDeError | Process Call | Llama `Process_24255` |
| `CallActivity_24283` | Mark exception handled | Groovy Script | `script10.groovy` |
| `EndEvent_24292` | Message End 1 | Message End | Termina limpio sin error |

### 4.3 Sequence Flows del proceso principal

```
StartEvent_2
  └── SequenceFlow_3
        └── CallActivity_15 (script2)
              └── SequenceFlow_15_9
                    └── ServiceTask_9 (Login HTTP)
                          └── SequenceFlow_10
                                └── CallActivity_17 (script3)
                                      └── SequenceFlow_19
                                            └── CallActivity_18 (Content Modifier)
                                                  └── SequenceFlow_21
                                                        └── ServiceTask_20 (GET InventoryTransferRequests)
                                                              └── SequenceFlow_27
                                                                    └── CallActivity_26 (script4)
                                                                          └── SequenceFlow_29
                                                                                └── ServiceTask_28 (POST prueba)
                                                                                      └── SequenceFlow_33
                                                                                            └── CallActivity_32 (script5)
                                                                                                  └── SequenceFlow_35
                                                                                                        └── CallActivity_34 (DataStore éxito)
                                                                                                              └── SequenceFlow_36
                                                                                                                    └── EndEvent_2
```

### 4.4 Sequence Flows del Exception Subprocess

```
StartEvent_38
  └── SequenceFlow_24274
        └── CallActivity_24280 (Call ManejoDeError)
              └── SequenceFlow_24291
                    └── CallActivity_24283 (script10)
                          └── SequenceFlow_24294
                                └── EndEvent_24292 (Message End)
```

---

## 5. Local Integration Process `Process_24255` — "ManejoDeError"

### 5.1 Nodos

| ID | Nombre | Tipo | Script/Config |
|----|--------|------|---------------|
| `StartEvent_24256` | Start Error | Start Event | Inicio del Local Process |
| `CallActivity_24300` | Restore Original Payload | Groovy Script | `script7.groovy` |
| `ExclusiveGateway_24260` | Router: max retries? | Exclusive Gateway | Condición `propShouldStopRetrying = 'true'` |
| `ServiceTask_24304` | MailPrimerError | Send / Mail | Mail primer fallo |
| `EndEvent_24293` | Error End Retry | Error End | Fuerza reintento de JMS |
| `CallActivity_24281` | Script: armar info de error | Groovy Script | `script6.groovy` |
| `CallActivity_24314` | Escribe error en DataStore | DataStore Write | `ControlSolicitudesCompraError` |
| `CallActivity_24301` | Delete Retry Counter | Groovy Script | `script8.groovy` |
| `ServiceTask_24300` | JMS Error Queue | Send / JMS | Envía a `Q_PurchaseRequests_Error` |
| `ServiceTask_24310` | MailRevisionManual | Send / Mail | Mail revisión manual |
| `EndEvent_24257` | End 2 | End Event | Termina limpio |

> **Nota de IDs:** `CallActivity_24300` (script de restore) y `ServiceTask_24300` (JMS Error Queue) comparten el sufijo numérico `24300`. Aunque los IDs completos son distintos (prefijo diferente), esto es confuso al leer el XML. En flujos futuros conviene asignar IDs más descriptivos o al menos evitar colisiones numéricas.

### 5.2 Sequence Flows del Local Process

```
StartEvent_24256
  └── SequenceFlow_24258
        └── CallActivity_24300 (Restore Original Payload)
              └── SequenceFlow_24301
                    └── ExclusiveGateway_24260 (Router)
                          ├── [default] SequenceFlow_24261  →  ServiceTask_24304 (MailPrimerError)
                          │                                        └── SequenceFlow_24305
                          │                                              └── EndEvent_24293 (Error End → reintenta)
                          │
                          └── [condición: propShouldStopRetrying = 'true'] SequenceFlow_24262
                                                                         └── CallActivity_24281 (script6)
                                                                               └── SequenceFlow_24282
                                                                                     └── CallActivity_24314 (DataStore error)
                                                                                           └── SequenceFlow_24315
                                                                                                 └── CallActivity_24301 (Delete counter)
                                                                                                       └── SequenceFlow_24302
                                                                                                             └── ServiceTask_24300 (JMS Error Queue)
                                                                                                                   └── SequenceFlow_24311
                                                                                                                         └── ServiceTask_24310 (MailRevisionManual)
                                                                                                                               └── SequenceFlow_24303
                                                                                                                                     └── EndEvent_24257 (End limpio)
```

### 5.3 Router: reglas de conexión

- **Default flow:** `SequenceFlow_24261` (retry) — no tiene condición, es el `default` del gateway.
- **Conditional flow:** `SequenceFlow_24262` (DLQ) — condición NonXML:
  ```
  ${property.propShouldStopRetrying} = 'true'
  ```
  > Importante: en CPI NonXML se usa `=`, **no** `==`. Usar `==` provoca fallo de deploy.

---

## 6. Diagrama completo de conexiones (texto)

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                              COLLABORATION / MESSAGE FLOWS                                  │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                             │
│   [Participant_1] Sender (JMS Q_PurchaseRequests)                                           │
│           │                                                                                 │
│           ▼ MessageFlow_25                                                                  │
│   ┌─────────────────────────────────────────────────────────────────────────────────────┐   │
│   │                              Process_1: Solicitud de Traspaso                        │   │
│   │                                                                                      │   │
│   │  StartEvent_2 ──► CallActivity_15 ──► ServiceTask_9 ──► CallActivity_17            │   │
│   │      (script2)          (Login HTTP)       (script3)                               │   │
│   │                                                                                      │   │
│   │  CallActivity_18 ──► ServiceTask_20 ──► CallActivity_26 ──► ServiceTask_28         │   │
│   │  (Content Modif.)    (GET Inv.Transf.)    (script4)       (POST prueba)            │   │
│   │                                                                                      │   │
│   │  CallActivity_32 ──► CallActivity_34 ──► EndEvent_2                                │   │
│   │     (script5)       (DataStore éxito)                                              │   │
│   │                                                                                      │   │
│   │  Exception SubProcess SubProcess_37                                                │   │
│   │    StartEvent_38 ──► CallActivity_24280 ──► CallActivity_24283 ──► EndEvent_24292  │   │
│   │              (Call ManejoDeError)     (script10)      (Message End)                │   │
│   └─────────────────────────────────────────────────────────────────────────────────────┘   │
│                                                                                             │
│   ServiceTask_9 ──MessageFlow_14──► [Participant_12] LoginSL                                │
│   ServiceTask_20 ──MessageFlow_24──► [Participant_23] InventoryTransferRequests             │
│   ServiceTask_28 ──MessageFlow_31──► [Participant_30] Receiver1 (httpbin)                   │
│                                                                                             │
│   ┌─────────────────────────────────────────────────────────────────────────────────────┐   │
│   │                         Process_24255: ManejoDeError                               │   │
│   │                                                                                      │   │
│   │  StartEvent_24256 ──► CallActivity_24300 ──► ExclusiveGateway_24260                │   │
│   │                       (Restore payload)         (Router)                           │   │
│   │                                                                                      │   │
│   │  [default] ──► ServiceTask_24304 ──► EndEvent_24293                                │   │
│   │              (MailPrimerError)      (Error End → retry)                            │   │
│   │                                                                                      │   │
│   │  [propShouldStopRetrying='true'] ──► CallActivity_24281 ──► CallActivity_24314     │   │
│   │                                    (script6)          (DataStore error)            │   │
│   │                                                                                      │   │
│   │  CallActivity_24301 ──► ServiceTask_24300 ──► ServiceTask_24310 ──► EndEvent_24257 │   │
│   │  (Delete counter)     (JMS Error Queue)   (MailRevisionManual)    (End limpio)     │   │
│   └─────────────────────────────────────────────────────────────────────────────────────┘   │
│                                                                                             │
│   ServiceTask_24300 ──MessageFlow_3──► [Participant_24300] ErrorQueueReceiver               │
│   ServiceTask_24304 ──MessageFlow_24307──► [Participant_24306] Receiver2 (SMTP)             │
│   ServiceTask_24310 ──MessageFlow_24312──► [Participant_24308] Receiver3 (SMTP)             │
│                                                                                             │
│   ⚠️ [Participant_2] Receiver NO TIENE Message Flow (huérfano)                              │
│                                                                                             │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Reglas y patrones para futuros iFlows

### 7.1 Reglas de conexión de nodos BPMN

1. **Cada nodo intermedio debe tener al menos:**
   - Un `<bpmn2:incoming>` (excepto Start Events).
   - Un `<bpmn2:outgoing>` (excepto End Events).

2. **Cada `<bpmn2:sequenceFlow>` debe tener:**
   - `sourceRef` que apunte a un nodo existente.
   - `targetRef` que apunte a un nodo existente.
   - No debe apuntar a sí mismo.

3. **Gateways exclusivos (`ExclusiveGateway`):**
   - Deben tener **un solo flujo default** (`default="SequenceFlow_X"`).
   - Los demás flujos deben tener `<bpmn2:conditionExpression>`.
   - En CPI, condiciones NonXML usan `=`, no `==`.
   - Ejemplo correcto:
     ```xml
     <bpmn2:conditionExpression xsi:type="bpmn2:tFormalExpression">
       ${property.propShouldStopRetrying} = 'true'
     </bpmn2:conditionExpression>
     ```

4. **Exception Subprocess:**
   - Debe tener un `Error Start Event`.
   - Si se quiere reintentar, terminar en un `Error End Event`.
   - Si se quiere terminar limpio, usar `Message End` y setear:
     ```groovy
     message.setProperty("SAP_MarkMessageAsFailed", "false")
     message.setProperty("CamelExceptionHandled", true)
     ```

5. **Local Integration Process (Process Call):**
   - Se invoca desde el proceso principal con un `callActivity`.
   - Debe tener su propio `startEvent` y al menos un `endEvent`.
   - Las decisiones de reintento **deben vivir dentro del Local Process**, no en el Exception Subprocess.

### 7.2 Reglas de Message Flows

1. **Cada participante externo (`participant`) debe estar conectado** por al menos un `messageFlow`:
   - Si es **Sender**: el `messageFlow` debe tener como `targetRef` un `StartEvent` del proceso.
   - Si es **Receiver**: el `messageFlow` debe tener como `sourceRef` un `serviceTask`/`sendTask`.

2. **Participantes huérfanos** (como `Participant_2`) no rompen el deploy, pero deben eliminarse para mantener limpio el modelo.

3. **Cada tarea de envío** (Mail, JMS, HTTP, etc.) debe tener:
   - Un `messageFlow` que la conecte con su `participant` receptor.
   - Configuración del adapter en las extensiones del `messageFlow` o en el `participant`.

### 7.3 Sincronización lógica vs visual

- La sección `<bpmndi:BPMNDiagram>` es solo gráfica, pero debe coincidir con la lógica:
  - Cada `<bpmndi:BPMNEdge>` debe referenciar un `SequenceFlow` o `MessageFlow` existente.
  - Cada `<bpmndi:BPMNShape>` debe referenciar un nodo existente.
- Desajustes entre lógica y diagrama no siempre fallan en deploy, pero dificultan el mantenimiento.

---

## 8. Checklist para validar conexiones antes de deploy

- [ ] Todos los Start Events tienen solo `<outgoing>`.
- [ ] Todos los End Events tienen solo `<incoming>`.
- [ ] Todos los nodos intermedios tienen al menos un `<incoming>` y un `<outgoing>`.
- [ ] Todos los `sequenceFlow` tienen `sourceRef` y `targetRef` válidos.
- [ ] Todos los `participant` definidos están referenciados por al menos un `messageFlow`.
- [ ] Todos los `serviceTask`/`sendTask` que envían a sistemas externos tienen su `messageFlow`.
- [ ] El gateway tiene un solo `default` y los demás flujos tienen condición.
- [ ] Las condiciones NonXML usan `=`, no `==`.
- [ ] El Exception Subprocess termina en el tipo de end event correcto (`Error End` para reintentar, `Message End` para terminar limpio).
- [ ] No hay IDs duplicados o confusos (ej. `CallActivity_24300` vs `ServiceTask_24300`).

---

## 9. Acciones recomendadas para este iFlow

1. **Eliminar `Participant_2` (Receiver)** del XML si no se usará, para eliminar el participante huérfano.
2. **Renombrar o reasignar IDs** para evitar que `CallActivity_24300` y `ServiceTask_24300` compartan el mismo sufijo numérico.
3. **Verificar** que el endpoint de prueba `https://httpbin.org/status/500` en `ServiceTask_28` sea intencional; para producción debe apuntar al endpoint real de SAP B1.
4. **Validar** que el `messageId` del DataStore de error (`${property.propDocEntry}`) no sobrescriba entradas útiles si el mismo `docEntry` falla más de una vez.

---

## 10. Resumen de scripts y su ubicación en el flujo

| Script | Nodo | Proceso | Responsabilidad |
|--------|------|---------|-----------------|
| `script2.groovy` | `CallActivity_15` | `Process_1` | Extrae campos, calcula reintentos, setea `propShouldStopRetrying`, genera payload de login. |
| `script3.groovy` | `CallActivity_17` | `Process_1` | Extrae cookie de sesión del login. |
| `script4.groovy` | `CallActivity_26` | `Process_1` | Transforma JSON. |
| `script5.groovy` | `CallActivity_32` | `Process_1` | Prepara payload final. |
| `script6.groovy` | `CallActivity_24281` | `Process_24255` | Arma JSON de error para DataStore y cola. |
| `script7.groovy` | `CallActivity_24300` | `Process_24255` | Restaura payload original y captura mensaje de error. |
| `script8.groovy` | `CallActivity_24301` | `Process_24255` | Limpia contador y marca excepción como manejada. |
| `script10.groovy` | `CallActivity_24283` | `SubProcess_37` | Marca excepción como manejada antes del `Message End`. |
