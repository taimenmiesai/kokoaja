'use strict';

// Luonnokset: "Monista luonnokseksi" kopioi kampanjan syötteet uudeksi luonnokseksi, jota voi
// muokata ennen kuin ajo käynnistetään. Luonnos on tallennettu kampanjarivi, jonka tila on
// 'draft'. Ajo käynnistyy vasta, kun luonnos lähetetään uutena kampanjana (POST /api/campaigns
// draftId:llä), ja luonnos poistuu silloin.

const { channelsOf, sizesOf, templatesOf, isoToHelsinki, helsinkiToIso, defaultSchedule } = require('./options');
const { newId } = require('./util');

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const strList = (v, max = 50) => (Array.isArray(v) ? v.slice(0, max).map((x) => str(x, 2000)).filter(Boolean) : []);

/**
 * Luonnoksen aikataulu lomakkeen muodossa (Suomen aikaa). Jos alkuperäinen alku on jo mennyt,
 * aikataulu siirretään oletusalkuun (seuraava arkipäivä klo 9) samalla kestolla ja kirjeen siirtymällä.
 */
function draftSchedule(sc, now = new Date()) {
  const def = defaultSchedule(now);
  if (!sc || !sc.start) return { start: isoToHelsinki(def.start), end: isoToHelsinki(def.end), emailSendAt: isoToHelsinki(def.emailSendAt), shifted: false };
  const s = Date.parse(sc.start);
  const shift = s > now.getTime() ? 0 : Date.parse(def.start) - s;
  const move = (iso) => (iso ? isoToHelsinki(new Date(Date.parse(iso) + shift).toISOString()) : '');
  return { start: move(sc.start), end: move(sc.end), emailSendAt: move(sc.emailSendAt || sc.start), shifted: shift !== 0 };
}

/** Tarkistusvaiheiden valinnat, jotka kopioidaan uuden ajon oletuksiksi. */
function prefillOf(c) {
  const out = {};
  if (Array.isArray(c.excludedImages) && c.excludedImages.length) out.excludeImages = c.excludedImages.slice(0, 50);
  if (c.prefill && Array.isArray(c.prefill.excludeImages) && !out.excludeImages) out.excludeImages = c.prefill.excludeImages;
  const pick = (o) => ({
    ...(o.customText ? { customText: o.customText } : {}),
    ...(o.showRating !== undefined ? { showRating: Boolean(o.showRating) } : {}),
    ...(o.image ? { image: o.image } : {}),
    ...(o.noImage ? { noImage: true } : {}),
    ...(o.background ? { background: o.background } : {}),
  });
  if (c.kind === 'tuote' && c.product && c.approved && c.approved.tuote) out.product = pick(c.product);
  else if (c.prefill && c.prefill.product) out.product = c.prefill.product;
  if (c.kind === 'arvostelu' && c.reviewAd && c.approved && c.approved.arvostelu) {
    out.reviews = { ...pick(c.reviewAd), selected: (c.reviewAd.selected || []).map((s) => ({ id: s.id, quote: s.quote, quoteShort: s.quoteShort })) };
  } else if (c.prefill && c.prefill.reviews) out.reviews = c.prefill.reviews;
  return out;
}

/** Kampanjan syötteet uuden kampanjan lomakkeen muodossa. */
function inputsOf(c, now = new Date()) {
  if (c.status === 'draft' && c.draft) {
    const sc = draftSchedule({ start: helsinkiToIso(c.draft.start), end: helsinkiToIso(c.draft.end), emailSendAt: helsinkiToIso(c.draft.emailSendAt) }, now);
    return { ...c.draft, start: sc.start, end: sc.end, emailSendAt: sc.emailSendAt };
  }
  const light = c.kind === 'tuote' || c.kind === 'arvostelu';
  const sc = draftSchedule(c.schedule, now);
  return {
    kind: light ? c.kind : '',
    reviewType: c.reviewType === 'tuote' ? 'tuote' : 'yritys',
    url: light ? c.url || '' : c.brand || c.url || '',
    brand: light ? c.brandKey || '' : '',
    landingUrl: light ? '' : c.landingUrl || '',
    theme: c.theme || '',
    goal: c.goal || 'liikenne',
    channels: channelsOf(c),
    templates: templatesOf(c),
    sizes: sizesOf(c),
    imageBank: c.imageBank || '',
    start: sc.start,
    end: sc.end,
    emailSendAt: sc.emailSendAt,
    uploadFolder: c.uploadFolder || null,
    prefill: prefillOf(c),
  };
}

/** Lomakkeen kentistä luonnoksen yhteenvetokentät (lista, kalenteri). */
function summary(d) {
  const start = helsinkiToIso(d.start);
  const end = helsinkiToIso(d.end);
  const light = d.kind === 'tuote' || d.kind === 'arvostelu';
  const looksUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(d.url) || (/\.[a-z]{2,}(\/|$|:)/i.test(d.url) && !/\s/.test(d.url));
  return {
    ...(light ? { kind: d.kind } : {}),
    url: looksUrl ? d.url : '',
    brand: !light && !looksUrl ? d.url : '',
    theme: d.theme,
    goal: d.goal,
    channels: d.channels,
    schedule: start ? { start, end: end && end > start ? end : null, emailSendAt: helsinkiToIso(d.emailSendAt) || start } : null,
  };
}

/** Uusi luonnos kampanjasta (tai toisesta luonnoksesta). */
function newDraft(c, now = new Date()) {
  const d = inputsOf(c, now);
  const iso = now.toISOString();
  const brandName = c.brand || (c.strategy && c.strategy.brandName) || (c.draftOf && c.draftOf.brandName) || '';
  return {
    id: newId(),
    status: 'draft',
    title: c.title || '',
    ...summary(d),
    draft: d,
    draftOf: { id: c.id, title: c.title || c.brand || c.url || '', brandName, createdAt: c.createdAt || null },
    createdAt: iso,
    updatedAt: iso,
    steps: {},
    checks: {},
    approved: {},
  };
}

/** Tallentaa lomakkeelta tulleet muutokset luonnokseen. Kopioidut valinnat (prefill) säilyvät. */
function applyDraftEdits(rec, body = {}) {
  const old = rec.draft || {};
  const kind = ['tuote', 'arvostelu'].includes(body.kind) ? body.kind : '';
  const keepFolder = old.uploadFolder && body.uploadFolder && String(body.uploadFolder) === old.uploadFolder.id;
  const d = {
    kind,
    reviewType: body.reviewType === 'tuote' ? 'tuote' : 'yritys',
    url: str(body.url, 500),
    brand: str(body.brand, 80),
    landingUrl: str(body.landingUrl, 1000),
    theme: str(body.theme, 200),
    goal: str(body.goal, 20) || 'liikenne',
    channels: strList(body.channels, 10),
    templates: strList(body.templates, 5),
    sizes: strList(body.sizes, 40),
    imageBank: str(body.imageBank, 500),
    start: str(body.start, 16),
    end: str(body.end, 16),
    emailSendAt: str(body.emailSendAt, 16),
    uploadFolder: keepFolder ? old.uploadFolder : null,
    prefill: kind === old.kind ? old.prefill || {} : { ...(old.prefill && old.prefill.excludeImages ? { excludeImages: old.prefill.excludeImages } : {}) },
  };
  return { ...rec, ...summary(d), draft: d, updatedAt: new Date().toISOString() };
}

/** Kopioitavat valinnat uuteen kampanjaan (vain tunnetut kentät). */
function cleanPrefill(p = {}) {
  const out = {};
  if (Array.isArray(p.excludeImages)) out.excludeImages = strList(p.excludeImages);
  const pick = (o) => ({
    ...(o.customText ? { customText: str(o.customText, 80) } : {}),
    ...(o.showRating !== undefined ? { showRating: Boolean(o.showRating) } : {}),
    ...(o.image ? { image: str(o.image, 2000) } : {}),
    ...(o.noImage ? { noImage: true } : {}),
    ...(o.background ? { background: str(o.background, 2000) } : {}),
  });
  if (p.product && typeof p.product === 'object') out.product = pick(p.product);
  if (p.reviews && typeof p.reviews === 'object') {
    out.reviews = {
      ...pick(p.reviews),
      selected: (Array.isArray(p.reviews.selected) ? p.reviews.selected : []).slice(0, 3).map((s) => ({ id: str(s && s.id, 200), quote: str(s && s.quote, 400), quoteShort: str(s && s.quoteShort, 400) })),
    };
  }
  return out;
}

module.exports = { newDraft, inputsOf, applyDraftEdits, draftSchedule, prefillOf, cleanPrefill };
