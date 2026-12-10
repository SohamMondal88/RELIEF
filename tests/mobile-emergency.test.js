/**
 * Issue #121: small-screen access to emergency actions without overlap.
 *
 * Layout itself (what is on top of what on a 320 px phone) is checked in a real browser by
 * e2e/mobile-emergency.spec.js, which is written but has to be run by someone with Playwright's browsers.
 * These tests cover what Node can: the CSS contract (safe areas, sizes, stacking order, focus), that there is
 * exactly one floating button and one handler per tap, and that a double tap cannot confirm an SOS.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ---- a small DOM, enough for the SOS controller -------------------------------------------------------------
function makeDom() {
  const elements = {};
  const docListeners = {};
  class El {
    constructor(id, tag = 'div') {
      this.id = id; this.tagName = tag.toUpperCase(); this.attributes = {}; this.listeners = {};
      this.children = []; this.style = {}; this._html = ''; this.className = ''; this.textContent = '';
    }
    get innerHTML() { return this._html; }
    set innerHTML(v) {
      this._html = v;
      if (typeof v === 'string') for (const m of v.matchAll(/id="([^"]+)"/g)) if (!elements[m[1]]) elements[m[1]] = new El(m[1], 'button');
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    removeAttribute(k) { delete this.attributes[k]; }
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
    removeEventListener() {}
    focus() { doc.activeElement = this; }
    appendChild(c) { this.children.push(c); if (c.id) elements[c.id] = c; return c; }
    querySelectorAll() { return []; }
    contains() { return false; }
  }
  const doc = {
    activeElement: null,
    body: new El('body', 'body'),
    createElement: (t) => new El(null, t),
    getElementById: (id) => elements[id] || null,
    addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
    removeEventListener: () => {}
  };
  doc.body.id = 'body';
  elements.body = doc.body;
  /** One real tap: the event reaches the element's own listeners, then bubbles to the document. */
  function tap(el) {
    const ev = { type: 'click', target: { closest: () => el }, preventDefault() {} };
    (el.listeners.click || []).forEach((fn) => fn(ev));
    (docListeners.click || []).forEach((fn) => fn(ev));
  }
  return { doc, El, elements, tap };
}

const EmergencySOS = require('../assets/js/emergency-sos.js');

// The document-level handler is bound once per process, to the first document, so this test goes first.
test('one tap on the SOS button is handled once, not once per listener', () => {
  const { doc, El, tap } = makeDom();
  global.document = doc;
  const trigger = new El('relief-emergency-sos-trigger', 'button');
  doc.body.appendChild(trigger);
  const controller = new EmergencySOS.EmergencySOSController({ triggerId: 'relief-emergency-sos-trigger' });
  global.window = { _reliefSOSInstance: controller };
  let opened = 0;
  const original = controller.openConfirmationDialog.bind(controller);
  controller.openConfirmationDialog = () => { opened++; return original(); };

  tap(trigger);
  assert.strictEqual(opened, 1);
  assert.strictEqual(controller.state, EmergencySOS.SOS_STATES.AWAITING_CONFIRMATION);
  delete global.window;
});

test('opening the SOS dialog never sends anything by itself', async () => {
  const { doc, El } = makeDom();
  global.document = doc;
  doc.body.appendChild(new El('relief-emergency-sos-trigger', 'button'));
  let calls = 0;
  const controller = new EmergencySOS.EmergencySOSController({
    triggerId: 'relief-emergency-sos-trigger', endpoint: 'https://example.com/sos',
    fetchFn: async () => { calls++; return { ok: true, json: async () => ({ delivered: true }) }; }
  });
  controller.openConfirmationDialog();
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(calls, 0);
  assert.strictEqual(doc.getElementById('relief-sos-cancel-btn'), doc.activeElement, 'focus starts on Cancel, not Confirm');
});

test('a Confirm press right after the dialog opened (a double tap) is ignored and does not send', async () => {
  const { doc, El } = makeDom();
  global.document = doc;
  doc.body.appendChild(new El('relief-emergency-sos-trigger', 'button'));
  let calls = 0;
  const controller = new EmergencySOS.EmergencySOSController({
    triggerId: 'relief-emergency-sos-trigger', endpoint: 'https://example.com/sos',
    fetchFn: async () => { calls++; return { ok: true, json: async () => ({ delivered: true }) }; }
  });
  controller.openConfirmationDialog();
  const confirm = doc.getElementById('relief-sos-confirm-btn');
  confirm.listeners.click.forEach((fn) => fn({ type: 'click' }));
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(calls, 0, 'nothing was sent');
  assert.strictEqual(controller.state, EmergencySOS.SOS_STATES.AWAITING_CONFIRMATION, 'still waiting for a deliberate confirm');
  assert.strictEqual(controller.isSubmitting, false);
});

test('a deliberate Confirm after the guard time sends exactly one request, even if pressed twice', async () => {
  const { doc, El } = makeDom();
  global.document = doc;
  doc.body.appendChild(new El('relief-emergency-sos-trigger', 'button'));
  let calls = 0;
  const controller = new EmergencySOS.EmergencySOSController({
    triggerId: 'relief-emergency-sos-trigger', endpoint: 'https://example.com/sos', confirmGuardMs: 0,
    fetchFn: async () => { calls++; await new Promise((r) => setTimeout(r, 10)); return { ok: true, json: async () => ({ delivered: true }) }; }
  });
  controller.openConfirmationDialog();
  const confirm = doc.getElementById('relief-sos-confirm-btn');
  const click = () => confirm.listeners.click.forEach((fn) => fn({ type: 'click' }));
  click(); click();
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(calls, 1);
});

test('the default guard is short enough to feel instant to a person (under one second)', () => {
  const src = read('assets/js/emergency-sos.js');
  const m = src.match(/: 600;/);
  assert.ok(m, 'default confirm guard is 600 ms');
});

// ---- floating Emergency SOS button ------------------------------------------------------------------------
const enhancements = require('../assets/js/app-enhancements.js');

function fabDoc() {
  const nodes = [];
  const head = { children: [], appendChild(c) { this.children.push(c); } };
  return {
    head, nodes,
    body: { appendChild(c) { nodes.push(c); } },
    createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }),
    getElementById: (id) => head.children.find((c) => c.id === id) || null,
    querySelector: (sel) => (sel === '.relief-sos-fab' ? nodes.find((n) => n.className === 'relief-sos-fab') || null : null)
  };
}

test('exactly one floating SOS button is added, with no inline layout styles, even if the script runs twice', () => {
  const d = fabDoc();
  const first = enhancements.addEmergencyFab(d, '/pages/hospitals.html');
  const second = enhancements.addEmergencyFab(d, '/pages/hospitals.html');
  assert.ok(first);
  assert.strictEqual(second, null);
  assert.strictEqual(d.nodes.length, 1);
  assert.strictEqual(d.head.children.filter((c) => c.id === enhancements.FAB_STYLE_ID).length, 1);
  assert.strictEqual(first.href, '../pages/ambulances.html');
  assert.strictEqual(first.style, undefined, 'positioning comes from the stylesheet, not inline');
  assert.strictEqual(enhancements.addEmergencyFab(fabDoc(), '/index.html').href, 'pages/ambulances.html');
});

test('the button works without sign-in or location: it is a plain link to the SOS page', () => {
  const fab = enhancements.addEmergencyFab(fabDoc(), '/index.html');
  assert.match(fab.href, /ambulances\.html$/);
  assert.ok(!/login|signup/.test(fab.href));
});

test('floating button CSS: safe areas, 48 px target, visible focus, reserved space, below the SOS dialog', () => {
  const css = enhancements.FAB_CSS;
  assert.match(css, /bottom:max\(16px,env\(safe-area-inset-bottom/);
  assert.match(css, /right:max\(16px,env\(safe-area-inset-right/);
  assert.match(css, /min-height:48px/);
  assert.match(css, /max-width:calc\(100vw - 32px\)/);
  assert.match(css, /:focus-visible\{outline:3px/);
  assert.match(css, /scroll-padding-bottom:88px/);
  assert.match(css, /@media \(max-width:640px\)\{body\{padding-bottom:calc\(72px/);
  const fabZ = Number(css.match(/z-index:(\d+)/)[1]);
  const backdropZ = Number(read('assets/css/emergency-sos.css').match(/\.relief-sos-backdrop\s*\{[^}]*z-index:\s*(\d+)/)[1]);
  assert.ok(fabZ < backdropZ, 'the open SOS dialog and its backdrop cover the button');
});

test('the back-to-top button sits above the SOS button instead of under it, and respects the safe area', () => {
  const main = read('assets/js/main.js');
  assert.match(main, /bottom: calc\(5\.5rem \+ env\(safe-area-inset-bottom/);
  assert.match(main, /right: max\(1\.5rem, env\(safe-area-inset-right/);
  // SOS button: 16 px up + 48 px tall = top edge at 64 px. Back to top starts at 88 px: 24 px clear.
  assert.ok(5.5 * 16 >= 16 + 48 + 8);
});

// ---- offline banner ---------------------------------------------------------------------------------------
test('the offline notice is in the page flow at the top, never fixed over the header or the menu button', () => {
  const main = read('assets/js/main.js');
  const banner = main.slice(main.indexOf('function updateOfflineBanner'), main.indexOf('function initOfflineSupport'));
  assert.ok(!/position:\s*fixed/.test(banner), 'no fixed banner');
  assert.match(banner, /position:relative/);
  assert.match(banner, /insertBefore\(banner, document\.body\.firstChild\)/);
  assert.match(banner, /env\(safe-area-inset-top/);
  assert.match(banner, /role', 'status'/);
  assert.match(banner, /call your local emergency number/);
});

test('updateOfflineBanner adds one banner at the top when offline', () => {
  const { doc } = makeDom();
  const banners = {};
  doc.body.children = [];
  doc.body.firstChild = null;
  doc.body.insertBefore = (el) => { banners[el.id] = el; doc.body.children.unshift(el); };
  doc.getElementById = (id) => banners[id] || null;
  doc.createElement = () => ({ attrs: {}, style: {}, textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, remove() {} });
  global.document = doc;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} }, configurable: true });

  const { updateOfflineBanner } = require('../assets/js/main.js');
  updateOfflineBanner();
  const banner = banners['relief-offline-banner'];
  assert.ok(banner);
  assert.match(banner.textContent, /call your local emergency number/);
  assert.match(banner.style.cssText, /position:relative/);
  assert.strictEqual(banner.attrs.role, 'status');
  updateOfflineBanner();
  assert.strictEqual(doc.body.children.length, 1, 'not added twice');
});

// ---- SOS dialog CSS -----------------------------------------------------------------------------------------
test('SOS dialog CSS: safe areas, dynamic viewport height, sticky actions, reduced motion', () => {
  const css = read('assets/css/emergency-sos.css');
  assert.match(css, /\.relief-sos-dialog-wrapper\s*\{[^}]*env\(safe-area-inset-top/);
  assert.match(css, /max-height:\s*calc\(100dvh - 2\.5rem\)/);
  assert.match(css, /max-height:\s*calc\(100dvh - 1rem\)/);
  assert.match(css, /\.relief-sos-dialog-actions\s*\{[^}]*position:\s*sticky/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation:\s*none/);
});

test('the SOS page keeps the trigger as a real button with tel: and no sign-in requirement', () => {
  const html = read('pages/ambulances.html');
  assert.match(html, /<button type="button" class="relief-sos-trigger-btn" id="relief-emergency-sos-trigger"/);
  assert.match(html, /href="tel:112"/);
  assert.ok(!/data-protected/.test(html));
});

test('every page that loads app-enhancements.js has room for the floating button (viewport meta present)', () => {
  const pages = ['index.html'].concat(fs.readdirSync(path.join(ROOT, 'pages')).filter((f) => f.endsWith('.html')).map((f) => 'pages/' + f));
  let withFab = 0;
  for (const p of pages) {
    const html = read(p);
    if (!/app-enhancements\.js/.test(html)) continue;
    withFab++;
    assert.match(html, /<meta name="viewport" content="width=device-width,\s*initial-scale=1/, p);
  }
  assert.ok(withFab >= 10);
});
