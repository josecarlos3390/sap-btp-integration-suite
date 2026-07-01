# SAP BTP Integration Suite — Proyecto de integración SAP B1 ↔ Ransa

Este repositorio contiene los artefactos, documentación y utilidades para la integración entre **SAP Business One** y el sistema externo **Ransa** mediante **SAP Integration Suite / Cloud Integration** en SAP BTP.

> **Estado actual:** en desarrollo. El flujo de salida SAP B1 → API externa está construido y validado; el flujo de retorno API externa → SAP B1 está en etapa de diseño.

---

## 1. Objetivo del proyecto

Automatizar el intercambio de documentos entre SAP Business One y Ransa:

- **SAP B1 → Ransa:** cuando se crea una Solicitud de Traspaso en SAP B1, el sistema la envía a SAP Integration Suite, que la encola, enriquece los datos desde el Service Layer de B1 y la envía a la API de Ransa.
- **Ransa → SAP B1:** cuando Ransa genera registros que deben reflejarse en SAP B1, envía un mensaje a otro endpoint de SAP Integration Suite, que luego crea/actualiza el documento correspondiente en SAP B1.

---

## 2. Arquitectura general

```text
┌─────────────────┐     HTTPS      ┌──────────────────────────────┐
│  SAP Business   │ ─────────────► │  SAP Integration Suite       │
│  One            │                │  (Cloud Integration)         │
│                 │ ◄───────────── │                              │
└─────────────────┘     HTTPS      │  ┌────────────────────────┐  │
                                   │  │ iFlow: entradaGenerica │  │
┌─────────────────┐     HTTPS      │  │  /b1proxy/...          │  │
│     Ransa       │ ─────────────► │  │  /ransaproxy/...       │  │
│                 │                │  └───────────┬────────────┘  │
│                 │ ◄───────────── │              │ JMS           │
└─────────────────┘     HTTPS      │              ▼               │
                                   │  ┌────────────────────────┐  │
                                   │  │ Colas JMS              │  │
                                   │  │ Q_B1_a_Ransa_*         │  │
                                   │  │ Q_Ransa_a_B1           │  │
                                   │  └───────────┬────────────┘  │
                                   │              │               │
                                   │  ┌───────────▼───────────┐   │
                                   │  │ iFlows de procesamiento│   │
                                   │  │ - procesaB1aRansa     │   │
                                   │  │ - procesaRansaAB1     │   │
                                   │  └────────────────────────┘   │
                                   └──────────────────────────────┘
```

### Principios de diseño

- **Desacoplamiento por colas JMS:** los iFlows de entrada responden rápido y encolan; los iFlows de procesamiento trabajan asíncronamente.
- **Reintentos controlados:** ante errores transitorios, el mensaje se reintenta un número limitado de veces antes de ir a una cola de error.
- **Mínimo número de iFlows:** dado el límite del plan starter (10 iFlows personalizados), se busca que un mismo iFlow atienda varios tipos de documento mediante enrutamiento interno.
- **Observabilidad:** se utiliza Message Processing Logs (MPL), Data Stores de auditoría y notificaciones por correo.

---

## 3. iFlows del proyecto

| iFlow | Archivo fuente | Estado | Descripción |
|-------|---------------|--------|-------------|
| `encolaDesdeServiceLayer` | `encola-current-extracted/` | ✅ Activo | Recibe peticiones HTTPS desde SAP B1 y las encola en `Q_PurchaseRequests`. |
| `solicitudTransfSAPB1` | `solicitudTransfSAPB1_current/` | ✅ Activo | Lee `Q_PurchaseRequests`, consulta B1 Service Layer, transforma y envía a la API externa. |
| `entradaGenerica` | *por diseñar* | 📝 Diseño | iFlow unificado que recibirá mensajes de B1 y de Ransa en endpoints separados. |
| `procesaB1aRansa` | *por diseñar* | 📝 Diseño | Procesa documentos B1 → Ransa (transferencias, pedidos, etc.). |
| `procesaRansaAB1` | *por diseñar* | 📝 Diseño | Procesa documentos Ransa → B1. |

---

## 4. Estructura del repositorio

```
sap-cpi-mcp-server/
├── docs/                           # Documentación técnica
│   ├── reintentos-jms-mail-fix.md  # Fix de retry + mails
│   ├── retry-jms-cpi-lecciones.md  # Patrón reutilizable de retry JMS
│   ├── iflow-connections-analysis.md # Análisis de conexiones BPMN
│   ├── encola-desde-service-layer.md # Flujo HTTPS → JMS de entrada
│   ├── b1-modelo-datos.md          # Entidades de SAP B1 usadas
│   └── catalogo-endpoints-colas.md # Endpoints y colas del proyecto
├── solicitudTransfSAPB1_current/   # Código fuente del iFlow B1 → externo
├── encola-current-extracted/       # Código fuente del iFlow HTTPS → JMS
├── old/                            # Backups y pruebas históricas
├── *.js / *.cjs / *.mjs            # Scripts de utilidad para deploy y monitoreo
├── api-config.json                 # Configuración del MCP server
├── manifest.yml                    # Manifest de Cloud Foundry
├── xs-security.json                # Configuración de seguridad XSUAA
├── LEARNINGS.md                    # Lecciones aprendidas
├── AGENTS.md                       # Notas para agentes
├── README-DEPLOY.md                # Guía de despliegue del MCP server
├── propuesta-cotizacion.md         # Propuesta comercial del proyecto
└── README.md                       # Este archivo
```

---

## 5. Utilidades disponibles

| Script | Uso |
|--------|-----|
| `update-iflow.js` | Aplica fixes documentados y redeploya `solicitudTransfSAPB1`. |
| `validate-iflow.js` | Descarga el artefacto activo y valida que los fixes estén presentes. |
| `check-deploy.js` | Consulta estado de una tarea de deploy. |
| `check-runtime.js` | Consulta estado del artefacto en runtime. |
| `monitor-retries.js` | Clasifica runs de mensajes RETRY y detecta envío de mails. |
| `delete-queue-messages.cjs` | Elimina mensajes de colas JMS. |
| `list-jms-queues.mjs` | Lista colas JMS del tenant. |
| `mpl-logs.cjs` | Consulta Message Processing Logs. |

---

## 6. Base de conocimiento

El conocimiento del proyecto se acumula en:

- **`LEARNINGS.md`** — resumen ejecutivo y enlaces a documentos detallados.
- **`docs/`** — documentación técnica profunda por tema.
- **Código fuente de los iFlows** en `solicitudTransfSAPB1_current/` y `encola-current-extracted/`.

Ver también:

- [Fix de reintentos JMS + mails](docs/reintentos-jms-mail-fix.md)
- [Patrón de retry controlado con JMS](docs/retry-jms-cpi-lecciones.md)
- [Análisis de conexiones del iFlow](docs/iflow-connections-analysis.md)
- [Guía de despliegue del MCP server](README-DEPLOY.md)

---

## 7. Estado actual y próximos pasos

### Hecho
- Flujo HTTPS → JMS de entrada (`encolaDesdeServiceLayer`).
- Flujo JMS → SAP B1 Service Layer → API externa de prueba (`solicitudTransfSAPB1`).
- Manejo de errores con reintentos JMS, mails y cola de error.
- Servidor MCP en configuración local; pendiente deploy en Cloud Foundry.
- Propuesta de cotización inicial.

### Pendiente
- Definir endpoint real de la API de Ransa y sus payloads.
- Diseñar el flujo de retorno Ransa → SAP B1.
- Consolidar iFlows de entrada en uno solo (`entradaGenerica`).
- Diseñar iFlows genéricos de procesamiento (`procesaB1aRansa`, `procesaRansaAB1`).
- Desplegar servidor MCP en Cloud Foundry.

---

## 8. Notas de seguridad

- No subir credenciales. `.env`, `default-env.json` y `node_modules/` están ignorados en `.gitignore`.
- Los archivos de iFlow (`.iflw`) pueden contener URLs, correos y referencias a credenciales de seguridad de SAP CI. Asegurarse de que el repositorio remoto sea privado si se incluyen.
- Rotar credenciales si en algún momento el repositorio se hace público.
