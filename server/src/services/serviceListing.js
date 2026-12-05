// What a service listing accepts, and what of it each audience gets back.
// Public responses are built field by field: nothing reaches a visitor because
// it happened to be on a record.
const { z } = require('zod');
const ServiceProviderProfile = require('../models/ServiceProviderProfile');
const provider = require('./serviceProvider');
const { getRule } = require('../config/serviceCategoryRules');
const { isSafeUrl, UNSAFE_URL_MESSAGE } = require('../utils/safeUrl');
const { nn } = require('../utils/helpers');

/** A web address, or the path of a file uploaded to this site. */
const isWebAddress = (v) => v === '' || (isSafeUrl(v) && /^(https?:\/\/[^\s]+|\/uploads\/[^\s]+)$/i.test(v.trim()));
const address = (max) => z.string().trim().max(max).refine(isWebAddress, UNSAFE_URL_MESSAGE);
const phone = z.string().trim().max(20).regex(/^$|^\+?[0-9][0-9 -]{6,18}$/, 'Enter a valid phone number');
const block = z.object({ title: z.string().trim().min(2, 'Give each point a title').max(80), text: z.string().trim().max(300).optional() });
const line = (max) => z.string().trim().max(max);
const optionalNumber = (max) => z.union([z.literal(''), z.null(), z.coerce.number().int().min(0).max(max)]);
const lines = (count, length, message) => z.array(line(length)).max(count, message);
const pack = z.object({ name: z.string().trim().min(2, 'Name each package').max(60), price: optionalNumber(1e12).optional(), unit: line(40).optional(), text: line(600).optional() });
const faq = z.object({ question: z.string().trim().min(3, 'Write the question').max(160), answer: z.string().trim().min(1, 'Answer every question').max(600) });

const fields = {
  title: z.string().trim().min(5, 'Use at least 5 characters for the title').max(180),
  category: z.string().trim().min(2, 'Choose a category').max(80),
  description: line(4000),
  price_from: optionalNumber(1e12),
  price_unit: line(40),
  city: line(80),
  cover_image: address(400),
  status: z.enum(['active', 'inactive']),
  tagline: line(160),
  gallery: z.array(address(400)).max(12, 'Up to 12 gallery images'),
  features: z.array(block).max(12, 'Up to 12 points'),
  process_steps: z.array(block).max(8, 'Up to 8 steps'),
  inclusions: lines(20, 120, 'Up to 20 included items'),
  service_areas: lines(30, 60, 'Up to 30 areas'),
  working_hours: line(120),
  packages: z.array(pack).max(4, 'Up to 4 packages'),
  faqs: z.array(faq).max(10, 'Up to 10 questions'),
  provider_name: line(160),
  logo: address(400),
  experience_years: optionalNumber(70),
  pricing_note: line(1000),
  brand_color: line(7).regex(/^$|^#[0-9a-fA-F]{6}$/, 'Pick a colour like #0e2a4e'),
  contact: z.object({
    phone: phone.optional(),
    whatsapp: phone.optional(),
    email: z.string().trim().max(160).email('Enter a valid email').optional().or(z.literal('')),
    website: address(300).optional(),
    location: line(200).optional(),
    hide_account_phone: z.boolean().optional(),
  }),
  social: z.object({ facebook: address(300).optional(), instagram: address(300).optional(), linkedin: address(300).optional(), youtube: address(300).optional() }),
};

const optional = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()]));
const createSchema = z.object({ ...optional, title: fields.title, category: fields.category });
const updateSchema = z.object(optional);

const KEYS = {
  title: 'title', category: 'category', description: 'description', price_from: 'priceFrom', price_unit: 'priceUnit', city: 'city',
  cover_image: 'coverImage', status: 'status', tagline: 'tagline', provider_name: 'providerName', logo: 'logo',
  experience_years: 'experienceYears', pricing_note: 'pricingNote', brand_color: 'brandColor', working_hours: 'workingHours',
};

const filled = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => v !== undefined && v !== '' && v !== false));

/** Validated input → model fields. An empty value clears the field. */
function toModel(d) {
  const out = {};
  for (const [from, to] of Object.entries(KEYS)) if (d[from] !== undefined) out[to] = nn(d[from]);
  if (d.gallery !== undefined) out.gallery = d.gallery.filter(Boolean);
  if (d.features !== undefined) out.features = d.features;
  if (d.process_steps !== undefined) out.processSteps = d.process_steps;
  if (d.inclusions !== undefined) out.inclusions = d.inclusions.filter(Boolean);
  if (d.service_areas !== undefined) out.serviceAreas = [...new Set(d.service_areas.filter(Boolean))];
  if (d.packages !== undefined) out.packages = d.packages.map((p) => ({ ...p, price: p.price === '' || p.price === null ? undefined : p.price }));
  if (d.faqs !== undefined) out.faqs = d.faqs;
  if (d.contact !== undefined) {
    const { hide_account_phone: hide, ...rest } = d.contact;
    out.contact = filled({ ...rest, hideAccountPhone: hide });
  }
  if (d.social !== undefined) out.social = filled(d.social);
  return out;
}

const blocks = (list) => (list || []).map((b) => ({ title: b.title, text: b.text || '' }));
const extras = (s) => ({
  inclusions: s.inclusions || [],
  service_areas: s.serviceAreas || [],
  packages: (s.packages || []).map((p) => ({ name: p.name, price: p.price ?? null, unit: p.unit || '', text: p.text || '' })),
  faqs: (s.faqs || []).map((f) => ({ question: f.question, answer: f.answer })),
});

/** The record as its owner edits it, named like the form fields. */
function ownerShape(s) {
  const c = s.contact || {};
  const out = { id: String(s._id), slug: s.slug, provider_id: String(s.user?._id || s.user), created_at: s.createdAt, updated_at: s.updatedAt };
  for (const [from, to] of Object.entries(KEYS)) out[from] = s[to] ?? null;
  out.gallery = s.gallery || [];
  Object.assign(out, extras(s));
  out.features = blocks(s.features);
  out.process_steps = blocks(s.processSteps);
  out.contact = { phone: c.phone || '', whatsapp: c.whatsapp || '', email: c.email || '', website: c.website || '', location: c.location || '', hide_account_phone: !!c.hideAccountPhone };
  out.social = { facebook: '', instagram: '', linkedin: '', youtube: '', ...(s.social || {}) };
  return out;
}

/** Populate for the owner with exactly what the public shape reads. */
const OWNER_FIELDS = 'name companyName phone avatarUrl experienceYears about status approvalStatus role';

async function profilesFor(listings) {
  const rows = await ServiceProviderProfile.find({ user: { $in: listings.map((s) => s.user?._id).filter(Boolean) } })
    .select('user category lifecycleStatus identityStatus qualificationStatus issuingAuthority').lean();
  return new Map(rows.map((p) => [String(p.user), p]));
}

/** The business name and phone a listing shows. */
const shownName = (s, u) => s.providerName || u.companyName || u.name;
const shownPhone = (s, u) => s.contact?.phone || (s.contact?.hideAccountPhone ? null : u.phone || null);

function card(s, profile) {
  const u = s.user || {};
  return {
    id: String(s._id),
    title: s.title,
    slug: s.slug,
    category: s.category,
    tagline: s.tagline || null,
    description: s.description || null,
    city: s.city || null,
    price_from: s.priceFrom ?? null,
    price_unit: s.priceUnit || null,
    cover_image: s.coverImage || null,
    created_at: s.createdAt,
    provider_id: u._id ? String(u._id) : null,
    provider_name: u.name,
    provider_company: shownName(s, u),
    provider_avatar: s.logo || u.avatarUrl || null,
    provider_phone: shownPhone(s, u),
    provider_experience: s.experienceYears ?? u.experienceYears ?? null,
    provider_verified: provider.isVerified(u, profile),
  };
}

async function cards(listings) {
  const profiles = await profilesFor(listings);
  return listings.map((s) => card(s, profiles.get(String(s.user?._id))));
}

/** Everything the listing's microsite shows. Verification claims appear only
 *  when they are currently true; no document, number or private address does. */
async function microsite(s, related) {
  const [profiles, others] = await Promise.all([profilesFor([s]), cards(related)]);
  const profile = profiles.get(String(s.user?._id));
  const base = card(s, profile);
  const u = s.user || {};
  const c = s.contact || {};
  const rule = getRule(profile?.category);
  const credentials = [];
  if (base.provider_verified) {
    credentials.push({ title: 'Identity checked', text: 'Business identity documents were reviewed by RNI.' });
    if (profile.qualificationStatus === 'verified') {
      credentials.push({ title: 'Professional qualification checked', text: rule?.authority ? `Reviewed against the ${rule.authority} requirement.` : 'Qualification documents were reviewed by RNI.' });
    }
  }
  return {
    ...base,
    provider_about: u.about || null,
    gallery: s.gallery || [],
    features: blocks(s.features),
    process_steps: blocks(s.processSteps),
    pricing_note: s.pricingNote || null,
    working_hours: s.workingHours || null,
    ...extras(s),
    brand_color: s.brandColor || null,
    provider: {
      id: base.provider_id,
      name: base.provider_company,
      contact_person: u.name,
      avatar: base.provider_avatar,
      about: u.about || null,
      profession: base.provider_verified ? rule?.label || null : null,
      experience_years: base.provider_experience,
      verified: base.provider_verified,
      credentials,
    },
    contact: {
      phone: base.provider_phone,
      whatsapp: c.whatsapp || null,
      email: c.email || null,
      website: c.website || null,
      location: c.location || s.city || null,
    },
    social: s.social || {},
    // each listing decides for itself whether it shows a phone number
    related: others.map((o) => ({ ...o, provider_phone: undefined })),
  };
}

module.exports = { createSchema, updateSchema, toModel, ownerShape, OWNER_FIELDS, cards, microsite, isWebAddress };
