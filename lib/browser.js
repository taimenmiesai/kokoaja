'use strict';

const { chromium } = require('playwright');
const { isHostAllowed } = require('./urlguard');

// Ilmaisessa Render-palvelussa on 512 Mt muistia, joten selain on yksi ja sivuja
// käsitellään yksi kerrallaan.
let browserPromise = null;
let queue = Promise.resolve();

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({ args: ['--disable-dev-shm-usage'] }).catch((err) => {
      browserPromise = null;
      throw err;
    });
  }
  const b = await browserPromise;
  if (!b.isConnected()) {
    browserPromise = null;
    return getBrowser();
  }
  return b;
}

/** Ajaa työn omassa selainkontekstissa. Työt jonotetaan peräkkäin. */
function withPage(fn, { allowPrivate = false, viewport = { width: 1280, height: 900 }, deviceScaleFactor = 1 } = {}) {
  const run = queue.then(async () => {
    const browser = await getBrowser();
    const context = await browser.newContext({ viewport, deviceScaleFactor, locale: 'fi-FI' });
    if (!allowPrivate) {
      // SSRF-suoja: jokainen pyyntö, myös uudelleenohjaukset ja alaresurssit, tarkistetaan.
      await context.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return route.continue();
        if ((u.protocol === 'http:' || u.protocol === 'https:') && (await isHostAllowed(u.hostname))) return route.continue();
        return route.abort('blockedbyclient');
      });
    }
    const page = await context.newPage();
    try {
      return await fn(page, context);
    } finally {
      await context.close().catch(() => {});
    }
  });
  queue = run.catch(() => {});
  return run;
}

/**
 * Sulkee selaimen ja ajaa työn jonossa niin, ettei mikään avaa selainta sen aikana.
 * Muistia vievät työt (videon koodaus) eivät mahdu 512 megatavuun selaimen rinnalla.
 */
function withBrowserClosed(fn) {
  const run = queue.then(async () => {
    await closeBrowser();
    return fn();
  });
  queue = run.catch(() => {});
  return run;
}

async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    browserPromise = null;
    if (b) await b.close().catch(() => {});
  }
}

module.exports = { withPage, withBrowserClosed, closeBrowser };
