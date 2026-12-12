'use strict';

// Brändin omat määritykset (Asetukset → Brändit → Muokkaa). Tallennetaan kokoajan tietokantaan
// (settings-taulu, avain "brand:<nimi>"), ei Driveen: Brändin haistelija Toni voi luoda Driven
// taulukon uudelleen. Värit ja fontit ohittavat Driven tai sivuston arvot vain niissä kentissä,
// jotka on muutettu. Määritykset luetaan kampanjan luonnissa, joten ne koskevat vain uusia kampanjoita.

const { parseColor, contrast, cleanFont } = require('./profile');

/** Lisävärien käyttötarkoitukset. render: väri vaikuttaa mainoskuviin (muuten vain tekoälyn ohjeeseen). */
const ROLES = [
  { key: 'badge', label: 'Laatta tai merkki', render: true, hint: 'storyn yläotsikkolaatta ja tuotemainoksen alennusmerkki' },
  { key: 'offer', label: 'Tarjous tai hinta', render: true, hint: 'tuotemainoksen hintalaatta' },
  { key: 'secondary', label: 'Toissijainen painike', render: false },
  { key: 'panel', label: 'Tausta-alue', render: true, hint: 'tekstipaneelin vaalea tausta' },
  { key: 'dark', label: 'Tumma pohja', render: true, hint: 'tummat pinnat (FB-vaakakuva, story, vaakabannerit)' },
  { key: 'line', label: 'Viiva tai kehys', render: true, hint: 'paneelin yläreuna' },
  { key: 'stars', label: 'Arvostelutähdet', render: true, hint: 'tuotemainoksen tähdet' },
  { key: 'label', label: 'Tuotemerkki', render: true, hint: 'tuotemainoksen merkit, esim. Bestseller!' },
  { key: 'free', label: 'Muu (kirjoita käyttötarkoitus)', render: false },
];
const ROLE_KEYS = ROLES.map((r) => r.key);
const MAIN_COLORS = ['primary', 'cta', 'text', 'background'];

const LIMITS = { extraColors: 12, slogans: 30, forbidden: 60, mandatory: 15, ctas: 10, landingPages: 20 };

/** Avain, jolla brändi tunnistetaan (sama kuin brändilistassa): pienet kirjaimet, ilman yhtiömuotoa. */
function brandKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s+(oy|oyj|ab|ky|tmi|ltd)$/, '');
}
const settingKey = (name) => 'brand:' + brandKey(name);

function normHex(v) {
  const m = String(v || '').trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (!m) return '';
  return '#' + (m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1]).toUpperCase();
}

const str = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const strList = (v, max, len) => [...new Set((Array.isArray(v) ? v : []).map((x) => str(x, len)).filter(Boolean))].slice(0, max);
const font = (v) => {
  const s = str(v, 60);
  return /^[A-Za-z0-9][\w\s-]{0,58}$/.test(s) ? s : '';
};

function httpUrl(v) {
  try {
    const u = new URL(String(v || '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

/**
 * Tarkistaa ja siistii lomakkeelta tulleet määritykset. Virheelliset rivit jätetään pois;
 * errors kertoo, mitä jätettiin pois.
 */
function sanitize(input = {}) {
  const errors = [];
  const colors = {};
  for (const k of MAIN_COLORS) {
    const raw = input.colors && input.colors[k];
    if (!raw) continue;
    const hex = normHex(raw);
    if (hex) colors[k] = hex;
    else errors.push(`Väri "${raw}" ei ole HEX-muodossa (esim. #1F6FEB).`);
  }
  const extraColors = [];
  for (const c of (Array.isArray(input.extraColors) ? input.extraColors : []).slice(0, LIMITS.extraColors)) {
    const hex = normHex(c && c.hex);
    if (!hex) {
      if (c && (c.hex || c.note)) errors.push(`Lisäväri "${(c && c.hex) || ''}" ei ole HEX-muodossa.`);
      continue;
    }
    const role = ROLE_KEYS.includes(c.role) ? c.role : 'free';
    extraColors.push({ hex, role, note: str(c.note, 120) });
  }
  const slogans = (Array.isArray(input.slogans) ? input.slogans : [])
    .map((s) => ({ text: str(s && s.text, 160), mode: s && s.mode === 'exact' ? 'exact' : 'idea', kind: s && s.kind === 'promise' ? 'promise' : 'slogan' }))
    .filter((s) => s.text)
    .slice(0, LIMITS.slogans);
  const landingPages = [];
  for (const l of (Array.isArray(input.landingPages) ? input.landingPages : []).slice(0, LIMITS.landingPages)) {
    const url = httpUrl(l && l.url);
    if (!url) {
      if (l && (l.url || l.name)) errors.push(`Kohdesivun osoite "${(l && l.url) || ''}" ei kelpaa (https://…).`);
      continue;
    }
    landingPages.push({ name: str(l.name, 60) || new URL(url).pathname, url });
  }
  const fonts = {};
  for (const k of ['heading', 'body']) {
    const f = font(input.fonts && input.fonts[k]);
    if (f) fonts[k] = f;
    else if (input.fonts && input.fonts[k]) errors.push(`Fontin nimi "${input.fonts[k]}" ei kelpaa (vain kirjaimet, numerot, välilyönti ja viiva).`);
  }
  // Painikkeen pyöristys pikseleinä (tyhjä = pyöreä painike).
  const rad = input.buttonRadius === '' || input.buttonRadius == null ? null : Number(String(input.buttonRadius).replace(',', '.'));
  if (rad !== null && !(Number.isFinite(rad) && rad >= 0 && rad <= 40)) errors.push('Painikkeen pyöristys pitää olla 0–40 px.');
  const out = {
    colors,
    extraColors,
    fonts,
    ...(rad !== null && Number.isFinite(rad) && rad >= 0 && rad <= 40 ? { buttonRadius: Math.round(rad) } : {}),
    slogans,
    tone: String((input.tone || '')).trim().slice(0, 1500),
    forbidden: strList(input.forbidden, LIMITS.forbidden, 60),
    mandatory: strList(input.mandatory, LIMITS.mandatory, 200),
    ctas: strList(input.ctas, LIMITS.ctas, 25),
    landingPages,
  };
  return { settings: out, errors };
}

/** Onko määrityksissä mitään? */
function isEmpty(s) {
  if (!s) return true;
  return !Object.keys(s.colors || {}).length && !Object.keys(s.fonts || {}).length && !['extraColors', 'slogans', 'forbidden', 'mandatory', 'ctas', 'landingPages'].some((k) => (s[k] || []).length) && !s.tone && !Number.isFinite(s.buttonRadius);
}

const WHITE = { r: 255, g: 255, b: 255, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const mix = (c, d, t) => ({ r: Math.round(c.r + (d.r - c.r) * t), g: Math.round(c.g + (d.g - c.g) * t), b: Math.round(c.b + (d.b - c.b) * t), a: 1 });
const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('').toUpperCase();
/** Tekstiväri, joka erottuu pohjasta parhaiten (valkoinen tai tumma). */
const onColor = (bg, dark) => (contrast(bg, WHITE) >= contrast(bg, dark) ? WHITE : dark);

/**
 * Yhdistää määritykset mainosten ilmeeseen (profile.brand). Palauttaa uuden brand-olion.
 * Pääväri: korostukset ja painikkeet; CTA-väri: bannerin painike; tausta: vaaleat paneelit;
 * tekstiväri: leipäteksti; lisävärit roolinsa mukaan.
 */
function applyToBrand(brand, s) {
  if (!s) return brand;
  const b = { ...brand };
  const c = s.colors || {};
  const extra = (role) => ((s.extraColors || []).find((x) => x.role === role) || {}).hex;
  const dark = parseColor(extra('dark') || b.dark) || BLACK;
  if (extra('dark')) b.dark = hex(dark);
  if (c.primary) {
    const p = parseColor(c.primary);
    b.primary = c.primary;
    b.onPrimary = hex(onColor(p, dark));
    let deep = p;
    for (let i = 0; i < 12 && contrast(deep, WHITE) < 4.5; i++) deep = mix(deep, BLACK, 0.12);
    b.primaryDeep = hex(deep);
  }
  const cta = c.cta;
  if (cta) {
    b.cta = cta;
    b.onCta = hex(onColor(parseColor(cta), dark));
  }
  if (c.text) b.text = c.text;
  const panel = extra('panel') || c.background;
  if (panel) b.light = panel;
  if (extra('badge')) {
    b.badge = extra('badge');
    b.onBadge = hex(onColor(parseColor(b.badge), dark));
  }
  if (extra('line')) b.line = extra('line');
  if (extra('offer')) {
    b.offer = extra('offer');
    b.onOffer = hex(onColor(parseColor(b.offer), dark));
  }
  if (extra('stars')) b.stars = extra('stars');
  if (extra('label')) {
    b.label = extra('label');
    // Merkeissä valkoinen teksti kuten kaupan tuotekortissa, ellei se häviä taustaan (iso lihavoitu teksti, raja 2,8:1).
    b.onLabel = contrast(parseColor(b.label), WHITE) >= 2.8 ? '#FFFFFF' : hex(dark);
  }
  if (Number.isFinite(s.buttonRadius)) b.radius = `${s.buttonRadius}px`;
  if (s.fonts && s.fonts.heading) b.fontHeading = cleanFont(s.fonts.heading);
  if (s.fonts && s.fonts.body) b.fontBody = cleanFont(s.fonts.body);
  else if (s.fonts && s.fonts.heading && !brand.fontBody) b.fontBody = b.fontHeading;
  return b;
}

/** Varoitukset huonosta kontrastista (näytetään muokkaussivulla ja tarkistuksissa). */
function contrastWarnings(brand) {
  const out = [];
  const pair = (fg, bg, what) => {
    const a = parseColor(fg);
    const b = parseColor(bg);
    if (a && b && contrast(a, b) < 4.5) out.push(`${what}: kontrasti ${contrast(a, b).toFixed(1)}:1 (suositus vähintään 4.5:1)`);
  };
  pair(brand.text, brand.light, 'Tekstiväri tausta-alueella');
  if (brand.cta) pair(brand.onCta, brand.cta, 'Painikkeen teksti');
  return out;
}

const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));

/** Brändin säännöt tekoälyn kehotteeseen. Tyhjä, jos sääntöjä ei ole. */
function rulesForPrompt(s) {
  if (!s || isEmpty(s)) return '';
  const lines = ['<brändin-säännöt>', 'Käyttäjän brändille tallentamat säännöt. Ne ovat tärkeämpiä kuin brändin muut lähtötiedot.'];
  const exact = (s.slogans || []).filter((x) => x.mode === 'exact');
  const idea = (s.slogans || []).filter((x) => x.mode !== 'exact');
  const kind = (x) => (x.kind === 'promise' ? 'arvolupaus' : 'mainoslause');
  if (exact.length) {
    lines.push('Sanatarkat lauseet (käytä täsmälleen näin kirjoitettuina, ei muokkauksia, enintään yksi lause yhdessä mainoksessa; muu teksti kirjoitetaan sen ympärille):');
    for (const x of exact) lines.push(`- "${x.text}" (${kind(x)})`);
  }
  if (idea.length) {
    lines.push('Mainoslauseet ja arvolupaukset ideoiksi (saat muokata ja yhdistellä):');
    for (const x of idea) lines.push(`- ${x.text} (${kind(x)})`);
  }
  if (s.tone) lines.push(`Äänensävy (lisäohje): ${s.tone}`);
  if ((s.ctas || []).length) lines.push(`Toimintakehotteet: käytä ensisijaisesti näitä painike- ja CTA-teksteinä (callToAction, ctaText): ${s.ctas.map((x) => `"${x}"`).join(', ')}.`);
  if ((s.forbidden || []).length) lines.push(`Kielletyt sanat ja väitteet: älä käytä näitä tai niiden taivutusmuotoja missään tekstissä (myös hashtagit ja hakusanat): ${s.forbidden.map((x) => `"${x}"`).join(', ')}.`);
  if ((s.mandatory || []).length) lines.push(`Pakolliset maininnat: sisällytä nämä mainostekstiin (FB-pääteksti, uutiskirjeen teksti) silloin, kun ne liittyvät sisältöön: ${s.mandatory.map((x) => `"${x}"`).join(', ')}.`);
  if ((s.extraColors || []).length) {
    lines.push('Brändin lisävärit (kuvien värit tulevat pohjista, tämä on taustatiedoksi):');
    for (const x of s.extraColors) lines.push(`- ${x.hex}: ${x.role === 'free' ? x.note || 'muu käyttö' : ROLE_LABEL[x.role]}${x.note && x.role !== 'free' ? ` (${x.note})` : ''}`);
  }
  if ((s.landingPages || []).length) lines.push(`Brändin kohdesivut: ${s.landingPages.map((l) => `${l.name} ${l.url}`).join('; ')}.`);
  lines.push('</brändin-säännöt>');
  return lines.join('\n');
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Kielletyt sanat tekstistä. Sana löytyy myös taivutettuna (alkaa samoin), monisanaiset
 * ilmaukset sellaisinaan. Kirjainkoolla ei ole väliä.
 */
function findForbidden(text, forbidden) {
  const found = [];
  for (const w of forbidden || []) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escRe(w.trim())}`, 'iu');
    if (w.trim() && re.test(String(text || ''))) found.push(w);
  }
  return found;
}

const SKIP_FIELDS = /url|link|href|assets|imageIndex|compliance|^id$|adSetName|placements|optimization/i;

/** Kaikki tekoälyn kirjoittamat tekstit oliosta (ilman osoitteita ja teknisiä kenttiä), polkuineen. */
function textsOf(obj, path = '', out = []) {
  if (typeof obj === 'string') out.push([path, obj]);
  else if (Array.isArray(obj)) obj.forEach((x, i) => textsOf(x, `${path}[${i}]`, out));
  else if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) if (!SKIP_FIELDS.test(k)) textsOf(v, path ? `${path}.${k}` : k, out);
  return out;
}

/** Kielletyt sanat agentin vastauksesta: [{ word, where: [polku…] }]. */
function forbiddenIn(output, forbidden) {
  if (!(forbidden || []).length) return [];
  const hits = new Map();
  for (const [path, text] of textsOf(output)) {
    for (const w of findForbidden(text, forbidden)) hits.set(w, [...(hits.get(w) || []), path]);
  }
  return [...hits.entries()].map(([word, where]) => ({ word, where }));
}

/** Tarkistusrivit kielletyistä sanoista ja sanatarkoista lauseista. */
function checkRules(output, s, area) {
  if (!s) return [];
  const rows = [];
  if ((s.forbidden || []).length) {
    const hits = forbiddenIn(output, s.forbidden);
    rows.push(
      hits.length
        ? { status: 'bad', area, check: 'Ei brändin kiellettyjä sanoja', note: hits.map((h) => `"${h.word}": ${h.where.slice(0, 3).join(', ')}`).join(' · ') }
        : { status: 'ok', area, check: 'Ei brändin kiellettyjä sanoja', note: `${s.forbidden.length} sanaa tarkistettu` }
    );
  }
  return rows;
}

/** Montako sanatarkkaa lausetta kussakin mainoksessa on (varoitus, jos yli yksi). */
function exactSloganRows(ads, s, area, textOf) {
  const exact = (s && s.slogans ? s.slogans : []).filter((x) => x.mode === 'exact').map((x) => x.text.toLowerCase());
  if (!exact.length) return [];
  return ads.map((ad, i) => {
    const t = textOf(ad).toLowerCase();
    const n = exact.filter((x) => t.includes(x)).length;
    return { status: n <= 1 ? 'ok' : 'warn', area, check: `Enintään yksi sanatarkka lause (mainos ${i + 1})`, note: `${n} kpl` };
  });
}

module.exports = {
  ROLES,
  MAIN_COLORS,
  LIMITS,
  brandKey,
  settingKey,
  normHex,
  sanitize,
  isEmpty,
  applyToBrand,
  contrastWarnings,
  rulesForPrompt,
  findForbidden,
  forbiddenIn,
  checkRules,
  exactSloganRows,
};
