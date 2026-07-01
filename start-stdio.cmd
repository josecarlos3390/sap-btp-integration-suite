@echo off
cd /d D:\ProyectosPython\sap-cpi-mcp-server
node -r dotenv/config node_modules/odata-mcp-proxy/dist/cli.js
