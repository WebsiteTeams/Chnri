// How much of Video Studio an account may use. The server decides; nothing the
// browser says about a plan is believed. Administrators are not limited.
//
// An account with a plan that includes Video Studio uses that plan's videos.
// Every other account uses the free allowance the administrator set (or nothing,
// when a plan is required). One version of a video is charged once, however often
// its render is retried, and given back once if it is never delivered.
const { StudioUsage, StudioCounter, StudioSettings } = require('../../models/VideoStudio');
const { UserSubscription } = require('../../models/Subscription');
const User = require('../../models/User');
const { HttpError } = require('../../utils/helpers');

const DEFAULTS = {
  disabledTemplates: [], premiumTemplates: [], allowedFormats: ['9:16', '16:9', '1:1'],
  maxVoiceBytes: 10 * 1024 * 1024, maxVoiceSeconds: 180, concurrency: 1,
  requirePlan: false, freeVideosPerMonth: 10, rendersPerDay: 10, regenerationsPerProject: 10,
  maxStoredVideos: 20, retentionDays: 0, aiVoice: true, ownVoice: true, aiCharactersPerMonth: 20000,
  costPerMillionChars: null, // what the voice provider charges, entered by the administrator
};

async function settings() {
  const row = (await StudioSettings.findOne({ key: 'studio' }).lean()) || {};
  const out = {};
  for (const [k, v] of Object.entries(DEFAULTS)) out[k] = row[k] ?? v;
  return out;
}

const month = (d = new Date()) => d.toISOString().slice(0, 7);
const day = (d = new Date()) => d.toISOString().slice(0, 10);
const denied = (message, code) => Object.assign(new HttpError(403, message), { code });
const isAdmin = (user) => user?.role === 'admin';

const planOf = (userId, now = new Date()) => UserSubscription.find({ user: userId, status: 'ACTIVE', startsAt: { $lte: now }, endsAt: { $gt: now }, 'features.videoStudio': true }).sort({ endsAt: 1 }).lean();

/** Adds `n` to a counter only while it stays within `max`. Safe against two requests at once. */
async function take(key, max, n = 1) {
  if (n > max) return false;
  await StudioCounter.init(); // the unique key is what makes the upsert safe
  for (let i = 0; i < 2; i += 1) {
    try {
      await StudioCounter.findOneAndUpdate({ key, used: { $lte: max - n } }, { $inc: { used: n } }, { upsert: true });
      return true;
    } catch (e) {
      if (e.code !== 11000) throw e; // the row exists: either full, or made a moment ago by another request
    }
  }
  return false;
}
const give = (key, n = 1) => StudioCounter.updateOne({ key, used: { $gte: n } }, { $inc: { used: -n } });
const usedOf = async (key) => (await StudioCounter.findOne({ key }).lean())?.used || 0;

/** Charges one video for this version. A second call for a version already charged changes nothing. */
async function charge(user, versionId) {
  if (isAdmin(user)) return;
  const key = String(versionId);
  const existing = await StudioUsage.findOne({ key }).lean();
  if (existing && !existing.refunded) return;
  const s = await settings();
  const dayKey = `day:${user._id}:${day()}`;
  if (!(await take(dayKey, s.rendersPerDay))) throw denied(`You can make ${s.rendersPerDay} videos a day. Please try again tomorrow.`, 'DAILY_LIMIT');
  let subscription = null; let counter = null;
  try {
    const plans = await planOf(user._id);
    if (plans.length) {
      for (const p of plans) {
        const got = await UserSubscription.findOneAndUpdate({ _id: p._id, status: 'ACTIVE', $expr: { $lt: ['$videoUsed', '$videoQuota'] } }, { $inc: { videoUsed: 1 } });
        if (got) { subscription = p._id; break; }
      }
      if (!subscription) throw denied('Your plan has no videos left.', 'QUOTA_EXHAUSTED');
    } else {
      if (s.requirePlan) throw denied('You need an active plan that includes Video Studio.', 'NO_PLAN');
      counter = `video:${user._id}:${month()}`;
      if (!(await take(counter, s.freeVideosPerMonth))) throw denied(`You have used all ${s.freeVideosPerMonth} videos for this month.`, 'QUOTA_EXHAUSTED');
    }
    await StudioUsage.findOneAndUpdate({ key }, { key, user: user._id, subscription, counter, refunded: false }, { upsert: true });
  } catch (e) {
    await give(dayKey);
    throw e;
  }
}

/** Gives the video back when it is never delivered. At most once per charge. */
async function refund(versionId) {
  const t = await StudioUsage.findOneAndUpdate({ key: String(versionId), refunded: false }, { refunded: true });
  if (!t) return false;
  if (t.subscription) await UserSubscription.updateOne({ _id: t.subscription, videoUsed: { $gt: 0 } }, { $inc: { videoUsed: -1 } });
  else if (t.counter) await give(t.counter);
  return true;
}

/** Reserves provider characters before they are sent. Returns a function that gives them back. */
async function takeCharacters(ownerId, n) {
  const user = await User.findById(ownerId).select('role').lean();
  const s = await settings();
  const key = `tts:${ownerId}:${month()}`;
  const max = isAdmin(user) ? Number.MAX_SAFE_INTEGER : s.aiCharactersPerMonth;
  if (!(await take(key, max, n))) throw denied('You have reached this month’s AI voice limit.', 'AI_VOICE_LIMIT');
  return () => give(key, n);
}

/** The template, the format and the voice must be ones this account may use. */
async function assertAllowed(user, { template, aspect, voiceMode }) {
  const s = await settings();
  if (template && s.disabledTemplates.includes(template)) throw new HttpError(400, 'This template is not available.');
  if (aspect && !s.allowedFormats.includes(aspect)) throw new HttpError(400, `The ${aspect} format is not available.`);
  if (voiceMode === 'ai' && !s.aiVoice) throw new HttpError(400, 'AI voice-over is turned off.');
  if (voiceMode === 'own' && !s.ownVoice) throw new HttpError(400, 'Own-voice recordings are turned off.');
  if (template && !isAdmin(user) && s.premiumTemplates.includes(template) && !(await planOf(user._id)).length) throw denied('This template needs a plan that includes Video Studio.', 'PREMIUM_TEMPLATE');
  return s;
}

/** What the person has left, for the screen. */
async function summary(user) {
  const s = await settings();
  const plans = isAdmin(user) ? [] : await planOf(user._id);
  const base = { unlimited: isAdmin(user), maxStoredVideos: s.maxStoredVideos, retentionDays: s.retentionDays, formats: s.allowedFormats, aiVoice: s.aiVoice, ownVoice: s.ownVoice };
  if (isAdmin(user)) return base;
  const quota = plans.length ? plans.reduce((n, p) => n + p.videoQuota, 0) : (s.requirePlan ? 0 : s.freeVideosPerMonth);
  const used = plans.length ? plans.reduce((n, p) => n + p.videoUsed, 0) : await usedOf(`video:${user._id}:${month()}`);
  return {
    ...base, source: plans.length ? 'plan' : (s.requirePlan ? 'none' : 'free'), quota, used, remaining: Math.max(0, quota - used),
    today: { used: await usedOf(`day:${user._id}:${day()}`), max: s.rendersPerDay },
    aiCharacters: { used: await usedOf(`tts:${user._id}:${month()}`), max: s.aiCharactersPerMonth },
  };
}

module.exports = { DEFAULTS, settings, charge, refund, takeCharacters, assertAllowed, summary, planOf, month, take, give };
