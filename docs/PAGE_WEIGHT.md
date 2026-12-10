# Initial page weight (Issue #95)

Scope: the home page, hospitals and ambulances. Numbers come from `node scripts/page-weight-report.js`, which adds up the local files each page names (bytes on disk, not seconds). Nothing here was timed on a network or in a browser, so there is no claim about how much faster a page feels.

## What changed

| Change | Why |
| --- | --- |
| `defer` on every script (including the analytics loader) | No script blocks the page from being drawn. They still run in the same order and before `DOMContentLoaded`, so existing `DOMContentLoaded` handlers behave as before. `document.currentScript` still works for deferred classic scripts (`i18n.js`, `main.js` use it) |
| `logo-340.jpg` (10 KB) instead of `logo.jpg` (86 KB, 1563 px) | The logo is shown at 170 px, so 340 px covers 2x screens. It was on every page, twice on the home page. The original stays for the manifest and other pages |
| `ambulance-icon-sm.gif` (354 KB) instead of the 1.8 MB, 640 px GIF | The splash loader shows it at about 60 px. Same 121 frames |
| `loading="lazy"` and `decoding="async"` on everything below the first screen (partners, app badges and mock-up, testimonials, video thumbnail, security badges) | The browser fetches them when the visitor scrolls near them |
| `fetchpriority="high"` on the hero picture | It is the large picture at the top of the home page |
| `width` and `height` on every image | Space is reserved, so the page does not shift when a picture arrives |

## Numbers (loads before scrolling, local files only)

| Page | Before | After | Blocking scripts before / after |
| --- | ---: | ---: | ---: |
| `index.html` | 2817 KB (images 2685 KB) | 611 KB (images 479 KB) | 6 / 0 |
| `pages/hospitals.html` | 375 KB (images 124 KB) | 261 KB (images 10 KB) | 16 / 0 |
| `pages/ambulances.html` | 273 KB (images 124 KB) | 159 KB (images 10 KB) | 9 / 0 |

On the home page 676 KB of images moved from "at once" to "when scrolled to". Outside requests (fonts, Font Awesome, Leaflet, 5 testimonial photos on the home page) are not in these numbers: their size is not known here.

## Not done, and why

- The Font Awesome stylesheet from a CDN still blocks drawing. Making it non-blocking needs an inline handler or a script, and the CSP forbids inline code. Self-hosting only the icons in use is the real fix and is a separate change.
- The hero picture was left alone (118 KB; a 1200 px copy was only about 20 KB smaller).
- `partner2.jpeg` is a 1200 px picture (169 KB) shown about 100 px high. It is lazy now; resizing it is a follow-up.
- Leaflet (hospitals and ambulances) is deferred but not removed from the first load. Loading it only when the map scrolls into view would need new script code.
- Real timing (LCP, total blocking time) needs a browser run, for example Lighthouse on a phone profile, which was not done here.

## Keeping it this way

`tests/page-weight.test.js` fails when a script loses `defer`, an image loses its size, an image under the first screen is not lazy, the old logo or GIF comes back, or a page grows past its ceiling. If a ceiling has to rise, change `BUDGET` in that test and update the numbers above.
