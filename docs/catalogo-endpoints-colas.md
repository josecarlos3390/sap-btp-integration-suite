# Catálogo de endpoints y colas JMS

Documentación de los endpoints HTTPS expuestos por SAP Integration Suite y las colas JMS utilizadas en el proyecto.

---

## 1. Endpoints HTTPS

### 1.1 Endpoints activos

| iFlow | Path | Método | Origen | Destino JMS | Descripción |
|-------|------|--------|--------|-------------|-------------|
| `encolaDesdeServiceLayer` | `/b1proxy/solicitudtransferencia` | `POST` | SAP B1 | `Q_PurchaseRequests` | Recibe solicitudes de traspaso y las encola. |

### 1.2 Endpoints planificados

| iFlow | Path | Método | Origen | Destino JMS | Descripción |
|-------|------|--------|--------|-------------|-------------|
| `entradaGenerica` | `/b1proxy/solicitudtransferencia` | `POST` | SAP B1 | `Q_B1_a_Ransa_Transferencia` | Recibe solicitudes de traspaso. |
| `entradaGenerica` | `/b1proxy/pedido` | `POST` | SAP B1 | `Q_B1_a_Ransa_Pedido` | Recibe pedidos (futuro). |
| `entradaGenerica` | `/ransaproxy/entrada` | `POST` | Ransa | `Q_Ransa_a_B1` | Recibe registros de Ransa hacia SAP B1. |

### 1.3 Formato de URL

```
https://<tenant-runtime-host>/http<path>
```

Ejemplo para el endpoint actual:

```
https://<tenant-runtime-host>/http/b1proxy/solicitudtransferencia
```

> Reemplazar `<tenant-runtime-host>` por el host correspondiente al tenant de SAP Integration Suite.

---

## 2. Colas JMS

### 2.1 Colas activas

| Nombre | Propósito | Tipo de acceso | Productor | Consumidor |
|--------|-----------|----------------|-----------|------------|
| `Q_PurchaseRequests` | Almacenar solicitudes de traspaso entrantes desde SAP B1. | `Non-Exclusive` | `encolaDesdeServiceLayer` | `solicitudTransfSAPB1` |
| `Q_PurchaseRequests_Error` | Almacenar mensajes que agotaron reintentos del flujo B1 → externo. | `Non-Exclusive` | `solicitudTransfSAPB1` | Reproceso manual / operaciones |

### 2.2 Colas planificadas

| Nombre | Propósito | Tipo de acceso | Productor | Consumidor |
|--------|-----------|----------------|-----------|------------|
| `Q_B1_a_Ransa_Transferencia` | Transferencias SAP B1 → Ransa. | `Non-Exclusive` | `entradaGenerica` | `procesaB1aRansa` |
| `Q_B1_a_Ransa_Pedido` | Pedidos SAP B1 → Ransa. | `Non-Exclusive` | `entradaGenerica` | `procesaB1aRansa` |
| `Q_B1_a_Ransa_Error` | Errores del flujo B1 → Ransa. | `Non-Exclusive` | `procesaB1aRansa` | Reproceso manual |
| `Q_Ransa_a_B1` | Registros Ransa → SAP B1. | `Non-Exclusive` | `entradaGenerica` | `procesaRansaAB1` |
| `Q_Ransa_a_B1_Error` | Errores del flujo Ransa → B1. | `Non-Exclusive` | `procesaRansaAB1` | Reproceso manual |

### 2.3 Consideraciones de configuración

- Todas las colas de entrada deben ser `Non-Exclusive` para permitir el acceso a headers JMS como `SAPJMSRetries` y `JMSXDeliveryCount`.
- Las colas de error sirven para reproceso manual y auditoría.
- El período de expiración y la política de retención deben configurarse según las necesidades operativas del cliente.

---

## 3. Data Stores

| Nombre | Propósito | iFlow que lo usa |
|--------|-----------|------------------|
| `ControlSolicitudesCompra` | Registro de mensajes procesados con éxito. | `solicitudTransfSAPB1` |
| `ControlSolicitudesCompraError` | Registro de mensajes fallidos. | `solicitudTransfSAPB1` |
| `RetryCounterStore` | Contador persistente de reintentos por mensaje. | `solicitudTransfSAPB1` |

---

## 4. Esquema de flujo completo (planificado)

```text
SAP B1
  │ POST /b1proxy/solicitudtransferencia
  ▼
┌─────────────────────┐
│  entradaGenerica    │
└──────────┬──────────┘
           │ JMS
           ▼
┌─────────────────────────────┐
│ Q_B1_a_Ransa_Transferencia  │
└──────────┬──────────────────┘
           │ JMS
           ▼
┌─────────────────────┐
│   procesaB1aRansa   │
│  (B1 SL → Ransa API)│
└─────────────────────┘

Ransa
  │ POST /ransaproxy/entrada
  ▼
┌─────────────────────┐
│  entradaGenerica    │
└──────────┬──────────┘
           │ JMS
           ▼
┌─────────────────────┐
│    Q_Ransa_a_B1     │
└──────────┬──────────┘
           │ JMS
           ▼
┌─────────────────────┐
│   procesaRansaAB1   │
│  (Ransa → B1 SL)    │
└─────────────────────┘
```

---

## 5. Checklist para agregar un nuevo endpoint o cola

- [ ] Definir el path HTTPS y el sistema origen.
- [ ] Definir el tipo de autenticación (RoleBased, ClientCertificate, Basic).
- [ ] Crear la cola JMS correspondiente en el tenant.
- [ ] Verificar que la cola sea `Non-Exclusive` si requiere reintentos con headers.
- [ ] Actualizar el iFlow de entrada para encolar en la nueva cola.
- [ ] Crear o actualizar el iFlow consumidor.
- [ ] Actualizar este catálogo.
