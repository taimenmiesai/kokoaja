'use strict';

// Asetukset → Brändit → Muokkaa: brändin värit, fontit, mainoslauseet, äänensävy, kielletyt sanat,
// pakolliset maininnat, CTA-tekstit, kohdesivut ja logot. Tallennetaan kokoajan tietokantaan;
// Driven taulukko vain esitäyttää kentät. Käyttää app.js:n apureita (h, api, config, clear).

const COLOR_FIELDS = [
  ['primary', 'Pääväri', 'Korostukset, laatat ja paneelin reunaviiva, ellei lisävärejä ole annettu.'],
  ['cta', 'Korostus- tai CTA-väri', 'Bannerien ja uutiskirjeen painike.'],
  ['text', 'Tekstiväri', 'Leipäteksti.'],
  ['background', 'Taustaväri', 'Vaaleat tekstipaneelit (ellei lisäväri "Tausta-alue" korvaa sitä).'],
];
const DRIVE_COLOR = { primary: 'primary', cta: 'cta', text: 'text', background: 'background' };
const isHex = (v) => /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.test(String(v || '').trim());
const fullHex = (v) => {
  const m = String(v || '').trim().replace(/^#/, '');
  return '#' + (m.length === 3 ? [...m].map((x) => x + x).join('') : m).toUpperCase();
};
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

/** Värikenttä: värivalitsin ja HEX-teksti pysyvät samassa arvossa. */
function colorInput(id, value, onInput) {
  const text = h('input', { id, type: 'text', value: value || '', placeholder: '#RRGGBB', maxlength: 7, autocomplete: 'off', spellcheck: 'false', style: 'max-width:130px' });
  const pick = h('input', { type: 'color', 'aria-label': 'Valitse väri', value: isHex(value) ? fullHex(value) : '#ffffff', style: 'width:48px;height:42px;padding:2px;flex:none' });
  pick.addEventListener('input', () => {
    text.value = pick.value.toUpperCase();
    onInput && onInput();
  });
  text.addEventListener('input', () => {
    if (isHex(text.value)) pick.value = fullHex(text.value).toLowerCase();
    onInput && onInput();
  });
  return { text, pick, el: h('div', { class: 'actions', style: 'flex-wrap:nowrap' }, pick, text) };
}

/** Toistuvat rivit (lisävärit, lauseet, kohdesivut). */
function repeater({ items, make, addLabel, max }) {
  const list = h('div', { class: 'stack' });
  const rows = [];
  const add = h('button', { type: 'button' }, addLabel);
  const sync = () => (add.disabled = rows.length >= max);
  const push = (item) => {
    const row = make(item || {});
    const del = h('button', { type: 'button', class: 'link', 'aria-label': 'Poista rivi' }, 'Poista');
    const wrap = h('div', { class: 'brand-row' }, row.el, del);
    const entry = { row, wrap };
    del.addEventListener('click', () => {
      rows.splice(rows.indexOf(entry), 1);
      wrap.remove();
      sync();
    });
    rows.push(entry);
    list.append(wrap);
    sync();
    return row;
  };
  add.addEventListener('click', () => {
    const r = push();
    const first = r.el.querySelector('input,select');
    if (first) first.focus();
  });
  for (const it of items || []) push(it);
  sync();
  return { el: h('div', { class: 'stack' }, list, h('div', {}, add)), values: () => rows.map((e) => e.row.value()), push };
}

async function showBrandEdit(name) {
  clear();
  if (!name) {
    location.hash = '#/asetukset';
    return;
  }
  app.append(crumbs(['Etusivu', '#/'], ['Asetukset', '#/asetukset'], [name]), h('h1', {}, `Muokkaa brändiä: ${name}`), h('p', { class: 'meta' }, 'Ladataan…'));
  const data = await api('/api/brand-settings?name=' + encodeURIComponent(name));
  app.lastChild.remove();
  const saved = data.saved || {};
  const def = data.defaults || null;
  const dc = (def && def.colors) || {};
  const roles = data.roles;

  app.append(
    h(
      'p',
      { class: 'meta' },
      'Muutokset tallennetaan kokoajaan, eikä Driven taulukkoa muuteta. Ne koskevat uusia kampanjoita; jo tehdyt kampanjat pysyvät ennallaan. ',
      def
        ? `Kentät on esitäytetty Driven taulukosta (${def.sheet || def.folder.name}). Driven arvoa ei tallenneta, ellei sitä muuteta.`
        : data.driveError
          ? ''
          : data.logos
            ? 'Brändillä ei ole brändikansiota Drivessa, joten esitäyttöä ei ole.'
            : 'Google Drive ei ole yhdistetty, joten kenttiä ei esitäytetä Driven taulukosta.'
    )
  );
  if (data.driveError) app.append(h('p', { class: 'error' }, data.driveError));

  // ---------- värit ----------
  const mainColors = {};
  const colorRows = COLOR_FIELDS.map(([key, label, hint]) => {
    const driveVal = dc[DRIVE_COLOR[key]] || '';
    const c = colorInput('c-' + key, (saved.colors || {})[key] || driveVal);
    mainColors[key] = { input: c.text, driveVal };
    const reset = driveVal
      ? h('button', { type: 'button', class: 'link', onclick: () => ((c.text.value = driveVal), c.text.dispatchEvent(new Event('input'))) }, `Palauta Driven arvo ${driveVal}`)
      : null;
    return h('div', {}, h('label', { for: 'c-' + key }, label), c.el, h('p', { class: 'hint' }, hint, ' ', reset));
  });
  const roleOpts = (sel) => roles.map((r) => h('option', { value: r.key, selected: r.key === sel }, r.label));
  const roleHint = (key) => {
    const r = roles.find((x) => x.key === key) || {};
    return r.render ? `Näkyy mainoskuvissa: ${r.hint}.` : 'Menee tekoälyn ohjeeseen; nykyisissä pohjissa ei ole tälle omaa kohtaa.';
  };
  const extra = repeater({
    items: saved.extraColors || [],
    max: data.limits.extraColors,
    addLabel: 'Lisää väri',
    make: (it) => {
      const c = colorInput(null, it.hex || '');
      c.text.setAttribute('aria-label', 'Lisävärin HEX');
      const role = h('select', { 'aria-label': 'Käyttötarkoitus' }, roleOpts(it.role || 'badge'));
      const note = h('input', { type: 'text', value: it.note || '', placeholder: 'Tarkennus, esim. "vain kesäkampanjoissa"', maxlength: 120, 'aria-label': 'Käyttötarkoituksen tarkennus' });
      const hint = h('p', { class: 'hint' }, roleHint(role.value));
      role.addEventListener('change', () => (hint.textContent = roleHint(role.value)));
      return { el: h('div', { class: 'stack', style: 'flex:1' }, h('div', { class: 'brand-cols' }, c.el, role, note), hint), value: () => ({ hex: c.text.value.trim(), role: role.value, note: note.value.trim() }) };
    },
  });
  const colorsCard = h(
    'section',
    { class: 'card stack' },
    h('h2', { style: 'margin-top:0' }, 'Värit'),
    h('div', { class: 'grid' }, colorRows),
    h('h3', {}, 'Lisävärit ja niiden käyttötarkoitukset'),
    h('p', { class: 'meta' }, 'Jokaiselle lisävärille valitaan käyttötarkoitus. Jos samaa tarkoitusta on useampi, mainoskuvissa käytetään ensimmäistä.'),
    extra.el
  );

  // ---------- lauseet ----------
  const slogans = repeater({
    items: saved.slogans || [],
    max: data.limits.slogans,
    addLabel: 'Lisää lause',
    make: (it) => {
      const text = h('input', { type: 'text', value: it.text || '', maxlength: 160, placeholder: 'esim. Kalusto, joka kestää uiton', 'aria-label': 'Lause' });
      const kind = h('select', { 'aria-label': 'Tyyppi' }, h('option', { value: 'slogan', selected: it.kind !== 'promise' }, 'Mainoslause'), h('option', { value: 'promise', selected: it.kind === 'promise' }, 'Arvolupaus'));
      const mode = h('select', { 'aria-label': 'Käyttö' }, h('option', { value: 'idea', selected: it.mode !== 'exact' }, 'Ideaksi'), h('option', { value: 'exact', selected: it.mode === 'exact' }, 'Sanatarkasti'));
      return { el: h('div', { class: 'brand-cols wide-first', style: 'flex:1' }, text, kind, mode), value: () => ({ text: text.value.trim(), kind: kind.value, mode: mode.value }) };
    },
  });
  const promiseHint = def && def.promise
    ? h(
        'p',
        { class: 'hint' },
        `Driven arvolupaus: "${def.promise}" `,
        h('button', { type: 'button', class: 'link', onclick: () => slogans.push({ text: def.promise.slice(0, 160), kind: 'promise', mode: 'idea' }) }, 'Lisää listaan')
      )
    : null;
  const slogansCard = h(
    'section',
    { class: 'card stack' },
    h('h2', { style: 'margin-top:0' }, 'Mainoslauseet ja arvolupaukset'),
    h('p', { class: 'meta' }, '"Sanatarkasti" käytetään täsmälleen näin kirjoitettuna, enintään yksi lause yhdessä mainoksessa. "Ideaksi" -lauseita tekoäly saa muokata ja yhdistellä.'),
    slogans.el,
    promiseHint
  );

  // ---------- äänensävy, sanat, CTA ----------
  const tone = h('textarea', { id: 'tone', rows: 4, maxlength: 1500, placeholder: 'esim. Sinuttele. Ei huutomerkkejä. Puhu kuin kokenut kalastaja, ei myyjä.' }, saved.tone || '');
  const forbidden = h('textarea', { id: 'forbidden', rows: 4, placeholder: 'yksi per rivi, esim.\nhalpa\nedullisin' }, (saved.forbidden || []).join('\n'));
  const mandatory = h('textarea', { id: 'mandatory', rows: 3, placeholder: 'yksi per rivi, esim.\nHinnat sisältävät alv:n' }, (saved.mandatory || []).join('\n'));
  const ctas = h('textarea', { id: 'ctas', rows: 3, placeholder: 'yksi per rivi, esim.\nPyydä tarjous\nTutustu malleihin' }, (saved.ctas || []).join('\n'));
  const toneCard = h(
    'section',
    { class: 'card stack' },
    h('h2', { style: 'margin-top:0' }, 'Äänensävy ja sanasto'),
    h('div', {}, h('label', { for: 'tone' }, 'Äänensävyn lisäohje'), tone, h('p', { class: 'hint' }, 'Tarkentaa taulukon Äänensävy-välilehteä. Tekoäly noudattaa tätä ensisijaisesti.')),
    def && def.tone ? h('details', {}, h('summary', {}, 'Driven Äänensävy-välilehti'), h('pre', { class: 'hint', style: 'white-space:pre-wrap' }, def.tone)) : null,
    h('div', { class: 'grid' },
      h('div', {}, h('label', { for: 'forbidden' }, 'Kielletyt sanat ja väitteet'), forbidden, h('p', { class: 'hint' }, 'Löytyvät myös taivutettuina. Jos tekstissä on kielletty sana, agentti kirjoittaa sen kerran uudelleen ja tulos näkyy tarkistuksissa.')),
      h('div', {}, h('label', { for: 'mandatory' }, 'Pakolliset maininnat'), mandatory, h('p', { class: 'hint' }, 'Lisätään FB-tekstiin ja uutiskirjeeseen, kun ne liittyvät sisältöön.')),
      h('div', {}, h('label', { for: 'ctas' }, 'CTA-tekstit'), ctas, h('p', { class: 'hint' }, 'Bannerien painikkeet ja uutiskirjeen pääpainike, enintään 25 merkkiä. Metan painike valitaan Metan omista vaihtoehdoista.'))
    )
  );

  // ---------- kohdesivut ----------
  const pages = repeater({
    items: saved.landingPages || [],
    max: data.limits.landingPages,
    addLabel: 'Lisää kohdesivu',
    make: (it) => {
      const n = h('input', { type: 'text', value: it.name || '', maxlength: 60, placeholder: 'Nimi, esim. Tarjouspyyntö', 'aria-label': 'Kohdesivun nimi' });
      const u = h('input', { type: 'url', value: it.url || '', placeholder: 'https://…', inputmode: 'url', 'aria-label': 'Kohdesivun osoite' });
      return { el: h('div', { class: 'brand-cols half', style: 'flex:1' }, n, u), value: () => ({ name: n.value.trim(), url: u.value.trim() }) };
    },
  });
  const pagesCard = h('section', { class: 'card stack' }, h('h2', { style: 'margin-top:0' }, 'Kohdesivut'), h('p', { class: 'meta' }, 'Uusi kampanja -lomakkeen Kohdelinkki-kenttä ehdottaa näitä, kun brändi on valittu.'), pages.el);

  // ---------- fontit ----------
  const fontH = h('input', { id: 'fontH', type: 'text', value: (saved.fonts || {}).heading || (def && def.font) || '', maxlength: 60, placeholder: 'esim. Montserrat' });
  const fontB = h('input', { id: 'fontB', type: 'text', value: (saved.fonts || {}).body || (def && def.font) || '', maxlength: 60, placeholder: 'esim. Inter' });
  const radius = h('input', { id: 'btnRadius', type: 'number', min: '0', max: '40', step: '1', value: Number.isFinite(saved.buttonRadius) ? String(saved.buttonRadius) : '', placeholder: 'tyhjä = pyöreä' });
  const fontsCard = h(
    'section',
    { class: 'card stack' },
    h('h2', { style: 'margin-top:0' }, 'Fontit ja painike'),
    h('div', { class: 'grid' }, h('div', {}, h('label', { for: 'fontH' }, 'Otsikot'), fontH), h('div', {}, h('label', { for: 'fontB' }, 'Leipäteksti'), fontB)),
    h('p', { class: 'hint' }, `Google Fontsin nimi sellaisenaan. Jos fonttia ei löydy, käytetään Helveticaa tai Arialia.${def && def.font ? ` Drivessa: ${def.font}.` : ''}`),
    h('div', {}, h('label', { for: 'btnRadius' }, 'Painikkeen pyöristys (px)'), radius, h('p', { class: 'hint' }, 'Bannerien Osta nyt -painike. Esim. 4 = lähes kulmikas, tyhjä = pyöreä.'))
  );

  // ---------- logot ----------
  const logosCard = h('section', { class: 'card stack' }, h('h2', { style: 'margin-top:0' }, 'Logot'));
  const LOGO_TYPES = ['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'];
  const logoBox = (label, key, versio) => {
    const cur = data.logos && data.logos[key];
    const info = h('p', { class: 'hint' }, cur ? h('span', { class: 'saved-logo' + (/tumma/.test(versio) ? ' on-dark' : '') }, h('img', { src: cur.url, alt: label, class: 'profile-logo' }), ` ${cur.folder}/${cur.name}`) : 'Ei tallennettua logoa.');
    const input = h('input', { type: 'file', accept: LOGO_TYPES.join(','), 'aria-label': `Vaihda: ${label}` });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (!LOGO_TYPES.includes(file.type)) return (info.textContent = 'Logon pitää olla PNG, SVG, JPG tai WebP. Suositus: läpinäkyvä PNG.');
      info.textContent = 'Tallennetaan…';
      try {
        const r = await fetch('/api/drive/logo?target=' + encodeURIComponent(name) + (versio ? '&versio=' + versio : ''), { method: 'POST', headers: { 'content-type': file.type }, body: file });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || 'Lataus epäonnistui');
        info.replaceChildren(h('span', { class: 'saved-logo' + (/tumma/.test(versio) ? ' on-dark' : '') }, h('img', { src: body.logo.url, alt: label, class: 'profile-logo' }), ` Tallennettu: ${body.logo.folder}/${body.logo.name}`));
      } catch (ex) {
        info.replaceChildren(h('span', { class: 'error' }, ex.message));
      }
      input.value = '';
    });
    return h('div', {}, h('b', {}, label), info, input);
  };
  if (data.logos) logosCard.append(h('p', { class: 'meta' }, 'Logot ovat Drivessa brändikansiossa. Uusi logo tallentuu heti ja korvaa vanhan uusissa kampanjoissa.'), h('div', { class: 'grid' }, logoBox('Logo vaalealle taustalle', 'logo', ''), logoBox('Valkoinen logo tummalle taustalle', 'logoOnDark', 'tumma'), logoBox('Vaakalogo vaalealle taustalle (story)', 'logoWide', 'vaaka'), logoBox('Valkoinen vaakalogo tummalle taustalle (story)', 'logoWideOnDark', 'vaaka-tumma')));
  else logosCard.append(h('p', { class: 'meta' }, config.drive ? h('span', {}, 'Logot tallennetaan Driveen. ', h('a', { href: '/oauth/google/start' }, 'Yhdistä Google Drive'), '.') : 'Logojen tallennus vaatii Google Drive -yhteyden.'));

  // ---------- tallennus ----------
  const status = h('p', { class: 'meta', role: 'status' });
  const saveBtn = h('button', { type: 'submit', class: 'primary' }, 'Tallenna');
  const collect = () => {
    const colors = {};
    for (const [k, { input, driveVal }] of Object.entries(mainColors)) {
      const v = input.value.trim();
      if (v && !(driveVal && isHex(v) && fullHex(v) === fullHex(driveVal))) colors[k] = v;
    }
    const fonts = {};
    const df = (def && def.font) || '';
    if (fontH.value.trim() && fontH.value.trim() !== df) fonts.heading = fontH.value.trim();
    if (fontB.value.trim() && fontB.value.trim() !== df) fonts.body = fontB.value.trim();
    return {
      colors,
      extraColors: extra.values().filter((x) => x.hex || x.note),
      slogans: slogans.values().filter((x) => x.text),
      tone: tone.value.trim(),
      forbidden: lines(forbidden.value),
      mandatory: lines(mandatory.value),
      ctas: lines(ctas.value),
      landingPages: pages.values().filter((x) => x.url || x.name),
      fonts,
      buttonRadius: radius.value.trim(),
    };
  };
  const form = h(
    'form',
    { class: 'stack', novalidate: true },
    colorsCard,
    slogansCard,
    toneCard,
    pagesCard,
    fontsCard,
    logosCard,
    h('div', { class: 'card actions brand-save' }, saveBtn, h('a', { class: 'button', href: '#/?brandi=' + encodeURIComponent(name) }, 'Uusi kampanja'), status)
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const long = lines(ctas.value).filter((x) => x.length > 25);
    if (long.length) {
      status.replaceChildren(h('span', { class: 'error' }, `CTA-teksti on liian pitkä (enintään 25 merkkiä): ${long.join(', ')}`));
      ctas.focus();
      return;
    }
    saveBtn.disabled = true;
    status.textContent = 'Tallennetaan…';
    try {
      const r = await api('/api/brand-settings?name=' + encodeURIComponent(name), { method: 'PUT', body: JSON.stringify(collect()) });
      const when = new Date().toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
      status.replaceChildren(
        r.errors && r.errors.length
          ? h('span', { class: 'error' }, `Tallennettu ${when}, mutta osa jätettiin pois: ${r.errors.join(' ')}`)
          : `Tallennettu ${when}. ${r.saved ? 'Käytetään uusissa kampanjoissa.' : 'Omia määrityksiä ei ole, joten käytetään Driven tietoja.'}`
      );
    } catch (ex) {
      status.replaceChildren(h('span', { class: 'error' }, ex.message));
    } finally {
      saveBtn.disabled = false;
    }
  });
  app.append(form);
}
