# Reminder notifications

How reminders reach the user. The logic is in `assets/js/notification-prefs.js` and is tested in
`tests/notification-prefs.test.js`.

## Two separate things

| | Who decides | Where it lives |
| --- | --- | --- |
| **Preference**: does the user want browser notifications, and may they show medicine names? | The user, in the dashboard | `localStorage` key `relief_notification_prefs_v1` |
| **Permission**: may this site show notifications at all? | The browser | Browser site settings |

A browser notification is shown only when **both** say yes. Everything is **off by default**.

Reminders **always** appear in the banner on the dashboard, whatever the choices or permission are,
so nothing depends on notifications working. Reminders can be added, edited, paused and completed in
every state.

## What the user sees

| State | Meaning | What the dashboard offers |
| --- | --- | --- |
| off | The user does not want browser notifications | "Turn on browser notifications" |
| needs permission | Wanted, but the browser has not been asked | "Ask my browser for permission", "Turn off" |
| active | Wanted and allowed | "Turn off browser notifications" |
| blocked | Wanted, but the browser denies them (for example changed later in site settings) | An explanation of how to allow them again, "Turn off" |
| unsupported | This browser has no notifications | An explanation. Reminders show on the page |

An explanation is on the page before anything is requested. The browser's own prompt appears **only
after the user presses the button**, never when the page loads.

If the browser says no, or the prompt is dismissed, the preference is **not** switched on.

## Delivery capability (Issue #92)

At the top of the **Notifications** box the dashboard shows one badge with plain words, then a sentence about what it means. The badge never relies on colour alone. `getCapability()` in `notification-prefs.js` decides it from the browser permission and the user's preference:

| Badge | When | What the user can do |
| --- | --- | --- |
| Not supported | No `Notification` in the browser, no way to ask, or the page is not on https | Nothing to ask. Reminders show on the page |
| Not requested | The browser has not been asked (`permission` is `default`) | Press the button. That click is the only thing that asks |
| Denied | The browser says no | RELIEF does not ask again. Allow the site in the browser settings |
| Enabled | The browser allows it and the user turned it on in RELIEF | Turn it off. If the last attempt failed, the box says so |
| Allowed, turned off | The browser allows it but the user has it off in RELIEF | Turn it on (no new prompt) |

The page looks again when the tab gets focus or becomes visible, so a change made in the browser's site settings shows up without a reload. Looking never asks.

### Delivery limits

The box always shows this, in every state, because it is true in every state:

> RELIEF checks your reminders only while this dashboard is open in a browser tab. If you close the tab or the browser, lock your phone, or your browser puts the tab to sleep, a reminder can be late or missed, with or without notifications. Do not rely on RELIEF alone for medicines that matter.

Why: reminders are checked every 30 seconds by a timer in the dashboard page (`checkDue` in `dashboard.js`). There is no server, no push message, no periodic background sync and no service worker code for reminders. Browsers slow down or freeze timers in background tabs, and on some phones (for example Chrome on Android) a page is not allowed to create notifications directly; then the browser reports "allowed" but the attempt fails. The dashboard remembers that the last attempt failed and tells the user.

What "Enabled" means is therefore "RELIEF will **try** to show a notification while the page is open". This is not a guarantee, and the page never describes it as one. A notification, if shown, is never the only copy: the banner and the list on the page are always there.

`tests/notification-capability.test.js` checks every state with a fake `Notification` object, that only the button handler asks for permission, and that no script or `sw.js` contains background delivery code (`showNotification`, push, sync, notification triggers). If you add background delivery, that test fails on purpose: change `DELIVERY_LIMIT`, this section and the test together, and verify delivery on real devices first.

## Turning off

"Turn off browser notifications" stops notifications immediately, even if the browser still allows
them. A web page cannot withdraw a browser permission, so the page says so and the permission can
be removed in the browser's site settings. Turning notifications back on does not ask again while the
browser still allows them.

## What a notification says

A notification can appear on a locked screen, so by default it says only:

> **RELIEF reminder** — You have a reminder due. Open RELIEF to see it.

If the user ticks "Show medicine names in notifications", it shows names and times. Notes the user
typed for themselves are **never** put in a notification. Several due reminders become **one**
notification.

The banner on the page shows the full reminder including the note, because the page is already open.

## What this does not do

- No push messages: notifications and banners appear only while the dashboard is open in a tab.
- No dosage advice or schedule suggestions of any kind.
- No account or server: choices stay in this browser and are removed by "Delete my account and data".
