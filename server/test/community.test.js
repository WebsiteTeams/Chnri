// The Community: who gets in, moderation before publishing, interactions,
// connections, reports and suspension.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const C = require('../src/models/Community');
const User = require('../src/models/User');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const post = (name, content, extra = {}) => as(name, 'POST', '/community/posts', { category: 'discussion', content, ...extra });
const feed = async (name, query = '') => (await as(name, 'GET', `/community/posts${query}`)).json.data;
const notes = async (name) => (await as(name, 'GET', '/community/notifications')).json.data.map((n) => n.title);
const approve = (id) => as('admin', 'POST', `/admin/community/posts/${id}/approve`, {});

before(async () => {
  await h.start();
  await Promise.all(Object.values(C).filter((m) => m.init).map((m) => m.init()));
  const people = {
    admin: ['admin'],
    asha: ['buyer', { city: 'Chennai', companyName: 'Asha Homes' }],
    ravi: ['owner', { city: 'Chennai' }],
    meena: ['agent', { city: 'Madurai', fairaMembership: { status: 'verified', membershipId: 'F-1', showPublicly: true } }],
    kumar: ['builder', { fairaMembership: { status: 'pending', membershipId: 'F-2' } }],
    waiting: ['agent', { approvalStatus: 'pending' }],
    caller: ['telecaller'],
  };
  for (const [name, [role, extra]] of Object.entries(people)) {
    who[name] = await h.makeUser(role, { name: `Member ${name}`, ...extra });
    // one at a time: parallel logins hit the login throttle
    tokens[name] = await h.login(who[name]).catch(() => null);
  }
});
after(() => h.stop());

test('only verified RNI users get in, FAIRA or not', async () => {
  for (const name of ['asha', 'ravi', 'meena', 'kumar', 'admin']) assert.equal((await as(name, 'GET', '/community/me')).status, 200, name);
  assert.equal((await h.api('GET', '/community/posts')).status, 401);
  if (tokens.waiting) {
    const r = await as('waiting', 'GET', '/community/posts');
    assert.equal(r.status, 403);
    assert.equal(r.json.code, 'COMMUNITY_UNVERIFIED');
  }
  assert.equal((await as('caller', 'GET', '/community/posts')).status, 403);
  assert.equal((await as('asha', 'GET', '/admin/community/overview')).status, 403);
  assert.equal((await as('asha', 'POST', `/admin/community/posts/${who.asha._id}/approve`, {})).status, 403);
});

test('the FAIRA badge shows only for a verified membership, with no private details', async () => {
  const me = async (name) => (await as(name, 'GET', '/community/me')).json.data.profile;
  assert.ok((await me('meena')).faira);
  assert.equal((await me('kumar')).faira, null);
  assert.equal((await me('asha')).faira, null);
  const seen = (await as('asha', 'GET', `/community/members/${who.meena._id}`)).text;
  for (const secret of [who.meena.phone, who.meena.email, 'F-1', 'password']) assert.ok(!seen.includes(secret), secret);
});

let first;
test('a new post waits for approval and then appears', async () => {
  const r = await post('asha', 'Looking for advice on registration in Chennai', { tags: ['Registration'] });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.status, 'pending_approval');
  first = r.json.data.id;
  assert.equal((await feed('ravi')).length, 0);
  assert.equal((await as('ravi', 'GET', `/community/posts/${first}`)).status, 404);
  assert.equal((await as('ravi', 'PUT', `/community/posts/${first}/like`, { liked: true })).status, 404);
  assert.equal((await as('asha', 'GET', '/community/my-posts?status=pending_approval')).json.data.length, 1);
  assert.equal((await post('asha', 'Looking for advice on registration in Chennai')).status, 409);
  assert.ok((await h.api('GET', '/bots/notifications', { token: tokens.admin })).text.includes('awaiting approval'));
  assert.equal((await approve(first)).status, 200);
  assert.equal((await approve(first)).status, 409);
  const rows = await feed('ravi', '?category=discussion&tag=registration');
  assert.deepEqual(rows.map((p) => p.id), [first]);
  assert.equal((await feed('ravi', '?category=news')).length, 0);
  assert.ok((await notes('asha')).includes('Your post was approved'));
});

test('rejection needs a reason; requested changes can be edited and resubmitted', async () => {
  const a = (await post('ravi', 'First thing to be rejected')).json.data.id;
  assert.equal((await as('admin', 'POST', `/admin/community/posts/${a}/reject`, {})).status, 422);
  assert.equal((await as('admin', 'POST', `/admin/community/posts/${a}/reject`, { reason: 'Off topic' })).status, 200);
  const mine = (await as('ravi', 'GET', `/community/posts/${a}`)).json.data;
  assert.equal(mine.status, 'rejected');
  assert.equal(mine.review_note, 'Off topic');
  assert.equal((await as('ravi', 'PUT', `/community/posts/${a}`, { category: 'discussion', content: 'Again' })).status, 409);

  const b = (await post('ravi', 'Selling tips draft')).json.data.id;
  assert.equal((await as('admin', 'POST', `/admin/community/posts/${b}/changes`, { reason: 'Add detail' })).status, 200);
  assert.equal((await as('asha', 'PUT', `/community/posts/${b}`, { category: 'discussion', content: 'Hijack' })).status, 404);
  const again = await as('ravi', 'PUT', `/community/posts/${b}`, { category: 'knowledge', content: 'Selling tips with detail' });
  assert.equal(again.json.data.status, 'pending_approval');
  // the version the admin had open is out of date
  assert.equal((await as('admin', 'POST', `/admin/community/posts/${b}/approve`, { revision: 1 })).status, 409);
  assert.equal((await approve(b)).status, 200);
  const history = (await as('admin', 'GET', `/admin/community/posts/${b}/history`)).json.data;
  assert.deepEqual(history.map((x) => x.action), ['approve', 'changes']);
});

test('drafts stay private, and only admins make announcements', async () => {
  const draft = await post('meena', 'Not ready yet', { submit: false });
  assert.equal(draft.json.data.status, 'draft');
  assert.equal((await as('admin', 'POST', `/admin/community/posts/${draft.json.data.id}/approve`, {})).status, 409);
  assert.equal((await post('meena', 'Big news', { category: 'announcement' })).status, 403);
  const a = await post('admin', 'Welcome to the Community', { category: 'announcement' });
  assert.equal(a.json.data.status, 'approved');
});

test('images are checked by their bytes and belong to their uploader', async () => {
  const bad = await h.api('POST', '/community/media', { token: tokens.asha, body: h.fileForm('images', Buffer.from('plain words'), 'image/png', 'a.png') });
  assert.equal(bad.status, 400);
  const up = await h.api('POST', '/community/media', { token: tokens.asha, body: h.fileForm('images', h.PNG, 'image/png', 'a.png') });
  assert.equal(up.status, 201);
  const [image] = up.json.data;
  assert.equal((await post('ravi', 'Using a picture that is not mine', { images: [image.id] })).status, 422);
  const id = (await post('asha', 'A photo of the site', { images: [image.id] })).json.data.id;
  await approve(id);
  const shown = (await as('ravi', 'GET', `/community/posts/${id}`)).json.data.images[0];
  assert.equal((await h.api('GET', shown.url)).status, 200);
  assert.equal((await h.api('GET', `/community/media/${shown.id}`)).status, 404);
  assert.equal((await h.api('GET', shown.url.replace(/s=../, 's=00'))).status, 404);
});

test('likes, saves, comments and replies', async () => {
  const like = (liked) => as('ravi', 'PUT', `/community/posts/${first}/like`, { liked });
  assert.equal((await like(true)).json.data.like_count, 1);
  assert.equal((await like(true)).json.data.like_count, 1);
  assert.equal((await like(false)).json.data.like_count, 0);
  assert.equal((await like(false)).json.data.like_count, 0);
  assert.equal((await like(true)).json.data.like_count, 1);
  assert.equal((await notes('asha')).filter((t) => t.includes('liked your post')).length, 1);

  await as('ravi', 'PUT', `/community/posts/${first}/save`, { saved: true });
  await as('ravi', 'PUT', `/community/posts/${first}/save`, { saved: true });
  assert.equal((await as('ravi', 'GET', '/community/saved')).json.total, 1);
  await as('ravi', 'PUT', `/community/posts/${first}/save`, { saved: false });
  assert.equal((await as('ravi', 'GET', '/community/saved')).json.total, 0);

  const c = (await as('ravi', 'POST', `/community/posts/${first}/comments`, { text: 'Check the guideline value' })).json.data.id;
  const reply = await as('asha', 'POST', `/community/posts/${first}/comments`, { text: 'Thank you', parent_id: c });
  assert.equal(reply.status, 201);
  assert.ok((await notes('asha')).some((t) => t.includes('commented on your post')));
  assert.ok((await notes('ravi')).some((t) => t.includes('replied to your comment')));
  assert.equal((await as('asha', 'PUT', `/community/comments/${c}`, { text: 'Not mine' })).status, 404);
  assert.equal((await as('asha', 'DELETE', `/community/comments/${c}`)).status, 404);
  assert.equal((await as('ravi', 'PUT', `/community/comments/${c}`, { text: 'Check the guideline value first' })).status, 200);
  assert.equal((await as('ravi', 'DELETE', `/community/comments/${c}`)).status, 200);
  const rows = (await as('asha', 'GET', `/community/posts/${first}/comments`)).json.data;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].removed, true);
  assert.equal(rows[0].text, null);
  assert.equal((await as('asha', 'GET', `/community/posts/${first}`)).json.data.comment_count, 1);
});

test('connections: request, accept, reject, cancel and remove', async () => {
  const ask = (from, to) => as(from, 'POST', '/community/connections', { user_id: String(who[to]._id) });
  const act = (name, id, action) => as(name, 'POST', `/community/connections/${id}/${action}`);
  assert.equal((await ask('asha', 'asha')).status, 422);
  const r = await ask('asha', 'ravi');
  assert.equal(r.status, 201);
  assert.equal((await ask('asha', 'ravi')).status, 409);
  assert.equal((await ask('ravi', 'asha')).status, 409);
  const id = r.json.data.id;
  assert.equal((await act('asha', id, 'accept')).status, 404);
  assert.equal((await act('meena', id, 'accept')).status, 404);
  assert.equal((await act('ravi', id, 'accept')).status, 200);
  assert.ok((await notes('asha')).some((t) => t.includes('accepted your connection')));
  assert.equal((await as('asha', 'GET', '/community/connections')).json.total, 1);
  assert.equal((await act('asha', id, 'remove')).status, 200);
  assert.equal((await as('ravi', 'GET', '/community/connections')).json.total, 0);

  const two = (await ask('meena', 'asha')).json.data.id;
  assert.equal((await act('asha', two, 'reject')).status, 200);
  assert.equal((await ask('meena', 'asha')).status, 409);
  const three = (await ask('kumar', 'asha')).json.data.id;
  assert.equal((await act('kumar', three, 'cancel')).status, 200);
});

test('member search and filters respect privacy', async () => {
  const names = async (query) => (await as('ravi', 'GET', `/community/members${query}`)).json.data.map((m) => m.id);
  const id = (n) => String(who[n]._id);
  assert.deepEqual((await names('')).sort(), [id('asha'), id('meena'), id('kumar')].sort());
  assert.deepEqual(await names('?faira=1'), [id('meena')]);
  assert.deepEqual(await names('?role=builder'), [id('kumar')]);
  assert.deepEqual(await names('?q=asha%20homes'), [id('asha')]);
  assert.deepEqual(await names('?location=madurai'), [id('meena')]);
  await as('meena', 'PUT', '/community/me', { show_location: false });
  assert.deepEqual(await names('?location=madurai'), []);
  await as('meena', 'PUT', '/community/me', { listed: false });
  assert.deepEqual(await names('?faira=1'), []);
  assert.equal((await as('ravi', 'GET', '/community/highlights')).status, 200);
});

test('reports reach the admin and removal takes the content down', async () => {
  const report = (name) => as(name, 'POST', '/community/reports', { target_type: 'post', target_id: first, category: 'spam' });
  assert.equal((await report('asha')).status, 422);
  assert.equal((await report('ravi')).status, 201);
  assert.equal((await report('ravi')).status, 409);
  assert.equal((await report('kumar')).status, 201);
  const overview = (await as('admin', 'GET', '/admin/community/overview')).json.data;
  assert.equal(overview.pending_reports, 2);
  assert.equal(overview.reported_posts, 1);
  const open = (await as('admin', 'GET', '/admin/community/reports')).json.data;
  assert.equal((await as('admin', 'POST', `/admin/community/reports/${open[0].id}`, { action: 'remove' })).status, 422);
  assert.equal((await as('admin', 'POST', `/admin/community/reports/${open[0].id}`, { action: 'remove', reason: 'Advertising' })).status, 200);
  assert.equal((await as('admin', 'GET', '/admin/community/reports')).json.total, 0);
  assert.equal((await as('kumar', 'GET', `/community/posts/${first}`)).status, 404);
  assert.ok((await notes('asha')).includes('Your post was removed'));
  assert.ok((await notes('kumar')).includes('We reviewed your report'));
});

test('suspending posting leaves the account working', async () => {
  const url = `/admin/community/members/${who.ravi._id}`;
  assert.equal((await as('admin', 'POST', `${url}/suspend`, {})).status, 422);
  assert.equal((await as('admin', 'POST', `${url}/suspend`, { reason: 'Repeated spam' })).status, 200);
  assert.equal((await post('ravi', 'Should not go through')).status, 403);
  assert.equal((await as('ravi', 'GET', '/community/posts')).status, 200);
  assert.equal((await as('ravi', 'GET', '/auth/me')).status, 200);
  assert.equal((await User.findById(who.ravi._id).lean()).status, 'active');
  assert.equal((await as('admin', 'GET', '/admin/community/members?suspended=1')).json.total, 1);
  assert.equal((await as('admin', 'POST', `${url}/restore`, {})).status, 200);
  assert.equal((await post('ravi', 'Back again')).status, 201);
});

test('a suspended or unapproved account drops out of the feed and directory', async () => {
  const r = await post('kumar', 'Builder update for this week');
  await approve(r.json.data.id);
  assert.ok((await feed('asha')).some((p) => p.id === r.json.data.id));
  await User.updateOne({ _id: who.kumar._id }, { status: 'suspended' });
  assert.ok(!(await feed('asha')).some((p) => p.id === r.json.data.id));
  assert.equal((await as('asha', 'GET', `/community/members/${who.kumar._id}`)).status, 404);
  assert.equal((await as('kumar', 'GET', '/community/posts')).status, 403);
});

test('published posts can be read without signing in, and nothing else', async () => {
  const waiting = (await post('asha', 'Not yet approved for anyone')).json.data.id;
  const shown = (await post('meena', 'Open to every visitor')).json.data.id;
  await approve(shown);
  const list = await h.api('GET', '/community/public/posts');
  assert.equal(list.status, 200);
  assert.ok(list.json.data.some((p) => p.id === shown));
  assert.ok(!list.json.data.some((p) => p.id === waiting));
  const one = await h.api('GET', `/community/public/posts/${shown}`);
  assert.equal(one.json.data.author.name, 'Member meena');
  for (const secret of ['location', 'bio', 'review_note', who.meena.phone, who.meena.email]) assert.ok(!one.text.includes(secret), secret);
  assert.equal((await h.api('GET', `/community/public/posts/${waiting}`)).status, 404);
  assert.equal((await h.api('POST', '/community/connections', { body: { user_id: String(who.meena._id) } })).status, 401);
  for (const url of ['/community/members', `/community/members/${who.meena._id}`, `/community/posts/${shown}/comments`]) {
    assert.equal((await h.api('GET', url)).status, 401, url);
  }
  assert.equal((await h.api('PUT', `/community/posts/${shown}/like`, { body: { liked: true } })).status, 401);
});

test('articles, videos and posters each need what makes them one', async () => {
  const make = (extra) => as('meena', 'POST', '/community/posts', { category: 'knowledge', ...extra });
  assert.equal((await make({ type: 'article', content: 'No title' })).status, 422);
  assert.equal((await make({ type: 'video', title: 'No video' })).status, 422);
  assert.equal((await make({ type: 'video', title: 'Other site', video_link: 'https://example.com/v' })).status, 422);
  assert.equal((await make({ type: 'poster', title: 'No image' })).status, 422);
  assert.equal((await make({ content: 'x'.repeat(5001) })).status, 422);
  const article = await make({ type: 'article', title: 'Reading an encumbrance certificate', content: 'x'.repeat(8000) });
  assert.equal(article.status, 201);
  const linked = await make({ type: 'video', title: 'Site walk', video_link: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.equal(linked.status, 201);

  const upload = (bytes) => h.api('POST', '/community/media/video', { token: tokens.meena, body: h.fileForm('video', bytes, 'video/mp4', 'a.mp4') });
  assert.equal((await upload(Buffer.from('not a video at all'))).status, 400);
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(100, 7)]);
  const file = (await upload(bytes)).json.data;
  // a video is not a picture
  assert.equal((await make({ type: 'poster', title: 'Wrong kind', images: [file.id] })).status, 422);
  const own = await make({ type: 'video', title: 'My own clip', video: file.id });
  assert.equal(own.status, 201);
  for (const r of [article, linked, own]) await approve(r.json.data.id);

  const videos = (await h.api('GET', '/community/public/posts?type=video')).json.data;
  assert.deepEqual(videos.map((p) => p.video.kind).sort(), ['embed', 'file']);
  assert.ok(videos.find((p) => p.video.kind === 'embed').video.url.startsWith('https://www.youtube-nocookie.com/embed/'));
  assert.equal((await feed('asha', '?type=article')).length, 1);

  const url = videos.find((p) => p.video.kind === 'file').video.url;
  const piece = await h.api('GET', url, { headers: { Range: 'bytes=4-11' } });
  assert.equal(piece.status, 206);
  assert.equal(piece.text, 'ftypisom');
  assert.equal(piece.headers.get('content-range'), `bytes 4-11/${bytes.length}`);
  assert.equal((await h.api('GET', url)).headers.get('content-length'), String(bytes.length));
});

test('a published article is in the sitemap and has a lasting cover image', async () => {
  const up = await h.api('POST', '/community/media', { token: tokens.meena, body: h.fileForm('images', h.PNG, 'image/png', 'a.png') });
  const id = (await as('meena', 'POST', '/community/posts', { type: 'article', category: 'knowledge', title: 'Patta & Chitta: a Guide!', content: 'What each one proves.', images: [up.json.data[0].id] })).json.data.id;
  assert.equal((await h.api('GET', `/community/public/posts/${id}/cover`)).status, 404);
  const { entries } = require('../src/services/seo');
  const listed = async () => (await entries()).some((e) => e.loc.endsWith(`/community/article/patta-chitta-a-guide-${id}`));
  assert.equal(await listed(), false);
  await approve(id);
  assert.equal(await listed(), true);
  const cover = await h.api('GET', `/community/public/posts/${id}/cover`);
  assert.equal(cover.status, 200);
  assert.equal(cover.headers.get('content-type'), 'image/png');
});
