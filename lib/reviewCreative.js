'use strict';

// Arvostelumainoksen kuvapohjat: asiakkaan sanatarkka lainaus otsikkona, arvostelun tähdet ja
// nimimerkki sen alla, kokonaisarvio pienenä (jos valittu) ja tuotearvostelussa tuotekuva.
// Asettelu noudattaa bannerien asetteluohjetta (docs/bannerien-asettelu.md): logo kulmassa,
// lainaus suurin teksti, kuva, CTA vain bannereissa katseen päätepisteessä.
// Meta-kuvissa käytetään pidempää lainausta (enintään 140 merkkiä), bannereissa lyhyttä (90).

const { esc } = require('./util');

const STAR = '#F5A623';

function reviewCss() {
  return `
.rv{background:var(--light)}
.rv-bg{position:absolute;inset:0}
.rv-bg img{display:block;width:100%;height:100%;object-fit:cover}
.rv-bg::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.08),rgba(0,0,0,.35))}
.rv-panel{position:relative;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.rv.has-bg .rv-panel{background:rgba(255,255,255,.95);box-shadow:0 .3em 1.4em rgba(0,0,0,.22)}
.rv-mark{font-family:Georgia,"Times New Roman",serif;font-weight:700;color:var(--p);line-height:.8;flex:none;height:.5em}
.rv-text{flex:0 1 auto;min-height:0;overflow:hidden}
.rv .cr-head.rv-quote{color:var(--dark);font-weight:700;letter-spacing:-.01em;line-height:1.16;text-wrap:pretty}
.rv-by{display:flex;align-items:center;flex-wrap:wrap;flex:none;line-height:1.2;color:var(--text)}
.rv-stars{color:${STAR};letter-spacing:.06em;white-space:nowrap}
.rv-stars s{color:#D2D2D2;text-decoration:none}
.rv-name{font-weight:700;color:var(--dark);white-space:nowrap}
.rv-ver{opacity:.75;white-space:nowrap}
.rv-total{flex:none;color:var(--text);opacity:.85;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rv-total b{color:var(--dark)}
.rv-stage{position:absolute;display:flex;align-items:center;justify-content:center}
.rv-stage img{display:block;max-width:100%;max-height:100%;object-fit:contain;mix-blend-mode:multiply}
.rv.has-bg .rv-stage .rv-card{background:#fff;box-shadow:0 .4em 1.6em rgba(0,0,0,.28)}
.rv.has-bg .rv-stage img{mix-blend-mode:normal}
.rv-card{display:flex;align-items:center;justify-content:center;width:100%;height:100%}
`;
}

const fi = (n) => new Intl.NumberFormat('fi-FI').format(n).replace(/ /g, ' ');

/** Arvostelun tähdet (kokonaiset), esim. ★★★★☆. */
function scoreStars(score) {
  const n = Math.max(0, Math.min(5, Math.round(score || 0)));
  return `<span class="rv-stars" aria-label="${n}/5">${'★'.repeat(n)}${n < 5 ? `<s>${'★'.repeat(5 - n)}</s>` : ''}</span>`;
}

/** Tähdet, nimimerkki ja "Varmennettu ostaja". */
function byline(rv, size, { mt = 0, verified = true, gap = 0.5 } = {}) {
  const r = Math.round;
  return `<div class="rv-by" style="font-size:${r(size)}px;margin-top:${r(mt)}px;gap:${r(size * 0.25)}px ${r(size * gap)}px">${scoreStars(rv.score)}<span class="rv-name">– ${esc(rv.name)}</span>${verified && rv.verified ? '<span class="rv-ver">✓ Varmennettu ostaja</span>' : ''}</div>`;
}

/** Kokonaisarvio: "Nils Master Invincible · 4,4 ★ (190 arvostelua)" tai tyhjä. */
function total(rv, size, { mt = 0, product = true } = {}) {
  if (!rv.rating && !(product && rv.productName)) return '';
  const r = Math.round;
  const parts = [];
  if (product && rv.productName) parts.push(esc(rv.productName));
  if (rv.rating) parts.push(`<b>${String(rv.rating.value).replace('.', ',')} <span style="color:${STAR}">★</span></b> (${fi(rv.rating.count)} arvostelua)`);
  return `<div class="rv-total" style="font-size:${r(size)}px;margin-top:${r(mt)}px">${parts.join(' · ')}</div>`;
}

function quote(text, size, min) {
  return `<h1 class="cr-head rv-quote" data-min="${min}" style="font-size:${Math.round(size)}px">${esc(text)}</h1>`;
}

const mark = (size) => `<div class="rv-mark" aria-hidden="true" style="font-size:${Math.round(size)}px">”</div>`;
const bgLayer = (ad) => (ad.bgUrl ? `<div class="rv-bg"><img src="${esc(ad.bgUrl)}" alt=""></div>` : '');

function stage(ad, style, { pad = 0, radius = 0 } = {}) {
  if (!ad.imageUrl) return '';
  const card = ad.bgUrl ? `padding:${pad}px;border-radius:${radius}px;` : '';
  return `<div class="rv-stage" style="${style}"><div class="rv-card" style="${card}"><img src="${esc(ad.imageUrl)}" alt="${esc(ad.imageAlt || '')}"></div></div>`;
}

/** Arvostelumainoksen kuva. h: { SIZES, layoutOf, brandMark, zoomed, bannerLogo }. */
function reviewBody(ad, format, ctx, h) {
  const rv = ad.review;
  const layout = h.layoutOf(format);
  const cls = `cr rv${ad.bgUrl ? ' has-bg' : ''}`;
  const logoBg = ad.bgUrl ? 'photo' : 'light';
  const hasImg = Boolean(ad.imageUrl);

  if (layout === 'bn') return reviewBanner(ad, format, ctx, h);
  if (layout === 'hero') return `<div class="${cls} cr-hero">${bgLayer(ad)}${stage(ad, 'inset:40px')}</div>`;

  if (layout === 'sq' || layout === 'ig') {
    // Logo ylävasemmalla, tuotekuva (tuotearvostelu) ja lainaus, tähdet ja nimimerkki alhaalla.
    const W = 1080;
    const H = layout === 'sq' ? 1080 : 1350;
    const pad = 64;
    const top = 290;
    const imgH = hasImg ? (layout === 'sq' ? 300 : 440) : 0;
    const panelTop = hasImg ? top + imgH + 40 : top;
    const panelPad = ad.bgUrl ? '44px 52px' : '0';
    const qSize = hasImg ? (layout === 'sq' ? 58 : 64) : layout === 'sq' ? 76 : 84;
    const html = `<div class="${cls}" style="width:${W}px;height:${H}px">${bgLayer(ad)}
<div style="position:absolute;left:${pad}px;top:56px">${h.brandMark(ctx, logoBg, 160)}</div>
${stage(ad, `left:${pad + 60}px;right:${pad + 60}px;top:${top}px;height:${imgH}px`, { pad: 24, radius: 24 })}
<div class="rv-panel" style="position:absolute;left:${pad - (ad.bgUrl ? 8 : 0)}px;right:${pad - (ad.bgUrl ? 8 : 0)}px;top:${panelTop}px;bottom:${ad.bgUrl ? 48 : 64}px;padding:${panelPad};border-radius:28px;justify-content:${hasImg ? 'flex-start' : 'center'}">
${mark(hasImg ? 150 : 200)}<div class="rv-text">${quote(rv.quote, qSize, 32)}</div>
${byline(rv, 34, { mt: 28 })}${total(rv, 28, { mt: 18 })}</div></div>`;
    return h.zoomed(html, format, W);
  }

  if (layout === 'fb') {
    // Vaaka: lainaus vasemmalla, tuotekuva oikealla (tai lainaus koko leveydeltä).
    const textW = hasImg ? 640 : 1072;
    const html = `<div class="${cls}" style="width:1200px;height:628px">${bgLayer(ad)}
<div class="rv-panel" style="position:absolute;left:${ad.bgUrl ? 36 : 64}px;top:${ad.bgUrl ? 36 : 48}px;bottom:${ad.bgUrl ? 36 : 48}px;width:${textW}px;padding:${ad.bgUrl ? '28px 36px' : '0'};border-radius:24px">
<div style="flex:none">${h.brandMark(ctx, 'light', 130)}</div>
<div style="flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;padding-top:12px">${mark(120)}<div class="rv-text">${quote(rv.quote, hasImg ? 44 : 52, 26)}</div>
${byline(rv, 26, { mt: 20 })}${total(rv, 22, { mt: 12 })}</div></div>
${stage(ad, 'left:740px;right:56px;top:56px;bottom:56px', { pad: 24, radius: 24 })}</div>`;
    return h.zoomed(html, format, 1200);
  }

  if (layout === 'st') {
    // Story: turva-alueet ylhäällä 250 px ja alhaalla 340 px. Yläotsikko vain storyssa.
    const kicker = ad.kicker ? `<span class="cr-kicker" style="font-size:26px;padding:12px 24px">${esc(ad.kicker)}</span>` : '';
    const panelTop = hasImg ? 1040 : 480;
    return `<div class="${cls}" style="width:1080px;height:1920px">${bgLayer(ad)}
<div style="position:absolute;left:80px;right:80px;top:230px;display:flex;align-items:center;justify-content:space-between">${h.brandMark(ctx, logoBg, 160)}${kicker}</div>
${stage(ad, 'left:140px;right:140px;top:470px;height:520px', { pad: 32, radius: 32 })}
<div class="rv-panel" style="position:absolute;left:${ad.bgUrl ? 64 : 80}px;right:${ad.bgUrl ? 64 : 80}px;top:${panelTop}px;bottom:340px;padding:${ad.bgUrl ? '44px 48px' : '0'};border-radius:32px;justify-content:center">
${mark(220)}<div class="rv-text">${quote(rv.quote, hasImg ? 70 : 88, 40)}</div>
${byline(rv, 40, { mt: 32 })}${total(rv, 34, { mt: 20 })}</div></div>`;
  }
  throw new Error('Tuntematon formaatti: ' + format);
}

/** Arvostelubannerit: vaaka (logo, lainaus, CTA), neliö (logo, lainaus, tähdet ja CTA), pysty. */
function reviewBanner(ad, format, ctx, h) {
  const rv = ad.review;
  const [w, hh] = h.SIZES[format];
  const r = Math.round;
  const box = `style="width:${w}px;height:${hh}px"`;
  const cls = `cr cr-bn rv${ad.bgUrl ? ' has-bg' : ' bn-frame'}`;
  const cta = (size, extra = '') => `<span class="bn-cta" style="font-size:${r(size)}px;padding:${r(size * 0.55)}px ${r(size * 1.1)}px;${extra}">${esc(ad.callToAction || 'Lue lisää')}</span>`;
  const logo = (height, maxW, bg = ad.bgUrl ? 'photo' : 'light') => h.bannerLogo(ctx, height, { bg, maxW });
  const q = rv.quoteShort || rv.quote;
  // Ei rivirajausta (line-clamp lisäisi "…"-merkin, joka näyttäisi lainauksen lyhennykseltä):
  // fitInPage pienentää tekstiä, kunnes lainaus mahtuu kokonaan.
  const clampQuote = (size, min) => `<h1 class="cr-head rv-quote" data-min="${min}" style="font-size:${r(size)}px">${esc(q)}</h1>`;
  const panel = ad.bgUrl ? 'background:rgba(255,255,255,.95);' : '';

  if (w / hh >= 3) {
    if (hh <= 60) {
      // 320×50: tähdet ja lainaus, CTA.
      return `<div class="${cls}" ${box}>${bgLayer(ad)}<div style="position:relative;display:flex;align-items:center;gap:6px;width:100%;height:100%;padding:0 6px;${panel}">
<div class="bn-copy" style="flex:1;height:100%;justify-content:center">${clampQuote(11, 7)}<div class="rv-by" style="font-size:9px;gap:4px">${scoreStars(rv.score)}<span class="rv-name">– ${esc(rv.name)}</span></div></div>${cta(10)}</div></div>`;
    }
    const big = hh >= 200;
    const pad = r(hh * 0.1);
    const textPanel = ad.bgUrl ? `${panel}border-radius:${r(hh * 0.06)}px;padding:${r(pad * 0.5)}px ${r(pad * 0.8)}px;max-height:${hh - 2 * r(hh * 0.08)}px;` : `height:100%;padding:${r(pad * 0.5)}px 0;`;
    const imgW = big && ad.imageUrl ? r(hh * 0.7) : 0;
    return `<div class="${cls}" ${box}>${bgLayer(ad)}<div style="position:relative;display:flex;align-items:center;width:100%;height:100%;gap:${r(pad * 1.2)}px;padding:0 ${pad}px">
<div style="flex:none">${logo(r(hh * (big ? 0.2 : 0.36)), w * 0.17)}</div>
${imgW ? stage(ad, `position:relative;flex:none;width:${imgW}px;height:${hh - 2 * r(hh * 0.1)}px`, { pad: r(hh * 0.04), radius: r(hh * 0.05) }) : ''}
<div class="bn-copy" style="flex:1;${textPanel}">${clampQuote(big ? hh * 0.12 : hh * 0.19, 8)}${byline(rv, big ? hh * 0.075 : hh * 0.13, { mt: big ? pad * 0.4 : pad * 0.15, verified: big })}${big ? total(rv, hh * 0.06, { mt: pad * 0.2, product: false }) : ''}</div>
${cta(big ? hh * 0.085 : hh * 0.16)}</div></div>`;
  }

  const tall = hh / w >= 1.8;
  if (!tall) {
    // 300×250, 336×280: logo ylhäällä, lainaus keskellä, tähdet ja nimimerkki, CTA alhaalla.
    const pad = r(w * 0.06);
    return `<div class="${cls} bn-col" ${box}>${bgLayer(ad)}
<div style="position:relative;display:flex;padding:${pad}px ${pad}px ${r(pad * 0.3)}px">${logo(r(hh * 0.12), w * 0.45)}</div>
<div class="rv-panel bn-copy" style="flex:1;margin:${r(pad * 0.3)}px ${r(pad * 0.6)}px 0;padding:${r(pad * 0.5)}px ${r(pad * 0.6)}px;border-radius:${r(pad * 0.4)}px">
${mark(w * 0.16)}${clampQuote(w * 0.062, 9)}</div>
<div style="position:relative;flex:none;display:flex;align-items:center;justify-content:space-between;gap:${r(pad * 0.4)}px;padding:${r(pad * 0.4)}px ${pad}px ${pad}px;${panel}">${byline(rv, w * 0.042, { verified: false })}${cta(w * 0.042)}</div></div>`;
  }

  // 300×600, 160×600: logo, tuotekuva, lainaus, tähdet ja nimimerkki, kokonaisarvio, CTA alimpana.
  const narrow = w < 200;
  const pad = r(w * 0.08);
  const imgH = ad.imageUrl ? r(hh * (narrow ? 0.2 : 0.26)) : 0;
  return `<div class="${cls} bn-col" ${box}>${bgLayer(ad)}
<div style="position:relative;display:flex;padding:${pad}px ${pad}px ${r(pad * 0.5)}px;${narrow ? 'justify-content:center' : ''}">${logo(r(w * 0.12), w - 2 * pad)}</div>
${imgH ? stage(ad, `position:relative;flex:none;height:${imgH}px;margin:${r(pad * 0.3)}px ${pad}px`, { pad: r(pad * 0.4), radius: r(pad * 0.5) }) : ''}
<div class="rv-panel bn-copy" style="flex:0 1 auto;margin:auto ${r(pad * 0.5)}px;padding:${r(pad * 0.5)}px;border-radius:${r(pad * 0.5)}px">
${mark(w * (narrow ? 0.3 : 0.2))}${clampQuote(w * (narrow ? 0.1 : 0.075), 9)}
${byline(rv, w * (narrow ? 0.075 : 0.05), { mt: pad * 0.5, verified: !narrow })}${total(rv, w * (narrow ? 0.065 : 0.045), { mt: pad * 0.3, product: false })}</div>
<div style="position:relative;flex:none;display:flex;flex-direction:column;padding:${r(pad * 0.6)}px ${pad}px ${pad}px;${panel}">${cta(w * (narrow ? 0.09 : 0.06))}</div></div>`;
}

module.exports = { reviewBody, reviewCss, scoreStars };
