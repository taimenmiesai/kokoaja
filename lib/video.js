'use strict';

// Videomainos sivuston omista kuvista ja mainoksen teksteistä, ilman tekoälyvideota.
// Animoitu HTML-sivu kuvataan ruutu kerrallaan selaimella (animaatiot pysäytetään ja
// siirretään tarkkaan hetkeen), ja ffmpeg tekee ruuduista MP4:n (H.264). Ei ääntä;
// rakenne jättää paikan rojaltivapaalle taustamusiikille myöhemmin.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { withPage, withBrowserClosed } = require('./browser');
const { fontLinks } = require('./creative');
const { esc } = require('./util');
const { VIDEO_SIZES, VIDEO_SECONDS } = require('./options');

const FPS = 25;
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

let ffmpegOk = null;
function hasFfmpeg() {
  if (ffmpegOk === null) {
    try {
      ffmpegOk = spawnSync(FFMPEG, ['-version'], { stdio: 'ignore' }).status === 0;
    } catch {
      ffmpegOk = false;
    }
  }
  return ffmpegOk;
}

/**
 * @param spec  { kicker, headline, sub, cta, images: [url, url] }
 * @param ctx   { brand, brandName, logo, domain }
 */
function videoHtml(spec, ctx, [w, h]) {
  const b = ctx.brand;
  const u = Math.min(w, h) / 1080;
  const wide = w > h;
  const [img1, img2] = [spec.images[0], spec.images[1] || spec.images[0]];
  const brandMark = ctx.logo ? `<img class="logo" src="${esc(ctx.logo)}" alt="">` : `<b class="name">${esc(ctx.brandName)}</b>`;
  return `<!doctype html><html lang="fi"><head><meta charset="utf-8">${fontLinks(b)}<style>
:root{--u:${u}px;--p:${b.primary};--pd:${b.primaryDeep};--on:${b.onPrimary};--dark:${b.dark};--light:${b.light};
--fh:${b.fontHeading}, Helvetica, Arial, sans-serif;--fb:${b.fontBody}, Helvetica, Arial, sans-serif}
*{box-sizing:border-box;margin:0}
html,body{width:${w}px;height:${h}px;overflow:hidden;background:var(--dark)}
.v{position:relative;width:${w}px;height:${h}px;overflow:hidden;font-family:var(--fb);color:#fff;-webkit-font-smoothing:antialiased}
.ph{position:absolute;inset:0;overflow:hidden}
.ph img{width:100%;height:100%;object-fit:cover;display:block}
.ph1 img{animation:kb1 ${VIDEO_SECONDS}s linear both}
.ph2{opacity:0;animation:fadein .5s 4.3s ease-out both}
.ph2 img{animation:kb2 ${VIDEO_SECONDS}s linear both}
@keyframes kb1{from{transform:scale(1.02)}to{transform:scale(1.18) translateY(-2%)}}
@keyframes kb2{from{transform:scale(1.15) translateX(2%)}to{transform:scale(1.02)}}
.shade{position:absolute;inset:0;background:linear-gradient(${wide ? '90deg' : '0deg'},rgba(0,0,0,.72) 0%,rgba(0,0,0,.35) 45%,transparent 70%)}
.txt{position:absolute;${wide ? 'left:calc(var(--u)*90);top:0;bottom:0;width:48%;justify-content:center' : 'left:calc(var(--u)*70);right:calc(var(--u)*70);bottom:calc(var(--u)*170)'};display:flex;flex-direction:column}
.kicker{align-self:flex-start;background:var(--p);color:var(--on);font-weight:800;text-transform:uppercase;letter-spacing:.06em;border-radius:999px;font-size:calc(var(--u)*30);padding:calc(var(--u)*12) calc(var(--u)*26);animation:up .5s .3s ease-out both, out .4s 4.1s ease-in forwards}
.head{font-family:var(--fh);font-weight:800;letter-spacing:-.02em;line-height:1.05;font-size:calc(var(--u)*${wide ? 84 : 96});margin-top:calc(var(--u)*26);text-wrap:balance;animation:up .6s .6s ease-out both, out .4s 4.1s ease-in forwards}
.sub{position:absolute;${wide ? 'left:calc(var(--u)*90);width:48%;top:0;bottom:0;display:flex;align-items:center' : 'left:calc(var(--u)*70);right:calc(var(--u)*70);bottom:calc(var(--u)*170)'};font-family:var(--fh);font-weight:700;line-height:1.15;font-size:calc(var(--u)*${wide ? 64 : 72});text-wrap:balance;animation:up .6s 4.9s ease-out both}
.end{position:absolute;inset:0;background:var(--dark);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(var(--u)*44);text-align:center;padding:calc(var(--u)*80);opacity:0;animation:fadein .5s 7.4s ease-out both}
.end .logo{max-height:calc(var(--u)*140);max-width:70%;object-fit:contain;background:#fff;border-radius:calc(var(--u)*20);padding:calc(var(--u)*24)}
.end .name{font-family:var(--fh);font-size:calc(var(--u)*90);font-weight:800}
.end .cta{background:var(--p);color:var(--on);font-weight:800;font-size:calc(var(--u)*48);padding:calc(var(--u)*24) calc(var(--u)*56);border-radius:calc(var(--u)*16);animation:pop .5s 7.9s ease-out both}
.end .dom{font-size:calc(var(--u)*38);opacity:.85;animation:up .5s 8.2s ease-out both}
@keyframes fadein{from{opacity:0}to{opacity:1}}
@keyframes up{from{opacity:0;transform:translateY(calc(var(--u)*40))}to{opacity:1;transform:none}}
@keyframes out{to{opacity:0}}
@keyframes pop{from{opacity:0;transform:scale(.85)}to{opacity:1;transform:none}}
</style></head><body><div class="v">
<div class="ph ph1"><img src="${esc(img1)}" alt=""></div>
<div class="ph ph2"><img src="${esc(img2)}" alt=""></div>
<div class="shade"></div>
<div class="txt"><span class="kicker">${esc(spec.kicker)}</span><h1 class="head">${esc(spec.headline)}</h1></div>
<p class="sub">${esc(spec.sub)}</p>
<div class="end">${brandMark}<span class="cta">${esc(spec.cta)}</span><span class="dom">${esc(ctx.domain)}</span></div>
</div></body></html>`;
}

/** Tekee yhden MP4-videon. Palauttaa Bufferin. */
async function renderVideo(spec, sizeKey, ctx, { allowPrivate = false, seconds = VIDEO_SECONDS, fps = FPS } = {}) {
  if (!hasFfmpeg()) {
    const e = new Error('ffmpeg puuttuu palvelimelta, joten videota ei voi tehdä.');
    e.userFacing = true;
    throw e;
  }
  const [w, h] = VIDEO_SIZES[sizeKey].size;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-video-'));
  try {
    await captureFrames(spec, ctx, [w, h], dir, { allowPrivate, seconds, fps });
    // Selain suljetaan koodauksen ajaksi, eikä sitä avata ennen kuin ffmpeg on valmis.
    return await withBrowserClosed(() => encode(dir, fps));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Kuvaa animaation ruudut JPEG-tiedostoiksi kansioon. */
function captureFrames(spec, ctx, [w, h], dir, { allowPrivate, seconds, fps }) {
  return withPage(
    async (page) => {
      await page.setContent(videoHtml(spec, ctx, [w, h]), { waitUntil: 'load', timeout: 30_000 }).catch(() => {});
      await page.evaluate(async () => {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]);
        await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 8000); }))));
        document.getAnimations().forEach((a) => a.pause());
      });
      // Otsikko pienennetään, jos se ei mahdu. Mitataan hetkellä, jolloin teksti on paikallaan
      // (alun liukuma siirtää sitä alaspäin ja kasvattaisi korkeutta).
      await page.evaluate(() => {
        document.getAnimations().forEach((a) => (a.currentTime = 3000));
        const box = document.querySelector('.txt');
        const head = document.querySelector('.head');
        let size = parseFloat(getComputedStyle(head).fontSize);
        while ((box.scrollHeight > box.clientHeight + 8 || head.getBoundingClientRect().top < window.innerHeight * 0.2) && size > 40) {
          size -= 4;
          head.style.fontSize = size + 'px';
        }
      });

      // Ruudut levylle. ffmpeg ajetaan vasta, kun selain on suljettu: yhtä aikaa ne eivät
      // mahdu Renderin ilmaisen palvelun 512 Mt:n muistiin.
      const frames = Math.round(seconds * fps);
      for (let i = 0; i < frames; i++) {
        await page.evaluate((ms) => document.getAnimations().forEach((a) => (a.currentTime = ms)), (i * 1000) / fps);
        await page.screenshot({ type: 'jpeg', quality: 88, path: path.join(dir, `f${String(i).padStart(4, '0')}.jpg`) });
      }
    },
    { allowPrivate, viewport: { width: w, height: h } }
  );
}

/**
 * Koodaa ruudut MP4:ksi (H.264, +faststart). Yksi säie ja lyhyt lookahead pitävät
 * ffmpegin muistin noin 200 megatavussa; oletuksena x264 tekee säikeen jokaiselle
 * palvelimen näkemälle ytimelle, ja jokainen vie kymmeniä megatavuja.
 */
function encode(dir, fps) {
  const out = path.join(dir, 'video.mp4');
  const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'f%04d.jpg'), '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '1', '-x264-params', 'rc-lookahead=10:sync-lookahead=0', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  ff.stderr.on('data', (d) => (err += d));
  return new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code, signal) => {
      if (code !== 0) return reject(new Error(`Videon koodaus epäonnistui (${signal || code}): ` + err.slice(0, 300)));
      fs.readFile(out).then(resolve, reject);
    });
  });
}

module.exports = { renderVideo, videoHtml, hasFfmpeg, FPS };
