#!/usr/bin/env node
/**
 * Shared header (navbar) and footer for the static pages.
 *
 * The site has no build step and its pages must work with JavaScript off, so the shared markup is
 * NOT injected at run time. Instead the real markup lives once, in scripts/site-chrome/*.html, and
 * this script copies it into every page between marker comments:
 *
 *   <!-- shared:navbar:start -->  ...generated...  <!-- shared:navbar:end -->
 *   <!-- shared:footer:start -->  ...generated...  <!-- shared:footer:end -->
 *
 * Each page is plain, complete HTML that any static host serves as it is. tests/site-chrome.test.js
 * runs the same render and fails when a page drifts from the template.
 *
 * Usage:
 *   node scripts/site-chrome.js          rewrite the marked blocks in every page
 *   node scripts/site-chrome.js --check  exit 1 (and list the pages) if any page is out of date
 *
 * See docs/SHARED_HEADER_FOOTER.md.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const TEMPLATE_DIR = path.join(__dirname, 'site-chrome');

// Pages that carry the shared blocks. `nav` and `footer` pick a template variant.
//   full    - the directory/marketing pages (dropdown menu, four-column footer)
//   compact - the sign-in pages, whose stylesheet has no dropdown or footer grid
const PAGES = {
    'index.html': { nav: 'full', footer: 'full', tour: true },
    'pages/about.html': { nav: 'full', footer: 'full' },
    'pages/ambulances.html': { nav: 'full', footer: 'full' },
    'pages/appointments.html': { nav: 'full', footer: 'full' },
    'pages/blog.html': { nav: 'full', footer: 'full' },
    'pages/contact.html': { nav: 'full', footer: 'full' },
    'pages/doctors.html': { nav: 'full', footer: 'full' },
    'pages/firstaid.html': { nav: 'full', footer: 'full' },
    'pages/hospitals.html': { nav: 'full', footer: 'full' },
    'pages/pharmacies.html': { nav: 'full', footer: 'full' },
    'pages/symptoms.html': { nav: 'full', footer: 'full' },
    'pages/login.html': { nav: 'compact', footer: 'compact' },
    'pages/signup.html': { nav: 'compact', footer: 'compact' }
};

const TOUR_NAV = '                <li><button type="button" class="btn-tour-nav" id="btn-revisit-tour" data-i18n="nav.tour" aria-label="Take a guided tour of RELIEF"><i class="fas fa-compass" aria-hidden="true"></i> <span data-i18n="nav.tour">Tour</span></button></li>\n';
const TOUR_FOOTER = '                    <li><button type="button" class="footer-tour-link" id="footer-revisit-tour" data-i18n="footer.tour"><i class="fas fa-compass" aria-hidden="true"></i> Quick Tour &amp; Guide</button></li>\n';

const BLOCKS = ['navbar', 'footer'];

function markerRegex(block) {
    return new RegExp(`<!-- shared:${block}:start -->[\\s\\S]*?<!-- shared:${block}:end -->`);
}

function readTemplate(name) {
    return fs.readFileSync(path.join(TEMPLATE_DIR, name + '.html'), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
}

/** Relative prefixes for a page, so the same template works at the root and in pages/. */
function prefixes(page) {
    return page.includes('/')
        ? { home: '../index.html', pages: '../pages/', assets: '../assets/' }
        : { home: 'index.html', pages: 'pages/', assets: 'assets/' };
}

/** Resolve an href found in a page to a repo-relative path, or null for non-page links. */
function resolveHref(page, href) {
    if (!href || /^(#|tel:|mailto:|https?:|\/\/|javascript:)/i.test(href)) return null;
    const clean = href.split('#')[0].split('?')[0];
    if (!clean) return null;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(page), clean));
    return resolved === '.' || resolved === '' ? 'index.html' : resolved.replace(/\/$/, '/index.html');
}

/** Add aria-current="page" to the one link that points at the page being rendered. */
function markCurrent(html, page) {
    return html.replace(/<a href="([^"]*)"([^>]*)>/g, (whole, href, rest) => {
        if (resolveHref(page, href) !== page) return whole;
        return `<a href="${href}"${rest} aria-current="page">`;
    });
}

function renderBlock(block, page) {
    const config = PAGES[page];
    if (!config) throw new Error(`${page} is not listed in PAGES (scripts/site-chrome.js)`);
    const variant = block === 'navbar' ? config.nav : config.footer;
    const p = prefixes(page);
    let html = readTemplate(`${block}-${variant}`)
        .replace('{{tourNav}}', config.tour ? TOUR_NAV : '')
        .replace('{{tourFooter}}', config.tour ? TOUR_FOOTER : '')
        .replace(/\{\{home\}\}/g, p.home)
        .replace(/\{\{pages\}\}/g, p.pages)
        .replace(/\{\{assets\}\}/g, p.assets);
    html = markCurrent(html, page);
    const indent = block === 'footer' ? '    ' : '';
    const body = html.split('\n').map((line) => (line ? indent + line : line)).join('\n');
    return `${indent}<!-- shared:${block}:start -->\n${body}\n${indent}<!-- shared:${block}:end -->`;
}

/** Return the page source with both marked blocks regenerated. Throws when a marker is missing. */
function renderPage(page, source) {
    let out = source;
    for (const block of BLOCKS) {
        const re = markerRegex(block);
        if (!re.test(out)) throw new Error(`${page}: missing <!-- shared:${block}:start --> ... end marker`);
        // Replace from the start of the marker line so the generated indent stays stable.
        out = out.replace(new RegExp(`[ \\t]*<!-- shared:${block}:start -->[\\s\\S]*?<!-- shared:${block}:end -->`),
            () => renderBlock(block, page));
    }
    return out;
}

function listPages() {
    return Object.keys(PAGES);
}

function main(argv) {
    const check = argv.includes('--check');
    const stale = [];
    for (const page of listPages()) {
        const file = path.join(ROOT, page);
        const source = fs.readFileSync(file, 'utf8');
        const next = renderPage(page, source);
        if (next !== source) {
            stale.push(page);
            if (!check) fs.writeFileSync(file, next);
        }
    }
    if (check) {
        if (stale.length) {
            console.error('Out of date with scripts/site-chrome/ (run: node scripts/site-chrome.js):\n  ' + stale.join('\n  '));
            return 1;
        }
        console.log('Shared header and footer are up to date in ' + listPages().length + ' pages.');
        return 0;
    }
    console.log(stale.length ? 'Updated: ' + stale.join(', ') : 'Nothing to update.');
    return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { PAGES, BLOCKS, renderBlock, renderPage, resolveHref, markCurrent, listPages, prefixes };
