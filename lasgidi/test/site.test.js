'use strict';
// tools/site-csp.js: the header policy for pages with inline scripts allows exactly those scripts, by hash.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const h = s => "'sha256-" + crypto.createHash('sha256').update(s, 'utf8').digest('base64') + "'";

test('site-csp writes a hash policy per inline-script page and leaves index.html to its meta tag', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-site-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; object-src \'none\'"><script src="a.js"></script>');
  const game = 'window.go=1', lib = 'window.THREE={}';
  fs.writeFileSync(path.join(dir, 'play.html'), '<script type="text/plain" id="lsg-three">' + lib + '</script><script>' + game + '</script><script type="application/json">{"x":1}</script><script src="x.js"></script>');
  fs.writeFileSync(path.join(dir, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n');
  cp.execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'site-csp.js'), dir]);
  const out = fs.readFileSync(path.join(dir, '_headers'), 'utf8');
  for (const route of ['/play.html', '/play']) assert.ok(out.includes('\n' + route + '\n  Content-Security-Policy: '), route);
  const pol = out.split('/play\n  Content-Security-Policy: ')[1].split('\n')[0];
  assert.ok(pol.includes("script-src 'self' " + h(lib) + ' ' + h(game)), pol);
  assert.ok(!pol.includes(h('{"x":1}')), 'data blocks are not scripts');
  assert.ok(/object-src 'none'/.test(pol) && /frame-ancestors 'self'/.test(pol), 'keeps the rest of the policy and forbids framing');
  assert.ok(!/unsafe-inline'[^;]*script|script-src[^;]*unsafe/.test(pol), 'never allows inline scripts wholesale');
  assert.ok(!out.includes('/index.html'), 'index.html keeps its meta policy');
});
