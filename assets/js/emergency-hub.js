/**
 * Disaster-ready emergency resource hub (Issue #46).
 *
 * Groups the reviewed resources from assets/data/emergency-resources.json by
 * emergency type or audience, flags resources whose review is overdue or
 * missing, keeps emergency guidance apart from general health content and puts
 * a route to local emergency services at the top.
 * Pure helpers (no DOM) so node:test can require this file.
 *
 *  - RELIEF does not dispatch help. The call box only shows sourced numbers as
 *    ordinary tel: links the person has to tap themselves.
 *  - "Reviewed" needs a real date. Missing, malformed or future dates show as
 *    "Not reviewed". Old dates show as "Review overdue".
 *  - Works without sign-in or location. A resource without type or audience
 *    data is listed under "Not categorised" instead of being hidden.
 */
(function (root, factory) {
  var deps = (typeof module === 'object' && module.exports)
    ? { EC: require('./emergency-contacts.js'), ED: require('./emergency-directory.js') }
    : { EC: root.EmergencyContacts, ED: root.EmergencyDirectory };
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(deps.EC, deps.ED);
  } else {
    root.EmergencyHub = factory(deps.EC, deps.ED);
  }
})(typeof self !== 'undefined' ? self : this, function (EC, ED) {
  'use strict';

  var HUB_LABELS = {
    verified: 'Reviewed',
    stale: 'Review overdue',
    unverified: 'Not reviewed'
  };
  var RENDER_OPTS = { labels: HUB_LABELS, dateWord: 'reviewed' };
  var UNCATEGORISED = 'uncategorised';
  var DEFAULT_REGION = 'IN';

  var STATES = {
    unavailable: {
      title: 'The resource list could not be loaded',
      text: 'The hub data is not available right now (no connection or a data problem). ' +
        'The emergency numbers above still work if they loaded. If this is an emergency, call your local emergency number now (112 in India).'
    },
    empty: {
      title: 'No resources have been published yet',
      text: 'The list is empty. If this is an emergency, call your local emergency number now (112 in India).'
    },
    noMatch: {
      title: 'No resource matches these filters',
      text: 'Try a shorter search, choose All regions or turn off "Only show resources that need review". ' +
        'If this is an emergency, do not keep searching: call your local emergency number now.'
    }
  };

  function needsAttention(entry) {
    return entry.status !== 'verified';
  }

  /** Counts for the banner. Only link resources are counted (phone numbers carry their own labels). */
  function attentionSummary(entries) {
    var out = { total: 0, reviewed: 0, overdue: 0, notReviewed: 0, needsAttention: 0 };
    (entries || []).forEach(function (e) {
      if (e.kind !== 'resource') return;
      out.total++;
      if (e.status === 'verified') out.reviewed++;
      else if (e.status === 'stale') out.overdue++;
      else out.notReviewed++;
    });
    out.needsAttention = out.overdue + out.notReviewed;
    return out;
  }

  /**
   * Splits link resources into emergency guidance, general health content and
   * resources that do not say which they are. Phone numbers are not included.
   */
  function splitByCategory(entries) {
    var out = { emergency: [], general: [], uncategorised: [] };
    (entries || []).forEach(function (e) {
      if (e.kind !== 'resource') return;
      if (e.category === 'emergency') out.emergency.push(e);
      else if (e.category === 'general') out.general.push(e);
      else out.uncategorised.push(e);
    });
    return out;
  }

  /**
   * Groups entries by 'type' (emergency type) or 'audience'.
   * An entry with several values appears in each group. Empty groups are left out.
   * Entries with no value go last under "Not categorised".
   */
  function groupEntries(entries, by) {
    var field = by === 'audience' ? 'audience' : 'emergencyTypes';
    var labels = by === 'audience' ? ED.AUDIENCES : ED.EMERGENCY_TYPES;
    var groups = Object.keys(labels).map(function (key) { return { key: key, label: labels[key], items: [] }; });
    var rest = { key: UNCATEGORISED, label: 'Not categorised', items: [] };
    (entries || []).forEach(function (e) {
      var values = Array.isArray(e[field]) ? e[field] : [];
      var placed = false;
      groups.forEach(function (g) {
        if (values.indexOf(g.key) !== -1) { g.items.push(e); placed = true; }
      });
      if (!placed) rest.items.push(e);
    });
    return groups.concat([rest]).filter(function (g) { return g.items.length > 0; });
  }

  /**
   * Filters link resources: query words, region (that region plus "all regions" items),
   * and attentionOnly (only resources that are overdue or not reviewed).
   */
  function filterResources(entries, query, opts) {
    var o = opts || {};
    var found = ED.search((entries || []).filter(function (e) { return e.kind === 'resource'; }), query, { region: o.region });
    return o.attentionOnly ? found.filter(needsAttention) : found;
  }

  function renderBanner(summary) {
    if (summary.total === 0) return '';
    var esc = EC.escapeHtml;
    if (summary.needsAttention === 0) {
      return '<p class="eh-banner eh-banner-ok" role="note">All ' + summary.total + ' resources have a review date inside the review window.</p>';
    }
    var parts = [];
    if (summary.overdue) parts.push(summary.overdue + ' with an overdue review');
    if (summary.notReviewed) parts.push(summary.notReviewed + ' not reviewed');
    return '<p class="eh-banner eh-banner-warn" role="note"><strong>' + esc(summary.needsAttention + ' of ' + summary.total) +
      ' resources need attention:</strong> ' + esc(parts.join(', ')) +
      '. Each one is flagged below. Confirm important details with the source before relying on them.</p>';
  }

  function renderGroups(groups) {
    return groups.map(function (g) {
      return '<section class="eh-group" aria-label="' + EC.escapeHtml(g.label) + '"><h4 class="eh-group-title">' + EC.escapeHtml(g.label) +
        ' <span class="eh-count">(' + g.items.length + ')</span></h4><ul class="ec-list">' +
        g.items.map(function (e) { return ED.renderEntry(e, RENDER_OPTS); }).join('') + '</ul></section>';
    }).join('');
  }

  function renderState(msg) {
    return '<div class="ec-fallback" role="note"><h3>' + EC.escapeHtml(msg.title) + '</h3><p>' + EC.escapeHtml(msg.text) + '</p></div>';
  }

  /**
   * state: { resourcesState: 'ok'|'empty'|'unavailable', entries, results, groupBy }
   * `entries` is the full list (for the banner), `results` the filtered link resources.
   * Returns { html, summary } where summary is a short line for a live region.
   */
  function renderHub(state) {
    if (state.resourcesState === 'unavailable') return { html: renderState(STATES.unavailable), summary: 'The resource list could not be loaded.' };
    if (state.resourcesState === 'empty') return { html: renderState(STATES.empty), summary: 'No resources have been published yet.' };
    var banner = renderBanner(attentionSummary(state.entries));
    var results = state.results || [];
    if (results.length === 0) return { html: banner + renderState(STATES.noMatch), summary: 'No resources match.' };
    var split = splitByCategory(results);
    var html = banner;
    if (split.emergency.length) {
      html += '<section class="eh-section" aria-labelledby="eh-emergency-title"><h3 id="eh-emergency-title">' + EC.escapeHtml(ED.CATEGORIES.emergency) + '</h3>' +
        renderGroups(groupEntries(split.emergency, state.groupBy)) + '</section>';
    }
    if (split.general.length) {
      html += '<section class="eh-section eh-general" aria-labelledby="eh-general-title"><h3 id="eh-general-title">' + EC.escapeHtml(ED.CATEGORIES.general) + '</h3>' +
        '<p class="ec-note">Useful for planning and everyday needs. This is not emergency guidance: in an emergency call your local emergency number first.</p>' +
        renderGroups(groupEntries(split.general, state.groupBy)) + '</section>';
    }
    if (split.uncategorised.length) {
      html += '<section class="eh-section" aria-labelledby="eh-uncat-title"><h3 id="eh-uncat-title">Not categorised</h3>' +
        '<p class="ec-note">These resources do not say whether they are emergency guidance or general content.</p>' +
        renderGroups(groupEntries(split.uncategorised, state.groupBy)) + '</section>';
    }
    return { html: html, summary: results.length + (results.length === 1 ? ' resource' : ' resources') + ' shown.' };
  }

  /** The "call local emergency services" box. Numbers are ordinary tel: links; RELIEF never dials. */
  function renderRoute(contactsDir, region, now) {
    var result = EC.lookupRegion(contactsDir, region);
    return EC.renderResult(result, now, contactsDir && contactsDir.maxAgeDays);
  }

  function init(doc, fetchFn, now) {
    var rootEl = doc && doc.getElementById && doc.getElementById('emergency-hub-root');
    if (!rootEl) return Promise.resolve(null);
    return Promise.all([ED.fetchJson(fetchFn, ED.CONTACTS_URL), ED.fetchJson(fetchFn, ED.RESOURCES_URL)]).then(function (raw) {
      var contactsDir = EC.loadDirectory(raw[0], now);
      var resourcesDir = ED.loadResources(raw[1], now);
      var entries = ED.buildEntries(contactsDir, resourcesDir, now);
      var get = function (id) { return doc.getElementById(id); };
      var query = get('emergency-hub-query');
      var region = get('emergency-hub-region');
      var groupBy = get('emergency-hub-groupby');
      var attention = get('emergency-hub-attention');
      var route = get('emergency-hub-route');
      var out = get('emergency-hub-results');
      var live = get('emergency-hub-live');
      if (region) {
        if (contactsDir.ok) region.innerHTML = '<option value="">All regions</option>' + EC.renderRegionOptions(contactsDir.regions, DEFAULT_REGION);
        else region.disabled = true;
      }
      function update() {
        var code = region ? region.value : DEFAULT_REGION;
        if (route) route.innerHTML = renderRoute(contactsDir, code, now);
        var results = filterResources(entries, query ? query.value : '', { region: code, attentionOnly: !!(attention && attention.checked) });
        var view = renderHub({ resourcesState: resourcesDir.state, entries: entries, results: results, groupBy: groupBy ? groupBy.value : 'type' });
        if (out) out.innerHTML = view.html;
        if (live) live.textContent = view.summary;
      }
      [[query, 'input'], [region, 'change'], [groupBy, 'change'], [attention, 'change']].forEach(function (pair) {
        if (pair[0]) pair[0].addEventListener(pair[1], update);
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
    HUB_LABELS: HUB_LABELS,
    STATES: STATES,
    UNCATEGORISED: UNCATEGORISED,
    needsAttention: needsAttention,
    attentionSummary: attentionSummary,
    splitByCategory: splitByCategory,
    groupEntries: groupEntries,
    filterResources: filterResources,
    renderBanner: renderBanner,
    renderHub: renderHub,
    renderRoute: renderRoute,
    init: init
  };
});
