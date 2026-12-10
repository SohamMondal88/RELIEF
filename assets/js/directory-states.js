/**
 * One loading / empty / no-match / error pattern for the four healthcare directories
 * (hospitals, doctors, pharmacies, ambulances). Issue #85.
 *
 *   loading   the list is being fetched (role=status)
 *   empty     the source answered and holds no records. This is NOT "nothing nearby".
 *   no-match  there are records, but the search or filters leave none
 *   error     the list could not be loaded or read (role=alert, retry when a retry can help)
 *
 * Built on ReliefResilience.renderState (request-resilience.js) when it is loaded, so the
 * markup and wording of failures match the rest of the site. The emergency number is
 * never inside the state box and never needs a sign-in or a location: the states add a
 * plain tel: link next to the box, and pages keep their own emergency actions outside
 * the list container.
 *
 * Pure parts (describe, classifyResult, wording) work without a DOM and are tested with node:test.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DirectoryStates = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EMERGENCY_NUMBER = '112';
  var EMERGENCY_TEXT = 'Call ' + EMERGENCY_NUMBER + ' for an emergency';

  // Plural nouns used in the wording for each directory.
  var NOUNS = {
    hospitals: 'facilities',
    doctors: 'doctors',
    pharmacies: 'pharmacies',
    ambulances: 'ambulance services'
  };

  function nounFor(kind, override) {
    return override || NOUNS[kind] || 'results';
  }

  function resilience(opts) {
    if (opts && opts.resilience) return opts.resilience;
    if (typeof ReliefResilience !== 'undefined') return ReliefResilience; // eslint-disable-line no-undef
    return null;
  }

  /** The note shown on pages that list sample records. Never worded as live or verified. */
  function demoNotice(kind, noun) {
    return 'Sample listings for demonstration only. These are not real ' + nounFor(kind, noun) +
      ', nothing here has been checked, and phone numbers, hours and details are made up.';
  }

  /**
   * What each state says, as plain data.
   * opts: { noun, error (anything classify() accepts), hasFilters, resilience }
   * Returns { state, role, title, message, retry, emergencyLink }.
   */
  function describe(state, opts) {
    var o = opts || {};
    var noun = nounFor(o.kind, o.noun);
    var R = resilience(o);
    if (state === 'loading') {
      return { state: 'loading', role: 'status', title: '', message: 'Loading ' + noun + '...', retry: false, emergencyLink: false };
    }
    if (state === 'empty') {
      return {
        state: 'empty', role: 'status',
        title: 'No ' + noun + ' are listed yet',
        message: 'This list is empty. That does not mean there are no ' + noun + ' near you, only that none are listed here. In an emergency do not wait for this list.',
        retry: false, emergencyLink: true
      };
    }
    if (state === 'no-match') {
      return {
        state: 'no-match', role: 'status',
        title: 'No matches',
        message: 'No ' + noun + ' found matching your criteria. ' +
          (o.hasFilters
            ? 'Try removing a filter' + (o.activeFilters && o.activeFilters.length ? ' (' + o.activeFilters.join(', ') + ')' : '') + ' or searching for something else.'
            : 'Try searching for something else.'),
        retry: false, emergencyLink: true, clearFilters: Boolean(o.hasFilters),
        status: 'No ' + noun + ' found.'
      };
    }
    // error: the failure text comes from classify(), never from the server
    var info = R ? R.classify(o.error) : { title: 'Something went wrong', message: 'An unexpected problem occurred. Try again.', retryable: true };
    return {
      state: 'error', role: 'alert',
      title: info.title,
      message: info.message + ' This is a problem loading the list. It does not mean there are no ' + noun + '.',
      retry: Boolean(info.retryable), emergencyLink: true, info: info
    };
  }

  /**
   * Decides what a source's answer means. `raw` is what the source returned.
   *  - not a list                          -> error ('bad-answer')
   *  - a list with no records              -> empty
   *  - records, none of them usable        -> error (the data is broken, not absent)
   *  - at least one usable record          -> ready (unusable ones are counted in `skipped`)
   * isRecord(record) -> boolean decides what is usable (default: an object with a name).
   */
  function classifyResult(raw, isRecord) {
    var ok = typeof isRecord === 'function' ? isRecord : function (r) {
      return Boolean(r) && typeof r === 'object' && typeof r.name === 'string' && r.name.trim() !== '';
    };
    if (!Array.isArray(raw)) {
      return { status: 'error', items: [], skipped: 0, error: badAnswer() };
    }
    if (raw.length === 0) return { status: 'empty', items: [], skipped: 0 };
    var items = raw.filter(function (r) { try { return ok(r); } catch (e) { return false; } });
    if (items.length === 0) {
      return { status: 'error', items: [], skipped: raw.length, error: badAnswer() };
    }
    return { status: 'ready', items: items, skipped: raw.length - items.length };
  }

  function badAnswer() {
    var e = new Error('Directory data is not usable');
    e.code = 'backend-unavailable';
    e.reason = 'bad-answer';
    return e;
  }

  function plainText(container, text) {
    container.textContent = '';
    var p = document.createElement('p');
    p.textContent = text;
    container.appendChild(p);
  }

  function emergencyRow() {
    var row = document.createElement('p');
    row.className = 'state-emergency-link';
    var a = document.createElement('a');
    a.href = 'tel:' + EMERGENCY_NUMBER;
    a.textContent = EMERGENCY_TEXT;
    a.setAttribute('aria-label', EMERGENCY_TEXT + ': phone ' + EMERGENCY_NUMBER);
    row.appendChild(a);
    return row;
  }

  /**
   * Draws a state into `container`. handlers: { onRetry, onClearFilters }.
   * Returns { model, retryButton }. Never throws.
   */
  function show(container, state, opts, handlers) {
    var o = opts || {};
    var h = handlers || {};
    var model = describe(state, o);
    if (!container || typeof document === 'undefined') return { model: model, retryButton: null };
    var R = resilience(o);
    var retryButton = null;
    try {
      if (R && R.renderState) {
        var rs = { state: model.state === 'no-match' ? 'empty' : model.state, message: model.message, title: model.title };
        if (model.state === 'error') { rs.error = model.info; rs.emergency = true; }
        retryButton = R.renderState(container, rs, h.onRetry);
        var box = container.children && container.children[0];
        if (box && box.setAttribute) {
          box.setAttribute('data-directory-state', model.state);
          if (model.state === 'no-match') box.className = (box.className ? box.className + ' ' : '') + 'no-results';
        }
      } else {
        container.textContent = '';
        var plain = document.createElement('div');
        plain.className = 'state state-' + model.state + (model.state === 'no-match' ? ' no-results' : '');
        plain.setAttribute('role', model.role);
        plain.setAttribute('data-directory-state', model.state);
        var p = document.createElement('p');
        p.textContent = (model.title ? model.title + '. ' : '') + model.message;
        plain.appendChild(p);
        container.appendChild(plain);
        if (model.state === 'error' && model.retry && typeof h.onRetry === 'function') {
          retryButton = document.createElement('button');
          retryButton.type = 'button';
          retryButton.className = 'btn-filter state-retry';
          retryButton.textContent = 'Try again';
          retryButton.addEventListener('click', function () {
            retryButton.disabled = true;
            Promise.resolve().then(h.onRetry).catch(function () { /* the caller renders its own error */ });
          });
          plain.appendChild(retryButton);
        }
      }
      if (model.state === 'no-match' && model.clearFilters && typeof h.onClearFilters === 'function') {
        var clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'btn-filter state-clear-filters';
        clear.textContent = 'Clear all filters';
        clear.addEventListener('click', h.onClearFilters);
        container.appendChild(clear);
      }
      if (model.emergencyLink) container.appendChild(emergencyRow());
    } catch (e) {
      plainText(container, model.message);
    }
    return { model: model, retryButton: retryButton };
  }

  /** A one line summary for the page's live status region. */
  function statusText(state, opts) {
    var m = describe(state, opts);
    if (m.status) return m.status;
    if (m.state === 'error') return m.title + '. ' + m.message;
    return (m.title ? m.title + '. ' : '') + m.message;
  }

  /**
   * Runs the whole life cycle for one directory: loading, then ready / empty / error.
   * opts: {
   *   container, statusEl, kind, noun, resilience,
   *   source: () => value | Promise,      reads the records (a retry calls it again)
   *   isRecord: record => boolean,
   *   onReady: (items, info) => void,     draws the list (no-match is the page's own business)
   * }
   * A newer run wins: the answer of an older, slower run is dropped.
   * Returns { run(), current() } ; run() resolves with { status, items, skipped }.
   */
  function createLoader(opts) {
    var token = 0;
    var last = { status: 'idle', items: [], skipped: 0 };

    function setStatus(text) {
      if (opts.statusEl) opts.statusEl.textContent = text;
    }

    function run() {
      var mine = ++token;
      var base = { kind: opts.kind, noun: opts.noun, resilience: opts.resilience };
      show(opts.container, 'loading', base);
      setStatus(statusText('loading', base));
      return Promise.resolve()
        .then(function () { return opts.source(); })
        .then(function (raw) { return classifyResult(raw, opts.isRecord); }, function (error) {
          return { status: 'error', items: [], skipped: 0, error: error };
        })
        .then(function (result) {
          if (mine !== token) return last; // a newer run took over
          last = result;
          if (result.status === 'ready') {
            try {
              opts.onReady(result.items, { skipped: result.skipped });
            } catch (e) {
              result = { status: 'error', items: [], skipped: 0, error: e };
              last = result;
            }
          }
          if (result.status === 'error') {
            var withError = { kind: opts.kind, noun: opts.noun, resilience: opts.resilience, error: result.error };
            if (typeof opts.onError === 'function') opts.onError(result.error);
            show(opts.container, 'error', withError, { onRetry: run });
            setStatus(statusText('error', withError));
          } else if (result.status === 'empty') {
            show(opts.container, 'empty', base);
            setStatus(statusText('empty', base));
            if (typeof opts.onEmpty === 'function') opts.onEmpty();
          }
          return result;
        });
    }

    return { run: run, current: function () { return last; } };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /**
   * Where a directory reads its records. The sample listings in the page scripts are the
   * default. A real provider integration registers a function that returns a list (or a
   * promise of one): window.ReliefDirectorySources.doctors = function () { return fetch(...)... }
   * Until then nothing here claims to be live.
   */
  function sourceFor(kind, sampleSource, scope) {
    var sources = scope && scope.ReliefDirectorySources;
    if (sources && typeof sources[kind] === 'function') return sources[kind];
    return sampleSource;
  }

  return {
    EMERGENCY_NUMBER: EMERGENCY_NUMBER,
    NOUNS: NOUNS,
    demoNotice: demoNotice,
    describe: describe,
    classifyResult: classifyResult,
    show: show,
    statusText: statusText,
    createLoader: createLoader,
    escapeHtml: escapeHtml,
    sourceFor: sourceFor
  };
});
