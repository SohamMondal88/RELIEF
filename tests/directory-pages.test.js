/**
 * What each directory page shows while loading, when empty, when nothing matches and when it fails (Issue #85).
 *
 * node --test tests/directory-pages.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const { text, find } = require('./helpers/fake-dom');
const { openPage, jsonResponse, listItems } = require('./helpers/directory-pages');
const fx = require('./helpers/provider-fixtures');

const FACILITIES = fx.hospitals.map((h) => {
  const copy = Object.assign({}, h);
  delete copy.synthetic;
  delete copy.website;
  return copy;
});

const stateOf = (list) => (list.children[0] && list.children[0].getAttribute('data-directory-state')) || null;
const hasTel = (list) => find(list, (e) => e.tagName === 'A' && e.href === 'tel:112').length === 1;
const buttonNamed = (list, name) => find(list, (e) => e.tagName === 'BUTTON' && e.textContent === name)[0];

// ---- hospitals: a real fetch, so every state is reachable --------------------

test('hospitals: loading is shown while the file is being fetched', async () => {
  let release;
  const page = await openPage('hospitals', {
    fetch: () => new Promise((resolve) => { release = () => resolve(jsonResponse({ facilities: FACILITIES })); }),
    flushTimes: 5
  });
  assert.strictEqual(stateOf(page.els['.hospitals-list']), 'loading');
  assert.strictEqual(text(page.els['.hospitals-list']), 'Loading facilities...');
  assert.strictEqual(page.els['#directory-status'].textContent, 'Loading facilities...');
  release();
  await page.flush();
  assert.strictEqual(listItems(page.els['.hospitals-list']).length, FACILITIES.length);
  assert.strictEqual(stateOf(page.els['.hospitals-list']), null);
});

test('hospitals: records load and are counted, with no loading state left behind', async () => {
  const page = await openPage('hospitals', { fetch: () => jsonResponse({ facilities: FACILITIES }) });
  assert.strictEqual(listItems(page.els['.hospitals-list']).length, FACILITIES.length);
  assert.strictEqual(page.els['#directory-status'].textContent, FACILITIES.length + ' facilities found.');
  assert.strictEqual(stateOf(page.els['.hospitals-list']), null);
});

test('hospitals: a server failure is an error (alert, Try again, 112), not an empty list, and Try again recovers', async () => {
  let fail = true;
  const page = await openPage('hospitals', { fetch: () => (fail ? jsonResponse({}, 503) : jsonResponse({ facilities: FACILITIES })) });
  const list = page.els['.hospitals-list'];
  assert.strictEqual(stateOf(list), 'error');
  assert.strictEqual(list.children[0].getAttribute('role'), 'alert');
  assert.match(text(list), /Something went wrong on our side/);
  assert.doesNotMatch(text(list), /No facilities found|list is empty/);
  assert.ok(hasTel(list), 'the emergency link is on the error state');
  assert.match(page.els['#directory-status'].textContent, /Something went wrong on our side/);
  fail = false;
  buttonNamed(list, 'Try again').click();
  await page.flush();
  assert.strictEqual(listItems(list).length, FACILITIES.length);
});

test('hospitals: offline is reported as offline', async () => {
  const page = await openPage('hospitals', {
    online: false,
    fetch: () => Promise.reject(new TypeError('Failed to fetch'))
  });
  assert.match(text(page.els['.hospitals-list']), /You are offline/);
  assert.strictEqual(page.els['.hospitals-list'].children[0].getAttribute('role'), 'alert');
});

test('hospitals: an empty file is the empty state, not an error', async () => {
  const page = await openPage('hospitals', { fetch: () => jsonResponse({ schemaVersion: 1, facilities: [] }) });
  const list = page.els['.hospitals-list'];
  assert.strictEqual(stateOf(list), 'empty');
  assert.strictEqual(list.children[0].getAttribute('role'), 'status');
  assert.match(text(list), /No facilities are listed yet/);
  assert.doesNotMatch(text(list), /went wrong|could not/);
  assert.ok(hasTel(list));
});

test('hospitals: unreadable JSON, a wrong shape and all-broken records are errors', async () => {
  const cases = [
    jsonResponse(new SyntaxError('Unexpected token')),
    jsonResponse({ hospitals: [] }),
    jsonResponse({ facilities: [{ id: 'x' }, { id: 'y', name: '<b>' }] })
  ];
  for (const response of cases) {
    const page = await openPage('hospitals', { fetch: () => response });
    const list = page.els['.hospitals-list'];
    assert.strictEqual(stateOf(list), 'error');
    assert.match(text(list), /Service unavailable/);
    assert.match(text(list), /does not mean there are no facilities/);
  }
});

test('hospitals: when the search excludes everything the page says so and is not an error', async () => {
  const page = await openPage('hospitals', { fetch: () => jsonResponse({ facilities: FACILITIES }) });
  page.els['.search-box input'].value = 'zzzz-not-a-hospital';
  page.els['.search-box input'].fire('input');
  const list = page.els['.hospitals-list'];
  assert.strictEqual(stateOf(list), 'no-match');
  assert.ok(list.children[0].className.includes('no-results'));
  assert.match(text(list), /No facilities found matching your criteria/);
  assert.strictEqual(page.els['#directory-status'].textContent, 'No facilities found.');
  assert.ok(hasTel(list));
});

// ---- sample directories: sources can be swapped, so each state can be reached ----

const SAMPLE_PAGES = [
  { kind: 'doctors', list: '.doctors-list', source: 'doctors', noun: 'doctors' },
  { kind: 'pharmacies', list: '.pharmacies-list', source: 'pharmacies', noun: 'pharmacies' },
  { kind: 'ambulances', list: '.ambulance-list', source: 'ambulances', noun: 'ambulance services' }
];

for (const p of SAMPLE_PAGES) {
  test(p.kind + ': the sample listing renders and the page labels it as sample data', async () => {
    const page = await openPage(p.kind);
    assert.ok(listItems(page.els[p.list]).length >= 4, 'sample records are listed');
    assert.strictEqual(stateOf(page.els[p.list]), null);
    assert.match(page.els['#demo-note'].textContent, /Sample listings for demonstration only/);
    assert.match(page.els['#demo-note'].textContent, new RegExp('not real ' + p.noun));
  });

  test(p.kind + ': a failing source is an error with retry and the emergency link', async () => {
    const page = await openPage(p.kind, { sources: { [p.source]: () => Promise.reject(Object.assign(new Error('HTTP 500'), { status: 500 })) } });
    const list = page.els[p.list];
    assert.strictEqual(stateOf(list), 'error');
    assert.strictEqual(list.children[0].getAttribute('role'), 'alert');
    assert.ok(hasTel(list));
    assert.doesNotMatch(text(list), /No (doctors|pharmacies|ambulance services) found/);
    assert.ok(buttonNamed(list, 'Try again'));
  });

  test(p.kind + ': an empty answer is the empty state', async () => {
    const page = await openPage(p.kind, { sources: { [p.source]: () => [] } });
    assert.strictEqual(stateOf(page.els[p.list]), 'empty');
    assert.match(text(page.els[p.list]), /list is empty/);
  });

  test(p.kind + ': a source that returns junk is an error, not an empty list', async () => {
    for (const junk of [null, 'x', { a: 1 }, [null, 1]]) {
      const page = await openPage(p.kind, { sources: { [p.source]: () => junk } });
      assert.strictEqual(stateOf(page.els[p.list]), 'error', JSON.stringify(junk));
    }
  });
}

test('ambulances: the emergency buttons work while the list is failing', async () => {
  const opened = [];
  const page = await openPage('ambulances', {
    sources: { ambulances: () => Promise.reject(new Error('down')) },
    globals: { open: (url) => opened.push(url) }
  });
  assert.strictEqual(stateOf(page.els['.ambulance-list']), 'error');
  page.els['.btn-call-911'].click();
  assert.deepStrictEqual(opened, ['tel:911']);
});

test('doctors and pharmacies: filters that match nothing give the no-match state', async () => {
  const doctors = await openPage('doctors');
  doctors.els['.search-box input'].value = 'zzzzzz';
  doctors.els['.search-box input'].fire('input');
  assert.strictEqual(stateOf(doctors.els['.doctors-list']), 'no-match');

  const pharmacies = await openPage('pharmacies');
  pharmacies.els['.search-box input'].value = 'zzzzzz';
  pharmacies.els['.search-box input'].fire('input');
  assert.strictEqual(stateOf(pharmacies.els['.pharmacies-list']), 'no-match');
});

test('pharmacies: a missing map library does not break the list', async () => {
  const page = await openPage('pharmacies');
  assert.ok(listItems(page.els['.pharmacies-list']).length >= 4);
  const note = page.els['#map'].parentNode.children.find((c) => c.className === 'map-unavailable');
  assert.ok(note, 'a note takes the place of the map');
  assert.match(note.textContent, /map could not be loaded/);
  assert.strictEqual(page.els['#map'].hidden, true);
});
