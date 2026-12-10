/**
 * Safe, deterministic sorting and filtering for the provider directories (Issue #86).
 *
 * node --test tests/directory-sort.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SORT = require('../assets/js/directory-sort.js');
const { text, find, makeElement, makeDocument } = require('./helpers/fake-dom');
const { openPage, listItems } = require('./helpers/directory-pages');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const KOLKATA = { lat: 22.5726, lng: 88.3639 };

const BAD_NUMBERS = [NaN, Infinity, -Infinity, 1e308, null, undefined, '', ' ', 'abc', '22.5', true, false, [], {}, () => 1, 1e308, -1e308];

const rec = (id, name, extra) => Object.assign({ id, name }, extra || {});
const names = (result) => result.items.map((i) => i.name);

// ---- positions ---------------------------------------------------------------------

test('validPoint and toOrigin accept only real positions', () => {
  assert.ok(SORT.validPoint(22.5, 88.3));
  assert.deepStrictEqual(SORT.toOrigin({ lat: 22.5, lng: 88.3 }), { lat: 22.5, lng: 88.3 });
  assert.deepStrictEqual(SORT.toOrigin([22.5, 88.3]), { lat: 22.5, lng: 88.3 });
  for (const bad of [null, undefined, 5, 'x', {}, [], [1], { lat: 0, lng: 0 }, { lat: '22', lng: '88' }, { lat: NaN, lng: 1 }, [91, 0]]) {
    assert.strictEqual(SORT.toOrigin(bad), null, JSON.stringify(bad));
  }
  for (const bad of BAD_NUMBERS) {
    assert.strictEqual(SORT.validPoint(bad, 10), false);
    assert.strictEqual(SORT.validPoint(10, bad), false);
  }
});

test('distanceKm is null without a valid origin or a valid position, and never throws', () => {
  const near = rec(1, 'N', { lat: 22.6, lng: 88.4 });
  assert.ok(SORT.distanceKm(KOLKATA, near) > 0 && SORT.distanceKm(KOLKATA, near) < 30);
  assert.ok(Math.abs(SORT.distanceKm({ lat: 22.5726, lng: 88.3639 }, rec(2, 'Delhi', { lat: 28.6139, lng: 77.209 })) - 1300) < 40);
  for (const bad of BAD_NUMBERS) {
    assert.strictEqual(SORT.distanceKm(KOLKATA, rec(3, 'B', { lat: bad, lng: 88 })), null);
    assert.strictEqual(SORT.distanceKm(KOLKATA, rec(3, 'B', { lat: 22, lng: bad })), null);
    assert.strictEqual(SORT.distanceKm({ lat: bad, lng: 88 }, near), null);
  }
  assert.strictEqual(SORT.distanceKm(KOLKATA, null), null);
  assert.strictEqual(SORT.distanceKm(null, near), null);
  assert.strictEqual(SORT.distanceKm(KOLKATA, rec(4, 'Null island', { lat: 0, lng: 0 })), null);
});

// ---- sorting -----------------------------------------------------------------------

test('name sort ignores case, is stable for equal names and never changes the input', () => {
  const input = [rec('b', 'beta'), rec('a2', 'Alpha'), rec('a1', 'alpha'), rec('c', 'Charlie')];
  const copy = JSON.stringify(input);
  const out = SORT.sort(input, { by: 'name' });
  assert.deepStrictEqual(out.items.map((i) => i.id), ['a2', 'a1', 'b', 'c'], 'equal ignoring case: the capital letter first, so the order never depends on input order');
  assert.strictEqual(JSON.stringify(input), copy, 'the input list is left alone');
  assert.notStrictEqual(out.items[0], input[2], 'items are copies');
  assert.strictEqual(out.by, 'name');
  assert.strictEqual(out.fallback, false);
});

test('the same records give the same order whatever order they arrive in', () => {
  const base = [rec('1', 'Same'), rec('2', 'Same'), rec('3', 'Alpha'), rec('4', 'same'), rec('5', ''), rec('6', 'Zed', { lat: 22.7, lng: 88.4 }), rec('7', 'Zed', { lat: 22.6, lng: 88.5 })];
  const want = SORT.sort(base, { by: 'distance', origin: KOLKATA }).items.map((i) => i.id);
  const orders = [[0, 1, 2, 3, 4, 5, 6], [6, 5, 4, 3, 2, 1, 0], [3, 0, 6, 1, 5, 2, 4], [2, 4, 6, 0, 5, 3, 1]];
  for (const order of orders) {
    const shuffled = order.map((i) => base[i]);
    assert.deepStrictEqual(SORT.sort(shuffled, { by: 'distance', origin: KOLKATA }).items.map((i) => i.id), want, order.join(','));
  }
  const byName = SORT.sort(base, { by: 'name' }).items.map((i) => i.id);
  assert.deepStrictEqual(SORT.sort(base.slice().reverse(), { by: 'name' }).items.map((i) => i.id), byName);
});

test('records with a missing or odd name sort without throwing', () => {
  const odd = [rec(1, undefined), rec(2, null), rec(3, 42), rec(4, 'Real'), null, undefined, 'str'].map((x) => x);
  assert.doesNotThrow(() => SORT.sort(odd, { by: 'name' }));
  assert.doesNotThrow(() => SORT.sort(odd, { by: 'distance', origin: KOLKATA }));
  assert.deepStrictEqual(SORT.sort(null, { by: 'name' }).items, []);
  assert.deepStrictEqual(SORT.sort(undefined).items, []);
});

test('distance sort: nearest first, records without a valid position last in name order', () => {
  const list = [
    rec('far', 'Far', { lat: 28.6, lng: 77.2 }),
    rec('nan', 'Zeta bad', { lat: NaN, lng: 88 }),
    rec('near', 'Near', { lat: 22.6, lng: 88.4 }),
    rec('none', 'Alpha none'),
    rec('str', 'Beta string', { lat: '22.5', lng: '88.3' }),
    rec('zero', 'Island', { lat: 0, lng: 0 }),
    rec('mid', 'Mid', { lat: 24.0, lng: 88.0 })
  ];
  const out = SORT.sort(list, { by: 'distance', origin: KOLKATA });
  assert.deepStrictEqual(out.items.map((i) => i.id), ['near', 'mid', 'far', 'none', 'str', 'zero', 'nan']);
  assert.strictEqual(out.by, 'distance');
  assert.strictEqual(out.withoutDistance, 4);
  assert.ok(out.items.slice(0, 3).every((i) => typeof i.distanceKm === 'number' && i.distanceKm >= 0));
  assert.ok(out.items.slice(3).every((i) => i.distanceKm === null), 'no distance is ever made up for them');
  assert.ok(out.items[0].distanceKm < out.items[1].distanceKm && out.items[1].distanceKm < out.items[2].distanceKm);
});

test('distance sort falls back to A to Z, and says why', () => {
  const list = [rec(1, 'Beta', { lat: 22.6, lng: 88.4 }), rec(2, 'Alpha', { lat: 23, lng: 88 })];
  for (const origin of [null, undefined, {}, { lat: NaN, lng: 1 }, 'here']) {
    const out = SORT.sort(list, { by: 'distance', origin });
    assert.strictEqual(out.fallback, true);
    assert.strictEqual(out.reason, 'no-origin');
    assert.deepStrictEqual(names(out), ['Alpha', 'Beta']);
    assert.ok(out.items.every((i) => i.distanceKm === null));
  }
  const noPositions = SORT.sort([rec(1, 'B'), rec(2, 'A', { lat: 'x', lng: 1 })], { by: 'distance', origin: KOLKATA });
  assert.strictEqual(noPositions.reason, 'no-positions');
  assert.deepStrictEqual(names(noPositions), ['A', 'B']);
  assert.match(SORT.describe(noPositions, {}, 'doctors'), /None of these doctors has a usable position/);
  assert.match(SORT.describe(SORT.sort(list, { by: 'distance' }), {}, 'x'), /needs your location, so the list is sorted A to Z/);
});

test('a sort that does not exist falls back to A to Z', () => {
  const out = SORT.sort([rec(1, 'B'), rec(2, 'A')], { by: 'rating' });
  assert.strictEqual(out.fallback, true);
  assert.strictEqual(out.reason, 'unknown-sort');
  assert.deepStrictEqual(names(out), ['A', 'B']);
  assert.match(SORT.describe(out), /not available, so the list is sorted A to Z/);
});

test('opening hours sort puts records that supplied hours first, and nothing is read into the text', () => {
  const list = [
    rec(1, 'Zulu', { hours: 'Mon-Sat 9:00-15:00' }),
    rec(2, 'Alpha', { hours: null }),
    rec(3, 'Bravo', { hours: '   ' }),
    rec(4, 'Yankee', { hours: { monFri: '9-5', sat: '', sun: '' } }),
    rec(5, 'Charlie', { hours: { monFri: '', sat: '' } }),
    rec(6, 'Delta', { hours: 42 }),
    rec(7, 'Xray', { hours: 'Call for hours' })
  ];
  const out = SORT.sort(list, { by: 'hours' });
  assert.deepStrictEqual(names(out), ['Xray', 'Yankee', 'Zulu', 'Alpha', 'Bravo', 'Charlie', 'Delta']);
  assert.strictEqual(out.flagged, 3);
  assert.strictEqual(out.by, 'hours');
  assert.match(SORT.describe(out, { hours: 'facilities that list opening hours' }, 'facilities'), /^Sorted with facilities that list opening hours first \(3 of 7\), then A to Z\.$/);
});

test('a custom flag sort works and a throwing flag counts as "no"', () => {
  const list = [rec(1, 'B', { services: ['Home Delivery'] }), rec(2, 'A'), rec(3, 'C', { services: ['Home Delivery'] })];
  const out = SORT.sort(list, { by: 'delivery', flags: { delivery: (p) => p.services.includes('Home Delivery') } });
  assert.deepStrictEqual(names(out), ['B', 'C', 'A']);
  const safe = SORT.sort(list, { by: 'delivery', flags: { delivery: (p) => p.services.includes('x') } }); // p.services is missing on one record
  assert.deepStrictEqual(names(safe), ['A', 'B', 'C']);
  assert.strictEqual(safe.flagged, 0);
});

test('describe says nothing for the default order and never mentions ratings or availability', () => {
  assert.strictEqual(SORT.describe(SORT.sort([rec(1, 'A')], { by: 'name' })), '');
  const distance = SORT.describe(SORT.sort([rec(1, 'A', { lat: 22.6, lng: 88.4 }), rec(2, 'B')], { by: 'distance', origin: KOLKATA }), {}, 'pharmacies');
  assert.match(distance, /Sorted by distance from your saved location\. 1 result has no usable position and is listed last, A to Z\./);
  assert.doesNotMatch(distance, /rating|available|open now/i);
});

// ---- what is offered ---------------------------------------------------------------

const CHOICES = [
  { value: 'name', label: 'Name (A to Z)' },
  { value: 'distance', label: 'Distance' },
  { value: 'hours', label: 'Opening hours listed first' }
];

test('only sorts the data can back up are offered', () => {
  const values = (items) => SORT.availableSorts(items, CHOICES).map((c) => c.value);
  assert.deepStrictEqual(values([]), ['name']);
  assert.deepStrictEqual(values([rec(1, 'A')]), ['name']);
  assert.deepStrictEqual(values([rec(1, 'A', { lat: NaN, lng: 1 })]), ['name'], 'an invalid position is not a position');
  assert.deepStrictEqual(values([rec(1, 'A', { lat: 22.5, lng: 88.3 })]), ['name', 'distance']);
  assert.deepStrictEqual(values([rec(1, 'A', { hours: 'x' })]), ['name', 'hours']);
  assert.deepStrictEqual(values([rec(1, 'A', { hours: 'x', lat: 22.5, lng: 88.3 })]), ['name', 'distance', 'hours']);
  assert.deepStrictEqual(values(null), ['name']);
});

test('syncSelect removes dead choices, adds live ones and keeps the selection', () => {
  const doc = makeDocument({});
  global.document = doc;
  try {
    const select = makeElement('select');
    ['name', 'distance', 'rating'].forEach((v) => { const o = makeElement('option'); o.value = v; o.textContent = v; select.appendChild(o); });
    select.value = 'distance';
    const offered = SORT.syncSelect(select, [rec(1, 'A', { hours: 'x' })], CHOICES);
    assert.deepStrictEqual(offered, ['name', 'hours']);
    assert.deepStrictEqual(select.children.map((o) => o.value), ['name', 'hours'], 'distance and the unknown rating choice are gone');
    assert.strictEqual(select.value, 'name', 'a removed selection falls back to the default');
    select.value = 'hours';
    SORT.syncSelect(select, [rec(1, 'A', { hours: 'x', lat: 22.5, lng: 88.3 })], CHOICES);
    assert.deepStrictEqual(select.children.map((o) => o.value), ['name', 'hours', 'distance']);
    assert.strictEqual(select.value, 'hours');
    assert.strictEqual(SORT.syncSelect(null, [], CHOICES).length, 0);
  } finally { delete global.document; }
});

test('activeFilterLabels lists only the filters in use', () => {
  assert.deepStrictEqual(SORT.activeFilterLabels([]), []);
  assert.deepStrictEqual(SORT.activeFilterLabels([
    { label: 'Search', value: '  ' },
    { label: 'Type', value: 'chain', text: 'Chain Pharmacy' },
    { label: 'Service', value: 'x' },
    { label: 'Verified', value: false },
    null
  ]), ['Type: Chain Pharmacy', 'Service: x']);
});

test('formatDistance shows nothing for a missing or broken distance', () => {
  assert.strictEqual(SORT.formatDistance(null), '');
  assert.strictEqual(SORT.formatDistance(NaN), '');
  assert.strictEqual(SORT.formatDistance(-3), '');
  assert.strictEqual(SORT.formatDistance(4.26), '4.3 km away');
  assert.strictEqual(SORT.formatDistance(120.4), '120 km away');
});

// ---- the pages -----------------------------------------------------------------------

const status = (p, sel) => p.els[sel || '#directory-status'].textContent;
const nameOrder = (p, listSel, nameRe) => listItems(p.els[listSel]).map((li) => (nameRe.exec(li.innerHTML) || [])[1]);
const locationGlobal = (loc) => ({ ReliefLocation: { loadLocation: () => loc } });

test('pharmacies: sort choices are name, distance and delivery. There is no rating', async () => {
  const p = await openPage('pharmacies');
  assert.deepStrictEqual(p.els['.sort-options select'].children.map((o) => o.value), ['name', 'distance', 'delivery'], 'the sample pharmacies have positions and delivery');
  const html = read('pages/pharmacies.html');
  assert.doesNotMatch(html, /value="rating"|Rating/);
  assert.match(html, /value="name"[^>]*>Name \(A to Z\)/);
  assert.doesNotMatch(read('assets/js/pharmacies.js'), /rating:|\.rating\b|=== 'rating'/);
});

test('pharmacies: default order is A to Z and carries no distance or rating text', async () => {
  const p = await openPage('pharmacies');
  const order = nameOrder(p, '.pharmacies-list', /pharmacy-name">([^<]+)</);
  assert.deepStrictEqual(order, order.slice().sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  const all = text(p.els['.pharmacies-list']);
  assert.doesNotMatch(all, /miles away|rating|★|reviews/i);
  assert.doesNotMatch(status(p), /Sorted/, 'the default order needs no comment');
});

test('pharmacies: distance sort uses valid positions only and lists the rest last, with a status line', async () => {
  const base = { type: 'Independent', location: '1 Road', services: ['Vaccines'], hours: { monFri: '9-5', sat: '9-5', sun: 'Closed' }, image: 'x.jpg', phone: '+91 33 5550 0001' };
  const records = [
    Object.assign({ id: 1, name: 'Far', lat: 28.6, lng: 77.2 }, base),
    Object.assign({ id: 2, name: 'Broken', lat: 'x', lng: 77.2 }, base),
    Object.assign({ id: 3, name: 'Near', lat: 22.6, lng: 88.4 }, base),
    Object.assign({ id: 4, name: 'Missing' }, base)
  ];
  const p = await openPage('pharmacies', { sources: { pharmacies: () => records }, globals: locationGlobal(KOLKATA) });
  p.els['.sort-options select'].value = 'distance';
  p.els['.sort-options select'].fire('change');
  assert.deepStrictEqual(nameOrder(p, '.pharmacies-list', /pharmacy-name">([^<]+)</), ['Near', 'Far', 'Broken', 'Missing']);
  assert.match(status(p), /Sorted by distance from your saved location\. 2 results have no usable position and are listed last, A to Z\./);
  const items = listItems(p.els['.pharmacies-list']);
  assert.match(items[0].innerHTML, /pharmacy-distance">\d+(\.\d)? km away \(from your saved location\)/);
  assert.doesNotMatch(items[2].innerHTML, /pharmacy-distance/, 'no distance for a record without a valid position');
  assert.doesNotMatch(items[3].innerHTML, /pharmacy-distance/);
});

test('pharmacies: distance sort without a saved location says so and sorts A to Z', async () => {
  const p = await openPage('pharmacies');
  p.els['.sort-options select'].value = 'distance';
  p.els['.sort-options select'].fire('change');
  assert.match(status(p), /Distance sorting needs your location, so the list is sorted A to Z/);
  assert.doesNotMatch(text(p.els['.pharmacies-list']), /km away/);
});

test('pharmacies: the type filter finds each type (it used to match only "Independent")', async () => {
  const wanted = { '24-hour': ['24-Hour Drug Mart'], chain: ['City Pharmacy', 'QuickCare Pharmacy'], independent: ['Greenleaf Pharmacy', 'Southside Drugs'], hospital: ['General Hospital Pharmacy'] };
  for (const [value, expected] of Object.entries(wanted)) {
    const p = await openPage('pharmacies');
    p.els['#pharmacy-type'].value = value;
    p.els['.btn-filter'].fire('click');
    assert.deepStrictEqual(nameOrder(p, '.pharmacies-list', /pharmacy-name">([^<]+)</).sort(), expected.slice().sort(), value);
  }
});

test('pharmacies: filter state is announced, and an empty result names the filters and can be cleared', async () => {
  const p = await openPage('pharmacies');
  p.els['#services'].value = 'vaccines';
  p.els['.btn-filter'].fire('click');
  assert.match(status(p), /pharmacies found\. Filters: Service: vaccines\./);
  p.els['#location'].value = 'suburb';
  p.els['.btn-filter'].fire('click');
  const list = p.els['.pharmacies-list'];
  assert.strictEqual(list.children[0].getAttribute('data-directory-state'), 'no-match');
  assert.match(text(list), /Try removing a filter \(Location: suburb, Service: vaccines\)/);
  assert.strictEqual(status(p), 'No pharmacies found.');
  find(list, (e) => e.tagName === 'BUTTON' && e.textContent === 'Clear all filters')[0].click();
  assert.ok(listItems(list).length >= 4);
  assert.strictEqual(p.els['#location'].value, '');
});

test('doctors: no rating, no reviews, no availability claim, and no sort or filter for them', async () => {
  const p = await openPage('doctors');
  const all = text(p.els['.doctors-list']);
  assert.doesNotMatch(all, /rating|reviews|Available today|Available tomorrow|Available this week|miles away|\bstars?\b/i);
  assert.match(all, /Availability not listed\. Ask the clinic\./);
  const html = read('pages/doctors.html');
  assert.doesNotMatch(html, /id="availability"|value="rating"|value="availability"|Rating/);
  const js = read('assets/js/doctors.js');
  assert.doesNotMatch(js, /\.rating|\.reviews|\.availability\b|fa-star/);
});

test('doctors: the specialty choices come from the data and each one finds its doctors', async () => {
  const p = await openPage('doctors');
  const options = p.els['#specialty'].children.map((o) => o.value);
  assert.strictEqual(options[0], '');
  assert.ok(options.includes('General Practitioner'), 'the old "gp" value matched nobody');
  assert.ok(!options.includes('Dentist'), 'no choice without a doctor behind it');
  for (const specialty of options.slice(1)) {
    p.els['#specialty'].value = specialty;
    p.els['#specialty'].fire('change');
    const items = listItems(p.els['.doctors-list']);
    assert.ok(items.length >= 1, specialty);
    assert.ok(items.every((li) => li.innerHTML.includes('doctor-specialty">' + specialty)), specialty);
  }
});

test('doctors: distance is offered only when a doctor has a valid position, and invalid ones go last', async () => {
  const none = await openPage('doctors');
  assert.deepStrictEqual(none.els['.sort-options select'].children.map((o) => o.value), ['name'], 'the sample doctors have no positions, so only A to Z is offered');
  const doctors = [
    { id: 1, name: 'Dr Far', specialty: 'GP', location: 'Delhi', lat: 28.6, lng: 77.2, image: 'a.jpg', bio: '' },
    { id: 2, name: 'Dr Bad', specialty: 'GP', location: 'Nowhere', lat: Infinity, lng: 77.2, image: 'a.jpg', bio: '' },
    { id: 3, name: 'Dr Near', specialty: 'GP', location: 'Kolkata', lat: 22.6, lng: 88.4, image: 'a.jpg', bio: '' }
  ];
  const p = await openPage('doctors', { sources: { doctors: () => doctors }, globals: locationGlobal(KOLKATA) });
  assert.deepStrictEqual(p.els['.sort-options select'].children.map((o) => o.value), ['name', 'distance']);
  p.els['.sort-options select'].value = 'distance';
  p.els['.sort-options select'].fire('change');
  assert.deepStrictEqual(nameOrder(p, '.doctors-list', /doctor-name">([^<]+)</), ['Dr Near', 'Dr Far', 'Dr Bad']);
  assert.match(status(p), /1 result has no usable position and is listed last/);
});

test('doctors: empty results name the filters and offer to clear them', async () => {
  const p = await openPage('doctors');
  p.els['.search-box input'].value = 'zzzz';
  p.els['.search-box input'].fire('input');
  const list = p.els['.doctors-list'];
  assert.strictEqual(list.children[0].getAttribute('data-directory-state'), 'no-match');
  assert.match(text(list), /Try removing a filter \(Search: zzzz\)/);
  find(list, (e) => e.tagName === 'BUTTON' && e.textContent === 'Clear all filters')[0].click();
  assert.strictEqual(p.els['.search-box input'].value, '');
  assert.ok(listItems(list).length >= 4);
});

test('ambulances: A to Z by default, distance only from a valid location and positions, never invented', async () => {
  const base = { type: 'Emergency', location: '1 Road', responseTime: 'unknown', phone: '+91 33 5550 0001' };
  const records = [
    Object.assign({ id: 1, name: 'Zeta', lat: 28.6, lng: 77.2 }, base),
    Object.assign({ id: 2, name: 'Alpha', lat: 'abc', lng: 77.2 }, base),
    Object.assign({ id: 3, name: 'Mid', lat: 22.6, lng: 88.4 }, base)
  ];
  const p = await openPage('ambulances', { sources: { ambulances: () => records }, globals: locationGlobal(KOLKATA) });
  assert.deepStrictEqual(nameOrder(p, '.ambulance-list', /<h4>([^<]+)</), ['Alpha', 'Mid', 'Zeta']);
  p.els['#ambulance-sort'].value = 'distance';
  p.els['#ambulance-sort'].fire('change');
  assert.deepStrictEqual(nameOrder(p, '.ambulance-list', /<h4>([^<]+)</), ['Mid', 'Zeta', 'Alpha']);
  assert.match(status(p), /1 result has no usable position/);
  const alpha = listItems(p.els['.ambulance-list']).find((li) => /Alpha/.test(li.innerHTML));
  assert.doesNotMatch(alpha.innerHTML, /km away/);
  assert.doesNotMatch(text(p.els['.ambulance-list']), /miles away/);
});

test('hospitals: a distance sort with positions missing lists them last and says so; the default status is unchanged', async () => {
  const records = [
    { id: 'a', name: 'Far Hospital', type: 'hospital', district: 'Delhi', lat: 28.6, lng: 77.2 },
    { id: 'b', name: 'No Position', type: 'hospital', district: 'Somewhere' },
    { id: 'c', name: 'Near Hospital', type: 'hospital', district: 'Kolkata', lat: 22.6, lng: 88.4 }
  ];
  const storage = { data: { userLocation: JSON.stringify(KOLKATA) }, getItem(k) { return this.data[k] || null; }, setItem(k, v) { this.data[k] = v; }, removeItem() {} };
  const p = await openPage('hospitals', {
    storage,
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: records }) })
  });
  assert.strictEqual(status(p), '3 facilities found.');
  p.els['.sort-options select'].value = 'distance';
  p.els['.sort-options select'].fire('change');
  assert.deepStrictEqual(nameOrder(p, '.hospitals-list', /hospital-name">([^<]+)</), ['Near Hospital', 'Far Hospital', 'No Position']);
  assert.match(status(p), /3 facilities found\. Sorted by distance from your saved location\. 1 result has no usable position and is listed last, A to Z\./);
  const last = listItems(p.els['.hospitals-list'])[2];
  assert.doesNotMatch(last.innerHTML, /km away/);
});

test('hospitals: the hours sort is offered only when a facility lists hours, and puts those first', async () => {
  const without = await openPage('hospitals', {
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: [{ id: 'a', name: 'A', type: 'hospital', district: 'D' }] }) })
  });
  assert.ok(!without.els['.sort-options select'].children.some((o) => o.value === 'hours'));
  const records = [
    { id: 'a', name: 'Alpha', type: 'hospital', district: 'D', hours: null },
    { id: 'b', name: 'Beta', type: 'hospital', district: 'D', hours: 'Mon-Fri 9:00-17:00' }
  ];
  const p = await openPage('hospitals', {
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: records }) })
  });
  const select = p.els['.sort-options select'];
  assert.ok(select.children.some((o) => o.value === 'hours' && o.textContent === 'Opening hours listed first'));
  select.value = 'hours';
  select.fire('change');
  assert.deepStrictEqual(nameOrder(p, '.hospitals-list', /hospital-name">([^<]+)</), ['Beta', 'Alpha']);
  assert.match(status(p), /Sorted with facilities that list opening hours first \(1 of 2\), then A to Z\./);
});

test('pages load the sort helper, and the service worker keeps it', () => {
  for (const [file, own] of [['pages/hospitals.html', 'hospitals'], ['pages/doctors.html', 'doctors'], ['pages/pharmacies.html', 'pharmacies'], ['pages/ambulances.html', 'ambulances']]) {
    const html = read(file);
    const at = html.indexOf('assets/js/directory-sort.js');
    assert.ok(at !== -1 && at < html.indexOf('assets/js/' + own + '.js'), file);
  }
  assert.match(read('sw.js'), /assets\/js\/directory-sort\.js/);
});

test('no directory page offers a rating or availability sort or filter', () => {
  for (const file of ['pages/hospitals.html', 'pages/doctors.html', 'pages/pharmacies.html', 'pages/ambulances.html']) {
    const html = read(file);
    assert.doesNotMatch(html, /value="rating"|value="availability"|id="availability"/, file);
  }
});
