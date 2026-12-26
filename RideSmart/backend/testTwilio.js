import 'dotenv/config';

const phone = process.argv[2];

const auth = Buffer.from(
  process.env.TWILIO_ACCOUNT_SID + ':' +
  process.env.TWILIO_AUTH_TOKEN
).toString('base64');

const url =
  'https://verify.twilio.com/v2/Services/' +
  process.env.TWILIO_VERIFY_SERVICE_SID +
  '/Verifications';

try {
  const response = await fetch(url, {
    method: 'POST',

    headers: {
      Authorization: 'Basic ' + auth,
      'Content-Type': 'application/x-www-form-urlencoded'
    },

    body: new URLSearchParams({
      To: phone,
      Channel: 'sms'
    }),

    signal: AbortSignal.timeout(15000)
  });

  const data = await response.json();

  console.log('HTTP Status:', response.status);
  console.log('Twilio Error Code:', data.code || 'None');
  console.log('Verification Status:', data.status);
  console.log('Has Verification SID:', Boolean(data.sid));

} catch (error) {
  console.log('Connection Error:', error.cause?.code || error.message);
}