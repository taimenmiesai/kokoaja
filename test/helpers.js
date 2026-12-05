'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const SITE = path.join(__dirname, 'fixtures', 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml' };

/** Paikallinen testisivusto. Kaikki polut palauttavat etusivun, jos tiedostoa ei ole. */
function serveSite() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(SITE, p === '/' ? 'index.html' : p);
    if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(SITE, 'index.html');
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

/** Claude-korvike: palauttaa valmiit vastaukset skeeman mukaan ja tallentaa kutsut. */
function fakeClaude(origin) {
  const calls = [];
  const out = {
    strategy: {
      brandName: 'Puuverstas',
      siteSummary: 'Puuverstas tekee käsin huonekaluja Tampereella.',
      offering: 'Käsintehdyt tammipöydät',
      coreMessage: 'Käsintehty tammipöytä Tampereen verstaalta kuudessa viikossa.',
      angles: [
        { name: 'Käsityö', message: 'Jokainen pöytä tehdään tilauksesta.', why: 'Sivusto korostaa käsityötä.' },
        { name: 'Kotimainen tammi', message: 'Suomalaista tammea.', why: 'Materiaali on sivuston pääviesti.' },
      ],
      focusKeyword: 'tammipöytä',
      secondaryKeywords: ['käsintehty ruokapöytä', 'koivutuoli'],
      aiSummary: 'Puuverstas tekee Tampereella tilauksesta käsin tammipöytiä, toimitusaika kuusi viikkoa.',
      landingPages: [
        { url: origin + '/mallisto', title: 'Mallisto', why: 'Näyttää pöydät.' },
        { url: 'https://example.com/muu', title: 'Vieras', why: 'Ei saa jäädä.' },
      ],
      timeline: [{ phase: 'Aloitus', timing: 'Viikko 1', channels: ['Meta', 'Custobar'], what: 'Mainokset ja kirje' }],
      kpis: [{ metric: 'Laskeutumissivun katselut', target: '+20 %', why: 'Tavoite on liikenne.' }],
      tone: 'Lämmin ja asiallinen',
    },
    meta: {
      campaign: { name: 'Puuverstas · Tammipöydät', budgetNote: 'Jaa budjetti tasan ryhmien kesken.' },
      adSets: [
        { name: 'Käsityö', angle: 'Käsityö', placements: ['Facebook-syöte', 'Instagram-syöte', 'Instagram-story'], targetingNote: 'Laaja, Advantage+', optimization: 'Laskeutumissivun katselut' },
        { name: 'Tammi', angle: 'Kotimainen tammi', placements: ['Facebook-syöte'], targetingNote: 'Laaja', optimization: 'Laskeutumissivun katselut' },
      ],
      ads: [
        {
          angle: 'Käsityö',
          adSetName: 'Käsityö',
          imageIndex: 0,
          imageAlt: 'Tammipöytä valoisassa keittiössä',
          kicker: 'Tilauksesta',
          headline: 'Tammipöytä käsin tehtynä',
          sub: 'Tampereen verstaalta kuudessa viikossa.',
          landingUrl: origin + '/mallisto?x=1',
          facebook: {
            primaryText: 'Tammipöytä tehdään Puuverstaalla käsin, tilauksesta. Jokainen pöytä syntyy Tampereella suomalaisesta tammesta. Katso mallisto sivustolta.',
            headline: 'Käsintehty tammipöytä',
            description: 'Puuverstas · Tampere',
            cta: 'LEARN_MORE',
          },
          instagram: { caption: 'Tammipöytä syntyy käsin Tampereella. Katso mallisto.', hashtags: ['#tammipöytä', 'käsityö', 'sisustus', 'puusepäntyö'] },
          story: { headline: 'Mistä syntyy hyvä pöytä?', sub: 'Katso uusin mallisto.', teaser: 'Mallisto', ctaHint: 'Lue lisää' },
        },
        {
          angle: 'Kotimainen tammi',
          adSetName: 'Tammi',
          imageIndex: 9,
          imageAlt: 'Neljä koivutuolia rivissä',
          kicker: 'Kotimainen',
          headline: 'Suomalaista tammea',
          sub: 'Pinnat luonnonöljyllä.',
          landingUrl: 'https://evil.example/',
          facebook: { primaryText: 'Tammipöytä suomalaisesta tammesta.', headline: 'Tammipöytä kotimaisesta puusta', description: 'Puuverstas', cta: 'SHOP_NOW' },
          instagram: { caption: 'Tammipöytä kotimaisesta puusta.', hashtags: ['tammi', 'koti', 'sisustus', 'käsityö'] },
          story: { headline: 'Tiedätkö, mistä tammi tulee?', sub: 'Lue lisää.', teaser: 'Uutta', ctaHint: 'Lue lisää' },
        },
      ],
      compliance: [{ area: 'Laki', check: 'Mainostaja näkyy', ok: true, note: 'Puuverstas' }],
    },
    email: {
      subject: 'Tammipöytä käsin tehtynä Tampereelta',
      preheader: 'Jokainen pöytä tehdään tilauksesta suomalaisesta tammesta – toimitus kuudessa viikossa.',
      kicker: 'Mallisto',
      headline: 'Pöytä, joka tehdään juuri sinulle',
      intro: 'Tällä kertaa kerromme, miten **tammipöytä** syntyy verstaallamme.',
      paragraphs: ['Jokainen pöytä tehdään tilauksesta. [Katso mallisto](' + origin + '/mallisto).', 'Toimitusaika on kuusi viikkoa.'],
      listTitle: 'Näin tilaat',
      list: ['Valitse malli', 'Pyydä tarjous', 'Pöytä valmistuu'],
      benefit: '**Mitä hyötyä?** Saat pöydän, joka on tehty juuri sinun kotiisi.',
      ctaText: 'Katso mallisto',
      ctaUrl: origin + '/mallisto',
      heroImageIndex: 0,
      heroAlt: 'Tammipöytä valoisassa keittiössä',
      picksTitle: 'Lue lisää',
      picks: [
        { kicker: 'Tuolit', title: 'Koivutuolit', text: 'Tuolit sopivat pöytien pariksi.', linkText: 'Katso tuolit', url: origin + '/mallisto', imageIndex: 1, imageAlt: 'Neljä koivutuolia rivissä' },
        { kicker: 'Yhteys', title: 'Pyydä tarjous', text: 'Kerro, millaisen pöydän haluat.', linkText: 'Pyydä tarjous', url: origin + '/yhteystiedot', imageIndex: 0, imageAlt: 'Tammipöytä keittiössä' },
      ],
      ps: 'Verstaalle voi myös tulla käymään.',
      signature: 'Puuverstaan väki',
      segments: [{ name: 'Aktiiviset', rule: 'Avannut viestin 90 päivän aikana', why: 'Kiinnostuneimmat ensin' }],
      schedule: [{ when: 'Tiistai klo 8', what: 'Pääkirje' }],
      compliance: [{ area: 'Laki', check: 'Peruutuslinkki', ok: true, note: 'Pohjassa' }],
    },
  };
  out.google = {
    campaignName: 'Puuverstas · Tammipöydät',
    budgetNote: 'Haku ensin, Display tukena. Maksimoi klikkaukset.',
    search: {
      adGroups: [
        {
          name: 'Tammipöytä',
          angle: 'Käsityö',
          keywords: [
            { text: 'tammipöytä', match: 'PHRASE' },
            { text: 'käsintehty ruokapöytä', match: 'PHRASE' },
            { text: 'tammipöytä tampere', match: 'EXACT' },
          ],
          headlines: ['Tammipöytä käsin tehtynä', 'Tammipöytä Tampereelta', 'Tammipöytä tilauksesta', 'Suomalaista tammea', 'Toimitus kuudessa viikossa', 'Puuverstas Tampere', 'Katso mallisto', 'Pyydä tarjous', 'Käsintehty ruokapöytä', 'Pinnat luonnonöljyllä'],
          descriptions: ['Jokainen tammipöytä tehdään tilauksesta Tampereen verstaalla.', 'Suomalaista tammea, pinnat luonnonöljyllä. Katso mallisto.'],
          path1: 'tammipöydät',
          path2: 'mallisto',
          landingUrl: origin + '/mallisto',
        },
      ],
      negativeKeywords: ['käytetty', 'ilmainen'],
      sitelinks: [
        { text: 'Mallisto', description1: 'Katso kaikki pöydät', description2: 'Tammi ja koivu', url: origin + '/mallisto' },
        { text: 'Yhteystiedot', description1: 'Pyydä tarjous', description2: 'Vastaamme pian', url: 'https://evil.example/' },
      ],
    },
    display: {
      ads: [
        {
          angle: 'Käsityö',
          imageIndex: 0,
          imageAlt: 'Tammipöytä valoisassa keittiössä',
          kicker: 'Tilauksesta',
          headline: 'Tammipöytä käsin tehtynä',
          sub: 'Tampereen verstaalta.',
          shortHeadlines: ['Tammipöytä käsin', 'Suomalaista tammea', 'Katso mallisto'],
          longHeadline: 'Käsintehty tammipöytä Tampereen verstaalta kuudessa viikossa',
          descriptions: ['Jokainen pöytä tehdään tilauksesta.', 'Pinnat luonnonöljyllä.'],
          businessName: 'Puuverstas',
          callToAction: 'Lue lisää',
          landingUrl: origin + '/mallisto',
        },
      ],
    },
    compliance: [{ area: 'Google', check: 'Ei harhaanjohtavia väitteitä', ok: true, note: 'Kunnossa' }],
  };
  const prompts = [];
  return {
    calls,
    prompts,
    generate: async ({ system, schema, prompt }) => {
      calls.push(system.slice(0, 20));
      prompts.push(prompt);
      const key = system.startsWith('Olet Zuckerberg') ? 'meta' : system.startsWith('Olet Stefu') ? 'email' : system.startsWith('Olet Larry') ? 'google' : 'strategy';
      return schema.parse(JSON.parse(JSON.stringify(out[key])));
    },
  };
}

/**
 * Odottaa kampanjan valmistumista ja hyväksyy pysähdykset kuin käyttäjä:
 * kampanjarunko → Jatka, sivuprofiili → Hyväksy.
 */
async function approveAll(pipeline, started) {
  const { done } = await started;
  let c = await done;
  while (c.status === 'review') {
    const r = await pipeline.review(c.id, c.review === 'strategia' ? { step: 'strategia', action: 'jatka' } : { step: 'profiili', action: 'hyvaksy' });
    if (!r.ok) throw new Error(r.error);
    c = await r.done;
  }
  return c;
}

module.exports = { serveSite, fakeClaude, approveAll };
