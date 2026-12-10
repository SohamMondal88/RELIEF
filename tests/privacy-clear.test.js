/**
 * Tests for Issue #81: "Clear local data" (localStorage, sessionStorage, Cache Storage).
 * Pure logic with fake storages, plus checks that the inventory, docs and page match the code.
 * Run with: node --test tests/privacy-clear.test.js
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const P = require('../assets/js/privacy-data.js');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function memoryStorage(initial, hooks) {
    const data = new Map(Object.entries(initial || {}));
    const h = hooks || {};
    return {
        get length() { if (h.length) throw new Error('blocked'); return data.size; },
        key: (i) => (Array.from(data.keys())[i] ?? null),
        getItem: (k) => { if (h.getItem) h.getItem(k); return data.has(k) ? data.get(k) : null; },
        setItem: (k, v) => { data.set(k, String(v)); },
        removeItem: (k) => {
            if (h.removeItem && h.removeItem(k) === 'ignore') return;
            data.delete(k);
        },
        keys: () => Array.from(data.keys())
    };
}

function fakeCaches(names, hooks) {
    const list = names.slice();
    const h = hooks || {};
    return {
        list,
        keys: async () => { if (h.keysThrows) throw new Error('denied'); return list.slice(); },
        delete: async (name) => {
            if (h.deleteThrows && h.deleteThrows(name)) throw new Error('denied');
            if (h.deleteFalse && h.deleteFalse(name)) return false;
            const i = list.indexOf(name);
            if (i < 0) return false;
            list.splice(i, 1);
            return true;
        }
    };
}

function localSeed() {
    const seed = {};
    P.inventoryKeys().forEach((k) => { seed[k] = '"x"'; });
    seed.relief_future_feature = '1';
    seed.some_other_app = 'keep me';
    seed.theme = 'dark';
    seed.reliefish = 'not ours';
    return seed;
}

describe('clearLocalData', () => {
    it('removes every RELIEF key from localStorage and sessionStorage and keeps unrelated keys in both', async () => {
        const local = memoryStorage(localSeed());
        const session = memoryStorage({ relief_tab_state: '1', other_tab_state: 'keep', theme: 'dark' });
        const result = await P.clearLocalData({ storage: local, sessionStorage: session, caches: fakeCaches([]) });
        assert.strictEqual(result.status, 'complete');
        assert.deepStrictEqual(local.keys().sort(), ['reliefish', 'some_other_app', 'theme']);
        assert.deepStrictEqual(session.keys().sort(), ['other_tab_state', 'theme']);
        assert.strictEqual(result.local.failed.length, 0);
        assert.ok(result.session.removed.includes('relief_tab_state'));
    });

    it('never contacts a server or reports an account deletion', async () => {
        const result = await P.clearLocalData({ storage: memoryStorage({ relief_demo_users: '[]' }), sessionStorage: null });
        assert.strictEqual(result.server.state, 'not-contacted');
        assert.match(result.server.message, /did not contact any server and did not delete any account/);
        assert.strictEqual(P.clearLocalData.length <= 1, true);
    });

    it('reports "nothing" when nothing was stored, and is safe to run twice', async () => {
        const local = memoryStorage({ theme: 'dark' });
        const a = await P.clearLocalData({ storage: local, sessionStorage: memoryStorage() });
        const b = await P.clearLocalData({ storage: local, sessionStorage: memoryStorage() });
        assert.strictEqual(a.status, 'nothing');
        assert.strictEqual(b.status, 'nothing');
        assert.deepStrictEqual(local.keys(), ['theme']);
    });

    it('is failed (and removes nothing) when localStorage is unavailable', async () => {
        const session = memoryStorage({ relief_tab_state: '1' });
        const result = await P.clearLocalData({ storage: null, sessionStorage: session });
        assert.strictEqual(result.status, 'failed');
        assert.strictEqual(result.local.state, 'unavailable');
    });

    it('does not trust removeItem: a key that stays is reported as partial', async () => {
        const local = memoryStorage(localSeed(), { removeItem: (k) => (k === 'userLocation' ? 'ignore' : undefined) });
        const result = await P.clearLocalData({ storage: local, sessionStorage: null });
        assert.strictEqual(result.status, 'partial');
        assert.deepStrictEqual(result.local.failed, ['userLocation']);
        assert.ok(!local.keys().includes('relief_reminders_v1'), 'the other keys are still removed');
        assert.ok(local.keys().includes('some_other_app'));
    });

    it('survives removeItem and getItem that throw', async () => {
        const local = memoryStorage({ relief_history_v1: '[]', other: '1' }, {
            removeItem: (k) => { if (k === 'relief_history_v1') throw new Error('SecurityError'); }
        });
        const result = await P.clearLocalData({ storage: local, sessionStorage: null });
        assert.strictEqual(result.status, 'partial');
        assert.deepStrictEqual(result.local.failed, ['relief_history_v1']);

        const blocked = memoryStorage({ relief_history_v1: '[]' }, { getItem: () => { throw new Error('SecurityError'); }, length: true });
        const r2 = await P.clearLocalData({ storage: blocked, sessionStorage: null });
        assert.ok(['nothing', 'failed', 'partial', 'complete'].includes(r2.status));
    });

    it('a blocked sessionStorage does not stop localStorage from being cleared', async () => {
        const local = memoryStorage({ relief_lang: 'en' });
        const result = await P.clearLocalData({ storage: local, sessionStorage: null });
        assert.strictEqual(result.status, 'complete');
        assert.strictEqual(result.session.state, 'unavailable');
        assert.deepStrictEqual(local.keys(), []);
    });

    it('a sessionStorage key that stays makes the result partial', async () => {
        const session = memoryStorage({ relief_tab_state: '1' }, { removeItem: () => 'ignore' });
        const result = await P.clearLocalData({ storage: memoryStorage({ relief_lang: 'en' }), sessionStorage: session });
        assert.strictEqual(result.status, 'partial');
        assert.deepStrictEqual(result.session.failed, ['relief_tab_state']);
    });
});

describe('Cache Storage', () => {
    const NAMES = ['relief-static-v6', 'relief-static-v5', 'other-site-cache', 'workbox-precache'];

    it('is left alone unless the user ticks the offline copies option', async () => {
        const caches = fakeCaches(NAMES);
        const result = await P.clearLocalData({ storage: memoryStorage({ relief_lang: 'en' }), sessionStorage: null, caches });
        assert.strictEqual(result.caches.state, 'skipped');
        assert.deepStrictEqual(caches.list, NAMES);
        assert.match(P.describeClearResult(result).lines.join(' '), /offline copies .* were kept/);
    });

    it('removes only relief-static-* caches when asked', async () => {
        const caches = fakeCaches(NAMES);
        const result = await P.clearLocalData({ storage: memoryStorage({}), sessionStorage: null, caches, includeCaches: true });
        assert.deepStrictEqual(caches.list, ['other-site-cache', 'workbox-precache']);
        assert.deepStrictEqual(result.caches.removed.sort(), ['relief-static-v5', 'relief-static-v6']);
        assert.strictEqual(result.status, 'complete');
    });

    it('reports partial when a cache will not delete (false or throws)', async () => {
        const stuck = fakeCaches(NAMES, { deleteFalse: (n) => n === 'relief-static-v6' });
        const r1 = await P.clearReliefCaches(stuck);
        assert.strictEqual(r1.state, 'partial');
        assert.deepStrictEqual(r1.failed, ['relief-static-v6']);
        assert.deepStrictEqual(r1.removed, ['relief-static-v5']);

        const throwing = fakeCaches(NAMES, { deleteThrows: () => true });
        const r2 = await P.clearReliefCaches(throwing);
        assert.strictEqual(r2.state, 'partial');
        assert.strictEqual(r2.failed.length, 2);
    });

    it('reports unavailable when Cache Storage is missing or keys() throws', async () => {
        assert.strictEqual((await P.clearReliefCaches(null)).state, 'unavailable');
        assert.strictEqual((await P.clearReliefCaches({})).state, 'unavailable');
        assert.strictEqual((await P.clearReliefCaches(fakeCaches(NAMES, { keysThrows: true }))).state, 'unavailable');
        // unavailable caches must not fail the whole clear
        const result = await P.clearLocalData({ storage: memoryStorage({ relief_lang: 'en' }), sessionStorage: null, caches: null, includeCaches: true });
        assert.strictEqual(result.status, 'complete');
    });

    it('says "nothing" for no matching caches', async () => {
        assert.strictEqual((await P.clearReliefCaches(fakeCaches(['other']))).state, 'nothing');
    });
});

describe('describeBrowserData', () => {
    it('lists what would be removed and never unrelated keys', async () => {
        const found = await P.describeBrowserData({
            storage: memoryStorage({ relief_reminders_v1: '[]', theme: 'dark' }),
            sessionStorage: memoryStorage({ relief_tab_state: '1', other: '1' }),
            caches: fakeCaches(['relief-static-v6', 'other'])
        });
        assert.deepStrictEqual(found.local.map((r) => r.key), ['relief_reminders_v1']);
        assert.deepStrictEqual(found.session.map((r) => r.key), ['relief_tab_state']);
        assert.deepStrictEqual(found.caches, ['relief-static-v6']);
    });

    it('does not throw when everything is unavailable', async () => {
        const found = await P.describeBrowserData({ storage: null, sessionStorage: null, caches: fakeCaches([], { keysThrows: true }) });
        assert.deepStrictEqual(found, { local: [], session: [], caches: [] });
    });
});

describe('describeClearResult wording', () => {
    async function textFor(deps) {
        const t = P.describeClearResult(await P.clearLocalData(deps));
        return { t, all: [t.headline].concat(t.lines).join(' ') };
    }

    it('never claims a server or account deletion, in any outcome', async () => {
        const outcomes = [
            { storage: memoryStorage({ relief_lang: 'en' }), sessionStorage: null },
            { storage: memoryStorage({}), sessionStorage: null },
            { storage: null, sessionStorage: null },
            { storage: memoryStorage({ relief_lang: 'en' }, { removeItem: () => 'ignore' }), sessionStorage: null }
        ];
        for (const deps of outcomes) {
            const { all } = await textFor(deps);
            assert.match(all, /did not contact any server and did not delete any account/);
            assert.ok(!/account (was|were) deleted|your account (and|was)|deleted on the server/i.test(all), all);
        }
    });

    it('success names what was removed and that unrelated data was left alone', async () => {
        const { t, all } = await textFor({ storage: memoryStorage({ relief_reminders_v1: '[]', theme: 'x' }), sessionStorage: null });
        assert.strictEqual(t.tone, 'success');
        assert.match(all, /Medicine reminders/);
        assert.match(all, /does not own was left alone/);
        assert.match(all, /signed out/);
    });

    it('failed says nothing was cleared and points to browser settings', async () => {
        const { t, all } = await textFor({ storage: null, sessionStorage: null });
        assert.strictEqual(t.tone, 'error');
        assert.match(t.headline, /Nothing was cleared/);
        assert.match(all, /browser settings/);
        assert.ok(!/signed out on this device/.test(all), 'must not claim a sign out that did not happen');
    });

    it('partial names what stayed', async () => {
        const { t, all } = await textFor({ storage: memoryStorage({ userLocation: '{}' }, { removeItem: () => 'ignore' }), sessionStorage: null });
        assert.strictEqual(t.tone, 'error');
        assert.match(all, /Could not remove: Saved location/);
    });

    it('says there was nothing to clear when nothing was stored', async () => {
        const { t } = await textFor({ storage: memoryStorage({ theme: 'x' }), sessionStorage: null });
        assert.match(t.headline, /no local RELIEF data/);
    });

    it('says the notification permission is a browser setting RELIEF cannot change', async () => {
        const { all } = await textFor({ storage: memoryStorage({}), sessionStorage: null });
        assert.match(all, /notification permission is a browser setting/);
    });
});

describe('inventory stays complete (Issue #81)', () => {
    const jsDir = path.join(ROOT, 'assets', 'js');
    const sources = [];
    fs.readdirSync(jsDir).filter((f) => f.endsWith('.js') && !/^privacy-(data|clear|controls)\.js$/.test(f))
        .forEach((f) => sources.push({ file: 'assets/js/' + f, src: read('assets/js/' + f) }));
    sources.push({ file: 'sw.js', src: read('sw.js') });
    ['index.html'].concat(fs.readdirSync(path.join(ROOT, 'pages')).map((f) => 'pages/' + f)).forEach((f) => {
        if (f.endsWith('.html')) sources.push({ file: f, src: read(f) });
    });

    it('every localStorage key used by a string literal is in INVENTORY (scripts, service worker and inline page scripts)', () => {
        const used = new Set();
        sources.forEach(({ src }) => {
            for (const m of src.matchAll(/localStorage\s*\.\s*(?:getItem|setItem|removeItem)\(\s*['"]([^'"]+)['"]/g)) used.add(m[1]);
            for (const m of src.matchAll(/localStorage\s*\[\s*['"]([^'"]+)['"]\s*\]/g)) used.add(m[1]);
        });
        assert.ok(used.size >= 2, 'scan should find keys, found ' + used.size);
        used.forEach((key) => {
            const covered = key.endsWith('_') ? P.inventoryKeys().some((k) => k.startsWith(key)) : P.inventoryKeys().includes(key);
            assert.ok(covered, key + ' is read or written from localStorage but is not in INVENTORY');
        });
    });

    it('every sessionStorage key used by a string literal is in SESSION_INVENTORY, or starts with relief_', () => {
        const listed = P.SESSION_INVENTORY.map((i) => (typeof i === 'string' ? i : i.key));
        sources.forEach(({ file, src }) => {
            for (const m of src.matchAll(/sessionStorage\s*\.\s*(?:getItem|setItem|removeItem)\(\s*['"]([^'"]+)['"]/g)) {
                assert.ok(listed.includes(m[1]) || m[1].startsWith(P.KEY_PREFIX), file + ': sessionStorage key ' + m[1] + ' is not in SESSION_INVENTORY');
            }
        });
    });

    it('the service worker cache prefix is the one in CACHE_INVENTORY, and every cache it opens matches it', () => {
        const sw = read('sw.js');
        const prefix = sw.match(/const CACHE_PREFIX = '([^']+)'/)[1];
        assert.ok(P.CACHE_INVENTORY.some((c) => c.prefix === prefix), prefix + ' missing from CACHE_INVENTORY');
        const opened = [...sw.matchAll(/caches\.open\(\s*([^)]+?)\s*\)/g)].map((m) => m[1]);
        assert.ok(opened.length > 0);
        opened.forEach((arg) => assert.strictEqual(arg, 'CACHE_NAME', 'sw.js opens a cache not covered by the prefix: ' + arg));
        assert.match(sw, /const CACHE_NAME = CACHE_PREFIX \+/);
    });

    it('other pages and scripts do not open caches of their own', () => {
        sources.filter((s) => s.file !== 'sw.js').forEach(({ file, src }) => {
            assert.ok(!/caches\.open\(/.test(src), file + ' opens a cache that clear-local-data does not know about');
        });
    });

    it('each cache and session entry has the fields the docs need', () => {
        P.CACHE_INVENTORY.forEach((c) => ['prefix', 'label', 'holds', 'retention'].forEach((f) => {
            assert.ok(typeof c[f] === 'string' && c[f].length > 0, 'cache ' + f);
        }));
    });

    it('docs/PRIVACY_AND_DATA.md describes the clear control, the cache prefix and what it keeps', () => {
        const doc = read('docs/PRIVACY_AND_DATA.md');
        P.CACHE_INVENTORY.forEach((c) => assert.ok(doc.includes('`' + c.prefix), c.prefix));
        assert.match(doc, /Clear local data/);
        assert.match(doc, /never contacts a server/i);
    });
});

describe('dashboard page', () => {
    const html = read('pages/dashboard.html');

    it('has a clear control with a confirmation step, a live status region and an offline-copies option that starts unchecked', () => {
        assert.match(html, /id="privacy-clear"[^>]*aria-controls="privacy-clear-confirm"[^>]*aria-expanded="false"/);
        assert.match(html, /id="privacy-clear-confirm"[^>]*role="group"[^>]*hidden/);
        assert.match(html, /id="privacy-clear-status"[^>]*role="status"[^>]*aria-live="polite"/);
        assert.match(html, /id="privacy-clear-yes"/);
        assert.match(html, /id="privacy-clear-cancel"/);
        assert.match(html, /<input type="checkbox" id="privacy-clear-caches">/);
        assert.ok(!/id="privacy-clear-caches"[^>]*checked/.test(html));
    });

    it('says in the page that it does not touch a server or an account', () => {
        assert.match(html, /does not contact a server and does not delete an account/);
    });

    it('loads privacy-data.js before privacy-clear.js and the stylesheet', () => {
        assert.ok(html.indexOf('privacy-data.js') < html.indexOf('privacy-clear.js'));
        assert.match(html, /assets\/css\/privacy-clear\.css/);
    });

    it('the script clears only inside the confirm button handler, and does not log', () => {
        const src = read('assets/js/privacy-clear.js');
        assert.strictEqual((src.match(/clearLocalData\(/g) || []).length, 1);
        assert.match(src, /yesBtn\.addEventListener\('click', run\)/);
        assert.ok(!/openBtn\.addEventListener\('click', run\)/.test(src));
        assert.ok(!/console\./.test(src));
        assert.ok(!/ReliefAPI\.deleteAccount|deleteAccount\(/.test(src), 'clearing must never call account deletion');
    });
});
