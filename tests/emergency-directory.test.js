/**
 * Tests for the searchable emergency-resource directory (Issue #105).
 * Run with: node --test tests/emergency-directory.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const EC = require('../assets/js/emergency-contacts.js');
const ED = require('../assets/js/emergency-directory.js');

const ROOT = path.join(__dirname, '..');
const rawContacts = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'emergency-contacts.json'), 'utf8'));
const rawResources = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'emergency-resources.json'), 'utf8'));
const NOW = new Date('2026-12-10T10:00:00Z');

function entries(now) {
  return ED.buildEntries(EC.loadDirectory(rawContacts, now || NOW), ED.loadResources(rawResources, now || NOW), now || NOW);
}

function resource(over) {
  return Object.assign({
    id: 'r1', title: 'Test page', summary: 'About tests', origin: 'official', region: 'IN',
    url: 'https://example.org/a', source: { name: 'Example', url: 'https://example.org/a' }, lastChecked: '2026-12-01'
  }, over);
}

// ---- shipped data ----

test('shipped resources all validate and official ones have https sources', () => {
  const r = ED.loadResources(rawResources, NOW);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.rejected, []);
  assert.strictEqual(r.resources.length, rawResources.resources.length);
  r.resources.filter((x) => x.origin === 'official').forEach((x) => assert.ok(EC.isHttpsUrl(x.source.url), x.id));
});

test('shipped resources never claim a check without a note, and RELIEF pages are never shown as checked', () => {
  rawResources.resources.forEach((r) => {
    if (r.lastChecked) assert.ok(r.checkNote && r.checkNote.length > 10, r.id);
    if (r.origin === 'relief') assert.strictEqual(r.lastChecked, null, r.id + ' is not an external source and has no independent check');
  });
});

test('every internal link points at a page that exists', () => {
  rawResources.resources.filter((r) => r.origin === 'relief').forEach((r) => {
    const file = r.url.split('#')[0];
    assert.ok(fs.existsSync(path.join(ROOT, 'pages', file)), r.id + ' -> ' + file);
    const hash = r.url.split('#')[1];
    if (hash) assert.match(fs.readFileSync(path.join(ROOT, 'pages', file), 'utf8'), new RegExp('id="' + hash + '"'));
  });
});

// ---- resource validation ----

test('validateResource rejects missing sources, unsafe urls and bad dates', () => {
  assert.strictEqual(ED.validateResource(resource(), NOW).valid, true);
  const bad = [
    { title: '' }, { summary: undefined }, { region: '' }, { origin: 'unknown' },
    { url: 'http://example.org' }, { url: 'javascript:alert(1)' }, { url: '//example.org/x' },
    { source: undefined }, { source: { name: '', url: 'https://example.org' } },
    { source: { name: 'x', url: 'ftp://example.org' } },
    { lastChecked: 'last week' }, { lastChecked: '2030-01-01' },
    { origin: 'relief', url: 'https://example.org' }, { origin: 'relief', url: '../secret.html' }, { origin: 'relief', url: 'javascript:alert(1).html' }
  ];
  bad.forEach((o) => assert.strictEqual(ED.validateResource(resource(o), NOW).valid, false, JSON.stringify(o)));
  [null, undefined, 4, 'x', []].forEach((b) => assert.strictEqual(ED.validateResource(b, NOW).valid, false));
  assert.strictEqual(ED.validateResource(resource({ lastChecked: null }), NOW).valid, true);
});

test('loadResources keeps good records and reports rejected ones; unusable data is not ok', () => {
  const r = ED.loadResources({ resources: [resource(), resource({ id: 'bad', url: 'x' }), resource()] }, NOW);
  assert.deepStrictEqual(r.resources.map((x) => x.id), ['r1']);
  assert.deepStrictEqual(r.rejected.map((x) => x.id), ['bad', 'r1']);
  [null, undefined, {}, { resources: 'x' }, { resources: [] }, { resources: [{}] }].forEach((b) => assert.strictEqual(ED.loadResources(b, NOW).ok, false));
});

// ---- search ----

test('empty and whitespace queries list everything', () => {
  const all = entries();
  assert.strictEqual(ED.search(all, '').length, all.length);
  assert.strictEqual(ED.search(all, '   ').length, all.length);
  assert.strictEqual(ED.search(all, null).length, all.length);
  assert.strictEqual(ED.search(all, undefined, undefined).length, all.length);
});

test('search matches title, number, summary, source and keywords, ignoring case and accents', () => {
  const all = entries();
  assert.ok(ED.search(all, 'AMBULANCE').length >= 2);
  const by112 = ED.search(all, '112');
  assert.ok(by112.some((e) => e.id === 'number:in-112'));
  assert.ok(by112.some((e) => e.id === 'number:eu-112'));
  assert.ok(ED.search(all, 'first aid').some((e) => e.id === 'resource:relief-first-aid'));
  assert.ok(ED.search(all, 'nhs').some((e) => e.id === 'resource:uk-when-to-call-999'));
  assert.ok(ED.search(all, 'cpr').some((e) => e.id === 'resource:relief-first-aid'), 'keywords are searched');
  assert.ok(ED.search(all, 'ámbulance').length >= 2, 'accents are folded');
});

test('all words must match and title matches rank first', () => {
  const all = entries();
  assert.strictEqual(ED.search(all, 'ambulance zebra').length, 0);
  const r = ED.search(all, 'ambulance');
  const firstTitleHit = r.findIndex((e) => /ambulance/i.test(e.title));
  const firstOnlyOther = r.findIndex((e) => !/ambulance/i.test(e.title));
  assert.ok(firstTitleHit === 0);
  if (firstOnlyOther !== -1) assert.ok(firstTitleHit < firstOnlyOther);
});

test('region filter keeps that region plus entries that apply everywhere', () => {
  const all = entries();
  const uk = ED.search(all, '', { region: 'uk' });
  assert.ok(uk.every((e) => e.region === 'UK' || e.region === 'ALL'));
  assert.ok(uk.some((e) => e.id === 'number:uk-999'));
  assert.ok(!uk.some((e) => e.id === 'number:in-112'));
  assert.ok(ED.search(all, '', { region: 'GB' }).some((e) => e.id === 'number:uk-999'), 'GB alias');
  const kinds = ED.search(all, '', { kind: 'number' });
  assert.ok(kinds.length > 0 && kinds.every((e) => e.kind === 'number'));
});

test('odd queries do not throw and cannot match by accident', () => {
  const all = entries();
  ['<script>', '.*', '(', '\\', '%', '😀', 'a'.repeat(5000), 123, {}, []].forEach((q) => {
    assert.doesNotThrow(() => ED.search(all, q), String(q).slice(0, 10));
  });
  assert.strictEqual(ED.search(all, '.*').length, all.length, 'punctuation only is ignored, not treated as a pattern');
  assert.strictEqual(ED.search(all, '<script>').length, 0);
  assert.strictEqual(ED.search(null, 'x').length, 0);
  assert.strictEqual(ED.search(undefined, 'x').length, 0);
  assert.ok(ED.tokens('a'.repeat(5000))[0].length <= ED.MAX_QUERY_LENGTH);
});

// ---- entries and rendering ----

test('numbers keep their verification state, resources without a date are "Not checked"', () => {
  const all = entries();
  const byId = (id) => all.find((e) => e.id === id);
  assert.strictEqual(byId('number:in-112').status, 'verified');
  assert.strictEqual(byId('number:in-108').status, 'unverified');
  assert.strictEqual(byId('resource:relief-first-aid').status, 'unverified');
  const html = ED.renderEntry(byId('resource:relief-first-aid'));
  assert.match(html, /Not checked/);
  assert.match(html, /No check date/);
  assert.ok(!/Last checked/.test(html));
  assert.match(html, /Open this RELIEF page/);
  const num = ED.renderEntry(byId('number:in-108'));
  assert.match(num, /Not verified/);
  assert.match(num, /href="tel:108"/);
});

test('old checks show as needing re-check', () => {
  const later = new Date('2027-12-10T00:00:00Z');
  const all = entries(later);
  const e = all.find((x) => x.id === 'resource:in-erss-portal');
  assert.strictEqual(e.status, 'stale');
  const html = ED.renderEntry(e);
  assert.match(html, /Needs re-check/);
  assert.match(html, /Last checked 10 Dec 2026/);
});

test('official links are external with rel noopener, source is shown, tel only on numbers', () => {
  const all = entries();
  const page = ED.renderEntry(all.find((e) => e.id === 'resource:uk-when-to-call-999'));
  assert.match(page, /rel="noopener noreferrer"/);
  assert.match(page, /Source: <a href="https:\/\/www\.nhs\.uk/);
  assert.ok(!/href="tel:/.test(page));
  all.filter((e) => e.kind === 'resource').forEach((e) => assert.strictEqual(e.telHref, null));
  all.filter((e) => e.kind === 'number').forEach((e) => assert.match(e.telHref, /^tel:\+?\d{3,15}$/));
});

test('record text is escaped in results', () => {
  const r = ED.loadResources({ resources: [resource({ title: '<img src=x onerror=1>', summary: '"><b>x</b>' })] }, NOW);
  const html = ED.renderEntry(ED.buildEntries(null, r, NOW)[0]);
  assert.ok(!/<img/.test(html) && !/<b>/.test(html));
});

// ---- empty and unavailable states ----

test('no match shows an empty state that still points to the emergency number', () => {
  const all = entries();
  const view = ED.renderResults({ entries: all, results: ED.search(all, 'zzzz'), contactsOk: true, resourcesOk: true });
  assert.match(view.html, /No matching resource/);
  assert.match(view.html, /call your local emergency number/);
  assert.ok(!/href="tel:/.test(view.html), 'empty state must not invent a call link');
  assert.match(view.summary, /No matching/);
});

test('nothing loaded shows the unavailable state', () => {
  const view = ED.renderResults({ entries: ED.buildEntries({ ok: false }, { ok: false }, NOW), results: [] });
  assert.match(view.html, /could not be loaded/);
  assert.deepStrictEqual(ED.buildEntries(null, undefined, NOW), []);
});

test('one data file missing still shows the other with a note', () => {
  const resourcesOnly = ED.buildEntries({ ok: false }, ED.loadResources(rawResources, NOW), NOW);
  assert.ok(resourcesOnly.length > 0 && resourcesOnly.every((e) => e.kind === 'resource'));
  const v1 = ED.renderResults({ entries: resourcesOnly, results: resourcesOnly, contactsOk: false, resourcesOk: true });
  assert.match(v1.html, /phone number list could not be loaded/);
  const contactsOnly = ED.buildEntries(EC.loadDirectory(rawContacts, NOW), { ok: false }, NOW);
  const v2 = ED.renderResults({ entries: contactsOnly, results: contactsOnly, contactsOk: true, resourcesOk: false });
  assert.match(v2.html, /link resources could not be loaded/);
});

// ---- page wiring ----

function fakeDoc(queryValue) {
  const mk = (id, extra) => Object.assign({ id, innerHTML: '', textContent: '', value: '', handlers: {}, addEventListener(t, f) { this.handlers[t] = f; } }, extra);
  const els = {};
  ['emergency-directory-root', 'emergency-directory-query', 'emergency-directory-region', 'emergency-directory-kind', 'emergency-directory-results', 'emergency-directory-live']
    .forEach((id) => { els[id] = mk(id); });
  els['emergency-directory-query'].value = queryValue || '';
  return { els, getElementById: (id) => els[id] || null };
}

const okFetch = (url) => {
  const data = /contacts/.test(url) ? rawContacts : rawResources;
  return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
};

test('init lists everything, then filters while typing, with no location or login needed', async () => {
  const doc = fakeDoc();
  const state = await ED.init(doc, okFetch, NOW);
  assert.ok(state.entries.length >= 9);
  assert.match(doc.els['emergency-directory-results'].innerHTML, /data-entry-id="number:in-112"/);
  assert.match(doc.els['emergency-directory-region'].innerHTML, /All regions/);
  doc.els['emergency-directory-query'].value = 'nhs';
  doc.els['emergency-directory-query'].handlers.input();
  assert.match(doc.els['emergency-directory-results'].innerHTML, /uk-when-to-call-999/);
  assert.ok(!/in-112/.test(doc.els['emergency-directory-results'].innerHTML));
  assert.match(doc.els['emergency-directory-live'].textContent, /2 resources shown/);
  doc.els['emergency-directory-query'].value = 'qqqq';
  doc.els['emergency-directory-query'].handlers.input();
  assert.match(doc.els['emergency-directory-results'].innerHTML, /No matching resource/);
});

test('init with both files unavailable shows the unavailable state', async () => {
  const doc = fakeDoc();
  await ED.init(doc, () => Promise.reject(new Error('offline')), NOW);
  assert.match(doc.els['emergency-directory-results'].innerHTML, /could not be loaded/);
  await ED.init(doc, () => Promise.resolve({ ok: false }), NOW);
  assert.match(doc.els['emergency-directory-results'].innerHTML, /could not be loaded/);
  await ED.init(doc, undefined, NOW);
  assert.match(doc.els['emergency-directory-results'].innerHTML, /could not be loaded/);
});

test('init without the container does nothing', async () => {
  assert.strictEqual(await ED.init({ getElementById: () => null }, okFetch, NOW), null);
});

// ---- the page ----

test('the directory page loads scripts in order, labels every control and links to a 112 fallback without JS', () => {
  const html = fs.readFileSync(path.join(ROOT, 'pages', 'emergency-directory.html'), 'utf8');
  assert.ok(html.indexOf('emergency-contacts.js') < html.indexOf('emergency-directory.js'));
  ['emergency-directory-query', 'emergency-directory-region', 'emergency-directory-kind'].forEach((id) => {
    assert.match(html, new RegExp('<label for="' + id + '"'));
  });
  assert.match(html, /<noscript>[\s\S]*tel:112/);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.ok(!/geolocation|navigator\.|login|sign in to/i.test(fs.readFileSync(path.join(ROOT, 'assets', 'js', 'emergency-directory.js'), 'utf8').replace(/sign-in|signing in/gi, '')),
    'the directory script uses no location and no login');
});

test('the ambulances page links to the directory', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'pages', 'ambulances.html'), 'utf8'), /href="emergency-directory\.html"/);
});
