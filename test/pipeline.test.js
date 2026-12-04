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
const { serveSite, fakeClaude } = require('./helpers');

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
  const { campaign, done } = await pipeline.start({ url, theme: 'tammipöydät', goal: 'liikenne' });
  assert.equal((await store.get(campaign.id)).status, 'running');
  const c = await done;

  assert.equal(c.status, 'done', c.error);
  assert.deepEqual(Object.values(c.steps).map((s) => s.status), ['done', 'done', 'done', 'done', 'skipped', 'done', 'skipped'], 'Larry ja video ohitetaan, kun niitä ei valittu');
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
  const c1 = await (await p1.start({ url, goal: 'liidit' })).done;
  assert.equal(c1.status, 'done', c1.error);
  assert.equal(c1.steps.dalton.status, 'skipped');
  assert.equal(c1.dalton, null);

  const p2 = createPipeline({ store, claude: null, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, allowPrivate: true, log: { error() {} } });
  const c2 = await (await p2.start({ url, goal: 'liikenne' })).done;
  assert.equal(c2.status, 'failed');
  assert.match(c2.error, /ANTHROPIC_API_KEY/);

  // Uudelleenkäynnistys merkitsee keskeneräiset epäonnistuneiksi.
  await store.save({ ...c2, id: 'keskenerainen1', status: 'running', steps: { a: { status: 'running' } } });
  await new FileStore(dir).init();
  assert.equal((await store.get('keskenerainen1')).status, 'failed');
  assert.equal((await store.list()).length, 3);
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
  assert.equal(c.steps.profiili.status, 'done');
  assert.equal(c.steps.strategia.status, 'waiting');

  const keys = [];
  for (;;) {
    const task = await pipeline.nextTask();
    if (!task) break;
    keys.push(task.key);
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
  assert.deepEqual(keys, ['strategia', 'zuckerberg', 'stefu']);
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
  const c = await (await pipeline.start({ url, goal: 'liikenne', channels: ['facebook'], schedule })).done;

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
  const c2 = await (await pipeline.start({ url, goal: 'liikenne', channels: ['uutiskirje'], schedule: { ...schedule, emailSendAt: '2030-03-03T08:00:00.000Z' } })).done;
  assert.equal(c2.status, 'done', c2.error);
  assert.equal(c2.steps.zuckerberg.status, 'skipped');
  assert.equal(c2.meta, undefined);
  assert.equal(rendered.length, 0);
  assert.equal(c2.email.sendAt, '2030-03-03T08:00:00.000Z');
  assert.match(claude.prompts.at(-1), /Lähetysaika on päätetty: \S+ 3\.3\.2030 klo 10\.00/);
});

test('kaikki kanavat: Larry, molemmat kirjepohjat, kuvakoot ja video', { timeout: 120_000 }, async (t) => {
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
  const videos = [];
  const fakeVideo = async (spec, size) => {
    videos.push(size);
    return Buffer.from('mp4');
  };
  const origin = url.slice(0, -1);
  const claude = fakeClaude(origin);
  const pipeline = createPipeline({ store, claude, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, renderVideo: fakeVideo, allowPrivate: true });
  const schedule = { start: '2030-03-02T07:00:00.000Z', end: '2030-03-16T07:00:00.000Z', emailSendAt: '2030-03-03T08:00:00.000Z' };
  const c = await (
    await pipeline.start({
      url,
      goal: 'liikenne',
      channels: ['facebook', 'instagram', 'google_haku', 'google_display', 'uutiskirje'],
      sizes: ['facebook', 'instagram_square', 'display_square'],
      templates: ['custobar', 'brevo'],
      video: { enabled: true, sizes: ['9:16', '1:1'], per: 'kulma' },
      schedule,
    })
  ).done;

  assert.equal(c.status, 'done', c.error);
  assert.ok(Object.entries(c.steps).every(([k, s]) => s.status === (k === 'dalton' ? 'skipped' : 'done')), JSON.stringify(c.steps));
  assert.equal(claude.calls.length, 4);

  // Kuvakoot: vain valitut
  for (const ad of c.meta.ads) assert.deepEqual(Object.keys(ad.assets).sort(), ['facebook', 'instagram_square']);
  assert.deepEqual(Object.keys(c.google.display.ads[0].assets), ['display_square']);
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

  // Video: kaksi kulmaa × kaksi kokoa
  assert.equal(c.videos.items.length, 2);
  assert.deepEqual(videos, ['9:16', '1:1', '9:16', '1:1']);
  assert.deepEqual(c.videos.items[0].files, { '9:16': 'video-1-9x16.mp4', '1:1': 'video-1-1x1.mp4' });

  // Pelkkä Brevo, video epäonnistuu: kampanja valmistuu silti.
  const p2 = createPipeline({ store, claude, dalton: null, collectProfile, renderCreative: fakeRender, renderEmail: fakeEmail, renderVideo: async () => { throw new Error('ffmpeg kaatui'); }, allowPrivate: true, log: {} });
  const c2 = await (await p2.start({ url, goal: 'liikenne', channels: ['uutiskirje'], templates: ['brevo'], video: { enabled: true, sizes: ['9:16'], per: 'kampanja' }, schedule })).done;
  assert.equal(c2.status, 'done', c2.error);
  assert.equal(c2.email.assets, undefined);
  assert.ok(c2.email.brevo);
  assert.equal(c2.checks.email, undefined);
  assert.equal(c2.steps.video.status, 'failed');
  assert.equal(c2.videos, undefined);
});
