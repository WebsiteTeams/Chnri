const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const publicCache = require('../src/middleware/publicCache');

test('public answers are reused until something changes', async () => {
  let reads = 0;
  const app = express();
  app.use(publicCache(60));
  app.get('/api/stats/public', (_req, res) => { reads += 1; res.json({ reads }); });
  app.get('/api/private', (_req, res) => { reads += 1; res.json({ reads }); });
  app.post('/api/anything', (_req, res) => res.json({}));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path, headers) => (await (await fetch(base + path, { headers })).json()).reads;
  try {
    assert.equal(await get('/api/stats/public'), 1);
    assert.equal(await get('/api/stats/public'), 1, 'second visitor is served from memory');
    assert.equal(await get('/api/stats/public', { authorization: 'Bearer x' }), 2, 'signed in: never cached');
    await fetch(`${base}/api/anything`, { method: 'POST' });
    assert.equal(await get('/api/stats/public'), 3, 'a change empties the cache');
    assert.equal(await get('/api/private'), 4);
    assert.equal(await get('/api/private'), 5);
  } finally {
    server.close();
  }
});
