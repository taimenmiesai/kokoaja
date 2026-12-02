# Kokoaja

Kampanjakokoaja: syötä sivuston osoite, ja napin painalluksella syntyy kampanjarakenne ja kaikki materiaali tarkasteltavaksi.

- **John Dalton** tarkastaa sivuston (sivutarkastajan rajapinnan kautta, jos se on kytketty).
- **Zuckerberg** tekee Meta-kampanjan rakenteen, mainostekstit ja mainoskuvat (Facebook 1200×628, Instagram 1080×1350, story 1080×1920).
- **Stefu** tekee Custobar-uutiskirjeen HTML- ja tekstiversiona sekä esikatselukuvat.

Mitään ei julkaista Metaan eikä Custobariin. Kaikki materiaali jää vain tarkasteltavaksi ja ladattavaksi. Olemassa olevia repoja (sivutarkastaja, metamainonta, sahkoposti) ei muuteta, vaan niiden säännöt on otettu tähän pohjaksi.

## Valinnat

- **Kanavat**: Facebook, Instagram ja uutiskirje (Custobar) raksiruuduilla, vähintään yksi. Vain valittujen kanavien materiaali tehdään: ilman Facebookia ja Instagramia Zuckerberg ohitetaan, ilman uutiskirjettä Stefu ohitetaan. Instagram tarkoittaa julkaisua ja storya.
- **Aikataulu**: alku, valinnainen loppu ja uutiskirjeen lähetysaika, päivä ja kellonaika Suomen aikaa. Oletus on seuraava arkipäivä klo 9.00 ja kesto kaksi viikkoa. Ajat menevät kampanjarunkoon, Metan esikatseluun (start_time, end_time) ja kirjeen tietoihin. Mitään ei ajasteta eikä lähetetä.

## Miten kampanja syntyy

1. Sivuston profiili: teksti, kuvat, logo, värit ja fontit luetaan selaimella. Mainokset ja kirje käyttävät sivuston omaa ilmettä ja omia kuvia (ei tekoälykuvia).
2. Dalton tarkastaa sivun samaan aikaan. Jos Dalton ei vastaa, kampanja jatkuu ilman tarkastusta.
3. Strategia: pääviesti, kulmat, hakusanat, laskeutumissivut, aikataulu ja mittarit.
4. Zuckerberg: kampanja, mainosryhmät ja enintään kolme mainosta kolmessa koossa. Mukana API-esikatselu (tila PAUSED), jota ei lähetetä minnekään.
5. Stefu: uutiskirje Custobarin moduulirakenteella (`--weblink--`, `--unsubscribe_link--`, `CUSTOBAR_`-paikkamerkit).
6. Koneelliset tarkistukset: pituudet, hakusanat, UTM-seuranta, kohdesivut, alt-tekstit, linkit ja kirjeen koko.

Kampanjat ajetaan yksi kerrallaan, ja jonossa voi olla enintään kolme.

## Ympäristömuuttujat

| Muuttuja | Pakollinen | Mitä |
|---|---|---|
| `ANTHROPIC_API_KEY` | ei | Clauden API-avain. Ilman sitä tekstit kirjoittaa ajastettu Claude-ajo, ks. [CLAUDE_AJO.md](CLAUDE_AJO.md). |
| `DATABASE_URL` | Renderissä kyllä | Postgres (esim. Neonin ilmainen tietokanta). Ilman tätä tiedot tallennetaan kansioon `DATA_DIR` (oletus `./data`). |
| `DALTON_URL` | ei | Sivutarkastajan osoite, esim. `https://sivutarkastaja.onrender.com` |
| `DALTON_PASSWORD` | ei | Sivutarkastajan salasana |
| `ROUTINE_TOKEN` | ei | Claude-ajon API-käynnistimen avain. Jonotilassa uusi kampanja käynnistää ajon, ks. [CLAUDE_AJO.md](CLAUDE_AJO.md). |
| `CLAUDE_MODEL` | ei | Oletus `claude-opus-5-5` |

## Kaksi tapaa kirjoittaa tekstit

- **API-avaimella**: kampanja valmistuu napin painalluksesta muutamassa minuutissa.
- **Ilman API-avainta (Claude-ajo)**: sivu hakee profiilin ja sivutarkastuksen heti, ja tekstitehtävät jäävät jonoon. Ajastettu Claude Code -tehtävä käy kerran tunnissa, kirjoittaa tekstit Claude-tilauksella ja palauttaa ne, minkä jälkeen sivu tekee kuvat ja kirjeen. Ohje: [CLAUDE_AJO.md](CLAUDE_AJO.md).

## Käyttöönotto Renderissä

1. Luo Neonissa ilmainen projekti ja kopioi sen yhteysosoite (`postgres://…?sslmode=require`).
2. Renderissä: **New → Blueprint**, valitse tämä repo. `render.yaml` luo palvelun `kokoaja` (Docker, ilmainen, Frankfurt).
3. Täytä ympäristömuuttujat yllä olevan taulukon mukaan.
4. Avaa palvelun osoite. Sivustolla ei ole salasanaa, joten kuka tahansa osoitteen tietävä voi käyttää sitä ja kuluttaa Claude-avaimen saldoa.

Ilmaisella Renderillä palvelu nukahtaa, kun sitä ei käytetä, ja herää ensimmäisellä käynnillä noin minuutissa. Sama koskee sivutarkastajaa, joten Daltonia yritetään tarvittaessa uudelleen.

## Kehitys

```
npm install
npm test
ANTHROPIC_API_KEY=… npm run dev
```

`npm run dev` sallii myös paikalliset osoitteet (testisivustot). Tuotannossa yksityiset ja paikalliset osoitteet estetään.
