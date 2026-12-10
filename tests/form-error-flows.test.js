/**
 * Issue #112: one way of showing form errors on the contact, appointment, sign-in, sign-up, reminder and
 * location forms. These tests drive the real scripts against a small fake page, in the order a keyboard user
 * does it: submit with mistakes, land on the summary or the field, fix it, submit again.
 * Real focus and screen reader output are covered by e2e/form-errors.spec.js (written, not run here).
 *
 * node --test tests/form-error-flows.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FE = require('../assets/js/form-errors.js');
const V = require('../assets/js/form-validators.js');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

// ---- a small fake page ---------------------------------------------------------------------------------------
function makePage(spec) {
  const byId = {};
  let focused = null;
  function el(id, tag, attrs) {
    const e = {
      id, tag: tag || 'div', tagName: (tag || 'div').toUpperCase(), attrs: Object.assign({}, attrs), children: [], hidden: false,
      textContent: '', value: '', checked: false, className: '', style: {}, listeners: {}, nextElementSibling: null,
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); return c; },
      removeChild(c) { this.children = this.children.filter((x) => x !== c); },
      get firstChild() { return this.children[0] || null; },
      focus() { focused = this; },
      addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); },
      fire(name, event) { (this.listeners[name] || []).forEach((fn) => fn(event || { target: this, preventDefault() {} })); },
      type(value) { this.value = value; this.fire('input'); },
      closest() { return null; }
    };
    if (id) byId[id] = e;
    return e;
  }
  spec.forEach((s) => el(s.id, s.tag, s.attrs));
  const doc = {
    byId, getFocused: () => focused,
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => el(null, tag),
    querySelectorAll: (sel) => {
      if (sel === '.error-message') return Object.values(byId).filter((e) => /error-message/.test(e.className));
      return [];
    },
    addEventListener() {}
  };
  return { doc, byId, el };
}

const text = (node) => node.textContent + node.children.map(text).join('');

// ---- the shared helper -----------------------------------------------------------------------------------------

const FIELDS = {
  name: { focusId: 'n', errorId: 'n-err' },
  email: { focusId: 'e', errorId: 'e-err' },
  note: { focusId: 'x', errorId: 'x-err' }
};
const OPTS = { fields: FIELDS, order: ['name', 'email', 'note'], summaryId: 'sum', title: 'Please fix' };
const SPEC = [
  { id: 'n', tag: 'input' }, { id: 'e', tag: 'input', attrs: { 'aria-describedby': 'e-hint' } }, { id: 'x', tag: 'input' },
  { id: 'n-err' }, { id: 'e-err' }, { id: 'x-err' }, { id: 'sum', attrs: { tabindex: '-1' } }, { id: 'box', attrs: { role: 'alert' } }
];

test('showFieldError ties the message to one field and leaves the others and the summary alone', () => {
  const { doc, byId } = makePage(SPEC);
  FE.showFieldError(doc, 'email', 'Enter an email', OPTS);
  assert.strictEqual(byId['e'].getAttribute('aria-invalid'), 'true');
  assert.strictEqual(byId['e'].getAttribute('aria-describedby'), 'e-hint e-err', 'keeps the inline help, adds the error after it');
  assert.strictEqual(byId['e-err'].textContent, 'Enter an email');
  assert.strictEqual(byId['e-err'].hidden, false);
  assert.strictEqual(byId['n'].getAttribute('aria-invalid'), null);
  assert.strictEqual(FE.showFieldError(doc, 'nope', 'x', OPTS), false);
});

test('clearFieldError removes only the error link it added, never the static help', () => {
  const { doc, byId } = makePage(SPEC);
  FE.showFieldError(doc, 'email', 'Enter an email', OPTS);
  FE.clearFieldError(doc, 'email', OPTS);
  assert.strictEqual(byId['e'].getAttribute('aria-invalid'), null);
  assert.strictEqual(byId['e'].getAttribute('aria-describedby'), 'e-hint');
  assert.strictEqual(byId['e-err'].textContent, '');
  assert.strictEqual(byId['e-err'].hidden, true);
});

test('clearing one field shrinks the summary and hides it when nothing is left, without moving focus', () => {
  const { doc, byId } = makePage(SPEC);
  const shown = FE.applyErrors(doc, { name: 'Enter a name', email: 'Enter an email', note: 'Too long' }, OPTS);
  assert.strictEqual(shown.focused, 'summary');
  assert.strictEqual(doc.getFocused(), byId['sum']);
  assert.match(text(byId['sum']), /3 problems/);

  doc.getFocused(); byId['n'].focus();
  FE.clearFieldError(doc, 'name', OPTS);
  assert.match(text(byId['sum']), /2 problems/);
  assert.ok(!/Enter a name/.test(text(byId['sum'])));
  assert.strictEqual(doc.getFocused(), byId['n'], 'clearing never steals focus');

  FE.clearFieldError(doc, 'email', OPTS);
  assert.match(text(byId['sum']), /1 problem\)/);
  FE.clearFieldError(doc, 'note', OPTS);
  assert.strictEqual(byId['sum'].hidden, true);
  assert.strictEqual(byId['sum'].children.length, 0);
});

test('a single mistake sends focus straight to the field, several go to the summary', () => {
  const one = makePage(SPEC);
  assert.strictEqual(FE.applyErrors(one.doc, { email: 'Enter an email' }, OPTS).focused, 'field');
  assert.strictEqual(one.doc.getFocused(), one.byId['e']);
  const two = makePage(SPEC);
  assert.strictEqual(FE.applyErrors(two.doc, { email: 'a', name: 'b' }, OPTS).focused, 'summary');
});

test('bindLiveCorrection: fixing a flagged field clears it as the value is typed; untouched fields are not nagged', () => {
  const { doc, byId } = makePage(SPEC);
  let calls = 0;
  const live = Object.assign({ validate: () => { calls++; return byId['n'].value ? {} : { name: 'Enter a name' }; } }, OPTS);
  assert.strictEqual(FE.bindLiveCorrection(doc, live), 3);

  byId['x'].type('typing in a field nobody flagged');
  assert.strictEqual(calls, 0, 'no validation for a field without an error');

  FE.applyErrors(doc, { name: 'Enter a name' }, OPTS);
  byId['n'].type('');
  assert.strictEqual(byId['n'].getAttribute('aria-invalid'), 'true', 'still wrong, still flagged');
  byId['n'].type('Asha');
  assert.strictEqual(byId['n'].getAttribute('aria-invalid'), null);
  assert.strictEqual(byId['n-err'].textContent, '');
  assert.strictEqual(byId['n'].value, 'Asha', 'the corrected value stays');
});

test('bindLiveCorrection updates the message when the field is still wrong for a new reason, and binds once', () => {
  const { doc, byId } = makePage(SPEC);
  let reason = 'Too short';
  const live = Object.assign({ validate: () => ({ name: reason }) }, OPTS);
  FE.bindLiveCorrection(doc, live);
  assert.strictEqual(FE.bindLiveCorrection(doc, live), 0, 'a second call adds no listeners');
  assert.strictEqual(byId['n'].listeners.input.length, 1);
  FE.applyErrors(doc, { name: 'Enter a name' }, OPTS);
  byId['n'].type('A');
  assert.strictEqual(byId['n-err'].textContent, 'Too short');
  assert.strictEqual(byId['n'].getAttribute('aria-invalid'), 'true');
});

test('showSubmissionError puts the text in the alert box and focuses it; clearSubmissionError hides it', () => {
  const { doc, byId } = makePage(SPEC);
  assert.strictEqual(FE.showSubmissionError(doc, { id: 'box', message: 'Could not send. Your text is still here.' }), true);
  assert.strictEqual(byId['box'].textContent, 'Could not send. Your text is still here.');
  assert.strictEqual(byId['box'].hidden, false);
  assert.strictEqual(byId['box'].getAttribute('tabindex'), '-1');
  assert.strictEqual(doc.getFocused(), byId['box']);
  FE.clearSubmissionError(doc, 'box');
  assert.strictEqual(byId['box'].hidden, true);
  assert.strictEqual(FE.showSubmissionError(doc, { id: 'missing', message: 'x' }), false);
});

// ---- validators ------------------------------------------------------------------------------------------------

test('login rules: both fields are required and the email must look like one', () => {
  assert.deepStrictEqual(Object.keys(V.validateLogin({ email: '', password: '' })).sort(), ['email', 'password']);
  assert.ok(V.validateLogin({ email: 'nobody', password: 'x' }).email);
  assert.deepStrictEqual(V.validateLogin({ email: ' a@b.co ', password: 'x' }), {});
  assert.deepStrictEqual(Object.keys(V.validateLogin()).sort(), ['email', 'password']);
});

test('signup rules: every problem is reported at once, in the wording the old alerts used', () => {
  const all = V.validateSignup({ name: '', email: 'x', password: 'abc', confirm: 'abd', terms: false });
  assert.deepStrictEqual(Object.keys(all).sort(), ['confirm', 'email', 'name', 'password', 'terms']);
  assert.strictEqual(all.confirm, 'Passwords do not match.');
  assert.match(all.password, /at least 6 characters/);
  assert.deepStrictEqual(V.validateSignup({ name: 'Asha', email: 'a@b.co', password: 'abcdef', confirm: 'abcdef', terms: true }), {});
  assert.ok(V.validateSignup({ name: 'N'.repeat(101), email: 'a@b.co', password: 'abcdef', confirm: 'abcdef', terms: true }).name);
});

// ---- keyboard-like flow: sign-up ------------------------------------------------------------------------------

test('sign-up: submit with mistakes, follow the summary to a field, fix it, keep everything else typed', () => {
  const spec = ['signup-name', 'signup-email', 'signup-password', 'signup-confirm-password', 'terms']
    .map((id) => ({ id, tag: 'input' }))
    .concat(['signup-name-error', 'signup-email-error', 'signup-password-error', 'signup-confirm-password-error', 'terms-error'].map((id) => ({ id })))
    .concat([{ id: 'signup-error-summary', attrs: { tabindex: '-1' }, tag: 'div' }]);
  const { doc, byId } = makePage(spec);
  const fields = {
    name: { focusId: 'signup-name', errorId: 'signup-name-error' },
    email: { focusId: 'signup-email', errorId: 'signup-email-error' },
    password: { focusId: 'signup-password', errorId: 'signup-password-error' },
    confirm: { focusId: 'signup-confirm-password', errorId: 'signup-confirm-password-error' },
    terms: { focusId: 'terms', errorId: 'terms-error' }
  };
  const options = { fields, order: ['name', 'email', 'password', 'confirm', 'terms'], summaryId: 'signup-error-summary', title: 'Please fix' };
  const read = () => ({ name: byId['signup-name'].value, email: byId['signup-email'].value, password: byId['signup-password'].value, confirm: byId['signup-confirm-password'].value, terms: byId['terms'].checked });
  FE.bindLiveCorrection(doc, Object.assign({ validate: () => V.validateSignup(read()) }, options));

  // typed: a name and an email with a typo; password and confirm differ; terms not ticked
  byId['signup-name'].value = 'Asha Verma';
  byId['signup-email'].value = 'asha@example';
  byId['signup-password'].value = 'abcdef';
  byId['signup-confirm-password'].value = 'abcdeg';

  const result = FE.applyErrors(doc, V.validateSignup(read()), options);
  assert.strictEqual(result.count, 3);
  assert.strictEqual(result.focused, 'summary');
  assert.strictEqual(doc.getFocused(), byId['signup-error-summary']);
  assert.strictEqual(byId['signup-name'].value, 'Asha Verma', 'valid values stay');
  assert.strictEqual(byId['signup-password'].value, 'abcdef');
  assert.strictEqual(byId['signup-email'].getAttribute('aria-describedby'), 'signup-email-error');
  assert.strictEqual(byId['signup-name'].getAttribute('aria-invalid'), null, 'a good field is not flagged');

  // fix them one by one
  byId['signup-email'].type('asha@example.com');
  assert.strictEqual(byId['signup-email'].getAttribute('aria-invalid'), null);
  assert.match(text(byId['signup-error-summary']), /2 problems/);
  byId['signup-confirm-password'].type('abcdef');
  assert.strictEqual(byId['signup-confirm-password'].getAttribute('aria-invalid'), null);
  byId['terms'].checked = true;
  byId['terms'].fire('change');
  assert.strictEqual(byId['signup-error-summary'].hidden, true, 'nothing left to fix');
  assert.deepStrictEqual(V.validateSignup(read()), {});
  assert.strictEqual(byId['signup-name'].value, 'Asha Verma');
});

// ---- keyboard-like flow: contact form (the real contact.js, run in a vm) ---------------------------------------

function contactPage(values) {
  const { doc, byId, el } = makePage([]);
  const input = (id, tag) => el(id, tag);
  const f = { name: input('name', 'input'), email: input('email', 'input'), message: input('message', 'textarea'), consent: input('consent', 'input') };
  const err = { name: el('name-error'), email: el('email-error'), message: el('message-error'), consent: el('consent-error') };
  Object.keys(err).forEach((k) => { err[k].className = 'error-message'; err[k].hidden = true; });
  f.name.nextElementSibling = err.name;
  f.email.nextElementSibling = err.email;
  f.message.nextElementSibling = err.message;
  f.consent.nextElementSibling = { nextElementSibling: err.consent };
  const summary = el('contact-error-summary', 'div', { tabindex: '-1' });
  summary.hidden = true;
  const submit = el('send', 'button', { type: 'submit' });
  const form = el('contactForm', 'form');
  form.elements = { name: f.name, email: f.email, message: f.message, consent: f.consent, subject: { value: '' } };
  form.querySelector = () => submit;
  Object.assign(doc, { querySelector: () => null });
  f.name.value = values.name; f.email.value = values.email; f.message.value = values.message; f.consent.checked = !!values.consent;
  const context = { document: doc, window: { ReliefFormErrors: FE }, console };
  vm.createContext(context);
  vm.runInContext(read('assets', 'js', 'contact.js'), context);
  let sent = 0;
  vm.runInContext('submitContactForm = () => { globalThis.__sent = (globalThis.__sent || 0) + 1; }', context);
  return { doc, byId, f, err, form, summary, sent: () => context.__sent || 0 };
}

test('contact: an invalid submit marks every wrong field, explains, focuses the summary and sends nothing', () => {
  const p = contactPage({ name: '', email: 'nope', message: 'short', consent: false });
  p.form.fire('submit', { preventDefault() {} });
  assert.strictEqual(p.sent(), 0);
  for (const id of ['name', 'email', 'message', 'consent']) {
    assert.strictEqual(p.byId[id].getAttribute('aria-invalid'), 'true', id);
    assert.strictEqual(p.byId[id].getAttribute('aria-describedby'), id + '-error', id);
    assert.ok(p.byId[id + '-error'].textContent.length > 5, id + ' has a message');
  }
  assert.strictEqual(p.byId['contact-error-summary'].hidden, false);
  assert.match(text(p.byId['contact-error-summary']), /4 problems/);
  assert.strictEqual(p.doc.getFocused(), p.byId['contact-error-summary']);
});

test('contact: with one mistake, focus goes to that field; correcting it clears the message and the next submit sends', () => {
  const p = contactPage({ name: 'Asha Verma', email: 'asha@example.com', message: 'Hello, I would like to volunteer.', consent: false });
  p.form.fire('submit', { preventDefault() {} });
  assert.strictEqual(p.doc.getFocused(), p.byId['consent']);
  assert.strictEqual(p.byId['consent-error'].textContent, 'You must agree to the privacy policy');
  assert.strictEqual(p.byId['name'].getAttribute('aria-invalid'), null);

  p.f.consent.checked = true;
  p.f.consent.fire('change');
  assert.strictEqual(p.byId['consent'].getAttribute('aria-invalid'), null);
  assert.strictEqual(p.byId['consent-error'].textContent, '');
  assert.strictEqual(p.f.message.value, 'Hello, I would like to volunteer.', 'typed text stays');

  p.form.fire('submit', { preventDefault() {} });
  assert.strictEqual(p.sent(), 1);
});

test('contact: leaving a field (blur) flags just that field, ties it to its message, and typing fixes it', () => {
  const p = contactPage({ name: '', email: '', message: '', consent: false });
  p.f.email.value = 'bad';
  p.f.email.fire('blur');
  assert.strictEqual(p.byId['email'].getAttribute('aria-invalid'), 'true');
  assert.strictEqual(p.byId['email-error'].textContent, 'Please enter a valid email address');
  assert.strictEqual(p.byId['name'].getAttribute('aria-invalid'), null, 'other fields are not flagged by a blur');
  p.f.email.type('good@example.com');
  assert.strictEqual(p.byId['email'].getAttribute('aria-invalid'), null);
  assert.strictEqual(p.byId['email-error'].textContent, '');
});

// ---- the pages --------------------------------------------------------------------------------------------------

function ids(html) { return new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])); }

test('contact, login and sign-up pages: novalidate, error elements and summaries exist with the ids the scripts use', () => {
  const pages = {
    'contact.html': ['name-error', 'email-error', 'message-error', 'consent-error', 'contact-error-summary'],
    'login.html': ['login-email-error', 'login-password-error', 'login-error-summary'],
    'signup.html': ['signup-name-error', 'signup-email-error', 'signup-password-error', 'signup-confirm-password-error', 'terms-error', 'signup-error-summary']
  };
  for (const [file, expected] of Object.entries(pages)) {
    const html = read('pages', file);
    const have = ids(html);
    for (const id of expected) assert.ok(have.has(id), `${file} needs #${id}`);
    assert.match(html, /<form [^>]*novalidate/, file);
    for (const summary of expected.filter((i) => /summary/.test(i))) {
      assert.match(html, new RegExp('id="' + summary + '"[^>]*role="alert"[^>]*tabindex="-1"[^>]*hidden'), file);
    }
    assert.match(html, /assets\/css\/form-errors\.css/, file);
    assert.ok(html.indexOf('form-errors.js') > -1, file);
  }
  for (const file of ['login.html', 'signup.html']) {
    const html = read('pages', file);
    assert.ok(html.indexOf('form-validators.js') > -1 && html.indexOf('form-validators.js') < html.indexOf(file === 'login.html' ? 'login.js' : 'signup.js'), file);
  }
  const contact = read('pages', 'contact.html');
  assert.ok(contact.indexOf('form-errors.js') < contact.indexOf('assets/js/contact.js'));
});

test('every required field on those forms says so to assistive technology and names its purpose', () => {
  for (const file of ['contact.html', 'login.html', 'signup.html']) {
    const html = read('pages', file);
    for (const tag of html.match(/<(input|textarea)\b[^>]*\brequired\b[^>]*>/g) || []) {
      assert.match(tag, /aria-required="true"/, file + ': ' + tag);
    }
  }
  assert.match(read('pages', 'contact.html'), /id="email"[^>]*autocomplete="email"/);
  assert.match(read('pages', 'contact.html'), /id="name"[^>]*autocomplete="name"/);
});

test('inline help is tied to the field: the contact hints are in aria-describedby ahead of the error', () => {
  const html = read('pages', 'contact.html');
  assert.match(html, /id="email"[^>]*aria-describedby="email-hint"/);
  assert.match(html, /id="message"[^>]*aria-describedby="message-hint"/);
  assert.match(html, /id="email-hint"/);
  assert.match(html, /id="message-hint"/);
});

test('the login and signup scripts keep their server-refusal alert and only clear their own marks', () => {
  for (const file of ['login.js', 'signup.js']) {
    const src = read('assets', 'js', file);
    assert.match(src, /role', type === 'danger' \? 'alert' : 'status'/);
    assert.match(src, /aria-describedby="' \+ FORM_MESSAGE_ID/);
    assert.match(src, /bindLiveCorrection/);
    assert.match(src, /FE\.applyErrors\(document, problems, checkOptions\)/);
  }
});

test('appointment and reminder forms re-check a flagged field as it is corrected', () => {
  assert.match(read('assets', 'js', 'appointments.js'), /bindLiveCorrection\(document/);
  assert.match(read('assets', 'js', 'dashboard.js'), /FE\.bindLiveCorrection\(document/);
});

test('location panel: a refused place marks the field, a GPS failure does not, typing clears it', () => {
  const src = read('assets', 'js', 'location-panel.js');
  assert.match(src, /showError\(err && err\.reason \? err\.message : RL\.messageFor\('notfound'\), true\)/);
  assert.match(src, /showError\(err && err\.reason \? err\.message : RL\.messageFor\('unavailable'\), false\)/);
  assert.match(src, /input\.addEventListener\('input', clearError\)/);
  assert.match(src, /id="location-error" class="location-error" role="alert"/);
  assert.match(src, /aria-describedby="location-error"/);
});

test('form-errors.css makes the message visible (auth.css hid it with opacity 0) and does not rely on colour alone', () => {
  const css = read('assets', 'css', 'form-errors.css');
  assert.match(css, /\.form-group \.error-message:not\(:empty\)\s*\{\s*opacity:\s*1/);
  assert.match(css, /\[aria-invalid="true"\][\s\S]*border-width:\s*2px/);
  assert.match(css, /\.error-summary:focus/);
});
