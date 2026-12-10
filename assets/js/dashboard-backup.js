/**
 * Relief - export and import of the dashboard data kept in this browser (Issue #82).
 *
 * A backup is a plain JSON file the user downloads and later chooses again. It holds the
 * medicine reminders and the health timeline from this browser, nothing else. It is a copy of
 * what the user typed on this device. It is NOT a verified medical record and RELIEF does not
 * upload it anywhere.
 *
 * Pure logic with no DOM access, so it runs under node:test.
 *
 * Import is all or nothing:
 *   1. checkFileMeta()  rejects a file that is too big or not JSON before it is read.
 *   2. parseBackup()    validates the WHOLE file (format, version, every entry) and returns a
 *                       clean copy. Nothing is written.
 *   3. describeImport() tells the user what would be replaced (preview).
 *   4. applyImport()    writes both keys, and puts the old values back if anything fails.
 *
 * File layout (schemaVersion 1):
 *   { format: 'relief-dashboard-backup', schemaVersion: 1, exportedAt: ISO time, notice: text,
 *     data: { reminders: [ ... ], history: [ ... ] } }
 *
 * To change the layout later: raise SCHEMA_VERSION, keep a reader for each older version in
 * READERS, and add tests with a file of the old version.
 */
(function (root, factory) {
  var R = typeof require === 'function' && typeof module !== 'undefined' && module.exports
    ? require('./reminders.js')
    : root.ReliefReminders;
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory(R);
  } else {
    root.ReliefDashboardBackup = factory(R);
  }
}(typeof self !== 'undefined' ? self : this, function (R) {
  'use strict';

  var FORMAT = 'relief-dashboard-backup';
  var SCHEMA_VERSION = 1;
  var REMINDERS_KEY = 'relief_reminders_v1';
  var HISTORY_KEY = 'relief_history_v1';
  var MAX_FILE_BYTES = 256 * 1024;
  var MAX_REMINDERS = 200;
  var MAX_HISTORY = 200;
  var MAX_ERRORS_SHOWN = 8;
  var MAX_NAME = 80;
  var MAX_NOTE = 300;
  var MAX_TIMEZONE = 64;
  var MAX_ID = 64;
  var MAX_HISTORY_TEXT = 200;

  var NOTICE = 'This file is a copy of what you entered in RELIEF on one device. It is not a verified medical record. ' +
    'Anyone who has the file can read it, so keep it somewhere private.';

  var STATUSES = ['active', 'paused', 'completed'];
  var CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
  var ID_PATTERN = /^[A-Za-z0-9_.-]+$/;

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  // ---------- export ----------

  /**
   * Builds the backup object from storage. Reads through the same loaders the dashboard uses,
   * so what is exported is what the page shows. The "last notified" bookkeeping is left out:
   * it only belongs to the device that showed the reminder.
   */
  function buildBackup(storage, now) {
    var when = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
    var reminders = R.loadReminders(storage).slice(0, MAX_REMINDERS).map(function (r) {
      return {
        id: r.id,
        medicine: r.medicine,
        instructions: r.instructions,
        time: r.time,
        startDate: r.startDate,
        endDate: r.endDate,
        status: r.status,
        scheduleMode: r.scheduleMode,
        timeZone: r.timeZone
      };
    });
    var history = R.loadHistory(storage, HISTORY_KEY, []).slice(0, MAX_HISTORY).map(function (h) {
      return { date: h.date, event: h.event, status: h.status };
    });
    return {
      format: FORMAT,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: when.toISOString(),
      notice: NOTICE,
      data: { reminders: reminders, history: history }
    };
  }

  function serializeBackup(backup) {
    return JSON.stringify(backup, null, 2);
  }

  function backupFileName(now) {
    var when = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
    return 'relief-dashboard-backup-' + when.toISOString().slice(0, 10) + '.json';
  }

  // ---------- reading a file ----------

  /** Checks what the browser tells us about the chosen file, before reading it. */
  function checkFileMeta(file) {
    if (!file || typeof file !== 'object') return { ok: false, code: 'no-file', message: 'No file was chosen.' };
    var name = typeof file.name === 'string' ? file.name : '';
    var type = typeof file.type === 'string' ? file.type : '';
    if (!/\.json$/i.test(name) && type !== 'application/json') {
      return { ok: false, code: 'wrong-type', message: 'That is not a JSON file. Choose a ".json" backup made by RELIEF.' };
    }
    if (type && type !== 'application/json' && type !== 'text/json' && type !== 'text/plain' && type !== 'application/octet-stream') {
      return { ok: false, code: 'wrong-type', message: 'That is not a JSON file. Choose a ".json" backup made by RELIEF.' };
    }
    if (typeof file.size !== 'number' || !isFinite(file.size) || file.size < 0) {
      return { ok: false, code: 'wrong-type', message: 'The size of that file could not be read.' };
    }
    if (file.size > MAX_FILE_BYTES) {
      return { ok: false, code: 'too-large', message: 'That file is too large for a RELIEF backup (limit ' + Math.round(MAX_FILE_BYTES / 1024) + ' KB). Nothing was changed.' };
    }
    if (file.size === 0) return { ok: false, code: 'empty', message: 'That file is empty. Nothing was changed.' };
    return { ok: true };
  }

  function fail(code, message, errors) {
    return { ok: false, code: code, message: message + ' Nothing was changed.', errors: errors || [] };
  }

  // ---------- validation ----------

  function checkText(value, label, max, required, errors) {
    if (typeof value !== 'string') { errors.push(label + ' must be text.'); return null; }
    var text = value.trim();
    if (required && !text) { errors.push(label + ' is empty.'); return null; }
    if (text.length > max) { errors.push(label + ' is longer than ' + max + ' characters.'); return null; }
    if (CONTROL_CHARS.test(text)) { errors.push(label + ' contains control characters.'); return null; }
    return text;
  }

  /** Returns a clean reminder, or null after pushing the reasons to errors. */
  function cleanReminder(raw, index, errors) {
    var label = 'Reminder ' + (index + 1);
    if (!isPlainObject(raw)) { errors.push(label + ' is not an object.'); return null; }
    var before = errors.length;

    var id = raw.id;
    if (typeof id !== 'string' || !id || id.length > MAX_ID || !ID_PATTERN.test(id)) {
      errors.push(label + ' has no valid id.');
      id = null;
    }
    var medicine = checkText(raw.medicine, label + ' medicine', MAX_NAME, true, errors);
    var instructions = has(raw, 'instructions') ? checkText(raw.instructions, label + ' note', MAX_NOTE, false, errors) : '';
    if (!R.isValidTime(raw.time)) errors.push(label + ' time must be HH:MM.');

    var startDate = has(raw, 'startDate') ? raw.startDate : '';
    var endDate = has(raw, 'endDate') ? raw.endDate : '';
    if (startDate !== '' && !R.isValidDate(startDate)) errors.push(label + ' start date is not a real date (YYYY-MM-DD).');
    if (endDate !== '' && !R.isValidDate(endDate)) errors.push(label + ' end date is not a real date (YYYY-MM-DD).');
    if (R.isValidDate(startDate) && R.isValidDate(endDate) && endDate < startDate) errors.push(label + ' ends before it starts.');

    var status = has(raw, 'status') ? raw.status : 'active';
    if (STATUSES.indexOf(status) === -1) errors.push(label + ' status is not one of ' + STATUSES.join(', ') + '.');

    var scheduleMode = has(raw, 'scheduleMode') ? raw.scheduleMode : 'local';
    if (scheduleMode !== 'local' && scheduleMode !== 'fixed') errors.push(label + ' schedule mode must be local or fixed.');
    var timeZone = has(raw, 'timeZone') ? raw.timeZone : '';
    if (typeof timeZone !== 'string' || timeZone.length > MAX_TIMEZONE || CONTROL_CHARS.test(timeZone)) {
      errors.push(label + ' time zone is not valid.');
    } else if (scheduleMode === 'fixed' && !R.isValidTimeZone(timeZone)) {
      errors.push(label + ' uses a fixed time zone this browser does not know.');
    }

    if (errors.length > before) return null;
    return {
      id: id,
      medicine: medicine.replace(/\s+/g, ' '),
      instructions: instructions,
      time: raw.time,
      startDate: startDate,
      endDate: endDate,
      status: status,
      scheduleMode: scheduleMode,
      timeZone: timeZone,
      lastNotifiedOn: '',
      lastNotifiedAtMs: 0
    };
  }

  function cleanHistoryEntry(raw, index, errors) {
    var label = 'Timeline entry ' + (index + 1);
    if (!isPlainObject(raw)) { errors.push(label + ' is not an object.'); return null; }
    var before = errors.length;
    if (!R.isValidDate(raw.date)) errors.push(label + ' date is not a real date (YYYY-MM-DD).');
    var event = checkText(raw.event, label + ' event', MAX_HISTORY_TEXT, true, errors);
    var status = checkText(raw.status, label + ' status', MAX_HISTORY_TEXT, false, errors);
    if (errors.length > before) return null;
    return { date: raw.date, event: event, status: status };
  }

  // One reader per file version. Each takes the whole parsed file and returns { reminders, history, errors }.
  var READERS = {
    1: function (file) {
      var errors = [];
      var data = file.data;
      if (!isPlainObject(data)) return { errors: ['The file has no "data" section.'] };
      if (!Array.isArray(data.reminders)) errors.push('"data.reminders" must be a list.');
      if (!Array.isArray(data.history)) errors.push('"data.history" must be a list.');
      if (errors.length) return { errors: errors };
      if (data.reminders.length > MAX_REMINDERS) errors.push('The file has more than ' + MAX_REMINDERS + ' reminders.');
      if (data.history.length > MAX_HISTORY) errors.push('The file has more than ' + MAX_HISTORY + ' timeline entries.');
      if (errors.length) return { errors: errors, tooMany: true };

      var reminders = [];
      var ids = {};
      data.reminders.forEach(function (raw, i) {
        var clean = cleanReminder(raw, i, errors);
        if (!clean) return;
        if (has(ids, clean.id)) { errors.push('Reminder ' + (i + 1) + ' repeats the id of an earlier reminder.'); return; }
        ids[clean.id] = true;
        reminders.push(clean);
      });
      var history = [];
      data.history.forEach(function (raw, i) {
        var clean = cleanHistoryEntry(raw, i, errors);
        if (clean) history.push(clean);
      });
      return { reminders: reminders, history: history, errors: errors };
    }
  };

  /**
   * Validates the text of a backup file. Writes nothing.
   * Returns { ok: true, backup: { schemaVersion, exportedAt, reminders, history } }
   * or { ok: false, code, message, errors }. Error messages never repeat the file's own text.
   * codes: too-large, not-json, wrong-format, invalid-version, unsupported-version, invalid-data, too-many
   */
  function parseBackup(text) {
    if (typeof text !== 'string') return fail('not-json', 'The file could not be read as text.');
    // The length of the text can be larger than the byte size reported for the file.
    if (text.length > MAX_FILE_BYTES) return fail('too-large', 'That file is too large for a RELIEF backup.');
    var file;
    try {
      file = JSON.parse(text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);
    } catch (e) {
      return fail('not-json', 'That file is not valid JSON, so it is not a RELIEF backup.');
    }
    if (!isPlainObject(file) || file.format !== FORMAT) {
      return fail('wrong-format', 'That file is not a RELIEF dashboard backup.');
    }
    var version = file.schemaVersion;
    if (typeof version !== 'number' || !isFinite(version) || Math.floor(version) !== version || version < 1) {
      return fail('invalid-version', 'The backup has no valid version number.');
    }
    if (version > SCHEMA_VERSION) {
      return fail('unsupported-version', 'This backup was made by a newer version of RELIEF (backup version ' + version + ', this page understands up to ' + SCHEMA_VERSION + ').');
    }
    var reader = READERS[version];
    if (!reader) return fail('invalid-version', 'This backup version is not supported.');

    var result = reader(file);
    if (result.errors.length) {
      var shown = result.errors.slice(0, MAX_ERRORS_SHOWN);
      if (result.errors.length > shown.length) shown.push('... and ' + (result.errors.length - shown.length) + ' more problems.');
      return fail(result.tooMany ? 'too-many' : 'invalid-data', 'The backup has problems, so none of it was used.', shown);
    }
    var exportedAt = typeof file.exportedAt === 'string' && !isNaN(Date.parse(file.exportedAt)) && file.exportedAt.length <= 40 ? file.exportedAt : '';
    return {
      ok: true,
      backup: { schemaVersion: version, exportedAt: exportedAt, reminders: result.reminders, history: result.history }
    };
  }

  // ---------- preview ----------

  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }

  /**
   * Preview shown before anything is replaced. Counts only, no medicine names.
   * Returns { incoming, current, lines }.
   */
  function describeImport(backup, storage) {
    var current = { reminders: R.loadReminders(storage).length, history: R.loadHistory(storage, HISTORY_KEY, []).length };
    var incoming = { reminders: backup.reminders.length, history: backup.history.length };
    var lines = [
      'The file has ' + plural(incoming.reminders, 'reminder', 'reminders') + ' and ' + plural(incoming.history, 'timeline entry', 'timeline entries') + '.' +
        (backup.exportedAt ? ' It was made on ' + backup.exportedAt.slice(0, 10) + '.' : ''),
      'Importing REPLACES the ' + plural(current.reminders, 'reminder', 'reminders') + ' and ' + plural(current.history, 'timeline entry', 'timeline entries') +
        ' now saved in this browser. It does not merge with them, and it cannot be undone.',
      'Notification choices and the browser\'s notification permission are not part of a backup and stay as they are.'
    ];
    if (incoming.reminders === 0 && incoming.history === 0 && (current.reminders || current.history)) {
      lines.push('This file is empty, so importing it would clear your saved reminders and timeline.');
    }
    return { incoming: incoming, current: current, lines: lines };
  }

  // ---------- applying ----------

  function readRaw(storage, key) {
    var value = storage.getItem(key);
    return value === undefined ? null : value;
  }

  function restore(storage, key, previous) {
    if (previous === null) storage.removeItem(key); else storage.setItem(key, previous);
  }

  /**
   * Writes a validated backup to storage: both keys or neither.
   * ctx: { now, timeZone } (used so a reminder whose time already passed today does not fire
   * the moment it is restored). Re-checks the backup itself, so a hand built object cannot
   * bypass validation. Never throws.
   * Returns { ok: true, reminders, history } or
   *         { ok: false, code: 'invalid' | 'unavailable' | 'write-failed', rolledBack: boolean, message }
   */
  function applyImport(storage, backup, ctx) {
    var context = ctx || {};
    var checked = backup && isPlainObject(backup) && Array.isArray(backup.reminders) && Array.isArray(backup.history)
      ? parseBackup(serializeBackup({
        format: FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: backup.exportedAt || '',
        data: { reminders: backup.reminders, history: backup.history }
      }))
      : { ok: false };
    if (!checked.ok) {
      return { ok: false, code: 'invalid', rolledBack: false, message: 'The backup did not pass the checks, so nothing was changed.' };
    }

    var now = context.now instanceof Date ? context.now : new Date();
    var deviceZone = context.timeZone || R.getLocalTimeZone();
    var reminders = checked.backup.reminders.map(function (r) {
      var local = R.getLocalParts(now, R.getEffectiveTimeZone(r, deviceZone));
      var passed = r.status === 'active' && r.time < local.time;
      return Object.assign({}, r, { lastNotifiedOn: passed ? local.date : '' });
    });
    var history = checked.backup.history;

    var previousReminders;
    var previousHistory;
    try {
      if (!storage) throw new Error('no storage');
      previousReminders = readRaw(storage, REMINDERS_KEY);
      previousHistory = readRaw(storage, HISTORY_KEY);
    } catch (e) {
      return { ok: false, code: 'unavailable', rolledBack: false, message: 'Browser storage is not available, so nothing was changed.' };
    }

    // Only a key whose write went through has to be put back; a write that threw changed nothing.
    var written = [];
    try {
      storage.setItem(REMINDERS_KEY, JSON.stringify(reminders));
      written.push(REMINDERS_KEY);
      storage.setItem(HISTORY_KEY, JSON.stringify(history));
      written.push(HISTORY_KEY);
      // Read back: a browser that silently drops a write must not count as success.
      if (storage.getItem(REMINDERS_KEY) !== JSON.stringify(reminders) || storage.getItem(HISTORY_KEY) !== JSON.stringify(history)) {
        throw new Error('write not stored');
      }
    } catch (e) {
      var rolledBack = true;
      var previous = {};
      previous[REMINDERS_KEY] = previousReminders;
      previous[HISTORY_KEY] = previousHistory;
      written.forEach(function (key) {
        try { restore(storage, key, previous[key]); } catch (e1) { rolledBack = false; }
      });
      return {
        ok: false,
        code: 'write-failed',
        rolledBack: rolledBack,
        message: rolledBack
          ? 'The browser could not save the backup (storage may be full or blocked). Your earlier data was put back and nothing was changed.'
          : 'The browser could not save the backup and could not fully put your earlier data back. Check your reminders and timeline before doing anything else.'
      };
    }
    return { ok: true, reminders: reminders.length, history: history.length };
  }

  return {
    FORMAT: FORMAT,
    SCHEMA_VERSION: SCHEMA_VERSION,
    REMINDERS_KEY: REMINDERS_KEY,
    HISTORY_KEY: HISTORY_KEY,
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    MAX_REMINDERS: MAX_REMINDERS,
    MAX_HISTORY: MAX_HISTORY,
    NOTICE: NOTICE,
    buildBackup: buildBackup,
    serializeBackup: serializeBackup,
    backupFileName: backupFileName,
    checkFileMeta: checkFileMeta,
    parseBackup: parseBackup,
    describeImport: describeImport,
    applyImport: applyImport
  };
}));
