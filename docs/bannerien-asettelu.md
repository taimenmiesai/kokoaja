# Bannerien asetteluohje

Käyttäjän ohje 6.12.2026. Kokoajan mainoskuvat (`lib/creative.js`) ja agenttien kuvatekstit
(`lib/agents.js`, `LAYOUT_RULES`) noudattavat tätä. Ohjetta sovelletaan kunkin median omiin
vaatimuksiin parhaan lopputuloksen saamiseksi (ks. lopun taulukko).

Toimivan bannerin asettelussa tärkeintä on selkeä visuaalinen hierarkia, joka ohjaa katseen
ydinviestistä toimintakehotteeseen (CTA) muutamassa sekunnissa.

## 1. Elementtien järjestys ja hierarkia

- **Logo (ylä- tai alakulma):** näkyvillä tunnistettavuuden vuoksi, mutta ei pääosassa. Ylävasen on luontevin katseen aloituskohta.
- **Otsikko / arvolupaus (keskellä tai vasemmalla):** suurin tekstielementti. Mieluiten alle 5–7 sanaa: mitä tarjoat tai minkä ongelman ratkaiset.
- **Kuva (taustalla tai oikealla):** yksi vahva visuaalinen elementti. Ei monimutkaisia taustoja, jotka heikentävät luettavuutta.
- **CTA-painike (alaosassa tai oikealla):** selvästi erottuva kontrasti- tai tehosteväri ("Tutustu", "Tilaa nyt"), katseen luonnollisessa päätepisteessä.

## 2. Sommittelu ja tasapaino

- **Väljyys:** reilusti tyhjää tilaa elementtien ympärille ja reunoille.
- **Kolmasosasääntö:** tärkeimmät elementit 3×3-ruudukon leikkauspisteisiin keskikohdan sijaan.
- **Kontrasti:** teksti erottuu taustasta. Valokuvan päällä tekstin alle tumma tai vaalea läpikuultava pinta (overlay).

## 3. Asettelu koon mukaan

| Muoto | Asettelu |
|---|---|
| Vaaka (728×90, 970×250) | Vasemmalta oikealle: logo vasemmalle, otsikko keskelle, CTA oikealle. |
| Neliö / suorakulmio (300×250, 1080×1080) | Ylhäältä alas: logo ylös, pääkuva ja otsikko keskelle, CTA alas. |
| Pysty (160×600, 300×600) | Kerroksittain: logo, tiivis otsikko, kuva, alimpana selkeä painike. |

## 4. Vältä

- **Liikaa tekstiä:** banneri ei ole esite. Karsi selitykset.
- **Liian pienet fontit:** luettava mobiilissa ilman suurentamista.
- **Epäselvä kehys:** valkoisella tai vaalealla taustalla ohut harmaa kehys.

## Miten kokoaja soveltaa ohjetta

| Media | Toteutus |
|---|---|
| Google Display, vaaka 728×90 ja 970×250 | Kuva taustalla tummalla läpikuultavalla pinnalla. Logo vaalealla pinnalla vasemmalla, otsikko keskellä, CTA oikealla. Tukilause vain 970×250:ssä. |
| Google Display 320×50 | Liian pieni kaikelle: otsikko ja CTA, kehys. |
| Google Display 300×250, 336×280 | Logo ylhäällä, kuva keskellä ja otsikko sen päällä alaosan tummalla liukupinnalla, CTA keskellä alhaalla, kehys. |
| Google Display 300×600, 160×600 | Logo, otsikko (300×600:ssä myös tukilause), kuva, CTA koko leveydeltä alimpana, kehys. |
| Google responsiivinen display (1200×628, 1200×1200, 960×1200) | Kuten Meta-kuvat. Google kokoaa lisäksi omat versionsa otsikoista ja kuvauksista. |
| Meta (Facebook, Instagram) | Logo ylävasemmalla vaalealla pinnalla. Otsikko suurin, yksi tukilause, katseen päätepisteenä osoite ja nuoli. Ei painiketta kuvassa, koska Meta näyttää oman CTA-painikkeensa kuvan alla (päätös 6.12.). Yläotsikko vain story-kuvassa. |
| Uutiskirje (Custobar, Brevo) | Pääkuvassa ei tekstiä: otsikko, ingressi ja yksi pää-CTA ovat kirjeessä HTML-tekstinä, mikä on sähköpostissa luettavampaa ja toimii, vaikka kuvat eivät lataudu. Logo kirjeen ylälaidassa. |

Pienin fonttikoko bannereissa on 12 px (otsikko pienenee vain siihen asti). Tarkistukset varoittavat,
jos kuvan otsikossa on yli 7 sanaa tai bannerin CTA on yli 2 sanaa tai 15 merkkiä.
Brändille ladattu logo (Drive) sijoitetaan samoihin paikkoihin kuin sivustolta löytynyt logo.
