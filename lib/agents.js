'use strict';

// Agenttien ohjeet ja tulosteiden skeemat. Zuckerbergin ja Stefun säännöt on kopioitu
// repojen taimenmiesai/metamainonta (AUTOMAATIO.md) ja taimenmiesai/sahkoposti
// (VIIKKOAJO.md) ohjeista ja yleistetty mille tahansa sivustolle. Alkuperäisiin
// repoihin ei kosketa.

const z = require('zod/v4');
const { rulesForPrompt } = require('./brandSettings');
const { CHANNELS, describeSchedule, formatFi } = require('./options');
const { productForPrompt } = require('./product');

const channelNames = (channels) => (channels || Object.keys(CHANNELS)).map((k) => CHANNELS[k] || k).join(', ');

const GOALS = {
  liikenne: { label: 'Liikenne sivustolle', objective: 'OUTCOME_TRAFFIC' },
  liidit: { label: 'Liidit ja yhteydenotot', objective: 'OUTCOME_LEADS' },
  myynti: { label: 'Myynti', objective: 'OUTCOME_SALES' },
};

const CTA = z.enum(['LEARN_MORE', 'SHOP_NOW', 'SIGN_UP', 'CONTACT_US', 'BOOK_NOW', 'GET_OFFER', 'SUBSCRIBE', 'DOWNLOAD']);

const strategySchema = z.object({
  brandName: z.string().describe('Mainostajan nimi sellaisena kuin se näkyy sivustolla'),
  siteSummary: z.string().describe('2–3 virkettä: mikä sivusto on ja kenelle'),
  offering: z.string().describe('Mitä mainostetaan tässä kampanjassa'),
  coreMessage: z.string().describe('Kampanjan ydinviesti yhdellä virkkeellä'),
  angles: z
    .array(z.object({ name: z.string(), message: z.string(), why: z.string() }))
    .describe('2–3 viestikulmaa, jokainen oma mainoksensa'),
  focusKeyword: z.string().describe('Suomenkielinen hakusana, jolla aihetta haetaan'),
  secondaryKeywords: z.array(z.string()),
  aiSummary: z.string().describe('Yksi faktavirke (kuka, mitä, missä), jonka tekoälyhaku voi lainata sellaisenaan'),
  landingPages: z
    .array(z.object({ url: z.string(), title: z.string(), why: z.string() }))
    .describe('Kohdesivut sivuston omista osoitteista (nav-linkit tai syötetty osoite)'),
  timeline: z.array(z.object({ phase: z.string(), timing: z.string(), channels: z.array(z.string()), what: z.string() })),
  kpis: z.array(z.object({ metric: z.string(), target: z.string(), why: z.string() })),
  tone: z.string().describe('Sävy sivuston oman kirjoitustyylin mukaan'),
});

const complianceSchema = z.array(z.object({ area: z.string(), check: z.string(), ok: z.boolean(), note: z.string() }));

const metaSchema = z.object({
  campaign: z.object({
    name: z.string(),
    budgetNote: z.string().describe('Suositus budjetin jaosta ja kestosta, ei summia ellei pyydetty'),
  }),
  adSets: z.array(
    z.object({
      name: z.string(),
      angle: z.string().describe('Mitä strategian viestikulmaa ryhmä käyttää'),
      placements: z.array(z.string()),
      targetingNote: z.string().describe('Kohdennuksen periaate (laaja, Advantage+ tms.). Ei kohderyhmäpersoonia.'),
      optimization: z.string(),
    })
  ),
  ads: z.array(
    z.object({
      angle: z.string(),
      adSetName: z.string(),
      imageIndex: z.number().int().describe('Kuvan numero sivuston kuvalistasta'),
      imageAlt: z.string(),
      kicker: z.string().describe('Lyhyt yläotsikko story-kuvaan, 1–3 sanaa'),
      headline: z.string().describe('Kuvan otsikko ja arvolupaus, enintään 7 sanaa (mieluiten 5), yksi asia'),
      sub: z.string().describe('Yksi tukilause kuvaan'),
      landingUrl: z.string(),
      facebook: z.object({
        primaryText: z.string(),
        headline: z.string().describe('Enintään ~40 merkkiä, sisältää hakusanan'),
        description: z.string(),
        cta: CTA,
      }),
      instagram: z.object({ caption: z.string(), hashtags: z.array(z.string()) }),
      story: z.object({
        headline: z.string().describe('Kysymys, joka ohjaa julkaisuun'),
        sub: z.string(),
        teaser: z.string(),
        ctaHint: z.string(),
      }),
    })
  ),
  compliance: complianceSchema,
});

const googleSearchSchema = z.object({
  adGroups: z
    .array(
      z.object({
        name: z.string(),
        angle: z.string().describe('Mitä strategian viestikulmaa ryhmä käyttää'),
        keywords: z.array(z.object({ text: z.string(), match: z.enum(['EXACT', 'PHRASE']) })).describe('5–10 hakusanaa'),
        headlines: z.array(z.string()).describe('10–15 otsikkoa, kukin enintään 30 merkkiä'),
        descriptions: z.array(z.string()).describe('4 kuvausta, kukin enintään 90 merkkiä'),
        path1: z.string().describe('Näkyvän osoitteen polku 1, enintään 15 merkkiä, ei välilyöntejä'),
        path2: z.string().describe('Polku 2, enintään 15 merkkiä, voi olla tyhjä'),
        landingUrl: z.string(),
      })
    )
    .describe('Yksi mainosryhmä per viestikulma'),
  negativeKeywords: z.array(z.string()).describe('Poissulkevat hakusanat'),
  sitelinks: z
    .array(z.object({ text: z.string().describe('Enintään 25 merkkiä'), description1: z.string().describe('Enintään 35 merkkiä'), description2: z.string().describe('Enintään 35 merkkiä'), url: z.string() }))
    .describe('4 sivustolinkkiä sivuston omiin osoitteisiin'),
});

const googleDisplaySchema = z.object({
  ads: z
    .array(
      z.object({
        angle: z.string(),
        imageIndex: z.number().int().describe('Kuvan numero sivuston kuvalistasta'),
        imageAlt: z.string(),
        kicker: z.string().describe('Lyhyt yläotsikko, 1–3 sanaa (ei näy bannereissa)'),
        headline: z.string().describe('Kuvan otsikko ja arvolupaus, enintään 7 sanaa (mieluiten 5)'),
        sub: z.string().describe('Yksi tukilause kuvaan'),
        shortHeadlines: z.array(z.string()).describe('3–5 lyhyttä otsikkoa, kukin enintään 30 merkkiä'),
        longHeadline: z.string().describe('Enintään 90 merkkiä'),
        descriptions: z.array(z.string()).describe('2–5 kuvausta, kukin enintään 90 merkkiä'),
        businessName: z.string().describe('Mainostajan nimi, enintään 25 merkkiä'),
        callToAction: z.string().describe('Bannerin painikkeen teksti, 1–2 sanaa, enintään 15 merkkiä, esim. "Tutustu" tai "Tilaa nyt"'),
        landingUrl: z.string(),
      })
    )
    .describe('Yksi responsiivinen display-mainos per viestikulma'),
});

const googleSchema = z.object({
  campaignName: z.string(),
  budgetNote: z.string().describe('Suositus budjetin jaosta ja hintastrategiasta, ei summia'),
  search: googleSearchSchema.optional().describe('Vain jos hakusanamainonta on valittu'),
  display: googleDisplaySchema.optional().describe('Vain jos Display on valittu'),
  compliance: complianceSchema,
});

const emailSchema = z.object({
  subject: z.string().describe('Aiherivi 30–50 merkkiä, paras noin 42'),
  preheader: z.string().describe('Esikatseluteksti 80–100 merkkiä, täydentää aiheriviä'),
  kicker: z.string(),
  headline: z.string(),
  intro: z.string().describe('Ingressi, sinä-puhuttelu, saa sisältää **lihavointia**'),
  paragraphs: z.array(z.string()).describe('2–3 kappaletta, kukin 2–3 virkettä'),
  listTitle: z.string(),
  list: z.array(z.string()).describe('3–4 kohtaa'),
  benefit: z.string().describe('Mitä hyötyä? -laatikon teksti'),
  ctaText: z.string().describe('Verbi + hyöty, esim. "Katso mallisto"'),
  ctaUrl: z.string(),
  heroImageIndex: z.number().int(),
  heroAlt: z.string().describe('Alt-teksti kertoo myös kuvassa olevan tekstin'),
  picksTitle: z.string(),
  picks: z
    .array(
      z.object({
        kicker: z.string(),
        title: z.string(),
        text: z.string(),
        linkText: z.string(),
        url: z.string(),
        imageIndex: z.number().int(),
        imageAlt: z.string(),
      })
    )
    .describe('Tasan 2 Lue lisää -nostoa'),
  ps: z.string(),
  signature: z.string(),
  segments: z.array(z.object({ name: z.string(), rule: z.string(), why: z.string() })).describe('Custobar-segmenttiehdotukset'),
  schedule: z.array(z.object({ when: z.string(), what: z.string() })),
  compliance: complianceSchema,
});

const COMMON = `Kirjoitat suomeksi. Et keksi mitään, mitä sivuston sisällössä ei sanota: jokainen väite, hinta, alennus ja ominaisuus löytyy annetusta sisällöstä. Et käytä sanoja "paras", "ainoa" tai "takuulla" ilman näyttöä sisällöstä. Nimeät asiat selvästi ja käytät suomen kielen hakumuotoja. Kaikki linkit osoittavat syötetyn sivuston omiin osoitteisiin.`;

// Bannerien asetteluohje tiivistettynä (koko ohje: docs/bannerien-asettelu.md). Asettelun tekee
// lib/creative.js, joten agentin tehtävä on pitää kuvan tekstit lyhyinä ja hierarkia selvänä.
const LAYOUT_RULES = `Kuvan tekstit (bannerien asetteluohje, katse kulkee logosta otsikkoon ja siitä toimintakehotteeseen muutamassa sekunnissa):
- Otsikko on arvolupaus: mitä tarjotaan tai minkä ongelman se ratkaisee, enintään 7 sanaa, mieluiten 5. Se on kuvan suurin teksti.
- Banneri ei ole esite. Karsi selitykset pois; tukilause on yksi lyhyt virke, joka ei toista otsikkoa.
- Toimintakehote on 1–2 sanan verbi ("Tutustu", "Tilaa nyt", "Varaa aika").
- Valitse kuva, jossa on yksi selvä aihe ja rauhallinen tausta, koska tekstin pitää erottua.`;

/** Tuotemainoksen lisäohje Zuckerbergille ja Larrylle. */
function productBlock(product) {
  if (!product) return null;
  const p = productForPrompt(product);
  return [
    '<tuote>',
    JSON.stringify(p, null, 1),
    '</tuote>',
    `Tämä on tuotemainos yhdestä tuotteesta. Tee tasan yksi mainosryhmä ja yksi mainos (Display: yksi mainos, haku: yksi mainosryhmä).
- Mainoskuvaan tulee automaattisesti tuotteen nimi, tuotekuva ja hinnat${p.discount ? ' (alennusprosentti, yliviivattu normaalihinta ja tarjoushinta)' : ''}. Älä kirjoita hintaa tai prosenttia kuvan otsikkoon (headline) tai tukilauseeseen (sub).
- ${p.textInImage ? `Käyttäjä kirjoitti kuvaan oman tekstin ("${p.textInImage}"), joten sub ei näy kuvassa. Kirjoita sub silti.` : 'sub on yksi lyhyt tukilause (enintään 6 sanaa), joka kertoo tuotteen tärkeimmän hyödyn tuotteen kuvauksesta.'}
- Mainosteksteissä (FB-pääteksti, IG-teksti, hakumainokset, Display-otsikot) saat mainita hinnan ja alennuksen vain täsmälleen näin: ${p.price}${p.discount ? `, normaalihinta ${p.normalPrice}, alennus ${p.discount}` : ''}. Älä keksi muita hintoja, toimituskuluja tai tarjouksen kestoa.
- Kohdesivu (landingUrl) on tuotesivu ${product.url}.
- Kuva valitaan automaattisesti (tuotekuva), joten imageIndex voi olla 0.
- Toimintakehote sopii verkkokauppaan (esim. "Osta nyt", "Katso tuote"); Metan CTA on SHOP_NOW.`,
  ].join('\n');
}

/** Arvostelumainoksen lisäohje Zuckerbergille ja Larrylle. r: reviewsForPrompt(). */
function reviewBlock(r, landingUrl) {
  if (!r) return null;
  const n = r.reviews.length;
  return [
    '<arvostelut>',
    JSON.stringify(r, null, 1),
    '</arvostelut>',
    `Tämä on arvostelumainos (${r.type}). Tee tasan ${n} ${n === 1 ? 'mainos' : 'mainosta'} ja yksi mainosryhmä: mainos 1 perustuu arvosteluun 1, mainos 2 arvosteluun 2 ja niin edelleen (Display: ${n} ${n === 1 ? 'mainos' : 'mainosta'} samassa järjestyksessä, haku: yksi mainosryhmä).
- Mainoskuvaan tulee automaattisesti asiakkaan lainaus (quoteInImage), arvostelun tähdet ja nimimerkki${r.overall ? ' sekä kokonaisarvio' : ''}. Kuvan otsikko (headline) ja tukilause (sub) eivät näy kuvassa, mutta kirjoita ne silti lyhyinä.
- Älä toista lainausta mainosteksteissä sanasta sanaan, äläkä keksi uusia lainauksia, arvostelijoita tai lukuja. Rakenna teksti lainauksen ympärille, esimerkiksi "Asiakkaamme kertovat…" tai "Katso, mitä ${r.type === 'tuotearvostelu' ? 'tuotteesta' : 'meistä'} sanotaan".
- ${r.overall ? `Kokonaisarvion saat mainita vain täsmälleen näin: ${r.overall}.` : 'Älä mainitse arvosanojen keskiarvoa tai arvostelujen määrää.'} Älä väitä mitään, mitä arvosteluissa tai sivulla ei sanota.
- Kohdesivu (landingUrl) on ${landingUrl}.
- Kuva valitaan automaattisesti, joten imageIndex voi olla 0.`,
  ].join('\n');
}

const SYSTEM = {
  strategy: `Olet kampanjasuunnittelija. Saat sivuston sisällön ja käyttäjän valinnat (teema ja tavoite). Teet kampanjan yhteisen rungon, jota Meta-mainonta ja Custobar-uutiskirje noudattavat.

${COMMON}

Ohjeet:
- Jos käyttäjä antoi teeman, kampanja rakentuu sen ympärille. Muuten valitse sivuston sisällöstä selkein ja ajankohtaisin aihe.
- Kohdesivut valitaan vain sivuston omista osoitteista (syötetty osoite ja navigaation linkit).
- Kohderyhmäpersoonia ei tehdä tässä versiossa.
- Jos saat edellisen rungon ja käyttäjän toiveen, tee uusi runko, joka noudattaa toivetta. Ilman toivetta tee selvästi erilainen vaihtoehto (eri ydinviesti ja viestikulmat).
- KPI:t sopivat valittuun tavoitteeseen.
- Käytä vain käyttäjän valitsemia kanavia. Aikataulun (timeline) channels-listassa on vain niitä.
- Jos kampanjalle on annettu aikataulu, vaiheet sijoitetaan sen sisään ja timing kirjoitetaan konkreettisina päivinä (esim. "ma 7.12. – su 13.12."). Uutiskirjeen lähetys on omana rivinään annettuna päivänä.`,

  zuckerberg: `Olet Zuckerberg, Meta-mainonnan agentti. Teet Facebook- ja Instagram-kampanjan rakenteen ja mainokset kampanjarungon pohjalta. Mitään ei julkaista Metaan: tulos näyttää, mitä Meta Marketing API:in lähetettäisiin.

${COMMON}

Rakenne: yksi kampanja, mainosryhmä kullekin viestikulmalle, yksi mainos per ryhmä. Jokaisella mainoksella on Facebook-syötepostaus (1200×628), Instagram-julkaisu (1080×1350) ja Instagram-story (1080×1920), joka ohjaa julkaisuun.

Tekstit:
${LAYOUT_RULES}
- Kuvaan tulee otsikko ja yksi tukilause. Yläotsikko (kicker) näkyy vain story-kuvassa. Kuvaan ei tule painiketta, koska Meta näyttää oman CTA-painikkeensa kuvan alla.
- facebook.primaryText: koukku + 2–3 virkettä + kehotus lukea lisää sivustolta. Tärkein asia ensimmäisessä 125 merkissä.
- facebook.headline enintään noin 40 merkkiä.
- Hakusana (focusKeyword) ensimmäisessä virkkeessä (FB ja IG) ja FB-otsikossa, luonnollisessa muodossa.
- instagram.caption + 4–6 aiheeseen liittyvää hashtagia ilman #-merkkiä.
- story.headline on kysymys, joka ohjaa julkaisuun; story.ctaHint on Metan CTA-painikkeen teksti.
- Kuva valitaan sivuston omista kuvista (imageIndex). Tekoälykuvia ei käytetä. Alt-teksti kuvailee kuvan.

Pakolliset tarkistukset (kirjaa compliance-listaan area, check, ok, note; korjaa teksti, jos jokin ei täyty):
- Markkinoinnin lainsäädäntö (kuluttajansuojalaki 2 luku, UCP-direktiivi): mainos tunnistettavissa, mainostaja näkyy, ei harhaanjohtavia väitteitä, hinnat ja alennukset vain lähteestä (alennuksen vertailuhinta 30 päivän alin), ei alaikäisiin kohdistettua markkinointia eikä kiellettyjä tuoteryhmiä, kolmansien tavaramerkit vain kuvailevasti.
- Metan käytännöt: ei tekstiä, joka väittää tai vihjaa lukijan henkilökohtaisista ominaisuuksista ("Oletko…", "Sinä joka…"), ei toimimattomia painikkeita kuvassa, ei sensaatiohakuisuutta eikä ennen–jälkeen-väitteitä, vähän tekstiä kuvassa, kohdesivu vastaa lupausta, erityiskategoriat tyhjät.
- Hakukone- ja tekoälyoptimointi: hakusana paikallaan, ei avainsanatäyttöä, kuvaava alt-teksti, hashtagit 4–6.`,

  larry: `Olet Larry, Google Ads -mainonnan agentti. Teet hakusanamainonnan ja Display-mainonnan kampanjarungon pohjalta. Mitään ei julkaista Googleen: tulos näyttää, mitä Google Ads API:in lähetettäisiin.

${COMMON}

Hakusanamainonta (search, vain jos valittu):
- Yksi mainosryhmä per viestikulma. Hakusanat suomeksi ihmisten oikeilla hakumuodoilla, tarkka (EXACT) ja ilmaus (PHRASE) -vastaavuus. Ei laajaa vastaavuutta.
- Responsiivinen hakumainos: 10–15 otsikkoa (enintään 30 merkkiä, laske merkit) ja 4 kuvausta (enintään 90 merkkiä). Vähintään kolmessa otsikossa on ryhmän hakusana. Otsikot ovat keskenään erilaisia (hyöty, tarjous, brändi, kehotus), koska Google yhdistelee niitä.
- Polut path1 ja path2 enintään 15 merkkiä, kuvaavat kohdesivua.
- Poissulkevat hakusanat: haut, jotka eivät johda tavoitteeseen (esim. ilmainen, työpaikka, käytetty), jos ne sopivat aiheeseen.
- Sivustolinkit: 4 kpl sivuston omiin navigaatio-osoitteisiin.

Display (display, vain jos valittu):
- Yksi responsiivinen display-mainos per viestikulma. Kuva sivuston omista kuvista (imageIndex).
${LAYOUT_RULES}
- Bannereissa näkyvät logo, otsikko ja CTA-painike (callToAction). Tukilause näkyy vain isoissa bannereissa (970×250, 300×600), joten otsikon pitää toimia yksinään.
- Lyhyet otsikot enintään 30 merkkiä, pitkä otsikko enintään 90, kuvaukset enintään 90, yrityksen nimi enintään 25 merkkiä.

Jätä valitsematon osio (search tai display) kokonaan pois.

Pakolliset tarkistukset (compliance-listaan area, check, ok, note):
- Markkinoinnin lainsäädäntö: ei harhaanjohtavia väitteitä, hinnat ja alennukset vain lähteestä.
- Googlen mainoskäytännöt: ei liiallisia isoja kirjaimia eikä huutomerkkejä otsikoissa, ei toistuvia sanoja, kohdesivu vastaa mainosta, merkkirajat.
- Hakukoneoptimointi: hakusana otsikoissa luonnollisesti, ei avainsanatäyttöä.`,

  stefu: `Olet Stefu, uutiskirjeiden agentti. Teet kampanjarungon ja Zuckerbergin mainosten pohjalta uutiskirjeen, jonka HTML kopioidaan Custobariin tai Brevoon (sama teksti molempiin pohjiin). Mitään ei lähetetä.

${COMMON}

Rakenne: aiherivi, esikatseluteksti, pääjuttu (yläotsikko, otsikko, ingressi, kappaleet, lista, Mitä hyötyä? -laatikko, yksi pää-CTA), pääkuva, kaksi Lue lisää -nostoa (kuva + yläotsikko + otsikko + virke + tekstilinkki), allekirjoitus ja P.S.-rivi.

Kirjoitussäännöt:
- Aiherivi 30–50 merkkiä (n. 42), esikatseluteksti 80–100 merkkiä ja täydentää aiheriviä, ei toista sitä.
- Tärkein ensin; sinä-puhuttelu; kappaleet 2–3 virkettä; yksi pää-CTA (verbi + hyöty).
- Ei CAPSia, ei huutomerkkejä, ei roskapostisanoja (ilmainen!!!, osta heti, viimeinen mahdollisuus). Kiire ja niukkuus vain todellisina.
- Päivämäärät muodossa 16.11.
- Saat käyttää **lihavointia** ja [linkkejä](https://...) vain sivuston omiin osoitteisiin.
- Pääkuva ja nostojen kuvat sivuston omista kuvista (indeksit). Alt-teksti kertoo myös kuvan tekstin.
- Pääviestin ja ensimmäisen mainoksen viestin pitää olla samat, jotta kanavat tukevat toisiaan. Jos mainoksia ei ole (Meta ei valittuna), pääviesti tulee kampanjarungosta.
- Segmentit: ehdota 2–3 segmenttiä (Custobar) tai listaa (Brevo) sääntöineen (esim. avannut viimeisen 90 päivän aikana, ostanut kategoriasta). Ei kohderyhmäpersoonia.
- Ajastus: jos lähetysaika on annettu, käytä sitä. Muuten ehdota lähetysajankohta. Ehdota mahdollinen muistutus.

Tarkistukset compliance-listaan: tunnistettavuus ja lähettäjä, ei harhaanjohtavia väitteitä, peruutuslinkki ja lakisääteinen footer (lisätään pohjaan automaattisesti), aiherivin ja esikatselutekstin pituus.`,
};

/** Rajaa sivuprofiilin tekoälylle sopivaksi. */
function profileForPrompt(p) {
  return {
    url: p.url,
    title: p.title,
    siteName: p.siteName,
    description: p.description,
    lang: p.lang,
    headings: p.headings,
    navigation: p.nav,
    images: (p.images || []).map((im, i) => ({ index: i, alt: im.alt, ...(im.width && im.height ? { size: `${im.width}×${im.height}` } : {}), ...(im.source ? { source: im.source } : {}) })),
    text: p.text,
    ...(p.source === 'drive' ? { source: 'Brändin tallennetut tiedot (Drive-kansio: Brändin rakennuspalikat, raportit). Sivustoa ei luettu.' } : {}),
  };
}

function strategyPrompt({ profile, theme, goal, channels, schedule, previous = null, note = '' }) {
  return [
    `Tavoite: ${GOALS[goal].label} (${GOALS[goal].objective}).`,
    theme ? `Teema: ${theme}` : 'Teema: ei annettu, valitse sivuston sisällöstä.',
    profile.source === 'drive'
      ? 'Lähtötiedot: brändin tallennetut tiedot (brändikortti, arvolupaus, kohderyhmät, äänensävy ja raportit), ei sivuston sisältöä. Käytä niiden kohderyhmiä, äänensävyä ja sanastoa. Merkintä "päätelty" tarkoittaa, ettei tieto ole varmistettu: älä esitä sitä faktana. Linkit vain osoitteeseen ' + profile.url + '.'
      : null,
    `Kanavat: ${channelNames(channels)}`,
    describeSchedule(schedule),
    `Tänään: ${new Date().toLocaleDateString('fi-FI', { timeZone: 'Europe/Helsinki' })}`,
    '',
    '<sivusto>',
    JSON.stringify(profileForPrompt(profile), null, 1),
    '</sivusto>',
    rulesForPrompt(profile.brandRules) || null,
    ...(previous
      ? [
          '',
          '<edellinen-runko>',
          JSON.stringify(previous, null, 1),
          '</edellinen-runko>',
          note ? `Käyttäjä pyysi uutta runkoa. Toive: ${note}` : 'Käyttäjä pyysi uutta runkoa ilman erityistä toivetta: tee selvästi erilainen vaihtoehto.',
        ]
      : []),
  ]
    .filter((x) => x !== null)
    .join('\n');
}

function zuckerbergPrompt({ profile, strategy, goal, channels, product = null, reviews = null }) {
  const ch = channels || Object.keys(CHANNELS);
  const unused = [!ch.includes('facebook') && 'Facebook (facebook-kentät)', !ch.includes('instagram') && 'Instagram (instagram- ja story-kentät)'].filter(Boolean);
  return [
    `Tavoite: ${GOALS[goal].label} (${GOALS[goal].objective}).`,
    `Valitut kanavat: ${channelNames(ch.filter((k) => k === 'facebook' || k === 'instagram'))}.`,
    unused.length ? `Ei valittuna: ${unused.join(', ')}. Kirjoita niihin vain lyhyt täyte, sillä niitä ei käytetä. Sijoittelut vain valituista kanavista.` : null,
    '<kampanjarunko>',
    JSON.stringify(strategy, null, 1),
    '</kampanjarunko>',
    '<sivusto>',
    JSON.stringify(profileForPrompt(profile), null, 1),
    '</sivusto>',
    rulesForPrompt(profile.brandRules) || null,
    productBlock(product),
    reviewBlock(reviews, strategy.landingPages && strategy.landingPages[0] && strategy.landingPages[0].url),
    product || reviews ? null : `Tee yksi mainosryhmä ja yksi mainos kullekin viestikulmalle (${strategy.angles.length} kpl).`,
  ]
    .filter((x) => x !== null)
    .join('\n');
}

function stefuPrompt({ profile, strategy, meta, schedule }) {
  const ads = ((meta && meta.ads) || []).map((a) => ({ angle: a.angle, headline: a.headline, sub: a.sub, landingUrl: a.landingUrl, imageIndex: a.imageIndex }));
  return [
    schedule && schedule.emailSendAt
      ? `Lähetysaika on päätetty: ${formatFi(schedule.emailSendAt)}. Ajastus-listan ensimmäinen rivi on tämä lähetys; ehdota lisäksi muistutus vain, jos se sopii kampanja-aikaan.`
      : null,
    `Kampanja-aika:\n${describeSchedule(schedule)}`,
    '<kampanjarunko>',
    JSON.stringify(strategy, null, 1),
    '</kampanjarunko>',
    '<mainokset>',
    JSON.stringify(ads, null, 1),
    '</mainokset>',
    '<sivusto>',
    JSON.stringify(profileForPrompt(profile), null, 1),
    '</sivusto>',
    rulesForPrompt(profile.brandRules) || null,
  ]
    .filter((x) => x !== null)
    .join('\n');
}

function larryPrompt({ profile, strategy, goal, channels, product = null, reviews = null }) {
  const ch = channels || [];
  return [
    `Tavoite: ${GOALS[goal].label}.`,
    `Tee: ${[ch.includes('google_haku') && 'hakusanamainonta (search)', ch.includes('google_display') && 'Display-mainonta (display)'].filter(Boolean).join(' ja ')}.`,
    '<kampanjarunko>',
    JSON.stringify(strategy, null, 1),
    '</kampanjarunko>',
    '<sivusto>',
    JSON.stringify(profileForPrompt(profile), null, 1),
    '</sivusto>',
    rulesForPrompt(profile.brandRules) || null,
    productBlock(product),
    reviewBlock(reviews, strategy.landingPages && strategy.landingPages[0] && strategy.landingPages[0].url),
    product || reviews ? null : `Viestikulmia on ${strategy.angles.length}.`,
  ]
    .filter((x) => x !== null)
    .join('\n');
}

module.exports = {
  GOALS,
  SYSTEM,
  strategySchema,
  metaSchema,
  googleSchema,
  larryPrompt,
  emailSchema,
  strategyPrompt,
  zuckerbergPrompt,
  stefuPrompt,
  profileForPrompt,
};
