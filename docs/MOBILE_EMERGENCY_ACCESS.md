# Emergency actions on small screens

Issue #121. What changed, what to check, and what is not covered by automated tests.

## The floating "Emergency SOS" button

`assets/js/app-enhancements.js` adds one link, `a.relief-sos-fab`, to every page that loads the script. It
goes to `pages/ambulances.html` (on the SOS and first aid pages `emergency-sos.js` opens the confirmation
dialog instead). It needs no sign-in and no location.

- Styled from a class (an injected `<style id="relief-sos-fab-styles">`), not inline, so it can use
  `env(safe-area-inset-*)`, `:focus-visible` and a media query. It is never added twice.
- Position: `max(16px, safe-area inset)` from the bottom and right. At least 48 x 48 px. Never wider than
  the screen (`max-width: calc(100vw - 32px)`).
- Space: `html { scroll-padding-bottom: 88px }` keeps a focused or anchored element out from under it, and
  on screens up to 640 px wide `body` has 72 px of bottom padding so the last lines of a page can be scrolled
  clear of it.
- Stacking: the button is at `z-index: 9999`, below the SOS dialog and its backdrop (10000 and up), so an
  open dialog is never overlapped by it. The back-to-top button (`main.js`) starts at 5.5rem, above the SOS
  button, and uses the same safe-area insets.
- Focus: `:focus-visible` draws a white outline with a blue ring so it can be seen on the red button and
  on any page background.

## The offline notice

`main.js` shows "You are offline. This is a saved copy ..." with the emergency-number reminder. It used to
be `position: fixed` over the top of the page, covering the header, the skip link and, on a phone where the
text wraps to three lines, most of the menu button. It is now the first element in the page flow, so it
pushes the page down instead of covering it. It is still announced (`role="status"`).

## SOS activation: single and deliberate

1. One tap on the trigger (or the floating button) opens a **confirmation dialog**. Nothing is sent.
2. Focus starts on **Cancel**, not Confirm. Escape and Cancel close it and return focus to the trigger.
3. The trigger button's own handler and the page-level handler both match the same tap. The first marks the
   event as handled so the second skips it: one tap runs `openConfirmationDialog` once. (The method also
   ignores a second call while the dialog is open.)
4. **Confirm ignores a press in the first 600 ms** after the dialog opened (`confirmGuardMs`). A double tap on
   a phone puts the second tap on whatever the dialog drew under the finger, which could be Confirm. A
   deliberate press after that works as before, and a screen reader is told to press Confirm again.
5. Once sending, `isSubmitting` blocks a second request.
6. Confirm and Cancel are in a sticky bar at the bottom of the dialog, so they stay visible while the
   details scroll on a short screen. The dialog uses `100dvh` (with a `100vh` fallback) so a phone browser's
   toolbar does not push them off screen.
7. Animations are off under `prefers-reduced-motion`.

## Safe areas: what is and is not done

All fixed UI uses `env(safe-area-inset-*)` with a fallback of `0px`. Browsers only report a non-zero inset
when the page opts in with `viewport-fit=cover` in the viewport meta tag, and RELIEF's pages do not (changing it
would put page content under notches on every page and needs a visual review of all of them). So today
these insets are a no-op everywhere; they start working the day a page adds `viewport-fit=cover`, with no
further CSS change.

## Checks

- `node --test tests/mobile-emergency.test.js`: one button, one handler per tap, double-tap guard, CSS
  contract (safe areas, 48 px, stacking order, `dvh`, sticky actions, reduced motion), offline notice.
- `e2e/mobile-emergency.spec.js` (Playwright, **written but not run in the environment that produced it**):
  320, 375 and 412 px wide. Button on screen and 44 px or taller, no sideways scroll, back-to-top does not
  overlap it, last footer link not under it, keyboard focus never under it, offline notice does not cover the
  menu button, one tap opens one dialog with focus on Cancel, an immediate Confirm sends nothing, Confirm and
  Cancel reachable at 320 x 480.
  Run: `npx playwright test e2e/mobile-emergency.spec.js` (see docs/E2E_TESTING.md).

Manual check on a real phone: open the hospitals page, scroll to the bottom, open the menu with the
keyboard or a switch, go offline in airplane mode and reload, then double-tap SOS on the ambulances page.
