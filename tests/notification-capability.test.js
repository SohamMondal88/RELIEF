/**
 * Tests for Issue #92: reminder delivery capability and notification permission state.
 * Uses a fake Notification object for every permission state. Nothing here touches a real
 * browser or asks for a real permission.
 *
 * node --test tests/notification-capability.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const NP = require('../assets/js/notification-prefs.js');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

function memoryStorage(initial) {
  const data = Object.assign({}, initial);
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); }
  };
}

/** A fake window.Notification. opts: answer, noRequest, constructorThrows. */
function fakeNotification(permission, opts) {
  const o = opts || {};
  const state = { shown: [], asked: 0 };
  function Fake(title, init) {
    if (o.constructorThrows) throw new TypeError('Illegal constructor');
    state.shown.push({ title, body: init && init.body });
  }
  Fake.permission = permission;
  Fake.state = state;
  if (o.noRequest !== true) {
    Fake.requestPermission = function () {
      state.asked += 1;
      Fake.permission = o.answer || 'granted';
      return Promise.resolve(Fake.permission);
    };
  }
  return Fake;
}

const ON = { browser: true, showDetails: false };
const OFF = { browser: false, showDetails: false };
const due = [{ id: 'r1', medicine: 'Metformin 500mg', time: '08:00', instructions: 'private note' }];

// ---------------------------------------------------------------------------
// The four states, and the one in between
// ---------------------------------------------------------------------------

const CASES = [
  ['no Notification object', undefined, ON, 'unsupported', 'Not supported'],
  ['an object without permission', {}, ON, 'unsupported', 'Not supported'],
  ['permission still "default" and cannot be asked (no requestPermission)', fakeNotification('default', { noRequest: true }), ON, 'unsupported', 'Not supported'],
  ['permission default, preference off', fakeNotification('default'), OFF, 'not-requested', 'Not requested'],
  ['permission default, preference on', fakeNotification('default'), ON, 'not-requested', 'Not requested'],
  ['permission denied, preference on', fakeNotification('denied'), ON, 'denied', 'Denied'],
  ['permission denied, preference off', fakeNotification('denied'), OFF, 'denied', 'Denied'],
  ['permission granted, preference on', fakeNotification('granted'), ON, 'enabled', 'Enabled'],
  ['permission granted, preference off', fakeNotification('granted'), OFF, 'allowed-off', 'Allowed, turned off']
];

CASES.forEach(([name, N, prefs, state, label]) => {
  test('[state] ' + name + ' -> ' + state, () => {
    const cap = NP.getCapability(prefs, N);
    assert.strictEqual(cap.state, state);
    assert.strictEqual(cap.label, label);
    assert.ok(cap.message.length > 30);
  });

  test('[always true] ' + name + ': reminders stay on the page, nothing is guaranteed, and the open-page limit is stated', () => {
    const cap = NP.getCapability(prefs, N);
    assert.strictEqual(cap.inPage, true);
    assert.strictEqual(cap.whileOpenOnly, true);
    assert.strictEqual(cap.guaranteed, false);
    assert.strictEqual(cap.limit, NP.DELIVERY_LIMIT);
    assert.match(cap.limit, /only while this dashboard is open in a browser tab/);
    assert.match(cap.limit, /late or missed/);
    assert.match(cap.limit, /Do not rely on RELIEF alone/);
  });

  test('[no prompt] ' + name + ': describing the state never asks the browser', () => {
    NP.getCapability(prefs, N);
    if (N && N.state) assert.strictEqual(N.state.asked, 0);
  });
});

test('[state] only "not requested" offers to ask, and the message says a click does it', () => {
  CASES.forEach(([, N, prefs, state]) => {
    assert.strictEqual(NP.getCapability(prefs, N).canRequest, state === 'not-requested', state);
  });
  assert.match(NP.getCapability(OFF, fakeNotification('default')).message, /only when you press the button/);
});

test('[state] an insecure (non-https) page is unsupported and says why', () => {
  const cap = NP.getCapability(ON, fakeNotification('default'), { isSecureContext: false });
  assert.strictEqual(cap.state, 'unsupported');
  assert.match(cap.message, /secure \(https\)/);
  assert.strictEqual(NP.getCapability(ON, fakeNotification('granted'), { isSecureContext: true }).state, 'enabled');
  assert.strictEqual(NP.getCapability(ON, undefined, { isSecureContext: false }).state, 'unsupported');
});

test('[state] "enabled" never promises delivery', () => {
  const msg = NP.getCapability(ON, fakeNotification('granted')).message;
  assert.match(msg, /not a guarantee/);
  assert.ok(!/will (always )?(be shown|appear|remind)|guaranteed to|never miss/i.test(msg));
  Object.keys(NP.CAPABILITY_LABELS).forEach((s) => {
    const text = CASES.filter((c) => c[3] === s).map((c) => NP.getCapability(c[2], c[1]).message).join(' ');
    assert.ok(!/will (always )?remind you|never miss|guaranteed to|you will be notified/i.test(text), s);
  });
});

test('[state] denied says which setting to change and does not blame the user', () => {
  const msg = NP.getCapability(ON, fakeNotification('denied')).message;
  assert.match(msg, /browser settings/);
  assert.match(msg, /will not ask again/);
  assert.ok(!/you (denied|refused|blocked)/i.test(msg));
});

test('[state] unknown permission strings do not look enabled', () => {
  const cap = NP.getCapability(ON, { permission: 'weird', requestPermission() {} });
  assert.notStrictEqual(cap.state, 'enabled');
});

test('[state] bad preference values are off', () => {
  [null, undefined, 'yes', 5, { browser: 'true' }].forEach((p) => {
    assert.strictEqual(NP.getCapability(p, fakeNotification('granted')).state, 'allowed-off', JSON.stringify(p));
  });
});

test('[state] a browser that allowed notifications but would not show one is reported as such', () => {
  const N = fakeNotification('granted', { constructorThrows: true });
  const result = NP.deliver(due, N, ON);
  assert.strictEqual(result.browser, 'failed');
  assert.strictEqual(result.inApp.length, 1, 'the on-page reminder survives');
  const cap = NP.getCapability(ON, N, { lastDelivery: result.browser });
  assert.strictEqual(cap.state, 'enabled');
  assert.strictEqual(cap.deliveryFailed, true);
  assert.match(cap.message, /would not show one/);
  assert.strictEqual(NP.getCapability(ON, N, { lastDelivery: 'sent' }).deliveryFailed, false);
  assert.strictEqual(NP.getCapability(OFF, N, { lastDelivery: 'failed' }).deliveryFailed, false);
});

// ---------------------------------------------------------------------------
// Asking only after a user action
// ---------------------------------------------------------------------------

test('[consent] not requested -> the click asks once -> enabled', async () => {
  const N = fakeNotification('default', { answer: 'granted' });
  const store = memoryStorage();
  assert.strictEqual(NP.getCapability(NP.loadPrefs(store), N).state, 'not-requested');
  assert.strictEqual(N.state.asked, 0);

  const result = await NP.enableBrowserNotifications(N, store);
  assert.strictEqual(N.state.asked, 1);
  assert.strictEqual(NP.getCapability(result.prefs, N).state, 'enabled');
});

test('[consent] not requested -> the click is answered no -> denied, and RELIEF is not switched on', async () => {
  const N = fakeNotification('default', { answer: 'denied' });
  const store = memoryStorage();
  const result = await NP.enableBrowserNotifications(N, store);
  assert.strictEqual(NP.getCapability(result.prefs, N).state, 'denied');
  assert.strictEqual(NP.loadPrefs(store).browser, false);
});

test('[consent] the prompt is dismissed -> still not requested', async () => {
  const N = fakeNotification('default', { answer: 'default' });
  const result = await NP.enableBrowserNotifications(N, memoryStorage());
  assert.strictEqual(NP.getCapability(result.prefs, N).state, 'not-requested');
});

test('[consent] denied: pressing the button again does not ask', async () => {
  const N = fakeNotification('denied');
  await NP.enableBrowserNotifications(N, memoryStorage());
  assert.strictEqual(N.state.asked, 0);
});

test('[consent] turning off while the browser still allows gives "allowed, turned off"', async () => {
  const N = fakeNotification('granted');
  const store = memoryStorage();
  await NP.enableBrowserNotifications(N, store);
  const off = NP.disableBrowserNotifications(N, store);
  assert.strictEqual(NP.getCapability(off.prefs, N).state, 'allowed-off');
});

test('[consent] the browser permission changing under the page is picked up on the next look', () => {
  const N = fakeNotification('granted');
  assert.strictEqual(NP.getCapability(ON, N).state, 'enabled');
  N.permission = 'denied';
  assert.strictEqual(NP.getCapability(ON, N).state, 'denied');
});

test('[consent] only the click handler of the page asks for permission', () => {
  const dir = path.join(ROOT, 'assets', 'js');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  const askers = files.filter((f) => /requestPermission\s*\(/.test(read('assets', 'js', f)));
  assert.deepStrictEqual(askers, ['notification-prefs.js']);

  const pageCalls = [];
  ['pages', ''].forEach((d) => {
    fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.html')).forEach((f) => {
      if (/requestPermission/.test(read(d, f))) pageCalls.push(f);
    });
  });
  assert.deepStrictEqual(pageCalls, [], 'no page may ask for permission in an inline script');

  const dash = read('assets', 'js', 'dashboard.js');
  assert.strictEqual((dash.match(/enableBrowserNotifications\(/g) || []).length, 1);
  assert.match(dash, /notifyBtn\?\.addEventListener\('click', \(\) => \{\s*NP\.enableBrowserNotifications/);
  assert.ok(!/Notification\.requestPermission/.test(dash));
});

// ---------------------------------------------------------------------------
// Reminders stay visible without permission
// ---------------------------------------------------------------------------

[
  ['unsupported', undefined],
  ['not requested', fakeNotification('default')],
  ['denied', fakeNotification('denied')],
  ['allowed, off', fakeNotification('granted')]
].forEach(([name, N]) => {
  test('[visible] ' + name + ': a due reminder still gets its on-page message and no notification is shown', () => {
    const result = NP.deliver(due, N, OFF);
    assert.strictEqual(result.inApp.length, 1);
    assert.match(result.inApp[0], /Metformin 500mg/);
    assert.strictEqual(result.browser, 'skipped');
    if (N) assert.strictEqual(N.state.shown.length, 0);
  });
});

test('[visible] enabled: the on-page message is there as well as the notification', () => {
  const N = fakeNotification('granted');
  const result = NP.deliver(due, N, ON);
  assert.strictEqual(result.browser, 'sent');
  assert.strictEqual(result.inApp.length, 1);
  assert.ok(!/private note/.test(N.state.shown[0].body), 'notes never go into a notification');
});

// ---------------------------------------------------------------------------
// The "only while open" statement is true: there is no background delivery
// ---------------------------------------------------------------------------

test('[truth] no script or service worker can deliver a reminder in the background', () => {
  const sources = fs.readdirSync(path.join(ROOT, 'assets', 'js')).filter((f) => f.endsWith('.js'))
    .map((f) => ({ file: f, src: read('assets', 'js', f) }));
  sources.push({ file: 'sw.js', src: read('sw.js') });
  const banned = [/showNotification\s*\(/, /pushManager/i, /PushManager/, /periodicSync/i, /SyncManager/, /addEventListener\(\s*['"](push|sync|periodicsync|notificationclick)['"]/, /NotificationTrigger/, /showTrigger/];
  sources.forEach(({ file, src }) => {
    banned.forEach((re) => assert.ok(!re.test(src), file + ' now has ' + re + ': update NP.DELIVERY_LIMIT, the docs and this test before shipping background delivery'));
  });
});

test('[truth] the dashboard checks reminders with a timer that lives in the page', () => {
  const dash = read('assets', 'js', 'dashboard.js');
  assert.match(dash, /setInterval\(checkDue, \d+\)/);
  assert.match(read('assets', 'js', 'reminders.js'), /only fire while this dashboard is open in a tab/);
});

// ---------------------------------------------------------------------------
// Page and docs
// ---------------------------------------------------------------------------

test('[page] the dashboard shows the state and the limit, and loads the capability style', () => {
  const html = read('pages', 'dashboard.html');
  assert.match(html, /id="notify-capability"/);
  assert.match(html, /id="notify-capability-text"/);
  assert.match(html, /id="notify-limit"/);
  assert.match(html, /assets\/css\/notify-capability\.css/);
  assert.ok(html.indexOf('notification-prefs.js') < html.indexOf('dashboard.js'));
  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'css', 'notify-capability.css')));
});

test('[page] dashboard.js renders the capability with the secure-context flag and the last delivery result', () => {
  const dash = read('assets', 'js', 'dashboard.js');
  assert.match(dash, /NP\.getCapability\(prefs, window\.Notification, \{ isSecureContext: window\.isSecureContext, lastDelivery \}\)/);
  assert.match(dash, /notifyLimit\.textContent = cap\.limit/);
  assert.match(dash, /lastDelivery = result\.browser/);
});

test('[page] the up-front explanation says RELIEF has to stay open', () => {
  assert.match(NP.EXPLANATION, /as long as RELIEF is still open in a browser tab/);
  assert.match(NP.EXPLANATION, /always appear on this page/);
});

test('[docs] REMINDER_NOTIFICATIONS.md describes the states, the limit and the no-background rule', () => {
  const doc = read('docs', 'REMINDER_NOTIFICATIONS.md');
  ['Not supported', 'Not requested', 'Denied', 'Enabled', 'Allowed, turned off'].forEach((l) => assert.ok(doc.includes(l), l));
  assert.match(doc, /Delivery limits/);
  assert.match(doc, /not a guarantee/i);
  assert.match(doc, /notification-capability\.test\.js/);
});

test('[copy] none of the new text gives dosage advice', () => {
  const text = [NP.DELIVERY_LIMIT].concat(CASES.map((c) => NP.getCapability(c[2], c[1]).message)).join(' ');
  assert.ok(!/\b(dose|dosage|mg)\b/i.test(text));
});
