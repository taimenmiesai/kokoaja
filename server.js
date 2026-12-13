'use strict';

const path = require('node:path');
const express = require('express');
const { parseUserUrl, checkHost, UrlError } = require('./lib/urlguard');
const { createStore, hasVideos } = require('./lib/store');
const { createDalton } = require('./lib/dalton');
const { createClaude } = require('./lib/claude');
const { createQueueClaude } = require('./lib/queue');
const { createPipeline, brandNames } = require('./lib/pipeline');
const { createRoutine } = require('./lib/routine');
const { GOALS } = require('./lib/agents');
const { createAuth } = require('./lib/auth');
const BS = require('./lib/brandSettings');
const { brandDefaults } = require('./lib/brand');
const { DriveError, brandFromUrl, MAX_UPLOAD } = require('./lib/gdrive');
const { CHANNELS, TEMPLATES, IMAGE_SIZES, parseOptions, OptionsError, defaultSchedule, isoToHelsinki } = require('./lib/options');
const { newDraft, applyDraftEdits, cleanPrefill } = require('./lib/draft');
const { saveToDrive } = require('./lib/campaignExport');

const PORT = Number(process.env.PORT) || 3000;
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_URLS === '1';
const MAX_QUEUE = 3;

/** Onko syöte osoite (sisältää pisteen, ei välilyöntejä) vai brändin nimi. */
const looksLikeUrl = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || (/\.[a-z]{2,}(\/|$|:)/i.test(s) && !/\s/.test(s));

/** Brändin nimi lomakkeen kentästä: osoitteesta verkkotunnus (www.puuverstas.fi → Puuverstas), muuten nimi sellaisenaan. */
function brandOf(target) {
  const t = String(target || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!looksLikeUrl(t)) return t;
  try {
    return brandFromUrl(parseUserUrl(t).href);
  } catch {
    return '';
  }
}

/** Tarkistaa käyttäjän osoitteen ja sen, ettei se ole sisäverkossa. */
async function checkedUrl(input, allowPrivate) {
  const url = parseUserUrl(input);
  if (!allowPrivate) {
    const host = await checkHost(url.hostname);
    if (host === 'notfound') throw new UrlError('Osoitetta ei löytynyt. Tarkista kirjoitusasu.');
    if (host === 'private') throw new UrlError('Sisäverkon osoitteita ei voi käyttää.');
  }
  return url;
}

function createApp({ store, pipeline, routine = null, drive = null, trimImage = null, auth = null, allowPrivate = ALLOW_PRIVATE, info = {} }) {
  const app = express();
  let queued = 0;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => (req.path.startsWith('/api/tasks/') || req.path === '/api/brand-settings' ? next() : express.json({ limit: '20kb' })(req, res, next)));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/healthz', (req, res) => res.type('text').send('ok'));
  // Salasana (SITE_PASSWORD): kaikki muu paitsi avoimet reitit vaatii kirjautumisen.
  if (auth) auth.install(app, express);

  app.get('/api/config', (req, res) => {
    const def = defaultSchedule();
    res.json({
      goals: Object.entries(GOALS).map(([key, g]) => ({ key, label: g.label })),
      channels: Object.entries(CHANNELS).map(([key, label]) => ({ key, label })),
      templates: Object.entries(TEMPLATES).map(([key, label]) => ({ key, label })),
      imageSizes: Object.entries(IMAGE_SIZES).map(([key, s]) => ({ key, label: s.label, channel: s.channel, on: s.on })),
      // Lomakkeen oletusajat Suomen aikaa (datetime-local-muoto).
      scheduleDefaults: { start: isoToHelsinki(def.start), end: isoToHelsinki(def.end), emailSendAt: isoToHelsinki(def.emailSendAt) },
      dalton: Boolean(info.dalton),
      drive: Boolean(drive),
      login: Boolean(auth),
      claude: Boolean(info.claude),
      claudeMode: pipeline.mode || 'api',
      store: store.kind,
    });
  });

  app.post('/api/campaigns', async (req, res) => {
    const body = req.body || {};
    // Luonnoksesta käynnistettäessä kopioidut valinnat tulevat tallennetusta luonnoksesta.
    let draft = null;
    if (body.draftId) {
      draft = await store.get(String(body.draftId));
      if (!draft || draft.status !== 'draft') return res.status(404).json({ error: 'Luonnosta ei löytynyt. Se on ehkä jo käynnistetty tai poistettu.' });
    }
    const target = String(body.url || '').trim();
    const kind = ['tuote', 'arvostelu'].includes(body.kind) ? body.kind : null;
    const reviewType = kind === 'arvostelu' ? (body.reviewType === 'tuote' ? 'tuote' : 'yritys') : null;
    const pageWord = kind === 'arvostelu' && reviewType === 'yritys' ? 'verkkokaupan' : 'tuotesivun';
    let url = null;
    let brand = null;
    let landingUrl = null;
    try {
      if (!target) throw new UrlError(kind ? `Anna ${pageWord} osoite.` : 'Anna sivuston osoite tai brändin nimi.');
      if (kind && !looksLikeUrl(target)) throw new UrlError(pageWord === 'verkkokaupan' ? 'Anna verkkokaupan osoite (esim. https://kauppa.fi).' : 'Anna tuotesivun osoite (esim. https://kauppa.fi/products/tuote).');
      if (looksLikeUrl(target)) url = await checkedUrl(target, allowPrivate);
      else {
        brand = target.replace(/\s+/g, ' ').slice(0, 80);
        if (brand.length < 2) throw new UrlError('Anna sivuston osoite tai brändin nimi.');
        if (!drive) throw new UrlError('Brändin nimellä voi tehdä kampanjan vasta, kun Google Drive on otettu käyttöön (GOOGLE_CLIENT_ID).');
        if (!(await drive.status()).connected) throw new UrlError('Yhdistä Google Drive ensin, jotta brändin tiedot voidaan lukea.');
      }
      if (String(body.landingUrl || '').trim()) {
        try {
          landingUrl = (await checkedUrl(body.landingUrl, allowPrivate)).href;
        } catch (err) {
          if (err instanceof UrlError) throw new UrlError('Kohdelinkki: ' + err.message);
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof UrlError) return res.status(400).json({ error: err.message });
      throw err;
    }
    let uploadFolder = null;
    if (body.uploadFolder) {
      if (!drive) return res.status(400).json({ error: 'Google Drive ei ole käytössä.' });
      try {
        const f = await drive.assertCampaignFolder(String(body.uploadFolder));
        uploadFolder = { id: f.id, name: f.name, path: `Kokoaja/${f.name}`, url: `https://drive.google.com/drive/folders/${f.id}` };
      } catch (err) {
        if (err instanceof DriveError) return res.status(err.status).json({ error: err.message });
        throw err;
      }
    }
    const theme = String(body.theme || '').trim().slice(0, 200);
    const goal = GOALS[body.goal] ? body.goal : 'liikenne';
    let options;
    try {
      options = parseOptions(body);
    } catch (err) {
      if (err instanceof OptionsError) return res.status(400).json({ error: err.message });
      throw err;
    }
    if (queued >= MAX_QUEUE) return res.status(503).json({ error: 'Jonossa on jo useampi kampanja. Odota, että ne valmistuvat.' });
    queued++;
    // Tuotemainoksen brändi (valinnainen): brändin määritykset ja logo haetaan tällä nimellä.
    const brandKey = kind ? String(body.brand || '').replace(/\s+/g, ' ').trim().slice(0, 80) || null : null;
    const fromDraft = draft ? { prefill: cleanPrefill((draft.draft && draft.draft.prefill) || {}), copiedFrom: draft.draftOf || null } : {};
    const { campaign, done } = await pipeline.start({ kind, ...(reviewType ? { reviewType } : {}), url: url ? url.href : '', brand, brandKey, landingUrl: kind ? null : landingUrl, uploadFolder, theme: kind ? '' : theme, goal, ...options, ...fromDraft });
    done.finally(() => queued--);
    if (draft) await store.remove(draft.id).catch((err) => console.error('Luonnoksen poisto epäonnistui:', err.message));
    // Jonotilassa uusi kampanja käynnistää Claude-ajon, ellei ajo ole jo käynnissä.
    if (routine && pipeline.mode === 'queue') routine.fire(`Uusi kampanja ${campaign.id}: ${url ? url.href : brand}`);
    res.status(202).json({ id: campaign.id });
  });

  // Claude-ajon rajapinta (jonotila): hae seuraava tekstitehtävä ja palauta vastaus.
  // ?wait=sekunnit odottaa enintään niin kauan, että tehtävä ilmestyy.
  app.get('/api/tasks/next', async (req, res) => {
    if (!pipeline.nextTask) return res.json({ task: null });
    const until = Date.now() + Math.min(Math.max(Number(req.query.wait) || 0, 0), 120) * 1000;
    if (routine) routine.pollStarted();
    try {
      for (;;) {
        const task = await pipeline.nextTask();
        if (task || Date.now() >= until || req.socket.destroyed) return res.json({ task });
        await new Promise((r) => setTimeout(r, 2000));
      }
    } finally {
      if (routine) routine.pollEnded();
    }
  });

  app.post('/api/tasks/:id', express.json({ limit: '1mb' }), async (req, res) => {
    if (!pipeline.answerTask) return res.status(404).json({ error: 'Jonotila ei ole käytössä.' });
    const r = await pipeline.answerTask(req.params.id, (req.body || {}).output);
    if (!r.ok) return res.status(r.status).json({ error: r.error, issues: r.issues || [] });
    r.done.catch((err) => console.error('Kampanjan jatkaminen epäonnistui:', err));
    res.json({ ok: true });
  });

  // Käyttäjän valinta pysähdyksessä: kampanjarunko (uusi/jatka) ja sivuprofiili (hyvaksy/hylkaa).
  app.post('/api/campaigns/:id/review', async (req, res) => {
    const b = req.body || {};
    const product = b.product && typeof b.product === 'object' ? b.product : null;
    const reviews = b.reviews && typeof b.reviews === 'object' ? b.reviews : null;
    const r = await pipeline.review(req.params.id, { step: String(b.step || ''), action: String(b.action || ''), note: String(b.note || ''), exclude: Array.isArray(b.exclude) ? b.exclude.slice(0, 50).map(String) : [], ...(product ? { product } : {}), ...(reviews ? { reviews } : {}) });
    if (!r.ok) return res.status(r.status).json({ error: r.error });
    r.done.catch((err) => console.error('Kampanjan jatkaminen epäonnistui:', err));
    // Jonotilassa seuraavat tekstit kirjoittaa Claude-ajo, ellei se ole jo käynnissä.
    if (r.needsClaude && routine && pipeline.mode === 'queue') routine.fire(`Kampanja ${req.params.id}: ${b.action === 'uusi' ? 'uusi runko' : 'sivuprofiili hyväksytty'}`);
    res.json({ ok: true });
  });

  // Tuotemainoksen taustakuva omalta koneelta tarkistusvaiheessa. Tallennetaan kampanjaan ja,
  // jos Google Drive on yhdistetty, myös kampanjan kansioon Driveen.
  const BG_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  app.post('/api/campaigns/:id/background', express.raw({ type: 'image/*', limit: MAX_UPLOAD }), async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    const holder = c.kind === 'arvostelu' ? 'reviewAd' : 'product';
    if (!['tuote', 'arvostelu'].includes(c.kind) || c.status !== 'review' || c.review !== c.kind) return res.status(409).json({ error: 'Taustakuvan voi ladata vain tuotetietojen tai arvostelujen tarkistuksessa.' });
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    if (!BG_TYPES[type] || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Taustakuvan pitää olla JPG, PNG tai WebP.' });
    const list = (c[holder] && c[holder].uploadedBackgrounds) || [];
    if (list.length >= 5) return res.status(400).json({ error: 'Taustakuvia voi ladata enintään viisi.' });
    const name = `tausta-${list.length + 1}.${BG_TYPES[type]}`;
    await store.putAsset(c.id, name, type, req.body);
    const src = `asset:${c.id}/${name}`;
    let drivePath = null;
    if (drive) {
      try {
        if ((await drive.status()).connected) {
          const folder = c.uploadFolder || (await drive.campaignFolder({ brand: c.brandKey || brandFromUrl(c.url), theme: c.kind === 'arvostelu' ? 'arvostelumainos' : 'tuotemainos' }));
          await drive.upload(folder.id, String(req.query.name || name).slice(0, 120), type, req.body);
          drivePath = folder.path || (folder.name ? `Kokoaja/${folder.name}` : null);
        }
      } catch (err) {
        if (!(err instanceof DriveError)) console.error('Taustakuvan tallennus Driveen epäonnistui:', err.message);
      }
    }
    const fresh = await store.get(c.id);
    fresh[holder] = { ...fresh[holder], uploadedBackgrounds: [...((fresh[holder] && fresh[holder].uploadedBackgrounds) || []), src] };
    await store.save(fresh);
    res.json({ src, preview: `/api/campaigns/${encodeURIComponent(c.id)}/files/${name}`, drive: drivePath });
  });

  app.get('/api/campaigns', async (req, res) => {
    res.json({ campaigns: await store.list(200) });
  });

  // Siivous: arkistointi piilottaa kampanjan listasta ja kalenterista, poisto poistaa sen kokoajan
  // tietokannasta. Drive-kansioihin ei kosketa, eikä videoita sisältäviä kampanjoita poisteta.
  app.post('/api/campaigns/:id/archive', async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    const on = (req.body || {}).archived !== false;
    if (on && (c.status === 'running' || c.status === 'waiting')) return res.status(409).json({ error: 'Kampanja on vielä kesken. Arkistoi se, kun luonti on päättynyt.' });
    c.archived = on;
    c.archivedAt = on ? new Date().toISOString() : null;
    await store.save(c);
    res.json({ ok: true, archived: on });
  });

  // Monista luonnokseksi: kampanjan syötteet uudeksi luonnokseksi. Ajoa ei käynnistetä.
  app.post('/api/campaigns/:id/duplicate', async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    const d = newDraft(c);
    await store.save(d);
    res.status(201).json({ id: d.id });
  });

  // Luonnoksen tallennus ennen käynnistystä.
  app.put('/api/campaigns/:id/draft', async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Luonnosta ei löytynyt.' });
    if (c.status !== 'draft') return res.status(409).json({ error: 'Tämä ei ole luonnos. Se on ehkä jo käynnistetty.' });
    await store.save(applyDraftEdits(c, req.body || {}));
    res.json({ ok: true });
  });

  app.delete('/api/campaigns/:id', async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    if (c.status === 'running' || c.status === 'waiting') return res.status(409).json({ error: 'Kampanja on vielä kesken, joten sitä ei voi poistaa.' });
    if (hasVideos(c)) return res.status(409).json({ error: 'Kampanjassa on videoita, joita ei poisteta. Voit arkistoida sen.' });
    await store.remove(c.id);
    res.json({ ok: true });
  });

  app.get('/api/campaigns/:id', async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    res.json(c);
  });

  app.get('/api/campaigns/:id/files/:name', async (req, res) => {
    const a = await store.getAsset(req.params.id, req.params.name);
    if (!a) return res.status(404).json({ error: 'Tiedostoa ei löytynyt.' });
    res.setHeader('Content-Type', a.contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    // HTML näytetään vain tekstinä tai ladattavana, ei koskaan suoritettavana sivuna tässä osoitteessa.
    if (a.contentType.startsWith('text/html')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; sandbox");
    }
    if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${req.params.id}-${req.params.name}"`);
    res.send(Buffer.from(a.data));
  });

  // ---------- Google Drive ----------
  const driveErr = (res, err) => {
    if (err instanceof DriveError) return res.status(err.status).json({ error: err.message });
    throw err;
  };

  // Brändilista lomakkeelle: Driven brändikansiot ja brändit, joille on jo tehty kampanja.
  app.get('/api/brands', async (req, res) => {
    const byName = new Map();
    const add = (name, source, id = null) => {
      const key = String(name || '').trim().toLowerCase().replace(/\s+(oy|oyj|ab|ky|tmi|ltd)$/, '');
      if (!key) return;
      const old = byName.get(key) || { name: String(name).trim(), drive: false, campaigns: 0 };
      if (source === 'drive') Object.assign(old, { drive: true, folderId: id, name: String(name).trim() });
      else old.campaigns++;
      byName.set(key, old);
    };
    let driveError = null;
    if (drive) {
      try {
        if ((await drive.status()).connected) for (const b of await drive.listBrands()) add(b.name, 'drive', b.id);
      } catch (err) {
        if (!(err instanceof DriveError)) throw err;
        driveError = err.message;
      }
    }
    // Kampanjoiden brändit; osoitteella tehdyistä sivuston nimellä (sama nimi, jolla asetukset haetaan).
    for (const c of await store.list(500)) {
      const n = brandNames(c)[0];
      if (n) add(n, 'campaign');
    }
    const brands = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'fi'));
    for (const b of brands) {
      const saved = await store.getSetting(BS.settingKey(b.name));
      b.edited = Boolean(saved && !BS.isEmpty(saved));
    }
    res.json({ brands, driveError });
  });

  // Brändin omat määritykset (Asetukset → Brändit → Muokkaa). Tallennetaan kokoajan tietokantaan;
  // Driven taulukon arvot palautetaan esitäyttöä varten.
  app.get('/api/brand-settings', async (req, res) => {
    const name = brandOf(req.query.name);
    if (name.length < 2) return res.status(400).json({ error: 'Anna brändin nimi.' });
    const saved = (await store.getSetting(BS.settingKey(name))) || null;
    // lite: vain tallennetut määritykset (Uusi kampanja -lomakkeen kohdesivut), ei Drive-hakua.
    if (req.query.lite) return res.json({ name, saved });
    let defaults = null;
    let driveError = null;
    let logos = null;
    if (drive) {
      try {
        if ((await drive.status()).connected) {
          defaults = await brandDefaults(drive, name).catch((err) => {
            if (err instanceof DriveError && err.status === 404) return null; // ei brändikansiota
            throw err;
          });
          logos = { logo: await drive.findLogo(name), logoOnDark: await drive.findLogo(name, 'dark'), logoWide: await drive.findLogo(name, 'wide'), logoWideOnDark: await drive.findLogo(name, 'wideDark') };
        }
      } catch (err) {
        if (!(err instanceof DriveError)) throw err;
        driveError = err.message;
      }
    }
    res.json({ name, saved, defaults, logos, driveError, roles: BS.ROLES, limits: BS.LIMITS });
  });

  app.put('/api/brand-settings', express.json({ limit: '200kb' }), async (req, res) => {
    const name = brandOf(req.query.name);
    if (name.length < 2) return res.status(400).json({ error: 'Anna brändin nimi.' });
    const { settings, errors } = BS.sanitize(req.body || {});
    const empty = BS.isEmpty(settings);
    await store.setSetting(BS.settingKey(name), empty ? null : { ...settings, name, updatedAt: new Date().toISOString() });
    res.json({ name, saved: empty ? null : settings, errors });
  });

  app.get('/api/drive/status', async (req, res) => {
    if (!drive) return res.json({ configured: false, connected: false });
    res.json(await drive.status());
  });

  app.get('/oauth/google/start', (req, res) => {
    if (!drive) return res.status(404).type('text').send('Google Drive ei ole käytössä (GOOGLE_CLIENT_ID).');
    res.redirect(drive.authUrl());
  });

  app.get('/oauth/google/callback', async (req, res) => {
    if (!drive) return res.status(404).type('text').send('Google Drive ei ole käytössä.');
    try {
      await drive.handleCallback({ code: String(req.query.code || ''), state: String(req.query.state || ''), error: req.query.error ? String(req.query.error) : null });
      res.redirect('/#/?drive=ok');
    } catch (err) {
      if (!(err instanceof DriveError)) console.error(err);
      res.redirect('/#/?drive=virhe&viesti=' + encodeURIComponent(err instanceof DriveError ? err.message : 'Yhdistäminen epäonnistui.'));
    }
  });

  app.post('/api/drive/disconnect', async (req, res) => {
    if (!drive) return res.status(404).json({ error: 'Google Drive ei ole käytössä.' });
    await drive.disconnect();
    res.json({ ok: true });
  });

  /** Luo tai hakee kampanjan kuvakansion Kokoaja/<brändi - kampanja - pvm>. */
  // Tallenna Driveen: kampanjan koko paketti (kuvat, uutiskirjeet, tekstit) kampanjakansioon.
  // Tallennus tehdään taustalla; edistyminen haetaan GET-kutsulla.
  const driveJobs = new Map();
  const jobView = (j) => (j ? { status: j.status, done: j.done, total: j.total, error: j.error || null, result: j.result || null } : { status: 'idle' });
  app.get('/api/campaigns/:id/drive', async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    const j = driveJobs.get(c.id);
    res.json(j ? jobView(j) : { status: c.driveExport ? 'saved' : 'idle', result: c.driveExport || null });
  });
  app.post('/api/campaigns/:id/drive', async (req, res) => {
    if (!drive) return res.status(404).json({ error: 'Google Drive ei ole käytössä.' });
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    if (!['done', 'failed', 'stopped'].includes(c.status) || !c.strategy) return res.status(409).json({ error: 'Kampanjaa ei ole vielä luotu loppuun.' });
    if (!(await drive.status()).connected) return res.status(409).json({ error: 'Yhdistä Google Drive ensin (Asetukset).' });
    const running = driveJobs.get(c.id);
    if (running && running.status === 'running') return res.status(202).json(jobView(running));
    const theme = c.theme || (c.kind === 'arvostelu' ? 'arvostelumainos' : c.kind === 'tuote' ? 'tuotemainos' : c.title || '');
    const job = { status: 'running', done: 0, total: 0 };
    driveJobs.set(c.id, job);
    saveToDrive({ ...c, theme }, { drive, store, brand: brandNames(c)[0] || brandFromUrl(c.url) || 'Kampanja', onProgress: (d, t) => Object.assign(job, { done: d, total: t }) })
      .then(async (result) => {
        job.status = 'saved';
        job.result = result;
        const fresh = await store.get(c.id);
        if (fresh) await store.save({ ...fresh, driveExport: result });
      })
      .catch((err) => {
        job.status = 'error';
        job.error = err instanceof DriveError ? err.message : 'Tallennus Driveen epäonnistui.';
        if (!(err instanceof DriveError)) console.error('Drive-tallennus:', err);
      });
    res.status(202).json(jobView(job));
  });

  app.post('/api/drive/folders', async (req, res) => {
    if (!drive) return res.status(404).json({ error: 'Google Drive ei ole käytössä.' });
    const body = req.body || {};
    const brand = brandOf(body.target);
    if (!brand) return res.status(400).json({ error: 'Anna ensin sivuston osoite tai brändin nimi.' });
    try {
      res.json(await drive.campaignFolder({ brand, theme: String(body.theme || '').trim() }));
    } catch (err) {
      driveErr(res, err);
    }
  });

  /** Tallentaa yhden kuvan kampanjan kuvakansioon. Runko on kuvan tavut. */
  app.post('/api/drive/folders/:id/files', express.raw({ type: 'image/*', limit: MAX_UPLOAD }), async (req, res) => {
    if (!drive) return res.status(404).json({ error: 'Google Drive ei ole käytössä.' });
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Lähetä kuva.' });
    try {
      const f = await drive.upload(req.params.id, String(req.query.name || 'kuva'), String(req.headers['content-type'] || '').split(';')[0].trim(), req.body);
      res.json(f);
    } catch (err) {
      driveErr(res, err);
    }
  });

  /** Brändille aiemmin ladattu logo (muistetaan saman brändin seuraaviin kampanjoihin). */
  app.get('/api/drive/logo', async (req, res) => {
    if (!drive) return res.status(404).json({ error: 'Google Drive ei ole käytössä.' });
    const brand = brandOf(req.query.target);
    if (brand.length < 2) return res.json({ brand, logo: null, logoOnDark: null });
    try {
      res.json({ brand, logo: await drive.findLogo(brand), logoOnDark: await drive.findLogo(brand, 'dark') });
    } catch (err) {
      driveErr(res, err);
    }
  });

  /** Tallentaa brändin logon brändikansioon (tai Kokoaja/Logot). Runko on kuvan tavut. */
  app.post('/api/drive/logo', express.raw({ type: 'image/*', limit: MAX_UPLOAD }), async (req, res) => {
    if (!drive) return res.status(404).json({ error: 'Google Drive ei ole käytössä.' });
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'Lähetä logo kuvatiedostona.' });
    const brand = brandOf(req.query.target);
    if (brand.length < 2) return res.status(400).json({ error: 'Anna ensin sivuston osoite tai brändin nimi.' });
    try {
      let type = String(req.headers['content-type'] || '').split(';')[0].trim();
      let data = req.body;
      // Tyhjä reunus pois, jotta logo täyttää mainosten logopaikan.
      const trimmed = trimImage && /^image\/(png|webp|jpeg)$/.test(type) && data.length ? await trimImage(data, type).catch(() => null) : null;
      if (trimmed) ({ contentType: type, data } = trimmed);
      // versio=tumma: valkoinen logo tummille taustoille; vaaka ja vaaka-tumma: yksirivinen logo (story)
      const variant = { tumma: 'dark', vaaka: 'wide', 'vaaka-tumma': 'wideDark' }[req.query.versio] || 'main';
      res.json({ brand, variant, logo: await drive.saveLogo(brand, type, data, variant) });
    } catch (err) {
      driveErr(res, err);
    }
  });

  // Drive-kuvat allekirjoitetulla osoitteella: mainosten renderöinti ja esikatselu.
  const imageCache = new Map();
  app.get('/api/drive/images/:id', async (req, res) => {
    if (!drive || !drive.verifyImage(req.params.id, req.query.s)) return res.status(404).json({ error: 'Kuvaa ei löytynyt.' });
    try {
      let img = imageCache.get(req.params.id);
      if (!img) {
        img = await drive.imageBytes(req.params.id);
        imageCache.set(req.params.id, img);
        while (imageCache.size > 20) imageCache.delete(imageCache.keys().next().value);
      }
      res.setHeader('Content-Type', img.contentType);
      res.setHeader('Cache-Control', 'private, max-age=86400');
      if (img.contentType === 'image/svg+xml') res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.send(img.data);
    } catch (err) {
      driveErr(res, err);
    }
  });

  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Kuva on liian suuri (enintään 20 Mt).' });
    console.error(err);
    if (res.headersSent) return next(err);
    res.status(500).json({ error: 'Odottamaton virhe. Yritä uudelleen.' });
  });

  return app;
}

async function main() {
  const store = await createStore();
  const claude = createClaude() || createQueueClaude();
  const dalton = createDalton({ baseUrl: process.env.DALTON_URL, password: process.env.DALTON_PASSWORD });
  const { collectProfile } = require('./lib/profile');
  const { renderCreative, renderEmail, trimImage, logoTone } = require('./lib/render');
  const { createDrive } = require('./lib/gdrive');
  const { collectBrandProfile } = require('./lib/brand');
  const publicUrl = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
  const drive = createDrive({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: `${publicUrl}/oauth/google/callback`,
    publicUrl,
    store,
  });
  const { cutoutImage } = require('./lib/cutout');
  const pipeline = createPipeline({ store, claude, dalton, collectProfile, renderCreative, renderEmail, trimImage, logoTone, cutoutImage, allowPrivate: ALLOW_PRIVATE, drive, collectBrandProfile });
  const routine = claude.mode === 'queue' ? createRoutine() : null;
  const auth = createAuth(process.env.SITE_PASSWORD);
  const app = createApp({ store, pipeline, routine, drive, trimImage, auth, info: { claude, dalton } });
  app.listen(PORT, () => {
    console.log(`Kokoaja käynnissä portissa ${PORT}. Arkisto: ${store.kind}.`);
    if (claude.mode === 'queue') console.log('ANTHROPIC_API_KEY puuttuu: tekstit kirjoittaa ajastettu Claude-ajo (/api/tasks).');
    if (claude.mode === 'queue') console.log(routine ? 'Uusi kampanja käynnistää Claude-ajon (ROUTINE_TOKEN).' : 'ROUTINE_TOKEN puuttuu: Claude-ajo pitää käynnistää käsin.');
    if (!dalton) console.warn('DALTON_URL puuttuu: kampanjat tehdään ilman sivutarkastusta.');
    if (!auth) console.warn('SITE_PASSWORD puuttuu: sivusto on avoin kaikille, jotka tietävät osoitteen.');
    if (!drive) console.warn('GOOGLE_CLIENT_ID puuttuu: brändin nimellä tehtävät kampanjat ja kuvien lataus eivät ole käytössä.');
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { createApp };
