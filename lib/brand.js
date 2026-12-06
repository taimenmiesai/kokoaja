'use strict';

// Brändiprofiili Drivesta: kun lomakkeelle annetaan brändin nimi osoitteen sijaan, kampanja tehdään
// brändikansion tiedoista (Brändin rakennuspalikat -taulukko, raportit, logo ja kuvat).
// Palauttaa saman muotoisen profiilin kuin sivuston lukeminen (lib/profile.js), joten agentit
// toimivat samoin.

const { brandFromStyles } = require('./profile');
const { applyToBrand } = require('./brandSettings');

const MAX_TEXT = 16000;
const MAX_DOCS = 4;
const MAX_IMAGES = 15;
/** Kansiot, joiden kuvia ei käytetä (aiemmin tehdyt mainokset). */
const SKIP_FOLDERS = /mainos|kokoaja/i;
const SKIP_IMAGES = /logo|footer|alatunniste|favicon|ikoni|icon/i;

const HEX = /#?([0-9a-f]{6}|[0-9a-f]{3})\b/i;

/** Värimaailma-välilehdeltä roolit ja HEX-arvot. */
function colorsFromSheet(rows = []) {
  const head = rows.findIndex((r) => r.some((c) => /^rooli$/i.test(String(c).trim())));
  if (head < 0) return {};
  const cols = rows[head].map((c) => String(c).toLowerCase());
  const roleCol = cols.findIndex((c) => /rooli/.test(c));
  const hexCol = cols.findIndex((c) => /hex/.test(c));
  if (hexCol < 0) return {};
  const out = {};
  for (const r of rows.slice(head + 1)) {
    const role = String(r[roleCol] || '').toLowerCase();
    const m = String(r[hexCol] || '').match(HEX);
    if (!role || !m) continue;
    const hex = '#' + (m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1]).toUpperCase();
    if (/^pääväri/.test(role)) out.primary = out.primary || hex;
    else if (/korostus|cta/.test(role)) out.cta = out.cta || hex;
    else if (/^tekstiväri|leipäteksti/.test(role)) out.text = out.text || hex;
    else if (/^taustaväri/.test(role)) out.background = out.background || hex;
    else if (/otsikko/.test(role)) out.heading = out.heading || hex;
  }
  return out;
}

/** Fontit taulukosta (rivi, jossa mainitaan fontti tai kirjasin). */
function fontsFromSheets(sheets) {
  for (const rows of Object.values(sheets)) {
    for (const r of rows) {
      const label = String(r[0] || '') + ' ' + String(r[1] || '');
      if (!/fontti|kirjasin|typografia|font/i.test(label)) continue;
      const val = r.slice(2).map(String).find((c) => /^[A-Za-z][\w\s-]{1,40}$/.test(c.trim()) && !/esim|täytä/i.test(c));
      if (val) return val.trim();
    }
  }
  return null;
}

/** Taulukko tekstiksi tekoälylle: välilehdet otsikoina, rivit putkella eroteltuina. */
function sheetsToText(sheets) {
  const out = [];
  for (const [title, rows] of Object.entries(sheets)) {
    out.push(`## ${title}`);
    for (const r of rows) {
      const cells = r.map((c) => String(c).replace(/\s+/g, ' ').trim());
      if (cells.some(Boolean)) out.push(cells.join(' | '));
    }
  }
  return out.join('\n');
}

/** Sivuston osoite brändin tiedoista, jos sellainen löytyy (esim. "uittokalusto.fi"). */
function siteFromText(text, brandName) {
  const key = String(brandName || '')
    .toLowerCase()
    .replace(/\s+(oy|oyj|ab|ky|tmi|ltd)$/i, '')
    .replace(/[^a-z0-9åäö]+/g, '');
  const cands = [...String(text).matchAll(/\b(?:https?:\/\/)?((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:fi|com|net|org|eu|se|shop|store|io))\b/gi)].map((m) => m[1].toLowerCase());
  const own = cands.find((h) => key && h.replace(/^www\./, '').split('.')[0].replace(/-/g, '') === key);
  return own ? `https://${own}/` : null;
}

/** Nimi ilman yhtiömuotoa: "Uittokalusto Oy" → "Uittokalusto". */
const plainName = (s) => String(s || '').replace(/\s+(oy|oyj|ab|ky|tmi|ltd)$/i, '').trim();

/**
 * Kokoaa brändiprofiilin Drive-kansiosta.
 * @param drive lib/gdrive.js
 * @param name brändin nimi lomakkeelta
 * @param landingUrl lomakkeen kohdelinkki (valinnainen)
 */
async function collectBrandProfile(drive, name, { landingUrl = null } = {}) {
  const folder = await drive.findBrandFolder(name);
  const files = await drive.children(folder.id);
  const { SHEET, DOC } = drive.MIME;

  const sheetFile = files.find((f) => f.mimeType === SHEET && /rakennuspalikat/i.test(f.name)) || files.find((f) => f.mimeType === SHEET);
  const sheets = sheetFile ? await drive.readSheet(sheetFile.id) : {};
  const docs = files.filter((f) => f.mimeType === DOC).slice(0, MAX_DOCS);
  const docTexts = [];
  for (const d of docs) {
    try {
      docTexts.push(`## ${d.name}\n${String(await drive.readDoc(d.id)).trim()}`);
    } catch {
      // yksittäinen dokumentti ei estä kampanjaa
    }
  }
  const sheetText = sheetsToText(sheets);
  let text = [sheetFile ? `# ${sheetFile.name}\n${sheetText}` : '', ...docTexts].filter(Boolean).join('\n\n');
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT) + '\n…';
  if (!text.trim()) {
    const e = new Error(`Brändikansiosta "${folder.name}" ei löytynyt Brändin rakennuspalikat -taulukkoa eikä dokumentteja. Kirjoita nimen sijaan sivuston osoite tai täydennä kansio.`);
    e.userFacing = true;
    throw e;
  }

  const all = await drive.listImages(folder.id, { skip: SKIP_FOLDERS });
  const logoFile = all.filter((f) => /logo/i.test(f.name)).sort((a, b) => (/svg|png/.test(b.mimeType) ? 1 : 0) - (/svg|png/.test(a.mimeType) ? 1 : 0))[0];
  const images = all
    .filter((f) => !SKIP_IMAGES.test(f.name) && f.mimeType !== 'image/svg+xml')
    .slice(0, MAX_IMAGES)
    .map((f) => ({ src: drive.imageUrl(f.id), alt: f.path.join(' / ').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' '), width: f.width, height: f.height, source: 'brändikansio' }));

  const colorTab = Object.entries(sheets).find(([t]) => /väri/i.test(t));
  const colors = colorsFromSheet(colorTab ? colorTab[1] : []);
  const font = fontsFromSheets(sheets);
  const brand = brandFromStyles({
    themeColor: colors.primary,
    buttons: colors.cta ? [{ bg: colors.cta, color: '#fff' }] : [],
    bodyBg: colors.background,
    bodyColor: colors.text,
    fontHeading: font,
    fontBody: font,
  });
  // Taulukon korostus- tai CTA-väri bannerien ja kirjeen painikkeeseen.
  if (colors.cta) Object.assign(brand, applyToBrand(brand, { colors: { cta: colors.cta } }));

  const site = landingUrl || siteFromText(text, folder.name);
  if (!site) {
    const e = new Error(`Brändin "${folder.name}" tiedoista ei löytynyt sivuston osoitetta. Anna kohdelinkki, johon mainonta ohjaa.`);
    e.userFacing = true;
    throw e;
  }

  const brandName = plainName(folder.name);
  const promise = (Object.values(sheets).flat().find((r) => /brändilupaus|arvolupaus/i.test(String(r[1] || ''))) || [])[5] || '';
  return {
    url: site,
    title: brandName,
    siteName: brandName,
    description: String(promise).slice(0, 300),
    lang: 'fi',
    headings: [],
    nav: [],
    images,
    ogImage: null,
    logo: logoFile ? drive.imageUrl(logoFile.id) : null,
    brand,
    text,
    source: 'drive',
    brandFolder: { ...folder, sheet: sheetFile ? sheetFile.name : null, docs: docs.map((d) => d.name), images: images.length, colors },
  };
}

/**
 * Brändin muokkaussivun esitäyttö Drivesta: taulukon värit, fontti, arvolupaus ja äänensävy.
 * Ei lue kuvia eikä dokumentteja, joten se on nopea.
 */
async function brandDefaults(drive, name) {
  const folder = await drive.findBrandFolder(name);
  const files = await drive.children(folder.id);
  const sheetFile = files.find((f) => f.mimeType === drive.MIME.SHEET && /rakennuspalikat/i.test(f.name)) || files.find((f) => f.mimeType === drive.MIME.SHEET);
  const sheets = sheetFile ? await drive.readSheet(sheetFile.id) : {};
  const colorTab = Object.entries(sheets).find(([t]) => /väri/i.test(t));
  const toneTab = Object.entries(sheets).find(([t]) => /äänensävy|sävy/i.test(t));
  const promise = (Object.values(sheets).flat().find((r) => /brändilupaus|arvolupaus/i.test(String(r[1] || ''))) || [])[5] || '';
  return {
    folder: { id: folder.id, name: folder.name },
    sheet: sheetFile ? sheetFile.name : null,
    colors: colorsFromSheet(colorTab ? colorTab[1] : []),
    font: fontsFromSheets(sheets),
    promise: String(promise).trim(),
    tone: toneTab ? sheetsToText({ [toneTab[0]]: toneTab[1] }).slice(0, 1500) : '',
  };
}

module.exports = { collectBrandProfile, brandDefaults, colorsFromSheet, sheetsToText, siteFromText, fontsFromSheets, plainName };
