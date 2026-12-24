// What a professional portfolio accepts, and what of it each audience gets.
// Public output is built field by field: a credential number, a hidden phone
// or a draft never reaches a visitor because it happened to be on the record.
const { z } = require('zod');
const slugify = require('slugify');
const ProfessionalProfile = require('../../models/ProfessionalProfile');
const { isWebAddress } = require('../serviceListing');
const { UNSAFE_URL_MESSAGE } = require('../../utils/safeUrl');
const { getRule } = require('../../config/serviceCategoryRules');
const { nn } = require('../../utils/helpers');

const line = (max) => z.string().trim().max(max);
const address = (max) => line(max).refine(isWebAddress, UNSAFE_URL_MESSAGE);
const phone = line(20).regex(/^$|^\+?[0-9][0-9 -]{6,18}$/, 'Enter a valid phone number');
const money = z.union([z.literal(''), z.null(), z.coerce.number().min(0).max(1e10)]);
const wholeNumber = (min, max) => z.union([z.literal(''), z.null(), z.coerce.number().int().min(min).max(max)]);
const list = (count, length, message) => z.array(line(length)).max(count, message);

const fields = {
  display_name: line(120).min(2, 'Enter the name to show'),
  designation: line(120),
  headline: line(200),
  about: line(5000),
  cover_image: address(400),
  photo: address(400),
  category_keys: list(5, 60, 'Choose up to 5 categories'),
  expertise: list(20, 60, 'Up to 20 areas of expertise'),
  services: z.array(z.object({
    title: line(120).min(2, 'Name each service'), description: line(600).optional(), fee_from: money.optional(), fee_unit: line(40).optional(),
  })).max(20, 'Up to 20 services'),
  qualifications: z.array(z.object({
    title: line(120).min(2, 'Name each qualification'), institution: line(120).optional(), year: wholeNumber(1900, 2100).optional(), credential_no: line(60).optional(),
  })).max(15, 'Up to 15 qualifications'),
  experience: z.array(z.object({
    role: line(120).min(2, 'Give each role a title'), organisation: line(120).optional(),
    from_year: wholeNumber(1950, 2100).optional(), to_year: wholeNumber(1950, 2100).optional(), summary: line(600).optional(),
  })).max(15, 'Up to 15 roles'),
  experience_years: wholeNumber(0, 70),
  service_locations: z.array(z.object({ city: line(80).min(2, 'Name each city'), localities: list(20, 60, 'Up to 20 localities').optional() })).max(15, 'Up to 15 cities'),
  consultation: z.object({
    modes: z.array(z.enum(['call', 'video', 'visit', 'chat'])).max(4),
    availability_text: line(300),
    fee: money,
    fee_unit: line(40),
    free_first_call: z.boolean(),
  }).partial(),
  pricing_note: line(1000),
  contact: z.object({
    phone: phone, whatsapp: phone,
    email: line(160).email('Enter a valid email').or(z.literal('')),
    hide_phone: z.boolean(),
  }).partial(),
  social: z.object({ website: address(300), linkedin: address(300), instagram: address(300), youtube: address(300) }).partial(),
  brand_color: line(7).regex(/^$|^#[0-9a-fA-F]{6}$/, 'Pick a colour like #0e2a4e'),
};
const profileSchema = z.object(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])));

const projectSchema = z.object({
  title: line(140).min(3, 'Use at least 3 characters for the title'),
  description: line(3000).optional(),
  location: line(120).optional(),
  year: wholeNumber(1950, 2100).optional(),
  category_key: line(60).optional(),
  cover_image: address(400).optional(),
  images: z.array(address(400)).max(12, 'Up to 12 images').optional(),
  order: z.coerce.number().int().min(0).max(10000).optional(),
  status: z.enum(['draft', 'published']).optional(),
});
const projectUpdateSchema = projectSchema.partial();

const num = (v) => (v === '' || v === null || v === undefined ? undefined : v);
const clear = (v) => nn(v) ?? undefined;

/** Validated input → model fields. An empty value clears the field. */
function toModel(d) {
  const out = {};
  const plain = { display_name: 'displayName', designation: 'designation', headline: 'headline', about: 'about', cover_image: 'coverImage',
    photo: 'photo', pricing_note: 'pricingNote', brand_color: 'brandColor' };
  for (const [from, to] of Object.entries(plain)) if (d[from] !== undefined) out[to] = d[from];
  if (d.category_keys !== undefined) out.categoryKeys = [...new Set(d.category_keys.filter(Boolean))];
  if (d.expertise !== undefined) out.expertise = [...new Set(d.expertise.filter(Boolean))];
  if (d.experience_years !== undefined) out.experienceYears = num(d.experience_years) ?? null;
  if (d.services !== undefined) out.services = d.services.map((s) => ({ title: s.title, description: s.description, feeFrom: num(s.fee_from), feeUnit: s.fee_unit }));
  if (d.qualifications !== undefined) out.qualifications = d.qualifications.map((q) => ({ title: q.title, institution: q.institution, year: num(q.year), credentialNo: q.credential_no }));
  if (d.experience !== undefined) out.experience = d.experience.map((e) => ({ role: e.role, organisation: e.organisation, fromYear: num(e.from_year), toYear: num(e.to_year), summary: e.summary }));
  if (d.service_locations !== undefined) out.serviceLocations = d.service_locations.map((l) => ({ city: l.city, localities: [...new Set((l.localities || []).filter(Boolean))] }));
  if (d.consultation !== undefined) {
    const c = d.consultation;
    out.consultation = { modes: c.modes || [], availabilityText: c.availability_text || undefined, fee: num(c.fee), feeUnit: c.fee_unit || undefined, freeFirstCall: !!c.free_first_call };
  }
  if (d.contact !== undefined) out.contact = { phone: clear(d.contact.phone), whatsapp: clear(d.contact.whatsapp), email: clear(d.contact.email), hidePhone: !!d.contact.hide_phone };
  if (d.social !== undefined) out.social = Object.fromEntries(Object.entries(d.social).map(([k, v]) => [k, clear(v)]));
  return out;
}

function projectToModel(d) {
  const map = { title: 'title', description: 'description', location: 'location', category_key: 'categoryKey', cover_image: 'coverImage', order: 'order', status: 'status' };
  const out = {};
  for (const [from, to] of Object.entries(map)) if (d[from] !== undefined) out[to] = d[from];
  if (d.year !== undefined) out.year = num(d.year) ?? null;
  if (d.images !== undefined) out.images = d.images.filter(Boolean);
  return out;
}

/** A unique, readable address for a new profile. */
async function uniqueSlug(name, attempt = 0) {
  const base = slugify(String(name || 'professional'), { lower: true, strict: true }).slice(0, 120) || 'professional';
  const suffix = attempt ? `-${Math.random().toString(36).slice(2, 6)}` : '';
  let slug = `${base}${suffix}`;
  for (let n = 2; await ProfessionalProfile.exists({ slug }); n += 1) slug = `${base}${suffix}-${n}`;
  return slug;
}

/** One portfolio per account, created on first use. Race-safe through the unique indexes. */
async function getOrCreate(user) {
  const existing = await ProfessionalProfile.findOne({ user: user._id });
  if (existing) return existing;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await ProfessionalProfile.create({ user: user._id, slug: await uniqueSlug(user.companyName || user.name, attempt), displayName: user.companyName || user.name, experienceYears: user.experienceYears });
    } catch (e) {
      if (e.code !== 11000) throw e;
      const mine = await ProfessionalProfile.findOne({ user: user._id });
      if (mine) return mine;
    }
  }
  throw new Error('Could not create the portfolio');
}

const blocks = (s) => ({
  title: s.title, description: s.description || '', fee_from: s.feeFrom ?? null, fee_unit: s.feeUnit || '',
});

/** What the owner edits, named like the form fields. */
function ownerShape(p) {
  const c = p.consultation || {};
  const k = p.contact || {};
  return {
    id: String(p._id), slug: p.slug, status: p.status, published_at: p.publishedAt || null,
    display_name: p.displayName || '', designation: p.designation || '', headline: p.headline || '', about: p.about || '',
    cover_image: p.coverImage || '', photo: p.photo || '', category_keys: p.categoryKeys || [], expertise: p.expertise || [],
    services: (p.services || []).map(blocks),
    qualifications: (p.qualifications || []).map((q) => ({ title: q.title, institution: q.institution || '', year: q.year ?? null, credential_no: q.credentialNo || '' })),
    experience: (p.experience || []).map((e) => ({ role: e.role, organisation: e.organisation || '', from_year: e.fromYear ?? null, to_year: e.toYear ?? null, summary: e.summary || '' })),
    experience_years: p.experienceYears ?? null,
    service_locations: (p.serviceLocations || []).map((l) => ({ city: l.city, localities: l.localities || [] })),
    consultation: { modes: c.modes || [], availability_text: c.availabilityText || '', fee: c.fee ?? null, fee_unit: c.feeUnit || '', free_first_call: !!c.freeFirstCall },
    pricing_note: p.pricingNote || '',
    contact: { phone: k.phone || '', whatsapp: k.whatsapp || '', email: k.email || '', hide_phone: !!k.hidePhone },
    social: { website: '', linkedin: '', instagram: '', youtube: '', ...(p.social || {}) },
    brand_color: p.brandColor || '', rating: p.rating?.count ? { avg: p.rating.avg, count: p.rating.count } : null,
    created_at: p.createdAt, updated_at: p.updatedAt,
  };
}

function projectShape(p, { owner = false } = {}) {
  return {
    id: String(p._id), title: p.title, description: p.description || '', location: p.location || '', year: p.year ?? null,
    category_key: p.categoryKey || null, cover_image: p.coverImage || p.images?.[0] || null, images: p.images || [],
    ...(owner ? { status: p.status, order: p.order || 0 } : {}),
  };
}

/** What the portfolio needs before it may go live. */
function publishBlockers(p) {
  const out = [];
  if (!p.displayName) out.push('Add the name to show');
  if (!p.designation) out.push('Add your professional title');
  if (!p.headline) out.push('Add a one-line headline');
  if ((p.about || '').trim().length < 50) out.push('Write an introduction of at least 50 characters');
  if (!p.categoryKeys?.length) out.push('Choose at least one category');
  if (!p.serviceLocations?.length) out.push('Add at least one service location');
  return out;
}

function credentialsOf(profile, rule) {
  const out = [];
  if (profile?.identityStatus === 'verified') out.push({ title: 'Identity checked', text: 'Identity documents were reviewed by RNI.' });
  if (profile?.qualificationStatus === 'verified') {
    out.push({ title: 'Professional qualification checked', text: rule?.authority ? `Reviewed against the ${rule.authority} requirement.` : 'Qualification documents were reviewed by RNI.' });
  }
  return out;
}

const cityList = (p) => (p.serviceLocations || []).map((l) => l.city);

function card(p, { labels, projectCount = 0, verified = true }) {
  const c = p.consultation || {};
  return {
    id: String(p._id), slug: p.slug, display_name: p.displayName, designation: p.designation || null, headline: p.headline || null,
    photo: p.photo || null, cover_image: p.coverImage || null,
    categories: (p.categoryKeys || []).map((k) => ({ key: k, label: labels.get(k) || k })),
    cities: cityList(p).slice(0, 3), experience_years: p.experienceYears ?? null,
    expertise: (p.expertise || []).slice(0, 4),
    consultation_modes: c.modes || [], consultation_fee: c.fee ?? null, consultation_fee_unit: c.feeUnit || null, free_first_call: !!c.freeFirstCall,
    project_count: projectCount, verified, rating: p.rating?.count ? { avg: p.rating.avg, count: p.rating.count } : null,
  };
}

/** The whole public portfolio page. */
function publicShape(p, { user, profile, labels, projects, listings, verified = true }) {
  const c = p.consultation || {};
  const k = p.contact || {};
  const rule = getRule(profile?.category);
  return {
    ...card(p, { labels, projectCount: projects.length, verified }),
    about: p.about || null, brand_color: p.brandColor || null,
    profession: rule?.label || null,
    services: (p.services || []).map(blocks),
    qualifications: (p.qualifications || []).map((q) => ({ title: q.title, institution: q.institution || null, year: q.year ?? null })), // no credential numbers
    experience: (p.experience || []).map((e) => ({ role: e.role, organisation: e.organisation || null, from_year: e.fromYear ?? null, to_year: e.toYear ?? null, summary: e.summary || null })),
    service_locations: (p.serviceLocations || []).map((l) => ({ city: l.city, localities: l.localities || [] })),
    consultation: { modes: c.modes || [], availability_text: c.availabilityText || null, fee: c.fee ?? null, fee_unit: c.feeUnit || null, free_first_call: !!c.freeFirstCall },
    pricing_note: p.pricingNote || null,
    credentials: credentialsOf(profile, rule),
    contact: { phone: k.hidePhone ? null : k.phone || user?.phone || null, whatsapp: k.whatsapp || null, email: k.email || null },
    social: Object.fromEntries(Object.entries(p.social || {}).filter(([, v]) => v)),
    projects: projects.map((x) => projectShape(x)),
    listings,
    // the review system comes with the next phase
    reviews: { average: p.rating?.count ? p.rating.avg : null, count: p.rating?.count || 0, items: [] },
    member_since: p.publishedAt || p.createdAt,
  };
}

module.exports = {
  profileSchema, projectSchema, projectUpdateSchema, toModel, projectToModel, getOrCreate, ownerShape, projectShape, publishBlockers, card, publicShape,
};
