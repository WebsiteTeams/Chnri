// The hero slideshow: only an administrator changes it, visitors see the active
// pictures in the chosen order.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const t = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
const add = (image) => api('POST', '/admin/home-banners', { token: t.admin, body: { image } });
const shown = async () => ok(await api('GET', '/home/banners')).data.map((b) => b.image);
const listed = async () => ok(await api('GET', '/admin/home-banners', { token: t.admin })).data;

before(async () => {
  await h.start();
  for (const [key, role] of [['admin', 'admin'], ['staff', 'employee'], ['owner', 'owner']]) {
    t[key] = await h.login(await h.makeUser(role));
  }
});
after(h.stop);

describe('home banners', () => {
  test('only an administrator may manage them', async () => {
    for (const token of [undefined, t.staff, t.owner]) {
      const status = token ? 403 : 401;
      assert.equal((await api('GET', '/admin/home-banners', { token })).status, status);
      // api() directly: add() would fall back to the admin token when there is none
      assert.equal((await api('POST', '/admin/home-banners', { token, body: { image: 'https://example.com/a.jpg' } })).status, status);
      assert.equal((await api('DELETE', '/admin/home-banners/64b000000000000000000000', { token })).status, status);
    }
    assert.deepEqual(await shown(), []);
  });

  test('only web addresses are accepted', async () => {
    for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'not a url', '']) {
      assert.equal((await add(bad)).status, 422, bad);
    }
  });

  test('order, hide and delete reach the visitor', async () => {
    for (const n of [1, 2, 3]) ok(await add(`https://example.com/${n}.jpg`), 201);
    const [a, b, c] = await listed();
    ok(await api('PUT', '/admin/home-banners/order', { token: t.admin, body: { ids: [c.id, a.id, b.id] } }));
    ok(await api('PATCH', `/admin/home-banners/${a.id}`, { token: t.admin, body: { active: false } }));
    assert.deepEqual(await shown(), ['https://example.com/3.jpg', 'https://example.com/2.jpg']);
    ok(await api('DELETE', `/admin/home-banners/${c.id}`, { token: t.admin }));
    assert.deepEqual(await shown(), ['https://example.com/2.jpg']);
    assert.equal((await api('DELETE', '/admin/home-banners/nonsense', { token: t.admin })).status, 404);
  });

  test('there is a limit', async () => {
    for (let n = (await listed()).length; n < 8; n += 1) ok(await add(`https://example.com/x${n}.jpg`), 201);
    assert.equal((await add('https://example.com/too-many.jpg')).status, 409);
  });
});
