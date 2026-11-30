'use strict';

const path = require('node:path');
const express = require('express');
const { createAuth } = require('./lib/auth');
const { parseUserUrl, checkHost, UrlError } = require('./lib/urlguard');
const { createStore } = require('./lib/store');
const { createDalton } = require('./lib/dalton');
const { createClaude } = require('./lib/claude');
const { createPipeline } = require('./lib/pipeline');
const { GOALS } = require('./lib/agents');

const PORT = Number(process.env.PORT) || 3000;
const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE_URLS === '1';
const MAX_QUEUE = 3;

function createApp({ store, pipeline, password, allowPrivate = ALLOW_PRIVATE, info = {} }) {
  const app = express();
  const auth = createAuth(password);
  let queued = 0;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/healthz', (req, res) => res.type('text').send('ok'));
  app.get('/api/session', auth.session);
  app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);

  app.get('/api/config', auth.requireAuth, (req, res) => {
    res.json({
      goals: Object.entries(GOALS).map(([key, g]) => ({ key, label: g.label })),
      dalton: Boolean(info.dalton),
      claude: Boolean(info.claude),
      store: store.kind,
    });
  });

  app.post('/api/campaigns', auth.requireAuth, async (req, res) => {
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
    if (queued >= MAX_QUEUE) return res.status(503).json({ error: 'Jonossa on jo useampi kampanja. Odota, että ne valmistuvat.' });
    queued++;
    const { campaign, done } = await pipeline.start({ url: url.href, theme, goal });
    done.finally(() => queued--);
    res.status(202).json({ id: campaign.id });
  });

  app.get('/api/campaigns', auth.requireAuth, async (req, res) => {
    res.json({ campaigns: await store.list(200) });
  });

  app.get('/api/campaigns/:id', auth.requireAuth, async (req, res) => {
    const c = await store.get(req.params.id);
    if (!c) return res.status(404).json({ error: 'Kampanjaa ei löytynyt.' });
    res.json(c);
  });

  app.get('/api/campaigns/:id/files/:name', auth.requireAuth, async (req, res) => {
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
  const claude = createClaude();
  const dalton = createDalton({ baseUrl: process.env.DALTON_URL, password: process.env.DALTON_PASSWORD });
  const { collectProfile } = require('./lib/profile');
  const { renderCreative, renderEmail } = require('./lib/render');
  const pipeline = createPipeline({ store, claude, dalton, collectProfile, renderCreative, renderEmail, allowPrivate: ALLOW_PRIVATE });
  const app = createApp({ store, pipeline, password: process.env.KOKOAJA_PASSWORD, info: { claude, dalton } });
  app.listen(PORT, () => {
    console.log(`Kokoaja käynnissä portissa ${PORT}. Arkisto: ${store.kind}.`);
    if (!claude) console.warn('ANTHROPIC_API_KEY puuttuu: kampanjoita ei voi luoda.');
    if (!dalton) console.warn('DALTON_URL puuttuu: kampanjat tehdään ilman sivutarkastusta.');
    if (!process.env.KOKOAJA_PASSWORD) console.warn('KOKOAJA_PASSWORD puuttuu: sivusto on kaikille avoin.');
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { createApp };
