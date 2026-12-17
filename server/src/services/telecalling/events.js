// Takes in Superfone's event notifications: store, answer, then process. A
// failed one is tried again, and given up on ("dead") after MAX_ATTEMPTS.
const crypto = require('crypto');
const CallEvent = require('../../models/TelecallingCallEvent');
const calls = require('./calls');

const MAX_ATTEMPTS = 5;
const STUCK_AFTER = 5 * 60 * 1000; // a server that stopped half way through
const RECORDING_FIELD = 'cdr_recording_url';

/** The same body always gives the same text, whatever the order of its keys. */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** MongoDB field names may not begin with "$" or hold a dot. */
function safeKeys(value) {
  if (Array.isArray(value)) return value.map(safeKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.replace(/^\$|\./g, '_'), safeKeys(v)]));
}

/**
 * Stores one notification. Only call events are used, so only their bodies are
 * kept; the others carry contact details this system has no need for.
 * @returns the new record, or null if this delivery was already stored
 */
async function store(body) {
  const { [RECORDING_FIELD]: recordingUrl, ...rest } = body;
  // the link and its expiry differ between deliveries of the same recording
  const { cdr_recording_url_expires_at: _expiry, ...identity } = rest;
  const used = calls.CALL_EVENTS.includes(body.event);
  try {
    return await CallEvent.create({
      dedupeKey: crypto.createHash('sha256').update(stable(identity)).digest('hex'),
      event: body.event,
      payload: used ? safeKeys(rest) : undefined,
      recordingUrl: used && typeof recordingUrl === 'string' ? recordingUrl : undefined,
      state: used ? 'received' : 'ignored',
    });
  } catch (e) {
    if (e.code === 11000) return null;
    throw e;
  }
}

/** Processes one stored event, if it is due and nobody else has taken it. */
async function processEvent(id, now = new Date()) {
  const event = await CallEvent.findOneAndUpdate(
    {
      _id: id,
      $or: [
        { state: { $in: ['received', 'failed'] }, nextAttemptAt: { $lte: now } },
        { state: 'processing', lockedAt: { $lt: new Date(now.getTime() - STUCK_AFTER) } },
      ],
    },
    { state: 'processing', lockedAt: now, $inc: { attempts: 1 } },
    { new: true }
  ).select('+recordingUrl').lean();
  if (!event) return false;
  try {
    const call = await calls.applyEvent(event.event, event.payload, event.recordingUrl);
    await CallEvent.updateOne({ _id: id }, { state: 'processed', call: call._id, $unset: { lastError: 1, lockedAt: 1, recordingUrl: 1 } });
    return true;
  } catch (e) {
    console.error(`[telecalling] event ${id} failed (attempt ${event.attempts}):`, e.message);
    await CallEvent.updateOne({ _id: id }, {
      state: event.attempts >= MAX_ATTEMPTS ? 'dead' : 'failed',
      lastError: String(e.message).slice(0, 500),
      nextAttemptAt: new Date(now.getTime() + event.attempts ** 2 * 60 * 1000),
      $unset: { lockedAt: 1 },
    });
    return false;
  }
}

/** Everything waiting for another try. */
async function processDue(now = new Date()) {
  const due = await CallEvent.find({
    $or: [
      { state: { $in: ['received', 'failed'] }, nextAttemptAt: { $lte: now } },
      { state: 'processing', lockedAt: { $lt: new Date(now.getTime() - STUCK_AFTER) } },
    ],
  }).sort({ createdAt: 1 }).limit(200).select('_id').lean();
  let done = 0;
  for (const { _id } of due) if (await processEvent(_id, now)) done += 1;
  return done;
}

module.exports = { MAX_ATTEMPTS, store, processEvent, processDue };
