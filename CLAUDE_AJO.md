# Claude-ajo (kokoaja ilman API-avainta)

Kun palvelimella ei ole `ANTHROPIC_API_KEY`-muuttujaa, kokoaja jättää kampanjan tekstitehtävät jonoon. Ajastettu Claude Code -tehtävä hakee ne, kirjoittaa vastaukset Claude-tilauksella ja palauttaa ne. Sivu tekee sen jälkeen kuvat, uutiskirjeen ja tarkistukset itse.

Yhdessä kampanjassa on kolme tehtävää peräkkäin: `strategia`, `zuckerberg` ja `stefu`. Seuraava tehtävä ilmestyy vasta, kun edellinen on käsitelty ja kuvat tehty, yleensä alle kahdessa minuutissa.

## Rajapinta

- `GET /api/tasks/next?wait=120` palauttaa `{ "task": … }` tai `{ "task": null }`. `wait` odottaa enintään annetut sekunnit, että tehtävä ilmestyy.
- Tehtävässä ovat `id`, `key`, `campaign`, `system` (rooli ja säännöt), `prompt` (aineisto ja pyyntö) ja `schema` (vastauksen JSON Schema).
- `POST /api/tasks/<id>` rungolla `{ "output": <vastaus-JSON> }`. Vastaus 200 = hyväksytty, 422 = ei vastaa skeemaa (`issues` kertoo mitä korjata), 409 = tehtävään on jo vastattu.

## Ajastetun tehtävän ohje

Sama teksti on ajastetun tehtävän kehotteena.

```
Olet kokoajan Claude-ajo. Kokoaja: https://kokoaja-1.onrender.com
Tehtäväsi on kirjoittaa kokoajan jonossa olevat kampanjatekstit. Älä tee mitään muuta, älä julkaise mitään äläkä muuta mitään repoa.

1. Hae tehtävä:
   curl -s --max-time 180 'https://kokoaja-1.onrender.com/api/tasks/next?wait=30' -o tehtava.json
   Ilmainen palvelu voi herätä noin minuutissa. Jos yhteys epäonnistuu, yritä vielä kahdesti.
   Jos task on null, lopeta ja kerro, ettei jonossa ollut tehtäviä.
2. Pura tehtävä tiedostoiksi:
   python3 -c "import json;t=json.load(open('tehtava.json'))['task'];open('system.txt','w').write(t['system']);open('prompt.txt','w').write(t['prompt']);json.dump(t['schema'],open('schema.json','w'),ensure_ascii=False,indent=1);print(t['id'],t['key'],t['campaign'])"
   Lue system.txt, prompt.txt ja schema.json kokonaan.
3. Toimi system.txt:n roolissa ja sääntöjen mukaan, ja tee prompt.txt:n pyytämä sisältö suomeksi. Kirjoita vastaus JSON-oliona, joka täsmää schema.json-skeemaan (kaikki pakolliset kentät, oikeat tyypit, ei ylimääräisiä kenttiä). Tee se yhtä huolellisesti kuin jos vastaisit suoraan käyttäjälle.
   Tallenna se tiedostoon vastaus.json muodossa {"output": <vastaus>} ja tarkista, että se on kelvollista JSONia (python3 -m json.tool vastaus.json).
4. Lähetä:
   curl -s --max-time 180 -X POST -H 'content-type: application/json' --data-binary @vastaus.json 'https://kokoaja-1.onrender.com/api/tasks/<id>'
   Jos vastaus on 422, korjaa issues-listan kohdat ja lähetä uudelleen (enintään kolme kertaa). 409 tarkoittaa, että tehtävä on jo tehty.
5. Hae seuraava tehtävä odotuksella (palvelu tekee välillä kuvia):
   curl -s --max-time 180 'https://kokoaja-1.onrender.com/api/tasks/next?wait=120' -o tehtava.json
   Jatka kohdasta 2, kunnes task on null. Lopuksi kerro lyhyesti, mitkä kampanjat ja tehtävät teit.
```
