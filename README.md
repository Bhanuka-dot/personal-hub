# Personal Hub

A private, offline-first personal app for iPhone (including iPhone 7 / iOS 15), iPhone Home Screen and Mac. There is no account, no server and no tracking. Data lives only on the device.

Built the same way as garden-daybook: plain HTML/CSS/JS modules, no build step, the matte dark theme (`theme/matte.css`) and Poppins bundled for offline use.

## Phase status
| Phase | Scope | State |
|---|---|---|
| 1 | Shell, Home, Quick Capture, Daily Command (tasks, calls, waiting, priorities, recurring, snooze, review), Call Home, search, backup/restore, offline | **Done** |
| 2 | Vault: 6-digit PIN, AES-GCM encryption, documents, expiry → renewal tasks, auto-lock | Next |
| 3 | Restock, Cargo, Travel (packing templates, countdown) + Finance Hub CSV queue | |
| 4 | Family & Home, maintenance tracker | |
| 5 | Growth & Notes (incl. decisions, snippets), Assets + Subscriptions | |
| 6 | Cross-module polish, encrypted full backup, deploy | |

## Publish (one time)
GitHub repo → **Settings → Pages** → *Deploy from a branch* → branch, folder `/ (root)` → Save.
Link: `https://<user>.github.io/personal-hub/`

## Install
- **iPhone / iPhone 7:**
  1. Open the link in **Safari**.
  2. Tap Share → **Add to Home Screen**.
  3. Open it once online. After that it works offline.
- **Mac:** Safari → File → **Add to Dock**, or Chrome → Install.
- Add **one** icon only per device. Each Home Screen icon has its own separate storage.

## Backup
More → Backup and restore → **Save backup file**. On iPhone this opens the share sheet: choose Save to Files or AirDrop.

**Restore** merges the file into the app: each record is matched by id and the newer edit wins. Deleted records travel as tombstones, so a restore never brings them back.

Back up weekly. Home shows a reminder after 7 days. Deleting the icon or clearing Safari website data deletes everything.

Mac and iPhone don't sync. To move data, save a backup → AirDrop it → Restore on the other device.

## Quick Capture words
`tmrw` `fri` `next week` `in 3 days` `12 dec` `12/12` · `7pm` `19:00` `at 4` · `@call` `@wait` · `!` (today priority) · `#tag` · `daily` `every week` `every fri` `monthly` `yearly`

## Limits (iPhone web apps)
- No notifications on iOS 15 and no background timers. Reminders appear when you open the app. For a real alert, use **Add to Calendar** (exports a `.ics` file with an alarm).
- No Apple Health data.
- Safari may clear website data if the phone runs very low on storage. The app asks for persistent storage, but backups are the real protection.

## Data rules
- Storage is IndexedDB through `vendor/dexie.min.js` (Dexie 4.0.11, Apache-2.0).
- Every record has `id`, `cr`, `up`, `del` and `_q`.
- Schema changes use a **new** `db.version(n)` in `js/db.js`. Never edit an old version.
- Other modules create tasks with `upsertTaskFromSource(src, srcId, fields)` from `js/tasks.js`. It never creates duplicates.
- **No personal data in the code** (the repo is public). Real data only enters through the app or a Restore.

## Develop
```
python3 -m http.server 8765
NODE_PATH=$(npm root -g) node tests/smoke.cjs     # Playwright offline test, screenshots in tests/shots/
```
Before every release:
1. Bump `VERSION` in `sw.js` and list any new file in `FILES`.
2. Keep CSS free of `color-mix`, `:has()` and `backdrop-filter`. iPhone 7 runs Safari 15.
3. Keep JS free of lookbehind regex, `toSorted`, `.at()` and `structuredClone`.
