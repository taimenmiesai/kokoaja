'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoutine, DEFAULT_ROUTINE_ID } = require('../lib/routine');

function setup({ status = 200 } = {}) {
  let t = 1_000_000;
  const calls = [];
  const errors = [];
  const routine = createRoutine({
    token: 'salainen',
    now: () => t,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: status < 300, status, text: async () => 'virhe' }; },
    log: { log() {}, error: (...a) => errors.push(a.join(' ')) },
  });
  return { routine, calls, errors, advance: (ms) => { t += ms; } };
}

test('ilman avainta käynnistystä ei luoda', () => {
  assert.equal(createRoutine({ token: '' }), null);
});

test('käynnistys kutsuu oikeaa osoitetta avaimella', async () => {
  const { routine, calls } = setup();
  assert.deepEqual(await routine.fire('Uusi kampanja'), { fired: true });
  assert.equal(calls[0].url, `https://api.anthropic.com/v1/claude_code/routines/${DEFAULT_ROUTINE_ID}/fire`);
  assert.equal(calls[0].init.headers.authorization, 'Bearer salainen');
  assert.equal(JSON.parse(calls[0].init.body).text, 'Uusi kampanja');
});

test('käynnissä olevaa ajoa ei käynnistetä uudelleen', async () => {
  const { routine, calls, advance } = setup();
  await routine.fire('a');
  advance(60_000);
  assert.equal((await routine.fire('b')).fired, false); // ajo vasta käynnistymässä
  advance(5 * 60_000);
  routine.pollStarted();
  advance(10 * 60_000);
  assert.equal((await routine.fire('c')).fired, false); // haku kesken
  routine.pollEnded();
  advance(60_000);
  assert.equal((await routine.fire('d')).fired, false); // haki juuri
  advance(3 * 60_000);
  assert.equal((await routine.fire('e')).fired, true); // ajo on loppunut
  assert.equal(calls.length, 2);
});

test('epäonnistunut käynnistys kirjataan ja voidaan yrittää heti uudelleen', async () => {
  const { routine, calls, errors } = setup({ status: 401 });
  assert.equal((await routine.fire('a')).fired, false);
  assert.match(errors[0], /HTTP 401/);
  await routine.fire('b');
  assert.equal(calls.length, 2);
});
