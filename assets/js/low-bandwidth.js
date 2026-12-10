/**
 * Relief - low-data mode (Issue #50).
 *
 * A switch for slow connections and low-end phones. When it is on:
 *   - animations, transitions and smooth scrolling are off, and the home page splash screen (and the
 *     1.8 MB animated GIF behind it) is skipped;
 *   - decorative pictures (hero photo, partner logos, app mock-ups, testimonial photos) and the map are
 *     hidden. The map comes back with one button, so no map tiles are requested until someone asks.
 * What it never touches: the Emergency SOS button and dialog, the call links, the facility lists and search,
 * the forms. Everything essential is plain HTML and text, so nothing critical waits for a picture.
 *
 * Who decides, in this order:
 *   1. the person's choice, kept in one small localStorage key ("on" or "off"), see docs/LOW_BANDWIDTH_MODE.md;
 *   2. the browser's Save-Data hint (navigator.connection.saveData) when there is no choice;
 *   3. otherwise the mode is off.
 * An explicit "off" beats Save-Data. Deleting the user's data on the dashboard removes the key.
 *
 * This file is loaded from <head> (before the body is parsed) so the class and the rules are in place before
 * the browser decides which images to fetch. It has no dependencies and works without the rest of the site.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else {
    root.ReliefLowBandwidth = factory();
    root.ReliefLowBandwidth.boot(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var KEY = 'relief_low_bandwidth';
  var CLASS_NAME = 'relief-lowdata';
  var STYLE_ID = 'relief-lowdata-style';

  /**
   * The rules for low-data mode. Everything is under html.relief-lowdata, so with the mode off none of it
   * applies. There is deliberately no rule for the SOS button, call links, lists, search or forms.
   */
  var CSS = [
    // Less work for the CPU and no motion. (prefers-reduced-motion is honoured separately by the site's own CSS.)
    'html.relief-lowdata *,html.relief-lowdata *::before,html.relief-lowdata *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}',
    // Home page splash: skipped, so its animated GIF is never requested (main.js shows the page at once).
    'html.relief-lowdata .splash-screen{display:none!important}',
    // Decorative pictures. Logos in the header and the small security badges stay.
    'html.relief-lowdata img[src*="hero-image"],html.relief-lowdata img[src*="partner"],html.relief-lowdata img[src*="app-screens"],html.relief-lowdata img[src*="/team/"],html.relief-lowdata img[src*="app-store"],html.relief-lowdata img[src*="google-play"],html.relief-lowdata img[src^="http"]{display:none!important}',
    'html.relief-lowdata .hero-image,html.relief-lowdata .app-image{display:none!important}',
    // The Leaflet map (hospitals, pharmacies, ambulances): heavy and not needed to find a facility. With the box
    // hidden Leaflet measures it as empty and requests no tiles. It comes back with the "Show map" button.
    'html.relief-lowdata .map-container:has(> #map):not(.relief-map-shown){display:none!important}',
    // The small controls this file adds.
    '.relief-lowdata-control{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:12px 0;font-size:.9rem}',
    '.relief-lowdata-control button,.relief-map-toggle{min-height:44px;padding:8px 14px;border:2px solid currentColor;border-radius:8px;background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer}',
    '.relief-lowdata-control button:focus-visible,.relief-map-toggle:focus-visible{outline:3px solid #1d4ed8;outline-offset:2px}',
    '.relief-lowdata-control [aria-pressed="true"]{background:#0b5a3c;border-color:#0b5a3c;color:#fff}',
    '.relief-lowdata-status{opacity:.9}'
  ].join('\n');

  // ---- who decides ----------------------------------------------------------------------------------

  function readPreference(storage) {
    try {
      var value = storage && storage.getItem(KEY);
      return value === 'on' || value === 'off' ? value : null;
    } catch (e) {
      return null;
    }
  }

  /** value: 'on', 'off', or null to go back to following the browser. Returns false if storage refused. */
  function writePreference(storage, value) {
    try {
      if (value === 'on' || value === 'off') storage.setItem(KEY, value);
      else storage.removeItem(KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  function saveDataHint(nav) {
    var connection = nav && (nav.connection || nav.mozConnection || nav.webkitConnection);
    return !!(connection && connection.saveData === true);
  }

  /** { enabled, source: 'user' | 'browser' | 'default' } */
  function resolveMode(preference, saveData) {
    if (preference === 'on') return { enabled: true, source: 'user' };
    if (preference === 'off') return { enabled: false, source: 'user' };
    if (saveData) return { enabled: true, source: 'browser' };
    return { enabled: false, source: 'default' };
  }

  // ---- applying it ----------------------------------------------------------------------------------

  function apply(doc, enabled) {
    var html = doc && doc.documentElement;
    if (!html) return;
    if (enabled) html.classList.add(CLASS_NAME);
    else html.classList.remove(CLASS_NAME);
    if (html.setAttribute) html.setAttribute('data-lowdata', enabled ? 'on' : 'off');
  }

  function ensureStyle(doc) {
    if (!doc || (doc.getElementById && doc.getElementById(STYLE_ID))) return;
    var style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  function getStorage(win) {
    try { return win.localStorage || null; } catch (e) { return null; }
  }

  function currentMode(win) {
    return resolveMode(readPreference(getStorage(win)), saveDataHint(win.navigator));
  }

  // ---- text (translated when i18n.js is on the page) ------------------------------------------------

  var TEXT = {
    'lowdata.label': 'Low-data mode',
    'lowdata.on': 'On',
    'lowdata.off': 'Off',
    'lowdata.explain.on': 'Animations are off, decorative pictures and the map are hidden. SOS, search, calls and forms work as usual.',
    'lowdata.explain.browser': 'Your browser asked to save data, so this is on. You can turn it off here.',
    'lowdata.explain.off': 'Turn this on if the connection is slow or your phone is old. It saves data and battery.',
    'lowdata.map.show': 'Show map',
    'lowdata.map.hide': 'Hide map'
  };

  function say(win, key) {
    var i18n = win.ReliefI18n;
    if (i18n && typeof i18n.t === 'function') return i18n.t(key, TEXT[key]);
    return TEXT[key];
  }

  // ---- the controls ---------------------------------------------------------------------------------

  function describe(win, mode) {
    var key = mode.enabled ? (mode.source === 'browser' ? 'lowdata.explain.browser' : 'lowdata.explain.on') : 'lowdata.explain.off';
    return say(win, key);
  }

  function renderControl(win, control) {
    var mode = currentMode(win);
    var button = control.querySelector('button');
    var status = control.querySelector('.relief-lowdata-status');
    button.setAttribute('aria-pressed', mode.enabled ? 'true' : 'false');
    button.textContent = say(win, 'lowdata.label') + ': ' + say(win, mode.enabled ? 'lowdata.on' : 'lowdata.off');
    status.textContent = describe(win, mode);
    return mode;
  }

  function buildControl(win) {
    var doc = win.document;
    if (doc.getElementById('relief-lowdata-control')) return null;
    var host = doc.querySelector('footer .footer-bottom') || doc.querySelector('footer');
    if (!host) return null;

    var control = doc.createElement('div');
    control.id = 'relief-lowdata-control';
    control.className = 'relief-lowdata-control';
    control.setAttribute('role', 'group');
    control.setAttribute('aria-label', say(win, 'lowdata.label'));

    var button = doc.createElement('button');
    button.type = 'button';
    button.id = 'relief-lowdata-toggle';
    var status = doc.createElement('span');
    status.className = 'relief-lowdata-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    control.appendChild(button);
    control.appendChild(status);
    host.appendChild(control);

    button.addEventListener('click', function () {
      var now = currentMode(win);
      // A deliberate choice is always saved, so "off" wins over the browser's hint on the next visit too.
      writePreference(getStorage(win), now.enabled ? 'off' : 'on');
      apply(doc, currentMode(win).enabled);
      renderControl(win, control);
    });

    renderControl(win, control);
    return control;
  }

  // The map is hidden in low-data mode. One button brings it back; Leaflet then measures it and loads tiles.
  function buildMapToggle(win) {
    var doc = win.document;
    // Needs :has() to hide the box before scripts run. Without it the map simply stays visible, no button.
    var canHide = !!(win.CSS && typeof win.CSS.supports === 'function' && win.CSS.supports('selector(:has(*))'));
    var map = canHide ? doc.querySelector('.map-container') : null;
    if (!map || !map.querySelector('#map') || doc.getElementById('relief-map-toggle')) return null;
    var button = doc.createElement('button');
    button.type = 'button';
    button.id = 'relief-map-toggle';
    button.className = 'relief-map-toggle';
    button.setAttribute('aria-controls', 'map');
    button.setAttribute('aria-expanded', 'false');
    map.parentNode.insertBefore(button, map);

    function paint() {
      var shown = map.classList.contains('relief-map-shown');
      button.setAttribute('aria-expanded', shown ? 'true' : 'false');
      button.textContent = say(win, shown ? 'lowdata.map.hide' : 'lowdata.map.show');
      // Only offered while the mode is on; with it off the map is simply there.
      button.hidden = !win.document.documentElement.classList.contains(CLASS_NAME);
    }

    button.addEventListener('click', function () {
      map.classList.toggle('relief-map-shown');
      paint();
      // Leaflet re-measures its box on a window resize, then fetches the tiles for what is visible.
      if (typeof win.dispatchEvent === 'function' && typeof win.Event === 'function') win.dispatchEvent(new win.Event('resize'));
    });
    paint();
    return { button: button, paint: paint };
  }

  function boot(win) {
    if (!win || !win.document || win.__reliefLowBandwidthBooted) return;
    win.__reliefLowBandwidthBooted = true;
    var doc = win.document;

    // 1. Before the body is parsed: class and rules, so the browser never decides to fetch the hidden things.
    ensureStyle(doc);
    apply(doc, currentMode(win).enabled);

    // 2. Once there is a page: the switch, the map button, and keeping them in step with deleted data.
    function ready() {
      var control = buildControl(win);
      var mapToggle = buildMapToggle(win);
      doc.addEventListener('relief:data-deleted', function () {
        apply(doc, currentMode(win).enabled);
        var c = doc.getElementById('relief-lowdata-control');
        if (c) renderControl(win, c);
        if (mapToggle) mapToggle.paint();
      });
      if (control) {
        control.querySelector('button').addEventListener('click', function () { if (mapToggle) mapToggle.paint(); });
      }
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', ready);
    else ready();
  }

  return {
    KEY: KEY,
    CLASS_NAME: CLASS_NAME,
    CSS: CSS,
    TEXT: TEXT,
    readPreference: readPreference,
    writePreference: writePreference,
    saveDataHint: saveDataHint,
    resolveMode: resolveMode,
    apply: apply,
    boot: boot
  };
});
