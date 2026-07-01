# LEARNINGS.md — Conocimiento acumulado del proyecto

Este archivo es el punto de entrada para las lecciones aprendidas, trucos y descubrimientos que vamos acumulando.  
Para el análisis detallado de un caso particular, ver los documentos enlazados en cada sección.

---

## Índice

1. [SAP Cloud Integration / CPI: Retry controlado con JMS](#1-sap-cloud-integration--cpi-retry-controlado-con-jms)
2. [Arquitectura y referencia del proyecto](#2-arquitectura-y-referencia-del-proyecto)
3. [Cómo agregar nuevas lecciones](#3-cómo-agregar-nuevas-lecciones)

---

## 1. SAP Cloud Integration / CPI: Retry controlado con JMS

**Fecha:** 2026-06-23  
**Caso:** iFlow `solicitudTransfSAPB1` en paquete `sapb1Ransa`.  
**Documento detallado:** [`docs/retry-jms-cpi-lecciones.md`](docs/retry-jms-cpi-lecciones.md)

### Resumen del problema

Un iFlow con JMS sender (`Q_PurchaseRequests`) debía reintentar un número limitado de veces ante errores HTTP y, tras agotar los reintentos, mover el mensaje a `Q_PurchaseRequests_Error`. Inicialmente caía en un **loop infinito** que duplicaba mensajes en la cola de errores.

### Lecciones clave

#### 1.1 El tipo de `End Event` decide si JMS reintenta

| End Event | Efecto en un flujo JMS |
|---|---|
| `Error End Event` | Propaga la excepción → JMS hace **redelivery**. |
| `Message End Event` | Termina limpio → JMS confirma la transacción y **borra** el mensaje de la cola. |
| `End Event` (normal) | También termina limpio, pero en `Exception Subprocess` se prefiere `Message End`. |

> **Regla de oro:** nunca terminar la rama de “enviar a cola de error” con un `Error End Event`.

#### 1.2 Decisión de reintento dentro de un `Local Integration Process`

La arquitectura que funcionó fue:

```text
Exception Subprocess
    Error Start
        → Call LocalProcess "ManejoDeError"
        → Script: SAP_MarkMessageAsFailed=false / CamelExceptionHandled=true
        → Message End

Local Integration Process "ManejoDeError"
    Start
        → Restore Original Payload
        → Router: ¿property.propJMSRetries >= '1'?
            ├─ NO  → Error End   (JMS reintenta)
            └─ SI  → Build Error Info
                     → Delete Counter
                     → JMS Send → Q_PurchaseRequests_Error
                     → End
```

- El Local Process puede terminar en `Error End` o en `Message End`, y ese estado se propaga al llamador.
- Separar las ramas permite que el retry use `Error End` y la rama de error use un End limpio.

#### 1.3 Limpieza obligatoria antes del `Message End` del Exception Subprocess

```groovy
message.setProperty("SAP_MarkMessageAsFailed", "false")
message.setProperty("CamelExceptionHandled", true)
```

Sin estas propiedades, el runtime puede seguir considerando que el mensaje falló y forzar más reintentos a pesar de haber llegado a un `Message End`.

#### 1.4 `SAPJMSRetries` es 0-based

- Primer intento: `SAPJMSRetries = 0`.
- Segundo intento: `SAPJMSRetries = 1`.

Por tanto, para permitir **2 intentos** y mandar a error en el segundo:

```
${property.propJMSRetries} >= '1'
```

#### 1.5 Preferir `property` sobre `header` para decisiones de control

Las **Exchange Properties** sobreviven entre reintentos y entre Local Processes. Los headers personalizados deben estar en `allowedHeaderList`, pero aún así pueden perderse en ciertos saltos.

#### 1.6 Guardar y restaurar el payload original

Antes de transformar el mensaje (por ejemplo, para el login contra Service Layer), guardar el payload original:

```groovy
message.setProperty("propOriginalPayload", JsonOutput.toJson(json))
```

Y restaurarlo dentro del manejador de errores antes de enviarlo a la cola de errores:

```groovy
def originalPayload = message.getProperty("propOriginalPayload")
if (originalPayload != null) message.setBody(originalPayload)
```

#### 1.7 Condiciones NonXML en CPI

- Usar **comillas simples** para literales.
- Usar **un solo signo igual** (`>=`, `>`, `<`, `==`) — evitar `==` en contextos donde CPI lo interprete como asignación.

Ejemplo:

```
${property.propJMSRetries} >= '1'
```

#### 1.8 Headers permitidos para JMS

Incluir en `allowedHeaderList` cualquier header personalizado que deba viajar entre intentos:

```
SAPJMSRetries,JMSXDeliveryCount,X-Retry-Counter-Key,X-Retry-Count,X-Stop-Retrying,X-Original-Payload
```

#### 1.9 Deploy bloqueado

Si aparece `Cannot update the artifact as it is locked`:

- Esperar a que termine el deploy anterior (`BuildAndDeployStatus`).
- Si persiste, cerrar y volver a abrir el iFlow en el Integration Designer.

#### 1.10 Checklist de pruebas

1. Limpiar `Q_PurchaseRequests` y `Q_PurchaseRequests_Error`.
2. Usar un `docEntry` nuevo que no tenga historial en Data Store ni MPL.
3. Confirmar `allowedHeaderList`.
4. Confirmar configuración del JMS sender (`RetryInterval`, `ExponentialBackoff`, `useDeadLetterQueue`).
5. Hacer deploy y esperar estado `STARTED`.
6. Validar MPL: primer intento `FAILED`, segundo `COMPLETED`, un solo mensaje en cola de error.

---

## 2. Arquitectura y referencia del proyecto

Documentación de referencia para entender el proyecto completo, los iFlows, endpoints, colas y modelo de datos de SAP B1.

| Documento | Descripción |
|-----------|-------------|
| [`README.md`](../README.md) | Visión general del proyecto, arquitectura, estado actual y próximos pasos. |
| [`docs/encola-desde-service-layer.md`](docs/encola-desde-service-layer.md) | Flujo HTTPS → JMS de entrada. |
| [`docs/b1-modelo-datos.md`](docs/b1-modelo-datos.md) | Entidades de SAP Business One utilizadas y previstas. |
| [`docs/catalogo-endpoints-colas.md`](docs/catalogo-endpoints-colas.md) | Endpoints HTTPS, colas JMS y Data Stores del proyecto. |
| [`docs/iflow-connections-analysis.md`](docs/iflow-connections-analysis.md) | Análisis detallado de conexiones BPMN del iFlow `solicitudTransfSAPB1`. |
| [`docs/reintentos-jms-mail-fix.md`](docs/reintentos-jms-mail-fix.md) | Fix aplicado al manejo de reintentos y notificaciones por mail. |
| [`README-DEPLOY.md`](../README-DEPLOY.md) | Guía de despliegue del servidor MCP en Cloud Foundry. |
| [`propuesta-cotizacion.md`](../propuesta-cotizacion.md) | Propuesta comercial con estimación de horas e inversión. |

---

## 3. Cómo agregar nuevas lecciones

1. Crear un documento detallado en `docs/<tema>-<fecha>.md`.
2. Agregar una entrada en el **Índice** de este archivo.
3. Resumir las lecciones clave en una subsección de este archivo, con enlace al documento completo.
4. Incluir siempre: contexto, problema, solución, regla de oro y checklist (si aplica).

---

*Última actualización: 2026-06-26*
