/**
 * Tests for Issue #82: export and import of the dashboard data kept in this browser.
 * Covers the file format, size and type checks, malformed and unsupported files, the preview,
 * all-or-nothing writing with rollback, and the page wiring.
 * Run with: node --test tests/dashboard-backup.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const B = require('../assets/js/dashboard-backup.js');
const R = require('../assets/js/reminders.js');
const P = require('../assets/js/privacy-data.js');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const TZ = 'Asia/Kolkata';
const NOW = new Date('2026-10-24T04:30:00Z'); // 10:00 in Asia/Kolkata

function memoryStorage(initial, hooks) {
    const data = new Map(Object.entries(initial || {}));
    const h = hooks || {};
    const calls = { set: [], remove: [] };
    return {
        calls,
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => {
            calls.set.push(k);
            if (h.setItem) { const r = h.setItem(k, v, data); if (r === 'drop') return; }
            data.set(k, String(v));
        },
        removeItem: (k) => { calls.remove.push(k); if (h.removeItem) h.removeItem(k); data.delete(k); },
        keys: () => Array.from(data.keys()),
        raw: (k) => (data.has(k) ? data.get(k) : null)
    };
}

function reminder(over) {
    return Object.assign({
        id: 'r1', medicine: 'Metformin 500mg', instructions: 'after breakfast', time: '08:00',
        startDate: '', endDate: '', status: 'active', scheduleMode: 'local', timeZone: TZ
    }, over || {});
}
function entry(over) {
    return Object.assign({ date: '2026-10-01', event: 'Medication reminder created', status: 'Metformin at 08:00' }, over || {});
}
function file(over) {
    return Object.assign({
        format: 'relief-dashboard-backup', schemaVersion: 1, exportedAt: '2026-10-24T04:30:00.000Z',
        data: { reminders: [reminder()], history: [entry()] }
    }, over || {});
}
const text = (obj) => JSON.stringify(obj);

describe('export', () => {
    const stored = () => memoryStorage({
        relief_reminders_v1: JSON.stringify([
            Object.assign(reminder(), { lastNotifiedOn: '2026-10-24', lastNotifiedAtMs: 5 }),
            { id: 'bad', medicine: '', time: '08:00' }
        ]),
        relief_history_v1: JSON.stringify([entry()]),
        selectedDoctor: '{"name":"Dr A"}',
        relief_auth_sessions: '[{"token":"secret"}]'
    });

    it('is labelled as a local copy and not a verified medical record, with a format and version', () => {
        const backup = B.buildBackup(stored(), NOW);
        assert.strictEqual(backup.format, 'relief-dashboard-backup');
        assert.strictEqual(backup.schemaVersion, 1);
        assert.strictEqual(backup.exportedAt, NOW.toISOString());
        assert.match(backup.notice, /not a verified medical record/);
        assert.match(backup.notice, /one device/);
    });

    it('holds only reminders and timeline, never sessions, doctor, location or notification choices', () => {
        const out = B.serializeBackup(B.buildBackup(stored(), NOW));
        assert.deepStrictEqual(Object.keys(JSON.parse(out).data).sort(), ['history', 'reminders']);
        assert.ok(!/secret|Dr A|token/.test(out));
    });

    it('skips broken stored entries and the per-device "last notified" bookkeeping', () => {
        const backup = B.buildBackup(stored(), NOW);
        assert.strictEqual(backup.data.reminders.length, 1);
        assert.ok(!('lastNotifiedOn' in backup.data.reminders[0]));
        assert.ok(!('lastNotifiedAtMs' in backup.data.reminders[0]));
    });

    it('exports empty lists for empty or corrupt storage and does not throw', () => {
        const a = B.buildBackup(memoryStorage(), NOW);
        assert.deepStrictEqual(a.data, { reminders: [], history: [] });
        const b = B.buildBackup(memoryStorage({ relief_reminders_v1: '{not json', relief_history_v1: '5' }), NOW);
        assert.deepStrictEqual(b.data, { reminders: [], history: [] });
    });

    it('what it exports always passes its own import checks', () => {
        const parsed = B.parseBackup(B.serializeBackup(B.buildBackup(stored(), NOW)));
        assert.strictEqual(parsed.ok, true);
        assert.strictEqual(parsed.backup.reminders[0].medicine, 'Metformin 500mg');
    });

    it('names the file with the date', () => {
        assert.strictEqual(B.backupFileName(NOW), 'relief-dashboard-backup-2026-10-24.json');
    });
});

describe('checkFileMeta (type and size, before reading)', () => {
    it('accepts a small .json file', () => {
        assert.strictEqual(B.checkFileMeta({ name: 'a.json', size: 1000, type: 'application/json' }).ok, true);
        assert.strictEqual(B.checkFileMeta({ name: 'a.JSON', size: 1000, type: '' }).ok, true);
        assert.strictEqual(B.checkFileMeta({ name: 'noext', size: 10, type: 'application/json' }).ok, true);
    });

    it('rejects other types', () => {
        ['a.txt', 'a.png', 'a.exe', 'a.json.exe', ''].forEach((name) => {
            assert.strictEqual(B.checkFileMeta({ name, size: 10, type: '' }).code, 'wrong-type', name);
        });
        assert.strictEqual(B.checkFileMeta({ name: 'a.json', size: 10, type: 'image/png' }).code, 'wrong-type');
    });

    it('rejects a file over the size limit, an empty file and a missing one', () => {
        assert.strictEqual(B.checkFileMeta({ name: 'a.json', size: B.MAX_FILE_BYTES + 1, type: '' }).code, 'too-large');
        assert.strictEqual(B.checkFileMeta({ name: 'a.json', size: B.MAX_FILE_BYTES, type: '' }).ok, true);
        assert.strictEqual(B.checkFileMeta({ name: 'a.json', size: 0, type: '' }).code, 'empty');
        assert.strictEqual(B.checkFileMeta(null).code, 'no-file');
        assert.strictEqual(B.checkFileMeta({ name: 'a.json', size: NaN, type: '' }).ok, false);
    });
});

describe('parseBackup: valid files', () => {
    it('accepts a full file and returns a clean copy', () => {
        const result = B.parseBackup(text(file()));
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.backup.schemaVersion, 1);
        assert.strictEqual(result.backup.reminders[0].lastNotifiedOn, '');
        assert.deepStrictEqual(result.backup.history, [entry()]);
    });

    it('accepts empty lists, optional fields left out, a byte order mark and a fixed time zone', () => {
        assert.strictEqual(B.parseBackup(text(file({ data: { reminders: [], history: [] } }))).ok, true);
        const minimal = { id: 'a-1', medicine: 'Vitamin D', time: '09:30' };
        const r = B.parseBackup(text(file({ data: { reminders: [minimal], history: [] } })));
        assert.strictEqual(r.ok, true);
        assert.strictEqual(r.backup.reminders[0].status, 'active');
        assert.strictEqual(r.backup.reminders[0].scheduleMode, 'local');
        assert.strictEqual(B.parseBackup('﻿' + text(file())).ok, true);
        const fixed = reminder({ scheduleMode: 'fixed', timeZone: 'Europe/London' });
        assert.strictEqual(B.parseBackup(text(file({ data: { reminders: [fixed], history: [] } }))).ok, true);
    });

    it('drops unknown fields instead of keeping them', () => {
        const r = B.parseBackup(text(file({ extra: 1, data: { reminders: [reminder({ evil: '<script>', lastNotifiedOn: '2026-01-01' })], history: [entry({ x: 1 })], more: [] } })));
        assert.strictEqual(r.ok, true);
        assert.ok(!('evil' in r.backup.reminders[0]));
        assert.strictEqual(r.backup.reminders[0].lastNotifiedOn, '');
        assert.ok(!('x' in r.backup.history[0]));
    });
});

describe('parseBackup: malformed files are rejected whole', () => {
    function rejects(input, code) {
        const result = B.parseBackup(typeof input === 'string' ? input : text(input));
        assert.strictEqual(result.ok, false, 'should reject');
        if (code) assert.strictEqual(result.code, code);
        assert.match(result.message, /Nothing was changed/);
        return result;
    }

    it('not JSON, not an object, wrong format', () => {
        rejects('{not json', 'not-json');
        rejects('', 'not-json');
        rejects('<html></html>', 'not-json');
        rejects(undefined, 'not-json');
        rejects('null', 'wrong-format');
        rejects('[]', 'wrong-format');
        rejects('"x"', 'wrong-format');
        rejects(file({ format: 'something-else' }), 'wrong-format');
        rejects({ schemaVersion: 1, data: { reminders: [], history: [] } }, 'wrong-format');
    });

    it('too large once read', () => {
        rejects('{"a":"' + 'x'.repeat(B.MAX_FILE_BYTES) + '"}', 'too-large');
    });

    it('invalid version numbers', () => {
        [undefined, 0, -1, 1.5, '1', null, NaN, true, [1]].forEach((v) => {
            const f = file();
            if (v === undefined) delete f.schemaVersion; else f.schemaVersion = v;
            rejects(f, 'invalid-version');
        });
    });

    it('a newer version is unsupported, and the message says so', () => {
        [2, 3, 99, 1000000].forEach((v) => {
            const r = rejects(file({ schemaVersion: v }), 'unsupported-version');
            assert.match(r.message, /newer version of RELIEF/);
        });
    });

    it('missing or wrongly typed data sections', () => {
        rejects(file({ data: undefined }), 'invalid-data');
        rejects(file({ data: [] }), 'invalid-data');
        rejects(file({ data: { reminders: [] } }), 'invalid-data');
        rejects(file({ data: { history: [] } }), 'invalid-data');
        rejects(file({ data: { reminders: {}, history: [] } }), 'invalid-data');
        rejects(file({ data: { reminders: [], history: 'x' } }), 'invalid-data');
    });

    it('one bad reminder rejects the whole file, even when the others are fine', () => {
        const bad = [
            { id: 'x' }, 'text', null, 5, [],
            reminder({ id: '' }), reminder({ id: 'a b' }), reminder({ id: 'x'.repeat(65) }), reminder({ id: 7 }),
            reminder({ medicine: '' }), reminder({ medicine: '   ' }), reminder({ medicine: 5 }), reminder({ medicine: 'x'.repeat(81) }),
            reminder({ medicine: 'a\u0000b' }), reminder({ instructions: 'x'.repeat(301) }), reminder({ instructions: 4 }),
            reminder({ time: '8:00' }), reminder({ time: '24:00' }), reminder({ time: 800 }), reminder({ time: undefined }),
            reminder({ startDate: '2026-02-30' }), reminder({ endDate: 'tomorrow' }), reminder({ startDate: '2026-10-05', endDate: '2026-10-01' }),
            reminder({ status: 'deleted' }), reminder({ scheduleMode: 'cloud' }),
            reminder({ scheduleMode: 'fixed', timeZone: 'Mars/Base' }), reminder({ scheduleMode: 'fixed', timeZone: '' }),
            reminder({ timeZone: 5 }), reminder({ timeZone: 'x'.repeat(65) })
        ];
        bad.forEach((b, i) => {
            const r = rejects(file({ data: { reminders: [reminder({ id: 'good' }), b], history: [entry()] } }), 'invalid-data');
            assert.ok(r.errors.length >= 1, 'case ' + i);
        });
    });

    it('bad timeline entries reject the whole file', () => {
        [null, 'x', {}, entry({ date: '10/01/2026' }), entry({ date: '2026-13-01' }), entry({ event: '' }), entry({ event: 4 }),
            entry({ event: 'x'.repeat(201) }), entry({ status: 'x'.repeat(201) }), entry({ status: 5 }), entry({ event: 'a\nb' })]
            .forEach((b) => rejects(file({ data: { reminders: [reminder()], history: [entry(), b] } }), 'invalid-data'));
    });

    it('duplicate reminder ids', () => {
        const r = rejects(file({ data: { reminders: [reminder(), reminder({ medicine: 'Other' })], history: [] } }), 'invalid-data');
        assert.match(r.errors.join(' '), /repeats the id/);
    });

    it('too many entries', () => {
        const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
        rejects(file({ data: { reminders: many(B.MAX_REMINDERS + 1, (i) => reminder({ id: 'r' + i })), history: [] } }), 'too-many');
        rejects(file({ data: { reminders: [], history: many(B.MAX_HISTORY + 1, () => entry()) } }), 'too-many');
        assert.strictEqual(B.parseBackup(text(file({ data: { reminders: many(B.MAX_REMINDERS, (i) => reminder({ id: 'r' + i, medicine: 'M' + i })), history: [] } }))).ok, true);
    });

    it('error messages never repeat the file\'s own text, and are capped', () => {
        const secret = 'SECRET-DRUG-NAME';
        const reminders = Array.from({ length: 30 }, (_, i) => reminder({ id: 'r' + i, medicine: secret, time: 'bad' }));
        const r = rejects(file({ data: { reminders, history: [] } }), 'invalid-data');
        assert.ok(!JSON.stringify(r).includes(secret));
        assert.ok(r.errors.length <= 9);
    });

    it('a __proto__ key does not pollute anything and is dropped', () => {
        const r = B.parseBackup('{"format":"relief-dashboard-backup","schemaVersion":1,"__proto__":{"polluted":1},"data":{"reminders":[{"id":"a","medicine":"X","time":"08:00","__proto__":{"polluted":2}}],"history":[]}}');
        assert.strictEqual(r.ok, true);
        assert.strictEqual({}.polluted, undefined);
        assert.strictEqual(r.backup.reminders[0].polluted, undefined);
    });
});

describe('describeImport (preview)', () => {
    it('shows counts, says it replaces and cannot be undone, and does not list names', () => {
        const backup = B.parseBackup(text(file())).backup;
        const storage = memoryStorage({
            relief_reminders_v1: JSON.stringify([reminder({ id: 'old1' }), reminder({ id: 'old2', medicine: 'SecretOld', time: '09:00' })]),
            relief_history_v1: JSON.stringify([entry()])
        });
        const info = B.describeImport(backup, storage);
        assert.deepStrictEqual(info.incoming, { reminders: 1, history: 1 });
        assert.deepStrictEqual(info.current, { reminders: 2, history: 1 });
        const all = info.lines.join(' ');
        assert.match(all, /REPLACES the 2 reminders and 1 timeline entry/);
        assert.match(all, /cannot be undone/);
        assert.ok(!/Metformin|SecretOld/.test(all));
        assert.match(all, /not part of a backup/);
    });

    it('warns when an empty file would clear existing data, and not otherwise', () => {
        const empty = B.parseBackup(text(file({ data: { reminders: [], history: [] } }))).backup;
        const withData = memoryStorage({ relief_reminders_v1: JSON.stringify([reminder()]) });
        assert.match(B.describeImport(empty, withData).lines.join(' '), /would clear/);
        assert.ok(!/would clear/.test(B.describeImport(empty, memoryStorage()).lines.join(' ')));
    });

    it('does not write anything', () => {
        const storage = memoryStorage();
        B.describeImport(B.parseBackup(text(file())).backup, storage);
        assert.deepStrictEqual(storage.calls, { set: [], remove: [] });
    });
});

describe('applyImport (all or nothing)', () => {
    const ctx = { now: NOW, timeZone: TZ };
    const good = () => B.parseBackup(text(file({ data: { reminders: [reminder({ id: 'a', time: '08:00' }), reminder({ id: 'b', medicine: 'Later', time: '21:00' })], history: [entry()] } }))).backup;

    it('replaces both keys, keeps unrelated keys, and loads back through the dashboard loaders', () => {
        const storage = memoryStorage({ relief_reminders_v1: '[]', relief_history_v1: '[]', theme: 'dark', relief_lang: 'bn' });
        const result = B.applyImport(storage, good(), ctx);
        assert.deepStrictEqual(result, { ok: true, reminders: 2, history: 1 });
        assert.strictEqual(R.loadReminders(storage).length, 2);
        assert.strictEqual(R.loadHistory(storage, 'relief_history_v1', []).length, 1);
        assert.strictEqual(storage.raw('theme'), 'dark');
        assert.strictEqual(storage.raw('relief_lang'), 'bn');
        assert.deepStrictEqual(storage.calls.remove, []);
    });

    it('does not fire a restored reminder whose time already passed today, but keeps later ones', () => {
        const storage = memoryStorage();
        B.applyImport(storage, good(), ctx);
        const [a, b] = R.loadReminders(storage);
        assert.strictEqual(a.lastNotifiedOn, '2026-10-24'); // 08:00 < 10:00
        assert.strictEqual(b.lastNotifiedOn, '');           // 21:00 is still to come
        assert.deepStrictEqual(R.getDueReminders([a, b], NOW, TZ), []);
    });

    it('export then import on a clean browser restores the same data', () => {
        const source = memoryStorage({ relief_reminders_v1: JSON.stringify([reminder({ id: 'z', time: '23:00' })]), relief_history_v1: JSON.stringify([entry()]) });
        const exported = B.serializeBackup(B.buildBackup(source, NOW));
        const target = memoryStorage();
        const parsed = B.parseBackup(exported);
        assert.strictEqual(B.applyImport(target, parsed.backup, ctx).ok, true);
        assert.deepStrictEqual(R.loadReminders(target).map((r) => [r.id, r.medicine, r.time]), [['z', 'Metformin 500mg', '23:00']]);
        assert.deepStrictEqual(R.loadHistory(target, 'relief_history_v1', []), [entry()]);
    });

    it('a failure on the second write puts the first key back (existing data)', () => {
        const before = { relief_reminders_v1: '[{"id":"keep","medicine":"Old","time":"07:00"}]', relief_history_v1: '[{"date":"2026-01-01","event":"Old","status":""}]' };
        const storage = memoryStorage(before, { setItem: (k) => { if (k === 'relief_history_v1') throw new Error('QuotaExceededError'); } });
        const result = B.applyImport(storage, good(), ctx);
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'write-failed');
        assert.strictEqual(result.rolledBack, true);
        assert.match(result.message, /nothing was changed/);
        assert.strictEqual(storage.raw('relief_reminders_v1'), before.relief_reminders_v1);
        assert.strictEqual(storage.raw('relief_history_v1'), before.relief_history_v1);
    });

    it('a failure on the second write removes the first key when nothing was stored before', () => {
        const storage = memoryStorage({}, { setItem: (k) => { if (k === 'relief_history_v1') throw new Error('QuotaExceededError'); } });
        const result = B.applyImport(storage, good(), ctx);
        assert.strictEqual(result.rolledBack, true);
        assert.deepStrictEqual(storage.keys(), []);
    });

    it('a failure on the first write leaves everything as it was', () => {
        const storage = memoryStorage({ relief_history_v1: '[]' }, { setItem: () => { throw new Error('blocked'); } });
        const result = B.applyImport(storage, good(), ctx);
        assert.strictEqual(result.ok, false);
        assert.strictEqual(storage.raw('relief_history_v1'), '[]');
        assert.strictEqual(storage.raw('relief_reminders_v1'), null);
    });

    it('a write the browser silently drops counts as a failure and is rolled back', () => {
        const storage = memoryStorage({ relief_reminders_v1: '[]' }, { setItem: (k) => (k === 'relief_history_v1' ? 'drop' : undefined) });
        const result = B.applyImport(storage, good(), ctx);
        assert.strictEqual(result.code, 'write-failed');
        assert.strictEqual(storage.raw('relief_reminders_v1'), '[]');
    });

    it('says honestly when the old data could not be put back', () => {
        let n = 0;
        const storage = memoryStorage({ relief_reminders_v1: '[]' }, {
            setItem: (k) => { n += 1; if (n >= 2) throw new Error('blocked'); }
        });
        const result = B.applyImport(storage, good(), ctx);
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.rolledBack, false);
        assert.match(result.message, /could not fully put your earlier data back/);
    });

    it('reports unavailable storage and writes nothing', () => {
        assert.strictEqual(B.applyImport(null, good(), ctx).code, 'unavailable');
        const throwing = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('x'); } };
        assert.strictEqual(B.applyImport(throwing, good(), ctx).code, 'unavailable');
    });

    it('refuses a hand built backup that never went through the checks, without touching storage', () => {
        const forged = [
            null, {}, { reminders: [], history: 'x' },
            { reminders: [{ id: 'a', medicine: '', time: '08:00' }], history: [] },
            { reminders: [{ id: 'a', medicine: 'X', time: 'noon' }], history: [] },
            { reminders: [], history: [{ date: 'x', event: 'y', status: '' }] }
        ];
        forged.forEach((backup) => {
            const storage = memoryStorage({ relief_reminders_v1: '[]' });
            const result = B.applyImport(storage, backup, ctx);
            assert.strictEqual(result.ok, false);
            assert.strictEqual(result.code, 'invalid');
            assert.deepStrictEqual(storage.calls, { set: [], remove: [] });
        });
    });

    it('parsing a rejected file never needs storage, so a rejected file cannot write', () => {
        // parseBackup takes no storage argument at all.
        assert.strictEqual(B.parseBackup.length, 1);
    });
});

describe('inventory and docs', () => {
    it('the keys the backup writes are in the privacy inventory', () => {
        assert.ok(P.inventoryKeys().includes(B.REMINDERS_KEY));
        assert.ok(P.inventoryKeys().includes(B.HISTORY_KEY));
        assert.strictEqual(B.REMINDERS_KEY, R.REMINDERS_KEY);
    });

    it('the limits match what the dashboard enforces', () => {
        assert.strictEqual(B.SCHEMA_VERSION, 1);
        const many = Array.from({ length: 2 }, (_, i) => reminder({ id: 'r' + i, medicine: 'x'.repeat(R.MAX_NAME_LENGTH), time: '0' + i + ':00' }));
        assert.strictEqual(B.parseBackup(text(file({ data: { reminders: many, history: [] } }))).ok, true);
        assert.strictEqual(B.parseBackup(text(file({ data: { reminders: [reminder({ instructions: 'x'.repeat(R.MAX_INSTRUCTIONS_LENGTH) })], history: [] } }))).ok, true);
    });

    it('docs/PRIVACY_AND_DATA.md describes the backup and no longer says there is no export', () => {
        const doc = read('docs/PRIVACY_AND_DATA.md');
        assert.match(doc, /Back up or restore/);
        assert.match(doc, /not a verified medical record/);
        assert.match(doc, /schemaVersion/);
        assert.ok(!/^- No data export\.$/m.test(doc));
    });
});

describe('dashboard page wiring', () => {
    const html = read('pages/dashboard.html');
    const ui = read('assets/js/dashboard-backup-ui.js');

    it('has the section with a labelled file input, a hidden preview group and a live status region', () => {
        assert.match(html, /<section[^>]*id="dashboard-backup"[^>]*aria-labelledby="backup-heading"/);
        assert.match(html, /<label for="backup-file">/);
        assert.match(html, /id="backup-file"[^>]*accept="\.json,application\/json"/);
        assert.match(html, /id="backup-preview"[^>]*role="group"[^>]*hidden/);
        assert.match(html, /id="backup-status"[^>]*role="status"[^>]*aria-live="polite"/);
        assert.match(html, /id="backup-import-yes"/);
        assert.match(html, /id="backup-import-cancel"/);
    });

    it('says in the page that it is local, private and not a verified medical record', () => {
        assert.match(html, /not a verified medical record/);
        assert.match(html, /does not upload the file/);
    });

    it('loads the module before its UI, after reminders.js, and the stylesheet', () => {
        const i = (s) => html.indexOf(s);
        assert.ok(i('reminders.js') > -1 && i('reminders.js') < i('dashboard-backup.js'));
        assert.ok(i('dashboard-backup.js') < i('dashboard-backup-ui.js'));
        assert.match(html, /assets\/css\/dashboard-backup\.css/);
        assert.ok(fs.existsSync(path.join(ROOT, 'assets/css/dashboard-backup.css')));
    });

    it('the UI writes only from the confirm handler, uses no network and does not log', () => {
        assert.strictEqual((ui.match(/applyImport\(/g) || []).length, 1);
        assert.match(ui, /yesBtn\.addEventListener\('click'/);
        assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/.test(ui));
        assert.ok(!/console\./.test(read('assets/js/dashboard-backup.js') + ui));
        assert.ok(!/innerHTML/.test(ui), 'file content must only be shown as text');
    });

    it('the dashboard reloads its in-memory data after an import so it does not save the old data back', () => {
        const dash = read('assets/js/dashboard.js');
        assert.match(dash, /addEventListener\('relief:data-imported'/);
        assert.match(ui, /relief:data-imported/);
    });
});
