// Jobs & Requirements marketplace: posting, public discovery, applying, the owner's applicant
// dashboard, ownership isolation, moderation. Every request goes through the real app and database.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const h = require('./helpers');
const JobRequirement = require('../src/models/JobRequirement');
const JobApplication = require('../src/models/JobApplication');
const JobReport = require('../src/models/JobReport');
const Notification = require('../src/models/Notification');
const AuditLog = require('../src/models/AuditLog');
const User = require('../src/models/User');
const fileStore = require('../src/utils/fileStore');

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 32), Buffer.from('\n%%EOF')]);
const day = 24 * 3600 * 1000;
const inDays = (n) => new Date(Date.now() + n * day).toISOString().slice(0, 10);

let builder; let agent; let owner; let service; let buyer; let admin; let other;
const t = {}; // tokens
let seq = 0;

before(async () => {
  await h.start();
  await Promise.all([JobRequirement.init(), JobApplication.init(), JobReport.init()]);
  const make = (r, extra) => h.makeUser(r, extra);
  builder = await make('builder', { companyName: 'Acme Constructions' });
  other = await make('builder', { companyName: 'Other Builders' });
  [agent, owner, service, buyer, admin] = await Promise.all(['agent', 'owner', 'service', 'buyer', 'admin'].map((r) => make(r)));
  for (const [k, u] of Object.entries({ builder, agent, owner, service, buyer, admin, other })) t[k] = await h.login(u);
});
after(() => h.stop());

const jobBody = (extra = {}) => ({
  title: `Sales Executive ${seq += 1}`, category: 'Real Estate Sales', companyName: 'Acme Constructions',
  description: 'Sell premium apartments, handle site visits and follow up with enquiries every day.',
  responsibilities: ['Handle site visits', 'Follow up leads'], skills: ['Sales', 'Negotiation'], benefits: ['Incentives'],
  vacancies: 3, jobType: 'full-time', workMode: 'on-site', experienceLevel: 'junior', minExperience: 1, maxExperience: 4,
  education: 'Any graduate', salaryType: 'range', minSalary: 20000, maxSalary: 35000, payFrequency: 'monthly',
  city: 'Chennai', area: 'Adyar', state: 'Tamil Nadu', contactPreference: 'whatsapp', ...extra,
});
const post = (token, extra) => h.api('POST', '/jobs', { token, body: jobBody(extra) });
let phone = 9000000000;
const form = (fields = {}, files = {}) => {
  phone += 1;
  const fd = new FormData();
  const all = { applicantName: 'Asha Kumar', mobile: String(phone), email: 'asha@example.com', location: 'Chennai', totalExperience: '2', expectedSalary: '25000', skills: 'Sales, Calling', consent: 'true', ...fields };
  for (const [k, v] of Object.entries(all)) if (v !== undefined) fd.append(k, v);
  if (files.resume) fd.append('resume', new Blob([files.resume.bytes], { type: files.resume.type || 'application/pdf' }), files.resume.name || 'resume.pdf');
  for (const d of files.documents || []) fd.append('documents', new Blob([d.bytes], { type: d.type }), d.name);
  return fd;
};
let ipSeq = 0;
// each sign-in comes from its own address so the sign-in limiter is not what is being tested
const freshToken = async () => {
  const u = await h.makeUser('buyer');
  const r = await h.api('POST', '/auth/login', { body: { email: u.email, password: h.PASSWORD }, ip: `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
  assert.equal(r.status, 200, r.text);
  return r.json.token;
};
// applying needs an account: with no token given each call is made by a fresh registered user; `null` means signed out
const apply = async (jobId, fields, files, token) => {
  const who = token === null ? undefined : token || await freshToken();
  return h.api('POST', `/jobs/${jobId}/apply`, { body: form(fields, files), token: who, ip: `10.9.${Math.floor((ipSeq += 1) / 250)}.${ipSeq % 250}` });
};
const postOne = async (token = t.builder, extra) => { const r = await post(token, extra); assert.equal(r.status, 201, r.text); return r.json.data; };
const rawGet = (url, token) => fetch(`${h.baseUrl()}${url}`, { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.0.0.1' } });

describe('posting a requirement', () => {
  test('a builder posts and it is published at once, with no approval step', async () => {
    const r = await post(t.builder);
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.data.status, 'published');
    assert.equal(r.json.data.state, 'published');
    assert.ok(r.json.data.publishedAt);
    assert.equal((await h.api('GET', `/jobs/${r.json.data.slug}`)).status, 200);
    const list = await h.api('GET', '/jobs?limit=60');
    assert.ok(list.json.data.some((j) => j.id === r.json.data.id), 'it is in the public list');
    const mine = await h.api('GET', '/jobs/my-requirements', { token: t.builder });
    assert.ok(mine.json.data.some((j) => j.id === r.json.data.id));
  });

  test('agents, owners, service providers and admins can post; buyers and anonymous visitors cannot', async () => {
    for (const k of ['agent', 'owner', 'service', 'admin']) assert.equal((await post(t[k])).status, 201, k);
    assert.equal((await post(t.buyer)).status, 403);
    assert.equal((await post(undefined)).status, 401);
  });

  test('the owner is taken from the login, never from the request', async () => {
    const forged = await post(t.agent, { ownerId: String(builder._id) });
    assert.equal(forged.status, 422, 'an unknown field is refused, not silently accepted');
    const ok = await post(t.agent);
    const row = await JobRequirement.findById(ok.json.data.id).lean();
    assert.equal(String(row.ownerId), String(agent._id));
    assert.equal(row.ownerRole, 'agent');
  });

  test('required fields are validated on the server', async () => {
    const cases = [
      [{ title: '' }, 'title'], [{ category: 'Astrology' }, 'category'], [{ description: 'too short' }, 'description'],
      [{ city: '' }, 'city'], [{ vacancies: 0 }, 'vacancies'], [{ vacancies: -2 }, 'vacancies'],
    ];
    for (const [extra, field] of cases) {
      const r = await post(t.builder, extra);
      assert.equal(r.status, 422, field);
      assert.ok(r.json.fields?.[field], `${field} is named in the error: ${r.text}`);
    }
  });

  test('salary rules: maximum below minimum, missing range ends, commission without details', async () => {
    assert.equal((await post(t.builder, { minSalary: 40000, maxSalary: 30000 })).json.fields.maxSalary, 'Maximum salary cannot be less than minimum salary');
    assert.equal((await post(t.builder, { minSalary: undefined })).status, 422);
    assert.equal((await post(t.builder, { salaryType: 'commission', minSalary: undefined, maxSalary: undefined })).json.fields.commission, 'Describe the commission');
    assert.equal((await post(t.builder, { minSalary: 'abc' })).status, 422);
    assert.equal((await post(t.builder, { minSalary: -5 })).status, 422);
    assert.equal((await post(t.builder, { minExperience: 5, maxExperience: 2 })).json.fields.maxExperience, 'Maximum experience cannot be less than minimum experience');
    const ok = await post(t.builder, { salaryType: 'salary-commission', commission: '1% of every sale', minSalary: 15000, maxSalary: undefined });
    assert.equal(ok.status, 201, ok.text);
    assert.equal((await post(t.builder, { salaryType: 'negotiable', minSalary: undefined, maxSalary: undefined })).status, 201);
  });

  test('the application deadline must be in the future', async () => {
    assert.equal((await post(t.builder, { applicationDeadline: inDays(-1) })).json.fields.applicationDeadline, 'The application deadline must be in the future');
    const r = await post(t.builder, { applicationDeadline: inDays(10) });
    assert.equal(r.status, 201);
    assert.ok(new Date(r.json.data.expiresAt) > new Date(Date.now() + 9 * day));
  });

  test('a draft is visible only to its owner until published', async () => {
    const r = await post(t.builder, { saveAsDraft: true });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.status, 'draft');
    assert.equal((await h.api('GET', `/jobs/${r.json.data.slug}`)).status, 404);
    assert.equal((await h.api('GET', `/jobs/${r.json.data.slug}?preview=true`, { token: t.builder })).status, 200);
    assert.equal((await h.api('GET', `/jobs/${r.json.data.slug}?preview=true`, { token: t.agent })).status, 404, 'another owner cannot preview it');
    const pub = await h.api('PATCH', `/jobs/${r.json.data.id}/status`, { token: t.builder, body: { status: 'published' } });
    assert.equal(pub.status, 200);
    assert.equal((await h.api('GET', `/jobs/${r.json.data.slug}`)).status, 200);
  });

  test('a pending account cannot post', async () => {
    const pending = await h.makeUser('agent', { approvalStatus: 'pending' });
    assert.equal((await post(await h.login(pending))).status, 403);
  });

  test('editing keeps the slug, and re-validates', async () => {
    const job = await postOne(t.builder);
    const r = await h.api('PUT', `/jobs/${job.id}`, { token: t.builder, body: jobBody({ title: 'Renamed role', vacancies: 5 }) });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.slug, job.slug);
    assert.equal(r.json.data.title, 'Renamed role');
    assert.equal((await h.api('PUT', `/jobs/${job.id}`, { token: t.builder, body: jobBody({ vacancies: 0 }) })).status, 422);
  });
});

describe('public discovery', () => {
  let a; let b; let c;
  before(async () => {
    a = await postOne(t.builder, { title: 'Telecaller Chennai Night', category: 'Telecalling', city: 'Chennai', jobType: 'part-time', workMode: 'remote', experienceLevel: 'fresher', minSalary: 12000, maxSalary: 18000 });
    b = await postOne(t.agent, { title: 'Civil Engineer Coimbatore', category: 'Civil Engineering', city: 'Coimbatore', state: 'Tamil Nadu', jobType: 'contract', workMode: 'hybrid', experienceLevel: 'senior', minSalary: 60000, maxSalary: 90000, companyName: 'Zeta Infra' });
    c = await postOne(t.service, { title: 'Electrician Hyderabad', category: 'Electrical', city: 'Hyderabad', jobType: 'freelance', salaryType: 'negotiable', minSalary: undefined, maxSalary: undefined });
  });
  const find = async (qs) => (await h.api('GET', `/jobs?limit=60&${qs}`)).json;
  const ids = (r) => r.data.map((j) => j.id);

  test('search by title, company and skill', async () => {
    assert.deepEqual(ids(await find('q=telecaller')), [a.id]);
    assert.ok(ids(await find('q=zeta')).includes(b.id));
    assert.ok(ids(await find('q=negotiation')).length > 0);
    assert.equal((await find('q=zzzznothing')).total, 0);
  });
  test('filters: category, city, type, mode, experience', async () => {
    assert.deepEqual(ids(await find('category=Civil%20Engineering')), [b.id]);
    assert.deepEqual(ids(await find('city=hyderabad')), [c.id]);
    assert.deepEqual(ids(await find('type=part-time')), [a.id]);
    assert.ok(ids(await find('type=part-time,contract')).includes(b.id));
    assert.deepEqual(ids(await find('mode=hybrid')), [b.id]);
    assert.deepEqual(ids(await find('experience=senior')), [b.id]);
    assert.deepEqual(ids(await find('location=coimbatore')), [b.id]);
  });
  test('salary range filter', async () => {
    const high = await find('minSalary=50000');
    assert.ok(ids(high).includes(b.id) && !ids(high).includes(a.id) && !ids(high).includes(c.id));
    const low = await find('maxSalary=15000');
    assert.ok(ids(low).includes(a.id) && !ids(low).includes(b.id));
  });
  test('regular-expression characters in a search do not break it', async () => {
    assert.equal((await h.api('GET', `/jobs?q=${encodeURIComponent('(.*[')}`)).status, 200);
  });
  test('newest first, and pagination reports its pages', async () => {
    const page1 = (await h.api('GET', '/jobs?limit=2&page=1')).json;
    assert.equal(page1.data.length, 2);
    assert.ok(new Date(page1.data[0].publishedAt) >= new Date(page1.data[1].publishedAt));
    assert.equal(page1.pages, Math.ceil(page1.total / 2));
    const page2 = (await h.api('GET', '/jobs?limit=2&page=2')).json;
    assert.ok(!ids(page2).some((i) => ids(page1).includes(i)));
  });
  test('a public page carries no applicant data and no owner contact details', async () => {
    const r = await h.api('GET', `/jobs/${a.slug}`);
    const text = JSON.stringify(r.json);
    assert.ok(!text.includes(builder.phone) && !text.includes(builder.email));
    assert.equal(r.json.data.owner.name, 'Acme Constructions');
    assert.ok(!('totalApplications' in r.json.data));
  });
  test('the filter options list the live cities and categories', async () => {
    const r = await h.api('GET', '/jobs/meta');
    assert.equal(r.status, 200);
    assert.ok(r.json.cities.some((x) => x.city === 'Coimbatore'));
    assert.ok(r.json.categories.includes('Telecalling'));
  });
  test('an unknown slug is a 404', async () => { assert.equal((await h.api('GET', '/jobs/no-such-role-abc')).status, 404); });
});

describe('visibility rules: pause, close, expire, suspend', () => {
  test('paused and closed requirements leave the list and refuse applications; resuming brings them back', async () => {
    const job = await postOne(t.builder);
    const inList = async () => (await h.api('GET', '/jobs?limit=60')).json.data.some((j) => j.id === job.id);
    assert.ok(await inList());
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.builder, body: { status: 'paused' } })).status, 200);
    assert.ok(!(await inList()));
    const refused = await apply(job.id);
    assert.equal(refused.status, 409);
    assert.match(refused.json.message, /not accepting/);
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.builder, body: { status: 'published' } })).status, 200);
    assert.ok(await inList());
    assert.equal((await apply(job.id)).status, 201);
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.builder, body: { status: 'closed' } })).status, 200);
    assert.ok(!(await inList()));
    assert.equal((await apply(job.id)).status, 409);
    const detail = await h.api('GET', `/jobs/${job.slug}`);
    assert.equal(detail.status, 200, 'a closed role keeps its page, marked as not accepting');
    assert.equal(detail.json.data.accepting, false);
  });

  test('an expired requirement stops appearing and stops accepting applications, with no scheduled job needed', async () => {
    const job = await postOne(t.builder);
    await JobRequirement.updateOne({ _id: job.id }, { expiresAt: new Date(Date.now() - 1000) });
    assert.ok(!(await h.api('GET', '/jobs?limit=60')).json.data.some((j) => j.id === job.id));
    const r = await apply(job.id);
    assert.equal(r.status, 409);
    assert.match(r.json.message, /deadline/);
    const own = await h.api('GET', `/jobs/my-requirements/${job.id}`, { token: t.builder });
    assert.equal(own.json.data.state, 'expired');
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.builder, body: { status: 'paused' } })).status, 200);
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.builder, body: { status: 'published' } })).status, 409, 'cannot resume past the deadline');
    const renewed = await h.api('PUT', `/jobs/${job.id}`, { token: t.builder, body: jobBody({ applicationDeadline: inDays(5) }) });
    assert.equal(renewed.status, 200);
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.builder, body: { status: 'published' } })).status, 200);
  });

  test('a suspended owner account hides the requirement and refuses applications', async () => {
    const sus = await h.makeUser('agent');
    const st = await h.login(sus);
    const job = await postOne(st);
    await User.updateOne({ _id: sus._id }, { status: 'suspended' });
    assert.ok(!(await h.api('GET', '/jobs?limit=60')).json.data.some((j) => j.id === job.id));
    assert.equal((await h.api('GET', `/jobs/${job.slug}`)).status, 404);
    assert.equal((await apply(job.id)).status, 404);
  });
});

describe('applying', () => {
  let job;
  before(async () => { job = await postOne(t.builder, { vacancies: 1 }); });

  test('someone who is not signed in cannot apply: nothing is stored', async () => {
    const before = await JobApplication.countDocuments({ jobId: job.id });
    const r = await apply(job.id, {}, { resume: { bytes: PDF, name: 'cv.pdf' } }, null);
    assert.equal(r.status, 401);
    assert.equal(await JobApplication.countDocuments({ jobId: job.id }), before);
    assert.equal((await JobRequirement.findById(job.id).lean()).totalApplications, before);
  });

  test('a registered user applies with a resume; the owner is notified; the count goes up', async () => {
    const r = await apply(job.id, { applicantName: 'Registered Person' }, { resume: { bytes: PDF, name: 'cv.pdf' } });
    assert.equal(r.status, 201, r.text);
    const row = await JobApplication.findById(r.json.applicationId).lean();
    assert.equal(row.applicantName, 'Registered Person');
    assert.equal(String(row.ownerId), String(builder._id), 'owner copied from the requirement, not the request');
    assert.ok(row.applicantId, 'linked to the account that applied');
    assert.equal(row.status, 'new');
    assert.ok(row.resume.fileKey && row.resume.mimeType === 'application/pdf');
    assert.equal((await JobRequirement.findById(job.id).lean()).totalApplications, 1);
    const note = await Notification.findOne({ user: builder._id, kind: 'job', link: new RegExp(r.json.applicationId) }).lean();
    assert.ok(note, 'an unread notification links to the application');
    assert.equal(note.readAt, undefined);
  });

  test('a signed-in candidate applies and is linked to their account', async () => {
    const r = await apply(job.id, { applicantName: 'Buyer Candidate' }, undefined, t.buyer);
    assert.equal(r.status, 201, r.text);
    const row = await JobApplication.findById(r.json.applicationId).lean();
    assert.equal(String(row.applicantId), String(buyer._id));
  });

  test('vacancies are not an application limit', async () => {
    for (let i = 0; i < 3; i += 1) assert.equal((await apply(job.id)).status, 201);
    const after = await h.api('GET', `/jobs/${job.slug}`);
    assert.equal(after.json.data.accepting, true, 'still open although applicants exceed the one vacancy');
  });

  test('the same mobile number cannot apply twice, in any spelling', async () => {
    assert.equal((await apply(job.id, { mobile: '9876500001' })).status, 201);
    for (const m of ['9876500001', '+91 98765 00001', '09876500001', '91-9876500001']) {
      assert.equal((await apply(job.id, { mobile: m })).status, 409, m);
    }
  });

  test('a signed-in account cannot apply twice even with a different number', async () => {
    const u = await h.makeUser('buyer'); const ut = await h.login(u);
    assert.equal((await apply(job.id, {}, undefined, ut)).status, 201);
    assert.equal((await apply(job.id, {}, undefined, ut)).status, 409);
  });

  test('simultaneous applications from one number: exactly one is stored and the counter matches', async () => {
    const j = await postOne(t.builder);
    const results = await Promise.all(Array.from({ length: 6 }, () => apply(j.id, { mobile: '9123456789' })));
    assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.status)));
    assert.equal(await JobApplication.countDocuments({ jobId: j.id }), 1);
    assert.equal((await JobRequirement.findById(j.id).lean()).totalApplications, 1);
  });

  test('many simultaneous different applicants all succeed and the counter is exact', async () => {
    const j = await postOne(t.builder);
    const results = await Promise.all(Array.from({ length: 12 }, () => apply(j.id)));
    assert.ok(results.every((r) => r.status === 201), JSON.stringify(results.map((r) => r.status)));
    assert.equal((await JobRequirement.findById(j.id).lean()).totalApplications, 12);
  });

  test('applying while the owner closes: every application is either stored and counted, or refused', async () => {
    const j = await postOne(t.builder);
    const [, ...rest] = await Promise.all([
      h.api('PATCH', `/jobs/${j.id}/status`, { token: t.builder, body: { status: 'closed' } }),
      ...Array.from({ length: 8 }, () => apply(j.id)),
    ]);
    const stored = await JobApplication.countDocuments({ jobId: j.id });
    assert.equal(stored, rest.filter((r) => r.status === 201).length);
    assert.equal((await JobRequirement.findById(j.id).lean()).totalApplications, stored);
    assert.ok(rest.every((r) => [201, 409].includes(r.status)));
  });

  test('field validation', async () => {
    assert.equal((await apply(job.id, { applicantName: '' })).status, 422);
    assert.equal((await apply(job.id, { mobile: '12345' })).status, 422);
    assert.equal((await apply(job.id, { email: 'not-an-email' })).status, 422);
    assert.equal((await apply(job.id, { expectedSalary: '-1' })).status, 422);
    assert.equal((await apply(job.id, { consent: undefined })).status, 422);
    assert.equal((await apply('not-an-id')).status, 404);
    assert.equal((await apply('0123456789abcdef01234567')).status, 404);
  });

  test('the resume must really be a PDF, and not too large', async () => {
    const png = await apply(job.id, {}, { resume: { bytes: h.PNG, type: 'application/pdf', name: 'cv.pdf' } });
    assert.equal(png.status, 400);
    assert.match(png.json.message, /PDF/);
    const html = await apply(job.id, {}, { resume: { bytes: Buffer.from('<html><script>alert(1)</script></html>'), type: 'application/pdf', name: 'cv.pdf' } });
    assert.equal(html.status, 400);
    assert.equal((await apply(job.id, {}, { resume: { bytes: Buffer.alloc(0), name: 'cv.pdf' } })).status, 400);
    const big = await apply(job.id, {}, { resume: { bytes: Buffer.concat([PDF, Buffer.alloc(5.5 * 1024 * 1024)]), name: 'big.pdf' } });
    assert.equal(big.status, 413);
  });

  test('a refused application leaves nothing behind: no count, no stored file', async () => {
    const j = await postOne(t.builder);
    assert.equal((await apply(j.id, { mobile: '9000011111' })).status, 201);
    const before = (await JobRequirement.findById(j.id).lean()).totalApplications;
    const files = () => mongoose.connection.db.collection('private_documents.files').countDocuments({});
    const filesBefore = await files();
    const r = await apply(j.id, { mobile: '9000011111' }, { resume: { bytes: PDF, name: 'cv.pdf' } });
    assert.equal(r.status, 409);
    assert.equal((await JobRequirement.findById(j.id).lean()).totalApplications, before);
    assert.equal(await files(), filesBefore, 'no orphan file');
  });

  test('supporting documents: PDFs and images accepted, scripts refused', async () => {
    const ok = await apply(job.id, {}, { documents: [{ bytes: PDF, type: 'application/pdf', name: 'cert.pdf' }, { bytes: h.PNG, type: 'image/png', name: 'id.png' }] });
    assert.equal(ok.status, 201, ok.text);
    assert.equal((await JobApplication.findById(ok.json.applicationId).lean()).supportingDocuments.length, 2);
    const bad = await apply(job.id, {}, { documents: [{ bytes: Buffer.from('MZ-this-is-an-executable-not-a-pdf'), type: 'application/pdf', name: 'a.pdf' }] });
    assert.equal(bad.status, 400);
  });

  test('an owner cannot apply to their own requirement', async () => {
    assert.equal((await apply(job.id, {}, undefined, t.builder)).status, 403);
  });

  test('the hidden website field marks a bot: it is told yes and nothing is stored', async () => {
    const j = await postOne(t.builder);
    assert.equal((await apply(j.id, { website: 'http://spam.example' })).status, 201);
    assert.equal(await JobApplication.countDocuments({ jobId: j.id }), 0);
  });

  test('applications are rate limited per mobile number', async () => {
    const j = await postOne(t.builder);
    process.env.RL_JOB_APPLY_MOBILE_MAX = '2';
    try {
      const codes = [];
      for (let i = 0; i < 4; i += 1) codes.push((await apply(j.id, { mobile: '9555500001' })).status);
      assert.deepEqual(codes.slice(0, 2), [201, 409]);
      assert.equal(codes[3], 429, JSON.stringify(codes));
    } finally { process.env.RL_JOB_APPLY_MOBILE_MAX = '100000'; }
  });

  test('applications are rate limited per address', async () => {
    const j = await postOne(t.builder);
    process.env.RL_JOB_APPLY_IP_MAX = '2';
    try {
      const codes = [];
      for (let i = 0; i < 4; i += 1) codes.push((await h.api('POST', `/jobs/${j.id}/apply`, { body: form(), ip: '10.77.0.9' })).status);
      assert.equal(codes[3], 429, JSON.stringify(codes));
    } finally { process.env.RL_JOB_APPLY_IP_MAX = '100000'; }
  });
});

describe('the owner’s application dashboard', () => {
  let job; const apps = [];
  before(async () => {
    job = await postOne(t.builder, { title: 'Dashboard Role' });
    for (const [name, exp, sal] of [['Zed One', '5', '40000'], ['Amy Two', '1', '20000'], ['Bob Three', '3', '30000']]) {
      const r = await apply(job.id, { applicantName: name, totalExperience: exp, expectedSalary: sal, email: `${name.split(' ')[0].toLowerCase()}@x.com` }, name === 'Zed One' ? { resume: { bytes: PDF, name: 'zed.pdf' } } : undefined);
      assert.equal(r.status, 201);
      apps.push(r.json.applicationId);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  });

  test('summary numbers', async () => {
    const r = await h.api('GET', '/jobs/summary', { token: t.builder });
    assert.equal(r.status, 200);
    assert.ok(r.json.totalRequirements >= 1 && r.json.totalApplicants >= 3 && r.json.newApplications >= 3);
  });
  test('list with counts, search, filter and sort', async () => {
    const r = await h.api('GET', `/jobs/${job.id}/applications`, { token: t.builder });
    assert.equal(r.json.total, 3);
    assert.equal(r.json.counts.new, 3);
    assert.equal(r.json.data[0].applicantName, 'Bob Three', 'newest first');
    assert.equal((await h.api('GET', `/jobs/${job.id}/applications?sort=oldest`, { token: t.builder })).json.data[0].applicantName, 'Zed One');
    assert.equal((await h.api('GET', `/jobs/${job.id}/applications?sort=experience`, { token: t.builder })).json.data[0].applicantName, 'Zed One');
    assert.equal((await h.api('GET', `/jobs/${job.id}/applications?q=amy`, { token: t.builder })).json.total, 1);
    assert.equal((await h.api('GET', `/jobs/${job.id}/applications?status=hired`, { token: t.builder })).json.total, 0);
  });
  test('opening an application marks it viewed; the resume downloads as the original PDF', async () => {
    const d = await h.api('GET', `/jobs/${job.id}/applications/${apps[0]}`, { token: t.builder });
    assert.equal(d.status, 200);
    assert.equal(d.json.data.hasResume, true);
    assert.equal((await JobApplication.findById(apps[0]).lean()).status, 'viewed');
    const file = await rawGet(`/jobs/${job.id}/applications/${apps[0]}/resume`, t.builder);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'application/pdf');
    assert.match(file.headers.get('content-disposition'), /attachment/);
    assert.equal(file.headers.get('cache-control'), 'no-store');
    assert.ok(Buffer.from(await file.arrayBuffer()).equals(PDF), 'decrypts to exactly the uploaded bytes');
  });
  test('status changes: shortlist, interview needs a date, hire, reject; history is kept', async () => {
    const url = (i) => `/jobs/${job.id}/applications/${apps[i]}/status`;
    assert.equal((await h.api('PATCH', url(1), { token: t.builder, body: { status: 'shortlisted' } })).json.data.status, 'shortlisted');
    assert.equal((await h.api('PATCH', url(1), { token: t.builder, body: { status: 'interview_scheduled' } })).status, 422);
    const iv = await h.api('PATCH', url(1), { token: t.builder, body: { status: 'interview_scheduled', interviewAt: new Date(Date.now() + day).toISOString(), interviewNote: 'Bring ID' } });
    assert.equal(iv.status, 200, iv.text);
    assert.equal(iv.json.data.interviewNote, 'Bring ID');
    assert.equal((await h.api('PATCH', url(1), { token: t.builder, body: { status: 'hired' } })).json.data.status, 'hired');
    assert.equal((await h.api('PATCH', url(2), { token: t.builder, body: { status: 'rejected' } })).json.data.status, 'rejected');
    assert.equal((await h.api('PATCH', url(2), { token: t.builder, body: { status: 'nonsense' } })).status, 422);
    const hist = (await h.api('GET', `/jobs/${job.id}/applications/${apps[1]}`, { token: t.builder })).json.data.statusHistory.map((x) => x.status);
    assert.deepEqual(hist.slice(0, 4), ['new', 'shortlisted', 'interview_scheduled', 'hired']);
    assert.ok((await h.api('GET', '/jobs/summary', { token: t.builder })).json.hired >= 1);
  });
  test('private notes save and come back, and are never on the public page', async () => {
    const r = await h.api('PATCH', `/jobs/${job.id}/applications/${apps[0]}/notes`, { token: t.builder, body: { notes: 'Strong closer, call after 6pm' } });
    assert.equal(r.status, 200);
    assert.equal((await h.api('GET', `/jobs/${job.id}/applications/${apps[0]}`, { token: t.builder })).json.data.ownerNotes, 'Strong closer, call after 6pm');
    assert.ok(!JSON.stringify((await h.api('GET', `/jobs/${job.slug}`)).json).includes('Strong closer'));
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/applications/${apps[0]}/notes`, { token: t.builder, body: { notes: 'x'.repeat(3001) } })).status, 422);
  });
  test('bulk status update; interviews are scheduled one at a time', async () => {
    const j = await postOne(t.builder);
    const ids = [];
    for (let i = 0; i < 3; i += 1) ids.push((await apply(j.id)).json.applicationId);
    const r = await h.api('PATCH', `/jobs/${j.id}/applications/bulk-status`, { token: t.builder, body: { ids, status: 'rejected' } });
    assert.equal(r.json.updated, 3);
    assert.equal((await h.api('PATCH', `/jobs/${j.id}/applications/bulk-status`, { token: t.builder, body: { ids, status: 'interview_scheduled' } })).status, 422);
    assert.equal((await h.api('PATCH', `/jobs/${j.id}/applications/bulk-status`, { token: t.builder, body: { ids: [], status: 'hired' } })).status, 422);
    assert.ok((await JobApplication.find({ jobId: j.id }).lean()).every((a) => a.status === 'rejected'));
  });
  test('a candidate is told when their status changes', async () => {
    const j = await postOne(t.builder, { title: 'Notify Role' });
    const withAccount = await apply(j.id, {}, undefined, t.buyer);
    await h.api('PATCH', `/jobs/${j.id}/applications/${withAccount.json.applicationId}/status`, { token: t.builder, body: { status: 'shortlisted' } });
    const notes = await Notification.find({ user: buyer._id, kind: 'job', title: /Notify Role/ }).lean();
    assert.equal(notes.length, 1);
    assert.match(notes[0].title, /shortlisted/i);
  });
  test('CSV export: the owner’s data only, spreadsheet formulas neutralised', async () => {
    const j = await postOne(t.builder);
    await apply(j.id, { applicantName: '=HYPERLINK("http://evil","x")', mobile: '9444400001' });
    await apply(j.id, { applicantName: 'Plain, Name "Quoted"', mobile: '9444400002' });
    const res = await rawGet(`/jobs/${j.id}/applications/export`, t.builder);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    assert.match(res.headers.get('content-disposition'), /attachment/);
    const body = await res.text();
    assert.ok(body.includes("'=HYPERLINK"), 'a leading = is defused');
    assert.ok(!/(^|,)=HYPERLINK/m.test(body));
    assert.ok(body.includes('"Plain, Name ""Quoted"""'));
    assert.equal(body.trim().split('\r\n').length, 3, 'header + two rows');
    assert.ok(await AuditLog.findOne({ action: 'job_applications_export' }).lean(), 'the export is recorded');
  });
});

describe('one owner can never reach another owner’s applicants', () => {
  let mineJob; let appId;
  before(async () => {
    mineJob = await postOne(t.builder, { title: 'Private Role' });
    appId = (await apply(mineJob.id, { applicantName: 'Secret Candidate', mobile: '9777700001' }, { resume: { bytes: PDF, name: 'secret.pdf' } })).json.applicationId;
  });
  const attackers = ['agent', 'other', 'owner', 'service', 'admin'];

  test('every protected route answers 404 for someone else’s requirement', async () => {
    const urls = [
      ['GET', `/jobs/my-requirements/${mineJob.id}`], ['GET', `/jobs/${mineJob.id}/applications`], ['GET', `/jobs/${mineJob.id}/applications/${appId}`],
      ['GET', `/jobs/${mineJob.id}/applications/export`], ['GET', `/jobs/${mineJob.id}/applications/${appId}/resume`],
      ['PATCH', `/jobs/${mineJob.id}/applications/${appId}/status`, { status: 'hired' }], ['PATCH', `/jobs/${mineJob.id}/applications/${appId}/notes`, { notes: 'hacked' }],
      ['PATCH', `/jobs/${mineJob.id}/applications/bulk-status`, { ids: [appId], status: 'rejected' }],
      ['PATCH', `/jobs/${mineJob.id}/status`, { status: 'closed' }], ['PUT', `/jobs/${mineJob.id}`, jobBody()], ['DELETE', `/jobs/${mineJob.id}`],
    ];
    for (const who of attackers) {
      for (const [method, url, body] of urls) {
        const r = await h.api(method, url, { token: t[who], body });
        assert.equal(r.status, 404, `${who} ${method} ${url} → ${r.status} ${r.text.slice(0, 80)}`);
        assert.ok(!r.text.includes('Secret Candidate') && !r.text.includes('9777700001'));
      }
    }
    const row = await JobApplication.findById(appId).lean();
    assert.ok(['new', 'viewed'].includes(row.status), 'nothing changed');
    assert.equal(row.ownerNotes, undefined);
    assert.equal((await JobRequirement.findById(mineJob.id).lean()).status, 'published');
  });
  test('the cross-requirement list only ever contains the caller’s own applicants', async () => {
    for (const who of attackers) {
      const list = await h.api('GET', '/jobs/applications', { token: t[who] });
      assert.equal(list.status, 200);
      assert.ok(!JSON.stringify(list.json).includes('Secret Candidate'), who);
      assert.equal((await h.api('GET', `/jobs/applications?jobId=${mineJob.id}`, { token: t[who] })).json.total, 0, `${who} asking for the foreign jobId gets nothing`);
    }
    assert.ok(JSON.stringify((await h.api('GET', '/jobs/applications', { token: t.builder })).json).includes('Secret Candidate'));
  });
  test('an application id from another requirement of the same owner is not reachable through the wrong requirement', async () => {
    const second = await postOne(t.builder, { title: 'Second Role' });
    assert.equal((await h.api('GET', `/jobs/${second.id}/applications/${appId}`, { token: t.builder })).status, 404);
  });
  test('buyers and visitors cannot use the owner routes at all', async () => {
    for (const url of ['/jobs/summary', '/jobs/my-requirements', '/jobs/applications']) {
      assert.equal((await h.api('GET', url, { token: t.buyer })).status, 403, url);
      assert.equal((await h.api('GET', url)).status, 401, url);
    }
  });
  test('a telecaller account cannot use the jobs routes', async () => {
    const tc = await h.makeUser('telecaller');
    assert.equal((await h.api('GET', '/jobs/summary', { token: await h.login(tc) })).status, 403);
  });
  test('the stored resume is encrypted: the database does not hold the plain PDF', async () => {
    const row = await JobApplication.findById(appId).lean();
    const bytes = await fileStore.read(fileStore.PRIVATE_DOCUMENTS, row.resume.fileKey);
    assert.ok(bytes && !bytes.includes(Buffer.from('%PDF')));
  });
});

describe('deleting, archiving and history', () => {
  test('a requirement with no applications is deleted; one with applications is archived and its history survives', async () => {
    const empty = await postOne(t.builder);
    assert.equal((await h.api('DELETE', `/jobs/${empty.id}`, { token: t.builder })).json.deleted, true);
    assert.equal(await JobRequirement.countDocuments({ _id: empty.id }), 0);

    const full = await postOne(t.builder, { title: 'Archive Me' });
    const a = (await apply(full.id)).json.applicationId;
    assert.equal((await h.api('DELETE', `/jobs/${full.id}`, { token: t.builder })).json.archived, true);
    assert.equal((await h.api('GET', `/jobs/${full.slug}`)).status, 404);
    assert.ok(!(await h.api('GET', '/jobs?limit=60')).json.data.some((j) => j.id === full.id));
    assert.ok(!(await h.api('GET', '/jobs/my-requirements', { token: t.builder })).json.data.some((j) => j.id === full.id));
    const archived = await h.api('GET', '/jobs/my-requirements?archived=true', { token: t.builder });
    assert.ok(archived.json.data.some((j) => j.id === full.id && j.state === 'closed'));
    assert.equal((await h.api('GET', `/jobs/${full.id}/applications/${a}`, { token: t.builder })).status, 200, 'the application is still there');
    assert.equal((await apply(full.id)).status, 404);
    assert.equal((await h.api('PUT', `/jobs/${full.id}`, { token: t.builder, body: jobBody() })).status, 409);
  });
  test('editing a requirement does not touch existing applications', async () => {
    const j = await postOne(t.builder, { title: 'Edit Keeps History' });
    const a = (await apply(j.id, { applicantName: 'Kept Person' })).json.applicationId;
    await h.api('PUT', `/jobs/${j.id}`, { token: t.builder, body: jobBody({ title: 'Edited title', vacancies: 9 }) });
    assert.equal((await JobApplication.findById(a).lean()).applicantName, 'Kept Person');
    assert.equal((await JobRequirement.findById(j.id).lean()).totalApplications, 1);
  });
  test('a requirement with no applicants shows zeros, not errors', async () => {
    const j = await postOne(t.builder);
    const r = await h.api('GET', `/jobs/${j.id}/applications`, { token: t.builder });
    assert.equal(r.status, 200);
    assert.equal(r.json.total, 0);
    assert.equal(r.json.counts.all, 0);
    const csv = await rawGet(`/jobs/${j.id}/applications/export`, t.builder);
    assert.equal((await csv.text()).trim().split('\r\n').length, 1, 'just the header');
  });
});

describe('administration: monitoring and moderation, never approval', () => {
  let job;
  before(async () => { job = await postOne(t.agent, { title: 'Questionable Offer' }); });

  test('a new requirement is public without any admin action', async () => {
    assert.equal((await h.api('GET', `/jobs/${job.slug}`)).status, 200);
  });
  test('only admins can use the admin routes', async () => {
    for (const who of ['builder', 'buyer', 'agent']) assert.equal((await h.api('GET', '/admin/jobs', { token: t[who] })).status, 403, who);
    assert.equal((await h.api('GET', '/admin/jobs')).status, 401);
  });
  test('admin lists, filters, reads details and analytics', async () => {
    const list = await h.api('GET', '/admin/jobs?q=questionable', { token: t.admin });
    assert.equal(list.status, 200);
    assert.equal(list.json.total, 1);
    assert.equal(list.json.data[0].owner.role, 'agent');
    const detail = await h.api('GET', `/admin/jobs/${job.id}`, { token: t.admin });
    assert.equal(detail.status, 200);
    assert.ok(!JSON.stringify(detail.json).includes('applicantName'), 'applicant details are not part of moderation');
    const an = await h.api('GET', '/admin/jobs/analytics', { token: t.admin });
    assert.ok(an.json.requirements.total > 0 && Array.isArray(an.json.byCategory));
  });
  test('an admin cannot read an owner’s applicants', async () => {
    const j = await postOne(t.builder);
    const a = (await apply(j.id)).json.applicationId;
    assert.equal((await h.api('GET', `/jobs/${j.id}/applications/${a}`, { token: t.admin })).status, 404);
  });
  test('reports: a visitor reports once; an admin reviews them', async () => {
    const r = await h.api('POST', `/jobs/${job.slug}/report`, { body: { reason: 'fraud', details: 'asks for a deposit' }, ip: '10.55.0.1' });
    assert.equal(r.status, 201);
    assert.equal((await h.api('POST', `/jobs/${job.slug}/report`, { body: { reason: 'fraud' }, ip: '10.55.0.1' })).status, 201, 'a repeat is accepted quietly');
    assert.equal(await JobReport.countDocuments({ jobId: job.id }), 1, 'but stored once');
    assert.equal((await h.api('POST', `/jobs/${job.slug}/report`, { body: { reason: 'nope' } })).status, 422);
    const reports = await h.api('GET', '/admin/jobs/reports', { token: t.admin });
    assert.ok(reports.json.data.length >= 1);
    assert.equal((await h.api('GET', '/admin/jobs?reported=true', { token: t.admin })).json.data[0].openReports, 1);
    const id = reports.json.data[0].id;
    assert.equal((await h.api('PATCH', `/admin/jobs/reports/${id}`, { token: t.admin, body: { status: 'resolved', resolution: 'checked' } })).status, 200);
    assert.equal((await h.api('PATCH', `/admin/jobs/reports/${id}`, { token: t.admin, body: { status: 'dismissed' } })).status, 404, 'already closed');
  });
  test('suspending needs a reason, hides the requirement, blocks applicants, keeps the owner’s control limited, and is recorded', async () => {
    assert.equal((await h.api('POST', `/admin/jobs/${job.id}/suspend`, { token: t.admin, body: {} })).status, 422);
    assert.equal((await h.api('POST', `/admin/jobs/${job.id}/suspend`, { token: t.admin, body: { reason: 'Asks candidates for a deposit' } })).status, 200);
    assert.equal((await h.api('GET', `/jobs/${job.slug}`)).status, 404);
    assert.ok(!(await h.api('GET', '/jobs?limit=60')).json.data.some((j) => j.id === job.id));
    assert.equal((await apply(job.id)).status, 404);
    const own = await h.api('GET', `/jobs/my-requirements/${job.id}`, { token: t.agent });
    assert.equal(own.json.data.state, 'suspended');
    assert.equal(own.json.data.suspension.reason, 'Asks candidates for a deposit');
    assert.equal((await h.api('PATCH', `/jobs/${job.id}/status`, { token: t.agent, body: { status: 'closed' } })).status, 403, 'the owner cannot change it while suspended');
    assert.equal((await h.api('GET', `/jobs/${job.slug}?preview=true`, { token: t.agent })).status, 200, 'the owner can still see it');
    assert.equal(await Notification.countDocuments({ user: agent._id, kind: 'job', title: /suspended/ }), 1);
    assert.equal((await h.api('POST', `/admin/jobs/${job.id}/suspend`, { token: t.admin, body: { reason: 'again again' } })).status, 409);
    const detail = await h.api('GET', `/admin/jobs/${job.id}`, { token: t.admin });
    assert.equal(detail.json.data.moderationHistory[0].action, 'suspend');
    assert.equal(detail.json.data.moderationHistory[0].reason, 'Asks candidates for a deposit');
    assert.ok(await AuditLog.findOne({ action: 'job_suspend', targetUser: agent._id }).lean(), 'an audit entry exists');
  });
  test('restoring brings it back, with the history intact', async () => {
    assert.equal((await h.api('POST', `/admin/jobs/${job.id}/restore`, { token: t.admin, body: { reason: 'Owner clarified' } })).status, 200);
    assert.equal((await h.api('GET', `/jobs/${job.slug}`)).status, 200);
    const detail = await h.api('GET', `/admin/jobs/${job.id}`, { token: t.admin });
    assert.deepEqual(detail.json.data.moderationHistory.map((x) => x.action), ['suspend', 'restore']);
  });
});

describe('job updates for the candidate', () => {
  test('a signed-in user sees only their own applications, with status changes, and none of the owner notes', async () => {
    const me = await h.makeUser('buyer'); const mine = await h.login(me);
    const j = await postOne(t.builder, { title: 'Updates Role' });
    assert.equal((await h.api('GET', '/jobs/my-applications', { token: mine })).json.total, 0, 'nothing before applying');
    const a = (await apply(j.id, {}, undefined, mine)).json.applicationId;
    await apply(j.id); // another user: must not appear
    await apply(j.id, {}, undefined, t.agent);
    await h.api('PATCH', `/jobs/${j.id}/applications/${a}/notes`, { token: t.builder, body: { notes: 'SECRET owner note' } });
    await h.api('PATCH', `/jobs/${j.id}/applications/${a}/status`, { token: t.builder, body: { status: 'shortlisted' } });
    const r = await h.api('GET', '/jobs/my-applications', { token: mine });
    assert.equal(r.status, 200);
    assert.equal(r.json.total, 1);
    assert.equal(r.json.data[0].job.title, 'Updates Role');
    assert.equal(r.json.data[0].status, 'shortlisted');
    assert.deepEqual(r.json.data[0].statusHistory.map((x) => x.status), ['new', 'shortlisted']);
    assert.ok(!r.text.includes('SECRET'));
    assert.equal((await h.api('GET', '/jobs/my-applications')).status, 401);
  });
  test('a role that is closed or removed still shows its history, without a public link', async () => {
    const me = await h.makeUser('buyer'); const mine = await h.login(me);
    const j = await postOne(t.builder);
    await apply(j.id, {}, undefined, mine);
    await h.api('DELETE', `/jobs/${j.id}`, { token: t.builder });
    const r = await h.api('GET', '/jobs/my-applications', { token: mine });
    assert.equal(r.json.total, 1);
    assert.equal(r.json.data[0].job.slug, null);
  });
});

describe('search engines', () => {
  test('the sitemap lists live requirements only, and the page itself', async () => {
    process.env.SITE_URL = 'https://example.test';
    try {
      const live = await postOne(t.builder, { title: 'Sitemap Live Role' });
      const paused = await postOne(t.builder, { title: 'Sitemap Paused Role' });
      await h.api('PATCH', `/jobs/${paused.id}/status`, { token: t.builder, body: { status: 'paused' } });
      const draft = await post(t.builder, { saveAsDraft: true });
      const xml = (await h.api('GET', '/seo/sitemap.xml')).text;
      assert.ok(xml.includes('https://example.test/jobs</loc>'));
      assert.ok(xml.includes(`https://example.test/jobs/${live.slug}</loc>`));
      assert.ok(!xml.includes(paused.slug) && !xml.includes(draft.json.data.slug));
    } finally { delete process.env.SITE_URL; }
  });
});

describe('regressions: existing behaviour is unchanged', () => {
  test('property listing and the health check still answer', async () => {
    assert.equal((await h.api('GET', '/properties')).status, 200);
    assert.equal((await h.api('GET', '/health')).status, 200);
  });
  test('the owner’s notifications list shows the job notification', async () => {
    const r = await h.api('GET', '/bots/notifications', { token: t.builder });
    assert.equal(r.status, 200);
    assert.ok(JSON.stringify(r.json).includes('New application'));
  });
});
