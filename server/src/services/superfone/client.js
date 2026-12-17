// The only code that talks to Superfone. Endpoints, parameters and responses are
// those in https://docs.superfone.dev (click-to-call "trigger call" and
// "get call info"). The API key stays here: it is never sent to a browser,
// logged or put in an error message.
const { HttpError } = require('../../utils/helpers');

const DEFAULT_BASE = 'https://prod-api.superfone.co.in/superfone';
const TIMEOUT_MS = 10000;

const apiKey = () => (process.env.SUPERFONE_API_KEY || '').trim();
const baseUrl = () => (process.env.SUPERFONE_BASE_URL || '').trim().replace(/\/+$/, '') || DEFAULT_BASE;
const configured = () => Boolean(apiKey());

/** An error from placing or reading a call. `unknown` means Superfone may still
 *  have acted on the request. */
function fail(status, message, unknown = false) {
  const error = new HttpError(status, message);
  error.unknown = unknown;
  return error;
}

const MESSAGES = {
  400: [502, 'Superfone did not accept these phone numbers'],
  401: [503, 'Superfone refused the API key. Ask your administrator to check it.'],
  403: [503, 'This feature is not enabled on the Superfone account'],
  404: [422, 'Superfone does not recognise this number. Ask your administrator to check your Superfone number.'],
  429: [429, 'Too many calls just now. Try again in a minute.'],
};

async function get(path, query) {
  if (!configured()) throw fail(503, 'Superfone calling is not set up');
  const url = new URL(baseUrl() + path);
  // a test run must never reach the real service
  if (process.env.NODE_ENV === 'test' && !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw fail(503, 'Superfone calling is not set up');
  }
  for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value);
  let res;
  try {
    res = await fetch(url, { headers: { 'x-api-key': apiKey() }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  } catch (e) {
    console.error(`[superfone] ${path.split('/')[1]} request failed: ${e.name}`);
    throw fail(502, 'Superfone did not answer. Check your phone before trying again.', true);
  }
  if (!res.ok) {
    console.error(`[superfone] ${path.split('/')[1]} answered ${res.status}`);
    const [status, message] = MESSAGES[res.status] || [502, 'Superfone could not do this just now'];
    throw fail(status, message, res.status >= 500);
  }
  const body = await res.json().catch(() => null);
  if (!body?.data) throw fail(502, 'Superfone sent an unexpected answer', true);
  return body.data;
}

/** Notifies the team member's Superfone app to dial the customer. Success means
 *  the app was told, not that anyone answered. Numbers are E.164. */
async function triggerCall({ customerNumber, userNumber }) {
  const data = await get('/api/customer/click-2-call', { customer_number: customerNumber, user_number: userNumber, call_action: 'START' });
  if (data.sentSuccess !== true) throw fail(502, 'Superfone could not reach your phone. Open the Superfone app and try again.');
  return { requestUuid: typeof data.request_uuid === 'string' ? data.request_uuid : undefined };
}

/** One call's record, including a temporary recording link. */
const getCallInfo = (requestUuid) => get(`/api/call-info/${encodeURIComponent(requestUuid)}`);

module.exports = { configured, triggerCall, getCallInfo };
