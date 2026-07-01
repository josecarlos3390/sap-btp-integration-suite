import 'dotenv/config';
import axios from 'axios';
(async () => {
  const t = await axios.post(process.env.CPI_DESTINATION_TOKEN_URL, new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.CPI_DESTINATION_CLIENT_ID, client_secret: process.env.CPI_DESTINATION_CLIENT_SECRET }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const auth = `Bearer ${t.data.access_token}`;
  const base = process.env.CPI_DESTINATION_BASE_URL.replace(/\/+$/, '');
  const url = `${base}/api/v1/BuildAndDeployStatus`;
  const r = await axios.get(url, { headers: { Authorization: auth, Accept: 'application/json' } });
  console.log(JSON.stringify(r.data.d.results.slice(0, 10), null, 2));
})().catch(e => { console.error(e.response?.status, e.response?.statusText, e.response?.data?.toString().slice(0,500)); process.exit(1); });
