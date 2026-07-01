# Modelo de datos de SAP Business One utilizado

Este documento describe las entidades del **Service Layer de SAP Business One** que utiliza el proyecto de integración.

---

## 1. Service Layer de SAP B1

SAP Business One expone una API REST llamada **Service Layer** bajo la ruta base:

```
https://<host>:<puerto>/b1s/v1/
```

### Flujo de autenticación

1. **Login:** `POST /b1s/v1/Login` con `CompanyDB`, `UserName` y `Password`.
2. La respuesta devuelve una cookie de sesión (`B1SESSION`) y un token (`ROUTEID`).
3. Las siguientes llamadas deben incluir la cookie de sesión.
4. Opcionalmente se puede enviar `x-api-key` si el proxy o el Service Layer lo requiere.

> Las credenciales se almacenan de forma segura en el **Secure Store** de SAP Cloud Integration y se leen mediante `SecureStoreService` en los scripts Groovy.

---

## 2. Entidades utilizadas

### 2.1 InventoryTransferRequests (Solicitudes de traspaso de stock)

| Propiedad | Valor |
|-----------|-------|
| ObjType | `67` |
| Entidad Service Layer | `InventoryTransferRequests` |
| Método de consulta | `GET /b1s/v1/InventoryTransferRequests(<DocEntry>)` |
| Método de creación | `POST /b1s/v1/InventoryTransferRequests` |

#### Campos típicos devueltos por el Service Layer

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `DocEntry` | Integer | Identificador único del documento. |
| `DocNum` | Integer | Número de documento. |
| `DocDate` | String (fecha) | Fecha del documento. |
| `DueDate` | String (fecha) | Fecha de vencimiento. |
| `FromWarehouse` | String | Almacén origen. |
| `ToWarehouse` | String | Almacén destino. |
| `Comments` | String | Comentarios. |
| `DocumentLines` | Array | Líneas del documento con artículos, cantidades, almacenes, etc. |

#### Ejemplo de respuesta simplificada

```json
{
  "DocEntry": 12345,
  "DocNum": 1001,
  "DocDate": "2026-06-26",
  "DueDate": "2026-06-30",
  "FromWarehouse": "ALM-01",
  "ToWarehouse": "ALM-02",
  "Comments": "Solicitud de traspaso generada automáticamente",
  "DocumentLines": [
    {
      "LineNum": 0,
      "ItemCode": "ART-001",
      "Quantity": 10.0,
      "FromWarehouseCode": "ALM-01",
      "WarehouseCode": "ALM-02"
    }
  ]
}
```

#### Transformación esperada

El iFlow `solicitudTransfSAPB1` toma esta respuesta, la transforma mediante scripts Groovy y genera el payload que la API de Ransa espera recibir.

---

## 3. Entidades previstas para futuras integraciones

| Entidad | ObjType | Uso previsto |
|---------|---------|--------------|
| `Orders` (Pedidos de cliente) | `17` | Envío de pedidos desde SAP B1 hacia Ransa. |
| `PurchaseOrders` (Órdenes de compra) | `22` | Posible integración de compras. |
| `InventoryTransferRequests` | `67` | Actualmente en uso para traspasos. |

> La lista se ampliará a medida que se definan más documentos a integrar.

---

## 4. Payload mínimo enviado desde SAP B1

El sistema origen (SAP B1) debe enviar al endpoint HTTPS de entrada al menos:

```json
{
  "docEntry": 12345,
  "objType": 67,
  "transType": 1
}
```

| Campo | Descripción |
|-------|-------------|
| `docEntry` | Identificador del documento en SAP B1. |
| `objType` | Tipo de objeto SAP B1 (`67` = InventoryTransferRequest). |
| `transType` | Tipo de transacción (valor interno del proyecto). |

Con estos datos, el iFlow consumidor puede consultar el documento completo en el Service Layer.

---

## 5. Consideraciones para el flujo de retorno (Ransa → SAP B1)

Para el flujo inverso se deberá definir:

- Qué documentos de SAP B1 se crearán/actualizarán (por ejemplo, confirmaciones de traspaso, pedidos, entradas de mercancía).
- El mapping entre el payload de Ransa y las entidades del Service Layer.
- Validaciones previas (existencia del documento, duplicados, campos obligatorios).

---

## 6. Referencias

- [Service Layer Reference de SAP Business One](https://help.sap.com/docs/SAP_BUSINESS_ONE/service_layer/frameset.htm)
- [Análisis de conexiones del iFlow actual](iflow-connections-analysis.md)
- [Scripts Groovy del iFlow `solicitudTransfSAPB1`](../solicitudTransfSAPB1_current/src/main/resources/script/)
