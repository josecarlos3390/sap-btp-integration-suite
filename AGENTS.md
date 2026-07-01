# Notas para agentes

## Documentación de cambios recientes

- **Fix de reintentos JMS + mails en `solicitudTransfSAPB1`**: ver [`docs/reintentos-jms-mail-fix.md`](docs/reintentos-jms-mail-fix.md).
  - Incluye causas raíz, cambios en el iFlow, cómo se aplicaron por API OData, scripts de utilidad y lecciones aprendidas.

## Utilidades disponibles

- `update-iflow.js`: aplica los fixes documentados y redeploya el iFlow.
- `validate-iflow.js`: descarga el artefacto activo y valida que los fixes estén presentes.
- `check-deploy.js`: consulta estado de una tarea de deploy.
- `check-runtime.js`: consulta estado del artefacto en runtime.
