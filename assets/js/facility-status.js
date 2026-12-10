/**
 * One set of text labels for the data status of a facility record (Issue #110),
 * used by the facility list, the map popups and the legend so they always agree.
 *
 * States (text label shown to people):
 *   verified     "Verified"               source, verifier and a recent check date are on the record
 *   unverified   "Not verified"           the record says nobody has confirmed it yet
 *   stale        "Needs re-checking"      was verified, but the check is old or flagged
 *   rejected     "Could not be confirmed" a reviewer could not confirm it
 *   demo         "Sample data"            the record is an example (sample: true), never verified
 *   unavailable  "Status unavailable"     the record carries no usable status information
 *
 * Rules:
 *  - A missing or garbled status is "Status unavailable". It is never "Verified".
 *  - A sample record is always "Sample data", even if it says verified.
 *  - "Verified" comes only from FacilityUtils.reviewLabel, which demands evidence.
 *  - The legend lists only the states that appear in the records it is given.
 *  - Every state has a written label. Colour is only an extra.
 * Pure functions, no DOM access, so node:test can require this file.
 */
(function (root, factory) {
  var U = (typeof module === 'object' && module.exports) ? require('./facility-utils.js') : root.FacilityUtils;
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(U);
  } else {
    root.FacilityStatus = factory(U);
  }
})(typeof self !== 'undefined' ? self : this, function (U) {
  'use strict';

  var ORDER = ['verified', 'unverified', 'stale', 'rejected', 'demo', 'unavailable'];

  var META = {
    verified: {
      badge: 'Verified', css: 'badge-verified',
      legend: 'A source, a named checker and a recent check date are recorded for this facility.'
    },
    unverified: {
      badge: 'Not verified', css: 'badge-unverified',
      legend: 'Nobody has confirmed these details yet. Call ahead before travelling.'
    },
    stale: {
      badge: 'Needs re-checking', css: 'badge-stale',
      legend: 'It was verified, but the check is old or a reviewer flagged it. Details may have changed.'
    },
    rejected: {
      badge: 'Could not be confirmed', css: 'badge-rejected',
      legend: 'A reviewer could not confirm these details. Do not rely on them.'
    },
    demo: {
      badge: 'Sample data', css: 'badge-demo',
      legend: 'An example record for demonstration. It is not a real facility and is not checked healthcare information.'
    },
    unavailable: {
      badge: 'Status unavailable', css: 'badge-unavailable',
      legend: 'This record has no usable verification information, so it is not treated as verified.'
    }
  };

  var REVIEW_STATES = ['pending', 'verified', 'stale', 'rejected'];

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** True when the record carries any usable status: a known reviewState or a true/false verified. */
  function hasStatusInfo(record) {
    if (!record || typeof record !== 'object') return false;
    if (typeof record.statusKnown === 'boolean') return record.statusKnown;   // set by FacilityUtils.normalizeFacility
    return REVIEW_STATES.indexOf(record.reviewState) !== -1 || typeof record.verified === 'boolean';
  }

  function isSample(record) {
    return !!record && typeof record === 'object' && (record.sample === true || record.demo === true);
  }

  /**
   * The honest status of one record. Never throws.
   * Returns { key, badge, css, detail, legend }.
   */
  function statusOf(record, opts) {
    var key;
    var detail = '';
    if (isSample(record)) {
      key = 'demo';
      detail = 'example record, not a real facility';
    } else if (!hasStatusInfo(record)) {
      key = 'unavailable';
      detail = 'no verification information in this record';
    } else if (!U || typeof U.reviewLabel !== 'function') {
      key = 'unavailable';
      detail = 'status could not be worked out';
    } else {
      var label = U.reviewLabel(record, opts);
      key = label.state === 'pending' ? 'unverified' : label.state;
      if (!META[key]) key = 'unavailable';
      detail = key === 'unavailable' ? 'status could not be worked out' : label.detail;
    }
    var meta = META[key];
    return { key: key, badge: meta.badge, css: meta.css, detail: detail, legend: meta.legend };
  }

  /** The text badge, same markup for list cards and map popups. */
  function badgeHtml(status) {
    return '<span class="verify-badge ' + esc(status.css) + '" data-status="' + esc(status.key) + '">' + esc(status.badge) + '</span>';
  }

  /** Map popup HTML: name, place and the same status text the list card shows. */
  function popupHtml(record, status) {
    var s = status || statusOf(record);
    var place = record && (record.district || record.location || '');
    return '<b>' + esc(record && record.name) + '</b>' + (place ? '<br>' + esc(place) : '') + '<br>' + badgeHtml(s);
  }

  /** Accessible text for a map marker: the same words as the badge. */
  function markerTitle(record, status) {
    var s = status || statusOf(record);
    return String(record && record.name || '') + ' (' + s.badge + ')';
  }

  /** Counts per state for a list of records: [{ key, badge, legend, count }] in a fixed order, only states that occur. */
  function legendEntries(records, opts) {
    var counts = {};
    (Array.isArray(records) ? records : []).forEach(function (r) {
      var k = statusOf(r, opts).key;
      counts[k] = (counts[k] || 0) + 1;
    });
    return ORDER.filter(function (k) { return counts[k]; }).map(function (k) {
      return { key: k, badge: META[k].badge, css: META[k].css, legend: META[k].legend, count: counts[k] };
    });
  }

  /** Legend HTML. Empty string when there are no records, so no state is described that no record has. */
  function legendHtml(records, opts) {
    var entries = legendEntries(records, opts);
    if (!entries.length) return '';
    return '<h3 class="fs-legend-title">What the data labels mean</h3><ul class="fs-legend-list">' + entries.map(function (e) {
      return '<li class="fs-legend-item"><span class="verify-badge ' + esc(e.css) + '" data-status="' + esc(e.key) + '">' + esc(e.badge) + '</span> ' +
        '<span class="fs-legend-count">' + e.count + (e.count === 1 ? ' record' : ' records') + '</span>' +
        '<span class="fs-legend-text"> ' + esc(e.legend) + '</span></li>';
    }).join('') + '</ul>';
  }

  return {
    ORDER: ORDER,
    META: META,
    hasStatusInfo: hasStatusInfo,
    isSample: isSample,
    statusOf: statusOf,
    badgeHtml: badgeHtml,
    popupHtml: popupHtml,
    markerTitle: markerTitle,
    legendEntries: legendEntries,
    legendHtml: legendHtml
  };
});
