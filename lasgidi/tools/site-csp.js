#!/usr/bin/env node
// Gives the website's pages that carry their scripts inline (play.html, the one-file build; guide.html; 404.html) the
// same Content-Security-Policy as index.html, sent as a header through Cloudflare's _headers file. index.html keeps
// its policy in a <meta> tag; these pages cannot use 'self' for inline code, so the policy lists the SHA-256 of each
// inline script they run, including the 3D library that play.html keeps in a text/plain block and runs later.
// Run it last, after tools/minify-site.js, so the hashes match the files as served.
// Usage: node tools/site-csp.js <site-folder>
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function basePolicy(site) {
  const m = fs.readFileSync(path.join(site, 'index.html'), 'utf8').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  if (!m) throw new Error('index.html has no Content-Security-Policy to copy');
  return m[1];
}

function inlineScripts(html) {
  const out = [], re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi; let m;
  while ((m = re.exec(html))) {
    const attrs = m[1], body = m[2];
    if (/\bsrc\s*=/.test(attrs) || !body) continue;
    const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
    // Executable scripts, plus the text/plain block that play.html copies into a new script to run.
    if (!type || /javascript|module/i.test(type) || /\bid\s*=\s*["']?lsg-three/.test(attrs)) out.push(body);
  }
  return out;
}

function policyFor(base, scripts) {
  const hashes = scripts.map(s => "'sha256-" + crypto.createHash('sha256').update(s, 'utf8').digest('base64') + "'");
  const parts = base.split(';').map(s => s.trim()).filter(Boolean).filter(p => !/^script-src\b/.test(p));
  parts.splice(1, 0, ["script-src 'self'"].concat(hashes).join(' '));
  // Headers can say what a <meta> cannot: nobody else may frame the page.
  parts.push("frame-ancestors 'self'");
  return parts.join('; ');
}

function main() {
  const site = process.argv[2];
  if (!site) { console.error('usage: node tools/site-csp.js <site-folder>'); process.exit(1); }
  const base = basePolicy(site), rules = [];
  for (const f of ['play.html', 'guide.html', '404.html']) {
    const p = path.join(site, f); if (!fs.existsSync(p)) continue;
    const html = fs.readFileSync(p, 'utf8');
    if (/http-equiv="Content-Security-Policy"/i.test(html)) continue;
    const scripts = inlineScripts(html), pol = policyFor(base, scripts), name = f.replace(/\.html$/, '');
    // Cloudflare Pages serves /play.html at /play: cover both.
    for (const route of f === '404.html' ? ['/404.html', '/404'] : ['/' + f, '/' + name]) rules.push(route + '\n  Content-Security-Policy: ' + pol);
    console.log(f + ': ' + scripts.length + ' inline script(s) allowed by hash');
  }
  if (!rules.length) return;
  const hp = path.join(site, '_headers');
  fs.appendFileSync(hp, '\n# Inline-script pages: the same policy as index.html, with their scripts allowed by hash (tools/site-csp.js).\n' + rules.join('\n') + '\n');
}

if (require.main === module) main();
module.exports = { inlineScripts, policyFor };
