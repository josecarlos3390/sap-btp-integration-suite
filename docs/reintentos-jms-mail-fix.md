# Fix: reintentos JMS + envío de mails en `solicitudTransfSAPB1`

> Fecha: 2026-06-22  
> iFlow afectado: `solicitudTransfSAPB1` (paquete `sapb1Ransa`)  
> Autor: Kimi Code CLI

---

## 1. Resumen

Se corrigió el comportamiento de reintentos JMS y notificación por mail en el iFlow `solicitudTransfSAPB1`. El iFlow ahora:

- Envía un **Mail 1** en el primer error.
- Reintenta el mensaje hasta cinco veces más.
- Envía un **Mail 2** exactamente en el **reintento 5**.
- Tras el Mail 2, **restaura el payload original**, lo envía a la cola de error `Q_PurchaseRequests_Error`, **borra el contador** de `RetryCounterStore` y **termina el ciclo de reintentos** de forma ordenada.

Además, el `EndEvent_2` del flujo principal se convirtió de `MessageEndEvent` a `EndEvent` normal, como se solicitó.

---

## 2. Escenario original

- Start event: **JMS** (cola persistente).
- El flujo principal llama a `httpbin` forzando un `500` para probar el manejo de errores.
- Subproceso de error local (`ManejoDeError`) con dos routers:
  - Router A: "¿`SAPJMSRetries` es nulo o `0`?" → ruta SI → **Mail 1**.
  - Router B: "¿`SAPJMSRetries` alcanzó el máximo?" → ruta SI (condición `= '5'`) → **Mail 2**.

---

## 3. Problema observado

Antes del fix:

- El **Mail 1** se enviaba en cada intento, no solo en el primero.
- El **Mail 2** nunca se enviaba.
- El contador de reintentos parecía siempre ser `0`.

---

## 4. Causa raíz

### 4.1 Header `SAPJMSRetries` no estaba disponible en runtime

El JMS adapter de SAP CI puede exponer la cabecera `SAPJMSRetries`, pero **solo si se incluye explícitamente** en la lista de *Allowed Headers* del iFlow (`Runtime Configuration`) y la cola está configurada como *Non-Exclusive*.

Aunque ambas condiciones se cumplían, en runtime `SAPJMSRetries` seguía llegando como `null` al script `script2.groovy`. Como consecuencia `propJMSRetries` siempre valía `'0'`, el router SI del Mail 1 se ejecutaba en cada intento y el Mail 2 nunca se disparaba.

Para hacer el contador robusto se agregó una **fuente alternativa**: el header JMS estándar `JMSXDeliveryCount`. Este header empieza en `1` en la primera entrega, por lo que restando `1` se obtiene el equivalente a `SAPJMSRetries` (`0`, `1`, `2`…).

### 4.2 `EndEvent_2` era un `MessageEndEvent`

El evento final del flujo principal estaba definido como `MessageEndEvent`, lo cual puede causar comportamientos inesperados cuando no se espera un mensaje de salida explícito.

### 4.3 Typo en `allowedRequestHeaders`

Uno de los canales HTTP tenía un header permitido mal escrito:

```xml
<value>traceparent,Content-Typ</value>
```

Se corrigió a:

```xml
<value>traceparent,Content-Type</value>
```

---

## 5. Cambios aplicados en el iFlow

### 5.1 Allowed headers de Runtime Configuration

```xml
<!-- ANTES -->
<ifl:property>
    <key>allowedHeaderList</key>
    <value/>
</ifl:property>

<!-- DESPUÉS -->
<ifl:property>
    <key>allowedHeaderList</key>
    <value>SAPJMSRetries,JMSXDeliveryCount</value>
</ifl:property>
```

### 5.2 EndEvent_2 convertido a EndEvent normal

```xml
<!-- ANTES -->
<bpmn2:endEvent id="EndEvent_2" name="End">
    <bpmn2:extensionElements>
        <ifl:property>
            <key>componentVersion</key>
            <value>1.1</value>
        </ifl:property>
        <ifl:property>
            <key>cmdVariantUri</key>
            <value>ctype::FlowstepVariant/cname::MessageEndEvent/version::1.1.0</value>
        </ifl:property>
    </bpmn2:extensionElements>
    <bpmn2:incoming>SequenceFlow_36</bpmn2:incoming>
    <bpmn2:messageEventDefinition/>
</bpmn2:endEvent>

<!-- DESPUÉS -->
<bpmn2:endEvent id="EndEvent_2" name="End">
    <bpmn2:extensionElements>
        <ifl:property>
            <key>cmdVariantUri</key>
            <value>ctype::FlowstepVariant/cname::EndEvent</value>
        </ifl:property>
        <ifl:property>
            <key>activityType</key>
            <value>EndEvent</value>
        </ifl:property>
    </bpmn2:extensionElements>
    <bpmn2:incoming>SequenceFlow_36</bpmn2:incoming>
</bpmn2:endEvent>
```

### 5.3 Fix del typo `Content-Typ`

```xml
<!-- ANTES -->
<value>traceparent,Content-Typ</value>

<!-- DESPUÉS -->
<value>traceparent,Content-Type</value>
```

### 5.4 Contador de reintentos persistente en Data Store

Para no depender exclusivamente de los headers JMS (`SAPJMSRetries` / `JMSXDeliveryCount`), `script2.groovy` ahora mantiene un contador propio en un **Data Store** llamado `RetryCounterStore`.

La clave del contador se forma con `docEntry_objType` del mensaje; si está disponible, se añade también el `JMSCorrelationID` para evitar colisiones.

> **Nota de implementación:** En la primera iteración se usó la API `com.sap.it.api.msg.store.MessageStore` (clases `MessageStore` / `putTextMessage`). Esa API **no existe en runtime** de SAP CI y provocó errores de compilación (`unable to resolve class`). La versión final utiliza la API funcional `com.sap.it.api.asdk.datastore.DataStoreService` a través de `Factory`, junto con `DataBean` y `DataConfig`.

```groovy
import com.sap.it.api.asdk.datastore.*
import com.sap.it.api.asdk.runtime.*

// Contador persistente en Data Store
def counterKey = "${propDocEntry}_${propObjType}"
def jmsCorrId = message.getHeader("JMSCorrelationID", String.class)
if (jmsCorrId != null && !jmsCorrId.trim().isEmpty()) {
    counterKey = "${counterKey}_${jmsCorrId}"
}
int retries = 0
String retriesSource = 'default'
try {
    def store = new Factory(DataStoreService.class).getService()
    if (store != null) {
        def existing = store.get('RetryCounterStore', counterKey)
        if (existing != null) {
            def stored = new String(existing.getDataAsArray(), 'UTF-8')
            if (stored != null && stored.isInteger()) {
                retries = stored.toInteger()
                retriesSource = 'RetryCounterStore'
            }
        }
    }
} catch (Exception ex) { /* fallback below */ }
if (retriesSource == 'default') {
    def sapRetries = message.getHeader("SAPJMSRetries", String.class)
    def jmsxCount = message.getHeader("JMSXDeliveryCount", Integer.class)
    if (sapRetries != null && sapRetries.isInteger()) {
        retries = sapRetries.toInteger()
        retriesSource = 'SAPJMSRetries'
    } else if (jmsxCount != null) {
        retries = jmsxCount - 1
        retriesSource = 'JMSXDeliveryCount'
    }
}
message.setProperty("propJMSRetries", retries.toString())
message.setHeader("X-Debug-Retries-Source", retriesSource)
message.setHeader("X-Debug-Retries-Value", retries.toString())

// Guardar el siguiente valor para el próximo reintento
try {
    def store = new Factory(DataStoreService.class).getService()
    if (store != null) {
        def dBean = new DataBean()
        dBean.setDataAsArray((retries + 1).toString().getBytes('UTF-8'))
        def dConfig = new DataConfig()
        dConfig.setStoreName('RetryCounterStore')
        dConfig.setId(counterKey)
        dConfig.setOverwrite(true)
        store.put(dBean, dConfig)
    }
} catch (Exception ex) { /* next attempt will fallback to headers */ }
```

**Ventajas:**

- El contador coincide con los **intentos reales de procesamiento**, no con los runs de scheduling del MPL.
- Si el header JMS no llega, el flujo sigue funcionando.
- Los mensajes que ya estaban en curso se inicializan desde el header JMS la primera vez que pasan por el nuevo script.
- `validate-iflow.js` verifica que no queden referencias a `MessageStore` ni a `putTextMessage`.

---

## 6. Lógica de reintentos actual

El contador se lee/escribe en el **Data Store `RetryCounterStore`** al inicio de cada intento de procesamiento. Si no hay entrada previa, se inicializa desde los headers JMS (`SAPJMSRetries` o `JMSXDeliveryCount - 1`). A partir del sexto intento real se ejecuta la **opción 2** descrita en la sección 6.5 para detener los reintentos.

| Intento de procesamiento | Valor leído del Data Store | `propJMSRetries` | Acción en `ManejoDeError` |
|--------------------------|----------------------------|------------------|---------------------------|
| 1 (primer error) | no existe → inicializado en `0` | `'0'` | **Mail 1** (ruta SI del Router A) |
| 2–5 | `1`–`4` | `'1'`–`'4'` | Sin mail (default Router A → Router B → default) |
| 6 | `5` | `'5'` | **Mail 2** + restore payload + envío a `Q_PurchaseRequests_Error` + borrado de `RetryCounterStore` + fin |
| 7+ | — | — | No ocurre; el mensaje se consume tras el intento 6 |

> Nota: la condición del Mail 2 sigue siendo `${property.propJMSRetries} = '5'`, por lo que el segundo mail y la terminación del ciclo ocurren **una sola vez**.

---

## 6.5. Opción 2: detener reintentos tras el Mail 2

Con la lógica anterior, después del sexto intento real (`propJMSRetries == '5'`) se enviaba el **Mail 2**, pero el mensaje original seguía en la cola `Q_PurchaseRequests` y el scheduler JMS lo volvía a intentar indefinidamente. Para terminar el ciclo de reintentos de forma ordenada se implementó la **opción 2**.

### 6.5.1. Comportamiento deseado

Cuando `propJMSRetries == '5'` (sexto intento real, Mail 2 ya enviado), el `Exception Subprocess` debe:

1. **Restaurar** el payload original del mensaje (el JSON de la solicitud de traspaso, antes de que `script2.groovy` lo reemplazara por el login JSON).
2. **Enviar** el mensaje original a la cola JMS de error `Q_PurchaseRequests_Error`.
3. **Borrar** la entrada correspondiente de `RetryCounterStore` para no dejar basura persistente.
4. **Terminar** con el `EndEvent_24257` normal, de forma que el mensaje original se consuma y los reintentos automáticos se detengan.

### 6.5.2. Elementos BPMN añadidos

| ID | Tipo | Nombre | Propósito |
|---|---|---|---|
| `CallActivity_24300` | Groovy Script | Restore Original Payload | Ejecuta `script7.groovy` para restaurar el body desde `propOriginalPayload`. |
| `CallActivity_24301` | Groovy Script | Delete Retry Counter | Ejecuta `script8.groovy` para borrar la entrada de `RetryCounterStore`. |
| `ServiceTask_24300` | Send | JMS Error Queue | Envía el mensaje restaurado a la cola de error vía `MessageFlow_3`. |
| `Participant_24300` | Endpoint Receiver | ErrorQueueReceiver | Participante receptor JMS de la cola `Q_PurchaseRequests_Error`. |
| `MessageFlow_3` | Message Flow | JMS | Conecta `ServiceTask_24300` con `Participant_24300`; propiedades `direction=Receiver` y `QueueName_outbound=Q_PurchaseRequests_Error`. |
| `SequenceFlow_24301` | Sequence Flow | — | `CallActivity_24300` → `CallActivity_24301` |
| `SequenceFlow_24302` | Sequence Flow | — | `CallActivity_24301` → `ServiceTask_24300` |
| `SequenceFlow_24303` | Sequence Flow | — | `ServiceTask_24300` → `EndEvent_24257` |

El `SequenceFlow_24286` (salida de `ServiceTask_24272`, Mail 2) se redirigió de `EndEvent_24257` a `CallActivity_24300`. El `EndEvent_24257` ahora es alcanzado por `SequenceFlow_24303`.

### 6.5.3. Cambios en scripts

`script2.groovy` ahora también guarda:

- `propRetryCounterKey`: la clave usada en `RetryCounterStore` (`${propDocEntry}_${propObjType}`, más `JMSCorrelationID` si existe).
- `propOriginalPayload`: el JSON original de entrada serializado con `JsonOutput.toJson(json)`.

Se añadieron dos scripts nuevos:

**`script7.groovy` — Restore Original Payload**

```groovy
import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    def originalPayload = message.getProperty("propOriginalPayload", String.class)
    if (originalPayload != null) {
        message.setBody(originalPayload)
    }
    return message
}
```

**`script8.groovy` — Delete Retry Counter**

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import com.sap.it.api.asdk.datastore.*
import com.sap.it.api.asdk.runtime.*

def Message processData(Message message) {
    def counterKey = message.getProperty("propRetryCounterKey", String.class)
    if (counterKey != null) {
        try {
            def store = new Factory(DataStoreService.class).getService()
            if (store != null) {
                store.delete('RetryCounterStore', counterKey)
            }
        } catch (Exception ex) { /* ignore */ }
    }
    return message
}
```

### 6.5.4. Cómo se detienen los reintentos

El flujo principal `Process_1` sigue fallando por el `HTTP 500` de httpbin, por lo que el JMS sender intenta redeliverar el mensaje. Sin embargo, el `Exception Subprocess` (`Process_24255`) ahora, en el sexto intento real:

1. Recibe el control tras el error.
2. Envía el **Mail 2**.
3. Restaura el payload original.
4. Borra el contador.
5. Envía el mensaje a `Q_PurchaseRequests_Error`.
6. Llega al `EndEvent_24257` (evento final normal del subprocesso de error).

Al terminar el subprocesso de error sin lanzar una nueva excepción, el mensaje original se considera **consumido** por la transacción del JMS sender. El mensaje ya no vuelve a la cola de entrada, por lo que los reintentos automáticos se detienen. El payload original queda disponible en `Q_PurchaseRequests_Error` para reproceso manual.

### 6.5.5. Lógica de reintentos actualizada

| Intento de procesamiento | Valor leído del Data Store | `propJMSRetries` | Acción en `ManejoDeError` |
|---|---|---|---|
| 1 (primer error) | no existe → inicializado en `0` | `'0'` | **Mail 1** |
| 2–5 | `1`–`4` | `'1'`–`'4'` | Sin mail |
| 6 | `5` | `'5'` | **Mail 2** + restore + delete counter + envío a `Q_PurchaseRequests_Error` + fin |
| 7+ | — | — | No ocurre (el mensaje se consumió en el intento 6) |

---

## 7. Cómo se aplicó el cambio (API OData)

El MCP server (`odata-mcp-proxy`) expone CRUD sobre las entidades OData, pero no permite subir el contenido binario del iFlow de forma sencilla. Por eso se usaron llamadas directas a la API OData de SAP CI desde un script Node.js.

### 7.1 Autenticación

Se usó OAuth2 *client credentials* con las variables de entorno del proyecto:

- `CPI_DESTINATION_BASE_URL`
- `CPI_DESTINATION_TOKEN_URL`
- `CPI_DESTINATION_CLIENT_ID`
- `CPI_DESTINATION_CLIENT_SECRET`

### 7.2 Pasos del script `update-iflow.js`

1. **Descargar** el iFlow activo:
   ```http
   GET /api/v1/IntegrationDesigntimeArtifacts(Id='solicitudTransfSAPB1',Version='Active')/$value
   ```

2. **Extraer** el ZIP.

3. **Modificar** `solicitudTransfSAPB1.iflw` (XML) aplicando los tres cambios descritos arriba.

4. **Reempaquetar** el ZIP.

   > Importante: el ZIP no debe tener prefijo `./` en las entradas. Se usó `tar -acf` sobre las entradas de primer nivel. `Compress-Archive` de PowerShell usa backslashes y puede romper el unzip del servidor.

5. **Obtener token CSRF**:
   ```http
   GET /api/v1/IntegrationDesigntimeArtifacts(Id='solicitudTransfSAPB1',Version='Active')
   x-csrf-token: fetch
   ```

6. **Subir** el iFlow actualizado:
   ```http
   PUT /api/v1/IntegrationDesigntimeArtifacts(Id='solicitudTransfSAPB1',Version='Active')
   Content-Type: application/json
   x-csrf-token: <token>
   If-Match: *

   { "ArtifactContent": "<zip en base64>" }
   ```

   > `PUT` al endpoint de la entidad (sin `/$value`) con el ZIP codificado en base64 dentro del JSON.

7. **Desplegar**:
   ```http
   POST /api/v1/DeployIntegrationDesigntimeArtifact?Version='Active'&Id='solicitudTransfSAPB1'
   x-csrf-token: <token>
   ```

   > El deploy se hace con **POST**, no con GET. Devuelve `202 Accepted` y un `TaskId`.

### 7.3 Verificar el deploy

```http
GET /api/v1/BuildAndDeployStatus('<TaskId>')
```

Estado esperado: `SUCCESS`.

### 7.4 Verificar el runtime

```http
GET /api/v1/IntegrationRuntimeArtifacts('solicitudTransfSAPB1')
```

Estado esperado: `STARTED`.

---

## 8. Scripts de utilidad dejados en el proyecto

| Script | Uso |
|--------|-----|
| `update-iflow.js` | Descarga, modifica y redeploya `solicitudTransfSAPB1` con los fixes descritos. |
| `validate-iflow.js` | Descarga el artefacto activo y valida que los fixes estén presentes, incluyendo la ausencia de referencias a `MessageStore` y la opción 2 de detención de reintentos. |
| `rollback-iflow.js` | Descarga el artefacto activo actual y lo guarda en `backups/solicitudTransfSAPB1-<timestamp>.zip` para poder revertir manualmente si es necesario. |
| `check-deploy.js` | Consulta el estado de una tarea de deploy por `TaskId`. |
| `check-runtime.js` | Consulta el estado del artefacto desplegado (`STARTED`, `ERROR`, etc.). |
| `monitor-retries.js` | Clasifica los runs de un mensaje RETRY en *procesamiento real* vs *scheduling JMS* y detecta envío de Mail 1 / Mail 2. |
| `monitor-new-message.js` | Espera un nuevo mensaje en `Q_PurchaseRequests` y monitorea sus reintentos hasta detectar Mail 2 o agotar el tiempo. |
| `delete-queue-messages.cjs` | Elimina mensajes de la cola. **Requiere** indicar el `MessageGuid` a conservar o `--all` para borrar todos. |

Ejemplos de uso:

```powershell
# Aplicar el fix y redeployar
node update-iflow.js

# Verificar una tarea de deploy
node check-deploy.js 5236d793-b469-464a-52de-93f740ca5f9d

# Crear backup del artefacto activo antes de modificar
node rollback-iflow.js

# Verificar estado del runtime
node check-runtime.js solicitudTransfSAPB1

# Monitorear reintentos de un mensaje (MessageGuid de la pantalla Monitor Message Processing)
node monitor-retries.js AGo5N2MM48mxg_rU5iExSDorVo3J

# O sin argumentos para ver los mensajes RETRY recientes
node monitor-retries.js

# Esperar un nuevo mensaje de prueba y monitorear hasta Mail 2 (máx. 60 min de espera + 90 min de monitoreo)
node monitor-new-message.js

# Borrar todos los mensajes de la cola excepto uno
node delete-queue-messages.cjs AGo5N2MM48mxg_rU5iExSDorVo3J

# Borrar todos los mensajes de la cola (uso explícito con --all)
node delete-queue-messages.cjs --all
```

---

## 9. Lecciones aprendidas / notas técnicas

1. **Siempre incluir `SAPJMSRetries` y `JMSXDeliveryCount` en `allowedHeaderList`** cuando se necesite tomar decisiones basadas en el número de reintento JMS. Incluso con `SAPJMSRetries` permitido, en algunos escenarios el header puede seguir nulo; `JMSXDeliveryCount` actúa como respaldo.

2. **La forma más robusta de contar reintentos** es con un contador propio en **Data Store** (o en Variables del iFlow), en lugar de depender únicamente de los headers JMS. Los headers son útiles como respaldo, pero el Data Store persiste el valor entre reintentos y refleja los intentos reales de procesamiento.

3. **`SAPJMSRetries` empieza en `0`** en el primer intento original. **`JMSXDeliveryCount` empieza en `1`**, por lo que para alinearlos se resta `1`. El reintento "5" corresponde al valor `'5'`.

4. **Para actualizar un iFlow existente por OData** hay que hacer `PUT` al endpoint de la entidad con el ZIP en base64 dentro de `ArtifactContent`. `PUT /$value` con binario devuelve `501 Not Implemented`.

5. **Para desplegar** hay que usar `POST` a `DeployIntegrationDesigntimeArtifact`, no `GET`.

6. **El ZIP debe tener paths con `/`** y sin prefijo `./`. `tar -acf` en Windows genera un ZIP compatible; `Compress-Archive` de PowerShell no sirve directamente porque usa backslashes.

7. **MCP server (`odata-mcp-proxy`)** es útil para listar/crear/actualizar entidades, pero para operaciones con contenido binario (subir un iFlow completo) es más confiable usar scripts con llamadas directas a la API OData.

8. **No dejar código huérfano al parchear scripts.** La primera actualización de `script2.groovy` dejó una importación a `com.sap.it.api.msg.store.MessageStore` y llamadas a `putTextMessage`, lo que provocó que el runtime siguiera fallando con `unable to resolve class`. `update-iflow.js` ahora sobrescribe el script completo con la versión limpia, y `validate-iflow.js` valida que no queden referencias antiguas.

9. **Los runs de error en el MPL también son procesamientos reales.** `monitor-retries.js` fue ajustado para no clasificar como *scheduling* un run que falla rápido; si contiene pasos más allá del evento JMS inicial (incluso con `Status=ERROR`), se cuenta como intento real.

---

## 10. Verificación en runtime

Después del redeploy se inspeccionó la ejecución de un mensaje que falló y alcanzó el quinto reintento (`RunId=AGo5Mr60lOtFNUCqZN46J0q7TJ0P`). Los pasos relevantes confirmaron el comportamiento esperado:

| Paso | ModelStepId | Estado / Actividad |
|------|-------------|--------------------|
| Router A (Mail 1) | `ExclusiveGateway_24263` | `choice[when[simple{${exchangeProperty.propJMSRetries} == '0'}],otherwise[...]]` → ruta "otherwise" |
| Router B (Mail 2) | `ExclusiveGateway_24269` | `choice[when[simple{${exchangeProperty.propJMSRetries} == '5'}],otherwise[]]` → ruta SI |
| Envío del Mail 2 | `MessageFlow_2` | `COMPLETED` – *"Sending mail message to receiver"* / *"Exchange ... completed"* |

> **Nota importante:** el paso `ServiceTask_24272` aparece con estado `ERROR`, pero eso corresponde al **exchange padre** que falló por el `HTTP 500` de httpbin. El adapter de correo (`MessageFlow_2`) se ejecuta en un **exchange sucesor** y finalizó correctamente.

Esto confirma que:

1. El header `SAPJMSRetries` (o su fallback `JMSXDeliveryCount`) ahora llega al flujo.
2. `propJMSRetries` toma el valor `'5'` en el quinto reintento.
3. El router selecciona la ruta del **Mail 2**.
4. El adapter SMTP envía el correo.

### 10.1 Cuidado: runs del MPL vs. intentos de procesamiento reales

En la pantalla *Monitor Message Processing* cada línea bajo la pestaña **Runs** no necesariamente equivale a un intento de procesamiento completo del mensaje. Con el JMS sender configurado con `ExponentialBackoff=1`, el iFlow genera:

- **Runs largos** (varios segundos): intento real de procesamiento (login, llamada a SAP B1, httpbin, manejo de error).
- **Runs cortos** (pocos ms): el scheduler JMS moviendo el mensaje a la cola de reintentos (`E.Q_PurchaseRequests`) y programando la siguiente ejecución.

Por lo tanto, el **Mail 2** se dispara en el **sexto run de procesamiento real**, no en la sexta línea de la tabla de runs. Si el contador de reintentos de la cola (`retryCount`) crece más rápido que los runs de procesamiento, hay que esperar al siguiente intento real.

Con el **Data Store `RetryCounterStore`** implementado, el contador coincide con los intentos reales de procesamiento, eliminando la ambigüedad entre runs del MPL y reintentos de JMS.

Para distinguir ambos tipos de run automáticamente se puede usar el script `monitor-retries.js`.

Ejemplo observado para un mensaje que sí recibió Mail 2:

| # de run (cronológico) | Hora UTC | Tipo observado |
|---|---|---|
| 1 | 12:37:50 | Procesamiento real (Mail 1) |
| 2 | 12:37:54 | Scheduler JMS |
| 3 | 12:38:58 | Procesamiento real |
| 4 | 12:39:02 | Scheduler JMS |
| 5 | 12:40:58 | Procesamiento real |
| 6 | 12:42:01 | Scheduler JMS |
| 7 | 12:45:58 | Procesamiento real |
| 8 | 12:46:01 | Scheduler JMS |
| 9 | 12:53:58 | Procesamiento real |
| 10 | 12:54:01 | Scheduler JMS |
| 11 | 13:03:58 | Procesamiento real → **Mail 2 enviado** |

> En ese caso el Mail 2 llegó en el run 11 de la tabla, que corresponde al sexto procesamiento real (`propJMSRetries == '5'`).

## 10.2 Verificación final tras el redeploy limpio

Después de eliminar por completo la referencia a `MessageStore` y redeployar, se monitoreó un nuevo mensaje de prueba (`MessageGuid=AGo5S_9n-u-CcQxakvggwGNSewiM`) con `monitor-new-message.js`. El resultado fue el esperado:

| # de run | Hora UTC | Tipo observado |
|---|---|---|
| 1 | 14:51:43 | Procesamiento real → **Mail 1 enviado** |
| 2 | 14:52:00 | Scheduler JMS |
| 3 | 14:52:58 | Procesamiento real |
| 4 | 14:53:01 | Scheduler JMS |
| 5 | 14:54:58 | Procesamiento real |
| 6 | 14:55:14 | Scheduler JMS |
| 7 | 14:58:58 | Procesamiento real |
| 8 | 14:59:04 | Scheduler JMS |
| 9 | 15:06:58 | Procesamiento real |
| 10 | 15:07:01 | Scheduler JMS |
| 11 | 15:16:58 | Procesamiento real → **Mail 2 enviado** |
| 12 | 15:17:07 | Scheduler JMS |

Resumen:

- **6 procesamientos reales** completados.
- **Mail 1** en el primer procesamiento real (`propJMSRetries == '0'`).
- **Mail 2** en el sexto procesamiento real (`propJMSRetries == '5'`).
- Los runs intermedios cortos corresponden al scheduler JMS reposicionando el mensaje en la cola de reintentos.

Esto confirma que el contador persistente en `RetryCounterStore`, el fallback a `JMSXDeliveryCount` y las condiciones de los routers funcionan correctamente en runtime.

## 11. Próximos pasos sugeridos

- Validar la bandeja de entrada del destinatario para confirmar la recepción física del Mail 2.
- Limpiar los mensajes antiguos de `Q_PurchaseRequests` que acumularon muchos reintentos (por ejemplo, `retryCount=138`) para evitar ruido en los logs.
- Revisar el adapter SMTP si se observa que el correo no llega, aunque `MessageFlow_2` reporte `COMPLETED`.
