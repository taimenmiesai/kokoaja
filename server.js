'use strict';

const path = require('node:path');
const express = require('express');
const { parseUserUrl, checkHost, UrlError } = require('./lib/urlguard');
const { createStore } = require('./lib/store');
const { createDalton } = require('./lib/dalton');
const { createClaude } = require('./lib/claude');
const { createQueueClaude } = require('./lib/queue');
const { createPipeline } = require('./lib/pipeline');
const { createRoutine } = require('./lib/routine');
const { GOALS } = require('./lib/agents');
const { CHANNELS, TEMPLATES, IMAGE_SIZES, VIDEO_SIZES, VIDEO_PER, parseOptions, OptionsError, defaultSchedule, isoToHelsinki } = require('./lib/options');

const PORT = Number(process.env.PORT) || 3000;
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_URLS === '1';
const MAX_QUEUE = 3;

function createApp({ store, pipeline, routine = null, allowPrivate = ALLOW_PRIVATE, info = {} }) {
  const app = express();
  let queued = 0;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => (req.path.startsWith('/api/tasks/') ? next() : express.json({ limit: '20kb' })(req, res, next)));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/healthz', (req, res) => res.type('text').send('ok'));

  app.get('/api/config', (req, res) => {
    const def = defaultSchedule();
    res.json({
      goals: Object.entries(GOALS).map(([key, g]) => ({ key, label: g.label })),
      channels: Object.entries(CHANNELS).map(([key, label]) => ({ key, label })),
      templates: Object.entries(TEMPLATES).map(([key, label]) => ({ key, label })),
      imageSizes: Object.entries(IMAGE_SIZES).map(([key, s]) => ({ key, label: s.label, channel: s.channel, on: s.on })),
      videoSizes: Object.entries(VIDEO_SIZES).map(([key, s]) => ({ key, label: s.label })),
      videoPer: Object.entries(VIDEO_PER).map(([key, label]) => ({ key, label })),
      video: Boolean(info.video),
      // Lomakkeen oletusajat Suomen aikaa (datetime-local-muoto).
      scheduleDefaults: { start: isoToHelsinki(def.start), end: isoToHelsinki(def.end), emailSendAt: isoToHelsinki(def.emailSendAt) },
      dalton: Boolean(info.dalton),
      claude: Boolean(info.claude),
      claudeMode: pipeline.mode || 'api',
      store: store.kind,
    });
  });

  app.post('/api/campaigns', async (req, res) => {
    const body = req.body || {};
    let url;
    try {
      url = parseUserUrl(body.url);
      if (!allowPrivate) {
        const host = await checkHost(url.hostname);
        if (host === 'notfound') throw new UrlError('Osoitetta ei löytynyt. Tarkista kirjoitusasu.');
        if (host === 'private') throw new UrlError('Sisäverkon osoitteita ei voi käyttää.');
      }
    } catch (err) {
      if (err instanceof UrlError) return res.status(400).json({ error: err.message });
      throw err;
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
    const { campaign, done } = await pipeline.start({ url: url.href, theme, goal, ...options });
    done.finally(() => queued--);
    // Jonotilassa uusi kampanja käynnistää Claude-ajon, ellei ajo ole jo käynnissä.
    if (routine && pipeline.mode === 'queue') routine.fire(`Uusi kampanja ${campaign.id}: ${url.href}`);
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

  app.get('/api/campaigns', async (req, res) => {
    res.json({ campaigns: await store.list(200) });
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

  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

  app.use((err, req, res, next) => {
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
  const { renderCreative, renderEmail } = require('./lib/render');
  const { renderVideo, hasFfmpeg } = require('./lib/video');
  const video = hasFfmpeg();
  const pipeline = createPipeline({ store, claude, dalton, collectProfile, renderCreative, renderEmail, renderVideo: video ? renderVideo : null, allowPrivate: ALLOW_PRIVATE });
  const routine = claude.mode === 'queue' ? createRoutine() : null;
  const app = createApp({ store, pipeline, routine, info: { claude, dalton, video } });
  app.listen(PORT, () => {
    console.log(`Kokoaja käynnissä portissa ${PORT}. Arkisto: ${store.kind}.`);
    if (claude.mode === 'queue') console.log('ANTHROPIC_API_KEY puuttuu: tekstit kirjoittaa ajastettu Claude-ajo (/api/tasks).');
    if (claude.mode === 'queue') console.log(routine ? 'Uusi kampanja käynnistää Claude-ajon (ROUTINE_TOKEN).' : 'ROUTINE_TOKEN puuttuu: Claude-ajo pitää käynnistää käsin.');
    if (!video) console.warn('ffmpeg puuttuu: videomainoksia ei tehdä.');
    if (!dalton) console.warn('DALTON_URL puuttuu: kampanjat tehdään ilman sivutarkastusta.');
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { createApp };
