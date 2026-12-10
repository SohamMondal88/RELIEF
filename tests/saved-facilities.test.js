/**
 * Saved facilities with clear sync and privacy states (Issue #54).
 *
 * node --test tests/saved-facilities.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SF = require('../assets/js/saved-facilities.js');
const Schema = require('../assets/js/storage-schema.js');
const { makeElement, text, find } = require('./helpers/fake-dom');
const { openPage, listItems } = require('./helpers/directory-pages');

const ROOT = path.join(__dirname, '..');
const KEY = 'relief_saved_facilities';

function memory(initial, hooks) {
  const data = new Map(Object.entries(initial || {}));
  const h = hooks || {};
  return {
    data,
    getItem(k) { if (h.failGet) throw new Error('blocked'); return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { if (h.failSet) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } data.set(k, String(v)); },
    removeItem(k) { data.delete(k); }
  };
}

const hospital = (id, extra) => Object.assign({ id: 'fac-' + id, name: 'Sample Hospital ' + id, type: 'hospital', district: 'Exampleganj', address: id + ' Sample Road', phone: '+91 33 5550 01' + id, lat: 23.2, lng: 87.1 }, extra || {});
const stored = (st) => JSON.parse(st.data.get(KEY));

// ---- what is stored -------------------------------------------------------------------

test('snapshot keeps id, name, address or area, phone and date, and nothing else', () => {
  const snap = SF.snapshot(hospital('01', { userLocation: { lat: 1, lng: 2 }, extra: 'x' }), 1700000000000);
  assert.deepStrictEqual(snap, { id: 'fac-01', name: 'Sample Hospital 01', location: '01 Sample Road', phone: '+91 33 5550 0101', savedAt: 1700000000000 });
  assert.strictEqual(SF.snapshot(hospital('02', { address: null }), 1).location, 'Exampleganj', 'falls back to the area');
  assert.strictEqual(SF.snapshot(hospital('03', { phone: null }), 1).phone, '');
});

test('snapshot refuses records without an id or a name, and trims long values', () => {
  for (const bad of [null, undefined, 5, 'x', {}, { id: 'a' }, { name: 'n' }, { id: '', name: 'n' }, { id: '  ', name: 'n' }, { id: 'a', name: '   ' }, { id: NaN, name: 'n' }, { id: {}, name: 'n' }]) {
    assert.strictEqual(SF.snapshot(bad, 1), null, JSON.stringify(bad));
  }
  const long = SF.snapshot({ id: 'a', name: 'n'.repeat(500), address: 'x'.repeat(900), phone: '1'.repeat(90) }, 1);
  assert.strictEqual(long.name.length, 200);
  assert.strictEqual(long.location.length, 300);
  assert.strictEqual(long.phone.length, 40);
});

test('the user\'s location and the facility coordinates are never stored', () => {
  const st = memory();
  const store = SF.create({ storage: st });
  store.save(hospital('01', { lat: 22.5726, lng: 88.3639, userLocation: { lat: 22.1, lng: 88.2 }, distanceKm: 3.2 }));
  const raw = st.data.get(KEY);
  assert.doesNotMatch(raw, /lat|lng|userLocation|distanceKm|22\.5726|88\.3639|22\.1/);
  const source = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'saved-facilities.js'), 'utf8');
  assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\//g, ''), /geolocation|userLocation|ReliefLocation|loadLocation/);
});

// ---- persistence ---------------------------------------------------------------------------

test('a saved facility survives a reload (a new store on the same storage)', () => {
  const st = memory();
  const first = SF.create({ storage: st, now: () => 1700000000000 });
  const result = first.save(hospital('01'));
  assert.deepStrictEqual([result.ok, result.duplicate], [true, false]);
  const second = SF.create({ storage: st });
  assert.strictEqual(second.isSaved('fac-01'), true);
  assert.strictEqual(second.isSaved('fac-02'), false);
  assert.deepStrictEqual(second.list().map((i) => [i.id, i.name, i.savedAt]), [['fac-01', 'Sample Hospital 01', 1700000000000]]);
});

test('remove deletes one facility and leaves the others; removing something not saved is harmless', () => {
  const st = memory();
  const store = SF.create({ storage: st });
  store.save(hospital('01'));
  store.save(hospital('02'));
  assert.deepStrictEqual(store.remove('fac-01'), { ok: true, removed: true, items: stored(st) });
  assert.deepStrictEqual(stored(st).map((i) => i.id), ['fac-02']);
  const again = store.remove('fac-01');
  assert.deepStrictEqual([again.ok, again.removed], [true, false]);
  assert.deepStrictEqual(stored(st).map((i) => i.id), ['fac-02']);
  assert.strictEqual(store.remove('fac-02').items.length, 0);
});

test('toggle saves, then removes', () => {
  const store = SF.create({ storage: memory() });
  const on = store.toggle(hospital('01'));
  assert.deepStrictEqual([on.ok, on.saved], [true, true]);
  const off = store.toggle(hospital('01'));
  assert.deepStrictEqual([off.ok, off.saved], [true, false]);
  assert.strictEqual(store.list().length, 0);
});

// ---- duplicates ------------------------------------------------------------------------------

test('saving the same facility twice keeps one record and says it was a duplicate', () => {
  const st = memory();
  const store = SF.create({ storage: st });
  assert.strictEqual(store.save(hospital('01')).duplicate, false);
  const again = store.save(hospital('01', { name: 'Renamed Hospital' }));
  assert.deepStrictEqual([again.ok, again.duplicate], [true, true]);
  assert.strictEqual(stored(st).length, 1);
  assert.strictEqual(stored(st)[0].name, 'Sample Hospital 01', 'the first saved copy is kept');
  assert.strictEqual(store.save(Object.assign(hospital('01'), { id: 'fac-01 ' })).duplicate, true, 'a trailing space is the same id');
});

test('a numeric id and the same id as text are one facility', () => {
  const store = SF.create({ storage: memory() });
  store.save({ id: 7, name: 'Seven' });
  assert.strictEqual(store.isSaved('7'), true);
  assert.strictEqual(store.save({ id: '7', name: 'Seven' }).duplicate, true);
  assert.strictEqual(store.list().length, 1);
});

test('an older list with duplicates, junk and coordinates is cleaned when read and by tidy()', () => {
  const legacy = [
    { id: 'fac-01', name: 'One', location: 'Road', phone: '123456', lat: 22.5, lng: 88.3, savedAt: 5 },
    { id: 'fac-01', name: 'One again', savedAt: 9 },
    { id: 'fac-02', name: 'Two', phone: null, savedAt: 6 },
    { id: 'fac-03' },
    { name: 'No id' },
    'junk',
    null
  ];
  const st = memory({ [KEY]: JSON.stringify(legacy) });
  const store = SF.create({ storage: st });
  assert.deepStrictEqual(store.list().map((i) => i.id), ['fac-01', 'fac-02']);
  assert.strictEqual(store.list()[0].name, 'One');
  assert.strictEqual('lat' in store.list()[0], false);
  assert.match(st.data.get(KEY), /"lat"/, 'reading alone does not rewrite');
  assert.strictEqual(store.tidy(), true);
  assert.doesNotMatch(st.data.get(KEY), /lat|lng|junk|null/);
  assert.deepStrictEqual(stored(st).map((i) => i.id), ['fac-01', 'fac-02']);
  assert.strictEqual(store.tidy(), false, 'a clean list is not rewritten');
});

// ---- failures --------------------------------------------------------------------------------------

test('a full or blocked storage fails safely: no throw, no change, a reason to show', () => {
  const st = memory();
  const store = SF.create({ storage: st });
  store.save(hospital('01'));
  const before = st.data.get(KEY);

  const full = SF.create({ storage: memory({ [KEY]: before }, { failSet: true }) });
  const result = full.save(hospital('02'));
  assert.deepStrictEqual([result.ok, result.reason], [false, 'storage']);
  assert.deepStrictEqual(full.list().map((i) => i.id), ['fac-01'], 'the saved list is unchanged');
  assert.deepStrictEqual([full.remove('fac-01').ok, full.remove('fac-01').reason], [false, 'storage']);
  assert.strictEqual(full.toggle(hospital('02')).saved, false);
  assert.strictEqual(full.tidy(), false);

  const blocked = SF.create({ storage: memory({}, { failGet: true }) });
  assert.strictEqual(blocked.available(), false);
  assert.deepStrictEqual(blocked.list(), []);
  assert.strictEqual(blocked.isSaved('x'), false);
  assert.deepStrictEqual([blocked.save(hospital('01')).ok, blocked.save(hospital('01')).reason], [false, 'storage']);

  for (const none of [null, undefined, {}]) {
    const store2 = SF.create({ storage: none });
    assert.doesNotThrow(() => store2.list());
    assert.strictEqual(store2.save(hospital('01')).reason, 'storage');
  }
  assert.strictEqual(SF.create().available(), false);
});

test('unreadable stored data is treated as an empty list, not a crash', () => {
  for (const raw of ['{not json', '"text"', '42', 'null', '{"a":1}', '[1,2,3]']) {
    const store = SF.create({ storage: memory({ [KEY]: raw }) });
    assert.deepStrictEqual(store.list(), [], raw);
    assert.strictEqual(store.save(hospital('01')).ok, true, raw);
    assert.strictEqual(store.list().length, 1, raw);
  }
});

test('the list has a size limit and says so', () => {
  const store = SF.create({ storage: memory() });
  for (let i = 0; i < SF.MAX_ITEMS; i++) assert.strictEqual(store.save({ id: 'f' + i, name: 'F' + i }).ok, true);
  const over = store.save({ id: 'extra', name: 'Extra' });
  assert.deepStrictEqual([over.ok, over.reason], [false, 'full']);
  assert.match(SF.FAILURE_MESSAGES.full, /Remove one to save another/);
  assert.strictEqual(store.save({ id: 'f1', name: 'F1' }).duplicate, true, 'a duplicate is still fine when full');
});

test('an invalid facility is refused with a reason', () => {
  const store = SF.create({ storage: memory() });
  assert.deepStrictEqual([store.save({ id: 'x' }).ok, store.save({ id: 'x' }).reason], [false, 'invalid']);
  assert.deepStrictEqual([store.save(null).ok, store.save(null).reason], [false, 'invalid']);
  assert.strictEqual(store.toggle({ name: 'No id' }).saved, false);
});

test('storage-schema reads the saved list with the same rules the migration uses', () => {
  const good = { id: 'a', name: 'A' };
  const st = memory({ [KEY]: JSON.stringify([good, { id: 'b' }, 'x', { id: 3, name: 'Three' }]) });
  assert.deepStrictEqual(Schema.loadSavedFacilities(st), [good, { id: 3, name: 'Three' }]);
  assert.strictEqual(Schema.loadSavedFacilities(memory()), null);
  assert.strictEqual(Schema.loadSavedFacilities(memory({ [KEY]: 'not json' })), null);
  assert.strictEqual(Schema.loadSavedFacilities(memory({ [KEY]: '{}' })), null);
  assert.strictEqual(Schema.loadSavedFacilities(memory({}, { failGet: true })), null);
  assert.ok(Schema.STORED_KEYS.includes(KEY));
});

// ---- deleted or changed facilities -------------------------------------------------------------------

test('reconcile flags saved facilities that are gone or changed and keeps them', () => {
  const saved = [
    SF.snapshot(hospital('01'), 1),
    SF.snapshot(hospital('02'), 1),
    SF.snapshot(hospital('03'), 1)
  ];
  const directory = [hospital('01'), hospital('02', { phone: '+91 33 0000 0000' })];
  const out = SF.reconcile(saved, directory);
  assert.deepStrictEqual(out.map((i) => [i.id, i.status]), [['fac-01', 'available'], ['fac-02', 'changed'], ['fac-03', 'unavailable']]);
  assert.strictEqual(out[2].name, 'Sample Hospital 03', 'the saved copy is still there to read and call');
  assert.strictEqual(out[0].current.id, 'fac-01');
  assert.deepStrictEqual(SF.reconcile([], directory), []);
  assert.deepStrictEqual(SF.reconcile(null, null), []);
  assert.strictEqual(SF.reconcile(saved, [null, {}, { id: null }])[0].status, 'unavailable');
});

// ---- what the page says about sync -----------------------------------------------------------------------

test('the sync message says device only, never claims account sync, and covers offline and blocked storage', () => {
  const ok = SF.syncInfo({ online: true, storageAvailable: true });
  assert.strictEqual(ok.mode, 'device-only');
  assert.strictEqual(ok.synced, false);
  assert.match(ok.message, /Saved on this device only/);
  assert.match(ok.message, /not synced to an account or other devices/);
  assert.match(ok.message, /signing in does not change that/);
  assert.match(ok.message, /Clearing your browser data removes them/);
  assert.doesNotMatch(ok.message, /You are offline/);
  const off = SF.syncInfo({ online: false, storageAvailable: true });
  assert.match(off.message, /You are offline\. Saving and removing still work on this device\./);
  const blocked = SF.syncInfo({ online: true, storageAvailable: false });
  assert.match(blocked.message, /blocking storage, so a facility cannot be saved/);
  assert.doesNotMatch(blocked.message, /Saved on this device only/);
  for (const m of [ok, off, blocked]) assert.doesNotMatch(m.message, /syncs? (to|with|across)|cloud|backed up|in your account/i);
});

test('the code does not sync saved facilities anywhere', () => {
  const source = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'saved-facilities.js'), 'utf8');
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|firebase|ReliefAPI|sendBeacon|WebSocket/i);
});

test('"Delete my data" in the privacy controls removes the saved list', () => {
  const Privacy = require('../assets/js/privacy-data.js');
  const st = memory();
  SF.create({ storage: st }).save(hospital('01'));
  assert.ok(st.data.has(KEY));
  assert.ok(Privacy.inventoryKeys().includes(KEY), 'the key is in the privacy inventory');
  const result = Privacy.deleteLocalData(st);
  assert.strictEqual(st.data.has(KEY), false);
  assert.ok(JSON.stringify(result).includes(KEY));
});

test('the privacy notes describe what is stored and that it is not synced', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'PRIVACY_AND_DATA.md'), 'utf8');
  const row = doc.split('\n').find((l) => l.includes('`relief_saved_facilities`'));
  assert.match(row, /Never your location, and no coordinates/);
  assert.match(row, /not synced to an account/);
  const data = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'privacy-data.js'), 'utf8');
  assert.match(data, /key: 'relief_saved_facilities'[\s\S]*?It never holds your location or the facility coordinates, and it is not synced to an account/);
});

// ---- the hospitals page ------------------------------------------------------------------------------------

const FACILITIES = [hospital('01'), hospital('02'), hospital('03')].map((f) => {
  const copy = Object.assign({}, f);
  return copy;
});

function directory(records) {
  return () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: () => Promise.resolve({ schemaVersion: 1, facilities: records || FACILITIES }) });
}

// The fake DOM does not parse HTML, so the Save buttons of the cards are stood in for by real elements
// that the page updates through querySelectorAll.
function saveButtons(ids) {
  return ids.map((id) => { const b = makeElement('button'); b.setAttribute('data-id', id); b.className = 'btn-save'; b.textContent = 'Save'; return b; });
}

async function page(opts) {
  const o = opts || {};
  const buttons = saveButtons(['fac-01', 'fac-02', 'fac-03']);
  const storage = o.storage || memory();
  const p = await openPage('hospitals', Object.assign({
    storage,
    fetch: directory(o.records),
    layout: Object.assign({ '.hospitals-list .btn-save': buttons, '#saved-sync-note': makeElement('p'), '#saved-status': makeElement('p') }, o.layout || {})
  }, o.pageOpts || {}));
  p.buttons = buttons;
  p.storage = storage;
  p.click = (id) => {
    const button = buttons.find((b) => b.getAttribute('data-id') === id);
    p.els['.hospitals-list'].fire('click', { target: { closest: (sel) => (sel === '.btn-save' ? button : null) } });
  };
  p.savedItems = () => find(p.els['#saved-facilities-list'], (e) => e.tagName === 'LI');
  p.saveStatus = () => p.els['#saved-status'].textContent;
  return p;
}

test('page: saving shows the facility in the saved list and marks the button, on this device only', async () => {
  const p = await page();
  assert.match(p.els['#saved-sync-note'].textContent, /Saved on this device only/);
  assert.match(text(p.els['#saved-facilities-list']), /No saved facilities yet/);
  p.click('fac-02');
  assert.deepStrictEqual(p.savedItems().map((li) => text(li)).map((t) => /Sample Hospital 02/.test(t)), [true]);
  const button = p.buttons[1];
  assert.strictEqual(button.getAttribute('aria-pressed'), 'true');
  assert.strictEqual(button.textContent, 'Saved');
  assert.strictEqual(p.buttons[0].getAttribute('aria-pressed'), 'false');
  assert.strictEqual(p.saveStatus(), 'Sample Hospital 02 was saved on this device only.');
  assert.deepStrictEqual(stored(p.storage).map((i) => i.id), ['fac-02']);
  assert.doesNotMatch(p.storage.data.get(KEY), /lat|lng/);
});

test('page: the saved list is a labelled list and Remove names the facility; removing updates both views', async () => {
  const p = await page();
  p.click('fac-01');
  p.click('fac-03');
  const ul = find(p.els['#saved-facilities-list'], (e) => e.tagName === 'UL')[0];
  assert.strictEqual(ul.getAttribute('aria-label'), '2 saved facilities');
  const remove = find(p.els['#saved-facilities-list'], (e) => e.tagName === 'BUTTON' && e.textContent === 'Remove');
  assert.strictEqual(remove.length, 2);
  assert.strictEqual(remove[0].getAttribute('aria-label'), 'Remove Sample Hospital 01 from saved facilities');
  remove[0].click();
  assert.strictEqual(p.savedItems().length, 1);
  assert.strictEqual(p.buttons[0].getAttribute('aria-pressed'), 'false', 'the card button follows the list');
  assert.match(p.saveStatus(), /Sample Hospital 01 was removed from your saved facilities\./);
  assert.deepStrictEqual(stored(p.storage).map((i) => i.id), ['fac-03']);
});

test('page: a facility saved earlier is still saved after a reload, on the list and on its card', async () => {
  const first = await page();
  first.click('fac-02');
  const second = await page({ storage: first.storage });
  assert.strictEqual(second.savedItems().length, 1);
  assert.strictEqual(second.buttons[1].getAttribute('aria-pressed'), 'true');
  assert.strictEqual(second.buttons[0].getAttribute('aria-pressed'), 'false');
});

test('page: a save made in another tab shows up here (storage event)', async () => {
  const p = await page();
  p.storage.setItem(KEY, JSON.stringify([SF.snapshot(hospital('03'), 5)]));
  (p.box.windowListeners.storage || []).forEach((fn) => fn({ key: KEY }));
  assert.strictEqual(p.savedItems().length, 1);
  assert.strictEqual(p.buttons[2].getAttribute('aria-pressed'), 'true');
  (p.box.windowListeners.storage || []).forEach((fn) => fn({ key: 'something_else' }));
  assert.strictEqual(p.savedItems().length, 1);
});

test('page: when storage fails nothing looks saved and the page says why', async () => {
  const st = memory({}, { failSet: true });
  const p = await page({ storage: st });
  p.click('fac-01');
  assert.strictEqual(p.saveStatus(), SF.FAILURE_MESSAGES.storage);
  assert.strictEqual(p.buttons[0].getAttribute('aria-pressed'), 'false');
  assert.match(text(p.els['#saved-facilities-list']), /No saved facilities yet/);
});

test('page: blocked storage is explained instead of failing silently', async () => {
  const p = await page({ storage: memory({}, { failGet: true }) });
  assert.match(p.els['#saved-sync-note'].textContent, /blocking storage, so a facility cannot be saved/);
  p.click('fac-01');
  assert.strictEqual(p.saveStatus(), SF.FAILURE_MESSAGES.storage);
});

test('page: a saved facility that is no longer in the directory is flagged, still callable, and removable', async () => {
  const gone = SF.snapshot({ id: 'fac-99', name: 'Closed Clinic', phone: '+91 33 5550 0199', address: 'Old Road' }, 5);
  const p = await page({ storage: memory({ [KEY]: JSON.stringify([gone, SF.snapshot(hospital('01'), 6)]) }) });
  const items = p.savedItems();
  assert.strictEqual(items.length, 2);
  const goneItem = items.find((li) => /Closed Clinic/.test(text(li)));
  assert.match(text(goneItem), /No longer in the directory\. This is the copy you saved/);
  assert.ok(find(goneItem, (e) => e.tagName === 'A' && e.href === 'tel:+913355500199').length === 1);
  assert.ok(!/No longer in the directory/.test(text(items.find((li) => /Sample Hospital 01/.test(text(li))))));
  find(goneItem, (e) => e.tagName === 'BUTTON')[0].click();
  assert.deepStrictEqual(stored(p.storage).map((i) => i.id), ['fac-01']);
});

test('page: changed details are flagged', async () => {
  const old = SF.snapshot(hospital('01', { phone: '+91 33 1111 1111' }), 5);
  const p = await page({ storage: memory({ [KEY]: JSON.stringify([old]) }) });
  assert.match(text(p.savedItems()[0]), /directory now lists different details/);
});

test('page: if the directory fails to load, saved facilities are not marked as gone', async () => {
  const saved = SF.snapshot(hospital('01'), 5);
  const p = await openPage('hospitals', {
    storage: memory({ [KEY]: JSON.stringify([saved]) }),
    fetch: () => Promise.resolve({ ok: false, status: 503, headers: { get: () => null }, json: () => Promise.resolve({}) }),
    layout: { '#saved-sync-note': makeElement('p'), '#saved-status': makeElement('p') }
  });
  assert.strictEqual(p.els['.hospitals-list'].children[0].getAttribute('data-directory-state'), 'error');
  const items = find(p.els['#saved-facilities-list'], (e) => e.tagName === 'LI');
  assert.strictEqual(items.length, 1, 'the saved list works offline from the saved copy');
  assert.doesNotMatch(text(items[0]), /No longer in the directory/);
  assert.match(text(items[0]), /Sample Hospital 01/);
});

test('page: an older list with coordinates and duplicates is cleaned on load', async () => {
  const legacy = [{ id: 'fac-01', name: 'One', location: 'Road', phone: '1234567', lat: 22.5, lng: 88.3, savedAt: 5 }, { id: 'fac-01', name: 'Dup', savedAt: 6 }];
  const p = await page({ storage: memory({ [KEY]: JSON.stringify(legacy) }) });
  assert.doesNotMatch(p.storage.data.get(KEY), /lat|lng/);
  assert.strictEqual(stored(p.storage).length, 1);
  assert.strictEqual(p.savedItems().length, 1);
});

test('page: offline is stated, and saving still works', async () => {
  const p = await page({ pageOpts: { online: false } });
  assert.match(p.els['#saved-sync-note'].textContent, /You are offline\. Saving and removing still work on this device\./);
  p.click('fac-01');
  assert.match(p.saveStatus(), /was saved on this device only\. You are offline, it is still saved\./);
  assert.strictEqual(stored(p.storage).length, 1);
});

test('page: signed out or signed in, the page never says the list is synced', async () => {
  const p = await page();
  const everything = text(p.els['#saved-facilities-list']) + p.els['#saved-sync-note'].textContent + p.saveStatus();
  assert.doesNotMatch(everything, /syncs? (to|with|across)|cloud|backed up/i);
  const html = fs.readFileSync(path.join(ROOT, 'pages', 'hospitals.html'), 'utf8');
  assert.match(html, /id="saved-sync-note"/);
  assert.match(html, /id="saved-status"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.ok(html.indexOf('assets/js/storage-schema.js') < html.indexOf('assets/js/saved-facilities.js'));
  assert.ok(html.indexOf('assets/js/saved-facilities.js') < html.indexOf('assets/js/hospitals.js'));
  assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /assets\/js\/saved-facilities\.js/);
});

test('the Save button names the facility and says it saves on this device', () => {
  const js = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'hospitals.js'), 'utf8');
  assert.match(js, /aria-label="Save ' \+ U\.escapeHtml\(f\.name\) \+ ' on this device"/);
  assert.match(js, /aria-pressed="false"/);
});
