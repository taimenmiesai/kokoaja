# Kokoaja

Kampanjakokoaja: syötä sivuston osoite tai brändin nimi, ja napin painalluksella syntyy kampanjarakenne ja kaikki materiaali tarkasteltavaksi.

- **John Dalton** tarkastaa sivuston (sivutarkastajan rajapinnan kautta, jos se on kytketty).
- **Zuckerberg** tekee Meta-kampanjan rakenteen, mainostekstit ja mainoskuvat valituissa koissa.
- **Larry** tekee Google Ads -hakusanamainonnan (mainosryhmät, hakusanat, otsikot, kuvaukset, sivustolinkit) ja Display-mainokset kuvineen.
- **Stefu** tekee uutiskirjeen Custobar- ja/tai Brevo-pohjalle HTML- ja tekstiversiona sekä esikatselukuvat.

Mitään ei julkaista Metaan, Googleen, Custobariin eikä Brevoon. Kaikki materiaali jää vain tarkasteltavaksi ja ladattavaksi. Olemassa olevia repoja (sivutarkastaja, metamainonta, sahkoposti) ei muuteta, vaan niiden säännöt on otettu tähän pohjaksi.

## Valinnat

- **Kanavat**: Facebook, Instagram, Google-hakumainonta, Google Display ja uutiskirje raksiruuduilla, vähintään yksi. Vain valittujen kanavien materiaali tehdään: ilman Facebookia ja Instagramia Zuckerberg ohitetaan, ilman Googlea Larry ohitetaan ja ilman uutiskirjettä Stefu ohitetaan.
- **Uutiskirjepohja**: Custobar, Brevo tai molemmat. Brevo-pohja perustuu käyttäjän Brevo-kirjepohjaan ja käyttää Brevon merkintöjä (`{{ mirror }}`, `{{ unsubscribe }}`, `{{ contact.FIRSTNAME }}`).
- **Kuvakoot** kanavittain (oletuksena valitut lihavoitu):
  - Facebook: **syöte 1200×628**, neliö 1080×1080, pysty 1080×1350, Story ja Reels 1080×1920
  - Instagram: neliö 1080×1080, **pysty 1080×1350**, **Story ja Reels 1080×1920**, vaaka 1080×566
  - Google Display: **vaaka 1200×628**, **neliö 1200×1200**, pysty 960×1200 ja bannerit 300×250, 336×280, 728×90, 300×600, 160×600, 320×50, 970×250. Pienissä bannereissa on karsittu asettelu: kuva, otsikko, logo ja painike.
  - Uutiskirje: pääkuva 1200×600 (valinnainen, ladattava kuva kirjeen pääkuvasta)

  Jokaiselle kuvia käyttävälle mainoskanavalle vähintään yksi.
- **Kohdelinkki** (valinnainen): sivu, jolle kaikki mainokset ja uutiskirjeen pääpainike ohjaavat UTM-tunnisteineen.
- **Videomainos** poistettiin 5.12.2026. Aiemmin tehdyt videot näkyvät edelleen vanhoissa kampanjoissa.
- **Aikataulu**: alku, valinnainen loppu ja uutiskirjeen lähetysaika, päivä ja kellonaika Suomen aikaa. Oletus on seuraava arkipäivä klo 9.00 ja kesto kaksi viikkoa. Ajat menevät kampanjarunkoon, Metan esikatseluun (start_time, end_time) ja kirjeen tietoihin. Mitään ei ajasteta eikä lähetetä.

## Miten kampanja syntyy

1. Kampanjarunko: pääviesti, kulmat, hakusanat, laskeutumissivut, aikataulu ja mittarit. Sivu luetaan taustalla rungon pohjaksi. Kampanja pysähtyy: **Luo uusi** kirjoittaa rungon uudelleen (voit kertoa, mitä muutetaan), **Jatka** vie eteenpäin.
2. Sivuprofiili: näet, mitä sivulta kerättiin (perustiedot, otsikot, valikon linkit, logo, värit, fontit ja kuvat lähteineen). Poista ruksi kuvista, joita ei saa käyttää, ja paina **Hyväksy ja jatka**. **Hylkää** pysäyttää kampanjan. Mainokset ja kirje käyttävät sivuston omaa ilmettä ja omia kuvia (ei tekoälykuvia).
3. Zuckerberg: kampanja, mainosryhmät ja enintään kolme mainosta kolmessa koossa. Mukana API-esikatselu (tila PAUSED), jota ei lähetetä minnekään.
4. Larry: hakusanamainonta ja Display, API-esikatselu (tila PAUSED).
5. Stefu: uutiskirje Custobarin moduulirakenteella (`--weblink--`, `--unsubscribe_link--`, `CUSTOBAR_`-paikkamerkit) ja/tai Brevo-pohjalla.
6. John Dalton tarkastaa sivun viimeisenä. Havainnot näkyvät Tarkistukset-välilehdellä. Jos Dalton ei vastaa, kampanja valmistuu ilman tarkastusta.
7. Koneelliset tarkistukset: pituudet, Googlen merkkirajat, hakusanat, UTM-seuranta, kohdesivut, alt-tekstit, linkit ja kirjeen koko.

Kampanjat ajetaan yksi kerrallaan, ja jonossa voi olla enintään kolme.

## Arvostelumainos

Etusivulla "Arvostelumainos" ja valinta *Yritysarvostelu* (verkkokaupan osoite) tai *Tuotearvostelu* (tuotesivun osoite). Kevyt tila kuten tuotemainos: ei runkoa, uutiskirjettä eikä sivutarkastusta.

- Arvostelut luetaan sivulta (`lib/reviews.js`): Judge.me-kaupoista julkisesta widget-rajapinnasta (`api.judge.me`, enintään 300 uusinta), muilta sivuilta schema.org-arvostelut (JSON-LD tai mikrodata).
- Ehdokkaiksi pääsevät vain 4–5 tähden arvostelut, joissa on vähintään 30 merkkiä tekstiä, jotka ovat enintään 24 kk vanhoja ja sivun kielellä, ja joissa ei ole yhteystietoja. Kritiikkiä sisältävät näytetään viimeisinä ja merkitään.
- Käyttäjä valitsee 1–3 arvostelua; jokaisesta tulee oma mainosversio. Lainaus on sanatarkka: lyhentää saa vain jättämällä pois kokonaisia lauseita tai virkkeen alun tai lopun, ja poisto merkitään "…" (`validateQuote` tarkistaa). Meta-kuviin enintään 140 merkkiä, bannereihin 90.
- Nimimerkki lyhennetään muotoon "Etunimi S.". Kokonaisarvio (keskiarvo ja määrä) näkyy kuvissa, ellei sitä piiloteta.
- Kuvapohjat: `lib/reviewCreative.js`.

## Mainoskuvien asettelu

Bannerit ja muut mainoskuvat noudattavat [bannerien asetteluohjetta](docs/bannerien-asettelu.md): logo kulmassa, otsikko enintään 7 sanaa, yksi vahva kuva ja erottuva CTA. Asettelu riippuu koosta (vaaka, neliö tai pysty).

## Kuvapankki

Lomakkeelle voi antaa valinnaisen Google Drive -kansion. Silloin mainosten ja uutiskirjeen kuvat haetaan kansiosta eikä sivustolta (teksti, värit ja logo tulevat yhä sivustolta).

- Kansio pitää jakaa **"Kaikki, joilla on linkki: katselija"**.
- Kuvat valitaan teeman mukaan: teeman sanoja haetaan alikansioiden ja tiedostojen nimistä (esim. teema "joulu" löytää kansion `Joulu/` ja tiedoston `joululahjat_lohi.jpg`). Ilman teemaa käytetään kaikkia kuvia. Alikansioita luetaan kolme tasoa.
- Jos teemaan sopivia kuvia on alle kolme tai kansiota ei voi lukea, kuvia täydennetään sivuston kuvilla, ja Tarkistuksiin tulee varoitus.
- Lomake muistaa edellisen kuvapankin samassa selaimessa.

## Kuvien lataus

Kuvapankin alla voi valita kuvia omalta laitteelta (enintään 15, 20 Mt/kuva). Ne tallennetaan Driveen kansioon `Kokoaja/<brändi> - <teema> - <päivämäärä>` (esim. `Kokoaja/Uittokalusto - Kesä - 2026-12-05`). Kokoaja- ja kampanjakansio luodaan, jos niitä ei ole. Ladatut kuvat käytetään mainoksissa ensimmäisinä, sitten kuvapankki ja lopuksi sivuston tai brändikansion kuvat. Vaatii Google Drive -yhteyden.

## Logon lataus

Lomakkeella voi ladata brändin logon (PNG, SVG, JPG tai WebP; suositus läpinäkyvä PNG). Logo tallennetaan Driveen brändikansioon nimellä `Logo (ladattu).png`. Jos brändillä ei ole brändikansiota (tai siihen ei voi kirjoittaa), logo tallennetaan kansioon `Kokoaja/Logot` nimellä `<Brändi> - logo.png`. Brändi tunnistetaan osoitteesta (`www.puuverstas.fi` → Puuverstas) tai kirjoitetusta nimestä. Uusi lataus korvaa edellisen (vanha siirtyy roskakoriin). Logon ympäriltä rajataan tyhjä reunus (läpinäkyvä tai valkoinen) tallennettaessa, jotta logo täyttää mainosten logopaikan; aiemmin ladatut reunukselliset logot rajataan mainoksiin luonnin yhteydessä.

Logosta voi ladata kaksi versiota: **logo vaalealle taustalle** (tumma tai värillinen) ja **logo tummalle taustalle** (valkoinen, tallennetaan nimellä `Logo (ladattu, tummalle taustalle).png` tai `<Brändi> - logo tummalle taustalle.png`). Mainoksissa versio valitaan taustan mukaan: tummalla pinnalla valkoinen logo ilman laattaa, vaalealla pohjalla tumma. Jos sopivaa versiota ei ole, logon taakse tulee kontrastinen laatta (vaalea tumman logon taakse, tumma vaalean). Valokuvan päällä logo on aina laatalla.

Logon vähimmäiskoko: Facebook 1200×628 130 px, Instagram, neliö ja story 160 px (leveys enintään 40 % mainoksesta) ja bannerit 16 % lyhyemmästä sivusta, vähintään 28 px (320×50:ssä ei logoa).

Ladattu logo muistetaan: saman brändin seuraavat kampanjat käyttävät sitä sivuston tai brändikansion logon sijaan, ja lomake näyttää sen, kun osoite tai nimi on kirjoitettu. Vaatii Google Drive -yhteyden.

## Brändin nimellä ilman osoitetta

Osoitekenttään voi kirjoittaa brändin nimen (esim. `Uittokalusto`). Silloin kokoaja hakee Drivesta samannimisen brändikansion (esim. `Uittokalusto Oy`) ja tekee kampanjan sen tiedoista sekä teemasta ja tavoitteesta:

- **Brändin rakennuspalikat** -taulukko kaikkine välilehtineen (brändikortti, värimaailma, kohderyhmät, äänensävy). Värit tulevat Värimaailma-välilehdeltä.
- Kansion Google-dokumentit (esim. Brändiraportti, Mainonnan pohja), enintään neljä.
- Logo (tiedostonimessä "logo") ja kansion kuvat. Mainossarjat-kansioiden vanhoja mainoksia ei käytetä.
- Sivustoa ei lueta eikä Dalton tarkasta sitä. Mainokset ohjaavat kohdelinkkiin tai, jos sitä ei anneta, brändin tiedoista löytyvään sivustoon (esim. "uittokalusto.fi").

## Brändin muokkaus

Asetukset → Brändit → **Muokkaa** avaa brändin oman sivun. Kentät esitäytetään Driven Brändin rakennuspalikat -taulukosta, mutta muutokset tallennetaan kokoajan tietokantaan (settings-taulu, avain `brand:<nimi>`), eikä Driven taulukkoa muuteta. Värit ja fontit ohittavat Driven arvot vain, jos niitä on muutettu. Määritykset luetaan kampanjan luonnissa, joten ne koskevat vain uusia kampanjoita.

- **Värit:** pää-, CTA-, teksti- ja taustaväri sekä lisävärit käyttötarkoituksineen. Mainoskuvissa näkyvät laatta (storyn yläotsikko), tausta-alue (tekstipaneeli), tumma pohja ja viiva (paneelin yläreuna); CTA-väri bannerien ja uutiskirjeen painikkeessa. Tarjous-, toissijainen painike- ja muut värit menevät tekoälyn ohjeeseen.
- **Mainoslauseet ja arvolupaukset:** "Sanatarkasti" (enintään yksi lause mainosta kohden) tai "Ideaksi".
- **Äänensävy, kielletyt sanat, pakolliset maininnat ja CTA-tekstit** menevät kaikkien agenttien kehotteeseen `<brändin-säännöt>`-osiona. Jos vastauksessa on kielletty sana (myös taivutettuna), agentti kirjoittaa vastauksen kerran uudelleen (jonotilassa tehtävä `<agentti>-korjaus`), ja tulos näkyy tarkistuksissa kohdassa Brändin säännöt.
- **Kohdesivut** näkyvät Uusi kampanja -lomakkeen Kohdelinkki-kentän ehdotuksina.
- **Fontit** (Google Fonts) ja **logot** (Driveen kuten lomakkeelta).

## Navigaatio, kampanjat ja kalenteri

Sivupalkissa: Uusi kampanja · Kampanjat (luku kertoo, montako odottaa hyväksyntää) · Kalenteri · Brändit ja arkistoidut · Asetukset · Kirjaudu ulos. Enintään 1000 px leveällä näytöllä valikko on ruudun alareunassa, brändit rajataan Kampanjat-sivulla ja uloskirjautuminen on Asetuksissa.

Ulkoasu noudattaa Drive-kansion "Ulkoasu toiseen projektiin" ohjetta: valkoinen tausta, laatikoilla vain reuna, sininen toiminnoille ja oranssi vain asioille, jotka vaativat käyttäjältä jotain. Tummaa teemaa ei ole. Värit ja fontit ovat `public/style.css`-tiedoston `:root`-lohkossa.

- **Kampanjat**: ruksi kampanjat ja valitse *Arkistoi* tai *Poista*. Arkistoitu piiloutuu listasta ja kalenterista ja on palautettavissa. Poisto vaatii vahvistuksen ja poistaa kampanjan ja sen tiedostot kokoajan tietokannasta. Videoita sisältäviä kampanjoita ei poisteta, eikä Drive-kansioihin kosketa.
- **Kalenteri** (malli: kilpailijavertailun kampanja-arkisto): kalenteri- ja listanäkymä, rivi ja väri brändeittäin, valmiit aikavälit tai oma, vertailu edelliseen vuoteen. Palkki kulkee kampanja-ajan mukaan, ✉ on uutiskirjeen lähetyspäivä. Kesken jääneissä on i-pallero, josta näkee syyn.
- **Brändin valinta**: lomakkeen "Valitse olemassa oleva brändi" listaa Driven brändikansiot (kansiot, joissa on Brändin rakennuspalikat -taulukko) ja aiempien kampanjoiden brändit.
- **Kirjautuminen** (SITE_PASSWORD): kirjautumisen jälkeen palataan näkymään, jota yritettiin avata.

## Google Drive -yhteys

Brändin nimellä tehtävät kampanjat ja kuvien lataus käyttävät käyttäjän omaa Google-tiliä. Kertaluonteinen asetus:

1. [Google Cloud Console](https://console.cloud.google.com/): ota käyttöön **Google Drive API** ja **Google Sheets API** (APIs & Services → Library).
2. Google Auth Platform → Branding: sovelluksen nimi Kokoaja. Audience: External ja **Publish app** (In production). Testing-tilassa yhteys vanhenee 7 päivässä.
3. Clients → Create client → Web application. Authorized redirect URI: `https://<palvelu>.onrender.com/oauth/google/callback`.
4. Renderiin `GOOGLE_CLIENT_ID` ja `GOOGLE_CLIENT_SECRET`, sitten Manual Deploy.
5. Kokoajan etusivulla **Yhdistä Google Drive**. Google varoittaa vahvistamattomasta sovelluksesta: Advanced → Go to Kokoaja. Yhteys tallentuu tietokantaan.

Drive-kuvat näytetään ja renderöidään kokoajan kautta allekirjoitetuilla osoitteilla (`/api/drive/images/...`), joten kuvia ei tarvitse jakaa julkisesti.

## Ympäristömuuttujat

| Muuttuja | Pakollinen | Mitä |
|---|---|---|
| `ANTHROPIC_API_KEY` | ei | Clauden API-avain. Ilman sitä tekstit kirjoittaa ajastettu Claude-ajo, ks. [CLAUDE_AJO.md](CLAUDE_AJO.md). |
| `DATABASE_URL` | Renderissä kyllä | Postgres (esim. Neonin ilmainen tietokanta). Ilman tätä tiedot tallennetaan kansioon `DATA_DIR` (oletus `./data`). |
| `DALTON_URL` | ei | Sivutarkastajan osoite, esim. `https://sivutarkastaja.onrender.com` |
| `DALTON_PASSWORD` | ei | Sivutarkastajan salasana |
| `ROUTINE_TOKEN` | ei | Claude-ajon API-käynnistimen avain. Jonotilassa uusi kampanja käynnistää ajon, ks. [CLAUDE_AJO.md](CLAUDE_AJO.md). |
| `CLAUDE_MODEL` | ei | Oletus `claude-opus-5-5` |
| `SITE_PASSWORD` | suositeltava | Sivuston salasana. Kirjautuminen säilyy selaimessa 30 päivää. Avoimiksi jäävät vain `/healthz`, Claude-ajon `/api/tasks` ja allekirjoitetut Drive-kuvat. Ilman muuttujaa sivusto on avoin. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | ei | Google OAuth -asiakas Drive-yhteydelle (brändin nimellä tehtävät kampanjat ja kuvien lataus), ks. yllä. |
| `PUBLIC_URL` | ei | Palvelun julkinen osoite. Renderissä tulee automaattisesti (`RENDER_EXTERNAL_URL`). |
| `GOOGLE_API_KEY` | ei | Google-rajapinnan avain (Drive API). Kuvapankki luetaan sillä, jos se on annettu. Ilman sitä luetaan Driven julkinen kansionäkymä. |

## Kaksi tapaa kirjoittaa tekstit

- **API-avaimella**: kampanja valmistuu napin painalluksesta muutamassa minuutissa.
- **Ilman API-avainta (Claude-ajo)**: sivu lukee sivun heti, ja tekstitehtävät jäävät jonoon. Claude Code -tehtävä käynnistyy uudesta kampanjasta sekä Luo uusi- ja Hyväksy-painikkeista, kirjoittaa tekstit Claude-tilauksella ja palauttaa ne, minkä jälkeen sivu tekee kuvat ja kirjeen. Ohje: [CLAUDE_AJO.md](CLAUDE_AJO.md).

## Käyttöönotto Renderissä

1. Luo Neonissa ilmainen projekti ja kopioi sen yhteysosoite (`postgres://…?sslmode=require`).
2. Renderissä: **New → Blueprint**, valitse tämä repo. `render.yaml` luo palvelun `kokoaja` (Docker, ilmainen, Frankfurt).
4. Avaa palvelun osoite ja kirjaudu `SITE_PASSWORD`-salasanalla. Ilman muuttujaa sivusto on avoin kaikille, jotka tietävät osoitteen.
4. Avaa palvelun osoite. Sivustolla ei ole salasanaa, joten kuka tahansa osoitteen tietävä voi käyttää sitä ja kuluttaa Claude-avaimen saldoa.

Ilmaisella Renderillä palvelu nukahtaa, kun sitä ei käytetä, ja herää ensimmäisellä käynnillä noin minuutissa. Sama koskee sivutarkastajaa, joten Daltonia yritetään tarvittaessa uudelleen.

## Kehitys

```
npm install
npm test
ANTHROPIC_API_KEY=… npm run dev
```

`npm run dev` sallii myös paikalliset osoitteet (testisivustot). Tuotannossa yksityiset ja paikalliset osoitteet estetään.
