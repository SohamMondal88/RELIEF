/**
 * Facility filters for services, accessibility and opening hours (Issue #48).
 *
 * node --test tests/facility-filters.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../assets/js/facility-utils.js');
const Schema = require('../assets/js/facility-schema.js');
const { text, find } = require('./helpers/fake-dom');
const { openPage, listItems } = require('./helpers/directory-pages');

const ROOT = path.join(__dirname, '..');

// Monday 7 Dec 2026, 09:30 India time (04:00 UTC). The test never depends on the machine's time zone.
const MON_0930_IST = Date.UTC(2026, 11, 7, 4, 0);
const at = (h, m, dayOffset) => Date.UTC(2026, 11, 7 + (dayOffset || 0), h, m) - 330 * 60000; // IST wall clock -> instant

const CHECKED = { reviewState: 'verified', verified: true, verifiedBy: 'Test reviewer', source: 'https://example.org/list', lastChecked: '2026-10-01' };

function fac(id, extra) {
  return U.normalizeFacility(Object.assign({ id, name: 'Facility ' + id, type: 'hospital', district: 'Exampleganj', services: [], lat: 23.2, lng: 87.1 }, extra));
}

// ---- parseHours ----------------------------------------------------------

test('parseHours reads the supported formats', () => {
  assert.strictEqual(U.parseHours('Open 24 hours').alwaysOpen, true);
  assert.strictEqual(U.parseHours('24/7').alwaysOpen, true);
  assert.strictEqual(U.parseHours('24x7').alwaysOpen, true);
  const week = U.parseHours('Mon-Sat 9:00-15:00; Sun closed');
  assert.deepStrictEqual(week.segments[0], { days: [1, 2, 3, 4, 5, 6], start: 540, end: 900, closed: false });
  assert.deepStrictEqual(week.segments[1].days, [0]);
  assert.strictEqual(week.segments[1].closed, true);
  assert.deepStrictEqual(U.parseHours('daily 08:00 to 20:00').segments[0].days, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(U.parseHours('Sat-Mon 10:00-12:00').segments[0].days, [6, 0, 1], 'a range may wrap over the weekend');
  assert.strictEqual(U.parseHours('Mon-Fri 09:00-24:00').segments[0].end, 1440);
});

test('parseHours refuses anything it would have to guess', () => {
  for (const bad of [null, undefined, 42, '', '   ', 'Mon-Fri 9am-5pm', 'Mon-Fri 9-5', 'Call for hours', 'Open on weekdays',
    'Mon-Fri 17:00-09:00', 'Mon-Fri 09:00-09:00', 'Mon-Fri 25:00-26:00', 'Mon-Fri 09:60-10:00', 'Mon-Fri 09:00-24:30',
    'Xyz 09:00-10:00', 'Mon-Fri 09:00-12:00; lunch break', 'Mon-Fri 09:00-12:00 and 14:00-17:00', 'x'.repeat(300)]) {
    assert.strictEqual(U.parseHours(bad), null, String(bad).slice(0, 40));
  }
});

// ---- openStatus ------------------------------------------------------------

test('open and closed are only answered for a verified, readable, listed day', () => {
  const f = fac('1', Object.assign({ hours: 'Mon-Sat 9:00-15:00' }, CHECKED));
  assert.strictEqual(U.openStatus(f, { now: at(9, 0) }).status, 'open');
  assert.strictEqual(U.openStatus(f, { now: at(14, 59) }).status, 'open');
  assert.strictEqual(U.openStatus(f, { now: at(8, 59) }).status, 'closed');
  assert.strictEqual(U.openStatus(f, { now: at(15, 0) }).status, 'closed', 'the end minute is closed');
});

test('a day that is not in the text is unknown, never closed', () => {
  const f = fac('1', Object.assign({ hours: 'Mon-Sat 9:00-15:00' }, CHECKED));
  const sunday = U.openStatus(f, { now: at(10, 0, 6) });
  assert.strictEqual(sunday.status, 'unknown');
  assert.strictEqual(sunday.reason, 'day-not-listed');
  const listedClosed = fac('2', Object.assign({ hours: 'Mon-Sat 9:00-15:00; Sun closed' }, CHECKED));
  assert.strictEqual(U.openStatus(listedClosed, { now: at(10, 0, 6) }).status, 'closed');
});

test('no hours, unreadable hours or an unchecked record are unknown', () => {
  const cases = [
    [fac('a', {}), 'no-hours'],
    [fac('b', Object.assign({ hours: 'Call for hours' }, CHECKED)), 'unreadable-hours'],
    [fac('c', { hours: 'Mon-Sat 9:00-15:00' }), 'hours-not-verified'],
    [fac('d', { hours: 'Mon-Sat 9:00-15:00', reviewState: 'pending' }), 'hours-not-verified'],
    [fac('e', { hours: 'Mon-Sat 9:00-15:00', reviewState: 'verified', verifiedBy: 'x', source: 'y', lastChecked: '2024-01-01' }), 'hours-not-verified'], // stale
    [fac('f', { hours: 'Mon-Sat 9:00-15:00', reviewState: 'verified', verifiedBy: 'x' }), 'hours-not-verified'], // no source or date
    [fac('g', { hours: 'Open 24 hours' }), 'hours-not-verified']
  ];
  for (const [f, reason] of cases) {
    const st = U.openStatus(f, { now: MON_0930_IST });
    assert.strictEqual(st.status, 'unknown', f.id);
    assert.strictEqual(st.reason, reason, f.id);
  }
  assert.strictEqual(U.openStatus(null).status, 'unknown');
});

test('a broken clock gives unknown for timed hours, 24 hours stays open', () => {
  const timed = fac('1', Object.assign({ hours: 'Mon-Sat 9:00-15:00' }, CHECKED));
  assert.strictEqual(U.openStatus(timed, { now: NaN }).status, 'unknown');
  assert.strictEqual(U.openStatus(timed, { now: 'not a date' }).status, 'unknown');
  const always = fac('2', Object.assign({ hours: 'Open 24 hours' }, CHECKED));
  assert.strictEqual(U.openStatus(always, { now: at(3, 0) }).status, 'open');
});

test('the day and time are read in India time, whatever the device zone', () => {
  const f = fac('1', Object.assign({ hours: 'Mon 00:00-06:00' }, CHECKED));
  // Sunday 20:00 UTC is Monday 01:30 in India
  assert.strictEqual(U.openStatus(f, { now: Date.UTC(2026, 11, 6, 20, 0) }).status, 'open');
  // Monday 01:00 UTC is Monday 06:30 in India
  assert.strictEqual(U.openStatus(f, { now: Date.UTC(2026, 11, 7, 1, 0) }).status, 'closed');
});

// ---- combined filters ---------------------------------------------------------

const DATA = [
  fac('1', Object.assign({ services: ['Surgery', 'Emergency Care'], accessibility: ['Wheelchair access', 'Accessible toilet'], hours: 'Mon-Sat 9:00-15:00', district: 'Kolkata' }, CHECKED)),
  fac('2', Object.assign({ services: ['Surgery'], accessibility: ['Wheelchair access'], hours: 'Open 24 hours', district: 'Kolkata' }, CHECKED)),
  fac('3', { services: ['Surgery'], accessibility: ['Wheelchair access'], hours: 'Mon-Sat 9:00-15:00', district: 'Kolkata' }), // not verified
  fac('4', { services: ['Surgery'], district: 'Bankura' }), // nothing recorded
  fac('5', Object.assign({ type: 'clinic', services: ['Maternity'], accessibility: ['Hearing loop'], hours: 'Mon-Sat 15:30-18:00', district: 'Bankura' }, CHECKED))
];
const ids = (list) => list.map((f) => f.id).sort();
const run = (criteria) => ids(U.filterFacilities(DATA, Object.assign({ now: MON_0930_IST }, criteria)));

test('filters combine: every one narrows the result', () => {
  assert.deepStrictEqual(run({}), ['1', '2', '3', '4', '5']);
  assert.deepStrictEqual(run({ service: 'Surgery' }), ['1', '2', '3', '4']);
  assert.deepStrictEqual(run({ service: 'Surgery', accessibility: 'Wheelchair access' }), ['1', '2', '3']);
  assert.deepStrictEqual(run({ service: 'Surgery', accessibility: 'Wheelchair access', district: 'Kolkata' }), ['1', '2', '3']);
  assert.deepStrictEqual(run({ service: 'Surgery', accessibility: 'Wheelchair access', hours: 'open-now' }), ['1', '2']);
  assert.deepStrictEqual(run({ service: 'Surgery', accessibility: 'Wheelchair access', hours: 'open-now', verifiedOnly: true, district: 'Kolkata' }), ['1', '2']);
  assert.deepStrictEqual(run({ accessibility: 'Hearing loop', hours: 'open-now' }), [], 'a facility that is listed but closed now is not open now');
  assert.deepStrictEqual(run({ type: 'clinic', accessibility: 'Hearing loop' }), ['5']);
  assert.deepStrictEqual(run({ search: 'maternity', district: 'Bankura' }), ['5']);
  assert.deepStrictEqual(run({ service: 'Maternity', district: 'Kolkata' }), []);
});

test('accessibility: records without the data are left out only when that filter is on', () => {
  assert.deepStrictEqual(run({ accessibility: 'Accessible toilet' }), ['1']);
  assert.ok(run({}).includes('4'), 'no accessibility data is not a reason to hide a record without the filter');
  assert.ok(!run({ accessibility: 'Wheelchair access' }).includes('4'), 'no data is not "accessible"');
});

test('hours filters: open now, 24 hours and hours listed', () => {
  assert.deepStrictEqual(run({ hours: 'open-now' }), ['1', '2']);
  assert.deepStrictEqual(run({ hours: '24h' }), ['2']);
  assert.deepStrictEqual(run({ hours: 'listed' }), ['1', '2', '3', '5']);
  assert.deepStrictEqual(ids(U.filterFacilities(DATA, { hours: 'open-now', now: at(16, 0) })), ['2', '5'], 'at 16:00 the 24 hour one and the 15:30 opener are open, the 9:00-15:00 one is closed');
});

test('unknown hours are neither open nor closed, and the summary says how many were left out', () => {
  const now = MON_0930_IST;
  const open = U.filterWithSummary(DATA, { hours: 'open-now', now });
  assert.deepStrictEqual(ids(open.items), ['1', '2']);
  // 3 (not verified) and 4 (no hours) are unknown; 5 is verified and closed now, so it is not counted
  assert.strictEqual(open.unknownHours, 2);
  const later = U.filterWithSummary(DATA, { hours: 'open-now', now: at(16, 0) });
  assert.strictEqual(later.unknownHours, 2, 'closed records are still not "unknown"');
  assert.strictEqual(U.filterWithSummary(DATA, { now }).unknownHours, 0, 'nothing is left out without an hours filter');
  assert.strictEqual(U.filterWithSummary(DATA, { hours: 'listed', now }).unknownHours, 0);
  // the other filters apply first: the unknown count is for the facilities that otherwise matched
  assert.strictEqual(U.filterWithSummary(DATA, { hours: 'open-now', district: 'Bankura', now }).unknownHours, 1);
});

test('missing metadata never throws', () => {
  const sparse = [U.normalizeFacility({ name: 'Only a name' }), { name: 'Raw', services: [], hours: 12 }];
  for (const hours of ['open-now', '24h', 'listed']) {
    assert.doesNotThrow(() => U.filterFacilities(sparse, { hours, accessibility: 'x', service: 'y' }));
  }
  assert.deepStrictEqual(U.filterFacilities(sparse, { hours: 'open-now' }), []);
});

test('filter options only offer what the data can back up', () => {
  const none = U.getFilterOptions([fac('a'), fac('b', { services: ['X'] })]);
  assert.deepStrictEqual(none.accessibility, []);
  assert.deepStrictEqual(none.hours, []);
  const unverified = U.getFilterOptions([fac('a', { hours: 'Mon-Sat 9:00-15:00' })]);
  assert.deepStrictEqual(unverified.hours, ['listed'], 'no open-now choice without a checked, readable record');
  const timed = U.getFilterOptions([fac('a', Object.assign({ hours: 'Mon-Sat 9:00-15:00' }, CHECKED))], { now: MON_0930_IST });
  assert.deepStrictEqual(timed.hours, ['open-now', 'listed']);
  const all = U.getFilterOptions(DATA, { now: MON_0930_IST });
  assert.deepStrictEqual(all.hours, ['open-now', '24h', 'listed']);
  assert.deepStrictEqual(all.accessibility, ['Accessible toilet', 'Hearing loop', 'Wheelchair access']);
});

test('the real facility file has no hours or accessibility data yet, so those filters stay hidden', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'facilities.json'), 'utf8'));
  const options = U.getFilterOptions(U.normalizeFacilities(data));
  const hasHours = data.facilities.some((f) => f.hours);
  const hasAccessibility = data.facilities.some((f) => f.accessibility && f.accessibility.length);
  assert.strictEqual(options.accessibility.length > 0, hasAccessibility);
  assert.strictEqual(options.hours.includes('listed'), hasHours);
  assert.ok(!options.hours.includes('open-now'), 'no record is verified, so open now is not offered');
});

test('describeActiveFilters names every filter in use', () => {
  assert.deepStrictEqual(U.describeActiveFilters({}), []);
  const all = U.describeActiveFilters({ search: ' bankura ', type: 'clinic', district: 'Bankura', service: 'Surgery', accessibility: 'Wheelchair access', hours: 'open-now', verifiedOnly: true });
  assert.deepStrictEqual(all.map((a) => a.key), ['search', 'type', 'district', 'service', 'accessibility', 'hours', 'verifiedOnly']);
  assert.deepStrictEqual(all.map((a) => a.label), ['Search: bankura', 'Type: Clinic', 'Area: Bankura', 'Service: Surgery', 'Accessibility: Wheelchair access', 'Hours: Open now', 'Verified only']);
});

// ---- the data contract ------------------------------------------------------------

const base = (extra) => Object.assign({ id: 'x1', name: 'X', type: 'hospital', district: 'D' }, extra);

test('the contract accepts an accessibility list and rejects a bad one, naming the field', () => {
  assert.strictEqual(Schema.validateFacility(base({ accessibility: ['Wheelchair access'] })).valid, true);
  assert.strictEqual(Schema.validateFacility(base({ accessibility: null })).valid, true);
  assert.strictEqual(Schema.validateFacility(base({})).valid, true, 'absent means unknown');
  const bad = [
    { accessibility: 'ramp' },
    { accessibility: [''] },
    { accessibility: [5] },
    { accessibility: ['<b>x</b>'] },
    { accessibility: ['x'.repeat(81)] },
    { accessibility: Array.from({ length: Schema.LIMITS.accessibility + 1 }, (_, i) => 'F' + i) }
  ];
  for (const extra of bad) {
    const result = Schema.validateFacility(base(extra));
    assert.strictEqual(result.valid, false, JSON.stringify(extra).slice(0, 40));
    assert.ok(result.errors.every((e) => e.startsWith('accessibility')), result.errors.join('|'));
  }
});

// ---- the hospitals page ---------------------------------------------------------------

const records = [
  { id: 'f1', name: 'Alpha Hospital', type: 'hospital', district: 'Kolkata', services: ['Surgery'], accessibility: ['Wheelchair access'], hours: 'Mon-Sat 9:00-15:00', lat: 22.5, lng: 88.3, phone: '+91 33 5550 0101' },
  { id: 'f2', name: 'Beta Clinic', type: 'clinic', district: 'Bankura', services: ['Maternity'], hours: 'Open 24 hours', lat: 23.2, lng: 87.1 },
  { id: 'f3', name: 'Gamma Centre', type: 'phc', district: 'Kolkata', services: ['Surgery'], lat: 22.6, lng: 88.4 }
].map((r) => (r.id === 'f1' || r.id === 'f2') ? Object.assign(r, { verified: true, source: 'https://example.org/list', verifiedBy: 'Test reviewer', lastChecked: '2026-10-01' }) : r);

function fixedDate(ms) {
  return class FixedDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(ms); }
    static now() { return ms; }
  };
}

function page(dataRecords, extra) {
  const body = { schemaVersion: 1, facilities: dataRecords };
  return openPage('hospitals', Object.assign({
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve(body) }),
    globals: { Date: fixedDate(MON_0930_IST) }
  }, extra || {}));
}

const change = (el, value) => { el.value = value; el.fire('change'); };
const chips = (p) => find(p.els['#active-filters'], (e) => e.tagName === 'BUTTON' && e.className === 'filter-chip');
const status = (p) => p.els['#directory-status'].textContent;

test('page: with no hours or accessibility data those two filters stay hidden', async () => {
  const p = await page(records.map((r) => ({ id: r.id, name: r.name, type: r.type, district: r.district, services: r.services })));
  assert.strictEqual(p.els['#accessibility-group'].hidden, true);
  assert.strictEqual(p.els['#hours-group'].hidden, true);
  assert.strictEqual(p.els['#active-filters'].hidden, true);
});

test('page: with data the filters appear and only offer real values', async () => {
  const p = await page(records);
  assert.strictEqual(p.els['#accessibility-group'].hidden, false);
  assert.strictEqual(p.els['#hours-group'].hidden, false);
  const values = (sel) => p.els[sel].children.map((o) => o.value);
  assert.deepStrictEqual(values('#accessibility'), ['', 'Wheelchair access']);
  assert.deepStrictEqual(values('#hours-filter'), ['', 'open-now', '24h', 'listed']);
});

test('page: combined filters update the list, the count and the active filter chips', async () => {
  const p = await page(records);
  assert.strictEqual(listItems(p.els['.hospitals-list']).length, 3);
  change(p.els['#services'], 'Surgery');
  assert.strictEqual(listItems(p.els['.hospitals-list']).length, 2);
  change(p.els['#location'], 'Kolkata');
  change(p.els['#accessibility'], 'Wheelchair access');
  assert.strictEqual(listItems(p.els['.hospitals-list']).length, 1);
  assert.match(text(p.els['.hospitals-list']), /Alpha Hospital/);
  assert.strictEqual(status(p), '1 facility found.');
  assert.deepStrictEqual(chips(p).map((c) => c.textContent), ['Area: Kolkata ×', 'Service: Surgery ×', 'Accessibility: Wheelchair access ×']);
  assert.strictEqual(p.els['#active-filters'].hidden, false);
  assert.strictEqual(p.els['#filters-count'].textContent, '(3 active)');
  assert.ok(chips(p).every((c) => /^Remove filter: /.test(c.getAttribute('aria-label'))));
});

test('page: removing one chip keeps the others; Reset all filters clears everything', async () => {
  const p = await page(records);
  change(p.els['#services'], 'Surgery');
  change(p.els['#location'], 'Kolkata');
  chips(p).find((c) => c.getAttribute('data-filter') === 'service').click();
  assert.strictEqual(p.els['#services'].value, '');
  assert.strictEqual(p.els['#location'].value, 'Kolkata');
  assert.strictEqual(chips(p).length, 1);
  assert.strictEqual(listItems(p.els['.hospitals-list']).length, 2);

  change(p.els['#services'], 'Maternity');
  p.els['#verified-only'].checked = true;
  p.els['#verified-only'].fire('change');
  const reset = find(p.els['#active-filters'], (e) => e.textContent === 'Reset all filters')[0];
  assert.ok(reset);
  reset.click();
  assert.strictEqual(p.els['#location'].value, '');
  assert.strictEqual(p.els['#services'].value, '');
  assert.strictEqual(p.els['#verified-only'].checked, false);
  assert.strictEqual(p.els['#active-filters'].hidden, true);
  assert.strictEqual(listItems(p.els['.hospitals-list']).length, 3);
  assert.strictEqual(p.box.document.activeElement, p.els['.search-box input'], 'focus returns to the search box');
});

test('page: open now leaves out unknown hours and says so, without calling them closed', async () => {
  const p = await page(records);
  change(p.els['#hours-filter'], 'open-now');
  const names = listItems(p.els['.hospitals-list']).map((li) => text(li));
  assert.strictEqual(names.length, 2);
  assert.ok(names.some((t) => /Alpha Hospital/.test(t)) && names.some((t) => /Beta Clinic/.test(t)));
  assert.match(status(p), /1 facility was left out because its opening hours are unknown or not checked\. That does not mean it is closed\./);
  assert.doesNotMatch(text(p.els['.hospitals-list']), /Gamma Centre/);
  assert.doesNotMatch(text(p.els['.hospitals-list']), /Closed now/);
  assert.ok(listItems(p.els['.hospitals-list']).every((li) => /Open now \(listed hours, India time\)/.test(li.innerHTML)));
});

test('page: an unchecked record shows its hours text but no open or closed badge', async () => {
  const p = await page(records);
  const gamma = listItems(p.els['.hospitals-list']).find((li) => /Gamma Centre/.test(li.innerHTML));
  assert.doesNotMatch(gamma.innerHTML, /open-badge/);
  const alpha = listItems(p.els['.hospitals-list']).find((li) => /Alpha Hospital/.test(li.innerHTML));
  assert.match(alpha.innerHTML, /Accessibility:<\/strong> Wheelchair access/);
});

test('page: empty results suggest removing the filters in use and offer to clear them', async () => {
  const p = await page(records);
  change(p.els['#location'], 'Bankura');
  change(p.els['#services'], 'Surgery');
  const list = p.els['.hospitals-list'];
  assert.strictEqual(list.children[0].getAttribute('data-directory-state'), 'no-match');
  assert.match(text(list), /No facilities found matching your criteria\. Try removing a filter \(Area: Bankura, Service: Surgery\)/);
  const clear = find(list, (e) => e.tagName === 'BUTTON' && e.textContent === 'Clear all filters')[0];
  assert.ok(clear);
  assert.strictEqual(status(p), 'No facilities found.');
  assert.strictEqual(chips(p).length, 2, 'the chips stay so each filter can be removed');
  clear.click();
  assert.strictEqual(listItems(list).length, 3);
});

test('page: the filter panel folds on a small screen and the controls are marked up for touch', async () => {
  const small = await page(records, { globals: { Date: fixedDate(MON_0930_IST), matchMedia: () => ({ matches: true }) } });
  assert.strictEqual(small.els['#filters-panel'].hasAttribute('open'), false);
  const { makeElement } = require('./helpers/fake-dom');
  const open = makeElement('details');
  open.setAttribute('open', '');
  const wide = await page(records, { layout: { '#filters-panel': open }, globals: { Date: fixedDate(MON_0930_IST), matchMedia: () => ({ matches: false }) } });
  assert.strictEqual(wide.els['#filters-panel'].hasAttribute('open'), true, 'wide screens keep the panel open');
  const html = fs.readFileSync(path.join(ROOT, 'pages', 'hospitals.html'), 'utf8');
  assert.match(html, /<details class="filters-panel" id="filters-panel" open>/);
  assert.match(html, /id="accessibility-group" hidden/);
  assert.match(html, /id="hours-group" hidden/);
  assert.match(html, /id="active-filters" role="group" aria-label="Active filters" hidden/);
  const css = fs.readFileSync(path.join(ROOT, 'assets', 'css', 'directory-ui.css'), 'utf8');
  assert.match(css, /@media \(max-width: 768px\)[\s\S]*min-height: 44px/);
});

test('docs describe the accessibility field and the open now rules', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'FACILITY_DATA_CONTRACT.md'), 'utf8');
  assert.match(doc, /`accessibility`/);
  assert.match(doc, /Open now/);
  assert.match(doc, /Asia\/Kolkata|India Standard Time/);
});
