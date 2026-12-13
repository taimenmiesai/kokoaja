'use strict';

// Agenttien ketju: kampanjarunko → (käyttäjä: Luo uusi / Jatka) → sivuprofiili →
// (käyttäjä: Hyväksy / Hylkää) → Zuckerberg → Larry → Stefu → John Dalton.
// Sivu luetaan taustalla jo ennen runkoa, koska runko tehdään sen sisällöstä, mutta
// käyttäjä tarkistaa kerätyt tiedot vasta rungon jälkeen. Vain valittujen kanavien
// vaiheet ajetaan. Mitään ei julkaista Metaan, Googleen, Custobariin eikä Brevoon.

const { newId, addUtm, slug } = require('./util');
const { digest } = require('./dalton');
const A = require('./agents');
const { checkAd, checkEmail, fromCompliance } = require('./checks');
const { buildEmail, buildText } = require('./email');
const { buildBrevoEmail, buildBrevoText, brevoApiPreview } = require('./brevo');
const { processGoogle, googleApiPreview, checkGoogle } = require('./google');
const { describeIssues } = require('./queue');
const { applyImageBank, checkImageBank } = require('./imagebank');
const { channelsOf, sizesOf, templatesOf, checkSchedule, LEGACY_CHANNELS, IMAGE_SIZES } = require('./options');
const { brandFromUrl } = require('./gdrive');
const { isHostAllowed } = require('./urlguard');
const BS = require('./brandSettings');
const P = require('./product');
const R = require('./reviews');

/** Claude-tehtävien skeemat jonotilan vastausten tarkistukseen. */
const SCHEMAS = { strategia: A.strategySchema, zuckerberg: A.metaSchema, larry: A.googleSchema, stefu: A.emailSchema };
// Korjauskierros, kun vastauksessa oli brändin kiellettyjä sanoja (sama skeema).
for (const k of Object.keys(SCHEMAS)) SCHEMAS[`${k}-korjaus`] = SCHEMAS[k];

const STEPS = [
  ['strategia', 'Kampanjarunko', 'Ydinviesti, viestikulmat ja aikataulu'],
  ['profiili', 'Sivuprofiili', 'Sisältö, kuvat ja ilme sivustolta'],
  ['zuckerberg', 'Meta', 'Meta-kampanja ja mainoskuvat'],
  ['larry', 'Google', 'Google-hakumainonta ja Display'],
  ['stefu', 'Uutiskirje', 'Uutiskirje (Custobar, Brevo)'],
  ['dalton', 'Kohdesivun tarkastus', 'Sivutarkastus ja aiemmat tarkastukset'],
];

/** Tuotetietojen tarkistusrivit. */
function productChecks(p) {
  const rows = [];
  const src = { shopify: 'verkkokaupan tuotetiedoista (Shopify)', jsonld: 'sivun rakenteisista tuotetiedoista', meta: 'sivun tuotetageista', sivu: 'sivun tekstistä' }[p.source] || 'käsin';
  rows.push({ status: 'ok', area: 'Tuote', check: 'Hinta', note: `${P.formatPrice(p.price, p.currency)} (${p.edited ? 'tarkistettu käsin' : src})` });
  if (p.oldPrice) {
    rows.push({ status: 'ok', area: 'Tuote', check: 'Alennus', note: `-${p.discountPct} %, normaalihinta ${P.formatPrice(p.oldPrice, p.currency)}${p.originalOldPrice && p.originalOldPrice !== p.oldPrice ? ` (sivulla ${P.formatPrice(p.originalOldPrice, p.currency)}, vaihdettu 30 päivän alimpaan hintaan)` : ''}` });
  }
  const h = p.priceHistory;
  const lowest = h && h.lowest30;
  const fmt = (n) => P.formatPrice(n, p.currency);
  const check = 'Alennuksen vertailuhinta on 30 päivän alin hinta';
  const law = 'Kuluttajansuojalain mukaan normaalihintana saa näyttää vain tuotteen alimman hinnan 30 päivän ajalta.';
  const histText = h && h.rows && h.rows.length ? ` Hintahistoria: ${h.rows.map((r) => `${r.date.split('-').reverse().join('.')} ${fmt(r.price)}`).join(', ')}.` : '';
  if (p.oldPrice && lowest) {
    if (p.oldPrice > lowest + 0.005) rows.push({ status: 'bad', area: 'Tuote', check, note: `Normaalihinta ${fmt(p.oldPrice)} on korkeampi kuin tuotesivun hintahistorian alin hinta ${fmt(lowest)}. ${law} Vaihda normaalihinnaksi ${fmt(lowest)}.${histText}` });
    else rows.push({ status: 'ok', area: 'Tuote', check, note: `Tarkistettu tuotesivun hintahistoriasta: alin hinta ennen alennusta ${fmt(lowest)}.${histText}` });
  } else if (p.oldPrice) {
    const why = h ? 'Tuotesivun hintahistoriassa ei ole alennusta edeltävää hintaa' : 'Tuotesivulta ei löytynyt hintahistoriaa';
    rows.push({ status: 'warn', area: 'Tuote', check, note: `${law} ${why}, joten varmista se ennen julkaisua.${histText}` });
  } else if (p.originalOldPrice && lowest) {
    rows.push({ status: 'ok', area: 'Tuote', check: 'Alennus', note: `Ei näytetä: hintahistorian mukaan tuote on ollut 30 päivän aikana ${fmt(lowest)}, eli sivun normaalihinta ${fmt(p.originalOldPrice)} ei kelpaa vertailuhinnaksi.${histText}` });
  }
  if (p.availability && /OutOfStock|SoldOut|Discontinued/i.test(p.availability)) rows.push({ status: 'bad', area: 'Tuote', check: 'Tuote on varastossa', note: 'Sivun mukaan tuote on loppunut. Älä mainosta loppunutta tuotetta.' });
  if (!p.image) rows.push({ status: 'warn', area: 'Tuote', check: 'Tuotekuva', note: 'Tuotekuvaa ei löytynyt, joten mainoksissa on sivun kuva.' });
  if (p.background) rows.push({ status: 'ok', area: 'Tuote', check: 'Taustakuva', note: p.background.startsWith('asset:') ? 'Ladattu kuva' : 'Valittu kuva' });
  if (p.customText) rows.push({ status: 'ok', area: 'Tuote', check: 'Oma teksti kuvassa', note: p.customText });
  if (p.rating) rows.push({ status: 'ok', area: 'Tuote', check: 'Arvostelutähdet', note: `${String(p.rating.value).replace('.', ',')}/5, ${p.rating.count} arvostelua${p.showRating ? '' : ' (piilotettu kuvista)'}` });
  return rows;
}

/** Pysähdys käyttäjän hyväksyntää varten. */
class NeedsReview extends Error {
  constructor(key) {
    super('Odottaa hyväksyntääsi');
    this.review = key;
  }
}

const PLACEHOLDER = (color) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="${color}"/></svg>`);

/** Kuvaformaatit valittujen kanavien ja kokojen mukaan. */
const formatsFor = (keys) => (channels, sizes) => keys.filter((f) => channels.includes(IMAGE_SIZES[f].channel) && sizes.includes(f));
const metaFormats = formatsFor(['facebook', 'facebook_square', 'facebook_portrait', 'facebook_story', 'instagram_square', 'instagram', 'story', 'instagram_landscape']);
const displayFormats = formatsFor(['display', 'display_square', 'display_portrait', 'banner_300x250', 'banner_336x280', 'banner_728x90', 'banner_300x600', 'banner_160x600', 'banner_320x50', 'banner_970x250']);

/** Mitkä agentit kanavat tarvitsevat. */
const needsMeta = (channels) => channels.includes('facebook') || channels.includes('instagram');
const needsGoogle = (channels) => channels.includes('google_haku') || channels.includes('google_display');
const needsEmail = (channels) => channels.includes('uutiskirje');

/**
 * Nimet, joilla kampanjan brändin asetukset ja logo haetaan, tärkein ensin: kampanjan brändi,
 * sivuston nimi (og:site_name) ja osoitteesta päätelty nimi. Sama nimi näkyy Asetusten brändilistassa.
 */
function brandNames(c, p = null) {
  if (c.brand || c.brandKey) return [c.brand || c.brandKey];
  const site = siteBrandName((p && p.siteName) || (c.profile && c.profile.siteName) || c.siteName);
  return [...new Set([site, brandFromUrl(c.url)].filter(Boolean))];
}

/** Sivuston nimi brändin nimeksi: "Happy Angler | Kalastustarvikkeet" → "Happy Angler". */
function siteBrandName(v) {
  const s = String(v || '').split(/\s+[|–—-]\s+|\s*\|\s*/)[0].replace(/\s+/g, ' ').trim();
  return s.length >= 2 && s.length <= 60 ? s : '';
}

function newCampaign({ kind = null, reviewType = null, url = '', brand = null, brandKey = null, landingUrl = null, uploadFolder = null, theme, goal, channels, schedule = null, templates, sizes, imageBank = null, prefill = null, copiedFrom = null }) {
  const now = new Date().toISOString();
  const reviewAd = kind === 'arvostelu';
  const product = kind === 'tuote' || reviewAd;
  if (reviewAd) reviewType = reviewType === 'tuote' ? 'tuote' : 'yritys';
  let ch = channels && channels.length ? channels : LEGACY_CHANNELS;
  // Tuote- ja arvostelumainoksessa ei ole uutiskirjettä, ja kaikki mainokset ohjaavat syötettyyn osoitteeseen.
  if (product) {
    ch = ch.filter((k) => k !== 'uutiskirje');
    landingUrl = landingUrl || url;
    goal = 'myynti';
  }
  const c = {
    id: newId(),
    ...(product ? { kind: reviewAd ? 'arvostelu' : 'tuote' } : {}),
    ...(reviewAd ? { reviewType } : {}),
    url: url || '',
    ...(brandKey ? { brandKey } : {}),
    ...(brand ? { brand } : {}),
    ...(landingUrl ? { landingUrl } : {}),
    ...(uploadFolder ? { uploadFolder } : {}),
    theme: theme || '',
    goal,
    channels: ch,
    schedule,
    ...(templates ? { templates } : {}),
    ...(sizes ? { sizes } : {}),
    ...(imageBank ? { imageBank } : {}),
    // Monistetun kampanjan tarkistusvaiheiden valinnat oletuksiksi (lib/draft.js).
    ...(prefill && Object.keys(prefill).length ? { prefill } : {}),
    ...(copiedFrom ? { copiedFrom } : {}),
    title: '',
    status: 'running',
    error: null,
    createdAt: now,
    updatedAt: now,
    steps: Object.fromEntries(STEPS.map(([key, label, desc]) => [key, { label, desc, status: 'pending', note: '' }])),
    checks: schedule ? { schedule: checkSchedule(schedule, { createdAt: now }) } : {},
    review: null,
    approved: {},
    strategyRounds: 0,
  };
  if (brand) c.steps.profiili = { ...c.steps.profiili, label: 'Brändiprofiili', desc: 'Brändin tiedot, värit, logo ja kuvat Drivesta' };
  if (!needsMeta(ch)) c.steps.zuckerberg = { ...c.steps.zuckerberg, status: 'skipped', note: 'Facebook ja Instagram eivät ole valittuina.' };
  if (!needsGoogle(ch)) c.steps.larry = { ...c.steps.larry, status: 'skipped', note: 'Google-kanavat eivät ole valittuina.' };
  if (!needsEmail(ch)) c.steps.stefu = { ...c.steps.stefu, status: 'skipped', note: 'Uutiskirje ei ole valittuna.' };
  if (brand) c.steps.dalton = { ...c.steps.dalton, status: 'skipped', note: 'Kampanja tehdään brändin tiedoista, joten sivua ei tarkasteta.' };
  if (product) {
    const what = reviewAd ? 'Arvostelumainoksessa' : 'Tuotemainoksessa';
    c.approved.strategia = true;
    c.steps.strategia = { ...c.steps.strategia, status: 'skipped', note: `${what} ei ole kampanjarunkoa.` };
    c.steps.profiili = reviewAd
      ? { ...c.steps.profiili, label: 'Arvostelut', desc: reviewType === 'tuote' ? 'Tuotteen 4–5 tähden arvostelut tuotesivulta' : 'Yrityksen 4–5 tähden arvostelut sivulta' }
      : { ...c.steps.profiili, label: 'Tuotetiedot', desc: 'Tuotenimi, hinnat ja kuvat tuotesivulta' };
    c.steps.stefu = { ...c.steps.stefu, status: 'skipped', note: `${what} ei ole uutiskirjettä.` };
    c.steps.dalton = { ...c.steps.dalton, status: 'skipped', note: `${what} sivua ei tarkasteta.` };
  }
  return c;
}

function trimProfile(p) {
  return {
    url: p.url,
    title: p.title,
    description: p.description,
    siteName: p.siteName,
    lang: p.lang,
    images: p.images,
    ogImage: p.ogImage,
    logo: p.logo,
    nav: p.nav,
    brand: p.brand,
    headings: p.headings.slice(0, 12),
  };
}

function pickImage(profile, i) {
  const imgs = profile.images || [];
  if (Number.isInteger(i) && imgs[i]) return imgs[i].src;
  if (imgs[0]) return imgs[0].src;
  return profile.ogImage || PLACEHOLDER(profile.brand.primary);
}

/** Pitää linkin syötetyllä sivustolla; muuten käytetään syötettyä osoitetta. */
function ownUrl(u, origin, fallback) {
  try {
    const x = new URL(u);
    if (x.origin === origin) return x.href;
  } catch {
    // ei kelvollinen osoite
  }
  return fallback;
}

/** Mitä Meta Marketing API:in lähetettäisiin (ei lähetetä). */
function metaApiPreview(meta, objective, { channels = Object.keys(CHANNELS), schedule = null } = {}) {
  const fb = channels.includes('facebook');
  const ig = channels.includes('instagram');
  const igImage = (a) => a.assets.instagram || a.assets.instagram_square;
  const igLink = (a) => a.links.instagram || a.links.instagram_square;
  const timing = schedule ? { start_time: schedule.start, ...(schedule.end ? { end_time: schedule.end } : {}) } : {};
  return {
    campaign: { name: meta.campaign.name, objective, status: 'PAUSED', special_ad_categories: [] },
    adsets: meta.adSets.map((s) => ({
      name: s.name,
      status: 'PAUSED',
      ...timing,
      billing_event: 'IMPRESSIONS',
      optimization_goal: objective === 'OUTCOME_TRAFFIC' ? 'LANDING_PAGE_VIEWS' : objective === 'OUTCOME_LEADS' ? 'LEAD_GENERATION' : 'OFFSITE_CONVERSIONS',
      targeting: { geo_locations: { countries: ['FI'] }, targeting_automation: { advantage_audience: 1 } },
      publisher_platforms: [...(fb ? ['facebook'] : []), ...(ig ? ['instagram'] : [])],
    })),
    ads: meta.ads.flatMap((a) => {
      const out = [];
      if (fb) {
        out.push({
          name: `${a.id} · syöte`,
          adset: a.adSetName,
          creative: {
            object_story_spec: {
              link_data: {
                link: a.links.facebook,
                message: a.facebook.primaryText,
                name: a.facebook.headline,
                description: a.facebook.description,
                call_to_action: { type: a.facebook.cta, value: { link: a.links.facebook } },
                image: a.assets.facebook,
              },
            },
            ...(ig && igImage(a) ? { asset_customization_rules: [{ placement: 'instagram_feed', image: igImage(a), body: a.instagram.caption }] } : {}),
          },
        });
      } else if (ig && igImage(a)) {
        out.push({
          name: `${a.id} · syöte`,
          adset: a.adSetName,
          creative: {
            object_story_spec: {
              link_data: {
                link: igLink(a),
                message: a.instagram.caption,
                call_to_action: { type: a.facebook.cta, value: { link: igLink(a) } },
                image: igImage(a),
              },
            },
          },
        });
      }
      if (ig && a.assets.story) out.push({ name: `${a.id} · story`, adset: a.adSetName, creative: { image: a.assets.story, link: a.links.story, call_to_action: { type: a.facebook.cta } } });
      return out;
    }),
  };
}

function createPipeline(deps) {
  const { store, claude, dalton, collectProfile, renderCreative, renderEmail, allowPrivate = false, log = console, imageBankFetch, imageBankApiKey, drive = null, collectBrandProfile = null, trimImage = null, logoTone = null, cutoutImage = null } = deps;

  const driveMissing = () => {
    const e = new Error('Google Drive ei ole käytössä (GOOGLE_CLIENT_ID ja GOOGLE_CLIENT_SECRET puuttuvat).');
    e.userFacing = true;
    return e;
  };

  /**
   * Sivu- tai brändiprofiili. Kuvien järjestys: ladatut kuvat, kuvapankki, sitten sivuston
   * tai brändikansion kuvat.
   */
  async function profileWithBank(c) {
    let p;
    if (c.brand) {
      if (!drive || !collectBrandProfile) throw driveMissing();
      c.steps.profiili.note = 'Luetaan brändikansiota Drivesta';
      p = await collectBrandProfile(drive, c.brand, { landingUrl: c.landingUrl || null });
      c.brandFolder = p.brandFolder;
      c.url = p.url;
    } else {
      const extra = c.kind === 'tuote' ? { product: true } : c.kind === 'arvostelu' ? { product: c.reviewType === 'tuote', reviews: c.reviewType } : {};
      p = await collectProfile(c.url, { allowPrivate, ...extra });
    }
    // Brändille ladattu logo korvaa sivustolta tai brändikansiosta löytyneen logon. Valkoinen versio
    // (tummille taustoille) on erillinen tiedosto.
    if (drive && drive.findLogo) {
      try {
        let logo = null;
        let onDark = null;
        let wide = null;
        let wideDark = null;
        // Osoitteella tehdyssä kampanjassa brändi tunnistetaan sivuston nimestä (og:site_name, esim. "Happy Angler") tai osoitteesta.
        for (const key of brandNames(c, p)) {
          logo = logo || (await drive.findLogo(key));
          onDark = onDark || (await drive.findLogo(key, 'dark'));
          wide = wide || (await drive.findLogo(key, 'wide'));
          wideDark = wideDark || (await drive.findLogo(key, 'wideDark'));
          if (logo && onDark && wide && wideDark) break;
        }
        const rows = [];
        if (logo) {
          p = { ...p, logo: logo.url };
          c.logo = { id: logo.id, name: logo.name, folder: logo.folder };
          rows.push({ status: 'ok', area: 'Logo', check: 'Ladattu logo käytössä', note: `${logo.folder}/${logo.name}` });
        }
        if (onDark) {
          c.logoOnDark = { id: onDark.id, name: onDark.name, folder: onDark.folder };
          rows.push({ status: 'ok', area: 'Logo', check: 'Valkoinen logo tummille taustoille', note: `${onDark.folder}/${onDark.name}` });
        }
        if (wide) {
          c.logoWide = { id: wide.id, name: wide.name, folder: wide.folder };
          rows.push({ status: 'ok', area: 'Logo', check: 'Vaakalogo (story)', note: `${wide.folder}/${wide.name}` });
        }
        if (wideDark) {
          c.logoWideOnDark = { id: wideDark.id, name: wideDark.name, folder: wideDark.folder };
          rows.push({ status: 'ok', area: 'Logo', check: 'Valkoinen vaakalogo (story)', note: `${wideDark.folder}/${wideDark.name}` });
        }
        if (!logo && !onDark) rows.push({ status: 'warn', area: 'Logo', check: 'Brändille ei ole ladattu logoa', note: 'Käytetään sivuston logoa. Lataa logot: Asetukset → Brändit → Muokkaa.' });
        if (rows.length) c.checks = { ...(c.checks || {}), logo: rows };
      } catch (err) {
        // Drive ei yhdistettynä tai haku epäonnistui: käytetään sivuston tai brändikansion logoa
        if (!err.userFacing) log.warn && log.warn('Logon haku Drivesta epäonnistui:', err.message);
      }
    }
    // Brändin omat määritykset (Asetukset → Brändit → Muokkaa): värit, fontit ja tekstisäännöt.
    // Luetaan vain kampanjan luonnissa, joten muutokset eivät koske jo tehtyjä kampanjoita.
    let bs = null;
    if (store.getSetting) {
      for (const key of brandNames(c, p)) {
        const v = await store.getSetting(BS.settingKey(key));
        if (v && !BS.isEmpty(v)) {
          bs = v;
          break;
        }
      }
    }
    if (bs && !BS.isEmpty(bs)) {
      const brand = BS.applyToBrand(p.brand, bs);
      p = { ...p, brand, brandRules: bs };
      c.brandSettings = { ...bs, appliedAt: new Date().toISOString() };
      const n = (k) => (bs[k] || []).length;
      const parts = [
        Object.keys(bs.colors || {}).length || n('extraColors') ? 'värit' : '',
        Object.keys(bs.fonts || {}).length ? 'fontit' : '',
        n('slogans') ? `${n('slogans')} lausetta` : '',
        bs.tone ? 'äänensävy' : '',
        n('ctas') ? `${n('ctas')} CTA-tekstiä` : '',
        n('forbidden') ? `${n('forbidden')} kiellettyä sanaa` : '',
        n('mandatory') ? `${n('mandatory')} pakollista mainintaa` : '',
      ].filter(Boolean);
      c.checks = {
        ...(c.checks || {}),
        brandSettings: [
          { status: 'ok', area: 'Brändi', check: 'Brändin määritykset käytössä', note: parts.join(', ') || 'kohdesivut' },
          ...BS.contrastWarnings(brand).map((w) => ({ status: 'warn', area: 'Brändi', check: 'Värien kontrasti', note: w })),
        ],
      };
    }
    const own = p.images || [];
    let images = own;
    if (c.imageBank) {
      c.steps.profiili.note = 'Haetaan kuvat kuvapankista';
      const r = await applyImageBank({ bankUrl: c.imageBank, theme: c.theme, siteImages: own, fetch: imageBankFetch, apiKey: imageBankApiKey });
      images = r.images;
      c.imageBankReport = r.report;
      c.checks = { ...(c.checks || {}), imageBank: checkImageBank(r.report) };
    }
    if (c.uploadFolder) {
      if (!drive) throw driveMissing();
      c.steps.profiili.note = 'Haetaan ladatut kuvat';
      const files = await drive.listImages(c.uploadFolder.id, { depth: 0 });
      const uploaded = files.slice(0, 15).map((f) => ({ src: drive.imageUrl(f.id), alt: f.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' '), width: f.width, height: f.height, source: 'ladattu' }));
      c.uploadFolder = { ...c.uploadFolder, count: uploaded.length };
      const seen = new Set(uploaded.map((i) => i.src));
      images = [...uploaded, ...images.filter((i) => !seen.has(i.src))].slice(0, 15);
      c.checks = {
        ...(c.checks || {}),
        uploads: [{ status: uploaded.length ? 'ok' : 'warn', area: 'Ladatut kuvat', check: 'Ladatut kuvat käytössä', note: uploaded.length ? `${uploaded.length} kuvaa kansiosta ${c.uploadFolder.path}` : `Kansiossa ${c.uploadFolder.path} ei ole kuvia` }],
      };
    }
    const n = images.filter((i) => i.source === 'ladattu').length;
    c.steps.profiili.note = n ? `Ladattuja kuvia ${n}` : c.imageBankReport ? (c.imageBankReport.status === 'ok' ? `Kuvat kuvapankista (${c.imageBankReport.used})` : 'Kuvapankki: katso Tarkistukset') : '';
    return { ...p, images, siteImages: own };
  }

  /**
   * Mainosten logot: ladattu logo ilman tyhjää reunusta (vanhat, reunukselliset lataukset rajataan
   * tässä; uudet rajataan jo tallennettaessa), sen sävy ja valkoinen versio tummille taustoille.
   * Palauttaa { logo, logoTone, logoOnDark }.
   */
  const logoCache = new Map();
  async function driveLogo(id, withTone) {
    if (!logoCache.has(id)) {
      let v = null;
      try {
        const img = await drive.imageBytes(id);
        const t = trimImage ? await trimImage(img.data, img.contentType) : null;
        const out = t || img;
        const tone = withTone && logoTone ? await logoTone(out.data, out.contentType) : null;
        v = { uri: `data:${out.contentType};base64,${Buffer.from(out.data).toString('base64')}`, tone };
      } catch {
        // logoa ei saatu luettua: käytetään osoitetta sellaisenaan
      }
      logoCache.set(id, v);
      while (logoCache.size > 6) logoCache.delete(logoCache.keys().next().value);
    }
    return logoCache.get(id);
  }

  /**
   * Sivustolta löytyneen logon rajaus ja sävy, jotta esimerkiksi valkoista logoa ei laiteta
   * vaalealle laatalle. Palauttaa { uri, tone } tai null.
   */
  async function siteLogo(url) {
    if (!url || !/^https?:/i.test(String(url))) return null;
    const key = 'url:' + url;
    if (!logoCache.has(key)) {
      let v = null;
      try {
        const img = await imageBytesOf(url);
        if (img && img.data.length && /^image\//.test(img.contentType)) {
          const t = trimImage ? await trimImage(img.data, img.contentType) : null;
          const out = t || img;
          const tone = logoTone ? await logoTone(out.data, out.contentType) : null;
          v = { uri: t ? `data:${out.contentType};base64,${Buffer.from(out.data).toString('base64')}` : url, tone };
        }
      } catch {
        // logoa ei saatu luettua: käytetään osoitetta sellaisenaan
      }
      logoCache.set(key, v);
      while (logoCache.size > 6) logoCache.delete(logoCache.keys().next().value);
    }
    return logoCache.get(key);
  }

  async function adLogos(c, fallback) {
    const out = { logo: fallback, logoTone: null, logoOnDark: null, logoWide: null, logoWideTone: null, logoWideOnDark: null };
    const fromDrive = async (ref, withTone) => (drive && ref && ref.id ? driveLogo(ref.id, withTone) : null);
    const main = await fromDrive(c.logo, true);
    if (main) Object.assign(out, { logo: main.uri, logoTone: main.tone });
    else if (!(c.logo && c.logo.id)) {
      // Ei ladattua logoa: sivuston logon sävy tunnistetaan samalla tavalla.
      const v = await siteLogo(fallback);
      if (v) Object.assign(out, { logo: v.uri, logoTone: v.tone });
    }
    const onDark = await fromDrive(c.logoOnDark, false);
    if (onDark) out.logoOnDark = onDark.uri;
    const wide = await fromDrive(c.logoWide, true);
    if (wide) Object.assign(out, { logoWide: wide.uri, logoWideTone: wide.tone });
    const wideDark = await fromDrive(c.logoWideOnDark, false);
    if (wideDark) out.logoWideOnDark = wideDark.uri;
    return out;
  }

  /** Tuotemainoksen kuvaan tulevat tiedot. */
  async function productFields(c, p) {
    const quote = !p.customText && p.quoteId ? (p.quotes || []).find((q) => q.id === p.quoteId) : null;
    const cut = p.image && p.cutout !== false ? await productCutout(c, p.image) : null;
    return {
      product: {
        name: p.name,
        price: p.price,
        oldPrice: p.oldPrice || null,
        currency: p.currency,
        discountPct: p.discountPct || null,
        priceText: P.formatPrice(p.price, p.currency),
        oldPriceText: p.oldPrice ? P.formatPrice(p.oldPrice, p.currency) : '',
        rating: p.showRating && p.rating ? p.rating : null,
        labels: p.showLabels === false ? [] : p.labels || [],
      },
      labelPos: p.labelPos === 'tiedot' ? 'tiedot' : 'kuva',
      ...(quote ? { quote: { text: quote.quote, author: quote.name } } : {}),
      ...(p.image ? { imageUrl: cut ? cut.src : p.image, imageAlt: p.name } : p.noImage ? { imageUrl: null } : {}),
      ...(cut ? { cutout: true, imageRatio: cut.ratio } : {}),
      bgUrl: p.background || null,
    };
  }

  /**
   * Tuotekuvan syväys: valkoinen tausta pois (lib/cutout.js). Tallennetaan kampanjaan, jotta sama
   * kuva syvätään vain kerran. null, jos kuvaa ei saatu tai sen tausta ei ole valkoinen.
   */
  async function productCutout(c, src) {
    if (!cutoutImage) return null;
    const done = c.product && c.product.cutoutOf;
    if (done && done.src === src) return done.ok ? { src: done.asset, ratio: done.ratio } : null;
    let res = null;
    try {
      const img = await imageBytesOf(src);
      res = img ? await cutoutImage(img.data, img.contentType) : null;
    } catch (err) {
      log.warn && log.warn(`Syväys epäonnistui: ${err.message}`);
    }
    const ok = Boolean(res && res.data && res.width && res.height);
    const asset = `asset:${c.id}/tuote-syvatty.png`;
    if (ok) await store.putAsset(c.id, 'tuote-syvatty.png', 'image/png', res.data);
    if (c.product) c.product.cutoutOf = { src, ok, asset, ratio: ok ? Math.round((res.width / res.height) * 1000) / 1000 : null };
    return ok ? { src: asset, ratio: c.product.cutoutOf.ratio } : null;
  }

  /** Kuvan tavut: Driven kuva tunnisteesta, muuten julkinen http(s)-osoite (enintään 15 Mt). */
  async function imageBytesOf(src) {
    const d = String(src).match(/\/api\/drive\/images\/([\w-]+)/);
    if (d && drive) return drive.imageBytes(d[1]);
    const u = new URL(src);
    if (!/^https?:$/.test(u.protocol)) return null;
    if (!allowPrivate && !(await isHostAllowed(u.hostname))) return null;
    const r = await fetch(u, { signal: AbortSignal.timeout(20000), redirect: 'follow' });
    if (!r.ok) return null;
    const contentType = String(r.headers.get('content-type') || '').split(';')[0].trim();
    const data = Buffer.from(await r.arrayBuffer());
    if (data.length > 15 * 1024 * 1024) return null;
    return { data, contentType };
  }

  /** Arvostelumainoksen kuvaan tulevat tiedot yhdestä valitusta arvostelusta. */
  function reviewFieldsOf(c, s) {
    const d = c.reviewAd;
    const name = c.product && c.product.name;
    return {
      review: {
        type: d.type,
        quote: s.quote,
        quoteShort: s.quoteShort || s.quote,
        name: s.name,
        score: s.score,
        verified: Boolean(s.verified),
        rating: d.showRating && d.rating ? d.rating : null,
        productName: d.type === 'tuote' ? name || '' : '',
      },
      ...(d.type === 'tuote' && d.image ? { imageUrl: d.image, imageAlt: name || '' } : { imageUrl: null }),
      bgUrl: d.background || null,
    };
  }

  /**
   * Monistetun kampanjan valinnat tarkistusvaiheen oletuksiksi: oma teksti, tähdet, tuotekuva ja
   * taustakuva. Kuvat otetaan vain, jos ne löytyvät yhä sivulta. Alkuperäisen kampanjan ladattu
   * taustakuva kopioidaan uuteen kampanjaan, jotta se säilyy, vaikka alkuperäinen poistetaan.
   */
  async function withPrefill(c, data, pre, images) {
    const d = { ...data };
    const allowed = new Set(images.filter(Boolean));
    if (pre.customText) d.customText = pre.customText;
    if (pre.showRating !== undefined) d.showRating = Boolean(pre.showRating) && Boolean(d.rating);
    if (pre.noImage) {
      d.image = null;
      d.noImage = true;
    } else if (pre.image && allowed.has(pre.image)) d.image = pre.image;
    const bg = pre.background ? String(pre.background) : '';
    if (bg.startsWith('asset:')) {
      const [from, name] = bg.slice(6).split('/');
      const a = from && name ? await store.getAsset(from, name).catch(() => null) : null;
      if (a) {
        const own = `tausta-${(d.uploadedBackgrounds || []).length + 1}.${(name.split('.').pop() || 'jpg').toLowerCase()}`;
        await store.putAsset(c.id, own, a.contentType, a.data);
        const src = `asset:${c.id}/${own}`;
        d.uploadedBackgrounds = [...(d.uploadedBackgrounds || []), src];
        d.background = src;
      }
    } else if (bg && allowed.has(bg)) d.background = bg;
    return d;
  }

  /** Ladattu taustakuva (asset:<nimi>) data-osoitteeksi renderöintiä varten. */
  const assetCache = new Map();
  async function assetUri(key) {
    if (!assetCache.has(key)) {
      const [id, name] = key.slice(6).split('/');
      const a = await store.getAsset(id, name).catch(() => null);
      assetCache.set(key, a ? `data:${a.contentType};base64,${Buffer.from(a.data).toString('base64')}` : null);
      while (assetCache.size > 4) assetCache.delete(assetCache.keys().next().value);
    }
    return assetCache.get(key);
  }
  async function forRender(ad) {
    const isAsset = (v) => v && String(v).startsWith('asset:');
    if (!isAsset(ad.bgUrl) && !isAsset(ad.imageUrl)) return ad;
    return { ...ad, ...(isAsset(ad.bgUrl) ? { bgUrl: await assetUri(ad.bgUrl) } : {}), ...(isAsset(ad.imageUrl) ? { imageUrl: await assetUri(ad.imageUrl) } : {}) };
  }

  let chain = Promise.resolve();

  /** Aloittaa kampanjan taustalla. Kampanjat ajetaan yksi kerrallaan. */
  async function start(input) {
    const c = newCampaign(input);
    await store.save(c);
    const job = enqueue(() => run(c));
    return { campaign: c, done: job };
  }

  function enqueue(fn) {
    const job = chain.then(fn);
    chain = job.catch(() => {});
    return job;
  }

  // Jonotila: vastaukset, joita ei ole vielä viety kampanjaan.
  const answering = new Set();

  /** Vanhin avoin Claude-tehtävä, tai null. */
  async function nextTask() {
    const list = (await store.list(200)).filter((x) => x.status === 'waiting').reverse();
    for (const item of list) {
      const c = await store.get(item.id);
      for (const t of Object.values((c && c.tasks) || {})) {
        if (t.status === 'open' && !answering.has(t.id)) {
          return { id: t.id, key: t.key, effort: t.effort, campaign: { id: c.id, url: c.url, title: c.title }, system: t.system, prompt: t.prompt, schema: t.schema };
        }
      }
    }
    return null;
  }

  /**
   * Ottaa vastaan Claude-ajon vastauksen. Palauttaa { ok } tai { status, error, issues }.
   * Hyväksytty vastaus jatkaa kampanjaa taustalla.
   */
  async function answerTask(taskId, output) {
    const [id, key] = String(taskId).split('.');
    const c = await store.get(id);
    const t = c && c.tasks && c.tasks[key];
    if (!t) return { status: 404, error: 'Tehtävää ei löytynyt.' };
    if (t.status !== 'open' || c.status !== 'waiting' || answering.has(t.id)) return { status: 409, error: 'Tehtävään on jo vastattu.' };
    const parsed = SCHEMAS[key].safeParse(output);
    if (!parsed.success) return { status: 422, error: 'Vastaus ei vastaa skeemaa.', issues: describeIssues(parsed.error) };
    answering.add(t.id);
    const done = enqueue(async () => {
      try {
        const fresh = await store.get(id);
        fresh.tasks[key] = { id: t.id, key, status: 'answered', output: parsed.data, answeredAt: new Date().toISOString() };
        fresh.status = 'running';
        return await run(fresh);
      } finally {
        answering.delete(t.id);
      }
    });
    return { ok: true, done };
  }

  async function run(c) {
    // Tallennukset peräkkäin, jotta vanhempi tila ei koskaan korvaa uudempaa.
    let saving = Promise.resolve();
    const save = () => {
      saving = saving.catch(() => {}).then(() => {
        c.updatedAt = new Date().toISOString();
        return store.save(JSON.parse(JSON.stringify(c)));
      });
      return saving;
    };
    const step = async (key, fn) => {
      c.steps[key] = { ...c.steps[key], status: 'running', startedAt: new Date().toISOString() };
      await save();
      try {
        const out = await fn();
        c.steps[key] = { ...c.steps[key], status: 'done', finishedAt: new Date().toISOString() };
        return out;
      } catch (err) {
        if (err.waiting) c.steps[key] = { ...c.steps[key], status: 'waiting', note: 'Odottaa Claude-ajoa' };
        else c.steps[key] = { ...c.steps[key], status: 'failed', note: err.message, finishedAt: new Date().toISOString() };
        throw err;
      } finally {
        await save();
      }
    };

    /**
     * Clauden vastaus brändin sääntöjen mukaan: jos tekstissä on brändin kiellettyjä sanoja,
     * agentti kirjoittaa vastauksen kerran uudelleen ilman niitä (jonotilassa oma tehtävä).
     */
    const generateClean = async (opts, rules) => {
      const out = await claude.generate(opts);
      const hits = BS.forbiddenIn(out, rules && rules.forbidden);
      if (!hits.length) return out;
      return claude.generate({
        ...opts,
        key: `${opts.key}-korjaus`,
        prompt: [
          opts.prompt,
          '',
          '<edellinen-vastaus>',
          JSON.stringify(out, null, 1),
          '</edellinen-vastaus>',
          `Edellisessä vastauksessa oli brändin kiellettyjä sanoja: ${hits.map((h) => `"${h.word}" (${h.where.slice(0, 3).join(', ')})`).join('; ')}. Kirjoita koko vastaus uudelleen samassa muodossa ilman niitä. Pidä muu sisältö ennallaan.`,
        ].join('\n'),
      });
    };

    try {
      if (!claude) throw new Error('Claude API -avain puuttuu (ANTHROPIC_API_KEY), joten kampanjaa ei voi tehdä.');

      // 1. Sivu luetaan taustalla. Runko tehdään sen sisällöstä, mutta käyttäjä
      // tarkistaa kerätyt tiedot vasta rungon jälkeen (vaihe 2).
      // Jonotilassa ja hyväksyntöjen jälkeen ketju jatkuu tallennetusta tilasta.
      if (!c.profileData) {
        c.steps.profiili = { ...c.steps.profiili, status: 'running', note: c.brand ? 'Luetaan brändikansiota' : 'Luetaan sivua rungon pohjaksi' };
        await save();
        let profile;
        try {
          profile = await profileWithBank(c);
        } catch (err) {
          c.steps.profiili = { ...c.steps.profiili, status: 'failed', note: err.message, finishedAt: new Date().toISOString() };
          throw err;
        }
        c.profile = trimProfile(profile);
        c.title = profile.siteName || profile.title || new URL(profile.url).hostname;
        c.profileData = profile;
        if (c.kind === 'tuote') {
          const { productRaw, ...rest } = profile;
          c.profileData = rest;
          c.product = P.parseProduct(productRaw, { url: c.url });
          // Lainausehdokkaat tuotesivun arvosteluista (4–5 ★, sanatarkka); paras valitaan oletukseksi.
          c.product.quotes = R.candidates({ reviews: c.product.reviews || [] }, { lang: '' }).list.slice(0, 6).map((q) => ({ id: q.id, quote: q.quote, quoteShort: q.quoteShort, name: q.name, score: q.score, critique: q.critique }));
          c.product.quoteId = (c.product.quotes.find((q) => !q.critique) || {}).id || '';
          if (c.product.name) c.title = c.product.name;
          if (c.prefill && c.prefill.product) c.product = await withPrefill(c, c.product, c.prefill.product, [...(c.product.images || []), ...((c.profile && c.profile.images) || []).map((i) => i.src)]);
          c.steps.profiili = { ...c.steps.profiili, status: 'pending', collected: c.steps.profiili.note || '', note: c.product.price ? 'Tuotetiedot haettu' : 'Hintaa ei löytynyt' };
        } else if (c.kind === 'arvostelu') {
          const { productRaw, reviewsRaw, ...rest } = profile;
          c.profileData = rest;
          if (c.reviewType === 'tuote') {
            c.product = P.parseProduct(productRaw, { url: c.url });
          // Lainausehdokkaat tuotesivun arvosteluista (4–5 ★, sanatarkka); paras valitaan oletukseksi.
          c.product.quotes = R.candidates({ reviews: c.product.reviews || [] }, { lang: '' }).list.slice(0, 6).map((q) => ({ id: q.id, quote: q.quote, quoteShort: q.quoteShort, name: q.name, score: q.score, critique: q.critique }));
          c.product.quoteId = (c.product.quotes.find((q) => !q.critique) || {}).id || '';
            if (c.product.name) c.title = c.product.name;
          }
          c.reviewAd = R.parseReviewData(reviewsRaw, { type: c.reviewType });
          if (!c.reviewAd.rating && c.product && c.product.rating) c.reviewAd.rating = c.product.rating;
          c.reviewAd.image = (c.product && c.product.image) || null;
          const pre = c.prefill && c.prefill.reviews;
          if (pre) {
            c.reviewAd = await withPrefill(c, c.reviewAd, pre, [...((c.product && c.product.images) || []), ...((c.profile && c.profile.images) || []).map((i) => i.src)]);
            const ids = new Set((c.reviewAd.candidates || []).map((x) => x.id));
            const preselect = (pre.selected || []).filter((x) => ids.has(x.id));
            if (preselect.length) c.reviewAd.preselect = preselect;
          }
          const n = c.reviewAd.candidates.length;
          c.steps.profiili = { ...c.steps.profiili, status: 'pending', collected: '', note: n ? `${n} sopivaa arvostelua` : 'Sopivia arvosteluja ei löytynyt' };
        } else {
          c.steps.profiili = { ...c.steps.profiili, status: 'pending', collected: c.steps.profiili.note || '', note: [c.steps.profiili.note, 'Kerätty. Tarkistat tiedot rungon jälkeen.'].filter(Boolean).join(' · ') };
        }
        await save();
      }
      const profile = c.profileData;

      const origin = new URL(profile.url).origin;
      // Kohdelinkki: kaikki mainokset ja kirjeen pääpainike ohjaavat siihen.
      const landingFixed = c.landingUrl || null;
      const adOrigin = landingFixed ? new URL(landingFixed).origin : origin;
      const adUrl = (u) => landingFixed || ownUrl(u, origin, profile.url);
      const campaignSlug = `${slug(c.title, 20)}-${c.createdAt.slice(0, 10)}`;
      const objective = A.GOALS[c.goal].objective;
      const channels = channelsOf(c);
      const sizes = sizesOf(c);
      const schedule = c.schedule || null;

      // Tuotemainos: käyttäjä tarkistaa ja korjaa tuotetiedot, sitten runko tehdään tuotteesta
      // ilman tekoälyä (yksi viestikulma).
      if (c.kind === 'tuote') {
        if (!c.approved.tuote) {
          c.steps.profiili = { ...c.steps.profiili, status: 'review', note: 'Tarkista tuotetiedot' };
          throw new NeedsReview('tuote');
        }
        if (!c.strategy) {
          c.strategy = P.productStrategy(c.product, profile);
          c.checks = { ...(c.checks || {}), product: productChecks(c.product) };
          await save();
        }
      }

      // Arvostelumainos: käyttäjä valitsee 1–3 arvostelua ja tarkistaa lainaukset. Jokaisesta
      // arvostelusta tulee oma mainosversio.
      if (c.kind === 'arvostelu') {
        if (!c.approved.arvostelu) {
          if (!c.reviewAd || !c.reviewAd.candidates.length) {
            const st = (c.reviewAd && c.reviewAd.stats) || {};
            const why = st.total ? `Sivulta luettiin ${st.total} arvostelua, mutta yksikään ei täyttänyt ehtoja (4–5 tähteä, vähintään 30 merkkiä tekstiä, enintään 24 kk vanha, sivun kieli).` : 'Sivulta ei löytynyt arvosteluja. Kokoaja lukee Judge.me-arvostelut ja sivun rakenteiset arvostelutiedot (schema.org).';
            c.steps.profiili = { ...c.steps.profiili, status: 'failed', note: 'Sopivia arvosteluja ei löytynyt', finishedAt: new Date().toISOString() };
            throw Object.assign(new Error(why), { userFacing: true });
          }
          c.steps.profiili = { ...c.steps.profiili, status: 'review', note: 'Valitse arvostelut' };
          throw new NeedsReview('arvostelu');
        }
        if (!c.strategy) {
          c.strategy = R.reviewStrategy(c.reviewAd, profile, { url: c.url, productName: c.product && c.product.name });
          c.checks = { ...(c.checks || {}), reviews: R.reviewChecks(c.reviewAd) };
          await save();
        }
      }

      // 2. Kampanjarunko. Käyttäjä valitsee: Luo uusi (runko uudelleen) tai Jatka.
      if (!c.strategy) {
        const redo = c.strategyRedo || null;
        const strategy = await step('strategia', () =>
          generateClean({ system: A.SYSTEM.strategy, prompt: A.strategyPrompt({ profile, theme: c.theme, goal: c.goal, channels, schedule, previous: redo && redo.previous, note: redo && redo.note }), schema: A.strategySchema, effort: 'high', key: 'strategia', campaign: c }, profile.brandRules)
        );
        strategy.landingPages = strategy.landingPages.map((l) => ({ ...l, url: ownUrl(l.url, origin, profile.url) }));
        if (landingFixed) strategy.landingPages = [{ title: 'Kohdelinkki', url: landingFixed, why: 'Annettu lomakkeella: kaikki mainokset ohjaavat tähän.' }, ...strategy.landingPages.filter((l) => l.url !== landingFixed)];
        c.strategy = strategy;
        delete c.strategyRedo;
        if (strategy.brandName) c.title = strategy.brandName;
        await save();
      }
      const strategy = c.strategy;
      if (!c.approved.strategia) {
        c.steps.strategia = { ...c.steps.strategia, status: 'review', note: 'Luo uusi tai jatka' };
        throw new NeedsReview('strategia');
      }

      // 3. Sivuprofiili: käyttäjä hyväksyy kerätyt tiedot (ja voi poistaa kuvia) tai hylkää.
      if (!c.approved.profiili && c.kind !== 'tuote' && c.kind !== 'arvostelu') {
        c.steps.profiili = { ...c.steps.profiili, status: 'review', note: 'Tarkista kerätyt tiedot' };
        throw new NeedsReview('profiili');
      }

      const ctx = { brand: profile.brand, brandName: strategy.brandName || c.title, logo: profile.logo, domain: new URL(profile.url).hostname.replace(/^www\./, '') };
      Object.assign(ctx, await adLogos(c, profile.logo));

      // Tuotemainos: kuvaan tuotteen nimi, hinnat, tuotekuva ja taustakuva. Oma teksti korvaa
      // agentin tukilauseen. Agentit tekevät yhden mainoksen.
      const product = c.kind === 'tuote' ? c.product : null;
      const productAd = product ? await productFields(c, product) : null;
      const reviewAd = c.kind === 'arvostelu' ? c.reviewAd : null;
      const reviewFields = reviewAd ? reviewAd.selected.map((s) => reviewFieldsOf(c, s)) : null;
      const withProduct = (ad, i = 0) => {
        if (productAd) return { ...ad, ...productAd, sub: product.customText || ad.sub };
        if (reviewFields) return { ...ad, ...reviewFields[Math.min(i, reviewFields.length - 1)] };
        return ad;
      };
      const maxAds = product ? 1 : reviewFields ? reviewFields.length : 3;
      const reviewPrompt = reviewAd ? R.reviewsForPrompt(reviewAd, c.product && c.product.name) : null;

      // 4. Zuckerberg
      const formats = metaFormats(channels, sizes);
      if (!c.meta && needsMeta(channels)) await step('zuckerberg', async () => {
        const meta = await generateClean({ system: A.SYSTEM.zuckerberg, prompt: A.zuckerbergPrompt({ profile, strategy, goal: c.goal, channels, product, reviews: reviewPrompt }), schema: A.metaSchema, key: 'zuckerberg', campaign: c }, profile.brandRules);
        meta.adSets = meta.adSets.slice(0, maxAds);
        // Arvostelumainoksessa jokaisesta valitusta arvostelusta tulee oma mainos.
        const baseAds = reviewFields && meta.ads.length ? Array.from({ length: maxAds }, (_, i) => meta.ads[i] || meta.ads[i % meta.ads.length]) : meta.ads.slice(0, maxAds);
        meta.ads = baseAds.map((ad, i) => {
          const id = `mainos-${i + 1}`;
          const landing = adUrl(ad.landingUrl);
          const utm = (source, content) => addUtm(landing, adOrigin, { utm_source: source, utm_medium: 'paid_social', utm_campaign: campaignSlug, utm_content: `${id}-${content}` });
          const allLinks = {
            facebook: () => utm('facebook', 'feed'),
            facebook_square: () => utm('facebook', 'feed-nelio'),
            facebook_portrait: () => utm('facebook', 'feed-pysty'),
            facebook_story: () => utm('facebook', 'story'),
            instagram: () => utm('instagram', 'feed'),
            instagram_square: () => utm('instagram', 'feed-nelio'),
            instagram_landscape: () => utm('instagram', 'feed-vaaka'),
            story: () => utm('instagram', 'story'),
          };
          return withProduct({
            ...ad,
            id,
            landingUrl: landing,
            imageUrl: pickImage(profile, ad.imageIndex),
            instagram: { ...ad.instagram, hashtags: ad.instagram.hashtags.map((h) => h.replace(/^#/, '')) },
            formats,
            // Ilman kuvakokoja mainoksesta tehdään vain tekstit; linkki kanavittain silti.
            links: Object.fromEntries((formats.length ? formats : channels.filter((k) => k === 'facebook' || k === 'instagram')).map((f) => [f, allLinks[f]()])),
            assets: Object.fromEntries(formats.map((f) => [f, `${id}-${f}.png`])),
          }, i);
        });
        for (const ad of meta.ads) {
          for (const format of formats) {
            c.steps.zuckerberg.note = `Renderöidään ${ad.id} (${format})`;
            await save();
            const png = await renderCreative(await forRender(ad), format, ctx, { allowPrivate });
            await store.putAsset(c.id, ad.assets[format], 'image/png', png);
          }
        }
        c.steps.zuckerberg.note = '';
        meta.campaign = { ...meta.campaign, objective, specialAdCategories: [], status: 'PAUSED (ei julkaista)' };
        meta.apiPreview = metaApiPreview(meta, objective, { channels, schedule });
        c.meta = meta;
        c.checks = {
          ...(c.checks || {}),
          meta: meta.ads.map((ad) => ({ adId: ad.id, items: checkAd(ad, { origin: adOrigin, focusKeyword: strategy.focusKeyword, channels }) })),
          metaAi: fromCompliance(meta.compliance),
          metaRules: [
            ...BS.checkRules(meta.ads, profile.brandRules, 'Meta'),
            ...BS.exactSloganRows(meta.ads, profile.brandRules, 'Meta', (a) => [a.headline, a.sub, a.facebook.primaryText, a.facebook.headline, a.instagram.caption].join('\n')),
          ],
        };
      });

      // 5. Larry (Google)
      if (!c.google && needsGoogle(channels)) await step('larry', async () => {
        const g = await generateClean({ system: A.SYSTEM.larry, prompt: A.larryPrompt({ profile, strategy, goal: c.goal, channels, product, reviews: reviewPrompt }), schema: A.googleSchema, key: 'larry', campaign: c }, profile.brandRules);
        if (product && g.display) g.display.ads = g.display.ads.slice(0, maxAds);
        if (product && g.search) g.search.adGroups = g.search.adGroups.slice(0, maxAds);
        if (reviewFields && g.display && g.display.ads.length) g.display.ads = Array.from({ length: maxAds }, (_, i) => ({ ...(g.display.ads[i] || g.display.ads[i % g.display.ads.length]) }));
        if (reviewFields && g.search) g.search.adGroups = g.search.adGroups.slice(0, 1);
        const dFormats = displayFormats(channels, sizes);
        const google = processGoogle(g, {
          channels,
          ownUrl: adUrl,
          siteUrl: (u) => ownUrl(u, origin, profile.url),
          origin: adOrigin,
          campaignSlug,
          pickImage: (i) => pickImage(profile, i),
          displayFormats: dFormats,
        });
        if ((product || reviewFields) && google.display) google.display.ads = google.display.ads.map(withProduct);
        for (const ad of (google.display && google.display.ads) || []) {
          for (const format of dFormats) {
            c.steps.larry.note = `Renderöidään ${ad.id} (${format})`;
            await save();
            const png = await renderCreative(await forRender(ad), format, ctx, { allowPrivate });
            await store.putAsset(c.id, ad.assets[format], 'image/png', png);
          }
        }
        c.steps.larry.note = '';
        google.apiPreview = googleApiPreview(google, { schedule });
        c.google = google;
        const items = checkGoogle(google, { origin: adOrigin, focusKeyword: strategy.focusKeyword });
        if (channels.includes('google_haku') && !google.search) items.unshift({ status: 'bad', area: 'Haku', check: 'Hakusanamainonta tehty', note: 'Larry ei palauttanut hakusanamainontaa' });
        if (channels.includes('google_display') && !google.display) items.unshift({ status: 'bad', area: 'Display', check: 'Display-mainonta tehty', note: 'Larry ei palauttanut Display-mainoksia' });
        c.checks = { ...(c.checks || {}), google: items, googleAi: fromCompliance(google.compliance), googleRules: BS.checkRules(g, profile.brandRules, 'Google') };
      });

      // 6. Stefu
      const templates = templatesOf(c);
      if (!c.email && needsEmail(channels)) await step('stefu', async () => {
        const k = await generateClean({ system: A.SYSTEM.stefu, prompt: A.stefuPrompt({ profile, strategy, meta: c.meta, schedule }), schema: A.emailSchema, key: 'stefu', campaign: c }, profile.brandRules);
        const variant = (source) => {
        const eu = (u, content) => addUtm(ownUrl(u, origin, profile.url), origin, { utm_source: source, utm_medium: 'email', utm_campaign: campaignSlug, utm_content: content });
        const ec = (content) => addUtm(adUrl(k.ctaUrl), adOrigin, { utm_source: source, utm_medium: 'email', utm_campaign: campaignSlug, utm_content: content });
        const withUtm = (t, content) => String(t).replace(/\]\((https:\/\/[^)\s]+)\)/g, (_, u) => `](${eu(u, content)})`);
        const email = {
          ...k,
          intro: withUtm(k.intro, 'ingressi'),
          paragraphs: k.paragraphs.map((t) => withUtm(t, 'teksti')),
          list: k.list.map((t) => withUtm(t, 'lista')),
          benefit: withUtm(k.benefit, 'hyoty'),
          ps: withUtm(k.ps, 'ps'),
          heroUrl: pickImage(profile, k.heroImageIndex),
          heroLink: ec('hero'),
          ctaLink: ec('cta'),
          picks: k.picks.slice(0, 2).map((n, i) => ({ ...n, imageUrl: pickImage(profile, n.imageIndex), link: eu(n.url, `nosto-${i + 1}`) })),
        };
        const settings = {
          brandName: ctx.brandName,
          homeUrl: eu(origin + '/', 'header'),
          domain: ctx.domain,
          tagline: (profile.description || '').slice(0, 90),
          nav: (profile.nav || []).filter((n) => n.text.length <= 18).slice(0, 3).map((n) => ({ ...n, href: eu(n.href, 'header') })),
          logo: profile.logo,
          brand: profile.brand,
        };
        return { email, settings };
        };

        const sendAt = schedule ? schedule.emailSendAt : null;
        let result = null;
        const checks = { emailAi: fromCompliance(k.compliance), emailRules: BS.checkRules(k, profile.brandRules, 'Uutiskirje') };
        if (templates.includes('custobar')) {
          const { email, settings } = variant('uutiskirje');
          const html = buildEmail(email, settings);
          await store.putAsset(c.id, 'uutiskirje.html', 'text/html; charset=utf-8', Buffer.from(html));
          await store.putAsset(c.id, 'uutiskirje.txt', 'text/plain; charset=utf-8', Buffer.from(buildText(email, settings)));
          c.steps.stefu.note = 'Kuvakaappaukset (Custobar)';
          await save();
          const shots = await renderEmail(html, { allowPrivate });
          await store.putAsset(c.id, 'uutiskirje-tyopoyta.jpg', 'image/jpeg', shots.desktop);
          await store.putAsset(c.id, 'uutiskirje-mobiili.jpg', 'image/jpeg', shots.mobile);
          email.assets = { html: 'uutiskirje.html', text: 'uutiskirje.txt', desktop: 'uutiskirje-tyopoyta.jpg', mobile: 'uutiskirje-mobiili.jpg' };
          checks.email = checkEmail(email, html, { origin });
          result = email;
        }
        if (templates.includes('brevo')) {
          const { email, settings } = variant('brevo');
          const html = buildBrevoEmail(email, settings);
          await store.putAsset(c.id, 'uutiskirje-brevo.html', 'text/html; charset=utf-8', Buffer.from(html));
          await store.putAsset(c.id, 'uutiskirje-brevo.txt', 'text/plain; charset=utf-8', Buffer.from(buildBrevoText(email, settings)));
          c.steps.stefu.note = 'Kuvakaappaukset (Brevo)';
          await save();
          const shots = await renderEmail(html, { allowPrivate });
          await store.putAsset(c.id, 'uutiskirje-brevo-tyopoyta.jpg', 'image/jpeg', shots.desktop);
          await store.putAsset(c.id, 'uutiskirje-brevo-mobiili.jpg', 'image/jpeg', shots.mobile);
          const brevo = {
            assets: { html: 'uutiskirje-brevo.html', text: 'uutiskirje-brevo.txt', desktop: 'uutiskirje-brevo-tyopoyta.jpg', mobile: 'uutiskirje-brevo-mobiili.jpg' },
            apiPreview: brevoApiPreview(email, { brandName: ctx.brandName, sendAt, campaignName: `${ctx.brandName} · ${strategy.focusKeyword}` }),
            ctaLink: email.ctaLink,
          };
          checks.emailBrevo = checkEmail(email, html, { origin, platform: 'brevo' });
          result = result ? { ...result, brevo } : { ...email, brevo };
        }
        if (sizes.includes('newsletter_hero')) {
          c.steps.stefu.note = 'Pääkuva 1200×600';
          await save();
          const png = await renderCreative({ imageUrl: result.heroUrl, imageAlt: result.heroAlt || '' }, 'newsletter_hero', ctx, { allowPrivate });
          await store.putAsset(c.id, 'uutiskirje-paakuva.png', 'image/png', png);
          result.heroAsset = 'uutiskirje-paakuva.png';
        }
        c.steps.stefu.note = '';
        result.templates = templates;
        result.sendAt = sendAt;
        c.email = result;
        c.checks = { ...(c.checks || {}), ...checks };
      });

      // 7. John Dalton viimeisenä. Daltonin vika ei estä kampanjaa.
      if (!c.brand && !c.dalton && c.steps.dalton.status !== 'skipped' && c.steps.dalton.status !== 'failed') {
        try {
          c.dalton = await step('dalton', async () => {
            if (!dalton) {
              const e = new Error('Sivutarkastajaa ei ole kytketty (DALTON_URL).');
              e.skip = true;
              throw e;
            }
            const report = await dalton.analyze(c.url);
            return digest(report, dalton.reportUrl(report.id));
          });
        } catch (err) {
          c.dalton = null;
          c.steps.dalton = { ...c.steps.dalton, status: err.skip ? 'skipped' : 'failed', note: err.message + ' Kampanja on tehty ilman sivutarkastusta.' };
        }
      }

      c.status = 'done';
      c.review = null;
      delete c.profileData;
      delete c.tasks;
    } catch (err) {
      if (err.waiting) {
        c.status = 'waiting';
        await save();
        return c;
      }
      if (err.review) {
        c.status = 'review';
        c.review = err.review;
        await save();
        return c;
      }
      if (!err.userFacing && !/Claude|Sivu|Sivutarkastaja/.test(err.message)) log.error('Kampanja epäonnistui:', err);
      c.status = 'failed';
      c.error = err.message;
      for (const s of Object.values(c.steps)) if (['pending', 'running', 'waiting', 'review'].includes(s.status)) s.status = 'skipped';
    }
    await save();
    return c;
  }

  // Hyväksynnät, joita ei ole vielä viety kampanjaan (tuplaklikkaukset).
  const reviewing = new Set();

  /**
   * Käyttäjän valinta pysähdyksessä. Palauttaa { ok, done, needsClaude } tai { status, error }.
   * - strategia: action 'uusi' (note valinnainen) tai 'jatka'
   * - profiili: action 'hyvaksy' (exclude = poistettavien kuvien osoitteet) tai 'hylkaa'
   * - tuote: action 'hyvaksy' (product = korjatut tuotetiedot) tai 'hylkaa'
   * - arvostelu: action 'hyvaksy' (reviews = { selected: [{ id, quote, quoteShort }], showRating, image, background }) tai 'hylkaa'
   */
  async function review(id, { step: key, action, note = '', exclude = [], product: edits = null, reviews: reviewEdits = null } = {}) {
    const c = await store.get(id);
    if (!c) return { status: 404, error: 'Kampanjaa ei löytynyt.' };
    if (c.status !== 'review' || c.review !== key || reviewing.has(id)) return { status: 409, error: 'Kampanja ei odota tätä hyväksyntää. Päivitä sivu.' };
    const allowed = { strategia: ['uusi', 'jatka'], profiili: ['hyvaksy', 'hylkaa'], tuote: ['hyvaksy', 'hylkaa'], arvostelu: ['hyvaksy', 'hylkaa'] }[key] || [];
    if (!allowed.includes(action)) return { status: 400, error: 'Tuntematon valinta.' };
    const now = new Date().toISOString();

    // Tuotetiedot tarkistetaan ennen jonoon menoa, jotta virheestä kerrotaan heti.
    let product = null;
    if (key === 'tuote' && action === 'hyvaksy') {
      const images = [...((c.profile && c.profile.images) || []).map((i) => i.src), c.profile && c.profile.ogImage].filter(Boolean);
      try {
        product = { ...P.applyEdits(c.product || {}, edits || {}, { images }), edited: true };
      } catch (err) {
        if (err.userFacing) return { status: 400, error: err.message };
        throw err;
      }
    }

    // Arvostelujen valinta ja lainaukset tarkistetaan samoin heti (sanatarkkuus).
    let reviewData = null;
    if (key === 'arvostelu' && action === 'hyvaksy') {
      const images = [...((c.profile && c.profile.images) || []).map((i) => i.src), c.profile && c.profile.ogImage].filter(Boolean);
      try {
        reviewData = R.applySelection(c.reviewAd || {}, reviewEdits || {}, { images, productImages: (c.product && c.product.images) || [] });
      } catch (err) {
        if (err.userFacing) return { status: 400, error: err.message };
        throw err;
      }
    }

    if (action === 'hylkaa') {
      c.status = 'stopped';
      c.review = null;
      c.error = key === 'tuote' ? 'Hylkäsit tuotetiedot, joten tuotemainos pysäytettiin. Tee uusi tuotemainos, jos haluat yrittää uudelleen.' : key === 'arvostelu' ? 'Hylkäsit arvostelut, joten arvostelumainos pysäytettiin. Tee uusi arvostelumainos, jos haluat yrittää uudelleen.' : 'Hylkäsit sivuprofiilin, joten kampanja pysäytettiin. Tee uusi kampanja, jos haluat yrittää uudelleen.';
      c.steps.profiili = { ...c.steps.profiili, status: 'failed', note: 'Hylätty', finishedAt: now };
      for (const s of Object.values(c.steps)) if (['pending', 'running', 'waiting', 'review'].includes(s.status)) s.status = 'skipped';
      delete c.profileData;
      delete c.tasks;
      c.updatedAt = now;
      await store.save(c);
      return { ok: true, done: Promise.resolve(c), needsClaude: false };
    }

    reviewing.add(id);
    const done = enqueue(async () => {
      try {
        const fresh = await store.get(id);
        fresh.approved = fresh.approved || {};
        fresh.status = 'running';
        fresh.review = null;
        if (action === 'uusi') {
          fresh.strategyRedo = { previous: fresh.strategy, note: String(note || '').trim().slice(0, 1000) };
          fresh.strategyRounds = (fresh.strategyRounds || 0) + 1;
          delete fresh.strategy;
          if (fresh.tasks) {
            delete fresh.tasks.strategia;
            delete fresh.tasks['strategia-korjaus'];
          }
          fresh.steps.strategia = { ...fresh.steps.strategia, status: 'pending', note: `Uusi runko (${fresh.strategyRounds + 1}. versio)` };
        } else if (action === 'jatka') {
          fresh.approved.strategia = true;
          fresh.steps.strategia = { ...fresh.steps.strategia, status: 'done', note: fresh.strategyRounds ? `${fresh.strategyRounds + 1}. versio hyväksytty` : 'Hyväksytty' };
        } else if (key === 'tuote') {
          fresh.product = product;
          if (product.name) fresh.title = product.name;
          fresh.approved.tuote = true;
          delete fresh.strategy;
          const parts = [P.formatPrice(product.price, product.currency).replace(/\u00a0/g, ' '), product.discountPct ? `-${product.discountPct} %` : '', product.background ? 'taustakuva' : '', product.customText ? 'oma teksti' : ''].filter(Boolean);
          fresh.steps.profiili = { ...fresh.steps.profiili, status: 'done', note: `Hyväksytty · ${parts.join(' · ')}`, finishedAt: new Date().toISOString() };
        } else if (key === 'arvostelu') {
          fresh.reviewAd = reviewData;
          fresh.approved.arvostelu = true;
          delete fresh.strategy;
          const n = reviewData.selected.length;
          const parts = [`${n} ${n === 1 ? 'arvostelu' : 'arvostelua'}`, reviewData.showRating && reviewData.rating ? 'kokonaisarvio näkyvissä' : '', reviewData.background ? 'taustakuva' : ''].filter(Boolean);
          fresh.steps.profiili = { ...fresh.steps.profiili, status: 'done', note: `Hyväksytty · ${parts.join(' · ')}`, finishedAt: new Date().toISOString() };
        } else if (action === 'hyvaksy') {
          const drop = new Set((Array.isArray(exclude) ? exclude : []).map(String));
          const keep = (list) => (list || []).filter((i) => !drop.has(i.src));
          if (fresh.profileData) {
            fresh.profileData.images = keep(fresh.profileData.images);
            if (drop.has(fresh.profileData.ogImage)) fresh.profileData.ogImage = null;
          }
          fresh.profile.images = keep(fresh.profile.images);
          if (drop.has(fresh.profile.ogImage)) fresh.profile.ogImage = null;
          fresh.approved.profiili = true;
          // Poistetut kuvat muistetaan, jotta monistettu kampanja voi ehdottaa samaa valintaa.
          fresh.excludedImages = [...drop].slice(0, 50);
          const removed = drop.size ? `${drop.size} kuvaa poistettu` : '';
          fresh.steps.profiili = { ...fresh.steps.profiili, status: 'done', note: ['Hyväksytty', fresh.steps.profiili.collected, removed].filter(Boolean).join(' · '), finishedAt: new Date().toISOString() };
        }
        fresh.updatedAt = new Date().toISOString();
        await store.save(fresh);
        return await run(fresh);
      } finally {
        reviewing.delete(id);
      }
    });
    // Claude-ajo tarvitaan, kun seuraavaksi kirjoitetaan tekstejä.
    const needsClaude = action === 'uusi' || (action === 'hyvaksy' && [needsMeta, needsGoogle, needsEmail].some((f) => f(channelsOf(c))));
    return { ok: true, done, needsClaude };
  }

  return { start, nextTask, answerTask, review, mode: claude && claude.mode === 'queue' ? 'queue' : 'api' };
}

module.exports = {
  brandNames, createPipeline, productChecks, STEPS, metaApiPreview, metaFormats, displayFormats };
