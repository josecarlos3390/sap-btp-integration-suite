require('dotenv').config();
const axios = require('axios');
(async () => {
  const tokenUrl = process.env.CPI_DESTINATION_TOKEN_URL;
  const clientId = process.env.CPI_DESTINATION_CLIENT_ID;
  const clientSecret = process.env.CPI_DESTINATION_CLIENT_SECRET;
  const baseUrl = process.env.CPI_DESTINATION_BASE_URL;
  const { data: tok } = await axios.post(tokenUrl, 'grant_type=client_credentials', { auth: { username: clientId, password: clientSecret } });
  const auth = `Bearer ${tok.access_token}`;

  const arg = process.argv[2];
  const queueName = process.argv[3] || 'Q_PurchaseRequests';

  if (!arg) {
    console.log('Uso:');
    console.log(`  node delete-queue-messages.cjs <MessageGuid-a-conservar> [queueName]`);
    console.log(`  node delete-queue-messages.cjs --all [queueName]`);
    console.log(`\nEjemplo: conservar solo el mensaje de prueba y borrar el resto:`);
    console.log(`  node delete-queue-messages.cjs AGo5Q0iFt8P9oMHLnj_FCauLlx3p`);
    process.exit(1);
  }

  const keepMplId = arg === '--all' ? null : arg;
  const deleteAll = arg === '--all';

  const listUrl = `${baseUrl}/api/v1/MessagingQueues('${queueName}')/MessagingMessages?$format=json`;
  const { data } = await axios.get(listUrl, { headers: { Authorization: auth, Accept: 'application/json' } });
  const messages = data.d.results;

  console.log(`Found ${messages.length} messages in ${queueName}`);
  for (const m of messages) {
    if (keepMplId && m.mplId === keepMplId) {
      console.log(`KEEP  ${m.mplId} | retryCount=${m.retryCount}`);
      continue;
    }
    if (!deleteAll && !keepMplId) {
      console.log(`SKIP  ${m.mplId} | retryCount=${m.retryCount} (usar --all para borrar todos)`);
      continue;
    }
    try {
      const deleteUrl = `${baseUrl}/api/v1/MessagingMessages(jmsMessageId='${m.jmsMessageId}',queueName='${m.queueName}')`;
      await axios.delete(deleteUrl, { headers: { Authorization: auth } });
      console.log(`DELETED ${m.mplId} | retryCount=${m.retryCount}`);
    } catch (e) {
      console.error(`FAILED  ${m.mplId} | ${e.response?.status} ${JSON.stringify(e.response?.data)}`);
    }
  }
})().catch(e => { console.error(e.response ? e.response.status + ' ' + JSON.stringify(e.response.data) : e.message); process.exit(1); });
