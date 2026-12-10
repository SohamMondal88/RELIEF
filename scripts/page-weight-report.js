#!/usr/bin/env node
/**
 * Static page weight for the three pages in Issue #95 (home, hospitals, ambulances).
 * Adds up the local files each page's HTML names, on disk and gzipped. Nothing is run in a
 * browser and nothing is timed, so these are bytes, not seconds. Outside hosts (fonts,
 * Font Awesome, Leaflet, photos) are listed by count only: their size is not known here.
 *
 * "Loads at once" = what the browser asks for before the visitor scrolls: stylesheets, scripts,
 * images without loading="lazy", plus the splash GIF the stylesheet names (home only, because only
 * that page has the .loader-ambulance element).
 *
 * Usage: node scripts/page-weight-report.js [--json]
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const PAGES = ['index.html', 'pages/hospitals.html', 'pages/ambulances.html'];

const isLocal = (ref) => ref && !/^(https?:)?\/\//i.test(ref) && !/^(data|mailto|tel):/i.test(ref);
const resolveRef = (page, ref) => path.posix.normalize(path.posix.join(path.posix.dirname(page), ref.split('#')[0].split('?')[0]));

function sizes(rel) {
  try {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    return { raw: buf.length, gzip: zlib.gzipSync(buf).length };
  } catch (e) { return null; }
}

/** Pure part: html in, list of requests out. `stat(rel)` returns { raw, gzip } or null. */
function analyze(page, html, stat, splashRef) {
  const out = { page, requests: [], outside: { images: 0, scripts: 0, styles: 0 } };
  const add = (kind, ref, atOnce, extra) => {
    if (!isLocal(ref)) { out.outside[kind === 'image' ? 'images' : kind === 'script' ? 'scripts' : 'styles']++; return; }
    const rel = resolveRef(page, ref);
    const s = stat(rel) || { raw: 0, gzip: 0 };
    out.requests.push(Object.assign({ kind, file: rel, atOnce, raw: s.raw, gzip: s.gzip }, extra));
  };
  const seen = new Set();
  for (const m of html.matchAll(/<link\b[^>]*>/g)) {
    if (!/rel="stylesheet"/.test(m[0])) continue;
    const href = (m[0].match(/href="([^"]+)"/) || [])[1];
    if (href && !seen.has('c' + href)) { seen.add('c' + href); add('style', href, true); }
  }
  for (const m of html.matchAll(/<script\b[^>]*>/g)) {
    const src = (m[0].match(/\ssrc="([^"]+)"/) || [])[1];
    if (src && !seen.has('s' + src)) { seen.add('s' + src); add('script', src, true, { deferred: /\sdefer\b|\sasync\b/.test(m[0]) }); }
  }
  for (const m of html.matchAll(/<img\b[^>]*>/g)) {
    const src = (m[0].match(/\ssrc="([^"]+)"/) || [])[1];
    if (src && !seen.has('i' + src)) { seen.add('i' + src); add('image', src, !/\sloading="lazy"/.test(m[0])); }
  }
  if (splashRef && /class="[^"]*loader-ambulance/.test(html)) add('image', splashRef, true, { note: 'splash loader (CSS background)' });
  return out;
}

function splashRef() {
  const css = fs.readFileSync(path.join(ROOT, 'assets/css/style.css'), 'utf8');
  const m = css.match(/\.loader-ambulance\s*\{[^}]*url\('\.\.\/([^']+)'\)/);
  return m ? 'assets/' + m[1] : null;
}

function totals(result) {
  const sum = (filter, key) => result.requests.filter(filter).reduce((n, r) => n + r[key], 0);
  return {
    page: result.page,
    atOnceRaw: sum((r) => r.atOnce, 'raw'),
    atOnceImagesRaw: sum((r) => r.atOnce && r.kind === 'image', 'raw'),
    lazyImagesRaw: sum((r) => !r.atOnce && r.kind === 'image', 'raw'),
    scriptsRaw: sum((r) => r.kind === 'script', 'raw'),
    scriptsDeferredRaw: sum((r) => r.kind === 'script' && r.deferred, 'raw'),
    scriptsBlocking: result.requests.filter((r) => r.kind === 'script' && !r.deferred).length,
    scripts: result.requests.filter((r) => r.kind === 'script').length,
    outside: result.outside
  };
}

function report() {
  const ref = splashRef();
  return PAGES.map((p) => totals(analyze(p, fs.readFileSync(path.join(ROOT, p), 'utf8'), sizes, ref)));
}

if (require.main === module) {
  const rows = report();
  if (process.argv.includes('--json')) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }
  const kb = (n) => (n / 1024).toFixed(0) + ' KB';
  console.log('| Page | Loads at once | of which images | Lazy images | Scripts (blocking / total) | Outside requests (img/script/css) |');
  console.log('| --- | ---: | ---: | ---: | ---: | --- |');
  for (const r of rows) {
    console.log(`| ${r.page} | ${kb(r.atOnceRaw)} | ${kb(r.atOnceImagesRaw)} | ${kb(r.lazyImagesRaw)} | ${r.scriptsBlocking} / ${r.scripts} | ${r.outside.images}/${r.outside.scripts}/${r.outside.styles} |`);
  }
}

module.exports = { analyze, totals, report, PAGES, splashRef };
