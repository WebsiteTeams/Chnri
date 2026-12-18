// Jobs & Requirements marketplace: validation, public filters, shaping and the
// small rules that more than one route needs. Routes live in routes/jobs.routes.js.
const crypto = require('crypto');
const slugify = require('slugify');
const { z } = require('zod');
const User = require('../models/User');
const JobRequirement = require('../models/JobRequirement');
const JobApplication = require('../models/JobApplication');
const { HttpError, escapeRegex } = require('../utils/helpers');
const { hiddenOwnerIds } = require('./serviceProvider');

const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_LIFETIME_DAYS = 60;
/** Roles that may post a requirement. Telecallers and employees never reach these routes (middleware/auth.js, and they are not listed). */
const POSTER_ROLES = ['owner', 'agent', 'builder', 'service', 'admin'];

const { CATEGORIES, JOB_TYPES, WORK_MODES, EXPERIENCE_LEVELS, SALARY_TYPES, PAY_FREQUENCIES, CONTACT_PREFERENCES } = JobRequirement;

/* ----------------------------------------------------------------- input */

const str = (max, label) => z.string({ message: `${label} must be text` }).trim().max(max, `${label} is too long`);
const requiredStr = (min, max, label) => str(max, label).min(min, min <= 1 ? `${label} is required` : `${label} needs at least ${min} characters`);
const optionalStr = (max, label) => str(max, label).optional().transform((v) => v || undefined);
const num = (label, { min = 0, max = 1e9, int = false } = {}) => z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  (int ? z.number({ message: `${label} must be a number` }).int(`${label} must be a whole number`) : z.number({ message: `${label} must be a number` }))
    .min(min, `${label} must be at least ${min}`).max(max, `${label} is too large`).optional()
);
/** A list sent as an array or as one comma / new-line separated string. */
const textList = (maxItems, maxEach, label) => z.preprocess((v) => {
  if (v === undefined || v === null || v === '') return [];
  const items = Array.isArray(v) ? v : String(v).split(/[\n,]/);
  return items.map((s) => String(s).trim()).filter(Boolean);
}, z.array(z.string().max(maxEach, `Each ${label} entry is too long`), { message: `${label} must be a list` }).max(maxItems, `At most ${maxItems} ${label} entries`));

const dateInput = (label) => z.preprocess((v) => (v === '' || v === null || v === undefined ? undefined : new Date(v)),
  z.date({ message: `${label} is not a valid date` }).refine((d) => !Number.isNaN(d.getTime()), `${label} is not a valid date`).optional());

const jobBody = z.object({
  title: requiredStr(3, 160, 'Job title'),
  category: z.enum(CATEGORIES, { message: 'Choose a job category' }),
  companyName: optionalStr(160, 'Company name'),
  description: requiredStr(30, 8000, 'Job description'),
  responsibilities: textList(30, 300, 'responsibility'),
  qualifications: optionalStr(1000, 'Qualifications'),
  skills: textList(40, 60, 'skill'),
  benefits: textList(30, 200, 'benefit'),
  vacancies: num('Vacancies', { min: 1, max: 10000, int: true }),
  jobType: z.enum(JOB_TYPES, { message: 'Choose a job type' }),
  workMode: z.enum(WORK_MODES, { message: 'Choose a work mode' }),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
  minExperience: num('Minimum experience', { min: 0, max: 60 }),
  maxExperience: num('Maximum experience', { min: 0, max: 60 }),
  education: optionalStr(200, 'Education'),
  salaryType: z.enum(SALARY_TYPES, { message: 'Choose how the pay is described' }).default('negotiable'),
  minSalary: num('Minimum salary'),
  maxSalary: num('Maximum salary'),
  payFrequency: z.enum(PAY_FREQUENCIES).default('monthly'),
  commission: optionalStr(500, 'Commission details'),
  country: optionalStr(80, 'Country'),
  state: optionalStr(80, 'State'),
  city: requiredStr(2, 80, 'City'),
  area: optionalStr(120, 'Area'),
  address: optionalStr(300, 'Address'),
  applicationDeadline: dateInput('Application deadline'),
  contactPreference: z.enum(CONTACT_PREFERENCES).default('any'),
  instructions: optionalStr(1000, 'Additional instructions'),
  saveAsDraft: z.boolean().optional(),
}).strict();

/** The rules that look at more than one field. Throws a 422 naming the field. */
function crossChecks(d, { deadlineChanged = true, now = new Date() } = {}) {
  const fail = (field, message) => { const e = new HttpError(422, message); e.fields = { [field]: message }; throw e; };
  if (d.minExperience !== undefined && d.maxExperience !== undefined && d.maxExperience < d.minExperience) fail('maxExperience', 'Maximum experience cannot be less than minimum experience');
  const { salaryType: t, minSalary: lo, maxSalary: hi } = d;
  if (t === 'range') {
    if (lo === undefined || hi === undefined) fail('minSalary', 'Enter both the minimum and the maximum salary');
    if (hi < lo) fail('maxSalary', 'Maximum salary cannot be less than minimum salary');
  }
  if ((t === 'fixed' || t === 'salary-commission') && lo === undefined) fail('minSalary', 'Enter the salary amount');
  if (t === 'salary-commission' && hi !== undefined && hi < lo) fail('maxSalary', 'Maximum salary cannot be less than minimum salary');
  if ((t === 'commission' || t === 'salary-commission') && !d.commission) fail('commission', 'Describe the commission');
  if (lo !== undefined && hi !== undefined && hi < lo) fail('maxSalary', 'Maximum salary cannot be less than minimum salary');
  if (deadlineChanged && d.applicationDeadline && endOfDay(d.applicationDeadline) <= now) fail('applicationDeadline', 'The application deadline must be in the future');
}

const endOfDay = (date) => {
  const d = new Date(date);
  // the deadline is a calendar day; applications are open for all of it (India Standard Time, UTC+5:30)
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  ist.setUTCHours(23, 59, 59, 999);
  return new Date(ist.getTime() - 5.5 * 3600 * 1000);
};

/** Mongo fields from a validated body; only what the form may set. */
function toFields(d, owner) {
  const salaryNeeded = d.salaryType !== 'negotiable' && d.salaryType !== 'commission';
  const fixedMax = d.salaryType === 'fixed' ? d.minSalary : d.maxSalary;
  return {
    title: d.title,
    category: d.category,
    companyName: d.companyName || owner.companyName || owner.name,
    description: d.description,
    responsibilities: d.responsibilities,
    qualifications: d.qualifications,
    skills: d.skills,
    benefits: d.benefits,
    vacancies: d.vacancies,
    jobType: d.jobType,
    workMode: d.workMode,
    education: d.education,
    experience: { level: d.experienceLevel || 'fresher', minYears: d.minExperience ?? 0, maxYears: d.maxExperience },
    salary: {
      type: d.salaryType,
      min: salaryNeeded ? d.minSalary : undefined,
      max: salaryNeeded ? fixedMax : undefined,
      frequency: d.payFrequency,
    },
    commission: d.commission,
    location: { country: d.country || 'India', state: d.state, city: d.city, area: d.area, address: d.address },
    applicationDeadline: d.applicationDeadline,
    contactPreference: d.contactPreference,
    instructions: d.instructions,
  };
}

const expiryFor = (deadline, from = new Date()) => (deadline ? endOfDay(deadline) : new Date(from.getTime() + DEFAULT_LIFETIME_DAYS * DAY));

async function makeJobSlug(title, city) {
  const base = slugify(`${title} ${city || ''}`, { lower: true, strict: true }).slice(0, 90) || 'job';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

/* ------------------------------------------------------------------ rules */

/** What a requirement is right now. */
function stateOf(job, now = new Date()) {
  if (job.suspension?.active) return 'suspended';
  if (job.status === 'published' && job.expiresAt && new Date(job.expiresAt) <= now) return 'expired';
  return job.status;
}

/** Can the owner's account be seen and used publicly right now? */
const ownerUsable = (u) => !!u && u.status === 'active' && !['pending', 'rejected'].includes(u.approvalStatus);

/** The Mongo filter for what any visitor may see and apply to. */
async function publicFilter(extra = {}, now = new Date()) {
  const hidden = await hiddenOwnerIds();
  return {
    $and: [
      { status: 'published', archivedAt: null, 'suspension.active': { $ne: true }, expiresAt: { $gt: now }, ownerId: { $nin: hidden } },
      extra,
    ],
  };
}

const csv = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

/** Search and filters from the query string, as a Mongo filter. */
function searchClause(q) {
  const and = [];
  const text = String(q.q || '').trim().slice(0, 80);
  if (text) {
    const re = new RegExp(escapeRegex(text), 'i');
    and.push({ $or: [{ title: re }, { companyName: re }, { skills: re }, { 'location.city': re }, { 'location.area': re }] });
  }
  if (q.category && CATEGORIES.includes(q.category)) and.push({ category: q.category });
  if (q.city) and.push({ 'location.city': new RegExp(`^${escapeRegex(String(q.city).trim().slice(0, 80))}$`, 'i') });
  if (q.location) {
    const re = new RegExp(escapeRegex(String(q.location).trim().slice(0, 80)), 'i');
    and.push({ $or: [{ 'location.city': re }, { 'location.area': re }, { 'location.state': re }] });
  }
  const types = csv(q.type).filter((t) => JOB_TYPES.includes(t));
  if (types.length) and.push({ jobType: { $in: types } });
  const modes = csv(q.mode).filter((m) => WORK_MODES.includes(m));
  if (modes.length) and.push({ workMode: { $in: modes } });
  const levels = csv(q.experience).filter((l) => EXPERIENCE_LEVELS.includes(l));
  if (levels.length) and.push({ 'experience.level': { $in: levels } });
  // Salary filters compare monthly figures; a requirement with no figure does not match a salary filter.
  const lo = Number(q.minSalary); const hi = Number(q.maxSalary);
  if (Number.isFinite(lo) && lo > 0) and.push({ 'salary.frequency': 'monthly', $or: [{ 'salary.max': { $gte: lo } }, { 'salary.max': null, 'salary.min': { $gte: lo } }] });
  if (Number.isFinite(hi) && hi > 0) and.push({ 'salary.frequency': 'monthly', 'salary.min': { $ne: null, $lte: hi } });
  return and.length ? { $and: and } : {};
}

const SORTS = { newest: { publishedAt: -1, _id: -1 }, deadline: { expiresAt: 1, _id: 1 } };

/* ---------------------------------------------------------------- shaping */

const salaryOf = (j) => ({ type: j.salary?.type || 'negotiable', min: j.salary?.min ?? null, max: j.salary?.max ?? null, frequency: j.salary?.frequency || 'monthly' });

function shapeCard(j, now = new Date()) {
  return {
    id: String(j._id), slug: j.slug, title: j.title, category: j.category, companyName: j.companyName,
    location: { city: j.location?.city, area: j.location?.area || null, state: j.location?.state || null },
    jobType: j.jobType, workMode: j.workMode,
    experience: { level: j.experience?.level, minYears: j.experience?.minYears ?? 0, maxYears: j.experience?.maxYears ?? null },
    vacancies: j.vacancies, salary: salaryOf(j), commission: j.commission || null, skills: (j.skills || []).slice(0, 6),
    applicationDeadline: j.applicationDeadline || null, expiresAt: j.expiresAt, publishedAt: j.publishedAt,
    accepting: stateOf(j, now) === 'published',
  };
}

function shapePublic(j, owner, now = new Date()) {
  return {
    ...shapeCard(j, now),
    description: j.description, responsibilities: j.responsibilities || [], qualifications: j.qualifications || null,
    skills: j.skills || [], benefits: j.benefits || [], education: j.education || null,
    location: { country: j.location?.country, state: j.location?.state || null, city: j.location?.city, area: j.location?.area || null, address: j.location?.address || null },
    contactPreference: j.contactPreference, instructions: j.instructions || null,
    owner: owner ? { id: String(owner._id), name: owner.companyName || owner.name, role: owner.role, avatarUrl: owner.avatarUrl || null } : null,
  };
}

/** What the owner sees: everything public plus the numbers and the state. */
function shapeOwn(j, counts = {}, now = new Date()) {
  const state = stateOf(j, now);
  return {
    ...shapePublic(j, null, now),
    status: j.status, state, archivedAt: j.archivedAt || null,
    totalApplications: j.totalApplications || 0,
    counts: { new: 0, shortlisted: 0, hired: 0, ...counts },
    suspension: j.suspension?.active ? { reason: j.suspension.reason || null, at: j.suspension.at || null } : null,
    createdAt: j.createdAt, updatedAt: j.updatedAt,
    // the raw fields the edit form needs
    form: {
      minExperience: j.experience?.minYears ?? 0, maxExperience: j.experience?.maxYears ?? '',
      minSalary: j.salary?.min ?? '', maxSalary: j.salary?.max ?? '',
    },
  };
}

/** Per-status counts for a set of requirements, in one query. */
async function applicationCounts(jobIds) {
  const rows = await JobApplication.aggregate([
    { $match: { jobId: { $in: jobIds } } },
    { $group: { _id: { jobId: '$jobId', status: '$status' }, n: { $sum: 1 } } },
  ]);
  const byJob = new Map();
  for (const r of rows) {
    const key = String(r._id.jobId);
    const m = byJob.get(key) || {};
    m[r._id.status === 'interview_scheduled' ? 'interview' : r._id.status] = r.n;
    byJob.set(key, m);
  }
  return byJob;
}

/** Who may post. `req.user` is already signed in and active (middleware/auth.js). */
function assertMayPost(user) {
  if (!POSTER_ROLES.includes(user.role)) throw new HttpError(403, 'Your account type cannot post requirements');
  if (user.approvalStatus === 'pending') throw new HttpError(403, 'Your account is pending admin approval. You can post requirements once approved.');
  if (user.approvalStatus === 'rejected') throw new HttpError(403, 'Your account application was not approved. Contact support for details.');
}

/** Mongo duplicate-key error check. */
const isDuplicate = (e) => e && (e.code === 11000 || /E11000/.test(String(e.message)));

module.exports = {
  DAY, POSTER_ROLES, jobBody, crossChecks, toFields, expiryFor, endOfDay, makeJobSlug,
  stateOf, ownerUsable, publicFilter, searchClause, SORTS,
  shapeCard, shapePublic, shapeOwn, applicationCounts, assertMayPost, isDuplicate,
  textList, requiredStr, optionalStr, num, str,
};
