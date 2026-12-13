'use strict';

// Tuotemainoksen kuvapohjat. Hintojen esitys on verkkokaupan tuotekortin mallinen
// (happyangler.fi): tarjoushinta värillisessä laatassa, normaalihinta yliviivattuna sen vieressä
// ja alennusprosentti merkkinä tuotekuvan kulmassa. Värit: brändin Tarjous-väri (hintalaatta) ja
// Laatta-väri (alennusmerkki); ilman niitä tarjouksille tavalliset punainen ja keltainen.
// Asettelu noudattaa bannerien asetteluohjetta (docs/bannerien-asettelu.md).
//
// Tuotekuvat ovat yleensä valkoisella taustalla. Ilman taustakuvaa tuotekuva sulautetaan vaaleaan
// pohjaan (mix-blend-mode: multiply), jolloin valkoinen tausta katoaa. Taustakuvan kanssa tuote on
// valkoisella kortilla, koska taustaa ei poisteta.

const { esc } = require('./util');

const OFFER = '#D7141A';
const ON_OFFER = '#FFFFFF';
const BADGE = '#FFE01B';
const ON_BADGE = '#1D1D1F';

function productCss(brand) {
  const badge = brand.badge && brand.badge !== brand.primary ? brand.badge : BADGE;
  const onBadge = brand.badge && brand.badge !== brand.primary ? brand.onBadge || ON_BADGE : ON_BADGE;
  return `
.cr{${brand.stars ? `--stars:${brand.stars};` : ''}${brand.label ? `--plabel:${brand.label};--onplabel:${brand.onLabel || '#fff'};` : ''}${brand.radius ? `--pr-r:${brand.radius};--ctar:${brand.radius};` : ''}--offer:${brand.offer || OFFER};--onoffer:${brand.onOffer || ON_OFFER};--pbadge:${badge};--onpbadge:${onBadge}}
.pr{background:var(--light)}
.pr-bg{position:absolute;inset:0}
.pr-bg img{display:block;width:100%;height:100%;object-fit:cover}
.pr-bg::after{content:"";position:absolute;inset:0;background:var(--dark);opacity:.5}
.pr-stage{position:absolute;display:flex;align-items:center;justify-content:center}
.pr-card{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:100%}
.pr-card img{display:block;max-width:100%;max-height:100%;object-fit:contain;mix-blend-mode:multiply}
.pr.has-bg .pr-card{background:#fff;box-shadow:0 .4em 1.6em rgba(0,0,0,.28)}
.pr.has-bg .pr-card img{mix-blend-mode:normal}
.pr.cutout .pr-card,.pr.has-bg.cutout .pr-card{background:none;box-shadow:none;padding:0}
.pr.cutout .pr-card img{mix-blend-mode:normal;filter:drop-shadow(0 .2em .2em rgba(0,0,0,.28)) drop-shadow(0 .9em 1.1em rgba(0,0,0,.32))}
/* Taustakuvan päällä tuote nostetaan esiin: vaalea valokeila tuotteen takana ja hehku reunoilla. */
.pr.has-bg.cutout .pr-card::before{content:"";position:absolute;left:-6%;right:-6%;top:-4%;bottom:-4%;background:radial-gradient(closest-side,rgba(255,255,255,.85),rgba(255,255,255,.4) 55%,rgba(255,255,255,0));pointer-events:none}
.pr.has-bg.cutout .pr-card img{position:relative;filter:drop-shadow(0 0 .25em rgba(255,255,255,.9)) drop-shadow(0 0 1.1em rgba(255,255,255,.7)) drop-shadow(0 .9em 1em rgba(0,0,0,.35))}
.pr-badge{position:absolute;z-index:2;background:var(--pbadge);color:var(--onpbadge);font-family:var(--fh);font-weight:900;line-height:1;white-space:nowrap;letter-spacing:-.01em;box-shadow:0 .08em .3em rgba(0,0,0,.18)}
.pr-info{display:flex;flex-direction:column;min-height:0;overflow:hidden}
.pr-info .cr-head{color:var(--dark);font-weight:800;line-height:1.08}
.pr-info .cr-sub{color:var(--text)}
.pr-over{background:rgba(255,255,255,.94);box-shadow:0 .3em 1.4em rgba(0,0,0,.18)}
.pr.has-bg .pr-panel{background:rgba(255,255,255,.94);box-shadow:0 .3em 1.4em rgba(0,0,0,.18)}
.pr-prices{display:flex;align-items:flex-end;flex-wrap:wrap;flex:none}
.pr-now{display:inline-block;font-family:var(--fh);font-weight:900;line-height:1;white-space:nowrap;letter-spacing:-.01em}
.pr-now.on-sale{background:var(--offer);color:var(--onoffer);padding:.14em .26em .12em;border-radius:.1em}
.pr-now.plain{color:var(--offer)}
.pr-old{color:#6B6B6B;font-weight:600;white-space:nowrap;text-decoration:line-through;text-decoration-thickness:.08em;line-height:1}
.pr-stars{display:flex;align-items:center;flex:none;line-height:1;white-space:nowrap}
.pr-stars i{position:relative;display:inline-block;font-style:normal;color:#D2D2D2;letter-spacing:.04em}
.pr-stars i b{position:absolute;left:0;top:0;overflow:hidden;color:var(--stars,#F5A623);font-weight:400}
.pr-stars span{color:var(--text);font-weight:600;margin-left:.35em;opacity:.8}
.pr-labels{display:flex;align-items:flex-start;flex-wrap:wrap;gap:.35em}
.pr-label{display:inline-flex;align-items:center;gap:.35em;background:var(--plabel,#FF580D);color:var(--onplabel,#fff);font-family:var(--fb, inherit);font-weight:700;line-height:1;padding:.4em .6em;border-radius:.22em;white-space:nowrap}
.pr-label-save{background:#FFE100;color:#111}
.pr-st-kicker{display:inline-block;background:var(--badge);color:var(--onbadge);font-weight:800;text-transform:uppercase;letter-spacing:.06em;border-radius:999px}
`;
}

/** Hintarivi: tarjoushinta (laatassa, jos alennus) ja yliviivattu normaalihinta. */
function prices(p, size, { gap = 0.35, stack = false, pct = false } = {}) {
  const r = Math.round;
  const sale = Boolean(p.oldPriceText);
  // Alennettu hinta on aina punaisessa laatikossa; ilman alennusta hinta on ilman laatikkoa (käyttäjä 12.12.).
  const now = `<span class="pr-now ${sale ? 'on-sale' : 'plain'}" style="font-size:${r(size)}px">${esc(p.priceText)}</span>`;
  const old = sale ? `<s class="pr-old" style="font-size:${Math.max(10, r(size * 0.58))}px">${esc(p.oldPriceText)}</s>` : '';
  if (stack) return `<div class="pr-prices" style="flex-direction:column;align-items:flex-start;gap:${r(size * 0.18)}px">${old}${now}</div>`;
  const inline = false && pct && p.discountPct ? `<span class="pr-badge" style="position:static;font-size:${r(size * 0.62)}px;padding:${r(size * 0.16)}px ${r(size * 0.22)}px;border-radius:${r(size * 0.1)}px">−${p.discountPct}&nbsp;%</span>` : '';
  return `<div class="pr-prices" style="gap:${r(size * gap)}px">${now}${old}${inline}</div>`;
}

/** Arvostelutähdet (keskiarvo osittain täytettynä) ja arvostelujen määrä, tai tyhjä. */
function starsRow(p, size, mt = 0) {
  if (!p.rating) return '';
  const r = Math.round;
  const pct = Math.max(0, Math.min(100, (p.rating.value / 5) * 100));
  const value = String(p.rating.value).replace('.', ',');
  return `<div class="pr-stars" style="font-size:${r(size)}px;margin-top:${r(mt)}px" aria-label="${esc(value)}/5, ${p.rating.count} arvostelua"><i>★★★★★<b style="width:${pct.toFixed(1)}%">★★★★★</b></i></div>`;
}

/** Kaupan tuotemerkinnät (käyttäjä 12.12.): omat merkit (Shopify-tagit label_fi_/label_) oranssina ja
 * säästömerkki "SÄÄSTÄ 22,90 €!" keltaisena hintalappukuvakkeen kanssa, kuten happyangler.fi:n tuotekortissa.
 * Korvaa alennusprosenttimerkin ja storyn Tarjous-yläotsikon. */
const euro = (t) => Number(String(t || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'));
function savingText(p) {
  if (!p.oldPriceText) return '';
  const d = euro(p.oldPriceText) - euro(p.priceText);
  if (!(d > 0)) return '';
  const v = Math.abs(d - Math.round(d)) < 0.005 ? String(Math.round(d)) : d.toFixed(2).replace('.', ',');
  return `SÄÄSTÄ ${v} €!`;
}
const TAG_ICON = '<svg viewBox="0 0 24 24" style="width:1em;height:1em;flex:none" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.6" fill="currentColor" stroke="none"/></svg>';
function labelChips(ad, size, { pos = '', mt = 0, dir = 'column' } = {}) {
  const p = ad.product;
  const r = Math.round;
  const chips = (p.labels || []).map((t) => `<span class="pr-label">${esc(t)}</span>`);
  const save = savingText(p);
  if (save) chips.push(`<span class="pr-label pr-label-save">${TAG_ICON}${esc(save)}</span>`);
  if (!chips.length) return '';
  const place = pos ? `position:absolute;z-index:2;${pos};` : `margin-top:${r(mt)}px;`;
  return `<div class="pr-labels" style="${place}font-size:${r(size)}px;flex-direction:${dir}">${chips.join('')}</div>`;
}

/** Alennusmerkki "−60 %". */
function badge(p, size, pos) {
  if (!p.discountPct) return '';
  const r = Math.round;
  return `<div class="pr-badge" style="font-size:${r(size)}px;padding:${r(size * 0.28)}px ${r(size * 0.36)}px;border-radius:${r(size * 0.16)}px;${pos}">−${p.discountPct}&nbsp;%</div>`;
}

/** Tuotekuva korttina (taustakuvan kanssa) tai pohjaan sulautettuna. */
function stage(ad, style, { pad = 0, radius = 0, badgeHtml = '' } = {}) {
  const img = ad.imageUrl ? `<img src="${esc(ad.imageUrl)}" alt="${esc(ad.imageAlt || ad.product.name)}">` : '';
  const cardPad = ad.cutout ? `font-size:${Math.max(3, Math.round(pad * 0.6))}px;padding:${Math.round(pad * 0.6)}px;` : ad.bgUrl ? `padding:${pad}px;border-radius:${radius}px;` : '';
  return `<div class="pr-stage" style="${style}"><div class="pr-card" style="${cardPad}">${img}</div>${badgeHtml}</div>`;
}

/** Tukiteksti: asiakkaan lainaus tuotearviosta ja nimimerkki, tai tukilause. */
function subHtml(ad, size, mt, lines = 3) {
  const r = Math.round;
  if (ad.quote && ad.quote.text) {
    return `<div class="pr-quote" style="margin-top:${r(mt)}px"><p class="cr-sub" style="font-size:${r(size)}px;font-style:italic;line-height:1.25;display:-webkit-box;-webkit-line-clamp:${lines};-webkit-box-orient:vertical;overflow:hidden">”${esc(ad.quote.text)}”</p><p class="cr-sub" style="font-size:${r(size * 0.8)}px;margin-top:${r(size * 0.25)}px;opacity:.8">– ${esc(ad.quote.author)}</p></div>`;
  }
  return ad.sub ? `<p class="cr-sub" style="font-size:${r(size)}px;margin-top:${r(mt)}px">${esc(ad.sub)}</p>` : '';
}

const bgLayer = (ad) => (ad.bgUrl ? `<div class="pr-bg"><img src="${esc(ad.bgUrl)}" alt=""></div>` : '');

/**
 * Tuotemainoksen kuva. h: { SIZES, layoutOf, brandMark, banner, zoomed }.
 */
function productBody(ad, format, ctx, h) {
  const p = ad.product;
  const layout = h.layoutOf(format);
  const cls = `cr pr${ad.bgUrl ? ' has-bg' : ''}${ad.cutout ? ' cutout' : ''}`;
  // Taustakuvan päällä on tumma kerros, joten logo valitaan tummalle pohjalle (valkoinen logo tai laatta).
  const logoBg = ad.bgUrl ? 'dark' : 'light';
  const name = `<h1 class="cr-head" data-min="28">${esc(p.name)}</h1>`;
  const sub = (size, mt, lines = 2) => subHtml(ad, size, mt, lines);
  // Merkit joko tuotekuvan kulmassa (A) tai tietolaatikossa tähtien yläpuolella (B).
  const inInfo = ad.labelPos === 'tiedot';
  const badge = (_p, size, pos) => (inInfo ? '' : labelChips(ad, size * 0.6, { pos: pos.replace(/right:/, 'left:') }));
  // Taustakuvalla tähdet ovat tietolaatikon ulkopuolella sen vasemman reunan tasalla (käyttäjä 12.12.).
  // Pystykuvassa (1080x1350) aina laatikon yläpuolella, myös ilman taustakuvaa (käyttäjä 12.12.).
  const outStars = Boolean(p.rating && (ad.bgUrl || layout === 'ig' || layout === 'st'));
  const starsOut = (size, style) => (outStars ? `<div style="position:absolute;z-index:3;${style}">${starsRow(p, size).replace('class="pr-stars"', 'class="pr-stars pr-stars-out"')}</div>` : '');
  const stars = (pp, size, mt) => (inInfo ? labelChips(ad, size * 0.85, { mt, dir: 'row' }) : '') + (outStars ? '' : starsRow(pp, size, inInfo ? Math.round(size * 0.4) : mt));

  if (layout === 'bn') return productBanner(ad, format, ctx, h);
  if (layout === 'hero') return `<div class="${cls} cr-hero">${bgLayer(ad)}${stage(ad, 'inset:40px')}</div>`;

  if (layout === 'sq' || layout === 'ig') {
    // Neliö ja pysty (käyttäjä 12.12.): tuote isona oikealla, tiedot vasemmalla useammalla rivillä.
    const H = layout === 'sq' ? 1080 : 1350;
    const pad = 56;
    const colW = layout === 'sq' ? 440 : 470;
    // Pystykuvassa tuote isompana; se saa jatkua tietolaatikon alle, joten laatikko on aina vaalea paneeli (käyttäjä 12.12.).
    const tallFmt = H > 1080;
    const boxed = Boolean(ad.bgUrl) || tallFmt;
    const panelPad = boxed ? 32 : 0;
    const info = `<div class="pr-info ${ad.bgUrl ? 'pr-panel' : tallFmt ? 'pr-panel pr-over' : ''}" style="position:relative;width:100%;max-height:${H - 230 - pad - (outStars ? 70 : 0)}px;padding:${panelPad}px ${panelPad ? 36 : 0}px;border-radius:28px">
<div class="pr-text" style="flex:0 1 auto;min-height:0;overflow:hidden">${name.replace('class="cr-head"', `class="cr-head" style="font-size:${(boxed ? 56 : 66) + (tallFmt ? 6 : 0)}px;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical"`)}${sub(H > 1080 ? 32 : 30, 16, H > 1080 ? 5 : 4)}</div>
${stars(p, 40, 18)}
<div style="flex:none;margin-top:24px">${prices(p, boxed ? 60 : 66, { gap: 0.22 }).replace(`class="pr-prices" style="`, `class="pr-prices" style="flex-wrap:nowrap;`)}</div></div>`.replace(/class="pr-stars/g, tallFmt ? 'data-k="1.45" class="pr-stars' : 'class="pr-stars');
    const html = `<div class="${cls}" style="width:1080px;height:${H}px">${bgLayer(ad)}
<div style="position:absolute;left:${pad}px;top:44px">${h.brandMark(ctx, logoBg, 160)}</div>
${stage(ad, `left:${pad + colW - (tallFmt ? 240 : 0)}px;right:${tallFmt ? 0 : 24}px;top:110px;bottom:${tallFmt ? 0 : 32}px`, { pad: 28, radius: 28, badgeHtml: H > 1080 ? '' : badge(p, 66, 'right:40px;top:40px') })}
${H > 1080 && !inInfo ? labelChips(ad, 40, { pos: `left:${pad}px;top:250px` }) : ''}
<div style="position:absolute;left:${pad}px;bottom:${pad}px;width:${colW}px;display:flex;flex-direction:column;align-items:flex-start;gap:16px;z-index:2">${starsOut(40, 'position:relative').replace(/class="pr-stars/g, tallFmt ? 'data-k="1.45" class="pr-stars' : 'class="pr-stars')}${info}</div></div>`;
    return h.zoomed(html, format, 1080);
  }

  if (layout === 'sq-vanha' || layout === 'ig-vanha') {
    // Pysty ja neliö: logo ylävasemmalla (160 px), tuote ja tiedot allekkain saman levyisinä.
    const W = 1080;
    const H = layout === 'sq' ? 1080 : 1350;
    const sq = layout === 'sq';
    const pad = 56;
    const logoTop = 44;
    const stageTop = 250;
    const infoH = sq ? (ad.quote ? 420 : 330) : ad.quote ? 500 : 400;
    const bottom = 48;
    const gap = 24;
    const stageH = H - bottom - infoH - gap - stageTop - (outStars ? 70 : 0);
    const panel = ad.bgUrl ? 'pr-panel' : '';
    const html = `<div class="${cls}" style="width:${W}px;height:${H}px">${bgLayer(ad)}
<div style="position:absolute;left:${pad}px;top:${logoTop}px">${h.brandMark(ctx, logoBg, 160)}</div>
${stage(ad, `left:${pad}px;right:${pad}px;top:${stageTop}px;height:${stageH}px`, { pad: 28, radius: 28, badgeHtml: badge(p, sq ? 60 : 66, 'right:24px;top:24px') })}
${starsOut(sq ? 40 : 46, `left:${pad}px;bottom:${bottom + infoH + 16}px`)}
<div class="pr-info ${panel}" style="position:absolute;left:${pad}px;right:${pad}px;bottom:${bottom}px;height:${infoH}px;padding:${ad.bgUrl ? '32px 40px' : '0'};border-radius:28px;justify-content:flex-end">
<div class="pr-text" style="flex:0 1 auto;min-height:0;overflow:hidden">${name.replace('class="cr-head"', `class="cr-head" style="font-size:${sq ? 60 : 72}px"`)}${sub(sq ? 30 : 36, 12)}</div>
${stars(p, sq ? 32 : 38, 14)}
<div style="margin-top:${sq ? 20 : 26}px">${prices(p, sq ? 80 : 92)}</div></div></div>`;
    return h.zoomed(html, format, W);
  }

  if (layout === 'fb') {
    // Vaaka: tiedot vasemmalla (logo 130 px, nimi, hinnat), tuote oikealla. Laatikot saman korkuiset.
    const panel = ad.bgUrl ? 'pr-panel' : '';
    const m = 36;
    if (ad.bgUrl) {
      // Taustakuvalla: valkoinen logo suoraan kuvan päälle, tietolaatikko pienempänä sen alla.
      const W = 500;
      const html = `<div class="${cls}" style="width:1200px;height:628px">${bgLayer(ad)}
<div style="position:absolute;left:${m}px;top:${m}px">${h.brandMark(ctx, 'dark', 130)}</div>
<div style="position:absolute;left:${m}px;bottom:${m}px;width:${W}px;display:flex;flex-direction:column;align-items:flex-start;gap:14px">${starsOut(30, 'position:relative')}
<div class="pr-info ${panel}" style="position:relative;width:100%;max-height:${628 - m - 130 - 24 - m - 50}px;padding:24px 28px;border-radius:24px">
<div class="pr-text" style="flex:0 1 auto;min-height:0;overflow:hidden">${name.replace('class="cr-head"', 'class="cr-head" style="font-size:44px"')}${sub(22, 10, 2)}${stars(p, 26, 12)}</div>
<div style="flex:none;margin-top:14px">${prices(p, 60)}</div></div></div>
${stage(ad, `left:${m + W + 24}px;right:${m}px;top:${m}px;bottom:${m}px`, { pad: 24, radius: 24, badgeHtml: badge(p, 52, 'right:20px;top:20px') })}</div>`;
      return h.zoomed(html, format, 1200);
    }
    const html = `<div class="${cls}" style="width:1200px;height:628px">${bgLayer(ad)}
<div class="pr-info ${panel}" style="position:absolute;left:${m}px;top:${m}px;bottom:${m}px;width:560px;padding:${ad.bgUrl ? '28px 32px' : '20px 28px'};border-radius:24px">
<div style="flex:none">${h.brandMark(ctx, 'light', 130)}</div>
<div class="pr-text" style="flex:0 1 auto;min-height:0;overflow:hidden;margin:auto 0;padding:14px 0">${name.replace('class="cr-head"', 'class="cr-head" style="font-size:50px"')}${sub(24, 12, 3)}${stars(p, 26, 14)}</div>
<div style="flex:none">${prices(p, 66)}</div></div>
${stage(ad, `left:${m + 560 + 24}px;right:${m}px;top:${m}px;bottom:${m}px`, { pad: 24, radius: 24, badgeHtml: badge(p, 52, 'right:20px;top:20px') })}</div>`;
    return h.zoomed(html, format, 1200);
  }

  if (layout === 'st') {
    // Story: turva-alueet ylhäällä 250 px ja alhaalla 340 px. Yläotsikko vain storyssa.
    const kicker = false && ad.kicker ? `<span class="pr-st-kicker" style="font-size:26px;padding:12px 24px">${esc(ad.kicker)}</span>` : '';
    const panel = ad.bgUrl ? 'pr-panel' : '';
    const side = 72;
    // Turva-alue tietolaatikon ja logon välissä 56 px (käyttäjä 12.12.).
    const STORY_LOGO_BOTTOM = 350;
    // Korkea syvätty tuote (esim. haalari) isompana; alaosa jatkuu tietolaatikon taakse (käyttäjä 12.12.).
    const tall = ad.cutout && ad.imageRatio > 0 && ad.imageRatio < 0.55;
    // Tuote reilusti isompana kaikissa storyissa (käyttäjä 12.12.): koko leveys, jatkuu tietolaatikon (aina paneeli) alle.
    const infoTop = 1000 - (inInfo ? 100 : 0) - (outStars ? 0 : 70);
    // Logo yksirivisenä alareunan keskellä (käyttäjä 12.12.), alemman turva-alueen yläpuolella.
    // Ladattu vaakalogo (vaalealle ja/tai tummalle pohjalle) korvaa kaksirivisen logon (13.12.).
    const wide = ctx.logoWide || ctx.logoWideOnDark;
    const wctx = wide ? { ...ctx, logo: ctx.logoWide || ctx.logo, logoTone: ctx.logoWide ? ctx.logoWideTone : ctx.logoTone, logoOnDark: ctx.logoWideOnDark || ctx.logoOnDark } : ctx;
    const lc = h.logoChoice(wctx, logoBg);
    const logo = lc.src && !lc.plate ? `<img src="${esc(lc.src)}" alt="${esc(ctx.brandName)}" style="display:block;height:88px;max-width:560px;object-fit:contain">` : h.brandMark(wctx, logoBg, 88, 560);
    return `<div class="${cls}" style="width:1080px;height:1920px">${bgLayer(ad)}
${kicker ? `<div style="position:absolute;right:${side}px;top:220px">${kicker}</div>` : ''}
${stage(ad, `left:20px;right:20px;top:220px;bottom:${1920 - infoTop - (tall ? 420 : 300)}px`, { pad: 0, radius: 32, badgeHtml: badge(p, 80, 'right:32px;top:24px') })}
${starsOut(48, `left:${side}px;bottom:${1920 - infoTop + 18}px`)}
<div class="pr-info pr-panel pr-over" style="position:absolute;z-index:2;left:${side}px;right:${side}px;top:${infoTop}px;bottom:${STORY_LOGO_BOTTOM + 84 + 56}px;padding:32px 44px;border-radius:32px">
<div class="pr-text" style="flex:1;min-height:0;overflow:hidden">${name.replace('class="cr-head"', 'class="cr-head" style="font-size:72px"')}${sub(34, 12, 2)}</div>
${stars(p, 44, 16)}
<div style="flex:none;margin-top:20px">${prices(p, 96)}</div></div>
<div style="position:absolute;left:0;right:0;bottom:${STORY_LOGO_BOTTOM}px;height:84px;display:flex;align-items:center;justify-content:center">${logo}</div></div>`;
  }
  throw new Error('Tuntematon formaatti: ' + format);
}

/**
 * Tuotebannerit: vaaka (logo, tuote, nimi, hinnat, CTA vasemmalta oikealle), neliö (logo ylhäällä,
 * tuote keskellä, hinnat ja CTA alhaalla) ja pysty (logo, tuote, nimi, hinnat, CTA alimpana).
 * Tukilause vain isoissa bannereissa (970×250, 300×600).
 */
function productBanner(ad, format, ctx, h) {
  const p = ad.product;
  const [w, hh] = h.SIZES[format];
  const r = Math.round;
  const box = `style="width:${w}px;height:${hh}px"`;
  const cls = `cr cr-bn pr${ad.bgUrl ? ' has-bg' : ''}${ad.bgUrl ? '' : ' bn-frame'}${ad.cutout ? ' cutout' : ''}`;
  const cta = (size, extra = '') => `<span class="bn-cta" style="font-size:${r(size)}px;padding:${r(size * 0.55)}px ${r(size * 1.1)}px;${extra}">${esc(ad.callToAction || 'Osta nyt')}</span>`;
  const logo = (height, maxW, bg = ad.bgUrl ? 'dark' : 'light') => h.bannerLogo(ctx, height, { bg, maxW });
  const name = (size, min = 10, clamp = 2) => `<h1 class="cr-head" data-min="${min}" style="font-size:${r(size)}px;display:-webkit-box;-webkit-line-clamp:${clamp};-webkit-box-orient:vertical;overflow:hidden">${esc(p.name)}</h1>`;
  const panelStyle = ad.bgUrl ? 'background:rgba(255,255,255,.94);' : '';
  const inInfo = ad.labelPos === 'tiedot';
  const badge = (_p, size, pos) => (inInfo ? '' : labelChips(ad, size * 0.5, { pos: pos.replace(/right:/, 'left:') }));
  const stars = (pp, size, mt) => (inInfo ? labelChips(ad, size * 0.85, { mt, dir: 'row' }) : '') + starsRow(pp, size, inInfo ? Math.round(size * 0.4) : mt);
  // Tietolaatikko: taustakuvan päällä yhtä leveä kuin tuotekortti (sama sivureunus).
  const infoBox = (pad, top) =>
    ad.bgUrl ? `margin:${r(pad * 0.5)}px ${pad}px ${pad}px;padding:${r(pad * 0.5)}px ${r(pad * 0.6)}px;border-radius:${r(pad * 0.5)}px;${panelStyle}` : `padding:${top}px ${pad}px ${pad}px;`;

  if (w / hh >= 3) {
    if (hh <= 60) {
      // 320×50: tuote, nimi ja hinta; oikealla kaksirivinen logo, ei CTA:ta (käyttäjä 12.12.).
      return `<div class="${cls}" ${box}>${bgLayer(ad)}<div class="bn-row" style="position:relative;display:flex;align-items:center;width:100%;height:100%;${panelStyle}">
${stage(ad, `position:relative;width:${hh - 8}px;height:${hh - 8}px;margin:0 6px 0 4px;flex:none`, { pad: 2, radius: 4 })}
<div class="pr-info" style="flex:1;min-width:0;justify-content:center">${name(12, 9, 1)}<div style="margin-top:3px">${prices(p, 14, { gap: 0.3 })}</div></div>
<div style="flex:none;margin:0 8px">${logo(hh - 12, 90, 'light')}</div></div></div>`;
    }
    const big = hh >= 200;
    // 970×250 B taustakuvalla: merkit tuotekuvan vasempaan alareunaan (käyttäjä 12.12.).
    const labelsLow = big && (!inInfo || Boolean(ad.bgUrl)); // myös A-versiot (käyttäjä 12.12.)
    const pad = r(hh * (big ? 0.1 : 0.1));
    const textPanel = ad.bgUrl ? `background:rgba(255,255,255,.94);border-radius:${r(hh * 0.06)}px;padding:${r(pad * 0.5)}px ${r(pad * 0.8)}px;height:auto;max-height:${hh - 2 * r(hh * 0.08)}px;` : `height:100%;padding:${r(pad * 0.6)}px 0;`;
    return `<div class="${cls}" ${box}>${bgLayer(ad)}<div style="position:relative;display:flex;align-items:center;width:100%;height:100%;gap:${r(pad * 1.2)}px;padding:0 ${pad}px">
<div style="flex:none">${logo(r(hh * (big ? 0.4 : 0.72)), w * 0.17)}</div>
${stage(ad, `position:relative;flex:none;width:${r(hh * (big ? 0.95 : 1.05))}px;height:${hh - 2 * r(hh * 0.08)}px`, { pad: r(hh * 0.05), radius: r(hh * 0.06), badgeHtml: big ? (labelsLow ? labelChips(ad, r(hh * 0.07), { pos: `left:-${r(hh * 0.04)}px;bottom:${r(hh * 0.02)}px` }) : badge(p, r(hh * 0.14), `left:-${r(hh * 0.04)}px;top:${r(hh * 0.02)}px`)) : '' })}
<div class="pr-info bn-copy" style="flex:1;justify-content:center;${textPanel}">${name(big ? hh * 0.11 : hh * 0.2, 11, 2)}${big && !ad.quote ? subHtml(ad, hh * 0.07, pad * 0.3) : ''}${big ? (labelsLow ? starsRow(p, hh * 0.075, pad * 0.3) : stars(p, hh * 0.075, pad * 0.3)) : ''}<div style="margin-top:${r(hh * (big ? 0.06 : 0.05))}px;display:flex;align-items:center;gap:${r(hh * 0.15)}px">${prices(p, big ? hh * 0.14 : hh * 0.24, { pct: !big }).replace(`class="pr-prices" style="`, `class="pr-prices" style="flex-wrap:nowrap;`)}${big ? '' : starsRow(p, hh * 0.17)}</div></div>
${cta(big ? hh * 0.085 : hh * 0.16)}</div></div>`;
  }

  const tall = hh / w >= 1.8;
  if (!tall) {
    // Ilman syvättyä tuotekuvaa vanha asettelu: valkoinen tuotekortti ei mahdu tietolaatikon alle.
    if (!ad.cutout) {
      const pad = r(w * 0.05);
      return `<div class="${cls} bn-col" ${box}>${bgLayer(ad)}
<div style="position:relative;display:flex;align-items:center;justify-content:space-between;padding:${pad}px ${pad}px ${r(pad * 0.5)}px">${logo(r(hh * 0.12), w * 0.45)}</div>
${stage(ad, `position:relative;flex:1;min-height:0;margin:0 ${pad}px`, { pad: r(pad * 0.4), radius: r(pad * 0.5), badgeHtml: badge(p, r(w * 0.07), `right:${r(pad * 0.4)}px;top:${r(pad * 0.4)}px`) })}
<div class="pr-info" style="position:relative;flex:none;${infoBox(pad, r(pad * 0.6))}">${name(w * 0.052, 10, 1)}${stars(p, w * 0.042, pad * 0.25)}
<div style="display:flex;align-items:center;justify-content:space-between;gap:${r(pad * 0.5)}px;margin-top:${r(pad * 0.5)}px">${prices(p, w * 0.075, { gap: 0.25 })}${cta(w * 0.042)}</div></div></div>`;
    }
    // 300×250, 336×280 (käyttäjä 12.12.): tuote reippaasti isompana oikeassa reunassa, jatkuu tietolaatikon (aina paneeli) alle.
    // A: merkit vasemmalla logon alla. B: merkit laatikossa, tähdet laatikon yläpuolella.
    const pad = r(w * 0.05);
    const logoH = r(hh * 0.12);
    const so = Boolean(p.rating); // tähdet laatikon yläpuolella kaikissa versioissa (käyttäjä 12.12.)
    const panel = `background:rgba(255,255,255,.95);border-radius:${r(pad * 0.5)}px;padding:${r(pad * 0.5)}px ${r(pad * 0.6)}px;box-shadow:0 1px 6px rgba(0,0,0,.08);`;
    return `<div class="${cls}" ${box}>${bgLayer(ad)}
<div style="position:absolute;left:${pad}px;top:${pad}px;z-index:3">${logo(logoH, w * 0.4)}</div>
${stage(ad, `left:${r(w * 0.3)}px;right:0;top:${r(pad * 0.4)}px;bottom:${r(hh * 0.16)}px`, { pad: 2, radius: 0 })}
${inInfo ? '' : labelChips(ad, r(w * 0.035), { pos: `left:${pad}px;top:${pad + logoH + r(pad * 0.6)}px` })}
<div style="position:absolute;left:${pad}px;right:${pad}px;bottom:${pad}px;z-index:2;display:flex;flex-direction:column;align-items:flex-start;gap:${r(pad * 0.3)}px">${so ? starsRow(p, w * 0.045).replace('class="pr-stars"', 'class="pr-stars pr-stars-out"') : ''}
<div class="pr-info" style="position:relative;width:100%;${panel}">${name(w * 0.052, 10, 1)}${so ? (inInfo ? labelChips(ad, w * 0.036, { mt: pad * 0.25, dir: 'row' }) : '') : stars(p, w * 0.042, pad * 0.25)}
<div style="display:flex;align-items:center;justify-content:space-between;gap:${r(pad * 0.5)}px;margin-top:${r(pad * 0.4)}px">${prices(p, w * 0.075, { gap: 0.25 })}${cta(w * 0.042)}</div></div></div></div>`;
  }

  // 300×600, 160×600
  const narrow = w < 200;
  const pad = r(w * 0.08);
  // 300×600 (paitsi A ilman taustaa): tuote isompana, jatkuu tietolaatikon alle; taustakuvalla tähdet laatikon yläpuolella (käyttäjä 12.12.).
  const big = Boolean(ad.cutout) && !narrow && (Boolean(ad.bgUrl) || inInfo);
  const so = !narrow && Boolean(ad.bgUrl && p.rating);
  const under = r(hh * 0.13);
  const starsTall = (size, mt) => (so ? (inInfo ? labelChips(ad, size * 0.85, { mt, dir: 'row' }) : '') : stars(p, size, mt));
  const infoStyle = big && !ad.bgUrl ? `margin:0 ${pad}px ${pad}px;padding:${r(pad * 0.5)}px ${r(pad * 0.6)}px;border-radius:${r(pad * 0.5)}px;background:rgba(255,255,255,.96);box-shadow:0 2px 10px rgba(0,0,0,.08);` : infoBox(pad, r(pad * 0.7));
  return `<div class="${cls} bn-col" ${box}>${bgLayer(ad)}
<div style="position:relative;display:flex;padding:${pad}px ${pad}px ${r(pad * 0.6)}px;${narrow ? 'justify-content:center' : ''}">${logo(r(w * 0.12), w - 2 * pad)}</div>
${stage(ad, `position:relative;flex:1;min-height:0;margin:${big ? `0 0 -${under}px` : `${r(pad * 0.2)}px ${narrow ? pad : r(pad * 0.4)}px`}`, { pad: r(pad * (big ? 0.1 : 0.4)), radius: r(pad * 0.5), badgeHtml: badge(p, r(w * (narrow ? 0.12 : 0.09)), `right:${r(pad * (big ? 1 : 0.3))}px;top:${r(pad * 0.3)}px`) })}
${so ? `<div style="position:relative;z-index:3;padding:0 ${pad}px;margin:0 0 ${r(pad * 0.25)}px">${starsRow(p, w * 0.06).replace('class="pr-stars"', 'class="pr-stars pr-stars-out"')}</div>` : ''}
<div class="pr-info" style="position:relative;z-index:2;flex:none;${infoStyle}">${name(w * (narrow ? 0.11 : 0.075), 10, narrow ? 3 : 2)}${!narrow ? subHtml(ad, w * 0.045, pad * 0.25, 2) : ''}${starsTall(w * (narrow ? 0.075 : 0.05), pad * 0.3)}
<div style="margin-top:${r(pad * (narrow ? 0.6 : 0.4))}px">${prices(p, w * (narrow ? 0.14 : 0.11), { stack: narrow })}</div>
<div style="display:flex;flex-direction:column;margin-top:${r(pad * (narrow ? 0.8 : 0.5))}px">${cta(w * (narrow ? 0.09 : 0.06))}</div></div></div>`;
}

module.exports = { productBody, productCss, prices, OFFER, BADGE };
