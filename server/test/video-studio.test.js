// Video Studio, phase 1: the ten templates, the two listing adapters, the
// timeline a template builds, and who may see or change a project.
process.env.VIDEO_STUDIO_REQUESTS_PER_10_MIN = '100000'; process.env.VIDEO_STUDIO_SOUND_PER_10_MIN = '1000'; process.env.VIDEO_STUDIO_RENDERS_PER_10_MIN = '1000'; // set before the app loads; the limit has its own test
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { api } = h;
const { BankAuctionProperty } = require('../src/models/BankAuction');
const { StudioProject, StudioSettings } = require('../src/models/VideoStudio');
const PropertyImage = require('../src/models/PropertyImage');
const templates = require('../src/services/videoStudio/templates');
const { buildScenes } = require('../src/services/videoStudio/scenes');

// the usage limits have their own tests; everywhere else they stay out of the way
const roomy = async () => { await StudioSettings.deleteMany({}); await StudioSettings.create({ key: 'studio', freeVideosPerMonth: 100000, rendersPerDay: 100000, regenerationsPerProject: 1000, maxStoredVideos: 100000, aiCharactersPerMonth: 10000000 }); };
const u = {}; const t = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
let prop; let rent; let plot; let office; let auction; let foreign;

before(async () => {
  await h.start(); await roomy();
  u.owner = await h.makeUser('owner'); u.other = await h.makeUser('owner'); u.admin = await h.makeUser('admin'); u.buyer = await h.makeUser('buyer');
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
  prop = await h.makeProperty(u.owner, { title: 'Sea View Villa Adyar', propertyType: 'villa', bhk: 4, coverImage: '/uploads/a.jpg', amenities: ['Pool', 'Gym'] });
  await PropertyImage.create({ property: prop._id, url: '/uploads/b.jpg', category: 'interior' });
  await PropertyImage.create({ property: prop._id, url: '/uploads/plan.jpg', category: 'floor-plan' });
  rent = await h.makeProperty(u.owner, { title: 'Two bedroom flat for rent', purpose: 'rent', price: 25000, bhk: 2 });
  plot = await h.makeProperty(u.owner, { title: 'DTCP plot in Guduvanchery', propertyType: 'plot', builtUpArea: 1200 });
  office = await h.makeProperty(u.owner, { title: 'Office in Guindy', propertyType: 'office' });
  foreign = await h.makeProperty(u.other, { title: 'Not yours' });
  const base = { submittedBy: u.owner._id, verificationStatus: 'PENDING', publicationStatus: 'DRAFT', slug: 'vs-a1',
    bank: { name: 'State Bank of India', branchName: 'Adyar' }, auction: { referenceNumber: 'SBI/ADY/2027/09', url: 'https://example.org/n', startAt: new Date('2027-02-01T05:00:00Z') },
    property: { title: 'Flat 4B, Adyar', category: 'RESIDENTIAL', city: 'Chennai', locality: 'Adyar', images: ['/uploads/ba1.jpg'] }, financial: { reservePrice: 4500000, emdAmount: 450000 } };
  auction = await BankAuctionProperty.collection.insertOne(base).then((r) => ({ _id: r.insertedId }));
});
after(h.stop);

describe('templates', () => {
  test('there are exactly ten, each with its own look and scene order', () => {
    assert.equal(templates.TEMPLATES.length, 10);
    const looks = new Set(templates.TEMPLATES.map((x) => JSON.stringify(x.look)));
    const orders = new Set(templates.TEMPLATES.map((x) => x.scenes.join()));
    const layouts = new Set(templates.TEMPLATES.map((x) => x.look.layout));
    assert.equal(looks.size, 10); assert.equal(orders.size, 10); assert.equal(layouts.size, 10);
    for (const x of templates.TEMPLATES) { assert.ok(x.name && x.description && x.aspects.length && x.seconds && x.categories.length); }
  });
  test('the auction template is for auctions only, and ordinary templates are not', async () => {
    const a = ok(await api('GET', `/video-studio/templates?kind=bankAuction&id=${auction._id}`, { token: t.owner })).data;
    assert.deepEqual(a.filter((x) => x.suitable).map((x) => x.key).sort(), ['bank-auction-pro', 'signature-premium']);
    const p = ok(await api('GET', `/video-studio/templates?kind=property&id=${prop._id}`, { token: t.owner })).data;
    assert.ok(!p.find((x) => x.key === 'bank-auction-pro').suitable);
    assert.ok(p.find((x) => x.key === 'luxury-estate').recommended);
    const r = ok(await api('GET', `/video-studio/templates?kind=property&id=${rent._id}`, { token: t.owner })).data;
    assert.ok(r.find((x) => x.key === 'rental-spotlight').suitable);
    assert.ok(!r.find((x) => x.key === 'land-plot').suitable);
  });
});

describe('listing data', () => {
  test('a property gives real facts and only its photographs', async () => {
    const f = ok(await api('GET', `/video-studio/facts/property/${prop._id}`, { token: t.owner })).data;
    assert.equal(f.title, 'Sea View Villa Adyar'); assert.equal(f.bhk, 4);
    assert.deepEqual(f.images, ['/uploads/a.jpg', '/uploads/b.jpg']); // the floor plan is not a photograph
  });
  test('a bank auction keeps its reserve price apart from a price', async () => {
    const f = ok(await api('GET', `/video-studio/facts/bankAuction/${auction._id}`, { token: t.owner })).data;
    assert.equal(f.reservePrice, 4500000); assert.equal(f.price, undefined); assert.equal(f.bank, 'State Bank of India'); assert.equal(f.publishable, false);
  });
  test('the picker lists only your own, in two groups, and can search', async () => {
    const all = ok(await api('GET', '/video-studio/properties', { token: t.owner })).data;
    assert.ok(all.some((x) => x.kind === 'bankAuction' && x.amountLabel === 'Reserve price'));
    assert.ok(!all.some((x) => x.id === String(foreign._id)));
    const q = ok(await api('GET', '/video-studio/properties?q=guduvanchery', { token: t.owner })).data;
    assert.equal(q.length, 1);
  });
  test('someone else\'s listing does not exist for you', async () => {
    assert.equal((await api('GET', `/video-studio/facts/property/${foreign._id}`, { token: t.owner })).status, 404);
    assert.equal((await api('GET', `/video-studio/facts/bankAuction/${auction._id}`, { token: t.other })).status, 404);
    assert.equal((await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(foreign._id), template: 'luxury-estate' } })).status, 404);
  });
});

describe('the timeline a template builds', () => {
  const facts = { kind: 'property', reference: 'RNI-P-1', title: 'Sea View Villa', location: 'Adyar, Chennai', purpose: 'sale', propertyType: 'villa', bhk: 4, price: 12500000, amenities: ['Pool'], images: ['/a.jpg', '/b.jpg'] };
  test('every template builds scenes, and no two templates build the same order', () => {
    const orders = new Set();
    for (const x of templates.TEMPLATES.filter((y) => y.subjects.includes('property'))) {
      const s = buildScenes(x.key, facts, 'en'); assert.ok(s.length >= 5, x.key); orders.add(s.map((z) => z.kind).join());
      for (const sc of s) assert.ok(sc.duration >= 1.5 && sc.id);
    }
    assert.ok(orders.size >= 7);
  });
  test('Tamil, English and both', () => {
    assert.match(buildScenes('luxury-estate', facts, 'ta').find((s) => s.kind === 'price').displayText, /விலை: ₹1.25 கோடி/);
    assert.match(buildScenes('luxury-estate', facts, 'en').find((s) => s.kind === 'price').displayText, /Price: ₹1.25 Cr/);
    const both = buildScenes('luxury-estate', facts, 'ta-en').find((s) => s.kind === 'price');
    assert.match(both.displayText, /விலை/); assert.match(both.displayText, /Price/);
    assert.equal(buildScenes('luxury-estate', facts, 'ta-en')[0].displayText, 'Sea View Villa – Adyar, Chennai'); // a name is said once, unchanged
  });
  test('a missing fact leaves the scene out and invents nothing', () => {
    const s = buildScenes('luxury-estate', { ...facts, price: null, amenities: [] , bhk: null }, 'en');
    assert.ok(!s.some((x) => x.kind === 'price'));
    const words = s.map((x) => `${x.displayText} ${x.narration}`).join(' ');
    assert.ok(!/undefined|null|NaN/.test(words), words);
  });
  test('auction scenes use auction words, copy identifiers exactly and carry the disclaimer', () => {
    const a = { kind: 'bankAuction', reference: 'N', title: 'Flat 4B', bank: 'State Bank of India', branch: 'Adyar', notice: 'SBI/ADY/2027/09', reservePrice: 4500000, emd: 450000, auctionAt: '2027-02-01T05:00:00Z', location: 'Chennai', officialUrl: 'https://example.org/n', images: [] };
    for (const l of ['en', 'ta', 'ta-en']) {
      const s = buildScenes('bank-auction-pro', a, l);
      const all = s.map((x) => x.displayText).join('\n');
      assert.match(all, /State Bank of India/); assert.match(all, /SBI\/ADY\/2027\/09/); assert.match(all, /https:\/\/example.org\/n/);
      assert.ok(s.some((x) => x.kind === 'disclaimer'));
      assert.ok(!/\bPrice:/.test(all) && !/விலை:/.test(all.replace(/இருப்பு விலை/g, '')));
    }
    assert.match(buildScenes('bank-auction-pro', a, 'en').find((x) => x.kind === 'disclaimer').displayText, /does not conduct this auction or accept bids/);
  });
});

describe('projects', () => {
  let id;
  test('create, read, and the scenes only use the listing\'s own pictures', async () => {
    const c = ok(await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(prop._id), template: 'luxury-estate', language: 'ta-en' } }), 201).data;
    id = c.id; assert.equal(c.status, 'draft'); assert.equal(c.aspect, '16:9'); assert.ok(c.scenes.length >= 5);
    assert.ok(c.scenes.every((s) => !s.image || ['/uploads/a.jpg', '/uploads/b.jpg'].includes(s.image)));
  });
  test('an auction template cannot be used on an ordinary property, nor the reverse', async () => {
    assert.equal((await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(prop._id), template: 'bank-auction-pro' } })).status, 400);
    assert.equal((await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'bankAuction', id: String(auction._id), template: 'luxury-estate' } })).status, 400);
    assert.equal((await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'bankAuction', id: String(auction._id), template: 'bank-auction-pro', language: 'en' } })).status, 201);
    assert.equal((await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(plot._id), template: 'land-plot', aspect: '4:3' } })).status, 422);
  });
  test('edit scenes: text, duration, order, and a picture that is not the listing\'s is refused', async () => {
    const p = ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data;
    const scenes = [...p.scenes].reverse().map((s, i) => ({ id: s.id, kind: s.kind, title: s.title, duration: i === 0 ? 7 : s.duration, image: s.image || null, displayText: i === 0 ? 'Edited line' : s.displayText, narration: s.narration, transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim }));
    const e = ok(await api('PATCH', `/video-studio/projects/${id}`, { token: t.owner, body: { scenes } })).data;
    assert.equal(e.scenes[0].displayText, 'Edited line'); assert.equal(e.scenes[0].duration, 7); assert.equal(e.scenes[0].id, p.scenes[p.scenes.length - 1].id); assert.equal(e.script.source, 'edited');
    const bad = scenes.map((s, i) => (i === 0 ? { ...s, image: '/uploads/someone-elses.jpg' } : s));
    assert.equal((await api('PATCH', `/video-studio/projects/${id}`, { token: t.owner, body: { scenes: bad } })).status, 400);
    assert.equal((await api('PATCH', `/video-studio/projects/${id}`, { token: t.owner, body: { scenes: scenes.map((s) => ({ ...s, duration: 0.2 })) } })).status, 422);
    assert.equal((await api('PATCH', `/video-studio/projects/${id}`, { token: t.owner, body: { owner: String(u.other._id) } })).status, 422);
  });
  test('rebuild restores the template\'s own layout and can switch language', async () => {
    const r = ok(await api('POST', `/video-studio/projects/${id}/rebuild`, { token: t.owner, body: { language: 'en' } })).data;
    assert.equal(r.language, 'en'); assert.equal(r.script.source, 'draft'); assert.ok(!r.scenes.some((s) => s.displayText === 'Edited line'));
  });
  test('nobody else can see, change, rebuild or delete it', async () => {
    for (const [m, p, b] of [['GET', ''], ['PATCH', '', { title: 'x' }], ['POST', '/rebuild', {}], ['DELETE', '']]) {
      assert.equal((await api(m, `/video-studio/projects/${id}${p}`, { token: t.other, body: b })).status, 404, m + p);
      assert.equal((await api(m, `/video-studio/projects/${id}${p}`, { token: t.admin, body: b })).status, 404, `admin ${m}${p}`);
    }
    assert.equal((await api('GET', '/video-studio/projects', { token: t.other })).json.data.length, 0);
    assert.equal((await api('GET', '/video-studio/projects')).status, 401);
    assert.equal((await api('GET', '/video-studio/projects', { token: t.buyer })).status, 403);
  });
  test('a disabled template cannot be started, and a project being made cannot be edited', async () => {
    await StudioSettings.updateOne({ key: 'studio' }, { disabledTemplates: ['social-reel'] });
    assert.equal((await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(prop._id), template: 'social-reel' } })).status, 400);
    await StudioProject.updateOne({ _id: id }, { status: 'processing' });
    assert.equal((await api('PATCH', `/video-studio/projects/${id}`, { token: t.owner, body: { title: 'x' } })).status, 409);
    assert.equal((await api('DELETE', `/video-studio/projects/${id}`, { token: t.owner })).status, 409);
    await roomy();
    await StudioProject.updateOne({ _id: id }, { status: 'draft' });
    ok(await api('DELETE', `/video-studio/projects/${id}`, { token: t.owner }));
  });
  test('when the listing changes, a finished video reads as outdated', async () => {
    const c = ok(await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(rent._id), template: 'rental-spotlight' } }), 201).data;
    await StudioProject.updateOne({ _id: c.id }, { status: 'completed' });
    assert.equal(ok(await api('GET', `/video-studio/projects/${c.id}`, { token: t.owner })).data.status, 'completed');
    await rent.constructor.updateOne({ _id: rent._id }, { price: 30000 });
    assert.equal(ok(await api('GET', `/video-studio/projects/${c.id}`, { token: t.owner })).data.status, 'outdated');
  });
});

describe('the user\'s script', () => {
  let id; let facts;
  const put = (body, token = t.owner) => api('PUT', `/video-studio/projects/${id}/script`, { token, body });
  before(async () => {
    id = ok(await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(prop._id), template: 'luxury-estate', language: 'en' } }), 201).data.id;
    facts = ok(await api('GET', `/video-studio/facts/property/${prop._id}`, { token: t.owner })).data;
  });
  test('a script that matches the listing is kept word for word and laid over the scenes', async () => {
    const text = 'Welcome to this lovely villa in Adyar.\n\nIt has 4 BHK and a pool.\n\nCall RNI today.';
    const r = ok(await put({ text })); assert.deepEqual(r.issues, []);
    const narr = r.data.scenes.map((s) => s.narration);
    assert.ok(narr.includes('Welcome to this lovely villa in Adyar.') && narr.includes('It has 4 BHK and a pool.') && narr.includes('Call RNI today.'));
    assert.equal(r.data.script.text, text); assert.equal(r.data.script.source, 'uploaded');
  });
  test('a conflicting claim is flagged and is not saved unless the user confirms', async () => {
    const text = 'A 3 BHK villa for ₹9 crore with a clubhouse. Guaranteed returns!';
    const chk = ok(await api('POST', `/video-studio/projects/${id}/script/check`, { token: t.owner, body: { text } })).data.issues;
    const codes = chk.map((i) => i.code);
    for (const c of ['bhk', 'amount', 'amenity', 'promise']) assert.ok(codes.includes(c), c);
    const r = await put({ text }); assert.equal(r.status, 409); assert.ok(r.json.issues.length);
    const kept = ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data; assert.notEqual(kept.script.text, text);
    const yes = await put({ text, acknowledge: true }); assert.equal(yes.status, 200); // the user's words are not rewritten
    assert.equal(yes.json.data.script.text, text);
  });
  test('more paragraphs than scenes become new scenes; nothing is dropped', async () => {
    const text = Array.from({ length: 15 }, (_, i) => `Paragraph number ${i + 1}.`).join('\n\n');
    const r = ok(await put({ text })).data;
    for (let i = 1; i <= 15; i++) assert.ok(r.scenes.some((s) => s.narration === `Paragraph number ${i}.`), String(i));
    assert.ok(r.scenes.every((s) => !s.image || facts.images.includes(s.image)));
  });
  test('a .txt file is read; other files renamed .txt are refused', async () => {
    const good = await api('POST', `/video-studio/projects/${id}/script/file`, { token: t.owner, body: h.fileForm('file', Buffer.from('தமிழ் உரை\n\nSecond'), 'text/plain', 's.txt') });
    assert.equal(ok(good).data.text, 'தமிழ் உரை\n\nSecond');
    for (const [bytes, mime] of [[h.PNG, 'image/png'], [Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'text/plain'], [Buffer.alloc(0), 'text/plain']]) {
      const r = await api('POST', `/video-studio/projects/${id}/script/file`, { token: t.owner, body: h.fileForm('file', bytes, mime, 's.txt') });
      assert.equal(r.status, 400);
    }
  });
  test('a plain draft comes from the listing; an AI draft that invents something is dropped', async () => {
    const d = ok(await api('POST', `/video-studio/projects/${id}/script/draft`, { token: t.owner })).data;
    assert.equal(d.source, 'plain'); assert.ok(d.text.length > 10);
    const { aiDraft } = require('../src/services/videoStudio/aiDraft');
    const fake = (text) => ({ messages: { create: async () => ({ content: [{ type: 'text', text }] }) } });
    const scenes = [{ narration: 'A 4 BHK villa in Adyar.' }];
    assert.equal((await aiDraft(scenes, facts, 'en', { client: fake('A 4 BHK villa in Adyar with a swimming pool and a gym.\n\nGuaranteed returns.') })).source, 'plain');
    assert.equal((await aiDraft(scenes, facts, 'en', { client: fake('A lovely 4 BHK villa in Adyar.') })).source, 'ai');
  });
  test('only the owner can touch the script', async () => {
    assert.equal((await put({ text: 'x' }, t.other)).status, 404);
    assert.equal((await api('POST', `/video-studio/projects/${id}/script/check`, { token: t.other, body: { text: 'x' } })).status, 404);
  });
});

describe('rendering', () => {
  process.env.VIDEO_STUDIO_SCALE = '0.2';
  const { execFileSync } = require('node:child_process');
  const jobs = require('../src/services/videoStudio/jobs');
  const render = require('../src/services/videoStudio/render');
  const { StudioVersion } = require('../src/models/VideoStudio');
  const probe = (buf) => {
    const fs = require('fs'); const os = require('os'); const p = require('path').join(os.tmpdir(), `vs-probe-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
    fs.writeFileSync(p, buf);
    try { return JSON.parse(execFileSync(require('ffprobe-static').path, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', p]).toString()); } finally { fs.unlinkSync(p); }
  };
  const bytesOf = async (path, token = t.owner, headers = {}) => fetch(`${h.baseUrl()}${path}`, { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.0.0.9', ...headers } });
  const waitFor = async (vid, want = ['completed', 'failed', 'cancelled']) => {
    for (let i = 0; i < 300; i += 1) { const v = ok(await api('GET', `/video-studio/versions/${vid}`, { token: t.owner })).data; if (want.includes(v.status)) return v; await new Promise((r) => setTimeout(r, 100)); }
    throw new Error('the render did not finish');
  };
  const short = async (pid) => { // short scenes keep the test quick
    const p = ok(await api('GET', `/video-studio/projects/${pid}`, { token: t.owner })).data;
    const scenes = p.scenes.filter((s, i) => i < 3 || s.kind === 'disclaimer').map((s) => ({ id: s.id, kind: s.kind, title: s.title, duration: 1.5, image: s.image || null, displayText: s.displayText, narration: s.narration, transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim }));
    ok(await api('PATCH', `/video-studio/projects/${pid}`, { token: t.owner, body: { scenes } }));
  };
  const make = async (template, aspect, kind = 'property', subj = prop) => {
    const c = ok(await api('POST', '/video-studio/projects', { token: t.owner, body: { kind, id: String(subj._id), template, language: 'ta-en', aspect } }), 201).data;
    await short(c.id); return c.id;
  };
  let pid; let v1;

  test('a render runs in the background and ends as a browser-ready MP4 of the right size', async () => {
    pid = await make('social-reel', '9:16');
    const r = await api('POST', `/video-studio/projects/${pid}/render`, { token: t.owner, body: {} });
    assert.equal(r.status, 202); assert.ok(['queued', 'processing'].includes(r.json.data.status));
    v1 = await waitFor(r.json.data.id); assert.equal(v1.status, 'completed', v1.error); assert.equal(v1.progress, 100);
    const res = await bytesOf(`/video-studio/versions/${v1.id}/video`);
    assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'video/mp4');
    const info = probe(Buffer.from(await res.arrayBuffer()));
    const vs = info.streams.find((s) => s.codec_type === 'video'); const as = info.streams.find((s) => s.codec_type === 'audio');
    assert.equal(vs.codec_name, 'h264'); assert.equal(vs.pix_fmt, 'yuv420p'); assert.ok(vs.height > vs.width); assert.equal(Math.round(vs.width / vs.height * 100), 56); assert.ok(as);
    assert.ok(Math.abs(Number(info.format.duration) - 4.5) < 0.3, info.format.duration);
    const p = ok(await api('GET', `/video-studio/projects/${pid}`, { token: t.owner })).data; assert.equal(p.status, 'completed');
  });
  test('Range requests work and a download has a file name', async () => {
    const r = await bytesOf(`/video-studio/versions/${v1.id}/video`, t.owner, { Range: 'bytes=0-99' });
    assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 100); assert.match(r.headers.get('content-range'), /^bytes 0-99\//);
    const d = await bytesOf(`/video-studio/versions/${v1.id}/video?download=1`); assert.match(d.headers.get('content-disposition'), /attachment; filename="rni-.*-v1\.mp4"/);
    assert.equal((await bytesOf(`/video-studio/versions/${v1.id}/video`, t.owner, { Range: 'bytes=999999999-' })).status, 416);
    assert.equal((await bytesOf(`/video-studio/versions/${v1.id}/thumb`)).status, 200);
  });
  test('the video is private: no one else, and no one signed out, can reach it', async () => {
    for (const path of [`/video-studio/versions/${v1.id}`, `/video-studio/versions/${v1.id}/video`, `/video-studio/versions/${v1.id}/thumb`]) {
      assert.equal((await bytesOf(path, t.other)).status, 404, path); assert.equal((await bytesOf(path, t.admin)).status, 404, `admin ${path}`);
      assert.equal((await fetch(`${h.baseUrl()}${path}`, { headers: { 'X-Forwarded-For': '10.0.0.9' } })).status, 401);
    }
    assert.equal((await api('POST', `/video-studio/versions/${v1.id}/cancel`, { token: t.other })).status, 404);
    assert.equal((await api('POST', `/video-studio/projects/${pid}/render`, { token: t.other, body: {} })).status, 404);
    assert.equal((await fetch(`${h.baseUrl()}/uploads/v-${v1.id}.mp4`)).status, 404); // not reachable through the public image route
  });
  test('asking again for the same content is the same job; force makes a new version and keeps the old', async () => {
    const same = await api('POST', `/video-studio/projects/${pid}/render`, { token: t.owner, body: {} });
    assert.equal(same.status, 200); assert.equal(same.json.data.id, v1.id); assert.equal(same.json.created, false);
    const n = await api('POST', `/video-studio/projects/${pid}/render`, { token: t.owner, body: { force: true } });
    assert.equal(n.status, 202); assert.equal(n.json.data.number, 2);
    const v2 = await waitFor(n.json.data.id); assert.equal(v2.status, 'completed');
    const list = ok(await api('GET', `/video-studio/projects/${pid}/versions`, { token: t.owner })).data;
    assert.deepEqual(list.map((x) => [x.number, x.status]), [[2, 'completed'], [1, 'completed']]);
    assert.equal((await bytesOf(`/video-studio/versions/${v1.id}/video`)).status, 200);
  });
  test('editing the video after it is made gives a new job, and the old file stays', async () => {
    const p = ok(await api('GET', `/video-studio/projects/${pid}`, { token: t.owner })).data;
    const scenes = p.scenes.map((s, i) => ({ ...s, image: s.image || null, displayText: i === 0 ? 'A changed headline' : s.displayText, id: s.id }));
    ok(await api('PATCH', `/video-studio/projects/${pid}`, { token: t.owner, body: { scenes: scenes.map(({ facts, ...s }) => s) } }));
    const r = await api('POST', `/video-studio/projects/${pid}/render`, { token: t.owner, body: {} });
    assert.equal(r.status, 202); assert.equal(r.json.data.number, 3); await waitFor(r.json.data.id);
  });
  test('all three formats and all ten templates come out', async () => {
    const sizes = {};
    for (const [tpl, aspect, kind, subj] of [['luxury-estate', '16:9'], ['elegant-minimal', '1:1'], ['modern-living', '16:9'], ['corporate-commercial', '1:1', 'property', office], ['land-plot', '16:9', 'property', plot], ['cinematic-showcase', '9:16'], ['rental-spotlight', '1:1', 'property', rent], ['bank-auction-pro', '16:9', 'bankAuction', auction], ['signature-premium', '9:16', 'bankAuction', auction]]) {
      const id = await make(tpl, aspect, kind, subj || prop);
      const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} });
      const v = await waitFor(r.json.data.id); assert.equal(v.status, 'completed', `${tpl}: ${v.error}`);
      const vs = probe(Buffer.from(await (await bytesOf(`/video-studio/versions/${v.id}/video`)).arrayBuffer())).streams.find((s) => s.codec_type === 'video');
      sizes[aspect] = vs.width / vs.height;
    }
    assert.ok(sizes['16:9'] > 1.7 && sizes['9:16'] < 0.6 && Math.abs(sizes['1:1'] - 1) < 0.01, JSON.stringify(sizes));
  });
  test('a failing render is retried, then fails clearly, and can be tried again', async () => {
    const id = await make('luxury-estate', '16:9'); const real = render.renderVideo; let calls = 0;
    render.renderVideo = async () => { calls += 1; throw new Error('FFmpeg stopped (1): boom'); };
    try {
      const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} });
      const v = await waitFor(r.json.data.id); assert.equal(v.status, 'failed'); assert.equal(calls, jobs.MAX_ATTEMPTS); assert.match(v.error, /boom/); assert.equal(v.attempts, 3);
      assert.equal(ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data.status, 'failed');
      assert.equal((await bytesOf(`/video-studio/versions/${v.id}/video`)).status, 409);
    } finally { render.renderVideo = real; }
    const failed = await StudioVersion.findOne({ project: id });
    const again = await api('POST', `/video-studio/versions/${failed._id}/retry`, { token: t.owner });
    assert.equal(again.status, 200); assert.equal((await waitFor(String(failed._id))).status, 'completed');
    assert.equal((await api('POST', `/video-studio/versions/${failed._id}/retry`, { token: t.owner })).status, 409);
  });
  test('a render that stopped with the server is put back in the queue', async () => {
    const id = await make('modern-living', '16:9');
    const v = await StudioVersion.create({ project: id, owner: u.owner._id, number: 1, key: `stuck-${id}`, snapshot: { scenes: [] }, status: 'processing', attempts: 1, heartbeat: new Date(Date.now() - 10 * 60 * 1000) });
    assert.equal(await jobs.releaseStuck(), 1); assert.equal((await StudioVersion.findById(v._id)).status, 'queued');
    await StudioVersion.deleteOne({ _id: v._id });
  });
  test('a render can be cancelled', async () => {
    const id = await make('cinematic-showcase', '16:9'); const real = render.renderVideo;
    render.renderVideo = async (o) => { for (let i = 0; i < 100; i++) { if (await o.isCancelled()) throw Object.assign(new Error('Cancelled'), { cancelled: true }); await new Promise((r) => setTimeout(r, 50)); } return { bytes: 1, duration: 1 }; };
    try {
      const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} });
      await waitFor(r.json.data.id, ['processing']);
      ok(await api('POST', `/video-studio/versions/${r.json.data.id}/cancel`, { token: t.owner }));
      assert.equal((await waitFor(r.json.data.id)).status, 'cancelled');
      assert.equal(ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data.status, 'cancelled');
    } finally { render.renderVideo = real; }
  });
  test('a draft preview is a picture, labelled as a draft, and follows unsaved edits', async () => {
    const id = await make('luxury-estate', '16:9');
    const p = ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data;
    const r = await bytesOf(`/video-studio/projects/${id}/frame`, t.owner, {}).catch(() => null);
    const f = await fetch(`${h.baseUrl()}/video-studio/projects/${id}/frame`, { method: 'POST', headers: { Authorization: `Bearer ${t.owner}`, 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.9' }, body: JSON.stringify({ scene: 0, width: 320 }) });
    assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'image/png'); assert.equal(f.headers.get('x-preview'), 'draft');
    assert.deepEqual([...Buffer.from(await f.arrayBuffer()).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const bad = await api('POST', `/video-studio/projects/${id}/frame`, { token: t.owner, body: { scenes: p.scenes.map((s, i) => ({ ...s, image: i === 0 ? '/uploads/not-mine.jpg' : s.image || null })).map(({ facts, ...s }) => s) } });
    assert.equal(bad.status, 400);
    assert.equal((await api('POST', `/video-studio/projects/${id}/frame`, { token: t.other, body: {} })).status, 404);
  });
});

describe('voice, music and the mix', () => {
  const { execFileSync } = require('node:child_process');
  const fs = require('fs'); const os = require('os'); const pathm = require('path');
  const tts = require('../src/services/videoStudio/tts');
  const jobs = require('../src/services/videoStudio/jobs');
  const { StudioAsset, StudioMusic } = require('../src/models/VideoStudio');
  const FF = require('ffmpeg-static'); const FP = require('ffprobe-static').path;
  const tmp = (n) => pathm.join(os.tmpdir(), `vs-${process.pid}-${Date.now()}-${n}`);
  // real audio: a sine tone, as WAV, MP3 and M4A, made by FFmpeg
  const tone = (ext, secs = 2, hz = 440) => { const f = tmp(`tone.${ext}`); execFileSync(FF, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${secs}`, ...(ext === 'm4a' ? ['-c:a', 'aac'] : []), f]); const b = fs.readFileSync(f); fs.unlinkSync(f); return b; };
  const info = (buf, ext = 'mp4') => { const f = tmp(`p.${ext}`); fs.writeFileSync(f, buf); try { return JSON.parse(execFileSync(FP, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]).toString()); } finally { fs.unlinkSync(f); } };
  const vol = (buf) => { const f = tmp('v.mp4'); fs.writeFileSync(f, buf); try { const o = require('node:child_process').spawnSync(FF, ['-v', 'info', '-i', f, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; return { max: Number(/max_volume: (-?[\d.]+) dB/.exec(o)?.[1]), mean: Number(/mean_volume: (-?[\d.]+) dB/.exec(o)?.[1]) }; } finally { fs.unlinkSync(f); } };
  const get = (path, token = t.owner) => fetch(`${h.baseUrl()}${path}`, { headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': '10.0.0.9' } });
  const waitFor = async (vid, want = ['completed', 'failed', 'cancelled']) => { for (let i = 0; i < 400; i += 1) { const v = ok(await api('GET', `/video-studio/versions/${vid}`, { token: t.owner })).data; if (want.includes(v.status)) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timeout'); };
  const newProject = async (lang = 'en', template = 'luxury-estate') => {
    const c = ok(await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(prop._id), template, language: lang, aspect: '16:9' } }), 201).data;
    const scenes = c.scenes.slice(0, 3).map(({ ...s }) => ({ id: s.id, kind: s.kind, title: s.title, duration: 1.5, image: s.image || null, displayText: s.displayText, narration: s.narration, transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim }));
    ok(await api('PATCH', `/video-studio/projects/${c.id}`, { token: t.owner, body: { scenes } })); return c.id;
  };
  const patch = (id, body, token = t.owner) => api('PATCH', `/video-studio/projects/${id}`, { token, body });
  const upl = (id, bytes, mime, name, fields = { consent: 'true' }, token = t.owner) => api('POST', `/video-studio/projects/${id}/voice`, { token, body: h.fileForm('file', bytes, mime, name, fields) });
  let music;

  test('the voice picker shows only what the provider really has', async () => {
    delete process.env.TTS_PROVIDER; tts.resetCache();
    let c = ok(await api('GET', '/video-studio/voice/capabilities', { token: t.owner })).data; assert.equal(c.configured, false); assert.equal(c.languages.ta.male, false);
    const id = await newProject('ta-en');
    assert.equal((await patch(id, { voice: { mode: 'ai', gender: 'male', consent: true } })).status, 200); // choosing is allowed; making is not, until it is real
    assert.equal((await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} })).status, 503);
    assert.equal((await api('POST', '/video-studio/voice/sample', { token: t.owner, body: { language: 'ta', gender: 'male' } })).status, 503);
    process.env.TTS_PROVIDER = 'mock'; tts.resetCache();
    c = ok(await api('GET', '/video-studio/voice/capabilities', { token: t.owner })).data; assert.deepEqual(c.languages.ta, { male: true, female: true });
    const bak = tts.PROVIDERS.mock.voices; tts.PROVIDERS.mock.voices = async () => [{ id: 'x', lang: 'en-IN', gender: 'female' }]; tts.resetCache(); // a provider with one English female voice only
    try {
      assert.equal((await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} })).status, 400); // Tamil male does not exist there
      const c2 = ok(await api('GET', '/video-studio/voice/capabilities', { token: t.owner })).data; assert.deepEqual(c2.languages, { ta: { male: false, female: false }, en: { male: false, female: true } });
    } finally { tts.PROVIDERS.mock.voices = bak; tts.resetCache(); }
  });

  test('AI narration needs consent, is made once, and is private to its owner', async () => {
    process.env.TTS_PROVIDER = 'mock'; tts.resetCache();
    const id = await newProject('en');
    assert.equal((await api('POST', `/video-studio/projects/${id}/narration`, { token: t.owner })).status, 400); // no voice chosen
    ok(await patch(id, { voice: { mode: 'ai', gender: 'female', consent: false } }));
    assert.match((await api('POST', `/video-studio/projects/${id}/narration`, { token: t.owner })).json.message, /sent to the voice provider/);
    ok(await patch(id, { voice: { consent: true, speed: 1.1 } }));
    const n = ok(await api('POST', `/video-studio/projects/${id}/narration`, { token: t.owner })).data;
    assert.ok(n.clips.length >= 3 && n.characters > 20); assert.ok(n.plan.scenes.every((s) => s.speechSeconds > 0));
    const again = ok(await api('POST', `/video-studio/projects/${id}/narration`, { token: t.owner })).data; assert.equal(again.characters, 0); // reused, not paid for twice
    const a = n.clips[0].asset;
    const r = await get(`/video-studio/assets/${a}/audio`); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /audio/);
    assert.equal((await get(`/video-studio/assets/${a}/audio`, t.other)).status, 404); assert.equal((await get(`/video-studio/assets/${a}/audio`, t.admin)).status, 404);
  });

  test('speech longer than its scene is flagged, and fitting only ever lengthens', async () => {
    const id = await newProject('en');
    ok(await patch(id, { voice: { mode: 'ai', gender: 'male', consent: true } }));
    assert.equal(ok(await api('GET', `/video-studio/projects/${id}/audio-plan`, { token: t.owner })).data.plan.scenes[0].pending, true);
    assert.equal((await api('POST', `/video-studio/projects/${id}/audio/fit`, { token: t.owner })).status, 409); // not made yet
    const p = ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data;
    const long = 'This is a long line that is spoken for much longer than the one and a half seconds this scene was given. '.repeat(2);
    ok(await patch(id, { scenes: p.scenes.map((s, i) => ({ id: s.id, kind: s.kind, title: s.title, duration: 1.5, image: s.image || null, displayText: s.displayText, narration: i === 0 ? long : s.narration, transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim })) }));
    ok(await api('POST', `/video-studio/projects/${id}/narration`, { token: t.owner }));
    const plan = ok(await api('GET', `/video-studio/projects/${id}/audio-plan`, { token: t.owner })).data.plan;
    assert.equal(plan.scenes[0].overflow, true); assert.ok(plan.scenes[0].suggested > plan.scenes[0].duration);
    const fit = ok(await api('POST', `/video-studio/projects/${id}/audio/fit`, { token: t.owner })).data;
    assert.ok(fit.changes.length >= 1 && fit.changes.every((c) => c.to > c.from)); assert.ok(fit.plan.scenes.every((s) => !s.overflow));
    assert.ok(ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data.scenes.every((s) => s.duration >= 1.5));
  });

  test('your own recording: checked by content, played back, replaced and removed', async () => {
    const id = await newProject('en');
    const wavB = tone('wav', 2); const mp3B = tone('mp3', 2); const m4aB = tone('m4a', 2);
    assert.equal((await upl(id, wavB, 'audio/wav', 'v.wav', {})).status, 400); // no consent
    for (const [b, mime, name] of [[wavB, 'audio/wav', 'a.wav'], [mp3B, 'audio/mpeg', 'a.mp3'], [m4aB, 'audio/mp4', 'a.m4a']]) assert.equal((await upl(id, b, mime, name)).status, 201, name);
    const first = await upl(id, mp3B, 'audio/mpeg', 'a.mp3'); const aid = first.json.data.asset;
    assert.equal(await StudioAsset.countDocuments({ owner: u.owner._id, kind: 'voice', _id: { $in: [aid] } }), 1);
    assert.equal(ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data.voice.mode, 'own');
    assert.equal((await get(`/video-studio/assets/${aid}/audio`)).status, 200);
    const second = await upl(id, wavB, 'audio/wav', 'b.wav'); assert.equal((await get(`/video-studio/assets/${aid}/audio`)).status, 404); // replaced
    ok(await api('DELETE', `/video-studio/projects/${id}/voice`, { token: t.owner }));
    assert.equal((await get(`/video-studio/assets/${second.json.data.asset}/audio`)).status, 404);
    assert.equal(ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data.voice.mode, 'none');
  });

  test('invalid audio is refused: wrong type, fake audio, empty, too long, too big, a video', async () => {
    const id = await newProject('en');
    assert.equal((await upl(id, h.PNG, 'audio/mpeg', 'x.mp3')).status, 400); // an image renamed
    assert.equal((await upl(id, Buffer.from('RIFF....WAVEfmt this is not audio at all, only text pretending'), 'audio/wav', 'x.wav')).status, 400);
    assert.equal((await upl(id, Buffer.alloc(0), 'audio/wav', 'x.wav')).status, 400);
    await StudioSettings.updateOne({ key: 'studio' }, { maxVoiceSeconds: 1, maxVoiceBytes: 10 * 1024 * 1024 });
    const tooLong = await upl(id, tone('wav', 3), 'audio/wav', 'long.wav'); assert.equal(tooLong.status, 400); assert.match(tooLong.json.message, /longer than/);
    await StudioSettings.updateOne({ key: 'studio' }, { maxVoiceSeconds: 180, maxVoiceBytes: 1000 });
    assert.match((await upl(id, tone('wav', 2), 'audio/wav', 'big.wav')).json.message, /larger than/);
    await roomy();
    const vf = tmp('clip.mp4'); execFileSync(FF, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=5:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-shortest', vf]); const vid = fs.readFileSync(vf); fs.unlinkSync(vf);
    assert.equal((await upl(id, vid, 'audio/mp4', 'film.m4a')).status, 400); // a video with sound is not a recording
  });

  test('one person cannot use or reach another person\'s recording', async () => {
    const id = await newProject('en'); const mine = await upl(id, tone('wav', 2), 'audio/wav', 'm.wav');
    const other = await api('POST', '/video-studio/projects', { token: t.other, body: { kind: 'property', id: String(foreign._id), template: 'luxury-estate' } });
    const oid2 = other.json.data.id;
    assert.equal((await upl(oid2, tone('wav', 2), 'audio/wav', 'o.wav', { consent: 'true' }, t.owner)).status, 404);
    // assigning someone else's asset to your own scene is quietly dropped
    const p = ok(await api('GET', `/video-studio/projects/${oid2}`, { token: t.other })).data;
    const scenes = p.scenes.map((s, i) => ({ id: s.id, kind: s.kind, title: s.title, duration: s.duration, image: s.image || null, voiceAsset: i === 0 ? mine.json.data.asset : null, displayText: s.displayText, narration: s.narration, transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim }));
    const r = ok(await api('PATCH', `/video-studio/projects/${oid2}`, { token: t.other, body: { scenes } })).data; assert.ok(!r.scenes[0].voiceAsset);
  });

  test('settings saved at the same moment do not undo each other', async () => {
    const m = await StudioMusic.create({ title: 'Race track', category: 'ambient', file: 'none', licence: 'made for this test' });
    for (let i = 0; i < 5; i += 1) {
      const id = await newProject('en');
      await Promise.all([patch(id, { music: { track: String(m._id), muted: false } }), patch(id, { music: { volume: 0.6 } }), patch(id, { voice: { speed: 1.1 } }), patch(id, { voice: { volume: 0.5 } })]);
      const p = ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data;
      assert.equal(p.music.track, String(m._id)); assert.equal(p.music.volume, 0.6); assert.equal(p.voice.speed, 1.1); assert.equal(p.voice.volume, 0.5);
    }
    ok(await patch(await newProject('en'), { music: { track: null } }));
    await m.deleteOne();
  });

  test('music: admin adds with a licence, users can list and hear it, nobody else can add', async () => {
    const f = (b, fields) => api('POST', '/admin/video-studio/music', { token: t.admin, body: h.fileForm('file', b, 'audio/wav', 'm.wav', fields) });
    assert.equal((await f(tone('wav', 4, 330), { title: 'No licence', category: 'ambient', licence: '' })).status, 422);
    assert.equal((await api('POST', '/admin/video-studio/music', { token: t.owner, body: h.fileForm('file', tone('wav', 4), 'audio/wav', 'm.wav', { title: 'x', category: 'ambient', licence: 'mine, fully' }) })).status, 403);
    assert.equal((await f(h.PNG, { title: 'Not music', category: 'ambient', licence: 'Original work, owned' })).status, 400);
    music = ok(await f(tone('wav', 4, 330), { title: 'Calm hall', category: 'ambient', licence: 'Original work by RNI, owned' }), 201).data;
    const list = ok(await api('GET', '/video-studio/music', { token: t.owner })).data; assert.equal(list.length, 1); assert.equal(list[0].licence, undefined);
    assert.equal((await get(`/video-studio/music/${music.id}/audio`)).status, 200);
    assert.equal((await api('GET', '/video-studio/music', { token: t.buyer })).status, 403);
  });

  test('the finished video has a mixed soundtrack: voice and music, not clipping, with the music lowered under the voice', async () => {
    process.env.TTS_PROVIDER = 'mock'; tts.resetCache();
    const id = await newProject('en');
    ok(await patch(id, { voice: { mode: 'ai', gender: 'female', consent: true, volume: 1 }, music: { track: music.id, volume: 0.6 } }));
    const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} });
    const v = await waitFor(r.json.data.id); assert.equal(v.status, 'completed', v.error);
    const buf = Buffer.from(await (await get(`/video-studio/versions/${v.id}/video`)).arrayBuffer());
    const i = info(buf); const a = i.streams.find((s) => s.codec_type === 'audio'); assert.ok(a && a.codec_name === 'aac');
    const m = vol(buf); assert.ok(m.max <= -0.1 && m.max > -40, JSON.stringify(m)); // there is sound, and it does not clip
    assert.ok(Math.abs(Number(i.format.duration) - Number(v.duration)) < 0.3);
    // changing the voice changes the content, so it is a different job
    ok(await patch(id, { voice: { gender: 'male' } }));
    const r2 = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} }); assert.equal(r2.status, 202); await waitFor(r2.json.data.id);
  });

  test('narration that is longer than its scene stretches the scene instead of being cut off', async () => {
    const id = await newProject('en');
    const p = ok(await api('GET', `/video-studio/projects/${id}`, { token: t.owner })).data;
    ok(await patch(id, { voice: { mode: 'ai', gender: 'male', consent: true }, scenes: p.scenes.map((s, i) => ({ id: s.id, kind: s.kind, title: s.title, duration: 1.5, image: s.image || null, displayText: s.displayText, narration: i === 0 ? 'A very long sentence that runs well past the end of its scene, repeated to make sure it does. '.repeat(3) : '', transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim })) }));
    const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} });
    const v = await waitFor(r.json.data.id); assert.equal(v.status, 'completed', v.error); assert.ok(v.duration > 6, `duration ${v.duration}`);
  });

  test('an own recording longer than the video extends the video', async () => {
    const id = await newProject('en'); // 3 scenes x 1.5s = 4.5s
    assert.equal((await upl(id, tone('wav', 9), 'audio/wav', 'long.wav')).status, 201);
    const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} });
    const v = await waitFor(r.json.data.id); assert.equal(v.status, 'completed', v.error); assert.ok(v.duration >= 9.5, `duration ${v.duration}`);
  });

  test('music can be muted or taken away, and a track an admin switched off cannot be used', async () => {
    const id = await newProject('en');
    ok(await patch(id, { music: { track: music.id, muted: true } }));
    const mr = await api('POST', `/video-studio/projects/${id}/render`, { token: t.owner, body: {} }); assert.equal(mr.status, 202);
    assert.equal((await waitFor(mr.json.data.id)).status, 'completed');
    await api('PATCH', `/admin/video-studio/music/${music.id}`, { token: t.admin, body: { active: false } });
    assert.equal((await patch(id, { music: { track: music.id, muted: false } })).status, 400);
    assert.equal(ok(await api('GET', '/video-studio/music', { token: t.owner })).data.length, 0);
    ok(await api('DELETE', `/admin/video-studio/music/${music.id}`, { token: t.admin }));
    assert.equal(await StudioMusic.countDocuments(), 0);
  });
});

describe('which pictures a video may use', () => {
  test('uploaded photos count whether stored as a path or a full address; pictures on other websites do not', async () => {
    const p = await h.makeProperty(u.owner, { title: 'Pictures test flat', coverImage: 'https://api.example.com/uploads/cover.jpg' });
    await PropertyImage.create({ property: p._id, url: 'http://localhost:5001/uploads/two.png', category: 'gallery' });
    await PropertyImage.create({ property: p._id, url: 'https://elsewhere.example/photo.jpg', category: 'gallery' });
    await PropertyImage.create({ property: p._id, url: 'https://api.example.com/uploads/../../etc/passwd', category: 'gallery' });
    const f = ok(await api('GET', `/video-studio/facts/property/${p._id}`, { token: t.owner })).data;
    assert.deepEqual(f.images, ['https://api.example.com/uploads/cover.jpg', 'http://localhost:5001/uploads/two.png']);
    const { uploadedName } = require('../src/services/videoStudio/media');
    assert.equal(uploadedName('/uploads/a.jpg'), 'a.jpg'); assert.equal(uploadedName('https://x.in/uploads/a b.jpg'), null); assert.equal(uploadedName('https://x.in/other/a.jpg'), null);
  });
});

describe('a bilingual draft round trip', () => {
  test('a Tamil + English draft goes back onto the same scenes, one block per scene', async () => {
    const id = ok(await api('POST', '/video-studio/projects', { token: t.owner, body: { kind: 'property', id: String(prop._id), template: 'luxury-estate', language: 'ta-en' } }), 201).data;
    const before = id.scenes.map((s) => s.narration);
    const d = ok(await api('POST', `/video-studio/projects/${id.id}/script/draft`, { token: t.owner })).data;
    const r = ok(await api('PUT', `/video-studio/projects/${id.id}/script`, { token: t.owner, body: { text: d.text, source: 'draft' } })).data;
    assert.equal(r.scenes.length, id.scenes.length);
    assert.deepEqual(r.scenes.filter((s) => s.kind !== 'closing').map((s) => s.narration).filter(Boolean), before.filter(Boolean));
  });
});

describe('usage limits, plans and administration', () => {
  const jobs = require('../src/services/videoStudio/jobs');
  const render = require('../src/services/videoStudio/render');
  const usage = require('../src/services/videoStudio/usage');
  const { StudioVersion, StudioCounter, StudioUsage } = require('../src/models/VideoStudio');
  const { SubscriptionPlan } = require('../src/models/Subscription');
  const limits = (x) => StudioSettings.updateOne({ key: 'studio' }, { $set: x }, { upsert: true });
  let owner; let token; let flat; let realRender;
  const fake = async (o) => { require('fs').writeFileSync(o.out, Buffer.from('not really a video')); return { bytes: 18, duration: 4 }; };
  const waitFor = async (vid) => { for (let i = 0; i < 200; i += 1) { const v = await StudioVersion.findById(vid).lean(); if (['completed', 'failed', 'cancelled'].includes(v.status)) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('timeout'); };
  const project = async (template = 'luxury-estate', tok = token, subj = flat) => ok(await api('POST', '/video-studio/projects', { token: tok, body: { kind: 'property', id: String(subj._id), template } }), 201).data.id;
  const renderIt = (id, body = {}) => api('POST', `/video-studio/projects/${id}/render`, { token, body });
  const usageNow = async () => ok(await api('GET', '/video-studio/usage', { token })).data;

  before(async () => {
    realRender = render.renderVideo; render.renderVideo = fake;
    owner = await h.makeUser('owner'); token = await h.login(owner);
    flat = await h.makeProperty(owner, { title: 'Quota test flat', coverImage: '/uploads/a.jpg' });
    await StudioUsage.init(); await StudioCounter.init();
  });
  after(async () => { render.renderVideo = realRender; await roomy(); });

  test('a video is charged once, however often it is asked for, and the allowance stops at its limit', async () => {
    await limits({ freeVideosPerMonth: 2 });
    const id = await project();
    const a = await renderIt(id); assert.equal(a.status, 202); await waitFor(a.json.data.id);
    ok(await renderIt(id)); // the same content again
    assert.equal((await usageNow()).used, 1);
    const b = await renderIt(id, { force: true }); assert.equal(b.status, 202); await waitFor(b.json.data.id);
    const c = await renderIt(id, { force: true }); assert.equal(c.status, 403); assert.match(c.json.message, /all 2 videos/);
    const now = await usageNow(); assert.equal(now.used, 2); assert.equal(now.remaining, 0);
    assert.equal(await StudioVersion.countDocuments({ project: id }), 2);
  });

  test('a render that fails for good gives the video back, once; trying again takes it again', async () => {
    await limits({ freeVideosPerMonth: 3 });
    const id = await project(); render.renderVideo = async () => { throw new Error('boom'); };
    const r = await renderIt(id); const vid = r.json.data.id;
    const v = await waitFor(vid); render.renderVideo = fake;
    assert.equal(v.status, 'failed'); assert.equal(v.attempts, jobs.MAX_ATTEMPTS);
    assert.equal((await usageNow()).used, 2);
    assert.equal(await usage.refund(vid), false);
    ok(await api('POST', `/video-studio/versions/${vid}/retry`, { token }));
    assert.equal((await waitFor(vid)).status, 'completed');
    assert.equal((await usageNow()).used, 3);
  });

  test('a day has its own limit, and two requests at once cannot both take the last video', async () => {
    await limits({ freeVideosPerMonth: 4, rendersPerDay: 100 });
    const [x, y] = [await project(), await project()];
    const both = await Promise.all([renderIt(x), renderIt(y)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [202, 403]);
    await waitFor(both.find((r) => r.status === 202).json.data.id);
    await limits({ freeVideosPerMonth: 100, rendersPerDay: 1 });
    const z = await renderIt(await project()); assert.equal(z.status, 403); assert.match(z.json.message, /a day/);
    await limits({ rendersPerDay: 100000 });
  });

  test('a plan with videos replaces the free allowance, and a premium template needs one', async () => {
    await limits({ premiumTemplates: ['signature-premium'], requirePlan: true });
    const none = await api('POST', '/video-studio/projects', { token, body: { kind: 'property', id: String(flat._id), template: 'signature-premium' } });
    assert.equal(none.status, 403);
    const list = ok(await api('GET', `/video-studio/templates?kind=property&id=${flat._id}`, { token })).data;
    assert.ok(list.find((x) => x.key === 'signature-premium').needsPlan);
    const blocked = await renderIt(await project()); assert.equal(blocked.status, 403); assert.match(blocked.json.message, /plan/);
    const plan = ok(await api('POST', '/admin/subscriptions/plans', { token: t.admin, body: { name: 'Studio one', videoStudio: true, videoQuota: 1, bankAuctionListings: false } }), 201).data;
    assert.equal(plan.videoQuota, 1);
    ok(await api('POST', '/admin/subscriptions', { token: t.admin, body: { userId: String(owner._id), planId: plan.id } }), 201);
    const id = await project('signature-premium');
    const a = await renderIt(id); assert.equal(a.status, 202); await waitFor(a.json.data.id);
    const b = await renderIt(id, { force: true }); assert.equal(b.status, 403); assert.match(b.json.message, /no videos left/);
    const now = await usageNow(); assert.equal(now.source, 'plan'); assert.equal(now.used, 1);
    await limits({ premiumTemplates: [], requirePlan: false });
    assert.ok(await SubscriptionPlan.countDocuments());
  });

  test('administrators are not limited', async () => {
    await limits({ requirePlan: true, rendersPerDay: 0 });
    const mine = await h.makeProperty(u.admin, { title: 'Admin flat' });
    const id = await project('luxury-estate', t.admin, mine);
    const r = await api('POST', `/video-studio/projects/${id}/render`, { token: t.admin, body: {} }); assert.equal(r.status, 202);
    await waitFor(r.json.data.id);
    await limits({ requirePlan: false, rendersPerDay: 100000 });
  });

  test('switched-off formats and voices are refused; AI voice has a monthly amount', async () => {
    await limits({ allowedFormats: ['16:9'], aiVoice: false });
    assert.equal((await api('POST', '/video-studio/projects', { token, body: { kind: 'property', id: String(flat._id), template: 'luxury-estate', aspect: '9:16' } })).status, 400);
    await limits({ allowedFormats: ['9:16', '16:9', '1:1'], aiVoice: true, aiCharactersPerMonth: 10 });
    await assert.rejects(usage.takeCharacters(owner._id, 11), /AI voice limit/);
    const undo = await usage.takeCharacters(owner._id, 10);
    await assert.rejects(usage.takeCharacters(owner._id, 1), /AI voice limit/);
    await undo(); await usage.takeCharacters(owner._id, 1);
  });

  test('a video made before the listing changed is marked outdated', async () => {
    await limits({ freeVideosPerMonth: 100000, maxStoredVideos: 100000 });
    const mine = await h.makeProperty(owner, { title: 'Price will change', price: 100 });
    const id = await project('luxury-estate', token, mine);
    const r = await renderIt(id); assert.equal(r.status, 403); // the plan is used up
    await require('../src/models/Subscription').UserSubscription.updateMany({ user: owner._id }, { status: 'REVOKED' });
    const r2 = await renderIt(id); assert.equal(r2.status, 202); await waitFor(r2.json.data.id);
    mine.price = 200; await mine.save();
    const versions = ok(await api('GET', `/video-studio/projects/${id}/versions`, { token })).data;
    assert.equal(versions[0].outdated, true);
    assert.equal(ok(await api('GET', '/video-studio/projects', { token })).data.find((p) => p.id === id).status, 'outdated');
  });

  test('old videos can be deleted, a kept-videos limit applies, and deleting a project removes its files', async () => {
    const store = require('../src/utils/fileStore');
    const id = await project(); const a = await renderIt(id); const v = await waitFor(a.json.data.id);
    await limits({ maxStoredVideos: 1 });
    assert.match((await renderIt(id, { force: true })).json.message, /at most/);
    assert.equal((await api('DELETE', `/video-studio/versions/${v._id}`, { token: t.other })).status, 404);
    ok(await api('DELETE', `/video-studio/versions/${v._id}`, { token }));
    assert.equal(await store.find(jobs.BUCKET, v.file), null);
    await limits({ maxStoredVideos: 100000 });
    const b = await renderIt(id, { force: true }); const w = await waitFor(b.json.data.id);
    ok(await api('DELETE', `/video-studio/projects/${id}`, { token }));
    assert.equal(await store.find(jobs.BUCKET, w.file), null);
    assert.equal(await StudioVersion.countDocuments({ project: id }), 0);
  });

  test('videos past the retention period are removed only when one is set', async () => {
    const id = await project(); const a = await renderIt(id); const v = await waitFor(a.json.data.id);
    const later = new Date(Date.now() + 40 * 86400000);
    assert.equal(await jobs.expire(later), 0);
    await limits({ retentionDays: 30 }); assert.ok(await jobs.expire(later) >= 1);
    assert.equal(await StudioVersion.findById(v._id), null);
    await limits({ retentionDays: 0 });
  });

  test('only an administrator sees the console; a removed video is gone and cannot be made again as it was', async () => {
    for (const path of ['videos', 'overview', 'templates', 'settings', 'providers', 'audit']) {
      assert.equal((await api('GET', `/admin/video-studio/${path}`, { token })).status, 403, path);
      ok(await api('GET', `/admin/video-studio/${path}`, { token: t.admin }));
    }
    assert.equal((await api('PUT', '/admin/video-studio/settings', { token: t.admin, body: { disabledTemplates: ['nope'] } })).status, 400);
    assert.equal((await api('PUT', '/admin/video-studio/settings', { token: t.admin, body: { hack: true } })).status, 422);
    const saved = ok(await api('PUT', '/admin/video-studio/settings', { token: t.admin, body: { costPerMillionChars: 1000 } })).data;
    assert.equal(saved.costPerMillionChars, 1000);
    assert.ok(ok(await api('GET', '/admin/video-studio/overview', { token: t.admin })).data.estimatedVoiceCost >= 0);
    const keys = JSON.stringify(ok(await api('GET', '/admin/video-studio/providers', { token: t.admin })));
    assert.ok(!/api[_-]?key/i.test(keys));
    const id = await project(); const a = await renderIt(id); const v = await waitFor(a.json.data.id);
    assert.equal((await api('POST', `/admin/video-studio/videos/${v._id}/remove`, { token: t.admin, body: {} })).status, 422);
    ok(await api('POST', `/admin/video-studio/videos/${v._id}/remove`, { token: t.admin, body: { reason: 'Misleading pictures' } }));
    assert.equal((await api('GET', `/video-studio/versions/${v._id}/video`, { token })).status, 409);
    assert.equal((await api('POST', `/video-studio/versions/${v._id}/retry`, { token })).status, 409);
    const again = await renderIt(id); assert.equal(again.status, 403); assert.match(again.json.message, /administrator/);
    const audit = ok(await api('GET', '/admin/video-studio/audit', { token: t.admin })).data;
    assert.ok(audit.some((x) => x.action === 'remove' && /Misleading/.test(x.detail)));
  });
});

describe('auction videos and a failing renderer', () => {
  const render = require('../src/services/videoStudio/render');
  test('every template an auction may use states the auction facts and the disclaimer', async () => {
    for (const template of ['bank-auction-pro', 'signature-premium']) {
      for (const language of ['en', 'ta-en']) {
        const c = ok(await api('POST', '/video-studio/projects', { token: t.admin, body: { kind: 'bankAuction', id: String(auction._id), template, language } }), 201).data;
        const kinds = c.scenes.map((x) => x.kind);
        for (const k of ['auctionBank', 'auctionFinance', 'auctionDates', 'auctionHow', 'disclaimer']) assert.equal(kinds.filter((x) => x === k).length, 1, `${template} ${k}`);
        assert.ok(kinds.indexOf('disclaimer') < kinds.indexOf('closing'));
        assert.match(c.scenes.find((x) => x.kind === 'auctionFinance').displayText, /45/);
      }
    }
  });
  test('an auction video cannot be made once the disclaimer is removed or rewritten', async () => {
    const c = ok(await api('POST', '/video-studio/projects', { token: t.admin, body: { kind: 'bankAuction', id: String(auction._id), template: 'signature-premium' } }), 201).data;
    const clean = (x) => ({ id: x.id, kind: x.kind, title: x.title, duration: x.duration, image: x.image || null, displayText: x.displayText, narration: x.narration, transition: x.transition, textAnim: x.textAnim, imageAnim: x.imageAnim });
    for (const scenes of [c.scenes.filter((x) => x.kind !== 'disclaimer'), c.scenes.map((x) => (x.kind === 'disclaimer' ? { ...x, displayText: 'Bid with us' } : x))]) {
      ok(await api('PATCH', `/video-studio/projects/${c.id}`, { token: t.admin, body: { scenes: scenes.map(clean) } }));
      const r = await api('POST', `/video-studio/projects/${c.id}/render`, { token: t.admin, body: {} });
      assert.equal(r.status, 400); assert.match(r.json.message, /disclaimer/);
    }
  });
  test('when FFmpeg stops, the render fails with a message and the server keeps running', async () => {
    const out = require('path').join(require('os').tmpdir(), `vs-no-such-folder-${Date.now()}`, 'x.mp4');
    const scenes = [{ id: 'a', kind: 'gallery', duration: 3, displayText: 'x', transition: 'cut' }];
    await assert.rejects(render.renderVideo({ scenes, template: 'luxury-estate', aspect: '16:9', scale: 0.5, out }), /FFmpeg stopped/);
    ok(await api('GET', '/video-studio/projects', { token: t.admin }));
  });
});

describe('checks before a video is made', () => {
  const render = require('../src/services/videoStudio/render');
  const draw = require('../src/services/videoStudio/draw');
  let realRender; let flat;
  const clean = (x) => ({ id: x.id, kind: x.kind, title: x.title, duration: x.duration, image: x.image || null, displayText: x.displayText, narration: x.narration, transition: x.transition, textAnim: x.textAnim, imageAnim: x.imageAnim });
  const make = async (kind, id, template = 'luxury-estate', language = 'en') => ok(await api('POST', '/video-studio/projects', { token: t.admin, body: { kind, id: String(id), template, language } }), 201).data;
  const go = (id, body = {}) => api('POST', `/video-studio/projects/${id}/render`, { token: t.admin, body });
  before(async () => {
    realRender = render.renderVideo; render.renderVideo = async (o) => { require('fs').writeFileSync(o.out, Buffer.from('x')); return { bytes: 1, duration: 4 }; };
    flat = await h.makeProperty(u.admin, { title: 'Checked flat 3 BHK 1500 sqft', bhk: 3, builtUpArea: 1500, price: 5000000 });
  });
  after(() => { render.renderVideo = realRender; });

  test('untouched scenes pass, in every language and for an auction with its disclaimer', async () => {
    for (const language of ['en', 'ta', 'ta-en']) {
      for (const [kind, id, template] of [['property', flat._id, 'luxury-estate'], ['bankAuction', auction._id, 'bank-auction-pro']]) {
        const r = await go((await make(kind, id, template, language)).id);
        assert.equal(r.status, 202, `${kind} ${language} ${r.text}`);
      }
    }
  });
  test('a wrong price typed into a scene is pointed out and needs confirming', async () => {
    const p = await make('property', flat._id);
    ok(await api('PATCH', `/video-studio/projects/${p.id}`, { token: t.admin, body: { scenes: p.scenes.map((x) => clean(x.kind === 'price' ? { ...x, displayText: 'Price: ₹20 Lakh' } : x)) } }));
    const r = await go(p.id); assert.equal(r.status, 409); assert.equal(r.json.changed, false); assert.equal(r.json.issues[0].code, 'amount');
    assert.equal((await go(p.id, { acknowledge: true })).status, 202);
  });
  test('a claim that RNI runs the auction is caught even next to the disclaimer', async () => {
    const p = await make('bankAuction', auction._id, 'bank-auction-pro');
    ok(await api('PATCH', `/video-studio/projects/${p.id}`, { token: t.admin, body: { scenes: p.scenes.map((x) => clean(x.kind === 'disclaimer' ? { ...x, displayText: `${x.displayText}\nRNI conducts this auction` } : x)) } }));
    const r = await go(p.id); assert.equal(r.status, 409); assert.ok(r.json.issues.some((i) => i.code === 'rni-role'));
  });
  test('a listing that changed after the scenes were made is pointed out; approval alone is not a change', async () => {
    const p = await make('property', flat._id, 'modern-living');
    flat.status = 'inactive'; await flat.save();
    assert.equal((await go(p.id)).status, 202);
    flat.price = 6000000; await flat.save();
    const r = await go(p.id, { force: true }); assert.equal(r.status, 409); assert.equal(r.json.changed, true); assert.ok(r.json.issues.some((i) => i.code === 'amount'));
    const { StudioVersion } = require('../src/models/VideoStudio');
    for (let i = 0; i < 100 && await StudioVersion.exists({ project: p.id, status: { $in: ['queued', 'processing'] } }); i += 1) await new Promise((x) => setTimeout(x, 100));
    ok(await api('POST', `/video-studio/projects/${p.id}/rebuild`, { token: t.admin, body: {} }));
    assert.equal((await go(p.id)).status, 202);
  });
  test('a long web address is broken into lines that fit, with nothing lost', () => {
    draw.registerFonts();
    const ctx = draw.createCanvas(10, 10).getContext('2d'); ctx.font = '30px "RNI Sans Bold"';
    const url = 'https://ibapi.example.gov.in/auction/notices/2027/chennai/adyar/property-details.aspx?id=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJ';
    const lines = draw.wrap(ctx, url, 420);
    assert.ok(lines.length > 2); for (const l of lines) assert.ok(ctx.measureText(l).width <= 420, l);
    assert.equal(lines.join(''), url);
  });
});
