// The rules every enquiry goes through, whichever form or bot it came from:
// what may be enquired on, and "one open lead per person per listing".
const Lead = require('../models/Lead');
const Property = require('../models/Property');
const Project = require('../models/Project');
const { z } = require('zod');
const { HttpError } = require('../utils/helpers');

const { UNLISTED } = require('./propertyLifecycle');
const CLOSED_STATUSES = ['booked', 'closed', 'lost'];
const REPEAT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The property, if the public may enquire on it. Under verification or
 *  rejected → it does not exist as far as a visitor is concerned (404).
 *  Sold, rented out or paused → it exists but is closed (409). */
async function enquirableProperty(propertyId, select = 'user status') {
  const fields = [...new Set(`${select} user status`.split(/\s+/).filter(Boolean))].join(' ');
  const property = await Property.findById(propertyId).select(fields).lean();
  if (!property || UNLISTED.includes(property.status)) throw new HttpError(404, 'Property not found');
  if (property.status !== 'active') throw new HttpError(409, 'This property is no longer available for enquiries');
  return property;
}

/** The project, if the public may enquire on it — verified projects only. */
async function enquirableProject(projectId) {
  const project = await Project.findById(projectId).select('builder verificationStatus').lean();
  if (!project || project.verificationStatus !== 'verified') throw new HttpError(404, 'Project not found');
  return project;
}

/** The bank auction listing, if the public may enquire on it: approved, published and not over. */
async function enquirableBankAuction(id) {
  const { BankAuctionProperty } = require('../models/BankAuction');
  const l = /^[0-9a-fA-F]{24}$/.test(String(id)) ? await BankAuctionProperty.findOne({ _id: id, verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED' }).select('submittedBy auctionStatus').lean() : null;
  if (!l) throw new HttpError(404, 'Auction property not found');
  if (!['UPCOMING', 'LIVE'].includes(l.auctionStatus)) throw new HttpError(409, 'This auction is over, so it no longer takes enquiries');
  return l;
}

/**
 * Creates the lead — or, when the same phone already has an open lead on the
 * same listing from the last 24 hours, returns that one instead.
 *
 * The guarantee comes from the database, not from this process: the lead is
 * written with one atomic upsert on `dedupeKey`, which carries a unique index
 * (models/Lead.js). Two identical submissions arriving together — on one
 * server or on several — cannot both insert; the loser gets the winner's lead.
 *
 * @returns {{ lead: object, created: boolean }}
 */
async function openLead(doc, { channel } = {}) {
  const result = await upsertLead(doc);
  // The enquiry is saved by now; telecalling must never make it fail.
  try {
    // a repeat that carries consent counts for the enquiry it was merged into
    if (!result.created && doc.consentAt) await Lead.updateOne({ _id: result.lead._id, consentAt: null }, { consentAt: doc.consentAt });
    await require('./telecalling/queue').queueIfEligible(result.lead._id, channel);
  } catch (e) {
    console.error('[telecalling] could not queue lead:', e.message);
  }
  return result;
}

async function upsertLead(doc) {
  const listing = doc.property || doc.project || doc.service || doc.bankAuction || doc.professional || 'general';
  const dedupeKey = `${doc.phone}|${doc.source}|${listing}`;

  // A lead stops holding the key once it is closed or more than a day old, so
  // the next enquiry after that starts a fresh lead.
  await Lead.updateMany(
    { dedupeKey, $or: [{ status: { $in: CLOSED_STATUSES } }, { createdAt: { $lt: new Date(Date.now() - REPEAT_WINDOW_MS) } }] },
    { $unset: { dedupeKey: 1 } }
  );

  // A lead written before dedupeKey existed has none. If this person already
  // has such an open, recent lead on this listing, it takes the key now, so
  // the upsert below finds it instead of adding a second lead beside it.
  await Lead.updateOne(
    {
      dedupeKey: { $exists: false },
      phone: doc.phone,
      source: doc.source,
      property: doc.property || null,
      project: doc.project || null,
      service: doc.service || null,
      bankAuction: doc.bankAuction || null,
      professional: doc.professional || null,
      status: { $nin: CLOSED_STATUSES },
      createdAt: { $gte: new Date(Date.now() - REPEAT_WINDOW_MS) },
    },
    { $set: { dedupeKey } }
  ).catch((e) => { if (e.code !== 11000) throw e; }); // another request already claimed the key

  try {
    const result = await Lead.findOneAndUpdate(
      { dedupeKey },
      { $setOnInsert: { ...doc, dedupeKey } },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true, includeResultMetadata: true }
    );
    return { lead: result.value.toObject(), created: !result.lastErrorObject.updatedExisting };
  } catch (e) {
    if (e.code !== 11000) throw e;
    // lost the race to an identical submission: that one's lead is ours too
    const lead = await Lead.findOne({ dedupeKey }).lean();
    if (!lead) throw e;
    return { lead, created: false };
  }
}

/** Every public enquiry needs the visitor's explicit consent to be contacted. The
 *  website's checkbox is only a convenience: this is the check that counts. */
const CONSENT_MESSAGE = 'Please agree to be contacted about this enquiry';
const consentField = () => z.boolean({ message: 'Consent must be true or false' }).optional();
function requireConsent(data) {
  if (data.consent !== true) throw new HttpError(422, CONSENT_MESSAGE);
}

module.exports = { requireConsent, consentField, CONSENT_MESSAGE, enquirableProperty, enquirableProject, enquirableBankAuction, openLead, UNLISTED, CLOSED_STATUSES };
