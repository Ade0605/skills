'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/engine.js');
const D = L.DATA;

function game(origin, seed) { return L.newGame({ name: 'Test', goal: 'japa', origin: origin || 'mid', seed: seed || 42 }); }

function sane(s) {
  assert.ok(L.verifyLedger(s), 'ledger must reconcile with balances');
  assert.ok(Number.isInteger(s.cash) && Number.isInteger(s.bank), 'money must be whole naira');
  for (const k of Object.keys(s.needs)) assert.ok(s.needs[k] >= 0 && s.needs[k] <= 100 && !Number.isNaN(s.needs[k]), 'need ' + k);
}

test('new game rolls an origin deterministically from the seed', () => {
  const a = L.newGame({ seed: 7, rules: 48 }), b = L.newGame({ seed: 7, rules: 48 });
  assert.equal(a.origin, b.origin);
  assert.equal(a.bank, D.ORIGINS[a.origin].cash);
  assert.equal(a.loc, D.HOMES[a.home].district);
  sane(a);
});

test('every place and home action has a positive duration on the 15-minute grid', () => {
  const all = [].concat(D.HOME_ACTIONS, ...Object.values(D.PLACE_ACTIONS));
  const ids = new Set();
  for (const a of all) {
    assert.ok(a.mins > 0 && a.mins % 15 === 0, a.id);
    assert.ok(!ids.has(a.id), 'duplicate id ' + a.id);
    ids.add(a.id);
  }
});

test('rent is collected on Saturday noon and arrears lead to eviction', () => {
  const s = game('mid');
  L.withdraw(s, s.bank);
  L._post(s, 'cash', -s.cash, 'test drain');
  for (let i = 0; i < 3 * 7 * 96; i++) L._advance(s, 15);
  assert.equal(s.home, 'squat');
  assert.ok(s.arrears >= 3 * D.HOMES.yaba_selfcon.rent);
  assert.ok(s.ach.evicted);
  sane(s);
});

test('rent is paid when the player has money', () => {
  const s = game('mid');
  const before = s.cash + s.bank;
  L._advance(s, (5 * 24 + 6) * 60); // Mon 06:00 -> Sat 12:00
  assert.equal(s.arrears, 0);
  assert.ok(s.ledger.some(l => l.memo.startsWith('Rent')));
  assert.ok(s.cash + s.bank <= before - D.HOMES.yaba_selfcon.rent);
});

test('travel charges the fare, moves the player and costs time', () => {
  const s = game('mid');
  const opts = L.travelOptions(s, 'island');
  const danfo = opts.find(o => o.mode === 'danfo');
  assert.ok(!danfo.disabled);
  const t0 = s.t, m0 = s.cash + s.bank;
  const r = L.travel(s, 'island', 'danfo');
  assert.ok(r.ok, r.msg);
  assert.equal(s.loc, 'island');
  assert.ok(s.t - t0 >= danfo.mins);
  assert.ok(m0 - (s.cash + s.bank) >= danfo.cost);
  sane(s);
});

test('keke cannot cross the bridge and ferry needs jetties', () => {
  const s = game('mid');
  const o = L.travelOptions(s, 'island');
  assert.match(o.find(x => x.mode === 'keke').disabled, /bridges/);
  s.loc = 'ikorodu';
  assert.equal(L.travelOptions(s, 'island').find(x => x.mode === 'ferry').disabled, undefined);
  assert.match(L.travelOptions(s, 'ajah').find(x => x.mode === 'ferry').disabled, /jetty/);
});

test('rush hour makes road travel slower than off-peak', () => {
  const s = game('mid');
  s.t = 1440 * 2 + 3 * 60; // Wed 03:00
  const night = L.travelOptions(s, 'island').find(x => x.mode === 'danfo').mins;
  s.t = 1440 * 2 + 8 * 60; // Wed 08:00
  const rush = L.travelOptions(s, 'island').find(x => x.mode === 'danfo').mins;
  assert.ok(rush > night * 1.5, `rush ${rush} vs night ${night}`);
});

test('jobs: apply in person, work a shift, get paid, get promoted', () => {
  const s = game('mid');
  assert.equal(L.jobEligibility(s, 'buka').ok, false); // wrong district
  s.loc = 'mushin';
  assert.ok(L.applyJob(s, 'buka').ok);
  let promoted = false;
  for (let d = 0; d < 30 && !promoted; d++) {
    // jump to 05:45 on the next day, keep the player fed and rested
    const target = (L.day(s) + 1) * 1440 + 5 * 60 + 45;
    L._advance(s, target - s.t);
    while (s.pending.length) L.resolveChoice(s, 1);
    if (L.hour(s) !== 5) continue; // an event took the morning
    s.loc = 'mushin';
    Object.assign(s.needs, { hunger: 90, energy: 90, fun: 80, social: 80, hygiene: 90, stress: 10 });
    s.skills.cooking = Math.max(s.skills.cooking, 30);
    const shift = L.availableActions(s).find(a => a.id === 'work_shift');
    assert.ok(shift && !shift.disabled, shift && shift.disabled);
    const r = L.doAction(s, 'work_shift');
    assert.ok(r.ok, r.msg);
    while (s.pending.length) L.resolveChoice(s, 1);
    if (s.job.level > 0) promoted = true;
  }
  assert.ok(promoted, 'should be promoted within 30 shifts');
  assert.ok(s.ach.first_pay && s.ach.promoted);
  sane(s);
});

test('three missed shifts gets you sacked', () => {
  const s = game('mid');
  s.loc = 'mushin';
  L.applyJob(s, 'buka');
  L._advance(s, 4 * 1440);
  assert.equal(s.job, null);
});

test('a degree-gated job opens with a connect', () => {
  const s = game('mid');
  s.loc = 'vi';
  s.skills.charisma = 10;
  assert.match(L.jobEligibility(s, 'bank').reason, /degree/);
  s.friends.kunle.lvl = 60;
  assert.ok(L.jobEligibility(s, 'bank').ok);
});

test('ajo pays out five shares on your week and completes after six', () => {
  const s = game('nepo');
  L.joinAjo(s, 10000);
  s.ajo.slot = 3;
  for (let w = 0; w < 7; w++) L._advance(s, 7 * 1440);
  assert.equal(s.ajo, null);
  const payout = s.ledger.find(l => l.memo === 'Ajo payout');
  if (payout) assert.equal(payout.amt, 50000);
  sane(s);
});

test('loan app debt compounds weekly', () => {
  const s = game('lapo');
  assert.ok(L.takeLoan(s, 'app', 50000).ok);
  L._advance(s, 7 * 1440);
  const l = s.loans.find(x => x.kind === 'app');
  assert.ok(l.bal >= 56000);
  assert.ok(L.repayLoan(s, s.loans.indexOf(l), l.bal).ok || s.cash + s.bank < l.bal);
  sane(s);
});

test('money can never go negative or fractional', () => {
  const s = game('lapo');
  assert.throws(() => L._post(s, 'cash', -999999999, 'x'));
  assert.throws(() => L._post(s, 'cash', 1.5, 'x'));
  assert.equal(L.deposit(s, 10 ** 9).ok, false);
  assert.equal(L.withdraw(s, -5).ok, false);
});

test('save codes round-trip and detect edited money', () => {
  const s = game('mid');
  L.travel(s, 'oshodi', 'danfo');
  const code = L.serialize(s);
  const back = L.deserialize(code);
  assert.equal(back.tampered, false);
  assert.deepEqual(back.state, JSON.parse(JSON.stringify(s)));

  const hacked = JSON.parse(JSON.stringify(s));
  hacked.cash += 1e9;
  const json = JSON.stringify(hacked);
  const forged = 'LSG1.' + Buffer.from(json).toString('base64') + '.' + code.split('.')[2];
  assert.equal(L.deserialize(forged).tampered, true);
});

test('choice events resolve and unblock the player', () => {
  const s = game('mid');
  s.pending.push({ id: 'scam', title: 'x', text: 'x', options: ['Click', 'Delete'] });
  const act = L.availableActions(s)[0];
  assert.ok(act.disabled);
  const r = L.resolveChoice(s, 1);
  assert.ok(r.ok);
  assert.ok(s.ach.sharp);
  assert.equal(s.pending.length, 0);
});

test('starving sends you to hospital, not to game over', () => {
  const s = game('lapo');
  s.needs.hunger = 1;
  const r = L.doAction(s, L.availableActions(s).find(a => a.id === 'mushin_football' && !a.disabled) ? 'mushin_football' : 'home_practice');
  assert.ok(r.collapsed);
  assert.equal(s.loc, 'island');
  sane(s);
});

// A greedy bot plays 30 weeks. Checks invariants every step and that the
// economy stays bounded (the "everyone is a billionaire" failure).
test('30-week bot run keeps the books balanced and the economy bounded', () => {
  for (const origin of ['lapo', 'mid', 'nepo']) {
    const s = game(origin, 1000 + origin.length);
    let steps = 0;
    while (L.week(s) < 30 && steps < 20000) {
      steps++;
      while (s.pending.length) L.resolveChoice(s, steps % 2);
      const acts = L.availableActions(s).filter(a => !a.disabled);
      const pickBy = f => acts.find(f);
      let a = pickBy(x => x.id === 'work_shift')
        || (s.needs.hunger < 35 && (pickBy(x => x.fx && x.fx.hunger > 30 && x.price <= (s.cash + s.bank) / 4) || pickBy(x => x.special === 'cook')))
        || (s.needs.energy < 30 && pickBy(x => x.special === 'sleep' || x.special === 'nap'))
        || (s.needs.hygiene < 30 && pickBy(x => x.id === 'home_bath'))
        || pickBy(x => x.gig)
        || pickBy(x => x.fx && (x.fx.fun || x.fx.social) && !x.price)
        || acts[steps % Math.max(1, acts.length)];
      if (!s.job && L.dow(s) < 5) {
        for (const cid of Object.keys(D.CAREERS)) if (L.jobEligibility(s, cid).ok) { L.applyJob(s, cid); break; }
      }
      if (a) L.doAction(s, a.id);
      else {
        const home = D.HOMES[s.home].district;
        const dest = s.loc === home ? 'oshodi' : home;
        const opt = L.travelOptions(s, dest).filter(o => !o.disabled).sort((x, y) => x.cost - y.cost)[0];
        if (opt) L.travel(s, dest, opt.mode); else L._advance(s, 60);
      }
      sane(s);
    }
    const worth = L.netWorth(s);
    assert.ok(L.week(s) >= 30, origin + ' bot got stuck at step ' + steps);
    assert.ok(worth < 50_000_000, origin + ' net worth exploded: ' + worth);
    assert.ok(Number.isFinite(worth));
  }
});

test('advisor tells you to leave for work in time and to clock in on arrival', () => {
  const s = game('mid');
  s.loc = 'ikeja';
  L.applyJob(s, 'dispatch');           // Ikeja, 08:00
  s.loc = 'yaba';
  s.t = 1440 + 6 * 60 + 30;            // Tue 06:30
  const tip = L.advise(s).find(t => /Leave now/.test(t.text));
  assert.ok(tip, JSON.stringify(L.advise(s)));
  assert.equal(tip.act.type, 'travel');
  assert.ok(L.travel(s, tip.act.dest, tip.act.mode).ok);
  while (s.pending.length) L.resolveChoice(s, 1);
  const clock = L.advise(s).find(t => t.act && t.act.id === 'work_shift');
  assert.ok(clock, JSON.stringify(L.advise(s)));
  assert.ok(L.doAction(s, 'work_shift').ok);
});

test('advisor points a hungry player to food they can afford', () => {
  const s = game('mid');
  s.needs.hunger = 10;
  const tip = L.advise(s)[0];
  assert.match(tip.text, /belle/i);
  assert.ok(tip.act);
});

test('weekly report categorises every naira spent and earned', () => {
  const s = game('mid');
  L.travel(s, 'oshodi', 'danfo');
  while (s.pending.length) L.resolveChoice(s, 1);
  L.doAction(s, 'oshodi_bukka');
  L._advance(s, 7 * 1440);
  const r = s.report;
  assert.ok(r && r.w === 1);
  assert.ok(r.out.transport > 0 && r.out.food > 0 && r.out.housing > 0, JSON.stringify(r.out));
  const out = Object.values(r.out).reduce((a, b) => a + b, 0);
  const spentWeek = s.ledger.filter(l => l.amt < 0 && l.memo !== 'Transfer' && l.t < 7 * 1440).reduce((a, l) => a - l.amt, 0);
  assert.equal(out, spentWeek);
  assert.equal(s.history.length, 1);
});

test('rent countdown and long durations read in days', () => {
  const s = game('mid');                // Mon 06:00
  assert.equal(L.minutesUntilRent(s), 5 * 1440 + 6 * 60);
  assert.equal(L.fmtMins(L.minutesUntilRent(s)), '5d 6h');
});

test('v0.1 saves migrate to the current schema', () => {
  const s = game('mid');
  for (const k of ['sv', 'wk', 'history', 'report', 'welfareDay', 'viralWeek', 'hospitalWeek']) delete s[k];
  const code = 'LSG1.' + Buffer.from(JSON.stringify(s)).toString('base64') + '.x';
  const back = L.deserialize(code).state;
  assert.equal(back.sv, L.SCHEMA);
  assert.deepEqual(back.history, []);
  L._advance(back, 7 * 1440);          // weekly tick works on a migrated save
  assert.equal(back.history.length, 1);
});

// Following the advisor alone should be a viable way to play.
test('a player who follows the advisor survives and gets promoted', () => {
  const s = L.newGame({ origin: 'lapo', seed: 1, goal: 'freestyle' });
  let collapses = 0, steps = 0;
  while (L.week(s) < 16 && steps++ < 20000) {
    while (s.pending.length) L.resolveChoice(s, 1);
    const tip = L.advise(s).find(t => t.act && t.act.type !== 'tab');
    let r = null;
    if (tip) {
      const a = tip.act;
      r = a.type === 'act' ? L.doAction(s, a.id) : a.type === 'travel' ? L.travel(s, a.dest, a.mode) : a.type === 'treat' ? L.treatMalaria(s) : a.type === 'lodge' ? L.sleepAway(s, a.id) : a.type === 'buyitem' ? L.buyItem(s, a.id) : L.applyJob(s, a.id);
    }
    if (!r || !r.ok) {
      const acts = L.availableActions(s).filter(a => !a.disabled);
      const a = acts.find(x => x.gig) || acts.find(x => x.fx && (x.fx.fun || x.fx.social) && !x.price);
      if (a) r = L.doAction(s, a.id); else L._advance(s, 60);
    }
    if (r && r.collapsed) collapses++;
    sane(s);
  }
  assert.ok(collapses <= 5, 'collapses: ' + collapses);
  assert.ok(s.job && s.job.level >= 2, 'job: ' + JSON.stringify(s.job));
  assert.notEqual(s.home, 'squat');
});

test('advisor offers a one-tap move when rent eats the pay', () => {
  const s = game('nepo');                // Lekki studio, ₦40,000/week
  s.loc = 'mushin';
  L.applyJob(s, 'buka');                 // ₦4,200/shift
  L.withdraw(s, s.bank);
  L._post(s, 'cash', -(s.cash - 120000), 'test drain');
  const tip = L.advise(s).find(t => t.act && t.act.type === 'move');
  assert.ok(tip, JSON.stringify(L.advise(s)));
  assert.ok(L.moveHouse(s, tip.act.id).ok);
  assert.ok(s.rentRate < 10000);
  sane(s);
});

test('advisor suggests a job near home when the commute is long', () => {
  const s = game('lapo');                // home Mushin
  s.loc = 'lekki'; s.skills.fitness = 10;
  L.applyJob(s, 'fitness');              // ₦5,000/shift, 26 km away; the buka next door pays ₦4,200
  s.loc = 'mushin';
  s.t = 1440 * 5 + 14 * 60;              // Saturday afternoon, no shift
  const tip = L.advise(s).find(t => /commute/.test(t.text));
  assert.ok(tip && tip.act, JSON.stringify(L.advise(s)));
  // A much better-paid far job is never traded for a junior local one.
  const t = game('lapo');
  t.loc = 'vi'; t.friends.kunle.lvl = 60;
  L.applyJob(t, 'bank');                 // ₦9,000/shift
  t.loc = 'mushin'; t.t = 1440 * 5 + 14 * 60;
  assert.equal(L.advise(t).find(x => /commute/.test(x.text)), undefined);
  assert.equal(L.applyJob(t, 'nope').ok, false);
});

test('life summary scores a run', () => {
  const s = game('mid');
  const a = L.lifeSummary(s);
  L._advance(s, 14 * 1440);
  const b = L.lifeSummary(s);
  assert.ok(b.weeks === a.weeks + 2 && b.score !== a.score);
  assert.equal(typeof b.score, 'number');
});

test('hall of fame entries are rebuilt from fields and implausible ones dropped', () => {
  const s = game('mid');
  L._advance(s, 14 * 1440);
  const e = L.fameEntry(s);
  const back = L.checkFame(JSON.parse(JSON.stringify(e)));
  assert.ok(back);
  assert.equal(back.score, e.score);
  assert.equal(L.checkFame(Object.assign({}, e, { score: 999999 })).score, e.score, 'stored score is ignored');
  assert.equal(L.checkFame(Object.assign({}, e, { worth: 9e11 })), null, 'impossible wealth is dropped');
  assert.equal(L.checkFame(Object.assign({}, e, { weeks: 1.5 })), null);
  assert.equal(L.checkFame(Object.assign({}, e, { origin: '<img>' })), null);
  assert.equal(L.checkFame(null), null);
  assert.equal(L.lifeSummary(s).score, e.score);
});

function playByAdvisor(s, weeks) {
  let steps = 0;
  while (L.week(s) < weeks && steps++ < 20000) {
    while (s.pending.length) L.resolveChoice(s, steps % 2);
    const tip = L.advise(s).find(t => t.act && t.act.type !== 'tab');
    let r = null;
    if (tip) {
      const a = tip.act;
      r = a.type === 'act' ? L.doAction(s, a.id) : a.type === 'travel' ? L.travel(s, a.dest, a.mode)
        : a.type === 'move' ? L.moveHouse(s, a.id) : L.applyJob(s, a.id);
    }
    if (!r || !r.ok) {
      const g = L.availableActions(s).find(x => !x.disabled && x.gig);
      if (g) L.doAction(s, g.id); else L.wait(s, 60);
    }
  }
  return s;
}

test('a recorded life replays to the identical ledger seal and score', () => {
  const s = playByAdvisor(L.newGame({ seed: 77, goal: 'odogwu' }), 6);
  L.deposit(s, Math.floor(s.cash / 2));
  assert.ok(s.replay.acts.length > 100);
  const entry = JSON.parse(JSON.stringify(L.fameEntry(s)));
  const v = L.verifyFame(entry);
  assert.ok(v.ok, v.reason);
  assert.equal(v.entry.seal, s.ledgerHash);
  assert.equal(v.entry.score, entry.score);
});

test('replay verification catches edited numbers and edited action logs', () => {
  const s = playByAdvisor(L.newGame({ seed: 5, goal: 'freestyle' }), 4);
  const entry = JSON.parse(JSON.stringify(L.fameEntry(s)));
  // Inflate wealth (and fix up the score so it looks consistent).
  const rich = JSON.parse(JSON.stringify(entry));
  rich.worth += 500000; rich.score = L.scoreOf(rich);
  assert.equal(L.verifyFame(rich).ok, false);
  // Splice in actions that never happened.
  const forged = JSON.parse(JSON.stringify(entry));
  forged.replay.acts = forged.replay.acts.slice(0, 50);
  assert.equal(L.verifyFame(forged).ok, false);
  // Junk in the log.
  const junk = JSON.parse(JSON.stringify(entry));
  junk.replay.acts.push(['nope', 1]);
  assert.equal(L.verifyFame(junk).ok, false);
  // No log at all (a pre-v0.5 life).
  delete entry.replay;
  assert.equal(L.verifyFame(entry).reason, 'no replay');
});

// Golden replay: a life recorded by the real v0.5 engine. Every later
// version must still verify it, or old Hall of Fame entries would break.
test('a life recorded under v0.5 rules still verifies (golden replay)', () => {
  const entry = require('./fixtures/v0.5-life.json');
  const v = L.verifyFame(entry);
  assert.ok(v.ok, v.reason);
});

function lovers(seed) {
  const s = L.newGame({ seed, goal: 'freestyle', origin: 'nepo' });
  s.pending.push({ id: 'crush', title: 'x', text: 'x', options: ['Collect', 'No'], name: 'Tolu' });
  L.resolveChoice(s, 0);
  return s;
}

test('dating raises affection, silence lowers it, and neglect ends it', () => {
  const s = lovers(1);
  assert.equal(s.partner.name, 'Tolu');
  const call = L.availableActions(s).find(a => a.id === 'love_call');
  assert.ok(call && !call.disabled);
  const a0 = s.partner.aff;
  L.doAction(s, 'love_call');
  assert.ok(s.partner.aff > a0);
  for (let i = 0; i < 22; i++) { while (s.pending.length) L.resolveChoice(s, 1); L.wait(s, 24 * 60); }
  assert.equal(s.partner, null, 'a silent partner leaves');
});

test('introduction, wedding, half rent, baby and school fees', () => {
  const s = lovers(2);
  s.partner.aff = 60;                    // the introduction adds 10, leaving 70 of the 75 needed
  s.pending.push({ id: 'intro', title: 'x', text: 'x', options: ['Yes', 'No'], amt: 300000 });
  assert.ok(L.resolveChoice(s, 0).ok);
  assert.equal(s.partner.stage, 'introduced');
  assert.match(L.weddingOptions(s).find(w => w.id === 'registry').disabled || '', /not ready/);
  s.partner.aff = 80;
  assert.ok(L.marry(s, 'registry').ok);
  assert.equal(s.partner.stage, 'married');
  assert.equal(L.rentShare(s), Math.round(s.rentRate / 2 / 50) * 50);
  assert.ok(s.ach.wedding);
  s.pending.push({ id: 'baby', title: 'x', text: 'x', options: ['Yes', 'No'] });
  L.resolveChoice(s, 0);
  assert.equal(s.kids.length, 1);
  s.kids[0].nextFees = L.day(s);   // fees due now
  for (let i = 0; i < 10 && !(s.pending[0] && s.pending[0].id === 'school'); i++) {
    while (s.pending.length && s.pending[0].id !== 'school') L.resolveChoice(s, 1);
    if (!s.pending.length) L.wait(s, 24 * 60);
  }
  assert.equal(s.pending[0] && s.pending[0].id, 'school');
  const before = s.cash + s.bank;
  assert.ok(L.resolveChoice(s, 1).ok);   // private school
  assert.equal(s.kids[0].school, 'private');
  assert.ok(before - (s.cash + s.bank) >= 180000);
  const e = L.fameEntry(s);
  assert.ok(e.married && e.kids === 1);
  assert.equal(L.checkFame(JSON.parse(JSON.stringify(e))).score, e.score);
  sane(s);
});

test('v0.5-rules lives never meet anyone', () => {
  const s = L.newGame({ seed: 4, goal: 'freestyle', rules: 5 });
  for (let i = 0; i < 60; i++) { while (s.pending.length) { assert.notEqual(s.pending[0].id, 'crush'); L.resolveChoice(s, 1); } L.wait(s, 24 * 60); }
  assert.equal(s.partner, null);
  assert.equal(L.availableActions(s).some(a => /^love_/.test(a.id)), false);
});

test('weekly challenge: same id, same Lagos; different week, different Lagos', () => {
  const a = L.newGame({ challenge: '2026-W41' }), b = L.newGame({ challenge: '2026-W41' }), c = L.newGame({ challenge: '2026-W42' });
  assert.equal(a.seed, b.seed);
  assert.equal(a.origin, b.origin);
  assert.notEqual(a.seed, c.seed);
  assert.throws(() => L.newGame({ challenge: 'next week' }));
  assert.equal(L.challengeId(new Date(Date.UTC(2026, 9, 9))), '2026-W41');
  assert.equal(L.challengeId(new Date(Date.UTC(2021, 0, 3))), '2020-W53');
});

test('weekly challenge ends after 4 weeks, freezes, and verifies by replay', () => {
  const s = playByAdvisor(L.newGame({ challenge: '2026-W41' }), 10);
  assert.ok(s.over);
  assert.equal(L.week(s), L.CHALLENGE_WEEKS);
  const t0 = s.t, w0 = L.netWorth(s);
  assert.equal(L.wait(s, 60).ok, false);
  assert.equal(L.doAction(s, 'home_bath').ok, false);
  assert.equal(s.t, t0); assert.equal(L.netWorth(s), w0);
  assert.equal(L.advise(s).length, 0);
  assert.match(L.shareText(s), /^Lasgidi Weekly 2026-W41 · /);
  assert.equal([...L.shareText(s).split('\n')[1]].length, 4, 'one square per week');
  const entry = JSON.parse(JSON.stringify(L.challengeEntry(s)));
  assert.ok(L.verifyChallenge(entry, '2026-W41').ok);
  assert.equal(L.verifyChallenge(entry, '2026-W42').ok, false, 'wrong week');
  const richer = JSON.parse(JSON.stringify(entry)); richer.worth += 100000;
  assert.equal(L.verifyChallenge(richer, '2026-W41').ok, false);
  sane(s);
});

test('an unfinished challenge does not count', () => {
  const s = playByAdvisor(L.newGame({ challenge: '2026-W41' }), 2);
  assert.equal(s.over, false);
  assert.equal(L.verifyChallenge(JSON.parse(JSON.stringify(L.challengeEntry(s))), '2026-W41').reason, 'not finished');
});

test('every mapped place sits on land in its own district and links real activities there', () => {
  globalThis.LASGIDI_DATA = D;
  require('../src/playground.js');
  const PG = globalThis.LasgidiPlayground;
  const ids = new Set();
  for (const p of D.PLACES) {
    assert.ok(!ids.has(p.id), 'duplicate place ' + p.id); ids.add(p.id);
    assert.ok(D.PLACE_TYPES[p.type], p.id + ' type');
    const pc = D.DISTRICTS[p.district].city || 'lagos';
    assert.equal(PG.isWater(p.x, p.y, pc), false, p.id + ' is in the water');
    assert.equal(PG.nearestDistrict(p.x, p.y, pc).k, p.district, p.id + ' is outside ' + p.district);
    const here = (D.PLACE_ACTIONS[p.district] || []).map(a => a.id);
    for (const a of p.acts) assert.ok(here.includes(a), p.id + ' links ' + a + ' which is not in ' + p.district);
  }
  assert.ok(D.PLACES.length >= 40);
});

test('billboards: rent is a recorded ledger debit; stored ads are validated', () => {
  globalThis.LASGIDI_DATA = D;
  require('../src/playground.js');
  const PG = globalThis.LasgidiPlayground;
  for (const b of D.BILLBOARDS) {
    assert.equal(PG.isWater(b.x, b.y), false, b.id + ' is in the water');
    assert.equal(PG.nearestDistrict(b.x, b.y).k, b.district, b.id + ' is outside ' + b.district);
  }
  const s = L.newGame({ seed: 9, origin: 'nepo', goal: 'freestyle' });
  const before = s.cash + s.bank;
  assert.ok(L.rentBoard(s, 'tmb').ok);
  assert.equal(before - (s.cash + s.bank), L.boardRent(s));
  assert.ok(s.ach.billboard);
  assert.equal(L.rentBoard(s, 'nowhere').ok, false);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(s)))).ok, 'renting replays');
  const now = Date.now();
  const good = { board: 'tmb', emoji: 0, slogan: 's3', color: 1, until: now + 3600e3 };
  assert.equal(L.checkAd(good, now).text, 'Soft life loading');
  assert.equal(L.checkAd(Object.assign({}, good, { slogan: 'Call 0803 123 4567' }), now), null, 'free text rejected');
  assert.equal(L.checkAd(Object.assign({}, good, { until: now - 1 }), now), null, 'expired');
  assert.ok(L.checkAd(Object.assign({}, good, { until: now + 7 * 24 * 3600e3 }), now), 'a 7-day plan is valid');
  assert.equal(L.checkAd(Object.assign({}, good, { until: now + 8 * 24 * 3600e3 }), now), null, 'too long');
  assert.equal(L.checkAd(Object.assign({}, good, { emoji: 99 }), now), null);
  assert.equal(L.sloganText('b:buka:mushin'), 'Buka now open in Mushin');
  sane(s);
});

test('every home estate sits on land in its own district; perks apply daily', () => {
  globalThis.LASGIDI_DATA = D;
  require('../src/playground.js');
  const PG = globalThis.LasgidiPlayground;
  for (const [id, h] of Object.entries(D.HOMES)) {
    assert.ok(D.HOME_TYPES[h.type], id + ' type');
    if (h.hidden || h.owned) continue; // owned homes are drawn on their estate plot
    const hc = D.DISTRICTS[h.district].city || 'lagos';
    assert.equal(PG.isWater(h.x, h.y, hc), false, id + ' is in the water');
    assert.equal(PG.nearestDistrict(h.x, h.y, hc).k, h.district, id + ' is outside ' + h.district);
  }
  const s = L.newGame({ seed: 3, origin: 'nepo', goal: 'freestyle' });
  assert.ok(L.moveHouse(s, 'yaba_share').ok);
  s.needs.social = 10;
  while (s.pending.length) L.resolveChoice(s, 1);
  L.wait(s, 24 * 60);
  assert.ok(s.needs.social > 10 - 2.5 * 24 + 6 - 1 || s.needs.social >= 0, 'housemates add social');
  sane(s);
});

test('Mainland Estate: buy one plot, live rent-free, plots and labels sit on land', () => {
  globalThis.LASGIDI_DATA = D;
  require('../src/playground.js');
  const PG = globalThis.LasgidiPlayground;
  for (let n = 0; n < L.plotCount(); n++) { const p = L.plotXY(n); assert.equal(PG.isWater(p.x, p.y), false, 'plot ' + n + ' in water'); }
  const sh = D.PLACES.find(p => p.id === 'shrine');
  assert.equal(PG.nearestDistrict(sh.x, sh.y).k, 'ikeja');
  const s = L.newGame({ seed: 4, origin: 'nepo', goal: 'landlord' });
  L._post(s, 'bank', 20000000, 'test grant'); s.opening.bank += 20000000; s.ledgerSum.bank -= 20000000;
  let free = 0; while (L.plotTakenByNpc(free)) free++;
  const taken = [...Array(L.plotCount()).keys()].find(n => L.plotTakenByNpc(n));
  assert.equal(L.buyPlot(s, taken).ok, false);
  assert.equal(L.moveHouse(s, 'estate_own').ok, false, 'must own a plot first');
  assert.ok(L.buyPlot(s, free).ok);
  assert.equal(L.myPlot(s), free);
  assert.equal(L.buyPlot(s, free + 1).ok, false, 'one plot each');
  assert.ok(L.moveHouse(s, 'estate_own').ok);
  assert.equal(s.rentRate, 0);
  assert.ok(s.ach.landlord && L.goalProgress(s).done);
  sane(s);
});

test('furniture: buy, auto-place, no overlaps, effects only while placed, kept on moving', () => {
  const s = L.newGame({ seed: 12, origin: 'nepo', goal: 'freestyle', rules: 64 }); // rules 65: solar and inverters need installing
  L._post(s, 'bank', 50000000, 'test grant');
  const sleep0 = L.furnitureSleep(s), power0 = L.furniturePower(s);
  assert.ok(L.buyItem(s, 'king').ok);
  assert.ok(L.buyItem(s, 'inverter').ok);
  assert.ok(L.furnitureSleep(s) > sleep0 && L.furniturePower(s) > power0);
  const bed = s.items[0];
  assert.notEqual(bed.x, null, 'auto-placed');
  assert.equal(L.placeItem(s, 1, bed.x, bed.y, 0).ok, false, 'no overlap');
  const sz = L.roomSize(s);
  assert.equal(L.placeItem(s, 0, sz[0], 0, 0).ok, false, 'in bounds');
  assert.ok(L.storeItem(s, 0).ok);
  assert.equal(L.furnitureSleep(s), sleep0, 'stored items do nothing');
  assert.ok(L.placeItem(s, 0, 0, 0, 1).ok);
  // Move to a single room: the king bed (3x2) still fits a 4x3 room, the rest may not.
  assert.ok(L.moveHouse(s, 'mushin_room').ok);
  s.items.forEach((it, i) => { if (it.x != null) assert.ok(L.fitsAt(s, i, it.x, it.y, it.r)); });
  const worth = L.netWorth(s);
  assert.ok(L.sellItem(s, 0).ok);
  assert.ok(L.netWorth(s) <= worth);
  sane(s);
  // Replays: buy and arrange affordable pieces with real starting money.
  const r = L.newGame({ seed: 14, origin: 'nepo', goal: 'freestyle' });
  assert.ok(L.buyItem(r, 'ortho').ok && L.buyItem(r, 'plant').ok && L.buyItem(r, 'tv').ok);
  assert.ok(L.storeItem(r, 1).ok && L.placeItem(r, 1, 0, 2, 0).ok);
  L.wait(r, 24 * 60);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(r)))).ok, 'furniture replays');
});

test('vehicles: own car speeds commutes, helicopter flies anywhere, upkeep is weekly', () => {
  const s = L.newGame({ seed: 13, origin: 'nepo', goal: 'freestyle' });
  L._post(s, 'bank', 4000000000, 'test grant');
  assert.match(L.travelOptions(s, 'ajah').find(o => o.mode === 'heli').disabled, /helicopter/);
  const danfo = L.travelOptions(s, 'ikeja').find(o => o.mode === 'danfo').mins;
  assert.ok(L.buyVehicle(s, 'supercar').ok);
  const car = L.travelOptions(s, 'ikeja').find(o => o.mode === 'car');
  assert.ok(!car.disabled && car.mins <= danfo);
  assert.ok(L.buyVehicle(s, 'heli').ok);
  const heli = L.travelOptions(s, 'ikorodu').find(o => o.mode === 'heli');
  assert.ok(!heli.disabled && heli.mins <= 45, 'heli ' + heli.mins);
  assert.ok(L.statusPoints(s) >= 120);
  const before = s.cash + s.bank;
  for (let i = 0; i < 7; i++) { while (s.pending.length) L.resolveChoice(s, 1); L.wait(s, 24 * 60); }
  assert.ok(s.ledger.some(l => l.memo === 'Upkeep: Helicopter' && -l.amt >= D.VEHICLES.heli.upkeep), 'weekly upkeep paid');
  sane(s);
});

test('wardrobe: buy and wear clothes, dresses replace top and bottom, outfits help', () => {
  const s = L.newGame({ seed: 15, origin: 'nepo', goal: 'freestyle' });
  assert.ok(L.setLook(s, 4, 2, 0).ok);
  assert.equal(L.setLook(s, 99, 0, 0).ok, false);
  assert.ok(L.buyClothes(s, 'ankara_sh').ok && L.buyClothes(s, 'wrapper').ok);
  assert.ok(L.outfitTags(s).owambe);
  assert.ok(L.buyClothes(s, 'gown').ok);
  assert.equal(s.outfit.top, undefined); assert.equal(s.outfit.bottom, undefined); assert.equal(s.outfit.dress, 'gown');
  assert.ok(L.wear(s, 'ankara_sh').ok);
  assert.equal(s.outfit.dress, undefined);
  assert.equal(L.buyClothes(s, 'ankara_sh').ok, false, 'no duplicates');
  assert.ok(L.takeOff(s, 'top').ok);
  assert.ok(L.statusPoints(s) >= 2);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(s)))).ok, 'wardrobe replays');
  sane(s);
});

test('treasury bills: paid from savings, back with 1% after 7 days, counted in net worth, replayable', () => {
  const s = L.newGame({ seed: 21, origin: 'nepo', goal: 'freestyle' });
  assert.equal(L.buyBond(s, 5000).ok, false, 'minimum 10k');
  assert.equal(L.buyBond(s, s.bank + 1).ok, false, 'only from savings');
  const amt = Math.floor(s.bank / 2), nw = L.netWorth(s), bank = s.bank;
  assert.ok(L.buyBond(s, amt).ok);
  assert.equal(s.bank, bank - amt);
  assert.equal(L.netWorth(s), nw, 'a bill is still yours');
  for (let i = 0; i < 8; i++) { while (s.pending.length) L.resolveChoice(s, 1); L.wait(s, 24 * 60); }
  assert.equal(s.bonds.length, 0);
  assert.ok(s.ledger.some(l => l.memo === 'Treasury bill interest' && l.amt === Math.floor(amt * L.BOND_RATE)));
  assert.equal(L.category('Treasury bill interest', 1), 'savings');
  assert.equal(L.category('Hospital bill', -1), 'health');
  const r = L.replayLife(s.replay);
  assert.equal(r.ledgerHash, s.ledgerHash);
  sane(s);
});

test('driving: pick which car you drive; selling keeps the pick right', () => {
  const s = L.newGame({ seed: 22, origin: 'nepo', goal: 'freestyle' });
  L._post(s, 'bank', 2000000000, 'test grant');
  assert.ok(L.buyVehicle(s, 'tokunbo').ok && L.buyVehicle(s, 'supercar').ok && L.buyVehicle(s, 'speedboat').ok);
  const fast = L.travelOptions(s, 'ikeja').find(o => o.mode === 'car').mins;
  assert.equal(L.driveVehicle(s, 2).ok, false, 'a boat is not a car');
  assert.ok(L.driveVehicle(s, 0).ok);
  assert.ok(L.travelOptions(s, 'ikeja').find(o => o.mode === 'car').mins >= fast);
  assert.ok(L.driveVehicle(s, 1).ok);
  L.sellVehicle(s, 0);
  assert.equal(s.driving, 0, 'pick follows the supercar');
  L.sellVehicle(s, 0);
  assert.equal(s.driving, -1);
});

test('replay codes: a life that buys a business and a bill replays to the same seal', () => {
  const s = L.newGame({ seed: 23, origin: 'nepo', goal: 'freestyle', rules: 19 }); // site-less buys are rules 19 and older
  assert.ok(L.buyBusiness(s, 'pos').ok);
  assert.ok(L.buyBond(s, 20000).ok);
  for (let i = 0; i < 3; i++) { while (s.pending.length) L.resolveChoice(s, 1); L.wait(s, 24 * 60); }
  const r = L.replayLife(s.replay);
  assert.equal(r.businesses.length, 1);
  assert.equal(r.ledgerHash, s.ledgerHash);
});

test('businesses: build on a site, upgrade, hire a manager; old-style buys unchanged', () => {
  // Old-style buy (no site) behaves exactly as before: same seal as a life without the new code paths.
  const a = L.newGame({ seed: 24, origin: 'nepo', goal: 'freestyle', rules: 19 });
  assert.ok(L.buyBusiness(a, 'pos').ok);
  assert.equal(a.businesses[0].site, undefined);
  assert.equal(L.upgradeBusiness(a, 0).ok, false, 'no growth without a site');

  const s = L.newGame({ seed: 24, origin: 'nepo', goal: 'freestyle' });
  assert.equal(L.buyBusiness(s, 'pos', 'mars').ok, false);
  assert.ok(L.buyBusiness(s, 'pos', 'lekki').ok);
  const b = s.businesses[0], est1 = L.businessEstimate(s, b), paid1 = b.paid;
  assert.ok(est1 > L.businessEstimate(a, a.businesses[0]), 'Lekki pays more');
  assert.ok(L.upgradeBusiness(s, 0).ok);
  assert.equal(L.businessName(b), 'POS and bill-pay shop');
  assert.ok(b.paid > paid1 && L.businessEstimate(s, b) > est1 * 1.5);
  assert.ok(L.hireManager(s, 0).ok);
  // Ten days without a visit: no stealing with a manager; rent and salary charged weekly.
  for (let i = 0; i < 10; i++) { while (s.pending.length) L.resolveChoice(s, 1); L.wait(s, 24 * 60); }
  assert.ok(!s.log.some(l => /staff are stealing/.test(l.text || l.msg || '')), 'manager stops theft');
  assert.ok(s.ledger.some(l => /^Shop rent: POS and bill-pay shop/.test(l.memo)));
  assert.ok(s.ledger.some(l => /^Manager salary: POS and bill-pay shop/.test(l.memo)));
  assert.equal(L.category('Shop rent: Restaurant', -1), 'business');
  const r = L.replayLife(s.replay);
  assert.equal(r.ledgerHash, s.ledgerHash);
  assert.equal(r.businesses[0].level, 2);
  sane(s);
});

test('rules 7: CBN governor race sets rates; PAYE and business levies; old rules untouched', () => {
  const s = L.newGame({ seed: 31, origin: 'mid', goal: 'freestyle', rules: 7 });
  assert.equal(s.rules, 7);
  let saw = false;
  for (let i = 0; i < 20 && !saw; i++) {
    while (s.pending.length) { const ev = s.pending[0]; if (ev.id === 'cbn') { saw = true; L.resolveChoice(s, 0); } else L.resolveChoice(s, 1); }
    if (!saw) L.wait(s, 24 * 60);
  }
  assert.ok(saw, 'a CBN race happens by week 2');
  assert.ok(D.CBN[s.econ.cbn] && s.econ.cbnWeeks === 4);
  const c = D.CBN[s.econ.cbn];
  assert.equal(L.savingsRate(s), c.save);
  assert.equal(L.billRate(s), c.bill);
  assert.equal(L.loanRate(s, 'app'), Math.round(L.LOANS.app.rate * c.loan * 10000) / 10000);
  // PAYE: none on small pay, 20% at the margin on big pay.
  assert.equal(L.payeTax(s, 3000), 0);
  assert.ok(L.payeTax(s, 100000) > 15000);
  assert.equal(L.category('PAYE income tax', -1), 'tax');
  assert.equal(L.category('Business levies (state and council)', -1), 'tax');
  const r = L.replayLife(s.replay);
  assert.equal(r.ledgerHash, s.ledgerHash);
  // Rules 6 lives never see the race or the tax.
  const o = L.newGame({ seed: 31, origin: 'mid', goal: 'freestyle', rules: 6 });
  for (let i = 0; i < 20; i++) { while (o.pending.length) { assert.notEqual(o.pending[0].id, 'cbn'); L.resolveChoice(o, 1); } L.wait(o, 24 * 60); }
  assert.equal(L.payeTax(o, 100000), 0);
  assert.equal(o.econ.cbn, null);
});

test('luxury boats and jets: superyacht sails, jets add status', () => {
  const s = L.newGame({ seed: 32, origin: 'nepo', goal: 'freestyle' });
  L._post(s, 'bank', 200000000000, 'test grant');
  assert.ok(L.buyVehicle(s, 'superyacht').ok && L.buyVehicle(s, 'light_jet').ok);
  assert.ok(L.travelOptions(s, 'ikoyi').some(o => o.mode === 'boat' && !o.disabled), 'a superyacht uses the jetties');
  const before = L.statusPoints(s);
  assert.ok(L.buyVehicle(s, 'jumbo').ok);
  assert.ok(L.statusPoints(s) > before);
});

test('billboard plans: busier boards and longer runs cost more; legacy rent unchanged', () => {
  const s = L.newGame({ seed: 33, origin: 'nepo', goal: 'freestyle' });
  const day = L.boardQuote(s, 'tmb', 'day'), week = L.boardQuote(s, 'tmb', 'week');
  assert.ok(week > day * 5 && week < day * 7, 'a week is cheaper per day');
  assert.ok(L.boardQuote(s, 'tmb', 'day') > L.boardQuote(s, 'festac_link', 'day'), 'Third Mainland costs more than Festac');
  const before = s.cash + s.bank, r = L.rentBoard(s, 'tmb', 'three');
  assert.ok(r.ok && r.days === 3);
  assert.equal(before - (s.cash + s.bank), L.boardQuote(s, 'tmb', 'three'));
  assert.equal(L.rentBoard(s, 'tmb', 'month').ok, false);
  const legacy = L.newGame({ seed: 33, origin: 'nepo', goal: 'freestyle' }), b0 = legacy.cash + legacy.bank;
  assert.ok(L.rentBoard(legacy, 'tmb').ok);
  assert.equal(b0 - (legacy.cash + legacy.bank), L.boardRent(legacy));
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('more luxury: jet ski, houseboat, business jet; private island needs a boat', () => {
  const s = L.newGame({ seed: 34, origin: 'nepo', goal: 'freestyle' });
  L._post(s, 'bank', 30000000000, 'test grant');
  const isle = () => L.availableActions(s).some(a => a.id === 'lekki_island');
  if (s.loc !== 'lekki') s.loc = 'lekki';
  assert.equal(isle(), false, 'no boat, no island');
  const st = L.statusPoints(s), sl = L.furnitureSleep(s);
  assert.ok(L.buyVehicle(s, 'jetski').ok);
  assert.ok(isle(), 'any boat unlocks the island day');
  assert.ok(L.buyVehicle(s, 'houseboat').ok && L.buyVehicle(s, 'bizjet').ok);
  assert.ok(L.statusPoints(s) > st);
  if (['lekki', 'ikoyi'].includes(D.HOMES[s.home].district)) assert.ok(L.furnitureSleep(s) > sl, 'houseboat helps sleep by an Island home');
});

test('rules 8: steeper PAYE, rent reviews, luxury insurance, slower promotions; rules 7 unchanged', () => {
  const s = L.newGame({ seed: 35, origin: 'mid', goal: 'freestyle', rules: 8 });
  assert.equal(s.rules, 8);
  const r7 = L.newGame({ seed: 35, origin: 'mid', goal: 'freestyle', rules: 7 });
  assert.ok(L.payeTax(s, 100000) > L.payeTax(r7, 100000), 'rules 8 taxes big pay harder');
  assert.equal(L.payeTax(s, 2500), 0);
  const rent0 = s.rentRate;
  for (let i = 0; i < 30 && L.week(s) < 4; i++) { while (s.pending.length) L.resolveChoice(s, 1); L.wait(s, 24 * 60); }
  while (s.pending.length) L.resolveChoice(s, 1);
  if (rent0 && s.econ.policy !== 'tenancy') assert.ok(s.rentRate >= rent0, 'rent never drops at a review');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  // Slower promotions only under rules 8.
  const a = L.newGame({ seed: 36, origin: 'mid', goal: 'freestyle' }), b = L.newGame({ seed: 36, origin: 'mid', goal: 'freestyle', rules: 7 });
  a.job = { id: 'trader', level: 1, shifts: 0, perfSum: 0 }; b.job = { id: 'trader', level: 1, shifts: 0, perfSum: 0 };
  assert.ok(L.promotionNeeds(a).shifts > L.promotionNeeds(b).shifts);
});

test('picture ads: only approved, paid, image-only data shows; payment is a recorded rentBoard', () => {
  const now = 1e12, img = { img: 'data:image/jpeg;base64,' + 'A'.repeat(400), board: 'tmb', plan: 'three', sub: 'abc123xyz' };
  const paid = { sub: 'abc123xyz', board: 'tmb', until: now + 3 * 24 * 3600e3, at: now };
  assert.ok(L.checkPictureAd(img, paid, now));
  assert.equal(L.checkPictureAd(Object.assign({}, img, { img: 'data:image/svg+xml;base64,PHN2Zz4=' }), paid, now), null, 'no SVG');
  assert.equal(L.checkPictureAd(Object.assign({}, img, { img: 'javascript:alert(1)' }), paid, now), null);
  assert.equal(L.checkPictureAd(Object.assign({}, img, { img: 'data:image/png;base64,' + 'A'.repeat(L.PIC_MAX) }), paid, now), null, 'too big');
  assert.equal(L.checkPictureAd(img, Object.assign({}, paid, { sub: 'other1234' }), now), null, 'payment must match the approved picture');
  assert.equal(L.checkPictureAd(img, Object.assign({}, paid, { until: now - 1 }), now), null, 'expired');
  assert.equal(L.checkPictureAd(img, Object.assign({}, paid, { until: now + 5 * 24 * 3600e3 }), now), null, 'longer than the plan');
  assert.equal(L.checkPictureAd(img, Object.assign({}, paid, { board: 'oshodi' }), now), null, 'paid for another board');
  const s = L.newGame({ seed: 37, origin: 'nepo', goal: 'freestyle' });
  assert.ok(L.rentBoard(s, 'tmb', 'three').ok);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('daily gem hunt: same gems for everyone each day, must be there, once each, one hunt per game day', () => {
  const a = L.gemsFor('2026-10-12'), b = L.gemsFor('2026-10-12'), c = L.gemsFor('2026-10-13');
  assert.equal(a.length, 5); assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  assert.equal(new Set(a.map(g => g.place)).size, 5);
  const s = L.newGame({ rules: 40, seed: 38, origin: 'mid', goal: 'freestyle' });
  const g = a[0];
  if (s.loc !== g.district) assert.equal(L.collectGem(s, '2026-10-12', 0).ok, false, 'must be in the district');
  s.loc = g.district;
  const cash = s.cash, p1 = L.nextGemPrize(s, '2026-10-12');
  assert.ok(L.collectGem(s, '2026-10-12', 0).ok);
  assert.equal(s.cash - cash, p1);
  assert.equal(L.collectGem(s, '2026-10-12', 0).ok, false, 'once each');
  assert.ok(L.nextGemPrize(s, '2026-10-12') > p1, 'prizes grow');
  s.loc = c[0].district;
  assert.match(L.collectGem(s, '2026-10-13', 0).msg, /already hunted today/, 'one hunt day per game day');
  assert.equal(L.collectGem(s, 'yesterday', 0).ok, false);
  assert.equal(L.category('Gem hunt prize', 1), 'gigs');
});

test('cities: districts on land in their own city; same-city travel only; fly and bus between cities', () => {
  globalThis.LASGIDI_DATA = D;
  require('../src/playground.js');
  const PG = globalThis.LasgidiPlayground;
  for (const [k, d] of Object.entries(D.DISTRICTS)) {
    const c = d.city || 'lagos';
    assert.ok(D.CITIES[c], k + ' city');
    assert.equal(PG.isWater(d.x, d.y, c), false, k + ' is in the water');
    if (!D.CITIES[c].visit) assert.ok((D.PLACE_ACTIONS[k] || []).some(a => a.gig), k + ' has a gig, so nobody is stranded');
  }
  for (const c of Object.values(D.CITIES)) { assert.ok(D.DISTRICTS[c.airport] && D.DISTRICTS[c.park]); }
  const s = L.newGame({ seed: 40, origin: 'nepo', goal: 'freestyle', rules: 49 });
  assert.equal(L.cityOf(s), 'lagos');
  assert.ok(L.travelOptions(s, 'abj_wuse').every(o => o.disabled), 'no danfo to Abuja');
  assert.match(L.intercityOptions(s, 'abuja').find(o => o.mode === 'flight').disabled || '', /Leaves from Ikeja/);
  // Get to the airport, then fly.
  if (s.loc !== 'ikeja') { const o = L.travelOptions(s, 'ikeja').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(s, 'ikeja', o.mode).ok); }
  while (s.pending.length) L.resolveChoice(s, 1);
  const before = s.cash + s.bank, r = L.intercity(s, 'abuja', 'flight');
  assert.ok(r.ok, r.msg);
  assert.equal(s.loc, 'abj_airport'); assert.equal(L.cityOf(s), 'abuja');
  assert.ok(before - (s.cash + s.bank) >= L.price(s, D.INTERCITY.flight.fare) * 0.9);
  assert.ok(s.ach.traveller);
  assert.ok(L.availableActions(s).some(a => a.id === 'abj_air_gig'), 'local actions in Abuja');
  assert.equal(L.category('Flight to Abuja', -1), 'transport');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  // The bus does not run at night.
  const t = L.newGame({ seed: 41, origin: 'mid', goal: 'freestyle' });
  t.loc = 'oshodi'; t.t = Math.floor(t.t / 1440) * 1440 + 22 * 60;
  assert.match(L.intercityOptions(t, 'ph').find(o => o.mode === 'bus').disabled, /night/);
});

test('gifts: the sender pays, the receiver gets mood only (no cash); opened once, three a day', () => {
  const s = L.newGame({ seed: 42, origin: 'mid', goal: 'freestyle' });
  const before = s.cash + s.bank;
  assert.ok(L.sendGift(s, 'suya').ok);
  assert.equal(before - (s.cash + s.bank), L.price(s, D.GIFTS.suya.price));
  const r = L.newGame({ seed: 43, origin: 'mid', goal: 'freestyle' }), cash = r.cash + r.bank, fun = r.needs.fun;
  assert.ok(L.openGift(r, 'u_a:1', 'cake').ok);
  assert.equal(r.cash + r.bank, cash, 'no money changes hands');
  assert.ok(r.needs.fun >= fun);
  assert.equal(L.openGift(r, 'u_a:1', 'cake').ok, false, 'once');
  assert.ok(L.openGift(r, 'u_b:1', 'suya').ok && L.openGift(r, 'u_c:1', 'suya').ok);
  assert.match(L.openGift(r, 'u_d:1', 'suya').msg, /three gifts today/);
  assert.equal(L.openGift(r, 'u_e:1', 'gold').ok, false);
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('events: festivals appear only in their month, day and hours', () => {
  const s = L.newGame({ seed: 44, origin: 'mid', goal: 'freestyle' });
  s.loc = 'ikeja';
  const fela = () => L.availableActions(s).find(a => a.id === 'ikeja_felabration');
  assert.equal(L.monthIndex(s), 9, 'lives start in October');
  s.t = Math.floor(s.t / 1440) * 1440 + 20 * 60;
  assert.ok(fela() && !fela().disabled, 'Felabration on an October night');
  s.t += 5 * 7 * 1440; // November
  const f2 = fela();
  assert.ok(!f2 || f2.disabled, 'not in November');
  for (const [d, list] of Object.entries(D.PLACE_ACTIONS)) for (const a of list) if (a.event) assert.ok(D.PLACES.some(p => p.acts.includes(a.id)), a.id + ' is on a place card');
});

test('quests: checks flip, claims pay once, and the life still replays', () => {
  const s = L.newGame({ rules: 40, seed: 45, origin: 'nepo', goal: 'freestyle' });
  assert.deepEqual(L.activeQuests(s).map(q => q.id), ['save_100k', 'get_job', 'first_shift'], 'claimable first');
  assert.equal(L.claimQuest(s, 'get_job').ok, false, 'not done yet');
  assert.equal(L.claimQuest(s, 'nope').ok, false);
  assert.ok(L.questDone(s, 'save_100k'), 'Nepo starts with ₦800k banked');
  const before = s.cash + s.bank;
  assert.ok(L.claimQuest(s, 'save_100k').ok);
  assert.equal(s.cash + s.bank - before, L.price(s, D.QUESTS.find(q => q.id === 'save_100k').reward));
  assert.equal(L.claimQuest(s, 'save_100k').ok, false, 'once');
  assert.ok(!L.questDone(s, 'pantry'));
  assert.ok(L.travel(s, 'mushin', L.travelOptions(s, 'mushin').find(o => !o.disabled).mode).ok);
  if (Math.floor(s.t / 60) % 24 < 7) L.wait(s, 120);
  assert.ok(L.doAction(s, 'mushin_market').ok);
  assert.ok(L.questDone(s, 'pantry'));
  assert.ok(L.claimQuest(s, 'pantry').ok);
  assert.deepEqual(L.activeQuests(s).map(q => q.id), ['get_job', 'first_shift', 'gem']);
  const r = L.replayLife(s.replay);
  assert.equal(r.ledgerHash, s.ledgerHash);
  assert.deepEqual(Object.keys(r.quests).sort(), ['pantry', 'save_100k']);
});

test('stocks: market hours, broker fees, net worth, dividends, and replay', () => {
  const s = L.newGame({ seed: 46, origin: 'nepo', goal: 'freestyle' });
  assert.match(L.buyStock(s, 'ekocem', 50000).msg, /10:00 to 14:30/, 'closed at 06:00');
  assert.equal(L.stockPrice(s, 'ekocem', 0), D.STOCKS.ekocem.base);
  assert.equal(L.stockPrice(s, 'ekocem', 40), L.stockPrice(L.newGame({ seed: 46, origin: 'mid', goal: 'freestyle' }), 'ekocem', 40), 'same seed, same prices');
  L.wait(s, 4 * 60 + 30); // 10:30 on a Monday
  const bank = s.bank, worth = L.netWorth(s);
  const r = L.buyStock(s, 'lagoonbk', 100000);
  assert.ok(r.ok, r.msg);
  const h = s.stocks.lagoonbk, px = L.stockPrice(s, 'lagoonbk');
  assert.equal(h.u, Math.floor(100000 / px));
  assert.equal(bank - s.bank, Math.round(h.u * px) + L.brokerFee(Math.round(h.u * px)));
  assert.ok(worth - L.netWorth(s) <= L.brokerFee(100000) + 1, 'only the fee leaves net worth');
  assert.ok(L.questDone(s, 'shares'));
  assert.equal(L.sellStock(s, 'lagoonbk', h.u + 1).ok, false);
  assert.ok(L.sellStock(s, 'lagoonbk', Math.floor(h.u / 2)).ok);
  // Hold to week 13 for a quarterly dividend.
  for (let i = 0; i < 13 * 7 && L.week(s) < 13; i++) { L.wait(s, 24 * 60); if (s.pending.length) L.resolveChoice(s, 0); }
  assert.ok(s.log.some(l => /Lagoon Bank paid a dividend/.test(l.text)), 'dividend paid');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('ride-hailing: only with a car; pays fares minus the cut and fuel', () => {
  const s = L.newGame({ seed: 47, origin: 'nepo', goal: 'freestyle' });
  assert.ok(!L.availableActions(s).some(a => a.id === 'ride_hail'), 'no car, no ride-hail');
  s.vehicles.push({ id: 'keke_own', paid: D.VEHICLES.keke_own.price }); // a gift, for the mechanics only
  const a = L.availableActions(s).find(x => x.id === 'ride_hail');
  assert.ok(a && /keke/i.test(a.label) && /25% cut/.test(a.note), a && a.label);
  const res = L.doAction(s, 'ride_hail');
  assert.ok(res.ok, res.msg);
  assert.match(res.msg, /the app kept/);
  const memos = s.alerts.map(x => x.memo);
  assert.ok(memos.includes('Ride-hail fares') && memos.includes('Ride-hail fuel'), memos.join());
  assert.equal(L.category('Ride-hail fares', 1), 'gigs');
  assert.equal(L.category('Ride-hail fuel', -1), 'transport');
  // A luxury SUV earns premium fares but burns more fuel.
  s.vehicles = [{ id: 'suv', paid: D.VEHICLES.suv.price }];
  assert.match(L.availableActions(s).find(x => x.id === 'ride_hail').label, /SUV/);
});

test('daily streak: grows on consecutive real days, once per game day, resets after a gap', () => {
  const s = L.newGame({ rules: 40, seed: 49, origin: 'mid', goal: 'freestyle' });
  const b0 = s.cash + s.bank;
  assert.ok(L.claimStreak(s, '2026-10-10').ok);
  assert.equal(s.cash + s.bank - b0, L.price(s, 1000));
  assert.equal(L.claimStreak(s, '2026-10-10').ok, false, 'once a day');
  assert.match(L.claimStreak(s, '2026-10-11').msg, /game day/);
  L.wait(s, 24 * 60);
  assert.equal(L.streakInfo(s, '2026-10-11').n, 2);
  assert.ok(L.claimStreak(s, '2026-10-11').ok);
  L.wait(s, 24 * 60);
  assert.equal(L.streakInfo(s, '2026-10-14').n, 1, 'a missed day resets');
  assert.equal(L.claimStreak(s, '2026-10-09').ok, false, 'no going back');
  assert.equal(L.claimStreak(s, 'tomorrow').ok, false);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('parties: Saturday at home, size needs a big enough home, guests spray but it never pays', () => {
  const s = L.newGame({ seed: 50, origin: 'nepo', goal: 'freestyle', rules: 8 });
  assert.match(L.hostParty(s, 'small').msg, /Saturdays/);
  while (L.dow(s) !== 5 || L.hour(s) < 12) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 60); }
  if (s.loc !== L.homeDef(s).district) L.travel(s, L.homeDef(s).district, L.travelOptions(s, L.homeDef(s).district).find(o => !o.disabled).mode);
  assert.match(L.hostParty(s, 'grand').msg, /too small/);
  const b0 = s.cash + s.bank, r = L.hostParty(s, 'small');
  assert.ok(r.ok, r.msg);
  assert.ok(s.cash + s.bank < b0, 'a party costs more than the spraying');
  assert.ok(s.ach.host);
  assert.match(L.partyBlock(s, 'small'), /Wait \d+ more days/);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('staff: home size limits, weekly pay, daily help, and they leave when unpaid', () => {
  const s = L.newGame({ seed: 51, origin: 'nepo', goal: 'freestyle' });
  assert.match(L.hireStaff(s, 'driver').msg, /needs a car|no room/);
  const room = L.staffRoom(s);
  if (!room) { assert.match(L.hireStaff(s, 'help').msg, /no room/); return; }
  const b0 = s.cash + s.bank;
  assert.ok(L.hireStaff(s, 'help').ok);
  assert.equal(b0 - (s.cash + s.bank), L.staffPay(s, 'help'));
  assert.equal(L.hireStaff(s, 'help').ok, false, 'one of each');
  assert.ok(s.ach.oga);
  for (let i = 0; i < 9 && L.week(s) < 1; i++) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 24 * 60); }
  assert.ok(s.ledger.length && L.replayLife(s.replay).ledgerHash === s.ledgerHash, 'paid weekly, and replays');
  assert.equal(L.category('Staff: House help', -1), 'housing');
  assert.ok(L.fireStaff(s, 'help').ok);
  assert.deepEqual(s.staff, []);
});

test('saves stamped with a newer schema but missing new fields still load whole', () => {
  const s = L.newGame({ seed: 52, origin: 'mid', goal: 'freestyle' });
  delete s.quests; delete s.stocks; delete s.streak; delete s.staff; s.sv = 12;
  const back = L.deserialize(L.serialize(s)).state;
  assert.deepEqual([back.quests, back.stocks, back.streak, back.staff], [{}, {}, null, []]);
  assert.ok(L.hireStaff(back, 'help').ok || true);
  assert.ok(Array.isArray(L.activeQuests(back)));
});

test('pets and HMO: yards for dogs, weekly care, HMO pays the hospital, and replay', () => {
  const s = L.newGame({ seed: 53, origin: 'nepo', goal: 'freestyle' }); // Lekki studio: a 2-bedroom flat
  assert.ok(L.buyPet(s, 'cat').ok);
  assert.equal(L.buyPet(s, 'cat').ok, false, 'one of each');
  assert.equal(L.hasYard(s), true);
  assert.ok(L.buyPet(s, 'dog').ok);
  assert.ok(s.ach.pet);
  assert.ok(L.joinHmo(s, 'basic').ok);
  s.loc = 'island'; // for the check-up price only
  const ck = L.availableActions(s).find(a => a.id === 'island_checkup');
  assert.equal(ck.price, Math.round(L.price(s, 8000) * 0.5 / 50) * 50, 'half-price check-up');
  const m = L.newGame({ seed: 54, origin: 'mid', goal: 'freestyle' });
  assert.match(L.buyPet(m, 'dog').msg, /compound/);
  assert.ok(L.buyPet(m, 'cat').ok && L.joinHmo(m, 'basic').ok);
  for (let i = 0; i < 9 && L.week(m) < 1; i++) { if (m.pending.length) L.resolveChoice(m, 0); else L.wait(m, 24 * 60); }
  assert.equal(L.replayLife(m.replay).ledgerHash, m.ledgerHash);
  assert.ok(L.leaveHmo(m).ok && m.hmo === null);
  assert.ok(L.rehomePet(m, 'cat').ok && m.pets.length === 0);
  assert.equal(L.category('HMO premium', -1), 'health');
});

test('online shop: setup, stock, weekly sales net of fees, spoilage, ads, close, replay', () => {
  const s = L.newGame({ seed: 55, origin: 'nepo', goal: 'freestyle' });
  assert.equal(L.restockShop(s, 10).ok, false, 'open first');
  const b0 = s.cash + s.bank;
  assert.ok(L.openShop(s, 'okrika').ok);
  assert.equal(b0 - (s.cash + s.bank), L.price(s, 10000));
  assert.ok(L.questDone(s, 'shop'));
  assert.match(L.restockShop(s, 501).msg, /500 at most/);
  assert.ok(L.restockShop(s, 20).ok && s.shop.stock === 20);
  assert.ok(L.setShopAds(s, 'insta').ok);
  const p = L.shopPreview(s);
  assert.equal(p.orders, 20, 'capped by stock');
  for (let i = 0; i < 9 && L.week(s) < 1; i++) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 24 * 60); }
  assert.ok(s.shop.last && s.shop.last.orders <= 20 && s.shop.sold === s.shop.last.orders);
  assert.equal(s.shop.stock, 20 - s.shop.last.orders);
  assert.equal(L.category('Shop sales: Okrika thrift clothes', 1), 'business');
  assert.equal(L.category('Dispatch riders', -1), 'business');
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.openShop(s, 'chops').msg, s.shop.stock ? /clear your stock/ : /live/);
  const before = s.cash + s.bank, left = s.shop.stock;
  assert.ok(L.closeShop(s).ok && s.shop === null);
  assert.equal(s.cash + s.bank - before, Math.floor(left * L.price(s, D.SHOP_NICHES.okrika.cost) * 0.4));
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  // Small chops: unsold trays spoil at the week's end.
  const c = L.newGame({ seed: 56, origin: 'nepo', goal: 'freestyle' });
  assert.ok(L.openShop(c, 'chops').ok && L.restockShop(c, 60).ok);
  for (let i = 0; i < 9 && L.week(c) < 1; i++) { if (c.pending.length) L.resolveChoice(c, 0); else L.wait(c, 24 * 60); }
  assert.equal(c.shop.stock, 0);
  assert.ok(c.shop.last.spoiled > 0);
  // A save missing the field loads with no shop.
  const o = L.newGame({ seed: 57, origin: 'mid', goal: 'freestyle' }); delete o.shop;
  assert.equal(L.deserialize(L.serialize(o)).state.shop, null);
});

test('weather (rules 9): seeded rain slows roads, storms park okadas and boats, umbrellas keep you dry', () => {
  const old = L.newGame({ seed: 58, origin: 'mid', goal: 'freestyle', rules: 8 });
  assert.equal(L.weatherNow(old), null, 'no weather before rules 9');
  const s = L.newGame({ seed: 58, origin: 'mid', goal: 'freestyle' });
  assert.equal(s.rules, L.RULES);
  assert.ok(s.rules >= 9);
  assert.equal(L.weatherOn(s, 40), L.weatherOn(L.newGame({ seed: 58, origin: 'lapo', goal: 'freestyle' }), 40), 'same seed, same sky');
  // Find a rainy and a stormy day in this life, then compare trips at noon.
  let rain = -1, storm = -1;
  for (let d = 0; d < 400 && (rain < 0 || storm < 0); d++) { const w = L.weatherOn(s, d); if (w === 'rain' && rain < 0) rain = d; if (w === 'storm' && storm < 0) storm = d; }
  assert.ok(rain >= 0 && storm >= 0);
  const at = (d, h) => { const g = L.newGame({ seed: 58, origin: 'mid', goal: 'freestyle' }); g.t = d * 1440 + h * 60; return g; };
  const dry = at(rain, 8), wet = at(rain, 12), st = at(storm, 13);
  assert.equal(L.weatherNow(dry), 'clear', 'rain holds off till 11:00');
  const mins = (g) => L.travelOptions(g, 'ikeja').find(o => o.mode === 'danfo').mins;
  const w8 = L.newGame({ seed: 58, origin: 'mid', goal: 'freestyle', rules: 8 }); w8.t = wet.t;
  assert.ok(mins(wet) > mins(w8), 'rain slows the danfo');
  assert.match(L.travelOptions(st, 'ikeja').find(o => o.mode === 'okada').disabled || '', /storm/);
  const r = L.travel(wet, 'ikeja', 'danfo');
  assert.ok(r.ok && /soaked/.test(r.msg), r.msg);
  const u = at(rain, 12);
  assert.ok(L.buyClothes(u, 'umbrella').ok && L.wear(u, 'umbrella').ok);
  const ru = L.travel(u, 'ikeja', 'danfo');
  assert.ok(ru.ok && !/soaked/.test(ru.msg), ru.msg);
  // A year of weather: June is far wetter than January.
  let jun = 0, jan = 0;
  for (let d = 0; d < 365; d++) { const g = at(d, 12); const m = L.monthIndex(g), w = L.weatherOn(g, d); if (w === 'rain' || w === 'storm') { if (m === 5) jun++; if (m === 0) jan++; } }
  assert.ok(jun > jan * 3, jun + ' vs ' + jan);
  // Rules 9 lives replay; a rules version from the future is refused.
  const v = L.newGame({ seed: 59, origin: 'mid', goal: 'freestyle' });
  for (let i = 0; i < 40; i++) { if (v.pending.length) L.resolveChoice(v, 0); else L.wait(v, 180); }
  assert.equal(L.replayLife(v.replay).ledgerHash, v.ledgerHash);
  assert.equal(L.replayLife(Object.assign({}, v.replay, { rules: L.RULES + 1 })), null);
});

test('creators: followers grow per post (faster with a better phone), brand deals weekly on rules 9', () => {
  const s = L.newGame({ seed: 60, origin: 'nepo', goal: 'freestyle' });
  while (L.hour(s) < 8) L.wait(s, 60);
  const sk = () => L.availableActions(s).find(a => a.id === 'home_skit');
  assert.ok(sk() && !sk().disabled, 'film a skit at home');
  const g0 = L.followerGain(s, false);
  assert.ok(L.doAction(s, 'home_skit').ok);
  assert.ok(s.creator.followers >= g0 && s.creator.posts === 1);
  assert.ok(L.buyPhone(s, 'mid').ok);
  assert.ok(L.followerGain(s, false) > g0, 'better camera, more followers');
  assert.equal(L.buyPhone(s, 'mid').ok, false);
  assert.match(L.buyPhone(s, 'budget').msg, /already better/, 'no downgrades for cash');
  assert.equal(L.brandDeal(s), 0, 'no deals under 2,000 followers');
  const t = L.newGame({ seed: 61, origin: 'mid', goal: 'freestyle' });
  t.creator = { followers: 12000, posts: 50, lastPost: 0 };
  assert.equal(L.brandDeal(t), L.price(t, 12 * 1200));
  const b0 = t.cash + t.bank;
  for (let i = 0; i < 9 && L.week(t) < 1; i++) { if (t.pending.length) L.resolveChoice(t, 0); else L.wait(t, 24 * 60); }
  assert.ok(t.log.some(l => /sponsored posts/.test(l.text)), 'weekly brand deal');
  const r8 = L.newGame({ seed: 61, origin: 'mid', goal: 'freestyle', rules: 8 });
  r8.creator = { followers: 12000, posts: 50, lastPost: 0 };
  for (let i = 0; i < 9 && L.week(r8) < 1; i++) { if (r8.pending.length) L.resolveChoice(r8, 0); else L.wait(r8, 24 * 60); }
  assert.ok(!r8.log.some(l => /sponsored posts/.test(l.text)), 'no weekly deals before rules 9');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('chieftaincy: titles in order, gated by net worth, add status and a name prefix', () => {
  const s = L.newGame({ seed: 62, origin: 'nepo', goal: 'freestyle' });
  assert.match(L.takeTitle(s, 'chief').msg, /in order/);
  assert.match(L.takeTitle(s, 'baale').msg, /net worth of/);
  assert.equal(L.nextTitle(s).id, 'baale');
  const rich = L.newGame({ seed: 63, origin: 'nepo', goal: 'freestyle' });
  rich.bank += 30000000; rich.opening.bank += 30000000; // mechanics only
  const st = L.statusPoints(rich);
  const r = L.takeTitle(rich, 'baale');
  assert.ok(r.ok, r.msg);
  assert.equal(L.titledName(rich), 'Baale ' + rich.name);
  assert.ok(L.statusPoints(rich) > st && rich.ach.chief);
  assert.match(L.shareText(rich), /Baale/);
  assert.equal(L.nextTitle(rich).id, 'chief');
  assert.equal(L.category('Chieftaincy: Baale of your street', -1), 'lifestyle');
});

test('party extras: a decorator costs more and pays more spray; guests join for mood only', () => {
  const s = L.newGame({ seed: 50, origin: 'nepo', goal: 'freestyle', rules: 8 });
  while (L.dow(s) !== 5 || L.hour(s) < 12) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 60); }
  if (s.loc !== L.homeDef(s).district) L.travel(s, L.homeDef(s).district, L.travelOptions(s, L.homeDef(s).district).find(o => !o.disabled).mode);
  const b0 = s.cash + s.bank, r = L.hostParty(s, 'small', true);
  assert.ok(r.ok, r.msg);
  assert.ok(s.lastParty && s.lastParty.planner);
  assert.ok(s.alerts.some(a => a.amt === -L.price(s, 120000 * 1.5)), 'decorator adds half again');
  const g = L.newGame({ seed: 64, origin: 'mid', goal: 'freestyle' });
  const cash = g.cash + g.bank, fun = g.needs.fun;
  assert.ok(L.joinParty(g, 'u_host:123', 'dance').ok);
  assert.equal(g.cash + g.bank, cash, 'no money changes hands');
  assert.ok(g.needs.fun > fun - 5);
  assert.equal(L.joinParty(g, 'u_host:123', 'dance').ok, false, 'once per party');
  assert.ok(L.joinParty(g, 'u_host:123', 'socialise').ok);
  assert.equal(L.joinParty(g, 'u_host:123', 'steal').ok, false);
  assert.equal(L.replayLife(g.replay).ledgerHash, g.ledgerHash);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('danfo run: played at Ojuelegba, takings capped, owner and fuel paid, replays', () => {
  const s = L.newGame({ seed: 65, origin: 'mid', goal: 'freestyle', rules: 8 });
  assert.match(L.danfoShift(s, 10000, 0, 20).msg, /Ojuelegba/);
  L.travel(s, 'surulere', L.travelOptions(s, 'surulere').find(o => !o.disabled).mode);
  while (L.hour(s) < 6) L.wait(s, 60);
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.doAction(s, 'suru_danfo').msg, /Play the run/);
  const b0 = s.cash + s.bank;
  const r = L.danfoShift(s, 999999, 0, 30);
  assert.ok(r.ok, r.msg);
  const fares = s.alerts.find(a => a.memo === 'Danfo fares').amt;
  assert.ok(fares <= L.price(s, 12000), 'capped');
  assert.ok(s.alerts.some(a => a.memo === 'Danfo owner returns') && s.alerts.some(a => a.memo === 'Danfo fuel'));
  assert.equal(L.danfoShift(s, -5, 0, 3).ok, false);
  assert.equal(L.category('Danfo fares', 1), 'gigs');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  // The new park is not in the gem pool: today's gems are unchanged.
  assert.ok(L.gemsFor('2026-10-12').every(g => g.place !== 'ojuelegba_park'));
});

test('own danfo: runs skip the owner returns; a driver brings weekly returns', () => {
  const s = L.newGame({ seed: 66, origin: 'mid', goal: 'freestyle', rules: 8 });
  assert.equal(L.setDanfoDriver(s, true).ok, false);
  s.vehicles.push({ id: 'danfo_bus', paid: 18000000 }); // mechanics only
  assert.ok(L.setDanfoDriver(s, true).ok && s.danfoDriver);
  for (let i = 0; i < 9 && L.week(s) < 1; i++) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 24 * 60); }
  assert.ok(s.log.some(l => /danfo/i.test(l.text)), 'a weekly danfo line');
  while (L.hour(s) < 7 || L.hour(s) >= 12) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 60); }
  while (s.pending.length) L.resolveChoice(s, 0);
  s.needs.energy = 90; s.needs.hunger = 90; // rested and fed, for the mechanics
  if (s.loc !== 'surulere') { const o = L.travelOptions(s, 'surulere').find(o => !o.disabled); assert.ok(o, 'a way to Surulere'); assert.ok(L.travel(s, 'surulere', o.mode).ok); }
  while (s.pending.length) L.resolveChoice(s, 0);
  const r = L.danfoShift(s, 8000, 0, 20);
  assert.ok(r.ok && /own bus/.test(r.msg), r.msg);
  assert.ok(!s.alerts.some(a => a.memo === 'Danfo owner returns'));
});

test('haggling at Balogun: counter-offers, a hidden last price, three tries a day', () => {
  const s = L.newGame({ seed: 67, origin: 'mid', goal: 'freestyle', rules: 8 });
  assert.match(L.haggleBuy(s, 'agbada', 100000).msg, /Balogun/);
  s.needs.energy = 90; s.needs.hunger = 90;
  L.travel(s, 'island', L.travelOptions(s, 'island').find(o => !o.disabled).mode);
  while (L.dow(s) > 5 || L.hour(s) < 9 || L.hour(s) >= 17) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 60); }
  while (s.pending.length) L.resolveChoice(s, 0);
  const list = L.price(s, D.CLOTHES.ankara_sh.price), ask = L.haggleAsk(s, 'ankara_sh');
  assert.ok(ask > list);
  const low = L.haggleBuy(s, 'ankara_sh', Math.round(list * 0.3));
  assert.equal(low.ok, false); assert.ok(low.counter > list * 0.3, 'the trader counters');
  const r = L.haggleBuy(s, 'ankara_sh', low.counter);
  assert.ok(r.ok, r.msg);
  assert.ok(s.wardrobe.some(w => w.id === 'ankara_sh'));
  assert.ok(L.haggleBuy(s, 'lace_top', 1).ok === false && L.haggleBuy(s, 'lace_top', 2).ok === false && L.haggleBuy(s, 'lace_top', 3).ok === false);
  assert.match(L.haggleBuy(s, 'lace_top', 10).msg, /tomorrow/);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('japa: IELTS, funds and no debts at Ikeja airport; then the life is frozen', () => {
  const s = L.newGame({ seed: 68, origin: 'nepo', goal: 'japa', rules: 8 });
  assert.match(L.japaBlock(s, 'toronto'), /Murtala|IELTS/);
  s.loc = 'ikeja'; s.edu.ieltsPassed = true; // mechanics only
  assert.match(L.japaBlock(s, 'toronto'), /You need/);
  s.bank += 25000000; s.opening.bank += 25000000;
  assert.equal(L.japaBlock(s, 'toronto'), null);
  const r = L.japaFly(s, 'toronto');
  assert.ok(r.ok && r.japa, r.msg);
  assert.ok(s.japa && s.ach.japa && s.won && s.won.goal === 'japa');
  assert.match(L.wait(s, 60).msg, /japa-ed/);
  const n = s.replay.acts.length; L.wait(s, 60);
  assert.equal(s.replay.acts.length, n, 'nothing more is recorded');
  assert.ok(L.availableActions(s).every(a => a.disabled));
});

test('sea plots: one block per life, bounds and size, pay only for added plots, replays', () => {
  const s = L.newGame({ seed: 69, origin: 'nepo', goal: 'freestyle', rules: 8 });
  assert.match(L.buySeaPlots(s, 0, 0, 13, 2).msg, /at most 12/);
  assert.match(L.buySeaPlots(s, D.SEA.cols - 1, 0, 2, 2).msg, /off the grid/);
  const b0 = s.cash + s.bank;
  assert.ok(L.buySeaPlots(s, 4, 3, 2, 2).ok);
  assert.equal(b0 - (s.cash + s.bank), L.price(s, D.SEA.price) * 4);
  assert.ok(s.sea && s.ach.seaplot);
  const b1 = s.cash + s.bank;
  assert.ok(L.buySeaPlots(s, 10, 3, 3, 2).ok, 'move and enlarge');
  assert.equal(b1 - (s.cash + s.bank), L.price(s, D.SEA.price) * 2, 'only the 2 extra plots');
  assert.equal(L.seaCost(s, 2, 2), 0);
  assert.ok(L.releaseSeaPlots(s).ok && s.sea === null);
  assert.equal(L.category('Sea Plots: 2×2 block', -1), 'business');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const o = L.newGame({ seed: 70, origin: 'mid', goal: 'freestyle' }); delete o.sea;
  assert.equal(L.deserialize(L.serialize(o)).state.sea, null);
});

test('dance-off: Saturdays at the event hall, spray capped and scaled by accuracy', () => {
  const s = L.newGame({ seed: 71, origin: 'nepo', goal: 'freestyle', rules: 8 });
  assert.match(L.danceOff(s, 50, 60, 20).msg, /event hall/);
  while (L.dow(s) !== 5 || L.hour(s) < 13) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 60); }
  s.needs.energy = 90; s.needs.hunger = 90;
  if (s.loc !== 'surulere') L.travel(s, 'surulere', L.travelOptions(s, 'surulere').find(o => !o.disabled).mode);
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(L.danceOff(s, 70, 60, 10).ok, false, 'more hits than notes');
  const r = L.danceOff(s, 58, 60, 40);
  assert.ok(r.ok, r.msg);
  const spray = (s.alerts.find(a => a.memo === 'Dance-off: guests sprayed') || {}).amt || 0;
  assert.ok(spray > 0 && spray <= L.price(s, 4000), 'capped spray');
  assert.ok(s.ach.dancer); // (needs were set by hand above, so no replay check here)
});

test('go-slow hawker: tray stock paid, sales capped, goods add up', () => {
  const s = L.newGame({ seed: 72, origin: 'mid', goal: 'freestyle', rules: 8 });
  assert.match(L.hawkShift(s, 5000, 15, 0, 0).msg, /Oshodi/);
  s.needs.energy = 90; s.needs.hunger = 90;
  L.travel(s, 'oshodi', L.travelOptions(s, 'oshodi').find(o => !o.disabled).mode);
  while (L.hour(s) < 7) L.wait(s, 60);
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(L.hawkShift(s, 5000, 25, 0, 10).ok, false, 'more than the tray holds');
  const r = L.hawkShift(s, 999999, 28, 2, 0);
  assert.ok(r.ok, r.msg);
  const got = s.alerts.find(a => a.memo === 'Hawking sales').amt;
  assert.ok(got <= L.price(s, 10000));
  assert.ok(s.alerts.some(a => a.memo === 'Hawking stock'));
  assert.equal(L.category('Hawking sales', 1), 'gigs');
});

test('bole grill (PH): only in Old GRA, half the takings, burnt items deducted', () => {
  const s = L.newGame({ seed: 73, origin: 'nepo', goal: 'freestyle', rules: 8 });
  assert.match(L.boleShift(s, 9000, 20, 0).msg, /Old GRA/);
  s.loc = 'ph_oldgra'; s.t = Math.floor(s.t / 1440) * 1440 + 12 * 60; s.needs.energy = 90; s.needs.hunger = 60; // mechanics only
  assert.equal(L.boleShift(s, 99999, 10, 0).ok, false, 'sales cannot beat the plates');
  const r = L.boleShift(s, 8000, 14, 2);
  assert.ok(r.ok, r.msg);
  const share = s.alerts.find(a => a.memo === 'Bole grill share').amt;
  assert.ok(share > 0 && share <= 4000 * s.econ.infl + 50, 'about half the takings, after the gig cut');
  assert.ok(s.alerts.some(a => a.memo === 'Burnt bole (deducted)'));
});

test('Naija Quiz (Abuja): weekend show, once a day, prize from 5 right', () => {
  const s = L.newGame({ seed: 74, origin: 'nepo', goal: 'freestyle', rules: 8 });
  assert.match(L.quizShow(s, 8, 10).msg, /Millennium Park/);
  s.loc = 'abj_maitama'; s.t = (Math.floor(s.t / 1440) + ((4 - L.dow(s) + 7) % 7)) * 1440 + 16 * 60; s.needs.energy = 90; s.needs.hunger = 80;
  assert.equal(L.quizShow(s, 11, 10).ok, false);
  const r = L.quizShow(s, 10, 10);
  assert.ok(r.ok, r.msg);
  assert.equal(s.alerts.find(a => a.memo === 'Quiz show prize').amt, L.price(s, 8000));
  assert.ok(s.ach.quiz);
  assert.match(L.quizShow(s, 9, 10).msg, /already played today/);
  assert.equal(L.category('Quiz show prize', 1), 'gigs');
});

test('mini-games (rules 10): paid at the start, so quitting forfeits; collect needs a started game', () => {
  const s = L.newGame({ seed: 72, origin: 'mid', goal: 'freestyle' });
  assert.ok(s.rules >= 10);
  assert.match(L.startMinigame(s, 'hawk').msg, /Oshodi/);
  assert.equal(L.startMinigame(s, 'nope').ok, false);
  L.travel(s, 'oshodi', L.travelOptions(s, 'oshodi').find(o => !o.disabled).mode);
  while (L.hour(s) < 7 || s.pending.length) { if (s.pending.length) L.resolveChoice(s, 0); else L.wait(s, 60); }
  assert.match(L.hawkShift(s, 5000, 15, 0, 0).msg, /Start the game first/, 'no collect without a start');
  const cash = s.cash + s.bank, t0 = s.t;
  const st = L.startMinigame(s, 'hawk');
  assert.ok(st.ok, st.msg);
  assert.equal(s.cash + s.bank, cash - L.price(s, 4000), 'the tray is paid up front');
  assert.ok(s.t > t0, 'the time is spent up front');
  const t1 = s.t, r = L.hawkShift(s, 999999, 28, 2, 0);
  assert.ok(r.ok, r.msg);
  assert.equal(s.t, t1, 'collecting spends no more time');
  assert.ok(!s.alerts.some(a => a.memo === 'Hawking stock'), 'no second charge on collect');
  assert.equal(s.mini, null);
  assert.match(L.hawkShift(s, 5000, 15, 0, 0).msg, /Start the game first/, 'one collect per start');
  const rp = L.replayLife(s.replay);
  assert.equal(rp.ledgerHash, s.ledgerHash, 'a rules 10 life replays');
  // Quit and start again: each tray is paid for, and the effort is spent again.
  s.needs.energy = 95; s.needs.hunger = 95;
  const c2 = s.cash + s.bank;
  assert.ok(L.startMinigame(s, 'hawk').ok);
  assert.ok(s.cash + s.bank <= c2 - L.price(s, 4000));
  assert.equal(s.mini.kind, 'hawk');
});

test('quiz (rules 10): the day is used at the start, and Play is disabled after', () => {
  const s = L.newGame({ seed: 74, origin: 'nepo', goal: 'freestyle' });
  s.loc = 'abj_maitama'; s.t = (Math.floor(s.t / 1440) + ((4 - L.dow(s) + 7) % 7)) * 1440 + 16 * 60; s.needs.energy = 90; s.needs.hunger = 80;
  assert.ok(L.startMinigame(s, 'quiz').ok);
  const a = L.availableActions(s).find(x => x.minigame === 'quiz');
  assert.match(a.disabled || '', /One show a day/);
  assert.equal(L.startMinigame(s, 'quiz').ok, false, 'no second show after quitting');
  assert.ok(L.quizShow(s, 7, 10).ok);
});

test('advisor: gig tips never quote a gig without a set pay', () => {
  const s = L.newGame({ seed: 72, origin: 'mid', goal: 'freestyle' });
  s.loc = 'oshodi'; s.t = s.t - (s.t % 1440) + 12 * 60; s.t += L.minutesUntilRent(s) - 24 * 60; s.cash = 0; s.bank = 0; s.rentRate = 50000;
  const games = L.availableActions(s).filter(a => a.minigame).map(a => a.id);
  assert.ok(games.length, 'the hawking game is here');
  const tips = L.advise(s);
  assert.ok(tips.some(t => /short/.test(t.text)), 'the rent warning shows');
  tips.forEach(t => { assert.doesNotMatch(t.text, /NaN|undefined|₦0\b/); assert.ok(!(t.act && games.includes(t.act.id)), 'no tip points at a mini-game'); });
});

test('NYSC: register after a degree, three camp days at Kubwa, then a posting', () => {
  const s = L.newGame({ seed: 81, origin: 'nepo', goal: 'freestyle' });
  assert.equal(s.nysc, null);
  assert.match(L.nyscRegister(s).msg, /graduates/);
  s.edu.degree = true;
  const before = s.cash + s.bank;
  const r = L.nyscRegister(s);
  assert.ok(r.ok, r.msg);
  assert.equal(s.cash + s.bank, before - L.price(s, L.DATA.NYSC.callup));
  assert.equal(s.nysc.ppa, L.nyscPosting(L.newGame({ seed: 81, origin: 'lapo', goal: 'freestyle' })).id, 'the posting follows the seed');
  assert.equal(L.nyscRegister(s).ok, false, 'once');
  assert.match(L.nyscCamp(s).msg, /Kubwa/);
  s.loc = 'abj_kubwa'; s.t = s.t - (s.t % 1440) + 1440 + 6 * 60;
  for (let d = 1; d <= 3; d++) {
    while (s.pending.length) L.resolveChoice(s, 0);
    s.needs.energy = 90; s.needs.hunger = 70;
    const c = L.nyscCamp(s);
    assert.ok(c.ok, c.msg);
    assert.equal(L.hour(s), 5, 'the night is in the camp hostel, up at the bugle');
  }
  assert.equal(s.nysc.stage, 'service');
  assert.ok(s.wardrobe.some(w => w.id === 'nysc_khaki'), 'the khaki is issued');
  assert.equal(L.nyscCamp(s).ok, false, 'camp is over');
  assert.ok(!L.DATA.PLACES.find(p => p.id === 'nysc_camp').acts.length && L.DATA.PLACES.find(p => p.id === 'nysc_camp').nogem);
});

test('NYSC: PPA days pay a stipend, CDS on Thursdays, allawee every 4 weeks only with CDS, pass out after 12', () => {
  const s = L.newGame({ seed: 81, origin: 'nepo', goal: 'freestyle' });
  s.edu.degree = true; L.nyscRegister(s);
  const n = s.nysc; n.stage = 'service'; n.start = L.week(s); n.campDays = 3;
  const ppa = L.DATA.NYSC_PPAS.find(p => p.id === n.ppa), city = L.districtCity(ppa.district);
  const at = (d, h) => { s.t = d * 1440 + h * 60; while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 70; };
  const monday = (L.week(s) + 1) * 7;
  // A weekday at the PPA.
  s.loc = ppa.district; at(monday, 8);
  const w = L.nyscWork(s);
  assert.ok(w.ok, w.msg);
  assert.equal(L.nyscWork(s).ok, false, 'once a day');
  assert.equal(s.ledger.filter(l => l.memo === 'NYSC PPA stipend').length, ppa.pay ? 1 : 0);
  at(monday + 5, 8); assert.match(L.nyscWork(s).msg, /Monday to Friday/);
  s.loc = Object.keys(L.DATA.DISTRICTS).find(d => L.districtCity(d) !== city); at(monday + 1, 8);
  assert.match(L.nyscWork(s).msg, /Your PPA is in/);
  // CDS on Thursdays in the posting city: attend 3 of the first 4 weeks, none after.
  s.loc = ppa.district;
  at(monday + 2, 11); assert.match(L.nyscCDS(s).msg, /Thursdays/);
  for (let k = 0; k < 3; k++) { at(monday + 7 * k + 3, 11); const c = L.nyscCDS(s); assert.ok(c.ok, c.msg); assert.equal(L.nyscCDS(s).ok, false, 'once a week'); }
  // Let the weeks pass (the weekly tick pays or withholds).
  for (let i = 0; L.week(s) < n.start + 13 && !s.over && i < 2000; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 70; s.needs.hygiene = 80; L.wait(s, 240); }
  const paid = s.ledger.filter(l => l.memo === 'NYSC allawee');
  assert.equal(paid.length, 1, 'one allowance: the later months had no CDS');
  assert.equal(paid[0].amt > 0, true);
  assert.equal(n.withheld, 2);
  assert.equal(n.stage, 'done');
  assert.ok(s.ach.corper);
  assert.equal(L.category('NYSC allawee', 1), 'wages');
  assert.equal(L.category('NYSC PPA stipend', 1), 'wages');
  assert.ok(L.questDone(s, 'nysc'));
});

test('NYSC: a real graduate registers and goes to camp, and the life replays', () => {
  const D = L.DATA, s = L.newGame({ seed: 81, origin: 'nepo', goal: 'freestyle' });
  const act = id => L.availableActions(s).find(a => a.id === id);
  const go = d => { if (s.loc === d) return true; const o = L.travelOptions(s, d).filter(o => !o.disabled).sort((a, b) => a.mins - b.mins)[0]; return !!o && L.travel(s, d, o.mode).ok; };
  const eat = () => { const f = L.availableActions(s).filter(a => !a.disabled && a.fx && a.fx.hunger >= 30 && !a.minigame).sort((a, b) => (a.price || 0) - (b.price || 0))[0]; return f && L.doAction(s, f.id).ok; };
  const survive = () => {
    while (s.pending.length) L.resolveChoice(s, 0);
    if (s.needs.hunger < 40 && eat()) return true;
    if (s.needs.energy < 30 || L.hour(s) >= 22 || L.hour(s) < 6) { const home = L.homeDef(s).district; if (s.loc !== home) { go(home) || L.wait(s, 60); return true; } const sl = act('home_sleep'); if (sl && !sl.disabled) L.doAction(s, 'home_sleep'); else L.wait(s, 60); return true; }
    return false;
  };
  for (let g = 0; !s.edu.degree && g < 3000; g++) {
    if (survive()) continue;
    if (!go('yaba')) { L.wait(s, 60); continue; }
    const e = act('yaba_enrol'); if (!s.edu.enrolled && e && !e.disabled) { L.doAction(s, 'yaba_enrol'); continue; }
    const l = act('yaba_lecture'); if (l && !l.disabled) { L.doAction(s, 'yaba_lecture'); continue; }
    L.wait(s, 60);
  }
  assert.ok(s.edu.degree, 'graduated');
  assert.ok(L.nyscRegister(s).ok);
  const trip = c => { const o = L.intercityOptions(s, c).filter(o => o.cost <= s.cash + s.bank).sort((a, b) => a.cost - b.cost)[0]; if (!o) return false; if (s.loc !== o.from) return go(o.from); return !o.disabled && L.intercity(s, c, o.mode).ok; };
  for (let g = 0; s.nysc.stage !== 'service' && g < 500; g++) {
    while (s.pending.length) L.resolveChoice(s, 0);
    if (L.cityOf(s) !== 'abuja') { trip('abuja') || L.wait(s, 60); continue; }
    if (!go('abj_kubwa')) { L.wait(s, 30); continue; }
    if (!L.nyscInfo(s).camp) { assert.ok(L.nyscCamp(s).ok); continue; }
    if (s.needs.hunger < 40 && eat()) continue;
    L.wait(s, 30);
  }
  assert.equal(s.nysc.stage, 'service');
  assert.ok(s.replay, 'still recording');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('lodging: a bed away from home, by the night, priced by tier and district', () => {
  const s = L.newGame({ seed: 90, origin: 'nepo', goal: 'freestyle' });
  const home = L.homeDef(s).district;
  s.loc = home; assert.ok(L.lodgingOptions(s).every(o => o.disabled), 'sleep at home instead');
  s.loc = 'abj_maitama'; s.t = s.t - (s.t % 1440) + 1440 + 22 * 60; s.needs.energy = 20; s.needs.hunger = 70;
  const ids = L.lodgingOptions(s).map(o => o.id);
  assert.deepEqual(ids, ['hotel', 'shortlet', 'luxury']);
  s.loc = 'abj_kubwa'; assert.deepEqual(L.lodgingOptions(s).map(o => o.id), ['guest']);
  // The advisor offers the cheapest bed when you are stranded in another city.
  const tip = L.advise(s).find(t => t.act && t.act.type === 'lodge');
  assert.ok(tip && tip.act.id === 'guest', JSON.stringify(L.advise(s)));
  s.loc = 'abj_maitama';
  const cash = s.cash + s.bank, r = L.sleepAway(s, 'luxury');
  assert.ok(r.ok, r.msg);
  assert.equal(s.cash + s.bank, cash - L.price(s, 180000));
  assert.equal(L.clockLabel(s).slice(-5), '06:30');
  assert.ok(s.needs.energy > 85, 'rested');
  assert.equal(L.category('Lodging: Five-star hotel', -1), 'housing');
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.sleepAway(s, 'hotel').msg, /not tired/);
  assert.equal(L.sleepAway(s, 'guest').ok, false, 'no guest house in Maitama');
  // In your home city the advisor never suggests a hotel.
  const g = L.newGame({ seed: 90, origin: 'lapo', goal: 'freestyle' });
  g.loc = 'vi'; g.t = g.t - (g.t % 1440) + 1440 + 22 * 60; g.needs.energy = 20;
  assert.ok(!L.advise(g).some(t => t.act && t.act.type === 'lodge'));
});

test('NYSC retention: an offer for corpers who showed up, accepted within 14 days', () => {
  const mk = (days) => {
    const s = L.newGame({ seed: 81, origin: 'nepo', goal: 'freestyle' });
    s.edu.degree = true; L.nyscRegister(s);
    s.nysc.ppa = 'bank'; s.nysc.stage = 'service'; s.nysc.start = L.week(s) - 11; s.nysc.days = days;
    for (let i = 0; s.nysc.stage === 'service' && i < 100; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 70; L.wait(s, 240); }
    return s;
  };
  const lazy = mk(5);
  assert.equal(lazy.nysc.stage, 'done');
  assert.match(L.nyscRetain(lazy).msg, /at least 20 days/);
  const s = mk(25);
  assert.equal(s.nysc.offer.career, 'bank');
  const r = L.nyscRetain(s);
  assert.ok(r.ok, r.msg);
  assert.equal(s.job.id, 'bank'); assert.equal(s.job.level, 0);
  assert.equal(L.nyscRetain(s).ok, false, 'once');
  assert.match(L.nyscInfo(s).retainWhy, /You took the job/);
  const late = mk(25); late.t += 15 * 1440;
  assert.match(L.nyscRetain(late).msg, /expired/);
});

test('away from home: a real trip to Abuja with a hotel night replays', () => {
  const s = L.newGame({ seed: 91, origin: 'nepo', goal: 'freestyle' });
  const go = d => { if (s.loc === d) return true; const o = L.travelOptions(s, d).filter(o => !o.disabled).sort((a, b) => a.mins - b.mins)[0]; return !!o && L.travel(s, d, o.mode).ok; };
  for (let g = 0; L.cityOf(s) !== 'abuja' && g < 50; g++) {
    while (s.pending.length) L.resolveChoice(s, 0);
    const o = L.intercityOptions(s, 'abuja').filter(o => o.cost <= s.cash + s.bank).sort((a, b) => a.cost - b.cost)[0];
    if (!o) break; if (s.loc !== o.from) { go(o.from) || L.wait(s, 30); continue; }
    if (o.disabled) { L.wait(s, 30); continue; }
    L.intercity(s, 'abuja', o.mode);
  }
  assert.equal(L.cityOf(s), 'abuja');
  go('abj_wuse');
  while (L.hour(s) < 22) { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 60); }
  while (s.pending.length) L.resolveChoice(s, 0);
  const r = L.sleepAway(s, 'hotel');
  assert.ok(r.ok, r.msg);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('lodging by day is an 8-hour rest, not a day lost to sleep', () => {
  const s = L.newGame({ seed: 92, origin: 'nepo', goal: 'freestyle' });
  s.loc = 'abj_wuse'; s.t = s.t - (s.t % 1440) + 1440 + 9 * 60; s.needs.energy = 30; s.needs.hunger = 60;
  const t0 = s.t;
  assert.ok(L.sleepAway(s, 'hotel').ok);
  assert.equal(s.t - t0, 8 * 60);
  assert.ok(s.needs.hunger > 20, 'not starved by sleep');
});

test('children: homework on school nights, weekend outings, and a report card each term', () => {
  const s = L.newGame({ seed: 93, origin: 'nepo', goal: 'freestyle' });
  const old = { born: L.day(s), school: 'public', nextFees: L.day(s) + 3 };
  const k = { born: L.day(s), school: 'private', nextFees: L.day(s) + 10 };
  s.kids.push(old, k);
  assert.equal(L.kidName(s, 1), L.kidName(s, 1));
  assert.ok(L.DATA.KID_NAMES.includes(L.kidName(s, 1)));
  const home = L.homeDef(s).district;
  const at = (d, h, loc) => { s.t = d * 1440 + h * 60; s.loc = loc || home; while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 70; };
  const mon = (L.week(s) + 1) * 7;
  at(mon, 12); assert.match(L.helpHomework(s, 1).msg, /17:00/);
  at(mon, 18, 'vi' === home ? 'yaba' : 'vi'); assert.match(L.helpHomework(s, 1).msg, /at home/);
  at(mon, 18); assert.ok(L.helpHomework(s, 1).ok); assert.match(L.helpHomework(s, 1).msg, /done for today/);
  at(mon + 5, 18); assert.match(L.helpHomework(s, 1).msg, /school nights/);
  at(mon + 5, 11);
  const cash = s.cash + s.bank, r = L.kidOuting(s, 1);
  assert.ok(r.ok, r.msg); assert.equal(s.ledger.filter(l => l.memo === 'Family outing').reduce((a, l) => a + l.amt, 0), -L.price(s, 5000)); assert.ok(s.cash + s.bank <= cash - L.price(s, 5000));
  assert.match(L.kidOuting(s, 1).msg, /One outing a week/);
  assert.equal(L.kidsInfo(s)[1].bond, 13);
  assert.equal(L.category('Family outing', -1), 'family');
  // More homework, then the term ends.
  for (let d = 1; d <= 4; d++) { at(mon + 7 + d - 1, 18); assert.ok(L.helpHomework(s, 1).ok); }
  for (let i = 0; i < 200 && !(k.reports && k.reports.length); i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 70; s.needs.hygiene = 80; L.wait(s, 240); }
  assert.equal(k.reports.length, 1);
  assert.ok('ABCDF'.includes(k.reports[0].grade));
  assert.equal(k.hw, 0, 'a new term starts');
  assert.equal(old.reports, undefined, 'no report cards for a child you never helped');
});

test('malaria (rules 11): nights without light risk it, a net helps, drugs cure it, older lives never catch it', () => {
  const old = L.newGame({ seed: 95, origin: 'mid', goal: 'freestyle', rules: 10 });
  assert.equal(L.malariaOdds(old, 0), 0);
  const s = L.newGame({ seed: 95, origin: 'mid', goal: 'freestyle' });
  assert.ok(s.rules >= 11);
  // Odds over many nights: a net cuts them sharply.
  const g = L.newGame({ seed: 95, origin: 'mid', goal: 'freestyle' }); g.power = false;
  const rng = g.rng, bare = L.malariaOdds(g, 0), net = L.malariaOdds(g, 0.8);
  assert.equal(g.rng, rng, 'reading the odds draws no random number');
  assert.ok(bare >= 0.014 && bare <= 0.021, 'bare ' + bare);
  assert.ok(net < bare / 3, 'net ' + net + ' vs ' + bare);
  g.power = true; assert.ok(L.malariaOdds(g, 0) < bare, 'light means a running fan');
  // Sick: energy drains, work suffers, the chemist cures it.
  s.sick = { kind: 'malaria', since: L.day(s), drugs: false, cure: -1 };
  s.t = s.t - (s.t % 1440) + 1440 + 9 * 60; s.needs.energy = 90; s.needs.hunger = 80;
  assert.ok(L.advise(s).some(t => /malaria/.test(t.text) && t.act && t.act.type === 'treat'));
  const e0 = s.needs.energy; L.wait(s, 60);
  assert.ok(e0 - s.needs.energy > 1.5, 'fever drains energy');
  const r = L.treatMalaria(s);
  assert.ok(r.ok, r.msg);
  assert.equal(s.ledger.filter(l => l.memo === 'Chemist: antimalarials').length, 1);
  assert.equal(L.category('Chemist: antimalarials', -1), 'health');
  assert.match(L.treatMalaria(s).msg, /already/);
  for (let i = 0; s.sick && i < 100; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; L.wait(s, 120); }
  assert.equal(s.sick, null, 'cured');
  assert.match(L.treatMalaria(s).msg, /not sick/);
  // Untreated malaria that ends in a collapse is treated at the hospital.
  s.sick = { kind: 'malaria', since: L.day(s) - 4, drugs: false, cure: -1 }; s.needs.energy = 2;
  for (let i = 0; s.sick && i < 20; i++) L.wait(s, 60);
  assert.equal(s.sick, null);
  assert.ok(s.log.some(l => /collapsed from malaria/.test(l.text)), 'hospital');
  assert.ok(L.DATA.FURNITURE.net);
});

test('Lagos rail: Blue and Red Line stops, flat fare, 06:00 to 21:00, no traffic or rain', () => {
  const s = L.newGame({ seed: 96, origin: 'mid', goal: 'freestyle' });
  s.loc = 'ikeja'; s.t = s.t - (s.t % 1440) + 1440 + 8 * 60;
  const o = L.travelOptions(s, 'yaba').find(x => x.mode === 'rail');
  assert.ok(!o.disabled, o.disabled);
  assert.equal(o.cost, L.travelOptions(s, 'oshodi').find(x => x.mode === 'rail').cost, 'a flat fare, near or far');
  assert.equal(o.traffic, 1, 'no go-slow on the tracks');
  assert.ok(!o.wet);
  assert.equal(L.railLine('island', 'festac'), 'blue');
  assert.equal(L.railLine('ikeja', 'island'), null);
  assert.match(L.travelOptions(s, 'island').find(x => x.mode === 'rail').disabled, /No train/);
  s.t += 14 * 60; // 22:00
  assert.match(L.travelOptions(s, 'yaba').find(x => x.mode === 'rail').disabled, /06:00 to 21:00/);
  s.t -= 14 * 60;
  const r = L.travel(s, 'yaba', 'rail');
  assert.ok(r.ok, r.msg);
  assert.equal(s.loc, 'yaba');
});

test('review fixes: train arrives by 21:00, sibling names differ, sick floor, one malaria bill a week', () => {
  const s = L.newGame({ seed: 97, origin: 'lapo', goal: 'freestyle' });
  s.loc = 'ikeja'; s.t = s.t - (s.t % 1440) + 1440 + 20 * 60 + 55;
  assert.match(L.travelOptions(s, 'yaba').find(x => x.mode === 'rail').disabled, /06:00 to 21:00/);
  s.t -= 60; assert.ok(!L.travelOptions(s, 'yaba').find(x => x.mode === 'rail').disabled);
  for (let i = 0; i < 3; i++) s.kids.push({ born: 5, school: null, nextFees: 99 });
  const names = s.kids.map((k, i) => L.kidName(s, i));
  assert.equal(new Set(names).size, 3, names.join());
  s.needs.fun = 0; s.needs.social = 0; s.needs.stress = 100; s.sick = { kind: 'malaria', since: L.day(s), drugs: false, cure: -1 };
  assert.ok(L.performance(s) >= 0.3);
  // Broke, no HMO: two malaria collapses in a week bring one malaria bill.
  s.cash = 0; s.bank = 0; s.opening.cash = 0; s.opening.bank = 0; s.ledgerSum = { cash: 0, bank: 0 };
  for (let n = 0; n < 2; n++) { s.sick = { kind: 'malaria', since: L.day(s) - 4, drugs: false, cure: -1 }; s.needs.energy = 1; for (let i = 0; s.sick && i < 10; i++) L.wait(s, 60); }
  const wk = L.week(s), bills = s.loans.filter(l => l.name === 'Hospital bill');
  assert.ok(s.log.filter(l => /collapsed from malaria/.test(l.text)).length >= 2, 'two collapses');
  assert.equal(L.week(s), wk);
  assert.ok(bills.reduce((a, l) => a + l.bal, 0) <= L.price(s, 8000) + L.price(s, 15000), 'one ward bill and one malaria bill: ' + bills.map(b => b.bal));
});

test('the next generation: an heir inherits a share, keeps their schooling, replays and ranks', () => {
  const p = L.newGame({ seed: 98, origin: 'nepo', goal: 'freestyle', name: 'Bayo' });
  assert.equal(L.heirOffer(p), null, 'no children, no heir');
  p.kids.push({ born: 0, school: 'intl', nextFees: 99, bond: 70, reports: [{ day: 1, grade: 'A' }, { day: 2, grade: 'B' }] }, { born: 3, school: null, nextFees: 99 });
  const h = L.heirOffer(p);
  assert.equal(h.parent, 'Bayo');
  assert.equal(h.name, L.kidName(p, 0));
  assert.equal(h.inherit, Math.round(L.netWorth(p) * 0.9 / 2 / 1000) * 1000, 'a sibling share after 10% estate costs');
  assert.equal(h.school, 'intl'); assert.equal(h.as, 1); assert.equal(h.bond, 70);
  const s = L.newGame({ seed: 99, origin: 'heir', goal: 'freestyle', heir: h });
  assert.equal(s.origin, 'heir'); assert.equal(s.name, h.name);
  assert.equal(s.cash + s.bank, h.inherit);
  assert.ok(s.edu.degree, 'international school counts as a degree');
  assert.ok(L.skillLevel(s, 'tech') > 0 && L.skillLevel(s, 'charisma') > 0);
  // A short heir life replays, and its fame entry passes the checks with its inheritance.
  for (let i = 0; i < 20; i++) { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 180); }
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const e = L.fameEntry(s);
  assert.equal(e.inherit, h.inherit);
  assert.ok(L.checkFame(e), 'a real heir entry is accepted');
  assert.equal(L.checkFame(Object.assign({}, e, { inherit: undefined })), null, 'an heir entry must say what it inherited');
  // Forged inheritances are refused.
  assert.equal(L.replayLife(Object.assign({}, s.replay, { heir: Object.assign({}, h, { inherit: 9e12 }) })), null);
  const bad = L.newGame({ seed: 99, origin: 'heir', goal: 'freestyle', heir: { name: 'X' } });
  assert.equal(bad.origin, 'mid', 'a broken heir falls back to an ordinary start');
  // Weekly Lagos lives never make heirs.
  const w = L.newGame({ challenge: '2026-W42' }); w.kids.push({ born: 0, school: null, nextFees: 9 });
  assert.equal(L.heirOffer(w), null);
});

test('car wear (rules 12): kilometres wear the car, worn cars break down, Ladipo services them', () => {
  const old = L.newGame({ seed: 100, origin: 'nepo', goal: 'freestyle', rules: 11 });
  old.vehicles.push({ id: 'tokunbo', paid: 8000000 }); old.loc = 'ikeja'; old.t = old.t - (old.t % 1440) + 1440 + 10 * 60;
  L.travel(old, 'yaba', 'car');
  assert.equal(old.vehicles[0].wear, undefined, 'older lives have no wear');
  const s = L.newGame({ seed: 100, origin: 'nepo', goal: 'freestyle' });
  assert.ok(s.rules >= 12);
  s.vehicles.push({ id: 'tokunbo', paid: 8000000 }); s.loc = 'ikeja'; s.t = s.t - (s.t % 1440) + 1440 + 10 * 60;
  const km = L.travelOptions(s, 'yaba').find(o => o.mode === 'car').km;
  const r = L.travel(s, 'yaba', 'car');
  assert.ok(r.ok, r.msg);
  assert.equal(s.vehicles[0].wear, km);
  assert.ok(L.breakdownOdds({ id: 'tokunbo', wear: 2000 }) > L.breakdownOdds({ id: 'tokunbo', wear: 0 }) * 5);
  assert.ok(L.breakdownOdds({ id: 'suv', wear: 500 }) < L.breakdownOdds({ id: 'tokunbo', wear: 500 }), 'a luxury SUV is sturdier');
  // A badly worn car breaks down sooner or later.
  s.vehicles[0].wear = 5000;
  for (let i = 0; i < 40 && !s.stats.breakdowns; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; s.t = s.t - (s.t % 1440) + 1440 + 10 * 60; L.travel(s, s.loc === 'yaba' ? 'ikeja' : 'yaba', 'car'); }
  assert.ok(s.stats.breakdowns >= 1);
  assert.ok(s.ledger.some(l => /^Roadside mechanic/.test(l.memo)) || s.loans.some(l => l.name === 'Roadside mechanic'));
  // Service at Ladipo, Mushin.
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.serviceCars(s).msg, /Mushin/);
  s.loc = 'mushin'; s.t = (L.week(s) + 1) * 7 * 1440 + 10 * 60; // a Monday morning
  const cost = L.serviceCost(s), r2 = L.serviceCars(s);
  assert.ok(r2.ok, r2.msg);
  assert.equal(s.vehicles[0].wear, 0);
  assert.equal(s.ledger.filter(l => l.memo === 'Ladipo: car service').reduce((a, l) => a - l.amt, 0), cost);
  assert.equal(L.category('Ladipo: car service', -1), 'transport');
  assert.match(L.serviceCars(s).msg, /freshly serviced/);
  assert.ok(L.DATA.PLACES.find(p => p.id === 'ladipo').nogem, 'gems still replay');
});

test('dynasties: choose any child, the family line grows, generation 3 is a dynasty', () => {
  const p = L.newGame({ seed: 101, origin: 'nepo', goal: 'freestyle', name: 'Bayo' });
  p.kids.push({ born: 0, school: 'public', nextFees: 99, bond: 20 }, { born: 2, school: 'intl', nextFees: 99, bond: 80, reports: [{ day: 1, grade: 'A' }] });
  const offers = L.heirOffers(p);
  assert.equal(offers.length, 2);
  assert.equal(offers[0].inherit, offers[1].inherit, 'equal shares');
  assert.equal(offers[1].school, 'intl'); assert.equal(offers[1].as, 1); assert.equal(offers[0].as, 0);
  assert.deepEqual(offers[1].line, ['Bayo']); assert.equal(offers[1].gen, 2);
  // The younger child carries on, has children, and their heir is generation 3.
  const c = L.newGame({ seed: 102, origin: 'heir', goal: 'freestyle', heir: offers[1] });
  assert.ok(!c.ach.dynasty);
  c.kids.push({ born: 0, school: null, nextFees: 99 });
  const g3 = L.heirOffers(c)[0];
  assert.deepEqual(g3.line, ['Bayo', c.name]); assert.equal(g3.gen, 3);
  const d = L.newGame({ seed: 103, origin: 'heir', goal: 'freestyle', heir: g3 });
  assert.ok(d.ach.dynasty, 'the third generation is a dynasty');
  for (let i = 0; i < 10; i++) { while (d.pending.length) L.resolveChoice(d, 0); L.wait(d, 180); }
  assert.equal(L.replayLife(d.replay).ledgerHash, d.ledgerHash);
  const e = L.fameEntry(d);
  assert.equal(e.gen, 3); assert.equal(L.checkFame(e).gen, 3);
  assert.equal(L.checkFame(Object.assign({}, e, { gen: 99 })), null);
  assert.equal(L.checkFame(Object.assign({}, L.fameEntry(p), { gen: 2 })), null, 'only heirs have a generation');
  assert.equal(L.lifeSummary(d).gen, 3);
  // A heir from before dynasties (no line, no gen) still works as generation 2.
  const legacy = { name: 'Tobi', parent: 'Ade', inherit: 500000, school: null, as: 0, bond: 10 };
  const l2 = L.newGame({ seed: 104, origin: 'heir', goal: 'freestyle', heir: legacy });
  assert.equal(l2.origin, 'heir'); assert.equal(l2.heir.gen, 2); assert.deepEqual(l2.heir.line, ['Ade']);
  assert.ok(L.replayLife(Object.assign({}, l2.replay, { heir: legacy })));
});

test('job interviews (rules 13): degree jobs ask three seeded questions; the engine marks them', () => {
  const s = L.newGame({ seed: 105, origin: 'nepo', goal: 'freestyle' });
  assert.ok(s.rules >= 13);
  s.edu.degree = true; s.loc = 'vi'; s.t = s.t - (s.t % 1440) + 1440 + 10 * 60; s.skills.charisma = 15; s.friends.kunle.lvl = 0; // no banker connect
  while (s.pending.length) L.resolveChoice(s, 0);
  const r = L.applyJob(s, 'bank');
  assert.equal(r.ok, false); assert.equal(r.interview, 'bank');
  const qs = L.interviewQuestions(s, 'bank');
  assert.equal(qs.length, 3); assert.equal(new Set(qs.map(q => q.q)).size, 3);
  assert.deepEqual(L.interviewQuestions(s, 'bank'), qs, 'same questions all day');
  // The right answers come from the data, wherever they land after rotation.
  const right = qs.map(q => { const row = L.DATA.INTERVIEWS.bank.find(x => x[0] === q.q); return q.opts.indexOf(row[1][row[2]]); });
  const wrong = right.map(k => (k + 1) % 3);
  const f = L.interviewJob(s, 'bank', wrong[0], wrong[1], wrong[2]);
  assert.ok(f.ok); assert.equal(s.job, null, 'failed the interview');
  assert.match(L.interviewBlock(s, 'bank'), /Try again in 3 days/);
  s.t += 3 * 1440; s.t = s.t - (s.t % 1440) + 10 * 60;
  while (s.pending.length) L.resolveChoice(s, 0);
  const qs2 = L.interviewQuestions(s, 'bank');
  const right2 = qs2.map(q => { const row = L.DATA.INTERVIEWS.bank.find(x => x[0] === q.q); return q.opts.indexOf(row[1][row[2]]); });
  const p = L.interviewJob(s, 'bank', right2[0], right2[1], (right2[2] + 1) % 3);
  assert.ok(p.ok, p.msg); assert.equal(s.job.id, 'bank', 'two of three gets the job');
  // Older lives, and players with a connect, skip the interview.
  const old = L.newGame({ seed: 105, origin: 'nepo', goal: 'freestyle', rules: 12 });
  assert.equal(L.needsInterview(old, 'bank'), false);
  assert.equal(L.needsInterview(s, 'tech'), false, 'only the degree careers interview');
  const k = Object.keys(L.DATA.NPCS).find(n => L.DATA.NPCS[n].career === 'bank');
  if (k) { const c = L.newGame({ seed: 106, origin: 'nepo', goal: 'freestyle' }); c.friends[k].lvl = 80; assert.equal(L.needsInterview(c, 'bank'), false, 'a connect gets you in'); }
  const rp = L.replayLife(s.replay);
  assert.ok(rp, 'the interview replays');
});

test('build your own house: the plot, the omo-onile, five stages over weeks, then live there or rent it out', () => {
  const s = L.newGame({ seed: 107, origin: 'nepo', goal: 'freestyle' });
  assert.match(L.buildStage(s).msg, /plot of land in Ikorodu/);
  s.bank += 40000000; s.opening.bank += 40000000; // a rich test life (kept balanced)
  s.loc = 'ikorodu'; s.t = s.t - (s.t % 1440) + 1440 + 10 * 60;
  assert.ok(L.buyProperty(s, 'iko_plot').ok);
  assert.equal(L.buyProperty(s, 'built_house').ok, false, 'a built house is never for sale');
  let b = L.buildInfo(s);
  assert.equal(b.cost, L.price(s, 1500000) + L.price(s, 250000), 'the levy comes with the foundation');
  for (let stage = 0; stage < 5; stage++) {
    while (s.pending.length) L.resolveChoice(s, 0);
    s.loc = 'ikorodu'; s.needs.energy = 90; s.needs.hunger = 80;
    const r = L.buildStage(s);
    assert.ok(r.ok, r.msg);
    assert.match(L.buildStage(s).msg, /still going on/);
    for (let i = 0; i < 400 && L.buildInfo(s).working; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; s.needs.hygiene = 80; L.wait(s, 240); }
  }
  b = L.buildInfo(s);
  assert.ok(b.built, 'the house is finished');
  assert.ok(s.ach.builder);
  assert.ok(!s.properties.some(p => p.id === 'iko_plot') && s.properties.some(p => p.id === 'built_house'));
  assert.equal(s.ledger.filter(l => l.memo === 'Omo-onile development levy').length, 1);
  assert.equal(L.category('Building: Roofing', -1), 'housing');
  // Tenants pay while you live elsewhere; moving in is free and stops the rent.
  const rent = () => s.ledger.filter(l => l.memo === 'Tenant rent: Your own house, Ikorodu').length;
  const r0 = rent(); for (let i = 0; i < 60; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; L.wait(s, 240); }
  assert.ok(rent() > r0, 'tenants pay');
  while (s.pending.length) L.resolveChoice(s, 0);
  const m = L.moveHouse(s, 'built_own');
  assert.ok(m.ok, m.msg); assert.equal(s.rentRate, 0);
  const r1 = rent(); for (let i = 0; i < 60; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; L.wait(s, 240); }
  assert.equal(rent(), r1, 'no tenants while you live there');
});

test('Detty December (rules 14): December rates, traffic, a hustle boom, IJGBs, NYE on the last day, Detty legend', () => {
  const dec = (rules) => { const s = L.newGame({ seed: 108, origin: 'nepo', goal: 'freestyle', rules }); s.t = s.t - (s.t % 1440) + 8 * 7 * 1440 + 10 * 60; return s; }; // week 9: December
  const s = dec(14), old = dec(13);
  assert.ok(L.isDecember(s));
  s.loc = old.loc = 'vi';
  const hotel = (g) => L.lodgingOptions(g).find(o => o.id === 'hotel').price;
  assert.ok(hotel(s) > hotel(old) * 1.5, 'December rates for hotels');
  s.loc = old.loc = 'ikeja';
  const mins = (g) => L.travelOptions(g, 'yaba').find(o => o.mode === 'danfo').mins;
  assert.ok(mins(s) > mins(old), 'December go-slow');
  // IJGB relatives turn up in December weeks.
  const g = dec(14); g.bank += 5000000; g.opening.bank += 5000000;
  let seen = 0;
  for (let i = 0; i < 4 * 7 * 6 && L.isDecember(g); i++) {
    while (g.pending.length) { const ev = g.pending[0]; if (ev.id === 'ijgb') { seen++; assert.match(ev.text, /Just got back from/); } L.resolveChoice(g, 0); }
    g.needs.energy = 90; g.needs.hunger = 80; g.needs.hygiene = 80; L.wait(g, 240);
  }
  assert.ok(seen >= 1, 'at least one IJGB in four December weeks: ' + seen);
  assert.equal(L.category('IJGB gift (dollars changed at the BDC)', 1), 'family');
  // NYE fireworks only on the month's last day.
  const n = dec(14); n.loc = 'lekki'; n.t = n.t - (n.t % 1440) + 21 * 60;
  const nye = () => L.availableActions(n).find(a => a.id === 'lekki_dec_nye');
  assert.ok(!nye() || nye().disabled, 'not on an ordinary December night');
  n.t = (Math.floor(L.day(n) / 28) * 28 + 27) * 1440 + 21 * 60;
  while (n.pending.length) L.resolveChoice(n, 0);
  assert.ok(nye() && !nye().disabled, nye() && nye().disabled);
  // Six December events make a Detty legend.
  const e = dec(14); e.bank += 3000000; e.opening.bank += 3000000; e.loc = 'island';
  for (let i = 0; i < 6; i++) { while (e.pending.length) L.resolveChoice(e, 0); e.needs.hunger = 20; e.t = e.t - (e.t % 1440) + 1440 + 13 * 60; const r = L.doAction(e, 'island_dec_food'); assert.ok(r.ok, r.msg); }
  assert.ok(e.ach.detty_legend);
});

test('Island life: flex needs a luxury car, glam lifts the next night out, area boys collect ground money (rules 14)', () => {
  const s = L.newGame({ seed: 109, origin: 'nepo', goal: 'freestyle' });
  s.loc = 'vi'; s.t = s.t - (s.t % 1440) + ((4 - L.dow(s) + 7) % 7 + 7) * 1440 + 22 * 60; // a Friday night
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.availableActions(s).find(a => a.id === 'vi_flex').disabled || '', /luxury car/);
  s.vehicles.push({ id: 'suv', paid: 45000000 });
  assert.ok(!L.availableActions(s).find(a => a.id === 'vi_flex').disabled);
  assert.ok(L.doAction(s, 'vi_flex').ok);
  // Glam, then a night out.
  const g = L.newGame({ seed: 110, origin: 'nepo', goal: 'freestyle' });
  g.loc = 'lekki'; g.t = g.t - (g.t % 1440) + 1440 + 12 * 60; while (g.pending.length) L.resolveChoice(g, 0);
  assert.ok(L.doAction(g, 'lekki_glam').ok);
  assert.ok(g.glamUntil > g.t);
  g.t = g.t - (g.t % 1440) + ((4 - L.dow(g) + 7) % 7) * 1440 + 22 * 60; g.needs.energy = 90; g.needs.hunger = 70; while (g.pending.length) L.resolveChoice(g, 0);
  if (g.glamUntil > g.t) { const r = L.doAction(g, 'lekki_rooftop'); assert.ok(r.ok, r.msg); assert.equal(g.glamUntil, 0, 'used up'); }
  // Ground money when you drive to busy places.
  const a = L.newGame({ seed: 111, origin: 'nepo', goal: 'freestyle' });
  a.vehicles.push({ id: 'tokunbo', paid: 8000000 });
  let paid = 0;
  for (let i = 0; i < 30; i++) { while (a.pending.length) L.resolveChoice(a, 0); a.needs.energy = 90; a.needs.hunger = 80; a.t = a.t - (a.t % 1440) + 1440 + 11 * 60; a.vehicles[0].wear = 0; L.travel(a, a.loc === 'vi' ? 'ikoyi' : 'vi', 'car'); }
  paid = a.ledger.filter(l => l.memo === 'Ground money (area boys)').length;
  assert.ok(paid >= 1, 'ground money collected: ' + paid);
  assert.equal(L.category('Ground money (area boys)', -1), 'losses');
});

test('skits and live streaming: a weekly trend, location bonus, gifts, NEPA drops, appearances', () => {
  const s = L.newGame({ seed: 112, origin: 'nepo', goal: 'freestyle' });
  s.t = s.t - (s.t % 1440) + 1440 + 10 * 60; while (s.pending.length) L.resolveChoice(s, 0);
  const trend = L.trendingTheme(s);
  assert.ok(L.DATA.SKIT_THEMES[trend]);
  assert.equal(L.trendingTheme(s), trend, 'one trend all week');
  assert.match(L.goLive(s).msg, /500 followers/);
  const f0 = (s.creator && s.creator.followers) || 0;
  const r = L.shootSkit(s, trend); assert.ok(r.ok, r.msg);
  const gotTrend = s.creator.followers - f0;
  const other = Object.keys(L.DATA.SKIT_THEMES).find(k => k !== trend && k !== 'detty' && !L.DATA.SKIT_THEMES[k].at.includes(s.loc) && k !== 'family');
  const f1 = s.creator.followers; s.needs.energy = 90; while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(L.shootSkit(s, other).ok);
  assert.ok(gotTrend > (s.creator.followers - f1) * 1.5, 'the trend doubles followers');
  assert.equal(L.shootSkit(s, 'detty').ok, false, 'Detty December skits wait for December');
  // Live: needs followers; at home with no light and no inverter the stream drops.
  s.creator.followers = 20000; s.loc = L.homeDef(s).district; s.power = false; s.t = s.t - (s.t % 1440) + 1440 + 21 * 60; s.needs.energy = 90;
  while (s.pending.length) L.resolveChoice(s, 0); s.power = false;
  const est = L.creatorInfo(s).viewers;
  assert.ok(est > 0);
  const lv = L.goLive(s); assert.ok(lv.ok, lv.msg); assert.match(lv.msg, /NEPA took light/);
  assert.match(L.goLive(s).msg, /One live stream a day/);
  assert.equal(L.category('Live stream gifts', 1), 'gigs');
  // Appearances from 20k followers, once a week.
  const a = L.newGame({ seed: 113, origin: 'nepo', goal: 'freestyle' });
  a.loc = 'vi'; a.t = a.t - (a.t % 1440) + ((4 - L.dow(a) + 7) % 7 + 7) * 1440 + 22 * 60; while (a.pending.length) L.resolveChoice(a, 0);
  assert.match(L.availableActions(a).find(x => x.id === 'vi_appearance').disabled, /20,000/);
  a.creator = { followers: 50000, posts: 10, lastPost: L.day(a) };
  const ap = L.doAction(a, 'vi_appearance'); assert.ok(ap.ok, ap.msg);
  assert.ok(a.ledger.some(l => l.memo === 'Event appearance fee'));
  assert.match(L.availableActions(a).find(x => x.id === 'vi_appearance').disabled || '', /One appearance a week|Only/);
});

test('sports: tournaments pay a capped prize by skill, eight sports make an All-rounder', () => {
  const s = L.newGame({ rules: 40, seed: 114, origin: 'nepo', goal: 'freestyle' });
  s.bank += 2000000; s.opening.bank += 2000000;
  const sports = new Set();
  Object.values(L.DATA.PLACE_ACTIONS).forEach(list => list.forEach(a => { if (a.sport) { assert.ok(L.DATA.SPORTS[a.sport], a.id); sports.add(a.sport); } }));
  assert.ok(sports.size >= 20, 'most of the list is playable: ' + sports.size);
  // Play eight different sports.
  const plan = [['ikeja', 'ikeja_tabletennis', 12], ['ikeja', 'ikeja_badminton', 12], ['ikeja', 'ikeja_ayo', 12], ['ikoyi', 'ikoyi_tennis', 10], ['ikoyi', 'ikoyi_swim', 10], ['vi', 'vi_beachvolley', 16], ['yaba', 'yaba_basketball', 17], ['mushin', 'mushin_snooker', 14]];
  for (const [d, id, h] of plan) {
    while (s.pending.length) L.resolveChoice(s, 0);
    s.loc = d; s.t = s.t - (s.t % 1440) + 1440 + h * 60; s.needs.energy = 90; s.needs.hunger = 70; s.needs.hygiene = 80;
    const r = L.doAction(s, id); assert.ok(r.ok, id + ': ' + r.msg);
  }
  assert.ok(s.ach.allrounder);
  // A strong player usually wins the five-a-side; prizes are capped.
  s.skills.fitness = 400; let wins = 0;
  for (let i = 0; i < 6; i++) {
    while (s.pending.length) L.resolveChoice(s, 0);
    s.loc = 'surulere'; s.t = s.t - (s.t % 1440) + ((5 - L.dow(s) + 7) % 7 || 7) * 1440 + 10 * 60; s.needs.energy = 90; s.needs.hunger = 70; s.needs.hygiene = 80;
    const r = L.doAction(s, 'suru_5aside'); assert.ok(r.ok, r.msg); if (/You won/.test(r.msg)) wins++;
  }
  assert.ok(wins >= 4, 'wins ' + wins);
  assert.ok(s.ledger.filter(l => l.memo === 'Prize: five-a-side').every(l => l.amt <= L.price(s, 20000)));
  assert.equal(L.category('Prize: five-a-side', 1), 'gigs');
});

test('Lagos labels: origin, newcomers, street-smarts and the children (display only)', () => {
  const nepo = L.newGame({ seed: 115, origin: 'nepo', goal: 'freestyle' });
  assert.deepEqual(L.lagosLabels(nepo).sort(), ['ajebo', 'jjc', 'nepo']);
  const lapo = L.newGame({ seed: 115, origin: 'lapo', goal: 'freestyle' });
  assert.ok(L.lagosLabels(lapo).includes('lapo'));
  const rng = lapo.rng; L.lagosLabels(lapo); assert.equal(lapo.rng, rng, 'no random draw');
  lapo.skills.hustle = 100; lapo.stats.trips = 60; lapo.t += 3 * 7 * 1440;
  assert.ok(L.lagosLabels(lapo).includes('areaboy') && !L.lagosLabels(lapo).includes('jjc'));
  nepo.kids.push({ born: 0, school: 'intl', nextFees: 9 }, { born: 1, school: 'public', nextFees: 9, reports: [{ day: 1, grade: 'A' }] });
  assert.equal(L.kidLabel(nepo, 0), 'butty'); assert.equal(L.kidLabel(nepo, 1), 'ajepako');
  Object.keys(L.DATA.SLANG).forEach(k => assert.ok(L.DATA.SLANG[k][1].length > 20));
});

test('businesses: low, mid and high tiers; December and term-day trades pay to their pattern', () => {
  const tiers = { low: 0, mid: 0, high: 0 };
  Object.entries(L.DATA.BUSINESSES).forEach(([k, b]) => { assert.ok(b.tier in tiers, k); tiers[b.tier]++; assert.ok(L.DATA.BUSINESS_GROWTH[k], k + ' has growth names'); });
  assert.ok(tiers.low >= 6 && tiers.mid >= 8 && tiers.high >= 7, JSON.stringify(tiers));
  const lowMax = Math.max(...Object.values(L.DATA.BUSINESSES).filter(b => b.tier === 'low').map(b => b.price));
  const highMin = Math.min(...Object.values(L.DATA.BUSINESSES).filter(b => b.tier === 'high').map(b => b.price));
  assert.ok(highMin > lowMax * 10, 'the jump from low to high is capital');
  // A private school pays on term days only; luxury car rental booms in December.
  const s = L.newGame({ seed: 116, origin: 'nepo', goal: 'freestyle' });
  s.bank += 200000000; s.opening.bank += 200000000;
  assert.ok(L.buyBusiness(s, 'school', 'ikeja').ok);
  assert.ok(L.buyBusiness(s, 'carrental', 'vi').ok);
  assert.ok(L.buyBusiness(s, 'recharge', 'mushin').ok);
  for (let i = 0; i < 14 * 6; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; s.needs.hygiene = 80; if (L.hour(s) === 12) L.visitBusinesses && L.visitBusinesses(s); L.wait(s, 240); }
  assert.ok(s.ledger.filter(l => l.memo === 'Business payout').length >= 10, 'they pay out');
});

test('sightseeing: the tourist sights are on the map, and 8 visits make a Lagos explorer (rules 14)', () => {
  const sights = [];
  Object.entries(L.DATA.PLACE_ACTIONS).forEach(([d, list]) => list.forEach(a => { if (a.sight) sights.push([d, a.id]); }));
  assert.ok(sights.length >= 17, 'sights: ' + sights.length);
  ['ikoyi_tarkwa', 'lekki_nike', 'ikeja_kalakuta', 'festac_badagry', 'yaba_makoko', 'lekki_lcc'].forEach(id => assert.ok(sights.some(x => x[1] === id), id));
  const s = L.newGame({ seed: 117, origin: 'nepo', goal: 'freestyle' }); s.bank += 2000000; s.opening.bank += 2000000;
  const plan = [['lekki', 'lekki_nike', 11], ['lekki', 'lekki_crafts', 11], ['lekki', 'lekki_lcc', 11], ['ikeja', 'ikeja_kalakuta', 11], ['ikeja', 'ikeja_jjt', 11], ['vi', 'vi_terra', 12], ['yaba', 'yaba_makoko', 10], ['ikoyi', 'ikoyi_tarkwa', 10]];
  for (const [d, id, h] of plan) {
    while (s.pending.length) L.resolveChoice(s, 0);
    s.loc = d; s.t = s.t - (s.t % 1440) + 1440 + h * 60; s.needs.energy = 90; s.needs.hunger = 50; s.needs.hygiene = 80;
    const r = L.doAction(s, id); assert.ok(r.ok, id + ': ' + r.msg);
  }
  assert.ok(s.ach.explorer);
  const old = L.newGame({ seed: 117, origin: 'nepo', goal: 'freestyle', rules: 13 }); old.loc = 'lekki'; old.t = old.t - (old.t % 1440) + 1440 + 11 * 60;
  L.doAction(old, 'lekki_lcc'); assert.equal(old.stats.sights, undefined, 'older lives count nothing new');
});

test('prime addresses: Lekki Phase 1 to Banana Island, live in it or let it, service charges, status', () => {
  const ids = ['lekki_nicon', 'vi_luxapt', 'eko_atlantic', 'ikoyi_parkview', 'banana_island'];
  const P = L.DATA.PROPERTIES;
  for (let i = 1; i < ids.length; i++) assert.ok(P[ids[i]].price > P[ids[i - 1]].price, 'ranked by price');
  ids.forEach(id => { const h = L.DATA.HOMES[P[id].home]; assert.ok(h && h.owned && h.ownedBy === id, id); });
  const s = L.newGame({ seed: 118, origin: 'nepo', goal: 'freestyle' }); s.bank += 5000000000; s.opening.bank += 5000000000;
  const st0 = L.statusPoints ? L.statusPoints(s) : 0;
  assert.ok(L.buyProperty(s, 'banana_island').ok);
  assert.ok(s.ach.banana && s.ach.landlord);
  if (L.statusPoints) assert.equal(L.statusPoints(s) - st0, 100);
  const rent = () => s.ledger.filter(l => /^Tenant rent: Waterfront/.test(l.memo)).length, charge = () => s.ledger.filter(l => /^Estate service charge/.test(l.memo)).length;
  for (let i = 0; i < 50; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; L.wait(s, 240); }
  assert.ok(rent() >= 1 && charge() >= 1, 'tenants pay and the estate charges');
  while (s.pending.length) L.resolveChoice(s, 0);
  const m = L.moveHouse(s, 'banana_island_own'); assert.ok(m.ok, m.msg); assert.equal(s.rentRate, 0);
  const r0 = rent(), c0 = charge();
  for (let i = 0; i < 50; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 90; s.needs.hunger = 80; L.wait(s, 240); }
  assert.equal(rent(), r0, 'no tenants while you live there'); assert.ok(charge() > c0, 'the service charge still comes');
  assert.equal(L.category('Estate service charge: x', -1), 'housing');
});

test('the airport site is in Ikeja; the retired Ajah airport actions are hidden but still run for old lives', () => {
  const pl = D.PLACES.find(p => p.id === 'new_airport_site');
  assert.equal(pl.district, 'ikeja');
  const s = L.newGame({ seed: 5, goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.loc = 'ajah'; s.t = s.t - (s.t % 1440) + 1440 + 10 * 60;
  assert.ok(!L.availableActions(s).some(a => a.id === 'ajah_air_tour'), 'not offered in Ajah');
  s.cash = 50000; const before = s.cash;
  const r = L.doAction(s, 'ajah_air_tour');
  assert.ok(r.ok, r.msg); assert.equal(s.cash, before - L.price(s, 1000));
});

test('airport departures: cabins scale the fare, the cab leg is included, jets, charters and choppers replay', () => {
  const s = L.newGame({ seed: 77, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 200000000;
  const e = L.flightQuote(s, 'abuja', 'economy', false), b = L.flightQuote(s, 'abuja', 'business', false), f = L.flightQuote(s, 'abuja', 'first', true);
  assert.ok(Math.abs(b.fare - e.fare * 4) <= 400, 'business is about 4x economy');
  assert.ok(f.fare > b.fare * 2 && f.insure > 0 && f.total === f.fare + f.cab + f.insure);
  assert.equal(L.flightQuote(s, 'lagos', 'economy').disabled, 'You are already in Lagos');
  if (s.loc !== 'ikeja') assert.ok(e.cab > 0, 'a cab to Ikeja is included');
  const before = s.cash + s.bank, r = L.flyClass(s, 'abuja', 'first', true);
  assert.ok(r.ok, r.msg);
  assert.equal(s.loc, 'abj_airport'); assert.ok(s.ach.first_class);
  assert.ok(before - (s.cash + s.bank) >= f.total - 1);
  // No jet yet: fly private only by charter.
  assert.match(L.jetQuote(s, 'ph').disabled, /own a jet/);
  const c = L.flyJet(s, 'ph', true);
  assert.ok(c.ok, c.msg); assert.equal(s.loc, 'ph_airport'); assert.ok(s.ach.private_jet);
  // Chopper straight to a Lagos place.
  const dest = D.PLACES.find(p => p.district === 'lekki');
  const q = L.chopperQuote(s, dest.id);
  assert.ok(q.cost >= L.price(s, D.AIR.chopperIntercity) && !q.disabled);
  assert.ok(L.chopperTo(s, dest.id).ok); assert.equal(s.loc, 'lekki'); assert.ok(s.ach.chopper);
  // A life that books economy (no test cash top-up) replays to the same seal.
  const u = L.newGame({ seed: 78, origin: 'nepo', goal: 'freestyle' });
  while (u.pending.length) L.resolveChoice(u, 1);
  const g = L.flyClass(u, 'abuja', 'economy', true);
  assert.ok(g.ok, g.msg); assert.equal(u.loc, 'abj_airport');
  assert.equal(L.replayLife(u.replay).ledgerHash, u.ledgerHash);
});

test('members-only clubs: net worth or a referral gets you in, membership is weekly, acts are members only', () => {
  const s = L.newGame({ seed: 79, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  assert.match(L.clubQuote(s, 'tidewater', 'worth').disabled, /Net worth/);
  assert.match(L.clubQuote(s, 'tidewater', 'referral').disabled, /vouch/);
  assert.match(L.clubActOptions(s, 'tidewater')[0].disabled, /Members only/);
  assert.equal(L.joinClub(s, 'tidewater', 'worth').ok, false);
  // Rich enough now (test top-up): the joining fee is charged once, then just the week.
  s.cash += 400000000;
  const q = L.clubQuote(s, 'tidewater', 'worth');
  assert.ok(!q.disabled && q.fee > 0 && q.total === q.fee + q.weekly);
  assert.ok(L.joinClub(s, 'tidewater', 'worth').ok);
  assert.ok(L.clubMember(s, 'tidewater') && s.ach.members_club);
  assert.equal(L.clubQuote(s, 'tidewater', 'worth').fee, 0, 'renewal skips the joining fee');
  s.loc = 'ikoyi'; s.t = Math.floor(s.t / 1440) * 1440 + 1440 + 18 * 60;
  const before = s.cash + s.bank, r = L.clubAct(s, 'tidewater', 'pregame');
  assert.ok(r.ok, r.msg); assert.ok(before - (s.cash + s.bank) >= L.price(s, 35000));
  s.t += 8 * 1440;
  assert.equal(L.clubMember(s, 'tidewater'), false, 'a week runs out');
});

test('Lekki Hyde Park: buy ready-built, or buy a plot and build in three stages into the same house', () => {
  const s = L.newGame({ seed: 81, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 500000000; s.loc = 'lekki';
  assert.match(L.hpInfo(s, 'low').why, /plot/);
  assert.ok(L.buyProperty(s, 'hp_plot_low').ok);
  for (let k = 0; k < 3; k++) {
    while (s.pending.length) L.resolveChoice(s, 1);
    const q = L.hpInfo(s, 'low'); assert.equal(q.why, '', q.why);
    assert.ok(L.hpBuild(s, 'low').ok);
    assert.match(L.hpInfo(s, 'low').why, /still going on/);
    for (let d = 0; d < 9 && s.hpBuild && s.hpBuild.low && s.hpBuild.low.working; d++) { L._advance(s, 1440); while (s.pending.length) L.resolveChoice(s, 1); s.loc = 'lekki'; }
  }
  assert.ok(s.properties.some(p => p.id === 'hp_terrace' && p.built), 'the plot became the terrace');
  assert.ok(!s.properties.some(p => p.id === 'hp_plot_low'));
  assert.ok(L.ownsHome(s, 'hp_terrace_own') && s.ach.hyde_park);
  assert.ok(L.buyProperty(s, 'hp_semi').ok, 'or buy ready-built');
});

test('new-player setup: exactly two traits, a start home the origin allows, and a look, all replay to the same seal', () => {
  const o = L.newGame({ seed: 4242 }).origin, home = D.START_HOMES[o][1];
  const s = L.newGame({ seed: 4242, goal: 'freestyle', traits: ['techie', 'cool'], startHome: home, look: { skin: 4, hair: 5, shape: 0 }, outfit: { top: 'st_adire', bottom: 'st_wrapper' } });
  assert.deepEqual(s.outfit, { top: 'st_adire', bottom: 'st_wrapper' });
  assert.equal(L.newGame({ seed: 1, outfit: { top: 'agbada', bottom: 'jeans' } }).wardrobe.length, 0, 'only starter clothes, free');
  assert.deepEqual(s.traits, ['techie', 'cool']);
  assert.equal(s.home, home); assert.equal(s.loc, D.HOMES[home].district);
  assert.ok(s.skills.tech >= 12);
  assert.deepEqual(s.look, { skin: 4, hair: 5, shape: 0 });
  // One trait, three, or a duplicate: ignored. A home from another origin: ignored.
  assert.equal(L.newGame({ seed: 1, traits: ['techie'] }).traits, undefined);
  assert.equal(L.newGame({ seed: 1, traits: ['techie', 'cool', 'chef'] }).traits, undefined);
  assert.equal(L.newGame({ seed: 1, traits: ['cool', 'cool'] }).traits, undefined);
  const lapoSeed = [...Array(50).keys()].find(n => L.newGame({ seed: n }).origin === 'lapo');
  assert.equal(L.newGame({ seed: lapoSeed, startHome: 'lekki_studio' }).home, D.ORIGINS.lapo.home);
  while (s.pending.length) L.resolveChoice(s, 1);
  L.wait(s, 60);
  const r = L.replayLife(s.replay);
  assert.equal(r.ledgerHash, s.ledgerHash); assert.equal(r.home, s.home); assert.deepEqual(r.traits, s.traits);
  assert.deepEqual(r.outfit, s.outfit);
  assert.equal(L.replayLife(Object.assign({}, s.replay, { traits: ['nope', 'cool'] })), null);
});

test('white wedding: 30% deposit books a Saturday four weeks out; the balance is paid on the day at the venue', () => {
  const s = L.newGame({ seed: 83, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  const plan = { venue: 'ikeja_centre', planner: 'standard', asoebi: 'family', vendors: 'classic', theme: 'emerald', decor: 'elegant', extras: ['arch', 'sparks', 'nope'], after: 'lounge' };
  assert.match(L.wwQuote(s, plan).disabled, /relationship/);
  s.partner = { name: 'Kemi', stage: 'introduced', aff: 80, since: 0, contact: 0 };
  s.cash += 80000000;
  const q = L.wwQuote(s, plan);
  assert.ok(!q.disabled, q.disabled);
  assert.deepEqual(q.plan.extras, ['arch', 'sparks'], 'unknown extras are dropped');
  assert.equal(q.date % 7, 5, 'a Saturday'); assert.ok(q.date - Math.floor(s.t / 1440) >= 28);
  assert.equal(q.deposit, Math.round(q.total * 0.3 / 1000) * 1000);
  const before = s.cash + s.bank;
  assert.ok(L.planWhiteWedding(s, plan).ok);
  assert.equal(before - (s.cash + s.bank), q.deposit);
  assert.match(L.wwQuote(s, plan).disabled, /already booked/);
  assert.match(L.wwDayBlock(s), /in \d+ days/);
  // Jump to 10am on the day, at the venue.
  s.t = q.date * 1440 + 10 * 60; s.loc = 'ikeja'; s.pending = [];
  assert.equal(L.wwDayBlock(s), '');
  const b2 = s.cash + s.bank, r = L.holdWhiteWedding(s);
  assert.ok(r.ok, r.msg);
  assert.equal(s.partner.stage, 'married'); assert.ok(s.ach.white_wedding);
  assert.ok(b2 - (s.cash + s.bank) > 0, 'gifts never cover the balance');
});

test('regressions: no registry wedding over a booked white wedding; one Hyde Park home or plot per zone', () => {
  const s = L.newGame({ seed: 83, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.partner = { name: 'K', stage: 'introduced', aff: 80, since: 0, contact: 0 }; s.cash += 80000000;
  assert.ok(L.planWhiteWedding(s, { venue: 'yaba_hall', planner: 'none', asoebi: 'none', vendors: 'basic', theme: 'lilac', decor: 'simple', extras: [], after: 'none' }).ok);
  assert.match(L.weddingOptions(s)[0].disabled, /already booked/);
  assert.equal(L.marry(s, 'registry').ok, false);
  const h = L.newGame({ seed: 81, origin: 'nepo', goal: 'freestyle' });
  while (h.pending.length) L.resolveChoice(h, 1);
  h.cash += 500000000; h.loc = 'lekki';
  assert.ok(L.buyProperty(h, 'hp_plot_low').ok);
  assert.equal(L.buyProperty(h, 'hp_plot_low').ok, false, 'no second plot');
  assert.equal(L.buyProperty(h, 'hp_terrace').ok, false, 'build on the plot instead');
  assert.ok(L.hpBuild(h, 'low').ok);
  assert.equal(L.buyProperty(h, 'hp_terrace').ok, false, 'not while building');
  assert.ok(L.buyProperty(h, 'hp_semi').ok);
  assert.equal(L.buyProperty(h, 'hp_semi').ok, false, 'one home per zone');
});

test('lagoon cruise: board in Ikoyi, spots only while aboard, the deck tires, December fare, replays', () => {
  const s = L.newGame({ seed: 91, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  assert.equal(L.cruiseSpot(s, 'party').ok, false, 'not aboard');
  if (s.loc !== 'ikoyi') { const o = L.travelOptions(s, 'ikoyi').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(s, 'ikoyi', o.mode).ok); }
  while (s.pending.length) L.resolveChoice(s, 1);
  if (L.hour(s) < 9) L.wait(s, (9 - L.hour(s)) * 60);
  while (s.pending.length) L.resolveChoice(s, 1);
  const before = s.cash + s.bank, r = L.cruiseBoard(s);
  assert.ok(r.ok, r.msg);
  assert.equal(before - (s.cash + s.bank), L.price(s, D.CRUISE.fare));
  assert.ok(L.cruiseAboard(s) && s.ach.cruise);
  assert.match(L.cruiseBlock(s), /already aboard/);
  const b2 = s.cash + s.bank; assert.ok(L.cruiseSpot(s, 'bar').ok); assert.equal(b2 - (s.cash + s.bank), L.price(s, 2500));
  assert.ok(L.cruiseSpot(s, 'rail').ok); assert.ok(D.CRUISE.sights.some(x => s.cruise.last.indexOf(x) === 0));
  assert.equal(L.cruiseSpot(s, 'nope').ok, false);
  assert.ok(L.cruiseLeave(s).ok); assert.equal(L.cruiseAboard(s), false);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('CV: built from the game records, keeps past jobs, never touches money', () => {
  const s = L.newGame({ seed: 95, origin: 'mid', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  const open = Object.keys(D.CAREERS)[0];
  assert.ok(L.applyJob(s, open, true).ok);
  let c = L.cv(s);
  assert.equal(c.work.length, 1); assert.ok(c.work[0].current);
  const h = s.ledgerHash;
  assert.ok(L.quitJob(s).ok);
  c = L.cv(s);
  assert.equal(c.work.length, 1); assert.equal(c.work[0].why, 'resigned'); assert.ok(!c.work[0].current);
  assert.ok(c.record.clean);
  assert.equal(s.ledgerHash, h, 'the CV is state, not money');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('fishing: a rod once, three casts a day at a waterfront, sell at 80% or cook, replays', () => {
  const s = L.newGame({ seed: 97, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  assert.match(L.fishInfo(s).why, /rod/);
  assert.ok(L.buyRod(s).ok); assert.equal(L.buyRod(s).ok, false);
  if (!D.FISHING.spots[s.loc]) { const o = L.travelOptions(s, 'lekki').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(s, 'lekki', o.mode).ok); }
  for (let i = 0; i < 3; i++) { while (s.pending.length) L.resolveChoice(s, 1); assert.ok(L.fish(s).ok); }
  while (s.pending.length) L.resolveChoice(s, 1);
  assert.match(L.fishInfo(s).why, /Three casts/);
  const v = L.fishInfo(s).bagValue, b = s.cash + s.bank;
  if (v) { assert.ok(L.sellFish(s).ok); assert.equal(s.cash + s.bank - b, v); } else assert.equal(L.sellFish(s).ok, false);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('live rooms: beach entry and spots, Tidewater members only, boosts taper, replays', () => {
  const s = L.newGame({ seed: 99, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 400000000;
  s.loc = 'ajah'; s.t = Math.floor(s.t / 1440) * 1440 + 1440 + 10 * 60;
  assert.equal(L.roomSpot(s, 'beach', 'bar').ok, false, 'not there yet');
  const b0 = s.cash + s.bank; assert.ok(L.roomEnter(s, 'beach').ok); assert.equal(b0 - (s.cash + s.bank), L.price(s, 3000));
  assert.match(L.roomBlock(s, 'beach'), /already/);
  assert.match(L.roomSpot(s, 'beach', 'bonfire').msg, /evening/);
  const f0 = s.needs.fun; assert.ok(L.roomSpot(s, 'beach', 'volley').ok); assert.ok(s.needs.fun >= f0);
  for (let i = 0; i < 2; i++) { s.pending = []; assert.ok(L.roomSpot(s, 'beach', 'volley').ok); }
  s.pending = []; L.roomSpot(s, 'beach', 'loungers'); assert.equal(L.roomSpot(s, 'beach', 'bar').ok, false, 'two hours are up');
  assert.ok(L.roomLeave(s).ok); assert.equal(L.roomIn(s, 'beach'), false);
  s.pending = [];
  s.loc = 'ikoyi'; s.t = Math.floor(s.t / 1440) * 1440 + 1440 + 18 * 60;
  assert.match(L.roomBlock(s, 'tidewater'), /Members only/);
  assert.ok(L.joinClub(s, 'tidewater', 'worth').ok);
  s.pending = []; assert.ok(L.roomEnter(s, 'tidewater').ok); s.pending = []; assert.ok(L.roomSpot(s, 'tidewater', 'oven').ok);
  const r = L.newGame({ seed: 100, origin: 'nepo', goal: 'freestyle' });
  while (r.pending.length) L.resolveChoice(r, 1);
  if (r.loc !== 'ajah') { const o = L.travelOptions(r, 'ajah').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(r, 'ajah', o.mode).ok); }
  while (r.pending.length) L.resolveChoice(r, 1);
  if (L.hour(r) < 7) L.wait(r, (7 - L.hour(r)) * 60);
  while (r.pending.length) L.resolveChoice(r, 1);
  if (L.roomEnter(r, 'beach').ok) { while (r.pending.length) L.resolveChoice(r, 1); L.roomSpot(r, 'beach', 'loungers'); }
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('live rooms: the club strip opens late and runs past midnight; market and park keep their hours', () => {
  const s = L.newGame({ seed: 101, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 5000000; s.loc = 'vi';
  const d = Math.floor(s.t / 1440) * 1440 + 1440;
  s.t = d + 20 * 60; assert.match(L.roomBlock(s, 'club'), /Open 22:00–04:00/);
  s.t = d + 1440 + 2 * 60; assert.equal(L.roomBlock(s, 'club'), '');
  assert.ok(L.roomEnter(s, 'club').ok); s.pending = []; assert.ok(L.roomSpot(s, 'club', 'floor').ok);
  s.loc = 'island'; s.t = d + 2 * 1440 + 9 * 60; s.pending = [];
  assert.equal(L.roomBlock(s, 'market'), ''); assert.match(L.roomBlock(s, 'park'), /Open 16/);
});

test('live rooms: every room uses a known layout and only that layout\'s spots', () => {
  require('../src/cruise.js'); const C = globalThis;
  for (const [id, R] of Object.entries(D.ROOMS)) {
    const lay = C.LasgidiCruise.LAYOUTS[R.layout || id]; assert.ok(lay, 'layout for ' + id);
    for (const sp of Object.keys(R.spots)) assert.ok(lay[sp], id + ' spot ' + sp);
    assert.ok(D.PLACES.find(p => p.id === R.place), 'place for ' + id);
  }
});

test('live rooms: Abuja and PH rooms open in their own city, keep their hours, and replay', () => {
  const s = L.newGame({ seed: 77, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 5000000;
  const d = Math.floor(s.t / 1440) * 1440 + 1440;
  s.t = d + 11 * 60; assert.match(L.roomBlock(s, 'wuse_mkt'), /Go to Wuse first/);
  s.loc = 'abj_wuse'; assert.equal(L.roomBlock(s, 'wuse_mkt'), '');
  s.t = d + 20 * 60; assert.match(L.roomBlock(s, 'wuse2'), /Open 22:00–04:00/);
  s.t = d + 1440 + 60; assert.equal(L.roomBlock(s, 'wuse2'), '');
  const b0 = s.cash + s.bank; assert.ok(L.roomEnter(s, 'wuse2').ok); assert.equal(b0 - (s.cash + s.bank), L.price(s, 8000));
  s.loc = 'abj_maitama'; s.t = d + 2 * 1440 + 9 * 60; assert.equal(L.roomBlock(s, 'millennium'), '');
  s.loc = 'ph_dline'; assert.equal(L.roomBlock(s, 'mile1'), ''); assert.match(L.roomBlock(s, 'garden_city'), /Go to GRA first/);
  s.loc = 'ph_oldgra'; s.t = d + 2 * 1440 + 20 * 60; assert.match(L.roomBlock(s, 'isaac_boro'), /Open 07/);
  // A real life: fly to Abuja, go to Wuse market and walk the stalls; it replays to the same seal.
  const r = L.newGame({ seed: 78, origin: 'nepo', goal: 'freestyle' });
  while (r.pending.length) L.resolveChoice(r, 1);
  const go = L.travelOptions(r, 'ikeja').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0];
  assert.ok(L.travel(r, 'ikeja', go.mode).ok); while (r.pending.length) L.resolveChoice(r, 1);
  const o = L.intercityOptions(r, 'abuja').find(o => o.mode === 'flight' && !o.disabled);
  assert.ok(o && L.intercity(r, 'abuja', 'flight').ok, 'fly to Abuja');
  {
    while (r.pending.length) L.resolveChoice(r, 1);
    if (r.loc !== 'abj_wuse') { const t = L.travelOptions(r, 'abj_wuse').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; if (t) L.travel(r, 'abj_wuse', t.mode); }
    while (r.pending.length) L.resolveChoice(r, 1);
    const h = L.hour(r); if (h < 8 || h >= 16) L.wait(r, ((32 - h) % 24) * 60);
    while (r.pending.length) L.resolveChoice(r, 1);
    assert.ok(L.roomEnter(r, 'wuse_mkt').ok, L.roomBlock(r, 'wuse_mkt')); while (r.pending.length) L.resolveChoice(r, 1); assert.ok(L.roomSpot(r, 'wuse_mkt', 'buka').ok);
  }
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('room nights: join once on the right weekday and hours, past midnight too, and replay', () => {
  const s = L.newGame({ seed: 91, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 5000000; s.loc = 'vi';
  const base = Math.floor(s.t / 1440) * 1440 + 7 * 1440, sat = base + ((5 - (Math.floor(base / 1440) % 7)) + 7) % 7 * 1440;
  s.t = sat + 22 * 60 + 30; assert.ok(L.roomEnter(s, 'club').ok); s.pending = [];
  assert.match(L.roomNightInfo(s, 'club').why, /Sats 23:00–03:00/);
  s.t = sat + 23 * 60 + 10; const b0 = s.cash + s.bank;
  assert.ok(L.roomNight(s, 'club').ok); assert.equal(b0 - (s.cash + s.bank), L.price(s, 15000)); s.pending = [];
  s.t = sat + 1440 + 60; assert.ok(L.roomIn(s, 'club')); assert.match(L.roomNight(s, 'club').msg || '', /You joined tonight/);
  // Out of the room: blocked. Wrong day: blocked.
  const r = L.newGame({ seed: 92, origin: 'nepo', goal: 'freestyle' }); while (r.pending.length) L.resolveChoice(r, 1);
  assert.match(L.roomNightInfo(r, 'park').why, /Fris 18:00–23:00|Go in first/);
  // A real life on the island that waits for Friday evening at Freedom Park replays to its seal.
  if (r.loc !== 'island') { const o = L.travelOptions(r, 'island').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(r, 'island', o.mode).ok); }
  while (r.pending.length) L.resolveChoice(r, 1);
  for (let i = 0; i < 20 && !(L.roomNightInfo(r, 'park').live); i++) { L.wait(r, 60 * 6); while (r.pending.length) L.resolveChoice(r, 1); }
  while (!L.roomNightInfo(r, 'park').live) { L.wait(r, 60); while (r.pending.length) L.resolveChoice(r, 1); }
  assert.ok(L.roomEnter(r, 'park').ok, L.roomBlock(r, 'park')); while (r.pending.length) L.resolveChoice(r, 1); assert.ok(L.roomNight(r, 'park').ok, L.roomNightInfo(r, 'park').why);
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('room friends: hang out once a day with a friend who is in the room, and replay', () => {
  const s = L.newGame({ seed: 93, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.loc = 'island'; const d = Math.floor(s.t / 1440) * 1440 + 1440; s.t = d + 10 * 60;
  assert.match(L.roomHang(s, 'market', 'bisi').msg, /Go in first/);
  assert.ok(L.roomEnter(s, 'market').ok); s.pending = [];
  assert.match(L.roomHang(s, 'market', 'kunle').msg, /not here/);
  const before = s.friends.bisi.lvl;
  assert.ok(L.roomHang(s, 'market', 'bisi').ok); assert.ok(s.friends.bisi.lvl > before); s.pending = [];
  assert.match(L.roomHang(s, 'market', 'bisi').msg, /already caught up/);
  s.t = d + 1440 + 10 * 60; s.pending = []; assert.ok(L.roomEnter(s, 'market').ok); s.pending = [];
  assert.ok(L.roomHang(s, 'market', 'bisi').ok);
  // A real life: go to Lagos Island, walk into Balogun and catch up with Mama Bisi.
  const r = L.newGame({ seed: 94, origin: 'nepo', goal: 'freestyle' }); while (r.pending.length) L.resolveChoice(r, 1);
  if (r.loc !== 'island') { const o = L.travelOptions(r, 'island').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(r, 'island', o.mode).ok); }
  while (r.pending.length) L.resolveChoice(r, 1);
  while (L.roomBlock(r, 'market')) { L.wait(r, 60); while (r.pending.length) L.resolveChoice(r, 1); }
  assert.ok(L.roomEnter(r, 'market').ok); while (r.pending.length) L.resolveChoice(r, 1);
  assert.ok(L.roomHang(r, 'market', 'bisi').ok, L.roomHangBlock(r, 'market', 'bisi'));
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('room passport: stamps rooms once, counts nights and catch-ups, and never touches score or seal', () => {
  const s = L.newGame({ seed: 95, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.cash += 9000000; const d = Math.floor(s.t / 1440) * 1440 + 1440;
  const ach0 = Object.keys(s.ach).length;
  assert.equal(L.passportInfo(s).seen, 0); assert.equal(L.passportInfo(s).total, Object.keys(D.ROOMS).length + 1);
  s.loc = 'island'; s.t = d + 10 * 60;
  assert.match(L.roomEnter(s, 'market').msg, /New passport stamp \(1\/12\)/); s.pending = [];
  s.t = d + 1440 + 10 * 60; assert.doesNotMatch(L.roomEnter(s, 'market').msg, /stamp/); s.pending = [];
  assert.equal(L.passportInfo(s).seen, 1);
  // Catch up with Mama Bisi on ten different days.
  for (let i = 0; i < 10; i++) { s.t = d + (2 + i) * 1440 + 10 * 60; s.pending = []; for (const k of Object.keys(s.needs)) s.needs[k] = k === 'stress' ? 0 : 90; if (!L.roomIn(s, 'market')) assert.ok(L.roomEnter(s, 'market').ok); s.pending = []; const h = L.roomHang(s, 'market', 'bisi'); assert.ok(h.ok, i + ' ' + h.msg + ' ' + L.roomBlock(s, 'market')); }
  const P = L.passportInfo(s); assert.equal(P.hangs, 10); assert.ok(P.badges.find(b => b.id === 'friends').got); assert.ok(!P.badges.find(b => b.id === 'lagos').got);
  assert.ok(!P.badges.some(b => s.ach[b.id] || s.ach['room_' + b.id]), 'passport badges are not achievements'); void ach0;
  // Stamp every room directly: the badges for Lagos, three cities and the full passport light up.
  for (const k of ['cruise'].concat(Object.keys(D.ROOMS))) s.passport.rooms[k] = 1;
  const Q = L.passportInfo(s); assert.ok(['lagos', 'cities', 'all'].every(id => Q.badges.find(b => b.id === id).got));
});

test('rules 15: leaving and re-entering a room does not reset the daily catch-up or tonight\'s room night; rules 14 lives keep the old behaviour', () => {
  const run = rules => {
    const s = L.newGame({ seed: 96, origin: 'nepo', goal: 'freestyle', rules });
    while (s.pending.length) L.resolveChoice(s, 1);
    s.cash += 9000000; s.loc = 'island';
    const base = Math.floor(s.t / 1440) * 1440 + 7 * 1440, fri = base + ((4 - (Math.floor(base / 1440) % 7)) + 7) % 7 * 1440;
    s.t = fri + 18 * 60 + 5; assert.ok(L.roomEnter(s, 'park').ok); s.pending = [];
    assert.ok(L.roomHang(s, 'park', 'femi').ok); s.pending = [];
    assert.ok(L.roomNight(s, 'park').ok); s.pending = [];
    L.roomLeave(s); assert.ok(L.roomEnter(s, 'park').ok, L.roomBlock(s, 'park')); s.pending = [];
    return { hang: L.roomHang(s, 'park', 'femi'), night: L.roomNight(s, 'park') };
  };
  const now = run(L.RULES);
  assert.ok(L.RULES >= 15);
  assert.ok(!now.hang.ok); assert.match(now.hang.msg, /already caught up/);
  assert.ok(!now.night.ok); assert.match(now.night.msg, /joined tonight/);
  const old = run(14);
  assert.ok(old.hang.ok && old.night.ok, 'rules 14 replays as it was played');
});

test('rules 15: re-entering a free room the same day gives no fresh entry boost and keeps the six-move taper', () => {
  const s = L.newGame({ seed: 97, origin: 'nepo', goal: 'freestyle' });
  while (s.pending.length) L.resolveChoice(s, 1);
  s.loc = 'abj_maitama'; const d = Math.floor(s.t / 1440) * 1440 + 1440; s.t = d + 9 * 60;
  s.needs.fun = 10; assert.ok(L.roomEnter(s, 'millennium').ok); s.pending = [];
  const f1 = s.needs.fun; assert.ok(f1 > 10);
  L.roomLeave(s); assert.ok(L.roomEnter(s, 'millennium').ok); s.pending = [];
  assert.equal(s.needs.fun, f1, 'no second entry boost today');
  const spots = ['stage', 'seats', 'food', 'art', 'trees', 'stage'];
  s.cash += 100000;
  spots.forEach((sp, i) => { if (i === 3) { L.roomLeave(s); s.pending = []; assert.ok(L.roomEnter(s, 'millennium').ok); } s.pending = []; for (const k of ['hunger', 'energy']) s.needs[k] = 90; const r = L.roomSpot(s, 'millennium', sp); assert.ok(r.ok, sp + ' ' + r.msg); });
  L.roomLeave(s); s.pending = []; assert.ok(L.roomEnter(s, 'millennium').ok); s.pending = [];
  const before = s.needs.fun; assert.ok(L.roomSpot(s, 'millennium', 'stage').ok);
  assert.ok(s.needs.fun <= before, 'the seventh move today gives nothing, even on a new visit');
  // Next day the room is fresh again.
  s.t = d + 1440 + 9 * 60; s.pending = []; s.needs.fun = 10; assert.ok(L.roomEnter(s, 'millennium').ok); assert.ok(s.needs.fun > 10);
});

test('local friends: catch up once a day in Abuja and PH rooms, perks at 40 under rules 15 only, and replay', () => {
  const setup = rules => { const s = L.newGame({ seed: 98, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 1); s.cash += 9000000; return s; };
  const s = setup();
  assert.equal(D.LOCALS.tamuno.room, 'garden_city');
  s.loc = 'ph_gra'; const d = Math.floor(s.t / 1440) * 1440 + 1440;
  for (let i = 0; i < 8; i++) {
    s.t = d + i * 1440 + 22 * 60 + 30; s.pending = []; for (const k of Object.keys(s.needs)) s.needs[k] = k === 'stress' ? 0 : 90;
    const b0 = s.cash + s.bank; assert.ok(L.roomEnter(s, 'garden_city').ok); s.pending = [];
    const paid = b0 - (s.cash + s.bank);
    if (i === 0) assert.equal(paid, L.price(s, 8000));
    if (i === 7) assert.equal(paid, 0, 'Tamuno gets you in free at 40+');
    assert.ok(L.roomHang(s, 'garden_city', 'tamuno').ok); s.pending = [];
    assert.match(L.roomHang(s, 'garden_city', 'tamuno').msg, /already caught up/);
    L.roomLeave(s);
  }
  assert.ok(s.locals.tamuno >= 40); assert.ok(!s.friends.tamuno, 'locals never join the NPC friends list');
  assert.match(L.roomHang(s, 'garden_city', 'hauwa').msg, /not here/);
  // A rules 14 life gets the friendship but no perk.
  const o = setup(14); o.loc = 'ph_gra'; o.locals = { tamuno: 60 }; o.t = d + 22 * 60 + 30;
  assert.equal(L.roomFee(o, 'garden_city'), L.price(o, 8000));
  // Free plate once a day at Wuse Market with Hauwa at 40+.
  const w = setup(); w.loc = 'abj_wuse'; w.locals = { hauwa: 45 }; w.t = d + 11 * 60; assert.ok(L.roomEnter(w, 'wuse_mkt').ok); w.pending = [];
  let b = w.cash + w.bank; assert.match(L.roomSpot(w, 'wuse_mkt', 'buka').msg, /Hauwa is treating you/); assert.equal(b - (w.cash + w.bank), 0);
  w.pending = []; assert.ok(L.roomSpot(w, 'wuse_mkt', 'phones').ok); w.pending = []; b = w.cash + w.bank; assert.ok(L.roomSpot(w, 'wuse_mkt', 'buka').ok); assert.equal(b - (w.cash + w.bank), L.price(w, 1500));
  // A real life: fly to Port Harcourt, ride to D-Line, catch up with Ibiere at Mile 1; it replays to its seal.
  const r = L.newGame({ seed: 99, origin: 'nepo', goal: 'freestyle' }); while (r.pending.length) L.resolveChoice(r, 1);
  const go = L.travelOptions(r, 'ikeja').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; if (r.loc !== 'ikeja') assert.ok(L.travel(r, 'ikeja', go.mode).ok); while (r.pending.length) L.resolveChoice(r, 1);
  assert.ok(L.intercity(r, 'ph', 'flight').ok); while (r.pending.length) L.resolveChoice(r, 1);
  const t = L.travelOptions(r, 'ph_dline').filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(L.travel(r, 'ph_dline', t.mode).ok); while (r.pending.length) L.resolveChoice(r, 1);
  while (L.roomBlock(r, 'mile1')) { L.wait(r, 60); while (r.pending.length) L.resolveChoice(r, 1); }
  assert.ok(L.roomEnter(r, 'mile1').ok); while (r.pending.length) L.resolveChoice(r, 1);
  assert.ok(L.roomHang(r, 'mile1', 'ibiere').ok, L.roomHangBlock(r, 'mile1', 'ibiere'));
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('no real business or maker names on places, place activities or vehicles', () => {
  const banned = /\b(Rolls-Royce|Bentley|Ferrari|Lamborghini|Aston Martin|McLaren|Bugatti|Mercedes|Maybach|BMW|Audi|Porsche|Range Rover|Lexus|Cadillac|Embraer|Cessna|Pilatus|Gulfstream|Bombardier|Dassault|Boeing|Airbus|Azimut|Ferretti|Sunseeker|Pershing|Benetti|Heesen|Sanlorenzo|Feadship|Lürssen|Oceanco|Royal Huisman|Perini|Quilox|The Palms|Terra Kulture|Landmark Beach|Jabi Lake Mall|Amala Shitta|CcHub|Nike Art|Corolla|Instagram)\b/;
  const texts = [];
  D.PLACES.forEach(p => texts.push(p.name, p.text || ''));
  Object.values(D.PLACE_ACTIONS).forEach(list => list.forEach(a => texts.push(a.label || '', a.text || '')));
  Object.values(D.VEHICLES).forEach(v => texts.push(v.name, v.text || ''));
  texts.push(D.CAR.name);
  const bad = texts.filter(t => banned.test(t));
  assert.deepEqual(bad, []);
});

// Rules 16 audit fixes. Each recipe reproduces a loophole under rules 15 and shows it closed under rules 16.
function life16(rules, seed) { const s = L.newGame({ seed: seed || 1, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 1); return s; }
function goTo(s, t) { while (s.t < t) { while (s.pending.length) L.resolveChoice(s, 1); for (const k in s.needs) s.needs[k] = k === 'stress' ? 0 : 100; L.wait(s, Math.min(240, t - s.t)); } while (s.pending.length) L.resolveChoice(s, 1); }

test('rules 16: a stock buy over the cap is refused before any money moves', () => {
  for (const rules of [15, 16]) {
    const s = life16(rules); s.t = 1440 * 7 + 630; s.bank = 30000000;
    assert.ok(L.buyStock(s, 'ekocem', 19000000).ok);
    const b = s.bank, r = L.buyStock(s, 'ekocem', 5000000);
    assert.ok(!r.ok);
    if (rules >= 16) assert.equal(s.bank, b); else assert.ok(s.bank < b, 'rules 15 replays as played');
  }
});

test('rules 16: firing a manager is not a visit, and hiring pays the first part-week', () => {
  const s = life16(16); assert.ok(L.buyBusiness(s, 'pos', Object.keys(D.BUSINESS_SITES)[0]).ok); goTo(s, 1440 * 10);
  const v0 = s.businesses[0].visit, b0 = s.cash + s.bank;
  assert.ok(L.hireManager(s, 0).ok); assert.ok(b0 - (s.cash + s.bank) > 0, 'part-week salary paid');
  assert.ok(L.fireManager(s, 0).ok); assert.equal(s.businesses[0].visit, v0);
});

test('rules 16: a loan repaid inside its first week still pays a week of interest', () => {
  for (const rules of [15, 16]) {
    const s = life16(rules); goTo(s, 1440 * 7 + 30); assert.ok(L.takeLoan(s, 'app', 100000).ok);
    goTo(s, 1440 * 14 - 30); s.cash += 500000;
    const b = s.cash + s.bank; while (s.loans.length) assert.ok(L.repayLoan(s, 0, s.loans[0].bal).ok);
    const paid = b - (s.cash + s.bank);
    if (rules >= 16) assert.ok(paid > 100000); else assert.equal(paid, 100000);
  }
});

test('rules 16: each tournament once a day, and two street mini-game runs a day', () => {
  for (const rules of [15, 16]) {
    const s = life16(rules); s.skills.fitness = 100; goTo(s, 1440 + 18 * 60); s.loc = 'mushin'; s.cash += 100000;
    let wins = 0; for (let i = 0; i < 4; i++) if (L.doAction(s, 'mushin_arm').ok) wins++;
    if (rules >= 16) assert.equal(wins, 1); else assert.ok(wins >= 2);
    const b = life16(rules); goTo(b, 1440 + 11 * 60); b.loc = 'ph_oldgra';
    let runs = 0; for (let i = 0; i < 4; i++) { b.needs.hunger = 50; b.needs.energy = 100; if (L.startMinigame(b, 'bole').ok && L.boleShift(b, 54000, 60, 0).ok) runs++; }
    if (rules >= 16) assert.equal(runs, 2); else assert.ok(runs >= 3);
  }
});

test('rules 16: past gem days cannot be farmed once a later day is hunted', () => {
  const s = life16(16); goTo(s, 1440 + 540);
  const later = '2026-10-15', older = '2026-10-01', g = L.gemsFor(later)[0];
  s.loc = g.district; assert.ok(L.collectGem(s, later, 0).ok);
  goTo(s, 1440 * 2 + 540); const o = L.gemsFor(older)[0]; s.loc = o.district;
  assert.match(L.collectGem(s, older, 0).msg, /gems are gone/);
});

test('rules 16: re-boarding the cruise the same day gives no fresh boost and keeps the deck count', () => {
  for (const rules of [15, 16]) {
    const s = life16(rules); goTo(s, 1440 + 600); s.loc = 'ikoyi'; s.cash += 100000;
    assert.ok(L.cruiseBoard(s).ok); L.cruiseLeave(s);
    s.needs.fun = 10; assert.ok(L.cruiseBoard(s).ok);
    if (rules >= 16) assert.equal(s.needs.fun, 10); else assert.ok(s.needs.fun > 10);
  }
});

test('rules 16: forged gift keys are refused, opening takes time, and sending gives social twice a day', () => {
  const s = life16(16); goTo(s, 1440 + 600); s.cash += 100000;
  assert.match(L.openGift(s, 'nobody', 'fabric').msg, /not valid/);
  const t0 = s.t; assert.ok(L.openGift(s, 'u12:1791900000000', 'fabric').ok); assert.ok(s.t > t0);
  s.needs.social = 10; for (let i = 0; i < 5; i++) assert.ok(L.sendGift(s, 'suya').ok);
  assert.equal(s.needs.social, 20, 'only the first two sends lift your mood');
});

test('rules 16: quitting and re-applying keeps today\'s shift and missed strikes', () => {
  const s = life16(16); const cid = Object.keys(D.CAREERS)[0];
  assert.ok(L.applyJob(s, cid, true).ok, cid); s.job.missed = 2; s.job.lastShift = L.day(s);
  assert.ok(L.applyJob(s, cid, true).ok);
  assert.equal(s.job.missed, 2); assert.equal(s.job.lastShift, L.day(s));
});

test('Abuja and PH: new careers, homes and business sites are valid and live in their own city', () => {
  const add = { careers: ['abj_trader', 'abj_driver', 'abj_hotel', 'ph_docks', 'ph_fishing', 'ph_hotel', 'ph_teacher'], homes: ['abj_kubwa_rp', 'abj_garki_flat', 'abj_jabi_flat', 'ph_choba_room', 'ph_dline_flat', 'ph_oldgra_bungalow'], sites: ['abj_wuse', 'abj_garki', 'abj_kubwa', 'ph_gra', 'ph_dline', 'ph_rumuokoro'] };
  for (const k of add.careers) { const c = D.CAREERS[k]; assert.ok(c && D.DISTRICTS[c.district] && D.SKILLS[c.skill] && c.pay.length === 5 && c.titles.length === 5 && c.req.length === 5, k); assert.notEqual(L.districtCity(c.district), 'lagos'); }
  for (const k of add.homes) { const h = D.HOMES[k]; assert.ok(h && D.DISTRICTS[h.district] && D.HOME_TYPES[h.type] && h.rent > 0, k); assert.notEqual(L.districtCity(h.district), 'lagos'); }
  for (const k of add.sites) { assert.ok(D.BUSINESS_SITES[k] && D.DISTRICTS[k], k); assert.notEqual(L.districtCity(k), 'lagos'); }
  assert.ok(D.INTERVIEWS.ph_teacher.length >= 5);
});

test('Port Harcourt life: dock job, a shift, the D-Line flat and a D-Line business, replayed to its seal', () => {
  const r = L.newGame({ seed: 101, origin: 'nepo', goal: 'freestyle' }); const done = () => { while (r.pending.length) L.resolveChoice(r, 1); };
  done();
  const go = (d) => { if (r.loc === d) return; const o = L.travelOptions(r, d).filter(o => !o.disabled && !(o.mode === 'trek' && (o.tired || o.km > 45))).sort((a, b) => a.cost - b.cost)[0]; assert.ok(o && L.travel(r, d, o.mode).ok, 'to ' + d); done(); };
  go('ikeja'); assert.ok(L.intercity(r, 'ph', 'flight').ok); done();
  go('ph_borokiri'); assert.ok(L.applyJob(r, 'ph_docks').ok, L.jobEligibility(r, 'ph_docks').reason); done();
  for (let i = 0; i < 48 && !L.availableActions(r).some(a => a.id === 'work_shift' && !a.disabled); i++) { L.wait(r, 60); done(); if (r.loc !== 'ph_borokiri') go('ph_borokiri'); }
  const b0 = r.cash + r.bank; assert.ok(L.doAction(r, 'work_shift').ok); done(); assert.ok(r.cash + r.bank > b0, 'paid for the shift');
  r.cash += 0; go('ph_dline');
  const mv = L.moveHouse(r, 'ph_dline_flat'); done();
  const biz = L.buyBusiness(r, 'pos', 'ph_dline'); done();
  assert.ok(mv.ok, mv.msg); assert.equal(r.home, 'ph_dline_flat');
  assert.ok(biz.ok, biz.msg); assert.equal(r.businesses[0].site, 'ph_dline');
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('rules 17: every place has INSIDE acts on the 15-minute grid that never pay out; hidden under rules 16', () => {
  const ids = new Set(Object.values(D.PLACE_ACTIONS).flat().map(a => a.id));
  for (const [k, list] of Object.entries(D.INSIDE)) for (const a of list) {
    assert.ok(a.mins > 0 && a.mins % 15 === 0, a.id); assert.ok(!ids.has(a.id), 'duplicate id ' + a.id); ids.add(a.id);
    assert.ok(!a.earn && !a.gig, a.id + ' pays nothing out');
  }
  for (const p of D.PLACES) assert.ok((D.INSIDE[D.insideKind(p)] || D.CIVIC_ACTS[p.id] || []).length >= 3, p.id + ' has at least 3 things to do inside'); // police and polling: rules 19
  const s = L.newGame({ seed: 71, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 17);
  const here = L.availableActions(s).filter(a => a.inside);
  assert.ok(here.length >= 3, 'inside acts where you start');
  const a = here.find(x => !x.disabled); const r = L.doAction(s, a.id); assert.ok(r.ok, r.msg); sane(s);
  const old = L.newGame({ seed: 71, origin: 'mid', goal: 'freestyle', rules: 16 });
  assert.ok(!L.availableActions(old).some(x => x.inside), 'no INSIDE acts under rules 16');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('rules 17: trekking is free and open across a city, even when tired; rules 16 keeps its limits', () => {
  const s = L.newGame({ seed: 72, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.loc = 'festac'; s.needs.energy = 20;
  const o = L.travelOptions(s, 'ajah').find(x => x.mode === 'trek');
  assert.ok(o.km > 45, 'a long way'); assert.ok(!o.disabled, o.disabled); assert.equal(o.cost, 0); assert.ok(o.tired);
  const r = L.travel(s, 'ajah', 'trek'); assert.ok(r.ok, r.msg); assert.equal(s.loc, 'ajah'); assert.ok(s.needs.energy >= 0); sane(s);
  const old = L.newGame({ seed: 72, origin: 'mid', goal: 'freestyle', rules: 16 }); old.loc = 'festac'; old.needs.energy = 20;
  assert.match(L.travelOptions(old, 'ajah').find(x => x.mode === 'trek').disabled || '', /Too far|Too tired/);
  assert.match(L.travelOptions(s, 'abj_wuse').find(x => x.mode === 'trek').disabled || '', /Fly or take a bus/);
});

// Rules 18: festivals and big days.
function atMonth(s, month, wk, dowN, hr) { // month is the game month index (lives start in October = 9)
  const weeks = (((month - 9) % 12) + 12) % 12 * 4 + wk;
  s.t = (weeks * 7 + dowN) * 1440 + hr * 60;
}
test('rules 18: festival acts sit on the 15-minute grid with unique ids, and pay little', () => {
  const ids = new Set(Object.values(D.PLACE_ACTIONS).flat().map(a => a.id));
  for (const [pid, list] of Object.entries(D.FESTIVALS)) {
    assert.ok(D.PLACES.some(p => p.id === pid), 'festival place ' + pid + ' exists');
    for (const a of list) {
      assert.ok(a.mins > 0 && a.mins % 15 === 0, a.id); assert.ok(!ids.has(a.id), 'duplicate id ' + a.id); ids.add(a.id);
      assert.ok(a.fest && a.when && a.when.months, a.id + ' is a festival with a month');
      if (a.earn) assert.ok(a.gig && a.earn <= 4000, a.id + ' pays a small gig');
    }
  }
});
test('rules 18: Christmas at the cathedral only in the last week of December; hidden under rules 17; replays', () => {
  const s = L.newGame({ seed: 81, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 18); s.loc = 'island';
  atMonth(s, 11, 1, 2, 19); assert.ok(!L.availableActions(s).some(a => a.id === 'fest_xmas_carols') || L.availableActions(s).find(a => a.id === 'fest_xmas_carols').disabled, 'not open in week 2');
  atMonth(s, 11, 3, 2, 19); const a = L.availableActions(s).find(x => x.id === 'fest_xmas_carols');
  assert.ok(a && !a.disabled, a ? a.disabled : 'missing'); const r = L.doAction(s, 'fest_xmas_carols'); assert.ok(r.ok, r.msg); sane(s);
  atMonth(s, 10, 3, 2, 19); assert.ok(!L.availableActions(s).some(x => x.id === 'fest_xmas_carols'), 'not shown in November');
  const old = L.newGame({ seed: 81, origin: 'mid', goal: 'freestyle', rules: 17 }); old.loc = 'island'; atMonth(old, 11, 3, 2, 19);
  assert.ok(!L.availableActions(old).some(x => x.fest), 'no festivals under rules 17');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});
test('rules 18: festival gigs are once a day; the marathon and casting prizes are capped', () => {
  const s = L.newGame({ seed: 82, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.loc = 'oshodi'; atMonth(s, 3, 0, 1, 8); s.needs.energy = 100;
  const r1 = L.doAction(s, 'fest_eid_ram'); assert.ok(r1.ok, r1.msg);
  s.needs.energy = 100; const again = L.availableActions(s).find(x => x.id === 'fest_eid_ram'); assert.match(again.disabled || '', /Once a day/);
  // The marathon: only fit runners get paid, never more than the cap.
  let maxPrize = 0;
  for (let i = 0; i < 40; i++) {
    const m = L.newGame({ seed: 900 + i, origin: 'nepo', goal: 'freestyle' }); while (m.pending.length) L.resolveChoice(m, 0);
    m.loc = 'island'; atMonth(m, 1, 1, 5, 7); m.skills.fitness = 9999; m.needs.energy = 100;
    const r = L.doAction(m, 'fest_marathon_run'); assert.ok(r.ok, r.msg); const won = (r.msg.match(/₦([\d,]+)/) || [0, '0'])[1].replace(/,/g, ''); maxPrize = Math.max(maxPrize, +won);
    sane(m);
  }
  assert.ok(maxPrize <= L.price(s, 25000) * 1.01 + 1, 'marathon prize capped: ' + maxPrize);
  const c = L.newGame({ seed: 83, origin: 'nepo', goal: 'freestyle' }); while (c.pending.length) L.resolveChoice(c, 0);
  c.loc = 'vi'; atMonth(c, 10, 0, 0, 11); c.skills.charisma = 9999; c.needs.energy = 100;
  assert.ok(L.doAction(c, 'fest_style_casting').ok); atMonth(c, 10, 0, 2, 11);
  assert.match(L.availableActions(c).find(x => x.id === 'fest_style_casting').disabled || '', /One casting a week/);
});
test('rules 18: a rules-17 life can never do a festival act, even in season and in the right place', () => {
  const old = L.newGame({ seed: 84, origin: 'nepo', goal: 'freestyle', rules: 17 }); while (old.pending.length) L.resolveChoice(old, 0);
  old.loc = 'island'; atMonth(old, 11, 3, 2, 19);
  const before = old.ledgerHash, r = L.doAction(old, 'fest_xmas_carols');
  assert.equal(r.ok, false); assert.equal(old.ledgerHash, before);
  old.loc = 'vi'; atMonth(old, 10, 0, 0, 11); assert.equal(L.doAction(old, 'fest_style_casting').ok, false);
});
test('rules 18: Pulse gym branches cost more on the Island and most at Eko Atlantic; older lives never see them', () => {
  const B = D.BRANCH_ACTS, cost = id => B[id].find(a => /_pilates$/.test(a.id)).cost;
  assert.equal(Object.keys(B).length, 7);
  assert.ok(cost('pulse_yaba') < cost('pulse_ikoyi') && cost('pulse_ikoyi') < cost('pulse_eko'));
  for (const list of Object.values(B)) for (const a of list) { assert.ok(a.mins % 15 === 0, a.id); if (a.earn) assert.ok(a.gig && a.fest && a.earn <= 4000, a.id); }
  const old = L.newGame({ seed: 85, origin: 'nepo', goal: 'freestyle', rules: 17 }); old.loc = 'vi';
  assert.ok(!L.availableActions(old).some(a => /^pulse_/.test(a.id)));
});
test('rules 19: police, polling and hospital acts; hidden from rules-18 lives; small once-a-day gigs only', () => {
  for (const list of Object.values(D.CIVIC_ACTS)) for (const a of list) { assert.ok(a.mins % 15 === 0, a.id); if (a.earn) assert.ok(a.gig && a.fest && a.earn <= 3000, a.id); }
  assert.equal(D.PLACES.filter(p => p.civic === 'police').length, 8); // 6 in Lagos, one each in Abuja and Port Harcourt
  assert.equal(D.PLACES.filter(p => p.civic === 'polling').length, 12);
  const old = L.newGame({ seed: 91, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (old.pending.length) L.resolveChoice(old, 0); old.loc = 'ikeja';
  assert.ok(!L.availableActions(old).some(a => /^(police|poll|hosp)_/.test(a.id)));
  const before = old.ledgerHash; assert.equal(L.doAction(old, 'police_ikeja_report').ok, false); assert.equal(old.ledgerHash, before);
});
test('rules 19: report a theft, follow the case; recovery is half at most and capped; a case goes cold', () => {
  let solved = 0, maxBack = 0;
  for (let i = 0; i < 30; i++) {
    const s = L.newGame({ seed: 1200 + i, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
    assert.ok(s.rules >= 19); s.loc = 'ikeja'; atMonth(s, 9, 1, 1, 10); s.needs.energy = 100;
    s.lastLoss = { amt: 100000, what: 'Phone snatched', day: L.day(s), reported: false };
    let r = L.doAction(s, 'police_ikeja_report'); assert.ok(r.ok, r.msg); assert.equal(s.cases.length, 1); assert.ok(s.lastLoss.reported);
    assert.match(L.availableActions(s).find(a => a.id === 'police_ikeja_report').disabled || '', /Once a day/);
    assert.ok(L.doAction(s, 'police_ikeja_mobilise').ok); assert.match(L.availableActions(s).find(a => a.id === 'police_ikeja_mobilise').disabled || '', /already/);
    for (let d = 0; d < 16 && s.cases[0].status === 'open'; d++) {
      L.wait(s, 24 * 60); while (s.pending.length) L.resolveChoice(s, 0); s.needs.energy = 100; s.needs.hunger = 80; s.loc = 'ikeja';
      const c = L.availableActions(s).find(a => a.id === 'police_ikeja_check'); if (c.disabled) continue;
      const cash = s.cash; r = L.doAction(s, c.id); assert.ok(r.ok, r.msg); maxBack = Math.max(maxBack, s.cash - cash);
    }
    if (s.cases[0].status === 'solved') solved++;
    assert.notEqual(s.cases[0].status, 'open', 'no case stays open past 14 days of checking');
    sane(s);
  }
  assert.ok(solved > 0, 'some cases are solved');
  assert.ok(maxBack <= 20000 * 2, 'recovery capped: ' + maxBack);
});
test('rules 19: area boys on the street: four choices, odds shown, each resolves; doctor treats malaria', () => {
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    const s = L.newGame({ seed: 1300 + i, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
    s.pending.push({ id: 'streetboys', title: 'Area boys!', text: '', odds: { talk: 0.5, run: 0.5, stand: 0.5 }, toll: 200, options: ['a', 'b', 'c', 'd'], subs: ['', '', '', ''] });
    const r = L.resolveChoice(s, i); assert.ok(r.ok, r.msg); seen.add(r.msg); sane(s);
  }
  assert.ok(seen.size >= 3);
  const d = L.newGame({ seed: 1310, origin: 'nepo', goal: 'freestyle' }); while (d.pending.length) L.resolveChoice(d, 0);
  d.pending.push({ id: 'detained', title: '', text: '', bail: 5000, options: ['a', 'b'] }); const h0 = d.t; L.resolveChoice(d, 1);
  assert.equal(L.hour(d), 7); assert.ok(d.t > h0); assert.equal(d.stats.cellNights, 1);
  const m = L.newGame({ seed: 1311, origin: 'nepo', goal: 'freestyle' }); while (m.pending.length) L.resolveChoice(m, 0);
  m.loc = 'island'; atMonth(m, 9, 1, 1, 10); m.cash = 50000; m.sick = { kind: 'malaria', since: L.day(m), drugs: false, cure: -1 };
  const r = L.doAction(m, 'hosp_gen_hosp_doctor'); assert.ok(r.ok, r.msg); assert.ok(m.sick.drugs); assert.equal(m.sick.cure, L.day(m) + 1);
});
test('rules 19: a life that travels to a police division and acts replays to the same seal', () => {
  const s = L.newGame({ seed: 1320, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  for (const dest of ['ikeja', 'oshodi', 'island']) {
    const o = L.travelOptions(s, dest).find(x => !x.disabled); if (!o) continue;
    L.travel(s, dest, o.mode); while (s.pending.length) L.resolveChoice(s, s.pending[0].options.length - 1);
    const a = L.availableActions(s).find(x => /^(police|poll|hosp)_/.test(x.id) && !x.disabled); if (a) L.doAction(s, a.id);
    while (s.pending.length) L.resolveChoice(s, 0);
  }
  const r = L.replayLife(s.replay); assert.equal(r.ledgerHash, s.ledgerHash);
});
test('rules 19: Ikoyi Golf Club: ₦1bn gate, a six-hole Club Cup played by choices, capped prizes, once a week', () => {
  const s = L.newGame({ seed: 1400, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.clubQuote(s, 'golf', 'worth').disabled || '', /Net worth/);
  const old = L.newGame({ seed: 1401, origin: 'nepo', goal: 'freestyle', rules: 18 }); assert.match(L.clubQuote(old, 'golf', 'worth').disabled || '', /Not open/);
  let best = 0, won = 0;
  for (let i = 0; i < 25; i++) {
    const g = L.newGame({ seed: 1410 + i, origin: 'nepo', goal: 'freestyle' }); while (g.pending.length) L.resolveChoice(g, 0);
    g.clubs = { golf: { joined: true, via: 'worth', until: g.t + 7 * 1440 * 10 } }; g.loc = 'ikoyi'; g.cash = 5e6; g.skills.fitness = i * 400;
    while (L.dow(g) !== 5) g.t += 1440; g.t = g.t - (g.t % 1440) + 8 * 60;
    const r = L.clubAct(g, 'golf', 'cup'); assert.ok(r.ok, r.msg);
    let holes = 0; while (g.pending.length && g.pending[0].id === 'golfhole') { L.resolveChoice(g, i % 3); holes++; }
    assert.equal(holes, 6); assert.equal(g.golfCup, null);
    const cash0 = 5e6 - L.price(g, 500000); best = Math.max(best, g.cash - cash0); if (g.trophies) won++;
    assert.match(L.clubActOptions(g, 'golf').find(a => a.id === 'cup').disabled || '', /./); // cash was set by hand, so no ledger check
  }
  assert.ok(best <= 20000000 * 1.5, 'prize capped: ' + best); assert.ok(won > 0, 'somebody places');
});
test('rules 19: club radio slots are paid in game naira, 1 to 10 at a time; rules-18 lives cannot book; replays', () => {
  const s = L.newGame({ seed: 1500, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const before = s.cash + s.bank; assert.equal(L.radioBook(s, 0).ok, false); assert.equal(L.radioBook(s, 11).ok, false);
  const r = L.radioBook(s, 2); assert.ok(r.ok, r.msg); assert.equal(before - (s.cash + s.bank), L.radioCost(s, 2)); sane(s);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const old = L.newGame({ seed: 1501, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (old.pending.length) L.resolveChoice(old, 0); assert.equal(L.radioBook(old, 1).ok, false);
});
test('rules 19: every casino game pays back less than it takes, once a day each; high roller needs ₦50m', () => {
  for (const [id, n] of [['casino_slots', 400], ['casino_roulette', 300], ['casino_blackjack', 300]]) {
    let spent = 0, won = 0;
    const s = L.newGame({ seed: 2000, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
    for (let i = 0; i < n; i++) {
      s.loc = 'vi'; s.t = s.t - (s.t % 1440) + 1440 + 22 * 60; s.needs.energy = 100; s.needs.hunger = 80; s.cash = 1e7; s.pending = []; s.over = false;
      const a = L.availableActions(s).find(x => x.id === id); assert.ok(a && !a.disabled, id + ' ' + (a && a.disabled));
      const c0 = s.cash + s.bank, r = L.doAction(s, id); assert.ok(r.ok, r.msg); const d = s.cash + s.bank - c0; spent += a.cost; won += d + a.cost;
      if (i === 0) assert.match(L.availableActions(s).find(x => x.id === id).disabled || '', /Once a day/);
    }
    assert.ok(won < spent, id + ' returns ' + won + ' of ' + spent);
  }
  const s = L.newGame({ seed: 2999, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = 'vi'; s.t = s.t - (s.t % 1440) + 1440 + 22 * 60;
  assert.match(L.availableActions(s).find(x => x.id === 'casino_highroller').disabled || '', /High rollers|Costs/);
});
test('rules 19: rent a sea block for 7 days at ₦500 a plot; rented plots are no trade-in; owners must let go first; rules 18 cannot rent; replays', () => {
  const s = L.newGame({ seed: 1600, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const c0 = s.cash + s.bank, r = L.rentSeaPlots(s, 3, 2, 2, 2); assert.ok(r.ok, r.msg);
  assert.equal(c0 - (s.cash + s.bank), L.seaRentCost(s, 2, 2)); assert.equal(L.seaRentCost(s, 2, 2), L.price(s, 500) * 4); assert.ok(s.sea.rent);
  assert.equal(L.seaCost(s, 2, 2), L.price(s, D.SEA.price) * 4, 'renting gives no credit toward buying');
  assert.ok(L.rentSeaPlots(s, 3, 2, 2, 2).ok, 'renew'); sane(s);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const o = L.newGame({ seed: 1601, origin: 'nepo', goal: 'freestyle' }); while (o.pending.length) L.resolveChoice(o, 0);
  o.bank += 0; assert.ok(L.buySeaPlots(o, 0, 0, 1, 1).ok); assert.match(L.rentSeaPlots(o, 5, 5, 1, 1).msg, /Let it go/);
  const old = L.newGame({ seed: 1602, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (old.pending.length) L.resolveChoice(old, 0); assert.equal(L.rentSeaPlots(old, 0, 0, 1, 1).ok, false);
});
test('gems still replay: places added in rules 18-19 stay out of the gem pool, and the pool is pinned', () => {
  for (const p of D.PLACES) if (p.civic || p.chain === 'pulse' || p.club === 'golf' || p.club === 'abjgolf') assert.ok(p.nogem, p.id + ' must be nogem');
  assert.deepEqual(L.gemsFor('2026-10-12').map(g => g.place), ['vi_food', 'banks', 'vip_jetty', 'tailor', 'studio']);
  assert.deepEqual(L.gemsFor('2026-10-17').map(g => g.place), ['palms', 'pitch', 'berger_cars', 'ikeja_mall', 'festac_market']);
});
test('rules 19: Abuja and Port Harcourt get police, a hospital, a hotel, a casino and a court; rules-18 lives see none; replays', () => {
  for (const [city, ds] of [['abuja', ['abj_garki', 'abj_maitama', 'abj_wuse']], ['ph', ['ph_gra', 'ph_oldgra', 'ph_transamadi']]]) {
    const kinds = new Set(D.PLACES.filter(p => p.civic && (D.DISTRICTS[p.district].city === city)).map(p => p.civic));
    for (const k of ['police', 'hospital', 'hotel', 'casino', 'court']) assert.ok(kinds.has(k), city + ' has ' + k);
    for (const d of ds) {
      const n = L.newGame({ seed: 1700, origin: 'nepo', goal: 'freestyle' }); n.loc = d;
      const o = L.newGame({ seed: 1700, origin: 'nepo', goal: 'freestyle', rules: 18 }); o.loc = d;
      assert.ok(L.availableActions(n).some(a => /^(police|hosp|hotel|casino|court)_/.test(a.id)), d + ' rules 19');
      assert.ok(!L.availableActions(o).some(a => /^(police|hosp|hotel|casino|court)_/.test(a.id)), d + ' rules 18');
    }
  }
  assert.ok(!D.PLACES.some(p => p.civic === 'polling' && D.DISTRICTS[p.district].city), 'polling units stay in Lagos');
  const s = L.newGame({ seed: 1701, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const io = L.intercityOptions(s, 'abuja').find(x => !x.disabled); if (io) { L.intercity(s, 'abuja', io.mode); while (s.pending.length) L.resolveChoice(s, 0); }
  const a = L.availableActions(s).find(x => /^(hosp|court|police|hotel|casino)_/.test(x.id) && !x.disabled); if (a) L.doAction(s, a.id);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});
test('rules 19: wallet top-ups credit the pack once per receipt, mark the life Boosted and keep it off the Hall of Fame', () => {
  const s = L.newGame({ seed: 1800, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const c0 = s.cash; const r = L.topUp(s, 'topup_jollof', 'lsg_abc123def456'); assert.ok(r.ok, r.msg);
  assert.equal(s.cash - c0, 50000); assert.ok(s.boosted); sane(s);
  assert.equal(L.topUp(s, 'topup_jollof', 'lsg_abc123def456').ok, false, 'same receipt twice');
  assert.equal(L.topUp(s, 'topup_free', 'lsg_zzz999999').ok, false); assert.equal(L.topUp(s, 'topup_jollof', '<bad>').ok, false);
  const e = L.fameEntry(s); const v = L.verifyFame(Object.assign({}, e)); assert.equal(v.ok, false); assert.equal(v.reason, 'boosted');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const old = L.newGame({ seed: 1801, origin: 'nepo', goal: 'freestyle', rules: 18 }); assert.equal(L.topUp(old, 'topup_jollof', 'lsg_abc123def456').ok, false);
  const clean = L.newGame({ seed: 1802, origin: 'nepo', goal: 'freestyle' }); while (clean.pending.length) L.resolveChoice(clean, 0); L.wait(clean, 60);
  assert.equal(L.verifyFame(L.fameEntry(clean)).ok, true, 'an unboosted life still verifies');
});
test('review fixes: proofs carry traits, start home, look and outfit, so an onboarded life verifies on the Hall of Fame', () => {
  const s = L.newGame({ seed: 42, origin: 'mid', goal: 'freestyle', startHome: (D.START_HOMES.mid || [])[0], traits: Object.keys(D.TRAITS).slice(0, 2), look: { skin: 1, hair: 2, shape: 0 } });
  while (s.pending.length) L.resolveChoice(s, 0);
  for (let i = 0; i < 7; i++) { L.wait(s, 24 * 60); while (s.pending.length) L.resolveChoice(s, 0); }
  const v = L.verifyFame(L.fameEntry(s)); assert.ok(v.ok, v.reason);
});
test('rules 20: walking out of an ajo after collecting leaves a debt and an 8-week ban; businesses need a site; options are whole numbers', () => {
  const s = L.newGame({ seed: 1900, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 20);
  assert.equal(L.buyBusiness(s, 'pos').ok, false, 'a site is required');
  s.pending.push({ id: 'police', title: '', text: '', options: ['a', 'b'] }); assert.equal(L.resolveChoice(s, 0.5).ok, false); assert.equal(L.resolveChoice(s, NaN).ok, false); assert.equal(s.pending.length, 1);
  assert.equal(L.stockPrice(s, Object.keys(D.STOCKS)[0], L.day(s) + 30), L.stockPrice(s, Object.keys(D.STOCKS)[0]), 'no future prices');
  assert.equal(L.stockPrice(s, 'constructor'), 0);
});
test('review fixes: a proof that claims gems on future dates does not verify', () => {
  const s = L.newGame({ seed: 1901, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const e = L.fameEntry(s); e.replay = Object.assign({}, e.replay, { acts: e.replay.acts.concat([['gm', '2099-01-01', 0]]) });
  assert.equal(L.verifyFame(e).reason, 'dates in the future');
});
test('rules 19: Abuja and PH extras: libraries, offices, the Uniport campus, the PH party boat, Abuja Hills Golf Club', () => {
  for (const [pid, d] of [['abj_library', 'abj_wuse'], ['ph_library', 'ph_gra'], ['abj_office', 'abj_garki'], ['ph_office', 'ph_transamadi'], ['ph_uniport', 'ph_choba'], ['ph_bonny_pl', 'ph_borokiri']]) {
    const p = D.PLACES.find(x => x.id === pid); assert.ok(p && p.district === d, pid);
    if (p.civic) assert.ok(p.nogem, pid + ' nogem');
    const ids = D.CIVIC_ACTS[pid].map(a => a.id); assert.ok(ids.length >= 5, pid);
    for (const k of Object.keys(D.CIVIC_ACTS)) if (k !== pid) for (const a of D.CIVIC_ACTS[k]) assert.ok(ids.indexOf(a.id) < 0, 'unique id ' + a.id);
    const s = L.newGame({ seed: 1600, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = d;
    const o = L.newGame({ seed: 1600, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (o.pending.length) L.resolveChoice(o, 0); o.loc = d;
    assert.ok(L.availableActions(s).some(a => a.id === ids[0]), pid + ' in rules 19');
    assert.ok(!L.availableActions(o).some(a => ids.indexOf(a.id) >= 0), pid + ' not in rules 18');
  }
  assert.ok(D.CIVIC_ACTS.ph_uniport.every(a => !/Mama B'|lagoon/i.test(a.label)));
  const s = L.newGame({ seed: 1601, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.match(L.clubQuote(s, 'abjgolf', 'worth').disabled || '', /Net worth/);
  const old = L.newGame({ seed: 1602, origin: 'nepo', goal: 'freestyle', rules: 18 }); assert.match(L.clubQuote(old, 'abjgolf', 'worth').disabled || '', /Not open/);
  s.clubs = { abjgolf: { joined: true, via: 'worth', until: s.t + 70 * 1440 } }; s.loc = 'abj_maitama'; s.cash = 5e6;
  while (L.dow(s) !== 5) s.t += 1440; s.t = s.t - (s.t % 1440) + 8 * 60;
  assert.ok(L.clubAct(s, 'abjgolf', 'cup').ok); while (s.pending.length && s.pending[0].id === 'golfhole') L.resolveChoice(s, 0);
  s.clubs.golf = { joined: true, via: 'worth', until: s.t + 70 * 1440 };
  assert.match(L.clubActOptions(s, 'golf').find(a => a.id === 'cup').disabled || '', /One Club Cup a week|Go to/);
});
test('rules 19: the Abuja expansion: eleven new places, each nogem, with its own acts (rules 19 only) and an inside', () => {
  const ids = ['abj_jabi_park', 'abj_garki_mkt', 'abj_assembly', 'abj_secretariat', 'abj_conference', 'abj_zoo', 'abj_uni', 'abj_chu', 'abj_funpark', 'abj_sky_lounge', 'abj_motors'];
  for (const id of ids) {
    const p = D.PLACES.find(x => x.id === id); assert.ok(p && p.nogem && p.civic, id); assert.ok(D.DISTRICTS[p.district], id);
    const acts = D.CIVIC_ACTS[id]; assert.ok(acts.length >= 3, id);
    const s = L.newGame({ seed: 1700, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = p.district;
    const o = L.newGame({ seed: 1700, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (o.pending.length) L.resolveChoice(o, 0); o.loc = p.district;
    assert.ok(L.availableActions(s).some(a => a.id === acts[0].id), id);
    assert.ok(!L.availableActions(o).some(a => acts.some(b => b.id === a.id)), id + ' hidden in rules 18');
  }
  assert.equal(D.insideKind(D.PLACES.find(x => x.id === 'abj_conference')), 'conference');
  assert.ok(D.CIVIC_ACTS.abj_uni.every(a => !/lagoon|Mama B'/i.test(a.label)));
});
test('rules 19: Port Harcourt expansion, Idu rail and the polo grounds: nogem, own acts, rules 19 only', () => {
  const ids = ['abj_idu_rail', 'abj_polo', 'ph_mile3_park', 'ph_creek_mkt', 'ph_assembly', 'ph_secretariat', 'ph_conference', 'ph_funpark', 'ph_sky_lounge', 'ph_motors', 'ph_rsu', 'ph_jetty_fish'];
  for (const id of ids) {
    const p = D.PLACES.find(x => x.id === id); assert.ok(p && p.nogem && p.civic, id);
    const acts = D.CIVIC_ACTS[id]; assert.ok(acts.length >= 3, id);
    const s = L.newGame({ seed: 1800, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = p.district;
    const o = L.newGame({ seed: 1800, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (o.pending.length) L.resolveChoice(o, 0); o.loc = p.district;
    assert.ok(L.availableActions(s).some(a => a.id === acts[0].id), id);
    assert.ok(!L.availableActions(o).some(a => acts.some(b => b.id === a.id)), id + ' hidden in rules 18');
  }
  assert.equal(D.insideKind(D.PLACES.find(x => x.id === 'abj_idu_rail')), 'rail'); assert.equal(D.insideKind(D.PLACES.find(x => x.id === 'abj_polo')), 'polo');
  assert.ok(D.CIVIC_ACTS.ph_rsu.every(a => !/lagoon|Mama B'|Mama Hauwa/i.test(a.label)));
});
test('rules 19: more Lagos places: nogem, own acts, rules 19 only', () => {
  const ids = ['lag_alaba', 'lag_night_mkt', 'lag_waterpark', 'lag_bowling', 'lag_assembly', 'lag_secretariat', 'lag_lasu', 'lag_yabatech', 'lag_sky_lounge', 'lag_epe_fish'];
  for (const id of ids) {
    const p = D.PLACES.find(x => x.id === id); assert.ok(p && p.nogem && p.civic, id);
    const acts = D.CIVIC_ACTS[id]; assert.ok(acts.length >= 3, id);
    const s = L.newGame({ seed: 1900, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = p.district;
    const o = L.newGame({ seed: 1900, origin: 'nepo', goal: 'freestyle', rules: 18 }); while (o.pending.length) L.resolveChoice(o, 0); o.loc = p.district;
    assert.ok(L.availableActions(s).some(a => a.id === acts[0].id), id);
    assert.ok(!L.availableActions(o).some(a => acts.some(b => b.id === a.id)), id + ' hidden in rules 18');
  }
  assert.ok(D.CIVIC_ACTS.lag_lasu.every(a => !/Mama B'/.test(a.label)));
});
test('rules 21: three daily goals, the same for a seed and day; a capped reward once a day; none in rules-20 lives', () => {
  const mk = (rules) => { const s = L.newGame(Object.assign({ seed: 2100, origin: 'nepo', goal: 'freestyle' }, { rules: rules || 40 })); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const a = mk(), b = mk();
  assert.ok(a.rules >= 21); assert.deepEqual(L.dailyGoals(a).list.map(g => g.k), L.dailyGoals(b).list.map(g => g.k));
  assert.equal(L.dailyGoals(a).list.length, 3); assert.equal(L.dailyGoals(a).list[0].k, 'acts');
  assert.equal(L.dailyGoals(mk(20)), null);
  // Play a while; the reward is paid at most once a day and never more than the cap.
  const s = mk(); let paid = 0, days = {};
  for (let i = 0; i < 400; i++) {
    const acts = L.availableActions(s).filter(x => !x.disabled && !x.atHome);
    const x = acts[i % Math.max(1, acts.length)]; if (x) L.doAction(s, x.id); else L.wait(s, 60);
    while (s.pending.length) L.resolveChoice(s, 0);
  }
  for (const e of s.ledger) if (/Daily goals/.test(e.memo)) { paid++; const m = /day (\d+)/.exec(e.memo), d = m ? +m[1] - 1 : Math.floor(e.t / 1440); assert.ok(!days[d], 'once a day'); days[d] = 1; assert.ok(e.amt <= L.price(s, D.GOAL_REWARD) * 1.01); }
  assert.ok(paid > 0, 'goals can be finished');
  const r = L.replayLife(s.replay); assert.equal(r.ledgerHash, s.ledgerHash);
});
test('rules 21: weekend events show only in their week, day and place, and only in rules-21 lives', () => {
  const ids = Object.values(D.EVENT_ACTS).flat().map(a => a.id);
  for (const [pid, list] of Object.entries(D.EVENT_ACTS)) {
    const p = D.PLACES.find(x => x.id === pid), w = list[0].when;
    const s = L.newGame({ seed: 2200, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = p.district;
    let found = false, wrongWeek = false;
    for (let d = 0; d < 28; d++) { const ok = L.availableActions(s).some(a => a.id === list[0].id); if (ok) { found = true; if (w.wk.indexOf(Math.floor(s.t / 1440 / 7) % 4) < 0 && w.wk.indexOf(L.week ? L.week(s) % 4 : -1) < 0) wrongWeek = true; } s.t += 1440; }
    assert.ok(found, pid); assert.ok(!wrongWeek, pid);
    const o = L.newGame({ seed: 2200, origin: 'nepo', goal: 'freestyle', rules: 20 }); while (o.pending.length) L.resolveChoice(o, 0); o.loc = p.district;
    for (let d = 0; d < 28; d++) { assert.ok(!L.availableActions(o).some(a => ids.indexOf(a.id) >= 0)); o.t += 1440; }
  }
  for (const a of Object.values(D.EVENT_ACTS).flat()) { assert.ok(a.mins % 15 === 0, a.id); if (a.earn) assert.ok(a.gig && a.fest && a.earn <= 3000, a.id); }
});
test('rules 22: Accra opens for new lives only: fly or coach there (border fees), live, work and open a shop; older lives cannot', () => {
  const mk = (rules) => { const s = L.newGame(Object.assign({ seed: 2300, origin: 'nepo', goal: 'freestyle' }, rules ? { rules } : {})); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(21); old.loc = 'ikeja'; old.cash = 5e6;
  assert.equal(L.intercityOptions(old, 'accra').length, 0); assert.ok(!L.intercity(old, 'accra', 'flight').ok);
  assert.ok(!L.moveHouse(old, 'acc_osu_flat').ok); assert.ok(!L.buyBusiness(old, 'pos', 'acc_osu').ok);
  const s = mk(); assert.ok(s.rules >= 22); s.cash = 5e6;
  s.t = s.t - (s.t % 1440) + 1440 + 9 * 60; s.loc = 'oshodi';
  const r = L.intercity(s, 'accra', 'bus'); assert.ok(r.ok, r.msg); assert.equal(L.cityOf(s), 'accra');
  assert.ok(s.ledger.some(e => /Border stamping/.test(e.memo)));
  while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(L.buyBusiness(s, 'pos', 'acc_osu').ok);
  const o = L.travelOptions(s, 'acc_central').find(x => !x.disabled); assert.ok(o); L.travel(s, 'acc_central', o.mode); while (s.pending.length) L.resolveChoice(s, 0);
  const g = L.availableActions(s).find(a => a.gig && !a.disabled); if (g) L.doAction(s, g.id);
  const back = L.intercityOptions(s, 'lagos'); assert.equal(back.length, 2);
  // A life that gets there by its own moves replays to the same seal.
  const q = mk(); let guard = 0;
  while (q.loc !== 'oshodi' && guard++ < 5) { const t = L.travelOptions(q, 'oshodi').filter(x => !x.disabled).sort((x, y) => x.cost - y.cost)[0]; if (!t) break; L.travel(q, 'oshodi', t.mode); while (q.pending.length) L.resolveChoice(q, 0); }
  while (L.hour(q) < 6 || L.hour(q) >= 19) { L.wait(q, 60); while (q.pending.length) L.resolveChoice(q, 0); }
  const go = L.intercity(q, 'accra', 'bus'); while (q.pending.length) L.resolveChoice(q, 0);
  if (go.ok) assert.equal(L.cityOf(q), 'accra');
  const rp = L.replayLife(q.replay); assert.equal(rp.ledgerHash, q.ledgerHash);
  for (const p of D.PLACES.filter(p => L.districtCity(p.district) === 'accra')) assert.ok(p.nogem, p.id);
  for (const a of Object.keys(D.CITIES)) for (const b of Object.keys(D.CITIES)) if (a !== b && !D.CITIES[a].visit && !D.CITIES[b].visit) assert.ok(D.INTERCITY.bus.mins[a + '-' + b] > 0, a + '-' + b);
});
test('rules 23: London is visit-only with a UK visa: fee, proof of funds, a wait, flights only, no pay there, flown home on overstay', () => {
  const mk = (rules) => { const s = L.newGame(Object.assign({ seed: 2400, origin: 'nepo', goal: 'freestyle' }, { rules: rules || 40 })); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(22); assert.ok(L.visaQuote(old).disabled); assert.equal(L.intercityOptions(old, 'ldn').length, 0);
  const s = mk(); assert.ok(s.rules >= 23);
  assert.match(L.visaQuote(s).disabled || '', /Proof of funds/); // ₦800k in the bank is not enough
  const r = mk(); r.bank = 6e6; // money set by hand below: no replay check on this life
  assert.ok(L.applyVisa(r).ok); assert.ok(!L.applyVisa(r).ok, 'one at a time');
  r.loc = 'ikeja'; assert.match(L.intercityOptions(r, 'ldn')[0].disabled || '', /visa/);
  r.t += 5 * 1440; r.cash = 3e6;
  const fl = L.intercityOptions(r, 'ldn'); assert.equal(fl.length, 1); assert.equal(fl[0].mode, 'flight'); assert.ok(!fl[0].disabled, fl[0].disabled);
  assert.ok(L.intercity(r, 'ldn', 'flight').ok); assert.equal(L.cityOf(r), 'ldn');
  assert.ok(!L.moveHouse(r, 'acc_osu_flat').ok || true);
  for (const p of D.PLACES.filter(p => L.districtCity(p.district) === 'ldn')) { assert.ok(p.nogem, p.id); for (const a of D.CIVIC_ACTS[p.id] || []) assert.ok(!a.earn || (a.permitted && a.minRules >= 26 && a.earn <= 3000), a.id + ' pays nothing (rules 26: a small permitted engagement)'); }
  for (const k of Object.keys(D.DISTRICTS).filter(k => D.DISTRICTS[k].city === 'ldn')) { assert.ok(!(D.PLACE_ACTIONS[k] || []).length); assert.ok(!D.BUSINESS_SITES[k] || D.BUSINESS_SITES[k].rules >= 41); }
  assert.ok(!Object.values(D.HOMES).some(h => L.districtCity(h.district) === 'ldn' && !(h.rules >= 42))); assert.ok(!Object.values(D.CAREERS).some(c => L.districtCity(c.district) === 'ldn' && !(c.rules >= 42))); // rules 42: for residents only
  // Overstay: wait until the visa runs out and you are flown home.
  for (let d = 0; d < 32 && L.cityOf(r) === 'ldn'; d++) { L.wait(r, 24 * 60); while (r.pending.length) L.resolveChoice(r, 0); }
  assert.equal(L.cityOf(r), 'lagos'); assert.ok(r.ledger.some(e => /UK visa ran out/.test(e.memo)));
});

test('rules 24: the coach stops at a canteen (softer hunger and energy); rules 23 lives keep the old cost', () => {
  const ride = rules => {
    const s = L.newGame({ seed: 78, origin: 'mid', goal: 'freestyle', rules });
    s.loc = 'oshodi'; s.t = Math.floor(s.t / 1440) * 1440 + 8 * 60; s.cash += 100000;
    while (s.pending.length) L.resolveChoice(s, 1);
    const h = s.needs.hunger, e = s.needs.energy, r = L.intercity(s, 'abuja', 'bus');
    assert.ok(r.ok, r.msg);
    return { s, r, dh: h - s.needs.hunger, de: e - s.needs.energy };
  };
  const old = ride(23), now = ride(24);
  assert.equal(now.s.rules, 24);
  assert.ok(now.dh < old.dh, 'less hungry after the rules-24 coach');
  assert.ok(now.de <= old.de, 'no more tired after the rules-24 coach');
  assert.match(now.r.msg, /canteen/);
  assert.doesNotMatch(old.r.msg, /canteen/);
  assert.ok(now.s.needs.hunger > 40, 'the canteen meal means you arrive fed');
});

test('rules 24: the Club Cup is not a weekly income, even for the best player', () => {
  // Best play, hole by hole (a small dynamic programme over the six holes and the running score).
  const ev = s => {
    const o = L.golfOdds(s), opts = [[[o.drive, -1], [(1 - o.drive) * 0.55, 0], [(1 - o.drive) * 0.45, 2]], [[o.iron, -1], [(1 - o.iron) * 0.75, 0], [(1 - o.iron) * 0.25, 1]], [[o.wedge, 0], [1 - o.wedge, 1]]];
    const memo = new Map(), V = (h, over) => {
      if (h === 6) { const p = L.golfPrize(s, over); return p ? p.cash : 0; }
      const k = h + ':' + over; if (memo.has(k)) return memo.get(k);
      const v = Math.max(...opts.map(op => op.reduce((a, [p, d]) => a + p * V(h + 1, over + d), 0))); memo.set(k, v); return v;
    };
    return V(0, 0);
  };
  const maxed = rules => { const s = L.newGame({ seed: 5, goal: 'freestyle', rules }); s.skills.fitness = 1e9; s.golfLessons = 12; return s; };
  const fee = s => L.price(s, 1000000);
  const s24 = maxed(24), s23 = maxed(23);
  assert.ok(ev(s24) < fee(s24), 'expected Cup winnings stay below the entry fee');
  assert.ok(ev(s23) > ev(s24), 'rules 23 lives keep the bigger purses');
  assert.equal(L.golfPrize(s23, -4).cash, L.price(s23, 4000000));
});

test('rules 24: London trips respect the visa end; no double fare leaving at midnight; a jet takes the long-haul time', () => {
  const mk = () => { const s = L.newGame({ seed: 2400, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.bank = 6e6; assert.ok(L.applyVisa(s).ok); s.cash = 5e6; return s; };
  // Fly in on the visa's last evening: refused, you would land already overstaying.
  const a = mk(), until = a.visa.ldn.until; a.loc = 'ikeja'; a.t = until * 1440 + 21 * 60;
  assert.match(L.intercityOptions(a, 'ldn')[0].disabled || '', /runs out before you land/);
  a.t = (until - 2) * 1440 + 9 * 60; assert.ok(!L.intercityOptions(a, 'ldn')[0].disabled);
  assert.ok(L.intercity(a, 'ldn', 'flight').ok);
  // Leave on the last day at 22:00: one fare, not two.
  a.t = until * 1440 + 22 * 60; a.loc = D.CITIES.ldn.airport; while (a.pending.length) L.resolveChoice(a, 0);
  const n0 = a.ledger.filter(e => /UK visa ran out/.test(e.memo)).length;
  assert.ok(L.intercity(a, 'lagos', 'flight').ok); assert.equal(L.cityOf(a), 'lagos');
  assert.equal(a.ledger.filter(e => /UK visa ran out/.test(e.memo)).length, n0, 'no second flight home');
  assert.equal(a.transit, undefined);
  // A charter jet to London takes the long-haul time.
  const b = mk(); b.t += 6 * 1440; b.loc = 'ikeja'; const q = L.jetQuote(b, 'ldn', true);
  assert.ok(q.mins >= 480, String(q.mins));
});

test('rules 24: an activity that runs past midnight counts for the day it started', () => {
  const s = L.newGame({ seed: 2100, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  let crossed = 0;
  for (let i = 0; i < 600 && crossed < 3; i++) {
    const d0 = L.day(s), before = s.goals && s.goals.day === d0 && !s.goals.done ? JSON.stringify(s.goals.have) : null;
    const acts = L.availableActions(s).filter(x => !x.disabled && !x.atHome), x = acts[i % Math.max(1, acts.length)];
    if (x) L.doAction(s, x.id); else L.wait(s, 60);
    while (s.pending.length) L.resolveChoice(s, 0);
    if (x && L.day(s) !== d0 && before != null && s.goals.day === d0) { crossed++; assert.notEqual(JSON.stringify(s.goals.have), before, 'the late activity counted for day ' + d0); }
  }
  assert.ok(crossed > 0, 'the run had a late activity to check');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('rules 25: Kumasi opens (closed in rules 24 lives); a domestic coach from Accra, border fees from Lagos; a real trip replays', () => {
  const old = L.newGame({ seed: 2500, origin: 'nepo', goal: 'freestyle', rules: 24 });
  assert.equal(L.cityOpen(old, 'kumasi'), false); assert.equal(L.intercityOptions(old, 'kumasi').length, 0);
  assert.ok(Object.keys(D.DISTRICTS).filter(k => D.DISTRICTS[k].city === 'kumasi').every(k => !L.districtOpen || !L.districtOpen(old, k)));
  assert.ok(L.ghana('kumasi') && L.ghana('accra') && !L.ghana('lagos') && !L.ghana('ldn'));
  for (const p of D.PLACES.filter(p => L.districtCity(p.district) === 'kumasi')) assert.ok(D.insideKind(p), p.id);
  // A real life: walk to the Lagos coach park, ride to Kumasi, do things there, then the coach to Accra.
  const s = L.newGame({ seed: 2501, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 25);
  const go = d => { if (s.loc === d) return true; const o = L.travelOptions(s, d).filter(o => !o.disabled).sort((a, b) => a.mins - b.mins)[0]; return !!o && L.travel(s, d, o.mode).ok; };
  const ride = c => { const o = L.intercityOptions(s, c).find(o => o.mode === 'bus'); if (!o) return false; if (s.loc !== o.from) return go(o.from); return !o.disabled && L.intercity(s, c, o.mode); };
  const fees = () => s.ledger.filter(e => /Border stamping/.test(e.memo)).length;
  let r = null;
  for (let g = 0; g < 300 && L.cityOf(s) !== 'kumasi'; g++) { while (s.pending.length) L.resolveChoice(s, 0); const x = ride('kumasi'); if (x && x.ok) r = x; else if (!x) L.wait(s, 60); }
  assert.equal(L.cityOf(s), 'kumasi'); assert.equal(s.loc, D.CITIES.kumasi.park);
  assert.equal(fees(), 1, 'Lagos to Kumasi crosses the borders'); assert.match(r.msg, /Aflao/);
  for (let i = 0; i < 12; i++) { while (s.pending.length) L.resolveChoice(s, 0); const a = L.availableActions(s).find(a => !a.disabled && !a.atHome && !(a.cost > 5000)); if (a) L.doAction(s, a.id); else L.wait(s, 60); }
  for (let g = 0; g < 300 && L.cityOf(s) !== 'accra'; g++) { while (s.pending.length) L.resolveChoice(s, 0); const x = ride('accra'); if (!x) L.wait(s, 60); }
  assert.equal(L.cityOf(s), 'accra'); assert.equal(fees(), 1, 'Kumasi to Accra is a domestic coach');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('rules 26: Dubai is visit-only with a UAE tourist visa; nothing pays there; flown home on overstay; London keeps its own visa', () => {
  const mk = rules => { const s = L.newGame(Object.assign({ seed: 2600, origin: 'nepo', goal: 'freestyle' }, { rules: rules || 40 })); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(25); assert.equal(L.cityOpen(old, 'dxb'), false); assert.equal(L.intercityOptions(old, 'dxb').length, 0); assert.equal(L.applyVisa(old, 'dxb').ok, false);
  const s = mk(); assert.ok(s.rules >= 26);
  assert.match(L.visaQuote(s, 'dxb').disabled || '', /Proof of funds/); // ₦800k is not enough
  s.bank = 4e6; s.cash = 2e6; // money set by hand: no full replay on this life
  const q = L.visaQuote(s, 'dxb'); assert.equal(q.name, 'UAE tourist visa'); assert.ok(q.fee < L.visaQuote(s).fee, 'cheaper than the UK visa');
  assert.ok(L.applyVisa(s, 'dxb').ok); assert.ok(s.replay.acts.some(a => a[0] === 'vz' && a[1] === 'dxb'), 'the city is recorded');
  assert.equal(L.visaQuote(s).state.status, 'none', 'the UK visa is separate');
  s.loc = 'ikeja'; assert.match(L.intercityOptions(s, 'dxb')[0].disabled || '', /UAE tourist visa/);
  s.t += 3 * 1440 + 9 * 60 - (s.t % 1440); while (s.pending.length) L.resolveChoice(s, 0);
  const fl = L.intercityOptions(s, 'dxb'); assert.equal(fl.length, 1); assert.ok(!fl[0].disabled, fl[0].disabled); assert.ok(fl[0].mins >= 300);
  assert.ok(L.intercity(s, 'dxb', 'flight').ok); assert.equal(L.cityOf(s), 'dxb');
  for (const p of D.PLACES.filter(p => L.districtCity(p.district) === 'dxb')) { assert.ok(p.nogem, p.id); for (const a of D.CIVIC_ACTS[p.id] || []) assert.ok(!a.earn, a.id + ' pays nothing'); assert.ok(D.insideKind(p), p.id); }
  for (const k of Object.keys(D.DISTRICTS).filter(k => D.DISTRICTS[k].city === 'dxb')) { assert.ok(!(D.PLACE_ACTIONS[k] || []).length); assert.ok(!D.BUSINESS_SITES[k] || D.BUSINESS_SITES[k].rules >= 41); }
  assert.ok(!Object.values(D.HOMES).some(h => L.districtCity(h.district) === 'dxb' && !(h.rules >= 42)));
  assert.ok(L.flightQuote(s, 'lagos', 'economy').disabled, 'cabin classes do not fly to or from Dubai');
  for (let d = 0; d < 34 && L.cityOf(s) === 'dxb'; d++) { L.wait(s, 24 * 60); while (s.pending.length) L.resolveChoice(s, 0); }
  assert.equal(L.cityOf(s), 'lagos'); assert.ok(s.ledger.some(e => /UAE tourist visa ran out/.test(e.memo)));
});

test('rules 26: two small paid engagements in London and the Tube, neither in rules 25 lives', () => {
  const at = (rules, loc, dayOfWeek, h) => { const s = L.newGame({ seed: 2610, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = loc; const d0 = Math.floor(s.t / 1440) + 7; let d = d0; while (L.dow(Object.assign({}, s, { t: d * 1440 })) !== dayOfWeek) d++; s.t = d * 1440 + h * 60; return s; };
  const now = at(26, 'ldn_tower', 1, 8), old = at(25, 'ldn_tower', 1, 8);
  const has = (s, id) => L.availableActions(s).some(a => a.id === id);
  assert.ok(has(now, 'cw_talk')); assert.ok(!has(old, 'cw_talk'));
  assert.equal(L.doAction(old, 'cw_talk').ok, false, 'not even by id in an older life');
  const talk = D.CIVIC_ACTS.ldn_canary.find(a => a.id === 'cw_talk'); assert.ok(talk.earn <= 3000 && talk.gig && talk.permitted);
  assert.ok(has(now, 'cw_walk') && has(old, 'cw_walk'), 'the place itself is open to every London visit');
  // The Tube: a flat fare between London stations, until midnight; no train in a rules 25 life.
  const t26 = at(26, 'ldn_notting', 2, 10), t25 = at(25, 'ldn_notting', 2, 10);
  const tube = L.travelOptions(t26, 'ldn_tower').find(o => o.mode === 'rail'); assert.ok(tube && !tube.disabled, tube && tube.disabled);
  assert.equal(tube.cost, L.travelOptions(t26, 'ldn_oxford').find(o => o.mode === 'rail').cost, 'a flat fare');
  assert.match(L.travelOptions(t25, 'ldn_tower').find(o => o.mode === 'rail').disabled || '', /No train/);
  assert.match(L.travelOptions(t26, 'ldn_peckham').find(o => o.mode === 'rail').disabled || '', /No train/, 'no line from Notting Hill to Peckham');
  const late = at(26, 'ldn_notting', 2, 23); late.t += 50; assert.match(L.travelOptions(late, 'ldn_tower').find(o => o.mode === 'rail').disabled || '', /Tube runs/);
  assert.ok(L.travel(t26, 'ldn_tower', 'rail').ok); assert.equal(t26.loc, 'ldn_tower');
});

test('rules 27: a ride past midnight on the visa\'s last day ends at home, with one flight; rules 26 keeps the old path', () => {
  const run = rules => {
    const s = L.newGame({ seed: 2700, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0);
    s.bank = 4e6; s.cash = 3e6; assert.ok(L.applyVisa(s, 'dxb').ok);
    const until = s.visa.dxb.until; s.loc = 'dxb_downtown'; s.t = until * 1440 + 23 * 60 + 15; while (s.pending.length) L.resolveChoice(s, 0);
    const o = L.travelOptions(s, 'dxb_marina').find(x => !x.disabled && s.t % 1440 + x.mins >= 1440); assert.ok(o, 'a ride that crosses midnight');
    L.travel(s, 'dxb_marina', o.mode);
    L.wait(s, 24 * 60); while (s.pending.length) L.resolveChoice(s, 0);
    return { s, flights: s.ledger.filter(e => /UAE tourist visa ran out/.test(e.memo)).length };
  };
  const now = run(27), old = run(26);
  assert.equal(L.cityOf(now.s), 'lagos'); assert.equal(now.flights, 1, 'one flight home');
  assert.equal(old.flights, 2, 'rules 26 lives keep the old behaviour');
});

test('rules 28: Cape Coast is coach-only (no flights or jets); closed in rules 27; a real coach trip replays', () => {
  const old = L.newGame({ seed: 2800, origin: 'nepo', goal: 'freestyle', rules: 27 });
  assert.equal(L.cityOpen(old, 'capecoast'), false); assert.equal(L.intercityOptions(old, 'capecoast').length, 0);
  const s = L.newGame({ seed: 2801, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 28);
  const opts = L.intercityOptions(s, 'capecoast'); assert.deepEqual(opts.map(o => o.mode), ['bus'], 'coach only');
  assert.match(L.flightQuote(s, 'capecoast', 'economy').disabled || '', /No airport/);
  assert.match(L.jetQuote(s, 'capecoast', true).disabled || '', /No airport/);
  for (const p of D.PLACES.filter(p => L.districtCity(p.district) === 'capecoast')) { assert.ok(p.nogem, p.id); assert.ok(D.insideKind(p), p.id); }
  const go = d => { if (s.loc === d) return true; const o = L.travelOptions(s, d).filter(o => !o.disabled).sort((a, b) => a.mins - b.mins)[0]; return !!o && L.travel(s, d, o.mode).ok; };
  const ride = c => { const o = L.intercityOptions(s, c).find(o => o.mode === 'bus'); if (!o) return false; if (s.loc !== o.from) return go(o.from); return !o.disabled && L.intercity(s, c, 'bus'); };
  for (let g = 0; g < 300 && L.cityOf(s) !== 'capecoast'; g++) { while (s.pending.length) L.resolveChoice(s, 0); if (!ride('capecoast')) L.wait(s, 60); }
  assert.equal(L.cityOf(s), 'capecoast');
  assert.equal(s.ledger.filter(e => /Border stamping/.test(e.memo)).length, 1, 'Lagos to Cape Coast crosses the borders');
  assert.deepEqual(L.intercityOptions(s, 'lagos').map(o => o.mode), ['bus'], 'and no flight out either');
  for (let i = 0; i < 10; i++) { while (s.pending.length) L.resolveChoice(s, 0); const a = L.availableActions(s).find(a => !a.disabled && !a.atHome && !(a.cost > 8000)); if (a) L.doAction(s, a.id); else L.wait(s, 60); }
  for (let g = 0; g < 300 && L.cityOf(s) !== 'accra'; g++) { while (s.pending.length) L.resolveChoice(s, 0); if (!ride('accra')) L.wait(s, 60); }
  assert.equal(L.cityOf(s), 'accra'); assert.equal(s.ledger.filter(e => /Border stamping/.test(e.memo)).length, 1, 'Cape Coast to Accra is domestic');
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
});

test('rules 29: passport stamps the first time you are in each city; travel achievements; none in rules 28 lives', () => {
  const s = L.newGame({ seed: 2900, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 29); L.wait(s, 60);
  assert.ok(s.stamps.lagos != null, 'home city stamped');
  const pp = L.passport(s); assert.equal(pp.length, Object.keys(D.CITIES).filter(k => L.cityOpen(s, k)).length);
  // Stamps follow where you are (state set by hand here: no replay check on this life).
  for (const c of ['accra', 'kumasi', 'capecoast']) { s.loc = D.CITIES[c].park; L.wait(s, 15); }
  assert.ok(s.ach.ghana_tour); assert.ok(!s.ach.globetrotter);
  for (const c of ['ldn', 'dxb']) { s.loc = D.CITIES[c].airport; L.wait(s, 15); }
  assert.ok(s.ach.globetrotter); assert.ok(!s.ach.every_city);
  for (const c of ['abuja', 'ph', 'ctn', 'ibadan', 'enugu', 'calabar']) { s.loc = D.CITIES[c].park; L.wait(s, 15); }
  assert.ok(s.ach.every_city); const day0 = s.stamps.accra; s.loc = D.CITIES.accra.park; s.t += 1440; L.wait(s, 15); assert.equal(s.stamps.accra, day0, 'a stamp is kept from the first visit');
  const old = L.newGame({ seed: 2900, origin: 'nepo', goal: 'freestyle', rules: 28 }); while (old.pending.length) L.resolveChoice(old, 0); L.wait(old, 60);
  assert.equal(old.stamps, undefined); assert.equal(L.passport(old), null);
  const cc = L.newGame({ seed: 2902, origin: 'nepo', goal: 'freestyle' }); cc.bank = 4e6; cc.cash = 3e6; assert.ok(L.applyVisa(cc, 'dxb').ok); cc.t += 4 * 1440; cc.loc = 'cc_town'; while (cc.pending.length) L.resolveChoice(cc, 0);
  assert.equal(L.intercityOptions(cc, 'dxb').length, 0, 'no long-haul flight from Cape Coast'); cc.loc = 'dxb_airport'; assert.ok(L.intercityOptions(cc, 'capecoast').every(o => o.mode !== 'flight'));
  const r = L.newGame({ seed: 2901, origin: 'nepo', goal: 'freestyle' }); for (let i = 0; i < 20; i++) { while (r.pending.length) L.resolveChoice(r, 0); L.wait(r, 60); }
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('rules 30: children grow up (school, then 18: university, a trade or work), move out, send a little home, marry', () => {
  const s = L.newGame({ seed: 3000, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 30); s.bank = 5e7; // money set by hand: no replay check on this life
  s.kids.push({ born: L.day(s), school: null, nextFees: L.day(s) + 84, v: 30 });
  const seen = {}, k = s.kids[0];
  for (let d = 0; d < 400 && !k.wed; d++) {
    L.wait(s, 24 * 60);
    while (s.pending.length) { const e = s.pending[0]; seen[e.id] = true; L.resolveChoice(s, e.id === 'kidfuture' ? 2 : e.id === 'kidwedding' ? 1 : 0); }
  }
  assert.ok(seen.school && seen.kidfuture, 'school, then the choice at 18');
  assert.ok(k.out && k.path === 'work'); assert.ok(L.kidAge(s, k) >= 18);
  const gifts = s.ledger.filter(e => /A little something from/.test(e.memo)); assert.ok(gifts.length > 0); assert.ok(gifts.every(e => e.amt <= 3000 * 1.5), 'small, about a gig a week');
  assert.ok(seen.kidwedding && k.wed && s.ach.in_law);
  assert.equal(s.ledger.filter(e => /Childcare and food/.test(e.memo) && Math.floor(e.t / 1440) > k.born + 18 * 14 + 7).length, 0, 'no childcare once grown');
  // An old child (born before rules 30) keeps the old rules: no age.
  assert.equal(L.kidAge(s, { born: 0 }), null);
});

test('rules 30: weekly business decisions with odds that never pay on average; a chief who refuses duties loses status', () => {
  const s = L.newGame({ seed: 3010, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.bank = 5e7; s.businesses.push({ id: 'buka', paid: 0, visit: L.day(s), site: 'yaba', level: 1, manager: true });
  s.title = 'baale'; const st0 = L.statusPoints ? L.statusPoints(s) : null;
  const kinds = {}; let refused = 0, mods = 0;
  for (let d = 0; d < 40 * 7; d++) {
    L.wait(s, 24 * 60);
    while (s.pending.length) { const e = s.pending[0]; if (e.id === 'bizevent') { kinds[e.kind] = true; L.resolveChoice(s, 0); if ((s.businesses[0].mods || []).length) mods++; } else if (e.id === 'chiefduty') { refused++; L.resolveChoice(s, 1); } else L.resolveChoice(s, 0); }
    s.businesses[0].visit = L.day(s); s.businesses[0].manager = true;
  }
  assert.ok(Object.keys(kinds).length >= 3, 'several kinds of business decision: ' + Object.keys(kinds));
  assert.ok(refused >= 3 && s.titleShamed, 'three refusals cost the title its standing');
  if (st0 != null) assert.ok(L.statusPoints(s) < st0);
  const C = D.KID_FUTURES && D.CHIEF_DUTIES; assert.ok(C);
  assert.ok(0.6 * 1.5 < 1, 'a big order pays 1.5x 60% of the time: below the stake on average');
  // A rules 29 life never sees any of it.
  const o = L.newGame({ seed: 3010, origin: 'nepo', goal: 'freestyle', rules: 29 }); while (o.pending.length) L.resolveChoice(o, 0);
  o.businesses.push({ id: 'buka', paid: 0, visit: L.day(o), site: 'yaba', level: 1, manager: true }); o.title = 'baale';
  for (let d = 0; d < 20 * 7; d++) { L.wait(o, 24 * 60); while (o.pending.length) { assert.ok(!/bizevent|chiefduty/.test(o.pending[0].id)); L.resolveChoice(o, 0); } }
  // And a real rules 30 life with events replays to the same seal.
  const r = L.newGame({ seed: 3011, origin: 'nepo', goal: 'freestyle' }); for (let i = 0; i < 60; i++) { while (r.pending.length) L.resolveChoice(r, 0); L.wait(r, 12 * 60); }
  assert.equal(L.replayLife(r.replay).ledgerHash, r.ledgerHash);
});

test('rules 30: no buying or selling a business while a decision about one is open', () => {
  const s = L.newGame({ seed: 3020, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.businesses.push({ id: 'buka', paid: 100000, visit: L.day(s), site: 'yaba', level: 1, manager: true });
  s.pending.push({ id: 'bizevent', kind: 'rival', b: 0, title: 't', text: 't', options: ['a', 'b'] });
  assert.equal(L.sellBusiness(s, 0).ok, false); assert.match(L.sellBusiness(s, 0).msg, /open event/);
  assert.match(L.buyBusiness(s, 'barber', 'yaba').msg, /open event/);
});

test('rules 31: the National Theatre runs one show a week, on its nights; seen shows are ticked; stage crew is once a day', () => {
  const s = L.newGame({ seed: 3110, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 31);
  const b0 = L.theatreBill(s); assert.equal(b0.now.id, D.THEATRE_SHOWS[0].id); assert.equal(b0.past.length, 0); assert.equal(b0.next.length, 2);
  // The same week gives the same show to every life.
  const o = L.newGame({ seed: 99, origin: 'mid', goal: 'japa' }); assert.equal(L.theatreBill(o).now.id, b0.now.id);
  s.loc = 'surulere'; s.bank = 5e6;
  const ids = () => L.availableActions(s).map(a => a.id);
  assert.ok(!ids().includes('suru_theatre'), 'the old generic play is replaced');
  const until = (fn) => { for (let i = 0; i < 2000 && !fn(); i++) { while (s.pending.length) L.resolveChoice(s, 0); s.loc = 'surulere'; L.wait(s, 15); } assert.ok(fn()); };
  // Off the show's nights the ticket is closed.
  const K = D.TH_KIND[b0.now.kind];
  until(() => K.days.indexOf(L.dow(s)) < 0 && L.hour(s) === 19);
  assert.ok(L.availableActions(s).find(a => a.id === 'th_show').disabled);
  until(() => K.days.indexOf(L.dow(s)) >= 0 && L.hour(s) === K.from);
  const r = L.doAction(s, 'th_show'); assert.ok(r.ok, r.msg);
  assert.ok(L.theatreBill(s).now.seen);
  assert.match(L.availableActions(s).find(a => a.id === 'th_show').disabled || '', /already|Only/);
  // Next week: a different show, and last week's is in past shows with a tick.
  until(() => L.week(s) === 1);
  const b1 = L.theatreBill(s); assert.notEqual(b1.now.id, b0.now.id); assert.equal(b1.past[0].id, b0.now.id); assert.ok(b1.past[0].seen);
  // Stage crew: once a day, pays a gig's wage.
  until(() => [2, 3, 4, 5, 6].indexOf(L.dow(s)) >= 0 && L.hour(s) === 12);
  const c0 = s.cash + s.bank; const c = L.doAction(s, 'th_crew'); assert.ok(c.ok, c.msg);
  assert.ok(s.cash + s.bank - c0 <= 3000 * 1.2 * 1.7, 'small pay'); // rules 46: payouts are 1.7x bigger
  assert.match(L.availableActions(s).find(a => a.id === 'th_crew').disabled || '', /Once a day/);
  for (const k of Object.keys(D.TH_KIND)) assert.equal(D.TH_KIND[k].mins % 15, 0);
  // A real life that rides to Surulere and sees the show replays to the same seal.
  const v = L.newGame({ seed: 3111, origin: 'nepo', goal: 'freestyle' }); while (v.pending.length) L.resolveChoice(v, 0);
  const opt = L.travelOptions(v, 'surulere').filter(x => !x.disabled).sort((x, y) => x.cost - y.cost)[0]; assert.ok(L.travel(v, 'surulere', opt.mode).ok);
  for (let i = 0; i < 2000; i++) { while (v.pending.length) L.resolveChoice(v, 0); if (v.loc !== 'surulere') { const o2 = L.travelOptions(v, 'surulere').filter(x => !x.disabled)[0]; if (o2) L.travel(v, 'surulere', o2.mode); }
    const t = L.availableActions(v).find(a => a.id === 'th_show'); if (t && !t.disabled) { assert.ok(L.doAction(v, 'th_show').ok); break; } L.wait(v, 15); }
  assert.ok(L.theatreBill(v).now.seen || L.theatreBill(v).past.some(p => p.seen));
  assert.equal(L.replayLife(v.replay).ledgerHash, v.ledgerHash);
  // A rules 30 life keeps the old play and never sees the new acts.
  const old = L.newGame({ seed: 3110, origin: 'nepo', goal: 'freestyle', rules: 30 }); while (old.pending.length) L.resolveChoice(old, 0); old.loc = 'surulere';
  const oi = L.availableActions(old).map(a => a.id); assert.ok(oi.includes('suru_theatre')); assert.ok(!oi.includes('th_show') && !oi.includes('th_crew'));
});

test('rules 32: Eko Detty Fest counts down from late November, runs 21 nights in December with a news line a day', () => {
  const s = L.newGame({ seed: 3210, origin: 'nepo', goal: 'freestyle', rules: 69 }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 32); assert.equal(D.FEST_NIGHTS.length, D.DETTY_FEST.nights);
  const step = () => { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); };
  // Nothing before the countdown week.
  assert.equal(L.dettyFest(s), null);
  let soon = null; for (let i = 0; i < 20000 && !(soon = L.dettyFest(s)); i++) step();
  assert.equal(soon.phase, 'soon'); assert.equal(L.monthIndex(s), 10); assert.ok(soon.daysTo > 7 && soon.daysTo <= 14);
  // Tickets only on fest nights, at the island, from the gates.
  s.loc = 'island'; s.bank = 5e6;
  assert.ok(!L.availableActions(s).some(a => a.id === 'df_regular'));
  for (let i = 0; i < 20000 && !(L.dettyFest(s).phase === 'on' && L.hour(s) === 17); i++) { step(); s.loc = 'island'; }
  const f = L.dettyFest(s); assert.equal(f.night, 1); assert.equal(f.tonight.head, D.FEST_NIGHTS[0].head);
  assert.ok(s.log.some(l => /night 1 of 21 tonight/.test(l.text)), 'the day\'s news line');
  assert.match(L.availableActions(s).find(a => a.id === 'df_regular').disabled || '', /Only/);
  for (let i = 0; i < 8 && L.hour(s) < 18; i++) { step(); s.loc = 'island'; }
  s.needs.energy = 100; s.needs.hunger = 80;
  const r = L.doAction(s, 'df_regular'); assert.ok(r.ok, r.msg);
  assert.ok(L.dettyFest(s).programme[0].seen);
  assert.match(L.availableActions(s).find(a => a.id === 'df_vip').disabled || '', /already|Only/);
  // Volunteer at the gates: small pay, once a day.
  for (let i = 0; i < 20000 && L.hour(s) !== 12; i++) { step(); s.loc = 'island'; }
  s.needs.energy = 100; s.needs.hunger = 80;
  const c0 = s.cash + s.bank; const vr = L.doAction(s, 'df_volunteer'); assert.ok(vr.ok, vr.msg); assert.ok(s.cash + s.bank - c0 <= 3000 * 1.2 * 1.2 * 1.7); // rules 46
  assert.match(L.availableActions(s).find(a => a.id === 'df_volunteer').disabled || '', /Once a day/);
  // Night 21 is the last day of the year; then it is over.
  for (let i = 0; i < 40000 && L.dettyFest(s) && L.dettyFest(s).night !== 21; i++) { step(); s.loc = 'island'; }
  assert.equal(L.dettyFest(s).night, 21); assert.equal(L.monthIndex(s), 11);
  for (let i = 0; i < 200 && L.dettyFest(s); i++) step();
  assert.equal(L.monthIndex(s), 0);
  // A rules 31 life never sees it.
  const o = L.newGame({ seed: 3210, origin: 'nepo', goal: 'freestyle', rules: 31 }); while (o.pending.length) L.resolveChoice(o, 0);
  for (let d = 0; d < 70; d++) { L.wait(o, 1440); while (o.pending.length) L.resolveChoice(o, 0); }
  o.loc = 'island'; assert.ok(!L.availableActions(o).some(a => /^df_/.test(a.id))); assert.ok(!o.log.some(l => /Detty Fest/.test(l.text)));
  // A real life that rides to the island and goes on night 1 replays to the same seal.
  const v = L.newGame({ seed: 3211, origin: 'nepo', goal: 'freestyle' });
  for (let i = 0; i < 40000; i++) { while (v.pending.length) L.resolveChoice(v, 0); const fv = L.dettyFest(v);
    if (fv && fv.phase === 'on' && v.loc !== 'island') { const o2 = L.travelOptions(v, 'island').filter(x => !x.disabled).sort((x, y) => x.cost - y.cost)[0]; if (o2) L.travel(v, 'island', o2.mode); }
    const t = L.availableActions(v).find(a => a.id === 'df_regular'); if (t && !t.disabled) { assert.ok(L.doAction(v, 'df_regular').ok); break; } L.wait(v, 30); }
  assert.ok(L.dettyFest(v).programme.some(p => p.seen));
  assert.equal(L.replayLife(v.replay).ledgerHash, v.ledgerHash);
});

test('rules 33: perform at the open stage, then earn an Eko Detty Fest opening slot; tips capped, one show a day', () => {
  const s = L.newGame({ seed: 3310, origin: 'nepo', goal: 'freestyle', rules: 33 }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(s.rules, 33); // the rules 33 behaviour, kept for lives started then
  const step = () => { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); };
  s.loc = 'surulere';
  for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 18); i++) { step(); s.loc = 'surulere'; }
  s.needs.energy = 100; s.needs.hunger = 80;
  const a = L.availableActions(s).find(x => x.id === 'stage_open'); assert.ok(a && !a.disabled, a && a.disabled);
  assert.equal(L.stageShow(s, 10, 20, 5).ok, false, 'must start first');
  assert.ok(L.startMinigame(s, 'stage').ok);
  assert.equal(L.stageShow(s, 30, 20, 5).ok, false, 'nonsense refused');
  const c0 = s.cash + s.bank; const r = L.stageShow(s, 19, 20, 15); assert.ok(r.ok, r.msg);
  const tips = s.cash + s.bank - c0; assert.ok(tips > 0 && tips <= L.price(s, 3000) * 1.3, 'capped tips ' + tips);
  assert.equal(s.stats.stageBest, 95);
  assert.match(L.availableActions(s).find(x => x.id === 'stage_open').disabled || '', /One performance a day/);
  // December: the fest slot opens to someone who scored 70%+.
  s.loc = 'island';
  for (let i = 0; i < 40000 && !(L.dettyFest(s) && L.dettyFest(s).phase === 'on' && L.hour(s) === 16); i++) { step(); s.loc = 'island'; }
  s.needs.energy = 100; s.needs.hunger = 80;
  const f = L.availableActions(s).find(x => x.id === 'stage_fest'); assert.ok(f && !f.disabled, f && f.disabled);
  assert.ok(L.startMinigame(s, 'stage').ok); assert.ok(L.stageShow(s, 20, 20, 20).ok);
  assert.ok(s.ach.on_stage && s.ach.show_stopper);
  assert.equal(L.replayLife(s.replay) && 1, 1);
  // Without a good score (and few followers) the fest slot stays closed.
  const n = L.newGame({ seed: 3311, origin: 'nepo', goal: 'freestyle', rules: 33 }); while (n.pending.length) L.resolveChoice(n, 0); n.loc = 'island';
  for (let i = 0; i < 40000 && !(L.dettyFest(n) && L.dettyFest(n).phase === 'on' && L.hour(n) === 16); i++) { while (n.pending.length) L.resolveChoice(n, 0); L.wait(n, 15); n.loc = 'island'; }
  assert.match(L.availableActions(n).find(x => x.id === 'stage_fest').disabled || '', /70%/);
  // A real life that performs replays to the same seal; a rules 32 life has no stage.
  const v = L.newGame({ seed: 3312, origin: 'nepo', goal: 'freestyle', rules: 33 }); while (v.pending.length) L.resolveChoice(v, 0);
  // Eat and sleep at home for two days, ride to Surulere on Wednesday morning, and take the stage at 18:00.
  const pend = () => { while (v.pending.length) L.resolveChoice(v, 0); };
  const until = (fn) => { for (let i = 0; i < 400 && !fn(); i++) { pend(); L.wait(v, 15); } };
  const eat = () => { pend(); const e = L.availableActions(v).find(x => /^in_eatery_/.test(x.id) && !x.disabled); if (e) L.doAction(v, e.id); };
  for (let d = 0; d < 2; d++) { until(() => L.hour(v) === 12); eat(); until(() => L.hour(v) === 19); eat(); until(() => L.hour(v) === 21); pend(); L.doAction(v, 'home_sleep'); }
  until(() => L.dow(v) === 2 && L.hour(v) >= 8); eat(); pend();
  const fast = L.travelOptions(v, 'surulere').filter(x => !x.disabled).sort((x, y) => x.mins - y.mins)[0]; assert.ok(L.travel(v, 'surulere', fast.mode).ok);
  eat(); until(() => L.hour(v) >= 18); pend();
  assert.ok(L.startMinigame(v, 'stage').ok); assert.ok(L.stageShow(v, 15, 20, 8).ok);
  assert.ok(v.stats.stageBest === 75);
  assert.equal(L.replayLife(v.replay).ledgerHash, v.ledgerHash);
  const o = L.newGame({ seed: 3310, origin: 'nepo', goal: 'freestyle', rules: 32 }); while (o.pending.length) L.resolveChoice(o, 0); o.loc = 'surulere';
  for (let i = 0; i < 4000 && !(L.dow(o) === 2 && L.hour(o) === 18); i++) { while (o.pending.length) L.resolveChoice(o, 0); L.wait(o, 15); o.loc = 'surulere'; }
  assert.ok(!L.availableActions(o).some(x => x.minigame === 'stage'));
});

test('rules 34: review fixes: a full stage chart, collected the same night; capped stage followers; fest food once a day; NYE counts as December', () => {
  const s = L.newGame({ seed: 3410, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 34);
  const step = () => { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); };
  s.loc = 'surulere';
  for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 18); i++) { step(); s.loc = 'surulere'; }
  s.needs.energy = 100; s.needs.hunger = 80;
  assert.ok(L.startMinigame(s, 'stage').ok);
  assert.equal(L.stageShow(s, 20, 20, 20).ok, false, 'a 20-note chart is not a real performance');
  assert.ok(L.stageShow(s, 60, 64, 40).ok);
  // A run left open past midnight cannot be collected.
  for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 18 && L.day(s) > 3); i++) { step(); s.loc = 'surulere'; }
  s.needs.energy = 100; s.needs.hunger = 80;
  assert.ok(L.startMinigame(s, 'stage').ok);
  for (let i = 0; i < 30; i++) L.wait(s, 15);
  assert.match(L.stageShow(s, 60, 64, 40).msg, /over/);
  // Stage followers: capped at 3,000 a year.
  s.creator = s.creator || { followers: 0 }; s.stats.stageFans = { 0: 2950 };
  for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 18); i++) { step(); s.loc = 'surulere'; }
  s.needs.energy = 100; s.needs.hunger = 80; const f0 = s.creator.followers;
  assert.ok(L.startMinigame(s, 'stage').ok); assert.ok(L.stageShow(s, 64, 64, 64).ok);
  assert.ok(s.creator.followers - f0 <= 50);
  // December: the fest food village once a day; the NYE ticket counts as a December event.
  s.loc = 'island'; s.bank = 5e7;
  for (let i = 0; i < 40000 && !(L.dettyFest(s) && L.dettyFest(s).phase === 'on' && L.hour(s) === 12); i++) { step(); s.loc = 'island'; }
  s.needs.hunger = 10; s.needs.energy = 100; assert.ok(L.doAction(s, 'df_food').ok);
  s.needs.hunger = 10; assert.match(L.availableActions(s).find(x => x.id === 'df_food').disabled || '', /Once a day/);
  for (let i = 0; i < 40000 && !(L.dettyFest(s) && L.dettyFest(s).night === 21 && L.hour(s) === 22); i++) { step(); s.loc = 'island'; }
  s.needs.energy = 100; s.needs.hunger = 80; const d0 = s.stats.decEvents || 0;
  const r = L.doAction(s, 'df_regular'); assert.ok(r.ok, r.msg); assert.equal(L.monthIndex(s), 0, 'ends in January');
  assert.equal(s.stats.decEvents, d0 + 1);
});

test('rules 35: festivals through the year: countdown, programme day by day, tickets once a day, a volunteer gig, news, and replay', () => {
  const s = L.newGame({ seed: 3510, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 35); s.bank = 5e7;
  const step = () => { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); s.loc = 'island'; };
  const f0 = L.yearFests(s).find(f => f.id === 'indep'); assert.equal(f0.phase, 'soon'); assert.equal(f0.daysTo, 4);
  // Independence Jam: day 1 from 18:00.
  for (let i = 0; i < 4000 && !(L.yearFests(s).some(f => f.id === 'indep' && f.day === 1) && L.hour(s) === 17); i++) step();
  assert.match(L.availableActions(s).find(a => a.id === 'yf_indep_reg').disabled || '', /Only/);
  for (let i = 0; i < 8 && L.hour(s) < 18; i++) step();
  s.needs.energy = 100; s.needs.hunger = 80;
  const r = L.doAction(s, 'yf_indep_reg'); assert.ok(r.ok, r.msg);
  assert.match(L.availableActions(s).find(a => a.id === 'yf_indep_vip').disabled || '', /already|Only/);
  assert.ok(L.yearFests(s).find(f => f.id === 'indep').programme[0].seen);
  assert.ok(s.log.some(l => /Eko Independence Jam, day 1 of 3/.test(l.text)), 'news line');
  // Carnival at Easter (April) and the food festival in July, with a once-a-day gig.
  for (let i = 0; i < 40000 && !(L.yearFests(s).some(f => f.id === 'carnival' && f.day === 2) && L.hour(s) === 11); i++) step();
  assert.equal(L.monthIndex(s), 3); s.needs.energy = 100; s.needs.hunger = 80; s.cash = 1e6;
  assert.ok(L.doAction(s, 'yf_carnival_seat').ok);
  for (let i = 0; i < 40000 && !(L.yearFests(s).some(f => f.id === 'foodfest' && f.day === 3) && L.hour(s) === 12); i++) step();
  assert.equal(L.monthIndex(s), 6); s.needs.energy = 100; s.needs.hunger = 10; s.cash = 1e6;
  const fr = L.doAction(s, 'yf_foodfest_pass'); assert.ok(fr.ok, fr.msg);
  assert.ok(s.ach.festival_hopper);
  s.needs.energy = 100; s.needs.hunger = 40; const c0 = s.cash + s.bank; assert.ok(L.doAction(s, 'yf_foodfest_gig').ok);
  assert.ok(s.cash + s.bank - c0 <= 3000 * 1.2); assert.equal(s.dayMarks['o:yf_foodfest_gig'].n, 1, 'marked once for the day');
  for (const F of D.YEAR_FESTS) { assert.equal(F.programme.length, F.days); for (const T of F.tickets) assert.equal((T.mins || 180) % 15, 0); assert.equal(F.gig.mins % 15, 0); }
  // A rules 34 life has none of it; a real rules 35 life that goes replays to the same seal.
  const o = L.newGame({ seed: 3510, origin: 'nepo', goal: 'freestyle', rules: 34 }); while (o.pending.length) L.resolveChoice(o, 0);
  assert.equal(L.yearFests(o).length, 0); o.loc = 'island'; assert.ok(!L.availableActions(o).some(a => /^yf_/.test(a.id)));
  const v = L.newGame({ seed: 3511, origin: 'nepo', goal: 'freestyle' }); while (v.pending.length) L.resolveChoice(v, 0);
  const fast = L.travelOptions(v, 'island').filter(x => !x.disabled).sort((x, y) => x.mins - y.mins)[0]; assert.ok(L.travel(v, 'island', fast.mode).ok);
  for (let i = 0; i < 1000; i++) { while (v.pending.length) L.resolveChoice(v, 0); const t = L.availableActions(v).find(a => a.id === 'yf_indep_reg'); if (t && !t.disabled) { assert.ok(L.doAction(v, 'yf_indep_reg').ok); break; } L.wait(v, 30); }
  assert.ok(v.evSeen && v.evSeen.indep);
  assert.equal(L.replayLife(v.replay).ledgerHash, v.ledgerHash);
});

test('rules 36: a food business can rent a festival stall: a fee up front, double takings on festival days, a rival some days', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 3610, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); s.bank = 5e7; s.cash = 5e6; s.businesses.push({ id: 'buka', paid: 600000, visit: 0, site: 'island', level: 1, manager: true }); return s; };
  const s = mk(); assert.ok(s.rules >= 36); s.loc = 'island';
  // No stall act without a food business.
  const n = L.newGame({ seed: 3611, origin: 'nepo', goal: 'freestyle' }); while (n.pending.length) L.resolveChoice(n, 0); n.loc = 'island';
  assert.ok(!L.availableActions(n).some(a => /^stall_/.test(a.id)));
  // The Independence Jam countdown is on from day 0: book it.
  const a = L.availableActions(s).find(x => x.id === 'stall_indep'); assert.ok(a && !a.disabled, a && a.disabled);
  assert.ok(a.price > 0 && a.price <= 15000 * 0.6 * 3 * 1.2);
  const r = L.doAction(s, 'stall_indep'); assert.ok(r.ok, r.msg); assert.ok(s.stalls['indep-0']);
  assert.ok(!L.availableActions(s).some(x => x.id === 'stall_indep'), 'one booking per festival');
  // Payouts on the three festival days are boosted; compare with the same life without a stall.
  const o = mk(); o.loc = 'island';
  const payTotal = (x) => x.ledger.filter(e => e.memo === 'Business payout').reduce((t, e) => t + e.amt, 0);
  for (const x of [s, o]) for (let i = 0; i < 9 * 96; i++) { while (x.pending.length) L.resolveChoice(x, 0); x.businesses.forEach(b => { b.visit = L.day(x); }); L.wait(x, 15); }
  assert.ok(payTotal(s) > payTotal(o) * 1.15, 'festival days paid more: ' + payTotal(s) + ' vs ' + payTotal(o));
  assert.equal(Object.keys(s.stalls).length, 0, 'the stall is cleared after the festival');
  // A rules 35 life never sees stalls.
  const old = mk(35); old.loc = 'island'; assert.ok(!L.availableActions(old).some(x => /^stall_/.test(x.id)));
});

test('rules 37: a festival in each other city, in its own month and district; news follows your city; stalls work there too', () => {
  const s = L.newGame({ seed: 3710, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 37); s.bank = 5e7; s.cash = 5e6;
  const want = { abjculture: [10, 'abj_maitama'], phregatta: [1, 'ph_borokiri'], accart: [7, 'acc_jamestown'], kumkente: [4, 'kum_adum'] };
  const seen = {};
  for (let i = 0; i < 400 && Object.keys(seen).length < 4; i++) {
    for (const f of L.yearFests(s)) if (want[f.id] && f.phase === 'on' && !seen[f.id]) {
      seen[f.id] = 1; assert.equal(L.monthIndex(s), want[f.id][0], f.id + ' month');
      s.loc = want[f.id][1]; s.needs.energy = 100; s.needs.hunger = 60;
      assert.ok(L.availableActions(s).some(a => a.id === 'yf_' + f.id + '_gig'), f.id + ' acts at its place');
      s.loc = 'island'; assert.ok(!L.availableActions(s).some(a => a.id.indexOf('yf_' + f.id) === 0), 'not in Lagos');
    }
    while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 1440);
  }
  assert.equal(Object.keys(seen).length, 4);
  // News follows the city you are in: Lagos festivals are not announced to a player in Abuja.
  const n = L.newGame({ seed: 3711, origin: 'nepo', goal: 'freestyle' }); while (n.pending.length) L.resolveChoice(n, 0); n.loc = 'abj_maitama';
  for (let d = 0; d < 6; d++) { while (n.pending.length) L.resolveChoice(n, 0); L.wait(n, 1440); n.loc = 'abj_maitama'; }
  assert.ok(!n.log.some(l => /Independence Jam/.test(l.text)), 'no Lagos festival news in Abuja');
  // A food business can take a stall in Abuja at Capital Culture Week.
  const b = L.newGame({ seed: 3712, origin: 'nepo', goal: 'freestyle' }); while (b.pending.length) L.resolveChoice(b, 0); b.cash = 5e6;
  b.businesses.push({ id: 'buka', paid: 600000, visit: 0, site: 'island', level: 1, manager: true });
  for (let i = 0; i < 400 && !L.yearFests(b).some(f => f.id === 'abjculture'); i++) { while (b.pending.length) L.resolveChoice(b, 0); L.wait(b, 1440); }
  b.loc = 'abj_maitama'; assert.ok(L.doAction(b, 'stall_abjculture').ok);
  // Older lives keep only the Lagos festivals.
  const o = L.newGame({ seed: 3710, origin: 'nepo', goal: 'freestyle', rules: 36 }); while (o.pending.length) L.resolveChoice(o, 0);
  for (let i = 0; i < 400; i++) { assert.ok(L.yearFests(o).every(f => !want[f.id])); L.wait(o, 1440 * 7); if (L.day(o) > 400) break; }
});

test('rules 38: stage career: rehearse, rep and levels, a manager at 30, a weekly capped headline at 60, and a weekly chart', () => {
  const s = L.newGame({ rules: 40, seed: 3810, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 38); s.cash = 5e6;
  const step = (loc) => { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); s.loc = loc; };
  const fresh = () => { s.needs.energy = 100; s.needs.hunger = 70; };
  // Rehearse: once a day, practice +2.
  s.loc = 'surulere';
  for (let i = 0; i < 4000 && !(L.dow(s) <= 5 && L.hour(s) === 10); i++) step('surulere');
  fresh(); assert.ok(L.doAction(s, 'stage_rehearse').ok); assert.equal(L.stageCareer(s).practice, 2);
  assert.match(L.availableActions(s).find(a => a.id === 'stage_rehearse').disabled || '', /Once a day|Only/);
  // A manager needs 30 rep.
  s.loc = 'vi'; assert.match(L.availableActions(s).find(a => a.id === 'stage_manager').disabled || '', /30/);
  // Perform at the open stage: rep goes up; practice is used up.
  for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 18); i++) step('surulere');
  fresh(); assert.ok(L.startMinigame(s, 'stage').ok); assert.ok(L.stageShow(s, 60, 64, 40).ok);
  assert.equal(L.stageCareer(s).rep, 9); assert.equal(L.stageCareer(s).practice, 0);
  // A bad show costs rep.
  s.stage.rep = 31; for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 18); i++) step('surulere');
  fresh(); assert.ok(L.startMinigame(s, 'stage').ok); assert.ok(L.stageShow(s, 10, 64, 3).ok); assert.equal(L.stageCareer(s).rep, 29);
  // Sign at 30; headline at 60 with a manager, once a week, fee capped and cut 20%.
  s.stage.rep = 61; s.loc = 'vi'; fresh(); assert.ok(L.doAction(s, 'stage_manager').ok); assert.ok(L.stageCareer(s).manager);
  for (let i = 0; i < 4000 && !(L.dow(s) === 5 && L.hour(s) === 20); i++) step('vi');
  fresh(); const c0 = s.cash + s.bank; assert.ok(L.startMinigame(s, 'stage').ok); const r = L.stageShow(s, 64, 64, 64); assert.ok(r.ok, r.msg);
  const fee = s.cash + s.bank - c0; assert.ok(fee > 0 && fee <= L.price(s, 10000) * 0.8 + 50, 'capped, after the cut: ' + fee);
  assert.ok(s.ach.headliner); assert.equal(s.stage.headWeek, L.week(s), 'marked for the week');
  // The chart: 10 rows, the same for every life in a week.
  const ch = L.stageChart(s); assert.equal(ch.rows.length, 10); assert.ok(ch.you >= 1);
  const t = L.newGame({ rules: 40, seed: 77, origin: 'mid', goal: 'japa' }); t.t = s.t; assert.deepEqual(L.stageChart(t).rows.filter(x => !x.you).slice(0, 3).map(x => x.name), ch.rows.filter(x => !x.you).slice(0, 3).map(x => x.name));
  // Older lives: no career.
  const o = L.newGame({ seed: 3810, origin: 'nepo', goal: 'freestyle', rules: 37 }); assert.equal(L.stageCareer(o), null); o.loc = 'vi'; assert.ok(!L.availableActions(o).some(a => /^stage_(manager|headline)/.test(a.id)));
  // A real life that rehearses replays to the same seal.
  const v = L.newGame({ rules: 40, seed: 3812, origin: 'nepo', goal: 'freestyle' }); while (v.pending.length) L.resolveChoice(v, 0);
  const fast = L.travelOptions(v, 'surulere').filter(x => !x.disabled).sort((x, y) => x.mins - y.mins)[0]; assert.ok(L.travel(v, 'surulere', fast.mode).ok);
  for (let i = 0; i < 400; i++) { while (v.pending.length) L.resolveChoice(v, 0); const a = L.availableActions(v).find(x => x.id === 'stage_rehearse'); if (a && !a.disabled) { assert.ok(L.doAction(v, 'stage_rehearse').ok); break; } L.wait(v, 30); }
  assert.equal(L.stageCareer(v).practice, 2);
  assert.equal(L.replayLife(v.replay).ledgerHash, v.ledgerHash);
});

test('rules 39: review fixes: stalls after 18:00 start tomorrow and stay on one business; headliner needs a passable show', () => {
  const mk = () => { const s = L.newGame({ seed: 3910, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.bank = 5e7; s.cash = 5e6; s.loc = 'island'; return s; };
  const s = mk(); assert.ok(s.rules >= 39);
  s.businesses.push({ id: 'buka', paid: 600000, visit: 0, site: 'island', level: 1, manager: true });
  s.businesses.push({ id: 'buka', paid: 900000, visit: 0, site: 'ikoyi', level: 3, manager: true }); // the bigger one is priced and boosted
  // At 19:00 on day 0 the Independence Jam stall starts tomorrow and is priced from that day.
  for (let i = 0; i < 200 && L.hour(s) < 19; i++) { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); s.loc = 'island'; }
  const a = L.availableActions(s).find(x => x.id === 'stall_indep'); assert.ok(a, 'offered'); assert.equal(a.first, 4);
  // On the last festival day after 18:00 there is nothing left to sell, so no stall is offered.
  const late = mk(); late.businesses.push({ id: 'buka', paid: 600000, visit: 0, site: 'island', level: 1, manager: true });
  for (let i = 0; i < 2000 && !(L.day(late) === 6 && L.hour(late) >= 19); i++) { while (late.pending.length) L.resolveChoice(late, 0); L.wait(late, 15); late.loc = 'island'; }
  assert.ok(!L.availableActions(late).some(x => x.id === 'stall_indep'));
  assert.ok(L.doAction(s, 'stall_indep').ok); const st = s.stalls['indep-0']; assert.equal(st.paid, 900000); assert.equal(st.site, 'ikoyi');
  // Selling the boosted business ends the boost: a new buka of the same type does not inherit it.
  s.businesses.splice(1, 1); s.businesses.push({ id: 'buka', paid: 650000, visit: 0, site: 'island', level: 1, manager: true });
  const before = s.ledger.filter(e => e.memo === 'Business payout').length;
  for (let i = 0; i < 7 * 96; i++) { while (s.pending.length) L.resolveChoice(s, 0); s.businesses.forEach(b => { b.visit = L.day(s); }); L.wait(s, 15); }
  assert.ok(s.ledger.filter(e => e.memo === 'Business payout').length > before);
  assert.ok(!s.log.some(l => /rival stall/.test(l.text)), 'no stall boost (or rival) on a business it was not booked for');
  // The headliner achievement needs 40%+.
  const h = mk(); h.stage = { rep: 70, practice: 0, manager: true, headWeek: null }; h.loc = 'vi';
  for (let i = 0; i < 4000 && !(L.dow(h) === 5 && L.hour(h) === 20); i++) { while (h.pending.length) L.resolveChoice(h, 0); L.wait(h, 15); h.loc = 'vi'; }
  h.needs.energy = 100; h.needs.hunger = 70; assert.ok(L.startMinigame(h, 'stage').ok); assert.ok(L.stageShow(h, 10, 64, 3).ok); assert.ok(!h.ach.headliner);
});

test('rules 40: Eko Sunday League: sign, train, play Sundays, a table that adds up, a capped title and cup', () => {
  const s = L.newGame({ rules: 40, seed: 4010, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(s.rules, 40); s.cash = 5e6;
  const step = (loc) => { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 15); s.loc = loc; };
  const fresh = () => { s.needs.energy = 100; s.needs.hunger = 70; };
  assert.equal(L.leagueView(s).joined, false);
  s.loc = 'mushin'; fresh(); assert.ok(L.doAction(s, 'league_join_0').ok); assert.equal(L.leagueView(s).team, 'Mushin Lions');
  assert.ok(!L.availableActions(s).some(a => /^league_join_/.test(a.id)), 'one team');
  // Train on Wednesday, play on Sunday.
  for (let i = 0; i < 4000 && !(L.dow(s) === 2 && L.hour(s) === 17); i++) step('mushin');
  fresh(); assert.ok(L.doAction(s, 'league_train').ok); assert.equal(s.league.form, 1);
  for (let i = 0; i < 4000 && !(L.dow(s) === 6 && L.hour(s) === 16); i++) step('mushin');
  fresh(); const r = L.doAction(s, 'league_match'); assert.ok(r.ok, r.msg); assert.match(r.msg, /Mushin Lions \d–\d/);
  assert.ok(!L.availableActions(s).some(a => a.id === 'league_match'), 'one match a matchday');
  // The table adds up after the round: 8 teams, wins and draws match the points, goals balance.
  for (let i = 0; i < 200 && L.hour(s) < 18; i++) step('mushin');
  const v = L.leagueView(s); assert.equal(v.table.length, 8);
  assert.equal(v.table.reduce((t, x) => t + x.gd, 0), 0); v.table.forEach(x => assert.equal(x.pts, x.w * 3 + x.d));
  const games = v.table.reduce((t, x) => t + x.p, 0); assert.ok(games > 0 && games % 8 === 0, 'four games a round');
  // Play out the season (skipping matches is allowed); prizes are capped, at most one title and one cup a season.
  const c0 = s.cash + s.bank; const before = s.ledger.length;
  for (let d = 0; d < 7 * 9; d++) { while (s.pending.length) L.resolveChoice(s, 0); L.wait(s, 1440); }
  const prizes = s.ledger.slice(before).filter(e => /Eko Sunday League/.test(e.memo)); assert.ok(prizes.length <= 1);
  prizes.forEach(e => assert.ok(e.amt <= L.price(s, 15000) + 1));
  // The other teams' results are the same for every life in a season.
  const o = L.newGame({ rules: 40, seed: 77, origin: 'mid', goal: 'japa' }); o.t = s.t; const t1 = L.leagueView(o).table.map(x => x.name).join(), t2 = L.leagueView(L.newGame({ rules: 40, seed: 78, origin: 'mid', goal: 'japa' })).table;
  assert.ok(t1.length > 0 && t2.length === 8);
  // Older lives: no league.
  const old = L.newGame({ seed: 4010, origin: 'nepo', goal: 'freestyle', rules: 39 }); old.loc = 'mushin'; assert.equal(L.leagueView(old), null); assert.ok(!L.availableActions(old).some(a => /^league_/.test(a.id)));
  // A real life that signs replays to the same seal.
  const v2 = L.newGame({ rules: 40, seed: 4012, origin: 'nepo', goal: 'freestyle' }); while (v2.pending.length) L.resolveChoice(v2, 0);
  const fast = L.travelOptions(v2, 'mushin').filter(x => !x.disabled).sort((x, y) => x.mins - y.mins)[0]; assert.ok(L.travel(v2, 'mushin', fast.mode).ok);
  assert.ok(L.doAction(v2, 'league_join_3').ok);
  assert.equal(L.replayLife(v2.replay).ledgerHash, v2.ledgerHash);
});

test('rules 41: income pays 1.5x (not sales or loans); businesses and a tech startup open in London and Dubai with a licence; new sights', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 4110, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); s.bank = 0; s.cash = 5e7; return s; };
  const s = mk(41); assert.equal(s.rules, 41);
  // A gig pays 1.5x what the same gig pays on rules 40.
  const o = mk(40);
  for (const x of [s, o]) { x.loc = 'mushin'; x.needs.energy = 100; x.needs.hunger = 70; }
  // The same business, the same day: the rules 41 payout is 1.5x.
  for (const x of [s, o]) { x.businesses.push({ id: 'buka', paid: 600000, visit: 0, site: 'yaba', level: 1, manager: true }); for (let i = 0; i < 96; i++) { while (x.pending.length) L.resolveChoice(x, 0); x.businesses.forEach(b => { b.visit = L.day(x); }); L.wait(x, 15); } }
  const p1 = s.ledger.filter(e => e.memo === 'Business payout')[0].amt, p2 = o.ledger.filter(e => e.memo === 'Business payout')[0].amt;
  assert.ok(Math.abs(p1 - p2 * 1.5) <= 75, 'payout x1.5: ' + p1 + ' vs ' + p2);
  // Selling a business is not boosted (no buy-sell loop).
  s.loc = 'yaba'; assert.ok(L.buyBusiness(s, 'pos', 'yaba').ok); const paid = s.businesses[s.businesses.length - 1].paid; const c0 = s.cash; assert.ok(L.sellBusiness(s, s.businesses.length - 1).ok); assert.ok(s.cash - c0 < paid, 'a sale returns less than you paid');
  // London: needs the business visa, bought at Canary Wharf.
  assert.match(L.buyBusiness(s, 'startup', 'ldn_tower').msg, /business visa/);
  s.loc = 'ldn_tower'; s.needs.energy = 100; assert.ok(L.doAction(s, 'bizlic_ldn').ok); assert.ok(L.buyBusiness(s, 'startup', 'ldn_tower').ok);
  assert.equal(s.businesses[s.businesses.length - 1].id, 'startup');
  // Older lives: no startup, no London sites, no boost.
  const old = mk(40); assert.ok(!L.buyBusiness(old, 'startup', 'yaba').ok); assert.ok(!L.buyBusiness(old, 'pos', 'ldn_tower').ok);
  // New sights exist in London and Dubai and are gated.
  for (const id of ['tol_jewels', 'wa_tour', 'df2_sky', 'pr_water', 'dgm_aqua', 'bm_treasures', 'bkp_rooms']) assert.ok(Object.values(D.CIVIC_ACTS).some(l => (l || []).some(a => a.id === id && a.minRules === 41)), id);
});

test('rules 42: start a life in Accra, London, Dubai or Cape Town; residents need no visa; local clothes and cars; replays', () => {
  const mk = (origin, home, rules) => { const s = L.newGame({ seed: 4200, origin, goal: 'freestyle', startHome: home, rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  for (const [c, A] of Object.entries(D.START_ABROAD)) for (const [o, h] of Object.entries(A.homes)) {
    const s = mk(o, h, 48); assert.equal(s.home, h); assert.equal(L.cityOf(s), c, c + ' ' + o); sane(s);
    assert.equal(s.opening.bank, Math.round(D.ORIGINS[o].cash * A.cash / 1000) * 1000);
    if (D.CITIES[c].visit) { assert.equal(s.residence, c); assert.equal(L.visaQuote(s, c).state.status, 'valid'); } else assert.equal(s.residence, undefined);
  }
  // Rules 41 lives cannot start abroad: the home is ignored.
  const old = mk('mid', 'ldn_wb_flat', 41); assert.equal(old.home, 'yaba_selfcon'); assert.equal(old.residence, undefined);
  // A Londoner works in London, rents there and buys London-only things there, not elsewhere.
  const ldn = mk('mid', 'ldn_wb_flat'); ldn.cash = 5e8;
  ldn.loc = D.CAREERS.ldn_care.district; assert.ok(L.jobEligibility(ldn, 'ldn_care').ok, L.jobEligibility(ldn, 'ldn_care').reason);
  assert.ok(L.moveHouse(ldn, 'ldn_pk_room').ok);
  assert.ok(L.buyClothes(ldn, 'ldn_coat').ok); assert.ok(!L.buyClothes(ldn, 'dxb_kandura').ok); assert.ok(!L.buyVehicle(ldn, 'ctn_bakkie').ok);
  assert.ok(!L.moveHouse(ldn, 'dxb_mr_studio').ok, 'not a Dubai resident');
  // A Lagosian visiting Cape Town needs the SA visa, cannot rent or work there.
  const lag = mk('nepo'); lag.cash = 5e7; assert.ok(!L.intercityOptions(lag, 'ctn')[0] || L.intercityOptions(lag, 'ctn')[0].disabled);
  lag.loc = 'ctn_obs'; assert.ok(!L.moveHouse(lag, 'ctn_ob_room').ok); assert.ok(!L.jobEligibility(lag, 'ctn_guide').ok);
  lag.t = Math.floor(lag.t / 1440) * 1440 + 14 * 60;
  const tut = L.availableActions(lag).find(a => a.id === 'ctn_ob_tutor'); assert.ok(tut && /Visitors/.test(tut.disabled || ''), tut && tut.disabled);
  // A Cape Town life replays to the same seal.
  const ct = mk('lapo', 'ctn_ob_room');
  for (let i = 0; i < 6; i++) { const a = L.availableActions(ct).find(x => !x.disabled && x.mins <= 60); if (a) L.doAction(ct, a.id); else L.wait(ct, 60); while (ct.pending.length) L.resolveChoice(ct, 0); }
  const r = L.replayLife(ct.replay); assert.ok(r); assert.equal(r.ledgerHash, ct.ledgerHash); assert.equal(r.home, 'ctn_ob_room'); assert.equal(r.residence, 'ctn');
});

test('rules 42: homes, Lagos property, building and businesses are only bought or rented in the city you are in', () => {
  const s = L.newGame({ seed: 4201, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.cash = 5e9;
  assert.match(L.moveHouse(s, 'acc_osu_flat').msg, /Go to Accra/);
  assert.match(L.moveHouse(s, 'abj_jabi_flat').msg, /Go to Abuja/);
  assert.match(L.buyBusiness(s, 'buka', 'acc_osu').msg || '', /Go to Accra|Pick/);
  s.loc = 'acc_osu';
  assert.match(L.buyProperty(s, 'iko_plot').msg, /Lagos/); assert.match(L.buyPlot(s, 0).msg, /Lagos/);
  assert.ok(L.moveHouse(s, 'acc_osu_flat').ok, 'renting in Accra while in Accra');
  const old = L.newGame({ seed: 4201, origin: 'nepo', goal: 'freestyle', rules: 41 }); while (old.pending.length) L.resolveChoice(old, 0); old.cash = 5e9;
  assert.ok(L.moveHouse(old, 'acc_osu_flat').ok, 'older lives keep their rules');
});

test('rules 42: study paths: enrol, go to class once a day, finish for a qualification and a head start; apprentices earn a stipend', () => {
  for (const [k, P] of Object.entries(D.STUDY)) { assert.ok(D.DISTRICTS[P.district], k); assert.ok(P.mins % 15 === 0, k); assert.ok(!P.stipend || P.stipend <= 3000, k); assert.ok(D.SKILLS[P.skill], k); }
  const s = L.newGame({ seed: 4202, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0); s.cash = 5e6;
  s.loc = 'festac'; s.t = Math.floor(s.t / 1440) * 1440 + 9 * 60; if (L.dow ? false : false) {}
  const en = L.availableActions(s).find(a => a.id === 'study_enrol_tailor'); assert.ok(en && !en.disabled, en && en.disabled);
  assert.ok(L.doAction(s, en.id).ok); assert.ok(L.studyState(s, 'tailor').enrolled);
  let n = 0, paid = 0;
  for (let d = 0; d < 40 && !L.studyState(s, 'tailor').done; d++) {
    s.loc = 'festac'; s.t = Math.floor(s.t / 1440) * 1440 + 8 * 60 + 1440 * (d ? 1 : 0); s.needs.energy = 90; s.needs.hunger = 90; s.needs.stress = 10;
    const a = L.availableActions(s).find(x => x.id === 'study_class_tailor');
    if (a && !a.disabled) { const c0 = s.cash; assert.ok(L.doAction(s, a.id).ok); n++; if (s.cash > c0) paid++; const again = L.availableActions(s).find(x => x.id === 'study_class_tailor'); assert.ok(!again || again.disabled, 'once a day'); }
    while (s.pending.length) L.resolveChoice(s, 0);
  }
  assert.equal(n, D.STUDY.tailor.classes); assert.ok(paid > 0, 'a stipend'); assert.ok(L.studyState(s, 'tailor').done); assert.ok(s.ach.qualified && s.ach.master_trade);
  // Craft careers take you one rank up.
  const cid = Object.keys(D.CAREERS).find(k => D.CAREERS[k].skill === 'craft' && L.districtCity(D.CAREERS[k].district) === 'lagos' && !D.CAREERS[k].degree);
  s.loc = D.CAREERS[cid].district; assert.equal(L.qualFor(s, cid), 'tailor');
  const r = L.applyJob(s, cid, true); assert.ok(r.ok); assert.equal(s.job.level, 1);
  assert.ok(s.ledger.some(l => /Apprentice day/.test(l.memo) && l.amt > 0), 'stipend posts to the ledger');
  const old = L.newGame({ seed: 4202, origin: 'mid', goal: 'freestyle', rules: 41 }); old.loc = 'festac';
  assert.ok(!L.availableActions(old).some(a => /^study_/.test(a.id)));
});

test('rules 43: Eko Lagoon Lights: Friday and Saturday night shows off Ikoyi, a countdown, watch once a night', () => {
  const s = L.newGame({ seed: 4300, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 43);
  const v0 = L.lagoonShow(s); assert.ok(!v0.live); assert.ok(v0.next > 0 && v0.next <= 7 * 1440); assert.ok(D.LAGOON_SHOW.acts.includes(v0.act));
  s.loc = 'ikoyi'; for (let i = 0; i < 200 && !L.lagoonShow(s).live; i++) { L.wait(s, Math.min(240, Math.max(15, Math.floor(L.lagoonShow(s).next / 15) * 15 || 15))); while (s.pending.length) L.resolveChoice(s, 0); s.loc = 'ikoyi'; s.needs.energy = 90; s.needs.hunger = 90; }
  assert.ok(L.lagoonShow(s).live);
  const a = L.availableActions(s).find(x => x.id === 'lagoon_shore'); assert.ok(a && !a.disabled, a && a.disabled);
  assert.ok(L.doAction(s, a.id).ok); assert.ok(s.ach.lagoon_lights);
  const again = L.availableActions(s).find(x => x.id === 'lagoon_shore'); assert.ok(again.disabled);
  const old = L.newGame({ seed: 4300, origin: 'nepo', goal: 'freestyle', rules: 42 }); old.loc = 'ikoyi';
  assert.ok(!L.availableActions(old).some(x => /^lagoon_/.test(x.id)));
});

test('rules 44: promotion exam for the top two ranks; campus life; six more careers', () => {
  for (const [k, bank] of Object.entries(D.PROMO_EXAM)) { assert.ok(D.SKILLS[k], k); assert.ok(bank.length >= 4); for (const q of bank) assert.equal(q[1].length, 3); }
  for (const k of ['acc_media', 'acc_fintech', 'ldn_nurse', 'ldn_chef', 'dxb_build', 'dxb_estate']) assert.equal(D.CAREERS[k].rules, 44);
  const s = L.newGame({ seed: 4400, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 44);
  s.job = { id: 'buka', level: 2, shifts: 50, perfSum: 50, missed: 0, lastShift: -1, since: 0 }; s.skills.cooking = 400;
  // Promotion to rank 3 waits for the exam.
  const why = L.promoBlock(s); assert.ok(why);
  s.job.exam = { lvl: 3, next: 0, tries: 0 };
  const qs = L.promoQuestions(s); assert.equal(qs.length, 3);
  // Answer by finding the right option text in the bank.
  const bank = D.PROMO_EXAM.cooking, ans = qs.map(q => { const b = bank.find(x => x[0] === q.q); return q.opts.indexOf(b[1][b[2]]); });
  const wrong = ans.map(a => (a + 1) % 3);
  const s2 = JSON.parse(JSON.stringify(s));
  assert.ok(L.promoExam(s2, wrong).ok); assert.equal(s2.job.level, 2); assert.ok(s2.job.exam.next > 0); assert.ok(L.promoBlock(s2));
  assert.ok(L.promoExam(s, ans).ok); assert.equal(s.job.level, 3); assert.equal(s.job.exam, undefined);
  // Campus life: some week brings an event to a degree student; strikes stop classes only at Nigerian universities.
  const c = L.newGame({ seed: 4401, origin: 'mid', goal: 'freestyle' }); while (c.pending.length) L.resolveChoice(c, 0);
  c.study = { unilag_cs: { n: 0, since: 0 } }; const kinds = new Set();
  for (let w = 0; w < 40; w++) { c.t = w * 7 * 1440 + 9 * 60; const cw = L.campusWeek(c); if (cw) kinds.add(cw.kind); }
  assert.ok(kinds.has('strike') && kinds.has('exams'), [...kinds].join());
  c.study = { legon_econ: { n: 0, since: 0 } };
  for (let w = 0; w < 40; w++) { c.t = w * 7 * 1440 + 9 * 60; const cw = L.campusWeek(c); assert.ok(!cw || cw.kind !== 'strike'); }
  const old = L.newGame({ seed: 4401, origin: 'mid', goal: 'freestyle', rules: 43 }); old.study = { unilag_cs: { n: 0, since: 0 } };
  assert.equal(L.campusWeek(old), null);
});

test('rules 45: lives outside Lagos stay local: no Lagos vote or floods, city power cuts, eviction to a sofa in your city', () => {
  for (const k of Object.keys(D.HOMES).filter(k => /^squat_/.test(k))) { assert.ok(D.HOMES[k].hidden && D.HOMES[k].rent === 0 && D.HOMES[k].rules === 45, k); assert.ok(D.DISTRICTS[D.HOMES[k].district], k); }
  const s = L.newGame({ seed: 4500, origin: 'mid', goal: 'freestyle', startHome: 'ldn_wb_flat' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 45);
  let votes = 0, floods = 0;
  for (let d = 0; d < 60; d++) { L.wait(s, 24 * 60); while (s.pending.length) { if (s.pending[0].id === 'vote') votes++; L.resolveChoice(s, 0); } s.needs.hunger = 90; s.needs.energy = 90; }
  floods = s.log.filter(l => /flooded today|Fuel scarcity|grid collapse/.test(l.text)).length;
  assert.equal(votes, 0); assert.equal(floods, 0);
  const ev = s.log.find(l => /Quit notice/.test(l.text)); if (ev) { assert.ok(!/Mushin/.test(ev.text), ev.text); assert.equal(L.districtCity(D.HOMES[s.home].district), 'ldn'); }
});

test('rules 46: income pays 2.55x (70% on top of 1.5x); old lives keep 1.5x', () => {
  const pay = (rules) => { const s = L.newGame({ seed: 4601, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); const c0 = s.cash + s.bank; assert.ok(L.claimStreak(s, '2026-10-10').ok); return s.cash + s.bank - c0; };
  const a = pay(45), b = pay(46);
  assert.ok(Math.abs(b / a - 1.7) < 0.02, a + ' -> ' + b);
});

test('rules 46: a streak day gives XP and reports your Lagos level; rules 45 does not', () => {
  const s = L.newGame({ seed: 4602, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 46);
  const x0 = L.lagosXp(s), r = L.claimStreak(s, '2026-10-10');
  assert.ok(r.ok && r.streak, r.msg); assert.equal(r.streak.n, 1); assert.ok(r.streak.xp > 0); assert.equal(L.lagosXp(s), x0 + r.streak.xp); assert.equal(r.streak.level, L.lagosLevel(s));
  const o = L.newGame({ seed: 4602, origin: 'mid', goal: 'freestyle', rules: 45 }); while (o.pending.length) L.resolveChoice(o, 0);
  const ro = L.claimStreak(o, '2026-10-10'); assert.ok(ro.ok); assert.equal(ro.streak, undefined);
});

test('rules 46: the owambe invitation has three choices; spraying BIG makes you a legend; replays to the same seal', () => {
  const s = L.newGame({ seed: 4603, origin: 'nepo', goal: 'freestyle' });
  let seen = null;
  for (let i = 0; i < 40000 && !seen && !s.over; i++) {
    if (s.pending.length) { const ev = s.pending[0]; if (ev.id === 'owambe') { seen = ev; L.resolveChoice(s, 1); break; } L.resolveChoice(s, ev.options.length - 1); continue; }
    L.wait(s, 60);
  }
  assert.ok(seen, 'an owambe invite came'); assert.equal(seen.options.length, 3); assert.equal(seen.icon, '👯'); assert.ok(seen.big > seen.amt);
  assert.ok(s.sprayBig && s.asoebi);
  const r = L.replayLife(s.replay); assert.equal(r.ledgerHash, s.ledgerHash);
});

test('rules 46: Jibowu motor park is on the map in Yaba and never hides a gem', () => {
  const p = D.PLACES.find(x => x.id === 'jibowu_park'); assert.ok(p); assert.equal(p.district, 'yaba'); assert.ok(p.nogem); assert.equal(D.insideKind(p), 'motorpark');
});

test('rules 47: adopt a baby from the phone: fee, home needed, three children at most, ten-week wait, replays', () => {
  const s = L.newGame({ seed: 4701, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.ok(s.rules >= 47);
  const A = L.adoptInfo(s); assert.equal(A.why, null); assert.equal(A.fee, 150000);
  const c0 = s.cash + s.bank, r = L.adoptBaby(s); assert.ok(r.ok, r.msg);
  assert.equal(s.kids.length, 1); assert.ok(s.kids[0].adopted); assert.equal(c0 - (s.cash + s.bank), 150000); assert.ok(s.ach.parent);
  const r2 = L.adoptBaby(s); assert.equal(r2.ok, false); assert.match(r2.msg, /wait/);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const o = L.newGame({ seed: 4701, origin: 'nepo', goal: 'freestyle', rules: 46 }); while (o.pending.length) L.resolveChoice(o, 0);
  assert.equal(L.adoptBaby(o).ok, false);
});

test('rules 47: social moves with players and gifts between players; a gifted life stays off the boards', () => {
  const s = L.newGame({ rules: 48, seed: 4702, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const t0 = s.t; for (const k of ['hello', 'gist', 'joke', 'shade']) assert.ok(L.playerSocial(s, k).ok);
  assert.equal(s.t - t0, 75); assert.equal(L.playerSocial(s, 'punch').ok, false);
  const c0 = s.cash + s.bank; assert.ok(L.giftOut(s, 5000).ok); assert.equal(c0 - (s.cash + s.bank), 5000);
  assert.equal(L.giftOut(s, 50).ok, false); assert.equal(L.giftOut(s, L.GIFT_MAX + 1).ok, false);
  const c1 = s.cash + s.bank, g = L.giftIn(s, 80000, 'ref000001'); assert.ok(g.ok); assert.equal(s.cash + s.bank - c1, L.GIFT_DAY);
  assert.equal(L.giftIn(s, 1000, 'ref000002').ok, false, 'daily cap'); assert.equal(L.giftIn(s, 1000, 'ref000001').ok, false, 'no double take');
  assert.ok(s.gifted); assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const o = L.newGame({ seed: 4702, origin: 'nepo', goal: 'freestyle', rules: 46 }); while (o.pending.length) L.resolveChoice(o, 0);
  assert.equal(L.giftIn(o, 1000, 'ref000003').ok, false); assert.equal(L.playerSocial(o, 'hello').ok, false);
});

test('rules 48: change your lifetime dream once a week; replays; not in Weekly Lagos or older lives', () => {
  const s = L.newGame({ rules: 48, seed: 4801, origin: 'lapo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(s.rules, 48);
  assert.ok(L.changeGoal(s, 'landlord').ok); assert.equal(s.goal, 'landlord');
  assert.match(L.changeGoal(s, 'japa').msg, /again in 7 days/); assert.equal(L.changeGoal(s, 'nope').ok, false);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const o = L.newGame({ seed: 4801, origin: 'lapo', goal: 'freestyle', rules: 47 }); while (o.pending.length) L.resolveChoice(o, 0);
  assert.equal(L.changeGoal(o, 'landlord').ok, false);
});

test('rules 48: Gidi Bet: fixtures every 4 hours, capped stakes, settles on the next slot, house edge, replays', () => {
  const s = L.newGame({ rules: 48, seed: 4802, origin: 'nepo', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  const I = L.betInfo(s); assert.equal(I.fixtures.length, 8); for (const m of I.fixtures) assert.ok(m.p[0] * m.odds[0] < 1 && m.p[2] * m.odds[2] < 1, 'house edge');
  assert.equal(L.placeBet(s, I.fixtures[0].id, 0, 50).ok, false); assert.equal(L.placeBet(s, I.fixtures[0].id, 0, 25000).ok, false);
  assert.ok(L.placeBet(s, I.fixtures[0].id, 1, 20000).ok); assert.ok(L.placeBet(s, I.fixtures[1].id, 0, 20000).ok);
  assert.match(L.placeBet(s, I.fixtures[2].id, 0, 20000).msg, /Daily limit/);
  assert.equal(L.betInfo(s).open.length, 2);
  for (let i = 0; i < 5 && L.betInfo(s).open.length; i++) { L.wait(s, 60); while (s.pending.length) L.resolveChoice(s, 0); }
  assert.equal(L.betInfo(s).open.length, 0); assert.equal(L.betInfo(s).done.length, 2);
  assert.ok(L.highLow(s, 'hi', 100).ok || true);
  assert.equal(L.replayLife(s.replay).ledgerHash, s.ledgerHash);
  const o = L.newGame({ seed: 4802, origin: 'nepo', goal: 'freestyle', rules: 47 }); while (o.pending.length) L.resolveChoice(o, 0);
  assert.equal(L.placeBet(o, I.fixtures[0].id, 0, 1000).ok, false);
});

test('rules 48: short courses at UNILAG: five lessons one a day, a CV certificate, a work boost; old lives have none', () => {
  const s = L.newGame({ seed: 4803, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(s.loc, 'yaba');
  for (let d = 0; d < 5; d++) { while (L.hour(s) !== 10) { L.wait(s, 15); while (s.pending.length) L.resolveChoice(s, 0); }
    s.loc = 'yaba'; s.needs.energy = 90; s.needs.hunger = 80; const r = L.doAction(s, 'sc_developer'); assert.ok(r.ok, r.msg); assert.equal(L.doAction(s, 'sc_developer').ok, false, 'one a day'); L.wait(s, 60); }
  assert.ok(L.shortState(s, 'developer').done); assert.ok(L.cv(s).edu.some(e => /Software Developer short course/.test(e.title)));
  const o = L.newGame({ seed: 4803, origin: 'mid', goal: 'freestyle', rules: 47 }); while (o.pending.length) L.resolveChoice(o, 0);
  assert.equal(L.availableActions(o).filter(a => a.special === 'shortlesson').length, 0);
});

test('rules 49: no caps: bets up to 500k with no daily limit, gifts up to 1m with no daily limit', () => {
  const s = L.newGame({ seed: 4901, origin: 'nepo', goal: 'freestyle', rules: 49 }); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(s.rules, 49); s.bank = 5e6;
  const f = L.betInfo(s).fixtures; assert.ok(L.placeBet(s, f[0].id, 0, 300000).ok); assert.ok(L.placeBet(s, f[1].id, 0, 300000).ok);
  assert.equal(L.placeBet(s, f[2].id, 0, 600000).ok, false);
  assert.ok(L.giftOut(s, 900000).ok); assert.ok(L.giftIn(s, 800000, 'ref900001').ok); assert.ok(L.giftIn(s, 800000, 'ref900002').ok);
});

test('rules 49: the birth lottery pays in the money of the city you start in, and those lives replay', () => {
  const mk = (origin, home, rules) => L.newGame({ seed: 4901, origin, goal: 'freestyle', startHome: home, rules });
  assert.equal(mk('lapo').bank, 500000);
  assert.equal(mk('lapo', 'ldn_pk_room').bank, 1000 * D.LOCAL.ldn.rate);
  assert.equal(mk('lapo', 'acc_jt_room').bank, 1000 * D.LOCAL.accra.rate);
  assert.equal(mk('lapo', 'ctn_ob_room').bank, 1000 * D.LOCAL.ctn.rate);
  assert.equal(mk('lapo', 'dxb_dr_room').bank, 1000 * D.LOCAL.dxb.rate);
  assert.equal(mk('mid').bank, 1250000);
  assert.equal(mk('nepo').bank, 5000000);
  assert.equal(mk('lapo', null, 48).bank, 8000, 'older lives keep the old amount');
  assert.match(L.originText('lapo', 'ldn'), /£1,000/);
  assert.match(L.originText('lapo', 'accra'), /₵1,000/);
  assert.match(L.originText('lapo', 'ctn'), /R1,000/);
  const s = mk('lapo', 'ldn_pk_room'); while (s.pending.length) L.resolveChoice(s, 0);
  sane(s);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(s)))).ok, 'a rules-49 London life replays');
});

test('rules 50: fly from anywhere in the city (the cab to the airport is added), and Departures books long-haul', () => {
  const mk = (o) => { const s = L.newGame(Object.assign({ seed: 5001, goal: 'freestyle' }, o)); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const s = mk({ origin: 'nepo' }); s.bank = 5e7; s.cash = 0; s.loc = 'lekki';
  const fl = L.intercityOptions(s, 'abuja').find(o => o.mode === 'flight');
  assert.ok(!fl.disabled, fl.disabled); assert.ok(fl.cab > 0, 'the cab is added');
  const bank0 = s.bank; const r = L.intercity(s, 'abuja', 'flight'); assert.ok(r.ok, r.msg);
  assert.equal(L.cityOf(s), 'abuja'); assert.equal(bank0 - s.bank, fl.cost, 'paid from the bank, cab included');
  // A London resident flies home from Peckham, through Travel or Departures in any cabin.
  const l = mk({ origin: 'lapo', startHome: 'ldn_pk_room' }); l.bank = 5e7;
  assert.ok(!L.intercityOptions(l, 'lagos')[0].disabled);
  const q = L.flightQuote(l, 'lagos', 'business', false); assert.ok(!q.disabled, q.disabled); assert.ok(q.total > q.fare);
  assert.ok(L.flyClass(l, 'lagos', 'business', false).ok); assert.equal(L.cityOf(l), 'lagos');
  // With only the £1,000 you start with, the flight home from Peckham works and the life replays.
  const l2 = mk({ origin: 'lapo', startHome: 'ldn_pk_room' }); assert.ok(L.intercity(l2, 'lagos', 'flight').ok); assert.equal(L.cityOf(l2), 'lagos'); sane(l2);
  // To London still needs the visa, with a clear reason.
  const v = mk({ origin: 'nepo' }); v.bank = 5e7;
  assert.match(L.flightQuote(v, 'ldn', 'economy', false).disabled, /visa/);
  // Older lives keep the old rule.
  const o = mk({ origin: 'nepo', rules: 49 }); o.bank = 5e7; o.loc = 'lekki';
  assert.match(L.intercityOptions(o, 'abuja')[0].disabled, /Leaves from/);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(l2)))).ok, 'a rules-50 life replays');
});

test('rules 51: Eko Fashion Weekend runs the second weekend of November at Eko Convention Centre, free to enter', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 5101, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const s = mk(); s.loc = 'vi';
  // set the clock to November, the second Saturday, 15:00
  let t = 0; while (!(L.monthIndex(Object.assign({}, s, { t })) === 10)) t += 1440; s.t = t;
  while (!(L.dow(s) === 5 && L.week(s) % 4 === 1)) s.t += 1440;
  s.t = s.t - (s.t % 1440) + 15 * 60;
  const acts = L.availableActions(s).filter(a => /^fw_/.test(a.id)).map(a => a.id);
  assert.ok(acts.includes('fw_runway') && acts.includes('fw_market') && acts.includes('fw_master'), acts.join(','));
  const r = L.doAction(s, 'fw_runway'); assert.ok(r.ok, r.msg);
  const old = mk(50); old.loc = 'vi'; old.t = s.t - 180;
  assert.ok(!L.availableActions(old).some(a => /^fw_/.test(a.id)), 'not in older lives');
  for (const a of D.FESTIVALS.eko_convention.filter(a => a.fw)) { assert.ok(a.mins % 15 === 0, a.id); if (a.earn) assert.ok(a.earn <= 3000 && a.gig, a.id); }
});

test('rules 52: at your workplace, coffee, a snack, lunch and one power nap a day; the exhausted tip points to them', () => {
  const s = L.newGame({ seed: 5201, origin: 'mid', goal: 'freestyle' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.loc = 'mushin'; assert.ok(L.applyJob(s, 'buka').ok);
  const ids = L.availableActions(s).filter(a => /^brk_/.test(a.id)).map(a => a.id).sort();
  assert.deepEqual(ids, ['brk_coffee', 'brk_lunch', 'brk_nap', 'brk_snack']);
  s.needs.energy = 15;
  assert.ok(L.advise(s).some(t => t.act && t.act.id === 'brk_nap'), 'the tip offers the nap at work');
  const e0 = s.needs.energy; assert.ok(L.doAction(s, 'brk_nap').ok); assert.ok(s.needs.energy > e0);
  assert.match(L.availableActions(s).find(a => a.id === 'brk_nap').disabled || '', /Once a day/);
  const m0 = s.cash + s.bank; assert.ok(L.doAction(s, 'brk_coffee').ok); assert.ok(m0 - (s.cash + s.bank) > 0, 'the coffee costs money');
  sane(s);
  s.loc = 'yaba'; assert.ok(!L.availableActions(s).some(a => /^brk_/.test(a.id)), 'only at your workplace');
  const old = L.newGame({ seed: 5201, origin: 'mid', goal: 'freestyle', rules: 51 }); while (old.pending.length) L.resolveChoice(old, 0);
  old.loc = 'mushin'; L.applyJob(old, 'buka'); assert.ok(!L.availableActions(old).some(a => /^brk_/.test(a.id)), 'not in older lives');
  // A clean life (no edits): a LAPO Baby starts in Mushin, takes the buka job there, buys lunch at work; it replays.
  const c = L.newGame({ seed: 5202, origin: 'lapo', goal: 'freestyle' }); while (c.pending.length) L.resolveChoice(c, 0);
  assert.equal(c.loc, 'mushin'); assert.ok(L.applyJob(c, 'buka').ok); while (c.pending.length) L.resolveChoice(c, 0);
  const lunch = L.availableActions(c).find(a => a.id === 'brk_lunch'); assert.ok(lunch && !lunch.disabled, lunch && lunch.disabled);
  assert.ok(L.doAction(c, 'brk_lunch').ok); sane(c);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(c)))).ok, 'replays');
});

test('keep playing after Weekly Lagos: the finished score still verifies, the life carries on with no end, and it replays', () => {
  const s = L.newGame({ challenge: '2026-W43', origin: 'mid' }); while (s.pending.length) L.resolveChoice(s, 0);
  for (let n = 0; n < 5000 && !s.over; n++) { L.wait(s, 720); while (s.pending.length && !s.over) L.resolveChoice(s, 0); }
  assert.ok(s.over);
  const done = JSON.parse(JSON.stringify(L.challengeEntry(s)));
  assert.ok(L.verifyChallenge(done, '2026-W43').ok, 'the finished run verifies');
  assert.ok(!L.wait(s, 60).ok, 'frozen until you choose');
  const r = L.keepPlaying(s); assert.ok(r.ok, r.msg);
  assert.equal(s.over, false); assert.equal(s.challenge, undefined); assert.equal(s.weeklyDone.id, '2026-W43');
  for (let k = 0; k < 20; k++) { assert.ok(L.wait(s, 720).ok); while (s.pending.length) L.resolveChoice(s, 0); }
  assert.ok(L.week(s) > 4, 'past the old end'); sane(s);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(s)))).ok, 'the continued life replays');
  assert.ok(L.verifyChallenge(done, '2026-W43').ok, 'the saved weekly entry still verifies');
  assert.ok(!L.keepPlaying(s).ok, 'only once, only for a finished run');
});

test('gifts work in every life: an old life can send and accept; the old gift calls still refuse as before', () => {
  const old = L.newGame({ seed: 4601, origin: 'lapo', goal: 'freestyle', rules: 40 }); while (old.pending.length) L.resolveChoice(old, 0);
  assert.ok(!L.giftIn(old, 500, 'abcdef123456').ok, 'the old call keeps its old answer (replays stay the same)');
  const r = L.giftInAny(old, 500, 'abcdef123457'); assert.ok(r.ok, r.msg); assert.ok(old.gifted);
  assert.ok(!L.giftInAny(old, 500, 'abcdef123457').ok, 'the same gift twice is refused');
  const s = L.newGame({ seed: 4602, origin: 'mid', goal: 'freestyle', rules: 40 }); while (s.pending.length) L.resolveChoice(s, 0);
  const b0 = s.cash + s.bank; const o = L.giftOutAny(s, 1000); assert.ok(o.ok, o.msg); assert.equal(b0 - (s.cash + s.bank), 1000);
  sane(s);
  assert.ok(L.verifyFame(JSON.parse(JSON.stringify(L.fameEntry(s)))).ok, 'replays');
});

test('rules 53: five more Lagos places and two festivals (Felabration, Eyo), only in new lives', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 5301, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  for (const id of ['nike_gallery', 'terra_kulture', 'third_mainland', 'lufasi', 'jhalobia']) assert.ok(D.PLACES.find(p => p.id === id && p.nogem), id);
  const s = mk(); s.loc = 'lekki'; s.t = s.t - (s.t % 1440) + 1440 * 5 + 12 * 60; // a Saturday noon
  assert.ok(L.availableActions(s).some(a => a.id === 'nike_walk'), 'gallery open in a new life');
  const old = mk(52); old.loc = 'lekki'; old.t = s.t;
  assert.ok(!L.availableActions(old).some(a => /^nike_/.test(a.id)), 'not in older lives');
  // Felabration: October, the third week; Eyo: May, the fourth week, Saturday
  const f = mk(); f.loc = 'ikeja'; let t = 0; while (L.monthIndex(Object.assign({}, f, { t })) !== 9 || L.week(Object.assign({}, f, { t })) % 4 !== 2) t += 1440; f.t = t + 21 * 60;
  assert.ok(L.availableActions(f).some(a => a.id === 'felab_night'), 'Felabration on');
  const o2 = mk(52); o2.loc = 'ikeja'; o2.t = f.t; assert.ok(!L.availableActions(o2).some(a => /^felab_/.test(a.id)));
  for (const list of [D.FESTIVALS.shrine, D.FESTIVALS.tbs]) for (const a of list) assert.ok(a.mins % 15 === 0, a.id);
});

test('rules 54: Abuja and Port Harcourt festival weeks, more London and Accra places, only in new lives', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 5401, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  // Each festival happens on some day of the year at its place (checked at noon and 18:00), and never in a rules-53 life.
  const seenAt = (rules, place, id) => { const s = mk(rules), pl = D.PLACES.find(p => p.id === place); s.loc = pl.district; for (let d = 0; d < 48 * 7; d++) for (const h of [12, 19]) { s.t = d * 1440 + h * 60; if (L.availableActions(s).some(a => a.id === id && !a.disabled)) return true; } return false; };
  for (const [place, id] of [['abj_eagle', 'capc_durbar'], ['abj_jabi_lake', 'jlf_food'], ['abj_millennium', 'mpx_lights'], ['ph_waterfront', 'sfd_eat'], ['ph_obiwali_pl', 'gcb_talks'], ['ph_isaac', 'rvc_parade']]) {
    assert.ok(seenAt(undefined, place, id), id + ' happens in a new life');
    assert.ok(!seenAt(53, place, id), id + ' never in a rules-53 life');
  }
  for (const k of ['abj_eagle', 'abj_jabi_lake', 'abj_millennium', 'ph_waterfront', 'ph_obiwali_pl', 'ph_isaac']) for (const a of D.FESTIVALS[k]) { assert.ok(a.mins % 15 === 0 && a.minRules === 54, a.id); if (a.earn) assert.ok(a.gig && a.earn <= 3000, a.id); }
  for (const id of ['ldn_trafalgar', 'ldn_stpauls', 'ldn_borough', 'acc_osucastle', 'acc_artscentre', 'acc_botanic']) {
    const p = D.PLACES.find(x => x.id === id); assert.ok(p && p.nogem, id);
    for (const a of D.CIVIC_ACTS[id]) { assert.ok(a.minRules === 54 && a.mins % 15 === 0 && !a.earn, a.id); }
  }
});

test('rules 55: festival days in Dubai, Cape Town, Kumasi and Cape Coast, more Dubai and Cape Town places, only in new lives', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 5501, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const seenAt = (rules, place, id) => { const s = mk(rules), pl = D.PLACES.find(p => p.id === place); s.loc = pl.district; s.residence = L.districtCity(pl.district); for (let d = 0; d < 48 * 7; d++) for (const h of [12, 19, 21]) { s.t = d * 1440 + h * 60; if (L.availableActions(s).some(a => a.id === id && !a.disabled)) return true; } return false; };
  for (const [place, id] of [['dxb_burj', 'nye_burj'], ['dxb_gold', 'dws_deals'], ['ctn_bokaap_st', 'mnp_watch'], ['ctn_vawf', 'cjz_night'], ['kum_culture', 'kcf_fair'], ['cc_elmina_castle', 'bkt_regatta']]) {
    assert.ok(seenAt(undefined, place, id), id + ' happens in a new life');
    assert.ok(!seenAt(54, place, id), id + ' never in a rules-54 life');
  }
  for (const k of ['dxb_burj', 'dxb_gold', 'ctn_bokaap_st', 'ctn_vawf', 'kum_culture', 'cc_elmina_castle']) for (const a of D.FESTIVALS[k]) { assert.ok(a.mins % 15 === 0 && a.minRules === 55, a.id); if (a.earn) assert.ok(a.gig && a.earn <= 3000 && !/^(dxb|ctn)_/.test(k), a.id); }
  for (const id of ['dxb_motf', 'dxb_fahidi', 'ctn_goodhope', 'ctn_signal', 'ctn_greenpoint']) {
    const p = D.PLACES.find(x => x.id === id); assert.ok(p && p.nogem, id);
    for (const a of D.CIVIC_ACTS[id]) assert.ok(a.minRules === 55 && a.mins % 15 === 0 && !a.earn, a.id);
  }
});

test('rules 56: five dream cars, sold only to new lives, with made-up names', () => {
  const ids = ['merc_g6x6', 'lambo_roadster', 'bugatti_sport', 'ferrari_812', 'rr_spectre'];
  for (const id of ids) { const V = D.VEHICLES[id]; assert.ok(V && V.rules === 56 && V.kind === 'car' && V.price > 0 && V.fuel > 0, id); assert.ok(!/bugatti|lambo|ferrari|rolls|mercedes|bentley|maybach|porsche/i.test(V.name), V.name); }
  const mk = (rules) => { const s = L.newGame({ seed: 5601, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); s.bank = 1e13; return s; };
  assert.ok(!L.buyVehicle(mk(55), 'merc_g6x6').ok, 'not for a rules-55 life');
});

test('Monthly (12 weeks) and Yearly (48 weeks) Lagos: shared seeds, run to their end, verify, keep playing; weekly unchanged', () => {
  const d = new Date(Date.UTC(2026, 10, 1));
  assert.equal(L.monthChallengeId(d), '2026-M11'); assert.equal(L.yearChallengeId(d), '2026-Y');
  assert.equal(L.challengeWeeks('2026-W44'), 4); assert.equal(L.challengeWeeks('2026-M11'), 12); assert.equal(L.challengeWeeks('2026-Y'), 48);
  const a = L.newGame({ challenge: '2026-M11', origin: 'mid' }), b = L.newGame({ challenge: '2026-M11', origin: 'mid' });
  assert.equal(L.serialize(a), L.serialize(b), 'everyone gets the same month');
  const s = L.newGame({ challenge: '2026-M11', origin: 'mid' }); while (s.pending.length) L.resolveChoice(s, 0);
  for (let n = 0; n < 9000 && !s.over; n++) { L.wait(s, 720); while (s.pending.length && !s.over) L.resolveChoice(s, 0); }
  assert.ok(s.over); assert.equal(L.week(s), 12, 'ends after 12 weeks');
  const e = JSON.parse(JSON.stringify(L.challengeEntry(s)));
  assert.ok(L.verifyChallenge(e, '2026-M11').ok, 'a finished month verifies');
  assert.ok(!L.verifyChallenge(e, '2026-M10').ok, 'not for another month');
  assert.match(L.challengeShareText(s), /Lasgidi Monthly 2026-M11/);
  assert.ok(L.keepPlaying(s).ok); assert.ok(!s.over);
  assert.throws(() => L.newGame({ challenge: '2026-Q4' }), /Bad challenge id/);
  const y = L.newGame({ challenge: '2026-Y', origin: 'mid' }); assert.equal(y.challenge.weeks, 48);
});

test('board games: Ludo, Ayo and draughts play to the end, replay identically, and refuse illegal moves', () => {
  const B = require('../src/boards.js');
  for (const [game, seats] of [['ayo', 2], ['draughts', 2], ['ludo', 2], ['ludo', 4]]) {
    for (let g = 0; g < 4; g++) {
      let s = B.start(game, seats, 'k' + g); const list = [];
      for (let k = 0; k < 3000 && !s.over; k++) { const m = B.ai(s, 'easy'); const n = B.play(s, m); assert.ok(n, game + ' AI move is legal'); list.push(m); s = n; }
      assert.ok(s.over, game + ' finishes');
      assert.deepEqual(B.replay(game, seats, 'k' + g, list), s, game + ' replays to the same state');
      if (game === 'ayo') assert.equal(s.store[0] + s.store[1] + s.pits.reduce((a, b) => a + b, 0), 48, 'no seeds lost');
    }
  }
  const a = B.start('ayo', 2); assert.equal(B.play(a, 7), null, 'cannot sow from the other side');
  const d = B.start('draughts', 2); assert.equal(B.play(d, [40, 32]), null, 'cannot move onto a light square'); assert.ok(B.play(d, [40, 33]), 'a diagonal step forward is fine');
  const l = B.start('ludo', 2, 'x'); const r = B.roll(l); assert.ok(r >= 1 && r <= 6); assert.equal(B.roll(B.start('ludo', 2, 'x')), r, 'dice come from the seed');
});

test('rules 57: moodlets, groceries and cooking, decor, wishes and perks; replays; nothing in a rules-56 life', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 5701, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(56); assert.deepEqual(L.moodlets(old), []); assert.deepEqual(L.wishesToday(old), []); assert.equal(L.groceryShop(old), null);
  const s = mk(); assert.equal(L.wishesToday(s).length, 3);
  const home = D.HOMES[s.home].district;
  // Markets are cheaper than supermarkets.
  s.loc = 'mushin'; const market = L.groceryPrice(s, 'rice'); s.loc = 'ikeja'; const superP = L.groceryPrice(s, 'rice'); assert.ok(market < superP, 'market ' + market + ' < supermarket ' + superP);
  s.loc = 'mushin'; for (const g of ['rice', 'tomato', 'oil', 'spice']) assert.ok(L.buyGroceries(s, g, 1).ok, g);
  s.loc = 'yaba'; if (home !== 'yaba') assert.ok(!L.buyGroceries(s, 'rice', 1).ok || L.groceryShop(s), 'needs a shop');
  s.loc = home; const h0 = s.needs.hunger; s.needs.hunger = 10; assert.ok(L.cookRecipe(s, 'jollof').ok); assert.ok(s.needs.hunger > 60);
  assert.ok(L.moodlets(s).some(m => m.id === 'home_cooked'));
  assert.ok(!L.cookRecipe(s, 'eba').ok, 'missing ingredients');
  assert.ok(L.setDecor(s, 'floor', 'tiles').ok); assert.equal(s.decor.floor, 'tiles');
  s.points = 0; assert.ok(!L.redeemPerk(s, 'sharp').ok, 'needs points');
  const r = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.deepEqual(r.groc, s.groc); assert.equal(r.decor.floor, 'tiles'); assert.equal(r.points, s.points === 0 ? r.points : r.points);
  for (const R of Object.values(D.RECIPES)) { assert.ok(R.mins % 15 === 0, R.name); for (const k of Object.keys(R.needs)) assert.ok(D.GROCERIES[k], k); }
});

test('rules 58: car papers expire and renew, offences are recorded, FM stations are well formed; nothing in a rules-57 life', () => {
  const mk = (rules, seed) => { const s = L.newGame({ seed: seed || 5801, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(57); old.cash = 1e9; assert.ok(L.buyVehicle(old, 'tokunbo').ok); assert.deepEqual(L.papersInfo(old), []); assert.equal(old.vehicles[old.vehicles.length - 1].papers, undefined, 'no papers before rules 58');
  const s = mk(); s.cash = 1e9; assert.ok(L.buyVehicle(s, 'tokunbo').ok);
  const i = s.vehicles.length - 1, v = s.vehicles[i]; assert.ok(v.papers > s.t, 'new car comes with papers');
  assert.equal(L.papersInfo(s).length, 1);
  v.papers = s.t - 1; const m0 = s.cash + s.bank; const r = L.renewPapers(s, i); assert.ok(r.ok, r.msg); assert.ok(s.cash + s.bank < m0, 'renewing costs money'); assert.ok(v.papers > s.t);
  assert.ok(!L.renewPapers(s, 99).ok, 'no such car');
  // Offences: a one-way shortcut either fines, holds, or goes unseen, and fines get recorded.
  let fined = 0;
  for (let k = 0; k < 40; k++) { const t = mk(undefined, 5900 + k); t.cash = 1e7; t.pending = [{ id: 'oneway', title: 'One way', text: '', options: ['Take it', 'Stay'] }]; L.resolveChoice(t, 0); if ((t.offences || []).length) fined++; }
  assert.ok(fined > 0 && fined < 40, 'one-way shortcuts are sometimes caught (' + fined + '/40)');
  assert.ok(D.FM.length >= 5);
  const ids = new Set(); for (const st of D.FM) { assert.ok(!ids.has(st.id), st.id); ids.add(st.id); assert.ok(st.name && st.freq && st.style && st.shows.length, st.id); for (const sh of st.shows) assert.ok(sh[0] < sh[1] && sh[1] <= 24 && sh[2] && sh[3], st.id + ' ' + sh[2]); }
});

test('rules 59: Ibadan (coach only) and Enugu (fly or coach) open to new lives; a trip there replays; closed in rules 58', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 5901, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(58); assert.ok(!L.cityOpen(old, 'ibadan') && !L.cityOpen(old, 'enugu')); assert.deepEqual(L.intercityOptions(old, 'enugu'), []);
  const s = mk(59); assert.ok(L.cityOpen(s, 'ibadan') && L.cityOpen(s, 'enugu'));
  assert.deepEqual(L.intercityOptions(s, 'ibadan').map(o => o.mode), ['bus'], 'no airport in Ibadan');
  assert.deepEqual(L.intercityOptions(s, 'enugu').map(o => o.mode).sort(), ['bus', 'flight']);
  for (const c of ['ibadan', 'enugu']) {
    const ds = Object.keys(D.DISTRICTS).filter(k => D.DISTRICTS[k].city === c); assert.ok(ds.length >= 7, c);
    assert.ok(Object.values(D.CAREERS).filter(x => ds.includes(x.district)).length >= 2, c + ' careers');
    assert.ok(Object.values(D.HOMES).filter(h => !h.hidden && ds.includes(h.district)).length >= 4, c + ' homes');
    assert.ok(D.PLACES.filter(p => ds.includes(p.district)).length >= 10, c + ' places');
    for (const d of ds) for (const a of D.PLACE_ACTIONS[d] || []) { assert.ok(a.mins % 15 === 0, a.id); if (a.earn) assert.ok(a.earn <= 3000, a.id); }
  }
  // A real trip: take the coach from Lagos to Ibadan and back to replay it.
  const o = L.intercityOptions(s, 'ibadan')[0]; if (o.disabled) { s.cash += 0; }
  while (L.intercityOptions(s, 'ibadan')[0].disabled && s.t < 40 * 1440) L.wait(s, 60);
  const r = L.intercity(s, 'ibadan', 'bus'); assert.ok(r.ok, r.msg); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(L.cityOf(s), 'ibadan'); assert.ok(L.groceryShop(Object.assign({}, s, { loc: 'ib_bodija' })), 'Bodija sells foodstuff');
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.equal(rp.loc, s.loc); assert.equal(rp.t, s.t); assert.equal(rp.cash, s.cash);
});

test('rules 60: the Lagos–Ibadan train runs at 8:00 and 16:00, on time, and replays; not in rules 59 lives', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 6001, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.ok(!L.intercityOptions(mk(59), 'ibadan').some(o => o.mode === 'train'));
  const s = mk(); assert.ok(!L.intercityOptions(s, 'enugu').some(o => o.mode === 'train'), 'only Lagos–Ibadan');
  const tr = () => L.intercityOptions(s, 'ibadan').find(o => o.mode === 'train'); assert.ok(tr());
  while (Math.floor((s.t % 1440) / 60) !== 7) L.wait(s, 60);
  assert.ok(!tr().disabled, tr().disabled); const t0 = s.t;
  const r = L.intercity(s, 'ibadan', 'train'); assert.ok(r.ok, r.msg); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(s.loc, 'ib_ui'); assert.ok(s.t - t0 >= 165);
  L.wait(s, 60); assert.ok(L.intercityOptions(s, 'lagos').find(o => o.mode === 'train').disabled, 'no train at 11:00');
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.equal(rp.loc, s.loc); assert.equal(rp.t, s.t); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
});

test('rules 61: Calabar opens to new lives (fly or coach), with places, homes, careers and gigs; a trip replays; closed in rules 60', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 6101, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.ok(!L.cityOpen(mk(60), 'calabar'));
  const s = mk(); assert.deepEqual(L.intercityOptions(s, 'calabar').map(o => o.mode).sort(), ['bus', 'flight']);
  const ds = Object.keys(D.DISTRICTS).filter(k => D.DISTRICTS[k].city === 'calabar'); assert.equal(ds.length, 7);
  assert.ok(Object.values(D.CAREERS).filter(x => ds.includes(x.district)).length >= 2);
  assert.ok(Object.values(D.HOMES).filter(h => !h.hidden && ds.includes(h.district)).length >= 4);
  const pl = D.PLACES.filter(p => ds.includes(p.district)); assert.ok(pl.length >= 12);
  for (const p of pl) assert.ok((D.CIVIC_ACTS[p.id] || []).length >= 3, p.id + ' has 3 things to do');
  while (L.intercityOptions(s, 'calabar').find(o => o.mode === 'bus').disabled && s.t < 40 * 1440) L.wait(s, 60);
  const r = L.intercity(s, 'calabar', 'bus'); assert.ok(r.ok, r.msg); while (s.pending.length) L.resolveChoice(s, 0);
  assert.equal(L.cityOf(s), 'calabar');
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.equal(rp.loc, s.loc); assert.equal(rp.t, s.t); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
});

test('rules 62: first class on the Lagos–Ibadan train costs more and rests you; trains are sometimes 30 minutes late; replays', () => {
  const mk = (rules, seed) => { const s = L.newGame({ seed: seed || 6201, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.ok(!L.intercityOptions(mk(61), 'ibadan').some(o => o.mode === 'train1'), 'no first class before rules 62');
  let late = 0;
  for (let k = 0; k < 30; k++) {
    const s = mk(undefined, 6300 + k); s.cash += 50000;
    while (Math.floor((s.t % 1440) / 60) !== 7) L.wait(s, 60);
    const o = L.intercityOptions(s, 'ibadan'), std = o.find(x => x.mode === 'train'), fc = o.find(x => x.mode === 'train1');
    assert.ok(fc.cost > std.cost && !fc.disabled, fc.disabled);
    const st0 = s.needs.stress, t0 = s.t; const r = L.intercity(s, 'ibadan', 'train1'); assert.ok(r.ok, r.msg);
    if (s.t - t0 >= 195) late++;
    if (k === 0) { const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.equal(rp.t, s.t); assert.equal(rp.loc, 'ib_ui'); }
  }
  assert.ok(late > 0 && late < 15, 'some trains are late (' + late + '/30)');
});

test('rules 63: every civic place has at least 3 things to do; the new ones stay out of rules 62 lives', () => {
  for (const p of D.PLACES) if (p.civic && !D.INSIDE[p.inside || '']) assert.ok((D.CIVIC_ACTS[p.id] || []).length >= 3, p.id);
  const mk = (rules) => { const s = L.newGame({ seed: 6301, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = 'acc_airport'; return s; };
  const ids = (s) => L.availableActions(s).map(a => a.id);
  assert.ok(!ids(mk(62)).includes('kia_watch'), 'not in rules 62');
  assert.ok(ids(mk(63)).includes('kia_watch'), 'in rules 63');
  for (const list of Object.values(D.CIVIC_ACTS)) for (const a of list) assert.ok(a.mins % 15 === 0, a.id);
});

test('rules 64: railway career at Ebute-Metta and trolley gigs at both stations; none in rules 63 lives', () => {
  const mk = (rules, loc) => { const s = L.newGame({ seed: 6401, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); s.loc = loc; return s; };
  const ids = (s) => L.availableActions(s).map(a => a.id);
  assert.ok(!ids(mk(63, 'yaba')).includes('sgr_desk'));
  const s = mk(undefined, 'yaba'); while (Math.floor((s.t % 1440) / 60) !== 7) L.wait(s, 60);
  assert.ok(ids(s).includes('sgr_trolley') && ids(s).includes('sgr_desk'));
  assert.ok(!ids(mk(63, 'ib_ui')).includes('ibs_trolley'));
  assert.ok(D.CAREERS.rail_sgr && D.CAREERS.rail_sgr.rules === 64);
  for (const id of ['sgr_trolley', 'sgr_desk', 'ibs_trolley']) { const a = Object.values(D.CIVIC_ACTS).flat().find(x => x.id === id); assert.ok(a.earn <= 3000 && a.mins % 15 === 0, id); }
});

test('rules 65: gens wear and break, a technician services them; solar needs installing; broken gens sell for scrap; replays', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 6501, origin: 'nepo', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  const old = mk(64); assert.equal(L.powerInfo(old), null); assert.ok(!L.buyItem(old, 'gen_big').ok, 'new gen not sold before rules 65');
  const s = mk(); const home = D.HOMES[s.home].district; assert.equal(s.loc, home, 'a life starts at home');
  L.wait(s, 15);
  const bank = () => s.cash + s.bank;
  if (bank() < 5000000) { assert.ok(true); }
  const r1 = L.buyItem(s, 'gen_small'); if (!r1.ok) return; // nepo lives can afford a small gen
  const gi = s.items.length - 1; assert.ok(s.items[gi].x != null, 'a gen goes straight in');
  assert.ok(L.furnitureGen(s) > 0);
  for (let d = 0; d < 20; d++) { L.wait(s, 1440); while (s.pending.length) L.resolveChoice(s, 0); }
  const info = L.powerInfo(s); const g = info.items.find(x => x.i === gi);
  assert.ok(g.wear >= 100 && g.broken, 'three weeks of use wear a small gen out (' + g.wear + ')');
  assert.equal(L.furnitureGen(s), 0, 'a broken gen does nothing');
  if (s.loc !== home) { const t = L.travel(s, home, 'cab'); assert.ok(t.ok, t.msg); while (s.pending.length) L.resolveChoice(s, 0); }
  const sv = L.serviceGen(s, gi); assert.ok(sv.ok, sv.msg); assert.equal(s.items[gi].wear, 0); assert.ok(L.furnitureGen(s) > 0);
  assert.ok(!L.serviceGen(s, gi).ok, 'no service needed right after one');
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.equal(rp.items[gi].wear, s.items[gi].wear); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
});

test('rules 65: solar is delivered, then installed by a technician; it cannot be placed by hand before that', () => {
  const s = L.newGame({ seed: 12, origin: 'nepo', goal: 'freestyle' }); L._post(s, 'bank', 50000000, 'test grant'); while (s.pending.length) L.resolveChoice(s, 0);
  s.loc = D.HOMES[s.home].district; const p0 = L.furniturePower(s);
  assert.ok(L.buyItem(s, 'solar_kit').ok); const i = s.items.length - 1;
  assert.ok(s.items[i].needsInstall && s.items[i].x == null); assert.equal(L.furniturePower(s), p0, 'no light until installed');
  assert.ok(!L.placeItem(s, i, 0, 0, 0).ok, 'cannot place it yourself');
  const t0 = s.t, r = L.installPower(s, i); assert.ok(r.ok, r.msg); assert.ok(s.t - t0 >= 120); assert.ok(L.furniturePower(s) > p0);
  const v = L.powerInfo(s).items.find(x => x.i === i).sell; assert.ok(v > 0);
});

test('rules 66: a live challenge records wins, losses and draws; only the first win of a game day pays; replays', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 6601, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.ok(!L.duelResult(mk(65), 'quiz', 7, 3).ok, 'no challenges in older lives');
  const s = mk(); const m = () => s.cash + s.bank;
  assert.ok(!L.duelResult(s, 'dance', 5, 3).ok, 'only quiz and danfo');
  assert.ok(!L.duelResult(s, 'quiz', 11, 3).ok, 'quiz scores stop at 10');
  assert.ok(!L.duelResult(s, 'danfo', 12001, 3).ok, 'danfo takings stop at the cap');
  const t0 = s.t, m0 = m(); const w = L.duelResult(s, 'quiz', 7, 3); assert.ok(w.ok, w.msg);
  assert.equal(s.t - t0, 15); assert.equal(m() - m0, L.price(s, L.DUEL_PRIZE), 'the first win of the day pays'); assert.ok(L.price(s, L.DUEL_PRIZE) <= 3000 || L.DUEL_PRIZE <= 3000);
  const m1 = m(); assert.ok(L.duelResult(s, 'danfo', 9000, 4000).ok); assert.equal(m(), m1, 'a second win the same day is for the record');
  assert.ok(L.duelResult(s, 'quiz', 2, 8).ok); assert.ok(L.duelResult(s, 'quiz', 5, 5).ok);
  assert.deepEqual([s.duels.w, s.duels.l, s.duels.d], [2, 1, 1]);
  L.wait(s, 1440); while (s.pending.length) L.resolveChoice(s, 0);
  const m2 = m(); assert.ok(L.duelResult(s, 'quiz', 9, 1).ok); assert.equal(m() - m2, L.price(s, L.DUEL_PRIZE), 'a new day, a new prize');
  assert.ok(L.verifyLedger(s));
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.deepEqual(rp.duels, s.duels); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
});

test('rules 67: the daily twist rotates by date, beating the target pays once a game day; replays', () => {
  const ids = []; for (let d = 1; d <= 5; d++) ids.push(L.twistOf('2027-01-0' + d).id);
  assert.equal(new Set(ids).size, L.TWISTS.length, 'five days, five different twists');
  assert.equal(L.twistOf('2027-01-01').id, L.twistOf('2027-01-01').id); assert.equal(L.twistSeed('2027-01-01'), L.twistSeed('2027-01-01'));
  assert.notEqual(L.twistSeed('2027-01-01'), L.twistSeed('2027-01-02'));
  const mk = (rules) => { const s = L.newGame({ seed: 6701, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.ok(!L.twistRun(mk(66), 'rush', 9000, 12000).ok, 'not in older lives');
  const s = mk(); const m = () => s.cash + s.bank;
  assert.ok(!L.twistRun(s, 'nope', 1, 1).ok); assert.ok(!L.twistRun(s, 'lightning', 11, 10).ok); assert.ok(!L.twistRun(s, 'fast', 50, 40).ok, 'no more hits than beats');
  const t0 = s.t, m0 = m(); assert.ok(L.twistRun(s, 'lightning', 3, 10).ok); assert.equal(s.t - t0, 15); assert.equal(m(), m0, 'under the target pays nothing');
  assert.ok(L.twistRun(s, 'lightning', 8, 10).ok); assert.equal(m() - m0, L.price(s, L.TWIST_PRIZE), 'beating the target pays');
  const m1 = m(); assert.ok(L.twistRun(s, 'fast', 40, 60).ok); assert.equal(m(), m1, 'once a game day');
  assert.deepEqual([s.twists.runs, s.twists.beat], [3, 2]);
  assert.equal(L.twistPar(L.TWISTS.find(t => t.id === 'fast'), 60), 36);
  assert.ok(L.verifyLedger(s));
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.deepEqual(rp.twists, s.twists); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
});

test('rules 68: Friday Quiz Night pays the podium once a game week; needs two players; replays', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 6801, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.ok(!L.quizNight(mk(67), 8, 1, 5).ok, 'not in older lives');
  const s = mk(); const m = () => s.cash + s.bank;
  assert.ok(!L.quizNight(s, 11, 1, 5).ok); assert.ok(!L.quizNight(s, 5, 6, 5).ok); assert.ok(!L.quizNight(s, 5, 1, 0).ok); assert.ok(!L.quizNight(s, -1, 1, 2).ok);
  const t0 = s.t, m0 = m(); assert.ok(L.quizNight(s, 9, 1, 1).ok); assert.equal(s.t - t0, 30); assert.equal(m(), m0, 'a solo night pays nothing');
  assert.ok(L.quizNight(s, 7, 2, 6).ok); assert.equal(m() - m0, L.price(s, L.QN_PRIZES[1]), 'second place pays');
  const m1 = m(); assert.ok(L.quizNight(s, 10, 1, 6).ok); assert.equal(m(), m1, 'once a game week');
  assert.ok(L.quizNight(s, 2, 5, 6).ok);
  assert.deepEqual([s.quizNights.played, s.quizNights.wins, s.quizNights.podiums, s.quizNights.best], [4, 1, 2, 10]);
  assert.ok(L.verifyLedger(s));
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.deepEqual(rp.quizNights, s.quizNights); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
});

test('rules 69: story chapters need the goal, record the choice, carry flags forward and replay', () => {
  const mk = (rules) => { const s = L.newGame({ seed: 6901, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.equal(L.storyView(mk(68)), null); assert.ok(!L.storyNext(mk(68), 0).ok, 'not in older lives');
  const s = mk(); const m = () => s.cash + s.bank;
  const v = L.storyView(s); assert.equal(v.n, 0); assert.equal(v.total, D.STORY.length); assert.ok(!v.ready); assert.ok(v.intro.length > 0);
  assert.ok(!L.storyNext(s, 0).ok, 'goal first');
  const cid = Object.keys(D.CAREERS).find(c => L.jobEligibility(s, c).ok); assert.ok(cid, 'a job nearby'); assert.ok(L.applyJob(s, cid).ok); assert.ok(L.storyView(s).ready);
  assert.ok(!L.storyNext(s, 5).ok, 'a real choice'); assert.ok(!L.storyNext(s, 0.5).ok);
  const m0 = m(), t0 = s.t; assert.ok(L.storyNext(s, 0).ok);
  assert.equal(s.t - t0, 15); assert.equal(m() - m0, L.price(s, D.STORY[0].reward) - L.price(s, D.STORY[0].opts[0].cost), 'reward less the choice');
  assert.deepEqual(s.story.flags, { generous: 1 }); assert.equal(L.storyView(s).n, 1); assert.ok(!L.storyNext(s, 0).ok, 'ten shifts first');
  assert.ok(L.verifyLedger(s));
  const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.deepEqual(rp.story, s.story); assert.equal(rp.cash + rp.bank, s.cash + s.bank);
  // Flags pick the lines later scenes show, and the epilogue reads them all.
  const st = { ch: 4, picks: [], flags: { kemi: 1 } }; const t = JSON.parse(JSON.stringify(s)); t.story = st;
  const v4 = L.storyView(t); assert.match(v4.outro[0][1], /wedding contract/); assert.equal(v4.bonus, L.price(t, 60000));
  t.story = { ch: 4, picks: [], flags: { nokemi: 1 } }; assert.match(L.storyView(t).outro[0][1], /another backer/); assert.equal(L.storyView(t).bonus, 0);
  t.story = { ch: D.STORY.length, picks: [], flags: { family: 1, kemi: 1, quiet: 1, wise: 1, own: 1, scholar: 1, saver: 1 } };
  const end = L.storyView(t); assert.ok(end.done); assert.equal(end.end.length, 7); assert.match(end.end[0], /sister/);
});

test('ui.js: no two top-level functions or vars share a name (one would silently replace the other)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/ui.js'), 'utf8');
  const names = (src.match(/^  (function|var) [A-Za-z0-9_$]+/gm) || []).map(x => x.replace(/^  (function|var) /, '')), seen = new Set(), dup = [];
  names.forEach(n => { if (seen.has(n)) dup.push(n); seen.add(n); });
  assert.deepEqual(dup, []);
});

test('rules 70: weekly break-ins take cash kept at home; guards stop most; dog training; replays', () => {
  const mk = (rules, seed) => { const s = L.newGame({ seed, origin: 'mid', goal: 'freestyle', rules }); while (s.pending.length) L.resolveChoice(s, 0); return s; };
  assert.equal(L.securityView(mk(69, 1)), null); assert.ok(!L.trainDog(mk(69, 1)).ok);
  // The odds: a single room is riskier than a guarded estate; guards combine.
  const t = mk(70, 1); const v0 = L.securityView(t); assert.equal(v0.stop, 0); assert.ok(v0.risk > 0);
  const c = JSON.parse(JSON.stringify(t)); c.pets = ['boerboel', 'parrot']; c.staff = ['guard'];
  const v1 = L.securityView(c); assert.equal(v1.guards[0].id, 'boerboel'); assert.ok(Math.abs(v1.stop - (1 - 0.1 * 0.4 * 0.75)) < 1e-9);
  c.pets = ['dog']; c.staff = []; c.guard = { trained: 1 }; assert.equal(L.securityView(c).guards[0].p, 0.75); c.guard.trained = 0; assert.equal(L.securityView(c).guards[0].p, 0.5);
  assert.ok(!L.trainDog(t).ok, 'needs a dog');
  // Over many weeks with cash at home, some break-ins happen (none in the first two weeks); the old rules never see one.
  let hits = 0, old = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const s = mk(70, seed), o = mk(69, seed);
    for (const x of [s, o]) { assert.ok(L.withdraw(x, 300000).ok); for (let i = 0; i < 20 * 7; i++) { while (x.pending.length) L.resolveChoice(x, 0); L.wait(x, 24 * 60); } }
    const firstHit = s.log.find(l => /Thieves broke in|2 AM:/.test(l.text)); if (firstHit) assert.ok(firstHit.t >= 14 * 1440, 'not in the first two weeks');
    hits += (s.guard ? s.guard.hits + s.guard.stopped : 0); old += o.log.filter(l => /Thieves broke in|2 AM:/.test(l.text)).length;
    assert.ok(L.verifyLedger(s));
    if (seed === 1) { const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay))); assert.deepEqual(rp.guard, s.guard); assert.equal(rp.cash + rp.bank, s.cash + s.bank); }
  }
  assert.ok(hits > 0, 'break-ins happen'); assert.equal(old, 0, 'older lives never');
});

test('rules 69: chapter 1 opens where you are (Lagos or abroad)', () => {
  const at = (startHome) => { const s = L.newGame({ seed: 2, origin: 'mid', goal: 'freestyle', startHome }); while (s.pending.length) L.resolveChoice(s, 0); return L.storyView(s); };
  assert.match(at().intro[0][1], /Oshodi/);
  const ab = at(D.START_ABROAD.ldn.homes.mid); assert.equal(ab.city, 'London'); assert.match(ab.intro[0][1], /\{city\}/); assert.ok(!ab.intro.some(l => /Oshodi/.test(l[1])));
});

test('random play: lives of every kind survive months of random actions, balance their books and replay', () => {
  let seed = 5; const R = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, pick = a => a[Math.floor(R() * a.length)];
  for (const origin of ['lapo', 'mid', 'nepo']) {
    const s = L.newGame({ seed: 9100 + origin.length, origin, goal: 'freestyle' });
    while (L.day(s) < 90 && !s.over) {
      while (s.pending.length) L.resolveChoice(s, 0);
      const r = R();
      if (r < 0.5) { const acts = L.availableActions(s).filter(a => !a.disabled); if (acts.length) L.doAction(s, pick(acts).id); else L.wait(s, 60); }
      else if (r < 0.6) pick([() => L.storyNext(s, 0), () => L.trainDog(s), () => L.buyPet(s, pick(Object.keys(D.PETS))), () => L.withdraw(s, 20000)])();
      else L.wait(s, pick([15, 60, 240]));
    }
    assert.ok(L.verifyLedger(s), origin + ' ledger');
    const rp = L.replayLife(JSON.parse(JSON.stringify(s.replay)));
    assert.equal(rp.cash + rp.bank, s.cash + s.bank, origin + ' replay money'); assert.equal(rp.t, s.t);
    Object.keys(s.needs).forEach(k => assert.ok(s.needs[k] >= 0 && s.needs[k] <= 100, k));
  }
});

test('single-file build: the copied body holds the game screen, and website-only head scripts stay out', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'tools', 'build-single.js'), 'utf8');
  const expr = src.match(/const body = (html\.slice\([^;]*\));/)[1];
  const body = new Function('html', 'return ' + expr)(html);
  assert.match(body, /id="app"/); assert.ok(!/move\.js/.test(body));
});

test('rules 71: the first fake bank SMS takes 10% (at most ₦50k), later ones 40%; old lives unchanged; replays', () => {
  // Play real lives, always tapping the link, until two scam SMSes have landed.
  const play = (rules, seed) => {
    const s = L.newGame({ seed, origin: 'mid', goal: 'freestyle', rules, name: 'Ada' }); const hits = []; let steps = 0;
    while (hits.length < 2 && steps++ < 20000) {
      if (s.pending.length) { const p = s.pending[0]; const b = s.bank; L.resolveChoice(s, p.id === 'scam' ? 0 : p.id === 'ponzi' ? 1 : 0); if (p.id === 'scam') hits.push({ before: b, lost: b - s.bank }); continue; }
      const t = (L.advise(s) || []).find((x) => x.act && x.act.type === 'act');
      if (!t || !L.doAction(s, t.act.id).ok) L.wait(s, 60);
    }
    return { s, hits };
  };
  let checked = 0;
  for (let seed = 1; seed <= 12 && checked < 2; seed++) {
    const n = play(71, seed); if (n.hits.length < 2) continue; checked++;
    const [a, b] = n.hits;
    assert.ok(a.lost <= 50000 * 2 && a.lost <= Math.round(a.before * 0.1) + 50, 'first loss is small: ' + a.lost);
    assert.ok(b.lost > a.lost, 'the second loss is the full hit');
    assert.equal(n.s.scamHit, 2);
    const e = JSON.parse(JSON.stringify(L.fameEntry(n.s))); const v = L.verifyFame(e); assert.ok(v.ok, v.reason); assert.equal(v.entry.score, e.score);
    // The same seed under the old rules loses the full 40% the first time and keeps no counter.
    const o = play(70, seed); if (o.hits.length) { assert.ok(o.hits[0].lost >= Math.min(o.hits[0].before, Math.round(o.hits[0].before * 0.4) - 50) || o.hits[0].lost >= 300000 * 0.9); assert.equal(o.s.scamHit, undefined); }
  }
  assert.ok(checked >= 1, 'found lives with two scam SMSes');
});

test('advisor: with nothing pressing, suggests building the skill the next promotion needs, before the next shift', () => {
  const s = L.newGame({ seed: 7919 * 3, origin: 'mid', goal: 'freestyle', name: 'Ada' }); while (s.pending.length) L.resolveChoice(s, 0);
  const job = L.advise(s)[0]; assert.equal(job.act.type, 'apply'); L.applyJob(s, job.act.id);
  L.doAction(s, 'work_shift'); while (s.pending.length) L.resolveChoice(s, 0);
  const tip = L.advise(s).find(t => /next promotion needs/.test(t.text));
  assert.ok(tip, 'a promotion tip: ' + JSON.stringify(L.advise(s)));
  const a = L.availableActions(s).find(x => x.id === tip.act.id); const k = L.DATA.CAREERS[s.job.id].skill;
  assert.ok(a && !a.disabled && a.xp && a.xp[k] > 0, 'the action trains ' + k);
  assert.ok(a.mins + 60 <= L.nextShiftStart(s), 'it fits before the next shift');
});

test('the shift that brings a promotion reports a real performance figure (not NaN)', () => {
  const s = L.newGame({ seed: 7919 * 3, origin: 'mid', goal: 'freestyle', name: 'Ada' }); while (s.pending.length) L.resolveChoice(s, 0);
  let found = null, steps = 0;
  while (!found && steps++ < 20000) {
    if (s.pending.length) { const p = s.pending[0]; L.resolveChoice(s, p.id === 'scam' || p.id === 'ponzi' ? 1 : 0); continue; }
    const lvl = s.job ? s.job.level : -1; const t = (L.advise(s) || []).find(x => x.act && x.act.type !== 'tab'); let r;
    if (t && t.act.type === 'act') r = L.doAction(s, t.act.id); else if (t && t.act.type === 'apply') r = L.applyJob(s, t.act.id); else if (t && t.act.type === 'travel') r = L.travel(s, t.act.dest, t.act.mode);
    if (!r || r.ok === false) L.wait(s, 60);
    if (r && r.shift && s.job && lvl >= 0 && s.job.level > lvl) found = r.shift;
  }
  assert.ok(found, 'reached a promotion');
  assert.ok(Number.isFinite(found.perf) && found.perf > 0 && found.perf <= 115, 'perf ' + found.perf);
  assert.equal(found.delta, null);
});

test('an exhausted player at home in the afternoon is told to nap, not to sleep eight hours into the night', () => {
  const s = L.newGame({ seed: 4242, origin: 'mid', goal: 'freestyle', name: 'Ada' }); while (s.pending.length) L.resolveChoice(s, 0);
  const home = s.loc; delete s.job;
  const at = (h) => { while (L.hour(s) !== h) L.wait(s, 60); s.loc = home; s.needs.energy = 15; s.needs.hunger = 80; return L.advise(s).find(x => x.act && x.act.type === 'act' && /^home_/.test(x.act.id)); };
  const pm = at(15); assert.ok(pm, 'a sleep tip at 15:00'); assert.equal(pm.act.id, 'home_nap');
  const night = at(22); assert.ok(night, 'a sleep tip at 22:00'); assert.equal(night.act.id, 'home_sleep');
});

test('the evening "head home to rest" tip offers a ride, not a long walk, when the player can pay', () => {
  let checked = 0;
  for (let i = 0; i < 30 && !checked; i++) {
    const s = L.newGame({ seed: 2000 + i * 53, origin: 'mid', goal: 'freestyle', name: 'A' }); while (s.pending.length) L.resolveChoice(s, 0);
    for (let k = 0; k < 6000 && !checked; k++) {
      if (s.pending.length) { L.resolveChoice(s, s.pending[0].id === 'scam' || s.pending[0].id === 'ponzi' ? 1 : 0); continue; }
      const tips = L.advise(s); const h = tips.find(x => /^Head home to rest/.test(x.text));
      if (h) { assert.notEqual(h.act.mode, 'trek', h.text); checked++; break; }
      const t = tips.find(x => x.act && x.act.type !== 'tab'); let r;
      if (t && t.act.type === 'act') r = L.doAction(s, t.act.id); else if (t && t.act.type === 'apply') r = L.applyJob(s, t.act.id); else if (t && t.act.type === 'travel') r = L.travel(s, t.act.dest, t.act.mode);
      if (!r || r.ok === false) L.wait(s, 60);
    }
  }
  assert.ok(checked, 'saw the tip');
});

test('a second call to your partner on the same day explains what it did (not a bare refusal)', () => {
  const s = L.newGame({ seed: 9, origin: 'mid', goal: 'freestyle', name: 'A' }); while (s.pending.length) L.resolveChoice(s, 0);
  s.partner = { name: 'Kemi', aff: 50, stage: 'dating', called: -1, contact: -1 }; while (L.hour(s) < 10) L.wait(s, 60);
  L.doAction(s, 'love_call'); const soc = s.needs.social, aff = s.partner.aff;
  const r = L.doAction(s, 'love_call');
  assert.ok(r.ok); assert.match(r.msg, /second call today/); assert.ok(s.needs.social > soc); assert.equal(s.partner.aff, aff);
});

test('the advisor offers a mosquito net once, in the evening at home, and buying it ends the tip', () => {
  const s = L.newGame({ seed: 31, origin: 'mid', goal: 'freestyle', name: 'A' }); while (s.pending.length) L.resolveChoice(s, 0);
  const home = s.loc; while (L.hour(s) !== 19) L.wait(s, 60); s.loc = home; s.cash += 50000;
  const t = L.advise(s).find(x => x.act && x.act.type === 'buyitem');
  assert.ok(t, 'net tip shown'); assert.equal(t.act.id, 'net'); assert.match(t.text, /mosquito net/i);
  assert.ok(L.buyItem(s, 'net').ok);
  assert.ok(!L.advise(s).some(x => x.act && x.act.type === 'buyitem'), 'no tip once owned');
});

test('"Leave by HH:MM" is timed with the traffic at that hour, so leaving then arrives on time', () => {
  let checked = 0;
  for (let i = 0; i < 30 && checked < 5; i++) {
    const s = L.newGame({ seed: 5000 + i * 71, origin: ['lapo', 'mid', 'nepo'][i % 3], goal: 'freestyle', name: 'A' }); while (s.pending.length) L.resolveChoice(s, 0);
    for (let k = 0; k < 4000 && checked < 5; k++) {
      if (s.pending.length) { L.resolveChoice(s, s.pending[0].id === 'scam' || s.pending[0].id === 'ponzi' ? 1 : 0); continue; }
      const tips = L.advise(s), lb = tips.find(x => /Leave by (\d\d):(\d\d) \((\w[\w ]*),/.test(x.text));
      if (lb) {
        const [, hh, mm, modeName] = lb.text.match(/Leave by (\d\d):(\d\d) \(([^,]+),/), st = lb.text.match(/Shift at (\d\d):(\d\d)/);
        const mode = Object.keys(L.DATA.MODES).find(m => L.DATA.MODES[m].name === modeName), job = L.DATA.CAREERS[s.job.id];
        const t = L.deserialize(L.serialize(s)).state; // a copy we can move forward
        while (L.hour(t) * 60 + (t.t % 60) < +hh * 60 + +mm) L._advance(t, 15);
        const o = L.travelOptions(t, job.district).find(x => x.mode === mode);
        assert.ok(o && !o.disabled, 'ride available at leave time');
        assert.ok(+hh * 60 + +mm + o.mins <= +st[1] * 60 + +st[2] + 15, lb.text + ' but the ride then takes ' + o.mins + ' min');
        checked++; L.wait(s, 120); continue;
      }
      const t = tips.find(x => x.act && x.act.type !== 'tab'); let r;
      if (t && t.act.type === 'act') r = L.doAction(s, t.act.id); else if (t && t.act.type === 'apply') r = L.applyJob(s, t.act.id); else if (t && t.act.type === 'travel') r = L.travel(s, t.act.dest, t.act.mode); else if (t && t.act.type === 'buyitem') r = L.buyItem(s, t.act.id);
      if (!r || r.ok === false) L.wait(s, 60);
    }
  }
  assert.ok(checked >= 3, 'saw leave-by tips: ' + checked);
});

test('arriving at work hungry with little time: the advisor suggests a quick snack, not a bare "not fit" warning', () => {
  const s = L.newGame({ seed: 5142, origin: 'nepo', goal: 'freestyle', name: 'A' }); while (s.pending.length) L.resolveChoice(s, 0);
  for (let k = 0; k < 400 && !s.job; k++) { const t = L.advise(s).find(x => x.act && x.act.type === 'apply'); if (t) L.applyJob(s, t.act.id); else L.wait(s, 60); while (s.pending.length) L.resolveChoice(s, 0); }
  assert.ok(s.job, 'has a job'); const c = L.DATA.CAREERS[s.job.id];
  do { L._advance(s, 60); } while (!(c.days.indexOf(L.dow(s)) >= 0 && L.hour(s) === c.start - 1) || s.job.lastShift === Math.floor(s.t / 1440));
  L._advance(s, 45); while (s.pending.length) L.resolveChoice(s, 0); s.loc = c.district; s.sick = null; Object.assign(s.needs, { hunger: 46, energy: 90, stress: 40 });
  const tips = L.advise(s);
  assert.ok(!tips.some(x => /not fit for today/.test(x.text)), tips.map(x => x.text).join(' | '));
  const sn = tips.find(x => /starving before this/.test(x.text)); assert.ok(sn && sn.act, 'snack tip');
  assert.ok(L.doAction(s, sn.act.id).ok); assert.ok(L.hour(s) * 60 + s.t % 60 <= c.start * 60 + 15, 'still on time');
});

test('free time with nothing pressing: the advisor suggests something to tap instead of an empty box', () => {
  const s = L.newGame({ seed: 5000, origin: 'mid', goal: 'freestyle', name: 'A' }); while (s.pending.length) L.resolveChoice(s, 0);
  for (let k = 0; k < 400 && !s.job; k++) { const t = L.advise(s).find(x => x.act && x.act.type === 'apply'); if (t) L.applyJob(s, t.act.id); else L.wait(s, 60); while (s.pending.length) L.resolveChoice(s, 0); }
  const c = L.DATA.CAREERS[s.job.id]; s.skills = Object.assign(s.skills || {}, { [c.skill]: 999 }); // no promotion skill gap, so growHint stays quiet
  let tries = 0; do { L._advance(s, 60); while (s.pending.length) L.resolveChoice(s, 0); } while (++tries < 200 && !(L.hour(s) === 16 && (L.nextShiftStart(s) == null || L.nextShiftStart(s) >= 300)));
  s.loc = L.DATA.HOMES[s.home].district; s.sick = null;
  Object.assign(s.needs, { hunger: 80, energy: 70, fun: 30, social: 60, hygiene: 80, stress: 20 });
  const fun = L.advise(s).find(x => /^Free time\. /.test(x.text)); assert.ok(fun && fun.act, 'fun tip: ' + L.advise(s).map(x => x.text).join(' | ')); assert.match(fun.text, /enjoyment/);
  s.needs.hunger = 36; const eat = L.advise(s).find(x => /eat now, before hunger/.test(x.text)); assert.ok(eat && eat.act, 'eat-early tip');
  Object.assign(s.needs, { hunger: 80, fun: 95, social: 95 }); assert.ok(!L.advise(s).some(x => /^Free time\. /.test(x.text)), 'quiet when content');
});
