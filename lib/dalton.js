'use strict';

// John Dalton = sivutarkastaja (taimenmiesai/sivutarkastaja). Kokoaja käyttää sen
// rajapintaa sellaisenaan eikä koske sen koodiin tai tietokantaan.

const TIMEOUT_MS = 180_000; // Ilmainen Render-palvelu herää noin minuutissa.

class DaltonError extends Error {}

const WAKE_TRIES = 18;

function createDalton({ baseUrl, password, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!baseUrl) return null;
  const base = baseUrl.replace(/\/+$/, '');
  let cookie = '';

  async function call(path, init = {}) {
    const res = await fetchImpl(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(init.headers || {}) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      // Tyhjä tai muu kuin JSON-vastaus.
    }
    return { res, body };
  }

  async function login() {
    if (!password) return;
    const { res, body } = await call('/api/login', { method: 'POST', body: JSON.stringify({ password }) });
    if (!res.ok) throw new DaltonError('Sivutarkastajaan ei päässyt sisään: ' + ((body && body.error) || res.status));
    const set = res.headers.get('set-cookie') || '';
    const m = set.match(/st_auth=[^;]+/);
    if (m) cookie = m[0];
  }

  async function withAuth(path, init) {
    let r = await call(path, init);
    if (r.res.status === 401) {
      await login();
      r = await call(path, init);
    }
    return r;
  }

  /**
   * Herättää sivutarkastajan. Ilmainen Render-palvelu nukahtaa käyttämättömänä ja vastaa
   * herätessään virheillä 502–504 tai ei ollenkaan, joten /healthz-osoitetta kysytään,
   * kunnes se vastaa (enintään WAKE_TRIES kertaa 10 sekunnin välein).
   */
  async function wake() {
    for (let i = 0; i < WAKE_TRIES; i++) {
      try {
        const res = await fetchImpl(base + '/healthz', { signal: AbortSignal.timeout(30_000) });
        // Mikä tahansa muu kuin yhdyskäytävän virhe tarkoittaa, että palvelin on hereillä.
        if (![502, 503, 504].includes(res.status)) return;
      } catch {
        // Palvelu käynnistyy vielä.
      }
      await sleep(10_000);
    }
    throw new DaltonError('Sivutarkastaja ei herännyt kolmessa minuutissa.');
  }

  /** Tarkastaa osoitteen. Herättää palvelun ensin ja yrittää uudelleen, jos se on kiireinen tai vasta käynnistyy. */
  async function analyze(url) {
    await wake();
    for (let attempt = 0; ; attempt++) {
      const { res, body } = await withAuth('/api/analyze', { method: 'POST', body: JSON.stringify({ url }) });
      if (res.ok && body) return body;
      if ([502, 503, 504].includes(res.status) && attempt < 4) {
        await sleep(15_000);
        continue;
      }
      throw new DaltonError((body && body.error) || `Sivutarkastaja vastasi virheellä ${res.status}.`);
    }
  }

  return { analyze, reportUrl: (id) => (id ? `${base}/?id=${encodeURIComponent(id)}` : null) };
}

/** Tiivistää sivutarkastajan raportin kokoajaa ja tekoälyä varten (ei kuvakaappausta). */
function digest(report, reportUrl) {
  const seo = report.seo || null;
  const issues = seo
    ? seo.checks
        .filter((c) => c.status !== 'ok')
        .slice(0, 10)
        .map((c) => ({ group: c.group, status: c.status, label: c.label, result: c.result }))
    : [];
  return {
    id: report.id || null,
    reportUrl: reportUrl || null,
    url: report.url,
    title: report.title || '',
    checkedAt: report.checkedAt,
    score: report.overall ? report.overall.score : null,
    grade: report.overall ? report.overall.grade : null,
    parts: report.overall ? report.overall.parts.map(({ label, points, weight }) => ({ label, points, weight })) : [],
    contrastFailingPairs: report.contrast ? report.contrast.failingPairs : null,
    linkIssues: Array.isArray(report.links) ? report.links.length : null,
    lix: report.readability && !report.readability.empty ? report.readability.lix : null,
    seoScore: seo ? seo.seoScore : null,
    geoScore: seo ? seo.geoScore : null,
    seoIssues: issues,
    history: Array.isArray(report.history)
      ? report.history.slice(0, 10).map((h) => ({
          id: h.id,
          checkedAt: h.checkedAt,
          score: h.summary ? h.summary.score : null,
          grade: h.summary ? h.summary.grade : null,
        }))
      : [],
  };
}

module.exports = { createDalton, digest, DaltonError };
