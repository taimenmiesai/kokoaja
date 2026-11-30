#!/usr/bin/env bash
# Claude-ajon apuskripti: hakee kokoajan seuraavan tekstitehtävän ja lähettää vastauksen.
# Kutsuu vain kokoajan tehtävärajapintaa. Ohje: CLAUDE_AJO.md
#   scripts/claude-ajo.sh hae [odotus-sekunnit]   -> /tmp/claude-ajo/{tehtava.json,system.txt,prompt.txt,schema.json}
#   scripts/claude-ajo.sh laheta <tehtävän-id>    -> lähettää /tmp/claude-ajo/vastaus.json
set -euo pipefail
BASE="https://kokoaja-1.onrender.com"
DIR="/tmp/claude-ajo"
mkdir -p "$DIR"
cd "$DIR"

case "${1:-}" in
  hae)
    wait="${2:-30}"
    [[ "$wait" =~ ^[0-9]+$ ]] || { echo "Odotusajan pitää olla luku." >&2; exit 2; }
    for i in 1 2 3; do
      if curl -sS --fail --max-time 180 "$BASE/api/tasks/next?wait=$wait" -o tehtava.json; then break; fi
      [ "$i" = 3 ] && { echo "Kokoajaan ei saatu yhteyttä." >&2; exit 1; }
      echo "Yritetään uudelleen ($i/3)..." >&2
    done
    python3 - <<'PY'
import json
t = json.load(open('tehtava.json'))['task']
if not t:
    print('EI TEHTÄVIÄ')
else:
    open('system.txt', 'w').write(t['system'])
    open('prompt.txt', 'w').write(t['prompt'])
    json.dump(t['schema'], open('schema.json', 'w'), ensure_ascii=False, indent=1)
    print('TEHTÄVÄ', t['id'], t['key'], json.dumps(t['campaign'], ensure_ascii=False))
    print('Tiedostot: /tmp/claude-ajo/system.txt, prompt.txt, schema.json')
PY
    ;;
  laheta)
    id="${2:-}"
    [[ "$id" =~ ^[A-Za-z0-9_-]+\.[a-z]+$ ]] || { echo "Anna tehtävän id, esim. abc123.strategia." >&2; exit 2; }
    python3 -m json.tool vastaus.json > /dev/null || { echo "$DIR/vastaus.json ei ole kelvollista JSONia." >&2; exit 1; }
    code=$(curl -sS --max-time 180 -o vastaus-tulos.json -w '%{http_code}' -X POST -H 'content-type: application/json' --data-binary @vastaus.json "$BASE/api/tasks/$id")
    echo "HTTP $code"
    cat vastaus-tulos.json; echo
    ;;
  *)
    echo "Käyttö: $0 hae [odotus] | laheta <id>" >&2; exit 2 ;;
esac
