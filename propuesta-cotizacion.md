# Propuesta técnica y cotización
## Integración SAP Business One ↔ Sistema externo vía SAP Integration Suite

**Cliente:** *[Nombre del cliente]*  
**Proyecto:** Conectividad de solicitudes de traspaso con API externa  
**Fecha:** 2026-06-26  
**Elaborado por:** Equipo de integración SAP BTP

---

## 1. Resumen ejecutivo

Se propone formalizar la integración desarrollada en SAP BTP utilizando **SAP Integration Suite / Cloud Integration**, con el siguiente alcance:

| Entregable | Estado |
|------------|--------|
| Configuración inicial del tenant SAP BTP e Integration Suite | A realizar |
| Flujo **SAP Business One → API externa** (Solicitud de traspaso) | **Desarrollado y validado**; se cotiza su puesta a punto, documentación y entrega productiva |
| Flujo **API externa → SAP Business One** (respuesta / actualización) | **Fuera de alcance inicial**; se estima para una fase posterior |
| Servidor MCP sobre SAP Integration Suite | A configurar y desplegar |

---

## 2. Alcance del presente entregable

### 2.1 Flujo actual desarrollado (SAP B1 → API externa)

El iFlow `solicitudTransfSAPB1` (paquete `sapb1Ransa`) ya fue construido y probado. Sus componentes principales son:

1. **Recepción por HTTPS** (`encolaDesdeServiceLayer`) expone el endpoint `/b1proxy/solicitudtransferencia` y encola el mensaje en `Q_PurchaseRequests`.
2. **Proceso principal** (`solicitudTransfSAPB1`):
   - Lectura JMS desde `Q_PurchaseRequests`.
   - Autenticación contra el **Service Layer de SAP Business One** (login + cookie de sesión).
   - Consulta del documento `InventoryTransferRequests` por `DocEntry`.
   - Transformación del JSON recibido al formato esperado por la API externa.
   - Envío HTTP POST al endpoint destino (actualmente simulado con `httpbin.org/status/500` para validación de errores).
   - Registro de éxito en **Data Store** `ControlSolicitudesCompra`.
3. **Manejo de errores**:
   - Subproceso de excepción + Local Integration Process `ManejoDeError`.
   - Contador de reintentos persistente en `RetryCounterStore` (fallback a headers JMS `SAPJMSRetries` / `JMSXDeliveryCount`).
   - Envío de **Mail 1** en el primer error.
   - Reintentos automáticos JMS.
   - Envío de **Mail 2** al agotar reintentos, restauración del payload original y envío a cola de error `Q_PurchaseRequests_Error`.
4. **Scripts Groovy** desarrollados: `script2` a `script8` y `script10`.

### 2.2 Servidor MCP (Model Context Protocol) para SAP Integration Suite

Se desplegará el servidor `odata-mcp-proxy` sobre **Cloud Foundry en SAP BTP**, exponiendo las APIs OData de SAP Cloud Integration como herramientas MCP para administración y monitoreo:

- Listar y consultar paquetes de integración, iFlows, artefactos en runtime.
- Consultar Message Processing Logs (MPL), Data Stores, Variables.
- Realizar operaciones controladas de lectura/escritura sobre el tenant.
- Conexión con **Kimi Code CLI** vía endpoint `/mcp`.

---

## 3. Supuestos y precondiciones

- El cliente dispone de un **Global Account de SAP BTP** con entorno Cloud Foundry habilitado.
- Se contrata la capacidad **Integration Suite / Cloud Integration** con plan `integration-flow`.
- El cliente facilita:
  - Credenciales de acceso al **Service Layer de SAP Business One**.
  - Especificación técnica (URL, método, headers, payload, autenticación) de la **API externa real**.
  - Servidor SMTP y credenciales para notificaciones por correo.
  - Usuarios de BTP con permisos para crear subaccounts, destinations, service instances y role collections.
- El endpoint de prueba `httpbin.org/status/500` será reemplazado por el endpoint productivo de la API externa.

---

## 4. Estimación de esfuerzo

### 4.1 Fase 1 — Configuración inicial de SAP BTP e Integration Suite

| Actividad | Horas estimadas |
|-----------|-----------------|
| Revisión de arquitectura y entitlements en BTP | 2 |
| Creación/configuración del subaccount y espacio Cloud Foundry | 2 |
| Activación de SAP Integration Suite (capacidad Cloud Integration) | 2 |
| Creación de instancia de servicio **Process Integration Runtime** y service key | 2 |
| Configuración de **Destination** `CPI_DESTINATION` (OAuth2 Client Credentials) | 2 |
| Creación de JMS queues (`Q_PurchaseRequests`, `Q_PurchaseRequests_Error`) | 2 |
| Gestión de credenciales de seguridad (User Credentials / Secure Parameters para B1, SMTP, API externa) | 4 |
| Asignación de roles y colecciones (`AuthGroup_IntegrationDeveloper`, etc.) | 2 |
| Pruebas de conectividad base y validación de tokens OAuth | 2 |
| **Subtotal Fase 1** | **20 h** |

> **Rango estimado:** 16 – 24 horas.

### 4.2 Fase 2 — Construcción y entrega del flujo SAP B1 → API externa

Aunque el flujo ya fue desarrollado y validado en ambiente de pruebas, se cotiza el esfuerzo necesario para llevarlo a producción de forma robusta, documentada y soportada:

| Actividad | Horas estimadas |
|-----------|-----------------|
| Diseño técnico del iFlow y revisión de mapeos de datos | 4 |
| Modelado BPMN del proceso principal (JMS, login B1, consulta, transformación, llamada API externa) | 8 |
| Desarrollo de scripts Groovy (extracción de campos, manejo de sesión, transformaciones, logging) | 12 |
| Configuración de adapters HTTP, JMS y Mail | 4 |
| Implementación de manejo de errores, reintentos JMS, Data Store de contador y cola de error | 8 |
| Configuración de Data Stores (`ControlSolicitudesCompra`, `ControlSolicitudesCompraError`) | 3 |
| Pruebas unitarias, de integración y de reintentos | 8 |
| Ajustes y estabilización (resolución de issues de headers JMS, contador, mails) | 6 |
| Documentación técnica y entrega de guía de operación | 4 |
| Deploy productivo y validación final | 3 |
| **Subtotal Fase 2** | **60 h** |

> **Rango estimado:** 48 – 72 horas.

### 4.3 Fase 3 — Configuración y despliegue del servidor MCP

| Actividad | Horas estimadas |
|-----------|-----------------|
| Preparación del proyecto `odata-mcp-proxy` y ajuste de `api-config.json` | 3 |
| Configuración de `manifest.yml`, `xs-security.json` y servicios de BTP (destination, connectivity, xsuaa) | 4 |
| Despliegue en Cloud Foundry (`cf push`) | 2 |
| Configuración de roles y asignaciones de seguridad | 2 |
| Configuración del cliente Kimi Code CLI (`kimi mcp add`) | 2 |
| Pruebas de conectividad y validación de herramientas MCP | 4 |
| Documentación de uso y mantenimiento | 3 |
| **Subtotal Fase 3** | **20 h** |

> **Rango estimado:** 16 – 24 horas.

---

## 5. Integración inversa: API externa → SAP Business One (futura)

Actualmente **no está desarrollada**. Se contempla como una segunda fase una vez que se estabilice el flujo de salida.

### Alcance preliminar

- Recepción de mensajes desde la API externa vía HTTPS o JMS.
- Validación del payload entrante.
- Autenticación contra SAP Business One Service Layer.
- Creación/actualización de documentos en SAP B1 (por ejemplo, confirmaciones de traspaso).
- Manejo de errores, reintentos y notificaciones por correo.
- Registro en Data Store de auditoría.

### Estimación preliminar

| Actividad | Horas estimadas |
|-----------|-----------------|
| Análisis y diseño del flujo entrante | 4 |
| Desarrollo del iFlow y mapeos | 16 |
| Scripts de validación y transformación | 8 |
| Pruebas de integración con API externa y B1 | 8 |
| Documentación y deploy | 4 |
| **Subtotal fase inversa (estimado)** | **40 h** |

> **Rango estimado:** 32 – 48 horas.  
> *Esta estimación será refinada cuando se disponga de la especificación técnica completa de la API externa.*

---

## 6. Resumen de horas

| Fase | Horas base | Rango estimado |
|------|-----------:|---------------:|
| 1. Configuración inicial SAP BTP / Integration Suite | 20 h | 16 – 24 h |
| 2. Flujo SAP B1 → API externa (entrega productiva) | 60 h | 48 – 72 h |
| 3. Servidor MCP sobre Integration Suite | 20 h | 16 – 24 h |
| **Total alcance inicial** | **100 h** | **80 – 120 h** |
| 4. Flujo API externa → SAP B1 (fase posterior) | 40 h | 32 – 48 h |

---

## 7. Inversión estimada

A continuación se presenta una estimación de costos con base en una **tarifa referencial de USD 100 / hora**. El valor final debe ajustarse a la tarifa comercial acordada con el cliente.

| Fase | Horas base | Inversión base (USD) | Rango estimado (USD) |
|------|-----------:|---------------------:|---------------------:|
| 1. Configuración inicial SAP BTP / Integration Suite | 20 h | 2,000 | 1,600 – 2,400 |
| 2. Flujo SAP B1 → API externa | 60 h | 6,000 | 4,800 – 7,200 |
| 3. Servidor MCP sobre Integration Suite | 20 h | 2,000 | 1,600 – 2,400 |
| **Total alcance inicial** | **100 h** | **10,000** | **8,000 – 12,000** |
| 4. Flujo API externa → SAP B1 (fase posterior) | 40 h | 4,000 | 3,200 – 4,800 |

### Condiciones generales

- Los valores son estimaciones; cualquier cambio de alcance se gestionará mediante un adendum.
- No incluyen costos de licenciamiento de SAP BTP ni SAP Integration Suite (son responsabilidad del cliente).
- No incluyen viáticos ni servicios de terceros.
- Se recomienda reservar un **10 % – 15 % de horas de gestión de proyecto** sobre el total.

---

## 8. Exclusiones

- Licenciamiento y entitlements de SAP BTP.
- Desarrollo o modificación de la API externa.
- Configuración de red, firewalls o VPN del cliente.
- Capacitación de usuarios finales (puede cotizarse por separado).
- Soporte productivo continuo (puede contratarse posteriormente).

---

## 9. Plan de trabajo sugerido

| Semana | Actividades |
|--------|-------------|
| 1 | Configuración de BTP, Integration Suite, destinations, JMS queues y credenciales. |
| 2 – 3 | Refinamiento del iFlow SAP B1 → API externa, ajuste al endpoint real, pruebas de integración. |
| 4 | Despliegue del servidor MCP, configuración de seguridad y conexión con Kimi CLI. |
| 4 (final) | Documentación, entrega y reunión de cierre de la fase inicial. |
| Posterior | Diseño y desarrollo del flujo API externa → SAP B1. |

---

## 10. Próximos pasos

1. Validar con el cliente el alcance, supuestos y tarifa horaria.
2. Reemplazar el endpoint de prueba `httpbin.org` por el endpoint real de la API externa.
3. Acordar fecha de inicio de la configuración del tenant SAP BTP.
4. Programar sesión de kick-off para levantar credenciales y accesos.

---

*Documento generado con base en el proyecto `sap-cpi-mcp-server` y la documentación técnica de los iFlows `encolaDesdeServiceLayer` y `solicitudTransfSAPB1`.*
