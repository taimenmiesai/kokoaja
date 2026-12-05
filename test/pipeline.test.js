'use strict';

// Koko ketju oikealla selaimella paikallista testisivustoa vasten. Claude ja Dalton
// korvataan testivastauksilla, joten testi ei käytä verkkoa eikä API-avaimia.

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { FileStore } = require('../lib/store');
const { createPipeline } = require('../lib/pipeline');
const { collectProfile } = require('../lib/profile');
const { renderCreative, renderEmail } = require('../lib/render');
const { closeBrowser } = require('../lib/browser');
const { serveSite, fakeClaude, approveAll } = require('./helpers');

test('kampanja syntyy osoitteesta: profiili, Dalton, strategia, Meta ja uutiskirje', { timeout: 180_000 }, async (t) => {
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const origin = url.slice(0, -1);
  const store = new FileStore(dir);
  await store.init();
  const claude = fakeClaude(origin);
  const dalton = {
    analyze: async () => ({ id: 'r1', url, title: 'Puuverstas', overall: { score: 90, grade: 'A', parts: [] }, contrast: { failingPairs: 0 }, links: [], readability: { lix: 38 }, seo: null, history: [] }),
    reportUrl: (id) => `https://dalton.test/?id=${id}`,
  };
  const pipeline = createPipeline({ store, claude, dalton, collectProfile, renderCreative, renderEmail, allowPrivate: true });
  const started = pipeline.start({ url, theme: 'tammipöydät', goal: 'liikenne' });
  const { campaign } = await started;
  assert.equal((await store.get(campaign.id)).status, 'running');
  const c = await approveAll(pipeline, started);

  assert.equal(c.status, 'done', c.error);
  assert.deepEqual(Object.values(c.steps).map((s) => s.status), ['done', 'done', 'done', 'skipped', 'done', 'done'], 'järjestys: runko, profiili, Zuckerberg, Larry (ohitettu), Stefu, Dalton');
  assert.equal(claude.calls.length, 3);

  // Sivuprofiili ja ilme
  assert.equal(c.profile.siteName, 'Puuverstas');
  assert.equal(c.profile.brand.primary, '#2E7D5B');
  assert.equal(c.profile.images.length, 2);
  assert.match(c.profile.logo, /logo\.svg$/);
  assert.equal(c.dalton.score, 90);

  // Strategia: vieras kohdesivu korvataan syötetyllä osoitteella.
  assert.equal(c.strategy.landingPages[1].url, url);

  // Meta: UTM, oma sivusto, kuvat
  const [a1, a2] = c.meta.ads;
  assert.match(a1.links.facebook, /utm_source=facebook&utm_medium=paid_social&utm_campaign=puuverstas-\d{4}-\d{2}-\d{2}&utm_content=mainos-1-feed/);
  assert.match(a1.links.facebook, /\?x=1&/);
  assert.equal(a2.landingUrl, url, 'vieras kohdesivu korvataan');
  assert.match(a2.imageUrl, /kuva1\.svg$/, 'olematon kuvanumero korvataan ensimmäisellä kuvalla');
  assert.deepEqual(a1.instagram.hashtags[0], 'tammipöytä');
  assert.equal(c.meta.apiPreview.campaign.objective, 'OUTCOME_TRAFFIC');
  assert.equal(c.meta.apiPreview.campaign.status, 'PAUSED');
  for (const ad of c.meta.ads) {
    for (const f of ['facebook', 'instagram', 'story']) {
      const asset = await store.getAsset(c.id, ad.assets[f]);
      assert.ok(asset && asset.data.length > 5000, `${ad.id} ${f} renderöity`);
      assert.equal(asset.data.subarray(1, 4).toString(), 'PNG');
    }
  }

  // Uutiskirje
  const html = (await store.getAsset(c.id, 'uutiskirje.html')).data.toString();
  assert.match(html, /utm_source=uutiskirje&amp;utm_medium=email/);
  assert.match(html, /#2E7D5B/i);
  assert.ok((await store.getAsset(c.id, 'uutiskirje-mobiili.jpg')).data.length > 5000);
  // Testisivusto on http-osoitteessa, joten vain https-tarkistus saa hälyttää.
  assert.deepEqual(c.checks.email.filter((x) => x.status === 'bad').map((x) => x.check), ['Linkit ovat https- tai mailto-muotoisia']);
});

test('ilman Daltonia kampanja tehdään silti, ilman Claudea ei', { timeout: 120_000 }, async (t) => {
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const store = new FileStore(dir);
  await store.init();
  const fakeRender = async () => Buffer.from('png');
  const fakeEmail = async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') });
  const p1 = createPipeline({ store, claude: fakeClaude(url.slice(0, -1)), dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, allowPrivate: true });
  const c1 = await approveAll(p1, p1.start({ url, goal: 'liidit' }));
  assert.equal(c1.status, 'done', c1.error);
  assert.equal(c1.steps.dalton.status, 'skipped');
  assert.equal(c1.dalton, null);

  // Pysähdykset: runko odottaa valintaa, sitten sivuprofiili. Kuvia voi poistaa, Hylkää pysäyttää.
  const claude3 = fakeClaude(url.slice(0, -1));
  const p3 = createPipeline({ store, claude: claude3, dalton: { analyze: async () => assert.fail('Dalton vasta lopuksi') }, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, allowPrivate: true });
  let c3 = await (await p3.start({ url, goal: 'liikenne', channels: ['facebook'] })).done;
  assert.equal(c3.status, 'review');
  assert.equal(c3.review, 'strategia');
  assert.equal(c3.steps.strategia.status, 'review');
  assert.equal(c3.steps.profiili.status, 'pending');
  assert.equal(c3.steps.dalton.status, 'pending');
  assert.equal(claude3.calls.length, 1);
  assert.doesNotMatch(claude3.prompts[0], /sivutarkastus/i, 'runko ei enää käytä sivutarkastusta');
  assert.equal((await p3.review(c3.id, { step: 'profiili', action: 'hyvaksy' })).status, 409, 'väärä vaihe');
  assert.equal((await p3.review(c3.id, { step: 'strategia', action: 'hylkaa' })).status, 400);
  let r = await p3.review(c3.id, { step: 'strategia', action: 'uusi', note: 'Lyhyempi ydinviesti' });
  assert.equal((await p3.review(c3.id, { step: 'strategia', action: 'jatka' })).status, 409, 'tuplaklikkaus');
  c3 = await r.done;
  assert.equal(c3.review, 'strategia');
  assert.equal(claude3.calls.length, 2);
  assert.match(claude3.prompts[1], /Toive: Lyhyempi ydinviesti/);
  c3 = await (await p3.review(c3.id, { step: 'strategia', action: 'jatka' })).done;
  assert.equal(c3.review, 'profiili');
  assert.equal(c3.steps.strategia.status, 'done');
  assert.equal(c3.steps.profiili.status, 'review');
  assert.equal(c3.profile.images.length, 2);
  const drop = c3.profile.images[0].src;
  c3 = await (await p3.review(c3.id, { step: 'profiili', action: 'hyvaksy', exclude: [drop] })).done;
  assert.equal(c3.status, 'done', c3.error);
  assert.deepEqual(c3.profile.images.map((i) => i.src).includes(drop), false);
  assert.ok(c3.meta.ads.every((a) => a.imageUrl !== drop), 'poistettua kuvaa ei käytetä');
  assert.equal(c3.steps.dalton.status, 'failed', 'Dalton ajetaan viimeisenä');
  assert.equal(c3.steps.zuckerberg.status, 'done');

  const c4 = await (await p3.start({ url, goal: 'liikenne', channels: ['facebook'] })).done;
  await (await p3.review(c4.id, { step: 'strategia', action: 'jatka' })).done;
  r = await p3.review(c4.id, { step: 'profiili', action: 'hylkaa' });
  const stopped = await r.done;
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.steps.zuckerberg.status, 'skipped');
  assert.equal(stopped.steps.dalton.status, 'skipped');
  assert.equal(stopped.profileData, undefined);
  assert.equal((await store.get(c4.id)).status, 'stopped');

  const p2 = createPipeline({ store, claude: null, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, allowPrivate: true, log: { error() {} } });
  const c2 = await approveAll(p2, p2.start({ url, goal: 'liikenne' }));
  assert.equal(c2.status, 'failed');
  assert.match(c2.error, /ANTHROPIC_API_KEY/);

  // Uudelleenkäynnistys merkitsee keskeneräiset epäonnistuneiksi.
  await store.save({ ...c2, id: 'keskenerainen1', status: 'running', steps: { a: { status: 'running' } } });
  await new FileStore(dir).init();
  assert.equal((await store.get('keskenerainen1')).status, 'failed');
  assert.equal((await store.list()).length, 5);
});

test('jonotila: Claude-ajo hakee tehtävät rajapinnasta ja kampanja valmistuu', { timeout: 180_000 }, async (t) => {
  const { createQueueClaude } = require('../lib/queue');
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-q-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const store = new FileStore(dir);
  await store.init();
  const pipeline = createPipeline({ store, claude: createQueueClaude(), dalton: null, collectProfile, renderCreative, renderEmail, allowPrivate: true });
  assert.equal(pipeline.mode, 'queue');
  const worker = fakeClaude(url.slice(0, -1));

  const { campaign, done } = await pipeline.start({ url, theme: '', goal: 'liikenne' });
  let c = await done;
  assert.equal(c.status, 'waiting');
  assert.equal(c.steps.profiili.status, 'pending', 'sivu on luettu, mutta hyväksyntä tulee rungon jälkeen');
  assert.equal(c.steps.strategia.status, 'waiting');

  const keys = [];
  let redone = false;
  for (;;) {
    if (c.status === 'review') {
      // Ensimmäisellä kerralla runko tehdään uudelleen: Claude-ajo saa uuden tehtävän.
      const choice = c.review === 'profiili' ? { step: 'profiili', action: 'hyvaksy' } : redone ? { step: 'strategia', action: 'jatka' } : { step: 'strategia', action: 'uusi', note: 'Painota kesää' };
      if (choice.action === 'uusi') redone = true;
      const r = await pipeline.review(c.id, choice);
      assert.ok(r.ok, r.error);
      assert.equal(r.needsClaude, choice.action !== 'jatka');
      c = await r.done;
      continue;
    }
    const task = await pipeline.nextTask();
    if (!task) break;
    keys.push(task.key);
    if (keys.length === 2) assert.match(task.prompt, /<edellinen-runko>[\s\S]*Toive: Painota kesää/);
    assert.equal(task.campaign.id, campaign.id);
    assert.equal(task.schema.type, 'object');
    const bad = await pipeline.answerTask(task.id, { väärä: true });
    assert.equal(bad.status, 422);
    assert.ok(bad.issues.length > 0);
    const output = await worker.generate({ system: task.system, schema: { parse: (x) => x } });
    const ok = await pipeline.answerTask(task.id, output);
    assert.ok(ok.ok, ok.error);
    assert.equal((await pipeline.answerTask(task.id, output)).status, 409, 'samaan tehtävään ei vastata kahdesti');
    c = await ok.done;
  }
  assert.deepEqual(keys, ['strategia', 'strategia', 'zuckerberg', 'stefu']);
  assert.equal(c.strategyRounds, 1);
  assert.equal(c.status, 'done', c.error);
  assert.equal(c.tasks, undefined);
  assert.equal(c.profileData, undefined);
  assert.ok(await store.getAsset(c.id, 'mainos-1-story.png'));
  assert.ok(await store.getAsset(c.id, 'uutiskirje.html'));
});

test('kanavavalinta ja aikataulu: vain valitut kanavat tehdään', { timeout: 120_000 }, async (t) => {
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const store = new FileStore(dir);
  await store.init();
  const rendered = [];
  const fakeRender = async (ad, format) => {
    rendered.push(format);
    return Buffer.from('png');
  };
  const fakeEmail = async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') });
  const claude = fakeClaude(url.slice(0, -1));
  const pipeline = createPipeline({ store, claude, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, allowPrivate: true });
  const schedule = { start: '2030-03-02T07:00:00.000Z', end: '2030-03-16T07:00:00.000Z', emailSendAt: null };
  const c = await approveAll(pipeline, pipeline.start({ url, goal: 'liikenne', channels: ['facebook'], schedule }));

  assert.equal(c.status, 'done', c.error);
  assert.deepEqual(c.channels, ['facebook']);
  assert.equal(c.steps.stefu.status, 'skipped');
  assert.equal(c.email, undefined);
  assert.equal(claude.calls.length, 2, 'Stefua ei kutsuta');
  assert.match(claude.prompts[0], /Kanavat: Facebook\n/);
  assert.match(claude.prompts[0], /Kampanja alkaa: \S+ 2\.3\.2030 klo 9\.00/);
  assert.match(claude.prompts[1], /Ei valittuna: Instagram/);

  // Vain Facebook-kuvat ja -linkit
  assert.deepEqual([...new Set(rendered)], ['facebook']);
  for (const ad of c.meta.ads) {
    assert.deepEqual(Object.keys(ad.assets), ['facebook']);
    assert.deepEqual(Object.keys(ad.links), ['facebook']);
  }
  const preview = c.meta.apiPreview;
  assert.deepEqual(preview.adsets[0].publisher_platforms, ['facebook']);
  assert.equal(preview.adsets[0].start_time, schedule.start);
  assert.equal(preview.adsets[0].end_time, schedule.end);
  assert.ok(preview.ads.every((a) => !a.name.endsWith('story') && !a.creative.asset_customization_rules));
  assert.ok(c.checks.meta[0].items.every((i) => !/IG|Hashtag/.test(i.check)));
  assert.ok(c.checks.schedule.some((i) => i.check === 'Alku on tulevaisuudessa' && i.status === 'ok'));

  // Pelkkä uutiskirje: Zuckerberg ohitetaan, kirje saa lähetysajan.
  rendered.length = 0;
  const c2 = await approveAll(pipeline, pipeline.start({ url, goal: 'liikenne', channels: ['uutiskirje'], schedule: { ...schedule, emailSendAt: '2030-03-03T08:00:00.000Z' } }));
  assert.equal(c2.status, 'done', c2.error);
  assert.equal(c2.steps.zuckerberg.status, 'skipped');
  assert.equal(c2.meta, undefined);
  assert.equal(rendered.length, 0);
  assert.equal(c2.email.sendAt, '2030-03-03T08:00:00.000Z');
  assert.match(claude.prompts.at(-1), /Lähetysaika on päätetty: \S+ 3\.3\.2030 klo 10\.00/);
});

test('kaikki kanavat: Larry, molemmat kirjepohjat ja kuvakoot', { timeout: 120_000 }, async (t) => {
  const { server, url } = await serveSite();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kokoaja-'));
  t.after(async () => {
    server.close();
    await closeBrowser();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const store = new FileStore(dir);
  await store.init();
  const rendered = [];
  const fakeRender = async (ad, format) => {
    rendered.push(format);
    return Buffer.from('png');
  };
  const fakeEmail = async () => ({ desktop: Buffer.from('a'), mobile: Buffer.from('b') });
  const origin = url.slice(0, -1);
  const claude = fakeClaude(origin);
  const pipeline = createPipeline({ store, claude, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, allowPrivate: true });
  const schedule = { start: '2030-03-02T07:00:00.000Z', end: '2030-03-16T07:00:00.000Z', emailSendAt: '2030-03-03T08:00:00.000Z' };
  const c = await approveAll(
    pipeline, pipeline.start({
      url,
      goal: 'liikenne',
      channels: ['facebook', 'instagram', 'google_haku', 'google_display', 'uutiskirje'],
      sizes: ['facebook', 'facebook_story', 'instagram_square', 'display_square', 'banner_300x250', 'banner_728x90', 'newsletter_hero'],
      templates: ['custobar', 'brevo'],
      schedule,
    })
  );

  assert.equal(c.status, 'done', c.error);
  assert.ok(Object.entries(c.steps).every(([k, s]) => s.status === (k === 'dalton' ? 'skipped' : 'done')), JSON.stringify(c.steps));
  assert.equal(claude.calls.length, 4);

  // Kuvakoot: vain valitut
  for (const ad of c.meta.ads) assert.deepEqual(Object.keys(ad.assets).sort(), ['facebook', 'facebook_story', 'instagram_square']);
  assert.match(c.meta.ads[0].links.facebook_story, /utm_source=facebook.*utm_content=mainos-1-story/);
  assert.deepEqual(Object.keys(c.google.display.ads[0].assets), ['display_square', 'banner_300x250', 'banner_728x90']);
  assert.ok(await store.getAsset(c.id, 'display-1-banner_728x90.png'));
  assert.equal(c.email.heroAsset, 'uutiskirje-paakuva.png');
  assert.ok(await store.getAsset(c.id, 'uutiskirje-paakuva.png'));
  assert.ok(rendered.includes('newsletter_hero'));
  assert.ok(!rendered.includes('story') && !rendered.includes('display'));
  assert.ok(await store.getAsset(c.id, 'display-1-display_square.png'));

  // Larry
  assert.ok(c.google.search.adGroups[0].finalUrl.startsWith(origin + '/mallisto'));
  assert.equal(c.google.apiPreview[0].campaign.start_date, '2030-03-02');
  assert.ok(c.checks.google.length > 0);
  assert.equal(c.checks.googleAi[0].status, 'ok');

  // Molemmat uutiskirjepohjat
  assert.ok(c.email.assets.html && c.email.brevo.assets.html);
  const brevo = (await store.getAsset(c.id, 'uutiskirje-brevo.html')).data.toString();
  assert.match(brevo, /\{\{ unsubscribe \}\}/);
  assert.match(brevo, /utm_source=brevo/);
  assert.equal(c.email.brevo.apiPreview.scheduledAt, schedule.emailSendAt);
  assert.deepEqual(c.checks.emailBrevo.filter((i) => i.status === 'bad' && !/https/.test(i.check)), [], 'testisivu on http, muut tarkistukset läpi');

  // Pelkkä Brevo
  const c2 = await approveAll(pipeline, pipeline.start({ url, goal: 'liikenne', channels: ['uutiskirje'], templates: ['brevo'], schedule }));
  assert.equal(c2.status, 'done', c2.error);
  assert.equal(c2.email.assets, undefined);
  assert.ok(c2.email.brevo);
  assert.equal(c2.checks.email, undefined);
  assert.equal(c2.steps.video, undefined, 'videovaihetta ei enää ole');
  assert.equal(c2.email.heroAsset, undefined, 'pääkuva vain valittaessa');
});
