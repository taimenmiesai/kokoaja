'use strict';

// Käynnistää Claude-ajon (Claude Coden ajastettu tehtävä) API-käynnistimellä, kun
// kampanja luodaan jonotilassa. Ohje: CLAUDE_AJO.md.
// Rajapinta: https://platform.claude.com/docs/en/api/claude-code/routines-fire

const DEFAULT_ROUTINE_ID = 'trig_015hv9pMnixWXgoUqYoZ1UcW';
const ACTIVE_MS = 3 * 60 * 1000; // ajo hakee tehtäviä enintään 120 s odotuksella
const STARTUP_MS = 5 * 60 * 1000; // uuden ajon käynnistyminen ennen ensimmäistä hakua

function createRoutine({
  token = process.env.ROUTINE_TOKEN,
  routineId = process.env.ROUTINE_ID || DEFAULT_ROUTINE_ID,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  log = console,
} = {}) {
  if (!token) return null;
  const url = `https://api.anthropic.com/v1/claude_code/routines/${encodeURIComponent(routineId)}/fire`;
  let polling = 0;
  let lastPoll = -Infinity;
  let lastFire = -Infinity;

  /** Kutsu tehtävähaun alussa ja lopussa: kertoo, että ajo on jo käynnissä. */
  function pollStarted() {
    polling++;
    lastPoll = now();
  }
  function pollEnded() {
    polling = Math.max(0, polling - 1);
    lastPoll = now();
  }

  function running() {
    const t = now();
    return polling > 0 || t - lastPoll < ACTIVE_MS || t - lastFire < STARTUP_MS;
  }

  /** Käynnistää ajon, ellei se ole jo käynnissä. Ei koskaan heitä virhettä. */
  async function fire(text) {
    if (running()) return { fired: false, reason: 'running' };
    lastFire = now();
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'anthropic-version': '2023-06-01',
          'anthropic-beta': 'experimental-cc-routine-2026-04-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ text: String(text || '').slice(0, 2000) }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        lastFire = -Infinity;
        const body = await res.text().catch(() => '');
        log.error(`Claude-ajon käynnistys epäonnistui: HTTP ${res.status} ${body.slice(0, 300)}`);
        return { fired: false, reason: `http ${res.status}` };
      }
      log.log('Claude-ajo käynnistetty.');
      return { fired: true };
    } catch (err) {
      lastFire = -Infinity;
      log.error('Claude-ajon käynnistys epäonnistui:', err.message);
      return { fired: false, reason: 'error' };
    }
  }

  return { fire, pollStarted, pollEnded, running };
}

module.exports = { createRoutine, DEFAULT_ROUTINE_ID };
