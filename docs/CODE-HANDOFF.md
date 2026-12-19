# CODE HANDOFF — Turkey Collection (19 Dec 2026)

Everything a new Claude Code session (or developer) needs to carry on. Shorter day-to-day notes: `CLAUDE.md`.
Data model and formats: `docs/HANDOVER.md`. Owner's console steps: `docs/SETUP.md`. 2027 idea: `docs/BUTCHERY-PLAN.md`.

## 1. What it is
Collection-day app for Lydiard Turkeys' Christmas turkey pickup (two pickup days a year, ~600 boxes, mostly one per
customer). Replaces a WhatsApp group between the gate (check-in) and the pickup team.

| Screen | Who | What |
|---|---|---|
| Check-in `#checkin` | Gate staff, phone | Vehicle marker (free text: reg letters / Bike / Walk) → Enter → surname → Enter (picks a single match) → boxes + extras from the sheet, pre-ticked → Enter/Send |
| Pickup `#pickup` | Pickup team, iPad landscape | Perspective queue (front car biggest, up to 5 cards shrinking 0.78ⁿ) + full queue on the right; ping on new car; border blue idle / green / amber / red by wait (3 & 5 min default, admin-settable); **Loaded ✓** + Undo |
| Admin `#admin` | Owner + admins | Dashboard, Log, Customers upload, Years (cross-year Day 1/Day 2 + weekday vs weekend), WhatsApp import (+ save as history), Staff, Settings (timings, test mode, owner handover) |

Demo with no backend: https://lturkeyfarmer.github.io/turkey-collection/?demo (localStorage, made-up data, 2 past years).

## 2. Where everything lives

| Thing | Location |
|---|---|
| Code | https://github.com/LTurkeyFarmer/turkey-collection (branch `main`, public — no customer data in it) |
| Live site | https://lturkeyfarmer.github.io/turkey-collection/ (GitHub Pages, deployed by Actions) |
| Backend | Firebase project **`turkey-collection-5f783`**, number **481172829238**, Spark (free) plan — Auth (Google) + Firestore only. Separate from Farm Jobs (`farm-jobs-5e468`) on purpose |
| Firestore location | Intended **europe-west2 (London)** — owner to confirm when creating (permanent) |
| Registry | `LTurkeyFarmer/farm-app-registry/APPS.md` → "Turkey Collection" (farm apps go there, not the personal or PPL registry) |
| Sister app (same stack) | Farm Jobs, `LTurkeyFarmer/todolist` — source of `fb.js`, build, CI and the iPhone sign-in fix |

## 3. Security and credentials
- **No secrets in the repo, and none needed.** `src/config.js` holds the Firebase web config (`apiKey`, `appId`,
  project ID, sender ID) and `GOOGLE_CLIENT_ID` (`481172829238-…apps.googleusercontent.com`) — public identifiers.
  Never commit service-account keys, OAuth client *secrets*, or email addresses (repo or registry).
- **OAuth client**: Google Cloud project `turkey-collection-5f783` → APIs & Services → Credentials → "Web client
  (auto created by Google Service)"; authorised JavaScript origin `https://lturkeyfarmer.github.io`.
  Firebase Auth → Settings → Authorised domains must include `lturkeyfarmer.github.io`.
- **Who controls what**: the Firebase/Google Cloud project is owned by whichever Google account created it (owner
  says the farm account — not verified by Claude). Code is controlled by the `LTurkeyFarmer` GitHub account. In-app
  ownership is `settings/app.ownerUid`.
- **All access control is `firestore.rules`** (14 emulator tests in `tests/rules.test.js`, run in CI):
  - staff only can read customers/orders/seasons; strangers can only create their own join request;
  - check-in: create orders (must stamp own uid, server time, `season` int, `test` == current test mode) and
    cancel/restore; pickup: mark done / undo only; admins: everything incl. settings timings/test mode, staff roles,
    customer list, WhatsApp history import (`source: 'whatsapp'`, `test: false`);
  - owner handover: owner offers to an existing staff uid (`pendingOwnerUid`, server time) → only that uid can
    accept within 7 days (or decline); owner can cancel. Old owner loses owner rights instantly on accept.
- **Rules are not deployed by CI.** After any change to `firestore.rules` the owner must paste it into
  https://console.firebase.google.com/project/turkey-collection-5f783/firestore/rules → Publish. Always tell them.
- Untrusted data (customer names, WhatsApp text) is only ever set as text: `h()` in `src/ui.js` never uses innerHTML.
  CSV export prefixes `= + @` cells with `'` (formula injection).
- Personal data held: customer names, addresses, box numbers; vehicle markers; staff Google display names.
  Never put the spreadsheet or exports in the repo (sample files used in testing live outside it).

## 4. Architecture
- Static site: vanilla JS ES modules, bundled by esbuild (`build.mjs`, code-split so the spreadsheet reader and zip
  reader load only when used). Version hash stamped into `app.js?v=` and `version.json`; open pages self-reload onto
  a new deploy (on open, on return, every 5 min).
- `src/app.js` — sign-in, owner claim, staff approval wait screen, role routing (`#admin/#checkin/#pickup`),
  test-mode banner, ownership-offer overlay, background reconnect.
- `src/fb.js` — Firebase init; Google Identity Services button → `signInWithCredential` (the Firebase popup fails on
  iPhone Safari); `?emu` emulator hooks.
- `src/data.js` — chooses `data-fire.js` (Firestore) or `data-demo.js` (`?demo`). Both expose the same functions.
- `src/parse.js` — pure: spreadsheet rows → customers/spares/problems; search; WhatsApp export → pickups (iPhone +
  Android formats, CANCEL lines, Beef matching); stats; CSV. Unit tested (`tests/parse.test.js`, 7 tests).
- `src/checkin.js`, `src/pickup.js`, `src/admin.js`, `src/dashboard.js` (dashboard tiles/charts + Years view),
  `src/chrome.js` (top bar), `src/style.css`.
- Data model (full detail in `docs/HANDOVER.md`): `settings/app`, `staff/{uid}`, `requests/{uid}`,
  `customers/meta` + `customers/c0..cN` (250 per doc), `seasons/{year}`, `orders/{auto}` (one per car; `season`,
  `test`, `status` queued→done|cancelled, times, who).
- Reads: pickup listens to `status == 'queued'`; check-in/admin listen to `season == this year`; Years tab reads
  `test == false` once. No composite indexes needed. Comfortably inside Spark's 50k reads/day.
- Pickup days are derived, not configured: within a year, distinct check-in dates in order = Day 1, Day 2…

## 5. Run, test, deploy
1. `npm ci`
2. `npm run build` → `dist/`
3. `npm run test:unit` — 7 parser/stats tests.
4. `npm run test:rules` — 14 rule tests on the Firestore emulator (needs Java). In Claude's cloud workspace the
   emulator download is blocked, so rely on GitHub Actions for these.
5. `node tests/demo-e2e.mjs <outdir> [chrome path]` after a build — clicks phone + iPad + admin in demo mode, 18
   checks, saves screenshots. Optional `XLSX=… ZIP=…` sample files (kept outside the repo). In Claude's workspace use
   `/usr/bin/google-chrome`.
6. Deploy = push to `main` → Action: unit tests, rule tests, build, publish Pages (~2 min). Check with
   `gh run list -R LTurkeyFarmer/turkey-collection --limit 1`. Live version: `/version.json`.

## 6. Current state (19 Dec 2026, end of build session)
- Done: full v1 + test mode, ownership handover, seasons/Years with weekday vs weekend, WhatsApp save-as-history,
  perspective pickup queue, minimal-tap check-in. All CI green; site live with real Firebase config.
- Owner reported 19 Dec that setup is "all sorted": Google sign-in provider, authorised domain, Firestore in London,
  latest rules published, owner claimed, customer list uploaded. (Owner's word — Claude cannot see the console.)
- Collection days: around **Tue 22 Dec 2026** (the boss may stay on WhatsApp this year without a tested trial —
  then use WhatsApp import → Save as history).

## 7. Next steps (in order)
1. ~~Owner publishes the latest `firestore.rules` and confirms SETUP steps 2–5~~ — reported done 19 Dec.
2. ~~Owner signs in with the farm Google account → "I'm the owner" → Admin → Customers → upload the real sheet →
   check the problems list (duplicate boxes, rows with no box).~~ — reported done 19 Dec.
3. Real-device rehearsal in test mode: one phone as Check-in, the iPad as Pickup (tap **Start**; silent switch off;
   check ping + screen stays awake), a few made-up cars, Undo, Cancel.
4. Admin → Settings → **Finish testing** (type DELETE) before the real day.
5. If the real owner is someone else: Staff → let them in → Settings → Owner → Offer ownership → they Accept. Also add
   them as Owner on the Firebase project (`docs/SETUP.md` → Handing the app to a new owner).
6. After the day: download the log; check Years.

## 8. Open questions / ideas
- Should check-in block (not just warn) a second check-in for a customer already fully collected?
- Customer re-upload keeps old orders matched by spreadsheet row id (`r<row>`); if rows move, matching breaks
  (UI warns). Consider matching by box number.
- Offline at the gate: Firestore queues writes offline, but sign-in and first load need signal — check coverage.
- Admin queue reordering was not requested (FIFO); if ever added, use click-and-drag (owner preference), never arrows.
- 2027: butchery stage — weigh → box number by fridge range → allocate to customers (`docs/BUTCHERY-PLAN.md`).

## 9. Pitfalls
- Firestore location is permanent; never switch to Blaze or enable Storage (owner requires £0).
- Rules passing in CI ≠ live: publish in the console.
- iPhone/iPad sign-in needs `GOOGLE_CLIENT_ID` + the GitHub origin on the OAuth client; manifest stays
  `display: browser` (standalone breaks Google sign-in).
- Apps opened from WhatsApp's in-app browser may fail sign-in — open in Safari/Chrome.
- iPad sound only after the Start tap; Wake Lock needs iPadOS 16.4+.
- `docsOf(..., serverTimestamps: 'estimate')` is needed so just-written timestamps don't read as null.
- Firebase console menus moved in 2026 — give the owner direct URLs (as in `docs/SETUP.md`).
- Keep `CLAUDE.md` under ~150 lines and update it in the same commit as any change (owner's rule).

## 10. Starting a new Claude Code session
1. Attach/clone `LTurkeyFarmer/turkey-collection` (and `LTurkeyFarmer/farm-app-registry` if records change).
2. Read `CLAUDE.md`, then this file. `npm ci && npm run build && npm run test:unit`.
3. Make the change, update `CLAUDE.md` (and registry/`docs/HANDOVER.md` if any record changes), push to `main`,
   watch the Action, and tell the owner if `firestore.rules` changed.
