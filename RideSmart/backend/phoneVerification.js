import { randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import { indiaPhone, fail } from './bookingRules.js';

// OTP storage and rate limits
const pending = new Map();
const accountLimits = new Map();
const phoneLimits = new Map();

const WAIT = 60 * 1000;
const CODE_TTL = 10 * 60000;
const PROOF_TTL = 10 * 60000;
const LIMIT_TTL = 15 * 60000;

const MAX_SENDS = 5;
const MAX_CHECKS = 5;

// Check OTP mode
export function otpMode() {
  if (
    process.env.OTP_MODE === 'demo' &&
    process.env.NODE_ENV === 'development' &&
    process.env.JWT_SECRET
  ) {
    return 'demo';
  }

  if (
    ['twilio', 'sms'].includes(process.env.OTP_MODE) &&
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_VERIFY_SERVICE_SID
  ) {
    return 'twilio';
  }

  return 'disabled';
}

// Available OTP channels
export function otpChannels() {
  const mode = otpMode();

  if (mode === 'demo') return ['sms', 'whatsapp'];
  if (mode !== 'twilio') return [];

  return process.env.TWILIO_WHATSAPP_ENABLED === 'true'
    ? ['sms', 'whatsapp']
    : ['sms'];
}

// Hash demo OTP
const digest = (code, id, phone) =>
  createHmac('sha256', process.env.JWT_SECRET)
    .update(id + '|' + phone + '|' + code)
    .digest();

// Twilio Verify API URL
const verifyRoot = () =>
  'https://verify.twilio.com/v2/Services/' +
  process.env.TWILIO_VERIFY_SERVICE_SID;

// Remove expired records
function cleanup(map, now) {
  for (const [key, value] of map) {
    if (value.expires <= now && !value.busy) {
      map.delete(key);
    }
  }
}

// Create or retrieve rate limit record
function rate(map, key, now) {
  const old = map.get(key);

  if (old && old.expires > now) return old;

  if (map.size >= 2000 && !old) {
    throw fail(429, 'Too many verification requests. Try again later.');
  }

  return {
    sends: 0,
    checks: 0,
    lastSend: 0,
    expires: now + LIMIT_TTL
  };
}

// Check request limits
function checkLimit(entry, now) {
  if (
    entry.sends >= MAX_SENDS ||
    entry.checks >= MAX_CHECKS
  ) {
    throw fail(429, 'OTP limit reached. Try again in 15 minutes.');
  }

  if (entry.sends && now - entry.lastSend < WAIT) {
    const seconds = Math.ceil(
      (WAIT - (now - entry.lastSend)) / 1000
    );

    throw fail(
      429,
      'Wait ' + seconds + ' seconds before requesting another OTP.'
    );
  }
}

// Make a secure Twilio API request
async function twilioPost(url, body) {
  const auth = Buffer.from(
    process.env.TWILIO_ACCOUNT_SID +
    ':' +
    process.env.TWILIO_AUTH_TOKEN
  ).toString('base64');

  const operation = url.endsWith('/VerificationCheck')
    ? 'Verify code'
    : url.endsWith('/Verifications')
      ? 'Send OTP'
      : 'Booking SMS';

  try {
    const reply = await fetch(url, {
      method: 'POST',

      headers: {
        Authorization: 'Basic ' + auth,
        'Content-Type': 'application/x-www-form-urlencoded'
      },

      body: new URLSearchParams(body),

      signal: AbortSignal.timeout(10000)
    });

    // Display actual Twilio error code safely
    if (!reply.ok) {
      const data = await reply.json().catch(() => null);

      const code = Number.isInteger(data?.code)
        ? data.code
        : 'unavailable';

      console.warn(
        '[Twilio ' + operation + '] HTTP ' +
        reply.status +
        ' | Twilio error code: ' +
        code
      );

      throw Object.assign(
        Error('Provider request failed'),
        { providerStatus: reply.status }
      );
    }

    return await reply.json();

  } catch (error) {
    if (!error.providerStatus) {
      const known = [
        'ENOTFOUND',
        'EAI_AGAIN',
        'ECONNREFUSED',
        'ECONNRESET',
        'ETIMEDOUT',
        'UND_ERR_CONNECT_TIMEOUT',
        'UND_ERR_SOCKET',
        'CERT_HAS_EXPIRED',
        'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        'SELF_SIGNED_CERT_IN_CHAIN'
      ];

      const networkCode = known.includes(error.cause?.code)
        ? error.cause.code
        : error.name === 'TimeoutError'
          ? 'TIMEOUT'
          : error.name === 'SyntaxError'
            ? 'INVALID_JSON'
            : 'NETWORK_OR_RESPONSE_ERROR';

      console.warn(
        '[Twilio ' + operation + '] ' + networkCode
      );
    }

    throw Object.assign(
      fail(503, 'OTP provider is unavailable. Please try again.'),
      { providerStatus: error.providerStatus }
    );
  }
}

// Send OTP through SMS or WhatsApp
export async function sendOtp(id, raw, channel = 'sms') {

  const phone = indiaPhone(raw);
  const mode = otpMode();

  if (!phone) {
    throw fail(
      400,
      'Enter a valid 10-digit Indian mobile number (+91).'
    );
  }

  if (mode === 'disabled') {
    throw fail(503, 'OTP is not configured.');
  }

  // Check whether actual Auth Token is added
  if (
    mode === 'twilio' &&
    [
      'your_auth_token',
      'your_actual_auth_token',
      '{TWILIO_AUTH_TOKEN}'
    ].includes(process.env.TWILIO_AUTH_TOKEN.trim())
  ) {
    console.warn(
      '[Twilio configuration] Auth Token is still a placeholder.'
    );

    throw fail(
      503,
      'Replace the Auth Token placeholder in backend .env and restart the backend.'
    );
  }

  if (!otpChannels().includes(channel)) {
    throw fail(400, 'Choose an available OTP delivery method.');
  }

  const now = Date.now();

  [pending, accountLimits, phoneLimits].forEach(
    map => cleanup(map, now)
  );

  const old = pending.get(id);

  if (old?.busy) {
    throw fail(409, 'Another verification request is in progress.');
  }

  if (pending.size >= 2000 && !old) {
    throw fail(429, 'Too many verification requests.');
  }

  const account = rate(accountLimits, id, now);
  const number = rate(phoneLimits, phone, now);

  checkLimit(account, now);
  checkLimit(number, now);

  if (
    number.owner &&
    number.owner !== id &&
    number.ownerUntil > now
  ) {
    throw fail(
      429,
      'A verification is already pending for this number.'
    );
  }

  for (const entry of [account, number]) {
    entry.sends++;
    entry.lastSend = now;
    entry.expires = now + LIMIT_TTL;
  }

  number.owner = id;
  number.ownerUntil = now + CODE_TTL;

  accountLimits.set(id, account);
  phoneLimits.set(phone, number);

  const record = {
    phone,
    mode,
    channel,
    codeUntil: 0,
    verifiedUntil: 0,
    expires: now + LIMIT_TTL,
    busy: true
  };

  pending.set(id, record);

  try {

    // Local development demo
    if (mode === 'demo') {

      const code = String(randomInt(100000, 1000000));

      record.hash = digest(code, id, phone);
      record.codeUntil = now + CODE_TTL;

      console.log(
        '[DEVELOPMENT DEMO ONLY] OTP ending ' +
        phone.slice(-4) +
        ': ' +
        code
      );

    } else {

      // Send real OTP using Twilio Verify
      const result = await twilioPost(
        verifyRoot() + '/Verifications',
        {
          To: phone,
          Channel: channel
        }
      );

      // Validate the provider response
      if (
        result?.status !== 'pending' ||
        !result?.sid ||
        result?.to !== phone
      ) {
        console.warn(
          '[Twilio Send OTP] Unexpected response: pending=' +
          String(result?.status === 'pending') +
          ', hasVerificationId=' +
          String(Boolean(result?.sid)) +
          ', matchesNumber=' +
          String(result?.to === phone)
        );

        throw Error('Provider did not start verification');
      }

      record.sid = result.sid;

      // OTP expiry cannot be extended by resending
      // the same Twilio verification
      record.codeUntil =
        number.sid === record.sid
          ? number.codeUntil
          : now + CODE_TTL;

      number.sid = record.sid;
      number.codeUntil = record.codeUntil;

      if (record.codeUntil <= Date.now()) {
        throw Error('Provider verification expired');
      }

      number.ownerUntil = record.codeUntil;
    }

    if (
      pending.get(id) !== record ||
      otpMode() !== mode
    ) {
      throw fail(409, 'Verification changed. Request a new code.');
    }

    return {
      mode,
      channel,
      phone,
      resendAfter: 60,
      expiresIn: Math.max(
        0,
        Math.floor((record.codeUntil - Date.now()) / 1000)
      )
    };

  } catch (error) {

    record.codeUntil = 0;
    record.hash = null;
    record.sid = null;

    if (error.status === 409) throw error;

    if (error.providerStatus === 429) {
      throw fail(
        429,
        'Provider request limit reached. Please try again later.'
      );
    }

    throw fail(
      503,
      channel === 'whatsapp'
        ? 'WhatsApp OTP could not be requested. Choose SMS and retry after 60 seconds.'
        : 'SMS OTP could not be requested. Check your number or try again in 60 seconds.'
    );

  } finally {
    record.busy = false;
  }
}

// Verify OTP
export async function verifyOtp(id, raw, code) {

  const phone = indiaPhone(raw);
  const record = pending.get(id);
  const now = Date.now();

  if (
    !phone ||
    !record ||
    record.phone !== phone ||
    record.mode !== otpMode() ||
    record.codeUntil <= now ||
    record.verifiedUntil
  ) {
    throw fail(
      400,
      'OTP expired or unavailable. Request a fresh code.'
    );
  }

  if (
    typeof code !== 'string' ||
    !/^\d{6}$/.test(code)
  ) {
    throw fail(400, 'Enter the six-digit OTP.');
  }

  if (record.busy) {
    throw fail(409, 'Another verification request is in progress.');
  }

  const account = accountLimits.get(id);
  const number = phoneLimits.get(phone);

  if (
    !account ||
    !number ||
    account.expires <= now ||
    number.expires <= now ||
    number.owner !== id
  ) {
    throw fail(400, 'Request a fresh verification code.');
  }

  if (
    account.checks >= MAX_CHECKS ||
    number.checks >= MAX_CHECKS
  ) {
    throw fail(
      429,
      'Maximum OTP attempts reached. Try again in 15 minutes.'
    );
  }

  account.checks++;
  number.checks++;

  account.expires = now + LIMIT_TTL;
  number.expires = now + LIMIT_TTL;

  record.busy = true;

  try {

    let correct = false;

    // Verify local demo OTP
    if (record.mode === 'demo' && record.hash) {

      correct = timingSafeEqual(
        record.hash,
        digest(code, id, phone)
      );

    } else if (
      record.mode === 'twilio' &&
      record.sid
    ) {

      let result;

      // Verify real OTP through Twilio
      try {

        result = await twilioPost(
          verifyRoot() + '/VerificationCheck',
          {
            VerificationSid: record.sid,
            Code: code
          }
        );

      } catch (error) {

        if (error.providerStatus === 404) {
          record.codeUntil = 0;

          throw fail(
            400,
            'OTP expired or attempts exhausted. Request a fresh code.'
          );
        }

        if (error.providerStatus === 429) {
          throw fail(
            429,
            'Provider verification limit reached.'
          );
        }

        if (error.providerStatus === 400) {
          throw fail(400, 'Incorrect or expired OTP.');
        }

        throw error;
      }

      correct =
        result.status === 'approved' &&
        result.to === phone &&
        result.sid === record.sid;
    }

    if (!correct) {
      throw fail(
        400,
        'Incorrect OTP. Check the code and try again.'
      );
    }

    if (
      pending.get(id) !== record ||
      otpMode() !== record.mode ||
      record.codeUntil <= Date.now()
    ) {
      throw fail(
        400,
        'Verification expired. Request a fresh code.'
      );
    }

    // Create one-time booking approval
    record.verifiedUntil = Date.now() + PROOF_TTL;
    record.expires = record.verifiedUntil;

    record.hash = null;
    record.sid = null;
    record.codeUntil = 0;

    number.ownerUntil = 0;

    return {
      phone,
      mode: record.mode,
      channel: record.channel,
      expiresIn: PROOF_TTL / 1000
    };

  } finally {
    record.busy = false;
  }
}

// Allow only one booking per successful verification
export function consumeVerification(id, raw) {

  const record = pending.get(id);
  const phone = indiaPhone(raw);

  if (
    !phone ||
    record?.phone !== phone ||
    record.mode !== otpMode() ||
    record.busy ||
    !record.verifiedUntil ||
    record.verifiedUntil <= Date.now()
  ) {
    throw fail(
      400,
      'Verify the booking mobile number first.'
    );
  }

  // Prevent OTP verification from being reused
  pending.delete(id);

  return {
    phone,
    mode: record.mode === 'demo'
      ? 'demo'
      : record.channel
  };
}

// Optional booking confirmation SMS
export async function bookingSms(ride) {

  if (ride.phoneVerification === 'demo') {
    return 'demo_no_sms';
  }

  if (
    otpMode() !== 'twilio' ||
    !process.env.TWILIO_MESSAGING_SERVICE_SID
  ) {
    return 'not_configured';
  }

  try {

    const short = value =>
      String(value || '').replace(/\s+/g, ' ').slice(0, 60);

    const message = await twilioPost(
      'https://api.twilio.com/2010-04-01/Accounts/' +
      process.env.TWILIO_ACCOUNT_SID +
      '/Messages.json',
      {
        To: ride.contactPhone,

        MessagingServiceSid:
          process.env.TWILIO_MESSAGING_SERVICE_SID,

        Body:
          'RideSmart AI: Booking ' +
          String(ride._id).slice(-8).toUpperCase() +
          ' received. Pickup: ' +
          short(ride.pickup) +
          '. Destination: ' +
          short(ride.destination) +
          '. Offer: INR ' +
          ride.fare +
          '. Waiting for driver offers.'
      }
    );

    return ['failed', 'undelivered'].includes(message.status)
      ? 'failed'
      : 'submitted';

  } catch {
    return 'failed';
  }
}