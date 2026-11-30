'use strict';

const { withPage } = require('./browser');
const { SIZES, creativeHtml, fitInPage } = require('./creative');

async function settle(page) {
  await page.evaluate(async () => {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]);
    await Promise.all(
      [...document.images].map((i) =>
        i.complete ? 0 : new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); setTimeout(r, 8000); })
      )
    );
  });
}

/** Renderöi yhden mainoskuvan PNG:ksi. */
async function renderCreative(ad, format, ctx, { allowPrivate = false } = {}) {
  const [width, height] = SIZES[format];
  return withPage(
    async (page) => {
      await page.setContent(creativeHtml(ad, format, ctx), { waitUntil: 'load', timeout: 30_000 }).catch(() => {});
      await settle(page);
      await page.evaluate(fitInPage);
      return page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
    },
    { allowPrivate, viewport: { width, height } }
  );
}

/** Kuvakaappaukset uutiskirjeestä työpöydällä ja mobiilissa. */
async function renderEmail(html, { allowPrivate = false } = {}) {
  const shot = (width) =>
    withPage(
      async (page) => {
        await page.setContent(html, { waitUntil: 'load', timeout: 30_000 }).catch(() => {});
        await settle(page);
        return page.screenshot({ type: 'jpeg', quality: 82, fullPage: true });
      },
      { allowPrivate, viewport: { width, height: 900 } }
    );
  return { desktop: await shot(820), mobile: await shot(390) };
}

module.exports = { renderCreative, renderEmail };
