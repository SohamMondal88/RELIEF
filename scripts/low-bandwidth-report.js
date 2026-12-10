#!/usr/bin/env node
/**
 * Static byte counts for low-data mode (Issue #50). Nothing is run in a browser and nothing is timed.
 *
 * For each essential page it adds up the local files the HTML names (images, stylesheets, scripts) and says
 * how many bytes of images low-data mode hides, using the same selectors as assets/js/low-bandwidth.js.
 * "Hidden" means not shown. Whether the browser also skips the download depends on when it discovers the
 * file, so each row says which kind it is:
 *   - guaranteed: the home page splash GIF (the rule is in place before the page body exists);
 *   - only if lazy: an <img> without loading="lazy" is found by the browser's preload scanner before any
 *     script runs, so it is still downloaded, just not shown. Add loading="lazy" (Issue #95) to skip it.
 *
 * Usage: node scripts/low-bandwidth-report.js [--json]
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');

const PAGES = [
  'index.html', 'pages/hospitals.html', 'pages/ambulances.html', 'pages/doctors.html',
  'pages/pharmacies.html', 'pages/firstaid.html', 'pages/symptoms.html', 'pages/contact.html'
];

// Same list as the CSS in low-bandwidth.js: image paths that are hidden in the mode.
const HIDDEN_IMAGE_PATTERNS = ['hero-image', 'partner', 'app-screens', '/team/', 'app-store', 'google-play'];
const SPLASH_GIF = 'assets/images/ambulance-icon.gif';

function isLocal(ref) {
  return ref && !/^(https?:)?\/\//i.test(ref) && !/^(data|mailto|tel):/i.test(ref);
}

function resolveRef(page, ref) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(page), ref.split('#')[0].split('?')[0]));
}

function isHiddenImage(ref) {
  return /^https?:\/\//i.test(ref) || HIDDEN_IMAGE_PATTERNS.some((p) => ref.includes(p));
}

/** Pure: finds what a page's HTML names. `size(file)` returns bytes or null for a missing file. */
function analyzePage(page, html, size) {
  const pick = (re) => [...html.matchAll(re)].map((m) => m[1]);
  const imgs = pick(/<img\b[^>]*\bsrc="([^"]+)"/g);
  const css = pick(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g).concat(pick(/<link\b[^>]*href="([^"]+)"[^>]*rel="stylesheet"/g));
  const js = pick(/<script\b[^>]*\bsrc="([^"]+)"/g);
  const tagOf = (ref) => (html.match(new RegExp('<img\\b[^>]*src="' + ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>')) || [''])[0];

  const sum = (refs) => refs.filter(isLocal).reduce((total, ref) => total + (size(resolveRef(page, ref)) || 0), 0);
  const unique = (arr) => [...new Set(arr)];

  const hiddenImages = unique(imgs).filter(isHiddenImage);
  let hiddenLazy = 0;
  let hiddenEager = 0;
  let hiddenExternal = 0;
  for (const ref of hiddenImages) {
    const lazy = /\bloading="lazy"/.test(tagOf(ref));
    if (!isLocal(ref)) { hiddenExternal++; continue; }
    const bytes = size(resolveRef(page, ref)) || 0;
    if (lazy) hiddenLazy += bytes; else hiddenEager += bytes;
  }
  const hasSplash = /class="splash-screen"/.test(html);
  return {
    page,
    images: sum(unique(imgs)),
    css: sum(unique(css)),
    js: sum(unique(js)),
    hiddenEagerBytes: hiddenEager,       // hidden, but the browser still downloads them
    hiddenLazyBytes: hiddenLazy,         // hidden and never requested
    hiddenExternalImages: hiddenExternal, // outside hosts: size not known here
    splashGifBytes: hasSplash ? (size(SPLASH_GIF) || 0) : 0 // never requested
  };
}

function fileSize(rel) {
  try { return fs.statSync(path.join(ROOT, rel)).size; } catch (e) { return null; }
}

function gzipSize(rel) {
  try { return zlib.gzipSync(fs.readFileSync(path.join(ROOT, rel))).length; } catch (e) { return null; }
}

function report() {
  return PAGES.map((page) => analyzePage(page, fs.readFileSync(path.join(ROOT, page), 'utf8'), fileSize));
}

function kb(n) { return (n / 1024).toFixed(1) + ' KB'; }

function main(argv) {
  const rows = report();
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ rows, splashGifGzip: gzipSize(SPLASH_GIF) }, null, 2));
    return 0;
  }
  console.log('| Page | Local images | CSS | JS | Never requested in low-data mode | Hidden but still downloaded |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const r of rows) {
    console.log(`| ${r.page} | ${kb(r.images)} | ${kb(r.css)} | ${kb(r.js)} | ${kb(r.splashGifBytes + r.hiddenLazyBytes)} | ${kb(r.hiddenEagerBytes)} (+${r.hiddenExternalImages} outside images) |`);
  }
  console.log('\nSizes are file sizes on disk (not compressed, not measured on a network).');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { analyzePage, isHiddenImage, HIDDEN_IMAGE_PATTERNS, SPLASH_GIF, PAGES, report };
