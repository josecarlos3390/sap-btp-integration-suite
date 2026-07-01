require('dotenv').config();
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');

const execAsync = promisify(exec);

const ARTIFACT_ID = 'solicitudTransfSAPB1';
const VERSION = 'Active';
const baseUrl = process.env.CPI_DESTINATION_BASE_URL.replace(/\/+$/, '');
const tokenUrl = process.env.CPI_DESTINATION_TOKEN_URL;
const clientId = process.env.CPI_DESTINATION_CLIENT_ID;
const clientSecret = process.env.CPI_DESTINATION_CLIENT_SECRET;

async function getToken() {
  const r = await axios.post(
    tokenUrl,
    new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );
  return `${r.data.token_type || 'Bearer'} ${r.data.access_token}`;
}

async function main() {
  const sourceDir = 'solicitudTransfSAPB1_current';
  const auth = await getToken();
  const apiBase = `${baseUrl}/api/v1`;
  const metaUrl = `${apiBase}/IntegrationDesigntimeArtifacts(Id='${ARTIFACT_ID}',Version='${VERSION}')`;

  const zipPath = path.join(process.cwd(), `tmp-deploy-${Date.now()}.zip`);
  const topEntries = fs.readdirSync(sourceDir).join(' ');
  await execAsync(`tar -acf "${zipPath}" -C "${sourceDir}" ${topEntries}`);
  console.log('Packaged', zipPath, fs.statSync(zipPath).size, 'bytes');

  const csrfResp = await axios.get(metaUrl, {
    headers: { Authorization: auth, 'x-csrf-token': 'fetch' },
  });
  const csrfToken = csrfResp.headers['x-csrf-token'];
  if (!csrfToken) throw new Error('No CSRF token');

  const metaResp = await axios.get(metaUrl, { headers: { Authorization: auth } });
  const actualVersion = metaResp.data.d.Version || VERSION;
  const putUrl = `${apiBase}/IntegrationDesigntimeArtifacts(Id='${ARTIFACT_ID}',Version='${actualVersion}')`;
  console.log('Uploading version', actualVersion);

  const b64 = fs.readFileSync(zipPath).toString('base64');
  const putResp = await axios.put(
    putUrl,
    { ArtifactContent: b64 },
    {
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json',
        'x-csrf-token': csrfToken,
        'If-Match': '*',
      },
    }
  );
  console.log('Upload', putResp.status, putResp.statusText);

  const deployResp = await axios.post(
    `${apiBase}/DeployIntegrationDesigntimeArtifact?Version='${actualVersion}'&Id='${ARTIFACT_ID}'`,
    {},
    { headers: { Authorization: auth, 'x-csrf-token': csrfToken } }
  );
  console.log('Deploy', deployResp.status, deployResp.statusText);
  console.log('Task:', JSON.stringify(deployResp.data).substring(0, 200));

  fs.rmSync(zipPath, { force: true });
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  if (err.response) {
    console.error('Status:', err.response.status, err.response.statusText);
    const text = Buffer.isBuffer(err.response.data)
      ? err.response.data.toString('utf8', 0, 2000)
      : JSON.stringify(err.response.data);
    console.error('Body:', text);
  }
  process.exit(1);
});
