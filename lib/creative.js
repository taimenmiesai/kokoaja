'use strict';

// Mainoskuvien HTML. Asettelu on metamainonnan (taimenmiesai/metamainonta) mallinen,
// mutta värit, fontit ja logo tulevat syötetyltä sivustolta.

const { esc } = require('./util');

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
--fh:${brand.fontHeading}, Helvetica, Arial, sans-serif;--fb:${brand.fontBody}, Helvetica, Arial, sans-serif}
html,body{margin:0;padding:0;background:#fff}
.cr{position:relative;overflow:hidden;font-family:var(--fb);color:var(--text);background:var(--light);-webkit-font-smoothing:antialiased}
.cr *{box-sizing:border-box;margin:0}
.cr img.cr-img{display:block;width:100%;height:100%;object-fit:cover}
.cr-kicker{display:inline-block;background:var(--p);color:var(--on);font-weight:800;text-transform:uppercase;letter-spacing:.06em;border-radius:999px}
.cr-head{font-family:var(--fh);font-weight:800;letter-spacing:-.02em;line-height:1.04;text-wrap:balance}
.cr-sub{font-weight:500;line-height:1.3;text-wrap:pretty}
.cr-brand{display:flex;align-items:center;font-weight:800;letter-spacing:-.01em}
.cr-brand i{display:inline-block;border-radius:50%;background:var(--p);flex:none}
.cr-brand img{display:block;object-fit:contain}
.cr-fb{width:1200px;height:628px;background:var(--dark)}
.cr-fb .cr-media{position:absolute;top:0;bottom:0;right:0;left:440px}
.cr-fb .cr-shade{position:absolute;inset:0;background:linear-gradient(90deg,var(--dark) 0%,var(--dark) 440px,transparent 620px)}
.cr-fb .cr-copy{position:absolute;left:56px;top:56px;bottom:56px;width:500px;display:flex;flex-direction:column}
.cr-fb .cr-kicker{font-size:20px;padding:10px 20px;align-self:flex-start}
.cr-fb .cr-head{color:#fff;font-size:62px;margin-top:28px}
.cr-fb .cr-sub{color:#fff;font-size:26px;margin-top:22px;opacity:.9}
.cr-fb .cr-brand{margin-top:auto;color:#fff;font-size:26px;gap:12px}
.cr-fb .cr-brand i{width:18px;height:18px}
.cr-fb .cr-brand img{height:44px;max-width:220px}
.cr-ig{width:1080px;height:1350px}
.cr-ig .cr-media{position:absolute;left:0;top:0;width:1080px;height:600px}
.cr-ig .cr-panel{position:absolute;left:0;top:600px;width:1080px;height:750px;padding:64px 80px;display:flex;flex-direction:column;border-top:12px solid var(--p);background:var(--light)}
.cr-ig .cr-kicker{font-size:28px;padding:12px 26px;align-self:flex-start}
.cr-ig .cr-head{font-size:96px;margin-top:32px;color:var(--dark)}
.cr-ig .cr-sub{font-size:40px;margin-top:24px}
.cr-ig .cr-foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:24px}
.cr-ig .cr-brand{font-size:34px;gap:14px;color:var(--dark)}
.cr-ig .cr-brand i{width:22px;height:22px}
.cr-ig .cr-brand img{height:64px;max-width:320px}
.cr-ig .cr-domain{font-size:30px;font-weight:700;color:var(--pd)}
.cr-sq{width:calc(var(--u)*1080);height:calc(var(--u)*1080)}
.cr-sq .cr-media{position:absolute;left:0;top:0;width:100%;height:56%}
.cr-sq .cr-panel{position:absolute;left:0;top:56%;width:100%;height:44%;padding:calc(var(--u)*44) calc(var(--u)*64);display:flex;flex-direction:column;border-top:calc(var(--u)*10) solid var(--p);background:var(--light)}
.cr-sq .cr-kicker{font-size:calc(var(--u)*24);padding:calc(var(--u)*10) calc(var(--u)*22);align-self:flex-start}
.cr-sq .cr-head{font-size:calc(var(--u)*76);margin-top:calc(var(--u)*20);color:var(--dark)}
.cr-sq .cr-sub{font-size:calc(var(--u)*32);margin-top:calc(var(--u)*14)}
.cr-sq .cr-foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:calc(var(--u)*24)}
.cr-sq .cr-brand{font-size:calc(var(--u)*30);gap:calc(var(--u)*12);color:var(--dark)}
.cr-sq .cr-brand i{width:calc(var(--u)*20);height:calc(var(--u)*20)}
.cr-sq .cr-brand img{height:calc(var(--u)*52);max-width:calc(var(--u)*300)}
.cr-sq .cr-domain{font-size:calc(var(--u)*26);font-weight:700;color:var(--pd)}
.cr-st{width:1080px;height:1920px;background:var(--dark);color:#fff}
.cr-st .cr-glow{position:absolute;inset:0;background:radial-gradient(900px 700px at 80% 10%,var(--p),transparent 70%);opacity:.35}
.cr-st .cr-top{position:absolute;left:80px;right:80px;top:250px;display:flex;align-items:center;justify-content:space-between}
.cr-st .cr-brand{font-size:36px;gap:14px;color:#fff}
.cr-st .cr-brand i{width:22px;height:22px}
.cr-st .cr-brand img{height:64px;max-width:360px}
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
.cr-bn{display:flex;background:var(--light);border:1px solid rgba(0,0,0,.12)}
.cr-bn .cr-media{flex:none;overflow:hidden}
.cr-bn .bn-copy{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.cr-bn .cr-head{color:var(--dark);line-height:1.08}
.cr-bn .cr-sub{line-height:1.25}
.cr-bn .bn-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto}
.cr-bn .bn-cta{display:inline-block;background:var(--p);color:var(--on);font-weight:800;border-radius:999px;white-space:nowrap;flex:none}
.cr-bn .cr-brand{color:var(--dark);min-width:0;overflow:hidden;white-space:nowrap}
.cr-bn .cr-brand img{max-width:100%}
.cr-bn.bn-row{flex-direction:row;align-items:stretch}
.cr-bn.bn-row .bn-copy{justify-content:center}
.cr-bn.bn-row .bn-side{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}
.cr-bn.bn-col{flex-direction:column}
`;
}

function brandMark(name, logo) {
  return logo
    ? `<div class="cr-brand"><img src="${esc(logo)}" alt="${esc(name)}"></div>`
    : `<div class="cr-brand"><i></i>${esc(name)}</div>`;
}

/** Bannerit (Google Display, IAB-koot): karsittu asettelu, jossa logo, otsikko ja nappi. */
function banner(ad, format, ctx, img) {
  const [w, h] = SIZES[format];
  const cta = esc(ad.callToAction || 'Lue lisää');
  const logo = ctx.logo ? `<div class="cr-brand"><img src="${esc(ctx.logo)}" alt="${esc(ctx.brandName)}"></div>` : `<div class="cr-brand"><i></i>${esc(ctx.brandName)}</div>`;
  const box = (style) => `style="width:${w}px;height:${h}px;${style || ''}"`;
  if (w / h >= 3) {
    // Vaakabannerit: 728×90, 970×250, 320×50
    const tiny = h <= 60;
    const pad = Math.round(h * (tiny ? 0.12 : 0.12));
    const head = Math.round(tiny ? h * 0.3 : Math.min(h * 0.28, w * 0.04));
    const sub = h >= 200 ? `<p class="cr-sub" style="font-size:${Math.round(head * 0.5)}px;margin-top:${Math.round(pad / 2)}px">${esc(ad.sub)}</p>` : '';
    const media = tiny ? '' : `<div class="cr-media" style="width:${Math.round(h * (h >= 200 ? 1.4 : 1.5))}px">${img}</div>`;
    const logoH = Math.round(h * (tiny ? 0.36 : h >= 200 ? 0.16 : 0.26));
    return `<div class="cr cr-bn bn-row" ${box()}>${media}
<div class="bn-copy" style="padding:${pad}px ${pad * 1.5}px"><h1 class="cr-head" data-min="9" style="font-size:${head}px">${esc(ad.headline)}</h1>${sub}</div>
<div class="bn-side" style="padding:${pad}px ${pad * 1.5}px;${tiny ? '' : `max-width:${Math.round(w * 0.3)}px`}">${tiny ? '' : `<div style="height:${logoH}px;display:flex;align-items:center;font-size:${Math.round(logoH * 0.6)}px">${logo.replace('<img ', `<img style="height:${logoH}px" `)}</div>`}
<span class="bn-cta" style="font-size:${Math.round(h * (tiny ? 0.24 : h >= 200 ? 0.09 : 0.16))}px;padding:${Math.round(h * (tiny ? 0.12 : h >= 200 ? 0.045 : 0.07))}px ${Math.round(h * (tiny ? 0.2 : h >= 200 ? 0.1 : 0.16))}px">${cta}</span></div></div>`;
  }
  // Pysty- ja laatikkobannerit: 300×250, 336×280, 300×600, 160×600
  const tall = h / w >= 1.8;
  const pad = Math.round(w * 0.06);
  const head = Math.round(w * (tall ? (w < 200 ? 0.13 : 0.1) : 0.075));
  const sub = tall && w >= 250 ? `<p class="cr-sub" style="font-size:${Math.round(head * 0.55)}px;margin-top:${pad / 2}px">${esc(ad.sub)}</p>` : '';
  const logoH = Math.round(w * (tall ? 0.12 : 0.08));
  return `<div class="cr cr-bn bn-col" ${box()}><div class="cr-media" style="height:${Math.round(h * (tall ? 0.42 : 0.48))}px">${img}</div>
<div class="bn-copy" style="padding:${pad}px"><h1 class="cr-head" data-min="10" style="font-size:${head}px">${esc(ad.headline)}</h1>${sub}
<div class="bn-foot" style="margin-top:auto;padding-top:${pad / 2}px;${tall ? 'flex-direction:column;align-items:stretch;gap:' + pad + 'px' : ''}"><div style="height:${logoH}px;display:flex;align-items:center;font-size:${Math.round(logoH * 0.7)}px;${tall ? 'justify-content:center' : ''}">${logo.replace('<img ', `<img style="height:${logoH}px" `)}</div>
<span class="bn-cta" style="text-align:center;font-size:${Math.round(w * (tall ? 0.075 : 0.05))}px;padding:${Math.round(w * 0.03)}px ${Math.round(w * 0.05)}px">${cta}</span></div></div></div>`;
}

/** Skaalaa saman muotoisen perusasettelun uuteen kokoon. */
function zoomed(html, format, base) {
  const z = SIZES[format][0] / base;
  return Math.abs(z - 1) < 0.001 ? html : `<div style="zoom:${z}">${html}</div>`;
}

function body(ad, format, ctx) {
  const img = `<img class="cr-img" src="${esc(ad.imageUrl)}" alt="${esc(ad.imageAlt)}">`;
  const b = brandMark(ctx.brandName, ctx.logo);
  const layout = layoutOf(format);
  if (layout === 'hero') return `<div class="cr cr-hero">${img}</div>`;
  if (layout === 'bn') return banner(ad, format, ctx, img);
  if (layout === 'sq') {
    const u = SIZES[format][0] / 1080;
    return `<div class="cr cr-sq" style="--u:${u}px"><div class="cr-media">${img}</div>
<div class="cr-panel"><span class="cr-kicker">${esc(ad.kicker)}</span><h1 class="cr-head">${esc(ad.headline)}</h1>
<p class="cr-sub">${esc(ad.sub)}</p><div class="cr-foot">${b}<span class="cr-domain">${esc(ctx.domain)} →</span></div></div></div>`;
  }
  if (layout === 'fb') {
    return zoomed(`<div class="cr cr-fb"><div class="cr-media">${img}</div><div class="cr-shade"></div>
<div class="cr-copy"><span class="cr-kicker">${esc(ad.kicker)}</span><h1 class="cr-head">${esc(ad.headline)}</h1>
<p class="cr-sub">${esc(ad.sub)}</p>${b}</div></div>`, format, 1200);
  }
  if (layout === 'ig') {
    return zoomed(`<div class="cr cr-ig"><div class="cr-media">${img}</div>
<div class="cr-panel"><span class="cr-kicker">${esc(ad.kicker)}</span><h1 class="cr-head">${esc(ad.headline)}</h1>
<p class="cr-sub">${esc(ad.sub)}</p><div class="cr-foot">${b}<span class="cr-domain">${esc(ctx.domain)} →</span></div></div></div>`, format, 1080);
  }
  if (layout === 'st') {
    return `<div class="cr cr-st"><div class="cr-glow"></div>
<div class="cr-top">${b}<span class="cr-kicker">${esc(ad.kicker)}</span></div>
<div class="cr-media">${img}</div>
<div class="cr-stack"><div class="cr-copy"><h1 class="cr-head">${esc(ad.story.headline)}</h1><p class="cr-sub">${esc(ad.story.sub)}</p></div>
<div class="cr-teaser"><div class="cr-thumb">${img}</div><div><span>${esc(ad.story.teaser)}</span><b>${esc(ad.headline)}</b></div></div></div></div>`;
  }
  throw new Error('Tuntematon formaatti: ' + format);
}

/** Koko HTML-sivu yhdelle mainoskuvalle. */
function creativeHtml(ad, format, ctx) {
  return `<!doctype html><html lang="fi"><head><meta charset="utf-8">${fontLinks(ctx.brand)}<style>${css(ctx.brand)}</style></head>
<body>${body(ad, format, ctx)}</body></html>`;
}

/** Ajetaan selaimessa: pienentää otsikoita, kunnes teksti mahtuu alueelleen. */
/* istanbul ignore next */
function fitInPage() {
  document.querySelectorAll('.cr-stack .cr-copy, .cr-fb .cr-copy, .cr-panel, .cr-bn .bn-copy').forEach((box) => {
    const h = box.querySelector('.cr-head');
    if (!h) return;
    const min = Number(h.dataset.min) || 36;
    const step = min < 20 ? 1 : 4;
    let size = parseFloat(getComputedStyle(h).fontSize);
    while (box.scrollHeight > box.clientHeight + 1 && size > min) {
      size -= step;
      h.style.fontSize = size + 'px';
    }
  });
}

module.exports = { SIZES, LAYOUT, layoutOf, creativeHtml, fitInPage, fontLinks };
