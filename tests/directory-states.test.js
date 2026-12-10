/**
 * Loading, empty, no-match and error states for the four directories (Issue #85).
 *
 * node --test tests/directory-states.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { makeDocument, makeElement, text, html, find, loadScripts, flush } = require('./helpers/fake-dom');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const KINDS = ['hospitals', 'doctors', 'pharmacies', 'ambulances'];

function setup(withResilience) {
  const container = makeElement('div');
  const status = makeElement('p');
  const doc = makeDocument({});
  container.ownerDocument = doc;
  const files = (withResilience ? ['assets/js/request-resilience.js'] : []).concat(['assets/js/directory-states.js']);
  const box = loadScripts(files, { document: doc, navigator: { onLine: true } });
  if (box.ReliefResilience) box.ReliefResilience.configure({ sleep: () => Promise.resolve(), log: () => {} });
  return { DS: box.DirectoryStates, R: box.ReliefResilience, container, status, doc, box };
}

const links = (container) => find(container, (e) => e.tagName === 'A');
const buttons = (container) => find(container, (e) => e.tagName === 'BUTTON');

test('the four states are worded differently for every directory', () => {
  const { DS } = setup(true);
  for (const kind of KINDS) {
    const noun = DS.NOUNS[kind];
    const loading = DS.describe('loading', { kind });
    const empty = DS.describe('empty', { kind });
    const noMatch = DS.describe('no-match', { kind, hasFilters: true });
    const error = DS.describe('error', { kind, error: { status: 503 } });
    assert.match(loading.message, new RegExp('Loading ' + noun));
    assert.match(empty.message, /list is empty/);
    assert.match(noMatch.message, /matching your criteria/);
    assert.match(error.message, /problem loading the list/);
    assert.strictEqual(new Set([loading.message, empty.message, noMatch.message, error.message]).size, 4);
    assert.strictEqual(loading.role, 'status');
    assert.strictEqual(error.role, 'alert');
  }
});

test('an error never says there are no results and an empty list never says it failed', () => {
  const { DS } = setup(true);
  const error = DS.describe('error', { kind: 'doctors', error: { reason: 'offline' } });
  assert.match(error.message, /does not mean there are no doctors/);
  assert.doesNotMatch(error.message, /No doctors found/);
  const empty = DS.describe('empty', { kind: 'doctors' });
  assert.match(empty.message, /does not mean there are no doctors near you/);
  assert.doesNotMatch(empty.message + empty.title, /could not|went wrong|error/i);
});

test('the wording makes no live-provider or availability claim', () => {
  const { DS } = setup(true);
  for (const kind of KINDS) {
    const all = ['loading', 'empty', 'no-match', 'error'].map((s) => {
      const m = DS.describe(s, { kind, error: { status: 500 } });
      return m.title + ' ' + m.message;
    }).join(' ') + DS.demoNotice(kind);
    assert.doesNotMatch(all, /\blive\b|real-time|real time|verified by|available now|open now|nearby/i, kind);
  }
  assert.match(DS.demoNotice('ambulances'), /not real ambulance services/);
});

test('classifyResult separates empty from broken data', () => {
  const { DS } = setup(true);
  assert.strictEqual(DS.classifyResult([]).status, 'empty');
  assert.strictEqual(DS.classifyResult(null).status, 'error');
  assert.strictEqual(DS.classifyResult({ facilities: [] }).status, 'error');
  assert.strictEqual(DS.classifyResult('oops').status, 'error');
  assert.strictEqual(DS.classifyResult([null, 5, {}]).status, 'error', 'records exist but none can be used');
  const mixed = DS.classifyResult([{ name: 'A' }, null, { name: ' ' }, { name: 'B' }]);
  assert.strictEqual(mixed.status, 'ready');
  assert.strictEqual(mixed.items.length, 2);
  assert.strictEqual(mixed.skipped, 2);
  // a throwing validator counts as "not usable", it never escapes
  assert.strictEqual(DS.classifyResult([{ name: 'A' }], () => { throw new Error('x'); }).status, 'error');
});

test('loading is announced politely, shows no emergency button inside the box and keeps the page free', () => {
  const { DS, container } = setup(true);
  DS.show(container, 'loading', { kind: 'hospitals' });
  const box = container.children[0];
  assert.strictEqual(box.getAttribute('role'), 'status');
  assert.strictEqual(box.getAttribute('aria-busy'), 'true');
  assert.strictEqual(text(box), 'Loading facilities...');
});

test('empty, no-match and error each carry a 112 link next to the box, with no sign-in or location step', () => {
  const { DS, container } = setup(true);
  for (const state of ['empty', 'no-match', 'error']) {
    DS.show(container, state, { kind: 'pharmacies', error: { status: 500 } }, { onRetry() {} });
    const tel = links(container).filter((a) => a.href === 'tel:112');
    assert.strictEqual(tel.length, 1, state);
    assert.ok(!find(container.children[0], (e) => e.tagName === 'A').length, state + ': the link sits outside the state box');
    assert.match(tel[0].getAttribute('aria-label'), /emergency/);
    assert.doesNotMatch(text(container), /sign in|share your location|allow location/i);
  }
});

test('error is an alert with a Try again button that runs the retry once and disables itself', async () => {
  const { DS, container } = setup(true);
  let calls = 0;
  const shown = DS.show(container, 'error', { kind: 'hospitals', error: { status: 503 } }, { onRetry: () => { calls++; } });
  assert.strictEqual(container.children[0].getAttribute('role'), 'alert');
  assert.ok(shown.retryButton, 'a server error can be retried');
  assert.strictEqual(shown.retryButton.type, 'button');
  assert.strictEqual(shown.retryButton.textContent, 'Try again');
  shown.retryButton.click();
  shown.retryButton.click();
  await flush();
  assert.strictEqual(calls, 1, 'a double click does not start two requests');
});

test('a failure that cannot be retried shows no retry button, but the alert and the 112 link stay', () => {
  const { DS, container } = setup(true);
  const shown = DS.show(container, 'error', { kind: 'hospitals', error: { status: 400 } }, { onRetry() {} });
  assert.strictEqual(shown.retryButton, null);
  assert.strictEqual(container.children[0].getAttribute('role'), 'alert');
  assert.ok(links(container).some((a) => a.href === 'tel:112'));
});

test('offline, timeout and server errors are told apart', () => {
  const { DS } = setup(true);
  const title = (error) => DS.describe('error', { kind: 'hospitals', error }).title;
  assert.strictEqual(title({ reason: 'offline' }), 'You are offline');
  assert.strictEqual(title({ reason: 'timeout' }), 'This is taking too long');
  assert.strictEqual(title({ status: 500 }), 'Something went wrong on our side');
  assert.strictEqual(title({ reason: 'bad-answer', code: 'backend-unavailable' }), 'Service unavailable');
});

test('no-match offers "Clear all filters" only when filters are active', () => {
  const { DS, container } = setup(true);
  let cleared = 0;
  DS.show(container, 'no-match', { kind: 'hospitals', hasFilters: true }, { onClearFilters: () => { cleared++; } });
  const clear = buttons(container).filter((b) => b.textContent === 'Clear all filters');
  assert.strictEqual(clear.length, 1);
  clear[0].click();
  assert.strictEqual(cleared, 1);
  assert.match(text(container), /removing a filter/);
  assert.ok(container.children[0].className.includes('no-results'), 'keeps the .no-results hook');

  DS.show(container, 'no-match', { kind: 'hospitals', hasFilters: false }, { onClearFilters() {} });
  assert.strictEqual(buttons(container).filter((b) => b.textContent === 'Clear all filters').length, 0);
});

test('without request-resilience.js the same states still render', () => {
  const { DS, container } = setup(false);
  const shown = DS.show(container, 'error', { kind: 'doctors', error: { status: 500 } }, { onRetry() {} });
  assert.strictEqual(container.children[0].getAttribute('role'), 'alert');
  assert.ok(shown.retryButton);
  assert.ok(links(container).some((a) => a.href === 'tel:112'));
  DS.show(container, 'loading', { kind: 'doctors' });
  assert.strictEqual(container.children[0].getAttribute('role'), 'status');
});

test('loader: loading, then ready; the status line follows', async () => {
  const { DS, R, container, status } = setup(true);
  const seen = [];
  let release;
  const loader = DS.createLoader({
    container, statusEl: status, kind: 'doctors', resilience: R,
    source: () => new Promise((resolve) => { release = () => resolve([{ name: 'Dr A' }]); }),
    onReady: (items) => { seen.push(items.length); container.innerHTML = ''; }
  });
  const done = loader.run();
  assert.strictEqual(container.children[0].getAttribute('data-state'), 'loading');
  assert.strictEqual(status.textContent, 'Loading doctors...');
  await flush(3);
  release();
  const result = await done;
  assert.strictEqual(result.status, 'ready');
  assert.deepStrictEqual(seen, [1]);
});

test('loader: an empty answer is an empty state, a failing source is an error state with a working retry', async () => {
  const { DS, R, container, status } = setup(true);
  let mode = 'empty';
  const loader = DS.createLoader({
    container, statusEl: status, kind: 'pharmacies', resilience: R,
    source: () => (mode === 'fail' ? Promise.reject(Object.assign(new Error('HTTP 503'), { status: 503 })) : Promise.resolve(mode === 'empty' ? [] : [{ name: 'P' }])),
    onReady: () => { container.innerHTML = ''; container.textContent = 'LIST'; }
  });
  assert.strictEqual((await loader.run()).status, 'empty');
  assert.strictEqual(container.children[0].getAttribute('data-directory-state'), 'empty');
  assert.match(status.textContent, /No pharmacies are listed yet/);

  mode = 'fail';
  assert.strictEqual((await loader.run()).status, 'error');
  assert.strictEqual(container.children[0].getAttribute('role'), 'alert');
  assert.match(status.textContent, /Something went wrong on our side/);
  const retry = buttons(container).find((b) => b.textContent === 'Try again');
  assert.ok(retry, 'retry button is offered');

  mode = 'ok';
  retry.click();
  await flush();
  assert.strictEqual(loader.current().status, 'ready');
  assert.strictEqual(container.textContent, 'LIST');
});

test('loader: a synchronous throw, a non-list answer and a render failure all end in the error state', async () => {
  const { DS, R, container, status } = setup(true);
  const attempts = [
    { source: () => { throw new Error('boom'); } },
    { source: () => ({ not: 'a list' }) },
    { source: () => [{ name: 'A' }], onReady: () => { throw new Error('render bug'); } }
  ];
  for (const a of attempts) {
    const loader = DS.createLoader(Object.assign({ container, statusEl: status, kind: 'ambulances', resilience: R, onReady() {} }, a));
    const result = await loader.run();
    assert.strictEqual(result.status, 'error');
    assert.strictEqual(container.children[0].getAttribute('role'), 'alert');
    assert.ok(links(container).some((l) => l.href === 'tel:112'));
  }
});

test('loader: the answer of an older, slower run never overwrites a newer one', async () => {
  const { DS, R, container, status } = setup(true);
  const resolvers = [];
  const rendered = [];
  const loader = DS.createLoader({
    container, statusEl: status, kind: 'hospitals', resilience: R,
    source: () => new Promise((resolve) => resolvers.push(resolve)),
    onReady: (items) => rendered.push(items[0].name)
  });
  const first = loader.run();
  const second = loader.run();
  await flush(3);
  resolvers[1]([{ name: 'new' }]);
  await second;
  resolvers[0]([{ name: 'old' }]);
  await first;
  assert.deepStrictEqual(rendered, ['new']);
});

test('sourceFor uses a registered provider and otherwise the sample source', () => {
  const { DS } = setup(true);
  const sample = () => [];
  assert.strictEqual(DS.sourceFor('doctors', sample, {}), sample);
  assert.strictEqual(DS.sourceFor('doctors', sample, { ReliefDirectorySources: { doctors: 'nope' } }), sample);
  const real = () => [];
  assert.strictEqual(DS.sourceFor('doctors', sample, { ReliefDirectorySources: { doctors: real } }), real);
});

test('escapeHtml neutralises markup', () => {
  const { DS } = setup(true);
  assert.strictEqual(DS.escapeHtml('<b a="1">&\'</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;&lt;/b&gt;');
  assert.strictEqual(DS.escapeHtml(null), '');
});

// ---- the four pages -------------------------------------------------------

const PAGES = {
  hospitals: { html: 'pages/hospitals.html', list: 'hospitals-list' },
  doctors: { html: 'pages/doctors.html', list: 'doctors-list' },
  pharmacies: { html: 'pages/pharmacies.html', list: 'pharmacies-list' },
  ambulances: { html: 'pages/ambulances.html', list: 'ambulance-list' }
};

test('every directory page loads the shared states and styles before its own script', () => {
  for (const [kind, p] of Object.entries(PAGES)) {
    const page = read(p.html);
    const states = page.indexOf('assets/js/directory-states.js');
    const own = page.indexOf('assets/js/' + (kind === 'doctors' ? 'doctors' : kind) + '.js');
    assert.ok(states !== -1 && own !== -1 && states < own, kind + ': directory-states.js comes first');
    assert.ok(page.includes('assets/css/directory-ui.css'), kind + ': shared stylesheet');
    assert.ok(page.indexOf('assets/js/request-resilience.js') < own, kind + ': request-resilience.js comes first');
  }
});

test('on every page the emergency actions sit outside the list that shows loading and error states', () => {
  for (const [kind, p] of Object.entries(PAGES)) {
    const page = read(p.html);
    const listAt = page.search(new RegExp('class="' + p.list + '"'));
    assert.ok(listAt !== -1, kind);
    const before = page.slice(0, listAt);
    assert.ok(/href="tel:112"|class="btn-call-911"/.test(before) || /call 112/i.test(before), kind + ': an emergency action or the 112 number comes before the list');
    // nothing emergency related is inside the container that gets replaced by a state
    const listBlock = page.slice(listAt, page.indexOf('</div>', listAt));
    assert.doesNotMatch(listBlock, /tel:|emergency/i, kind);
  }
});

test('the sample pages say they are samples, in the page and in the heading', () => {
  for (const kind of ['doctors', 'pharmacies', 'ambulances']) {
    const page = read(PAGES[kind].html);
    assert.match(page, /id="demo-note"[^>]*role="note"/, kind);
    assert.match(page, /\(sample listings\)/, kind);
    assert.match(page, /id="directory-status"[^>]*role="status"[^>]*aria-live="polite"/, kind);
  }
});

test('the service worker keeps the hospitals page assets complete', () => {
  const sw = read('sw.js');
  assert.match(sw, /assets\/js\/directory-states\.js/);
  assert.match(sw, /assets\/css\/directory-ui\.css/);
});
