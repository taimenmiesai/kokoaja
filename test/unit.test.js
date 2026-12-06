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
  assert.equal(r['Kuvan otsikko enintään 7 sanaa'], 'bad');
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

test('Brevo-kirje: Brevon merkinnät, ei skriptejä ja tarkistukset läpi', async () => {
  const { buildBrevoEmail, buildBrevoText, brevoApiPreview } = require('../lib/brevo');
  const origin = 'https://puu.fi';
  const e = await fakeClaude(origin).generate({ system: 'Olet Stefu', schema: require('../lib/agents').emailSchema });
  const email = {
    ...e,
    heroUrl: 'https://puu.fi/k.jpg',
    heroLink: origin + '/mallisto?utm_campaign=c',
    ctaLink: origin + '/mallisto?utm_campaign=c',
    picks: e.picks.map((n) => ({ ...n, imageUrl: 'https://puu.fi/k.jpg', link: n.url + '?utm_campaign=c' })),
    paragraphs: ['Teksti <script>alert(1)</script>'],
  };
  const settings = { brandName: 'Puu', homeUrl: origin + '/?utm_campaign=c', domain: 'puu.fi', nav: [{ text: 'Mallisto', href: origin + '/mallisto' }], brand: brandFromStyles({ themeColor: '#2E7D5B' }) };
  const html = buildBrevoEmail(email, settings);
  assert.doesNotMatch(html, /<script>/);
  for (const tag of ['{{ mirror }}', '{{ unsubscribe }}', '{{ update_profile }}', 'contact.FIRSTNAME']) assert.ok(html.includes(tag), tag);
  assert.doesNotMatch(html, /--unsubscribe_link--|CUSTOBAR_/);
  const bad = checkEmail(email, html, { origin, platform: 'brevo' }).filter((c) => c.status === 'bad');
  assert.deepEqual(bad, []);
  assert.match(buildBrevoText(email, settings), /\{\{ unsubscribe \}\}/);
  const api = brevoApiPreview(email, { brandName: 'Puu', sendAt: '2030-03-03T08:00:00.000Z', campaignName: 'Puu · tammi' });
  assert.equal(api.scheduledAt, '2030-03-03T08:00:00.000Z');
  assert.equal(api.subject, email.subject);
});

test('Google: merkkirajat, oma kohdesivu ja API-esikatselu', async () => {
  const { processGoogle, checkGoogle, googleApiPreview } = require('../lib/google');
  const origin = 'https://puu.fi';
  const g = await fakeClaude(origin).generate({ system: 'Olet Larry', schema: require('../lib/agents').googleSchema });
  g.search.adGroups[0].headlines.push('Tämä otsikko on aivan liian pitkä Googlelle');
  const own = (u) => (String(u).startsWith(origin) ? u : origin + '/');
  const p = processGoogle(g, { channels: ['google_haku', 'google_display'], ownUrl: own, origin, campaignSlug: 'puu-2030', pickImage: () => 'https://puu.fi/k.jpg', displayFormats: ['display', 'display_square'] });
  assert.equal(p.search.sitelinks[1].url, origin + '/', 'vieras sivustolinkki korvataan');
  assert.match(p.search.adGroups[0].finalUrl, /utm_source=google&utm_medium=cpc&utm_campaign=puu-2030/);
  assert.deepEqual(p.display.ads[0].assets, { display: 'display-1-display.png', display_square: 'display-1-display_square.png' });
  const r = checkGoogle(p, { origin, focusKeyword: 'tammipöytä' });
  assert.ok(r.some((i) => i.status === 'bad' && /30 merkkiä/.test(i.check)));
  assert.ok(r.find((i) => i.area === 'Mittaus').status === 'ok');
  const api = googleApiPreview(p, { schedule: { start: '2030-03-02T07:00:00.000Z', end: null } });
  assert.equal(api.length, 2);
  assert.ok(api.every((x) => x.campaign.status === 'PAUSED'));
  assert.equal(api[0].campaign.start_date, '2030-03-02');
  // Pelkkä haku: Display jää pois.
  const only = processGoogle(g, { channels: ['google_haku'], ownUrl: own, origin, campaignSlug: 's', pickImage: () => '', displayFormats: [] });
  assert.equal(only.display, undefined);
});

test('valinnat: kuvakoot ja uutiskirjepohjat', () => {
  const { parseOptions, OptionsError } = require('../lib/options');
  const now = new Date('2030-03-01T10:00:00Z');
  let o = parseOptions({ channels: ['facebook', 'google_display', 'uutiskirje'] }, now);
  assert.deepEqual(o.sizes, ['facebook', 'display', 'display_square']);
  assert.deepEqual(o.templates, ['custobar']);
  assert.equal(o.video, undefined, 'videota ei enää tehdä');
  o = parseOptions({ channels: ['instagram', 'uutiskirje'], sizes: ['story', 'facebook'], templates: ['brevo', 'custobar'] }, now);
  assert.deepEqual(o.sizes, ['story'], 'valitsemattoman kanavan koko jätetään pois');
  assert.deepEqual(o.templates, ['custobar', 'brevo']);
  assert.deepEqual(parseOptions({ channels: ['instagram'], sizes: [] }, now).sizes, [], 'kuvakokoja ei ole pakko valita');
  assert.throws(() => parseOptions({ channels: ['uutiskirje'], templates: [] }, now), /vähintään yksi pohja/);
  o = parseOptions({ channels: ['google_display', 'uutiskirje'], sizes: ['banner_300x250', 'newsletter_hero'] }, now);
  assert.deepEqual(o.sizes, ['banner_300x250', 'newsletter_hero']);
  assert.deepEqual(parseOptions({ channels: ['google_display', 'uutiskirje'], sizes: ['newsletter_hero'] }, now).sizes, ['newsletter_hero'], 'Display ilman kokoja: vain tekstit');
  assert.deepEqual(parseOptions({ channels: ['uutiskirje'], sizes: [] }, now).sizes, [], 'kirjeen pääkuva on valinnainen');
  assert.deepEqual(parseOptions({ channels: ['google_haku'] }, now).sizes, [], 'haku ei tarvitse kuvia');
});

test('mainoskuvat noudattavat bannerien asetteluohjetta', () => {
  const { creativeHtml, SIZES } = require('../lib/creative');
  const ad = { kicker: 'Uutuus', headline: 'Tammipöytä omaan keittiöön', sub: 'Tehty käsin Tampereella.', callToAction: 'Tutustu', imageUrl: 'https://a.fi/k.jpg', imageAlt: 'Pöytä', story: { headline: 'Mikä pöytä?', sub: 's', teaser: 't' } };
  const ctx = { brand: { primary: '#2E7D5B', primaryDeep: '#225E44', onPrimary: '#fff', dark: '#111', light: '#F5F5F0', text: '#222', fontHeading: 'Inter', fontBody: 'Inter' }, brandName: 'Puuverstas', logo: 'https://a.fi/logo.png', domain: 'a.fi' };
  const order = (html, ...marks) => marks.map((m) => html.indexOf(m, html.indexOf('<body'))).every((i, n, a) => i >= 0 && (n === 0 || i > a[n - 1]));
  for (const f of Object.keys(SIZES).filter((k) => k.startsWith('banner_'))) {
    const html = creativeHtml(ad, f, ctx);
    const [w, h] = SIZES[f];
    assert.ok(html.includes('bn-cta'), `${f}: CTA puuttuu`);
    assert.ok(!html.includes('Uutuus'), `${f}: yläotsikko ei kuulu banneriin`);
    assert.ok(!/data-min="([0-9]|1[01])"/.test(html), `${f}: fontti liian pieni`);
    if (h <= 60) continue;
    const brand = 'class="cr-brand';
    if (w / h >= 3) assert.ok(order(html, brand, 'cr-head', 'bn-cta'), `${f}: vaaka logo → otsikko → CTA`);
    else if (h / w >= 1.8) assert.ok(order(html, brand, 'cr-head', 'cr-img', 'bn-cta'), `${f}: pysty logo → otsikko → kuva → CTA`);
    else assert.ok(order(html, brand, 'cr-img', 'cr-head', 'bn-cta'), `${f}: neliö logo → kuva ja otsikko → CTA`);
    if (!html.includes('bn-photo')) assert.ok(html.includes('bn-frame'), `${f}: vaalea pohja tarvitsee kehyksen`);
  }
  for (const f of ['facebook', 'instagram', 'instagram_square', 'display_square']) {
    const html = creativeHtml(ad, f, ctx);
    assert.ok(order(html, 'cr-brand cr-plate', 'cr-head'), `${f}: logo ennen otsikkoa`);
    const body = html.slice(html.indexOf('<body'));
    assert.ok(!body.includes('Uutuus') && !body.includes('bn-cta'), `${f}: ei yläotsikkoa eikä painiketta`);
  }
  assert.ok(creativeHtml(ad, 'story', ctx).includes('Uutuus'));
});

test('kuvan otsikon ja bannerin CTA:n pituus tarkistetaan', () => {
  const { headlineStatus } = require('../lib/checks');
  assert.equal(headlineStatus('Yksi kaksi kolme neljä viisi kuusi seitsemän'), 'ok');
  assert.equal(headlineStatus('Yksi kaksi kolme neljä viisi kuusi seitsemän kahdeksan'), 'warn');
  const { checkGoogle } = require('../lib/google');
  const r = checkGoogle({ display: { ads: [{ angle: 'a', shortHeadlines: [], longHeadline: '', descriptions: [], businessName: 'x', landingUrl: 'https://a.fi/', finalUrl: 'https://a.fi/?utm_campaign=c', imageAlt: 'Kuvaava teksti', headline: 'Lyhyt otsikko', callToAction: 'Lue lisää ja tilaa heti' }] } }, { origin: 'https://a.fi' });
  const by = Object.fromEntries(r.map((c) => [c.check, c.status]));
  assert.equal(by['Bannerin otsikko enintään 7 sanaa'], 'ok');
  assert.equal(by['Bannerin CTA 1–2 sanaa'], 'warn');
});

test('logon versio ja laatta valitaan taustan mukaan, minimikoko bannereissa', () => {
  const { logoChoice, creativeHtml, SIZES } = require('../lib/creative');
  const dark = { logo: 'tumma.png' };
  const both = { logo: 'tumma.png', logoOnDark: 'valkoinen.png' };
  const lightOnly = { logo: 'valkoinen.png', logoTone: 'light' };
  // Vain tumma logo: tummalla pohjalla ja kuvan päällä vaalea laatta
  assert.deepEqual(logoChoice(dark, 'light'), { src: 'tumma.png', plate: null });
  assert.deepEqual(logoChoice(dark, 'dark'), { src: 'tumma.png', plate: 'light' });
  assert.deepEqual(logoChoice(dark, 'photo'), { src: 'tumma.png', plate: 'light' });
  // Molemmat versiot: tummalla pohjalla valkoinen ilman laattaa
  assert.deepEqual(logoChoice(both, 'dark'), { src: 'valkoinen.png', plate: null });
  assert.deepEqual(logoChoice(both, 'light'), { src: 'tumma.png', plate: null });
  // Vain vaalea logo: vaalealla pohjalla ja kuvan päällä tumma laatta
  assert.deepEqual(logoChoice(lightOnly, 'light'), { src: 'valkoinen.png', plate: 'dark' });
  assert.deepEqual(logoChoice(lightOnly, 'dark'), { src: 'valkoinen.png', plate: null });
  assert.deepEqual(logoChoice({ logoOnDark: 'valkoinen.png' }, 'photo'), { src: 'valkoinen.png', plate: 'dark' });

  const ad = { headline: 'Otsikko', sub: 's', callToAction: 'Osta', imageUrl: 'k.jpg', imageAlt: '' };
  const ctx = { brand: { primary: '#2E7D5B', primaryDeep: '#225E44', onPrimary: '#fff', dark: '#111', light: '#F5F5F0', text: '#222', fontHeading: 'Inter', fontBody: 'Inter' }, brandName: 'B', domain: 'a.fi', ...both };
  const fb = creativeHtml(ad, 'facebook', ctx);
  assert.ok(fb.includes('src="valkoinen.png"'), 'FB:n tummalla pohjalla valkoinen logo');
  assert.ok(creativeHtml(ad, 'instagram_square', ctx).includes('src="tumma.png"'), 'kuvan päällä tumma logo laatalla');
  for (const f of Object.keys(SIZES).filter((k) => k.startsWith('banner_') && k !== 'banner_320x50')) {
    const [w, h] = SIZES[f];
    const html = creativeHtml(ad, f, ctx);
    const m = html.match(/class="cr-brand[^"]*" style="height:(\d+)px;[^"]*padding:(\d+)px/);
    assert.ok(m, f);
    const inner = Number(m[1]) - 2 * Number(m[2]);
    assert.ok(inner >= Math.max(28, Math.round(Math.min(w, h) * 0.16)), `${f}: logo ${inner}px liian pieni`);
  }
});

test('luonnos: tuote- ja arvostelumainoksen valinnat kopioidaan oletuksiksi', () => {
  const { newDraft, applyDraftEdits } = require('../lib/draft');
  const now = new Date('2026-12-06T10:00:00Z');
  const tuote = { id: 't1', kind: 'tuote', url: 'https://kauppa.example/products/kela', brandKey: 'Happy Angler', title: 'Kela', status: 'done', approved: { tuote: true }, product: { name: 'Kela', price: 10, customText: 'Joulutarjous', showRating: false, noImage: true, image: null, background: 'asset:t1/tausta-1.jpg' }, channels: ['facebook'], schedule: { start: '2027-01-05T07:00:00.000Z', end: null, emailSendAt: '2027-01-05T07:00:00.000Z' } };
  const d = newDraft(tuote, now);
  assert.equal(d.status, 'draft');
  assert.equal(d.draft.kind, 'tuote');
  assert.equal(d.draft.brand, 'Happy Angler');
  assert.equal(d.draft.start, '2027-01-05T09:00', 'tuleva aikataulu säilyy');
  assert.deepEqual(d.draft.prefill.product, { customText: 'Joulutarjous', showRating: false, noImage: true, background: 'asset:t1/tausta-1.jpg' });
  const toCampaign = applyDraftEdits(d, { ...d.draft, kind: '' });
  assert.equal(toCampaign.draft.prefill.product, undefined, 'tyypin vaihto pudottaa tuotevalinnat');
  const arv = { id: 'a1', kind: 'arvostelu', reviewType: 'tuote', url: 'https://kauppa.example/p', status: 'done', approved: { arvostelu: true }, reviewAd: { selected: [{ id: 'r1', quote: 'Hyvä', quoteShort: 'Hyvä', body: 'x' }], showRating: true, image: 'https://kauppa.example/k.jpg' } };
  const r = newDraft(arv, now);
  assert.equal(r.draft.reviewType, 'tuote');
  assert.deepEqual(r.draft.prefill.reviews.selected, [{ id: 'r1', quote: 'Hyvä', quoteShort: 'Hyvä' }]);
  assert.equal(newDraft(r, now).draft.prefill.reviews.selected[0].id, 'r1', 'luonnoksen voi monistaa');
});
