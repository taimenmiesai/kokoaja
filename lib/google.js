'use strict';

// Larryn (Google Ads) tulosten jälkikäsittely, API-esikatselu ja koneelliset tarkistukset.
// Mitään ei lähetetä Googleen.

const { addUtm } = require('./util');
const { words, headlineStatus } = require('./checks');

const LIMITS = { headline: 30, description: 90, path: 15, longHeadline: 90, businessName: 25, sitelink: 25, sitelinkDesc: 35 };

const len = (s) => [...String(s || '')].length;
const toDate = (iso) => (iso ? iso.slice(0, 10) : undefined);

/** Siistii Larryn vastauksen: omat kohdesivut, UTM, merkkirajat ja valitsemattomat osiot pois. */
function processGoogle(g, { channels, ownUrl, siteUrl = ownUrl, origin, campaignSlug, pickImage, displayFormats }) {
  const out = { campaignName: g.campaignName, budgetNote: g.budgetNote, compliance: g.compliance || [] };
  if (channels.includes('google_haku') && g.search) {
    out.search = {
      adGroups: g.search.adGroups.slice(0, 3).map((a, i) => {
        const landing = ownUrl(a.landingUrl);
        return {
          ...a,
          id: `haku-${i + 1}`,
          landingUrl: landing,
          finalUrl: addUtm(landing, origin, { utm_source: 'google', utm_medium: 'cpc', utm_campaign: campaignSlug, utm_content: `haku-${i + 1}` }),
          headlines: a.headlines.slice(0, 15),
          descriptions: a.descriptions.slice(0, 4),
          path1: String(a.path1 || '').replace(/\s+/g, '-'),
          path2: String(a.path2 || '').replace(/\s+/g, '-'),
        };
      }),
      negativeKeywords: g.search.negativeKeywords || [],
      sitelinks: (g.search.sitelinks || []).slice(0, 8).map((l, i) => {
        const u = siteUrl(l.url);
        return { ...l, url: u, finalUrl: addUtm(u, origin, { utm_source: 'google', utm_medium: 'cpc', utm_campaign: campaignSlug, utm_content: `sivustolinkki-${i + 1}` }) };
      }),
    };
  }
  if (channels.includes('google_display') && g.display) {
    out.display = {
      ads: g.display.ads.slice(0, 3).map((a, i) => {
        const id = `display-${i + 1}`;
        const landing = ownUrl(a.landingUrl);
        return {
          ...a,
          id,
          landingUrl: landing,
          finalUrl: addUtm(landing, origin, { utm_source: 'google', utm_medium: 'display', utm_campaign: campaignSlug, utm_content: id }),
          imageUrl: pickImage(a.imageIndex),
          assets: Object.fromEntries(displayFormats.map((f) => [f, `${id}-${f}.png`])),
        };
      }),
    };
  }
  return out;
}

/** Mitä Google Ads API:in lähetettäisiin (ei lähetetä). Kaikki tilassa PAUSED. */
function googleApiPreview(g, { schedule = null } = {}) {
  const dates = schedule ? { start_date: toDate(schedule.start), ...(schedule.end ? { end_date: toDate(schedule.end) } : {}) } : {};
  const out = [];
  if (g.search) {
    out.push({
      campaign: { name: `${g.campaignName} · Haku`, advertising_channel_type: 'SEARCH', status: 'PAUSED', ...dates, network_settings: { target_google_search: true, target_search_network: false, target_content_network: false }, geo_target: 'FI', language: 'fi' },
      ad_groups: g.search.adGroups.map((a) => ({
        name: a.name,
        status: 'PAUSED',
        keywords: a.keywords.map((k) => ({ text: k.text, match_type: k.match })),
        ad: { responsive_search_ad: { headlines: a.headlines.map((text) => ({ text })), descriptions: a.descriptions.map((text) => ({ text })), path1: a.path1, path2: a.path2 || undefined }, final_urls: [a.finalUrl] },
      })),
      negative_keywords: g.search.negativeKeywords.map((text) => ({ text, match_type: 'PHRASE' })),
      sitelinks: g.search.sitelinks.map((l) => ({ link_text: l.text, description1: l.description1, description2: l.description2, final_urls: [l.finalUrl] })),
    });
  }
  if (g.display) {
    out.push({
      campaign: { name: `${g.campaignName} · Display`, advertising_channel_type: 'DISPLAY', status: 'PAUSED', ...dates, geo_target: 'FI', language: 'fi' },
      ad_groups: g.display.ads.map((a) => ({
        name: a.angle,
        status: 'PAUSED',
        ad: {
          responsive_display_ad: {
            marketing_images: a.assets.display ? [a.assets.display] : [],
            square_marketing_images: a.assets.display_square ? [a.assets.display_square] : [],
            headlines: a.shortHeadlines.map((text) => ({ text })),
            long_headline: { text: a.longHeadline },
            descriptions: a.descriptions.map((text) => ({ text })),
            business_name: a.businessName,
            call_to_action_text: a.callToAction,
          },
          final_urls: [a.finalUrl],
        },
      })),
    });
  }
  return out;
}

function checkGoogle(g, { origin, focusKeyword }) {
  const out = [];
  const add = (status, area, check, note) => out.push({ status, area, check, note });
  const over = (list, max) => list.filter((t) => len(t) > max);
  const kw = (s) => focusKeyword && String(s).toLowerCase().includes(focusKeyword.toLowerCase());
  const sameSite = (u) => {
    try {
      return new URL(u).origin === origin;
    } catch {
      return false;
    }
  };

  if (g.search) {
    for (const a of g.search.adGroups) {
      const area = `Haku: ${a.name}`;
      const long = over(a.headlines, LIMITS.headline);
      add(long.length ? 'bad' : 'ok', area, 'Otsikot enintään 30 merkkiä', long.length ? `Liian pitkä: ${long.join(' | ')}` : `${a.headlines.length} otsikkoa`);
      add(a.headlines.length >= 10 ? 'ok' : a.headlines.length >= 3 ? 'warn' : 'bad', area, 'Otsikoita 10–15', `${a.headlines.length} kpl (vähintään 3)`);
      const longD = over(a.descriptions, LIMITS.description);
      add(longD.length ? 'bad' : 'ok', area, 'Kuvaukset enintään 90 merkkiä', longD.length ? `Liian pitkä: ${longD.length} kpl` : `${a.descriptions.length} kuvausta`);
      add(a.descriptions.length >= 2 ? 'ok' : 'bad', area, 'Kuvauksia vähintään 2', `${a.descriptions.length} kpl`);
      add(len(a.path1) <= LIMITS.path && len(a.path2) <= LIMITS.path ? 'ok' : 'bad', area, 'Polut enintään 15 merkkiä', `/${a.path1}/${a.path2}`);
      const dup = a.headlines.filter((h, i) => a.headlines.findIndex((x) => x.toLowerCase() === h.toLowerCase()) !== i);
      add(dup.length ? 'warn' : 'ok', area, 'Ei samoja otsikoita', dup.length ? dup.join(', ') : 'Kunnossa');
      const withKw = a.headlines.filter((h) => a.keywords.some((k) => h.toLowerCase().includes(k.text.toLowerCase())) || kw(h)).length;
      add(withKw >= 3 ? 'ok' : 'warn', area, 'Hakusana vähintään kolmessa otsikossa', `${withKw} otsikossa`);
      add(a.keywords.length >= 3 ? 'ok' : 'warn', area, 'Hakusanoja vähintään 3', `${a.keywords.length} kpl`);
      add(sameSite(a.landingUrl) ? 'ok' : 'bad', area, 'Kohdesivu on mainostajan omalla sivustolla', a.landingUrl);
      const shout = a.headlines.filter((h) => /!/.test(h) || /(?<!\p{L})\p{Lu}{4,}(?!\p{L})/u.test(h));
      add(shout.length ? 'warn' : 'ok', area, 'Ei huutomerkkejä eikä CAPSia otsikoissa', shout.length ? shout.join(' | ') : 'Kunnossa');
    }
    const sl = g.search.sitelinks;
    const badSl = sl.filter((l) => len(l.text) > LIMITS.sitelink || len(l.description1) > LIMITS.sitelinkDesc || len(l.description2) > LIMITS.sitelinkDesc);
    add(badSl.length ? 'warn' : 'ok', 'Haku', 'Sivustolinkkien merkkirajat (25/35)', badSl.length ? badSl.map((l) => l.text).join(', ') : `${sl.length} linkkiä`);
    add(sl.length >= 2 ? 'ok' : 'warn', 'Haku', 'Sivustolinkkejä vähintään 2', `${sl.length} kpl`);
  }

  if (g.display) {
    for (const a of g.display.ads) {
      const area = `Display: ${a.angle}`;
      const longS = over(a.shortHeadlines, LIMITS.headline);
      add(longS.length ? 'bad' : 'ok', area, 'Lyhyet otsikot enintään 30 merkkiä', longS.length ? longS.join(' | ') : `${a.shortHeadlines.length} otsikkoa`);
      add(len(a.longHeadline) <= LIMITS.longHeadline ? 'ok' : 'bad', area, 'Pitkä otsikko enintään 90 merkkiä', `${len(a.longHeadline)} merkkiä`);
      const longD = over(a.descriptions, LIMITS.description);
      add(longD.length ? 'bad' : 'ok', area, 'Kuvaukset enintään 90 merkkiä', `${a.descriptions.length} kuvausta`);
      add(len(a.businessName) <= LIMITS.businessName ? 'ok' : 'bad', area, 'Yrityksen nimi enintään 25 merkkiä', a.businessName);
      add(sameSite(a.landingUrl) ? 'ok' : 'bad', area, 'Kohdesivu on mainostajan omalla sivustolla', a.landingUrl);
      add(a.imageAlt && a.imageAlt.length >= 10 ? 'ok' : 'warn', area, 'Kuvalla kuvaava alt-teksti', a.imageAlt || 'Puuttuu');
      if (a.headline) add(headlineStatus(a.headline), area, 'Bannerin otsikko enintään 7 sanaa', `${words(a.headline)} sanaa`);
      const cta = a.callToAction || '';
      add(cta && len(cta) <= 15 && words(cta) <= 2 ? 'ok' : 'warn', area, 'Bannerin CTA 1–2 sanaa', cta ? `”${cta}”, ${len(cta)} merkkiä` : 'Puuttuu, käytetään ”Lue lisää”');
    }
  }
  const urls = [...((g.search && g.search.adGroups) || []).map((a) => a.finalUrl), ...((g.display && g.display.ads) || []).map((a) => a.finalUrl)];
  if (urls.length) add(urls.every((u) => u.includes('utm_campaign=')) ? 'ok' : 'bad', 'Mittaus', 'UTM-seuranta Google-linkeissä', `${urls.length} linkkiä`);
  return out;
}

module.exports = { processGoogle, googleApiPreview, checkGoogle, LIMITS };
