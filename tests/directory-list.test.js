/**
 * Every map result is also in an accessible list (Issue #80).
 *
 * node --test tests/directory-list.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const DL = require('../assets/js/directory-list.js');
const { makeElement, makeDocument, text, html, find, flush } = require('./helpers/fake-dom');
const { openPage, listItems } = require('./helpers/directory-pages');
const { fakeLeaflet } = require('./helpers/fake-leaflet');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function withDocument(fn) {
  const doc = makeDocument({});
  global.document = doc;
  try { return fn(doc); } finally { delete global.document; }
}

test('validPoint accepts real positions and rejects everything else', () => {
  assert.ok(DL.validPoint(22.57, 88.36));
  assert.ok(DL.validPoint(-90, 180));
  for (const [lat, lng] of [[0, 0], [NaN, 1], [1, Infinity], ['22', '88'], [null, null], [undefined, 3], [91, 0], [0, 181], [{}, []], [true, false]]) {
    assert.strictEqual(DL.validPoint(lat, lng), false, JSON.stringify([lat, lng]));
  }
});

test('directionsUrl needs a valid position', () => {
  assert.strictEqual(DL.directionsUrl(22.5, 88.3), 'https://www.google.com/maps/dir/?api=1&destination=22.5,88.3');
  assert.strictEqual(DL.directionsUrl(NaN, 88.3), null);
  assert.strictEqual(DL.directionsUrl(0, 0), null);
});

test('telHref keeps digits and a leading plus, and refuses text that is not a number', () => {
  assert.strictEqual(DL.telHref('+91 33 2241 4239'), 'tel:+913322414239');
  assert.strictEqual(DL.telHref('(033) 5550-0202'), 'tel:03355500202');
  for (const bad of [null, undefined, '', 'call us', '12', '1234567890123456789']) assert.strictEqual(DL.telHref(bad), null, String(bad));
});

test('describeItem reads name, address and a usable position, and flags a result with none', () => {
  const full = DL.describeItem({ id: 7, name: ' Sample ', address: ' 1 Road ', district: 'D', phone: '+91 33 5550 0201', lat: 23.2, lng: 87.1 });
  assert.deepStrictEqual([full.id, full.name, full.address, full.onMap, full.telHref], ['7', 'Sample', '1 Road', true, 'tel:+913355500201']);
  const area = DL.describeItem({ id: 1, name: 'N', district: 'Area', lat: null, lng: null });
  assert.strictEqual(area.address, 'Area', 'falls back to the area');
  assert.strictEqual(area.onMap, false);
  assert.strictEqual(area.directionsUrl, null);
  const bad = DL.describeItem({ id: 2, name: 'B', lat: 'x', lng: 5 });
  assert.strictEqual(bad.onMap, false);
  assert.strictEqual(DL.describeItem(null).onMap, false);
});

test('every action carries the result name, so a list of links is not "Call, Call, Call"', () => {
  const model = DL.describeItem({ id: 'a1', name: 'Sample "District" Hospital', phone: '+91 33 5550 0201', lat: 23.2, lng: 87.1 });
  const actions = DL.actionsHtml(model, { mapActive: true });
  assert.match(actions, /<a class="btn-call" href="tel:\+913355500201" aria-label="Call Sample &quot;District&quot; Hospital">/);
  assert.match(actions, /aria-label="Directions to Sample &quot;District&quot; Hospital \(opens your maps app in a new tab\)"/);
  assert.match(actions, /<button type="button" class="btn-show-on-map" data-id="a1" aria-label="Show Sample &quot;District&quot; Hospital on the map">/);
});

test('actions only appear when they can work', () => {
  const noPoint = DL.describeItem({ id: 1, name: 'No point', phone: '+91 33 5550 0201' });
  const a = DL.actionsHtml(noPoint, { mapActive: true });
  assert.match(a, /btn-call/);
  assert.doesNotMatch(a, /btn-directions|btn-show-on-map/, 'no directions or map button without a position');
  const noMap = DL.describeItem({ id: 2, name: 'Point', lat: 23.2, lng: 87.1 });
  const b = DL.actionsHtml(noMap, { mapActive: false });
  assert.match(b, /btn-directions/);
  assert.doesNotMatch(b, /btn-show-on-map|btn-call/, 'no map button when the map is not there, no call link without a number');
});

test('actions are native links and buttons, so the keyboard works without extra code', () => {
  const model = DL.describeItem({ id: 1, name: 'X', phone: '+91 33 5550 0201', lat: 23.2, lng: 87.1 });
  const actions = DL.actionsHtml(model, { mapActive: true });
  assert.doesNotMatch(actions, /onclick|tabindex|role="button"|<div|<span/);
  assert.strictEqual((actions.match(/<button type="button"/g) || []).length, 2);
});

test('popup text and a not-on-map note are escaped / explained', () => {
  const popup = DL.popupHtml(DL.describeItem({ id: 1, name: '<img src=x onerror=alert(1)>', address: 'A & B', phone: '<b>1</b>' }));
  assert.doesNotMatch(popup, /<img|<b>1/);
  assert.match(popup, /&lt;img/);
  assert.match(DL.noMapNote(DL.describeItem({ id: 1, name: 'x' })), /Not shown on the map/);
  assert.strictEqual(DL.noMapNote(DL.describeItem({ id: 1, name: 'x', lat: 1, lng: 2 })), '');
});

test('markerOptions names the marker and keeps it keyboard reachable', () => {
  const o = DL.markerOptions('Sample Clinic');
  assert.strictEqual(o.title, 'Sample Clinic');
  assert.match(o.alt, /Sample Clinic/);
  assert.strictEqual(o.keyboard, true);
});

test('renderList draws a labelled <ul> with one <li> per result and replaces older content', () => {
  withDocument(() => {
    const container = makeElement('div');
    container.innerHTML = 'old';
    const out = DL.renderList(container, [{ id: 1 }, { id: 2 }, { id: 3 }], { label: '3 facilities found', itemClass: 'hospital-card', renderItem: (i) => '<h4>Item ' + i.id + '</h4>' });
    assert.strictEqual(container.children.length, 1);
    assert.strictEqual(out.list.tagName, 'UL');
    assert.strictEqual(out.list.getAttribute('aria-label'), '3 facilities found');
    assert.strictEqual(out.items.length, 3);
    assert.ok(out.items.every((li) => li.tagName === 'LI' && li.className === 'hospital-card'));
    assert.strictEqual(out.items[1].getAttribute('data-id'), '2');
    assert.strictEqual(out.items[2].innerHTML, '<h4>Item 3</h4>');
    assert.strictEqual(container.innerHTML, '');
  });
});

function mapSetup() {
  const parent = makeElement('div');
  const mapEl = makeElement('div');
  parent.appendChild(mapEl);
  const list = makeElement('div');
  const doc = makeDocument({});
  global.document = doc;
  list.ownerDocument = doc;
  return { parent, mapEl, list, doc, done: () => { delete global.document; } };
}

test('the map becomes a labelled region that says the list has the same results', () => {
  const s = mapSetup();
  try {
    DL.mapAccess(s.mapEl, { label: 'Map of facilities', listElement: s.list, listId: 'res' });
    assert.strictEqual(s.mapEl.getAttribute('role'), 'region');
    assert.strictEqual(s.mapEl.getAttribute('aria-label'), 'Map of facilities');
    assert.strictEqual(s.mapEl.getAttribute('aria-describedby'), 'map-note');
    const note = s.parent.children[1];
    assert.strictEqual(note.id, 'map-note');
    assert.match(note.textContent, /same results as the list/);
    assert.strictEqual(s.parent.children.indexOf(s.mapEl), 2, 'skip link and note come before the map');
  } finally { s.done(); }
});

test('"Skip the map" moves focus to the list', () => {
  const s = mapSetup();
  try {
    const access = DL.mapAccess(s.mapEl, { listElement: s.list, listId: 'res' });
    assert.strictEqual(access.skipLink.href, '#res');
    const event = access.skipLink.fire('click');
    assert.strictEqual(event.defaultPrevented, true);
    assert.strictEqual(s.doc.activeElement, s.list);
    assert.strictEqual(s.list.getAttribute('tabindex'), '-1');
  } finally { s.done(); }
});

test('when tiles fail the note says so once and points to the list', () => {
  const s = mapSetup();
  try {
    const access = DL.mapAccess(s.mapEl, { listElement: s.list });
    const { L, log } = fakeLeaflet();
    DL.watchTiles(L.tileLayer(), access);
    assert.strictEqual(log.tileHandlers.tileerror.length, 1);
    log.tileHandlers.tileerror[0]();
    const first = access.note.textContent;
    assert.match(first, /tiles could not be loaded/);
    assert.match(first, /list of results has every name, address and phone number/);
    assert.strictEqual(access.note.getAttribute('role'), 'status');
    log.tileHandlers.tileerror[0]();
    assert.strictEqual(access.note.textContent, first, 'repeated tile errors do not rewrite the note');
    assert.strictEqual(s.mapEl.hidden, false, 'the map stays; it is only flagged');
  } finally { s.done(); }
});

test('watchTiles ignores a tile layer without events and an unavailable map hides itself', () => {
  const s = mapSetup();
  try {
    const access = DL.mapAccess(s.mapEl, { listElement: s.list });
    assert.doesNotThrow(() => DL.watchTiles({ addTo() {} }, access));
    assert.doesNotThrow(() => DL.watchTiles(null, access));
    access.unavailable();
    assert.strictEqual(s.mapEl.hidden, true);
    assert.strictEqual(access.skipLink.hidden, true);
    assert.match(access.note.textContent, /could not be loaded/);
    access.tileProblem();
    assert.match(access.note.textContent, /could not be loaded/, 'a later tile error does not replace the unavailable note');
  } finally { s.done(); }
});

test('showOnMap moves the map, opens the popup and announces it; without a map it says to use Directions', () => {
  const said = [];
  const { L, log, map } = fakeLeaflet();
  const marker = L.marker([23.2, 87.1]).addTo(map);
  assert.strictEqual(DL.showOnMap(map, marker, 'Sample Hospital', (t) => said.push(t)), true);
  assert.deepStrictEqual(log.setViews[0], { at: { lat: 23.2, lng: 87.1 }, zoom: 14 });
  assert.strictEqual(marker.opened, 1);
  assert.deepStrictEqual(said, ['Showing Sample Hospital on the map.']);
  assert.strictEqual(DL.showOnMap(null, marker, 'Sample Hospital', (t) => said.push(t)), false);
  assert.match(said[1], /map is not available.*Directions/);
  assert.strictEqual(DL.showOnMap(map, null, 'X'), false);
  const broken = { getLatLng() { throw new Error('x'); } };
  assert.strictEqual(DL.showOnMap(map, broken, 'X', (t) => said.push(t)), false);
});

// ---- the pages, with a recording Leaflet --------------------------------------

const ISO = { lat: 23.2, lng: 87.1 };
const hospital = (id, extra) => Object.assign({ id, name: 'Sample Hospital ' + id, type: 'hospital', district: 'Exampleganj', address: id + ' Sample Road', phone: '+91 33 5550 02' + id, services: ['Surgery'], hours: null }, extra);

function hospitalsPage(records, extra) {
  const fl = fakeLeaflet();
  return openPage('hospitals', Object.assign({
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: records }) }),
    globals: { L: fl.L }
  }, extra || {})).then((page) => Object.assign(page, fl));
}

test('hospitals: every record is in the list, the map only has the ones with a valid position', async () => {
  const records = [hospital('01', ISO), hospital('02', { lat: 23.3, lng: 87.2 }), hospital('03'), hospital('04', { lat: null, lng: null })];
  const page = await hospitalsPage(records);
  assert.strictEqual(listItems(page.els['.hospitals-list']).length, 4);
  assert.strictEqual(page.log.markers.length, 2);
  assert.ok(page.log.markers.every((m) => /Sample Hospital 0[12]/.test(m.options.title)), 'markers are named');
  assert.ok(page.log.markers.every((m) => m.options.keyboard === true));
  assert.match(page.log.markers[0].popup, /Sample Hospital 01/);
  const items = listItems(page.els['.hospitals-list']);
  const noPoint = items.filter((li) => li.innerHTML.includes('Not shown on the map'));
  assert.strictEqual(noPoint.length, 2);
  assert.ok(noPoint.every((li) => !li.innerHTML.includes('btn-directions') && !li.innerHTML.includes('btn-show-on-map')));
  assert.ok(items.every((li) => /aria-label="Call Sample Hospital/.test(li.innerHTML) || !li.innerHTML.includes('btn-call')));
});

test('hospitals: the list is a labelled <ul>, the map a labelled region, and a skip link exists', async () => {
  const page = await hospitalsPage([hospital('01', ISO), hospital('02')]);
  const ul = find(page.els['.hospitals-list'], (e) => e.tagName === 'UL')[0];
  assert.strictEqual(ul.getAttribute('aria-label'), '2 facilities found');
  assert.strictEqual(page.els['#map'].getAttribute('role'), 'region');
  assert.match(page.els['#map'].getAttribute('aria-label'), /also in the list of results/);
  const parent = page.els['#map'].parentNode;
  assert.ok(parent.children.some((c) => c.className === 'skip-map' && c.href === '#' + page.els['.hospitals-list'].id));
});

test('hospitals: Show on map moves the map and tells screen readers; Directions opens the route', async () => {
  const opened = [];
  const fl = fakeLeaflet();
  const p = await openPage('hospitals', {
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: [hospital('01', ISO)] }) }),
    globals: { L: fl.L, open: (url) => opened.push(url) }
  });
  const attrs = (map) => ({ closest: (sel) => (map[sel] ? { getAttribute: (n) => map[sel][n] } : null) });
  p.els['.hospitals-list'].fire('click', { target: attrs({ '.btn-show-on-map': { 'data-id': '01' } }) });
  assert.strictEqual(fl.log.setViews.length, 2, 'initial view and the move');
  assert.strictEqual(fl.log.markers[0].opened, 1);
  assert.strictEqual(p.els['#directory-status'].textContent, 'Showing Sample Hospital 01 on the map.');
  p.els['.hospitals-list'].fire('click', { target: attrs({ '.btn-directions': { 'data-lat': '23.2', 'data-lng': '87.1' } }) });
  assert.deepStrictEqual(opened, ['https://www.google.com/maps/dir/?api=1&destination=23.2,87.1']);
});

test('hospitals: failing tiles add a note and the list keeps working', async () => {
  const page = await hospitalsPage([hospital('01', ISO), hospital('02')]);
  page.log.tileHandlers.tileerror.forEach((fn) => fn());
  const note = page.els['#map'].parentNode.children.find((c) => c.id === 'hospitals-map-note');
  assert.match(note.textContent, /tiles could not be loaded/);
  assert.strictEqual(listItems(page.els['.hospitals-list']).length, 2);
});

test('hospitals: without Leaflet the list has every result, no map buttons, and a note replaces the map', async () => {
  const page = await openPage('hospitals', {
    fetch: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: [hospital('01', ISO), hospital('02')] }) })
  });
  const items = listItems(page.els['.hospitals-list']);
  assert.strictEqual(items.length, 2);
  assert.ok(items.every((li) => !li.innerHTML.includes('btn-show-on-map')));
  assert.ok(items[0].innerHTML.includes('btn-directions'), 'Directions still opens the maps app');
  assert.strictEqual(page.els['#map'].hidden, true);
  assert.match(page.els['#map'].parentNode.children.find((c) => c.id === 'hospitals-map-note').textContent, /map could not be loaded/);
});

test('pharmacies and ambulances: invalid positions stay in the list and out of the map', async () => {
  for (const [kind, key, listSel, base] of [
    ['pharmacies', 'pharmacies', '.pharmacies-list', { type: 'Independent', location: '1 Road', services: ['Vaccines'], hours: { monFri: '9-5', sat: '9-5', sun: 'Closed' }, image: 'x.jpg' }],
    ['ambulances', 'ambulances', '.ambulance-list', { type: 'Emergency', location: '1 Road', responseTime: 'unknown' }]
  ]) {
    const fl = fakeLeaflet();
    const records = [
      Object.assign({ id: 1, name: 'Valid One', phone: '+91 33 5550 0001', lat: 23.2, lng: 87.1 }, base),
      Object.assign({ id: 2, name: 'Bad Lat', phone: '+91 33 5550 0002', lat: 'abc', lng: 87.1 }, base),
      Object.assign({ id: 3, name: 'Null Island', phone: '+91 33 5550 0003', lat: 0, lng: 0 }, base),
      Object.assign({ id: 4, name: 'No Coords', phone: '+91 33 5550 0004' }, base)
    ];
    const page = await openPage(kind, { sources: { [key]: () => records }, globals: { L: fl.L } });
    const items = listItems(page.els[listSel]);
    assert.strictEqual(items.length, 4, kind + ': all four are listed');
    assert.strictEqual(fl.log.markers.length, 1, kind + ': one marker');
    assert.strictEqual(fl.log.markers[0].options.title, 'Valid One');
    assert.strictEqual(items.filter((li) => li.innerHTML.includes('Not shown on the map')).length, 3, kind);
    assert.ok(items.every((li) => li.innerHTML.includes('aria-label="Call ')), kind + ': call links are named');
    const valid = items.find((li) => /Valid One/.test(li.innerHTML));
    assert.ok(valid.innerHTML.includes('btn-show-on-map'), kind);
    assert.ok(items.filter((li) => li !== valid).every((li) => !li.innerHTML.includes('btn-show-on-map')), kind);
  }
});

test('pharmacies and ambulances: the list has a name, address, phone and a real tel: link', async () => {
  for (const [kind, listSel] of [['pharmacies', '.pharmacies-list'], ['ambulances', '.ambulance-list']]) {
    const page = await openPage(kind);
    const items = listItems(page.els[listSel]);
    assert.ok(items.length >= 4);
    for (const li of items) {
      assert.match(li.innerHTML, /<h4[^>]*>[^<]+<\/h4>/, kind + ': a heading with the name');
      assert.match(li.innerHTML, /Address: /, kind);
      assert.match(li.innerHTML, /Phone: /, kind);
      assert.match(li.innerHTML, /<a class="btn-call" href="tel:\+?\d+"/, kind + ': a call link, not an alert');
    }
  }
});

test('doctors: no map, and the list is a labelled <ul> whose buttons say whom they book', async () => {
  const page = await openPage('doctors');
  const ul = find(page.els['.doctors-list'], (e) => e.tagName === 'UL')[0];
  assert.match(ul.getAttribute('aria-label'), /doctors \(sample listings\)/);
  const items = listItems(page.els['.doctors-list']);
  assert.ok(items.length >= 4);
  assert.ok(items.every((li) => /aria-label="Book appointment with Dr\. /.test(li.innerHTML)));
  assert.doesNotMatch(read('pages/doctors.html'), /<script[^>]+leaflet|id="map"/i, 'the doctors page has no map to make accessible');
});

test('the map pages load the list helper before their own script and keep the map after the list', () => {
  for (const [file, own, listClass] of [['pages/hospitals.html', 'hospitals', 'hospitals-list'], ['pages/pharmacies.html', 'pharmacies', 'pharmacies-list'], ['pages/ambulances.html', 'ambulances', 'ambulance-list'], ['pages/doctors.html', 'doctors', 'doctors-list']]) {
    const page = read(file);
    const helper = page.indexOf('assets/js/directory-list.js');
    assert.ok(helper !== -1 && helper < page.indexOf('assets/js/' + own + '.js'), file);
    if (file !== 'pages/doctors.html') {
      assert.ok(page.indexOf('class="' + listClass) < page.indexOf('id="map"'), file + ': the list comes first in reading order');
    }
  }
  assert.match(read('sw.js'), /assets\/js\/directory-list\.js/);
});
