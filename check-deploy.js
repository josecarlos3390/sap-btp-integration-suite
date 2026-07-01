import 'dotenv/config';
import axios from 'axios';

const baseUrl = process.env.CPI_DESTINATION_BASE_URL.replace(/\/+$/, '');
const tokenUrl = process.env.CPI_DESTINATION_TOKEN_URL;
const clientId = process.env.CPI_DESTINATION_CLIENT_ID;
const clientSecret = process.env.CPI_DESTINATION_CLIENT_SECRET;
const taskId = process.argv[2] || '5236d793-b469-464a-52de-93f740ca5f9d';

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
  const auth = await getToken();
  const url = `${baseUrl}/api/v1/BuildAndDeployStatus('${taskId}')`;
  const resp = await axios.get(url, { headers: { Authorization: auth } });
  console.log(JSON.stringify(resp.data, null, 2));
}

main().catch((e) => {
  console.error(e.response?.status, e.response?.statusText, JSON.stringify(e.response?.data).slice(0, 500));
});
