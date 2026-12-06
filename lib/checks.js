'use strict';

// Koneelliset tarkistukset, jotka eivät luota tekoälyn omaan arvioon. Tila: ok, warn tai bad.

// JavaScriptin \b ei tunne ääkkösiä, joten sanarajat tarkistetaan Unicode-kirjainluokalla.
const PERSONAL = /(?<!\p{L})(oletko|olethan|sinä joka|sinulla on|kärsitkö|are you|do you suffer)(?!\p{L})/iu;
const SUPERLATIVE = /(?<!\p{L})(paras(?!\p{L})|parasta|parhaan|parhaat|parhaita|parhaimm|ainoa|ainoan|ainoat|ainoita|takuulla|taatusti|100 ?%)/iu;
const SHOUT = (s) => (String(s).match(/!/g) || []).length > 1 || /(?<!\p{L})\p{Lu}{4,}(?!\p{L})/u.test(String(s));

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
/** Bannerien asetteluohje: otsikko mieluiten alle 5–7 sanaa. */
const headlineStatus = (s) => (words(s) <= 7 ? 'ok' : words(s) <= 9 ? 'warn' : 'bad');
const firstSentence = (s) => String(s || '').split(/(?<=[.!?])\s|\n/)[0] || '';
const kw = (s, k) => Boolean(k) && String(s || '').toLowerCase().includes(String(k).toLowerCase());

function checkAd(ad, { origin, focusKeyword, channels = ['facebook', 'instagram'] }) {
  const out = [];
  const add = (status, area, check, note) => out.push({ status, area, check, note });
  const fb = ad.facebook;
  const ig = ad.instagram;
  const useFb = channels.includes('facebook');
  const useIg = channels.includes('instagram');

  if (useFb) add(fb.headline.length <= 40 ? 'ok' : 'warn', 'Meta', 'FB-otsikko enintään 40 merkkiä', `${fb.headline.length} merkkiä`);
  add(headlineStatus(ad.headline), 'Meta', 'Kuvan otsikko enintään 7 sanaa', `${words(ad.headline)} sanaa`);
  if (useIg) add(ig.hashtags.length >= 4 && ig.hashtags.length <= 6 ? 'ok' : 'warn', 'SEO', 'Hashtageja 4–6', `${ig.hashtags.length} kpl`);
  if (useFb) {
    add(
      kw(fb.primaryText.slice(0, 125), focusKeyword) ? 'ok' : 'warn',
      'SEO',
      'Hakusana FB-tekstin alussa (125 merkkiä)',
      focusKeyword ? `”${focusKeyword}”` : 'Ei hakusanaa'
    );
    add(kw(fb.headline, focusKeyword) ? 'ok' : 'warn', 'SEO', 'Hakusana FB-otsikossa', focusKeyword || '');
  }
  if (useIg) add(kw(firstSentence(ig.caption), focusKeyword) ? 'ok' : 'warn', 'SEO', 'Hakusana IG-tekstin ensimmäisessä virkkeessä', focusKeyword || '');

  const all = [ad.headline, ad.sub, ...(useFb ? [fb.primaryText, fb.headline] : []), ...(useIg ? [ig.caption, ad.story.headline, ad.story.sub] : [])].join('\n');
  add(PERSONAL.test(all) ? 'bad' : 'ok', 'Meta', 'Ei henkilökohtaisiin ominaisuuksiin viittaavaa tekstiä', PERSONAL.test(all) ? 'Muotoile ilman ”Oletko…”-rakennetta' : 'Kunnossa');
  add(SUPERLATIVE.test(all) ? 'warn' : 'ok', 'Laki', 'Ei näytöttömiä superlatiiveja', SUPERLATIVE.test(all) ? 'Tarkista, että väitteelle on näyttö sivustolla' : 'Kunnossa');
  add(SHOUT(all) ? 'warn' : 'ok', 'Meta', 'Ei huutoa (CAPS, useita huutomerkkejä)', SHOUT(all) ? 'Tarkista teksti' : 'Kunnossa');

  let sameSite = false;
  try {
    sameSite = new URL(ad.landingUrl).origin === origin;
  } catch {
    // virheellinen osoite
  }
  add(sameSite ? 'ok' : 'bad', 'Meta', 'Kohdesivu on mainostajan omalla sivustolla', ad.landingUrl);
  const urls = Object.values(ad.links || {});
  add(urls.every((u) => u.includes('utm_campaign=')) ? 'ok' : 'bad', 'Mittaus', 'UTM-seuranta kaikissa linkeissä', `${urls.length} linkkiä`);
  add(ad.imageAlt && ad.imageAlt.length >= 10 ? 'ok' : 'warn', 'Saavutettavuus', 'Kuvalla kuvaava alt-teksti', ad.imageAlt || 'Puuttuu');
  return out;
}

function checkEmail(k, html, { origin, platform = 'custobar' }) {
  const brevo = platform === 'brevo';
  const out = [];
  const add = (status, area, check, note) => out.push({ status, area, check, note });
  let n = k.subject.length;
  add(n >= 30 && n <= 50 ? 'ok' : 'warn', 'Aiherivi', 'Aiherivin pituus', `${n} merkkiä (tavoite 30–50, paras n. 42)`);
  n = k.preheader.length;
  add(n >= 80 && n <= 100 ? 'ok' : 'warn', 'Aiherivi', 'Esikatselutekstin pituus', `${n} merkkiä (tavoite 80–100)`);
  add(
    k.preheader.toLowerCase().slice(0, 25) !== k.subject.toLowerCase().slice(0, 25) ? 'ok' : 'warn',
    'Aiherivi',
    'Esikatseluteksti täydentää aiheriviä',
    'Ei toista aiheriviä'
  );
  add(SHOUT(k.subject) ? 'bad' : 'ok', 'Aiherivi', 'Ei huutoa', SHOUT(k.subject) ? 'Poista CAPS ja huutomerkit' : 'Ei CAPS-sanoja eikä useita huutomerkkejä');

  const kb = Buffer.byteLength(html, 'utf8') / 1024;
  add(kb < 90 ? 'ok' : kb < 100 ? 'warn' : 'bad', 'Tekniikka', 'HTML:n koko (Gmailin 102 kt raja)', `${kb.toFixed(1)} kt`);
  const h1 = html.indexOf('<h1');
  const img = brevo ? html.indexOf('<!-- 4 · Pääkuva') : html.indexOf('class="cb-module-image"') === -1 ? html.indexOf('<img') : html.indexOf('cb-module-image');
  add(h1 > 0 && h1 < img ? 'ok' : 'bad', 'Sisältö', 'Pääviesti tekstinä ennen kuvaa', 'Otsikko ja ingressi ovat HTML-tekstiä ennen pääkuvaa');
  const ctas = (html.match(/data-paa-cta="1"/g) || []).length;
  add(ctas === 1 ? 'ok' : 'bad', 'Sisältö', 'Yksi pää-CTA', `${ctas} nappi(a), muut tekstilinkkeinä`);
  add(k.picks.length === 2 ? 'ok' : 'warn', 'Sisältö', 'Lue lisää -nostot', `${k.picks.length} nostoa (tavoite 2)`);

  const imgs = html.match(/<img[^>]*>/g) || [];
  const noAlt = imgs.filter((i) => !/alt="[^"]{5,}"/.test(i));
  add(noAlt.length ? 'bad' : 'ok', 'Saavutettavuus', 'Kuvien alt-tekstit', `${imgs.length - noAlt.length}/${imgs.length} kuvalla kuvaava alt-teksti`);

  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const badLinks = hrefs.filter((h) => !(h.startsWith('https://') || h.startsWith('mailto:') || h.startsWith('CUSTOBAR_') || /^--[a-z_]+--$/.test(h) || /^\{\{ ?[a-z_]+ ?\}\}$/.test(h)));
  add(badLinks.length ? 'bad' : 'ok', 'Linkit', 'Linkit ovat https- tai mailto-muotoisia', `${hrefs.length} linkkiä` + (badLinks.length ? `, korjaa: ${badLinks.join(', ')}` : ''));
  const own = hrefs.filter((h) => h.startsWith(origin));
  const noUtm = own.filter((h) => !h.includes('utm_campaign='));
  add(noUtm.length ? 'warn' : 'ok', 'Mittaus', 'UTM-seuranta omissa linkeissä', `${own.length - noUtm.length}/${own.length} linkissä`);
  if (brevo) {
    add(html.includes('href="{{ mirror }}"') ? 'ok' : 'bad', 'Rakenne', 'Avaa selaimessa -linkki', 'Brevon tagi {{ mirror }}');
    add(html.includes('href="{{ unsubscribe }}"') ? 'ok' : 'bad', 'Laki', 'Peruutuslinkki', 'Brevon tagi {{ unsubscribe }}');
    add(html.includes('[Yrityksen osoite]') ? 'warn' : 'ok', 'Laki', 'Lähettäjän osoite alatunnisteessa', html.includes('[Yrityksen osoite]') ? 'Korvaa [Yrityksen osoite] Brevossa ennen lähetystä' : 'Kunnossa');
    const sections = (html.match(/<!-- \d+ · /g) || []).length;
    add(sections >= 6 ? 'ok' : 'bad', 'Rakenne', 'Brevo-pohjan osiot', `${sections} osiota`);
    return out;
  }
  add(html.includes('href="--weblink--"') ? 'ok' : 'bad', 'Rakenne', 'Avaa selaimessa -linkki', 'Custobarin tagi --weblink--');
  add(html.includes('href="--unsubscribe_link--"') ? 'ok' : 'bad', 'Laki', 'Peruutuslinkki', 'Custobarin tagi --unsubscribe_link--');
  add(
    html.includes('CUSTOBAR_') ? 'warn' : 'ok',
    'Laki',
    'Lähettäjän tiedot ja tietosuojaseloste',
    html.includes('CUSTOBAR_') ? 'Täydennä CUSTOBAR_-paikkamerkit Custobarissa ennen lähetystä' : 'Kunnossa'
  );
  const modules = (html.match(/data-generator-module-title="([^"]+)"/g) || []).length;
  add(modules >= 6 ? 'ok' : 'bad', 'Rakenne', 'Custobar-kirjemoduulit', `${modules} moduulia`);
  return out;
}

/** Tekoälyn oma tarkistuslista samaan muotoon. */
function fromCompliance(list = [], prefix = '') {
  return list.map((c) => ({ status: c.ok ? 'ok' : 'bad', area: c.area, check: (prefix ? prefix + ': ' : '') + c.check, note: c.note, source: 'ai' }));
}

module.exports = { words, headlineStatus, checkAd, checkEmail, fromCompliance };
