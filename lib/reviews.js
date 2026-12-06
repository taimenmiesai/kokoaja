'use strict';

// Arvostelumainos: yritys- tai tuotearvostelut sivulta, suodatus (4–5 tähteä, tarpeeksi tekstiä,
// tuore, sivun kieli, ei henkilötietoja), nimimerkin lyhennys ja sanatarkka lainaus.
//
// Lähteet: Judge.me (Shopify-kauppojen yleisin arvostelusovellus; happyangler.fi) sen julkisesta
// widget-rajapinnasta sivutettuna, ja muille sivuille schema.org-arvostelut (JSON-LD ja mikrodata).
// Lainaus on aina alkuperäisen tekstin osa: lyhentää saa vain jättämällä pois kokonaisia lauseita
// tai virkkeen alun tai lopun, ja poistettu kohta merkitään "…". validateQuote tarkistaa tämän.

/** Ajetaan selaimessa: kerää arvostelut. type: 'yritys' tai 'tuote'. */
/* istanbul ignore next */
async function reviewsInPage(type) {
  const MAX_PAGES = 12;
  const PER_PAGE = 25;
  const num = (v) => {
    const n = parseFloat(String(v == null ? '' : v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const txt = (el) => (el ? (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const lang = (document.documentElement.getAttribute('lang') || '').slice(0, 2).toLowerCase();
  const out = { type, lang, source: '', rating: null, total: null, reviews: [] };

  const fromJudgeme = (el) => {
    const q = (sel) => el.querySelector(sel);
    const body = q('.jdgm-rev__body');
    let text = '';
    if (body) {
      const copy = body.cloneNode(true);
      copy.querySelectorAll('.jdgm-rev__body-read-more, a[role=button]').forEach((x) => x.remove());
      text = txt(copy);
    }
    const ts = q('.jdgm-rev__timestamp');
    return {
      id: el.getAttribute('data-review-id') || '',
      score: num((q('[data-score]') || el).getAttribute('data-score')),
      author: txt(q('.jdgm-rev__author')).slice(0, 80),
      title: txt(q('.jdgm-rev__title')).slice(0, 160),
      body: text.slice(0, 800),
      date: (ts && (ts.getAttribute('data-content') || txt(ts))) || '',
      verified: el.getAttribute('data-verified-buyer') === 'true',
      lang: (el.getAttribute('data-review-language') || '').toLowerCase(),
    };
  };

  // 1. Judge.me
  const isJudgeme = Boolean(window.jdgm || window.jdgmSettings || document.querySelector('.jdgm-widget, .jdgm-rev, .jdgm-prev-badge, .jdgm-rev-widg'));
  const shop = window.Shopify && window.Shopify.shop;
  if (isJudgeme) {
    const productId =
      type === 'tuote'
        ? (document.querySelector('.jdgm-widget.jdgm-review-widget[data-id], .jdgm-widget[data-id]') || {}).dataset?.id ||
          (window.ShopifyAnalytics && window.ShopifyAnalytics.meta && window.ShopifyAnalytics.meta.product && String(window.ShopifyAnalytics.meta.product.id)) ||
          null
        : null;
    const host = (window.jdgm && window.jdgm.API_HOST) || 'api.judge.me';
    const base = `https://${String(host).replace(/^https?:\/\//, '')}/reviews/`;
    const q = `url=${encodeURIComponent(shop)}&shop_domain=${encodeURIComponent(shop)}&platform=shopify&per_page=${PER_PAGE}`;
    const pageUrl = (n) =>
      type === 'tuote' ? `${base}reviews_for_widget?${q}&page=${n}&product_id=${encodeURIComponent(productId)}` : `${base}all_reviews_js_based?${q}&page=${n}&review_type=shop-reviews`;
    const load = async (n) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      try {
        const r = await fetch(pageUrl(n), { signal: ctrl.signal, headers: { accept: 'application/json' } });
        if (!r.ok) return null;
        return await r.json();
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    };
    if (shop && (type !== 'tuote' || productId)) {
      let done = false;
      for (let start = 1; start <= MAX_PAGES && !done; start += 4) {
        const pages = await Promise.all([0, 1, 2, 3].map((i) => (start + i <= MAX_PAGES ? load(start + i) : null)));
        for (const j of pages) {
          if (!j || !j.html) {
            done = true;
            continue;
          }
          if (j.total_count != null) out.total = num(j.total_count);
          if (j.number_of_shop_reviews != null && type !== 'tuote') out.total = num(j.number_of_shop_reviews);
          const doc = new DOMParser().parseFromString(j.html, 'text/html');
          const els = [...doc.querySelectorAll('.jdgm-rev')];
          out.reviews.push(...els.map(fromJudgeme));
          if (els.length < PER_PAGE) done = true;
        }
      }
      if (out.reviews.length) out.source = 'judgeme';
    }
    // Keskiarvo ja määrä.
    if (type === 'tuote') {
      const w = document.querySelector('.jdgm-rev-widg[data-number-of-reviews], .jdgm-prev-badge[data-number-of-reviews]');
      if (w) out.rating = { value: num(w.getAttribute('data-average-rating')), count: num(w.getAttribute('data-number-of-reviews')) };
    } else {
      const s = document.querySelector('.jdgm-all-reviews-rating[data-score]');
      const t = document.querySelector('.jdgm-all-reviews-text');
      // Merkin keskiarvo ja määrä kuuluvat yhteen (kaikki arvostelut); rajapinnan määrä on vain yritysarvostelut.
      const count = (t ? num(txt(t).replace(/[^\d]/g, '')) : null) || out.total;
      if (s) out.rating = { value: num(s.getAttribute('data-score')), count };
    }
    // Varalla sivulla näkyvät arvostelut.
    if (!out.reviews.length) {
      out.reviews = [...document.querySelectorAll('.jdgm-rev')].slice(0, 50).map(fromJudgeme);
      if (out.reviews.length) out.source = 'judgeme';
    }
  }

  // 2. schema.org: JSON-LD (myös Organization ja LocalBusiness) ja mikrodata.
  if (!out.reviews.length || !out.rating) {
    const ld = [];
    const walk = (node, depth = 0) => {
      if (!node || typeof node !== 'object' || depth > 6) return;
      if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
      if (node.review || node.aggregateRating) ld.push(node);
      if (node['@graph']) walk(node['@graph'], depth + 1);
      if (node.mainEntity) walk(node.mainEntity, depth + 1);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        walk(JSON.parse(s.textContent));
      } catch {
        // virheellinen JSON-LD ohitetaan
      }
    }
    const isProduct = (n) => /Product/.test([].concat(n['@type'] || []).join(' '));
    const nodes = ld.filter((n) => (type === 'tuote' ? isProduct(n) : !isProduct(n)));
    const first = (v) => (Array.isArray(v) ? v[0] : v);
    for (const n of nodes) {
      const ar = first(n.aggregateRating);
      if (!out.rating && ar) {
        const best = num(ar.bestRating) || 5;
        const v = num(ar.ratingValue);
        if (v) out.rating = { value: (v / best) * 5, count: num(ar.reviewCount ?? ar.ratingCount) };
      }
      if (!out.reviews.length) {
        for (const r of [].concat(n.review || []).slice(0, 100)) {
          const rr = first(r.reviewRating) || {};
          const best = num(rr.bestRating) || 5;
          const a = first(r.author);
          out.reviews.push({
            id: '',
            score: num(rr.ratingValue) ? (num(rr.ratingValue) / best) * 5 : null,
            author: String((a && (a.name || a)) || '').slice(0, 80),
            title: String(r.name || '').slice(0, 160),
            body: String(r.reviewBody || r.description || '').replace(/\s+/g, ' ').trim().slice(0, 800),
            date: String(r.datePublished || ''),
            verified: false,
            lang: String(r.inLanguage || '').slice(0, 2).toLowerCase(),
          });
        }
        if (out.reviews.length) out.source = 'jsonld';
      }
    }
    if (!out.reviews.length) {
      out.reviews = [...document.querySelectorAll('[itemprop=review]')].slice(0, 50).map((el) => {
        const q = (sel) => {
          const x = el.querySelector(sel);
          return x ? (x.getAttribute('content') || txt(x)) : '';
        };
        return { id: '', score: num(q('[itemprop=ratingValue]')), author: q('[itemprop=author]').slice(0, 80), title: q('[itemprop=name]').slice(0, 160), body: q('[itemprop=reviewBody], [itemprop=description]').slice(0, 800), date: q('[itemprop=datePublished]'), verified: false, lang: '' };
      });
      if (out.reviews.length) out.source = 'mikrodata';
    }
  }
  return out;
}

// ---------- suodatus ja lainaus (Node) ----------

/** Lainauksen enimmäispituudet: Meta-kuvat ja bannerit. */
const MAX_QUOTE = 140;
const MAX_SHORT = 90;
const MIN_LENGTH = 30;
const MAX_AGE_MONTHS = 24;
const MAX_CANDIDATES = 10;

/** Kritiikkiä tai varauksia, joiden poisjättäminen voisi muuttaa merkitystä. */
const CRITIQUE = /(?<!\p{L})(mutta|kuitenk\p{L}*|valitettava\p{L}*|miinu\p{L}*|harmi\p{L}*|ikävä\p{L}*|paitsi|tosin|joskin|huono\p{L}*|heikko\p{L}*|heiko\p{L}*|rikki|rikko\p{L}*|puuttu\p{L}*|myöhä\p{L}*|viivä\p{L}*|viivästy\p{L}*|palaut\p{L}*|reklam\p{L}*|pettymy\p{L}*|petty\p{L}*|ei toimi\p{L}*)(?!\p{L})/iu;

/** Henkilötiedot tai yhteystiedot arvostelun tekstissä: sähköposti, puhelinnumero, osoite, verkko-osoite. */
const PERSONAL = [/[\w.+-]+@[\w-]+\.[\w.]+/, /(?:\+358|\b0)\s?\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/, /\bhttps?:\/\/|\bwww\./i, /\b\d{6}[-+A]\d{3}[0-9A-Y]\b/i, /\b[A-ZÅÄÖ][a-zåäö]+(?:katu|tie|polku|kuja)\s+\d+/];

const clean = (s) => String(s == null ? '' : s).replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Nimimerkki mainokseen: "Matti Meikäläinen" → "Matti M.", "Risto L." ja "Kalamies" sellaisenaan.
 * Sähköpostiosoite tai tyhjä → "Asiakas".
 */
function shortName(author) {
  const a = clean(author).replace(/^[-–—\s]+/, '');
  if (!a || /@|\d{3,}|https?:/i.test(a)) return 'Asiakas';
  const words = a.split(' ').filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 24);
  const firstName = words[0].slice(0, 20);
  const last = words[words.length - 1];
  const initial = last.replace(/[^\p{L}]/gu, '').charAt(0).toUpperCase();
  return initial ? `${firstName} ${initial}.` : firstName;
}

/** "2026-09-03 06:40:23 UTC", ISO tai "3.9.2026" → Date tai null. */
function parseDate(s) {
  const v = clean(s);
  if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = v.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Lauseet: [{ text, start, end }] alkuperäisessä tekstissä. */
function sentences(text) {
  const out = [];
  const re = /[^.!?…]+(?:[.!?…]+|$)[\s"”']*/g;
  let m;
  while ((m = re.exec(text))) {
    if (!m[0].trim()) break;
    const lead = m[0].length - m[0].trimStart().length;
    out.push({ text: m[0].trim(), start: m.index + lead, end: m.index + lead + m[0].trim().length });
    if (re.lastIndex >= text.length) break;
  }
  return out;
}

/**
 * Lainausehdotus sanatarkasti: peräkkäisten kokonaisten lauseiden jakso, joka mahtuu
 * enimmäispituuteen (etusijalla kritiikitön, pidempi ja aikaisempi). Jos yksikään lause ei mahdu, ensimmäisestä
 * lauseesta otetaan alku pilkun kohdalta, ellei pois jäävä osa ala vastakohdalla ("mutta…").
 * Poisjätetty alku tai loppu merkitään "…". Palauttaa { quote, cut, dropped } tai null.
 */
function suggestQuote(original, max = MAX_QUOTE) {
  const text = clean(original);
  if (!text) return null;
  if (text.length <= max) return { quote: text, cut: false, dropped: '' };
  const s = sentences(text);
  let best = null;
  for (let i = 0; i < s.length; i++) {
    for (let j = i; j < s.length; j++) {
      const q = text.slice(s[i].start, s[j].end);
      const len = q.length + (i > 0 ? 2 : 0) + (j < s.length - 1 ? 2 : 0);
      if (len > max) break;
      // Etusija: ei kritiikkiä, pidempi, aikaisempi.
      const score = (CRITIQUE.test(q) ? -1000 : 0) + q.length - i * 10;
      if (!best || score > best.score) best = { q, i, j, score };
    }
  }
  if (best) {
    const quote = `${best.i > 0 ? '… ' : ''}${best.q}${best.j < s.length - 1 ? ' …' : ''}`;
    const dropped = [text.slice(0, s[best.i].start), text.slice(s[best.j].end)].join(' ').trim();
    return { quote, cut: true, dropped };
  }
  // Ensimmäisen lauseen alku pilkun kohdalta.
  const first = s[0] ? s[0].text : text;
  const parts = first.split(/,\s+/);
  let q = '';
  for (let k = 0; k < parts.length - 1; k++) {
    const next = q ? `${q}, ${parts[k]}` : parts[k];
    if (next.length + 2 > max) break;
    if (/^(mutta|vaikka|paitsi|tosin|joskin|kuitenkin|silti|ei\b)/i.test(parts[k + 1])) {
      q = next;
      break;
    }
    q = next;
  }
  if (!q || q.length < 15) return null;
  return { quote: `${q} …`, cut: true, dropped: text.slice(q.length) };
}

/** Lainauksen normalisointi vertailuun: välilyönnit, lainausmerkit ja kolme pistettä. */
const norm = (s) =>
  clean(s)
    .replace(/[“”„"«»]/g, '"')
    .replace(/[‘’‚']/g, "'")
    .replace(/\.\.\./g, '…');

/**
 * Tarkistaa, että lainaus on alkuperäisen tekstin osa: "…"-merkillä erotetut palat löytyvät
 * alkuperäisestä samassa järjestyksessä, alkavat ja päättyvät sanan rajaan, eikä mitään ole
 * muutettu (ensimmäisen kirjaimen koko saa vaihtua). Heittää käyttäjälle näytettävän virheen.
 */
function validateQuote(quote, original, { max = MAX_QUOTE, label = 'Lainaus' } = {}) {
  const err = (m) => Object.assign(new Error(m), { userFacing: true });
  const q = norm(quote).replace(/^"|"$/g, '').trim();
  if (!q) throw err(`${label} on tyhjä.`);
  if (q.length > max) throw err(`${label} on ${q.length} merkkiä, enintään ${max}. Lyhennä jättämällä pois kokonaisia lauseita ja merkitse poisto "…".`);
  const src = norm(original);
  const lower = src.toLowerCase();
  const pieces = q.split(/\s*…\s*/).map((x) => x.trim()).filter(Boolean);
  if (!pieces.length) throw err(`${label} on tyhjä.`);
  let pos = 0;
  const letter = /[\p{L}\p{N}]/u;
  for (const piece of pieces) {
    const at = lower.indexOf(piece.toLowerCase(), pos);
    if (at < 0) throw err(`${label} ei vastaa arvostelun tekstiä: "${piece.slice(0, 40)}${piece.length > 40 ? '…' : ''}" ei löydy alkuperäisestä. Lainaus pitää olla sanatarkka; lyhennä vain jättämällä osia pois ja merkitse poisto "…".`);
    const exact = src.slice(at, at + piece.length);
    if (exact.slice(1) !== piece.slice(1)) throw err(`${label}: vain ensimmäisen kirjaimen kokoa saa muuttaa, muuten teksti pitää olla sanatarkka.`);
    if ((at > 0 && letter.test(src[at - 1]) && letter.test(piece[0])) || (letter.test(src[at + piece.length] || '') && letter.test(piece[piece.length - 1]))) {
      throw err(`${label}: lyhennä vain kokonaisten sanojen kohdalta.`);
    }
    pos = at + piece.length;
  }
  return q;
}

/** Arvostelu ehdokkaaksi tai hylkäyssyy. */
function judge(r, { lang = 'fi', now = new Date(), minLength = MIN_LENGTH, maxAgeMonths = MAX_AGE_MONTHS } = {}) {
  const body = clean(r.body);
  if (!(r.score >= 4)) return { reason: 'alle 4 tähteä' };
  if (body.length < minLength) return { reason: `alle ${minLength} merkkiä tekstiä` };
  if (lang && r.lang && r.lang !== lang) return { reason: 'eri kieli' };
  const d = parseDate(r.date);
  if (d) {
    const limit = new Date(now);
    limit.setUTCMonth(limit.getUTCMonth() - maxAgeMonths);
    if (d < limit) return { reason: `yli ${maxAgeMonths} kk vanha` };
  }
  if (PERSONAL.some((re) => re.test(body) || re.test(clean(r.title)))) return { reason: 'henkilö- tai yhteystietoja' };
  return { ok: true, date: d };
}

/**
 * Raaka-arvosteluista ehdokkaat: [{ id, score, author, name, title, body, date, verified,
 * quote, quoteShort, critique, notes }] parhaat ensin, enintään 10, ja tilastot hylätyistä.
 */
function candidates(raw, opts = {}) {
  const list = (raw && raw.reviews) || [];
  const lang = opts.lang !== undefined ? opts.lang : (raw && raw.lang) || 'fi';
  const rejected = {};
  const seen = new Set();
  const out = [];
  for (const [i, r] of list.entries()) {
    const key = clean(r.body).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const j = judge(r, { ...opts, lang });
    if (!j.ok) {
      rejected[j.reason] = (rejected[j.reason] || 0) + 1;
      continue;
    }
    const body = clean(r.body);
    const long = suggestQuote(body, MAX_QUOTE);
    const short = suggestQuote(body, MAX_SHORT);
    if (!long) {
      rejected['liian pitkä lainattavaksi'] = (rejected['liian pitkä lainattavaksi'] || 0) + 1;
      continue;
    }
    const notes = [];
    const critique = CRITIQUE.test(body);
    if (critique && (long.cut || (short && short.cut)) && CRITIQUE.test(`${long.dropped} ${short ? short.dropped : ''}`)) notes.push('Lyhennyksestä jää pois kritiikkiä. Varmista, ettei lainaus anna harhaanjohtavaa kuvaa.');
    else if (critique) notes.push('Arvostelussa on myös varauksia. Varmista, että lainaus vastaa arvostelun kokonaisuutta.');
    if (!short) notes.push(`Banneriin ei löytynyt ${MAX_SHORT} merkin lainausta kokonaisista lauseista. Lyhennä itse tai bannereissa näkyy pidempi lainaus pienemmällä tekstillä.`);
    out.push({
      id: String(r.id || `r${i + 1}`).slice(0, 40),
      score: Math.round(r.score * 10) / 10,
      author: clean(r.author).slice(0, 80),
      name: shortName(r.author),
      title: clean(r.title).slice(0, 160),
      body,
      date: j.date ? j.date.toISOString().slice(0, 10) : '',
      verified: Boolean(r.verified),
      quote: long.quote,
      quoteShort: short ? short.quote : long.quote,
      critique,
      notes,
    });
  }
  const sweet = (n) => (n >= 50 && n <= 160 ? 0 : 1);
  out.sort((a, b) => Number(a.critique) - Number(b.critique) || b.score - a.score || Number(b.verified) - Number(a.verified) || sweet(a.body.length) - sweet(b.body.length) || String(b.date).localeCompare(String(a.date)));
  return { list: out.slice(0, MAX_CANDIDATES), total: list.length, accepted: out.length, rejected };
}

/** Keskiarvo ja määrä siistittynä, tai null. */
function cleanAggregate(r) {
  if (!r) return null;
  const v = Number(r.value);
  const n = Math.round(Number(r.count) || 0);
  if (!Number.isFinite(v) || v <= 0 || v > 5 || n < 1) return null;
  return { value: Math.round(v * 10) / 10, count: n };
}

/** Raakatiedoista tarkistusvaiheen tiedot. */
function parseReviewData(raw, { type, now = new Date() } = {}) {
  const c = candidates(raw, { now });
  return {
    type,
    source: (raw && raw.source) || '',
    lang: (raw && raw.lang) || '',
    rating: cleanAggregate(raw && raw.rating),
    candidates: c.list,
    stats: { total: c.total, accepted: c.accepted, rejected: c.rejected },
    selected: [],
    showRating: true,
  };
}

/**
 * Käyttäjän valinnat tarkistusvaiheesta: 1–3 arvostelua (id, quote, quoteShort), kokonaisarvion
 * näyttö, tuotekuva ja taustakuva. Heittää käyttäjälle näytettävän virheen.
 */
function applySelection(data, edits = {}, { images = [], productImages = [] } = {}) {
  const err = (m) => Object.assign(new Error(m), { userFacing: true });
  const d = { ...data };
  const picks = Array.isArray(edits.selected) ? edits.selected : [];
  if (!picks.length) throw err('Valitse vähintään yksi arvostelu.');
  if (picks.length > 3) throw err('Valitse enintään kolme arvostelua.');
  const byId = new Map((data.candidates || []).map((x) => [x.id, x]));
  const used = new Set();
  d.selected = picks.map((p, i) => {
    const c = byId.get(String(p && p.id));
    if (!c) throw err('Valittua arvostelua ei löytynyt. Päivitä sivu.');
    if (used.has(c.id)) throw err('Sama arvostelu on valittu kahdesti.');
    used.add(c.id);
    const n = `Arvostelun ${i + 1} (${c.name})`;
    const quote = validateQuote(p.quote ?? c.quote, c.body, { max: MAX_QUOTE, label: `${n} lainaus` });
    const quoteShort = validateQuote(p.quoteShort ?? c.quoteShort, c.body, { max: MAX_QUOTE, label: `${n} bannerilainaus` });
    return { id: c.id, score: c.score, name: c.name, verified: c.verified, date: c.date, body: c.body, quote, quoteShort };
  });
  if (edits.showRating !== undefined) d.showRating = Boolean(edits.showRating);
  if (!d.rating) d.showRating = false;
  if (edits.image !== undefined) {
    const allowed = new Set([...productImages, ...images]);
    // Tyhjä valinta: ei tuotekuvaa (kuvavalinta ei ole pakollinen).
    if (!edits.image) {
      d.image = null;
      d.noImage = true;
    } else if (allowed.has(edits.image)) {
      d.image = edits.image;
      d.noImage = false;
    }
  }
  if (edits.background !== undefined) {
    const allowed = new Set([...images, ...productImages, ...(data.uploadedBackgrounds || [])]);
    d.background = edits.background && allowed.has(edits.background) ? edits.background : null;
  }
  return d;
}

const fiNum = (n) => new Intl.NumberFormat('fi-FI').format(n).replace(/ /g, ' ');
const ratingText = (r) => (r ? `${String(r.value).replace('.', ',')}/5, ${fiNum(r.count)} arvostelua` : '');

/** Arvostelut tekoälyn kehotteeseen. */
function reviewsForPrompt(d, productName = '') {
  return {
    type: d.type === 'tuote' ? 'tuotearvostelu' : 'yritysarvostelu',
    ...(productName ? { product: productName } : {}),
    ...(d.rating ? { overall: ratingText(d.rating) } : {}),
    reviews: (d.selected || []).map((s, i) => ({ ad: i + 1, stars: s.score, quoteInImage: s.quote, author: s.name })),
  };
}

/** Arvostelumainoksen "runko" ilman tekoälyä: yksi viestikulma kullekin valitulle arvostelulle. */
function reviewStrategy(d, profile, { url, productName = '' } = {}) {
  const site = profile.siteName || profile.title || new URL(url).hostname;
  const subject = d.type === 'tuote' && productName ? productName : site;
  const overall = d.rating ? ` (${ratingText(d.rating)})` : '';
  return {
    brandName: site,
    siteSummary: profile.description || site,
    offering: subject,
    coreMessage: `Asiakkaat suosittelevat: ${subject}${overall}`,
    angles: (d.selected || []).map((s, i) => ({ name: `Arvostelu ${i + 1}: ${s.name}`, message: s.quote, why: `${s.score}/5 tähden ${d.type === 'tuote' ? 'tuote' : 'yritys'}arvostelu.` })),
    focusKeyword: subject.split(/\s+/).slice(0, 4).join(' '),
    secondaryKeywords: [],
    aiSummary: `${subject}: asiakkaiden arvio${overall || ' 4–5 tähteä'}.`,
    landingPages: [{ url, title: subject, why: d.type === 'tuote' ? 'Tuotesivu' : 'Etusivu' }],
    timeline: [],
    kpis: [],
    tone: '',
  };
}

/** Tarkistusrivit arvostelumainoksesta. */
function reviewChecks(d) {
  const rows = [];
  const SRC = { judgeme: 'Judge.me-arvostelut', jsonld: 'sivun rakenteiset tiedot', mikrodata: 'sivun mikrodata' };
  rows.push({ status: 'ok', area: 'Arvostelut', check: 'Lähde', note: `${SRC[d.source] || 'sivu'}, ${d.stats ? `${d.stats.total} arvostelua luettu, ${d.stats.accepted} täytti ehdot` : ''}` });
  for (const s of d.selected || []) {
    rows.push({ status: 'ok', area: 'Arvostelut', check: `Lainaus sanatarkka: ${s.name}`, note: `"${s.quote}" (${s.score}/5${s.verified ? ', varmennettu ostaja' : ''}${s.date ? `, ${s.date}` : ''})` });
  }
  if (d.rating) rows.push({ status: 'ok', area: 'Arvostelut', check: 'Kokonaisarvio', note: `${ratingText(d.rating)}${d.showRating ? '' : ' (piilotettu kuvista)'}` });
  rows.push({
    status: 'warn',
    area: 'Arvostelut',
    check: 'Arvostelujen käyttö mainoksessa',
    note: 'Lainaukset ovat aitoja ja sanatarkkoja, mutta valittu joukko on parhaasta päästä. Kokonaisarvion näyttäminen pitää kuvan rehellisenä. Varmista ennen julkaisua, että arvostelijat ovat hyväksyneet arvostelujen julkisen käytön (arvostelusovelluksen ehdot) ja ettei lainaus muuta arvostelun merkitystä.',
  });
  return rows;
}

module.exports = {
  reviewsInPage,
  shortName,
  parseDate,
  sentences,
  suggestQuote,
  validateQuote,
  judge,
  candidates,
  parseReviewData,
  applySelection,
  reviewsForPrompt,
  reviewStrategy,
  reviewChecks,
  ratingText,
  MAX_QUOTE,
  MAX_SHORT,
};
