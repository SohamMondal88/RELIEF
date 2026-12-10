/**
 * Searchable emergency-resource quick directory (Issue #105).
 *
 * Combines the sourced phone numbers from assets/data/emergency-contacts.json
 * (checked by emergency-contacts.js) with the link resources in
 * assets/data/emergency-resources.json, and lets a person search them.
 * Pure helpers (no DOM) so node:test can require this file.
 *
 *  - Nothing needs sign-in or location.
 *  - Every entry shows its source and last-checked date where known. An entry
 *    with no date says "Not checked". It is never assumed to be reviewed.
 *  - Phone numbers become a plain tel: link only through
 *    EmergencyContacts.buildTelHref. Nothing dials by itself.
 *  - No entry is invented: no data, no result, and an honest empty state.
 */
(function (root, factory) {
  var EC = (typeof module === 'object' && module.exports)
    ? require('./emergency-contacts.js')
    : root.EmergencyContacts;
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(EC);
  } else {
    root.EmergencyDirectory = factory(EC);
  }
})(typeof self !== 'undefined' ? self : this, function (EC) {
  'use strict';

  var CONTACTS_URL = '../assets/data/emergency-contacts.json';
  var RESOURCES_URL = '../assets/data/emergency-resources.json';
  var MAX_QUERY_LENGTH = 100;
  var ORIGINS = ['official', 'relief'];

  // Taxonomy used by the hub (Issue #46). Keys are stored in the data file; labels are shown to people.
  var EMERGENCY_TYPES = {
    any: 'Any emergency: who to call',
    medical: 'Medical emergency and first aid',
    disaster: 'Disaster and severe weather'
  };
  var AUDIENCES = {
    everyone: 'Everyone',
    travellers: 'Travellers and visitors',
    caregivers: 'Caregivers and families',
    'health-workers': 'Health workers and volunteers'
  };
  var CATEGORIES = {
    emergency: 'Emergency guidance',
    general: 'General health and planning (not for emergencies)'
  };

  var NUMBER_LABELS = EC.STATUS_LABELS;
  var RESOURCE_LABELS = {
    verified: 'Checked',
    stale: 'Needs re-check (last check is old)',
    unverified: 'Not checked'
  };

  var NO_RESULTS = {
    title: 'No matching resource',
    text: 'Nothing in this directory matches your search. Try a shorter word, such as "ambulance" or a number, or clear the region filter. ' +
      'If this is an emergency, do not keep searching: call your local emergency number now (112 in India).'
  };
  var UNAVAILABLE = {
    title: 'The directory could not be loaded',
    text: 'The list of resources is not available right now (no connection or a data problem). ' +
      'If this is an emergency, call your local emergency number now (112 in India). RELIEF cannot place the call for you.'
  };

  function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function nonEmpty(v) { return typeof v === 'string' && v.trim() !== ''; }

  /** Relative links to RELIEF's own pages only (no scheme, no slashes, no dots). */
  function isInternalPath(v) {
    return typeof v === 'string' && /^[a-z0-9-]+\.html(#[a-z0-9-]+)?$/.test(v);
  }

  /** Optional list of known keys. Missing is allowed (the hub shows it as "Not categorised"); unknown keys are not. */
  function checkList(value, allowed, name, errors) {
    if (value === undefined) return;
    if (!Array.isArray(value)) { errors.push(name + ' must be a list'); return; }
    value.forEach(function (v) {
      if (typeof v !== 'string' || !Object.prototype.hasOwnProperty.call(allowed, v)) errors.push(name + ' has an unknown value');
    });
  }

  function validateResource(r, now) {
    var errors = [];
    if (!isPlainObject(r)) return { valid: false, errors: ['record is not an object'] };
    if (!nonEmpty(r.id)) errors.push('missing id');
    if (!nonEmpty(r.title)) errors.push('missing title');
    if (!nonEmpty(r.summary)) errors.push('missing summary');
    if (!nonEmpty(r.region)) errors.push('missing region');
    if (ORIGINS.indexOf(r.origin) === -1) errors.push('origin must be official or relief');
    if (!isPlainObject(r.source) || !nonEmpty(r.source.name)) errors.push('source needs a name');
    if (r.origin === 'official') {
      if (!EC.isHttpsUrl(r.url)) errors.push('official resource needs an https url');
      if (!isPlainObject(r.source) || !EC.isHttpsUrl(r.source.url)) errors.push('official resource needs an https source url');
    } else if (r.origin === 'relief') {
      if (!isInternalPath(r.url)) errors.push('relief resource needs a relative page url');
    }
    checkList(r.emergencyTypes, EMERGENCY_TYPES, 'emergencyTypes', errors);
    checkList(r.audience, AUDIENCES, 'audience', errors);
    if (r.category !== undefined && !Object.prototype.hasOwnProperty.call(CATEGORIES, r.category)) {
      errors.push('category must be one of ' + Object.keys(CATEGORIES).join(', '));
    }
    if (r.lastChecked !== null && r.lastChecked !== undefined) {
      var d = EC.parseDate(r.lastChecked);
      if (!d) errors.push('lastChecked must be YYYY-MM-DD or null');
      else if (d.getTime() > (now instanceof Date ? now.getTime() : Date.now()) + 86400000) errors.push('lastChecked is in the future');
    }
    return { valid: errors.length === 0, errors: errors };
  }

  function loadResources(raw, now) {
    // state: 'ok' | 'empty' (a valid file with no resources yet) | 'unavailable' (missing, wrong shape or every record rejected)
    var empty = { ok: false, state: 'unavailable', resources: [], rejected: [], maxAgeDays: EC.DEFAULT_MAX_AGE_DAYS };
    if (!isPlainObject(raw) || !Array.isArray(raw.resources)) return empty;
    var maxAge = typeof raw.reviewIntervalDays === 'number' && raw.reviewIntervalDays > 0 ? raw.reviewIntervalDays : EC.DEFAULT_MAX_AGE_DAYS;
    var out = [];
    var rejected = [];
    var seen = {};
    raw.resources.forEach(function (r, i) {
      var check = validateResource(r, now);
      var id = isPlainObject(r) && nonEmpty(r.id) ? r.id : '#' + i;
      if (check.valid && seen[r.id]) check = { valid: false, errors: ['duplicate id'] };
      if (!check.valid) { rejected.push({ id: id, errors: check.errors }); return; }
      seen[r.id] = true;
      out.push({
        id: r.id, title: r.title.trim(), summary: r.summary.trim(), origin: r.origin,
        region: r.region.trim().toUpperCase(), url: r.url.trim(),
        source: { name: r.source.name.trim(), url: r.origin === 'official' ? r.source.url.trim() : null },
        lastChecked: r.lastChecked || null,
        checkNote: nonEmpty(r.checkNote) ? r.checkNote.trim() : '',
        keywords: Array.isArray(r.keywords) ? r.keywords.filter(nonEmpty) : [],
        emergencyTypes: Array.isArray(r.emergencyTypes) ? r.emergencyTypes.slice() : [],
        audience: Array.isArray(r.audience) ? r.audience.slice() : [],
        category: r.category || null
      });
    });
    var state = out.length > 0 ? 'ok' : (raw.resources.length === 0 ? 'empty' : 'unavailable');
    return { ok: out.length > 0, state: state, resources: out, rejected: rejected, maxAgeDays: maxAge };
  }

  /**
   * One flat list of entries for searching.
   * contactsDir comes from EmergencyContacts.loadDirectory, resourcesDir from loadResources.
   * Either may be unavailable; the other is still used.
   */
  function buildEntries(contactsDir, resourcesDir, now) {
    var entries = [];
    var regionNames = {};
    if (contactsDir && contactsDir.ok) {
      contactsDir.regions.forEach(function (r) { regionNames[r.code] = r.name; });
      contactsDir.contacts.forEach(function (c) {
        entries.push({
          id: 'number:' + c.id, kind: 'number', title: c.service, summary: '', region: c.region,
          regionName: regionNames[c.region] || c.region, number: c.number,
          telHref: EC.buildTelHref(c), url: null,
          scopeLabel: EC.SCOPE_LABELS[c.scope] || c.scope,
          sourceName: c.source.name, sourceUrl: c.source.url,
          checked: c.verified, checkNote: c.verificationNote,
          status: EC.reviewStatus(c, now, contactsDir.maxAgeDays),
          keywords: ['phone', 'call', 'number', c.scope]
        });
      });
    }
    if (resourcesDir && resourcesDir.ok) {
      resourcesDir.resources.forEach(function (r) {
        entries.push({
          id: 'resource:' + r.id, kind: 'resource', title: r.title, summary: r.summary,
          region: r.region, regionName: r.region === 'ALL' ? 'All regions' : (regionNames[r.region] || r.region),
          number: null, telHref: null, url: r.url, internal: r.origin === 'relief',
          scopeLabel: r.origin === 'relief' ? 'RELIEF page' : 'Official page',
          sourceName: r.source.name, sourceUrl: r.source.url,
          checked: r.lastChecked, checkNote: r.checkNote,
          status: EC.reviewStatus({ verified: r.lastChecked }, now, resourcesDir.maxAgeDays),
          keywords: r.keywords,
          emergencyTypes: r.emergencyTypes, audience: r.audience, category: r.category
        });
      });
    }
    return entries;
  }

  function fold(text) {
    return String(text == null ? '' : text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function tokens(query) {
    if (typeof query !== 'string') return [];
    return fold(query.slice(0, MAX_QUERY_LENGTH)).split(/[^a-z0-9+]+/).filter(Boolean);
  }

  function haystack(entry) {
    return {
      main: fold([entry.title, entry.number || ''].join(' ')),
      rest: fold([entry.summary, entry.regionName, entry.region, entry.sourceName, entry.scopeLabel,
        (entry.keywords || []).join(' ')].join(' '))
    };
  }

  /**
   * Every word of the query must appear (AND). Title and number matches rank first.
   * filters.region keeps entries for that region and entries that apply to all regions.
   * filters.kind is 'number' or 'resource'. An empty query lists everything that passes the filters.
   */
  function search(entries, query, filters) {
    if (!Array.isArray(entries)) return [];
    var f = filters || {};
    var region = EC.normalizeRegionCode(f.region);
    var words = tokens(query);
    var scored = [];
    entries.forEach(function (e, index) {
      if (region && e.region !== region && e.region !== 'ALL') return;
      if (f.kind && e.kind !== f.kind) return;
      var h = haystack(e);
      var score = 0;
      for (var i = 0; i < words.length; i++) {
        if (h.main.indexOf(words[i]) !== -1) score += 2;
        else if (h.rest.indexOf(words[i]) !== -1) score += 1;
        else return;
      }
      scored.push({ e: e, score: score, index: index });
    });
    scored.sort(function (a, b) { return (b.score - a.score) || (a.index - b.index); });
    return scored.map(function (s) { return s.e; });
  }

  function statusText(entry, opts) {
    var labels = entry.kind === 'number' ? NUMBER_LABELS : ((opts && opts.labels) || RESOURCE_LABELS);
    return labels[entry.status] || labels.unverified;
  }

  /** opts (optional): { labels: status -> text for resources, dateWord: 'checked' | 'reviewed' } */
  function renderEntry(entry, opts) {
    var esc = EC.escapeHtml;
    var word = (opts && opts.dateWord) || 'checked';
    var dateText = entry.status === 'unverified' ? 'No ' + (word === 'reviewed' ? 'review' : 'check') + ' date' : 'Last ' + word + ' ' + EC.formatDate(entry.checked);
    var html = '<li class="ec-contact ec-' + entry.status + '" data-entry-id="' + esc(entry.id) + '" data-kind="' + esc(entry.kind) + '" data-status="' + entry.status + '">';
    html += '<p class="ec-scope">' + esc(entry.scopeLabel) + ' &middot; ' + esc(entry.regionName) + '</p>';
    html += '<h3 class="ec-service">' + esc(entry.title) + '</h3>';
    if (entry.summary) html += '<p class="ed-summary">' + esc(entry.summary) + '</p>';
    if (entry.telHref) {
      html += '<a class="ec-call" href="' + esc(entry.telHref) + '" aria-label="Call ' + esc(entry.number) + ', ' + esc(entry.title) +
        '. Opens your phone dialer."><span class="ec-call-label">Call</span> <span class="ec-number">' + esc(entry.number) + '</span></a>';
    } else if (entry.url) {
      var external = !entry.internal;
      html += '<a class="ed-open" href="' + esc(entry.url) + '"' +
        (external ? ' rel="noopener noreferrer"' : '') + '>' + (external ? 'Open official page' : 'Open this RELIEF page') + '</a>';
    }
    html += '<p class="ec-status"><span class="ec-badge ec-badge-' + entry.status + '">' + esc(statusText(entry, opts)) + '</span> <span class="ec-date">' + esc(dateText) + '</span></p>';
    if (entry.sourceUrl) {
      html += '<p class="ec-source">Source: <a href="' + esc(entry.sourceUrl) + '" rel="noopener noreferrer">' + esc(entry.sourceName) + '</a></p>';
    } else {
      html += '<p class="ec-source">Source: ' + esc(entry.sourceName) + '</p>';
    }
    if (entry.checkNote) html += '<p class="ec-note">' + esc(entry.checkNote) + '</p>';
    return html + '</li>';
  }

  function renderMessage(msg, extra) {
    var esc = EC.escapeHtml;
    return '<div class="ec-fallback" role="note"><h3>' + esc(msg.title) + '</h3><p>' + esc(extra ? extra + ' ' + msg.text : msg.text) + '</p></div>';
  }

  /**
   * state: { entries, results, contactsOk, resourcesOk }
   * Returns the HTML for the results area and a one line summary for the live region.
   */
  function renderResults(state) {
    var entries = state.entries || [];
    if (entries.length === 0) {
      return { html: renderMessage(UNAVAILABLE), summary: 'The directory could not be loaded.' };
    }
    var notes = '';
    if (!state.contactsOk) notes = '<p class="ec-note">The phone number list could not be loaded, so numbers are missing from these results.</p>';
    else if (!state.resourcesOk) notes = '<p class="ec-note">The link resources could not be loaded, so only phone numbers are shown.</p>';
    var results = state.results || [];
    if (results.length === 0) return { html: notes + renderMessage(NO_RESULTS), summary: 'No matching resources.' };
    return {
      html: notes + '<ul class="ec-list">' + results.map(function (e) { return renderEntry(e); }).join('') + '</ul>',
      summary: results.length + (results.length === 1 ? ' resource' : ' resources') + ' shown.'
    };
  }

  function fetchJson(fetchFn, url) {
    if (typeof fetchFn !== 'function') return Promise.resolve(null);
    var p;
    try { p = Promise.resolve(fetchFn(url, { cache: 'no-cache' })); } catch (e) { return Promise.resolve(null); }
    return p.then(function (res) { return res && res.ok ? res.json() : null; }).catch(function () { return null; });
  }

  function init(doc, fetchFn, now) {
    var rootEl = doc && doc.getElementById && doc.getElementById('emergency-directory-root');
    if (!rootEl) return Promise.resolve(null);
    return Promise.all([fetchJson(fetchFn, CONTACTS_URL), fetchJson(fetchFn, RESOURCES_URL)]).then(function (raw) {
      var contactsDir = EC.loadDirectory(raw[0], now);
      var resourcesDir = loadResources(raw[1], now);
      var entries = buildEntries(contactsDir, resourcesDir, now);
      var input = doc.getElementById('emergency-directory-query');
      var regionSel = doc.getElementById('emergency-directory-region');
      var kindSel = doc.getElementById('emergency-directory-kind');
      var out = doc.getElementById('emergency-directory-results');
      var live = doc.getElementById('emergency-directory-live');
      if (regionSel && contactsDir.ok) {
        regionSel.innerHTML = '<option value="">All regions</option>' + EC.renderRegionOptions(contactsDir.regions, '');
      }
      function update() {
        var results = search(entries, input ? input.value : '', {
          region: regionSel ? regionSel.value : '', kind: kindSel ? kindSel.value : ''
        });
        var view = renderResults({ entries: entries, results: results, contactsOk: contactsDir.ok, resourcesOk: resourcesDir.ok });
        if (out) out.innerHTML = view.html;
        if (live) live.textContent = view.summary;
      }
      [input, regionSel, kindSel].forEach(function (el) {
        if (!el) return;
        el.addEventListener(el === input ? 'input' : 'change', update);
      });
      update();
      return { entries: entries, contactsDir: contactsDir, resourcesDir: resourcesDir };
    });
  }

  if (typeof document !== 'undefined' && typeof fetch === 'function') {
    var start = function () { init(document, function (u, o) { return fetch(u, o); }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }

  return {
    CONTACTS_URL: CONTACTS_URL,
    RESOURCES_URL: RESOURCES_URL,
    MAX_QUERY_LENGTH: MAX_QUERY_LENGTH,
    NO_RESULTS: NO_RESULTS,
    UNAVAILABLE: UNAVAILABLE,
    EMERGENCY_TYPES: EMERGENCY_TYPES,
    AUDIENCES: AUDIENCES,
    CATEGORIES: CATEGORIES,
    isInternalPath: isInternalPath,
    statusText: statusText,
    fetchJson: fetchJson,
    validateResource: validateResource,
    loadResources: loadResources,
    buildEntries: buildEntries,
    tokens: tokens,
    search: search,
    renderEntry: renderEntry,
    renderResults: renderResults,
    init: init
  };
});
