const axios = require('axios');
const fs = require('fs');
require('dotenv/config');

(async () => {
  const tokenUrl = process.env.CPI_DESTINATION_TOKEN_URL;
  const clientId = process.env.CPI_DESTINATION_CLIENT_ID;
  const clientSecret = process.env.CPI_DESTINATION_CLIENT_SECRET;
  const baseUrl = process.env.CPI_DESTINATION_BASE_URL.replace(/\/+$/, '');
  const apiBase = `${baseUrl}/api/v1`;
  const params = new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret });
  const tr = await axios.post(tokenUrl, params, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const auth = 'Bearer ' + tr.data.access_token;
  const url = `${apiBase}/IntegrationDesigntimeArtifacts(Id='solicitudTransfSAPB1',Version='1.0.0')/$value`;
  const r = await axios.get(url, {
    headers: { Authorization: auth, Accept: 'application/zip' },
    responseType: 'arraybuffer'
  });
  fs.writeFileSync('current-artifact.zip', Buffer.from(r.data));
  console.log('downloaded', r.data.length, 'bytes, status', r.status);
})().catch(e => {
  console.error(e.response ? e.response.status + ' ' + JSON.stringify(e.response.data) : e.message);
  process.exit(1);
});
