// Email delivery behind one small interface, so the provider can change
// without touching the callers.
//
//   MAIL_PROVIDER   smtp (default when SMTP_HOST is set) | none
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM
//
// A provider is "configured" only when its settings are present. Nothing here
// pretends to send: if nothing is configured, `send` is not called at all and
// the caller records the message as skipped.
//
// send(message) resolves ONLY after the provider accepted the message and
// returns { messageId }. It throws an Error with `.temporary = true` for
// failures worth retrying (network, 4xx from the SMTP server) and
// `.temporary = false` for permanent ones (bad address, rejected, 5xx).
let override = null; // tests inject a transport here

const providerName = () => {
  const named = String(process.env.MAIL_PROVIDER || '').trim().toLowerCase();
  if (named === 'none') return null;
  if (named && named !== 'smtp') return named; // unknown provider: reported as not configured below
  return process.env.SMTP_HOST && process.env.SMTP_USER ? 'smtp' : null;
};

const isConfigured = () => {
  if (override) return true;
  return providerName() === 'smtp';
};

const from = () => process.env.SMTP_FROM || process.env.SMTP_USER;

function makeSmtpTransport() {
  const nodemailer = require('nodemailer');
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE) === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
}

/** Maps a transport error to temporary / permanent. */
function classify(error) {
  const code = Number(error.responseCode || 0);
  const net = ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'ECONNREFUSED', 'EDNS', 'ENOTFOUND', 'EAI_AGAIN'];
  const e = new Error(String(error.message || 'Email provider error').slice(0, 200));
  e.temporary = net.includes(error.code) || (code >= 400 && code < 500) || (!code && error.code !== 'EAUTH' && error.code !== 'EENVELOPE' && error.code !== 'EMESSAGE');
  return e;
}

async function send({ to, subject, text }) {
  const transport = override || makeSmtpTransport();
  try {
    const info = await transport.sendMail({ from: from(), to, subject: subject || 'RNI Realestate', text });
    const accepted = (info.accepted || []).length > 0 || override; // a test double may omit it
    if (!accepted) { const e = new Error('The provider did not accept the recipient'); e.temporary = false; throw e; }
    return { messageId: info.messageId || null, provider: override ? 'test' : 'smtp' };
  } catch (e) {
    if (e.temporary === false || e.temporary === true) throw e;
    throw classify(e);
  }
}

module.exports = {
  isConfigured, providerName, send,
  setTransportForTests: (t) => { override = t; },
};
