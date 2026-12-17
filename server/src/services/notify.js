const mongoose = require('mongoose');
const Property = require('../models/Property');
const User = require('../models/User');
const Project = require('../models/Project');
const ServiceOffering = require('../models/ServiceOffering');
const Favorite = require('../models/Favorite');
const Lead = require('../models/Lead');
const Notification = require('../models/Notification');
const Outbox = require('../models/Outbox');
const SavedSearch = require('../models/SavedSearch');
const PriceHistory = require('../models/PriceHistory');

const money = (n) => {
  const v = Number(n || 0);
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2).replace(/\.?0+$/, '')} Lac`;
  return `₹${v.toLocaleString('en-IN')}`;
};

const crypto = require('crypto');
const mail = require('./mail');

const smtpConfigured = () => mail.isConfigured();
const whatsappConfigured = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);

/**
 * An in-app notice. The listing it is about may be given as `property_id` or
 * `property` (an id string/ObjectId or a populated document): both spellings
 * were in use, and only `property_id` was read, so notices lost their link.
 */
const idOf = (v) => (v && typeof v === 'object' && v._id ? v._id : v) || null;
async function notify({ user_id, kind, title, body = null, link = null, property_id = null, property = null }) {
  await Notification.create({
    user: user_id,
    kind,
    title,
    body,
    link,
    property: idOf(property_id) || idOf(property),
  });
}

/**
 * Puts a message in the outbox. `priority` (higher first) lets a person's own
 * message overtake a backlog of bot messages. A `dedupeKey` makes queueing the
 * same thing twice a no-op: the existing row's id is returned.
 */
async function queueMessage({ channel, to, subject = null, body, template = null,
  lead_id = null, property_id = null, created_by = null, priority = 0, dedupe_key = null }) {
  try {
    const r = await Outbox.create({
      channel,
      toAddress: to,
      subject,
      body,
      template,
      lead: lead_id,
      property: property_id,
      createdBy: created_by,
      priority,
      ...(dedupe_key ? { dedupeKey: dedupe_key } : {}),
    });
    return r._id;
  } catch (e) {
    if (e.code === 11000 && dedupe_key) return (await Outbox.findOne({ dedupeKey: dedupe_key }).select('_id').lean())._id;
    throw e;
  }
}

function whatsappLink(phone, body) {
  const digits = String(phone).replace(/\D/g, '');
  const withCode = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${withCode}?text=${encodeURIComponent(body)}`;
}

/* ------------------------------------------------------------------ delivery */

const num = (name, fallback) => { const n = Number(process.env[name]); return Number.isFinite(n) && n >= 0 ? n : fallback; };
const maxAttempts = () => Math.max(1, num('OUTBOX_MAX_ATTEMPTS', 5));
const staleMs = () => num('OUTBOX_STALE_MINUTES', 10) * 60 * 1000;
const batchSize = () => Math.max(1, Math.min(500, num('OUTBOX_BATCH_SIZE', 50)));
const sendDelayMs = () => num('OUTBOX_SEND_DELAY_MS', 0);
const BACKOFF_MIN = [1, 5, 15, 60, 240];
const backoffMs = (attempt) => BACKOFF_MIN[Math.min(attempt, BACKOFF_MIN.length) - 1] * 60 * 1000;

/** Unique to this process, so a claim can be traced to a worker. */
const WORKER = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

/** Rows a worker may take now: waiting, or a retry that has come due. */
const due = (now) => ({ $or: [{ status: 'queued' }, { status: 'retry', nextAttemptAt: { $lte: now } }] });

/**
 * A worker that died after claiming a row leaves it `processing` for ever.
 * After OUTBOX_STALE_MINUTES it is put back (or failed, if it has used up its
 * attempts). The claim is one conditional update, so two instances doing this
 * at once recover each row once.
 * Limit: if the worker died AFTER the provider accepted but BEFORE the row was
 * marked sent, the message goes out a second time. Delivery is at-least-once.
 */
async function recoverStale(now = new Date()) {
  const cutoff = new Date(now.getTime() - staleMs());
  const stuck = await Outbox.find({ status: 'processing', claimedAt: { $lt: cutoff } }).select('_id attempts').lean();
  let recovered = 0;
  for (const row of stuck) {
    const exhausted = row.attempts >= maxAttempts();
    const r = await Outbox.updateOne(
      { _id: row._id, status: 'processing', claimedAt: { $lt: cutoff } },
      exhausted
        ? { $set: { status: 'failed', error: 'The sending worker stopped and no attempts are left' }, $unset: { claimedBy: 1, claimedAt: 1 } }
        : { $set: { status: 'retry', nextAttemptAt: now, error: 'The sending worker stopped; trying again' }, $unset: { claimedBy: 1, claimedAt: 1 } }
    );
    if (r.modifiedCount) recovered += 1;
  }
  return recovered;
}

/** Takes one row for this worker: a single atomic update, so no two workers get the same row. */
const claimOne = (filter, now) => Outbox.findOneAndUpdate(
  filter,
  { $set: { status: 'processing', claimedBy: WORKER, claimedAt: now }, $inc: { attempts: 1 } },
  { sort: { priority: -1, _id: 1 }, new: true }
).lean();

const temporary = (e) => e.temporary !== false;

/** Sends a claimed row and records the outcome. The outcome writes only apply while this worker still holds the claim. */
async function deliver(row, tally) {
  const mine = { _id: row._id, status: 'processing', claimedBy: WORKER };
  const done = (set) => Outbox.updateOne(mine, { $set: set, $unset: { claimedBy: 1, claimedAt: 1 } });
  try {
    let receipt;
    if (row.channel === 'email') {
      if (!mail.isConfigured()) {
        await done({ status: 'skipped', error: 'Email provider not configured (set SMTP_HOST / SMTP_USER / SMTP_PASS)' });
        tally.skipped += 1; return;
      }
      receipt = await mail.send({ to: row.toAddress, subject: row.subject, text: row.body });
    } else {
      if (!whatsappConfigured()) {
        await done({ status: 'skipped', error: 'WhatsApp Business API not configured — use the wa.me link instead' });
        tally.skipped += 1; return;
      }
      receipt = await sendWhatsApp(row);
    }
    // only now, with the provider's confirmation, is it "sent"
    await done({ status: 'sent', sentAt: new Date(), error: null, providerMessageId: receipt?.messageId || null, provider: receipt?.provider || null });
    tally.sent += 1;
  } catch (e) {
    const message = String(e.message || 'Delivery failed').slice(0, 290);
    if (temporary(e) && row.attempts < maxAttempts()) {
      await done({ status: 'retry', error: message, nextAttemptAt: new Date(Date.now() + backoffMs(row.attempts)) });
      tally.retry += 1;
    } else {
      await done({ status: 'failed', error: message });
      tally.failed += 1;
    }
  }
}

/**
 * One delivery run: recovers abandoned rows, then claims and sends up to
 * `limit` due rows, most important first. Safe to run on several instances and
 * while a person sends a message by hand: each row has one owner at a time.
 * @returns {{sent,skipped,failed,retry,processed,pending,remaining}}
 *   pending = rows due when the run started; remaining = rows still waiting
 */
async function flushOutbox(limit = batchSize(), { delayMs = sendDelayMs() } = {}) {
  const cap = Math.max(1, Math.min(500, Number(limit) || batchSize()));
  const tally = { sent: 0, skipped: 0, failed: 0, retry: 0 };
  await recoverStale();
  const pending = await Outbox.countDocuments(due(new Date()));
  let processed = 0;
  while (processed < cap) {
    const row = await claimOne(due(new Date()), new Date());
    if (!row) break;
    processed += 1;
    await deliver(row, tally);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  }
  const remaining = await Outbox.countDocuments(due(new Date()));
  return { ...tally, processed, pending, remaining };
}

/**
 * Sends one specific message now, whatever is queued ahead of it (a person
 * pressed Send). Claimed like any other row, so a background run cannot send it too.
 */
async function dispatchOne(id) {
  const row = await claimOne({ _id: id, status: 'queued' }, new Date());
  if (!row) return null; // already taken by another worker, or not waiting
  const tally = { sent: 0, skipped: 0, failed: 0, retry: 0 };
  await deliver(row, tally);
  return tally;
}

async function sendWhatsApp(row) {
  const digits = String(row.toAddress).replace(/\D/g, '');
  const to = digits.length === 10 ? `91${digits}` : digits;
  let res;
  try {
    res = await fetch(
      `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: row.body },
        }),
      }
    );
  } catch (e) {
    const err = new Error(`WhatsApp API unreachable: ${String(e.message).slice(0, 120)}`);
    err.temporary = true; throw err;
  }
  if (!res.ok) {
    const err = new Error(`WhatsApp API ${res.status}: ${(await res.text()).slice(0, 160)}`);
    err.temporary = res.status === 429 || res.status >= 500; // other 4xx will not improve by waiting
    throw err;
  }
  let id = null;
  try { id = (await res.json())?.messages?.[0]?.id || null; } catch { /* a body is not required */ }
  return { messageId: id, provider: 'whatsapp' };
}

const FOLLOWUP_AFTER_DAYS = 3;
const MAX_FOLLOWUPS = 3;

function followupText(lead) {
  const what = lead.property_title ? `"${lead.property_title}"` : 'the property you enquired about';
  const n = lead.followupCount || 0;
  if (n === 0) {
    return `Hi ${lead.name}, this is ${lead.agent_name || 'RNI Realestate'} following up on ${what}. `
      + `Are you still looking? Happy to arrange a site visit or share similar options.`;
  }
  if (n === 1) {
    return `Hi ${lead.name}, checking in once more about ${what}. `
      + `If the budget or location has changed, tell me and I'll send fresh matches.`;
  }
  return `Hi ${lead.name}, last check from my side on ${what}. `
    + `Reply anytime if you'd like to restart the search — otherwise I won't keep messaging.`;
}

/**
 * What a follow-up message needs to name. The listing and the person following
 * up are looked up from the lead; if either is gone (listing deleted, user
 * removed) the text falls back to generic wording instead of failing.
 * The person is whoever the lead is assigned to, otherwise its receiver.
 */
function followupContext(lead) {
  const agent = lead.assignedTo && lead.assignedTo.name ? lead.assignedTo : (lead.receiver && lead.receiver.name ? lead.receiver : null);
  return {
    ...lead,
    property_title: lead.property && lead.property.title ? lead.property.title : null,
    agent_name: agent ? agent.name : null,
  };
}

async function runFollowupBot({ dryRun = false } = {}) {
  const cutoff = new Date(Date.now() - FOLLOWUP_AFTER_DAYS * 24 * 60 * 60 * 1000);
  const rows = await Lead.find({
    status: { $in: ['new', 'contacted'] },
    followupCount: { $lt: MAX_FOLLOWUPS },
    $or: [
      { lastFollowupAt: { $lt: cutoff } },
      { lastFollowupAt: null, createdAt: { $lt: cutoff } },
    ],
  })
    .populate('property', 'title slug')
    .populate('receiver', 'name')
    .populate('assignedTo', 'name')
    .sort({ temperature: -1, score: -1 })
    .limit(100)
    .lean();

  const drafted = [];
  for (const raw of rows) {
    const lead = followupContext(raw);
    const body = followupText(lead);
    drafted.push({ lead_id: lead._id, name: lead.name, phone: lead.phone, body });
    if (dryRun) continue;

    const owner = idOf(raw.receiver);
    const propertyId = idOf(raw.property);
    // claim the lead first: two runs at once must not both message it
    const claimed = await Lead.findOneAndUpdate(
      { _id: lead._id, ...(raw.followupCount ? { followupCount: raw.followupCount } : { $or: [{ followupCount: 0 }, { followupCount: { $exists: false } }] }) },
      { $inc: { followupCount: 1 }, lastFollowupAt: new Date() }
    ).select('_id').lean();
    if (!claimed) { drafted.pop(); continue; }

    await queueMessage({
      channel: 'whatsapp', to: lead.phone, body, template: 'followup',
      lead_id: lead._id, property_id: propertyId, created_by: owner,
      dedupe_key: `followup:${lead._id}:${raw.followupCount || 0}:whatsapp`,
    });
    if (lead.email) {
      await queueMessage({
        channel: 'email', to: lead.email, subject: 'Still looking for a property?',
        body, template: 'followup', lead_id: lead._id, property_id: propertyId, created_by: owner,
        dedupe_key: `followup:${lead._id}:${raw.followupCount || 0}:email`,
      });
    }
    await notify({
      user_id: owner, kind: 'followup',
      title: `Follow-up due: ${lead.name}`.slice(0, 200),
      body: `${lead.temperature?.toUpperCase() || 'COLD'} lead${lead.property_title ? ` for "${lead.property_title}"` : ''}, no contact for ${FOLLOWUP_AFTER_DAYS}+ days.`,
      link: '/dashboard/leads', property_id: propertyId,
    });
  }
  return { due: rows.length, drafted };
}

/**
 * Tells people who saved a listing that its price fell.
 *
 * Each price change is a PriceHistory row (alerted: false until announced).
 * For a listing with unannounced rows, the newest one is compared with
 *   - the price before the first unannounced row  (what people last saw), and
 *   - the row just before it                      (the last move),
 * and an alert is sent only if the newest price is lower than BOTH. So a rise,
 * an unchanged price, or a drop that was reversed again sends nothing, and
 * several drops in a row send one alert (old price -> newest price).
 * The newest row is claimed with a conditional write before anyone is told, so
 * a repeat run or a second instance cannot alert the same change twice.
 * Listings that no longer exist are skipped and their rows closed; listings
 * that are not live (pending, paused, sold...) wait until they are.
 * Who is told: users who saved the listing (Favorite) and whose account is active.
 * There is no per-user notification preference in the data model today.
 */
async function runPriceAlertBot({ dryRun = false } = {}) {
  const ids = await PriceHistory.distinct('property', { alerted: false });
  const alerts = [];
  for (const propertyId of ids) {
    const pending = await PriceHistory.find({ property: propertyId, alerted: false }).sort({ createdAt: 1, _id: 1 }).lean();
    if (!pending.length) continue;
    const latest = pending[pending.length - 1];
    const first = pending[0];
    const before = await PriceHistory.find({ property: propertyId, $or: [{ createdAt: { $lt: first.createdAt } }, { createdAt: first.createdAt, _id: { $lt: first._id } }] })
      .sort({ createdAt: -1, _id: -1 }).limit(1).lean();
    const baseline = before[0] ? before[0].price : null;
    const prevRow = pending.length > 1 ? pending[pending.length - 2].price : baseline;

    const property = await Property.findById(propertyId).select('title slug status price').lean();
    const closeAll = () => PriceHistory.updateMany({ property: propertyId, alerted: false, _id: { $in: pending.map((r) => r._id) } }, { alerted: true });
    if (!property) { if (!dryRun) await closeAll(); continue; }   // deleted listing
    if (property.status !== 'active') continue;                    // not live yet: keep for later

    const isDrop = baseline !== null && prevRow !== null && latest.price < baseline && latest.price < prevRow;
    if (!isDrop) { if (!dryRun) await closeAll(); continue; }

    const savers = await Favorite.find({ property: propertyId }).select('user').lean();
    const users = await User.find({ _id: { $in: savers.map((f) => f.user) }, status: 'active' }).select('_id').lean();
    const saved = Number(baseline) - Number(latest.price);
    alerts.push({ property_id: propertyId, title: property.title, from: baseline, to: latest.price, saved, watchers: users.length });
    if (dryRun) continue;

    const claimed = await PriceHistory.findOneAndUpdate({ _id: latest._id, alerted: false }, { alerted: true }).select('_id').lean();
    if (!claimed) { alerts.pop(); continue; } // another run took it
    await closeAll();
    for (const u of users) {
      await notify({
        user_id: u._id, kind: 'price-drop',
        title: `Price dropped ${money(saved)}`,
        body: `"${property.title}" is now ${money(latest.price)}, down from ${money(baseline)}.`.slice(0, 600),
        link: `/property/${property.slug || propertyId}`, property_id: propertyId,
      });
    }
  }
  return { drops: alerts.length, alerts };
}

async function runNewListingBot({ dryRun = false } = {}) {
  const searches = await SavedSearch.find({ alerts: true }).sort({ _id: 1 }).limit(200).lean();
  const { buildFilterFromParams } = require('./filterUtil');

  const hits = [];
  for (const s of searches) {
    const params = typeof s.params === 'string' ? JSON.parse(s.params) : s.params;
    const { filter } = await buildFilterFromParams(params);
    filter.createdAt = { $gt: s.lastRunAt || s.createdAt };

    const rows = await Property.find(filter).populate('user', 'name').sort({ createdAt: -1 }).limit(10).lean();

    hits.push({ search: s.label, user_id: s.user, matches: rows.length });
    if (dryRun) continue;

    if (rows.length) {
      await notify({
        user_id: s.user, kind: 'new-listing',
        title: `${rows.length} new match${rows.length === 1 ? '' : 'es'} for "${s.label}"`,
        body: rows.slice(0, 3).map((r) => `${r.title} — ${money(r.price)}`).join(' · '),
        link: `/properties?${new URLSearchParams(params)}`,
        property_id: rows[0]._id,
      });
    }
    await SavedSearch.findByIdAndUpdate(s._id, { lastRunAt: new Date() });
  }
  return { searches: searches.length, hits };
}

module.exports = {
  notify, queueMessage, flushOutbox, dispatchOne, recoverStale, whatsappLink,
  runFollowupBot, runPriceAlertBot, runNewListingBot,
  followupText, followupContext, smtpConfigured, whatsappConfigured, money,
};
