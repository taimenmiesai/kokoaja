'use strict';

// Google Drive -yhteys, brändiprofiili Drivesta ja kuvien lataus. Google korvataan
// muistissa toimivalla jäljitelmällä, joten testit eivät käytä verkkoa.

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { FileStore } = require('../lib/store');
const { createDrive, campaignFolderName, brandFromUrl } = require('../lib/gdrive');
const { collectBrandProfile, colorsFromSheet, siteFromText } = require('../lib/brand');
const { createPipeline } = require('../lib/pipeline');
const { createApp } = require('../server');
const { fakeClaude, approveAll } = require('./helpers');

const FOLDER = 'application/vnd.google-apps.folder';
const SHEET = 'application/vnd.google-apps.spreadsheet';
const DOC = 'application/vnd.google-apps.document';

/** Muistissa toimiva Google (OAuth, Drive v3 ja Sheets v4). */
function fakeGoogle() {
  let n = 0;
  const files = new Map();
  const add = (f) => {
    const id = f.id || `f${String(++n).padStart(10, '0')}`;
    files.set(id, { trashed: false, parents: ['root'], createdTime: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), ...f, id });
    return id;
  };
  const calls = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  function matches(f, query) {
    const parts = query.split(' and ').map((x) => x.trim());
    return parts.every((p) => {
      let m;
      if ((m = p.match(/^'(.+)' in parents$/))) return f.parents.includes(m[1]);
      if ((m = p.match(/^name = '(.+)'$/))) return f.name === m[1].replace(/\\'/g, "'");
      if ((m = p.match(/^name contains '(.+)'$/))) return f.name.toLowerCase().includes(m[1].replace(/\\'/g, "'").toLowerCase());
      if ((m = p.match(/^mimeType = '(.+)'$/))) return f.mimeType === m[1];
      if (p === 'trashed = false') return !f.trashed;
      throw new Error('Tuntematon haku: ' + p);
    });
  }

  async function fetch(url, opts = {}) {
    const u = new URL(url);
    const method = opts.method || 'GET';
    calls.push(`${method} ${u.pathname}`);
    if (u.hostname === 'oauth2.googleapis.com') {
      const p = new URLSearchParams(String(opts.body));
      if (p.get('grant_type') === 'authorization_code') {
        const idt = 'x.' + Buffer.from(JSON.stringify({ email: 'testi@example.com' })).toString('base64url') + '.y';
        if (p.get('code') === 'ilman-drivea') return json({ access_token: 'at1', expires_in: 3600, refresh_token: 'rt1', id_token: idt, scope: 'openid https://www.googleapis.com/auth/userinfo.email' });
        return json({ access_token: 'at1', expires_in: 3600, refresh_token: 'rt1', id_token: idt, scope: 'openid https://www.googleapis.com/auth/drive' });
      }
      if (p.get('refresh_token') === 'rt1') return json({ access_token: 'at2', expires_in: 3600 });
      return json({ error: 'invalid_grant' }, 400);
    }
    assert.match(String(opts.headers && opts.headers.Authorization), /^Bearer at\d$/);
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      return json({ files: [...files.values()].filter((f) => matches(f, u.searchParams.get('q'))) });
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(opts.body);
      const id = add(meta);
      return json({ id, name: meta.name });
    }
    if (u.pathname === '/upload/drive/v3/files') {
      const body = Buffer.from(opts.body).toString('latin1');
      const meta = JSON.parse(body.match(/\r\n\r\n(\{.*?\})\r\n/)[1]);
      const type = body.match(/--\w+\r\nContent-Type: ([\w+.-]+\/[\w+.-]+)\r\n\r\n/)[1];
      const content = body.split(`Content-Type: ${type}\r\n\r\n`)[1].replace(/\r\n--\w+--$/, '');
      const id = add({ ...meta, mimeType: meta.mimeType || type, data: Buffer.from('ladattu'), content: Buffer.from(content, 'latin1').toString('utf8') });
      return json({ id, name: meta.name });
    }
    let m;
    if ((m = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/export$/))) return new Response(files.get(m[1]).text);
    if ((m = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/))) {
      const f = files.get(decodeURIComponent(m[1]));
      if (!f) return json({ error: { message: 'File not found' } }, 404);
      if (method === 'PATCH') {
        Object.assign(f, JSON.parse(opts.body));
        return json({ id: f.id });
      }
      if (u.searchParams.get('alt') === 'media') return new Response(f.data || Buffer.from('kuva'), { headers: { 'content-type': f.mimeType } });
      return json({ id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, size: String((f.data || '').length), trashed: f.trashed });
    }
    if ((m = u.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values:batchGet$/))) {
      const f = files.get(m[1]);
      return json({ valueRanges: u.searchParams.getAll('ranges').map((r) => ({ values: f.sheets[r.slice(1, -1)] })) });
    }
    if ((m = u.pathname.match(/^\/v4\/spreadsheets\/([^/]+)$/))) {
      return json({ sheets: Object.keys(files.get(m[1]).sheets).map((title) => ({ properties: { title } })) });
    }
    throw new Error('Tuntematon kutsu: ' + method + ' ' + url);
  }
  return { fetch, files, add, calls };
}

/** Brändikansio kuten Driven "Uittokalusto Oy". */
function brandFolder(g, { site = 'Verkossa puuverstas.fi.' } = {}) {
  const folder = g.add({ name: 'Puuverstas Oy', mimeType: FOLDER });
  g.add({ name: 'Puuverstas – vanha', mimeType: FOLDER, parents: ['muualla'] });
  g.add({
    name: 'Puuverstas Oy – Brändin rakennuspalikat',
    mimeType: SHEET,
    parents: [folder],
    sheets: {
      Brändikortti: [
        ['Osa-alue', 'Kohta', 'Mitä määritellään', 'Apukysymys', 'Esimerkki', 'Brändin määritys (täytä)', 'Lähde', 'Varmuus'],
        ['1 Ydin', 'Brändin nimi', '', '', '', `Puuverstas. ${site}`, '', 'löydetty'],
        ['1 Ydin', 'Brändilupaus', '', '', '', 'Käsin tehtyjä tammihuonekaluja vuodesta 1980', '', 'löydetty'],
      ],
      Värimaailma: [
        ['Rooli', 'Värin nimi', 'HEX (täytä)', 'RGB'],
        ['Pääväri', 'Tammenvihreä', '#2E7D5B', ''],
        ['Korostusväri (CTA)', 'Vihreä', '#2E7D5B', ''],
        ['Tekstiväri', 'Teksti', '#222222', ''],
        ['Taustaväri', 'Tausta', '#FFFFFF', ''],
      ],
      Äänensävy: [['Kohta', 'Apukysymys', 'Brändin määritys'], ['Adjektiivi 1', 'Miltä kuulostamme?', 'Lämmin']],
    },
  });
  g.add({ name: 'Puuverstas Oy – Brändiraportti', mimeType: DOC, parents: [folder], text: 'Raportti: kohderyhmänä kodin sisustajat.' });
  g.add({ name: 'logo.svg', mimeType: 'image/svg+xml', parents: [folder] });
  g.add({ name: 'tammipoyta.jpg', mimeType: 'image/jpeg', parents: [folder] });
  const ads = g.add({ name: 'Mainossarjat 2026-12-05', mimeType: FOLDER, parents: [folder] });
  g.add({ name: 'vanha-mainos.png', mimeType: 'image/png', parents: [ads] });
  const sub = g.add({ name: 'Kesä', mimeType: FOLDER, parents: [folder] });
  g.add({ name: 'laituri.jpg', mimeType: 'image/jpeg', parents: [sub] });
  return folder;
}

async function connectedDrive(t, g) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-drive-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new FileStore(dir);
  await store.init();
  const drive = createDrive({ clientId: 'cid', clientSecret: 'salaisuus', redirectUri: 'https://k.test/oauth/google/callback', publicUrl: 'https://k.test', store, fetch: g.fetch });
  const auth = new URL(drive.authUrl());
  assert.equal(auth.searchParams.get('access_type'), 'offline');
  assert.match(auth.searchParams.get('scope'), /auth\/drive( |$)/);
  await drive.handleCallback({ code: 'koodi', state: auth.searchParams.get('state') });
  return { drive, store, dir };
}

test('kansion nimi ja brändi osoitteesta', () => {
  assert.equal(campaignFolderName('Uittokalusto', 'Kesä', new Date('2026-12-05T10:00:00Z')), 'Uittokalusto - Kesä - 2026-12-05');
  assert.equal(campaignFolderName('A/B', '', new Date('2026-12-05T23:30:00Z')), 'A B - kampanja - 2026-12-06', 'Suomen aika ja kenoviiva pois');
  assert.equal(brandFromUrl('https://www.uittokalusto.fi/kesa'), 'Uittokalusto');
  assert.deepEqual(colorsFromSheet([['Rooli', 'Nimi', 'HEX'], ['Pääväri', 'x', '#083909'], ['Tekstiväri', '', '333']]), { primary: '#083909', text: '#333333' });
  assert.equal(siteFromText('Verkossa uittokalusto.fi. Lähde https://www.youtube.com/@x', 'Uittokalusto Oy'), 'https://uittokalusto.fi/');
  assert.equal(siteFromText('vain youtube.com', 'Uittokalusto'), null);
});

test('Drive-yhteys: kirjautuminen, väärä state ja vanhentunut avain', async (t) => {
  const g = fakeGoogle();
  const { drive, store } = await connectedDrive(t, g);
  assert.deepEqual(await drive.status(), { configured: true, connected: true, email: 'testi@example.com' });
  assert.equal((await store.getSetting('googleDrive')).refreshToken, 'rt1');
  await assert.rejects(drive.handleCallback({ code: 'x', state: 'keksitty' }), /vanhentui/);
  const st = new URL(drive.authUrl()).searchParams.get('state');
  await assert.rejects(drive.handleCallback({ code: 'ilman-drivea', state: st }), /puuttuu Drive-oikeus/, 'Drive-ruksi jätetty pois');

  await store.setSetting('googleDrive', { refreshToken: 'vanha' });
  const fresh = createDrive({ clientId: 'cid', clientSecret: 'salaisuus', redirectUri: 'x', publicUrl: 'https://k.test', store, fetch: g.fetch });
  await assert.rejects(fresh.campaignFolder({ brand: 'A', theme: 'b' }), /vanhentunut/);
  await fresh.disconnect();
  assert.equal((await fresh.status()).connected, false);
  assert.equal(createDrive({}), null, 'ilman tunnuksia Drive ei ole käytössä');
});

test('kuvien lataus kansioon Kokoaja/<brändi - kampanja - pvm>, kansio luodaan kerran', async (t) => {
  const g = fakeGoogle();
  const { drive } = await connectedDrive(t, g);
  const f1 = await drive.campaignFolder({ brand: 'Puuverstas', theme: 'Kesä' });
  const f2 = await drive.campaignFolder({ brand: 'Puuverstas', theme: 'Kesä' });
  assert.equal(f1.id, f2.id, 'sama kansio käytetään uudelleen');
  assert.match(f1.path, /^Kokoaja\/Puuverstas - Kesä - \d{4}-\d{2}-\d{2}$/);
  const roots = [...g.files.values()].filter((f) => f.name === 'Kokoaja');
  assert.equal(roots.length, 1);
  assert.deepEqual(g.files.get(f1.id).parents, [roots[0].id]);

  const up = await drive.upload(f1.id, 'laituri.jpg', 'image/jpeg', Buffer.from('jpg'));
  assert.deepEqual(g.files.get(up.id).parents, [f1.id]);
  await assert.rejects(drive.upload(f1.id, 'x.pdf', 'application/pdf', Buffer.from('x')), /Vain kuvat/);
  const other = g.add({ name: 'Yksityinen', mimeType: FOLDER });
  await assert.rejects(drive.upload(other, 'a.jpg', 'image/jpeg', Buffer.from('x')), /Kokoaja-kansion alle/);
  const imgs = await drive.listImages(f1.id, { depth: 0 });
  assert.deepEqual(imgs.map((i) => i.name), ['laituri.jpg']);

  const u = new URL(drive.imageUrl(up.id));
  assert.equal(u.origin, 'https://k.test');
  assert.ok(drive.verifyImage(up.id, u.searchParams.get('s')));
  assert.ok(!drive.verifyImage(other, u.searchParams.get('s')), 'allekirjoitus on tiedostokohtainen');
});

test('brändiprofiili Drivesta: taulukko, raportti, värit, logo ja kuvat', async (t) => {
  const g = fakeGoogle();
  brandFolder(g);
  const { drive } = await connectedDrive(t, g);
  const p = await collectBrandProfile(drive, 'puuverstas');
  assert.equal(p.siteName, 'Puuverstas');
  assert.equal(p.url, 'https://puuverstas.fi/', 'sivusto löytyy brändin tiedoista');
  assert.equal(p.brand.primary, '#2E7D5B');
  assert.match(p.text, /## Brändikortti/);
  assert.match(p.text, /Brändilupaus \| .*tammihuonekaluja/);
  assert.match(p.text, /kodin sisustajat/);
  assert.match(p.description, /tammihuonekaluja/);
  assert.match(p.logo, /^https:\/\/k\.test\/api\/drive\/images\//);
  assert.deepEqual(p.images.map((i) => i.alt).sort(), ['Kesä / laituri', 'tammipoyta'], 'logo ja vanhat mainokset eivät ole kuvissa');
  assert.equal(p.source, 'drive');

  const withLanding = await collectBrandProfile(drive, 'Puuverstas Oy', { landingUrl: 'https://kampanja.example/kesa' });
  assert.equal(withLanding.url, 'https://kampanja.example/kesa');
  await assert.rejects(collectBrandProfile(drive, 'Eiolemassa'), /ei löytynyt brändikansiota/);

  // Kokoajan omat kampanjakansiot eivät kelpaa brändikansioksi.
  const camp = await drive.campaignFolder({ brand: 'Happy Angler', theme: 'kesä' });
  assert.match(camp.name, /^Happy Angler - kesä - /);
  await assert.rejects(collectBrandProfile(drive, 'Happy Angler'), /ei löytynyt brändikansiota nimellä "Happy Angler"/);
});

test('brändikampanja ilman sivuston osoitetta vaatii kohdelinkin', async (t) => {
  const g = fakeGoogle();
  brandFolder(g, { site: 'Ei verkkosivua.' });
  const { drive } = await connectedDrive(t, g);
  await assert.rejects(collectBrandProfile(drive, 'Puuverstas'), /Anna kohdelinkki/);
});

test('kampanja brändin nimellä: Drive-tiedot, kohdelinkki ja ladatut kuvat', { timeout: 60_000 }, async (t) => {
  const g = fakeGoogle();
  brandFolder(g);
  const { drive, store } = await connectedDrive(t, g);
  const folder = await drive.campaignFolder({ brand: 'Puuverstas', theme: 'Kesä' });
  const up = await drive.upload(folder.id, 'oma-kuva.jpg', 'image/jpeg', Buffer.from('jpg'));
  const landing = 'https://puuverstas.fi/kesa';
  const claude = fakeClaude('https://puuverstas.fi');
  const rendered = [];
  const pipeline = createPipeline({
    store,
    claude,
    dalton: { analyze: async () => assert.fail('Daltonia ei kutsuta brändikampanjassa') },
    collectProfile: async () => assert.fail('Sivustoa ei lueta brändikampanjassa'),
    renderCreative: async (ad, format) => {
      rendered.push([format, ad.imageUrl]);
      return Buffer.from('png');
    },
    renderEmail: async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') }),
    drive,
    collectBrandProfile,
  });
  const c = await approveAll(
    pipeline, pipeline.start({ brand: 'Puuverstas', landingUrl: landing, uploadFolder: { id: folder.id, name: folder.name, path: folder.path }, theme: 'Kesä', goal: 'liikenne', channels: ['facebook', 'uutiskirje'] })
  );
  assert.equal(c.status, 'done', c.error);
  assert.equal(c.url, landing);
  assert.equal(c.brand, 'Puuverstas');
  assert.equal(c.title, 'Puuverstas');
  assert.equal(c.steps.profiili.label, 'Brändiprofiili');
  assert.equal(c.steps.dalton.status, 'skipped');
  assert.equal(c.brandFolder.name, 'Puuverstas Oy');
  assert.match(claude.prompts[0], /brändin tallennetut tiedot/);
  assert.match(claude.prompts[0], /Brändin rakennuspalikat/);
  // Ladattu kuva ensin
  assert.equal(c.profile.images[0].source, 'ladattu');
  assert.ok(c.profile.images[0].src.includes(encodeURIComponent(up.id)));
  assert.equal(c.uploadFolder.count, 1);
  assert.equal(c.checks.uploads[0].status, 'ok');
  // Kaikki mainokset ja kirjeen painike ohjaavat kohdelinkkiin UTM-tunnisteilla
  for (const ad of c.meta.ads) {
    assert.equal(ad.landingUrl, landing);
    assert.ok(ad.links.facebook.startsWith(landing + '?'), ad.links.facebook);
    assert.match(ad.links.facebook, /utm_source=facebook/);
  }
  assert.ok(c.email.ctaLink.startsWith(landing + '?'));
  assert.equal(c.strategy.landingPages[0].url, landing);
  assert.ok(rendered.length > 0);
});

async function startServer(t, drive, trimImage = null) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-srv-'));
  const store = new FileStore(dir);
  await store.init();
  const started = [];
  const pipeline = {
    start: async (input) => {
      started.push(input);
      const c = { id: 'kampanja01', url: input.url, status: 'running', createdAt: new Date().toISOString(), steps: {} };
      await store.save(c);
      return { campaign: c, done: Promise.resolve(c) };
    },
  };
  const app = createApp({ store, pipeline, drive, trimImage, allowPrivate: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = (p, init = {}) => fetch(base + p, { redirect: 'manual', ...init, headers: { 'content-type': 'application/json', ...(init.headers || {}) } });
  return { req, started, store };
}

test('rajapinta: Drive-yhteys, kansio, lataus, kuvat ja brändikampanja', async (t) => {
  const g = fakeGoogle();
  const { drive } = await connectedDrive(t, g);
  const { req, started } = await startServer(t, drive);

  assert.deepEqual(await (await req('/api/drive/status')).json(), { configured: true, connected: true, email: 'testi@example.com' });
  assert.equal((await (await req('/api/config')).json()).drive, true);
  const start = await req('/oauth/google/start');
  assert.equal(start.status, 302);
  assert.match(start.headers.get('location'), /^https:\/\/accounts\.google\.com\//);
  const bad = await req('/oauth/google/callback?code=x&state=vaara');
  assert.match(bad.headers.get('location'), /drive=virhe/);

  let r = await req('/api/drive/folders', { method: 'POST', body: JSON.stringify({ target: 'www.puuverstas.fi', theme: 'Joulu' }) });
  const folder = await r.json();
  assert.match(folder.name, /^Puuverstas - Joulu - \d{4}-\d{2}-\d{2}$/);
  r = await req(`/api/drive/folders/${folder.id}/files?name=a.png`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: Buffer.from('png') });
  assert.equal(r.status, 200);
  const file = await r.json();
  r = await req(`/api/drive/folders/${folder.id}/files?name=a.txt`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(r.status, 400);

  const img = new URL(drive.imageUrl(file.id));
  r = await req(img.pathname + img.search);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.equal((await req(img.pathname + '?s=vaara')).status, 404);

  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'Puuverstas Oy', landingUrl: 'puuverstas.example/kesa', uploadFolder: folder.id }) });
  assert.equal(r.status, 202, await r.clone().text());
  assert.equal(started[0].brand, 'Puuverstas Oy');
  assert.equal(started[0].url, '');
  assert.equal(started[0].landingUrl, 'https://puuverstas.example/kesa');
  assert.equal(started[0].uploadFolder.id, folder.id);
  assert.match(started[0].uploadFolder.path, /^Kokoaja\//);

  const other = g.add({ name: 'Muu', mimeType: FOLDER });
  r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'Puuverstas', uploadFolder: other }) });
  assert.equal(r.status, 403);
});

test('rajapinta: brändin nimi ei käy ilman Driveä', async (t) => {
  const { req } = await startServer(t, null);
  const r = await req('/api/campaigns', { method: 'POST', body: JSON.stringify({ url: 'Puuverstas' }) });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Google Drive/);
  assert.deepEqual(await (await req('/api/drive/status')).json(), { configured: false, connected: false });
});

test('logo: tallennus brändikansioon tai Kokoaja/Logot, muistetaan ja korvataan', async (t) => {
  const g = fakeGoogle();
  const bf = brandFolder(g);
  const { drive } = await connectedDrive(t, g);
  assert.equal(await drive.findLogo('Puuverstas'), null, 'Tonin logo.svg ei ole ladattu logo');
  await assert.rejects(drive.saveLogo('Puuverstas', 'application/pdf', Buffer.from('x')), /läpinäkyvä PNG/);

  const a = await drive.saveLogo('Puuverstas', 'image/png', Buffer.from('png1'));
  assert.equal(a.folder, 'Puuverstas Oy');
  assert.equal(a.name, 'Logo (ladattu).png');
  assert.deepEqual(g.files.get(a.id).parents, [bf]);
  const b = await drive.saveLogo('Puuverstas', 'image/svg+xml', Buffer.from('<svg/>'));
  assert.ok(g.files.get(a.id).trashed, 'edellinen ladattu logo roskakoriin');
  assert.ok(!g.files.get(b.id).trashed);
  assert.equal((await drive.findLogo('Puuverstas')).id, b.id);

  // Ei brändikansiota: Kokoaja/Logot/<Brändi> - logo.png
  const c = await drive.saveLogo('Happyangler', 'image/png', Buffer.from('png'));
  assert.equal(c.folder, 'Kokoaja/Logot');
  assert.equal(c.name, 'Happyangler - logo.png');
  assert.equal((await drive.findLogo('Happyangler')).id, c.id);
  assert.equal(await drive.findLogo('Muubrandi'), null);
  // Logot-kansio ei ole brändikansio, eikä brändin nimellä löydy kampanjakansioita
  await assert.rejects(drive.findBrandFolder('Happyangler'), /brändikansiota/);
});

test('kampanja käyttää brändille ladattua logoa', { timeout: 60_000 }, async (t) => {
  const g = fakeGoogle();
  const { drive, store } = await connectedDrive(t, g);
  const saved = await drive.saveLogo('Puuverstas', 'image/png', Buffer.from('png'));
  const ctxs = [];
  const pipeline = createPipeline({
    store,
    claude: fakeClaude('https://puuverstas.example'),
    dalton: { analyze: async () => ({ summary: 'ok', issues: [] }) },
    collectProfile: async (url) => ({ url, title: 'Puuverstas', images: [{ src: 'https://puuverstas.example/a.jpg', alt: 'a' }], logo: 'https://puuverstas.example/sivun-logo.png', brand: {}, text: 'Tammihuonekalut', headings: [], nav: [] }),
    renderCreative: async (ad) => {
      ctxs.push(ad);
      return Buffer.from('png');
    },
    renderEmail: async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') }),
    drive,
    collectBrandProfile,
  });
  const c = await approveAll(pipeline, pipeline.start({ url: 'https://www.puuverstas.example/', theme: '', goal: 'liikenne', channels: ['facebook'] }));
  assert.equal(c.status, 'done', c.error);
  assert.equal(c.profile.logo, saved.url);
  assert.equal(c.checks.logo[0].status, 'ok');
  assert.match(c.checks.logo[0].note, /Kokoaja\/Logot\/Puuverstas - logo\.png/);
});

test('rajapinta: logon tallennus ja haku brändin mukaan', async (t) => {
  const g = fakeGoogle();
  brandFolder(g);
  const { drive } = await connectedDrive(t, g);
  const { req } = await startServer(t, drive);
  let r = await req('/api/drive/logo?target=' + encodeURIComponent('https://www.puuverstas.fi/'));
  assert.deepEqual(await r.json(), { brand: 'Puuverstas', logo: null, logoOnDark: null });
  r = await req('/api/drive/logo?target=Puuverstas', { method: 'POST', headers: { 'content-type': 'image/png' }, body: Buffer.from('png') });
  assert.equal(r.status, 200, await r.clone().text());
  const saved = (await r.json()).logo;
  assert.equal(saved.folder, 'Puuverstas Oy');
  r = await req('/api/drive/logo?target=puuverstas.fi');
  assert.equal((await r.json()).logo.id, saved.id, 'sama brändi osoitteella ja nimellä');
  r = await req('/api/drive/logo?target=Puuverstas', { method: 'POST', headers: { 'content-type': 'image/gif' }, body: Buffer.from('gif') });
  assert.equal(r.status, 400);
  r = await req('/api/drive/logo?target=', { method: 'POST', headers: { 'content-type': 'image/png' }, body: Buffer.from('png') });
  assert.equal(r.status, 400);
});

test('logon tyhjä reunus rajataan: tallennettaessa ja vanhoissa latauksissa mainoksiin', { timeout: 60_000 }, async (t) => {
  const { trimImage } = require('../lib/render');
  const { withPage, closeBrowser } = require('../lib/browser');
  t.after(() => closeBrowser());
  // 400×400 läpinäkyvä kuva, jonka keskellä 100×40 logo (kuten neliöksi tallennettu logo)
  const padded = await withPage((page) =>
    page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 400;
      const g = c.getContext('2d');
      g.fillStyle = '#f0a000';
      g.fillRect(150, 180, 100, 40);
      return c.toDataURL('image/png');
    })
  );
  const bytes = Buffer.from(padded.split(',')[1], 'base64');
  const out = await trimImage(bytes, 'image/png');
  assert.equal(out.contentType, 'image/png');
  const size = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
  const [w, h] = size(out.data);
  assert.ok(w >= 100 && w <= 106 && h >= 40 && h <= 46, `${w}×${h}`);
  assert.equal(await trimImage(out.data, 'image/png'), null, 'tiukkaa logoa ei rajata uudelleen');
  assert.equal(await trimImage(Buffer.from('<svg/>'), 'image/svg+xml'), null);

  // Rajapinta tallentaa rajatun logon
  const g = fakeGoogle();
  const { drive } = await connectedDrive(t, g);
  const { req } = await startServer(t, drive, trimImage);
  const r = await req('/api/drive/logo?target=happyangler.fi', { method: 'POST', headers: { 'content-type': 'image/png' }, body: bytes });
  assert.equal(r.status, 200, await r.clone().text());
  const saved = (await r.json()).logo;
  assert.equal(saved.name, 'Happyangler - logo.png');
});

test('kampanja rajaa vanhan, reunuksellisen logon mainoksiin', { timeout: 60_000 }, async (t) => {
  const g = fakeGoogle();
  const { drive, store } = await connectedDrive(t, g);
  await drive.saveLogo('Puuverstas', 'image/png', Buffer.from('reunuksellinen'));
  const ctxs = [];
  const pipeline = createPipeline({
    store,
    claude: fakeClaude('https://puuverstas.example'),
    dalton: { analyze: async () => ({ summary: 'ok', issues: [] }) },
    collectProfile: async (url) => ({ url, title: 'Puuverstas', images: [{ src: 'https://puuverstas.example/a.jpg', alt: 'a' }], logo: null, brand: {}, text: 'Tammihuonekalut', headings: [], nav: [] }),
    renderCreative: async (ad, format, ctx) => {
      ctxs.push(ctx);
      return Buffer.from('png');
    },
    renderEmail: async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') }),
    trimImage: async () => ({ contentType: 'image/png', data: Buffer.from('rajattu') }),
    drive,
    collectBrandProfile,
  });
  const c = await approveAll(pipeline, pipeline.start({ url: 'https://www.puuverstas.example/', theme: '', goal: 'liikenne', channels: ['facebook'] }));
  assert.equal(c.status, 'done', c.error);
  assert.ok(ctxs.length);
  for (const x of ctxs) assert.equal(x.logo, 'data:image/png;base64,' + Buffer.from('rajattu').toString('base64'));
});

test('valkoinen logo tummille taustoille: tallennus, haku ja käyttö mainoksissa', { timeout: 60_000 }, async (t) => {
  const g = fakeGoogle();
  const bf = brandFolder(g);
  const { drive, store } = await connectedDrive(t, g);
  const main = await drive.saveLogo('Puuverstas', 'image/png', Buffer.from('tumma'));
  const white = await drive.saveLogo('Puuverstas', 'image/png', Buffer.from('valkoinen'), 'dark');
  assert.equal(white.name, 'Logo (ladattu, tummalle taustalle).png');
  assert.deepEqual(g.files.get(white.id).parents, [bf]);
  assert.ok(!g.files.get(main.id).trashed, 'valkoinen versio ei korvaa päälogoa');
  assert.equal((await drive.findLogo('Puuverstas')).id, main.id);
  assert.equal((await drive.findLogo('Puuverstas', 'dark')).id, white.id);
  const l = await drive.saveLogo('Happyangler', 'image/png', Buffer.from('v'), 'dark');
  assert.equal(l.name, 'Happyangler - logo tummalle taustalle.png');
  assert.equal(await drive.findLogo('Happyangler'), null);

  const ctxs = [];
  const pipeline = createPipeline({
    store,
    claude: fakeClaude('https://puuverstas.example'),
    dalton: { analyze: async () => ({ summary: 'ok', issues: [] }) },
    collectProfile: async (url) => ({ url, title: 'Puuverstas', images: [{ src: 'https://puuverstas.example/a.jpg', alt: 'a' }], logo: null, brand: {}, text: 'Tammihuonekalut', headings: [], nav: [] }),
    renderCreative: async (ad, format, ctx) => {
      ctxs.push(ctx);
      return Buffer.from('png');
    },
    renderEmail: async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') }),
    logoTone: async () => 'dark',
    drive,
    collectBrandProfile,
  });
  const c = await approveAll(pipeline, pipeline.start({ url: 'https://www.puuverstas.example/', theme: '', goal: 'liikenne', channels: ['facebook'] }));
  assert.equal(c.status, 'done', c.error);
  assert.equal(c.logoOnDark.id, white.id);
  assert.equal(c.checks.logo.length, 2);
  for (const x of ctxs) {
    assert.equal(x.logoTone, 'dark');
    assert.equal(x.logoOnDark, 'data:image/png;base64,' + Buffer.from('ladattu').toString('base64'));
  }

  const { req } = await startServer(t, drive);
  let r = await req('/api/drive/logo?target=puuverstas.fi');
  const j = await r.json();
  assert.equal(j.logo.id, main.id);
  assert.equal(j.logoOnDark.id, white.id);
  r = await req('/api/drive/logo?target=Puuverstas&versio=tumma', { method: 'POST', headers: { 'content-type': 'image/png' }, body: Buffer.from('png') });
  assert.equal((await r.json()).variant, 'dark');
});

test('logon sävy: tumma ja valkoinen logo tunnistetaan', { timeout: 60_000 }, async (t) => {
  const { logoTone } = require('../lib/render');
  const { withPage, closeBrowser } = require('../lib/browser');
  t.after(() => closeBrowser());
  const make = (color) =>
    withPage((page) =>
      page.evaluate((color) => {
        const c = document.createElement('canvas');
        c.width = 120;
        c.height = 60;
        const g = c.getContext('2d');
        g.fillStyle = color;
        g.fillRect(10, 10, 100, 40);
        return c.toDataURL('image/png');
      }, color)
    );
  const bytes = async (color) => Buffer.from((await make(color)).split(',')[1], 'base64');
  assert.equal(await logoTone(await bytes('#25292a'), 'image/png'), 'dark');
  assert.equal(await logoTone(await bytes('#ffffff'), 'image/png'), 'light');
  assert.equal(await logoTone(await bytes('#f5a800'), 'image/png'), 'dark', 'oranssi tarvitsee vaalealla pohjalla toimivan paikan');
});

test('Tallenna Driveen: koko paketti alikansioihin, tekstit dokumentiksi, uusi tallennus korvaa', async (t) => {
  const g = fakeGoogle();
  const { drive } = await connectedDrive(t, g);
  const { req, store } = await startServer(t, drive);
  const c = {
    id: 'paketti01',
    url: 'https://www.puuverstas.fi/',
    theme: 'Joulu',
    status: 'done',
    createdAt: '2026-12-01T08:00:00.000Z',
    steps: {},
    strategy: { brandName: 'Puuverstas', coreMessage: 'Tammea <joulupöytään>', offering: 'Pöydät', focusKeyword: 'tammipöytä', tone: 'Lämmin', angles: [{ name: 'Laatu', message: 'Kestää' }] },
    meta: { ads: [{ id: 'meta-1', headline: 'Tammipöytä', facebook: { primaryText: 'Teksti', headline: 'Otsikko', cta: 'SHOP_NOW' }, instagram: { caption: 'Kuvateksti', hashtags: ['puu'] }, links: { facebook: 'https://x.test' }, assets: { facebook: 'meta-1-facebook.png', story: 'meta-1-story.png' } }] },
    google: {
      search: { adGroups: [{ id: 'haku-1', name: 'Pöydät', headlines: ['H1', 'H2'], descriptions: ['D1'], keywords: [{ text: 'tammipöytä', match: 'PHRASE' }], path1: 'poydat', finalUrl: 'https://x.test/?utm' }], negativeKeywords: ['ilmainen'], sitelinks: [] },
      display: { ads: [{ id: 'display-1', headline: 'Pöytä', shortHeadlines: ['A'], longHeadline: 'Pitkä', descriptions: ['K'], businessName: 'Puuverstas', callToAction: 'Osta', finalUrl: 'https://x.test', assets: { banner_300x250: 'display-1-banner_300x250.png' } }] },
    },
    email: { subject: 'Aihe', preheader: 'Esikatselu', assets: { html: 'uutiskirje.html', desktop: 'uutiskirje-tyopoyta.jpg' }, heroAsset: 'uutiskirje-paakuva.png' },
  };
  await store.save(c);
  for (const [name, type] of [['meta-1-facebook.png', 'image/png'], ['meta-1-story.png', 'image/png'], ['display-1-banner_300x250.png', 'image/png'], ['uutiskirje.html', 'text/html; charset=utf-8'], ['uutiskirje-tyopoyta.jpg', 'image/jpeg']]) {
    await store.putAsset(c.id, name, type, Buffer.from('data:' + name));
  }
  // uutiskirje-paakuva.png puuttuu kokoajasta: raportoidaan, ei kaadu.

  const save = async () => {
    const r = await req(`/api/campaigns/${c.id}/drive`, { method: 'POST' });
    assert.equal(r.status, 202, await r.clone().text());
    for (let i = 0; i < 50; i++) {
      const j = await (await req(`/api/campaigns/${c.id}/drive`)).json();
      if (j.status !== 'running') return j;
      await new Promise((res) => setTimeout(res, 20));
    }
    throw new Error('tallennus ei valmistunut');
  };
  const j1 = await save();
  assert.equal(j1.status, 'saved', JSON.stringify(j1));
  assert.match(j1.result.path, /^Kokoaja\/Puuverstas - Joulu - 2026-12-01$/);
  assert.deepEqual(j1.result.missing, ['uutiskirje-paakuva.png']);
  const live = () => [...g.files.values()].filter((f) => !f.trashed);
  const inFolder = (id) => live().filter((f) => f.parents.includes(id));
  const subs = Object.fromEntries(inFolder(j1.result.id).map((f) => [f.name, f.id]));
  assert.deepEqual(Object.keys(subs).sort(), ['Google Ads ja Display', 'Meta', 'Tekstit', 'Uutiskirje']);
  assert.deepEqual(inFolder(subs.Meta).map((f) => f.name).sort(), ['meta-1-facebook.png', 'meta-1-story.png']);
  assert.deepEqual(inFolder(subs['Google Ads ja Display']).map((f) => f.name), ['display-1-banner_300x250.png']);
  assert.deepEqual(inFolder(subs.Uutiskirje).map((f) => [f.name, f.mimeType]).sort(), [['uutiskirje-tyopoyta.jpg', 'image/jpeg'], ['uutiskirje.html', 'text/html']]);
  const [doc] = inFolder(subs.Tekstit);
  assert.equal(doc.name, 'Kampanjan tekstit');
  assert.equal(doc.mimeType, DOC);
  assert.match(doc.content, /Tammea &lt;joulupöytään&gt;/);
  assert.match(doc.content, /<h1>Puuverstas – Joulu<\/h1>/);
  assert.match(doc.content, /H1/);
  assert.match(doc.content, /Aihe/);
  assert.equal((await store.get(c.id)).driveExport.id, j1.result.id, 'kansio muistetaan kampanjaan');

  const before = live().length;
  const j2 = await save();
  assert.equal(j2.result.id, j1.result.id, 'sama kansio');
  assert.equal(live().length, before, 'saman nimiset korvataan, ei kaksoiskappaleita');
  assert.ok([...g.files.values()].some((f) => f.trashed && f.name === 'meta-1-facebook.png'), 'vanha versio roskakoriin');

  // Keskeneräistä kampanjaa ei tallenneta.
  await store.save({ ...c, id: 'kesken0001', status: 'running' });
  assert.equal((await req('/api/campaigns/kesken0001/drive', { method: 'POST' })).status, 409);
});
