/**
 * Saved facilities (Issue #54).
 *
 * A person can save a facility to find it again, also offline. The list is kept in this
 * browser only (localStorage, key relief_saved_facilities, read through storage-schema.js).
 * RELIEF has no account sync for it, so nothing here says or implies otherwise.
 *
 *  - what is stored: id, name, address or area, phone and the date it was saved. Never the
 *    visitor's position, and not the facility's coordinates either (they are not needed to show
 *    or call a saved facility, and Directions comes from the live list).
 *  - duplicates: saving a saved facility again changes nothing. A list that already holds
 *    duplicates (an older build, a hand edit) is cleaned when it is read.
 *  - a storage failure (blocked, full, private mode) never throws. save() and remove() return
 *    { ok: false, reason } and the list in memory and on screen is left as it was.
 *  - a saved facility that is no longer in the directory is flagged 'unavailable' (reconcile),
 *    and one whose details differ from the directory is flagged 'changed'. It is kept until
 *    the person removes it.
 *
 * Pure apart from the storage object it is given, so it is tested with node:test.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./storage-schema.js'));
  } else {
    root.SavedFacilities = factory(root.ReliefStorageSchema);
  }
})(typeof self !== 'undefined' ? self : this, function (schema) {
  'use strict';

  var KEY = 'relief_saved_facilities';
  var MAX_ITEMS = 100;
  var LIMITS = { name: 200, location: 300, phone: 40 };

  var SYNC_MESSAGE = 'Saved on this device only. They are not synced to an account or other devices, and signing in does not change that. Clearing your browser data removes them.';
  var OFFLINE_MESSAGE = 'You are offline. Saving and removing still work on this device.';

  function text(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }

  /**
   * The only fields that are ever stored for a facility. Returns null for something that is not a
   * facility (no id or no name).
   */
  function snapshot(facility, now) {
    if (!facility || typeof facility !== 'object') return null;
    var idOk = typeof facility.id === 'string' ? facility.id.trim() !== '' : (typeof facility.id === 'number' && isFinite(facility.id));
    var name = text(facility.name, LIMITS.name);
    if (!idOk || !name) return null;
    var out = {
      id: String(facility.id).trim(),
      name: name,
      location: text(facility.location, LIMITS.location) || text(facility.address, LIMITS.location) || text(facility.district, LIMITS.location),
      phone: text(facility.phone, LIMITS.phone),
      savedAt: typeof now === 'number' && isFinite(now) ? now : Date.now()
    };
    return out;
  }

  // A stored record cleaned to the fields above. Anything extra (older builds kept lat and lng) is dropped.
  function clean(record) {
    var saved = typeof record.savedAt === 'number' && isFinite(record.savedAt) ? record.savedAt : 0;
    var s = snapshot({ id: record.id, name: record.name, location: record.location, phone: record.phone }, saved);
    return s;
  }

  function sameFields(a, b) {
    var ka = Object.keys(a).sort();
    var kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every(function (k, i) { return k === kb[i] && a[k] === b[k]; });
  }

  /**
   * deps: { storage, now }  storage is localStorage or any { getItem, setItem }. A missing or
   * throwing storage is fine: the store then reports { available: false }.
   */
  function create(deps) {
    var d = deps || {};
    var nowFn = typeof d.now === 'function' ? d.now : Date.now;

    function storage() { return d.storage || null; }

    // { available, items, tidy } where tidy says the stored text should be rewritten.
    function read() {
      var st = storage();
      if (!st) return { available: false, items: [], tidy: false };
      var raw;
      try {
        raw = st.getItem(KEY);
      } catch (e) {
        return { available: false, items: [], tidy: false };
      }
      if (raw === null || raw === undefined) return { available: true, items: [], tidy: false };
      var records;
      if (schema && typeof schema.loadSavedFacilities === 'function') {
        records = schema.loadSavedFacilities(st);
      } else {
        try { var parsed = JSON.parse(raw); records = Array.isArray(parsed) ? parsed : null; } catch (e) { records = null; }
      }
      if (!records) return { available: true, items: [], tidy: true };
      var seen = {};
      var items = [];
      records.forEach(function (record) {
        var c = record && typeof record === 'object' ? clean(record) : null;
        if (!c || seen[c.id]) return;
        seen[c.id] = true;
        items.push(c);
      });
      var rawCount;
      try { rawCount = JSON.parse(raw).length; } catch (e) { rawCount = -1; }
      // Rewrite when records were dropped or merged, or kept anything beyond the fields above (old builds stored coordinates).
      var tidy = rawCount !== items.length || records.some(function (r) { var c = clean(r); return !c || !sameFields(r, c); });
      return { available: true, items: items, tidy: tidy };
    }

    function write(items) {
      var st = storage();
      if (!st) return false;
      try {
        st.setItem(KEY, JSON.stringify(items));
        return true;
      } catch (e) {
        return false;
      }
    }

    function list() { return read().items; }

    function isSaved(id) {
      var key = String(id);
      return read().items.some(function (item) { return item.id === key; });
    }

    /**
     * Saves a facility. Returns { ok, duplicate, reason, items }:
     *   ok true, duplicate false   saved now
     *   ok true, duplicate true    it was already saved, nothing changed
     *   ok false, reason 'invalid' | 'full' | 'storage'
     */
    function save(facility) {
      var snap = snapshot(facility, nowFn());
      if (!snap) return { ok: false, reason: 'invalid', items: list() };
      var current = read();
      if (!current.available) return { ok: false, reason: 'storage', items: [] };
      if (current.items.some(function (item) { return item.id === snap.id; })) {
        return { ok: true, duplicate: true, items: current.items };
      }
      if (current.items.length >= MAX_ITEMS) return { ok: false, reason: 'full', items: current.items };
      var next = current.items.concat([snap]);
      if (!write(next)) return { ok: false, reason: 'storage', items: current.items };
      return { ok: true, duplicate: false, items: next };
    }

    /** Removes a saved facility (saved or not). Returns { ok, removed, reason, items }. */
    function remove(id) {
      var key = String(id);
      var current = read();
      if (!current.available) return { ok: false, reason: 'storage', items: [] };
      var next = current.items.filter(function (item) { return item.id !== key; });
      if (next.length === current.items.length && !current.tidy) return { ok: true, removed: false, items: next };
      if (!write(next)) return { ok: false, reason: 'storage', items: current.items };
      return { ok: true, removed: next.length !== current.items.length, items: next };
    }

    function toggle(facility) {
      var id = facility && facility.id;
      if (id !== undefined && id !== null && isSaved(id)) {
        var removed = remove(id);
        return Object.assign({ saved: false }, removed);
      }
      var saved = save(facility);
      return Object.assign({ saved: saved.ok }, saved);
    }

    /** Rewrites the stored list once when it holds duplicates, broken records or extra fields (such as old coordinates). */
    function tidy() {
      var current = read();
      if (!current.available || !current.tidy) return false;
      return write(current.items);
    }

    return { list: list, isSaved: isSaved, save: save, remove: remove, toggle: toggle, tidy: tidy, available: function () { return read().available; } };
  }

  /**
   * Compares saved copies with the live directory. Only call this once the directory has loaded,
   * so a failed load never marks everything as gone.
   *  status 'available'    the facility is in the directory and its name, area and phone match
   *  status 'changed'      it is in the directory but name, area or phone differ from the saved copy
   *  status 'unavailable'  it is not in the directory any more
   * Returns copies of the saved records with `status` and, when it is there, `current`.
   */
  function reconcile(saved, facilities) {
    var byId = {};
    (facilities || []).forEach(function (f) { if (f && f.id !== undefined && f.id !== null) byId[String(f.id)] = f; });
    return (saved || []).map(function (item) {
      var live = byId[item.id];
      if (!live) return Object.assign({}, item, { status: 'unavailable' });
      var liveSnap = snapshot(live, 0);
      var differs = liveSnap && (liveSnap.name !== item.name || liveSnap.location !== item.location || liveSnap.phone !== item.phone);
      return Object.assign({}, item, { status: differs ? 'changed' : 'available', current: live });
    });
  }

  /** What to tell the person about where their list lives. env: { online, storageAvailable } */
  function syncInfo(env) {
    var e = env || {};
    var lines = [];
    if (e.storageAvailable === false) {
      lines.push('This browser is blocking storage, so a facility cannot be saved and a saved list cannot be kept. Allow site storage or leave private browsing to use this.');
    } else {
      lines.push(SYNC_MESSAGE);
    }
    if (e.online === false) lines.push(OFFLINE_MESSAGE);
    return { mode: 'device-only', synced: false, message: lines.join(' ') };
  }

  var FAILURE_MESSAGES = {
    storage: 'Could not save: this browser blocked or has no room for saved data. Nothing was changed.',
    full: 'Your saved list is full (' + MAX_ITEMS + '). Remove one to save another.',
    invalid: 'This facility could not be saved because its record is incomplete.'
  };

  return {
    KEY: KEY,
    MAX_ITEMS: MAX_ITEMS,
    FAILURE_MESSAGES: FAILURE_MESSAGES,
    snapshot: snapshot,
    create: create,
    reconcile: reconcile,
    syncInfo: syncInfo
  };
});
