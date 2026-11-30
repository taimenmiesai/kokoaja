'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createApp } = require('../server');
const { FileStore } = require('../lib/store');

async function start(t, opts = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-srv-'));
  const store = new FileStore(dir);
  await store.init();
  const started = [];
  const pipeline = {
    start: async (input) => {
      started.push(input);
      const c = { id: 'kampanja01', url: input.url, theme: input.theme, goal: input.goal, status: 'running', createdAt: new Date().toISOString(), steps: {} };
      await store.save(c);
      await store.putAsset(c.id, 'uutiskirje.html', 'text/html; charset=utf-8', Buffer.from('<h1>x</h1>'));
      return { campaign: c, done: Promise.resolve(c) };
    },
  };
  const app = createApp({ store, pipeline, allowPrivate: true, ...opts });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = (p, init = {}) => fetch(base + p, { ...init, headers: { 'content-type': 'application/json', ...(init.headers || {}) } });
  return { req, started };
}

test('salasana suojaa rajapinnan ja kirjautuminen avaa sen', async (t) => {
  const { req } = await start(t, { password: 'salainen' });
  assert.equal((await req('/healthz')).status, 200);
  assert.equal((await req('/api/campaigns')).status, 401);
  assert.equal((await req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'väärä' }) })).status, 401);
  const ok = await req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'salainen' }) });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/campaigns', { headers: { cookie } })).status, 200);
  assert.equal((await req('/api/campaigns/kampanja01/files/uutiskirje.html')).status, 401);
});

test('kampanjan luonti tarkistaa osoitteen ja tavoitteen', async (t) => {
  const { req, started } = await start(t);
  let r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: '' }) });
  assert.equal(r.status, 400);
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'ftp://a.fi' }) });
  assert.equal(r.status, 400);
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'puu.example', theme: 'x'.repeat(500), goal: 'hakkerointi' }) });
  assert.equal(r.status, 202);
  assert.deepEqual(await r.json(), { id: 'kampanja01' });
  assert.equal(started[0].url, 'https://puu.example/');
  assert.equal(started[0].theme.length, 200);
  assert.equal(started[0].goal, 'liikenne');
  const list = await (await req('/api/campaigns')).json();
  assert.equal(list.campaigns[0].id, 'kampanja01');
  assert.equal((await req('/api/campaigns/eiole1234')).status, 404);
  const f = await req('/api/campaigns/kampanja01/files/uutiskirje.html');
  assert.match(f.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await req('/api/campaigns/kampanja01/files/..%2F..%2Fetc')).status, 404);
});

test('sisäverkon osoitteet estetään oletuksena', async (t) => {
  const { req } = await start(t, { allowPrivate: false });
  const r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'http://127.0.0.1:22/' }) });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Sisäverkon/);
});
