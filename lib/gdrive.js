'use strict';

// Google Drive -yhteys käyttäjän omalla Google-tilillä (OAuth). Käyttäjä yhdistää tilin kerran
// sivun napista, ja pysyvä avain (refresh token) tallennetaan kokoajan tietokantaan.
// Yhteydellä luetaan brändikansioita (Brändin rakennuspalikat, raportit, logo ja kuvat) ja
// tallennetaan ladatut kuvat kansioon Kokoaja/<brändi - kampanja - päivämäärä>.
// Ympäristömuuttujat: GOOGLE_CLIENT_ID ja GOOGLE_CLIENT_SECRET.

const crypto = require('node:crypto');

const SCOPES = ['https://www.googleapis.com/auth/drive', 'openid', 'email'];
const FOLDER = 'application/vnd.google-apps.folder';
const SHEET = 'application/vnd.google-apps.spreadsheet';
const DOC = 'application/vnd.google-apps.document';
const ROOT_FOLDER = 'Kokoaja';
/** Logot brändeille, joilla ei ole brändikansiota: Kokoaja/Logot/<Brändi> - logo.png. */
const LOGO_FOLDER = 'Logot';
const UPLOADED_LOGO = 'Logo (ladattu)';
/** Logoversiot: päälogo vaaleille taustoille ja valkoinen versio tummille taustoille. */
// Logoversiot: päälogo, valkoinen tummille taustoille sekä yksiriviset vaakalogot (story) kummallekin pohjalle.
const LOGO_VARIANTS = {
  main: { brand: '', logot: 'logo' },
  dark: { brand: ', tummalle taustalle', logot: 'logo tummalle taustalle' },
  wide: { brand: ', vaaka', logot: 'vaakalogo' },
  wideDark: { brand: ', vaaka tummalle taustalle', logot: 'vaakalogo tummalle taustalle' },
};
const LOGO_TYPES = { 'image/png': 'png', 'image/svg+xml': 'svg', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const SETTING = 'googleDrive';
const MAX_UPLOAD = 20 * 1024 * 1024;

class DriveError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.userFacing = true;
  }
}

/** Drive-haun merkkijono heittomerkkeineen. */
const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** Tiedostonimi ilman kenoviivoja ja ohjausmerkkejä. */
function safeName(s, max = 120) {
  return String(s || '')
    .replace(/[\u0000-\u001f\\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Kampanjakansion nimi: "Brändi - kampanja - päivämäärä". */
function campaignFolderName(brand, theme, date = new Date()) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(date);
  return safeName(`${safeName(brand, 60) || 'Brändi'} - ${safeName(theme, 60) || 'kampanja'} - ${day}`);
}

/** Brändin nimi osoitteesta: www.uittokalusto.fi → Uittokalusto. */
function brandFromUrl(u) {
  try {
    const host = new URL(u).hostname.replace(/^www\./, '');
    const name = host.split('.').slice(0, -1).join('.') || host;
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return '';
  }
}

function createDrive({ clientId, clientSecret, redirectUri, publicUrl, store, fetch: fetchFn = globalThis.fetch } = {}) {
  if (!clientId || !clientSecret) return null;
  const signKey = crypto.createHash('sha256').update('kokoaja-kuvat:' + clientSecret).digest();
  let access = null; // { token, until }
  const states = new Map();

  async function saved() {
    return (await store.getSetting(SETTING)) || null;
  }

  /** Google-kirjautumisen osoite. state suojaa paluuta (CSRF). */
  function authUrl() {
    const state = crypto.randomBytes(16).toString('base64url');
    const now = Date.now();
    for (const [k, t] of states) if (t < now) states.delete(k);
    states.set(state, now + 10 * 60 * 1000);
    const p = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  }

  async function tokenRequest(params) {
    const r = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new DriveError(`Google hylkäsi kirjautumisen (${data.error || r.status}).`, 502);
      e.code = data.error;
      throw e;
    }
    return data;
  }

  /** Paluu Googlesta: vaihtaa koodin avaimiin ja tallentaa pysyvän avaimen. */
  async function handleCallback({ code, state, error }) {
    if (error) throw new DriveError(`Google-yhteyttä ei muodostettu: ${error}.`);
    const until = states.get(state);
    states.delete(state);
    if (!until || until < Date.now()) throw new DriveError('Kirjautuminen vanhentui. Yritä uudelleen.');
    const data = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri });
    if (data.scope && !String(data.scope).split(' ').includes(SCOPES[0])) {
      throw new DriveError('Google-yhteydestä puuttuu Drive-oikeus. Yhdistä uudelleen ja ruksaa Googlen hyväksymissivulla kohta "Näytä, muokkaa, luo ja poista kaikkia Google Drive -tiedostojasi".');
    }
    if (!data.refresh_token) throw new DriveError('Google ei antanut pysyvää avainta. Poista Kokoaja Google-tilisi sovelluksista ja yhdistä uudelleen.');
    let email = '';
    try {
      email = JSON.parse(Buffer.from(String(data.id_token).split('.')[1], 'base64url').toString()).email || '';
    } catch {
      // sähköposti ei ole välttämätön
    }
    await store.setSetting(SETTING, { refreshToken: data.refresh_token, email, connectedAt: new Date().toISOString() });
    access = { token: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 };
    return { email };
  }

  async function status() {
    const s = await saved();
    return { configured: true, connected: Boolean(s && s.refreshToken), email: (s && s.email) || '' };
  }

  async function disconnect() {
    access = null;
    await store.setSetting(SETTING, null);
  }

  async function token() {
    if (access && access.until > Date.now()) return access.token;
    const s = await saved();
    if (!s || !s.refreshToken) throw new DriveError('Google Drive ei ole yhdistetty. Yhdistä se etusivulla.', 409);
    try {
      const data = await tokenRequest({ refresh_token: s.refreshToken, grant_type: 'refresh_token' });
      access = { token: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 };
      return access.token;
    } catch (err) {
      if (err.code === 'invalid_grant') throw new DriveError('Google Drive -yhteys on vanhentunut. Yhdistä Drive uudelleen etusivulla.', 409);
      throw err;
    }
  }

  async function call(url, opts = {}, kind = 'json') {
    const r = await fetchFn(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${await token()}` } });
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      const msg = (body.match(/"message":\s*"([^"]+)"/) || [])[1] || r.status;
      if (r.status === 403 && /insufficient authentication scopes|insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(body)) {
        throw new DriveError('Google-yhteydestä puuttuu Drive-oikeus. Paina etusivulla "Yhdistä uudelleen" ja ruksaa Googlen hyväksymissivulla Drive-oikeus.', 409);
      }
      throw new DriveError(`Google Drive vastasi virheellä: ${msg}`, r.status === 404 ? 404 : 502);
    }
    if (kind === 'raw') return r;
    if (kind === 'text') return r.text();
    return r.json();
  }

  const API = 'https://www.googleapis.com/drive/v3';

  async function search(query, fields = 'id,name,mimeType,parents,modifiedTime') {
    const out = [];
    let pageToken = '';
    do {
      const p = new URLSearchParams({ q: query, fields: `nextPageToken,files(${fields})`, pageSize: '200', spaces: 'drive', ...(pageToken ? { pageToken } : {}) });
      const data = await call(`${API}/files?${p}`);
      out.push(...(data.files || []));
      pageToken = data.nextPageToken || '';
    } while (pageToken && out.length < 1000);
    return out;
  }

  const children = (folderId) => search(`${q(folderId)} in parents and trashed = false`, 'id,name,mimeType,size,imageMediaMetadata(width,height)');

  async function getFile(id, fields = 'id,name,mimeType,parents,size,thumbnailLink') {
    return call(`${API}/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(fields)}`);
  }

  async function createFolder(name, parent) {
    return call(`${API}/files?fields=id,name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }),
    });
  }

  /** Kansio annetulla nimellä, luodaan jos puuttuu. */
  async function ensureFolder(name, parent) {
    const found = await search(`name = ${q(name)} and mimeType = ${q(FOLDER)} and ${q(parent)} in parents and trashed = false`);
    return found[0] || createFolder(name, parent);
  }

  /** Oman Driven juuren Kokoaja-kansio. */
  const rootFolder = () => ensureFolder(ROOT_FOLDER, 'root');

  /** Kampanjan kuvakansio Kokoaja/<brändi - kampanja - pvm>. */
  async function campaignFolder({ brand, theme, date }) {
    const root = await rootFolder();
    const name = campaignFolderName(brand, theme, date ? new Date(date) : undefined);
    const f = await ensureFolder(name, root.id);
    return { id: f.id, name: f.name || name, url: `https://drive.google.com/drive/folders/${f.id}`, path: `${ROOT_FOLDER}/${f.name || name}` };
  }

  /** Varmistaa, että kansio on Kokoaja-kansion alikansio (lataukset vain sinne). */
  async function assertCampaignFolder(folderId) {
    if (!/^[\w-]{10,}$/.test(String(folderId))) throw new DriveError('Kansiota ei löytynyt.', 404);
    const root = await rootFolder();
    const f = await getFile(folderId, 'id,name,mimeType,parents,trashed');
    if (f.mimeType !== FOLDER || f.trashed || !(f.parents || []).includes(root.id)) throw new DriveError('Kuvia voi tallentaa vain Kokoaja-kansion alle.', 403);
    return f;
  }

  function checkBytes(data) {
    if (!data || !data.length) throw new DriveError('Tiedosto on tyhjä.');
    if (data.length > MAX_UPLOAD) throw new DriveError('Kuva on liian suuri (enintään 20 Mt).', 413);
  }

  /** Tallentaa kuvan kansioon (multipart-lataus). */
  async function upload(folderId, name, contentType, data) {
    if (!/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/.test(contentType)) throw new DriveError('Vain kuvat (JPEG, PNG, WebP, GIF, AVIF, HEIC) voi ladata.');
    checkBytes(data);
    await assertCampaignFolder(folderId);
    return uploadTo(folderId, name, contentType, data);
  }

  async function uploadTo(folderId, name, contentType, data, extra = {}) {
    const boundary = 'kokoaja' + crypto.randomBytes(8).toString('hex');
    const meta = JSON.stringify({ name: safeName(name) || 'kuva', parents: [folderId], ...extra });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    return call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  }

  /** Alikansio Kokoaja-kampanjakansion alle (luodaan, jos puuttuu). */
  async function subfolder(name, parentId) {
    const f = await ensureFolder(name, parentId);
    return { id: f.id, name: f.name || name };
  }

  /**
   * Tallentaa tiedoston kansioon ja siirtää saman nimiset aiemmat tiedostot roskakoriin
   * (uudelleentallennus korvaa). asDoc: HTML muunnetaan Google-dokumentiksi.
   */
  async function replaceFile(folderId, name, contentType, data, { asDoc = false } = {}) {
    if (!data || !data.length) throw new DriveError('Tiedosto on tyhjä: ' + name);
    const clean = safeName(name) || 'tiedosto';
    const old = await search(`name = ${q(clean)} and ${q(folderId)} in parents and trashed = false`, 'id,name');
    const saved = await uploadTo(folderId, clean, contentType, data, asDoc ? { mimeType: DOC } : {});
    for (const f of old) {
      if (f.id === saved.id) continue;
      await call(`${API}/files/${encodeURIComponent(f.id)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch(() => {});
    }
    return saved;
  }

  /** Kuvat kansiosta alikansioineen (enintään kaksi tasoa). skip: alikansiot, jotka ohitetaan. */
  async function listImages(folderId, { depth = 2, skip = null } = {}) {
    const out = [];
    const queue = [{ id: folderId, path: [], d: 0 }];
    let folders = 0;
    while (queue.length && folders < 30) {
      const { id, path, d } = queue.shift();
      folders++;
      for (const f of await children(id)) {
        if (f.mimeType === FOLDER) {
          if (d < depth && !(skip && skip.test(f.name))) queue.push({ id: f.id, path: [...path, f.name], d: d + 1 });
        } else if (/^image\//.test(f.mimeType)) {
          const m = f.imageMediaMetadata || {};
          out.push({ id: f.id, name: f.name, mimeType: f.mimeType, path: [...path, f.name], width: m.width, height: m.height });
        }
      }
    }
    return out;
  }

  /** Brändikansio nimellä Driven juuresta (tai jaetuista). Tarkin osuma ensin. */
  async function findBrandFolder(name) {
    const clean = safeName(name, 80);
    if (clean.length < 2) throw new DriveError('Anna brändin nimi.');
    const root = await rootFolder();
    // Kokoaja-kansion kampanjakansiot (esim. "Happy Angler - kesä - 2026-12-05") eivät ole brändikansioita.
    const list = (await search(`name contains ${q(clean)} and mimeType = ${q(FOLDER)} and trashed = false`, 'id,name,parents,modifiedTime')).filter(
      (f) => !(f.parents || []).includes(root.id) && !/ - \d{4}-\d{2}-\d{2}$/.test(f.name)
    );
    const lc = clean.toLowerCase();
    const strip = (s) => s.toLowerCase().replace(/\s+(oy|oyj|ab|ky|tmi|ltd)$/i, '').trim();
    const score = (f) => {
      const n = f.name.toLowerCase();
      if (n === ROOT_FOLDER.toLowerCase() || /^mainossarjat|^kokoaja/i.test(f.name)) return -1;
      return (strip(f.name) === strip(clean) ? 4 : 0) + (n.startsWith(lc) ? 2 : 0) + ((f.parents || []).length ? 0 : 0);
    };
    const best = list.filter((f) => score(f) >= 0).sort((a, b) => score(b) - score(a) || String(b.modifiedTime).localeCompare(String(a.modifiedTime)))[0];
    if (!best) throw new DriveError(`Drivesta ei löytynyt brändikansiota nimellä "${clean}". Kirjoita nimen sijaan sivuston osoite tai tee brändille ensin brändikansio (Brändin rakennuspalikat).`, 404);
    return { id: best.id, name: best.name, url: `https://drive.google.com/drive/folders/${best.id}` };
  }

  /**
   * Brändit, joille Toni on tehnyt brändikansion: kansiot, joissa on "Brändin rakennuspalikat" -taulukko.
   * Tulos pidetään muistissa 5 minuuttia, jotta lomake avautuu nopeasti.
   */
  let brandCache = null;
  async function listBrands() {
    if (brandCache && brandCache.until > Date.now()) return brandCache.list;
    const sheets = await search(`name contains ${q('Brändin rakennuspalikat')} and mimeType = ${q(SHEET)} and trashed = false`, 'id,name,parents');
    const parents = [...new Set(sheets.flatMap((f) => f.parents || []))].slice(0, 100);
    const out = [];
    for (const id of parents) {
      try {
        const f = await getFile(id, 'id,name,mimeType,trashed');
        if (f.trashed || f.mimeType !== FOLDER || /^mainossarjat|^kokoaja$/i.test(f.name) || / - \d{4}-\d{2}-\d{2}$/.test(f.name)) continue;
        out.push({ id: f.id, name: f.name });
      } catch (err) {
        if (!(err instanceof DriveError)) throw err;
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name, 'fi'));
    brandCache = { until: Date.now() + 5 * 60 * 1000, list: out };
    return out;
  }

  /** Brändikansio tai null, jos sitä ei löydy. */
  async function brandFolderOrNull(brand) {
    try {
      return await findBrandFolder(brand);
    } catch (err) {
      if (err instanceof DriveError && err.status === 404) return null;
      throw err;
    }
  }

  /** Kokoaja/Logot-kansio. create=false palauttaa null, jos kansiota ei ole. */
  async function logoFolder(create) {
    const root = await rootFolder();
    if (create) return ensureFolder(LOGO_FOLDER, root.id);
    const found = await search(`name = ${q(LOGO_FOLDER)} and mimeType = ${q(FOLDER)} and ${q(root.id)} in parents and trashed = false`);
    return found[0] || null;
  }

  /** Brändille ladatut logot kansiossa (uusin ensin). */
  async function uploadedLogos(folderId, prefix) {
    const list = await search(`${q(folderId)} in parents and trashed = false`, 'id,name,mimeType,createdTime');
    return list
      .filter((f) => /^image\//.test(f.mimeType) && f.name.toLowerCase().startsWith(prefix.toLowerCase() + '.'))
      .sort((a, b) => String(b.createdTime || '').localeCompare(String(a.createdTime || '')));
  }

  const logoPrefix = (brand, inBrandFolder, variant = 'main') => {
    const v = LOGO_VARIANTS[variant] || LOGO_VARIANTS.main;
    return inBrandFolder ? (v.brand ? `Logo (ladattu${v.brand})` : UPLOADED_LOGO) : `${safeName(brand, 60)} - ${v.logot}`;
  };

  /**
   * Tallentaa brändin logon: brändikansioon nimellä "Logo (ladattu)", tai jos brändikansiota ei ole
   * (tai sinne ei voi kirjoittaa), kansioon Kokoaja/Logot nimellä "<Brändi> - logo". Edellinen
   * ladattu logo siirretään roskakoriin, joten brändillä on aina yksi ladattu logo.
   */
  async function saveLogo(brand, contentType, data, variant = 'main') {
    const ext = LOGO_TYPES[contentType];
    if (!ext) throw new DriveError('Logon pitää olla PNG, SVG, JPG tai WebP. Suositus: läpinäkyvä PNG.');
    checkBytes(data);
    if (safeName(brand, 60).length < 2) throw new DriveError('Anna ensin sivuston osoite tai brändin nimi.');
    const targets = [];
    const bf = await brandFolderOrNull(brand);
    if (bf) targets.push({ id: bf.id, path: bf.name, prefix: logoPrefix(brand, true, variant) });
    let saved = null;
    let target = null;
    for (const t of targets) {
      try {
        saved = await uploadTo(t.id, `${t.prefix}.${ext}`, contentType, data);
        target = t;
        break;
      } catch (err) {
        if (!(err instanceof DriveError)) throw err;
        // brändikansioon ei voi kirjoittaa (esim. jaettu kansio): tallennetaan Kokoaja/Logot-kansioon
      }
    }
    if (!saved) {
      const lf = await logoFolder(true);
      target = { id: lf.id, path: `${ROOT_FOLDER}/${LOGO_FOLDER}`, prefix: logoPrefix(brand, false, variant) };
      saved = await uploadTo(target.id, `${target.prefix}.${ext}`, contentType, data);
    }
    for (const old of await uploadedLogos(target.id, target.prefix)) {
      if (old.id === saved.id) continue;
      await call(`${API}/files/${encodeURIComponent(old.id)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }).catch(() => {});
    }
    return { id: saved.id, name: saved.name, folder: target.path, url: imageUrl(saved.id) };
  }

  /** Brändille aiemmin ladattu logo (brändikansio ensin, sitten Kokoaja/Logot) tai null. */
  async function findLogo(brand, variant = 'main') {
    if (safeName(brand, 60).length < 2) return null;
    const bf = await brandFolderOrNull(brand);
    if (bf) {
      const [f] = await uploadedLogos(bf.id, logoPrefix(brand, true, variant));
      if (f) return { id: f.id, name: f.name, folder: bf.name, url: imageUrl(f.id) };
    }
    const lf = await logoFolder(false);
    if (lf) {
      const [f] = await uploadedLogos(lf.id, logoPrefix(brand, false, variant));
      if (f) return { id: f.id, name: f.name, folder: `${ROOT_FOLDER}/${LOGO_FOLDER}`, url: imageUrl(f.id) };
    }
    return null;
  }

  /** Taulukon kaikki välilehdet: { välilehti: rivit[][] }. */
  async function readSheet(id) {
    const meta = await call(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties.title`);
    const titles = (meta.sheets || []).map((s) => s.properties.title).slice(0, 12);
    if (!titles.length) return {};
    const p = new URLSearchParams();
    for (const t of titles) p.append('ranges', `'${t.replace(/'/g, "''")}'`);
    const data = await call(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchGet?${p}`);
    const out = {};
    (data.valueRanges || []).forEach((v, i) => (out[titles[i]] = v.values || []));
    return out;
  }

  /** Google-dokumentti tekstinä. */
  const readDoc = (id) => call(`${API}/files/${encodeURIComponent(id)}/export?mimeType=text/plain`, {}, 'text');

  /** Kuvan tavut. Suuret kuvat haetaan pienennettyinä (pikkukuva 1600 px). */
  async function imageBytes(id) {
    const f = await getFile(id, 'id,mimeType,size,thumbnailLink');
    if (!/^image\//.test(f.mimeType)) throw new DriveError('Ei kuva.', 404);
    if (Number(f.size) > 3 * 1024 * 1024 && f.thumbnailLink) {
      try {
        const r = await call(f.thumbnailLink.replace(/=s\d+$/, '') + '=s1600', {}, 'raw');
        return { contentType: r.headers.get('content-type') || 'image/jpeg', data: Buffer.from(await r.arrayBuffer()) };
      } catch {
        // pikkukuva ei onnistunut: haetaan alkuperäinen
      }
    }
    const r = await call(`${API}/files/${encodeURIComponent(id)}?alt=media`, {}, 'raw');
    return { contentType: f.mimeType, data: Buffer.from(await r.arrayBuffer()) };
  }

  /** Allekirjoitettu osoite, jolla selain ja mainosten renderöinti saavat Drive-kuvan kokoajan kautta. */
  function imageUrl(id) {
    const sig = crypto.createHmac('sha256', signKey).update(String(id)).digest('base64url').slice(0, 22);
    return `${publicUrl}/api/drive/images/${encodeURIComponent(id)}?s=${sig}`;
  }

  function verifyImage(id, sig) {
    const want = crypto.createHmac('sha256', signKey).update(String(id)).digest('base64url').slice(0, 22);
    return typeof sig === 'string' && sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  }

  return {
    authUrl,
    handleCallback,
    status,
    disconnect,
    campaignFolder,
    assertCampaignFolder,
    subfolder,
    replaceFile,
    upload,
    listImages,
    findBrandFolder,
    listBrands,
    saveLogo,
    findLogo,
    children,
    readSheet,
    readDoc,
    imageBytes,
    imageUrl,
    verifyImage,
    MIME: { FOLDER, SHEET, DOC },
  };
}

module.exports = { createDrive, DriveError, campaignFolderName, brandFromUrl, safeName, MAX_UPLOAD };
