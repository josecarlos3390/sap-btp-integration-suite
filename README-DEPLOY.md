# Guía de despliegue — SAP CPI MCP Server en Kimi

Este proyecto expone las APIs OData de **SAP Cloud Integration (Integration Suite)** como herramientas MCP, para que Kimi pueda consultar y administrar iFlows, message processing logs, data stores, variables, etc.

> **Estado local actual**: proyecto creado, `odata-mcp-proxy` instalado y configurado para CPI. Falta crear la BTP Destination apuntando a tu tenant de Integration Suite y desplegar en Cloud Foundry.

---

## 1. Prerrequisitos de herramientas

| Herramienta | Estado |
|-------------|--------|
| `cf` CLI | ✅ Instalado en `C:\Users\jdiaz\btp-tools\cf.exe` |
| Node.js | ✅ v24.14.0 (con warning de engine por `@sap/xsenv`, pero funciona) |

Verifica:

```powershell
cf --version
node -v
```

---

## 2. Prerrequisitos en SAP BTP

### 2.1 Cuenta y entorno

- Tener un **Global Account** de SAP BTP.
- Tener un **Subaccount** con entorno **Cloud Foundry** habilitada.
- Tener **SAP Integration Suite** con la capacidad **Cloud Integration** activada y configurada.

### 2.2 BTP Destination para CPI

Crea una destination a nivel de **subaccount** (BTP Cockpit → Destinations):

| Campo | Valor |
|-------|-------|
| **Name** | `CPI_DESTINATION` |
| **Type** | `HTTP` |
| **URL** | `https://<tu-tenant>.it-cpiXXX.cfapps.<region>.hana.ondemand.com` |
| **Proxy Type** | `Internet` |
| **Authentication** | `OAuth2ClientCredentials` |
| **Client ID** | *desde el service key de tu tenant CPI* |
| **Client Secret** | *desde el service key de tu tenant CPI* |
| **Token Service URL** | `https://<tu-tenant>.it-cpiXXX.cfapps.<region>.hana.ondemand.com/oauth/token` |

> **Tip**: el `clientId`/`clientSecret` y la URL del token se obtienen creando un **Process Integration Runtime** service instance con plan `integration-flow` y luego generando una service key. Asegúrate de que el rol asignado tenga permisos para las OData APIs (p. ej. `AuthGroup_IntegrationDeveloper`).

Si quieres usar otro nombre de destination, cámbialo en `api-config.json` en la propiedad `destination`.

---

## 3. Despliegue con Cloud Foundry CLI

Desde la raíz de este proyecto (`D:\ProyectosPython\sap-cpi-mcp-server`):

```powershell
# 1. Login en Cloud Foundry
cf login -a https://api.cfapps.<region>.hana.ondemand.com -o <org> -s <space>

# 2. Crear las instancias de servicio requeridas
cf create-service destination lite sap-cpi-mcp-server-destination
cf create-service connectivity lite sap-cpi-mcp-server-connectivity
cf create-service xsuaa application sap-cpi-mcp-server-xsuaa -c xs-security.json

# 3. Desplegar la aplicación
cf push
```

El `manifest.yml` despliega la app como `sap-cpi-mcp-server`, usa `odata-mcp-proxy` en modo HTTP, y vincula los servicios de destination, connectivity y xsuaa.

Tras el despliegue:

- Verifica que la app esté `started`:
  ```powershell
  cf app sap-cpi-mcp-server
  ```
- Prueba el health check:
  ```powershell
  curl https://sap-cpi-mcp-server.cfapps.<region>.hana.ondemand.com/health
  ```

### 3.1 Asignar roles

Ve a BTP Cockpit → Security → Role Collections y asigna a tu usuario una colección basada en una de estas plantillas del `xs-security.json`:

- `CPIViewer` — solo lectura.
- `CPIEditor` — lectura y escritura.

---

## 4. Configurar Kimi Code CLI

Una vez conocida la URL pública de la app:

```powershell
kimi mcp add --transport http cpi https://sap-cpi-mcp-server.cfapps.<region>.hana.ondemand.com/mcp
```

> El endpoint MCP expuesto por `odata-mcp-proxy` en modo HTTP es `/mcp`.

Verifica la conexión:

```powershell
kimi mcp test cpi
kimi mcp list
```

Dentro de una sesión interactiva de Kimi, usa `/mcp` para ver el servidor y las herramientas cargadas, por ejemplo:

- `IntegrationPackages_list`
- `IntegrationDesigntimeArtifacts_list`
- `MessageProcessingLogs_list`
- `DataStoreEntries_list`

---

## 5. Notas importantes

- **No subas credenciales**: `.env` y `default-env.json` están ignorados en `.gitignore`.
- **Warning de motor Node.js**: `odata-mcp-proxy` usa `@sap/xsenv@4.2.0`, que declara compatibilidad hasta Node 20. Tu entorno tiene Node 24. La instalación funcionó, pero si ves errores de runtime, considera usar **Node 20**.
- **Seguridad**: Kimi pedirá confirmación antes de ejecutar operaciones de escritura (`create`, `update`, `delete`).

---

## 6. Referencias

- Repositorio `odata-mcp-proxy`: <https://github.com/lemaiwo/odata-mcp-proxy>
- Paquete npm: <https://www.npmjs.com/package/odata-mcp-proxy>
- Blog de introducción: <https://community.sap.com/t5/technology-blog-posts-by-members/odata-mcp-proxy-introduction/ba-p/14348684>
- Documentación MCP de Kimi CLI: <https://moonshotai.github.io/kimi-cli/en/customization/mcp.md>
