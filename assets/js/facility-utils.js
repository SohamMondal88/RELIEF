/**
 * Pure helpers for the facility directory (search, filter, sort, distance).
 * No DOM access so they can be tested with node:test.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FacilityUtils = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FACILITY_TYPES = {
    hospital: 'Hospital',
    phc: 'Primary Health Centre',
    clinic: 'Clinic',
    pharmacy: 'Pharmacy',
    diagnostic: 'Diagnostic Centre'
  };

  // Review states are the policy in docs/FACILITY_VERIFICATION_POLICY.md.
  // 'stale' is also worked out from the date (see reviewStatus), so a record that
  // nobody touched stops looking verified on its own.
  var REVIEW_STATES = ['pending', 'verified', 'stale', 'rejected'];
  var DEFAULT_MAX_AGE_DAYS = 180;
  var DAY_MS = 24 * 60 * 60 * 1000;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  // Great-circle distance in kilometres.
  function haversineKm(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var dLat = toRad(lat2 - lat1);
    var dLng = toRad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function isValidCoord(lat, lng) {
    return typeof lat === 'number' && typeof lng === 'number' &&
      isFinite(lat) && isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  }

  // Number(null), Number('') and Number(false) are all 0, which would turn a broken value
  // into a real-looking point at 0,0. Only numbers and non-empty numeric strings count.
  function toCoord(value) {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '') return Number(value);
    return NaN;
  }

  // Accepts the saved formats seen in the app: {lat, lng} or [lat, lng].
  function parseUserLocation(raw) {
    var value = raw;
    if (typeof raw === 'string') {
      try { value = JSON.parse(raw); } catch (e) { return null; }
    }
    var lat;
    var lng;
    if (Array.isArray(value)) {
      lat = toCoord(value[0]);
      lng = toCoord(value[1]);
    } else if (value && typeof value === 'object') {
      lat = toCoord(value.lat);
      lng = toCoord(value.lng);
    } else {
      return null;
    }
    return isValidCoord(lat, lng) ? { lat: lat, lng: lng } : null;
  }

  // Strict YYYY-MM-DD to UTC midnight in ms, or null. new Date('2026-02-31') would
  // quietly roll over, so the calendar date is checked by round trip.
  function parseDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    var ms = Date.parse(value + 'T00:00:00Z');
    if (isNaN(ms)) return null;
    return new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
  }

  function toDayStart(now) {
    var ms = now == null ? Date.now() : (now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.parse(now)));
    if (isNaN(ms)) ms = Date.now();
    return Math.floor(ms / DAY_MS) * DAY_MS;
  }

  function cleanReviewLog(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(function (e) { return e && typeof e === 'object' && !Array.isArray(e); })
      .map(function (e) { return Object.assign({}, e); });
  }

  function normalizeFacility(raw) {
    if (!raw || typeof raw !== 'object' || !raw.name) return null;
    // Old records only have the boolean `verified`. Keep reading it so nothing breaks,
    // but reviewState wins when both are there.
    var state = REVIEW_STATES.indexOf(raw.reviewState) !== -1
      ? raw.reviewState
      : (raw.verified === true ? 'verified' : 'pending');
    return {
      id: raw.id != null ? String(raw.id) : String(raw.name),
      name: String(raw.name),
      type: raw.type ? String(raw.type) : '',
      district: raw.district ? String(raw.district) : '',
      address: raw.address || null,
      phone: raw.phone || null,
      hours: raw.hours || null,
      services: Array.isArray(raw.services) ? raw.services.map(String) : [],
      accessibility: Array.isArray(raw.accessibility) ? raw.accessibility.map(String) : [],
      lat: typeof raw.lat === 'number' ? raw.lat : null,
      lng: typeof raw.lng === 'number' ? raw.lng : null,
      reviewState: state,
      verified: state === 'verified',
      verifiedBy: raw.verifiedBy ? String(raw.verifiedBy) : null,
      source: raw.source || null,
      lastChecked: raw.lastChecked || null,
      reviewLog: cleanReviewLog(raw.reviewLog)
    };
  }

  // Policy lives in facilities.json ("reviewPolicy") so maintainers can change the
  // window without touching code. Anything that is not a positive whole number of
  // days is ignored.
  function getReviewPolicy(data) {
    var raw = data && typeof data === 'object' && !Array.isArray(data) && data.reviewPolicy;
    var policy = { maxAgeDays: DEFAULT_MAX_AGE_DAYS, byType: {} };
    function ok(n) { return typeof n === 'number' && isFinite(n) && n > 0 && Math.floor(n) === n; }
    if (raw && typeof raw === 'object') {
      if (ok(raw.maxAgeDays)) policy.maxAgeDays = raw.maxAgeDays;
      if (raw.byType && typeof raw.byType === 'object') {
        Object.keys(raw.byType).forEach(function (type) {
          if (ok(raw.byType[type])) policy.byType[type] = raw.byType[type];
        });
      }
    }
    return policy;
  }

  function maxAgeFor(facility, policy) {
    var p = policy || { maxAgeDays: DEFAULT_MAX_AGE_DAYS, byType: {} };
    if (p.byType && p.byType[facility.type]) return p.byType[facility.type];
    return p.maxAgeDays || DEFAULT_MAX_AGE_DAYS;
  }

  // A record only counts as checked when it names a source, a person who checked it
  // and a real date that is not in the future.
  function evidenceProblem(facility, now) {
    if (!facility.source) return 'no-source';
    if (!facility.verifiedBy) return 'no-verifier';
    var day = parseDay(facility.lastChecked);
    if (day === null) return 'no-date';
    if (day > toDayStart(now)) return 'future-date';
    return null;
  }

  /**
   * What state the record is really in today, whatever the stored reviewState says.
   * Returns { state, stored, ageDays, maxAgeDays, reason }.
   *  - 'verified' needs a source, a verifier and a past date, and an age within the window
   *  - a stored 'verified' without that evidence is shown as 'pending' (never as verified)
   *  - a stored 'verified' that is too old is 'stale'
   */
  function reviewStatus(facility, opts) {
    var o = opts || {};
    var maxAgeDays = o.maxAgeDays || maxAgeFor(facility, o.policy);
    var stored = REVIEW_STATES.indexOf(facility.reviewState) !== -1 ? facility.reviewState : 'pending';
    var day = parseDay(facility.lastChecked);
    var ageDays = day === null ? null : Math.floor((toDayStart(o.now) - day) / DAY_MS);
    if (ageDays !== null && ageDays < 0) ageDays = null;
    var result = { state: stored, stored: stored, ageDays: ageDays, maxAgeDays: maxAgeDays, reason: 'stored' };
    if (stored === 'verified') {
      var problem = evidenceProblem(facility, o.now);
      if (problem) {
        result.state = 'pending';
        result.reason = problem;
      } else if (ageDays > maxAgeDays) {
        result.state = 'stale';
        result.reason = 'too-old';
      }
    }
    return result;
  }

  function describeAge(days) {
    if (days == null) return '';
    if (days <= 0) return 'today';
    if (days === 1) return '1 day ago';
    return days + ' days ago';
  }

  /**
   * Text for the public card. Only `verified` is ever worded as verified, and that
   * only when the record has a source and a date.
   * Returns { state, badge, detail }.
   */
  function reviewLabel(facility, opts) {
    var st = reviewStatus(facility, opts);
    var checked = facility.lastChecked && st.ageDays != null
      ? 'last checked ' + describeAge(st.ageDays) + ' (' + facility.lastChecked + ')'
      : '';
    var from = facility.source ? 'source: ' + facility.source : '';
    var parts;
    if (st.state === 'verified') {
      parts = [from, checked].filter(Boolean);
      return { state: 'verified', badge: 'Verified', detail: parts.join(', ') };
    }
    if (st.state === 'stale') {
      parts = [checked || 'flagged for re-checking', from].filter(Boolean);
      return { state: 'stale', badge: 'Needs re-checking', detail: parts.join(', ') + '. Details may have changed, please call ahead.' };
    }
    if (st.state === 'rejected') {
      return { state: 'rejected', badge: 'Could not be confirmed', detail: 'a reviewer could not confirm these details, please call ahead' };
    }
    return {
      state: 'pending',
      badge: 'Not verified',
      detail: facility.source ? 'waiting for review' : 'no source recorded yet'
    };
  }

  function normalizeFacilities(data) {
    var list = Array.isArray(data) ? data : (data && data.facilities);
    if (!Array.isArray(list)) return [];
    return list.map(normalizeFacility).filter(Boolean);
  }

  function uniqueSorted(values) {
    var seen = {};
    values.forEach(function (v) { if (v) seen[v] = true; });
    return Object.keys(seen).sort(function (a, b) { return a.localeCompare(b); });
  }

  // Filter options are built from the data so they always match real records.
  function getFilterOptions(facilities, opts) {
    var services = [];
    var accessibility = [];
    facilities.forEach(function (f) {
      services = services.concat(f.services);
      accessibility = accessibility.concat(f.accessibility || []);
    });
    // The hours choices only exist when some record can back them up (see hoursOptions).
    return {
      types: uniqueSorted(facilities.map(function (f) { return f.type; })),
      districts: uniqueSorted(facilities.map(function (f) { return f.district; })),
      services: uniqueSorted(services),
      accessibility: uniqueSorted(accessibility),
      hours: hoursOptions(facilities, opts)
    };
  }

  function matchesSearch(facility, term) {
    var q = String(term || '').trim().toLowerCase();
    if (!q) return true;
    var haystack = [facility.name, facility.district].concat(facility.services).join(' ').toLowerCase();
    return q.split(/\s+/).every(function (word) { return haystack.indexOf(word) !== -1; });
  }

  // ---- Opening hours (Issue #48) ------------------------------------------
  //
  // `hours` is free text. It is only used to say "open now" when ALL of this holds:
  //   1. the text is in one of the small formats parseHours understands (nothing is guessed)
  //   2. the record is currently 'verified' (source, verifier, a check date inside the window)
  //   3. the day being asked about is listed in the text (a day that is not listed is unknown, not closed)
  //   4. there is a usable clock. Every record is in West Bengal, so the clock is read in India
  //      Standard Time (UTC+5:30, no daylight saving), whatever time zone the device is set to.
  // Anything else is 'unknown'. Unknown is never shown or filtered as open or as closed.

  var DIRECTORY_UTC_OFFSET_MIN = 330;
  var DAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  var HOURS_LABELS = { 'open-now': 'Open now', '24h': 'Open 24 hours', listed: 'Hours listed' };

  function dayFromName(name) {
    var key = String(name || '').slice(0, 3);
    return Object.prototype.hasOwnProperty.call(DAY_INDEX, key) ? DAY_INDEX[key] : null;
  }

  function daysBetween(from, to) {
    var days = [];
    var d = from;
    for (var i = 0; i < 7; i++) {
      days.push(d);
      if (d === to) return days;
      d = (d + 1) % 7;
    }
    return days;
  }

  /**
   * Reads the hours text. Understood: "Open 24 hours", "24/7", and ";"-separated parts such as
   * "Mon-Sat 9:00-15:00; Sun closed", "Daily 08:00-20:00", "Mon-Fri 09:00-13:00; Sat 09:00-12:00"
   * (24 hour clock, start before end). Returns { alwaysOpen, segments: [{ days, start, end, closed }] }
   * or null when the text is anything else.
   */
  function parseHours(text) {
    if (typeof text !== 'string') return null;
    var t = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!t || t.length > 200) return null;
    if (/^(open )?(24 ?(hours?|hrs?)|24\/7|24 ?x ?7|24 hours a day,? 7 days a week)$/.test(t)) {
      return { alwaysOpen: true, segments: [] };
    }
    var parts = t.split(/\s*;\s*/);
    var segments = [];
    var days = '(daily|every day|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*(?: ?- ?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)?)';
    var timed = new RegExp('^' + days + ' (\\d{1,2}):(\\d{2}) ?(?:-|to) ?(\\d{1,2}):(\\d{2})$');
    var closed = new RegExp('^' + days + ' closed$');
    for (var i = 0; i < parts.length; i++) {
      var m = timed.exec(parts[i]);
      var isClosed = false;
      if (!m) { m = closed.exec(parts[i]); isClosed = true; }
      if (!m) return null;
      var set;
      if (m[1] === 'daily' || m[1] === 'every day') {
        set = [0, 1, 2, 3, 4, 5, 6];
      } else {
        var ends = m[1].split(/ ?- ?/);
        var a = dayFromName(ends[0]);
        var b = ends.length > 1 ? dayFromName(ends[1]) : a;
        if (a === null || b === null) return null;
        set = daysBetween(a, b);
      }
      if (isClosed) {
        segments.push({ days: set, start: 0, end: 0, closed: true });
        continue;
      }
      var sh = parseInt(m[2], 10), sm = parseInt(m[3], 10), eh = parseInt(m[4], 10), em = parseInt(m[5], 10);
      if (sh > 23 || sm > 59 || eh > 24 || em > 59 || (eh === 24 && em !== 0)) return null;
      var start = sh * 60 + sm;
      var end = eh * 60 + em;
      if (start >= end) return null; // overnight or reversed ranges are not guessed
      segments.push({ days: set, start: start, end: end, closed: false });
    }
    return segments.length ? { alwaysOpen: false, segments: segments } : null;
  }

  // Day of week and minutes since midnight in the directory's time zone, or null for a bad clock.
  function localClock(now) {
    var ms = now == null ? Date.now() : (now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.parse(now)));
    if (typeof ms !== 'number' || !isFinite(ms)) return null;
    var shifted = new Date(ms + DIRECTORY_UTC_OFFSET_MIN * 60000);
    return { day: shifted.getUTCDay(), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
  }

  /**
   * { status: 'open' | 'closed' | 'unknown', reason, alwaysOpen }.
   * opts: { now, policy }. See the rules above: only a verified, readable, listed-day record can be open or closed.
   */
  function openStatus(facility, opts) {
    var o = opts || {};
    if (!facility || typeof facility.hours !== 'string' || !facility.hours.trim()) return { status: 'unknown', reason: 'no-hours' };
    var parsed = parseHours(facility.hours);
    if (!parsed) return { status: 'unknown', reason: 'unreadable-hours' };
    if (reviewStatus(facility, { now: o.now, policy: o.policy }).state !== 'verified') return { status: 'unknown', reason: 'hours-not-verified' };
    if (parsed.alwaysOpen) return { status: 'open', reason: 'always-open', alwaysOpen: true };
    var clock = localClock(o.now);
    if (!clock) return { status: 'unknown', reason: 'no-clock' };
    var today = parsed.segments.filter(function (s) { return s.days.indexOf(clock.day) !== -1; });
    if (today.length === 0) return { status: 'unknown', reason: 'day-not-listed' };
    var open = today.some(function (s) { return !s.closed && clock.minutes >= s.start && clock.minutes < s.end; });
    return { status: open ? 'open' : 'closed', reason: 'listed-hours', alwaysOpen: false };
  }

  // Which hours choices have at least one record behind them (readable and verified), so no dead options are offered.
  function hoursOptions(facilities, opts) {
    var o = opts || {};
    var listed = false, readable = false, always = false;
    facilities.forEach(function (f) {
      if (typeof f.hours === 'string' && f.hours.trim()) listed = true;
      var parsed = parseHours(f.hours);
      if (parsed && reviewStatus(f, { now: o.now, policy: o.policy }).state === 'verified') {
        readable = true;
        if (parsed.alwaysOpen) always = true;
      }
    });
    var out = [];
    if (readable) out.push('open-now');
    if (always) out.push('24h');
    if (listed) out.push('listed');
    return out;
  }

  function matchesHours(f, mode, c) {
    if (!mode) return true;
    if (mode === 'listed') return typeof f.hours === 'string' && f.hours.trim() !== '';
    var st = openStatus(f, { now: c.now, policy: c.policy });
    if (mode === 'open-now') return st.status === 'open';
    if (mode === '24h') return st.alwaysOpen === true;
    return true;
  }

  function filterFacilities(facilities, criteria) {
    var c = criteria || {};
    return facilities.filter(function (f) {
      if (!matchesSearch(f, c.search)) return false;
      if (c.type && f.type !== c.type) return false;
      if (c.district && f.district !== c.district) return false;
      if (c.service && f.services.indexOf(c.service) === -1) return false;
      if (c.accessibility && (f.accessibility || []).indexOf(c.accessibility) === -1) return false;
      if (c.verifiedOnly && reviewStatus(f, { now: c.now, policy: c.policy }).state !== 'verified') return false;
      return matchesHours(f, c.hours, c);
    });
  }

  /**
   * Same as filterFacilities, plus how many records were left out of an "open now" / "24 hours"
   * answer only because their hours are unknown (not because they are closed).
   */
  function filterWithSummary(facilities, criteria) {
    var c = criteria || {};
    var items = filterFacilities(facilities, c);
    var unknownHours = 0;
    if (c.hours === 'open-now' || c.hours === '24h') {
      var others = filterFacilities(facilities, Object.assign({}, c, { hours: '' }));
      unknownHours = others.filter(function (f) { return openStatus(f, { now: c.now, policy: c.policy }).status === 'unknown'; }).length;
    }
    return { items: items, unknownHours: unknownHours };
  }

  /** The filters in use, as [{ key, label }] for the chips. Search words count as a filter. */
  function describeActiveFilters(criteria) {
    var c = criteria || {};
    var out = [];
    var search = String(c.search || '').trim();
    if (search) out.push({ key: 'search', label: 'Search: ' + search });
    if (c.type) out.push({ key: 'type', label: 'Type: ' + (FACILITY_TYPES[c.type] || c.type) });
    if (c.district) out.push({ key: 'district', label: 'Area: ' + c.district });
    if (c.service) out.push({ key: 'service', label: 'Service: ' + c.service });
    if (c.accessibility) out.push({ key: 'accessibility', label: 'Accessibility: ' + c.accessibility });
    if (c.hours) out.push({ key: 'hours', label: 'Hours: ' + (HOURS_LABELS[c.hours] || c.hours) });
    if (c.verifiedOnly) out.push({ key: 'verifiedOnly', label: 'Verified only' });
    return out;
  }

  function withDistance(facilities, userLocation) {
    var origin = userLocation && isValidCoord(userLocation.lat, userLocation.lng);
    return facilities.map(function (f) {
      var d = null;
      if (origin && isValidCoord(f.lat, f.lng)) {
        d = haversineKm(userLocation.lat, userLocation.lng, f.lat, f.lng);
      }
      return Object.assign({}, f, { distanceKm: d });
    });
  }

  // sortBy: 'distance' or 'name'. Facilities without a distance go last.
  function sortFacilities(facilities, sortBy, userLocation) {
    var list = withDistance(facilities, userLocation);
    list.sort(function (a, b) {
      if (sortBy === 'distance' && userLocation && isValidCoord(userLocation.lat, userLocation.lng)) {
        if (a.distanceKm == null && b.distanceKm == null) return a.name.localeCompare(b.name);
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      }
      return a.name.localeCompare(b.name);
    });
    return list;
  }

  function formatDistance(km) {
    if (km == null || !isFinite(km)) return '';
    return km < 10 ? km.toFixed(1) + ' km away' : Math.round(km) + ' km away';
  }

  // One line version of reviewLabel, kept for callers that want plain text.
  function verificationLabel(facility, opts) {
    var label = reviewLabel(facility, opts);
    if (label.state === 'verified') {
      var parts = ['Verified'];
      if (facility.source) parts.push('source: ' + facility.source);
      if (facility.lastChecked) parts.push('checked ' + facility.lastChecked);
      return parts.join(' - ');
    }
    return label.badge;
  }

  return {
    FACILITY_TYPES: FACILITY_TYPES,
    REVIEW_STATES: REVIEW_STATES,
    DEFAULT_MAX_AGE_DAYS: DEFAULT_MAX_AGE_DAYS,
    parseDay: parseDay,
    getReviewPolicy: getReviewPolicy,
    reviewStatus: reviewStatus,
    reviewLabel: reviewLabel,
    escapeHtml: escapeHtml,
    haversineKm: haversineKm,
    isValidCoord: isValidCoord,
    parseUserLocation: parseUserLocation,
    normalizeFacility: normalizeFacility,
    normalizeFacilities: normalizeFacilities,
    getFilterOptions: getFilterOptions,
    matchesSearch: matchesSearch,
    filterFacilities: filterFacilities,
    sortFacilities: sortFacilities,
    parseHours: parseHours,
    openStatus: openStatus,
    hoursOptions: hoursOptions,
    HOURS_LABELS: HOURS_LABELS,
    filterWithSummary: filterWithSummary,
    describeActiveFilters: describeActiveFilters,
    formatDistance: formatDistance,
    verificationLabel: verificationLabel
  };
});
