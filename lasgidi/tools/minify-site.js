#!/usr/bin/env node
// Shrinks the game's scripts and stylesheet in an assembled site folder (the GitHub Pages build), in place.
// Same settings as the single-file build: only local names are shortened, every global and property name stays.
// Usage: node tools/minify-site.js <site-folder>
'use strict';
const fs = require('fs');
const path = require('path');
const terser = require('terser');
async function main() {
  const site = process.argv[2];
  if (!site) { console.error('usage: node tools/minify-site.js <site-folder>'); process.exit(1); }
  const dir = path.join(site, 'src');
  let before = 0, after = 0;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const p = path.join(dir, f), src = fs.readFileSync(p, 'utf8');
    const r = await terser.minify(src, { compress: { passes: 2 }, mangle: { toplevel: false }, format: { comments: false } });
    if (!r.code) throw new Error('minify failed: ' + f);
    fs.writeFileSync(p, r.code); before += src.length; after += r.code.length;
  }
  const css = path.join(dir, 'styles.css');
  if (fs.existsSync(css)) { const c = fs.readFileSync(css, 'utf8'), m = c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/;}/g, '}').trim(); fs.writeFileSync(css, m); before += c.length; after += m.length; }
  console.log('minified ' + Math.round(before / 1024) + ' KB -> ' + Math.round(after / 1024) + ' KB');
  neutral(site);
}

// The game talks to its online features through the same window.claude.use(...) surface it uses inside claude.ai, and
// on the website src/online.js provides that object. Nobody looking at the website's source should learn how the game
// was made, so the site build names the object lgnet instead (the website never has a real window.claude), then fails
// the deploy if the word is left in any file a visitor can download. The claude.ai build (dist/) is not touched.
function neutral(site) {
  const served = [];
  (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(js|html|css|json|webmanifest|txt|xml|svg)$/.test(f) || f === '_headers') served.push(p); } })(site);
  let renamed = 0;
  for (const p of served.filter(p => /\.(js|html)$/.test(p))) { const s = fs.readFileSync(p, 'utf8'), t = s.replace(/\bclaude\b/g, () => (renamed++, 'lgnet')); if (t !== s) fs.writeFileSync(p, t); }
  const left = served.filter(p => /claude|anthropic/i.test(fs.readFileSync(p, 'utf8')));
  if (left.length) throw new Error('These website files still name the tools the game was made with: ' + left.map(p => path.relative(site, p)).join(', '));
  console.log('neutral names: ' + renamed + ' renamed, nothing left in ' + served.length + ' files');
}
main().catch(e => { console.error(e); process.exit(1); });
