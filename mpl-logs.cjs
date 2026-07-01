const axios = require('axios');
const qs = require('querystring');
require('dotenv').config();

async function main() {
  const tokenRes = await axios.post(
    process.env.CPI_DESTINATION_TOKEN_URL,
    qs.stringify({ grant_type: 'client_credentials' }),
    {
      auth: { username: process.env.CPI_DESTINATION_CLIENT_ID, password: process.env.CPI_DESTINATION_CLIENT_SECRET },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );
  const token = tokenRes.data.access_token;
  const apiBase = 'https://8b24e96etrial.it-cpitrial06.cfapps.us10-001.hana.ondemand.com/api/v1';
  const filter = "IntegrationArtifact/Id eq 'solicitudTransfSAPB1'";
  const corr = process.argv[2];
  const url = corr
    ? `${apiBase}/MessageProcessingLogs?$filter=${encodeURIComponent(filter + " and CorrelationId eq '" + corr + "'")}&$orderby=LogEnd desc&$top=30`
    : `${apiBase}/MessageProcessingLogs?$filter=${encodeURIComponent(filter)}&$orderby=LogEnd desc&$top=30`;
  const r = await axios.get(url, { headers: { Authorization: 'Bearer ' + token } });
  console.log(JSON.stringify(r.data, null, 2));
}

main().catch(e => { console.error(e.response?.status, e.response?.data || e.message); process.exit(1); });
