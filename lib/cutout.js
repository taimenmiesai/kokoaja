'use strict';

// Tuotekuvan syväys ilman ulkoista palvelua: valkoinen tausta, joka jatkuu kuvan reunoille asti,
// poistetaan (täyttö reunoilta), raja pehmennetään ja kuva rajataan tuotteen ympäriltä.
// Tuotteen omat valkoiset osat säilyvät, koska ne eivät ole yhteydessä reunoihin.

const { withPage } = require('./browser');

/* istanbul ignore next */
async function cutoutInPage({ src, tol }) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h || w * h > 40e6) return { error: 'kuva' };
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, w, h);
  const px = id.data;
  const N = w * h;
  // Valkoisuus 0..1: 1 = puhdas valkoinen, 0 = selvästi muuta kuin taustaa.
  const white = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2];
    const mn = Math.min(r, gg, b), mx = Math.max(r, gg, b);
    const d = Math.max(255 - mn, (mx - mn) * 1.5);
    white[i] = d <= tol ? 1 : d >= tol * 3 ? 0 : 1 - (d - tol) / (tol * 2);
  }
  // Täyttö reunoilta: tausta = valkoiset pikselit, joihin pääsee reunasta valkoisia pitkin.
  const bg = new Uint8Array(N);
  const stack = [];
  const push = (i) => { if (!bg[i] && white[i] === 1) { bg[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < N - w) push(i + w);
  }
  // Suljetut aukot (esim. kelan kahvan tai sangan sisällä): puhtaan valkoiset, riittävän isot alueet,
  // jotka eivät yhdy reunoihin, ovat myös taustaa. Tuotteen omat vaaleat pinnat eivät ole näin puhtaita.
  const seen = new Uint8Array(N);
  const pure = (i) => { const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2]; return Math.min(r, gg, b) >= 250 && Math.max(r, gg, b) - Math.min(r, gg, b) <= 4; };
  const minHole = N * 0.0015;
  for (let s0 = 0; s0 < N; s0++) {
    if (bg[s0] || seen[s0] || !pure(s0)) continue;
    const comp = [s0];
    seen[s0] = 1;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k];
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= N || seen[j] || bg[j] || !pure(j)) continue;
        seen[j] = 1;
        comp.push(j);
      }
    }
    if (comp.length >= minHole) for (const i of comp) bg[i] = 1;
  }
  let bgCount = 0;
  for (let i = 0; i < N; i++) bgCount += bg[i];
  if (bgCount < N * 0.15) return { error: 'tausta' };
  // Reunavyöhyke (2 px taustan vieressä): läpinäkyvyys valkoisuuden mukaan, joten raja pehmenee.
  const alpha = new Float32Array(N).fill(1);
  for (let i = 0; i < N; i++) if (bg[i]) alpha[i] = 0;
  const near = (i, r) => {
    const x = i % w, y = (i - x) / w;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && bg[yy * w + xx]) return true;
    }
    return false;
  };
  for (let i = 0; i < N; i++) {
    if (bg[i] || !near(i, 2)) continue;
    alpha[i] = Math.max(0.15, 1 - white[i]);
  }
  // Kevyt pehmennys 3×3 alfan rajalla.
  const out = new Float32Array(alpha);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!bg[i] && !near(i, 1)) continue;
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += alpha[i + dy * w + dx];
    out[i] = Math.min(alpha[i] === 0 ? 0.5 : 1, s / 9);
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < N; i++) {
    const a = Math.round(out[i] * 255);
    px[i * 4 + 3] = a;
    // Reunan värit: poistetaan valkoisen taustan osuus, ettei tuotteen ympärille jää vaaleaa sädekehää.
    if (a > 0 && a < 255) {
      const k = a / 255;
      for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.max(0, Math.min(255, Math.round((px[i * 4 + c] - (1 - k) * 255) / k)));
    }
    if (a > 20) {
      const x = i % w, y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { error: 'tyhjä' };
  g.putImageData(id, 0, 0);
  const m = 4;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
  x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
  const o = document.createElement('canvas');
  o.width = x1 - x0 + 1;
  o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return { png: o.toDataURL('image/png'), share: bgCount / N, width: o.width, height: o.height };
}

/**
 * Poistaa tuotekuvasta valkoisen taustan. Palauttaa { contentType: 'image/png', data } tai
 * { error } ('tausta' = taustaa ei löytynyt valkoisena reunoilta, jolloin käytetään alkuperäistä).
 */
async function cutoutImage(data, contentType, { tol = 10 } = {}) {
  if (!/^image\/(png|webp|jpeg)$/.test(contentType) || !data || !data.length) return { error: 'muoto' };
  const src = `data:${contentType};base64,${Buffer.from(data).toString('base64')}`;
  const res = await withPage((page) => page.evaluate(cutoutInPage, { src, tol }), { viewport: { width: 100, height: 100 } });
  if (!res.png) return res;
  return { contentType: 'image/png', data: Buffer.from(res.png.split(',')[1], 'base64'), share: res.share, width: res.width, height: res.height };
}

module.exports = { cutoutImage };
