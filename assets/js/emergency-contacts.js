/**
 * Emergency contact directory by region (Issue #49).
 *
 * Loads assets/data/emergency-contacts.json, checks every record, flags old
 * verification dates, looks contacts up by region and shows them with a
 * tap-to-call link. The pure helpers have no DOM access so node:test can
 * require this file like the other modules.
 *
 * Rules this file enforces (see docs/EMERGENCY_CONTACTS.md):
 *  - A contact is only published when it has a dialable number, a service name,
 *    a region, a scope and a source with an https URL. Anything else is rejected.
 *  - "verified" is a real date or null. null (or a missing/garbled/future date)
 *    is shown as "not verified", never as verified.
 *  - A verified date older than the review interval is shown as "needs review".
 *  - A tel: link is built only from a validated number and is a normal link:
 *    nothing here ever dials by itself.
 *  - Nothing needs sign-in or location. An unknown region or a failed load
 *    shows a manual fallback instead of a blank or an invented number.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EmergencyContacts = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DATA_URL = '../assets/data/emergency-contacts.json';
  var DEFAULT_MAX_AGE_DAYS = 180;
  var DEFAULT_REGION = 'IN';
  var DAY_MS = 24 * 60 * 60 * 1000;
  var SCOPES = ['national', 'regional', 'local'];
  var SCOPE_LABELS = {
    national: 'National number',
    regional: 'State or regional contact',
    local: 'Local contact'
  };
  var REGION_ALIASES = { GB: 'UK', USA: 'US', IND: 'IN' };

  var STATUS_LABELS = {
    verified: 'Verified',
    stale: 'Needs review (verification is old)',
    unverified: 'Not verified'
  };

  var FALLBACK = {
    title: 'No contact list for this region',
    text: 'RELIEF does not have a checked emergency number for the region you chose, or the list could not be loaded. ' +
      'Dial the emergency number of the country you are in. If you are not sure what it is, ask someone nearby, ' +
      'or contact a local hospital or police station. RELIEF cannot dispatch help or place a call for you.'
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function nonEmptyString(v) {
    return typeof v === 'string' && v.trim() !== '';
  }

  /**
   * Returns the number in dialable form ("112", "+441234567890") or null.
   * Plain spaces and hyphens are allowed in the data for readability and are removed.
   * Anything else (letters, "tel:", ";ext=", "#", "*", commas) is refused so a
   * data mistake can never turn into a different dialer instruction.
   */
  function normalizeNumber(raw) {
    if (typeof raw !== 'string') return null;
    var compact = raw.trim().replace(/[ -]+/g, '');
    if (!/^\+?[0-9]{3,15}$/.test(compact)) return null;
    return compact;
  }

  /** Strict YYYY-MM-DD that is a real calendar date. Returns a UTC Date or null. */
  function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    var y = Number(value.slice(0, 4));
    var m = Number(value.slice(5, 7));
    var d = Number(value.slice(8, 10));
    var date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date;
  }

  function isHttpsUrl(value) {
    if (!nonEmptyString(value) || /\s/.test(value)) return false;
    try {
      var u = new URL(value);
      return u.protocol === 'https:' && u.hostname !== '';
    } catch (e) {
      return false;
    }
  }

  function toTime(now) {
    if (now instanceof Date) return now.getTime();
    if (typeof now === 'number' && isFinite(now)) return now;
    return Date.now();
  }

  /**
   * Checks one record. A record that fails is not published.
   * "verified" may be null (not verified) but if it is set it must be a real
   * date that is not in the future.
   */
  function validateContact(contact, now) {
    var errors = [];
    if (!isPlainObject(contact)) return { valid: false, errors: ['record is not an object'] };
    if (!nonEmptyString(contact.id)) errors.push('missing id');
    if (!nonEmptyString(contact.region)) errors.push('missing region');
    if (!nonEmptyString(contact.service)) errors.push('missing service');
    if (SCOPES.indexOf(contact.scope) === -1) errors.push('scope must be one of ' + SCOPES.join(', '));
    if (normalizeNumber(contact.number) === null) errors.push('number is not a dialable number');
    var src = contact.source;
    if (!isPlainObject(src)) {
      errors.push('missing source');
    } else {
      if (!nonEmptyString(src.name)) errors.push('source needs a name');
      if (!isHttpsUrl(src.url)) errors.push('source needs an https URL');
    }
    if (contact.verified !== null && contact.verified !== undefined) {
      var date = parseDate(contact.verified);
      if (!date) errors.push('verified must be YYYY-MM-DD or null');
      else if (date.getTime() > toTime(now) + DAY_MS) errors.push('verified date is in the future');
    }
    return { valid: errors.length === 0, errors: errors };
  }

  /**
   * 'verified'   a real date within the review interval
   * 'stale'      a real date older than the interval
   * 'unverified' null, missing, malformed or future date (never assumed verified)
   */
  function reviewStatus(contact, now, maxAgeDays) {
    var limit = typeof maxAgeDays === 'number' && maxAgeDays > 0 ? maxAgeDays : DEFAULT_MAX_AGE_DAYS;
    var date = contact && parseDate(contact.verified);
    if (!date) return 'unverified';
    var age = (toTime(now) - date.getTime()) / DAY_MS;
    if (age < -1) return 'unverified';
    return age > limit ? 'stale' : 'verified';
  }

  /** "tel:112" for a valid contact, otherwise null (no link is rendered). */
  function buildTelHref(contact) {
    if (!validateContact(contact).valid) return null;
    var number = normalizeNumber(contact.number);
    return number === null ? null : 'tel:' + number;
  }

  /**
   * Turns the parsed JSON into a directory. Never throws.
   * ok:false means the whole list is unavailable (missing, wrong shape, nothing usable).
   * Records that fail validation are listed in `rejected` and are not published.
   */
  function loadDirectory(raw, now) {
    if (!isPlainObject(raw) || !Array.isArray(raw.contacts) || !Array.isArray(raw.regions)) {
      return { ok: false, error: 'unavailable', regions: [], contacts: [], rejected: [], maxAgeDays: DEFAULT_MAX_AGE_DAYS };
    }
    var maxAge = typeof raw.reviewIntervalDays === 'number' && raw.reviewIntervalDays > 0
      ? raw.reviewIntervalDays : DEFAULT_MAX_AGE_DAYS;
    var regions = [];
    var seenRegions = {};
    raw.regions.forEach(function (r) {
      if (!isPlainObject(r) || !nonEmptyString(r.code) || !nonEmptyString(r.name)) return;
      var code = r.code.trim().toUpperCase();
      if (seenRegions[code]) return;
      seenRegions[code] = true;
      regions.push({ code: code, name: r.name.trim() });
    });
    var contacts = [];
    var rejected = [];
    var seenIds = {};
    raw.contacts.forEach(function (c, index) {
      var check = validateContact(c, now);
      var id = isPlainObject(c) && nonEmptyString(c.id) ? c.id : '#' + index;
      if (check.valid && seenIds[c.id]) check = { valid: false, errors: ['duplicate id'] };
      if (check.valid && !seenRegions[c.region.trim().toUpperCase()]) {
        check = { valid: false, errors: ['region is not in the regions list'] };
      }
      if (!check.valid) {
        rejected.push({ id: id, errors: check.errors });
        return;
      }
      seenIds[c.id] = true;
      contacts.push({
        id: c.id,
        region: c.region.trim().toUpperCase(),
        scope: c.scope,
        service: c.service.trim(),
        number: normalizeNumber(c.number),
        source: { name: c.source.name.trim(), url: c.source.url.trim() },
        verified: c.verified || null,
        verificationNote: nonEmptyString(c.verificationNote) ? c.verificationNote.trim() : ''
      });
    });
    if (contacts.length === 0) {
      return { ok: false, error: 'unavailable', regions: regions, contacts: [], rejected: rejected, maxAgeDays: maxAge };
    }
    return { ok: true, error: null, regions: regions, contacts: contacts, rejected: rejected, maxAgeDays: maxAge };
  }

  /** Loads the JSON with the given fetch function. Resolves with an unavailable directory on any failure. */
  function fetchDirectory(fetchFn, url, now) {
    var unavailable = { ok: false, error: 'unavailable', regions: [], contacts: [], rejected: [], maxAgeDays: DEFAULT_MAX_AGE_DAYS };
    if (typeof fetchFn !== 'function') return Promise.resolve(unavailable);
    var request;
    try {
      request = Promise.resolve(fetchFn(url || DATA_URL, { cache: 'no-cache' }));
    } catch (e) {
      return Promise.resolve(unavailable);
    }
    return request.then(function (response) {
      if (!response || !response.ok) return unavailable;
      return response.json().then(function (json) { return loadDirectory(json, now); });
    }).catch(function () { return unavailable; });
  }

  function normalizeRegionCode(code) {
    if (!nonEmptyString(code)) return '';
    var c = code.trim().toUpperCase();
    return REGION_ALIASES[c] || c;
  }

  var SCOPE_ORDER = { national: 0, regional: 1, local: 2 };

  /**
   * Region lookup with a manual fallback.
   *  status 'found'       region known and has contacts
   *  status 'unknown'     region code not in the directory (use fallback)
   *  status 'unavailable' the directory itself could not be loaded (use fallback)
   */
  function lookupRegion(directory, code) {
    if (!directory || !directory.ok) {
      return { status: 'unavailable', region: null, contacts: [], fallback: FALLBACK };
    }
    var wanted = normalizeRegionCode(code);
    var region = null;
    directory.regions.forEach(function (r) { if (r.code === wanted) region = r; });
    if (!region) return { status: 'unknown', region: null, contacts: [], fallback: FALLBACK };
    var contacts = directory.contacts.filter(function (c) { return c.region === region.code; });
    if (contacts.length === 0) return { status: 'unknown', region: region, contacts: [], fallback: FALLBACK };
    contacts.sort(function (a, b) {
      return (SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope]) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return { status: 'found', region: region, contacts: contacts, fallback: null };
  }

  function formatDate(iso) {
    var d = parseDate(iso);
    if (!d) return '';
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getUTCDate() + ' ' + months[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }

  function renderContact(contact, now, maxAgeDays) {
    var status = reviewStatus(contact, now, maxAgeDays);
    var href = buildTelHref(contact);
    var dateText = status === 'unverified'
      ? 'No verification date'
      : 'Last verified ' + formatDate(contact.verified);
    var html = '<li class="ec-contact ec-' + status + '" data-contact-id="' + escapeHtml(contact.id) + '" data-status="' + status + '">';
    html += '<p class="ec-scope">' + escapeHtml(SCOPE_LABELS[contact.scope] || contact.scope) + '</p>';
    html += '<h3 class="ec-service">' + escapeHtml(contact.service) + '</h3>';
    if (href) {
      html += '<a class="ec-call" href="' + escapeHtml(href) + '" aria-label="Call ' + escapeHtml(contact.number) + ', ' +
        escapeHtml(contact.service) + '. Opens your phone dialer.">' +
        '<span class="ec-call-label">Call</span> <span class="ec-number">' + escapeHtml(contact.number) + '</span></a>';
    }
    html += '<p class="ec-status"><span class="ec-badge ec-badge-' + status + '">' + escapeHtml(STATUS_LABELS[status]) + '</span> ' +
      '<span class="ec-date">' + escapeHtml(dateText) + '</span></p>';
    html += '<p class="ec-source">Source: <a href="' + escapeHtml(contact.source.url) + '" rel="noopener noreferrer">' +
      escapeHtml(contact.source.name) + '</a></p>';
    if (contact.verificationNote) {
      html += '<p class="ec-note">' + escapeHtml(contact.verificationNote) + '</p>';
    }
    return html + '</li>';
  }

  function renderFallback(fallback, extraText) {
    return '<div class="ec-fallback" role="note"><h3>' + escapeHtml(fallback.title) + '</h3><p>' +
      escapeHtml(extraText ? extraText + ' ' + fallback.text : fallback.text) + '</p></div>';
  }

  /** HTML for the result area: contacts, or the manual fallback. */
  function renderResult(result, now, maxAgeDays) {
    if (result.status === 'found') {
      return '<ul class="ec-list">' + result.contacts.map(function (c) {
        return renderContact(c, now, maxAgeDays);
      }).join('') + '</ul>';
    }
    if (result.status === 'unavailable') {
      return renderFallback(result.fallback, 'The contact list could not be loaded.');
    }
    return renderFallback(result.fallback);
  }

  function renderRegionOptions(regions, selected) {
    return regions.map(function (r) {
      return '<option value="' + escapeHtml(r.code) + '"' + (r.code === selected ? ' selected' : '') + '>' +
        escapeHtml(r.name) + '</option>';
    }).join('');
  }

  /** Wires the directory into the page. Needs #emergency-contacts-root; does nothing without it. */
  function init(doc, fetchFn, now) {
    var rootEl = doc && doc.getElementById && doc.getElementById('emergency-contacts-root');
    if (!rootEl) return Promise.resolve(null);
    return fetchDirectory(fetchFn, DATA_URL, now).then(function (directory) {
      var selected = DEFAULT_REGION;
      var select = doc.getElementById('emergency-contacts-region');
      var out = doc.getElementById('emergency-contacts-result');
      if (!out) return directory;
      function show(code) {
        var result = lookupRegion(directory, code);
        out.innerHTML = renderResult(result, now, directory.maxAgeDays);
        var live = doc.getElementById('emergency-contacts-live');
        if (live) {
          live.textContent = result.status === 'found'
            ? 'Showing ' + result.contacts.length + ' contact' + (result.contacts.length === 1 ? '' : 's') + ' for ' + result.region.name + '.'
            : 'No checked contacts for this region. Manual fallback shown.';
        }
      }
      if (select) {
        if (directory.ok) {
          select.innerHTML = renderRegionOptions(directory.regions, selected);
          select.disabled = false;
          select.addEventListener('change', function () { show(select.value); });
        } else {
          select.disabled = true;
        }
      }
      show(selected);
      return directory;
    });
  }

  if (typeof document !== 'undefined' && typeof fetch === 'function') {
    var start = function () { init(document, function (u, o) { return fetch(u, o); }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }

  return {
    DATA_URL: DATA_URL,
    DEFAULT_MAX_AGE_DAYS: DEFAULT_MAX_AGE_DAYS,
    DEFAULT_REGION: DEFAULT_REGION,
    SCOPES: SCOPES,
    SCOPE_LABELS: SCOPE_LABELS,
    STATUS_LABELS: STATUS_LABELS,
    FALLBACK: FALLBACK,
    escapeHtml: escapeHtml,
    normalizeNumber: normalizeNumber,
    parseDate: parseDate,
    isHttpsUrl: isHttpsUrl,
    validateContact: validateContact,
    reviewStatus: reviewStatus,
    buildTelHref: buildTelHref,
    loadDirectory: loadDirectory,
    fetchDirectory: fetchDirectory,
    normalizeRegionCode: normalizeRegionCode,
    lookupRegion: lookupRegion,
    formatDate: formatDate,
    renderContact: renderContact,
    renderResult: renderResult,
    renderRegionOptions: renderRegionOptions,
    init: init
  };
});
