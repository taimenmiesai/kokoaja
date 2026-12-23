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

/** Kirjautumissivulle niin, että kirjautumisen jälkeen palataan samaan näkymään. */
function toLogin() {
  location.href = '/kirjaudu?next=' + encodeURIComponent('/' + location.hash);
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 401) {
    toLogin();
    throw new Error('Kirjaudu sisään.');
  }
  if (!res.ok) throw new Error((body && body.error) || `Virhe ${res.status}`);
  return body;
}

const fileUrl = (id, name) => `/api/campaigns/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`;
const fmtTime = (s) =>
  s ? new Date(s).toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki', weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
// Ennen kanavavalintaa tehdyissä kampanjoissa olivat Meta ja uutiskirje.
const LEGACY_CHANNELS = ['facebook', 'instagram', 'uutiskirje'];
const channelsOf = (c) => (Array.isArray(c.channels) && c.channels.length ? c.channels : LEGACY_CHANNELS);
const channelLabel = (k) => ((config && config.channels.find((x) => x.key === k)) || { label: k }).label;
const scheduleText = (sc) => (sc ? `${fmtTime(sc.start)} – ${sc.end ? fmtTime(sc.end) : 'ei loppua'}` : '');
const fmtDate = (s) => (s ? new Date(s).toLocaleString('fi-FI', { dateStyle: 'short', timeStyle: 'short' }) : '');
// Postgresin JSONB ei säilytä avainten järjestystä, joten vaiheet näytetään kiinteässä järjestyksessä.
const STEP_ORDER = ['strategia', 'profiili', 'zuckerberg', 'larry', 'stefu', 'dalton', 'video'];
const FORMAT_LABEL = {
  facebook: 'Facebook 1200×628',
  facebook_square: 'Facebook 1080×1080',
  facebook_portrait: 'Facebook 1080×1350',
  facebook_story: 'Facebook Story 1080×1920',
  instagram: 'Instagram 1080×1350',
  instagram_square: 'Instagram 1080×1080',
  instagram_landscape: 'Instagram 1080×566',
  story: 'Story 1080×1920',
  display: 'Display 1200×628',
  display_square: 'Display 1200×1200',
  display_portrait: 'Display 960×1200',
  banner_300x250: 'Banneri 300×250',
  banner_336x280: 'Banneri 336×280',
  banner_728x90: 'Banneri 728×90',
  banner_300x600: 'Banneri 300×600',
  banner_160x600: 'Banneri 160×600',
  banner_320x50: 'Banneri 320×50',
  banner_970x250: 'Banneri 970×250',
};
/** Vaakakuvat näytetään omalla rivillään. */
const WIDE = new Set(['facebook', 'display', 'instagram_landscape', 'banner_728x90', 'banner_970x250', 'banner_320x50']);
/** Pienet bannerit näytetään omassa koossaan, ei venytettynä. */
const NATURAL = new Set(['banner_300x250', 'banner_336x280', 'banner_300x600', 'banner_160x600', 'banner_728x90', 'banner_320x50', 'banner_970x250']);
const STATUS = { draft: 'Luonnos', done: 'Valmis', running: 'Käynnissä', waiting: 'Odottaa Claudea', review: 'Odottaa hyväksyntääsi', stopped: 'Pysäytetty', pending: 'Odottaa', failed: 'Epäonnistui', skipped: 'Ohitettu', ok: 'OK', warn: 'Tarkista', bad: 'Korjaa' };
// Agenttirivillä näytetään työn kohde (myös vanhoissa kampanjoissa, joihin on tallennettu agentin nimi).
const STEP_TARGET = { zuckerberg: 'Meta', larry: 'Google', stefu: 'Uutiskirje', dalton: 'Kohdesivun tarkastus' };
const AGENT_NAME = { zuckerberg: 'Zuckerberg', larry: 'Larry', stefu: 'Stefu', dalton: 'John Dalton' };
/** i-pallero: lisäteksti aukeaa painamalla (ja näppäimistöllä). */
const infoTip = (text) => h('details', { class: 'why info' }, h('summary', { 'aria-label': 'Lisätietoa' }, 'i'), h('div', { class: 'why-pop' }, text));
const AGENT_ICON = { done: '✓', ok: '✓', failed: '!', skipped: '–', stopped: '■', review: '●', waiting: '…', pending: '○' };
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

async function showHome(draftRec = null) {
  clear();
  const hash = location.hash;
  config = config || (await api('/api/config'));
  // Luonnos (Monista luonnokseksi): lomake täytetään kopioiduilla syötteillä.
  const dv = draftRec && draftRec.draft ? draftRec.draft : null;
  const url = h('input', { id: 'url', name: 'url', autocomplete: 'off', placeholder: 'esim. yritys.fi tai Uittokalusto', required: true });
  // Brändilista: Driven brändikansiot ja brändit, joille kokoaja on jo tehnyt kampanjan.
  const brandPick = h('select', { id: 'brandPick', 'aria-label': 'Valitse olemassa oleva brändi', class: 'brand-pick', hidden: true }, h('option', { value: '' }, 'Valitse olemassa oleva brändi…'));
  // Tuotemainos: tuotesivun osoite ja valinnainen brändi (brändin määritykset ja logo).
  let kind = '';
  // Arvostelumainos: yrityksen vai tuotteen arvostelut.
  let reviewType = 'yritys';
  const light = () => kind === 'tuote' || kind === 'arvostelu';
  try {
    const k = localStorage.getItem('kokoaja.kind');
    kind = ['tuote', 'arvostelu'].includes(k) ? k : '';
    reviewType = localStorage.getItem('kokoaja.reviewType') === 'tuote' ? 'tuote' : 'yritys';
  } catch {
    // localStorage ei käytössä
  }
  if (dv) {
    kind = ['tuote', 'arvostelu'].includes(dv.kind) ? dv.kind : '';
    reviewType = dv.reviewType === 'tuote' ? 'tuote' : 'yritys';
  }
  const productBrand = h('input', { id: 'productBrand', name: 'productBrand', autocomplete: 'off', maxlength: '80', placeholder: 'esim. Happy Angler' });
  // Logon ja brändin määritysten nimi: tuotemainoksessa brändikenttä, muuten osoitekenttä.
  const brandTarget = () => (light() && productBrand.value.trim()) || url.value.trim();
  brandPick.addEventListener('change', () => {
    if (!brandPick.value) return;
    if (light()) {
      productBrand.value = brandPick.value;
      productBrand.dispatchEvent(new Event('input'));
    } else {
      url.value = brandPick.value;
      url.dispatchEvent(new Event('input'));
    }
    brandPick.value = '';
  });
  const loadBrands = () =>
    api('/api/brands')
    .then(({ brands }) => {
      if (!brands.length) return;
      const drv = brands.filter((b) => b.drive);
      const rest = brands.filter((b) => !b.drive);
      const opt = (b) => h('option', { value: b.name }, b.name + (b.campaigns ? ` (${b.campaigns} kampanja${b.campaigns > 1 ? 'a' : ''})` : ''));
      if (drv.length) brandPick.append(h('optgroup', { label: 'Brändikansiot Drivessa' }, drv.map(opt)));
      if (rest.length) brandPick.append(h('optgroup', { label: 'Aiemmista kampanjoista' }, rest.map(opt)));
      const pre = new URLSearchParams(location.hash.split('?')[1] || '').get('brandi');
      if (pre && !url.value) {
        url.value = pre;
        url.dispatchEvent(new Event('input'));
      }
      brandPick.hidden = false;
    })
    .catch(() => {});
  const landing = h('input', { id: 'landingUrl', name: 'landingUrl', type: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'https://yritys.fi/kampanja', list: 'landingPages' });
  // Brändin tallennetut kohdesivut (Asetukset → Brändit → Muokkaa) ehdotuksina.
  const landingList = h('datalist', { id: 'landingPages' });
  const landingInfo = h('p', { class: 'hint', hidden: true });
  let pagesTimer = null;
  const lookupPages = () => {
    clearTimeout(pagesTimer);
    pagesTimer = setTimeout(async () => {
      const target = url.value.trim();
      let pages = [];
      if (target.length >= 2) pages = ((await api('/api/brand-settings?lite=1&name=' + encodeURIComponent(target)).catch(() => null)) || {}).saved?.landingPages || [];
      if (url.value.trim() !== target) return;
      landingList.replaceChildren(...pages.map((p) => h('option', { value: p.url }, p.name)));
      landingInfo.hidden = !pages.length;
      landingInfo.textContent = pages.length ? `Brändin kohdesivut: ${pages.map((p) => p.name).join(', ')}. Valitse kentästä tai kirjoita oma.` : '';
    }, 500);
  };
  // Google Drive: yhteyden tila ja kuvien lataus
  const drive = config.drive ? await api('/api/drive/status').catch(() => ({ configured: true, connected: false })) : { configured: false, connected: false };
  const files = h('input', { id: 'uploads', name: 'uploads', type: 'file', accept: 'image/*', multiple: true, disabled: !drive.connected });
  const filesInfo = h('p', { class: 'hint' });
  const isUrl = (v) => /^[a-z][a-z0-9+.-]*:\/\//i.test(v) || (/\.[a-z]{2,}(\/|$|:)/i.test(v) && !/\s/.test(v));
  const folderName = () => {
    const v = url.value.trim();
    let b = v;
    if (isUrl(v)) {
      try {
        const host = new URL(/^[a-z]+:\/\//i.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, '');
        b = host.split('.').slice(0, -1).join('.') || host;
        b = b.charAt(0).toUpperCase() + b.slice(1);
      } catch {
        b = '';
      }
    }
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(new Date());
    return `Kokoaja/${b || 'Brändi'} - ${theme.value.trim() || 'kampanja'} - ${day}`;
  };
  const syncFiles = () => {
    const n = files.files ? files.files.length : 0;
    if (!drive.connected) {
      filesInfo.replaceChildren(
        drive.configured
          ? h('span', {}, 'Kuvien lataus vaatii Google Drive -yhteyden. ', h('a', { href: '/oauth/google/start' }, 'Yhdistä Google Drive'), '.')
          : 'Kuvien lataus ei ole käytössä: palvelimelta puuttuu GOOGLE_CLIENT_ID tai GOOGLE_CLIENT_SECRET.'
      );
      return;
    }
    filesInfo.textContent = n ? `${n} kuvaa tallennetaan kansioon ${folderName()}. Ladatut kuvat käytetään mainoksissa ensimmäisinä.` : 'Kuvat tallennetaan Driveen kansioon Kokoaja/‹brändi - kampanja - päivämäärä›. Kansio luodaan, jos sitä ei ole.';
  };
  syncFiles();
  // Logo: tallennetaan brändikansioon (tai Kokoaja/Logot) ja muistetaan saman brändin seuraavissa kampanjoissa.
  // Kaksi versiota: logo vaaleille taustoille (tumma tai värillinen) ja valkoinen logo tummille taustoille.
  const LOGO_TYPES = ['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'];
  const logoField = (id, key, savedText) => {
    const input = h('input', { id, name: id, type: 'file', accept: LOGO_TYPES.join(','), disabled: !drive.connected });
    const info = h('p', { class: 'hint' });
    return { input, info, key, savedText };
  };
  const logoMain = logoField('logo', 'logo', 'logoa');
  const logoDark = logoField('logoDark', 'logoOnDark', 'valkoista logoa');
  let savedLogo = null; // { brand, logo, logoOnDark }
  let logoTimer = null;
  const syncLogo = () => {
    for (const f of [logoMain, logoDark]) {
      if (!drive.connected) {
        f.info.replaceChildren(drive.configured ? h('span', {}, 'Logon lataus vaatii Google Drive -yhteyden. ', h('a', { href: '/oauth/google/start' }, 'Yhdistä Google Drive'), '.') : 'Logon lataus ei ole käytössä: palvelimelta puuttuu GOOGLE_CLIENT_ID tai GOOGLE_CLIENT_SECRET.');
        continue;
      }
      const file = f.input.files && f.input.files[0];
      const saved = savedLogo && savedLogo[f.key];
      const parts = [];
      if (file) {
        parts.push('Tallennetaan Driveen brändin kansioon, ja sitä käytetään myös brändin seuraavissa kampanjoissa.');
        if (file.type === 'image/jpeg') parts.push(h('b', {}, ' JPG-kuvassa ei ole läpinäkyvyyttä, joten logon tausta näkyy mainoksissa.'));
      } else if (saved) {
        parts.push(h('span', { class: 'saved-logo' + (f === logoDark ? ' on-dark' : '') }, h('img', { src: saved.url, alt: 'Tallennettu logo', class: 'profile-logo' })), ` Käytetään brändin ${savedLogo.brand} tallennettua ${f.savedText} (${saved.folder}). Lataa uusi, jos haluat vaihtaa sen.`);
      }
      f.info.replaceChildren(...parts);
    }
  };
  const lookupLogo = () => {
    clearTimeout(logoTimer);
    if (!drive.connected) return;
    logoTimer = setTimeout(async () => {
      const target = brandTarget();
      if (target.length < 2) {
        savedLogo = null;
        return syncLogo();
      }
      try {
        const r = await api('/api/drive/logo?target=' + encodeURIComponent(target));
        if (brandTarget() === target) savedLogo = r;
      } catch {
        savedLogo = null;
      }
      syncLogo();
    }, 600);
  };
  syncLogo();
  const params = new URLSearchParams((location.hash.split('?')[1] || ''));
  const driveNote =
    params.get('drive') === 'ok'
      ? h('p', { class: 'note' }, 'Google Drive yhdistetty.')
      : params.get('drive') === 'virhe'
        ? h('p', { class: 'error', role: 'alert' }, params.get('viesti') || 'Google Driven yhdistäminen epäonnistui.')
        : null;
  const driveRow = !drive.configured
    ? h('p', { class: 'hint' }, 'Google Drive ei ole käytössä (GOOGLE_CLIENT_ID puuttuu), joten brändin nimellä tehtävät kampanjat ja kuvien lataus eivät toimi.')
    : drive.connected
      ? h('p', { class: 'hint' }, `Google Drive yhdistetty${drive.email ? ` (${drive.email})` : ''}. `, h('a', { href: '/oauth/google/start' }, 'Yhdistä uudelleen'))
      : h('p', {}, h('a', { class: 'button', href: '/oauth/google/start' }, 'Yhdistä Google Drive'), h('span', { class: 'hint' }, ' Tarvitaan brändin nimellä tehtäviin kampanjoihin ja kuvien lataukseen.'));
  const theme = h('input', { id: 'theme', name: 'theme', maxlength: '200', placeholder: 'esim. joulun lahjaideat' });
  // Kuvapankki: lomake muistaa edellisen arvon tässä selaimessa.
  const bank = h('input', { id: 'imageBank', name: 'imageBank', type: 'url', inputmode: 'url', placeholder: 'https://drive.google.com/drive/folders/…', autocomplete: 'off' });
  try {
    bank.value = localStorage.getItem('kokoaja.imageBank') || '';
  } catch {
    // localStorage ei käytössä
  }
  if (dv) bank.value = dv.imageBank || '';
  const goal = h('select', { id: 'goal', name: 'goal' }, config.goals.map((g) => h('option', { value: g.key }, g.label)));
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'primary', type: 'submit' }, 'Luo kampanja');
  const saveBtn = h('button', { type: 'button' }, 'Tallenna luonnos');
  const delBtn = h('button', { type: 'button', class: 'danger' }, 'Poista luonnos');
  const saveInfo = h('span', { class: 'hint', role: 'status' });
  const src = draftRec && draftRec.draftOf;
  const draftNote = dv
    ? h(
        'div',
        { class: 'note' },
        h('p', { style: 'margin:0' }, 'Kopio kampanjasta ', src && src.id ? h('a', { href: `#/k/${src.id}` }, src.title || 'alkuperäinen') : 'alkuperäinen', '. Muokkaa valintoja ja paina Käynnistä, kun olet valmis. Ajo ei käynnisty ennen sitä, ja Tallenna luonnos säilyttää muutokset myöhempää varten.'),
        dv.prefill && (dv.prefill.product || dv.prefill.reviews || dv.prefill.excludeImages)
          ? h('p', { class: 'hint', style: 'margin:6px 0 0' }, dv.prefill.reviews ? 'Arvostelujen valinnat, lainaukset ja kuvat ovat valmiina tarkistusvaiheessa, jos arvostelut löytyvät yhä sivulta.' : dv.prefill.product ? 'Oma teksti, tähdet, tuotekuva ja taustakuva ovat valmiina tarkistusvaiheessa. Nimi ja hinnat luetaan sivulta uudelleen.' : 'Sivuprofiilissa poistetut kuvat ovat valmiiksi pois valituista.')
          : null
      )
    : null;
  const keepBox = h('input', { type: 'checkbox', id: 'keepUploads', checked: Boolean(dv && dv.uploadFolder) });
  const keepWrap = dv && dv.uploadFolder ? h('label', { class: 'check', for: 'keepUploads' }, keepBox, `Käytä alkuperäisen kampanjan ladattuja kuvia (${dv.uploadFolder.path || 'Drive-kansio'}). Uudet ladattavat kuvat lisätään samaan kansioon.`) : null;
  const chBoxes = config.channels.map((ch) => h('input', { type: 'checkbox', id: `ch-${ch.key}`, name: 'channels', value: ch.key, checked: true }));
  const d = config.scheduleDefaults;
  const start = h('input', { type: 'datetime-local', id: 'start', name: 'start', value: d.start, required: true });
  const end = h('input', { type: 'datetime-local', id: 'end', name: 'end', value: d.end });
  const send = h('input', { type: 'datetime-local', id: 'send', name: 'send', value: d.emailSendAt });
  const sendWrap = h('div', {}, h('label', { for: 'send' }, 'Uutiskirje lähtee'), send);
  const checked = (key) => chBoxes.some((b) => b.value === key && b.checked);
  const box = (name, value, on, extra = {}) => h('input', { type: 'checkbox', id: `${name}-${value.replace(':', 'x')}`, name, value, checked: on, ...extra });
  const checkLabel = (input, text) => h('label', { class: 'check', for: input.id }, input, text);

  // Uutiskirjepohjat
  const tplBoxes = config.templates.map((t) => box('tpl', t.key, t.key === 'custobar'));
  const tplSet = h('fieldset', { class: 'checks' }, h('legend', {}, 'Uutiskirjepohja ', h('span', { class: 'hint' }, '(molemmat voi valita)')), tplBoxes.map((b, i) => checkLabel(b, config.templates[i].label)));

  // Kuvakoot kanavittain
  const sizeBoxes = config.imageSizes.map((sz) => box('size', sz.key, sz.on));
  const sizeGroups = config.channels
    .filter((ch) => config.imageSizes.some((sz) => sz.channel === ch.key))
    .map((ch) => ({
      key: ch.key,
      el: h('div', { class: 'size-group' }, h('span', { class: 'size-ch' }, ch.label), h('div', { class: 'size-opts' }, config.imageSizes.map((sz, i) => (sz.channel === ch.key ? checkLabel(sizeBoxes[i], sz.label) : null)))),
    }));
  // Valitse kaikki: koskee näkyvien kanavien kokoja.
  const sizeAll = h('input', { type: 'checkbox', id: 'size-all' });
  const visibleSizes = () => sizeBoxes.filter((b) => !b.closest('.size-group').hidden);
  const syncSizeAll = () => {
    const v = visibleSizes();
    const n = v.filter((b) => b.checked).length;
    sizeAll.checked = v.length > 0 && n === v.length;
    sizeAll.indeterminate = n > 0 && n < v.length;
  };
  sizeAll.addEventListener('change', () => {
    for (const b of visibleSizes()) b.checked = sizeAll.checked;
    syncSizeAll();
  });
  const sizeSet = h(
    'fieldset',
    {},
    h('legend', {}, 'Kuvakoot ', h('span', { class: 'hint' }, '(valinnainen: kanavalle, jolle ei valita kokoja, tehdään vain tekstit)')),
    h('div', { class: 'size-all' }, checkLabel(sizeAll, 'Valitse kaikki')),
    sizeGroups.map((g) => g.el)
  );

  // Kampanjan tyyppi: tavallinen kampanja tai tuotemainos.
  const kindRadios = [['', 'Kampanja'], ['tuote', 'Tuotemainos'], ['arvostelu', 'Arvostelumainos']].map(([value, label]) => {
    const input = h('input', { type: 'radio', name: 'kind', id: `kind-${value || 'kampanja'}`, value, checked: kind === value });
    const desc = { '': 'Runko, Meta- ja Google-mainokset sekä uutiskirje', tuote: 'Mainokset yhdestä tuotteesta tuotesivun tiedoilla', arvostelu: 'Mainokset asiakkaiden 4–5 tähden arvosteluista' }[value];
    return { input, label: h('label', { class: 'check kindcard', for: input.id }, input, h('span', {}, h('b', {}, label), h('span', { class: 'hint' }, desc))) };
  });
  const kindSet = h('fieldset', { class: 'kindcards' }, h('legend', {}, 'Mitä tehdään?'), kindRadios.map((k) => k.label));
  const typeRadios = [['yritys', 'Yritysarvostelu'], ['tuote', 'Tuotearvostelu']].map(([value, label]) => {
    const input = h('input', { type: 'radio', name: 'reviewType', id: `rt-${value}`, value, checked: reviewType === value });
    return { input, label: h('label', { class: 'check', for: input.id }, input, label) };
  });
  const typeSet = h('fieldset', { class: 'checks' }, h('legend', {}, 'Mitkä arvostelut?'), typeRadios.map((k) => k.label));
  const urlLabel = h('label', { for: 'url' });
  const kindHint = h('p', { class: 'hint' });
  const productBrandWrap = h(
    'div',
    {},
    h('div', { class: 'labelrow' }, h('label', { for: 'productBrand' }, 'Brändi ', h('span', { class: 'hint' }, '(valinnainen)')), infoTip('Brändin määritykset (värit, lauseet, kielletyt sanat) ja tallennettu logo haetaan tällä nimellä. Tyhjänä käytetään osoitteen verkkotunnusta.')),
    productBrand
  );
  // Tuotemainoksen oletuskoot: Meta neliö, pysty ja story sekä Display 300×250, 728×90 ja 300×600.
  const PRODUCT_SIZES = ['facebook_square', 'facebook_portrait', 'facebook_story', 'instagram_square', 'instagram', 'story', 'banner_300x250', 'banner_728x90', 'banner_300x600'];
  const hideInProduct = [];
  const kindButton = () => (dv ? 'Käynnistä ' : 'Luo ') + (kind === 'arvostelu' ? 'arvostelumainos' : kind === 'tuote' ? 'tuotemainos' : 'kampanja');
  const applyKind = (first = false) => {
    const product = light();
    const shopReviews = kind === 'arvostelu' && reviewType === 'yritys';
    typeSet.hidden = kind !== 'arvostelu';
    urlLabel.textContent = shopReviews ? 'Verkkokaupan osoite' : product ? 'Tuotesivun osoite' : 'Sivuston osoite tai brändin nimi';
    url.placeholder = shopReviews ? 'esim. https://kauppa.fi' : product ? 'esim. https://kauppa.fi/products/tuote' : 'esim. yritys.fi tai Uittokalusto';
    kindHint.textContent = kind === 'arvostelu'
      ? `Sivulta haetaan ${shopReviews ? 'yrityksen' : 'tuotteen'} 4–5 tähden arvostelut (Judge.me tai sivun arvostelutiedot). Valitset 1–3 arvostelua ja tarkistat lainaukset, ja jokaisesta tulee oma mainosversio. Lainaukset ovat sanatarkkoja, ja alle tulee arvostelijan nimimerkki. Mitään ei julkaista.`
      : kind === 'tuote'
      ? 'Tuotesivulta haetaan tuotteen nimi, hinnat (myös alennus), arvostelutähdet ja kuvat. Tarkistat ja korjaat ne ennen kuvien tekoa, ja voit lisätä taustakuvan ja oman tekstin. Mitään ei julkaista.'
      : 'Syötä sivuston osoite tai brändin nimi. Brändin nimellä kampanja tehdään Driveen tallennetuista brändin tiedoista (Brändin rakennuspalikat, raportit, logo ja kuvat). Agentit tekevät kampanjarakenteen, Meta- ja Google-mainokset, ja uutiskirjeen sivuston omalla ilmeellä. Mitään ei julkaista.';
    productBrandWrap.hidden = !product;
    for (const el of hideInProduct) el.hidden = product;
    const news = chBoxes.find((b) => b.value === 'uutiskirje');
    if (news) {
      if (product) news.checked = false;
      else if (!first) news.checked = true;
    }
    if (!first || (product && !dv)) for (const [i, sz] of config.imageSizes.entries()) sizeBoxes[i].checked = product ? PRODUCT_SIZES.includes(sz.key) : sz.on;
    btn.textContent = kindButton();
    sync();
  };
  for (const t of typeRadios) {
    t.input.addEventListener('change', () => {
      reviewType = t.input.value;
      try {
        localStorage.setItem('kokoaja.reviewType', reviewType);
      } catch {
        // localStorage ei käytössä
      }
      applyKind();
    });
  }
  for (const k of kindRadios) {
    k.input.addEventListener('change', () => {
      kind = k.input.value;
      try {
        localStorage.setItem('kokoaja.kind', kind);
      } catch {
        // localStorage ei käytössä
      }
      err.hidden = true;
      applyKind();
    });
  }

  const sync = () => {
    const news = checked('uutiskirje');
    sendWrap.hidden = !news;
    tplSet.hidden = !news;
    for (const g of sizeGroups) g.el.hidden = !checked(g.key);
    sizeSet.hidden = sizeGroups.every((g) => g.el.hidden);
  };
  for (const b of chBoxes) b.addEventListener('change', sync);
  sync();
  // Kun alku muuttuu, kirjeen oletuslähetys seuraa sitä, ellei sitä ole muutettu käsin.
  let sendTouched = false;
  send.addEventListener('input', () => (sendTouched = true));
  start.addEventListener('input', () => {
    if (!sendTouched) send.value = start.value;
  });
  for (const el of [...chBoxes, ...tplBoxes, ...sizeBoxes, start, end, send]) el.addEventListener('input', () => (err.hidden = true));
  const themeWrap = h('div', {}, h('label', { for: 'theme' }, 'Teema ', h('span', { class: 'hint' }, '(valinnainen)')), theme);
  const goalWrap = h('div', {}, h('label', { for: 'goal' }, 'Tavoite'), goal);
  const bankHint = h('p', { class: 'hint' });
  const uploadsWrap = h('div', {}, h('label', { for: 'uploads' }, 'Lataa kuvia ', h('span', { class: 'hint' }, '(valinnainen, enintään 15 kuvaa, 20 Mt/kuva)')), files, filesInfo);
  const landingWrap = h(
    'div',
    {},
    h('label', { for: 'landingUrl' }, 'Kohdelinkki ', h('span', { class: 'hint' }, '(valinnainen)')),
    landing,
    landingList,
    landingInfo,
    h('p', { class: 'hint' }, 'Sivu, jolle kaikki mainokset ja uutiskirjeen pääpainike ohjaavat. Tyhjänä agentit valitsevat kohdesivut sivustolta. Brändin nimellä tehdyssä kampanjassa käytetään muuten brändin tiedoissa olevaa sivustoa.')
  );
  const newsLabel = chBoxes.findIndex((b) => b.value === 'uutiskirje');
  const chLabels = config.channels.map((ch, i) => h('label', { class: 'check pill', for: `ch-${ch.key}` }, chBoxes[i], ch.label));
  hideInProduct.push(themeWrap, goalWrap, uploadsWrap, landingWrap);
  if (keepWrap) hideInProduct.push(keepWrap);
  if (newsLabel >= 0) hideInProduct.push(chLabels[newsLabel]);
  const syncBankHint = () => {
    bankHint.textContent =
      light()
        ? 'Tuote- ja arvostelumainoksessa kuvapankin kuvat ovat valittavina taustakuviksi tarkistusvaiheessa. Kansio pitää jakaa "Kaikki, joilla on linkki" -oikeudella.'
        : 'Jos annat kansion, mainosten kuvat haetaan siitä eikä sivustolta. Kuvat valitaan teeman mukaan alikansioiden ja tiedostojen nimistä. Kansio pitää jakaa "Kaikki, joilla on linkki" -oikeudella.';
  };
  const more = (title, hint, ...kids) => h('details', { class: 'more' }, h('summary', {}, title, hint ? h('span', { class: 'hint' }, ' ' + hint) : null), h('div', { class: 'stack more-in' }, kids));
  const moreImages = more(
    'Kuvat ja logot',
    'kuvapankki, logot ja omat kuvat',
    h(
      'div',
      {},
      h('label', { for: 'imageBank' }, 'Kuvapankin osoite ', h('span', { class: 'hint' }, '(valinnainen, Google Drive -kansio)')),
      bank,
      bankHint
    ),
    h('div', {}, h('label', { for: 'logo' }, 'Lataa logo vaalealle taustalle ', h('span', { class: 'hint' }, '(valinnainen, tumma tai värillinen logo)')), logoMain.input, h('p', { class: 'hint' }, 'Suositeltu muoto: läpinäkyvä PNG (ei taustaa).'), logoMain.info),
    h('div', {}, h('label', { for: 'logoDark' }, 'Lataa logo tummalle taustalle ', h('span', { class: 'hint' }, '(valinnainen, valkoinen logo)')), logoDark.input, h('p', { class: 'hint' }, 'Suositeltu muoto: läpinäkyvä PNG (ei taustaa). Käytetään tummilla pinnoilla; ilman sitä logon taakse tulee tarvittaessa vaalea laatta.'), logoDark.info),
    uploadsWrap,
    keepWrap,
    driveRow
  );
  const moreLanding = more('Kohdelinkki', 'oletuksena agentit valitsevat', landingWrap);
  const moreSizes = more('Kuvakoot ja uutiskirjepohja', null, sizeSet, tplSet);
  const mores = [moreImages, moreLanding, moreSizes];
  // Lisäasetus piiloon, jos kaikki sen kentät on piilotettu (esim. tuotemainoksessa).
  const syncMore = () => {
    syncSizeAll();
    for (const d of mores) d.hidden = [...d.lastElementChild.children].every((el) => el.hidden);
  };
  const recent = h('ul', { class: 'recent' }, h('li', { class: 'meta' }, 'Haetaan…'));
  const form = h(
    'form',
    { class: 'stack homeform' },
    h('div', { class: 'pagehead' }, h('h1', {}, dv ? 'Luonnos' : 'Uusi kampanja'), h('p', { class: 'meta' }, 'Syötä osoite tai brändi, valitse kanavat ja käynnistä agentit. Mitään ei julkaista.')),
    draftNote,
    driveNote,
    h('section', { class: 'card' }, kindSet),
    h(
      'section',
      { class: 'card stack' },
      h('h2', { class: 'sec' }, 'Perustiedot'),
      typeSet,
      kindHint,
      h(
        'div',
        { class: 'row', style: 'align-items:start' },
        h('div', {}, urlLabel, url, brandPick),
        productBrandWrap,
        themeWrap,
        goalWrap
      ),
      h('fieldset', { class: 'checks pills' }, h('legend', {}, 'Kanavat'), chLabels),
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
      )
    ),
    h('section', { class: 'card mores' }, h('h2', { class: 'sec' }, 'Lisäasetukset ', h('span', { class: 'hint' }, '(valinnaisia)')), mores),
    config.claudeMode === 'queue'
      ? h('p', { class: 'note' }, 'Tekstit kirjoittaa Claude-ajo, joka käynnistyy uudesta kampanjasta sekä rungon ja sivuprofiilin hyväksynnöistä. Kampanja valmistuu, kun Claude-ajo on kirjoittanut tekstit.')
      : null,
    !config.dalton ? h('p', { class: 'note' }, 'Sivutarkastajaa ei ole kytketty (DALTON_URL). Kampanjat tehdään ilman sivutarkastusta.') : null,
    err,
    h('div', { class: 'actions submitbar' }, btn, dv ? [saveBtn, delBtn, saveInfo] : null)
  );
  form.addEventListener('change', syncMore);
  for (const k of kindRadios) k.input.addEventListener('change', syncBankHint);
  syncBankHint();
  if (dv) {
    url.value = dv.url || '';
    productBrand.value = dv.brand || '';
    theme.value = dv.theme || '';
    if (config.goals.some((g) => g.key === dv.goal)) goal.value = dv.goal;
    landing.value = dv.landingUrl || '';
    const has = (list, v) => Array.isArray(list) && list.includes(v);
    for (const b of chBoxes) b.checked = has(dv.channels, b.value);
    for (const b of tplBoxes) b.checked = has(dv.templates, b.value);
    for (const b of sizeBoxes) b.checked = has(dv.sizes, b.value);
    if (dv.start) start.value = dv.start;
    end.value = dv.end || '';
    if (dv.emailSendAt) send.value = dv.emailSendAt;
    sendTouched = true;
  }
  applyKind(true);
  url.addEventListener('input', () => ((err.hidden = true), syncFiles(), lookupLogo(), lookupPages()));
  productBrand.addEventListener('input', () => ((err.hidden = true), lookupLogo()));
  loadBrands();
  for (const f of [logoMain, logoDark]) f.input.addEventListener('change', () => ((err.hidden = true), syncLogo()));
  theme.addEventListener('input', syncFiles);
  files.addEventListener('change', () => ((err.hidden = true), syncFiles()));
  landing.addEventListener('input', () => (err.hidden = true));
  bank.addEventListener('input', () => (err.hidden = true));
  /** Lomakkeen valinnat rajapinnan muodossa (ilman ladattavia tiedostoja). */
  const collect = () => {
    const payload = { url: url.value, landingUrl: landing.value.trim(), theme: theme.value, goal: goal.value, channels: chBoxes.filter((b) => b.checked).map((b) => b.value), start: start.value, end: end.value, imageBank: bank.value.trim() };
    if (light()) Object.assign(payload, { kind, brand: productBrand.value.trim(), landingUrl: '', theme: '', goal: 'myynti' });
    if (kind === 'arvostelu') payload.reviewType = reviewType;
    payload.emailSendAt = send.value;
    payload.templates = tplBoxes.filter((b) => b.checked).map((b) => b.value);
    payload.sizes = sizeBoxes.filter((b) => b.checked).map((b) => b.value);
    if (dv && dv.uploadFolder && keepBox.checked && !light()) payload.uploadFolder = dv.uploadFolder.id;
    return payload;
  };
  if (dv) {
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      err.hidden = true;
      try {
        await api(`/api/campaigns/${encodeURIComponent(draftRec.id)}/draft`, { method: 'PUT', body: JSON.stringify(collect()) });
        saveInfo.textContent = `Tallennettu ${new Date().toLocaleTimeString('fi-FI', { hour: 'numeric', minute: '2-digit' })}.`;
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
      saveBtn.disabled = false;
    });
    delBtn.addEventListener('click', async () => {
      if (!delBtn.dataset.sure) {
        delBtn.dataset.sure = '1';
        delBtn.textContent = 'Vahvista: poista luonnos';
        return;
      }
      delBtn.disabled = true;
      try {
        await api(`/api/campaigns/${encodeURIComponent(draftRec.id)}`, { method: 'DELETE' });
        sessionStorage.setItem('kokoaja.flash', 'Luonnos poistettu.');
        location.hash = '#/kampanjat';
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
        delBtn.disabled = false;
      }
    });
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const channels = chBoxes.filter((b) => b.checked).map((b) => b.value);
    if (!channels.length) {
      err.textContent = 'Valitse vähintään yksi kanava.';
      err.hidden = false;
      chBoxes[0].focus();
      return;
    }
    const chosen = files.files ? [...files.files] : [];
    if (chosen.length > 15) {
      err.textContent = 'Valitse enintään 15 kuvaa.';
      err.hidden = false;
      return;
    }
    const big = chosen.find((f) => f.size > 20 * 1024 * 1024);
    if (big) {
      err.textContent = `Kuva ${big.name} on liian suuri (enintään 20 Mt).`;
      err.hidden = false;
      return;
    }
    const logos = [[logoMain, ''], [logoDark, 'tumma']].map(([f, versio]) => [f, versio, f.input.files && f.input.files[0]]).filter(([, , file]) => file);
    for (const [, , file] of logos) {
      if (!LOGO_TYPES.includes(file.type)) {
        err.textContent = 'Logon pitää olla PNG, SVG, JPG tai WebP. Suositus: läpinäkyvä PNG.';
        err.hidden = false;
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        err.textContent = 'Logo on liian suuri (enintään 20 Mt).';
        err.hidden = false;
        return;
      }
    }
    btn.disabled = true;
    btn.textContent = 'Käynnistetään…';
    try {
      for (const [f, versio, file] of logos) {
        btn.textContent = 'Tallennetaan logo…';
        const r = await fetch('/api/drive/logo?target=' + encodeURIComponent(brandTarget()) + (versio ? '&versio=' + versio : ''), { method: 'POST', headers: { 'content-type': file.type }, body: file });
        if (r.status === 401) toLogin();
        if (!r.ok) throw new Error(`Logo: ${((await r.json().catch(() => null)) || {}).error || 'lataus epäonnistui'}`);
        f.input.value = '';
      }
      const payload = collect();
      if (dv) payload.draftId = draftRec.id;
      if (chosen.length && !light()) {
        btn.textContent = 'Luodaan kansio…';
        // Luonnoksessa uudet kuvat lisätään kopioituun kansioon, jos se on käytössä.
        const folder = payload.uploadFolder ? { id: payload.uploadFolder } : await api('/api/drive/folders', { method: 'POST', body: JSON.stringify({ target: url.value, theme: theme.value }) });
        for (const [i, f] of chosen.entries()) {
          btn.textContent = `Ladataan kuvia ${i + 1}/${chosen.length}…`;
          const r = await fetch(`/api/drive/folders/${encodeURIComponent(folder.id)}/files?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': f.type || 'image/jpeg' }, body: f });
          if (r.status === 401) toLogin();
          if (!r.ok) throw new Error(`${f.name}: ${((await r.json().catch(() => null)) || {}).error || 'lataus epäonnistui'}`);
        }
        payload.uploadFolder = folder.id;
        files.value = '';
        btn.textContent = 'Käynnistetään…';
      }
      try {
        localStorage.setItem('kokoaja.imageBank', payload.imageBank);
      } catch {
        // localStorage ei käytössä
      }
      if (!channels.includes('uutiskirje')) {
        delete payload.emailSendAt;
        delete payload.templates;
      }
      const r = await api('/api/campaigns', { method: 'POST', body: JSON.stringify(payload) });
      location.hash = `#/k/${r.id}`;
    } catch (ex) {
        err.textContent = ex.message;
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = kindButton();
    }
  });

  syncMore();
  // Virheen tai Driven kentän tullessa näkyviin avataan sen lisäasetus.
  for (const d of mores) if (d.querySelector('.error:not([hidden]):not(:empty)')) d.open = true;
  // Käyttäjä ehti vaihtaa sivua latauksen aikana.
  if (location.hash !== hash) return;
  app.append(h('div', { class: 'home' }, form, h('aside', { class: 'home-side' }, h('div', { class: 'card' }, h('h2', { class: 'sec' }, 'Viimeisimmät'), recent, h('a', { href: '#/kampanjat', class: 'more-link' }, 'Kaikki kampanjat →')))));
  loadCampaigns()
    .then((list) => {
      const latest = list.filter((c) => !c.archived).slice(0, 6);
      const n = list.filter((c) => !c.archived && c.status === 'review').length;
      if (n && !dv) form.querySelector('.pagehead').after(h('div', { class: 'huomio huomiorivi' }, h('p', {}, h('b', {}, `${n} kampanja${n === 1 ? '' : 'a'} odottaa hyväksyntääsi`)), h('a', { class: 'button', href: '#/kampanjat' }, 'Avaa kampanjat')));
      recent.replaceChildren(
        ...(latest.length
          ? latest.map((c) => h('li', {}, h('a', { href: `#/k/${c.id}` }, campaignTitle(c)), h('span', { class: 'meta' }, brandOf(c), ' · ', new Date(c.createdAt).toLocaleDateString('fi-FI')), badge(c.status)))
          : [h('li', { class: 'meta' }, 'Ei vielä kampanjoita.')])
      );
    })
    .catch(() => recent.replaceChildren(h('li', { class: 'meta' }, 'Kampanjoita ei saatu haettua.')));
  if (dv) {
    syncFiles();
    lookupLogo();
    lookupPages();
  } else url.focus();
}


// ---------- kampanja ----------

/**
 * Tallenna Driveen: koko paketti (Meta, Google Ads ja Display, Uutiskirje, Tekstit) kampanjan
 * Drive-kansioon. Edistyminen näytetään painikkeessa, lopuksi linkki kansioon.
 */
function driveSave(c) {
  const btn = h('button', { type: 'button', class: 'primary', title: 'Tallentaa kaikki kokoajan tekemät kuvat, uutiskirjeet ja tekstit kampanjan kansioon Google Driveen. Uusi tallennus korvaa saman nimiset tiedostot.' }, 'Tallenna Driveen');
  const info = h('p', { class: 'meta drive-info', role: 'status' });
  const label = 'Tallenna Driveen';
  const showSaved = (r) => {
    info.className = 'meta drive-info';
    info.replaceChildren(
      'Tallennettu Driveen ',
      new Date(r.savedAt).toLocaleString('fi-FI', { dateStyle: 'short', timeStyle: 'short' }),
      ': ',
      h('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.path || r.name),
      r.missing && r.missing.length ? ` (${r.missing.length} tiedostoa puuttui kokoajasta)` : ''
    );
  };
  const fail = (msg) => {
    btn.disabled = false;
    btn.textContent = label;
    info.className = 'error drive-info';
    info.textContent = msg;
  };
  const poll = async () => {
    let j;
    try {
      j = await api(`/api/campaigns/${encodeURIComponent(c.id)}/drive`);
    } catch (ex) {
      return fail(ex.message);
    }
    if (j.status === 'running') {
      btn.disabled = true;
      btn.textContent = j.total ? `Tallennetaan ${j.done}/${j.total}…` : 'Tallennetaan…';
      setTimeout(poll, 1500);
      return;
    }
    btn.disabled = false;
    btn.textContent = label;
    if (j.status === 'error') return fail(j.error || 'Tallennus Driveen epäonnistui.');
    if (j.result) showSaved(j.result);
  };
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Tallennetaan…';
    info.className = 'meta drive-info';
    info.textContent = '';
    try {
      await api(`/api/campaigns/${encodeURIComponent(c.id)}/drive`, { method: 'POST' });
      poll();
    } catch (ex) {
      fail(ex.message);
    }
  });
  if (c.driveExport) showSaved(c.driveExport);
  poll();
  return { btn, info };
}

/** Monista luonnokseksi: kampanjan syötteet uudeksi luonnokseksi, joka avataan muokattavaksi. */
async function duplicateCampaign(id, btn, errEl) {
  btn.disabled = true;
  if (errEl) errEl.hidden = true;
  try {
    const r = await api(`/api/campaigns/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
    location.hash = `#/k/${r.id}`;
  } catch (ex) {
    btn.disabled = false;
    if (errEl) {
      errEl.textContent = ex.message;
      errEl.hidden = false;
    }
  }
}

async function showCampaign(id, tab) {
  clearTimeout(pollTimer);
  let c;
  try {
    c = await api(`/api/campaigns/${encodeURIComponent(id)}`);
  } catch (ex) {
    clear();
    app.append(h('p', { class: 'error' }, ex.message), h('a', { href: '#/kampanjat' }, 'Takaisin kampanjoihin'));
    return;
  }
  if (c.status === 'draft') return showHome(c);
  const keepScroll = window.scrollY;
  clear();
  const dupErr = h('span', { class: 'error', role: 'alert', hidden: true });
  const dupBtn = h('button', { type: 'button', title: 'Kopioi syötteet uudeksi luonnokseksi, jota voi muokata ennen ajoa' }, 'Monista luonnokseksi');
  dupBtn.addEventListener('click', () => duplicateCampaign(c.id, dupBtn, dupErr));
  const drv = config.drive && c.strategy && ['done', 'failed', 'stopped'].includes(c.status) ? driveSave(c) : null;
  app.append(
    crumbs(['Etusivu', '#/'], ['Kampanjat', '#/kampanjat'], [brandOf(c), '#/kampanjat?brandi=' + encodeURIComponent(brandOf(c))], [c.title || c.brand || c.url]),
    h('p', { class: 'brandpill' }, h('span', { class: 'bdot', style: 'background:var(--accent)' }), brandOf(c), c.kind === 'tuote' ? ' · Tuotemainos' : c.kind === 'arvostelu' ? ' · Arvostelumainos' : ''),
    h('div', { class: 'title-row' }, h('h1', {}, c.title || c.brand || c.url), badge(c.status), h('div', { class: 'actions' }, drv && drv.btn, dupBtn, dupErr)),
    drv ? drv.info : '',
    c.copiedFrom && c.copiedFrom.id ? h('p', { class: 'meta' }, 'Monistettu kampanjasta ', h('a', { href: `#/k/${c.copiedFrom.id}` }, c.copiedFrom.title || 'alkuperäinen'), '.') : '',
    c.archived ? h('p', { class: 'note' }, 'Kampanja on arkistoitu. ', h('a', { href: '#/kampanjat?arkisto=1' }, 'Arkistoidut kampanjat')) : '',
    h('p', { class: 'meta campmeta' }, [c.url, c.brand && `brändin tiedot Drivesta (${(c.brandFolder && c.brandFolder.name) || c.brand})`, c.landingUrl && `kohdelinkki ${c.landingUrl}`, c.theme && `teema: ${c.theme}`, c.imageBank && 'kuvat kuvapankista', c.uploadFolder && `ladatut kuvat: ${c.uploadFolder.path}`, config && (config.goals.find((g) => g.key === c.goal) || {}).label, `luotu ${fmtDate(c.createdAt)}`].filter(Boolean).join(' · ')),
    h('p', { class: 'meta campmeta' }, [`Kanavat: ${channelsOf(c).map(channelLabel).join(', ')}`, c.schedule && `Kampanja-aika: ${scheduleText(c.schedule)}`].filter(Boolean).join(' · ')),
    h(
      'div',
      { class: 'agents-row', role: 'list', 'aria-label': 'Agenttien tila' },
      STEP_ORDER.filter((k) => c.steps[k] && !((c.kind === 'tuote' || c.kind === 'arvostelu') && ['strategia', 'stefu', 'dalton'].includes(k))).map((k) => ({ ...c.steps[k], label: STEP_TARGET[k] || c.steps[k].label, agent: AGENT_NAME[k] })).map((s) =>
        h(
          'div',
          { class: `agent s-${s.status}`, role: 'listitem', title: [s.agent && `Agentti: ${s.agent}`, s.desc, s.note].filter(Boolean).join('\n') },
          h('span', { class: 'agent-i', 'aria-hidden': 'true' }, s.status === 'running' ? h('span', { class: 'spin' }) : AGENT_ICON[s.status] || '○'),
          h('span', { class: 'agent-t' }, h('b', {}, s.label), h('span', {}, STATUS[s.status] || s.status), s.note && s.status !== 'done' ? h('span', { class: 'agent-note' }, s.note) : null)
        )
      )
    )
  );
  if (c.error) app.append(h('p', { class: 'error', style: 'margin-top:16px', role: 'alert' }, h('b', {}, c.status === 'stopped' ? 'Miksi pysäytetty: ' : 'Miksi jäi kesken: '), c.error));
  if (c.status === 'running') {
    app.append(h('p', { class: 'meta', style: 'margin-top:16px' }, 'Kampanja syntyy. Tämä kestää yleensä 2–5 minuuttia. Sivu päivittyy itsestään.'));
    pollTimer = setTimeout(() => showCampaign(id, tab), 3000);
    window.scrollTo(0, keepScroll);
    return;
  }
  if (c.status === 'waiting') {
    app.append(h('p', { class: 'meta', style: 'margin-top:16px' }, 'Kampanja odottaa Claude-ajoa, joka kirjoittaa tekstit. Ajo käynnistyy yleensä muutamassa minuutissa. Sivu päivittyy itsestään.'));
    pollTimer = setTimeout(() => showCampaign(id, tab), 15000);
    window.scrollTo(0, keepScroll);
    return;
  }
  if (c.status === 'review' && c.review === 'strategia' && c.strategy) {
    app.append(reviewStrategy(c));
    return;
  }
  if (c.status === 'review' && c.review === 'profiili' && c.profile) {
    app.append(reviewProfile(c));
    return;
  }
  if (c.status === 'review' && c.review === 'tuote' && c.product) {
    app.append(reviewProduct(c));
    return;
  }
  if (c.status === 'review' && c.review === 'arvostelu' && c.reviewAd) {
    app.append(reviewReviews(c));
    return;
  }
  if (!c.strategy) return;

  const ch = channelsOf(c);
  const tabs = [
    ['yhteenveto', 'Yhteenveto', () => (c.kind === 'tuote' ? viewProductSummary(c) : c.kind === 'arvostelu' ? viewReviewSummary(c) : viewSummary(c))],
    c.profile && c.kind !== 'tuote' && c.kind !== 'arvostelu' && ['profiili', c.brand ? 'Brändiprofiili' : 'Sivuprofiili', () => viewProfile(c)],
    (ch.includes('facebook') || ch.includes('instagram')) && ['meta', 'Meta', () => viewMeta(c)],
    (ch.includes('google_haku') || ch.includes('google_display')) && ['google', 'Google', () => viewGoogle(c)],
    ch.includes('uutiskirje') && ['uutiskirje', 'Uutiskirje', () => viewEmail(c)],
    c.videos && ['video', 'Video', () => viewVideo(c)],
    ['tarkistukset', 'Tarkistukset', () => viewChecks(c)],
  ].filter(Boolean);
  if (tab === 'custobar') tab = 'uutiskirje';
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
  labelTables(panel);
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
    (s.landingWarnings || []).length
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

// ---------- tuotemainos ----------

const fmtEur = (n, cur = 'EUR') => (n == null || n === '' ? '' : new Intl.NumberFormat('fi-FI', { style: 'currency', currency: cur || 'EUR', minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2 }).format(Number(n)));
const pctOf = (price, old) => (price > 0 && old > price ? Math.floor(((old - price) / old) * 100 + 1e-9) : null);
const parseNum = (v) => {
  const n = Number(String(v || '').replace(/\s|€/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const starsText = (r) => (r ? `${'★'.repeat(Math.round(r.value))}${'☆'.repeat(5 - Math.round(r.value))} ${String(r.value).replace('.', ',')}/5 (${r.count} arvostelua)` : '');

/** Tuotemainoksen yhteenveto: tuote, hinnat ja mistä tiedot tulivat. */
function viewProductSummary(c) {
  const p = c.product || {};
  const sale = p.oldPrice && p.discountPct;
  const SRC = { shopify: 'verkkokaupan tuotetiedot (Shopify)', jsonld: 'sivun rakenteiset tuotetiedot', meta: 'sivun tuotetagit', sivu: 'sivun teksti' };
  return [
    h(
      'div',
      { class: 'card product-card' },
      p.image ? h('img', { src: p.image, alt: p.name, class: 'product-img' }) : null,
      h(
        'div',
        { class: 'stack' },
        h('h2', { style: 'margin-top:0' }, p.name),
        h('p', { class: 'product-prices' }, h('span', { class: sale ? 'pp-now on-sale' : 'pp-now' }, fmtEur(p.price, p.currency)), sale ? [h('s', {}, fmtEur(p.oldPrice, p.currency)), h('span', { class: 'pp-pct' }, `−${p.discountPct} %`)] : null),
        p.rating ? h('p', { class: 'meta' }, starsText(p.rating) + (p.showRating ? '' : ' · piilotettu kuvista')) : null,
        h(
          'dl',
          { class: 'kv' },
          h('dt', {}, 'Tuotesivu'),
          h('dd', {}, h('a', { href: p.url || c.url, target: '_blank', rel: 'noopener noreferrer' }, p.url || c.url)),
          p.brand ? [h('dt', {}, 'Valmistaja'), h('dd', {}, p.brand)] : null,
          p.customText ? [h('dt', {}, 'Oma teksti kuvassa'), h('dd', {}, p.customText)] : null,
          (p.labels || []).length && p.showLabels !== false ? [h('dt', {}, 'Kaupan merkit'), h('dd', {}, `${p.labels.join(', ')} (${p.labelPos === 'tiedot' ? 'tietolaatikossa' : 'tuotekuvan kulmassa'})`)] : null,
          !p.customText && p.quoteId ? [h('dt', {}, 'Lainaus'), h('dd', {}, ((q) => (q ? `”${q.quote}” – ${q.name}` : ''))((p.quotes || []).find((q) => q.id === p.quoteId)))] : null,
          h('dt', {}, 'Taustakuva'),
          h('dd', {}, p.background ? (p.background.startsWith('asset:') ? 'ladattu kuva' : 'valittu kuva') : 'ei (brändin taustaväri)'),
          h('dt', {}, 'Lähde'),
          h('dd', {}, (SRC[p.source] || 'käsin') + (p.edited ? ', tarkistettu' : '')),
          c.schedule ? [h('dt', {}, 'Kampanja-aika'), h('dd', {}, scheduleText(c.schedule))] : null
        ),
        sale ? h('p', { class: 'note' }, 'Tarkista ennen julkaisua, että normaalihinta on tuotteen alin hinta 30 päivän ajalta (kuluttajansuojalaki).') : null
      )
    ),
  ];
}

/** Vaihe 1/1: tuotetiedot. Korjaa nimi ja hinnat, valitse kuvat, lisää taustakuva ja oma teksti. */
function reviewProduct(c) {
  const p = c.product || {};
  const err = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'button', class: 'primary' }, 'Hyväksy ja tee mainokset');
  const no = h('button', { type: 'button' }, 'Hylkää');
  const buttons = [ok, no];
  const name = h('input', { id: 'p-name', value: p.name || '', maxlength: '150', required: true });
  const dec = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ','));
  const price = h('input', { id: 'p-price', value: p.price ? dec(p.price) : '', inputmode: 'decimal', placeholder: 'esim. 79,60', required: true });
  const old = h('input', { id: 'p-old', value: p.oldPrice ? dec(p.oldPrice) : '', inputmode: 'decimal', placeholder: 'tyhjä = ei alennusta' });
  const custom = h('input', { id: 'p-text', value: p.customText || '', maxlength: '80', placeholder: 'esim. Joulun kovin kelatarjous' });
  const showRating = h('input', { type: 'checkbox', id: 'p-stars', checked: p.rating ? p.showRating !== false : false, disabled: !p.rating });
  const labels = p.labels || [];
  const showLabels = h('input', { type: 'checkbox', id: 'p-labels', checked: labels.length ? p.showLabels !== false : false, disabled: !labels.length });
  const labelPos = h('select', { id: 'p-labelpos' }, h('option', { value: 'kuva', selected: p.labelPos !== 'tiedot' }, 'Tuotekuvan kulmassa (kuten kaupan tuotekortissa)'), h('option', { value: 'tiedot', selected: p.labelPos === 'tiedot' }, 'Tietolaatikossa'));
  const quotes = p.quotes || [];
  const quoteSel = h('select', { id: 'p-quote', disabled: !quotes.length }, h('option', { value: '' }, quotes.length ? 'Ei lainausta' : 'Sivulta ei löytynyt lainattavia 4–5 ★ arvosteluja'), ...quotes.map((q) => h('option', { value: q.id, selected: q.id === p.quoteId }, `”${q.quote}” – ${q.name} (${q.score} ★)${q.critique ? ' · sisältää varauksia' : ''}`)));
  const cutout = h('input', { type: 'checkbox', id: 'p-cutout', checked: p.cutout !== false });
  const preview = h('p', { class: 'product-prices' });
  const syncPreview = () => {
    const now = parseNum(price.value);
    const was = parseNum(old.value);
    const pct = pctOf(now, was);
    preview.replaceChildren(
      ...[
        now ? h('span', { class: pct ? 'pp-now on-sale' : 'pp-now' }, fmtEur(now, p.currency)) : h('span', { class: 'meta' }, 'Anna hinta'),
        pct ? [h('s', {}, fmtEur(was, p.currency)), h('span', { class: 'pp-pct' }, `−${pct} %`)] : null,
        was && now && was <= now ? h('span', { class: 'error' }, ' Normaalihinnan pitää olla suurempi kuin tarjoushinta.') : null,
      ]
        .flat()
        .filter(Boolean)
    );
  };
  // Hintahistoria tuotesivulta: 30 päivän alin hinta on suurin sallittu normaalihinta.
  const hist = p.priceHistory || null;
  const lowest = hist && hist.lowest30;
  const fiDate = (d) => d.split('-').reverse().join('.');
  const histWarn = h('p', { class: 'error', role: 'status' });
  const historyInfo = h(
    'div',
    { class: 'stack' },
    h(
      'p',
      { class: 'hint' },
      'Alennusprosentti lasketaan hinnoista ja pyöristetään alaspäin. Lain mukaan normaalihintana saa näyttää vain alimman hinnan 30 päivän ajalta. ',
      lowest ? `Tuotesivun hintahistorian mukaan se on ${fmtEur(lowest, p.currency)}.` : hist ? 'Tuotesivun hintahistoriassa ei ole alennusta edeltävää hintaa: tarkista se ennen julkaisua.' : 'Tuotesivulta ei löytynyt hintahistoriaa: tarkista se ennen julkaisua.'
    ),
    hist && hist.rows && hist.rows.length ? h('p', { class: 'meta' }, 'Hintahistoria: ' + hist.rows.map((r) => `${fiDate(r.date)} ${fmtEur(r.price, p.currency)}`).join(' · ')) : null,
    histWarn
  );
  const syncHistory = () => {
    const was = parseNum(old.value);
    histWarn.textContent = lowest && was && was > lowest + 0.005 ? `Normaalihinta on korkeampi kuin 30 päivän alin hinta ${fmtEur(lowest, p.currency)}.` : '';
  };
  [price, old].forEach((x) => x.addEventListener('input', syncPreview));
  old.addEventListener('input', syncHistory);
  syncPreview();
  syncHistory();

  // Tuotekuva: tuotteen kuvat ja sivun muut kuvat.
  const pageImgs = ((c.profile && c.profile.images) || []).map((i) => i.src);
  const productImgs = [...new Set([...(p.images || []), ...pageImgs])];
  let image = p.noImage ? '' : p.image || productImgs[0] || '';
  const imgGrid = h('div', { class: 'profile-images' });
  const noneImg = () => {
    const r = h('input', { type: 'radio', name: 'p-image', id: 'p-img-none', value: '', checked: !image });
    r.addEventListener('change', () => (image = ''));
    return h('label', { class: 'card pick', for: r.id }, h('div', { class: 'bg-none' }, 'Ei tuotekuvaa'), h('span', { class: 'meta' }, r, ' Ei tuotekuvaa'));
  };
  const renderImgs = () =>
    imgGrid.replaceChildren(
      ...productImgs.map((src, i) => {
        const r = h('input', { type: 'radio', name: 'p-image', id: `p-img-${i}`, value: src, checked: src === image });
        r.addEventListener('change', () => (image = src));
        return h('label', { class: 'card pick', for: r.id }, h('img', { src, alt: '', loading: 'lazy' }), h('span', { class: 'meta' }, r, i < (p.images || []).length ? ' Tuotekuva' : ' Sivun kuva'));
      }),
      noneImg()
    );
  renderImgs();

  // Taustakuva: ei taustaa, ladattu kuva tai kuvapankin ja sivun kuvat.
  let background = p.background || '';
  const uploaded = [...(p.uploadedBackgrounds || [])];
  const bankImgs = ((c.profile && c.profile.images) || []).filter((i) => i.source === 'kuvapankki' || i.source === 'ladattu').map((i) => i.src);
  const otherImgs = pageImgs.filter((x) => !bankImgs.includes(x));
  const bgGrid = h('div', { class: 'profile-images' });
  const previewOf = (src) => (src.startsWith('asset:') ? `/api/campaigns/${encodeURIComponent(c.id)}/files/${encodeURIComponent(src.split('/').pop())}` : src);
  const renderBg = () => {
    const opts = [['', 'Ei taustakuvaa (brändin taustaväri)'], ...uploaded.map((x) => [x, 'Ladattu kuva']), ...bankImgs.map((x) => [x, 'Kuvapankki']), ...otherImgs.map((x) => [x, 'Sivun kuva'])];
    bgGrid.replaceChildren(
      ...opts.map(([src, label], i) => {
        const r = h('input', { type: 'radio', name: 'p-bg', id: `p-bg-${i}`, value: src, checked: src === background });
        r.addEventListener('change', () => (background = src));
        return h('label', { class: 'card pick', for: r.id }, src ? h('img', { src: previewOf(src), alt: '', loading: 'lazy' }) : h('div', { class: 'bg-none' }, 'Ei taustaa'), h('span', { class: 'meta' }, r, ' ', label));
      })
    );
  };
  renderBg();
  const bgFile = h('input', { type: 'file', id: 'p-bgfile', accept: 'image/jpeg,image/png,image/webp' });
  const bgInfo = h('p', { class: 'hint' }, 'JPG, PNG tai WebP, enintään 20 Mt. Tallennetaan kampanjaan ja, jos Google Drive on yhdistetty, kampanjan kansioon Driveen.');
  bgFile.addEventListener('change', async () => {
    const f = bgFile.files && bgFile.files[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) {
      bgInfo.textContent = 'Kuva on liian suuri (enintään 20 Mt).';
      return;
    }
    bgInfo.textContent = 'Ladataan…';
    try {
      const r = await fetch(`/api/campaigns/${encodeURIComponent(c.id)}/background?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': f.type || 'image/jpeg' }, body: f });
      if (r.status === 401) toLogin();
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Lataus epäonnistui.');
      uploaded.push(j.src);
      background = j.src;
      renderBg();
      bgInfo.textContent = j.drive ? `Ladattu ja valittu. Tallennettu myös Driveen: ${j.drive}.` : 'Ladattu ja valittu taustakuvaksi.';
      bgFile.value = '';
    } catch (ex) {
      bgInfo.textContent = ex.message;
    }
  });

  ok.onclick = () =>
    sendReview(c, { step: 'tuote', action: 'hyvaksy', product: { name: name.value, price: price.value, oldPrice: old.value, customText: custom.value, image, background, showRating: showRating.checked, showLabels: showLabels.checked, labelPos: labelPos.value, quoteId: quoteSel.value, cutout: cutout.checked } }, buttons, err);
  no.onclick = () => {
    if (no.dataset.sure) return sendReview(c, { step: 'tuote', action: 'hylkaa' }, buttons, err);
    no.dataset.sure = '1';
    no.textContent = 'Vahvista: pysäytä tuotemainos';
  };
  return h(
    'section',
    { class: 'review' },
    h(
      'div',
      { class: 'card stack review-bar' },
      h('h2', { style: 'margin-top:0' }, 'Tarkista tuotetiedot'),
      h('p', {}, 'Mainokset tehdään näillä tiedoilla. Korjaa nimi ja hinnat tarvittaessa, valitse tuotekuva ja halutessasi taustakuva. Hylkää pysäyttää tuotemainoksen.'),
      (p.notes || []).length ? h('ul', { class: 'note' }, p.notes.map((n) => h('li', {}, n))) : null,
      err,
      h('div', { class: 'actions' }, ok, no)
    ),
    h(
      'div',
      { class: 'card stack' },
      h('div', {}, h('label', { for: 'p-name' }, 'Tuotteen nimi'), name),
      h('div', { class: 'row' }, h('div', {}, h('label', { for: 'p-price' }, 'Hinta nyt (€)'), price), h('div', {}, h('label', { for: 'p-old' }, 'Normaalihinta (€) ', h('span', { class: 'hint' }, '(valinnainen)')), old)),
      preview,
      historyInfo,
      h('div', {}, h('label', { for: 'p-text' }, 'Oma teksti kuvaan ', h('span', { class: 'hint' }, '(valinnainen, enintään 80 merkkiä)')), custom, h('p', { class: 'hint' }, 'Korvaa agentin kirjoittaman tukilauseen kuvissa. Pienimmissä bannereissa tukilausetta ei näytetä.')),
      h('label', { class: 'check', for: 'p-stars' }, showRating, p.rating ? ` Näytä arvostelutähdet: ${starsText(p.rating)}` : ' Arvostelutähtiä ei löytynyt sivulta'),
      h('div', {}, h('label', { for: 'p-quote' }, 'Lainaus tuotearviosta ', h('span', { class: 'hint' }, '(sanatarkka, näytetään nimimerkillä)')), quoteSel, h('p', { class: 'hint' }, 'Näytetään tukilauseen paikalla. Oma teksti korvaa lainauksen.')),
      h('label', { class: 'check', for: 'p-labels' }, showLabels, labels.length ? ` Näytä kaupan merkit: ${labels.join(', ')}` : ' Kaupan merkkejä (esim. Bestseller!) ei löytynyt tuotteen tageista'),
      h('div', {}, h('label', { for: 'p-labelpos' }, 'Merkkien paikka'), labelPos, h('p', { class: 'hint' }, 'Alennetussa tuotteessa mukana on myös SÄÄSTÄ X €! -merkki.')),
      h('label', { class: 'check', for: 'p-cutout' }, cutout, ' Poista tuotekuvan valkoinen tausta (syväys)')
    ),
    h('h2', {}, 'Tuotekuva'),
    productImgs.length ? imgGrid : h('p', { class: 'note' }, 'Kuvia ei löytynyt. Mainoksiin tulee brändin väripinta.'),
    h('h2', {}, 'Taustakuva'),
    h('div', { class: 'card stack' }, h('div', {}, h('label', { for: 'p-bgfile' }, 'Lataa taustakuva omalta koneelta'), bgFile, bgInfo), h('p', { class: 'hint' }, 'Syvätty tuote asettuu suoraan taustakuvan päälle. Ilman syväystä tuote on valkoisella kortilla.')),
    bgGrid
  );
}

// ---------- arvostelumainos ----------

const reviewStars = (n) => '★'.repeat(Math.round(n || 0)) + '☆'.repeat(5 - Math.round(n || 0));
const fiInt = (n) => new Intl.NumberFormat('fi-FI').format(n);
const ratingLine = (r) => (r ? `${String(r.value).replace('.', ',')}/5, ${fiInt(r.count)} arvostelua` : '');
const QUOTE_MAX = 140;

/** Arvostelumainoksen yhteenveto: valitut lainaukset, nimimerkit ja kokonaisarvio. */
function viewReviewSummary(c) {
  const d = c.reviewAd || {};
  const SRC = { judgeme: 'Judge.me-arvostelut', jsonld: 'sivun rakenteiset arvostelutiedot', mikrodata: 'sivun arvostelutiedot' };
  return [
    h(
      'div',
      { class: 'card stack' },
      h('h2', { style: 'margin-top:0' }, d.type === 'tuote' ? `Tuotearvostelut: ${(c.product && c.product.name) || c.title}` : `Yritysarvostelut: ${c.title}`),
      h(
        'dl',
        { class: 'kv' },
        h('dt', {}, 'Sivu'),
        h('dd', {}, h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, c.url)),
        h('dt', {}, 'Lähde'),
        h('dd', {}, `${SRC[d.source] || 'sivu'}${d.stats ? `, ${d.stats.total} luettu, ${d.stats.accepted} täytti ehdot` : ''}`),
        d.rating ? [h('dt', {}, 'Kokonaisarvio'), h('dd', {}, ratingLine(d.rating) + (d.showRating ? '' : ' · piilotettu kuvista'))] : null,
        h('dt', {}, 'Taustakuva'),
        h('dd', {}, d.background ? (d.background.startsWith('asset:') ? 'ladattu kuva' : 'valittu kuva') : 'ei (brändin taustaväri)'),
        c.schedule ? [h('dt', {}, 'Kampanja-aika'), h('dd', {}, scheduleText(c.schedule))] : null
      )
    ),
    (d.selected || []).map((s, i) =>
      h(
        'div',
        { class: 'card stack review-pick' },
        h('h3', { style: 'margin:0' }, `Mainos ${i + 1}: ${s.name}`),
        h('p', { class: 'meta' }, [reviewStars(s.score), s.verified ? 'varmennettu ostaja' : '', s.date].filter(Boolean).join(' · ')),
        h('blockquote', { class: 'review-quote' }, `”${s.quote}”`),
        s.quoteShort && s.quoteShort !== s.quote ? h('p', { class: 'meta' }, `Bannereissa: ”${s.quoteShort}”`) : null,
        h('details', {}, h('summary', {}, 'Alkuperäinen arvostelu'), h('p', {}, s.body))
      )
    ),
    h('p', { class: 'note' }, 'Lainaukset ovat sanatarkkoja otteita arvosteluista. Varmista ennen julkaisua, että arvostelusovelluksen ehdot sallivat arvostelujen käytön mainonnassa.'),
  ];
}

/** Vaihe 1/1: valitse 1–3 arvostelua, tarkista lainaukset, kokonaisarvio ja kuvat. */
function reviewReviews(c) {
  const d = c.reviewAd || {};
  const err = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'button', class: 'primary' }, 'Hyväksy ja tee mainokset');
  const no = h('button', { type: 'button' }, 'Hylkää');
  const buttons = [ok, no];
  const count = h('p', { class: 'meta' });
  const rows = (d.candidates || []).map((cand, i) => {
    // Monistetussa arvostelumainoksessa samat arvostelut ja lainaukset ovat valmiiksi valittuina.
    const pre = (d.preselect || []).find((x) => x.id === cand.id);
    const pick = h('input', { type: 'checkbox', id: `rv-${i}`, checked: d.preselect ? Boolean(pre) : i === 0 });
    const quote = h('textarea', { id: `rv-q-${i}`, rows: '3', maxlength: String(QUOTE_MAX + 20) }, (pre && pre.quote) || cand.quote);
    const short = h('textarea', { id: `rv-s-${i}`, rows: '2', maxlength: String(QUOTE_MAX + 20) }, (pre && pre.quoteShort) || cand.quoteShort);
    const len = (el, max) => {
      const out = h('span', { class: 'hint' });
      const upd = () => {
        const n = el.value.trim().length;
        out.textContent = ` ${n}/${max} merkkiä`;
        out.className = n > max ? 'error' : 'hint';
      };
      el.addEventListener('input', upd);
      upd();
      return out;
    };
    const card = h(
      'div',
      { class: 'card stack review-pick' },
      h('label', { class: 'check', for: pick.id }, pick, h('b', {}, ` ${cand.name}`), h('span', { class: 'meta' }, ` ${reviewStars(cand.score)}${cand.verified ? ' · varmennettu ostaja' : ''}${cand.date ? ` · ${cand.date}` : ''}`)),
      h('div', { class: 'review-original' }, cand.title ? h('b', {}, cand.title + ' ') : null, cand.body),
      cand.notes && cand.notes.length ? h('ul', { class: 'note' }, cand.notes.map((n) => h('li', {}, n))) : null,
      h('div', {}, h('label', { for: quote.id }, 'Lainaus Meta-kuviin', len(quote, QUOTE_MAX)), quote),
      h('div', {}, h('label', { for: short.id }, 'Lainaus bannereihin', len(short, 90)), short)
    );
    const sync = () => card.classList.toggle('picked', pick.checked);
    pick.addEventListener('change', () => {
      sync();
      updateCount();
    });
    sync();
    return { cand, pick, quote, short, card };
  });
  const updateCount = () => {
    const n = rows.filter((r) => r.pick.checked).length;
    count.textContent = `Valittu ${n}/3. Jokaisesta valitusta arvostelusta tulee oma mainosversio.`;
    count.className = n > 3 || n < 1 ? 'error' : 'meta';
  };
  updateCount();

  const showRating = h('input', { type: 'checkbox', id: 'rv-total', checked: d.rating ? d.showRating !== false : false, disabled: !d.rating });

  // Tuotekuva (tuotearvostelu): tuotteen kuvat ja sivun kuvat.
  const p = c.product || {};
  const pageImgs = ((c.profile && c.profile.images) || []).map((i) => i.src);
  const productImgs = d.type === 'tuote' ? [...new Set([...(p.images || []), ...pageImgs])] : [];
  let image = d.noImage ? '' : d.image || productImgs[0] || '';
  const noneR = h('input', { type: 'radio', name: 'rv-image', id: 'rv-img-none', value: '', checked: !image });
  noneR.addEventListener('change', () => (image = ''));
  const imgGrid = h(
    'div',
    { class: 'profile-images' },
    productImgs.map((src, i) => {
      const r = h('input', { type: 'radio', name: 'rv-image', id: `rv-img-${i}`, value: src, checked: src === image });
      r.addEventListener('change', () => (image = src));
      return h('label', { class: 'card pick', for: r.id }, h('img', { src, alt: '', loading: 'lazy' }), h('span', { class: 'meta' }, r, i < (p.images || []).length ? ' Tuotekuva' : ' Sivun kuva'));
    }),
    productImgs.length ? h('label', { class: 'card pick', for: noneR.id }, h('div', { class: 'bg-none' }, 'Ei tuotekuvaa'), h('span', { class: 'meta' }, noneR, ' Ei tuotekuvaa')) : null
  );

  // Taustakuva: ei taustaa, ladattu kuva tai kuvapankin ja sivun kuvat.
  let background = d.background || '';
  const uploaded = [...(d.uploadedBackgrounds || [])];
  const bankImgs = ((c.profile && c.profile.images) || []).filter((i) => i.source === 'kuvapankki' || i.source === 'ladattu').map((i) => i.src);
  const otherImgs = pageImgs.filter((x) => !bankImgs.includes(x));
  const bgGrid = h('div', { class: 'profile-images' });
  const previewOf = (src) => (src.startsWith('asset:') ? `/api/campaigns/${encodeURIComponent(c.id)}/files/${encodeURIComponent(src.split('/').pop())}` : src);
  const renderBg = () => {
    const opts = [['', 'Ei taustakuvaa (brändin taustaväri)'], ...uploaded.map((x) => [x, 'Ladattu kuva']), ...bankImgs.map((x) => [x, 'Kuvapankki']), ...otherImgs.map((x) => [x, 'Sivun kuva'])];
    bgGrid.replaceChildren(
      ...opts.map(([src, label], i) => {
        const r = h('input', { type: 'radio', name: 'rv-bg', id: `rv-bg-${i}`, value: src, checked: src === background });
        r.addEventListener('change', () => (background = src));
        return h('label', { class: 'card pick', for: r.id }, src ? h('img', { src: previewOf(src), alt: '', loading: 'lazy' }) : h('div', { class: 'bg-none' }, 'Ei taustaa'), h('span', { class: 'meta' }, r, ' ', label));
      })
    );
  };
  renderBg();
  const bgFile = h('input', { type: 'file', id: 'rv-bgfile', accept: 'image/jpeg,image/png,image/webp' });
  const bgInfo = h('p', { class: 'hint' }, 'JPG, PNG tai WebP, enintään 20 Mt. Tallennetaan kampanjaan ja, jos Google Drive on yhdistetty, kampanjan kansioon Driveen.');
  bgFile.addEventListener('change', async () => {
    const f = bgFile.files && bgFile.files[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) {
      bgInfo.textContent = 'Kuva on liian suuri (enintään 20 Mt).';
      return;
    }
    bgInfo.textContent = 'Ladataan…';
    try {
      const r = await fetch(`/api/campaigns/${encodeURIComponent(c.id)}/background?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': f.type || 'image/jpeg' }, body: f });
      if (r.status === 401) toLogin();
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Lataus epäonnistui.');
      uploaded.push(j.src);
      background = j.src;
      renderBg();
      bgInfo.textContent = j.drive ? `Ladattu ja valittu. Tallennettu myös Driveen: ${j.drive}.` : 'Ladattu ja valittu taustakuvaksi.';
      bgFile.value = '';
    } catch (ex) {
      bgInfo.textContent = ex.message;
    }
  });

  ok.onclick = () => {
    const selected = rows.filter((r) => r.pick.checked).map((r) => ({ id: r.cand.id, quote: r.quote.value, quoteShort: r.short.value }));
    sendReview(c, { step: 'arvostelu', action: 'hyvaksy', reviews: { selected, showRating: showRating.checked, image, background } }, buttons, err);
  };
  no.onclick = () => {
    if (no.dataset.sure) return sendReview(c, { step: 'arvostelu', action: 'hylkaa' }, buttons, err);
    no.dataset.sure = '1';
    no.textContent = 'Vahvista: pysäytä arvostelumainos';
  };
  const st = d.stats || {};
  const rejected = Object.entries(st.rejected || {}).map(([k, v]) => `${k} ${v}`).join(', ');
  return h(
    'section',
    { class: 'review' },
    h(
      'div',
      { class: 'card stack review-bar' },
      h('h2', { style: 'margin-top:0' }, 'Valitse arvostelut'),
      h('p', {}, `Valitse 1–3 arvostelua. Lainauksen saa lyhentää vain jättämällä pois kokonaisia lauseita tai virkkeen alun tai lopun, ja poistettu kohta merkitään "…". Sanoja ei saa muuttaa. Kokoaja tarkistaa, että lainaus löytyy arvostelusta sellaisenaan.`),
      h('p', { class: 'meta' }, `Luettu ${st.total || 0} arvostelua, joista ${st.accepted || 0} täytti ehdot (4–5 tähteä, vähintään 30 merkkiä, enintään 24 kk vanha, sivun kieli, ei yhteystietoja).${rejected ? ` Hylätyt: ${rejected}.` : ''} Alla parhaat ${rows.length}.`),
      count,
      err,
      h('div', { class: 'actions' }, ok, no)
    ),
    h('div', { class: 'card stack' }, h('label', { class: 'check', for: 'rv-total' }, showRating, d.rating ? ` Näytä kokonaisarvio kuvissa: ${ratingLine(d.rating)}` : ' Kokonaisarviota ei löytynyt sivulta'), h('p', { class: 'hint' }, 'Kokonaisarvio kertoo, että valitut arvostelut ovat osa laajempaa joukkoa, joten valinta ei anna harhaanjohtavaa kuvaa.')),
    rows.map((r) => r.card),
    d.type === 'tuote' ? [h('h2', {}, 'Tuotekuva'), productImgs.length ? imgGrid : h('p', { class: 'note' }, 'Kuvia ei löytynyt.')] : null,
    h('h2', {}, 'Taustakuva'),
    h('div', { class: 'card stack' }, h('div', {}, h('label', { for: 'rv-bgfile' }, 'Lataa taustakuva omalta koneelta'), bgFile, bgInfo), h('p', { class: 'hint' }, 'Taustakuvan päällä lainaus on vaalealla paneelilla, jotta teksti erottuu.')),
    bgGrid
  );
}

// ---------- hyväksynnät ----------

/** Lähettää valinnan ja avaa kampanjan uudelleen. */
async function sendReview(c, body, buttons, errBox) {
  buttons.forEach((b) => (b.disabled = true));
  errBox.textContent = '';
  try {
    await api(`/api/campaigns/${encodeURIComponent(c.id)}/review`, { method: 'POST', body: JSON.stringify(body) });
    window.scrollTo(0, 0);
    showCampaign(c.id);
  } catch (ex) {
    errBox.textContent = ex.message;
    buttons.forEach((b) => (b.disabled = false));
  }
}

/** Vaihe 1: kampanjarunko. Luo uusi tai Jatka. */
function reviewStrategy(c) {
  const note = h('textarea', { id: 'redo-note', rows: '3', maxlength: '1000', placeholder: 'Esim. painota kesää, vähemmän hintapuhetta, lyhyempi ydinviesti' });
  const err = h('p', { class: 'error', role: 'alert' });
  const again = h('button', { type: 'button' }, 'Luo uusi');
  const next = h('button', { type: 'button', class: 'primary' }, 'Jatka');
  const buttons = [again, next];
  again.onclick = () => sendReview(c, { step: 'strategia', action: 'uusi', note: note.value }, buttons, err);
  next.onclick = () => sendReview(c, { step: 'strategia', action: 'jatka' }, buttons, err);
  const round = (c.strategyRounds || 0) + 1;
  return h(
    'section',
    { class: 'review' },
    h(
      'div',
      { class: 'card stack review-bar' },
      h('h2', { style: 'margin-top:0' }, `Vaihe 1/2: tarkista kampanjarunko${round > 1 ? ` (${round}. versio)` : ''}`),
      h('p', {}, 'Jatka vie sivuprofiilin tarkistukseen. Luo uusi kirjoittaa rungon uudelleen. Voit kertoa, mitä haluat muuttaa.'),
      h('div', {}, h('label', { for: 'redo-note' }, 'Mitä muutetaan? ', h('span', { class: 'hint' }, '(valinnainen, vain Luo uusi)')), note),
      err,
      h('div', { class: 'actions' }, next, again)
    ),
    viewSummary(c)
  );
}

/** Vaihe 2: sivuprofiili. Hyväksy (kuvia voi poistaa) tai Hylkää. */
function reviewProfile(c) {
  const err = h('p', { class: 'error', role: 'alert' });
  const ok = h('button', { type: 'button', class: 'primary' }, 'Hyväksy ja jatka');
  const no = h('button', { type: 'button' }, 'Hylkää');
  const buttons = [ok, no];
  const boxes = [];
  ok.onclick = () => sendReview(c, { step: 'profiili', action: 'hyvaksy', exclude: boxes.filter((b) => !b.checked).map((b) => b.value) }, buttons, err);
  no.onclick = () => {
    if (no.dataset.sure) return sendReview(c, { step: 'profiili', action: 'hylkaa' }, buttons, err);
    no.dataset.sure = '1';
    no.textContent = 'Vahvista: pysäytä kampanja';
  };
  return h(
    'section',
    { class: 'review' },
    h(
      'div',
      { class: 'card stack review-bar' },
      h('h2', { style: 'margin-top:0' }, `Vaihe 2/2: hyväksy ${c.brand ? 'brändistä' : 'sivulta'} kerätyt tiedot`),
      h('p', {}, 'Mainokset ja uutiskirje tehdään näistä tiedoista. Poista ruksi kuvista, joita ei saa käyttää. Hylkää pysäyttää kampanjan.'),
      err,
      h('div', { class: 'actions' }, ok, no)
    ),
    viewProfile(c, boxes)
  );
}

/** Mitä sivulta tai brändikansiosta kerättiin. boxes: kuvien valintaruudut (hyväksyntä). */
function viewProfile(c, boxes = null) {
  const p = c.profile || {};
  const b = p.brand || {};
  const imgs = p.images || [];
  const excluded = new Set((boxes && c.prefill && c.prefill.excludeImages) || []);
  const SOURCE = { ladattu: 'ladattu', kuvapankki: 'kuvapankki', drive: 'brändikansio' };
  const rows = [
    ['Nimi', p.siteName || p.title],
    ['Sivun otsikko', p.title !== p.siteName ? p.title : null],
    ['Osoite', p.url],
    ['Kuvaus', p.description],
    ['Kieli', p.lang],
  ].filter(([, v]) => v);
  return [
    h('h2', {}, 'Perustiedot'),
    h('div', { class: 'card' }, h('dl', { class: 'kv' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
    c.brandFolder
      ? [h('h2', {}, 'Brändikansio'), h('div', { class: 'card' }, h('dl', { class: 'kv' }, h('dt', {}, 'Kansio'), h('dd', {}, c.brandFolder.name || ''), c.brandFolder.sheet ? [h('dt', {}, 'Taulukko'), h('dd', {}, c.brandFolder.sheet)] : null, (c.brandFolder.docs || []).length ? [h('dt', {}, 'Dokumentit'), h('dd', {}, c.brandFolder.docs.join(', '))] : null))]
      : null,
    (p.headings || []).length ? [h('h2', {}, `Otsikot (${p.headings.length})`), h('div', { class: 'card' }, list(p.headings.map((x) => (typeof x === 'string' ? x : x.text || JSON.stringify(x)))))] : null,
    (p.nav || []).length ? [h('h2', {}, `Valikon linkit (${p.nav.length})`), h('div', { class: 'card' }, list(p.nav.map((n) => `${n.text} – ${n.href}`)))] : null,
    h('h2', {}, 'Ilme'),
    h(
      'div',
      { class: 'card stack' },
      p.logo ? h('div', {}, h('b', {}, 'Logo'), h('div', {}, h('img', { src: p.logo, alt: 'Logo', class: 'profile-logo' }))) : h('p', { class: 'meta' }, 'Logoa ei löytynyt.'),
      h('div', { class: 'swatches' }, [['Korostus', b.primary], ['Korostus tekstinä', b.primaryDeep], ['Tumma', b.dark], ['Vaalea', b.light], ['Teksti', b.text]].filter(([, v]) => v).map(([n, v]) => h('span', { class: 'swatch' }, h('i', { style: `background:${v}` }), `${n} ${v}`))),
      h('p', { class: 'meta' }, `Otsikot: ${b.fontHeading || '–'} · Leipäteksti: ${b.fontBody || '–'}`)
    ),
    h('h2', {}, `Kuvat (${imgs.length})`),
    imgs.length
      ? h(
          'div',
          { class: 'profile-images' },
          imgs.map((im, i) => {
            const caption = [im.alt || 'ei alt-tekstiä', im.width && im.height ? `${im.width}×${im.height}` : null, SOURCE[im.source] || 'sivusto'].filter(Boolean).join(' · ');
            const img = h('img', { src: im.src, alt: im.alt || '', loading: 'lazy' });
            if (!boxes) return h('figure', { class: 'card' }, img, h('figcaption', { class: 'meta' }, caption));
            // Monistetussa kampanjassa alkuperäisessä poistetut kuvat ovat valmiiksi pois valituista.
            const box = h('input', { type: 'checkbox', id: `img-${i}`, value: im.src, checked: !excluded.has(im.src) });
            boxes.push(box);
            return h('label', { class: 'card pick', for: `img-${i}` }, img, h('span', { class: 'meta' }, box, ' Käytä · ', caption));
          })
        )
      : h('p', { class: 'note' }, 'Kuvia ei löytynyt. Mainoksiin tulee sivuston korostusvärin pinta.'),
    boxes && imgs.length ? h('p', { class: 'meta' }, 'Jos poistat kaikki kuvat, mainoksiin tulee korostusvärin pinta.') : null,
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
          shots(c, ad.assets, ad.headline),
          h(
            'div',
            {},
            h('p', { class: 'meta' }, `Ryhmä: ${ad.adSetName} · CTA: ${ad.facebook.cta}`),
            Object.keys(ad.assets).some((f) => f.startsWith('facebook')) || (!Object.keys(ad.assets).length && channelsOf(c).includes('facebook'))
              ? [copyBlock('Facebook: ensisijainen teksti', ad.facebook.primaryText), copyBlock('Facebook: otsikko', ad.facebook.headline), copyBlock('Facebook: kuvaus', ad.facebook.description)]
              : null,
            ad.assets.instagram || ad.assets.instagram_square || ad.assets.instagram_landscape || ad.assets.story || (!Object.keys(ad.assets).length && channelsOf(c).includes('instagram'))
              ? [copyBlock('Instagram: teksti', ad.instagram.caption + '\n\n' + ad.instagram.hashtags.map((t) => '#' + t).join(' ')), copyBlock('Story: CTA-painike', ad.story.ctaHint)]
              : null,
            Object.entries(ad.links).map(([f, u]) => copyBlock(`Linkki (${FORMAT_LABEL[f] || f})`, u)),
            h('p', { class: 'meta' }, 'Kuvan alt-teksti: ', ad.imageAlt),
            downloads(c, ad.assets)
          )
        )
      )
    ),
    h('h2', {}, 'Meta Marketing API'),
    h('details', { class: 'card' }, h('summary', {}, 'Mitä API:in lähetettäisiin (ei lähetetä)'), h('pre', { class: 'json' }, JSON.stringify(m.apiPreview, null, 2))),
  ];
}

/** Mainoskuvat pienoiskuvina. Vaakakuvat omalla rivillään. */
function shots(c, assets, alt) {
  if (!Object.keys(assets || {}).length) return h('p', { class: 'meta' }, 'Ei kuvia: tälle kanavalle ei valittu kuvakokoja, joten mainoksesta tehtiin vain tekstit.');
  return h(
    'div',
    { class: 'shots' },
    Object.entries(assets).map(([f, name]) => {
      const wide = WIDE.has(f);
      const cls = [wide ? 'shot-fb' : null, NATURAL.has(f) ? 'shot-natural' : null].filter(Boolean).join(' ') || null;
      return h('a', { href: fileUrl(c.id, name), target: '_blank', class: wide ? 'shot-fb' : null }, h('img', { class: cls, src: fileUrl(c.id, name), alt: `${FORMAT_LABEL[f] || f}: ${alt}`, loading: 'lazy' }));
    })
  );
}

function downloads(c, assets) {
  return h('div', { class: 'actions' }, Object.entries(assets).map(([f, name]) => h('a', { href: fileUrl(c.id, name) + '?download=1' }, `Lataa ${FORMAT_LABEL[f] || f}`)));
}

const list = (items) => h('ul', { class: 'plain' }, items.map((t) => h('li', {}, t)));

function viewGoogle(c) {
  const g = c.google;
  if (!g) return h('p', { class: 'meta' }, (c.steps.larry && c.steps.larry.note) || 'Google-mainontaa ei tehty.');
  const out = [
    h('div', { class: 'card stack' }, h('h2', { style: 'margin-top:0' }, g.campaignName), h('dl', { class: 'kv' }, h('dt', {}, 'Tila'), h('dd', {}, 'PAUSED (ei julkaista)'), h('dt', {}, 'Budjetti'), h('dd', {}, g.budgetNote))),
  ];
  if (g.search) {
    out.push(h('h2', {}, 'Hakusanamainonta'));
    for (const a of g.search.adGroups) {
      const domain = (() => {
        try {
          return new URL(a.landingUrl).hostname.replace(/^www\./, '');
        } catch {
          return '';
        }
      })();
      out.push(
        h(
          'section',
          { class: 'card stack' },
          h('h3', { style: 'margin:0' }, `${a.name}`),
          h(
            'div',
            { class: 'serp' },
            h('div', { class: 'serp-url' }, 'Sponsoroitu · ', [domain, a.path1, a.path2].filter(Boolean).join(' › ')),
            h('div', { class: 'serp-title' }, a.headlines.slice(0, 3).join(' | ')),
            h('div', { class: 'serp-desc' }, a.descriptions.slice(0, 2).join(' '))
          ),
          h('p', { class: 'meta' }, 'Esimerkki yhdestä yhdistelmästä. Google yhdistelee otsikoita ja kuvauksia itse.'),
          h('div', { class: 'grid' }, h('div', {}, h('b', {}, 'Hakusanat'), list(a.keywords.map((k) => (k.match === 'EXACT' ? `[${k.text}]` : `"${k.text}"`)))), h('div', {}, h('b', {}, `Otsikot (${a.headlines.length})`), list(a.headlines.map((t) => `${t} (${[...t].length})`)))),
          h('div', {}, h('b', {}, 'Kuvaukset'), list(a.descriptions.map((t) => `${t} (${[...t].length})`))),
          copyBlock('Otsikot (yksi per rivi)', a.headlines.join('\n')),
          copyBlock('Kuvaukset (yksi per rivi)', a.descriptions.join('\n')),
          copyBlock('Hakusanat (yksi per rivi)', a.keywords.map((k) => (k.match === 'EXACT' ? `[${k.text}]` : `"${k.text}"`)).join('\n')),
          copyBlock('Lopullinen URL', a.finalUrl)
        )
      );
    }
    out.push(
      h(
        'div',
        { class: 'grid', style: 'margin-top:16px' },
        h('div', { class: 'card' }, h('h3', {}, 'Poissulkevat hakusanat'), g.search.negativeKeywords.length ? list(g.search.negativeKeywords) : h('p', { class: 'meta' }, 'Ei ehdotuksia.')),
        h('div', { class: 'card' }, h('h3', {}, 'Sivustolinkit'), list(g.search.sitelinks.map((l) => `${l.text}: ${l.description1} ${l.description2}`)))
      )
    );
  }
  if (g.display) {
    out.push(h('h2', {}, 'Display'));
    for (const a of g.display.ads) {
      out.push(
        h(
          'section',
          { class: 'card ad' },
          shots(c, a.assets, a.headline),
          h(
            'div',
            {},
            h('p', { class: 'meta' }, `${a.id} · ${a.angle} · ${a.businessName}`),
            copyBlock('Lyhyet otsikot', a.shortHeadlines.join('\n')),
            copyBlock('Pitkä otsikko', a.longHeadline),
            copyBlock('Kuvaukset', a.descriptions.join('\n')),
            copyBlock('Toimintakehotus', a.callToAction),
            copyBlock('Lopullinen URL', a.finalUrl),
            h('p', { class: 'meta' }, 'Kuvan alt-teksti: ', a.imageAlt),
            downloads(c, a.assets)
          )
        )
      );
    }
  }
  out.push(h('h2', {}, 'Google Ads API'), h('details', { class: 'card' }, h('summary', {}, 'Mitä API:in lähetettäisiin (ei lähetetä)'), h('pre', { class: 'json' }, JSON.stringify(g.apiPreview, null, 2))));
  return out;
}

function viewVideo(c) {
  const v = c.videos;
  if (!v) return h('p', { class: 'meta' }, (c.steps.video && c.steps.video.note) || 'Videota ei tehty.');
  if (v.pruned) return h('p', { class: 'meta' }, 'Videot on poistettu tilan säästämiseksi. Vain 10 uusimman kampanjan videot säilytetään.');
  return v.items.map((item) =>
    h(
      'section',
      { class: 'card stack', style: 'margin-bottom:16px' },
      h('h2', { style: 'margin-top:0' }, `${item.id}: ${item.headline}`),
      h('p', { class: 'meta' }, `${item.angle} · ${item.sub} · CTA: ${item.cta} · 10 s, ei ääntä`),
      h(
        'div',
        { class: 'videos' },
        Object.entries(item.files).map(([size, name]) =>
          h('figure', { style: 'margin:0' }, h('video', { src: fileUrl(c.id, name), controls: true, muted: true, playsinline: true, preload: 'metadata' }), h('figcaption', { class: 'meta' }, size, ' · ', h('a', { href: fileUrl(c.id, name) + '?download=1' }, 'Lataa MP4')))
        )
      )
    )
  );
}

function emailTemplateSection(c, title, assets, note) {
  const htmlBtn = h('button', { class: 'primary', type: 'button' }, 'Kopioi HTML-koodi');
  htmlBtn.addEventListener('click', async () => {
    const text = await (await fetch(fileUrl(c.id, assets.html))).text();
    copyText(text, htmlBtn);
  });
  return [
    h('h2', {}, title),
    h(
      'div',
      { class: 'card stack' },
      h('div', { class: 'actions' }, htmlBtn, h('a', { href: fileUrl(c.id, assets.html) + '?download=1' }, 'Lataa HTML'), h('a', { href: fileUrl(c.id, assets.text) + '?download=1' }, 'Lataa tekstiversio')),
      h('p', { class: 'meta' }, note)
    ),
    h(
      'div',
      { class: 'email-shots', style: 'margin-top:16px' },
      h('figure', { style: 'margin:0' }, h('img', { src: fileUrl(c.id, assets.desktop), alt: `${title} työpöydällä`, loading: 'lazy' }), h('figcaption', { class: 'meta' }, 'Työpöytä')),
      h('figure', { style: 'margin:0' }, h('img', { src: fileUrl(c.id, assets.mobile), alt: `${title} mobiilissa`, loading: 'lazy' }), h('figcaption', { class: 'meta' }, 'Mobiili'))
    ),
  ];
}

function viewEmail(c) {
  const e = c.email;
  if (!e) return h('p', { class: 'meta' }, (c.steps.stefu && c.steps.stefu.note) || 'Uutiskirjettä ei tehty.');
  const where = [e.assets ? 'Custobarissa' : null, e.brevo ? 'Brevossa' : null].filter(Boolean).join(' tai ');
  const out = [
    h(
      'div',
      { class: 'card stack' },
      e.sendAt ? h('p', {}, h('b', {}, 'Lähetysaika: '), fmtTime(e.sendAt), h('span', { class: 'meta' }, ` (ajasta ${where}, kokoaja ei lähetä)`)) : null,
      copyBlock('Aiherivi', e.subject),
      copyBlock('Esikatseluteksti', e.preheader),
      e.heroAsset
        ? h('div', {}, h('img', { src: fileUrl(c.id, e.heroAsset), alt: e.heroAlt || 'Pääkuva', loading: 'lazy', style: 'width:100%;height:auto;border-radius:8px' }), h('div', { class: 'actions' }, h('a', { href: fileUrl(c.id, e.heroAsset) + '?download=1' }, 'Lataa pääkuva 1200×600')))
        : null
    ),
  ];
  if (e.assets) out.push(...emailTemplateSection(c, 'Custobar-pohja', e.assets, 'Liitä HTML Custobariin. Täydennä CUSTOBAR_-paikkamerkit (lähettäjä, tietosuojaseloste) ja lähetä testikirje ennen varsinaista lähetystä.'));
  if (e.brevo) {
    out.push(...emailTemplateSection(c, 'Brevo-pohja', e.brevo.assets, 'Liitä HTML Brevon koodieditoriin (Paste your code). Vaihda alatunnisteen [Yrityksen osoite] oikeaksi. Brevo täyttää {{ mirror }}, {{ unsubscribe }} ja {{ contact.FIRSTNAME }} itse. Lähetä testikirje ennen varsinaista lähetystä.'));
    out.push(h('details', { class: 'card', style: 'margin-top:16px' }, h('summary', {}, 'Mitä Brevon API:in lähetettäisiin (ei lähetetä)'), h('pre', { class: 'json' }, JSON.stringify(e.brevo.apiPreview, null, 2))));
  }
  out.push(
    h('h2', {}, 'Segmentit'),
    h('div', { class: 'grid' }, e.segments.map((s) => h('div', { class: 'card' }, h('h3', {}, s.name), h('p', {}, s.rule), h('p', { class: 'meta' }, s.why)))),
    h('h2', {}, 'Ajastus'),
    h('ul', { class: 'card list' }, e.schedule.map((s) => h('li', {}, h('div', {}, h('b', {}, s.when), h('div', { class: 'meta' }, s.what)))))
  );
  return out;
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
  const out = [h('p', { class: 'meta' }, 'Koneelliset tarkistukset, agenttien oma tarkistuslista (laki, Metan ja Googlen käytännöt, SEO/GEO, uutiskirje) ja John Daltonin sivutarkastus.')];
  if (k.schedule && k.schedule.length) out.push(h('h2', {}, 'Aikataulu'), checkTable(k.schedule));
  if (k.imageBank && k.imageBank.length) out.push(h('h2', {}, 'Kuvapankki'), checkTable(k.imageBank));
  if (k.uploads && k.uploads.length) out.push(h('h2', {}, 'Ladatut kuvat'), checkTable(k.uploads));
  if (k.logo && k.logo.length) out.push(h('h2', {}, 'Logo'), checkTable(k.logo));
  if (k.product && k.product.length) out.push(h('h2', {}, 'Tuotetiedot'), checkTable(k.product));
  if (k.reviews && k.reviews.length) out.push(h('h2', {}, 'Arvostelut'), checkTable(k.reviews));
  if (k.brandSettings && k.brandSettings.length) out.push(h('h2', {}, 'Brändin määritykset'), checkTable(k.brandSettings));
  const rules = [...(k.metaRules || []), ...(k.googleRules || []), ...(k.emailRules || [])];
  if (rules.length) out.push(h('h2', {}, 'Brändin säännöt'), checkTable(rules));
  for (const a of k.meta || []) out.push(h('h2', {}, `Meta: ${a.adId}`), checkTable(a.items));
  if (k.metaAi && k.metaAi.length) out.push(h('h2', {}, 'Meta: Zuckerbergin tarkistuslista'), checkTable(k.metaAi));
  if (k.google && k.google.length) out.push(h('h2', {}, 'Google Ads'), checkTable(k.google));
  if (k.googleAi && k.googleAi.length) out.push(h('h2', {}, 'Google: Larryn tarkistuslista'), checkTable(k.googleAi));
  if (k.email) out.push(h('h2', {}, 'Custobar-uutiskirje'), checkTable(k.email));
  if (k.emailBrevo) out.push(h('h2', {}, 'Brevo-uutiskirje'), checkTable(k.emailBrevo));
  if (k.emailAi && k.emailAi.length) out.push(h('h2', {}, 'Uutiskirje: Stefun tarkistuslista'), checkTable(k.emailAi));
  // John Daltonin sivutarkastus samassa näkymässä mainosten ja kirjeen tarkistusten kanssa.
  out.push(h('h2', {}, 'Sivutarkastus (John Dalton)'), viewDalton(c));
  return out;
}

// ---------- reititys ----------

async function route() {
  try {
    config = config || (await api('/api/config'));
    nav.init();
    const hash = location.hash || '#/';
    const params = new URLSearchParams(hash.split('?')[1] || '');
    const m = hash.match(/^#\/k\/([\w-]+)(?:\/(\w+))?/);
    const page = (hash.match(/^#\/([a-z]*)/) || [])[1] || '';
    nav.mark(m || page === 'kampanjat' ? 'kampanjat' : page === 'kalenteri' ? 'kalenteri' : page === 'asetukset' ? 'asetukset' : 'uusi');
    if (m) await showCampaign(m[1], m[2]);
    else if (page === 'kampanjat') await showCampaigns(params);
    else if (page === 'kalenteri') await showCalendar();
    else if (page === 'asetukset' && /^#\/asetukset\/brandi\b/.test(hash)) await showBrandEdit(params.get('nimi'));
    else if (page === 'asetukset') await showSettings();
    else {
      await showHome();
    }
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
