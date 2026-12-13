'use strict';

// Mainoskuvien HTML. Asettelu on metamainonnan (taimenmiesai/metamainonta) mallinen,
// mutta värit, fontit ja logo tulevat syötetyltä sivustolta.

const { esc } = require('./util');
const { productBody, productCss } = require('./productCreative');
const { reviewBody, reviewCss } = require('./reviewCreative');

const SIZES = {
  facebook: [1200, 628],
  facebook_square: [1080, 1080],
  facebook_portrait: [1080, 1350],
  facebook_story: [1080, 1920],
  instagram: [1080, 1350],
  instagram_square: [1080, 1080],
  instagram_landscape: [1080, 566],
  story: [1080, 1920],
  display: [1200, 628],
  display_square: [1200, 1200],
  display_portrait: [960, 1200],
  banner_300x250: [300, 250],
  banner_336x280: [336, 280],
  banner_728x90: [728, 90],
  banner_300x600: [300, 600],
  banner_160x600: [160, 600],
  banner_320x50: [320, 50],
  banner_970x250: [970, 250],
  newsletter_hero: [1200, 600],
};

/** Asettelu kullekin koolle. Saman muotoiset koot käyttävät samaa asettelua skaalattuna. */
const LAYOUT = {
  facebook: 'fb',
  display: 'fb',
  instagram_landscape: 'fb',
  instagram: 'ig',
  facebook_portrait: 'ig',
  display_portrait: 'ig',
  instagram_square: 'sq',
  facebook_square: 'sq',
  display_square: 'sq',
  story: 'st',
  facebook_story: 'st',
  newsletter_hero: 'hero',
};
const layoutOf = (format) => LAYOUT[format] || (format.startsWith('banner_') ? 'bn' : null);

function firstFamily(stack) {
  const f = String(stack || '').split(',')[0].trim().replace(/^"|"$/g, '');
  return /^[A-Za-z][\w\s-]{1,40}$/.test(f) ? f : null;
}

/** Yrittää ladata sivuston fontit Google Fontsista. Jos fonttia ei löydy, käytetään varafonttia. */
function fontLinks(brand) {
  const fams = [...new Set([firstFamily(brand.fontHeading), firstFamily(brand.fontBody)].filter(Boolean))].filter(
    (f) => !/^(helvetica|arial|sans-serif|serif|system-ui|times|georgia|verdana|tahoma|-apple-system)$/i.test(f)
  );
  return fams
    .map((f) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;600;700;800;900&display=swap">`)
    .join('');
}

function css(brand) {
  return `
:root{--p:${brand.primary};--pd:${brand.primaryDeep};--on:${brand.onPrimary};--dark:${brand.dark};--light:${brand.light};--text:${brand.text};
--cta:${brand.cta || brand.primary};--oncta:${brand.onCta || brand.onPrimary};--badge:${brand.badge || brand.primary};--onbadge:${brand.onBadge || brand.onPrimary};--line:${brand.line || brand.primary};
--fh:${brand.fontHeading}, Helvetica, Arial, sans-serif;--fb:${brand.fontBody}, Helvetica, Arial, sans-serif}
html,body{margin:0;padding:0;background:#fff}
.cr{position:relative;overflow:hidden;font-family:var(--fb);color:var(--text);background:var(--light);-webkit-font-smoothing:antialiased}
.cr *{box-sizing:border-box;margin:0}
.cr img.cr-img{display:block;width:100%;height:100%;object-fit:cover}
.cr-kicker{display:inline-block;background:var(--badge);color:var(--onbadge);font-weight:800;text-transform:uppercase;letter-spacing:.06em;border-radius:999px}
.cr-head{font-family:var(--fh);font-weight:800;letter-spacing:-.02em;line-height:1.04;text-wrap:balance}
.cr-sub{font-weight:500;line-height:1.3;text-wrap:pretty}
.cr-brand{display:flex;align-items:center;font-weight:800;letter-spacing:-.01em}
.cr-brand i{display:inline-block;border-radius:50%;background:var(--p);flex:none}
.cr-brand img{display:block;object-fit:contain}
.cr-plate{display:inline-flex;align-items:center;background:rgba(255,255,255,.94);color:var(--dark)}
.cr-plate.pl-dark{background:rgba(16,18,20,.86);color:#fff}
.cr-brand.no-plate{padding-left:0!important;padding-right:0!important}
.cr-domain{font-weight:700;color:var(--pd);white-space:nowrap}
.cr-fb{width:1200px;height:628px;background:var(--dark)}
.cr-fb .cr-media{position:absolute;top:0;bottom:0;right:0;left:440px}
.cr-fb .cr-shade{position:absolute;inset:0;background:linear-gradient(90deg,var(--dark) 0%,var(--dark) 430px,transparent 720px)}
.cr-fb .cr-copy{position:absolute;left:64px;top:60px;bottom:60px;width:500px;display:flex;flex-direction:column}
.cr-fb .cr-mid{margin:auto 0;padding:24px 0}
.cr-fb .cr-head{color:#fff;font-size:62px}
.cr-fb .cr-sub{color:#fff;font-size:26px;margin-top:22px;opacity:.9}
.cr-fb .cr-brand{font-size:26px;gap:12px;padding:10px 16px;border-radius:12px;align-self:flex-start}
.cr-fb .cr-brand i{width:18px;height:18px}
.cr-fb .cr-brand img{height:130px;max-width:480px}
.cr-fb .cr-domain{color:#fff;font-size:24px;opacity:.85}
.cr-ig{width:1080px;height:1350px}
.cr-ig .cr-media{position:absolute;left:0;top:0;width:1080px;height:640px}
.cr-ig .cr-media .cr-brand{position:absolute;left:72px;top:64px;font-size:34px;gap:14px;padding:16px 24px;border-radius:18px}
.cr-ig .cr-brand i{width:22px;height:22px}
.cr-ig .cr-brand img{height:160px;max-width:432px}
.cr-ig .cr-panel{position:absolute;left:0;top:640px;width:1080px;height:710px;padding:80px 88px 72px;display:flex;flex-direction:column;border-top:12px solid var(--line);background:var(--light)}
.cr-ig .cr-head{font-size:100px;color:var(--dark)}
.cr-ig .cr-sub{font-size:40px;margin-top:28px}
.cr-ig .cr-foot{margin-top:auto;display:flex;justify-content:flex-end}
.cr-ig .cr-domain{font-size:32px}
.cr-sq{width:calc(var(--u)*1080);height:calc(var(--u)*1080)}
.cr-sq .cr-media{position:absolute;left:0;top:0;width:100%;height:54%}
.cr-sq .cr-media .cr-brand{position:absolute;left:calc(var(--u)*64);top:calc(var(--u)*56);font-size:calc(var(--u)*30);gap:calc(var(--u)*12);padding:calc(var(--u)*14) calc(var(--u)*22);border-radius:calc(var(--u)*16)}
.cr-sq .cr-brand i{width:calc(var(--u)*20);height:calc(var(--u)*20)}
.cr-sq .cr-brand img{height:calc(var(--u)*160);max-width:calc(var(--u)*432)}
.cr-sq .cr-panel{position:absolute;left:0;top:54%;width:100%;height:46%;padding:calc(var(--u)*60) calc(var(--u)*72) calc(var(--u)*52);display:flex;flex-direction:column;border-top:calc(var(--u)*10) solid var(--line);background:var(--light)}
.cr-sq .cr-head{font-size:calc(var(--u)*80);color:var(--dark)}
.cr-sq .cr-sub{font-size:calc(var(--u)*32);margin-top:calc(var(--u)*18)}
.cr-sq .cr-foot{margin-top:auto;display:flex;justify-content:flex-end}
.cr-sq .cr-domain{font-size:calc(var(--u)*28)}
.cr-st{width:1080px;height:1920px;background:var(--dark);color:#fff}
.cr-st .cr-glow{position:absolute;inset:0;background:radial-gradient(900px 700px at 80% 10%,var(--p),transparent 70%);opacity:.35}
.cr-st .cr-top{position:absolute;left:80px;right:80px;top:250px;display:flex;align-items:center;justify-content:space-between}
.cr-st .cr-brand{font-size:36px;gap:14px;padding:14px 22px;border-radius:16px}
.cr-st .cr-brand i{width:22px;height:22px}
.cr-st .cr-brand img{height:160px;max-width:432px}
.cr-st .cr-kicker{font-size:26px;padding:12px 24px}
.cr-st .cr-media{position:absolute;left:80px;right:80px;top:360px;height:620px;border-radius:36px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.35)}
.cr-st .cr-stack{position:absolute;left:80px;right:80px;top:1030px;bottom:340px;display:flex;flex-direction:column;gap:40px}
.cr-st .cr-copy{flex:1;min-height:0;overflow:hidden}
.cr-st .cr-head{font-size:96px;color:#fff}
.cr-st .cr-sub{font-size:42px;margin-top:24px;opacity:.9}
.cr-st .cr-teaser{display:flex;gap:28px;align-items:center;background:#fff;color:var(--dark);border-radius:28px;padding:24px;flex:none}
.cr-st .cr-thumb{width:150px;height:150px;border-radius:18px;overflow:hidden;flex:none}
.cr-st .cr-teaser span{display:block;font-size:26px;font-weight:700;color:var(--pd)}
.cr-st .cr-teaser b{display:block;font-size:36px;line-height:1.15;margin-top:6px}
.cr-hero{width:1200px;height:600px}
.cr-bn{display:flex;background:var(--light)}
.cr-bn.bn-frame::after{content:"";position:absolute;inset:0;border:1px solid #C8C8C8;pointer-events:none}
.cr-bn .cr-media{position:relative;overflow:hidden;flex:none;min-height:0}
.cr-bn .cr-head{color:var(--dark);line-height:1.08}
.cr-bn .cr-sub{line-height:1.25}
.cr-bn .bn-copy{min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;justify-content:center}
.cr-bn .bn-cta{display:inline-block;background:var(--cta);color:var(--oncta);font-weight:800;border-radius:var(--ctar,999px);white-space:nowrap;flex:none;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.18)}
.cr-bn .cr-brand{color:var(--dark);min-width:0;overflow:hidden;white-space:nowrap;flex:none}
.cr-bn .cr-brand img{max-width:100%;height:100%}
.cr-bn.bn-row{flex-direction:row;align-items:center}
.cr-bn.bn-photo{background:var(--dark)}
.cr-bn.bn-photo>.cr-media{position:absolute;inset:0}
.cr-bn.bn-photo .bn-shade{position:absolute;inset:0;background:linear-gradient(90deg,var(--dark) 0%,rgba(0,0,0,.62) 55%,rgba(0,0,0,.35) 100%)}
.cr-bn.bn-photo .cr-head,.cr-bn.bn-photo .cr-sub{color:#fff}
.cr-bn.bn-photo .cr-brand{border-radius:6px}
.cr-bn.bn-photo>*:not(.cr-media):not(.bn-shade){position:relative}
.cr-bn.bn-col{flex-direction:column}
.cr-bn .bn-over{position:absolute;justify-content:flex-end;background:linear-gradient(0deg,rgba(0,0,0,.72) 0%,rgba(0,0,0,.45) 55%,transparent 100%)}
.cr-bn .bn-over .cr-head{color:#fff}
`;
}

/**
 * Logon versio ja pohja taustan mukaan. bg: 'light' (vaalea pohja), 'dark' (tumma pohja) tai
 * 'photo' (valokuvan päällä, aina laatta). ctx.logo on päälogo, ctx.logoTone sen sävy ('dark' tai
 * 'light', oletus 'dark') ja ctx.logoOnDark valkoinen versio tummille taustoille.
 * Palauttaa { src, plate: null | 'light' | 'dark' }.
 */
function logoChoice(ctx, bg) {
  const main = ctx.logo || null;
  const white = ctx.logoOnDark || null;
  const lightMain = main && ctx.logoTone === 'light';
  if (!main && !white) return { src: null, plate: bg === 'light' ? null : 'light' };
  if (bg === 'light') {
    if (main && !lightMain) return { src: main, plate: null };
    return { src: main || white, plate: 'dark' };
  }
  if (bg === 'dark') {
    if (white) return { src: white, plate: null };
    if (lightMain) return { src: main, plate: null };
    return { src: main, plate: 'light' };
  }
  if (main && !lightMain) return { src: main, plate: 'light' };
  return { src: main || white, plate: 'dark' };
}

function plateClass(plate) {
  return plate ? ` cr-plate${plate === 'dark' ? ' pl-dark' : ''}` : ' no-plate';
}

/**
 * Logo. height (valinnainen) on logon korkeus pikseleinä (PR #20: FB 130 px, IG, neliö ja story
 * 160 px); ilman sitä koko tulee asettelun CSS:stä.
 */
function brandMark(ctx, bg, height = null, maxW = null) {
  const { src, plate } = logoChoice(ctx, bg);
  const cls = 'cr-brand' + plateClass(plate);
  if (height) {
    const r = Math.round;
    const pad = plate ? r(height * 0.12) : 0;
    const box = `style="padding:${pad}px ${r(pad * 1.4)}px;border-radius:${r(height * 0.1)}px;font-size:${r(height * 0.36)}px;gap:${r(height * 0.08)}px"`;
    return src
      ? `<div class="${cls}" ${box}><img src="${esc(src)}" alt="${esc(ctx.brandName)}" style="height:${height}px;max-width:${maxW || r(height * 3.2)}px"></div>`
      : `<div class="${cls}" ${box}><i style="width:${r(height * 0.2)}px;height:${r(height * 0.2)}px"></i>${esc(ctx.brandName)}</div>`;
  }
  return src
    ? `<div class="${cls}"><img src="${esc(src)}" alt="${esc(ctx.brandName)}"></div>`
    : `<div class="${cls}"><i></i>${esc(ctx.brandName)}</div>`;
}

/**
 * Bannerin logo. Vähimmäiskorkeus on 16 % bannerin lyhyemmästä sivusta, kuitenkin vähintään 28 px.
 */
function bannerLogo(ctx, height, { bg = 'light', maxW, center = false, format }) {
  const r = Math.round;
  const [w, h] = SIZES[format];
  const minLogo = Math.max(28, r(Math.min(w, h) * 0.16));
  const { src, plate } = logoChoice(ctx, bg);
  let pad = plate ? r(height * 0.16) : 0;
  if (height - 2 * pad < minLogo) height = minLogo + 2 * pad;
  if (plate) pad = r(height * 0.16);
  const inner = src
    ? `<img src="${esc(src)}" alt="${esc(ctx.brandName)}">`
    : `<i style="width:${r(height * 0.35)}px;height:${r(height * 0.35)}px;margin-right:${r(height * 0.2)}px"></i>${esc(ctx.brandName)}`;
  return `<div class="cr-brand${plate ? plateClass(plate) : ''}" style="height:${height}px;max-width:${r(maxW == null ? w * 0.4 : maxW)}px;font-size:${r((height - 2 * pad) * 0.62)}px;padding:${pad}px ${r(pad * 1.5)}px;${center ? 'align-self:center' : ''}">${inner}</div>`;
}

/**
 * Bannerit (Google Display, IAB-koot) bannerien asetteluohjeen (docs/bannerien-asettelu.md) mukaan:
 * vaaka vasemmalta oikealle (logo, otsikko, CTA), neliö ylhäältä alas (logo, kuva ja otsikko, CTA)
 * ja pysty kerroksittain (logo, otsikko, kuva, CTA). Vaalea pohja saa ohuen harmaan kehyksen.
 */
function banner(ad, format, ctx, img) {
  const [w, h] = SIZES[format];
  const r = Math.round;
  const cta = esc(ad.callToAction || 'Lue lisää');
  const box = `style="width:${w}px;height:${h}px"`;
  const brand = (height, { bg = 'light', maxW = w * 0.4, center = false } = {}) => bannerLogo(ctx, height, { bg, maxW, center, format });
  const button = (size, extra = '') =>
    `<span class="bn-cta" style="font-size:${r(size)}px;padding:${r(size * 0.55)}px ${r(size * 1.1)}px;${extra}">${cta}</span>`;

  if (w / h >= 3) {
    if (h <= 60) {
      // Mobiilibanneri 320×50: vain otsikko ja CTA, logo ei mahdu luettavana.
      return `<div class="cr cr-bn bn-row bn-frame" ${box}>
<div class="bn-copy" style="flex:1;height:100%;padding:0 ${r(h * 0.16)}px 0 ${r(h * 0.24)}px"><h1 class="cr-head" data-min="12" style="font-size:${r(h * 0.3)}px">${esc(ad.headline)}</h1></div>
${button(h * 0.24, `margin-right:${r(h * 0.2)}px`)}</div>`;
    }
    // Vaakabannerit 728×90 ja 970×250: kuva taustalla tummalla läpikuultavalla pinnalla,
    // logo vasemmalla, otsikko keskellä, CTA oikealla.
    const big = h >= 200;
    const pad = r(h * (big ? 0.14 : 0.16));
    const head = r(big ? h * 0.17 : h * 0.25);
    const sub = big ? `<p class="cr-sub" style="font-size:${r(head * 0.48)}px;margin-top:${r(pad / 3)}px">${esc(ad.sub)}</p>` : '';
    return `<div class="cr cr-bn bn-row bn-photo" ${box}><div class="cr-media">${img}</div><div class="bn-shade"></div>
<div style="padding-left:${pad}px;flex:none">${brand(r(h * (big ? 0.24 : 0.4)), { bg: 'dark', maxW: w * 0.2 })}</div>
<div class="bn-copy" style="flex:1;height:100%;padding:${pad}px ${r(pad * 1.3)}px"><h1 class="cr-head" data-min="12" style="font-size:${head}px">${esc(ad.headline)}</h1>${sub}</div>
${button(big ? h * 0.088 : h * 0.17, `margin-right:${pad}px`)}</div>`;
  }

  const tall = h / w >= 1.8;
  if (!tall) {
    // Neliö ja suorakulmio 300×250, 336×280: logo ylhäällä, kuva ja otsikko keskellä, CTA alhaalla.
    const pad = r(w * 0.05);
    const logoH = r(h * 0.12);
    return `<div class="cr cr-bn bn-col bn-frame" ${box}>
<div style="display:flex;align-items:center;padding:${pad}px ${pad}px ${r(pad * 0.7)}px">${brand(logoH, { maxW: w * 0.4 })}</div>
<div class="cr-media" style="flex:1">${img}<div class="bn-copy bn-over" style="inset:0;padding:${pad}px"><h1 class="cr-head" data-min="12" style="font-size:${r(w * 0.074)}px">${esc(ad.headline)}</h1></div></div>
<div style="display:flex;justify-content:center;padding:${r(pad * 0.75)}px ${pad}px">${button(w * 0.05)}</div></div>`;
  }

  // Pystybannerit 300×600, 160×600: logo, otsikko, kuva ja alimpana painike.
  const narrow = w < 200;
  const pad = r(w * 0.08);
  const head = r(w * (narrow ? 0.13 : 0.1));
  const sub = narrow ? '' : `<p class="cr-sub" style="font-size:${r(head * 0.55)}px;margin-top:${r(pad / 2)}px">${esc(ad.sub)}</p>`;
  return `<div class="cr cr-bn bn-col bn-frame" ${box}>
<div style="display:flex;padding:${pad}px ${pad}px 0;${narrow ? 'justify-content:center' : ''}">${brand(r(w * 0.12), { maxW: w - 2 * pad })}</div>
<div class="bn-copy" style="flex:none;height:${r(h * 0.3)}px;padding:${r(pad * 0.6)}px ${pad}px"><h1 class="cr-head" data-min="12" style="font-size:${head}px">${esc(ad.headline)}</h1>${sub}</div>
<div class="cr-media" style="flex:1">${img}</div>
<div style="display:flex;flex-direction:column;padding:${pad}px">${button(w * (narrow ? 0.09 : 0.065))}</div></div>`;
}

/** Skaalaa saman muotoisen perusasettelun uuteen kokoon. */
function zoomed(html, format, base) {
  const z = SIZES[format][0] / base;
  return Math.abs(z - 1) < 0.001 ? html : `<div style="zoom:${z}">${html}</div>`;
}

function body(ad, format, ctx) {
  if (ad.review) {
    return reviewBody(ad, format, ctx, { SIZES, layoutOf, brandMark, logoChoice, zoomed, bannerLogo: (c, height, o) => bannerLogo(c, height, { ...o, format }) });
  }
  if (ad.product) {
    return productBody(ad, format, ctx, { SIZES, layoutOf, brandMark, logoChoice, zoomed, bannerLogo: (c, height, o) => bannerLogo(c, height, { ...o, format }) });
  }
  const img = `<img class="cr-img" src="${esc(ad.imageUrl)}" alt="${esc(ad.imageAlt)}">`;
  const layout = layoutOf(format);
  if (layout === 'hero') return `<div class="cr cr-hero">${img}</div>`;
  if (layout === 'bn') return banner(ad, format, ctx, img);
  // Meta ja responsiivinen display: logo ylävasemmalla (valokuvan päällä vaalealla pinnalla),
  // otsikko suurimpana ja osoite nuolineen katseen päätepisteenä. Yläotsikko vain storyssa.
  const onPhoto = brandMark(ctx, 'photo');
  const onDark = brandMark(ctx, 'dark');
  const domain = `<span class="cr-domain">${esc(ctx.domain)} →</span>`;
  if (layout === 'sq') {
    const u = SIZES[format][0] / 1080;
    return `<div class="cr cr-sq" style="--u:${u}px"><div class="cr-media">${img}${onPhoto}</div>
<div class="cr-panel"><h1 class="cr-head">${esc(ad.headline)}</h1>
<p class="cr-sub">${esc(ad.sub)}</p><div class="cr-foot">${domain}</div></div></div>`;
  }
  if (layout === 'fb') {
    return zoomed(`<div class="cr cr-fb"><div class="cr-media">${img}</div><div class="cr-shade"></div>
<div class="cr-copy">${onDark}<div class="cr-mid"><h1 class="cr-head">${esc(ad.headline)}</h1>
<p class="cr-sub">${esc(ad.sub)}</p></div>${domain}</div></div>`, format, 1200);
  }
  if (layout === 'ig') {
    return zoomed(`<div class="cr cr-ig"><div class="cr-media">${img}${onPhoto}</div>
<div class="cr-panel"><h1 class="cr-head">${esc(ad.headline)}</h1>
<p class="cr-sub">${esc(ad.sub)}</p><div class="cr-foot">${domain}</div></div></div>`, format, 1080);
  }
  if (layout === 'st') {
    return `<div class="cr cr-st"><div class="cr-glow"></div>
<div class="cr-top">${onDark}<span class="cr-kicker">${esc(ad.kicker)}</span></div>
<div class="cr-media">${img}</div>
<div class="cr-stack"><div class="cr-copy"><h1 class="cr-head">${esc(ad.story.headline)}</h1><p class="cr-sub">${esc(ad.story.sub)}</p></div>
<div class="cr-teaser"><div class="cr-thumb">${img}</div><div><span>${esc(ad.story.teaser)}</span><b>${esc(ad.headline)}</b></div></div></div></div>`;
  }
  throw new Error('Tuntematon formaatti: ' + format);
}

/** Koko HTML-sivu yhdelle mainoskuvalle. */
function creativeHtml(ad, format, ctx) {
  return `<!doctype html><html lang="fi"><head><meta charset="utf-8">${fontLinks(ctx.brand)}<style>${css(ctx.brand)}${ad.product ? productCss(ctx.brand) : ''}${ad.review ? reviewCss() : ''}</style></head>
<body>${body(ad, format, ctx)}</body></html>`;
}

/** Ajetaan selaimessa: pienentää otsikoita, kunnes teksti mahtuu alueelleen. */
/* istanbul ignore next */
function fitInPage() {
  // Tuotetähdet yhtä leveiksi kuin hintakenttä.
  document.querySelectorAll('.pr .pr-info').forEach((box) => {
    const st = box.querySelector('.pr-stars');
    const pr = box.querySelector('.pr-now');
    const row = st && st.querySelector('i');
    if (!row || !pr || !row.offsetWidth) return;
    st.style.fontSize = (parseFloat(getComputedStyle(st).fontSize) * pr.offsetWidth * (Number(st.dataset.k) || 1)) / row.offsetWidth + 'px';
  });
  // Laatikon ulkopuolella olevat tähdet (taustakuvalla) samoin hinnan levyisiksi.
  document.querySelectorAll('.pr .pr-stars-out').forEach((st) => {
    const pr = document.querySelector('.pr .pr-now');
    const row = st.querySelector('i');
    if (!row || !pr || !row.offsetWidth) return;
    st.style.fontSize = (parseFloat(getComputedStyle(st).fontSize) * pr.offsetWidth * (Number(st.dataset.k) || 1)) / row.offsetWidth + 'px';
  });
  document.querySelectorAll('.cr-stack .cr-copy, .cr-fb .cr-copy, .cr-panel, .cr-bn .bn-copy, .pr .pr-text, .pr .pr-info, .rv .rv-text, .rv .bn-copy').forEach((box) => {
    const h = box.querySelector('.cr-head');
    if (!h) return;
    const min = Number(h.dataset.min) || 36;
    const step = min < 20 ? 1 : 4;
    const start = parseFloat(getComputedStyle(h).fontSize);
    let size = start;
    // Mitataan ylivuodon määrää (ei korkeutta): joustava laatikko lyhenee otsikon mukana, vaikka ylivuoto ei pienene.
    const over = () => box.scrollHeight - box.clientHeight;
    let prev = over();
    while (over() > 1 && size > min) {
      size -= step;
      h.style.fontSize = size + 'px';
      // Jos otsikon pienentäminen ei vähennä ylivuotoa, se johtuu muusta: palautetaan koko.
      if (over() >= prev && size <= start - 3 * step) { h.style.fontSize = start + 'px'; break; }
      if (over() < prev) prev = over();
    }
  });
}

module.exports = { SIZES, LAYOUT, layoutOf, creativeHtml, fitInPage, fontLinks, logoChoice };
