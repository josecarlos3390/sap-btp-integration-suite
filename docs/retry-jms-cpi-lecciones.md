# Lecciones aprendidas: Retry controlado con JMS en SAP Cloud Integration

**Fecha:** 2026-06-23  
**Tenant:** `8b24e96etrial.it-cpitrial06.cfapps.us10-001.hana.ondemand.com`  
**Paquete:** `sapb1Ransa`  
**iFlow:** `solicitudTransfSAPB1`  
**Escenario:** Recibir una solicitud de transferencia por HTTPS, encolarla en JMS (`Q_PurchaseRequests`), procesarla contra SAP Business One (Service Layer) y, si falla, reintentar un número limitado de veces antes de mover el mensaje a una cola de errores (`Q_PurchaseRequests_Error`).

---

## 1. Objetivo

Conseguir que, tras agotar los reintentos, el mensaje:

1. Se mueva **una sola vez** a `Q_PurchaseRequests_Error`.
2. Desaparezca de `Q_PurchaseRequests` (no quede en retry infinito).
3. No genere duplicados en la cola de errores.
4. Aparezca en el MPL con estado final limpio (`COMPLETED`), no `RETRY` ni `CANCELLED`.

---

## 2. Conceptos clave que determinaron la solución

### 2.1 `SAPJMSRetries` es 0-based

El JMS sender adapter de SAP CI inyecta el header `SAPJMSRetries`:

- Primer intento: `SAPJMSRetries = 0`.
- Segundo intento: `SAPJMSRetries = 1`.
- Enésimo intento: `SAPJMSRetries = n-1`.

Por eso, si queremos **hasta 2 intentos**, la condición para mandar a error es `SAPJMSRetries >= 1` (es decir, a partir del segundo intento).

### 2.2 El tipo de `End Event` importa mucho

| End Event | Comportamiento en CPI |
|---|---|
| **Error End Event** | Propaga la excepción. En un flujo JMS, esto le dice al adaptador: *"falló, reintentá"*. |
| **Message End Event** | Termina el procesamiento sin excepción. En JMS, esto confirma la transacción y elimina el mensaje de la cola. |
| **End Event** (normal) | También termina sin excepción, pero en el contexto de un `Exception Subprocess` no siempre es suficiente; se prefiere `Message End Event`. |

### 2.3 `Exception Subprocess` vs `Local Integration Process`

- El `Exception Subprocess` se dispara automáticamente cuando ocurre un error en el flujo principal.
- Un `Local Integration Process` llamado desde el `Exception Subprocess` puede terminar en `Error End` o en `Message End`.
- **Lo que termina el Local Process se propaga al proceso llamador.** Si el Local Process termina en `Error End`, la excepción sigue viva y el JMS sender reintenta. Si termina en `Message End`, el control vuelve limpio al `Exception Subprocess`.

### 2.4 Propiedades necesarias para “limpiar” la excepción

Antes de llegar a un `Message End Event` dentro de un `Exception Subprocess`, hay que indicarle al runtime que la excepción fue manejada:

```groovy
message.setProperty("SAP_MarkMessageAsFailed", "false")
message.setProperty("CamelExceptionHandled", true)
```

Sin esto, incluso un `Message End` puede ser ignorado y el JMS sender puede seguir reintentando.

---

## 3. Arquitectura final que funcionó

### 3.1 Exception Subprocess `Errores` (simplificada)

```text
Error Start 1
    │
    ▼
Call ManejoDeError  (Local Integration Process)
    │
    ▼
Script: Mark exception handled  (script10.groovy)
    │
    ▼
Message End 1
```

- No hay router aquí.
- El End es siempre `Message End Event`.
- Si el Local Process decide reintentar, termina en `Error End` y nunca llega a este `Message End`.

### 3.2 Local Integration Process `ManejoDeError`

```text
Start Error
    │
    ▼
Restore Original Payload  (script7.groovy)
    │
    ▼
Router: ¿propJMSRetries >= 1?
    │           │
    NO          SI
    │           │
    ▼           ▼
Error End   Script: armar info de error (script6.groovy)
(Retry)         │
                ▼
        Delete Retry Counter (script8.groovy)
                │
                ▼
        JMS Send → Q_PurchaseRequests_Error
                │
                ▼
        End 2  (normal End)
```

- La decisión de reintentar o enviar a error está **dentro** del Local Process.
- La rama de retry termina en `Error End Event`, propagando el error.
- La rama de error restaura el payload original, arma el JSON de error, borra el contador persistente y envía a `Q_PurchaseRequests_Error`.

---

## 4. Evolución de los intentos (qué falló y por qué)

### Intento 1: Router en el Exception Subprocess, ambas ramas al mismo Error End

```text
Exception Subprocess
    Router: ¿SAPJMSRetries >= 1?
        ├─ NO  → Error End   (reintenta)
        └─ SI  → Call ManejoDeError → Error End   (¡también reintenta!)
```

**Problema:** aunque la rama SI enviaba el mensaje a `Q_PurchaseRequests_Error`, el `Error End` final le decía a JMS *"esto falló"*, por lo que el mensaje volvía a `Q_PurchaseRequests` y se reenviaba a error una y otra vez → **loop infinito + duplicados**.

### Intento 2: Message End en el Exception Subprocess + script que lanza excepción para reintentar

```text
Exception Subprocess
    Router
        ├─ NO  → Script que lanza excepción → Message End
        └─ SI  → Call ManejoDeError → Message End
```

**Problema:** la rama SI llegaba al JMS send, pero el mensaje seguía en estado `RETRY`. La excepción original (`CamelExceptionCaught`) no se limpiaba correctamente antes del `Message End`, por lo que JMS seguía intentando.

### Solución final: Router dentro del Local Integration Process + Message End limpio

Mover la decisión al Local Process permitió que:

- La rama de retry use un `Error End` “puro” que se propaga naturalmente.
- La rama de error termine limpio y el `Exception Subprocess` padre solo tenga que hacer `Message End`.
- Un script adicional (`script10.groovy`) marque explícitamente la excepción como manejada justo antes del `Message End` padre.

---

## 5. Scripts finales

### 5.1 `script2.groovy` — Inicializar contador y guardar payload original

Guarda el payload original en `propOriginalPayload` y el número de reintento en `propJMSRetries`.

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import com.sap.it.api.ITApiFactory
import com.sap.it.api.securestore.SecureStoreService
import com.sap.it.api.securestore.UserCredential
import groovy.json.JsonSlurper
import groovy.json.JsonOutput

def Message processData(Message message) {
    def reader = message.getBody(Reader.class)
    def json = new JsonSlurper().parse(reader)

    def propObjType = json.objType
    def propDocEntry = json.docEntry
    def propTransType = json.transType
    message.setProperty("propObjType", propObjType)
    message.setProperty("propDocEntry", propDocEntry)
    message.setProperty("propTransType", propTransType)

    int retries = 0
    String retriesSource = 'default'

    def allHeaders = message.getHeaders()
    def jmsxRaw = allHeaders.get("JMSXDeliveryCount")
    def sapRetriesRaw = allHeaders.get("SAPJMSRetries")

    if (jmsxRaw != null) {
        try {
            retries = jmsxRaw.toString().toInteger() - 1
            retriesSource = 'JMSXDeliveryCount'
        } catch (Exception e) {
            log("WARN: JMSXDeliveryCount no parseable: ${jmsxRaw}")
        }
    }

    if (retriesSource == 'default' && sapRetriesRaw != null) {
        try {
            retries = sapRetriesRaw.toString().toInteger()
            retriesSource = 'SAPJMSRetries'
        } catch (Exception e) {
            log("WARN: SAPJMSRetries no parseable: ${sapRetriesRaw}")
        }
    }

    def counterKey = "${propDocEntry}_${propObjType}"
    def jmsCorrId = message.getHeader("JMSCorrelationID", String.class)
    if (jmsCorrId != null && !jmsCorrId.trim().isEmpty()) {
        counterKey = "${counterKey}_${jmsCorrId}"
    }

    def originalPayload = JsonOutput.toJson(json)

    message.setProperty("propRetryCounterKey", counterKey)
    message.setProperty("propOriginalPayload", originalPayload)
    message.setProperty("propJMSRetries", retries.toString())

    message.setHeader("X-Retry-Counter-Key", counterKey)
    message.setHeader("X-Retry-Count", retries.toString())
    message.setHeader("X-Original-Payload", originalPayload)
    message.setHeader("X-Debug-Retries-Source", retriesSource)
    message.setHeader("X-Debug-Retries-Value", retries.toString())

    // Payload de login contra Service Layer
    def securestore = ITApiFactory.getApi(SecureStoreService.class, null)
    UserCredential cred = securestore.getUserCredential("SL_Credentials")
    def loginBody = [
        CompanyDB: "LAFAR_PRD",
        UserName : cred.getUsername(),
        Password : new String(cred.getPassword())
    ]
    message.setBody(JsonOutput.toJson(loginBody))
    message.setHeader("Content-Type", "application/json")
    message.setHeader("x-api-key", "HoN3390")
    return message
}
```

**Lección:** guardar el payload original **antes** de cualquier transformación es crítico, porque si no, el mensaje que se envía a la cola de errores sería un payload transformado o un JSON de error.


### 5.2 `script7.groovy` — Restaurar payload original

```groovy
import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    def originalPayload = message.getProperty("propOriginalPayload")
    if (originalPayload != null) {
        message.setBody(originalPayload)
    }
    return message
}
```

**Lección:** el `Exception Subprocess` recibe el body tal cual estaba cuando ocurrió el error (puede ser el payload de login, un error HTTP, etc.). Si se quiere guardar el mensaje original en la cola de errores, hay que restaurarlo explícitamente.

---

### 5.3 `script6.groovy` — Armar el payload de error

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import groovy.json.JsonOutput

def Message processData(Message message) {
    def counterKey = message.getProperty("propRetryCounterKey")
    if (counterKey == null) counterKey = message.getHeader("X-Retry-Counter-Key", String.class)

    def retries = message.getProperty("propJMSRetries")
    if (retries == null) retries = message.getHeader("X-Retry-Count", String.class)

    def shouldStop = message.getProperty("propShouldStopRetrying")
    if (shouldStop == null) shouldStop = message.getHeader("X-Stop-Retrying", String.class)

    def originalPayload = message.getProperty("propOriginalPayload")
    if (originalPayload == null) originalPayload = message.getHeader("X-Original-Payload", String.class)

    message.setHeader("X-Retry-Counter-Key", counterKey)
    message.setHeader("X-Retry-Count", retries)
    message.setHeader("X-Stop-Retrying", shouldStop)
    message.setHeader("X-Original-Payload", originalPayload)

    def exception = message.getProperty("CamelExceptionCaught")
    def errorMsg = exception != null ? exception.getMessage() : "Error desconocido"
    message.setProperty("propErrorMsg", errorMsg)

    def entry = [
        docEntry       : message.getProperty("propDocEntry"),
        objType        : message.getProperty("propObjType"),
        resultado      : "ERROR",
        error          : errorMsg,
        retries        : retries,
        payloadEnviado : message.getProperty("propPayloadEnviado"),
        timestamp      : new Date().format("yyyy-MM-dd'T'HH:mm:ss")
    ]
    message.setBody(JsonOutput.toJson(entry))
    return message
}
```

**Lección:** cuando una propiedad puede haberse perdido, tener un fallback al header (y viceversa) aumenta la robustez, pero lo ideal es mantener todo como **Exchange Property** para que sobreviva entre reintentos.

---

### 5.4 `script8.groovy` — Borrar contador persistente y marcar “no reintentar”

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import com.sap.it.api.ITApiFactory
import com.sap.it.api.scc.runtime.Factory
import com.sap.it.api.datastore.DataStoreService

def Message processData(Message message) {
    def counterKey = message.getProperty("propRetryCounterKey")
    if (counterKey == null) counterKey = message.getHeader("X-Retry-Counter-Key", String.class)

    if (counterKey != null) {
        try {
            def store = new Factory(DataStoreService.class).getService()
            if (store != null) {
                store.delete('RetryCounterStore', counterKey.toString())
            }
        } catch (Exception ex) {
            // El contador puede no existir; no fallar por esto.
        }
    }

    message.setProperty("propStopRetrying", "true")
    message.setHeader("X-Stop-Retrying", "true")

    message.setProperty("CamelExceptionHandled", true)
    message.setProperty("SAP_MarkMessageAsFailed", "false")
    return message
}
```

**Lección:** al enviar a error, limpiar cualquier estado persistente (data stores, variables, etc.) evita comportamientos extraños en ejecuciones futuras con la misma clave. Además, `SAP_MarkMessageAsFailed=false` es imprescindible para decirle al runtime que no queremos más redeliveries.

---

### 5.5 `script10.groovy` — Marcar excepción como manejada antes del `Message End`

```groovy
import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    message.setProperty("SAP_MarkMessageAsFailed", "false")
    message.setProperty("CamelExceptionHandled", true)
    return message
}
```

**Lección:** este script es el “cierre limpio” del `Exception Subprocess`. Aunque el Local Process ya haya terminado sin error, dejar explícitas estas propiedades garantiza que el `Message End Event` padre no sea interpretado como un mensaje fallido.

---

## 6. Configuración del JMS Sender

```
Queue Name:              Q_PurchaseRequests
Retry Interval:          1
Exponential Backoff:     1
Max Retry Interval:      10
Use Dead Letter Queue:   true
Dead Letter Queue Name:  Q_PurchaseRequests_Error   (opcional, aquí usamos nuestro propio JMS Send)
```

> Nota: en este caso no dependimos de la DLQ automática del adaptador, sino que enviamos el mensaje a `Q_PurchaseRequests_Error` de forma explícita con un `JMS Sender` dentro del flujo. Esto da control total sobre el payload y los headers del mensaje de error.

---

## 7. Condiciones NonXML en el Router

En CPI, las condiciones NonXML usan sintaxis tipo Groovy/Camel Simple. Ejemplo del router del Local Process:

```
${property.propJMSRetries} >= '1'
```

**Lecciones:**

- Usar **una sola comilla** para los literales de string: `'1'`.
- Usar **un solo signo igual** `>=` o `>`, **no** `==` (CPI lo evalúa como asignación en algunos contextos).
- Preferir `property.<nombre>` en vez de `header.<nombre>` para decisiones de control de flujo, porque las propiedades sobreviven a saltos entre Local Processes y reintentos.

---

## 8. Headers permitidos (`allowedHeaderList`)

Para que los headers personalizados viajen a través de los adaptadores JMS, es necesario incluirlos en la lista de headers permitidos del iFlow:

```
SAPJMSRetries,JMSXDeliveryCount,X-Retry-Counter-Key,X-Retry-Count,X-Stop-Retrying,X-Original-Payload
```

Si un header no está en esta lista, el adaptador JMS lo descartará y no estará disponible en el reintento.

---

## 9. Checklist antes de probar

1. **Limpiar colas:** borrar todos los mensajes de `Q_PurchaseRequests` y `Q_PurchaseRequests_Error`.
2. **Usar un `docEntry` nuevo** que no tenga registros previos en Data Store ni en MPL.
3. **Verificar** que `allowedHeaderList` incluya los headers de control.
4. **Verificar** que el JMS sender tenga `useDeadLetterQueue=1` (si se usa DLQ automática) o que el flujo envíe a la cola de error manualmente.
5. **Hacer deploy** y esperar a que el runtime arranque (`STARTED`).
6. **Monitorear** el MPL filtrando por `Integration Flow = solicitudTransfSAPB1`.

---

## 10. Cómo se ve el éxito en el MPL

| Intento | `SAPJMSRetries` | Estado esperado | Observación |
|---|---|---|---|
| 1 | 0 | `FAILED` o `ESCALATED` | El HTTP devuelve 500, se dispara el Exception Subprocess, el Local Process termina en `Error End`, JMS reintenta. |
| 2 | 1 | `COMPLETED` | El Local Process decide enviar a error, manda el mensaje a `Q_PurchaseRequests_Error` y termina limpio. |

En la cola `Q_PurchaseRequests_Error` debe haber **exactamente un mensaje** con el payload original y la información del error.

---

## 11. Problemas frecuentes y cómo evitarlos

### 11.1 Loop infinito de reintentos

**Síntoma:** la cola de errores crece indefinidamente y el MPL muestra múltiples ejecuciones `RETRY`.

**Causa probable:** el `Exception Subprocess` o el Local Process termina en `Error End Event` después de enviar a la cola de error.

**Solución:** usar `Message End Event` (o End normal) en la rama de error y marcar la excepción como manejada con `SAP_MarkMessageAsFailed=false`.

### 11.2 El mensaje llega a error pero sigue en `Q_PurchaseRequests`

**Síntoma:** un solo mensaje en la cola de error, pero el mensaje original no desaparece y vuelve a procesarse.

**Causa probable:** el `Exception Subprocess` no termina en un `Message End` limpio o no se setea `CamelExceptionHandled=true`.

**Solución:** agregar `script10.groovy` justo antes del `Message End` del `Exception Subprocess`.

### 11.3 Duplicados en la cola de errores

**Síntoma:** dos o más mensajes en `Q_PurchaseRequests_Error` para el mismo `docEntry`.

**Causa probable:** la rama de error terminaba en un `Error End`, causando redelivery y reenvío a error.

**Solución:** asegurar que la rama de error nunca termine en `Error End` y que el payload original se restaure correctamente (para que el mensaje en error sea idéntico).

### 11.4 Deploy bloqueado: "Cannot update the artifact as it is locked"

**Síntoma:** no se puede guardar o desplegar el iFlow.

**Solución:** esperar a que termine el deploy anterior (revisar `BuildAndDeployStatus`) o, si persiste, cerrar y volver a abrir el iFlow desde el Integration Designer.

---

## 12. Patrón reutilizable

Para cualquier flujo JMS con retry limitado y cola de error manual, usar esta estructura:

```text
FLUJO PRINCIPAL
    Start → ... → End

EXCEPTION SUBPROCESS
    Error Start
        → Call LocalProcess_ManejoDeError
        → Script: limpiar excepción
        → Message End

LOCAL INTEGRATION PROCESS: ManejoDeError
    Start
        → Script: restaurar payload original
        → Router: ¿se agotaron reintentos?
            ├─ NO  → Error End   (JMS reintenta)
            └─ SI  → Script: armar mensaje de error
                     → Script: limpiar estado persistente
                     → JMS Send → cola de error
                     → End
```

**Regla de oro:** la decisión de reintento debe vivir en un `Local Integration Process`, y las ramas deben terminar en tipos de End coherentes con su propósito (`Error End` para reintentar, `Message End` para finalizar).

---

## 13. Conclusión

El problema no era la lógica de conteo de reintentos, sino **dónde y cómo se tomaba la decisión de reintento** y **qué tipo de End Event la finalizaba**. Mover el router al `Local Integration Process`, separar claramente la rama de retry (`Error End`) de la rama de error (`Message End` + JMS Send), y limpiar explícitamente la excepción con `SAP_MarkMessageAsFailed=false` fueron los cambios que permitieron que el mensaje se moviera una sola vez a `Q_PurchaseRequests_Error` sin loops ni duplicados.

**Palabras clave:** SAP Cloud Integration, CPI, JMS, retry, dead letter queue, Exception Subprocess, Local Integration Process, SAP_MarkMessageAsFailed, CamelExceptionHandled, SAPJMSRetries.
