const axios = require('axios');
const qs = require('querystring');
require('dotenv').config();

const API_BASE = 'https://8b24e96etrial.it-cpitrial06.cfapps.us10-001.hana.ondemand.com/api/v1';

async function getToken() {
  const res = await axios.post(
    process.env.CPI_DESTINATION_TOKEN_URL,
    qs.stringify({ grant_type: 'client_credentials' }),
    {
      auth: { username: process.env.CPI_DESTINATION_CLIENT_ID, password: process.env.CPI_DESTINATION_CLIENT_SECRET },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );
  return res.data.access_token;
}

async function main() {
  const token = await getToken();
  const id = process.argv[2] || "7_540000006";
  const storeName = process.argv[3] || "RetryCounterStore";
  const integrationFlow = process.argv[4] || "";
  const type = process.argv[5] || "";
  const url = `${API_BASE}/DataStoreEntries(Id='${id}',DataStoreName='${storeName}',IntegrationFlow='${integrationFlow}',Type='${type}')`;
  // fetch csrf from same URL
  const csrfRes = await axios.get(url, { headers: { Authorization: `Bearer ${token}`, 'x-csrf-token': 'fetch' } });
  const csrf = csrfRes.headers['x-csrf-token'];
  const cookies = csrfRes.headers['set-cookie'];
  console.log('CSRF', csrf, 'cookies', cookies);
  const r = await axios.delete(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-csrf-token': csrf,
      Cookie: cookies ? cookies.join('; ') : '',
    },
  });
  console.log(r.status, r.data);
}

main().catch(e => { console.error(e.response?.status, e.response?.data || e.message); process.exit(1); });
