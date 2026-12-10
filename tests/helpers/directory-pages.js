/**
 * Loads one directory page script (hospitals, doctors, pharmacies, ambulances) against the fake DOM
 * so tests can look at what a visitor would see. Test code only.
 */
'use strict';

const { makeElement, makeDocument, loadScripts, flush } = require('./fake-dom');

const SHARED = [
  'assets/js/request-resilience.js',
  'assets/js/directory-states.js',
  'assets/js/directory-list.js',
  'assets/js/directory-sort.js'
];

// A map box inside its container, like .map-container on the pages.
function mapBox() {
  const parent = makeElement('div');
  const map = makeElement('div');
  parent.appendChild(map);
  return map;
}

function select(value) { const el = makeElement('select'); el.value = value || ''; return el; }
function input(value) { const el = makeElement('input'); el.value = value || ''; return el; }

const LAYOUTS = {
  hospitals: () => ({
    '.hospitals-list': makeElement('div'),
    '.search-box input': input(),
    '.search-box': makeElement('form'),
    '#facility-type': select(), '#location': select(), '#services': select(),
    '#verified-only': Object.assign(makeElement('input'), { checked: false }),
    '#accessibility': select(), '#accessibility-group': Object.assign(makeElement('div'), { hidden: true }),
    '#hours-filter': select(), '#hours-group': Object.assign(makeElement('div'), { hidden: true }),
    '#active-filters': Object.assign(makeElement('div'), { hidden: true }),
    '#filters-panel': makeElement('details'), '#filters-count': makeElement('span'),
    '.btn-filter': makeElement('button'),
    '.sort-options select': select('name'),
    '#directory-status': makeElement('p'),
    '#use-my-location': makeElement('button'),
    '#saved-facilities-list': makeElement('div'),
    '#map': mapBox()
  }),
  doctors: () => ({
    '.doctors-list': makeElement('div'),
    '.search-box input': input(),
    '#specialty': select(), '#location': select(), '#availability': select(),
    '.btn-filter': makeElement('button'),
    '.sort-options select': select('name'),
    '#directory-status': makeElement('p'),
    '#demo-note': makeElement('p')
  }),
  pharmacies: () => ({
    '.pharmacies-list': makeElement('div'),
    '.search-box input': input(),
    '#pharmacy-type': select(), '#location': select(), '#services': select(),
    '.btn-filter': makeElement('button'),
    '.sort-options select': select('name'),
    '#directory-status': makeElement('p'),
    '#demo-note': makeElement('p'),
    '#map': mapBox()
  }),
  ambulances: () => ({
    '.ambulance-list': makeElement('div'),
    '#ambulance-sort': select('name'),
    '.btn-call-911': makeElement('button'),
    '.btn-request': makeElement('button'),
    '#directory-status': makeElement('p'),
    '#demo-note': makeElement('p'),
    '#map': mapBox()
  })
};

const SCRIPTS = {
  hospitals: ['assets/js/storage-schema.js', 'assets/js/saved-facilities.js', 'assets/js/facility-schema.js', 'assets/js/facility-utils.js', 'assets/js/hospitals.js'],
  doctors: ['assets/js/doctors.js'],
  pharmacies: ['assets/js/pharmacies.js'],
  ambulances: ['assets/js/ambulances.js']
};

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}

/**
 * kind: 'hospitals' | 'doctors' | 'pharmacies' | 'ambulances'
 * opts: { fetch, sources (window.ReliefDirectorySources), extraScripts, globals, layout (override selectors), online }
 */
async function openPage(kind, opts) {
  const o = opts || {};
  const els = Object.assign(LAYOUTS[kind](), o.layout || {});
  const doc = makeDocument(els);
  const windowListeners = {};
  const globals = Object.assign({
    document: doc,
    navigator: { onLine: o.online !== false },
    localStorage: o.storage || memoryStorage(),
    fetch: o.fetch,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    ReliefDirectorySources: o.sources,
    alert() {},
    windowListeners,
    addEventListener(type, fn) { (windowListeners[type] = windowListeners[type] || []).push(fn); }
  }, o.globals || {});
  const box = loadScripts(SHARED.concat(o.extraScripts || [], SCRIPTS[kind]), globals);
  box.ReliefResilience.configure({ sleep: () => Promise.resolve(), log: () => {} });
  doc.fireReady();
  await flush(o.flushTimes || 30);
  return { box, doc, els, list: els[Object.keys(els)[0]], flush };
}

function jsonResponse(body, status) {
  const ok = !status || (status >= 200 && status < 300);
  return Promise.resolve({
    ok, status: status || 200,
    headers: { get: () => null },
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body))
  });
}

// The <li> elements a page drew into its list container.
function listItems(list) {
  return require('./fake-dom').find(list, (e) => e.tagName === 'LI');
}

module.exports = { listItems, openPage, jsonResponse, memoryStorage, makeElement };
