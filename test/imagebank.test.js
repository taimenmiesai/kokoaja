'use strict';

// Kuvapankki: Drive-kansion luku, teemavalinta ja täydennys sivuston kuvilla.
// Drive korvataan testivastauksilla, joten testi ei käytä verkkoa.

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const IB = require('../lib/imagebank');
const { parseOptions, OptionsError } = require('../lib/options');

const ROOT = '183PVnJOW8oHlMUmxjGOYfVjbDKa5d4ot';
const BANK = `https://drive.google.com/drive/folders/${ROOT}`;

const entry = (id, name, folder) =>
  `<div class="flip-entry" id="entry-${id}" tabindex="0" role="link"><div class="flip-entry-info"><a href="https://drive.google.com/${folder ? 'drive/folders/' + id : 'file/d/' + id + '/view?usp=drive_web'}" target="_blank"><div class="flip-entry-thumb"><img src="x"></div><div class="flip-entry-visual"><div class="flip-entry-title">${name}</div></div></a></div></div>`;
const page = (...entries) => `<html><body><div class="flip-list">${entries.join('')}</div></body></html>`;

/** Driven julkisen kansionäkymän korvike. */
function fakeDrive(folders) {
  const calls = [];
  const fetch = async (u) => {
    calls.push(u);
    const id = new URL(u).searchParams.get('id');
    if (!folders[id]) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => folders[id] };
  };
  return { fetch, calls };
}

const DRIVE = {
  [ROOT]: page(entry('fJoulu00001', 'Joulu', true), entry('fKesa000001', 'Kesä', true), entry('img00000001', 'logo-taustalla.png'), entry('doc00000001', 'ohje.pdf')),
  fJoulu00001: page(entry('img00000002', 'joululahjat_lohi.jpg'), entry('img00000003', 'kuusi &amp; kalastaja.JPG'), entry('img00000004', 'jouluvalot.webp')),
  fKesa000001: page(entry('img00000005', 'kesäkalastus-järvellä.jpg'), entry('img00000006', 'perho.png')),
};

const site = [
  { src: 'https://a.fi/s1.jpg', alt: 'Sivu 1', width: 800, height: 600 },
  { src: 'https://a.fi/s2.jpg', alt: 'Sivu 2', width: 800, height: 600 },
];

test('Drive-kansion osoite tunnistetaan ja muut hylätään', () => {
  assert.equal(IB.driveFolderId(`https://drive.google.com/drive/folders/${ROOT}?usp=sharing`), ROOT);
  assert.equal(IB.driveFolderId(`https://drive.google.com/drive/u/0/folders/${ROOT}`), ROOT);
  assert.equal(IB.driveFolderId(`https://drive.google.com/open?id=${ROOT}`), ROOT);
  assert.equal(IB.driveFolderId(`https://evil.example/drive/folders/${ROOT}`), null);
  assert.equal(IB.driveFolderId('ei osoite'), null);
  assert.equal(IB.parseImageBank(''), null);
  assert.equal(IB.parseImageBank(` https://drive.google.com/drive/folders/${ROOT}?usp=sharing `), BANK);
  assert.throws(() => IB.parseImageBank('https://example.com/kuvat'), IB.ImageBankError);
});

test('lomakkeen kuvapankki on valinnainen ja vain Drive-kansio kelpaa', () => {
  assert.equal(parseOptions({}).imageBank, null);
  assert.equal(parseOptions({ imageBank: BANK }).imageBank, BANK);
  assert.throws(() => parseOptions({ imageBank: 'https://example.com/' }), OptionsError);
});

test('kansionäkymästä luetaan tiedostot ja alikansiot', () => {
  const list = IB.parseEmbeddedView(DRIVE.fJoulu00001 + DRIVE[ROOT]);
  assert.equal(list.length, 7);
  assert.deepEqual(list[1], { id: 'img00000003', name: 'kuusi & kalastaja.JPG', folder: false });
  assert.equal(list.find((x) => x.name === 'Joulu').folder, true);
});

test('teeman sanat löytyvät taivutettuina ja yhdyssanoista', () => {
  assert.ok(IB.wordMatch('joulun', 'joulu'));
  assert.ok(IB.wordMatch('joulu', 'joululahjat'));
  assert.ok(IB.wordMatch('lahjaideat', 'lahjaidea'));
  assert.ok(!IB.wordMatch('joulu', 'kesä'));
  assert.equal(IB.themeScore(['joulun', 'lahjat'], ['Joulu', 'joululahjat_lohi.jpg']), 2);
});

test('teemaan sopivat kuvat valitaan alikansioista, sivuston kuvia ei käytetä', async () => {
  const { fetch } = fakeDrive(DRIVE);
  const { images, report } = await IB.applyImageBank({ bankUrl: BANK, theme: 'Joulun lahjat', siteImages: site, fetch, apiKey: '' });
  assert.equal(report.found, 6, 'pdf ei ole kuva');
  assert.equal(report.status, 'ok', report.note);
  assert.equal(images.length, 3);
  assert.equal(report.fromSite, 0);
  assert.equal(images[0].src, 'https://lh3.googleusercontent.com/d/img00000002=w1600', 'eniten osumia ensin');
  assert.equal(images[0].alt, 'Joulu / joululahjat lohi');
  assert.ok(images.every((i) => i.source === 'kuvapankki'));
});

test('ilman teemaa käytetään kaikkia pankin kuvia', async () => {
  const { fetch } = fakeDrive(DRIVE);
  const { images, report } = await IB.applyImageBank({ bankUrl: BANK, theme: '', siteImages: site, fetch, apiKey: '' });
  assert.equal(images.length, 6);
  assert.equal(report.status, 'ok');
});

test('liian vähän teemaan sopivia kuvia: täydennetään sivuston kuvilla ja varoitetaan', async () => {
  const { fetch } = fakeDrive(DRIVE);
  const { images, report } = await IB.applyImageBank({ bankUrl: BANK, theme: 'perhokalastus kesällä', siteImages: site, fetch, apiKey: '' });
  assert.equal(report.used, 2);
  assert.equal(report.fromSite, 2);
  assert.equal(report.status, 'warn');
  assert.match(report.note, /Täydennettiin sivuston kuvilla \(2\)/);
  assert.deepEqual(images.map((i) => i.src).slice(2), site.map((s) => s.src));
});

test('kansiota ei voi lukea: sivuston kuvat ja virhe tarkistuksiin', async () => {
  const { fetch } = fakeDrive({});
  const { images, report } = await IB.applyImageBank({ bankUrl: BANK, theme: 'joulu', siteImages: site, fetch, apiKey: '' });
  assert.equal(report.status, 'bad');
  assert.match(report.note, /Kaikki, joilla on linkki/);
  assert.deepEqual(images, site);
  assert.deepEqual(IB.checkImageBank(report)[0].area, 'Kuvapankki');
});

test('Drive-rajapinta (GOOGLE_API_KEY): kuvat ja koot mimetyypin mukaan', async () => {
  const fetch = async (u) => {
    const q = new URL(u).searchParams.get('q');
    const files = q.includes(ROOT)
      ? [
          { id: 'fJoulu00001', name: 'Joulu', mimeType: 'application/vnd.google-apps.folder' },
          { id: 'doc00000001', name: 'ohje', mimeType: 'application/pdf' },
        ]
      : [{ id: 'img00000002', name: 'lohi', mimeType: 'image/jpeg', imageMediaMetadata: { width: 3000, height: 2000 } }];
    return { ok: true, status: 200, json: async () => ({ files }) };
  };
  const { images, report } = await IB.applyImageBank({ bankUrl: BANK, theme: 'joulu', siteImages: site, fetch, apiKey: 'k' });
  assert.equal(report.matched, 1);
  assert.equal(images[0].width, 3000);
  assert.equal(images[0].alt, 'Joulu / lohi');
});

test('kampanja käyttää kuvapankin kuvia mainoksissa ja kertoo sen tarkistuksissa', { timeout: 60_000 }, async (t) => {
  const { FileStore } = require('../lib/store');
  const { createPipeline } = require('../lib/pipeline');
  const { fakeClaude, approveAll } = require('./helpers');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new FileStore(dir);
  await store.init();
  const url = 'https://a.fi/';
  const collectProfile = async () => ({
    url,
    title: 'Puuverstas',
    siteName: 'Puuverstas',
    description: '',
    lang: 'fi',
    images: site,
    ogImage: null,
    logo: null,
    nav: [],
    headings: [{ level: 1, text: 'Puuverstas' }],
    text: 'Puuverstas',
    brand: { primary: '#2E7D5B', primaryDeep: '#2E7D5B', onPrimary: '#FFFFFF', dark: '#111111', light: '#F5F5F5', text: '#1D1D1F', fontHeading: 'Arial', fontBody: 'Arial' },
  });
  const rendered = [];
  const pipeline = createPipeline({
    store,
    claude: fakeClaude('https://a.fi'),
    dalton: null,
    collectProfile,
    renderCreative: async (ad) => (rendered.push(ad.imageUrl), Buffer.from('png')),
    renderEmail: async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') }),
    imageBankFetch: fakeDrive(DRIVE).fetch,
    imageBankApiKey: '',
  });
  const c = await approveAll(pipeline, pipeline.start({ url, theme: 'joulu', goal: 'liikenne', channels: ['facebook'], imageBank: BANK }));
  assert.equal(c.status, 'done', c.error);
  assert.equal(c.imageBank, BANK);
  assert.ok(c.profile.images.every((i) => i.source === 'kuvapankki'));
  assert.ok(rendered.length && rendered.every((u) => u.startsWith('https://lh3.googleusercontent.com/d/')), 'mainokset pankin kuvilla');
  assert.equal(c.checks.imageBank[0].status, 'ok');
  assert.match(c.steps.profiili.note, /kuvapankista/);
});
