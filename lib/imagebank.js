'use strict';

// Kuvapankki: Google Drive -kansio, josta mainosten kuvat haetaan sivuston kuvien sijaan.
// Kansion pitää olla jaettu "Kaikki, joilla on linkki" -oikeudella. Jos palvelimella on
// GOOGLE_API_KEY, kansio luetaan Drive-rajapinnasta, muuten Driven julkisesta kansionäkymästä.
// Kuvat valitaan teeman mukaan: teeman sanat haetaan alikansioiden ja tiedostojen nimistä.

const MAX_IMAGES = 15;
/** Jos pankista löytyy vähemmän kuvia, loput täydennetään sivuston kuvilla. */
const MIN_IMAGES = 3;
const MAX_DEPTH = 3;
const MAX_FOLDERS = 40;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const STOP = new Set(['ja', 'tai', 'sekä', 'the', 'and', 'for', 'kuva', 'kuvat', 'img', 'image', 'dsc', 'photo']);

class ImageBankError extends Error {}

/** Drive-kansion tunnus osoitteesta, tai null. */
function driveFolderId(input) {
  let u;
  try {
    u = new URL(String(input || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'drive.google.com') return null;
  const m = u.pathname.match(/\/folders\/([\w-]{10,})/);
  if (m) return m[1];
  const id = u.searchParams.get('id');
  return id && /^[\w-]{10,}$/.test(id) ? id : null;
}

/** Tarkistaa lomakkeen kuvapankkiosoitteen. Tyhjä = ei kuvapankkia. */
function parseImageBank(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  const id = driveFolderId(s);
  if (!id) throw new ImageBankError('Kuvapankin osoitteen pitää olla Google Drive -kansion linkki (drive.google.com/drive/folders/…).');
  return `https://drive.google.com/drive/folders/${id}`;
}

const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** Lukee Driven julkisen kansionäkymän (embeddedfolderview) tiedostot ja alikansiot. */
function parseEmbeddedView(html) {
  const out = [];
  const parts = String(html).split(/<div[^>]*class="flip-entry"/).slice(1);
  for (const part of parts) {
    const id = (part.match(/id="entry-([\w-]+)"/) || [])[1];
    const href = decode((part.match(/<a[^>]*href="([^"]+)"/) || [])[1] || '');
    const name = decode(((part.match(/class="flip-entry-title"[^>]*>([^<]*)</) || [])[1] || '').trim());
    if (!id || !name) continue;
    out.push({ id, name, folder: /\/folders\//.test(href) });
  }
  return out;
}

async function listEmbedded(folderId, fetchFn) {
  const r = await fetchFn(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`, { redirect: 'follow' });
  if (!r.ok) throw new ImageBankError(`Drive vastasi virheellä ${r.status}. Onko kansio jaettu "Kaikki, joilla on linkki"?`);
  const html = await r.text();
  if (!/flip-entry|flip-list/.test(html)) throw new ImageBankError('Kansiota ei voitu lukea. Jaa kansio "Kaikki, joilla on linkki" -oikeudella.');
  return parseEmbeddedView(html).map((f) => ({ ...f, image: !f.folder && IMAGE_EXT.test(f.name) }));
}

async function listApi(folderId, fetchFn, apiKey) {
  const out = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken,files(id,name,mimeType,imageMediaMetadata(width,height))',
      pageSize: '200',
      key: apiKey,
      ...(pageToken ? { pageToken } : {}),
    });
    const r = await fetchFn(`https://www.googleapis.com/drive/v3/files?${q}`);
    if (!r.ok) throw new ImageBankError(`Drive-rajapinta vastasi virheellä ${r.status}. Onko kansio jaettu "Kaikki, joilla on linkki"?`);
    const data = await r.json();
    for (const f of data.files || []) {
      const m = f.imageMediaMetadata || {};
      out.push({ id: f.id, name: f.name, folder: f.mimeType === FOLDER_MIME, image: /^image\//.test(f.mimeType || ''), width: m.width, height: m.height });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return out;
}

/** Kaikki kansion kuvat alikansioineen. Jokaisella kuvalla on polku (kansiot + nimi). */
async function listDriveImages(folderId, { fetch: fetchFn = globalThis.fetch, apiKey = process.env.GOOGLE_API_KEY } = {}) {
  const list = (id) => (apiKey ? listApi(id, fetchFn, apiKey) : listEmbedded(id, fetchFn));
  const images = [];
  const queue = [{ id: folderId, path: [], depth: 0 }];
  let folders = 0;
  while (queue.length && folders < MAX_FOLDERS) {
    const { id, path, depth } = queue.shift();
    folders++;
    let entries;
    try {
      entries = await list(id);
    } catch (err) {
      if (depth === 0) throw err;
      continue; // Alikansion virhe ei kaada koko pankkia.
    }
    for (const e of entries) {
      if (e.folder && depth < MAX_DEPTH) queue.push({ id: e.id, path: [...path, e.name], depth: depth + 1 });
      else if (e.image) images.push({ id: e.id, name: e.name, path: [...path, e.name], width: e.width, height: e.height });
    }
  }
  return images;
}

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/, '')
    .split(/[^a-zåäö0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));

/** Sopiiko kuvan sana teeman sanaan. Sallii taivutuksen (joulu ~ joulun) ja yhdyssanat (joululahjat). */
function wordMatch(theme, word) {
  if (theme === word) return true;
  const stem = theme.slice(0, Math.max(4, theme.length - 2));
  if (stem.length >= 4 && word.startsWith(stem)) return true;
  const wstem = word.slice(0, Math.max(4, word.length - 2));
  if (wstem.length >= 4 && theme.startsWith(wstem)) return true;
  return theme.length >= 5 && word.includes(stem);
}

/** Montako teeman sanaa kuvan polusta löytyy. */
function themeScore(themeWords, path) {
  const words = path.flatMap(norm);
  return themeWords.filter((t) => words.some((w) => wordMatch(t, w))).length;
}

/** Driven kuvan osoite, jonka selain voi ladata (kuva jaettu linkillä). */
const driveImageUrl = (id) => `https://lh3.googleusercontent.com/d/${id}=w1600`;

/** Kuvan kuvaus tekoälylle: kansiot ja tiedostonimi luettavassa muodossa. */
const altOf = (path) =>
  path
    .map((p, i) => (i === path.length - 1 ? p.replace(/\.[a-z0-9]{2,5}$/i, '') : p))
    .map((p) => p.replace(/[_-]+/g, ' ').trim())
    .join(' / ');

/**
 * Hakee kuvapankin kuvat ja yhdistää ne sivuston kuviin.
 * Palauttaa { images, report }. images korvaa sivuprofiilin kuvat.
 * report: { url, found, matched, used, fromSite, theme, error, status, note }.
 */
async function applyImageBank({ bankUrl, theme, siteImages = [], fetch: fetchFn, apiKey } = {}) {
  const report = { url: bankUrl, found: 0, matched: 0, used: 0, fromSite: 0, theme: theme || '', error: null };
  let bank = [];
  try {
    const all = await listDriveImages(driveFolderId(bankUrl), { fetch: fetchFn, apiKey });
    report.found = all.length;
    const themeWords = [...new Set(norm(theme))];
    if (themeWords.length) {
      bank = all
        .map((im) => ({ im, score: themeScore(themeWords, im.path) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.im.path.join('/').localeCompare(b.im.path.join('/'), 'fi'))
        .map((x) => x.im);
    } else {
      bank = all;
    }
    report.matched = bank.length;
  } catch (err) {
    report.error = err.message;
  }
  const images = bank.slice(0, MAX_IMAGES).map((im) => ({ src: driveImageUrl(im.id), alt: altOf(im.path), width: im.width, height: im.height, source: 'kuvapankki' }));
  report.used = images.length;
  if (images.length < MIN_IMAGES) {
    const extra = siteImages.slice(0, MAX_IMAGES - images.length);
    report.fromSite = extra.length;
    images.push(...extra);
  }

  if (report.error) {
    report.status = 'bad';
    report.note = `Kuvapankkia ei voitu lukea: ${report.error} Käytettiin sivuston kuvia (${report.fromSite}).`;
  } else if (report.used < MIN_IMAGES) {
    report.status = 'warn';
    const why = report.found === 0 ? 'Kansiosta ei löytynyt kuvia.' : report.theme ? `Teemaan "${report.theme}" sopi ${report.matched} kuvaa (${report.found} kuvasta).` : `Kansiossa on ${report.found} kuvaa.`;
    report.note = `${why} Täydennettiin sivuston kuvilla (${report.fromSite}).`;
  } else {
    report.status = 'ok';
    report.note = report.theme
      ? `${report.used} kuvaa teemalla "${report.theme}" (${report.found} kuvasta). Sivuston kuvia ei käytetty.`
      : `${report.used} kuvaa (${report.found} kuvasta). Sivuston kuvia ei käytetty.`;
  }
  return { images, report };
}

/** Kuvapankin tarkistusrivit Tarkistukset-näkymään. */
function checkImageBank(report) {
  if (!report) return [];
  return [{ status: report.status, area: 'Kuvapankki', check: 'Mainosten kuvat kuvapankista', note: report.note }];
}

module.exports = { ImageBankError, driveFolderId, parseImageBank, parseEmbeddedView, listDriveImages, themeScore, wordMatch, applyImageBank, checkImageBank, driveImageUrl, MIN_IMAGES, MAX_IMAGES };
