'use strict';
// Random play: lives that take random available actions, answer random choices and wait at random. Every life must
// stay sane (finite numbers, whole naira, needs within 0-100, the ledger balancing, time in 15-minute steps) and its
// save code must replay to exactly the same life, which is what the Hall of Fame and save-code imports rely on.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/engine.js');
const D = L.DATA;

function rand(seed) { let r = seed; return n => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r % n; }; }
function finite(o, path, depth) {
  if (depth > 6 || o == null) return;
  if (typeof o === 'number') { assert.ok(isFinite(o), 'non-finite number at ' + path); return; }
  if (typeof o === 'object') for (const k in o) finite(o[k], path + '.' + k, depth + 1);
}
function sane(s, where) {
  assert.ok(Number.isInteger(s.cash) && Number.isInteger(s.bank), 'money must be whole naira (' + where + ')');
  assert.ok(s.cash >= 0, 'cash never below zero (' + where + ')');
  assert.equal(s.t % 15, 0, 'time moves in 15-minute steps (' + where + ')');
  for (const k of Object.keys(s.needs)) assert.ok(s.needs[k] >= 0 && s.needs[k] <= 100, 'need ' + k + ' (' + where + ')');
  assert.ok(L.verifyLedger(s), 'ledger must reconcile with balances (' + where + ')');
  finite(s, 's', 0);
}

const origins = Object.keys(D.ORIGINS), goals = Object.keys(D.GOALS);
for (let n = 0; n < 8; n++) {
  const origin = origins[n % origins.length], goal = goals[(n * 3) % goals.length];
  test('random play stays sane and replays exactly: ' + origin + ' / ' + goal, () => {
    const R = rand(777 + n);
    const s = L.newGame({ seed: 500 + n, origin, goal, name: 'Fuzz', heir: origin === 'heir' ? { name: 'Fuzz', parent: 'Mama Fuzz', inherit: 300000 * (n % 2), as: 22, bond: 60 } : undefined });
    while (s.pending.length) L.resolveChoice(s, 0);
    for (let i = 0; i < 700 && !s.over; i++) {
      if (s.pending.length) { const c = s.pending[0]; L.resolveChoice(s, R((c.options || c.choices || [0, 1]).length || 2)); continue; }
      const acts = L.availableActions(s).filter(a => !a.disabled);
      if (!acts.length || R(10) === 0) L.wait(s, 60 * (1 + R(8)));
      else L.doAction(s, acts[R(acts.length)].id);
      if (i % 50 === 0) sane(s, 'step ' + i);
    }
    sane(s, 'end');
    const back = L.deserialize(L.serialize(s)).state;
    const re = L.replayLife(back.replay);
    assert.ok(re, 'the save code replays');
    assert.equal(re.ledgerHash, s.ledgerHash, 'the replay lands on the same life');
  });
}
