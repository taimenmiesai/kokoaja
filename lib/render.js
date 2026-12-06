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

/**
 * Rajaa logon ympäriltä tyhjän tilan (läpinäkyvä tai valkoinen reunus), jotta logo täyttää
 * mainosten logopaikan. Palauttaa { contentType: 'image/png', data } tai null, jos rajattavaa
 * ei ole tai kuvaa ei voi lukea. SVG jätetään sellaisenaan.
 */
async function trimImage(data, contentType) {
  if (!/^image\/(png|webp|jpeg)$/.test(contentType) || !data || !data.length) return null;
  const src = `data:${contentType};base64,${Buffer.from(data).toString('base64')}`;
  const out = await withPage(
    (page) =>
      page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h || w * h > 40e6) return null;
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const g = cv.getContext('2d');
        g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, w, h).data;
        let alpha = false;
        for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { alpha = true; break; }
        // Tausta: läpinäkyvä, tai läpinäkymättömässä kuvassa (lähes) valkoinen.
        const bg = alpha ? (i) => px[i + 3] < 12 : (i) => px[i] > 244 && px[i + 1] > 244 && px[i + 2] > 244;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (bg((y * w + x) * 4)) continue;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        if (x1 < 0) return null;
        const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.02);
        x0 = Math.max(0, x0 - m);
        y0 = Math.max(0, y0 - m);
        x1 = Math.min(w - 1, x1 + m);
        y1 = Math.min(h - 1, y1 + m);
        const cw = x1 - x0 + 1;
        const ch = y1 - y0 + 1;
        if (cw >= w * 0.95 && ch >= h * 0.95) return null;
        const o = document.createElement('canvas');
        o.width = cw;
        o.height = ch;
        o.getContext('2d').drawImage(cv, x0, y0, cw, ch, 0, 0, cw, ch);
        return o.toDataURL('image/png');
      }, src),
    { viewport: { width: 100, height: 100 } }
  ).catch(() => null);
  if (!out) return null;
  return { contentType: 'image/png', data: Buffer.from(out.split(',')[1], 'base64') };
}

/**
 * Logon sävy: 'dark' (tumma tai värillinen, sopii vaalealle pohjalle) tai 'light' (vaalea tai valkoinen,
 * sopii tummalle pohjalle). Lasketaan näkyvien pikselien keskimääräisestä kirkkaudesta.
 * Palauttaa null, jos kuvaa ei voi lukea.
 */
async function logoTone(data, contentType) {
  if (!/^image\/(png|webp|jpeg|svg\+xml)$/.test(contentType) || !data || !data.length) return null;
  const src = `data:${contentType};base64,${Buffer.from(data).toString('base64')}`;
  const lum = await withPage(
    (page) =>
      page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const k = Math.min(1, 400 / Math.max(img.naturalWidth || 400, img.naturalHeight || 400));
        const w = Math.max(1, Math.round((img.naturalWidth || 400) * k));
        const h = Math.max(1, Math.round((img.naturalHeight || 400) * k));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const g = cv.getContext('2d');
        g.drawImage(img, 0, 0, w, h);
        const px = g.getImageData(0, 0, w, h).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < px.length; i += 4) {
          const a = px[i + 3] / 255;
          if (a < 0.5) continue;
          sum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
          n++;
        }
        return n ? sum / n : null;
      }, src),
    { viewport: { width: 100, height: 100 } }
  ).catch(() => null);
  if (lum == null) return null;
  return lum > 0.72 ? 'light' : 'dark';
}

module.exports = { renderCreative, renderEmail, trimImage, logoTone };
