/* Lasgidi — browser UI. Renders the engine state; never changes money itself. */
(function () {
  'use strict';
  var L = window.Lasgidi, D = L.DATA;
  var SAVE_KEY = 'lasgidi.save.v1', WEEKLY_KEY = 'lasgidi.weekly.v1', RUN_KEYS = { W: WEEKLY_KEY, M: 'lasgidi.monthly.v1', Y: 'lasgidi.yearly.v1' };
  function runKey(id) { return RUN_KEYS[L.challengeKind ? L.challengeKind(id) : 'W']; }
  var app = document.getElementById('app');
  var ui = { tab: 'map', sel: null, place: null, placeCat: null, board: null, ad: { emoji: 0, slogan: 's0', color: 0, plan: 'day' }, toasts: [], draftOrigin: null, importMsg: '', flash: '' };
  var S = null;

  /* ---------- storage (best effort) ---------- */
  // Save codes to move a life between phones. A long life's plain code can pass 100,000 characters, more than a chat
  // app will send in one message, so the code shown and copied is squeezed (about a quarter of the size) where the
  // browser can do it: "LSZ1." + base64 of the deflated plain code. The plain code keeps its own checksum inside.
  // Copying must happen straight from the tap (Safari), so the squeezed code is made ahead, when the Save box shows.
  var shortCodes = { plain: '', code: '' };
  function shareCode() { var plain = L.serialize(S); return shortCodes.plain === plain ? shortCodes.code : plain; }
  function bytesToB64(u8) { var bin = ''; for (var i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(bin); }
  function prepareShortCode(done) {
    if (!S || typeof CompressionStream === 'undefined') return;
    var plain = L.serialize(S); if (shortCodes.plain === plain) { if (done) done(shortCodes.code); return; }
    try {
      new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer().then(function (buf) {
        var code = 'LSZ1.' + bytesToB64(new Uint8Array(buf));
        if (code.length >= plain.length) code = plain;
        shortCodes = { plain: plain, code: code }; if (done) done(code);
      }).catch(function () {});
    } catch (e) {}
  }
  function unpackCode(code) {
    if (!/^LSZ1\./.test(code)) return Promise.resolve(code);
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser is too old to read this save code. Update it, or open the game in Chrome, then paste the code again.'));
    var bin = atob(code.slice(5)), u8 = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }

  // Two slots: your life, and this week's Lagos. They never overwrite each other.
  function save() {
    if (!S) return;
    try { localStorage.setItem(S.challenge ? runKey(S.challenge.id) : SAVE_KEY, L.serialize(S)); ui.saveWarned = 0; } catch (e) {
      // Storage full or blocked (private browsing, site data off): say so (again every 2 minutes while it lasts), instead of losing the life silently on reload.
      if (Date.now() - (ui.saveWarned || 0) > 120000 && ui.toasts) { ui.saveWarned = Date.now(); ui.toasts.push({ msg: ui.storageBlocked ? '⚠️ This browser is not letting the game save, so this life is lost when you close the page. Open the game in a normal tab, or allow site data for it.' : '⚠️ Your progress could not be saved on this device. Free up some phone storage, or turn off private browsing, so you do not lose this life.', ok: false }); try { renderToasts(); } catch (e2) {} }
    }
    publishHome();
  }
  function load(key) {
    var code;
    // Storage itself refused (private browsing, blocked site data): nothing is broken, but nothing will be kept either.
    try { code = localStorage.getItem(key || SAVE_KEY); } catch (e) { ui.storageBlocked = true; return null; }
    try {
      if (code) return L.migrate(L.deserialize(code).state);
    } catch (e) { keepBroken(key || SAVE_KEY, code); } // a broken save: keep a copy before a new life can overwrite it
    return null;
  }
  // The same life open in two tabs: when the other tab saves, take its newer save here, so this tab's older copy can
  // never be saved over it (that lost the other tab's progress). A tab that is still showing the welcome screen is left alone.
  try {
    window.addEventListener('storage', function (e) {
      if (!S || !e.key || e.newValue == null || e.key !== (S.challenge ? runKey(S.challenge.id) : SAVE_KEY)) return;
      var ns = null; try { ns = L.migrate(L.deserialize(e.newValue).state); } catch (er) { return; }
      if (!ns) return;
      S = ns; ui.lastOnce = null;
      if (ui.toasts && Date.now() - (ui.tabSyncAt || 0) > 60000) { ui.tabSyncAt = Date.now(); ui.toasts.push({ msg: '🔄 You played on in another tab, so this tab now shows that game.' }); }
      render();
    });
  } catch (e) {}
  // A save that cannot be opened is copied to <key>.broken (on this device), so it is never silently lost.
  function keepBroken(key, code) {
    try { if (code == null) code = localStorage.getItem(key); if (code) localStorage.setItem(key + '.broken', code); } catch (e) {}
    ui.saveRescued = true;
  }
  function thisWeek() { return L.challengeId(new Date()); }
  // This week's, month's or year's shared Lagos.
  function runId(kind) { var d = new Date(); return kind === 'M' ? L.monthChallengeId(d) : kind === 'Y' ? L.yearChallengeId(d) : L.challengeId(d); }
  function runName(id) { return (L.challengeName ? L.challengeName(id) : 'Weekly') + ' Lagos'; }
  function runPeriod(id) { var k = L.challengeKind ? L.challengeKind(id) : 'W'; return k === 'M' ? 'month' : k === 'Y' ? 'year' : 'week'; }
  // This week's run, if one is saved for the current week.
  function weeklyRun() {
    return runFor('W');
  }
  function runFor(kind) {
    var id = runId(kind), w = load(RUN_KEYS[kind]);
    return w && w.challenge && w.challenge.id === id ? w : null;
  }
  function setMode(mode) { prefs.mode = mode; writeJSON(PREF_KEY, prefs); }
  function playWeekly(fresh, kind) {
    kind = kind || (S && S.challenge && fresh ? L.challengeKind(S.challenge.id) : 'W');
    if (S) save();
    var w = fresh ? null : runFor(kind);
    if (!w) w = L.newGame({ challenge: runId(kind), name: (S && S.name) || ui.draftName || 'Ade' });
    S = w; ui.tab = 'map'; ui.sel = null; ui.place = null; ui.board = null; online.wStatus = '';
    prefs.run = kind; setMode('weekly'); save(); render(); subscribeWeekly();
  }
  // A finished Weekly Lagos run carries on as your life, with no end date. Its score is posted to the board first
  // (a continued life no longer replays to that end). An existing life is kept as a backup before it is replaced.
  var PREV_KEY = 'lasgidi.save.prev.v1';
  // NEPA took light at home and there is no generator: one bar per outage, with a way to the Power shop.
  function genBar() {
    if (!S || S.power || S.challenge || S.loc !== L.homeDef(S).district || (L.furnitureGen && L.furnitureGen(S)) || (ui.genDismiss && ui.genDismiss > S.t - 180)) return '';
    var cut = { ctn: 'Load shedding', accra: 'Dumsor', kumasi: 'Dumsor', capecoast: 'Dumsor' }[L.cityOf(S)] || 'NEPA took light';
    return '<div class="gen-bar" role="status"><span class="gen-ic" aria-hidden="true">🕯️</span><div><b>' + esc(cut) + '</b><small>The fridge, the fan and the TV are off until the light comes back. A generator or solar keeps your home lit in a cut.</small></div>' + (L.powerInfo && L.powerInfo(S) ? '<button type="button" class="btn sm go" id="gen-get" data-tab="phone" data-app="power" data-gendismiss="1">Get a gen</button>' : '<button type="button" class="btn sm go" id="gen-get" data-tab="home" data-shopcat="Power" data-gendismiss="1">Get a gen</button>') + '<button type="button" class="link-btn" id="gen-x" data-gendismiss="1" aria-label="Dismiss">✕</button></div>';
  }
  function weeklyEndBar() {
    if (!S || !S.challenge || !S.over) return '';
    var nm = runName(S.challenge.id);
    return '<div class="wk-end" role="region" aria-label="' + esc(nm) + ' finished"><div><b>🏁 ' + esc(nm) + ' finished</b><small>Your life does not have to end here.</small></div><button type="button" class="btn go" id="wk-keep-bar" data-wkeep="1">▶ Keep playing</button></div>';
  }
  function keepCard() { return S && S.challenge && S.over ? '<div class="section wk-card"><h3>🏁 Your ' + esc(runName(S.challenge.id)) + ' is finished</h3><p class="note">Final net worth ' + N(L.netWorth(S)) + '. Carry this same life on with no end date: same money, home, job and friends.</p><div class="inline"><button class="btn go" id="wk-keep-do" data-wkeep="1">▶ Keep playing this life</button><button class="btn ghost" id="wk-result" data-wresult="1">See the result</button></div></div>' : ''; }
  // An in-page "are you sure?". The claude.ai frame blocks window.confirm (it returns false without asking), so every
  // question the game asks goes through this instead.
  function askSure(msg, yes, onYes, no) {
    var old = document.getElementById('sure-overlay'); if (old) old.remove();
    var back = document.activeElement, ov = document.createElement('div'); ov.id = 'sure-overlay'; ov.className = 'scrim'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'sure-msg');
    ov.innerHTML = '<div class="sheet sure-sheet"><p id="sure-msg">' + esc(msg) + '</p><div class="inline"><button class="btn go" id="sure-yes">' + esc(yes) + '</button><button class="btn ghost" id="sure-no">' + esc(no || 'Cancel') + '</button></div></div>';
    document.body.appendChild(ov);
    var close = function () { ov.remove(); document.removeEventListener('keydown', key, true); if (back && back.isConnected) try { back.focus(); } catch (e) {} };
    var key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } else if (e.key === 'Tab') { var a = ov.querySelector('#sure-yes'), b = ov.querySelector('#sure-no'); if (document.activeElement === (e.shiftKey ? a : b)) { e.preventDefault(); (e.shiftKey ? b : a).focus(); } } };
    document.addEventListener('keydown', key, true);
    ov.addEventListener('click', function (e) { if (e.target.id === 'sure-yes') { close(); onYes(); } else if (e.target.id === 'sure-no' || e.target === ov) close(); });
    ov.querySelector('#sure-yes').focus();
  }
  function keepPlayingWeekly(sure) {
    if (!S || !S.challenge || !S.over) return;
    var main = load(SAVE_KEY);
    var ask = main && !main.over && !main.japa ? 'Keep playing this ' + runName(S.challenge.id) + ' life with no end date? It becomes your life. Your other life (' + (main.name || 'you') + ', ' + N(L.netWorth(main)) + ') is kept as a backup copy on this device.' : null;
    if (ask && !sure) { askSure(ask, '▶ Keep playing this life', function () { keepPlayingWeekly(true); }); return; }
    var go = function () {
      try { var old = localStorage.getItem(SAVE_KEY); if (old) localStorage.setItem(PREV_KEY, old); } catch (e) {}
      var r = L.keepPlaying(S);
      if (!r.ok) { ui.toasts.push({ msg: r.msg, ok: false }); renderToasts(); return; }
      S.overSeen = true; setMode('life'); save(); ui.toasts.push({ msg: '▶ ' + r.msg, ok: true }); render();
    };
    if (online.db && online.me) postWeekly().then(function (m) { online.wStatus = m; go(); }, go); else go();
  }
  function backToLife() {
    if (S) save();
    S = load(SAVE_KEY); ui.tab = 'map'; ui.sel = null; ui.place = null; ui.board = null; subscribeWeekly();
    setMode('life'); render();
  }

  var LIVES_KEY = 'lasgidi.lives.v1', PREF_KEY = 'lasgidi.prefs.v1';
  // Own keys only, for lookups keyed by other players' docs ('constructor' and '__proto__' never match a table).
  // A short fingerprint of what an editor saw, so approving checks it is still the same picture (and caption/link).
  function seenHash(r) { var t = String(r && r.img || '') + '|' + String(r && r.cap || '') + '|' + String(r && r.link || ''), h = 2166136261; for (var i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return (h >>> 0).toString(36); }
  function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  function readJSON(k, fallback) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  var prefs = readJSON(PREF_KEY, { sound: false });
  function lives() { return readJSON(LIVES_KEY, []); }
  var HEIR_KEY = 'lasgidi.heir.v1';
  // The children who can carry the family on (an array; a single offer from v60 also reads).
  function heirsWaiting() {
    var h = readJSON(HEIR_KEY, null), list = Array.isArray(h) ? h : h ? [h] : [];
    return list.filter(function (x) { return x && typeof x.name === 'string' && typeof x.inherit === 'number'; });
  }
  function archiveLife() {
    if (!S) return;
    var list = lives();
    list.push(Object.assign(L.lifeSummary(S), { ended: Date.now() }));
    list.sort(function (a, b) { return b.score - a.score; });
    writeJSON(LIVES_KEY, list.slice(0, 20));
  }

  /* ---------- sound: bank alerts and the danfo horn (off by default) ---------- */
  var audio = null;
  function ctx() {
    if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } }
    if (audio && audio.state === 'suspended') audio.resume().catch(function () {});
    return audio;
  }
  function tone(freq, start, len, type, vol) {
    var a = ctx(); if (!a) return;
    var o = a.createOscillator(), g = a.createGain(), t = a.currentTime + start;
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + len + 0.02);
  }
  // A burst of filtered noise: the rattle of coins, the thud of a box, the click of a cash drawer.
  function noise(start, len, freq, q, vol, type) {
    var a = ctx(); if (!a) return;
    var n = Math.max(1, Math.floor(a.sampleRate * len)), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    var src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), t = a.currentTime + start;
    src.buffer = buf; f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1; g.gain.value = vol || 0.1;
    src.connect(f); f.connect(g); g.connect(a.destination); src.start(t);
  }
  // A metal coin: a bright tone with an off-key partial that rings out fast.
  function clink(start, pitch, vol) { tone(pitch, start, 0.09, 'sine', vol); tone(pitch * 2.76, start, 0.05, 'sine', vol * 0.5); noise(start, 0.03, pitch * 1.5, 3, vol * 0.6); }
  var sounds = {
    credit: function () { tone(988, 0, 0.14); tone(1319, 0.13, 0.22); },
    // Cash in hand: coins dropping into a money box, a rattle, then the box settles.
    cashIn: function () {
      [[0, 2600], [0.07, 3100], [0.12, 2300], [0.19, 2900], [0.24, 3400], [0.31, 2500]].forEach(function (c, i) { clink(c[0], c[1], 0.07 - i * 0.006); });
      noise(0.05, 0.32, 4200, 1.4, 0.05);
      tone(150, 0.36, 0.16, 'triangle', 0.12); noise(0.36, 0.12, 260, 0.9, 0.12, 'lowpass');
    },
    // Into the bank: a soft, bright two-note ping like a banking app's "money in" notification (a mallet tone:
    // a quick attack, a warm body and a little shimmer on top).
    bankIn: function () {
      var mallet = function (f, t, v) { tone(f, t, 0.32, 'sine', v); tone(f * 2, t, 0.12, 'sine', v * 0.35); tone(f * 3.01, t, 0.05, 'sine', v * 0.15); noise(t, 0.015, f * 4, 4, v * 0.25); };
      mallet(1047, 0, 0.11); mallet(1568, 0.09, 0.12); tone(2093, 0.2, 0.25, 'sine', 0.025);
    },
    debit: function () { tone(440, 0, 0.18, 'triangle', 0.08); },
    // A soft tap when a scene or the arcade opens.
    tap: function () { tone(1400, 0, 0.05, 'triangle', 0.07); tone(700, 0.01, 0.06, 'sine', 0.05); },
    horn: function () { tone(370, 0, 0.12, 'square', 0.05); tone(370, 0.17, 0.2, 'square', 0.05); },
    // The train: a deep two-note air horn as it pulls away, then the wheels clicking over the rail joints.
    trainHorn: function () { [[311, 0, 0.55], [370, 0, 0.55], [277, 0.7, 0.9], [330, 0.7, 0.9]].forEach(function (h) { tone(h[0], h[1], h[2], 'sawtooth', 0.035); tone(h[0] * 2, h[1], h[2], 'triangle', 0.012); }); },
    // The coach: a diesel rumble that rises as it pulls out of the park, and the conductor's two-tone horn.
    coachRun: function () { var a = ctx(); if (!a) return; var o = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter(), t = a.currentTime; o.type = 'sawtooth'; o.frequency.setValueAtTime(42, t); o.frequency.linearRampToValueAtTime(68, t + 3); f.type = 'lowpass'; f.frequency.value = 260; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.6); g.gain.setValueAtTime(0.05, t + 6); g.gain.exponentialRampToValueAtTime(0.0001, t + 9); o.connect(f); f.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 9.2); tone(392, 0.2, 0.25, 'square', 0.04); tone(330, 0.5, 0.35, 'square', 0.04); },
    // The ferry: one long low blast of the boat horn, then the water slapping the hull.
    ferryRun: function () { tone(147, 0, 1.4, 'sawtooth', 0.04); tone(220, 0, 1.4, 'triangle', 0.015); for (var i = 0; i < 9; i++) noise(1.8 + i * 1.1, 0.7, 500 + (i % 3) * 120, 0.6, 0.05, 'lowpass'); },
    rails: function () { for (var i = 0; i < 18; i++) { var t0 = 1.6 + i * 0.62; noise(t0, 0.05, 900, 1.2, 0.07, 'bandpass'); noise(t0 + 0.13, 0.05, 750, 1.2, 0.06, 'bandpass'); tone(70, t0, 0.08, 'sine', 0.03); } },
    bad: function () { tone(330, 0, 0.2, 'triangle', 0.1); tone(247, 0.18, 0.35, 'triangle', 0.1); },
    good: function () { tone(784, 0, 0.12); tone(988, 0.1, 0.12); tone(1175, 0.2, 0.25); },
    // NEPA took light: the fridge hums down, then a generator coughs twice and catches.
    nepaOff: function () {
      var a = ctx(); if (!a) return; var o = a.createOscillator(), g = a.createGain(), t = a.currentTime; o.type = 'sawtooth'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.6); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.65);
      [0.9, 1.25].forEach(function (st) { noise(st, 0.18, 180, 0.8, 0.14, 'lowpass'); tone(48, st, 0.2, 'square', 0.03); });
      for (var i = 0; i < 14; i++) { tone(52 + (i % 2) * 6, 1.6 + i * 0.075, 0.07, 'square', 0.03 - i * 0.0015); noise(1.6 + i * 0.075, 0.05, 220, 1, 0.05, 'lowpass'); }
    },
    // Light is back: a quick rising "ding-ding" before the street shouts.
    nepaOn: function () { tone(880, 0, 0.1, 'triangle', 0.08); tone(1320, 0.09, 0.18, 'triangle', 0.08); },
    // A short fanfare for a promotion, an achievement or a qualification.
    fanfare: function () { [[523, 0], [659, 0.11], [784, 0.22], [1047, 0.36]].forEach(function (n, i) { tone(n[0], n[1], i === 3 ? 0.45 : 0.14, 'triangle', 0.09); tone(n[0] * 2, n[1], i === 3 ? 0.3 : 0.08, 'sine', 0.03); }); },
    // A new message: two quick soft pops.
    ping: function () { tone(1760, 0, 0.06, 'sine', 0.06); tone(2349, 0.07, 0.09, 'sine', 0.05); }
  };
  // Street voices: touts, bus conductors and hawkers calling out, spoken by the browser's own voice (no audio files).
  // Each city has its own calls; the conductor shouts your stop when you board a danfo, bus or keke.
  var STREET_CALLS = {
    lagos: ['Oshodi! Oshodi! Oshodi!', 'C M S! Obalende! Enter with your change o!', 'Two more! Two more! Oya wole!', 'Ojota! Ojota! Na straight!', 'Pure water! Pure water!', 'Gala! Buy your Gala!', 'Ikeja along! Ikeja along!', 'Owa! Owa! Shift for her!'],
    abuja: ['Wuse! Berger! Enter!', 'Nyanya! Nyanya! One more!', 'Area One! Garki! Oya!', 'Suya! Hot suya!'],
    ph: ['Rumuokoro! Waterlines! Enter!', 'Choba! Choba! Two more!', 'Mile One! Mile One!', 'Bole and fish! Hot bole!'],
    accra: ['Circle! Circle! Circle!', 'Kaneshie! Kaneshie! Enter!', 'Madina! Madina! One more!', 'Pure water! Ice water!', 'Kelewele! Hot kelewele!'],
    kumasi: ['Kejetia! Kejetia!', 'Adum! Adum! Enter!', 'Ahodwo! One more!'],
    capecoast: ['Elmina! Elmina! Enter!', 'Accra! Accra! One more!'],
    ibadan: ['Iwo Road! Iwo Road! Enter!', 'Challenge! Challenge! One more!', 'Dugbe! Dugbe! Oya!', 'Bodija! Two more!'],
    enugu: ['Ogbete! Ogbete! Enter!', 'Holy Ghost! Holy Ghost!', 'Abakpa! Abakpa! One more!', 'Okpa! Hot okpa!'],
    calabar: ['Watt! Watt Market! Enter!', 'Marian! Marian Road! One more!', 'Ekpang! Hot ekpang!', 'UNICAL! UNICAL! Two more!'],
    ldn: ['Mind the gap, please.', 'Big Issue! Get your Big Issue!', 'Next stop, Oxford Circus.', 'Hot chestnuts!'],
    dxb: ['Taxi, sir? Taxi?', 'Abra! Abra to Deira! One dirham!', 'Gold, gold, best price, my friend!'],
    ctn: ['Wynberg! Mowbray! Cape Town!', 'Bellville! Bellville! Get in!', 'Two more seats, two more!', 'Koeksisters! Fresh koeksisters!']
  };
  var lastSay = 0;
  function voicesOn() { return prefs.sound && prefs.voices !== false && typeof window !== 'undefined' && window.speechSynthesis && window.SpeechSynthesisUtterance; }
  function say(text, opts) {
    opts = opts || {}; if (!(opts.always ? prefs.sound && window.speechSynthesis && window.SpeechSynthesisUtterance : voicesOn()) || document.hidden || !text) return; // the news reads even with street voices off
    var now = Date.now(); if (!opts.force && now - lastSay < 4000) return; lastSay = now;
    try {
      var u = new SpeechSynthesisUtterance(text), vs = speechSynthesis.getVoices() || [], city = S ? L.cityOf(S) : 'lagos';
      var want = city === 'ldn' ? /en-GB/ : city === 'accra' || city === 'kumasi' || city === 'capecoast' ? /en-GH|en-NG|en-ZA/ : city === 'ctn' ? /en-ZA/ : /en-NG|en-GH|en-ZA/;
      var v = vs.filter(function (x) { return want.test(x.lang); })[0] || vs.filter(function (x) { return /^en/.test(x.lang); })[0]; if (v) u.voice = v;
      u.rate = opts.rate || 1.15 + Math.random() * 0.15; u.pitch = opts.pitch || 0.8 + Math.random() * 0.5; u.volume = opts.volume || 0.7;
      if (!opts.queue) speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) {}
  }
  function streetCall() { var list = STREET_CALLS[S ? L.cityOf(S) : 'lagos'] || STREET_CALLS.lagos; say(list[Math.floor(Math.random() * list.length)]); }
  // Voices for what you just did: the touts you listened to, the hawker you bought from, the stadium, the church.
  function sayLines(lines) { lines.forEach(function (l, i) { say(l, { force: true, queue: i > 0, pitch: 0.75 + ((i * 37) % 10) / 20 }); }); } // queued: each line plays after the one before
  function actVoice(label) {
    if (!voicesOn() || !label) return; var t = label.toLowerCase(), c = S ? L.cityOf(S) : 'lagos', calls = STREET_CALLS[c] || STREET_CALLS.lagos, pick = function () { return calls[Math.floor(Math.random() * calls.length)]; };
    if (/tout|preacher/.test(t)) sayLines([pick(), pick(), 'Brethren! The end is near o! Repent!']);
    else if (/gala|pure water|sachet|water to the queue|sell water/.test(t)) sayLines(c === 'accra' ? ['Ice water! Ice water!', 'Pure water!'] : ['Pure water! Pure water!', 'Gala! Buy your Gala!']);
    else if (/suya|kelewele|bole/.test(t)) sayLines([/kelewele/.test(t) ? 'Kelewele! Hot kelewele!' : /bole/.test(t) ? 'Bole and fish! Hot bole!' : 'Suya! Hot suya! Who wan chop suya?']);
    else if (/match|stadium|npfl|super eagles/.test(t)) { noise(0, 2.2, 700, 0.6, 0.12); sayLines(['Goal!', 'Goooal!']); }
    else if (/church|service|worship|choir/.test(t)) sayLines(['Praise the Lord!', 'Halleluyah!']);
    else if (/owambe/.test(t)) sayLines(['Spray am! Spray am!', 'Omo, this party is sweet!']);
    else if (/load bags|park boy|hawk in/.test(t)) sayLines([pick(), 'Oya, move, move!']);
  }
  function conductorCall(dest, mode) {
    var d = D.DISTRICTS[dest]; if (!d) return; var c = L.districtCity(dest), nm = d.name.split(/[ ,(]/)[0];
    var line = c === 'accra' || c === 'kumasi' || c === 'capecoast' ? nm + '! ' + nm + '! Enter, enter!' : c === 'ctn' ? nm + '! ' + nm + '! Get in, two more!' : c === 'ldn' ? 'This bus goes to ' + d.name + '.' : nm + '! ' + nm + '! Enter with your change o!';
    say(line, { force: true });
  }
  // Rain on the map: a soft hiss while it rains, heavier with thunder now and then in a storm.
  var wamb = { kind: null, stop: null };
  function weatherAmbience(kind) {
    if (kind !== 'rain' && kind !== 'storm') kind = null;
    if (wamb.kind === kind) return; if (wamb.stop) { try { wamb.stop(); } catch (e) {} } wamb = { kind: null, stop: null }; if (!kind) return;
    var a = ctx(); if (!a) return;
    try {
      var len = a.sampleRate * 2, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0); for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      var src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); src.buffer = buf; src.loop = true; f.type = 'highpass'; f.frequency.value = kind === 'storm' ? 700 : 1100;
      g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(kind === 'storm' ? 0.035 : 0.02, a.currentTime + 1.5); src.connect(f); f.connect(g); g.connect(a.destination); src.start();
      var timers = [], thunder = function () { if (wamb.kind !== 'storm' || !prefs.sound) return; noise(0, 1.6, 90, 0.7, 0.18, 'lowpass'); noise(0.2, 1.2, 160, 0.6, 0.08, 'lowpass'); timers.push(setTimeout(thunder, 9000 + Math.random() * 12000)); };
      if (kind === 'storm') timers.push(setTimeout(thunder, 3000));
      wamb = { kind: kind, stop: function () { timers.forEach(clearTimeout); var t = a.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8); setTimeout(function () { try { src.stop(); } catch (e) {} }, 900); } };
    } catch (e) { wamb = { kind: null, stop: null }; }
  }
  function play(name) { if (prefs.sound && sounds[name]) { try { sounds[name](); } catch (e) { /* audio blocked */ } } }
  // Ambience for walk-in scenes: quiet looping noise shaped per kind of place, made in WebAudio (no files).
  var AMBIENCE_OF = { beach: 'surf', jetty: 'surf', food: 'crowd', mall: 'crowd', stadium: 'crowd', transport: 'motor', nightlife: 'pulse', music: 'pulse', refinery: 'hum', workshop: 'hum', airport: 'hum' };
  var amb = { kind: null, stop: null };
  function ambience(kind) {
    if (kind === 'pulse' && musicWanted()) kind = null; // music plays instead
    if (amb.kind === kind) return;
    if (amb.stop) { try { amb.stop(); } catch (e) {} } amb = { kind: null, stop: null };
    if (!kind) return;
    var a = ctx(); if (!a) return;
    try {
      var len = a.sampleRate * 2, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0), last = 0;
      for (var i = 0; i < len; i++) { last = kind === 'surf' || kind === 'hum' ? (last + 0.02 * (Math.random() * 2 - 1)) / 1.02 : Math.random() * 2 - 1; d[i] = last * (kind === 'surf' || kind === 'hum' ? 3.5 : 1); }
      var src = a.createBufferSource(); src.buffer = buf; src.loop = true;
      var f = a.createBiquadFilter(), gn = a.createGain(), parts = [src];
      f.type = kind === 'crowd' || kind === 'motor' ? 'bandpass' : 'lowpass'; f.frequency.value = { surf: 500, crowd: 900, motor: 850, pulse: 160, hum: 220, street: 700 }[kind] || 600; f.Q.value = kind === 'crowd' || kind === 'motor' ? 0.8 : 0.5;
      gn.gain.value = 0.0001; gn.gain.exponentialRampToValueAtTime({ surf: 0.05, crowd: 0.02, motor: 0.02, pulse: 0.04, hum: 0.03, street: 0.012 }[kind] || 0.02, a.currentTime + 1.2);
      src.connect(f); f.connect(gn); gn.connect(a.destination);
      // Swells: the surf rolls in and out, the club pulses on the beat.
      if (kind === 'surf' || kind === 'pulse') { var lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = kind === 'surf' ? 0.12 : 2.0; lg.gain.value = kind === 'surf' ? 0.035 : 0.03; lfo.connect(lg); lg.connect(gn.gain); lfo.start(); parts.push(lfo); }
      if (kind === 'hum') { var o = a.createOscillator(), og = a.createGain(); o.type = 'sawtooth'; o.frequency.value = 55; og.gain.value = 0.006; o.connect(og); og.connect(a.destination); o.start(); parts.push(o); var og0 = og; }
      src.start();
      // Now and then: a distant danfo horn at motor parks and on the street, gulls at the beach and the jetty.
      var timers = [], extra = function () { if (amb.kind !== kind || !prefs.sound) return; try { if (kind === 'surf') { tone(1900 + Math.random() * 500, 0, 0.09, 'sine', 0.018); tone(2500 + Math.random() * 400, 0.11, 0.12, 'sine', 0.014); } else { var hz = 330 + Math.random() * 80; tone(hz, 0, 0.14, 'square', 0.012); if (Math.random() < 0.6) tone(hz, 0.2, 0.22, 'square', 0.012); if (Math.random() < 0.55) setTimeout(streetCall, 900); } } catch (e) {} timers.push(setTimeout(extra, 6000 + Math.random() * 8000)); };
      if (kind === 'surf' || kind === 'motor' || kind === 'street' || kind === 'crowd') timers.push(setTimeout(extra, 2500));
      if (kind === 'motor' || kind === 'crowd') timers.push(setTimeout(streetCall, 1500)); // a tout greets you on the way in
      amb = { kind: kind, stop: function () { timers.forEach(clearTimeout); var t = a.currentTime; gn.gain.cancelScheduledValues(t); gn.gain.setValueAtTime(gn.gain.value, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.4); if (og0) og0.gain.setValueAtTime(0, t + 0.4); parts.forEach(function (p) { try { p.stop(t + 0.45); } catch (e) {} }); } };
    } catch (e) { amb = { kind: null, stop: null }; }
  }
  // Music (src/music.js): the dance-off, the owambe hall and clubs at night, the wedding hall, and parties.
  /* ---------- Club radio (rules 19): 7-minute slots, every club at once. Paid in game naira (recorded), the schedule is shared. ---------- */
  var RADIO_MS = 7 * 60000, RADIO_STYLES = [['afro', 'Afrobeats'], ['highlife', 'Highlife'], ['fuji', 'Fuji']];
  function radioSlotNow() { return Math.floor(Date.now() / RADIO_MS); }
  function radioClean(raw) {
    if (!raw || typeof raw.title !== 'string' || !Array.isArray(raw.slots)) return null;
    var t = CH.clean(raw.title.slice(0, 40)); if (!t.ok) return null;
    var st = RADIO_STYLES.some(function (x) { return x[0] === raw.style; }) ? raw.style : 'afro', now = radioSlotNow();
    return { title: t.text, style: st, at: plausibleAt(raw.at), slots: raw.slots.filter(function (n, i, a) { return Number.isInteger(n) && n >= now - 1 && n < now + 400 && a.indexOf(n) === i; }).slice(0, 40) };
  }
  // A slot belongs to whoever booked it first (by a plausible booking time).
  function radioAll() { var docs = [], taken = {}, out = []; (online.radio || []).forEach(function (r) { if (online.muted[r.id]) return; var c = radioClean(r.raw); if (c) docs.push({ id: r.id, c: c }); }); docs.sort(function (a, b) { return a.c.at - b.c.at || (a.id < b.id ? -1 : 1); });
    docs.forEach(function (d) { d.c.slots.forEach(function (n) { if (taken[n]) return; taken[n] = 1; out.push({ n: n, id: d.id, title: d.c.title, style: d.c.style }); }); }); return out.sort(function (a, b) { return a.n - b.n; }); }
  function radioPlaying() { var now = radioSlotNow(); return radioAll().filter(function (x) { return x.n === now; })[0] || null; }
  function slotTime(n) { var d = new Date(n * RADIO_MS); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  // FM stations: what is on air now (by the game hour) and a tune-in that plays the station's style.
  // Car papers (rules 58) and your record of offences.
  function papersView() {
    var P = L.papersInfo ? L.papersInfo(S) : [], off = (S.offences || []).slice().reverse();
    if (!P.length && !off.length) return '';
    var html = '<div class="section"><h3>📄 Car papers</h3>' + (P.length ? '<p class="note">Vehicle licence, road worthiness and insurance, renewed once a year. Checkpoints fine expired papers.</p><div class="list">' + P.map(function (p) { var days = Math.round((p.until - S.t) / 1440); return '<div class="item"><div><h3>' + esc(p.name) + '</h3><div class="meta"><span class="' + (p.expired ? 'cost' : days < 30 ? 'muted' : 'gain') + '">' + (p.expired ? 'Expired ' + nOf(-days, 'days') + ' ago' : 'Valid for ' + days + ' more days') + '</span></div></div><button type="button" class="btn sm' + (p.expired || days < 30 ? ' go' : '') + '" id="papers-' + p.i + '" data-papers="' + p.i + '">Renew · ' + N(p.cost) + '</button></div>'; }).join('') + '</div>' : '');
    if (off.length) html += '<h4>🚔 Your record</h4><div class="list">' + off.slice(0, 8).map(function (o) { return '<div class="item"><div><h3>' + esc(o.what) + '</h3><div class="meta"><span>' + esc(L.clockLabel(Object.assign({}, S, { t: o.t }))) + '</span>' + (o.fine ? '<span class="cost num">' + N(o.fine) + '</span>' : '') + '</div></div></div>'; }).join('') + '</div>';
    return html + '</div>';
  }
  function fmNow(st) { var h = L.hour(S); return st.shows.filter(function (x) { return h >= x[0] && h < x[1]; })[0] || st.shows[0]; }
  function fmView() {
    var cur = ui.fm && D.FM.filter(function (x) { return x.id === ui.fm; })[0];
    return '<div class="section fm"><h3>📻 FM stations</h3>' + (cur ? '<p class="note">🔊 Tuned to <b>' + esc(cur.name) + ' ' + cur.freq + '</b>: ' + esc(fmNow(cur)[2]) + ' with ' + esc(fmNow(cur)[3]) + (prefs.sound ? '.' : '. Turn the sound on to hear it.') + '</p>' : '') + '<div class="list">' + D.FM.map(function (st) { var on = fmNow(st), here = ui.fm === st.id; return '<div class="item"><div><h3>' + esc(st.name) + ' <span class="muted">' + st.freq + '</span></h3><div class="meta"><span>On air: <b>' + esc(on[2]) + '</b> with ' + esc(on[3]) + ' (' + pad(on[0]) + ':00–' + pad(on[1] % 24) + ':00)</span><span>' + esc(st.blurb) + '</span></div></div><button type="button" class="btn sm' + (here ? '' : ' go') + '" id="fm-' + st.id + '" data-fm="' + st.id + '">' + (here ? 'Off' : 'Tune in') + '</button></div>'; }).join('') + '</div></div>';
  }
  function radioView() { return fmView() + radioView0(); }
  function radioView0() {
    var all = radioAll(), now = radioSlotNow(), mine = all.filter(function (x) { return x.id === online.me; }), np = radioPlaying();
    var n = Math.max(1, Math.min(L.RADIO_MAX, ui.radioN || 3)), cost = L.radioCost(S, n);
    var html = '<div class="section radio"><div class="ph-promo"><b>📻 Your song, in every club in Lasgidi</b><span>Pick your slots: one every 7 minutes, between the club radio. A banner calls your name each time it plays.</span><span><b>' + N(L.price(S, 2500)) + '</b> a slot, in game naira</span></div>' +
      (np ? '<p class="note">🔊 Now playing: <b>“' + esc(np.title) + '”</b> · ' + esc(handleOf(np.id)) + '</p>' : '<p class="note">The club radio is on its own mix right now.</p>') + '</div>';
    if (S.rules < 19) return html + '<p class="note">Club radio opens in new lives.</p>';
    html += '<div class="section"><h3>1 · Your song</h3><label class="label" for="radio-title">Song title and artist (your own name)</label><input id="radio-title" maxlength="40" placeholder="e.g. Lagos Dey Sweet · ' + esc(handleOf(online.me || 'me')) + '" value="' + esc(ui.radioTitle || '') + '">' +
      '<div class="pg-chips" style="padding:0">' + RADIO_STYLES.map(function (x) { return '<button type="button" class="pg-chip' + ((ui.radioStyle || 'afro') === x[0] ? ' sel' : '') + '" id="rs-' + x[0] + '" data-radiostyle="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<p class="note">Your beat plays in the style you pick; the title is what every player sees. No uploads: keep the title clean.</p></div>' +
      '<div class="section"><h3>2 · How many slots</h3><div class="inline"><button class="btn sm ghost" id="radio-minus" data-radion="-1">−</button><b class="num">' + n + '</b><button class="btn sm ghost" id="radio-plus" data-radion="1">+</button><span class="muted">spread across the next ' + (n * 3 * 7) + ' minutes</span></div>' +
      '<button class="btn go" id="radio-book" data-radiobook="' + n + '"' + (online.db && online.me && cost <= S.cash + S.bank ? '' : ' disabled') + '>Book ' + n + ' slot' + (n > 1 ? 's' : '') + ' · ' + N(cost) + '</button>' +
      (online.db ? '' : '<p class="note">Booking needs the shared board (it works when you are online).</p>') + (online.radioStatus ? '<p class="note">' + esc(online.radioStatus) + '</p>' : '') + '</div>';
    html += '<div class="section"><h3>Coming up</h3>' + (all.length ? '<div class="list">' + all.filter(function (x) { return x.n >= now; }).slice(0, 12).map(function (x) {
      return '<div class="item"><div><h3>' + slotTime(x.n) + ' · “' + esc(x.title) + '”</h3><div class="meta"><span>' + esc(x.id === online.me ? 'Yours' : handleOf(x.id)) + '</span><span>' + esc(x.style) + '</span></div></div>' + (x.n === now ? '<b class="num">🔊 Live</b>' : '') + '</div>'; }).join('') + '</div>' : '<p class="note">Nothing booked yet. Be the first.</p>') +
      (mine.length ? '<p class="note">You have ' + mine.length + ' slot' + (mine.length > 1 ? 's' : '') + ' coming up.</p>' : '') + '</div>';
    return html;
  }
  // Book: pay in the engine first, then add free slots (every third one, skipping taken ones) to your shared doc.
  function radioBookNow(n) {
    var ti = document.getElementById('radio-title'), title = (ti ? ti.value : ui.radioTitle || '').trim(), c = CH.clean(title.slice(0, 40));
    if (!title) { online.radioStatus = 'Give your song a title first.'; render(); return; }
    if (!c.ok) { online.radioStatus = 'That title is not allowed. Keep it clean.'; render(); return; }
    var taken = {}, now = radioSlotNow(), picks = []; radioAll().forEach(function (x) { taken[x.n] = 1; });
    for (var k = now + 1; picks.length < n && k < now + 400; k += 3) { while (taken[k] && k < now + 400) k++; picks.push(k); }
    var keep0 = (((online.radio || []).filter(function (x) { return x.id === online.me; })[0] || {}).raw || {}).slots, kept = Array.isArray(keep0) ? keep0.filter(function (k2) { return k2 >= now; }).length : 0;
    if (kept + n > 40) { online.radioStatus = 'You already have ' + kept + ' slots coming up. You can hold 40 at most.'; render(); return; }
    if (picks.length < n || picks[picks.length - 1] >= now + 400) { online.radioStatus = 'Not enough free slots in the next two days. Try fewer.'; render(); return; }
    var r = L.radioBook(S, n); if (!r.ok) { online.radioStatus = r.msg; render(); return; }
    save(); var mineOld = ((online.radio || []).filter(function (x) { return x.id === online.me; })[0] || {}).raw, keep = mineOld && Array.isArray(mineOld.slots) ? mineOld.slots.filter(function (k2) { return k2 >= now; }) : [];
    online.db.doc('clubradio/' + online.me).set({ title: c.text, style: ui.radioStyle || 'afro', slots: keep.concat(picks).slice(-40), at: mineOld && plausibleAt(mineOld.at) !== Infinity ? mineOld.at : Date.now() }).then(function () { online.radioStatus = r.msg + ' First play at ' + slotTime(picks[0]) + '.'; render(); }, function () { online.radioStatus = 'Paid, but the schedule could not be saved. Try again in a moment.'; render(); });
  }
  function musicWanted() {
    if (!prefs.sound || document.hidden || !window.LasgidiMusic || !S) return null;
    if (ui.huntListenUntil && Date.now() < ui.huntListenUntil) return { style: huntNow().style }; // the hunt's single
    if (mini) return mini.kind === 'dance' || mini.kind === 'stage' ? { style: 'afro', bpm: 112 } : null;
    if (ui.fm) { var fmS = D.FM.filter(function (x) { return x.id === ui.fm; })[0]; if (fmS) return { style: fmS.style, vol: 0.14 }; }
    if (ui.venueOpen) {
      var pl = placeById(ui.venueOpen), hr = L.hour(S), night = hr >= 19 || hr < 5;
      if (!pl) return null; if (pl.id === 'owambe_hall') return { style: 'highlife' };
      if ((pl.type === 'nightlife' || pl.type === 'music') && night) { var rp = radioPlaying(); return { style: rp ? rp.style : 'afro' }; }
      var ik = D.insideKind(pl); return (ik === 'market' || ik === 'motorpark') && hr >= 7 && hr < 19 ? { style: 'fuji', vol: 0.1 } : null; // fuji from a stall's speaker by day
    }
    if (ui.cruiseOpen || ui.roomOpen || ui.airportOpen) return null;
    if (document.querySelector('.ww-hall-3d')) return { style: 'highlife', vol: 0.14 };
    if (ui.visit && partyOf(ui.visit)) return { style: 'afro', vol: 0.16 };
    if (ui.tab === 'home' && myParty()) return { style: 'afro', vol: 0.16 };
    if (ui.tab === 'home') return { style: 'pad', vol: 0.08 }; // a soft pad at home
    return null;
  }
  function syncMusic() {
    var Mu = window.LasgidiMusic; if (!Mu) return;
    var w = musicWanted(); if (!w) { if (Mu.playing()) Mu.stop(); return; }
    if (amb.kind === 'pulse') ambience(null); // the music replaces the club's pulse
    Mu.play(ctx(), w.style, w);
  }
  // A mini-game's sound: an effect, or the conductor calling the next stop.
  var cryAt = 0;
  function miniSfx(n, a) {
    if (!prefs.sound || !window.LasgidiMusic) return;
    if (n === 'cry') { if (!window.speechSynthesis || Date.now() - cryAt < 4000) return; cryAt = Date.now(); try { var u = new SpeechSynthesisUtterance(a + '! ' + a + '! Enter with your change!'); u.rate = 1.15; u.pitch = 1.1; u.lang = 'en-GB'; window.speechSynthesis.speak(u); } catch (e) {} return; }
    window.LasgidiMusic.sfx(ctx(), n, a);
  }
  document.addEventListener('visibilitychange', function () { syncMusic(); if (document.hidden) { ambience(null); weatherAmbience(null); } else if (ui && ui.venueOpen) { try { mountVenue(); } catch (e) {} } });

  // "1 day", "2 days"; shown is an optional formatted number (e.g. 1,204).
  function nOf(n, word, shown) { return (shown != null ? shown : n) + ' ' + (n === 1 ? (word === 'people' ? 'person' : word.replace(/s$/, '')) : word); }
  function esc(v) {
    return String(v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function dur(m) { return L.fmtMins(m); }

  /* ---------- run an engine call, then render ---------- */
  function run(fn, kind) {
    var p0 = S ? S.power : null, a0 = S && S.ach ? Object.keys(S.ach).length : 0, q0 = S && S.quals ? Object.keys(S.quals).length : 0, c0 = S ? L.cityOf(S) : null, res = fn(), c1 = S ? L.cityOf(S) : null, lx = c1 !== c0 && localOf(c1);
    var wasTrain = ui.trainTrip; ui.trainTrip = false; // a train trip has its own horn (showRide), not the danfo's
    if (res && res.ok && kind === 'travel' && !wasTrain) play('horn');
    else if (res && res.collapsed) play('bad');
    else if (res && (res.won || /Promoted/.test(res.msg || ''))) play('good');
    else if (S && S.alerts && S.alerts.length) {
      var net = S.alerts.reduce(function (a, x) { return a + (x.memo === 'Transfer' ? 0 : x.amt); }, 0);
      var inBank = S.alerts.reduce(function (a, x) { return a + (x.memo !== 'Transfer' && x.amt > 0 && x.acct === 'bank' ? x.amt : 0); }, 0), inCash = S.alerts.reduce(function (a, x) { return a + (x.memo !== 'Transfer' && x.amt > 0 && x.acct !== 'bank' ? x.amt : 0); }, 0);
      // Money in: coins in the box for cash, the bank alert for the bank (whichever was bigger).
      if (net > 0) play(inBank > inCash ? 'bankIn' : inCash > 0 ? 'cashIn' : 'credit'); else if (net < 0) play('debit');
    }
    if (res && res.msg) ui.toasts.push({ msg: res.msg, ok: res.ok });
    if (S && S.quals && Object.keys(S.quals).length > q0) { var qk = Object.keys(S.quals).sort(function (a, b) { return S.quals[b] - S.quals[a]; })[0]; ui.gradCard = qk; play('good'); }
    if (S && p0 === true && S.power === false) play('nepaOff');
    else if (S && p0 === false && S.power === true) { play('nepaOn'); var pc0 = L.cityOf(S); setTimeout(function () { say(pc0 === 'ctn' ? 'Eish! The power is back!' : /^(accra|kumasi|capecoast)$/.test(pc0) ? 'Lights off is over! Light is back!' : pc0 === 'ldn' || pc0 === 'dxb' ? 'The power is back on.' : 'Up NEPA! Up NEPA!', { force: true, rate: 1.25, pitch: 1.2 }); }, 350); }
    if (S && S.ach && Object.keys(S.ach).length > a0 && !(S.quals && Object.keys(S.quals).length > q0)) setTimeout(function () { play('fanfare'); }, 250);
    if (c0 && lx) ui.toasts.push({ msg: 'Welcome to ' + D.CITIES[c1].name + ': “' + lx.slogan + '” Prices here are in ' + lx.cur + '.', ok: true });
    (S.alerts || []).forEach(function (a) { ui.toasts.push({ alert: a }); });
    S.alerts = []; nightReminders(); try { syncCircle(); } catch (e) {}
    if (ui.toasts.length > 4) ui.toasts = ui.toasts.slice(-4);
    save();
    render();
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () { ui.toasts = []; renderToasts(); }, 4200);
  }

  /* ---------- top-level render ---------- */
  /* ---------- settings: language, text size, lite mode ---------- */
  // Naija Pidgin for the interface chrome (tabs, app names, headings, buttons).
  // Whole text nodes are swapped after each render; story text stays in English.
  var PCM = {
    'Attend CDS': 'Go CDS', 'Certificate of National Service': 'NYSC certificate',
    // Newer features.
    '🎤 Interview': '🎤 Interview', 'Submit answers': 'Submit am', 'Not now': 'No be now', 'Sleep here': 'Sleep here', 'Book': 'Book am', 'Buy drugs': 'Buy medicine',
    '📚 Homework': '📚 Homework', 'Family tree': 'Family tree', 'Start someone new': 'Start new person', 'Accept': 'Accept am',
    'Do it': 'Do am', 'Go': 'Go', 'Apply': 'Apply', 'Resign': 'Comot for work', 'Collect your prize': 'Collect your prize', 'Careers': 'Work dem',
    '🛏️ Somewhere to sleep': '🛏️ Where to sleep', 'Children': 'Pikin dem', 'Do a camp day': 'Do camp day', 'Work at your PPA': 'Go your PPA', 'Register': 'Register', 'Service': 'Service am',
    'Do': 'Wetin dey', 'Map': 'Map', '📱 Phone': '📱 Phone', 'Home': 'House', 'Work': 'Work', 'Money': 'Owo', 'Me': 'Me', 'Gist': 'Gist',
    'Messages': 'Messages', 'Quests': 'Mission', 'Jobs': 'Work wey dey', 'Bank': 'Bank', 'Stocks': 'Shares', 'Shop': 'Market', 'Creator': 'Content', 'Games': 'Games',
    'Dealers': 'Motor dealers', 'Gem hunt': 'Gem hunt', 'What\'s on': 'Wetin dey happen', 'Weather': 'Weather', 'Town Hall': 'Town Hall', 'Travel': 'Travel', 'My story': 'My story', 'Hall of Fame': 'Hall of Fame', 'Wardrobe': 'Cloth', 'Guide': 'How to play',
    '‹ Apps': '‹ Apps', 'Buy': 'Buy am', 'Close': 'Close am', 'Leave': 'Comot', 'Hire': 'Hire am', 'Let go': 'Sack am', 'Adopt': 'Carry am go house', 'Rehome': 'Give am out', 'Join': 'Join', 'Cancel': 'Cancel am',
    'Open': 'Open am', 'Host': 'Throw am', 'Take it': 'Take am', 'Claim': 'Collect', 'Go now': 'Go now now', 'Wear': 'Wear am', 'Take off': 'Remove am', 'Haggle': 'Price am', 'Play': 'Play', '▶ Play': '▶ Play am', 'Go there': 'Go there', 'Quit': 'Comot',
    'Wait 1 hour': 'Siddon 1 hour', 'Clock in': 'Clock in', 'Sell': 'Sell am', 'Drive': 'Drive am', 'Showroom': 'Showroom', 'My garage': 'My garage',
    'Achievements': 'Wetin you don do', 'Skills': 'Wetin you sabi', 'People': 'Your people', 'Save': 'Save am', 'Settings': 'Settings',
    'Wetin I go do?': 'Wetin I go do?', 'Lagosians here': 'Lagos people wey dey here', 'Gifts for you': 'Gift for you', 'Party invites': 'Party invite',
    'Furniture shop': 'Furniture shop', 'Clothes shop': 'Cloth shop', 'In storage': 'For store', 'Domestic staff': 'House staff', 'Pets': 'Pets', 'Health plan': 'Hospital plan',
    'Chieftaincy': 'Chieftaincy', 'Phones': 'Phones', 'Lifetime': 'All your life', 'Milestones': 'Big moments', 'Share it': 'Share am', 'Share your life': 'Share your life',
    'Copy': 'Copy am', 'New life': 'New life', 'Copy save code': 'Copy save code', 'Sound on': 'Sound dey', 'Sound off': 'Sound no dey', 'Light at home': 'Light dey house', 'NEPA took light': 'NEPA don take light',
    'Mini-games': 'Mini-games', 'Biggest blocks': 'Biggest blocks', 'Your block': 'Your block', 'Places': 'Places', 'All': 'Everything', 'Billboards': 'Billboards',
    // Saving, moving phones and installing.
    '📤 Share code': '📤 Send the code', 'Load save': 'Load am', 'Continue from a save code': 'Continue with save code', '📲 Install Lasgidi': '📲 Put Lasgidi for your phone'
  };
  function translateDom(root) {
    if (prefs.lang !== 'pcm' || !root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { var p = n.parentNode; return p && /^(SCRIPT|STYLE|TEXTAREA|CANVAS)$/.test(p.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } }), n;
    while ((n = w.nextNode())) {
      var v = n.nodeValue, k = v.trim();
      if (k && PCM.hasOwnProperty(k) && PCM[k] !== k) n.nodeValue = v.replace(k, PCM[k]);
    }
  }
  // Lite mode: the player's choice, or on by default for low-end phones (4 or fewer cores, or 4GB or less memory).
  function liteOn() { return prefs.lite != null ? !!prefs.lite : !!(window.LasgidiGL && window.LasgidiGL.lowEnd()); }
  // Phones and iPads (a finger is the main pointer) get drop-downs to save screen; computers keep the full layout.
  function isTouch() { return !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches); }
  // Fold each panel section under its heading on touch screens. The first stays open; your choice is remembered.
  var FOLD_KEY = 'lasgidi.folds.v1', folds = null;
  function applyFolds() {
    if (!isTouch()) return;
    if (!folds) folds = readJSON(FOLD_KEY, {}) || {};
    var where = (ui.tab || '') + '/' + (ui.app || '');
    var root = document.querySelector('.tab-body') || document.querySelector('.panel-b'); if (!root) return;
    // Every heading that sits directly in a panel or section starts a group that runs to the next heading.
    var heads = [].slice.call(root.querySelectorAll('.panel-b > h3, .section > h3, .panel-b > .section > h3')).filter(function (h, i, a) { return a.indexOf(h) === i && !h.closest('.btq,.arc-ov,.scrim,.fm-love,.nf-hero,.sp-room,.course-card') && h.nextElementSibling; });
    if (heads.length < 2) return;
    heads.forEach(function (h, i) {
      var grp = document.createElement('div'), body = document.createElement('div'), n = h.nextElementSibling;
      grp.className = 'fold-grp'; body.className = 'fold-body'; h.parentNode.insertBefore(grp, h); grp.appendChild(h); grp.appendChild(body);
      while (n && n.tagName !== 'H3') { var nx = n.nextElementSibling; body.appendChild(n); n = nx; }
      var key = where + ':' + h.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), open = key in folds ? folds[key] : i === 0;
      grp.classList.toggle('closed', !open); h.classList.add('fold-h');
      // The heading stays a heading (screen readers can jump between them); a real button inside it does the folding.
      var tg = document.createElement('button'); tg.type = 'button'; tg.className = 'fold-tg'; tg.textContent = '▾';
      tg.setAttribute('aria-expanded', String(open)); tg.setAttribute('aria-label', h.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)); h.appendChild(tg);
      h.onclick = function (e) { var b = e.target.closest('button,a,select,input'); if (b && b !== tg) return; var c = grp.classList.toggle('closed'); folds[key] = !c; tg.setAttribute('aria-expanded', String(!c)); writeJSON(FOLD_KEY, folds); };
    });
  }
  function applyPrefs() {
    var h = document.documentElement;
    h.classList.toggle('touch', isTouch());
    h.classList.toggle('big-text', !!prefs.big);
    h.classList.toggle('lite', liteOn());
    h.classList.toggle('ultra', prefs.gfx === '4k' && !liteOn()); // 4K 3D (Settings)
    h.setAttribute('lang', prefs.lang === 'pcm' ? 'pcm' : 'en');
    if (prefs.theme === 'dark' || prefs.theme === 'light') h.setAttribute('data-theme', prefs.theme); else h.removeAttribute('data-theme');
  }
  applyPrefs();
  // Rules 42: study paths. Every degree, apprenticeship and certificate, where it is taught and how far along you are.
  // Short Courses (rules 48): "learn how to become anything", five lessons at UNILAG, Yaba.
  function shortCoursesView() {
    if (!(S.rules >= 48) || !D.SHORT_COURSES) return '';
    var ids = Object.keys(D.SHORT_COURSES), open = ui.scOpen && D.SHORT_COURSES[ui.scOpen] ? ui.scOpen : null;
    if (!open) return '<div class="section sc"><div class="sc-hero"><span>🎓</span><div><small>SHORT COURSES</small><b>Learn how to become anything</b><p>Five short lessons at UNILAG, Yaba. Finish one for a certificate on your CV and +15% work performance in those jobs.</p></div></div>' +
      '<h4 class="st-h" aria-level="3">Pick a course</h4><div class="sc-grid">' + ids.map(function (id) { var st = L.shortState(S, id); return '<button type="button" class="sc-c' + (st.done ? ' done' : '') + '" id="sc-' + id + '" data-scopen="' + id + '"><span>' + st.C.icon + '</span><small>How to become a</small><b>' + esc(st.C.name) + '</b><i>' + (st.done ? '✓ Certified' : st.n ? st.n + '/5 lessons' : '5 lessons') + '</i></button>'; }).join('') + '</div></div>';
    var st = L.shortState(S, open), C = st.C, act = S.loc === 'yaba' ? L.availableActions(S).filter(function (a) { return a.id === 'sc_' + open; })[0] : null;
    var btn = st.done ? '<p class="gain sc-done">🎓 You are certified. It is on your CV.</p>' : act ? '<button type="button" class="btn go big-go" data-act="sc_' + open + '"' + (act.disabled ? ' disabled' : '') + '>📚 Take lesson ' + (st.n + 1) + ' now · ' + N(L.price(S, 2000)) + '</button>' + (act.disabled ? '<p class="why">' + esc(act.disabled) + '.</p>' : '')
      : '<button type="button" class="btn go big-go" data-tab="map" data-place="unilag">🚌 Go to UNILAG for lesson ' + (st.n + 1) + '</button>';
    return '<div class="section sc"><button type="button" class="link-btn" data-scopen="">‹ All courses</button>' +
      '<div class="sc-top"><span>' + C.icon + '</span><div><small>HOW TO BECOME A</small><b>' + esc(C.name) + '</b><p>' + esc(C.blurb) + '</p><div class="sc-tags"><span>+' + esc(D.SKILLS[C.skill]) + ' each lesson</span><span>' + N(L.price(S, 2000)) + ' a class · 45 min</span><span>one a day</span></div></div></div>' +
      '<div class="sc-reward">🎓 <b>Finish all 5 lessons:</b> a UNILAG certificate on your CV, and ' + esc(D.SKILLS[C.skill]) + ' jobs: +15% work performance, so promotions come sooner.</div>' +
      '<h4 class="st-h">Lessons</h4><div class="sc-lessons">' + C.lessons.map(function (l, i) { var cls = i < st.n ? 'done' : i === st.n ? 'next' : 'locked'; return '<div class="sc-l ' + cls + '"><span>' + (i < st.n ? '✓' : i + 1) + '</span><div><b>' + esc(l) + '</b><small>' + (i < st.n ? 'Done' : i === st.n ? (st.today ? 'Tomorrow (one lesson a day)' : 'Next: attend the class') : '🔒 After the lesson before') + '</small></div></div>'; }).join('') + '</div>' +
      btn + '<p class="note">Classes hold at UNILAG, Akoka, Yaba, 08:00–19:00. Lessons you passed stay passed.</p></div>';
  }
  function studyView() {
    if (!(S.rules >= 42) || !D.STUDY) return '';
    var cw = L.campusWeek ? L.campusWeek(S) : null;
    var html = (cw ? '<div class="section campus-news"><b>' + cw.ev.icon + ' ' + esc(cw.ev.name) + '</b> · ' + esc(D.STUDY[cw.course].where) + '<p class="note">' + esc(cw.ev.text) + '</p></div>' : '') + '<div class="section"><h3>🎓 Build your career: study</h3><p class="note">Enrol where it is taught, then go to class (once a day). Finish to get a qualification on your CV, the skill, and a head start: careers that use the same skill take you without the skill level, one rank up. Degrees also count as a university degree. Apprentices earn a small stipend each day.</p>';
    Object.keys(D.STUDY_KINDS).forEach(function (kind) {
      var K = D.STUDY_KINDS[kind], ids = Object.keys(D.STUDY).filter(function (k) { return D.STUDY[k].kind === kind; });
      html += '<details class="study-g"' + (kind === 'degree' ? ' open' : '') + '><summary>' + K.icon + ' ' + esc(K.name) + 's · ' + ids.length + '</summary><div class="list">' + ids.map(function (id) {
        var st = L.studyState(S, id), P = st.P, here = S.loc === P.district, city = L.districtCity(P.district);
        var status = st.done ? '<span class="gain">✓ Qualified</span>' : st.enrolled ? '<span class="study-bar"><i style="width:' + Math.round(st.classes / st.total * 100) + '%"></i></span><span>' + st.classes + ' of ' + st.total + '</span>' : st.residentOnly ? '<span class="muted">For people who live in ' + esc(D.CITIES[city].name) + '</span>' : '<span class="cost num">' + N(L.price(S, P.fee)) + ' to enrol</span>';
        var go = st.done ? '' : here ? '<span class="muted">📍 You are here: see Do</span>' : city === L.cityOf(S) ? '<button class="btn sm ghost" id="st-go-' + id + '" data-tab="map" data-tripto="' + P.district + '">🧭 Go</button>' : '<span class="muted">In ' + esc(D.CITIES[city].name) + '</span>';
        var open = ui.course === id, det = '';
        if (open) { // the course card: what it is, and the button to enrol or go to class right here
          var act = here ? L.availableActions(S).filter(function (a) { return a.study === id; })[0] : null;
          var btn = st.done ? '<span class="gain">✓ You are qualified</span>' : st.residentOnly ? '' : act ? '<button class="btn sm go" id="st-act-' + id + '" data-act="' + act.id + '"' + (act.disabled ? ' disabled title="' + esc(act.disabled) + '"' : '') + '>' + (st.enrolled ? (kind === 'apprentice' ? '🛠️ Go to work today' : '📚 Go to class now') : '✍️ Enrol now · ' + N(L.price(S, P.fee))) + '</button>' + (act.disabled ? '<p class="why">' + esc(act.disabled) + '.</p>' : '')
            : city === L.cityOf(S) ? '<button class="btn sm go" id="st-go2-' + id + '" data-tab="map" data-tripto="' + P.district + '">🧭 Go to ' + esc(D.DISTRICTS[P.district].name) + ' to ' + (st.enrolled ? 'attend' : 'enrol') + '</button>' : '<button class="btn sm go" id="st-fly-' + id + '" data-app="travel">✈️ Fly to ' + esc(D.CITIES[city].name) + '</button>';
          det = '<div class="course-card"><p class="note">' + esc(K.name) + ' at ' + esc(P.where) + ', ' + esc(D.DISTRICTS[P.district].name) + '. ' + P.classes + (kind === 'apprentice' ? ' working days' : ' classes') + ', one a day, ' + dur(P.mins) + ' each. Fee ' + N(L.price(S, P.fee)) + '.' + (P.stipend ? ' Pays ' + N(P.stipend) + ' a day while you learn.' : '') + ' Each class: ' + D.SKILLS[P.skill] + ' +' + P.xp + '.</p><div class="inline">' + btn + '</div></div>';
        }
        return '<div class="item course-row' + (open ? ' open' : '') + '" id="course-' + id + '" data-course="' + id + '"><div><h3><button type="button" class="course-tog" data-course="' + id + '" aria-expanded="' + open + '">' + esc(P.name) + ' <span class="muted" aria-hidden="true">' + (open ? '▾' : '▸') + '</span></button></h3><div class="meta"><span>' + esc(P.where) + '</span><span>' + D.SKILLS[P.skill] + ' +' + P.xp + ' a class</span><span>' + P.classes + (kind === 'apprentice' ? ' days' : ' classes') + '</span>' + (P.stipend ? '<span class="gain">' + N(P.stipend) + ' a day</span>' : '') + status + '</div>' + det + '</div>' + (open ? '' : go) + '</div>';
      }).join('') + '</div></details>';
    });
    return html + '</div>';
  }
  // The suggestion box: what should we add, fix or change? Your last five ideas go to the owner with your player id
  // (in your row of the reports store, read only by the owner and editors). Filtered like chat.
  var IDEA_KINDS = { idea: ['💡', 'New idea'], broken: ['🐞', 'Something\'s broken'], easier: ['🕶️', 'Make it easier'], other: ['💭', 'Something else'] }, IDEAS_KEY = 'lasgidi.ideas.v1';
  function myIdeas() { try { var v = JSON.parse(localStorage.getItem(IDEAS_KEY) || '[]'); return Array.isArray(v) ? v.slice(-5) : []; } catch (e) { return []; } }
  function ideasView() {
    var kind = ui.ideaKind || 'idea', mine = myIdeas();
    return '<div class="section idea-box"><div class="idea-h"><span class="idea-ic">💡</span><div><h3>Suggestion box</h3><small>Help us make Lasgidi better</small></div></div>' +
      '<p class="note">What should we add, fix or change? Tell us straight. The owner reads every suggestion.</p>' +
      '<div class="idea-kinds" role="group" aria-label="Kind of suggestion">' + Object.keys(IDEA_KINDS).map(function (k) { var on = k === kind; return '<button type="button" class="idea-k' + (on ? ' sel' : '') + '" id="idea-k-' + k + '" data-ideakind="' + k + '" aria-pressed="' + on + '">' + IDEA_KINDS[k][0] + ' ' + esc(IDEA_KINDS[k][1]) + '</button>'; }).join('') + '</div>' +
      '<textarea id="idea-text" class="idea-text" maxlength="280" rows="4" placeholder="Your idea…" aria-label="Your suggestion">' + esc(ui.ideaDraft || '') + '</textarea>' +
      (ui.ideaWhy ? '<p class="why">' + esc(ui.ideaWhy) + '</p>' : '') + (ui.ideaOk ? '<p class="gain">' + esc(ui.ideaOk) + '</p>' : '') +
      '<div class="idea-nav"><button type="button" class="btn ghost" id="idea-later" data-app="">Not now</button><button type="button" class="btn go" id="idea-send" data-ideasend="1">Send</button></div>' +
      (mine.length ? '<details><summary>Your last ' + mine.length + ' suggestion' + (mine.length === 1 ? '' : 's') + '</summary><ul class="note">' + mine.slice().reverse().map(function (m) { return '<li>' + (IDEA_KINDS[m.k] || IDEA_KINDS.other)[0] + ' ' + esc(m.t) + '</li>'; }).join('') + '</ul></details>' : '') +
      '<p class="note">' + (online.db && online.me ? 'Sent with your player id, so the owner can follow up in the game.' : 'Suggestions are sent when you play online.') + ' Please no personal details.</p></div>';
  }
  function sendIdea() {
    var el = document.getElementById('idea-text'), text = (el ? el.value : ui.ideaDraft || '').replace(/\s+/g, ' ').trim().slice(0, 280);
    ui.ideaOk = ''; ui.ideaWhy = '';
    if (text.length < 4) { ui.ideaWhy = 'Write a few words first.'; render(); return; }
    for (var i = 0; i < text.length; i += 140) { var r = CH.clean(text.slice(i, i + 140)); if (!r.ok) { ui.ideaWhy = r.why; ui.ideaDraft = text; render(); return; } }
    if (!online.db || !online.me) { ui.ideaWhy = 'Suggestions need the online game (it works when you are online).'; ui.ideaDraft = text; render(); return; }
    var list = myIdeas().concat([{ k: IDEA_KINDS[ui.ideaKind] ? ui.ideaKind : 'idea', t: text, at: Date.now() }]).slice(-5);
    var ref = online.db.doc('reports/' + online.me), done = function () { try { localStorage.setItem(IDEAS_KEY, JSON.stringify(list)); } catch (e) {} ui.ideaDraft = ''; ui.ideaOk = 'Thank you! Your suggestion was sent.'; render(); }, bad = function () { ui.ideaWhy = 'Could not send it. Try again later.'; ui.ideaDraft = text; render(); };
    ref.update({ ideas: list }).then(done, function () { ref.set({ who: '', reason: '', at: Date.now(), ideas: list }).then(done, bad); });
  }
  // Ajo circles with friends: a shared name and code that real players join. Each member's money still runs through the
  // ajo in their own life (so every life still replays the same); the circle shows who is in, their contribution and
  // round, who collects this week by turn, and keeps each other honest. One row per player (ajocircle/<you>).
  function myCircle() { return (online.ajoc || []).filter(function (r) { return r.id === online.me; })[0] || null; }
  function cleanCircle(raw) { if (!raw || typeof raw.code !== 'string' || !/^[A-Z0-9]{6}$/.test(raw.code) || typeof raw.at !== 'number') return null; var nm = typeof raw.name === 'string' ? CH.clean(raw.name.slice(0, 24)) : null; return { code: raw.code, name: nm && nm.ok ? nm.text : '', at: raw.at, round: raw.round | 0, contrib: L.AJO_SIZES.indexOf(raw.contrib) >= 0 ? raw.contrib : 0 }; }
  function circleMembers(code) { return (online.ajoc || []).map(function (r) { var c = cleanCircle(r.raw); return c && c.code === code && !online.muted[r.id] ? Object.assign({ id: r.id }, c) : null; }).filter(Boolean).sort(function (a, b) { return a.at - b.at; }).slice(0, 12); }
  function ajoCircleView() {
    if (!online.db || !online.me) return '<div class="ajo-circle"><h4>👥 Ajo circle with friends</h4><p class="note">Go online to start a circle with other players.</p></div>';
    var mine = myCircle(), mc = mine && cleanCircle(mine.raw);
    if (!mc) return '<div class="ajo-circle"><h4>👥 Ajo circle with friends</h4><p class="note">Run your ajo with real players: start a circle and share its code, or join a friend\'s. Everyone pays into the ajo in their own life; the circle shows who is in, who has paid and whose turn it is to collect.</p>' +
      '<div class="inline"><input id="ajoc-name" maxlength="24" placeholder="Circle name (e.g. Yaba Sisters)" aria-label="Circle name"><button class="btn sm" id="ajoc-new" data-ajocnew="1">Start a circle</button></div>' +
      '<div class="inline"><input id="ajoc-code" maxlength="6" placeholder="Code" aria-label="Circle code" style="text-transform:uppercase"><button class="btn sm ghost" id="ajoc-join" data-ajocjoin="1">Join</button></div>' + (ui.ajocWhy ? '<p class="why">' + esc(ui.ajocWhy) + '</p>' : '') + '</div>';
    var mem = circleMembers(mc.code), host = mem[0], nm = (host && host.name) || 'Ajo circle', turn = mem.length ? mem[L.challengeId ? (parseInt(String(L.challengeId(new Date())).replace(/\D/g, ''), 10) || 0) % mem.length : 0] : null;
    return '<div class="ajo-circle"><h4>👥 ' + esc(nm) + ' <span class="muted">· code <b>' + esc(mc.code) + '</b></span></h4>' +
      '<p class="note">' + mem.length + ' member' + (mem.length === 1 ? '' : 's') + (turn ? '. This week ' + (turn.id === online.me ? '<b>you</b> collect' : '<b>' + esc(nameOf(turn.id)) + '</b> collects') : '') + '. Share the code so friends can join (up to 12).</p>' +
      '<ul class="ajoc-list">' + mem.map(function (m) { return '<li><b>' + esc(m.id === online.me ? 'You' : nameOf(m.id)) + '</b>' + (m === host ? ' <span class="muted">(started it)</span>' : '') + ' · ' + (m.contrib ? N(m.contrib) + '/wk · round ' + m.round + ' of 6' : '<span class="muted">not in an ajo yet</span>') + '</li>'; }).join('') + '</ul>' +
      '<div class="inline"><button class="btn sm ghost" id="ajoc-copy" data-copytext="' + esc(mc.code) + '">Copy code</button><button class="btn sm ghost" id="ajoc-leave" data-ajocleave="1">Leave circle</button></div></div>';
  }
  function writeCircle(obj) { if (!online.db || !online.me) return; online.db.doc('ajocircle/' + online.me).set(obj).then(function () { ui.ajocWhy = ''; render(); }, function () { ui.ajocWhy = 'Could not save. Try again later.'; render(); }); }
  function circleCode() { var h = 0, src = online.me + ':' + Date.now(); for (var i = 0; i < src.length; i++) h = (h * 31 + src.charCodeAt(i)) >>> 0; var a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', out = ''; for (var k = 0; k < 6; k++) { out += a[h % a.length]; h = Math.floor(h / a.length) ^ (k * 2654435761 >>> 0); h = h >>> 0; } return out; }
  function syncCircle() { var m = myCircle(), c = m && cleanCircle(m.raw); if (!c || !S) return; var round = S.ajo ? S.ajo.round : 0, contrib = S.ajo ? S.ajo.contrib : 0; if (c.round !== round || c.contrib !== contrib) writeCircle(Object.assign({}, m.raw, { round: round, contrib: contrib })); }
  // Sponsored careers: a brand pays the owner ₦50,000 a month (outside the game) to put its name and slogan on one Lagos
  // career. Requests (sponsorreq/<brand's player>) are approved by the owner, who writes the live sponsor
  // (sponsorjob/<career>, editors only). The job itself never changes, so every life still replays the same.
  var SPONSOR_PRICE = 50000, SPONSOR_DAYS = 30;
  function lagosCareers() { return Object.keys(D.CAREERS).filter(function (k) { var c = D.CAREERS[k]; return L.districtCity(c.district) === 'lagos' && !c.rules; }); }
  function cleanSponsor(raw) {
    if (!raw || typeof raw.career !== 'string' || lagosCareers().indexOf(raw.career) < 0) return null;
    var b = CH.clean(String(raw.brand || '').slice(0, 24)), sl = CH.clean(String(raw.slogan || '').slice(0, 60)); if (!b.ok || !sl.ok) return null;
    return { career: raw.career, brand: b.text, slogan: sl.text, at: typeof raw.at === 'number' ? raw.at : 0, until: typeof raw.until === 'number' ? raw.until : 0, by: typeof raw.by === 'string' ? raw.by : '' };
  }
  function sponsorOf(cid) { var now = Date.now(), hit = (online.sponsorjob || []).filter(function (r) { return r.id === cid; })[0], c = hit && cleanSponsor(r0(hit)); function r0(h) { return h.raw; } return c && c.until > now && !online.muted[c.by] ? c : null; }
  function sponsorTag(cid) { var sp = sponsorOf(cid); return sp ? '<div class="sp-tag" title="Sponsored">⭐ Sponsored by <b>' + esc(sp.brand) + '</b> · “' + esc(sp.slogan) + '”</div>' : ''; }
  function sponsorForm() {
    if (!online.db || !online.me) return '';
    var mine = online.mySponsorReq, mc = mine && cleanSponsor(mine), st = mine && mine.status;
    var html = '<details class="section sp-form"' + (ui.spOpen ? ' open' : '') + '><summary id="sp-open" data-spopen="1">📣 Sponsor a career (for brands)</summary><p class="note">Put your brand on a Lagos career: every player who opens Careers sees <b>Sponsored by</b> your brand and slogan on that job for ' + SPONSOR_DAYS + ' days. The price is <b>' + L.naira(SPONSOR_PRICE) + ' a month</b> in real money, paid to the game\'s owner. Nothing is paid in the game: send your request, and after the owner approves it they will message you here to arrange payment. Please no phone numbers, links or emails.</p>';
    if (mc && !st) return html + '<p class="gain">Request sent: ' + esc(mc.brand) + ' on ' + esc(D.CAREERS[mc.career].name) + '. Waiting for the owner.</p></details>';
    if (st) html += '<p class="note">Your last request was <b>' + esc(st === 'approved' ? 'approved' : 'not approved') + '</b>.</p>';
    return html + '<div class="list"><div class="item"><div style="flex:1"><label class="label" for="sp-career">Career</label><select id="sp-career">' + lagosCareers().map(function (k) { return '<option value="' + k + '">' + esc(D.CAREERS[k].name) + (sponsorOf(k) ? ' (sponsored now)' : '') + '</option>'; }).join('') + '</select>' +
      '<label class="label" for="sp-brand">Brand name</label><input id="sp-brand" maxlength="24" placeholder="Your brand">' +
      '<label class="label" for="sp-slogan">Slogan</label><input id="sp-slogan" maxlength="60" placeholder="One line about you"></div></div></div>' +
      (ui.spWhy ? '<p class="why">' + esc(ui.spWhy) + '</p>' : '') + '<div class="inline"><button class="btn sm go" id="sp-send" data-spsend="1">Send request</button></div></details>';
  }
  function sponsorAdmin() {
    var reqs = (online.sponsorreq || []), live = lagosCareers().map(function (k) { return [k, sponsorOf(k)]; }).filter(function (x) { return x[1]; });
    return '<details class="od-box" open><summary>📣 Sponsored careers · ' + reqs.length + ' waiting · ' + live.length + ' live</summary>' +
      (reqs.length ? '<ul class="od-list">' + reqs.map(function (r) { var c = cleanSponsor(r.raw); return '<li><b>' + esc(c.brand) + '</b> on ' + esc(D.CAREERS[c.career].name) + ': “' + esc(c.slogan) + '” · from ' + esc(nameOf(r.id)) + (sponsorOf(c.career) ? ' <span class="muted">(that career is sponsored now: approving replaces it)</span>' : '') + ' <span class="inline"><button class="btn sm go" id="spok-' + esc(r.id) + '" data-spok="' + esc(r.id) + '">Approve</button><button class="btn sm ghost" id="spno-' + esc(r.id) + '" data-spno="' + esc(r.id) + '">Reject</button><button class="btn sm ghost" id="spmsg-' + esc(r.id) + '" data-chatopen="' + esc(r.id) + '">Message</button></span></li>'; }).join('') + '</ul>' : '<p class="note">No requests waiting. Brands send them from Phone → Careers → Sponsor a career.</p>') +
      (live.length ? '<p class="note"><b>Live:</b> ' + live.map(function (x) { return esc(x[1].brand) + ' on ' + esc(D.CAREERS[x[0]].name) + ' until ' + esc(new Date(x[1].until).toLocaleDateString()) + ' <button class="btn sm ghost" id="spend-' + x[0] + '" data-spend="' + x[0] + '">End</button>'; }).join(' · ') + '</p>' : '') +
      '<p class="note">Price: ' + L.naira(SPONSOR_PRICE) + ' a month, paid to you outside the game. Approve only after you have agreed payment with the brand.</p>' + (ui.spAdminWhy ? '<p class="why">' + esc(ui.spAdminWhy) + '</p>' : '') + '</details>';
  }
  var MONEY_OUT = ['data-buyitem', 'data-pwinstall', 'data-pwservice', 'data-buycloth', 'data-btqbuy', 'data-paysend', 'data-betplace', 'data-hilo', 'data-buyveh', 'data-buyp', 'data-buyb', 'data-buyplot', 'data-bank', 'data-adopt', 'data-shopbuy', 'data-buybond', 'data-stockbuy'];
  function pinHash(v) { var h = 0x811c9dc5, str = 'lasgidi-pin:' + v; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
  // Install as an app: Chrome and Android offer it through beforeinstallprompt; iPhone Safari has no prompt, so it gets the
  // Share → Add to Home Screen tip. Nothing when it is already installed or running inside another page.
  var installEvt = null;
  try {
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; if (S && ui.app === 'settings') render(); });
    window.addEventListener('appinstalled', function () { installEvt = null; if (ui.toasts) ui.toasts.push({ msg: '📲 Lasgidi is on your home screen.' }); if (S) render(); });
  } catch (e) {}
  function installRow() {
    var standalone = false, framed = false, n = navigator;
    try { standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || n.standalone === true; framed = window.top !== window.self; } catch (e) { framed = true; }
    if (standalone || framed) return '';
    if (installEvt) return '<button type="button" class="st-link" id="st-install" data-install="1"><span>📲 Install Lasgidi<small>Open it from your home screen like any app, even offline</small></span><i>›</i></button>';
    var ios = /iPad|iPhone|iPod/.test(n.userAgent || '') || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
    return ios ? '<p class="note st-install-tip">📲 To add Lasgidi to your home screen: tap <b>Share</b> in Safari, then <b>Add to Home Screen</b>.</p>' : '';
  }
  function settingsView() {
    var sw = function (id, label, on, desc) { return '<div class="st-row"><div><b>' + label + '</b>' + (desc ? '<small>' + desc + '</small>' : '') + '</div><button type="button" class="st-sw' + (on ? ' on' : '') + '" id="set-' + id + '" data-setpref="' + id + '" role="switch" aria-checked="' + !!on + '" aria-label="' + label.replace(/<[^>]+>/g, '') + '"><i></i></button></div>'; };
    var seg = function (id, label, desc, opts, cur, note) { return '<div class="st-block"><b>' + label + '</b>' + (desc ? '<small>' + desc + '</small>' : '') + '<div class="st-seg" role="group" aria-label="' + label.replace(/<[^>]+>/g, '') + '">' + opts.map(function (o) { return '<button type="button" class="' + (o[0] === cur ? 'on' : '') + '" id="seg-' + id + '-' + o[0] + '" data-seg="' + id + ':' + o[0] + '" aria-pressed="' + (o[0] === cur) + '">' + o[1] + '</button>'; }).join('') + '</div>' + (note ? '<small class="st-note">' + note + '</small>' : '') + '</div>'; };
    var n = S.needs, low = ['hunger', 'energy', 'fun', 'social', 'hygiene'].filter(function (k) { return n[k] < 25; }).length, mood = S.sick ? 'Sick' : low >= 3 ? 'Miserable' : low ? 'Getting by' : 'Doing well';
    var tabs = [['wardrobe', '✏️ Profile'], ['health', 'Needs'], ['quests', 'Goals'], ['courses', 'Skills'], ['people', 'People'], ['jobs', 'Career'], ['settings', '⚙️']];
    return '<div class="section st-sheet"><div class="st-head"><canvas id="me-face2" width="96" height="96" class="st-face" aria-hidden="true"></canvas><div><b>' + esc(S.name) + '</b><small>' + mood + (S.sick ? ' · ' + esc(S.sick.kind) : '') + ' · Lagos level ' + (L.lagosLevel ? L.lagosLevel(S) : 1) + '</small></div></div>' +
      '<div class="st-tabs">' + tabs.map(function (t) { return '<button type="button" class="' + (t[0] === 'settings' ? 'on' : '') + '" data-app="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<button type="button" class="st-link" data-app="wardrobe"><span>✏️ Edit profile<small>Your look, face and body, and your clothes</small></span><i>›</i></button>' +
      '<h4 class="st-h" aria-level="3">Display</h4>' +
      seg('night', '🌙 Night mode', 'Darker screens for the evening, easier on your eyes.', [['off', 'Off'], ['on', 'On'], ['auto', 'Auto']], prefs.theme === 'dark' ? 'on' : prefs.theme === 'light' ? 'off' : 'auto', 'Auto follows your phone\'s dark mode.') +
      seg('layout', '📐 Layout', 'Comfortable makes text and buttons bigger.', [['compact', 'Compact'], ['comfortable', 'Comfortable']], prefs.big ? 'comfortable' : 'compact') +
      seg('gfx', '🖥️ 3D sharpness', 'How sharp the 3D walk-ins, rides, airport and home look. 4K draws at up to 3840 pixels across, with sharper shadows; best on a big screen or a fast computer, and it steps down by itself if your device slows.', [['std', 'Standard'], ['4k', '4K']], prefs.gfx === '4k' ? '4k' : 'std', liteOn() ? 'Turn Lite graphics off to use 4K. The page reloads.' : 'The page reloads.') +
      seg('lite', '🪶 Lite graphics', 'Skips the 3D extras so Lagos loads fast on a slow network. Your house, the map and every button stay.', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], prefs.lite == null ? 'auto' : prefs.lite ? 'on' : 'off', 'Auto: turns on for small or slow phones. The page reloads.') +
      seg('lang', '🗣️ Language', 'Tabs, app names, headings and buttons. Story text stays in English.', [['en', 'English'], ['pcm', 'Naija Pidgin']], prefs.lang === 'pcm' ? 'pcm' : 'en') +
      seg('money', '💵 Money', 'Each city uses its own money. Add a dollar guide to every price.', [['local', 'Local only'], ['usd', '+ US dollars']], prefs.usd ? 'usd' : 'local') +
      '<div class="st-group">' + sw('sound', 'Sound effects', prefs.sound, 'Coins, bank alerts, NEPA, fanfare and the city.') + sw('voices', 'Street voices', prefs.sound && prefs.voices !== false, 'Touts, conductors and hawkers call out (needs sound).') + sw('family', '👨‍👩‍👧 Family mode', prefs.family, 'For all ages: hides nightlife, casinos and drinking, and turns off player chat.') + '</div>' +
      '<button type="button" class="st-link" data-fullscreen="1"><span>⛶ Full screen<small>Hide the browser\'s address bar while you play</small></span><i>›</i></button>' + installRow() +
      '<div class="st-block"><b>🪙 Money sounds</b><small>Coins drop into the box for cash; the bank alert rings for your bank.</small><div class="st-seg"><button type="button" data-sfx="cashIn">▶ Cash</button><button type="button" data-sfx="bankIn">▶ Bank</button></div></div>' +
      '<h4 class="st-h">Privacy</h4>' +
      seg('dm', '💬 Who can message me', prefs.dm === 'circle' ? 'Only your baes and family can open a chat with you.' : 'Everyone online can chat with you. Chat is always filtered.', [['all', 'Everyone'], ['circle', 'Only baes & family']], prefs.dm === 'circle' ? 'circle' : 'all') +
      '<h4 class="st-h">Security</h4><div class="st-block"><b>🔐 Transaction PIN</b><small>' + (prefs.pinHash ? 'On · buying, gifts, bets and transfers ask for your PIN (then it stays open 5 minutes).' : 'Off · ask for a 4–6 digit PIN before money leaves.') + '</small>' +
        (ui.pinSetup ? (prefs.pinHash ? '<div class="inline"><input id="pin-old" type="password" inputmode="numeric" maxlength="6" placeholder="Your PIN"><button type="button" class="btn sm" data-pinoff="1">Turn off</button></div>' : '<div class="inline"><input id="pin-new" type="password" inputmode="numeric" maxlength="6" placeholder="New PIN (4–6 digits)"><button type="button" class="btn sm go" data-pinset="1">Save PIN</button></div>') : '<div class="inline"><button type="button" class="btn sm ghost" data-pinsetup="1">' + (prefs.pinHash ? 'Turn off' : 'Turn on') + '</button></div>') + (ui.pinMsg ? '<small class="st-note">' + esc(ui.pinMsg) + '</small>' : '') + '<small class="st-note">Kept on this device only. Forgot it? Clear the site\'s data in your browser.</small></div>' +
      '<h4 class="st-h">Help</h4><div class="st-group">' +
      '<button type="button" class="st-link" data-app="guide"><span>💡 Help & guide</span><i>›</i></button>' +
      '<button type="button" class="st-link" data-tourreplay="1"><span>🧭 Replay the walkthrough</span><i>›</i></button>' +
      '<button type="button" class="st-link" data-app="support"><span>🎧 Support</span><i>›</i></button></div>' +
      '<p class="note st-foot">Lasgidi has no passwords or emails: your life lives on this device (and in the shared boards you post to).</p>' +
      // Your anonymous player id, for support (and for the owner to make themselves an editor; see docs/HOSTING.md).
      (online.me ? '<p class="note st-foot st-id">Your player id: <code>' + esc(online.me) + '</code> <button type="button" class="link-btn" id="st-copyid" data-copyid="1">Copy</button></p>' : '') +
      '<button type="button" class="st-new" data-newconfirm="1">' + (ui.newConfirm ? 'Tap again to start a new life (this one ends)' : 'Start a new life…') + '</button>' + (ui.newConfirm ? '<button type="button" class="btn sm" data-new="1" id="st-new-yes">Yes, start a new life</button>' : '') + '</div>';
  }
  function drawSettingsFace() { var c = document.getElementById('me-face2'); if (!c || !S) return; try { var fc = faceCanvas(S.look || { skin: 2, hair: 0, shape: 1 }, S.outfit); if (fc) { var g = c.getContext('2d'); g.clearRect(0, 0, 96, 96); g.drawImage(fc, 0, 0, 96, 96); } } catch (e) {} }

  // A one-time toast when a room night starts in your city and you are not in that room.
  function nightReminders() {
    if (!S || !D.ROOM_NIGHTS) return; ui.nightSeen = ui.nightSeen || {};
    var here = L.cityOf(S);
    Object.keys(D.ROOM_NIGHTS).forEach(function (id) {
      var I = L.roomNightInfo(S, id); if (!I.live) return;
      var key = id + ':' + I.evDay; if (ui.nightSeen[key]) return; ui.nightSeen[key] = 1;
      var R = D.ROOMS[id], pl = D.PLACES.filter(function (x) { return x.id === R.place; })[0];
      if (L.districtCity(pl.district) !== here || L.roomIn(S, id)) return;
      ui.toasts.push({ msg: I.n.icon + ' ' + I.n.name + ' is on at ' + R.name + '.', ok: true });
    });
  }
  // Talk: a floating bar when other live players are in your district. Tap Talk and speak (or type): it goes to
  // everyone here, filtered, and is read aloud on their phones when their sound is on.
  // A live shift: your workplace in 3D with a shift panel. Tasks pop up; stay to the end to get paid (or skip ahead).
  var SHIFT_TASKS = {
    charisma: [['😤', 'A customer wants the manager', 'Calm them down yourself', 'Call the manager'], ['📋', 'Morning brief', 'Speak up in the meeting', 'Take notes quietly'], ['📞', 'A client is on hold', 'Close the deal', 'Book a call back']],
    tech: [['🖥️', 'The system crashed', 'Fix it yourself', 'Call support'], ['📝', 'Work waiting to be checked', 'Check it properly', 'Approve quickly'], ['☕', 'Morning meeting', 'Share a new idea', 'Give your update']],
    music: [['🎤', 'The crowd is restless', 'Freestyle', 'Play the hit'], ['🎛️', 'Sound check', 'Mix it yourself', 'Leave it to the engineer'], ['🎶', 'Fans want selfies', 'Stop and pose', 'Wave and move on']],
    cooking: [['⭐', 'VIP guests today', 'Show your best work', 'Do the usual'], ['🔥', 'Gas is low', 'Switch to firewood', 'Ask them to wait'], ['🧾', 'Stock count', 'Count it all', 'Estimate it']],
    fitness: [['💪🏾', 'A heavy load to move', 'Push harder', 'Keep it steady'], ['🤕', 'Someone strained', 'Do first aid', 'Send to the clinic'], ['📣', 'Team briefing', 'Lead with energy', 'Follow the plan']],
    craft: [['🧵', 'Rush order', 'Work faster', 'Do it properly'], ['🔧', 'Machine jammed', 'Fix it yourself', 'Call the mechanic'], ['📐', 'A new way to do it', 'Try something bold', 'Stick to the usual']],
    hustle: [['📦', 'Buyer wants credit', 'Give the goods', 'Cash only'], ['🚚', 'Supplier is late', 'Chase them', 'Wait'], ['💬', 'Customer haggling', 'Hold your price', 'Give a discount']]
  };
  function startLiveShift() {
    var c = D.CAREERS[S.job.id], wp = CAREER_PLACE[S.job.id];
    ui.shiftLive = { start: Date.now(), dur: 45000, next: Date.now() + 7000, task: null, done: 0, good: 0, perf: 50, skill: c.skill, title: c.titles[S.job.level], org: c.name };
    if (wp && D.PLACES.some(function (p) { return p.id === wp; })) { ui.venueOpen = wp; ui.venueSlot = null; ui.venueTab = null; }
    render(); clearInterval(ui.shiftTimer); ui.shiftTimer = setInterval(shiftTick, 1000);
  }
  function shiftTick() {
    var L0 = ui.shiftLive; if (!L0) { clearInterval(ui.shiftTimer); return; }
    var now = Date.now();
    if (!L0.task && now >= L0.next && L0.done < 3) { var T0 = SHIFT_TASKS[L0.skill] || SHIFT_TASKS.hustle; L0.task = T0[L0.done % T0.length]; play('ping'); }
    if (now - L0.start >= L0.dur && !L0.task) { endLiveShift(true); return; }
    renderShiftHud();
  }
  function endLiveShift(paid) {
    var L0 = ui.shiftLive; clearInterval(ui.shiftTimer); ui.shiftLive = null; if (!L0) return;
    if (!paid) { ui.toasts.push({ msg: 'You left early: no pay for this shift.', ok: false }); render(); return; }
    run(function () { var r = L.doAction(S, 'work_shift'); if (r && r.ok && r.shift) { r.shift.tasks = L0.done; r.shift.good = L0.good; ui.workCard = r.shift; } else if (r && r.ok) ui.workCard = { earned: 0, perf: 0, title: L0.title, org: L0.org, tasks: L0.done, good: L0.good }; return r; });
  }
  // 'Leave now' throws the shift's pay away, and it sits beside Skip: the first tap arms it for 4 s, a second tap leaves.
  function leaveArmed(L0) { return !!(L0 && L0.leaveAt && Date.now() - L0.leaveAt < 4000); }
  function leaveLabel(L0) { return leaveArmed(L0) ? 'Tap again: leave, no pay' : 'Leave now · no pay'; }
  function shiftHud() {
    var L0 = ui.shiftLive; if (!L0) return '';
    var el = Date.now() - L0.start, pct = Math.min(100, Math.round(el / L0.dur * 100)), left = Math.max(0, Math.ceil((L0.dur - el) / 1000));
    return '<div class="shift-hud" id="shift-hud" role="region" aria-label="Live shift"><div class="sh-h"><b>' + esc(L0.title) + '</b><small>' + esc(L0.org) + '</small></div><span class="sh-bar"><i style="width:' + pct + '%"></i></span>' +
      '<div class="sh-row"><b>' + (left ? 'No pay yet · stay ' + left + 's' : 'Shift done!') + '</b></div><div class="sh-row"><span>⚡ ' + L0.perf + '%</span><span>⭐ ' + (L0.done ? L0.good + '/' + L0.done + ' went well' : 'First task soon') + '</span></div>' +
      '<div class="sh-acts"><button type="button" data-shskip="1">⏩ Skip to the end</button><button type="button" data-shleave="1"' + (leaveArmed(L0) ? ' class="sh-sure"' : '') + '>' + leaveLabel(L0) + '</button></div>' +
      (L0.task ? '<div class="sh-task"><b>' + L0.task[0] + ' ' + esc(L0.task[1]) + '</b><button type="button" data-shtask="0">' + esc(L0.task[2]) + '<small>RISKY · ' + esc((D.SKILLS[L0.skill] || '').toUpperCase()) + '</small></button><button type="button" data-shtask="1">' + esc(L0.task[3]) + '<small>SAFE BET</small></button></div>' : '') + '</div>'; // the task sits below Skip and Leave, so its arrival never moves them under a thumb
  }
  // The live shift ticks every second: swap only the rows that changed (timer, bar, score), so the buttons under a thumb
  // or keyboard focus are never replaced mid-tap. A new task or the end of one changes the row count: then swap it whole.
  function renderShiftHud() {
    var h = document.getElementById('shift-hud'); if (!h) { render(); return; }
    var tmp = document.createElement('div'); tmp.innerHTML = shiftHud(); var n = tmp.firstChild;
    if (!n) { h.remove(); return; }
    if (n.children.length !== h.children.length) {
      // A task arrived or ended: the panel is rebuilt, so put keyboard focus back on the same button.
      var fa = document.activeElement, fk = fa && h.contains(fa) ? ['data-shskip', 'data-shleave', 'data-shtask'].filter(function (k) { return fa.hasAttribute(k); })[0] : null;
      h.replaceWith(n); if (fk) { var nf = n.querySelector('[' + fk + ']'); if (nf) nf.focus(); } return;
    }
    for (var i = n.children.length - 1; i >= 0; i--) { var a = h.children[i], b = n.children[i]; if (a.outerHTML !== b.outerHTML) a.replaceWith(b); }
  }
  function talkBar() {
    if (!online.room || familyOn() || !S || ui.boutique) return '';
    var here = (online.peerList || []).filter(function (p) { return p.d === S.loc && !online.muted[p.by]; });
    if (!here.length) return '';
    var lines = (online.talk || []).slice(-5);
    var last = (online.talk || []).slice(-1)[0], speaking = last && Date.now() - last.at < 12000 ? last : null;
    var vp = ui.venueOpen ? D.PLACES.filter(function (x) { return x.id === ui.venueOpen; })[0] : null, where = vp ? vp.name : D.DISTRICTS[S.loc].name;
    var face = function (b) { return b === 'me' ? (photoImg(online.me) || '🙂') : (photoImg(b) || '🙂'); };
    var voice = '<div class="vv"><div class="vv-h"><b>Venue voice</b><small>📍 ' + esc(where) + ' · ' + (here.length + 1) + ' here · filtered</small></div>' +
      '<div class="vv-stage">' + (ui.listening ? '<span class="vv-ring live">' + face('me') + '</span><b>You</b><small>Listening… speak now</small>' : speaking ? '<span class="vv-label">NOW SPEAKING</span><span class="vv-ring">' + face(speaking.by) + '</span><b>' + esc(speaking.by === 'me' ? 'You' : nameOf(speaking.by)) + '</b><small>“' + esc(speaking.text) + '”</small>' : '<span class="vv-mic">🎙</span><small>Floor\'s open</small>') + '</div>' +
      '<div class="vv-listen"><small>Listening · ' + here.length + '</small><div>' + here.slice(0, 10).map(function (p) { return '<span>' + face(p.by) + '<i>' + esc(nameOf(p.by)) + '</i></span>'; }).join('') + '</div></div>' +
      '<div class="talk-log">' + (lines.length ? lines.map(function (l) { return '<p><b>' + esc(l.by === 'me' ? 'You' : nameOf(l.by)) + ':</b> ' + (l.voice ? '🔊 ' : '') + esc(l.text) + '</p>'; }).join('') : '<p class="muted">Nobody has spoken yet.</p>') + '</div>' +
      '<div class="talk-type"><input id="talk-in" maxlength="140" placeholder="Speak with 🎤 Talk, or type it…"><button type="button" class="btn sm go" data-talksend="1">Send</button></div></div>';
    return '<div class="talk-bar' + (ui.talkOpen ? ' open' : '') + '">' + (ui.talkOpen ? voice : '') +
      '<div class="talk-row"><span class="talk-mic">' + (ui.listening ? '🔴' : '🎙') + '</span><div class="talk-t"><b>' + (ui.listening ? 'Listening…' : 'Floor\'s open') + '</b><small>' + (here.length + 1) + ' here · tap Talk</small></div><button type="button" class="talk-btn" id="talk" data-talk="1">🎤 Talk</button><button type="button" class="talk-peace" data-peace="1" aria-label="Send peace to everyone here">✌️</button><button type="button" class="talk-more" data-talkopen="1" aria-label="Show what people said">' + (ui.talkOpen ? '⌄' : '⌃') + '</button></div></div>';
  }
  // Talk: your own voice. The clip is recorded while the browser writes down what you said; only if those words pass
  // the chat filter does the clip go out (kept in your voice record, the others play it). No transcript, no clip.
  // Talk to one player (Contacts → 🎤): the same filtered voice note, sent as a direct chat to them only.
  // How much a player can accept as one gift, from their presence (null: unknown, an older client).
  function cleanName(n) { var r = CH.clean ? CH.clean(String(n || '')) : null; return r && typeof r === 'object' ? (r.ok && r.text ? r.text : 'A Lagosian') : String(n || 'A Lagosian'); }
  function giftCap() { return L.giftMax(S); } // every life can accept up to ₦1,000,000, the most anyone can send
  function sendTalkTo(to, text, clip) {
    ui.talkTo = null; ui.listening = false;
    if (familyOn()) return;
    var r = CH.clean(String(text || '').slice(0, 140)); if (!text || !r.ok) { if (text) ui.toasts.push({ msg: (r.why || 'Not sent.') + (clip ? ' Your voice note was not sent.' : ''), ok: false }); render(); return; }
    var wt = CH.canSend(online.sentTimes, Date.now(), online.blocked); if (wt) { ui.toasts.push({ msg: wt, ok: false }); render(); return; }
    if (!online.room) { ui.toasts.push({ msg: 'Talk is not open here yet.', ok: false }); render(); return; }
    online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
    var go = function (vat) {
      online.room.emit('chat', Object.assign({ to: to, text: r.text }, vat ? { voice: vat } : {})).then(function () {
        (online.chats[to] = online.chats[to] || []).push({ me: true, text: r.text, at: Date.now(), vat: vat || undefined }); markDuo(to, 'me');
        ui.toasts.push({ msg: '🎤 Sent to ' + handleOf(to) + ': “' + r.text + '”', ok: true }); render();
      }, function () { ui.toasts.push({ msg: 'Talk is not open here yet.', ok: false }); render(); });
    };
    if (clip && online.db && online.me && clip.length < 60000) { var vat = Date.now(); online.db.doc('voice/' + online.me).set({ at: vat, here: S.loc, text: r.text, audio: clip }).then(function () { go(vat); }, function () { go(null); }); }
    else go(null);
  }
  function sendTalk(text, clip) {
    if (ui.talkTo) { sendTalkTo(ui.talkTo, text, clip); return; }
    var r = CH.clean(String(text || '').slice(0, 140)); if (!text || !r.ok) { if (text) ui.toasts.push({ msg: (r.why || 'Not sent.') + (clip ? ' Your voice note was not sent.' : ''), ok: false }); render(); return; }
    var wt = CH.canSend(online.sentTimes, Date.now(), online.blocked); if (wt) { ui.toasts.push({ msg: wt, ok: false }); render(); return; }
    online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
    online.talk = (online.talk || []).concat([{ by: 'me', text: r.text, at: Date.now(), voice: !!clip }]).slice(-20);
    var go = function (vat) { if (online.room) online.room.emit('deck', Object.assign({ here: S.loc, text: r.text }, vat ? { voice: vat } : {})).catch(function () {}); };
    if (clip && online.db && online.me && clip.length < 60000) { var vat = Date.now(); online.db.doc('voice/' + online.me).set({ at: vat, here: S.loc, text: r.text, audio: clip }).then(function () { go(vat); }, function () { go(null); }); }
    else go(null);
    ui.talkOpen = true; render();
  }
  function playVoice(by, vat, text) {
    if (!online.db || !prefs.sound) { if (prefs.sound && prefs.voices !== false) say(text, { queue: true }); return; }
    online.db.doc('voice/' + by).get().then(function (d) { var v = d && d.exists ? d.data() : null;
      if (v && v.at === vat && typeof v.audio === 'string' && /^data:audio\/[a-z0-9.+-]+(;codecs=[a-z0-9.,]+)?;base64,/.test(v.audio)) { try { var a = new Audio(v.audio); a.play().catch(function () { say(text, { queue: true }); }); } catch (e) { say(text, { queue: true }); } }
      else say(text, { queue: true }); }, function () { say(text, { queue: true }); });
  }
  function startTalk(to) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    ui.talkTo = to || null;
    if (to && !SR) { ui.talkTo = null; clearPicks(); ui.chatWith = to; online.unread[to] = 0; ui.tab = 'map'; ui.toasts.push({ msg: 'This browser cannot record talk, so type it instead.', ok: false }); render(); return; }
    if (!to) ui.talkOpen = true;
    if (!SR) { render(); setTimeout(function () { var i = document.getElementById('talk-in'); if (i) i.focus(); }, 30); return; }
    var chunks = [], recorder = null, stream = null, said = null, done = false, refused = false;
    var finish = function () { if (done) return; done = true; ui.listening = false;
      var stopAll = function () { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); };
      if (!said && refused) { stopAll(); talkTyped(to); return; } // the claude.ai frame (or the browser) blocks the microphone: type instead
      if (!said) { stopAll(); ui.talkTo = null; render(); return; }
      if (!recorder || recorder.state === 'inactive') { stopAll(); sendTalk(said, null); return; }
      recorder.onstop = function () { stopAll(); var blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }); if (!blob.size) { sendTalk(said, null); return; } var fr = new FileReader(); fr.onload = function () { sendTalk(said, fr.result); }; fr.onerror = function () { sendTalk(said, null); }; fr.readAsDataURL(blob); };
      try { recorder.stop(); } catch (e) { stopAll(); sendTalk(said, null); } };
    try { var rec = new SR(); rec.lang = 'en-NG'; rec.interimResults = false; rec.maxAlternatives = 1; ui.listening = true; render(); setTimeout(function () { if (ui.listening) { try { rec.stop(); } catch (e) {} finish(); } }, 7000);
      rec.onresult = function (e) { said = e.results[0][0].transcript; finish(); };
      rec.onerror = function (e) { if (e && /not-allowed|service-not-allowed|audio-capture|network/.test(e.error || '')) refused = true; setTimeout(finish, 50); };
      rec.onend = function () { setTimeout(finish, 50); };
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder) navigator.mediaDevices.getUserMedia({ audio: true }).then(function (st) { stream = st; if (done) { st.getTracks().forEach(function (t) { t.stop(); }); return; } try { var mt = MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''; recorder = new MediaRecorder(st, mt ? { mimeType: mt, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 }); recorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); }; recorder.start(); } catch (e) { recorder = null; } }, function () {});
      rec.start(); } catch (e) { ui.listening = false; talkTyped(to); }
  }
  function talkTyped(to) {
    ui.listening = false; ui.toasts.push({ msg: 'The microphone is not available here, so type it instead.', ok: false });
    if (to) { ui.talkTo = null; clearPicks(); ui.chatWith = to; online.unread[to] = 0; ui.tab = 'map'; render(); return; }
    ui.talkOpen = true; ui.talkTo = null; render(); setTimeout(function () { var i = document.getElementById('talk-in'); if (i) i.focus(); }, 30);
  }
  // If a screen fails to draw, go back Home instead of leaving a frozen screen, and say so once.
  // A second failure (Home itself breaks) is thrown, so start() can still set a damaged save aside.
  var rendering = 0;
  function render() {
    if (rendering) return renderNow();
    rendering = 1;
    try { renderNow(); } catch (e) {
      try { console.error('Lasgidi: a screen failed to draw', e); } catch (e2) {}
      if (!S || (ui.tab === 'home' && !ui.app && !ui.place && !ui.sel && !ui.board)) { rendering = 0; throw e; }
      ui.tab = 'home'; ui.app = null; ui.place = null; ui.sel = null; ui.board = null; ui.venueOpen = null;
      ui.toasts.push({ msg: 'That screen hit a problem, so you are back Home. Your game is safe.', ok: false });
      try { renderNow(); } catch (e3) { rendering = 0; throw e3; }
    }
    rendering = 0;
    compactStrip();
    modalFocus(); fillShortCode();
  }
  // Pop-ups (life events, cards, confirmations) are aria-modal. When one opens, focus moves onto its sheet, so a screen
  // reader reads the title and story first and a stray Enter cannot pick an option; Tab then cycles inside the topmost one.
  function topModal() { var m = document.querySelectorAll('[aria-modal="true"]'); for (var i = m.length - 1; i >= 0; i--) if (m[i].getClientRects().length) return m[i]; return null; }
  function modalTabbables(m) { return [].slice.call(m.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (el) { return el.getClientRects().length; }); }
  // The Save box and Sign out copy the short code: make it now, then put it in the box.
  function fillShortCode() {
    if (!document.getElementById('save-code') && !document.getElementById('sign-out')) return;
    prepareShortCode(function (c) { var b = document.getElementById('save-code'); if (b && b.value !== c) b.value = c; });
  }
  function modalFocus() {
    var m = topModal(); if (!m || m.contains(document.activeElement)) return;
    var t = m.querySelector('.sheet') || m; if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');
    try { t.focus({ preventScroll: true }); } catch (e) {}
  }
  // A <div role="button"> (Space cards, feed items) gets no click from the keyboard by itself: Enter and Space act like a tap, as on a real button.
  document.addEventListener('keydown', function (e) {
    var t = e.target; if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !t || !t.getAttribute || t.getAttribute('role') !== 'button' || /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.click(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab' || e.defaultPrevented) return;
    var m = topModal(); if (!m) return;
    var f = modalTabbables(m), a = document.activeElement; if (!f.length) { e.preventDefault(); return; }
    var i = f.indexOf(a);
    if (i < 0) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    else if (e.shiftKey && i === 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  });
  // Small phones: once the player scrolls down, the pinned header shrinks to one line (name, clock, cash and bank), so it
  // no longer covers a third of the screen. The space it gives up stays as margin under it, out of sight above the
  // content, so nothing on screen jumps. Back at the top, the full header returns.
  // Full-screen places (venue, room, cruise, airport, street, ride) are added straight onto <body>. The page marks which
  // one is open with a class on <html> (on-venue-view…), so the styles that move the toasts and show the 📱 Phone button
  // there also work on phones whose browsers lack :has() (iOS before 15.4).
  (function () {
    var VIEWS = ['venue-view', 'room-view', 'cruise-view', 'airport-view', 'street-view', 'ride-view'];
    function sync() { var de = document.documentElement; for (var i = 0; i < VIEWS.length; i++) { var on = !!document.getElementById(VIEWS[i]); if (de.classList.contains('on-' + VIEWS[i]) !== on) de.classList.toggle('on-' + VIEWS[i], on); } }
    try { new MutationObserver(sync).observe(document.body, { childList: true }); } catch (e) {}
    sync();
  })();
  var stripMQ = null;
  function compactStrip() {
    try {
      var st = document.querySelector('.strip'), de = document.documentElement; if (!st) return;
      if (!stripMQ && window.matchMedia) stripMQ = window.matchMedia('(max-width: 600px) and (max-height: 900px) and (orientation: portrait)');
      var y = window.scrollY || 0, on = !!(stripMQ && stripMQ.matches) && (de.classList.contains('strip-compact') ? y > 40 : y > 160);
      if (!on) { de.classList.remove('strip-compact'); st.style.marginBottom = ''; return; }
      if (de.classList.contains('strip-compact') && st.style.marginBottom) return;
      de.classList.remove('strip-compact'); var h0 = st.offsetHeight; de.classList.add('strip-compact'); var h1 = st.offsetHeight;
      st.style.marginBottom = (6 + Math.max(0, h0 - h1)) + 'px';
    } catch (e) {}
  }
  var stripTick = 0;
  window.addEventListener('scroll', function () { if (stripTick) return; stripTick = requestAnimationFrame(function () { stripTick = 0; compactStrip(); }); }, { passive: true });
  function renderNow() {
    if (typeof armBack === 'function') try { armBack(); } catch (e) {}
    // Live updates re-render at any moment, so keep what the viewer is typing.
    var kept = {};
    Array.prototype.forEach.call(app.querySelectorAll('input[id], textarea[id]:not([readonly])'), function (el) {
      if (el.type === 'file' || el.type === 'checkbox') return; // browsers forbid setting a file input; checkboxes render from state
      if (el.type === 'radio') { if (el.checked) kept[el.id] = true; } else kept[el.id] = el.value;
    });
    var focusId = document.activeElement && document.activeElement.id;
    if (!S) { app.innerHTML = '<main class="intro-main">' + introView() + '</main>'; bindIntro(); } // <main>: the welcome screen is the page's main content for screen readers
    else {
      app.innerHTML = strip() + '<main class="wrap">' + genBar() + needsView() + board() + '</main>' + weeklyEndBar() + talkBar() + shiftHud() + '<div class="fab-dock"><button type="button" class="fab-btn" id="fab-phone" data-phoneopen="1" aria-label="Open your phone">📱 Phone</button></div>' + modal() + '<div class="toasts" id="toasts"></div>';
      renderToasts();
    }
    Object.keys(kept).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'radio') el.checked = true; else el.value = kept[id];
    });
    mountPlayground();
    mountVisit();
    mountCruise();
    mountAirport();
    drawStory();
    try { weatherAmbience(prefs.sound && S && !document.hidden && ui.tab === 'map' && !ui.venueOpen && !ui.cruiseOpen && !ui.roomOpen && !ui.airportOpen ? L.weatherNow(S) : null); } catch (e) {}
    mountRoom();
    mountVenue();
    mountHalls();
    drawHudAvatar();
    mountWelcome();
    mountHuntFound();
    mountBoards();
    mountInterior();
    try { applyFolds(); } catch (e) {}
    drawAvatar();
    syncResidence();
    if (focusId) { var f = document.getElementById(focusId); if (f) f.focus(); }
    translateDom(app);
    syncPresence();
    syncMusic();
  }

  /* ---------- Lagos online: shared hall of fame and live presence ----------
   * Both light up only inside claude.ai; the game is complete without them.
   * No chat and no free text travel between players: presence carries a
   * district key, the board carries numbers. */
  var online = { verified: {}, govrun: [], govvote: [], govparty: [], govprimary: [], govcab: [], govconfirm: [], photos: {}, photoOff: {}, chats: {}, unread: {}, sentTimes: [], muted: (function () { try { return JSON.parse(localStorage.getItem('lasgidi.muted.v1') || '{}') || {}; } catch (e) { return {}; } })(), photoreview: [], myPhotoReview: null, votes: [], sea: [], seaimg: {}, seareview: [], mySeaReview: null, ads: [], sponsored: [], db: null, user: null, room: null, me: null, fame: [], hidden: 0, unverified: 0, names: {}, peers: {}, others: 0, canWrite: null, sentLoc: null, status: '', checked: {}, adimg: [], adpaid: {}, adreview: [], myReview: null, canEdit: false, picStatus: '', peerList: [], homes: {}, giftsIn: [], waved: {}, sentHome: '' };

  // Each player's row is a small summary at fame/<id>; the replay log lives
  // beside it at fame/<id>/proof/log. Load every summary (no ordering: a
  // stored score is never trusted, so it cannot choose who gets loaded),
  // rank by the rebuilt score, then fetch and replay proofs from the top
  // down until the board has 10 verified lives.
  var rawFame = [], verifying = false;
  var BOARD = 10, MAX_PROOFS = 25;

  function verdictKey(id, raw) { return id + ':' + raw.seal + ':' + raw.lines; }

  function rankFame() {
    var cands = [], hidden = 0, failed = 0;
    rawFame.forEach(function (d) {
      var e = L.checkFame(d.raw);
      if (!e || typeof d.raw.seal !== 'string') { hidden++; return; }
      cands.push({ id: d.id, raw: d.raw, e: e, key: verdictKey(d.id, d.raw) });
    });
    cands.sort(function (a, b) { return b.e.score - a.e.score; });
    var rows = [], pending = 0;
    cands.forEach(function (c) {
      var v = online.checked[c.key];
      if (v === 'ok' && online.verified[c.key]) rows.push(Object.assign({}, online.verified[c.key], { id: c.id })); // the replayed entry, never the doc's own fields
      else if (v === 'bad') failed++;
      else pending++;
    });
    online.fameAll = rows; online.fame = rows.slice(0, BOARD); online.hidden = hidden; online.unverified = failed;
    online.pending = rows.length >= BOARD ? 0 : pending;
    if (online.user && online.fame.length) {
      online.user.profiles(rows.map(function (r) { return r.id; })).then(function (ps) { online.names = ps; scheduleRender(); });
    }
    scheduleRender();
    if (!verifying && rows.length < BOARD) verifyNext(cands);
  }

  function verifyNext(cands) {
    var next = null, fetched = Object.keys(online.checked).filter(function (k) { return k.indexOf('w:') !== 0; }).length;
    for (var i = 0; i < cands.length; i++) if (!online.checked[cands[i].key]) { next = cands[i]; break; }
    if (!next || fetched >= MAX_PROOFS) { online.pending = 0; scheduleRender(); return; }
    verifying = true;
    online.db.doc('fame/' + next.id + '/proof/log').get().then(function (snap) {
      var proof = snap.exists ? snap.data() : null;
      var v = proof && proof.seal === next.raw.seal ? L.verifyFame(Object.assign({}, next.raw, { replay: proof.replay })) : null;
      online.checked[next.key] = v && v.ok && v.entry ? 'ok' : 'bad'; if (v && v.ok && v.entry) { var en0 = Object.assign({}, v.entry); delete en0.replay; online.verified[next.key] = en0; }
    }, function () { online.checked[next.key] = 'bad'; }).then(null, function () { online.checked[next.key] = 'bad'; }).then(function () {
      verifying = false;
      setTimeout(rankFame, 0);
    });
  }

  // Picture-ad review: a player's own submission, and (for editors) the queue.
  var myReviewOn = false, reviewsOn = false;
  function subscribeMyReview() {
    if (myReviewOn || !online.me) return;
    window.claude.use('db').then(function (db) {
      if (!db || myReviewOn) return; myReviewOn = true;
      try { db.doc('adreview/' + online.me).onSnapshot(function (d) { online.myReview = d && d.exists ? d.data() : null; scheduleRender(); }, function () { online.myReview = null; }); } catch (e) { online.myReview = null; }
      try { db.doc('seareview/' + online.me).onSnapshot(function (d) { online.mySeaReview = d && d.exists ? d.data() : null; scheduleRender(); }, function () { online.mySeaReview = null; }); } catch (e) { online.mySeaReview = null; }
      try { db.doc('sponsorreq/' + online.me).onSnapshot(function (d) { online.mySponsorReq = d && d.exists ? d.data() : null; scheduleRender(); }, function () { online.mySponsorReq = null; }); } catch (e) { online.mySponsorReq = null; }
      // Your own photo stays live, so an approval shows at once (other players' photos are fetched on demand on the website).
      if (lazyPhotos()) try { photoAsked[online.me] = 1; db.doc('photo/' + online.me).onSnapshot(function (d) { var v = d && d.exists ? d.data() : null; if (v && okImg(v.img)) online.photos[online.me] = v.img; else delete online.photos[online.me]; scheduleRender(); }, function () {}); } catch (e) {}
      try { db.doc('photoreview/' + online.me).onSnapshot(function (d) { online.myPhotoReview = d && d.exists ? d.data() : null; scheduleRender(); }, function () { online.myPhotoReview = null; }); } catch (e) { online.myPhotoReview = null; }
    });
  }
  var reportsOn = false;
  function subscribeReports() {
    if (reportsOn) return;
    window.claude.use('db').then(function (db) {
      if (!db || reportsOn) return; reportsOn = true;
      try { db.collection('reports').limit(200).onSnapshot(function (snap) {
        online.reports = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }).filter(function (r) { return r.raw && typeof r.raw.who === 'string' && typeof r.raw.at === 'number'; }).sort(function (a, b) { return b.raw.at - a.raw.at; });
        var ids = online.reports.map(function (r) { return r.id; }).concat(online.reports.map(function (r) { return r.raw.who; }));
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
        scheduleRender();
      }, function () { online.reports = []; }); } catch (e) { online.reports = []; }
    });
  }
  function subscribeReviews() {
    if (reviewsOn) return;
    window.claude.use('db').then(function (db) {
      if (!db || reviewsOn) return; reviewsOn = true;
      try { db.collection('adreview').limit(100).onSnapshot(function (snap) {
        online.adreview = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }).filter(function (r) { return r.raw && !r.raw.status; });
        var ids = online.adreview.map(function (r) { return r.id; });
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
        scheduleRender();
      }, function () { online.adreview = []; }); } catch (e) { online.adreview = []; }
      try { db.collection('sponsorreq').limit(100).onSnapshot(function (snap) { online.sponsorreq = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }).filter(function (r) { return r.raw && !r.raw.status && cleanSponsor(r.raw); }); var ids = online.sponsorreq.map(function (r) { return r.id; }); if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); }); scheduleRender(); }, function () { online.sponsorreq = []; }); } catch (e) { online.sponsorreq = []; }
      try { db.collection('seareview').limit(100).onSnapshot(function (snap) {
        online.seareview = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }).filter(function (r) { return r.raw && !r.raw.status; });
        scheduleRender();
      }, function () { online.seareview = []; }); } catch (e) { online.seareview = []; }
      try { db.collection('photoreview').limit(100).onSnapshot(function (snap) {
        online.photoreview = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }).filter(function (r) { return r.raw && !r.raw.status && okImg(r.raw.img); });
        var ids = online.photoreview.map(function (r) { return r.id; });
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
        scheduleRender();
      }, function () { online.photoreview = []; }); } catch (e) { online.photoreview = []; }
    });
  }

  function initOnline() {
    if (!window.claude || typeof window.claude.use !== 'function') return;
    window.claude.use('user').then(function (u) {
      if (!u) return;
      online.user = u;
      u.id().then(function (id) { online.me = id; scheduleRender(); subscribeMyReview(); if (typeof u.setName === 'function' && S && S.name) u.setName(cleanName(S.name)); });
      // The owner's dashboard: the claude.ai owner of this game, or on the website an admin.
      if (typeof u.isOwner === 'function' && window.claude.online !== 'supabase') u.isOwner().then(function (o) { online.isOwner = o === true; scheduleRender(); if (o === true) subscribeReports(); }, function () {});
      // On the website, the owner is whoever is listed in public.admins (see docs/HOSTING.md).
      if (typeof u.canEdit === 'function') u.canEdit().then(function (c) { online.canEdit = !!c; if (window.claude.online === 'supabase') online.isOwner = !!c; scheduleRender(); if (c) { subscribeReviews(); subscribeReports(); } }, function () {});
      u.can('data.write').then(function (c) { online.canWrite = c; scheduleRender(); });
    });
    window.claude.use('db').then(function (db) {
      if (!db) return;
      online.db = db;
      db.collection('fame').limit(500).onSnapshot(function (snap) {
        rawFame = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; });
        rankFame();
      }, function () { online.db = null; scheduleRender(); });
    });
    window.claude.use('db').then(function (db) {
      if (!db) return;
      db.collection('ads').limit(500).onSnapshot(function (snap) {
        online.ads = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; });
        setTimeout(maybeRenewAd, 0);
        var ids = online.ads.map(function (a) { return a.id; });
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
        scheduleRender();
      }, function () { online.ads = []; });
      db.collection('sponsored').limit(50).onSnapshot(function (snap) {
        online.sponsored = snap.docs.map(function (d) { return d.data(); });
        scheduleRender();
      }, function () { online.sponsored = []; });
    });
    window.claude.use('db').then(function (db) { if (db) subscribeWeekly(); });
    window.claude.use('db').then(function (db) {
      if (!db) return;
      try { db.collection('adimg').limit(200).onSnapshot(function (snap) {
        online.adimg = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }); scheduleRender();
      }, function () { online.adimg = []; });
      db.collection('adpaid').limit(500).onSnapshot(function (snap) {
        var m = {}; snap.docs.forEach(function (d) { m[d.id] = d.data(); }); online.adpaid = m; scheduleRender();
      }, function () { online.adpaid = {}; }); } catch (e) { online.adimg = []; online.adpaid = {}; }
      subscribeMyReview(); if (online.canEdit) subscribeReviews();
      try {
        db.collection('sea').limit(500).onSnapshot(function (snap) {
          online.sea = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; });
          var ids = online.sea.map(function (d) { return d.id; }).filter(function (i) { return !online.names[i]; });
          if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
          scheduleRender();
        }, function () { online.sea = []; });
        db.collection('govrun').limit(500).onSnapshot(function (snap) {
          online.govrun = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; });
          var ids = online.govrun.map(function (d) { return d.id; }).filter(function (i) { return !online.names[i]; });
          if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
          scheduleRender();
        }, function () { online.govrun = []; });
        ['govparty', 'govprimary', 'govcab', 'govconfirm'].forEach(function (c) {
          db.collection(c).limit(1000).onSnapshot(function (snap) {
            online[c] = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; });
            var ids = online[c].map(function (d) { return d.id; }).filter(function (i) { return !online.names[i]; });
            if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
            scheduleRender();
          }, function () { online[c] = []; });
        });
        db.collection('govvote').limit(1000).onSnapshot(function (snap) { online.govvote = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }); scheduleRender(); }, function () { online.govvote = []; });
        db.collection('votes').limit(1000).onSnapshot(function (snap) { online.votes = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }); scheduleRender(); }, function () { online.votes = []; });
        db.collection('clubradio').limit(300).onSnapshot(function (snap) { online.radio = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }); scheduleRender(); }, function () { online.radio = []; });
        db.collection('seaimg').limit(500).onSnapshot(function (snap) { var m = {}; snap.docs.forEach(function (d) { m[d.id] = d.data(); }); online.seaimg = m; scheduleRender(); }, function () { online.seaimg = {}; });
        // Profile photos: only editor-approved pictures are stored here; a player can switch theirs off.
        // On the website, photos (up to ~120 KB each) are fetched one by one when a face is shown (see photoOf), not all at start.
        if (lazyPhotos()) online.photoLazy = true;
        else db.collection('photo').limit(500).onSnapshot(function (snap) { var m = {}; snap.docs.forEach(function (d) { var v = d.data(); if (v && okImg(v.img)) m[d.id] = v.img; }); online.photos = m; scheduleRender(); }, function () { online.photos = {}; });
        db.collection('photooff').limit(500).onSnapshot(function (snap) { var m = {}; snap.docs.forEach(function (d) { var v = d.data(); m[d.id] = !!(v && v.off); }); online.photoOff = m; scheduleRender(); }, function () { online.photoOff = {}; });
      } catch (e) { online.sea = []; online.seaimg = {}; }
      try {
        db.collection('homes').limit(300).onSnapshot(function (snap) { var m = {}; snap.docs.forEach(function (d) { m[d.id] = d.data(); }); online.homes = m; var ids = Object.keys(m).filter(function (k) { var v = m[k]; return v && Array.isArray(v.biz) && v.biz.length && !online.names[k]; }).slice(0, 100); if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); }).catch(function () {}); scheduleRender(); }, function () { online.homes = {}; });
        db.collection('gifts').limit(300).onSnapshot(function (snap) {
          online.giftsIn = snap.docs.map(function (d) { return { from: d.id, raw: d.data() }; }).filter(function (g) { return g.raw && g.raw.to === online.me && own(D.GIFTS, g.raw.gift) && typeof g.raw.at === 'number'; });
          var ids = online.giftsIn.map(function (g) { return g.from; });
          if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
          scheduleRender();
        }, function () { online.giftsIn = []; });
      } catch (e) {}
    });
    window.claude.use('db').then(function (db) {
      if (!db) return;
      db.collection('huntfin').limit(500).onSnapshot(function (snap) { online.huntfin = snap.docs.map(function (d) { var r = d.data() || {}; return { id: d.id, hunt: typeof r.hunt === 'string' ? r.hunt : '', week: typeof r.week === 'number' ? r.week : -1, at: typeof r.at === 'number' ? r.at : 0, tw: r.tw && typeof r.tw === 'object' ? r.tw : null }; });
        // Rules 67: each player's row also carries their best daily-twist run ({ day, tw, sc, at }), so today's board needs no new collection.
        online.daily = online.huntfin.map(function (h) { var r = h.tw; return r ? { id: h.id, day: typeof r.day === 'string' ? r.day.slice(0, 10) : '', tw: typeof r.tw === 'string' ? r.tw.slice(0, 12) : '', sc: typeof r.sc === 'number' && r.sc >= 0 && r.sc <= 12000 ? Math.floor(r.sc) : -1, at: typeof r.at === 'number' ? r.at : 0 } : null; }).filter(function (r) { return r && r.sc >= 0 && r.day; });
        var twIds = online.daily.map(function (r) { return r.id; }).filter(function (i) { return !online.names[i]; });
        if (online.user && twIds.length) online.user.profiles(twIds).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); }).catch(function () {}); scheduleRender(); }, function () { online.huntfin = []; });
      db.collection('residents').limit(500).onSnapshot(function (snap) {
        online.residents = snap.docs.map(function (d) { var r = d.data(), v = r && r.visits; return { id: d.id, home: r && typeof r.home === 'string' ? r.home : null, links: cleanLinks(r && r.links), visits: v && typeof v.total === 'number' ? { total: Math.max(0, Math.min(1e6, v.total | 0)), day: typeof v.day === 'string' ? v.day : '', today: Math.max(0, Math.min(1e4, v.today | 0)) } : null }; }); online.statsAt = Date.now();
        online.bgDocs = snap.docs.map(function (d) { var r = d.data(); return { id: d.id, raw: r && r.bg && typeof r.bg === 'object' ? r.bg : null }; }).filter(function (d) { return d.raw; }); if (online.me && !online.bgMine) { var mine0 = online.bgDocs.filter(function (d) { return d.id === online.me; })[0]; if (mine0) online.bgMine = mine0.raw; } bgRefresh();
        var ids = online.residents.map(function (r) { return r.id; });
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
        scheduleRender();
      }, function () { online.residents = []; });
      try { db.collection('sponsorjob').limit(100).onSnapshot(function (snap) { online.sponsorjob = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }); scheduleRender(); }, function () { online.sponsorjob = []; }); } catch (e) { online.sponsorjob = []; }
      try { db.collection('ajocircle').limit(500).onSnapshot(function (snap) {
        online.ajoc = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; }); var ids = online.ajoc.map(function (r) { return r.id; }).filter(function (i) { return !online.names[i]; });
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); }).catch(function () {});
        syncCircle(); scheduleRender();
      }, function () { online.ajoc = []; }); } catch (e) { online.ajoc = []; }
      db.collection('cvs').limit(500).onSnapshot(function (snap) {
        var m = {}; snap.docs.forEach(function (d) { m[d.id] = d.data(); }); online.cvs = m; scheduleRender();
      }, function () { online.cvs = {}; });
      db.collection('plots').limit(500).onSnapshot(function (snap) {
        online.plots = snap.docs.map(function (d) { var r = d.data(); return { id: d.id, plot: r && typeof r.plot === 'number' ? r.plot | 0 : -1, at: r && typeof r.at === 'number' ? r.at : 0 }; });
        scheduleRender();
      }, function () { online.plots = []; });
    });
    window.claude.use('room').then(function (room) {
      if (!room) return;
      online.room = room;
      room.onPeers(function (ch) {
        var counts = {}, others = 0;
        ch.peers.forEach(function (p) {
          if (p.isMe || p.kind !== 'viewer') return;
          var d = p.presence && p.presence.d;
          if (!own(D.DISTRICTS, d)) return;
          counts[d] = (counts[d] || 0) + 1; others++;
        });
        online.peers = counts; online.others = others;
        var seen = {};
        online.peerList = ch.peers.filter(function (p) { return !p.isMe && p.kind === 'viewer' && p.by && p.presence && own(D.DISTRICTS, p.presence.d); })
          .filter(function (p) { if (seen[p.by]) return false; seen[p.by] = true; return true; }).map(function (p) { return { by: p.by, d: p.presence.d, look: cleanLook(p.presence.look), party: cleanParty(p.presence.party), at: typeof p.presence.at === 'string' && p.presence.at.length < 80 ? p.presence.at : null, act: typeof p.presence.a === 'string' && Object.prototype.hasOwnProperty.call(ACTIVITIES, p.presence.a) ? p.presence.a : null , biz: cleanBiz(p.presence.biz), lv: typeof p.presence.lv === 'number' && p.presence.lv >= 1 && p.presence.lv < 100 ? Math.floor(p.presence.lv) : null, st: typeof p.presence.st === 'number' && p.presence.st >= 0 && p.presence.st < 10000 ? Math.floor(p.presence.st) : 0, hk: typeof p.presence.hk === 'string' && /^[a-z0-9_]{1,30}:[0-9]$/.test(p.presence.hk) ? p.presence.hk : null }; });
        // Spaces: a player hosting one puts {id, t} in their presence; listeners put the id in sin.
        var spaces = {}, seenSp = {};
        ch.peers.forEach(function (p) { if (p.isMe || p.kind !== 'viewer' || !p.by || seenSp[p.by] || online.muted[p.by]) return; seenSp[p.by] = 1; var sp = p.presence && p.presence.sp; if (!sp || typeof sp.id !== 'string' || !/^[a-z0-9]{8}$/.test(sp.id) || typeof sp.t !== 'string') return; var tc = CH.clean(sp.t.slice(0, 60)); if (!tc.ok) return; spaces[sp.id] = { id: sp.id, t: tc.text, host: p.by, d: own(D.DISTRICTS, p.presence.d) ? p.presence.d : null, at: typeof sp.at === 'number' ? sp.at : 0, who: [] }; });
        ch.peers.forEach(function (p) { var si = p.presence && p.presence.sin; if (!p.isMe && p.by && typeof si === 'string' && spaces[si] && spaces[si].who.indexOf(p.by) < 0) spaces[si].who.push(p.by); });
        online.spaces = Object.keys(spaces).map(function (k) { return spaces[k]; });
        var qid = qnNow().id, qseen = {}; online.qnHere = ch.peers.filter(function (p) { return !p.isMe && p.kind === 'viewer' && p.by && p.presence && p.presence.qn === qid && !online.muted[p.by] && !qseen[p.by] && (qseen[p.by] = 1); }).map(function (p) { return p.by; });
        online.myListeners = ui.mySpace ? ch.peers.filter(function (p) { return !p.isMe && p.by && p.presence && p.presence.sin === ui.mySpace.id; }).map(function (p) { return p.by; }).filter(function (b, i, a) { return a.indexOf(b) === i; }) : [];
        if (ui.inSpace && !(ui.mySpace && ui.mySpace.id === ui.inSpace) && !spaces[ui.inSpace]) { ui.inSpace = null; ui.toasts.push({ msg: 'That Space has ended.', ok: true }); }
        var ids = online.peerList.map(function (p) { return p.by; });
        if (online.user && ids.length) online.user.profiles(ids).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
        scheduleRender();
      }, function () { online.room = null; online.peers = {}; online.others = 0; online.peerList = []; scheduleRender(); });
      try {
        room.on('wave', function (msg) {
          if (!msg || !msg.by || !msg.data || msg.data.to !== online.me) return;
          if (msg.data.duel) { duelMsg(msg.by, msg.data.duel); return; } // rules 66: a live challenge
          var nm = (online.names[msg.by] && online.names[msg.by].name) || 'A Lagosian';
          if (msg.data.invite || (msg.data.money && typeof msg.data.ref === 'string')) {
            var lg2 = online.chats[msg.by] = online.chats[msg.by] || [];
            if (msg.data.invite) { lg2.push({ sys: 'invited', at: Date.now() }); ui.toasts.push({ msg: '🏠 ' + nm + ' invited you over. Open your chat with them to visit.', ok: true }); }
            else { var amt = Math.round(+msg.data.money); if (amt >= 100 && amt <= 1000000 && /^[a-z0-9]{6,16}$/.test(msg.data.ref) && !lg2.some(function (m) { return m.ref === msg.data.ref; })) { lg2.push({ sys: 'money', amt: amt, ref: msg.data.ref, at: Date.now() }); ui.toasts.push({ msg: '💸 ' + nm + ' sent you ' + N(amt) + '. Open your chat to accept.', ok: true }); play('bankIn'); } }
            markDuo(msg.by, 'them'); if (ui.chatWith !== msg.by) online.unread[msg.by] = (online.unread[msg.by] || 0) + 1; scheduleRender(); return;
          }
          var KN = { hello: '👋 ' + nm + ' said hello.', gist: '🗣️ ' + nm + ' wants to gist with you.', joke: '😂 ' + nm + ' cracked a joke at you.', shade: '😏 ' + nm + ' threw shade at you!' };
          ui.toasts.push({ msg: msg.data.bell ? '🔔 ' + nm + ' rang your bell. They are at your party!' : typeof msg.data.kind === 'string' && KN[msg.data.kind] ? KN[msg.data.kind] : '👋 ' + nm + ' waved at you.', ok: true }); scheduleRender();
        });
        room.on('deck', function (msg) {
          if (msg && msg.by && msg.data && typeof msg.data.qn === 'string') { qnMsg(msg.by, msg.data); return; } // Quiz Night scores (no text)
          if (familyOn()) return; // Family mode: no player chat
          if (msg && msg.data && typeof msg.data.venue === 'string') { // a walk-in scene's chat: only from players in that place's district
            var vp = D.PLACES.filter(function (p) { return p.id === msg.data.venue; })[0];
            if (!vp || msg.by === online.me || online.muted[msg.by] || !(online.peerList || []).some(function (p) { return p.by === msg.by && p.d === vp.district; })) return;
            var vr = CH.clean(msg.data.text); if (!vr.ok) return;
            online.venueChat = (online.venueChat || []).concat([{ venue: vp.id, by: msg.by, text: vr.text, at: Date.now() }]).slice(-40);
            if (ui.venueOpen === vp.id) { mountVenue(); setTimeout(mountVenue, 7200); } return;
          }
          if (msg && msg.data && typeof msg.data.here === 'string') { // Talk: someone in your district spoke (read aloud when sound is on)
            if (!S || msg.data.here !== S.loc || msg.by === online.me || online.muted[msg.by] || !(online.peerList || []).some(function (p) { return p.by === msg.by && p.d === S.loc; })) return;
            if (msg.data.peace) { ui.toasts.push({ msg: '✌️ ' + nameOf(msg.by) + ' sends peace to everyone here.', ok: true }); scheduleRender(); return; }
            var tr = CH.clean(String(msg.data.text || '').slice(0, 140)); if (!tr.ok) return;
            online.talk = (online.talk || []).concat([{ by: msg.by, text: tr.text, at: Date.now(), voice: typeof msg.data.voice === 'number' }]).slice(-20);
            ui.toasts.push({ msg: '🎙 ' + nameOf(msg.by) + ': ' + tr.text, ok: true }); if (typeof msg.data.voice === 'number') playVoice(msg.by, msg.data.voice, tr.text); else if (prefs.sound && prefs.voices !== false) say(tr.text, { queue: true });
            scheduleRender(); return;
          }
          if (msg && msg.data && typeof msg.data.space === 'string') { // a Space's chat: only from people in that Space, only if you are in it too
            var sid = msg.data.space, spc = spaceById(sid);
            if (!spc || ui.inSpace !== sid || msg.by === online.me || online.muted[msg.by] || !(spc.host === msg.by || spc.who.indexOf(msg.by) >= 0)) return;
            var sr = CH.clean(msg.data.text); if (!sr.ok) return;
            online.spaceChat = (online.spaceChat || []).concat([{ space: sid, by: msg.by, text: sr.text, at: Date.now() }]).slice(-40);
            scheduleRender(); return;
          }
          if (msg && msg.data && typeof msg.data.room === 'string') { // a live room's chat: only from people in that same room
            var rid = msg.data.room;
            if (!D.ROOMS[rid] || msg.by === online.me || online.muted[msg.by] || !S || !S.room || !L.roomIn(S, rid) || !roomPeers(rid).some(function (p) { return p.by === msg.by; })) return;
            var rr = CH.clean(msg.data.text); if (!rr.ok) return;
            online.roomChat = (online.roomChat || []).concat([{ room: rid, by: msg.by, text: rr.text, at: Date.now() }]).slice(-30);
            mountRoom(); setTimeout(mountRoom, 7200); return;
          }
          if (!msg || !msg.by || !msg.data || msg.by === online.me || online.muted[msg.by] || !S || !S.cruise || !L.cruiseAboard(S)) return;
          if (!deckPeers().some(function (p) { return p.by === msg.by; })) return; // only people actually on deck
          var r = CH.clean(msg.data.text); if (!r.ok) return;
          online.deck = (online.deck || []).concat([{ by: msg.by, text: r.text, at: Date.now() }]).slice(-20);
          mountCruise(); setTimeout(mountCruise, 7200);
        });
        room.on('chat', function (msg) {
          if (familyOn() || !msg || !msg.by || !msg.data || msg.data.to !== online.me || online.muted[msg.by] || msg.by === online.me) return;
          if (prefs.dm === 'circle' && !inCircle(msg.by)) return; // Settings → Who can message me: only baes and family
          var r = CH.clean(msg.data.text); if (!r.ok) return; // the sender's filter is not trusted
          var log0 = online.chats[msg.by] = online.chats[msg.by] || [];
          if (log0.filter(function (m) { return !m.me && Date.now() - m.at < 60000; }).length >= 15) return;
          var vat = typeof msg.data.voice === 'number' ? msg.data.voice : 0;
          log0.push({ me: false, text: r.text, at: Date.now(), vat: vat || undefined }); if (log0.length > 60) log0.shift(); markDuo(msg.by, 'them');
          if (vat) playVoice(msg.by, vat, r.text); else play('ping');
          if (ui.chatWith !== msg.by) { online.unread[msg.by] = (online.unread[msg.by] || 0) + 1; ui.toasts.push({ msg: (vat ? '🎤 ' : '💬 ') + handleOf(msg.by) + ': ' + r.text, ok: true }); }
          scheduleRender();
        });
      } catch (e) {}
      syncPresence();
    });
  }

  var renderTimer = null;
  // Update a live element to match new HTML in place: text and attributes change, nodes stay. Used by screens that tick
  // every second (the quiz clock, the Quiz Night lobby), so a button under a thumb is not replaced mid-tap.
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeType !== 1) { if (!a.isEqualNode(b)) a.replaceWith(b); return; }
    var i, at;
    for (i = a.attributes.length - 1; i >= 0; i--) { at = a.attributes[i].name; if (!b.hasAttribute(at)) a.removeAttribute(at); }
    for (i = 0; i < b.attributes.length; i++) { at = b.attributes[i]; if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value); }
    if (a.nodeName === 'BUTTON' || a.nodeName === 'INPUT') a.disabled = b.hasAttribute('disabled');
    var ac = a.childNodes, bc = Array.prototype.slice.call(b.childNodes);
    if (ac.length !== bc.length) { while (a.firstChild) a.removeChild(a.firstChild); bc.forEach(function (n) { a.appendChild(n); }); return; }
    for (i = 0; i < bc.length; i++) morph(ac[i], bc[i]);
  }
  function morphHTML(el, html) { var t = document.createElement(el.nodeName === 'OL' || el.nodeName === 'UL' ? 'div' : el.nodeName); t.innerHTML = html; var w = el.cloneNode(false); while (t.firstChild) w.appendChild(t.firstChild); morph(el, w); }
  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () { renderTimer = null; render(); }, 400);
  }

  // Your shops as [business, district, level], shared in your presence and your home snapshot (homes/{you}, written only by you).
  function myBiz() { return (S.businesses || []).filter(function (b) { return b.site; }).slice(0, 12).map(function (b) { return [b.id, b.site, Math.max(1, Math.min(3, b.level | 0 || 1))]; }); }
  // Other players' shops: only known businesses in real business districts, at most 12, with a level of 1 to 3.
  function cleanBiz(v) { return Array.isArray(v) ? v.slice(0, 12).filter(function (x) { return Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string' && own(D.BUSINESSES, x[0]) && own(D.BUSINESS_SITES, x[1]); }).map(function (x) { return [x[0], x[1], x[2] === 2 || x[2] === 3 ? x[2] : 1]; }) : []; }
  function bizName(id, lv) { var g = own(D.BUSINESS_GROWTH, id) ? D.BUSINESS_GROWTH[id] : null; return (g && g.names && g.names[(lv || 1) - 1]) || D.BUSINESSES[id].name; }
  // Shops you can walk into: your own (myshop_<index>) and another player's (pshop, from their checked shop list). UI only: no engine change.
  var SHOP_GROUP = { buka: 'food', smallchops: 'food', catering: 'food', pos: 'kiosk', recharge: 'kiosk', phonefix: 'kiosk', reseller: 'kiosk', barber: 'salon', salon: 'salon', laundry: 'salon', stall: 'shop', import: 'shop', school: 'shop', carwash: 'yard', carrental: 'yard', haulage: 'yard', danfo: 'yard', okada: 'yard', delivery: 'yard', construction: 'yard', nightclub: 'big', tech: 'big', oilgas: 'big', event: 'big', shortlet: 'big' };
  function shopPlace(id) {
    var m = /^myshop_(\d{1,2})$/.exec(id || ''), b, bid, lv, d, owner = '';
    if (m && S) { b = (S.businesses || [])[+m[1]]; if (!b || !b.site || !own(D.BUSINESSES, b.id) || !own(D.DISTRICTS, b.site)) return null; bid = b.id; lv = b.level || 1; d = b.site; }
    else if (id === 'pshop' && ui.pshop) { bid = ui.pshop.id; lv = ui.pshop.lv; d = ui.pshop.d; owner = handleOf(ui.pshop.by); if (!own(D.BUSINESSES, bid) || !own(D.DISTRICTS, d)) return null; }
    else return null;
    var g = own(D.BUSINESS_GROWTH, bid) ? D.BUSINESS_GROWTH[bid] : null;
    return { id: id, icon: (g && g.icon) || '🏪', name: bizName(bid, lv) + (owner ? ' · ' + owner : ' (yours)'), type: 'services', glyph: 'basket', district: d, x: 0, y: 0, acts: [], civic: 'shop', inside: 'shop', text: '', shop: { group: SHOP_GROUP[bid] || 'shop', level: lv, owner: owner, idx: m ? +m[1] : -1, biz: bid } };
  }
  function placeById(id) { return D.PLACES.filter(function (p) { return p.id === id; })[0] || shopPlace(id); }
  function shopPanel(pl) {
    var sp = pl.shop, here = S.loc === pl.district;
    if (sp.idx < 0) return '<p class="note">This is ' + esc(sp.owner) + '’s shop. You can look around; only the owner runs it.</p>';
    var b = S.businesses[sp.idx], up = b.level && b.level < 3 ? L.upgradeCost(S, b) : 0;
    return '<p class="note">Your ' + esc(bizName(b.id, b.level)) + ' in ' + esc(D.DISTRICTS[pl.district].name) + '. About ' + N(L.businessEstimate ? L.businessEstimate(S, b) : 0) + ' a day. ' + (here ? '' : 'Go to ' + esc(D.DISTRICTS[pl.district].name) + ' to check in.') + '</p><div class="inline">' +
      (here ? '<button class="btn sm" id="shop-visit" data-visit="1">Check in on your shops</button>' : '') +
      (up ? '<button class="btn sm ghost" id="shop-up" data-upb="' + sp.idx + '"' + (S.cash + S.bank >= up ? '' : ' disabled') + '>Upgrade ' + N(up) + '</button>' : '') + '</div>';
  }
  var PSHOPS = []; function pshopBtn(by, x) { var k = PSHOPS.length; if (k > 40) return ''; PSHOPS.push({ by: by, id: x[0], lv: x[2], d: x[1] }); return '<button class="btn sm ghost" id="psh-' + k + '" data-pshop="' + k + '">Visit</button>'; }
  function shopsCard(pl) {
    PSHOPS = [];
    if (!own(D.BUSINESS_SITES, pl.district)) return '';
    var seen = {}, rows = [];
    function add(by, id, lv, who, btn) { var k = by + '|' + id; if (seen[k] || rows.length >= 16) return; seen[k] = true; rows.push([bizName(id, lv), who, btn]); }
    (S.businesses || []).forEach(function (b, i) { if (b.site === pl.district && own(D.BUSINESSES, b.id)) add('me#' + i, b.id, b.level, 'Yours' + (b.level > 1 ? ' · level ' + b.level : ''), '<button class="btn sm ghost" id="msh-' + i + '" data-venue="myshop_' + i + '">🚪 Walk in</button>'); });
    var live = {};
    (online.peerList || []).forEach(function (p) { if (p.by === online.me || online.muted[p.by]) return; live[p.by] = true; (p.biz || []).forEach(function (x) { if (x[1] === pl.district) add(p.by, x[0], x[2], handleOf(p.by) + ' · online now', pshopBtn(p.by, x)); }); });
    Object.keys(online.homes || {}).forEach(function (by) { if (by === online.me || online.muted[by] || live[by]) return; var raw = online.homes[by]; cleanBiz(raw && raw.biz).forEach(function (x) { if (x[1] === pl.district) add(by, x[0], x[2], handleOf(by), pshopBtn(by, x)); }); });
    if (!rows.length) return '';
    return '<div class="list"><div class="item"><div><h3>🏪 Player shops in ' + esc(D.DISTRICTS[pl.district].name) + '</h3></div></div>' + rows.map(function (r) { return '<div class="item"><div><h3 class="clip" title="' + esc(r[0]) + '">' + esc(r[0]) + '</h3><div class="meta"><span>' + esc(r[1]) + '</span></div></div>' + (r[2] || '') + '</div>'; }).join('') + '</div>';
  }
  function syncPresence() {
    if (online.user && typeof online.user.setName === 'function' && S && S.name && online.sentName !== S.name) { online.sentName = S.name; online.user.setName(cleanName(S.name)); } // own-site online: your game name is your profile name
    if (!online.room) return;
    var d = S ? S.loc : null, lk = S && S.look ? { skin: S.look.skin, hair: S.look.hair, shape: S.look.shape } : null, pt = myParty();
    var pres = { d: d, look: lk, party: pt, at: S && S.cruise && L.cruiseAboard(S) ? 'cruise:' + S.cruise.spot : S && S.room && L.roomIn(S, S.room.id) ? 'room:' + S.room.id + ':' + S.room.spot : ui.visit || null, a: S ? myActivity() : null, biz: S ? myBiz() : null, lv: S && L.lagosLevel ? L.lagosLevel(S) : null, st: S && S.streak ? S.streak.n : 0, hk: S ? huntNow().id + ':' + huntState().found.length : null };
    if (ui.mySpace && !familyOn()) pres.sp = ui.mySpace; if (ui.inSpace && !familyOn()) pres.sin = ui.inSpace;
    if (ui.qnJoined && ui.qnJoined === qnNow().id) pres.qn = ui.qnJoined; // rules 68: in tonight's Quiz Night lobby or show
    var key = JSON.stringify(pres);
    if (key === online.sentLoc) return;
    online.sentLoc = key;
    online.room.presence(pres).catch(function () {});
  }
  // Your own party stays open to online friends for 30 real minutes.
  var PARTY_KEY = 'lasgidi.party.v1', PARTY_OPEN = 30 * 60 * 1000;
  var PARTY_KINDS = Object.assign({ wedding: { name: 'Wedding reception', icon: '💍' } }, D.PARTIES);
  function openParty(kind, planner) { try { localStorage.setItem(PARTY_KEY, JSON.stringify({ seed: S.seed, kind: kind, planner: !!planner, at: Date.now() })); } catch (e) {} syncPresence(); publishHome(); }
  function myParty() {
    try { var v = JSON.parse(localStorage.getItem(PARTY_KEY) || 'null'); if (v && S && v.seed === S.seed && PARTY_KINDS[v.kind] && Date.now() - v.at < PARTY_OPEN) return { kind: v.kind, planner: !!v.planner, at: v.at }; } catch (e) {}
    return null;
  }
  function cleanParty(p) {
    if (!p || typeof p !== 'object' || !PARTY_KINDS[p.kind] || typeof p.at !== 'number' || !(Date.now() - p.at < PARTY_OPEN && p.at <= Date.now() + 60000)) return null;
    return { kind: p.kind, planner: !!p.planner, at: Math.floor(p.at) };
  }
  function guestsAt(host) { return (online.peerList || []).filter(function (p) { return p.at === host; }).length; }
  function partyOf(host) {
    var pr = (online.peerList || []).filter(function (p) { return p.by === host; })[0];
    return (pr && pr.party) || (online.homes[host] && cleanParty(online.homes[host].party)) || null;
  }
  // A party for the 3D home: its kind, the decorator, and the online guests there now (their looks and names; you too when visiting).
  function partyScene(pt, host, withMe) {
    if (!pt) return null;
    var g = (online.peerList || []).filter(function (p) { return p.at === host && p.look && p.by !== online.me; }).slice(0, 10).map(function (p) { return { look: p.look, name: nameOf(p.by) }; });
    if (withMe && S) g.unshift({ look: S.look, outfit: S.outfit, name: 'You' });
    return { kind: pt.kind, planner: !!pt.planner, guests: g };
  }
  // Faces of everyone at a host's party, as small round images.
  function guestFaces(host, withMe) {
    var list = (online.peerList || []).filter(function (p) { return p.at === host && p.look; }).slice(0, 8), out = '';
    if (withMe && S) { var mp = photoOf(online.me), me = mp ? null : faceCanvas(S.look || { skin: 2, hair: 0, shape: 1 }, S.outfit); if (mp || me) out += '<img class="gface me" alt="You" src="' + (mp || me.toDataURL()) + '">'; }
    list.forEach(function (p) { var ph = photoOf(p.by), f = ph ? null : faceCanvas(p.look, null); if (ph || f) out += '<img class="gface" alt="' + esc(nameOf(p.by)) + '" title="' + esc(nameOf(p.by)) + '" src="' + (ph || f.toDataURL()) + '">'; });
    return out ? '<div class="gfaces">' + out + '</div>' : '';
  }
  function partyInvites() {
    if (!S || S.challenge) return '';
    var mine = myParty(), html = '';
    if (mine) html += '<div class="party-banner">' + PARTY_KINDS[mine.kind].icon + ' <b>Your ' + (mine.kind === 'wedding' ? 'wedding reception' : 'party') + ' is on</b> (' + esc(PARTY_KINDS[mine.kind].name.toLowerCase()) + (mine.planner ? ', decorated' : '') + '). ' + guestsAt(online.me) + ' guest' + (guestsAt(online.me) === 1 ? '' : 's') + ' here now · open ' + Math.max(1, Math.round((PARTY_OPEN - (Date.now() - mine.at)) / 60000)) + ' more min' + guestFaces(online.me, false) + '</div>';
    var hosts = (online.peerList || []).filter(function (p) { return p.party && p.by !== ui.visit; });
    if (hosts.length) html += '<div class="section"><h3>💌 Party invites</h3><div class="list">' + hosts.slice(0, 4).map(function (p) {
      var P = PARTY_KINDS[p.party.kind];
      return '<div class="item"><div><h3>' + P.icon + ' ' + esc(nameOf(p.by)) + (p.party.kind === 'wedding' ? ' just got married' : ' is throwing a party') + '</h3><div class="meta"><span>' + esc(P.name) + (p.party.planner ? ' · decorated' : '') + '</span><span>' + guestsAt(p.by) + ' here</span></div></div><button class="btn sm go" id="join-' + esc(p.by) + '" data-joinparty="' + esc(p.by) + '">Go now</button></div>';
    }).join('') + '</div></div>';
    return html;
  }
  // A look from another player: only small whole numbers inside D.LOOKS.
  function cleanLook(lk) {
    if (!lk || typeof lk !== 'object') return null;
    var ok = function (v, list) { return typeof v === 'number' && v >= 0 && v < list.length && Math.round(v) === v; };
    return ok(lk.skin, D.LOOKS.skin) && ok(lk.hair, D.LOOKS.hair) && ok(lk.shape, D.LOOKS.shape) ? { skin: lk.skin, hair: lk.hair, shape: lk.shape } : null;
  }
  // A round-ready head crop of an avatar, cached by look and outfit.
  var faceCache = {};
  // You, walking (a trek's ride view). Drawing the 3D avatar and reading it back stalls the GPU, so do it once per look.
  var walkerCache = { key: null, url: '' };
  function walkerPic() {
    var look = S.look || { skin: 2, hair: 0, shape: 1 }, outfit = S.outfit || {}, key = JSON.stringify([look, outfit, !!window.THREE]);
    if (walkerCache.key !== key) { var wc = document.createElement('canvas'); window.LasgidiAvatar.draw(wc, look, outfit); walkerCache = { key: key, url: wc.toDataURL('image/png') }; }
    return walkerCache.url;
  }
  function faceCanvas(look, outfit) {
    if (!window.LasgidiAvatar) return null;
    var key = JSON.stringify([look, outfit || {}]);
    if (faceCache[key]) return faceCache[key];
    try {
      var off = document.createElement('canvas'), c = document.createElement('canvas');
      window.LasgidiAvatar.draw(off, look, outfit || {});
      var r = off.width / 180; c.width = c.height = 64;
      c.getContext('2d').drawImage(off, 40 * r, 2 * r, 100 * r, 100 * r, 0, 0, 64, 64);
      if (Object.keys(faceCache).length > 40) faceCache = {};
      return (faceCache[key] = c);
    } catch (e) { return null; }
  }
  // What a player is up to, as a code from a fixed list (never free text), shown under their @handle.
  var ACTIVITIES = { work: 'at work', study: 'studying', beach: 'at the beach', party: 'partying', club: 'at the club', eat: 'eating out', shop: 'shopping', gym: 'working out', sights: 'sightseeing', travel: 'on the move', home: 'at home' };
  function activityFor(actId) {
    var pl = D.PLACES.filter(function (p) { return p.acts.indexOf(actId) >= 0; })[0], a = null;
    Object.keys(D.PLACE_ACTIONS).some(function (d) { a = D.PLACE_ACTIONS[d].filter(function (x) { return x.id === actId; })[0]; return !!a; });
    var lab = ((a && a.label) || '').toLowerCase();
    if (/beach|jet ski|cabana|lagoon|boat/.test(lab)) return 'beach';
    if (/gym|jog|run|tennis|football|swim|workout|fitness/.test(lab) || (a && a.xp && a.xp.fitness)) return 'gym';
    if (a && (a.gig || a.earn)) return 'work';
    if (/club|rave|lounge|party|owambe/.test(lab)) return pl && pl.type === 'nightlife' ? 'club' : 'party';
    if (!pl) return null;
    return { nightlife: 'party', culture: 'sights', outdoors: 'sights', food: 'eat', learn: 'study', services: 'shop', transport: 'travel' }[pl.type] || null;
  }
  function myActivity() {
    if (ui.visit) return 'home';
    if (ui.trip && Date.now() - ui.trip.at < 60000) return 'travel';
    if (ui.activity && Date.now() - ui.activityAt < 30 * 60000) return ui.activity;
    return S && S.loc === L.homeDef(S).district ? 'home' : null;
  }
  // Online players on the map: a little figure with their @handle floating above.
  var CH = window.LasgidiChat;
  function handleOf(id) { return CH.handle(id === online.me ? ((online.names[id] && online.names[id].name) || (S && S.name)) : (online.names[id] && online.names[id].name)); }
  function mapPlayers() {
    if (!online.room || !S) return [];
    var city = L.cityOf(S), out = [{ by: online.me || 'me', d: S.loc, label: handleOf(online.me), sub: ACTIVITIES[myActivity()] || '', me: true, look: S.look || null }];
    (online.peerList || []).forEach(function (p) {
      if (out.length >= 17 || L.districtCity(p.d) !== city || online.muted[p.by]) return;
      out.push({ by: p.by, d: p.d, label: handleOf(p.by), sub: p.act ? ACTIVITIES[p.act] : '', look: p.look, unread: online.unread[p.by] || 0, face: photoImage(p.by) || (p.look ? faceCanvas(p.look, null) : null) });
    });
    return out;
  }
  // A streak with another player: both of you do something together (chat, invite, gift) on the same day.
  var DUO_KEY = 'lasgidi.duo.v1';
  function duoToday() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function duoInfo(by) { var all = readJSON(DUO_KEY, {}) || {}, x = all[by] || { n: 0 }, t = duoToday(), y = new Date(Date.now() - 864e5), yd = y.getFullYear() + '-' + (y.getMonth() + 1) + '-' + y.getDate(); return { n: x.last === t || x.last === yd ? x.n || 0 : 0, today: x.last === t, me: x.me === t, them: x.them === t }; }
  function markDuo(by, who) {
    var all = readJSON(DUO_KEY, {}) || {}, x = all[by] || { n: 0 }, t = duoToday(), y = new Date(Date.now() - 864e5), yd = y.getFullYear() + '-' + (y.getMonth() + 1) + '-' + y.getDate();
    x[who] = t; if (x.me === t && x.them === t && x.last !== t) { x.n = x.last === yd ? (x.n || 0) + 1 : 1; x.last = t; }
    all[by] = x; var keys = Object.keys(all); if (keys.length > 80) delete all[keys[0]]; writeJSON(DUO_KEY, all);
  }
  // The player card: who they are, where they are, wave, visit, and a filtered chat.
  function chatView(by) {
    var p = (online.peerList || []).filter(function (x) { return x.by === by; })[0];
    if (!p) return '<div class="inline" style="justify-content:space-between"><h3>💬 Chat</h3><button class="btn sm ghost" id="close-chat" data-closechat="1">Close</button></div><p class="muted">' + esc(nameOf(by)) + ' is not online right now.</p>';
    var msgs = online.chats[by] || [], muted = !!online.muted[by], home = checkHome(online.homes[by]);
    var near = p.d === S.loc;
    return '<div class="sheet-grab" aria-hidden="true"></div><div class="player-card"><div class="pc-head">' + (photoImg(by, 'pc-photo') || '<span class="pc-photo pc-ph">🙂</span>') +
      '<div><h3>' + esc(nameOf(by)) + '</h3><div class="pc-handle">' + esc(handleOf(by)) + '</div><div class="meta"><span>📍 ' + esc(D.DISTRICTS[p.d].name) + '</span>' + (p.act ? '<span>' + esc(ACTIVITIES[p.act]) + '</span>' : '') + (home ? '<span>🏠 ' + esc(home.h.name) + '</span>' : '') + '</div></div>' +
      '<button class="btn sm ghost" id="close-chat" data-closechat="1">Close</button></div>' +
      '<div class="inline"><button class="btn sm ghost" id="pwave-' + esc(by) + '" data-wave="' + esc(by) + '">👋 Wave</button>' + (home ? '<button class="btn sm ghost" id="pvisit-' + esc(by) + '" data-visit2="' + esc(by) + '">🏠 Visit</button>' : '') +
        (near ? '' : '<button class="btn sm ghost" id="pgo-' + esc(by) + '" data-go="' + p.d + '">🧭 Go to them</button>') +
        '<button class="btn sm ghost" id="pmute-' + esc(by) + '" data-chatmute="' + esc(by) + '">' + (muted ? '🔈 Unblock' : '🚫 Block') + '</button>' +
        '<button class="btn sm ghost" id="preport-' + esc(by) + '" data-reportopen="' + esc(by) + '">🚩 Report</button>' +
        (online.cvs && checkCv(online.cvs[by]) ? '<button class="btn sm ghost" id="pcv-' + esc(by) + '" data-cvfor="' + esc(by) + '">📄 CV</button>' : '') + '</div>' + reportBox(by) +
      (function () { var du = duoInfo(by); return '<p class="duo-priv">🔒 Private · only you and ' + esc(handleOf(by)) + ' can see this</p><div class="duo"><span class="duo-n">🔥 ' + du.n + '</span><div><b>' + (du.n ? du.n + '-day streak' : 'Start a streak') + '</b><small>' + (du.today ? 'Done for today. Come back tomorrow!' : 'Both of you do something together on the same day: chat, invite or send a gift.' + (du.me ? ' Waiting for them.' : du.them ? ' Your turn!' : '')) + '</small></div></div>'; })() +
      '<div class="duo-acts"><button type="button" class="duo-a inv" id="pinv-' + esc(by) + '" data-pinvite="' + esc(by) + '">🏠 Invite</button>' + (home ? '<button type="button" class="duo-a vis" data-visit2="' + esc(by) + '">🚪 Visit</button>' : '<button type="button" class="duo-a vis" disabled title="They have not shared a home yet">🚪 Visit</button>') + (S.rules >= 47 ? '<button type="button" class="duo-a pay" id="ppay-' + esc(by) + '" data-paybox="' + esc(by) + '">💸 Send money</button>' : '') + '</div>' +
      (ui.payBox === by ? (function () { var cap = giftCap(by);
        if (cap === 0) return '<div class="duo-pay"><p class="why">' + esc(nameOf(by)) + '\'s life started before money gifts were added, so it cannot take gifts. Ask them to start a new life to receive money.</p></div>';
        return '<div class="duo-pay"><input id="pay-amt" type="number" min="100" max="' + cap + '" step="100" placeholder="Amount (₦100 – ' + N(cap) + ')"><button type="button" class="btn sm go" data-paysend="' + esc(by) + '">Send</button><small>' + (cap < L.giftMax(S) ? esc(nameOf(by)) + ' can take up to ' + N(cap) + ' per gift. ' : '') + 'No daily limit.' + ' Lives that take gifts stay off the Hall of Fame.</small></div>'; })() : '') +
      '<div class="pc-badges">' + (p.lv ? '<span class="pc-lv">Lv ' + p.lv + ' · ' + (p.lv >= 10 ? 'Gold' : p.lv >= 5 ? 'Silver' : 'Bronze') + '</span>' : '') + (p.st ? '<span class="pc-st">🔥 ' + p.st + '</span>' : '') + (theirLinks(by).bae.length && !familyOn() ? '<span>💞 ' + theirLinks(by).bae.length + ' bae' + (theirLinks(by).bae.length === 1 ? '' : 's') + '</span>' : '') + '</div>' +
      '<div class="inline pc-links">' + linkButtons(by) + '</div>' +
      (S.rules >= 47 ? '<div class="pc-social">' + [['hello', '👋', 'Say hello', '+Social'], ['gist', '💬', 'Gist', '+Fun · +Social'], ['joke', '😂', 'Crack a joke', '44% · +Fun · +Social'], ['shade', '😏', 'Throw shade', '+Fun · +Social']].map(function (x) { return '<button type="button" class="pc-soc" id="psoc-' + x[0] + '" data-psoc="' + x[0] + ':' + esc(by) + '"><span>' + x[1] + '</span><b>' + x[2] + '</b><small>' + x[3] + '</small><i>›</i></button>'; }).join('') + '</div>' : '') + duelButtons(by) +
        (ui.cvFor === by && online.cvs && checkCv(online.cvs[by]) ? cvHtml(checkCv(online.cvs[by]), by) : '') +
      '<div class="chat-log" id="chat-log" aria-live="polite">' + (msgs.length ? msgs.slice(-30).map(function (m) { var tm = new Date(m.at || Date.now()), hm = String(tm.getHours()).padStart(2, '0') + ':' + String(tm.getMinutes()).padStart(2, '0');
        if (m.sys === 'invited') return '<div class="chat-sys">' + (m.me ? 'You invited them over 🏠' : esc(nameOf(by)) + ' invited you over 🏠') + ' · ' + hm + (!m.me && home ? ' <button type="button" class="link-btn" data-visit2="' + esc(by) + '">Visit now</button>' : '') + '</div>';
        if (m.sys === 'money') return '<div class="chat-sys money">' + (m.me ? 'You sent ' + N(m.amt) + ' 💸' : esc(nameOf(by)) + ' sent you ' + N(m.amt) + ' 💸') + ' · ' + hm + (!m.me && !m.took ? ' <button type="button" class="btn sm go" data-giftok="' + esc(by) + ':' + m.ref + '">Accept</button>' : m.took ? ' · accepted' : '') + '</div>';
        return '<div class="chat-msg' + (m.me ? ' me' : '') + '"><span>' + (m.vat ? '<button type="button" class="link-btn" data-voiceplay="' + esc((m.me ? online.me : by) + ':' + m.vat) + '" aria-label="Play voice note">🔊</button> ' : '') + esc(m.text) + '</span></div>'; }).join('') : '<p class="muted">Say hello. Messages are not saved and vanish when you close the game.</p>') + '</div>' +
      '<div class="chat-quick">' + CH.QUICK.map(function (q, i) { return '<button type="button" class="act-chip" id="cq-' + i + '" data-chatq="' + i + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
      '<div class="chat-send"><input id="chat-in" maxlength="' + CH.MAX + '" autocomplete="off" placeholder="Message ' + esc(handleOf(by)) + '" aria-label="Message" value="' + esc(ui.chatDraft || '') + '"><button class="btn" id="chat-send" data-chatsend="' + esc(by) + '">Send</button></div>' +
      (ui.chatWhy ? '<p class="why">' + esc(ui.chatWhy) + '</p>' : '') +
      '<p class="note">Keep it friendly: no sexual messages, no insults or abuse, no links, numbers or emails. Messages that break the rules are not sent, and you can mute anyone.</p></div>';
  }
  // Reports: one row per reporter (reports/<you>), reason from a fixed list, read only by editors.
  var REPORT_REASONS = { sexual: 'Sexual messages', abuse: 'Insults, threats or hate', spam: 'Spam or scams', political: 'Political abuse or impersonation', other: 'Something else unsafe' };
  function reportBox(by) {
    if (ui.reportFor !== by) return '';
    return '<div class="report-box" role="group" aria-label="Report ' + esc(handleOf(by)) + '"><b>Report ' + esc(handleOf(by)) + '</b><div class="pick">' + Object.keys(REPORT_REASONS).map(function (k) { return '<button type="button" class="pg-chip" id="rep-' + k + '" data-reportsend="' + esc(by) + ':' + k + '">' + esc(REPORT_REASONS[k]) + '</button>'; }).join('') + '</div>' +
      '<p class="note">Reports go to the game\'s editors with the player and the reason only. Blocking also hides them from you at once.</p>' + (online.reportStatus ? '<p class="gain">' + esc(online.reportStatus) + '</p>' : '') + '</div>';
  }
  function sendReport(by, reason) {
    if (!REPORT_REASONS[reason]) return;
    online.muted[by] = 1; try { localStorage.setItem('lasgidi.muted.v1', JSON.stringify(online.muted)); } catch (e) {}
    if (!online.db || !online.me) { online.reportStatus = 'Not sent yet. Reports send when you are online.'; render(); return; }
    online.db.doc('reports/' + online.me).set(Object.assign({ who: String(by).slice(0, 80), reason: reason, at: Date.now() }, myIdeas().length ? { ideas: myIdeas() } : {})).then(function () { online.reportStatus = 'Thanks. Reported and blocked.'; render(); }, function () { online.reportStatus = 'Blocked. The report could not be sent.'; render(); });
  }
  function reportsAdmin() {
    var reps = (online.reports || []).filter(function (r) { return r.raw.who && REPORT_REASONS[r.raw.reason]; }); // ideas-only rows are not reports
    if (!online.canEdit || !reps.length) return '';
    return '<div class="section"><h3>🚩 Reports for editors</h3><div class="list">' + reps.slice(0, 30).map(function (r) {
      return '<div class="item"><div><h3>' + esc(nameOf(r.raw.who)) + ' <span class="pc-handle">' + esc(handleOf(r.raw.who)) + '</span></h3><div class="meta"><span>' + esc(REPORT_REASONS[r.raw.reason] || 'Other') + '</span><span>by ' + esc(nameOf(r.id)) + '</span><span>' + new Date(r.raw.at).toLocaleString() + '</span></div></div></div>';
    }).join('') + '</div></div>';
  }
  function safetyCard() {
    return '<div class="section safety"><h3>🛡️ Safety and privacy</h3><ul class="note">' +
      '<li><b>Who you are:</b> ' + 'an anonymous player id (no sign-up). Lasgidi never asks for a password, an email or a phone number.' + ' Players must be 18 or older; Family mode is for all ages and turns off chat and nightlife.</li>' +
      '<li><b>What is stored on this device:</b> your saved lives, settings and a hashed Transaction PIN, in this browser only.</li>' +
      '<li><b>What is shared online:</b> your display name and @handle, your district, your avatar\'s look, an activity label, and what you choose to post (Hall of Fame and weekly entries, ads, your home, your CV, votes, radio bookings). Your last voice note is kept so others can play it, until you send the next one. ' + 'It is kept in the game\'s online storage.' + '</li>' +
      '<li><b>Chat:</b> one-to-one, room and deck chat are filtered for sexual content, insults, links, emails and numbers, when sent and when received. Text chat is not kept after you close the game.</li>' +
      '<li><b>Block and report:</b> open a player\'s card to block them (hidden from you at once) or report them to the editors with a reason.</li>' +
      '<li><b>Money:</b> in-game naira has no real value and can never be cashed out. Gidi Bet, the casino and the stock market use game money only; they are 18+ and off in Family mode. Billboards are player ads, labelled as such.</li>' +
      '<li><b>Your data:</b> to remove what you shared, clear this site\'s data in your browser and ask the site owner to delete your online records.</li></ul></div>';
  }
  // Everyone online in every city, so friends in Abuja or PH are one tap away.
  function peopleView() {
    if (!online.room) return '<div class="section"><h3>👥 People online</h3><p class="note">Other players show here when you are online.</p></div>';
    var list = (online.peerList || []).filter(function (p) { return !online.muted[p.by]; }), here = L.cityOf(S);
    list.sort(function (a, b) { var ca = L.districtCity(a.d) === here ? 0 : 1, cb = L.districtCity(b.d) === here ? 0 : 1; return ca - cb || nameOf(a.by).localeCompare(nameOf(b.by)); });
    var blocked = Object.keys(online.muted).length;
    var rooms = [['cruise', '🛳️ Lagoon Boat Cruise', 'lagoon_cruise', deckPeers().length]].concat(Object.keys(D.ROOMS).filter(function (k) { return familyPlace(placeById(D.ROOMS[k].place) || {}); }).map(function (k) { return [k, '📍 ' + D.ROOMS[k].name, D.ROOMS[k].place, roomPeers(k).length]; }));
    var cityOfPlace = function (pid) { var pl = D.PLACES.filter(function (x) { return x.id === pid; })[0]; return pl ? L.districtCity(pl.district) : 'lagos'; };
    var PP = L.passportInfo(S);
    var roomRow = function (r) { return '<div class="item"><div><h3>' + esc(r[1]) + (PP.rooms[r[0]] != null ? ' <span class="stamp" title="Stamped">🛂 ✓</span>' : ' <span class="stamp new">New</span>') + '</h3><div class="meta"><span>' + (r[3] ? '👥 ' + r[3] + ' here now' : 'Quiet right now') + '</span></div></div><button class="btn sm ghost" id="lr-' + r[0] + '" data-place="' + r[2] + '" data-tab="map">Go</button></div>'; };
    var cityOrder = [here].concat(openCities().filter(function (c) { return c !== here; }));
    var passHtml = '<div class="passport"><b>🛂 Passport ' + PP.seen + '/' + PP.total + ' rooms</b> · ' + PP.nights + ' night' + (PP.nights === 1 ? '' : 's') + ' · ' + PP.hangs + ' catch-up' + (PP.hangs === 1 ? '' : 's') +
      '<div class="pp-badges">' + PP.badges.map(function (b) { return '<span class="pp-badge' + (b.got ? ' got' : '') + '" title="' + esc(b.text) + '">' + b.icon + ' ' + esc(b.name) + '</span>'; }).join('') + '</div></div>';
    var LO = L.localsInfo(S);
    passHtml += '<div class="passport"><b>🤝 Friends in Abuja and Port Harcourt</b><div class="pp-badges">' + LO.map(function (f) { return '<span class="pp-badge' + (f.lvl ? ' got' : '') + '" title="' + esc(D.LOCALS[f.id].text) + '">' + esc(f.name) + ' · ' + esc(D.ROOMS[f.room].name) + ' · ' + f.lvl + '/100</span>'; }).join('') + '</div></div>';
    var roomsHtml = '<div class="section"><h3>📍 Live rooms</h3>' + passHtml + cityOrder.map(function (c) {
      var rs = rooms.filter(function (r) { return cityOfPlace(r[2]) === c; }); if (!rs.length) return '';
      return '<p class="note"><b>' + esc(D.CITIES[c].name) + '</b>' + (c === here ? ' · you are here' : ' · travel there first') + '</p><div class="list">' + rs.map(roomRow).join('') + '</div>';
    }).join('') + '</div>';
    return roomsHtml + '<div class="section"><h3>👥 People online <span class="muted">· ' + list.length + '</span></h3>' + (list.length ? '<div class="list">' + list.slice(0, 60).map(function (p) {
      var city = D.CITIES[L.districtCity(p.d)].name, act = p.act ? ACTIVITIES[p.act] : '', rid = p.at && p.at.indexOf('room:') === 0 ? p.at.split(':')[1] : null, where = deckPeers().indexOf(p) >= 0 ? 'on the Lagoon Boat Cruise' : rid && D.ROOMS[rid] && roomPeers(rid).indexOf(p) >= 0 ? 'at ' + D.ROOMS[rid].name : act;
      return '<div class="item person">' + (photoImg(p.by) || '<span class="pc-photo pc-ph" style="width:40px;height:40px;font-size:20px">🙂</span>') + '<div><h3>' + esc(nameOf(p.by)) + ' <span class="pc-handle">' + esc(handleOf(p.by)) + '</span></h3><div class="meta"><span>📍 ' + esc(D.DISTRICTS[p.d].name) + ', ' + esc(city) + '</span>' + (where ? '<span>' + esc(where) + '</span>' : '') + '</div></div>' +
        '<div class="inline"><button class="btn sm" id="ppl-chat-' + esc(p.by) + '" data-chatopen="' + esc(p.by) + '">💬 Chat' + (online.unread[p.by] ? ' · ' + online.unread[p.by] : '') + '</button>' + duelChip(p.by, 'ppl-') + linkButtons(p.by) + '</div></div>';
    }).join('') + '</div>' : '<p class="note">Nobody else is online right now.</p>') + (blocked ? '<p class="note">' + blocked + ' blocked player' + (blocked === 1 ? '' : 's') + ' hidden. Unblock from their player card.</p>' : '') + '</div>';
  }
  // The chat filter for what you send. Refused messages are counted, and three in ten minutes pause your chat.
  // Family mode (all ages): no player chat, no nightlife, casinos or drinking. A per-device setting; the game itself is unchanged.
  // The player count: everyone who has a home, a posted life or a CV online (counted once), and who is in the game now.
  function playerCount() {
    var ids = {}; (online.residents || []).forEach(function (r) { ids[r.id] = 1; }); (rawFame || []).forEach(function (r) { ids[r.id] = 1; });
    Object.keys(online.cvs || {}).forEach(function (k) { ids[k] = 1; }); Object.keys(online.homes || {}).forEach(function (k) { ids[k] = 1; });
    var now = online.room ? (online.others || 0) + 1 : 0; if (online.me) ids[online.me] = 1;
    return { total: Math.max(Object.keys(ids).length, now), now: now };
  }
  function fmtCount(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : n.toLocaleString('en'); }
  function familyOn() { return !!(prefs && prefs.family); }
  var ADULT_ACT = /casino|\bbet|poker|roulette|blackjack|slot machine|beer|\bbar\b|shisha|club|pole|bottle|rave|lounge|strip|money rain|cocktail|champagne|sundowner|wine|night out|nightclub|vip/i;
  function familyPlace(p) { return !familyOn() || !(p.type === 'nightlife' || /casino/.test(p.id)); }
  function familyAct(a) { return !familyOn() || !(ADULT_ACT.test(a.label || '') || ADULT_ACT.test(a.id || '')); }
  function chatClean(text) {
    if (familyOn()) return { ok: false, why: 'Chat is off in Family mode (Settings).' };
    var r = CH.clean(text);
    if (!r.ok && String(text || '').trim() && !/under/.test(r.why)) online.blocked = (online.blocked || []).concat([Date.now()]).slice(-5);
    return r;
  }
  function sendChat(by, text) {
    var r = chatClean(text);
    if (!r.ok) { ui.chatWhy = r.why; render(); return; }
    var wait = CH.canSend(online.sentTimes, Date.now(), online.blocked);
    if (wait) { ui.chatWhy = wait; render(); return; }
    if (!online.room) { ui.chatWhy = 'Chat is not open here.'; render(); return; }
    online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
    online.room.emit('chat', { to: by, text: r.text }).then(function () {
      (online.chats[by] = online.chats[by] || []).push({ me: true, text: r.text, at: Date.now() }); markDuo(by, 'me');
      ui.chatDraft = ''; ui.chatWhy = ''; var ci0 = document.getElementById('chat-in'); if (ci0) ci0.value = ''; render();
      var lg = document.getElementById('chat-log'); if (lg) lg.scrollTop = lg.scrollHeight;
    }, function () { ui.chatWhy = 'Chat is not open here yet.'; render(); });
  }
  function mapFaces() {
    var out = { me: photoImage(online.me) || faceCanvas(S.look || { skin: 2, hair: 0, shape: 1 }, S.outfit), peers: {} }, n = 0;
    (online.peerList || []).forEach(function (p) {
      if (!p.look || n >= 6 || L.districtCity(p.d) !== L.cityOf(S)) return;
      var f = photoImage(p.by) || faceCanvas(p.look, null); if (!f) return;
      (out.peers[p.d] = out.peers[p.d] || []).push(f); n++;
    });
    return out;
  }

  /* ---------- Weekly Lagos board: same replay check, ranked by net worth ---------- */
  // One board per shared run (Weekly, Monthly, Yearly), each followed live. online.weekly mirrors the board of the
  // run you are in (or Weekly in your main life). Entries count only once another player's browser replays them.
  var BOARDS = { W: { unsub: null, id: null, raw: [], rows: [], pending: 0 }, M: { unsub: null, id: null, raw: [], rows: [], pending: 0 }, Y: { unsub: null, id: null, raw: [], rows: [], pending: 0 } };
  var wVerifying = false;
  function runColl(id) { var k = L.challengeKind ? L.challengeKind(id) : 'W'; return k === 'M' ? 'monthly' : k === 'Y' ? 'yearly' : 'weekly'; }
  function boardKind() { return S && S.challenge && L.challengeKind ? L.challengeKind(S.challenge.id) : 'W'; }
  function boardWeek() { return S && S.challenge ? S.challenge.id : thisWeek(); }
  function boardIdFor(kind) { return S && S.challenge && boardKind() === kind ? S.challenge.id : runId(kind); }
  function syncWeekly() { var B = BOARDS[boardKind()]; online.weekly = B.rows; online.wPending = B.pending; }
  function subscribeBoard(kind) {
    var B = BOARDS[kind], id = boardIdFor(kind);
    if (!online.db || B.id === id) return;
    if (B.unsub) { try { B.unsub(); } catch (e) {} }
    B.id = id; B.raw = []; B.rows = []; B.pending = 0; B.unsub = null;
    try {
      B.unsub = online.db.collection(runColl(id)).where('challenge', '==', id).limit(500).onSnapshot(function (snap) {
        if (B.id !== id) return;
        B.raw = snap.docs.map(function (d) { return { id: d.id, raw: d.data() }; });
        rankBoard(kind);
      }, function () { B.rows = []; syncWeekly(); scheduleRender(); });
    } catch (e) { B.unsub = null; }
  }
  function subscribeWeekly() { if (!online.db) return; ['W', 'M', 'Y'].forEach(subscribeBoard); syncWeekly(); }
  function rankWeekly() { rankBoard(boardKind()); }
  function rankBoard(kind) {
    var B = BOARDS[kind], id = B.id, rows = [], pending = [];
    if (!id) return;
    B.raw.forEach(function (d) {
      var r = d.raw;
      if (!r || r.challenge !== id || typeof r.worth !== 'number' || typeof r.seal !== 'string') return;
      var key = 'w:' + id + ':' + d.id + ':' + r.seal + ':' + r.lines, v = online.checked[key];
      var ve = online.verified[key]; if (v === 'ok' && ve) rows.push({ id: d.id, worth: ve.worth, origin: ve.origin, career: ve.career, level: ve.level | 0 }); // from the replay
      else if (!v) pending.push({ id: d.id, raw: r, key: key });
    });
    rows.sort(function (a, b) { return b.worth - a.worth; });
    var mineAt = -1; rows.forEach(function (r, i) { if (r.id === online.me) mineAt = i; });
    B.rows = rows.slice(0, 10); B.myRank = mineAt >= 0 ? mineAt + 1 : 0; B.count = rows.length;
    B.pending = pending.length;
    syncWeekly();
    if (online.user && B.rows.length) online.user.profiles(B.rows.map(function (r) { return r.id; })).then(function (ps) { Object.keys(ps).forEach(function (k) { online.names[k] = ps[k]; }); scheduleRender(); });
    scheduleRender();
    if (wVerifying || !pending.length || Object.keys(online.checked).filter(function (k) { return k.indexOf('w:') === 0; }).length > 90) return;
    pending.sort(function (a, b) { return b.raw.worth - a.raw.worth; });
    var next = pending[0];
    wVerifying = true;
    online.db.doc(runColl(id) + '/' + next.id + '/proof/log').get().then(function (snap) {
      var proof = snap.exists ? snap.data() : null;
      var v = proof && proof.seal === next.raw.seal ? L.verifyChallenge(Object.assign({}, next.raw, { replay: proof.replay }), id) : null;
      online.checked[next.key] = v && v.ok && v.entry ? 'ok' : 'bad'; if (v && v.ok && v.entry) { var en0 = Object.assign({}, v.entry); delete en0.replay; online.verified[next.key] = en0; }
    }, function () { online.checked[next.key] = 'bad'; }).then(null, function () { online.checked[next.key] = 'bad'; }).then(function () { wVerifying = false; setTimeout(function () { ['W', 'M', 'Y'].forEach(rankBoard); }, 0); });
  }
  function postWeekly() {
    if (!online.db || !online.me) return Promise.resolve('The weekly board works when you are online.');
    if (!S || !S.challenge || !S.over) return Promise.resolve('Finish all ' + (S && S.challenge ? S.challenge.weeks : 4) + ' weeks first.');
    if (S.tampered || !S.replay) return Promise.resolve('This run cannot be verified, so it cannot be posted.');
    var e = L.challengeEntry(S);
    var mine = BOARDS[L.challengeKind(e.challenge)].raw.filter(function (d) { return d.id === online.me; })[0];
    if (mine && mine.raw.challenge === e.challenge && mine.raw.worth >= e.worth) return Promise.resolve('Your best this ' + runPeriod(e.challenge) + ' (' + N(mine.raw.worth) + ') stays on the board.');
    var summary = { challenge: e.challenge, worth: e.worth, seal: e.seal, lines: e.lines, origin: e.origin, career: e.career, level: e.level, weeks: e.weeks, at: Date.now() };
    var coll = runColl(e.challenge);
    return online.db.doc(coll + '/' + online.me + '/proof/log').set({ seal: e.seal, lines: e.lines, replay: e.replay })
      .then(function () { return online.db.doc(coll + '/' + online.me).set(summary); })
      .then(function () { return 'Posted ' + N(e.worth) + ' to the ' + e.challenge + ' board. Other players will replay it to check.'; },
        function (err) { return err && err.code === 'invalid_argument' ? 'Posting is not open to you yet.' : 'Could not post right now. Try again shortly.'; });
  }
  function weeklyBoardView() { return boardTable(BOARDS[boardKind()], boardWeek()); }
  function boardTable(B, id) {
    if (!online.db) return '<p class="note">The boards appear when you are online.</p>';
    var rows = B.rows || [];
    var html = rows.length ? '<div class="stmt-wrap"><table class="stmt lives"><thead><tr><th>#</th><th>Lagosian</th><th>Ended as</th><th class="n">Net worth</th></tr></thead><tbody>' + rows.map(function (r, i) {
      var mine = r.id === online.me, p = online.names[r.id];
      return '<tr' + (mine ? ' class="me"' : '') + '><td class="num">' + (i + 1) + '</td><td>' + esc(mine ? 'You' : (p && p.name) || 'Someone') + ' <span class="ver">✓ replayed</span></td><td>' + esc(r.career ? D.CAREERS[r.career].titles[r.level] : 'Jobless') + '</td><td class="n num"><b>' + N(r.worth) + '</b></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="note">No verified runs yet this ' + runPeriod(id) + '. Be the first.</p>';
    if (B.myRank > 10) html += '<p class="note">You are #' + B.myRank + ' of ' + B.count + '.</p>';
    if (B.pending) html += '<p class="note">Checking ' + B.pending + ' more…</p>';
    return html;
  }
  // When the current shared run closes (real time, UTC): Weekly on Monday 00:00, Monthly on the 1st, Yearly on 1 January.
  function runEnds(kind, now) {
    var d = now || new Date(), y = d.getUTCFullYear(), m = d.getUTCMonth();
    if (kind === 'Y') return Date.UTC(y + 1, 0, 1);
    if (kind === 'M') return Date.UTC(y, m + 1, 1);
    var day = d.getUTCDay() || 7; return Date.UTC(y, m, d.getUTCDate() + 8 - day);
  }
  function leftText(ms) { var h = Math.max(1, Math.round(ms / 3600000)); return h < 48 ? h + (h === 1 ? ' hour' : ' hours') : Math.round(h / 24) + ' days'; }
  var REMIND_SOON = { W: 2 * 864e5, M: 4 * 864e5, Y: 14 * 864e5 };
  // A reminder when a run you started closes soon and is not finished yet.
  function runReminder(kind) {
    var w = runFor(kind); if (!w || w.over) return null;
    var left = runEnds(kind) - Date.now(); if (left > REMIND_SOON[kind] || left <= 0) return null;
    var id = w.challenge.id, wk = Math.min(w.challenge.weeks, L.week(w) + 1);
    return { kind: kind, id: id, left: left, text: '⏳ Your ' + runName(id) + ' closes in ' + leftText(left) + ': you are on week ' + wk + ' of ' + w.challenge.weeks + '. Finish it to get on the board.' };
  }
  function runReminders() { return ['W', 'M', 'Y'].map(runReminder).filter(Boolean); }
  // Once per run: a toast when the game opens, and (if allowed on this device) a notification when the tab is in the background.
  var REMIND_KEY = 'lasgidi.remind.v1';
  function remindOnce(viaDevice) {
    var seen = readJSON(REMIND_KEY) || {}, changed = false;
    runReminders().forEach(function (r) {
      var k = (viaDevice ? 'n:' : 't:') + r.id; if (seen[k]) return;
      if (viaDevice) { if (!deviceNotify('Lasgidi: ' + runName(r.id), r.text.replace(/^⏳ /, ''))) return; }
      else { ui.toasts.push({ msg: r.text, ok: true }); renderToasts(); }
      seen[k] = Date.now(); changed = true;
    });
    if (changed) writeJSON(REMIND_KEY, seen);
  }
  function notifyOn() { return !!prefs.notify && typeof Notification !== 'undefined' && Notification.permission === 'granted'; }
  function deviceNotify(title, body) {
    if (!notifyOn()) return false;
    try {
      var opts = { body: body, icon: 'icon.svg', tag: 'lasgidi-run' };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(function (r) { r.showNotification(title, opts); }, function () {});
      else new Notification(title, opts);
      return true;
    } catch (e) { return false; }
  }
  function askNotify() {
    if (typeof Notification === 'undefined') { ui.toasts.push({ msg: 'This browser cannot show notifications.', ok: false }); renderToasts(); return; }
    try {
      Promise.resolve(Notification.requestPermission()).then(function (p) {
        prefs.notify = p === 'granted'; writeJSON(PREF_KEY, prefs);
        ui.toasts.push({ msg: p === 'granted' ? '🔔 Run reminders are on for this device.' : 'Notifications are blocked here, so reminders stay in the game.', ok: p === 'granted' }); render();
      }, function () {});
    } catch (e) {}
  }
  function boardsWidget() {
    var rem = runReminders()[0];
    if (!online.db && !rem) return '';
    var cols = online.db ? ['W', 'M', 'Y'].map(function (k) {
      var B = BOARDS[k], top = B.rows[0], nm = top ? (top.id === online.me ? 'You' : (online.names[top.id] && online.names[top.id].name) || 'Someone') : '';
      return '<span class="bw-col"><b>' + (k === 'W' ? 'Week' : k === 'M' ? 'Month' : 'Year') + '</b>' + (top ? '<span>👑 ' + esc(nm) + '</span><span class="bw-w">' + N(top.worth) + '</span>' : '<span>No runs yet</span>') + (B.myRank ? '<small>You: #' + B.myRank + '</small>' : '') + '</span>';
    }).join('') : '';
    return '<button type="button" class="ph-boards" id="ph-boards" data-app="boards" aria-label="Leaderboards: Weekly, Monthly and Yearly Lagos"><span class="bw-h">🏁 Shared Lagos boards</span>' + (cols ? '<span class="bw-cols">' + cols + '</span>' : '') + (rem ? '<span class="bw-rem">' + esc(rem.text) + '</span>' : '') + '</button>';
  }
  function boardsView() {
    var html = '<div class="section"><h3>🏁 Leaderboards</h3><p class="note">Everyone in a run starts from the same Lagos. Entries count once another player\'s game replays them. Weekly runs last 4 game weeks, Monthly 12, Yearly 48.</p>';
    runReminders().forEach(function (r) { html += '<p class="note bw-rem">' + esc(r.text) + '</p>'; });
    if (typeof Notification !== 'undefined' && Notification.permission !== 'denied') html += '<div class="inline"><button type="button" class="btn sm ghost" id="bd-notify" data-notifyask="1">' + (notifyOn() ? '🔔 Reminders on this device: on' : '🔔 Remind me on this device when a run is closing') + '</button></div>';
    html += '</div>';
    ['W', 'M', 'Y'].forEach(function (k) {
      var id = boardIdFor(k), w = S && S.challenge && S.challenge.id === id ? S : runFor(k);
      html += '<div class="section"><div class="inline" style="justify-content:space-between"><h3>' + esc(runName(id)) + ' · ' + esc(id) + '</h3>' +
        (S && S.challenge && S.challenge.id === id ? '<span class="muted">Playing now</span>' : '<button type="button" class="btn sm go" id="bd-play-' + k + '" data-wplay="' + k + '">' + (w ? (w.over ? 'See result' : 'Resume') : 'Play') + '</button>') + '</div>' +
        '<p class="note">Closes in ' + leftText(runEnds(k) - Date.now()) + '.' + (w ? ' Your run: ' + (w.over ? 'finished with ' + N(L.netWorth(w)) : 'week ' + Math.min(w.challenge.weeks, L.week(w) + 1) + ' of ' + w.challenge.weeks) + '.' : '') + '</p>' +
        boardTable(BOARDS[k], id) + '</div>';
    });
    return html;
  }

  function myFame() {
    for (var i = 0; i < online.fame.length; i++) if (online.fame[i].id === online.me) return online.fame[i];
    return null;
  }

  function postFame(entry, quiet) {
    if (!online.db || !online.me) return Promise.resolve(quiet ? null : 'The Hall of Fame is not available here.');
    if (S && S.tampered) return Promise.resolve('Edited saves cannot go on the Hall of Fame.');
    if (S && S.boosted) return Promise.resolve(quiet ? null : 'This life took a wallet top-up, so it is Boosted and stays off the Hall of Fame.');
    if (S && S.gifted) return Promise.resolve(quiet ? null : 'This life accepted money from other players, so it is Gifted and stays off the Hall of Fame.');
    if (!entry.replay) return Promise.resolve(quiet ? null : 'This life began before verified scores, so it cannot be checked. Start a new life to get on the board.');
    var mine = myFame();
    if (mine && mine.score >= entry.score) return Promise.resolve(quiet ? null : 'Your best on the board (' + mine.score + ') is higher. It stays.');
    var summary = Object.assign({}, entry, { at: Date.now() });
    delete summary.replay;
    // Proof first, so a summary never points at a missing log.
    return online.db.doc('fame/' + online.me + '/proof/log').set({ seal: entry.seal, lines: entry.lines, replay: entry.replay })
      .then(function () { return online.db.doc('fame/' + online.me).set(summary); })
      .then(function () { return 'Posted ' + entry.score + ' points to the Hall of Fame. Other players\' browsers will replay it to check.'; })
      .catch(function (err) {
        if (err && err.code === 'invalid_argument') { online.canWrite = false; return 'You can read the Hall of Fame but not post to it yet.'; }
        return 'Could not post right now. Try again in a moment.';
      });
  }

  var SLOT_NAMES = { top: 'Tops', bottom: 'Bottoms', dress: 'Dresses and agbada', shoes: 'Shoes', head: 'Headwear', acc: 'Accessories' };
  var TAG_NAMES = { owambe: 'owambe', club: 'the club', office: 'the office', gym: 'the gym', rain: 'the rain' };
  var TAG_EFFECT = { owambe: 'better owambes', club: 'better club nights', office: 'better form at banking and tech jobs', gym: 'faster fitness' };
  function lagosianView() {
    var lk = S.look, tags = Object.keys(L.outfitTags(S));
    var html = '<div class="section" style="padding-top:0"><h3>Your ' + esc(personOf(homeCityOf())) + '</h3><div class="lagosian"><canvas id="avatar-canvas" width="180" height="260" role="img" aria-label="Your Lagosian in their current outfit"></canvas><div class="lg-ctl">' +
      '<span class="label">Skin</span><div class="pick">' + D.LOOKS.skin.map(function (c, i) { return '<button type="button" class="pick-c' + (lk.skin === i ? ' on' : '') + '" id="sk-' + i + '" data-lookskin="' + i + '" aria-label="Skin tone ' + (i + 1) + '" aria-pressed="' + (lk.skin === i) + '" style="background:' + c + '"></button>'; }).join('') + '</div>' +
      '<label class="label" for="look-hair">Hair</label><select id="look-hair">' + D.LOOKS.hair.map(function (h, i) { return '<option value="' + i + '"' + (lk.hair === i ? ' selected' : '') + '>' + esc(h) + '</option>'; }).join('') + '</select>' +
      '<span class="label">Shape</span><div class="pick">' + D.LOOKS.shape.map(function (h, i) { return '<button type="button" class="pg-chip' + (lk.shape === i ? ' sel' : '') + '" id="sh-' + i + '" data-lookshape="' + i + '">' + esc(h) + '</button>'; }).join('') + '</div>' +
      '<p class="note">' + (tags.length ? 'Dressed for ' + tags.map(function (t) { return TAG_NAMES[t]; }).join(', ') + ': ' + tags.map(function (t) { return TAG_EFFECT[t]; }).join('; ') + '.' : 'Dress for the occasion: owambe outfits, club fits, office wear and gym kit each help.') + '</p></div></div>';
    // Wardrobe.
    if (S.wardrobe.length) {
      html += '<h3>Wardrobe</h3><div class="list">' + S.wardrobe.map(function (w) {
        var c = D.CLOTHES[w.id], on = S.outfit[c.slot] === w.id;
        return '<div class="item"><div><h3>' + esc(c.name) + (on ? ' <span class="gain">· wearing</span>' : '') + '</h3><div class="meta"><span>' + esc(SLOT_NAMES[c.slot]) + '</span>' + (c.tags.length ? '<span>' + esc(c.tags.join(', ')) + '</span>' : '') + '</div></div>' +
          (on ? '<button class="btn sm ghost" id="off-' + w.id + '" data-takeoff="' + c.slot + '">Take off</button>' : '<button class="btn sm" id="wear-' + w.id + '" data-wear="' + w.id + '">Wear</button>') + '</div>';
      }).join('') + '</div>';
    }
    var slot = ui.clothSlot || 'top', canHaggle = !L.haggleOpen(S);
    html += '<h3>Clothes shop</h3>' + (canHaggle ? '<p class="note">🛍️ You are at Balogun: haggle! The trader opens high and has a secret last price. You get three offers per item a day.</p>' : '<p class="note">Go to Balogun market (Lagos Island, Monday to Saturday) to haggle prices down.</p>') + '<div class="pg-chips" style="padding:0">' + Object.keys(SLOT_NAMES).map(function (k) { return '<button type="button" class="pg-chip' + (k === slot ? ' sel' : '') + '" id="cs-' + k + '" data-clothslot="' + k + '">' + SLOT_NAMES[k] + '</button>'; }).join('') + '</div><div class="list">' +
      Object.keys(D.CLOTHES).filter(function (k) { var c = D.CLOTHES[k]; return c.slot === slot && !c.gift && localBuy(c); }).map(function (k) {
        var c = D.CLOTHES[k], p = L.price(S, c.price), own = S.wardrobe.some(function (w) { return w.id === k; });
        return '<div class="item"><div><h3><i class="swatch" style="background:' + c.color + (c.alt ? ';box-shadow:inset -6px 0 0 ' + c.alt : '') + '"></i>' + esc(c.name) + '</h3><div class="meta"><span class="cost num">' + N(p) + '</span><span>' + esc(c.fabric) + '</span>' + (c.tags.length ? '<span>for ' + esc(c.tags.map(function (t) { return TAG_NAMES[t]; }).join(', ')) + '</span>' : '') + (c.status ? '<span>+' + c.status + ' status</span>' : '') + '</div></div>' +
          (own ? '<span class="muted">Owned</span>' : '<span class="inline">' + (canHaggle ? '<button class="btn sm ghost" id="hag-' + k + '" data-haggle="' + k + '">Haggle</button>' : '') + '<button class="btn sm" id="buyc-' + k + '" data-buycloth="' + k + '"' + (S.cash + S.bank >= p ? '' : ' disabled') + '>Buy</button></span>') + '</div>' +
          (ui.haggle && ui.haggle.id === k && !own ? haggleBox(k, p) : '');
      }).join('') + '</div></div>';
    return html;
  }
  function haggleBox(k, list) {
    var h = ui.haggle, ask = L.haggleAsk(S, k);
    return '<div class="haggle"><p><b>Trader:</b> "' + esc(D.CLOTHES[k].name) + '? Na ' + N(ask) + ', my sister/brother."</p>' + (h.msg ? '<p class="note">' + esc(h.msg) + '</p>' : '') +
      '<div class="pg-chips" style="padding:0">' + [0.6, 0.7, 0.8, 0.9].map(function (f) { var v = Math.round(list * f / 50) * 50; return '<button type="button" class="pg-chip" id="hago-' + Math.round(f * 100) + '" data-hagoffer="' + v + '">' + N(v) + '</button>'; }).join('') +
      (h.counter ? '<button type="button" class="pg-chip sel" id="hago-counter" data-hagoffer="' + h.counter + '">Take ' + N(h.counter) + '</button>' : '') + '</div></div>';
  }
  // The Boutique: a full-screen dressing room. Try clothes on in the mirror, fill a basket, then buy the look.
  var SLOT_ICON = { top: '👕', bottom: '👖', dress: '👗', shoes: '👟', head: '🧢', acc: '👜' };
  function btqOutfit() { var o = Object.assign({}, S.outfit || {}), t = (ui.boutique && ui.boutique.tryOn) || {}; Object.keys(t).forEach(function (sl) { var c = D.CLOTHES[t[sl]]; if (!c) return; if (sl === 'dress') { delete o.top; delete o.bottom; } if (sl === 'top' || sl === 'bottom') delete o.dress; o[sl] = t[sl]; }); return o; }
  function boutiqueView() {
    var B = ui.boutique, tab = B.tab || 'shop', owned = {}; (S.wardrobe || []).forEach(function (w) { owned[w.id] = 1; });
    var ids = Object.keys(D.CLOTHES).filter(function (k) { var c = D.CLOTHES[k]; if (tab === 'wardrobe') return owned[k]; if (c.gift || owned[k] || !localBuy(c)) return false; return tab === 'market' ? c.price <= 20000 : c.price > 20000 || !c.price; });
    if (B.slot) ids = ids.filter(function (k) { return D.CLOTHES[k].slot === B.slot; });
    ids.sort(function (a, b) { return D.CLOTHES[a].price - D.CLOTHES[b].price; });
    var wearing = btqOutfit(), total = B.basket.reduce(function (a, k) { return a + L.price(S, D.CLOTHES[k].price); }, 0);
    var card = function (k) { var c = D.CLOTHES[k], on = wearing[c.slot] === k, inB = B.basket.indexOf(k) >= 0, stars = Math.min(3, Math.ceil((c.status || 0) / 3));
      return '<button type="button" class="btq-c' + (on ? ' on' : '') + (inB ? ' inb' : '') + '" id="btq-' + k + '" data-btq="' + k + '"><span class="btq-tag">' + ({ top: 'Top', bottom: 'Bottom', dress: 'Dress', shoes: 'Shoes', head: 'Headwear', acc: 'Accessory' })[c.slot] + '</span>' + (stars ? '<span class="btq-st">' + '★★★'.slice(0, stars) + '</span>' : '') +
        '<span class="btq-th" style="--c1:' + c.color + ';--c2:' + (c.alt || c.color) + '">' + SLOT_ICON[c.slot] + '</span><b>' + esc(c.name) + '</b><small>' + (tab === 'wardrobe' ? (on ? '✓ Wearing' : 'Tap to wear') : N(L.price(S, c.price))) + '</small></button>'; };
    return '<div class="btq" role="dialog" aria-modal="true" aria-label="Boutique"><div class="btq-mirror"><div class="btq-arch"><canvas id="btq-cv" width="360" height="520" aria-label="You in the mirror"></canvas></div><span class="btq-now">' + (Object.keys(B.tryOn).length ? '👀 Trying on' : '✓ Wearing now') + '</span></div>' +
      '<div class="btq-panel"><div class="btq-tabs">' + [['wardrobe', 'Wardrobe'], ['shop', 'Boutique'], ['market', 'Market']].map(function (t) { return '<button type="button" class="' + (tab === t[0] ? 'on' : '') + '" id="btq-t-' + t[0] + '" data-btqtab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '<button type="button" class="btq-x" id="btq-close" data-btqclose="1" aria-label="Close">✕</button></div>' +
      '<select class="btq-slot" id="btq-slot" aria-label="Kind of clothes"><option value="">All clothes</option>' + Object.keys(SLOT_NAMES).map(function (k) { return '<option value="' + k + '"' + (B.slot === k ? ' selected' : '') + '>' + SLOT_ICON[k] + ' ' + SLOT_NAMES[k] + '</option>'; }).join('') + '</select>' +
      '<div class="btq-grid">' + (ids.length ? ids.map(card).join('') : '<p class="note">' + (tab === 'wardrobe' ? 'Nothing here yet. Buy something in the Boutique or the Market.' : 'Nothing like that sold in this city.') + '</p>') + '</div>' +
      (tab === 'wardrobe' ? '<div class="btq-bar"><span>' + nOf((S.wardrobe || []).length, 'items') + ' in your wardrobe</span></div>' : '<div class="btq-bar"><span>' + (B.basket.length ? '🧺 ' + B.basket.length + ' item' + (B.basket.length === 1 ? '' : 's') + ' · ' + N(total) : 'Basket empty') + '</span>' + (B.basket.length ? '<button type="button" class="btn sm ghost" id="btq-clear" data-btqclear="1">Clear</button>' : '') + '<button type="button" class="btn sm go" id="btq-buy" data-btqbuy="1"' + (B.basket.length && S.cash + S.bank >= total ? '' : ' disabled') + '>Buy look</button></div>') +
      (B.msg ? '<p class="btq-msg">' + esc(B.msg) + '</p>' : '') + '</div></div>';
  }
  function drawBoutique() {
    var cv = document.getElementById('btq-cv'); if (!cv || !S) return;
    var o = btqOutfit(), A3 = window.LasgidiAvatar3D;
    try { if (A3 && window.THREE) A3.draw(cv, S.look, o, myExtra()); else if (window.LasgidiAvatar) window.LasgidiAvatar.draw(cv, S.look, o, myExtra()); } catch (e) { if (window.LasgidiAvatar) window.LasgidiAvatar.draw(cv, S.look, o, myExtra()); }
  }
  function drawAvatar() {
    drawBoutique(); drawSettingsFace();
    var cv = document.getElementById('avatar-canvas');
    if (cv && window.LasgidiAvatar && S) window.LasgidiAvatar.draw(cv, S.look, S.outfit, myExtra());
    var mf = document.getElementById('me-face'); if (mf && S) { try { var fc = faceCanvas(S.look || { skin: 2, hair: 0, shape: 1 }, S.outfit); if (fc) { var mg = mf.getContext('2d'); mg.clearRect(0, 0, 96, 96); mg.drawImage(fc, 0, 0, 96, 96); } } catch (e) {} } // the profile header face
  }

  function weeklyInviteView() {
    var card = function (kind, blurb) { var id = runId(kind), w = runFor(kind), per = runPeriod(id);
      return '<div class="item"><div><h3>' + esc(runName(id)) + ' · ' + esc(id) + '</h3><div class="meta"><span>' + esc(blurb) + '</span></div></div><button class="btn sm go" id="w-play-' + kind + '" data-wplay="' + kind + '">' + (w ? (w.over ? 'See the result' : 'Resume') : 'Play') + '</button></div>'; };
    return '<div class="section"><h3>🏁 Shared Lagos</h3><p class="note">Everyone gets the same Lagos: same start, same events, and every run is replayed to check it. Highest net worth wins. Your life here is saved and waits for you.</p><div class="list">' +
      card('W', '4 weeks · a new one every week') + card('M', '12 weeks · a new one every month') + card('Y', '48 weeks · a new one every year') + '</div></div>';
  }
  function weeklyMeView() {
    return '<div class="section"><h3>' + esc(runName(S.challenge.id)) + ' ' + esc(S.challenge.id) + '</h3><p class="note">' + (S.over ? 'Finished with ' + N(L.netWorth(S)) + '.' : 'Week ' + (L.week(S) + 1) + ' of ' + S.challenge.weeks + '. Net worth so far ' + N(L.netWorth(S)) + '.') + ' Your main life is saved and waiting.</p>' +
      '<div class="inline"><button class="btn sm go" id="w-back" data-wlife="1">Back to your life</button>' + (S.over ? '<button class="btn sm" id="w-result" data-wresult="1">Show result</button><button class="btn sm go" id="w-keep2" data-wkeep="1">▶ Keep playing</button>' : '') +
      '<button class="btn sm ghost" id="w-restart" data-wrestart="1">Restart this ' + runPeriod(S.challenge.id) + '</button></div>' +
      '<h3>This ' + runPeriod(S.challenge.id) + '\'s board</h3>' + weeklyBoardView() + '</div>';
  }

  function familyView() {
    if (S.rules < 6) return '<div class="section"><h3>Love and family</h3><p class="note">This life started before relationships came to Lagos. Your next life can fall in love, marry and raise children.</p></div>';
    var p = S.partner, html = '<div class="section"><h3>Love and family</h3>';
    if (!p) html += '<p class="note">Single. Keep your social life up and you may meet someone at a party, church, the gym or on the danfo.</p>';
    else {
      var stage = { dating: 'Dating', introduced: 'Families have met', married: 'Married' }[p.stage];
      html += '<dl class="kv"><dt>Partner</dt><dd>' + esc(p.name) + '</dd><dt>Status</dt><dd>' + stage + '</dd><dt>Affection</dt><dd class="num">' + p.aff + ' / 100</dd>' +
        (p.stage === 'married' ? '<dt>Rent</dt><dd>' + esc(p.name) + ' pays half</dd>' : '') + '</dl>' +
        '<div class="progress"><i style="width:' + p.aff + '%"></i></div>' +
        '<p class="note">' + (p.stage === 'married' ? 'Spend time together at home to keep the marriage strong.' : 'Call from home and go on dates. Silence for more than 2 days costs affection. At 60 the families meet; at 75 you can marry.') + '</p>';
      if (p.stage !== 'married') {
        html += '<div class="list">' + L.weddingOptions(S).map(function (w) {
          return '<div class="item"><div><h3>' + esc(w.name) + '</h3><div class="meta"><span class="cost num">' + N(w.cost) + '</span></div>' + (w.disabled ? '<div class="why">' + esc(w.disabled) + '</div>' : '') + '</div>' +
            '<button class="btn sm' + (w.disabled ? '' : ' go') + '" id="wed-' + w.id + '" data-wed="' + w.id + '"' + (w.disabled ? ' disabled' : '') + '>Marry</button></div>';
        }).join('') + '</div>' + whiteWeddingView();
      }
    }
    if (S.kids.length) {
      html += '<h3>Children</h3><div class="list">' + L.kidsInfo(S).map(function (k, i) {
        return '<div class="item kid"><div><h3>' + (k.age != null && k.age >= 18 ? '🧑 ' : '🧒 ') + esc(k.name) + (k.age != null ? ' <span class="muted">· ' + k.age + ' · ' + esc(k.stage) + '</span>' : '') + (k.label ? ' <span class="slang" title="' + esc(D.SLANG[k.label][1]) + '">' + esc(D.SLANG[k.label][0]) + '</span>' : '') + (k.last ? ' <span class="kid-grade g' + k.last + '" title="Last report card">' + k.last + '</span>' : '') + '</h3>' +
          '<div class="meta"><span>' + (k.age != null && k.age >= 18 ? (/university/.test(k.stage) ? 'University fees in ' + nOf(k.feesIn, 'days') : /working|married/.test(k.stage) ? 'Moved out; sends a little home each week' : 'Grown up') : k.school ? esc(L.SCHOOLS[k.school].name) + ', next fees in ' + nOf(k.feesIn, 'days') : 'school starts in ' + nOf(k.feesIn, 'days')) + '</span>' + (k.school ? '<span>Homework this term: ' + k.hw + '</span>' : '') + '</div>' +
          '<div class="kid-bond" aria-label="Bond ' + k.bond + ' of 100"><span>Bond</span><div class="progress"><i style="width:' + k.bond + '%"></i></div></div>' +
          '<div class="inline"><button class="btn sm" id="kid-hw-' + i + '" data-kid="hw:' + i + '"' + (k.hwWhy ? ' disabled title="' + esc(k.hwWhy) + '"' : '') + '>📚 Homework</button><button class="btn sm" id="kid-out-' + i + '" data-kid="out:' + i + '"' + (k.outWhy ? ' disabled title="' + esc(k.outWhy) + '"' : '') + '>🎡 Outing · ' + N(L.price(S, 5000)) + '</button></div>' +
          (k.hwWhy && k.outWhy ? '<div class="why">' + esc(k.hwWhy) + '. ' + esc(k.outWhy) + '.</div>' : '') + '</div></div>';
      }).join('') + '</div><p class="note">Each child costs ' + N(L.price(S, 4000)) + ' a week for food and care. Help with homework on school nights and take them out at weekends: the report card each term follows the school, the homework and your bond.</p>';
    }
    return html + '</div>';
  }

  function fameView() {
    if (!online.db) return '';
    var city = ui.fameCity || '', all = online.fameAll || online.fame;
    var homeCity = function (r) { var h = D.HOMES[r.home]; return h ? L.districtCity(h.district) : null; };
    var rows = (city ? all.filter(function (r) { return homeCity(r) === city; }) : all).slice(0, 10);
    var html = '<div class="section"><h3>' + (city ? esc(D.CITIES[city].name) : 'Lasgidi') + ' Hall of Fame</h3>' +
      '<div class="pg-chips" style="padding:0 0 8px" role="group" aria-label="Board">' + [['', 'All cities']].concat(Object.keys(D.CITIES).map(function (k) { return [k, D.CITIES[k].name]; })).map(function (c) {
        return '<button type="button" class="pg-chip' + (c[0] === city ? ' sel' : '') + '" id="fc-' + (c[0] || 'all') + '" data-famecity="' + c[0] + '">' + esc(c[1]) + '</button>';
      }).join('') + '</div>';
    if (S) {
      var top = all.filter(function (r) { var h = D.HOMES[r.home]; return h && h.district === S.loc; }).sort(function (a, b) { return b.worth - a.worth; })[0];
      if (top) html += '<p class="note">👑 Richest in ' + esc(D.DISTRICTS[S.loc].name) + ': ' + esc(top.id === online.me ? 'you' : (online.names[top.id] && online.names[top.id].name) || 'Someone') + ', ' + N(top.worth) + '.</p>';
    }
    html += '<p class="note">Everyone this game is shared with. Each person\'s best life. Every entry is replayed move by move in your browser, and only lives that replay to the same result are ranked.' +
      (online.hidden + online.unverified ? ' ' + (online.hidden + online.unverified) + ' ' + (online.hidden + online.unverified === 1 ? 'entry failed' : 'entries failed') + ' the check and ' + (online.hidden + online.unverified === 1 ? 'is' : 'are') + ' hidden.' : '') +
      (online.pending ? ' Checking ' + online.pending + '…' : '') + '</p>';
    if (!rows.length) html += '<p class="note">' + (city && all.length ? 'No verified lives from ' + esc(D.CITIES[city].name) + ' yet. Live there and post yours.' : 'No one has posted yet. Post your life to be first.') + '</p>';
    else html += '<div class="stmt-wrap"><table class="stmt lives"><thead><tr><th>#</th><th>Lagosian</th><th>Ended as</th><th class="n">Weeks</th><th class="n">Net worth</th><th class="n">Score</th></tr></thead><tbody>' + rows.map(function (r, i) {
      var p = online.names[r.id], mine = r.id === online.me;
      var who = mine ? 'You' : (p && p.name) || 'Someone', face = photoImg(r.id, 'pphoto sm');
      var title = r.career ? D.CAREERS[r.career].titles[r.level] : 'Jobless';
      return '<tr' + (mine ? ' class="me"' : '') + '><td class="num">' + (i + 1) + '</td><td>' + face + esc(who) + ' <span class="muted">· ' + esc(D.ORIGINS[r.origin].name) + '</span>' + (r.gen > 1 ? '<span class="gen-chip">Gen ' + r.gen + '</span>' : '') + ' <span class="ver" title="Replayed and verified">✓ replayed</span>' + (r.won ? ' <span class="gain">✓ ' + esc(D.GOALS[r.goal].name) + '</span>' : '') + '</td><td>' + esc(title) + '</td><td class="n num">' + r.weeks + '</td><td class="n num">' + N(r.worth) + '</td><td class="n num"><b>' + r.score + '</b></td></tr>';
    }).join('') + '</tbody></table></div>';
    if (S && !S.replay) html += '<p class="note">This life began before verified scores, so it cannot be posted. Your next life can.</p>';
    else if (S && online.me && online.canWrite !== false) html += '<div class="inline"><button class="btn sm" id="post-fame" data-postfame="1">Post this life (' + L.fameEntry(S).score + ')</button><span class="note">' + esc(online.status) + '</span></div>';
    else if (online.status) html += '<p class="note">' + esc(online.status) + '</p>';
    return html + '</div>';
  }

  function renderToasts() {
    var el = document.getElementById('toasts');
    if (!el) return;
    el.innerHTML = ui.toasts.map(function (t) {
      if (t.alert) {
        var cr = t.alert.amt > 0;
        return '<div class="toast"><b class="' + (cr ? 'cr' : 'dr') + '">' + (cr ? 'CR' : 'DR') + ' ' + N(Math.abs(t.alert.amt)) + '</b><span>' + esc(t.alert.memo) + ' · ' + (t.alert.acct === 'bank' ? 'Bank' : 'Cash') + '</span></div>';
      }
      return '<div class="toast"><span class="msg">' + esc(locText(t.msg)) + '</span></div>';
    }).join('');
    // The toasts box is rebuilt with the page, and screen readers often stay silent for text in a box that has just
    // appeared. One lasting announcer outside #app speaks each new toast once.
    var said = renderToasts.said || (renderToasts.said = typeof WeakSet === 'function' ? new WeakSet() : null), fresh = [];
    if (said) ui.toasts.forEach(function (t) { if (t && typeof t === 'object' && !said.has(t)) { said.add(t); fresh.push(t.alert ? (t.alert.amt > 0 ? 'Credit ' : 'Debit ') + N(Math.abs(t.alert.amt)) + '. ' + t.alert.memo + ', ' + (t.alert.acct === 'bank' ? 'Bank' : 'Cash') : locText(t.msg)); } });
    if (fresh.length) srSay(fresh.map(function (x) { x = String(x || '').trim(); return /[.!?…”"')]$/.test(x) ? x : x + '.'; }).join(' '));
  }
  function srSay(text) {
    var live = document.getElementById('sr-live');
    if (!live) { live = document.createElement('div'); live.id = 'sr-live'; live.className = 'sr-only'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); document.body.appendChild(live); }
    live.textContent = ''; setTimeout(function () { live.textContent = String(text || ''); }, 60); // cleared first, so the same words said twice are heard twice
  }

  function strip() {
    var e = S.econ, chips = [];
    if (L.cityOf(S) !== 'lagos' || L.districtCity(L.homeDef(S).district) !== 'lagos') chips.push('<span class="chip">📍 ' + esc(D.CITIES[L.cityOf(S)].name) + '</span>');
    var pw = S.power ? 'Light: on' : (({ ctn: 'Load shedding', accra: 'Dumsor', kumasi: 'Dumsor', capecoast: 'Dumsor', ldn: 'Power cut', dxb: 'Power cut' })[L.cityOf(S)] || 'NEPA took light');
    chips.push('<button type="button" class="chip chip-btn' + (S.power ? '' : ' off') + '" id="chip-power" data-tab="phone" data-app="power" aria-label="' + esc(pw) + ': open the Power app">' + (S.power ? '💡 ' : '🕯️ ') + esc(pw) + ' ▾</button>');
    if (e.fuelDays) chips.push('<span class="chip off">Fuel scarcity · ' + e.fuelDays + 'd</span>');
    if (e.flood) chips.push('<span class="chip off">Flooding on the Island</span>');
    if (L.isDecember(S)) chips.push('<span class="chip">Detty December</span>');
    if (e.policy) chips.push('<span class="chip">' + esc(D.POLICIES[e.policy].name) + ' · ' + e.policyWeeks + 'w</span>');
    if (S.challenge) chips.unshift('<span class="chip off">' + esc(runName(S.challenge.id)) + ' ' + esc(S.challenge.id) + (S.over ? ' · finished' : ' · week ' + Math.min(S.challenge.weeks, L.week(S) + 1) + ' of ' + S.challenge.weeks) + '</span>');
    if (S.rentRate) {
      var due = L.minutesUntilRent(S), short = S.cash + S.bank < S.rentRate;
      chips.push('<span class="chip' + (short && due <= 2880 ? ' off' : '') + '">Rent ' + N(S.rentRate) + ' in ' + dur(due) + '</span>');
    }
    var pc = playerCount();
    return '<header class="strip' + (rdecNow() ? ' festive' : '') + '"><div class="strip-in">' +
      '<h1 class="sr-only">Lasgidi</h1><h2 class="sr-only">' + ({ do: 'Do', map: 'Map', phone: 'Phone', home: 'Home', work: 'Work', money: 'Money', me: 'Me', gist: 'Gist' }[ui.tab] || 'Home') + '</h2>' + // the page's headings for screen readers and search engines: the screens' own section titles are level 3
      '<div class="brand">' + brandWord() + '</div>' +
      '<div class="clock"><b>' + L.clockLabel(S) + '</b><span>' + 'Week ' + (L.week(S) + 1) + '</span></div>' +
      '<div class="live-users" title="Players to date, and people in the game right now"><span>👥 <b>' + fmtCount(Math.max(1, pc.total)) + '</b> player' + (Math.max(1, pc.total) === 1 ? '' : 's') + ' to date</span>' + (navigator.onLine === false ? '<span class="net-off" title="No internet: chat and other players come back when you reconnect. Your game keeps saving on this device.">📴 Offline · game still saves</span>' : '<span><i class="dot-live"></i> <b>' + fmtCount(Math.max(1, pc.now)) + '</b> live now</span>') + '</div>' +
      (S.challenge ? '' : '<button type="button" class="chip chip-btn wk-btn" id="wk-btn" data-wplay="1" title="Weekly Lagos: everyone plays the same week">🏁 Weekly Lagos</button>') +
      (isTouch() ? '<div class="chips-dd' + (ui.chipsOpen ? ' open' : '') + '"><button type="button" class="chip chip-btn" id="chips-dd" data-chipsdd="1" aria-expanded="' + !!ui.chipsOpen + '">' + (S.power ? '💡' : '🕯️') + ' ' + (S.rentRate ? 'Rent ' + dur(L.minutesUntilRent(S)) : 'Status') + ' ' + (ui.chipsOpen ? '▴' : '▾') + '</button><div class="chips">' + chips.join('') + '</div></div>' : '<div class="chips">' + chips.join('') + '</div>') +
      '<button class="chip chip-btn feed-btn" id="feed-btn" data-tab="phone" data-app="feed" aria-label="Lasgidi feed: what is happening now" title="Lasgidi feed">🌍 Feed' + ((online.spaces || []).length ? ' <i class="dot-live"></i>' : '') + '</button>' +
      '<button class="chip chip-btn" id="sound" data-sound="1" aria-pressed="' + !!prefs.sound + '">' + (prefs.sound ? 'Sound on' : 'Sound off') + '</button>' +
      '<div class="wallet"><div><small>Cash</small><b>' + N(S.cash) + '</b></div><div><small>Bank</small><b>' + N(S.bank) + '</b></div></div>' +
      '</div></header>';
  }

  // Tap a need to see what it means and what raises it here and now.
  var NEED_TIPS = { hunger: 'How full you are. It drops through the day; eat at a buka, a market or at home.', energy: 'Sleep, naps and rest bring it back. Long work and parties drain it.', fun: 'Nights out, sights, games and shows lift it.',
    social: 'Friends, chat, owambes and church or mosque raise it.', hygiene: 'Bathe at home, or freshen up at a salon or a hotel. Markets and football lower it.', stress: 'Calm: rest, parks, the beach and prayer bring calm; traffic, debt and bad news take it away.' };
  function needTip(labels, icons) {
    var k = ui.needOpen; if (!k || !labels[k]) return '';
    var good = function (a) { var f = a.fx || {}; return k === 'stress' ? -(f.stress || 0) : f[k] || 0; };
    var acts = availMemo().filter(function (a) { return !a.disabled && good(a) > 0 && !a.minigame; }).sort(function (a, b) { return good(b) - good(a); }).slice(0, 3);
    return '<div class="need-tip" role="dialog" aria-label="' + esc(labels[k]) + '"><b>' + icons[k] + ' ' + esc(labels[k]) + '</b><p>' + esc(NEED_TIPS[k]) + '</p>' +
      (acts.length ? '<div class="list">' + acts.map(function (a) { return '<div class="item"><div><h3>' + esc(locText(a.label)) + '</h3><div class="meta"><span class="gain">+' + good(a) + '</span>' + (a.price ? '<span class="cost num">' + N(a.price) + '</span>' : '') + '</div></div><button class="btn sm go" id="nt-' + esc(a.id) + '" data-act="' + esc(a.id) + '">Do</button></div>'; }).join('') + '</div>' : '<p class="note">Nothing here raises it right now. Try another district or come back later.</p>') + '</div>';
  }
  function needsView() {
    var labels = { hunger: 'Belle', energy: 'Energy', fun: 'Fun', social: 'Social', hygiene: 'Hygiene', stress: 'Calm' };
    var icons = { hunger: '🍲', energy: '⚡', fun: '🎉', social: '💬', hygiene: '🫧', stress: '😌' };
    return '<section class="needs hud" aria-label="Needs"><button type="button" class="hud-face" id="hud-face" data-tab="me" aria-label="Your ' + esc(personOf(homeCityOf())) + '"><img id="hud-avatar" width="56" height="56" alt="" aria-hidden="true"' + (hudURL ? ' src="' + hudURL + '"' : '') + '></button>' + ['hunger', 'energy', 'fun', 'social', 'hygiene', 'stress'].map(function (k) {
      var v = Math.round(k === 'stress' ? 100 - S.needs.stress : S.needs[k]);
      var cls = v < 25 ? 'low' : v < 50 ? 'mid' : '';
      return '<button type="button" class="need n-' + k + (ui.needOpen === k ? ' open' : '') + '" id="need-' + k + '" data-need="' + k + '" aria-expanded="' + (ui.needOpen === k) + '"><div class="row"><span><span class="need-ic" aria-hidden="true">' + icons[k] + '</span> ' + labels[k] + '</span><span class="num">' + v + '</span></div>' +
        '<div class="bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + v + '" aria-label="' + labels[k] + '"><i class="' + cls + '" style="width:' + v + '%"></i></div></button>';
    }).join('') + needTip(labels, icons) + moodletRow() + '</section>';
  }
  function moodletRow() {
    var ms = L.moodlets ? L.moodlets(S) : []; if (!ms.length) return '';
    return '<div class="moodlets" aria-label="Moodlets">' + ms.map(function (m) { var M = D.MOODLETS[m.id], h = Math.ceil(m.left / 60); return '<span class="moodlet' + (M.mood < 0 ? ' neg' : '') + '" title="' + esc(M.text) + '">' + M.icon + ' ' + esc(M.name) + ' <b>' + (M.mood > 0 ? '+' : '') + M.mood + '</b>' + (m.left ? '<small>' + h + 'h</small>' : '') + '</span>'; }).join('') + '</div>';
  }

  function board() {
    var isNarrow = window.matchMedia && window.matchMedia('(max-width: 899px)').matches;
    // The Map tab is the map alone, full width, on every screen: what you can do sits in its 📋 pop-up.
    if (ui.tab === 'map') return '<div class="board map-only"><section class="panel map-panel" aria-label="Map of Lagos">' + mapBlock() + '</section></div>' + bottomNav();
    var tabs = [['do', 'Do'], ['map', 'Map'], ['phone', '📱 Phone'], ['home', 'Home'], ['work', 'Work'], ['money', 'Money'], ['me', 'Me'], ['gist', 'Gist']];
    var debt = L.debts(S) > 0, unread = unreadCount();
    if (ui.tab === 'gist') markRead();
    var bar = '<div class="tabs" role="tablist">' + tabs.map(function (t) {
      return '<button class="tab' + (t[0] === 'map' ? ' tab-map' : '') + '" role="tab" id="tab-' + t[0] + '" data-tab="' + t[0] + '" aria-selected="' + (ui.tab === t[0]) + '">' + t[1] +
        (t[0] === 'money' && debt ? '<span class="dot" title="You owe money"></span>' : '') +
        (t[0] === 'phone' && unread ? '<span class="badge" aria-label="' + unread + ' unread">' + (unread > 99 ? '99+' : unread) + '</span>' : '') + '</button>';
    }).join('') + '</div>';
    var body = ({ do: doView, map: function () { return mapBlock(); }, phone: phoneView, home: houseTab, buy: buyView, work: workView, money: moneyView, me: meView, gist: gistView }[ui.tab] || doView)();
    return '<div class="board">' +
      // One map per layout: the desktop panel beside the tabs, or none on phones (the Map tab shows it).
      (isNarrow ? '' : '<section class="panel map-panel" aria-label="Map of Lagos">' + mapBlock() + '</section>') +
      '<section class="panel work-panel">' + bar + '<div class="tab-body">' + body + '</div></section></div>' + bottomNav();
  }

  /* ---------- map: the playground ---------- */
  var playground = null;
  // Map layers the viewer can switch off: place names, billboards and other players. Kept on this device.
  var LAYER_KEY = 'lasgidi.layers.v1';
  function mapLayers() { if (!ui.layers) { try { ui.layers = JSON.parse(localStorage.getItem(LAYER_KEY) || 'null'); } catch (e) {} ui.layers = ui.layers || { names: true, boards: true, players: true }; } return ui.layers; }
  // The map bar: a city picker (where you are, or ✈ Fly), Names, More (the other layers), and the letter-hunt badge.
  var CITY_ICON = { lagos: '🏙️', abuja: '🏛️', ph: '🌊', accra: '🇬🇭', kumasi: '👑', capecoast: '🏰', ibadan: '⛰️', enugu: '⛏️', calabar: '🌴', ldn: '🇬🇧', dxb: '🇦🇪', ctn: '🇿🇦' };
  // Cities this life can go to (Accra opens with rules 22).
  // Money on screen is in the money of the city you are in (₵ in Ghana, £ in London, AED in Dubai, R in Cape Town), at the
  // game's fixed rates, with an optional "≈ $" next to it (Settings). The ledger always counts in naira.
  function localOf(c) { return (D.LOCAL && c && own(D.LOCAL, c)) ? D.LOCAL[c] : null; }
  function fmtCur(v, sym, dp) {
    var a = Math.abs(v), d = dp && a < 100 && Math.round(a) !== a ? dp : 0;
    return (v < 0 ? '-' : '') + sym + a.toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function N(n) {
    var loc = localOf(S && L.cityOf(S)), out = !loc || loc.rate === 1 ? L.naira(n) : fmtCur(n / loc.rate, loc.sym, loc.dp);
    if (typeof prefs !== 'undefined' && prefs && prefs.usd && n) out += ' ≈ ' + fmtCur(n / D.USD_RATE, '$', 2);
    return out;
  }
  var money = N;
  // Engine text (goal titles, action labels, reasons, toasts) is written in naira. Abroad, amounts like ₦100k or ₦2,500
  // read in the local money. Past log lines keep their naira, since they happened where they happened.
  function locText(t) {
    if (typeof t === 'string' && t.indexOf('This Weekly Lagos is over') === 0) return 'This run is finished: tap ▶ Keep playing to carry on.';
    if (typeof t !== 'string' || t.indexOf('₦') < 0) return t;
    var loc = localOf(S && L.cityOf(S)); if (!loc || loc.rate === 1) return t;
    return t.replace(/-?₦\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m)\b)?/gi, function (m, num, unit) { var v = parseFloat(num.replace(/,/g, '')) * (unit ? (unit.toLowerCase() === 'k' ? 1e3 : 1e6) : 1); return (m.charAt(0) === '-' ? '-' : '') + N(v).replace(/ ≈.*/, ''); });
  }
  // Rules 42: things only sold in some cities show up when you are there.
  function localBuy(x) { return !(x.rules && !(S.rules >= x.rules)) && (!x.city || x.city.indexOf(L.cityOf(S)) >= 0); }
  function personOf(c) { var x = localOf(c); return x ? x.person : 'Lagosian'; }
  function peopleOf(c) { var x = localOf(c); return x ? x.people : 'Lagosians'; }
  function homeCityOf() { var h = S && D.HOMES[S.home]; return h ? L.districtCity(h.district) : (S ? L.cityOf(S) : 'lagos'); }
  function openCities() { return Object.keys(D.CITIES).filter(function (c) { return !S || !L.cityOpen || L.cityOpen(S, c); }); }
  function layerChips() {
    var l = mapLayers(), here = L.cityOf(S), h = huntNow(), hs = huntState(), got = hs.found.length, tf = L.traffic ? L.traffic(S) : null;
    var road = tf == null ? '' : tf < 1.5 ? 'Free road' : tf < 2.3 ? 'Busy roads' : 'Go-slow';
    var cityMenu = ui.cityMenu ? '<div class="mb-menu" role="menu" aria-label="Cities">' + openCities().map(function (c) {
      return '<div class="mb-row"><span>' + (CITY_ICON[c] || '📍') + ' ' + esc(D.CITIES[c].name) + '</span>' + (c === here ? '<span class="mb-here">📍 You\'re here</span>' : '<button type="button" class="btn sm go" id="mb-fly-' + c + '" data-tab="phone" data-app="travel">✈ Fly</button>') + '</div>';
    }).join('') + (road ? '<p class="mb-road"><i class="' + (tf < 1.5 ? 'ok' : tf < 2.3 ? 'mid' : 'bad') + '"></i>Traffic in town: ' + road + '</p>' : '') + '</div>' : '';
    var moreMenu = ui.moreMenu ? '<div class="mb-menu mb-more" role="group" aria-label="More map layers">' + [['boards', '🪧 Billboards'], ['players', '👥 Players']].map(function (x) {
      return '<button type="button" class="pg-chip' + (l[x[0]] ? ' sel' : '') + '" id="layer-' + x[0] + '" data-layer="' + x[0] + '" aria-pressed="' + !!l[x[0]] + '">' + x[1] + '</button>';
    }).join('') + '</div>' : '';
    return '<div class="map-bar"><div class="mb-pill" role="group" aria-label="Map">' +
      '<button type="button" class="mb-city" id="mb-city" data-citymenu="1" aria-expanded="' + !!ui.cityMenu + '">📍 ' + esc(D.CITIES[here].name) + ' <span class="chev">' + (ui.cityMenu ? '⌃' : '⌄') + '</span></button>' +
      '<button type="button" class="pg-chip' + (l.names ? ' sel' : '') + '" id="layer-names" data-layer="names" aria-pressed="' + !!l.names + '">🏷️ Names</button>' +
      '<button type="button" class="pg-chip' + (ui.moreMenu ? ' sel' : '') + '" id="mb-more" data-moremenu="1" aria-expanded="' + !!ui.moreMenu + '">▦ More</button></div>' +
      '<button type="button" class="mb-hunt" id="mb-hunt" data-tab="phone" data-app="hunt" style="--hc:' + h.color + '" title="Letter hunt: find ' + esc(h.title) + ', ' + got + ' of ' + h.pieces.length + ' found"><b>' + esc(h.title.charAt(0)) + '</b><small>' + esc(h.title) + ' ' + got + '/' + h.pieces.length + '</small></button>' +
      cityMenu + moreMenu + '</div>';
  }
  function sceneFor() {
    var banner = '';
    if (S.econ.policy) banner = D.POLICIES[S.econ.policy].name + ' is law for ' + S.econ.policyWeeks + ' more week' + (S.econ.policyWeeks === 1 ? '' : 's');
    else if (S.econ.fuelDays) banner = 'Fuel scarcity: fares are up 60%';
    else if (S.econ.flood) banner = 'Flooding on the Island today';
    else if (L.isDecember(S)) banner = 'Detty December: prices up, parties everywhere';
    return { rules: S.rules,
      city: L.cityOf(S), loc: S.loc, sel: ui.sel, home: L.homeDef(S).district, work: S.job ? D.CAREERS[S.job.id].district : null,
      hour: L.hour(S), minute: S.t % 60, t: S.t, power: S.power, gridDown: S.econ.gridDown > 0, levy: S.econ.policy === 'power',
      flood: S.econ.flood > 0, fuel: S.econ.fuelDays > 0, peers: online.peers, others: online.others, faces: mapFaces(), players: mapPlayers(), layers: mapLayers(), showBoards: ui.placeCat === 'boards', weather: L.weatherNow(S), sea: { claims: seaClaims(), mine: online.me || 'me', sel: ui.seaOpen ? seaSel() : null }, trip: ui.trip && Date.now() - ui.trip.at < 2600 ? ui.trip : null,
      clock: L.clockLabel(S), banner: banner, show: S.rules >= 43 && L.cityOf(S) === 'lagos' && L.lagoonShow ? L.lagoonShow(S) : null,
      places: ui.placeCat === 'boards' || ui.placeCat === 'homes' || ui.placeCat === 'cities' ? [] : D.PLACES.filter(function (p) { return L.districtCity(p.district) === L.cityOf(S) && (!ui.placeCat || p.type === ui.placeCat) && familyPlace(p); }), place: ui.place,
      homeId: S.home, homePaint: myPaint(), homeSel: ui.homeSel, showHomes: ui.placeCat === 'homes', residents: residentCounts(),
      myPlot: L.myPlot(S), plotSel: ui.plotSel, plotOwners: plotOwners(),
      boards: boardAdsMap(), board: ui.board, gems: gemsLeft(),
      biz: S.businesses.filter(function (b) { return b.site; }).map(function (b) { return { district: b.site, icon: D.BUSINESS_GROWTH[b.id].icon }; })
    };
  }

  // The face in the HUD: draw the full avatar off-screen, then crop the head.
  var hudOff = null, hudSmall = null, hudKey = '', hudURL = '';
  // Welcome back: when you open the game on a saved life, a card with your face, the day and your money, a big
  // Continue, and who is signed in on this device with Log out (the same two-tap sign-out as Me → Settings).
  function shortMoney(n) { var a = Math.abs(n), s0 = n < 0 ? '-' : ''; return s0 + '₦' + (a >= 1e9 ? (a / 1e9).toFixed(1).replace(/\.0$/, '') + 'bn' : a >= 1e6 ? (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'm' : a >= 1e3 ? Math.round(a / 1e3) + 'k' : Math.round(a)); }
  function mountWelcome() {
    var ov = document.getElementById('welcome-view');
    if (!ui.welcome || !S || S.over || S.japa) { if (ov) ov.remove(); return; }
    var html = '<div class="wb-card" role="dialog" aria-modal="true" aria-labelledby="wb-name"><p class="slogan">“If you can make it in Lagos, you can make it anywhere.”</p><div class="wb-who"><canvas id="welcome-avatar" width="56" height="56" aria-hidden="true"></canvas><div><h2 id="wb-name">' + esc(S.name || 'You') + '</h2><p>' + esc(L.clockLabel(S)) + ' · ' + esc(L.dateLabel(S)) + ' · ' + esc(shortMoney(S.cash + S.bank)) + '</p></div></div>' +
      '<button type="button" class="btn wb-go" id="welcome-go" data-welcomego="1">Continue</button>' +
      (ui.confirmSignout ? '<p class="wb-note">' + esc(ui.flash || '') + '</p>' : '') +
      '<div class="wb-foot"><span>Signed in as <b>@' + esc(String(S.name || 'you').replace(/\s+/g, '').toLowerCase()) + '</b></span><button type="button" class="link-btn wb-out" id="welcome-out" data-signout="1">' + (ui.confirmSignout ? 'Tap again to log out' : 'Log out') + '</button></div></div>';
    if (!ov) { ov = document.createElement('div'); ov.id = 'welcome-view'; ov.className = 'welcome-view'; document.body.appendChild(ov); }
    if (ov.getAttribute('data-html') !== html) { ov.innerHTML = html; ov.setAttribute('data-html', html); var go = document.getElementById('welcome-go'); if (go && !ui.confirmSignout) try { go.focus(); } catch (e) {} }
    var c = document.getElementById('welcome-avatar');
    if (c && window.LasgidiAvatar) try { var off = document.createElement('canvas'); window.LasgidiAvatar.draw(off, S.look || { skin: 2, hair: 0, shape: 1 }, S.outfit || {}, myExtra()); var r = off.width / 180, dpr = Math.min(2, window.devicePixelRatio || 1); c.width = 56 * dpr; c.height = 56 * dpr; c.style.width = '56px'; c.style.height = '56px'; c.getContext('2d').drawImage(off, 40 * r, 2 * r, 100 * r, 100 * r, 0, 0, c.width, c.height); } catch (e) {}
  }
  function drawHudAvatar() {
    var c = document.getElementById('hud-avatar');
    if (!c || !S || !window.LasgidiAvatar) return;
    // The face is drawn by the 3D avatar and read back from the GPU, which costs 25ms+ on every screen update.
    // Draw it once per look, outfit and accessory into a small cached canvas, and only copy that afterwards.
    var look = S.look || { skin: 2, hair: 0, shape: 1 }, outfit = S.outfit || {}, extra = myExtra(), dpr = Math.min(2, window.devicePixelRatio || 1);
    var key = JSON.stringify([look, outfit, extra, dpr, !!window.THREE, document.documentElement.classList.contains('lite')]);
    try {
      if (hudKey !== key) {
        if (!hudOff) hudOff = document.createElement('canvas');
        window.LasgidiAvatar.draw(hudOff, look, outfit, extra);
        var r = hudOff.width / 180; hudSmall = document.createElement('canvas'); hudSmall.width = hudSmall.height = 56 * dpr;
        hudSmall.getContext('2d').drawImage(hudOff, 40 * r, 2 * r, 100 * r, 100 * r, 0, 0, hudSmall.width, hudSmall.height);
        hudURL = hudSmall.toDataURL('image/png'); hudKey = key;
      }
      // An <img> with the cached picture: re-showing it on each screen update costs nothing, where copying onto a fresh canvas waited on the GPU.
      if (c.getAttribute('src') !== hudURL) c.setAttribute('src', hudURL);
    } catch (e) { hudKey = ''; /* the bars still work without a face */ }
  }

  /* ---------- first-run tour: four short tips, inline (never blocks a tap) ---------- */
  var TOUR_KEY = 'lasgidi.tour.v1';
  var TOUR = [
    ['🧭', 'Wetin I go do?', 'The advisor at the top suggests your next three moves. Tap one to do it: eat, sleep, go to work, or catch the right bus.'],
    ['🗺️', 'The map', 'Tap a district or a place to see what you can do there and how to get there. Gems, billboards, homes and other cities are all on the map.'],
    ['📱', 'Your phone', 'Messages, jobs, your bank, car dealers, the gem hunt, travel and the Hall of Fame are all in the Phone tab.'],
    ['💸', 'Money is hard', 'Rent is due every Saturday, prices rise every week, and PAYE comes off every shift. Save in the bank, buy bills, and build a business.']
  ];
  // While the first-run tour is still on, keep the map calm: no quest or government chips.
  function firstRun() { return tourStep() < TOUR.length; }
  function tourStep() { try { var v = localStorage.getItem(TOUR_KEY); return v == null ? 0 : +v; } catch (e) { return TOUR.length; } }
  function setTour(n) { try { localStorage.setItem(TOUR_KEY, String(n)); } catch (e) {} }
  // What's new: shown once after an update (after the welcome tour), with a button straight to each new thing.
  var NEWS_KEY = 'lasgidi.news.v1', NEWS = { id: '2026-11-trains', items: [
    ['⚡', 'Power app', 'Tap the light chip ("NEPA took light") to buy a gen, get it serviced, install solar or sell.', 'data-tab="phone" data-app="power"'],
    ['🌉', 'Busy bridges', 'Third Mainland, Eko, Falomo and the Lekki–Ikoyi Link are full of traffic on the map.', 'data-tab="map"'],
    ['🚆', 'Ride the train to Ibadan', 'A realistic train through the countryside, a window seat, the horn and the rails, first class and railway jobs.', 'data-tab="phone" data-app="travel"'],
    ['🏙️', 'New cities', 'Ibadan, Enugu and Calabar, each with landmarks, food, homes and jobs.', 'data-tab="phone" data-app="travel"'],
    ['🍳', 'Kitchen and wishes', 'Buy foodstuff at the market, cook at home, and earn points from daily wishes.', 'data-tab="phone" data-app="kitchen"'],
    ['📻', 'FM radio', 'Seven stations with shows; tune in and the music follows.', 'data-tab="phone" data-app="radio"']
  ] };
  function newsCard() {
    if (!S || S.challenge || tourStep() < TOUR.length || readJSON(NEWS_KEY, '') === NEWS.id) return '';
    return '<div class="section news-card" role="note"><div class="news-h"><h4>🆕 New in Lasgidi</h4><button type="button" class="link-btn" id="news-x" data-newsx="1" aria-label="Close what\'s new">✕</button></div><div class="news-list">' +
      NEWS.items.map(function (n, i) { return '<button type="button" class="news-item" id="news-' + i + '" ' + n[3] + '><span class="news-ic">' + n[0] + '</span><span><b>' + esc(n[1]) + '</b><small>' + esc(n[2]) + '</small></span></button>'; }).join('') +
      '</div><p class="note">Everything in the game is in the <a href="https://lasgidiapp.pages.dev/guide.html" target="_blank" rel="noopener">full game guide</a>.</p></div>';
  }
  // A reminder when your car or gen needs a mechanic: a gen coughing (80% worn) or broken, or a car with a high
  // breakdown risk. One card, the most urgent first, with a button straight to the fix. Hidden for 6 game hours once closed.
  function serviceCard() {
    if (!S || S.challenge || (ui.svcHide && ui.svcHide > S.t - 360)) return '';
    var P = L.powerInfo && L.powerInfo(S), g = P && P.items.filter(function (x) { return x.isGen && (x.broken || x.wear >= 80); }).sort(function (a, b) { return b.wear - a.wear; })[0];
    var car = null; (S.vehicles || []).forEach(function (v, i) { var w = L.wearInfo && L.wearInfo(S, i); if (w && w.odds >= 0.04 && (!car || w.odds > car.odds)) car = { name: D.VEHICLES[v.id].name, odds: w.odds }; });
    if (!g && !car) return '';
    var lines = [];
    if (g) lines.push('<div class="svc-line"><span>⛽</span><div><b>' + esc(g.name) + (g.broken ? ' has broken down' : ' is coughing and smoking') + '</b><small>' + (g.broken ? 'It does nothing in a cut until a technician fixes it.' : 'Book a service before it breaks.') + '</small></div><button type="button" class="btn sm go" id="svc-gen" data-tab="phone" data-app="power">Power app</button></div>');
    if (car) lines.push('<div class="svc-line"><span>🚗</span><div><b>' + esc(car.name) + ' needs a service</b><small>' + (Math.round(car.odds * 1000) / 10) + '% chance of breaking down on each trip. Ladipo in Mushin resets it.</small></div><button type="button" class="btn sm go" id="svc-car" data-tab="phone" data-app="dealers">Garage</button></div>');
    return '<div class="section svc-card" role="note"><div class="news-h"><h4>🔧 Time for a mechanic</h4><button type="button" class="link-btn" id="svc-x" data-svcx="1" aria-label="Hide this reminder">✕</button></div>' + lines.join('') + '</div>';
  }
  function tourCard() {
    var n = tourStep();
    if (n >= TOUR.length || S.challenge) return '';
    var t = TOUR[n];
    return '<div class="tour" role="note"><span class="tour-ic">' + t[0] + '</span><div><b>' + esc(t[1]) + '</b><p>' + esc(t[2]) + '</p>' +
      '<div class="inline"><button class="btn sm" id="tour-next" data-tour="' + (n + 1) + '">' + (n + 1 < TOUR.length ? 'Next (' + (n + 1) + '/' + TOUR.length + ')' : 'Got it') + '</button><button class="link-btn" id="tour-skip" data-tour="' + TOUR.length + '">Skip the tour</button></div></div></div>';
  }

  /* ---------- multiplayer life: who is here, waves, home visits, gifts ---------- */
  // A player's approved photo, unless they switched it off.
  function photoOf(id) {
    if (!id || online.photoOff[id]) return null;
    if (online.photos[id]) return online.photos[id];
    if (online.photoLazy) wantPhoto(id);
    return null;
  }
  // Website only: each player's approved photo is downloaded the first time their face is on screen, three at a time,
  // and kept for the visit. Players without a photo are remembered too, so they are asked once.
  function lazyPhotos() { return !!(window.claude && window.claude.online === 'supabase'); }
  var photoAsked = {}, photoQueue = [], photoBusy = 0;
  function wantPhoto(id) {
    if (photoAsked[id] || !online.db || id === 'me') return;
    photoAsked[id] = 1; photoQueue.push(id); pumpPhotos();
  }
  function pumpPhotos() {
    while (photoBusy < 3 && photoQueue.length) {
      var id = photoQueue.shift(); photoBusy++;
      (function (id) {
        var finish = function () { photoBusy--; pumpPhotos(); };
        try {
          online.db.doc('photo/' + id).get().then(function (d) {
            var v = d && d.exists ? d.data() : null;
            if (v && okImg(v.img)) { online.photos[id] = v.img; scheduleRender(); }
            finish();
          }, finish);
        } catch (e) { finish(); }
      })(id);
    }
  }
  function photoImg(id, cls, alt) { var p = photoOf(id); return p ? '<img class="' + (cls || 'pphoto') + '" alt="' + esc(alt || nameOf(id)) + '" src="' + p + '">' : ''; }
  var photoCache = {};
  function photoImage(id) {
    var src = photoOf(id); if (!src) return null;
    var im = photoCache[id];
    if (!im || im.src !== src) { im = photoCache[id] = new Image(); im.onload = function () { scheduleRender(); }; im.src = src; }
    return im.complete && im.naturalWidth ? im : null;
  }
  function nameOf(id) { return (online.names[id] && online.names[id].name) || 'A Lagosian'; }
  // A small public snapshot of your home for visitors; only written when it changes.
  function homeSnapshot() {
    var h = L.homeDef(S);
    return { home: S.home, items: S.items.filter(function (it) { return it.x != null; }).slice(0, 60).map(function (it) { return { id: it.id, x: it.x, y: it.y, r: it.r ? 1 : 0 }; }),
      vehicles: S.vehicles.slice(0, 24).map(function (v) { return v.id; }), party: myParty(), biz: myBiz(), at: Date.now() };
  }
  var homeTimer = null;
  function publishHome() {
    if (!online.db || !online.me || online.canWrite === false || !S || S.challenge) return;
    if (homeTimer) return;
    homeTimer = setTimeout(function () {
      homeTimer = null;
      var snap = homeSnapshot(), key = JSON.stringify([snap.home, snap.items, snap.vehicles, snap.party, snap.biz]);
      if (key === online.sentHome) return;
      online.sentHome = key;
      online.db.doc('homes/' + online.me).set(snap).catch(function () { online.sentHome = ''; });
    }, 1500);
  }
  // Check a visitor's snapshot against the game's own data before drawing it.
  function checkHome(raw) {
    if (!raw || typeof raw !== 'object' || !own(D.HOMES, raw.home) || D.HOMES[raw.home].hidden) return null;
    var h = D.HOMES[raw.home], sz = D.ROOM_SIZES[h.type] || D.ROOM_SIZES.room;
    var items = Array.isArray(raw.items) ? raw.items.slice(0, 60).filter(function (it) {
      return it && own(D.FURNITURE, it.id) && Number.isInteger(it.x) && Number.isInteger(it.y) && it.x >= 0 && it.y >= 0 && it.x < sz[0] && it.y < sz[1];
    }).map(function (it) { return { id: it.id, x: it.x, y: it.y, r: it.r ? 1 : 0 }; }) : [];
    var vehicles = Array.isArray(raw.vehicles) ? raw.vehicles.slice(0, 24).filter(function (v) { return own(D.VEHICLES, v); }).map(function (v) { return { id: v }; }) : [];
    return { home: raw.home, h: h, size: sz, items: items, vehicles: vehicles };
  }
  function peopleHere() {
    if (!online.room || !S) return '';
    var here = online.peerList.filter(function (p) { return p.d === S.loc; });
    if (!here.length) return '';
    var gifts = Object.keys(D.GIFTS);
    return '<div class="section people"><h3>👥 ' + (L.cityOf(S) === 'lagos' ? 'Lagosians' : esc(peopleOf(L.cityOf(S)))) + ' here <span class="muted">· ' + here.length + ' in ' + esc(D.DISTRICTS[S.loc].name) + '</span></h3><div class="list">' + here.slice(0, 12).map(function (p) {
      var home = checkHome(online.homes[p.by]), waved = online.waved[p.by] && Date.now() - online.waved[p.by] < 30000;
      return '<div class="item person">' + photoImg(p.by) + '<div><h3>' + esc(nameOf(p.by)) + ' <span class="pc-handle">' + esc(handleOf(p.by)) + '</span></h3>' + (home ? '<div class="meta"><span>Lives in ' + esc(home.h.name) + '</span></div>' : '') + '</div><div class="inline">' +
        '<button class="btn sm ghost" id="wave-' + esc(p.by) + '" data-wave="' + esc(p.by) + '"' + (waved ? ' disabled' : '') + '>👋 ' + (waved ? 'Waved' : 'Wave') + '</button>' +
        '<button class="btn sm ghost" id="chat-' + esc(p.by) + '" data-chatopen="' + esc(p.by) + '">💬 Chat' + (online.unread[p.by] ? ' · ' + online.unread[p.by] : '') + '</button>' + duelChip(p.by, '') +
        (home ? '<button class="btn sm ghost" id="visit-' + esc(p.by) + '" data-visit2="' + esc(p.by) + '">🏠 Visit</button>' : '') +
        '<select id="giftsel-' + esc(p.by) + '" aria-label="Gift">' + gifts.map(function (g) { return '<option value="' + g + '">' + D.GIFTS[g].icon + ' ' + esc(D.GIFTS[g].name) + ' · ' + N(L.price(S, D.GIFTS[g].price)) + '</option>'; }).join('') + '</select>' +
        '<button class="btn sm" id="gift-' + esc(p.by) + '" data-gift="' + esc(p.by) + '">🎁 Send</button></div></div>';
    }).join('') + '</div><p class="note">Gifts lift their mood; no money changes hands between lives.</p></div>';
  }
  function giftInbox() {
    var g = online.giftsIn.filter(function (x) { return !Object.prototype.hasOwnProperty.call(S.giftsOpened || {}, x.from + ':' + x.raw.at); });
    if (!g.length || S.challenge) return '';
    return '<div class="section gifts"><h3>🎁 Gifts for you</h3><div class="list">' + g.slice(0, 6).map(function (x) {
      var G = D.GIFTS[x.raw.gift];
      return '<div class="item"><div><h3>' + G.icon + ' ' + esc(G.name) + '</h3><div class="meta"><span>From ' + esc(nameOf(x.from)) + '</span></div></div><button class="btn sm" id="open-' + esc(x.from) + '" data-opengift="' + esc(x.from) + '">Open</button></div>';
    }).join('') + '</div></div>';
  }
  var visitInterior = null, home3dFailed = false;
  function visitView() {
    if (!ui.visit) return '';
    var v = checkHome(online.homes[ui.visit]);
    if (!v) { ui.visit = null; return ''; }
    var pt = partyOf(ui.visit), key = pt ? ui.visit + ':' + pt.at : '';
    var acts = pt ? '<div class="party-bar"><span>' + PARTY_KINDS[pt.kind].icon + ' You are at ' + esc(nameOf(ui.visit)) + '\'s ' + esc(PARTY_KINDS[pt.kind].name.toLowerCase()) + ' · ' + (guestsAt(ui.visit) + 1) + ' here</span>' + guestFaces(ui.visit, true) + '<div class="inline">' +
      '<button class="btn sm ghost" id="pbell" data-bell="' + esc(ui.visit) + '">🔔 Ring bell</button>' +
      Object.keys(D.PARTY_ACTS).map(function (k) { var A = D.PARTY_ACTS[k], done = Object.prototype.hasOwnProperty.call(S.partyJoins || {}, key + ':' + k);
        return '<button class="btn sm' + (done ? ' ghost' : ' go') + '" id="pact-' + k + '" data-partyact="' + k + '"' + (done ? ' disabled' : '') + '>' + A.icon + ' ' + esc(A.name) + '</button>'; }).join('') + '</div></div>' : '';
    return '<div class="section visit' + (pt ? ' party-on' : '') + '"><div class="inline" style="justify-content:space-between"><h3>🏠 ' + esc(nameOf(ui.visit)) + '\'s home · ' + esc(v.h.name) + '</h3><button class="btn sm ghost" id="visit-close" data-visit2="">Leave</button></div>' + acts + '<div class="visit-slot' + (pt && pt.planner ? ' decorated' : '') + '"></div>' +
      '<p class="note">' + v.items.length + ' pieces of furniture · ' + v.vehicles.length + ' vehicles. You can look, not touch.</p></div>';
  }
  function mountVisit() {
    if (!lateReady) { whenLate(function () { mountVisit(); }); return; } // website: scene code still downloading
    if (!ui.visit && visitInterior && visitInterior.dispose) { visitInterior.dispose(); visitInterior = null; } // the visit is over: free its 3D
    if (!ui.visit || !window.LasgidiInterior) return;
    var slot = document.querySelector('.visit-slot'), v = checkHome(online.homes[ui.visit]);
    if (!slot || !v) return;
    if (window.LasgidiHome3D && window.THREE && threeState === 'ready' && !home3dFailed && (!visitInterior || !visitInterior.is3d)) { var v3 = window.LasgidiHome3D.create({ onSelect: function () {}, onPlace: function () {} }); if (v3) visitInterior = v3; else home3dFailed = true; }
    if (!visitInterior) visitInterior = window.LasgidiInterior.create({ onSelect: function () {}, onPlace: function () {} });
    slot.appendChild(visitInterior.el);
    visitInterior.update({ size: v.size, type: v.h.type || 'room', name: v.h.name, items: v.items, vehicles: v.vehicles, sel: null, power: true, hour: 12, party: partyScene(partyOf(ui.visit), ui.visit, true),
      dark: document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) });
  }

  /* ---------- letter hunt: find the five letters of a fictional single, one hunt each real week ---------- */
  // Kept on this device only (like the passport): it pays nothing and never touches a life or its seal.
  var HUNT_KEY = 'lasgidi.hunt.v1', HUNT_HINT = 3 * 60 * 1000;
  function huntWeek() { return Math.floor((Date.now() / 864e5 + 3) / 7); }
  function huntNow() { var w = huntWeek(); return D.HUNTS[((w % D.HUNTS.length) + D.HUNTS.length) % D.HUNTS.length]; }
  function huntState() {
    var h = huntNow(), st = readJSON(HUNT_KEY, null), badges = (st && st.badges) || [];
    if (!st || st.id !== h.id || st.week !== huntWeek()) { st = { id: h.id, week: huntWeek(), found: [], since: Date.now(), badges: badges }; writeJSON(HUNT_KEY, st); }
    return st;
  }
  function placeName(id) { var p = D.PLACES.filter(function (x) { return x.id === id; })[0]; return p ? p.name : id; }
  // The letter to catch at this place, if its riddle is the one you are on.
  function huntLetterAt(pl) { var h = huntNow(), st = huntState(), k = st.found.length, pc = h.pieces[k]; return pc && pc.place === pl.id ? { ch: pc.ch, color: h.color, slot: vHash(pl.id, 77) % 8 } : null; }
  function huntCatch(pl) {
    var h = huntNow(), st = huntState(), k = st.found.length, pc = h.pieces[k];
    if (!pc || pc.place !== pl.id) return;
    if (S.loc !== pl.district) { ui.toasts.push({ msg: 'Ride to ' + pl.name + ' first, then catch the letter.', ok: false }); renderToasts(); return; }
    st.found.push(k); st.started = st.started || st.since; st.since = Date.now(); if (st.found.length >= huntNow().pieces.length) { st.doneAt = Date.now(); if (online.db && online.me) online.db.doc('huntfin/' + online.me).set(huntRow({ hunt: huntNow().id, week: huntWeek(), at: st.doneAt })).catch(function () {}); }
    var done = st.found.length >= h.pieces.length;
    if (done && st.badges.indexOf(h.id) < 0) st.badges.push(h.id);
    writeJSON(HUNT_KEY, st); play('good');
    ui.huntFound = { n: st.found.length, of: h.pieces.length, place: pl.name, title: h.title, color: h.color, ch: pc.ch, done: done }; // the full-screen moment
    ui.toasts.push({ msg: done ? '🏅 You found all of ' + h.title + '! The ' + h.title + ' crew badge is yours.' : 'You caught the ' + pc.ch + ' of ' + h.title + ' (' + st.found.length + '/' + h.pieces.length + '). Your next riddle is in the 🔤 app.', ok: true });
    render();
  }
  /* ---------- Board games: Ludo, Ayò Ọlọ́pọ́n and draughts, against the computer or other players online ----------
     A game is its seats, seed and move list (LasgidiBoards replays them). Offline games are kept on this device.
     Online, each player writes only their own record (the bg field of residents/<id>): the host's holds the table (game, seats,
     seed, open/started) and the host's moves; each guest's doc says which table they joined and holds their moves.
     Every phone merges the move lists in turn order and replays them, so an illegal move simply never counts. */
  var BG_KEY = 'lasgidi.boards.v1', bgFor = null;
  ui.bgGame = ui.bgGame || 'ludo';
  function BGL() { return window.LasgidiBoards; }
  function bgLocal() { return readJSON(BG_KEY, null); }
  function bgSaveLocal(g) { writeJSON(BG_KEY, g); }
  // The live game: an offline game (seats: 'me' or 'cpu') or the online table we sit at.
  function bgCurrent() {
    var B = BGL(); if (!B) return null;
    if (ui.bgOnline && online.bgTable) return online.bgTable;
    var g = bgLocal(); if (!g) return null;
    var st = B.replay(g.game, g.seats.length, g.seed, g.moves || []); return { offline: true, game: g.game, seats: g.seats, seed: g.seed, moves: g.moves || [], state: st, me: 0, level: g.level || 'hard' };
  }
  function bgNewOffline(game, players) {
    var seats = ['me']; for (var i = 1; i < players; i++) seats.push('cpu');
    bgSaveLocal({ game: game, seats: seats, seed: String(Date.now()) + ':' + Math.floor(Math.random() * 1e9), moves: [], level: ui.bgLevel || 'hard', at: Date.now() });
    ui.bgOnline = false; ui.bgSel = null; ui.bgRolled = false; render(); bgAiTurn();
  }
  function bgMove(m) {
    var B = BGL(), cur = bgCurrent(); if (!B || !cur || cur.state.over) return;
    var n = B.play(cur.state, m); if (!n) { ui.toasts.push({ msg: 'That move is not allowed.', ok: false }); renderToasts(); return; }
    ui.bgSel = null; ui.bgRolled = false; bgSound(cur.game, n);
    if (cur.offline) { var g = bgLocal(); g.moves.push(m); bgSaveLocal(g); render(); bgAiTurn(); }
    else bgPostMove(cur, m);
  }
  function bgSound(game, n) { try { miniSfx(n.last && (n.last.took || n.last.cap) ? 'sale' : 'hit'); } catch (e) {} }
  // The computer plays its turns one after another, with a short pause so you can follow.
  function bgAiTurn() {
    var B = BGL(), cur = bgCurrent(); if (!B || !cur || !cur.offline || cur.state.over) return;
    if (cur.seats[cur.state.turn] !== 'cpu') return;
    clearTimeout(bgAiTurn.t); bgAiTurn.t = setTimeout(function () {
      var c2 = bgCurrent(); if (!c2 || !c2.offline || c2.state.over || c2.seats[c2.state.turn] !== 'cpu') return;
      var m = B.ai(c2.state, c2.level); if (m == null) return; var n = B.play(c2.state, m); if (!n) return;
      var g = bgLocal(); g.moves.push(m); bgSaveLocal(g); bgSound(c2.game, n); if (ui.tab === 'phone' && ui.app === 'tables') render(); bgAiTurn();
    }, cur.game === 'ludo' ? 750 : 650);
  }
  // ---- online tables: each player's board record rides on their own residents/<id> doc (field bg), which every
  // player already follows; so no extra database rules are needed.
  function bgWrite(rec) {
    if (!online.db || !online.me) return Promise.reject(new Error('offline'));
    online.bgMine = rec;
    return online.db.doc('residents/' + online.me).set(residentDoc({ bg: rec }));
  }
  function bgMineRaw() { return online.bgMine ? { id: online.me, raw: online.bgMine } : null; }
  function bgSubscribeLobby() {}
  function bgRefresh() {
    online.bgOpen = (online.bgDocs || []).filter(function (d) { var r = d.raw; return r.kind === 'host' && r.open && BGL() && BGL().INFO[r.game] && Date.now() - (r.at || 0) < 3 * 3600e3; });
    if (!bgFor && online.bgMine && !bgRefresh.done) { bgRefresh.done = true; var r = online.bgMine; if ((r.kind === 'host' || r.kind === 'join') && Date.now() - (r.moved || r.at || 0) < 24 * 3600e3) { ui.bgOnline = true; bgFor = r.kind === 'host' ? online.me : r.table; } }
    bgBuild(); bgNotice(); if (ui.app === 'tables') scheduleRender(); else if (bgMyMove()) scheduleRender();
  }
  function bgSubscribeTable(host) { bgFor = host || null; bgBuild(); }
  function bgBuild() {
    var B = BGL(), host = bgFor, docs = (online.bgDocs || []).map(function (d) { return d.id === online.me && online.bgMine ? { id: d.id, raw: online.bgMine } : d; });
    if (online.bgMine && !docs.some(function (d) { return d.id === online.me; })) docs.push({ id: online.me, raw: online.bgMine });
    var H = docs.filter(function (d) { return d.id === host && d.raw && d.raw.kind === 'host'; })[0];
    if (!B || !host || !H || !B.INFO[H.raw.game]) { online.bgTable = null; return; }
    var info = B.INFO[H.raw.game], guests = docs.filter(function (d) { return d.id !== host && d.raw && d.raw.kind === 'join' && d.raw.table === host; }).sort(function (a, b) { return (a.raw.at || 0) - (b.raw.at || 0); });
    var seats = H.raw.started && Array.isArray(H.raw.seats) ? H.raw.seats.slice(0, info.max) : [host].concat(guests.map(function (g) { return g.id; })).slice(0, info.max);
    var byId = {}; docs.forEach(function (d) { byId[d.id] = d.raw; });
    var moves = [], st = B.start(H.raw.game, seats.length, H.raw.seed);
    if (H.raw.started) for (var n = 0; n < 4000 && !st.over; n++) {
      var who = seats[st.turn], list = (byId[who] && byId[who].table === host && Array.isArray(byId[who].moves)) ? byId[who].moves : [], e = list.filter(function (x) { return x && x.n === n; })[0];
      if (!e) break; var nx = B.play(st, e.m); if (!nx) break; st = nx; moves.push(e.m);
    }
    online.bgTable = { offline: false, game: H.raw.game, host: host, seats: seats, seed: H.raw.seed, started: !!H.raw.started, open: !!H.raw.open, moves: moves, state: st, me: seats.indexOf(online.me), guests: guests.length };
  }
  function bgHost(game) {
    if (!online.db || !online.me) return; var info = BGL().INFO[game];
    bgWrite({ kind: 'host', game: game, table: online.me, max: info.max, seed: String(Date.now()) + ':' + Math.floor(Math.random() * 1e9), open: true, started: false, at: Date.now(), moves: [] }).then(function () { ui.bgOnline = true; bgSubscribeTable(online.me); render(); }, function () { ui.toasts.push({ msg: 'Could not open a table right now.', ok: false }); renderToasts(); });
    ui.bgOnline = true; bgSubscribeTable(online.me);
  }
  function bgJoin(host) {
    if (!online.db || !online.me || host === online.me) return;
    bgWrite({ kind: 'join', table: host, at: Date.now(), moves: [] }).then(function () { ui.bgOnline = true; bgSubscribeTable(host); render(); }, function () { ui.toasts.push({ msg: 'Could not join that table.', ok: false }); renderToasts(); });
    ui.bgOnline = true; bgSubscribeTable(host);
  }
  function bgStart() {
    var t = online.bgTable; if (!t || t.host !== online.me) return;
    if (t.seats.length < BGL().INFO[t.game].min) { ui.toasts.push({ msg: 'Wait for at least one more player.', ok: false }); renderToasts(); return; }
    bgWrite(Object.assign({}, online.bgMine || {}, { open: false, started: true, seats: t.seats, startedAt: Date.now(), moves: [] })); bgBuild(); render();
  }
  function bgPostMove(t, m) {
    var mine = online.bgMine; if (!mine) return;
    var list = (mine.moves || []).filter(function (x) { return x.n < t.state.n; }).concat([{ n: t.state.n, m: m }]).slice(-400);
    bgWrite(Object.assign({}, mine, { moves: list, moved: Date.now() })); bgBuild(); render();
  }
  function bgLeave() {
    if (online.db && online.me && online.bgMine) bgWrite({ kind: 'left', table: '-', at: Date.now(), moves: [] });
    ui.bgOnline = false; bgSubscribeTable(null); render();
  }
  // For automated tests only: play the computer's choice for whoever's turn it is on this phone (online tables too).
  if (navigator.webdriver) window.__bgTestMove = function () { var c = bgCurrent(), B = BGL(); if (!c || !B || !myTurn(c)) return false; var m = B.ai(c.state, 'easy'); if (m == null) return false; bgMove(m); return true; };
  function bgRestore() {}
  // Your move on an online table (the 🎲 app shows a badge; a toast says so once per turn when you are elsewhere).
  function bgMyMove() { var t = online.bgTable; return !!(t && t.started && !t.state.over && t.state.turn === t.me); }
  function bgNotice() {
    var t = online.bgTable; if (!t || !t.started) return;
    var key = t.host + ':' + t.state.n;
    if (bgMyMove() && bgNotice.key !== key && !(ui.tab === 'phone' && ui.app === 'tables')) { bgNotice.key = key; var who = t.seats.filter(function (id) { return id !== online.me; }).map(function (id) { return bgName(id); }).join(', '); ui.toasts.push({ msg: '🎲 Your move in ' + BGL().INFO[t.game].name + ' against ' + who + '.', ok: true }); renderToasts(); }
    bgTally(t);
  }
  // Wins, losses and draws, per game, kept on this phone.
  var BG_STATS = 'lasgidi.bgstats.v1';
  function bgTally(cur) {
    if (!cur || !cur.state.over) return; var id = (cur.offline ? 'cpu:' : 'net:') + cur.seed + ':' + cur.seats.length, st = readJSON(BG_STATS, {}) || {};
    if ((st.seen || []).indexOf(id) >= 0) return;
    var me = cur.offline ? 0 : cur.me; if (me < 0) return; var w = cur.state.winner, g = st[cur.game] = st[cur.game] || { w: 0, l: 0, d: 0 };
    if (w === -1) g.d++; else if (w === me) g.w++; else g.l++;
    st.seen = (st.seen || []).concat([id]).slice(-60); writeJSON(BG_STATS, st);
  }
  function bgRecord() { var st = readJSON(BG_STATS, {}) || {}, B = BGL(); return ['ludo', 'ayo', 'draughts'].filter(function (k) { return st[k]; }).map(function (k) { var g = st[k]; return B.INFO[k].icon + ' ' + B.INFO[k].name + ': ' + g.w + ' won · ' + g.l + ' lost' + (g.d ? ' · ' + g.d + ' drawn' : ''); }).join('  ·  '); }
  function bgName(id, me) { if (id === 'me') return 'You'; if (id === 'cpu') return 'Computer'; if (id === online.me) return 'You'; var p = online.names[id]; return (p && p.name) || 'Player'; }
  // ---- the view
  function bgStatus(cur) {
    var B = BGL(), s = cur.state, info = B.INFO[cur.game], mineTurn = cur.offline ? cur.seats[s.turn] === 'me' : s.turn === cur.me;
    if (s.over) { var w = s.winner; return w === -1 ? 'It is a draw.' : (cur.offline ? (cur.seats[w] === 'me' ? '🏆 You win!' : 'The computer wins this one.') : (w === cur.me ? '🏆 You win!' : bgName(cur.seats[w]) + ' wins.')); }
    var who = mineTurn ? 'Your turn' : (cur.offline ? 'The computer is thinking…' : bgName(cur.seats[s.turn]) + '\'s turn');
    if (cur.game === 'ludo') { var col = s.colors[s.turn]; who += ' · ' + col.charAt(0).toUpperCase() + col.slice(1) + (mineTurn && !ui.bgRolled ? ' · tap 🎲 to roll' : ' · rolled ' + B.roll(s)); }
    if (cur.game === 'ayo') who += ' · seeds: you ' + s.store[cur.offline ? 0 : Math.max(0, cur.me)] + ', them ' + s.store[cur.offline ? 1 : 1 - Math.max(0, cur.me)];
    if (cur.game === 'draughts') who += mineTurn && B.legal(s).some(function (m) { return m.length > 2 || Math.abs(m[1] - m[0]) > 9; }) ? ' · you must jump' : '';
    return who;
  }
  function tablesView() {
    var B = BGL(); if (!B) return '<div class="section"><p class="note">Board games are loading…</p></div>';
    bgSubscribeLobby();
    var cur0 = bgCurrent(); if (cur0 && cur0.offline && cur0.seats[cur0.state.turn] === 'cpu') bgAiTurn(); if (cur0) bgTally(cur0);
    var cur = bgCurrent(), top = '', html = '<div class="section"><h3>🎲 Board games</h3><div class="seg bg-seg">' + ['ludo', 'ayo', 'draughts'].map(function (g) { return '<button type="button" class="seg-b' + (ui.bgGame === g ? ' sel' : '') + '" id="bg-pick-' + g + '" data-bgpick="' + g + '">' + B.INFO[g].icon + ' ' + esc(B.INFO[g].name) + '</button>'; }).join('') + '</div><p class="note">' + esc(B.INFO[ui.bgGame].text) + '</p>';
    var rec = bgRecord(); if (rec) html += '<p class="note">Your record: ' + esc(rec) + '</p>';
    html += '<div class="inline">' + (ui.bgGame === 'ludo' ? [2, 3, 4].map(function (k) { return '<button type="button" class="btn sm' + (k === 2 ? ' go' : '') + '" id="bg-cpu-' + k + '" data-bgcpu="' + k + '">🤖 You vs ' + (k - 1) + ' computer' + (k > 2 ? 's' : '') + '</button>'; }).join('') : '<button type="button" class="btn sm go" id="bg-cpu-2" data-bgcpu="2">🤖 Play the computer</button><button type="button" class="btn sm ghost" id="bg-level" data-bglevel="1">Level: ' + (ui.bgLevel === 'easy' ? 'easy' : 'hard') + '</button>') +
      (online.db && online.me ? '<button type="button" class="btn sm" id="bg-host" data-bghost="' + ui.bgGame + '">🌍 Open an online table</button>' : '') + '</div>';
    if (!online.db) html += '<p class="note">Playing other people needs you to be online; the computer is always here.</p>';
    html += '</div>';
    var open = (online.bgOpen || []).filter(function (d) { return d.id !== online.me; });
    if (online.db && !(ui.bgOnline && online.bgTable)) html += '<div class="section"><h3>🌍 Open tables</h3>' + (open.length ? '<div class="list">' + open.slice(0, 12).map(function (d) { var info = B.INFO[d.raw.game]; return '<div class="item"><div><h3>' + info.icon + ' ' + esc(info.name) + ' · ' + esc(bgName(d.id)) + '\'s table</h3><div class="meta"><span>Up to ' + info.max + ' players</span></div></div><button type="button" class="btn sm go" id="bg-join-' + d.id + '" data-bgjoin="' + esc(d.id) + '">Join</button></div>'; }).join('') + '</div>' : '<p class="note">No open tables right now. Open one and share the game with a friend.</p>') + '</div>';
    if (cur) {
      var s = cur.state, info2 = B.INFO[cur.game], waiting = !cur.offline && !cur.started;
      var th = '<div class="section bg-table"><div class="inline" style="justify-content:space-between"><h3>' + info2.icon + ' ' + esc(info2.name) + (cur.offline ? ' · vs computer' : ' · online') + '</h3><button type="button" class="btn sm ghost" id="bg-leave" data-bgleave="1">' + (cur.offline ? 'Close' : 'Leave table') + '</button></div>';
      if (!cur.offline) th += '<p class="note">Players: ' + cur.seats.map(function (id, k) { return esc(bgName(id)) + (cur.game === 'ludo' && cur.started ? ' (' + B.colors(cur.seats.length)[k] + ')' : ''); }).join(', ') + '</p>';
      if (waiting) th += '<p class="note">' + (cur.host === online.me ? 'Waiting for players to join. Start when everyone is in.' : 'Waiting for the host to start.') + '</p>' + (cur.host === online.me ? '<div class="inline"><button type="button" class="btn go" id="bg-start" data-bgstart="1"' + (cur.seats.length < info2.min ? ' disabled' : '') + '>▶ Start (' + cur.seats.length + ' player' + (cur.seats.length > 1 ? 's' : '') + ')</button></div>' : '');
      else {
        var mineTurn = cur.offline ? cur.seats[s.turn] === 'me' : s.turn === cur.me;
        th += '<p class="bg-status" aria-live="polite">' + esc(bgStatus(cur)) + '</p><div class="bg-wrap"><canvas id="bg-canvas" class="bg-canvas" aria-label="' + esc(info2.name) + ' board"></canvas></div>';
        if (cur.game === 'ludo' && !s.over) th += '<div class="inline bg-dice">' + (mineTurn ? (ui.bgRolled ? '<span class="bg-die">' + dieFace(B.roll(s)) + '</span>' + (B.legal(s)[0] === -1 ? '<button type="button" class="btn sm" id="bg-pass" data-bgpass="1">No move: pass</button>' : '<span class="muted">Tap a glowing token</span>') : '<button type="button" class="btn go" id="bg-roll" data-bgroll="1">🎲 Roll</button>') : (s.last ? '<span class="bg-die">' + dieFace(s.last.dice) + '</span>' : '')) + '</div>';
        if (s.over) th += '<div class="inline"><button type="button" class="btn go" id="bg-again" data-bgagain="1">↻ Play again</button></div>';
      }
      th += '</div>';
      html = th + html;
    }
    return html;
  }
  function dieFace(n) { return ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][n - 1] || '🎲'; }
  // ---- drawing
  function mountBoards() {
    var cv = document.getElementById('bg-canvas'), cur = cv && bgCurrent(); if (!cv || !cur) return;
    var w = Math.min(cv.parentNode.clientWidth || 340, 460), h = cur.game === 'ayo' ? Math.round(w * 0.42) : w, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var hits = [];
    if (cur.game === 'ayo') drawAyo(g, w, h, cur, hits); else if (cur.game === 'ludo') drawLudo(g, w, cur, hits); else drawDraughts(g, w, cur, hits);
    cv.onclick = function (ev) { var r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; for (var i = 0; i < hits.length; i++) { var H = hits[i]; if (Math.hypot(x - H.x, y - H.y) <= H.r) { H.fn(); return; } } if (cur.game === 'draughts' && ui.bgSel != null) { ui.bgSel = null; render(); } };
  }
  function myTurn(cur) { var s = cur.state; return !s.over && (cur.offline ? cur.seats[s.turn] === 'me' : s.turn === cur.me); }
  function wood(g, x, y, w, h, r, c1, c2) { var gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, c1); gr.addColorStop(1, c2); g.fillStyle = gr; rr(g, x, y, w, h, r); g.fill(); g.save(); g.clip(); g.globalAlpha = 0.12; g.strokeStyle = '#3a2210'; for (var i = 0; i < 26; i++) { g.lineWidth = 0.6 + (i % 3) * 0.5; g.beginPath(); var yy = y + (i + 0.5) * h / 26; g.moveTo(x, yy); g.bezierCurveTo(x + w * 0.3, yy + 3 * Math.sin(i), x + w * 0.6, yy - 3 * Math.cos(i), x + w, yy + 2); g.stroke(); } g.restore(); }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function ball(g, x, y, r, c) { var gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, c); gr.addColorStop(1, '#0d1a1f'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  function drawAyo(g, w, h, cur, hits) {
    var s = cur.state, me = cur.offline ? 0 : Math.max(0, cur.me), can = myTurn(cur), legal = can ? BGL().legal(s) : [];
    wood(g, 2, 2, w - 4, h - 4, 18, '#b87a46', '#7a4a24');
    var sw = w * 0.11, pitR = Math.min((w - sw * 2 - 30) / 12, h / 4.6), x0 = 12 + sw + 8, step = (w - 2 * (12 + sw + 8)) / 6;
    var rowPits = function (bottom) { var arr = []; for (var k = 0; k < 6; k++) { var idx = bottom ? me * 6 + k : (me === 0 ? 11 - k : 5 - k); arr.push(idx); } return arr; };
    var pitPos = {}; [true, false].forEach(function (bottom) { rowPits(bottom).forEach(function (idx, k) { pitPos[idx] = { x: x0 + step * (k + 0.5), y: bottom ? h * 0.72 : h * 0.28 }; }); });
    // the two stores
    [[12 + 4, 0], [w - 12 - sw - 4, 1]].forEach(function (q) { var sx = q[0], seat = q[1] === 1 ? me : 1 - me; var gr = g.createLinearGradient(sx, 0, sx + sw, 0); gr.addColorStop(0, '#5a3418'); gr.addColorStop(0.5, '#8a5a32'); gr.addColorStop(1, '#5a3418'); g.fillStyle = gr; rr(g, sx, 12, sw, h - 24, sw / 2); g.fill();
      var n = s.store[seat]; for (var i = 0; i < Math.min(n, 30); i++) ball(g, sx + sw * (0.3 + ((i * 37) % 10) / 25), 22 + ((i * 53) % 100) / 100 * (h - 44), pitR * 0.22, '#3f8f9a');
      g.fillStyle = '#fff'; g.font = '800 13px system-ui'; g.textAlign = 'center'; g.fillText(String(n), sx + sw / 2, h - 18); g.font = '600 9px system-ui'; g.fillText(seat === me ? 'YOU' : 'THEM', sx + sw / 2, 24); });
    Object.keys(pitPos).forEach(function (k) {
      var i = +k, p = pitPos[i], n = s.pits[i], lastHit = s.last && (s.last.to === i || (s.last.caps || []).indexOf(i) >= 0);
      var gr = g.createRadialGradient(p.x, p.y - pitR * 0.3, pitR * 0.1, p.x, p.y, pitR); gr.addColorStop(0, '#4a2a12'); gr.addColorStop(0.75, '#8a5530'); gr.addColorStop(1, '#a8703e'); g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, pitR, 0, Math.PI * 2); g.fill();
      if (legal.indexOf(i) >= 0) { g.strokeStyle = '#ffd400'; g.lineWidth = 3; g.stroke(); hits.push({ x: p.x, y: p.y, r: pitR, fn: function () { bgMove(i); } }); }
      else if (lastHit) { g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 2; g.stroke(); }
      for (var b = 0; b < Math.min(n, 18); b++) { var a = b * 2.4, rad = pitR * (0.18 + 0.5 * Math.sqrt(b / 18)); ball(g, p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad, pitR * 0.2, '#4fa3ae'); }
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = '700 10px system-ui'; g.textAlign = 'center'; g.fillText(String(n), p.x, p.y + pitR + (p.y > h / 2 ? 11 : -pitR * 2 - 3));
    });
  }
  // Ludo board: 15×15 squares, yards in the corners (red top-left, green top-right, yellow bottom-right, blue bottom-left).
  var LUDO_PATH = (function () { var p = [], add = function (c, r) { p.push([c, r]); }, k;
    for (k = 1; k <= 5; k++) add(k, 6); for (k = 5; k >= 0; k--) add(6, k); add(7, 0); for (k = 0; k <= 5; k++) add(8, k); for (k = 9; k <= 14; k++) add(k, 6); add(14, 7); for (k = 14; k >= 9; k--) add(k, 8);
    for (k = 9; k <= 14; k++) add(8, k); add(7, 14); for (k = 14; k >= 9; k--) add(6, k); for (k = 5; k >= 0; k--) add(k, 8); add(0, 7); add(0, 6); return p; })();
  var LUDO_HOME = { red: function (i) { return [1 + i, 7]; }, green: function (i) { return [7, 1 + i]; }, yellow: function (i) { return [13 - i, 7]; }, blue: function (i) { return [7, 13 - i]; } };
  var LUDO_YARD = { red: [0, 0], green: [9, 0], yellow: [9, 9], blue: [0, 9] }, LUDO_HEX = { red: '#e0463a', green: '#3fb05a', yellow: '#f2c200', blue: '#2f7fd8' };
  function drawLudo(g, w, cur, hits) {
    var B = BGL(), s = cur.state, cs = (w - 8) / 15, ox = 4, oy = 4, can = myTurn(cur) && ui.bgRolled, legal = can ? B.legal(s) : [];
    var cell = function (c, r, col) { g.fillStyle = col; g.fillRect(ox + c * cs + 0.5, oy + r * cs + 0.5, cs - 1, cs - 1); };
    g.fillStyle = '#f4f1e8'; rr(g, 0, 0, w, w, 10); g.fill();
    for (var r = 0; r < 15; r++) for (var c = 0; c < 15; c++) if ((r >= 6 && r <= 8) || (c >= 6 && c <= 8)) cell(c, r, '#ffffff');
    LUDO_PATH.forEach(function (q, i) { var startCol = ['red', 'green', 'yellow', 'blue'].filter(function (k) { return B.START[k] === i; })[0]; if (startCol) cell(q[0], q[1], LUDO_HEX[startCol]); else if (B.SAFE.indexOf(i) >= 0) { cell(q[0], q[1], '#e9e4d8'); g.fillStyle = '#9a8f78'; g.font = Math.round(cs * 0.7) + 'px system-ui'; g.textAlign = 'center'; g.fillText('★', ox + (q[0] + 0.5) * cs, oy + (q[1] + 0.75) * cs); } });
    Object.keys(LUDO_HOME).forEach(function (k) { for (var i = 0; i < 5; i++) { var q = LUDO_HOME[k](i); cell(q[0], q[1], LUDO_HEX[k]); } var y0 = LUDO_YARD[k]; g.fillStyle = LUDO_HEX[k]; rr(g, ox + y0[0] * cs + 1, oy + y0[1] * cs + 1, cs * 6 - 2, cs * 6 - 2, 8); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ox + (y0[0] + 3) * cs, oy + (y0[1] + 3) * cs, cs * 2.2, 0, Math.PI * 2); g.fill(); });
    var cx = ox + 7.5 * cs, cy = oy + 7.5 * cs, tri = function (ax, ay, bx, by, col) { g.fillStyle = col; g.beginPath(); g.moveTo(cx, cy); g.lineTo(ax, ay); g.lineTo(bx, by); g.closePath(); g.fill(); };
    tri(ox + 6 * cs, oy + 6 * cs, ox + 6 * cs, oy + 9 * cs, LUDO_HEX.red); tri(ox + 6 * cs, oy + 6 * cs, ox + 9 * cs, oy + 6 * cs, LUDO_HEX.green); tri(ox + 9 * cs, oy + 6 * cs, ox + 9 * cs, oy + 9 * cs, LUDO_HEX.yellow); tri(ox + 6 * cs, oy + 9 * cs, ox + 9 * cs, oy + 9 * cs, LUDO_HEX.blue);
    // tokens
    var stackAt = {};
    s.colors.forEach(function (col, seat) {
      s.tokens[seat].forEach(function (p, k) {
        var x, y;
        if (p === -1) { var y0 = LUDO_YARD[col]; x = ox + (y0[0] + 3 + (k % 2 ? 0.9 : -0.9)) * cs; y = oy + (y0[1] + 3 + (k < 2 ? -0.9 : 0.9)) * cs; }
        else if (p === 56) { x = cx + ({ red: -0.8, green: 0, yellow: 0.8, blue: 0 }[col]) * cs + (k - 1.5) * cs * 0.18; y = cy + ({ red: 0, green: -0.8, yellow: 0, blue: 0.8 }[col]) * cs; }
        else { var q = p <= 50 ? LUDO_PATH[(B.START[col] + p) % 52] : LUDO_HOME[col](p - 51), key = q[0] + ',' + q[1], nst = stackAt[key] = (stackAt[key] || 0) + 1; x = ox + (q[0] + 0.5) * cs + (nst - 1) * cs * 0.16; y = oy + (q[1] + 0.5) * cs - (nst - 1) * cs * 0.16; }
        var tr = cs * 0.38; g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(x + 1.5, y + 2.5, tr, tr * 0.7, 0, 0, Math.PI * 2); g.fill();
        var gr = g.createRadialGradient(x - tr * 0.3, y - tr * 0.4, tr * 0.1, x, y, tr); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, LUDO_HEX[col]); gr.addColorStop(1, '#222'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, tr, 0, Math.PI * 2); g.fill();
        if (seat === s.turn && legal.indexOf(k) >= 0) { g.strokeStyle = '#17181a'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, tr + 3, 0, Math.PI * 2); g.stroke(); hits.push({ x: x, y: y, r: tr + 8, fn: function () { bgMove(k); } }); }
      });
    });
  }
  function drawDraughts(g, w, cur, hits) {
    var B = BGL(), s = cur.state, me = cur.offline ? 0 : Math.max(0, cur.me), flip = me === 1, bw = w - 24, cs = bw / 8, ox = 12, oy = 12, can = myTurn(cur), legal = can ? B.legal(s) : [];
    wood(g, 0, 0, w, w, 12, '#8a4a22', '#5a2c12');
    var pos = function (i) { var r = Math.floor(i / 8), c = i % 8; if (flip) { r = 7 - r; c = 7 - c; } return { x: ox + c * cs, y: oy + r * cs }; };
    for (var i = 0; i < 64; i++) { var p = pos(i), dark = (Math.floor(i / 8) + i % 8) % 2 === 1; g.fillStyle = dark ? '#8a4f2a' : '#ecd9b0'; g.fillRect(p.x, p.y, cs, cs); }
    g.globalAlpha = 0.1; g.strokeStyle = '#000'; for (var gl = 0; gl < 40; gl++) { g.beginPath(); g.moveTo(ox, oy + gl * bw / 40); g.lineTo(ox + bw, oy + gl * bw / 40 + 2); g.stroke(); } g.globalAlpha = 1;
    var sel = ui.bgSel, prefix = sel ? sel : null, starts = {}, nexts = {};
    legal.forEach(function (m) { starts[m[0]] = 1; if (prefix && m.length > prefix.length && prefix.every(function (x, k) { return m[k] === x; })) nexts[m[prefix.length]] = m; });
    if (s.last && s.last.path) s.last.path.forEach(function (q) { var p = pos(q); g.fillStyle = 'rgba(255,212,0,.22)'; g.fillRect(p.x, p.y, cs, cs); });
    s.board.forEach(function (pc, i) {
      if (!pc) return; var p = pos(i), x = p.x + cs / 2, y = p.y + cs / 2, r = cs * 0.4, light = pc.toLowerCase() === 'w', king = pc === pc.toUpperCase();
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x + 2, y + 3, r, r * 0.9, 0, 0, Math.PI * 2); g.fill();
      var gr = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r); gr.addColorStop(0, light ? '#fff8e8' : '#c48a5a'); gr.addColorStop(1, light ? '#cdb58a' : '#5a2c12'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = light ? 'rgba(120,90,50,.55)' : 'rgba(40,18,6,.6)'; g.lineWidth = 1.5; [0.72, 0.45].forEach(function (f) { g.beginPath(); g.arc(x, y, r * f, 0, Math.PI * 2); g.stroke(); });
      if (king) { g.fillStyle = '#ffd400'; g.font = '900 ' + Math.round(cs * 0.42) + 'px system-ui'; g.textAlign = 'center'; g.fillText('♛', x, y + cs * 0.15); }
      if (starts[i] && !prefix) { g.strokeStyle = '#ffd400'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 2, 0, Math.PI * 2); g.stroke(); hits.push({ x: x, y: y, r: cs / 2, fn: function () { ui.bgSel = [i]; render(); } }); }
      if (prefix && prefix[0] === i) { g.strokeStyle = '#2fa36b'; g.lineWidth = 3.5; g.beginPath(); g.arc(x, y, r + 2, 0, Math.PI * 2); g.stroke(); }
    });
    Object.keys(nexts).forEach(function (k) { var i = +k, p = pos(i), x = p.x + cs / 2, y = p.y + cs / 2; g.fillStyle = 'rgba(47,163,107,.55)'; g.beginPath(); g.arc(x, y, cs * 0.18, 0, Math.PI * 2); g.fill();
      hits.push({ x: x, y: y, r: cs / 2, fn: function () { var np = prefix.concat([i]), full = legal.filter(function (m) { return m.length === np.length && np.every(function (x2, k2) { return m[k2] === x2; }); })[0]; if (full) { ui.bgSel = null; bgMove(full); } else { ui.bgSel = np; render(); } } }); });
    if (prefix) legal.forEach(function (m) { if (m[0] !== prefix[0] && !nexts[m[0]]) { var p = pos(m[0]); hits.push({ x: p.x + cs / 2, y: p.y + cs / 2, r: cs / 2, fn: function () { ui.bgSel = [m[0]]; render(); } }); } });
  }
  function mountHuntFound() {
    var ov = document.getElementById('hunt-found'), f = ui.huntFound;
    if (!f) { if (ov) ov.remove(); return; }
    if (ov) return;
    ov = document.createElement('div'); ov.id = 'hunt-found'; ov.className = 'hunt-found'; ov.style.setProperty('--hc', f.color); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = '<div class="hf-in"><div class="hf-ch" aria-hidden="true">' + esc(f.ch) + '</div><p class="hf-k">LETTER HUNT · PIECE ' + f.n + ' OF ' + f.of + '</p><h2>Found at ' + esc(f.place) + '</h2><p class="hf-sub">' + (f.done ? 'That is all ' + f.of + ' letters of ' + esc(f.title) + '. The crew badge is yours.' : f.n + ' of ' + f.of + '. ' + (f.of - f.n) + ' more to go: read the next riddle in the hunt card.') + '</p><button type="button" class="hf-go" id="hunt-found-ok" data-huntfound="1">' + (f.done ? 'Brilliant' : 'Keep hunting') + '</button></div>';
    document.body.appendChild(ov); try { document.getElementById('hunt-found-ok').focus(); } catch (e) {}
  }
  function huntCardCore() {
    var h = huntNow(), st = huntState(), k = st.found.length, done = k >= h.pieces.length, open = ui.huntOpen == null ? k : ui.huntOpen;
    var tiles = h.pieces.map(function (pc, i) { var got = i < k; return '<div class="hunt-tile' + (got ? ' got' : '') + '" style="--hc:' + h.color + '">' + (got ? '<b>' + esc(pc.ch) + '</b><small>' + esc(placeName(pc.place)) + '</small><button class="btn sm ghost" id="hunt-share-' + i + '" data-copytext="' + esc('I found the ' + pc.ch + ' of ' + h.title + ' at ' + placeName(pc.place) + ' in Lasgidi 🔥') + '">Share</button>' : '<span>?</span>') + '</div>'; }).join('');
    var rows = h.pieces.map(function (pc, i) {
      if (i < k) return '';
      var cur = i === k, isOpen = cur && open === i, left = Math.max(0, HUNT_HINT - (Date.now() - st.since));
      var head = '<button type="button" class="hunt-row-h" id="hunt-row-' + i + '" data-huntrow="' + i + '"' + (cur ? '' : ' disabled') + ' aria-expanded="' + isOpen + '"><span class="hunt-dot"></span><span><small>PIECE ' + (i + 1) + ' OF ' + h.pieces.length + '</small><b>' + (cur ? (isOpen ? 'The riddle' : 'Tap to read the riddle') : 'Find piece ' + i + ' first') + '</b></span><span class="chev">' + (isOpen ? '⌃' : '⌄') + '</span></button>';
      var body = isOpen ? '<div class="hunt-row-b"><p class="hunt-riddle">“' + esc(pc.riddle) + '”</p>' + (left > 0 ? '<p class="note">🔒 A hint opens in ' + Math.floor(left / 60000) + ':' + String(Math.floor(left / 1000) % 60).padStart(2, '0') + '</p>' : '<p class="note">💡 Hint: it is at <b>' + esc(placeName(pc.place)) + '</b>.</p>' + (function () { var p = D.PLACES.filter(function (x) { return x.id === pc.place; })[0]; return p ? '<div class="inline">' + (S.loc === p.district ? '<button class="btn sm go" id="hunt-walk" data-venue="' + p.id + '">🚪 Walk in</button>' : '<button class="btn sm go" id="hunt-go" data-tripto="' + p.district + '" data-tab="map">Go there</button>') + '</div>' : ''; })()) + '</div>' : '';
      return '<div class="hunt-row' + (cur ? ' cur' : '') + '" style="--hc:' + h.color + '">' + head + body + '</div>';
    }).join('');
    return '<div class="hunt" style="--hc:' + h.color + '"><div class="hunt-h"><span class="hunt-logo">' + esc(h.title.charAt(0)) + '</span><div><h3>Find ' + esc(h.title) + '</h3><small>' + esc(h.artist) + '\'s new single is out now 🔥</small></div></div>' +
      '<button type="button" class="hunt-listen" id="hunt-listen" data-huntlisten="1"><span class="hunt-play">▶</span><span><b>Listen to ' + esc(h.title) + '</b><small>In the game, made in your browser (turn 🔊 sound on)</small></span></button>' +
      '<p class="note">Five letters of <b>' + esc(h.title) + '</b> are hidden around Lagos. Solve a riddle, go there, and catch the letter when it glows (tap it, or walk into it).</p>' +
      '<div class="hunt-tiles">' + tiles + '</div>' + (done ? '<p class="hunt-done">🏅 You found every letter. The ' + esc(h.title) + ' crew badge is yours. A new hunt starts next week.</p>' : rows) +
      (st.badges.length ? '<p class="note">Your crew badges: ' + st.badges.map(function (b) { var hh = D.HUNTS.filter(function (x) { return x.id === b; })[0]; return hh ? '<span class="hunt-badge" style="--hc:' + hh.color + '">' + esc(hh.title) + '</span>' : ''; }).join(' ') + '</p>' : '') + '</div>';
  }
  // Your hunt crew: friends from the game help with riddles; their progress shows live. Prizes by how fast you finish.
  var CREW_KEY = 'lasgidi.crew.v1';
  function huntCard() {
    var h = huntNow(), st = huntState(), crew = (readJSON(CREW_KEY, []) || []).filter(function (x) { return typeof x === 'string'; }).slice(0, 12), peers = {};
    (online.peerList || []).forEach(function (p) { peers[p.by] = p; });
    var dots = function (n) { var o = ''; for (var i = 0; i < h.pieces.length; i++) o += '<i class="' + (i < n ? 'on' : '') + '"></i>'; return '<span class="crew-dots">' + o + '</span>'; };
    var row = function (id, me) { var n = me ? st.found.length : peers[id] && peers[id].hk && peers[id].hk.split(':')[0] === h.id ? +peers[id].hk.split(':')[1] : null; return '<div class="crew-row' + (me ? ' me' : '') + '"><span class="crew-av">' + (photoImg(me ? online.me : id) || '🙂') + '</span><div><b>' + esc(me ? handleOf(online.me || 'me') + ' (you)' : handleOf(id)) + '</b>' + dots(n || 0) + '</div><span class="muted">' + (n == null ? (peers[id] ? 'not started' : 'offline') : n + '/' + h.pieces.length) + '</span>' + (!me && peers[id] ? '<button type="button" class="btn sm ghost" data-chatopen="' + esc(id) + '">Ask</button>' : '') + (!me ? '<button type="button" class="link-btn" data-crewdel="' + esc(id) + '" aria-label="Remove">✕</button>' : '') + '</div>'; };
    var pick = ui.crewPick ? '<div class="crew-pick">' + ((online.peerList || []).filter(function (p) { return crew.indexOf(p.by) < 0 && !online.muted[p.by]; }).slice(0, 20).map(function (p) { return '<button type="button" class="btn sm ghost" data-crewadd="' + esc(p.by) + '">＋ ' + esc(handleOf(p.by)) + '</button>'; }).join('') || '<p class="note">Nobody online to add right now.</p>') + '</div>' : '';
    var fin = (online.huntfin || []).filter(function (r) { return r.hunt === h.id && r.week === huntWeek() && r.at > 0; }).sort(function (a, b) { return a.at - b.at; });
    var myRank = online.me ? fin.map(function (r) { return r.id; }).indexOf(online.me) + 1 : 0;
    var tiers = [['📦', 'Big box', '1st – 5th to finish'], ['🎁', 'Small box', '6th – 10th'], ['🛍️', 'Pack', '11th – 20th']];
    var won = myRank ? (myRank <= 5 ? 0 : myRank <= 10 ? 1 : myRank <= 20 ? 2 : -1) : -1;
    return huntCardCore() +
      '<div class="crew"><div class="crew-h"><b>👥 Your hunt crew</b>' + (online.room ? '<span class="crew-live"><i class="dot-live"></i> Live</span>' : '') + '</div><p class="note">Ask anyone in your crew for help with a riddle. As many friends as you like.</p>' +
      row(null, true) + crew.map(function (id) { return row(id, false); }).join('') + (crew.length ? '' : '<p class="note crew-none">No one yet. Bring your friends in 👇</p>') +
      '<div class="inline crew-acts"><button type="button" class="btn ghost" data-crewpick="1">👥 From the game</button><button type="button" class="btn crew-inv" data-copytext="' + esc('Join my ' + h.title + ' letter hunt on Lasgidi! Find the 5 letters hidden around Lagos with me. https://lasgidiapp.pages.dev/') + '">🔗 Invite link</button></div>' + pick +
      '<p class="note">Only friends you bring in through the game show their progress here.</p></div>' +
      '<div class="crew-prizes"><b>The 20 prizes</b><small>' + (myRank ? (won >= 0 ? 'You finished #' + myRank + ': the ' + tiers[won][1] + ' is yours!' : 'You finished #' + myRank + '.') : st.found.length >= h.pieces.length ? 'Finished! Your place shows when you are online.' : 'Your number shows when you finish') + '</small><div class="crew-tiers">' + tiers.map(function (t, i) { return '<div class="crew-tier' + (won === i ? ' won' : '') + '"><span>' + t[0] + '</span><b>' + t[1] + '</b><small>' + t[2] + '</small></div>'; }).join('') + '</div>' + (fin.length ? '<div class="crew-board">' + fin.slice(0, 20).map(function (r, i) { return '<div class="' + (r.id === online.me ? 'me' : '') + '"><span>#' + (i + 1) + '</span><b>' + esc(r.id === online.me ? 'You' : handleOf(r.id)) + '</b><small>' + (i < 5 ? '📦' : i < 10 ? '🎁' : '🛍️') + '</small></div>'; }).join('') + '</div>' : '') + '</div>';
  }

  /* ---------- daily gem hunt ---------- */
  function gemToday() { return L.gemDayId(new Date()); }
  function gemsLeft() {
    if (!S || S.challenge) return [];
    var id = gemToday(), got = L.gemsFound(S, id);
    return L.gemsFor(id).map(function (g, n) { return { place: g.place, district: g.district, n: n }; }).filter(function (g) { return got.indexOf(g.n) < 0; });
  }
  // The clue for a gem: the place's own description with its name hidden.
  function gemClue(pl) {
    var txt = String(pl.text || pl.name), words = pl.name.replace(/\(.*?\)/g, '').split(/[\s,–-]+/).filter(function (w) { return w.length > 3; });
    words.forEach(function (w) { txt = txt.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…'); });
    return (txt.match(/^[\s\S]*?[.!?](?=\s|$)/) || [txt])[0].slice(0, 140); // the first sentence (no lookbehind: older iPhones)
  }
  var GEM_SEEN = 'lasgidi.gemseen.v1', GEM_HINT = 5 * 60 * 1000;
  function gemCard() {
    if (!S || S.challenge) return '';
    var id = gemToday(), gems = L.gemsFor(id), got = L.gemsFound(S, id), prize = L.nextGemPrize(S, id), next = gems.map(function (g, n) { return n; }).filter(function (n) { return got.indexOf(n) < 0; })[0];
    var seen = readJSON(GEM_SEEN, {}); if (!seen[id] && next != null) { seen = {}; seen[id] = {}; } if (seen[id] && next != null && !seen[id][next]) { seen[id][next] = Date.now(); writeJSON(GEM_SEEN, seen); }
    var now = new Date(), mid = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1), left = mid - now.getTime(), hh = Math.floor(left / 3600000), mm = Math.floor(left / 60000) % 60;
    var html = '<div class="section gem-card gem2"><div class="gem-h"><span class="gem-ic">💎</span><div><h3>Daily gem hunt</h3><small>New gems in ' + (hh ? hh + 'h ' : '') + mm + 'm</small></div><span class="gem-count">' + got.length + '/' + gems.length + '</span></div>';
    if (next != null) {
      var g = gems[next], pl = D.PLACES.filter(function (x) { return x.id === g.place; })[0], since = seen[id] && seen[id][next] || Date.now(), hl = Math.max(0, GEM_HINT - (Date.now() - since)), here = S.loc === g.district;
      html += '<div class="gem-clue"><small>TODAY\'S CLUE · GEM ' + (next + 1) + ' OF ' + gems.length + '</small><p>“' + esc(gemClue(pl)) + '”</p>' +
        (hl > 0 ? '<p class="note">🔒 A hint opens in ' + Math.floor(hl / 60000) + ':' + String(Math.floor(hl / 1000) % 60).padStart(2, '0') + '</p>' : '<p class="note">💡 Hint: somewhere in <b>' + esc(D.DISTRICTS[g.district].name) + '</b>' + (here ? ': it is <b>' + esc(pl.name) + '</b>.' : '.') + '</p>') +
        '<div class="inline">' + (here ? '<button class="btn sm go" id="gem-' + next + '" data-gem="' + next + '">💎 Pick it up</button><button class="btn sm ghost" id="gemwalk-' + next + '" data-venue="' + pl.id + '">🚪 Walk in (it sparkles)</button>' : hl > 0 ? '' : '<button class="btn sm ghost" id="gemgo-' + next + '" data-tripto="' + g.district + '" data-tab="map">Go there</button>') + '</div></div>';
      html += '<p class="note">Work out where it is, go there, and it sparkles. Each gem you find today pays more than the last.</p>';
    } else html += '<p class="gem-done">✅ You found all five today. New gems at midnight (UTC).</p>';
    html += '<div class="gem-tiers">' + [3000, 5000, 8000, 12000, 20000].map(function (v, i) { return '<div class="gem-tier' + (i < got.length ? ' got' : i === got.length ? ' cur' : '') + '"><small>' + ['1st', '2nd', '3rd', '4th', '5th'][i] + '</small><b>' + N(L.price(S, v)) + '</b></div>'; }).join('') + '</div>';
    if (got.length) html += '<p class="note">Found today: ' + got.map(function (n) { var pl = D.PLACES.filter(function (x) { return x.id === gems[n].place; })[0]; return '✅ ' + esc(pl.name); }).join(' · ') + '</p>';
    return html + '</div>';
  }

  /* ---------- billboards ---------- */
  // Live paid ads for a board, newest first, at most 3; each person has one ad at a time.
  function paidAds(boardId) {
    var now = Date.now();
    return online.ads.map(function (d) { var a = L.checkAd(d.raw, now); return a && a.board === boardId ? Object.assign(a, { by: d.id }) : null; })
      .filter(Boolean).sort(newestFirst).slice(0, 3);
  }
  // Sponsored ads are written only by the artifact's owner and editors; still shown with care.
  function sponsoredAds(boardId) {
    var now = Date.now();
    return online.sponsored.filter(function (r) {
      return r && r.board === boardId && typeof r.title === 'string' && r.title.length <= 40 && typeof r.until === 'number' && r.until > now;
    }).map(function (r) {
      var c = D.AD_COLORS[r.color] || D.AD_COLORS[1];
      return { emoji: '📣', text: r.title, line2: typeof r.line2 === 'string' ? r.line2.slice(0, 60) : '', url: typeof r.url === 'string' && /^https:\/\//.test(r.url) ? r.url : null, color: c, sponsored: true, paid: true, until: r.until };
    });
  }
  function psaFor(i) {
    var a = D.PSAS[i % D.PSAS.length], b = D.PSAS[(i + 3) % D.PSAS.length];
    return [a, b].map(function (p, j) { return { emoji: p.emoji, text: p.text, color: D.AD_COLORS[j ? 2 : 1], psa: true }; });
  }
  function pictureAds(boardId) {
    var now = Date.now();
    return online.adimg.map(function (d) { var a = L.checkPictureAd(d.raw, online.adpaid[d.id], now); return a && a.board === boardId ? Object.assign(a, { by: d.id, paid: true, picture: true, text: 'Picture ad', color: D.AD_COLORS[0], emoji: '🖼️' }) : null; })
      .filter(Boolean).sort(newestFirst).slice(0, 3);
  }
  function sponsoredPictures(boardId) {
    var now = Date.now();
    return online.sponsored.filter(function (r) { return r && r.board === boardId && typeof r.until === 'number' && r.until > now && r.until < now + 31 * 24 * 3600e3 && typeof r.img === 'string' && r.img.length <= L.PIC_MAX && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/]+={0,2}$/.test(r.img); })
      .map(function (r) { return { img: r.img, text: 'Sponsored', color: D.AD_COLORS[1], emoji: '📣', sponsored: true, paid: true, picture: true, until: r.until }; });
  }
  function adsForBoard(id, i) {
    var paid = sponsoredPictures(id).concat(sponsoredAds(id), pictureAds(id), paidAds(id).map(function (a) { return Object.assign(a, { paid: true }); }));
    return paid.length ? paid : psaFor(i);
  }
  function boardAdsMap() {
    var m = {};
    D.BILLBOARDS.forEach(function (b, i) { m[b.id] = adsForBoard(b.id, i); });
    return m;
  }
  function myAd() {
    var now = Date.now();
    for (var i = 0; i < online.ads.length; i++) if (online.ads[i].id === online.me) return L.checkAd(online.ads[i].raw, now);
    return null;
  }
  function adPreview(a, big) {
    if (a.img) return '<div class="ad ad-pic' + (big ? ' big' : '') + '"><img src="' + esc(a.img) + '" alt="Picture ad" width="320" height="160"></div>';
    return '<div class="ad' + (big ? ' big' : '') + '" style="background:' + a.color.bg + ';color:' + a.color.fg + '"><span class="ad-e">' + a.emoji + '</span><span class="ad-t">' + esc(a.text) +
      (a.line2 ? '<small>' + esc(a.line2) + '</small>' : '') + '</span></div>';
  }

  function boardView(id) {
    var b = D.BILLBOARDS.filter(function (x) { return x.id === id; })[0];
    if (!b) return '';
    var i = D.BILLBOARDS.indexOf(b), ads = adsForBoard(id, i), paid = ads.filter(function (a) { return a.paid; });
    var html = '<div class="inline" style="justify-content:space-between"><h3>Billboard · ' + esc(b.name) + '</h3><button class="btn sm ghost" id="close-board" data-closeboard="1">Close</button></div>' +
      '<p class="note">' + (paid.length ? '<span class="onair">ON AIR</span> ' + paid.length + ' ad' + (paid.length === 1 ? '' : 's') + ' take turns, 15 s each.' : 'No paid ads right now, so it shows public-service messages.') + ' <span class="ad-tag">Player ads</span> Ads are made by players with game money, not real brands or investments.</p>' +
      '<div class="ads">' + ads.map(function (a) {
        var who = a.sponsored ? 'Sponsored' : a.psa ? 'Public service' : (a.by === online.me ? 'Your ad' : ((online.names[a.by] && online.names[a.by].name) || 'A Lagosian'));
        var left = a.until ? Math.max(1, Math.round((a.until - Date.now()) / 3600e3)) + 'h left' : '';
        return '<div class="ad-card">' + adPreview(a, true) + '<div class="meta"><span>' + esc(who) + '</span>' + (left ? '<span>' + left + '</span>' : '') +
          (a.url ? '<a class="btn sm ghost" href="' + esc(a.url) + '" target="_blank" rel="noopener sponsored">Visit</a>' : '') + '</div></div>';
      }).join('') + '</div>';
    html += composerView(b, paid);
    html += pictureComposer(b);
    if (online.canEdit) html += reviewQueue();
    return html;
  }

  /* ---------- picture ads ---------- */
  function myPicture() {
    var now = Date.now(), mine = online.adimg.filter(function (d) { return d.id === online.me; })[0];
    return { approved: mine ? mine.raw : null, live: mine ? L.checkPictureAd(mine.raw, online.adpaid[online.me], now) : null };
  }
  function pictureComposer(b) {
    if (!online.db || !online.me || online.canWrite === false) return '';
    var plan = ui.ad.plan || 'day', mp = myPicture(), rv = online.myReview, html = '<div class="section"><h3>Picture ad</h3>';
    html += '<p class="note">Upload your own picture: a flyer, a product, your business. ' + (online.canEdit ? 'As an editor, you can post it straight away as a sponsored ad, or send it through review like everyone else.' : 'The owner reviews every picture before it can go up. You pay only after it is approved.') + '</p>';
    if (mp.live) html += '<p class="note"><span class="onair">ON AIR</span> Your picture is up at ' + esc(boardName(mp.live.board)) + ' for ' + Math.max(1, Math.round((mp.live.until - Date.now()) / 3600e3)) + ' more hours.</p>';
    else if (mp.approved && rv && rv.sub === mp.approved.sub) {
      var q = L.boardQuote(S, mp.approved.board, mp.approved.plan);
      html += adPreview({ img: mp.approved.img }, true) + '<div class="inline"><span class="gain">Approved for ' + esc(boardName(mp.approved.board)) + ' · ' + esc(D.AD_PLANS[mp.approved.plan].name) + '.</span><button class="btn go" id="pic-pay" data-picpay="1"' + (S.cash + S.bank < q || S.over ? ' disabled' : '') + '>Pay ' + N(q) + ' to go live</button></div>';
    } else if (rv && rv.status === 'rejected') html += '<p class="note cost">Your last picture was not approved. You can try a different one.</p>';
    else if (rv && !rv.status) html += adPreview({ img: rv.img }, true) + '<p class="note">Waiting for the owner to review your picture for ' + esc(boardName(rv.board)) + '.</p>';
    html += '<label class="label" for="ad-file">Choose a picture</label><input type="file" id="ad-file" accept="image/jpeg,image/png,image/webp">';
    if (ui.picDraft) {
      html += adPreview({ img: ui.picDraft }, true) + '<p class="note">Cropped to fit the board. Runs ' + esc(D.AD_PLANS[plan].name) + ' at ' + esc(b.name) + ' (pick the length above), ' + N(L.boardQuote(S, b.id, plan)) + ' once approved.</p>' +
        '<div class="inline"><button class="btn" id="pic-submit" data-picsubmit="' + b.id + '">Send for review</button>' +
        (online.canEdit ? '<button class="btn ghost" id="pic-sponsor" data-picsponsor="' + b.id + '">Post now as sponsored</button>' : '') + '</div>';
    }
    if (online.picStatus) html += '<p class="note">' + esc(online.picStatus) + '</p>';
    return html + '</div>';
  }
  function reviewQueue() {
    var q = online.adreview.filter(function (r) { return r.raw && typeof r.raw.img === 'string' && /^data:image\/(jpeg|png);base64,/.test(r.raw.img) && r.raw.img.length <= L.PIC_MAX; });
    var html = '<div class="section"><h3>Review picture ads <span class="muted">· ' + q.length + ' waiting</span></h3>';
    if (!q.length) return html + '<p class="note">Nothing to review.</p></div>';
    return html + '<div class="list">' + q.map(function (r) {
      var who = (online.names[r.id] && online.names[r.id].name) || 'A Lagosian', P = own(D.AD_PLANS, r.raw.plan) ? D.AD_PLANS[r.raw.plan] : null;
      return '<div class="item review">' + adPreview({ img: r.raw.img }, false) + '<div><h3>' + esc(who) + '</h3><div class="meta"><span>' + esc(boardName(r.raw.board)) + '</span><span>' + esc(P ? P.name : '') + '</span></div>' +
        '<div class="inline"><button class="btn sm" id="rv-ok-' + esc(r.id) + '" data-rvok="' + esc(r.id) + '" data-seen="' + seenHash(r.raw) + '">Approve</button><button class="btn sm ghost" id="rv-no-' + esc(r.id) + '" data-rvno="' + esc(r.id) + '">Reject</button></div></div></div>';
    }).join('') + '</div></div>';
  }
  // Read a picked file, crop it to the board's 2:1 shape and re-encode as JPEG.
  function preparePicture(file, aspect) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) return reject(friendly('Pick a JPEG, PNG or WebP picture under 15 MB.'));
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var ar = aspect || 2, W = ar >= 1 ? 320 : Math.round(320 * ar), H = ar >= 1 ? Math.round(320 / ar) : 320, c = document.createElement('canvas'); c.width = W; c.height = H;
        var g = c.getContext('2d'), r = Math.max(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * r, h = im.naturalHeight * r;
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
        URL.revokeObjectURL(url);
        var q = 0.8, out = c.toDataURL('image/jpeg', q);
        while (out.length > L.PIC_MAX - 2000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        if (out.length > L.PIC_MAX - 2000) return reject(friendly('That picture is too detailed to fit. Try a simpler one.'));
        resolve(out);
      };
      im.onerror = function () { URL.revokeObjectURL(url); reject(friendly('That file could not be read as a picture.')); };
      im.src = url;
    });
  }
  function randSub() { var a = 'abcdefghijklmnopqrstuvwxyz0123456789', o = ''; for (var i = 0; i < 12; i++) o += a[Math.floor(Math.random() * a.length)]; return o; }
  // Messages written for players; anything else (an error from the online service) is replaced by the game's own wording.
  function friendly(m) { var e = new Error(m); e.friendly = true; return e; }
  function picWriteError(err) { return err && err.code === 'invalid_argument' ? 'The board refused it: posting is not open to you yet.' : 'It could not be saved. Try again in a moment.'; }

  function composerView(b, paid) {
    var plan = ui.ad.plan || 'day', cost = L.boardQuote(S, b.id, plan), mine = myAd(), sub = adSub(), others = paid.filter(function (a) { return !a.sponsored && a.by !== online.me; }).length;
    var html = '<div class="section"><h3>Put your ad here</h3>';
    if (!online.db || !online.me) return html + '<p class="note">Billboards are shared with everyone you share Lasgidi with. They work when you are online.</p></div>';
    if (online.canWrite === false) return html + '<p class="note">You can see the boards but not post yet.</p></div>';
    if (others >= 3) return html + '<p class="note">This board is full. Try another one.</p></div>';
    var ad = ui.ad, slogans = L.adSlogans(S);
    if (!slogans.some(function (x) { return x.code === ad.slogan; })) ad.slogan = slogans[0].code;
    var preview = { emoji: D.AD_EMOJI[ad.emoji], text: L.sloganText(ad.slogan), color: D.AD_COLORS[ad.color] };
    html += '<p class="note">Pick an emoji, a slogan, a colour and how long it runs. Busier boards cost more' + (b.traffic ? ' (this one is ×' + b.traffic + ')' : '') + ', and longer runs are cheaper per day. Paid in in-game naira; time runs in real hours. You can have one ad up at a time' + (mine ? '; posting here replaces your ad at ' + esc(D.BILLBOARDS.filter(function (x) { return x.id === mine.board; })[0].name) : '') + '.</p>' +
      adPreview(preview, true) +
      '<div class="pick" role="group" aria-label="Emoji">' + D.AD_EMOJI.map(function (e, i) { return '<button type="button" class="pick-e' + (i === ad.emoji ? ' on' : '') + '" id="ade-' + i + '" data-ademoji="' + i + '" aria-pressed="' + (i === ad.emoji) + '">' + e + '</button>'; }).join('') + '</div>' +
      '<label class="label" for="ad-slogan">Slogan</label><select id="ad-slogan" data-adslogan="1">' + slogans.map(function (x) { return '<option value="' + esc(x.code) + '"' + (x.code === ad.slogan ? ' selected' : '') + '>' + esc(x.text) + '</option>'; }).join('') + '</select>' +
      '<div class="pick" role="group" aria-label="Colour">' + D.AD_COLORS.map(function (c, i) { return '<button type="button" class="pick-c' + (i === ad.color ? ' on' : '') + '" id="adc-' + i + '" data-adcolor="' + i + '" aria-pressed="' + (i === ad.color) + '" aria-label="Colour ' + (i + 1) + '" style="background:' + c.bg + ';color:' + c.fg + '">Aa</button>'; }).join('') + '</div>' +
      '<div class="label">How long</div><div class="pg-chips" style="padding:0">' + Object.keys(D.AD_PLANS).map(function (k) {
        var P = D.AD_PLANS[k], q = L.boardQuote(S, b.id, k);
        return '<button type="button" class="pg-chip' + (k === plan ? ' sel' : '') + '" id="adp-' + k + '" data-adplan="' + k + '">' + P.name + ' · ' + naira(q) + (P.days > 1 ? ' (' + naira(Math.round(q / P.days / 500) * 500) + '/day)' : '') + '</button>';
      }).join('') + '</div>' +
      '<label class="ad-sub"><input type="checkbox" id="ad-renew"' + (ui.ad.renew ? ' checked' : '') + '> Subscribe: renew automatically when it runs out (charged each time you open the game after it ends)</label>' +
      (sub ? '<p class="note">Subscribed: ' + esc(D.AD_PLANS[sub.plan].name) + ' at ' + esc(boardName(sub.board)) + '. <button type="button" class="link-btn" id="ad-unsub" data-adunsub="1">Cancel subscription</button></p>' : '') +
      '<div class="inline"><button class="btn go" id="ad-post" data-adpost="' + b.id + '"' + (S.cash + S.bank < cost || S.over ? ' disabled' : '') + '>Rent this board · ' + naira(cost) + '</button>' +
      (S.cash + S.bank < cost ? '<span class="why">You need ' + naira(cost - S.cash - S.bank) + ' more.</span>' : '') +
      (online.status ? '<span class="note">' + esc(online.status) + '</span>' : '') + '</div>';
    return html + '</div>';
  }
  function naira(n) { return N(n); }

  // Ad subscription: kept in this browser only; renews when the game is open after the ad ends.
  var ADSUB_KEY = 'lasgidi.adsub.v1';
  function adSub() {
    try { var v = JSON.parse(localStorage.getItem(ADSUB_KEY) || 'null'); return v && D.AD_PLANS[v.plan] && boardName(v.board) ? v : null; } catch (e) { return null; }
  }
  function setAdSub(v) { try { if (v) localStorage.setItem(ADSUB_KEY, JSON.stringify(v)); else localStorage.removeItem(ADSUB_KEY); } catch (e) {} }
  function boardName(id) { var b = D.BILLBOARDS.filter(function (x) { return x.id === id; })[0]; return b ? b.name : ''; }
  var renewTried = false;
  function maybeRenewAd() {
    var sub = adSub();
    if (renewTried || !sub || !S || S.over || S.challenge || !online.db || !online.me || online.canWrite === false || myAd()) return;
    renewTried = true;
    var keep = ui.ad;
    ui.ad = { emoji: sub.emoji, slogan: sub.slogan, color: sub.color, plan: sub.plan, renew: true };
    postAd(sub.board).then(function (res) {
      ui.ad = keep;
      run(function () { return res.ok ? { ok: true, msg: 'Ad subscription renewed at ' + boardName(sub.board) + '.' } : { ok: false, msg: 'Ad subscription not renewed: ' + res.msg }; });
    });
  }

  function postAd(boardId) {
    var ad = ui.ad, plan = ad.plan || 'day';
    var res = L.rentBoard(S, boardId, plan);
    if (!res.ok) return Promise.resolve(res);
    if (ad.renew) setAdSub({ board: boardId, plan: plan, emoji: ad.emoji, slogan: ad.slogan, color: ad.color });
    return online.db.doc('ads/' + online.me).set({ board: boardId, emoji: ad.emoji, slogan: ad.slogan, color: ad.color, at: Date.now(), until: Date.now() + res.days * 24 * 3600e3 })
      .then(function () { return res; }, function (err) {
        return { ok: false, msg: err && err.code === 'invalid_argument' ? 'Paid, but the board refused the ad: posting is not open to you yet.' : 'Paid, but the ad could not be posted. Try again in a moment.' };
      });
  }

  /* ---------- Home tab: interior, shop, garage ---------- */
  var interior = null;
  // Step outside: walk (or run) your street to the main road in 3D. An overlay on top of the game; nothing in your life changes.
  var street = null;
  function closeStreet() { if (street) { street.dispose(); street.el.remove(); street = null; } }
  function openStreet() {
    if (!lateReady) { whenLate(function () { openStreet(); }); return; } // website: scene code still downloading
    if (!window.LasgidiStreet3D) return;
    if (!window.THREE) { if (threeState !== 'failed') { ui.toasts.push({ msg: 'Opening the street…', ok: true }); render(); loadThree(function () { if (window.THREE) openStreet(); }); } return; }
    closeStreet();
    street = window.LasgidiStreet3D.create({ look: S.look, outfit: S.outfit, lite: liteOn(), onSay: function (t) { if (t && prefs.sound && prefs.voices !== false) say(t, { force: true }); }, onHome: function () { closeStreet(); }, onMap: function () { closeStreet(); ui.tab = 'map'; ui.app = null; render(); },
      places: D.PLACES.filter(function (p) { return L.districtCity(p.district) === L.cityOf(S) && !/_site$/.test(p.id); }).map(function (p) { return { id: p.id, name: esc(p.name), icon: p.icon || '📍', area: esc(D.DISTRICTS[p.district].name) }; }),
      onGo: function (id) { closeStreet(); clearPicks(); ui.tab = 'map'; ui.app = null; ui.place = id; render(); var pl = D.PLACES.filter(function (x) { return x.id === id; })[0]; if (pl) focusMap(pl.district, id); } });
    if (!street) { ui.toasts.push({ msg: 'Your phone cannot show the 3D street.', ok: false }); render(); return; }
    street.el.id = 'street-view'; document.body.appendChild(street.el); street.start(); window.__street = street; play('tap');
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && street) closeStreet(); });
  // Dashboard rows are focusable: Enter or Space opens them like a tap.
  document.addEventListener('keydown', function (e) { var r = e.target && e.target.classList && e.target.classList.contains('od-row') ? e.target : null; if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
  function mountInterior() {
    if (!lateReady) { whenLate(function () { mountInterior(); }); return; } // website: scene code still downloading
    if (!S || ui.tab !== 'home' || !window.LasgidiInterior) return;
    var slot = document.querySelector('.tab-body .iv-slot');
    if (!slot) return;
    var ivCb = {
      onSelect: function (i) { ui.itemSel = i; ui.propCard = null; render(); },
      onProp: function (k) { ui.propCard = k; ui.itemSel = null; render(); },
      onPlace: function (i, x, y, r) { run(function () { var res = L.placeItem(S, i, x, y, r); if (res.ok) ui.itemSel = i; return res.ok ? { ok: true, msg: '' } : res; }); }
    };
    // Your home opens in 3D once three.js is in (the 2D room shows meanwhile, and if 3D is unavailable).
    if (window.LasgidiHome3D && threeState !== 'ready' && threeState !== 'failed') loadThree(function () { if (ui.tab === 'home') mountInterior(); });
    if (window.LasgidiHome3D && window.THREE && threeState === 'ready' && !home3dFailed && (!interior || !interior.is3d)) { var i3 = window.LasgidiHome3D.create(ivCb); if (i3) interior = i3; else home3dFailed = true; } // no WebGL: stay 2D, don't retry each render
    if (!interior) interior = window.LasgidiInterior.create(ivCb);
    slot.appendChild(interior.el); window.__iv = interior;
    var h = L.homeDef(S);
    var dI = L.life57Info && L.life57Info(S), dWall = dI && dI.decor.wall !== 'plain' ? D.WALLS[dI.decor.wall].color : null, dFloor = dI && dI.decor.floor !== 'cement' ? D.FLOORS[dI.decor.floor].color : null;
    interior.update({ paint: myPaint() || dWall, floor: dFloor, size: L.roomSize(S), type: h.type || 'room', name: h.name, items: S.items, vehicles: S.vehicles, sel: ui.itemSel, power: S.power, hour: L.hour(S), look: S.look, outfit: S.outfit, party: partyScene(myParty(), online.me),
      dark: document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) });
  }
  var FX_NAMES = { sleep: 'sleep', power: 'light', gen: 'gen cost', fun: 'enjoyment', stress: 'stress', social: 'social', hunger: 'belle', energy: 'energy', hygiene: 'hygiene' };
  function fxText(f) {
    var parts = [];
    Object.keys(f.fx || {}).forEach(function (k) {
      var v = f.fx[k];
      if (k === 'sleep' || k === 'power') parts.push('+' + Math.round(v * 100) + '% ' + FX_NAMES[k]);
      else if (k === 'gen') parts.push('−' + Math.round(v * 100) + '% gen cost');
      else parts.push((v > 0 ? '+' : '') + v + ' ' + FX_NAMES[k] + '/day');
    });
    if (f.needsPower) parts.push('needs light');
    if (f.status) parts.push('+' + f.status + ' status');
    return parts.join(' · ');
  }
  function freeSpot(i) {
    var sz = L.roomSize(S);
    for (var r = 0; r < 2; r++) for (var y = 0; y < sz[1]; y++) for (var x = 0; x < sz[0]; x++) if (L.fitsAt(S, i, x, y, r)) return { x: x, y: y, r: r };
    return null;
  }
  function houseTab() {
    var h = L.homeDef(S), sz = L.roomSize(S), sel = ui.itemSel != null ? S.items[ui.itemSel] : null;
    var html = '<div class="panel-h"><h2>' + esc(h.name) + '</h2><span class="muted">' + esc(D.HOME_TYPES[h.type || 'room'].name) + ' · ' + sz[0] + '×' + sz[1] + ' floor</span></div><div class="panel-b">';
    var PROPS = { mattress: ['🛏️', 'Foam mattress', 'Where you sleep for now. A real bed sleeps better: buy one in the Furniture shop below.'], chair: ['🪑', 'Plastic chair', 'The Lagos classic. Sit, eat, gist, and stand on it to change the bulb.'], cooler: ['🧊', 'Cooler box', 'Keeps food and drinks cool when NEPA takes light. Ice from the corner shop.'],
      drum: ['🛢️', 'Water drum', 'Your water for the week when the tap runs dry. Fill it from the borehole.'], jerry: ['🟨', 'Jerrycans', 'For fetching water, and fuel for a generator if you get one.'], bucket: ['🪣', 'Bucket and bowl', 'Bathing water: fetch it, warm it, bathe. Keeps your hygiene up.'],
      plant: ['🪴', 'Potted plant', 'A small bit of green. Your mum would be proud.'], stove: ['🔥', 'Kerosene stove', 'Cook your own food and save money. Upgrade to a gas cooker when you can.'], toilet: ['🚽', 'WC toilet', 'Your own toilet. No more queueing in the compound.'], fan: ['🌀', 'Wall fan', 'Cool air at night, when there is light.'], bulb: ['💡', 'Bulb', 'One bulb for the whole room. It shines when NEPA brings light.'] };
    var pc = ui.propCard && PROPS[ui.propCard];
    html += '<div class="iv-slot"></div>' + '<div class="inline home-out"><button type="button" class="btn go" id="step-out" data-stepout="1">🚪 Step outside</button><span class="muted">Walk your street and the main road</span></div>' +
      (pc ? '<div class="prop-card"><span>' + pc[0] + '</span><div><b>' + pc[1] + '</b><small>' + pc[2] + '</small><small class="muted">Came with your room · free</small>' + (function () {
        var UP = { mattress: ['foam', 'ortho', 'king'], chair: ['plastic', 'sofa', 'sectional'], stove: ['cooker'], cooler: ['fridge'], fan: ['fan', 'ac'], bulb: ['inverter', 'solar', 'gen_small'], plant: ['plant', 'art', 'aquarium'], drum: ['inverter'], jerry: ['gen_small'] }[ui.propCard] || [];
        var ups = UP.filter(function (k) { return D.FURNITURE[k] && !S.items.some(function (it) { return it.id === k; }); });
        return ups.length ? '<div class="prop-ups"><small>Upgrade</small>' + ups.map(function (k) { var F = D.FURNITURE[k], pr = L.price(S, F.price); return '<button type="button" class="btn sm' + (S.cash + S.bank >= pr ? '' : ' ghost') + '" data-buyitem="' + k + '"' + (S.cash + S.bank >= pr ? '' : ' disabled') + '>' + F.icon + ' ' + esc(F.name) + ' · ' + N(pr) + '</button>'; }).join('') + '</div>' : '';
      })() + '</div><button type="button" class="btn sm ghost" data-propclose="1">✕</button></div>' : '') + streakCard() + sickCard() + goalsCard(); // the daily streak, being sick and today's goals live on Home
    if (sel) {
      var f = D.FURNITURE[sel.id];
      html += '<div class="iv-bar"><span><b>' + f.icon + ' ' + esc(f.name) + '</b> <span class="muted">' + esc(fxText(f)) + '</span></span><span class="inline">' +
        (sel.x != null ? '<button class="btn sm" id="i-rot" data-irot="1">Rotate</button><button class="btn sm ghost" id="i-store" data-istore="1">Store</button>' : '<button class="btn sm" id="i-place" data-iplace="' + ui.itemSel + '">Place</button>') +
        '<button class="btn sm ghost" id="i-sell" data-isell="1">Sell (40%)</button><button class="btn sm ghost" id="i-done" data-idone="1">Done</button></span></div>';
    } else html += '<p class="note">Tap a piece to select it, then tap the floor or drag to move it.</p>';
    var light = Math.round(Math.min(0.98, h.power + L.furniturePower(S)) * 100);
    var daily = L.furnitureDaily(S);
    html += '<div class="section"><h3>How your home works</h3><dl class="kv"><dt>Sleep quality</dt><dd class="num">' + Math.round((h.sleep + L.furnitureSleep(S)) * 100) + '%</dd><dt>Light</dt><dd class="num">' + light + '% of the time</dd>' +
      '<dt>Gen fuel</dt><dd class="num">' + N(Math.round(1500 * S.econ.fuel * S.econ.infl * (1 - L.furnitureGen(S)) / 50) * 50) + ' per use</dd>' +
      '<dt>Every day</dt><dd>' + (daily ? esc(Object.keys(daily).map(function (k) { return (daily[k] > 0 ? '+' : '') + daily[k] + ' ' + FX_NAMES[k]; }).join(', ')) : 'Nothing yet') + '</dd>' +
      '<dt>Status</dt><dd class="num">' + L.statusPoints(S) + '</dd></dl></div>';
    var room = L.staffRoom(S);
    html += '<div class="section"><h3>🧑‍🍳 Domestic staff</h3><p class="note">' + (room ? 'Your home has room for ' + room + ' staff (' + S.staff.length + ' hired). Paid every week from cash, then savings. Unpaid staff leave.' : 'There is no room for staff in a single room or flat share. A self-con or bigger has.') + '</p><div class="list">' + Object.keys(D.STAFF).map(function (k) {
      var St = D.STAFF[k], have = S.staff.indexOf(k) >= 0, fx = Object.keys(St.daily).map(function (n) { return (St.daily[n] > 0 ? '+' : '') + St.daily[n] + ' ' + FX_NAMES[n]; }).join(', ');
      var why = have ? '' : !room ? 'No room' : S.staff.length >= room ? 'No more room' : St.needsCar && !(S.vehicles.some(function (v) { return D.VEHICLES[v.id].kind === 'car'; }) || S.car) ? 'Needs a car' : '';
      return '<div class="item"><div><h3>' + St.icon + ' ' + esc(St.name) + (have ? ' <span class="gain">· hired</span>' : '') + '</h3><div class="meta"><span class="cost num">' + N(L.staffPay(S, k)) + '/wk</span><span>' + esc(fx) + ' a day</span></div><div class="act-note">' + esc(St.text) + '</div>' + (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div>' +
        (have ? '<button class="btn ghost" id="fire-' + k + '" data-firestaff="' + k + '">Let go</button>' : '<button class="btn" id="hire-' + k + '" data-hirestaff="' + k + '"' + (why ? ' disabled' : '') + '>Hire</button>') + '</div>';
    }).join('') + '</div></div>';
    var yard = L.hasYard(S), sec = L.securityView(S);
    if (sec) html += securityBlock(sec);
    html += '<div class="section"><h3>🐾 Pets</h3><p class="note">Up to 3. Food and the vet are paid every week; a pet you cannot feed goes to a neighbour. Dogs need a compound' + (yard ? ' (you have one).' : ': a 2-bedroom flat or bigger.') + '</p><div class="list">' + Object.keys(D.PETS).map(function (k) {
      var P = D.PETS[k], have = S.pets.indexOf(k) >= 0, fx = Object.keys(P.daily).map(function (n) { return (P.daily[n] > 0 ? '+' : '') + P.daily[n] + ' ' + FX_NAMES[n]; }).join(', ');
      var why = have ? '' : P.yard && !yard ? 'Needs a compound' : S.pets.length >= 3 ? 'Three pets is plenty' : '', role = sec ? PET_GUARD[k] : '';
      return '<div class="item"><div><h3>' + P.icon + ' ' + esc(P.name) + (have ? ' <span class="gain">· yours</span>' : '') + '</h3><div class="meta">' + (have ? '' : '<span class="cost num">' + N(L.price(S, P.price)) + '</span>') + '<span class="num">' + N(L.price(S, P.weekly)) + '/wk</span><span>' + esc(fx) + ' a day</span>' + (role ? '<span class="pet-guard">🛡️ ' + esc(role) + '</span>' : '') + '</div>' + (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div>' +
        (have ? '<button class="btn ghost" id="rehome-' + k + '" data-rehome="' + k + '">Rehome</button>' : '<button class="btn" id="pet-' + k + '" data-buypet="' + k + '"' + (why ? ' disabled' : '') + '>Adopt</button>') + '</div>';
    }).join('') + '</div></div>';
    html += '<div class="section"><h3>🩺 Health plan</h3><p class="note">' + (S.hmo ? 'You are on ' + esc(D.HMO[S.hmo].name) + '.' : 'Without a plan, every collapse costs a hospital bill.') + ' Premiums are paid every week; if one bounces, the plan lapses.</p><div class="list">' + Object.keys(D.HMO).map(function (k) {
      var H = D.HMO[k], on = S.hmo === k;
      return '<div class="item"><div><h3>' + H.icon + ' ' + esc(H.name) + (on ? ' <span class="gain">· active</span>' : '') + '</h3><div class="meta"><span class="cost num">' + N(L.price(S, H.weekly)) + '/wk</span></div><div class="act-note">' + esc(H.text) + '</div></div>' +
        (on ? '<button class="btn ghost" id="hmo-off" data-hmooff="1">Cancel</button>' : '<button class="btn" id="hmo-' + k + '" data-hmo="' + k + '">' + (S.hmo ? 'Switch' : 'Join') + '</button>') + '</div>';
    }).join('') + '</div></div>';
    html += '<div class="section"><h3>🎉 Host a party</h3><p class="note">Saturdays at home, 11:00 to 18:00, once every 4 weeks. Guests spray money, more for a well-dressed, well-connected host, but a party never pays for itself. Your friends will remember it. Add an event decorator (half the cost again) to transform the house; guests spray 25% more. Lagosians online get an invite for 30 minutes.</p><div class="list">' + Object.keys(D.PARTIES).map(function (k) {
      var P = D.PARTIES[k], why = L.partyBlock(S, k);
      return '<div class="item"><div><h3>' + P.icon + ' ' + esc(P.name) + '</h3><div class="meta"><span>' + P.guests + ' guests</span><span>' + dur(P.mins) + '</span><span class="cost num">' + N(L.price(S, P.cost)) + '</span>' + (P.types ? '<span>Needs a ' + esc(D.HOME_TYPES[P.types[0]].name.toLowerCase()) + ' or bigger</span>' : '') + '</div>' +
        (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div><div class="inline"><button class="btn" id="party-' + k + '" data-party="' + k + '"' + (why ? ' disabled' : '') + '>Host</button><button class="btn ghost" id="partyp-' + k + '" data-partyplan="' + k + '"' + (why ? ' disabled' : '') + ' title="Event decorator: +' + esc(N(L.price(S, P.cost * D.PLANNER_FACTOR))) + ', guests spray 25% more">+ Decorator</button></div></div>';
    }).join('') + '</div></div>';
    var stored = S.items.map(function (it, i) { return { it: it, i: i }; }).filter(function (o) { return o.it.x == null; });
    if (stored.length) html += '<div class="section"><h3>In storage</h3><div class="list">' + stored.map(function (o) {
      var f = D.FURNITURE[o.it.id];
      return '<div class="item"><div><h3>' + f.icon + ' ' + esc(f.name) + '</h3><div class="meta"><span>' + f.w + '×' + f.d + '</span></div></div><span class="inline"><button class="btn sm" id="iplace-' + o.i + '" data-iplace="' + o.i + '">Place</button></span></div>';
    }).join('') + '</div></div>';
    html += decorView();
    // Furniture shop.
    var cats = []; Object.keys(D.FURNITURE).forEach(function (k) { if (cats.indexOf(D.FURNITURE[k].cat) < 0) cats.push(D.FURNITURE[k].cat); });
    var cat = ui.shopCat && cats.indexOf(ui.shopCat) >= 0 ? ui.shopCat : cats[0];
    html += '<div class="section"><h3>Furniture shop</h3><div class="pg-chips" style="padding:0">' + cats.map(function (c) { return '<button type="button" class="pg-chip' + (c === cat ? ' sel' : '') + '" id="shop-' + c.replace(/\W+/g, '') + '" data-shopcat="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div><div class="list">' +
      Object.keys(D.FURNITURE).filter(function (k) { return D.FURNITURE[k].cat === cat && (!D.FURNITURE[k].rules || S.rules >= D.FURNITURE[k].rules); }).map(function (k) {
        var f = D.FURNITURE[k], p = L.price(S, f.price), owned = S.items.filter(function (it) { return it.id === k; }).length;
        return '<div class="item"><div><h3>' + f.icon + ' ' + esc(f.name) + (owned ? ' <span class="muted">· own ' + owned + '</span>' : '') + '</h3><div class="meta"><span class="cost num">' + N(p) + '</span><span>' + f.w + '×' + f.d + '</span><span>' + esc(fxText(f)) + '</span></div></div>' +
          '<button class="btn sm" id="buyi-' + k + '" data-buyitem="' + k + '"' + (S.cash + S.bank >= p ? '' : ' disabled') + '>Buy</button></div>';
      }).join('') + '</div></div>';
    html += '<div class="section"><h3>Garage and hangar</h3>' + dealerView('Car dealers are on the map at Berger (Ikeja) and Lekki. You can also buy here.') + '</div>';
    return html + '</div>';
  }

  /* ---------- car dealer: showroom and my garage ---------- */
  // A vehicle's picture when one exists, else its emoji.
  function vehPic(id) { return pic('veh:' + id, D.VEHICLES[id].name, '<div class="dl-ic">' + D.VEHICLES[id].icon + '</div>', 'dl-pic'); }
  function dealerView(note, only) {
    var tab = ui.dealerTab || 'show', wallet = S.cash + S.bank;
    var html = '<div class="dl-head"><span class="muted">Wallet</span> <b class="num">' + N(wallet) + '</b></div>' +
      '<div class="seg"><button type="button" class="seg-b' + (tab === 'show' ? ' sel' : '') + '" id="dl-show" data-dealertab="show">🔑 Showroom</button>' +
      '<button type="button" class="seg-b' + (tab === 'garage' ? ' sel' : '') + '" id="dl-garage" data-dealertab="garage">🅿️ My garage</button></div>';
    if (tab === 'garage') {
      var worth = S.vehicles.reduce(function (a, v) { return a + Math.round(v.paid * 0.5 / 1000) * 1000; }, 0);
      var cars = S.vehicles.filter(function (v) { return D.VEHICLES[v.id].kind === 'car'; }).length;
      var driving = (function () { var V = L.bestCar(S); return V; })();
      html += '<div class="dl-sum"><span>' + S.vehicles.length + ' vehicle' + (S.vehicles.length === 1 ? '' : 's') + ' · ' + S.vehicles.length + '/12 spaces</span><span>Worth <b class="num">' + N(worth) + '</b> to the dealer</span></div>';
      if (!S.vehicles.length) html += '<p class="note">' + (S.car ? 'You drive the ' + esc(D.CAR.name) + '. ' : '') + 'Nothing parked yet. Pick something in the showroom.</p>';
      var groups = [['Garage', '🅿️', ['car']], ['Danfo park', '🚐', ['bus']], ['Marina', '⚓', ['boat']], ['Hangar', '🛫', ['heli', 'jet']]];
      if (only) groups = groups.filter(function (g) { return g[2].some(function (k) { return only.indexOf(k) >= 0; }); });
      groups.forEach(function (g) {
        var rows = S.vehicles.map(function (v, i) { return { v: v, i: i, V: D.VEHICLES[v.id] }; }).filter(function (o) { return g[2].indexOf(o.V.kind) >= 0; });
        if (!rows.length) return;
        var up = rows.reduce(function (a, o) { return a + L.vehicleUpkeep(S, o.v.id); }, 0), val = rows.reduce(function (a, o) { return a + Math.round(o.v.paid * 0.5 / 1000) * 1000; }, 0);
        html += '<h4 class="dl-group">' + g[1] + ' ' + g[0] + ' <span class="muted">· ' + rows.length + ' · upkeep ' + N(up) + '/wk · worth ' + N(val) + '</span></h4><div class="list">' + rows.map(function (o) {
          var v = o.v, i = o.i, V = o.V, isCar = V.kind === 'car';
          var on = isCar && (S.driving === i || (S.driving < 0 && driving === V && S.vehicles.findIndex(function (x) { return D.VEHICLES[x.id] === V; }) === i));
          var wi = L.wearInfo(S, i);
          return '<div class="item dl-car' + (on ? ' on' : '') + '">' + vehPic(v.id) + '<div><h3>' + esc(V.name) + '</h3><div class="meta">' + (wi ? '<span class="car-health"><span class="wear-bar" aria-label="Breakdown risk ' + (Math.round(wi.odds * 1000) / 10) + '%"><i style="width:' + Math.min(100, Math.round(wi.odds / 0.06 * 100)) + '%"></i></span>' + (wi.odds >= 0.04 ? '<b class="loss">Needs a service</b>' : wi.odds >= 0.02 ? '<b class="why">Due a service soon</b>' : '<b class="gain">Running well</b>') + '</span><span class="' + (wi.odds >= 0.02 ? 'cost' : '') + '">Wear ' + wi.wear + ' km · ' + (Math.round(wi.odds * 1000) / 10) + '% breakdown risk a trip</span>' : '') + '<span>Worth ' + N(Math.round(v.paid * 0.5 / 1000) * 1000) + ' to the dealer</span><span>Upkeep ' + N(L.vehicleUpkeep(S, v.id)) + '/wk</span></div></div>' +
            '<div class="dl-act">' + (isCar ? (on ? '<span class="gain dl-on">Driving</span>' : '<button class="btn sm ghost" id="drive-' + i + '" data-drive="' + i + '">Drive</button>') : '<span class="muted">' + (V.kind === 'boat' ? 'At the jetty' : V.kind === 'heli' ? 'On the helipad' : V.kind === 'bus' ? (S.danfoDriver ? 'On the road with a driver' : 'At the Ojuelegba park') : 'In the hangar') + '</span>') +
              (V.kind === 'bus' ? '<button class="btn sm' + (S.danfoDriver ? ' ghost' : '') + '" id="danfo-driver" data-danfodriver="' + (S.danfoDriver ? '0' : '1') + '">' + (S.danfoDriver ? 'Take off the road' : 'Hire a driver') + '</button>' : '') +
            '<button class="link-btn cost" id="sellv-' + i + '" data-sellveh="' + i + '">Sell</button></div></div>';
        }).join('') + '</div>';
      });
      if (cars > 1 && S.driving >= 0) html += '<div class="inline"><button class="btn sm ghost" id="drive-auto" data-drive="-1">Always take the fastest car</button></div>';
      if (cars && S.rules >= 12) {
        var sw = L.serviceBlock(S), sc = L.serviceCost(S);
        html += '<div class="section"><h3>🔧 Ladipo auto market</h3><p class="note">Every kilometre wears your car, and a worn car breaks down more (a roadside fix costs time and money). A service at Ladipo in Mushin resets the wear on all your cars.</p>' +
          '<div class="inline"><button class="btn sm' + (sw ? '' : ' go') + '" id="service" data-service="1"' + (sw ? ' disabled' : '') + '>Service' + (sc ? ' · ' + N(sc) : '') + '</button>' + (sw && sw.indexOf('Mushin') >= 0 ? '<button class="btn sm ghost" id="go-ladipo" data-tripto="mushin" data-tab="map">Go to Mushin</button>' : '') + '</div>' + (sw ? '<p class="why">' + esc(sw) + '.</p>' : '') + '</div>';
      }
      return html;
    }
    var kinds = [['car', '🚗 Cars'], ['bus', '🚐 Commercial'], ['boat', '🚤 Boats'], ['heli', '🚁 Helicopters'], ['jet', '🛩️ Jets']];
    if (only) kinds = kinds.filter(function (k) { return only.indexOf(k[0]) >= 0; });
    var kind = kinds.some(function (k) { return k[0] === ui.vehKind; }) ? ui.vehKind : kinds[0][0];
    html += (note ? '<p class="note">' + esc(note) + '</p>' : '') + '<div class="pg-chips" style="padding:0">' + kinds.map(function (k) { return '<button type="button" class="pg-chip' + (k[0] === kind ? ' sel' : '') + '" id="vk-' + k[0] + '" data-vehkind="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div><div class="list">' +
      (function () { var TO = Object.keys(D.VEHICLE_TIERS), last = null; return Object.keys(D.VEHICLES).filter(function (k) { return D.VEHICLES[k].kind === kind && localBuy(D.VEHICLES[k]); }).sort(function (a, b) { var A = D.VEHICLES[a], B = D.VEHICLES[b]; return (A.tier ? TO.indexOf(A.tier) + 1 : 0) - (B.tier ? TO.indexOf(B.tier) + 1 : 0) || A.price - B.price; }).map(function (k) { var tr = D.VEHICLES[k].tier || '', h = tr !== last ? '<div class="dl-tier">' + esc(tr ? D.VEHICLE_TIERS[tr] : 'Classic range') + '</div>' : ''; last = tr; return [k, h]; }); })().map(function (kh) {
        var k = kh[0], V = D.VEHICLES[k], p = L.price(S, V.price), own = S.vehicles.filter(function (v) { return v.id === k; }).length;
        var what = V.kind === 'car' ? 'Top speed ' + V.speed + ' km/h on clear roads' : V.kind === 'boat' ? 'Use the jetties without waiting' : V.kind === 'heli' ? 'Anywhere in Lagos in about 30 minutes, ' + N(L.price(S, V.trip)) + ' a trip' : V.kind === 'bus' ? 'Danfo Runs with no owner\'s returns, or a driver for weekly returns (and risks)' : 'Fly it from any airport\'s Departures board; upkeep covers the hangar and crew';
        return kh[1] + '<div class="item dl-car">' + vehPic(k) + '<div><h3>' + esc(V.name) + (own ? ' <span class="muted">· own ' + own + '</span>' : '') + '</h3><div class="meta"><span class="cost num">' + N(p) + '</span><span>' + esc(what) + '</span><span>Upkeep ' + N(L.vehicleUpkeep(S, k)) + '/wk</span><span>+' + V.status + ' status</span></div></div>' +
          '<button class="btn sm" id="buyv-' + k + '" data-buyveh="' + k + '"' + (wallet >= p && S.vehicles.length < 12 ? '' : ' disabled') + '>Buy</button></div>';
      }).join('') + '</div>' + (kind === 'car' || kind === 'jet' || kind === 'boat' ? '<p class="note">Makes and models are named only to describe what you buy. Lasgidi is not affiliated with any maker. Upkeep covers insurance, servicing' + (kind === 'jet' ? ', the hangar and crew' : kind === 'boat' ? ', the marina berth and crew' : '') + '.</p>' : '');
    return html;
  }

  /* ---------- homes and the Mainland Estate ---------- */
  function clearPicks() { ui.chatWith = null; ui.sel = null; ui.place = null; ui.board = null; ui.homeSel = null; ui.plotSel = null; ui.seaSel = null; ui.seaOpen = false; online.status = ''; }
  function marketHomes() {
    return Object.keys(D.HOMES).filter(function (k) { var h = D.HOMES[k]; return !h.hidden && (!h.owned || L.ownsHome(S, k)) && !(h.rules && !(S.rules >= h.rules)) && !(S.rules >= 42 && L.visitBar(S, h.district)); })
      .sort(function (a, b) { return D.HOMES[a].rent - D.HOMES[b].rent; });
  }
  function residentCounts() {
    var m = {};
    (online.residents || []).forEach(function (r) { if (r.id !== online.me && D.HOMES[r.home]) m[r.home] = (m[r.home] || 0) + 1; });
    return m;
  }
  // Each plot belongs to whoever claimed it first in the shared store.
  function plotOwnersById() {
    var m = {};
    (online.plots || []).slice().sort(function (a, b) { return a.at - b.at; }).forEach(function (p) {
      if (p.plot >= 0 && p.plot < L.plotCount() && !L.plotTakenByNpc(p.plot) && !m[p.plot]) m[p.plot] = p.id;
    });
    return m;
  }
  function plotOwners() {
    var m = {}, by = plotOwnersById();
    Object.keys(by).forEach(function (n) { if (by[n] !== online.me) m[n] = 1; });
    return m;
  }
  function firstFreePlot() {
    var by = plotOwnersById();
    for (var n = 0; n < L.plotCount(); n++) if (!L.plotTakenByNpc(n) && !by[n]) return n;
    return 0;
  }
  function decorView() {
    var I = L.life57Info && L.life57Info(S); if (!I) return '';
    var row = function (kind, T, cur) { return '<h4>' + (kind === 'wall' ? '🎨 Walls' : '🧱 Floor') + ': ' + esc(T[cur].name) + '</h4><div class="decor-row">' + Object.keys(T).map(function (k) { var X = T[k], on = k === cur, p = L.decorPrice(S, kind, k); return '<button type="button" class="decor-sw' + (on ? ' on' : '') + '" id="decor-' + kind + '-' + k + '" data-decor="' + kind + ':' + k + '"' + (on ? ' disabled' : '') + ' title="' + esc(X.name) + '"><i style="background:' + X.color + (X.pattern === 'ankara' ? ';background-image:radial-gradient(circle,#7a1f1f 25%,transparent 26%),radial-gradient(circle,#1f5a3c 18%,transparent 19%);background-size:14px 14px,10px 10px' : X.pattern === 'adire' ? ';background-image:repeating-linear-gradient(45deg,#f4f1e8 0 2px,transparent 2px 7px)' : '') + '"></i><span>' + esc(X.name) + '</span><small>' + (on ? 'Yours' : p ? N(p) : 'Free') + (X.calm ? ' · calm +' + X.calm : '') + '</small></button>'; }).join('') + '</div>'; };
    return '<div class="section"><h3>Walls and floors</h3><p class="note">Paint, wallpaper and floors for your place (the price depends on its size). Nicer finishes bring a little calm every day.</p>' + row('wall', D.WALLS, I.decor.wall) + row('floor', D.FLOORS, I.decor.floor) + '</div>';
  }
  // The kitchen: your pantry, the shop here (a market or a supermarket) and what you can cook.
  function kitchenView() {
    var I = L.life57Info && L.life57Info(S);
    if (!I) return '<div class="section"><p class="note">Groceries and recipes come with lives started after this update.</p></div>';
    var have = Object.keys(D.GROCERIES).filter(function (k) { return I.groc[k] > 0; }), atHome = S.loc === L.homeDef(S).district;
    var html = '<div class="section"><h3>🍳 Your kitchen</h3>' + (have.length ? '<div class="pantry">' + have.map(function (k) { var G = D.GROCERIES[k]; return '<span class="act-chip">' + G.icon + ' ' + esc(G.name) + ' · ' + I.groc[k] + '</span>'; }).join('') + '</div>' : '<p class="note">The pantry is empty. Buy foodstuff at a market (cheaper) or a supermarket.</p>') + '</div>';
    html += '<div class="section"><h3>🍲 Cook</h3>' + (atHome ? '' : '<p class="note">You cook at home.</p>') + '<div class="list">' + Object.keys(D.RECIPES).map(function (k) { var R = D.RECIPES[k], why = L.canCook(S, k); return '<div class="item"><div><h3>' + R.icon + ' ' + esc(R.name) + '</h3><div class="meta"><span>' + Object.keys(R.needs).map(function (g) { return R.needs[g] + ' ' + D.GROCERIES[g].name.toLowerCase(); }).join(' · ') + '</span><span>' + R.mins + ' min</span><span class="gain">Belle +' + R.fx.hunger + '</span></div>' + (why ? '<span class="why">' + esc(why) + '</span>' : '') + '</div><button type="button" class="btn sm' + (why ? '' : ' go') + '" id="cook-' + k + '" data-cook="' + k + '"' + (why ? ' disabled' : '') + '>Cook</button></div>'; }).join('') + '</div></div>';
    if (I.shop) html += '<div class="section"><h3>🧺 ' + (I.shop.kind === 'market' ? 'Market here: market prices' : 'Supermarket here: fixed prices, air conditioning') + '</h3><div class="list">' + Object.keys(D.GROCERIES).map(function (k) { var G = D.GROCERIES[k], p = L.groceryPrice(S, k); return '<div class="item"><div><h3>' + G.icon + ' ' + esc(G.name) + '</h3><div class="meta"><span>' + esc(G.pack) + ' · ' + G.portions + ' portions</span><span class="cost num">' + N(p) + '</span></div></div><button type="button" class="btn sm" id="groc-' + k + '" data-groc="' + k + '">Buy</button></div>'; }).join('') + '</div></div>';
    else html += '<div class="section"><p class="note">🧺 No shop here. Markets like Mushin, Tejuosho, Oshodi, Balogun or Mile 1 sell foodstuff for less than the supermarkets at the malls.</p></div>';
    return html;
  }
  // Rules 65: power at home. Light now, how often your home has light, your gen and solar, a technician, and the shop.
  function powerView() {
    var P = L.powerInfo && L.powerInfo(S), cut = ({ ctn: 'Load shedding', accra: 'Dumsor', kumasi: 'Dumsor', capecoast: 'Dumsor', ldn: 'Power cut', dxb: 'Power cut' })[L.cityOf(S)] || 'NEPA took light';
    var head = '<div class="section power-now ' + (S.power ? 'on' : 'off') + '"><h4 class="pw-h" aria-level="3">' + (S.power ? '💡 Light is on' : '🕯️ ' + esc(cut)) + '</h4>';
    if (!P) return head + '<p class="note">Generator servicing, installers and the new gens come with lives started after this update. You can still buy power items in the Home tab.</p><button type="button" class="btn sm" data-tab="home" data-shopcat="Power">Open the Power shop</button></div>';
    head += '<p class="note">Your home has light about <b>' + Math.round(P.share * 100) + '%</b> of the time' + (P.share > P.homeShare + 0.001 ? ' (' + Math.round(P.homeShare * 100) + '% from the grid, the rest from your inverter or solar)' : '') + '. ' + (P.genCut ? 'Your gen cuts the fuel you pay in a cut by ' + Math.round(P.genCut * 100) + '%.' : 'No working gen: in a cut, running the fan, TV or fridge costs ' + N(P.runCost) + ' in fuel each time.') + '</p></div>';
    var mine = P.items.length ? '<div class="list">' + P.items.map(function (x) {
      var bar = x.isGen ? '<div class="wear-bar" aria-label="Wear ' + x.wear + '%"><i style="width:' + x.wear + '%"></i></div><small class="' + (x.broken ? 'loss' : x.wear >= 80 ? 'why' : 'muted') + '">' + (x.broken ? 'Broken: needs a technician' : x.wear >= 80 ? 'Coughing and smoking: service it soon' : x.wear ? 'Wear ' + x.wear + '%' : 'Running sweet') + '</small>' : '';
      var state = x.needsInstall ? '<small class="why">Delivered: needs installing</small>' : x.placed ? '<small class="gain">Installed at home</small>' : '<small class="muted">In storage</small>';
      var btns = (x.needsInstall ? '<button type="button" class="btn sm go" id="pw-inst-' + x.i + '" data-pwinstall="' + x.i + '"' + (P.atHome ? '' : ' disabled title="Go home first"') + '>🔧 Install · ' + N(x.fee) + '</button>' : x.isGen && x.wear > 0 ? '<button type="button" class="btn sm' + (x.broken ? ' go' : '') + '" id="pw-svc-' + x.i + '" data-pwservice="' + x.i + '"' + (P.atHome ? '' : ' disabled title="Go home first"') + '>🔧 ' + (x.broken ? 'Fix' : 'Service') + ' · ' + N(x.fee) + '</button>' : '') + '<button type="button" class="btn sm ghost" id="pw-sell-' + x.i + '" data-pwsell="' + x.i + '">Sell · ' + N(x.sell) + '</button>';
      return '<div class="item"><div><h3>' + x.icon + ' ' + esc(x.name) + '</h3>' + state + bar + '</div><div class="inline">' + btns + '</div></div>';
    }).join('') + '</div>' + (P.atHome ? '' : '<p class="note">The technician and the installer come to your home: go home to book them.</p>') : '<p class="note">You have no gen, inverter or solar yet.</p>';
    var shop = '<div class="list">' + P.shop.map(function (x) { var what = x.fx.gen && x.fx.power ? 'More light and less fuel' : x.fx.gen ? 'Cuts the fuel you pay in a cut by ' + Math.round(x.fx.gen * 100) + '%' : 'Adds about ' + Math.round(x.fx.power * 100) + '% more hours of light';
      return '<div class="item"><div><h3>' + x.icon + ' ' + esc(x.name) + '</h3><small class="muted">' + what + (x.install ? ' · installing costs ' + N(x.install) : ' · plug and play') + '</small></div><button type="button" class="btn sm" id="pw-buy-' + x.id + '" data-buyitem="' + x.id + '"' + (S.cash + S.bank >= x.price ? '' : ' disabled') + '>Buy · ' + N(x.price) + '</button></div>'; }).join('') + '</div>';
    return head + '<div class="section"><h4 class="pw-h" aria-level="3">🔌 Your power</h4>' + mine + '</div><div class="section"><h4 class="pw-h" aria-level="3">🛒 Buy power</h4>' + shop + '<p class="note">Gens wear out faster in weeks with many cuts. A service every week or two keeps them running; a broken gen sells only for scrap.</p></div>';
  }
  // Wishes and perks, in Goals.
  function wishesView() {
    var I = L.life57Info && L.life57Info(S); if (!I) return '';
    var done = I.wishes.filter(function (w) { return w.done; }).length;
    var html = '<div class="section wishes"><h3>✨ Today\'s wishes · ' + done + ' of 3</h3><div class="list">' + I.wishes.map(function (w) { return '<div class="item' + (w.done ? ' done' : '') + '"><div><h3>' + (w.done ? '✅ ' : w.icon + ' ') + esc(w.text) + '</h3></div><span class="gain num">+' + w.pts + '</span></div>'; }).join('') + '</div><p class="note">New wishes every day. All three in a day earns 20 bonus points.</p>';
    html += '<h4>🎁 Spend your points · you have <b class="num">' + I.points + '</b></h4><div class="list">' + Object.keys(D.PERKS).map(function (k) { var P = D.PERKS[k], on = L.perkOn(S, k), left = on && P.days ? Math.ceil(((I.perks[k] || 0) - S.t) / 1440) : 0; return '<div class="item"><div><h3>' + P.icon + ' ' + esc(P.name) + (on ? ' <span class="gain">' + (P.days ? left + ' day' + (left === 1 ? '' : 's') + ' left' : 'ready') + '</span>' : '') + '</h3><div class="meta"><span>' + esc(P.text) + '</span></div></div><button type="button" class="btn sm' + (I.points >= P.pts ? ' go' : '') + '" id="perk-' + k + '" data-perk="' + k + '"' + (I.points >= P.pts ? '' : ' disabled') + '>' + P.pts + ' pts</button></div>'; }).join('') + '</div></div>';
    return html;
  }
  function homeView(id) {
    var h = D.HOMES[id];
    if (!h) return '';
    var c = L.moveInCost(S, id), here = S.home === id, n = residentCounts()[id] || 0;
    var names = (online.residents || []).filter(function (r) { return r.home === id && r.id !== online.me; }).slice(0, 4)
      .map(function (r) { return (online.names[r.id] && online.names[r.id].name) || 'A Lagosian'; });
    var why = here ? 'You live here' : S.arrears ? 'Clear your rent arrears first' : (h.owned && !L.ownsHome(S, id)) ? 'Buy a plot first' : (S.cash + S.bank < c.total) ? 'Move-in needs ' + N(c.total) : null;
    return pic('home:' + (h.type || 'room'), h.name, '', 'pl-pic') + '<div class="inline" style="justify-content:space-between"><h3>' + esc(h.name) + '</h3><button class="btn sm ghost" id="close-home" data-closepick="1">Close</button></div>' +
      '<p class="note"><b>' + esc(D.HOME_TYPES[h.type].name) + '</b> · ' + esc(D.DISTRICTS[h.district].name) + (n ? ' · <span class="gain">' + n + ' Lagosian' + (n === 1 ? '' : 's') + ' live here' + (names.length ? ': ' + esc(names.join(', ')) : '') + '</span>' : '') + '</p>' +
      (h.perk ? '<p>' + esc(h.perk) + '</p>' : '') +
      '<dl class="kv"><dt>Rent</dt><dd class="num">' + (h.owned ? 'None, you own it' : N(c.rent) + ' a week') + '</dd><dt>Move-in</dt><dd class="num">' + (h.owned ? 'Free' : N(c.total) + ' (4 weeks + 10% agent fee)') + '</dd>' +
      '<dt>Light</dt><dd>' + Math.round(h.power * 100) + '% of the time</dd><dt>Sleep</dt><dd>' + (h.sleep >= 1.1 ? 'Excellent' : h.sleep >= 1 ? 'Good' : h.sleep >= 0.9 ? 'Fair' : 'Rough') + '</dd>' +
      (h.daily ? '<dt>Every day</dt><dd>' + Object.keys(h.daily).map(function (k) { return (h.daily[k] > 0 ? '+' : '') + h.daily[k] + ' ' + ({ stress: 'stress', social: 'social', fun: 'enjoyment' }[k] || k); }).join(', ') + '</dd>' : '') + '</dl>' +
      '<div class="inline"><button class="btn go" id="move-' + id + '" data-move="' + id + '"' + (why ? ' disabled' : '') + '>' + (here ? 'Your home' : 'Move here') + '</button>' + (why && !here ? '<span class="why">' + esc(why) + '</span>' : '') + '</div>';
  }
  function plotView(n) {
    var by = plotOwnersById(), owner = by[n], mine = L.myPlot(S) === n, npc = L.plotTakenByNpc(n);
    var cost = L.price(S, D.PROPERTIES[D.ESTATE.property].price);
    var html = '<div class="inline" style="justify-content:space-between"><h3>🏡 ' + esc(D.ESTATE.name) + ' · plot ' + (n + 1) + '</h3><button class="btn sm ghost" id="close-plot" data-closepick="1">Close</button></div>';
    if (mine) {
      return html + '<p>This is your house. No rent, no landlord, an estate transformer.</p><div class="inline">' +
        (S.home === D.ESTATE.home ? '<span class="gain">You live here.</span>' : '<button class="btn go" id="move-estate" data-move="' + D.ESTATE.home + '">Move in (free)</button>') + '</div>';
    }
    if (npc) return html + '<p class="note">A Lagosian family already lives here. Free plots show as empty pads.</p>';
    if (owner) return html + '<p class="note">Owned by ' + esc((online.names[owner] && online.names[owner].name) || 'another player') + '.</p>';
    var have = L.myPlot(S) != null;
    var why = have ? 'You already own plot ' + (L.myPlot(S) + 1) : (S.cash + S.bank < cost) ? 'You need ' + N(cost - S.cash - S.bank) + ' more' : null;
    return html + '<p>For sale: a two-storey house on its own plot, north of the Lagoon. Buy it and live rent-free; it counts towards the Landlord goal. One plot each.</p>' +
      '<dl class="kv"><dt>Price</dt><dd class="num">' + N(cost) + '</dd><dt>Rent</dt><dd>None</dd><dt>Light</dt><dd>65% (estate transformer)</dd></dl>' +
      '<div class="inline"><button class="btn go" id="buy-plot" data-buyplot="' + n + '"' + (why ? ' disabled' : '') + '>Buy plot ' + (n + 1) + '</button>' + (why ? '<span class="why">' + esc(why) + '</span>' : '') +
      (online.status ? '<span class="note">' + esc(online.status) + '</span>' : '') + '</div>';
  }
  // Visits: each time the game opens counts once; today's count resets each UTC day. Published with your residents doc.
  var VISIT_KEY = 'lasgidi.visits.v1';
  var myVisits = (function () { var v = readJSON(VISIT_KEY, null) || { total: 0, day: '', today: 0 }, d = new Date().toISOString().slice(0, 10); if (v.day !== d) { v.day = d; v.today = 0; } v.total = (v.total | 0) + 1; v.today = (v.today | 0) + 1; writeJSON(VISIT_KEY, v); return v; })();
  function residentDoc(extra) { return Object.assign({ home: online.lastHome || (S && !S.challenge ? S.home : null), at: Date.now(), links: myLinks(), bg: online.bgMine || null, visits: { total: myVisits.total, day: myVisits.day, today: myVisits.today } }, extra || {}); }
  function syncResidence() {
    if (!online.db || !online.me || !S || S.challenge) return;
    var key = S.home + ':' + L.myPlot(S) + ':' + JSON.stringify(myLinks()) + ':' + myVisits.total;
    if (online.sentHome === key) return;
    online.sentHome = key;
    online.lastHome = S.home; online.db.doc('residents/' + online.me).set(residentDoc()).catch(function () {});
  }

  /* ---------- places ---------- */
  function placeView(id) {
    var pl = D.PLACES.filter(function (p) { return p.id === id; })[0];
    if (!pl) return '';
    var here = S.loc === pl.district, t = D.PLACE_TYPES[pl.type];
    var avail = here ? L.availableActions(S) : [];
    var rows = pl.acts.map(function (aid) {
      var a = here ? avail.filter(function (x) { return x.id === aid; })[0] : null;
      if (a) return actionRow(a);
      var def = (D.PLACE_ACTIONS[pl.district] || []).filter(function (x) { return x.id === aid; })[0];
      if (!def) return '';
      var meta = [dur(def.mins)];
      if (def.cost) meta.push('<span class="cost">' + N(L.price(S, def.cost)) + '</span>');
      if (def.earn) meta.push('<span class="gain">earns</span>');
      if (def.when) meta.push(esc(whenText(def.when)));
      return '<div class="item"><div><h3>' + esc(def.label) + '</h3><div class="meta">' + meta.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div></div></div>';
    }).join('');
    var chips = pl.acts.map(function (aid) { var def = (D.PLACE_ACTIONS[pl.district] || []).filter(function (x) { return x.id === aid; })[0]; return def ? '<span class="act-chip">' + actIcon(def) + ' ' + esc(def.label) + '</span>' : ''; }).join('');
    return '<div class="sheet-grab" aria-hidden="true"></div>' + pic('place:' + pl.id, pl.name, '', 'pl-pic') + '<div class="inline" style="justify-content:space-between"><h3 class="pl-title">' + (icon3d(pl.glyph) ? '<span class="pl-ic3d">' + icon3d(pl.glyph, pl.name) + '</span>' : '<span class="pl-ic" style="border-color:' + t.color + '">' + (pl.icon || '•') + '</span>') + '<span>' + esc(pl.name) + '<small>' + esc(D.DISTRICTS[pl.district].name) + '</small></span></h3><button class="btn sm ghost" id="close-place" data-closeplace="1">Close</button></div>' +
      '<p class="note"><span class="pl-type" style="color:' + t.color + '">' + esc(t.name) + '</span></p><p>' + esc(pl.text) + '</p>' +
      '<div class="inline"><button type="button" class="btn sm go" id="venue-' + pl.id + '" data-venue="' + pl.id + '">🚪 Walk in</button><button type="button" class="link-btn" id="share-' + pl.id + '" data-shareplace="' + pl.id + '">🔗 Share a link to ' + esc(pl.name) + '</button></div>' +
      (chips ? '<div class="act-chips">' + chips + '</div>' : '') +
      (rows ? '<div class="list">' + rows + '</div>' : '') +
      (pl.dealer ? dealerView() : '') +
      (DEP_PLACES[pl.id] ? departuresView(pl) : '') + (pl.club ? clubView(pl.club) : '') + (pl.cruise ? cruiseCard() : '') + roomCardFor(pl.id) + (pl.hydepark ? hydeParkView() : '') +
      (pl.id === 'airport' && !S.challenge ? japaView() : '') +
      hrCards(pl) + (pl.shares ? sharesCard(pl) : '') + shopsCard(pl) +
      (function () { var g = gemsLeft().filter(function (x) { return x.place === pl.id; })[0]; return g ? '<div class="gem-here"><span>💎 A gem is hidden here.</span>' + (here ? '<button class="btn sm" id="gemp-' + g.n + '" data-gem="' + g.n + '">Pick it up · ' + N(L.nextGemPrize(S, gemToday())) + '</button>' : '<span class="muted">Go to ' + esc(D.DISTRICTS[pl.district].name) + ' to pick it up.</span>') + '</div>' : ''; })() +
      (here || pl.dealer ? '' : rideRow(pl.district));
  }
  // A workplace's HR desk: the career it hires for, with an Apply button when you are there.
  // Each career's workplace: the place in its district where you clock in, and whose HR desk hires for it.
  var CAREER_PLACE = { dispatch: 'airport', phones: 'cv', trader: 'balogun', buka: 'mamaput', danfo: 'oshodi_hub', tech: 'hub', bank: 'banks', music: 'studio', civil: 'abj_cbd', consult: 'abj_millennium',
    oil: 'ph_yards', ajah_refinery: 'refinery_site', fitness: 'lekki_gym', abj_trader: 'abj_wuse_market', abj_driver: 'abj_cbd', abj_hotel: 'abj_millennium', ph_docks: 'ph_bonny_pl', ph_fishing: 'ph_mile1', ph_hotel: 'ph_garden', ph_teacher: 'ph_uniport' };
  function careersAt(pl) { return Object.keys(D.CAREERS).filter(function (k) { return (CAREER_PLACE[k] === pl.id && D.CAREERS[k].district === pl.district) || pl.hr === k; }); }
  function hrCards(pl) { return careersAt(pl).map(function (k) { return hrCard(pl, k); }).join(''); }
  function hrCard(pl, cid) {
    cid = cid || pl.hr; var c = D.CAREERS[cid]; if (!c) return '';
    var e = L.jobEligibility(S, cid), mine = S.job && S.job.id === cid;
    var days = c.days.map(function (d) { return D.DAYS[d]; }).join(', ');
    return '<div class="section"><h3>🧑‍💼 HR office · ' + esc(c.name) + '</h3><p class="note">Starts as ' + esc(c.titles[0]) + ' on ' + N(c.pay[0]) + ' a shift, ' + pad(c.start) + ':00–' + pad(c.end) + ':00, ' + esc(days) + '. Needs ' + esc(D.SKILLS[c.skill]) + ' ' + c.req[0] + '. Top grade: ' + esc(c.titles[c.titles.length - 1]) + '.</p>' +
      '<div class="inline"><button class="btn sm go" id="hr-' + cid + '" data-apply="' + cid + '"' + (e.ok ? '' : ' disabled') + '>' + (mine ? 'You work here' : 'Apply for a job') + '</button>' + (!e.ok && !mine ? '<span class="why">' + esc(e.reason) + '</span>' : '') + '</div></div>';
  }
  // The listed company behind a site: today's share price, with a link to buy on the exchange.
  function sharesCard(pl) {
    var St = D.STOCKS[pl.shares]; if (!St) return '';
    var px = Math.round(L.stockPrice(S, pl.shares)), held = S.stocks && S.stocks[pl.shares];
    return '<div class="section"><h3>' + St.icon + ' ' + esc(St.name) + ' runs this plant</h3><p class="note">Listed on the exchange as ' + esc(St.ticker) + '. ' + (held && held.u ? 'You hold ' + held.u + ' shares.' : 'Buy shares through your broker in the Stocks app.') + '</p>' +
      '<div class="inline"><span class="act-chip">Per share <b>' + N(px) + '</b></span><span class="act-chip">10 shares <b>' + N(px * 10) + '</b></span><button class="btn sm" id="shares-' + pl.id + '" data-app="stocks" data-tab="phone">📈 Open Stocks</button></div></div>';
  }
  /* ---------- fishing: a card where there's water, and on the cruise rail ---------- */
  function fishingCard(compact) {
    var q = L.fishInfo(S), F = D.FISHING;
    if (!q.where && !compact) return '';
    var bagN = Object.keys(q.bag).reduce(function (a, k) { return a + q.bag[k]; }, 0);
    var bag = Object.keys(q.bag).map(function (k) { var c = F.catch.filter(function (x) { return x.id === k; })[0]; return c ? c.icon + ' ' + c.name + ' ×' + q.bag[k] : ''; }).filter(Boolean).join(' · ');
    var btns = !q.rod ? '<button class="btn sm go" id="fish-rod" data-fishrod="1">🎣 Buy a rod · ' + N(L.price(S, F.rod)) + '</button>'
      : '<button class="btn sm go" id="fish-cast" data-fishcast="1"' + (q.why ? ' disabled title="' + esc(q.why) + '"' : '') + '>🎣 Cast a line · ' + q.left + ' left today</button>' +
        (bagN ? '<button class="btn sm" id="fish-sell" data-fishsell="1"' + (q.where && q.where.indexOf('cruise') < 0 ? '' : ' disabled title="Sell at a waterfront"') + '>Sell · ' + N(q.bagValue) + '</button><button class="btn sm ghost" id="fish-cook" data-fishcook="1">🍲 Take home</button>' : '');
    if (compact) return '<div class="fish-row">' + btns.replace(/id="fish-/g, 'id="deck-fish-') + (bag ? '<small>' + esc(bag) + '</small>' : '') + '</div>';
    return '<div class="section fishing"><h3>🎣 Fishing at ' + esc(q.where) + '</h3><p class="note">45 minutes a cast, three casts a day. Most casts bring tilapia or catfish, sometimes nothing, and rarely a barracuda.</p><div class="inline">' + btns + '</div>' + (bag ? '<p class="note">In your bag: ' + esc(bag) + '</p>' : '') + (q.why && q.rod ? '<p class="why">' + esc(q.why) + '.</p>' : '') + '</div>';
  }
  /* ---------- photos: snap the deck or the map, label it, save it ---------- */
  function takePhoto(srcCanvas, caption) {
    if (!srcCanvas) return;
    try {
      var w = srcCanvas.width, h = srcCanvas.height, c = document.createElement('canvas'); c.width = w; c.height = h;
      var g = c.getContext('2d'); g.drawImage(srcCanvas, 0, 0);
      var fs = Math.max(14, Math.round(w / 45)); g.font = '800 ' + fs + 'px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom';
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillText('Lasgidi · ' + caption, w - fs + 2, h - fs + 2); g.fillStyle = '#ffffff'; g.fillText('Lasgidi · ' + caption, w - fs, h - fs);
      ui.photo = { url: c.toDataURL('image/png'), caption: caption, canvas: c }; showPhoto();
    } catch (e) { ui.toasts.push({ msg: 'Could not take the photo here.', ok: false }); renderToasts(); }
  }
  function showPhoto() {
    var old = document.getElementById('photo-view'); if (old) old.remove();
    if (!ui.photo) return;
    var el = document.createElement('div'); el.id = 'photo-view'; el.className = 'photo-view'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Your photo');
    el.innerHTML = '<div class="pv-top"><b>📷 Your photo</b><button class="btn sm ghost" id="photo-close" data-photoclose="1" aria-label="Close">✕</button></div>' +
      '<img class="pv-img" src="' + ui.photo.url + '" alt="Photo: ' + esc(ui.photo.caption) + '">' +
      '<div class="pv-bar"><button class="btn go big-go" id="photo-save" data-photosave="1">⬇ Save to phone</button><div class="inline" style="justify-content:space-between"><button class="btn sm ghost" id="photo-retake" data-photoretake="1">↺ Retake</button><span class="note" id="photo-status"></span></div></div>';
    document.body.appendChild(el);
    var b = document.getElementById('photo-save'); if (b) b.focus();
  }
  // The story of my week: a picture card from the last weekly report (net worth, the change, where money came from and
  // went, three moments from the week) that a player can save or share.
  function storyData() {
    var r = S.report; if (!r) return null;
    var top = function (o) { var k = Object.keys(o || {}).sort(function (a, b) { return o[b] - o[a]; })[0]; return k ? (L.CATEGORY_NAMES[k] || k) : null; };
    var since = S.t - 7 * 1440, moments = S.log.filter(function (l) { return l.t >= since && (l.kind === 'good' || l.kind === 'ach' || l.kind === 'bad' || l.kind === 'story'); }).map(function (l) { return l.text.replace(/^Achievement: /, '🏅 ').slice(0, 80); }).filter(function (t, i, all) { return all.indexOf(t) === i; }).slice(0, 3);
    var c = L.cityOf(S), x = localOf(homeCityOf());
    return { w: r.w, worth: r.worth, delta: r.delta, inc: top(r.inc), out: top(r.out), moments: moments, name: S.name, who: x ? x.person : 'Lagosian', city: D.CITIES[c].name, slogan: (localOf(c) || {}).slogan || '' };
  }
  function storyCard() {
    if (!storyData()) return '';
    return '<div class="story"><canvas id="story-canvas" width="540" height="720" role="img" aria-label="Story of my week, week ' + S.report.w + '"></canvas><div class="inline"><button type="button" class="btn sm" id="story-save" data-storysave="1">📸 Save picture</button>' +
      (navigator.share ? '<button type="button" class="btn sm ghost" id="story-share" data-storyshare="1">Share</button>' : '') + '<span class="muted" id="story-status"></span></div></div>';
  }
  function drawStory() {
    var cv = document.getElementById('story-canvas'), d = cv && storyData(); if (!d) return;
    var g = cv.getContext('2d'), W = cv.width, H = cv.height, wrap = function (t, x, y, w, lh) { var words = t.split(' '), line = ''; words.forEach(function (wd) { var test = line ? line + ' ' + wd : wd; if (g.measureText(test).width > w && line) { g.fillText(line, x, y); y += lh; line = wd; } else line = test; }); if (line) g.fillText(line, x, y); return y + lh; };
    var gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#f2b600'); gr.addColorStop(1, '#e0701c'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,.82)'; g.fillRect(24, 24, W - 48, H - 48);
    g.fillStyle = '#f2b600'; g.font = '800 30px Bungee, sans-serif'; g.fillText('LASGIDI', 52, 80);
    g.fillStyle = '#fff'; g.font = '700 20px sans-serif'; g.fillText('Story of my week · Week ' + d.w, 52, 114);
    g.font = '800 34px sans-serif'; g.fillText(d.name.slice(0, 22), 52, 170);
    g.fillStyle = '#ccc'; g.font = '600 18px sans-serif'; g.fillText(d.who + ' · now in ' + d.city, 52, 198);
    g.fillStyle = '#fff'; g.font = '600 18px sans-serif'; g.fillText('Net worth', 52, 252); g.font = '800 40px sans-serif'; g.fillText(N(d.worth).replace(/ ≈.*/, ''), 52, 296);
    g.fillStyle = d.delta >= 0 ? '#4ade80' : '#f87171'; g.font = '800 24px sans-serif'; g.fillText((d.delta >= 0 ? '▲ +' : '▼ ') + N(Math.abs(d.delta)).replace(/ ≈.*/, '') + ' this week', 52, 334);
    g.fillStyle = '#ddd'; g.font = '600 18px sans-serif'; var y = 380;
    if (d.inc) { g.fillText('💰 Most money from: ' + d.inc, 52, y); y += 30; }
    if (d.out) { g.fillText('💸 Most money on: ' + d.out, 52, y); y += 30; }
    y += 14; g.fillStyle = '#f2b600'; g.font = '800 18px sans-serif'; g.fillText('THIS WEEK', 52, y); y += 30; g.fillStyle = '#fff'; g.font = '500 18px sans-serif';
    (d.moments.length ? d.moments : ['A quiet week. Next one na my own.']).forEach(function (m) { y = wrap('• ' + m, 52, y, W - 104, 24) + 6; });
    g.fillStyle = '#f2b600'; g.font = 'italic 600 16px sans-serif'; wrap('“' + (d.slogan || 'If you can make it in Lagos, you can make it anywhere.') + '”', 52, H - 76, W - 104, 22);
  }
  function storyBlob(cb) { var cv = document.getElementById('story-canvas'); if (!cv) return cb(null); drawStory(); cv.toBlob(cb, 'image/png'); }
  function saveStory(share) {
    var st = document.getElementById('story-status'), say = function (m) { if (st) st.textContent = m; }, name = 'lasgidi-week-' + (S.report ? S.report.w : 0) + '.png';
    storyBlob(function (blob) {
      if (!blob) { say('Could not make the picture.'); return; }
      if (share && navigator.share) { try { var f = new File([blob], name, { type: 'image/png' }); var data = navigator.canShare && navigator.canShare({ files: [f] }) ? { files: [f], text: L.shareText(S) } : { text: L.shareText(S) }; navigator.share(data).then(function () { say('Shared.'); }, function () { say(''); }); } catch (e) { say('Sharing is not available here.'); } return; }
      var viaAnchor = function () { try { var a = document.createElement('a'); a.href = document.getElementById('story-canvas').toDataURL('image/png'); a.download = name; document.body.appendChild(a); a.click(); a.remove(); say('Downloading…'); } catch (e) { say('Long-press the picture to save it.'); } };
      if (!window.claude || typeof window.claude.use !== 'function') { viaAnchor(); return; }
      window.claude.use('downloads').then(function (dl) {
        if (!dl) { viaAnchor(); return; }
        dl.save({ filename: name, data: blob }).then(function () { say('Saved.'); }, function (e) { say(e && e.code === 'declined' ? 'Not saved.' : 'Long-press the picture to save it.'); });
      }, viaAnchor);
    });
  }
  function savePhoto() {
    var st = document.getElementById('photo-status'), name = 'lasgidi-' + (ui.photo.caption || 'photo').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '.png';
    var say = function (m) { if (st) st.textContent = m; };
    ui.photo.canvas.toBlob(function (blob) {
      if (!blob) { say('Could not make the file.'); return; }
      var viaAnchor = function () { try { var a = document.createElement('a'); a.href = ui.photo.url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); say('Downloading…'); } catch (e) { say('Long-press the photo to save it.'); } };
      if (!window.claude || typeof window.claude.use !== 'function') { viaAnchor(); return; }
      window.claude.use('downloads').then(function (dl) {
        if (!dl) { viaAnchor(); return; }
        dl.save({ filename: name, data: blob }).then(function () { say('Saved.'); }, function (e) { say(e && e.code === 'declined' ? 'Not saved.' : 'Saving is not available here. Long-press the photo instead.'); });
      }, viaAnchor);
    }, 'image/png');
  }
  /* ---------- Lagoon Boat Cruise: a ticket card on the place sheet, then a full-screen deck ---------- */
  function cruiseCard() {
    var C = D.CRUISE, aboard = L.cruiseAboard(S), why = L.cruiseBlock(S), n = deckPeers().length;
    return '<section class="cruise-card"><div class="cc-top"><span>🛳️ LAGOON BOAT CRUISE</span><span>' + N(L.cruiseFare(S)) + '</span></div>' +
      '<p class="note">Two hours on the water from Five Cowries Creek: the deck bar, the sun deck, the party deck, the captain\'s helm and the rail. ' + (n ? n + ' player' + (n === 1 ? ' is' : 's are') + ' aboard now.' : 'Board and see who else is on deck.') + '</p>' +
      (aboard ? '<button class="btn go big-go" id="cruise-open" data-cruiseopen="1">Back on deck</button>'
        : '<button class="btn go big-go" id="cruise-board" data-cruiseboard="1"' + (why ? ' disabled title="' + esc(why) + '"' : '') + '>Board · ' + N(L.cruiseFare(S)) + '</button>' + (why ? '<p class="why">' + esc(why) + '.</p>' : '')) + '</section>';
  }
  function deckPeers() {
    return (online.peerList || []).filter(function (p) { return p.d === D.CRUISE.district && p.at && p.at.indexOf('cruise:') === 0 && D.CRUISE.spots[p.at.slice(7)] && !online.muted[p.by]; });
  }
  var cruiseStage = null, cruisePanelKey = '';
  var CREW = [{ by: 'crew:captain', label: 'Captain', spot: 'helm', crew: true, look: { skin: 4, hair: 6, shape: 2 }, outfit: { top: 'shirt', bottom: 'trousers' } },
    { by: 'crew:bar', label: 'Bartender', spot: 'bar', crew: true, look: { skin: 3, hair: 2, shape: 1 }, outfit: { top: 'st_ankara', bottom: 'st_jeans' } },
    { by: 'crew:dj', label: 'DJ', spot: 'party', crew: true, look: { skin: 5, hair: 5, shape: 1 }, outfit: { top: 'crop', bottom: 'joggers' } }];
  var STARTERS = ['st_tee', 'st_ankara', 'st_adire', 'st_asooke'];
  function deckScene() {
    var mt = myTag(), me = { by: online.me || 'me', label: handleOf(online.me), spot: S.cruise.spot, me: true, extra: myExtra(), look: S.look, outfit: S.outfit, tagc: mt && mt.color, tagi: mt && mt.ink };
    var peers = deckPeers().slice(0, 16).map(function (p) { var h = 0; for (var i = 0; i < p.by.length; i++) h = (h * 31 + p.by.charCodeAt(i)) >>> 0; return { by: p.by, label: handleOf(p.by), spot: p.at.slice(7), look: p.look, outfit: { top: STARTERS[h % 4], bottom: ['st_jeans', 'st_chinos', 'st_wrapper'][h % 3] } }; });
    var bubbles = {}, now = Date.now();
    (online.deck || []).forEach(function (m) { if (now - m.at < 7000) bubbles[m.by] = m.text; });
    var h0 = L.hour(S);
    return { players: CREW.concat(peers, [me]), spot: S.cruise.spot, bubbles: bubbles, night: h0 >= 19 || h0 < 6 };
  }
  function cruisePanel() {
    var C = D.CRUISE, peers = deckPeers(), left = Math.max(0, S.cruise.until - S.t);
    return '<div class="cv-head">' + (photoImg(online.me, 'cv-me') || '<span class="cv-me">🙂</span>') + '<div><b>🛳️ Lagoon Boat Cruise <span class="muted">· Five Cowries Creek</span></b><small>' + esc(S.cruise.last || 'The captain sounds the horn. ' + dur(left) + ' on the water.') + '</small></div>' +
      '<button class="btn sm ghost" id="cruise-photo" data-photo="cruise" aria-label="Take a photo">📷</button><button class="btn sm ghost" id="cruise-close" data-cruiseclose="1" aria-label="Back to the map">🗺️</button><button class="btn sm ghost" id="cruise-fold" data-cruisefold="1" aria-label="' + (ui.cruiseFold ? 'Show the panel' : 'Hide the panel') + '">' + (ui.cruiseFold ? '⌃' : '⌄') + '</button></div>' +
      (ui.cruiseFold ? '' : 
      '<div class="chat-send"><input id="deck-in" maxlength="' + CH.MAX + '" autocomplete="off" placeholder="Say something to the ' + (peers.length + 1) + ' player' + (peers.length ? 's' : '') + ' here…" aria-label="Deck chat"><button class="btn" id="deck-send" data-decksend="1" aria-label="Send">➤</button></div>' +
      (ui.deckWhy ? '<p class="why">' + esc(ui.deckWhy) + '</p>' : '') +
      '<div class="cv-spots">' + Object.keys(C.spots).map(function (k) { var P0 = C.spots[k], on = S.cruise.spot === k, n = peers.filter(function (p) { return p.at.slice(7) === k; }).length; return '<button type="button" class="act-chip' + (on ? ' on' : '') + '" id="spot-' + k + '" data-cruisespot="' + k + '">' + P0.icon + ' ' + esc(P0.name) + (P0.cost ? ' · ' + N(L.price(S, P0.cost)) : '') + (n ? ' · 👥' + n : '') + '</button>'; }).join('') + '</div>' +
      (S.cruise.spot === 'rail' ? fishingCard(true) : '') +
      '<div class="inline" style="justify-content:space-between"><p class="note cv-note">' + dur(left) + ' left on board. Tap a spot to move, or a player to chat. Chat is filtered and never stored.</p><button class="btn sm ghost" id="cruise-leave" data-cruiseleave="1">Leave the boat</button></div>');
  }
  function mountCruise() {
    if (!lateReady) { whenLate(function () { mountCruise(); }); return; } // website: scene code still downloading
    var ov = document.getElementById('cruise-view');
    // Travelled off while still holding a ticket: you got off the boat (a recorded leave, after the trip).
    if (S && S.cruise && L.cruiseAboard(S) && S.loc !== D.CRUISE.district) { L.cruiseLeave(S); ui.cruiseOpen = false; save(); }
    var want = S && S.cruise && L.cruiseAboard(S) && ui.cruiseOpen;
    if (!want) { if (ov) ov.remove(); return; }
    if (!ov && window.LasgidiCruise3D && threeState !== 'ready' && threeState !== 'failed') { loadThree(mountCruise); return; } // the deck opens in 3D
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'cruise-view'; ov.className = 'cruise-view'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Lagoon Boat Cruise');
      if (!cruiseStage && window.LasgidiCruise3D && window.THREE) cruiseStage = window.LasgidiCruise3D.create({
        onSpot: function (k) { if (k !== S.cruise.spot) run(function () { return L.cruiseSpot(S, k); }); },
        onPlayer: function (by) { ui.cruiseOpen = false; clearPicks(); ui.chatWith = by; online.unread[by] = 0; ui.tab = 'map'; render(); }
      });
      if (!cruiseStage) cruiseStage = window.LasgidiCruise.create({
        onSpot: function (k) { if (k !== S.cruise.spot) run(function () { return L.cruiseSpot(S, k); }); },
        onPlayer: function (by) { ui.cruiseOpen = false; clearPicks(); ui.chatWith = by; online.unread[by] = 0; ui.tab = 'map'; render(); }
      });
      var panel = document.createElement('div'); panel.className = 'cv-panel'; panel.id = 'cv-panel';
      ov.appendChild(cruiseStage.el); ov.appendChild(panel); document.body.appendChild(ov); cruisePanelKey = '';
    }
    var html = cruisePanel(), pn = document.getElementById('cv-panel');
    if (html !== cruisePanelKey) {
      var inp = document.getElementById('deck-in'), val = inp ? inp.value : '', foc = document.activeElement && document.activeElement.id === 'deck-in';
      pn.innerHTML = html; cruisePanelKey = html;
      var ni = document.getElementById('deck-in'); if (ni) { ni.value = val; if (foc) ni.focus(); }
    }
    cruiseStage.update(deckScene()); cruiseStage.start(); window.__cruise = cruiseStage; // handle for tests
  }
  function sendDeck(text) {
    var r = chatClean(text);
    if (!r.ok) { ui.deckWhy = r.why; mountCruise(); return; }
    var wait = CH.canSend(online.sentTimes, Date.now(), online.blocked);
    if (wait) { ui.deckWhy = wait; mountCruise(); return; }
    ui.deckWhy = '';
    online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
    online.deck = (online.deck || []).concat([{ by: online.me || 'me', text: r.text, at: Date.now() }]).slice(-20);
    var ni = document.getElementById('deck-in'); if (ni) ni.value = '';
    if (online.room) online.room.emit('deck', { text: r.text }).catch(function () {});
    mountCruise();
  }
  /* ---------- white wedding planner: venue, planner, aso-ebi, vendors, theme, decor, extras, after-party ---------- */
  function wwDraft() { return ui.ww || (ui.ww = { venue: 'ikeja_centre', planner: 'standard', asoebi: 'family', vendors: 'classic', theme: 'gold_white', decor: 'elegant', extras: ['arch'], after: 'lounge' }); }
  function whiteWeddingView() {
    var W = D.WHITE_WEDDING, b = S.wwPlan;
    if (b && !b.done && Math.floor(S.t / 1440) <= b.date) {
      var V = W.venues[b.plan.venue], why = L.wwDayBlock(S), days = b.date - Math.floor(S.t / 1440);
      return '<div class="ww"><h3>' + (icon3d('rings', '') || '💒') + ' Your white wedding</h3><div class="ww-count"><b>' + (days > 0 ? days + ' day' + (days === 1 ? '' : 's') : 'Today') + '</b><span>' + D.DAYS[b.date % 7] + ', week ' + (Math.floor(b.date / 7) + 1) + ' · ' + esc(V.name) + ' · ' + b.guests + ' guests</span></div>' +
        '<canvas class="ww-hall" id="ww-hall" width="640" height="300" data-wwplan="' + esc(JSON.stringify(b.plan)) + '" aria-label="Your decorated hall"></canvas>' +
        '<p class="note">' + esc(W.themes[b.plan.theme].name) + ' · ' + esc(W.decor[b.plan.decor].text) + '</p><dl class="kv"><dt>Paid</dt><dd class="num">' + N(b.paid) + '</dd><dt>Balance on the day</dt><dd class="num">' + N(b.total - b.paid) + '</dd></dl>' +
        '<div class="inline"><button class="btn go" id="ww-hold" data-wwhold="1"' + (why ? ' disabled title="' + esc(why) + '"' : '') + '>💍 Walk down the aisle</button>' + (S.loc !== V.district ? '<button class="btn ghost" id="ww-go" data-tripto="' + V.district + '" data-tab="map">Go to ' + esc(D.DISTRICTS[V.district].name) + '</button>' : '') + '</div>' + (why ? '<p class="why">' + esc(why) + '.</p>' : '') + '</div>';
    }
    var d = wwDraft(), q = L.wwQuote(S, d);
    var row = function (key, label, opts, fmt) {
      return '<div class="ww-row"><span class="label">' + label + '</span><div class="pick">' + Object.keys(opts).map(function (k) { var on = d[key] === k; return '<button type="button" class="pg-chip' + (on ? ' sel' : '') + '" id="ww-' + key + '-' + k + '" data-wwset="' + key + ':' + k + '" aria-pressed="' + on + '">' + esc(opts[k].name) + (fmt ? ' · ' + fmt(opts[k]) : '') + '</button>'; }).join('') + '</div></div>';
    };
    var cost = function (o) { return o.cost ? N(L.price(S, o.cost)) : 'free'; };
    return '<details class="ww"' + (ui.wwOpen ? ' open' : '') + '><summary id="ww-open" data-wwopen="1">' + (icon3d('rings', '') || '💒') + ' Plan a white wedding</summary>' +
      '<p class="note">Church, then the reception and an after-party. Real planners take 6 to 12 months; in Lagos time you book a Saturday at least four weeks away, pay 30% now and the rest on the day.</p>' +
      row('venue', 'Venue', W.venues, function (o) { return N(L.price(S, o.cost)) + ', ' + o.guests + ' guests'; }) + row('planner', 'Planner', W.planners, cost) + row('asoebi', 'Aso-ebi', W.asoebi, cost) +
      row('vendors', 'Vendors (catering, photo, DJ, MC, makeup and gele)', W.vendors, function (o) { return N(L.price(S, o.perGuest)) + '/guest'; }) +
      '<div class="ww-row"><span class="label">Colour theme</span><div class="pick">' + Object.keys(W.themes).map(function (k) { var T = W.themes[k], on = d.theme === k; return '<button type="button" class="ww-sw' + (on ? ' on' : '') + '" id="ww-theme-' + k + '" data-wwset="theme:' + k + '" aria-pressed="' + on + '" title="' + esc(T.name) + '" style="background:linear-gradient(135deg,' + T.a + ' 50%,' + T.b + ' 50%)"><span class="sr">' + esc(T.name) + '</span></button>'; }).join('') + '<span class="muted">' + esc(W.themes[d.theme].name) + '</span></div></div>' +
      row('decor', 'Hall decoration', W.decor, cost) + '<p class="note">' + esc(W.decor[d.decor].text) + '</p>' +
      '<div class="ww-row"><span class="label">Extras</span><div class="pick">' + Object.keys(W.extras).map(function (k) { var on = d.extras.indexOf(k) >= 0; return '<button type="button" class="pg-chip' + (on ? ' sel' : '') + '" id="ww-x-' + k + '" data-wwextra="' + k + '" aria-pressed="' + on + '">' + esc(W.extras[k].name) + ' · ' + N(L.price(S, W.extras[k].cost)) + '</button>'; }).join('') + '</div></div>' +
      row('after', 'After-party', W.afterparty, cost) +
      '<canvas class="ww-hall" id="ww-hall" width="640" height="300" data-wwplan="' + esc(JSON.stringify(d)) + '" aria-label="Preview of your decorated hall"></canvas>' +
      (q.lines ? '<div class="ww-bill">' + q.lines.map(function (l) { return '<div><span>' + esc(l[0]) + '</span><span class="num">' + N(l[1]) + '</span></div>'; }).join('') + '<div class="ww-tot"><span>Total</span><span class="num">' + N(q.total) + '</span></div><div><span>Deposit now (30%)</span><span class="num">' + N(q.deposit) + '</span></div></div>' : '') +
      (q.disabled ? '<p class="why">' + esc(q.disabled) + '.</p>' : '') +
      '<button class="btn go" id="ww-book" data-wwbook="1"' + (q.disabled ? ' disabled' : '') + '>Book ' + (q.date != null ? D.DAYS[q.date % 7] + ', week ' + (Math.floor(q.date / 7) + 1) : 'the date') + ' · ' + N(q.deposit || 0) + '</button></details>';
  }
  // The hall: live 3D once three.js is in (one hall at a time), else the 2D drawing below.
  function mountHalls() {
    var cvs = document.querySelectorAll('canvas.ww-hall'); if (!cvs.length) return;
    var want = prefs.hall3d !== false && window.LasgidiHall3D;
    if (want && threeState !== 'ready' && threeState !== 'failed') loadThree(function () { if (document.querySelector('canvas.ww-hall')) mountHalls(); });
    Array.prototype.forEach.call(cvs, function (cv, i) { if (!(want && i === 0 && threeState === 'ready' && window.LasgidiHall3D.mount(cv, { look: S.look, outfit: S.outfit }))) drawHall(cv); });
  }
  // The hall, drawn from the plan: theme colours, drapes and lights, chandeliers, the stage, tables, the arch and sparks.
  function drawHall(cv) {
    var W = D.WHITE_WEDDING, p; try { p = JSON.parse(cv.getAttribute('data-wwplan')); } catch (e) { return; }
    var T = W.themes[p.theme] || W.themes.gold_white, g = cv.getContext('2d'), w = cv.width, h = cv.height, lvl = { simple: 0, elegant: 1, grand: 2 }[p.decor] || 0;
    var bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#2a2233'); bg.addColorStop(1, '#4a3b4f'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d9cbb8'; g.fillRect(0, h * 0.72, w, h * 0.28); // floor
    if (lvl >= 1) { for (var i = 0; i < 9; i++) { g.beginPath(); g.moveTo(i * w / 8, 0); g.quadraticCurveTo(i * w / 8 + w / 16, 60, (i + 1) * w / 8, 0); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 14; g.stroke(); }
      for (var f = 0; f < 70; f++) { var fx = (f * 97) % w, fy = 8 + (f * 37) % 70; g.fillStyle = 'rgba(255,236,170,' + (0.5 + (f % 3) * 0.15) + ')'; g.beginPath(); g.arc(fx, fy, 1.6, 0, Math.PI * 2); g.fill(); } }
    if (lvl >= 2) [w * 0.25, w * 0.5, w * 0.75].forEach(function (cx) { g.strokeStyle = '#c9b88a'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, 40); g.stroke(); for (var k = 0; k < 7; k++) { g.fillStyle = 'rgba(230,240,255,.9)'; g.beginPath(); g.arc(cx - 18 + k * 6, 46 + Math.abs(3 - k) * -2, 3, 0, Math.PI * 2); g.fill(); } g.fillStyle = 'rgba(255,240,200,.18)'; g.beginPath(); g.arc(cx, 48, 30, 0, Math.PI * 2); g.fill(); });
    // Stage and flower-wall backdrop in the theme colours.
    g.fillStyle = '#efe6d8'; g.fillRect(w * 0.3, h * 0.62, w * 0.4, h * 0.1);
    for (var r = 0; r < 6; r++) for (var c = 0; c < 18; c++) { g.fillStyle = (r + c) % 3 ? T.a : T.b; g.beginPath(); g.arc(w * 0.31 + c * (w * 0.38 / 17), h * 0.28 + r * 14, lvl ? 7 : 5, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#ffffff'; g.fillRect(w * 0.46, h * 0.5, w * 0.08, h * 0.12); g.fillStyle = T.a; g.fillRect(w * 0.46, h * 0.5, w * 0.08, 6); // couple's chairs
    // Round tables with centrepieces.
    for (var tb = 0; tb < 6; tb++) { var tx = w * (0.08 + tb * 0.168), ty = h * 0.86; g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(tx, ty, 34, 10, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = T.a; g.beginPath(); g.ellipse(tx, ty + 3, 34, 6, 0, 0, Math.PI); g.fill();
      var cp = lvl ? 26 : 12; g.strokeStyle = T.b; g.lineWidth = 2; g.beginPath(); g.moveTo(tx, ty - 4); g.lineTo(tx, ty - cp); g.stroke(); g.fillStyle = T.a; g.beginPath(); g.arc(tx, ty - cp - 5, lvl ? 9 : 6, 0, Math.PI * 2); g.fill(); }
    if (p.extras && p.extras.indexOf('arch') >= 0) { g.lineWidth = 12; g.strokeStyle = T.b; g.beginPath(); g.arc(w * 0.06, h * 0.72, 46, Math.PI, 0); g.stroke(); for (var a = 0; a < 12; a++) { var an = Math.PI + a * Math.PI / 11; g.fillStyle = a % 2 ? T.a : '#ffffff'; g.beginPath(); g.arc(w * 0.06 + Math.cos(an) * 46, h * 0.72 + Math.sin(an) * 46, 6, 0, Math.PI * 2); g.fill(); } }
    if (p.extras && p.extras.indexOf('sparks') >= 0) [w * 0.36, w * 0.64].forEach(function (sx) { for (var k = 0; k < 18; k++) { g.strokeStyle = 'rgba(255,230,150,' + (0.4 + (k % 3) * 0.2) + ')'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(sx, h * 0.62); g.lineTo(sx + Math.sin(k) * 14, h * 0.62 - 18 - (k % 5) * 9); g.stroke(); } });
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '700 14px system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(T.name + ' · ' + (W.decor[p.decor] ? W.decor[p.decor].name : ''), 12, h - 10);
  }
  /* ---------- Lekki Hyde Park: five zones, buy ready-built or build your own ---------- */
  function hydeParkView() {
    var H = D.HYDE_PARK, wallet = S.cash + S.bank, order = ['low', 'middle', 'billionaire', 'vip', 'super'];
    return '<section class="hp"><h3>🏡 Homes in Lekki Hyde Park</h3><p class="note">Gated, by the lagoon, with its own gate onto the Lekki–Epe Expressway. Every home pays the estate service charge each week. Building yourself costs less than buying ready-built, but takes about 18 days on site.</p>' +
      order.map(function (z) {
        var Z = H.zones[z], P = D.PROPERTIES[Z.house], PL = D.PROPERTIES[Z.plot], pr = L.price(S, P.price), pp = L.price(S, PL.price), q = L.hpInfo(S, z);
        var own = S.properties.some(function (p) { return p.id === Z.house; }), lives = S.home === P.home;
        var buildTotal = H.stages.reduce(function (a, st) { return a + Math.round(pr * st.share / 1000) * 1000; }, 0) + Math.round(pr * H.approval / 1000) * 1000;
        var body;
        if (own) body = '<span class="gain">✓ You own this' + (lives ? ' and live here' : '') + '</span>' + (lives ? '' : '<button class="btn sm" id="hp-move-' + z + '" data-move="' + P.home + '">Move in</button>');
        else if (q.hasPlot || q.done || q.working) {
          body = '<div class="hp-stages">' + H.stages.map(function (st, i) { return '<span class="' + (i < q.done ? 'done' : i === q.done && q.working ? 'now' : '') + '">' + st.icon + ' ' + esc(st.name) + '</span>'; }).join('') + '</div>' +
            (q.working ? '<span class="muted">Ready in ' + q.readyIn + ' day' + (q.readyIn === 1 ? '' : 's') + '</span>' : '<button class="btn sm go" id="hp-build-' + z + '" data-hpbuild="' + z + '"' + (q.why ? ' disabled title="' + esc(q.why) + '"' : '') + '>Start ' + esc(q.next.name.toLowerCase()) + ' · ' + N(q.cost) + '</button>' + (q.why ? '<span class="why">' + esc(q.why) + '</span>' : ''));
        } else body = '<div class="inline"><button class="btn sm" id="hp-buy-' + z + '" data-buyp="' + Z.house + '"' + (wallet >= pr ? '' : ' disabled') + '>Buy ready-built · ' + N(pr) + '</button><button class="btn sm ghost" id="hp-plot-' + z + '" data-buyp="' + Z.plot + '"' + (wallet >= pp ? '' : ' disabled') + '>Buy the plot · ' + N(pp) + '</button></div><span class="muted">Then build for about ' + N(buildTotal) + '</span>';
        return '<div class="hp-zone hp-' + z + '"><div class="hp-h"><b>' + esc(Z.name) + '</b><span class="hp-tier">' + esc(Z.tier) + '</span></div><div class="meta"><span>' + esc(Z.style) + '</span><span>+' + P.status + ' status</span><span>Service ' + N(L.price(S, P.charge)) + '/wk</span><span class="gain">Lets for ' + N(L.price(S, P.weekly)) + '/wk</span></div>' + body + '</div>';
      }).join('') + '</section>';
  }
  /* ---------- members-only clubs: a membership card, two ways in, then the members' list ---------- */
  function clubView(id) {
    var C = D.CLUBS[id], m = S.clubs && S.clubs[id], member = L.clubMember(S, id), qw = L.clubQuote(S, id, 'worth'), qr = L.clubQuote(S, id, 'referral');
    var left = member ? Math.ceil((m.until - S.t) / 1440) : 0;
    var html = '<section class="club"><div class="club-card' + (member ? ' on' : '') + '"><div class="cc-top"><span>MEMBERS ONLY</span><span>' + C.icon + '</span></div><b>' + esc(C.name) + '</b><small>' + esc(C.where) + '</small>' +
      (member ? '<div class="cc-mem">✓ Member · ' + left + ' day' + (left === 1 ? '' : 's') + ' left · ' + esc((S.name || '').toUpperCase()) + '</div>' : '<div class="cc-mem">Joining ' + N(L.price(S, C.join)) + ' · then ' + N(L.price(S, C.weekly)) + ' a week</div>') + '</div>' +
      '<p>' + esc(C.text) + '</p>';
    if (member) html += '<button class="btn" id="club-renew-' + id + '" data-joinclub="' + id + ':worth"' + (qw.disabled ? ' disabled title="' + esc(qw.disabled) + '"' : '') + '>Renew a week · ' + N(qw.total) + '</button>';
    else if (m && m.joined) html += '<p class="why">Your membership lapsed.</p><button class="btn go" id="club-renew-' + id + '" data-joinclub="' + id + ':worth"' + (qw.disabled ? ' disabled title="' + esc(qw.disabled) + '"' : '') + '>Renew · ' + N(qw.total) + '</button>';
    else html += '<div class="club-ways">' +
      '<div class="club-way"><b>💰 High net worth</b><span>' + N(L.price(S, C.minWorth)) + '+ net worth</span><span class="' + (qw.worthOk ? 'gain' : 'cost') + '">You: ' + N(L.netWorth(S)) + '</span><button class="btn go sm" id="club-worth-' + id + '" data-joinclub="' + id + ':worth"' + (qw.disabled ? ' disabled title="' + esc(qw.disabled) + '"' : '') + '>Apply · ' + N(qw.total) + '</button></div>' +
      '<div class="club-way"><b>🤝 Referral</b><span>A member vouches for you at status ' + C.referStatus + '+ or Charisma level ' + C.referCharisma + '+</span><span class="' + (qr.referOk ? 'gain' : 'cost') + '">You: status ' + L.statusPoints(S) + ', Charisma ' + L.skillLevel(S, 'charisma') + '</span><button class="btn sm" id="club-ref-' + id + '" data-joinclub="' + id + ':referral"' + (qr.disabled ? ' disabled title="' + esc(qr.disabled) + '"' : '') + '>Get referred · ' + N(qr.total) + '</button></div></div>' +
      ((qw.disabled && qr.disabled) ? '<p class="why">' + esc(qw.worthOk || qr.referOk ? (qw.worthOk ? qw.disabled : qr.disabled) : 'Not yet. Grow your net worth or your status.') + '</p>' : '');
    html += '<div class="list">' + L.clubActOptions(S, id).map(function (o) {
      return '<div class="item"><div><h3>' + esc(o.label) + '</h3><div class="meta"><span>' + dur(o.mins) + '</span>' + (o.cost ? '<span class="cost">' + N(o.cost) + '</span>' : '') + (o.when ? '<span>' + esc(whenText(o.when)) + '</span>' : '') + '</div></div><button class="btn sm" id="clubact-' + id + '-' + o.id + '" data-clubact="' + id + ':' + o.id + '"' + (o.disabled ? ' disabled title="' + esc(o.disabled) + '"' : '') + '>' + (member ? 'Go' : '🔒') + '</button></div>';
    }).join('') + '</div></section>';
    return html;
  }
  /* ---------- live rooms (beach, Tidewater House): the deck renderer with other layouts ---------- */
  var ROOM_CREW = {
    beach: [{ by: 'crew:bar', label: 'Barman', spot: 'bar', crew: true, look: { skin: 4, hair: 0, shape: 1 }, outfit: { top: 'st_ankara', bottom: 'st_chinos' } }, { by: 'crew:guard', label: 'Lifeguard', spot: 'jetski', crew: true, look: { skin: 3, hair: 6, shape: 2 }, outfit: { top: 'jersey', bottom: 'joggers' } }],
    club: [{ by: 'crew:dj', label: 'DJ', spot: 'dj', crew: true, look: { skin: 5, hair: 5, shape: 1 }, outfit: { top: 'crop', bottom: 'joggers' } }, { by: 'crew:bouncer', label: 'Bouncer', spot: 'vip', crew: true, look: { skin: 5, hair: 6, shape: 2 }, outfit: { top: 'blazer', bottom: 'trousers' } }, { by: 'crew:bar', label: 'Bartender', spot: 'bar', crew: true, look: { skin: 3, hair: 2, shape: 1 }, outfit: { top: 'st_tee', bottom: 'trousers' } }],
    market: [{ by: 'crew:mama', label: 'Mama Put', spot: 'buka', crew: true, look: { skin: 4, hair: 2, shape: 2 }, outfit: { top: 'st_ankara', bottom: 'st_wrapper' } }, { by: 'crew:seller', label: 'Fabric seller', spot: 'fabric', crew: true, look: { skin: 3, hair: 4, shape: 1 }, outfit: { top: 'st_asooke', bottom: 'st_wrapper' } }, { by: 'crew:alaaru', label: 'Alaaru', spot: 'gate', crew: true, look: { skin: 5, hair: 0, shape: 1 }, outfit: { top: 'st_tee', bottom: 'st_chinos' } }],
    park: [{ by: 'crew:band', label: 'Highlife band', spot: 'stage', crew: true, look: { skin: 4, hair: 3, shape: 1 }, outfit: { top: 'st_adire', bottom: 'trousers' } }, { by: 'crew:suya', label: 'Suya man', spot: 'food', crew: true, look: { skin: 5, hair: 6, shape: 1 }, outfit: { top: 'st_tee', bottom: 'st_chinos' } }],
    tidewater: [{ by: 'crew:dj', label: 'DJ', spot: 'dj', crew: true, look: { skin: 5, hair: 5, shape: 1 }, outfit: { top: 'crop', bottom: 'joggers' } }, { by: 'crew:chef', label: 'Chef', spot: 'oven', crew: true, look: { skin: 2, hair: 6, shape: 1 }, outfit: { top: 'st_tee', bottom: 'trousers' } }, { by: 'crew:bar', label: 'Bartender', spot: 'bar', crew: true, look: { skin: 4, hair: 2, shape: 1 }, outfit: { top: 'shirt', bottom: 'trousers' } }],
    wuse2: [{ by: 'crew:dj', label: 'DJ', spot: 'dj', crew: true, look: { skin: 4, hair: 5, shape: 1 }, outfit: { top: 'crop', bottom: 'joggers' } }, { by: 'crew:hype', label: 'Hype man', spot: 'spray', crew: true, look: { skin: 5, hair: 6, shape: 2 }, outfit: { top: 'st_adire', bottom: 'trousers' } }],
    wuse_mkt: [{ by: 'crew:mama', label: 'Mama Put', spot: 'buka', crew: true, look: { skin: 4, hair: 2, shape: 2 }, outfit: { top: 'st_ankara', bottom: 'st_wrapper' } }, { by: 'crew:mai', label: 'Mai shayi', spot: 'gate', crew: true, look: { skin: 3, hair: 6, shape: 1 }, outfit: { top: 'shirt', bottom: 'st_chinos' } }],
    millennium: [{ by: 'crew:choir', label: 'Choir', spot: 'stage', crew: true, look: { skin: 3, hair: 2, shape: 1 }, outfit: { top: 'st_tee', bottom: 'st_wrapper' } }, { by: 'crew:suya', label: 'Suya man', spot: 'food', crew: true, look: { skin: 5, hair: 6, shape: 1 }, outfit: { top: 'shirt', bottom: 'st_chinos' } }],
    garden_city: [{ by: 'crew:dj', label: 'DJ', spot: 'dj', crew: true, look: { skin: 5, hair: 5, shape: 1 }, outfit: { top: 'crop', bottom: 'joggers' } }, { by: 'crew:bouncer', label: 'Bouncer', spot: 'vip', crew: true, look: { skin: 5, hair: 6, shape: 2 }, outfit: { top: 'blazer', bottom: 'trousers' } }],
    mile1: [{ by: 'crew:bole', label: 'Bole mama', spot: 'buka', crew: true, look: { skin: 4, hair: 4, shape: 2 }, outfit: { top: 'st_ankara', bottom: 'st_wrapper' } }, { by: 'crew:fish', label: 'Fish seller', spot: 'shoes', crew: true, look: { skin: 5, hair: 2, shape: 1 }, outfit: { top: 'st_tee', bottom: 'st_wrapper' } }],
    isaac_boro: [{ by: 'crew:band', label: 'Ogene band', spot: 'stage', crew: true, look: { skin: 5, hair: 3, shape: 1 }, outfit: { top: 'st_adire', bottom: 'trousers' } }, { by: 'crew:corn', label: 'Corn seller', spot: 'food', crew: true, look: { skin: 4, hair: 2, shape: 2 }, outfit: { top: 'st_ankara', bottom: 'st_wrapper' } }],
  };
  function roomCardFor(placeId) {
    var id = Object.keys(D.ROOMS).filter(function (k) { return D.ROOMS[k].place === placeId; })[0]; if (!id) return '';
    var R = D.ROOMS[id], inRoom = L.roomIn(S, id), why = L.roomBlock(S, id), n = roomPeers(id).length;
    var rd = D.PLACES.filter(function (x) { return x.id === R.place; })[0].district, rc = L.districtCity(rd);
    if (why && rc !== L.cityOf(S)) why = 'Travel to ' + D.CITIES[rc].name + ' first, then ' + D.DISTRICTS[rd].name;
    var firstVisit = L.passportInfo(S).rooms[id] == null;
    return '<section class="cruise-card room-card"><div class="cc-top"><span>📍 LIVE ROOM · ' + esc(R.name.toUpperCase()) + (firstVisit ? ' · 🛂 FIRST VISIT' : '') + '</span><span>' + (L.roomFee(S, id) ? N(L.roomFee(S, id)) : R.club ? 'Members' : R.fee ? 'Free with a friend' : 'Free') + '</span></div>' +
      '<p class="note">' + (n ? n + ' player' + (n === 1 ? ' is' : 's are') + ' here now. ' : '') + 'Step in, move between spots and chat with everyone there. ' + (D.ROOM_NIGHTS[id] ? (function (I) { return I.n.icon + ' ' + (I.live ? 'On now: ' : 'Every ') + esc(I.live ? I.n.name : I.n.name + ' (' + I.why + ')') + '. '; })(L.roomNightInfo(S, id)) : '') + 'Open ' + R.from + ':00–' + (R.to === 24 ? 'midnight' : (R.to % 24) + ':00') + '.</p>' +
      (inRoom ? '<button class="btn go big-go" id="room-open" data-roomopen="' + id + '">Back in</button>' : '<button class="btn go big-go" id="room-enter" data-roomenter="' + id + '"' + (why ? ' disabled title="' + esc(why) + '"' : '') + '>Go in' + (L.roomFee(S, id) ? ' · ' + N(L.roomFee(S, id)) : '') + '</button>' + (why ? '<p class="why">' + esc(why) + '.</p>' : '')) + '</section>';
  }
  function roomPeers(id) {
    var pre = 'room:' + id + ':';
    var dist = D.PLACES.filter(function (x) { return x.id === D.ROOMS[id].place; })[0].district;
    return (online.peerList || []).filter(function (p) { return p.d === dist && p.at && p.at.indexOf(pre) === 0 && D.ROOMS[id].spots[p.at.slice(pre.length)] && !online.muted[p.by]; });
  }
  var roomStage = null, roomKey = '';
  function roomScene(id) {
    var pre = 'room:' + id + ':', me = { by: online.me || 'me', label: handleOf(online.me), spot: S.room.spot, me: true, extra: myExtra(), look: S.look, outfit: S.outfit, tagc: (myTag() || {}).color, tagi: (myTag() || {}).ink };
    var peers = roomPeers(id).slice(0, 16).map(function (p) { var h = 0; for (var i = 0; i < p.by.length; i++) h = (h * 31 + p.by.charCodeAt(i)) >>> 0; return { by: p.by, label: handleOf(p.by), spot: p.at.slice(pre.length), look: p.look, outfit: { top: STARTERS[h % 4], bottom: ['st_jeans', 'st_chinos', 'st_wrapper'][h % 3] } }; });
    var bubbles = {}, now = Date.now(); (online.roomChat || []).forEach(function (m) { if (m.room === id && now - m.at < 7000) bubbles[m.by] = m.text; });
    var h0 = L.hour(S); var R0 = D.ROOMS[id], lay = R0.layout || id; var NPC_LOOKS = [{ skin: 4, hair: 2, shape: 1 }, { skin: 2, hair: 4, shape: 0 }, { skin: 5, hair: 6, shape: 2 }, { skin: 3, hair: 1, shape: 1 }, { skin: 1, hair: 3, shape: 0 }], NPC_TOPS = ['st_asooke', 'shirt', 'blazer', 'jersey', 'crop'];
    var friends = roomFriends(id).map(function (f, i) { var h = f.id.length + f.id.charCodeAt(0); return { by: 'npc:' + f.id, label: f.name, spot: f.spot, crew: true, npc: true, look: NPC_LOOKS[h % 5], outfit: { top: NPC_TOPS[h % 5], bottom: f.local ? 'st_wrapper' : 'trousers' } }; });
    var NI = L.roomNightInfo(S, id), extra = NI && NI.live ? [{ by: 'crew:night', label: NI.n.crew, spot: NI.n.spot || Object.keys(R0.spots)[0], crew: true, look: { skin: 4, hair: 3, shape: 1 }, outfit: { top: 'st_adire', bottom: 'trousers' } }] : []; return { room: id, layout: lay, sign: R0.sign, topPad: 100, event: !!(NI && NI.live), players: (ROOM_CREW[id] || []).concat(extra, friends, peers, [me]), spot: S.room.spot, bubbles: bubbles, night: lay === 'club' || h0 >= 19 || h0 < 6 };
  }
  // Friends in a room: Lagos NPC friends plus local friends in Abuja and PH.
  function roomFriends(id) {
    var out = Object.keys(D.ROOM_NPCS[id] || {}).map(function (k) { return { id: k, name: D.NPCS[k].name, spot: D.ROOM_NPCS[id][k], lvl: S.friends[k].lvl }; });
    L.localsInfo(S).forEach(function (f) { if (f.room === id) out.push({ id: f.id, name: f.name, spot: D.LOCALS[f.id].spot, lvl: f.lvl, local: true, perk: f.perk }); });
    return out;
  }
  function roomFriendChips(id) {
    var fs = roomFriends(id); if (!fs.length) return '';
    return '<div class="cv-spots room-friends">' + fs.map(function (f) { var why = L.roomHangBlock(S, id, f.id); return '<button type="button" class="act-chip" id="rhang-' + f.id + '" data-roomhang="' + f.id + '"' + (why ? ' disabled title="' + esc(why) + '"' : '') + '>👋 ' + (why ? esc(f.name) + ' ✓' : 'Hang out with ' + esc(f.name)) + ' · ' + f.lvl + '/100' + (f.local && S.rules >= 15 ? (f.lvl >= 40 ? (f.perk.entry ? ' · 🎟️ free entry' : ' · 🍛 free plate') : ' · perk at 40') : '') + '</button>'; }).join('') + '</div>';
  }
  function roomNightBar(id) {
    var I = L.roomNightInfo(S, id); if (!I || !I.live) return '';
    return '<div class="room-night"><span>' + I.n.icon + ' <b>Tonight: ' + esc(I.n.name) + '</b> · ' + (I.fee ? N(I.fee) : 'free') + '</span>' +
      (I.joined ? '<span class="muted">You are in ✓</span>' : '<button class="btn sm go" id="room-night" data-roomnight="' + id + '"' + (I.why ? ' disabled title="' + esc(I.why) + '"' : '') + '>Join</button>') + '</div>';
  }
  // A line about the place today, picked by the day so everyone in the room sees the same one.
  var ROOM_MOODS = {
    beach: ['🌊 The waves are strong today', '☀️ Sun is out, sand is hot', '🐎 The horse men are busy today', '🎶 Speakers are loud by the huts'],
    _: ['✨ The place is buzzing today', '🎶 Good music on today', '👥 Everyone is out today', '🌤️ Nice weather for it']
  };
  function roomMood(id) { var m = ROOM_MOODS[id] || ROOM_MOODS._; return m[L.day(S) % m.length]; }
  function roomPanel(id) {
    var R = D.ROOMS[id], peers = roomPeers(id), left = Math.max(0, S.room.until - S.t), pre = 'room:' + id + ':';
    var place = D.PLACES.filter(function (x) { return x.id === R.place; })[0], friends = roomFriends(id), total = peers.length + friends.length + 1;
    // Players here: you first, then real players (green ring), then your friends (orange ring). Seven faces, then "+N more".
    var faces = [{ me: true }].concat(peers.map(function (p) { return { by: p.by }; }), friends.map(function (f) { return { npc: f }; }));
    var face = function (f) {
      if (f.me) return '<span class="rp-face me"><span class="rp-av">' + (photoImg(online.me) || '🙂') + '</span><small>You</small></span>';
      if (f.npc) return '<button type="button" class="rp-face npc" id="rpf-' + f.npc.id + '" data-roomhang="' + f.npc.id + '" title="Hang out with ' + esc(f.npc.name) + '"><span class="rp-av">' + esc(f.npc.name.charAt(0)) + '</span><small>' + esc(f.npc.name) + '</small></button>';
      return '<button type="button" class="rp-face" id="rpf-' + esc(f.by) + '" data-roompeer="' + esc(f.by) + '" title="Chat with ' + esc(handleOf(f.by)) + '"><span class="rp-av">' + (photoImg(f.by) || esc(handleOf(f.by).replace('@', '').charAt(0).toUpperCase())) + '</span><small>' + esc(handleOf(f.by)) + '</small></button>';
    };
    var shown = faces.slice(0, 7), more = faces.length - shown.length;
    return '<div class="rp-grab"></div><div class="cv-head rp-head"><span class="rp-icon">' + (place && place.icon || '📍') + '</span><div><b>' + esc(R.name) + '</b><small>' + esc(R.where) + ' · ' + esc(roomMood(id)) + '</small></div>' +
      '<div class="rp-btns"><button class="btn sm ghost rp-ib" id="room-share" data-shareplace="' + esc(R.place) + '" aria-label="Share this place" title="Share">🔗</button><button class="btn sm ghost rp-ib" id="room-photo" data-photo="room" aria-label="Take a photo" title="Photo">📷</button><button class="btn sm ghost rp-ib" id="room-close" data-roomclose="1" aria-label="Back to the map" title="Map">🗺️</button><button class="btn sm ghost rp-ib" id="room-home" data-roomhome="1" aria-label="Go home" title="Home">🏠</button><button class="btn sm ghost rp-ib" id="room-fold" data-roomfold="1" aria-label="' + (ui.roomFold ? 'Show the panel' : 'Hide the panel') + '">' + (ui.roomFold ? '⌃' : '⌄') + '</button></div></div>' +
      (ui.roomFold ? '' : '<div class="chat-send rp-say"><input id="room-in" maxlength="' + CH.MAX + '" autocomplete="off" placeholder="Say something to all ' + total + ' here…" aria-label="Room chat"><kbd class="rp-kbd">Enter</kbd><button class="btn" id="room-send" data-roomsend="1" aria-label="Send">➤</button></div>' +
      (ui.roomWhy ? '<p class="why">' + esc(ui.roomWhy) + '</p>' : '') + roomNightBar(id) +
      '<div class="rp-lab"><b>Spots here</b><small>👣 Tap one to walk there</small></div>' +
      '<div class="cv-spots">' + Object.keys(R.spots).map(function (k) { var P0 = R.spots[k], on = S.room.spot === k, n = peers.filter(function (p) { return p.at.slice(pre.length) === k; }).length + (on ? 1 : 0) + friends.filter(function (f) { return f.spot === k; }).length; return '<button type="button" class="act-chip' + (on ? ' on' : '') + '" id="rspot-' + k + '" data-roomspot="' + k + '">' + P0.icon + ' ' + esc(P0.name) + (P0.cost ? ' · ' + N(L.price(S, P0.cost)) : '') + (n ? ' <span class="rp-n">' + n + '</span>' : '') + '</button>'; }).join('') + '</div>' +
      '<div class="rp-lab"><b>Players here · ' + total + '</b><small>Tap a face to chat</small></div>' +
      '<div class="rp-faces">' + shown.map(face).join('') + (more > 0 ? '<span class="rp-face more"><span class="rp-av">+' + more + '</span><small>more here</small></span>' : '') + '</div>' +
      roomFriendChips(id) +
      (id === 'beach' ? fishingCard(true) : '') +
      '<div class="inline" style="justify-content:space-between"><p class="note cv-note">' + dur(left) + ' left. Chat is filtered and never stored.</p><button class="btn sm ghost" id="room-leave" data-roomleave="1">Leave</button></div>');
  }
  function mountRoom() {
    if (!lateReady) { whenLate(function () { mountRoom(); }); return; } // website: scene code still downloading
    var ov = document.getElementById('room-view');
    if (S && S.room && L.roomIn(S, S.room.id) && S.loc !== D.PLACES.filter(function (p) { return p.id === D.ROOMS[S.room.id].place; })[0].district) { L.roomLeave(S); ui.roomOpen = null; save(); }
    var id = S && S.room && L.roomIn(S, S.room.id) && ui.roomOpen === S.room.id ? S.room.id : null;
    if (!id) { if (ov) ov.remove(); if (roomStage && roomStage.dispose) { roomStage.dispose(); roomStage = null; } return; } // free the room's 3D once it has closed
    if (ov && ov.getAttribute('data-room') !== id) { ov.remove(); ov = null; }
    if (!ov && window.LasgidiCruise3D && threeState !== 'ready' && threeState !== 'failed') { loadThree(mountRoom); return; } // live rooms open in 3D
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'room-view'; ov.className = 'cruise-view room-view room-' + id; ov.setAttribute('data-room', id); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', D.ROOMS[id].name);
      var roomCb = {
        onSpot: function (k) { if (S.room && k !== S.room.spot) run(function () { return L.roomSpot(S, S.room.id, k); }); },
        onPlayer: function (by) { if (by.indexOf('npc:') === 0) { var nk = by.slice(4); run(function () { return L.roomHang(S, S.room.id, nk); }); return; } ui.roomOpen = null; clearPicks(); ui.chatWith = by; online.unread[by] = 0; ui.tab = 'map'; render(); }
      };
      if (!roomStage && window.LasgidiCruise3D && window.THREE) roomStage = window.LasgidiCruise3D.create(roomCb);
      if (!roomStage) roomStage = window.LasgidiCruise.create({
        onSpot: function (k) { if (S.room && k !== S.room.spot) run(function () { return L.roomSpot(S, S.room.id, k); }); },
        onPlayer: function (by) { if (by.indexOf('npc:') === 0) { var nk = by.slice(4); run(function () { return L.roomHang(S, S.room.id, nk); }); return; } ui.roomOpen = null; clearPicks(); ui.chatWith = by; online.unread[by] = 0; ui.tab = 'map'; render(); }
      });
      var pn = document.createElement('div'); pn.className = 'cv-panel'; pn.id = 'room-panel'; ov.appendChild(roomStage.el); ov.appendChild(pn); document.body.appendChild(ov); roomKey = '';
    }
    var html = roomPanel(id), pn2 = document.getElementById('room-panel');
    if (html !== roomKey) { var inp = document.getElementById('room-in'), val = inp ? inp.value : '', foc = document.activeElement && document.activeElement.id === 'room-in'; pn2.innerHTML = html; roomKey = html; var ni = document.getElementById('room-in'); if (ni) { ni.value = val; if (foc) ni.focus(); } }
    roomStage.update(roomScene(id)); roomStage.start();
  }
  function sendRoom(text) {
    var r = chatClean(text); if (!r.ok) { ui.roomWhy = r.why; mountRoom(); return; }
    var wait = CH.canSend(online.sentTimes, Date.now(), online.blocked); if (wait) { ui.roomWhy = wait; mountRoom(); return; }
    ui.roomWhy = ''; online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
    online.roomChat = (online.roomChat || []).concat([{ room: S.room.id, by: online.me || 'me', text: r.text, at: Date.now() }]).slice(-30);
    var ni = document.getElementById('room-in'); if (ni) ni.value = '';
    if (online.room) online.room.emit('deck', { room: S.room.id, text: r.text }).catch(function () {});
    mountRoom();
  }
  /* ---------- walk-in venues: every place on the map as a small yard with its people and rides ---------- */
  var venueStage = null, venueKey = '';
  var VENUE_CREW = {
    refinery: [['Plant hand', 'Shift change is at two. Hard hat on before the gate.', 1], ['Process engineer', 'Column three is running hot today.', 1], ['Security', 'Visitors sign the book first, abeg.', 0], ['Tanker driver', 'Loading since six. Na so the work be.', 1], ['Visitor', 'The flare stack is bigger than I thought.', 0]],
    airport: [['Traveller', 'Boarding in forty minutes. Where is gate three?', 0], ['Ground crew', 'Chocks in, fuel truck next.', 1], ['Pilot', 'Clear skies over Abuja this evening.', 0], ['Cab driver', 'Island or mainland? Traffic is bad at Ikeja.', 0]],
    transport: [['Conductor', 'Last two seats! Enter with your change!', 0], ['Driver', 'We move when the bus full.', 0], ['Passenger', 'This queue no dey move at all.', 0], ['Hawker', 'Gala, Lacasera, pure water!', 0]],
    dubai: [['Taxi driver', 'First time in Dubai? Everything is big here.', 0], ['Gold trader', 'My friend, special price for you, by the gram.', 0], ['Naija trader', 'Ah, my brother! You came from Lagos?', 0], ['Guide', 'The camels are friendly. Mostly.', 0], ['Shopper', 'This mall has an aquarium inside it.', 0], ['Abra man', 'One dirham, sit down, we go.', 0]],
    london: [['Busker', 'Any requests? I know some Wizkid.', 0], ['Tourist', 'Excuse me, which way to the Tube?', 0], ['Peckham aunty', 'You are welcome! Have you eaten?', 0], ['Guard', 'Mind the gap, please.', 0], ['Shopper', 'Everything is on sale but nothing is cheap.', 0]],
    castle: [['Guide', 'Take your time in here. People were held in this room.', 0], ['Guide', 'This is the Door of No Return. Many never came back.', 0], ['Visitor', 'My grandmother said we came from this coast.', 0], ['Visitor', 'I did not know it would feel like this.', 0]],
    capecoast: [['Guide', 'Take your time in here. People were held in this room.', 0], ['Fisherman', 'The sea was kind this morning, small small.', 0], ['Auntie', 'Akwaaba! Fante kenkey is ready.', 0], ['Student', 'UCC is on the hill, the breeze is free.', 0], ['Tro-tro mate', 'Elmina! Elmina! One more!', 0], ['Visitor', 'My grandmother said we came from this coast.', 0]],
    kumasi: [['Auntie', 'Akwaaba! Fufu is ready, come and sit.', 0], ['Tro-tro mate', 'Kejetia! Kejetia! Adum, Adum!', 0], ['Trader', 'Me nua, this kente is the real one.', 0], ['Fan', 'Kotoko will win today, no doubt.', 0], ['Weaver', 'Each pattern has a name and a story.', 0], ['Guide', 'You are welcome to the Garden City.', 0]],
    accra: [['Auntie', 'Akwaaba! Banku or fufu today?', 0], ['Trotro mate', 'Circle! Circle! One more seat!', 0], ['Market queen', 'Ei, my sister, come and buy.', 0], ['Customer', 'The shito here is hot paa.', 0], ['Drummer', 'Come and dance small, my friend.', 0], ['Guide', 'You are welcome to Accra. First time?', 0]],
    food: [['Mama Put', 'Rice, beans, dodo. Wetin you go chop?', 0], ['Customer', 'The stew here is sweet die.', 0], ['Waiter', 'Small chops are coming now.', 0]],
    nightlife: [['DJ', 'Next song go burst your head.', 0], ['Bouncer', 'No shorts tonight, boss.', 0], ['Raver', 'This party no get part two!', 0]],
    culture: [['Guide', 'This piece is older than Lagos itself.', 0], ['Artist', 'I paint the danfos at dawn.', 0], ['Tourist', 'Take my picture with the statue, please.', 0]],
    outdoors: [['Jogger', 'Five laps before the sun gets hot.', 0], ['Family', 'The children want ice cream again.', 0], ['Hawker', 'Coconut! Fresh coconut!', 0]],
    learn: [['Student', 'Exams start Monday. I never read.', 0], ['Teacher', 'Sit down, the class has started.', 0], ['Lab tech', 'Do not touch that beaker.', 0]],
    services: [['Clerk', 'Come back with two passport photos.', 0], ['Customer', 'The network is down again.', 0], ['Security', 'Drop your bag in the tray.', 0]],
    beach: [['Lifeguard', 'No swimming past the flags, abeg.', 1], ['Horse rider', 'Ride along the shore, ₦2,000 only.', 0], ['Coconut seller', 'Fresh coconut, cold and sweet!', 0], ['Beachgoer', 'This breeze dey cure stress.', 0]],
    jetty: [['Boatman', 'Life jacket first, then we move.', 1], ['Ticket clerk', 'Next boat leaves in ten minutes.', 0], ['Fisherman', 'The catch was small this morning.', 0], ['Commuter', 'Water no get go-slow.', 0]],
    stadium: [['Coach', 'Two more laps, then shooting drills.', 0], ['Fan', 'Up the Eagles!', 0], ['Groundsman', 'Mind the fresh lines.', 1], ['Ticket tout', 'Best seats, small money!', 0]],
    mall: [['Shopper', 'The sale on the second floor is serious.', 0], ['Security', 'Bags open at the door, please.', 0], ['Cinema usher', 'The 6pm show is almost full.', 0]],
    mosque: [['Imam', 'Jumat service starts at one.', 0], ['Worshipper', 'Peace be unto you.', 0], ['Caretaker', 'Shoes off at the steps, please.', 0]],
    church: [['Usher', 'Welcome! The choir is warming up.', 0], ['Chorister', 'We have been practising all week.', 0], ['Pastor', 'Service starts at nine, come early.', 0]],
    govt: [['Guard', 'Only appointments past this gate.', 1], ['Aide', 'The commissioner is in a meeting.', 0], ['Visitor', 'I came to see how government works.', 0]],
    police: [['Desk officer', 'Write your statement here. Who did it?', 0], ['IPO', 'Investigation is ongoing.', 0], ['Complainant', 'They took my phone right at the bus stop.', 0], ['Suspect\'s mother', 'My son did nothing, I swear.', 0], ['Lawyer', 'Bail is free. Read the sign.', 0]],
    polling: [['Presiding officer', 'Card and thumb, then the cubicle. One person, one vote.', 0], ['Agent', 'We are watching the count, every paper.', 0], ['Voter', 'I have been in this queue since seven.', 0], ['Observer', 'Peaceful so far. Write that down.', 0]],
    hospital: [['Nurse', 'Take a number and sit down, please.', 0], ['Doctor', 'Drink water and rest, you hear?', 0], ['Patient', 'The queue is long today.', 0], ['Paramedic', 'Clear the way for the ambulance!', 1]],
    bank: [['Teller', 'Next customer, please.', 0], ['Security', 'One person at a time in the door.', 0], ['Customer', 'The ATM swallowed my card again.', 0]],
    workshop: [['Mechanic', 'Your engine needs small work, oga.', 1], ['Apprentice', 'Pass me the spanner, the ten.', 1], ['Customer', 'How much for the brake pads?', 0]],
    dealer: [['Sales rep', 'This one is tokunbo, very clean.', 0], ['Buyer', 'Can I test drive it?', 0], ['Mechanic', 'Engine is sound, I checked it.', 1]],
    salon: [['Barber', 'Low cut or fade today?', 0], ['Stylist', 'Braids take four hours, sit tight.', 0], ['Customer', 'Make it sharp for the owambe.', 0]],
    gym: [['Trainer', 'Ten more reps, you can do it!', 0], ['Member', 'Leg day is the hardest day.', 0], ['Receptionist', 'Monthly plan or day pass?', 0]],
    music: [['Sound engineer', 'Check, one two, one two.', 1], ['Musician', 'We go from highlife to afrobeat.', 0], ['Fan', 'This band is fire!', 0]],
    campus: [['Lecturer', 'Assignments are due on Friday.', 0], ['Student', 'The library is full again.', 0], ['Porter', 'Visitors sign in at the lodge.', 0]],
    tech: [['Developer', 'The demo crashed, then it worked.', 0], ['Founder', 'We are raising a seed round.', 0], ['Designer', 'Make the logo bigger, they said.', 0]],
    estate: [['Gateman', 'Who are you here to see?', 1], ['Resident', 'Light has been steady this week.', 0], ['Gardener', 'The hedges grow fast in rainy season.', 0]]
  };
  // How a trip arrives in a scene: road rides pull up at the gate, boats at the pier, choppers on the helipad; the rest walk in.
  var VENUE_ARRIVE = { danfo: 'danfo', brt: 'brt', rail: 'brt', cab: 'cab', keke: 'keke', okada: 'okada', car: 'car', ferry: 'boat', boat: 'boat', heli: 'heli' };
  var VENUE_WATER = { jetty: { x: 5.0, y: 1.0, lane: 0.9 }, beach: { x: 4.6, y: 2.1, lane: 1.2 } };
  // The car you drive, as the engine picks it: your chosen one, else the fastest you own.
  function myRideColor() {
    var dv = S.vehicles && S.driving >= 0 ? S.vehicles[S.driving] : null;
    if (!(dv && D.VEHICLES[dv.id] && D.VEHICLES[dv.id].kind === 'car')) { dv = null; (S.vehicles || []).forEach(function (v) { var V = D.VEHICLES[v.id]; if (V && V.kind === 'car' && (!dv || V.speed > D.VEHICLES[dv.id].speed)) dv = v; }); }
    return dv ? D.VEHICLES[dv.id].color : '#c9ccd2';
  }
  // The look of a place's yard: a few by id, the rest by its map glyph, then by its type.
  var VENUE_BY_GLYPH = { wave: 'beach', umbrella: 'beach', boat: 'jetty', yacht: 'jetty', ball: 'stadium', stadium: 'stadium', film: 'mall', mosque: 'mosque', hall: 'church', cross: 'hospital', badge: 'govt', ballot: 'govt', gavel: 'govt', book: 'campus', hotel: 'nightlife', dice: 'nightlife', tower: 'tech', naira: 'bank', car: 'dealer', scissors: 'salon', dumbbell: 'gym', note: 'music', cap: 'campus', laptop: 'tech', phone: 'tech', estate: 'estate', club: 'jetty' };
  // Nightlife rooms drawn in 3D: the club strips, lounges and the members' house (not the harbour, which has its own scene).
  // Every other kind of place opens as a street scene or an interior hall in 3D; music venues use the club hall.
  var PLACE3D = { landmark: 'plaza', motf: 'plaza', fahidi: 'plaza', trafalgar: 'plaza', stpauls: 'plaza', canary: 'plaza', oxcircus: 'plaza', selfridges: 'plaza', harrods: 'plaza', shoreditch: 'plaza', livst: 'plaza', castle: 'plaza', burj: 'plaza', desert: 'plaza', bigben: 'plaza', towerbridge: 'plaza', londoneye: 'park', blackstar: 'plaza', shop: 'street', conference: 'hall', funpark: 'park', rail: 'street', polo: 'park', waterpark: 'park', bowling: 'hall', eatery: 'street', workshop: 'street', motorpark: 'street', salon: 'street', bank: 'street', hospital: 'hall', police: 'hall', polling: 'hall', court: 'hall', library: 'hall', hotel: 'hall', casino: 'hall', office: 'hall', dealer: 'street', refinery: 'street', airport: 'street', tech: 'hall', gym: 'hall', cinema: 'hall', music: 'club', campus: 'plaza' };
  function NIGHT3D(pl) { return (pl.type === 'nightlife' && pl.glyph === 'glass' && !/^harbour_/.test(pl.id)) || pl.id === 'club_tidewater'; }
  function venueSet(pl) {
    if (/refinery|yards|docks|ph_port/.test(pl.id)) return 'refinery';
    if (DEP_PLACES[pl.id] || pl.id === 'new_airport_site' || pl.glyph === 'plane') return 'airport';
    if (pl.glyph === 'dome') return pl.type === 'services' ? 'church' : 'govt';
    if (pl.glyph === 'tool') return 'workshop';
    if (pl.glyph === 'club' && pl.type === 'nightlife') return 'nightlife';
    return VENUE_BY_GLYPH[pl.glyph] || (VENUE_CREW[pl.type] ? pl.type : 'outdoors');
  }
  function vHash(str, n) { var h = 2166136261; for (var i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return Math.imul(h ^ n, 2654435761) >>> 0; }
  // A stranger dressed from the wardrobe, the same each game hour.
  function venueStranger(seed, ix) {
    var h = vHash(seed, ix), ids = Object.keys(D.CLOTHES), pick = function (slot, k) { var l = ids.filter(function (c) { return D.CLOTHES[c].slot === slot; }); return l[(h >>> k) % l.length]; };
    var dress = (h >>> 3) % 5 === 0, outfit = dress ? { dress: pick('dress', 4) } : { top: pick('top', 5), bottom: pick('bottom', 9) };
    outfit.shoes = pick('shoes', 13);
    return { look: { skin: h % D.LOOKS.skin.length, hair: (h >>> 6) % D.LOOKS.hair.length, shape: (h >>> 11) % 3 }, outfit: outfit };
  }
  // A sign-sized name for an action: the part before any colon or bracket, cut at a word and never ending on a small word.
  var VENUE_STOP = /^(a|an|the|in|at|as|on|of|for|to|and|with|from|by|your|my)$/i;
  function venueShort(label) {
    var base = label.replace(/\s*\(.*?\)/g, '').split(/[:,–]/)[0].trim();
    if (base.length <= 24) return base;
    var out = []; base.split(' ').some(function (w) { if ((out.concat(w).join(' ')).length > 24) return true; out.push(w); return false; });
    while (out.length > 1 && VENUE_STOP.test(out[out.length - 1])) out.pop();
    return out.join(' ') || base.slice(0, 24);
  }
  function venueActs(pl) {
    var here = S.loc === pl.district, avail = here ? L.availableActions(S) : [];
    var shift = here && S.job && careersAt(pl).indexOf(S.job.id) >= 0 ? avail.filter(function (x) { return x.id === 'work_shift'; })[0] : null;
    var out = shift ? [{ id: 'work_shift', def: { label: shift.label }, a: shift, icon: '💼', short: 'Clock in', off: !!shift.disabled }] : [];
    if (pl.id === 'theatre' && S.rules >= 31) { // rules 31: this week's show and the crew gig, before the rest
      var TBn = L.theatreBill(S).now;
      [['th_show', { label: 'Watch ' + TBn.title, when: TBn.when }, TBn.icon, 'Watch the show'], ['th_crew', D.THEATRE_CREW, '🛠️', 'Stage crew']].forEach(function (r) {
        var a = avail.filter(function (x) { return x.id === r[0]; })[0]; out.push({ id: r[0], def: r[1], a: a || null, icon: r[2], short: r[3], off: !a || a.disabled });
      });
    }
    if (S.rules >= 41 && (pl.id === 'ldn_canary' || pl.id === 'dxb_mall')) avail.filter(function (x) { return /^bizlic_/.test(x.id); }).forEach(function (a) { // rules 41: the business visa or trade licence
      out.push({ id: a.id, def: a, a: a, icon: '📝', short: 'Business licence', off: !!a.disabled });
    });
    if (S.rules >= 40) avail.filter(function (x) { return pl.id === 'pitch' ? /^league_(train|match)$/.test(x.id) : pl.id === 'stadium' && x.id === 'league_final'; }).forEach(function (a) { // rules 40: the league's training, matches and the cup final
      out.push({ id: a.id, def: a, a: a, icon: '⚽', short: a.id === 'league_train' ? 'Training' : a.id === 'league_final' ? 'Cup final' : 'Matchday', off: !!a.disabled });
    });
    if (S.rules >= 38) avail.filter(function (x) { return pl.id === 'eko_convention' ? /^stage_(manager|headline)$/.test(x.id) : pl.id === 'theatre' && x.id === 'stage_rehearse'; }).forEach(function (a) { // rules 38: the stage career's acts
      out.push({ id: a.id, def: a, a: a, icon: a.minigame ? '🎮' : a.id === 'stage_manager' ? '✍️' : '🎼', short: a.id === 'stage_manager' ? 'Sign a manager' : a.id === 'stage_headline' ? 'Headline' : 'Rehearse', off: !!a.disabled });
    });
    if (S.rules >= 35) avail.filter(function (x) { return /^yf_/.test(x.id) && L.yearFests(S).some(function (f) { return f.place === pl.id && x.id.indexOf('yf_' + f.id + '_') === 0; }); }).forEach(function (a) { // rules 35: this place's festival tickets and gig
      out.push({ id: a.id, def: a, a: a, icon: a.gig ? '🦺' : '🎟️', short: a.gig ? 'Volunteer' : 'Ticket', off: !!a.disabled });
    });
    if (pl.id === 'harbour_live' && S.rules >= 32) avail.filter(function (x) { return /^df_/.test(x.id); }).forEach(function (a) { // rules 32: Eko Detty Fest tickets, food and the gate gig
      out.push({ id: a.id, def: a, a: a, icon: a.gig ? '🦺' : a.id === 'df_food' ? '🍢' : '🎆', short: a.gig ? 'Volunteer' : a.id === 'df_food' ? 'Food village' : a.id === 'df_regular' ? 'Fest ticket' : a.id === 'df_vip' ? 'VIP' : 'Table', off: !!a.disabled });
    });
    return out.concat(pl.acts.filter(function (aid) { return !(S.rules >= 31 && aid === 'suru_theatre'); }).map(function (aid) {
      var def = (D.PLACE_ACTIONS[pl.district] || []).filter(function (x) { return x.id === aid; })[0]; if (!def) return null;
      var a = avail.filter(function (x) { return x.id === aid; })[0];
      return { id: aid, def: def, a: a || null, icon: actIcon(def), short: venueShort(def.label), off: !a || a.disabled };
    }).filter(Boolean)).concat(S.rules >= 18 ? (D.BRANCH_ACTS[pl.id] || []).map(function (def) {
      var a = avail.filter(function (x) { return x.id === def.id; })[0];
      return { id: def.id, def: def, a: a || null, icon: actIcon(def), short: venueShort(def.label), off: !a || a.disabled };
    }) : []).concat(S.rules >= 19 ? (D.CIVIC_ACTS[pl.id] || []).filter(function (def) { return !def.minRules || S.rules >= def.minRules; }).map(function (def) {
      var a = avail.filter(function (x) { return x.id === def.id; })[0];
      return { id: def.id, def: def, a: a || null, icon: actIcon(def), short: venueShort(def.label), off: !a || a.disabled };
    }) : []).concat(S.rules >= 18 ? (D.FESTIVALS[pl.id] || []).filter(function (def) { return (!def.minRules || S.rules >= def.minRules) && (!def.fw || S.rules >= 51) && (!def.when || !def.when.months || def.when.months.indexOf(L.monthIndex(S)) >= 0); }).map(function (def) {
      var a = avail.filter(function (x) { return x.id === def.id; })[0];
      return { id: def.id, def: def, a: a || null, icon: '🎊', short: venueShort(def.label), off: !a || a.disabled, fest: true };
    }) : []).concat(S.rules >= 17 && !pl.club && !pl.civic ? (D.INSIDE[D.insideKind(pl)] || []).map(function (def) { // festivals (in season) come before the everyday inside acts, so they get a sign
      var a = avail.filter(function (x) { return x.id === def.id; })[0];
      return { id: def.id, def: def, a: a || null, icon: actIcon(def), short: venueShort(def.label), off: !a || a.disabled, inside: true };
    }) : []);
  }
  // Which rides a place sells inside: dealers everything (null), jetties boats, airports aircraft, motor parks road vehicles; false: none.
  function venueSells(pl) {
    if (pl.dealer) return null;
    return { jetty: ['boat'], airport: ['heli', 'jet'], motorpark: ['car', 'bus'] }[D.insideKind(pl)] || false;
  }
  function venueNamed(pl) {
    var out = [];
    Object.keys(D.NPCS).forEach(function (k) {
      var n = D.NPCS[k], wp = CAREER_PLACE[n.career], home = D.PLACES.filter(function (p) { return p.id === wp && p.district === n.district; })[0] || D.PLACES.filter(function (p) { return p.district === n.district; })[0];
      if (home && home.id === pl.id) out.push({ name: n.name, role: n.role, npc: k, line: 'Sit down, make we gist. An hour, ₦500 for drinks.' });
    });
    Object.keys(D.LOCALS || {}).forEach(function (k) {
      var lo = D.LOCALS[k], R0 = D.ROOMS[lo.room];
      if (R0 && R0.place === pl.id) out.push({ name: lo.name, role: lo.role, line: lo.text + ' Find them in the live room here.' });
    });
    return out;
  }
  function venueScene(pl) {
    var set = venueSet(pl), hr = Math.floor(S.t / 60), crew = VENUE_CREW[pl.civic] || VENUE_CREW[set], seed = pl.id + ':' + hr, n = 3 + vHash(seed, 1) % 4, acts = venueActs(pl), slots = Math.max(1, Math.min(8, acts.length));
    var people = [];
    for (var i = 0; i < n; i++) {
      var role = crew[vHash(seed, 20 + i) % crew.length], st = venueStranger(seed, i);
      people.push({ look: st.look, outfit: st.outfit, label: role[0], line: role[1], slot: vHash(seed, 40 + i) % 8, hat: role[2] && (set === 'refinery' || set === 'workshop') ? '#f2c200' : null, vest: role[2] ? (set === 'hospital' ? '#2fa36b' : set === 'beach' || set === 'jetty' ? '#e2652b' : '#f39c12') : null });
    }
    // Live players in this district stand here too, under their @handles.
    (online.peerList || []).filter(function (p) { return p.d === pl.district && !online.muted[p.by] && p.look; }).slice(0, 4).forEach(function (p, k) {
      people.push({ look: p.look, outfit: {}, label: handleOf(p.by), line: 'a player here now. Say hello below.', slot: (k * 3 + 2) % 8, live: true, say: venueSay(pl.id, p.by) });
    });
    // Named characters: the NPCs at their workplace (or the first place in their district), and locals at their room's place.
    venueNamed(pl).forEach(function (nm, k) { var st = venueStranger(nm.name, 0); people.push({ look: st.look, outfit: st.outfit, label: nm.name + ' · ' + nm.role, line: nm.line, named: true, npc: nm.npc || null, slot: (vHash(nm.name, 5) + k) % 8 }); });
    var commuters = [0, 1].map(function (k) { var st = venueStranger(pl.id + ':c', k); return { look: st.look, outfit: st.outfit, hat: set === 'refinery' ? '#f2c200' : null, vest: set === 'refinery' ? '#f39c12' : null }; });
    // While the ride view is still up, hold the arrival (and keep you off the yard) until it closes.
    var riding = !!document.getElementById('ride-view'), here = S.loc === pl.district && !riding, trip = !riding && ui.trip && ui.trip.to === pl.district && Date.now() - ui.trip.at < 120000 ? ui.trip : null;
    var worksHere = S.job && careersAt(pl).indexOf(S.job.id) >= 0, h0 = L.hour(S), bub = ui.venueBubble && ui.venueBubble.place === pl.id && Date.now() - ui.venueBubble.at < 7000 ? ui.venueBubble.text : null;
    return {
      name: pl.name, set: set, acts: acts, people: people, commuters: commuters, night: h0 >= 19 || h0 < 6, weather: /^ldn_/.test(pl.district) ? (vHash('ldnrain', L.day(S)) % 3 ? 'rain' : 'clear') : L.weatherNow(S) || 'clear', grey: /^ldn_/.test(pl.district),
      rain: (ui.rainUntil && Date.now() < ui.rainUntil && ui.rainPlace === pl.id) || (NIGHT3D(pl) && vHash(pl.id + ':rain', Math.floor(Date.now() / 300000)) % 4 === 0), letter: huntLetterAt(pl), civic: pl.civic || (D.insideKind(pl) === 'hospital' ? 'hospital' : null), board: civicBoard(pl),
      gem: (function () { var gm = gemsLeft().filter(function (x) { return x.place === pl.id; })[0]; return gm ? { n: gm.n, slot: vHash(pl.id, 7 + gm.n) % 8 } : null; })(),
      sign: pl.name.toUpperCase().slice(0, 30), signBg: set === 'refinery' ? '#1f3b63' : set === 'nightlife' ? '#8e24aa' : '#1f3b63',
      shuttle: set === 'refinery' ? 'staff' : set === 'airport' || set === 'govt' || set === 'estate' || set === 'dealer' ? 'cab' : set === 'stadium' || set === 'campus' ? 'brt' : ['danfo', 'keke', 'okada', 'cab'][vHash(pl.id, 3) % 4],
      me: here ? { look: S.look, outfit: S.outfit, extra: myExtra(), label: worksHere ? 'You · ' + D.CAREERS[S.job.id].titles[S.job.level] : 'You', me: true, say: venueSay(pl.id, online.me || 'me') || bub, vest: worksHere ? (set === 'hospital' ? '#2fa36b' : '#f39c12') : null, hat: (set === 'refinery' || set === 'workshop') && (worksHere || ui.venueSlot != null) ? '#ffffff' : null } : null,
      meSlot: ui.venueSlot != null ? ui.venueSlot : Math.min(5, slots - 1),
      arrive: trip ? VENUE_ARRIVE[trip.mode] || null : null, arriveKey: trip ? 'trip:' + trip.at : '', water: VENUE_WATER[set] || null,
      arriveColor: trip && trip.mode === 'car' ? myRideColor() : null,
      chauffeur: trip && trip.mode === 'car' && (S.staff || []).some(function (x) { return x.id === 'driver' || x === 'driver'; }) ? (function () { var st = venueStranger('chauffeur', 0); return { look: st.look, outfit: { top: Object.keys(D.CLOTHES).filter(function (c) { return D.CLOTHES[c].slot === 'top'; })[0], bottom: Object.keys(D.CLOTHES).filter(function (c) { return D.CLOTHES[c].slot === 'bottom'; })[0] }, hat: '#17181a' }; })() : null
    };
  }
  // The last thing someone said here, for 7 seconds over their head.
  function venueSay(id, by) { var m = (online.venueChat || []).filter(function (x) { return x.venue === id && x.by === by && Date.now() - x.at < 7000; }).pop(); return m ? m.text : null; }
  function sendVenue(text) {
    var id = ui.venueOpen; if (!id) return;
    var r = chatClean(text); if (!r.ok) { ui.venueWhy = r.why; mountVenue(); return; }
    var wait = CH.canSend(online.sentTimes, Date.now(), online.blocked); if (wait) { ui.venueWhy = wait; mountVenue(); return; }
    ui.venueWhy = ''; online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
    online.venueChat = (online.venueChat || []).concat([{ venue: id, by: online.me || 'me', text: r.text, at: Date.now() }]).slice(-40);
    var ni = document.getElementById('venue-in'); if (ni) ni.value = '';
    if (online.room) online.room.emit('deck', { venue: id, text: r.text }).catch(function () {});
    mountVenue(); setTimeout(mountVenue, 7200);
  }
  function venueChatView(pl) {
    var log = (online.venueChat || []).filter(function (m) { return m.venue === pl.id && Date.now() - m.at < 600000; }).slice(-5), live = !!online.room;
    return '<div class="section venue-chat"><h3>💬 Chat here</h3>' + (log.length ? '<ul class="feed">' + log.map(function (m) { return '<li><b>' + esc(m.by === (online.me || 'me') ? 'You' : handleOf(m.by)) + '</b> ' + esc(m.text) + '</li>'; }).join('') + '</ul>' : '') +
      (ui.venueWhy ? '<p class="why">' + esc(ui.venueWhy) + '</p>' : '') +
      '<div class="chat-send"><input id="venue-in" maxlength="' + CH.MAX + '" placeholder="Say something to players in ' + esc(D.DISTRICTS[pl.district].name) + '…" aria-label="Chat message" autocomplete="off"><button class="btn sm go" id="venue-send" data-venuesend="1">Send</button></div>' +
      '<p class="note">' + (live ? 'Players in ' + esc(D.DISTRICTS[pl.district].name) + ' see it. ' : 'No one else is online right now, so only you see it. ') + 'Chat is filtered and never stored.</p></div>';
  }
  function venuePanel(pl) {
    var here = S.loc === pl.district, acts = venueActs(pl), crowd = venueScene(pl).people.length + (here ? 1 : 0);
    return '<div class="ap-head"><b>' + esc(pl.icon || '📍') + ' ' + esc(pl.name) + '</b><span class="muted">' + esc(D.DISTRICTS[pl.district].name) + ' · ' + crowd + ' here · ' + esc(L.clockLabel(S)) + '</span><button class="btn sm ghost" id="venue-fold" data-venuefold="1" aria-expanded="' + !ui.venueFold + '" aria-label="' + (ui.venueFold ? 'Show the panel' : 'Fold the panel away') + '">' + (ui.venueFold ? '▴' : '▾') + '</button><button class="btn sm ghost" id="venue-close" data-venueclose="1" aria-label="Leave the scene">✕</button></div>' +
      (huntLetterAt(pl) ? '<div class="hunt-here" style="--hc:' + huntNow().color + '">✨ Something is glowing here! ' + (here ? 'Walk into it or tap it to catch it.' : 'Come here to catch it.') + '</div>' : '') +
      (function () { var gm = gemsLeft().filter(function (x) { return x.place === pl.id; })[0]; return gm ? '<div class="gem-here"><span>💎 A gem is hidden in this yard. Tap it' + (here ? '' : ' once you are here') + '.</span>' + (here ? '<button class="btn sm" id="vgem-' + gm.n + '" data-gem="' + gm.n + '">Pick it up · ' + N(L.nextGemPrize(S, gemToday())) + '</button>' : '') + '</div>' : ''; })() +
      playbill(pl) + (pl.id === 'theatre' || pl.id === 'eko_convention' ? careerCard('venue') : '') + (pl.id === 'pitch' || pl.id === 'stadium' ? leagueCard('venue') : '') + (pl.id === 'harbour_live' ? festCard('venue') : '') + yearFestCards('venue', pl.id) + (venueNamed(pl).length ? '<p class="note">Here: ' + venueNamed(pl).map(function (n) { return '<b>' + esc(n.name) + '</b> (' + esc(n.role) + ')'; }).join(', ') + '. Tap them in the yard.</p>' : '') +
      (pl.shop ? shopPanel(pl) : '') + (pl.shop ? (here ? '' : rideRow(pl.district)) : here ? venueTabs(pl, acts) : '<p class="note">You are in ' + esc(D.DISTRICTS[S.loc].name) + '. Take a ride to ' + esc(D.DISTRICTS[pl.district].name) + ': it pulls up at the gate and you walk in.</p>' + rideRow(pl.district) + venueExtras(pl)) +
      (S.loc === pl.district ? venueChatView(pl) : '');
  }
  // Rules 31: the National Theatre's billboard as a card: now showing, coming soon, past shows (✓ the ones you saw).
  // Rules 40: the Eko Sunday League card: sign for a team, next fixture, recent results, the table, the cup final.
  function leagueCard(where) {
    var V = L.leagueView ? L.leagueView(S) : null; if (!V) return '';
    var av = availMemo(), here = S.loc === 'mushin';
    var head = '<div class="league-card"><div class="fc-lab">⚽ EKO SUNDAY LEAGUE · SEASON ' + V.season + (V.finalWeek ? ' · CUP FINAL WEEK' : ' · MATCHDAY ' + V.round + ' OF 7') + '</div>';
    if (!V.joined) return head + '<h3>Sign for a team</h3><p class="fc-meta">Eight neighbourhood teams, matches on Sundays at 16:00 at the Mushin pitch, training on Wednesday evenings. League champions share ' + N(V.prize) + '; the cup final pays ' + N(V.cupPrize) + '.</p>' +
      (here ? '<div class="lg-teams">' + V.teams.map(function (t, i) { var a = av.filter(function (x) { return x.id === 'league_join_' + i; })[0]; return '<button class="btn sm" id="lg-join-' + i + '-' + where + '" data-act="league_join_' + i + '"' + (a && !a.disabled ? '' : ' disabled') + '>' + esc(t) + '</button>'; }).join('') + '</div>' : '<p class="fc-meta">Come to the street football pitch in Mushin to sign.</p>') + '</div>';
    var mine = function (x) { return x.you ? ' class="you"' : ''; };
    return head + '<h3>' + esc(V.team) + (V.titles ? ' · 🏆×' + V.titles : '') + (V.cups ? ' · 🥇×' + V.cups : '') + '</h3>' +
      (V.next ? '<p class="fc-head">Next: <b>' + (V.next.home ? 'v ' : 'away at ') + esc(V.next.opp) + '</b>, Sunday 16:00 at the Mushin pitch' + (V.form ? ' · training form ' + V.form : '') + '</p>' : '') +
      (V.final ? '<p class="fc-head">Cup final, Sunday 16:00 at the National Stadium: <b>' + esc(V.final.a) + ' v ' + esc(V.final.b) + '</b>' + (V.final.youIn ? ' (you are in it!)' : '') + '</p>' : '') +
      (V.results.length ? '<p class="fc-meta">' + V.results.map(function (r) { return 'R' + r.round + ' ' + (r.gf > r.ga ? 'W' : r.gf === r.ga ? 'D' : 'L') + ' ' + r.gf + '–' + r.ga + ' v ' + esc(r.opp) + (r.you ? '' : ' (you sat out)'); }).join(' · ') + '</p>' : '') +
      '<table class="lg-table"><thead><tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>' + V.table.map(function (x) { return '<tr' + mine(x) + '><td>' + x.pos + '</td><td>' + esc(x.name) + '</td><td>' + x.p + '</td><td>' + x.w + '</td><td>' + x.d + '</td><td>' + x.l + '</td><td>' + (x.gd > 0 ? '+' : '') + x.gd + '</td><td><b>' + x.pts + '</b></td></tr>'; }).join('') + '</tbody></table></div>';
  }
  // Rules 38: the stage career card: level, rep, practice, manager, what unlocks next, and this week's Top 10.
  function careerCard(where) {
    var C = L.stageCareer ? L.stageCareer(S) : null; if (!C) return ''; var ch = L.stageChart(S), pct = C.next ? Math.round((C.rep - (C.rep >= 60 ? 60 : C.rep >= 30 ? 30 : 0)) / ((C.next.at - (C.rep >= 60 ? 60 : C.rep >= 30 ? 30 : 0)) || 1) * 100) : 100;
    var hint = !C.manager ? (C.canSign ? 'You can sign with a manager at Eko Convention Centre (Victoria Island).' : 'Reach 30 rep to sign with a manager.') : C.canHeadline ? (S.stage && S.stage.headWeek === L.week(S) ? 'You headlined this week. Next Saturday you can again.' : 'Headline at Eko Convention Centre on Saturday nights, 20:00–23:00, once a week.') : 'Reach 60 rep to headline Eko Convention Centre.';
    return '<div class="career-card"><div class="fc-lab">🎤 STAGE CAREER</div><h3>' + esc(C.level) + ' act · ' + C.rep + ' rep</h3>' +
      '<div class="cc-bar" role="img" aria-label="' + pct + '% to the next level"><i style="width:' + Math.max(0, Math.min(100, pct)) + '%"></i></div>' +
      '<p class="fc-meta">' + (C.next ? C.next.at - C.rep + ' rep to ' + esc(C.next.name) : 'Top of the bill') + ' · practice ' + C.practice + '/10 · ' + (C.manager ? 'manager: Eko Talent Management' : 'no manager yet') + '</p><p class="fc-meta">' + esc(hint) + ' Rehearse at the National Theatre (Monday to Saturday, 10:00–17:00).</p>' +
      '<div class="pb-lab" style="margin-top:8px">LASGIDI LIVE TOP 10 · THIS WEEK</div><ol class="cc-chart">' + ch.rows.map(function (r) { return '<li class="' + (r.you ? 'you' : '') + '"><span class="fc-n">' + r.pos + '</span><b>' + esc(r.you ? 'You' : r.name) + '</b><span class="num">' + r.score + '</span></li>'; }).join('') + '</ol>' +
      (ch.you > 10 ? '<p class="fc-meta">You are number ' + ch.you + ' this week.</p>' : '') + '</div>';
  }
  function playbill(pl) {
    if (pl.id !== 'theatre' || !(S.rules >= 31)) return '';
    var B = L.theatreBill(S), n = B.now;
    var row = function (x, tag) { return '<li class="pb-row"><span class="pb-k" style="--pc:' + esc(x.color) + '">' + x.icon + ' ' + esc(x.kindName) + '</span><span class="pb-t"><b>' + esc(x.title) + '</b><span class="muted">' + esc(x.by) + '</span></span><span class="pb-when">' + tag + '</span></li>'; };
    return '<div class="playbill" style="--pc:' + esc(n.color) + '"><div class="pb-now"><div class="pb-lab">🎭 NOW SHOWING' + (n.on ? ' <span class="pb-live">ON NOW</span>' : '') + '</div>' +
      '<h3>' + esc(n.title) + '</h3><p class="muted">' + n.icon + ' ' + esc(n.kindName) + ' · ' + esc(n.by) + '</p><p>' + esc(n.blurb) + '</p>' +
      '<p class="pb-meta">' + esc(n.whenLabel) + ' · ticket ' + N(n.cost) + (n.seen ? ' · ✓ you saw it' : '') + '</p></div>' +
      '<div class="pb-col"><div class="pb-lab">COMING SOON</div><ul>' + B.next.map(function (x, i) { return row(x, i ? 'in 2 weeks' : 'next week'); }).join('') + '</ul></div>' +
      (B.past.length ? '<div class="pb-col"><div class="pb-lab">PAST SHOWS</div><ul>' + B.past.map(function (x) { return row(x, (x.weeksAgo === 1 ? 'last week' : x.weeksAgo + ' weeks ago') + (x.seen ? ' · ✓ seen' : '')); }).join('') + '</ul></div>' : '') +
      (S.loc === pl.district ? '<button type="button" class="btn sm" id="th-inside" data-theatrein="1">' + (ui.theatreIn === pl.id ? '🚪 Go back outside' : '🎭 Go inside the hall') + '</button>' : '<p class="pb-meta" style="padding:0 14px 12px">Come to Surulere to go inside.</p>') + '</div>';
  }
  // A place's own desks and boards: departures, clubs, the cruise, rooms, the estate office, japa, HR desks, shares.
  function venueExtras(pl) {
    return (DEP_PLACES[pl.id] ? departuresView(pl) : '') + (pl.club ? clubView(pl.club) : '') + (pl.cruise ? cruiseCard() : '') + roomCardFor(pl.id) + (pl.hydepark ? hydeParkView() : '') +
      (pl.id === 'airport' && !S.challenge ? japaView() : '') + hrCards(pl) + (pl.shares ? sharesCard(pl) : '') + clubBanner(pl) + radioBanner(pl) + civicView(pl);
  }
  /* ---------- Police divisions and polling units (rules 19): live boards, drawn only ---------- */
  var CASE_KINDS = ['Phone theft', 'Fake bank alert', 'Car break-in', 'Fight at a bus stop', 'Land dispute', 'Missing goat', 'Noise complaint', 'Okada accident', 'Burglary', 'Shop lifting', 'Online fraud', 'Unpaid debt'];
  var CASE_STEPS = [['Reported', '#2f6fd0'], ['Under investigation', '#f2a516'], ['Suspect in cell', '#d0453a'], ['Charged to court', '#8e44ad'], ['Bail granted', '#16a35a'], ['Closed', '#7a7f87']];
  // The station's day, from the real clock: cases move a step every 40 minutes; people in and out all day.
  function policeLive(pl) {
    var now = Date.now(), slot = Math.floor(now / 600000), h = new Date(now).getHours(), rows = [];
    for (var k = 0; k < 7; k++) { var sid = slot - k * 3, v = vHash(pl.id + ':case', sid), step = Math.min(CASE_STEPS.length - 1, Math.floor((now / 600000 - sid) / 4));
      rows.push({ no: 'LAG/' + (sid % 900 + 100) + '/' + new Date(now).getFullYear(), what: CASE_KINDS[v % CASE_KINDS.length], step: CASE_STEPS[step] }); }
    var base = vHash(pl.id + ':day', Math.floor(now / 86400000)) % 9;
    return { rows: rows, inToday: base + Math.round(h * 2.6), outToday: base + Math.round(h * 2.2), cell: 2 + (vHash(pl.id, slot) % 6) };
  }
  function pollLive(pl) {
    if (!G) return null;
    var e = govState(townWeek()).e, unit = pl.district;
    var end = new Date(); end.setUTCHours(24, 0, 0, 0); var dow = end.getUTCDay(); // closes at the end of Sunday (UTC)
    while (end.getUTCDay() !== 1) end = new Date(end.getTime() + 86400000);
    return { phase: govPhase(), total: e.units[unit] || 0, all: e.total, rows: e.rows.map(function (r) { return { party: G.PARTIES[r.ticket.party], votes: r.units[unit] || 0 }; }), closes: end.getTime() };
  }
  function civicBoard(pl) {
    if (pl.civic === 'police') { var P = policeLive(pl), mine = (S.cases || []).slice(-2).reverse();
      return { title: 'LIVE CASES · ' + D.DISTRICTS[pl.district].name.toUpperCase(), rows: mine.map(function (c) { return ['★ ' + c.no + ' · ' + c.what, c.status === 'open' ? 'Your case: open' : c.status === 'solved' ? 'Your case: solved' : 'Your case: gone cold', '#2f6fd0']; }).concat(P.rows.map(function (r) { return [r.no + ' · ' + r.what, r.step[0], r.step[1]]; })).slice(0, 7),
        foot: 'IN TODAY ' + P.inToday + '   OUT ' + P.outToday + '   IN THE CELL ' + P.cell }; }
    if (pl.civic === 'polling') { var V = pollLive(pl); if (!V) return null;
      return { title: 'LIVE RESULTS · ' + pl.name.toUpperCase(), rows: V.rows.length ? V.rows.map(function (r) { return [r.party.icon + ' ' + r.party.short + ' · ' + r.party.name, String(r.votes), r.party.color]; }) : [['No tickets on the ballot yet', '', '#7a7f87']],
        foot: V.phase === 'election' ? 'LIVE COUNT · ' + V.total + ' VOTES HERE · ' + V.all + ' IN LAGOS' : 'POLLS OPEN SATURDAY' }; }
    return null;
  }
  function accreditedNow() { return readJSON('lasgidi.accr.v1', '') === townWeek(); }
  // Club moments (rules 19): raining money and shutting the club down show in the room for a while.
  function clubMoment(id) {
    if (/^club_.*_(rain|bottle|vip|shutdown)$/.test(id)) { ui.rainUntil = Date.now() + (/_shutdown$/.test(id) ? 120000 : 25000); ui.rainPlace = ui.venueOpen; }
    if (/^poll_.*_accredit$/.test(id)) writeJSON('lasgidi.accr.v1', townWeek()); // accreditation counts for this real election week
    if (/^club_.*_shutdown$/.test(id)) ui.shutdown = { at: Date.now(), place: ui.venueOpen };
  }
  function radioBanner(pl) {
    var hr = L.hour(S); if (!(pl.type === 'nightlife' || pl.type === 'music') || !(hr >= 19 || hr < 5)) return '';
    var np = radioPlaying(); return '<div class="radio-bar"><span>📻 Club radio</span>' + (np ? '<b>“' + esc(np.title) + '” · ' + esc(handleOf(np.id)) + '</b>' : '<b>House mix</b>') + '<button class="btn sm" id="radio-open" data-tab="phone" data-app="radio">Play your song here</button></div>';
  }
  function clubBanner(pl) {
    var sd = ui.shutdown && ui.shutdown.place === pl.id && Date.now() - ui.shutdown.at < 15 * 60000 ? ui.shutdown : null;
    if (!sd) return '';
    return '<div class="shutdown"><b>' + esc(handleOf(online.me || 'me') || 'You') + ' SHUT DOWN THE CLUB!</b><span>The whole night is on you. Everybody here is your guest tonight 🔒</span></div>';
  }
  function civicView(pl) {
    if (pl.civic === 'police') {
      var P = policeLive(pl), mine = S.cases || [];
      return '<div class="section civic"><h3>🚓 Live at the station</h3><p class="note">' + nOf(P.inToday, 'people') + ' came in today, ' + P.outToday + ' went out. ' + P.cell + ' in the cell now. Bail is free.</p>' +
        (mine.length ? '<div class="label">Your cases</div><div class="list">' + mine.slice(-4).reverse().map(function (c) { return '<div class="item"><div><h3>' + esc(c.no) + ' · ' + esc(c.what) + '</h3><div class="meta"><span>Opened day ' + (c.day + 1) + '</span><span>' + (c.mob ? 'IPO "mobilised"' : 'Not mobilised') + '</span><span>' + c.checks + ' follow-ups</span></div></div><b class="num">' + (c.status === 'open' ? '🔎 Open' : c.status === 'solved' ? '✅ Solved' : '🧊 Cold') + '</b></div>'; }).join('') + '</div>' : '') +
        '<div class="label">Case board</div><div class="list">' + P.rows.map(function (r) { return '<div class="item"><div><h3>' + esc(r.no) + '</h3><div class="meta"><span>' + esc(r.what) + '</span></div></div><b class="num" style="color:' + r.step[1] + '">' + esc(r.step[0]) + '</b></div>'; }).join('') + '</div></div>';
    }
    if (pl.civic === 'polling') {
      var V = pollLive(pl); if (!V) return '';
      var mineUnit = myUnit() === pl.district, left = Math.max(0, V.closes - Date.now()), hh = Math.floor(left / 3600000), mm = Math.floor(left % 3600000 / 60000);
      return '<div class="section civic"><h3>🗳️ ' + (V.phase === 'election' ? 'Live count · ' + nOf(V.total, 'votes') + ' · closes in ' + hh + 'h ' + mm + 'm' : 'Polls open on Saturday') + '</h3>' +
        '<p class="note">' + (mineUnit ? 'This is your polling unit.' : 'Your polling unit is ' + esc(unitName(myUnit())) + ' (where your home is). You can watch the count here, but vote there.') + '</p>' +
        (V.rows.length ? '<div class="list">' + V.rows.map(function (r) { return '<div class="item"><div><h3>' + esc(r.party.icon + ' ' + r.party.name) + '</h3></div><b class="num">' + r.votes + '</b></div>'; }).join('') + '</div>' : '') + '</div>' +
        (mineUnit && V.phase === 'election' && S.rules >= 19 ? govVote(!!(online.db && online.me) && accreditedNow()).replace(/<div class="section"><h3>📘[\s\S]*?<\/ul><\/div>/, '') + (accreditedNow() ? '' : '<p class="note">Get accredited at the desk first, then the ballot opens.</p>') : '');
    }
    return '';
  }
  // Inside a place: Do (its own acts and, from rules 17, its everyday ones), Rides (buy or sell transport), Here (its desks).
  function venueTabs(pl, acts) {
    var sells = venueSells(pl), extra = venueExtras(pl), tabs = [['do', '🎯 Do'], ['rides', sells === false ? '🅿️ Your rides' : '🔑 Buy · sell rides']];
    if (extra) tabs.push(['here', '🏢 Here']);
    var tab = tabs.some(function (t) { return t[0] === ui.venueTab; }) ? ui.venueTab : (pl.dealer ? 'rides' : 'do');
    var bar = '<div class="seg venue-tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" class="seg-b' + (t[0] === tab ? ' sel' : '') + '" id="vt-' + t[0] + '" data-venuetab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
    if (tab === 'rides') {
      if (sells !== false) return bar + dealerView((sells ? 'Sold here: ' + sells.map(function (k) { return { car: 'cars, keke and bikes', bus: 'danfo buses', boat: 'boats', heli: 'helicopters', jet: 'jets' }[k]; }).join(', ') + '. ' : '') + 'Selling pays half of what you paid.', sells);
      var keep = ui.dealerTab; ui.dealerTab = 'garage'; var g = dealerView(); ui.dealerTab = keep;
      return bar + '<p class="note">Drive or sell what you own from here. To buy, walk into a car dealer, a jetty (boats), an airport (aircraft) or a motor park.</p>' + g;
    }
    if (tab === 'here') return bar + extra;
    return bar + '<p class="note">Tap a sign in the yard, or a person to hear them. Workers and visitors come in by ' + esc({ refinery: 'staff bus', airport: 'cab' }[venueSet(pl)] || 'danfo, keke and okada') + ' all day.</p>' +
      (!acts.length ? '<p class="note">Nothing to do here yet. Try the other tabs.</p>' : (function () {
        var closedRow = function (x) { return '<div class="item"><div><h3>' + esc(x.def.label) + '</h3><div class="meta"><span>' + esc(x.def.when ? whenText(x.def.when) : 'Not open now') + '</span></div></div></div>'; };
        if (acts.length <= 5) return '<div class="list">' + acts.map(function (x) { return x.a ? actionRow(x.a) : closedRow(x); }).join('') + '</div>';
        // Long walk-in lists are grouped like the Do tab; what is shut right now folds into its own section.
        var live = acts.filter(function (x) { return x.a; }).map(function (x) { return x.a; }), shut = acts.filter(function (x) { return !x.a; }), key = 'venue:' + pl.id + ':shut';
        var shutOpen = ui.actGrp && ui.actGrp[key] != null ? ui.actGrp[key] : false;
        return groupedActs(live, 'venue:' + pl.id) + (shut.length ? '<details class="act-grp"' + (shutOpen ? ' open' : '') + '><summary data-actgrp="' + key + '"><span>🕒 Not open now</span><small>' + shut.length + '</small></summary><div class="list">' + (shutOpen ? shut.map(closedRow).join('') : '') + '</div></details>' : '');
      })());
  }
  // A walk-in always opens: "Opening…" shows at once while three.js loads, and if the 3D scene fails on this phone
  // (an old GPU, memory, a slow or stalled download) the drawn 2D yard opens instead.
  var venue3dBroken = false;
  function mountVenue() {
    try { mountVenueIn(false); }
    catch (e) {
      if (window.console) console.error('Walk-in 3D failed, using the 2D yard:', e);
      venue3dBroken = true; var ov0 = document.getElementById('venue-view'); if (ov0) ov0.remove();
      if (beachStage) { try { beachStage.stop(); } catch (x) {} beachStage = null; } venueStage = null;
      try { mountVenueIn(true); } catch (e2) { if (window.console) console.error('Walk-in failed:', e2); }
    }
  }
  function mountVenueIn(flat) {
    if (!lateReady) { whenLate(function () { mountVenueIn(flat); }); return; } // website: scene code still downloading
    var ov = document.getElementById('venue-view'), pl = ui.venueOpen && S ? placeById(ui.venueOpen) : null;
    if (!pl || ui.cruiseOpen || ui.airportOpen || ui.roomOpen) { if (ov) ov.remove(); if (venueStage) venueStage.stop(); ambience(null); return; }
    // Beaches open in real 3D (three.js loads on first need); every other place uses the drawn yard. Fall back to the yard if 3D fails.
    var want3d = (venueSet(pl) === 'beach' || pl.id === 'lekki_hyde_park' || /^harbour_/.test(pl.id) || NIGHT3D(pl) || venueSet(pl) === 'stadium' || D.insideKind(pl) === 'market' || D.insideKind(pl) === 'jetty' || D.insideKind(pl) === 'park' || /^(church|mosque|govt|culture|eatery|workshop|motorpark|salon|bank|hospital|dealer|refinery|tech|gym|cinema|music|campus|airport|police|polling|court|library|hotel|casino|office|conference|funpark|rail|polo|waterpark|bowling|shop|blackstar|bigben|towerbridge|londoneye|burj|desert|castle|canary|oxcircus|selfridges|harrods|shoreditch|livst|trafalgar|stpauls|motf|fahidi|landmark)$/.test(D.insideKind(pl)) || venueSet(pl) === 'airport') && !!window.LasgidiBeach3D; // beaches, the lakeside estate, the harbour and the clubs
    if (flat || venue3dBroken) want3d = false;
    if (want3d && threeState !== 'ready' && threeState !== 'failed') {
      if (!ov) { ov = document.createElement('div'); ov.id = 'venue-view'; ov.className = 'cruise-view venue-view venue-loading'; ov.setAttribute('data-kind', 'loading'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', pl.name); ov.innerHTML = '<div class="vl-box"><div class="vl-spin" aria-hidden="true"></div><p>Opening ' + esc(pl.name) + '…</p><button type="button" class="btn sm ghost" id="venue-close-loading" data-venueclose="1">Close</button></div>'; document.body.appendChild(ov); }
      loadThree(mountVenue); return;
    }
    var kind = want3d && window.THREE ? '3d' : '2d';
    if (kind === '3d' && !beachStage) { beachStage = window.LasgidiBeach3D ? window.LasgidiBeach3D.create(venueCallbacks()) : null; if (!beachStage) kind = '2d'; }
    window.__venue = kind === '3d' ? beachStage : flatStage; // handle for tests
    if (kind === '3d' && !beachStage) kind = '2d';
    if (ov && ov.getAttribute('data-kind') !== kind) { if (venueStage) venueStage.stop(); ov.remove(); ov = null; }
    if (kind === '2d' && !flatStage) flatStage = window.LasgidiVenue.create(venueCallbacks());
    venueStage = kind === '3d' ? beachStage : flatStage;
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'venue-view'; ov.className = 'cruise-view venue-view'; ov.setAttribute('data-kind', kind); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', pl.name);
      var pn = document.createElement('div'); pn.className = 'cv-panel ap-panel'; pn.id = 'venue-panel'; ov.appendChild(venueStage.el); ov.appendChild(pn); document.body.appendChild(ov); venueKey = '';
    }
    var html = venuePanel(pl), pn0 = document.getElementById('venue-panel');
    if (html !== venueKey) { var inp = document.getElementById('venue-in'), val = inp ? inp.value : '', foc = document.activeElement && document.activeElement.id === 'venue-in'; pn0.innerHTML = html; venueKey = html; var ni = document.getElementById('venue-in'); if (ni) { ni.value = val; if (foc) ni.focus(); } }
    ov.classList.toggle('folded', !!ui.venueFold);
    var sc = venueScene(pl); sc.villas = pl.id === 'white_sand_beach'; sc.mode = pl.id === 'lekki_hyde_park' ? 'estate' : /^harbour_/.test(pl.id) ? 'harbour' : NIGHT3D(pl) ? 'club' : venueSet(pl) === 'stadium' ? 'stadium' : D.insideKind(pl) === 'market' ? 'market' : D.insideKind(pl) === 'jetty' ? 'jetty' : D.insideKind(pl) === 'park' ? 'park' : /^(church|mosque|govt)$/.test(D.insideKind(pl)) || /^(theatre|abj_tower_pl)$/.test(pl.id) ? 'plaza' : pl.id === 'abj_crafts_pl' ? 'market' : D.insideKind(pl) === 'culture' ? 'gallery' : PLACE3D[D.insideKind(pl)] || 'beach'; sc.kind = D.insideKind(pl); if (pl.id === 'freedom') sc.mode = 'park'; if (sc.kind === 'campus') sc.mode = 'plaza'; sc.street = pl.id === 'pitch'; sc.day = L.day(S); sc.club = pl.id === 'harbour_club'; sc.placeId = pl.id; sc.shop = pl.shop || null; sc.month = L.monthIndex(S); sc.fw = S.rules >= 51 && sc.month === 10 && L.week(S) % 4 === 1 && (L.dow(S) === 5 || L.dow(S) === 6); // Eko Fashion Weekend sc.rooftop = /lounge/.test(pl.id); sc.hour = L.hour(S);
    if (pl.id === 'theatre' && S.rules >= 31) { var TB = L.theatreBill(S); sc.th = { title: TB.now.title, kind: TB.now.kind, by: TB.now.by, color: TB.now.color, on: TB.now.on, when: TB.now.whenLabel, next: TB.next[0].title, last: TB.past[0] ? TB.past[0].title : '', inside: ui.theatreIn === pl.id && S.loc === pl.district }; sc.th.key = [sc.th.title, sc.th.inside ? sc.th.on : '', sc.th.inside, sc.th.last].join('|'); if (sc.th.inside) { sc.mode = 'hall'; sc.kind = 'auditorium'; } }
    var gig = (D.PLACE_ACTIONS.island || []).filter(function (x) { return x.id === 'isl_harbour_concert'; })[0]; sc.show = !!gig && L.inWindow(S, gig.when);
    var YF = S.rules >= 35 ? L.yearFests(S).filter(function (f) { return f.phase === 'on' && f.place === pl.id; })[0] : null; sc.fdress = YF ? { id: YF.id, name: YF.name, color: YF.color } : null; // festival dressing in the 3D walk-in
    var FF = S.rules >= 32 && pl.id === 'harbour_live' ? L.dettyFest(S) : null; sc.fest = FF && FF.phase === 'on' ? { night: FF.night, head: FF.tonight.head, theme: FF.tonight.theme } : null; if (sc.fest && FF.on) sc.show = true; venueStage.update(sc); venueStage.start();
    ambience(prefs.sound && !document.hidden ? AMBIENCE_OF[sc.set] || 'street' : null);
  }
  var beachStage = null, flatStage = null;
  function venueCallbacks() {
    return {
        walk: prefs.walk3d !== false, onWalk: function (on) { prefs.walk3d = !!on; writeJSON(PREF_KEY, prefs); }, // walking in 3D (🚶), remembered
        onPhoto: function (cv) { var p0 = placeById(ui.venueOpen); ui.photoFrom = 'venue'; takePhoto(cv, p0 ? p0.name : 'Lasgidi'); },
        onLetter: function () { var p0 = placeById(ui.venueOpen); if (p0) huntCatch(p0); },
        onGem: function (n) {
          var p0 = placeById(ui.venueOpen);
          if (!p0 || S.loc !== p0.district) { ui.toasts.push({ msg: 'Ride there first, then pick up the gem.', ok: false }); renderToasts(); return; }
          var gid = gemToday(); run(function () { return L.collectGem(S, gid, n); });
        },
        onNpc: function (k) {
          var a = L.availableActions(S).filter(function (x) { return x.id === 'npc_' + k; })[0];
          if (!a) { ui.toasts.push({ msg: 'Ride to ' + D.DISTRICTS[D.NPCS[k].district].name + ' to gist with ' + D.NPCS[k].name + '.', ok: false }); renderToasts(); return; }
          if (a.disabled) { ui.toasts.push({ msg: a.disabled, ok: false }); renderToasts(); return; }
          run(function () { return L.doAction(S, a.id); });
        },
        onAct: function (i) {
        var p0 = placeById(ui.venueOpen), x = p0 && venueActs(p0)[i]; if (!x) return;
        if (S.loc !== p0.district) { ui.toasts.push({ msg: 'Ride to ' + D.DISTRICTS[p0.district].name + ' first, then walk in.', ok: false }); renderToasts(); return; }
        if (!x.a || x.a.disabled) { ui.toasts.push({ msg: (x.a && x.a.disabled) || (x.def.when ? 'Open ' + whenText(x.def.when) : 'Not open now'), ok: false }); renderToasts(); return; }
        if (x.id === 'work_shift' && ui.shiftLive) return; // already on shift (see the shift panel)
        if (x.id === 'work_shift' && !ui.shiftLive && S.job) { ui.venueSlot = i; startLiveShift(); return; }
        ui.venueSlot = i; run(function () { var r = L.doAction(S, x.id); if (r && r.ok) { ui.activity = activityFor(x.id); ui.activityAt = Date.now(); if (x.id === 'work_shift') ui.venueBubble = { place: p0.id, text: '💼 ' + String(r.msg || 'Shift done.').slice(0, 56), at: Date.now() }; } return r; });
      } };
  }
  /* ---------- the live airport: an animated scene with Departures and Arrivals boards ---------- */
  var AIRLINES = [['EA', 'Eagle Air'], ['LG', 'Lagoon Airways'], ['SJ', 'Savannah Jet'], ['AW', 'Atlantic Wings'], ['NX', 'Niger Express']];
  var AIR_CODES = { lagos: 'LOS', abuja: 'ABV', ph: 'PHC', accra: 'ACC', kumasi: 'KMS', ldn: 'LHR', dxb: 'DXB', ctn: 'CPT' };
  // A deterministic board for this game day, between Lagos, Port Harcourt and Abuja: an airliner about every
  // 30 minutes at gates 1–5, and a chopper shuttle about every 90 minutes from helipads H1–H4. Status follows the clock.
  function fids(kind) {
    var dayN = Math.floor(S.t / 1440), now = S.t % 1440, city = L.cityOf(S), out = [];
    var others = Object.keys(AIR_CODES).filter(function (c) { return c !== city; }).map(function (c) { return D.CITIES[c].name; });
    // Heathrow is a world hub: long-haul routes, with the game's cities among them, and no helicopter shuttle.
    if (city === 'ldn') others = ['Lagos', 'Abuja', 'Accra', 'Dubai', 'Cape Town', 'New York JFK', 'Paris CDG', 'Toronto', 'Johannesburg', 'Amsterdam', 'Nairobi', 'Lagos'];
    function row(mins, h, heli) {
      var al = AIRLINES[h % AIRLINES.length], dest = others[(h >>> 3) % others.length], late = (h >>> 9) % 7 === 0 ? 35 : 0, at = mins + late, diff = at - now;
      var status = kind === 'dep' ? (diff < -6 ? 'Departed' : diff < 6 ? 'Final call' : diff < 22 ? 'Boarding' : diff < 45 ? 'Gate open' : late ? 'Delayed' : 'On time') : (diff < -25 ? 'Landed' : diff < 0 ? 'Baggage' : diff < 20 ? 'Approaching' : late ? 'Delayed' : 'Expected');
      return { at: at, time: pad(Math.floor(at / 60) % 24) + ':' + pad(at % 60), code: heli ? 'HL ' + (10 + h % 80) : al[0] + ' ' + (100 + (h % 800)), airline: heli ? 'Lagoon Heli shuttle' : al[1], city: dest, kind: heli ? 'heli' : 'jet', gate: heli ? 'H' + (1 + (h >>> 5) % 4) : 1 + (h >>> 5) % 5, status: status, diff: diff };
    }
    for (var i = 0; i < 10; i++) {
      var slot = Math.floor(now / 30) - 2 + i, mins = slot * 30 + (kind === 'arr' ? 12 : 0) + 5; if (mins < 300 || mins > 1400) continue;
      out.push(row(mins, Math.imul(dayN * 131 + slot * 17 + (kind === 'arr' ? 7 : 0), 2654435761) >>> 0, false));
    }
    for (var j = 0; j < (city === 'ldn' ? 0 : 4); j++) {
      var hs = Math.floor(now / 90) - 1 + j, hm = hs * 90 + (kind === 'arr' ? 40 : 20); if (hm < 360 || hm > 1260) continue;
      out.push(row(hm, Math.imul(dayN * 977 + hs * 31 + (kind === 'arr' ? 3 : 0), 2654435761) >>> 0, true));
    }
    out.sort(function (x, y) { return x.at - y.at; });
    var past = out.filter(function (r) { return r.diff < -6; }).slice(-1), rest = out.filter(function (r) { return r.diff >= -6; });
    return past.concat(rest).slice(0, 7);
  }
  // Each gate's flight: the next one boarding from it, or an empty stand if its last flight just left.
  function gateStates(dep) {
    return [1, 2, 3, 4, 5].map(function (n) {
      var next = dep.filter(function (r) { return r.gate === n && r.status !== 'Departed'; })[0], gone = dep.filter(function (r) { return r.gate === n && r.status === 'Departed'; })[0];
      if (next && next.diff < 60) return { code: next.code, status: next.status };
      return gone ? { code: gone.code, status: 'Departed' } : {};
    });
  }
  function announcements(dep, arr) {
    var out = [];
    dep.forEach(function (r) {
      var where = r.kind === 'heli' ? 'helipad ' + r.gate : 'gate ' + r.gate, who = r.kind === 'heli' ? 'Chopper shuttle ' + r.code : r.airline + ' flight ' + r.code;
      if (r.status === 'Final call') out.push('Final call for passengers on ' + who + ' to ' + r.city + '. Please proceed to ' + where + ' now.');
      else if (r.status === 'Boarding') out.push(who + ' to ' + r.city + ' is now boarding at ' + where + '.');
      else if (r.status === 'Gate open') out.push(who + ' to ' + r.city + ': ' + where + ' is open for boarding shortly.');
      else if (r.status === 'Delayed') out.push('We regret that ' + who + ' to ' + r.city + ' is delayed. New time ' + r.time + '.');
    });
    arr.forEach(function (r) { if (r.status === 'Baggage') out.push(r.code + ' from ' + r.city + ' has landed. Bags on belt ' + (1 + r.at % 4) + '.'); });
    return out.slice(0, 4);
  }
  // Inside the terminal: how many people are at each stage right now, worked out from the board, plus live players here.
  function terminalNow(dep, arr) {
    var pax = function (r) { var n = parseInt(String(r.code).replace(/\D/g, ''), 10); return r.kind === 'heli' ? 2 + n % 4 : 40 + n % 90; }; // choppers seat a handful
    var zones = [
      ['🧳', 'Check-in', dep.filter(function (r) { return r.kind === 'jet' && r.diff >= 40 && r.diff < 130; }), function (r) { return Math.round(pax(r) * 0.6) + ' checking in for ' + r.code + ' to ' + r.city + ' · counters ' + (r.gate * 2 - 1) + '–' + (r.gate * 2 + 2); }],
      ['🛂', 'Security', dep.filter(function (r) { return r.kind === 'jet' && r.diff >= 20 && r.diff < 70; }), function (r) { return Math.round(pax(r) * 0.3) + ' in the queue for ' + r.code + ' to ' + r.city; }],
      ['🪑', 'Departure lounge', dep.filter(function (r) { return r.kind === 'jet' && r.diff >= 6 && r.diff < 45; }), function (r) { return Math.round(pax(r) * 0.5) + ' waiting near gate ' + r.gate + ' for ' + r.code; }],
      ['🛫', 'Boarding', dep.filter(function (r) { return /Boarding|Final call/.test(r.status); }), function (r) { return (r.kind === 'heli' ? pax(r) : Math.round(pax(r) * 0.8)) + ' boarding ' + r.code + ' to ' + r.city + ' at ' + (r.kind === 'heli' ? 'helipad ' : 'gate ') + r.gate; }],
      ['🚁', 'Heliport lounge', dep.filter(function (r) { return r.kind === 'heli' && r.diff >= -6 && r.diff < 60; }), function (r) { return pax(r) + ' VIPs for ' + r.code + ' to ' + r.city + ' · ' + r.time; }],
      ['🛄', 'Arrivals hall', arr.filter(function (r) { return /Baggage|Landed/.test(r.status) && r.diff > -45; }), function (r) { return Math.round(pax(r) * 0.7) + ' off ' + r.code + ' from ' + r.city + (r.status === 'Baggage' ? ', at the belts' : ', heading out'); }]
    ];
    return zones.map(function (z) { var lines = z[2].map(z[3]), n = lines.reduce(function (a, l) { return a + (parseInt(l, 10) || 0); }, 0); return { icon: z[0], name: z[1], n: n, lines: lines.slice(0, 3) }; });
  }
  function airportPlayers() {
    var apd = (D.PLACES.filter(function (p) { return p.id === (ui.airportPlace || 'airport'); })[0] || {}).district, out = [];
    if (S.loc === apd) out.push({ label: 'You', me: true, act: ui.activity ? ACTIVITIES[ui.activity] || 'here' : 'here', female: false });
    (online.peerList || []).filter(function (p) { return p.d === apd && !online.muted[p.by]; }).slice(0, 5).forEach(function (p) { out.push({ label: handleOf(p.by), act: p.act ? ACTIVITIES[p.act] || 'here' : 'in the terminal' }); });
    return out;
  }
  var airportStage = null, airportKey = '';
  function airportPanel() {
    var tab = ui.fidsTab || 'dep', dep = fids('dep'), arr = fids('arr'), rows = tab === 'arr' ? arr : dep, cls = { Boarding: 'st-go', 'Final call': 'st-go', 'Gate open': 'st-go', Departed: 'st-off', Landed: 'st-off', Baggage: 'st-go', Approaching: 'st-go', Delayed: 'st-late' };
    var ann = announcements(dep, arr), tabBtn = function (k, txt) { return '<button type="button" role="tab" class="dep-tab' + (tab === k ? ' on' : '') + '" id="fids-' + k + '" data-fidstab="' + k + '" aria-selected="' + (tab === k) + '">' + txt + '</button>'; };
    var body;
    if (tab === 'inside') {
      var zones = terminalNow(dep, arr), pl = airportPlayers();
      body = '<div class="term-now">' + zones.map(function (z) { return '<div class="term-zone"><b>' + z.icon + ' ' + esc(z.name) + ' <span class="muted">· ' + z.n + ' people</span></b>' + (z.lines.length ? '<ul>' + z.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' : '<p class="muted">Quiet right now.</p>') + '</div>'; }).join('') + '</div>' +
        '<div class="term-zone"><b>🧍 Players at the airport</b>' + (pl.length ? '<ul>' + pl.map(function (p) { return '<li><b>' + esc(p.label) + '</b> · ' + esc(p.act) + '</li>'; }).join('') + '</ul>' : '<p class="muted">No players here right now.</p>') + '</div>' +
        '<p class="note">Counts come from the live board: people check in about two hours out, clear security, wait in the lounge and board as their flight is called.</p>';
    } else {
      body = '<div class="fids-wrap"><table class="fids"><thead><tr><th>Time</th><th>Flight</th><th>' + (tab === 'dep' ? 'To' : 'From') + '</th><th>Type</th><th>Gate</th><th>Status</th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td class="num">' + r.time + '</td><td class="num">' + esc(r.code) + '</td><td>' + esc(r.city) + '</td><td>' + (r.kind === 'heli' ? '🚁 Heli' : '✈️ Jet') + '</td><td class="num">' + r.gate + '</td><td class="' + (cls[r.status] || '') + '">' + esc(r.status) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }
    return '<div class="ap-head"><b>🛬 ' + esc(ui.airportName || 'Airport') + '</b><span class="muted">' + esc(L.clockLabel(S)) + '</span><button class="btn sm ghost" id="ap-photo" data-photo="airport" aria-label="Take a photo">📷</button><button class="btn sm ghost" id="ap-close" data-airportclose="1" aria-label="Close the airport view">✕</button></div>' +
      (ann.length ? '<div class="ap-ann" role="status" aria-live="polite">📢 ' + esc(ann[Math.floor(Date.now() / 8000) % ann.length]) + '</div>' : '') +
      '<div class="dep-tabs sm" role="tablist">' + tabBtn('dep', '🛫 Departures') + tabBtn('arr', '🛬 Arrivals') + tabBtn('inside', '👥 Inside the terminal') + '</div>' + body +
      '<div class="inline"><button class="btn sm go" id="ap-book" data-airportgo="air">✈️ Book a flight</button><button class="btn sm" id="ap-jet" data-airportgo="jet">🛩️ My jet</button><button class="btn sm" id="ap-chop" data-airportgo="chopper">🚁 Chopper</button></div>' +
      '<p class="note">Tap the gates, the private jets or the helipads to book, the terminal to look inside, or the board for times. Airlines are fictional.</p>';
  }
  // Read new announcements aloud (sound on only), once each, after a chime.
  function speakAnnouncement(text) {
    if (!prefs.sound || !text || !window.speechSynthesis) return;
    ui.spoken = ui.spoken || {}; if (ui.spoken[text]) return; ui.spoken[text] = 1;
    try { tone(784, 0, 0.18, 'sine', 0.08); tone(988, 0.2, 0.18, 'sine', 0.08); tone(784, 0.4, 0.3, 'sine', 0.08); var u = new SpeechSynthesisUtterance(text); u.rate = 0.95; u.lang = 'en-GB'; setTimeout(function () { window.speechSynthesis.speak(u); }, 800); } catch (e) {}
  }
  // The tower's call for each movement (every 20 s): always shown in the live banner, spoken after a chime when sound is on.
  function speakLive(text) {
    if (!prefs.sound || !text || !window.speechSynthesis) return;
    try { window.speechSynthesis.cancel(); tone(659, 0, 0.16, 'sine', 0.07); tone(880, 0.18, 0.22, 'sine', 0.07); var u = new SpeechSynthesisUtterance(text); u.rate = 0.98; u.lang = 'en-GB'; setTimeout(function () { window.speechSynthesis.speak(u); }, 600); } catch (e) {}
  }
  function airportMovement(mv) {
    var b = document.getElementById('ap-live'); if (!b || !mv) return;
    b.innerHTML = '<span class="ap-live-ic" aria-hidden="true">' + ({ airliner: mv.phase === 'arr' ? '🛬' : '🛫', jet: '🛩️', heli: '🚁' }[mv.kind]) + '</span><span>' + esc(mv.text) + '</span>';
    b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
    speakLive(mv.text);
  }
  // three.js loads only when the 3D airport is first opened: from the copy inlined in the single-file build, else vendor/.
  var threeState = window.THREE ? 'ready' : 'idle';
  // The website loads the scene and mini-game code after the first screen is drawn, so newcomers can type their name
  // sooner on a slow connection (the 3D icons too: icon3d() draws nothing until they arrive). The one-file build already
  // has all of it inline (LasgidiPlayground is defined).
  var LATE = ['icons', 'playground', 'interior', 'home3d', 'models3d', 'road3d', 'danfo', 'danceoff', 'hawker', 'bole', 'quiz', 'cruise', 'cruise3d',
    'airport', 'airport3d', 'city3d', 'ride3d', 'games3d', 'hall3d', 'venue', 'arcade', 'street3d'];
  var lateReady = !!window.LasgidiPlayground, lateQ = [];
  function whenLate(cb) { if (lateReady) cb(); else lateQ.push(cb); }
  function loadLate() {
    if (lateReady || loadLate.started) return; loadLate.started = true;
    var left = LATE.length;
    var done = function () {
      if (--left) return;
      lateReady = true; var q = lateQ; lateQ = [];
      q.forEach(function (f) { try { f(); } catch (e) {} });
      // Draw the in-game views that were waiting (the map); never while someone is typing.
      // Setup past its first step redraws too, for the home cards' icons.
      var a = document.activeElement; if ((S || (ui.onb && ui.onb.step > 0)) && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { try { render(); } catch (e) {} }
    };
    LATE.forEach(function (n) { var sc = document.createElement('script'); sc.src = 'src/' + n + '.js'; sc.async = false; sc.onload = sc.onerror = done; document.body.appendChild(sc); });
  }
  function loadThree(cb) {
    if (threeState === 'ready' || threeState === 'failed') { cb(); return; }
    if (threeState === 'loading') { (loadThree.q = loadThree.q || []).push(cb); return; }
    threeState = 'loading'; loadThree.q = [cb];
    var timer = setTimeout(function () { done(!!window.THREE); }, 20000); // a stalled download: carry on in 2D
    var done = function (ok) { if (threeState !== 'loading') return; clearTimeout(timer); threeState = ok && window.THREE ? 'ready' : 'failed'; var q = loadThree.q; loadThree.q = []; 
      // Each waiting view mounts in its own task, then the avatars redraw in 3D: taps get answered in between on slow phones.
      var steps = q.map(function (f) { return function () { try { f(); } catch (e) {} }; });
      if (threeState === 'ready') steps.push(function () { faceCache = {}; try { drawHudAvatar(); } catch (e) {} });
      (function next() { var f = steps.shift(); if (!f) return; f(); if (steps.length) setTimeout(next, 0); })(); };
    try {
      var inl = document.getElementById('lsg-three'), sc = document.createElement('script');
      if (inl) { setTimeout(function () { try { sc.textContent = inl.textContent; document.head.appendChild(sc); } catch (e) {} setTimeout(function () { done(!!window.THREE); }, 0); }, 0); return; } // its own task, after the first screen
      sc.src = 'vendor/three.min.js'; sc.onerror = function () { done(false); };
      // On the website the beach scene (the biggest 3D file) is fetched with three.js, not at startup; without it places open in 2D.
      sc.onload = function () { if (window.LasgidiBeach3D) { done(true); return; } var bs = document.createElement('script'); bs.src = 'src/beach3d.js'; bs.onload = bs.onerror = function () { done(true); }; document.head.appendChild(bs); };
      document.head.appendChild(sc);
    } catch (e) { done(false); }
  }
  function mountAirport() {
    if (!lateReady) { whenLate(function () { mountAirport(); }); return; } // website: scene code still downloading
    var ov = document.getElementById('airport-view');
    if (ui.airportOpen && S && !ov && threeState !== 'ready' && threeState !== 'failed') { loadThree(mountAirport); return; }
    if (!ui.airportOpen || !S) { if (ov) ov.remove(); if (ui.apTimer) { clearInterval(ui.apTimer); ui.apTimer = null; } if (airportStage && airportStage.dispose) { airportStage.dispose(); airportStage = null; } return; }
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'airport-view'; ov.className = 'cruise-view airport-view'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Live airport view');
      if (airportStage && airportStage.city !== L.cityOf(S)) { if (airportStage.dispose) airportStage.dispose(); airportStage = null; } // each city's airport has its own look
      if (!airportStage) { airportStage = (window.LasgidiAirport3D && window.THREE && window.LasgidiAirport3D.create({ city: L.cityOf(S), onTap: airportTap, onMovement: airportMovement })) || window.LasgidiAirport.create({ onTap: airportTap, onMovement: airportMovement }); airportStage.city = L.cityOf(S); }
      function airportTap(k) {
        if (k === 'parking') return;
        if (k === 'terminal') { ui.fidsTab = 'inside'; mountAirport(); return; }
        if (k === 'board') { ui.fidsTab = ui.fidsTab === 'arr' ? 'dep' : 'arr'; mountAirport(); return; }
        airportGo(k === 'departures' ? 'air' : k);
      }
      var pn = document.createElement('div'); pn.className = 'cv-panel ap-panel'; pn.id = 'ap-panel'; if (!airportStage.el.querySelector('#ap-live')) { var live = document.createElement('div'); live.id = 'ap-live'; live.className = 'ap-live'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); airportStage.el.appendChild(live); } ov.appendChild(airportStage.el); ov.appendChild(pn); document.body.appendChild(ov); airportKey = '';
      if (!ui.apTimer) ui.apTimer = setInterval(function () { if (ui.airportOpen) mountAirport(); }, 8000); // rotate the announcements
    }
    var html = airportPanel(); if (html !== airportKey) { document.getElementById('ap-panel').innerHTML = html; airportKey = html; }
    var dep = fids('dep'), arr = fids('arr'), ann = announcements(dep, arr), city = L.cityOf(S), h0 = L.hour(S);
    var own = function (kind) { var v = (S.vehicles || []).filter(function (x) { return D.VEHICLES[x.id] && D.VEHICLES[x.id].kind === kind; })[0]; return v ? D.VEHICLES[v.id].color || '#d4af37' : null; };
    speakAnnouncement(ann.filter(function (a) { return /^Final call|now boarding/.test(a); })[0]);
    airportStage.update({
      name: city === 'lagos' ? 'Murtala Muhammed International Airport II' : city === 'ldn' ? 'London Heathrow Airport' : ui.airportName, code: AIR_CODES[city] || 'LOS', night: h0 >= 19 || h0 < 6, clock: pad(h0) + ':' + pad(S.t % 60),
      board: { dep: dep.slice(0, 6), arr: arr.slice(0, 6) }, gates: gateStates(dep), players: airportPlayers(),
      nextDep: dep.filter(function (r) { return r.status !== 'Departed'; })[0] || null, nextArr: (arr.filter(function (r) { return /Approaching|Expected/.test(r.status); })[0] || {}).code || null,
      myJet: own('jet'), myHeli: own('heli')
    });
    airportStage.start();
  }
  function airportGo(tab) { ui.airportOpen = false; ui.depTab = tab; clearPicks(); ui.place = ui.airportPlace || 'airport'; ui.tab = 'map'; render(); }
  /* ---------- airport departures: Air (cabins, insurance, boarding pass), My jet / charter, Chopper ---------- */
  var DEP_PLACES = { airport: 1, abj_airport_pl: 1, ph_airport_pl: 1, acc_kotoka: 1, kum_airport_pl: 1, ldn_lhr: 1, dxb_dxb: 1, ctn_cpt: 1 };
  // A cab ride to the airport or coach park, if one is open now (for lives that must board there).
  function viaCab(to) { if (S.loc === to) return null; var o = L.travelOptions(S, to).filter(function (x) { return x.mode === 'cab' && !x.disabled; })[0]; return o || null; }
  function departuresView(pl) {
    var tab = ui.depTab || 'air', here = L.cityOf(S), cities = openCities().filter(function (c) { return c !== here && !D.CITIES[c].noAir; }); // no flights to Cape Coast
    var city = cities.indexOf(ui.depCity) >= 0 ? ui.depCity : cities[0], code = D.CITY_CODES;
    var tabs = '<div class="dep-tabs" role="tablist">' + [['air', '✈️ Air'], ['jet', '🛩️ My jet'], ['chopper', '🚁 Chopper']].map(function (x) {
      return '<button type="button" role="tab" aria-selected="' + (tab === x[0]) + '" class="dep-tab' + (tab === x[0] ? ' on' : '') + '" id="dep-' + x[0] + '" data-deptab="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
    var cityRows = function (fn) {
      return '<div class="dep-cities">' + cities.map(function (c) {
        var on = c === city;
        return '<button type="button" class="dep-city' + (on ? ' sel' : '') + '" id="depc-' + c + '" data-depcity="' + c + '"><b>' + code[here] + ' → ' + code[c] + '</b><span>' + esc(D.CITIES[c].name) + '</span><span class="num">' + fn(c) + '</span></button>';
      }).join('') + '</div>';
    };
    var body = '';
    if (tab === 'air') {
      var cabin = D.CABINS[ui.depCabin] ? ui.depCabin : 'economy', ins = !!ui.depInsure, q = L.flightQuote(S, city, cabin, ins);
      body = cityRows(function (c) { return 'from ' + N(L.flightQuote(S, c, 'economy', false).fare || 0) + ' · ' + dur(D.INTERCITY.flight.mins); }) +
        '<div class="cabins">' + Object.keys(D.CABINS).map(function (k) {
          var K = D.CABINS[k], f = L.flightQuote(S, city, k, false);
          return '<button type="button" class="cabin' + (k === cabin ? ' sel' : '') + '" id="cab-' + k + '" data-depcabin="' + k + '"><span class="cab-e">' + K.icon + '</span><b>' + esc(K.name) + '</b><span class="num">' + N(f.fare || 0) + '</span><small>' + esc(K.perk) + '</small></button>';
        }).join('') + '</div>' +
        '<label class="dep-ins"><input type="checkbox" id="dep-insure" data-depinsure="1"' + (ins ? ' checked' : '') + '> 🛡️ Travel insurance (' + Math.round(D.AIR.insure * 100) + '% of the fare): covers a lost bag</label>' +
        '<div class="bpass"><div class="bp-top"><span>BOARDING PASS</span><span>' + esc(D.CABINS[cabin].name) + '</span></div>' +
          '<div class="bp-route"><b>' + code[here] + '</b><span>✈︎ ' + dur(q.far ? q.mins : D.INTERCITY.flight.mins) + '</span><b>' + code[city] + '</b></div>' +
          '<div class="bp-names"><span>' + esc(D.DISTRICTS[D.CITIES[here].airport].name) + '</span><span>' + esc(D.DISTRICTS[D.CITIES[city].airport].name) + '</span></div>' +
          '<div class="bp-lines"><div><span>Fare' + (q.rush > 1 ? ' (morning rush ×' + q.rush + ')' : '') + '</span><span>' + N(q.fare || 0) + '</span></div>' +
          '<div><span>🚕 Cab to the airport</span><span>' + (q.cab ? N(q.cab) : 'Included') + '</span></div>' +
          (ins ? '<div><span>🛡️ Insurance</span><span>' + N(q.insure) + '</span></div>' : '') +
          '<div class="bp-total"><span>Total</span><span>' + N(q.total || 0) + '</span></div><div class="muted"><span>In your wallet</span><span>' + N(S.cash + S.bank) + '</span></div></div>' +
          (q.disabled && /long-haul flight in Travel/.test(q.disabled) ? (function () { var lh = L.intercityOptions(S, city).filter(function (o) { return o.mode === 'flight'; })[0];
            if (!lh) return '<p class="why">No flight to ' + esc(D.CITIES[city].name) + ' from here.</p>';
            var vc = !lh.disabled || !/^Leaves from/.test(lh.disabled) ? null : viaCab(lh.from);
            return '<p class="note">Long-haul: ' + esc(lh.name) + ' · ' + dur(lh.mins) + '</p>' + (lh.disabled && !vc ? '<p class="why">' + esc(lh.disabled) + '</p>' : '') +
              (vc ? '<button class="btn go big-go" id="dep-longhaul" data-flyvia="' + city + ':flight:' + lh.from + '">🚕 Cab to ' + esc(D.DISTRICTS[lh.from].name) + ', then fly · ' + N(vc.cost + lh.cost) + '</button>'
                : '<button class="btn go big-go" id="dep-longhaul" data-fly="' + city + ':flight"' + (lh.disabled ? ' disabled' : '') + '>Book long-haul · ' + N(lh.cost) + '</button>'); })()
          : (q.disabled ? '<p class="why">' + esc(q.disabled) + '</p>' : '') +
          '<button class="btn go big-go" id="dep-book" data-flyclass="' + city + ':' + cabin + ':' + (ins ? 1 : 0) + '"' + (q.disabled ? ' disabled' : '') + '>Book · ' + N(q.total || 0) + '</button>') + '</div>';
    } else if (tab === 'jet') {
      var own = L.ownsJet(S), jq = L.jetQuote(S, city, false), cq = L.jetQuote(S, city, true);
      var mine = (S.vehicles || []).filter(function (v) { return D.VEHICLES[v.id] && D.VEHICLES[v.id].kind === 'jet'; });
      body = '<div class="hangar"><b>🛩️ Private hangar</b>' + (mine.length ? mine.map(function (v) { return '<span class="tail">' + esc(D.VEHICLES[v.id].name) + ' · ' + esc((S.name || 'Your') + "'s") + '</span>'; }).join('') : '<span class="muted">Your hangar bay is empty.</span>') + '</div>' +
        cityRows(function (c) { return N((own ? L.jetQuote(S, c, false) : L.jetQuote(S, c, true)).cost || 0); }) +
        (own ? '<button class="btn go big-go" id="dep-jet" data-flyjet="' + city + ':0"' + (jq.disabled ? ' disabled title="' + esc(jq.disabled) + '"' : '') + '>Fly my jet · fuel and crew ' + N(jq.cost || 0) + '</button>' + (jq.disabled ? '<p class="why">' + esc(jq.disabled) + '</p>' : '')
          : '<p class="note">No jet yet. Lekki luxury motors sells them, or charter one for this trip.</p><div class="inline"><button class="btn sm ghost" id="dep-shop" data-place="lekki_motors">Shop jets</button></div>') +
        '<button class="btn" id="dep-charter" data-flyjet="' + city + ':1"' + (cq.disabled ? ' disabled title="' + esc(cq.disabled) + '"' : '') + '>Charter a jet · ' + N(cq.cost || 0) + '</button>' + (cq.disabled && cq.disabled !== jq.disabled ? '<p class="why">' + esc(cq.disabled) + '</p>' : '');
    } else {
      var qv = (ui.chopQ || '').toLowerCase(), fc = ui.chopCity || 'all';
      var list = D.PLACES.filter(function (p) { return !/_site$/.test(p.id) && D.DISTRICTS[p.district] && (fc === 'all' || L.districtCity(p.district) === fc) && (!qv || (p.name + ' ' + D.DISTRICTS[p.district].name).toLowerCase().indexOf(qv) >= 0); }).slice(0, 30);
      body = '<p class="note">Straight to the door, any place in any city. Not cheap.</p>' +
        '<input type="search" class="chop-q" id="chop-q" placeholder="Search a place" value="' + esc(ui.chopQ || '') + '" aria-label="Search a place">' +
        '<div class="dep-tabs sm">' + ['all'].concat(openCities()).map(function (c) { return '<button type="button" class="dep-tab' + (fc === c ? ' on' : '') + '" id="chopc-' + c + '" data-chopcity="' + c + '">' + (c === 'all' ? 'All' : esc(D.CITIES[c].name)) + '</button>'; }).join('') + '</div>' +
        '<div class="list">' + list.map(function (p) {
          var cq2 = L.chopperQuote(S, p.id);
          return '<div class="item"><div><h3>' + (p.icon || '•') + ' ' + esc(p.name) + '</h3><div class="meta"><span>' + esc(D.DISTRICTS[p.district].name) + '</span><span>' + dur(cq2.mins) + '</span><span class="cost">' + N(cq2.cost) + '</span></div></div><button class="btn sm" id="chop-' + p.id + '" data-chopper="' + p.id + '"' + (cq2.disabled ? ' disabled title="' + esc(cq2.disabled) + '"' : '') + '>Fly</button></div>';
        }).join('') + (list.length ? '' : '<p class="muted">No place matches.</p>') + '</div>';
    }
    return '<section class="departures"><div class="inline" style="justify-content:space-between"><h3>' + (icon3d('jet', '') || '🛫') + ' Departures</h3><button class="btn sm ghost" id="airport-live" data-airportopen="' + pl.id + '">🛬 Live airport view</button></div>' + tabs + body + '</section>';
  }
  // The transport picker on a place sheet: one chip per way to get there, then a big Go button.
  var MODE_ICONS = { danfo: 'bus', brt: 't_brt', cab: 't_taxi', keke: 't_keke', okada: 't_okada', car: 'car', ferry: 'boat', boat: 't_speedboat', heli: 't_heli', trek: 't_walk', rail: 't_train' };
  var MODE_EMOJI = { danfo: '🚐', brt: '🚍', cab: '🚕', keke: '🛺', okada: '🏍️', car: '🚗', ferry: '⛴️', boat: '🚤', heli: '🚁', trek: '🚶', rail: '🚆' };
  function rideRow(dest) {
    var opts = L.travelOptions(S, dest).filter(function (o) { return !(o.mode === 'car' && !S.car); });
    if (!opts.length) return '';
    var ok = opts.filter(function (o) { return !o.disabled; });
    var sel = opts.filter(function (o) { return o.mode === ui.rideMode && !o.disabled; })[0] || ok.slice().sort(function (a, b) { return a.cost - b.cost || a.mins - b.mins; }).filter(function (o) { return o.mode !== 'trek' || ok.length === 1; })[0] || ok[0];
    var rush = opts.some(function (o) { return o.traffic > 1.3; });
    return '<div class="rides" role="radiogroup" aria-label="How to get there">' + opts.map(function (o) {
      var on = sel && o.mode === sel.mode;
      return '<button type="button" class="ride' + (on ? ' sel' : '') + '" role="radio" aria-checked="' + on + '" id="ride-' + o.mode + '" data-ridemode="' + o.mode + '"' + (o.disabled ? ' disabled title="' + esc(o.disabled) + '"' : '') + '>' +
        (icon3d(MODE_ICONS[o.mode]) || '<span class="ride-e">' + (MODE_EMOJI[o.mode] || '🚌') + '</span>') + '<b>' + esc(modeName(o)) + '</b><span class="num">' + (o.cost ? N(o.cost) : o.mode === 'trek' && S.rules >= 17 ? 'Free · open' : 'Free') + '</span></button>';
    }).join('') + '</div>' + (rush ? '<p class="why">🚦 Go-slow: the roads are slow right now.</p>' : '') + (sel && sel.risk ? '<p class="why">' + esc(sel.risk) + '</p>' : '') + (sel && sel.tired ? '<p class="why">🥵 A long, slow walk: you rest on the way and arrive spent and stressed.</p>' : '') +
      (sel ? '<button class="btn go big-go" id="ride-go" data-travel="' + dest + '" data-mode="' + sel.mode + '">Go · ' + (sel.cost ? N(sel.cost) : 'free') + ' · ' + dur(sel.mins) + '</button>' : '<p class="why">No way to get there right now.</p>');
  }
  function icon3d(key, alt) { var src = key && window.LASGIDI_ICONS && window.LASGIDI_ICONS[key]; return src ? '<img class="ic3d" src="' + src + '" alt="' + esc(alt || '') + '" width="32" height="32">' : ''; }
  // Landmarks near the straight line between two districts, for the "now passing" note.
  function passing(from, to) {
    var a = D.DISTRICTS[from], b = D.DISTRICTS[to];
    if (!a || !b) return [];
    var dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    return D.PLACES.filter(function (p) { return p.district !== from && p.district !== to && L.districtCity(p.district) === L.districtCity(from); }).map(function (p) {
      var u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
      if (u < 0.15 || u > 0.85) return null;
      var px = a.x + u * dx - p.x, py = a.y + u * dy - p.y;
      return { name: p.name, d: px * px + py * py, u: u };
    }).filter(function (p) { return p && p.d < 9; }).sort(function (x, y) { return x.d - y.d; }).slice(0, 2).sort(function (x, y) { return x.u - y.u; }).map(function (p) { return p.name; });
  }
  /* ---------- the ride view: a short journey scene with "Now passing" signs ---------- */
  // Mounted outside the app so live re-renders never restart it. Tap anywhere or Arrive to skip.
  // Towns on the road between the cities, for the coach (the real routes, in order).
  // Road distances for the coach routes (km, roughly), for the signs.
  var ROUTE_KM = { 'lagos-abuja': 760, 'lagos-ph': 620, 'abuja-ph': 590, 'lagos-accra': 480, 'abuja-accra': 1240, 'ph-accra': 1100, 'accra-kumasi': 250, 'lagos-kumasi': 730, 'abuja-kumasi': 1490, 'ph-kumasi': 1350, 'accra-capecoast': 145, 'kumasi-capecoast': 220, 'lagos-capecoast': 625, 'abuja-capecoast': 1385, 'ph-capecoast': 1245, 'lagos-ibadan': 130, 'abuja-ibadan': 640, 'ph-ibadan': 650, 'accra-ibadan': 610, 'kumasi-ibadan': 860, 'capecoast-ibadan': 755, 'lagos-enugu': 560, 'abuja-enugu': 330, 'ph-enugu': 260, 'accra-enugu': 1040, 'kumasi-enugu': 1290, 'capecoast-enugu': 1185, 'ibadan-enugu': 520,'lagos-calabar': 850, 'abuja-calabar': 690, 'ph-calabar': 230, 'accra-calabar': 1330, 'kumasi-calabar': 1580, 'capecoast-calabar': 1475, 'ibadan-calabar': 820, 'enugu-calabar': 330 };
  var COACH_ROUTE = { 'lagos-abuja': ['Ojota', 'Ibadan', 'Ogbomosho', 'Ilorin', 'Jebba', 'Mokwa', 'Bida', 'Suleja'], 'lagos-ph': ['Ojota', 'Sagamu', 'Ore', 'Benin City', 'Asaba', 'Onitsha', 'Owerri'], 'abuja-ph': ['Lokoja', 'Okene', 'Auchi', 'Benin City', 'Asaba', 'Owerri'], 'lagos-accra': ['Mile 2', 'Badagry', 'Seme border', 'Cotonou', 'Lomé', 'Aflao border', 'Tema'], 'abuja-accra': ['Lokoja', 'Ibadan', 'Ojota', 'Seme border', 'Cotonou', 'Lomé', 'Aflao border', 'Tema'], 'ph-accra': ['Owerri', 'Benin City', 'Ore', 'Sagamu', 'Seme border', 'Cotonou', 'Lomé', 'Aflao border', 'Tema'], 'accra-kumasi': ['Achimota', 'Nsawam', 'Apedwa', 'Bunso', 'Nkawkaw', 'Konongo', 'Ejisu'], 'lagos-kumasi': ['Mile 2', 'Badagry', 'Seme border', 'Cotonou', 'Lomé', 'Aflao border', 'Accra', 'Nkawkaw', 'Ejisu'], 'abuja-kumasi': ['Lokoja', 'Ibadan', 'Ojota', 'Seme border', 'Lomé', 'Aflao border', 'Accra', 'Nkawkaw'], 'ph-kumasi': ['Owerri', 'Benin City', 'Ore', 'Seme border', 'Lomé', 'Aflao border', 'Accra', 'Nkawkaw'], 'accra-capecoast': ['Kasoa', 'Winneba', 'Apam junction', 'Mankessim', 'Anomabo'], 'kumasi-capecoast': ['Bekwai', 'Obuasi', 'Fosu', 'Assin Praso', 'Jukwa'], 'lagos-capecoast': ['Mile 2', 'Seme border', 'Cotonou', 'Lomé', 'Aflao border', 'Accra', 'Winneba', 'Mankessim'], 'abuja-capecoast': ['Lokoja', 'Ibadan', 'Seme border', 'Lomé', 'Aflao border', 'Accra', 'Winneba'], 'ph-capecoast': ['Benin City', 'Ore', 'Seme border', 'Lomé', 'Aflao border', 'Accra', 'Winneba'], 'lagos-ibadan': ['Ojota', 'Berger', 'Mowe', 'Ibafo', 'Sagamu interchange', 'Ogunmakin', 'Ojoo'], 'abuja-ibadan': ['Suleja', 'Bida', 'Mokwa', 'Jebba', 'Ilorin', 'Ogbomosho', 'Oyo'], 'ph-ibadan': ['Owerri', 'Onitsha', 'Asaba', 'Benin City', 'Ore', 'Ife junction'], 'accra-ibadan': ['Tema', 'Aflao border', 'Lomé', 'Cotonou', 'Seme border', 'Badagry', 'Ojota'], 'kumasi-ibadan': ['Nkawkaw', 'Accra', 'Aflao border', 'Lomé', 'Seme border', 'Ojota'], 'capecoast-ibadan': ['Winneba', 'Accra', 'Aflao border', 'Lomé', 'Seme border', 'Ojota'], 'lagos-enugu': ['Ojota', 'Sagamu', 'Ore', 'Benin City', 'Asaba', 'Onitsha', 'Awka', 'Ugwuoba'], 'abuja-enugu': ['Nyanya', 'Keffi', 'Lafia', 'Makurdi', 'Otukpo', '9th Mile'], 'ph-enugu': ['Aba', 'Umuahia', 'Okigwe', 'Lokpa'], 'accra-enugu': ['Aflao border', 'Lomé', 'Seme border', 'Sagamu', 'Ore', 'Benin City', 'Onitsha'], 'kumasi-enugu': ['Accra', 'Aflao border', 'Seme border', 'Ore', 'Benin City', 'Onitsha'], 'capecoast-enugu': ['Accra', 'Aflao border', 'Seme border', 'Ore', 'Benin City', 'Onitsha'], 'ibadan-enugu': ['Ife junction', 'Ondo', 'Ore', 'Benin City', 'Asaba', 'Onitsha', 'Awka'], 'ph-calabar': ['Aba', 'Ikot Ekpene', 'Itu', 'Odukpani'], 'enugu-calabar': ['Abakaliki', 'Ugep', 'Akamkpa'], 'lagos-calabar': ['Ojota', 'Sagamu', 'Ore', 'Benin City', 'Asaba', 'Owerri', 'Aba', 'Ikot Ekpene', 'Itu'], 'abuja-calabar': ['Keffi', 'Lafia', 'Makurdi', 'Otukpo', 'Ogoja', 'Ikom', 'Akamkpa'], 'ibadan-calabar': ['Ife junction', 'Ore', 'Benin City', 'Onitsha', 'Owerri', 'Aba', 'Itu'], 'accra-calabar': ['Aflao border', 'Lomé', 'Seme border', 'Ore', 'Benin City', 'Aba', 'Itu'], 'kumasi-calabar': ['Accra', 'Aflao border', 'Seme border', 'Ore', 'Benin City', 'Aba'], 'capecoast-calabar': ['Accra', 'Aflao border', 'Seme border', 'Ore', 'Benin City', 'Aba'] };
  // Abuja's and Port Harcourt's own words for the same rides (display only: the engine and its ledger keep the mode names).
  var CITY_MODE_NAMES = { abuja: { danfo: 'City bus', cab: 'Green cab' }, ph: { danfo: 'Bus', cab: 'Drop taxi' }, accra: { danfo: 'Trotro', cab: 'Taxi' }, kumasi: { danfo: 'Tro-tro', cab: 'Taxi' }, capecoast: { danfo: 'Tro-tro', cab: 'Taxi' }, enugu: { danfo: 'Shuttle bus', cab: 'Taxi' }, dxb: { danfo: 'Metro and bus', cab: 'Taxi', okada: 'Scooter', keke: 'Scooter' }, ctn: { danfo: 'MyCiTi bus', cab: 'Taxi', okada: 'Scooter', keke: 'Minibus taxi' }, ldn: { danfo: 'TfL Bus', cab: 'Black cab', okada: 'Rental bike', keke: 'Rental bike', rail: 'TfL Tube' } };
  function modeName(o) { var m = CITY_MODE_NAMES[L.cityOf(S)]; return (m && own(m, o.mode)) ? m[o.mode] : o.name; }
  var RIDE_NAMES = { coach: 'Savanna Line coach', danfo: 'Danfo', brt: 'BRT bus', cab: 'Cab', keke: 'Keke', okada: 'Okada', car: 'Your car', ferry: 'Ferry', boat: 'Speedboat', heli: 'Chopper', trek: 'Trekking', rail: 'Train', flight: 'Flight', jet: 'Private jet' };
  // The ride's sound: an engine that rumbles (a big danfo or coach, a buzzing keke or okada, a smooth car), horns now and
  // then, the ferry's water, a helicopter's chop. Returns a stop function.
  function rideSound(mode) {
    var a = prefs.sound && ctx(); if (!a) return function () {};
    try {
      var t = a.currentTime, out = a.createGain(); out.gain.value = 0.0001; out.gain.exponentialRampToValueAtTime(1, t + 0.6); out.connect(a.destination);
      var parts = [], timers = [], water = mode === 'ferry' || mode === 'boat', heli = mode === 'heli', air = heli || mode === 'flight' || mode === 'jet';
      var base = { danfo: 52, brt: 48, coach: 45, keke: 95, okada: 110, cab: 70, car: 68, trek: 0 }[mode];
      if (base) {
        var o = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain(), lfo = a.createOscillator(), lg = a.createGain();
        o.type = 'sawtooth'; o.frequency.value = base; f.type = 'lowpass'; f.frequency.value = base * 6; g.gain.value = mode === 'cab' || mode === 'car' ? 0.02 : 0.035;
        lfo.frequency.value = mode === 'keke' || mode === 'okada' ? 9 : 4; lg.gain.value = base * 0.08; lfo.connect(lg); lg.connect(o.frequency);
        o.connect(f); f.connect(g); g.connect(out); o.start(); lfo.start(); parts.push(o, lfo);
      }
      if (water || air || base) {
        var len = a.sampleRate * 2, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0), last = 0; for (var i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = water || air ? last * 3.5 : Math.random() * 2 - 1; }
        var src = a.createBufferSource(), nf = a.createBiquadFilter(), ng = a.createGain(); src.buffer = buf; src.loop = true; nf.type = water || air ? 'lowpass' : 'bandpass'; nf.frequency.value = water ? 500 : air ? 900 : 1600; ng.gain.value = water ? 0.06 : air ? 0.05 : 0.008;
        src.connect(nf); nf.connect(ng); ng.connect(out); src.start(); parts.push(src);
        if (heli) { var ch = a.createOscillator(), cg = a.createGain(); ch.frequency.value = 18; cg.gain.value = 0.04; ch.connect(cg); cg.connect(ng.gain); ch.start(); parts.push(ch); }
      }
      var honk = function () { if (!out) return; var hz = mode === 'keke' || mode === 'okada' ? 520 : 370; tone(hz, 0, 0.12, 'square', 0.03); if (Math.random() < 0.6) tone(hz, 0.18, 0.2, 'square', 0.03); timers.push(setTimeout(honk, 1800 + Math.random() * 2600)); };
      if (/^(danfo|brt|keke|okada|cab|coach)$/.test(mode)) timers.push(setTimeout(honk, 900));
      return function () { timers.forEach(clearTimeout); var t2 = a.currentTime; out.gain.cancelScheduledValues(t2); out.gain.setValueAtTime(out.gain.value, t2); out.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.5); setTimeout(function () { parts.forEach(function (x) { try { x.stop(); } catch (e) {} }); out = null; }, 600); };
    } catch (e) { return function () {}; }
  }
  function showRide(from, to, mode, t0) {
    var old = document.getElementById('ride-view'); if (old) old.remove();
    if (!D.DISTRICTS[from] || !D.DISTRICTS[to] || from === to) return;
    var chauffeur = mode === 'car' && (S.staff || []).some(function (x) { return x.id === 'driver' || x === 'driver'; });
    var cm = CITY_MODE_NAMES[L.cityOf(S)], name = chauffeur ? 'VIP chauffeur' : (cm && own(cm, mode) ? cm[mode] : RIDE_NAMES[mode] || 'Ride'), water = mode === 'ferry' || mode === 'boat', air = mode === 'heli' || mode === 'flight' || mode === 'jet';
    var cf = L.districtCity(from), ctt = L.districtCity(to), coach = mode === 'coach', route = coach ? (COACH_ROUTE[cf + '-' + ctt] || (COACH_ROUTE[ctt + '-' + cf] || []).slice().reverse()) : null;
    var railTrip = mode === 'rail' && cf !== ctt, RAIL_STOPS = ['Agege', 'Agbado', 'Papalanto', 'Abeokuta', 'Olodo', 'Omi-Adio']; // the standard-gauge stations between Ebute-Metta and Moniya
    var sights = railTrip ? (cf === 'lagos' ? RAIL_STOPS : RAIL_STOPS.slice().reverse()) : coach ? route : passing(from, to).slice(0, 3);
    // Road signs on the coach: each town shows how far you are from the city you left ("LAGOS 300 KM").
    var tot = coach ? (ROUTE_KM[cf + '-' + ctt] || ROUTE_KM[ctt + '-' + cf] || 0) : 0, subs = coach && tot ? route.map(function (x, i) { return D.CITIES[cf].name.toUpperCase() + ' ' + Math.round((i + 1) / (route.length + 1) * tot / 5) * 5 + ' KM'; }) : null;
    if (!air && !sights.length) {
      var pick = function (d) { var x = D.PLACES.filter(function (p) { return p.district === d && !/_site$/.test(p.id); })[0]; return x ? x.name : D.DISTRICTS[d].name; };
      sights = [pick(from), pick(to)];
    }
    var h = L.hour(S), night = h < 6 || h >= 19, dusk = h >= 17 && h < 19;
    var ic = icon3d(MODE_ICONS[mode] || (air ? 't_heli' : 'car'), name).replace('width="32" height="32"', 'width="64" height="64"');
    var veh = ic || '<span class="rv-emoji">' + (MODE_EMOJI[mode] || (mode === 'flight' || mode === 'jet' ? '✈️' : '🚗')) + '</span>';
    if (mode === 'trek' && window.LasgidiAvatar && S) { try { veh = '<img class="rv-walker" alt="" src="' + walkerPic() + '">'; } catch (e) {} } // on foot: you, walking
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, secs = reduce ? 2.5 : air ? 8 : 12; // every road and water journey plays out in full, about 12 seconds
    var fromName = cf !== ctt && D.CITIES[cf] ? D.CITIES[cf].name : D.DISTRICTS[from].name, toName = cf !== ctt && D.CITIES[ctt] ? D.CITIES[ctt].name : D.DISTRICTS[to].name;
    var el = document.createElement('div');
    el.id = 'ride-view'; el.className = 'ride-view' + (night ? ' night' : dusk ? ' dusk' : '') + (water ? ' water' : '') + (air ? ' air' : '') + (reduce ? ' still' : '');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', name + ' to ' + toName);
    el.style.setProperty('--rv-secs', secs + 's');
    var rvIc = window.LASGIDI_ICONS && window.LASGIDI_ICONS[{ okada: 't_okada', keke: 't_keke', cab: 't_taxi', danfo: 'bus', brt: 't_brt', car: 'car', trek: 't_walk', coach: 'bus', rail: 't_train', heli: 't_heli', ferry: 't_speedboat', boat: 't_speedboat' }[mode] || ''];
    el.innerHTML = '<div class="rv-card"><div class="rv-top"><span class="rv-mode">' + (rvIc ? '<img class="rv-ic" src="' + rvIc + '" alt="" width="28" height="28">' : '') + esc(name) + '</span><b>' + esc(fromName) + ' → ' + esc(toName) + '</b><span class="rv-time">' + dur(Math.max(1, S.t - (t0 || S.t))) + ' · arrive ' + esc(L.clockLabel(S)) + '</span>' + (ui.fm ? (function () { var fs = D.FM.filter(function (x) { return x.id === ui.fm; })[0]; return fs ? '<span class="rv-time">📻 ' + esc(fs.name) + ': ' + esc(fmNow(fs)[2]) + '</span>' : ''; })() : '') + (coach || railTrip ? '<span class="rv-cams">' + [['chase', '🚌 Chase'], ['side', '👀 Side'], ['inside', '💺 Inside']].map(function (c) { return '<button type="button" class="btn sm ghost" data-rvcam="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</span>' : '') + '</div>' +
      '<div class="rv-scene" aria-hidden="true"><div class="rv-sky"><i class="rv-sun"></i><i class="rv-cloud c1"></i><i class="rv-cloud c2"></i></div><div class="rv-far"></div><div class="rv-near"></div>' +
      '<div class="rv-road"><div class="rv-lines"></div></div>' +
      sights.map(function (s, i) { return '<div class="rv-sign" style="animation-delay:' + (secs * (0.12 + i * 0.8 / Math.max(1, sights.length))).toFixed(2) + 's"><small>Now passing</small><b>' + esc(s) + '</b></div>'; }).join('') +
      '<div class="rv-veh' + (chauffeur ? ' vip' : '') + (mode === 'trek' ? ' trek' : '') + '">' + veh + '</div></div>' +
      '<div class="rv-bar"><i></i></div>' +
      '<div class="rv-foot"><span>' + (sights.length ? '📍 ' + esc(sights.join(' · ')) : '☁️ Above the city') + '</span><button class="btn go" id="rv-arrive" type="button">Arrive</button></div></div>';
    var stopSound = rideSound(mode), shout = /^(danfo|brt|keke|coach|trotro)$/.test(mode), tc = L.districtCity(to), dn = (D.DISTRICTS[to].name || '').split(/[ ,(]/)[0];
    if (shout) setTimeout(function () { say(tc === 'accra' || tc === 'kumasi' ? 'Enter, enter! We dey go ' + dn + '!' : tc === 'ctn' ? 'Get in! ' + dn + '! Two more seats!' : tc === 'ldn' ? 'Next stop, ' + dn + '.' : 'Oya enter! ' + dn + '! Shift for her, shift!', { force: true }); }, 300);
    var arrived = false, done = function () { if (el.parentNode) { el.remove(); stopSound(); if (shout && !arrived) { arrived = true; say(tc === 'ldn' ? 'This is ' + dn + '.' : dn + '! Last stop! Come down, come down!', { force: true }); } if (ui.venueOpen) mountVenue(); } }; // a walk-in scene behind the ride starts its arrival now
    el.addEventListener('click', function (e) { var cb = e.target.closest && e.target.closest('[data-rvcam]'); if (cb) { var sc0 = el.querySelector('.rv-scene'); if (sc0) sc0.dataset.cam = cb.getAttribute('data-rvcam'); e.stopPropagation(); return; } if (e.target === el || (e.target.closest && e.target.closest('#rv-arrive'))) done(); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Escape') done(); });
    document.body.appendChild(el);
    // In 3D when three.js is in: the same window, with the journey built in three.js (the 2D scene stays otherwise).
    // In 3D when three.js is in. If it is still loading (the first ride of a visit), the ride starts flat and switches to 3D as soon as it arrives.
    var go3d = function () { if (!el.isConnected || el.classList.contains('rv-3dmode') || !(window.LasgidiRide3D && window.THREE && threeState === 'ready')) return; var scn = el.querySelector('.rv-scene'); try { if (window.LasgidiRide3D.play(scn, { london: L.districtCity(to) === 'ldn', mode: mode, highway: coach || (mode === 'rail' && cf !== ctt), train: mode === 'rail' && cf !== ctt, night: night, dusk: dusk, water: water, air: air, sights: air ? [] : sights, subs: subs, secs: secs, chauffeur: chauffeur, look: S.look, outfit: S.outfit, car: mode === 'car' && L.drivenVehicle ? (L.drivenVehicle(S) || {}).id : null })) el.classList.add('rv-3dmode'); } catch (e) {}  };
    if (threeState === 'ready') go3d(); else if (window.LasgidiRide3D && threeState !== 'failed') loadThree(go3d);
    if (railTrip) { play('trainHorn'); play('rails'); } else if (coach) play('coachRun'); else if (mode === 'ferry' || mode === 'boat') play('ferryRun'); // the horn as it pulls away, then the wheels on the rail joints
    var b = document.getElementById('rv-arrive'); if (b) b.focus();
    setTimeout(done, secs * 1000 + 400);
  }
  function japaView() {
    var html = '<div class="section"><h3>🌍 International departures: Japa</h3><p class="note">IELTS ' + (S.edu.ieltsPassed ? '✓ passed' : '✗ not yet') + ' · funds ' + N(S.cash + S.bank) + ' of ' + N(L.price(S, 15000000)) + ' proof plus visa and ticket' + (L.debts(S) > 0 ? ' · ✗ clear your debts' : '') + '. Japa ends this life: you can post it to the Hall of Fame and start a new one.</p><div class="list">';
    html += Object.keys(D.JAPA_DESTS).map(function (k) {
      var J = D.JAPA_DESTS[k], why = L.japaBlock(S, k);
      return '<div class="item"><div><h3>' + J.icon + ' ' + esc(J.name) + '</h3><div class="meta"><span class="cost num">' + N(L.price(S, J.ticket) + L.price(S, 1200000)) + ' ticket and visa</span></div><div class="act-note">' + esc(J.text) + '</div></div><button class="btn go" id="japa-' + k + '" data-japa="' + k + '"' + (why ? ' disabled title="' + esc(why) + '"' : '') + '>Japa</button></div>';
    }).join('');
    return html + '</div></div>';
  }
  function whenText(w) {
    var parts = [];
    if (w.days) parts.push(w.days.map(function (d) { return D.DAYS[d]; }).join('/'));
    if (w.from != null) parts.push(String(w.from).padStart(2, '0') + ':00–' + String(w.to).padStart(2, '0') + ':00');
    return parts.join(' ');
  }
  /* ---------- Sea Plots: shared claims, approved pictures ---------- */
  var SEA_COLORS = ['#c0392b', '#2f6fa0', '#2fa36b', '#6b3fa0', '#d9822b', '#17181a', '#d0453a', '#0f6f78'];
  // Rented sea blocks (rules 19) carry a real end time on the shared map, like billboards.
  function seaExpired(raw) { return !!(raw && typeof raw.until === 'number' && raw.until < Date.now()); }
  function myRentDoc() { return online.me ? ((online.sea || []).filter(function (d) { return d.id === online.me; })[0] || {}).raw || null : null; }
  function myRentEnded() { var d = myRentDoc(); return !!(d && typeof d.until === 'number' && d.until < Date.now()); }
  function rentLeft() { var d = myRentDoc(); if (!d || typeof d.until !== 'number') return ''; var ms = d.until - Date.now(); if (ms <= 0) return 'Your rental has ended. Rent the block again to put it back on the water.'; var dd = Math.floor(ms / 86400000), hh = Math.floor(ms % 86400000 / 3600000); return 'Rented: ' + (dd ? dd + 'd ' : '') + hh + 'h left.'; }
  // A self-reported time is only believed if it is plausible (after launch, not in the future); otherwise it sorts last.
  function plausibleAt(at) { return typeof at === 'number' && at >= 1735689600000 && at <= Date.now() + 120000 ? at : Infinity; }
  function newestFirst(a, b) { var x = plausibleAt(a.at), y = plausibleAt(b.at); return (y === Infinity ? -1 : y) - (x === Infinity ? -1 : x); }
  function cleanRect(r) {
    var S = D.SEA, i = function (v) { return typeof v === 'number' && Math.round(v) === v && v >= 0; };
    if (!r || !i(r.x) || !i(r.y) || !i(r.w) || !i(r.h) || r.w < 1 || r.h < 1 || r.w > S.maxSide || r.h > S.maxSide || r.x + r.w > S.cols || r.y + r.h > S.rows) return null;
    return { x: r.x, y: r.y, w: r.w, h: r.h, at: plausibleAt(r.at) };
  }
  function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
  // A sea plot ad's link: https only, a real host name, no user name or password in it, 120 characters at most.
  function adLink(u) {
    if (typeof u !== 'string' || !u || u.length > 120 || /\s/.test(u)) return '';
    try { var x = new URL(u); if (x.protocol !== 'https:' || x.username || x.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.hostname)) return ''; return x.href; } catch (e) { return ''; }
  }
  function adCap(c) { if (typeof c !== 'string' || !c.trim()) return ''; var r = CH.clean(c.slice(0, 60)); return r.ok ? r.text : ''; }
  function adBlock(rec) {
    var cap = rec && adCap(rec.cap), link = rec && adLink(rec.link); if (!cap && !link) return '';
    return '<div class="sea-ad">' + (cap ? '<b>' + esc(cap) + '</b>' : '') + (link ? '<a class="btn sm" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer nofollow">Visit ↗</a><span class="muted">Opens ' + esc(new URL(link).hostname) + ', outside Lasgidi</span>' : '') + '</div>';
  }
  function okImg(s) { return typeof s === 'string' && s.length <= L.PIC_MAX && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/]+={0,2}$/.test(s); }
  // Everyone's blocks, oldest claim first; a later claim that overlaps is ignored.
  function seaClaims() {
    var list = (online.sea || []).filter(function (d) { return !seaExpired(d.raw); }).map(function (d) { var r = cleanRect(d.raw); return r ? Object.assign(r, { id: d.id }) : null; }).filter(Boolean)
      .sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); }), out = [];
    // Your own block comes from your life, so it shows even offline.
    if (S && S.sea && S.sea.rent && myRentEnded()) { /* your rental ran out: off the map until you rent again */ }
    else if (S && S.sea && online.me) { var myDoc = list.filter(function (k) { return k.id === online.me; })[0]; list = list.filter(function (k) { return k.id !== online.me; }).concat([Object.assign({ id: online.me, at: myDoc ? myDoc.at : Infinity }, S.sea)]); list.sort(function (a, b) { return a.at - b.at; }); }
    else if (S && S.sea) list.push(Object.assign({ id: 'me', at: Infinity }, S.sea));
    list.forEach(function (k) { if (!out.some(function (o) { return overlap(o, k); })) out.push(k); });
    return out.map(function (k) {
      var im = online.seaimg[k.id], pend = k.id === (online.me || 'me') && online.mySeaReview && !online.mySeaReview.status ? online.mySeaReview : null;
      var src = im && okImg(im.img) && im.x === k.x && im.y === k.y && im.w === k.w && im.h === k.h ? im : null;
      var nm = (online.names[k.id] && online.names[k.id].name) || '';
      return { id: k.id, x: k.x, y: k.y, w: k.w, h: k.h, img: src ? src.img : null, imgAt: src ? src.approvedAt || 0 : 0, pending: !!pend,
        color: SEA_COLORS[parseInt(String(k.id).replace(/\W/g, '').slice(-6), 36) % SEA_COLORS.length || 0], label: (nm[0] || '🌊').toUpperCase() };
    });
  }
  // A new life owns no sea: give back the last life's block on the shared map.
  function releaseOldSea() {
    if (!online.db || !online.me || (S && S.sea)) return;
    var doc = (online.sea || []).filter(function (d) { return d.id === online.me; })[0];
    if (doc && cleanRect(doc.raw)) online.db.doc('sea/' + online.me).set({ x: 0, y: 0, w: 0, h: 0, at: Date.now() }).catch(function () {});
  }
  // Your block lost the water to an older claim (another device got there first).
  function seaDropped() {
    if (!S || !S.sea) return false;
    var me = online.me || 'me';
    return !seaClaims().some(function (k) { return k.id === me; });
  }
  function seaSel() {
    if (!ui.seaSel) return null;
    var s2 = Object.assign({}, ui.seaSel), S2 = D.SEA;
    s2.w = Math.min(s2.w, S2.cols - s2.x); s2.h = Math.min(s2.h, S2.rows - s2.y);
    s2.bad = seaClaims().some(function (k) { return k.id !== (online.me || 'me') && overlap(k, s2); });
    return s2;
  }
  function seaView() {
    var sel = seaSel(), mine = S.sea, S2 = D.SEA;
    var html = '<div class="inline" style="justify-content:space-between"><h3>🌊 Sea Plots</h3><button class="btn sm ghost" id="sea-close" data-seaclose="1">Close</button></div>' +
      '<p class="note">A grid of ' + (S2.cols * S2.rows).toLocaleString('en') + ' plots in the water off Lagos Island. Buy a block (up to ' + S2.maxSide + '×' + S2.maxSide + ') and put a picture on it for every Lagosian to see. Pictures are checked by an editor before they go live. ' + N(L.price(S, S2.price)) + ' a plot. Zoom in to see the small ones.</p>';
    var claims = seaClaims(), me = online.me || 'me';
    var owner = sel ? claims.filter(function (k) { return k.id !== me && sel.x >= k.x && sel.x < k.x + k.w && sel.y >= k.y && sel.y < k.y + k.h; })[0] : null;
    if (owner) {
      html += '<div class="section sea-owner"><h3>' + (owner.img ? '' : '<span class="sea-dot" style="background:' + owner.color + '"></span> ') + esc(nameOf(owner.id)) + '\'s block · ' + owner.w + '×' + owner.h + '</h3>' +
        (owner.img ? '<img class="sea-big" alt="' + esc(nameOf(owner.id)) + '\'s picture" src="' + owner.img + '">' : '<p class="note">No picture yet.</p>') + adBlock(online.seaimg[owner.id]) +
        '<div class="inline">' + (checkHome(online.homes[owner.id]) ? '<button class="btn sm ghost" id="sea-visit" data-visit2="' + esc(owner.id) + '">🏠 Visit their home</button>' : '') + '<button class="btn sm ghost" id="sea-pick" data-seapickfree="1">Pick a free spot</button></div></div>';
    }
    if (sel && !owner) {
      var cost = L.seaCost(S, sel.w, sel.h);
      html += '<div class="label">Block size from plot ' + (sel.x + 1) + '·' + (sel.y + 1) + '</div><div class="pg-chips" style="padding:0">' + [[1, 1], [2, 2], [3, 2], [4, 4], [6, 4], [8, 8], [12, 12]].map(function (z) {
        return '<button type="button" class="pg-chip' + (ui.seaSel.w === z[0] && ui.seaSel.h === z[1] ? ' sel' : '') + '" id="seasz-' + z[0] + 'x' + z[1] + '" data-seasize="' + z[0] + 'x' + z[1] + '">' + z[0] + '×' + z[1] + '</button>';
      }).join('') + '</div>';
      html += sel.bad ? '<p class="why">Someone already owns part of that block. Pick another spot.</p>'
        : '<div class="inline" style="margin-top:8px">' + (mine && mine.rent ? '' : '<button class="btn go" id="sea-buy" data-seabuy="1"' + (cost > S.cash + S.bank ? ' disabled' : '') + '>' + (mine ? 'Move here' : 'Buy') + ' ' + sel.w + '×' + sel.h + (cost ? ' · ' + N(cost) : ' · free (same size or smaller)') + '</button>') +
          (S.rules >= 19 && !(mine && !mine.rent) ? '<button class="btn' + (mine && mine.rent ? ' go' : ' ghost') + '" id="sea-rent" data-searent="1"' + (L.seaRentCost(S, sel.w, sel.h) > S.cash + S.bank ? ' disabled' : '') + '>Rent ' + sel.w + '×' + sel.h + ' for ' + D.SEA.rentDays + ' days · ' + N(L.seaRentCost(S, sel.w, sel.h)) + '</button>' : '') + '</div>' +
          (S.rules >= 19 ? '<p class="note">' + N(L.price(S, D.SEA.rent)) + ' a plot for ' + D.SEA.rentDays + ' real days, or buy outright at ' + N(L.price(S, D.SEA.price)) + ' a plot.</p>' : '');
    }
    if (mine) {
      var rv = online.mySeaReview, si = online.me && online.seaimg[online.me];
      var live = si && okImg(si.img) && si.x === mine.x && si.y === mine.y && si.w === mine.w && si.h === mine.h;
      if (seaDropped()) html += '<p class="why" id="sea-dropped">Someone claimed part of this water before you, so your block is hidden on the shared map. Pick a free spot and move there: moving is free.</p>';
      html += '<div class="section"><h3>Your block · ' + mine.w + '×' + mine.h + ' at ' + (mine.x + 1) + '·' + (mine.y + 1) + (mine.rent ? ' (rented)' : '') + '</h3>' + (mine.rent ? '<p class="note"><b>' + esc(rentLeft() || 'Rented for ' + D.SEA.rentDays + ' days.') + '</b></p>' : '') + '<p class="note">' +
        (live ? '✅ Your picture is live.' : rv && !rv.status ? '⏳ Your picture is waiting for an editor.' : rv && rv.status === 'rejected' ? '❌ Your last picture was not approved. Try another.' : 'No picture yet.') + (online.db ? '' : ' Pictures need the shared board (it works when you are online).') + '</p>' +
        (online.db && online.me ? '<div class="sea-adform"><label class="label" for="sea-cap">Ad line (optional)</label><input id="sea-cap" maxlength="60" placeholder="e.g. Fresh puff-puff in Yaba, call us" value="' + esc(ui.seaCap || '') + '">' +
          '<label class="label" for="sea-link">Link (optional, https only)</label><input id="sea-link" maxlength="120" inputmode="url" placeholder="https://" value="' + esc(ui.seaLink || '') + '"><p class="note">The line and the link go to the editor with your picture.</p></div>' : '') +
        (live ? adBlock(si) : '') +
        (online.db && online.me ? '<label class="btn sm" for="sea-file">📷 Upload a picture</label><input type="file" id="sea-file" accept="image/jpeg,image/png,image/webp" hidden>' : '') +
        ' <button class="btn sm ghost" id="sea-release" data-searelease="1">Let it go</button>' + (online.seaStatus ? '<p class="note">' + esc(online.seaStatus) + '</p>' : '') + '</div>';
    } else if (!sel) html += '<p class="note">Tap a spot on the sea grid to pick a block.</p>';
    var big = claims.filter(function (k) { return k.id !== me || S.sea; }).slice().sort(function (a, b) { return b.w * b.h - a.w * a.h; }).slice(0, 5);
    if (big.length) html += '<div class="section"><h3>Biggest blocks</h3><ol class="sea-top">' + big.map(function (k) {
      return '<li><button type="button" class="link-btn" id="sea-go-' + esc(k.id) + '" data-seago="' + k.x + ',' + k.y + '">' + esc(k.id === me ? 'You' : nameOf(k.id)) + '</button> <span class="muted">· ' + k.w + '×' + k.h + ' (' + nOf(k.w * k.h, 'plots') + ')' + (k.img ? ' · 🖼️' : '') + '</span></li>';
    }).join('') + '</ol></div>';
    if (online.canEdit) {
      var q = (online.seareview || []).filter(function (r) { return okImg(r.raw.img) && cleanRect(r.raw); });
      html += '<div class="section"><h3>Review sea pictures <span class="muted">· ' + q.length + ' waiting</span></h3>' + (q.length ? '<div class="list">' + q.map(function (r) {
        return '<div class="item review"><img class="sea-prev" alt="" src="' + r.raw.img + '"><div><h3>' + esc(nameOf(r.id)) + '</h3><div class="meta"><span>' + r.raw.w + '×' + r.raw.h + '</span>' + (adCap(r.raw.cap) ? '<span>“' + esc(adCap(r.raw.cap)) + '”</span>' : '') + (adLink(r.raw.link) ? '<span>🔗 ' + esc(adLink(r.raw.link)) + '</span>' : '') + '</div><div class="inline"><button class="btn sm" id="sr-ok-' + esc(r.id) + '" data-srok="' + esc(r.id) + '" data-seen="' + seenHash(r.raw) + '">Approve</button><button class="btn sm ghost" id="sr-no-' + esc(r.id) + '" data-srno="' + esc(r.id) + '">Reject</button></div></div></div>';
      }).join('') + '</div>' : '<p class="note">Nothing to review.</p>') + '</div>';
    }
    return html;
  }

  // "Go there": move the map camera onto the exact district or place, once the map is drawn.
  function mapSpot(district, placeId) {
    var pl = placeId ? D.PLACES.filter(function (x) { return x.id === placeId; })[0] : null;
    var dk = pl ? pl.district : district, dd = dk && D.DISTRICTS[dk];
    if (!dd || L.districtCity(dk) !== L.cityOf(S)) return null;
    return pl && pl.x != null ? { x: pl.x, y: pl.y, close: true } : { x: dd.x, y: dd.y, close: false };
  }
  function focusMap(district, placeId) {
    var sp = mapSpot(district, placeId); if (!sp) return;
    var go = function () {
      if (city3d && city3d.el.isConnected && city3d.flyTo) city3d.flyTo(sp.x, sp.y, sp.close ? 34 : 55);
      if (playground && playground.focusAt && playground.el.isConnected) playground.focusAt(sp.x, sp.y, sp.close ? 6 : 4);
    };
    var raf = window.requestAnimationFrame || function (f) { setTimeout(f, 16); };
    raf(function () { go(); setTimeout(go, 400); }); // again after the 3D map finishes loading
  }
  window.__focusMap = focusMap;
  function mountPlayground() {
    if (!lateReady) { whenLate(function () { mountPlayground(); }); return; } // website: scene code still downloading
    if (!S || !window.LasgidiPlayground) return;
    var narrow = window.matchMedia && window.matchMedia('(max-width: 899px)').matches;
    var slot = document.querySelector('.map-panel .pg-slot') || document.querySelector('.tab-body .pg-slot');
    if (!slot) return;
    if (!playground) playground = window.LasgidiPlayground.create({
      onSelect: function (k) { ui.sel = k === S.loc ? null : k; ui.place = null; ui.board = null; render(); },
      onSelectPlace: function (id) { clearPicks(); ui.mapPop = null; ui.place = id; render(); },
      onSelectPlayer: function (by) { clearPicks(); ui.chatWith = by; online.unread[by] = 0; render(); },
      onSelectBoard: function (id) { clearPicks(); ui.board = id; render(); },
      onSelectHome: function (id) { clearPicks(); ui.homeSel = id; render(); },
      onSelectPlot: function (n) { clearPicks(); ui.plotSel = n; render(); },
      onSelectSea: function (c, r) { clearPicks(); var w = ui.seaSel ? ui.seaSel.w : 2, h = ui.seaSel ? ui.seaSel.h : 2; ui.seaSel = { x: c, y: r, w: w, h: h }; ui.seaOpen = true; render(); }
    });
    slot.appendChild(playground.el); window.__pg = playground;
    playground.update(sceneFor());
    mountCity3D();
    mountMapUI(narrow);
  }
  // The city map in 3D: a three.js layer over the 2D map (which stays underneath as the fallback), with the same callbacks.
  var city3d = null;
  function mountCity3D() {
    var wrap = playground && playground.el; if (!wrap) return;
    var want = prefs.map3d !== false && !!window.LasgidiCity3D;
    if (want && threeState !== 'ready' && threeState !== 'failed') { loadThree(function () { if (playground) mountCity3D(); }); return; }
    if (want && window.THREE && !city3d) {
      city3d = window.LasgidiCity3D.create({
        onSelect: function (k) { ui.sel = k === S.loc ? null : k; ui.place = null; ui.board = null; render(); },
        onSelectPlace: function (id) { clearPicks(); ui.mapPop = null; ui.place = id; render(); },
        onSelectBoard: function (id) { clearPicks(); ui.board = id; render(); },
        onShow: function () { lagoonPick(); },
        onSelectPlayer: function (by) { clearPicks(); ui.chatWith = by; online.unread[by] = 0; render(); },
        onToggle: function () { prefs.map3d = false; writeJSON(PREF_KEY, prefs); render(); }
      });
      if (!city3d) want = false;
    }
    var on = want && !!city3d;
    var was3d = wrap.classList.contains('pg-3d'); wrap.classList.toggle('pg-3d', on);
    if (was3d && !on && playground) playground.update(sceneFor()); // back to the flat map: it was paused under the 3D one, so draw it again
    if (on) { if (city3d.el.parentNode !== wrap) wrap.insertBefore(city3d.el, wrap.firstChild.nextSibling); city3d.update(Object.assign(sceneFor(), { myLook: S.look, myOutfit: S.outfit })); city3d.start(); }
    else if (city3d && city3d.el.parentNode) { city3d.stop(); city3d.el.remove(); }
    var zb = wrap.querySelector('.pg-zoom');
    if (zb && !zb.querySelector('[data-map3d]') && window.LasgidiCity3D) { var b = document.createElement('button'); b.type = 'button'; b.className = 'pg-zbtn'; b.setAttribute('data-map3d', '1'); b.setAttribute('aria-label', 'Switch to the 3D map'); b.title = '3D map'; b.textContent = '🌐'; b.addEventListener('click', function () { prefs.map3d = true; writeJSON(PREF_KEY, prefs); render(); }); zb.insertBefore(b, zb.firstChild); }
  }
  // On-map controls: the map fills the window, a 📋 Do button opens what you can do here, and tapping a pin
  // (a place, a home or a billboard) opens its card as a pop-up over the map.
  function mapPopKind() {
    if (ui.mapPop === 'do') return 'do';
    if (ui.sel && ui.sel !== S.loc) return '';
    if (ui.chatWith || ui.seaOpen) return '';
    return ui.place ? 'place' : ui.board ? 'board' : ui.homeSel ? 'home' : '';
  }
  // The Do lists, grouped into folding sections. A section with something open now starts open; your choice sticks.
  var ACT_GROUPS = [['work', '💼', 'Work'], ['brk', '☕', 'Breaks near work'], ['food', '🍲', 'Food & drink'], ['rest', '😴', 'Rest & care'], ['learn', '📚', 'Learn'], ['fun', '🎉', 'Fun & going out'], ['more', '✨', 'More']];
  function actGroup(a) {
    var fx = a.fx || {};
    if (a.isWork || a.earn || a.gig || a.earnEst) return 'work';
    if (a.brk) return 'brk';
    if (fx.hunger > 0) return 'food';
    if (fx.energy > 0 || fx.hygiene > 0 || /sleep|nap|rest|bath|shower|doctor|chemist|hospital/i.test(a.label)) return 'rest';
    if (a.xp && !(fx.fun > 8)) return 'learn';
    if (fx.fun > 0 || fx.social > 0 || a.event || a.minigame) return 'fun';
    return 'more';
  }
  function groupedActs(list, where) {
    var by = {}; list.forEach(function (a) { var g = actGroup(a); (by[g] = by[g] || []).push(a); });
    var sortOpen = function (a, b) { return (a.disabled ? 1 : 0) - (b.disabled ? 1 : 0); };
    ui.actGrp = ui.actGrp || {};
    var firstOpen = null;
    return ACT_GROUPS.filter(function (G) { return by[G[0]]; }).map(function (G) {
      var items = by[G[0]].sort(sortOpen), open = items.filter(function (a) { return !a.disabled; }).length, key = where + ':' + G[0];
      if (open && !firstOpen) firstOpen = G[0];
      var isOpen = ui.actGrp[key] != null ? ui.actGrp[key] : open > 0 && (firstOpen === G[0] || G[0] === 'work' || G[0] === 'brk');
      return '<details class="act-grp"' + (isOpen ? ' open' : '') + '><summary data-actgrp="' + key + '"><span>' + G[1] + ' ' + G[2] + '</span><small>' + (open ? open + ' open now' : 'nothing open now') + (items.length > open ? ' · ' + items.length + ' in all' : '') + '</small></summary><div class="list">' + (isOpen ? items.map(actionRow).join('') : '') + '</div></details>'; // folded sections build their rows only when opened (fewer elements, faster screens)
    }).join('');
  }
  function mapDoHtml() {
    var acts = L.availableActions(S), sortOpen = function (a, b) { return (a.disabled ? 1 : 0) - (b.disabled ? 1 : 0); };
    var place = acts.filter(function (a) { return !a.atHome; }).sort(sortOpen), home = acts.filter(function (a) { return a.atHome; }).sort(sortOpen);
    var html = keepCard() + adviceView() + groupedActs(place, 'map') +
      (home.length ? '<h4>At home · ' + esc(L.homeDef(S).name) + '</h4><div class="list">' + home.map(actionRow).join('') + '</div>' : '') +
      '<div class="inline"><button class="btn ghost" id="wait-1" data-wait="60">Wait 1 hour</button></div>';
    return html.replace(/ id="/g, ' id="mp-'); // the Do tab can be on screen too: keep ids unique
  }
  function mountMapUI(narrow) {
    var el = playground && playground.el; if (!el) return;
    var full = el.classList.contains('pg-full');
    if (!full) {
      el.classList.add('pg-fit');
      // Fill the window below the sticky status strip and above the phone's bottom bar.
      var strip = document.querySelector('.strip'), nav = document.querySelector('.bnav');
      var navH = nav ? nav.getBoundingClientRect().height : 0;
      // The map on its own: fit it between its top edge and the bottom bar, so every control shows without scrolling.
      var used = el.closest('.map-only') ? Math.min(el.getBoundingClientRect().top + window.scrollY, window.innerHeight * 0.45) + navH + 10 : (strip ? strip.getBoundingClientRect().height : 0) + navH + 16;
      el.style.height = Math.max(340, Math.round(window.innerHeight - used)) + 'px';
    } else el.style.height = '';
    var dock = el.querySelector('.map-dock');
    if (!dock) { dock = document.createElement('div'); dock.className = 'map-dock'; el.appendChild(dock); }
    var n = L.availableActions(S).filter(function (a) { return !a.disabled; }).length, kind = mapPopKind();
    dock.innerHTML = '<button type="button" class="map-dock-btn' + (kind === 'do' ? ' on' : '') + '" id="map-do" data-mappop="do" aria-expanded="' + (kind === 'do') + '" aria-label="Do here ' + n + ': what you can do in ' + esc(D.DISTRICTS[S.loc].name) + '">📋 Do here <span class="num">' + n + '</span></button>';
    var pop = el.querySelector('.map-pop');
    if (!pop) { pop = document.createElement('div'); pop.className = 'map-pop'; pop.setAttribute('role', 'dialog'); el.appendChild(pop); }
    var title = kind === 'do' ? '📋 In ' + D.DISTRICTS[S.loc].name : kind === 'place' ? '📍 ' + (D.PLACES.filter(function (p) { return p.id === ui.place; })[0] || {}).name : kind === 'board' ? '🪧 Billboard' : kind === 'home' ? '🏠 ' + (D.HOMES[ui.homeSel] || {}).name : '';
    var body = kind === 'do' ? mapDoHtml() : kind === 'place' ? placeView(ui.place) : kind === 'board' ? boardView(ui.board) : kind === 'home' ? homeView(ui.homeSel) : '';
    pop.hidden = !kind;
    pop.setAttribute('aria-label', title || 'Map');
    pop.innerHTML = kind ? '<div class="map-pop-h"><b>' + esc(title || '') + '</b><button type="button" class="btn sm ghost" id="map-pop-close" data-mappopclose="1" aria-label="Close">✕</button></div><div class="map-pop-b">' + body + '</div>' : '';
  }

  // Rules 23: the UK visitor visa, applied for from the travel screen.
  function visaCard(city) {
    city = city || 'ldn';
    var q = L.visaQuote(S, city), st = q.state, d = L.day(S), nm = q.name || 'UK visitor visa', cn = D.CITIES[city].name;
    var line = st.status === 'valid' ? '<span class="gain">Visa valid for ' + (st.until - d + 1) + ' more days</span>' : st.status === 'pending' ? 'Being processed: ready in ' + (st.ready - d) + (st.ready - d === 1 ? ' day' : ' days') : st.status === 'expired' ? 'Your last visa ran out. Apply again for a new trip.' : 'You need a ' + esc(nm) + ' to fly to ' + esc(cn) + '.';
    var why = city === 'ldn' ? 'London is a visit: you can sightsee, shop and see family, but there are no homes, jobs or shops for you there' + (S.rules >= 26 ? ' (only a couple of small paid engagements a visitor may do)' : '') + '. Overstay and you are flown home.' : esc(cn) + ' is a visit: sightsee, shop the souks and the malls, ride the desert, but there are no homes, jobs or shops for you there, and nothing pays. Overstay and you are flown home.';
    return '<div class="list"><div class="item"><div><h3>🛂 ' + esc(nm.charAt(0).toUpperCase() + nm.slice(1)) + '</h3><div class="meta"><span>' + line + '</span><span>Fee ' + N(q.fee) + '</span><span>Proof of funds ' + N(q.funds) + '</span><span>Ready in ' + q.wait + ' days, stay up to ' + q.days + '</span></div>' + (q.disabled && st.status === 'none' ? '<p class="note">' + esc(q.disabled) + '.</p>' : '') + '<p class="note">' + why + '</p></div>' +
      (st.status === 'none' || st.status === 'expired' ? '<button class="btn sm" id="visa-apply-' + city + '" data-visa="' + city + '"' + (q.disabled ? ' disabled' : '') + '>Apply</button>' : '') + '</div></div>';
  }
  // Fly or take the bus to another city.
  function citiesView() {
    var here = L.cityOf(S), html = '<div class="section cities"><h3>✈️ Other cities</h3><p class="note">You are in ' + esc(D.CITIES[here].name) + (D.CITIES[here].noAir ? '. There is no airport here: coaches leave from ' + esc(D.DISTRICTS[D.CITIES[here].park].name) : '. Flights leave from ' + esc(D.DISTRICTS[D.CITIES[here].airport].name) + '; buses from ' + esc(D.DISTRICTS[D.CITIES[here].park].name)) + ' (daytime only). Your home and rent stay where they are; you can move house to another city from its Homes list.</p>';
    var pp = L.passport ? L.passport(S) : null; // rules 29: passport stamps
    if (pp) html += '<div class="list"><div class="item"><div><h3>🛂 Your passport · ' + pp.filter(function (x) { return x.day != null; }).length + ' of ' + pp.length + ' stamps</h3><div class="meta">' + pp.map(function (x) { return '<span class="' + (x.day != null ? 'gain' : 'muted') + '">' + (CITY_ICON[x.city] || '📍') + ' ' + esc(x.name) + (x.day != null ? ' · day ' + (x.day + 1) : ' · not yet') + '</span>'; }).join('') + '</div></div></div></div>';
    openCities().filter(function (c) { return c !== here; }).forEach(function (c) {
      var opts = L.intercityOptions(S, c);
      html += '<div class="city-card"><h4>' + (CITY_ICON[c] || '') + ' ' + esc(D.CITIES[c].name) + (D.CITIES[c].visit ? ' <span class="muted">· visit only</span>' : '') + '</h4>' + (D.CITIES[c].visit && L.visaQuote ? visaCard(c) : '') + '<div class="list">' + opts.map(function (o) {
        var at = S.loc === o.from;
        return '<div class="item"><div><h3>' + (o.mode === 'flight' ? '✈️ ' : o.mode === 'train' ? '🚆 ' : o.mode === 'train1' ? '🛋️ ' : '🚌 ') + esc(o.name) + '</h3><div class="meta"><span>' + dur(o.mins) + '</span><span class="cost num">' + (o.cost ? N(o.cost) : 'Free') + '</span>' + (o.cab ? '<span>🚕 incl. ' + N(o.cab) + ' cab to ' + esc(D.DISTRICTS[o.from].name) + '</span>' : '') + (o.disabled ? '<span class="why">' + esc(o.disabled) + '</span>' : '') + '</div></div>' +
          (o.disabled && !at && /^Leaves from/.test(o.disabled) ? (viaCab(o.from) ? '<button class="btn sm go" id="via-' + c + '-' + o.mode + '" data-flyvia="' + c + ':' + o.mode + ':' + o.from + '">🚕 Cab to ' + esc(D.DISTRICTS[o.from].name) + ', then ' + (o.mode === 'flight' ? 'fly' : 'board') + ' · ' + N(viaCab(o.from).cost + o.cost) + '</button>' : '<button class="btn sm ghost" id="go-' + c + '-' + o.mode + '" data-tripto="' + o.from + '">Go to ' + esc(D.DISTRICTS[o.from].name) + '</button>') : '<button class="btn sm go" id="fly-' + c + '-' + o.mode + '" data-fly="' + c + ':' + o.mode + '"' + (o.disabled ? ' disabled' : '') + '>Go</button>') + '</div>';
      }).join('') + '</div></div>';
    });
    return html + '</div>';
  }
  // The map's lists, as drop-downs: Places, Location (districts), Services, Cities, Also on the map.
  function ddOpen(k, def) { var o = ui.ddOpen || {}; return o[k] != null ? o[k] : !!def; }
  function dd(k, title, body, def) { return '<details class="map-dd" data-dd="' + k + '"' + (ddOpen(k, def) ? ' open' : '') + '><summary>' + title + '</summary><div class="map-dd-b">' + body + '</div></details>'; }
  function placeChips(types) {
    return '<div class="pg-chips">' + D.PLACES.filter(function (p) { return types.indexOf(p.type) >= 0 && L.districtCity(p.district) === L.cityOf(S) && familyPlace(p); }).map(function (p) {
      return '<button type="button" class="pg-chip' + (ui.place === p.id ? ' sel' : '') + '" id="pl-' + p.id + '" data-place="' + p.id + '">' + (p.icon || '') + ' ' + esc(p.name) + '</button>';
    }).join('') + '</div>';
  }
  // The city's slogan, what locals are called, the money, and a few everyday words.
  function localTalk() {
    var c = L.cityOf(S), x = localOf(c); if (!x) return '';
    return '<div class="local-talk"><p class="slogan">“' + esc(x.slogan) + '”</p><p class="note">People here are <b>' + esc(x.people) + '</b>. Prices show in <b>' + esc(x.cur) + '</b>' + (x.rate === 1 ? '' : ' (' + esc(x.sym) + '1 = ' + L.naira(x.rate) + ')') + '.</p>' +
      '<dl class="lt-terms">' + x.terms.map(function (t) { return '<dt>' + esc(t[0]) + '</dt><dd>' + esc(t[1]) + '</dd>'; }).join('') + '</dl></div>';
  }
  function placeFilters(chips) {
    var cats = Object.keys(D.PLACE_TYPES).filter(function (c) { return c !== 'services' && c !== 'transport' && !(familyOn() && c === 'nightlife'); }), lagos = L.cityOf(S) === 'lagos';
    var pick = '<div class="pg-chips" role="group" aria-label="Show places">' +
      '<button type="button" class="pg-chip' + (!ui.placeCat ? ' sel' : '') + '" id="pc-all" data-placecat="">All</button>' +
      cats.map(function (c) { return '<button type="button" class="pg-chip' + (ui.placeCat === c ? ' sel' : '') + '" id="pc-' + c + '" data-placecat="' + c + '"><i class="sw" style="background:' + D.PLACE_TYPES[c].color + '"></i>' + esc(D.PLACE_TYPES[c].name) + '</button>'; }).join('') + '</div>' +
      (ui.placeCat && cats.indexOf(ui.placeCat) >= 0 ? placeChips([ui.placeCat]) : '');
    var also = '<div class="pg-chips">' + (lagos ? '<button type="button" class="pg-chip' + (ui.placeCat === 'boards' ? ' sel' : '') + '" id="pc-boards" data-placecat="boards">📣 Billboards</button><button type="button" class="pg-chip' + (ui.seaOpen ? ' sel' : '') + '" id="pc-sea" data-seaopen="1">🌊 Sea Plots</button>' : '') +
      '<button type="button" class="pg-chip' + (ui.placeCat === 'homes' ? ' sel' : '') + '" id="pc-homes" data-placecat="homes">🏠 Homes</button></div>';
    if (ui.placeCat === 'homes') {
      also += '<div class="pg-chips">' + marketHomes().filter(function (k) { return L.districtCity(D.HOMES[k].district) === L.cityOf(S); }).map(function (k) {
        var h = D.HOMES[k];
        return '<button type="button" class="pg-chip' + (ui.homeSel === k ? ' sel' : '') + (S.home === k ? ' here' : '') + '" id="hm-' + k + '" data-homesel="' + k + '">' + esc(h.name) + ' <span class="num">· ' + N(L.price(S, h.rent)) + '/wk</span></button>';
      }).join('') + (lagos ? '<button type="button" class="pg-chip" id="hm-estate" data-plotsel="' + (L.myPlot(S) != null ? L.myPlot(S) : firstFreePlot()) + '">🏡 ' + esc(D.ESTATE.name) + ' plots</button>' : '') + '</div>';
    } else if (ui.placeCat === 'boards') {
      also += '<div class="pg-chips">' + D.BILLBOARDS.map(function (b) {
        var n = paidAds(b.id).length + sponsoredAds(b.id).length;
        return '<button type="button" class="pg-chip' + (ui.board === b.id ? ' sel' : '') + '" id="bb-' + b.id + '" data-boardsel="' + b.id + '">' + esc(b.name) + (n ? ' <span class="onair">' + n + '</span>' : '') + '</button>';
      }).join('') + '</div>';
    }
    return '<div class="map-dds">' + dd('places', '📍 Places', pick, true) + dd('loc', '🗺️ Location', chips) + dd('svc', '🛠️ Services', placeChips(['services', 'transport'])) +
      dd('cities', '✈️ Cities', citiesView()) + dd('talk', '🗣️ Local talk', localTalk()) + dd('also', '➕ Also on the map', also) + '</div>';
  }

  function questChips() {
    var qs = L.activeQuests(S);
    if (!qs.length) return '';
    return '<div class="quests" role="group" aria-label="Quests">' + qs.map(function (q) {
      return '<button type="button" class="quest' + (q.done ? ' done' : '') + '" id="q-' + q.id + '" data-quest="' + q.id + '" title="' + esc(locText(q.title) + ': ' + (q.done ? 'claim ' + N(q.reward) : q.hint)) + '"><span class="q-ic">' + q.icon + '</span><span class="q-t"><b>' + esc(locText(q.title)) + '</b><small>' +
        (q.done ? 'Claim ' + N(q.reward) : esc(q.hint)) + '</small></span></button>';
    }).join('') + '</div>';
  }
  // Goals: your Lagos level, the daily streak, today's missions, your lifetime dream, your start and the Lagos stories.
  // Monthly and yearly recaps, built from the weekly net-worth record: a game month is 4 weeks, a year 12 months.
  function periodRecaps(P) {
    var h = S.history || [], byW = {}; h.forEach(function (x) { byW[x.w] = x.worth; });
    var lastW = h.length ? h[h.length - 1].w : 0, done = Math.floor(lastW / P), out = [];
    var open0 = (S.opening ? S.opening.bank + S.opening.cash : 0);
    for (var k = Math.max(1, done - 11); k <= done; k++) {
      var endW = k * P, startW = (k - 1) * P, end = byW[endW], start = startW === 0 ? open0 : byW[startW];
      if (end == null || start == null) continue;
      var step = P === 4 ? 1 : 4, sq = '';
      for (var j = startW + step; j <= endW; j += step) { var a = j - step === 0 ? open0 : byW[j - step], bb = byW[j]; if (a == null || bb == null) continue; var ch = (bb - a) / Math.max(1, Math.abs(a)); sq += ch > 0.1 ? '🟩' : ch >= -0.02 ? '🟨' : '🟥'; }
      var label = P === 4 ? 'Month ' + k : 'Year ' + k;
      out.push({ k: k, label: label, start: start, end: end, delta: end - start, sq: sq });
    }
    return out;
  }
  function recapCard() {
    var ms = periodRecaps(4), ys = periodRecaps(48);
    if (!ms.length) return '<div class="section recap"><h3>📅 Monthly · 🗓️ Yearly</h3><p class="note">Your first monthly recap comes after 4 weeks, and a yearly one after 12 months. Your life keeps going with no end date.</p></div>';
    var row = function (r, yr) { return '<div class="item"><div><h3>' + esc(r.label) + '</h3><div class="meta"><span>' + N(r.start) + ' → ' + N(r.end) + '</span><span class="' + (r.delta >= 0 ? 'gain' : 'cost') + '">' + (r.delta >= 0 ? '+' : '') + N(r.delta) + '</span><span>' + r.sq + '</span></div></div><button class="btn sm ghost" data-copytext="' + esc(recapShare(r, yr === true)) + '" aria-label="Copy to share">📋</button></div>'; };
    return '<div class="section recap"><h3>📅 Monthly recaps</h3><div class="list">' + ms.slice().reverse().map(function (r) { return row(r, false); }).join('') + '</div>' +
      (ys.length ? '<h3>🗓️ Yearly recaps</h3><div class="list">' + ys.slice().reverse().map(function (r) { return row(r, true); }).join('') + '</div>' : '<p class="note">Your first yearly recap comes after 12 months (48 weeks).</p>') + '</div>';
  }
  function recapShare(r, yr) { return 'Lasgidi · ' + (yr ? '🗓️ ' : '📅 ') + r.label + ' · ' + N(r.start) + ' → ' + N(r.end) + ' (' + (r.delta >= 0 ? '+' : '') + N(r.delta) + ')\n' + r.sq + '\nIf you can make it in Lagos, you can make it anywhere.'; }
  // The recap sheet, once, when a month or a year ends.
  function recapModal() {
    var y = periodRecaps(48), m = periodRecaps(4), seen = S.recapSeen || {};
    var pick = y.length && y[y.length - 1].k > (seen.y || 0) ? ['y', y[y.length - 1]] : m.length && m[m.length - 1].k > (seen.m || 0) ? ['m', m[m.length - 1]] : null;
    if (!pick) return '';
    var r = pick[1], yr = pick[0] === 'y';
    return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="rc-title"><div class="sheet"><span class="label">' + (yr ? '🗓️ Yearly recap' : '📅 Monthly recap') + '</span><h2 id="rc-title">' + esc(r.label) + '</h2>' +
      '<p class="squares" aria-label="Net worth by ' + (yr ? 'month' : 'week') + '">' + r.sq + '</p>' +
      '<p>Net worth ' + N(r.start) + ' → <b>' + N(r.end) + '</b> <span class="' + (r.delta >= 0 ? 'gain' : 'cost') + '" style="white-space:nowrap">(' + (r.delta >= 0 ? '+' : '') + N(r.delta) + ')</span></p>' +
      (S.weeklyDone ? '<p class="note">Started as ' + esc(runName(S.weeklyDone.id)) + ' ' + esc(S.weeklyDone.id) + ' (' + N(S.weeklyDone.worth) + ' after ' + S.weeklyDone.weeks + ' weeks). Still going.</p>' : '') +
      '<div class="opts"><button class="btn go" data-back="1" id="rc-ok" data-recapok="' + pick[0] + ':' + r.k + '">Keep going</button><button class="btn ghost" id="rc-share" data-copytext="' + esc(recapShare(r, yr)) + '">📋 Copy to share</button></div></div></div>';
  }
  function goalsHubView() { return wishesView() + goalsHubView0(); }
  function goalsHubView0() {
    var lv = L.lagosLevel ? L.lagosLevel(S) : 1, xp = L.lagosXp ? L.lagosXp(S) : 0, lo = 10 * (lv - 1) * (lv - 1), hi = 10 * lv * lv, pctL = Math.max(0, Math.min(100, Math.round((xp - lo) / Math.max(1, hi - lo) * 100)));
    var TITLES = ['Fresh Lagosian', 'Hustler', 'Correct Person', 'Big Boy', 'Odogwu', 'Agba', 'Legend of Lagos'], title = TITLES[Math.min(TITLES.length - 1, Math.floor((lv - 1) / 2))];
    var si = L.streakInfo(S, gemToday()), G = D.GOALS[S.goal], gp = S.goal !== 'freestyle' ? L.goalProgress(S) : null, pctG = gp ? Math.round(gp.parts.reduce(function (a, x) { return a + Math.min(1, x.value); }, 0) / gp.parts.length * 100) : 0;
    var O = D.ORIGINS[S.origin], debt = L.debts(S), DI = { japa: '✈️', landlord: '🏠', odogwu: '👑', freestyle: '🌀' };
    var canChange = S.rules >= 48 && !S.challenge && !S.won && !(S.goalSet != null && L.day(S) - S.goalSet < 7);
    return '<div class="section gh">' +
      '<div class="gh-rep"><div class="gh-lv"><small>LV</small><b>' + lv + '</b></div><div><small>LAGOS LEVEL</small><b>' + esc(title) + '</b><span class="gh-bar"><i style="width:' + pctL + '%"></i></span><small>' + xp + '/' + hi + ' XP · next title at level ' + (Math.floor((lv - 1) / 2) * 2 + 3) + '</small></div></div>' +
      '<div class="gh-streak"><span>🔥</span><div><b>' + (si.claimed ? si.n + '-day streak' : 'Day ' + si.n + ' streak waiting') + '</b><small>Come back every day for a bigger prize.</small></div>' + (si.claimed ? '<span class="gain">Done ✓</span>' : '<button type="button" class="btn sm go" data-streak="1">Open</button>') + '</div>' +
      '<h4 class="st-h">Today\'s missions</h4>' + goalsCard() +
      '<div class="gh-dream"><small>LIFETIME DREAM</small><div class="gh-dh"><span>' + (DI[S.goal] || '✨') + '</span><div><b>' + esc(G.name) + '</b><small>' + esc(G.text) + '</small></div></div>' + (gp ? '<span class="gh-bar light"><i style="width:' + pctG + '%"></i></span><small class="gh-pct">' + pctG + '%' + (S.won ? ' · reached! 🎉' : '') + '</small>' : '') +
        (S.rules >= 48 && !S.challenge ? '<div class="gh-opts">' + Object.keys(D.GOALS).filter(function (k) { return k !== S.goal; }).map(function (k) { return '<button type="button" class="gh-opt" data-goalset="' + k + '"' + (canChange ? '' : ' disabled') + '><span>' + (DI[k] || '✨') + '</span><div><b>' + esc(D.GOALS[k].name) + '</b><small>' + esc(D.GOALS[k].text) + '</small></div></button>'; }).join('') + '<small class="gh-note">' + (canChange ? 'Change your dream once a week. Tap one to make it your dream.' : S.won ? 'You reached your dream.' : 'You can change your dream once a week.') + '</small></div>' : '') + '</div>' +
      (O ? '<div class="gh-origin"><div class="gh-dh"><span>' + ({ lapo: '🏦', mid: '🎒', heir: '📜', nepo: '💳' }[S.origin] || '🌱') + '</span><div><b>' + esc(O.name) + '</b><small>' + esc(O.text) + '</small></div></div>' + (debt > 0 ? '<div class="gh-debt"><span>Debts ' + N(debt) + '</span><button type="button" class="btn sm" data-app="bank">Pay in the Bank</button></div>' : '<small class="gain">No debts. Self-made hits different.</small>') + '</div>' : '') +
      '</div>' + questsView();
  }
  function questsView() {
    var got = S.quests || {};
    return '<div class="section"><h3>📖 Lagos stories</h3><p class="note">Small stories to get you going. Each pays once.</p><div class="list">' + D.QUESTS.map(function (q) {
      var claimed = got[q.id] != null, done = L.questDone(S, q.id);
      return '<div class="item"><div><h3>' + q.icon + ' ' + esc(locText(q.title)) + '</h3><div class="meta">' + (claimed ? '<span class="gain">Claimed</span>' : done ? '<span class="gain">Done</span>' : '<span>' + esc(q.hint) + '</span>') + '<span class="num">' + N(L.price(S, q.reward)) + '</span></div></div>' +
        (claimed ? '' : '<button class="btn sm' + (done ? '' : ' ghost') + '" id="qa-' + q.id + '" data-quest="' + q.id + '">' + (done ? 'Claim' : 'Go') + '</button>') + '</div>';
    }).join('') + '</div></div>';
  }
  var QUEST_APPS = { nysc: 1, creator: 1, shop: 1, stocks: 1, jobs: 1, gems: 1, bank: 1, events: 1, dealers: 1, travel: 1 };
  function goQuest(id) {
    var q = D.QUESTS.filter(function (x) { return x.id === id; })[0];
    if (!q) return;
    if (L.questDone(S, id)) { run(function () { return L.claimQuest(S, id); }); return; }
    if (QUEST_APPS[q.go]) { ui.tab = 'phone'; ui.app = q.go; }
    else if (q.go === 'map') { ui.place = 'ojuelegba_park'; ui.placeCat = null; ui.board = null; ui.sel = null; ui.tab = 'map'; }
    else ui.tab = q.go === 'business' ? 'money' : q.go;
    render();
  }

  function mapBlock() {
    var d = D.DISTRICTS[S.loc];
    var chips = '<div class="pg-chips" role="group" aria-label="Districts">' + Object.keys(D.DISTRICTS).filter(function (k) { return L.districtCity(k) === L.cityOf(S); }).map(function (k) {
      var here = k === S.loc, sel = k === ui.sel;
      return '<button type="button" class="pg-chip' + (here ? ' here' : '') + (sel ? ' sel' : '') + '" id="go-' + k + '" data-go="' + k + '"' + (here ? ' aria-current="true"' : '') + '>' + esc(D.DISTRICTS[k].name) +
        (online.peers[k] ? ' <span class="num">· ' + online.peers[k] + '</span>' : '') + '</button>';
    }).join('') + '</div>';
    return '<div class="panel-h"><h2>' + esc(d.name) + '</h2><span class="label">' + (d.side === 'island' ? 'Island' : 'Mainland') + '</span></div>' +
      layerChips() + '<div class="pg-wrap">' + (firstRun() ? '' : questChips()) + '<div class="pg-slot"></div></div>' + (firstRun() ? '' : govChips()) + (firstRun() ? '' : festCard('map') + yearFestCards('map')) + placeFilters(chips) +
      '<div class="legend"><span>Road</span><span class="ferry">Ferry</span><span class="muted">BRT: Ikorodu, Ikeja, Oshodi, Yaba, Lagos Island</span></div>' +
      '<div class="where">' + (ui.sel && ui.sel !== S.loc ? travelView(ui.sel) + (ui.place ? '<p class="note">Heading for ' + esc(D.PLACES.filter(function (p) { return p.id === ui.place; })[0].name) + '.</p>' : '')
        : ui.chatWith ? chatView(ui.chatWith) : ui.seaOpen ? seaView() : (ui.place || ui.board || ui.homeSel) ? '<p class="note">Opened on the map. Tap ✕ on the card to close it.</p>' : ui.plotSel != null ? plotView(ui.plotSel)
        : '<p>' + esc(d.blurb) + ' Tap a district, a place, a home or a billboard.</p>') + '</div>';
  }

  function travelView(dest) {
    var opts = L.travelOptions(S, dest);
    var km = opts.length ? opts[0].km : 0;
    var rows = opts.filter(function (o) { return !(o.mode === 'car' && !S.car); }).map(function (o) {
      var meta = dur(o.mins) + ' · ' + (o.cost ? N(o.cost) : 'free') + (o.energy ? ' · −' + o.energy + ' energy' : '') + (o.traffic > 1.3 ? ' · go-slow ×' + o.traffic : '') + (o.wet && !L.outfitTags(S).rain ? ' · you will get wet' : '');
      return '<div class="mode' + (o.disabled ? ' dis' : '') + '"><b>' + (icon3d(MODE_ICONS[o.mode]) || '') + (tflMode(o.mode) ? tflRoundel(o.mode) : '') + esc(modeName(o)) + '</b><div class="meta">' + (o.disabled ? esc(o.disabled) : meta) +
        (o.risk && !o.disabled ? '<em>' + esc(o.risk) + '</em>' : '') + '</div>' +
        '<button class="btn sm go" id="go-' + o.mode + '" data-travel="' + dest + '" data-mode="' + o.mode + '"' + (o.disabled ? ' disabled' : '') + '>Go</button></div>';
    }).join('');
    return '<div class="inline" style="justify-content:space-between"><h3>To ' + esc(D.DISTRICTS[dest].name) + ' <span class="muted num">· ' + km + ' km</span></h3>' +
      '<button class="btn sm ghost" id="clear-sel" data-clear-sel="1">Close</button></div>' +
      '<p>' + esc(D.DISTRICTS[dest].blurb) + '</p>' + weatherNote() + '<div class="modes">' + rows + '</div>' + (L.cityOf(S) === 'ldn' ? tflCard() : '');
  }
  // London: Transport for London (TfL) runs the buses, the Tube and the Overground.
  function tflMode(m) { return L.cityOf(S) === 'ldn' && (m === 'danfo' || m === 'rail'); }
  function tflRoundel(m) { return '<span class="tfl-b" aria-hidden="true">' + (m === 'rail' ? '🚇' : '🚌') + '</span>'; } // a plain badge, not a copy of any transit logo
  function tflCard() {
    var lines = Object.keys(D.RAIL_LINES).filter(function (k) { var R = D.RAIL_LINES[k]; return R.rules && S.rules >= R.rules && R.stops.every(function (d) { return L.districtCity(d) === 'ldn'; }); });
    return '<details class="tfl-card"' + (ui.tflOpen ? ' open' : '') + '><summary>' + tflRoundel('rail') + '<b>TfL</b> · Transport for London</summary>' +
      '<p class="note">Tap in with a contactless card or Oyster on the Tube, Overground and the red buses. The Tube runs 05:00 to midnight; buses run all night.</p>' +
      '<div class="tfl-lines">' + lines.map(function (k) { var R = D.RAIL_LINES[k]; return '<div class="tfl-line"><span class="tfl-bar" style="background:' + R.color + '"></span><div><b>' + esc(R.name) + '</b><small>' + R.stops.map(function (d) { return esc(D.DISTRICTS[d].name); }).join(' · ') + '</small></div><span class="num">' + N(R.fare) + '</span></div>'; }).join('') +
      '<div class="tfl-line"><span class="tfl-bar" style="background:#d8261c"></span><div><b>Red buses</b><small>Every area of London, door to door, slower in traffic</small></div><span class="num">by distance</span></div></div></details>';
  }
  var WX_INFO = { clear: ['☀️', 'Clear'], rain: ['🌧️', 'Rain'], storm: ['⛈️', 'Storm'], harmattan: ['🌫️', 'Harmattan'] };
  function weatherNote() {
    var w = L.weatherNow(S);
    if (w === 'rain') return '<p class="note">🌧️ Rain: roads are about 35% slower, and you get soaked on foot, okada, keke, danfo, BRT or ferry without an umbrella.</p>';
    if (w === 'storm') return '<p class="note">⛈️ Storm: roads are about 70% slower, okadas and kekes have parked, and boats are not sailing.</p>';
    return '';
  }
  function weatherView() {
    if (!(S.rules >= 9)) return '<div class="section"><h3>🌦️ Weather</h3><p class="note">This life began before the weather update, so the sky stays clear. Your next life gets rainy seasons, storms and harmattan.</p></div>';
    var now = L.weatherNow(S), d0 = L.day(S);
    return '<div class="section"><h3>🌦️ Weather</h3><p class="note">Now: ' + WX_INFO[now][0] + ' ' + WX_INFO[now][1] + '. Rain falls from about 11:00 to 18:00. The rainy season runs from April to October, with a break in August. Harmattan dust comes in December and January. An umbrella (Wardrobe → Accessories) keeps you dry.</p><div class="list">' +
      L.weatherForecast(S, 7).map(function (f) {
        var I = WX_INFO[f.wx];
        return '<div class="item"><div><h3>' + I[0] + ' ' + (f.day === d0 ? 'Today' : D.DAYS[f.day % 7]) + '</h3><div class="meta"><span>' + I[1] + (f.wx === 'rain' || f.wx === 'storm' ? ' · 11:00–18:00' : '') + '</span></div></div></div>';
      }).join('') + '</div></div>';
  }

  /* ---------- mini-games: one overlay, outside the render tree, for all five ---------- */
  // From rules 10 the engine charges a game when it starts (L.startMinigame), so
  // quitting forfeits the run; older lives pay on collect, as they always did.
  var MINIGAMES = {
    danfo: { lib: 'LasgidiDanfo', label: 'Danfo Run', title: '🚐 Danfo Run · Ojuelegba to Yaba', salt: 0, collect: 'Collect and end the shift',
      note: function () { return '◀ ▶ (or swipe) to change lanes. Hold BRAKE (or ↓/space) at a 🚏 in the left lane to drop and load. Never stop in a yellow LASTMA zone. Dodge potholes, okadas and cars. Takings are capped at ' + N(L.price(S, 12000)) + '. The owner takes ' + N(L.price(S, 4000)) + ' and fuel is on you.'; },
      live: function (st) { return st.served + ' passengers, ' + N(st.fares) + ' in fares' + (st.fines ? ', ' + N(st.fines) + ' in fines' : ''); },
      done: function (r) { return 'Run over: ' + r.served + ' passengers, ' + N(r.fares) + ' in fares.'; },
      pay: function (r) { return L.danfoShift(S, r.fares, r.fines, r.served); } },
    dance: { lib: 'LasgidiDance', label: 'Owambe dance-off', title: '💃 Owambe dance-off', salt: 77, collect: 'Collect the spray',
      note: function () { return 'Tap the lane (or press ← ↓ ↑ → or D F J K) as each note hits the line. Every 10 in a row brings the guests out to spray you. The entry is ' + N(L.price(S, 3000)) + ' and spraying is capped at ' + N(L.price(S, 4000)) + '; an owambe outfit helps.'; },
      live: function (st) { return st.hits + ' of ' + st.total + ' beats, streak ' + st.combo; },
      done: function (r) { return 'The DJ cuts the music: ' + r.hits + ' of ' + r.total + ' beats.'; },
      pay: function (r) { return L.danceOff(S, r.hits, r.total, r.best); } },
    stage: { lib: 'LasgidiDance', label: 'On stage', title: function () { var w = stageAt(); return w === 'headline' ? '🎤 Headline show · Eko Convention Centre' : w === 'fest' ? '🎤 Opening act · Eko Detty Fest' : '🎤 Open stage · National Theatre'; }, salt: 4242, collect: 'Take a bow', hype: ['Encore!', 'Odogwu!', 'Sing am!', 'Lagos, make noise!', 'Omo!', 'E choke!'], cheer: ' The crowd is going wild!',
      note: function () { return 'Tap the lane (or press ← ↓ ↑ → or D F J K) as each note hits the line. Every 10 in a row gets the crowd on its feet. ' + (stageAt() === 'headline' ? 'Your headline fee is' : stageAt() === 'fest' ? 'Your opening-act fee is' : 'Tips are') + ' capped at ' + N(L.price(S, stageAt() === 'headline' ? 10000 : 3000)) + (S.stage && S.stage.manager ? ' before your manager\'s 20%' : '') + (S.stage && S.stage.practice ? ', and your practice (' + S.stage.practice + '/10) widens the beat' : '') + ', and creators gain followers.' + (stageAt() === 'headline' ? ' Every percent counts toward your stage rep.' : stageAt() === 'fest' ? ' Hit 90% for a show-stopper.' : ' Score 70% here to get booked at Eko Detty Fest.'); },
      live: function (st) { return st.hits + ' of ' + st.total + ' beats, streak ' + st.combo; },
      done: function (r) { return 'The last note rings out: ' + r.hits + ' of ' + r.total + ' beats.'; },
      pay: function (r) { return L.stageShow(S, r.hits, r.total, r.best); } },
    hawk: { lib: 'LasgidiHawker', label: 'Go-slow hawker', title: '🛒 Hawk in the Oshodi go-slow', salt: 313, collect: 'Count the money and go home',
      note: function () { return 'When a driver raises a hand, pick what they want from your tray (or press 1–4) and tap their car before the light turns green. Hold 🙈 HIDE (or space) when the task force van comes. Your tray costs ' + N(L.price(S, 4000)) + ' and sales are capped at ' + N(L.price(S, 10000)) + '.'; },
      live: function (st) { return nOf(st.served, 'sales') + ', ' + nOf(st.goods, 'items') + ' left' + (st.van ? '. Task force van coming!' : ''); },
      done: function (r) { return 'Shift over: ' + r.served + ' sales.'; },
      pay: function (r) { return L.hawkShift(S, r.sales, r.served, r.wrong, r.seized); } },
    bole: { lib: 'LasgidiBole', label: 'Bole grill', title: '🍌 Bole grill · Old GRA', salt: 919, collect: 'Collect your share',
      note: function () { return 'Pick plantain, fish or yam (or press 1–3) and tap an empty spot on the grill. When it turns golden, tap it to serve whoever ordered it. Leave it too long and it burns. Mama keeps half the takings and charges for anything burnt, and your share is capped at ' + N(L.price(S, 9000)) + '.'; },
      live: function (st) { return st.served + ' plates served, ' + st.burnt + ' burnt'; },
      done: function (r) { return 'Grill closed: ' + r.served + ' plates served.'; },
      pay: function (r) { return L.boleShift(S, r.sales, r.served, r.burnt); } },
    quiz: { lib: 'LasgidiQuiz', label: 'Naija Quiz', title: '🎤 Naija Quiz · Millennium Park', salt: 7919, collect: 'Collect your prize',
      note: function () { return 'Ten questions, 12 seconds each. Tap an answer or press A–D. Five right wins a prize, rising to ' + N(L.price(S, 8000)) + ' for 10 out of 10. One show a day.'; },
      live: null, // the quiz is buttons and text already
      done: function (r) { return 'That\'s the show: ' + r.correct + ' out of ' + r.total + '.'; },
      pay: function (r) { return L.quizShow(S, r.correct, r.total); } }
  };
  var mini = null; // { kind, game, ov, result, timer, onKey }
  function miniFocusables(ov) { return Array.prototype.filter.call(ov.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'), function (el) { return el.offsetParent !== null; }); }
  // Rules 33: where the stage game is played (the theatre open stage, or the fest's opening slot).
  function stageAt() { var a = L.availableActions(S).filter(function (x) { return x.minigame === 'stage'; })[0]; return (S.mini && S.mini.kind === 'stage' && S.mini.at) || (a && a.stageAt) || 'theatre'; }
  function openMinigame(kind, dl, tw) {
    if (!lateReady) { whenLate(function () { openMinigame(kind, dl, tw); }); return; } // website: scene code still downloading
    var g = MINIGAMES[kind];
    if (!g || !window[g.lib] || document.getElementById('danfo-overlay')) return;
    // Load three.js first (once) so the game opens in 3D; it falls back to 2D if that fails.
    if (prefs.mini3d !== false && window.LasgidiGames3D && threeState !== 'ready' && threeState !== 'failed') { loadThree(function () { openMinigame(kind, dl, tw); }); return; }
    var paid = false;
    if (!dl && !tw && L.miniStarts(S)) {
      var started = null;
      run(function () { started = L.startMinigame(S, kind); return started; });
      if (!started || !started.ok || S.over) return;
      paid = true;
    }
    var ov = document.createElement('div'); ov.id = 'danfo-overlay'; ov.className = 'scrim danfo-scrim'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', g.label);
    ov.innerHTML = '<div class="sheet danfo-sheet" tabindex="-1"><div class="inline" style="justify-content:space-between"><b>' + (dl ? '⚔️ Challenge · ' + DUEL_KINDS[kind].label : tw ? '🎲 Today\'s twist · ' + tw.t.icon + ' ' + esc(tw.t.name) : typeof g.title === 'function' ? g.title() : g.title) + '</b><button class="btn sm ghost" id="danfo-quit">Quit</button></div>' + (dl ? '<div class="duel-vs" id="duel-vs" aria-live="polite"></div>' : '') + '<div class="danfo-slot"></div>' +
      '<p class="note">' + (dl ? DUEL_KINDS[kind].note() : tw ? esc(tw.t.text) + ' Everyone plays the same course today. Target: ' + twistParText(tw.t) + '.' : g.note()) + (paid && kind !== 'stage' ? ' <b>Paid up front: quitting forfeits this run.</b>' : paid ? ' <b>Quitting ends this performance.</b>' : '') + ' Esc quits.</p><p class="sr-only" id="mini-live" aria-live="polite"></p><div class="danfo-end"></div></div>';
    document.body.appendChild(ov);
    var m = mini = { kind: kind, ov: ov, result: null, timer: 0, duel: dl || null, twist: tw || null };
    var reduce = document.documentElement.classList.contains('lite');
    // The 3D stage only changes the picture: the game's own state, seed and result are the same as in 2D.
    var view3d = prefs.mini3d !== false && threeState === 'ready' && window.LasgidiGames3D ? window.LasgidiGames3D.view(kind, { look: S.look, outfit: S.outfit, lite: reduce, reduce: reduce, at: kind === 'stage' ? stageAt() : null }) : null;
    m.game = window[g.lib].create({ twist: tw ? tw.t.id : null, seed: dl ? dl.seed : tw ? tw.seed : (S.seed ^ S.t ^ g.salt) | 0, reduce: reduce, view: view3d, sfx: miniSfx, hype: g.hype, cheer: g.cheer, ease: kind === 'stage' && S.stage ? S.stage.practice || 0 : 0, onDone: function (r) {
      m.result = r;
      if (dl) { duelDone(r); return; }
      if (tw) { twistDone(r); return; }
      ov.querySelector('#mini-live').textContent = g.done(r) + ' Press ' + g.collect + '.';
      ov.querySelector('.danfo-end').innerHTML = '<div class="inline"><button class="btn go" id="danfo-collect">' + g.collect + '</button></div>';
      var c = ov.querySelector('#danfo-collect'); if (c) c.focus();
    } });
    ov.querySelector('.danfo-slot').appendChild(m.game.el);
    window.__mini = window.__danfo = m.game; // handle for tests
    // A spoken score for screen readers: the canvas label follows the game, once a second.
    var cv = m.game.el.querySelector('canvas');
    if (g.live && cv && m.game.state) m.timer = setInterval(function () { var st = m.game.state(); if (st && !st.over) cv.setAttribute('aria-label', g.label + ': ' + g.live(st)); }, 1000);
    m.game.start(); syncMusic();
    // Focus the sheet, not a button: space and the arrows belong to the game.
    ov.querySelector('.danfo-sheet').focus();
    m.onKey = function (e) {
      if (mini !== m) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        // Press Esc twice to leave (window.confirm is blocked in the claude.ai frame).
        if (!(m.escAt && Date.now() - m.escAt < 3000)) {
          m.escAt = Date.now(); var lv = ov.querySelector('#mini-live'), msg = (m.duel ? 'Leave the challenge? It ends with no result.' : m.result ? 'Leave without collecting your pay?' : paid ? 'Quit this run? You have already paid for it.' : 'Quit this run? You will not be paid for it.') + ' Press Esc again to leave.';
          if (lv) lv.textContent = msg; var tip = ov.querySelector('.esc-tip') || ov.querySelector('.danfo-sheet').appendChild(document.createElement('div')); tip.className = 'esc-tip'; tip.textContent = msg;
          setTimeout(function () { if (tip.isConnected && Date.now() - m.escAt >= 2900) tip.remove(); }, 3000); return;
        }
        closeMinigame(); return;
      }
      if (e.key === 'Tab') {
        var f = miniFocusables(ov); if (!f.length) { e.preventDefault(); return; }
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', m.onKey, true);
    ov.addEventListener('click', function (e) {
      if (e.target.id === 'danfo-quit') { if (m.duel && duel && duel.stage !== 'over' && !tapTwice(e.target, 'Tap again: no result')) return; closeMinigame(); return; }
      if (e.target.id === 'duel-collect' && m.duel) { duelCollect(); return; }
      if (e.target.id === 'duel-share' && m.duel && duel && duel.final) { shareMoment(duelMoment(), ov); return; }
      if (e.target.id === 'twist-share' && m.twist && m.twistScore) { shareMoment(twistMoment(), ov); return; }
      if (e.target.id === 'twist-record' && m.twist && m.result) { twistRecord(); return; }
      if (e.target.id === 'danfo-collect' && m.result) { var r = m.result; closeMinigame(); run(function () { return g.pay(r); }); refocusPlay(kind); }
    });
  }
  function closeMinigame() {
    var m = mini; mini = null;
    if (m && m.duel && duel && duel.id === m.duel.id) { if (duel.stage !== 'over') duelSend('gone'); duelEnd(); }
    if (m) { if (m.game) m.game.stop(); clearInterval(m.timer); document.removeEventListener('keydown', m.onKey, true); m.ov.remove(); refocusPlay(m.kind); syncMusic(); }
    var ov = document.getElementById('danfo-overlay'); if (ov) ov.remove();
  }
  // Back to the Play button that opened the game (the page re-rendered behind the overlay).
  function refocusPlay(kind) { var b = document.querySelector('[data-minigame="' + kind + '"]:not([disabled])') || document.getElementById('tab-do'); if (b) b.focus(); }

  /* ---------- real-life Detty December ---------- */
  // From 1 December to 1 January on the real calendar (Lagos time), the app dresses up: lights along the top bar, a card
  // with the day's highlight and somewhere to go for it, a countdown to midnight on the 31st that everyone online shares,
  // and fireworks at midnight. Cosmetic only: no money, nothing recorded.
  var RDEC = [
    { from: 1, to: 14, icon: '✈️', title: 'Detty December is here', text: 'The IJGBs are landing, owambes fill every weekend and the Island never sleeps.', go: 'harbour_live', goLabel: 'Harbour Live' },
    { from: 15, to: 23, icon: '🎶', title: 'Festival season', text: 'Concerts every night on the Island and beach parties on the Lekki coast.', go: 'elegushi', goLabel: 'Elegushi beach' },
    { from: 24, to: 24, icon: '🛍️', title: 'Christmas Eve', text: 'The last-minute rush at Balogun market, then carols and small chops tonight.', go: 'balogun', goLabel: 'Balogun market' },
    { from: 25, to: 25, icon: '🎄', title: 'Merry Christmas!', text: 'Jollof, fried rice, chicken and the whole family in one living room. Happy Christmas from Lasgidi.', go: null },
    { from: 26, to: 26, icon: '🏖️', title: 'Boxing Day', text: 'Everybody heads for the beach: Tarkwa Bay by boat, or Elegushi for the music.', go: 'tarkwa', goLabel: 'Tarkwa Bay' },
    { from: 27, to: 30, icon: '🎟️', title: 'Crossover week', text: 'Church or party for the crossover? Book it now; the whole city is out.', go: 'harbour_live', goLabel: 'Harbour Live' },
    { from: 31, to: 31, icon: '🎆', title: 'Crossover night', text: 'Count down to midnight with everyone in the game. Fireworks over the lagoon at twelve.', go: 'harbour_live', goLabel: 'Harbour Live' }
  ];
  // A Christmas wreath in place of the G of LASGIDI (1 December to 6 January, Lagos time), like a holiday logo.
  function wreathSeason() { var d = new Date(Date.now() + 3600000), m = d.getUTCMonth(), day = d.getUTCDate(); return m === 11 || (m === 0 && day <= 6); }
  var wreathSvg = null;
  function wreathG() {
    if (wreathSvg) return wreathSvg;
    var cx = 50, cy = 56, R = 34, seed = 7, rnd = function () { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    var P = function (a) { var t = a * Math.PI / 180; return [cx + R * Math.cos(t), cy + R * Math.sin(t)]; };
    var a0 = 8, a1 = 312, s0 = P(a0), s1 = P(a1), bar = [[cx + R * Math.cos(a0 * Math.PI / 180), cy + 3], [cx + 6, cy + 3]];
    // The G: an open ring from the right, round the bottom and over the top, plus the bar going in at the middle.
    var ring = 'M' + s0[0].toFixed(1) + ' ' + s0[1].toFixed(1) + 'A' + R + ' ' + R + ' 0 1 1 ' + s1[0].toFixed(1) + ' ' + s1[1].toFixed(1);
    var o = '<svg class="wreath-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
      '<path d="' + ring + '" fill="none" stroke="#1f5e2c" stroke-width="15" stroke-linecap="round"/>' +
      '<path d="M' + bar[0][0].toFixed(1) + ' ' + bar[0][1] + 'H' + bar[1][0] + '" stroke="#1f5e2c" stroke-width="13" stroke-linecap="round"/>';
    var greens = ['#2e7d32', '#388e3c', '#1b5e20', '#43a047', '#2f6b35'], leaf = function (x, y, ang) { return '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="7.5" ry="3.2" fill="' + greens[Math.floor(rnd() * greens.length)] + '" transform="rotate(' + ang.toFixed(0) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>'; };
    for (var a = a0; a <= a1; a += 9) { var q = P(a); for (var k = 0; k < 3; k++) { var off = (k - 1) * 5.5, x = q[0] + off * Math.cos(a * Math.PI / 180), y = q[1] + off * Math.sin(a * Math.PI / 180); o += leaf(x + (rnd() - .5) * 3, y + (rnd() - .5) * 3, a + 90 + (rnd() - .5) * 70); } }
    for (var bx = bar[1][0]; bx <= bar[0][0]; bx += 6) for (var k2 = 0; k2 < 2; k2++) o += leaf(bx + (rnd() - .5) * 3, cy + 3 + (k2 ? 3.5 : -3.5), (rnd() - .5) * 60);
    var dots = '';
    for (var b = a0 + 14; b < a1; b += 26) { var r2 = P(b + (rnd() - .5) * 8), red = rnd() < .65; dots += '<circle cx="' + (r2[0] + (rnd() - .5) * 6).toFixed(1) + '" cy="' + (r2[1] + (rnd() - .5) * 6).toFixed(1) + '" r="' + (red ? 3.1 : 2.6) + '" fill="' + (red ? '#d62828' : '#f2b600') + '" stroke="' + (red ? '#8c1515' : '#a67c00') + '" stroke-width=".8"/>'; }
    dots += '<circle cx="' + (bar[1][0] + 10) + '" cy="' + (cy + 3) + '" r="3" fill="#d62828" stroke="#8c1515" stroke-width=".8"/>';
    // The bow on top, with two tails hanging in front.
    var bow = '<g class="wreath-bow"><path d="M50 22 C36 8 22 12 26 22 C29 30 42 27 50 24Z" fill="#d62828" stroke="#9b1b1b" stroke-width="1.2"/>' +
      '<path d="M50 22 C64 8 78 12 74 22 C71 30 58 27 50 24Z" fill="#d62828" stroke="#9b1b1b" stroke-width="1.2"/>' +
      '<path d="M48 25 L38 50 L44 47 L47 52 L51 26Z" fill="#c1121f" stroke="#9b1b1b" stroke-width="1"/><path d="M52 25 L62 50 L56 47 L53 52 L49 26Z" fill="#c1121f" stroke="#9b1b1b" stroke-width="1"/>' +
      '<ellipse cx="50" cy="23" rx="5" ry="4.5" fill="#e63946" stroke="#9b1b1b" stroke-width="1.2"/><path d="M33 15 C38 13 43 15 46 19" fill="none" stroke="#ff8a8a" stroke-width="1.4" stroke-linecap="round" opacity=".8"/></g>';
    wreathSvg = o + dots + bow + '</svg>';
    return wreathSvg;
  }
  // The LASGIDI word: in the festive season the G is the wreath. Screen readers still hear "LASGIDI".
  function brandWord() { return wreathSeason() ? '<span class="wreath-word" role="img" aria-label="LASGIDI"><span aria-hidden="true">LAS</span><span class="wreath-g" aria-hidden="true">' + wreathG() + '</span><span aria-hidden="true">IDI</span></span>' : 'LASGIDI'; }
  function rdecNow() {
    var d = new Date(Date.now() + 3600000), m = d.getUTCMonth(), day = d.getUTCDate();
    if (m === 0 && day === 1) return { ny: true, year: d.getUTCFullYear(), icon: '🥂', title: 'Happy New Year!', text: 'E ku odun! Barka da sabuwar shekara! Ezi afọ ọhụrụ! A brand new year in Lagos starts now.', go: null };
    if (m !== 11) return null;
    var r = RDEC.filter(function (x) { return day >= x.from && day <= x.to; })[0];
    return Object.assign({ day: day, year: d.getUTCFullYear() + 1, msLeft: Date.UTC(d.getUTCFullYear() + 1, 0, 1) - d.getTime() }, r);
  }
  function rdecCount(ms) { var t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sc = t % 60; return (h ? h + ':' : '') + (h && m < 10 ? '0' : '') + m + ':' + (sc < 10 ? '0' : '') + sc; }
  function rdecCard() {
    var r = rdecNow(); if (!r || !S || S.challenge) return '';
    var here = Math.max(1, playerCount().now), go = r.go && L.cityOf(S) === 'lagos' ? '<button class="btn sm" id="rdec-go" data-venue="' + r.go + '">📍 ' + esc(r.goLabel) + '</button>' : '';
    var cd = r.day === 31 ? '<p class="rdec-cd" id="rdec-cd" aria-live="off">' + (r.msLeft > 3 * 3600000 ? 'Midnight in ' + Math.ceil(r.msLeft / 3600000) + ' hours' : '⏳ ' + rdecCount(r.msLeft)) + '</p><p class="note">' + here + (here === 1 ? ' player' : ' players') + ' in the game right now. Stay for midnight Lagos time' + yourTime(Date.now() + r.msLeft) + '.</p>' : r.day >= 27 && r.day <= 30 ? '<p class="note">Crossover in ' + (31 - r.day + 1) + ' days.</p>' : '';
    return '<section class="rdec-card' + (r.ny ? ' ny' : '') + '" aria-label="Detty December"><div class="sy-h"><span class="sy-ic" aria-hidden="true">' + r.icon + '</span><div><span class="label">' + (r.ny ? 'New Year · ' + r.year : 'Detty December · real life · ' + r.day + ' Dec') + '</span><h3>' + esc(r.title) + '</h3></div></div><p>' + esc(r.text) + '</p>' + cd +
      '<div class="inline">' + go + '<button class="btn sm ghost" id="rdec-share" data-rdecshare="1">📸 Share card</button></div></section>';
  }
  function rdecMoment() {
    var r = rdecNow(); if (!r) return null;
    return { kind: 'detty', label: r.ny ? 'New Year · ' + r.year : 'Detty December · ' + r.day + ' Dec', icon: r.icon, title: r.title, big: r.ny ? String(r.year) : r.day === 31 ? 'Crossover' : r.day + ' Dec', lines: [r.text],
      caption: (r.ny ? 'Happy New Year from Lasgidi! 🥂' : r.day === 25 ? 'Merry Christmas from Lasgidi! 🎄' : 'Detty December in Lasgidi ' + r.icon + ' ' + r.title + '.') };
  }
  // Fireworks for anyone with the app open when it strikes midnight in Lagos (once a year per device).
  function fireworks(year) {
    if (document.getElementById('fw-overlay')) return;
    var ov = document.createElement('div'); ov.id = 'fw-overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Happy New Year');
    ov.innerHTML = '<canvas id="fw-canvas"></canvas><div class="fw-msg"><b>Happy New Year!</b><span>' + year + ' · E ku odun! 🥂</span><button class="btn go" id="fw-close">Into the new year</button></div>';
    document.body.appendChild(ov);
    var cv = ov.querySelector('canvas'), g = cv.getContext('2d'), parts = [], t0 = Date.now(), still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var fit = function () { cv.width = innerWidth; cv.height = innerHeight; }; fit();
    var burst = function () { var x = cv.width * (0.15 + Math.random() * 0.7), y = cv.height * (0.15 + Math.random() * 0.4), hue = Math.floor(Math.random() * 360); for (var i = 0; i < 60; i++) { var a = Math.PI * 2 * i / 60, v = 2 + Math.random() * 3; parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 60 + Math.random() * 30, c: 'hsl(' + (hue + Math.random() * 40) + ',95%,62%)' }); } };
    var frame = function () {
      if (!ov.isConnected) return;
      g.fillStyle = 'rgba(8,10,30,.25)'; g.fillRect(0, 0, cv.width, cv.height);
      if (!still && Date.now() - t0 < 12000 && Math.random() < 0.06) burst();
      parts = parts.filter(function (p) { p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.985; p.life--; g.fillStyle = p.c; g.globalAlpha = Math.max(0, p.life / 90); g.fillRect(p.x, p.y, 3, 3); return p.life > 0; }); g.globalAlpha = 1;
      requestAnimationFrame(frame);
    };
    burst(); burst(); frame(); miniSfx('cheer');
    ov.addEventListener('click', function (e) { if (e.target.id === 'fw-close') ov.remove(); });
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); ov.remove(); } }); // Esc and the phone's Back button close it too
    ov.querySelector('#fw-close').focus();
  }
  setInterval(function () {
    if (!S) return; var r = rdecNow();
    var el = document.getElementById('rdec-cd'); if (el && r && r.day === 31 && r.msLeft <= 3 * 3600000) el.textContent = '⏳ ' + rdecCount(r.msLeft);
    if (r && r.ny && Date.now() + 3600000 - Date.UTC(r.year, 0, 1) < 10 * 60000) { var k = 'lasgidi.ny.v1'; try { if (localStorage.getItem(k) !== String(r.year)) { localStorage.setItem(k, String(r.year)); fireworks(r.year); scheduleRender(); } } catch (e) {} }
    var hb = document.querySelector('.strip'); if (hb) hb.classList.toggle('festive', !!r);
  }, 1000);

  /* ---------- share cards ---------- */
  // A picture card for a moment worth showing off: today's twist, a live challenge, Quiz Night, a story chapter or your
  // life so far. Drawn on a canvas (4:5, good for WhatsApp status and Instagram), saved through the downloads capability
  // (or a plain download link when self-hosted), with a caption to copy. Nothing is sent anywhere by the game.
  var SHARE_TINT = { twist: ['#7b3fe4', '#e0701c'], duel: ['#d0453a', '#7a1b2b'], qn: ['#13294b', '#2f6fa0'], chapter: ['#f2b600', '#e0701c'], detty: ['#c0182b', '#1f7a4c'], life: ['#1f7a4c', '#0e4b6b'] };
  function shareDate() { var d = new Date(Date.now() + 3600000); return d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
  function bareN(v) { return N(v).replace(/ ≈.*/, ''); }
  function drawShare(cv, m) {
    var g = cv.getContext('2d'), W = cv.width, H = cv.height, tint = SHARE_TINT[m.kind] || SHARE_TINT.chapter;
    var chars = function (t) { return window.Intl && Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(t), function (q) { return q.segment; }) : Array.from(t); };
    // A single word wider than the card (a long name with no spaces) is broken into pieces that fit.
    var pieces = function (word, w) { if (g.measureText(word).width <= w) return [word]; var out = [], cur = ''; chars(word).forEach(function (c) { if (cur && g.measureText(cur + c).width > w) { out.push(cur); cur = c; } else cur += c; }); if (cur) out.push(cur); return out; };
    // Cut text to a width with an ellipsis.
    var fit = function (t, w) { if (g.measureText(t).width <= w) return t; var cs = chars(t); while (cs.length > 1 && g.measureText(cs.join('') + '…').width > w) cs.pop(); return cs.join('') + '…'; };
    var wrap = function (t, x, y, w, lh, max) { var words = [].concat.apply([], String(t).split(' ').map(function (wd) { return pieces(wd, w); })), line = '', n = 0; for (var i = 0; i < words.length; i++) { var test = line ? line + ' ' + words[i] : words[i]; if (g.measureText(test).width > w && line) { if (++n >= (max || 9)) { line += '…'; break; } g.fillText(line, x, y); y += lh; line = words[i]; } else line = test; } if (line) g.fillText(line, x, y); return y + lh; };
    var gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, tint[0]); gr.addColorStop(1, tint[1]); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.07)'; for (var i = 0; i < 9; i++) { g.beginPath(); g.arc(W * (i % 3) / 2, H * Math.floor(i / 3) / 2, 90 + i * 11, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(10,10,14,.84)'; if (g.roundRect) { g.beginPath(); g.roundRect(26, 26, W - 52, H - 52, 26); g.fill(); } else g.fillRect(26, 26, W - 52, H - 52);
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#f2b600'; g.font = '30px Bungee, "Arial Black", sans-serif'; g.fillText('LASGIDI', 54, 84);
    g.fillStyle = 'rgba(255,255,255,.7)'; g.font = '700 16px "Plus Jakarta Sans", sans-serif'; g.fillText(m.label, 54, 112);
    try { var face = faceCanvas(S.look || { skin: 2, hair: 0, shape: 1 }, S.outfit); if (face) { g.save(); g.beginPath(); g.arc(W - 94, 86, 42, 0, Math.PI * 2); g.fillStyle = '#f2b600'; g.fill(); g.clip(); g.drawImage(face, W - 136, 44, 84, 84); g.restore(); } } catch (e) {}
    g.font = '96px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.fillText(m.icon, 50, 236);
    g.fillStyle = '#fff'; g.font = '800 34px "Plus Jakarta Sans", sans-serif'; var y = wrap(m.title, 54, 300, W - 108, 40, 2);
    if (m.big) { g.fillStyle = '#f2b600'; g.font = '800 ' + (m.big.length > 9 ? 54 : 76) + 'px "Plus Jakarta Sans", sans-serif'; g.fillText(m.big, 54, y + 50); y += 82; }
    if (m.sub) { g.fillStyle = '#fff'; g.font = '700 22px "Plus Jakarta Sans", sans-serif'; y = wrap(m.sub, 54, y + 10, W - 108, 30, 2); }
    g.fillStyle = 'rgba(255,255,255,.82)'; g.font = '500 18px "Plus Jakarta Sans", sans-serif'; y += 8;
    (m.lines || []).forEach(function (l) { if (y < H - 150) y = wrap(l, 54, y, W - 108, 26, 2) + 4; });
    g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(54, H - 120, W - 108, 1);
    g.font = '800 16px "Plus Jakarta Sans", sans-serif'; var playW = g.measureText('Play Lasgidi').width;
    g.fillStyle = '#fff'; g.font = '800 20px "Plus Jakarta Sans", sans-serif'; g.fillText(fit(S.name.slice(0, 24), W - 108 - playW - 16), 54, H - 84);
    g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '600 15px "Plus Jakarta Sans", sans-serif'; g.fillText(shareDate() + ' · Lagos time', 54, H - 60);
    g.fillStyle = '#f2b600'; g.font = '800 16px "Plus Jakarta Sans", sans-serif'; g.textAlign = 'right'; g.fillText('Play Lasgidi', W - 54, H - 84); g.textAlign = 'left';
  }
  function shareMoment(m, host) {
    var old = document.getElementById('share-overlay'); if (old) old.remove();
    var ov = document.createElement('div'); ov.id = 'share-overlay'; ov.className = 'scrim share-scrim'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Share card');
    var cap = withLink(m.caption + ' #Lasgidi');
    ov.innerHTML = '<div class="sheet share-sheet" tabindex="-1"><div class="inline" style="justify-content:space-between"><b>📸 Share card</b><button class="btn sm ghost" id="share-close">Close</button></div>' +
      '<canvas id="share-canvas" width="540" height="675" role="img" aria-label="' + esc(m.label + ': ' + m.title + (m.big ? ', ' + m.big : '')) + '"></canvas>' +
      '<p class="sharetext" id="share-cap">' + esc(cap) + '</p><div class="inline"><button class="btn go" id="share-save">⬇ Save picture</button><button class="btn" id="share-copy">Copy caption</button>' +
      (navigator.share ? '<button class="btn ghost" id="share-send">Share</button>' : '') + '</div><p class="note" id="share-status" aria-live="polite"></p></div>';
    (host || document.body).appendChild(ov);
    var cv = ov.querySelector('#share-canvas'), say = function (t) { var el = ov.querySelector('#share-status'); if (el) el.textContent = t; };
    drawShare(cv, m); try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (cv.isConnected) drawShare(cv, m); }); } catch (e) {}
    var name = 'lasgidi-' + m.kind + '-' + new Date(Date.now() + 3600000).toISOString().slice(0, 10) + '.png';
    ov.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target.id === 'share-close' || e.target === ov) { ov.remove(); return; }
      if (e.target.id === 'share-copy') { copyText(cap, function () { say('Caption copied.'); }, function () { say('Select the caption above to copy it.'); }); return; }
      if (e.target.id === 'share-save' || e.target.id === 'share-send') {
        var send = e.target.id === 'share-send';
        cv.toBlob(function (blob) {
          if (!blob) { say('Could not make the picture.'); return; }
          if (send) { try { var f = new File([blob], name, { type: 'image/png' }); navigator.share(navigator.canShare && navigator.canShare({ files: [f] }) ? { files: [f], text: cap } : { text: cap }).then(function () { say('Shared.'); }, function () { say(''); }); } catch (x) { say('Sharing is not available here.'); } return; }
          var viaAnchor = function () { try { var a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = name; document.body.appendChild(a); a.click(); a.remove(); say('Downloading…'); } catch (x) { say('Long-press the picture to save it.'); } };
          if (!window.claude || typeof window.claude.use !== 'function') { viaAnchor(); return; }
          window.claude.use('downloads').then(function (dl) {
            if (!dl) { viaAnchor(); return; }
            dl.save({ filename: name, data: blob }).then(function () { say('Saved.'); }, function (x) { say(x && x.code === 'declined' ? 'Not saved.' : 'Long-press the picture to save it.'); });
          }, viaAnchor);
        }, 'image/png');
      }
    });
    ov.querySelector('#share-save').focus();
  }
  // The moments.
  function twistMoment() {
    var m = mini, T = m.twist, k = T.t.k, v = m.twistScore, par = L.twistPar(T.t, v.tot), G = MINIGAMES[k];
    return { kind: 'twist', label: "Today's twist" + (G && G.label ? ' · ' + G.label : ''), icon: T.t.icon, title: T.t.name, big: twistFmt(k, v.sc), sub: v.sc >= par ? '🎯 Beat the target of ' + twistFmt(k, par) : 'Target ' + twistFmt(k, par),
      lines: [T.t.text, 'Everyone plays the same course today.'], caption: 'I got ' + twistFmt(k, v.sc) + ' on today\'s ' + T.t.name + ' in Lasgidi ' + T.t.icon + ' Can you beat it?' };
  }
  function duelMoment() {
    var K = DUEL_KINDS[duel.kind], who = handleOf(duel.by), w = duel.mine > duel.theirs, l = duel.mine < duel.theirs;
    return { kind: 'duel', label: 'Live challenge · ' + K.label, icon: w ? '🏆' : l ? '⚔️' : '🤝', title: (w ? 'Won against ' : l ? 'Lost to ' : 'Draw with ') + who, big: K.fmt(duel.mine) + ' – ' + K.fmt(duel.theirs),
      lines: ['Same game, same moment, head to head.'], caption: (w ? 'Just beat ' + who + ' ' : l ? who + ' beat me ' : 'Drew with ' + who + ' ') + K.fmt(duel.mine) + '–' + K.fmt(duel.theirs) + ' at ' + K.label + ' in Lasgidi ⚔️ Rematch?' };
  }
  function qnMoment() {
    var R = qnRank(), place = ['1st', '2nd', '3rd'][R.rank - 1] || R.rank + 'th';
    return { kind: 'qn', label: 'Friday Quiz Night', icon: R.rank === 1 && R.players > 1 ? '🏆' : '🎤', title: place + ' of ' + R.players + (R.players > 1 ? ' players' : ' player'), big: qn.sc + '/10',
      lines: ['Ten Nigeria questions, everyone at once, every Friday at 8 PM Lagos time.'], caption: 'Friday Quiz Night in Lasgidi: ' + qn.sc + '/10, ' + place + ' of ' + R.players + ' 🎤 See you next Friday?' };
  }
  function chapterMoment() {
    var st = S.story || { ch: 0, picks: [] }, n = Math.min(st.ch, D.STORY.length), c = D.STORY[n - 1]; if (!c) return null;
    var pick = c.opts[st.picks[n - 1]];
    return { kind: 'chapter', label: 'My story · Mainland to Island', icon: n >= D.STORY.length ? '👑' : c.icon, title: 'Chapter ' + n + ': ' + c.title, big: n + ' of ' + D.STORY.length,
      sub: pick ? 'I chose: ' + pick.t : '', lines: [n >= D.STORY.length ? 'From Oshodi bus park to my own property. Story complete.' : 'Next up: ' + D.STORY[n].title + '.'],
      caption: n >= D.STORY.length ? 'I finished Mainland to Island in Lasgidi 👑 From Oshodi bus park to owning property.' : 'Chapter ' + n + ' of ' + D.STORY.length + ' done in Lasgidi: ' + c.title + ' ' + c.icon };
  }
  function lifeMoment() {
    var job = S.job ? D.CAREERS[S.job.id] : null, home = L.homeDef(S), st = S.story, w = L.netWorth(S);
    var lines = [(job ? '💼 ' + job.titles[S.job.level] : '💼 Looking for work'), '🏠 ' + home.name];
    if (st && st.ch) lines.push('📖 Story: chapter ' + Math.min(st.ch, D.STORY.length) + ' of ' + D.STORY.length);
    if (S.quizNights && S.quizNights.wins) lines.push('🎤 Quiz Night wins: ' + S.quizNights.wins);
    if (S.duels && S.duels.w) lines.push('⚔️ Challenges won: ' + S.duels.w);
    return { kind: 'life', label: 'My Lagos life', icon: '🌆', title: S.name + ' in ' + D.CITIES[L.cityOf(S)].name, big: bareN(w), sub: 'net worth', lines: lines,
      caption: 'My life in Lasgidi: ' + bareN(w) + ' net worth' + (job ? ', ' + job.titles[S.job.level] : '') + ', living in ' + D.DISTRICTS[home.district].name + ' 🌆' };
  }
  // Leaving mid-game, resigning, breaking up: the artifact frame blocks window.confirm, so a button asks twice instead.
  function tapTwice(btn, label) {
    if (btn.getAttribute('data-armed') && Date.now() - +btn.getAttribute('data-armed') < 4000) return true;
    btn.setAttribute('data-armed', Date.now()); var was = btn.textContent; btn.textContent = label || 'Tap again to leave';
    setTimeout(function () { if (btn.isConnected) { btn.removeAttribute('data-armed'); btn.textContent = was; } }, 4000); return false;
  }

  /* ---------- story chapters (rules 69) ---------- */
  // "Mainland to Island": eight chapters, each a short scene, one goal in the game, then a closing scene and a choice.
  // Which opening scenes you have read is a per-device convenience (localStorage); the story itself lives in the save.
  var STORY_KEY = 'lasgidi.story.v1';
  function storySeen() { try { var o = JSON.parse(localStorage.getItem(STORY_KEY) || '{}'); return o[S.seed] == null ? -1 : o[S.seed]; } catch (e) { return -1; } }
  function storyMark(n) { try { var o = JSON.parse(localStorage.getItem(STORY_KEY) || '{}'); o[S.seed] = Math.max(n, o[S.seed] == null ? -1 : o[S.seed]); localStorage.setItem(STORY_KEY, JSON.stringify(o)); } catch (e) {} }
  /* ---------- home security (rules 70) ---------- */
  var PET_GUARD = { boerboel: 'Guard: stops 9 in 10 break-ins', dog: 'Guard: stops half of break-ins (3 in 4 once trained)', parrot: 'Alarm: stops 1 in 4 break-ins', cat: '' };
  function securityBlock(v) {
    var pct = function (x) { return Math.round(x * 100) + '%'; };
    var guards = v.guards.length ? '<div class="sec-guards">' + v.guards.map(function (g) { return '<span class="sec-g">' + g.icon + ' ' + esc(g.name) + ' <b>' + pct(g.p) + '</b><small>' + esc(g.how) + '</small></span>'; }).join('') + '</div>'
      : '<p class="note">No guard yet. A dog or a boerboel (with a compound), a gateman (Domestic staff, above) or even a parrot stops break-ins.</p>';
    var odds = '<div class="sec-odds"><span>Weekly break-in tries here<b>' + pct(v.risk) + '</b></span><span>Stopped by your guards<b>' + pct(v.stop) + '</b></span><span>Cash at risk<b>' + N(v.atRisk) + '</b></span></div>';
    var train = v.hasDog ? (v.trained ? '<p class="gain">🐕 Your dog is a trained guard dog.</p>' : '<div class="inline"><button class="btn sm" id="train-dog" data-traindog="1">Train your dog as a guard · ' + N(v.trainCost) + '</button><span class="note">One hour at a trainer: stops 3 in 4 break-ins instead of half.</span></div>') : '';
    var tally = v.stopped || v.hits ? '<p class="note">So far: ' + v.stopped + ' break-in' + (v.stopped === 1 ? '' : 's') + ' stopped, ' + v.hits + ' got through' + (v.lost ? ' (' + N(v.lost) + ' taken)' : '') + '.</p>' : '';
    return '<div class="section sec-card"><h3>🛡️ Home security</h3><p class="note">Burglars sometimes try homes at night; a single room is easier than an estate. They take half the cash you keep at home (up to ' + N(L.price(S, 150000)) + '), never your bank balance.</p>' + odds + guards + train + tally + '</div>';
  }

  function chapterCard() {
    var v = S && !S.challenge && !S.over ? L.storyView(S) : null; if (!v) return '';
    var bar = '<span class="sy-dots" role="img" aria-label="Chapter ' + Math.min(v.n + 1, v.total) + ' of ' + v.total + '">' + D.STORY.map(function (c, i) { return '<i class="' + (i < v.n || v.done ? 'on' : i === v.n ? 'now' : '') + '"></i>'; }).join('') + '</span>';
    if (v.done) return '<section class="story-card done" aria-label="Your story"><div class="sy-h"><span class="sy-ic" aria-hidden="true">📖</span><div><span class="label">Your story · complete</span><h3>Mainland to Island</h3>' + bar + '</div></div><p>From Oshodi bus park to your own place. Every choice you made is in the epilogue.</p><div class="inline"><button class="btn" id="story-end" data-story="end">Read the epilogue</button><button class="btn ghost" id="chapter-share" data-story="share">📸 Share card</button></div></section>';
    var fresh = storySeen() < v.n, shareBtn = v.n > 0 ? '<button class="btn sm ghost" id="chapter-share" data-story="share">📸 Share chapter ' + v.n + '</button>' : '';
    var body = fresh ? '<p>A new chapter is waiting.</p><div class="inline"><button class="btn go" id="story-read" data-story="read">▶ Read chapter ' + (v.n + 1) + '</button></div>'
      : v.ready ? '<p class="sy-goal ok">✅ ' + esc(v.goal) + '</p><div class="inline"><button class="btn go" id="story-finish" data-story="finish">Finish the chapter · +' + N(v.reward + v.bonus) + '</button></div>'
      : '<p class="sy-goal">🎯 ' + esc(v.goal) + (v.progress ? ' <span class="muted">(' + esc(v.progress) + ')</span>' : '') + '</p><p class="note">' + esc(v.hint) + '. Reward: ' + N(v.reward) + '.</p><div class="inline"><button class="btn sm go" id="story-go" data-story="go">Go</button><button class="btn sm ghost" id="story-again" data-story="read">Read the scene again</button>' + shareBtn + '</div>';
    return '<section class="story-card' + (fresh || v.ready ? ' hot' : '') + '" aria-label="Your story"><div class="sy-h"><span class="sy-ic" aria-hidden="true">' + v.icon + '</span><div><span class="label">Your story · chapter ' + (v.n + 1) + ' of ' + v.total + '</span><h3>' + esc(v.title) + '</h3>' + bar + '</div></div>' + body + '</section>';
  }
  function storyGo() {
    var v = L.storyView(S); if (!v || v.done) return;
    if (QUEST_APPS[v.go]) { ui.tab = 'phone'; ui.app = v.go; } else ui.tab = v.go === 'business' ? 'money' : v.go;
    render();
  }
  // The scene viewer: one line at a time, tap or press a key for the next; a closing scene ends on the choice.
  var scene = null;
  function storyScene(kind) {
    var v = L.storyView(S); if (!v || scene) return;
    var lines = kind === 'end' ? [['n', 'Years later, people still ask how you did it. You tell them it started at Oshodi bus park.']].concat(v.end.map(function (t) { return ['n', t]; }))
      : kind === 'finish' ? (v.ready ? v.outro : null) : v.intro;
    if (!lines) return;
    var ov = document.createElement('div'); ov.id = 'story-overlay'; ov.className = 'scrim'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', kind === 'end' ? 'Epilogue' : 'Chapter ' + (v.n + 1) + ': ' + v.title);
    ov.innerHTML = '<div class="sheet story-sheet" tabindex="-1"><div class="inline" style="justify-content:space-between"><span class="label">' + (kind === 'end' ? '📖 Epilogue' : v.icon + ' Chapter ' + (v.n + 1) + ' · ' + esc(v.title)) + '</span><button class="btn sm ghost" id="story-close">Close</button></div><div class="sy-lines" aria-live="polite"></div><div class="sy-foot"></div></div>';
    document.body.appendChild(ov);
    scene = { ov: ov, kind: kind, lines: lines, i: 0, v: v };
    ov.addEventListener('click', function (e) {
      if (e.target.id === 'story-close') { storyClose(); return; }
      var b = e.target.closest('[data-sypick]'); if (b) { storyPick(+b.getAttribute('data-sypick')); return; }
      if (e.target.closest('[data-syact]')) { storyAct(e.target.closest('[data-syact]').getAttribute('data-syact')); return; }
      if (e.target.closest('.sy-lines') || e.target.id === 'story-next') storyStep();
    });
    scene.onKey = function (e) { if (e.key === 'Escape') storyClose(); else if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button')) { e.preventDefault(); storyStep(); } };
    document.addEventListener('keydown', scene.onKey);
    storyDraw(); ov.querySelector('.story-sheet').focus();
  }
  function storyLine(l) {
    var c = D.STORY_CAST[l[0]] || D.STORY_CAST.n, t = esc(l[1]).replace(/\{name\}/g, esc(S.name)).replace(/\{city\}/g, esc(D.CITIES[L.cityOf(S)].name));
    return '<div class="sy-line' + (l[0] === 'n' ? ' narr' : '') + '"><span class="sy-who" aria-hidden="true">' + c.icon + '</span><div>' + (c.name ? '<b>' + esc(c.name) + '</b>' : '') + '<p>' + t + '</p></div></div>';
  }
  function storyDraw() {
    if (!scene) return; var sc = scene, v = sc.v, last = sc.i >= sc.lines.length - 1, foot = '';
    sc.ov.querySelector('.sy-lines').innerHTML = sc.lines.slice(0, sc.i + 1).map(storyLine).join('');
    if (!last) foot = '<button class="btn go" id="story-next">Next ▸</button>';
    else if (sc.kind === 'read') foot = '<div class="sy-goalbox"><span class="label">Your goal</span><b>🎯 ' + esc(v.goal) + '</b><span class="muted">' + esc(v.hint) + ' · reward ' + N(v.reward) + '</span></div><div class="inline">' + (v.ready ? '<button class="btn go" data-syact="finish">You already did it: finish the chapter</button>' : '<button class="btn go" data-syact="go">Let\'s go</button>') + '</div>';
    else if (sc.kind === 'finish') foot = '<p class="sy-ask">' + esc(v.ask) + '</p><div class="sy-opts">' + v.opts.map(function (o, i) { var cant = o.cost && S.cash + S.bank < o.cost; return '<button class="btn' + (i ? '' : ' go') + '" data-sypick="' + i + '"' + (cant ? ' disabled' : '') + '>' + esc(o.t) + (o.cost ? ' · ' + N(o.cost) : '') + '</button>'; }).join('') + '</div><p class="note">Finishing pays ' + N(v.reward) + (v.bonus ? ' plus ' + N(v.bonus) + ' from Kemi' : '') + '. Your choice stays with your story.</p>';
    else foot = '<div class="inline"><button class="btn go" data-syact="close">The end</button></div>';
    sc.ov.querySelector('.sy-foot').innerHTML = foot;
    var ls = sc.ov.querySelector('.sy-lines'); ls.scrollTop = ls.scrollHeight;
  }
  function storyStep() { if (scene && scene.i < scene.lines.length - 1) { scene.i++; storyDraw(); } }
  function storyAct(a) {
    if (a === 'go') { storyClose(); storyGo(); }
    else if (a === 'finish') { storyClose(); storyScene('finish'); }
    else storyClose();
  }
  function storyClose() {
    if (!scene) return; if (scene.kind === 'read') storyMark(scene.v.n);
    document.removeEventListener('keydown', scene.onKey); scene.ov.remove(); scene = null; scheduleRender();
  }
  function storyPick(i) {
    if (!scene || scene.kind !== 'finish') return; var n = scene.v.n;
    storyMark(n); document.removeEventListener('keydown', scene.onKey); scene.ov.remove(); scene = null;
    run(function () { return L.storyNext(S, i); });
  }

  /* ---------- Friday Quiz Night (rules 68) ---------- */
  // Every Friday at 8 PM Lagos time (19:00 UTC) everyone online plays the same ten questions in sync: each question is
  // shown for 12 seconds, then the answer for 3. The schedule comes from the clock, so nobody hosts it. Scores travel as
  // numbers on the 'deck' topic; the board is everyone you heard from. The lobby opens 15 minutes before.
  var QN = { per: 12000, gap: 3000, n: 10, lobby: 15 * 60000, after: 6 * 60000 };
  function qnStartAt(now) {
    if (navigator.webdriver && typeof window.__lsgQnAt === 'number') return window.__lsgQnAt; // tests only
    var d = new Date(now), st = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7), 19, 0, 0);
    if (now >= st + QN.after) st += 7 * 864e5; return st;
  }
  function qnNow() {
    var now = Date.now(), st = qnStartAt(now), t = now - st, slot = QN.per + QN.gap, q = Math.floor(t / slot);
    var id = new Date(st + 3600000).toISOString().slice(0, 10);
    return { id: id, start: st, now: now, phase: t < -QN.lobby ? 'soon' : t < 0 ? 'lobby' : q < QN.n ? 'live' : 'results', q: q, inQ: t - q * slot, seed: L.twistSeed('qn:' + id) };
  }
  var qn = null; // { id, qs, picks: {i: k}, sc, board: {by: {sc, i, at}}, done, timer, ov }
  function qnMsg(by, d) {
    var T = qnNow(); if (d.qn !== T.id || by === online.me || online.muted[by]) return;
    var sc = Math.floor(+d.sc), i = Math.floor(+d.i); if (!(sc >= 0 && sc <= 10 && i >= 0 && i <= 10)) return;
    var B = online.qnBoard = online.qnBoard && online.qnBoard.id === T.id ? online.qnBoard : { id: T.id, rows: {} };
    var old = B.rows[by]; if (!old || i >= old.i) B.rows[by] = { sc: sc, i: i, at: Date.now() };
    if (qn) qnDraw();
  }
  function qnSend() { if (!online.room || !qn || !online.me) return; online.room.emit('deck', { qn: qn.id, sc: qn.sc, i: Object.keys(qn.picks).length }).catch(function () {}); }
  function qnRows() {
    var B = online.qnBoard && qn && online.qnBoard.id === qn.id ? online.qnBoard.rows : {}, rows = Object.keys(B).filter(function (by) { return !online.muted[by]; }).map(function (by) { return { by: by, sc: B[by].sc }; });
    (online.qnHere || []).forEach(function (by) { if (!B[by] && !online.muted[by]) rows.push({ by: by, sc: 0 }); }); // in the lobby, no answer yet
    if (qn) rows.push({ by: online.me || 'me', sc: qn.sc, me: true });
    return rows.sort(function (a, b) { return b.sc - a.sc || (a.me ? -1 : b.me ? 1 : 0); });
  }
  function qnRank() { var rows = qnRows(), me = qn ? qn.sc : 0; return { rank: 1 + rows.filter(function (r) { return !r.me && r.sc > me; }).length, players: rows.length }; }
  function qnJoin() {
    var T = qnNow(); if (!S || !(S.rules >= 68) || T.phase === 'soon') return;
    ui.qnJoined = T.id; syncPresence();
    if (T.phase === 'lobby') { ui.toasts.push({ msg: '🎤 You are in the Quiz Night lobby. It starts at 8:00 PM; the game opens itself.', ok: true }); scheduleRender(); return; }
    qnOpen();
  }
  function qnOpen() {
    if (!lateReady) { whenLate(function () { qnOpen(); }); return; } // website: scene code still downloading
    var T = qnNow(); if (qn || mini || document.getElementById('qn-overlay') || T.phase === 'soon' || T.phase === 'lobby') return;
    var sv = ui.qnSave && ui.qnSave.id === T.id ? ui.qnSave : null; if (T.phase === 'results' && !sv) return; // nothing to show if you did not play
    qn = { id: T.id, qs: window.LasgidiQuiz.pick(T.seed, QN.n, true), picks: sv ? sv.picks : {}, sc: sv ? sv.sc : 0, recorded: sv ? sv.recorded : false, done: false, lastQ: -1 };
    var ov = qn.ov = document.createElement('div'); ov.id = 'qn-overlay'; ov.className = 'scrim danfo-scrim'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Friday Quiz Night');
    ov.innerHTML = '<div class="sheet danfo-sheet qn-sheet" tabindex="-1"><div class="inline" style="justify-content:space-between"><b>🎤 Friday Quiz Night</b><button class="btn sm ghost" id="qn-close">Leave</button></div><div class="qn-body"></div><div class="qn-board" aria-live="polite"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) {
      var b = e.target.closest('[data-qnpick]'); if (b) { qnPick(+b.getAttribute('data-qnpick')); return; }
      if (e.target.id === 'qn-close') { if (!qn.done && qnNow().phase === 'live' && !tapTwice(e.target)) return; qnClose(); return; }
      if (e.target.id === 'qn-share') { shareMoment(qnMoment(), qn.ov); return; }
      if (e.target.id === 'qn-record') { qnRecord(); }
    });
    qn.onKey = function (e) { if (!qn) return; var k = { a: 0, b: 1, c: 2, d: 3, 1: 0, 2: 1, 3: 2, 4: 3 }[String(e.key).toLowerCase()]; if (k != null && !e.target.closest('input,textarea')) qnPick(k); };
    document.addEventListener('keydown', qn.onKey);
    qn.timer = setInterval(qnDraw, 250); qnDraw(); syncMusic(); ov.querySelector('.qn-sheet').focus();
  }
  function qnClose() { if (!qn) return; ui.qnSave = { id: qn.id, picks: qn.picks, sc: qn.sc, recorded: qn.recorded }; if (qnNow().phase === 'live') ui.qnLeft = true; clearInterval(qn.timer); document.removeEventListener('keydown', qn.onKey); qn.ov.remove(); qn = null; syncMusic(); scheduleRender(); }
  function qnPick(k) {
    var T = qnNow(); if (!qn || T.phase !== 'live' || T.inQ >= QN.per || qn.picks[T.q] != null || !(k >= 0 && k < 4)) return;
    qn.picks[T.q] = k; if (k === qn.qs[T.q].ans) { qn.sc++; miniSfx('correct'); } else miniSfx('buzz');
    qnSend(); qnDraw();
  }
  function qnDraw() {
    if (!qn) return; var T = qnNow(), body = qn.ov.querySelector('.qn-body'), board = qn.ov.querySelector('.qn-board'), html = '';
    if (T.id !== qn.id) { qnClose(); return; }
    if (T.phase === 'live') {
      var q = qn.qs[T.q], left = Math.max(0, Math.ceil((QN.per - T.inQ) / 1000)), open = T.inQ < QN.per, pk = qn.picks[T.q];
      if (T.q !== qn.lastQ) { qn.lastQ = T.q; if (T.q > 0) qnSend(); }
      html = '<div class="qz-card"><div class="qz-top"><span>Question ' + (T.q + 1) + ' of ' + QN.n + '</span><span>✅ ' + qn.sc + '</span><span class="qz-time' + (open && left <= 3 ? ' low' : '') + '">' + (open ? '⏱ ' + left + 's' : 'Next in ' + Math.max(0, Math.ceil((QN.per + QN.gap - T.inQ) / 1000)) + 's') + '</span></div>' +
        '<h3 class="qz-q">' + esc(q.q) + '</h3><div class="qz-opts">' + q.opts.map(function (o, k) { var cls = open ? (pk === k ? ' picked' : '') : k === q.ans ? ' right' : k === pk ? ' wrong' : ''; return '<button type="button" class="qz-opt' + cls + '" data-qnpick="' + k + '"' + (!open || pk != null ? ' disabled' : '') + '><b>' + 'ABCD'[k] + '</b> ' + esc(o) + '</button>'; }).join('') + '</div>' +
        (open && pk != null ? '<p class="note">Locked in. The answer shows when the clock runs out.</p>' : '') + '</div>';
    } else {
      if (!qn.done) { qn.done = true; qnSend(); setTimeout(qnSend, 1500); }
      var R = qnRank(), place = ['🥇 1st', '🥈 2nd', '🥉 3rd'][R.rank - 1] || R.rank + 'th';
      var settle = T.now - (T.start + QN.n * (QN.per + QN.gap)) < 5000;
      html = '<div class="qz-card"><h3>🎤 That\'s Quiz Night!</h3><p class="qz-big">' + qn.sc + ' / 10</p><p>' + (settle ? 'Counting the scores…' : place + ' of ' + R.players + (R.players < 2 ? '. Only you played tonight: prizes need two players or more.' : '.')) + '</p>' +
        (settle ? '' : '<div class="inline"><button class="btn go" id="qn-record"' + (qn.recorded ? ' disabled' : '') + '>' + (qn.recorded ? 'Recorded ✓' : 'Record my night') + '</button><button class="btn" id="qn-share">📸 Share card</button></div>') + '</div>';
    }
    if (body.innerHTML !== html) { if (body.firstElementChild && body.firstElementChild.className === 'qz-card' && html.indexOf('<div class="qz-card">') === 0) morphHTML(body, html); else body.innerHTML = html; }
    var rows = qnRows().slice(0, 8), bh = '<h4>Live board · ' + qnRows().length + ' playing</h4><ol class="tw-board">' + rows.map(function (r, i) { return '<li' + (r.me ? ' class="me"' : '') + '><span>' + (['🥇', '🥈', '🥉'][i] || (i + 1) + '.') + '</span><b>' + esc(r.me ? 'You' : handleOf(r.by)) + '</b><span>' + r.sc + '</span></li>'; }).join('') + '</ol>';
    if (board.innerHTML !== bh) morphHTML(board, bh);
  }
  function qnRecord() {
    if (!qn || qn.recorded) return; var R = qnRank(), sc = qn.sc; qn.recorded = true;
    run(function () { return L.quizNight(S, sc, R.rank, R.players); }); qnDraw();
  }
  function qnCard() {
    if (!S || !(S.rules >= 68) || S.over) return '';
    var T = qnNow(), joined = ui.qnJoined === T.id, waiting = (online.qnHere || []).length, ms = T.start - T.now;
    var when = T.phase === 'soon' ? (ms > 864e5 ? Math.floor(ms / 864e5) + 'd ' : '') + Math.floor(ms % 864e5 / 3600000) + 'h ' + Math.floor(ms % 3600000 / 60000) + 'm' : '';
    var Qn = S.quizNights;
    var line = T.phase === 'soon' ? 'Every Friday at 8:00 PM Lagos time' + yourTime(T.start) + '. Starts in ' + when + '. The lobby opens 15 minutes before.'
      : T.phase === 'lobby' ? 'The lobby is open: starts in ' + Math.max(1, Math.ceil((T.start - T.now) / 60000)) + ' min. ' + (waiting ? waiting + ' other player' + (waiting > 1 ? 's' : '') + ' waiting.' : 'Be the first in.')
      : T.phase === 'live' ? '🔴 Live now: question ' + Math.min(QN.n, T.q + 1) + ' of 10. Jump in: you can still score.' : 'Tonight\'s show has ended. Results are in.';
    var btn = T.phase === 'soon' ? '' : T.phase === 'lobby' ? (joined ? '<button class="btn" disabled>✓ In the lobby</button>' : '<button class="btn go" id="qn-join" data-qnjoin="1">Join the lobby</button>') : T.phase === 'live' ? '<button class="btn go" id="qn-join" data-qnjoin="1">▶ Play now</button>' : (ui.qnSave && ui.qnSave.id === T.id ? '<button class="btn" id="qn-join" data-qnjoin="1">See the results</button>' : '');
    return '<section class="twist-card qn-card' + (T.phase === 'live' ? ' live' : '') + '" data-ph="' + T.phase + (joined ? 'j' : '') + '" aria-label="Friday Quiz Night"><div class="tw-h"><span class="tw-ic" aria-hidden="true">🎤</span><div><span class="label">Weekly live night</span><h3>Friday Quiz Night</h3></div></div><p>' + line + ' Ten questions for everyone at once, a live board, and prizes for the top three: ' + L.QN_PRIZES.map(function (v) { return N(L.price(S, v)); }).join(', ') + ' (once a week).</p>' +
      (Qn && Qn.played ? '<div class="tw-meta"><span>🎤 Nights ' + Qn.played + '</span><span>🏆 Wins ' + Qn.wins + '</span><span>🥉 Podiums ' + Qn.podiums + '</span><span>⭐ Best ' + Qn.best + '/10</span></div>' : '') + (btn ? '<div class="inline">' + btn + '</div>' : '') + '</section>';
  }
  // The show opens by itself at 8 PM for anyone in the lobby, and a toast tells online players when the lobby opens.
  setInterval(function () {
    if (!S || !(S.rules >= 68)) return; var T = qnNow();
    if (T.phase === 'lobby' && ui.qnToast !== T.id && online.room) { ui.qnToast = T.id; ui.toasts.push({ msg: '🎤 Friday Quiz Night starts at 8:00 PM. The lobby is open on the Do tab.', ok: true }); scheduleRender(); }
    if (T.phase === 'live' && ui.qnJoined === T.id && !qn && !ui.qnLeft) qnOpen();
    // The Do tab's Quiz Night card counts down: update it in place, and redraw the screen only when the phase changes.
    var qc = ui.tab === 'do' && document.querySelector('.qn-card');
    if (qc) { var nh = qnCard(), m = nh.match(/data-ph="([^"]*)"/); if (m && m[1] === qc.getAttribute('data-ph')) { var tq = document.createElement('div'); tq.innerHTML = nh; if (tq.firstElementChild) morph(qc, tq.firstElementChild); } else scheduleRender(); }
  }, 1000);

  /* ---------- the daily twist (rules 67) ---------- */
  // One mini-game a real day gets a changed rule (L.twistOf picks it from the Lagos date), on a seed everyone shares.
  // Three tries a day on this device; your best goes on a shared board (daily/{you}) that only counts today's rows.
  var TWIST_KEY = 'lasgidi.twist.v1', TWIST_TRIES = 3;
  // For players abroad: the same moment on their own clock, e.g. " (Fri 7:00 PM your time)". Empty on Lagos time.
  function yourTime(ms) {
    try { var d = new Date(ms); if (d.getTimezoneOffset() === -60) return ''; return ' (' + d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' your time)'; } catch (e) { return ''; }
  }
  function lagosDay() { return new Date(Date.now() + 3600000).toISOString().slice(0, 10); } // WAT is UTC+1, no DST
  function twistToday() { var d = lagosDay(); return { day: d, t: L.twistOf(d), seed: L.twistSeed(d) }; }
  function twistMine() { var d = lagosDay(), v = readJSON(TWIST_KEY, null); return v && v.day === d ? v : { day: d, tries: 0, best: null }; }
  function twistScore(k, r) { return k === 'quiz' ? r.correct : k === 'danfo' ? Math.max(0, Math.min(12000, Math.round(r.fares - r.fines))) : r.hits; }
  function twistFmt(k, v) { return k === 'danfo' ? N(v) : k === 'quiz' ? v + '/10' : v + ' beats'; }
  function twistParText(t) { return t.k === 'dance' ? Math.round(t.par * 100) + '% of the beats' : twistFmt(t.k, t.par); }
  // My huntfin row holds two things: the weekly gem hunt (hunt, week, at) and today's twist (tw). Writing one keeps the other.
  function huntRow(hunt, tw) {
    var mine = (online.huntfin || []).filter(function (h) { return h.id === online.me; })[0] || {}, o = {};
    var h = hunt || (mine.hunt ? { hunt: mine.hunt, week: mine.week, at: mine.at } : null); if (h) { o.hunt = h.hunt; o.week = h.week; o.at = h.at; }
    var t = tw || mine.tw; if (t) o.tw = t;
    return o;
  }
  function twistBoard(tid) {
    var d = lagosDay(), seen = {};
    return (online.daily || []).filter(function (r) { return r.day === d && r.tw === tid && !online.muted[r.id] && !seen[r.id] && (seen[r.id] = 1); })
      .sort(function (a, b) { return b.sc - a.sc || a.at - b.at; });
  }
  function twistPlay() {
    var T = twistToday(), my = twistMine();
    if (!S || !(S.rules >= 67) || mini || duel) return;
    if (my.tries >= TWIST_TRIES) { ui.toasts.push({ msg: 'No tries left today. A new twist comes at midnight.', ok: false }); scheduleRender(); return; }
    my.tries++; writeJSON(TWIST_KEY, my); // a started run uses a try, even if you quit
    openMinigame(T.t.k, null, T);
  }
  function twistDone(r) {
    var m = mini; if (!m || !m.twist) return; var T = m.twist, k = T.t.k, sc = twistScore(k, r), tot = k === 'dance' ? r.total : k === 'quiz' ? 10 : 12000;
    m.twistScore = { sc: sc, tot: tot };
    var my = twistMine(), better = my.best == null || sc > my.best; if (better) { my.best = sc; my.tot = tot; writeJSON(TWIST_KEY, my); }
    if (better && online.db && online.me && T.day === lagosDay()) online.db.doc('huntfin/' + online.me).set(huntRow(null, { day: T.day, tw: T.t.id, sc: sc, tot: tot, at: Date.now() })).catch(function () {});
    var par = L.twistPar(T.t, tot), mine = { id: online.me, sc: my.best, at: 0 }, rows = twistBoard(T.t.id).filter(function (x) { return x.id !== online.me; }).concat(online.me ? [mine] : []).sort(function (a, b) { return b.sc - a.sc || a.at - b.at; }),
      rank = online.me ? rows.indexOf(mine) + 1 : 0;
    var text = 'You scored ' + twistFmt(k, sc) + (sc >= par ? ', beating the target 🎯' : ' (target ' + twistFmt(k, par) + ')') + '. Best today: ' + twistFmt(k, my.best) + (rank ? ', #' + rank + ' of ' + rows.length + ' on today\'s board' : '') + '. ' + Math.max(0, TWIST_TRIES - my.tries) + ' tries left.';
    var end = m.ov.querySelector('.danfo-end'), live = m.ov.querySelector('#mini-live'); if (live) live.textContent = text;
    if (end) { end.innerHTML = '<p class="duel-end">' + esc(text) + '</p><div class="inline"><button class="btn go" id="twist-record">Record the run</button><button class="btn" id="twist-share">📸 Share card</button></div>'; var b = end.querySelector('button'); if (b) b.focus(); }
  }
  function twistRecord() {
    var m = mini; if (!m || !m.twistScore) return; var id = m.twist.t.id, v = m.twistScore;
    closeMinigame(); run(function () { return L.twistRun(S, id, v.sc, v.tot); }); ui.twistOpen = true; scheduleRender();
  }
  function twistCard() {
    if (!S || !(S.rules >= 67) || S.over) return '';
    var T = twistToday(), t = T.t, my = twistMine(), left = Math.max(0, TWIST_TRIES - my.tries), rows = twistBoard(t.id), G = MINIGAMES[t.k];
    var top = rows.slice(0, ui.twistOpen ? 10 : 3), meIn = online.me && rows.some(function (r) { return r.id === online.me; });
    var hrs = Math.max(1, Math.ceil((864e5 - (Date.now() + 3600000) % 864e5) / 3600000)); // to Lagos midnight
    return '<section class="twist-card" aria-label="Today\'s twist"><div class="tw-h"><span class="tw-ic" aria-hidden="true">' + t.icon + '</span><div><span class="label">🎲 Today\'s twist · ' + esc(G.label) + '</span><h3>' + esc(t.name) + '</h3></div></div>' +
      '<p>' + esc(t.text) + ' Everyone in Lasgidi plays the same course today.</p>' +
      '<div class="tw-meta"><span>🎯 Target ' + twistParText(t) + '</span><span>🏆 ' + N(L.price(S, L.TWIST_PRIZE)) + ' once a day for beating it</span><span>' + (my.best != null ? '⭐ Your best ' + twistFmt(t.k, my.best) : '⭐ No score yet') + '</span><span>🔁 ' + left + ' of ' + TWIST_TRIES + ' tries left</span><span>⏳ new twist in ~' + hrs + 'h</span></div>' +
      '<div class="inline"><button class="btn go" id="twist-play" data-twistplay="1"' + (left ? '' : ' disabled') + '>' + (left ? '▶ Play the twist' : 'Done for today') + '</button>' + (rows.length > 3 ? '<button class="btn sm ghost" data-twistopen="1">' + (ui.twistOpen ? 'Top 3' : 'Top 10') + '</button>' : '') + '</div>' +
      (rows.length ? '<ol class="tw-board">' + top.map(function (r, i) { return '<li' + (r.id === online.me ? ' class="me"' : '') + '><span>' + (['🥇', '🥈', '🥉'][i] || (i + 1) + '.') + '</span><b>' + esc(r.id === online.me ? 'You' : handleOf(r.id)) + '</b><span>' + twistFmt(t.k, r.sc) + '</span></li>'; }).join('') + '</ol>' + (online.me && !meIn && my.best != null ? '<p class="note">Your best is saved on this device; it goes on the board when you are online.</p>' : '')
        : '<p class="note">' + (online.db ? 'No scores yet today. Be the first on the board.' : 'The shared board shows when online play is on.') + '</p>') + '</section>';
  }

  /* ---------- live 1-v-1 challenges (rules 66) ---------- */
  // Two online players play the same game on the same seed (the same ten questions, the same road), each on their
  // own screen. Scores travel over the live room as 'wave' messages addressed to the other player; nothing here
  // trusts more than a number in range. Only the engine's duelResult records it and pays the first win of a day.
  var DUEL_KINDS = {
    quiz: { label: 'Naija Quiz', icon: '🎤', max: 10, score: function (r) { return r.correct; }, live: function (st) { return st.correct; }, fmt: function (v) { return v + '/10'; },
      note: function () { return 'Live challenge: you both get the same ten questions. Most right answers wins. Tap an answer or press A–D.'; } },
    danfo: { label: 'Danfo Run', icon: '🚐', max: 12000, score: function (r) { return Math.max(0, Math.min(12000, Math.round(r.fares - r.fines))); }, live: function (st) { return Math.max(0, Math.min(12000, Math.round(st.fares - st.fines))); }, fmt: function (v) { return N(v); },
      note: function () { return 'Live challenge: the same road for both of you, 90 seconds. Highest takings after fines wins. ◀ ▶ to change lanes, hold BRAKE at a 🚏 in the left lane.'; } }
  };
  var duel = null; // { id, by, kind, seed, me: 'host'|'guest', stage: 'wait'|'asked'|'play'|'done'|'over', mine, theirs, mineDone, theirDone, heard, timer }
  function duelOk() { return S && S.rules >= 66 && online.room && online.me && !familyOn(); }
  function duelLive(by) { return (online.peerList || []).some(function (p) { return p.by === by; }); }
  function duelSend(a, extra) { if (!online.room || !duel) return; var d = { id: duel.id, a: a }; if (extra) Object.keys(extra).forEach(function (k) { d[k] = extra[k]; }); online.room.emit('wave', { to: duel.by, duel: d }).catch(function () {}); }
  function duelEnd() { if (duel) clearInterval(duel.timer); duel = null; duelBar(); scheduleRender(); }
  function duelAsk(by, kind) {
    if (!duelOk() || !DUEL_KINDS[kind] || !duelLive(by) || by === online.me) { ui.toasts.push({ msg: 'They are not online right now.', ok: false }); scheduleRender(); return; }
    if (duel || mini) { ui.toasts.push({ msg: 'Finish your current game or challenge first.', ok: false }); scheduleRender(); return; }
    var id = ''; while (id.length < 8) id += Math.floor(Math.random() * 36).toString(36);
    duel = { id: id, by: by, kind: kind, seed: (Math.random() * 2147483646 + 1) | 0, me: 'host', stage: 'wait', mine: 0, theirs: 0, heard: Date.now(), t0: Date.now() };
    duelSend('ask', { k: kind, seed: duel.seed });
    duel.timer = setInterval(duelTick, 1000); duelBar(); scheduleRender();
  }
  function duelMsg(by, d) {
    if (!d || typeof d.id !== 'string' || !/^[a-z0-9]{8}$/.test(d.id) || typeof d.a !== 'string' || online.muted[by]) return;
    if (d.a === 'ask') {
      var busy = duel || mini || document.getElementById('danfo-overlay');
      if (!DUEL_KINDS[d.k] || !(d.seed >= 1 && d.seed < 2147483648) || (d.seed | 0) !== d.seed) return;
      if (!duelOk() || familyOn()) { online.room && online.room.emit('wave', { to: by, duel: { id: d.id, a: S && S.rules >= 66 ? 'busy' : 'old' } }).catch(function () {}); return; }
      if (busy) { online.room.emit('wave', { to: by, duel: { id: d.id, a: 'busy' } }).catch(function () {}); return; }
      duel = { id: d.id, by: by, kind: d.k, seed: d.seed, me: 'guest', stage: 'asked', mine: 0, theirs: 0, heard: Date.now(), t0: Date.now() };
      duel.timer = setInterval(duelTick, 1000); play('ping'); duelBar(); scheduleRender(); return;
    }
    if (!duel || duel.id !== d.id || duel.by !== by) return;
    duel.heard = Date.now();
    if (d.a === 'yes' && duel.stage === 'wait') { duelStart(); return; }
    if (d.a === 'no' || d.a === 'busy' || d.a === 'old' || d.a === 'gone') {
      if (duel.stage === 'over') return;
      var nm = handleOf(by), why = d.a === 'no' ? nm + ' said not now.' : d.a === 'busy' ? nm + ' is busy right now. Try again soon.' : d.a === 'old' ? nm + '\'s life started before challenges, so they cannot play one.' : nm + ' left the challenge. No result.';
      ui.toasts.push({ msg: '⚔️ ' + why, ok: false });
      if (mini && mini.duel && mini.duel.id === duel.id) { duel.stage = 'over'; duelShow(why); clearInterval(duel.timer); } else duelEnd();
      scheduleRender(); return;
    }
    if (d.a === 'p' && (duel.stage === 'play' || duel.stage === 'done')) {
      var v = Math.floor(+d.sc), K = DUEL_KINDS[duel.kind]; if (!(v >= 0 && v <= K.max)) return;
      duel.theirs = v; if (d.done) duel.theirDone = true;
      duelVs(); if (duel.mineDone && duel.theirDone) duelFinish();
    }
  }
  function duelStart() { duel.stage = 'play'; duel.heard = Date.now(); duelBar(); openMinigame(duel.kind, duel); if (!mini) { duelSend('gone'); duelEnd(); return; } duelVs(); }
  function duelTick() {
    if (!duel) return;
    var now = Date.now();
    if ((duel.stage === 'wait' || duel.stage === 'asked') && now - duel.t0 > 60000) { if (duel.stage === 'asked') duelSend('no'); else ui.toasts.push({ msg: '⚔️ ' + handleOf(duel.by) + ' did not answer.', ok: false }); duelEnd(); return; }
    if (duel.stage === 'play' && mini && mini.game && mini.game.state) { var st = mini.game.state(); if (st && !st.over) { var v = DUEL_KINDS[duel.kind].live(st); if (v !== duel.mine || now - (duel.sent || 0) > 5000) { duel.mine = v; duel.sent = now; duelSend('p', { sc: v }); } duelVs(); } }
    if (duel.stage === 'done' && duel.mineDone) duelSend('p', { sc: duel.mine, done: 1 }); // keep saying it until they have it
    if ((duel.stage === 'play' || duel.stage === 'done') && now - duel.heard > 30000) { duel.stage = 'over'; clearInterval(duel.timer); duelShow('Lost touch with ' + handleOf(duel.by) + '. No result.'); }
  }
  function duelDone(r) {
    if (!duel) return; var K = DUEL_KINDS[duel.kind];
    duel.mine = K.score(r); duel.mineDone = true; duel.stage = 'done'; duelSend('p', { sc: duel.mine, done: 1 });
    if (duel.theirDone) duelFinish(); else { duelVs(); duelShow('Your score: ' + K.fmt(duel.mine) + '. Waiting for ' + handleOf(duel.by) + ' to finish…'); }
  }
  function duelFinish() {
    if (!duel || duel.stage === 'over') return; duel.stage = 'over'; clearInterval(duel.timer);
    var K = DUEL_KINDS[duel.kind], w = duel.mine > duel.theirs ? 'You win!' : duel.mine < duel.theirs ? handleOf(duel.by) + ' wins.' : 'A draw!';
    duel.final = true; duelVs();
    duelShow((duel.mine > duel.theirs ? '🏆 ' : duel.mine < duel.theirs ? '😤 ' : '🤝 ') + w + ' ' + K.fmt(duel.mine) + ' – ' + K.fmt(duel.theirs) + '.', true);
    miniSfx(duel.mine >= duel.theirs ? 'cheer' : 'buzz');
  }
  function duelShow(text, collect) {
    var ov = mini && mini.ov; if (!ov) return;
    var end = ov.querySelector('.danfo-end'), live = ov.querySelector('#mini-live');
    if (live) live.textContent = text;
    if (end) end.innerHTML = '<p class="duel-end">' + esc(text) + '</p><div class="inline">' + (collect ? '<button class="btn go" id="duel-collect">Record the result</button><button class="btn" id="duel-share">📸 Share card</button>' : duel && duel.stage === 'over' ? '<button class="btn" id="danfo-quit">Close</button>' : '') + '</div>';
    var c = end && end.querySelector('button'); if (c) c.focus();
  }
  function duelCollect() {
    if (!duel || !duel.final) return; var k = duel.kind, a = duel.mine, b = duel.theirs, by = duel.by;
    duel.stage = 'over'; closeMinigame(); run(function () { return L.duelResult(S, k, a, b); });
    ui.duelLast = { by: by, kind: k }; scheduleRender();
  }
  function duelVs() {
    var el = document.getElementById('duel-vs'); if (!el || !duel) return; var K = DUEL_KINDS[duel.kind];
    el.innerHTML = '<span class="dv-me"><b>You</b> ' + K.fmt(duel.mine) + (duel.mineDone ? ' ✓' : '') + '</span><span class="dv-x">VS</span><span class="dv-them"><b>' + esc(handleOf(duel.by)) + '</b> ' + K.fmt(duel.theirs) + (duel.theirDone ? ' ✓' : '') + '</span>';
  }
  // The bar for a challenge that has not started yet: incoming (accept / not now) or outgoing (cancel).
  function duelBar() {
    var bar = document.getElementById('duel-bar');
    if (!duel || (duel.stage !== 'wait' && duel.stage !== 'asked')) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'duel-bar'; bar.className = 'duel-bar'; bar.setAttribute('role', 'alertdialog'); document.body.appendChild(bar);
      bar.addEventListener('click', function (e) {
        var b = e.target.closest('[data-duel]'); if (!b || !duel) return; var a = b.getAttribute('data-duel');
        if (a === 'yes' && duel.stage === 'asked') { duelSend('yes'); duelStart(); }
        else if (a === 'no') { duelSend(duel.stage === 'asked' ? 'no' : 'gone'); duelEnd(); }
      });
    }
    var K = DUEL_KINDS[duel.kind], nm = esc(handleOf(duel.by));
    bar.innerHTML = duel.stage === 'asked'
      ? '<span>⚔️ <b>' + nm + '</b> challenges you to ' + K.icon + ' ' + K.label + '!</span><button type="button" class="btn sm go" data-duel="yes">Accept</button><button type="button" class="btn sm ghost" data-duel="no">Not now</button>'
      : '<span>⚔️ Waiting for <b>' + nm + '</b> to accept ' + K.icon + ' ' + K.label + '…</span><button type="button" class="btn sm ghost" data-duel="no">Cancel</button>';
  }
  // A ⚔️ chip in the live player lists: opens their card, where the challenge row is.
  function duelChip(by, pre) { return S && S.rules >= 66 && online.room && !familyOn() ? '<button class="btn sm ghost" id="' + pre + 'duelchip-' + esc(by) + '" data-chatopen="' + esc(by) + '" title="Challenge to a live game">⚔️ Challenge</button>' : ''; }
  function duelButtons(by) {
    if (!S || !(S.rules >= 66) || !online.room || familyOn() || !duelLive(by)) return '';
    var r = S.duels || { w: 0, l: 0, d: 0 };
    return '<div class="pc-duel"><b>⚔️ Challenge</b>' + Object.keys(DUEL_KINDS).map(function (k) { var K = DUEL_KINDS[k]; return '<button type="button" class="btn sm" id="duel-' + k + '" data-duelask="' + k + ':' + esc(by) + '"' + (duel ? ' disabled' : '') + '>' + K.icon + ' ' + K.label + '</button>'; }).join('') +
      '<small>Same game, live, head to head. First win of the day pays ' + N(L.price(S, L.DUEL_PRIZE)) + '. Your record: ' + r.w + 'W ' + r.l + 'L ' + r.d + 'D</small></div>';
  }

  /* ---------- Do tab ---------- */
  // A friendly emoji for each action row, read off its label (display only).
  var ACT_ICONS = [[/clock in|shift|work at/i, '💼'], [/sleep|nap|rest/i, '😴'], [/eat|food|suya|amala|bole|pepper ?soup|brunch|meal|buka|jollof/i, '🍲'], [/beach|jet ?ski|boat|yacht|swim/i, '🏖️'], [/club|rave|party|owambe|spray|concert|show|lounge|rooftop|shisha/i, '🪩'],
    [/skit|film|shoot/i, '🎬'], [/live|stream/i, '🔴'], [/gym|football|basket|tennis|box|run|sport|match|golf|polo|squash|tournament/i, '⚽'], [/church|mosque|pray|service/i, '🙏'], [/market|buy|shop|haggle/i, '🛍️'], [/bath|shower|wash|barb|salon|glam|hair|nails/i, '🫧'],
    [/study|class|course|read|lesson|exam|ielts/i, '📚'], [/watch|museum|park|gallery|shrine|sight|tour|visit|landmark|art/i, '📸'], [/help|cousin|hustle|hawk|sell|danfo|okada|keke|gig|labour/i, '🛠️'], [/friend|date|call|hang|gist|family|kid|wife|husband/i, '💬']];
  function actIcon(a) { if (a.minigame) return '🎮'; if (a.isWork) return '💼'; for (var i = 0; i < ACT_ICONS.length; i++) if (ACT_ICONS[i][0].test(a.label)) return ACT_ICONS[i][1]; return '✨'; }
  function actionRow(a) {
    var meta = ['<span>' + dur(a.mins) + '</span>'];
    if (a.price) meta.push('<span class="cost">' + money(a.price) + (a.gen ? ' incl. gen' : '') + '</span>');
    if (a.earnEst) meta.push('<span class="gain">~' + N(a.earnEst) + '</span>');
    if (a.xp) meta.push('<span>' + Object.keys(a.xp).map(function (k) { return '+' + D.SKILLS[k]; }).join(' ') + '</span>');
    if (a.whenLabel) meta.push('<span>' + esc(a.whenLabel) + '</span>');
    if (a.late) meta.push('<span class="cost">Late: 30% docked</span>');
    if (a.collapseRisk && !a.disabled) meta.push('<span class="cost">' + esc(a.collapseRisk) + '</span>');
    return '<div class="item act' + (a.isWork ? ' work' : '') + '"><span class="act-ic" aria-hidden="true">' + actIcon(a) + '</span><div><h3>' + esc(locText(a.label)) + '</h3><div class="meta">' + meta.join('') + '</div>' +
      (a.note ? '<div class="act-note">' + esc(a.note) + '</div>' : '') + (a.disabled ? '<div class="why">' + esc(locText(a.disabled)) + '</div>' : '') + '</div>' +
      (a.minigame ? '<button class="btn go" id="act-' + a.id + '" data-minigame="' + a.minigame + '"' + (a.disabled ? ' disabled' : '') + '>▶ Play</button></div>'
        : a.isWork && ui.shiftLive ? '<button class="btn" id="act-' + a.id + '" disabled>On shift</button></div>' // the live shift panel is running: no dead "Clock in"
        : '<button class="btn' + (a.isWork ? ' go' : '') + '" id="act-' + a.id + '" data-act="' + a.id + '"' + (a.disabled ? ' disabled' : '') + '>' + (a.isWork ? 'Clock in' : 'Do') + '</button></div>');
  }

  function adviceView() {
    var tips = L.advise(S);
    if (!tips.length) return '';
    return '<section class="advice" aria-label="Suggestions"><span class="label">Wetin I go do?</span>' + tips.map(function (t, i) {
      var a = t.act, btn = '';
      if (a && a.type === 'act') btn = '<button class="btn sm go" id="adv-' + i + '" data-act="' + a.id + '">Do it</button>';
      if (a && a.type === 'travel') btn = '<button class="btn sm go" id="adv-' + i + '" data-travel="' + a.dest + '" data-mode="' + a.mode + '">Go</button>';
      if (a && a.type === 'apply') btn = '<button class="btn sm go" id="adv-' + i + '" data-apply="' + a.id + '">Apply</button>';
      if (a && a.type === 'treat') btn = '<button class="btn sm go" id="adv-' + i + '" data-treat="1">Buy drugs</button>';
      if (a && a.type === 'lodge') btn = '<button class="btn sm go" id="adv-' + i + '" data-lodge="' + a.id + '">Book</button>';
      if (a && a.type === 'buyitem') btn = '<button class="btn sm go" id="adv-' + i + '" data-buyitem="' + esc(a.id) + '">Buy</button>';
      if (a && a.type === 'move') btn = '<button class="btn sm go" id="adv-' + i + '" data-move="' + a.id + '">Move</button>';
      if (a && a.type === 'tab') btn = '<button class="btn sm ghost" id="adv-' + i + '" data-tab="' + a.id + '">Open ' + esc(a.id) + '</button>';
      return '<div class="tip ' + t.kind + '"><p>' + esc(t.text) + '</p>' + btn + '</div>';
    }).join('') + '</section>';
  }

  // Net worth by week: one series, so no legend; the heading names it.
  function sparkline(points, idBase) {
    if (!points || points.length < 2) return '<p class="note">Your net worth chart starts after your second full week.</p>';
    var W = 320, H = 96, P = { l: 4, r: 8, t: 10, b: 18 };
    var vals = points.map(function (p) { return p.worth; });
    var lo = Math.min(0, Math.min.apply(null, vals)), hi = Math.max.apply(null, vals);
    if (hi === lo) hi = lo + 1;
    var x = function (i) { return P.l + i / (points.length - 1) * (W - P.l - P.r); };
    var y = function (v) { return P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b); };
    var line = points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.worth).toFixed(1); }).join('');
    var area = line + 'L' + x(points.length - 1).toFixed(1) + ',' + y(lo).toFixed(1) + 'L' + x(0).toFixed(1) + ',' + y(lo).toFixed(1) + 'Z';
    var last = points[points.length - 1];
    var hits = points.map(function (p, i) {
      var w = (W - P.l - P.r) / (points.length - 1);
      return '<rect x="' + (x(i) - w / 2).toFixed(1) + '" y="0" width="' + w.toFixed(1) + '" height="' + H + '" fill="transparent"><title>Week ' + p.w + ': ' + N(p.worth) + '</title></rect>';
    }).join('');
    return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-labelledby="' + idBase + '-t"><title id="' + idBase + '-t">Net worth by week, from ' + N(points[0].worth) + ' in week ' + points[0].w + ' to ' + N(last.worth) + ' in week ' + last.w + '</title>' +
      '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="var(--line)" stroke-width="1"/>' +
      '<path d="' + area + '" fill="var(--lagoon)" opacity=".14"/>' +
      '<path d="' + line + '" fill="none" stroke="var(--lagoon)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<circle cx="' + x(points.length - 1).toFixed(1) + '" cy="' + y(last.worth).toFixed(1) + '" r="4" fill="var(--lagoon)" stroke="var(--surface)" stroke-width="2"/>' +
      '<text x="' + P.l + '" y="' + (H - 4) + '" class="spark-l">Wk ' + points[0].w + '</text>' +
      '<text x="' + (W - P.r) + '" y="' + (H - 4) + '" text-anchor="end" class="spark-l">Wk ' + last.w + '</text>' +
      hits + '</svg>';
  }

  function catBars(obj, cls) {
    var keys = Object.keys(obj).sort(function (a, b) { return obj[b] - obj[a]; });
    if (!keys.length) return '<p class="note">Nothing this week.</p>';
    var max = obj[keys[0]];
    return '<div class="cats">' + keys.map(function (k) {
      return '<div class="cat"><span>' + esc(L.CATEGORY_NAMES[k] || k) + '</span><span class="cbar"><i class="' + cls + '" style="width:' + Math.max(2, Math.round(obj[k] / max * 100)) + '%"></i></span><span class="num">' + N(obj[k]) + '</span></div>';
    }).join('') + '</div>';
  }

  // Every shared message ends with the game's address, so a friend who gets it can find the game.
  var SITE_URL = 'https://lasgidiapp.pages.dev/';
  // Copy text for any Copy button. Some in-app browsers and frames refuse the clipboard: then try the older copy
  // command through a hidden box, and only call fail() if that does not work either.
  function copyText(text, ok, fail) {
    var legacy = function () {
      var prev = document.activeElement, ta = document.createElement('textarea'), done = false;
      ta.value = text; ta.setAttribute('readonly', ''); ta.setAttribute('aria-hidden', 'true'); ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      try { ta.select(); ta.setSelectionRange(0, text.length); done = !!(document.execCommand && document.execCommand('copy')); } catch (e) {}
      ta.remove(); try { if (prev && prev.focus) prev.focus(); } catch (e) {}
      (done ? ok : fail)();
    };
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(ok, legacy); return; } } catch (e) {}
    legacy();
  }
  function withLink(t) { return t + ' ' + SITE_URL; }
  function shareBlock() {
    var text = withLink(L.shareText(S)), enc = encodeURIComponent(text);
    return '<div class="share"><p class="sharetext" id="share-text">' + esc(text) + '</p><div class="inline">' +
      '<button class="btn sm" id="copy-share" data-copyshare="1">Copy</button>' + '<button class="btn sm go" id="life-card" data-lifecard="1">📸 Life card</button>' +
      '<a class="btn sm ghost" href="https://x.com/intent/post?text=' + enc + '" target="_blank" rel="noopener">Post on X</a>' +
      '<a class="btn sm ghost" href="https://wa.me/?text=' + enc + '" target="_blank" rel="noopener">WhatsApp</a></div></div>';
  }

  // A one-line nudge when a gem is hidden in the district you are in.
  function gemHere() {
    var g = gemsLeft().filter(function (x) { return x.district === S.loc; })[0];
    if (!g) return '';
    var pl = D.PLACES.filter(function (x) { return x.id === g.place; })[0];
    return '<div class="gem-here"><span>💎 A gem is hidden at <b>' + esc(pl.name) + '</b>.</span><button class="btn sm" id="gemh-' + g.n + '" data-gem="' + g.n + '">Pick it up · ' + N(L.nextGemPrize(S, gemToday())) + '</button></div>';
  }
  function streakCard() {
    if (!S || S.challenge) return '';
    var id = gemToday(), info = L.streakInfo(S, id);
    if (info.claimed) return '';
    var dots = ''; for (var i = 0; i < 7; i++) dots += '<i class="' + (i < info.slot ? 'on' : i === info.slot ? 'now' : '') + '"></i>';
    return '<div class="streak"><span class="st-ic">🔥</span><div class="st-t"><b>Day ' + info.n + ' streak</b><span class="st-dots" role="img" aria-label="Day ' + (info.slot + 1) + ' of 7">' + dots + '</span></div><button class="btn sm go" id="streak" data-streak="1">Claim ' + N(info.prize) + '</button></div>';
  }
  // December in Lagos: what is on, and what it costs.
  // Rules 32: Eko Detty Fest. A countdown from late November, then tonight's lineup, tomorrow's and the full programme.
  function festCard(where) {
    if (!(S.rules >= 32) || L.cityOf(S) !== 'lagos') return ''; var f = L.dettyFest(S); if (!f) return '';
    var t = f.tonight, nx = f.tomorrow, top = t || nx;
    var head = f.phase === 'soon' ? 'Starts in ' + f.daysTo + (f.daysTo === 1 ? ' day' : ' days') : 'Night ' + f.night + ' of ' + f.nights + (f.on ? ' <span class="pb-live">ON NOW</span>' : ' · tonight');
    return '<div class="fest-card"><div class="fc-lab">🎆 ' + esc(f.name.toUpperCase()) + ' · HARBOUR LIVE, LAGOS ISLAND</div><h3>' + head + '</h3>' +
      (top ? '<p class="fc-head">' + (t ? 'Tonight' : 'Night 1') + ': <b>' + esc(top.head) + '</b>' + (top.support.length ? ' with ' + esc(top.support.join(', ')) : '') + '</p><p class="fc-meta">' + esc(top.theme) + ' · gates ' + f.gates + ':00 · tickets from ' + N(f.from) + '</p>' : '') +
      (t && nx ? '<p class="fc-meta">Tomorrow: ' + esc(nx.head) + ' (' + esc(nx.theme) + ')</p>' : '') + (f.count ? '<p class="fc-meta">You have been to ' + f.count + (f.count === 1 ? ' night' : ' nights') + '.</p>' : '') + stallLine('detty', where) +
      '<div class="inline">' + (where !== 'venue' ? '<button class="btn sm" id="fest-go-' + where + '" data-venue="' + f.place + '">🎟️ Take me there</button>' : '') + '<button class="btn sm ghost" id="fest-prog-' + where + '" data-festprog="1" aria-expanded="' + !!ui.festProg + '">' + (ui.festProg ? 'Hide' : 'See') + ' the programme</button></div>' +
      (ui.festProg ? '<ol class="fc-prog">' + f.programme.map(function (r) { return '<li class="' + (f.night === r.n ? 'now' : f.night && r.n < f.night ? 'past' : '') + '"><span class="fc-n">' + r.n + '</span><span class="fc-t"><b>' + esc(r.head) + '</b><em>' + esc(r.theme) + '</em></span>' + (r.seen ? '<span class="fc-ok">✓</span>' : '') + '</li>'; }).join('') + '</ol>' : '') + '</div>';
  }
  // Rules 36: a stall line on a festival card: book it (on the island), or how to get one.
  function stallLine(key, where) {
    if (!(S.rules >= 36)) return '';
    var booked = S.stalls && Object.keys(S.stalls).some(function (k) { return k.indexOf(key + '-') === 0; });
    if (booked) return '<p class="fc-meta">🛒 Your food stall is booked for this festival.</p>';
    var a = availMemo().filter(function (x) { return x.id === 'stall_' + key; })[0];
    if (a) return '<div class="inline"><button class="btn sm" id="stall-' + key + '-' + where + '" data-act="' + a.id + '"' + (a.disabled ? ' disabled title="' + esc(locText(a.disabled)) + '"' : '') + '>🛒 Rent a food stall · ' + N(a.price) + '</button></div>' + (a.disabled ? '<p class="fc-meta">' + esc(locText(a.disabled)) + '</p>' : '');
    var food = (S.businesses || []).some(function (b) { return /^(buka|catering|smallchops)$/.test(b.id); });
    return '<p class="fc-meta">🛒 ' + (food ? 'Come to ' + esc((D.DISTRICTS[stallDistrict(key)] || {}).name || 'the festival') + ' to rent a stall for your food business.' : 'Own a buka, a small chops stand or a catering business to rent a stall here.') + '</p>';
  }
  // One list of available acts per game moment, shared by the festival cards in a render.
  var availCache = { k: null, v: null };
  function availMemo() { var k = S.t + '|' + S.loc + '|' + S.cash + '|' + S.bank + '|' + (S.replay ? S.replay.acts.length : '') + '|' + (S.pending ? S.pending.length : 0); if (availCache.k !== k + familyOn()) { availCache.k = k + familyOn(); availCache.v = L.availableActions(S).filter(familyAct); } return availCache.v; }
  function stallDistrict(key) { if (key === 'detty') return D.DETTY_FEST.district; var F = D.YEAR_FESTS.filter(function (x) { return x.id === key; })[0]; return F ? F.district : null; }
  // Rules 35: festivals through the year, one card each while counting down or on (only at the festival's place in a walk-in).
  function yearFestCards(where, placeId) {
    if (!(S.rules >= 35)) return '';
    return L.yearFests(S).filter(function (f) { return placeId ? f.place === placeId : L.districtCity(f.district) === L.cityOf(S); }).map(function (f) {
      var t = f.today, nx = f.tomorrow, top = t || nx, open = ui.yfProg === f.id, pl = placeById(f.place);
      var head = f.phase === 'soon' ? 'Starts in ' + f.daysTo + (f.daysTo === 1 ? ' day' : ' days') : 'Day ' + f.day + ' of ' + f.days + (f.on ? ' <span class="pb-live">ON NOW</span>' : ' · today');
      return '<div class="fest-card yf" style="--fc:' + esc(f.color) + '"><div class="fc-lab">' + f.icon + ' ' + esc(f.name.toUpperCase()) + ' · ' + esc((pl ? pl.name : '').toUpperCase()) + '</div><h3>' + head + '</h3>' +
        (f.phase === 'soon' ? '<p class="fc-meta">' + esc(f.blurb) + '</p>' : '') +
        (top ? '<p class="fc-head">' + (t ? 'Today' : 'Day 1') + ': <b>' + esc(top.theme) + '</b>. ' + esc(top.head) + (top.support.length ? ', with ' + esc(top.support.length < 2 ? top.support.join('') : top.support.slice(0, -1).join(', ') + ' and ' + top.support[top.support.length - 1]) : '') + '.</p><p class="fc-meta">' + String(f.from).padStart(2, '0') + ':00–' + String(f.to).padStart(2, '0') + ':00 · tickets from ' + N(f.price) + '</p>' : '') +
        (t && nx ? '<p class="fc-meta">Tomorrow: ' + esc(nx.theme) + '</p>' : '') + stallLine(f.id, where) +
        '<div class="inline">' + (where !== 'venue' ? '<button class="btn sm" id="yf-go-' + f.id + '-' + where + '" data-venue="' + esc(f.place) + '">🎟️ Take me there</button>' : '') + '<button class="btn sm ghost" id="yf-prog-' + f.id + '-' + where + '" data-yfprog="' + f.id + '" aria-expanded="' + open + '">' + (open ? 'Hide' : 'See') + ' the programme</button></div>' +
        (open ? '<ol class="fc-prog">' + f.programme.map(function (r) { return '<li class="' + (f.day === r.n ? 'now' : f.day && r.n < f.day ? 'past' : '') + '"><span class="fc-n">' + r.n + '</span><span class="fc-t"><b>' + esc(r.theme) + '</b><em>' + esc(r.head) + '</em></span>' + (r.seen ? '<span class="fc-ok">✓</span>' : '') + '</li>'; }).join('') + '</ol>' : '') + '</div>';
    }).join('');
  }
  function dettyCard() {
    if (!L.isDecember(S) || L.cityOf(S) !== 'lagos') return '';
    var wk = L.week(S) % 4, phase = ['the warm-up', 'the build-up', 'Christmas week', 'the New Year countdown'][wk], live = [];
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) { if (L.districtCity(d) !== 'lagos') return; D.PLACE_ACTIONS[d].forEach(function (a) { if (a.dec && L.inWindow(S, a.when)) live.push({ a: a, d: d }); }); });
    var newRules = S.rules >= 14;
    return '<div class="section detty"><h3>🎉 Detty December · ' + phase + '</h3><p class="note">IJGBs are home, the city never sleeps and everything costs more: prices +15%' + (newRules ? ', hotels and short-lets +60%, heavier traffic, gigs pay 20% more' : '') + '.' + (S.stats.decEvents ? ' You have been to ' + S.stats.decEvents + ' December event' + (S.stats.decEvents === 1 ? '' : 's') + ' this season.' : '') + '</p>' +
      (live.length ? '<div class="label">On right now</div><ul class="note detty-live">' + live.slice(0, 5).map(function (r) { return '<li>' + esc(r.a.label) + ' · ' + esc(D.DISTRICTS[r.d].name) + (r.a.cost ? ' · ' + N(L.price(S, r.a.cost)) : ' · free') + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="inline"><button class="btn sm" id="detty-whatson" data-tab="phone" data-app="events">🎟️ What\'s on this December</button></div></div>';
  }
  function sickCard() {
    var k = L.sickInfo(S);
    if (!k) return '';
    return '<div class="section sick-card"><h3>🦟 Malaria · day ' + (k.days + 1) + '</h3><p class="note">' + (k.drugs ? 'You are on antimalarials. Rest: the fever should break soon.' : k.worse ? 'It is getting worse. Your energy is draining fast and you could collapse.' : 'Fever and chills drain your energy and your work suffers.') + ' A mosquito net, a running fan or AC keeps them off at night.</p>' +
      (k.drugs ? '' : '<div class="inline"><button class="btn go" id="treat" data-treat="1"' + (k.why ? ' disabled' : '') + '>💊 Buy antimalarials · ' + N(k.cost) + '</button></div>' + (k.why ? '<p class="why">' + esc(k.why) + '.</p>' : '')) + '</div>';
  }
  // Away from your home district: somewhere to sleep, paid by the night.
  function lodgingView() {
    var opts = L.lodgingOptions(S), hd = L.homeDef(S);
    var note = '<p class="note">Home is ' + esc(hd.name) + ' in ' + esc(D.DISTRICTS[hd.district].name) + (L.districtCity(hd.district) !== L.cityOf(S) ? ', ' + esc(D.CITIES[L.districtCity(hd.district)].name) : '') + '. Sleep, cook and bathe there' + (opts.length ? ', or pay for a night here.' : '.') + '</p>';
    if (!opts.length) return '<div class="section">' + note + '</div>';
    return '<div class="section"><h3>🛏️ Somewhere to sleep</h3>' + note + '<div class="list">' + opts.map(function (o) {
      var L2 = D.LODGING[o.id];
      return '<div class="item"><div><h3>' + o.icon + ' ' + esc(o.name) + '</h3><div class="meta"><span class="cost num">' + N(o.price) + ' a night</span><span>till 06:30</span>' + (L2.gen ? '<span>generator</span>' : '<span>NEPA light only</span>') + (L2.fx && L2.fx.hunger ? '<span>breakfast</span>' : '') + '</div>' + (o.disabled ? '<div class="why">' + esc(o.disabled) + '</div>' : '') + '</div>' +
        '<button class="btn sm" id="lodge-' + o.id + '" data-lodge="' + o.id + '"' + (o.disabled ? ' disabled' : '') + '>Sleep here</button></div>';
    }).join('') + '</div></div>';
  }
  // Rules 21: today's three goals, with a small capped reward for all three.
  function goalsCard() {
    var g = L.dailyGoals ? L.dailyGoals(S) : null; if (!g) return '';
    return '<div class="list"><div class="item"><div><h3>🎯 Today\u2019s goals' + (g.streak > 1 ? ' · 🔥 ' + g.streak + '-day streak' : '') + '</h3><div class="meta"><span>' + (g.done ? '<span class="gain">Done: ' + N(g.reward) + ' paid</span>' : 'All three pay ' + N(g.reward)) + '</span></div></div></div>' +
      g.list.map(function (x) { var ok = x.have >= x.need; return '<div class="item"><div><h3>' + (ok ? '✅ ' : x.icon + ' ') + esc(locText(x.label)) + '</h3><div class="meta"><span>' + x.have + ' / ' + x.need + '</span></div></div></div>'; }).join('') + '</div>';
  }
  function doView() {
    var acts = L.availableActions(S);
    var home = acts.filter(function (a) { return a.atHome; });
    var place = acts.filter(function (a) { return !a.atHome; });
    var d = D.DISTRICTS[S.loc];
    var html = '<div class="panel-h"><h2>In ' + esc(d.name) + '</h2><span class="muted">Sorted: open now first</span></div><div class="panel-b">' + keepCard() + tourCard() + adviceView() + serviceCard() + newsCard() + streakCard() + rdecCard() + chapterCard() + qnCard() + twistCard() + partyInvites() + visitView() + gemHere() + giftInbox(); // the advisor right under the guide, which says it is at the top
    var sortOpen = function (a, b) { return (a.disabled ? 1 : 0) - (b.disabled ? 1 : 0); };
    html += sickCard() + festCard('home') + yearFestCards('home') + dettyCard() + goalsCard();
    html += groupedActs(place, 'do');
    html += fishingCard() + peopleHere() + gemCard();
    if (home.length) html += '<div class="section"><h3>At home · ' + esc(L.homeDef(S).name) + '</h3><div class="list">' + home.sort(sortOpen).map(actionRow).join('') + '</div></div>';
    else html += lodgingView();
    html += '<div class="section"><div class="inline"><button class="btn ghost" id="wait-1" data-wait="60">Wait 1 hour</button><span class="note">Pantry: ' + S.pantry + ' meals at home</span></div></div>';
    return html + '</div>';
  }

  // Building on your Ikorodu plot: stage by stage, with the omo-onile first.
  function buildView() {
    var b = L.buildInfo(S);
    if (!b.hasPlot && !b.built && !b.done) return '<p class="note">Buy the plot of land in Ikorodu and you can build your own house on it, stage by stage.</p>';
    var steps = b.stages.map(function (st, i) {
      var state = i < b.done || b.built ? 'done' : i === b.done && b.working ? 'now' : '';
      return '<li class="bd-' + (state || 'todo') + '"><span>' + st.icon + '</span> ' + esc(st.name) + (state === 'now' ? ' · ' + b.readyIn + ' day' + (b.readyIn === 1 ? '' : 's') + ' to go' : state === 'done' ? ' ✓' : ' · ' + N(L.price(S, st.cost))) + '</li>';
    }).join('');
    var html = '<div class="build"><h4>🏗️ ' + (b.built ? 'Your house in Ikorodu is finished' : 'Build on your Ikorodu plot') + '</h4><ol class="bd-steps">' + steps + '</ol>';
    if (b.built) html += S.home === 'built_own' ? '<p class="note">You live here: no rent, ever.</p>' : '<p class="note">Tenants pay you ' + N(L.price(S, D.PROPERTIES.built_house.weekly)) + ' a week while you live elsewhere. Move in from the homes list.</p>';
    else if (b.working) html += '<p class="note">Work is going on at the site. The next stage can start when this one is done.</p>';
    else html += '<div class="inline"><button class="btn sm' + (b.why ? '' : ' go') + '" id="build-next" data-build="1"' + (b.why ? ' disabled' : '') + '>Start ' + esc(b.next.name.toLowerCase()) + ' · ' + N(b.cost) + '</button>' +
      (b.why && /Visit the site/.test(b.why) ? '<button class="btn sm ghost" id="build-go" data-tripto="ikorodu" data-tab="map">Go to Ikorodu</button>' : '') + '</div>' +
      (b.levy ? '<p class="note">Includes the omo-onile "development levy" (' + N(b.levy) + ') before the foundation.</p>' : '') + (b.why ? '<p class="why">' + esc(b.why) + '.</p>' : '');
    return html + '</div>';
  }

  /* ---------- Work tab ---------- */
  // The interview panel: three questions from the engine, answered with radio buttons.
  function interviewView() {
    var cid = ui.interview; if (!cid) return '';
    var c = D.CAREERS[cid], qs = L.interviewQuestions(S, cid), why = L.interviewBlock(S, cid);
    return '<div class="section interview"><h3>🎤 Interview · ' + esc(c.titles[0]) + ', ' + esc(c.name) + '</h3><p class="note">Answer three questions. Two right gets you the job' + (L.skillLevel(S, 'charisma') >= 4 ? ' (your Charisma means one will do)' : '') + '. Fail and they will "get back to you" in 3 days.</p>' +
      qs.map(function (q, i) {
        return '<fieldset class="iv-q"><legend>' + (i + 1) + '. ' + esc(q.q) + '</legend>' + q.opts.map(function (o, k) {
          return '<label class="iv-opt"><input type="radio" name="iv-' + i + '" value="' + k + '" id="iv-' + i + '-' + k + '"> ' + esc(o) + '</label>';
        }).join('') + '</fieldset>';
      }).join('') +
      '<div class="inline"><button class="btn go" id="iv-submit" data-ivsubmit="' + cid + '"' + (why ? ' disabled' : '') + '>Submit answers</button><button class="btn ghost" id="iv-cancel" data-interview="">Not now</button></div>' + (why ? '<p class="why">' + esc(why) + '.</p>' : '') + '</div>';
  }
  // Rules 44: the promotion exam for the top two ranks.
  function promoView() {
    if (!S.job || !S.job.exam || !L.promoQuestions) return '';
    var c = D.CAREERS[S.job.id], qs = L.promoQuestions(S), why = L.promoBlock(S);
    return '<div class="section interview promo"><h3>📋 Promotion exam · ' + esc(c.titles[S.job.exam.lvl]) + '</h3><p class="note">You have earned a shot at ' + esc(c.titles[S.job.exam.lvl]) + ' at ' + esc(c.name) + '. Answer three questions about the work; two right and you are promoted. Miss it and you can resit in 3 days.</p>' +
      qs.map(function (q, i) { return '<fieldset class="iv-q"><legend>' + (i + 1) + '. ' + esc(q.q) + '</legend>' + q.opts.map(function (o, k) { return '<label class="iv-opt"><input type="radio" name="px-' + i + '" value="' + k + '" id="px-' + i + '-' + k + '"> ' + esc(o) + '</label>'; }).join('') + '</fieldset>'; }).join('') +
      '<div class="inline"><button class="btn go" id="px-submit" data-pxsubmit="1"' + (why ? ' disabled' : '') + '>Submit answers</button></div>' + (why ? '<p class="why">' + esc(why) + '.</p>' : '') + '</div>';
  }
  // The job board: every career in your city as a card, with what the first shift pays and when you can start.
  var SKILL_ICON = { tech: '💻', charisma: '🏦', music: '🎤', fitness: '🏋️', cooking: '🍳', craft: '🔧', hustle: '🛒' };
  function jobsBoard() {
    var here = L.cityOf(S), mult = S.rules >= 46 ? 2.55 : S.rules >= 41 ? 1.5 : 1, today = L.dow(S);
    var ids = Object.keys(D.CAREERS).filter(function (k) { var c = D.CAREERS[k]; return !(c.rules > S.rules) && L.districtCity(c.district) === here && !(S.job && S.job.id === k); });
    if (!ids.length) return '';
    return '<div class="section jb"><h3>💼 Jobs in ' + esc(D.CITIES[here].name) + '</h3>' + ids.map(function (k) {
      var c = D.CAREERS[k], e = L.jobEligibility(S, k), pay = Math.round(c.pay[0] * S.econ.wage * mult / 50) * 50, hrs = (c.end - c.start + 24) % 24 || 24;
      var next = c.days.indexOf(today) >= 0 && L.hour(S) < c.end ? 'today' : (function () { for (var i = 1; i <= 7; i++) if (c.days.indexOf((today + i) % 7) >= 0) return D.DAYS[(today + i) % 7]; return 'soon'; })();
      return '<div class="jb-card"><div class="jb-top"><span class="jb-ic">' + (SKILL_ICON[c.skill] || '💼') + '</span><div><b>' + esc(c.name) + '</b><small>Starts as ' + esc(c.titles[0]) + '</small></div><div class="jb-pay"><b>' + N(pay) + '</b><small>per shift</small></div></div>' +
        '<p>' + esc(D.DISTRICTS[c.district].name) + ' · ' + esc(D.SKILLS[c.skill]) + ' gets you promoted, up to ' + esc(c.titles[c.titles.length - 1]) + '.' + (c.degree ? ' Needs a degree.' : '') + '</p>' +
        '<div class="jb-meta"><span>🕘 ' + pad(c.start) + ':00–' + pad(c.end % 24) + ':00 (' + hrs + 'h)</span><span>' + c.days.length + ' days a week</span></div>' +
        '<button type="button" class="btn go jb-apply" data-apply="' + k + '"' + (e.ok ? '' : ' disabled') + '>' + (e.ok ? 'Apply — start ' + next : 'Not yet') + '</button>' + (e.ok ? '' : '<p class="why">' + esc(e.reason) + '</p>') + '</div>';
    }).join('') + '</div>';
  }
  function workView() {
    var html = '<div class="panel-h"><h2>Work</h2><span class="muted">Shifts pay daily. Three no-shows and you are sacked.</span></div><div class="panel-b">' + promoView() + interviewView() + (S.job ? '' : jobsBoard()) +
      '<details class="section cv-wrap"><summary id="cv-work">📄 Your CV goes with every application</summary>' + cvHtml(L.cv(S)) + '</details>';
    if (S.job) {
      var c = D.CAREERS[S.job.id], need = L.promotionNeeds(S);
      var skillLvl = L.skillLevel(S, c.skill);
      var avg = S.job.shifts ? S.job.perfSum / S.job.shifts : 0;
      var wp = D.PLACES.filter(function (p) { return p.id === CAREER_PLACE[S.job.id] || p.hr === S.job.id; })[0];
      html += '<div class="section" style="padding-top:0"><h3>' + esc(c.titles[S.job.level]) + ' · ' + esc(c.name) + '</h3>' + (wp ? '<p><button type="button" class="btn sm" id="work-venue" data-venue="' + wp.id + '">🚪 See your workplace: ' + esc(wp.name) + '</button></p>' : '') +
        '<dl class="kv"><dt>Where</dt><dd>' + esc(D.DISTRICTS[c.district].name) + '</dd><dt>Shift</dt><dd class="num">' + pad(c.start) + ':00–' + pad(c.end) + ':00 · ' + c.days.map(function (d) { return D.DAYS[d]; }).join(' ') + '</dd>' +
        '<dt>Pay per shift</dt><dd class="num">' + N(Math.round(c.pay[S.job.level] * S.econ.wage / 50) * 50) + '</dd>' +
        '<dt>Strikes</dt><dd class="num">' + S.job.missed + ' / 3</dd>' +
        '<dt>Today\'s form</dt><dd class="num">' + Math.round(L.performance(S) * 100) + '%</dd></dl>';
      if (need) {
        html += '<p class="note">Next: ' + esc(c.titles[S.job.level + 1]) + '. Needs ' + nOf(need.shifts, 'shifts') + ' (' + S.job.shifts + ' done), ' + esc(need.skillName) + ' ' + need.skill + ' (you: ' + skillLvl + '), average form 55% (you: ' + Math.round(avg * 100) + '%).</p>' +
          '<div class="progress"><i style="width:' + Math.min(100, Math.round(S.job.shifts / need.shifts * 100)) + '%"></i></div>';
      } else html += '<p class="note">You are at the top of this ladder.</p>';
      html += '<div class="inline"><button class="btn ghost sm" id="quit-job" data-quit="1">Resign</button></div></div>';
    } else {
      html += '<p class="note">You have no job. Apply in person at the district where the job is.</p>';
    }
    html += '<div class="section"><h3>Careers</h3><div class="list">' + Object.keys(D.CAREERS).filter(function (cid) { var c = D.CAREERS[cid]; return !(c.rules && !(S.rules >= c.rules)) && !(S.rules >= 42 && L.visitBar(S, c.district)); }).map(function (cid) {
      var c = D.CAREERS[cid], e = L.jobEligibility(S, cid), mine = S.job && S.job.id === cid;
      return '<div class="item"><div>' + sponsorTag(cid) + '<h3>' + esc(c.titles[0]) + ' → ' + esc(c.titles[4]) + '</h3><div class="meta"><span>' + esc(c.name) + '</span><span>' + esc(D.DISTRICTS[c.district].name) + '</span><span class="num">' + pad(c.start) + '–' + pad(c.end) + '</span><span class="gain">' + N(c.pay[0]) + '–' + N(c.pay[4]) + '/shift</span><span>' + esc(D.SKILLS[c.skill]) + '</span></div>' +
        (!e.ok && !mine ? '<div class="why">' + esc(e.reason) + '</div>' : '') + (e.connect ? '<div class="meta gain">' + esc(D.NPCS[e.connect].name) + ' is your connect here</div>' : '') + '</div>' +
        (e.ok && !mine && L.needsInterview(S, cid) ? '<button class="btn sm" id="apply-' + cid + '" data-interview="' + cid + '">🎤 Interview</button></div>'
          : '<button class="btn sm" id="apply-' + cid + '" data-apply="' + cid + '"' + (e.ok ? '' : ' disabled') + '>' + (mine ? 'Current' : 'Apply') + '</button></div>');
    }).join('') + '</div></div>' + sponsorForm();
    return html + '</div>';
  }
  // Pictures: AI-generated illustrations in img/, keyed like 'place:shrine'.
  // Falls back to the given HTML (usually the emoji) when there is none.
  function pic(key, alt, fallback, cls) {
    var src = (window.LASGIDI_IMAGES || {})[key];
    if (!src) return fallback || '';
    return '<img class="pic ' + (cls || '') + '" src="' + esc(src) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async" width="640" height="400">';
  }
  function pad(n) { return String(n).padStart(2, '0'); }

  /* ---------- bank: wallet, savings and treasury bills ---------- */
  function bankView() {
    var tab = ui.bankTab || 'save', held = L.bondsHeld(S), d = L.day(S);
    var html = '<div class="section" style="padding-top:0"><div class="wallet-card"><div class="wc-l">Wallet</div><div class="wc-big num">' + N(S.cash) + '</div>' +
      '<div class="wc-s">Net worth ' + N(L.netWorth(S)) + ' · Cash in hand pays for everything first, then your savings by transfer.</div></div>' +
      '<div class="bank-card"><div class="bk-top"><span class="bk-logo">🐚</span><div><div class="bk-name">EKO RESERVE BANK</div><div class="bk-rate">Savings ' + (L.savingsRate(S) * 100).toFixed(1) + '% a week · Treasury bills ' + +(L.billRate(S) * 100).toFixed(1) + '% in ' + L.BOND_DAYS + ' days</div>' + (S.econ.cbn ? '<div class="bk-rate">CBN governor: ' + D.CBN[S.econ.cbn].icon + ' ' + esc(D.CBN[S.econ.cbn].name) + ' · ' + S.econ.cbnWeeks + ' week' + (S.econ.cbnWeeks === 1 ? '' : 's') + ' left</div>' : '') + '</div></div>' +
      '<div class="bk-pills"><div class="bk-pill"><span>Savings</span><b class="num">' + N(S.bank) + '</b></div><div class="bk-pill"><span>In bills</span><b class="num">' + N(held) + '</b></div></div></div>' +
      '<div class="bank-body"><div class="seg"><button type="button" class="seg-b' + (tab === 'save' ? ' sel' : '') + '" id="bt-save" data-banktab="save">💰 Savings</button><button type="button" class="seg-b' + (tab === 'bill' ? ' sel' : '') + '" id="bt-bill" data-banktab="bill">📜 Treasury bills</button></div>' +
      '<label class="label" for="amt">Amount (₦)</label><input id="amt" class="amt-big" inputmode="numeric" placeholder="₦ 0">' +
      '<div class="pg-chips" style="padding:0">' + [10000, 100000, 1000000, 10000000].map(function (v) { return '<button type="button" class="pg-chip" id="amt-' + v + '" data-bondamt="' + v + '">' + N(v) + '</button>'; }).join('') + '</div>';
    if (tab === 'save') {
      html += '<div class="inline"><button class="btn sm" id="dep" data-bank="dep">Deposit to savings</button><button class="btn sm ghost" id="wd" data-topup="1">💳 Top up wallet</button></div>' +
        '<p class="note">Savings earn ' + (L.savingsRate(S) * 100).toFixed(1) + '% every Monday. Prices rise faster than that, so idle cash loses value. Top up moves savings into your wallet.</p>';
    } else {
      html += '<div class="inline"><button class="btn sm" id="buybond" data-buybond="1">Buy a ' + L.BOND_DAYS + '-day bill</button></div>' +
        '<p class="note">Paid from savings, minimum ' + N(10000) + '. It is locked until it matures, then comes back to savings with ' + +(L.billRate(S) * 100).toFixed(1) + '%. The rate is fixed when you buy.</p>';
      if (S.bonds.length) html += '<div class="list">' + S.bonds.map(function (b, i) {
        var left = b.due - d;
        return '<div class="item"><div><h3>📜 ' + N(b.amt) + '</h3><div class="meta"><span class="gain num">+' + N(L.bondReturn(b.amt, b.rate)) + '</span><span>Matures ' + (left <= 1 ? 'tomorrow' : 'in ' + left + ' days') + '</span></div></div></div>';
      }).join('') + '</div>';
    }
    return html + '</div></div>';
  }

  /* ---------- businesses you build ---------- */
  function businessesView() {
    var html = '<div class="section"><h3>Your businesses</h3><p class="note">Build on a site in any district. Each one pays out daily at 18:00 after running costs. Upgrade it twice to grow it. Without a manager, visit at least weekly, or the staff will steal from you.</p>';
    if (S.businesses.length) html += '<div class="list">' + S.businesses.map(function (b, i) {
      var g = D.BUSINESS_GROWTH[b.id], idle = L.day(S) - b.visit, up = L.upgradeCost(S, b);
      var stars = b.level ? '★★★'.slice(0, b.level) + '☆☆☆'.slice(0, 3 - b.level) : '';
      var meta = [];
      meta.push(b.site ? esc(D.DISTRICTS[b.site].name) : 'No site');
      meta.push('<span class="gain num">~' + N(L.businessEstimate(S, b)) + '/day</span>');
      if (b.site) meta.push('Shop rent ' + N(L.price(S, D.BUSINESS_SITES[b.site].rent * (b.level || 1))) + '/wk');
      if (b.manager) meta.push('Manager ' + N(L.managerPay(S, b)) + '/wk');
      else meta.push('Last visit ' + (idle ? nOf(idle, 'days') + ' ago' : 'today') + (idle > 7 ? ' <span class="cost">· staff are stealing</span>' : ''));
      var btns = '';
      if (b.site && own(D.DISTRICTS, b.site)) btns += '<button class="btn sm ghost" id="wib-' + i + '" data-venue="myshop_' + i + '">🚪 Walk in</button>';
      if (b.level && b.level < 3) btns += '<button class="btn sm" id="upb-' + i + '" data-upb="' + i + '"' + (S.cash + S.bank >= up ? '' : ' disabled') + '>Upgrade ' + N(up) + '</button>';
      if (b.level) btns += b.manager ? '<button class="btn sm ghost" id="fmb-' + i + '" data-fmb="' + i + '">Let manager go</button>' : '<button class="btn sm ghost" id="hmb-' + i + '" data-hmb="' + i + '">Hire manager</button>';
      btns += '<button class="link-btn" id="sell-' + i + '" data-sellb="' + i + '">Sell (60%)</button>';
      return '<div class="item biz">' + pic('biz:' + b.id, L.businessName(b), '<div class="dl-ic">' + (g ? g.icon : '🏪') + '</div>', 'dl-pic') + '<div><h3>' + esc(L.businessName(b)) + (stars ? ' <span class="biz-stars">' + stars + '</span>' : '') + '</h3><div class="meta">' + meta.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div><div class="inline biz-btns">' + btns + '</div></div></div>';
    }).join('') + '</div>' + (S.businesses.some(function (b) { return !b.manager; }) ? '<div class="inline"><button class="btn sm" id="visit" data-visit="1">Check on businesses (2h)</button></div>' : '');
    var hereSites = Object.keys(D.BUSINESS_SITES).filter(function (k) { var R = D.BUSINESS_SITES[k].rules; return (!R || S.rules >= R) && L.districtCity(k) === L.cityOf(S); });
    var site = ui.bizSite && hereSites.indexOf(ui.bizSite) >= 0 ? ui.bizSite : D.BUSINESS_SITES[S.loc] && hereSites.indexOf(S.loc) >= 0 ? S.loc : hereSites[0] || 'surulere', sd = D.BUSINESS_SITES[site];
    html += '<details' + (S.businesses.length && !ui.bizOpen ? '' : ' open') + '><summary>Build a business</summary>' +
      '<div class="inline"><label class="label" for="biz-site">Site</label><select id="biz-site">' + Object.keys(D.BUSINESS_SITES).filter(function (k) { var R = D.BUSINESS_SITES[k].rules; return (!R || S.rules >= R) && L.districtCity(k) === L.cityOf(S); }).map(function (k) {
        var ct = L.districtCity(k), lic = D.BIZ_LICENCES && D.BIZ_LICENCES[ct], need = lic && !(S.bizLicence && S.bizLicence[ct]);
        return '<option value="' + k + '"' + (k === site ? ' selected' : '') + '>' + esc(D.DISTRICTS[k].name) + (ct !== 'lagos' ? ', ' + esc(D.CITIES[ct].name) : '') + ' · ×' + D.BUSINESS_SITES[k].mult.toFixed(2) + ' · rent ' + N(L.price(S, D.BUSINESS_SITES[k].rent)) + '/wk' + (need ? ' · needs ' + esc(lic.name) : '') + '</option>';
      }).join('') + '</select></div>' + (S.rules >= 41 ? '<p class="note">London and Dubai: get a UK business visa at Canary Wharf (' + N(L.price(S, D.BIZ_LICENCES.ldn.fee)) + ') or a Dubai trade licence in Downtown Dubai (' + N(L.price(S, D.BIZ_LICENCES.dxb.fee)) + '), then build there. Income in this life pays 1.5×.</p>' : '') + ['high', 'mid', 'low'].map(function (tier) {
        var keys = Object.keys(D.BUSINESSES).filter(function (k) { return D.BUSINESSES[k].tier === tier && (!D.BUSINESSES[k].minRules || S.rules >= D.BUSINESSES[k].minRules); });
        return '<h4 class="dl-group">' + esc(D.BUSINESS_TIERS[tier]) + '</h4><div class="list">' + keys.map(function (k) {
        var bz = D.BUSINESSES[k], p = L.price(S, bz.price), g = D.BUSINESS_GROWTH[k];
        return '<div class="item biz">' + pic('biz:' + k, bz.name, '<div class="dl-ic">' + g.icon + '</div>', 'dl-pic') + '<div><h3>' + esc(bz.name) + '</h3><div class="meta"><span class="cost num">' + N(p) + '</span><span class="gain num">~' + N(Math.round(bz.daily * S.econ.infl * sd.mult / 50) * 50) + '/day here</span><span>Grows into ' + esc(g.names[2]) + '</span>' + (bz.power ? '<span>Needs light</span>' : '') + (bz.weekend ? '<span>Busy Fri–Sun</span>' : '') + (bz.december ? '<span>Booms in December (×' + bz.december + ')</span>' : '') + (bz.weekdays ? '<span>Term days only</span>' : '') + (bz.risky ? '<span class="cost">Risky: dues and losses</span>' : '') + '</div></div>' +
          '<button class="btn sm" id="buyb-' + k + '" data-buyb="' + k + '"' + (S.cash + S.bank >= p && S.businesses.length < 12 ? '' : ' disabled') + '>Build</button></div>';
      }).join('') + '</div>';
      }).join('') + '<p class="note">The jump from small to big is capital, location (the Island pays most) and scale. Detty December lifts anything that touches hospitality, events, transport and luxury.</p></details></div>';
    return html;
  }

  /* ---------- Money tab ---------- */
  function moneyView() {
    var h = L.homeDef(S);
    var inf = S.econ.infl;
    var html = '<div class="panel-h"><h2>Money</h2><span class="muted">Net worth <b class="num">' + N(L.netWorth(S)) + '</b></span></div><div class="panel-b">' +
      '<p class="price-level" title="How much prices have risen since your life began">🏷️ Prices <b>×' + inf.toFixed(2) + '</b> · ' + (inf <= 1.005 ? 'same as when you started' : 'up ' + Math.round((inf - 1) * 100) + '% since you started') + (L.isDecember(S) ? ' · Detty December +15%' : '') + '</p>';

    html += bankView();

    html += '<div class="section"><h3>Rent · ' + esc(h.name) + '</h3><dl class="kv"><dt>Weekly rent</dt><dd class="num">' + N(S.rentRate) + '</dd><dt>Due</dt><dd>Saturdays 12:00</dd><dt>Arrears</dt><dd class="num ' + (S.arrears ? 'cost' : '') + '">' + N(S.arrears) + (S.rentLate ? ' · strike ' + S.rentLate + '/3' : '') + '</dd><dt>Light</dt><dd>' + Math.round(h.power * 100) + '% of the time</dd></dl>' +
      (S.arrears ? '<div class="inline"><button class="btn sm" id="pay-arrears" data-arrears="1">Pay arrears</button></div>' : '') +
      '<details><summary>Move house in ' + esc(D.CITIES[L.cityOf(S)].name) + ' (4 weeks upfront + 10% agent fee)</summary><p class="note">Homes where you are now. To rent in another city, travel there first.</p><div class="list">' + marketHomes().filter(function (k) { return L.districtCity(D.HOMES[k].district) === L.cityOf(S); }).map(function (k) {
        var hm = D.HOMES[k], c = L.moveInCost(S, k);
        return '<div class="item"><div><h3>' + esc(hm.name) + '</h3><div class="meta"><span class="num">' + N(c.rent) + '/week</span><span>Light ' + Math.round(hm.power * 100) + '%</span><span class="cost num">Move-in ' + N(c.total) + '</span></div></div>' +
          '<button class="btn sm" id="move-' + k + '" data-move="' + k + '"' + (k === S.home ? ' disabled' : '') + '>' + (k === S.home ? 'Home' : 'Move') + '</button></div>';
      }).join('') + '</div></details></div>';

    html += '<div class="section"><h3>Ajo (esusu)</h3>';
    if (S.ajo) html += '<p class="note">' + N(S.ajo.contrib) + ' a week with 5 others. Round ' + S.ajo.round + ' of 6. Your collection week: ' + S.ajo.slot + (S.ajo.received ? ' (collected)' : '') + '. Paid in: ' + N(S.ajo.paid) + '.</p>';
    else html += '<p class="note">Six people pay in every week; each week one person collects the pot, minus one share for the collector. Forced savings, with some trust risk.</p><div class="inline">' +
      L.AJO_SIZES.map(function (v) { return '<button class="btn sm ghost" id="ajo-' + v + '" data-ajo="' + v + '">' + N(v) + '/wk</button>'; }).join('') + '</div>';
    html += ajoCircleView() + '</div>';

    html += '<div class="section"><h3>Loans</h3>' + (S.loans.length ? '<div class="list">' + S.loans.map(function (l, i) {
      return '<div class="item"><div><h3>' + esc(l.name) + '</h3><div class="meta"><span class="cost num">Owe ' + N(l.bal) + '</span>' + (l.rate ? '<span>' + +(l.rate * 100).toFixed(1) + '%/week</span>' : '') + '<span>' + (l.weeksLeft > 0 ? l.weeksLeft + (l.weeksLeft === 1 ? ' week left' : ' weeks left') : 'Overdue') + '</span></div></div>' +
        '<button class="btn sm" id="repay-' + i + '" data-repay="' + i + '">Repay all</button></div>';
    }).join('') + '</div>' : '<p class="note">No debts.</p>') +
      '<div class="list">' + Object.keys(L.LOANS).map(function (k) {
        var lo = L.LOANS[k], max = L.loanLimit(S, k);
        return '<div class="item"><div><h3>' + esc(lo.name) + '</h3><div class="meta"><span>' + +(L.loanRate(S, k) * 100).toFixed(1) + '% a week</span><span>' + lo.weeks + ' weeks</span><span>' + (max ? 'Up to ' + N(max) : (k === 'coop' ? 'Needs a job and 10 shifts' : '')) + '</span>' +
          (k === 'app' ? '<span class="cost">Shames you to your contacts if late</span>' : '') + '</div></div>' +
          '<button class="btn sm ghost" id="loan-' + k + '" data-loan="' + k + '"' + (max ? '' : ' disabled') + '>Borrow amount</button></div>';
      }).join('') + '</div><p class="note">"Borrow amount" uses the figure in the Amount box above.</p></div>';

    html += businessesView();

    html += '<div class="section"><h3>Property and car</h3>' + (S.properties.length ? '<ul class="note">' + S.properties.map(function (p) { return '<li>' + esc(D.PROPERTIES[p.id].name) + ' · worth ' + N(p.value) + '</li>'; }).join('') + '</ul>' : '') +
      (L.cityOf(S) !== 'lagos' ? '<p class="note">Land and houses for sale are in Lagos. Buy them when you are back in Lagos.</p>' : '') + (L.cityOf(S) === 'lagos' ? buildView() : '') + '<div class="list">' + Object.keys(D.PROPERTIES).filter(function (k) { return L.cityOf(S) === 'lagos' && !D.PROPERTIES[k].hidden && !D.PROPERTIES[k].hydepark && !D.PROPERTIES[k].hpZone; }).map(function (k) {
        var p = D.PROPERTIES[k], pr = L.price(S, p.price);
        return '<div class="item"><div><h3>' + esc(p.name) + '</h3><div class="meta"><span class="cost num">' + N(pr) + '</span>' + (p.weekly ? '<span class="gain num">' + N(p.weekly) + '/week from tenants</span>' : '<span>Appreciates ~1.2%/week</span>') + '</div></div>' +
          '<button class="btn sm" id="buyp-' + k + '" data-buyp="' + k + '"' + (S.cash + S.bank >= pr ? '' : ' disabled') + '>Buy</button></div>';
      }).join('') +
      '<div class="item"><div><h3>🏡 Lekki Hyde Park</h3><div class="meta"><span>Five zones by the lagoon, from ' + N(L.price(S, D.PROPERTIES.hp_plot_low.price)) + ' plots to a private islet</span></div></div><button class="btn sm" id="to-hp" data-place="lekki_hyde_park" data-tab="map">See the estate</button></div>' +
      '<div class="item"><div><h3>Cars, boats, helicopters and jets</h3><div class="meta"><span>' + (S.car ? esc(D.CAR.name) + ' owned · ' : '') + 'Your garage and hangar are on the Home tab</span></div></div><button class="btn sm" id="to-garage" data-tab="home">Open garage</button></div></div></div>';

    html += '<div class="section"><h3>Statement</h3><p class="note">Every naira in or out is a sealed line. Edited saves show up as tampered.</p><div class="stmt-wrap"><table class="stmt"><tbody>' +
      S.ledger.slice(0, 25).map(function (l) {
        return '<tr><td class="num muted">' + L.DATA.DAYS[Math.floor(l.t / 1440) % 7] + ' ' + pad(Math.floor(l.t % 1440 / 60)) + ':' + pad(l.t % 60) + '</td><td>' + esc(l.memo) + ' <span class="muted">· ' + l.acct + '</span></td><td class="n num ' + (l.amt > 0 ? 'gain' : 'cost') + '">' + (l.amt > 0 ? '+' : '') + N(l.amt) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="seal">Seal ' + esc(S.ledgerHash) + ' · ' + S.ledgerCount + ' lines · ' + (L.verifyLedger(S) ? 'balances reconcile' : 'DOES NOT RECONCILE') + '</p></div>';
    return html + '</div>';
  }

  /* ---------- Me tab ---------- */
  function titlesView() {
    var nx = L.nextTitle(S), have = L.titleDef(S), worth = L.netWorth(S);
    var html = '<div class="section"><h3>🪶 Chieftaincy</h3><p class="note">' + (have ? 'You are ' + esc(L.titledName(S)) + '. ' : '') + 'Titles come in order. Each needs a minimum net worth and a cheque for the installation. A title earns nothing, but it adds status and goes in front of your name.</p><div class="list">';
    html += D.TITLES.map(function (T) {
      var held = have && D.TITLES.indexOf(T) <= D.TITLES.indexOf(have), isNext = nx && nx.id === T.id, need = L.price(S, T.worth);
      var why = isNext && worth < need ? 'Net worth ' + N(worth) + ' of ' + N(need) + ' needed' : '';
      return '<div class="item"><div><h3>' + T.icon + ' ' + esc(T.name) + (held ? ' <span class="gain">· yours</span>' : '') + '</h3><div class="meta"><span class="cost num">' + N(L.price(S, T.cost)) + '</span><span>Net worth ' + N(need) + '+</span><span>+' + T.status + ' status</span></div><div class="act-note">' + esc(T.text) + '</div>' + (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</div>' +
        (isNext ? '<button class="btn" id="title-' + T.id + '" data-title="' + T.id + '"' + (why ? ' disabled' : '') + '>Take it</button>' : '') + '</div>';
    }).join('');
    return html + '</div></div>';
  }
  /* ---------- the CV: from the game's own records, never typed ---------- */
  var EDU = { degree: ['🎓', 'Degree, University of Lagos'], studying: ['📚', 'Studying at the University of Lagos'], nysc: ['🎖️', 'NYSC service year completed'], serving: ['🎖️', 'Serving NYSC'], ielts: ['🇬🇧', 'IELTS: passed'] };
  function cvSnapshot() {
    var c = L.cv(S);
    return { weeks: c.weeks, work: c.work.slice(0, 10).map(function (w) { return { id: w.id, level: w.level, shifts: w.shifts, current: !!w.current, why: w.why || null }; }),
      edu: c.edu.map(function (e) { return e.code; }), skills: c.skills.map(function (k) { return { id: k.id, level: k.level }; }), at: Date.now() };
  }
  // Another player's shared CV, checked against the game's data before it is drawn.
  function checkCv(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.work)) return null;
    var work = raw.work.slice(0, 10).filter(function (w) { return w && own(D.CAREERS, w.id) && Number.isInteger(w.level) && w.level >= 0 && w.level < D.CAREERS[w.id].titles.length; }).map(function (w) { var c = D.CAREERS[w.id]; return { title: c.titles[w.level], org: c.name, current: !!w.current, shifts: Math.max(0, Math.min(9999, w.shifts | 0)), why: w.why === 'dismissed' ? 'dismissed' : w.why === 'resigned' ? 'resigned' : null }; });
    var qOf = function (e) { var m = typeof e === 'string' && /^(q|qs):([a-z_]+)$/.exec(e); return m && own(D.STUDY, m[2]) ? m : null; };
    var edu = (Array.isArray(raw.edu) ? raw.edu : []).filter(function (e) { return own(EDU, e) || qOf(e); }).slice(0, 12).map(function (e) { var m = qOf(e); if (m) { var P = D.STUDY[m[2]]; return { icon: m[1] === 'q' ? D.STUDY_KINDS[P.kind].icon : '📚', title: (m[1] === 'q' ? '' : 'Studying ') + P.name + ', ' + P.where }; } return { icon: EDU[e][0], title: EDU[e][1] }; });
    var skills = (Array.isArray(raw.skills) ? raw.skills : []).filter(function (k) { return k && own(D.SKILLS, k.id) && Number.isInteger(k.level) && k.level > 0 && k.level < 10; }).slice(0, 4).map(function (k) { return { name: D.SKILLS[k.id], level: k.level }; });
    return { weeks: Math.max(1, Math.min(999, raw.weeks | 0)), work: work, edu: edu, skills: skills, record: { clean: true } };
  }
  function cvHtml(c, who) {
    var mine = who === online.me || !who;
    return '<div class="cv"><div class="cv-head"><span class="cv-doc">📄</span><div><h3>' + esc(mine ? handleOf(online.me) : handleOf(who)) + '\'s CV</h3><small>Jobs, education and record, from the game\'s own records</small></div></div>' +
      '<p class="note">' + esc(mine ? S.name : nameOf(who)) + ' · week ' + c.weeks + ' of this life in Lasgidi. Built from the game\'s own records, not what anyone typed.</p>' +
      '<div class="cv-sec"><b>💼 WORK</b>' + (c.work.length ? c.work.map(function (w) { return '<div class="cv-row"><span class="cv-ic">🏢</span><div><b>' + esc(w.title) + '</b><small>' + esc(w.org) + ' · ' + w.shifts + ' shift' + (w.shifts === 1 ? '' : 's') + (w.why === 'dismissed' ? ' · let go' : '') + '</small></div>' + (w.current ? '<span class="cv-tag">Current</span>' : '') + '</div>'; }).join('') : '<p class="note">No jobs yet.</p>') + '<small class="muted">Past jobs are kept from now on.</small></div>' +
      '<div class="cv-sec"><b>🎓 EDUCATION</b>' + (c.edu.length ? c.edu.map(function (e) { return '<div class="cv-row"><span class="cv-ic">' + e.icon + '</span><div><b>' + esc(e.title) + '</b>' + (e.note ? '<small>' + esc(e.note) + '</small>' : '') + '</div></div>'; }).join('') : '<p class="note">No degree or certificates yet.</p>') + '</div>' +
      (c.skills.length ? '<div class="cv-sec"><b>🛠️ SKILLS</b><div class="cv-skills">' + c.skills.map(function (k) { return '<span class="act-chip">' + esc(k.name) + ' · level ' + k.level + '</span>'; }).join('') + '</div></div>' : '') +
      '<div class="cv-sec"><b>🚔 CRIMINAL RECORD</b><div class="cv-row"><span class="cv-ic">✅</span><div><b>Clean record</b><small>No arrests or court cases</small></div></div></div></div>';
  }
  function shareCv() {
    if (!online.db || !online.me) { online.cvStatus = 'Sharing works when you are online.'; render(); return; }
    online.db.doc('cvs/' + online.me).set(cvSnapshot()).then(function () { online.cvStatus = 'Shared. Players can open your CV from your player card.'; render(); }, function () { online.cvStatus = 'Could not share right now.'; render(); });
  }
  function meView() {
    var gp = L.goalProgress(S), g = D.GOALS[S.goal];
    var T = { profile: '', needs: '', goals: '', skills: '', people: '', career: '', settings: '' };
    T.profile += labelChips(L.lagosLabels(S)) + photoView() +
      '<details class="section cv-wrap"' + (ui.cvOpen ? ' open' : '') + '><summary id="cv-open" data-cvopen="1">📄 My CV</summary>' + cvHtml(L.cv(S)) +
      '<div class="inline"><button class="btn sm" id="cv-share" data-cvshare="1">' + (online.cvs && online.cvs[online.me] ? 'Update my shared CV' : 'Share my CV with players') + '</button>' + (online.cvStatus ? '<span class="note">' + esc(online.cvStatus) + '</span>' : '') + '</div></details>';
    if (online.shop && (online.owned || []).length) T.profile += '<div class="section">' + purchaseHistory() + '</div>';
    T.goals += '<div class="section" style="padding-top:0"><h3>Goal: ' + esc(g.name) + (S.won ? ' · done' : '') + '</h3><p class="note">' + esc(g.text) + '</p>' +
      gp.parts.map(function (p) { return '<div><div class="inline" style="justify-content:space-between"><span>' + esc(p.label) + '</span><span class="num">' + Math.round(p.value * 100) + '%</span></div><div class="progress"><i style="width:' + Math.round(p.value * 100) + '%"></i></div></div>'; }).join('') + '</div>';
    T.goals += '<div class="section"><h3>Net worth by week</h3>' + sparkline(S.history, 'me-spark') +
      (S.history.length ? '<details><summary>Show as table</summary><div class="stmt-wrap"><table class="stmt"><tbody>' + S.history.slice().reverse().map(function (h) { return '<tr><td>Week ' + h.w + '</td><td class="n num">' + N(h.worth) + '</td></tr>'; }).join('') + '</tbody></table></div></details>' : '') + '</div>';
    T.profile += titlesView();
    T.profile += lagosianView();
    T.people += S.challenge ? weeklyMeView() : weeklyInviteView() + familyView();
    if (!S.challenge) T.people += fameView();
    var sum = L.lifeSummary(S), best = lives()[0];
    T.goals += '<div class="section"><h3>Score so far: <span class="num">' + sum.score + '</span></h3><p class="note">Net worth ÷ ₦1,000, plus 10 a week survived, 50 an achievement, 40 a career level and 500 for your goal.' + (best ? ' Your best life scored ' + best.score + '.' : '') + '</p>' + (lives().length ? livesView(5) : '') + '</div>';
    T.profile += '<div class="section"><h3>Share your life</h3>' + shareBlock() + '</div>';
    T.skills += '<div class="section"><h3>Skills</h3><div class="skills">' + Object.keys(D.SKILLS).map(function (k) {
      var lvl = L.skillLevel(S, k), xp = S.skills[k], lo = D.SKILL_XP[lvl], hi = D.SKILL_XP[lvl + 1] || lo;
      var pct = hi > lo ? Math.round((xp - lo) / (hi - lo) * 100) : 100;
      return '<div><div class="inline" style="justify-content:space-between"><span>' + D.SKILLS[k] + '</span><span class="num">Lv ' + lvl + '</span></div><div class="progress"><i style="width:' + pct + '%"></i></div></div>';
    }).join('') + '</div></div>';
    T.people += '<div class="section"><h3>People</h3><p class="note">Gist with people where they hang out. At 60 they are your connect into their trade.</p><div class="list">' + Object.keys(D.NPCS).map(function (k) {
      var n = D.NPCS[k], f = S.friends[k];
      return '<div class="item"><div><h3>' + esc(n.name) + ' <span class="muted">· ' + esc(n.role) + '</span></h3><div class="meta"><span>' + esc(D.DISTRICTS[n.district].name) + '</span><span>' + esc(D.CAREERS[n.career].name) + ' connect at 60</span></div></div><span class="num">' + f.lvl + '/100</span></div>';
    }).join('') + '</div></div>';
    var achK = Object.keys(L.ACHIEVEMENTS), achGot = achK.filter(function (k) { return S.ach[k]; });
    T.goals += '<details class="map-dd ach-dd" data-dd="ach"' + (ddOpen('ach') ? ' open' : '') + '><summary>🏆 Achievements · ' + achGot.length + ' of ' + achK.length + '</summary><div class="map-dd-b"><div class="ach">' + achGot.concat(achK.filter(function (k) { return !S.ach[k]; })).map(function (k) {
      return '<div class="' + (S.ach[k] ? 'got' : 'not') + '">' + (S.ach[k] ? '✓ ' : '· ') + esc(L.ACHIEVEMENTS[k]) + '</div>';
    }).join('') + '</div></div></details>';
    T.settings += settingsView();
    T.settings += '<div class="section"><h3>Save</h3><p class="note">The game saves in this browser. Copy the save code to move to another device.</p>' +
      '<div class="inline"><button class="btn sm" id="copy-save" data-copy="1">Copy save code</button>' + (navigator.share ? '<button class="btn sm ghost" id="share-save" data-sharesave="1">📤 Share code</button>' : '') + '<button class="btn sm ghost" id="new-game" data-new="1">New life</button></div>' +
      '<div class="signout-row"><span>Signed in as <b>' + esc(S.name || 'you') + '</b> on this device</span><button type="button" class="link-btn signout" id="sign-out" data-signout="1">' + (ui.confirmSignout ? 'Tap again to sign out' : 'Sign out') + '</button></div>' +
      '<textarea id="save-code" readonly rows="3" style="width:100%" aria-label="Save code">' + esc(shareCode()) + '</textarea>' +
      (ui.flash ? '<p class="note">' + esc(ui.flash) + '</p>' : '') + '</div>' +
      '<div class="section"><h3>Keyboard</h3><p class="note">Number keys switch tabs in the order shown (1 is Do). A runs the top suggestion. Tab and Enter work everywhere, including the map.</p></div>';    // The dream card, your start and what you owe, and today's hustle lead the Goals tab.
    var dreamPct = Math.round((gp.parts.reduce(function (a, p) { return a + p.value; }, 0) / Math.max(1, gp.parts.length)) * 100), O = D.ORIGINS[S.origin];
    var dream = '<div class="me-dream"><small>LIFETIME DREAM</small><h3>' + esc(g.name) + (S.won ? ' ✓' : '') + '</h3><p>' + esc(g.text) + '</p><div class="me-bar"><i style="width:' + dreamPct + '%"></i></div><span class="me-pct">' + dreamPct + '%</span></div>';
    var owe = (S.loans || []).map(function (l, i) { return '<div class="me-loan"><div class="inline" style="justify-content:space-between"><span>' + esc(l.name) + '</span><span class="num">' + N(l.bal) + ' left' + (l.weeksLeft > 0 ? ' · ' + l.weeksLeft + (l.weeksLeft === 1 ? ' week' : ' weeks') : ' · overdue') + '</span></div><div class="me-bar thin"><i style="width:' + Math.max(4, Math.round(100 - l.bal / Math.max(l.bal, l.principal || l.bal) * 100)) + '%"></i></div><button class="btn sm go" id="me-repay-' + i + '" data-repay="' + i + '">Pay it all off</button></div>'; }).join('');
    var origin = '<div class="section me-origin"><h3>' + esc(O.name) + '</h3><p class="note">' + esc(O.text) + '</p>' + (owe || '<p class="note">No debts. ' + (S.origin === 'lapo' ? 'Self-made hits different.' : 'Keep it that way.') + '</p>') + '</div>';
    var qd = (D.QUESTS ? Object.keys(D.QUESTS).length : 0), qdone = S.quests ? Object.keys(S.quests).filter(function (k) { return S.quests[k] && S.quests[k].done; }).length : 0;
    var hustle = '<button type="button" class="me-hustle" id="me-hustle" data-tab="phone" data-app="quests"><span class="me-gift">🎁</span><span><b>Today\'s hustle</b><small>' + (qd ? qdone + '/' + qd + ' missions · ' : '') + 'Quests, gems and the letter hunt</small></span><span class="chev">›</span></button>';
    T.goals = hustle + dream + origin + T.goals;
    // Needs: the bars with what each one means, and your health.
    T.needs = '<div class="section">' + needsView() + (S.sick ? '<p class="why">🦟 You have ' + esc(S.sick.kind) + '. ' + (S.sick.drugs ? 'You are on drugs: rest and it will pass.' : 'Buy drugs at a chemist (Do tab) before it gets worse.') + '</p>' : '<p class="note">Healthy. Sleep under a net and keep light at home to dodge malaria.</p>') + '</div>';
    // Career: your job now and where to look for more.
    T.career = '<div class="section"><h3>💼 ' + (S.job ? esc(D.CAREERS[S.job.id] ? D.CAREERS[S.job.id].name : S.job.id) : 'No job yet') + '</h3><p class="note">' + (S.job ? esc(L.titledName(S)) + '. Shifts, promotions and pay are in the Careers app.' : 'Look for work in the Careers app, or start a hustle.') + '</p><div class="inline"><button class="btn sm go" id="me-jobs" data-tab="phone" data-app="jobs">Open Careers</button><button class="btn sm ghost" id="me-story" data-tab="phone" data-app="story">My story</button></div></div>';
    var tabs = [['profile', '✏️ Profile'], ['needs', 'Needs'], ['goals', 'Goals'], ['skills', 'Skills'], ['people', 'People'], ['career', 'Career'], ['settings', '⚙️ Settings']], cur = ui.meTab && T[ui.meTab] != null ? ui.meTab : 'goals';
    var head = '<div class="me-head"><canvas class="me-face" id="me-face" width="96" height="96" aria-hidden="true"></canvas><div><h2>' + esc(L.titledName(S)) + '</h2><small>' + esc(moodLine()) + ' · ' + esc(O.name) + ' · ' + esc(D.HOMES[S.home].name) + '</small></div></div>' +
      '<div class="me-tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" class="me-tab' + (t[0] === cur ? ' sel' : '') + '" id="metab-' + t[0] + '" data-metab="' + t[0] + '" aria-selected="' + (t[0] === cur) + '">' + t[1] + '</button>'; }).join('') + '</div>';
    return '<div class="panel-h me-panel">' + head + '</div><div class="panel-b">' + T[cur] + '</div>';
  }
  // How you are doing, in a few words: mood from your needs, plus a sickness if you have one.
  function moodLine() {
    var n = S.needs, keys = Object.keys(n).filter(function (k) { return k !== 'stress'; }), avg = keys.reduce(function (a, k) { return a + n[k]; }, 0) / Math.max(1, keys.length) - (n.stress || 0) * 0.3;
    var mood = avg >= 75 ? 'Feeling great' : avg >= 58 ? 'Good' : avg >= 42 ? 'Okay' : avg >= 28 ? 'Uneasy' : 'Struggling';
    return mood + (S.sick ? ' · Sick (' + S.sick.kind + ')' : '');
  }

  /* ---------- my Lagos story: milestones and lifetime numbers ---------- */
  function when(t) { return 'Week ' + (Math.floor(t / 10080) + 1) + ', ' + D.DAYS[Math.floor(t / 1440) % 7]; }
  function storyView() {
    var sum = L.lifeSummary(S), days = L.day(S) + 1, gems = 0;
    Object.keys(S.gems || {}).forEach(function (k) { gems += S.gems[k].got.length; });
    var html = '<div class="section" style="padding-top:0"><div class="wallet-card"><div class="wc-l">' + esc(S.name) + ' · day ' + days + ' in ' + esc(D.CITIES[L.cityOf(S)].name) + '</div><div class="wc-big num">' + N(sum.worth) + '</div>' +
      '<div class="wc-s">Peak ' + N(sum.peak) + ' · ' + esc(sum.title || 'job hunting') + ' · ' + esc(D.HOMES[S.home].name) + ' · score ' + sum.score + '</div></div>';
    var rows = [
      ['💰', 'Earned in total', N(S.stats.earned)], ['💸', 'Spent in total', N(S.stats.spent)],
      ['🚌', 'Trips taken', S.stats.trips.toLocaleString('en')], ['⏰', 'Shifts worked', S.stats.shifts.toLocaleString('en')],
      ['💎', 'Gems found', gems], ['🎉', 'Festivals and matches', S.stats.events || 0],
      ['🛍️', 'Sold online', S.shop ? S.shop.sold : 0], ['📈', 'Shares held', N(L.stocksValue(S))],
      ['🚗', 'Vehicles', (S.vehicles || []).length + (S.car ? 1 : 0)], ['🛋️', 'Furniture', (S.items || []).length],
      ['🐾', 'Pets', (S.pets || []).length], ['🧑‍🍳', 'Staff', (S.staff || []).length],
      ['🚐', 'Danfo passengers', S.stats.danfoPax || 0], ['🏁', 'Best Danfo Run', N(S.stats.danfoBest || 0)]
    ];
    html += '<h3>Lifetime</h3><div class="story-grid">' + rows.map(function (r) { return '<div><span>' + r[0] + '</span><b class="num">' + r[2] + '</b><small>' + esc(r[1]) + '</small></div>'; }).join('') + '</div>';
    var ms = Object.keys(S.ach).map(function (k) { return { t: S.ach[k], text: L.ACHIEVEMENTS[k] }; });
    if (S.partner && S.partner.stage === 'married' && !S.ach.wedding) ms.push({ t: S.t, text: 'Married' });
    ms.sort(function (a, b) { return a.t - b.t; });
    html += '<h3>Milestones</h3>' + (ms.length ? '<ol class="timeline">' + ms.map(function (m) { return '<li><time>' + when(m.t) + '</time>' + esc(m.text) + '</li>'; }).join('') + '</ol>' : '<p class="note">Your first milestone is waiting: a job, a move, a gem.</p>');
    html += familyTree();
    html += '<h3>Share it</h3>' + shareBlock();
    return html + '</div>';
  }
  // The family line, oldest first, then you, your partner and your children.
  function familyTree() {
    var line = S.heir ? (S.heir.line || [S.heir.parent]) : [], gen = S.heir ? S.heir.gen || 2 : 1, kids = L.kidsInfo(S);
    if (!line.length && !kids.length && !S.partner) return '';
    var people = line.map(function (n) { return '<li class="ft-anc">' + esc(n) + '</li>'; }).join('') +
      '<li class="ft-me"><b>' + esc(S.name) + '</b>' + (S.partner && S.partner.stage === 'married' ? ' ♥ ' + esc(S.partner.name) : '') + '</li>' +
      (kids.length ? '<li class="ft-kids">' + kids.map(function (k) { return '<span>🧒 ' + esc(k.name) + (k.last ? ' <span class="kid-grade g' + k.last + '">' + k.last + '</span>' : '') + '</span>'; }).join('') + '</li>' : '');
    return '<h3>🌳 Family tree</h3><p class="note">Generation ' + gen + ' of your family in Lagos.' + (kids.length ? ' End this life and one of your children can carry the family on.' : '') + '</p><ol class="ftree">' + people + '</ol>';
  }

  /* ---------- creator: followers, phones, brand deals ---------- */
  function creatorView() {
    var c = S.creator || { followers: 0, posts: 0, lastPost: -1 }, deal = L.brandDeal(S), active = c.lastPost >= L.day(S) - 7;
    var html = '<div class="section" style="padding-top:0"><div class="wallet-card"><div class="wc-l">📸 ' + esc(S.name) + ' · ' + c.posts + ' posts</div><div class="wc-big num">' + c.followers.toLocaleString('en') + ' <span style="font-size:.45em">followers</span></div>' +
      '<div class="wc-s">' + (S.rules >= 9 ? (deal ? 'Brand deals: about ' + N(deal) + ' a week while you keep posting' : 'Brand deals start at 2,000 followers') : 'Weekly brand deals come with your next life') + ' · next post +' + L.followerGain(S, false).toLocaleString('en') + '</div></div>' +
      '<p class="note">' + (active || !c.followers ? 'Post at least once a week. A quiet week loses 3% of your followers.' : '⚠️ No post this week: you are losing followers.') + ' Shoot at Lekki beach, or film a skit at home. Charisma, a sharp phone and a club or owambe outfit all help. Viral posts bring thousands at once.</p>';
    var ci = L.creatorInfo(S);
    html += '<h3>🎬 Skits</h3><p class="note">Pick a theme. 🔥 ' + esc(D.SKIT_THEMES[ci.trend].name) + ' is trending this week (double followers), and filming in the right place helps (×1.4).</p><div class="skit-grid">' + ci.themes.map(function (t) {
      var T = D.SKIT_THEMES[t.id];
      return '<button type="button" class="skit-btn' + (t.id === ci.trend ? ' hot' : '') + '" id="skit-' + t.id + '" data-skit="' + t.id + '"' + (t.why ? ' disabled title="' + esc(t.why) + '"' : '') + '><span>' + T.icon + '</span><b>' + esc(T.name) + '</b><small>' + (t.id === ci.trend ? '🔥 trending · ' : '') + '×' + (Math.round(t.mult * 10) / 10) + '</small></button>';
    }).join('') + '</div>';
    html += '<h3>🔴 Go live</h3><p class="note">Viewers send gifts. Prime time is 20:00 to 01:00, and December crowds are bigger. At home, NEPA can drop your stream unless you have an inverter or solar. Data costs ' + N(L.price(S, 1500)) + ' a stream.' + (ci.peak ? ' Your best: ' + ci.peak.toLocaleString('en') + ' watching.' : '') + '</p>' +
      '<div class="inline"><button class="btn' + (ci.live ? '' : ' go') + '" id="go-live" data-golive="1"' + (ci.live ? ' disabled' : '') + '>🔴 Go live · about ' + ci.viewers.toLocaleString('en') + ' viewers</button></div>' + (ci.live ? '<p class="why">' + esc(ci.live) + '.</p>' : '') +
      '<p class="note">From 20,000 followers, promoters pay for appearances at VI club nights (Thursday and Friday).</p>';
    html += '<h3>Phones</h3><div class="list">' + Object.keys(D.PHONES).map(function (k) {
      var P = D.PHONES[k], have = S.phone === k, trade = S.phone ? Math.floor(L.price(S, D.PHONES[S.phone].price) * 0.3) : 0, cost = L.price(S, P.price) - trade;
      return '<div class="item"><div><h3>' + P.icon + ' ' + esc(P.name) + (have ? ' <span class="gain">· yours</span>' : '') + '</h3><div class="meta"><span>Camera ×' + P.cam + '</span>' + (P.status ? '<span>+' + P.status + ' status</span>' : '') + (have || (S.phone && D.PHONES[S.phone].price >= P.price) ? '' : '<span class="cost num">' + N(cost) + (trade ? ' after trade-in' : '') + '</span>') + '</div></div>' +
        (have || (S.phone && D.PHONES[S.phone].price >= P.price) ? '' : '<button class="btn" id="phone-' + k + '" data-buyphone="' + k + '"' + (cost > S.cash + S.bank ? ' disabled' : '') + '>Buy</button>') + '</div>';
    }).join('') + '</div>';
    if (!S.phone) html += '<p class="note">You are shooting on an old phone (camera ×0.6).</p>';
    return html + '</div>';
  }

  /* ---------- online shop ---------- */
  function shopView() {
    var sh = S.shop;
    if (!sh) {
      return '<div class="section" style="padding-top:0"><h3>🛍️ Start an online shop</h3><p class="note">Post on chat apps and social media, buy stock wholesale, and dispatch riders deliver. You pay ' + N(L.price(S, 10000)) + ' to set up. Sales land every week. The app takes 5%, riders cost ' + N(L.price(S, 500)) + ' an order, and some customers send things back.</p><div class="list">' +
        Object.keys(D.SHOP_NICHES).map(function (k) {
          var Nn = D.SHOP_NICHES[k];
          return '<div class="item"><div><h3>' + Nn.icon + ' ' + esc(Nn.name) + '</h3><div class="meta"><span>Buy ' + N(L.price(S, Nn.cost)) + '</span><span>Sell ' + N(L.price(S, Nn.price)) + '</span><span>~' + Nn.demand + ' orders/wk without ads</span></div><div class="act-note">' + esc(Nn.text) + '</div></div><button class="btn" id="shop-open-' + k + '" data-shopopen="' + k + '">Open</button></div>';
        }).join('') + '</div></div>';
    }
    var Nn = D.SHOP_NICHES[sh.niche], pv = L.shopPreview(S), last = sh.last;
    var html = '<div class="section" style="padding-top:0"><div class="wallet-card"><div class="wc-l">' + Nn.icon + ' ' + esc(Nn.name) + '</div><div class="wc-big num">' + sh.stock + ' <span style="font-size:.5em">in stock</span></div>' +
      '<div class="wc-s">' + sh.sold.toLocaleString('en') + ' sold so far · next week about ' + pv.orders + ' orders' + (pv.orders < pv.demand ? ' (demand ' + pv.demand + ': restock!)' : '') + ', taking ~' + N(Math.max(0, pv.net)) + ' after ads, fees and riders: ' + (pv.profit >= 0 ? '~' + N(pv.profit) + ' profit' : '~' + N(-pv.profit) + ' loss') + ' once the stock is paid for</div></div>';
    if (last) html += '<p class="note">Week ' + (last.w) + ': ' + last.orders + ' sold' + (last.returned ? ', ' + last.returned + ' returned' : '') + (last.spoiled ? ', ' + last.spoiled + ' spoiled' : '') + '. Takings ' + N(Math.max(0, last.net)) + ' after fees and dispatch (before the cost of the stock).</p>';
    html += '<div class="label">Restock · ' + N(pv.cost) + ' per ' + esc(Nn.unit) + (Nn.spoils ? ' · unsold trays spoil each week' : '') + '</div><div class="pg-chips" style="padding:0">' + [10, 20, 50, 100].map(function (u) {
      var c = u * pv.cost, off = sh.stock + u > 500 || c > S.cash + S.bank;
      return '<button type="button" class="pg-chip" id="shop-rs-' + u + '" data-shoprestock="' + u + '"' + (off ? ' disabled' : '') + '>+' + u + ' · ' + N(c) + '</button>';
    }).join('') + '</div>';
    html += '<div class="label" style="margin-top:10px">Ads, paid weekly</div><div class="pg-chips" style="padding:0">' + Object.keys(D.SHOP_ADS).map(function (k) {
      var A = D.SHOP_ADS[k];
      return '<button type="button" class="pg-chip' + (sh.ads === k ? ' sel' : '') + '" id="shop-ad-' + k + '" data-shopads="' + k + '">' + esc(A.name) + (A.cost ? ' · ' + N(L.price(S, A.cost)) + ' · ×' + A.mult : '') + '</button>';
    }).join('') + '</div>';
    html += '<div class="inline" style="margin-top:12px"><button class="btn sm ghost" id="shop-close" data-shopclose="1">Close shop' + (sh.stock ? ' · clear stock for ' + N(Math.floor(sh.stock * pv.cost * 0.4)) : '') + '</button></div>';
    return html + '</div>';
  }

  /* ---------- the stock exchange ---------- */
  function miniChart(vals, w, h, cls) {
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals); if (hi === lo) hi = lo + 1;
    var pts = vals.map(function (v, i) { return (i / Math.max(1, vals.length - 1) * (w - 2) + 1).toFixed(1) + ',' + (1 + (1 - (v - lo) / (hi - lo)) * (h - 2)).toFixed(1); }).join(' ');
    var up = vals[vals.length - 1] >= vals[0];
    return '<svg class="' + cls + ' ' + (up ? 'up' : 'down') + '" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '"' + (cls === 'chart' ? ' preserveAspectRatio="none"' : '') + ' aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>';
  }
  function pxLabel(v) { return '₦' + (v < 10 ? v.toFixed(2) : v.toLocaleString('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 })); }
  function stocksView() {
    var held = S.stocks || {}, value = L.stocksValue(S), cost = 0, shut = L.marketOpen(S), d = L.day(S);
    Object.keys(held).forEach(function (id) { cost += held[id].cost; });
    var pl = value - cost;
    var html = '<div class="section" style="padding-top:0"><div class="wallet-card"><div class="wc-l">Your portfolio</div><div class="wc-big num">' + N(value) + '</div>' +
      '<div class="wc-s">' + (cost ? (pl >= 0 ? '▲ ' : '▼ ') + N(Math.abs(pl)) + ' ' + (pl >= 0 ? 'up' : 'down') + ' on what you paid, after fees · ' : '') + 'Savings ' + N(S.bank) + '</div></div>' +
      '<p class="note">' + (shut ? '🔒 ' + esc(shut) : '🟢 The exchange is open until 14:30.') + ' Broker fee ' + (L.brokerFee(1e9) / 1e9 * 100).toFixed(1) + '% each way (min ' + N(L.brokerFee(0)) + '). Shares are paid from savings. Some pay dividends every 13 weeks. Prices can fall. Retail accounts are capped at ' + N(L.price(S, 20000000)) + ' invested.</p><div class="list stocks">';
    html += Object.keys(D.STOCKS).map(function (id) {
      var St = D.STOCKS[id], hist = L.stockHistory(S, id, 30), px = hist[hist.length - 1], prev = d > 0 ? L.stockPrice(S, id, d - 1) : px, ch = (px / prev - 1) * 100, h = held[id], sel = ui.stock === id;
      var row = '<button type="button" class="stk' + (sel ? ' sel' : '') + '" id="stk-' + id + '" data-stock="' + id + '"><span class="stk-ic">' + St.icon + '</span><span class="stk-n"><b>' + esc(St.ticker) + '</b><small>' + esc(St.name) + (h ? ' · ' + h.u.toLocaleString('en') + ' held' : '') + '</small></span>' + miniChart(hist, 64, 24, 'spark') +
        '<span class="stk-p num"><b>' + pxLabel(px) + '</b><small class="' + (ch >= 0 ? 'gain' : 'cost') + '">' + (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%</small></span></button>';
      if (!sel) return row;
      var hist90 = L.stockHistory(S, id, 90), hv = h ? Math.floor(h.u * px) : 0;
      row += '<div class="stk-detail">' + miniChart(hist90, 320, 90, 'chart') + '<div class="meta"><span>' + esc(St.sector) + '</span><span>' + (St.div ? 'Dividend ' + (St.div * 100).toFixed(0) + '% a year' : 'No dividend') + '</span><span>90 days: ' + pxLabel(Math.min.apply(null, hist90)) + ' – ' + pxLabel(Math.max.apply(null, hist90)) + '</span></div>' +
        (h ? '<p class="note">You hold ' + h.u.toLocaleString('en') + ' shares worth ' + N(hv) + ' (paid ' + N(h.cost) + ').</p>' : '') +
        '<div class="label">Buy</div><div class="pg-chips" style="padding:0">' + [10000, 50000, 250000, 1000000].map(function (v) {
          return '<button type="button" class="pg-chip" id="sb-' + id + '-' + v + '" data-stockbuy="' + id + ':' + v + '"' + (shut || v + L.brokerFee(v) > S.bank ? ' disabled' : '') + '>' + N(v) + '</button>';
        }).join('') + '</div>' +
        (h ? '<div class="inline">' + (h.u > 1 ? '<button class="btn sm ghost" id="ss-half-' + id + '" data-stocksell="' + id + ':' + Math.floor(h.u / 2) + '"' + (shut ? ' disabled' : '') + '>Sell half</button>' : '') + '<button class="btn sm ghost" id="ss-all-' + id + '" data-stocksell="' + id + ':' + h.u + '"' + (shut ? ' disabled' : '') + '>Sell all · ' + N(Math.max(0, hv - L.brokerFee(hv))) + '</button></div>' : '') + '</div>';
      return row;
    }).join('');
    return html + '</div></div>';
  }

  /* ---------- the phone: apps over the existing screens ---------- */
  var READ_KEY = 'lasgidi.read.v1';
  function lastRead() { try { var v = JSON.parse(localStorage.getItem(READ_KEY) || '{}'); return v.seed === S.seed ? v.t : -1; } catch (e) { return -1; } }
  function markRead() { try { localStorage.setItem(READ_KEY, JSON.stringify({ seed: S.seed, t: S.t })); } catch (e) {} }
  function unreadCount() { var t = lastRead(); return S.log.filter(function (l) { return l.t > t; }).length; }
  var APPS = [
    ['guide', '❓', 'Help & guide'], ['messages', '💬', 'Messages'], ['quests', '🎯', 'Goals'], ['home', '🏠', 'Home'], ['people', '👥', 'People'], ['jobs', '💼', 'Jobs'], ['money', '💰', 'Money'], ['assets', '📊', 'Assets'], ['houses', '🏡', 'Houses'], ['bank', '🏦', 'Bank'], ['stocks', '📈', 'Stocks'], ['shop', '🛍️', 'Shops'], ['creator', '📸', 'Creator'], ['games', '🎮', 'Games'], ['dealers', '🚗', 'Cars'],
    ['gems', '💎', 'Gem hunt'], ['hunt', '🔤', 'Letter hunt'], ['events', '🎟️', 'What\'s on'], ['weather', '🌦️', 'Weather'], ['travel', '✈️', 'Travel'], ['town', '🗳️', 'Town Hall'], ['govt', '🏛️', 'Lagos Gov'], ['nysc', '🎖️', 'NYSC'], ['sports', '🏅', 'Sports'], ['sights', '🗺️', 'Sightseeing'], ['story', '📖', 'My story'], ['fame', '🏆', 'Hall of Fame'], ['wardrobe', '👗', 'Wardrobe'], ['style', '🎨', 'Style shop'],
    ['news', '📰', 'Lagos Gist'], ['music', '🎧', 'Music'], ['calendar', '📅', 'Calendar'], ['courses', '🎓', 'Courses'], ['health', '🩺', 'Health'], ['ride', '🚕', 'Ride'], ['radio', '📻', 'Club radio'], ['ideas', '💡', 'Suggestions'], ['settings', '⚙️', 'Settings'], ['owner', '🛡️', 'Dashboard']
  ];
  // More apps: each opens a part of the game you already have, plus Pay Index (all salaries) and Invite. Names are made up.
  var MORE_APPS = [['support', '🎧', 'Support'], ['tickets', '🎫', 'TixLagos'], ['fixam', '🛠️', 'FixAm'], ['dokita', '🩹', 'Dokita'], ['linkup', '💞', 'LinkUp'], ['payindex', '💹', 'Pay Index'],
    ['flix', '🎬', 'NaijaFlix'], ['glow', '💄', 'Glow Beauty'], ['spaces', '🎙️', 'Spaces'], ['hangout', '🧺', 'Hangout'], ['contacts', '📞', 'Contacts'], ['chop', '🛵', 'ChopDash'],
    ['boutique', '👠', 'Boutique'], ['gadgets', '📱', 'Gadgets'], ['richlist', '👑', 'Rich List'], ['boards', '🏁', 'Leaderboards'], ['tables', '🎲', 'Board games'], ['kitchen', '🍳', 'Kitchen'], ['power', '⚡', 'Power'], ['invite', '🔗', 'Invite'], ['invest', '💼', 'Invest'], ['assurance', '🛡️', 'Assurance'],
    ['family', '👨‍👩‍👧', 'Family'], ['staff', '🧹', 'Staff'], ['hustle', '🧰', 'Hustle'], ['busco', '🚌', 'Bus Co.'], ['company', '🏢', 'Company'], ['give', '🤲', 'Give'], ['police', '🚓', 'Police'], ['court', '⚖️', 'Court'], ['ads', '📣', 'My Ads'], ['feed', '🌍', 'Feed'], ['gidibet', '⚽', 'Gidi Bet']];
  APPS.splice.apply(APPS, [APPS.length - 2, 0].concat(MORE_APPS));
  var NEW_APPS = { radio: 1, hunt: 1, news: 1, music: 1, calendar: 1, courses: 1, health: 1, ride: 1 };
  MORE_APPS.forEach(function (a) { NEW_APPS[a[0]] = 1; });
  /* ---------- Spaces: live talk rooms players start (presence only: nothing is stored) ---------- */
  function spaceById(id) { if (ui.mySpace && ui.mySpace.id === id) return { id: id, t: ui.mySpace.t, host: online.me, d: S.loc, who: online.myListeners || [] }; return (online.spaces || []).filter(function (x) { return x.id === id; })[0] || null; }
  function spacesView() {
    if (familyOn()) return '<div class="section"><h3>🎙️ Spaces</h3><p class="note">Spaces are off in Family mode.</p></div>';
    if (!online.room) return '<div class="section"><h3>🎙️ Spaces</h3><p class="note">Spaces need other players: they work when you are online.</p></div>';
    if (ui.inSpace) return spaceRoomView();
    var tab = ui.spaceTab || 'live', all = (online.spaces || []).slice().sort(function (a, b) { return b.who.length - a.who.length; });
    var list = tab === 'here' ? all.filter(function (x) { return x.d && L.districtCity(x.d) === L.cityOf(S); }) : tab === 'mine' ? [] : all;
    var row = function (x) { return '<div class="sp-card" role="button" tabindex="0" id="sp-' + x.id + '" data-spacejoin="' + x.id + '"><div class="sp-live">● LIVE</div><b>' + esc(x.t) + '</b><div class="sp-meta"><span>' + esc(nameOf(x.host)) + ' · ' + esc(x.d ? D.DISTRICTS[x.d].name : '') + '</span><span>🎙 1 · 🎧 ' + x.who.length + '</span></div><button type="button" class="sp-flag" data-chatmute="' + esc(x.host) + '" aria-label="Hide this host">⚑</button></div>'; };
    return '<div class="section sp-wrap">' + (ui.spaceForm ? '<div class="sp-form"><input id="space-title" maxlength="60" placeholder="What is your Space about?" value="' + esc(ui.spaceDraft || '') + '"><div class="inline"><button type="button" class="btn sm ghost" data-spaceform="0">Cancel</button><button type="button" class="btn sm go" id="space-go" data-spacego="1">Go live</button></div>' + (ui.spaceWhy ? '<p class="why">' + esc(ui.spaceWhy) + '</p>' : '') + '</div>'
        : '<button type="button" class="btn go big-go" id="space-start" data-spaceform="1">＋ Start a Space</button>') +
      '<div class="sp-tabs">' + [['live', 'Live'], ['upcoming', 'Upcoming'], ['mine', 'Mine'], ['here', 'Here']].map(function (t) { return '<button type="button" class="' + (tab === t[0] ? 'on' : '') + '" data-spacetab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      (tab === 'upcoming' ? roomNightsView() : tab === 'mine' ? (ui.mySpace ? '<p class="note">You are hosting “' + esc(ui.mySpace.t) + '”.</p><button type="button" class="btn sm go" data-spacejoin="' + ui.mySpace.id + '">Open my Space</button>' : '<p class="note">You are not hosting a Space. Start one above: everyone online can see it and drop in.</p>')
        : list.length ? list.map(row).join('') : '<p class="note">' + (tab === 'here' ? 'No Spaces from people in ' + esc(D.CITIES[L.cityOf(S)].name) + ' right now.' : 'No live Spaces right now. Start one!') + '</p>') +
      '<p class="note">Spaces are live text rooms: they last while the host is online. Chat is filtered; tap ⚑ to hide a host.</p></div>';
  }
  function spaceRoomView() {
    var id = ui.inSpace, mine = ui.mySpace && ui.mySpace.id === id, sp = spaceById(id);
    if (!sp) return '';
    var chat = (online.spaceChat || []).filter(function (m) { return m.space === id; });
    return '<div class="section sp-room"><div class="sp-live">● LIVE</div><h3>' + esc(sp.t) + '</h3><p class="note">Host: ' + esc(mine ? 'you' : nameOf(sp.host)) + ' · 🎧 ' + (sp.who || []).length + ' listening</p>' +
      '<div class="sp-people">' + [sp.host].concat(sp.who || []).slice(0, 12).map(function (b) { return '<span>' + (photoImg(b) || '🙂') + '<small>' + esc(b === online.me ? 'You' : nameOf(b)) + '</small></span>'; }).join('') + '</div>' +
      '<div class="sp-chat">' + (chat.length ? chat.map(function (m) { return '<p><b>' + esc(m.by === online.me ? 'You' : nameOf(m.by)) + ':</b> ' + esc(m.text) + '</p>'; }).join('') : '<p class="note">Say something to start the gist.</p>') + '</div>' +
      '<div class="sp-send"><input id="space-in" maxlength="140" placeholder="Say something…"><button type="button" class="btn sm go" data-spacesend="1">Send</button></div>' + (ui.spaceWhy ? '<p class="why">' + esc(ui.spaceWhy) + '</p>' : '') +
      '<div class="inline"><button type="button" class="btn sm ghost" data-spaceleave="1">Leave quietly</button>' + (mine ? '<button type="button" class="btn sm" data-spaceend="1">End Space</button>' : '') + '</div></div>';
  }

  /* ---------- Family: baes and relatives with other players (both must add each other), and adoption ---------- */
  var LINKS_KEY = 'lasgidi.links.v1', REL = { sibling: 'Sibling', cousin: 'Cousin', uncle: 'Uncle', aunty: 'Aunty', nephew: 'Nephew', niece: 'Niece', inlaw: 'In-law' };
  function cleanLinks(x) { var o = { bae: [], fam: {} }; if (!x || typeof x !== 'object') return o; if (Array.isArray(x.bae)) o.bae = x.bae.filter(function (i) { return typeof i === 'string' && i.length < 80; }).slice(0, 4); if (x.fam && typeof x.fam === 'object') Object.keys(x.fam).slice(0, 30).forEach(function (k) { if (k.length < 80 && REL[x.fam[k]]) o.fam[k] = x.fam[k]; }); return o; }
  function myLinks() { return cleanLinks(readJSON(LINKS_KEY, null)); }
  function setLinks(l) { writeJSON(LINKS_KEY, cleanLinks(l)); try { syncResidence(); } catch (e) {} }
  function theirLinks(id) { var r = (online.residents || []).filter(function (x) { return x.id === id; })[0]; return r ? r.links : { bae: [], fam: {} }; }
  function familyAppView() {
    var me = online.me, mine = myLinks(), noRomance = familyOn();
    var baes = mine.bae.filter(function (id) { return theirLinks(id).bae.indexOf(me) >= 0; }), waiting = mine.bae.filter(function (id) { return baes.indexOf(id) < 0; });
    var asks = (online.residents || []).filter(function (r) { return r.id !== me && r.links.bae.indexOf(me) >= 0 && mine.bae.indexOf(r.id) < 0; });
    var rel = Object.keys(mine.fam).filter(function (id) { return theirLinks(id).fam[me]; }), relWait = Object.keys(mine.fam).filter(function (id) { return rel.indexOf(id) < 0; });
    var relAsks = (online.residents || []).filter(function (r) { return r.id !== me && r.links.fam[me] && !mine.fam[r.id]; });
    var who = function (id) { return '<span class="fm-who">' + (photoImg(id) || '🙂') + ' ' + esc(nameOf(id)) + '</span>'; };
    var A = L.adoptInfo ? L.adoptInfo(S) : null, P = S.partner;
    var html = '<div class="section">' + (noRomance ? '' : '<div class="fm-love"><div class="fm-ic">💌</div><h3>' + (baes.length ? '💞 ' + baes.length + (baes.length === 1 ? ' bae' : ' baes') : P && /married|engaged|dating|introduced/.test(P.stage || '') ? '💞 With ' + esc(P.name) : 'You\'re single') + '</h3>' +
        (baes.length ? '<div class="fm-list">' + baes.map(function (id) { return '<div class="fm-row">' + who(id) + '<button type="button" class="btn sm ghost" data-unbae="' + esc(id) + '">Break up</button></div>'; }).join('') + '</div>' : '') +
        (P && P.stage ? '<p class="note">In your life: ' + esc(P.name) + ' (' + esc(P.stage) + '). Plan dates and the wedding from the Me tab.</p>' : '') +
        '<p>Get close to another player (gist, hang out, visit their house), then open <b>People</b> and tap <b>💘 Ask to be my Bae</b> on them. You can have up to 4 baes; they have to say yes.</p>' +
        (asks.length ? '<div class="fm-list"><b>💘 Asking you</b>' + asks.map(function (r) { return '<div class="fm-row">' + who(r.id) + '<span class="inline"><button type="button" class="btn sm go" data-bae="' + esc(r.id) + '">Say yes</button><button type="button" class="btn sm ghost" data-chatmute="' + esc(r.id) + '">Ignore</button></span></div>'; }).join('') + '</div>' : '') +
        (waiting.length ? '<p class="note">Waiting for: ' + waiting.map(function (id) { return esc(nameOf(id)); }).join(', ') + ' <button type="button" class="link-btn" data-unbae="' + esc(waiting[0]) + '">cancel</button></p>' : '') + '</div>') +
      '<div class="fm-card"><span class="fm-ic2">🏡</span><div><b>Adopt a baby</b><small>Give a baby a home. ' + (A && A.together ? 'Together with ' + esc(P.name) + '.' : 'On your own or together.') + ' Fees ' + N(A ? A.fee : 0) + '.</small>' + (A && A.why ? '<small class="why">' + esc(A.why) + '.</small>' : '') + '</div><button type="button" class="btn sm go" id="adopt" data-adopt="1"' + (!A || A.why || S.cash + S.bank < A.fee ? ' disabled' : '') + '>Adopt</button></div>' +
      (S.kids.length ? '<p class="note">👶 Your children: ' + S.kids.length + '. See them on the Home tab.</p>' : '') +
      '<h3 class="fm-h">Your relatives</h3>' + (rel.length ? '<div class="fm-list">' + rel.map(function (id) { return '<div class="fm-row">' + who(id) + '<span class="muted">' + esc(REL[mine.fam[id]]) + '</span></div>'; }).join('') + '</div>' : '') +
      (relAsks.length ? '<div class="fm-list"><b>👪 Want to add you as family</b>' + relAsks.map(function (r) { return '<div class="fm-row">' + who(r.id) + '<span class="inline"><select id="rel-' + esc(r.id) + '">' + Object.keys(REL).map(function (k) { return '<option value="' + k + '"' + (k === r.links.fam[me] ? ' selected' : '') + '>' + REL[k] + '</option>'; }).join('') + '</select><button type="button" class="btn sm go" data-relok="' + esc(r.id) + '">Add</button></span></div>'; }).join('') + '</div>' : '') +
      (relWait.length ? '<p class="note">Waiting for: ' + relWait.map(function (id) { return esc(nameOf(id)) + ' (' + REL[mine.fam[id]] + ')'; }).join(', ') + '</p>' : '') +
      '<p class="note fm-help">Open <b>People</b>, tap another player and choose <b>👪 Add as family</b>: siblings, cousins, uncles and aunties. They have to agree.</p>' + (online.db ? '' : '<p class="note">Baes and relatives work when you are online.</p>') + '</div>';
    return html;
  }
  function inCircle(by) { var m = myLinks(), t = theirLinks(by), me = online.me; return (m.bae.indexOf(by) >= 0 && t.bae.indexOf(me) >= 0) || (!!m.fam[by] && !!t.fam[me]); }
  function linkButtons(by) {
    if (!online.db || !online.me || by === online.me) return '';
    var m = myLinks(), out = '';
    if (!familyOn()) out += m.bae.indexOf(by) >= 0 ? '<button class="btn sm ghost" data-unbae="' + esc(by) + '">💔 Unbae</button>' : m.bae.length < 4 ? '<button class="btn sm ghost" data-bae="' + esc(by) + '">💘 Ask to be my Bae</button>' : '';
    out += m.fam[by] ? '' : '<select class="rel-pick" id="rel-' + esc(by) + '" aria-label="Relation">' + Object.keys(REL).map(function (k) { return '<option value="' + k + '">' + REL[k] + '</option>'; }).join('') + '</select><button class="btn sm ghost" data-relok="' + esc(by) + '">👪 Add as family</button>';
    return out;
  }

  /* ---------- NaijaFlix: made-up Nollywood films, stars and news ---------- */
  var FILMS = [
    { t: 'Lagoon Queen', y: 2026, g: 'Drama', r: 4.6, c: ['#7c3aed', '#f472b6'], cast: ['Adaeze Okoro', 'Tobi Bankole'], dir: 'Kemi Adewale', s: 'A Makoko girl builds a fishing empire and falls for the man who wants her waterfront.' },
    { t: 'Midnight in Surulere', y: 2025, g: 'Thriller', r: 4.3, c: ['#111827', '#dc2626'], cast: ['Femi Ajayi', 'Ngozi Eze'], dir: 'Chidi Nwosu', s: 'A blackout, a missing bride and one night to find her before the owambe starts.' },
    { t: 'Roomie', y: 2026, g: 'Comedy', r: 4.1, c: ['#f59e0b', '#b91c1c'], cast: ['Bisi Lawal', 'Kunle Ade'], dir: 'Funmi Ojo', s: 'Two best friends, one Lekki apartment and a landlord who will not leave.' },
    { t: 'Danfo Kings', y: 2024, g: 'Action', r: 3.9, c: ['#facc15', '#111827'], cast: ['Segun Ola', 'Halima Musa'], dir: 'Tunde Alabi', s: 'Rival conductors race across Lagos for the last passenger of the night.' },
    { t: 'Aso-Ebi', y: 2025, g: 'Romance', r: 4.4, c: ['#16a34a', '#fde68a'], cast: ['Ngozi Eze', 'Tobi Bankole'], dir: 'Kemi Adewale', s: 'A tailor sews her ex\'s wedding outfit and falls in love with the best man.' },
    { t: 'Japa', y: 2026, g: 'Drama', r: 4.5, c: ['#1d4ed8', '#93c5fd'], cast: ['Adaeze Okoro', 'Segun Ola'], dir: 'Chidi Nwosu', s: 'Three friends, two visas, one decision that will change all their lives.' },
    { t: 'Owambe Wars', y: 2023, g: 'Comedy', r: 3.8, c: ['#db2777', '#fbcfe8'], cast: ['Bisi Lawal', 'Halima Musa'], dir: 'Funmi Ojo', s: 'Two aunties book the same hall on the same Saturday.' },
    { t: 'Third Mainland', y: 2024, g: 'Thriller', r: 4.0, c: ['#0f766e', '#99f6e4'], cast: ['Femi Ajayi', 'Kunle Ade'], dir: 'Tunde Alabi', s: 'Stuck in go-slow on the bridge, a banker has ninety minutes to stop a fraud.' }
  ];
  function poster(f) { return '<div class="nf-poster" style="--p1:' + f.c[0] + ';--p2:' + f.c[1] + '"><b>' + esc(f.t) + '</b><small>' + f.y + '</small></div>'; }
  function naijaFlixView() {
    var tab = ui.flixTab || 'movies', body = '', stars = function (r) { return '⭐ ' + r.toFixed(1); };
    var actors = {}; FILMS.forEach(function (f) { f.cast.forEach(function (a) { (actors[a] = actors[a] || []).push(f.t); }); });
    if (tab === 'movies') body = FILMS.map(function (f) { return '<div class="nf-row">' + poster(f) + '<div><b>' + esc(f.t) + '</b><small>' + f.y + ' · ' + f.g + ' · ' + stars(f.r) + '</small><p>' + esc(f.s) + '</p></div></div>'; }).join('');
    else if (tab === 'actors') body = Object.keys(actors).map(function (a) { return '<div class="nf-row"><span class="nf-av">' + a.split(' ').map(function (w) { return w[0]; }).join('') + '</span><div><b>' + esc(a) + '</b><small>' + actors[a].map(esc).join(' · ') + '</small></div></div>'; }).join('');
    else if (tab === 'ratings') body = FILMS.slice().sort(function (a, b) { return b.r - a.r; }).map(function (f, i) { return '<div class="nf-row"><span class="nf-rank">' + (i + 1) + '</span><div><b>' + esc(f.t) + '</b><small>' + stars(f.r) + ' · ' + f.g + '</small></div></div>'; }).join('');
    else if (tab === 'cast') body = FILMS.map(function (f) { return '<div class="nf-row"><div><b>' + esc(f.t) + '</b><small>Director: ' + esc(f.dir) + ' · Starring ' + f.cast.map(esc).join(' and ') + '</small></div></div>'; }).join('');
    else if (tab === 'collections') { var by = {}; FILMS.forEach(function (f) { (by[f.g] = by[f.g] || []).push(f); }); body = Object.keys(by).map(function (g) { return '<b class="nf-col">' + esc(g) + '</b><div class="nf-strip">' + by[g].map(poster).join('') + '</div>'; }).join(''); }
    else body = ['🎬 “Lagoon Queen” tops the box office for a third week.', '🏆 Adaeze Okoro wins Best Actress at the Eko Screen Awards.', '📽️ “Japa” opens this Friday in cinemas across Lagos, Abuja and Accra.', '🎟️ Student nights: half price tickets every Tuesday.'].map(function (n) { return '<div class="nf-row"><div><b>' + n + '</b></div></div>'; }).join('');
    return '<div class="section"><div class="nf-hero"><div class="nf-top"><span class="nf-logo">N</span><b>Nollywood in your pocket</b></div><p>Discover Nollywood: films, stars, stories and more. All in one place.</p><div class="nf-strip">' + FILMS.slice(0, 3).map(poster).join('') + '</div></div>' +
      '<div class="nf-tabs">' + [['movies', '🎬 Movies'], ['actors', '🕺 Actors'], ['ratings', '⭐ Ratings'], ['cast', '🍿 Cast & Crew'], ['collections', '📚 Collections'], ['news', '📰 News']].map(function (t) { return '<button type="button" class="' + (tab === t[0] ? 'on' : '') + '" data-flix="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div class="nf-body">' + body + '</div>' +
      '<p class="note">All films and stars are made up. Watch at a cinema in your city:</p></div>' +
      actsApp('🎟️ Showing near you', 'Cinemas and screenings in this city.', function (a) { return /cinema|film|movie|screening/i.test(a.label); });
  }

  /* ---------- My Ads: billboards and Sea Plots in one place ---------- */
  function myAdsView() {
    var wk = L.price(S, D.BILLBOARD_RENT) * D.AD_PLANS.week.mult, mp = online.db ? myPicture() : { approved: null, live: null };
    var mine = '';
    if (mp.live) mine += '<div class="fm-row"><span>📢 On air at ' + esc(boardName(mp.live.board)) + '</span><span class="gain">' + Math.max(1, Math.round((mp.live.until - Date.now()) / 3600e3)) + 'h left</span></div>';
    else if (mp.approved) mine += '<div class="fm-row"><span>✅ Picture approved for ' + esc(boardName(mp.approved.board)) + '</span></div>';
    return '<div class="section"><div class="ads-hero"><b>Promote your business</b><small>Every player sees it, and tapping it opens your link.</small><div class="ads-pick">' +
      '<button type="button" class="ads-c" id="ads-board" data-adsboard="1"><span>📢</span><b>Book a billboard</b><small>' + N(Math.round(wk / 1000) * 1000) + ' for 7 days</small></button>' +
      '<button type="button" class="ads-c" id="ads-sea" data-tab="map" data-seaopen="1"><span>🌊</span><b>Rent a Sea Plot</b><small>' + N(D.SEA.rent) + ' a plot, 7 days</small></button></div></div>' +
      '<h3 class="fm-h">Your ads</h3>' + (mine ? '<div class="fm-list">' + mine + '</div>' : '<p class="note ads-empty">You don\'t have any ads yet. Book one above and it shows up here, where you can change its picture any time.</p>') + '</div>';
  }

  /* ---------- the global feed: what is happening across Lasgidi right now ---------- */
  function feedView() {
    var items = [];
    (online.spaces || []).forEach(function (x) { items.push({ i: '🎙️', t: nameOf(x.host) + ' is live in a Space: “' + x.t + '” · ' + x.who.length + ' listening', a: 'data-spacejoin="' + x.id + '"' }); });
    (online.peerList || []).slice(0, 30).forEach(function (p) { var where = D.DISTRICTS[p.d] ? D.DISTRICTS[p.d].name : ''; if (p.party) items.push({ i: '🎉', t: nameOf(p.by) + ' is throwing a party in ' + where }); else if (p.act && ACTIVITIES[p.act]) items.push({ i: '📍', t: nameOf(p.by) + ' is ' + ACTIVITIES[p.act] + ' in ' + where }); else items.push({ i: '📍', t: nameOf(p.by) + ' is in ' + where }); });
    (rawFame || []).slice(-8).reverse().forEach(function (r) { var raw = r.raw || {}; if (typeof raw.name === 'string') { var c = CH.clean(raw.name.slice(0, 30)); if (c.ok) items.push({ i: '🏆', t: c.text + ' posted a life to the Hall of Fame' }); } });
    S.log.filter(function (l) { return l.kind !== 'info'; }).slice(0, 6).forEach(function (l) { items.push({ i: '🗞️', t: l.text, mine: true }); });
    var ev = L.lagoonShow ? L.lagoonShow(S) : null; if (ev && ev.live) items.unshift({ i: '🎆', t: 'Eko Lagoon Lights is on now: ' + ev.act });
    return '<div class="section"><h3>🌍 Lasgidi feed</h3><p class="note">Live from every player and city. ' + (online.room ? (online.others || 0) + ' other players online.' : 'Other players show here when you are online.') + '</p><div class="feed">' +
      (items.length ? items.map(function (x) { return '<div class="feed-i' + (x.mine ? ' mine' : '') + '"' + (x.a ? ' role="button" tabindex="0" ' + x.a : '') + '><span>' + x.i + '</span><p>' + esc(x.t) + '</p></div>'; }).join('') : '<p class="note">Quiet right now.</p>') + '</div></div>' + newsView();
  }

  /* ---------- Contacts: Mummy, find a player, and everyone you've met ---------- */
  var MET_KEY = 'lasgidi.met.v1';
  function metList() { var m = readJSON(MET_KEY, {}) || {}; (online.peerList || []).forEach(function (p) { if (S && p.d === S.loc && !m[p.by]) m[p.by] = Date.now(); }); Object.keys(online.chats || {}).forEach(function (k) { if (!m[k]) m[k] = Date.now(); }); var keys = Object.keys(m); if (keys.length > 200) keys.sort(function (a, b) { return m[a] - m[b]; }).slice(0, keys.length - 200).forEach(function (k) { delete m[k]; }); writeJSON(MET_KEY, m); return m; }
  var MUMMY = ['My child, have you eaten today?', 'Don\'t forget to pray before you sleep o.', 'Your father says hello. When are you coming home?', 'I hope you are not spending all your money on Owambe.', 'Take care of yourself in that Lagos. Call me on Sunday.', 'Have you seen someone you want to marry? I am not getting younger o!'];
  function contactsView() {
    var met = metList(), q = (ui.contactQ || '').trim().toLowerCase().replace(/^@/, ''), online0 = {}; (online.peerList || []).forEach(function (p) { online0[p.by] = p; });
    var ids = Object.keys(met).filter(function (id) { return id !== online.me && !online.muted[id]; });
    if (q) { var pool = {}; ids.forEach(function (i) { pool[i] = 1; }); (online.residents || []).forEach(function (r) { pool[r.id] = 1; }); Object.keys(online0).forEach(function (i) { pool[i] = 1; }); ids = Object.keys(pool).filter(function (id) { return id !== online.me && (handleOf(id) + ' ' + nameOf(id)).toLowerCase().indexOf(q) >= 0; }); }
    ids.sort(function (a, b) { return (online0[b] ? 1 : 0) - (online0[a] ? 1 : 0) || (met[b] || 0) - (met[a] || 0); });
    var rel = function (id) { var m = myLinks(), t = theirLinks(id); if (m.bae.indexOf(id) >= 0 && t.bae.indexOf(online.me) >= 0) return '💞 Bae'; if (m.fam[id] && t.fam[online.me]) return '👪 ' + REL[m.fam[id]]; return (online.chats[id] || []).length ? 'Friend' : 'Stranger'; };
    var row = function (id) { var on = !!online0[id]; return '<div class="ct-row"><span class="ct-av">' + (photoImg(id) || '🙂') + (on ? '<i class="dot-live"></i>' : '') + '</span><div><b>' + esc(handleOf(id)) + '</b><small>' + rel(id) + (on && D.DISTRICTS[online0[id].d] ? ' · in ' + esc(D.DISTRICTS[online0[id].d].name) : ' · offline') + '</small></div>' + (on && !familyOn() ? '<button type="button" class="ct-talk' + (ui.listening && ui.talkTo === id ? ' live' : '') + '" data-talkto="' + esc(id) + '" aria-label="Talk to ' + esc(handleOf(id)) + '">' + (ui.listening && ui.talkTo === id ? '🔴' : '🎤') + '</button>' : '') + (on ? '<button type="button" class="ct-chat" data-chatopen="' + esc(id) + '" aria-label="Chat with ' + esc(handleOf(id)) + '">💬</button>' : '<span class="muted ct-off">offline</span>') + '</div>'; };
    // Everyone online right now, wherever they are in the game (not just people you've met).
    var liveIds = Object.keys(online0).filter(function (id) { return id !== online.me && !online.muted[id]; }).sort(function (a, b) { return handleOf(a).localeCompare(handleOf(b)); });
    var liveBox = q ? '' : '<h4 class="st-h">🟢 Live now · ' + (liveIds.length + (online.me ? 1 : 0)) + '</h4>' + (liveIds.length ? liveIds.slice(0, 100).map(row).join('') + (liveIds.length > 100 ? '<p class="note">and ' + (liveIds.length - 100) + ' more</p>' : '') : '<p class="note">' + (online.room ? 'Only you are online right now.' : 'Live players show here when online play is on.') + '</p>');
    if (!q) ids = ids.filter(function (id) { return !online0[id]; });
    return '<div class="section ct">' +
      '<div class="ct-row ct-mum"><span class="ct-av">👵🏾</span><div><b>Mummy</b><small>' + (ui.mumSaid ? '“' + esc(ui.mumSaid) + '”' : 'Always picks up') + '</small></div><button type="button" class="ct-call" data-callmum="1" aria-label="Call Mummy">📞</button></div>' +
      '<h4 class="st-h" aria-level="3">Find a player</h4><input id="contact-q" class="ct-q" placeholder="Search by username, e.g. @tobi" value="' + esc(ui.contactQ || '') + '" autocomplete="off">' +
      liveBox + '<h4 class="st-h">' + (q ? 'Results' : 'Players you\'ve met') + '</h4>' +
      (ids.length ? ids.slice(0, 80).map(row).join('')
        : '<p class="note">' + (q ? 'No player called that. They show here once they have played online.' : online.room ? 'Players you meet in your area, and anyone you chat with, show up here.' : 'Players show here when online play is on.') + '</p>') + '</div>';
  }

  /* ---------- Gidi Bet: made-up leagues every 4 game hours, High-Low, and the casino's roulette (18+, game money only) ---------- */
  function gidiBetView() {
    if (familyOn()) return '<div class="section"><h3>⚽ Gidi Bet</h3><p class="note">Gidi Bet is off in Family mode.</p></div>';
    if (!(S.rules >= 48)) return '<div class="section"><h3>⚽ Gidi Bet</h3><p class="note">Gidi Bet opens in new lives.</p></div>';
    var I = L.betInfo(S), tab = ui.betTab || 'football', lg = ui.betLeague || 'all', sel = ui.betSel;
    var h = Math.floor(I.next / 60), mn = I.next % 60, nextAt = (L.hour(S) + h + (mn ? 1 : 0)) % 24;
    var head = '<div class="gb-tabs">' + [['football', '⚽ Football'], ['hilo', '🃏 High-Low'], ['roulette', '🎡 Roulette']].map(function (t) { return '<button type="button" class="' + (tab === t[0] ? 'on' : '') + '" data-bettab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>';
    var body = '';
    if (tab === 'football') {
      body = '<div class="gb-next"><div><b>Next results at ' + pad(Math.floor(((S.t + I.next) % 1440) / 60)) + ':00</b><small>Every 4 game hours: midnight, 4 AM, 8 AM, noon, 4 PM, 8 PM. Teams only play their own league.</small></div><span>in ' + h + 'h ' + pad(mn) + 'm</span></div>' +
        '<div class="gb-chips">' + [['all', '🌍 All leagues']].concat(L.BET_LEAGUES.map(function (x) { return [x.id, x.name]; })).map(function (c) { return '<button type="button" class="' + (lg === c[0] ? 'on' : '') + '" data-betleague="' + c[0] + '">' + esc(c[1]) + '</button>'; }).join('') + '</div>';
      L.BET_LEAGUES.forEach(function (Lg) { if (lg !== 'all' && lg !== Lg.id) return; body += '<h4 class="st-h">' + esc(Lg.name) + '</h4>' + I.fixtures.filter(function (m) { return m.league === Lg.id; }).map(function (m) {
        return '<div class="gb-match"><b>' + esc(m.home) + ' v ' + esc(m.away) + '</b><div class="gb-odds">' + ['Home', 'Draw', 'Away'].map(function (lb, k) { var on = sel && sel.m === m.id && sel.k === k; return '<button type="button" class="' + (on ? 'on' : '') + '" data-betpick="' + m.id + ':' + k + '">' + lb + ' ' + m.odds[k].toFixed(2) + '</button>'; }).join('') + '</div>' +
          (sel && sel.m === m.id ? '<div class="gb-slip"><input id="bet-stake" type="number" min="100" max="' + Math.min(I.max, I.left) + '" step="100" value="' + (ui.betStake || 1000) + '"><button type="button" class="btn sm go" data-betplace="1">Place bet</button><small>Win ' + N(Math.round((ui.betStake || 1000) * m.odds[sel.k])) + ' on ' + ['a home win', 'a draw', 'an away win'][sel.k] + '</small></div>' : '') + '</div>'; }).join(''); });
    } else if (tab === 'hilo') {
      body = '<div class="gb-hilo"><div class="gb-card">' + (ui.hlCard ? ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][ui.hlCard - 1] : '?') + '</div><p>Will the next card be <b>higher</b> or <b>lower</b> than 7? A 7 and the house wins. Pays 2×.</p><input id="hl-stake" type="number" min="100" max="' + Math.min(I.max, I.left) + '" step="100" value="' + (ui.betStake || 1000) + '"><div class="inline"><button type="button" class="btn go" data-hilo="hi">⬆ Higher</button><button type="button" class="btn" data-hilo="lo">⬇ Lower</button></div></div>';
    } else {
      var cas = D.PLACES.filter(function (p) { return /casino/i.test(p.id + p.name) && L.districtCity(p.district) === L.cityOf(S); })[0];
      body = '<div class="gb-hilo"><div class="gb-card">🎡</div><p>Roulette is played at the casino, on the table.</p>' + (cas ? '<button type="button" class="btn go" data-tab="map" data-place="' + cas.id + '">Go to ' + esc(cas.name) + '</button>' : '<p class="note">No casino in this city.</p>') + '</div>';
    }
    var mine = I.open.map(function (b) { return '<div class="gb-bet"><span>' + esc(b.label) + ' · ' + ['Home', 'Draw', 'Away'][b.pick] + ' @' + b.odds + '</span><b>' + N(b.stake) + '</b><small>pending</small></div>'; }).concat(I.done.slice().reverse().slice(0, 8).map(function (b) { return '<div class="gb-bet ' + (b.win ? 'won' : 'lost') + '"><span>' + esc(b.label) + (b.hl ? ' · ' + (b.pick === 'hi' ? 'Higher' : 'Lower') : ' · ' + ['Home', 'Draw', 'Away'][b.pick]) + '</span><b>' + (b.win ? '+' + N(b.paid) : '−' + N(b.stake)) + '</b></div>'; })).join('');
    return '<div class="section gb"><h3>⚽ Gidi Bet</h3>' + head + body + (mine ? '<h4 class="st-h">Your bets</h4>' + mine : '') +
      '<p class="note gb-rg">18+ · Game money only, never real money. Stakes up to ' + N(I.max) + (I.nocap ? ', no daily limit.' : ', ' + N(I.left) + ' left today.') + ' The house always has an edge: bet for fun, never to make money.</p></div>';
  }

  // Pay Index: what every job pays at each rank, in your city first.
  function payIndexView() {
    var here = L.cityOf(S), rows = Object.keys(D.CAREERS).map(function (k) { return { k: k, C: D.CAREERS[k], c: L.districtCity(D.CAREERS[k].district) }; }).filter(function (r) { return !(r.C.rules > S.rules); })
      .sort(function (a, b) { return (a.c === here ? 0 : 1) - (b.c === here ? 0 : 1) || b.C.pay[b.C.pay.length - 1] - a.C.pay[a.C.pay.length - 1]; });
    return '<div class="section"><h3>💹 Pay Index</h3><p class="note">Pay per shift at every rank (before tax). Money is 70% easier now: shifts pay more than this when you work them.</p><div class="list">' + rows.map(function (r) {
      return '<div class="item"><div><h3>' + esc(r.C.name) + ' <span class="muted">· ' + esc(D.CITIES[r.c] ? D.CITIES[r.c].name : r.c) + '</span></h3><div class="meta">' + r.C.titles.map(function (t, i) { return '<span>' + esc(t) + ' ' + N(L.price(S, r.C.pay[i])) + '</span>'; }).join('') + '</div></div></div>';
    }).join('') + '</div><div class="inline"><button class="btn sm go" id="pi-jobs" data-app="jobs">💼 Find a job</button></div></div>';
  }
  function moreAppView(app) {
    var P = function (x) { return '<div class="panel-b">' + x + '</div>'; };
    switch (app) {
      case 'support': return P(guideView() + ideasView());
      case 'tickets': return P(festCard('ev') + eventsView());
      case 'family': return P(familyAppView());
      case 'fixam': case 'assurance': case 'staff': return houseTab();
      case 'dokita': return P(healthView());
      case 'contacts': return P(contactsView());
      case 'linkup': case 'give': return P(peopleView());
      case 'payindex': return P(payIndexView());
      case 'flix': return P(naijaFlixView());
      case 'glow': return P(actsApp('💄 Glow Beauty', 'Salons, barbers, nails and spa days near you.', function (a) { return /salon|hair|barb|nail|makeup|spa|braid|glam|beauty/i.test(a.label + ' ' + (a.special || '')); }));
      case 'spaces': return P(spacesView());
      case 'ads': return P(myAdsView());
      case 'gidibet': return P(gidiBetView());
      case 'feed': return P(feedView());
      case 'hangout': return P(roomNightsView() + actsApp('🧺 Hangout', 'Places to chill with people in this city.', function (a) { return a.fx && a.fx.social > 0 && !a.gig; }));
      case 'chop': return P(actsApp('🛵 ChopDash', 'Food spots in this city. Go there to eat.', function (a) { return a.fx && a.fx.hunger > 0 && !a.gig; }));
      case 'boutique': return P(lagosianView());
      case 'gadgets': return P(shopView());
      case 'richlist': return P(fameView() || '<div class="section"><h3>👑 Rich List</h3><p class="note">The richest lives everyone has shared. It works when you are online.</p></div>');
      case 'invite': return P('<div class="section"><h3>🔗 Invite friends</h3><p class="note">Share the game and your life story.</p>' + shareBlock() + '</div>');
      case 'invest': return P(stocksView() + assetsView());
      case 'hustle': return P(actsApp('🧰 Hustle', 'Side gigs in this city, once a day each.', function (a) { return !!a.gig; }));
      case 'busco': case 'company': return P(assetsView());
      case 'police': return P(actsApp('🚓 Police', 'Police stations and what you can do there.', function (a) { return /police|station|report|bail|statement/i.test(a.label); }));
      case 'court': return P(actsApp('⚖️ Court', 'Courts, lawyers and cases in this city.', function (a) { return /court|lawyer|case|judge|affidavit|tribunal/i.test(a.label); }));
    }
    return null;
  }
  var APPS_SEEN = 'lasgidi.appsseen.v1';
  function appsSeen() { return readJSON(APPS_SEEN, {}); }
  // The phone's "out now" banner: this week's letter hunt.
  function huntBanner() {
    var h = huntNow(), st = huntState();
    return '<button type="button" class="ph-promo" id="ph-promo" data-app="hunt" style="--hc:' + h.color + '"><span class="ph-promo-l">' + esc(h.title.charAt(0)) + '</span><span><b>' + esc(h.title) + ' is out now</b><small>' + esc(h.artist) + ' · find the five letters</small></span><span class="ph-promo-b">Hunt ' + st.found.length + '/' + h.pieces.length + '</span></button>';
  }
  // News: what has happened to you lately and what is on this month.
  // A festival act this life can join, in this city (rules gates as the engine's festivalActions).
  function festOk(a, pid) { var pl = D.PLACES.filter(function (x) { return x.id === pid; })[0]; return (!a.fw || S.rules >= 51) && (!a.minRules || S.rules >= a.minRules) && (!pl || L.districtCity(pl.district) === L.cityOf(S)); }
  function newsView() {
    var items = S.log.slice(0, 14), m = L.monthIndex(S), fest = [];
    Object.keys(D.FESTIVALS).forEach(function (pid) { D.FESTIVALS[pid].forEach(function (a) { if (S.rules >= 18 && festOk(a, pid) && a.when && a.when.months && a.when.months.indexOf(m) >= 0) fest.push(a.label + ' · ' + placeName(pid)); }); });
    return '<div class="section"><div class="inline" style="justify-content:space-between"><h3>📰 News</h3>' + (window.speechSynthesis ? '<button type="button" class="btn sm ghost" id="news-read" data-newsread="1">🔊 Read the news aloud</button>' : '') + '</div>' + (fest.length ? '<div class="gist-hot"><b>🔥 On this month</b>' + fest.slice(0, 4).map(function (f) { return '<p>' + esc(f) + '</p>'; }).join('') + '</div>' : '') +
      '<div class="list">' + items.map(function (l) { return '<div class="item gist-item"><div><h3>' + esc(l.text) + '</h3></div></div>'; }).join('') + '</div></div>';
  }
  // Music: the three in-game singles, made in your browser (sound must be on).
  function musicView() {
    var playing = window.LasgidiMusic && window.LasgidiMusic.playing(), h0 = huntNow();
    return '<div class="section"><h3>🎧 Music</h3><p class="note">Original tracks made in your browser, nothing copied. Turn 🔊 sound on to listen.</p><div class="list">' + D.HUNTS.map(function (h) {
      return '<div class="item"><div><h3>' + esc(h.title) + ' <span class="muted">· ' + esc(h.artist) + '</span></h3><div class="meta"><span>' + (h.style === 'highlife' ? 'Highlife' : 'Afrobeats') + '</span>' + (h.id === h0.id ? '<span>This week\'s letter hunt</span>' : '') + '</div></div><button class="btn sm go" id="music-' + h.id + '" data-musicplay="' + h.id + '">▶ Play</button></div>';
    }).join('') + '</div>' + (playing ? '<p class="note">Now playing: ' + esc(playing) + '. <button class="btn sm ghost" id="music-stop" data-musicplay="stop">■ Stop</button></p>' : '') + '</div>';
  }
  // Calendar: festivals and dated events this month, at their places.
  function calendarView() {
    var m = L.monthIndex(S), rows = [];
    var add = function (pid, a) { if (a.fw && (!(S.rules >= 51) || !a.event)) return; if (a.minRules && !(S.rules >= a.minRules)) return; if (!a.when || (a.when.months && a.when.months.indexOf(m) < 0) || !(a.event || a.fest || a.dec)) return; rows.push({ a: a, where: pid }); };
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) { if (L.districtCity(d) !== L.cityOf(S)) return; D.PLACE_ACTIONS[d].forEach(function (a) { if (!a.retired) add(D.DISTRICTS[d].name, a); }); });
    if (S.rules >= 18) Object.keys(D.FESTIVALS).forEach(function (pid) { D.FESTIVALS[pid].forEach(function (a) { if (festOk(a, pid)) add(placeName(pid), a); }); });
    var wk = function (w) { var p = []; if (w.wk) p.push(w.wk.map(function (k) { return ['1st', '2nd', '3rd', 'last'][k]; }).join('/') + ' week'); if (w.days) p.push(w.days.map(function (d) { return D.DAYS[d]; }).join('/')); if (w.from != null) p.push(pad(w.from) + ':00–' + pad(w.to) + ':00'); return p.join(' · '); };
    return '<div class="section"><h3>📅 ' + esc(D.MONTHS[m]) + ' in ' + esc(D.CITIES[L.cityOf(S)].name) + '</h3>' + (rows.length ? '<div class="list">' + rows.slice(0, 30).map(function (r) { return '<div class="item"><div><h3>' + esc(r.a.label) + '</h3><div class="meta"><span>' + esc(r.where) + '</span><span>' + esc(wk(r.a.when)) + '</span></div></div></div>'; }).join('') + '</div>' : '<p class="note">Nothing special this month. What\'s on has the weekly shows.</p>') + '</div>';
  }
  // A list of place acts matching a test, wherever they are in this city, with Do or Go there.
  function actsApp(title, note, test) {
    var here = L.availableActions(S), rows = [];
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) { if (L.districtCity(d) !== L.cityOf(S)) return; D.PLACE_ACTIONS[d].forEach(function (a) { if (!a.retired && test(a) && familyAct(a)) rows.push({ a: a, d: d }); }); }); // Family mode: no bars, shisha or clubs
    return '<div class="section"><h3>' + title + '</h3><p class="note">' + esc(note) + '</p>' + (rows.length ? '<div class="list">' + rows.map(function (r) {
      var av = here.filter(function (x) { return x.id === r.a.id; })[0];
      return '<div class="item"><div><h3>' + esc(r.a.label) + '</h3><div class="meta"><span>' + esc(D.DISTRICTS[r.d].name) + '</span>' + (r.a.cost ? '<span class="cost num">' + N(L.price(S, r.a.cost)) + '</span>' : '') + '</div></div>' +
        (av ? '<button class="btn sm go" id="aa-' + r.a.id + '" data-act="' + r.a.id + '"' + (av.disabled ? ' disabled title="' + esc(av.disabled) + '"' : '') + '>Do</button>' : '<button class="btn sm ghost" id="aa-go-' + r.a.id + '" data-tripto="' + r.d + '" data-tab="map">Go there</button>') + '</div>';
    }).join('') + '</div>' : '<p class="note">Nothing like that in this city.</p>') + '</div>';
  }
  function healthView() {
    var sick = S.sick, n = S.needs;
    return '<div class="section"><h3>🩺 Health</h3>' + (sick ? '<p class="why">🦟 You have ' + esc(sick.kind) + '. ' + (sick.drugs ? 'You are taking drugs: rest and it will pass.' : 'Buy drugs at a chemist before it gets worse.') + '</p>' : '<p class="note">No sickness right now. Light at home and a mosquito net keep malaria away.</p>') +
      '<p class="note">Energy ' + Math.round(n.energy) + ' · belle ' + Math.round(n.hunger) + ' · hygiene ' + Math.round(n.hygiene) + ' · calm ' + Math.round(100 - (n.stress || 0)) + '. Health plans (HMO) are in Home → Health.</p></div>' +
      actsApp('💊 Chemists and clinics', 'Where to get treated in this city.', function (a) { return /chemist|drug|clinic|hospital|doctor|malaria|check-?up|pharmac/i.test(a.label + ' ' + (a.special || '')); });
  }
  function rideView() {
    var here = L.availableActions(S).filter(function (a) { return a.special === 'ridehail' || /ride-hail|ride hail|drive for/i.test(a.label); });
    return '<div class="section"><h3>🚕 Ride</h3><p class="note">To go somewhere, pick a place on the map: its card shows every way to get there and the fare. With your own car you can also drive for a ride-hail app.</p>' +
      (here.length ? '<div class="list">' + here.map(function (a) { return '<div class="item"><div><h3>' + esc(locText(a.label)) + '</h3><div class="meta"><span>' + esc(a.note || '') + '</span></div></div><button class="btn sm go" id="ride-' + a.id + '" data-act="' + a.id + '"' + (a.disabled ? ' disabled title="' + esc(locText(a.disabled)) + '"' : '') + '>Drive</button></div>'; }).join('') + '</div>' : '<p class="note">Buy a car (Dealers) to drive for a ride-hail app.</p>') +
      '<div class="inline"><button class="btn sm go" id="ride-map" data-tab="map">🗺️ Open the map</button><button class="btn sm ghost" id="ride-travel" data-app="travel">✈️ Other cities</button></div></div>';
  }
  // Every festival, match and concert in every city, with when it is on.
  var GUIDE = [
    ['🧭', 'Survive the week', 'Eat, sleep and bathe, and keep stress down. Rent is due every Friday at noon. The advisor on the Do tab suggests your next move.', 'tab', 'do'],
    ['💼', 'Earn', 'Get a job (Phone → Jobs), work shifts, and take side gigs where you are. Ride-hail if you own a car. Money is hard on purpose: taxes, levies and January sapa.', 'app', 'jobs'],
    ['🎮', 'Mini-games', 'Danfo Run at Ojuelegba, hawking in the Oshodi go-slow, and the Saturday owambe dance-off. All pay capped amounts into your life.', 'app', 'games'],
    ['🏦', 'Save and invest', 'Savings, treasury bills, the stock exchange, an online shop, businesses and property. Watch the fees.', 'app', 'bank'],
    ['🗺️', 'Explore', 'Three cities. Zoom the map (pinch, wheel or ⛶ full screen), tap places, and hunt the daily gems. Away from home, book a guest house, hotel or short-let for the night. The rainy season slows the roads.', 'tab', 'map'],
    ['🌊', 'Sea Plots', 'Buy a block of plots in the Atlantic and put your picture on it for every player to see, after an editor checks it.', 'sea', ''],
    ['🏠', 'Home life', 'Furnish your home, hire staff, adopt pets, take a health plan, and host parties (with a decorator) that online friends can join.', 'tab', 'home'],
    ['📸', 'Fame', 'Grow followers for brand deals, post your life to the Hall of Fame, and take chieftaincy titles.', 'app', 'creator'],
    ['🗺️', 'Sightseeing', 'Lekki Conservation Centre, the Lekki art gallery, Tarkwa Bay, Freedom Park, the National Museum, Kalakuta, Badagry and more, grouped by area. Visit 8 to become a Lagos explorer.', 'app', 'sights'],
    ['🏅', 'Sports', 'Football from the street to the NPFL, basketball, boxing, tennis, golf, polo, e-sports, ayo olopon and more. Play 8 sports to become an All-rounder, and win tournament prizes.', 'app', 'sports'],
    ['🎖️', 'NYSC', 'After your UNILAG degree, register for the service year: three camp days in Kubwa, Abuja, then 12 weeks at your posting with CDS every Thursday and a monthly allawee.', 'app', 'nysc'],
    ['✈️', 'The end', 'Pass IELTS, save ₦15m proof of funds and japa from Ikeja airport to complete a life. Or play forever.', 'app', 'travel']
  ];
  function guideView() {
    return '<div class="section" style="padding-top:0"><h3>❓ How to play Lasgidi</h3><p class="note">📖 Every place, career, home, recipe and festival is in the <a href="https://lasgidiapp.pages.dev/guide.html" target="_blank" rel="noopener">full game guide</a>.</p><div class="list">' + GUIDE.map(function (g, i) {
      var btn = g[3] === 'tab' ? '<button class="btn sm ghost" id="guide-' + i + '" data-tab="' + g[4] + '">Open</button>' : g[3] === 'app' ? '<button class="btn sm ghost" id="guide-' + i + '" data-app="' + g[4] + '">Open</button>' : '<button class="btn sm ghost" id="guide-' + i + '" data-seaopen="1" data-tab="map">Open</button>';
      return '<div class="item"><div><h3>' + g[0] + ' ' + esc(g[1]) + '</h3><div class="act-note">' + esc(g[2]) + '</div></div>' + btn + '</div>';
    }).join('') + '</div>' + safetyCard() + '<p class="note">Number keys switch tabs; A does the top suggestion. Your game saves in this browser. Copy the save code on the Me tab to move devices.</p>' + slangView() + '</div>';
  }
  // Your profile photo: uploaded for review, shown to others only once an editor approves it.
  function photoView() {
    if (!online.db || !online.me) return '<div class="section"><h3>📷 Your photo</h3><p class="note">Add a photo so other players can recognise you. Photos are shared through the game\'s board, so they work when you are online.</p></div>';
    var mine = online.photos[online.me], off = !!online.photoOff[online.me], rv = online.myPhotoReview;
    var status = rv && !rv.status ? '⏳ Your new photo is waiting for an editor.' : rv && rv.status === 'rejected' ? '❌ Your last photo was not approved. Try another.' : mine ? (off ? '🙈 Your photo is hidden from other players.' : '✅ Other players see this photo.') : 'No photo yet: other players see your avatar.';
    var html = '<div class="section photo-sec"><h3>📷 Your photo</h3><div class="photo-row">' + (mine ? '<img class="pphoto lg" alt="Your photo" src="' + mine + '">' : '<div class="pphoto lg ph-empty" aria-hidden="true">🙂</div>') +
      '<div><p class="note">' + status + ' Use a clear photo of your own face: no other people, no contact details. An editor checks every photo before anyone else sees it.</p>' +
      '<div class="inline"><label class="btn sm" for="photo-file">📷 ' + (mine ? 'Change photo' : 'Add a photo') + '</label><input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp" hidden>' +
      (mine ? '<button class="btn sm ghost" id="photo-off" data-photooff="' + (off ? '0' : '1') + '">' + (off ? 'Show my photo' : 'Hide my photo') + '</button>' : '') + '</div>' +
      (online.photoStatus ? '<p class="note">' + esc(online.photoStatus) + '</p>' : '') + '</div></div></div>';
    if (online.canEdit) {
      var q = online.photoreview || [];
      html += '<div class="section"><h3>Review player photos <span class="muted">· ' + q.length + ' waiting</span></h3>' + (q.length ? '<div class="list">' + q.slice(0, 10).map(function (r) {
        return '<div class="item review"><img class="pphoto lg" alt="" src="' + r.raw.img + '"><div><h3>' + esc(nameOf(r.id)) + '</h3><div class="meta"><span>Submitted ' + new Date(r.raw.at || 0).toLocaleString() + '</span></div></div>' +
          '<div class="inline"><button class="btn sm go" id="phok-' + esc(r.id) + '" data-phok="' + esc(r.id) + '" data-seen="' + seenHash(r.raw) + '">Approve</button><button class="btn sm ghost" id="phno-' + esc(r.id) + '" data-phno="' + esc(r.id) + '">Reject</button></div></div>';
      }).join('') + '</div>' : '<p class="note">Nothing to review.</p>') + '</div>';
    }
    return html;
  }
  // Lagos slang labels as chips, each explained on hover/tap (title) and in the Guide.
  function labelChips(ids) {
    if (!ids || !ids.length) return '';
    return '<div class="slang-chips" aria-label="What Lagos calls you">' + ids.map(function (k) { var L2 = D.SLANG[k]; return '<span class="slang" title="' + esc(L2[1]) + '">' + esc(L2[0]) + '</span>'; }).join('') + '</div>';
  }
  function slangView() {
    return '<h3>🗣️ Lagos labels</h3><p class="note">What people call each other. Your own labels show on the Me tab and change as you play.</p><dl class="slang-dl">' +
      Object.keys(D.SLANG).map(function (k) { return '<dt>' + esc(D.SLANG[k][0]) + '</dt><dd>' + esc(D.SLANG[k][1]) + '</dd>'; }).join('') + '</dl>';
  }

  /* ---------- Sightseeing: plan by area, because the traffic is real ---------- */
  var SIGHT_AREAS = [['Lekki and the coast', ['lekki', 'ajah']], ['The Island: Lagos Island, Ikoyi and VI', ['island', 'ikoyi', 'vi']], ['The Mainland and beyond', ['ikeja', 'yaba', 'surulere', 'mushin', 'oshodi', 'festac', 'ikorodu']]];
  function sightsView() {
    var seen = (S.stats && S.stats.sights) || {}, n = Object.keys(seen).length;
    var html = '<div class="section"><h3>🗺️ Sightseeing in Lagos</h3><p class="note">Traffic is heavy, so plan by area: do Lekki one day and the Island the next.' + (S.rules >= 14 ? ' You have visited ' + n + (n < 8 ? ' sights (8 makes you a Lagos explorer).' : ' sights: Lagos explorer!') : '') + '</p>';
    SIGHT_AREAS.forEach(function (area) {
      var rows = [];
      area[1].forEach(function (d) { (D.PLACE_ACTIONS[d] || []).forEach(function (a) { if (a.sight) rows.push({ a: a, d: d, pl: D.PLACES.filter(function (p) { return p.acts.indexOf(a.id) >= 0; })[0] }); }); });
      if (!rows.length) return;
      html += '<h4 class="dl-group">' + esc(area[0]) + '</h4><div class="list">' + rows.map(function (r) {
        var a = r.a, here = S.loc === r.d, open = L.inWindow(S, a.when), sameCity = L.cityOf(S) === 'lagos';
        var btn = here ? (r.pl ? '<button class="btn sm" id="sg-' + a.id + '" data-place="' + r.pl.id + '">Open</button>' : '') : sameCity ? '<button class="btn sm ghost" id="sg-go-' + a.id + '" data-tripto="' + r.d + '" data-tab="map">Go there</button>' : '<button class="btn sm ghost" id="sg-fly-' + a.id + '" data-app="travel">✈️ Lagos</button>';
        return '<div class="item"><div><h3>' + esc(r.pl ? r.pl.icon + ' ' + r.pl.name : a.label) + (seen[a.id] ? ' <span class="gain">✓</span>' : '') + '</h3><div class="meta"><span>' + esc(D.DISTRICTS[r.d].name) + '</span><span>' + esc(whenText(a.when)) + '</span>' + (a.cost ? '<span class="cost num">' + N(L.price(S, a.cost)) + '</span>' : '<span>Free</span>') + (here && open ? '<span class="gain">Open now</span>' : '') + '</div><div class="act-note">' + esc(locText(a.label)) + '</div></div>' + btn + '</div>';
      }).join('') + '</div>';
    });
    return html + '</div>';
  }

  /* ---------- Sports: where to play in Lagos ---------- */
  function sportsView() {
    var played = (S.stats && S.stats.sports) || {}, byGroup = {};
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) { D.PLACE_ACTIONS[d].forEach(function (a) { if (!a.sport) return; var g = D.SPORTS[a.sport][2]; (byGroup[g] = byGroup[g] || []).push({ a: a, d: d }); }); });
    var html = '<div class="section"><h3>🏅 Sports in Lagos</h3><p class="note">Football runs from the street to the NPFL, and there is a game for everyone across the city. You have played ' + Object.keys(played).length + ' of ' + Object.keys(D.SPORTS).length + ' sports' + (Object.keys(played).length < 8 ? ' (8 makes you an All-rounder)' : ': All-rounder!') + '. Tournaments pay a prize if you are good enough.' + (S.stats && S.stats.wins ? ' Wins: ' + S.stats.wins + '.' : '') + '</p>';
    ['Most popular', 'Widely played', 'Traditional and local', 'Emerging'].forEach(function (g) {
      if (!byGroup[g]) return;
      html += '<h4 class="dl-group">' + esc(g) + '</h4><div class="list">' + byGroup[g].map(function (r) {
        var a = r.a, SP = D.SPORTS[a.sport], now = L.inWindow(S, a.when), here = S.loc === r.d, sameCity = L.districtCity(r.d) === L.cityOf(S);
        var go = here ? (now ? '<span class="gain">Open now</span>' : '') : sameCity ? '<button class="btn sm ghost" id="sp-go-' + a.id + '" data-tripto="' + r.d + '" data-tab="map">Go there</button>' : '';
        return '<div class="item"><div><h3>' + SP[1] + ' ' + esc(locText(a.label)) + (played[a.sport] ? ' <span class="gain">✓</span>' : '') + '</h3><div class="meta"><span>' + esc(D.DISTRICTS[r.d].name) + '</span><span>' + esc(whenText(a.when)) + '</span>' + (a.cost ? '<span class="cost num">' + N(L.price(S, a.cost)) + '</span>' : '<span>Free</span>') + (a.compete ? '<span class="gain">Prize ' + N(L.price(S, a.compete.prize)) + '</span>' : '') + '</div></div>' + go + '</div>';
      }).join('') + '</div>';
    });
    return html + '</div>';
  }

  /* ---------- NYSC: the service year ---------- */
  // A button that takes you to a district: a trip in this city, or the Travel app for another city.
  function goBtn(id, d) {
    if (S.loc === d) return '';
    return L.districtCity(d) !== L.cityOf(S) ? '<button class="btn sm ghost" id="' + id + '" data-app="travel">✈️ Travel to ' + esc(D.CITIES[L.districtCity(d)].name) + '</button>'
      : '<button class="btn sm ghost" id="' + id + '" data-tripto="' + d + '" data-tab="map">Go to ' + esc(D.DISTRICTS[d].name) + '</button>';
  }
  function nyscView() {
    var n = L.nyscInfo(S), html = '<div class="section"><h3>🎖️ National Youth Service Corps</h3>';
    if (n.stage === 'locked') return html + '<p class="note">NYSC is for graduates. Enrol at UNILAG (Yaba), attend 30 lectures and graduate, then come back here to register for your service year.</p><div class="inline"><button class="btn sm ghost" id="nysc-yaba" data-tripto="yaba" data-tab="map">Go to Yaba</button></div></div>';
    if (n.stage === 'eligible') return html + '<p class="note">You have a degree, so the service year is next. Registration gets you a call-up letter and a posting to a PPA (place of primary assignment). You do three camp days at Kubwa, Abuja, then 12 weeks of service. The allawee is ' + N(n.allowance) + ' every 4 weeks, as long as you attend 3 of the 4 Thursday CDS meetings.</p>' +
      '<div class="inline"><button class="btn go" id="nysc-register" data-nysc="register"' + (S.cash + S.bank < n.fee ? ' disabled' : '') + '>Register · ' + N(n.fee) + '</button></div></div>';
    var p = n.ppa, ppaCard = '<div class="item"><div><h3>' + p.icon + ' ' + esc(p.name) + '</h3><div class="meta"><span>' + esc(D.DISTRICTS[p.district].name) + ', ' + esc(D.CITIES[L.districtCity(p.district)].name) + '</span><span class="' + (p.pay ? 'gain' : 'muted') + '">' + (p.pay ? N(L.price(S, p.pay)) + ' a day' : 'No stipend') + '</span></div><div class="act-note">' + esc(p.text) + '</div></div></div>';
    if (n.stage === 'callup' || n.stage === 'camp') {
      var dots = ''; for (var i = 0; i < D.NYSC.campDays; i++) dots += '<span class="nysc-dot' + (i < n.campDays ? ' on' : '') + '" aria-hidden="true"></span>';
      return html + '<p class="note">Your call-up letter says: report to the <b>orientation camp in Kubwa, Abuja</b>. The gate is open 05:00 to 20:00. Each camp day ends with a night in the camp hostel.</p>' +
        '<div class="nysc-camp" aria-label="Camp day ' + n.campDays + ' of ' + D.NYSC.campDays + '">' + dots + '<span>Camp day ' + n.campDays + ' of ' + D.NYSC.campDays + '</span></div>' +
        '<div class="inline"><button class="btn go" id="nysc-camp" data-nysc="camp"' + (n.camp ? ' disabled' : '') + '>🎖️ Do a camp day</button>' + goBtn('nysc-go-camp', 'abj_kubwa') + '</div>' + (n.camp ? '<p class="why">' + esc(n.camp) + '.</p>' : '') +
        '<div class="label">Your posting after camp</div><div class="list">' + ppaCard + '</div></div>';
    }
    if (n.stage === 'service') {
      var marks = n.cds.map(function (c, i) { return '<span class="nysc-cds' + (c === true ? ' on' : c === false ? ' miss' : '') + '" title="Week ' + (i + 1) + '">' + (c === true ? '✓' : c === false ? '✗' : '·') + '</span>'; }).join('');
      return html + '<p class="note">Corper wee! You have ' + n.weeksLeft + ' week' + (n.weeksLeft === 1 ? '' : 's') + ' of service left. The next allawee (' + N(n.allowance) + ') comes in ' + n.nextPayIn + ' week' + (n.nextPayIn === 1 ? '' : 's') + ' if your CDS register is signed at least 3 times this month.</p>' +
        '<div class="label">CDS this month (Thursdays, 10:00–14:00)</div><div class="nysc-cdsrow">' + marks + '</div>' +
        '<div class="inline"><button class="btn go" id="nysc-cds" data-nysc="cds"' + (n.cdsWhy ? ' disabled' : '') + '>🤝 Attend CDS</button></div>' + (n.cdsWhy ? '<p class="why">' + esc(n.cdsWhy) + '.</p>' : '') +
        '<div class="label">Your PPA (weekdays, report 08:00–09:59)</div><div class="list">' + ppaCard + '</div>' +
        '<div class="inline"><button class="btn go" id="nysc-work" data-nysc="work"' + (n.work ? ' disabled' : '') + '>' + p.icon + ' Work at your PPA</button>' + goBtn('nysc-go-ppa', p.district) + '</div>' + (n.work ? '<p class="why">' + esc(n.work) + '.</p>' : '') +
        '<p class="note">Allawee paid ' + n.paid + ' time' + (n.paid === 1 ? '' : 's') + (n.withheld ? ', withheld ' + n.withheld : '') + '.</p></div>';
    }
    var off = n.offer && !n.retainWhy ? '<div class="item"><div><h3>💼 Job offer: ' + esc(n.offer.title) + ' · ' + esc(n.offer.name) + '</h3><div class="meta"><span class="gain">' + N(n.offer.pay) + ' a shift to start</span><span>' + nOf(Math.max(0, n.offer.until - L.day(S)), 'days') + ' to accept</span></div></div>' +
      '<button class="btn go" id="nysc-retain" data-nysc="retain">Accept</button></div>' : '<p class="note">' + esc(n.retainWhy) + '.</p>';
    return html + '<div class="nysc-done"><p class="nysc-big">🎖️</p><h3>Certificate of National Service</h3><p class="note">You served at ' + esc(p.name) + ' for ' + n.days + ' PPA day' + (n.days === 1 ? '' : 's') + '. Allawee paid ' + n.paid + ' time' + (n.paid === 1 ? '' : 's') + (n.withheld ? ', withheld ' + n.withheld : '') + '. Corper wee! 🫡</p></div><div class="list">' + off + '</div></div>';
  }

  /* ---------- Town Hall: a weekly vote shared by every player ---------- */
  function townWeek() { return L.challengeId(new Date()); }
  function townQuestion() { var id = townWeek(), n = parseInt(id.slice(-2), 10) + parseInt(id.slice(0, 4), 10) * 53; return D.TOWNHALL[n % D.TOWNHALL.length]; }
  function townTally() {
    var wk = townWeek(), q = townQuestion(), counts = q.a.map(function () { return 0; }), mine = null;
    (online.votes || []).forEach(function (v) {
      var r = v.raw;
      if (!r || r.week !== wk || typeof r.choice !== 'number' || r.choice < 0 || r.choice >= q.a.length || Math.round(r.choice) !== r.choice) return;
      counts[r.choice]++;
      if (v.id === online.me) mine = r.choice;
    });
    return { q: q, counts: counts, total: counts.reduce(function (a, b) { return a + b; }, 0), mine: mine, wk: wk };
  }
  /* ---------- State government: parties, primaries, tickets, campaign, election, Executive Council ---------- */
  var G = window.LasgidiGov;
  function lastWeek() { return L.challengeId(new Date(Date.now() - 7 * 86400000)); }
  function govPhase() { return G.phase(new Date()); }
  var LAGOS_UNITS = (function () { var m = {}; Object.keys(D.DISTRICTS).forEach(function (k) { if (L.districtCity(k) === 'lagos') m[k] = true; }); return m; })();
  function myUnit() { var h = D.HOMES[S.home], d = h && h.district; return d && LAGOS_UNITS[d] ? d : LAGOS_UNITS[S.loc] ? S.loc : 'other'; }
  function unitName(u) { return D.DISTRICTS[u] ? D.DISTRICTS[u].name : 'Outside Lagos'; }
  function govState(wk) {
    var n = G.nominees(online.govrun, online.govparty, online.govprimary, wk);
    return { n: n, e: G.election(n.tickets, online.govvote, wk, LAGOS_UNITS) };
  }
  // The governing ticket this week: last week's election winner.
  function government() {
    var lw = lastWeek(), st = govState(lw), w = st.e.winner;
    if (!w) return null;
    return { gov: w.ticket.id, deputy: w.ticket.deputy, ticket: w.ticket, result: st.e, assembly: st.e.voters, cabinet: G.council(w.ticket.id, online.govcab, online.govconfirm, st.e.voters, townWeek()) };
  }
  function governor() { var g = government(); return g ? { id: g.gov, motto: g.ticket.motto } : null; }
  function partyChip(p) { var P = G.PARTIES[p]; return P ? '<span class="party-chip" style="--pc:' + P.color + '">' + P.icon + ' ' + esc(P.short) + '</span>' : ''; }
  var PHASE_LABEL = { primaries: '🗳️ Party primaries (Mon–Tue)', campaign: '📣 Campaign season (Wed–Fri)', election: '🗳️ Election weekend (Sat–Sun)' };
  // Rules 43: Eko Lagoon Lights on the lagoon off Ikoyi. The chip flies the 3D map to the stage and picks Ikoyi.
  function lagoonLabel(v) { if (!v) return ''; if (v.live) return 'LIVE now: ' + v.act; var m = v.next || 0, d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return 'Next show in ' + (d ? d + 'd ' : '') + h + 'h ' + (m % 60) + 'm'; }
  function lagoonChip() {
    if (!(S.rules >= 43) || L.cityOf(S) !== 'lagos') return '';
    var v = L.lagoonShow(S); return '<button type="button" class="gov-chip lagoon' + (v.live ? ' live' : '') + '" id="lagoon-chip" data-lagoon="1">🎆 ' + esc(D.LAGOON_SHOW.name) + ' · ' + esc(lagoonLabel(v)) + '</button>';
  }
  function lagoonPick() {
    var v = L.lagoonShow(S); clearPicks(); ui.sel = S.loc === D.LAGOON_SHOW.district ? null : D.LAGOON_SHOW.district;
    ui.toasts.push({ msg: '🎆 ' + D.LAGOON_SHOW.name + ': ' + (v.live ? v.act + ' is on now! Watch from the Ikoyi shore (free) or a front-row boat.' : 'Friday and Saturday nights, 20:00 to 23:00, on the lagoon off Ikoyi. This week: ' + v.act + '. ' + lagoonLabel(v) + '.'), ok: true });
    render();
  }
  function govChips() {
    if (L.cityOf(S) !== 'lagos') return '';
    var g = government(), homes = Object.keys(online.homes || {}).length;
    return '<div class="gov-row">' + (online.room ? '<span class="gov-chip live"><i class="pg-live"></i> ' + (online.others + 1) + ' online</span>' : '') +
      '<button type="button" class="gov-chip" id="gov-chip" data-app="govt">🏛️ ' + (g ? 'Gov ' + esc(nameOf(g.gov)) : 'Seat open') + '</button>' +
      '<button type="button" class="gov-chip" id="gov-phase" data-app="govt">' + PHASE_LABEL[govPhase()] + '</button>' +
      '<button type="button" class="gov-chip" id="gov-sea" data-seaopen="1">🌊 Sea Plots</button>' + lagoonChip() +
      '<button type="button" class="gov-chip" id="gov-homes" data-placecat="homes">🏘️ ' + homes + ' home' + (homes === 1 ? '' : 's') + '</button></div>' +
      '<button type="button" class="gov-banner" id="gov-banner" data-app="govt">🏛️ ' + (g ? 'Gov ' + esc(nameOf(g.gov)) + ' & Deputy ' + esc(nameOf(g.deputy)) + ': ' + esc(G.MOTTOS[g.ticket.motto]) : 'No governor yet. Join a party and run in the primaries') + '</button>';
  }

  // The owner's dashboard (view only): how people sign in, who is playing, the richest lives, who governs, the parties,
  // and the safety queues. It only reads what the game already loads; nothing here can change anyone's game.
  // Live numbers: players online now, players to date, visits today and all time (from everyone's residents docs).
  function liveStats() {
    var pc = playerCount(), day = new Date().toISOString().slice(0, 10), vt = 0, vd = 0;
    (online.residents || []).forEach(function (r) { if (!r.visits) return; vt += r.visits.total; if (r.visits.day === day) vd += r.visits.today; });
    if (!(online.residents || []).some(function (r) { return r.id === online.me && r.visits; })) { vt += myVisits.total; vd += myVisits.today; }
    return { now: Math.max(1, pc.now), total: Math.max(1, pc.total), today: Math.max(1, vd), all: Math.max(1, vt) };
  }
  function liveNumbers() {
    var st = liveStats(), ago = online.statsAt ? Math.max(0, Math.round((Date.now() - online.statsAt) / 1000)) : null;
    var card = function (n, label, live) { return '<div class="ln-card"><span class="ln-l">' + (live ? '<i class="dot-live"></i> ' : '') + esc(label) + '</span><b class="num ln-n">' + n.toLocaleString('en') + '</b></div>'; };
    return '<div class="section ln"><div class="ln-head"><b class="ln-title">📈 Lasgidi, live</b><span class="ln-badge">LIVE</span><span class="muted">' + (ago == null ? 'waiting for numbers' : 'updated ' + (ago < 60 ? ago + 's' : Math.round(ago / 60) + 'm') + ' ago') + '</span></div>' +
      '<p class="note">Real numbers from the game. They update as players come and go.</p><div class="ln-grid">' + card(st.now, 'Players online now', true) + card(st.total, 'Players to date') + card(st.today, 'Visits today') + card(st.all, 'Visits all time') + '</div>' +
      '<div class="inline"><button type="button" class="btn sm go" id="ln-share" data-lnshare="1">📣 Share these numbers</button></div></div>';
  }
  function shareLive() {
    var st = liveStats(), text = '📈 Lasgidi live: ' + st.now.toLocaleString('en') + ' playing now · ' + nOf(st.total, 'players', st.total.toLocaleString('en')) + ' to date · ' + nOf(st.today, 'visits', st.today.toLocaleString('en')) + ' today · ' + nOf(st.all, 'visits', st.all.toLocaleString('en')) + ' all time. Make it in Lagos: https://lasgidiapp.pages.dev/';
    var done = function (m) { ui.toasts.push({ msg: m, ok: true }); renderToasts(); };
    try { if (navigator.share) { navigator.share({ text: text }).then(function () { done('Shared.'); }, function () {}); return; } } catch (e) {}
    copyText(text, function () { done('Copied: paste it anywhere.'); }, function () { done(text); });
  }
  function ownerView() {
    var q0 = function (a) { return (a || []).length; };
    // Each number opens where you can see or act on it.
    var OD_GO = { 'online now': 'contacts', 'residents': 'people', 'lives posted': 'fame', 'verified lives': 'fame', 'homes on the map': 'people', 'CVs': 'people',
      'billboard ads live': 'creator', 'boards in use': 'creator', 'picture ads live': 'creator', 'sea plots held': 'creator', 'sponsored posts': 'creator', 'radio slots booked': 'radio', 'ads to review': 'creator',
      'player reports': 'creator', 'photos to review': 'creator', 'sea plots to review': 'creator' };
    var stat = function (n, label, app) { var go = app || OD_GO[label]; return go ? '<button type="button" class="od-stat od-go" data-app="' + go + '"><b class="num">' + n + '</b><span>' + esc(label) + ' ›</span></button>' : '<div class="od-stat"><b class="num">' + n + '</b><span>' + esc(label) + '</span></div>'; };
    var goRow = function (app, cells) { return '<tr class="od-row" data-app="' + app + '" tabindex="0">' + cells + '</tr>'; };
    var cityOfD = function (d) { return d && own(D.DISTRICTS, d) ? L.districtCity(d) : null; };
    var homeCity = function (h) { var x = h && D.HOMES[h]; return x ? cityOfD(x.district) : null; };
    var res = online.residents || [], byCity = {}, live = {};
    res.forEach(function (r) { var c = homeCity(r.home) || 'other'; byCity[c] = (byCity[c] || 0) + 1; });
    (online.peerList || []).forEach(function (p) { var c = cityOfD(p.presence && p.presence.d) || 'other'; live[c] = (live[c] || 0) + 1; });
    var cn = function (c) { return own(D.CITIES, c) ? D.CITIES[c].name : 'Elsewhere'; };
    var html = liveNumbers() + '<div class="section od"><p class="note">🛡️ Only you see this page: it shows only to the game\'s owner and admins. It is view only.</p>';
    // Sign-in
    html += '<details class="od-box" open><summary>🔑 How players sign in</summary><ul class="od-list">' +
      '<li><b>No sign-up:</b> anyone with the link (lasgidiapp.pages.dev) can play. Each device gets an anonymous player id, and saves stay on the device. There is no password or email form in the game.</li>' +
      '<li><b>Names</b> come from the name a player picks in the game and are filtered like chat.</li></ul></details>';
    // Players
    html += '<details class="od-box" open><summary>👥 Players</summary><div class="od-stats">' +
      stat(online.room ? online.others + 1 : 0, 'online now') + stat(res.length, 'residents') + stat((rawFame || []).length, 'lives posted') +
      stat((online.fameAll || []).length, 'verified lives') + stat(Object.keys(online.homes || {}).length, 'homes on the map') + stat(Object.keys(online.cvs || {}).length, 'CVs') + '</div>' +
      '<table class="stmt od-t"><thead><tr><th>City</th><th class="n">Residents</th><th class="n">Online now</th></tr></thead><tbody>' +
      Object.keys(D.CITIES).concat(['other']).filter(function (c) { return byCity[c] || live[c]; }).map(function (c) { return goRow('contacts', '<td>' + esc(cn(c)) + ' ›</td><td class="n num">' + (byCity[c] || 0) + '</td><td class="n num">' + (live[c] || 0) + '</td>'); }).join('') +
      '</tbody></table>' + (res.length || online.room ? '' : '<p class="note">No one has joined online yet.</p>') + '</details>';
    // Live now: everyone online this moment, with chat and talk.
    var liveP = (online.peerList || []).filter(function (p) { return p.by && p.by !== online.me && !online.muted[p.by]; }).sort(function (a, b) { return handleOf(a.by).localeCompare(handleOf(b.by)); });
    html += '<details class="od-box od-live" open><summary>🟢 Live now · ' + liveP.length + '</summary>' + (liveP.length ? '<div class="od-livelist">' + liveP.slice(0, 100).map(function (p) {
      var where = p.d && D.DISTRICTS[p.d] ? D.DISTRICTS[p.d].name + ', ' + cn(cityOfD(p.d)) : 'somewhere in the game';
      return '<div class="ct-row"><span class="ct-av">' + (photoImg(p.by) || '🙂') + '<i class="dot-live"></i></span><div><b>' + esc(handleOf(p.by)) + '</b><small>in ' + esc(where) + '</small></div>' +
        (familyOn() ? '' : '<button type="button" class="ct-talk" data-talkto="' + esc(p.by) + '" aria-label="Talk to ' + esc(handleOf(p.by)) + '">🎤</button>') +
        '<button type="button" class="ct-chat" data-chatopen="' + esc(p.by) + '" aria-label="Chat with ' + esc(handleOf(p.by)) + '">💬' + (online.unread[p.by] ? '<sup>' + online.unread[p.by] + '</sup>' : '') + '</button></div>';
    }).join('') + (liveP.length > 100 ? '<p class="note">and ' + (liveP.length - 100) + ' more</p>' : '') + '</div>' : '<p class="note">' + (online.room ? 'Nobody else is online right now.' : 'Live players show here when online play is on.') + '</p>') + '</details>';
    // Net worth
    var rich = (online.fameAll || []).slice().sort(function (a, b) { return b.worth - a.worth; }).slice(0, 10);
    html += '<details class="od-box" open><summary>💰 Net worth leaders</summary>' + (rich.length ? '<table class="stmt od-t"><thead><tr><th>#</th><th>Player</th><th>City</th><th class="n">Net worth</th></tr></thead><tbody>' +
      rich.map(function (r, i) { return '<tr class="od-row" data-chatopen="' + esc(r.id) + '" tabindex="0"><td>' + (i + 1) + '</td><td>' + esc(nameOf(r.id)) + ' ›</td><td>' + esc(cn(homeCity(r.home))) + '</td><td class="n num">' + N(r.worth) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<p class="note">Only lives that replay to the same result are counted, so these numbers cannot be faked.</p>' : '<p class="note">No verified lives yet.</p>') + '</details>';
    // Politics
    var g = government(), wk = townWeek(), sen = raceOf('sen', lastWeek()), pres = raceOf('pres', lastWeek()), mem = G.members(online.govparty, wk), pc = {};
    Object.keys(mem).forEach(function (k) { pc[mem[k]] = (pc[mem[k]] || 0) + 1; });
    var who = function (id, extra) { return id ? '<b>' + esc(nameOf(id)) + '</b>' + (extra || '') : '<span class="muted">Seat open</span>'; };
    var ballots = (online.govvote || []).filter(function (r) { return G.weekVal(r.raw, wk); }).length, cands = (online.govrun || []).filter(function (r) { return G.weekVal(r.raw, wk); }).length;
    html += '<details class="od-box" open><summary>🏛️ Politics</summary><table class="stmt od-t"><tbody>' +
      '<tr class="od-row" data-app="govt" tabindex="0"><td>Governor of Lagos ›</td><td>' + who(g && g.gov, g ? ' ' + partyChip(g.ticket.party) : '') + '</td></tr>' +
      '<tr class="od-row" data-app="govt" tabindex="0"><td>Deputy Governor ›</td><td>' + who(g && g.deputy) + '</td></tr>' +
      '<tr class="od-row" data-app="govt" tabindex="0"><td>Senator for Lagos ›</td><td>' + who(sen && sen.winner && sen.winner.cand.id, sen && sen.winner ? ' ' + partyChip(sen.winner.cand.party) + ' · ' + nOf(sen.winner.votes, 'votes') : '') + '</td></tr>' +
      '<tr class="od-row" data-app="govt" tabindex="0"><td>President of Nigeria ›</td><td>' + who(pres && pres.winner && pres.winner.cand.id, pres && pres.winner ? ' ' + partyChip(pres.winner.cand.party) + ' · ' + nOf(pres.winner.votes, 'votes') : '') + '</td></tr>' +
      '<tr class="od-row" data-app="govt" tabindex="0"><td>Executive Council ›</td><td>' + (g ? nOf(g.cabinet.length, 'posts') + ' filled' : '<span class="muted">None</span>') + '</td></tr>' +
      '<tr class="od-row" data-app="govt" tabindex="0"><td>This week ›</td><td>' + esc(PHASE_LABEL[govPhase()]) + ' · ' + cands + ' declared · ' + ballots + ' ballots</td></tr></tbody></table>' +
      '<div class="od-parties">' + Object.keys(G.PARTIES).map(function (k) { return '<span>' + partyChip(k) + ' <b class="num">' + (pc[k] || 0) + '</b> member' + ((pc[k] || 0) === 1 ? '' : 's') + '</span>'; }).join('') + '</div></details>';
    // Advertising: what is on the boards, the sea and the radio right now (in-game money only)
    var now = Date.now(), liveAds = (online.ads || []).map(function (d) { return L.checkAd(d.raw, now); }).filter(Boolean);
    var boardsUsed = {}; liveAds.forEach(function (a) { boardsUsed[a.board] = 1; });
    var seaLive = (online.sea || []).filter(function (d) { return d.raw && !seaExpired(d.raw); }).length, picLive = Object.keys(online.adpaid || {}).filter(function (k) { var v = online.adpaid[k]; return v && typeof v.until === 'number' && v.until > now; }).length;
    var radioNext = 0; try { radioNext = radioAll().length; } catch (e) {}
    html += '<details class="od-box" open><summary>📣 Advertising</summary><div class="od-stats">' + stat(liveAds.length, 'billboard ads live') + stat(Object.keys(boardsUsed).length + ' / ' + D.BILLBOARDS.length, 'boards in use') + stat(picLive, 'picture ads live') +
      stat(seaLive, 'sea plots held') + stat((online.sponsored || []).length, 'sponsored posts') + stat(radioNext, 'radio slots booked') + stat(q0(online.adreview), 'ads to review') + '</div>' +
      '<p class="note">Billboards rent from ' + L.naira(D.BILLBOARD_RENT) + ' a day in game money (3 days ×' + D.AD_PLANS.three.mult + ', a week ×' + D.AD_PLANS.week.mult + '). Every picture ad is reviewed by you first and labelled Sponsored. Real brands can be posted as sponsored from Creator.</p>' +
      (liveAds.length ? '<table class="stmt od-t"><thead><tr><th>Board</th><th>Ad</th><th class="n">Ends</th></tr></thead><tbody>' + liveAds.slice(0, 12).map(function (a) { var B = D.BILLBOARDS.filter(function (b) { return b.id === a.board; })[0]; return '<tr><td>' + esc(B ? B.name || B.id : a.board) + '</td><td>' + esc(a.emoji + ' ' + a.text) + '</td><td class="n">' + esc(new Date(a.until).toLocaleDateString()) + '</td></tr>'; }).join('') + '</tbody></table>' : '') + '</details>';
    html += sponsorAdmin();
    // Suggestions from players
    var ideas = []; (online.reports || []).forEach(function (r) { (Array.isArray(r.raw.ideas) ? r.raw.ideas : []).slice(-5).forEach(function (m) { if (m && typeof m.t === 'string' && typeof m.at === 'number') { var c = CH.clean(m.t.slice(0, 140)); ideas.push({ by: r.id, k: IDEA_KINDS[m.k] ? m.k : 'other', t: m.t.slice(0, 280), ok: c.ok, at: m.at }); } }); });
    ideas.sort(function (a, b) { return b.at - a.at; });
    html += '<details class="od-box" open><summary>💡 Suggestions · ' + ideas.length + '</summary>' + (ideas.length ? '<div class="od-stats">' + Object.keys(IDEA_KINDS).map(function (k) { return stat(ideas.filter(function (x) { return x.k === k; }).length, IDEA_KINDS[k][1], 'ideas'); }).join('') + '</div><ul class="od-list">' + ideas.slice(0, 40).map(function (m) { return '<li>' + IDEA_KINDS[m.k][0] + ' <b>' + esc(nameOf(m.by)) + '</b> · ' + esc(new Date(m.at).toLocaleDateString()) + ': ' + (m.ok ? esc(m.t) : '<span class="muted">(hidden by the filter)</span>') + '</li>'; }).join('') + '</ul>' : '<p class="note">No suggestions yet. Players send them from Phone → Suggestions.</p>') + '</details>';
    // Safety
    var q = function (a) { return (a || []).length; };
    html += '<details class="od-box" open><summary>🛟 Safety</summary><div class="od-stats">' + stat((online.reports || []).filter(function (r) { return r.raw.who; }).length, 'player reports') + stat(q(online.photoreview), 'photos to review') + stat(q(online.adreview), 'ads to review') + stat(q(online.seareview), 'sea plots to review') + '</div>' +
      '<ul class="od-list"><li>Every chat line, name, song title and ad caption goes through the filter (no sexual content, abuse, threats, scams, links, phone numbers, or asking for age, photos or where someone lives), on the sender\'s phone and again on every phone that receives it.</li>' +
      '<li>Three refused messages in ten minutes pause that player\'s chat for ten minutes. Players can mute and report anyone from their player card.</li>' +
      '<li>Every picture is reviewed before anyone else sees it. Review them, and read reports, in Creator and on player cards.</li></ul></details>';
    // Next steps
    html += '<details class="od-box"><summary>🧭 What to watch next</summary><ul class="od-list">' +
      '<li>Residents with no posted life: invite them to post from Hall of Fame so they count on the boards.</li>' +
      '<li>An empty seat in government means nobody ran last week: a party with members but no candidate needs a nudge.</li>' +
      '<li>Reports or review queues above zero need you. They are empty when everything is handled.</li>' +
      '<li>Share the game for testing: the link lasgidiapp.pages.dev is public.</li></ul></details>';
    return html + '</div>';
  }

  function govtView() {
    var tab = ui.govTab || 'house', can = !!(online.db && online.me);
    var tabs = [['house', '🏛️ Governor'], ['senate', '🏛️ Senator'], ['pres', '🇳🇬 President'], ['parties', '🎌 Parties'], ['campaign', '📣 Campaign'], ['vote', '🗳️ Vote'], ['results', '📊 Results']];
    var html = '<div class="section" style="padding-top:0"><p class="note">Lasgidi elects a Governor and Deputy Governor every week, on a joint ticket, plus a Senator for Lagos and a President of Nigeria on the same ballot paper. Primaries run Monday and Tuesday, the campaign Wednesday to Friday, and voting Saturday and Sunday. The winners govern the next week and form the Executive Council. None of it touches money in your life. Today: <b>' + esc(PHASE_LABEL[govPhase()]) + '</b>.' + (can ? '' : ' The government works when you are online.') + '</p>' +
      '<div class="pg-chips" style="padding:0">' + tabs.map(function (t) { return '<button type="button" class="pg-chip' + (t[0] === tab ? ' sel' : '') + '" id="gt-' + t[0] + '" data-govtab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      (online.govStatus ? '<p class="note"><b>' + esc(online.govStatus) + '</b></p>' : '') + '</div>';
    if (tab === 'house') html += govHouse(can);
    else if (tab === 'senate' || tab === 'pres') html += raceView(tab === 'senate' ? 'sen' : 'pres', can);
    else if (tab === 'parties') html += govParties(can);
    else if (tab === 'campaign') html += govCampaign(can);
    else if (tab === 'vote') html += govVote(can);
    else html += govResults();
    return html;
  }
  // Senator for Lagos and President of Nigeria: who holds it this week, this week's race with its vote bars (searchable),
  // declaring (party members with the status, before the polls; one office a week) and the vote at your polling unit.
  var ALL_UNITS = (function () { var m = {}; Object.keys(D.DISTRICTS).forEach(function (k) { m[k] = true; }); return m; })();
  function anyUnit() { var h = D.HOMES[S.home], d = h && h.district; return d || S.loc; }
  function raceOf(office, wk) { return G.race(office, online.govrun, online.govparty, online.govvote, wk, office === 'pres' ? ALL_UNITS : LAGOS_UNITS); }
  function raceView(office, can) {
    var O = G.OFFICES[office], wk = townWeek(), ph = govPhase(), prev = raceOf(office, lastWeek()), cur = raceOf(office, wk), mem = G.members(online.govparty, wk), myParty = mem[online.me], pts = L.statusPoints(S);
    var mvRaw = (online.govvote || []).filter(function (r) { return r.id === online.me; })[0], mv = mvRaw && G.weekVal(mvRaw.raw, wk), myVote = mv && mv[office];
    var w = prev && prev.winner, html = '<div class="race-hold">' + '<span class="label">' + esc(O.name.toUpperCase()) + ' · THIS WEEK</span>' +
      (w ? '<div class="race-who">' + photoImg(w.cand.id, 'pphoto') + '<div><b>' + esc(nameOf(w.cand.id)) + (w.cand.id === online.me ? ' (you)' : '') + '</b><p>' + partyChip(w.cand.party) + ' “' + esc(G.MOTTOS[w.cand.motto]) + '” · ' + w.votes + ' vote' + (w.votes === 1 ? '' : 's') + '</p></div></div>' : '<p>The seat is empty: nobody won last week. Declare below and take it this weekend.</p>') + '</div>';
    var searchable = !!(cur && cur.rows.length > 4), q = searchable ? (ui.raceQ || '').toLowerCase() : '', rows = cur ? cur.rows : [], hit = function (r) { return !q || nameOf(r.cand.id).toLowerCase().indexOf(q) >= 0; }, shown = rows.filter(hit).length;
    html += '<div class="section"><div class="inline" style="justify-content:space-between"><h3>This week\'s race</h3><span class="muted">' + esc(PHASE_LABEL[ph]) + '</span></div>' +
      (searchable ? '<input type="search" id="race-q" class="race-q" placeholder="Search ' + cur.rows.length + ' candidates by name" value="' + esc(ui.raceQ || '') + '" aria-label="Search candidates">' : '') +
      (rows.length ? '<div class="race-list">' + rows.map(function (r) {
        var pct = cur.total ? Math.round(r.votes / cur.total * 100) : 0, on = myVote === r.cand.id;
        return '<div class="race-row' + (on ? ' mine' : '') + '" data-name="' + esc(nameOf(r.cand.id).toLowerCase()) + '"' + (hit(r) ? '' : ' hidden') + '>' + photoImg(r.cand.id, 'pphoto') + '<div class="race-main"><b>' + esc(nameOf(r.cand.id)) + (r.cand.id === online.me ? ' (you)' : '') + '</b> ' + partyChip(r.cand.party) + '<p>“' + esc(G.MOTTOS[r.cand.motto]) + '”</p><div class="race-bar"><i style="width:' + pct + '%"></i></div></div>' +
          '<div class="race-n"><b class="num">' + r.votes + '</b><small>' + pct + '%</small>' + (ph === 'election' ? '<button class="btn sm' + (on ? ' ghost' : ' go') + '" id="rv-' + office + '-' + esc(r.cand.id) + '" data-racevote="' + office + ':' + esc(r.cand.id) + '"' + (can ? '' : ' disabled') + '>' + (on ? '✓ Voted' : 'Vote') + '</button>' : '') + '</div></div>';
      }).join('') + '</div><p class="note" id="race-nomatch"' + (shown ? ' hidden' : '') + '>No candidate matches that name.</p>' : '<p class="note">No candidates yet.</p>') +
      (ph !== 'election' ? '<p class="note">Voting opens on Saturday at your polling unit (' + esc(office === 'pres' ? D.DISTRICTS[anyUnit()] ? D.DISTRICTS[anyUnit()].name : 'your district' : unitName(myUnit())) + '). One vote per race.</p>' : myVote ? '<p class="note">Your vote for ' + esc(O.short) + ' is in. You can change it until Sunday ends.</p>' : '') +
      (O.spread ? '<p class="note">To win outright, the President needs the most votes and at least 25% in two-thirds of the districts that voted, across every city. Otherwise the tribunal returns the candidate with the most votes.</p>' : '<p class="note">The Senator is the candidate with the most votes from Lagos polling units.</p>') + '</div>';
    var running = (online.govrun || []).filter(function (r) { return r.id === online.me; })[0], rv = running && G.weekVal(running.raw, wk), mineHere = rv && rv.office === office;
    if (ph !== 'election') {
      var sel = ui.govMotto != null ? ui.govMotto : mineHere ? rv.motto : 0;
      html += '<div class="section"><h3>' + (mineHere ? '✏️ Your campaign for ' + esc(O.short) : '🙋🏾 Run for ' + esc(O.name)) + '</h3>' +
        (!myParty ? '<p class="note">Join a party in the Parties tab first.</p>' :
        '<div class="label">Slogan</div><div class="pg-chips" style="padding:0">' + G.MOTTOS.map(function (m, i) { return '<button type="button" class="pg-chip' + (i === sel ? ' sel' : '') + '" id="racem-' + i + '" data-govmotto="' + i + '">' + esc(m) + '</button>'; }).join('') + '</div>' +
        '<div class="inline"><button class="btn go" id="race-run-' + office + '" data-racerun="' + office + '"' + (can && pts >= O.minStatus ? '' : ' disabled') + '>' + (mineHere ? 'Save' : '🗳️ Declare for ' + esc(O.short)) + '</button></div>' +
        (pts < O.minStatus ? '<p class="why">You need ' + O.minStatus + ' status points to run for ' + esc(O.short) + ' (you have ' + pts + ').</p>' : '') +
        (rv && rv.office && !mineHere ? '<p class="note">You are running for ' + esc(rv.office === 'gov' ? 'Governor' : G.OFFICES[rv.office] ? G.OFFICES[rv.office].short : rv.office) + ' this week. Declaring here switches your race: one office a week.</p>' : '')) + '</div>';
    }
    return html;
  }
  function person(id, role, extra) {
    return '<div class="gov-now">' + photoImg(id, 'pphoto') + '<div><span class="label">' + esc(role) + '</span><b>' + esc(nameOf(id)) + (id === online.me ? ' (you)' : '') + '</b>' + (extra || '') + '</div></div>';
  }
  function govHouse(can) {
    var g = government();
    if (!g) return '<div class="section"><h3>🏛️ Government House</h3><p class="note">The seat is empty: no ticket won last week. Join a party in the Parties tab, win your primary, pick a deputy and take the ticket to the voters this weekend.</p></div>';
    var t = g.ticket, mine = g.gov === online.me, inAssembly = !!g.assembly[online.me];
    var html = '<div class="section"><h3>🏛️ Government House · ' + esc(townWeek()) + '</h3>' +
      person(g.gov, 'Governor · chief executive', '<p>' + partyChip(t.party) + ' “' + esc(G.MOTTOS[t.motto]) + '”</p><span class="muted">' + t.planks.map(function (p) { return G.PLANKS[p].icon + ' ' + G.PLANKS[p].name; }).join(' · ') + '</span>') +
      person(g.deputy, 'Deputy Governor · acts when the governor is away') + '</div>';
    // Executive Council.
    var byPost = {}; g.cabinet.forEach(function (c) { byPost[c.post] = c; });
    var myCab = (online.govcab || []).filter(function (r) { return r.id === online.me; })[0], myPosts = mine && myCab && G.weekVal(myCab.raw, townWeek()) ? G.weekVal(myCab.raw, townWeek()).posts || {} : {};
    var pool = Object.keys(online.names).filter(function (id) { return id !== g.gov; });
    html += '<div class="section"><h3>🧑🏾‍💼 Executive Council</h3><p class="note">The governor appoints Commissioners and Special Advisers. Commissioners serve once the State House of Assembly confirms them; Special Advisers need no confirmation.</p><div class="list">' +
      Object.keys(G.PORTFOLIOS).map(function (k) {
        var P = G.PORTFOLIOS[k], c = byPost[k];
        var status = !c ? '<span class="muted">Vacant</span>' : c.status === 'confirmed' ? '<span class="gain">Confirmed ' + c.yes + '–' + c.no + '</span>' : c.status === 'rejected' ? '<span class="cost">Rejected ' + c.yes + '–' + c.no + '</span>' : c.status === 'appointed' ? '<span class="gain">Appointed</span>' : '<span>Awaiting confirmation ' + c.yes + '–' + c.no + '</span>';
        var pick = mine && can ? '<select id="cab-' + k + '" data-govappoint="' + k + '"><option value="">Choose…</option>' + pool.map(function (id) { return '<option value="' + esc(id) + '"' + (myPosts[k] === id ? ' selected' : '') + '>' + esc(nameOf(id)) + '</option>'; }).join('') + '</select>' : '';
        var vote = c && !P.sa && inAssembly && can && !mine ? '<span class="inline"><button class="btn sm go" id="cf-y-' + k + '" data-govconfirm="' + k + ':1">Confirm</button><button class="btn sm ghost" id="cf-n-' + k + '" data-govconfirm="' + k + ':-1">Reject</button></span>' : '';
        return '<div class="item"><div><h3>' + P.icon + ' ' + esc(P.name) + '</h3><div class="meta">' + (c ? '<span>' + esc(nameOf(c.id)) + '</span>' : '') + status + '</div>' + pick + '</div>' + vote + '</div>';
      }).join('') + '</div></div>';
    var r = g.result;
    html += '<div class="section"><h3>🏛️ State House of Assembly</h3><p class="note">Every player who voted in last week\'s election sits in the Assembly this week (' + nOf(Object.keys(g.assembly).length, 'members') + ') and votes to confirm or reject Commissioners.' + (inAssembly ? ' You are a member.' : '') + '</p>' +
      '<h3>⚖️ Judiciary: Election Tribunal</h3><p class="note">' + (r.simpleMajority ? 'No ticket reached 25% of the vote in two-thirds of the districts. The tribunal returned the ticket with the most valid votes.' : 'The tribunal certified the result: the winning ticket had the most valid votes and the required spread (25% in at least ' + r.need + ' of ' + Object.keys(r.units).length + ' districts).') + '</p></div>';
    return html;
  }
  function govParties(can) {
    var wk = townWeek(), ph = govPhase(), st = govState(wk), mem = st.n.members, myParty = mem[online.me], pts = L.statusPoints(S);
    var counts = {}; Object.keys(mem).forEach(function (k) { counts[mem[k]] = (counts[mem[k]] || 0) + 1; });
    var html = '<div class="section"><h3>🎌 Political parties</h3><p class="note">Join one party a week. Members choose its candidate for governor in the primaries (Monday and Tuesday).</p><div class="list">' +
      Object.keys(G.PARTIES).map(function (p) {
        var P = G.PARTIES[p], on = myParty === p;
        return '<div class="item"><div><h3>' + partyChip(p) + ' ' + esc(P.name) + '</h3><div class="meta"><span>' + (counts[p] || 0) + ' member' + (counts[p] === 1 ? '' : 's') + '</span></div></div>' +
          (on ? '<span class="gain">✓ Member</span>' : '<button class="btn sm' + (myParty ? ' ghost' : ' go') + '" id="party-' + p + '" data-govjoin="' + p + '"' + (can ? '' : ' disabled') + '>' + (myParty ? 'Switch' : 'Join') + '</button>') + '</div>';
      }).join('') + '</div></div>';
    if (!myParty) return html;
    // Primaries in my party.
    var cands = st.n.candidates.filter(function (c) { return c.party === myParty; }).sort(function (a, b) { return b.primary - a.primary || a.at - b.at; });
    var myVote = (online.govprimary || []).filter(function (r) { return r.id === online.me; })[0], mv = myVote && G.weekVal(myVote.raw, wk);
    html += '<div class="section"><h3>' + partyChip(myParty) + ' Primary for governor</h3>' +
      (cands.length ? '<div class="th-opts">' + cands.map(function (c) {
        var on = mv && mv.cand === c.id;
        return '<button type="button" class="th-opt' + (on ? ' sel' : '') + '" id="pri-' + esc(c.id) + '" data-govprimary="' + esc(c.id) + '"' + (can && ph === 'primaries' ? '' : ' disabled') + '><span class="th-t">' + (on ? '✓ ' : '') + esc(nameOf(c.id)) + (c.id === online.me ? ' (you)' : '') + '<small> · ' + esc(G.MOTTOS[c.motto]) + '</small></span><b class="num">' + c.primary + '</b></button>';
      }).join('') + '</div>' : '<p class="note">No one has declared yet.</p>') + (ph !== 'primaries' ? '<p class="note">Primary voting is closed until Monday. ' + (cands[0] ? esc(nameOf(cands[0].id)) + ' is the nominee.' : '') + '</p>' : '') + '</div>';
    // Declare / edit my candidacy.
    var mine = st.n.candidates.filter(function (c) { return c.id === online.me; })[0];
    var sel = ui.govMotto != null ? ui.govMotto : mine ? mine.motto : 0, planks = ui.govPlanks || (mine ? mine.planks.slice() : []);
    if (mine || ph === 'primaries') {
      html += '<div class="section"><h3>' + (mine ? '✏️ Your campaign' : '🙋🏾 Declare for governor') + '</h3>' +
        '<div class="label">Slogan</div><div class="pg-chips" style="padding:0">' + G.MOTTOS.map(function (m, i) { return '<button type="button" class="pg-chip' + (i === sel ? ' sel' : '') + '" id="govm-' + i + '" data-govmotto="' + i + '">' + esc(m) + '</button>'; }).join('') + '</div>' +
        '<div class="label">Your three priorities</div><div class="pg-chips" style="padding:0">' + Object.keys(G.PLANKS).map(function (k) { return '<button type="button" class="pg-chip' + (planks.indexOf(k) >= 0 ? ' sel' : '') + '" id="plank-' + k + '" data-govplank="' + k + '">' + G.PLANKS[k].icon + ' ' + esc(G.PLANKS[k].name) + '</button>'; }).join('') + '</div>' +
        '<div class="inline"><button class="btn go" id="gov-run" data-govrun="1"' + (can && pts >= G.MIN_STATUS ? '' : ' disabled') + '>' + (mine ? 'Save campaign' : '🗳️ Declare') + '</button></div>' +
        (pts < G.MIN_STATUS ? '<p class="why">You need ' + G.MIN_STATUS + ' status points to run (you have ' + pts + '). Property, cars and titles add status.</p>' : '') + '</div>';
    }
    // Running mate.
    var ticket = st.n.tickets.filter(function (t) { return t.id === online.me; })[0];
    if (ticket) {
      var mates = Object.keys(mem).filter(function (id) { return mem[id] === myParty && id !== online.me; });
      html += '<div class="section"><h3>🤝 Your running mate</h3><p class="note">You are your party\'s nominee. Choose a Deputy Governor from your party. They must accept before the ticket can go on the ballot.</p>' +
        (mates.length ? '<select id="gov-deputy" data-govdeputy="1"><option value="">Choose a party member…</option>' + mates.map(function (id) { return '<option value="' + esc(id) + '"' + (ticket.deputyAsk === id ? ' selected' : '') + '>' + esc(nameOf(id)) + '</option>'; }).join('') + '</select>' : '<p class="note">No other members in your party yet. Invite friends to join ' + esc(G.PARTIES[myParty].short) + '.</p>') +
        '<p class="note">' + (ticket.deputy ? '✅ ' + esc(nameOf(ticket.deputy)) + ' accepted. Your ticket is on the ballot.' : ticket.deputyAsk ? '⏳ Waiting for ' + esc(nameOf(ticket.deputyAsk)) + ' to accept.' : 'No deputy yet: the ticket cannot go on the ballot.') + '</p></div>';
    }
    // Asked to be someone's deputy?
    var asks = st.n.tickets.filter(function (t) { return t.deputyAsk === online.me && t.party === myParty; });
    if (asks.length) {
      var mp = (online.govparty || []).filter(function (r) { return r.id === online.me; })[0], mpv = mp && G.weekVal(mp.raw, wk);
      html += '<div class="section"><h3>🎖️ Deputy Governor offer</h3><div class="list">' + asks.map(function (t) {
        var on = mpv && mpv.mate === t.id;
        return '<div class="item"><div><h3>' + esc(nameOf(t.id)) + ' wants you as Deputy Governor</h3><div class="meta"><span>“' + esc(G.MOTTOS[t.motto]) + '”</span></div></div>' + (on ? '<span class="gain">✓ Accepted</span>' : '<button class="btn sm go" id="mate-' + esc(t.id) + '" data-govmate="' + esc(t.id) + '"' + (can ? '' : ' disabled') + '>Accept</button>') + '</div>';
      }).join('') + '</div></div>';
    }
    return html;
  }
  function ticketCard(t, extra) {
    return '<div class="item"><div><h3>' + partyChip(t.party) + ' ' + esc(nameOf(t.id)) + (t.deputy ? ' & ' + esc(nameOf(t.deputy)) : ' <span class="muted">(no deputy yet)</span>') + '</h3>' +
      '<div class="meta"><span>“' + esc(G.MOTTOS[t.motto]) + '”</span>' + t.planks.map(function (p) { return '<span>' + G.PLANKS[p].icon + ' ' + esc(G.PLANKS[p].name) + '</span>'; }).join('') + '</div></div>' + (extra || '') + '</div>';
  }
  function govCampaign(can) {
    var wk = townWeek(), ph = govPhase(), st = govState(wk), today = new Date().toISOString().slice(0, 10);
    var html = '<div class="section"><h3>📣 On the campaign trail</h3><p class="note">Nominees take their ticket across the state: town halls, rallies, road shows, media, debates, policy presentations and community visits. Each activity counts once a day and adds buzz. Buzz is bragging rights: only votes decide the winner.</p><div class="list">' +
      (st.n.tickets.length ? st.n.tickets.slice().sort(function (a, b) { return b.buzz - a.buzz; }).map(function (t) {
        return ticketCard(t, '<b class="num">🔥 ' + t.buzz + '</b>') + '<div class="camp-row">' + Object.keys(G.CAMPAIGN).map(function (k) { return t.camp[k] ? '<span class="camp-tag">' + G.CAMPAIGN[k].icon + ' ×' + t.camp[k] + '</span>' : ''; }).join('') + '</div>';
      }).join('') : '<p class="note">No nominees yet. Primaries run Monday and Tuesday.</p>') + '</div></div>';
    var mine = st.n.tickets.filter(function (t) { return t.id === online.me; })[0];
    if (mine) {
      var raw = ((online.govrun || []).filter(function (r) { return r.id === online.me; })[0] || {}).raw || {}, days = raw.campDay || {};
      html += '<div class="section"><h3>🎤 Campaign as ' + esc(nameOf(online.me)) + '</h3><div class="act-grid">' + Object.keys(G.CAMPAIGN).map(function (k) {
        var done = days[k] === today, C = G.CAMPAIGN[k];
        return '<button type="button" class="btn' + (done ? ' ghost' : ' go') + '" id="camp-' + k + '" data-govcamp="' + k + '"' + (can && ph === 'campaign' && !done ? '' : ' disabled') + '>' + C.icon + ' ' + esc(C.name) + (done ? ' ✓' : '') + '</button>';
      }).join('') + '</div>' + (ph !== 'campaign' ? '<p class="note">The campaign runs Wednesday to Friday.</p>' : '') + '</div>';
    }
    return html;
  }
  function govVote(can) {
    var wk = townWeek(), ph = govPhase(), st = govState(wk), u = myUnit();
    var mv = (online.govvote || []).filter(function (r) { return r.id === online.me; })[0], v = mv && G.weekVal(mv.raw, wk);
    var ballot = st.n.tickets.filter(function (t) { return t.deputy; });
    var html = '<div class="section"><h3>📘 Voter education</h3><ul class="gov-list">' +
      '<li><b>When:</b> Saturday and Sunday (UTC). Voting closes at the end of Sunday.</li>' +
      '<li><b>Where:</b> your polling unit is the district your Lasgidi home is in: <b>' + esc(unitName(u)) + '</b>.</li>' +
      '<li><b>How:</b> one secret vote per player for a Governor–Deputy ticket. You can change it until voting closes. The game only ever shows totals, never who voted for whom.</li>' +
      '<li><b>Winning:</b> votes are collated from each district to the state. The winner needs the most valid votes and at least 25% in two-thirds of the districts that voted.</li></ul></div>';
    html += '<div class="section"><h3>🗳️ Ballot · ' + esc(wk) + '</h3>' + (ballot.length ? '<div class="th-opts">' + ballot.map(function (t) {
      var on = v && v.cand === t.id;
      return '<button type="button" class="th-opt' + (on ? ' sel' : '') + '" id="ballot-' + esc(t.id) + '" data-govvote="' + esc(t.id) + '"' + (can && ph === 'election' ? '' : ' disabled') + '><span class="th-t">' + (on ? '✓ ' : '') + partyChip(t.party) + ' ' + esc(nameOf(t.id)) + ' & ' + esc(nameOf(t.deputy)) + '<small> · ' + esc(G.MOTTOS[t.motto]) + '</small></span></button>' +
        (t.id !== online.me ? '<button type="button" class="link-btn rep-link" id="repc-' + esc(t.id) + '" data-reportopen="' + esc(t.id) + '" aria-label="Report ' + esc(nameOf(t.id)) + '">🚩 Report</button>' + reportBox(t.id) : '');
    }).join('') + '</div>' : '<p class="note">No complete tickets yet. A ticket needs a nominee and a deputy who accepted.</p>') +
      (ph !== 'election' ? '<p class="note">Polls open on Saturday.</p>' : v ? '<p class="note">Your vote is in at ' + esc(unitName(v.unit)) + '.</p>' : '') + '</div>';
    return html;
  }
  function resultTable(e) {
    if (!e.rows.length) return '<p class="note">No tickets were on the ballot.</p>';
    var units = Object.keys(e.units);
    return '<div class="list">' + e.rows.map(function (r, i) {
      var pct = e.total ? Math.round(r.votes / e.total * 100) : 0;
      return ticketCard(r.ticket, '<b class="num">' + r.votes + ' · ' + pct + '%</b>') + '<p class="note">' + (i === 0 && e.winner === r ? '🏆 Declared winner. ' : '') + 'At least 25% in ' + r.spread + ' of ' + units.length + ' districts' + (r.meetsSpread ? ' ✓' : ' (needs ' + e.need + ')') + '.</p>';
    }).join('') + '</div><div class="label">Collation by district</div><div class="list">' + units.map(function (u) {
      return '<div class="item"><div><h3>' + esc(unitName(u)) + '</h3><div class="meta">' + e.rows.map(function (r) { return '<span>' + esc(G.PARTIES[r.ticket.party].short) + ' ' + (r.units[u] || 0) + '</span>'; }).join('') + '</div></div><b class="num">' + e.units[u] + '</b></div>';
    }).join('') + '</div>';
  }
  function govResults() {
    var now = govState(townWeek()).e, last = govState(lastWeek()).e;
    return '<div class="section"><h3>📊 This weekend · ' + esc(townWeek()) + (govPhase() === 'election' ? ' (counting live)' : '') + '</h3>' + (govPhase() === 'election' ? resultTable(now) : '<p class="note">Results appear when the polls open on Saturday.</p>') + '</div>' +
      '<div class="section"><h3>🏁 Final result · ' + esc(lastWeek()) + '</h3>' + resultTable(last) + '</div>';
  }
  // Write one of my government docs: keep this week's fields, carry last week's entry in prev.
  function govWrite(col, patch, msg) {
    if (!online.db || !online.me) return;
    var wk = townWeek(), old = (online[col] || []).filter(function (r) { return r.id === online.me; })[0], o = old && old.raw;
    var doc;
    if (o && o.week === wk) { doc = JSON.parse(JSON.stringify(o)); Object.keys(patch).forEach(function (k) { doc[k] = patch[k]; }); }
    else { doc = JSON.parse(JSON.stringify(patch)); doc.week = wk; if (o && o.week) { var pv = JSON.parse(JSON.stringify(o)); delete pv.prev; doc.prev = pv; } }
    online.db.doc(col + '/' + online.me).set(doc).then(function () { online.govStatus = msg; render(); }, function () { online.govStatus = 'That could not be saved.'; render(); });
  }

  function townView() {
    var T = townTally();
    var html = reportsAdmin() + '<div class="section" style="padding-top:0"><h3>🗳️ Town Hall · ' + esc(T.wk) + '</h3><p class="note">One question a week for every Lasgidi player. Your vote is shared, and you can change it until the week ends. Nothing here touches your money.</p>' +
      '<h3 class="th-q">' + esc(T.q.q) + '</h3><div class="th-opts">' + T.q.a.map(function (a, i) {
        var pct = T.total ? Math.round(T.counts[i] / T.total * 100) : 0, on = T.mine === i;
        return '<button type="button" class="th-opt' + (on ? ' sel' : '') + '" id="vote-' + i + '" data-vote="' + i + '"' + (online.db && online.me ? '' : ' disabled') + '><span class="th-bar" style="width:' + pct + '%"></span><span class="th-t">' + (on ? '✓ ' : '') + esc(a) + '</span><b class="num">' + pct + '%</b></button>';
      }).join('') + '</div><p class="note">' + T.total + ' vote' + (T.total === 1 ? '' : 's') + ' so far.' + (online.db ? '' : ' Voting works when you are online.') + (online.voteStatus ? ' ' + esc(online.voteStatus) : '') + '</p></div>';
    return html + '<div class="section"><button class="btn go" id="town-govt" data-app="govt">🏛️ Open the State Government</button></div>';
  }

  // The Arcade: ten offline games, just for fun (no money, no effect on your life). Best scores stay on this phone.
  function arcadeCard() {
    var A = window.LasgidiArcade; if (!A) return '';
    var B = A.bests();
    return '<div class="section arc-card"><div class="arc-hero"><span class="arc-pad-ic" aria-hidden="true">🎮</span><div><b>10 games. One phone.</b><small>Lasgidi Arcade · plays offline</small></div></div>' +
      '<p>Ten games for every mood: Whot, Chess, Snake and more. No data needed, just for fun.</p><div class="arc-tags"><span>Free</span><span>Plays offline</span><span>Rated 3+</span></div>' +
      '<div class="arc-grid">' + Object.keys(A.GAMES).map(function (k) { var G = A.GAMES[k]; return '<button type="button" class="arc-g" id="arc-' + k + '" data-arcade="' + k + '"><span>' + G.icon + '</span>' + esc(G.name) + (B[k] ? '<small>' + (G.kind === 'win' ? B[k] + ' won' : 'best ' + B[k]) + '</small>' : '') + '</button>'; }).join('') + '</div></div>';
  }
  function gamesView() {
    var rows = [
      { icon: '🚐', name: 'Danfo Run', where: 'Ojuelegba danfo park, Surulere', when: 'Every day, 06:00–21:00', best: S.stats.danfoBest ? 'Best fares ' + N(S.stats.danfoBest) + ' · ' + (S.stats.danfoPax || 0) + ' passengers in all' : 'Not played yet', act: 'suru_danfo', kind: 'danfo', place: 'ojuelegba_park', district: 'surulere' },
      { icon: '🛒', name: 'Go-slow hawker', where: 'Oshodi market, Oshodi', when: 'Every day, 06:00–21:00', best: S.stats.hawkBest ? 'Best shift ' + N(S.stats.hawkBest) : 'Not played yet', act: 'oshodi_hawkgame', kind: 'hawk', place: 'oshodi_market', district: 'oshodi' },
      { icon: '🍌', name: 'Bole grill', where: 'Bole and fish spot, Old GRA, Port Harcourt', when: 'Every day, 11:00–22:00', best: S.stats.boleBest ? 'Best shift ' + N(S.stats.boleBest) : 'Not played yet', act: 'ph_bolegame', kind: 'bole', place: 'ph_bole', district: 'ph_oldgra' },
      { icon: '🎤', name: 'Naija Quiz', where: 'Millennium Park, Maitama, Abuja', when: 'Friday to Sunday, 15:00–20:00, once a day', best: S.stats.quizBest != null ? 'Best ' + S.stats.quizBest + '/10' : 'Not played yet', act: 'abj_quiz', kind: 'quiz', place: 'abj_millennium', district: 'abj_maitama' },
      { icon: '💃', name: 'Owambe dance-off', where: 'Event hall, Surulere', when: 'Saturdays, 12:00–20:00', best: S.stats.danceBest ? 'Best ' + S.stats.danceBest + '% on the beat' : 'Not played yet', act: 'suru_danceoff', kind: 'dance', place: 'owambe_hall', district: 'surulere' }
    ];
    if (S.rules >= 38 && S.stage && S.stage.manager) rows.push({ icon: '🌟', name: 'Headline show', where: 'Eko Convention Centre, Victoria Island', when: 'Saturdays, 20:00–23:00, once a week', best: 'Stage rep ' + (S.stage.rep || 0) + (S.stage.rep >= 60 ? '' : ' · headliners need 60'), act: 'stage_headline', kind: 'stage', place: 'eko_convention', district: 'vi' });
    if (S.rules >= 33) rows.push({ icon: '🎤', name: 'On stage', where: 'National Theatre, Surulere (and Eko Detty Fest in December)', when: 'Wednesdays, 18:00–22:00 · fest days 16:00–18:00', best: S.stats.stageBest ? 'Best ' + S.stats.stageBest + '% on the beat' + (S.stats.stageBest >= 70 ? ' · fest-ready' : '') : 'Not played yet', act: 'stage_open', kind: 'stage', place: 'theatre', district: 'surulere' });
    var acts = L.availableActions(S);
    return arcadeCard() + '<div class="section" style="padding-top:0"><h3>🎮 Mini-games</h3><p class="note">Arcade games that pay as part of your life, with capped takings, so skill helps but never prints money.</p><div class="list">' + rows.map(function (g) {
      var a = acts.filter(function (x) { return x.id === g.act; })[0], can = a && !a.disabled;
      return '<div class="item"><div><h3>' + g.icon + ' ' + esc(g.name) + '</h3><div class="meta"><span>' + esc(g.where) + '</span><span>' + esc(g.when) + '</span></div><div class="act-note">' + esc(g.best) + '</div>' + (a && a.disabled ? '<div class="why">' + esc(locText(a.disabled)) + '</div>' : '') + '</div>' +
        (can ? '<button class="btn go" id="game-' + g.kind + '" data-minigame="' + g.kind + '">▶ Play</button>' : L.districtCity(g.district) !== L.cityOf(S) ? '<button class="btn ghost" id="game-go-' + g.kind + '" data-app="travel">✈️ Fly there</button>' : '<button class="btn ghost" id="game-go-' + g.kind + '" data-tripto="' + g.district + '" data-tab="map">Go there</button>') + '</div>';
    }).join('') + '</div>' + careerCard('games') + leagueCard('games') + '</div>';
  }
  // When a room night next starts (game minutes), or 0 while it is on.
  function nightNext(id) {
    var N = D.ROOM_NIGHTS[id], I = L.roomNightInfo(S, id); if (I.live) return 0;
    var base = Math.floor(S.t / 1440) * 1440;
    for (var k = 0; k <= 7; k++) { var st = base + k * 1440 + N.from * 60; if (Math.floor(st / 1440) % 7 === N.dow && st > S.t) return st - S.t; }
    return 7 * 1440;
  }
  function roomNightsView() {
    var here = L.cityOf(S), rows = Object.keys(D.ROOM_NIGHTS).filter(function (id) { return familyPlace(placeById(D.ROOMS[id].place) || {}); }).map(function (id) {
      var R = D.ROOMS[id], pl = D.PLACES.filter(function (x) { return x.id === R.place; })[0], c = L.districtCity(pl.district);
      return { id: id, N: D.ROOM_NIGHTS[id], R: R, city: c, wait: nightNext(id) };
    }).sort(function (a, b) { return (a.wait ? 1 : 0) - (b.wait ? 1 : 0) || (a.city === here ? 0 : 1) - (b.city === here ? 0 : 1) || a.wait - b.wait; });
    return '<div class="section"><h3>📍 Room nights this week</h3><p class="note">One night a week in every live room. Join from inside the room.</p><div class="list">' + rows.map(function (r) {
      var E = r.N, when = D.DAYS[E.dow] + ' ' + String(E.from).padStart(2, '0') + ':00';
      return '<div class="item"><div><h3>' + E.icon + ' ' + esc(E.name) + '</h3><div class="meta">' + (r.wait ? '<span>' + when + ' · in ' + esc(dur(r.wait)) + '</span>' : '<span class="gain">On now</span>') + '<span>' + esc(r.R.name) + ', ' + esc(D.CITIES[r.city].name) + '</span><span>' + (E.fee ? N(L.price(S, E.fee)) : 'Free') + '</span></div></div><button class="btn sm ghost" id="rn-' + r.id + '" data-place="' + r.R.place + '" data-tab="map">Go</button></div>';
    }).join('') + '</div></div>';
  }
  function eventsView() {
    var rows = [];
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) {
      D.PLACE_ACTIONS[d].forEach(function (a) { if (a.event) rows.push({ a: a, d: d, pl: D.PLACES.filter(function (p) { return p.acts.indexOf(a.id) >= 0; })[0] }); });
    });
    var m = L.monthIndex(S);
    var here = L.cityOf(S);
    // This month first, then your own city, then whatever is on right now.
    rows.sort(function (x, y) {
      var a = !x.a.when.months || x.a.when.months.indexOf(m) >= 0, b = !y.a.when.months || y.a.when.months.indexOf(m) >= 0;
      return (b ? 1 : 0) - (a ? 1 : 0) || (L.districtCity(y.d) === here ? 1 : 0) - (L.districtCity(x.d) === here ? 1 : 0) || (L.inWindow(S, y.a.when) ? 1 : 0) - (L.inWindow(S, x.a.when) ? 1 : 0);
    });
    var html = roomNightsView() + '<div class="section"><h3>🎟️ What\'s on</h3><p class="note">Festivals, concerts and matches across Lagos, Abuja and Port Harcourt. It is ' + esc(D.MONTHS[m]) + ' in your life.</p><div class="list">';
    html += rows.map(function (r) {
      var w = r.a.when, thisMonth = !w.months || w.months.indexOf(m) >= 0, now = thisMonth && L.inWindow(S, w), sameCity = L.districtCity(r.d) === L.cityOf(S);
      var when = (w.months ? w.months.map(function (x) { return D.MONTHS[x]; }).join('/') + ' · ' : 'Every week · ') + (w.days ? w.days.map(function (x) { return D.DAYS[x]; }).join('/') + ' ' : '') + pad(w.from) + ':00–' + pad(w.to) + ':00';
      var status = now ? '<span class="gain">On now</span>' : thisMonth ? '<span>This month</span>' : '<span class="muted">Coming in ' + esc(D.MONTHS[w.months[0]]) + '</span>';
      var go = !sameCity ? '<button class="btn sm ghost" id="ev-fly-' + r.a.id + '" data-app="travel">✈️ ' + esc(D.CITIES[L.districtCity(r.d)].name) + '</button>'
        : S.loc === r.d ? (r.pl ? '<button class="btn sm" id="ev-' + r.a.id + '" data-place="' + r.pl.id + '">Open</button>' : '')
        : '<button class="btn sm ghost" id="ev-go-' + r.a.id + '" data-tripto="' + r.d + '">Go there</button>';
      return '<div class="item"><div><h3>' + esc(r.a.label) + '</h3><div class="meta">' + status + '<span>' + esc(r.pl ? r.pl.name : D.DISTRICTS[r.d].name) + ', ' + esc(D.CITIES[L.districtCity(r.d)].name) + '</span><span>' + esc(when) + '</span>' + (r.a.cost ? '<span class="cost num">' + N(L.price(S, r.a.cost)) + '</span>' : '<span>Free</span>') + '</div></div>' + go + '</div>';
    }).join('');
    return html + '</div></div>';
  }
  function themeDark() { return prefs.theme === 'dark' || (prefs.theme !== 'light' && !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)); }
  function phoneView() {
    var app = ui.app, body;
    if (app) {
      if (app === 'messages') { body = gistView(); markRead(); }
      else if (app === 'jobs') body = workView();
      else if (app === 'town') body = '<div class="panel-b">' + townView() + '</div>';
      else if (app === 'govt') body = '<div class="panel-b">' + govtView() + '</div>';
      else if (app === 'owner') body = '<div class="panel-b">' + (online.isOwner ? ownerView() : '<p class="note">This page is only for the game\'s owner.</p>') + '</div>';
      else if (app === 'boards') body = '<div class="panel-b">' + boardsView() + '</div>';
      else if (app === 'tables') body = '<div class="panel-b">' + tablesView() + '</div>';
      else if (app === 'kitchen') body = '<div class="panel-b">' + kitchenView() + '</div>';
      else if (app === 'power') body = '<div class="panel-b">' + powerView() + '</div>';
      else if (app === 'nysc') body = '<div class="panel-b">' + nyscView() + '</div>';
      else if (app === 'sports') body = '<div class="panel-b">' + sportsView() + '</div>';
      else if (app === 'sights') body = '<div class="panel-b">' + sightsView() + '</div>';
      else if (app === 'guide') body = '<div class="panel-b">' + guideView() + '</div>';
      else if (app === 'games') body = '<div class="panel-b">' + gamesView() + '</div>';
      else if (app === 'creator') body = '<div class="panel-b">' + creatorView() + '</div>';
      else if (app === 'story') body = '<div class="panel-b">' + (S.report ? '<div class="section"><h3>📸 Story of my week</h3>' + storyCard() + '</div>' : '') + storyView() + '</div>';
      else if (app === 'weather') body = '<div class="panel-b">' + weatherView() + '</div>';
      else if (app === 'shop') body = '<div class="panel-b">' + shopView() + '</div>';
      else if (app === 'stocks') body = '<div class="panel-b">' + stocksView() + '</div>';
      else if (app === 'quests') body = '<div class="panel-b">' + goalsHubView() + (S.challenge ? '' : recapCard()) + '</div>';
      else if (app === 'bank') body = '<div class="panel-b">' + bankView() + '</div>';
      else if (app === 'dealers') body = '<div class="panel-b">' + papersView() + '<div class="section"><h3>Car dealers</h3>' + dealerView('Buy from the phone, or visit the Berger and Lekki dealers on the map.') + '</div></div>';
      else if (app === 'gems') body = '<div class="panel-b">' + gemCard() + '</div>';
      else if (app === 'hunt') body = '<div class="panel-b">' + huntCard() + '</div>';
      else if (app === 'radio') body = '<div class="panel-b">' + radioView() + '</div>';
      else if (app === 'news') body = '<div class="panel-b">' + newsView() + '</div>';
      else if (app === 'music') body = '<div class="panel-b">' + musicView() + '</div>';
      else if (app === 'calendar') body = '<div class="panel-b">' + calendarView() + '</div>';
      else if (app === 'courses') body = '<div class="panel-b">' + shortCoursesView() + studyView() + actsApp('🎓 Courses', 'Learning in Lagos: enrol, lectures, exams and short courses. Go to the place to do it.', function (a) { return /enrol|lecture|ielts|course|class|lesson|exam|study|tutor/i.test((a.special || '') + ' ' + a.label); }) + '</div>';
      else if (app === 'health') body = '<div class="panel-b">' + healthView() + '</div>';
      else if (app === 'ride') body = '<div class="panel-b">' + rideView() + '</div>';
      else if (app === 'ideas') body = '<div class="panel-b">' + ideasView() + '</div>';
      else if (app === 'settings') body = '<div class="panel-b">' + settingsView() + '</div>';
      else if (app === 'events') body = '<div class="panel-b">' + festCard('ev') + yearFestCards('ev') + eventsView() + '</div>';
      else if (app === 'travel') body = '<div class="panel-b">' + citiesView() + '</div>';
      else if (app === 'fame') body = '<div class="panel-b">' + (fameView() || '<div class="section"><h3>Lagos Hall of Fame</h3><p class="note">The Hall of Fame is shared with everyone you share Lasgidi with. It works when you are online.</p></div>') + '</div>';
      else if (app === 'wardrobe') body = '<div class="panel-b">' + lagosianView() + '</div>';
      else if (app === 'home') body = houseTab();
      else if (app === 'people') body = '<div class="panel-b">' + peopleView() + '</div>';
      else if (app === 'money') body = moneyView();
      else if (app === 'assets') body = '<div class="panel-b">' + assetsView() + '</div>';
      else if (app === 'houses') body = '<div class="panel-b">' + housesView() + '</div>';
      else if (app === 'style') body = '<div class="panel-b">' + styleView() + '</div>';
      if (body == null) body = moreAppView(app);
      var a = APPS.filter(function (x) { return x[0] === app; })[0];
      return '<div class="phone-top"><button class="btn sm ghost" id="app-back" data-app="">‹ Apps</button><b>' + (a ? a[1] + ' ' + esc(a[2]) : '') + '</b></div>' + body;
    }
    // 3D app tiles: each app gets its own gradient, like a real phone home screen.
    var APP_TINTS = [['#ffd23f', '#f59e0b'], ['#4ade80', '#16a34a'], ['#f472b6', '#db2777'], ['#60a5fa', '#2563eb'], ['#a78bfa', '#7c3aed'], ['#fb923c', '#ea580c'], ['#2dd4bf', '#0d9488'], ['#f87171', '#dc2626']];
    var unread = unreadCount(), id = gemToday(), found = L.gemsFound(S, id).length;
    var onNow = 0;
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) { D.PLACE_ACTIONS[d].forEach(function (a) { if (a.event && L.districtCity(d) === L.cityOf(S) && (!a.when.months || a.when.months.indexOf(L.monthIndex(S)) >= 0) && L.inWindow(S, a.when)) onNow++; }); });
    var badge = { quests: L.activeQuests(S, 99).filter(function (q) { return q.done; }).length, messages: unread, gems: L.GEM_COUNT - found, events: onNow, tables: bgMyMove() ? 1 : 0 };
    // The home screen sits in a phone frame: status bar, a lock-screen clock, a news ticker and the apps.
    var h = L.hour(S), mins = S.t % 60, news = S.log.filter(function (l) { return l.kind !== 'info'; }).slice(0, 4);
    var batt = Math.max(5, Math.round(S.needs.energy)), net = S.power ? '4G' : 'E';
    return '<div class="phone-frame' + (h >= 19 || h < 6 ? ' night' : '') + '"><div class="ph-status"><span>' + pad(h) + ':' + pad(mins) + '</span><span class="ph-notch" aria-hidden="true"></span><span>' + net + ' ▮▮▮ ' + batt + '%</span></div>' +
      '<div class="ph-lock"><b>' + pad(h) + ':' + pad(mins) + '</b><span>' + esc(L.dateLabel ? L.dateLabel(S) : L.clockLabel(S)) + ' · ' + esc(D.CITIES[L.cityOf(S)].name) + '</span>' +
      '<button type="button" class="ph-night" id="ph-night" data-nightmode="1">' + (themeDark() ? '☀️ Day mode' : '🌙 Night mode') + '</button></div>' +
      (news.length ? '<div class="ph-news" aria-label="Latest news"><span class="ph-news-h">📰 Latest</span><div class="ph-ticker"><div>' + news.map(function (l) { return '<span>' + esc(l.text) + '</span>'; }).join('') + '</div></div></div>' : '') +
      huntBanner() + boardsWidget() + '<div class="apps ph-apps">' + APPS.filter(function (x) { return (x[0] !== 'style' || online.shop) && (x[0] !== 'owner' || online.isOwner) && !(x[0] === 'gidibet' && familyOn()); }).map(function (x, i) {
      var n = badge[x[0]], fresh = NEW_APPS[x[0]] && !(appsSeen()[x[0]]);
      return '<button type="button" class="app" id="app-' + x[0] + '" data-app="' + x[0] + '"><span class="app-ic" style="--a1:' + APP_TINTS[i % APP_TINTS.length][0] + ';--a2:' + APP_TINTS[i % APP_TINTS.length][1] + '">' + x[1] + (n ? '<span class="badge">' + (n > 99 ? '99+' : n) + '</span>' : fresh ? '<span class="badge new">NEW</span>' : '') + '</span><span class="app-n">' + esc(x[2]) + '</span></button>';
    }).join('') + '</div><div class="ph-home" aria-hidden="true"></div></div>';
  }

  // Assets: where your net worth sits, largest first.
  function assetsView() {
    var rows = [['💵 Cash', S.cash], ['🏦 Bank', S.bank], ['📈 Shares', L.stocksValue(S)], ['📜 Treasury bills', L.bondsHeld(S)]];
    S.properties.forEach(function (p) { rows.push(['🏠 ' + D.PROPERTIES[p.id].name, p.value]); });
    (S.vehicles || []).forEach(function (v) { rows.push([(D.VEHICLES[v.id].icon || '🚗') + ' ' + D.VEHICLES[v.id].name, Math.round(v.paid * 0.5 / 1000) * 1000]); });
    S.businesses.forEach(function (b) { rows.push(['🏪 ' + ((D.BUSINESSES[b.id] && D.BUSINESSES[b.id].name) || 'Business'), Math.round(b.paid * 0.6 / 50) * 50]); });
    var items = (S.items || []).reduce(function (a, it) { return a + Math.round(it.paid * 0.4 / 50) * 50; }, 0); if (items) rows.push(['🛋️ Furniture and things', items]);
    rows = rows.filter(function (r) { return r[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
    var total = rows.reduce(function (a, r) { return a + r[1]; }, 0) || 1, debt = L.debts(S);
    return '<div class="section" style="padding-top:0"><h3>📊 Your assets</h3><div class="wallet-card"><div class="wc-l">Net worth</div><div class="wc-big num">' + N(L.netWorth(S)) + '</div></div><div class="list">' +
      rows.map(function (r) { return '<div class="item asset-row"><div><h3>' + esc(r[0]) + '</h3><div class="asset-bar"><i style="width:' + Math.max(2, Math.round(r[1] / total * 100)) + '%"></i></div></div><span class="num">' + N(r[1]) + '</span></div>'; }).join('') +
      (debt ? '<div class="item asset-row"><div><h3>🧾 Debts</h3></div><span class="num cost">−' + N(debt) + '</span></div>' : '') + '</div><p class="note">Cars and boats count at half what you paid, furniture at 40%: resale is hard in Lagos.</p></div>';
  }
  // Houses: where you live, what you own, and the estates you can buy into.
  function housesView() {
    var H = L.homeDef(S), own = S.properties.filter(function (p) { return D.PROPERTIES[p.id].house; });
    return '<div class="section" style="padding-top:0"><h3>🏡 Houses</h3><div class="item"><div><h3>You live in ' + esc(H.name) + '</h3><div class="meta"><span>' + esc(D.DISTRICTS[H.district].name) + '</span><span>' + (H.rent ? N(L.price(S, H.rent)) + ' rent a week' : 'No rent') + '</span></div></div><button class="btn sm ghost" id="hs-home" data-tab="home">Open home</button></div>' +
      (own.length ? '<h4>You own</h4><div class="list">' + own.map(function (p) { var P = D.PROPERTIES[p.id]; return '<div class="item"><div><h3>' + esc(P.name) + '</h3><div class="meta"><span>Worth ' + N(p.value) + '</span>' + (P.weekly ? '<span class="gain">Lets for ' + N(L.price(S, P.weekly)) + '/wk</span>' : '') + '</div></div>' + (P.home && S.home !== P.home ? '<button class="btn sm" id="hs-move-' + p.id + '" data-move="' + P.home + '">Move in</button>' : '') + '</div>'; }).join('') + '</div>' : '') +
      '<div class="list"><div class="item"><div><h3>🏡 Lekki Hyde Park</h3><div class="meta"><span>Five zones by the lagoon: buy or build</span></div></div><button class="btn sm" id="hs-hp" data-place="lekki_hyde_park" data-tab="map">Open</button></div>' +
      '<div class="item"><div><h3>🔑 Rent somewhere else</h3><div class="meta"><span>Every home on the map, by price</span></div></div><button class="btn sm ghost" id="hs-rent" data-placecat="homes" data-tab="map">Browse</button></div>' +
      '<div class="item"><div><h3>🏙️ Prime addresses and land</h3><div class="meta"><span>Nicon Town to Banana Island, and plots</span></div></div><button class="btn sm ghost" id="hs-prime" data-tab="money">Property</button></div></div></div>';
  }
  // Buy: every place to spend in one launcher, plus the car dealer.
  function buyView() {
    var stores = [['🚗', 'Cars, jets and yachts', 'Lekki luxury motors and Berger', 'data-app="dealers" data-tab="phone"'], ['🏡', 'Houses and land', 'Hyde Park, prime homes and plots', 'data-app="houses" data-tab="phone"'],
      ['👗', 'Clothes and looks', 'Boutiques, aso-ebi and the tailor', 'data-app="wardrobe" data-tab="phone"'], ['🛋️', 'Furniture', 'Fill your home', 'data-tab="home"'], ['📈', 'Shares and bills', 'The stock exchange and treasury bills', 'data-app="stocks" data-tab="phone"'], ['🏪', 'A business', 'Start or grow one', 'data-tab="money"']];
    return '<div class="panel-h"><h2>🛍️ Buy</h2><span class="muted">Wallet ' + N(S.cash + S.bank) + '</span></div><div class="panel-b"><div class="buy-grid">' + stores.map(function (x, i) {
      return '<button type="button" class="buy-tile" id="buy-' + i + '" ' + x[3] + '><span>' + x[0] + '</span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></button>';
    }).join('') + '</div></div>';
  }
  function bottomNav() {
    var items = [['home', '🏠', 'Home'], ['buy', '🛍️', 'Buy'], ['map', '🗺️', 'Map'], ['phone', '📱', 'Phone']];
    return '<nav class="bnav" aria-label="Main">' + items.map(function (x) { var on = ui.tab === x[0]; return '<button type="button" class="bn' + (on ? ' on' : '') + '" id="bn-' + x[0] + '" data-tab="' + x[0] + '"' + (x[0] === 'phone' ? ' data-app=""' : '') + ' aria-current="' + (on ? 'page' : 'false') + '"><span>' + x[1] + '</span>' + x[2] + '</button>'; }).join('') + '</nav>';
  }
  function gistView() {
    return '<div class="panel-h"><h2>Gist</h2><span class="muted">What is happening in your Lagos</span></div><div class="panel-b"><ul class="feed">' + S.log.map(function (l) {
      return '<li class="' + l.kind + '"><time>Wk ' + (Math.floor(l.t / 10080) + 1) + ' · ' + D.DAYS[Math.floor(l.t / 1440) % 7] + ' ' + pad(Math.floor(l.t % 1440 / 60)) + ':' + pad(l.t % 60) + '</time>' + esc(l.text) + '</li>';
    }).join('') + '</ul></div>';
  }

  /* ---------- modal for choice events ---------- */
  // Rules 42: the day you finish a course. A ceremony card with what it opens up next.
  function gradView() {
    var P = D.STUDY && D.STUDY[ui.gradCard]; if (!P) return '';
    var K = D.STUDY_KINDS[P.kind], title = P.kind === 'degree' ? 'Convocation day!' : P.kind === 'apprentice' ? 'Freedom day!' : 'Certificate day!';
    var jobs = Object.keys(D.CAREERS).filter(function (k) { var c = D.CAREERS[k]; return c.skill === P.skill && !(c.rules && !(S.rules >= c.rules)) && !L.visitBar(S, c.district); }).sort(function (a, b) { var h = L.cityOf(S); return (L.districtCity(D.CAREERS[b].district) === h) - (L.districtCity(D.CAREERS[a].district) === h); }).slice(0, 4);
    var conf = ''; for (var i = 0; i < 24; i++) conf += '<i style="left:' + ((i * 37) % 100) + '%;animation-delay:' + ((i * 0.13) % 1.6).toFixed(2) + 's;background:' + ['#f2b600', '#16a34a', '#e0701c', '#2563eb', '#db2777'][i % 5] + '"></i>';
    return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="grad-title"><div class="sheet grad"><div class="confetti" aria-hidden="true">' + conf + '</div><span class="label">' + K.icon + ' ' + esc(K.name) + '</span><h2 id="grad-title">' + title + '</h2>' +
      '<p><b>' + esc(S.name) + '</b>, you finished <b>' + esc(P.name) + '</b> at ' + esc(P.where) + '.' + (P.kind === 'degree' ? ' Family came, cameras flashed, and the gown is going on the wall.' : P.kind === 'apprentice' ? ' Your master prayed for you, handed over your tools and the whole shop danced.' : ' Framed and on your CV.') + '</p>' +
      '<p class="note">It is on your CV now. Careers that use ' + esc(D.SKILLS[P.skill]) + ' take you without the skill level and start you one rank up' + (P.kind === 'degree' ? ', and it counts as a university degree' : '') + '.</p>' +
      (jobs.length ? '<div class="pg-chips" style="padding:0">' + jobs.map(function (k) { var c = D.CAREERS[k]; return '<span class="act-chip">💼 ' + esc(c.titles[1]) + ' · ' + esc(c.name) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="opts"><button class="btn go" id="grad-jobs" data-gradok="jobs">See careers</button><button class="btn ghost" data-back="1" id="grad-ok" data-gradok="1">Celebrate</button></div></div></div>';
  }
  // The daily streak celebration (rules 46 adds XP and your Lagos level).
  function celebView() {
    var c = ui.celebrate;
    return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="cel-title"><div class="sheet pop celebrate"><div class="pop-ic big" aria-hidden="true">🎉</div><h2 id="cel-title">Day ' + c.n + ' streak!</h2>' +
      '<div class="cel-chips"><span class="cel-chip money">+' + N(c.prize) + '</span>' + (c.xp ? '<span class="cel-chip xp">+' + c.xp + ' XP</span>' : '') + '</div>' +
      (c.up ? '<div class="cel-level">⬆️ Level ' + c.level + '!</div>' : c.level ? '<p class="note">Lagos level ' + c.level + '</p>' : '') +
      '<div class="opts"><button class="btn go" data-back="1" id="cel-ok" data-celebok="1">Nice!</button></div></div></div>';
  }
  function modal() {
    if (ui.pinAsk) return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="pin-title" style="z-index:95"><div class="sheet pop"><div class="pop-ic" aria-hidden="true">🔐</div><h2 id="pin-title">Enter your PIN</h2><p>Money is about to leave your account.</p><input id="pin-in" type="password" inputmode="numeric" maxlength="6" class="pin-in" autocomplete="off">' + (ui.pinWhy ? '<p class="why">' + esc(ui.pinWhy) + '</p>' : '') + '<div class="opts"><button class="btn go" data-pinok="1">Confirm</button><button data-back="1" class="btn ghost" data-pincancel="1">Cancel</button></div></div></div>';
    if (ui.workCard && !(S.pending && S.pending.length)) { var wc = ui.workCard; return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="wc-title"><div class="sheet pop"><div class="pop-ic" aria-hidden="true">💼</div><h2 id="wc-title">Back from work</h2><p>' + esc(wc.title) + ' · ' + esc(wc.org) + '</p>' +
      '<div class="cel-chips"><span class="cel-chip money">+' + N(wc.earned) + '</span><span class="cel-chip xp">Performance ' + wc.perf + '%' + (wc.delta != null ? ' (' + (wc.delta >= 0 ? '+' : '') + wc.delta + ')' : '') + '</span></div>' +
      (wc.promo ? '<div class="cel-level">⬆️ ' + esc(wc.promo) + '</div>' : '') + (wc.tasks != null ? '<p class="note">You handled ' + wc.tasks + ' task' + (wc.tasks === 1 ? '' : 's') + ' (' + wc.good + ' went well).</p>' : '') + (wc.task ? '<p class="note">A workplace moment is waiting for you.</p>' : '') +
      '<div class="opts"><button class="btn go" data-back="1" id="wc-ok" data-workok="1">Nice one</button></div></div></div>'; }
    if (ui.phoneSheet) return '<div class="scrim phone-sheet" role="dialog" aria-modal="true" aria-label="Your phone"><div class="ps-wrap"><button type="button" class="ps-close" data-phoneclose="1">✕ Close</button><div class="ps-phone tab-body">' + phoneView() + '</div></div></div>';
    if (ui.boutique) return boutiqueView();
    if (ui.celebrate) return celebView();
    if (ui.gradCard && D.STUDY && D.STUDY[ui.gradCard]) return gradView();
    if (S.japa && !S.japaSeen) {
      var J = D.JAPA_DESTS[S.japa.dest];
      return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="japa-title"><div class="sheet"><span class="label">Life complete · week ' + (L.week(S) + 1) + '</span><h2 id="japa-title">' + J.icon + ' You japa-ed to ' + esc(J.name) + '!</h2>' +
        '<p>' + esc(L.titledName(S)) + ', ' + esc(D.ORIGINS[S.origin].name) + '. You left Lagos with ' + N(L.netWorth(S)) + ', ' + S.stats.trips + (S.stats.trips === 1 ? ' trip' : ' trips') + ' and ' + S.stats.shifts + (S.stats.shifts === 1 ? ' shift' : ' shifts') + ' behind you. ' + esc(J.text) + '</p>' +
        shareBlock() + '<div class="opts">' + (online.db && S.replay ? '<button class="btn go" id="japa-post" data-postfame="1">Post this life to the Hall of Fame</button>' : '') +
        '<button class="btn" id="japa-new" data-new="1">Start a new life</button><button class="btn ghost" id="japa-look" data-japaseen="1">Look back at this life</button></div></div></div>';
    }
    if (S.over && !S.overSeen) {
      var text = L.challengeShareText(S).split('\n');
      return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="ch-title"><div class="sheet"><span class="label">' + esc(runName(S.challenge.id)) + ' ' + esc(S.challenge.id) + ' · time up</span><h2 id="ch-title">' + N(L.netWorth(S)) + '</h2>' +
        '<p class="squares" aria-label="Net worth by week">' + text[1] + '</p>' +
        '<p>' + esc(D.ORIGINS[S.origin].name) + ', ' + esc(S.job ? D.CAREERS[S.job.id].titles[S.job.level] : 'job hunting') + '. Everyone played this same Lagos this ' + runPeriod(S.challenge.id) + '.</p>' +
        shareBlock() + '<h3>This ' + runPeriod(S.challenge.id) + '\'s board</h3>' + weeklyBoardView() +
        '<div class="opts"><button class="btn go" id="w-post" data-wpost="1">Post to this ' + runPeriod(S.challenge.id) + '\'s board</button>' + (online.wStatus ? '<p class="note">' + esc(online.wStatus) + '</p>' : '') +
        '<button class="btn go" id="w-keep" data-wkeep="1">▶ Keep playing this life (no end date)</button>' +
        '<button class="btn ghost" id="w-life" data-wlife="1">Back to your life</button><button class="btn ghost" id="w-close" data-wclose="1">Look around</button></div></div></div>';
    }
    var ev = S.pending[0];
    if (!ev && !S.over && !S.challenge) { var rcm = recapModal(); if (rcm) return rcm; }
    if (ev) {
      if (ev.icon) return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="ev-title"><div class="sheet pop"><div class="pop-ic" aria-hidden="true">' + esc(ev.icon) + '</div><h2 id="ev-title">' + esc(ev.title) + '</h2><p>' + esc(locText(ev.text)) + '</p><div class="opts">' +
        ev.options.map(function (o, i) { return '<button class="btn' + (i === 0 ? ' go' : ' ghost') + '" id="choice-' + i + '" data-choice="' + i + '">' + esc(o) + (ev.subs && ev.subs[i] ? '<small class="ch-sub">' + esc(locText(ev.subs[i])) + '</small>' : '') + '</button>'; }).join('') + '</div></div></div>';
      return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="ev-title"><div class="sheet"><span class="label">' + L.clockLabel(S) + ' · ' + esc(D.DISTRICTS[S.loc].name) + '</span><h2 id="ev-title">' + esc(ev.title) + '</h2><p>' + esc(ev.text) + '</p><div class="opts">' +
        ev.options.map(function (o, i) { return '<button class="btn' + (i === 0 ? ' go' : ' ghost') + '" id="choice-' + i + '" data-choice="' + i + '">' + esc(o) + (ev.subs && ev.subs[i] ? '<small class="ch-sub">' + esc(ev.subs[i]) + '</small>' : '') + '</button>'; }).join('') + '</div></div></div>';
    }
    var r = S.report;
    if (r && S.reportSeen !== r.w) {
      var spent = 0, made = 0;
      Object.keys(r.out).forEach(function (k) { spent += r.out[k]; });
      Object.keys(r.inc).forEach(function (k) { made += r.inc[k]; });
      return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="rep-title"><div class="sheet"><span class="label">Weekly report card</span><h2 id="rep-title">Week ' + r.w + '</h2>' +
        '<dl class="kv"><dt>Net worth</dt><dd class="num">' + N(r.worth) + '</dd><dt>Change</dt><dd class="num ' + (r.delta >= 0 ? 'gain' : 'cost') + '">' + (r.delta >= 0 ? '+' : '') + N(r.delta) + '</dd><dt>Money in</dt><dd class="num">' + N(made) + '</dd><dt>Money out</dt><dd class="num">' + N(spent) + '</dd></dl>' +
        '<h3>Where it came from</h3>' + catBars(r.inc, 'in') + '<h3>Where it went</h3>' + catBars(r.out, 'out') +
        '<h3>Net worth by week</h3>' + sparkline(S.history, 'rep-spark') + storyCard() + shareBlock() +
        '<div class="opts"><button class="btn go" data-back="1" id="rep-ok" data-repok="1">On to week ' + (r.w + 1) + '</button></div></div></div>';
    }
    if (S.won && !S.wonSeen) {
      return '<div class="scrim" role="dialog" aria-modal="true" aria-labelledby="won-title"><div class="sheet"><span class="label">Goal complete</span><h2 id="won-title">' + esc(D.GOALS[S.won.goal].name) + '!</h2><p>' + esc(S.name) + ', you did it in ' + nOf(L.week(S) + 1, 'weeks') + '. Net worth ' + N(L.netWorth(S)) + ', ' + nOf(S.stats.trips, 'trips') + ', ' + nOf(S.stats.shifts, 'shifts') + '.</p><div class="opts"><button class="btn go" data-back="1" id="won-ok" data-wonok="1">Keep playing</button></div></div></div>';
    }
    return '';
  }

  function livesView(limit) {
    var list = lives().slice(0, limit || 5);
    if (!list.length) return '';
    return '<div class="stmt-wrap"><table class="stmt lives"><thead><tr><th>Life</th><th>Ended as</th><th class="n">Weeks</th><th class="n">Net worth</th><th class="n">Score</th></tr></thead><tbody>' + list.map(function (l) {
      return '<tr><td>' + esc(l.name) + ' <span class="muted">· ' + esc(D.ORIGINS[l.origin] ? D.ORIGINS[l.origin].name : l.origin) + '</span>' + (l.gen > 1 ? '<span class="gen-chip">Gen ' + l.gen + '</span>' : '') + (l.won ? ' <span class="gain">✓ ' + esc(D.GOALS[l.goal].name) + '</span>' : '') + (l.tampered ? ' <span class="cost">edited save</span>' : '') + '</td><td>' + esc(l.title || 'Jobless') + '</td><td class="n num">' + l.weeks + '</td><td class="n num">' + N(l.worth) + '</td><td class="n num"><b>' + l.score + '</b></td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  /* ---------- intro / new game ---------- */
  function introView() {
    var o = ui.draftOrigin ? D.ORIGINS[ui.draftOrigin] : null, hs = heirsWaiting();
    var heirCard = hs.length ? '<div class="lottery heir"><span class="label">The next generation · generation ' + (hs[0].gen || 2) + '</span><b>👪 Continue the family of ' + esc(hs[0].parent) + '</b>' +
      '<p style="margin:0">Each child inherits ' + N(hs[0].inherit) + ' after the estate costs and the family share. Choose who carries the family on.</p><div class="list">' + hs.map(function (h, i) {
        var perks = [h.school === 'intl' ? 'International school: counts as a degree' : h.school === 'private' ? 'Private school: Charisma' : h.school ? 'Public school' : 'Not yet in school',
          h.as ? h.as + ' straight-A report card' + (h.as === 1 ? '' : 's') + ': Tech' : '', h.bond >= 60 ? 'Close bond: starts calm' : 'Bond ' + h.bond].filter(Boolean);
        return '<div class="item"><div><h3>🧒 ' + esc(h.name) + '</h3><div class="meta">' + perks.map(function (p) { return '<span>' + esc(p) + '</span>'; }).join('') + '</div></div>' +
          '<button class="btn sm go" id="heir-start-' + i + '" data-heir="' + i + '">Play as ' + esc(h.name) + '</button></div>';
      }).join('') + '</div><div class="inline"><button class="btn ghost" id="heir-skip" data-heir="skip">Start someone new</button></div></div>' : '';
    return '<div class="intro">' +
      '<h1>' + brandWord() + '<span>Make it in Lagos. One week of rent at a time.</span></h1><p class="slogan">“If you can make it in Lagos, you can make it anywhere.”</p>' + heirCard +
      (ui.storageBlocked ? '<p class="save-rescued" role="status">⚠️ This browser is not letting the game save (private browsing or blocked site data), so a life you start here is lost when you close the page. Open the game in a normal tab, or allow site data for it, to keep your progress.</p>' : '') +
      (ui.saveRescued && !ui.storageBlocked ? '<p class="save-rescued" role="status">⚠️ Your saved life could not be opened on this device, so you start fresh here. A copy of it was kept, in case Support can help.</p>' : '') +
      '<p class="lede">Work, hustle, sleep through NEPA, take the danfo or the ferry, join an ajo, dodge the loan apps and the Ponzi schemes. Rent is due every Saturday at noon.</p>' +
      onboardView(o) +
      (lives().length ? '<div class="field"><span class="label">Your past lives · best scores</span>' + livesView(5) + '</div>' : '') +
      (online.db && online.fame.length ? '<div class="field">' + fameView().replace('<div class="section">', '<div>') + '</div>' : '') +
      '<div class="lottery weekly"><span class="label">Weekly Lagos ' + esc(thisWeek()) + '</span><b>Same Lagos for everybody</b><p style="margin:0">One shared seed this week: the same start, the same events. 4 weeks, highest net worth wins, and every run is replayed to check it.</p>' +
      '<div class="inline"><button class="btn go" id="w-play-intro" data-wplay="1">' + (weeklyRun() ? 'Resume this week\'s Lagos' : 'Play this week\'s Lagos') + '</button></div></div>' +
      '<details class="import"' + (ui.importMsg ? ' open' : '') + '><summary>Continue from a save code</summary><textarea id="import-code" aria-label="Paste save code" placeholder="LSG1...."></textarea><div class="inline"><button class="btn sm" id="import" data-import="1">Load save</button><span class="note">' + esc(ui.importMsg) + '</span></div></details>' +
      '<details class="import"><summary>🛡️ Safety and privacy</summary>' + safetyCard() + '</details>' +
      '<p class="note">Lasgidi is a work of fiction. In-game naira has no real value and cannot be bought or cashed out.</p>' +
      '</div>';
  }

  /* ---------- new-player setup: Profile, Look, Personality, Dream, Birth lottery, Home ---------- */
  // Your identity is your claude.ai account: there is no password or email field anywhere in the game.
  var ONB_STEPS = ['Profile', 'Look', 'Personality', 'Dream', 'Where you start', 'Birth lottery', 'Home'];
  function onb() { return ui.onb || (ui.onb = { step: 0, name: ui.draftName || '', adult: false, look: { skin: 2, hair: 0, shape: 1 }, outfit: { top: 'st_tee', bottom: 'st_jeans' }, traits: [], goal: null, home: null }); }
  // The handle shown on the first sign-up step; a placeholder until a name is typed.
  function onbHandle(n) { return !String(n || '').trim() ? '@yourname' : window.LasgidiChat ? window.LasgidiChat.handle(n) : n; }
  function onbValid(o, step) {
    if (step === 0) return o.name.trim().length > 0 && (o.adult || familyOn()); // under 18: Family mode
    if (step === 2) return o.traits.length === 2;
    if (step === 3) return !!o.goal;
    if (step === 4) return true; // Lagos unless you pick another city
    if (step === 5) return !!ui.draftOrigin;
    if (step === 6) return !!o.home;
    return true;
  }
  function onbCity() { var c = onb().city; return c && D.START_ABROAD[c] ? c : 'lagos'; }
  function onboardView(orig) {
    var o = onb(), st = o.step, body = '';
    if (st === 0) body = '<h2>Who are you in Lagos?</h2>' +
      '<div class="field"><label class="label" for="pname">Your name in the game</label><input id="pname" maxlength="24" value="' + esc(o.name) + '" placeholder="Type your name, e.g. Ade" autocomplete="off"></div>' +
      '<p class="note">Other players see you as <b id="onb-handle">' + esc(onbHandle(o.name)) + '</b>. There is no sign-up: your game is saved on this device. Lasgidi never asks for a password or an email.</p>' +
      '<label class="onb-check"><input type="checkbox" id="onb-adult"' + (o.adult ? ' checked' : '') + '> I am 18 or older</label>' +
      '<label class="onb-check"><input type="checkbox" id="onb-family"' + (familyOn() ? ' checked' : '') + '> Play in Family mode: for all ages, no chat with other players and no nightlife (you can change it in Settings)</label>';
    else if (st === 1) body = '<h2>Your look</h2><div class="onb-look"><canvas id="onb-av" width="180" height="220" aria-label="Your avatar"></canvas><div>' +
      '<span class="label">Skin tone</span><div class="pick">' + D.LOOKS.skin.map(function (c, i) { return '<button type="button" class="pick-c' + (o.look.skin === i ? ' on' : '') + '" id="onb-sk-' + i + '" data-onbskin="' + i + '" aria-label="Skin tone ' + (i + 1) + '" aria-pressed="' + (o.look.skin === i) + '" style="background:' + c + '"></button>'; }).join('') + '</div>' +
      '<span class="label">Hairstyle</span><div class="pick">' + D.LOOKS.hair.map(function (h, i) { return '<button type="button" class="pg-chip' + (o.look.hair === i ? ' sel' : '') + '" id="onb-hr-' + i + '" data-onbhair="' + i + '">' + esc(h) + '</button>'; }).join('') + '</div>' +
      '<span class="label">Body</span><div class="pick">' + D.LOOKS.shape.map(function (h, i) { return '<button type="button" class="pg-chip' + (o.look.shape === i ? ' sel' : '') + '" id="onb-sh-' + i + '" data-onbshape="' + i + '">' + esc(h) + '</button>'; }).join('') + '</div>' +
      ['top', 'bottom'].map(function (slot) { return '<span class="label">' + (slot === 'top' ? 'Top (fabric and colour)' : 'Bottoms') + '</span><div class="pick">' + Object.keys(D.CLOTHES).filter(function (k) { return D.CLOTHES[k].starter && D.CLOTHES[k].slot === slot; }).map(function (k) { var C = D.CLOTHES[k], on = o.outfit[slot] === k; return '<button type="button" class="pg-chip onb-cloth' + (on ? ' sel' : '') + '" id="onb-cl-' + k + '" data-onbcloth="' + slot + ':' + k + '" aria-pressed="' + on + '"><i style="background:' + (C.alt ? 'linear-gradient(135deg,' + C.color + ' 55%,' + C.alt + ' 55%)' : C.color) + '"></i>' + esc(C.name.replace(/ \(starter\)/, '')) + '</button>'; }).join('') + '</div>'; }).join('') +
      '<button type="button" class="btn sm ghost" id="onb-shuffle" data-onb="shuffle">🎲 Shuffle</button><p class="note">Your first outfit is free. Lace, agbada, office wear and more come later from the markets and boutiques.</p></div></div>';
    else if (st === 2) body = '<h2>Your personality</h2><p class="note">Pick exactly two. Each gives a small head start.</p><div class="onb-grid">' + Object.keys(D.TRAITS).map(function (k) {
      var T = D.TRAITS[k], on = o.traits.indexOf(k) >= 0, full = o.traits.length >= 2 && !on;
      return '<button type="button" class="onb-card' + (on ? ' sel' : '') + '" id="onb-tr-' + k + '" data-onbtrait="' + k + '" aria-pressed="' + on + '"' + (full ? ' disabled' : '') + '><span class="onb-e">' + T.icon + '</span><b>' + esc(T.name) + '</b><small>' + esc(T.text) + '</small></button>';
    }).join('') + '</div><p class="onb-count">' + o.traits.length + ' of 2 chosen</p>';
    else if (st === 3) body = '<h2>Your dream</h2><p class="note">Pick one. You can still do everything else.</p><div class="onb-grid">' + Object.keys(D.GOALS).map(function (k) {
      var G = D.GOALS[k], on = o.goal === k;
      return '<button type="button" class="onb-card' + (on ? ' sel' : '') + '" id="onb-goal-' + k + '" data-onbgoal="' + k + '" aria-pressed="' + on + '"><b>' + esc(G.name) + '</b><small>' + esc(G.text) + '</small></button>';
    }).join('') + '</div>';
    else if (st === 4) {
      // Where you start: Lagos, or a life in Accra, London, Dubai or Cape Town (you live there with no visa).
      var cs = ['lagos'].concat(Object.keys(D.START_ABROAD || {})), cur = cs.indexOf(o.city) >= 0 ? o.city : 'lagos';
      var CITY_LINE = { lagos: 'Danfo, owambe and the hustle. Eko o ni baje.', accra: 'Trotro, jollof wars and Labadi beach.', ldn: 'The Tube, rain and big money. Life costs more, pay is higher.', dxb: 'Towers, souks and the desert. Life costs more, pay is higher.', ctn: 'Table Mountain, the Waterfront and the Atlantic.' };
      body = '<h2>Where you start</h2><p class="note">Pick the city you live in. You live there with no visa, with homes, jobs and businesses there. Every other city is a trip. You can travel any time.</p><div class="onb-grid onb-citygrid">' + cs.map(function (c) {
        var on = c === cur, x = localOf(c), AB0 = D.START_ABROAD[c];
        return '<button type="button" class="onb-card onb-city' + (on ? ' sel' : '') + '" id="onb-city-' + c + '" data-onbcity="' + c + '" aria-pressed="' + on + '"><span class="onb-e">' + (CITY_ICON[c] || '📍') + '</span><b>' + esc(D.CITIES[c].name) + '</b><small>' + esc(CITY_LINE[c] || '') + '</small><small class="muted">' + (x ? esc(x.person) + ' · ' + esc(x.cur) + (AB0 && AB0.cash !== 1 && L.RULES < 49 ? ' · ' + AB0.cash + '× starting money' : '') + (L.RULES >= 49 && D.START_LOCAL[c] ? ' · LAPO Baby starts with ' + (x ? x.sym : '₦') + D.START_LOCAL[c].toLocaleString('en-US') : '') : '') + '</small><small class="slogan">“' + esc(x ? x.slogan : '') + '”</small></button>';
      }).join('') + '</div>';
    }
    else if (st === 5) body = '<h2>The birth lottery</h2><div class="lottery">' + (orig ? '<b>' + esc(orig.name) + '</b><p style="margin:0">' + esc(L.originText && L.RULES >= 49 ? L.originText(ui.draftOrigin, onbCity()) : orig.text) + '</p>' : '<p style="margin:0">Lagos decides where you start. The roll is random and happens once per life.</p>') +
      '<div class="odds"><span>LAPO Baby 50%</span><span>Ajepako 35%</span><span>Nepo Baby 15%</span></div>' + (L.RULES >= 49 ? '<div class="odds lot-cash">' + ['lapo', 'mid', 'nepo'].map(function (k) { var lx = localOf(onbCity()) || { sym: '₦', rate: 1, dp: 0 }; return '<span>' + esc(D.ORIGINS[k].name) + ': ' + fmtCur(L.startCashFor(k, onbCity()) / lx.rate, lx.sym, 0) + '</span>'; }).join('') + '</div><p class="note">Starting money is paid in the money of ' + esc(D.CITIES[onbCity()].name) + '.</p>' : '') + (orig ? '' : '<div class="inline"><button class="btn go" id="roll" data-roll="1">Roll the birth lottery</button></div>') + '</div>';
    else {
      // Rules 42: pick the city you live in. Lagos, or start a life in Accra, London, Dubai or Cape Town.
      var cities = ['lagos'].concat(Object.keys(D.START_ABROAD || {})), city = cities.indexOf(o.city) >= 0 ? o.city : 'lagos', AB = city !== 'lagos' && D.START_ABROAD[city];
      var homes = !orig ? [] : AB ? [AB.homes[ui.draftOrigin]].filter(Boolean) : (D.START_HOMES[ui.draftOrigin] || []);
      var lx = localOf(city), cm = function (n) { return lx && lx.rate !== 1 ? fmtCur(n / lx.rate, lx.sym, lx.dp) + ' (' + L.naira(n) + ')' : L.naira(n); };
      body = '<p class="note">' + (CITY_ICON[city] || '📍') + ' Starting in <b>' + esc(D.CITIES[city].name) + '</b> <button type="button" class="btn sm ghost" id="onb-city-change" data-onb="back2">Change city</button></p>' + (lx ? '<p class="note">You will be ' + (/^[AEIOU]/.test(lx.person) ? 'an' : 'a') + ' <b>' + esc(lx.person) + '</b>. “' + esc(lx.slogan) + '”' + (AB ? ' You live here with no visa, and arrive with ' + cm(orig ? (L.RULES >= 49 ? L.startCashFor(ui.draftOrigin, city) : Math.round(orig.cash * AB.cash / 1000) * 1000) : 0) + '. Other cities are trips.' : '') + '</p>' : '') +
        '<h2>Your first home</h2><p class="note">' + (orig ? esc(orig.name) + ': these are the homes your start can pay for.' : 'Roll the birth lottery first.') + ' Rent is due every Saturday at noon.</p><div class="onb-grid">' + homes.map(function (k) {
        var H = D.HOMES[k], on = o.home === k;
        return '<button type="button" class="onb-card' + (on ? ' sel' : '') + '" id="onb-home-' + k + '" data-onbhome="' + k + '" aria-pressed="' + on + '">' + (icon3d('h_' + (H.type === 'flat2' || H.type === 'flat3' ? 'flat' : H.type)) || '<span class="onb-e">🏠</span>') + '<b>' + esc(H.name) + '</b><small>' + esc(D.DISTRICTS[H.district].name) + ' · ' + cm(H.rent) + ' a week · light ' + Math.round(H.power * 100) + '%</small></button>';
      }).join('') + '</div>';
    }
    var ok = onbValid(o, st), last = st === ONB_STEPS.length - 1;
    return '<section class="onb" aria-label="Set up your life"><ol class="onb-steps" tabindex="0" aria-label="Setup steps">' + ONB_STEPS.map(function (n, i) { return '<li class="' + (i < st ? 'done' : i === st ? 'now' : '') + '"><span>' + (i < st ? '✓' : i + 1) + '</span>' + esc(n) + '</li>'; }).join('') + '</ol>' +
      '<div class="onb-body">' + body + '</div><div class="onb-nav">' + (st ? '<button type="button" class="btn ghost" id="onb-back" data-onb="back">Back</button>' :
        // Quick start sits where Back goes on later steps, so it shows without scrolling on small phones.
        '<button type="button" class="btn ghost" id="onb-quick" data-onb="quick" aria-describedby="onb-quick-note"' + (ok ? '' : ' disabled') + '>⚡ Quick start</button>') +
      (last ? '<button class="btn go" id="start" data-start="1"' + (ok ? '' : ' disabled') + '>🔑 Move in</button>' : '<button type="button" class="btn go" id="onb-next" data-onb="next"' + (ok ? '' : ' disabled') + '>Next</button>') + '</div>' +
      // Quick start: the rest of setup filled in for you (random look and personality, Freestyle, Lagos, the birth lottery rolled), straight into the game.
      (st === 0 ? '<p class="note onb-quick" id="onb-quick-note">⚡ Quick start skips the rest: we pick your look, personality and start. You can restyle later.</p>' : '') + '</section>';
  }
  function bindIntro() {
    var av = document.getElementById('onb-av');
    if (av && window.LasgidiAvatar) { try { window.LasgidiAvatar.draw(av, onb().look, onb().outfit); } catch (e) {} }
    var name = document.getElementById('pname');
    if (name && ui.draftName != null) name.value = ui.draftName;
    if (ui.draftGoal) { var g = document.getElementById('goal-' + ui.draftGoal); if (g) g.checked = true; }
  }

  function onbShuffle(o0) { var rr = function (n) { return Math.floor(Math.random() * n); }; o0.look = { skin: rr(D.LOOKS.skin.length), hair: rr(D.LOOKS.hair.length), shape: rr(D.LOOKS.shape.length) }; var sts = function (sl) { return Object.keys(D.CLOTHES).filter(function (k) { return D.CLOTHES[k].starter && D.CLOTHES[k].slot === sl; }); }, tp = sts('top'), bt = sts('bottom'); o0.outfit = { top: tp[rr(tp.length)], bottom: bt[rr(bt.length)] }; }
  // Quick start fills the setup the way a player could by hand, then moves in through the same code as the Move in button.
  function quickStart(o) {
    var rr = function (n) { return Math.floor(Math.random() * n); };
    onbShuffle(o);
    var tk = Object.keys(D.TRAITS), a = tk.splice(rr(tk.length), 1)[0]; o.traits = [a, tk[rr(tk.length)]];
    o.goal = 'freestyle'; o.city = 'lagos'; o.home = null;
    ui.seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) | 0; ui.draftOrigin = L.newGame({ seed: ui.seed }).origin;
    moveIn();
  }
  function moveIn() {
    introState();
    var ob = onb();
    S = L.newGame({ name: ui.draftName.trim() || 'Ade', goal: ui.draftGoal, seed: ui.seed, traits: ob.traits.length === 2 ? ob.traits : undefined, startHome: ob.home || undefined, look: ob.look, outfit: ob.outfit });
    // A first life opens on Do, where the welcome tour is; "what's new" is for returning players, so it is marked seen.
    ui.tab = firstRun() ? 'do' : 'map'; ui.sel = null; ui.draftOrigin = null; ui.onb = null;
    if (firstRun()) writeJSON(NEWS_KEY, NEWS.id);
    releaseOldSea();
    save(); render(); try { window.scrollTo(0, 0); } catch (e) {}
    // Keyboard and screen-reader players start on the welcome tour (or the screen's heading), not on a button that is gone.
    var ft = document.querySelector('.tour') || document.querySelector('.strip h2'); if (ft) { ft.setAttribute('tabindex', '-1'); try { ft.focus({ preventScroll: true }); } catch (e) {} }
  }
  function introState() {
    var o = onb(), name = document.getElementById('pname');
    if (name) o.name = name.value;
    ui.draftName = o.name; ui.draftGoal = o.goal || 'freestyle';
  }

  /* ---------- events ---------- */
  // An empty amount box: say so, rather than the engine's balance message (which read like an error about the balance).
  function noAmount() { run(function () { return { ok: false, msg: 'Type an amount first.' }; }); var el = document.getElementById('amt'); if (el) el.focus(); }
  function amount() {
    var el = document.getElementById('amt');
    return el ? parseInt(String(el.value).replace(/[^\d]/g, ''), 10) || 0 : 0;
  }

  // Whole rows are tappable: a tap anywhere on a list row with one action button (Do, Clock in, Play, Go, Fly)
  // presses that button. Taps on the row's own buttons, links, inputs and drop-downs work as before.
  var ROW_BTN = 'button[data-act], button[data-minigame], button[data-fly], button[data-flyvia], button[data-tripto], button[data-shopbuy], button[data-buyitem]';
  document.addEventListener('click', function (e) {
    var tg = e.target; if (!tg || !tg.closest || tg.closest('button, a, input, select, textarea, label, summary, [contenteditable]')) return;
    var row = tg.closest('.item, .act-row'); if (!row) return;
    var btns = Array.prototype.filter.call(row.querySelectorAll(ROW_BTN), function (b) { return b.closest('.item, .act-row') === row; }); if (btns.length !== 1) return;
    var b = btns[0]; e.preventDefault(); e.stopPropagation();
    if (b.disabled) { var why = row.querySelector('.why'), msg = (b.getAttribute('title') || (why && why.textContent) || 'Not available right now').trim(); ui.toasts.push({ msg: msg, ok: false }); renderToasts(); return; }
    b.click();
  }, true);
  var ONCE_KEYS = ['data-act', 'data-choice', 'data-travel', 'data-move', 'data-wait', 'data-buyb', 'data-buybond', 'data-buyp', 'data-car', 'data-drive', 'data-topup', 'data-repay', 'data-loan', 'data-sellb', 'data-upb', 'data-apply', 'data-adpost', 'data-ajo', 'data-visit', 'data-arrears'];
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-sharesave],[data-install],[data-need],[data-yfprog],[data-festprog],[data-theatrein],[data-racerun],[data-racevote],[data-huntfound],[data-welcomego],[data-signout],[data-venue],[data-venueclose],[data-venuefold],[data-venuetab],[data-venuesend],[data-tab],[data-go],[data-travel],[data-clear-sel],[data-act],[data-wait],[data-apply],[data-quit],[data-bank],[data-arrears],[data-move],[data-ajo],[data-loan],[data-repay],[data-buyb],[data-sellb],[data-visit],[data-buyp],[data-car],[data-choice],[data-copy],[data-new],[data-roll],[data-start],[data-import],[data-wonok],[data-repok],[data-copyshare],[data-sound],[data-postfame],[data-wed],[data-placecat],[data-place],[data-closeplace],[data-closeboard],[data-tripto],[data-ademoji],[data-adcolor],[data-adpost],[data-boardsel],[data-wplay],[data-wlife],[data-wclose],[data-wpost],[data-wrestart],[data-wresult],[data-homesel],[data-plotsel],[data-closepick],[data-buyplot],[data-irot],[data-istore],[data-isell],[data-idone],[data-iplace],[data-buyitem],[data-shopcat],[data-vehkind],[data-buyveh],[data-sellveh],[data-lookskin],[data-lookshape],[data-wear],[data-takeoff],[data-clothslot],[data-buycloth],[data-dealertab],[data-drive],[data-bondamt],[data-banktab],[data-buybond],[data-topup],[data-upb],[data-hmb],[data-fmb],[data-adplan],[data-adunsub],[data-picpay],[data-picsubmit],[data-picsponsor],[data-rvok],[data-rvno],[data-gem],[data-fly],[data-app],[data-wave],[data-visit2],[data-gift],[data-opengift],[data-tour],[data-quest],[data-famecity],[data-stock],[data-stockbuy],[data-stocksell],[data-streak],[data-party],[data-hirestaff],[data-firestaff],[data-buypet],[data-rehome],[data-hmo],[data-hmooff],[data-shopopen],[data-shoprestock],[data-shopads],[data-shopclose],[data-buyphone],[data-title],[data-partyplan],[data-joinparty],[data-partyact],[data-bell],[data-minigame],[data-danfodriver],[data-haggle],[data-hagoffer],[data-japa],[data-japaseen],[data-seaclose],[data-seaopen],[data-seago],[data-seapickfree],[data-seasize],[data-seabuy],[data-searelease],[data-srok],[data-srno],[data-setpref],[data-vote],[data-nysc],[data-lodge],[data-kid],[data-treat],[data-heir],[data-service],[data-interview],[data-ivsubmit],[data-build],[data-skit],[data-golive],[data-photooff],[data-phok],[data-phno],[data-govvote],[data-govmotto],[data-govrun],[data-govtab],[data-govplank],[data-govjoin],[data-govmate],[data-govprimary],[data-govcamp],[data-govconfirm],[data-ridemode],[data-shareplace],[data-deptab],[data-depcity],[data-depcabin],[data-flyclass],[data-flyjet],[data-chopper],[data-chopcity],[data-chatq],[data-chatopen],[data-chatsend],[data-chatmute],[data-copyid],[data-closechat],[data-reportopen],[data-reportsend],[data-cvshare],[data-cvfor],[data-cvopen],[data-joinclub],[data-clubact],[data-hpbuild],[data-roomenter],[data-roomopen],[data-roomspot],[data-roomleave],[data-roomnight],[data-roomhang],[data-copytext],[data-shopbuy],[data-shopequip],[data-shopadult],[data-mappop],[data-mappopclose],[data-roomclose],[data-roomsend],[data-roomfold],[data-layer],[data-airportopen],[data-airportclose],[data-airportgo],[data-fidstab],[data-fishrod],[data-fishcast],[data-fishsell],[data-fishcook],[data-photo],[data-photoclose],[data-photosave],[data-photoretake],[data-cruisefold],[data-cruiseboard],[data-cruiseopen],[data-cruisespot],[data-cruiseleave],[data-cruiseclose],[data-decksend],[data-onb],[data-onbskin],[data-onbhair],[data-onbshape],[data-onbtrait],[data-onbgoal],[data-onbhome],[data-onbcity],[data-storysave],[data-newsread],[data-spsend],[data-spok],[data-spno],[data-spend],[data-spopen],[data-sfx],[data-ajocnew],[data-ajocjoin],[data-ajocleave],[data-pxsubmit],[data-gradok],[data-ideakind],[data-ideasend],[data-lagoon],[data-storyshare],[data-onbcloth],[data-wwset],[data-wwextra],[data-wwbook],[data-wwhold],[data-wwopen],[data-huntrow],[data-huntlisten],[data-citymenu],[data-moremenu],[data-metab],[data-musicplay],[data-radiostyle],[data-radion],[data-radiobook],[data-searent],[data-celebok],[data-nightmode],[data-course],[data-arcade],[data-btq],[data-btqtab],[data-btqclose],[data-btqclear],[data-btqbuy],[data-flix],[data-adsboard],[data-adopt],[data-bae],[data-unbae],[data-relok],[data-spacetab],[data-spaceform],[data-spacego],[data-spacejoin],[data-spaceleave],[data-spaceend],[data-spacesend],[data-chipsdd],[data-psoc],[data-talk],[data-talkopen],[data-talksend],[data-peace],[data-seg],[data-fullscreen],[data-tourreplay],[data-newconfirm],[data-pinvite],[data-paybox],[data-paysend],[data-giftok],[data-propclose],[data-stepout],[data-callmum],[data-crewpick],[data-crewadd],[data-crewdel],[data-goalset],[data-bettab],[data-betleague],[data-betpick],[data-betplace],[data-hilo],[data-scopen],[data-phoneopen],[data-phoneclose],[data-workok],[data-pinok],[data-pincancel],[data-pinset],[data-pinoff],[data-pinsetup],[data-shtask],[data-shskip],[data-shleave],[data-roompeer],[data-roomhome],[data-talkto],[data-voiceplay],[data-flyvia],[data-actgrp],[data-wkeep],[data-recapok],[data-notifyask],[data-bgpick],[data-bgcpu],[data-bglevel],[data-bghost],[data-bgjoin],[data-bgstart],[data-bgleave],[data-bgroll],[data-bgpass],[data-bgagain],[data-lnshare],[data-cook],[data-newsx],[data-svcx],[data-pwinstall],[data-pwservice],[data-pwsell],[data-groc],[data-decor],[data-perk],[data-gendismiss],[data-fm],[data-papers],[data-duelask],[data-twistplay],[data-twistopen],[data-qnjoin],[data-story],[data-lifecard],[data-traindog],[data-rdecshare]');
    if (!t || t.disabled) return;
    var ds = t.dataset;
    if (ds.install) { var ie = installEvt; if (!ie) return; installEvt = null; try { ie.prompt(); ie.userChoice.then(function () { render(); }, function () { render(); }); } catch (er) { render(); } return; }
    // An impatient double tap must not do a thing twice: a second spending tap within half a second is ignored.
    var once = ONCE_KEYS.filter(function (k) { return t.hasAttribute(k); })[0];
    if (once) { var sig = once + '=' + t.getAttribute(once), nowT = Date.now(); if (ui.lastOnce && nowT - ui.lastOnce.at < (ui.lastOnce.sig === sig ? 500 : 450)) return; /* also a stray tap on whatever button slid under the finger */ ui.lastOnce = { sig: sig, at: nowT }; }
    // Transaction PIN: money-out buttons ask for it first (then it stays unlocked for 5 minutes).
    var mk = prefs.pinHash && !(ui.pinOk > Date.now()) ? MONEY_OUT.filter(function (k) { return t.hasAttribute(k); })[0] : null; if (mk) { ui.pinSel = '[' + mk + '="' + String(t.getAttribute(mk)).replace(/["\\]/g, '') + '"]'; ui.pinEl = t; ui.pinAsk = true; ui.pinWhy = ''; render(); setTimeout(function () { var pi = document.getElementById('pin-in'); if (pi) pi.focus(); }, 30); return; }
    if (ds.pinok) { var pv = (document.getElementById('pin-in') || {}).value || ''; if (pinHash(pv) === prefs.pinHash) { ui.pinOk = Date.now() + 5 * 60000; ui.pinAsk = false; ui.pinEl = null; render(); var again = ui.pinSel ? document.querySelector(ui.pinSel) : null; if (again) again.click(); } else { ui.pinWhy = 'Wrong PIN.'; render(); } return; }
    if (ds.pincancel) { ui.pinAsk = false; ui.pinEl = null; render(); return; }
    if (ds.pinset) { var p1 = (document.getElementById('pin-new') || {}).value || ''; if (!/^\d{4,6}$/.test(p1)) { ui.pinMsg = 'Use 4 to 6 digits.'; render(); return; } prefs.pinHash = pinHash(p1); writeJSON(PREF_KEY, prefs); ui.pinMsg = 'PIN is on. Money-out actions now ask for it.'; ui.pinSetup = false; render(); return; }
    if (ds.pinoff) { var p2 = (document.getElementById('pin-old') || {}).value || ''; if (pinHash(p2) !== prefs.pinHash) { ui.pinMsg = 'Wrong PIN.'; render(); return; } delete prefs.pinHash; writeJSON(PREF_KEY, prefs); ui.pinMsg = 'PIN is off.'; ui.pinSetup = false; render(); return; }
    if (ds.pinsetup) { ui.pinSetup = !ui.pinSetup; ui.pinMsg = ''; render(); return; }
    if (ds.wwopen) { ui.wwOpen = !ui.wwOpen; return; }
    if (ds.wwset) { var ws = ds.wwset.split(':'); wwDraft()[ws[0]] = ws[1]; ui.wwOpen = true; render(); return; }
    if (ds.wwextra) { var wx = wwDraft().extras, wi = wx.indexOf(ds.wwextra); if (wi >= 0) wx.splice(wi, 1); else wx.push(ds.wwextra); ui.wwOpen = true; render(); return; }
    if (ds.wwbook) { run(function () { return L.planWhiteWedding(S, wwDraft()); }); return; }
    if (ds.wwhold) { run(function () { var r = L.holdWhiteWedding(S); if (r.ok) openParty('wedding', S.wwPlan && S.wwPlan.plan.planner !== 'none'); return r; }); return; }
    if (ds.onb) {
      var o0 = onb(); introState();
      if (ds.onb === 'next' && onbValid(o0, o0.step)) o0.step = Math.min(ONB_STEPS.length - 1, o0.step + 1);
      else if (ds.onb === 'back') o0.step = Math.max(0, o0.step - 1);
      else if (ds.onb === 'back2') o0.step = 4; // back to Where you start
      else if (ds.onb === 'shuffle') onbShuffle(o0);
      else if (ds.onb === 'quick') { if (!onbValid(o0, 0)) { render(); return; } quickStart(o0); return; }
      render();
      // Keyboard and screen-reader players land on the new step's title (it is read out), not back at the top of the page:
      // the Next button is often still disabled at this point, and a disabled button cannot take focus.
      if (ds.onb !== 'shuffle') { var oh = document.querySelector('.onb h2'), nx = document.getElementById('onb-next') || document.getElementById('start'); if (oh) { oh.setAttribute('tabindex', '-1'); try { oh.focus({ preventScroll: true }); } catch (e) { oh.focus(); } try { oh.scrollIntoView({ block: 'nearest' }); } catch (e) {} } else if (nx && !nx.disabled) nx.focus(); }
      return;
    }
    if (ds.onbskin != null && t.hasAttribute('data-onbskin')) { onb().look.skin = +ds.onbskin; render(); return; }
    if (ds.onbhair != null && t.hasAttribute('data-onbhair')) { onb().look.hair = +ds.onbhair; render(); return; }
    if (ds.onbshape != null && t.hasAttribute('data-onbshape')) { onb().look.shape = +ds.onbshape; render(); return; }
    if (ds.onbtrait) { var tr0 = onb().traits, ti0 = tr0.indexOf(ds.onbtrait); if (ti0 >= 0) tr0.splice(ti0, 1); else if (tr0.length < 2) tr0.push(ds.onbtrait); render(); return; }
    if (ds.onbcloth) { var oc = ds.onbcloth.split(':'); onb().outfit[oc[0]] = oc[1]; render(); return; }
    if (ds.onbgoal) { onb().goal = ds.onbgoal; render(); return; }
    if (ds.onbhome) { onb().home = ds.onbhome; render(); return; }
    if (ds.onbcity) { var ob0 = onb(); ob0.city = ds.onbcity; ob0.home = null; render(); return; }
    if (ds.roll) {
      introState();
      ui.seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) | 0;
      ui.draftOrigin = L.newGame({ seed: ui.seed }).origin;
      render(); var st = document.getElementById('start'); if (st) st.focus();
      return;
    }
    if (ds.heir) {
      var hw = heirsWaiting()[+ds.heir || 0];
      try { localStorage.removeItem(HEIR_KEY); } catch (err) { /* ignore */ }
      if (ds.heir === 'skip' || !hw) { render(); return; }
      introState();
      S = L.newGame({ name: hw.name, goal: ui.draftGoal, seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) | 0, origin: 'heir', heir: hw });
      ui.tab = 'map'; ui.sel = null; ui.draftOrigin = null;
      releaseOldSea();
      save(); render(); return;
    }
    if (ds.start) { moveIn(); return; } // the life starts at the top, not where the sign-up page was scrolled
    if (ds.import) {
      var importFail = function (err) { ui.importMsg = /Lasgidi save code|^This browser/.test(err && err.message || '') ? err.message : 'That code looks cut off or changed. Copy the whole code again and paste it here.'; render(); };
      try {
        // A code sent through a chat app can arrive in quotes, after a message, or with invisible spaces: take the code out of it.
        var rawCode = String(document.getElementById('import-code').value || '').replace(/[\s\u00a0\u200b-\u200f\u2060\ufeff]+/g, '');
        var found = rawCode.match(/LSG\d+\.[A-Za-z0-9+\/=_-]+\.[A-Za-z0-9]+/) || rawCode.match(/LSZ1\.[A-Za-z0-9+\/]+=*/);
        if (!found && /LS[GZ]\d+\./.test(rawCode)) throw new Error('cut off'); // it starts like a code but the end is missing
        var ib0 = t;
        unpackCode(found ? found[0] : rawCode).then(function (plainCode) { try { checkImport(L.deserialize(plainCode), ib0); } catch (e1) { importFail(e1); } }, importFail);
      } catch (err) { importFail(err); }
      return;
    }
    function checkImport(r, t) {
      try {
        // Checking the code replays the whole life, which takes a few seconds on a cheap phone for a long life: say so first,
        // and let the screen show it before the check starts, so the game never looks frozen.
        var ib = t; ib.disabled = true; ib.setAttribute('aria-busy', 'true'); ib.textContent = 'Checking your save code… a long life can take a minute';
        setTimeout(function () {
          try {
            var st = r.state;
            if (!r.tampered && st.replay) {
              var re = L.replayLife(st.replay);
              if (!re || re.ledgerHash !== st.ledgerHash) r.tampered = true;
            }
            if (r.tampered) { st.tampered = true; }
            S = st;
            ui.importMsg = ''; ui.flash = r.tampered ? 'This save was edited outside the game. It loads, but it is marked as tampered.' : 'Save loaded.';
            save(); render();
          } catch (err2) { importFail(err2); }
        }, 60);
      } catch (err) { importFail(err); }
      return;
    }
    if (ds.notifyask) { askNotify(); return; }
    if (ds.lnshare) { shareLive(); return; }
    if (ds.papers != null && ds.papers !== '') { run(function () { return L.renewPapers(S, +ds.papers); }); return; }
    if (ds.fm) { ui.fm = ui.fm === ds.fm ? null : ds.fm; render(); try { syncMusic(); } catch (e) {} return; }
    if (ds.cook) { run(function () { return L.cookRecipe(S, ds.cook); }); return; }
    if (ds.pwinstall != null) { run(function () { return L.installPower(S, +ds.pwinstall); }); return; }
    if (ds.pwservice != null) { run(function () { return L.serviceGen(S, +ds.pwservice); }); return; }
    if (ds.pwsell != null) { run(function () { return L.sellItem(S, +ds.pwsell); }); return; }
    if (ds.groc) { run(function () { return L.buyGroceries(S, ds.groc, 1); }); return; }
    if (ds.decor) { var dp = ds.decor.split(':'); run(function () { return L.setDecor(S, dp[0], dp[1]); }); return; }
    if (ds.perk) { run(function () { return L.redeemPerk(S, ds.perk); }); return; }
    if (ds.bgpick) { ui.bgGame = ds.bgpick; render(); return; }
    if (ds.bgcpu) { bgNewOffline(ui.bgGame, +ds.bgcpu); return; }
    if (ds.bglevel) { ui.bgLevel = ui.bgLevel === 'easy' ? 'hard' : 'easy'; render(); return; }
    if (ds.bghost) { bgHost(ds.bghost); return; }
    if (ds.bgjoin) { bgJoin(ds.bgjoin); return; }
    if (ds.bgstart) { bgStart(); return; }
    if (ds.bgleave) { var lc = bgCurrent(); if (lc && lc.offline) { writeJSON(BG_KEY, null); render(); } else bgLeave(); return; }
    if (ds.bgroll) { ui.bgRolled = true; var rc = bgCurrent(); if (rc && BGL()) { var lg = BGL().legal(rc.state); if (lg.length === 1 && lg[0] !== -1) { render(); setTimeout(function () { bgMove(lg[0]); }, 500); return; } } render(); return; }
    if (ds.bgpass) { bgMove(-1); return; }
    if (ds.bgagain) { var ac = bgCurrent(); if (ac && ac.offline) bgNewOffline(ac.game, ac.seats.length); else { bgLeave(); } return; }
    if (ds.wplay) { introState(); playWeekly(false, /^[WMY]$/.test(ds.wplay) ? ds.wplay : 'W'); return; }
    if (!S) return;
    if (ds.wlife) { backToLife(); return; }
    if (ds.wkeep) { keepPlayingWeekly(); return; }
    if (ds.recapok) { var rk = ds.recapok.split(':'); S.recapSeen = S.recapSeen || {}; S.recapSeen[rk[0]] = +rk[1]; if (rk[0] === 'y') { var lm = periodRecaps(4); S.recapSeen.m = Math.max(S.recapSeen.m || 0, lm.length ? lm[lm.length - 1].k : 0); } save(); render(); return; }
    if (ds.wclose) { S.overSeen = true; save(); render(); return; }
    if (ds.wresult) { S.overSeen = false; render(); return; }
    if (ds.wrestart) {
      if (!ui.confirmRestart) { ui.confirmRestart = true; ui.flash = 'Tap "Restart" again to start this run over.'; render(); return; }
      ui.confirmRestart = false; ui.flash = ''; playWeekly(true); return;
    }
    if (ds.wpost) { t.disabled = true; postWeekly().then(function (m) { online.wStatus = m; render(); }); return; }
    if (ds.tab) { ui.tab = ds.tab; ui.flash = ''; ui.phoneSheet = false; if (t.hasAttribute('data-app')) ui.app = ds.app || null; if (ds.tripto) { clearPicks(); ui.sel = ds.tripto === S.loc ? null : ds.tripto; } if (ds.seaopen) { clearPicks(); ui.seaOpen = true; } if (ds.place && t.hasAttribute('data-place')) { clearPicks(); ui.place = ds.place; } if (t.hasAttribute('data-placecat')) { clearPicks(); ui.placeCat = ds.placecat || null; } render(); if (ui.tab === 'map' && (ds.tripto || (ds.place && t.hasAttribute('data-place')))) focusMap(ds.tripto, t.hasAttribute('data-place') ? ds.place : null); if (ds.seaopen && playground && playground.focusSea) playground.focusSea(); return; }
    if (ds.go) { ui.sel = ds.go === S.loc ? null : ds.go; ui.place = null; ui.board = null; render(); focusMap(ds.go); return; }
    if (ds.placecat !== undefined) { ui.placeCat = ds.placecat || null; render(); return; }
    if (ds.place) { ui.place = ds.place; ui.board = null; ui.mapPop = null; ui.sel = null; render(); return; }
    if (ds.lookskin !== undefined) { run(function () { return L.setLook(S, +ds.lookskin, S.look.hair, S.look.shape); }); return; }
    if (ds.lookshape !== undefined) { run(function () { return L.setLook(S, S.look.skin, S.look.hair, +ds.lookshape); }); return; }
    if (ds.wear) { run(function () { return L.wear(S, ds.wear); }); return; }
    if (ds.takeoff) { run(function () { return L.takeOff(S, ds.takeoff); }); return; }
    if (ds.clothslot) { ui.clothSlot = ds.clothslot; render(); return; }
    if (ds.buycloth) { run(function () { return L.buyClothes(S, ds.buycloth); }); return; }
    if (ds.buyitem) { run(function () { var r = L.buyItem(S, ds.buyitem); if (r.ok) ui.itemSel = S.items.length - 1; return r; }); return; }
    if (ds.svcx) { ui.svcHide = S.t; render(); return; }
    if (ds.newsx) { writeJSON(NEWS_KEY, NEWS.id); render(); return; }
    if (ds.gendismiss) { ui.genDismiss = S.t; if (ds.shopcat) { ui.shopCat = ds.shopcat; ui.tab = 'home'; } render(); return; }
    if (ds.shopcat) { ui.shopCat = ds.shopcat; render(); return; }
    if (ds.vehkind) { ui.vehKind = ds.vehkind; render(); return; }
    if (ds.buyveh) { run(function () { return L.buyVehicle(S, ds.buyveh); }); return; }
    if (ds.sellveh !== undefined) { if (!tapTwice(t, 'Tap again to sell')) return; run(function () { return L.sellVehicle(S, +ds.sellveh); }); return; }
    if (ds.idone) { ui.itemSel = null; render(); return; }
    if (ds.irot) { var it0 = S.items[ui.itemSel]; run(function () { var r = L.placeItem(S, ui.itemSel, it0.x, it0.y, it0.r ? 0 : 1); return r.ok ? { ok: true, msg: 'Rotated.' } : { ok: false, msg: 'No room to rotate it here. Move it first.' }; }); return; }
    if (ds.istore) { run(function () { return L.storeItem(S, ui.itemSel); }); return; }
    if (ds.isell) { var si = ui.itemSel; ui.itemSel = null; run(function () { return L.sellItem(S, si); }); return; }
    if (ds.iplace !== undefined) {
      var pi = +ds.iplace, spot = freeSpot(pi);
      run(function () { if (!spot) return { ok: false, msg: 'There is no space for it. Store or sell something first.' }; ui.itemSel = pi; return L.placeItem(S, pi, spot.x, spot.y, spot.r); });
      return;
    }
    if (ds.homesel) { clearPicks(); ui.homeSel = ds.homesel; render(); return; }
    if (ds.plotsel !== undefined) { clearPicks(); ui.plotSel = +ds.plotsel; render(); return; }
    if (ds.closepick) { clearPicks(); render(); return; }
    if (ds.buyplot !== undefined) {
      var pn = +ds.buyplot, by = plotOwnersById();
      if (by[pn] && by[pn] !== online.me) { online.status = 'Someone just bought this plot. Pick another.'; render(); return; }
      run(function () {
        var r = L.buyPlot(S, pn);
        if (r.ok && online.db && online.me) online.db.doc('plots/' + online.me).set({ plot: pn, at: Date.now() }).catch(function () {});
        return r;
      });
      return;
    }
    if (ds.boardsel) { ui.board = ds.boardsel; ui.place = null; ui.sel = null; online.status = ''; render(); return; }
    if (ds.closeplace) { ui.place = null; render(); return; }
    if (ds.closeboard) { ui.board = null; online.status = ''; render(); return; }
    if (ds.tripto) { ui.sel = ds.tripto; render(); focusMap(ds.tripto); return; }
    if (ds.ademoji) { ui.ad.emoji = +ds.ademoji; render(); return; }
    if (ds.adcolor) { ui.ad.color = +ds.adcolor; render(); return; }
    if (ds.app === 'boutique' && t.hasAttribute('data-app')) { ui.boutique = { tab: 'shop', basket: [], tryOn: {}, slot: '' }; render(); if (typeof loadThree === 'function' && threeState !== 'ready') loadThree(function () { if (ui.boutique) drawBoutique(); }); return; }
    if (ds.app != null && t.hasAttribute('data-app')) { ui.app = ds.app || null; if (ui.app && NEW_APPS[ui.app]) { var asn = appsSeen(); asn[ui.app] = 1; writeJSON(APPS_SEEN, asn); } render(); var tb = document.querySelector('.tab-body'); if (tb) tb.scrollTop = 0; return; }
    if (ds.tour) { setTour(+ds.tour); render(); return; }
    if (ds.quest) { goQuest(ds.quest); return; }
    if (ds.hirestaff) { var hk = ds.hirestaff; run(function () { return L.hireStaff(S, hk); }); return; }
    if (ds.firestaff) { if (!tapTwice(t, 'Tap again to let go')) return; var fk = ds.firestaff; run(function () { return L.fireStaff(S, fk); }); return; }
    if (ds.buypet) { var bp = ds.buypet; run(function () { return L.buyPet(S, bp); }); return; }
    if (ds.rehome) { var rp = ds.rehome; run(function () { return L.rehomePet(S, rp); }); return; }
    if (ds.hmo) { var hp = ds.hmo; run(function () { return L.joinHmo(S, hp); }); return; }
    if (ds.hmooff) { run(function () { return L.leaveHmo(S); }); return; }
    if (ds.title) { var tt = ds.title; run(function () { return L.takeTitle(S, tt); }); return; }
    if (ds.buyphone) { var bph = ds.buyphone; run(function () { return L.buyPhone(S, bph); }); return; }
    if (ds.shopopen) { var so = ds.shopopen; run(function () { return L.openShop(S, so); }); return; }
    if (ds.shoprestock) { var sr = +ds.shoprestock; run(function () { return L.restockShop(S, sr); }); return; }
    if (ds.shopads) { var sa = ds.shopads; run(function () { return L.setShopAds(S, sa); }); return; }
    if (ds.shopclose) { run(function () { return L.closeShop(S); }); return; }
    if (ds.party || ds.partyplan) {
      var pk = ds.party || ds.partyplan, plan = !!ds.partyplan;
      run(function () {
        var r = L.hostParty(S, pk, plan);
        if (r.ok) openParty(pk, plan);
        return r;
      });
      return;
    }
    if (ds.seaopen) { clearPicks(); ui.seaOpen = true; render(); if (playground && playground.focusSea) playground.focusSea(); return; }
    if (ds.seago) { var sg = ds.seago.split(','); ui.seaSel = { x: +sg[0], y: +sg[1], w: 2, h: 2 }; ui.seaOpen = true; render(); return; }
    if (ds.seapickfree) { ui.seaSel = null; render(); return; }
    if (ds.seaclose) { ui.seaOpen = false; ui.seaSel = null; render(); return; }
    if (ds.seasize) { var sz = ds.seasize.split('x'); if (ui.seaSel) { ui.seaSel.w = +sz[0]; ui.seaSel.h = +sz[1]; } render(); return; }
    if (ds.seabuy) {
      var sel = seaSel(); if (!sel || sel.bad) return;
      run(function () {
        var r = L.buySeaPlots(S, sel.x, sel.y, sel.w, sel.h);
        if (r.ok && online.db && online.me) online.db.doc('sea/' + online.me).set({ x: sel.x, y: sel.y, w: sel.w, h: sel.h, at: Date.now() }).catch(function () { online.seaStatus = 'Saved in your life, but the shared map refused it.'; render(); });
        if (r.ok) ui.seaSel = null;
        return r;
      });
      return;
    }
    if (ds.searent) {
      var sel2 = seaSel(); if (!sel2 || sel2.bad) return;
      run(function () {
        var r = L.rentSeaPlots(S, sel2.x, sel2.y, sel2.w, sel2.h);
        if (r.ok && online.db && online.me) {
          var old = myRentDoc(), same = old && old.x === sel2.x && old.y === sel2.y && old.w === sel2.w && old.h === sel2.h && typeof old.until === 'number' && old.until > Date.now();
          online.db.doc('sea/' + online.me).set({ x: sel2.x, y: sel2.y, w: sel2.w, h: sel2.h, at: same ? old.at : Date.now(), until: (same ? old.until : Date.now()) + D.SEA.rentDays * 86400000 }).catch(function () { online.seaStatus = 'Paid, but the shared map refused it.'; render(); });
        }
        if (r.ok) ui.seaSel = null;
        return r;
      });
      return;
    }
    if (ds.searelease) { run(function () { var r = L.releaseSeaPlots(S); if (r.ok && online.db && online.me) online.db.doc('sea/' + online.me).set({ x: 0, y: 0, w: 0, h: 0, at: Date.now() }).catch(function () {}); return r; }); return; }
    if (ds.photooff && online.db && online.me) { online.db.doc('photooff/' + online.me).set({ off: ds.photooff === '1', at: Date.now() }).catch(function () { online.photoStatus = 'That could not be saved. Try again.'; render(); }); return; }
    if ((ds.phok || ds.phno) && online.db && online.canEdit) {
      var pid = ds.phok || ds.phno, pr = (online.photoreview || []).filter(function (x) { return x.id === pid; })[0];
      if (!pr) return;
      if (ds.phok && t.getAttribute('data-seen') !== seenHash(pr.raw)) { online.photoStatus = 'That picture just changed. Look at it again before approving.'; render(); return; }
      if (ds.phno) { online.db.doc('photoreview/' + pid).update({ status: 'rejected' }).then(function () { render(); }, function () {}); return; }
      online.db.doc('photo/' + pid).set({ img: pr.raw.img, approvedAt: Date.now() }).then(function () { return online.db.doc('photoreview/' + pid).update({ status: 'approved' }); }).then(function () { render(); }, function () {});
      return;
    }
    if (ds.srok || ds.srno) {
      var rid = ds.srok || ds.srno, rr = (online.seareview || []).filter(function (x) { return x.id === rid; })[0];
      if (!rr || !online.db) return;
      if (ds.srok && t.getAttribute('data-seen') !== seenHash(rr.raw)) { online.seaStatus = 'That picture just changed. Look at it again before approving.'; render(); return; }
      if (ds.srno) { online.db.doc('seareview/' + rid).update({ status: 'rejected' }).then(function () { render(); }); return; }
      var ok0 = { img: rr.raw.img, x: rr.raw.x, y: rr.raw.y, w: rr.raw.w, h: rr.raw.h, approvedAt: Date.now() }; if (adCap(rr.raw.cap)) ok0.cap = adCap(rr.raw.cap); if (adLink(rr.raw.link)) ok0.link = adLink(rr.raw.link);
      online.db.doc('seaimg/' + rid).set(ok0)
        .then(function () { return online.db.doc('seareview/' + rid).update({ status: 'approved' }); }).then(function () { render(); }, function () {});
      return;
    }
    if (ds.japa) { var jd = ds.japa; run(function () { return L.japaFly(S, jd); }); return; }
    if (ds.japaseen) { S.japaSeen = true; S.wonSeen = true; save(); render(); return; }
    if (ds.haggle) { ui.haggle = ui.haggle && ui.haggle.id === ds.haggle ? null : { id: ds.haggle }; render(); return; }
    if (ds.hagoffer && ui.haggle) {
      var hid = ui.haggle.id, off = +ds.hagoffer;
      run(function () { var r = L.haggleBuy(S, hid, off); if (r.ok) ui.haggle = null; else ui.haggle = { id: hid, msg: r.msg, counter: r.counter }; return r; });
      return;
    }
    if (ds.danfodriver) { var dv = ds.danfodriver === '1'; run(function () { return L.setDanfoDriver(S, dv); }); return; }
    if (ds.minigame) { openMinigame(ds.minigame); return; }
    if (ds.nysc) { var nk = ds.nysc; run(function () { return nk === 'register' ? L.nyscRegister(S) : nk === 'camp' ? L.nyscCamp(S) : nk === 'cds' ? L.nyscCDS(S) : nk === 'retain' ? L.nyscRetain(S) : L.nyscWork(S); }); return; }
    if (ds.skit) { var sk = ds.skit; run(function () { return L.shootSkit(S, sk); }); return; }
    if (ds.golive) { run(function () { return L.goLive(S); }); return; }
    if (ds.build) { run(function () { return L.buildStage(S); }); return; }
    if (ds.service) { run(function () { return L.serviceCars(S); }); return; }
    if (ds.treat) { run(function () { return L.treatMalaria(S); }); return; }
    if (ds.kid) { var kp = ds.kid.split(':'), ki = +kp[1]; run(function () { return kp[0] === 'hw' ? L.helpHomework(S, ki) : L.kidOuting(S, ki); }); return; }
    if (ds.lodge) { var lg = ds.lodge; run(function () { return L.sleepAway(S, lg); }); return; }
    if (ds.joinparty) { ui.visit = ds.joinparty; ui.tab = 'do'; render(); syncPresence(); return; }
    if (ds.partyact) {
      var host = ui.visit, pt2 = host && partyOf(host), act = ds.partyact;
      if (!pt2) return;
      run(function () { return L.joinParty(S, host + ':' + pt2.at, act); });
      return;
    }
    if (ds.bell) {
      if (!online.room) return;
      online.room.emit('wave', { to: ds.bell, bell: true }).then(function () { ui.toasts.push({ msg: '🔔 Ding dong! ' + nameOf(ds.bell) + ' knows you are here.', ok: true }); render(); }, function () {});
      return;
    }
    if (ds.streak) { var sid = gemToday(); run(function () { var r = L.claimStreak(S, sid); if (r && r.ok) { var si = L.streakInfo(S, sid); ui.celebrate = r.streak || { n: si.n, prize: si.prize }; ui.toasts = ui.toasts || []; setTimeout(function () { play('fanfare'); }, 120); } return r; }); return; }
    if (ds.course && t.hasAttribute('data-course')) { if (e.target.closest('.course-card')) return; ui.course = ui.course === ds.course ? null : ds.course; render(); return; }
    if (ds.arcade) { if (window.LasgidiArcade) { play('tap'); window.LasgidiArcade.open(ds.arcade, function () { render(); }); } return; }
    if (ds.btqtab) { ui.boutique.tab = ds.btqtab; ui.boutique.msg = ''; render(); return; }
    if (ds.btqclose) { ui.boutique = null; render(); return; }
    if (ds.btqclear) { ui.boutique.basket = []; ui.boutique.tryOn = {}; render(); return; }
    if (ds.btq) { var Bq = ui.boutique, Cq = D.CLOTHES[ds.btq]; if (!Cq) return; Bq.msg = '';
      if (Bq.tab === 'wardrobe') { run(function () { return L.wear(S, ds.btq); }); return; }
      var bi = Bq.basket.indexOf(ds.btq); if (bi >= 0) { Bq.basket.splice(bi, 1); if (Bq.tryOn[Cq.slot] === ds.btq) delete Bq.tryOn[Cq.slot]; } else { Bq.basket = Bq.basket.filter(function (k) { return D.CLOTHES[k].slot !== Cq.slot; }); Bq.basket.push(ds.btq); Bq.tryOn[Cq.slot] = ds.btq; }
      render(); return; }
    if (ds.btqbuy) { var Bb = ui.boutique, got = 0, fail = ''; run(function () { var last = null; Bb.basket.slice().forEach(function (k) { var r = L.buyClothes(S, k); if (r.ok) got++; else if (!fail) fail = r.msg; last = r; }); return last ? { ok: got > 0, msg: got ? 'You bought ' + got + ' item' + (got === 1 ? '' : 's') + ' and put the look on.' + (fail ? ' ' + fail : '') : fail } : null; });
      if (got) { Bb.basket = []; Bb.tryOn = {}; Bb.msg = '🛍️ New look bought and on!'; play('cashIn'); } else Bb.msg = fail; render(); return; }
    if (ds.flix) { ui.flixTab = ds.flix; render(); return; }
    if (ds.adsboard) { var bq = D.BILLBOARDS.filter(function (x) { return L.districtCity(x.district) === L.cityOf(S); })[0] || D.BILLBOARDS[0]; ui.tab = 'map'; ui.app = null; clearPicks(); ui.board = bq.id; render(); return; }
    if (ds.adopt) { run(function () { return L.adoptBaby(S); }); return; }
    if (ds.bae) { var lb = myLinks(); if (lb.bae.indexOf(ds.bae) < 0 && lb.bae.length < 4) lb.bae.push(ds.bae); setLinks(lb); ui.toasts.push({ msg: theirLinks(ds.bae).bae.indexOf(online.me) >= 0 ? '💞 You and ' + nameOf(ds.bae) + ' are now baes!' : '💘 Asked ' + nameOf(ds.bae) + '. They have to say yes.', ok: true }); render(); return; }
    if (ds.unbae) { if (!tapTwice(t, 'Tap again to break up')) return; var lu = myLinks(); lu.bae = lu.bae.filter(function (x) { return x !== ds.unbae; }); setLinks(lu); render(); return; }
    if (ds.relok) { var lr = myLinks(), sel = document.getElementById('rel-' + ds.relok); lr.fam[ds.relok] = sel && REL[sel.value] ? sel.value : 'cousin'; setLinks(lr); ui.toasts.push({ msg: theirLinks(ds.relok).fam[online.me] ? '👪 ' + nameOf(ds.relok) + ' is now family!' : '👪 Asked ' + nameOf(ds.relok) + ' to add you as family.', ok: true }); render(); return; }
    if (ds.spacetab) { ui.spaceTab = ds.spacetab; render(); return; }
    if (ds.spaceform != null && t.hasAttribute('data-spaceform')) { ui.spaceForm = ds.spaceform === '1'; ui.spaceWhy = ''; render(); return; }
    if (ds.spacego) { var ti2 = document.getElementById('space-title'), tt = (ti2 ? ti2.value : '').trim(), cl = CH.clean(tt.slice(0, 60)); if (!tt || !cl.ok) { ui.spaceWhy = tt ? cl.why : 'Give your Space a title.'; ui.spaceDraft = tt; render(); return; }
      var sid2 = ''; for (var q = 0; q < 8; q++) sid2 += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)];
      ui.mySpace = { id: sid2, t: cl.text, at: Date.now() }; ui.inSpace = sid2; ui.spaceForm = false; ui.spaceDraft = ''; syncPresence(); play('ping'); render(); return; }
    if (ds.spacejoin) { ui.inSpace = ds.spacejoin; ui.tab = 'phone'; ui.app = 'spaces'; syncPresence(); render(); return; }
    if (ds.spaceleave) { ui.inSpace = null; syncPresence(); render(); return; }
    if (ds.spaceend) { ui.mySpace = null; ui.inSpace = null; syncPresence(); render(); return; }
    if (ds.spacesend) { var si3 = document.getElementById('space-in'), tx = (si3 ? si3.value : '').trim(), cr = CH.clean(tx.slice(0, 140)); if (!tx) return; if (!cr.ok) { ui.spaceWhy = cr.why; render(); return; }
      var wt = CH.canSend(online.sentTimes, Date.now(), online.blocked); if (wt) { ui.spaceWhy = wt; render(); return; } ui.spaceWhy = ''; online.sentTimes = online.sentTimes.concat([Date.now()]).slice(-12);
      online.spaceChat = (online.spaceChat || []).concat([{ space: ui.inSpace, by: online.me || 'me', text: cr.text, at: Date.now() }]).slice(-40);
      if (online.room) online.room.emit('deck', { space: ui.inSpace, text: cr.text }).catch(function () {}); render(); return; }
    if (ds.story) { if (ds.story === 'go') storyGo(); else if (ds.story === 'share') { var cm = chapterMoment(); if (cm) shareMoment(cm); } else storyScene(ds.story); return; }
    if (ds.rdecshare) { var rm = rdecMoment(); if (rm) shareMoment(rm); return; }
    if (ds.traindog) { run(function () { return L.trainDog(S); }); return; }
    if (ds.lifecard) { shareMoment(lifeMoment()); return; }
    if (ds.qnjoin) { ui.qnLeft = false; qnJoin(); return; }
    if (ds.twistplay) { twistPlay(); return; }
    if (ds.twistopen) { ui.twistOpen = !ui.twistOpen; render(); return; }
    if (ds.duelask) { var dk = ds.duelask.split(':'); duelAsk(dk.slice(1).join(':'), dk[0]); return; }
    if (ds.psoc) { var pk = ds.psoc.split(':'), pkind = pk[0], pby = pk.slice(1).join(':'); run(function () { return L.playerSocial(S, pkind); }); if (online.room) online.room.emit('wave', { to: pby, kind: pkind }).catch(function () {}); return; }
    if (ds.talk) { startTalk(); return; }
    if (ds.actgrp) { e.preventDefault(); var dg = t.closest('details'); ui.actGrp = ui.actGrp || {}; ui.actGrp[ds.actgrp] = !(dg && dg.open); render(); return; }
    if (ds.talkto) { if (!ui.listening) startTalk(ds.talkto); return; }
    if (ds.voiceplay) { var vp0 = ds.voiceplay.split(':'), vby = vp0[0], vat0 = +vp0[1], vm = ((online.chats[vby === online.me ? ui.chatWith : vby] || []).filter(function (m) { return m.vat === vat0; })[0] || {}); playVoice(vby, vat0, vm.text || ''); return; }
    if (ds.talkopen) { ui.talkOpen = !ui.talkOpen; render(); return; }
    if (ds.talksend) { var ti3 = document.getElementById('talk-in'); sendTalk(ti3 ? ti3.value.trim() : ''); return; }
    if (ds.peace) { if (online.room) online.room.emit('deck', { here: S.loc, peace: true }).catch(function () {}); ui.toasts.push({ msg: '✌️ Peace sent to everyone here.', ok: true }); render(); return; }
    if (ds.seg) { var sp2 = ds.seg.split(':'), sk = sp2[0], sv = sp2[1];
      if (sk === 'night') prefs.theme = sv === 'on' ? 'dark' : sv === 'off' ? 'light' : undefined;
      else if (sk === 'layout') prefs.big = sv === 'comfortable';
      else if (sk === 'gfx') { prefs.gfx = sv === '4k' ? '4k' : 'std'; if (prefs.gfx === '4k' && liteOn()) prefs.lite = false; writeJSON(PREF_KEY, prefs); location.reload(); return; }
      else if (sk === 'lite') { prefs.lite = sv === 'auto' ? null : sv === 'on'; writeJSON(PREF_KEY, prefs); location.reload(); return; }
      else if (sk === 'lang') prefs.lang = sv;
      else if (sk === 'money') prefs.usd = sv === 'usd';
      else if (sk === 'dm') prefs.dm = sv;
      writeJSON(PREF_KEY, prefs); applyPrefs(); render(); return; }
    if (ds.fullscreen) { var de = document.documentElement; try { if (document.fullscreenElement) document.exitFullscreen(); else if (de.requestFullscreen) de.requestFullscreen(); else if (de.webkitRequestFullscreen) de.webkitRequestFullscreen(); } catch (e) {} return; }
    if (ds.tourreplay) { setTour(0); ui.tab = 'home'; ui.app = null; render(); return; }
    if (ds.newconfirm) { ui.newConfirm = !ui.newConfirm; render(); return; }
    if (ds.pinvite) { var ib = ds.pinvite; if (!online.room) return; online.room.emit('wave', { to: ib, invite: true }).then(function () { (online.chats[ib] = online.chats[ib] || []).push({ sys: 'invited', me: true, at: Date.now() }); markDuo(ib, 'me'); ui.toasts.push({ msg: '🏠 You invited ' + nameOf(ib) + ' over.', ok: true }); render(); }, function () {}); return; }
    if (ds.paybox) { ui.payBox = ui.payBox === ds.paybox ? null : ds.paybox; render(); return; }
    if (ds.paysend) { var pb = ds.paysend, pa = document.getElementById('pay-amt'), amt2 = Math.round(+(pa ? pa.value : 0)); if (!online.room) return; var res2 = null, cap2 = giftCap(pb);
      if (cap2 === 0 || amt2 > cap2) { ui.toasts.push({ msg: cap2 === 0 ? nameOf(pb) + '\'s life cannot take money gifts.' : nameOf(pb) + ' can take at most ' + N(cap2) + ' in one gift. Nothing was sent.', ok: false }); renderToasts(); return; }
      run(function () { res2 = L.giftOutAny(S, amt2); return res2; });
      if (res2 && res2.ok) { var ref = ''; for (var q2 = 0; q2 < 12; q2++) ref += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]; online.room.emit('wave', { to: pb, money: res2.amount, ref: ref }).catch(function () {}); (online.chats[pb] = online.chats[pb] || []).push({ sys: 'money', me: true, amt: res2.amount, at: Date.now() }); markDuo(pb, 'me'); ui.payBox = null; render(); }
      return; }
    if (ds.giftok) { var gp = ds.giftok.split(':'), gref = gp.pop(), gby = gp.join(':'), gm = (online.chats[gby] || []).filter(function (m) { return m.ref === gref && !m.me; })[0]; if (!gm || gm.took) return;
      run(function () { var r3 = L.giftInAny(S, gm.amt, gref); if (r3.ok) gm.took = true;
        else if (/not valid/.test(r3.msg || '')) r3 = { ok: false, msg: !(S.rules >= 47) ? 'Your life started before money gifts were added, so it cannot take this gift. Start a new life to receive money.' : 'This life can take gifts of up to ' + N(L.giftMax(S)) + '; this one was ' + N(gm.amt) + '. Ask them to send a smaller amount.' };
        return r3; }); return; }
    if (ds.callmum) { ui.mumSaid = MUMMY[Math.floor(Math.random() * MUMMY.length)]; play('ping'); if (prefs.sound) say(ui.mumSaid, { force: true }); render(); return; }
    if (ds.crewpick) { ui.crewPick = !ui.crewPick; render(); return; }
    if (ds.crewadd) { var cw = (readJSON(CREW_KEY, []) || []).filter(function (x) { return x !== ds.crewadd; }); cw.push(ds.crewadd); writeJSON(CREW_KEY, cw.slice(-12)); ui.toasts.push({ msg: '👥 ' + nameOf(ds.crewadd) + ' joined your hunt crew.', ok: true }); render(); return; }
    if (ds.crewdel) { writeJSON(CREW_KEY, (readJSON(CREW_KEY, []) || []).filter(function (x) { return x !== ds.crewdel; })); render(); return; }
    if (ds.goalset) { run(function () { return L.changeGoal(S, ds.goalset); }); return; }
    if (ds.bettab) { ui.betTab = ds.bettab; render(); return; }
    if (ds.betleague) { ui.betLeague = ds.betleague; render(); return; }
    if (ds.betpick) { var bp = ds.betpick.split(':'); ui.betSel = ui.betSel && ui.betSel.m === bp[0] && ui.betSel.k === +bp[1] ? null : { m: bp[0], k: +bp[1] }; render(); return; }
    if (ds.betplace) { var bs = document.getElementById('bet-stake'), sk = Math.round(+(bs ? bs.value : 0)); ui.betStake = sk; var sl = ui.betSel; run(function () { var r = L.placeBet(S, sl.m, sl.k, sk); if (r.ok) ui.betSel = null; return r; }); return; }
    if (ds.hilo) { var hs = document.getElementById('hl-stake'), hk = Math.round(+(hs ? hs.value : 0)); ui.betStake = hk; run(function () { var r = L.highLow(S, ds.hilo, hk); if (r.card) ui.hlCard = r.card; return r; }); return; }
    if (ds.scopen != null && t.hasAttribute('data-scopen')) { ui.scOpen = ds.scopen || null; render(); var tb2 = document.querySelector('.tab-body'); if (tb2) tb2.scrollTop = 0; return; }
    if (ds.phoneopen) { ui.phoneSheet = true; ui.app = null; render(); return; }
    if (ds.phoneclose) { ui.phoneSheet = false; render(); return; }
    if (ds.shtask != null && t.hasAttribute('data-shtask') && ui.shiftLive && ui.shiftLive.task) { var L1 = ui.shiftLive, risky = ds.shtask === '0', win = risky ? Math.random() < 0.35 + L.skillLevel(S, L1.skill) * 0.06 : true; L1.done++; if (win) L1.good++; L1.perf = Math.max(10, Math.min(99, L1.perf + (risky ? (win ? 12 : -8) : 3))); ui.toasts.push({ msg: risky ? (win ? '✅ It went well!' : '😬 That did not land.') : '👍 Safe choice.', ok: win }); L1.task = null; L1.next = Date.now() + 9000; renderShiftHud(); return; }
    if (ds.shskip) { if (ui.shiftLive) { ui.shiftLive.task = null; ui.shiftLive.start = Date.now() - ui.shiftLive.dur; endLiveShift(true); } return; }
    if (ds.shleave) { var L2 = ui.shiftLive; if (!L2) return; if (leaveArmed(L2)) { endLiveShift(false); return; } L2.leaveAt = Date.now(); t.textContent = leaveLabel(L2); t.className = 'sh-sure'; return; }
    if (ds.workok) { ui.workCard = null; render(); return; }
    if (ds.propclose) { ui.propCard = null; render(); return; }
    if (ds.stepout) { openStreet(); return; }
    if (ds.chipsdd) { ui.chipsOpen = !ui.chipsOpen; render(); return; }
    if (ds.nightmode) { prefs.theme = themeDark() ? 'light' : 'dark'; writeJSON(PREF_KEY, prefs); applyPrefs(); render(); return; }
    if (ds.celebok) { ui.celebrate = null; render(); return; }
    if (ds.stock) { ui.stock = ui.stock === ds.stock ? null : ds.stock; render(); return; }
    if (ds.stockbuy) { var sb = ds.stockbuy.split(':'); run(function () { return L.buyStock(S, sb[0], +sb[1]); }); return; }
    if (ds.stocksell) { var sl = ds.stocksell.split(':'); run(function () { return L.sellStock(S, sl[0], +sl[1]); }); return; }
    if (ds.famecity != null && t.hasAttribute('data-famecity')) { ui.fameCity = ds.famecity || null; render(); return; }
    if (ds.wave) {
      var wid = ds.wave; if (!online.room) return;
      online.waved[wid] = Date.now();
      online.room.emit('wave', { to: wid }).then(function () { ui.toasts.push({ msg: '👋 You waved at ' + nameOf(wid) + '.', ok: true }); render(); }, function () { ui.toasts.push({ msg: 'Waving is not open here yet.', ok: false }); render(); });
      render(); return;
    }
    if (t.hasAttribute('data-visit2')) { ui.visit = ds.visit2 || null; ui.tab = 'do'; render(); syncPresence(); return; }
    if (ds.gift) {
      var to = ds.gift, sel = document.getElementById('giftsel-' + to), gid2 = sel ? sel.value : 'suya';
      var gr = L.sendGift(S, gid2);
      if (!gr.ok) { run(function () { return gr; }); return; }
      online.db.doc('gifts/' + online.me).set({ to: to, gift: gid2, at: Date.now() })
        .then(function () { run(function () { return { ok: true, msg: D.GIFTS[gid2].icon + ' Gift sent to ' + nameOf(to) + '.' }; }); }, function () { run(function () { return { ok: false, msg: 'Paid, but the gift could not be delivered. Try again.' }; }); });
      save(); return;
    }
    if (ds.opengift) {
      var gx = online.giftsIn.filter(function (x) { return x.from === ds.opengift; })[0];
      if (gx) run(function () { return L.openGift(S, gx.from + ':' + gx.raw.at, gx.raw.gift); });
      return;
    }
    if (ds.visa) { var vcity = ds.visa === '1' ? 'ldn' : ds.visa; run(function () { return vcity === 'ldn' ? L.applyVisa(S) : L.applyVisa(S, vcity); }); return; }
    if (ds.flyvia) { var fv = ds.flyvia.split(':'), vf = S.loc, vt = S.t; ui.trainTrip = /^train/.test(fv[1]); run(function () { var c1 = L.travel(S, fv[2], 'cab'); if (!c1.ok) return c1; var r = L.intercity(S, fv[0], fv[1]); if (r.ok) { ui.sel = null; ui.place = null; ui.placeCat = null; showRide(vf, S.loc, fv[1] === 'bus' ? 'coach' : /^train/.test(fv[1]) ? 'rail' : 'flight', vt); } return r; }, 'travel'); return; }
    if (ds.fly) { var fp = ds.fly.split(':'), ff = S.loc, ft = S.t; ui.trainTrip = /^train/.test(fp[1]); run(function () { var r = L.intercity(S, fp[0], fp[1]); if (r.ok) { ui.sel = null; ui.place = null; ui.placeCat = null; showRide(ff, S.loc, fp[1] === 'bus' ? 'coach' : /^train/.test(fp[1]) ? 'rail' : 'flight', ft); } return r; }, 'travel'); return; }
    if (ds.gem) { var gid = gemToday(), gn = +ds.gem; run(function () { return L.collectGem(S, gid, gn); }); return; }
    if (ds.picsubmit) {
      var draft = ui.picDraft, bid = ds.picsubmit, pl = ui.ad.plan || 'day';
      if (!draft) return;
      online.picStatus = 'Sending…'; render();
      online.db.doc('adreview/' + online.me).set({ img: draft, board: bid, plan: pl, sub: randSub(), at: Date.now() })
        .then(function () { ui.picDraft = null; online.picStatus = 'Sent. You will see it here once the owner approves it.'; render(); }, function (err) { online.picStatus = picWriteError(err); render(); });
      return;
    }
    if (ds.picsponsor) {
      var sd = ui.picDraft, sp = D.AD_PLANS[ui.ad.plan || 'day'];
      if (!sd || !online.canEdit) return;
      online.db.doc('sponsored/p' + randSub()).set({ img: sd, board: ds.picsponsor, at: Date.now(), until: Date.now() + sp.days * 24 * 3600e3 })
        .then(function () { ui.picDraft = null; online.picStatus = 'Posted as a sponsored picture for ' + sp.name + '.'; render(); }, function (err) { online.picStatus = picWriteError(err); render(); });
      return;
    }
    if (ds.picpay) {
      var ap = myPicture().approved;
      if (!ap) return;
      t.disabled = true;
      var pr = L.rentBoard(S, ap.board, ap.plan);
      if (!pr.ok) { run(function () { return pr; }); return; }
      online.db.doc('adpaid/' + online.me).set({ sub: ap.sub, board: ap.board, until: Date.now() + pr.days * 24 * 3600e3, at: Date.now() })
        .then(function () { online.picStatus = ''; run(function () { return { ok: true, msg: 'Your picture is on air at ' + boardName(ap.board) + '.' }; }); }, function (err) { run(function () { return { ok: false, msg: 'Paid, but ' + picWriteError(err).toLowerCase() }; }); });
      save(); return;
    }
    if (ds.rvok || ds.rvno) {
      var rid = ds.rvok || ds.rvno, row = online.adreview.filter(function (r) { return r.id === rid; })[0];
      if (!row) return;
      if (ds.rvok && t.getAttribute('data-seen') !== seenHash(row.raw)) { online.picStatus = 'That picture just changed. Look at it again before approving.'; render(); return; }
      var done = function () { online.adreview = online.adreview.filter(function (r) { return r.id !== rid; }); render(); };
      if (ds.rvno) { online.db.doc('adreview/' + rid).update({ status: 'rejected' }).then(done, function (err) { online.picStatus = picWriteError(err); render(); }); return; }
      var rr = row.raw;
      online.db.doc('adimg/' + rid).set({ img: rr.img, board: rr.board, plan: rr.plan, sub: rr.sub, approvedAt: Date.now() })
        .then(function () { return online.db.doc('adreview/' + rid).update({ status: 'approved' }); })
        .then(done, function (err) { online.picStatus = picWriteError(err); render(); });
      return;
    }
    if (ds.adplan) { ui.ad.plan = ds.adplan; render(); return; }
    if (ds.adunsub) { setAdSub(null); ui.ad.renew = false; online.status = 'Subscription cancelled. Your current ad runs until it ends.'; render(); return; }
    if (ds.adpost) {
      t.disabled = true;
      postAd(ds.adpost).then(function (res) { online.status = res.msg; run(function () { return res; }); });
      return;
    }
    if (ds.clearSel) { ui.sel = null; render(); return; }
    if (ds.travel) { var from0 = S.loc, mode0 = ds.mode, t0 = S.t; ui.trainTrip = mode0 === 'ferry' || mode0 === 'boat'; run(function () { var r = L.travel(S, ds.travel, ds.mode); if (r.ok) { ui.sel = null; ui.trip = { from: from0, to: S.loc, mode: mode0, at: Date.now() }; showRide(from0, S.loc, mode0, t0); } return r; }, 'travel'); return; }
    if (ds.act === 'work_shift' && ui.shiftLive) return; // already on shift: the shift panel is open, so a stale "Do it" must not pay it out early
    if (ds.act === 'work_shift' && !ui.shiftLive && S.job && !t.hasAttribute('data-quick')) { startLiveShift(); return; }
    if (ds.act) { var aid0 = ds.act, alab0 = ((availMemo().filter(function (x) { return x.id === aid0; })[0]) || {}).label; run(function () { var r = L.doAction(S, aid0); if (r && r.ok && r.shift) ui.workCard = r.shift; if (r && r.ok) { try { actVoice(alab0); } catch (e) {} clubMoment(aid0); ui.activity = activityFor(aid0); ui.activityAt = Date.now(); if (aid0 === 'work_shift' && ui.venueOpen) ui.venueBubble = { place: ui.venueOpen, text: '💼 ' + String(r.msg || 'Shift done.').slice(0, 56), at: Date.now() }; } return r; }); return; }
    if (ds.wait) { run(function () { if (S.pending.length) return { ok: false, msg: 'Decide on the open event first.' }; return L.wait(S, 60); }); return; }
    if (ds.apply) { run(function () { var r = L.applyJob(S, ds.apply); if (r && r.interview) { ui.interview = r.interview; ui.tab = 'work'; } return r; }); return; }
    if (ds.interview !== undefined) { ui.interview = ds.interview || null; render(); return; }
    if (ds.pxsubmit) { var pxa = [0, 1, 2].map(function (i) { var el = document.querySelector('input[name="px-' + i + '"]:checked'); return el ? +el.value : -1; }); run(function () { return L.promoExam(S, pxa); }); return; }
    if (ds.ivsubmit) {
      var ivc = ds.ivsubmit, picks = [0, 1, 2].map(function (i) { var el = document.querySelector('input[name="iv-' + i + '"]:checked'); return el ? +el.value : -1; });
      run(function () { var r = L.interviewJob(S, ivc, picks[0], picks[1], picks[2]); if (r.ok) ui.interview = null; return r; });
      return;
    }
    if (ds.quit) { if (!tapTwice(t, 'Tap again to resign')) return; run(function () { return L.quitJob(S); }); return; }
    if (ds.upb) { run(function () { return L.upgradeBusiness(S, +ds.upb); }); return; }
    if (ds.hmb) { run(function () { return L.hireManager(S, +ds.hmb); }); return; }
    if (ds.fmb) { run(function () { return L.fireManager(S, +ds.fmb); }); return; }
    if (ds.dealertab) { ui.dealerTab = ds.dealertab; render(); return; }
    if (ds.drive) { run(function () { return L.driveVehicle(S, +ds.drive); }); return; }
    if (ds.banktab) { ui.bankTab = ds.banktab; render(); return; }
    if (ds.bondamt) { var el = document.getElementById('amt'); if (el) el.value = ds.bondamt; return; }
    if (ds.buybond) { var ba = amount(); if (!ba) return noAmount(); run(function () { return L.buyBond(S, ba); }); return; }
    if (ds.topup) { var ta = amount(); if (!ta) return noAmount(); run(function () { return L.withdraw(S, ta); }); return; }
    if (ds.bank) { var a = amount(); if (!a) return noAmount(); run(function () { return ds.bank === 'dep' ? L.deposit(S, a) : L.withdraw(S, a); }); return; }
    if (ds.arrears) { run(function () { return L.payArrears(S); }); return; }
    if (ds.move) { run(function () { return L.moveHouse(S, ds.move); }); return; }
    if (ds.ajo) { run(function () { return L.joinAjo(S, +ds.ajo); }); return; }
    if (ds.loan) { var la = amount(); if (!la) return noAmount(); run(function () { return L.takeLoan(S, ds.loan, la); }); return; }
    if (ds.repay) { run(function () { var l = S.loans[+ds.repay]; return L.repayLoan(S, +ds.repay, l ? l.bal : 0); }); return; }
    if (ds.buyb) { var site = ui.bizSite || (D.BUSINESS_SITES[S.loc] ? S.loc : 'surulere'); run(function () { return L.buyBusiness(S, ds.buyb, site); }); return; }
    if (ds.sellb) { if (!tapTwice(t, 'Tap again to sell')) return; run(function () { return L.sellBusiness(S, +ds.sellb); }); return; }
    if (ds.visit) { run(function () { return L.visitBusinesses(S); }); return; }
    if (ds.buyp) { run(function () { return L.buyProperty(S, ds.buyp); }); return; }
    if (ds.car) { run(function () { return L.buyCar(S); }); return; }
    if (ds.choice) { run(function () { return L.resolveChoice(S, +ds.choice); }); return; }
    if (ds.wonok) { S.wonSeen = true; save(); render(); return; }
    if (ds.wed) { run(function () { var r = L.marry(S, ds.wed); if (r.ok && S.partner && S.partner.stage === 'married') openParty('wedding', ds.wed !== 'registry'); return r; }); return; }
    if (ds.postfame) {
      t.disabled = true;
      postFame(L.fameEntry(S)).then(function (msg) { online.status = msg || ''; render(); });
      return;
    }
    if (ds.ridemode) { ui.rideMode = ds.ridemode; render(); return; }
    if (ds.roompeer) { ui.roomOpen = null; clearPicks(); ui.chatWith = ds.roompeer; online.unread[ds.roompeer] = 0; ui.tab = 'map'; render(); return; }
    if (ds.roomhome) { ui.roomOpen = null; ui.tab = 'home'; render(); return; }
    if (ds.chatopen) { clearPicks(); ui.chatWith = ds.chatopen; online.unread[ds.chatopen] = 0; ui.tab = 'map'; render(); return; }
    if (ds.cruiseboard) { run(function () { var r = L.cruiseBoard(S); if (r.ok) { ui.cruiseOpen = true; ui.airportOpen = false; } return r; }); syncPresence(); return; }
    if (ds.cruiseopen) { ui.cruiseOpen = true; ui.airportOpen = false; render(); return; }
    if (ds.cruisespot) { var csp = ds.cruisespot; if (S.cruise && S.cruise.spot === csp) return; run(function () { return L.cruiseSpot(S, csp); }); syncPresence(); return; }
    if (ds.cruiseleave) { ui.cruiseOpen = false; run(function () { return L.cruiseLeave(S); }); syncPresence(); return; }
    if (ds.cruiseclose) { ui.cruiseOpen = false; render(); return; }
    if (ds.decksend) { var di = document.getElementById('deck-in'); sendDeck(di ? di.value : ''); return; }
    if (ds.fishrod) { run(function () { return L.buyRod(S); }); return; }
    if (ds.fishcast) { run(function () { var r = L.fish(S); if (r.ok && S.cruise && L.cruiseAboard(S)) S.cruise.last = r.msg; return r; }); return; }
    if (ds.fishsell) { run(function () { return L.sellFish(S); }); return; }
    if (ds.fishcook) { run(function () { return L.cookFish(S); }); return; }
    if (ds.photo) { ui.photoFrom = ds.photo; if (ds.photo === 'cruise') takePhoto(document.querySelector('#cruise-view .cruise-canvas'), 'Lagoon Boat Cruise'); else if (ds.photo === 'airport') takePhoto(document.querySelector('.airport-canvas'), ui.airportName || 'Airport'); else if (ds.photo === 'room') takePhoto(document.querySelector('#room-view .cruise-canvas'), D.ROOMS[S.room.id].name); else takePhoto(document.querySelector('.pg-canvas'), D.DISTRICTS[S.loc].name); return; }
    if (ds.photoretake) { var pv = document.getElementById('photo-view'); if (pv) pv.remove(); setTimeout(function () { if (ui.photoFrom === 'cruise') takePhoto(document.querySelector('#cruise-view .cruise-canvas'), 'Lagoon Boat Cruise'); else if (ui.photoFrom === 'venue' && venueStage && document.getElementById('venue-view')) { var vp0 = placeById(ui.venueOpen); takePhoto(venueStage.canvas, vp0 ? vp0.name : 'Lasgidi'); } else takePhoto(document.querySelector('.pg-canvas'), D.DISTRICTS[S.loc].name); }, 80); return; }
    if (ds.photoclose) { ui.photo = null; var pv2 = document.getElementById('photo-view'); if (pv2) pv2.remove(); return; }
    if (ds.photosave) { savePhoto(); return; }
    if (ds.cruisefold) { ui.cruiseFold = !ui.cruiseFold; mountCruise(); return; }
    if (ds.airportopen) { var apl = D.PLACES.filter(function (p) { return p.id === ds.airportopen; })[0]; ui.airportPlace = ds.airportopen; ui.airportName = apl ? apl.name : 'Airport'; ui.airportOpen = true; ui.cruiseOpen = false; render(); return; }
    if (ds.airportclose) { ui.airportOpen = false; render(); return; }
    if (ds.airportgo) { airportGo(ds.airportgo); return; }
    if (ds.fidstab) { ui.fidsTab = ds.fidstab; mountAirport(); return; }
    if (ds.layer) { var ly = mapLayers(); ly[ds.layer] = !ly[ds.layer]; try { localStorage.setItem(LAYER_KEY, JSON.stringify(ly)); } catch (e) {} render(); return; }
    if (ds.roomenter) { var re0 = ds.roomenter; run(function () { var r = L.roomEnter(S, re0); if (r.ok) { ui.roomOpen = re0; ui.cruiseOpen = false; ui.airportOpen = false; } return r; }); syncPresence(); return; }
    if (ds.pshop != null && ds.pshop !== '') { var ps = PSHOPS[+ds.pshop]; if (ps) { ui.pshop = ps; ui.venueOpen = 'pshop'; ui.venueSlot = null; ui.venueTab = null; ui.cruiseOpen = false; ui.airportOpen = false; render(); } return; }
    if (ds.venue) { ui.venueOpen = ds.venue; ui.theatreIn = null; ui.venueSlot = null; ui.venueTab = null; ui.cruiseOpen = false; ui.airportOpen = false; render(); return; }
    if (ds.venuesend) { var vi = document.getElementById('venue-in'); sendVenue(vi ? vi.value : ''); return; }
    if (ds.venuefold) { ui.venueFold = !ui.venueFold; mountVenue(); return; }
    if (ds.venuetab) { ui.venueTab = ds.venuetab; mountVenue(); return; }
    if (ds.need) { ui.needOpen = ui.needOpen === ds.need ? null : ds.need; render(); return; }
    if (ds.yfprog) { ui.yfProg = ui.yfProg === ds.yfprog ? null : ds.yfprog; if (ui.venueOpen) mountVenue(); render(); return; }
    if (ds.festprog) { ui.festProg = !ui.festProg; if (ui.venueOpen) mountVenue(); render(); return; }
    if (ds.theatrein) { ui.theatreIn = ui.theatreIn === ui.venueOpen ? null : ui.venueOpen; mountVenue(); return; }
    if (ds.venueclose) { ui.venueOpen = null; ui.theatreIn = null; render(); return; }
    if (ds.roomopen) { ui.roomOpen = ds.roomopen; ui.cruiseOpen = false; ui.airportOpen = false; render(); return; }
    if (ds.roomspot) { var rsp = ds.roomspot; if (S.room && S.room.spot === rsp) return; run(function () { return L.roomSpot(S, S.room.id, rsp); }); syncPresence(); return; }
    if (ds.mappop) { ui.mapPop = ui.mapPop === 'do' ? null : 'do'; if (ui.mapPop) { ui.place = null; ui.board = null; ui.homeSel = null; } render(); return; }
    if (ds.mappopclose) { ui.mapPop = null; ui.place = null; ui.board = null; ui.homeSel = null; render(); return; }
    if (ds.musicplay) {
      var Mu = window.LasgidiMusic; if (!Mu) return;
      if (ds.musicplay === 'stop') { ui.huntListenUntil = 0; Mu.stop(); render(); return; }
      if (!prefs.sound) { ui.toasts.push({ msg: 'Turn 🔊 sound on (top bar) to listen.', ok: false }); renderToasts(); return; }
      var hh = D.HUNTS.filter(function (x) { return x.id === ds.musicplay; })[0]; if (!hh) return;
      ui.musicTrack = hh.id; ui.huntListenUntil = Date.now() + 60000; Mu.play(ctx(), hh.style, {}); setTimeout(syncMusic, 60500);
      ui.toasts.push({ msg: '🎧 ' + hh.title + ' by ' + hh.artist + '.', ok: true }); render(); return;
    }
    if (ds.metab) { ui.meTab = ds.metab; render(); return; }
    if (ds.citymenu) { ui.cityMenu = !ui.cityMenu; ui.moreMenu = false; render(); return; }
    if (ds.moremenu) { ui.moreMenu = !ui.moreMenu; ui.cityMenu = false; render(); return; }
    if (ds.huntrow != null) { var hr = +ds.huntrow; ui.huntOpen = ui.huntOpen === hr ? -1 : hr; render(); return; }
    if (ds.huntlisten) {
      if (!prefs.sound) { ui.toasts.push({ msg: 'Turn 🔊 sound on (top bar) to listen.', ok: false }); renderToasts(); return; }
      ui.huntListenUntil = Date.now() + 45000; syncMusic(); setTimeout(syncMusic, 45500);
      ui.toasts.push({ msg: '🎧 Now playing ' + huntNow().title + ' by ' + huntNow().artist + ' (in the game).', ok: true }); renderToasts(); return;
    }
    if (ds.copytext) { var ct = ds.copytext; copyText(ct, function () { ui.toasts.push({ msg: 'Copied.', ok: true }); renderToasts(); }, function () { ui.toasts.push({ msg: 'Copy it by hand: ' + ct, ok: false }); renderToasts(); }); return; }
    if (ds.shopadult) { ui.shopAdult = !!t.checked; render(); return; }
    if (ds.shopbuy) { var sb = ds.shopbuy.split(':'); shopBuy(sb[0], sb[1]); return; }
    if (ds.shopequip != null && t.hasAttribute('data-shopequip')) { var qk = ds.shopequip.split(':'), qc = online.shop && online.shop.catalog[qk[1]]; if (!qk[1] || (qc && qc.kind === qk[0] && ownedItem(qk[1]))) setWear(qk[0], qk[1] || null); render(); return; }
    if (ds.roomhang) { var rh0 = ds.roomhang; run(function () { return L.roomHang(S, S.room.id, rh0); }); return; }
    if (ds.roomnight) { var rn0 = ds.roomnight; run(function () { return L.roomNight(S, rn0); }); return; }
    if (ds.roomleave) { ui.roomOpen = null; run(function () { return L.roomLeave(S); }); syncPresence(); return; }
    if (ds.roomclose) { ui.roomOpen = null; render(); return; }
    if (ds.roomsend) { var ri = document.getElementById('room-in'); sendRoom(ri ? ri.value : ''); return; }
    if (ds.roomfold) { ui.roomFold = !ui.roomFold; mountRoom(); return; }
    if (ds.hpbuild) { var hz = ds.hpbuild; run(function () { return L.hpBuild(S, hz); }); return; }
    if (ds.joinclub) { var jc = ds.joinclub.split(':'); run(function () { return L.joinClub(S, jc[0], jc[1]); }); return; }
    if (ds.clubact) { var ca = ds.clubact.split(':'); run(function () { return L.clubAct(S, ca[0], ca[1]); }); return; }
    if (ds.cvshare) { shareCv(); return; }
    if (ds.cvfor) { ui.cvFor = ui.cvFor === ds.cvfor ? null : ds.cvfor; render(); return; }
    if (ds.cvopen) { ui.cvOpen = !ui.cvOpen; return; }
    if (ds.reportopen) { ui.reportFor = ui.reportFor === ds.reportopen ? null : ds.reportopen; online.reportStatus = ''; render(); return; }
    if (ds.reportsend) { var rs = ds.reportsend.split(':'); var rr = rs.pop(); sendReport(rs.join(':'), rr); return; }
    if (ds.closechat) { ui.chatWith = null; ui.chatWhy = ''; render(); return; }
    if (ds.chatq != null && t.hasAttribute('data-chatq')) { sendChat(ui.chatWith, CH.QUICK[+ds.chatq]); return; }
    if (ds.chatsend) { var ci = document.getElementById('chat-in'); sendChat(ds.chatsend, ci ? ci.value : ''); return; }
    if (ds.copyid) { var cid = online.me || '', ok0 = function () { ui.toasts.push({ msg: 'Player id copied.', ok: true }); renderToasts(); }; copyText(cid, ok0, function () { ui.toasts.push({ msg: 'Copy it by hand: ' + cid, ok: false }); renderToasts(); }); return; }
    if (ds.chatmute) { if (online.muted[ds.chatmute]) delete online.muted[ds.chatmute]; else online.muted[ds.chatmute] = 1; try { localStorage.setItem('lasgidi.muted.v1', JSON.stringify(online.muted)); } catch (e) {} render(); return; }
    if (ds.deptab) { ui.depTab = ds.deptab; render(); return; }
    if (ds.depcity) { ui.depCity = ds.depcity; render(); return; }
    if (ds.depcabin) { ui.depCabin = ds.depcabin; render(); return; }
    if (ds.chopcity) { ui.chopCity = ds.chopcity; render(); return; }
    if (ds.flyclass) { var fq = ds.flyclass.split(':'); var f0 = S.loc, t0 = S.t; run(function () { var r = L.flyClass(S, fq[0], fq[1], fq[2] === '1'); if (r.ok) { ui.sel = null; ui.place = null; showRide(f0, S.loc, 'flight', t0); } return r; }, 'travel'); return; }
    if (ds.flyjet) { var fj = ds.flyjet.split(':'); var f1 = S.loc, t1 = S.t; run(function () { var r = L.flyJet(S, fj[0], fj[1] === '1'); if (r.ok) { ui.sel = null; ui.place = null; showRide(f1, S.loc, 'jet', t1); } return r; }, 'travel'); return; }
    if (ds.chopper) { var cp = ds.chopper; var f2 = S.loc, t2 = S.t; run(function () { var r = L.chopperTo(S, cp); if (r.ok) { ui.sel = null; ui.place = cp; showRide(f2, S.loc, 'heli', t2); } return r; }, 'travel'); return; }
    if (ds.shareplace) { var spl = D.PLACES.filter(function (p) { return p.id === ds.shareplace; })[0], stx = 'Meet me at ' + spl.name + ', ' + D.DISTRICTS[spl.district].name + ' in Lasgidi. ' + SITE_URL; copyText(stx, function () { t.textContent = '✅ Copied'; }, function () { t.textContent = stx; }); return; }
    if (ds.govtab) { ui.govTab = ds.govtab; online.govStatus = ''; ui.raceQ = ''; render(); return; }
    if (ds.govmotto != null) { ui.govMotto = +ds.govmotto; render(); return; }
    if (ds.govplank) { var pl0 = (ui.govPlanks || (govState(townWeek()).n.candidates.filter(function (c) { return c.id === online.me; })[0] || { planks: [] }).planks).slice(), pi0 = pl0.indexOf(ds.govplank); if (pi0 >= 0) pl0.splice(pi0, 1); else if (pl0.length < 3) pl0.push(ds.govplank); ui.govPlanks = pl0; render(); return; }
    if (ds.govjoin) { govWrite('govparty', { party: ds.govjoin, mate: null, at: Date.now() }, 'You joined ' + G.PARTIES[ds.govjoin].name + '.'); return; }
    if (ds.govmate) { govWrite('govparty', { mate: ds.govmate }, 'You are on the ticket as Deputy Governor.'); return; }
    if (ds.govrun) {
      var st0 = govState(townWeek()), me0 = st0.n.candidates.filter(function (c) { return c.id === online.me; })[0], mp0 = st0.n.members[online.me];
      if (!mp0) { online.govStatus = 'Join a party first.'; render(); return; }
      var cur = me0 || {};
      govWrite('govrun', { office: 'gov', party: mp0, motto: ui.govMotto != null ? ui.govMotto : cur.motto || 0, planks: ui.govPlanks || cur.planks || [], deputy: cur.deputyAsk || null, camp: cur.camp || {}, at: me0 ? me0.at : Date.now() }, me0 ? 'Campaign saved.' : 'You declared for governor!');
      ui.govMotto = null; ui.govPlanks = null; return;
    }
    if (ds.govprimary) { govWrite('govprimary', { cand: ds.govprimary, at: Date.now() }, 'Primary vote cast.'); return; }
    if (ds.govcamp) {
      var raw0 = ((online.govrun || []).filter(function (r) { return r.id === online.me; })[0] || {}).raw || {}, day0 = new Date().toISOString().slice(0, 10);
      var camp0 = JSON.parse(JSON.stringify(raw0.camp || {})), cd0 = JSON.parse(JSON.stringify(raw0.campDay || {}));
      if (cd0[ds.govcamp] === day0) return;
      camp0[ds.govcamp] = (camp0[ds.govcamp] || 0) + 1; cd0[ds.govcamp] = day0;
      govWrite('govrun', { camp: camp0, campDay: cd0 }, G.CAMPAIGN[ds.govcamp].name + ' done. The crowd loved it!'); return;
    }
    if (ds.radiostyle) { ui.radioStyle = ds.radiostyle; render(); return; }
    if (ds.radion) { ui.radioN = Math.max(1, Math.min(L.RADIO_MAX, (ui.radioN || 3) + (+ds.radion))); render(); return; }
    if (ds.radiobook) { radioBookNow(+ds.radiobook); return; }
    if (ds.racerun) {
      var off = ds.racerun, O1 = G.OFFICES[off], mp1 = G.members(online.govparty, townWeek())[online.me];
      if (!O1) return; if (!mp1) { online.govStatus = 'Join a party first.'; render(); return; }
      if (L.statusPoints(S) < O1.minStatus) { online.govStatus = 'You need ' + O1.minStatus + ' status points to run for ' + O1.short + '.'; render(); return; }
      var r1 = (online.govrun || []).filter(function (r) { return r.id === online.me; })[0], v1 = r1 && G.weekVal(r1.raw, townWeek()), same = v1 && v1.office === off;
      govWrite('govrun', { office: off, party: mp1, motto: ui.govMotto != null ? ui.govMotto : same ? v1.motto : 0, planks: same ? v1.planks || [] : [], deputy: null, camp: {}, at: same ? v1.at : Date.now() }, same ? 'Saved.' : 'You declared for ' + O1.name + '!'); ui.govMotto = null; return;
    }
    if (ds.racevote) { var rvp = ds.racevote.split(':'), patch = rvp[0] === 'pres' ? { presUnit: anyUnit() } : { unit: myUnit() }; patch[rvp[0]] = rvp[1]; patch[rvp[0] + 'At'] = Date.now(); govWrite('govvote', patch, 'Your vote for ' + G.OFFICES[rvp[0]].short + ' is in.'); return; }
    if (ds.govvote) { govWrite('govvote', { cand: ds.govvote, unit: myUnit(), at: Date.now() }, 'Your vote is in.'); return; }
    if (ds.govconfirm) { var cf = ds.govconfirm.split(':'), oldc = (online.govconfirm || []).filter(function (r) { return r.id === online.me; })[0], ov = oldc && G.weekVal(oldc.raw, townWeek()); var votes0 = JSON.parse(JSON.stringify((ov && ov.week === townWeek() && ov.votes) || {})); votes0[cf[0]] = +cf[1]; govWrite('govconfirm', { votes: votes0 }, 'Assembly vote recorded.'); return; }
    if (ds.vote != null && t.hasAttribute('data-vote')) {
      if (!online.db || !online.me) return;
      var ch = +ds.vote;
      online.db.doc('votes/' + online.me).set({ week: townWeek(), choice: ch, at: Date.now() }).then(function () { online.voteStatus = 'Vote saved.'; render(); }, function () { online.voteStatus = 'Your vote could not be saved.'; render(); });
      return;
    }
    if (ds.setpref) {
      var k = ds.setpref;
      if (k === 'lang') prefs.lang = prefs.lang === 'pcm' ? 'en' : 'pcm'; else if (k === 'lite') prefs.lite = !liteOn(); else if (k === 'voices') { var von = !(prefs.sound && prefs.voices !== false); prefs.voices = von; if (von) { prefs.sound = true; setTimeout(function () { streetCall(); }, 50); } } else prefs[k] = !prefs[k];
      writeJSON(PREF_KEY, prefs); applyPrefs();
      if (k === 'lite') { location.reload(); return; }
      render(); return;
    }
    if (ds.sound) { prefs.sound = !prefs.sound; writeJSON(PREF_KEY, prefs); if (prefs.sound) { ctx(); play('cashIn'); } render(); return; }
    if (ds.lagoon) { if (city3d && city3d.focusShow) city3d.focusShow(); lagoonPick(); return; }
    if (ds.ideakind) { var it = document.getElementById('idea-text'); if (it) ui.ideaDraft = it.value; ui.ideaKind = ds.ideakind; render(); return; }
    if (ds.ideasend) { sendIdea(); return; }
    if (ds.gradok) { var gj = ds.gradok === 'jobs'; ui.gradCard = null; if (gj) { ui.tab = 'phone'; ui.app = 'jobs'; } render(); return; }
    if (ds.ajocnew) { var an = (document.getElementById('ajoc-name') || {}).value || ''; var anc = CH.clean(an.trim().slice(0, 24) || 'Ajo circle'); if (!anc.ok) { ui.ajocWhy = anc.why; render(); return; } writeCircle({ code: circleCode(), name: anc.text, at: Date.now(), round: S.ajo ? S.ajo.round : 0, contrib: S.ajo ? S.ajo.contrib : 0 }); return; }
    if (ds.ajocjoin) { var ac = ((document.getElementById('ajoc-code') || {}).value || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!/^[A-Z0-9]{6}$/.test(ac)) { ui.ajocWhy = 'Codes are 6 letters and numbers.'; render(); return; } var cm = circleMembers(ac); if (!cm.length) { ui.ajocWhy = 'No circle with that code yet.'; render(); return; } if (cm.length >= 12) { ui.ajocWhy = 'That circle is full (12).'; render(); return; } writeCircle({ code: ac, at: Date.now(), round: S.ajo ? S.ajo.round : 0, contrib: S.ajo ? S.ajo.contrib : 0 }); return; }
    if (ds.ajocleave) { writeCircle({ code: '', at: Date.now() }); return; }
    if (ds.sfx) { if (!prefs.sound) { prefs.sound = true; writeJSON(PREF_KEY, prefs); render(); } ctx(); play(ds.sfx === 'bankIn' ? 'bankIn' : 'cashIn'); return; }
    if (ds.spopen) { ui.spOpen = !ui.spOpen; return; }
    if (ds.spsend) {
      var spc = (document.getElementById('sp-career') || {}).value, spb = ((document.getElementById('sp-brand') || {}).value || '').trim(), sps = ((document.getElementById('sp-slogan') || {}).value || '').trim();
      var spr = { career: spc, brand: spb, slogan: sps, at: Date.now() }; ui.spWhy = '';
      if (spb.length < 2 || sps.length < 4) { ui.spWhy = 'Add your brand name and a slogan.'; render(); return; }
      var spcl = CH.clean(spb.slice(0, 24)), spsl = CH.clean(sps.slice(0, 60)); if (!spcl.ok || !spsl.ok) { ui.spWhy = (spcl.ok ? spsl : spcl).why; render(); return; }
      if (!cleanSponsor(spr)) { ui.spWhy = 'Pick a Lagos career.'; render(); return; }
      online.db.doc('sponsorreq/' + online.me).set(spr).then(function () { ui.spOpen = true; render(); }, function () { ui.spWhy = 'Could not send. Try again later.'; render(); }); return;
    }
    if (ds.spok || ds.spno) {
      var sid = ds.spok || ds.spno, srow = (online.sponsorreq || []).filter(function (r) { return r.id === sid; })[0]; if (!srow) return;
      var sc0 = cleanSponsor(srow.raw), spdone = function () { online.sponsorreq = online.sponsorreq.filter(function (r) { return r.id !== sid; }); ui.spAdminWhy = ''; render(); }, spbad = function () { ui.spAdminWhy = 'Could not save. Only the owner and editors can approve.'; render(); };
      if (ds.spno) { online.db.doc('sponsorreq/' + sid).update({ status: 'rejected' }).then(spdone, spbad); return; }
      online.db.doc('sponsorjob/' + sc0.career).set({ career: sc0.career, brand: sc0.brand, slogan: sc0.slogan, by: sid, at: Date.now(), until: Date.now() + SPONSOR_DAYS * 86400000 }).then(function () { online.db.doc('sponsorreq/' + sid).update({ status: 'approved' }).then(spdone, spdone); }, spbad); return;
    }
    if (ds.spend) { online.db.doc('sponsorjob/' + ds.spend).set({ career: ds.spend, brand: '', slogan: '', until: 0, at: Date.now() }).then(function () { render(); }, function () { ui.spAdminWhy = 'Could not end it.'; render(); }); return; }
    if (ds.newsread) {
      // The radio news: the newscaster reads the latest headlines (needs Sound on; turns it on if it was off).
      if (!prefs.sound) { prefs.sound = true; writeJSON(PREF_KEY, prefs); }
      if (window.speechSynthesis && window.speechSynthesis.speaking) { window.speechSynthesis.cancel(); return; }
      var cityN = D.CITIES[L.cityOf(S)].name, lines = ['Good ' + (L.hour(S) < 12 ? 'morning' : L.hour(S) < 17 ? 'afternoon' : 'evening') + ', ' + cityN + '. Here is the news.'].concat(S.log.filter(function (l) { return l.kind !== 'info'; }).slice(0, 6).map(function (l) { return locText(l.text).replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, '').trim(); })).concat(['That is the news. Stay tuned.']);
      lines.forEach(function (l, i) { say(l, { force: true, always: true, queue: i > 0, rate: 1.02, pitch: 0.95 }); }); return;
    }
    if (ds.storysave) { saveStory(false); return; }
    if (ds.storyshare) { saveStory(true); return; }
    if (ds.repok) { S.reportSeen = S.report.w; save(); render(); return; }
    if (ds.copyshare) {
      var txt = withLink(L.shareText(S));
      copyText(txt, function () { t.textContent = 'Copied'; }, function () { selectText('share-text'); });
      return;
    }
    // Sign out: there is no password account, so signing out copies your save code and then clears this device
    // (the life, settings and the anonymous online id). Paste the code on the start screen to carry on anywhere.
    if (ds.huntfound) { ui.huntFound = null; render(); return; }
    if (ds.welcomego) { ui.welcome = false; ui.confirmSignout = false; ui.flash = ''; render(); return; }
    if (ds.signout) {
      if (!ui.confirmSignout) {
        ui.confirmSignout = true; var codeSO = shareCode();
        try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(codeSO).catch(function () {}); } catch (e) {}
        ui.flash = 'Your save code is copied' + (ui.welcome ? '' : ' (it is also in the box above)') + '. Keep it safe, for example in your notes. Tap again to remove this life from this device; paste the code on the start screen to carry on.';
        render(); return;
      }
      try { Object.keys(localStorage).filter(function (k) { return /^lasgidi\./.test(k); }).forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
      try { sessionStorage.clear(); } catch (e) {}
      location.reload(); return;
    }
    if (ds.copy) {
      var code = shareCode(), box = document.getElementById('save-code');
      var done = function (m) { ui.flash = m; render(); };
      // No clipboard access (some in-app browsers, frames, plain http): select the code, try the older copy command, and say what happened.
      var fallback = function () {
        ui.flash = ''; render(); var b = document.getElementById('save-code'), ok = false;
        if (b) { try { b.focus(); b.select(); b.setSelectionRange(0, b.value.length); ok = document.execCommand && document.execCommand('copy'); } catch (e2) {} }
        done(ok ? 'Save code copied.' : 'The code below is selected: copy it, then paste it on your other phone.');
        var b2 = document.getElementById('save-code'); if (b2 && !ok) { try { b2.focus(); b2.select(); } catch (e3) {} }
      };
      try { navigator.clipboard.writeText(code).then(function () { done('Save code copied.'); }, fallback); } catch (err) { fallback(); }
      return;
    }
    if (ds.sharesave) {
      var scode = shareCode();
      try { navigator.share({ title: 'My Lasgidi save', text: 'My Lasgidi save. To carry on: open ' + SITE_URL + ', tap "Continue from a save code" and paste this whole message.\n\n' + scode }).catch(function () {}); } catch (err) { ui.flash = 'Sharing is not available here: use Copy save code.'; render(); }
      return;
    }
    if (ds.new) {
      if (!ui.confirmNew) { ui.confirmNew = true; ui.flash = 'Tap "New life" again to end this life. It will be scored (' + L.lifeSummary(S).score + ' points) and kept in your hall of lives.'; render(); return; }
      ui.confirmNew = false; ui.flash = '';
      if (S.challenge) { backToLife(); return; }
      if (S && !S.tampered) postFame(L.fameEntry(S), true);
      // A life with children can be continued by the eldest (see introView).
      var offer = S && !S.tampered ? L.heirOffers(S) : [];
      if (offer.length) writeJSON(HEIR_KEY, offer); else { try { localStorage.removeItem(HEIR_KEY); } catch (err) { /* ignore */ } }
      archiveLife();
      S = null;
      try { localStorage.removeItem(SAVE_KEY); } catch (err) { /* ignore */ }
      render();
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'contact-q') { ui.contactQ = e.target.value; render(); var cq = document.getElementById('contact-q'); if (cq) { cq.focus(); cq.setSelectionRange(cq.value.length, cq.value.length); } return; }
    if (e.target && e.target.id === 'race-q') { // filter in place: no re-render, so phone keyboards keep their text
      ui.raceQ = e.target.value; var qq = ui.raceQ.toLowerCase(), any = 0;
      document.querySelectorAll('.race-list .race-row').forEach(function (row) { var ok = !qq || (row.getAttribute('data-name') || '').indexOf(qq) >= 0; row.hidden = !ok; if (ok) any++; });
      var nm = document.getElementById('race-nomatch'); if (nm) nm.hidden = !!any; return; }
    if (e.target && e.target.id === 'radio-title') { ui.radioTitle = e.target.value; return; }
    if (e.target && e.target.id === 'sea-cap') { ui.seaCap = e.target.value; return; }
    if (e.target && e.target.id === 'sea-link') { ui.seaLink = e.target.value; return; }
    if (e.target && e.target.id === 'chat-in') { ui.chatDraft = e.target.value; return; }
    if (e.target && e.target.id === 'pname' && !S) { onb().name = e.target.value.slice(0, 24); var oh = document.getElementById('onb-handle'); if (oh) oh.textContent = onbHandle(onb().name); ['onb-next', 'onb-quick'].forEach(function (id) { var nb = document.getElementById(id); if (nb) nb.disabled = !onbValid(onb(), onb().step); }); return; }
    if (e.target && e.target.id === 'chop-q') {
      ui.chopQ = e.target.value.slice(0, 40); render();
      var q = document.getElementById('chop-q'); if (q) { q.focus(); try { q.setSelectionRange(q.value.length, q.value.length); } catch (x) {} }
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'contact-q') { ui.contactQ = e.target.value; render(); var cq = document.getElementById('contact-q'); if (cq) { cq.focus(); cq.setSelectionRange(cq.value.length, cq.value.length); } return; }
    if (e.target && e.target.id === 'btq-slot' && ui.boutique) { ui.boutique.slot = e.target.value; render(); return; }
    if (e.target && e.target.id === 'onb-adult') { onb().adult = e.target.checked; render(); return; }
    if (e.target && e.target.id === 'onb-family') { prefs.family = e.target.checked; writeJSON(PREF_KEY, prefs); render(); return; }
    if (e.target && e.target.id === 'dep-insure') { ui.depInsure = e.target.checked; render(); return; }
    if (e.target && e.target.id === 'gov-deputy') { govWrite('govrun', { deputy: e.target.value || null }, e.target.value ? 'Offer sent to ' + nameOf(e.target.value) + '.' : 'Running mate cleared.'); return; }
    if (e.target && e.target.dataset && e.target.dataset.govappoint) {
      var gw = townWeek(), oc = (online.govcab || []).filter(function (r) { return r.id === online.me; })[0], ov = oc && G.weekVal(oc.raw, gw);
      var posts = JSON.parse(JSON.stringify((ov && ov.week === gw && ov.posts) || {}));
      if (e.target.value) posts[e.target.dataset.govappoint] = e.target.value; else delete posts[e.target.dataset.govappoint];
      govWrite('govcab', { posts: posts }, 'Appointment announced.'); return;
    }
    if (e.target && e.target.id === 'ad-file') {
      var f = e.target.files && e.target.files[0];
      preparePicture(f).then(function (d) { ui.picDraft = d; online.picStatus = ''; render(); }, function (err) { ui.picDraft = null; online.picStatus = err && err.friendly ? err.message : 'That picture could not be used. Try another one.'; render(); });
    }
    if (e.target && e.target.id === 'photo-file' && online.db && online.me) {
      var pf = e.target.files && e.target.files[0];
      online.photoStatus = 'Preparing your photo…'; render();
      preparePicture(pf, 1).then(function (img) {
        return online.db.doc('photoreview/' + online.me).set({ img: img, at: Date.now() });
      }).then(function () { online.photoStatus = 'Sent for review. Other players see it once an editor approves it.'; render(); }, function (err) { online.photoStatus = err && err.friendly ? err.message : picWriteError(err); render(); });
      return;
    }
    if (e.target && e.target.id === 'sea-file' && S && S.sea && online.db && online.me) {
      var sf = e.target.files && e.target.files[0], m = S.sea;
      online.seaStatus = 'Preparing your picture…'; render();
      preparePicture(sf, m.w / m.h).then(function (d) {
        var ci = document.getElementById('sea-cap'), li = document.getElementById('sea-link'), cap = ci ? ci.value.trim() : '', link = li ? li.value.trim() : '';
        if (cap && !adCap(cap)) throw friendly('That ad line is not allowed. Keep it clean and short.');
        if (link && !adLink(link)) throw friendly('The link must start with https:// and be a normal web address.');
        var rec = { img: d, x: m.x, y: m.y, w: m.w, h: m.h, at: Date.now() }; if (cap) rec.cap = adCap(cap); if (link) rec.link = adLink(link);
        return online.db.doc('seareview/' + online.me).set(rec);
      }).then(function () { online.seaStatus = 'Sent for review. It goes live once an editor approves it.'; render(); }, function (err) { online.seaStatus = err && err.friendly ? err.message : 'It could not be sent.'; render(); });
    }
    if (e.target && e.target.id === 'ad-renew') { ui.ad.renew = e.target.checked; }
    if (e.target && e.target.id === 'biz-site') { ui.bizSite = e.target.value; ui.bizOpen = true; render(); }
    if (e.target && e.target.id === 'ad-slogan') { ui.ad.slogan = e.target.value; render(); }
    if (e.target && e.target.id === 'look-hair' && S) { var hv = +e.target.value; run(function () { return L.setLook(S, S.look.skin, hv, S.look.shape); }); }
  });

  // A tap anywhere closes the map's More and city menus, and clears the notifications (taps on them, or on the
  // buttons that open them, are left alone so those still work).
  document.addEventListener('pointerdown', function (e) {
    var t = e.target, re = false;
    if ((ui.moreMenu || ui.cityMenu) && !(t.closest && t.closest('.mb-menu,[data-moremenu],[data-citymenu]'))) { ui.moreMenu = false; ui.cityMenu = false; re = true; }
    if (ui.needOpen && !(t.closest && t.closest('.needs'))) { ui.needOpen = null; re = true; }
    if (ui.toasts && ui.toasts.length && !(t.closest && t.closest('#toasts button,#toasts a'))) { ui.toasts = []; clearTimeout(ui.toastTimer); renderToasts(); }
    if (re) render();
  }, true);
  // Remember which map drop-downs are open across re-renders.
  document.addEventListener('toggle', function (e) { var d = e.target; if (d && d.getAttribute && d.getAttribute('data-dd')) { ui.ddOpen = ui.ddOpen || {}; ui.ddOpen[d.getAttribute('data-dd')] = d.open; } }, true);
  // Phone Back button (and browser Back): close what is open, step back to Home, and only then leave, after a second press.
  // One extra history entry ("guard") stays on top while playing; Back pops it, we handle it, then put it back.
  // Website only: inside a frame (claude.ai) the history belongs to the page around the game.
  var backGuard = false, backTop = false;
  function backOk() { try { return window.self === window.top && !!(history && history.pushState); } catch (e) { return false; } }
  function atTop() { return (ui.tab === 'home' || ui.tab === 'map') && !ui.app && !ui.place && !ui.sel; }
  function armBack() { if (backGuard || !S || !backOk()) return; if (backTop) { if (atTop()) return; backTop = false; } /* after "press again", the next Back leaves */ try { history.pushState({ lsgBack: 1 }, ''); backGuard = true; } catch (e) {} }
  function backSig() { return [ui.tab, ui.app, ui.place, ui.sel, ui.board, ui.welcome, ui.huntFound, document.body.childElementCount, app.innerHTML.length].join('|'); }
  function backMover() { var all = document.querySelectorAll('[role="dialog"] [data-back]'); for (var i = all.length - 1; i >= 0; i--) if (!all[i].disabled && all[i].getClientRects().length) return all[i]; return null; }
  function visibleLast(sel) { var all = document.querySelectorAll(sel); for (var i = all.length - 1; i >= 0; i--) if (all[i].offsetParent || getComputedStyle(all[i]).position === 'fixed') return all[i]; return null; }
  function handleBack() {
    var before = backSig(), t = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
    try { t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); } catch (e) {}
    if (backSig() !== before) return true; // a popup, mini-game, scene or the welcome card closed
    var close = visibleLast('[aria-label="Close"],[aria-label^="Close the"],[aria-label="Leave the scene"],[aria-label="Back to the map"],[data-closeplace]');
    if (close) { close.click(); return true; }
    // The topmost open popup's own dismiss button (never a choice: life events and offers stay until the player picks).
    var dlgs = document.querySelectorAll('[role="dialog"]'), dlg = null;
    for (var di = dlgs.length - 1; di >= 0; di--) if (dlgs[di].offsetParent || getComputedStyle(dlgs[di]).position === 'fixed') { dlg = dlgs[di]; break; }
    if (dlg) {
      var bs = dlg.querySelectorAll('button'), DISMISS = /^(✕|×|x|close|not now|later|maybe later|got it|done|skip)$/i;
      for (var bi = bs.length - 1; bi >= 0; bi--) { var bt = bs[bi]; if (bt.disabled || !bt.offsetParent) continue; if (/-close$/.test(bt.id || '') || DISMISS.test((bt.textContent || '').trim()) || /^close/i.test(bt.getAttribute('aria-label') || '')) { bt.click(); return true; } }
      return true; // a popup that needs a choice: Back does nothing rather than leave the game under it
    }
    if (ui.tab === 'phone' && ui.app) { ui.app = null; render(); return true; }
    if (ui.tab !== 'home' && ui.tab !== 'map') { ui.tab = 'home'; ui.app = null; render(); try { window.scrollTo(0, 0); } catch (e) {} return true; }
    return false;
  }
  if (backOk()) window.addEventListener('popstate', function () {
    if (!backGuard) return; backGuard = false;
    if (!S) return;
    if (handleBack()) { backTop = false; armBack(); return; }
    // At Home with nothing open: no guard now, so the next Back leaves the game (or closes the installed app).
    backTop = true; try { save(); } catch (e) {} ui.toasts.push({ msg: 'Press back again to leave Lasgidi. Your game is saved.', ok: true }); renderToasts();
  });
  // Losing or regaining the internet redraws the top bar, so "live now" never shows while offline.
  try { window.addEventListener('offline', function () { if (S) render(); }); window.addEventListener('online', function () { if (S) render(); }); } catch (e) {}
  // Escape closes the welcome card and the letter-found screen.
  document.addEventListener('keydown', function (e) { if (e.key !== 'Escape' || mini) return; if (ui.huntFound) { ui.huntFound = null; render(); } else if (ui.welcome) { ui.welcome = false; ui.confirmSignout = false; ui.flash = ''; render(); }
    else if (!e.defaultPrevented && backMover()) { e.preventDefault(); backMover().click(); } // a news-only popup (weekly report, a result, a celebration) sits on top: Esc and Back move on before closing anything under it
    else if (!e.defaultPrevented) { // a full-screen walk-in, room, cruise or airport: Esc leaves it, like its own close button
      var fv = document.querySelectorAll('.cruise-view'), top = fv.length ? fv[fv.length - 1] : null;
      var xb = top && top.getBoundingClientRect().height > 0 && top.querySelector('[data-venueclose],[data-cruiseclose],[data-roomclose],[data-airportclose]');
      if (xb) { e.preventDefault(); xb.click(); }
    } });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'venue-in') { e.preventDefault(); sendVenue(e.target.value); return; }
    if (e.key === 'Enter' && e.target && e.target.id === 'room-in') { e.preventDefault(); sendRoom(e.target.value); return; }
    if (e.key === 'Enter' && e.target && e.target.id === 'deck-in') { e.preventDefault(); sendDeck(e.target.value); return; }
    if (e.key === 'Enter' && e.target && e.target.id === 'chat-in' && ui.chatWith) { e.preventDefault(); sendChat(ui.chatWith, e.target.value); return; }
    if (S && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target.matches && e.target.matches('input, textarea, select'))) {
      var tabs = ['do', 'map', 'home', 'work', 'money', 'me', 'gist'];
      var n = parseInt(e.key, 10);
      if (n >= 1 && n <= 6 && !document.querySelector('.scrim')) {
        var narrow = window.matchMedia('(max-width: 899px)').matches;
        var list = narrow ? tabs : tabs.filter(function (t) { return t !== 'map'; });
        if (list[n - 1]) { ui.tab = list[n - 1]; render(); var tb = document.getElementById('tab-' + ui.tab); if (tb) tb.focus(); e.preventDefault(); return; }
      }
      if ((e.key === 'a' || e.key === 'A') && !document.querySelector('.scrim')) {
        var b = document.querySelector('.advice button:not([disabled])');
        if (b) { b.click(); e.preventDefault(); return; }
      }
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-go],[data-course]')) {
      e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });

  var lastNarrow = null;
  window.addEventListener('resize', function () {
    var n = window.matchMedia('(max-width: 899px)').matches;
    if (n !== lastNarrow) { lastNarrow = n; if (S) render(); }
  });

  /* ---------- boot ---------- */
  function selectText(id) {
    var el = document.getElementById(id);
    if (!el || !window.getSelection) return;
    var range = document.createRange(); range.selectNodeContents(el);
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  }

  /* ---------- Style shop (self-hosted PWA only) ----------
     Real cash buys cosmetics only, through the shop server in server/. Owned items live on this device and on
     that server, never in a life's state, so they change no ledger, score or replay. The artifact build has no shop. */
  var SHOP_KEY = 'lasgidi.shopkey.v1', TAG_KEY = 'lasgidi.tag.v1', WEAR_KEY = 'lasgidi.wear.v1';
  // What you wear from the shop: one item per kind ({ tag, acc, paint }), kept on this device. The old tag key moves in.
  function wearing() {
    var w = null; try { w = JSON.parse(localStorage.getItem(WEAR_KEY) || 'null'); } catch (e) {}
    if (!w || typeof w !== 'object') { w = {}; try { var t = localStorage.getItem(TAG_KEY); if (t) w.tag = t; } catch (e) {} }
    return w;
  }
  function setWear(kind, id) {
    var w = wearing(); if (id) w[kind] = id; else delete w[kind];
    try { localStorage.setItem(WEAR_KEY, JSON.stringify(w)); localStorage.removeItem(TAG_KEY); } catch (e) {}
  }
  // The catalogue entry you wear for a kind, only if this key owns it.
  function worn(kind) {
    var id = wearing()[kind], C = online.shop && online.shop.catalog[id];
    return C && C.kind === kind && ownedItem(id) ? C : null;
  }
  function myExtra() { var a = worn('acc'); return a ? { look: a.look, color: a.color } : null; }
  function myPaint() { var p = worn('paint'); return p ? p.color : null; }
  function shopKey() {
    var k = null; try { k = localStorage.getItem(SHOP_KEY); } catch (e) {}
    if (!/^[a-z0-9]{16,40}$/.test(k || '')) {
      var b = new Uint8Array(24); (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(b) : b.forEach(function (v, i) { b[i] = Math.random() * 256; });
      k = Array.prototype.map.call(b, function (v) { return 'abcdefghijklmnopqrstuvwxyz0123456789'[v % 36]; }).join('');
      try { localStorage.setItem(SHOP_KEY, k); } catch (e) {}
    }
    return k;
  }
  function initShop() {
    if (!document.querySelector('meta[name="lasgidi-shop"]') || !window.fetch) return; // only when served by the shop server
    fetch('/api/shop', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.catalog) return;
      online.shop = j; return fetch('/api/owned?account=' + shopKey(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (o) { online.owned = (o && o.items) || []; applyTopups(); scheduleRender(); });
    }).catch(function () {});
    var q = new URLSearchParams(location.search), st = q.get('shop');
    if (st) {
      ui.toasts.push(st === 'ok' ? { msg: '🎨 Payment confirmed. Your item is unlocked (receipt ' + (q.get('ref') || '') + ').', ok: true } : st === 'cancel' ? { msg: 'Payment cancelled. Nothing was charged.', ok: false } : { msg: 'The payment could not be confirmed, so nothing was unlocked. If you were charged, contact the shop with your receipt.', ok: false });
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      ui.tab = 'phone'; ui.app = 'style'; scheduleRender();
    }
  }
  // Paid top-ups (verified by the shop server) are credited to this life once each, by receipt.
  function applyTopups() {
    if (!S || S.rules < 19 || S.challenge) return;
    // Each receipt belongs to one life: the shop server binds it to the first life that claims it, so a new life can't credit it again.
    var done = S.topups || [], life = lifeTag(), me = S;
    (online.owned || []).forEach(function (g) {
      if (!g || !D.TOPUP_PACKS[g.item] || typeof g.ref !== 'string' || done.indexOf(g.ref) >= 0 || (g.life && g.life !== life)) return;
      fetch('/api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: shopKey(), ref: g.ref, life: life }) }).then(function (r) {
        if (!r.ok || S !== me || (S.topups || []).indexOf(g.ref) >= 0) return;
        var res = L.topUp(S, g.item, g.ref); if (res.ok) { ui.toasts.push({ msg: res.msg, ok: true }); save(); render(); }
      }).catch(function () {});
    });
  }
  function lifeTag() { return ('L' + S.seed + '-' + S.origin + '-' + S.goal).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64); }
  function topupView() {
    var sh = online.shop, P = sh.providers, packs = Object.keys(sh.catalog).filter(function (k) { return sh.catalog[k].kind === 'topup' && D.TOPUP_PACKS[k]; });
    if (!packs.length) return '';
    var can = S.rules >= 19 && !S.challenge;
    return '<h4>💳 Top up wallet</h4><p class="note">Balance ' + N(S.cash) + '. ' + (can ? 'A life that takes a top-up is marked <b>Boosted</b> and can never go on the Hall of Fame or the weekly board, so players who earned it stay on top.' : S.challenge ? 'No top-ups in Weekly Lagos.' : 'Top-ups are for new lives only.') + (S.boosted ? ' This life is Boosted.' : '') + '</p>' +
      (can ? '<div class="list">' + packs.map(function (k) { var C = sh.catalog[k], T = D.TOPUP_PACKS[k];
        return '<div class="item"><div><h3>+' + N(T.naira) + ' game money</h3><div class="meta"><span>' + esc(T.name) + '</span><span>₦' + Number(C.ngn).toLocaleString('en') + ' · $' + esc(C.usd) + '</span></div></div><div class="inline">' +
          (P.flutterwave ? '<button class="btn sm go" id="shop-flw-' + k + '" data-shopbuy="' + k + ':flutterwave"' + (ui.shopAdult ? '' : ' disabled title="Tick 18 or over first"') + '>Pay ₦' + Number(C.ngn).toLocaleString('en') + '</button>' : '') +
          (P.paypal ? '<button class="btn sm ghost" id="shop-pp-' + k + '" data-shopbuy="' + k + ':paypal"' + (ui.shopAdult ? '' : ' disabled title="Tick 18 or over first"') + '>PayPal $' + esc(C.usd) + '</button>' : '') + '</div></div>'; }).join('') + '</div>' : '');
  }
  function ownedItem(id) { return (online.owned || []).some(function (g) { return g.item === id; }); }
  function myTag() { var C = worn('tag'); return C ? { color: C.color, ink: C.ink } : null; }
  function styleView() {
    var sh = online.shop; if (!sh) return '<p class="note">The Style shop is only on self-hosted copies of the game.</p>';
    var P = sh.providers, cat = sh.catalog, wear = wearing(), kinds = sh.kinds || { tag: 'Name tags' };
    var html = '<div class="section" style="padding-top:0"><h3>🎨 Style shop</h3><p class="note">Cosmetics are a colour for your @handle in live rooms and on the cruise, an accessory over your avatar, or a paint colour for your home. You wear one of each kind, and they never change any life. Wallet top-ups add game money to your current life and mark it Boosted, off the leaderboards.</p>' +
      (sh.mode !== 'live' ? '<p class="why">Sandbox mode: payments use test cards and accounts, and no real money moves.</p>' : '') +
      (!P.flutterwave && !P.paypal ? '<p class="why">No payment method is set up on this server yet.</p>' : '') +
      '<label class="shop-adult"><input type="checkbox" id="shop-adult"' + (ui.shopAdult ? ' checked' : '') + ' data-shopadult="1"> I am 18 or over</label>' +
      '<p class="note"><a href="/terms.html" target="_blank" rel="noopener">Terms and refunds</a></p>' + topupView() + Object.keys(kinds).map(function (kind) {
        var ids = Object.keys(cat).filter(function (k) { return (cat[k].kind || 'tag') === kind; });
        return ids.length ? '<h4>' + esc(kinds[kind]) + '</h4><div class="list">' + ids.map(function (k) { return shopRow(k, kind); }).join('') + '</div>' : '';
      }).join('') + purchaseHistory() +
      '<h4>🔑 Your shop key</h4><p class="note">Your items belong to this key, kept in this browser. On a new device, or if you clear this site\'s data, send the shop owner your receipt and your new key, and they can move your items across.</p>' +
      '<div class="inline"><code class="shop-key">' + esc(shopKey()) + '</code><button class="btn sm ghost" id="shop-key-copy" data-copytext="' + esc(shopKey()) + '">Copy</button></div></div>';
    return html;
  }
  function shopRow(k, kind) {
    var sh = online.shop, P = sh.providers, C = sh.catalog[k], own = ownedItem(k), on = own && wearing()[kind] === k;
        var buy = own ? '<button class="btn sm' + (on ? '' : ' go') + '" id="shop-eq-' + k + '" data-shopequip="' + kind + ':' + (on ? '' : k) + '">' + (on ? 'Take off' : 'Wear') + '</button>'
          : (P.flutterwave ? '<button class="btn sm go" id="shop-flw-' + k + '" data-shopbuy="' + k + ':flutterwave"' + (ui.shopAdult ? '' : ' disabled title="Tick 18 or over first"') + '>Pay ₦' + C.ngn.toLocaleString('en') + '</button>' : '') +
            (P.paypal ? '<button class="btn sm ghost" id="shop-pp-' + k + '" data-shopbuy="' + k + ':paypal"' + (ui.shopAdult ? '' : ' disabled title="Tick 18 or over first"') + '>PayPal $' + C.usd + '</button>' : '');
    return '<div class="item"><div><h3><span class="tag-swatch" style="background:' + C.color + ';color:' + C.ink + '">' + (kind === 'tag' ? '@you' : kind === 'paint' ? '🏠' : '✨') + '</span> ' + esc(C.name) + '</h3><div class="meta"><span>₦' + C.ngn.toLocaleString('en') + ' · $' + C.usd + '</span>' + (own ? '<span class="gain">Owned</span>' : '') + '</div></div><div class="inline">' + buy + '</div></div>';
  }
  function purchaseHistory() {
    var h = online.owned || []; if (!h.length) return '';
    var cat = (online.shop && online.shop.catalog) || {};
    return '<h4>🧾 Your purchases</h4><div class="list">' + h.map(function (g) {
      return '<div class="item"><div><h3>' + esc((cat[g.item] || {}).name || g.item) + '</h3><div class="meta"><span>' + esc(g.currency === 'NGN' ? '₦' + Number(g.amount).toLocaleString('en') : '$' + g.amount) + ' · ' + esc(g.provider === 'paypal' ? 'PayPal' : 'Flutterwave') + '</span><span>' + esc(String(g.at).slice(0, 10)) + '</span><span class="muted">Receipt ' + esc(g.ref) + '</span></div></div></div>';
    }).join('') + '</div>';
  }
  function shopBuy(item, provider) {
    if (!ui.shopAdult) { ui.toasts.push({ msg: 'Tick "I am 18 or over" first.', ok: false }); renderToasts(); return; }
    fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: shopKey(), item: item, provider: provider, adult: true }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) { if (x.ok && x.j.url && /^https:\/\//.test(x.j.url)) location.href = x.j.url; else { ui.toasts.push({ msg: (x.j && x.j.error) || 'The shop could not start the payment.', ok: false }); renderToasts(); } })
      .catch(function () { ui.toasts.push({ msg: 'The shop is not reachable right now.', ok: false }); renderToasts(); });
  }
  function start(data) {
    S = (data && data.state) ? L.migrate(data.state) : (prefs.mode === 'weekly' && (runFor(/^[MY]$/.test(prefs.run) ? prefs.run : 'W') || weeklyRun())) || load(SAVE_KEY);
    if (S && !(data && data.state) && !(navigator.webdriver && !/welcome/.test(location.hash))) ui.welcome = true; // welcome back on a saved life (automated test browsers skip it unless #welcome)
    if (data && data.ui) Object.assign(ui, data.ui, { toasts: [] });
    // Home-screen shortcuts (long-press the Lasgidi icon on Android): ?go=phone, map or money opens a saved life straight on
    // that screen. The address is then cleaned so a reload does not repeat it.
    try { var go = new URLSearchParams(location.search).get('go'); if (go) { if (S && !(data && data.state) && /^(phone|map|money)$/.test(go)) { ui.welcome = false; ui.tab = go; ui.app = null; } history.replaceState(null, '', location.pathname + location.hash); } } catch (e) {}
    if (S && /^#(dashboard|owner)$/i.test(location.hash || '')) { ui.welcome = false; ui.tab = 'phone'; ui.app = 'owner'; } // a direct link to the owner's Dashboard (it shows only to the owner)
    try { render(); } catch (e) {
      if (!S || (data && data.state)) throw e;
      // The saved life opened but cannot be shown (damaged or missing parts): keep a copy and start at the welcome screen, never stuck on loading.
      keepBroken(S.challenge ? runKey(S.challenge.id) : SAVE_KEY); try { localStorage.removeItem(S.challenge ? runKey(S.challenge.id) : SAVE_KEY); } catch (e2) {}
      if (S.challenge) prefs.mode = 'life';
      S = null; ui.welcome = false; ui.tab = 'do'; ui.app = null; render();
    }
    initOnline();
    initShop();
    setTimeout(loadLate, 0);
    // Run-ending reminders: once in the game, and on this device while the tab is in the background (if allowed).
    setTimeout(function () { if (S) remindOnce(false); }, 2500);
    try { document.addEventListener('visibilitychange', function () { if (document.hidden && S) remindOnce(true); }); setInterval(function () { if (document.hidden && S) remindOnce(true); }, 1800000); } catch (e) {}
  }
  var hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(function () { return { state: S, ui: { tab: ui.tab, sel: ui.sel } }; });
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data ? hot.data : {});

  // The single-file build only has an sw.js beside it on the website (play.html); elsewhere (claude.ai) there is none to register.
  var swHere = !document.getElementById('lsg-three') || /\/play(\.html)?$/.test(location.pathname);
  if ('serviceWorker' in navigator && swHere && /^https:|^http:\/\/localhost/.test(location.href) && !hot) {
    try {
      var hadSW = !!navigator.serviceWorker.controller, reloaded = false;
      navigator.serviceWorker.register('sw.js').then(function (reg) { try { reg.update(); } catch (e) {} }).catch(function () {});
      // A new version took over: reload once so the page runs the new code (your game is saved on this device).
      navigator.serviceWorker.addEventListener('controllerchange', function () { if (!hadSW || reloaded) return; reloaded = true; try { save(); } catch (e) {} location.reload(); });
    } catch (e) { /* not available */ }
  }
})();
