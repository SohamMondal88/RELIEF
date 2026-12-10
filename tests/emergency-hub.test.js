/**
 * Tests for the disaster-ready emergency resource hub (Issue #46).
 * Run with: node --test tests/emergency-hub.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const EC = require('../assets/js/emergency-contacts.js');
const ED = require('../assets/js/emergency-directory.js');
const EH = require('../assets/js/emergency-hub.js');

const ROOT = path.join(__dirname, '..');
const rawContacts = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'emergency-contacts.json'), 'utf8'));
const rawResources = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'emergency-resources.json'), 'utf8'));
const NOW = new Date('2026-12-10T10:00:00Z');
const LATER = new Date('2027-12-10T10:00:00Z');   // a year on: every dated check is overdue

function build(now, rawR) {
  const c = EC.loadDirectory(rawContacts, now);
  const r = ED.loadResources(rawR || rawResources, now);
  return { c, r, entries: ED.buildEntries(c, r, now) };
}

function res(over) {
  return Object.assign({
    id: 'r' + Math.random().toString(36).slice(2, 8), title: 'Flood guide', summary: 'About floods', origin: 'official', region: 'IN',
    url: 'https://example.org/a', source: { name: 'Example agency', url: 'https://example.org/a' }, lastChecked: '2026-12-01',
    emergencyTypes: ['disaster'], audience: ['everyone'], category: 'emergency'
  }, over);
}

// ---- data ----

test('shipped resources are all categorised with known types and audiences', () => {
  const { r } = build(NOW);
  assert.deepStrictEqual(r.rejected, []);
  r.resources.forEach((x) => {
    assert.ok(x.emergencyTypes.length > 0, x.id + ' needs an emergency type');
    assert.ok(x.audience.length > 0, x.id + ' needs an audience');
    assert.ok(['emergency', 'general'].includes(x.category), x.id + ' needs a category');
  });
  assert.ok(r.resources.some((x) => x.emergencyTypes.includes('disaster')), 'the hub has at least one disaster resource');
});

test('unknown types, audiences and categories are rejected, missing ones are allowed', () => {
  assert.strictEqual(ED.validateResource(res({ emergencyTypes: ['alien-invasion'] }), NOW).valid, false);
  assert.strictEqual(ED.validateResource(res({ audience: 'everyone' }), NOW).valid, false);
  assert.strictEqual(ED.validateResource(res({ audience: [5] }), NOW).valid, false);
  assert.strictEqual(ED.validateResource(res({ category: 'wellness' }), NOW).valid, false);
  assert.strictEqual(ED.validateResource(res({ emergencyTypes: undefined, audience: undefined, category: undefined }), NOW).valid, true);
});

// ---- empty / unavailable states ----

test('loadResources tells empty apart from unavailable', () => {
  assert.strictEqual(ED.loadResources({ resources: [] }, NOW).state, 'empty');
  assert.strictEqual(ED.loadResources({ resources: [{}] }, NOW).state, 'unavailable');
  [null, undefined, 'x', {}, { resources: 'x' }].forEach((b) => assert.strictEqual(ED.loadResources(b, NOW).state, 'unavailable'));
  assert.strictEqual(ED.loadResources({ resources: [res()] }, NOW).state, 'ok');
});

test('empty state is its own message and does not claim anything is reviewed', () => {
  const v = EH.renderHub({ resourcesState: 'empty', entries: [], results: [] });
  assert.match(v.html, /No resources have been published yet/);
  assert.match(v.html, /call your local emergency number/);
  assert.ok(!/Reviewed|href="tel:/.test(v.html));
});

test('unavailable state is its own message and keeps the emergency advice', () => {
  const v = EH.renderHub({ resourcesState: 'unavailable', entries: [], results: [] });
  assert.match(v.html, /could not be loaded/);
  assert.match(v.html, /call your local emergency number/);
  assert.match(v.summary, /could not be loaded/);
});

test('no match is a third message that says how to widen the search', () => {
  const { entries } = build(NOW);
  const v = EH.renderHub({ resourcesState: 'ok', entries, results: [], groupBy: 'type' });
  assert.match(v.html, /No resource matches these filters/);
  assert.match(v.html, /Only show resources that need review/);
});

// ---- stale and unreviewed flags ----

test('a year later every dated resource is flagged "Review overdue"', () => {
  const { entries } = build(LATER);
  const dated = entries.filter((e) => e.kind === 'resource' && e.checked);
  assert.ok(dated.length >= 3);
  dated.forEach((e) => assert.strictEqual(e.status, 'stale', e.id));
  const html = ED.renderEntry(dated[0], { labels: EH.HUB_LABELS, dateWord: 'reviewed' });
  assert.match(html, /Review overdue/);
  assert.match(html, /Last reviewed 10 Dec 2026/);
  assert.match(html, /data-status="stale"/);
});

test('resources without a date are "Not reviewed", never "Reviewed"', () => {
  const { entries } = build(NOW);
  const relief = entries.find((e) => e.id === 'resource:relief-first-aid');
  const html = ED.renderEntry(relief, { labels: EH.HUB_LABELS, dateWord: 'reviewed' });
  assert.match(html, /Not reviewed/);
  assert.match(html, /No review date/);
  assert.ok(!/>Reviewed</.test(html));
});

test('malformed, future and missing dates all count as not reviewed', () => {
  const r = ED.loadResources({ resources: [res({ id: 'a', lastChecked: null }), res({ id: 'b', lastChecked: undefined })] }, NOW);
  const entries = ED.buildEntries(null, r, NOW);
  entries.forEach((e) => assert.strictEqual(e.status, 'unverified'));
  const bad = ED.loadResources({ resources: [res({ id: 'c', lastChecked: 'soon' }), res({ id: 'd', lastChecked: '2031-01-01' })] }, NOW);
  assert.strictEqual(bad.state, 'unavailable', 'bad dates are rejected rather than displayed');
  assert.strictEqual(bad.rejected.length, 2);
});

test('banner counts overdue and unreviewed and says all is well only when it is', () => {
  const now = build(NOW).entries;
  const sNow = EH.attentionSummary(now);
  assert.strictEqual(sNow.total, rawResources.resources.length);
  assert.ok(sNow.notReviewed >= 3, 'RELIEF pages are not reviewed');
  assert.strictEqual(sNow.needsAttention, sNow.overdue + sNow.notReviewed);
  assert.match(EH.renderBanner(sNow), /need attention/);
  const later = EH.attentionSummary(build(LATER).entries);
  assert.strictEqual(later.reviewed, 0);
  assert.strictEqual(later.needsAttention, later.total);
  const clean = ED.buildEntries(null, ED.loadResources({ resources: [res({ id: 'x' })] }, NOW), NOW);
  const bannerOk = EH.renderBanner(EH.attentionSummary(clean));
  assert.match(bannerOk, /eh-banner-ok/);
  assert.strictEqual(EH.renderBanner(EH.attentionSummary([])), '');
});

test('attention-only filter shows overdue and not-reviewed only', () => {
  const { entries } = build(NOW);
  const only = EH.filterResources(entries, '', { region: '', attentionOnly: true });
  assert.ok(only.length > 0);
  only.forEach((e) => assert.notStrictEqual(e.status, 'verified'));
  assert.ok(only.length < EH.filterResources(entries, '', { region: '' }).length);
});

// ---- grouping ----

test('groups by emergency type in a fixed order, multi-type entries appear in each group, empty groups are left out', () => {
  const { entries } = build(NOW);
  const resources = entries.filter((e) => e.kind === 'resource');
  const groups = EH.groupEntries(resources, 'type');
  assert.deepStrictEqual(groups.map((g) => g.key), ['any', 'medical', 'disaster']);
  const amb = 'resource:relief-ambulances-sos';
  assert.ok(groups.find((g) => g.key === 'any').items.some((e) => e.id === amb));
  assert.ok(groups.find((g) => g.key === 'medical').items.some((e) => e.id === amb));
  const byAud = EH.groupEntries(resources, 'audience');
  assert.ok(byAud.some((g) => g.key === 'travellers' && g.items.some((e) => e.id === 'resource:eu-112-page')));
  assert.ok(!byAud.some((g) => g.key === 'health-workers'), 'empty groups are not shown');
});

test('entries without type or audience go to "Not categorised" instead of disappearing', () => {
  const r = ED.loadResources({ resources: [res({ id: 'n', emergencyTypes: undefined, audience: undefined, category: undefined })] }, NOW);
  const entries = ED.buildEntries(null, r, NOW);
  const g = EH.groupEntries(entries, 'type');
  assert.deepStrictEqual(g.map((x) => x.key), [EH.UNCATEGORISED]);
  assert.strictEqual(g[0].label, 'Not categorised');
  const v = EH.renderHub({ resourcesState: 'ok', entries, results: entries, groupBy: 'type' });
  assert.match(v.html, /do not say whether they are emergency guidance/);
});

test('emergency guidance and general content are in separate sections with a warning on the general one', () => {
  const { entries } = build(NOW);
  const v = EH.renderHub({ resourcesState: 'ok', entries, results: entries.filter((e) => e.kind === 'resource'), groupBy: 'type' });
  const emergencyAt = v.html.indexOf('eh-emergency-title');
  const generalAt = v.html.indexOf('eh-general-title');
  assert.ok(emergencyAt !== -1 && generalAt > emergencyAt);
  assert.match(v.html, /not for emergencies/);
  assert.match(v.html, /This is not emergency guidance/);
  const generalPart = v.html.slice(generalAt);
  assert.match(generalPart, /resource:relief-hospitals|relief-hospitals/);
  assert.ok(!/relief-hospitals/.test(v.html.slice(emergencyAt, generalAt)), 'hospital finder is not under emergency guidance');
});

// ---- route to emergency services ----

test('route box shows tel links from sourced numbers and never promises dispatch', () => {
  const { c } = build(NOW);
  const html = EH.renderRoute(c, 'IN', NOW);
  assert.match(html, /href="tel:112"/);
  assert.match(html, /Source:/);
  assert.ok(!/dispatch|we will send|help is on the way/i.test(html));
});

test('route box for no region or unavailable numbers is the manual fallback with no numbers', () => {
  const { c } = build(NOW);
  const none = EH.renderRoute(c, '', NOW);
  assert.match(none, /No contact list for this region/);
  assert.ok(!/href="tel:/.test(none));
  const down = EH.renderRoute({ ok: false }, 'IN', NOW);
  assert.match(down, /could not be loaded/);
  assert.ok(!/href="tel:/.test(down));
  assert.doesNotThrow(() => EH.renderRoute(null, 'IN', NOW));
});

// ---- search ----

test('hub search finds disaster resources and respects the region', () => {
  const { entries } = build(NOW);
  const flood = EH.filterResources(entries, 'flood', { region: 'IN' });
  assert.deepStrictEqual(flood.map((e) => e.id), ['resource:in-ndma-portal']);
  assert.strictEqual(EH.filterResources(entries, 'flood', { region: 'UK' }).length, 0);
  assert.ok(EH.filterResources(entries, 'flood', { region: '' }).length >= 1);
  assert.ok(EH.filterResources(entries, '', { region: 'UK' }).every((e) => e.kind === 'resource'));
  assert.deepStrictEqual(EH.filterResources(null, 'x', {}), []);
});

// ---- page wiring ----

function fakeDoc() {
  const mk = (id, extra) => Object.assign({ id, innerHTML: '', textContent: '', value: '', checked: false, disabled: false, handlers: {}, addEventListener(t, f) { this.handlers[t] = f; } }, extra);
  const ids = ['emergency-hub-root', 'emergency-hub-query', 'emergency-hub-region', 'emergency-hub-groupby', 'emergency-hub-attention', 'emergency-hub-route', 'emergency-hub-results', 'emergency-hub-live'];
  const els = {};
  ids.forEach((id) => { els[id] = mk(id); });
  els['emergency-hub-groupby'].value = 'type';
  els['emergency-hub-region'].value = 'IN';   // a real <select> takes the option marked selected
  return { els, getElementById: (id) => els[id] || null };
}
const okFetch = (url) => Promise.resolve({ ok: true, json: () => Promise.resolve(/contacts/.test(url) ? rawContacts : rawResources) });

test('init renders route, banner and groups, then reacts to the controls', async () => {
  const doc = fakeDoc();
  await EH.init(doc, okFetch, NOW);
  const e = doc.els;
  assert.match(e['emergency-hub-route'].innerHTML, /href="tel:112"/);
  assert.match(e['emergency-hub-results'].innerHTML, /need attention/);
  assert.match(e['emergency-hub-region'].innerHTML, /<option value="IN" selected>India<\/option>/);
  e['emergency-hub-region'].value = 'UK';
  e['emergency-hub-region'].handlers.change();
  assert.match(e['emergency-hub-route'].innerHTML, /href="tel:999"/);
  assert.match(e['emergency-hub-results'].innerHTML, /uk-when-to-call-999/);
  e['emergency-hub-attention'].checked = true;
  e['emergency-hub-attention'].handlers.change();
  assert.ok(!/uk-when-to-call-999/.test(e['emergency-hub-results'].innerHTML), 'a freshly reviewed resource is hidden by the attention filter');
  e['emergency-hub-region'].value = 'IN';
  e['emergency-hub-attention'].checked = false;
  e['emergency-hub-groupby'].value = 'audience';
  e['emergency-hub-groupby'].handlers.change();
  assert.match(e['emergency-hub-results'].innerHTML, /Everyone/);
  e['emergency-hub-query'].value = 'zzzz';
  e['emergency-hub-query'].handlers.input();
  assert.match(e['emergency-hub-results'].innerHTML, /No resource matches/);
});

test('init shows the stale flags a year later', async () => {
  const doc = fakeDoc();
  await EH.init(doc, okFetch, LATER);
  assert.match(doc.els['emergency-hub-results'].innerHTML, /Review overdue/);
  assert.match(doc.els['emergency-hub-route'].innerHTML, /Needs review/);
});

test('init with unavailable data shows the unavailable state; numbers fallback still appears', async () => {
  const doc = fakeDoc();
  await EH.init(doc, () => Promise.reject(new Error('offline')), NOW);
  assert.match(doc.els['emergency-hub-results'].innerHTML, /could not be loaded/);
  assert.match(doc.els['emergency-hub-route'].innerHTML, /could not be loaded/);
  assert.strictEqual(doc.els['emergency-hub-region'].disabled, true);
});

test('init with an empty resource file shows the empty state while numbers still load', async () => {
  const doc = fakeDoc();
  await EH.init(doc, (url) => Promise.resolve({ ok: true, json: () => Promise.resolve(/contacts/.test(url) ? rawContacts : { resources: [] }) }), NOW);
  assert.match(doc.els['emergency-hub-results'].innerHTML, /No resources have been published yet/);
  assert.match(doc.els['emergency-hub-route'].innerHTML, /href="tel:112"/);
});

test('init without the container does nothing', async () => {
  assert.strictEqual(await EH.init({ getElementById: () => null }, okFetch, NOW), null);
});

// ---- page and docs ----

test('the hub page loads the scripts in dependency order and has labelled controls and a no-JS fallback', () => {
  const html = fs.readFileSync(path.join(ROOT, 'pages', 'emergency-hub.html'), 'utf8');
  const a = html.indexOf('emergency-contacts.js'), b = html.indexOf('emergency-directory.js'), c = html.indexOf('emergency-hub.js');
  assert.ok(a !== -1 && a < b && b < c);
  ['emergency-hub-query', 'emergency-hub-region', 'emergency-hub-groupby', 'emergency-hub-attention'].forEach((id) => {
    assert.match(html, new RegExp('<label for="' + id + '"'));
  });
  assert.match(html, /RELIEF is not an emergency service/);
  assert.match(html, /<noscript>[\s\S]*tel:112/);
  assert.match(html, /name="viewport"/);
});

test('ownership and review cadence are documented', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'EMERGENCY_RESOURCE_HUB.md'), 'utf8');
  assert.match(doc, /Ownership and review cadence/);
  assert.match(doc, /180 days/);
  assert.match(doc, /Review overdue/);
});
