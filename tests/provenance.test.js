/**
 * Tests for the provenance and review metadata (Issue #79).
 * Run with: node --test tests/provenance.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../assets/js/provenance.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NOW = new Date('2026-12-10T10:00:00Z');

function rec(over) {
  return Object.assign({
    status: 'source-checked',
    source: { name: 'Example Health Authority', url: 'https://example.org/first-aid/burns' },
    lastReviewed: '2026-11-20',
    nextReview: '2027-05-20'
  }, over);
}

// ---- dates ----

test('dates are formatted one way, independent of locale, and bad dates give an empty string', () => {
  assert.strictEqual(P.formatDate('2026-12-10'), '10 Dec 2026');
  assert.strictEqual(P.formatDate('2026-01-05'), '5 Jan 2026');
  ['', null, undefined, 'x', '2026-02-30', '2026-13-01', '10/12/2026', '2026-1-1', 20261210, '2026-12-10T00:00:00Z', {}, []].forEach((bad) => {
    assert.strictEqual(P.formatDate(bad), '', JSON.stringify(bad));
  });
});

// ---- missing and malformed records ----

test('a missing record is "Not reviewed" with the plain fallback and no invented source or date', () => {
  [undefined, null].forEach((r) => {
    const d = P.describe(r, NOW);
    assert.strictEqual(d.status, 'not-reviewed');
    assert.strictEqual(d.source, null);
    assert.strictEqual(d.lastReviewed, null);
    assert.strictEqual(d.hasRecord, false);
    const html = P.render(r, NOW);
    assert.match(html, /Not reviewed/);
    assert.match(html, /Source: none recorded/);
    assert.match(html, /Review date: none recorded/);
    assert.match(html, /No source or review date has been recorded/);
    assert.ok(!/<time|href=/.test(html));
  });
});

test('records that are not objects never throw and are shown as not reviewed', () => {
  ['text', 5, true, [], [rec()], () => 1, Symbol.iterator].forEach((bad) => {
    let html;
    assert.doesNotThrow(() => { html = P.render(bad, NOW); });
    assert.match(html, /data-provenance="not-reviewed"/);
  });
  assert.ok(P.describe('x', NOW).problems.includes('record is not an object'));
});

test('malformed fields are dropped, listed as problems and never displayed as verified', () => {
  const cases = [
    [{ status: 'approved-by-everyone' }, 'unknown status'],
    [{ lastReviewed: '2026-02-30' }, 'lastReviewed is not a real YYYY-MM-DD date'],
    [{ lastReviewed: '10 Dec 2026' }, 'lastReviewed is not a real YYYY-MM-DD date'],
    [{ lastReviewed: '2031-01-01' }, 'lastReviewed is in the future'],
    [{ lastReviewed: null }, 'source-checked needs a real review date'],
    [{ lastReviewed: undefined }, 'source-checked needs a real review date'],
    [{ source: undefined }, 'source-checked needs a linkable https source'],
    [{ source: null }, 'source-checked needs a linkable https source'],
    [{ source: 'https://example.org' }, 'source is not an object'],
    [{ source: { name: 'x', url: 'http://example.org' } }, 'source link is not a valid https link'],
    [{ source: { name: 'x', url: 'javascript:alert(1)' } }, 'source link is not a valid https link'],
    [{ source: { name: 'x', url: 'https://exa mple.org' } }, 'source link is not a valid https link'],
    [{ source: { name: 'x', url: 42 } }, 'source link is not a valid https link'],
    [{ source: { name: 'x' } }, 'source-checked needs a linkable https source'],
    [{ nextReview: '2026-01-01' }, 'nextReview is not after lastReviewed'],
    [{ nextReview: 'soon' }, 'nextReview is not a real YYYY-MM-DD date']
  ];
  cases.forEach(([over, problem]) => {
    const d = P.describe(rec(over), NOW);
    assert.ok(d.problems.includes(problem), JSON.stringify(over) + ' -> ' + d.problems.join('; '));
    if (/needs|unknown|not an object/.test(problem) && !/nextReview|link is not/.test(problem)) {
      assert.strictEqual(d.status, 'not-reviewed', JSON.stringify(over));
    }
  });
});

test('a claimed review is downgraded when the record does not back it up', () => {
  assert.strictEqual(P.describe(rec(), NOW).status, 'source-checked');
  assert.strictEqual(P.describe(rec({ source: { name: 'x', url: 'ftp://x.org' } }), NOW).status, 'not-reviewed');
  assert.strictEqual(P.describe(rec({ lastReviewed: 'garbage' }), NOW).status, 'not-reviewed');
  const clinical = rec({ status: 'clinical-review' });
  assert.strictEqual(P.describe(clinical, NOW).status, 'not-reviewed', 'no reviewer named');
  assert.ok(P.describe(clinical, NOW).problems.includes('clinical-review needs a named reviewer'));
  assert.strictEqual(P.describe(Object.assign({}, clinical, { reviewer: '   ' }), NOW).status, 'not-reviewed');
  assert.strictEqual(P.describe(Object.assign({}, clinical, { reviewer: 'A. Person, paediatrician' }), NOW).status, 'clinical-review');
});

test('a downgraded record shows no review date and no reviewer', () => {
  const html = P.render(rec({ lastReviewed: 'nope', reviewer: 'Someone, doctor' }), NOW);
  assert.match(html, /Not reviewed/);
  assert.ok(!/Last reviewed|Reviewer:/.test(html));
  assert.match(html, /A source is named but nobody has recorded checking/);
});

test('status not-reviewed ignores any date or reviewer sitting in the record', () => {
  const d = P.describe(rec({ status: 'not-reviewed', reviewer: 'X, nurse' }), NOW);
  assert.strictEqual(d.status, 'not-reviewed');
  assert.strictEqual(d.lastReviewed, null);
  assert.strictEqual(d.reviewer, '');
  assert.ok(!/Last reviewed/.test(P.render(rec({ status: 'not-reviewed' }), NOW)));
});

test('a link with no name uses the host of the link, a name with no link is plain text', () => {
  const unnamed = P.render(rec({ source: { url: 'https://who.int/page' } }), NOW);
  assert.match(unnamed, />who\.int<\/a>/);
  const plain = P.render(rec({ status: 'not-reviewed', source: { name: 'WHO leaflet' } }), NOW);
  assert.match(plain, /WHO leaflet \(no valid link recorded\)/);
  assert.ok(!/<a /.test(plain));
});

// ---- good records ----

test('a source-checked record shows source, dates and honest wording', () => {
  const html = P.render(rec(), NOW);
  assert.match(html, /Checked against its source \(not a clinical review\)/);
  assert.match(html, /<a href="https:\/\/example\.org\/first-aid\/burns" rel="noopener noreferrer">Example Health Authority<\/a>/);
  assert.match(html, /<time datetime="2026-11-20">20 Nov 2026<\/time>/);
  assert.match(html, /<time datetime="2027-05-20">20 May 2027<\/time>/);
  assert.ok(!/overdue/i.test(html));
  assert.ok(!/medically approved|doctor verified|clinically (approved|validated)/i.test(html));
});

test('a clinical review shows the reviewer and uses the checked wording only with a name', () => {
  const html = P.render(rec({ status: 'clinical-review', reviewer: 'A. Person, paediatrician' }), NOW);
  assert.match(html, /Clinical review recorded/);
  assert.match(html, /Reviewer: A\. Person, paediatrician/);
});

// ---- overdue ----

test('reviews past their next-review date, or older than about six months when none is set, are flagged', () => {
  assert.strictEqual(P.describe(rec({ nextReview: '2026-12-01' }), NOW).overdue, true);
  assert.strictEqual(P.describe(rec({ nextReview: '2026-12-11' }), NOW).overdue, false);
  const noNext = { status: 'source-checked', source: { name: 'x', url: 'https://example.org' }, lastReviewed: '2026-01-01' };
  assert.strictEqual(P.describe(noNext, NOW).overdue, true);
  assert.strictEqual(P.describe(Object.assign({}, noNext, { lastReviewed: '2026-09-01' }), NOW).overdue, false);
  const html = P.render(rec({ nextReview: '2026-12-01' }), NOW);
  assert.match(html, /Review overdue/);
  assert.match(html, /data-overdue="true"/);
  assert.match(html, /may have changed at its source/);
  assert.strictEqual(P.describe(undefined, NOW).overdue, false, 'nothing to be overdue when nothing was reviewed');
});

// ---- escaping ----

test('record text is escaped', () => {
  const html = P.render(rec({ source: { name: '<img src=x onerror=1>', url: 'https://example.org/?a=1&b="2"' }, status: 'clinical-review', reviewer: '<b>x</b>, y' }), NOW);
  assert.ok(!/<img|<b>/.test(html));
  assert.match(html, /&lt;img/);
  assert.match(html, /a=1&amp;b=/);
});

// ---- first aid integration ----

test('the first aid page loads provenance.js before firstaid.js and the service worker saves it', () => {
  const html = read('pages/firstaid.html');
  assert.ok(html.indexOf('assets/js/provenance.js') !== -1);
  assert.ok(html.indexOf('assets/js/provenance.js') < html.indexOf('assets/js/firstaid.js'));
  assert.match(read('sw.js'), /'assets\/js\/provenance\.js'/);
  assert.doesNotMatch(read('sw.js'), /CACHE_VERSION = 'v6'/, 'the saved file list changed, so the cache version must change');
});

test('firstaid.js shows provenance under every guide, with a fallback when the script is missing', () => {
  const src = read('assets/js/firstaid.js');
  assert.match(src, /\$\{provenanceFor\(guide\)\}/);
  assert.match(src, /typeof ProvenanceMeta === 'undefined'/);
  // Run the real page script against a tiny fake DOM and check each guide card.
  const cards = [];
  const accordion = {
    set innerHTML(v) { if (v === '') cards.length = 0; },
    appendChild() {}
  };
  const makeCard = () => ({ className: '', set innerHTML(v) { cards.push(v); }, querySelector: () => ({ addEventListener() {}, querySelector: () => ({ classList: { toggle() {} } }) }), classList: { toggle() {} } });
  const fakeInput = { addEventListener() {}, value: '' };
  const listeners = {};
  const document = {
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    getElementById: () => null,
    createElement: makeCard,
    querySelector(sel) {
      if (/hamburger|nav-links/.test(sel)) return null;
      if (/guides-accordion/.test(sel)) return accordion;
      return fakeInput;
    },
    querySelectorAll: () => []
  };
  function run(withModule) {
    cards.length = 0;
    const ctx = { document, console };
    if (withModule) ctx.ProvenanceMeta = P;
    vm.createContext(ctx);
    listeners.DOMContentLoaded = [];
    ctx.document = Object.assign({}, document, { addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); } });
    vm.createContext(ctx);
    vm.runInContext(src, ctx, { filename: 'firstaid.js' });
    listeners.DOMContentLoaded.forEach((fn) => fn());
    return cards.slice();
  }
  const withModule = run(true);
  assert.ok(withModule.length >= 5, 'the page script rendered ' + withModule.length + ' guide cards');
  withModule.forEach((c) => assert.match(c, /data-provenance="not-reviewed"/));
  withModule.forEach((c) => assert.match(c, /Review date: none recorded/));
  const without = run(false);
  assert.ok(without.length >= 5);
  without.forEach((c) => assert.match(c, /could not be shown\. Treat this guide as not reviewed/));
});

test('no first aid guide in firstaid.js claims a review that the register does not record', () => {
  const src = read('assets/js/firstaid.js');
  const withMeta = (src.match(/^\s*provenance:\s*\{/gm) || []).length;
  const doc = read('docs/FIRST_AID_REVIEW_CHECKLIST.md');
  const rows = doc.slice(doc.indexOf('## 6. Article register')).split('\n').filter((l) => /^\|/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
    .filter((c) => c[0] !== 'Article' && !/^-+$/.test(c[0]));
  const reviewed = rows.filter((c) => c[2] !== 'Not reviewed').length;
  assert.strictEqual(withMeta, reviewed, 'guides with a provenance record must match the register rows that are not "Not reviewed"');
});

test('the review status names in the code match the three in the checklist doc', () => {
  const doc = read('docs/FIRST_AID_REVIEW_CHECKLIST.md');
  ['Not reviewed', 'Source-checked', 'Clinician reviewed'].forEach((s) => assert.ok(doc.includes('`' + s + '`'), s));
  assert.deepStrictEqual(Object.keys(P.STATUS_LABELS), ['not-reviewed', 'source-checked', 'clinical-review']);
  assert.match(read('docs/PROVENANCE_METADATA.md'), /clinical-review/);
});
