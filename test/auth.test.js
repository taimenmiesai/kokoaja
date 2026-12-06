'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createApp } = require('../server');
const { FileStore } = require('../lib/store');
const { createAuth } = require('../lib/auth');

async function start(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-auth-'));
  const store = new FileStore(dir);
  await store.init();
  const pipeline = { start: async () => assert.fail('ei saa käynnistyä ilman kirjautumista'), nextTask: async () => null, mode: 'queue' };
  const app = createApp({ store, pipeline, auth: createAuth('oikea-salasana'), allowPrivate: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return (p, init = {}) => fetch(base + p, { redirect: 'manual', ...init });
}

test('salasana suojaa sivun ja rajapinnan, Claude-ajon rajapinta jää auki', async (t) => {
  const req = await start(t);
  assert.equal((await req('/healthz')).status, 200);
  const home = await req('/');
  assert.equal(home.status, 303);
  assert.equal(home.headers.get('location'), '/kirjaudu');
  assert.equal((await req('/api/campaigns')).status, 401);
  assert.equal((await req('/app.js')).status, 303);
  assert.equal((await req('/api/campaigns', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"url":"a.fi"}' })).status, 401);
  assert.equal((await req('/api/drive/folders', { method: 'POST' })).status, 401);
  assert.match(await (await req('/kirjaudu')).text(), /Salasana/);
  assert.equal((await req('/api/tasks/next')).status, 200, 'Claude-ajo ei kirjaudu');
  assert.equal((await req('/api/drive/images/abc?s=x')).status, 404, 'kuvat tarkistetaan allekirjoituksella');

  const bad = await req('/api/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=vaara' });
  assert.equal(bad.status, 401);
  assert.match(await bad.text(), /Väärä salasana/);

  const ok = await req('/api/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=oikea-salasana' });
  assert.equal(ok.status, 303);
  const cookie = ok.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  const c = cookie.split(';')[0];
  assert.equal((await req('/api/campaigns', { headers: { cookie: c } })).status, 200);
  assert.equal((await req('/', { headers: { cookie: c } })).status, 200);
  assert.equal((await (await req('/api/config', { headers: { cookie: c } })).json()).login, true);
  assert.equal((await req('/api/campaigns', { headers: { cookie: 'kokoaja=9999999999.vaara' } })).status, 401, 'väärennetty eväste ei käy');
});

test('arvailu estetään kymmenen väärän yrityksen jälkeen', async (t) => {
  const req = await start(t);
  const login = (password) => req('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
  for (let i = 0; i < 10; i++) assert.equal((await login('x' + i)).status, 401);
  assert.equal((await login('oikea-salasana')).status, 429);
});

test('kirjautumisen jälkeen palataan aiottuun näkymään, vain saman sivuston polkuun', async (t) => {
  const req = await start(t);
  const r = await req('/views.js');
  assert.equal(r.headers.get('location'), '/kirjaudu?next=%2Fviews.js');
  assert.match(await (await req('/kirjaudu?next=%2F%23%2Fkalenteri')).text(), /name="next" value="\/#\/kalenteri"/);
  const form = (next) => req('/api/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=oikea-salasana&next=' + encodeURIComponent(next) });
  assert.equal((await form('/#/kalenteri')).headers.get('location'), '/#/kalenteri');
  assert.equal((await form('//paha.example')).headers.get('location'), '/');
  assert.equal((await form('https://paha.example')).headers.get('location'), '/');
  const ok = await form('/');
  const c = ok.headers.get('set-cookie').split(';')[0];
  const again = await req('/kirjaudu?next=%2F%23%2Fkampanjat', { headers: { cookie: c } });
  assert.equal(again.status, 303, 'kirjautunut ohjataan suoraan perille');
  assert.equal(again.headers.get('location'), '/#/kampanjat');
});
