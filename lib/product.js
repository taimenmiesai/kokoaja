'use strict';

// Tuotemainos: tuotesivulta tuotenimi, hinta, normaalihinta (alennus) ja tuotekuvat.
// Järjestys: Shopifyn tuotetiedot (/products/x.js, sisältää vertailuhinnan), sivun rakenteiset
// tiedot (schema.org Product JSON-LD), og- ja product-tagit ja lopuksi sivun näkyvä teksti
// (yliviivattu hinta). Käyttäjä tarkistaa ja korjaa tiedot ennen kuvien tekoa.

/** Ajetaan selaimessa tuotesivulla: kerää tuotteen raakatiedot. */
/* istanbul ignore next */
async function productInPage() {
  const abs = (u) => {
    try {
      return new URL(String(u).startsWith('//') ? 'https:' + u : u, location.href).href;
    } catch {
      return null;
    }
  };
  const meta = (name) => {
    const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`);
    return el ? (el.getAttribute('content') || '').trim() : '';
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };

  // JSON-LD: tuotteet ja tuoteryhmät (myös @graph-listoista).
  const ld = [];
  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
    const type = [].concat(node['@type'] || []).join(' ');
    if (/\b(Product|ProductGroup|IndividualProduct|ProductModel)\b/.test(type)) ld.push(node);
    else if (node['@graph']) walk(node['@graph'], depth + 1);
    else if (node.mainEntity) walk(node.mainEntity, depth + 1);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(s.textContent));
    } catch {
      // virheellinen JSON-LD ohitetaan
    }
  }

  // Shopify: /products/<handle>.js sisältää hinnan ja vertailuhinnan senteissä.
  let shopify = null;
  const m = location.pathname.match(/^(.*\/products\/[^/?#]+)/);
  if (m && (window.Shopify || document.querySelector('link[href*="cdn.shopify"], script[src*="cdn.shopify"], [href*="/cdn/shop/"]'))) {
    try {
      const r = await fetch(m[1] + '.js', { headers: { accept: 'application/json' } });
      if (r.ok) {
        const p = await r.json();
        shopify = {
          title: p.title,
          vendor: p.vendor,
          price: p.price,
          compareAt: p.compare_at_price,
          images: (p.images || []).slice(0, 10).map(abs),
          featured: p.featured_image ? abs(p.featured_image) : null,
          tags: (Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',')).map((t) => String(t).trim()).filter(Boolean).slice(0, 80),
          description: String(p.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600),
          variants: (p.variants || []).slice(0, 50).map((v) => ({ id: String(v.id), title: v.title, price: v.price, compareAt: v.compare_at_price, available: v.available, image: v.featured_image ? abs(v.featured_image.src) : null })),
        };
      }
    } catch {
      // ei Shopify-tietoja
    }
  }

  // Näkyvät hinnat: yliviivattu hinta ja hintakentät pääsisällöstä.
  const root = document.querySelector('main, [role=main], #MainContent, .product, article') || document.body;
  const txt = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const strike = [...root.querySelectorAll('s, del, strike, [class*=compare i], [class*=was-price i], [class*=old-price i], [class*=regular-price i], [class*=price--regular i], [class*=list-price i]')]
    .filter(visible)
    .map(txt)
    .filter((t) => /\d/.test(t) && t.length < 40)
    .slice(0, 6);
  const prices = [...root.querySelectorAll('[class*=price i], [itemprop=price], [data-price]')]
    .filter(visible)
    .map((el) => ({ text: txt(el), content: el.getAttribute('content') || '', struck: Boolean(el.closest('s, del, strike')) || /line-through/.test(getComputedStyle(el).textDecorationLine) }))
    .filter((p) => (p.text && /\d/.test(p.text) && p.text.length < 60) || p.content)
    .slice(0, 12);
  const h1 = document.querySelector('h1');

  // Arvostelut: mikrodata ja yleisimmät arvostelusovellukset (Judge.me, Yotpo, Stamped, Trustpilot).
  // Vain pääsisällöstä, jotta koko kaupan arvostelumerkki ei sekoitu tuotteen arvosteluihin.
  const num = (v) => {
    const n = parseFloat(String(v || '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const rating = { value: null, count: null, source: '' };
  const md = root.querySelector('[itemprop=aggregateRating]');
  if (md) {
    const v = md.querySelector('[itemprop=ratingValue]');
    const c = md.querySelector('[itemprop=reviewCount], [itemprop=ratingCount]');
    rating.value = num(v && (v.getAttribute('content') || v.textContent));
    rating.count = num(c && (c.getAttribute('content') || c.textContent));
    rating.source = 'mikrodata';
  }
  if (!rating.count) {
    const el = root.querySelector('.jdgm-prev-badge[data-number-of-reviews], .jdgm-rev-widg[data-number-of-reviews], [data-average-rating][data-number-of-reviews]');
    if (el) {
      rating.value = num(el.getAttribute('data-average-rating'));
      rating.count = num(el.getAttribute('data-number-of-reviews'));
      rating.source = 'judgeme';
    }
  }
  if (!rating.count) {
    const el = root.querySelector('.yotpo[data-product-id] .sr-only, .stamped-badge[data-rating], [data-rating][data-count], [data-rating][data-reviews]');
    if (el) {
      rating.value = num(el.getAttribute('data-rating') || (el.textContent.match(/\d+[.,]?\d*/) || [])[0]);
      rating.count = num(el.getAttribute('data-count') || el.getAttribute('data-reviews') || el.getAttribute('data-number-of-reviews'));
      rating.source = 'sivu';
    }
  }

  // Hintahistoria (Omnibus-sovellukset, esim. Sniffie: taulukko "päivämäärä | hinta").
  // Sovellus piirtää rivit vasta oman skriptinsä latauduttua, joten odotetaan hetki.
  const HIST = '#omnibus-price-history-list tr, [id*=price-history i] tr, [class*=price-history i] tr, [class*=omnibus i] tr';
  const histRoot = document.querySelector('#omnibus-price-history, [id*=price-history i], [class*=price-history i], [class*=omnibus i]');
  if (histRoot) {
    for (let i = 0; i < 15 && !document.querySelector(HIST); i++) await new Promise((r) => setTimeout(r, 200));
  }
  const history = [];
  const seen = new Set();
  for (const tr of document.querySelectorAll(HIST)) {
    // Tyhjät solut ohitetaan (Sniffiellä päivämäärän ja hinnan välissä on tyhjä solu).
    const cells = [...tr.querySelectorAll('td, th')].map((c) => (c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (cells.length < 2) continue;
    const date = cells[0].slice(0, 40);
    const price = cells[cells.length - 1].slice(0, 40);
    if (seen.has(date + '|' + price)) continue;
    seen.add(date + '|' + price);
    history.push({ date, price });
    if (history.length >= 30) break;
  }

  return {
    url: location.href,
    ld: JSON.parse(JSON.stringify(ld)).slice(0, 5),
    shopify,
    meta: {
      title: meta('og:title'),
      image: abs(meta('og:image')) || null,
      type: meta('og:type'),
      amount: meta('product:price:amount') || meta('og:price:amount'),
      currency: meta('product:price:currency') || meta('og:price:currency'),
      saleAmount: meta('product:sale_price:amount'),
      originalAmount: meta('product:original_price:amount'),
      brand: meta('product:brand'),
    },
    dom: { h1: h1 ? txt(h1).slice(0, 200) : '', strike, prices, rating, history, reviews: [...root.querySelectorAll('.jdgm-rev, [itemprop=review]')].slice(0, 20).map((el) => {
      const q = (sel) => {
        const x = el.querySelector(sel);
        return x ? (x.getAttribute('content') || txt(x)).slice(0, 600) : '';
      };
      // Judge.me: arvosana lapsessa .jdgm-rev__rating[data-score], tekstissä "Lue lisää" -linkki.
      const rated = el.querySelector('.jdgm-rev__rating[data-score]');
      const bodyEl = el.querySelector('.jdgm-rev__body, [itemprop=reviewBody], [itemprop=description]');
      let body = '';
      if (bodyEl) {
        const copy = bodyEl.cloneNode(true);
        copy.querySelectorAll('.jdgm-rev__body-read-more, a[class*=read-more i]').forEach((x) => x.remove());
        body = (bodyEl.getAttribute('content') || txt(copy)).slice(0, 600);
      }
      const ts = el.querySelector('.jdgm-rev__timestamp');
      return {
        score: num(el.getAttribute('data-score') || (rated && rated.getAttribute('data-score')) || q('[itemprop=ratingValue]')),
        author: q('.jdgm-rev__author, [itemprop=author]').slice(0, 80),
        title: q('.jdgm-rev__title, [itemprop=name]').slice(0, 160),
        body,
        date: el.getAttribute('data-date') || (ts && ts.getAttribute('data-content')) || q('.jdgm-rev__timestamp, [itemprop=datePublished]').slice(0, 40),
        lang: el.getAttribute('data-review-language') || '',
        verified: el.getAttribute('data-verified-buyer') === 'true',
      };
    }) },
  };
}

// ---------- jäsennys (Node) ----------

/** "1 299,90 €", "79,60", "€19.99", "1.299,00" → numero tai null. */
function parsePrice(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  let s = String(v).replace(/ | /g, ' ');
  const m = s.match(/\d[\d\s.,]*/);
  if (!m) return null;
  s = m[0].trim().replace(/\s+/g, '');
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Viimeinen erotin on desimaalierotin.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = /,\d{1,2}$/.test(s) ? s.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '') : s.replace(/,/g, '');
  } else if (lastDot > -1 && !/\.\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  s = s.replace(/[.,]$/, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const CURRENCY_SIGN = { EUR: '€', USD: '$', GBP: '£', SEK: 'kr', NOK: 'kr', DKK: 'kr' };

/** 79.6 → "79,60 €", 199 → "199 €" (kuten verkkokauppojen tuotekorteissa). */
function formatPrice(n, currency = 'EUR') {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
  const v = Number(n);
  const whole = Math.abs(v - Math.round(v)) < 0.005;
  const num = new Intl.NumberFormat('fi-FI', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(v).replace(/ | /g, ' ');
  return `${num} ${CURRENCY_SIGN[currency] || currency || '€'}`.replace(/ /g, ' ');
}

/** Alennusprosentti alaspäin pyöristettynä (ei koskaan liioitella), tai null. */
function discountPct(price, oldPrice) {
  if (!price || !oldPrice || oldPrice <= price) return null;
  const p = Math.floor(((oldPrice - price) / oldPrice) * 100 + 1e-9);
  return p >= 1 ? p : null;
}

/** Arvosana asteikolle 0–5 ja arvostelujen määrä, tai null (ei arvosteluja). */
function cleanRating(value, count, best = 5) {
  let v = parsePrice(value);
  const n = Math.round(Number(String(count ?? '').replace(/\s/g, '')) || 0);
  const b = parsePrice(best) || 5;
  if (!v || n < 1) return null;
  if (b !== 5) v = (v / b) * 5;
  if (v > 5) return null;
  return { value: Math.round(v * 10) / 10, count: n };
}

const first = (v) => (Array.isArray(v) ? v[0] : v);
const imgUrl = (v) => {
  const x = first(v);
  if (!x) return null;
  if (typeof x === 'string') return x;
  return x.url || x.contentUrl || x['@id'] || null;
};
const allImages = (v) => [].concat(v || []).map(imgUrl).filter(Boolean);

/** Tarjouksen hinta, valuutta ja mahdollinen yliviivattu hinta schema.org-oliosta. */
function offerOf(offers) {
  const list = [].concat(offers || []).filter((o) => o && typeof o === 'object');
  for (const o of list) {
    const price = parsePrice(o.price ?? o.lowPrice ?? (o.priceSpecification && first([].concat(o.priceSpecification).filter((s) => !/Strikethrough|ListPrice|MSRP/i.test(s.priceType || ''))) || {}).price);
    if (!price) continue;
    const specs = [].concat(o.priceSpecification || []);
    const strike = specs.find((s) => /Strikethrough|ListPrice|MSRP|SRP/i.test(String(s.priceType || '')));
    return { price, currency: o.priceCurrency || (specs[0] && specs[0].priceCurrency) || '', oldPrice: strike ? parsePrice(strike.price) : null, availability: String(o.availability || '').split('/').pop() };
  }
  return null;
}

/** Valitun muunnelman tunniste osoitteesta (?variant=…). */
function variantFromUrl(u) {
  try {
    return new URL(u).searchParams.get('variant') || null;
  } catch {
    return null;
  }
}

/**
 * Raakatiedoista tuote: { name, price, oldPrice, currency, discountPct, image, images, brand,
 * description, availability, source, notes }. Hinta on null, jos sitä ei löytynyt.
 */
/**
 * Kaupan tuotemerkit Shopify-tageista, kuten verkkokaupan tuotekortissa: "label_fi_Bestseller!" tai
 * kieletön "label_Bestseller!". Muunkieliset (label_en_…) ohitetaan.
 */
function labelsFromTags(tags) {
  const fi = [];
  const plain = [];
  for (const t of Array.isArray(tags) ? tags : []) {
    const s = String(t).trim();
    let m = s.match(/^label_fi_(.+)$/i);
    if (m) fi.push(m[1]);
    else if ((m = s.match(/^label_(?![a-z]{2}_)(.+)$/i))) plain.push(m[1]);
  }
  const clean = (x) => x.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
  return [...new Set([...plain, ...fi].map(clean).filter(Boolean))].slice(0, 3);
}

function parseProduct(raw, { url = '' } = {}) {
  raw = raw || {};
  const notes = [];
  const out = { url: url || raw.url || '', name: '', price: null, oldPrice: null, currency: 'EUR', image: null, images: [], brand: '', description: '', availability: '', source: '', rating: null };
  const variantId = variantFromUrl(url || raw.url);
  const addImages = (list) => {
    for (const x of list) {
      let u = null;
      try {
        u = x ? new URL(String(x).startsWith('//') ? 'https:' + x : x, out.url || undefined).href : null;
      } catch {
        u = null;
      }
      if (u && /^https?:/.test(u) && !out.images.includes(u)) out.images.push(u);
    }
  };

  // 1. Shopify
  const sh = raw.shopify;
  if (sh && sh.price) {
    const v = (variantId && (sh.variants || []).find((x) => x.id === variantId)) || null;
    out.name = sh.title || '';
    out.price = parsePrice((v ? v.price : sh.price) / 100);
    const cmp = v ? v.compareAt : sh.compareAt;
    out.oldPrice = cmp ? parsePrice(cmp / 100) : null;
    out.brand = sh.vendor || '';
    out.description = sh.description || '';
    if (v && v.title && !/^default/i.test(v.title)) notes.push(`Muunnelma: ${v.title}`);
    if (v && v.available === false) out.availability = 'OutOfStock';
    addImages([v && v.image, sh.featured, ...(sh.images || [])]);
    out.source = 'shopify';
    out.labels = labelsFromTags(sh.tags);
  }

  // 2. JSON-LD
  const lds = raw.ld || [];
  for (const node of lds) {
    const variants = [].concat(node.hasVariant || []);
    const variant = (variantId && variants.find((x) => String(x['@id'] || x.url || '').includes(variantId))) || variants[0] || null;
    const offer = offerOf(node.offers) || (variant && offerOf(variant.offers));
    if (!out.name) out.name = String(node.name || (variant && variant.name) || '').trim();
    if (!out.brand) out.brand = String((first(node.brand) && (first(node.brand).name || first(node.brand))) || '').trim();
    if (!out.description) out.description = String(node.description || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    addImages([...allImages(node.image), ...(variant ? allImages(variant.image) : [])]);
    if (offer) {
      if (!out.price) {
        out.price = offer.price;
        out.source = out.source || 'jsonld';
      }
      if (offer.currency) out.currency = offer.currency;
      if (!out.oldPrice && offer.oldPrice) out.oldPrice = offer.oldPrice;
      if (!out.availability && offer.availability) out.availability = offer.availability;
    }
  }

  // 3. og- ja product-tagit
  const m = raw.meta || {};
  if (!out.name) out.name = (m.title || '').trim();
  if (!out.price) {
    const sale = parsePrice(m.saleAmount);
    const amount = parsePrice(m.amount);
    if (sale) {
      out.price = sale;
      if (amount && amount > sale) out.oldPrice = amount;
    } else out.price = amount;
    if (out.price) out.source = out.source || 'meta';
  }
  const original = parsePrice(m.originalAmount);
  if (!out.oldPrice && original && out.price && original > out.price) out.oldPrice = original;
  if (m.currency && out.source === 'meta') out.currency = m.currency;
  if (!out.brand && m.brand) out.brand = m.brand;
  addImages([m.image]);

  // 4. Sivun näkyvä teksti
  const dom = raw.dom || {};
  if (!out.name && dom.h1) out.name = dom.h1;
  if (!out.price) {
    const cand = (dom.prices || []).filter((p) => !p.struck).map((p) => parsePrice(p.content) || parsePrice(p.text)).filter(Boolean);
    if (cand.length) {
      out.price = cand[0];
      out.source = 'sivu';
    }
  }
  if (!out.oldPrice && out.price) {
    // Yliviivattu hinta, joka on suurempi kuin myyntihinta.
    const struck = [...(dom.strike || []), ...(dom.prices || []).filter((p) => p.struck).map((p) => p.text)].map(parsePrice).filter((n) => n && n > out.price);
    if (struck.length) {
      out.oldPrice = struck[0];
      notes.push('Normaalihinta luettiin sivun yliviivatusta hinnasta.');
    }
  }

  // Arvostelutähdet: rakenteiset tiedot ensin, sitten sivun arvostelusovellus.
  for (const node of lds) {
    const ar = first(node.aggregateRating) || first([].concat(node.hasVariant || []).map((v) => v.aggregateRating).filter(Boolean));
    if (ar && !out.rating) out.rating = cleanRating(ar.ratingValue, ar.reviewCount ?? ar.ratingCount, ar.bestRating);
  }
  if (!out.rating && dom.rating) out.rating = cleanRating(dom.rating.value, dom.rating.count);

  out.reviews = parseReviews(raw);
  applyHistory(out, parseHistory(dom.history), notes);

  out.name = out.name.replace(/\s+/g, ' ').trim().slice(0, 150);
  out.showRating = Boolean(out.rating);
  if (out.oldPrice && out.price && out.oldPrice <= out.price) out.oldPrice = null;
  out.image = out.images[0] || null;
  out.images = out.images.slice(0, 10);
  out.currency = String(out.currency || 'EUR').toUpperCase().slice(0, 3);
  out.discountPct = discountPct(out.price, out.oldPrice);
  if (!out.price) notes.push('Hintaa ei löytynyt sivulta. Kirjoita hinta käsin.');
  if (!out.image) notes.push('Tuotekuvaa ei löytynyt. Valitse kuva sivun kuvista.');
  out.notes = notes;
  return out;
}

/** Päivämäärä "13.11.2026", "13.11.26" tai "2026-11-13" -> "2026-11-13" (muuten null). */
function parseDate(s) {
  s = String(s || '');
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/);
  if (!m) return null;
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  const mo = Number(m[2]);
  const d = Number(m[1]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Tuotesivun hintahistorian rivit -> [{ date: 'YYYY-MM-DD', price }], vanhin ensin. */
function parseHistory(rows) {
  const out = [];
  for (const r of rows || []) {
    const date = parseDate(r && r.date);
    const price = parsePrice(r && r.price);
    if (date && price) out.push({ date, price });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Alennuksen vertailuhinta hintahistoriasta: kuluttajansuojalain mukaan normaalihintana saa näyttää
 * vain alimman hinnan 30 päivän ajalta ennen alennusta. Historian viimeinen rivi on nykyinen
 * (tarjous)hinta, joten sitä aiemmat rivit ovat alennusta edeltäviä hintoja.
 */
function applyHistory(out, rows, notes) {
  if (!rows.length) return;
  const last = rows[rows.length - 1];
  const prior = out.price && Math.abs(last.price - out.price) < 0.005 ? rows.slice(0, -1) : rows;
  const lowest = prior.length ? Math.min(...prior.map((r) => r.price)) : null;
  out.priceHistory = { rows: rows.slice(-10), lowest30: lowest, source: 'sivu' };
  if (!lowest || !out.price) return;
  const fmt = (n) => formatPrice(n, out.currency);
  if (lowest <= out.price) {
    if (out.oldPrice) {
      notes.push(`Hintahistorian mukaan tuote on ollut 30 päivän aikana ${fmt(lowest)}, joten alennusta ei näytetä (sivulla normaalihinta ${fmt(out.oldPrice)}).`);
      out.originalOldPrice = out.oldPrice;
      out.oldPrice = null;
    }
    return;
  }
  // Ilman sivun omaa normaalihintaa alennusta ei keksitä historiasta.
  if (out.oldPrice && out.oldPrice > lowest + 0.005) {
    notes.push(`Sivun normaalihinta ${fmt(out.oldPrice)} vaihdettiin hintahistorian 30 päivän alimpaan hintaan ${fmt(lowest)}.`);
    out.originalOldPrice = out.oldPrice;
    out.oldPrice = lowest;
  }
}

/**
 * Yksittäiset arvostelut tuotesivulta (JSON-LD review ja sivun arvostelusovellus):
 * [{ score, author, title, body, date, lang, verified }], parhaat ja pisimmät ensin, enintään 20.
 */
function parseReviews(raw) {
  const out = [];
  const seen = new Set();
  const add = (r) => {
    const body = String(r.body || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    const title = String(r.title || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!body && !title) return;
    const key = (title + '|' + body).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const score = cleanRating(r.score, 1, r.best || 5);
    out.push({ score: score ? score.value : null, author: String(r.author || '').trim().slice(0, 80), title, body, date: String(r.date || '').slice(0, 40), lang: String(r.lang || '').slice(0, 10), verified: Boolean(r.verified) });
  };
  for (const node of (raw && raw.ld) || []) {
    for (const r of [].concat(node.review || [])) {
      const rr = first(r.reviewRating) || {};
      add({ score: rr.ratingValue, best: rr.bestRating, author: (first(r.author) && (first(r.author).name || first(r.author))) || '', title: r.name, body: r.reviewBody || r.description, date: r.datePublished });
    }
  }
  for (const r of ((raw && raw.dom) || {}).reviews || []) add(r);
  return out.sort((a, b) => (b.score || 0) - (a.score || 0) || b.body.length - a.body.length).slice(0, 20);
}

/** Tarkistetut ja siistityt käyttäjän muokkaukset tarkistusvaiheesta. Heittää virheen, jos hinta ei kelpaa. */
function applyEdits(product, edits = {}, { images = [] } = {}) {
  const p = { ...product };
  const str = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  if (edits.name !== undefined) p.name = str(edits.name, 150);
  if (!p.name) throw Object.assign(new Error('Anna tuotteen nimi.'), { userFacing: true });
  if (edits.price !== undefined) p.price = parsePrice(edits.price);
  if (!p.price) throw Object.assign(new Error('Anna tuotteen hinta (esim. 79,60).'), { userFacing: true });
  if (edits.oldPrice !== undefined) p.oldPrice = String(edits.oldPrice).trim() === '' ? null : parsePrice(edits.oldPrice);
  if (p.oldPrice && p.oldPrice <= p.price) throw Object.assign(new Error('Normaalihinnan pitää olla suurempi kuin tarjoushinta. Jätä se tyhjäksi, jos tuote ei ole alennuksessa.'), { userFacing: true });
  p.discountPct = discountPct(p.price, p.oldPrice);
  if (edits.customText !== undefined) p.customText = str(edits.customText, 80);
  // Kaupan merkit, niiden paikka (kuva = tuotekuvan kulma, tiedot = tietolaatikko), lainaus ja syväys.
  if (edits.showLabels !== undefined) p.showLabels = Boolean(edits.showLabels);
  if (edits.labelPos !== undefined) p.labelPos = edits.labelPos === 'tiedot' ? 'tiedot' : 'kuva';
  if (edits.quoteId !== undefined) p.quoteId = (product.quotes || []).some((q) => q.id === edits.quoteId) ? edits.quoteId : '';
  if (edits.cutout !== undefined) p.cutout = Boolean(edits.cutout);
  // Tähdet näkyvät kuvassa, jos tuotteella on arvosteluja; käyttäjä voi piilottaa ne.
  if (edits.showRating !== undefined) p.showRating = Boolean(edits.showRating) && Boolean(p.rating);
  if (edits.image !== undefined) {
    // Tyhjä valinta: mainokseen ei tule tuotekuvaa (kuvavalinta ei ole pakollinen).
    const allowed = new Set([...(product.images || []), ...images]);
    if (!edits.image) {
      p.image = null;
      p.noImage = true;
    } else if (allowed.has(edits.image)) {
      p.image = edits.image;
      p.noImage = false;
    }
  }
  if (edits.background !== undefined) {
    const allowed = new Set([...images, ...(product.images || []), ...(product.uploadedBackgrounds || [])]);
    p.background = edits.background && allowed.has(edits.background) ? edits.background : null;
  }
  return p;
}

/** Hinnat ja tuote tekoälyn kehotteeseen. */
function productForPrompt(p) {
  return {
    name: p.name,
    brand: p.brand || undefined,
    price: formatPrice(p.price, p.currency),
    ...(p.oldPrice ? { normalPrice: formatPrice(p.oldPrice, p.currency), discount: `-${p.discountPct} %` } : {}),
    description: p.description || undefined,
    url: p.url,
    ...(p.customText ? { textInImage: p.customText } : {}),
    ...(p.rating ? { reviews: `${String(p.rating.value).replace('.', ',')}/5 (${p.rating.count} arvostelua)` } : {}),
  };
}

/**
 * Tuotemainoksen "runko" ilman tekoälyä: Zuckerberg ja Larry käyttävät samaa rakennetta kuin
 * kampanjoissa, mutta yhdellä viestikulmalla (tuote).
 */
function productStrategy(p, profile) {
  const price = formatPrice(p.price, p.currency).replace(/ /g, ' ');
  const old = p.oldPrice ? formatPrice(p.oldPrice, p.currency).replace(/ /g, ' ') : '';
  const offer = old ? `${p.name} nyt ${price} (normaalisti ${old}, -${p.discountPct} %)` : `${p.name} ${price}`;
  const site = profile.siteName || profile.title || new URL(p.url).hostname;
  return {
    brandName: site,
    siteSummary: profile.description || site,
    offering: p.name,
    coreMessage: offer,
    angles: [{ name: old ? 'Tarjous' : 'Tuote', message: offer, why: 'Tuotemainos yhdestä tuotteesta.' }],
    focusKeyword: p.name.split(/\s+/).slice(0, 4).join(' '),
    secondaryKeywords: p.brand ? [p.brand] : [],
    aiSummary: `${site} myy tuotetta ${p.name} hintaan ${price}.`,
    landingPages: [{ url: p.url, title: p.name, why: 'Tuotesivu' }],
    timeline: [],
    kpis: [],
    tone: '',
  };
}

module.exports = { labelsFromTags, parseDate, parseHistory, applyHistory, cleanRating, parseReviews, productInPage, parsePrice, formatPrice, discountPct, parseProduct, applyEdits, productForPrompt, productStrategy, offerOf };
