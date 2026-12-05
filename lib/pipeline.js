'use strict';

// Agenttien ketju: sivuprofiili + Dalton (rinnakkain) → strategia → Zuckerberg → Larry →
// Stefu → video. Vain valittujen kanavien vaiheet ajetaan. Mitään ei julkaista Metaan,
// Googleen, Custobariin eikä Brevoon.

const { newId, addUtm, slug } = require('./util');
const { digest } = require('./dalton');
const A = require('./agents');
const { checkAd, checkEmail, fromCompliance } = require('./checks');
const { buildEmail, buildText } = require('./email');
const { buildBrevoEmail, buildBrevoText, brevoApiPreview } = require('./brevo');
const { processGoogle, googleApiPreview, checkGoogle } = require('./google');
const { describeIssues } = require('./queue');
const { applyImageBank, checkImageBank } = require('./imagebank');
const { channelsOf, sizesOf, templatesOf, checkSchedule, LEGACY_CHANNELS, IMAGE_SIZES } = require('./options');

/** Claude-tehtävien skeemat jonotilan vastausten tarkistukseen. */
const SCHEMAS = { strategia: A.strategySchema, zuckerberg: A.metaSchema, larry: A.googleSchema, stefu: A.emailSchema };

const STEPS = [
  ['profiili', 'Sivuprofiili', 'Sisältö, kuvat ja ilme sivustolta'],
  ['dalton', 'John Dalton', 'Sivutarkastus ja aiemmat tarkastukset'],
  ['strategia', 'Kampanjarunko', 'Ydinviesti, viestikulmat ja aikataulu'],
  ['zuckerberg', 'Zuckerberg', 'Meta-kampanja ja mainoskuvat'],
  ['larry', 'Larry', 'Google-hakumainonta ja Display'],
  ['stefu', 'Stefu', 'Uutiskirje (Custobar, Brevo)'],
  ['video', 'Videomainos', 'MP4 sivuston omista kuvista'],
];

/** Montako uusinta kampanjaa säilyttää videonsa (Neonin ilmainen tila on 0,5 Gt). */
const KEEP_VIDEOS = 10;

const CTA_FI = { LEARN_MORE: 'Lue lisää', SHOP_NOW: 'Osta nyt', SIGN_UP: 'Rekisteröidy', CONTACT_US: 'Ota yhteyttä', BOOK_NOW: 'Varaa nyt', GET_OFFER: 'Katso tarjous', SUBSCRIBE: 'Tilaa', DOWNLOAD: 'Lataa' };

const PLACEHOLDER = (color) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="${color}"/></svg>`);

/** Kuvaformaatit valittujen kanavien ja kokojen mukaan. */
const formatsFor = (keys) => (channels, sizes) => keys.filter((f) => channels.includes(IMAGE_SIZES[f].channel) && sizes.includes(f));
const metaFormats = formatsFor(['facebook', 'instagram_square', 'instagram', 'story']);
const displayFormats = formatsFor(['display', 'display_square']);

/** Mitkä agentit kanavat tarvitsevat. */
const needsMeta = (channels) => channels.includes('facebook') || channels.includes('instagram');
const needsGoogle = (channels) => channels.includes('google_haku') || channels.includes('google_display');
const needsEmail = (channels) => channels.includes('uutiskirje');

function newCampaign({ url, theme, goal, channels, schedule = null, templates, sizes, video, imageBank = null }) {
  const now = new Date().toISOString();
  const ch = channels && channels.length ? channels : LEGACY_CHANNELS;
  const c = {
    id: newId(),
    url,
    theme: theme || '',
    goal,
    channels: ch,
    schedule,
    ...(templates ? { templates } : {}),
    ...(sizes ? { sizes } : {}),
    video: video && video.enabled ? video : { enabled: false },
    ...(imageBank ? { imageBank } : {}),
    title: '',
    status: 'running',
    error: null,
    createdAt: now,
    updatedAt: now,
    steps: Object.fromEntries(STEPS.map(([key, label, desc]) => [key, { label, desc, status: 'pending', note: '' }])),
    checks: schedule ? { schedule: checkSchedule(schedule, { createdAt: now }) } : {},
  };
  if (!needsMeta(ch)) c.steps.zuckerberg = { ...c.steps.zuckerberg, status: 'skipped', note: 'Facebook ja Instagram eivät ole valittuina.' };
  if (!needsGoogle(ch)) c.steps.larry = { ...c.steps.larry, status: 'skipped', note: 'Google-kanavat eivät ole valittuina.' };
  if (!needsEmail(ch)) c.steps.stefu = { ...c.steps.stefu, status: 'skipped', note: 'Uutiskirje ei ole valittuna.' };
  if (!c.video.enabled) c.steps.video = { ...c.steps.video, status: 'skipped', note: 'Videota ei valittu.' };
  return c;
}

function trimProfile(p) {
  return {
    url: p.url,
    title: p.title,
    description: p.description,
    siteName: p.siteName,
    lang: p.lang,
    images: p.images,
    ogImage: p.ogImage,
    logo: p.logo,
    nav: p.nav,
    brand: p.brand,
    headings: p.headings.slice(0, 12),
  };
}

function pickImage(profile, i) {
  const imgs = profile.images || [];
  if (Number.isInteger(i) && imgs[i]) return imgs[i].src;
  if (imgs[0]) return imgs[0].src;
  return profile.ogImage || PLACEHOLDER(profile.brand.primary);
}

/** Pitää linkin syötetyllä sivustolla; muuten käytetään syötettyä osoitetta. */
function ownUrl(u, origin, fallback) {
  try {
    const x = new URL(u);
    if (x.origin === origin) return x.href;
  } catch {
    // ei kelvollinen osoite
  }
  return fallback;
}

/** Mitä Meta Marketing API:in lähetettäisiin (ei lähetetä). */
function metaApiPreview(meta, objective, { channels = Object.keys(CHANNELS), schedule = null } = {}) {
  const fb = channels.includes('facebook');
  const ig = channels.includes('instagram');
  const igImage = (a) => a.assets.instagram || a.assets.instagram_square;
  const igLink = (a) => a.links.instagram || a.links.instagram_square;
  const timing = schedule ? { start_time: schedule.start, ...(schedule.end ? { end_time: schedule.end } : {}) } : {};
  return {
    campaign: { name: meta.campaign.name, objective, status: 'PAUSED', special_ad_categories: [] },
    adsets: meta.adSets.map((s) => ({
      name: s.name,
      status: 'PAUSED',
      ...timing,
      billing_event: 'IMPRESSIONS',
      optimization_goal: objective === 'OUTCOME_TRAFFIC' ? 'LANDING_PAGE_VIEWS' : objective === 'OUTCOME_LEADS' ? 'LEAD_GENERATION' : 'OFFSITE_CONVERSIONS',
      targeting: { geo_locations: { countries: ['FI'] }, targeting_automation: { advantage_audience: 1 } },
      publisher_platforms: [...(fb ? ['facebook'] : []), ...(ig ? ['instagram'] : [])],
    })),
    ads: meta.ads.flatMap((a) => {
      const out = [];
      if (fb) {
        out.push({
          name: `${a.id} · syöte`,
          adset: a.adSetName,
          creative: {
            object_story_spec: {
              link_data: {
                link: a.links.facebook,
                message: a.facebook.primaryText,
                name: a.facebook.headline,
                description: a.facebook.description,
                call_to_action: { type: a.facebook.cta, value: { link: a.links.facebook } },
                image: a.assets.facebook,
              },
            },
            ...(ig && igImage(a) ? { asset_customization_rules: [{ placement: 'instagram_feed', image: igImage(a), body: a.instagram.caption }] } : {}),
          },
        });
      } else if (ig && igImage(a)) {
        out.push({
          name: `${a.id} · syöte`,
          adset: a.adSetName,
          creative: {
            object_story_spec: {
              link_data: {
                link: igLink(a),
                message: a.instagram.caption,
                call_to_action: { type: a.facebook.cta, value: { link: igLink(a) } },
                image: igImage(a),
              },
            },
          },
        });
      }
      if (ig && a.assets.story) out.push({ name: `${a.id} · story`, adset: a.adSetName, creative: { image: a.assets.story, link: a.links.story, call_to_action: { type: a.facebook.cta } } });
      return out;
    }),
  };
}

/** Videoiden tekstit ja kuvat: Meta-mainoksista, Display-mainoksista tai viestikulmista. */
function videoSpecs(c, profile, strategy) {
  const imgs = (profile.images || []).map((im) => im.src);
  const other = (src) => imgs.find((u) => u !== src) || src;
  const ctaText = (c.email && c.email.ctaText) || null;
  const fromAds = (ads, cta) =>
    ads.map((a) => ({ angle: a.angle, kicker: a.kicker, headline: a.headline, sub: a.sub, cta: ctaText || cta(a), images: [a.imageUrl, other(a.imageUrl)] }));
  if (c.meta && c.meta.ads.length) return fromAds(c.meta.ads, (a) => CTA_FI[a.facebook.cta] || 'Lue lisää');
  if (c.google && c.google.display && c.google.display.ads.length) return fromAds(c.google.display.ads, (a) => a.callToAction || 'Lue lisää');
  return strategy.angles.map((a, i) => {
    const src = pickImage(profile, i);
    return { angle: a.name, kicker: strategy.brandName, headline: a.name, sub: a.message, cta: ctaText || 'Lue lisää', images: [src, other(src)] };
  });
}

function createPipeline(deps) {
  const { store, claude, dalton, collectProfile, renderCreative, renderEmail, renderVideo = null, allowPrivate = false, log = console, imageBankFetch, imageBankApiKey } = deps;

  /** Sivuprofiili. Jos kuvapankki on annettu, sen kuvat korvaavat sivuston kuvat. */
  async function profileWithBank(c) {
    const p = await collectProfile(c.url, { allowPrivate });
    if (!c.imageBank) return p;
    c.steps.profiili.note = 'Haetaan kuvat kuvapankista';
    const { images, report } = await applyImageBank({ bankUrl: c.imageBank, theme: c.theme, siteImages: p.images || [], fetch: imageBankFetch, apiKey: imageBankApiKey });
    c.imageBankReport = report;
    c.checks = { ...(c.checks || {}), imageBank: checkImageBank(report) };
    c.steps.profiili.note = report.status === 'ok' ? `Kuvat kuvapankista (${report.used})` : 'Kuvapankki: katso Tarkistukset';
    return { ...p, images, siteImages: p.images };
  }

  let chain = Promise.resolve();

  /** Aloittaa kampanjan taustalla. Kampanjat ajetaan yksi kerrallaan. */
  async function start(input) {
    const c = newCampaign(input);
    await store.save(c);
    const job = enqueue(() => run(c));
    return { campaign: c, done: job };
  }

  function enqueue(fn) {
    const job = chain.then(fn);
    chain = job.catch(() => {});
    return job;
  }

  // Jonotila: vastaukset, joita ei ole vielä viety kampanjaan.
  const answering = new Set();

  /** Vanhin avoin Claude-tehtävä, tai null. */
  async function nextTask() {
    const list = (await store.list(200)).filter((x) => x.status === 'waiting').reverse();
    for (const item of list) {
      const c = await store.get(item.id);
      for (const t of Object.values((c && c.tasks) || {})) {
        if (t.status === 'open' && !answering.has(t.id)) {
          return { id: t.id, key: t.key, effort: t.effort, campaign: { id: c.id, url: c.url, title: c.title }, system: t.system, prompt: t.prompt, schema: t.schema };
        }
      }
    }
    return null;
  }

  /**
   * Ottaa vastaan Claude-ajon vastauksen. Palauttaa { ok } tai { status, error, issues }.
   * Hyväksytty vastaus jatkaa kampanjaa taustalla.
   */
  async function answerTask(taskId, output) {
    const [id, key] = String(taskId).split('.');
    const c = await store.get(id);
    const t = c && c.tasks && c.tasks[key];
    if (!t) return { status: 404, error: 'Tehtävää ei löytynyt.' };
    if (t.status !== 'open' || c.status !== 'waiting' || answering.has(t.id)) return { status: 409, error: 'Tehtävään on jo vastattu.' };
    const parsed = SCHEMAS[key].safeParse(output);
    if (!parsed.success) return { status: 422, error: 'Vastaus ei vastaa skeemaa.', issues: describeIssues(parsed.error) };
    answering.add(t.id);
    const done = enqueue(async () => {
      try {
        const fresh = await store.get(id);
        fresh.tasks[key] = { id: t.id, key, status: 'answered', output: parsed.data, answeredAt: new Date().toISOString() };
        fresh.status = 'running';
        return await run(fresh);
      } finally {
        answering.delete(t.id);
      }
    });
    return { ok: true, done };
  }

  /** Poistaa videot vanhemmista kampanjoista, jotta tietokanta ei täyty. */
  async function pruneVideos(keepId) {
    try {
      const rows = (await store.list(200)).filter((r) => r.hasVideos && r.id !== keepId);
      for (const r of rows.slice(KEEP_VIDEOS - 1)) {
        const old = await store.get(r.id);
        if (!old || !old.videos || old.videos.pruned) continue;
        for (const item of old.videos.items) for (const name of Object.values(item.files)) await store.deleteAsset(old.id, name);
        old.videos = { ...old.videos, pruned: true };
        await store.save(old);
      }
    } catch (err) {
      log.error && log.error('Vanhojen videoiden poisto epäonnistui:', err);
    }
  }

  async function run(c) {
    // Tallennukset peräkkäin, jotta vanhempi tila ei koskaan korvaa uudempaa.
    let saving = Promise.resolve();
    const save = () => {
      saving = saving.catch(() => {}).then(() => {
        c.updatedAt = new Date().toISOString();
        return store.save(JSON.parse(JSON.stringify(c)));
      });
      return saving;
    };
    const step = async (key, fn) => {
      c.steps[key] = { ...c.steps[key], status: 'running', startedAt: new Date().toISOString() };
      await save();
      try {
        const out = await fn();
        c.steps[key] = { ...c.steps[key], status: 'done', finishedAt: new Date().toISOString() };
        return out;
      } catch (err) {
        if (err.waiting) c.steps[key] = { ...c.steps[key], status: 'waiting', note: 'Odottaa Claude-ajoa' };
        else c.steps[key] = { ...c.steps[key], status: 'failed', note: err.message, finishedAt: new Date().toISOString() };
        throw err;
      } finally {
        await save();
      }
    };

    try {
      if (!claude) throw new Error('Claude API -avain puuttuu (ANTHROPIC_API_KEY), joten kampanjaa ei voi tehdä.');

      // 1. Sivuprofiili ja Dalton rinnakkain. Daltonin vika ei estä kampanjaa.
      // Jonotilassa ketju jatkuu myöhemmin tallennetusta tilasta, joten tehdyt vaiheet ohitetaan.
      if (!c.profileData) {
        const [profileRes, daltonRes] = await Promise.allSettled([
          step('profiili', () => profileWithBank(c)),
          step('dalton', async () => {
            if (!dalton) {
              const e = new Error('Sivutarkastajaa ei ole kytketty (DALTON_URL).');
              e.skip = true;
              throw e;
            }
            const report = await dalton.analyze(c.url);
            return digest(report, dalton.reportUrl(report.id));
          }),
        ]);
        if (profileRes.status === 'rejected') throw profileRes.reason;
        const profile = profileRes.value;
        c.profile = trimProfile(profile);
        c.title = profile.siteName || profile.title || new URL(profile.url).hostname;
        if (daltonRes.status === 'fulfilled') {
          c.dalton = daltonRes.value;
        } else {
          c.dalton = null;
          c.steps.dalton.status = daltonRes.reason.skip ? 'skipped' : 'failed';
          c.steps.dalton.note = daltonRes.reason.message + ' Kampanja tehdään ilman sivutarkastusta.';
        }
        c.profileData = profile;
        await save();
      }
      const profile = c.profileData;

      const origin = new URL(profile.url).origin;
      const campaignSlug = `${slug(c.title, 20)}-${c.createdAt.slice(0, 10)}`;
      const objective = A.GOALS[c.goal].objective;
      const channels = channelsOf(c);
      const sizes = sizesOf(c);
      const schedule = c.schedule || null;

      // 2. Kampanjarunko
      if (!c.strategy) {
        const strategy = await step('strategia', () =>
          claude.generate({ system: A.SYSTEM.strategy, prompt: A.strategyPrompt({ profile, dalton: c.dalton, theme: c.theme, goal: c.goal, channels, schedule }), schema: A.strategySchema, effort: 'high', key: 'strategia', campaign: c })
        );
        strategy.landingPages = strategy.landingPages.map((l) => ({ ...l, url: ownUrl(l.url, origin, profile.url) }));
        c.strategy = strategy;
        if (strategy.brandName) c.title = strategy.brandName;
        await save();
      }
      const strategy = c.strategy;

      const ctx = { brand: profile.brand, brandName: strategy.brandName || c.title, logo: profile.logo, domain: new URL(profile.url).hostname.replace(/^www\./, '') };

      // 3. Zuckerberg
      const formats = metaFormats(channels, sizes);
      if (!c.meta && needsMeta(channels)) await step('zuckerberg', async () => {
        const meta = await claude.generate({ system: A.SYSTEM.zuckerberg, prompt: A.zuckerbergPrompt({ profile, strategy, goal: c.goal, channels }), schema: A.metaSchema, key: 'zuckerberg', campaign: c });
        meta.ads = meta.ads.slice(0, 3).map((ad, i) => {
          const id = `mainos-${i + 1}`;
          const landing = ownUrl(ad.landingUrl, origin, profile.url);
          const utm = (source, content) => addUtm(landing, origin, { utm_source: source, utm_medium: 'paid_social', utm_campaign: campaignSlug, utm_content: `${id}-${content}` });
          const allLinks = { facebook: () => utm('facebook', 'feed'), instagram: () => utm('instagram', 'feed'), instagram_square: () => utm('instagram', 'feed-nelio'), story: () => utm('instagram', 'story') };
          return {
            ...ad,
            id,
            landingUrl: landing,
            imageUrl: pickImage(profile, ad.imageIndex),
            instagram: { ...ad.instagram, hashtags: ad.instagram.hashtags.map((h) => h.replace(/^#/, '')) },
            formats,
            links: Object.fromEntries(formats.map((f) => [f, allLinks[f]()])),
            assets: Object.fromEntries(formats.map((f) => [f, `${id}-${f}.png`])),
          };
        });
        for (const ad of meta.ads) {
          for (const format of formats) {
            c.steps.zuckerberg.note = `Renderöidään ${ad.id} (${format})`;
            await save();
            const png = await renderCreative(ad, format, ctx, { allowPrivate });
            await store.putAsset(c.id, ad.assets[format], 'image/png', png);
          }
        }
        c.steps.zuckerberg.note = '';
        meta.campaign = { ...meta.campaign, objective, specialAdCategories: [], status: 'PAUSED (ei julkaista)' };
        meta.apiPreview = metaApiPreview(meta, objective, { channels, schedule });
        c.meta = meta;
        c.checks = {
          ...(c.checks || {}),
          meta: meta.ads.map((ad) => ({ adId: ad.id, items: checkAd(ad, { origin, focusKeyword: strategy.focusKeyword, channels }) })),
          metaAi: fromCompliance(meta.compliance),
        };
      });

      // 4. Larry (Google)
      if (!c.google && needsGoogle(channels)) await step('larry', async () => {
        const g = await claude.generate({ system: A.SYSTEM.larry, prompt: A.larryPrompt({ profile, strategy, goal: c.goal, channels }), schema: A.googleSchema, key: 'larry', campaign: c });
        const dFormats = displayFormats(channels, sizes);
        const google = processGoogle(g, {
          channels,
          ownUrl: (u) => ownUrl(u, origin, profile.url),
          origin,
          campaignSlug,
          pickImage: (i) => pickImage(profile, i),
          displayFormats: dFormats,
        });
        for (const ad of (google.display && google.display.ads) || []) {
          for (const format of dFormats) {
            c.steps.larry.note = `Renderöidään ${ad.id} (${format})`;
            await save();
            const png = await renderCreative(ad, format, ctx, { allowPrivate });
            await store.putAsset(c.id, ad.assets[format], 'image/png', png);
          }
        }
        c.steps.larry.note = '';
        google.apiPreview = googleApiPreview(google, { schedule });
        c.google = google;
        const items = checkGoogle(google, { origin, focusKeyword: strategy.focusKeyword });
        if (channels.includes('google_haku') && !google.search) items.unshift({ status: 'bad', area: 'Haku', check: 'Hakusanamainonta tehty', note: 'Larry ei palauttanut hakusanamainontaa' });
        if (channels.includes('google_display') && !google.display) items.unshift({ status: 'bad', area: 'Display', check: 'Display-mainonta tehty', note: 'Larry ei palauttanut Display-mainoksia' });
        c.checks = { ...(c.checks || {}), google: items, googleAi: fromCompliance(google.compliance) };
      });

      // 5. Stefu
      const templates = templatesOf(c);
      if (!c.email && needsEmail(channels)) await step('stefu', async () => {
        const k = await claude.generate({ system: A.SYSTEM.stefu, prompt: A.stefuPrompt({ profile, strategy, meta: c.meta, schedule }), schema: A.emailSchema, key: 'stefu', campaign: c });
        const variant = (source) => {
        const eu = (u, content) => addUtm(ownUrl(u, origin, profile.url), origin, { utm_source: source, utm_medium: 'email', utm_campaign: campaignSlug, utm_content: content });
        const withUtm = (t, content) => String(t).replace(/\]\((https:\/\/[^)\s]+)\)/g, (_, u) => `](${eu(u, content)})`);
        const email = {
          ...k,
          intro: withUtm(k.intro, 'ingressi'),
          paragraphs: k.paragraphs.map((t) => withUtm(t, 'teksti')),
          list: k.list.map((t) => withUtm(t, 'lista')),
          benefit: withUtm(k.benefit, 'hyoty'),
          ps: withUtm(k.ps, 'ps'),
          heroUrl: pickImage(profile, k.heroImageIndex),
          heroLink: eu(k.ctaUrl, 'hero'),
          ctaLink: eu(k.ctaUrl, 'cta'),
          picks: k.picks.slice(0, 2).map((n, i) => ({ ...n, imageUrl: pickImage(profile, n.imageIndex), link: eu(n.url, `nosto-${i + 1}`) })),
        };
        const settings = {
          brandName: ctx.brandName,
          homeUrl: eu(origin + '/', 'header'),
          domain: ctx.domain,
          tagline: (profile.description || '').slice(0, 90),
          nav: (profile.nav || []).filter((n) => n.text.length <= 18).slice(0, 3).map((n) => ({ ...n, href: eu(n.href, 'header') })),
          logo: profile.logo,
          brand: profile.brand,
        };
        return { email, settings };
        };

        const sendAt = schedule ? schedule.emailSendAt : null;
        let result = null;
        const checks = { emailAi: fromCompliance(k.compliance) };
        if (templates.includes('custobar')) {
          const { email, settings } = variant('uutiskirje');
          const html = buildEmail(email, settings);
          await store.putAsset(c.id, 'uutiskirje.html', 'text/html; charset=utf-8', Buffer.from(html));
          await store.putAsset(c.id, 'uutiskirje.txt', 'text/plain; charset=utf-8', Buffer.from(buildText(email, settings)));
          c.steps.stefu.note = 'Kuvakaappaukset (Custobar)';
          await save();
          const shots = await renderEmail(html, { allowPrivate });
          await store.putAsset(c.id, 'uutiskirje-tyopoyta.jpg', 'image/jpeg', shots.desktop);
          await store.putAsset(c.id, 'uutiskirje-mobiili.jpg', 'image/jpeg', shots.mobile);
          email.assets = { html: 'uutiskirje.html', text: 'uutiskirje.txt', desktop: 'uutiskirje-tyopoyta.jpg', mobile: 'uutiskirje-mobiili.jpg' };
          checks.email = checkEmail(email, html, { origin });
          result = email;
        }
        if (templates.includes('brevo')) {
          const { email, settings } = variant('brevo');
          const html = buildBrevoEmail(email, settings);
          await store.putAsset(c.id, 'uutiskirje-brevo.html', 'text/html; charset=utf-8', Buffer.from(html));
          await store.putAsset(c.id, 'uutiskirje-brevo.txt', 'text/plain; charset=utf-8', Buffer.from(buildBrevoText(email, settings)));
          c.steps.stefu.note = 'Kuvakaappaukset (Brevo)';
          await save();
          const shots = await renderEmail(html, { allowPrivate });
          await store.putAsset(c.id, 'uutiskirje-brevo-tyopoyta.jpg', 'image/jpeg', shots.desktop);
          await store.putAsset(c.id, 'uutiskirje-brevo-mobiili.jpg', 'image/jpeg', shots.mobile);
          const brevo = {
            assets: { html: 'uutiskirje-brevo.html', text: 'uutiskirje-brevo.txt', desktop: 'uutiskirje-brevo-tyopoyta.jpg', mobile: 'uutiskirje-brevo-mobiili.jpg' },
            apiPreview: brevoApiPreview(email, { brandName: ctx.brandName, sendAt, campaignName: `${ctx.brandName} · ${strategy.focusKeyword}` }),
            ctaLink: email.ctaLink,
          };
          checks.emailBrevo = checkEmail(email, html, { origin, platform: 'brevo' });
          result = result ? { ...result, brevo } : { ...email, brevo };
        }
        c.steps.stefu.note = '';
        result.templates = templates;
        result.sendAt = sendAt;
        c.email = result;
        c.checks = { ...(c.checks || {}), ...checks };
      });

      // 6. Videomainos. Epäonnistuminen ei kaada kampanjaa.
      if (c.video && c.video.enabled && !c.videos) {
        try {
          await step('video', async () => {
            if (!renderVideo) {
              const e = new Error('Videoiden teko ei ole käytössä tällä palvelimella.');
              e.userFacing = true;
              throw e;
            }
            const specs = videoSpecs(c, profile, strategy).slice(0, c.video.per === 'kulma' ? 3 : 1);
            const items = [];
            for (const [i, spec] of specs.entries()) {
              const files = {};
              for (const size of c.video.sizes) {
                c.steps.video.note = `Video ${i + 1}/${specs.length}, ${size}`;
                await save();
                const mp4 = await renderVideo(spec, size, ctx, { allowPrivate });
                const name = `video-${i + 1}-${size.replace(':', 'x')}.mp4`;
                await store.putAsset(c.id, name, 'video/mp4', mp4);
                files[size] = name;
              }
              items.push({ id: `video-${i + 1}`, angle: spec.angle, headline: spec.headline, sub: spec.sub, cta: spec.cta, files });
            }
            c.steps.video.note = '';
            c.videos = { per: c.video.per, sizes: c.video.sizes, items };
          });
          await pruneVideos(c.id);
        } catch (err) {
          if (err.waiting) throw err;
          log.error && !err.userFacing && log.error('Video epäonnistui:', err);
        }
      }

      c.status = 'done';
      delete c.profileData;
      delete c.tasks;
    } catch (err) {
      if (err.waiting) {
        c.status = 'waiting';
        await save();
        return c;
      }
      if (!err.userFacing && !/Claude|Sivu|Sivutarkastaja/.test(err.message)) log.error('Kampanja epäonnistui:', err);
      c.status = 'failed';
      c.error = err.message;
      for (const s of Object.values(c.steps)) if (['pending', 'running', 'waiting'].includes(s.status)) s.status = 'skipped';
    }
    await save();
    return c;
  }

  return { start, nextTask, answerTask, mode: claude && claude.mode === 'queue' ? 'queue' : 'api' };
}

module.exports = { createPipeline, STEPS, metaApiPreview, metaFormats, displayFormats, videoSpecs };
