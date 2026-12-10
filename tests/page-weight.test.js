/**
 * Issue #95: initial page weight and deferred scripts for home, hospitals and ambulances.
 * Static checks on the HTML and on file sizes. They guard against the page getting heavy again;
 * they do not measure real load time (no browser is run).
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../scripts/page-weight-report.js');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const size = (rel) => fs.statSync(path.join(ROOT, rel)).size;
const KB = 1024;

// Ceilings with some room: today's numbers are in docs/PAGE_WEIGHT.md.
const BUDGET = {
  'index.html': { atOnce: 700 * KB, images: 560 * KB },
  'pages/hospitals.html': { atOnce: 300 * KB, images: 40 * KB },
  'pages/ambulances.html': { atOnce: 200 * KB, images: 40 * KB }
};

describe('scripts', () => {
  W.PAGES.forEach((page) => {
    it(page + ': every script has defer, so none blocks the page being drawn', () => {
      const tags = read(page).match(/<script\b[^>]*>/gi) || [];
      assert.ok(tags.length >= 6);
      tags.forEach((tag) => {
        assert.match(tag, /\ssrc="/, 'no inline scripts: ' + tag);
        assert.match(tag, /\s(defer|async)(\s|>|=)/, 'not deferred: ' + tag);
      });
    });

    it(page + ': keeps the order of its scripts and loads nothing twice', () => {
      const srcs = [...read(page).matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
      assert.strictEqual(new Set(srcs).size, srcs.length);
      // Leaflet before the page script that calls L.map; main.js before the scripts that use it.
      const idx = (name) => srcs.findIndex((s) => s.includes(name));
      if (srcs.some((s) => s.includes('leaflet'))) {
        const page_js = page.includes('hospitals') ? 'hospitals.js' : page.includes('ambulances') ? 'ambulances.js' : null;
        if (page_js) assert.ok(idx('leaflet') < idx(page_js), 'leaflet.js must run before ' + page_js);
      }
      if (idx('main.js') > -1 && idx('i18n.js') > -1) assert.ok(idx('main.js') < idx('i18n.js'));
    });
  });

  it('scripts that read document.currentScript are classic scripts, which still have it when deferred', () => {
    // Deferred classic scripts keep currentScript. A type="module" or a callback would not.
    W.PAGES.forEach((page) => assert.doesNotMatch(read(page), /<script[^>]*type="module"/));
  });
});

describe('images', () => {
  W.PAGES.forEach((page) => {
    const html = read(page);
    const imgs = html.match(/<img\b[^>]*>/g) || [];

    it(page + ': every image has width and height, so nothing jumps when it arrives', () => {
      imgs.forEach((tag) => {
        assert.match(tag, /\swidth="\d+"/, tag.slice(0, 90));
        assert.match(tag, /\sheight="\d+"/, tag.slice(0, 90));
      });
    });

    it(page + ': uses the small logo, not the 1563 px original', () => {
      const logos = imgs.filter((t) => /logo/.test(t));
      assert.ok(logos.length >= 1);
      logos.forEach((t) => assert.match(t, /logo-340\.jpg/));
      assert.ok(size('assets/images/logo-340.jpg') < 20 * KB);
    });

    it(page + ': images below the first screen are lazy; only the logo and the hero load at once', () => {
      imgs.forEach((tag) => {
        const eager = !/\sloading="lazy"/.test(tag);
        if (eager) assert.match(tag, /logo-340\.jpg|hero-image\.jpeg"[^>]*fetchpriority="high"/, 'eager image: ' + tag.slice(0, 100));
      });
    });
  });

  it('the hero is eager and asks for high priority, and exists only once at the top of the page', () => {
    const tags = (read('index.html').match(/<img\b[^>]*hero-image[^>]*>/g) || []);
    assert.strictEqual(tags.filter((t) => !/loading="lazy"/.test(t)).length, 1);
    assert.match(tags[0], /fetchpriority="high"/);
  });

  it('the home loader animation is the small file, and the old 1.8 MB one is not referenced by any page or stylesheet', () => {
    assert.match(read('assets/css/style.css'), /ambulance-icon-sm\.gif/);
    assert.ok(size('assets/images/ambulance-icon-sm.gif') < 500 * KB);
    const all = ['index.html'].concat(fs.readdirSync(path.join(ROOT, 'pages')).map((f) => 'pages/' + f))
      .concat(fs.readdirSync(path.join(ROOT, 'assets/css')).map((f) => 'assets/css/' + f)).filter((f) => /\.(html|css)$/.test(f));
    all.forEach((f) => assert.doesNotMatch(read(f), /ambulance-icon\.gif/, f));
  });

  it('every image the pages name exists, and the new ones are cached for offline use', () => {
    W.PAGES.forEach((page) => {
      [...read(page).matchAll(/<img\b[^>]*\ssrc="([^"#?]+)"/g)].map((m) => m[1]).filter((s) => !/^https?:/.test(s)).forEach((src) => {
        const rel = path.posix.normalize(path.posix.join(path.posix.dirname(page), src));
        assert.ok(fs.existsSync(path.join(ROOT, rel)), page + ' names missing ' + rel);
      });
    });
    assert.match(read('sw.js'), /'assets\/images\/logo-340\.jpg'/);
  });
});

describe('budget', () => {
  const rows = W.report();
  rows.forEach((row) => {
    it(row.page + ': loads at once ' + Math.round(row.atOnceRaw / KB) + ' KB, within its ceiling', () => {
      const b = BUDGET[row.page];
      assert.ok(row.atOnceRaw <= b.atOnce, 'at once ' + row.atOnceRaw + ' > ' + b.atOnce);
      assert.ok(row.atOnceImagesRaw <= b.images, 'images ' + row.atOnceImagesRaw + ' > ' + b.images);
      assert.strictEqual(row.scriptsBlocking, 0);
    });
  });

  it('the report counts a lazy image and a CSS-only background the way it says', () => {
    const stat = (f) => ({ raw: { 'a/x.png': 100, 'a/y.png': 300, 'a/s.gif': 1000, 'a/m.js': 20 }[f] || 0, gzip: 0 });
    const html = '<img src="a/x.png"><img src="a/y.png" loading="lazy"><script src="a/m.js" defer></script><script src="a/m.js" defer></script><span class="loader-ambulance"></span><img src="https://x.example/p.jpg">';
    const t = W.totals(W.analyze('index.html', html, stat, 'a/s.gif'));
    assert.strictEqual(t.atOnceImagesRaw, 1100);
    assert.strictEqual(t.lazyImagesRaw, 300);
    assert.strictEqual(t.scripts, 1, 'a script named twice is counted once');
    assert.strictEqual(t.scriptsBlocking, 0);
    assert.strictEqual(t.outside.images, 1);
  });

  it('only the home page pays for the splash animation', () => {
    const [home, hospitals] = rows;
    assert.ok(home.atOnceImagesRaw > size('assets/images/ambulance-icon-sm.gif'));
    assert.ok(hospitals.atOnceImagesRaw < size('assets/images/ambulance-icon-sm.gif'));
  });
});
