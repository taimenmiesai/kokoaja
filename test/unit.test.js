'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { addUtm, md, slug, plain } = require('../lib/util');
const { brandFromStyles, contrast, parseColor, cleanFont } = require('../lib/profile');
const { checkAd, checkEmail } = require('../lib/checks');
const { buildEmail, buildText } = require('../lib/email');
const { digest, createDalton } = require('../lib/dalton');
const { fakeClaude } = require('./helpers');

test('UTM lisätään vain oman sivuston linkkeihin', () => {
  const o = 'https://a.fi';
  assert.equal(addUtm('https://a.fi/x?b=1', o, { utm_source: 's', utm_campaign: 'c' }), 'https://a.fi/x?b=1&utm_source=s&utm_campaign=c');
  assert.equal(addUtm('https://b.fi/x', o, { utm_source: 's' }), 'https://b.fi/x');
  assert.equal(addUtm('ei osoite', o, { utm_source: 's' }), 'ei osoite');
});

test('markdown suojaa HTML:n ja hyväksyy vain https-linkit', () => {
  assert.equal(md('<b>x</b> **y**'), '&lt;b&gt;x&lt;/b&gt; <strong>y</strong>');
  assert.match(md('[a](https://a.fi/)'), /<a href="https:\/\/a.fi\/"/);
  assert.doesNotMatch(md('[a](javascript:alert(1))'), /<a /);
  assert.equal(plain('**a** [b](https://c.fi)'), 'a b (https://c.fi)');
  assert.equal(slug('Äänekosken Puu & Kivi Oy'), 'aanekosken-puu-kivi-oy');
});

test('brändivärit päätellään tyyleistä ja korostusväri riittää tekstiksi', () => {
  const b = brandFromStyles({
    themeColor: '#2E7D5B',
    bodyBg: 'rgb(250, 247, 242)',
    bodyColor: 'rgb(34, 34, 34)',
    headerBg: 'rgb(30, 43, 36)',
    buttons: [{ bg: 'rgb(46, 125, 91)', color: 'rgb(255, 255, 255)' }],
    links: ['rgb(46, 125, 91)'],
    accents: [],
    fontBody: 'Georgia, serif',
    fontHeading: '"Playfair Display", url(x), serif',
  });
  assert.equal(b.primary, '#2E7D5B');
  assert.equal(b.dark, '#1E2B24');
  assert.equal(b.light, '#FAF7F2');
  assert.ok(contrast(parseColor(b.primaryDeep), parseColor('#ffffff')) >= 4.5);
  assert.equal(b.fontHeading, '"Playfair Display", serif');
  assert.equal(cleanFont(''), 'Helvetica, Arial, sans-serif');
  // Ilman värikkäitä tyylejä käytetään oletusta.
  assert.equal(brandFromStyles({ bodyBg: '#fff', bodyColor: '#000' }).primary, '#1F6FEB');
});

test('mainoksen tarkistukset löytävät ongelmat', () => {
  const ad = {
    headline: 'Tämä otsikko on aivan liian pitkä ja raskas tähän mainoskuvaan',
    sub: 'x',
    imageAlt: 'Tammipöytä keittiössä',
    landingUrl: 'https://muu.fi/',
    facebook: { primaryText: 'Oletko etsinyt PARASTA pöytää!!', headline: 'Käsintehty tammipöytä Tampereen verstaalta suoraan kotiisi', description: '', cta: 'LEARN_MORE' },
    instagram: { caption: 'Pöytä', hashtags: ['a'] },
    story: { headline: 'x', sub: 'y' },
    links: { facebook: 'https://a.fi/?utm_campaign=c', instagram: 'https://a.fi/', story: 'https://a.fi/?utm_campaign=c' },
  };
  const r = Object.fromEntries(checkAd(ad, { origin: 'https://a.fi', focusKeyword: 'tammipöytä' }).map((c) => [c.check, c.status]));
  assert.equal(r['FB-otsikko enintään 40 merkkiä'], 'warn');
  assert.equal(r['Kuvan otsikko enintään ~6 sanaa'], 'bad');
  assert.equal(r['Ei henkilökohtaisiin ominaisuuksiin viittaavaa tekstiä'], 'bad');
  assert.equal(r['Ei näytöttömiä superlatiiveja'], 'warn');
  assert.equal(r['Kohdesivu on mainostajan omalla sivustolla'], 'bad');
  assert.equal(r['UTM-seuranta kaikissa linkeissä'], 'bad');
  assert.equal(r['Hashtageja 4–6'], 'warn');
});

test('uutiskirjeen HTML on Custobar-muotoinen ja läpäisee tarkistukset', () => {
  const origin = 'https://puu.fi';
  const k = fakeClaude(origin);
  return k.generate({ system: 'Olet Stefu', schema: require('../lib/agents').emailSchema }).then((e) => {
    const email = {
      ...e,
      heroUrl: 'https://puu.fi/k.jpg',
      heroLink: origin + '/mallisto?utm_campaign=c',
      ctaLink: origin + '/mallisto?utm_campaign=c',
      picks: e.picks.map((n) => ({ ...n, imageUrl: 'https://puu.fi/k.jpg', link: n.url + '?utm_campaign=c' })),
      paragraphs: ['Teksti <script>alert(1)</script>'],
    };
    const settings = { brandName: 'Puu', homeUrl: origin + '/?utm_campaign=c', domain: 'puu.fi', nav: [], brand: brandFromStyles({ themeColor: '#2E7D5B' }) };
    const html = buildEmail(email, settings);
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /data-generator-module-title="Product × 2"/);
    const r = checkEmail(email, html, { origin });
    const bad = r.filter((c) => c.status === 'bad');
    assert.deepEqual(bad, []);
    assert.match(buildText(email, settings), /--unsubscribe_link--/);
  });
});

test('Dalton kirjautuu uudelleen 401-vastauksen jälkeen ja tiivistää raportin', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/healthz')) return new Response('ok', { status: 200 });
    calls.push([url, init.headers.cookie || '']);
    if (url.endsWith('/api/login')) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'set-cookie': 'st_auth=abc; Path=/; HttpOnly' } });
    if (!init.headers.cookie) return new Response(JSON.stringify({ loginRequired: true }), { status: 401 });
    return new Response(
      JSON.stringify({
        id: 'r1',
        url: 'https://a.fi/',
        title: 'A',
        checkedAt: '2026-11-30T10:00:00Z',
        overall: { score: 82, grade: 'B', parts: [{ key: 'contrast', label: 'Kontrastit', points: 40, weight: 50 }] },
        contrast: { failingPairs: 2 },
        links: [],
        readability: { lix: 41 },
        seo: { seoScore: 70, geoScore: 60, checks: [{ id: 'x', group: 'seo', status: 'bad', label: 'Title', result: 'Puuttuu', why: 'pitkä' }, { id: 'y', status: 'ok', label: 'OK' }] },
        screenshot: 'data:image/jpeg;base64,AAAA',
        history: [{ id: 'r0', checkedAt: '2026-10-01T10:00:00Z', summary: { score: 75, grade: 'C' } }],
      }),
      { status: 200 }
    );
  };
  const d = createDalton({ baseUrl: 'https://dalton.test/', password: 'pw', fetchImpl });
  const report = await d.analyze('https://a.fi/');
  assert.deepEqual(calls.map((c) => c[0].replace('https://dalton.test', '')), ['/api/analyze', '/api/login', '/api/analyze']);
  assert.equal(calls[2][1], 'st_auth=abc');
  const g = digest(report, d.reportUrl(report.id));
  assert.equal(g.score, 82);
  assert.equal(g.reportUrl, 'https://dalton.test/?id=r1');
  assert.equal(g.seoIssues.length, 1);
  assert.equal(g.history[0].score, 75);
  assert.equal(g.screenshot, undefined);
  assert.equal(createDalton({}), null);
});

test('Dalton herätetään ensin ja käynnistyksen 502 yritetään uudelleen', async () => {
  const seen = [];
  let health = 0;
  let analyze = 0;
  const fetchImpl = async (url) => {
    seen.push(url.replace('https://d.test', ''));
    if (url.endsWith('/healthz')) {
      health++;
      if (health === 1) throw new Error('ECONNRESET');
      return new Response('', { status: health === 2 ? 502 : 200 });
    }
    analyze++;
    if (analyze === 1) return new Response('Bad Gateway', { status: 502 });
    return new Response(JSON.stringify({ id: 'r2' }), { status: 200 });
  };
  const sleeps = [];
  const d = createDalton({ baseUrl: 'https://d.test', fetchImpl, sleep: async (ms) => sleeps.push(ms) });
  assert.equal((await d.analyze('https://a.fi/')).id, 'r2');
  assert.deepEqual(seen, ['/healthz', '/healthz', '/healthz', '/api/analyze', '/api/analyze']);
  assert.equal(sleeps.length, 3);

  const dead = createDalton({ baseUrl: 'https://d.test', fetchImpl: async () => new Response('', { status: 502 }), sleep: async () => {} });
  await assert.rejects(dead.analyze('https://a.fi/'), /ei herännyt/);
});

test('aikataulu: Suomen aika, oletukset ja tarkistukset', () => {
  const o = require('../lib/options');
  assert.equal(o.helsinkiToIso('2026-12-07T09:00'), '2026-12-07T07:00:00.000Z');
  assert.equal(o.helsinkiToIso('2026-07-07T09:00'), '2026-07-07T06:00:00.000Z', 'kesäaika');
  assert.equal(o.helsinkiToIso('2026-02-31T09:00'), null);
  assert.equal(o.helsinkiToIso('7.12.2026'), null);
  assert.equal(o.isoToHelsinki('2026-12-07T07:00:00.000Z'), '2026-12-07T09:00');
  assert.equal(o.formatFi('2026-12-07T07:00:00.000Z'), 'ma 7.12.2026 klo 9.00');
  // Perjantaina oletusalku on maanantai klo 9.
  assert.deepEqual(o.defaultSchedule(new Date('2026-12-04T10:00:00Z')), {
    start: '2026-12-07T07:00:00.000Z',
    end: '2026-12-21T07:00:00.000Z',
    emailSendAt: '2026-12-07T07:00:00.000Z',
  });
  const checks = o.checkSchedule({ start: '2026-12-01T07:00:00.000Z', end: '2026-12-02T07:00:00.000Z', emailSendAt: '2026-12-05T07:00:00.000Z' }, { createdAt: '2026-12-02T06:00:00.000Z' });
  assert.deepEqual(checks.map((c) => c.status), ['warn', 'warn', 'warn']);
  assert.equal(o.channelsOf({}).length, 3, 'vanhoissa kampanjoissa kaikki kanavat');
});
