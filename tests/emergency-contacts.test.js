/**
 * Tests for the emergency contact directory (Issue #49).
 * Run with: node --test tests/emergency-contacts.test.js
 *
 * No browser: the module's pure helpers are required directly and the page
 * wiring is checked with a tiny fake document.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const EC = require('../assets/js/emergency-contacts.js');

const ROOT = path.join(__dirname, '..');
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'emergency-contacts.json'), 'utf8'));
const NOW = new Date('2026-12-10T10:00:00Z');

function contact(overrides) {
  return Object.assign({
    id: 'xx-1',
    region: 'IN',
    scope: 'national',
    service: 'Test service',
    number: '112',
    source: { name: 'Test source', url: 'https://example.org/page' },
    verified: '2026-12-01'
  }, overrides);
}

function dir(contacts, extra) {
  return Object.assign({
    regions: [{ code: 'IN', name: 'India' }, { code: 'UK', name: 'United Kingdom' }],
    contacts: contacts
  }, extra || {});
}

// ---- the shipped data ----

test('shipped data loads with no rejected record', () => {
  const d = EC.loadDirectory(raw, NOW);
  assert.strictEqual(d.ok, true);
  assert.deepStrictEqual(d.rejected, []);
  assert.strictEqual(d.contacts.length, raw.contacts.length);
});

test('every shipped number has a traceable https source and a clear scope', () => {
  raw.contacts.forEach((c) => {
    assert.ok(EC.isHttpsUrl(c.source.url), c.id + ' source url');
    assert.ok(c.source.name.length > 3, c.id + ' source name');
    assert.ok(EC.SCOPES.includes(c.scope), c.id + ' scope');
  });
});

test('shipped data never claims verification without a date and a note saying what was checked', () => {
  raw.contacts.forEach((c) => {
    if (c.verified !== null) {
      assert.ok(EC.parseDate(c.verified), c.id + ' verified must be a real date');
      assert.ok(c.verificationNote && c.verificationNote.length > 10, c.id + ' needs a verification note');
    } else {
      assert.match(c.verificationNote, /^Not verified/, c.id + ' note must say it is not verified');
    }
  });
});

// ---- number and date checks ----

test('normalizeNumber accepts plain emergency numbers and rejects anything that could change dialer behaviour', () => {
  assert.strictEqual(EC.normalizeNumber('112'), '112');
  assert.strictEqual(EC.normalizeNumber(' 1800 11 4477 '), '1800114477');
  assert.strictEqual(EC.normalizeNumber('+44 20-7946-0000'), '+442079460000');
  ['', '  ', '11', 'abc', '112;ext=1', '112,,9', '*112#', 'tel:112', '+', '1234567890123456', null, undefined, 112, {}, '112\n999'].forEach((bad) => {
    assert.strictEqual(EC.normalizeNumber(bad), null, 'should reject ' + JSON.stringify(bad));
  });
});

test('parseDate is strict about the format and the calendar', () => {
  assert.ok(EC.parseDate('2026-12-10'));
  ['2026-02-30', '2026-13-01', '2026-1-1', '10/12/2026', '', null, undefined, 20261210, '2026-12-10T00:00:00Z'].forEach((bad) => {
    assert.strictEqual(EC.parseDate(bad), null, 'should reject ' + JSON.stringify(bad));
  });
  assert.strictEqual(EC.formatDate('2026-12-10'), '10 Dec 2026');
  assert.strictEqual(EC.formatDate('nonsense'), '');
});

// ---- validation ----

test('validateContact explains what is wrong', () => {
  assert.strictEqual(EC.validateContact(contact(), NOW).valid, true);
  const cases = [
    [{ id: '' }, /missing id/],
    [{ region: undefined }, /missing region/],
    [{ service: '  ' }, /missing service/],
    [{ scope: 'galactic' }, /scope/],
    [{ number: 'call me' }, /dialable/],
    [{ source: undefined }, /missing source/],
    [{ source: { name: 'x', url: 'http://insecure.example' } }, /https/],
    [{ source: { name: 'x', url: 'javascript:alert(1)' } }, /https/],
    [{ source: { name: '', url: 'https://example.org' } }, /source needs a name/],
    [{ verified: 'yesterday' }, /YYYY-MM-DD/],
    [{ verified: '2027-06-01' }, /future/]
  ];
  cases.forEach(([override, pattern]) => {
    const r = EC.validateContact(contact(override), NOW);
    assert.strictEqual(r.valid, false, JSON.stringify(override));
    assert.ok(r.errors.some((e) => pattern.test(e)), JSON.stringify(override) + ' -> ' + r.errors.join('; '));
  });
  [null, undefined, 'x', 5, []].forEach((bad) => assert.strictEqual(EC.validateContact(bad, NOW).valid, false));
});

test('verified null is allowed and means not verified', () => {
  assert.strictEqual(EC.validateContact(contact({ verified: null }), NOW).valid, true);
  assert.strictEqual(EC.reviewStatus(contact({ verified: null }), NOW), 'unverified');
});

// ---- stale detection ----

test('reviewStatus flags old dates as stale and never assumes verified', () => {
  assert.strictEqual(EC.reviewStatus(contact({ verified: '2026-12-01' }), NOW), 'verified');
  assert.strictEqual(EC.reviewStatus(contact({ verified: '2026-06-14' }), NOW), 'verified');      // 179 days
  assert.strictEqual(EC.reviewStatus(contact({ verified: '2026-06-10' }), NOW), 'stale');         // 183 days
  assert.strictEqual(EC.reviewStatus(contact({ verified: '2024-01-01' }), NOW), 'stale');
  assert.strictEqual(EC.reviewStatus(contact({ verified: '2026-06-10' }), NOW, 365), 'verified'); // own interval
  ['garbage', '', undefined, '2027-01-01', 20260101].forEach((v) => {
    assert.strictEqual(EC.reviewStatus(contact({ verified: v }), NOW), 'unverified', JSON.stringify(v));
  });
  assert.strictEqual(EC.reviewStatus(null, NOW), 'unverified');
});

test('reviewInterval from the data is used by the loader', () => {
  const d = EC.loadDirectory(dir([contact()], { reviewIntervalDays: 30 }), NOW);
  assert.strictEqual(d.maxAgeDays, 30);
  assert.strictEqual(EC.loadDirectory(dir([contact()], { reviewIntervalDays: 'x' }), NOW).maxAgeDays, EC.DEFAULT_MAX_AGE_DAYS);
});

// ---- tel links ----

test('tel link is built only from a valid record', () => {
  assert.strictEqual(EC.buildTelHref(contact({ number: '108' })), 'tel:108');
  assert.strictEqual(EC.buildTelHref(contact({ number: '+44 20 7946 0000' })), 'tel:+442079460000');
  assert.strictEqual(EC.buildTelHref(contact({ number: '112;ext=9' })), null);
  assert.strictEqual(EC.buildTelHref(contact({ source: undefined })), null, 'no source, no published number');
  assert.strictEqual(EC.buildTelHref(null), null);
});

test('rendered contact is a normal link, shows source and status, and nothing auto-dials', () => {
  const html = EC.renderContact(contact({ verified: '2026-12-01' }), NOW, 180);
  assert.match(html, /<a class="ec-call" href="tel:112"/);
  assert.match(html, /aria-label="Call 112, Test service\. Opens your phone dialer\."/);
  assert.match(html, /Verified/);
  assert.match(html, /Last verified 1 Dec 2026/);
  assert.match(html, /href="https:\/\/example\.org\/page"/);
  assert.match(html, /National number/);
  assert.ok(!/onload|autofocus|location\.href|window\.open|<meta http-equiv="refresh"/i.test(html));
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'js', 'emergency-contacts.js'), 'utf8');
  assert.ok(!/location\.href\s*=|location\.assign|window\.open|\.click\(\)/.test(src), 'the module must never navigate or click by itself');
});

test('stale and unverified contacts are labelled in words, not only colour', () => {
  const stale = EC.renderContact(contact({ verified: '2025-01-01' }), NOW, 180);
  assert.match(stale, /data-status="stale"/);
  assert.match(stale, /Needs review/);
  const none = EC.renderContact(contact({ verified: null, verificationNote: 'Not verified. Could not open the page.' }), NOW, 180);
  assert.match(none, /data-status="unverified"/);
  assert.match(none, /Not verified/);
  assert.match(none, /No verification date/);
  assert.ok(!/Last verified/.test(none));
  assert.match(none, /Could not open the page/);
});

test('record text is escaped', () => {
  const html = EC.renderContact(contact({ service: '<img src=x onerror=alert(1)>', source: { name: '"><script>x</script>', url: 'https://example.org/?a=1&b=2' } }), NOW, 180);
  assert.ok(!/<img src=x/.test(html));
  assert.ok(!/<script>/.test(html));
  assert.match(html, /&amp;b=2/);
});

test('local contacts are labelled differently from national numbers', () => {
  const html = EC.renderContact(contact({ scope: 'local' }), NOW, 180);
  assert.match(html, /Local contact/);
  assert.ok(!/National number/.test(html));
});

// ---- loading, rejected records, unavailable data ----

test('a bad record is rejected and the rest still load', () => {
  const d = EC.loadDirectory(dir([contact({ id: 'good' }), contact({ id: 'bad', number: 'abc' })]), NOW);
  assert.strictEqual(d.ok, true);
  assert.deepStrictEqual(d.contacts.map((c) => c.id), ['good']);
  assert.strictEqual(d.rejected.length, 1);
  assert.strictEqual(d.rejected[0].id, 'bad');
});

test('duplicate ids and records for unlisted regions are rejected', () => {
  const d = EC.loadDirectory(dir([contact({ id: 'a' }), contact({ id: 'a' }), contact({ id: 'b', region: 'ZZ' })]), NOW);
  assert.deepStrictEqual(d.contacts.map((c) => c.id), ['a']);
  assert.deepStrictEqual(d.rejected.map((r) => r.errors[0]), ['duplicate id', 'region is not in the regions list']);
});

test('unusable data gives an unavailable directory, never a throw', () => {
  [null, undefined, 'text', 5, [], {}, { regions: [], contacts: 'x' }, { regions: [{ code: 'IN', name: 'India' }], contacts: [] },
    dir([contact({ number: 'x' })])].forEach((bad) => {
    const d = EC.loadDirectory(bad, NOW);
    assert.strictEqual(d.ok, false, JSON.stringify(bad));
    assert.deepStrictEqual(d.contacts, []);
  });
});

test('fetchDirectory resolves unavailable on network errors, bad status, bad JSON and missing fetch', async () => {
  const bad = [
    () => Promise.reject(new Error('offline')),
    () => { throw new Error('sync boom'); },
    () => Promise.resolve({ ok: false, status: 500 }),
    () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('bad json')) }),
    () => Promise.resolve(null),
    undefined
  ];
  for (const f of bad) {
    const d = await EC.fetchDirectory(f, 'x', NOW);
    assert.strictEqual(d.ok, false);
  }
  const good = await EC.fetchDirectory(() => Promise.resolve({ ok: true, json: () => Promise.resolve(raw) }), 'x', NOW);
  assert.strictEqual(good.ok, true);
});

// ---- region lookup and manual fallback ----

test('lookupRegion finds a region, sorted national first', () => {
  const d = EC.loadDirectory(dir([
    contact({ id: 'b', scope: 'local' }), contact({ id: 'a', scope: 'national' }), contact({ id: 'c', region: 'UK', number: '999' })
  ]), NOW);
  const r = EC.lookupRegion(d, ' in ');
  assert.strictEqual(r.status, 'found');
  assert.deepStrictEqual(r.contacts.map((c) => c.id), ['a', 'b']);
  assert.strictEqual(EC.lookupRegion(d, 'GB').region.code, 'UK', 'GB is an alias for UK');
});

test('unknown regions get the manual fallback and no numbers', () => {
  const d = EC.loadDirectory(dir([contact()]), NOW);
  ['XX', '', '   ', null, undefined, 42, 'India'].forEach((code) => {
    const r = EC.lookupRegion(d, code);
    assert.strictEqual(r.status, 'unknown', JSON.stringify(code));
    assert.deepStrictEqual(r.contacts, []);
    assert.ok(r.fallback.text.length > 50);
  });
  // listed region with no usable contacts also falls back
  const emptyRegion = EC.lookupRegion(d, 'UK');
  assert.strictEqual(emptyRegion.status, 'unknown');
  const html = EC.renderResult(emptyRegion, NOW, 180);
  assert.match(html, /No contact list for this region/);
  assert.ok(!/href="tel:/.test(html), 'fallback must not invent a number');
});

test('unavailable data shows the fallback without tel links', () => {
  const r = EC.lookupRegion({ ok: false }, 'IN');
  assert.strictEqual(r.status, 'unavailable');
  const html = EC.renderResult(r, NOW, 180);
  assert.match(html, /could not be loaded/);
  assert.ok(!/href="tel:/.test(html));
  assert.strictEqual(EC.lookupRegion(null, 'IN').status, 'unavailable');
});

// ---- page wiring (fake document) ----

function fakeDoc() {
  const els = {};
  ['emergency-contacts-root', 'emergency-contacts-region', 'emergency-contacts-result', 'emergency-contacts-live'].forEach((id) => {
    els[id] = { id, innerHTML: '', textContent: '', disabled: true, value: 'IN', handlers: {}, addEventListener(t, f) { this.handlers[t] = f; } };
  });
  return { els, getElementById: (id) => els[id] || null };
}

test('init fills the region list, shows India by default without location, and switches region', async () => {
  const doc = fakeDoc();
  const d = await EC.init(doc, () => Promise.resolve({ ok: true, json: () => Promise.resolve(raw) }), NOW);
  assert.strictEqual(d.ok, true);
  assert.match(doc.els['emergency-contacts-region'].innerHTML, /<option value="IN" selected>India<\/option>/);
  assert.strictEqual(doc.els['emergency-contacts-region'].disabled, false);
  assert.match(doc.els['emergency-contacts-result'].innerHTML, /href="tel:112"/);
  doc.els['emergency-contacts-region'].value = 'UK';
  doc.els['emergency-contacts-region'].handlers.change();
  assert.match(doc.els['emergency-contacts-result'].innerHTML, /href="tel:999"/);
  assert.match(doc.els['emergency-contacts-live'].textContent, /United Kingdom/);
});

test('init with unavailable data disables the picker and shows the fallback', async () => {
  const doc = fakeDoc();
  const d = await EC.init(doc, () => Promise.reject(new Error('offline')), NOW);
  assert.strictEqual(d.ok, false);
  assert.strictEqual(doc.els['emergency-contacts-region'].disabled, true);
  assert.match(doc.els['emergency-contacts-result'].innerHTML, /could not be loaded/);
  assert.ok(!/href="tel:/.test(doc.els['emergency-contacts-result'].innerHTML));
});

test('init does nothing on a page without the container', async () => {
  assert.strictEqual(await EC.init({ getElementById: () => null }, () => { throw new Error('should not fetch'); }, NOW), null);
});

// ---- the page ----

test('the ambulances page has the directory section, loads its script and has a no-JS fallback', () => {
  const html = fs.readFileSync(path.join(ROOT, 'pages', 'ambulances.html'), 'utf8');
  assert.match(html, /id="emergency-contacts-root"/);
  assert.match(html, /<label for="emergency-contacts-region"/);
  assert.match(html, /assets\/js\/emergency-contacts\.js/);
  assert.match(html, /assets\/css\/emergency-contacts\.css/);
  assert.match(html, /<noscript>[\s\S]*tel:112/);
  assert.match(html, /role="status" aria-live="polite"/);
});
