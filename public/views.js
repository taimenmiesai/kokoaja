'use strict';

// Navigaatio, kampanjalista (siivous), kampanjakalenteri ja asetukset.
// Ladataan ennen app.js:ää; käyttää app.js:n apureita (h, api, badge, config) vasta kutsuttaessa.

// ---------- yhteiset ----------

const DAY_MS = 864e5;
const BRAND_COLORS = ['#2f6db5', '#c8384c', '#a86400', '#24894f', '#7356c4', '#0d7f86', '#9a4f24', '#b0306f', '#4f6b2a', '#5a5f9e'];
const MONTHS_FI = ['tammi', 'helmi', 'maalis', 'huhti', 'touko', 'kesä', 'heinä', 'elo', 'syys', 'loka', 'marras', 'joulu'];

/** Sivuston osoite → brändin nimi, kerätty kampanjoista, joiden runko kertoo nimen. */
const hostNames = {};
const hostOf = (c) => {
  try {
    return new URL(c.url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
function learnBrandNames(campaigns) {
  for (const c of campaigns) {
    const host = hostOf(c);
    if (host && c.brandName && !c.brand && !hostNames[host]) hostNames[host] = c.brandName;
  }
}

/** Kampanjan brändi: brändin nimi, kampanjarungon mainostajan nimi tai sivuston osoite ilman www-alkua. */
function brandOf(c) {
  if (c.brand) return c.brand;
  if (c.brandName) return c.brandName;
  const host = hostOf(c);
  if (host && hostNames[host]) return hostNames[host];
  return host || c.url || 'Tuntematon';
}

/** ISO-aika Suomen päiväksi (UTC-keskiyö millisekunteina), jotta päivät osuvat kalenterissa oikein. */
function helsinkiDay(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return parseDay(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(d));
}
function parseDay(s) {
  const a = String(s).split('-');
  return Date.UTC(+a[0], +a[1] - 1, +a[2]);
}
const dayStr = (t) => new Date(t).toISOString().slice(0, 10);
const fiDay = (t) => {
  const d = new Date(t);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
};
const shiftYear = (t, y) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear() + y, d.getUTCMonth(), d.getUTCDate());
};
const todayDay = () => helsinkiDay(new Date().toISOString());

/** Kalenterin palkki: alku ja loppu Suomen päivinä. Ilman aikataulua luontipäivä. */
function spanOf(c) {
  const sc = c.schedule;
  const s = helsinkiDay(sc && sc.start) ?? helsinkiDay(c.createdAt);
  let e = helsinkiDay(sc && sc.end);
  if (e === null || e < s) e = s;
  return { s, e, noSchedule: !sc, noEnd: Boolean(sc && !sc.end) };
}

/** i-pallero: syy, miksi kampanja jäi kesken. Avautuu klikkaamalla tai näppäimistöllä. */
function reasonDot(reason) {
  if (!reason) return null;
  return h('details', { class: 'why' }, h('summary', { 'aria-label': 'Miksi kampanja jäi kesken', title: reason }, 'i'), h('div', { class: 'why-pop', role: 'note' }, reason));
}

const goalLabel = (key) => ((config && config.goals.find((g) => g.key === key)) || {}).label || '';
/** Brändien vertailu ilman yhtiömuotoa ja kirjainkokoa (Uittokalusto = Uittokalusto Oy). */
const normBrand = (s) => String(s || '').trim().toLowerCase().replace(/\s+(oy|oyj|ab|ky|tmi|ltd)$/, '');
const campaignTitle = (c) => c.title || c.brand || c.url;
const isStopped = (c) => c.status === 'failed' || c.status === 'stopped';

/** Brändien värit: sama brändi saa aina saman värin (aakkosjärjestys). */
function brandColors(campaigns) {
  const names = [...new Set(campaigns.map(brandOf))].sort((a, b) => a.localeCompare(b, 'fi'));
  const out = {};
  names.forEach((n, i) => (out[n] = BRAND_COLORS[i % BRAND_COLORS.length]));
  return out;
}

// ---------- navigaatio ----------

/** Puhelimen korttinäkymä: jokainen taulukon solu saa sarakkeensa nimen. */
function labelTables(root) {
  for (const t of root.querySelectorAll('.table-wrap table')) {
    const names = [...t.querySelectorAll('thead th')].map((x) => x.textContent.trim());
    for (const r of t.querySelectorAll('tbody tr')) [...r.children].forEach((td, i) => names[i] && td.setAttribute('data-label', names[i]));
  }
}

async function logout() {
  await fetch('/api/logout', { method: 'POST' });
  location.href = '/kirjaudu';
}

const nav = {
  ready: false,
  init() {
    if (this.ready) return;
    this.ready = true;
    loadCampaigns().catch(() => {});
    const out = document.querySelector('.logout-item');
    if (config && config.login) {
      out.hidden = false;
      document.getElementById('logout').addEventListener('click', logout);
    }
  },
  /** Korostaa nykyisen sivun valikossa. */
  mark(key) {
    for (const el of document.querySelectorAll('.side [data-nav]')) {
      const on = el.dataset.nav === key;
      el.classList.toggle('active', on);
      if (el.tagName === 'A') {
        if (on) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      }
    }
  },
  /** Kampanjat-alavalikkoon brändit, joilla on kampanjoita. */
  brands(campaigns) {
    const sub = document.getElementById('sub-brands');
    if (!sub) return;
    sub.querySelectorAll('li.brand').forEach((li) => li.remove());
    const live = campaigns.filter((c) => !c.archived);
    const odottaa = live.filter((c) => c.status === 'review').length;
    const luku = document.getElementById('navluku');
    luku.hidden = !odottaa;
    luku.textContent = odottaa;
    const colors = brandColors(campaigns);
    const names = [...new Set(live.map(brandOf))].sort((a, b) => a.localeCompare(b, 'fi'));
    const last = sub.lastElementChild;
    for (const n of names) {
      sub.insertBefore(
        h('li', { class: 'brand' }, h('a', { href: '#/kampanjat?brandi=' + encodeURIComponent(n) }, h('span', { class: 'bdot', style: `background:${colors[n]}` }), n)),
        last
      );
    }
  },
};

/** Murupolku: [['Etusivu', '#/'], ['Kampanjat']] */
function crumbs(...items) {
  const out = h('nav', { class: 'crumbs', 'aria-label': 'Murupolku' });
  items.filter(Boolean).forEach(([label, href], i) => {
    if (i) out.append(' › ');
    out.append(href ? h('a', { href }, label) : h('span', { 'aria-current': 'page' }, label));
  });
  return out;
}

async function loadCampaigns() {
  const { campaigns } = await api('/api/campaigns');
  learnBrandNames(campaigns);
  nav.brands(campaigns);
  return campaigns;
}

// ---------- kampanjat: lista ja siivous ----------

async function showCampaigns(params) {
  clear();
  const showArchived = params.get('arkisto') === '1';
  const onlyBrand = params.get('brandi') || '';
  app.append(
    crumbs(['Etusivu', '#/'], ['Kampanjat', onlyBrand || showArchived ? '#/kampanjat' : null], onlyBrand ? [onlyBrand] : null, showArchived ? ['Arkistoidut'] : null),
    h('div', { class: 'sivupaa' }, h('div', {}, h('h1', { id: 'kh' }, showArchived ? 'Arkistoidut kampanjat' : onlyBrand || 'Kampanjat'), h('p', { class: 'meta', id: 'km' })), h('a', { class: 'button primary', href: '#/' }, 'Uusi kampanja')),
    h('div', { class: 'brandchips' })
  );
  const holder = h('section', { class: 'plainbox' }, h('p', { class: 'meta' }, 'Ladataan…'));
  app.append(holder);
  let all;
  try {
    all = await loadCampaigns();
  } catch (ex) {
    holder.replaceChildren(h('p', { class: 'error', role: 'alert' }, ex.message));
    return;
  }
  const colors = brandColors(all);
  const list = all.filter((c) => Boolean(c.archived) === showArchived && (!onlyBrand || normBrand(brandOf(c)) === normBrand(onlyBrand)));
  const archivedCount = all.filter((c) => c.archived).length;
  const odottaa = list.filter((c) => c.status === 'review').length;
  if (!showArchived) {
    if (odottaa) document.getElementById('kh').textContent = `${onlyBrand ? onlyBrand + ': ' : ''}${odottaa} kampanja${odottaa === 1 ? '' : 'a'} odottaa hyväksyntääsi`;
    document.getElementById('km').textContent = `Yhteensä ${list.length} kampanjaa`;
  }
  app.querySelector('.brandchips').append(h('a', { href: '#/kampanjat', class: onlyBrand ? null : 'on' }, 'Kaikki'), ...[...new Set(all.filter((c) => !c.archived).map(brandOf))].sort((a, b) => a.localeCompare(b, 'fi')).map((n) => h('a', { href: '#/kampanjat?brandi=' + encodeURIComponent(n), class: n === onlyBrand ? 'on' : null }, h('span', { class: 'bdot', style: `background:${colors[n]}` }), n)));

  const msg = h('p', { class: 'note', role: 'status', hidden: true });
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const boxes = [];
  const busy = (c) => c.status === 'running' || c.status === 'waiting';
  const allBox = h('input', { type: 'checkbox', id: 'pick-all', 'aria-label': 'Valitse kaikki' });
  const chosen = () => boxes.filter((b) => b.checked).map((b) => list.find((c) => c.id === b.value));
  const archBtn = h('button', { type: 'button', disabled: true }, showArchived ? 'Palauta valitut' : 'Arkistoi valitut');
  const delBtn = h('button', { type: 'button', class: 'danger', disabled: true }, 'Poista valitut');
  // Monista luonnokseksi: yksi valittu kampanja kopioidaan muokattavaksi luonnokseksi.
  const dupBtn = h('button', { type: 'button', disabled: true, title: 'Valitse yksi kampanja' }, 'Monista luonnokseksi');
  const confirmBar = h('div', { class: 'confirm', hidden: true, role: 'alertdialog', 'aria-labelledby': 'confirm-text' });
  const sync = () => {
    const n = chosen().length;
    archBtn.disabled = !n;
    delBtn.disabled = !n;
    dupBtn.disabled = n !== 1;
    dupBtn.title = n === 1 ? 'Kopioi syötteet uudeksi luonnokseksi, jota voi muokata ennen ajoa' : 'Valitse yksi kampanja';
    archBtn.textContent = (showArchived ? 'Palauta' : 'Arkistoi') + (n ? ` (${n})` : ' valitut');
    delBtn.textContent = 'Poista' + (n ? ` (${n})` : ' valitut');
    allBox.checked = n > 0 && n === boxes.filter((b) => !b.disabled).length;
    allBox.indeterminate = n > 0 && !allBox.checked;
    confirmBar.hidden = true;
  };
  allBox.addEventListener('change', () => {
    for (const b of boxes) if (!b.disabled) b.checked = allBox.checked;
    sync();
  });

  const done = (text) => {
    sessionStorage.setItem('kokoaja.flash', text);
    showCampaigns(params);
  };

  archBtn.addEventListener('click', async () => {
    const picked = chosen();
    archBtn.disabled = true;
    err.hidden = true;
    const failed = [];
    for (const c of picked) {
      try {
        await api(`/api/campaigns/${encodeURIComponent(c.id)}/archive`, { method: 'POST', body: JSON.stringify({ archived: !showArchived }) });
      } catch (ex) {
        failed.push(`${campaignTitle(c)}: ${ex.message}`);
      }
    }
    const ok = picked.length - failed.length;
    const text = `${ok} kampanja${ok === 1 ? '' : 'a'} ${showArchived ? 'palautettu' : 'arkistoitu'}.` + (failed.length ? ` Ei onnistunut: ${failed.join(' ')}` : '');
    done(text);
  });

  dupBtn.addEventListener('click', () => {
    const [c] = chosen();
    if (c) duplicateCampaign(c.id, dupBtn, err);
  });

  delBtn.addEventListener('click', () => {
    const picked = chosen();
    const videos = picked.filter((c) => c.hasVideos);
    const n = picked.length - videos.length;
    confirmBar.replaceChildren(
      h(
        'p',
        { id: 'confirm-text' },
        n
          ? `Poistetaanko ${n} kampanja${n === 1 ? '' : 'a'} pysyvästi? Kampanjat ja niiden kuvat poistuvat kokoajasta. Drive-kansioihin ei kosketa.`
          : 'Valituissa kampanjoissa on videoita, joita ei poisteta. Arkistoi ne poistamisen sijaan.',
        videos.length && n ? ` ${videos.length} videollista kampanjaa jätetään poistamatta.` : ''
      ),
      h(
        'div',
        { class: 'actions' },
        n
          ? h(
              'button',
              {
                type: 'button',
                class: 'danger',
                onclick: async (e) => {
                  e.target.disabled = true;
                  const failed = [];
                  for (const c of picked.filter((x) => !x.hasVideos)) {
                    try {
                      await api(`/api/campaigns/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
                    } catch (ex) {
                      failed.push(`${campaignTitle(c)}: ${ex.message}`);
                    }
                  }
                  const ok = n - failed.length;
                  done(`${ok} kampanja${ok === 1 ? '' : 'a'} poistettu.` + (videos.length ? ` ${videos.length} videollista jätettiin.` : '') + (failed.length ? ` Ei onnistunut: ${failed.join(' ')}` : ''));
                },
              },
              'Poista pysyvästi'
            )
          : null,
        h('button', { type: 'button', onclick: () => (confirmBar.hidden = true) }, 'Peruuta')
      )
    );
    confirmBar.hidden = false;
    confirmBar.querySelector('button').focus();
  });

  const flash = sessionStorage.getItem('kokoaja.flash');
  if (flash) {
    sessionStorage.removeItem('kokoaja.flash');
    msg.textContent = flash;
    msg.hidden = false;
  }

  holder.replaceChildren();
  if (!list.length) {
    holder.append(
      msg,
      h(
        'p',
        { class: 'empty' },
        showArchived ? 'Ei arkistoituja kampanjoita.' : all.length ? 'Ei kampanjoita tällä rajauksella.' : 'Ei vielä kampanjoita. ',
        !showArchived && !all.length ? h('a', { href: '#/' }, 'Tee ensimmäinen kampanja') : null
      )
    );
  } else {
    holder.append(
      msg,
      err,
      h('div', { class: 'toolbar' }, h('label', { class: 'check', for: 'pick-all' }, allBox, 'Valitse kaikki'), h('div', { class: 'actions' }, dupBtn, archBtn, delBtn)),
      confirmBar,
      h('div', { class: 'table-wrap kamp-wrap' }, h('table', { class: 'kamp' },
        h('thead', {}, h('tr', {}, h('th', { class: 'c1' }), h('th', {}, 'Kampanja'), h('th', {}, 'Brändi'), h('th', {}, 'Kampanja-aika'), h('th', {}, 'Tila'))),
        h('tbody', {}, list.map((c) => {
          const b = h('input', { type: 'checkbox', value: c.id, id: `pick-${c.id}`, 'aria-label': `Valitse ${campaignTitle(c)}`, disabled: busy(c) });
          b.addEventListener('change', sync);
          boxes.push(b);
          const sc = spanOf(c);
          return h('tr', { class: c.status === 'review' ? 'uusi' : null }, h('td', { class: 'c1' }, b), h('td', {}, h('a', { href: `#/k/${c.id}` }, campaignTitle(c)), h('small', {}, [c.status === 'draft' && c.draftOf ? `kopio: ${c.draftOf.title}` : (c.channels || []).map(channelLabel).join(', '), c.theme && `teema: ${c.theme}`, c.hasVideos && 'sisältää videoita'].filter(Boolean).join(' · '))),
            h('td', { 'data-label': 'Brändi' }, h('span', {}, h('span', { class: 'bdot', style: `background:${colors[brandOf(c)]}` }), brandOf(c))),
            h('td', { 'data-label': 'Kampanja-aika' }, c.schedule ? `${fiDay(sc.s)}${sc.e !== sc.s ? ' – ' + fiDay(sc.e) : ''}` : `luotu ${fmtDate(c.createdAt)}`),
            h('td', { class: 'tila', 'data-label': 'Tila' }, h('span', { class: 'badges' }, badge(c.status), reasonDot(c.reason))));
        }))))
    );
  }
  holder.append(
    h(
      'p',
      { class: 'hint', style: 'margin-top:12px' },
      showArchived
        ? h('a', { href: '#/kampanjat' }, '← Takaisin kampanjoihin')
        : archivedCount
          ? h('a', { href: '#/kampanjat?arkisto=1' }, `Näytä arkistoidut (${archivedCount})`)
          : 'Arkistoidut kampanjat piilotetaan listasta ja kalenterista, ja ne voi palauttaa. Poisto on pysyvä. Videollisia kampanjoita ei poisteta.'
    )
  );
}

// ---------- kalenteri ----------

const calState = { view: 'cal', preset: null, from: null, to: null, cmp: false, off: {}, sel: null };

function calPresets() {
  const t = todayDay();
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const monthStart = (yy, mm) => Date.UTC(yy, mm, 1);
  const monthEnd = (yy, mm) => Date.UTC(yy, mm + 1, 0);
  const p = (label, a, b) => ({ label, v: `${dayStr(a)}|${dayStr(b)}` });
  return [
    p('Tämä ja seuraava kuukausi', monthStart(y, m), monthEnd(y, m + 1)),
    p('Edelliset 3 kuukautta', monthStart(y, m - 2), monthEnd(y, m)),
    p(`Black Friday -kausi ${y}`, Date.UTC(y, 10, 16), Date.UTC(y, 11, 20)),
    p(`Talvi ${y} (tammi–helmi)`, Date.UTC(y, 0, 1), monthEnd(y, 1)),
    p(`Kevät ${y} (maalis–touko)`, Date.UTC(y, 2, 1), Date.UTC(y, 4, 31)),
    p(`Kesä ${y} (kesä–elo)`, Date.UTC(y, 5, 1), Date.UTC(y, 7, 31)),
    p(`Syksy ${y} (syys–marras)`, Date.UTC(y, 8, 1), Date.UTC(y, 10, 30)),
    p(`Koko vuosi ${y}`, Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)),
    p(`Koko vuosi ${y - 1}`, Date.UTC(y - 1, 0, 1), Date.UTC(y - 1, 11, 31)),
  ];
}

/**
 * Aikajanan veto hiirellä vaakatasossa. Kosketus ja ohjauslevy vierittävät selaimen omalla tavalla.
 * Lyhyt painallus on klikkaus (avaa kampanjan), yli 5 px:n veto ei avaa mitään.
 */
function dragPan(wr) {
  let x0 = 0;
  let left0 = 0;
  let id = null;
  let moved = false;
  wr.classList.add('draggable');
  wr.addEventListener('pointerdown', (e) => {
    moved = false;
    if (e.pointerType !== 'mouse' || e.button !== 0 || wr.scrollWidth <= wr.clientWidth) return;
    id = e.pointerId;
    x0 = e.clientX;
    left0 = wr.scrollLeft;
  });
  wr.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0;
    if (!moved && Math.abs(dx) < 5) return;
    if (!moved) {
      moved = true;
      wr.setPointerCapture(id);
      wr.classList.add('dragging');
    }
    wr.scrollLeft = left0 - dx;
    e.preventDefault();
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    wr.classList.remove('dragging');
  };
  wr.addEventListener('pointerup', end);
  wr.addEventListener('pointercancel', end);
  // Vedon jälkeinen klikkaus ei avaa kampanjaa.
  wr.addEventListener(
    'click',
    (e) => {
      if (!moved) return;
      moved = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true
  );
}

async function showCalendar() {
  clear();
  const head = h('div', { class: 'pagehead calhead' }, h('div', {}, h('h1', {}, 'Kalenteri'), h('p', { class: 'meta' }, 'Kampanjat brändeittäin. Vedä aikajanaa hiirellä sivuttain, klikkaa kampanjaa nähdäksesi tiedot.')));
  app.append(head);
  let all;
  try {
    all = await loadCampaigns();
  } catch (ex) {
    app.append(h('p', { class: 'error', role: 'alert' }, ex.message));
    return;
  }
  const items = all.filter((c) => !c.archived).map((c) => ({ ...c, who: brandOf(c), ...spanOf(c) }));
  const colors = brandColors(all);
  const brands = [...new Set(items.map((c) => c.who))].sort((a, b) => a.localeCompare(b, 'fi'));
  const presets = calPresets();
  if (!calState.from) {
    calState.preset = presets[0].v;
    [calState.from, calState.to] = presets[0].v.split('|');
  }

  // Näkymä
  const vCal = h('button', { type: 'button', 'aria-pressed': String(calState.view === 'cal') }, 'Kalenteri');
  const vList = h('button', { type: 'button', 'aria-pressed': String(calState.view === 'list') }, 'Lista');
  const tabs = h('div', { class: 'viewtabs', role: 'group', 'aria-label': 'Näkymä' }, vCal, vList);

  // Ohjaimet
  const whoBoxes = brands.map((b) => {
    const x = h('input', { type: 'checkbox', 'data-who': b, checked: !calState.off[b] });
    x.addEventListener('change', () => {
      calState.off[b] = !x.checked;
      render();
    });
    return h('label', { class: 'pill' }, x, h('span', { class: 'swatch', style: `background:${colors[b]}` }), b);
  });
  const preset = h('select', { 'aria-label': 'Valmis aikaväli' }, presets.map((p) => h('option', { value: p.v }, p.label)), h('option', { value: 'custom' }, 'Oma valinta'));
  preset.value = presets.some((p) => p.v === calState.preset) ? calState.preset : 'custom';
  const from = h('input', { type: 'date', value: calState.from });
  const to = h('input', { type: 'date', value: calState.to });
  const cmp = h('input', { type: 'checkbox', checked: calState.cmp });
  preset.addEventListener('change', () => {
    calState.preset = preset.value;
    if (preset.value === 'custom') return;
    [from.value, to.value] = preset.value.split('|');
    render();
  });
  for (const el of [from, to])
    el.addEventListener('change', () => {
      preset.value = 'custom';
      calState.preset = 'custom';
      render();
    });
  cmp.addEventListener('change', render);
  // Edellinen / seuraava jakso (saman pituinen) ja paluu tähän päivään.
  const step = (dir) => {
    const a = parseDay(from.value);
    const b = parseDay(to.value);
    if (Number.isNaN(a) || Number.isNaN(b) || a > b) return;
    const len = b - a + DAY_MS;
    from.value = dayStr(a + dir * len);
    to.value = dayStr(b + dir * len);
    preset.value = 'custom';
    calState.preset = 'custom';
    render();
  };
  const prevBtn = h('button', { type: 'button', class: 'iconbtn', title: 'Edellinen jakso', 'aria-label': 'Edellinen jakso', onclick: () => step(-1) }, '‹');
  const nextBtn = h('button', { type: 'button', class: 'iconbtn', title: 'Seuraava jakso', 'aria-label': 'Seuraava jakso', onclick: () => step(1) }, '›');
  const todayBtn = h(
    'button',
    {
      type: 'button',
      onclick: () => {
        preset.value = presets[0].v;
        calState.preset = presets[0].v;
        [from.value, to.value] = presets[0].v.split('|');
        render();
      },
    },
    'Tänään'
  );

  const ctl = h(
    'div',
    { class: 'calctl' },
    brands.length ? h('fieldset', {}, h('legend', {}, 'Näytä'), whoBoxes) : null,
    h('fieldset', {}, h('legend', {}, 'Aikaväli'), h('span', { class: 'stepper' }, prevBtn, todayBtn, nextBtn), preset, h('label', {}, 'Alku ', from), h('label', {}, 'Loppu ', to)),
    h('fieldset', {}, h('legend', {}, 'Vertailu'), h('label', { class: 'switch' }, cmp, 'Vertaa edelliseen vuoteen'))
  );
  const legend = h(
    'div',
    { class: 'cal-legend' },
    h('span', {}, h('i', { class: 'lg-real' }), 'Kampanja-aika'),
    h('span', {}, h('i', { class: 'lg-stop' }), 'Jäi kesken (i = syy)'),
    h('span', {}, h('i', { class: 'lg-noend' }), 'Ei aikataulua (luontipäivä)'),
    h('span', {}, h('i', { class: 'cal-today', style: 'position:static;display:inline-block;height:12px' }), `Tänään ${fiDay(todayDay()).replace(/\.\d{4}$/, '.')}`),
    h('span', {}, h('i', { class: 'lg-mail' }, '✉'), 'Uutiskirjeen lähetyspäivä')
  );
  const cals = h('div', {});
  const detail = h('aside', { class: 'caldetail', hidden: true, tabindex: '-1', 'aria-label': 'Valitun kampanjan tiedot' });
  const cmpWrap = h('div', { hidden: true }, h('h3', {}, 'Vertailu: kampanjapäivät valitulla aikavälillä'), h('p', { class: 'meta' }, 'Kesken jääneitä kampanjoita ei lasketa.'));
  const cmpTable = h('table', { class: 'cmp' });
  cmpWrap.append(h('div', { class: 'table-wrap' }, cmpTable));
  const calBox = h('div', { class: 'calbox' }, h('div', { class: 'calmain' }, legend, cals, cmpWrap), detail);
  const listBox = h('div', { class: 'archive' });

  const setView = (v) => {
    calState.view = v;
    vCal.setAttribute('aria-pressed', String(v === 'cal'));
    vList.setAttribute('aria-pressed', String(v === 'list'));
    calBox.hidden = v !== 'cal';
    listBox.hidden = v !== 'list';
  };
  vCal.addEventListener('click', () => setView('cal'));
  vList.addEventListener('click', () => setView('list'));

  if (!items.length) {
    app.append(h('section', { class: 'card' }, h('p', { class: 'empty' }, 'Ei vielä kampanjoita kalenterissa. ', h('a', { href: '#/' }, 'Tee uusi kampanja'))));
    return;
  }
  head.append(tabs);
  app.append(ctl, calBox, listBox);
  setView(calState.view);

  const on = (w) => !calState.off[w];
  const inRange = (c, a, b) => c.e >= a && c.s <= b;

  function detailRows(c) {
    const rows = [
      ['Brändi', c.who],
      ['Kampanja-aika', c.noSchedule ? `Ei aikataulua, luotu ${fiDay(c.s)}` : `${fiDay(c.s)}${c.e !== c.s ? ' – ' + fiDay(c.e) : ''}${c.noEnd ? ' (ei loppupäivää)' : ''}`],
      c.schedule && c.schedule.emailSendAt && (c.channels || []).includes('uutiskirje') && ['Uutiskirje lähtee', fmtTime(c.schedule.emailSendAt)],
      c.channels && c.channels.length && ['Kanavat', c.channels.map(channelLabel).join(', ')],
      goalLabel(c.goal) && ['Tavoite', goalLabel(c.goal)],
      c.theme && ['Teema', c.theme],
      ['Tila', badge(c.status)],
      c.reason && ['Miksi kesken', c.reason],
      ['Luotu', fmtDate(c.createdAt)],
    ].filter(Boolean);
    return h('dl', {}, rows.map(([k, v]) => h('div', { class: 'rivi' }, h('dt', {}, k), h('dd', {}, v))));
  }

  function hideDetail() {
    calState.sel = null;
    detail.hidden = true;
    calBox.classList.remove('has-detail');
  }

  function show(c, scroll = true) {
    calState.sel = c.id;
    detail.hidden = false;
    calBox.classList.add('has-detail');
    detail.style.setProperty('--c', colors[c.who]);
    // Saman brändin kampanjat vuotta aiemmin (±2 viikkoa).
    const pa = shiftYear(c.s, -1) - 14 * DAY_MS;
    const pb = shiftYear(c.e, -1) + 14 * DAY_MS;
    const ago = items.filter((x) => x.id !== c.id && x.who === c.who && inRange(x, pa, pb));
    const dupErr = h('span', { class: 'error', role: 'alert', hidden: true });
    const dupBtn = h('button', { type: 'button', title: 'Kopioi syötteet uudeksi luonnokseksi, jota voi muokata ennen ajoa' }, 'Monista luonnokseksi');
    dupBtn.addEventListener('click', () => duplicateCampaign(c.id, dupBtn, dupErr));
    detail.replaceChildren(
      h('div', { class: 'cd-head' }, h('p', { class: 'brandpill' }, h('span', { class: 'bdot', style: `background:${colors[c.who]}` }), c.who), h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Sulje tiedot', title: 'Sulje', onclick: () => (hideDetail(), render(true)) }, '×')),
      h('h4', {}, campaignTitle(c)),
      detailRows(c),
      h(
        'div',
        { class: 'cd-ago' },
        h('b', {}, 'Vuosi sitten'),
        ago.length
          ? h('ul', { class: 'plain' }, ago.map((x) => h('li', {}, h('a', { href: `#/k/${x.id}` }, campaignTitle(x)), ` · ${fiDay(x.s)}${x.e !== x.s ? '–' + fiDay(x.e) : ''}`)))
          : h('p', { class: 'meta' }, 'Ei saman brändin kampanjaa samaan aikaan vuotta aiemmin.')
      ),
      h('div', { class: 'actions' }, h('a', { class: 'button primary', href: `#/k/${c.id}` }, 'Avaa kampanja'), dupBtn),
      dupErr
    );
    render(true);
    if (scroll) detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function buildCal(a, b, title) {
    const n = Math.round((b - a) / DAY_MS) + 1;
    const root = h('div', { class: 'calwrap' });
    const cal = h('div', { class: 'cal', style: `--n:${n};--minw:${120 + n * 18}px` });
    root.append(cal);
    cal.append(h('div', { class: 'cal-title' }, title));
    const days = h('div', { class: 'days' });
    for (let i = 0; i < n; i++) {
      const t = a + i * DAY_MS;
      const d = new Date(t);
      const dow = d.getUTCDay();
      const cls = [dow === 0 || dow === 6 ? 'wknd' : '', d.getUTCDate() === 1 || i === 0 ? 'mstart' : ''].filter(Boolean).join(' ');
      days.append(h('div', { class: cls || null }, d.getUTCDate() === 1 || i === 0 ? [String(d.getUTCDate()), h('br'), MONTHS_FI[d.getUTCMonth()]] : String(d.getUTCDate())));
    }
    cal.append(h('div', { class: 'cal-head' }, h('div', {}), days));
    const today = todayDay();
    let any = false;
    for (const w of brands) {
      if (!on(w)) continue;
      any = true;
      const track = h('div', { class: 'track' });
      const lane = h('div', { class: 'cal-lane' }, h('div', { class: 'lname' }, h('span', { class: 'bdot', style: `background:${colors[w]}` }), w), track);
      // Kampanjat ja uutiskirjeiden lähetyspäivät (pyöreä merkki omalla rivillään, kuten arkistosivulla).
      const mine = [];
      for (const c of items.filter((x) => x.who === w)) {
        if (inRange(c, a, b)) mine.push({ c, s: c.s, e: c.e });
        const mail = c.schedule && c.schedule.emailSendAt && (c.channels || []).includes('uutiskirje') ? helsinkiDay(c.schedule.emailSendAt) : null;
        if (mail !== null && mail >= a && mail <= b) mine.push({ c, s: mail, e: mail, mail: true });
      }
      mine.sort((x, y) => x.s - y.s || (x.mail ? 1 : -1));
      const rows = [];
      for (const it of mine) {
        const c = it.c;
        const s = Math.max(it.s, a);
        const e = Math.min(it.e, b);
        let r = 0;
        while (rows[r] !== undefined && rows[r] >= s) r++;
        rows[r] = it.mail ? s + DAY_MS : e;
        const pos = `--c:${colors[w]};left:${((s - a) / DAY_MS / n) * 100}%;top:${8 + r * 26}px`;
        if (it.mail) {
          const label = `Uutiskirje lähtee ${fmtTime(c.schedule.emailSendAt)}: ${campaignTitle(c)}`;
          track.append(h('button', { type: 'button', class: 'cal-mail' + (calState.sel === c.id ? ' sel' : ''), style: pos, title: label, 'aria-label': `${w}: ${label}`, onclick: () => show(c) }, '✉'));
          continue;
        }
        const stopped = isStopped(c);
        const range = c.noSchedule ? `luotu ${fiDay(c.s)}` : `${fiDay(c.s)}–${fiDay(c.e)}`;
        const label = `${campaignTitle(c)} (${range})${stopped ? ` – jäi kesken: ${c.reason || ''}` : ''}`;
        track.append(
          h(
            'button',
            {
              type: 'button',
              class: ['cal-bar', stopped && 'stop', c.noSchedule && 'noend', calState.sel === c.id && 'sel'].filter(Boolean).join(' '),
              style: `${pos};width:calc(${(((e - s) / DAY_MS + 1) / n) * 100}% - 2px)`,
              title: label,
              'aria-label': `${w}: ${label}`,
              onclick: () => show(c),
            },
            stopped ? h('span', { class: 'bar-i', 'aria-hidden': 'true' }, 'i') : null,
            campaignTitle(c)
          )
        );
      }
      track.style.minHeight = `${16 + Math.max(1, rows.length) * 26}px`;
      if (today >= a && today <= b) track.append(h('div', { class: 'cal-today', style: `left:${((today - a) / DAY_MS / n) * 100 + (0.5 / n) * 100}%` }));
      cal.append(lane);
    }
    if (!any) cal.append(h('div', { class: 'calempty' }, 'Valitse vähintään yksi brändi.'));
    return root;
  }

  const campaignDays = (w, a, b) => {
    const set = new Set();
    for (const c of items) {
      if (c.who !== w || isStopped(c)) continue;
      for (let t = Math.max(c.s, a); t <= Math.min(c.e, b); t += DAY_MS) set.add(t);
    }
    return set.size;
  };
  const count = (w, a, b) => items.filter((c) => c.who === w && !isStopped(c) && inRange(c, a, b)).length;

  function renderList(a, b) {
    const rows = items.filter((c) => on(c.who) && inRange(c, a, b)).sort((x, y) => y.s - x.s);
    if (!rows.length) {
      listBox.replaceChildren(h('p', { class: 'calempty' }, 'Ei kampanjoita valitulla aikavälillä.'));
      return;
    }
    listBox.replaceChildren(
      ...rows.map((c) =>
        h(
          'details',
          {},
          h(
            'summary',
            {},
            h('span', { class: 'date' }, fiDay(c.s)),
            h('span', { class: 'who' }, h('span', { class: 'bdot', style: `background:${colors[c.who]}` }), c.who),
            h('span', { class: 'theme' }, campaignTitle(c)),
            h('span', { class: 'badges' }, badge(c.status), reasonDot(c.reason), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))
          ),
          detailRows(c),
          h('p', { style: 'margin:0;padding:0 16px 16px' }, h('a', { href: `#/k/${c.id}` }, 'Avaa kampanja →'))
        )
      )
    );
  }

  function render(keepDetail) {
    calState.from = from.value;
    calState.to = to.value;
    calState.cmp = cmp.checked;
    const a = parseDay(from.value);
    const b = parseDay(to.value);
    if (!(a <= b) || Number.isNaN(a) || Number.isNaN(b)) {
      cals.replaceChildren(h('div', { class: 'calempty' }, 'Alkupäivän pitää olla ennen loppupäivää.'));
      listBox.replaceChildren();
      return;
    }
    if ((b - a) / DAY_MS > 731) {
      cals.replaceChildren(h('div', { class: 'calempty' }, 'Valitse enintään kahden vuoden aikaväli.'));
      return;
    }
    cals.replaceChildren(buildCal(a, b, `${fiDay(a)} – ${fiDay(b)}`));
    const pa = shiftYear(a, -1);
    const pb = shiftYear(b, -1);
    if (cmp.checked) cals.append(buildCal(pa, pb, `Edellinen vuosi: ${fiDay(pa)} – ${fiDay(pb)}`));
    // Vieritä tämä päivä näkyviin ja pidä kalenterit samassa kohdassa.
    const today = todayDay();
    const frac = today >= a && today <= b ? (today - a) / (b - a + DAY_MS) : 0;
    const wraps = [...cals.querySelectorAll('.calwrap')];
    for (const wr of wraps) {
      if (!keepDetail && wr.scrollWidth > wr.clientWidth && frac > 0) wr.scrollLeft = Math.max(0, 120 + frac * (wr.firstChild.scrollWidth - 120) - wr.clientWidth / 2);
      wr.addEventListener('scroll', () => wraps.forEach((o) => o !== wr && Math.abs(o.scrollLeft - wr.scrollLeft) > 1 && (o.scrollLeft = wr.scrollLeft)));
      dragPan(wr);
    }
    cmpWrap.hidden = !cmp.checked;
    if (cmp.checked) {
      const ya = new Date(a).getUTCFullYear();
      const yb = new Date(pa).getUTCFullYear();
      cmpTable.replaceChildren(
        h('thead', {}, h('tr', {}, h('th', {}), h('th', { class: 'num' }, `Kampanjoita ${ya}`), h('th', { class: 'num' }, 'Kampanjapäiviä'), h('th', { class: 'num' }, `Kampanjoita ${yb}`), h('th', { class: 'num' }, 'Kampanjapäiviä'), h('th', { class: 'num' }, 'Muutos (pv)'))),
        h(
          'tbody',
          {},
          brands.filter(on).map((w) => {
            const x = campaignDays(w, a, b);
            const y = campaignDays(w, pa, pb);
            const dd = x - y;
            return h('tr', {}, h('td', {}, h('span', { class: 'bdot', style: `background:${colors[w]}` }), w), h('td', { class: 'num' }, count(w, a, b)), h('td', { class: 'num' }, x), h('td', { class: 'num' }, count(w, pa, pb)), h('td', { class: 'num' }, y), h('td', { class: 'num' }, (dd > 0 ? '+' : '') + dd));
          })
        )
      );
    }
    labelTables(cmpWrap);
    if (!keepDetail && calState.sel) {
      const c = items.find((x) => x.id === calState.sel);
      if (!c || !on(c.who) || !inRange(c, a, b)) hideDetail();
    }
    renderList(a, b);
  }

  render();
  const pre = calState.sel && items.find((x) => x.id === calState.sel);
  if (pre && on(pre.who)) show(pre, false);
}

// ---------- asetukset ----------

async function showSettings() {
  clear();
  app.append(crumbs(['Etusivu', '#/'], ['Asetukset']), h('h1', {}, 'Asetukset'));
  const drive = config.drive ? await api('/api/drive/status').catch(() => ({ configured: true, connected: false })) : { configured: false, connected: false };
  const driveCard = h(
    'section',
    { class: 'card stack' },
    h('h2', { style: 'margin-top:0' }, 'Google Drive'),
    !drive.configured
      ? h('p', { class: 'meta' }, 'Drive ei ole käytössä: palvelimelta puuttuu GOOGLE_CLIENT_ID tai GOOGLE_CLIENT_SECRET.')
      : drive.connected
        ? [
            h('p', {}, `Yhdistetty${drive.email ? ` (${drive.email})` : ''}. Brändikansiot, logot ja ladatut kuvat luetaan ja tallennetaan Driveen.`),
            h('div', { class: 'actions' }, h('a', { class: 'button', href: '/oauth/google/start' }, 'Yhdistä uudelleen')),
          ]
        : [h('p', {}, 'Ei yhdistetty. Drive tarvitaan brändin nimellä tehtäviin kampanjoihin, logoihin ja kuvien lataukseen.'), h('div', { class: 'actions' }, h('a', { class: 'button primary', href: '/oauth/google/start' }, 'Yhdistä Google Drive'))]
  );
  const brandsCard = h('section', { class: 'card stack' }, h('h2', { style: 'margin-top:0' }, 'Brändit'), h('p', { class: 'meta' }, 'Ladataan…'));
  // Agentit-osio piilotettu (käyttäjä 13.12.: tarpeeton).
  const account = config.login
    ? h('section', { class: 'card stack' }, h('h2', { style: 'margin-top:0' }, 'Kirjautuminen'), h('p', { class: 'meta' }, 'Kirjautuminen on voimassa 30 päivää tässä selaimessa. Salasanan vaihto (SITE_PASSWORD Renderissä) kirjaa kaikki selaimet ulos.'), h('div', { class: 'actions' }, h('button', { type: 'button', onclick: logout }, 'Kirjaudu ulos')))
    : h('section', { class: 'card stack' }, h('h2', { style: 'margin-top:0' }, 'Kirjautuminen'), h('p', { class: 'note' }, 'Sivustolla ei ole salasanaa (SITE_PASSWORD puuttuu), joten se on avoin kaikille, jotka tietävät osoitteen.'));
  app.append(h('div', { class: 'stack' }, driveCard, brandsCard, account));
  try {
    const { brands, driveError } = await api('/api/brands');
    brandsCard.lastChild.remove();
    if (driveError) brandsCard.append(h('p', { class: 'error' }, driveError));
    if (!brands.length) brandsCard.append(h('p', { class: 'meta' }, 'Ei vielä brändejä. Brändikansiot tekee Toni (Brändin rakennuspalikat -taulukko).'));
    else
      brandsCard.append(
        h('p', { class: 'meta' }, 'Nämä brändit voi valita Uusi kampanja -lomakkeella.'),
        h(
          'ul',
          { class: 'list' },
          brands.map((b) =>
            h(
              'li',
              {},
              h('div', {}, h('b', {}, b.name), h('div', { class: 'meta' }, [b.drive ? 'brändikansio Drivessa' : 'ei brändikansiota', b.edited ? 'omat määritykset' : '', b.campaigns ? `${b.campaigns} kampanja${b.campaigns > 1 ? 'a' : ''}` : ''].filter(Boolean).join(' · '))),
              h('div', { class: 'actions' }, b.campaigns ? h('a', { href: '#/kampanjat?brandi=' + encodeURIComponent(b.name) }, 'Kampanjat') : null, h('a', { class: 'button', href: '#/asetukset/brandi?nimi=' + encodeURIComponent(b.name) }, 'Muokkaa'), h('a', { class: 'button', href: '#/?brandi=' + encodeURIComponent(b.name) }, 'Uusi kampanja'))
            )
          )
        )
      );
  } catch (ex) {
    brandsCard.lastChild.replaceWith(h('p', { class: 'error' }, ex.message));
  }
}
