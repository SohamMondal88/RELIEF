/**
 * Provenance and review metadata for health content (Issue #79).
 *
 * One small record says where a first aid article or public health resource
 * came from and whether anyone has checked it:
 *
 *   { status: 'not-reviewed' | 'source-checked' | 'clinical-review',
 *     source: { name, url },       // url must be https
 *     lastReviewed: 'YYYY-MM-DD',  // real date, not in the future
 *     nextReview: 'YYYY-MM-DD',    // optional, after lastReviewed
 *     reviewer: 'Name, role' }     // needed for clinical-review
 *
 * The statuses are the ones in docs/FIRST_AID_REVIEW_CHECKLIST.md section 2.
 * Rules this file enforces:
 *  - A missing, null or malformed record is shown as "Not reviewed" with a
 *    plain fallback. Nothing is guessed or filled in.
 *  - A claimed status is only shown if the record backs it up: source-checked
 *    needs a linkable https source and a real date; clinical-review also needs
 *    a named reviewer. Otherwise the record is shown as not reviewed.
 *  - Dates are always written the same way (10 Dec 2026), never from the
 *    browser locale.
 *  - Old reviews are flagged "Review overdue".
 * No DOM access in the helpers, so node:test can require this file.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ProvenanceMeta = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY_MS = 24 * 60 * 60 * 1000;
  var DEFAULT_REVIEW_DAYS = 183;   // about 6 months, the limit in docs/FIRST_AID_REVIEW_CHECKLIST.md
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var STATUS_LABELS = {
    'not-reviewed': 'Not reviewed',
    'source-checked': 'Checked against its source (not a clinical review)',
    'clinical-review': 'Clinical review recorded'
  };

  var FALLBACK_TEXT = 'No source or review date has been recorded for this content, so it has not been reviewed. ' +
    'Treat it as general information. In an emergency call your local emergency number.';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function text(v) { return typeof v === 'string' && v.trim() !== '' ? v.trim() : ''; }

  /** Strict YYYY-MM-DD that is a real calendar date. Returns a UTC Date or null. */
  function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    var y = Number(value.slice(0, 4)), m = Number(value.slice(5, 7)), d = Number(value.slice(8, 10));
    var date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date;
  }

  /** The one date format used everywhere: "10 Dec 2026". Empty string for anything that is not a real date. */
  function formatDate(value) {
    var d = parseDate(value);
    return d ? d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() : '';
  }

  function httpsUrl(value) {
    if (typeof value !== 'string' || /\s/.test(value)) return null;
    try {
      var u = new URL(value);
      return u.protocol === 'https:' && u.hostname ? u.href : null;
    } catch (e) {
      return null;
    }
  }

  function nowMs(now) {
    if (now instanceof Date) return now.getTime();
    return typeof now === 'number' && isFinite(now) ? now : Date.now();
  }

  /**
   * Works out what can honestly be shown for one record. Never throws.
   * Returns { status, label, declared, hasRecord, source, lastReviewed, dateText, nextReview,
   *           nextText, overdue, reviewer, problems }.
   */
  function describe(raw, now) {
    var problems = [];
    var out = {
      status: 'not-reviewed', label: STATUS_LABELS['not-reviewed'], declared: null, hasRecord: false,
      source: null, lastReviewed: null, dateText: '', nextReview: null, nextText: '', overdue: false,
      reviewer: '', problems: problems
    };
    if (!isObject(raw)) {
      if (raw !== undefined && raw !== null) problems.push('record is not an object');
      return out;
    }
    out.hasRecord = true;

    var declared = raw.status;
    if (declared !== undefined && !Object.prototype.hasOwnProperty.call(STATUS_LABELS, declared)) {
      problems.push('unknown status');
      declared = 'not-reviewed';
    }
    out.declared = declared === undefined ? 'not-reviewed' : declared;

    // source
    if (raw.source !== undefined && raw.source !== null && !isObject(raw.source)) problems.push('source is not an object');
    if (isObject(raw.source)) {
      var url = httpsUrl(raw.source.url);
      var name = text(raw.source.name);
      if (raw.source.url !== undefined && raw.source.url !== null && raw.source.url !== '' && !url) problems.push('source link is not a valid https link');
      if (url && !name) name = new URL(url).hostname;
      if (name || url) out.source = { name: name, url: url };
    }

    // dates
    var reviewed = null;
    if (raw.lastReviewed !== undefined && raw.lastReviewed !== null && raw.lastReviewed !== '') {
      reviewed = parseDate(raw.lastReviewed);
      if (!reviewed) problems.push('lastReviewed is not a real YYYY-MM-DD date');
      else if (reviewed.getTime() > nowMs(now) + DAY_MS) { problems.push('lastReviewed is in the future'); reviewed = null; }
    }
    var next = null;
    if (raw.nextReview !== undefined && raw.nextReview !== null && raw.nextReview !== '') {
      next = parseDate(raw.nextReview);
      if (!next) problems.push('nextReview is not a real YYYY-MM-DD date');
      else if (reviewed && next.getTime() <= reviewed.getTime()) { problems.push('nextReview is not after lastReviewed'); next = null; }
    }
    var reviewer = text(raw.reviewer);

    // does the record back up what it claims?
    var effective = out.declared;
    if (effective !== 'not-reviewed') {
      if (!(out.source && out.source.url)) { problems.push(effective + ' needs a linkable https source'); effective = 'not-reviewed'; }
      else if (!reviewed) { problems.push(effective + ' needs a real review date'); effective = 'not-reviewed'; }
      else if (effective === 'clinical-review' && !reviewer) { problems.push('clinical-review needs a named reviewer'); effective = 'not-reviewed'; }
    }

    out.status = effective;
    out.label = STATUS_LABELS[effective];
    if (effective !== 'not-reviewed') {
      out.lastReviewed = raw.lastReviewed;
      out.dateText = formatDate(raw.lastReviewed);
      var due = next ? next.getTime() : reviewed.getTime() + DEFAULT_REVIEW_DAYS * DAY_MS;
      if (next) { out.nextReview = raw.nextReview; out.nextText = formatDate(raw.nextReview); }
      out.overdue = due < nowMs(now);
      if (effective === 'clinical-review') out.reviewer = reviewer;
    }
    return out;
  }

  /**
   * HTML block for one record. Always returns something: a record with nothing
   * usable gets the plain "not reviewed" fallback instead of a blank.
   */
  function render(raw, now) {
    var d = describe(raw, now);
    var html = '<div class="provenance provenance-' + d.status + (d.overdue ? ' provenance-overdue' : '') + '" data-provenance="' + d.status + '"' +
      (d.overdue ? ' data-overdue="true"' : '') + '>';
    html += '<p class="provenance-status"><strong>' + esc(d.label) + '</strong>' +
      (d.overdue ? ' <span class="provenance-flag">Review overdue</span>' : '') + '</p>';
    if (d.source) {
      html += '<p class="provenance-source">Source: ' + (d.source.url
        ? '<a href="' + esc(d.source.url) + '" rel="noopener noreferrer">' + esc(d.source.name) + '</a>'
        : esc(d.source.name) + ' (no valid link recorded)') + '</p>';
    } else {
      html += '<p class="provenance-source">Source: none recorded</p>';
    }
    if (d.status === 'not-reviewed') {
      html += '<p class="provenance-date">Review date: none recorded</p>';
      if (!d.source) html += '<p class="provenance-note">' + esc(FALLBACK_TEXT) + '</p>';
      else html += '<p class="provenance-note">A source is named but nobody has recorded checking this content against it.</p>';
    } else {
      html += '<p class="provenance-date">Last reviewed: <time datetime="' + esc(d.lastReviewed) + '">' + esc(d.dateText) + '</time>' +
        (d.nextText ? ' &middot; Next review due: <time datetime="' + esc(d.nextReview) + '">' + esc(d.nextText) + '</time>' : '') + '</p>';
      if (d.reviewer) html += '<p class="provenance-reviewer">Reviewer: ' + esc(d.reviewer) + '</p>';
      if (d.overdue) html += '<p class="provenance-note">The last review is out of date. The content may have changed at its source.</p>';
    }
    return html + '</div>';
  }

  return {
    STATUS_LABELS: STATUS_LABELS,
    FALLBACK_TEXT: FALLBACK_TEXT,
    DEFAULT_REVIEW_DAYS: DEFAULT_REVIEW_DAYS,
    parseDate: parseDate,
    formatDate: formatDate,
    describe: describe,
    render: render
  };
});
