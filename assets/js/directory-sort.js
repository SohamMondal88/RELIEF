/**
 * Safe, deterministic sorting for the provider directories (Issue #86).
 *
 * Only fields that a record really carries can be sorted on:
 *   name       always available
 *   distance   needs a valid position on the record AND a valid saved location for the visitor.
 *              A record without a valid position has no distance and goes last. Nothing is guessed
 *              from address text such as "2 km away".
 *   a flag     a yes/no fact the record states itself, for example "opening hours were supplied"
 *              or "lists home delivery". Records with the flag come first.
 * There is no rating, popularity or "available now" sort, because the directories hold no such data.
 *
 * Every sort is a total order (the chosen key, then name, then id, then the original position),
 * so the same input always gives the same list, whatever the browser's sort does with ties.
 * Pure functions, tested with node:test.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DirectorySort = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function validPoint(lat, lng) {
    return typeof lat === 'number' && typeof lng === 'number' &&
      isFinite(lat) && isFinite(lng) &&
      lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 &&
      !(lat === 0 && lng === 0);
  }

  // The visitor's saved position: {lat, lng} or [lat, lng]. Anything else is no position.
  function toOrigin(location) {
    if (Array.isArray(location)) return validPoint(location[0], location[1]) ? { lat: location[0], lng: location[1] } : null;
    if (location && typeof location === 'object' && validPoint(location.lat, location.lng)) return { lat: location.lat, lng: location.lng };
    return null;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var toRad = function (d) { return (d * Math.PI) / 180; };
    var dLat = toRad(lat2 - lat1);
    var dLng = toRad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function hasPoint(item) {
    return Boolean(item) && validPoint(item.lat, item.lng);
  }

  /** Kilometres between a valid origin and a record with a valid position, otherwise null. */
  function distanceKm(origin, item) {
    var o = toOrigin(origin);
    if (!o || !hasPoint(item)) return null;
    return haversineKm(o.lat, o.lng, item.lat, item.lng);
  }

  function nameOf(item) {
    return item && typeof item.name === 'string' ? item.name.trim() : '';
  }

  function compareText(a, b) {
    var x = a.toLowerCase();
    var y = b.toLowerCase();
    if (x < y) return -1;
    if (x > y) return 1;
    return a < b ? -1 : (a > b ? 1 : 0);
  }

  // Hours count as supplied when there is real text, or an object with at least one non-empty value.
  function hasHours(item) {
    var h = item && item.hours;
    if (typeof h === 'string') return h.trim() !== '';
    if (h && typeof h === 'object' && !Array.isArray(h)) {
      return Object.keys(h).some(function (k) { return typeof h[k] === 'string' && h[k].trim() !== ''; });
    }
    return false;
  }

  var DEFAULT_FLAGS = { hours: hasHours };

  /**
   * Sorts a copy of `items`. opts:
   *   by       'name' (default), 'distance', or a key of `flags`
   *   origin   the visitor's saved location, for 'distance'
   *   flags    { key: item => boolean } extra yes/no sorts (merged over { hours })
   * Returns { items, by, requested, fallback, reason, withoutDistance, flagged }:
   *   items            copies of the records, each with `distanceKm` (a number or null)
   *   by               the sort that was really applied
   *   fallback         true when `requested` could not be honoured (it falls back to name)
   *   reason           'no-origin' | 'no-positions' | 'unknown-sort' | ''
   *   withoutDistance  records without a distance (listed last under a distance sort)
   *   flagged          for a flag sort, how many records have the flag
   */
  function sort(items, opts) {
    var o = opts || {};
    var flags = Object.assign({}, DEFAULT_FLAGS, o.flags || {});
    var requested = o.by || 'name';
    var list = Array.isArray(items) ? items : [];
    var origin = toOrigin(o.origin);

    var rows = list.map(function (item, index) {
      var copy = Object.assign({}, item);
      copy.distanceKm = distanceKm(origin, item);
      return { item: copy, index: index };
    });

    var by = 'name';
    var reason = '';
    if (requested === 'distance') {
      if (!origin) reason = 'no-origin';
      else if (!rows.some(function (r) { return r.item.distanceKm !== null; })) reason = 'no-positions';
      else by = 'distance';
    } else if (requested !== 'name') {
      if (typeof flags[requested] === 'function') by = requested;
      else reason = 'unknown-sort';
    }

    var flagFn = by !== 'name' && by !== 'distance' ? flags[by] : null;
    var flagOf = function (r) { try { return Boolean(flagFn(r.item)); } catch (e) { return false; } };

    rows.sort(function (a, b) {
      if (by === 'distance') {
        var da = a.item.distanceKm;
        var db = b.item.distanceKm;
        if (da === null && db !== null) return 1;
        if (da !== null && db === null) return -1;
        if (da !== null && da !== db) return da - db;
      } else if (flagFn) {
        var fa = flagOf(a);
        var fb = flagOf(b);
        if (fa !== fb) return fa ? -1 : 1;
      }
      var byName = compareText(nameOf(a.item), nameOf(b.item));
      if (byName !== 0) return byName;
      var byId = compareText(String(a.item.id == null ? '' : a.item.id), String(b.item.id == null ? '' : b.item.id));
      if (byId !== 0) return byId;
      return a.index - b.index;
    });

    return {
      items: rows.map(function (r) { return r.item; }),
      by: by,
      requested: requested,
      fallback: by !== requested,
      reason: reason,
      withoutDistance: by === 'distance' ? rows.filter(function (r) { return r.item.distanceKm === null; }).length : 0,
      flagged: flagFn ? rows.filter(flagOf).length : 0
    };
  }

  /**
   * Which sort choices are honest for this data. `choices` is [{ value, label, flag? }] in display order
   * (name first). A choice is dropped when no record could be ordered by it:
   *   distance needs a record with a valid position; a flag needs a record that has it.
   * The visitor's location is not needed to OFFER distance: choosing it without a location says so.
   */
  function availableSorts(items, choices, flags) {
    var list = Array.isArray(items) ? items : [];
    var all = Object.assign({}, DEFAULT_FLAGS, flags || {});
    return (choices || []).filter(function (c) {
      if (c.value === 'name') return true;
      if (c.value === 'distance') return list.some(hasPoint);
      return typeof all[c.value] === 'function' && list.some(function (item) {
        try { return Boolean(all[c.value](item)); } catch (e) { return false; }
      });
    });
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /**
   * One sentence for the live status region, or '' when the default A to Z order needs no comment.
   * labels: { flag: 'text for a flag sort' }, noun: 'results'
   */
  function describe(result, labels, noun) {
    var r = result || {};
    var l = labels || {};
    var what = noun || 'results';
    if (r.fallback) {
      if (r.reason === 'no-origin') return 'Distance sorting needs your location, so the list is sorted A to Z. Use the "Use my location" button.';
      if (r.reason === 'no-positions') return 'None of these ' + what + ' has a usable position, so they cannot be sorted by distance. The list is sorted A to Z.';
      return 'That sort is not available, so the list is sorted A to Z.';
    }
    if (r.by === 'distance') {
      var tail = r.withoutDistance > 0
        ? ' ' + plural(r.withoutDistance, 'result has', 'results have') + ' no usable position and ' + (r.withoutDistance === 1 ? 'is' : 'are') + ' listed last, A to Z.'
        : '';
      return 'Sorted by distance from your saved location.' + tail;
    }
    if (r.by !== 'name' && r.by) {
      return 'Sorted with ' + (l[r.by] || r.by) + ' first (' + r.flagged + ' of ' + (r.items || []).length + '), then A to Z.';
    }
    return '';
  }

  /**
   * The filters in use as short labels, for the status line and the "try removing" hint.
   * entries: [{ label, value, text }] where `text` is what the person sees for the chosen value.
   * Empty values are skipped. Returns [{ label: 'Type: Chain Pharmacy' }, ...] as plain strings.
   */
  function activeFilterLabels(entries) {
    return (entries || []).filter(function (e) {
      return e && e.value !== undefined && e.value !== null && String(e.value).trim() !== '' && e.value !== false;
    }).map(function (e) {
      var shown = e.text !== undefined && e.text !== null && String(e.text).trim() !== '' ? e.text : e.value;
      return e.label + ': ' + String(shown).trim();
    });
  }

  function formatDistance(km) {
    if (typeof km !== 'number' || !isFinite(km) || km < 0) return '';
    return km < 10 ? km.toFixed(1) + ' km away' : Math.round(km) + ' km away';
  }

  /**
   * Keeps a sort <select> honest: removes choices the data cannot back up and adds the ones it can.
   * choices: [{ value, label, flag? }] in display order; the first is the default and is never removed.
   * Returns the list of offered values.
   */
  function syncSelect(select, items, choices, flags) {
    if (!select) return [];
    var offered = availableSorts(items, choices, flags).map(function (c) { return c.value; });
    var current = select.value;
    var existing = Array.prototype.slice.call(select.options || select.children || []);
    existing.forEach(function (option) {
      if (offered.indexOf(option.value) === -1) select.removeChild(option);
    });
    var have = Array.prototype.slice.call(select.options || select.children || []).map(function (o) { return o.value; });
    (choices || []).forEach(function (c) {
      if (offered.indexOf(c.value) === -1 || have.indexOf(c.value) !== -1) return;
      var option = document.createElement('option');
      option.value = c.value;
      option.textContent = c.label;
      select.appendChild(option);
    });
    if (offered.indexOf(current) !== -1) select.value = current;
    else if (offered.length) select.value = offered[0];
    return offered;
  }

  return {
    validPoint: validPoint,
    toOrigin: toOrigin,
    hasPoint: hasPoint,
    hasHours: hasHours,
    distanceKm: distanceKm,
    sort: sort,
    availableSorts: availableSorts,
    syncSelect: syncSelect,
    formatDistance: formatDistance,
    activeFilterLabels: activeFilterLabels,
    describe: describe
  };
});
