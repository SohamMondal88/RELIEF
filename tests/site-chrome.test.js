/**
 * Issue #104: shared header and footer.
 *
 * The navbar and footer of the directory and sign-in pages are generated from scripts/site-chrome/
 * (see docs/SHARED_HEADER_FOOTER.md). These tests fail when a page drifts from the template, when a link
 * points nowhere, when the current-page state is wrong, or when a public page loses its way to the
 * emergency resources. No browser needed.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const chrome = require('../scripts/site-chrome.js');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const PAGES = Object.keys(chrome.PAGES);
const ALL_PAGES = ['index.html', '404.html']
    .concat(fs.readdirSync(path.join(ROOT, 'pages')).filter((f) => f.endsWith('.html')).map((f) => 'pages/' + f))
    .concat(['ambulance', 'doctor', 'patient', 'pharmacy'].map((d) => `profiles/${d}/${d}.html`));

/** nav, header and footer elements of a page, as one string. */
function chromeOf(html) {
    return [...html.matchAll(/<(nav|header|footer)\b[\s\S]*?<\/\1>/g)].map((m) => m[0]).join('\n');
}

function hrefsOf(html) {
    return [...html.matchAll(/<a\b[^>]*?href=(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] || m[2]);
}

/** Repo-relative target of a link in a page. 404.html uses root-absolute links because it is served at any depth. */
function target(page, href) {
    if (page === '404.html' && href.startsWith('/') && !href.startsWith('//')) {
        const t = href.slice(1).split('#')[0];
        return t === '' ? 'index.html' : t;
    }
    return chrome.resolveHref(page, href);
}

describe('shared header and footer: template sync', () => {
    for (const page of PAGES) {
        it(`${page} matches scripts/site-chrome/ (run: node scripts/site-chrome.js)`, () => {
            const source = read(page);
            assert.strictEqual(chrome.renderPage(page, source), source);
        });
    }

    it('every page has each marker pair exactly once', () => {
        for (const page of PAGES) {
            const html = read(page);
            for (const block of chrome.BLOCKS) {
                assert.strictEqual(html.split(`<!-- shared:${block}:start -->`).length - 1, 1, `${page} ${block} start`);
                assert.strictEqual(html.split(`<!-- shared:${block}:end -->`).length - 1, 1, `${page} ${block} end`);
            }
        }
    });

    it('renderPage fails loudly when a marker was deleted', () => {
        assert.throws(() => chrome.renderPage('pages/about.html', '<html></html>'), /missing/);
    });

    it('drift is detected: a hand edit inside the block no longer matches the render', () => {
        const source = read('pages/hospitals.html').replace('>Pharmacies</a>', '>Pharmacy list</a>');
        assert.notStrictEqual(chrome.renderPage('pages/hospitals.html', source), source);
    });

    it('the only per-page difference is the root prefix, the current page and the index-only tour button', () => {
        const normalise = (page) => {
            const html = read(page);
            const nav = html.match(/<!-- shared:navbar:start -->[\s\S]*?<!-- shared:navbar:end -->/)[0];
            return nav
                .replace(/ aria-current="page"/g, '')
                .replace(/(\.\.\/)?(pages\/|assets\/|index\.html)/g, '@/$2')
                .replace(/\s+/g, ' ');
        };
        const full = PAGES.filter((p) => chrome.PAGES[p].nav === 'full' && !chrome.PAGES[p].tour);
        const reference = normalise(full[0]);
        for (const page of full) assert.strictEqual(normalise(page), reference, page);
    });
});

describe('shared header and footer: emergency access', () => {
    for (const page of PAGES) {
        it(`${page} links to the emergency resources from the header and the footer without sign-in`, () => {
            const html = read(page);
            const nav = html.match(/<nav class="navbar"[\s\S]*?<\/nav>/)[0];
            const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
            const emergencyLinks = hrefsOf(nav).filter((h) => target(page, h) === 'pages/ambulances.html');
            assert.ok(emergencyLinks.length >= 1, 'navbar has an Emergency link');
            assert.match(nav, /class="nav-emergency"/);
            assert.ok(hrefsOf(footer).some((h) => target(page, h) === 'pages/ambulances.html'), 'footer links to the ambulances page');
            assert.match(footer, /href="tel:112"/);
            assert.match(footer, /href="tel:108"/);
            assert.ok(!/data-protected/.test(read('pages/ambulances.html')), 'the emergency page needs no sign-in');
        });
    }

    it('every public page keeps a route to emergency help (link to the ambulances page or tel:112)', () => {
        const exempt = new Set(['pages/admin-panel.html', 'pages/home.html']);
        // profiles/* are role dashboards with their own sidebar shell, not public pages.
        const checked = ALL_PAGES.filter((p) => !exempt.has(p) && !p.startsWith('profiles/'));
        for (const page of checked) {
            const html = read(page);
            const reaches = hrefsOf(html).some((h) => target(page, h) === 'pages/ambulances.html') || /href="tel:112"/.test(html);
            assert.ok(reaches, `${page} has no way to emergency help`);
        }
        assert.ok(checked.length > 25);
    });
});

describe('shared header and footer: destinations', () => {
    it('every link in a nav, header or footer resolves to a file, from the root, pages/ and profiles/', () => {
        let count = 0;
        for (const page of ALL_PAGES) {
            for (const href of hrefsOf(chromeOf(read(page)))) {
                const t = target(page, href);
                if (!t) continue;
                assert.ok(exists(t), `${page}: ${href} -> ${t} does not exist`);
                count++;
            }
        }
        assert.ok(count > 300, 'checked ' + count);
    });

    it('resolveHref handles the nesting levels', () => {
        assert.strictEqual(chrome.resolveHref('pages/a.html', '../index.html'), 'index.html');
        assert.strictEqual(chrome.resolveHref('pages/a.html', '../pages/b.html#x'), 'pages/b.html');
        assert.strictEqual(chrome.resolveHref('pages/a.html', './b.html'), 'pages/b.html');
        assert.strictEqual(chrome.resolveHref('profiles/doctor/doctor.html', '../../pages/ambulances.html'), 'pages/ambulances.html');
        assert.strictEqual(chrome.resolveHref('index.html', 'pages/b.html'), 'pages/b.html');
        assert.strictEqual(chrome.resolveHref('index.html', 'tel:112'), null);
        assert.strictEqual(chrome.resolveHref('index.html', '#main-content'), null);
        assert.strictEqual(chrome.resolveHref('index.html', 'https://example.org/'), null);
    });

    it('the footer does not point at the redirect stub pages/home.html', () => {
        for (const page of PAGES) assert.ok(!/pages\/home\.html/.test(read(page)), page);
    });

    it('nav and footer scripts and images resolve too (no broken ../ prefix from pages/)', () => {
        for (const page of PAGES) {
            const html = chromeOf(read(page));
            for (const m of html.matchAll(/(?:src|href)="((?:\.\.\/)?assets\/[^"]+)"/g)) {
                const t = chrome.resolveHref(page, m[1]);
                assert.ok(exists(t), `${page}: ${m[1]}`);
            }
        }
    });
});

describe('shared header and footer: current page state', () => {
    for (const page of PAGES) {
        it(`${page} marks only its own link with aria-current="page"`, () => {
            const html = read(page);
            const nav = html.match(/<nav class="navbar"[\s\S]*?<\/nav>/)[0];
            const current = [...nav.matchAll(/<a href="([^"]*)"[^>]*aria-current="page"/g)].map((m) => chrome.resolveHref(page, m[1]));
            const own = hrefsOf(nav).filter((h) => chrome.resolveHref(page, h) === page);
            assert.strictEqual(current.length, own.length, 'every link to this page, and no other, is current');
            for (const c of current) assert.strictEqual(c, page);
        });
    }

    it('a link to the page you are on is current, and nothing else is', () => {
        const html = chrome.renderPage('pages/doctors.html', read('pages/doctors.html'));
        const marked = [...html.matchAll(/<a href="([^"]*)"[^>]*aria-current="page"/g)].map((m) => m[1]);
        assert.ok(marked.length >= 1);
        for (const href of marked) assert.strictEqual(chrome.resolveHref('pages/doctors.html', href), 'pages/doctors.html');
    });

    it('login and sign-in pages mark their own button', () => {
        assert.match(read('pages/login.html'), /class="btn-login"[^>]*aria-current="page"/);
        assert.match(read('pages/signup.html'), /class="btn-signup"[^>]*aria-current="page"/);
    });

    it('standalone headers that name a current page mark it correctly', () => {
        for (const page of ALL_PAGES) {
            const html = read(page);
            for (const m of html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*aria-current="page"/g)) {
                assert.strictEqual(target(page, m[1]), page, `${page}: aria-current on ${m[1]}`);
            }
        }
    });
});

describe('shared header and footer: mobile menu', () => {
    for (const page of PAGES) {
        it(`${page}: the menu button is a button that points at lists that exist`, () => {
            const html = read(page);
            const button = html.match(/<button class="hamburger"[^>]*>/)[0];
            assert.match(button, /aria-expanded="false"/);
            assert.match(button, /aria-label="/);
            const controls = button.match(/aria-controls="([^"]+)"/)[1].split(/\s+/);
            for (const id of controls) {
                assert.strictEqual(html.split(`id="${id}"`).length - 1, 1, `${page}: #${id} must exist once`);
            }
        });

        it(`${page} loads main.js, which wires the menu, and has a skip link to a focusable main`, () => {
            const html = read(page);
            assert.match(html, /assets\/js\/main\.js/);
            assert.match(html, /class="skip-link"/);
            assert.match(html, /<main[^>]*id="main-content"[^>]*tabindex="-1"|<main[^>]*tabindex="-1"[^>]*id="main-content"/);
        });
    }

    it('main.js keeps the closed menu out of the tab order and moves focus into an opened menu', () => {
        const js = read('assets/js/main.js');
        assert.match(js, /setAttribute\('inert'/);
        assert.match(js, /e\.detail === 0/);
        assert.match(js, /addEventListener\('focusin'/);
    });

    it('site-chrome.css hides the closed menu on phones and styles the emergency link and current page', () => {
        const css = read('assets/css/site-chrome.css');
        assert.match(css, /\.nav-links:not\(\.active\)\s*\{\s*visibility:\s*hidden/);
        assert.match(css, /\.nav-emergency/);
        assert.match(css, /\[aria-current="page"\]/);
        assert.match(css, /safe-area-inset-bottom/);
    });

    it('every page that includes the shared navbar links site-chrome.css with a path that exists', () => {
        for (const page of PAGES) {
            const href = read(page).match(/<link rel="stylesheet" href="([^"]*site-chrome\.css)">/)[1];
            assert.ok(exists(chrome.resolveHref(page, href)), page);
        }
    });
});

describe('shared header and footer: translations', () => {
    it('every new key exists in both locale files', () => {
        const en = JSON.parse(read('assets/locales/en.json'));
        const bn = JSON.parse(read('assets/locales/bn.json'));
        for (const key of ['nav.emergency', 'nav.healthevents', 'footer.healthevents', 'footer.accessibility', 'footer.emergencyline']) {
            assert.ok(en[key], key);
            assert.ok(bn[key], key);
        }
    });
});

describe('shared header and footer: mobile menu behaviour (main.js)', () => {
    const { initMobileNavigation } = require('../assets/js/main.js');

    function makeMenu({ mobile }) {
        const listeners = {};
        const classes = (initial) => {
            const set = new Set(initial);
            return {
                add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c),
                toggle: (c, force) => { const on = force === undefined ? !set.has(c) : force; if (on) set.add(c); else set.delete(c); return on; }
            };
        };
        const makeList = (id) => {
            const attrs = {};
            const firstLink = { focused: false, focus() { this.focused = true; } };
            return {
                id, attrs, firstLink, classList: classes([]),
                setAttribute: (k, v) => { attrs[k] = v; },
                removeAttribute: (k) => { delete attrs[k]; },
                querySelector: () => firstLink,
                contains: (t) => t === firstLink
            };
        };
        const left = makeList('main-nav-links');
        const right = makeList('main-nav-actions');
        const hamburgerAttrs = { 'aria-expanded': 'false' };
        const hamburger = {
            dataset: {}, classList: classes([]), focused: false,
            getAttribute: (k) => hamburgerAttrs[k], setAttribute: (k, v) => { hamburgerAttrs[k] = v; },
            addEventListener: (type, fn) => { (listeners['h:' + type] = listeners['h:' + type] || []).push(fn); },
            focus() { this.focused = true; }, contains: (t) => t === hamburger
        };
        const doc = {
            querySelector: (s) => (s === '.hamburger' ? hamburger : s === '.nav-links' ? left : null),
            querySelectorAll: (s) => (s === '.nav-links' ? [left, right] : []),
            getElementById: (id) => (id === 'main-nav-links' ? left : null),
            addEventListener: (type, fn) => { (listeners['d:' + type] = listeners['d:' + type] || []).push(fn); }
        };
        const previous = global.window;
        global.window = { innerWidth: mobile ? 375 : 1280, matchMedia: () => ({ matches: mobile, addEventListener() {} }) };
        initMobileNavigation(doc);
        return {
            left, right, hamburger, hamburgerAttrs,
            click: (event) => listeners['h:click'].forEach((fn) => fn(event)),
            focusin: (target) => (listeners['d:focusin'] || []).forEach((fn) => fn({ target })),
            restore: () => { global.window = previous; if (previous === undefined) delete global.window; }
        };
    }

    it('controls both menu lists and marks the closed menu inert on a phone', () => {
        const m = makeMenu({ mobile: true });
        try {
            assert.strictEqual(m.hamburgerAttrs['aria-controls'], 'main-nav-links main-nav-actions');
            assert.strictEqual(m.left.attrs.inert, '');
            assert.strictEqual(m.right.attrs.inert, '');
        } finally { m.restore(); }
    });

    it('does not make anything inert on a wide screen', () => {
        const m = makeMenu({ mobile: false });
        try {
            assert.ok(!('inert' in m.left.attrs) && !('inert' in m.right.attrs));
        } finally { m.restore(); }
    });

    it('opening with the keyboard (click detail 0) removes inert and focuses the first link', () => {
        const m = makeMenu({ mobile: true });
        try {
            m.click({ detail: 0, stopPropagation() {} });
            assert.strictEqual(m.hamburgerAttrs['aria-expanded'], 'true');
            assert.ok(!('inert' in m.left.attrs));
            assert.strictEqual(m.left.firstLink.focused, true);
        } finally { m.restore(); }
    });

    it('opening with a pointer leaves focus where it is', () => {
        const m = makeMenu({ mobile: true });
        try {
            m.click({ detail: 1, stopPropagation() {} });
            assert.strictEqual(m.left.firstLink.focused, false);
        } finally { m.restore(); }
    });

    it('tabbing out of the open menu closes it and makes it inert again; focus inside keeps it open', () => {
        const m = makeMenu({ mobile: true });
        try {
            m.click({ detail: 0, stopPropagation() {} });
            m.focusin(m.left.firstLink);
            assert.strictEqual(m.hamburgerAttrs['aria-expanded'], 'true');
            m.focusin({ id: 'somewhere-else' });
            assert.strictEqual(m.hamburgerAttrs['aria-expanded'], 'false');
            assert.strictEqual(m.left.attrs.inert, '');
        } finally { m.restore(); }
    });
});
