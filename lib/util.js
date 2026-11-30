'use strict';

const crypto = require('node:crypto');

const newId = () => crypto.randomBytes(9).toString('base64url');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Kevyt markdown: **lihavointi** ja [linkki](https://...). Muu teksti suojataan. */
function md(text, linkStyle = '') {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" style="${linkStyle}">${t}</a>`)
    // Muut kuin https-linkit jäävät pelkäksi tekstiksi.
    .replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1');
}

/** Poistaa markdownin tekstiversiota varten. */
function plain(text) {
  return String(text ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '$1 ($2)');
}

/**
 * Lisää UTM-parametrit vain kampanjan oman sivuston linkkeihin. Olemassa olevat
 * parametrit säilytetään, ja UTM-arvot korvataan.
 */
function addUtm(url, siteOrigin, utm) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.origin !== siteOrigin) return url;
  for (const [k, v] of Object.entries(utm)) if (v) u.searchParams.set(k, v);
  return u.href;
}

function slug(s, max = 40) {
  return (
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max)
      .replace(/-+$/, '') || 'kampanja'
  );
}

module.exports = { newId, esc, md, plain, addUtm, slug };
