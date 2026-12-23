'use strict';

// Sivuston salasana (SITE_PASSWORD). Kirjautuminen tallentuu allekirjoitettuun evästeeseen
// 30 päiväksi. Ilman muuttujaa sivusto on avoin kuten ennenkin.
// Avoimiksi jäävät: terveystarkistus, kirjautuminen, Claude-ajon tehtävärajapinta (ajo ei voi
// kirjautua) ja allekirjoitetut Drive-kuvat (mainosten renderöinti hakee ne ilman evästettä).

const crypto = require('node:crypto');

const COOKIE = 'kokoaja';
const MAX_AGE = 30 * 24 * 3600;
const OPEN = [/^\/healthz$/, /^\/kirjaudu$/, /^\/api\/login$/, /^\/style\.css$/, /^\/api\/tasks\//, /^\/api\/drive\/images\//];

/** Paluuosoite kirjautumisen jälkeen: vain saman sivuston polku (ei //toinen.fi). */
function safeNext(v) {
  const s = String(v || '');
  return /^\/(?![/\\])[^\s\\]*$/.test(s) && s.length <= 500 && !s.startsWith('/kirjaudu') && !s.startsWith('/api/') ? s : '/';
}

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function loginPage(error = '', next = '/') {
  return `<!doctype html><html lang="fi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Kirjaudu · Kokoaja</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;600;700&family=Poppins:wght@600;700&display=swap"><link rel="stylesheet" href="/style.css"></head>
<body><header class="side-top"><a href="/" class="logo">Kokoaja</a></header>
<main id="app"><form class="card stack" method="post" action="/api/login" style="max-width:420px;margin:40px auto">
<h1>Kirjaudu</h1>
<input type="hidden" name="next" value="${esc(safeNext(next))}">
<div><label for="password">Salasana</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus></div>
${error ? `<p class="error" role="alert">${error}</p>` : ''}
<div class="actions"><button class="primary" type="submit">Kirjaudu</button></div>
</form></main>
<script>
// Selain säilyttää osoitteen #-osan uudelleenohjauksessa: palataan samaan näkymään kirjautumisen jälkeen.
(function () { var n = document.querySelector('input[name=next]'); if (n && n.value === '/' && location.hash.indexOf('#/') === 0) n.value = '/' + location.hash; })();
</script></body></html>`;
}

function readCookie(req) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function createAuth(password) {
  if (!password) return null;
  const key = crypto.createHash('sha256').update('kokoaja-istunto:' + password).digest();
  const sign = (v) => crypto.createHmac('sha256', key).update(v).digest('base64url');
  const fails = new Map();

  function token() {
    const until = String(Math.floor(Date.now() / 1000) + MAX_AGE);
    return `${until}.${sign(until)}`;
  }

  function valid(req) {
    const t = readCookie(req);
    if (!t) return false;
    const [until, sig] = t.split('.');
    if (!until || !sig || Number(until) < Date.now() / 1000) return false;
    const want = sign(until);
    return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  }

  function checkPassword(given) {
    const a = crypto.createHash('sha256').update(String(given || '')).digest();
    const b = crypto.createHash('sha256').update(password).digest();
    return crypto.timingSafeEqual(a, b);
  }

  /** Estää arvailun: enintään 10 väärää yritystä 15 minuutissa osoitetta kohden. */
  function limited(ip) {
    const now = Date.now();
    const f = fails.get(ip);
    if (!f || f.until < now) return false;
    return f.count >= 10;
  }
  function failed(ip) {
    const now = Date.now();
    const f = fails.get(ip);
    if (!f || f.until < now) fails.set(ip, { count: 1, until: now + 15 * 60 * 1000 });
    else f.count++;
    if (fails.size > 1000) for (const [k, v] of fails) if (v.until < now) fails.delete(k);
  }

  function setCookie(req, res, value, maxAge) {
    const secure = req.secure ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
  }

  /** Express-reitit ja suojaus. Kutsutaan ennen muita reittejä. */
  function install(app, express) {
    app.get('/kirjaudu', (req, res) => {
      if (valid(req)) return res.redirect(303, safeNext(req.query.next));
      res.type('html').send(loginPage('', req.query.next));
    });
    app.post('/api/login', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
      const form = !req.is('application/json');
      const ip = req.ip || '';
      const next = safeNext((req.body || {}).next);
      if (limited(ip)) {
        const msg = 'Liian monta yritystä. Odota 15 minuuttia.';
        return form ? res.status(429).type('html').send(loginPage(msg, next)) : res.status(429).json({ error: msg });
      }
      if (!checkPassword((req.body || {}).password)) {
        failed(ip);
        const msg = 'Väärä salasana.';
        return form ? res.status(401).type('html').send(loginPage(msg, next)) : res.status(401).json({ error: msg });
      }
      fails.delete(ip);
      setCookie(req, res, token(), MAX_AGE);
      return form ? res.redirect(303, next) : res.json({ ok: true });
    });
    app.post('/api/logout', (req, res) => {
      setCookie(req, res, '', 0);
      res.json({ ok: true });
    });
    app.use((req, res, next) => {
      if (OPEN.some((r) => r.test(req.path)) || valid(req)) return next();
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Kirjaudu sisään.' });
      const back = safeNext(req.originalUrl);
      return res.redirect(303, back === '/' ? '/kirjaudu' : '/kirjaudu?next=' + encodeURIComponent(back));
    });
  }

  return { install, valid };
}

module.exports = { createAuth, safeNext };
