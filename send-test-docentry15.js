import 'dotenv/config';
import axios from 'axios';

async function getToken() {
  const r = await axios.post(
    process.env.CPI_DESTINATION_TOKEN_URL,
    new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.CPI_DESTINATION_CLIENT_ID,
      client_secret: process.env.CPI_DESTINATION_CLIENT_SECRET,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );
  return `${r.data.token_type || 'Bearer'} ${r.data.access_token}`;
}

async function main() {
  const auth = await getToken();
  const base = process.env.CPI_DESTINATION_BASE_URL.replace(/\/+$/, '');
  const payload = { objType: '67', docEntry: '15', transType: 'L' };
  const urls = [
    `${base}/http/b1proxy/solicitudtransferencia`,
    `${base}/b1proxy/solicitudtransferencia`,
  ];
  for (const url of urls) {
    try {
      const resp = await axios.post(url, payload, {
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        timeout: 30000,
      });
      console.log('OK', url, resp.status, resp.statusText);
    } catch (e) {
      console.log('FAIL', url, e.response?.status, e.response?.statusText, JSON.stringify(e.response?.data).slice(0, 200));
    }
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
