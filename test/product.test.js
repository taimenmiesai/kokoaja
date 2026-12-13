'use strict';

// Tuotemainos: tuotetietojen jäsennys, muokkaukset ja koko ketju paikallista tuotesivua vasten.

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const P = require('../lib/product');
const { creativeHtml } = require('../lib/creative');
const BS = require('../lib/brandSettings');

test('hinnat: jäsennys, muotoilu ja alennusprosentti', () => {
  assert.equal(P.parsePrice('79,60 €'), 79.6);
  assert.equal(P.parsePrice('1 299,90 €'), 1299.9);
  assert.equal(P.parsePrice('€19.99'), 19.99);
  assert.equal(P.parsePrice('1.299,00'), 1299);
  assert.equal(P.parsePrice('2,000.50'), 2000.5);
  assert.equal(P.parsePrice('ei hintaa'), null);
  assert.equal(P.parsePrice(0), null);
  assert.equal(P.formatPrice(79.6), '79,60 €');
  assert.equal(P.formatPrice(199), '199 €');
  assert.equal(P.discountPct(79.6, 199), 60);
  assert.equal(P.discountPct(79.9, 199), 59, 'pyöristetään alaspäin');
  assert.equal(P.discountPct(100, 100), null);
  assert.equal(P.discountPct(100, null), null);
});

test('Shopify: hinta ja vertailuhinta senteissä, valittu muunnelma osoitteesta', () => {
  const raw = {
    shopify: {
      title: 'Kela',
      vendor: 'Westin',
      price: 7960,
      compareAt: 19900,
      featured: 'https://k.fi/a.jpg',
      images: ['https://k.fi/a.jpg', 'https://k.fi/b.jpg'],
      variants: [
        { id: '1', title: 'Left', price: 7960, compareAt: 19900, available: true, image: null },
        { id: '2', title: 'Right', price: 8960, compareAt: null, available: false, image: 'https://k.fi/c.jpg' },
      ],
    },
    meta: { title: 'Kela | Kauppa' },
  };
  const a = P.parseProduct(raw, { url: 'https://k.fi/products/kela' });
  assert.deepEqual([a.name, a.price, a.oldPrice, a.discountPct, a.source, a.image, a.brand], ['Kela', 79.6, 199, 60, 'shopify', 'https://k.fi/a.jpg', 'Westin']);
  const b = P.parseProduct(raw, { url: 'https://k.fi/products/kela?variant=2' });
  assert.deepEqual([b.price, b.oldPrice, b.image, b.availability], [89.6, null, 'https://k.fi/c.jpg', 'OutOfStock']);
});

test('JSON-LD: tuoteryhmä, yliviivattu hinta, arvostelut ja sivun varahinnat', () => {
  const ld = {
    '@type': 'Product',
    name: 'Vapa',
    image: [{ url: 'https://k.fi/v.jpg' }],
    offers: { '@type': 'Offer', price: '49.90', priceCurrency: 'EUR', priceSpecification: [{ '@type': 'UnitPriceSpecification', priceType: 'https://schema.org/StrikethroughPrice', price: 69.9 }] },
    aggregateRating: { ratingValue: 9, bestRating: 10, reviewCount: 12 },
    review: [{ reviewRating: { ratingValue: 4 }, author: { name: 'Liisa' }, reviewBody: 'Hyvä vapa.' }],
  };
  const p = P.parseProduct({ ld: [ld] }, { url: 'https://k.fi/vapa' });
  assert.deepEqual([p.price, p.oldPrice, p.discountPct, p.source], [49.9, 69.9, 28, 'jsonld']);
  assert.deepEqual(p.rating, { value: 4.5, count: 12 });
  assert.equal(p.showRating, true);
  assert.equal(p.reviews[0].author, 'Liisa');

  // Ilman rakenteisia tietoja: sivun hinta, yliviivattu hinta ja Judge.me-tähdet.
  const d = P.parseProduct({ meta: { title: 'Siima' }, dom: { prices: [{ text: '9,90 €' }], strike: ['14,90 €'], rating: { value: 0, count: 0 } } }, { url: 'https://k.fi/siima' });
  assert.deepEqual([d.name, d.price, d.oldPrice, d.source, d.rating], ['Siima', 9.9, 14.9, 'sivu', null]);
  assert.ok(d.notes.some((n) => /yliviivatusta/.test(n)));

  const none = P.parseProduct({}, { url: 'https://k.fi/x' });
  assert.equal(none.price, null);
  assert.ok(none.notes.some((n) => /Hintaa ei löytynyt/.test(n)));
});

test('hintahistoria: 30 päivän alin hinta vertailuhinnaksi', () => {
  assert.equal(P.parseDate('13.11.2026'), '2026-11-13');
  assert.equal(P.parseDate('2026-1-5'), '2026-01-05');
  assert.equal(P.parseDate('5.13.2026'), null);
  const rows = P.parseHistory([{ date: '13.11.2026', price: '3,20 €' }, { date: '07.11.2026', price: '7,11 €' }, { date: 'x', price: '1 €' }]);
  assert.deepEqual(rows, [{ date: '2026-11-07', price: 7.11 }, { date: '2026-11-13', price: 3.2 }]);
  // Happy Anglerin esimerkki: sivulla 7,99 € yliviivattuna, historian alin ennen alennusta 7,11 €.
  const raw = { meta: { title: 'Cullshad', amount: '3.20', currency: 'EUR' }, dom: { strike: ['7,99 €'], history: [{ date: '13.11.2026', price: '3,20 €' }, { date: '07.11.2026', price: '7,11 €' }] } };
  const p = P.parseProduct(raw, { url: 'https://k.fi/products/cullshad' });
  assert.deepEqual([p.price, p.oldPrice, p.originalOldPrice, p.discountPct, p.priceHistory.lowest30], [3.2, 7.11, 7.99, 54, 7.11]);
  assert.ok(p.notes.some((n) => /hintahistorian 30 päivän alimpaan/.test(n)));
  // Tuote on ollut halvempi 30 päivän aikana: alennusta ei näytetä.
  const low = P.parseProduct({ meta: { title: 'X', amount: '5' }, dom: { strike: ['9 €'], history: [{ date: '01.11.2026', price: '4 €' }, { date: '10.11.2026', price: '5 €' }] } });
  assert.deepEqual([low.oldPrice, low.originalOldPrice, low.discountPct], [null, 9, null]);
  // Vain nykyinen hinta historiassa: vertailuhinta jää sivun mukaiseksi.
  const only = P.parseProduct({ meta: { title: 'X', amount: '5' }, dom: { strike: ['9 €'], history: [{ date: '10.11.2026', price: '5 €' }] } });
  assert.deepEqual([only.oldPrice, only.priceHistory.lowest30], [9, null]);
  // Ilman sivun normaalihintaa alennusta ei keksitä.
  const none = P.parseProduct({ meta: { title: 'X', amount: '5' }, dom: { history: [{ date: '01.11.2026', price: '9 €' }, { date: '10.11.2026', price: '5 €' }] } });
  assert.equal(none.oldPrice, null);
});

test('tarkistusvaiheen muokkaukset tarkistetaan', () => {
  const base = { name: 'Kela', price: 79.6, oldPrice: 199, images: ['https://k.fi/a.jpg'], image: 'https://k.fi/a.jpg', rating: { value: 4.4, count: 5 }, uploadedBackgrounds: ['asset:x/tausta-1.jpg'] };
  const e = P.applyEdits(base, { name: ' Uusi  kela ', price: '69,90', oldPrice: '', customText: 'Joulutarjous', image: 'https://evil.example/x.jpg', background: 'asset:x/tausta-1.jpg', showRating: false }, { images: [] });
  assert.deepEqual([e.name, e.price, e.oldPrice, e.discountPct, e.customText, e.image, e.background, e.showRating], ['Uusi kela', 69.9, null, null, 'Joulutarjous', 'https://k.fi/a.jpg', 'asset:x/tausta-1.jpg', false]);
  assert.equal(P.applyEdits(base, { background: 'https://evil.example/bg.jpg' }).background, null, 'vain tarjotut kuvat kelpaavat');
  assert.throws(() => P.applyEdits(base, { price: '' }), /hinta/);
  const none = P.applyEdits({ ...base, image: 'https://kauppa.example/a.jpg' }, { image: '' });
  assert.equal(none.image, null, 'tuotekuvan voi jättää pois');
  assert.equal(none.noImage, true);
  assert.throws(() => P.applyEdits(base, { price: '200', oldPrice: '199' }), /Normaalihinnan/);
  assert.throws(() => P.applyEdits(base, { name: ' ' }), /nimi/);
});

test('tuotepohja: hinnat, alennusmerkki, tähdet, taustakuva ja Tarjous-väri', () => {
  const brand = BS.applyToBrand(
    { primary: '#2E7D5B', primaryDeep: '#2E7D5B', onPrimary: '#FFFFFF', dark: '#111111', light: '#F5F5F5', text: '#222222', fontHeading: 'Arial', fontBody: 'Arial' },
    { colors: {}, extraColors: [{ hex: '#0055AA', role: 'offer' }] }
  );
  assert.equal(brand.offer, '#0055AA');
  const ctx = { brand, brandName: 'Kauppa', logo: null, domain: 'k.fi' };
  const ad = { headline: 'x', sub: 'Oma teksti', kicker: 'Tarjous', callToAction: 'Osta nyt', story: { headline: '', sub: '' }, imageUrl: 'https://k.fi/a.jpg', bgUrl: 'https://k.fi/bg.jpg', product: { name: 'Kela <b>', priceText: '79,60 €', oldPriceText: '199 €', discountPct: 59, rating: { value: 4.4, count: 5 } } };
  for (const f of ['facebook', 'instagram', 'instagram_square', 'story', 'banner_300x250', 'banner_728x90', 'banner_970x250', 'banner_300x600', 'banner_160x600', 'banner_320x50']) {
    const full = creativeHtml(ad, f, ctx);
    const html = full.split('<body>')[1];
    assert.match(html, /79,60/, f);
    assert.match(html, /<s class="pr-old"[^>]*>199/, f);
    assert.match(html, /Kela &lt;b&gt;/, `${f}: nimi suojattu`);
    assert.match(full, /--offer:#0055AA/, f);
    // Alennusprosentin tilalla kaupan säästömerkki (käyttäjä 12.12.).
    assert.doesNotMatch(html, /−59&nbsp;%/, f);
    if (!['banner_728x90', 'banner_320x50'].includes(f)) assert.match(html, /SÄÄSTÄ 119,40&nbsp;€!|SÄÄSTÄ 119,40 €!/, f);
    if (!['banner_728x90', 'banner_320x50'].includes(f)) assert.match(html, /pr-stars/, `${f}: tähdet`);
    assert.match(html, /class="pr-bg"/, f);
  }
  // Ilman alennusta ja taustaa: ei yliviivattua hintaa eikä merkkiä, hinta ilman laattaa.
  const plain = creativeHtml({ ...ad, bgUrl: null, product: { ...ad.product, oldPriceText: '', discountPct: null, rating: null } }, 'instagram', ctx).split('<body>')[1];
  assert.doesNotMatch(plain, /pr-old|pr-badge|pr-bg"|pr-stars"/);
  assert.match(plain, /pr-now plain/);
});

test('tuotemainos syntyy tuotesivulta: haku, tarkistus, yksi mainos ja tuotekuvat', { timeout: 180_000 }, async (t) => {
  const { FileStore } = require('../lib/store');
  const { createPipeline } = require('../lib/pipeline');
  const { collectProfile } = require('../lib/profile');
  const { renderCreative, renderEmail } = require('../lib/render');
  const { closeBrowser } = require('../lib/browser');
  const { serveSite, fakeClaude } = require('./helpers');
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const origin = url.slice(0, -1);
  const store = new FileStore(dir);
  await store.init();
  const claude = fakeClaude(origin);
  // Syväys korvataan testissä: palautetaan pieni PNG ja sen mitat.
  const cutCalls = [];
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const cutoutImage = async (data, type) => (cutCalls.push(type), { contentType: 'image/png', data: PNG, width: 300, height: 600 });
  const pipeline = createPipeline({ store, claude, collectProfile, renderCreative, renderEmail, cutoutImage, allowPrivate: true });
  const productUrl = origin + '/tuote.html';
  const started = pipeline.start({ kind: 'tuote', url: productUrl, channels: ['facebook', 'instagram', 'google_display', 'uutiskirje'], sizes: ['instagram', 'story', 'banner_300x250'], goal: 'liikenne' });
  let c = await (await started).done;

  assert.equal(c.status, 'review', c.error);
  assert.equal(c.review, 'tuote');
  assert.equal(claude.calls.length, 0, 'ei tekoälyä ennen tarkistusta');
  assert.deepEqual(c.channels, ['facebook', 'instagram', 'google_display'], 'ei uutiskirjettä');
  assert.equal(c.goal, 'myynti');
  assert.equal(c.landingUrl, productUrl);
  const p = c.product;
  assert.deepEqual([p.name, p.price, p.oldPrice, p.discountPct, p.source, p.brand], ['Westin W4 50 hyrräkela', 79.6, 199, 60, 'jsonld', 'Westin']);
  assert.deepEqual(p.rating, { value: 4.4, count: 190 });
  assert.match(p.image, /kuva1\.svg$/);
  assert.equal(p.reviews[0].title, 'Loistava kela');
  assert.deepEqual([p.reviews[0].score, p.reviews[0].body, p.reviews[0].lang, p.reviews[0].date, p.reviews[0].verified], [5, 'Pyörii kevyesti ja jarru toimii hyvin.', 'fi', '2026-11-02 10:00:00 UTC', true]);
  assert.equal(c.title, 'Westin W4 50 hyrräkela');
  assert.equal(p.quotes[0].quote, 'Pyörii kevyesti ja jarru toimii hyvin.');
  assert.equal(p.quoteId, p.quotes[0].id, 'paras lainaus oletuksena');

  // Virheellinen hinta hylätään heti, sitten hyväksytään korjattuna.
  const bad = await pipeline.review(c.id, { step: 'tuote', action: 'hyvaksy', product: { price: 'x' } });
  assert.equal(bad.status, 400);
  const r = await pipeline.review(c.id, { step: 'tuote', action: 'hyvaksy', product: { name: 'Westin W4 50', price: '79,60', oldPrice: '199', customText: 'Kevyt ja kestävä', image: p.image, background: origin + '/kuva2.svg' } });
  assert.ok(r.ok, r.error);
  assert.equal(r.needsClaude, true);
  c = await r.done;

  assert.equal(c.status, 'done', c.error);
  assert.equal(c.steps.strategia.status, 'skipped');
  assert.equal(c.steps.stefu.status, 'skipped');
  assert.equal(c.steps.dalton.status, 'skipped');
  assert.equal(claude.calls.length, 2, 'Zuckerberg ja Larry');
  assert.match(claude.prompts[0], /<tuote>[\s\S]*79,60[\s\S]*199[\s\S]*-60 %/);
  assert.match(claude.prompts[0], /4,4\/5 \(190 arvostelua\)/);
  assert.equal(c.meta.ads.length, 1);
  assert.equal(c.meta.adSets.length, 1);
  const ad = c.meta.ads[0];
  assert.equal(ad.product.name, 'Westin W4 50');
  assert.equal(ad.sub, 'Kevyt ja kestävä', 'oma teksti korvaa tukilauseen');
  assert.equal(ad.imageUrl, `asset:${c.id}/tuote-syvatty.png`, 'syvätty tuotekuva');
  assert.deepEqual([ad.cutout, ad.imageRatio, ad.labelPos], [true, 0.5, 'kuva']);
  assert.equal(cutCalls.length, 1, 'syväys kerran');
  assert.equal(ad.quote, undefined, 'oma teksti korvaa lainauksen');
  assert.match(ad.bgUrl, /kuva2\.svg$/);
  assert.ok(ad.landingUrl.startsWith(productUrl));
  assert.equal(c.google.display.ads.length, 1);
  assert.equal(c.google.display.ads[0].product.priceText, '79,60 €');
  for (const name of [ad.assets.instagram, ad.assets.story, c.google.display.ads[0].assets.banner_300x250]) {
    const a = await store.getAsset(c.id, name);
    assert.ok(a && a.data.length > 3000, name);
  }
  assert.deepEqual(p.priceHistory.lowest30, 199);
  assert.ok(c.checks.product.some((x) => x.status === 'ok' && /30 päivän/.test(x.check) && /hintahistoriasta/.test(x.note)));
  assert.ok(c.checks.product.some((x) => /Arvostelutähdet/.test(x.check)));

  // Monista luonnokseksi: valinnat tulevat uuden ajon oletuksiksi. Ilman kuvakokoja ja tuotekuvaa
  // mainoksista tehdään vain tekstit (kuvavalinnat eivät ole pakollisia).
  const { newDraft, cleanPrefill } = require('../lib/draft');
  const draft = newDraft(c);
  assert.equal(draft.draft.prefill.product.customText, 'Kevyt ja kestävä');
  const again = await (await pipeline.start({ kind: 'tuote', url: productUrl, channels: ['facebook'], sizes: [], goal: 'myynti', prefill: cleanPrefill(draft.draft.prefill), copiedFrom: draft.draftOf })).done;
  assert.equal(again.status, 'review', again.error);
  assert.equal(again.product.customText, 'Kevyt ja kestävä');
  assert.match(again.product.background, /kuva2\.svg$/);
  assert.equal(again.copiedFrom.id, c.id);
  const r2 = await pipeline.review(again.id, { step: 'tuote', action: 'hyvaksy', product: { image: '' } });
  assert.ok(r2.ok, r2.error);
  const done2 = await r2.done;
  assert.equal(done2.status, 'done', done2.error);
  assert.deepEqual(done2.meta.ads[0].assets, {}, 'ei kuvia ilman kuvakokoja');
  assert.ok(done2.meta.ads[0].links.facebook, 'linkki silti');
  assert.equal(done2.product.noImage, true);
});

test('vertailuhinnan tarkistus hintahistoriasta', () => {
  const { productChecks } = require('../lib/pipeline');
  const h = { rows: [{ date: '2026-11-07', price: 7.11 }, { date: '2026-11-13', price: 3.2 }], lowest30: 7.11, source: 'sivu' };
  const row = (p) => productChecks({ name: 'X', price: 3.2, currency: 'EUR', image: 'x', ...p }).find((r) => /30 päivän/.test(r.check));
  assert.equal(row({ oldPrice: 7.11, discountPct: 54, priceHistory: h }).status, 'ok');
  const bad = row({ oldPrice: 7.99, discountPct: 59, priceHistory: h });
  assert.equal(bad.status, 'bad');
  assert.match(bad.note, /7,11/);
  assert.match(bad.note, /07\.11\.2026/);
  assert.equal(row({ oldPrice: 7.99, discountPct: 59 }).status, 'warn');
  assert.match(row({ oldPrice: 7.99, discountPct: 59 }).note, /ei löytynyt hintahistoriaa/);
  assert.equal(row({ oldPrice: null }), undefined);
});

test('kaupan merkit tageista, tarkistusvaiheen valinnat ja brändin tähti- ja painikeasetukset', () => {
  assert.deepEqual(P.labelsFromTags(['label_fi_Arvostelumenestys!', 'label_en_Bestseller!', 'label_Bestseller!', 'kela']), ['Bestseller!', 'Arvostelumenestys!']);
  assert.deepEqual(P.labelsFromTags(undefined), []);
  const base = { name: 'Kela', price: 10, quotes: [{ id: 'r1', quote: 'Hyvä', name: 'Sami S.' }] };
  const e = P.applyEdits(base, { labelPos: 'tiedot', showLabels: false, quoteId: 'r1', cutout: false });
  assert.deepEqual([e.labelPos, e.showLabels, e.quoteId, e.cutout], ['tiedot', false, 'r1', false]);
  assert.equal(P.applyEdits(base, { quoteId: 'muu', labelPos: 'x' }).quoteId, '');
  assert.equal(P.applyEdits(base, { labelPos: 'x' }).labelPos, 'kuva');
  const { settings, errors } = BS.sanitize({ extraColors: [{ hex: '#FBBD08', role: 'stars' }, { hex: '#FF580D', role: 'label' }], buttonRadius: '4' });
  assert.deepEqual(errors, []);
  const b = BS.applyToBrand({ dark: '#111111' }, settings);
  assert.deepEqual([b.stars, b.label, b.onLabel, b.radius], ['#FBBD08', '#FF580D', '#FFFFFF', '4px']);
  assert.ok(BS.sanitize({ buttonRadius: '99' }).errors.length);
  assert.equal(BS.isEmpty({ buttonRadius: 0 }), false);
});

test('tuotemainoksen logo: vaakalogo storyyn ja vaalea sivuston logo ilman laattaa taustakuvalla', () => {
  const brand = { primary: '#E5A711', primaryDeep: '#E5A711', onPrimary: '#000000', dark: '#2A2B2A', light: '#F5F5F5', text: '#2A2B2A', fontHeading: 'Arial', fontBody: 'Arial' };
  const ad = { headline: 'x', sub: 'y', callToAction: 'Osta', story: { headline: '', sub: '' }, imageUrl: null, bgUrl: 'https://k.fi/bg.jpg', product: { name: 'Puku', priceText: '79,99 €' } };
  const body = (f, ctx, a = ad) => creativeHtml(a, f, ctx).split('<body>')[1];
  const wide = { brand, brandName: 'HA', domain: 'k.fi', logo: 'https://k.fi/main.png', logoTone: 'dark', logoOnDark: 'https://k.fi/white.png', logoWide: 'https://k.fi/wide.png', logoWideTone: 'dark', logoWideOnDark: 'https://k.fi/wide-white.png' };
  assert.match(body('story', wide), /wide-white\.png/, 'taustakuvalla valkoinen vaakalogo');
  assert.match(body('story', wide, { ...ad, bgUrl: null }), /k\.fi\/wide\.png/, 'ilman taustakuvaa tumma vaakalogo');
  assert.doesNotMatch(body('instagram', wide), /wide/, 'muut koot käyttävät kaksirivistä');
  const site = { brand, brandName: 'HA', domain: 'k.fi', logo: 'https://k.fi/site-white.png', logoTone: 'light' };
  assert.doesNotMatch(body('instagram', site), /cr-plate/, 'vaalea logo suoraan taustakuvan päälle');
  assert.match(body('instagram', site, { ...ad, bgUrl: null }), /cr-plate pl-dark/, 'vaalealla pohjalla tumma laatta');
});
