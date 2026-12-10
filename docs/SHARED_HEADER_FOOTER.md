# Shared header and footer

Issue #104. Pages are plain HTML with no build step, so the header (navbar) and footer used to be
copy-pasted into every page and had drifted apart (a missing Health events link, a footer that linked to
the redirect stub `pages/home.html`, a sign-in page with its own footer, and no emergency link in the menu).

## The pattern: one template, copied into each page, checked by a test

```
scripts/site-chrome/navbar-full.html      directory and marketing pages (dropdown menu)
scripts/site-chrome/navbar-compact.html   login and sign-up (their stylesheet has no dropdown)
scripts/site-chrome/footer-full.html
scripts/site-chrome/footer-compact.html
scripts/site-chrome.js                    renders the templates into the pages, and checks them
tests/site-chrome.test.js                 fails when a page drifts
```

Each page keeps the real markup, between marker comments:

```html
<!-- shared:navbar:start -->  ... generated ...  <!-- shared:navbar:end -->
<!-- shared:footer:start -->  ... generated ...  <!-- shared:footer:end -->
```

### Why not inject the header with JavaScript?

A JS-injected partial would be less typing, but for this site it is the riskier choice:

- The header holds the **Emergency** link, which has to exist without sign-in, location, or JavaScript.
  Injected markup is missing whenever a script fails, is blocked, or is slow on a weak connection.
- `main.js` binds the menu, `i18n.js` translates it and `onboarding.js` finds the Tour button at
  `DOMContentLoaded`. Injecting before all of those would mean reordering scripts on every page.
- The service worker would need to cache one more file, and the CSP and layout shift (the header appearing
  late) would need handling.

A template that is copied in and **checked** keeps every page complete, static and cacheable, needs no new
runtime code, and still stops the drift, because the test fails when a page differs from the template.

## Changing the header or footer

1. Edit the template in `scripts/site-chrome/`.
2. Run `node scripts/site-chrome.js`. It rewrites the marked blocks in every page. The `href` prefixes
   (`../` from `pages/`, none from the root), the current-page state and the index-only Tour buttons are
   filled in for you.
3. Run `node scripts/site-chrome.js --check` or `node --test tests/site-chrome.test.js`. Never edit inside the
   markers by hand: the next run overwrites it, and the test fails until you do.
4. New text needs keys in both `assets/locales/en.json` and `bn.json` (the test checks the ones used here).

To put a **new page** on the shared chrome, add the marker pairs to it and list it in `PAGES` in
`scripts/site-chrome.js`. Pages outside the list (dashboard, subscription, health events, the small
information pages, the policy pages and `profiles/*`) have their own lighter header. The test still checks
that their links resolve and that they keep a way to the emergency resources.

## What the shared chrome guarantees

- **Emergency access.** The navbar has an Emergency link (to `pages/ambulances.html`, which needs no
  sign-in and no location) and the footer has `tel:112` and `tel:108` plus the same link. Every public page
  has some route to emergency help; a test enforces that.
- **Destinations.** Every link resolves to a file from the root, from `pages/` and from `profiles/`
  (`resolveHref` in `scripts/site-chrome.js`; the test walks every nav, header and footer). `404.html` is
  served at any depth, so it uses root-absolute links.
- **Current page.** `aria-current="page"` is set on the link to the page itself, in the navbar and the
  footer, and nowhere else. The page link is also bold and underlined, so it is not shown by colour alone.
- **Keyboard-safe mobile menu** (`assets/js/main.js`, `assets/css/site-chrome.css`):
  - the button has `aria-expanded` and `aria-controls` for both menu lists;
  - while the menu is closed on a phone it is `inert` (and `visibility: hidden` as a no-script fallback),
    so Tab does not walk through links that are parked off screen;
  - opening it from the keyboard moves focus to the first link; Escape closes it and returns focus to the
    button; tabbing out of the open menu, or clicking outside, closes it;
  - the actions list (Emergency, Login, Sign Up) is pinned to the bottom of the open menu instead of being
    drawn over the links list, and keeps clear of the floating Emergency SOS button and the home indicator.

## Manual check (no browser tests run for this change)

1. Open `index.html`, `pages/hospitals.html` and `pages/login.html` at 375 px wide.
2. Tab to the menu button and press Enter: focus lands on Home; Escape closes it and focus returns.
3. With the menu closed, Tab from the logo: you go straight to the menu button, not through hidden links.
4. Open the menu: Emergency, Login and Sign Up are readable and not on top of Home/About/Contact.
5. The current page's link is bold and underlined; a screen reader announces "current page".
6. Turn JavaScript off: the header, the Emergency link and the footer are still there.
