// Jobs & Requirements: the formatting and validation the pages rely on.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CATEGORIES, JOB_TYPE, salaryText, experienceText, deadlineText, daysLeft, emptyJob, toBody, toForm, validateJob,
  emptyApplication, validateApplication, toApplicationData, whatsappLink, fileSize,
} from '../src/utils/jobs.js';

const valid = (extra = {}) => ({
  ...emptyJob(), title: 'Sales Executive', category: 'Telecalling', city: 'Chennai',
  description: 'Handle inbound enquiries and book site visits for premium apartments every day.',
  salaryType: 'range', minSalary: '20000', maxSalary: '30000', ...extra,
});
const day = 86400000;

describe('vocabulary', () => {
  test('lists the fifteen categories and six job types from the brief', () => {
    assert.equal(CATEGORIES.length, 15);
    assert.ok(CATEGORIES.includes('Real Estate Sales') && CATEGORIES.includes('Other'));
    assert.deepEqual(Object.values(JOB_TYPE), ['Full Time', 'Part Time', 'Contract', 'Freelance', 'Internship', 'Temporary']);
  });
});

describe('salary text', () => {
  test('range, fixed, commission, mixed and negotiable', () => {
    assert.equal(salaryText({ salary: { type: 'range', min: 20000, max: 35000, frequency: 'monthly' } }), '₹20,000 – ₹35,000 per month');
    assert.equal(salaryText({ salary: { type: 'fixed', min: 1500000, frequency: 'yearly' } }), '₹15,00,000 per year');
    assert.equal(salaryText({ salary: { type: 'commission' } }), 'Commission based');
    assert.equal(salaryText({ salary: { type: 'salary-commission', min: 15000, frequency: 'monthly' } }), '₹15,000 per month + commission');
    assert.equal(salaryText({ salary: { type: 'negotiable' } }), 'Negotiable');
    assert.equal(salaryText({}), 'Negotiable');
  });
  test('experience and deadline wording', () => {
    assert.equal(experienceText({ experience: { minYears: 1, maxYears: 4 } }), '1–4 yrs');
    assert.equal(experienceText({ experience: { minYears: 3, maxYears: null } }), '3+ yrs');
    assert.equal(experienceText({ experience: { level: 'fresher', minYears: 0, maxYears: null } }), 'Fresher');
    const now = Date.parse('2026-05-10T06:00:00Z');
    assert.equal(daysLeft({}, now), null);
    assert.equal(deadlineText({ applicationDeadline: new Date(now + 3 * day).toISOString() }, now), '3 days left');
    assert.equal(deadlineText({ applicationDeadline: new Date(now + day).toISOString() }, now), '1 day left');
    assert.equal(deadlineText({ applicationDeadline: new Date(now - day).toISOString() }, now), 'Applications closed');
    assert.equal(deadlineText({}, now), '');
  });
});

describe('the posting form', () => {
  test('a complete form has no errors', () => assert.deepEqual(validateJob(valid()), {}));

  test('required fields are named', () => {
    const e = validateJob(valid({ title: ' ', category: '', description: 'short', city: '', vacancies: '0' }));
    for (const k of ['title', 'category', 'description', 'city', 'vacancies']) assert.ok(e[k], k);
  });
  test('salary rules match the server', () => {
    assert.equal(validateJob(valid({ minSalary: '40000', maxSalary: '30000' })).maxSalary, 'Maximum salary cannot be less than minimum salary');
    assert.ok(validateJob(valid({ minSalary: '' })).minSalary);
    assert.ok(validateJob(valid({ minSalary: '-5' })).minSalary);
    assert.ok(validateJob(valid({ salaryType: 'commission', commission: '' })).commission);
    assert.deepEqual(validateJob(valid({ salaryType: 'commission', commission: '1% of each sale', minSalary: '', maxSalary: '' })), {});
    assert.deepEqual(validateJob(valid({ salaryType: 'negotiable', minSalary: '', maxSalary: '' })), {});
    assert.ok(validateJob(valid({ salaryType: 'fixed', minSalary: '' })).minSalary);
  });
  test('experience range and deadline', () => {
    assert.ok(validateJob(valid({ minExperience: '5', maxExperience: '2' })).maxExperience);
    const now = new Date('2026-05-10T06:00:00Z');
    assert.ok(validateJob(valid({ applicationDeadline: '2026-05-09' }), now).applicationDeadline);
    assert.deepEqual(validateJob(valid({ applicationDeadline: '2026-05-20' }), now), {});
  });
  test('the request body is clean: lists split, empties dropped, no owner field ever sent', () => {
    const b = toBody(valid({ skills: 'Sales, CRM ,, Calling', responsibilities: 'Call leads\n\n Book visits ', companyName: '  ', minSalary: '20000', maxSalary: '30000' }));
    assert.deepEqual(b.skills, ['Sales', 'CRM', 'Calling']);
    assert.deepEqual(b.responsibilities, ['Call leads', 'Book visits']);
    assert.equal(b.companyName, undefined);
    assert.equal(b.vacancies, 1);
    assert.equal(b.minSalary, 20000);
    for (const k of ['ownerId', 'status', 'slug', 'ownerRole']) assert.ok(!(k in b), k);
    assert.equal('saveAsDraft' in b, false);
    assert.equal(toBody(valid(), { saveAsDraft: true }).saveAsDraft, true);
  });
  test('pay fields that do not apply are not sent', () => {
    const b = toBody(valid({ salaryType: 'negotiable', minSalary: '99', maxSalary: '100', commission: 'x' }));
    assert.equal(b.minSalary, undefined); assert.equal(b.maxSalary, undefined); assert.equal(b.commission, undefined);
  });
  test('an owner-view job loads back into the form', () => {
    const f = toForm({
      title: 'T', category: 'Telecalling', description: 'D', responsibilities: ['a', 'b'], skills: ['x', 'y'], benefits: [], vacancies: 2,
      jobType: 'contract', workMode: 'hybrid', experience: { level: 'mid' }, form: { minExperience: 2, maxExperience: '', minSalary: 100, maxSalary: 200 },
      salary: { type: 'range', frequency: 'weekly' }, location: { city: 'Madurai', state: 'Tamil Nadu' }, applicationDeadline: '2026-06-01T18:29:59.000Z', contactPreference: 'call',
    });
    assert.equal(f.responsibilities, 'a\nb'); assert.equal(f.skills, 'x, y'); assert.equal(f.minSalary, '100'); assert.equal(f.maxExperience, '');
    assert.equal(f.applicationDeadline, '2026-06-01'); assert.equal(f.city, 'Madurai');
  });
});

describe('the application form', () => {
  const ok = (extra = {}) => ({ ...emptyApplication(), applicantName: 'Asha Kumar', mobile: '98765 43210', experienceType: 'fresher', consent: true, ...extra });
  const pdf = (extra = {}) => ({ name: 'cv.pdf', type: 'application/pdf', size: 1000, ...extra });

  test('name, mobile, fresher-or-experienced and consent are required; everything else is optional', () => {
    assert.deepEqual(validateApplication(ok(), null), {});
    const e = validateApplication(emptyApplication(), null);
    assert.ok(e.applicantName && e.mobile && e.consent && e.experienceType);
    assert.equal(Object.keys(e).length, 4);
  });
  test('mobile numbers: spellings accepted, bad numbers refused', () => {
    for (const m of ['9876543210', '+91 98765 43210', '09876543210']) assert.equal(validateApplication(ok({ mobile: m }), null).mobile, undefined, m);
    for (const m of ['12345', '5876543210', 'abc']) assert.ok(validateApplication(ok({ mobile: m }), null).mobile, m);
  });
  test('email, experience and salary', () => {
    assert.ok(validateApplication(ok({ email: 'nope' }), null).email);
    assert.equal(validateApplication(ok({ email: 'a@b.co' }), null).email, undefined);
    assert.ok(validateApplication(ok({ experienceType: 'experienced', totalExperience: '99' }), null).totalExperience);
    assert.equal(validateApplication(ok({ experienceType: 'fresher', totalExperience: '99' }), null).totalExperience, undefined, 'a fresher is not asked, so it is not checked');
    assert.ok(validateApplication(ok({ expectedSalary: '-1' }), null).expectedSalary);
  });
  test('resume must be a PDF within 5 MB; supporting files PDF or image', () => {
    assert.equal(validateApplication(ok(), pdf()).resume, undefined);
    assert.match(validateApplication(ok(), pdf({ size: 6 * 1024 * 1024 })).resume, /5 MB/);
    assert.match(validateApplication(ok(), pdf({ name: 'cv.docx', type: 'application/msword' })).resume, /PDF/);
    assert.ok(validateApplication(ok(), null, [{ name: 'run.exe', size: 10 }]).documents);
    assert.equal(validateApplication(ok(), null, [{ name: 'id.png', size: 10 }]).documents, undefined);
  });
  test('the multipart body carries consent, files and the honeypot, and skips empty fields', () => {
    const fd = toApplicationData(ok({ email: '', website: '' }), new Blob(['x']), [new Blob(['a']), new Blob(['b'])]);
    assert.equal(fd.get('applicantName'), 'Asha Kumar');
    assert.equal(fd.get('consent'), 'true');
    assert.equal(fd.has('email'), false);
    assert.equal(fd.has('website'), false);
    assert.ok(fd.has('resume'));
    assert.equal(fd.getAll('documents').length, 2);
  });
  test('a fresher sends no work history; an experienced candidate does', () => {
    const fresh = toApplicationData(ok({ experienceType: 'fresher', totalExperience: '7', currentJobTitle: 'Manager' }), null);
    assert.equal(fresh.get('totalExperience'), '0');
    assert.equal(fresh.get('experienceLevel'), 'fresher');
    assert.equal(fresh.has('currentJobTitle'), false);
    const exp = toApplicationData(ok({ experienceType: 'experienced', totalExperience: '3', currentJobTitle: 'Executive' }), null);
    assert.equal(exp.get('totalExperience'), '3');
    assert.equal(exp.get('currentJobTitle'), 'Executive');
  });
  test('helpers', () => {
    assert.equal(whatsappLink('098765 43210'), 'https://wa.me/919876543210');
    assert.equal(whatsappLink('9876543210', 'Hi there'), 'https://wa.me/919876543210?text=Hi%20there');
    assert.equal(fileSize(2048), '2 KB'); assert.equal(fileSize(3 * 1048576), '3.0 MB');
  });
});

describe('wiring', () => {
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  test('the public Jobs route is whitelisted for the static host rewrites', () => {
    assert.match(read('../vercel.json'), /\|jobs\|/);
    assert.match(read('../../docs/deploy/hostinger-seo-routing.htaccess'), /\|jobs\|/);
  });
  test('the nav has a Jobs link and the dashboard routes are limited to posting roles', () => {
    assert.match(read('../src/components/Navbar.jsx'), /to: '\/jobs', label: 'Jobs'/);
    const app = read('../src/App.jsx');
    assert.match(app, /path="jobs\/new" element=\{\s*<ProtectedRoute roles=\{\['owner', 'agent', 'builder', 'service', 'admin'\]\}><RequireApproved>/);
    assert.match(app, /path="admin\/jobs" element=\{\s*<ProtectedRoute roles=\{\['admin'\]\}>/);
  });
});
