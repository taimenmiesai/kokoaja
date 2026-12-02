'use strict';

// Agenttien ketju: sivuprofiili + Dalton (rinnakkain) → strategia → Zuckerberg → Stefu.
// Mitään ei julkaista Metaan eikä Custobariin.

const { newId, addUtm, slug } = require('./util');
const { digest } = require('./dalton');
const A = require('./agents');
const { checkAd, checkEmail, fromCompliance } = require('./checks');
const { buildEmail, buildText } = require('./email');
const { describeIssues } = require('./queue');
const { channelsOf, checkSchedule, CHANNELS } = require('./options');

/** Claude-tehtävien skeemat jonotilan vastausten tarkistukseen. */
const SCHEMAS = { strategia: A.strategySchema, zuckerberg: A.metaSchema, stefu: A.emailSchema };

const STEPS = [
  ['profiili', 'Sivuprofiili', 'Sisältö, kuvat ja ilme sivustolta'],
  ['dalton', 'John Dalton', 'Sivutarkastus ja aiemmat tarkastukset'],
  ['strategia', 'Kampanjarunko', 'Ydinviesti, viestikulmat ja aikataulu'],
  ['zuckerberg', 'Zuckerberg', 'Meta-kampanja ja mainoskuvat'],
  ['stefu', 'Stefu', 'Custobar-uutiskirje'],
];

const PLACEHOLDER = (color) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="${color}"/></svg>`);

/** Meta-mainosten kuvakoot valittujen kanavien mukaan. */
function metaFormats(channels) {
  return [...(channels.includes('facebook') ? ['facebook'] : []), ...(channels.includes('instagram') ? ['instagram', 'story'] : [])];
}

/** Mitkä agentit kanavat tarvitsevat. */
const needsMeta = (channels) => channels.includes('facebook') || channels.includes('instagram');
const needsEmail = (channels) => channels.includes('uutiskirje');

function newCampaign({ url, theme, goal, channels, schedule = null }) {
  const now = new Date().toISOString();
  const ch = channels && channels.length ? channels : Object.keys(CHANNELS);
  const c = {
    id: newId(),
    url,
    theme: theme || '',
    goal,
    channels: ch,
    schedule,
    title: '',
    status: 'running',
    error: null,
    createdAt: now,
    updatedAt: now,
    steps: Object.fromEntries(STEPS.map(([key, label, desc]) => [key, { label, desc, status: 'pending', note: '' }])),
    checks: schedule ? { schedule: checkSchedule(schedule, { createdAt: now }) } : {},
  };
  if (!needsMeta(ch)) c.steps.zuckerberg = { ...c.steps.zuckerberg, status: 'skipped', note: 'Facebook ja Instagram eivät ole valittuina.' };
  if (!needsEmail(ch)) c.steps.stefu = { ...c.steps.stefu, status: 'skipped', note: 'Uutiskirje ei ole valittuna.' };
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
            ...(ig ? { asset_customization_rules: [{ placement: 'instagram_feed', image: a.assets.instagram, body: a.instagram.caption }] } : {}),
          },
        });
      } else if (ig) {
        out.push({
          name: `${a.id} · syöte`,
          adset: a.adSetName,
          creative: {
            object_story_spec: {
              link_data: {
                link: a.links.instagram,
                message: a.instagram.caption,
                call_to_action: { type: a.facebook.cta, value: { link: a.links.instagram } },
                image: a.assets.instagram,
              },
            },
          },
        });
      }
      if (ig) out.push({ name: `${a.id} · story`, adset: a.adSetName, creative: { image: a.assets.story, link: a.links.story, call_to_action: { type: a.facebook.cta } } });
      return out;
    }),
  };
}

function createPipeline(deps) {
  const { store, claude, dalton, collectProfile, renderCreative, renderEmail, allowPrivate = false, log = console } = deps;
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
          step('profiili', () => collectProfile(c.url, { allowPrivate })),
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
      const formats = metaFormats(channels);
      if (!c.meta && needsMeta(channels)) await step('zuckerberg', async () => {
        const meta = await claude.generate({ system: A.SYSTEM.zuckerberg, prompt: A.zuckerbergPrompt({ profile, strategy, goal: c.goal, channels }), schema: A.metaSchema, key: 'zuckerberg', campaign: c });
        meta.ads = meta.ads.slice(0, 3).map((ad, i) => {
          const id = `mainos-${i + 1}`;
          const landing = ownUrl(ad.landingUrl, origin, profile.url);
          const utm = (source, content) => addUtm(landing, origin, { utm_source: source, utm_medium: 'paid_social', utm_campaign: campaignSlug, utm_content: `${id}-${content}` });
          const allLinks = { facebook: () => utm('facebook', 'feed'), instagram: () => utm('instagram', 'feed'), story: () => utm('instagram', 'story') };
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

      // 4. Stefu
      if (!c.email && needsEmail(channels)) await step('stefu', async () => {
        const k = await claude.generate({ system: A.SYSTEM.stefu, prompt: A.stefuPrompt({ profile, strategy, meta: c.meta, schedule }), schema: A.emailSchema, key: 'stefu', campaign: c });
        const eu = (u, content) => addUtm(ownUrl(u, origin, profile.url), origin, { utm_source: 'uutiskirje', utm_medium: 'email', utm_campaign: campaignSlug, utm_content: content });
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
        const html = buildEmail(email, settings);
        const text = buildText(email, settings);
        await store.putAsset(c.id, 'uutiskirje.html', 'text/html; charset=utf-8', Buffer.from(html));
        await store.putAsset(c.id, 'uutiskirje.txt', 'text/plain; charset=utf-8', Buffer.from(text));
        c.steps.stefu.note = 'Kuvakaappaukset';
        await save();
        const shots = await renderEmail(html, { allowPrivate });
        await store.putAsset(c.id, 'uutiskirje-tyopoyta.jpg', 'image/jpeg', shots.desktop);
        await store.putAsset(c.id, 'uutiskirje-mobiili.jpg', 'image/jpeg', shots.mobile);
        c.steps.stefu.note = '';
        email.sendAt = schedule ? schedule.emailSendAt : null;
        email.assets = { html: 'uutiskirje.html', text: 'uutiskirje.txt', desktop: 'uutiskirje-tyopoyta.jpg', mobile: 'uutiskirje-mobiili.jpg' };
        c.email = email;
        c.checks = { ...(c.checks || {}), email: checkEmail(email, html, { origin }), emailAi: fromCompliance(k.compliance) };
      });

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

module.exports = { createPipeline, STEPS, metaApiPreview, metaFormats };
