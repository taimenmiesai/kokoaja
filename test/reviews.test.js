'use strict';

// Arvostelumainos: suodatus, nimimerkki, sanatarkka lainaus, kuvapohjat ja koko ketju
// paikallista sivua vasten (yritys- ja tuotearvostelut).

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const R = require('../lib/reviews');
const { creativeHtml } = require('../lib/creative');

const NOW = new Date('2026-12-06T10:00:00Z');

test('nimimerkki lyhennetään: etunimi ja sukunimen alkukirjain', () => {
  assert.equal(R.shortName('Matti Meikäläinen'), 'Matti M.');
  assert.equal(R.shortName('Risto L.'), 'Risto L.');
  assert.equal(R.shortName('Kalamies'), 'Kalamies');
  assert.equal(R.shortName('Anna-Liisa von Ödman'), 'Anna-Liisa Ö.');
  assert.equal(R.shortName('matti@posti.fi'), 'Asiakas');
  assert.equal(R.shortName(''), 'Asiakas');
});

test('lainausehdotus: kokonaiset lauseet, kritiikki ei jää pois huomaamatta', () => {
  const short = 'Suosittelen kaikille kalastajille!';
  assert.deepEqual(R.suggestQuote(short, 90), { quote: short, cut: false, dropped: '' });
  const t = 'Nopea toimitus plussaa. Miinuksena, että mainostettua oheistuotetta ei sitten kuitenkaan ollut saatavissa. Puuttuneen tuotteen hinta otettiin huomioon alennuksena.';
  const q = R.suggestQuote(t, 90);
  assert.equal(q.quote, 'Nopea toimitus plussaa. …');
  assert.match(q.dropped, /Miinuksena/);
  // Ensimmäinen lause liian pitkä: pilkun kohdalta vain, jos pois jäävä osa ei ala vastakohdalla.
  assert.equal(R.suggestQuote('Hyvä vapa, mutta toimitus kesti kolme viikkoa ja paketti oli rikki kun se tuli perille lopulta pitkän odotuksen jälkeen', 60), null);
});

test('lainauksen tarkistus: sanatarkka, vain poistoja "…"-merkillä, sanan rajoissa', () => {
  const t = 'Pöytä tuli sovitussa ajassa ja on juuri niin kaunis kuin kuvissa. Suosittelen lämpimästi!';
  assert.equal(R.validateQuote('Pöytä tuli sovitussa ajassa … Suosittelen lämpimästi!', t), 'Pöytä tuli sovitussa ajassa … Suosittelen lämpimästi!');
  assert.equal(R.validateQuote('… juuri niin kaunis kuin kuvissa...', t), '… juuri niin kaunis kuin kuvissa…');
  assert.equal(R.validateQuote('"suosittelen lämpimästi!"', t), 'suosittelen lämpimästi!', 'ensimmäisen kirjaimen koko saa vaihtua');
  assert.throws(() => R.validateQuote('Pöytä tuli nopeasti', t), /ei löydy alkuperäisestä/);
  assert.throws(() => R.validateQuote('Suosittelen … Pöytä tuli', t), /ei löydy/, 'järjestys säilyy');
  assert.throws(() => R.validateQuote('öytä tuli', t), /kokonaisten sanojen/);
  assert.throws(() => R.validateQuote('SUOSITTELEN lämpimästi!', t), /sanatarkka/);
  assert.throws(() => R.validateQuote('x'.repeat(10), 'x'.repeat(200), { max: 5 }), /enintään 5/);
  assert.throws(() => R.validateQuote('  ', t), /tyhjä/);
});

test('ehdokkaat: 4–5 tähteä, pituus, kieli, ikä, yhteystiedot; kritiikitön ensin', () => {
  const raw = {
    lang: 'fi',
    rating: { value: 4.41, count: 18254 },
    source: 'judgeme',
    reviews: [
      { id: 'a', score: 4, author: 'Juha Mäki', body: 'Hyvä palvelu ja laadukas työ, mutta toimitus myöhästyi viikolla.', date: '2026-11-01 10:00:00 UTC', verified: true, lang: 'fi' },
      { id: 'b', score: 5, author: 'Ari Virtanen', body: 'Suosittelen kaikille kalastajille! Nopea ja ystävällinen palvelu.', date: '2026-10-01', verified: true, lang: 'fi' },
      { id: 'c', score: 3, author: 'X', body: 'Ihan ok mutta ei mitään erikoista tässä kaupassa.', lang: 'fi' },
      { id: 'd', score: 5, author: 'Sven', body: 'Bra grejer och snabb leverans till mig, tack!', lang: 'sv' },
      { id: 'e', score: 5, author: 'Y', body: '👍', lang: 'fi' },
      { id: 'f', score: 5, author: 'Z', body: 'Vanha arvostelu, joka on hyvä mutta liian vanha.', date: '2023-01-01', lang: 'fi' },
      { id: 'g', score: 5, author: 'Q', body: 'Laita viestiä osoitteeseen q@example.com niin kerron lisää.', lang: 'fi' },
      { id: 'h', score: 5, author: 'Ari Virtanen', body: 'Suosittelen kaikille kalastajille! Nopea ja ystävällinen palvelu.', lang: 'fi' },
    ],
  };
  const d = R.parseReviewData(raw, { type: 'yritys', now: NOW });
  assert.deepEqual(d.candidates.map((c) => c.id), ['b', 'a']);
  assert.deepEqual(d.rating, { value: 4.4, count: 18254 });
  assert.equal(d.candidates[0].name, 'Ari V.');
  assert.equal(d.candidates[0].quote, 'Suosittelen kaikille kalastajille! Nopea ja ystävällinen palvelu.');
  assert.ok(d.candidates[1].critique);
  assert.match(d.candidates[1].notes.join(' '), /varauksia/);
  assert.deepEqual(d.stats.rejected, { 'alle 4 tähteä': 1, 'eri kieli': 1, 'alle 30 merkkiä tekstiä': 1, 'yli 24 kk vanha': 1, 'henkilö- tai yhteystietoja': 1 });
  assert.equal(d.stats.total, 8);
});

test('valinta: 1–3 arvostelua, lainaukset tarkistetaan, kuvat vain sallituista', () => {
  const data = R.parseReviewData(
    { lang: 'fi', rating: { value: 4.6, count: 12 }, reviews: [{ id: 'a', score: 5, author: 'Liisa Laaksonen', body: 'Pöytä tuli sovitussa ajassa ja on juuri niin kaunis kuin kuvissa. Suosittelen lämpimästi!', lang: 'fi' }] },
    { type: 'yritys', now: NOW }
  );
  assert.throws(() => R.applySelection(data, { selected: [] }), /vähintään yksi/);
  assert.throws(() => R.applySelection(data, { selected: [{ id: 'a' }, { id: 'a' }, { id: 'a' }, { id: 'a' }] }), /enintään kolme/);
  assert.throws(() => R.applySelection(data, { selected: [{ id: 'zzz' }] }), /ei löytynyt/);
  assert.throws(() => R.applySelection(data, { selected: [{ id: 'a', quote: 'Pöytä on paras' }] }), /Arvostelun 1 \(Liisa L\.\) lainaus ei vastaa/);
  const d = R.applySelection(data, { selected: [{ id: 'a', quote: 'Pöytä tuli sovitussa ajassa … Suosittelen lämpimästi!', quoteShort: 'Suosittelen lämpimästi!' }], showRating: false, background: 'https://evil.example/x.jpg' }, { images: ['https://k.fi/a.jpg'] });
  assert.equal(d.selected[0].quoteShort, 'Suosittelen lämpimästi!');
  assert.equal(d.selected[0].name, 'Liisa L.');
  assert.equal(d.showRating, false);
  assert.equal(d.background, null, 'vieras kuva hylätään');
  assert.equal(R.applySelection(data, { selected: [{ id: 'a' }], background: 'https://k.fi/a.jpg' }, { images: ['https://k.fi/a.jpg'] }).background, 'https://k.fi/a.jpg');
});

test('kuvapohja: lainaus, tähdet, nimimerkki ja kokonaisarvio kaikissa koissa, ei keksittyä "…"-merkkiä', () => {
  const brand = { primary: '#2E7D5B', primaryDeep: '#2E7D5B', onPrimary: '#FFFFFF', dark: '#111111', light: '#F5F5F5', text: '#222222', fontHeading: 'Arial', fontBody: 'Arial' };
  const ctx = { brand, brandName: 'Kauppa', logo: null, domain: 'k.fi' };
  const review = { type: 'tuote', quote: 'Pitkä lainaus <b> joka kertoo kaiken.', quoteShort: 'Lyhyt lainaus.', name: 'Risto L.', score: 4, verified: true, rating: { value: 4.4, count: 18254 }, productName: 'Kela' };
  const ad = { headline: 'x', sub: 'y', kicker: 'Asiakkaat kertovat', callToAction: 'Katso', imageUrl: 'https://k.fi/a.jpg', bgUrl: null, review };
  for (const f of ['facebook', 'instagram', 'instagram_square', 'story', 'banner_300x250', 'banner_728x90', 'banner_970x250', 'banner_300x600', 'banner_160x600', 'banner_320x50']) {
    const html = creativeHtml(ad, f, ctx).split('<body>')[1];
    if (f.startsWith('banner_')) assert.match(html, /Lyhyt lainaus\./, f);
    else assert.match(html, /Pitkä lainaus &lt;b&gt; joka kertoo kaiken\./, `${f}: suojattu`);
    assert.match(html, /– Risto L\./, f);
    assert.match(html, /★★★★<s>★<\/s>/, `${f}: arvostelun tähdet`);
    assert.doesNotMatch(html, /line-clamp/, `${f}: ei rivirajausta`);
    if (!['banner_728x90', 'banner_320x50', 'banner_300x250'].includes(f)) assert.match(html, /18 254 arvostelua/, `${f}: kokonaisarvio`);
    if (f.startsWith('banner_')) assert.match(html, /bn-cta/, f);
    else assert.doesNotMatch(html, /bn-cta/, `${f}: Meta-kuvissa ei CTA-painiketta`);
  }
  const noTotal = creativeHtml({ ...ad, imageUrl: null, review: { ...review, rating: null, productName: '' } }, 'instagram', ctx).split('<body>')[1];
  assert.doesNotMatch(noTotal, /rv-total|rv-stage/);
});

test('arvostelumainos syntyy: yritysarvostelut sivulta, valinta, mainos kustakin arvostelusta', { timeout: 180_000 }, async (t) => {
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
  const pipeline = createPipeline({ store, claude, collectProfile, renderCreative, renderEmail, allowPrivate: true });
  const pageUrl = origin + '/arvostelut.html';
  let c = await (await pipeline.start({ kind: 'arvostelu', reviewType: 'yritys', url: pageUrl, channels: ['facebook', 'instagram', 'google_display', 'google_haku', 'uutiskirje'], sizes: ['instagram', 'banner_300x250'], goal: 'liikenne' })).done;

  assert.equal(c.status, 'review', c.error);
  assert.equal(c.review, 'arvostelu');
  assert.equal(c.kind, 'arvostelu');
  assert.equal(c.reviewType, 'yritys');
  assert.equal(claude.calls.length, 0, 'ei tekoälyä ennen valintaa');
  assert.deepEqual(c.channels, ['facebook', 'instagram', 'google_display', 'google_haku']);
  assert.equal(c.steps.profiili.label, 'Arvostelut');
  const d = c.reviewAd;
  assert.equal(d.source, 'jsonld');
  assert.deepEqual(d.rating, { value: 4.6, count: 1234 });
  assert.deepEqual(d.candidates.map((x) => x.name), ['Liisa L.', 'Pekka K.'], 'kritiikitön ensin; huonot, vanhat, lyhyet ja yhteystiedot pois');
  const [liisa, pekka] = d.candidates;

  const bad = await pipeline.review(c.id, { step: 'arvostelu', action: 'hyvaksy', reviews: { selected: [{ id: liisa.id, quote: 'Paras pöytä ikinä!' }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.error, /ei vastaa arvostelun tekstiä/);

  const r = await pipeline.review(c.id, {
    step: 'arvostelu',
    action: 'hyvaksy',
    reviews: { selected: [{ id: liisa.id, quote: liisa.quote, quoteShort: 'Suosittelen lämpimästi!' }, { id: pekka.id, quote: pekka.quote, quoteShort: pekka.quoteShort }], showRating: true, background: origin + '/kuva2.svg' },
  });
  assert.ok(r.ok, r.error);
  c = await r.done;

  assert.equal(c.status, 'done', c.error);
  assert.equal(c.steps.profiili.status, 'done');
  assert.match(c.steps.profiili.note, /2 arvostelua/);
  assert.equal(c.steps.strategia.status, 'skipped');
  assert.equal(c.steps.stefu.status, 'skipped');
  assert.equal(c.steps.dalton.status, 'skipped');
  assert.equal(claude.calls.length, 2, 'Zuckerberg ja Larry');
  assert.match(claude.prompts[0], /<arvostelut>[\s\S]*Liisa L\.[\s\S]*Tee tasan 2 mainosta/);
  assert.match(claude.prompts[0], /4,6\/5, 1 234 arvostelua/);
  assert.equal(c.meta.ads.length, 2);
  assert.deepEqual(c.meta.ads.map((a) => a.review.name), ['Liisa L.', 'Pekka K.']);
  assert.equal(c.meta.ads[0].review.quoteShort, 'Suosittelen lämpimästi!');
  assert.deepEqual(c.meta.ads[0].review.rating, { value: 4.6, count: 1234 });
  assert.match(c.meta.ads[0].bgUrl, /kuva2\.svg$/);
  assert.equal(c.meta.ads[0].imageUrl, null, 'yritysarvostelussa ei tuotekuvaa');
  assert.ok(c.meta.ads[0].landingUrl.startsWith(pageUrl));
  assert.equal(c.google.display.ads.length, 2);
  assert.equal(c.google.display.ads[1].review.name, 'Pekka K.');
  assert.equal(c.google.search.adGroups.length, 1);
  for (const name of [c.meta.ads[0].assets.instagram, c.meta.ads[1].assets.instagram, c.google.display.ads[0].assets.banner_300x250]) {
    const a = await store.getAsset(c.id, name);
    assert.ok(a && a.data.length > 3000, name);
  }
  assert.ok(c.checks.reviews.some((x) => /Lainaus sanatarkka: Liisa L\./.test(x.check)));
  assert.ok(c.checks.reviews.some((x) => x.status === 'warn'));

  // Tuotearvostelu: tuotesivun Judge.me-arvostelut sivulta, tuotekuva mainokseen.
  let p = await (await pipeline.start({ kind: 'arvostelu', reviewType: 'tuote', url: origin + '/tuote.html', channels: ['instagram'], sizes: ['instagram'] })).done;
  assert.equal(p.status, 'review', p.error);
  assert.equal(p.reviewAd.source, 'judgeme');
  assert.deepEqual(p.reviewAd.rating, { value: 4.4, count: 190 });
  assert.equal(p.reviewAd.candidates[0].quote, 'Pyörii kevyesti ja jarru toimii hyvin.');
  assert.equal(p.reviewAd.candidates[0].verified, true);
  assert.equal(p.title, 'Westin W4 50 hyrräkela');
  const r2 = await pipeline.review(p.id, { step: 'arvostelu', action: 'hyvaksy', reviews: { selected: [{ id: p.reviewAd.candidates[0].id }] } });
  assert.ok(r2.ok, r2.error);
  p = await r2.done;
  assert.equal(p.status, 'done', p.error);
  assert.equal(p.meta.ads.length, 1);
  assert.match(p.meta.ads[0].imageUrl, /kuva1\.svg$/);
  assert.equal(p.meta.ads[0].review.productName, 'Westin W4 50 hyrräkela');

  // Sivu ilman arvosteluja: selkeä virhe.
  const none = await (await pipeline.start({ kind: 'arvostelu', reviewType: 'yritys', url: origin + '/', channels: ['instagram'], sizes: ['instagram'] })).done;
  assert.equal(none.status, 'failed');
  assert.match(none.error, /arvosteluja/);
});
