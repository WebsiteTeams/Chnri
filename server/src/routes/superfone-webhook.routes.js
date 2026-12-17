// Where Superfone sends call events. It does not sign them, so the dashboard is
// set to add a secret header:  Authorization: Bearer <SUPERFONE_WEBHOOK_SECRET>
// It does not retry either, so an event is stored before the reply.
const crypto = require('crypto');
const express = require('express');
const events = require('../services/telecalling/events');
const { asyncHandler, HttpError } = require('../utils/helpers');

const router = express.Router();
const MIN_SECRET = 24;
// Superfone's event names are plain words such as CDR_RECORDING_AVAILABLE; anything else is not from them
const EVENT_NAME = /^[A-Za-z0-9_.:-]{1,60}$/;

const digest = (value) => crypto.createHash('sha256').update(value).digest();

/** Checked before the body is read. */
function authenticate(req, _res, next) {
  const secret = (process.env.SUPERFONE_WEBHOOK_SECRET || '').trim();
  if (secret.length < MIN_SECRET) return next(new HttpError(503, 'Not available'));
  if (!crypto.timingSafeEqual(digest(req.get('authorization') || ''), digest(`Bearer ${secret}`))) return next(new HttpError(401, 'Not authorised'));
  return next();
}

router.post('/', authenticate, express.json({ limit: '256kb' }), asyncHandler(async (req, res) => {
  const body = req.body;
  if (!body || Array.isArray(body) || typeof body.event !== 'string' || !EVENT_NAME.test(body.event)) {
    throw new HttpError(400, 'Not a Superfone event');
  }
  const stored = await events.store(body);
  res.json({ received: true, duplicate: !stored });
  if (stored && stored.state === 'received') {
    events.processEvent(stored._id).catch((e) => console.error('[telecalling] event processing failed:', e.message));
  }
}));

module.exports = router;
