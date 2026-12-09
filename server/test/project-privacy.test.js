const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const Project = require('../src/models/Project');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };

const SECRET = {
  landowner: 'SECRET-LANDOWNER-91',
  survey: 'SECRET-SURVEY-77/2A',
  reviewNote: 'SECRET-REVIEW-NOTE',
  promoter: 'SECRET-PROMOTER-NAME',
  village: 'SECRET-VILLAGE',
  taluk: 'SECRET-TALUK',
  district: 'SECRET-DISTRICT',
};

let seq = 0;
async function makeProject(extra = {}) {
  seq += 1;
  return Project.create({
    builder: u.builder._id,
    name: `Privacy Project ${seq}`,
    slug: `privacy-project-${seq}-${process.pid}`,
    locality: 'OMR',
    city: 'Chennai',
    projectType: 'apartment',
    status: 'ongoing',
    verificationStatus: 'verified',
    reraNo: 'TN/01/Building/0001/2024',
    reraPromoterName: SECRET.promoter,
    surveyNumbers: [SECRET.survey],
    village: SECRET.village,
    taluk: SECRET.taluk,
    district: SECRET.district,
    landOwnershipType: 'owned',
    landownerName: SECRET.landowner,
    materialChangedAt: new Date('2026-01-01T00:00:00Z'),
    reviewNote: SECRET.reviewNote,
    reviewedBy: u.admin._id,
    reviewedAt: new Date('2026-01-02T00:00:00Z'),
    ...extra,
  });
}

function leaks(text) {
  return Object.values(SECRET).filter((v) => text.includes(String(v)));
}

before(async () => {
  await h.start();
  u.admin = await h.makeUser('admin');
  u.builder = await h.makeUser('builder');
  u.buyer = await h.makeUser('buyer');
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(h.stop);

describe('public project privacy', () => {
  test('public list/detail/bot never expose internal compliance or reviewer fields', async () => {
    const p = await makeProject({ name: 'Shown Project' });
    const responses = await Promise.all([
      api('GET', '/projects?limit=50'),
      api('GET', `/projects/${p.slug}`),
      api('GET', `/projects/${p._id}`),
      api('GET', `/projects/${p._id}/summary`),
    ]);
    for (const r of responses) {
      assert.equal(r.status, 200, `${r.status} ${r.text}`);
      assert.deepEqual(leaks(r.text), [], `leaked from response: ${r.text.slice(0, 200)}`);
    }

    const list = ok(await api('GET', '/projects?limit=50'));
    const row = list.data.find((x) => x.slug === p.slug);
    assert.ok(row, 'project present in list');
    assert.equal(row.rera_no, 'TN/01/Building/0001/2024');
    assert.equal(row.landowner_name, undefined);
    assert.equal(row.survey_numbers, undefined);
    assert.equal(row.review_note, undefined);
    assert.equal(row.material_changed_at, undefined);

    const detail = ok(await api('GET', `/projects/${p.slug}`)).data;
    assert.equal(detail.name, 'Shown Project');
    assert.equal(detail.landowner_name, undefined);
    assert.equal(detail.survey_numbers, undefined);
    assert.equal(detail.rera_promoter_name, undefined);
    assert.equal(detail.village, undefined);
    assert.equal(detail.taluk, undefined);
    assert.equal(detail.district, undefined);
    assert.equal(detail.reviewed_by, undefined);
    assert.equal(detail.reviewed_at, undefined);
    assert.equal(detail.review_note, undefined);
    assert.equal(detail.material_changed_at, undefined);

    // builder's own list still gets material_changed_at for the pending-changes label
    const mine = ok(await api('GET', '/projects/mine/list', { token: t.builder }));
    const own = mine.data.find((x) => x.id === String(p._id));
    assert.ok(own);
    assert.ok(Object.prototype.hasOwnProperty.call(own, 'material_changed_at'));
    assert.equal(own.landowner_name, undefined);
    assert.equal(own.survey_numbers, undefined);
    assert.equal(own.review_note, undefined);
  });
});
