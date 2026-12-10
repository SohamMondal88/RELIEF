/**
 * Tests for the data status labels and legend on facility lists and maps (Issue #110).
 * Run with: node --test tests/facility-status.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../assets/js/facility-utils.js');
const S = require('../assets/js/facility-status.js');
const Schema = require('../assets/js/facility-schema.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NOW = Date.parse('2026-12-10T10:00:00Z');
const OPTS = { now: NOW };

function raw(over) {
  return Object.assign({
    id: 'f1', name: 'Test Hospital', type: 'hospital', district: 'Kolkata', lat: 22.57, lng: 88.36,
    reviewState: 'verified', verifiedBy: 'maintainer-a', source: 'District health office list', lastChecked: '2026-11-20'
  }, over);
}
const norm = (over) => U.normalizeFacility(raw(over));

// ---- the six states ----

test('each state has its own written label', () => {
  const badges = S.ORDER.map((k) => S.META[k].badge);
  assert.deepStrictEqual(badges, ['Verified', 'Not verified', 'Needs re-checking', 'Could not be confirmed', 'Sample data', 'Status unavailable']);
  assert.strictEqual(new Set(badges).size, badges.length);
  assert.strictEqual(new Set(S.ORDER.map((k) => S.META[k].css)).size, S.ORDER.length, 'each state has its own style class');
  S.ORDER.forEach((k) => assert.ok(S.META[k].legend.length > 20, k + ' needs a legend sentence'));
});

test('a record with evidence is verified, an old one needs re-checking, pending is not verified', () => {
  assert.strictEqual(S.statusOf(norm({}), OPTS).key, 'verified');
  assert.strictEqual(S.statusOf(norm({ lastChecked: '2025-01-01' }), OPTS).key, 'stale');
  assert.strictEqual(S.statusOf(norm({ reviewState: 'pending' }), OPTS).key, 'unverified');
  assert.strictEqual(S.statusOf(norm({ reviewState: 'rejected' }), OPTS).key, 'rejected');
  assert.strictEqual(S.statusOf(norm({ reviewState: 'stale' }), OPTS).key, 'stale');
});

test('verified without evidence is shown as not verified, never as verified', () => {
  ['source', 'verifiedBy', 'lastChecked'].forEach((field) => {
    const s = S.statusOf(norm({ [field]: null }), OPTS);
    assert.strictEqual(s.key, 'unverified', field);
    assert.notStrictEqual(s.badge, 'Verified');
  });
  assert.strictEqual(S.statusOf(norm({ lastChecked: '2031-01-01' }), OPTS).key, 'unverified', 'a date in the future is no evidence');
});

// ---- absent values ----

test('a record with no status information at all is "Status unavailable"', () => {
  const bare = U.normalizeFacility({ id: 'x', name: 'No status', type: 'clinic', district: 'Bankura' });
  assert.strictEqual(bare.statusKnown, false);
  const s = S.statusOf(bare, OPTS);
  assert.strictEqual(s.key, 'unavailable');
  assert.strictEqual(s.badge, 'Status unavailable');
  assert.match(s.detail, /no verification information/);
});

test('a garbled status is unavailable, not verified', () => {
  ['bogus', 42, null, {}, [], true, 'verified '].forEach((state) => {
    const s = S.statusOf(U.normalizeFacility({ id: 'x', name: 'N', reviewState: state, source: 'x', lastChecked: '2026-11-20', verifiedBy: 'a' }), OPTS);
    if (state === true || state === 42 || state === null || typeof state === 'object' || state === 'bogus' || state === 'verified ') {
      assert.strictEqual(s.key, 'unavailable', JSON.stringify(state));
    }
  });
  assert.strictEqual(S.statusOf(U.normalizeFacility({ id: 'x', name: 'N', verified: 'yes' }), OPTS).key, 'unavailable', 'verified must be true or false');
});

test('a plain verified:false is known and not verified; verified:true without evidence is not verified', () => {
  assert.strictEqual(S.statusOf(U.normalizeFacility({ name: 'A', verified: false }), OPTS).key, 'unverified');
  assert.strictEqual(S.statusOf(U.normalizeFacility({ name: 'A', verified: true }), OPTS).key, 'unverified');
});

test('records that are not even objects never throw and are never verified', () => {
  [undefined, null, 'text', 5, [], true, () => 1].forEach((bad) => {
    let s;
    assert.doesNotThrow(() => { s = S.statusOf(bad, OPTS); });
    assert.strictEqual(s.key, 'unavailable');
    assert.notStrictEqual(s.badge, 'Verified');
  });
});

test('statusOf works on a raw, un-normalised record too', () => {
  assert.strictEqual(S.statusOf({ name: 'A', reviewState: 'pending' }, OPTS).key, 'unverified');
  assert.strictEqual(S.statusOf({ name: 'A' }, OPTS).key, 'unavailable');
  assert.strictEqual(S.statusOf({ name: 'A', verified: false }, OPTS).key, 'unverified');
});

// ---- sample / demo ----

test('a sample record is always "Sample data", even if it claims to be verified', () => {
  const s = S.statusOf(norm({ sample: true }), OPTS);
  assert.strictEqual(s.key, 'demo');
  assert.strictEqual(s.badge, 'Sample data');
  assert.match(s.detail, /not a real facility/);
  assert.strictEqual(S.statusOf({ name: 'x', demo: true, reviewState: 'verified' }, OPTS).key, 'demo');
  assert.strictEqual(S.statusOf(norm({ sample: 'true' }), OPTS).key, 'verified', 'only the boolean true marks a sample');
});

test('verified-only filter never lets a sample record through', () => {
  const list = [norm({ id: 'real' }), norm({ id: 'fake', sample: true })];
  const out = U.filterFacilities(list, { verifiedOnly: true, now: NOW });
  assert.deepStrictEqual(out.map((f) => f.id), ['real']);
});

test('the data contract accepts sample as a boolean only', () => {
  const base = { id: 'a', name: 'A', type: 'hospital', district: 'Kolkata' };
  assert.strictEqual(Schema.validateFacility(Object.assign({ sample: true }, base)).valid, true);
  assert.strictEqual(Schema.validateFacility(Object.assign({ sample: false }, base)).valid, true);
  assert.strictEqual(Schema.validateFacility(Object.assign({ sample: 'yes' }, base)).valid, false);
  assert.ok(Schema.OPTIONAL_FIELDS.includes('sample'));
  assert.match(read('docs/FACILITY_DATA_CONTRACT.md'), /`sample`/);
});

// ---- list and map agree ----

test('card badge, map popup and marker title use the same words for the same record', () => {
  [norm({}), norm({ reviewState: 'pending' }), norm({ lastChecked: '2025-01-01' }), norm({ reviewState: 'rejected' }),
    norm({ sample: true }), U.normalizeFacility({ id: 'u', name: 'U', district: 'D' })].forEach((f) => {
    const status = S.statusOf(f, OPTS);
    const popup = S.popupHtml(f, status);
    const card = S.badgeHtml(status);
    assert.ok(popup.includes(card), 'popup carries the same badge markup as the card for ' + status.key);
    assert.ok(S.markerTitle(f, status).includes(status.badge));
    assert.match(popup, new RegExp('>' + status.badge + '<'));
  });
});

test('popup and badge escape record text', () => {
  const html = S.popupHtml({ name: '<img src=x onerror=1>', district: '"><b>', sample: true });
  assert.ok(!/<img/.test(html));
  assert.match(html, /&quot;&gt;&lt;b&gt;/);
  assert.match(html, /&lt;img/);
});

test('hospitals.js builds the card, the popup, the marker title and the legend through facility-status.js', () => {
  const src = read('assets/js/hospitals.js');
  assert.match(src, /S\.statusOf\(f, \{ policy: reviewPolicy \}\)/);
  assert.match(src, /S\.badgeHtml\(status\)/);
  assert.match(src, /S\.popupHtml\(f, status\)/);
  assert.match(src, /S\.markerTitle\(f, status\)/);
  assert.match(src, /S\.legendHtml\(list, \{ policy: reviewPolicy \}\)/);
  assert.ok(!/label\.badge|badge-' \+ \(label/.test(src), 'the old separate wording is gone');
  // legend is built from the same list as cards and markers
  const render = src.slice(src.indexOf('function render(list, note)'), src.indexOf('function applyFilters'));
  assert.ok(render.indexOf('renderLegend(list)') < render.indexOf('updateMapMarkers(list)'));
});

// ---- legend ----

test('the legend lists only the states that occur and counts them', () => {
  const list = [norm({}), norm({ id: 'b', reviewState: 'pending' }), norm({ id: 'c', reviewState: 'pending' })];
  const entries = S.legendEntries(list, OPTS);
  assert.deepStrictEqual(entries.map((e) => [e.key, e.count]), [['verified', 1], ['unverified', 2]]);
  const html = S.legendHtml(list, OPTS);
  assert.match(html, /Not verified/);
  assert.match(html, /2 records/);
  assert.match(html, /1 record</);
  assert.ok(!/Sample data|Status unavailable|Needs re-checking|Could not be confirmed/.test(html), 'states with no record are not described');
});

test('legend order is fixed and every state appears when every state occurs', () => {
  const list = [
    U.normalizeFacility({ id: 'u', name: 'U' }), norm({ id: 's', sample: true }), norm({ id: 'r', reviewState: 'rejected' }),
    norm({ id: 'o', lastChecked: '2025-01-01' }), norm({ id: 'p', reviewState: 'pending' }), norm({ id: 'v' })
  ];
  assert.deepStrictEqual(S.legendEntries(list, OPTS).map((e) => e.key), S.ORDER);
});

test('an empty or invalid list gives no legend at all', () => {
  [[], null, undefined, 'x', {}].forEach((l) => assert.strictEqual(S.legendHtml(l, OPTS), ''));
});

test('the legend uses text, not colour alone: every item carries the badge words and a sentence', () => {
  const html = S.legendHtml([norm({}), norm({ id: 'b', sample: true })], OPTS);
  assert.match(html, />Verified</);
  assert.match(html, />Sample data</);
  assert.match(html, /not a real facility/);
  assert.match(html, /<ul class="fs-legend-list">/);
});

test('the legend follows the filtered list, as the map does', () => {
  const all = [norm({ id: 'a' }), norm({ id: 'b', reviewState: 'pending' })];
  const verifiedOnly = U.filterFacilities(all, { verifiedOnly: true, now: NOW });
  assert.deepStrictEqual(S.legendEntries(verifiedOnly, OPTS).map((e) => e.key), ['verified']);
  assert.deepStrictEqual(S.legendEntries(all, OPTS).map((e) => e.key), ['verified', 'unverified']);
});

// ---- the shipped data ----

test('shipped facility records all get an honest label (none is verified without evidence)', () => {
  const data = JSON.parse(read('assets/data/facilities.json'));
  const list = U.normalizeFacilities(data);
  const policy = U.getReviewPolicy(data);
  assert.ok(list.length > 10);
  list.forEach((f) => {
    const s = S.statusOf(f, { now: NOW, policy });
    if (s.key === 'verified') assert.ok(f.source && f.verifiedBy && f.lastChecked, f.id);
    assert.ok(S.ORDER.includes(s.key));
  });
  assert.ok(S.legendHtml(list, { now: NOW, policy }).length > 0);
});

// ---- pages ----

test('hospitals page loads facility-status.js after facility-utils.js and before hospitals.js, and has the legend region', () => {
  const html = read('pages/hospitals.html');
  const a = html.indexOf('facility-utils.js'), b = html.indexOf('facility-status.js'), c = html.indexOf('assets/js/hospitals.js');
  assert.ok(a !== -1 && a < b && b < c);
  assert.match(html, /id="facility-status-legend"[^>]*aria-label="What the data labels mean"[^>]*hidden/);
  assert.match(html, /facility-status\.css/);
});

test('pharmacy and ambulance lists are labelled as sample data in cards, popups and legend', () => {
  ['pharmacies', 'ambulances'].forEach((name) => {
    const src = read('assets/js/' + name + '.js');
    assert.match(src, /Object\.assign\(\{ sample: true \}/, name + ' records are marked sample');
    assert.match(src, /statusBadge\(/);
    assert.match(src, /showLegend\(/);
    assert.match(src, /\.bindPopup\([^)]*statusBadge/);
    const html = read('pages/' + name + '.html');
    assert.ok(html.indexOf('facility-status.js') < html.indexOf('assets/js/' + name + '.js'));
  });
});

test('the service worker saves the new script and stylesheet and the cache version moved on', () => {
  const sw = read('sw.js');
  assert.match(sw, /'assets\/js\/facility-status\.js'/);
  assert.match(sw, /'assets\/css\/facility-status\.css'/);
  assert.doesNotMatch(sw, /CACHE_VERSION = 'v6'/);
});

test('the status wording never claims clinical approval', () => {
  S.ORDER.forEach((k) => assert.ok(!/medically|clinically|doctor/i.test(S.META[k].badge + S.META[k].legend)));
});
