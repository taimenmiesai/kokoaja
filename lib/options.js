'use strict';

// Kampanjan valinnat: kanavat ja aikataulu. Kaikki ajat ovat Suomen aikaa (Europe/Helsinki).
// Aikataulu on suunnitelma, joka näkyy materiaaleissa ja esikatseluissa. Mitään ei ajasteta
// eikä lähetetä.

const { parseImageBank } = require('./imagebank');

const TZ = 'Europe/Helsinki';

/** Valittavat kanavat. */
const CHANNELS = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_haku: 'Google-hakumainonta',
  google_display: 'Google Display',
  uutiskirje: 'Uutiskirje',
};
const ALL_CHANNELS = Object.keys(CHANNELS);
/** Kanavat, jotka kampanjassa olivat ennen valintoja. */
const LEGACY_CHANNELS = ['facebook', 'instagram', 'uutiskirje'];

/** Uutiskirjepohjat. Molemmat voi valita. */
const TEMPLATES = { custobar: 'Custobar', brevo: 'Brevo' };

/** Mainoskuvien koot kanavittain. Avain on kuvaformaatti (lib/creative.js). */
const IMAGE_SIZES = {
  facebook: { channel: 'facebook', label: 'Syöte vaaka 1200×628', on: true },
  facebook_square: { channel: 'facebook', label: 'Neliö 1080×1080', on: false },
  facebook_portrait: { channel: 'facebook', label: 'Pysty 1080×1350', on: false },
  facebook_story: { channel: 'facebook', label: 'Story ja Reels 1080×1920', on: false },
  instagram_square: { channel: 'instagram', label: 'Neliö 1080×1080', on: false },
  instagram: { channel: 'instagram', label: 'Pysty 1080×1350', on: true },
  story: { channel: 'instagram', label: 'Story ja Reels 1080×1920', on: true },
  instagram_landscape: { channel: 'instagram', label: 'Vaaka 1080×566', on: false },
  display: { channel: 'google_display', label: 'Vaaka 1200×628', on: true },
  display_square: { channel: 'google_display', label: 'Neliö 1200×1200', on: true },
  display_portrait: { channel: 'google_display', label: 'Pysty 960×1200', on: false },
  banner_300x250: { channel: 'google_display', label: 'Banneri 300×250', on: false },
  banner_336x280: { channel: 'google_display', label: 'Banneri 336×280', on: false },
  banner_728x90: { channel: 'google_display', label: 'Banneri 728×90', on: false },
  banner_300x600: { channel: 'google_display', label: 'Banneri 300×600', on: false },
  banner_160x600: { channel: 'google_display', label: 'Banneri 160×600', on: false },
  banner_320x50: { channel: 'google_display', label: 'Mobiilibanneri 320×50', on: false },
  banner_970x250: { channel: 'google_display', label: 'Banneri 970×250', on: false },
  newsletter_hero: { channel: 'uutiskirje', label: 'Pääkuva 1200×600', on: false, optional: true },
};

class OptionsError extends Error {}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Helsingin ajan ja UTC:n ero minuutteina annetulla hetkellä. */
function offsetMinutes(ms) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

/** "2026-12-07T09:00" Suomen aikaa → ISO-aika (UTC). Palauttaa null, jos aika ei kelpaa. */
function helsinkiToIso(local) {
  const m = LOCAL.exec(String(local || '').trim());
  if (!m) return null;
  const [y, mo, d, hh, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, hh, mi);
  let t = guess - offsetMinutes(guess) * 60000;
  const second = guess - offsetMinutes(t) * 60000;
  if (second !== t) t = second;
  // Hylkää olemattomat päivät (esim. 31.2.).
  if (isoToHelsinki(new Date(t).toISOString()).slice(0, 10) !== m[0].slice(0, 10)) return null;
  return new Date(t).toISOString();
}

/** ISO-aika → "2026-12-07T09:00" Suomen aikaa (lomakkeen datetime-local-kenttää varten). */
function isoToHelsinki(iso) {
  const ms = new Date(iso).getTime();
  const local = new Date(ms + offsetMinutes(ms) * 60000);
  return local.toISOString().slice(0, 16);
}

/** ISO-aika → "ma 7.12.2026 klo 9.00". */
function formatFi(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const wd = new Intl.DateTimeFormat('fi-FI', { timeZone: TZ, weekday: 'short' }).format(d);
  const [date, time] = isoToHelsinki(iso).split('T');
  const [y, mo, da] = date.split('-').map(Number);
  const [hh, mi] = time.split(':');
  return `${wd} ${da}.${mo}.${y} klo ${Number(hh)}.${mi}`;
}

const DAY = 24 * 3600 * 1000;

/** Oletusaikataulu: seuraava arkipäivä klo 9.00, kesto kaksi viikkoa, kirje alkupäivänä klo 9.00. */
function defaultSchedule(now = new Date()) {
  let day = isoToHelsinki(now.toISOString()).slice(0, 10);
  for (;;) {
    const next = new Date(Date.parse(day + 'T12:00:00Z') + DAY);
    day = next.toISOString().slice(0, 10);
    const wd = next.getUTCDay();
    if (wd !== 0 && wd !== 6) break;
  }
  const start = helsinkiToIso(`${day}T09:00`);
  const endDay = new Date(Date.parse(day + 'T12:00:00Z') + 14 * DAY).toISOString().slice(0, 10);
  return { start, end: helsinkiToIso(`${endDay}T09:00`), emailSendAt: start };
}

/**
 * Lukee lomakkeen valinnat. Puuttuvat kentät saavat oletukset, joten vanhat kutsut
 * (pelkkä osoite) toimivat edelleen. Heittää OptionsError-virheen, jos valinta ei kelpaa.
 */
function parseOptions(body = {}, now = new Date()) {
  let channels = LEGACY_CHANNELS;
  if (body.channels !== undefined) {
    if (!Array.isArray(body.channels)) throw new OptionsError('Kanavat puuttuvat.');
    channels = ALL_CHANNELS.filter((k) => body.channels.includes(k));
    if (!channels.length) throw new OptionsError('Valitse vähintään yksi kanava.');
  }

  const def = defaultSchedule(now);
  const read = (key, label, fallback) => {
    const v = body[key];
    if (v === undefined || v === null) return fallback;
    if (String(v).trim() === '') return null;
    const iso = helsinkiToIso(v);
    if (!iso) throw new OptionsError(`${label}: anna päivä ja kellonaika.`);
    return iso;
  };
  const start = read('start', 'Alku', def.start);
  if (!start) throw new OptionsError('Alku: anna päivä ja kellonaika.');
  const end = read('end', 'Loppu', body.start === undefined ? def.end : null);
  if (end && end <= start) throw new OptionsError('Loppu on ennen alkua. Tarkista aikataulu.');
  let emailSendAt = null;
  if (channels.includes('uutiskirje')) emailSendAt = read('emailSendAt', 'Uutiskirjeen lähetysaika', start) || start;

  // Uutiskirjepohjat
  let templates = [];
  if (channels.includes('uutiskirje')) {
    templates = ['custobar'];
    if (body.templates !== undefined) {
      if (!Array.isArray(body.templates)) throw new OptionsError('Uutiskirjepohja puuttuu.');
      templates = Object.keys(TEMPLATES).filter((k) => body.templates.includes(k));
      if (!templates.length) throw new OptionsError('Valitse uutiskirjeelle vähintään yksi pohja (Custobar tai Brevo).');
    }
  }

  // Kuvakoot: vain valittujen kanavien koot. Jokaiselle kuvia käyttävälle kanavalle vähintään yksi.
  const offered = Object.keys(IMAGE_SIZES).filter((k) => channels.includes(IMAGE_SIZES[k].channel));
  let sizes = offered.filter((k) => IMAGE_SIZES[k].on);
  if (body.sizes !== undefined) {
    if (!Array.isArray(body.sizes)) throw new OptionsError('Kuvakoot puuttuvat.');
    sizes = offered.filter((k) => body.sizes.includes(k));
  }
  for (const ch of channels) {
    const own = offered.filter((k) => IMAGE_SIZES[k].channel === ch && !IMAGE_SIZES[k].optional);
    if (own.length && !own.some((k) => sizes.includes(k))) throw new OptionsError(`Valitse vähintään yksi kuvakoko: ${CHANNELS[ch]}.`);
  }

  // Kuvapankki (valinnainen Google Drive -kansio)
  let imageBank = null;
  try {
    imageBank = parseImageBank(body.imageBank);
  } catch (err) {
    throw new OptionsError(err.message);
  }

  return { channels, schedule: { start, end, emailSendAt }, templates, sizes, imageBank };
}

/** Kampanjan kanavat. Ennen valintoja tehdyissä kampanjoissa ovat Meta ja uutiskirje. */
function channelsOf(c) {
  return Array.isArray(c.channels) && c.channels.length ? c.channels : LEGACY_CHANNELS;
}

/** Kampanjan kuvakoot. Vanhoissa kampanjoissa valittujen kanavien oletuskoot. */
function sizesOf(c) {
  const ch = channelsOf(c);
  if (Array.isArray(c.sizes)) return c.sizes;
  return Object.keys(IMAGE_SIZES).filter((k) => ch.includes(IMAGE_SIZES[k].channel) && IMAGE_SIZES[k].on);
}

/** Uutiskirjepohjat. Vanhoissa kampanjoissa Custobar. */
function templatesOf(c) {
  if (!channelsOf(c).includes('uutiskirje')) return [];
  return Array.isArray(c.templates) && c.templates.length ? c.templates : ['custobar'];
}

/** Aikataulun koneelliset tarkistukset (tila ok, warn tai bad). */
function checkSchedule(schedule, { createdAt }) {
  const out = [];
  if (!schedule) return out;
  const add = (status, check, note) => out.push({ status, area: 'Aikataulu', check, note });
  const { start, end, emailSendAt } = schedule;
  add(start >= createdAt ? 'ok' : 'warn', 'Alku on tulevaisuudessa', start >= createdAt ? formatFi(start) : `${formatFi(start)} on jo mennyt`);
  if (end) {
    const days = Math.round((Date.parse(end) - Date.parse(start)) / DAY);
    add(days >= 3 ? 'ok' : 'warn', 'Kampanja kestää vähintään 3 päivää', `${days} päivää`);
  } else {
    add('warn', 'Loppu on asetettu', 'Ei loppua: kampanja jatkuu, kunnes se pysäytetään käsin');
  }
  if (emailSendAt) {
    const inside = emailSendAt >= start && (!end || emailSendAt <= end);
    add(inside ? 'ok' : 'warn', 'Uutiskirje lähtee kampanja-aikana', formatFi(emailSendAt));
  }
  return out;
}

/** Aikataulu tekoälylle luettavassa muodossa. */
function describeSchedule(schedule) {
  if (!schedule) return 'Aikataulua ei annettu.';
  return [
    `Kampanja alkaa: ${formatFi(schedule.start)}`,
    `Kampanja päättyy: ${schedule.end ? formatFi(schedule.end) : 'ei päättymispäivää'}`,
    schedule.emailSendAt ? `Uutiskirje lähtee: ${formatFi(schedule.emailSendAt)}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

module.exports = {
  TZ,
  CHANNELS,
  ALL_CHANNELS,
  LEGACY_CHANNELS,
  TEMPLATES,
  IMAGE_SIZES,
  sizesOf,
  templatesOf,
  OptionsError,
  helsinkiToIso,
  isoToHelsinki,
  formatFi,
  defaultSchedule,
  parseOptions,
  channelsOf,
  checkSchedule,
  describeSchedule,
};
