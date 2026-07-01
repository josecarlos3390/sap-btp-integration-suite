import 'dotenv/config';
import axios from 'axios';
const base = process.env.CPI_DESTINATION_BASE_URL.replace(/\/+$/, '');
const tokenUrl = process.env.CPI_DESTINATION_TOKEN_URL;
const clientId = process.env.CPI_DESTINATION_CLIENT_ID;
const clientSecret = process.env.CPI_DESTINATION_CLIENT_SECRET;
(async () => {
  const tok = await axios.post(
    tokenUrl,
    new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );
  const auth = `${tok.data.token_type || 'Bearer'} ${tok.data.access_token}`;
  const url = `${base}/api/v1/JmsQueues?$format=json`;
  const r = await axios.get(url, { headers: { Authorization: auth }, timeout: 20000 });
  console.log(JSON.stringify(r.data, null, 2));
})().catch(e => console.error(e.message));
