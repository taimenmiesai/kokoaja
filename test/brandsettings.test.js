'use strict';

// Brändin omat määritykset: tarkistus, värit mainoksiin, tekoälyn säännöt ja kielletyt sanat.

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const BS = require('../lib/brandSettings');
const { FileStore } = require('../lib/store');
const { createPipeline } = require('../lib/pipeline');
const { collectProfile } = require('../lib/profile');
const { creativeHtml } = require('../lib/creative');
const { brandFromUrl } = require('../lib/gdrive');
const { closeBrowser } = require('../lib/browser');
const { createApp } = require('../server');
const { serveSite, fakeClaude, approveAll } = require('./helpers');

test('määritysten tarkistus siistii ja hylkää virheelliset rivit', () => {
  const { settings, errors } = BS.sanitize({
    colors: { primary: '1f6feb', cta: 'punainen' },
    extraColors: [{ hex: '#abc', role: 'badge', note: 'laatta' }, { hex: 'x', role: 'line' }, { hex: '#112233', role: 'outo' }],
    slogans: [{ text: '  Kalusto,   joka kestää ', mode: 'exact' }, { text: '' }, { text: 'Suomesta', kind: 'promise' }],
    forbidden: ['halpa', 'halpa', ' '],
    ctas: ['Pyydä tarjous'],
    landingPages: [{ name: 'Tarjous', url: 'https://uittokalusto.fi/tarjous' }, { name: 'Huono', url: 'javascript:alert(1)' }],
    fonts: { heading: 'Montserrat', body: 'url(x)' },
  });
  assert.deepEqual(settings.colors, { primary: '#1F6FEB' });
  assert.deepEqual(settings.extraColors, [{ hex: '#AABBCC', role: 'badge', note: 'laatta' }, { hex: '#112233', role: 'free', note: '' }]);
  assert.deepEqual(settings.slogans, [{ text: 'Kalusto, joka kestää', mode: 'exact', kind: 'slogan' }, { text: 'Suomesta', mode: 'idea', kind: 'promise' }]);
  assert.deepEqual(settings.forbidden, ['halpa']);
  assert.equal(settings.landingPages.length, 1);
  assert.deepEqual(settings.fonts, { heading: 'Montserrat' });
  assert.equal(errors.length, 4, errors.join('\n'));
  assert.equal(BS.brandKey('Uittokalusto Oy'), BS.brandKey('uittokalusto'));
  assert.ok(BS.isEmpty(BS.sanitize({}).settings));
});

test('värit ja fontit menevät mainoskuviin roolinsa mukaan', () => {
  const base = { primary: '#2E7D5B', primaryDeep: '#2E7D5B', onPrimary: '#FFFFFF', dark: '#101214', light: '#F0F5F2', text: '#1D1D1F', fontHeading: 'Helvetica', fontBody: 'Helvetica' };
  const b = BS.applyToBrand(base, {
    colors: { primary: '#FFD400', cta: '#C8384C' },
    extraColors: [{ hex: '#0D7F86', role: 'badge' }, { hex: '#FAFAF0', role: 'panel' }, { hex: '#FF0000', role: 'offer' }, { hex: '#222222', role: 'line' }],
    fonts: { heading: 'Montserrat' },
  });
  assert.equal(b.primary, '#FFD400');
  assert.equal(b.onPrimary, '#101214', 'keltaisella tumma teksti');
  assert.equal(b.cta, '#C8384C');
  assert.equal(b.light, '#FAFAF0');
  assert.equal(b.badge, '#0D7F86');
  assert.equal(b.line, '#222222');
  assert.equal(b.fontHeading, 'Montserrat');
  const html = creativeHtml({ headline: 'Otsikko', sub: 'Alaotsikko', imageUrl: 'data:,', imageAlt: 'x', callToAction: 'Tilaa' }, 'banner_300x250', { brand: b, brandName: 'X', domain: 'x.fi' });
  assert.match(html, /--cta:#C8384C/);
  assert.match(html, /--badge:#0D7F86/);
  assert.match(html, /--line:#222222/);
  assert.match(html, /family=Montserrat/);
  // Ilman määrityksiä pohjat käyttävät pääväriä kuten ennen.
  assert.match(creativeHtml({ headline: 'a', sub: 'b', imageUrl: 'data:,', imageAlt: 'x' }, 'facebook', { brand: base, brandName: 'X', domain: 'x.fi' }), /--cta:#2E7D5B;/);
});

test('säännöt tekoälylle ja kielletyt sanat taivutettuina', () => {
  const s = BS.sanitize({ slogans: [{ text: 'Kestää uiton', mode: 'exact' }, { text: 'Kotimainen', mode: 'idea' }], forbidden: ['halpa', 'paras hinta'], ctas: ['Pyydä tarjous'], mandatory: ['Hinnat sis. alv'], tone: 'Sinuttele' }).settings;
  const r = BS.rulesForPrompt(s);
  assert.match(r, /<brändin-säännöt>/);
  assert.match(r, /"Kestää uiton" \(mainoslause\)/);
  assert.match(r, /enintään yksi lause yhdessä mainoksessa/);
  assert.match(r, /Äänensävy \(lisäohje\): Sinuttele/);
  assert.equal(BS.rulesForPrompt(null), '');
  assert.deepEqual(BS.findForbidden('Halvat veneet ja HALPA hinta', ['halpa']), ['halpa']);
  assert.deepEqual(BS.findForbidden('Epähalpa', ['halpa']), [], 'sanan keskeltä ei');
  assert.deepEqual(BS.findForbidden('Meillä paras hinta!', ['paras hinta']), ['paras hinta']);
  const hits = BS.forbiddenIn({ ads: [{ headline: 'Halpa vene', landingUrl: 'https://halpa.fi/' }] }, ['halpa']);
  assert.deepEqual(hits, [{ word: 'halpa', where: ['ads[0].headline'] }], 'osoitteita ei tarkisteta');
});

test('kampanja käyttää brändin määrityksiä ja korjaa kielletyt sanat', { timeout: 120_000 }, async (t) => {
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-bs-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const store = new FileStore(dir);
  await store.init();
  await store.setSetting(BS.settingKey(brandFromUrl(url)), BS.sanitize({ colors: { primary: '#AA0000' }, forbidden: ['Tampere'], slogans: [{ text: 'Pöytä elämäksi', mode: 'exact' }] }).settings);
  const origin = url.slice(0, -1);
  const claude = fakeClaude(origin);
  const fakeRender = async () => Buffer.from('png');
  const pipeline = createPipeline({ store, claude, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') }), allowPrivate: true });
  const c = await approveAll(pipeline, pipeline.start({ url, goal: 'liikenne', channels: ['facebook', 'uutiskirje'] }));
  assert.equal(c.status, 'done', c.error);
  assert.equal(c.profile.brand.primary, '#AA0000');
  assert.ok(c.brandSettings && c.brandSettings.appliedAt);
  assert.equal(c.checks.brandSettings[0].status, 'ok');
  assert.ok(claude.prompts.every((p) => p.includes('<brändin-säännöt>')), 'säännöt jokaisessa kehotteessa');
  // Testivastauksissa on "Tampereella": jokainen agentti kirjoittaa kerran uudelleen.
  const redo = claude.prompts.filter((p) => p.includes('<edellinen-vastaus>'));
  assert.equal(redo.length, 3, 'runko, Zuckerberg ja Stefu');
  assert.match(redo[0], /kiellettyjä sanoja: "Tampere"/);
  assert.equal(c.checks.metaRules[0].status, 'bad', 'testikorvike ei korjaa, joten tarkistus hälyttää');
  const html = (await store.getAsset(c.id, 'uutiskirje.html')).data.toString();
  assert.match(html, /#AA0000/i);
});

test('rajapinta: brändin määritysten luku ja tallennus', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-bsapi-'));
  const store = new FileStore(dir);
  await store.init();
  const drive = {
    status: async () => ({ connected: true }),
    listBrands: async () => [{ id: 'f1', name: 'Uittokalusto Oy' }],
    findBrandFolder: async () => ({ id: 'f1', name: 'Uittokalusto Oy' }),
    children: async () => [{ id: 's1', name: 'Brändin rakennuspalikat', mimeType: 'sheet' }],
    MIME: { SHEET: 'sheet', DOC: 'doc' },
    readSheet: async () => ({ Värimaailma: [['Rooli', 'Nimi', 'HEX'], ['Pääväri', 'Sininen', '#1F6FEB'], ['Korostusväri (CTA)', 'Oranssi', '#FF8800']], Äänensävy: [['Sävy', 'Rento']] }),
    findLogo: async (name, v) => (v === 'dark' ? null : { id: 'l1', name: 'Logo.png', folder: 'Uittokalusto Oy', url: '/api/drive/images/l1' }),
  };
  const app = createApp({ store, pipeline: { start: async () => ({}) }, drive, allowPrivate: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const q = encodeURIComponent('Uittokalusto Oy');
  let r = await (await fetch(`${base}/api/brand-settings?name=${q}`)).json();
  assert.equal(r.saved, null);
  assert.deepEqual(r.defaults.colors, { primary: '#1F6FEB', cta: '#FF8800' });
  assert.match(r.defaults.tone, /Rento/);
  assert.equal(r.logos.logo.name, 'Logo.png');
  assert.ok(r.roles.length >= 5);

  const put = await fetch(`${base}/api/brand-settings?name=${q}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ colors: { primary: '#123456' }, landingPages: [{ name: 'Tarjous', url: 'https://uittokalusto.fi/tarjous' }] }) });
  assert.equal(put.status, 200);
  r = await (await fetch(`${base}/api/brand-settings?lite=1&name=uittokalusto.fi`)).json();
  assert.equal(r.saved.landingPages[0].name, 'Tarjous', 'sama brändi osoitteella');
  const { brands } = await (await fetch(`${base}/api/brands`)).json();
  assert.equal(brands[0].edited, true);
  // Tyhjä tallennus poistaa määritykset.
  await fetch(`${base}/api/brand-settings?name=${q}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(await store.getSetting(BS.settingKey('Uittokalusto Oy')), null);
});

test('osoitteella tehty kampanja löytää asetukset sivuston nimellä', () => {
  const { brandNames } = require('../lib/pipeline');
  assert.deepEqual(brandNames({ url: 'https://www.happyangler.fi/products/x' }, { siteName: 'Happy Angler | Kalastus' }), ['Happy Angler', 'Happyangler']);
  assert.deepEqual(brandNames({ url: 'https://www.happyangler.fi/', siteName: 'Happy Angler' }), ['Happy Angler', 'Happyangler']);
  assert.deepEqual(brandNames({ url: 'https://kauppa.example/', brandKey: 'Oma Brändi' }, { siteName: 'Muu' }), ['Oma Brändi']);
  assert.deepEqual(brandNames({ url: 'https://westin.fi/' }), ['Westin']);
});
