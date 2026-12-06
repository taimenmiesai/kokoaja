# Claude-ajo (kokoaja ilman API-avainta)

Kun palvelimella ei ole `ANTHROPIC_API_KEY`-muuttujaa, kokoaja jättää kampanjan tekstitehtävät jonoon. Claude Code -tehtävä "Kokoajan Claude-ajo" hakee ne, kirjoittaa vastaukset Claude-tilauksella ja palauttaa ne. Sivu tekee sen jälkeen kuvat, uutiskirjeen ja tarkistukset itse.

Yhdessä kampanjassa on enintään neljä tehtävää peräkkäin: `strategia`, `zuckerberg`, `larry` ja `stefu`. Valitsematta jätettyjen kanavien tehtäviä ei tule. Seuraava tehtävä ilmestyy vasta, kun edellinen on käsitelty ja kuvat tehty, yleensä alle kahdessa minuutissa. Rungon jälkeen kampanja pysähtyy käyttäjän hyväksyntään (runko ja sivuprofiili). Luo uusi tuo uuden `strategia`-tehtävän, ja sivuprofiilin hyväksyntä tuo seuraavat tehtävät. Molemmat käynnistävät ajon uudelleen, jos se ei ole käynnissä. Jos vastauksessa on brändin kiellettyjä sanoja, perään tulee korjaustehtävä (esim. `zuckerberg-korjaus`), jossa on edellinen vastaus ja löydetyt sanat; ajo käsittelee sen kuten muutkin.

Kuvatekstien säännöt (bannerien asetteluohje, [docs/bannerien-asettelu.md](docs/bannerien-asettelu.md)) tulevat tehtävän `system`-tekstissä, joten ajon ei tarvitse lukea ohjetta erikseen.

## Käynnistys uudesta kampanjasta

Tehtävällä ei ole aikataulua. Kokoaja käynnistää sen API-käynnistimellä aina, kun sivulla luodaan kampanja, ellei ajo ole jo käynnissä (ajo on hakenut tehtäviä viimeisen 3 minuutin aikana tai se käynnistettiin alle 5 minuuttia sitten). Käynnissä oleva ajo hakee myös uudet kampanjat, koska se jatkaa, kunnes jono on tyhjä.

Käyttöönotto:

1. Avaa tehtävä osoitteessa claude.ai/code/routines. Poista aikataulu, lisää käynnistimeksi API ja paina Generate token. Avain näkyy vain kerran.
2. Lisää avain Renderin palveluun ympäristömuuttujaksi `ROUTINE_TOKEN`. `ROUTINE_ID` tarvitaan vain, jos tehtävä vaihtuu (oletus `trig_015hv9pMnixWXgoUqYoZ1UcW`).
3. Pidä tehtävä käytössä. Pois päältä olevaa tehtävää ei voi käynnistää API:lla.

Jos käynnistys epäonnistuu, kampanja syntyy silti, virhe näkyy Renderin lokissa ja ajon voi käynnistää käsin (Run now). Rajat: 30 käynnistystä tunnissa tehtävää kohden.

## Rajapinta

- Apuskripti: `scripts/claude-ajo.sh hae [odotus]` ja `scripts/claude-ajo.sh laheta <id>`. Tiedostot ovat kansiossa `/tmp/claude-ajo`.
- `GET /api/tasks/next?wait=120` palauttaa `{ "task": … }` tai `{ "task": null }`. `wait` odottaa enintään annetut sekunnit, että tehtävä ilmestyy.
- Tehtävässä ovat `id`, `key`, `campaign`, `system` (rooli ja säännöt), `prompt` (aineisto ja pyyntö) ja `schema` (vastauksen JSON Schema).
- `POST /api/tasks/<id>` rungolla `{ "output": <vastaus-JSON> }`. Vastaus 200 = hyväksytty, 422 = ei vastaa skeemaa (`issues` kertoo mitä korjata), 409 = tehtävään on jo vastattu.

## Ajastetun tehtävän ohje

Ajo käyttää vain apuskriptiä `scripts/claude-ajo.sh`, joka on sallittu tiedostossa `.claude/settings.json`. Kiinteä komento täsmää lupasääntöön joka kerta. Sama teksti on ajastetun tehtävän kehotteena.

```
Olet kokoajan Claude-ajo. Kirjoitat kokoajan jonossa olevat kampanjatekstit. Älä tee mitään muuta: älä julkaise mitään, älä muuta repoa äläkä kutsu verkkoa muuten kuin alla olevalla skriptillä.

Aja komennot repon juurihakemistossa täsmälleen tässä muodossa:
1. Hae tehtävä: scripts/claude-ajo.sh hae 120
   Ilmainen palvelu voi herätä noin minuutissa ja ensimmäinen tehtävä ilmestyä vasta, kun sivu on luettu; skripti yrittää itse kolmesti.
   Jos tulos on EI TEHTÄVIÄ, lopeta ja kerro, ettei jonossa ollut tehtäviä.
2. Lue kokonaan /tmp/claude-ajo/system.txt, /tmp/claude-ajo/prompt.txt ja /tmp/claude-ajo/schema.json.
3. Toimi system.txt:n roolissa ja sääntöjen mukaan, ja tee prompt.txt:n pyytämä sisältö suomeksi. Kirjoita vastaus JSON-oliona, joka täsmää schema.json-skeemaan (kaikki pakolliset kentät, oikeat tyypit, ei ylimääräisiä kenttiä). Tee se yhtä huolellisesti kuin jos vastaisit suoraan käyttäjälle.
   Tallenna se tiedostoon /tmp/claude-ajo/vastaus.json muodossa {"output": <vastaus>}.
4. Lähetä: scripts/claude-ajo.sh laheta <tehtävän id kohdasta 1>
   HTTP 422: korjaa issues-listan kohdat vastaus.json-tiedostoon ja lähetä uudelleen (enintään kolme kertaa). HTTP 409: tehtävä on jo tehty.
5. Hae seuraava tehtävä: scripts/claude-ajo.sh hae 120
   Palvelu tekee välillä kuvia, joten odotus on pidempi. Jatka kohdasta 2, kunnes tulos on EI TEHTÄVIÄ. Lopuksi kerro lyhyesti, mitkä kampanjat ja tehtävät teit.
```
