'use strict';

const app = document.getElementById('app');
let pollTimer = null;
let config = null;

// ---------- apurit ----------

/** Rakentaa DOM-elementin. Teksti lisätään aina tekstinä, ei HTML:nä. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw new Error((body && body.error) || `Virhe ${res.status}`);
  return body;
}

const fileUrl = (id, name) => `/api/campaigns/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`;
const fmtTime = (s) =>
  s ? new Date(s).toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki', weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const ALL_CHANNELS = ['facebook', 'instagram', 'uutiskirje'];
const channelsOf = (c) => (Array.isArray(c.channels) && c.channels.length ? c.channels : ALL_CHANNELS);
const channelLabel = (k) => ((config && config.channels.find((x) => x.key === k)) || { label: k }).label;
const scheduleText = (sc) => (sc ? `${fmtTime(sc.start)} – ${sc.end ? fmtTime(sc.end) : 'ei loppua'}` : '');
const fmtDate = (s) => (s ? new Date(s).toLocaleString('fi-FI', { dateStyle: 'short', timeStyle: 'short' }) : '');
// Postgresin JSONB ei säilytä avainten järjestystä, joten vaiheet näytetään kiinteässä järjestyksessä.
const STEP_ORDER = ['profiili', 'dalton', 'strategia', 'zuckerberg', 'stefu'];
const STATUS = { done: 'Valmis', running: 'Käynnissä', waiting: 'Odottaa Claudea', pending: 'Odottaa', failed: 'Epäonnistui', skipped: 'Ohitettu', ok: 'OK', warn: 'Tarkista', bad: 'Korjaa' };
const badge = (s) => h('span', { class: `badge s-${s}` }, s === 'running' ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : null, STATUS[s] || s);

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const old = btn.textContent;
    btn.textContent = 'Kopioitu';
    setTimeout(() => (btn.textContent = old), 1500);
  } catch {
    btn.textContent = 'Kopiointi ei onnistunut';
  }
}

function copyBlock(label, text) {
  const btn = h('button', { type: 'button', onclick: () => copyText(text, btn) }, 'Kopioi');
  return [h('div', { class: 'copy-h' }, h('span', {}, label), btn), h('p', { class: 'copy' }, text)];
}

function clear() {
  clearTimeout(pollTimer);
  app.replaceChildren();
}


// ---------- etusivu ----------

async function showHome() {
  clear();
  config = config || (await api('/api/config'));
  const url = h('input', { id: 'url', name: 'url', inputmode: 'url', autocomplete: 'url', placeholder: 'esim. yritys.fi', required: true });
  const theme = h('input', { id: 'theme', name: 'theme', maxlength: '200', placeholder: 'esim. joulun lahjaideat' });
  const goal = h('select', { id: 'goal', name: 'goal' }, config.goals.map((g) => h('option', { value: g.key }, g.label)));
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'primary', type: 'submit' }, 'Luo kampanja');
  const chBoxes = config.channels.map((ch) => h('input', { type: 'checkbox', id: `ch-${ch.key}`, name: 'channels', value: ch.key, checked: true }));
  const d = config.scheduleDefaults;
  const start = h('input', { type: 'datetime-local', id: 'start', name: 'start', value: d.start, required: true });
  const end = h('input', { type: 'datetime-local', id: 'end', name: 'end', value: d.end });
  const send = h('input', { type: 'datetime-local', id: 'send', name: 'send', value: d.emailSendAt });
  const sendWrap = h('div', {}, h('label', { for: 'send' }, 'Uutiskirje lähtee'), send);
  const newsletterBox = chBoxes.find((b) => b.value === 'uutiskirje');
  const syncSend = () => (sendWrap.hidden = !(newsletterBox && newsletterBox.checked));
  if (newsletterBox) newsletterBox.addEventListener('change', syncSend);
  syncSend();
  // Kun alku muuttuu, kirjeen oletuslähetys seuraa sitä, ellei sitä ole muutettu käsin.
  let sendTouched = false;
  send.addEventListener('input', () => (sendTouched = true));
  start.addEventListener('input', () => {
    if (!sendTouched) send.value = start.value;
  });
  for (const el of [...chBoxes, start, end, send]) el.addEventListener('input', () => (err.hidden = true));
  const form = h(
    'form',
    { class: 'card stack' },
    h('h1', {}, 'Uusi kampanja'),
    h('p', { class: 'meta' }, 'Syötä sivuston osoite. Agentit tekevät kampanjarakenteen, Meta-mainokset ja Custobar-uutiskirjeen sivuston omalla ilmeellä. Mitään ei julkaista.'),
    h(
      'div',
      { class: 'row' },
      h('div', {}, h('label', { for: 'url' }, 'Sivuston osoite'), url),
      h('div', {}, h('label', { for: 'theme' }, 'Teema ', h('span', { class: 'hint' }, '(valinnainen)')), theme),
      h('div', {}, h('label', { for: 'goal' }, 'Tavoite'), goal)
    ),
    h(
      'fieldset',
      { class: 'checks' },
      h('legend', {}, 'Kanavat'),
      config.channels.map((ch, i) => h('label', { class: 'check', for: `ch-${ch.key}` }, chBoxes[i], ch.label))
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Aikataulu ', h('span', { class: 'hint' }, '(Suomen aikaa, ei ajasteta mitään)')),
      h(
        'div',
        { class: 'row3' },
        h('div', {}, h('label', { for: 'start' }, 'Alkaa'), start),
        h('div', {}, h('label', { for: 'end' }, 'Päättyy ', h('span', { class: 'hint' }, '(valinnainen)')), end),
        sendWrap
      )
    ),
    config.claudeMode === 'queue'
      ? h('p', { class: 'note' }, 'Tekstit kirjoittaa ajastettu Claude-ajo kerran tunnissa. Sivu hakee profiilin ja sivutarkastuksen heti, ja kampanja valmistuu, kun Claude-ajo on käynyt.')
      : null,
    !config.dalton ? h('p', { class: 'note' }, 'Sivutarkastajaa ei ole kytketty (DALTON_URL). Kampanjat tehdään ilman sivutarkastusta.') : null,
    err,
    h('div', { class: 'actions' }, btn)
  );
  url.addEventListener('input', () => (err.hidden = true));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const channels = chBoxes.filter((b) => b.checked).map((b) => b.value);
    if (!channels.length) {
      err.textContent = 'Valitse vähintään yksi kanava.';
      err.hidden = false;
      chBoxes[0].focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Käynnistetään…';
    try {
      const payload = { url: url.value, theme: theme.value, goal: goal.value, channels, start: start.value, end: end.value };
      if (channels.includes('uutiskirje')) payload.emailSendAt = send.value;
      const r = await api('/api/campaigns', { method: 'POST', body: JSON.stringify(payload) });
      location.hash = `#/k/${r.id}`;
    } catch (ex) {
        err.textContent = ex.message;
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Luo kampanja';
    }
  });

  const listCard = h('section', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Kampanjat'), h('p', { class: 'meta' }, 'Ladataan…'));
  app.append(form, h('div', { style: 'height:20px' }), listCard);
  url.focus();

  const { campaigns } = await api('/api/campaigns');
  listCard.lastChild.remove();
  if (!campaigns.length) {
    listCard.append(h('p', { class: 'empty' }, 'Ei vielä kampanjoita. Syötä osoite yllä, niin ensimmäinen syntyy parissa minuutissa.'));
    return;
  }
  listCard.append(
    h(
      'ul',
      { class: 'list' },
      campaigns.map((c) =>
        h(
          'li',
          {},
          h(
            'div',
            {},
            h('a', { href: `#/k/${c.id}` }, c.title || c.url),
            h('div', { class: 'meta' }, [c.url, c.theme && `teema: ${c.theme}`, fmtDate(c.createdAt)].filter(Boolean).join(' · '))
          ),
          badge(c.status)
        )
      )
    )
  );
}

// ---------- kampanja ----------

async function showCampaign(id, tab) {
  clearTimeout(pollTimer);
  let c;
  try {
    c = await api(`/api/campaigns/${encodeURIComponent(id)}`);
  } catch (ex) {
    clear();
    app.append(h('p', { class: 'error' }, ex.message), h('a', { href: '#/' }, 'Takaisin etusivulle'));
    return;
  }
  const keepScroll = window.scrollY;
  clear();
  app.append(
    h('p', {}, h('a', { href: '#/' }, '← Kaikki kampanjat')),
    h('h1', {}, c.title || c.url),
    h('p', { class: 'meta' }, [c.url, c.theme && `teema: ${c.theme}`, config && (config.goals.find((g) => g.key === c.goal) || {}).label, fmtDate(c.createdAt)].filter(Boolean).join(' · ')),
    h('p', { class: 'meta' }, [`Kanavat: ${channelsOf(c).map(channelLabel).join(', ')}`, c.schedule && `Kampanja-aika: ${scheduleText(c.schedule)}`].filter(Boolean).join(' · ')),
    h(
      'div',
      { class: 'steps' },
      STEP_ORDER.filter((k) => c.steps[k]).map((k) => c.steps[k]).map((s) => h('div', { class: 'step' }, h('b', {}, s.label), h('div', { class: 'meta' }, s.desc), badge(s.status), s.note ? h('div', { class: 'meta' }, s.note) : null))
    )
  );
  if (c.error) app.append(h('p', { class: 'error', style: 'margin-top:16px', role: 'alert' }, c.error));
  if (c.status === 'running') {
    app.append(h('p', { class: 'meta', style: 'margin-top:16px' }, 'Kampanja syntyy. Tämä kestää yleensä 2–5 minuuttia. Sivu päivittyy itsestään.'));
    pollTimer = setTimeout(() => showCampaign(id, tab), 3000);
    window.scrollTo(0, keepScroll);
    return;
  }
  if (c.status === 'waiting') {
    app.append(h('p', { class: 'meta', style: 'margin-top:16px' }, 'Kampanja odottaa ajastettua Claude-ajoa, joka käy kerran tunnissa ja kirjoittaa kaikki tekstit kerralla. Sivu päivittyy itsestään.'));
    pollTimer = setTimeout(() => showCampaign(id, tab), 30000);
    window.scrollTo(0, keepScroll);
    return;
  }
  if (!c.strategy) return;

  const ch = channelsOf(c);
  const tabs = [
    ['yhteenveto', 'Yhteenveto', () => viewSummary(c)],
    (ch.includes('facebook') || ch.includes('instagram')) && ['meta', 'Meta', () => viewMeta(c)],
    ch.includes('uutiskirje') && ['custobar', 'Custobar', () => viewEmail(c)],
    ['tarkistukset', 'Tarkistukset', () => viewChecks(c)],
  ].filter(Boolean);
  const active = tabs.find((t) => t[0] === tab) ? tab : 'yhteenveto';
  const panel = h('section', { id: 'panel', role: 'tabpanel' });
  const bar = h(
    'div',
    { class: 'tabs', role: 'tablist' },
    tabs.map(([key, label]) =>
      h('button', { role: 'tab', type: 'button', 'aria-selected': String(key === active), 'aria-controls': 'panel', onclick: () => (location.hash = `#/k/${c.id}/${key}`) }, label)
    )
  );
  panel.append(...[tabs.find((t) => t[0] === active)[2]()].flat(Infinity).filter(Boolean));
  app.append(bar, panel);
}

function viewSummary(c) {
  const s = c.strategy;
  const b = (c.profile && c.profile.brand) || {};
  return [
    h(
      'div',
      { class: 'card stack' },
      h('h2', { style: 'margin-top:0' }, 'Ydinviesti'),
      h('p', { style: 'font-size:19px;font-weight:600' }, s.coreMessage),
      h('p', {}, s.siteSummary),
      h(
        'dl',
        { class: 'kv' },
        h('dt', {}, 'Mainostetaan'),
        h('dd', {}, s.offering),
        h('dt', {}, 'Hakusana'),
        h('dd', {}, s.focusKeyword),
        h('dt', {}, 'Sävy'),
        h('dd', {}, s.tone),
        c.schedule ? [h('dt', {}, 'Kampanja-aika'), h('dd', {}, scheduleText(c.schedule))] : null,
        c.schedule && c.schedule.emailSendAt ? [h('dt', {}, 'Uutiskirje lähtee'), h('dd', {}, fmtTime(c.schedule.emailSendAt))] : null
      ),
      h('div', { class: 'chips' }, s.secondaryKeywords.map((k) => h('span', {}, k))),
      h('div', {}, h('b', {}, 'Tekoälytiivistelmä: '), s.aiSummary)
    ),
    h('h2', {}, 'Viestikulmat'),
    h('div', { class: 'grid' }, s.angles.map((a) => h('div', { class: 'card' }, h('h3', {}, a.name), h('p', {}, a.message), h('p', { class: 'meta' }, a.why)))),
    s.landingWarnings.length
      ? [h('h2', {}, 'Korjaa kohdesivulta ennen mainontaa'), h('div', { class: 'grid' }, s.landingWarnings.map((w) => h('div', { class: 'card' }, h('h3', {}, w.issue), h('p', {}, w.impact), h('p', { class: 'meta' }, 'Korjaus: ' + w.fix))))]
      : null,
    h('h2', {}, 'Kohdesivut'),
    h('ul', { class: 'card list' }, s.landingPages.map((l) => h('li', {}, h('div', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.title), h('div', { class: 'meta' }, l.why))))),
    h('h2', {}, 'Aikataulu'),
    h(
      'div',
      { class: 'card table-wrap' },
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Vaihe'), h('th', {}, 'Ajoitus'), h('th', {}, 'Kanavat'), h('th', {}, 'Mitä'))), h('tbody', {}, s.timeline.map((t) => h('tr', {}, h('td', {}, t.phase), h('td', {}, t.timing), h('td', {}, t.channels.join(', ')), h('td', {}, t.what)))))
    ),
    h('h2', {}, 'Mittarit'),
    h(
      'div',
      { class: 'card table-wrap' },
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Mittari'), h('th', {}, 'Tavoite'), h('th', {}, 'Miksi'))), h('tbody', {}, s.kpis.map((k) => h('tr', {}, h('td', {}, k.metric), h('td', {}, k.target), h('td', {}, k.why)))))
    ),
    h('h2', {}, 'Sivuston ilme'),
    h(
      'div',
      { class: 'card stack' },
      h(
        'div',
        { class: 'swatches' },
        [['Korostus', b.primary], ['Korostus tekstinä', b.primaryDeep], ['Tumma', b.dark], ['Vaalea', b.light], ['Teksti', b.text]].map(([n, v]) => h('span', { class: 'swatch' }, h('i', { style: `background:${v}` }), `${n} ${v}`))
      ),
      h('p', { class: 'meta' }, `Otsikot: ${b.fontHeading} · Leipäteksti: ${b.fontBody}`)
    ),
  ];
}

function viewDalton(c) {
  const d = c.dalton;
  if (!d) return h('div', { class: 'card' }, h('p', {}, (c.steps.dalton && c.steps.dalton.note) || 'Sivutarkastusta ei tehty.'));
  return [
    h(
      'div',
      { class: 'grid' },
      h('div', { class: 'card' }, h('div', { class: 'meta' }, 'Saavutettavuus'), h('div', { class: 'score' }, d.score ?? '–', h('span', { class: 'meta' }, ' / 100 ', d.grade || ''))),
      h('div', { class: 'card' }, h('div', { class: 'meta' }, 'SEO'), h('div', { class: 'score' }, d.seoScore ?? '–')),
      h('div', { class: 'card' }, h('div', { class: 'meta' }, 'GEO (tekoälyhaut)'), h('div', { class: 'score' }, d.geoScore ?? '–')),
      h('div', { class: 'card' }, h('div', { class: 'meta' }, 'Selkolukuisuus (LIX)'), h('div', { class: 'score' }, d.lix ?? '–'))
    ),
    d.reportUrl ? h('p', { style: 'margin-top:16px' }, h('a', { href: d.reportUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Avaa koko raportti sivutarkastajassa →')) : null,
    h('h3', {}, 'Osa-alueet'),
    h('div', { class: 'card table-wrap' }, h('table', {}, h('tbody', {}, d.parts.map((p) => h('tr', {}, h('td', {}, p.label), h('td', {}, `${p.points} / ${p.weight}`)))))),
    d.seoIssues.length
      ? [h('h3', {}, 'SEO- ja GEO-havainnot'), h('div', { class: 'card table-wrap' }, h('table', {}, h('tbody', {}, d.seoIssues.map((i) => h('tr', {}, h('td', {}, badge(i.status)), h('td', {}, h('b', {}, i.label), h('div', { class: 'meta' }, i.result)))))))]
      : null,
    h('h3', {}, 'Aiemmat tarkastukset'),
    d.history.length
      ? h('div', { class: 'card table-wrap' }, h('table', {}, h('tbody', {}, d.history.map((x) => h('tr', {}, h('td', {}, fmtDate(x.checkedAt)), h('td', {}, x.score !== null ? `${x.score} / 100 ${x.grade || ''}` : '–'))))))
      : h('p', { class: 'meta' }, 'Ei aiempia tarkastuksia tälle sivulle.'),
  ];
}

function viewMeta(c) {
  const m = c.meta;
  if (!m) return h('p', { class: 'meta' }, 'Meta-kampanjaa ei tehty.');
  return [
    h(
      'div',
      { class: 'card stack' },
      h('h2', { style: 'margin-top:0' }, m.campaign.name),
      h('dl', { class: 'kv' }, h('dt', {}, 'Tavoite'), h('dd', {}, m.campaign.objective), h('dt', {}, 'Tila'), h('dd', {}, m.campaign.status), h('dt', {}, 'Budjetti'), h('dd', {}, m.campaign.budgetNote))
    ),
    h('h2', {}, 'Mainosryhmät'),
    h('div', { class: 'grid' }, m.adSets.map((s) => h('div', { class: 'card' }, h('h3', {}, s.name), h('p', {}, s.angle), h('p', { class: 'meta' }, `Sijoittelut: ${s.placements.join(', ')}`), h('p', { class: 'meta' }, `Kohdennus: ${s.targetingNote}`), h('p', { class: 'meta' }, `Optimointi: ${s.optimization}`)))),
    m.ads.map((ad) =>
      h(
        'section',
        {},
        h('h2', {}, `${ad.id}: ${ad.headline}`),
        h(
          'div',
          { class: 'card ad' },
          h(
            'div',
            { class: 'shots' },
            ad.assets.facebook
              ? h('a', { href: fileUrl(c.id, ad.assets.facebook), target: '_blank', class: 'shot-fb' }, h('img', { class: 'shot-fb', src: fileUrl(c.id, ad.assets.facebook), alt: `Facebook-mainos: ${ad.headline}`, loading: 'lazy' }))
              : null,
            ad.assets.instagram ? h('a', { href: fileUrl(c.id, ad.assets.instagram), target: '_blank' }, h('img', { src: fileUrl(c.id, ad.assets.instagram), alt: `Instagram-julkaisu: ${ad.headline}`, loading: 'lazy' })) : null,
            ad.assets.story ? h('a', { href: fileUrl(c.id, ad.assets.story), target: '_blank' }, h('img', { src: fileUrl(c.id, ad.assets.story), alt: `Instagram-story: ${ad.story.headline}`, loading: 'lazy' })) : null
          ),
          h(
            'div',
            {},
            h('p', { class: 'meta' }, `Ryhmä: ${ad.adSetName} · CTA: ${ad.facebook.cta}`),
            ad.assets.facebook
              ? [copyBlock('Facebook: ensisijainen teksti', ad.facebook.primaryText), copyBlock('Facebook: otsikko', ad.facebook.headline), copyBlock('Facebook: kuvaus', ad.facebook.description)]
              : null,
            ad.assets.instagram
              ? [copyBlock('Instagram: teksti', ad.instagram.caption + '\n\n' + ad.instagram.hashtags.map((t) => '#' + t).join(' ')), copyBlock('Story: CTA-painike', ad.story.ctaHint)]
              : null,
            ad.links.facebook ? copyBlock('Linkki (Facebook)', ad.links.facebook) : null,
            ad.links.instagram ? copyBlock('Linkki (Instagram)', ad.links.instagram) : null,
            ad.links.story ? copyBlock('Linkki (story)', ad.links.story) : null,
            h('p', { class: 'meta' }, 'Kuvan alt-teksti: ', ad.imageAlt),
            h('div', { class: 'actions' }, Object.keys(ad.assets).map((f) => h('a', { href: fileUrl(c.id, ad.assets[f]) + '?download=1' }, `Lataa ${f}`)))
          )
        )
      )
    ),
    h('h2', {}, 'Meta Marketing API'),
    h('details', { class: 'card' }, h('summary', {}, 'Mitä API:in lähetettäisiin (ei lähetetä)'), h('pre', { class: 'json' }, JSON.stringify(m.apiPreview, null, 2))),
  ];
}

function viewEmail(c) {
  const e = c.email;
  if (!e) return h('p', { class: 'meta' }, 'Uutiskirjettä ei tehty.');
  const htmlBtn = h('button', { class: 'primary', type: 'button' }, 'Kopioi HTML-koodi');
  htmlBtn.addEventListener('click', async () => {
    const text = await (await fetch(fileUrl(c.id, e.assets.html))).text();
    copyText(text, htmlBtn);
  });
  return [
    h(
      'div',
      { class: 'card stack' },
      e.sendAt ? h('p', {}, h('b', {}, 'Lähetysaika: '), fmtTime(e.sendAt), h('span', { class: 'meta' }, ' (ajasta Custobarissa, kokoaja ei lähetä)')) : null,
      copyBlock('Aiherivi', e.subject),
      copyBlock('Esikatseluteksti', e.preheader),
      h('div', { class: 'actions' }, htmlBtn, h('a', { href: fileUrl(c.id, e.assets.html) + '?download=1' }, 'Lataa HTML'), h('a', { href: fileUrl(c.id, e.assets.text) + '?download=1' }, 'Lataa tekstiversio')),
      h('p', { class: 'meta' }, 'Liitä HTML Custobariin. Täydennä CUSTOBAR_-paikkamerkit (lähettäjä, tietosuojaseloste) ja lähetä testikirje ennen varsinaista lähetystä.')
    ),
    h('h2', {}, 'Esikatselu'),
    h(
      'div',
      { class: 'email-shots' },
      h('figure', { style: 'margin:0' }, h('img', { src: fileUrl(c.id, e.assets.desktop), alt: 'Uutiskirje työpöydällä', loading: 'lazy' }), h('figcaption', { class: 'meta' }, 'Työpöytä')),
      h('figure', { style: 'margin:0' }, h('img', { src: fileUrl(c.id, e.assets.mobile), alt: 'Uutiskirje mobiilissa', loading: 'lazy' }), h('figcaption', { class: 'meta' }, 'Mobiili'))
    ),
    h('h2', {}, 'Segmentit'),
    h('div', { class: 'grid' }, e.segments.map((s) => h('div', { class: 'card' }, h('h3', {}, s.name), h('p', {}, s.rule), h('p', { class: 'meta' }, s.why)))),
    h('h2', {}, 'Ajastus'),
    h('ul', { class: 'card list' }, e.schedule.map((s) => h('li', {}, h('div', {}, h('b', {}, s.when), h('div', { class: 'meta' }, s.what))))),
  ];
}

function checkTable(items) {
  return h(
    'div',
    { class: 'card table-wrap' },
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Tila'), h('th', {}, 'Alue'), h('th', {}, 'Tarkistus'), h('th', {}, 'Tieto'))), h('tbody', {}, items.map((i) => h('tr', {}, h('td', {}, badge(i.status)), h('td', {}, i.area), h('td', {}, i.check), h('td', { class: 'meta' }, i.note)))))
  );
}

function viewChecks(c) {
  const k = c.checks || {};
  const out = [h('p', { class: 'meta' }, 'Koneelliset tarkistukset, agenttien oma tarkistuslista (laki, Metan käytännöt, SEO/GEO, Custobar) ja John Daltonin sivutarkastus.')];
  if (k.schedule && k.schedule.length) out.push(h('h2', {}, 'Aikataulu'), checkTable(k.schedule));
  for (const a of k.meta || []) out.push(h('h2', {}, `Meta: ${a.adId}`), checkTable(a.items));
  if (k.metaAi && k.metaAi.length) out.push(h('h2', {}, 'Meta: Zuckerbergin tarkistuslista'), checkTable(k.metaAi));
  if (k.email) out.push(h('h2', {}, 'Custobar-uutiskirje'), checkTable(k.email));
  if (k.emailAi && k.emailAi.length) out.push(h('h2', {}, 'Custobar: Stefun tarkistuslista'), checkTable(k.emailAi));
  // John Daltonin sivutarkastus samassa näkymässä mainosten ja kirjeen tarkistusten kanssa.
  out.push(h('h2', {}, 'Sivutarkastus (John Dalton)'), viewDalton(c));
  return out;
}

// ---------- reititys ----------

async function route() {
  try {
    config = config || (await api('/api/config'));
    const m = location.hash.match(/^#\/k\/([\w-]+)(?:\/(\w+))?/);
    if (m) await showCampaign(m[1], m[2]);
    else await showHome();
  } catch (ex) {
    clear();
    app.append(h('p', { class: 'error', role: 'alert' }, ex.message));
  }
}

window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  route();
});
route();
