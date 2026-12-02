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
    mode: opts.mode,
    nextTask: opts.mode === 'queue' ? async () => null : undefined,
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

test('rajapinta toimii ilman kirjautumista', async (t) => {
  const { req } = await start(t);
  assert.equal((await req('/healthz')).status, 200);
  assert.equal((await req('/api/campaigns')).status, 200);
  assert.equal((await req('/api/config')).status, 200);
  assert.equal((await req('/api/login', { method: 'POST', body: '{}' })).status, 404);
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

test('Claude-ajon rajapinta: seuraava tehtävä ja vastaus', async (t) => {
  const answers = [];
  const { req } = await start(t, {
    pipeline: {
      mode: 'queue',
      start: async () => ({ campaign: { id: 'x' }, done: Promise.resolve() }),
      nextTask: async () => ({ id: 'k1.strategia', key: 'strategia' }),
      answerTask: async (id, output) => {
        answers.push([id, output]);
        return output.ok ? { ok: true, done: Promise.resolve() } : { status: 422, error: 'Vastaus ei vastaa skeemaa.', issues: ['a: puuttuu'] };
      },
    },
  });
  assert.equal((await (await req('/api/config')).json()).claudeMode, 'queue');
  assert.deepEqual(await (await req('/api/tasks/next')).json(), { task: { id: 'k1.strategia', key: 'strategia' } });
  const big = 'x'.repeat(100_000);
  let r = await req('/api/tasks/k1.strategia', { method: 'POST', body: JSON.stringify({ output: { ok: true, big } }) });
  assert.equal(r.status, 200);
  r = await req('/api/tasks/k1.strategia', { method: 'POST', body: JSON.stringify({ output: {} }) });
  assert.equal(r.status, 422);
  assert.deepEqual((await r.json()).issues, ['a: puuttuu']);
  assert.equal(answers.length, 2);
});

test('jonotilassa uusi kampanja käynnistää Claude-ajon', async (t) => {
  const fired = [];
  const polls = [];
  const routine = { fire: async (text) => { fired.push(text); }, pollStarted: () => polls.push('alku'), pollEnded: () => polls.push('loppu') };
  const { req } = await start(t, { mode: 'queue', routine });
  const r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'https://puu.example' }) });
  assert.equal(r.status, 202);
  assert.equal(fired.length, 1);
  assert.match(fired[0], /kampanja01/);
  await req('/api/tasks/next');
  assert.deepEqual(polls, ['alku', 'loppu']);
});

test('API-tilassa Claude-ajoa ei käynnistetä', async (t) => {
  const fired = [];
  const { req } = await start(t, { routine: { fire: async (x) => fired.push(x) } });
  await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'https://puu.example' }) });
  assert.equal(fired.length, 0);
});
