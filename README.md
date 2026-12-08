# Personal Hub

A private, offline-first personal app for iPhone (including iPhone 7 / iOS 15), iPhone Home Screen and Mac. There is no account, no server and no tracking. Data lives only on the device.

Built the same way as garden-daybook: plain HTML/CSS/JS modules, no build step, a teal-slate theme (`theme/matte.css`: #0D1D21 · #122E35 · #2B4951 · #687D8A · silver #ADAEB5 · orange #F0A44B) and Poppins bundled for offline use.

## Phase status
| Phase | Scope | State |
|---|---|---|
| 1 | Shell, Home, Quick Capture, Daily Command (tasks, calls, waiting, priorities, recurring, snooze, review), Call Home, search, backup/restore, offline | **Done** |
| 2 | Vault: 6-digit PIN, AES-256 encryption, documents and photos, expiry → renewal tasks, auto-lock, recovery code | **Done** |
| 3 | Lists (Malé run, home-leave bring-back, online order, packing templates), Travel (trips, flights/transfers, packing, prep tasks, countdown), Family & Home (birthdays, anniversaries, keep in touch, requests, gift ideas, important dates), Notes (notes, ideas, lessons, decisions, snippets) and quarter goals | **Done** |

| 4 | Redesign: dashboard Home (Check list with BS watermark, Documents, Today, Coming up, Wallet), swipe-left Apps page with big tiles and backup, teal theme, **Wallet** (Finance Hub rebuilt offline: salary periods, Maldives / Sri Lanka / sent home, loans, savings, editable rates, CSV export/import) | **Done** |

| 5 | Round 3: one plain **Check list** (old named lists merged in), **Documents** organiser (folders: CV, Certificates, Receipts, IDs & Visas, Other + your own; PIN-locked), Home = Check list + Today + Wallet, stronger contrast, faint silk/leaf background, embossed relief on the Check list tile, + inside each Tasks card | **Done** |
| 6 | **Assistant**: Brief on Home (overdue, top 3, due today, waiting, documents, family dates, trip, wallet) with nudges (Done / Tomorrow / Chase / Later) at `#/brief`, Copy for Notion; **Tell box** (+ button) sends what you type or dictate to Tasks, Wallet, Check list or Notes; Wallet **Advice** card and light **Accounts** (type each balance from the bank app) | **Done** |

Dropped on purpose: cargo tracking, roster/leave balance, assets and subscriptions, Finance Hub's online "Ask" tab.

## Tell box words
Tap **+**, type or use the keyboard mic. The chip shows where it goes; tap another kind to change it.
| You say | Goes to |
|---|---|
| `spent 250 mvr lunch` · `paid $40 phone` · `sent 300 usd home` · `saved 20000 lkr` | Wallet (amount, currency, category) |
| `buy rice 5kg x2, eggs, milk !` · `list: …` | Check list, one line per comma |
| `note: …` · `idea: …` · `lesson: …` · `decided … because …` | Notes (decision keeps the reason) |
| anything else, e.g. `call bank fri 7pm @call` | Tasks (dates, times, @call, @wait, !, #tag) |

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

## Wallet
- Same logic as Finance Hub: each entry counts against the salary that paid for it; Maldives spending in MVR/USD, Sri Lanka spending in LKR, transfers USD → LKR, savings bucket, loans paid down by linked expenses.
- Rates (USD→MVR, USD→LKR, MVR→LKR) are edited by hand in Wallet → settings; each entry keeps the rate it was saved with.
- **Moving old data in:** restore a Wallet import file (private, never in this repo) or use Wallet → settings → Import CSV with a Finance Hub CSV. Importing the same CSV twice adds nothing.

## Documents (PIN-locked) security
- **Keys:** one random AES-256 data key encrypts every document and photo. That key is stored wrapped twice: by your 6-digit PIN and by your recovery code. Both use PBKDF2-SHA256 at 150k–600k iterations, tuned per device.
- **Wrong PIN:** fails decryption; no PIN hash is stored. After 5 wrong tries the app makes you wait (30 s, 1 min, then 5 min).
- **Auto-lock:** after 10 minutes unused (also checked when you come back to the app). Switching apps for a moment keeps it open.
- **Not encrypted:** document type, expiry date and reminder days, so Home alerts and "Renew passport" tasks work while locked. Tasks and alerts never contain names or numbers.
- **What it doesn't protect against:** someone with a copy of your backup file and a fast computer can try all one million 6-digit PINs. Keep backup files private. A web app cannot use Face ID or the Secure Enclave.
- **Recovery code:** shown in Vault settings (a reminder stays on the Vault screen until you view it). **Forgot PIN:** use the code to set a new one. With neither the PIN nor the code, the vault cannot be opened by anyone.
- **Restore:** a backup's vault only opens with the PIN or recovery code it was made with. If this device already has a vault with documents, a backup from a *different* vault is skipped (not merged).

## Notifications: how reminders work
- **No pop-up notifications while the app is closed**, on any iPhone. iOS only allows that for web apps through an online push server, and this app is deliberately offline with no server (iPhone 7 / iOS 15 can't do it at all).
- **In the app:** the bell gets a dot for overdue tasks and while the Call Home window is open; tap it to see them.
- **Alerts that ring on time:** open a task → **Add to Calendar**, or Call Home → **Add windows to Calendar**. Apple Calendar then alerts you, even offline.

## Limits (iPhone web apps)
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
NODE_PATH=$(npm root -g) node tests/smoke.cjs     # Phase 1: Playwright offline test, screenshots in tests/shots/
NODE_PATH=$(npm root -g) node tests/vault.cjs     # Phase 2: Vault (encryption, locks, recovery, restore)
NODE_PATH=$(npm root -g) node tests/modules.cjs   # Phase 3: Lists, Travel, Family, Notes, Goals
NODE_PATH=$(npm root -g) node tests/wallet.cjs    # Wallet: balances, loans, CSV round trip, backup
node tests/assist.cjs                             # Phase 6 logic: brief, nudges, Tell routing, advice, accounts
NODE_PATH=$(npm root -g) node tests/brief.cjs     # Phase 6: Brief, Tell box, accounts, advice (offline)
```
**Updating the phone after a merge:** wait about a minute for GitHub Pages, open the app online, and tap **Reload** on the "New version ready" bar. Settings › Install shows the installed version (e.g. `hub-v7`). The offline cache downloads every file fresh for each new version and never mixes in older copies.

Before every release:
1. Bump `VERSION` in `sw.js` and list any new file in `FILES`.
2. Keep CSS free of `color-mix`, `:has()` and `backdrop-filter`. iPhone 7 runs Safari 15.
3. Keep JS free of lookbehind regex, `toSorted`, `.at()` and `structuredClone`.
