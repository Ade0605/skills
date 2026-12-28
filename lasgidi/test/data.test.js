'use strict';
// Content checks across all game data: every activity, job, home and place follows the rules the engine relies on,
// so a new piece of content cannot slip in a broken time, a missing district or a pay cut on promotion.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/engine.js');
const D = L.DATA;

function allActivities() {
  const out = [];
  (function walk(o, path, depth) {
    if (!o || typeof o !== 'object' || depth > 7) return;
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, path + '[' + i + ']', depth + 1)); return; }
    if (typeof o.id === 'string' && typeof o.label === 'string' && typeof o.mins === 'number') out.push({ a: o, path });
    for (const k in o) walk(o[k], path + '.' + k, depth + 1);
  })(D, 'D', 0);
  return out;
}

test('every activity takes a positive whole number of 15-minute steps and has sane numbers', () => {
  const acts = allActivities();
  assert.ok(acts.length > 1000, 'found the activities (' + acts.length + ')');
  for (const { a, path } of acts) {
    assert.ok(a.mins > 0 && a.mins % 15 === 0, path + ' ' + a.id + ': mins ' + a.mins);
    assert.ok(a.label.trim() === a.label && a.label.length > 0, path + ': label');
    for (const k of ['cost', 'price', 'earn']) if (a[k] != null) assert.ok(Number.isFinite(a[k]) && a[k] >= 0, path + ' ' + a.id + ': ' + k);
    if (a.fx) for (const k in a.fx) assert.ok(Number.isFinite(a.fx[k]), path + ' ' + a.id + ': fx.' + k);
    if (a.when && a.when.from != null) assert.ok(a.when.from >= 0 && a.when.to <= 24 && a.when.from < a.when.to, path + ' ' + a.id + ': window');
  }
});

test('no two activities at one place share a label', () => {
  for (const group of [D.PLACE_ACTIONS || {}, D.CIVIC_ACTS || {}]) {
    for (const [where, acts] of Object.entries(group)) {
      const seen = new Set();
      for (const a of acts) { const k = a.label.toLowerCase(); assert.ok(!seen.has(k), where + ': "' + a.label + '" twice'); seen.add(k); }
    }
  }
});

test('jobs, homes and places point at real districts; promotions never cut pay', () => {
  const districts = new Set(Object.keys(D.DISTRICTS));
  for (const [id, c] of Object.entries(D.CAREERS)) {
    assert.ok(districts.has(c.district), 'career ' + id + ' district');
    assert.equal(c.titles.length, c.pay.length, 'career ' + id + ': a title for every pay grade');
    c.pay.forEach((v, i) => assert.ok(i === 0 || v >= c.pay[i - 1], 'career ' + id + ': pay drops at grade ' + i));
    assert.ok(c.days.length > 0 && c.days.every(d => d >= 0 && d <= 6), 'career ' + id + ': work days');
  }
  for (const [id, h] of Object.entries(D.HOMES)) {
    if (h.district) assert.ok(districts.has(h.district), 'home ' + id + ' district');
    if (h.rent != null) assert.ok(h.rent >= 0, 'home ' + id + ' rent');
  }
  const names = new Map();
  for (const p of D.PLACES) {
    assert.ok(districts.has(p.district), 'place ' + p.id + ' district');
    const k = L.districtCity(p.district) + '|' + p.name.toLowerCase();
    assert.ok(!names.has(k), 'two places called "' + p.name + '" in one city: ' + names.get(k) + ', ' + p.id);
    names.set(k, p.id);
  }
});
