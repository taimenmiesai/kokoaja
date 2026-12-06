'use strict';

// Sivuprofiili: syötetyn sivuston sisältö, kuvat ja ilme (värit, fontit, logo).
// Kampanjan materiaalit tehdään tämän sivuston omalla ilmeellä.

const { withPage } = require('./browser');
const { productInPage } = require('./product');
const { reviewsInPage } = require('./reviews');

/** Ajetaan selaimessa: kerää sisällön ja tyylit. */
/* istanbul ignore next */
function collectInPage() {
  const abs = (u) => {
    try {
      return new URL(u, location.href).href;
    } catch {
      return null;
    }
  };
  const meta = (sel) => {
    const el = document.querySelector(sel);
    return el ? (el.getAttribute('content') || '').trim() : '';
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const cs = (el) => (el ? getComputedStyle(el) : null);

  const headings = [...document.querySelectorAll('h1, h2, h3')]
    .filter(visible)
    .map((h) => ({ level: Number(h.tagName[1]), text: h.innerText.trim().replace(/\s+/g, ' ') }))
    .filter((h) => h.text)
    .slice(0, 40);

  const main = document.querySelector('main, [role=main], article') || document.body;
  const text = (main.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 12000);

  const images = [...document.images]
    .filter((i) => i.naturalWidth >= 300 && i.naturalHeight >= 200 && visible(i))
    .map((i) => ({ src: abs(i.currentSrc || i.src), alt: (i.alt || '').trim(), width: i.naturalWidth, height: i.naturalHeight }))
    .filter((i) => i.src && /^https?:/.test(i.src));
  const seen = new Set();
  const uniqImages = images.filter((i) => (seen.has(i.src) ? false : seen.add(i.src))).slice(0, 15);

  const logoEl =
    document.querySelector('header img[class*=logo i], header img[alt*=logo i], img[class*=logo i], img[id*=logo i], .logo img, [class*=logo i] img, header img') || null;
  const logo = logoEl && logoEl.naturalWidth >= 24 ? abs(logoEl.currentSrc || logoEl.src) : null;
  const iconEl = document.querySelector('link[rel~="apple-touch-icon"], link[rel~="icon"]');

  const nav = [...document.querySelectorAll('header a[href], nav a[href]')]
    .filter(visible)
    .map((a) => ({ text: a.innerText.trim().replace(/\s+/g, ' '), href: abs(a.getAttribute('href')) }))
    .filter((a) => a.text && a.href && a.href.startsWith(location.origin))
    .slice(0, 20);

  const header = document.querySelector('header, [role=banner], .site-header, #masthead');
  const buttons = [...document.querySelectorAll('button, a[class*=btn i], a[class*=button i], .wp-block-button__link, input[type=submit]')]
    .filter(visible)
    .slice(0, 30)
    .map((b) => ({ bg: cs(b).backgroundColor, color: cs(b).color }));
  const links = [...document.querySelectorAll('main a[href], article a[href], p a[href]')]
    .filter(visible)
    .slice(0, 40)
    .map((a) => cs(a).color);
  const accents = [...document.querySelectorAll('h1, h2, h3, mark, .has-background, [class*=accent i], [class*=highlight i]')]
    .filter(visible)
    .slice(0, 40)
    .map((el) => ({ bg: cs(el).backgroundColor, color: cs(el).color }));
  const h1 = document.querySelector('h1, h2');
  const bodyBg = cs(document.body).backgroundColor;
  const htmlBg = cs(document.documentElement).backgroundColor;

  return {
    url: location.href,
    title: document.title.trim(),
    description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
    siteName: meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]'),
    lang: (document.documentElement.getAttribute('lang') || '').slice(0, 2).toLowerCase(),
    ogImage: abs(meta('meta[property="og:image"]')) || null,
    headings,
    text,
    images: uniqImages,
    logo,
    favicon: iconEl ? abs(iconEl.getAttribute('href')) : null,
    nav,
    styles: {
      themeColor: meta('meta[name="theme-color"]'),
      bodyBg: bodyBg === 'rgba(0, 0, 0, 0)' ? htmlBg : bodyBg,
      bodyColor: cs(document.body).color,
      headerBg: header ? cs(header).backgroundColor : null,
      headerColor: header ? cs(header).color : null,
      buttons,
      links,
      accents,
      fontBody: cs(document.body).fontFamily,
      fontHeading: h1 ? cs(h1).fontFamily : cs(document.body).fontFamily,
    },
  };
}

async function collectProfile(url, { allowPrivate = false, timeoutMs = 30_000, product = false, reviews = null } = {}) {
  return withPage(
    async (page) => {
      let response;
      try {
        response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
      } catch (err) {
        const e = new Error('Sivua ei saatu avattua: ' + String(err.message).split('\n')[0]);
        e.userFacing = true;
        throw e;
      }
      if (response && response.status() >= 400) {
        const e = new Error(`Sivu vastasi virheellä ${response.status()}.`);
        e.userFacing = true;
        throw e;
      }
      await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
      // Laiskasti ladattavat kuvat näkyviin.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight && y < 8000; y += 800) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
      }).catch(() => {});
      await page.waitForTimeout(400);
      const data = await page.evaluate(collectInPage);
      // Tuotemainos: tuotteen nimi, hinnat ja kuvat samalta sivulta.
      const productRaw = product ? await page.evaluate(productInPage).catch(() => null) : undefined;
      // Arvostelumainos: yritys- tai tuotearvostelut (Judge.me-rajapinta tai schema.org).
      const reviewsRaw = reviews ? await page.evaluate(reviewsInPage, reviews).catch(() => null) : undefined;
      return { ...data, brand: brandFromStyles(data.styles), ...(product ? { productRaw } : {}), ...(reviews ? { reviewsRaw } : {}) };
    },
    { allowPrivate }
  );
}

// ---------- värit ----------

function parseColor(s) {
  if (!s) return null;
  s = String(s).trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) {
    let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a };
  }
  return null;
}

const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('').toUpperCase();

function luminance(c) {
  const f = (v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function saturation(c) {
  const max = Math.max(c.r, c.g, c.b) / 255;
  const min = Math.min(c.r, c.g, c.b) / 255;
  if (max === 0) return 0;
  return (max - min) / max;
}

const mix = (c, d, t) => ({ r: Math.round(c.r + (d.r - c.r) * t), g: Math.round(c.g + (d.g - c.g) * t), b: Math.round(c.b + (d.b - c.b) * t), a: 1 });
const WHITE = { r: 255, g: 255, b: 255, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };

/**
 * Päättelee sivuston tyyleistä brändivärit. Korostusväri on yleisin selvästi värikäs
 * väri painikkeista, linkeistä ja korostuksista; theme-color painaa eniten.
 */
function brandFromStyles(st = {}) {
  const votes = new Map();
  const vote = (s, w) => {
    const c = parseColor(s);
    if (!c || c.a < 0.5 || saturation(c) < 0.25) return;
    const l = luminance(c);
    if (l > 0.85 || l < 0.01) return;
    const k = hex(c);
    votes.set(k, (votes.get(k) || 0) + w);
  };
  vote(st.themeColor, 6);
  for (const b of st.buttons || []) {
    vote(b.bg, 3);
    vote(b.color, 1);
  }
  for (const l of st.links || []) vote(l, 1);
  for (const a of st.accents || []) {
    vote(a.bg, 2);
    vote(a.color, 1);
  }
  vote(st.headerBg, 2);
  const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
  const primary = best ? parseColor(best[0]) : parseColor('#1F6FEB');

  // Tumma väri: ensisijaisesti tumma ylätunniste (brändin oma tumma), sitten tummin tekstiväri.
  const header = parseColor(st.headerBg);
  const candidates = [st.bodyColor, st.headerColor].map(parseColor).filter((c) => c && c.a >= 0.5);
  const darkest = candidates.sort((a, b) => luminance(a) - luminance(b))[0];
  const dark =
    header && header.a >= 0.5 && luminance(header) < 0.08 ? header : darkest && luminance(darkest) < 0.08 ? darkest : mix(primary, BLACK, 0.78);

  const bg = parseColor(st.bodyBg);
  const light = bg && bg.a >= 0.5 && luminance(bg) > 0.8 && luminance(bg) < 0.98 ? bg : mix(primary, WHITE, 0.92);

  const textC = parseColor(st.bodyColor);
  const text = textC && contrast(textC, WHITE) >= 7 ? textC : parseColor('#1D1D1F');
  const onPrimary = contrast(primary, WHITE) >= contrast(primary, dark) ? WHITE : dark;
  // Korostusväri tekstinä vaalealla pohjalla: tummennetaan, kunnes kontrasti riittää (WCAG AA).
  let primaryDeep = primary;
  for (let i = 0; i < 12 && contrast(primaryDeep, WHITE) < 4.5; i++) primaryDeep = mix(primaryDeep, BLACK, 0.12);

  return {
    primary: hex(primary),
    primaryDeep: hex(primaryDeep),
    onPrimary: hex(onPrimary),
    dark: hex(dark),
    light: hex(light),
    text: hex(text),
    fontHeading: cleanFont(st.fontHeading),
    fontBody: cleanFont(st.fontBody),
  };
}

/** Pitää vain fonttinimet (ei url-funktioita tai muuta CSS:ää). */
function cleanFont(f) {
  const s = String(f || '')
    .split(',')
    .map((x) => x.trim().replace(/^["']|["']$/g, ''))
    .filter((x) => /^[\w\s-]{1,40}$/.test(x))
    .slice(0, 3);
  return s.length ? s.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(', ') : 'Helvetica, Arial, sans-serif';
}

module.exports = { collectProfile, brandFromStyles, parseColor, contrast, luminance, cleanFont };
