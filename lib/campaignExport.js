'use strict';

// Kampanjan koko paketti Driveen: kuvat, uutiskirjeet ja tekstit Kokoaja-kansion
// kampanjakansioon. Uudelleentallennus korvaa saman nimiset tiedostot.

const FOLDERS = { meta: 'Meta', google: 'Google Ads ja Display', email: 'Uutiskirje', texts: 'Tekstit' };
const TEXT_DOC = 'Kampanjan tekstit';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const list = (items) => (items && items.length ? `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const row = (k, v) => (v ? `<p><b>${esc(k)}:</b> ${esc(v)}</p>` : '');

/** Tallennettavat tiedostot kokoajan tietokannasta: [{ folder, asset }]. */
function packageFiles(c) {
  const out = [];
  const add = (folder, asset) => asset && !out.some((f) => f.asset === asset) && out.push({ folder, asset });
  for (const ad of (c.meta && c.meta.ads) || []) for (const a of Object.values(ad.assets || {})) add(FOLDERS.meta, a);
  for (const ad of (c.google && c.google.display && c.google.display.ads) || []) for (const a of Object.values(ad.assets || {})) add(FOLDERS.google, a);
  const e = c.email;
  if (e) {
    for (const a of Object.values(e.assets || {})) add(FOLDERS.email, a);
    for (const a of Object.values((e.brevo && e.brevo.assets) || {})) add(FOLDERS.email, a);
    add(FOLDERS.email, e.heroAsset);
  }
  return out;
}

/** Kampanjan tekstit yhdeksi HTML-dokumentiksi (Google-dokumentiksi Driveen). */
function textsHtml(c) {
  const brand = c.brand || (c.strategy && c.strategy.brandName) || '';
  const title = c.title || [brand, c.theme].filter(Boolean).join(' – ') || c.url || 'Kampanja';
  const parts = [`<h1>${esc(title)}</h1>`, row('Sivusto', c.url), row('Teema', c.theme), row('Kohdelinkki', c.landingUrl)];
  const s = c.strategy;
  if (s) {
    parts.push('<h2>Kampanjarunko</h2>', row('Ydinviesti', s.coreMessage), row('Mainostetaan', s.offering), row('Hakusana', s.focusKeyword), row('Sävy', s.tone));
    if (s.angles && s.angles.length) parts.push('<h3>Viestikulmat</h3>', list(s.angles.map((a) => `${a.name}: ${a.message}`)));
  }
  const meta = c.meta && c.meta.ads;
  if (meta && meta.length) {
    parts.push('<h2>Meta (Facebook ja Instagram)</h2>');
    for (const ad of meta) {
      const fb = ad.facebook || {};
      const ig = ad.instagram || {};
      parts.push(
        `<h3>${esc(ad.adSetName || ad.id)}</h3>`,
        row('Kuvan otsikko', ad.headline),
        row('Tukilause', ad.sub),
        row('Facebook, pääteksti', fb.primaryText),
        row('Facebook, otsikko', fb.headline),
        row('Facebook, kuvaus', fb.description),
        row('Toimintakehote', fb.cta),
        row('Instagram, kuvateksti', ig.caption),
        row('Aihetunnisteet', (ig.hashtags || []).map((h) => '#' + String(h).replace(/^#/, '')).join(' ')),
        row('Kuvan vaihtoehtoinen teksti', ad.imageAlt),
        ad.links ? `<p><b>Linkit:</b></p>${list(Object.entries(ad.links).map(([k, v]) => `${k}: ${v}`))}` : ''
      );
    }
  }
  const g = c.google;
  if (g && g.search && g.search.adGroups.length) {
    parts.push('<h2>Google-hakumainonta</h2>');
    for (const a of g.search.adGroups) {
      parts.push(
        `<h3>${esc(a.name || a.id)}</h3>`,
        '<p><b>Otsikot:</b></p>',
        list(a.headlines),
        '<p><b>Kuvaukset:</b></p>',
        list(a.descriptions),
        row('Hakusanat', (a.keywords || []).map((k) => `${k.text} (${k.match})`).join(', ')),
        row('Polku', [a.path1, a.path2].filter(Boolean).join('/')),
        row('Kohdesivu', a.finalUrl)
      );
    }
    if (g.search.negativeKeywords.length) parts.push(row('Poissulkevat hakusanat', g.search.negativeKeywords.join(', ')));
    if (g.search.sitelinks.length) parts.push('<p><b>Sivustolinkit:</b></p>', list(g.search.sitelinks.map((l) => `${l.text}: ${[l.description1, l.description2].filter(Boolean).join(' / ')} (${l.finalUrl})`)));
  }
  if (g && g.display && g.display.ads.length) {
    parts.push('<h2>Google Display</h2>');
    for (const a of g.display.ads) {
      parts.push(
        `<h3>${esc(a.id)}${a.angle ? ': ' + esc(a.angle) : ''}</h3>`,
        row('Kuvan otsikko', a.headline),
        row('Tukilause', a.sub),
        row('Pitkä otsikko', a.longHeadline),
        '<p><b>Lyhyet otsikot:</b></p>',
        list(a.shortHeadlines),
        '<p><b>Kuvaukset:</b></p>',
        list(a.descriptions),
        row('Mainostaja', a.businessName),
        row('Painike', a.callToAction),
        row('Kohdesivu', a.finalUrl)
      );
    }
  }
  const e = c.email;
  if (e) parts.push('<h2>Uutiskirje</h2>', row('Aiherivi', e.subject), row('Esikatseluteksti', e.preheader), row('Pääkuvan vaihtoehtoinen teksti', e.heroAlt));
  return `<!doctype html><html lang="fi"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>${parts.filter(Boolean).join('\n')}</body></html>`;
}

/**
 * Tallentaa kampanjan paketin Driveen. Kansio: aiempi tallennuskansio, kampanjan latauskansio
 * tai Kokoaja/<brändi - teema - luontipäivä>. onProgress(done, total).
 */
async function saveToDrive(c, { drive, store, brand, onProgress = () => {} }) {
  const files = packageFiles(c);
  const total = files.length + 1;
  let folder = null;
  for (const prev of [c.driveExport, c.uploadFolder]) {
    if (!prev || !prev.id) continue;
    try {
      const f = await drive.assertCampaignFolder(prev.id);
      folder = { id: f.id, name: f.name, url: `https://drive.google.com/drive/folders/${f.id}`, path: `Kokoaja/${f.name}` };
      break;
    } catch {
      // kansio poistettu tai siirretty: tehdään uusi
    }
  }
  if (!folder) folder = await drive.campaignFolder({ brand, theme: c.theme || c.title || '', date: c.createdAt });
  const sub = {};
  const subId = async (name) => (sub[name] = sub[name] || (await drive.subfolder(name, folder.id)).id);
  let done = 0;
  const missing = [];
  for (const f of files) {
    const a = await store.getAsset(c.id, f.asset);
    if (a && a.data && a.data.length) await drive.replaceFile(await subId(f.folder), f.asset, String(a.contentType).split(';')[0].trim(), a.data);
    else missing.push(f.asset);
    onProgress(++done, total);
  }
  await drive.replaceFile(await subId(FOLDERS.texts), TEXT_DOC, 'text/html', Buffer.from(textsHtml(c)), { asDoc: true });
  onProgress(++done, total);
  return { id: folder.id, name: folder.name, url: folder.url, path: folder.path, files: files.length - missing.length + 1, missing, savedAt: new Date().toISOString() };
}

module.exports = { packageFiles, textsHtml, saveToDrive, FOLDERS, TEXT_DOC };
