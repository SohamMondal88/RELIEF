/**
 * Issue #50: low-data mode. Who decides, what it applies, that the essentials are never hidden, that only one
 * small key is stored, and that the byte report counts what it says. Browser behaviour (the real network) is
 * not measured here: see docs/LOW_BANDWIDTH_MODE.md for what was and was not measured.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const LB = require('../assets/js/low-bandwidth.js');
const report = require('../scripts/low-bandwidth-report.js');
const Privacy = require('../assets/js/privacy-data.js');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function memoryStorage(initial) {
  const data = Object.assign({}, initial);
  const calls = { set: 0, remove: 0 };
  return {
    calls, data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { calls.set++; data[k] = String(v); },
    removeItem: (k) => { calls.remove++; delete data[k]; }
  };
}

// ---- a small page for boot() ---------------------------------------------------------------------------------
function makeWindow({ storage, saveData = false, hasFooter = true, hasMap = false }) {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  const byId = {};
  const el = (tag) => {
    const e = {
      tag, id: '', className: '', children: [], attrs: {}, listeners: {}, hidden: false, textContent: '',
      classList: { add() {}, remove() {}, contains: () => false },
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
      appendChild(c) { this.children.push(c); if (c.id) byId[c.id] = c; return c; },
      addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
      click() { (this.listeners.click || []).forEach((fn) => fn({})); },
      querySelector(sel) { return sel === 'button' ? this.children.find((c) => c.tag === 'button') : sel === '.relief-lowdata-status' ? this.children.find((c) => /status/.test(c.className)) : null; }
    };
    return e;
  };
  const footerBottom = el('div');
  const doc = {
    readyState: 'complete',
    documentElement: {
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => { attrs[k] = v; }
    },
    head: el('head'),
    createElement: (tag) => el(tag),
    getElementById: (id) => byId[id] || null,
    querySelector: (sel) => (hasFooter && sel === 'footer .footer-bottom' ? footerBottom : (hasMap && sel === '.map-container' ? mapBox : null)),
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); }
  };
  const mapBox = Object.assign(el('div'), {
    parentNode: { insertBefore: (b) => { byId[b.id] = b; } },
    querySelector: (sel) => (sel === '#map' ? {} : null),
    classList: (() => { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c), toggle: (c) => (s.has(c) ? s.delete(c) : s.add(c)) }; })()
  });
  const win = {
    document: doc, localStorage: storage,
    navigator: { connection: { saveData } },
    CSS: { supports: () => true },
    Event: function Event(type) { this.type = type; },
    dispatchEvent(e) { (win.__events = win.__events || []).push(e.type); }
  };
  return { win, classes, attrs, listeners, footerBottom, byId, mapBox };
}

describe('who decides', () => {
  it('the person wins, then the browser hint, then off', () => {
    assert.deepStrictEqual(LB.resolveMode('on', false), { enabled: true, source: 'user' });
    assert.deepStrictEqual(LB.resolveMode('off', true), { enabled: false, source: 'user' });
    assert.deepStrictEqual(LB.resolveMode(null, true), { enabled: true, source: 'browser' });
    assert.deepStrictEqual(LB.resolveMode(null, false), { enabled: false, source: 'default' });
  });

  it('reads only "on" or "off" and survives broken storage', () => {
    assert.strictEqual(LB.readPreference(memoryStorage({ [LB.KEY]: 'on' })), 'on');
    assert.strictEqual(LB.readPreference(memoryStorage({ [LB.KEY]: 'off' })), 'off');
    assert.strictEqual(LB.readPreference(memoryStorage({ [LB.KEY]: '{"a":1}' })), null);
    assert.strictEqual(LB.readPreference(memoryStorage({ [LB.KEY]: 'ON' })), null);
    assert.strictEqual(LB.readPreference(null), null);
    assert.strictEqual(LB.readPreference({ getItem() { throw new Error('blocked'); } }), null);
  });

  it('writes one small value, removes it on null, and reports a refusal', () => {
    const s = memoryStorage();
    assert.strictEqual(LB.writePreference(s, 'on'), true);
    assert.deepStrictEqual(s.data, { relief_low_bandwidth: 'on' });
    assert.strictEqual(LB.writePreference(s, null), true);
    assert.deepStrictEqual(s.data, {});
    assert.strictEqual(LB.writePreference(s, 'maybe'), true, 'junk is treated as "forget"');
    assert.strictEqual(LB.writePreference({ setItem() { throw new Error('full'); }, removeItem() {} }, 'on'), false);
  });

  it('reads the Save-Data hint from the standard and prefixed connection objects', () => {
    assert.strictEqual(LB.saveDataHint({ connection: { saveData: true } }), true);
    assert.strictEqual(LB.saveDataHint({ mozConnection: { saveData: true } }), true);
    assert.strictEqual(LB.saveDataHint({ connection: { saveData: false } }), false);
    assert.strictEqual(LB.saveDataHint({ connection: { saveData: 'yes' } }), false);
    assert.strictEqual(LB.saveDataHint({}), false);
    assert.strictEqual(LB.saveDataHint(undefined), false);
  });
});

describe('boot', () => {
  it('with nothing stored and no hint, the mode is off and nothing is written', () => {
    const storage = memoryStorage();
    const page = makeWindow({ storage });
    LB.boot(page.win);
    assert.ok(!page.classes.has('relief-lowdata'));
    assert.strictEqual(storage.calls.set, 0, 'loading a page never writes the preference');
    assert.strictEqual(page.attrs['data-lowdata'], 'off');
  });

  it('Save-Data turns it on without storing anything', () => {
    const storage = memoryStorage();
    const page = makeWindow({ storage, saveData: true });
    LB.boot(page.win);
    assert.ok(page.classes.has('relief-lowdata'));
    assert.strictEqual(storage.calls.set, 0);
    assert.match(page.byId['relief-lowdata-control'].querySelector('.relief-lowdata-status').textContent, /browser asked to save data/);
  });

  it('adds its rules before the body exists, once', () => {
    const page = makeWindow({ storage: memoryStorage() });
    LB.boot(page.win);
    LB.boot(page.win);
    assert.strictEqual(page.win.document.head.children.filter((c) => c.id === 'relief-lowdata-style').length, 1);
    assert.strictEqual(page.win.document.head.children[0].textContent, LB.CSS);
  });

  it('the switch is a button with aria-pressed and a polite status; pressing it saves the choice and applies it at once', () => {
    const storage = memoryStorage();
    const page = makeWindow({ storage });
    LB.boot(page.win);
    const control = page.byId['relief-lowdata-control'];
    const button = control.querySelector('button');
    assert.strictEqual(control.getAttribute('role'), 'group');
    assert.strictEqual(button.getAttribute('aria-pressed'), 'false');
    assert.match(button.textContent, /Low-data mode: Off/);
    assert.strictEqual(control.querySelector('.relief-lowdata-status').getAttribute('aria-live'), 'polite');

    button.click();
    assert.deepStrictEqual(storage.data, { relief_low_bandwidth: 'on' });
    assert.ok(page.classes.has('relief-lowdata'));
    assert.strictEqual(button.getAttribute('aria-pressed'), 'true');
    assert.match(button.textContent, /On/);

    button.click();
    assert.deepStrictEqual(storage.data, { relief_low_bandwidth: 'off' });
    assert.ok(!page.classes.has('relief-lowdata'));
    assert.strictEqual(button.getAttribute('aria-pressed'), 'false');
  });

  it('turning it off beats the browser Save-Data hint, and stays off on the next visit', () => {
    const storage = memoryStorage();
    const first = makeWindow({ storage, saveData: true });
    LB.boot(first.win);
    assert.ok(first.classes.has('relief-lowdata'));
    first.byId['relief-lowdata-control'].querySelector('button').click();
    assert.ok(!first.classes.has('relief-lowdata'));

    const next = makeWindow({ storage, saveData: true });
    LB.boot(next.win);
    assert.ok(!next.classes.has('relief-lowdata'), 'an explicit "off" is remembered');
  });

  it('deleting the user data (privacy controls) returns to following the browser', () => {
    const storage = memoryStorage({ [LB.KEY]: 'on' });
    const page = makeWindow({ storage, saveData: false });
    LB.boot(page.win);
    assert.ok(page.classes.has('relief-lowdata'));
    delete storage.data[LB.KEY];
    page.listeners['relief:data-deleted'].forEach((fn) => fn({}));
    assert.ok(!page.classes.has('relief-lowdata'));
    assert.match(page.byId['relief-lowdata-control'].querySelector('button').textContent, /Off/);
  });

  it('a page without a footer still gets the mode, just no switch', () => {
    const page = makeWindow({ storage: memoryStorage({ [LB.KEY]: 'on' }), hasFooter: false });
    LB.boot(page.win);
    assert.ok(page.classes.has('relief-lowdata'));
    assert.strictEqual(page.byId['relief-lowdata-control'], undefined);
  });

  it('blocked storage does not break it: the mode simply follows the browser hint', () => {
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
    const page = makeWindow({ storage: blocked, saveData: true });
    assert.doesNotThrow(() => LB.boot(page.win));
    assert.ok(page.classes.has('relief-lowdata'));
  });

  it('the map comes back with one button, which makes Leaflet re-measure', () => {
    const page = makeWindow({ storage: memoryStorage({ [LB.KEY]: 'on' }), hasMap: true });
    LB.boot(page.win);
    const toggle = page.byId['relief-map-toggle'];
    assert.ok(toggle);
    assert.strictEqual(toggle.getAttribute('aria-expanded'), 'false');
    assert.strictEqual(toggle.hidden, false);
    toggle.click();
    assert.ok(page.mapBox.classList.contains('relief-map-shown'));
    assert.strictEqual(toggle.getAttribute('aria-expanded'), 'true');
    assert.deepStrictEqual(page.win.__events, ['resize']);
  });
});

describe('what the CSS hides, and what it never touches', () => {
  const rules = LB.CSS.split('\n').filter(Boolean);
  const hiding = rules.filter((r) => /display:none/.test(r)).join('\n');

  it('every rule that changes the page is scoped under html.relief-lowdata', () => {
    for (const rule of rules.filter((r) => /^html\.|^\.relief-/.test(r) === false)) assert.fail('unscoped rule: ' + rule);
    for (const rule of rules.filter((r) => /display:none|animation:none/.test(r))) assert.match(rule, /^html\.relief-lowdata/);
  });

  it('never hides the SOS button or dialog, call links, lists, search, forms or the header logo', () => {
    for (const word of ['sos', 'fab', 'tel', 'call', 'hospitals-list', 'hospital-card', 'search', 'form', 'input', 'logo', 'navbar', 'main', 'skip-link', 'footer', 'button', 'emergency']) {
      assert.ok(!new RegExp(word, 'i').test(hiding), 'hides something matching "' + word + '"');
    }
  });

  it('hides decorative things only: splash, hero, partners, app mock-ups, team photos, outside photos, the map', () => {
    assert.match(hiding, /\.splash-screen/);
    assert.match(hiding, /hero-image/);
    assert.match(hiding, /partner/);
    assert.match(hiding, /app-screens/);
    assert.match(hiding, /\/team\//);
    assert.match(hiding, /map-container/);
  });

  it('turns animation, transitions and smooth scrolling off, and adds none of its own', () => {
    assert.match(LB.CSS, /animation:none!important;transition:none!important;scroll-behavior:auto!important/);
    assert.ok(!/@keyframes|transition:\s*[a-z]/.test(LB.CSS.replace(/transition:none/g, '')), 'no motion of its own');
    assert.ok(!/scroll-behavior:\s*smooth/.test(read('assets/js/low-bandwidth.js')));
  });
});

describe('pages and scripts', () => {
  const pages = ['index.html'].concat(fs.readdirSync(path.join(ROOT, 'pages')).filter((f) => f.endsWith('.html')).map((f) => 'pages/' + f));
  const withMode = pages.filter((p) => /app-enhancements\.js/.test(read(p)));

  it('every page with the floating SOS button also loads low-bandwidth.js, in the head, before any stylesheet', () => {
    assert.ok(withMode.length >= 20);
    for (const page of withMode) {
      const html = read(page);
      const at = html.indexOf('low-bandwidth.js');
      assert.ok(at > -1, page);
      assert.ok(at < html.indexOf('</head>'), page + ': in the head');
      const firstSheet = html.indexOf('rel="stylesheet"');
      if (firstSheet > -1) assert.ok(at < firstSheet, page + ': before the first stylesheet');
      assert.ok(html.slice(0, at).includes('Content-Security-Policy'), page);
      assert.strictEqual(html.split('low-bandwidth.js').length - 1, 1, page);
    }
  });

  it('the essential pages keep their emergency, search and contact controls (nothing in the mode depends on them)', () => {
    assert.match(read('pages/ambulances.html'), /id="relief-emergency-sos-trigger"/);
    assert.match(read('pages/ambulances.html'), /href="tel:112"/);
    assert.match(read('pages/hospitals.html'), /aria-label="Search by name, area or service"/);
    assert.match(read('pages/hospitals.html'), /class="hospitals-list"/);
    assert.match(read('assets/js/app-enhancements.js'), /relief-sos-fab/);
  });

  it('the Leaflet pages keep the map directly inside .map-container, which is what the rule matches', () => {
    for (const page of ['pages/hospitals.html', 'pages/pharmacies.html', 'pages/ambulances.html']) {
      assert.match(read(page), /<div class="map-container">\s*<div id="map"/, page);
    }
  });

  it('main.js shows the page at once instead of waiting 3 seconds on the splash screen', () => {
    const main = read('assets/js/main.js');
    assert.match(main, /function reliefLowDataOn\(\)/);
    assert.match(main, /classList\.contains\('relief-lowdata'\)/);
    assert.match(main, /\(reliefPrefersReducedMotion\(\) \|\| reliefLowDataOn\(\)\) \? 0 : 3000/);
  });

  it('the file is cached for offline pages, and its one storage key is in the privacy inventory and docs', () => {
    assert.match(read('sw.js'), /'assets\/js\/low-bandwidth\.js'/);
    assert.ok(Privacy.inventoryKeys().includes(LB.KEY));
    assert.match(read('docs/PRIVACY_AND_DATA.md'), /relief_low_bandwidth/);
    const item = Privacy.INVENTORY.find((i) => i.key === LB.KEY);
    assert.strictEqual(item.personal, false);
  });

  it('every text it shows has English and Bengali entries', () => {
    const en = JSON.parse(read('assets/locales/en.json'));
    const bn = JSON.parse(read('assets/locales/bn.json'));
    for (const key of Object.keys(LB.TEXT)) {
      assert.strictEqual(en[key], LB.TEXT[key], key + ' (English matches the fallback text)');
      assert.ok(bn[key], key);
    }
  });
});

describe('the byte report', () => {
  const sizes = { 'assets/images/hero-image.jpeg': 100, 'assets/images/partner1.png': 50, 'assets/images/logo.jpg': 80,
    'assets/css/style.css': 10, 'assets/js/main.js': 20, 'assets/images/ambulance-icon.gif': 1000 };
  const size = (f) => (f in sizes ? sizes[f] : null);

  it('separates what is never requested from what is only hidden', () => {
    const html = '<div class="splash-screen"></div><img src="assets/images/logo.jpg"><img src="assets/images/hero-image.jpeg">' +
      '<img src="assets/images/partner1.png" loading="lazy"><img src="https://example.org/a.jpg">' +
      '<link rel="stylesheet" href="assets/css/style.css"><script src="assets/js/main.js"></script>';
    const r = report.analyzePage('index.html', html, size);
    assert.strictEqual(r.images, 230);
    assert.strictEqual(r.css, 10);
    assert.strictEqual(r.js, 20);
    assert.strictEqual(r.hiddenLazyBytes, 50, 'lazy and hidden: never requested');
    assert.strictEqual(r.hiddenEagerBytes, 100, 'not lazy: hidden but still downloaded');
    assert.strictEqual(r.hiddenExternalImages, 1);
    assert.strictEqual(r.splashGifBytes, 1000);
  });

  it('resolves paths from pages/ and counts the logo as kept', () => {
    const r = report.analyzePage('pages/a.html', '<img src="../assets/images/logo.jpg">', size);
    assert.strictEqual(r.images, 80);
    assert.strictEqual(r.hiddenEagerBytes + r.hiddenLazyBytes, 0);
    assert.strictEqual(r.splashGifBytes, 0, 'only the home page has a splash');
  });

  it('runs on the real pages: only the home page has a guaranteed saving, and it is the splash GIF', () => {
    const rows = report.report();
    assert.strictEqual(rows.length, report.PAGES.length);
    const home = rows.find((r) => r.page === 'index.html');
    assert.strictEqual(home.splashGifBytes, fs.statSync(path.join(ROOT, report.SPLASH_GIF)).size);
    for (const r of rows.filter((x) => x.page !== 'index.html')) assert.strictEqual(r.splashGifBytes, 0);
    assert.ok(rows.every((r) => r.js > 0 && r.css > 0));
  });

  it('every pattern the report hides matches a selector in the CSS', () => {
    for (const pattern of report.HIDDEN_IMAGE_PATTERNS) assert.ok(LB.CSS.includes(pattern), pattern);
  });
});
