# Flujo `encolaDesdeServiceLayer`

> iFlow de entrada que expone un endpoint HTTPS y encola los mensajes recibidos en una cola JMS persistente.

---

## 1. Resumen

| Propiedad | Valor |
|-----------|-------|
| Nombre | `encolaDesdeServiceLayer` |
| Paquete | `sapb1Ransa` |
| Propósito | Recibir solicitudes vía HTTPS desde SAP Business One y ponerlas en cola para procesamiento asíncrono. |
| Tecnología | HTTPS Sender → JMS Receiver |
| Estado | ✅ Activo y funcionando |

---

## 2. Diseño del flujo

```text
[Sender HTTPS: /b1proxy/solicitudtransferencia]
        │
        ▼ MessageFlow_4
[StartEvent_2]
        │
        ▼ SequenceFlow_3
[ServiceTask_5: Send JMS]
        │
        ▼ SequenceFlow_6
[EndEvent_2]
        │
        ▼ MessageFlow_9
[Receiver JMS: Q_PurchaseRequests]
```

### Componentes BPMN

| ID | Nombre | Tipo | Descripción |
|----|--------|------|-------------|
| `Participant_1` | Sender | `EndpointSender` | Adapter HTTPS de entrada. |
| `StartEvent_2` | Start | `MessageStartEvent` | Evento de inicio del flujo. |
| `ServiceTask_5` | Send: JWS | `Send` | Envía el mensaje a la cola JMS. |
| `EndEvent_2` | End | `EndEvent` | Fin del proceso. |
| `Participant_8` | Receiver1 | `EndpointRecevier` | Adapter JMS receptor (`Q_PurchaseRequests`). |

---

## 3. Configuración del sender HTTPS

| Propiedad | Valor actual |
|-----------|--------------|
| Protocolo | HTTPS |
| Path | `/b1proxy/solicitudtransferencia` |
| Tipo de autenticación | `RoleBased` |
| Rol requerido | `ESBMessaging.send` |
| Tamaño máximo de body | 40 MB |
| XSRF Protection | Desactivado (`0`) |

> **Nota:** el path y la autenticación deben configurarse en el adapter HTTPS del sender. Cualquier sistema que llame a este endpoint debe presentar credenciales válidas para el rol `ESBMessaging.send`.

---

## 4. Configuración del receiver JMS

| Propiedad | Valor actual |
|-----------|--------------|
| Cola destino (`QueueName_outbound`) | `Q_PurchaseRequests` |
| Tipo de acceso (`AccessType`) | `Non-Exclusive` |
| Compresión | Activada (`UseMessageCompression = 1`) |
| Período de expiración | 30 días |
| Umbral de alerta | 2 |

### ¿Por qué Non-Exclusive?

El acceso `Non-Exclusive` permite que varios consumidores lean de la cola y, lo más importante, expone headers JMS como `SAPJMSRetries` y `JMSXDeliveryCount`, necesarios para el mecanismo de reintentos del iFlow consumidor.

---

## 5. Contrato del endpoint

### URL base

```
https://<tenant-host>/http/b1proxy/solicitudtransferencia
```

Donde `<tenant-host>` corresponde al endpoint runtime del tenant de SAP Integration Suite.

### Método HTTP

```
POST
```

### Headers esperados

| Header | Requerido | Descripción |
|--------|-----------|-------------|
| `Content-Type` | Sí | `application/json` |
| Autenticación | Sí | Basic auth o client certificate según configuración del sender. |

### Payload de entrada (ejemplo)

```json
{
  "docEntry": 12345,
  "objType": 67,
  "transType": 1
}
```

> Los campos mínimos necesarios son los que el iFlow consumidor (`solicitudTransfSAPB1`) espera para consultar el documento en el Service Layer de SAP B1.

### Respuesta

| Código | Significado |
|--------|-------------|
| `200 OK` | Mensaje recibido y encolado correctamente. |
| `401 Unauthorized` | Credenciales inválidas o falta rol. |
| `500 Internal Server Error` | Error al encolar el mensaje. |

> **Importante:** la respuesta `200` solo indica que el mensaje fue encolado. El procesamiento real ocurre de forma asíncrona en el iFlow consumidor.

---

## 6. Evolución futura: iFlow de entrada genérico

Para optimizar el uso de iFlows (límite de 10 en plan starter), este flujo puede evolucionar a un **iFlow de entrada unificado** que soporte múltiples endpoints y/o enrutamiento por tipo de documento.

### Opción A: múltiples senders HTTPS

```text
/b1proxy/solicitudtransferencia  ──► Q_B1_a_Ransa_Transferencia
/b1proxy/pedido                  ──► Q_B1_a_Ransa_Pedido
/ransaproxy/entrada              ──► Q_Ransa_a_B1
```

### Opción B: sender único + enrutamiento dinámico

```text
/b1proxy/entrada
    │
    ▼
[Script/router detecta messageType]
    │
    ├── Transferencia ──► Q_B1_a_Ransa_Transferencia
    ├── Pedido        ──► Q_B1_a_Ransa_Pedido
    └── RespuestaRansa ──► Q_Ransa_a_B1
```

Ambas opciones mantienen **un solo iFlow de entrada** para N tipos de mensaje.

---

## 7. Relación con otros iFlows

Este iFlow solo encola. El procesamiento real lo realiza `solicitudTransfSAPB1` u otro iFlow consumidor que lea de `Q_PurchaseRequests`.

Ver también:

- [Análisis de conexiones del iFlow `solicitudTransfSAPB1`](iflow-connections-analysis.md)
- [Patrón de retry controlado con JMS](retry-jms-cpi-lecciones.md)

---

## 8. Checklist de operación

- [ ] El endpoint HTTPS responde `200` con credenciales válidas.
- [ ] La cola `Q_PurchaseRequests` existe en el tenant.
- [ ] La cola está configurada como `Non-Exclusive`.
- [ ] El iFlow consumidor está desplegado y escuchando la cola.
- [ ] El payload enviado contiene al menos `docEntry` y `objType`.
