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
  const reviews = [];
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
    review: async (id, choice) => {
      reviews.push({ id, ...choice });
      if (choice.step !== 'strategia') return { status: 409, error: 'Kampanja ei odota tätä hyväksyntää.' };
      return { ok: true, done: Promise.resolve({}), needsClaude: choice.action === 'uusi' };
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
  return { req, started, reviews, store };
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

test('kanavat ja aikataulu tarkistetaan ja välitetään kampanjalle', async (t) => {
  const { req, started } = await start(t);
  const cfg = await (await req('/api/config')).json();
  assert.deepEqual(cfg.channels.map((c) => c.key), ['facebook', 'instagram', 'google_haku', 'google_display', 'uutiskirje']);
  assert.match(cfg.scheduleDefaults.start, /^\d{4}-\d{2}-\d{2}T09:00$/);

  const post = (body) => req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'puu.example', ...body }) });
  let r = await post({ channels: [] });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /vähintään yksi kanava/);
  r = await post({ start: '2030-03-10T09:00', end: '2030-03-09T09:00' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Loppu on ennen alkua/);
  r = await post({ start: 'huomenna' });
  assert.equal(r.status, 400);
  assert.equal(started.length, 0);

  r = await post({ channels: ['instagram', 'tuntematon', 'uutiskirje'], start: '2030-03-10T09:00', end: '', emailSendAt: '2030-03-11T08:30' });
  assert.equal(r.status, 202);
  assert.deepEqual(started[0].channels, ['instagram', 'uutiskirje']);
  assert.deepEqual(started[0].schedule, { start: '2030-03-10T07:00:00.000Z', end: null, emailSendAt: '2030-03-11T06:30:00.000Z' });

  // Vanha kutsu ilman valintoja: kaikki kanavat ja oletusaikataulu.
  r = await post({});
  assert.equal(r.status, 202);
  assert.deepEqual(started[1].channels, ['facebook', 'instagram', 'uutiskirje']);
  assert.ok(started[1].schedule.start < started[1].schedule.end);
});

test('hyväksyntä: valinta välitetään ja Luo uusi käynnistää Claude-ajon', async (t) => {
  const fired = [];
  const routine = { fire: async (text) => { fired.push(text); }, pollStarted() {}, pollEnded() {} };
  const { req, reviews } = await start(t, { mode: 'queue', routine });
  let r = await req('/api/campaigns/k1/review', { method: 'POST', body: JSON.stringify({ step: 'strategia', action: 'jatka' }) });
  assert.equal(r.status, 200);
  assert.equal(fired.length, 0, 'Jatka ei tarvitse Claudea');
  r = await req('/api/campaigns/k1/review', { method: 'POST', body: JSON.stringify({ step: 'strategia', action: 'uusi', note: 'Kesä' }) });
  assert.equal(r.status, 200);
  assert.equal(fired.length, 1);
  assert.deepEqual(reviews[1], { id: 'k1', step: 'strategia', action: 'uusi', note: 'Kesä', exclude: [] });
  r = await req('/api/campaigns/k1/review', { method: 'POST', body: JSON.stringify({ step: 'profiili', action: 'hyvaksy' }) });
  assert.equal(r.status, 409);
});

test('kampanjan arkistointi, palautus ja poisto; videollista ja keskeneräistä ei poisteta', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-siivous-'));
  const store = new FileStore(dir);
  await store.init();
  const now = new Date().toISOString();
  const base = { url: 'https://puu.example/', createdAt: now, updatedAt: now, steps: {} };
  await store.save({ ...base, id: 'valmis01', status: 'done' });
  await store.putAsset('valmis01', 'kuva.png', 'image/png', Buffer.from('x'));
  await store.save({ ...base, id: 'video001', status: 'done', videos: { items: [{ id: 'V1', files: ['v.mp4'] }] } });
  await store.save({ ...base, id: 'kaynn001', status: 'running' });
  await store.save({ ...base, id: 'pysa0001', status: 'stopped', error: 'Hylkäsit sivuprofiilin.' });
  const app = createApp({ store, pipeline: { start: async () => ({}) }, allowPrivate: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const req = (p, init = {}) => fetch(url + p, { ...init, headers: { 'content-type': 'application/json' } });

  const list = async () => (await (await req('/api/campaigns')).json()).campaigns;
  const row = (await list()).find((c) => c.id === 'pysa0001');
  assert.equal(row.reason, 'Hylkäsit sivuprofiilin.', 'i-pallero saa syyn');
  assert.equal((await list()).find((c) => c.id === 'valmis01').reason, null);
  assert.equal((await list()).find((c) => c.id === 'video001').hasVideos, true);

  assert.equal((await req('/api/campaigns/valmis01/archive', { method: 'POST', body: '{}' })).status, 200);
  assert.equal((await list()).find((c) => c.id === 'valmis01').archived, true);
  assert.equal((await req('/api/campaigns/valmis01/archive', { method: 'POST', body: '{"archived":false}' })).status, 200);
  assert.equal((await list()).find((c) => c.id === 'valmis01').archived, false);
  assert.equal((await req('/api/campaigns/kaynn001/archive', { method: 'POST', body: '{}' })).status, 409);

  assert.equal((await req('/api/campaigns/video001', { method: 'DELETE' })).status, 409, 'videoita ei poisteta');
  assert.equal((await req('/api/campaigns/kaynn001', { method: 'DELETE' })).status, 409);
  assert.equal((await req('/api/campaigns/valmis01', { method: 'DELETE' })).status, 200);
  assert.equal(await store.get('valmis01'), null);
  assert.equal(await store.getAsset('valmis01', 'kuva.png'), null, 'kuvat poistuvat');
  assert.equal((await req('/api/campaigns/valmis01', { method: 'DELETE' })).status, 404);
  assert.deepEqual((await list()).map((c) => c.id).sort(), ['kaynn001', 'pysa0001', 'video001']);
});

test('brändilista yhdistää Driven brändikansiot ja aiempien kampanjoiden brändit (myös osoitteella tehdyt)', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-brandit-'));
  const store = new FileStore(dir);
  await store.init();
  const now = new Date().toISOString();
  await store.save({ id: 'brandi01', url: '', brand: 'Uittokalusto', status: 'done', createdAt: now, updatedAt: now, steps: {} });
  await store.save({ id: 'brandi02', url: '', brand: 'Happy Angler', status: 'done', createdAt: now, updatedAt: now, steps: {} });
  // Osoitteella tehdyt kampanjat: brändi sivuston nimestä tai osoitteesta.
  await store.save({ id: 'brandi03', url: 'https://www.happyangler.fi/products/kela', kind: 'tuote', profile: { siteName: 'Happy Angler | Kalastustarvikkeet' }, status: 'done', createdAt: now, updatedAt: now, steps: {} });
  await store.save({ id: 'brandi04', url: 'https://www.westin.fi/', status: 'done', createdAt: now, updatedAt: now, steps: {} });
  const drive = { status: async () => ({ connected: true }), listBrands: async () => [{ id: 'f1', name: 'Uittokalusto Oy' }, { id: 'f2', name: 'Ahven Ab' }] };
  const app = createApp({ store, pipeline: { start: async () => ({}) }, drive, allowPrivate: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const { brands } = await (await fetch(`http://127.0.0.1:${server.address().port}/api/brands`)).json();
  assert.deepEqual(brands.map((b) => [b.name, b.drive, b.campaigns]), [['Ahven Ab', true, 0], ['Happy Angler', false, 2], ['Uittokalusto Oy', true, 1], ['Westin', false, 1]]);
});

test('tuotemainos: osoite pakollinen, brändi välitetään ja taustakuvan lataus tarkistusvaiheessa', async (t) => {
  const { req, started, reviews, store } = await start(t);
  let r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ kind: 'tuote', url: 'Happy Angler' }) });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /tuotesivun osoite/);
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ kind: 'tuote', url: 'kauppa.example/products/kela', brand: '  Happy  Angler ', theme: 'ohitetaan', landingUrl: 'https://muu.example/' }) });
  assert.equal(r.status, 202);
  const input = started.at(-1);
  assert.deepEqual([input.kind, input.brandKey, input.theme, input.landingUrl], ['tuote', 'Happy Angler', '', null]);

  // Lataus vain, kun tuotetiedot odottavat tarkistusta.
  const img = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  r = await req('/api/campaigns/kampanja01/background', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: img });
  assert.equal(r.status, 409);
  const c = await store.get('kampanja01');
  Object.assign(c, { kind: 'tuote', status: 'review', review: 'tuote', product: { name: 'Kela', price: 10 } });
  await store.save(c);
  r = await req('/api/campaigns/kampanja01/background', { method: 'POST', headers: { 'content-type': 'image/gif' }, body: img });
  assert.equal(r.status, 400);
  r = await req('/api/campaigns/kampanja01/background?name=meri.jpg', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: img });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.src, 'asset:kampanja01/tausta-1.jpg');
  assert.deepEqual((await store.get('kampanja01')).product.uploadedBackgrounds, [j.src]);
  assert.equal((await req(j.preview)).status, 200);

  // Tarkistuksen tuotetiedot välitetään putkelle.
  await req('/api/campaigns/kampanja01/review', { method: 'POST', body: JSON.stringify({ step: 'tuote', action: 'hyvaksy', product: { price: '9,90' } }) });
  assert.deepEqual(reviews.at(-1).product, { price: '9,90' });
});

test('arvostelumainos: tyyppi ja osoite, taustakuva valintavaiheessa, valinnat putkelle', async (t) => {
  const { req, started, reviews, store } = await start(t);
  let r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ kind: 'arvostelu', reviewType: 'yritys', url: 'Happy Angler' }) });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /verkkokaupan osoite/);
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ kind: 'arvostelu', reviewType: 'tuote', url: 'kauppa.example/products/kela', brand: 'Happy Angler' }) });
  assert.equal(r.status, 202);
  assert.deepEqual([started.at(-1).kind, started.at(-1).reviewType, started.at(-1).brandKey], ['arvostelu', 'tuote', 'Happy Angler']);
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ kind: 'arvostelu', reviewType: 'muu', url: 'kauppa.example' }) });
  assert.equal(started.at(-1).reviewType, 'yritys', 'oletuksena yritysarvostelu');

  const c = await store.get('kampanja01');
  Object.assign(c, { kind: 'arvostelu', status: 'review', review: 'arvostelu', reviewAd: { candidates: [] } });
  await store.save(c);
  const img = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  r = await req('/api/campaigns/kampanja01/background?name=meri.jpg', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: img });
  assert.equal(r.status, 200);
  assert.deepEqual((await store.get('kampanja01')).reviewAd.uploadedBackgrounds, ['asset:kampanja01/tausta-1.jpg']);

  await req('/api/campaigns/kampanja01/review', { method: 'POST', body: JSON.stringify({ step: 'arvostelu', action: 'hyvaksy', reviews: { selected: [{ id: 'a' }] } }) });
  assert.deepEqual(reviews.at(-1).reviews, { selected: [{ id: 'a' }] });
});

test('Monista luonnokseksi: syötteet kopioidaan luonnokseksi, jota voi muokata ennen ajoa', async (t) => {
  const { req, started, store } = await start(t);
  const orig = {
    id: 'alkuperainen1',
    url: 'https://puu.example/',
    title: 'Puu Oy',
    theme: 'joulu',
    goal: 'myynti',
    landingUrl: 'https://puu.example/joulu',
    status: 'done',
    channels: ['facebook', 'google_display'],
    sizes: ['facebook'],
    imageBank: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345',
    schedule: { start: '2020-01-06T07:00:00.000Z', end: '2020-01-20T07:00:00.000Z', emailSendAt: '2020-01-06T07:00:00.000Z' },
    excludedImages: ['https://puu.example/huono.jpg'],
    strategy: { brandName: 'Puu' },
    createdAt: '2020-01-01T00:00:00.000Z',
    steps: {},
  };
  await store.save(orig);
  assert.equal((await req('/api/campaigns/eiole1234/duplicate', { method: 'POST' })).status, 404);
  let r = await req('/api/campaigns/alkuperainen1/duplicate', { method: 'POST' });
  assert.equal(r.status, 201);
  const { id } = await r.json();
  assert.equal(started.length, 0, 'monistus ei käynnistä ajoa');
  const d = await (await req(`/api/campaigns/${id}`)).json();
  assert.equal(d.status, 'draft');
  assert.equal(d.draft.url, 'https://puu.example/');
  assert.equal(d.draft.theme, 'joulu');
  assert.equal(d.draft.landingUrl, 'https://puu.example/joulu');
  assert.deepEqual(d.draft.channels, ['facebook', 'google_display']);
  assert.deepEqual(d.draft.sizes, ['facebook']);
  assert.deepEqual(d.draft.prefill.excludeImages, ['https://puu.example/huono.jpg']);
  assert.ok(Date.parse(d.schedule.start) > Date.now(), 'mennyt aikataulu siirretään tulevaisuuteen');
  assert.equal(Date.parse(d.schedule.end) - Date.parse(d.schedule.start), 14 * 24 * 3600 * 1000, 'kesto säilyy');
  const row = (await (await req('/api/campaigns')).json()).campaigns.find((c) => c.id === id);
  assert.equal(row.status, 'draft');
  assert.equal(row.brandName, 'Puu');

  // Muokkaus ja tallennus
  r = await req(`/api/campaigns/${id}/draft`, { method: 'PUT', body: JSON.stringify({ ...d.draft, theme: 'kevät', sizes: [] }) });
  assert.equal(r.status, 200);
  const saved = await (await req(`/api/campaigns/${id}`)).json();
  assert.equal(saved.draft.theme, 'kevät');
  assert.equal(saved.theme, 'kevät');
  assert.deepEqual(saved.draft.prefill.excludeImages, ['https://puu.example/huono.jpg'], 'kopioidut valinnat säilyvät');
  assert.equal((await req('/api/campaigns/alkuperainen1/draft', { method: 'PUT', body: '{}' })).status, 409, 'vain luonnosta voi muokata näin');

  // Käynnistys: kampanja syntyy luonnoksen tiedoilla (myös ilman kuvakokoja) ja luonnos poistuu.
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ ...saved.draft, draftId: id }) });
  assert.equal(r.status, 202, JSON.stringify(await r.clone().json()));
  assert.equal(started.length, 1);
  assert.equal(started[0].theme, 'kevät');
  assert.deepEqual(started[0].sizes, []);
  assert.deepEqual(started[0].prefill, { excludeImages: ['https://puu.example/huono.jpg'] });
  assert.equal(started[0].copiedFrom.id, 'alkuperainen1');
  assert.equal(await store.get(id), null, 'luonnos poistuu käynnistettäessä');
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ ...saved.draft, draftId: id }) });
  assert.equal(r.status, 404, 'samaa luonnosta ei käynnistetä kahdesti');
});
