# CLAUDE.md — Turkey Collection (LTurkeyFarmer/turkey-collection)

Handover for the next session; a new session should need nothing else. Full handoff: `docs/CODE-HANDOFF.md`.
Detail: `docs/HANDOVER.md` (records, data model, spec), `docs/SETUP.md` (owner's one-off Firebase/GitHub setup), `docs/BUTCHERY-PLAN.md` (2027 idea).

## What it is
Collection-day app for Lydiard Turkeys' Christmas turkey pickup (~600 boxes, mostly 1 per customer). Replaces the
WhatsApp group between the gate and the pickup team:
**Check-in** (phone at the gate), minimal taps: type vehicle marker (free text: reg letters, Bike, Walk…; no placeholder text, owner's choice) → Enter →
surname or first name (customers whose whole order has already been through — collected or at pickup — are hidden
from search, owner 19 Dec; names only; address is a backup search used only when no name matches; box numbers not
searched; address shown under results only when several share a name or it was found by address) → Enter picks a single match → all boxes + extras (Beef, Lamb…)
on the order go (no untick: the gate never removes items, owner 19 Dec; boxes already collected/at pickup are left
out automatically and marked in the order check) (several boxes + extras per customer: one item per
"Box Number" column, or several in one cell split on `,` `&` `/`) → Enter / **Send to pickup**. Extra box / note tucked behind "Add a box or extra…" — **the gate can't add
spares** (typing a spare number is refused: "ask admin to assign it"); only admin assigns spares (owner, 19 Dec).
**Clear** (top right of the Vehicle card, away from Send) wipes vehicle, search and picked customer — for customers
who park up and go to the shop before joining the queue.
Picked customer shows an **order check**: box(es) + extras, turkey weight ordered / boxed (with "x kg under/over";
weights are per spreadsheet row = per customer, not per box) and the boss's notes from the sheet's Notes / Note /
Comments column. Owner's sheet has no Notes, Phone or Email column yet (19 Dec) — add them (headers: Phone / Mobile /
Tel / Contact Number; Email / E-mail; a number typed without spaces loses its 0 in Excel — restored) and re-upload BEFORE assigning spares.
"Recent check-ins" lists only cars still waiting (and cancelled ones, to put back) — loaded cars drop off.
**Pickup** (iPad, landscape): perspective queue — front car biggest ("NOW"), each next place smaller and narrower
(scale 0.78ⁿ, **3 shown**, off-centre to the right, `--s`/`--w` CSS vars, all sizes in em), full queue as small cards
down the right (box/extra chips). Cards are filled with a light shade of their wait colour (`--green-bg` etc.). Pings on a new car. **Staggered reveal** (owner 21 Dec, `reveal()` in pickup.js): a card/queue row fades up the first time it
appears (open, new car, car moving into the top 3); seen ones never re-animate; off for reduce-motion. Border = wait time: blue idle, green < 3 min, amber 3–5, red 5+ (admin-settable). **Loaded ✓** logs it
and the queue moves up; **Undo** bar (bottom-left, clear of the Loaded buttons) for 12 s only — a wrong tap.
**Admin** (Google sign-in; owner = first to claim; laptop: up to 1400px wide (owner: "be sensible"; spares list ≤720px) + **Zoom** 70–125% in the top bar,
CSS `zoom`, per device `turkey-admin-zoom`; ≥1000px the dashboard is one 8-column grid: donuts 3 tiles wide, Extras and spares 2,
big donut + legend sized to the card; named container `dash` — an unnamed one breaks when `.donutcard` is also a container): live dashboard (boxes due / collected / at pickup / remaining,
spares, extras, customers done/part/none, cars per N min (any 1–240, typed or 5/10/15/30/60, per device `turkey-admin-slot`, bars from midnight; one chart per day, newest day on top,
within that DATE's shop opening hours (shared, `seasons/hours.days['YYYY-MM-DD'] = {open, close}` minutes; owner 23 Dec: different each day of
each year; unset → usual 10:00–18:00; edited on each dashboard day chart, the Tracker's Each day rows or its Shop opening hours card for any date), widened only if a car came outside them; redrawn to the card's width; 300px tall, grid every whole step;
Bars/Line squash toggle per device `turkey-admin-charttype`; slots are periods: hover + Busiest say "10:00–10:15", axis times sit on the bar boundaries with a tick (owner 22 Dec); "ResizeObserver loop" notices are not toasted), busiest times, waits, **Not yet collected** list (phone/email from the sheet as tap-to-call/mail links,
**Mark contacted** ticks with time + who, Hide contacted, CSV — for the end-of-day-2 reminder round); donuts for
boxes stock/at pickup/collected and customers not yet/part/all, bars for extras + spares, "Longest wait now" tile
ticking each second with the pickup border colours; **Spare turkeys** tile → "See list" opens box / weight / status
(available, reserved, at pickup, gone) + CSV. **Assign** reserves a spare for a listed or new customer (+ optional
Needs paying); then it's an ordinary box on their order — details in `docs/HANDOVER.md` → Spare turkeys), Log
(fix any car; tap a row → each box with weight boxed/ordered from the list, who checked in/loaded and when, for
disputes; CSV has the same; Cancel (only on cars still waiting) and confirm lists Identifier, Customer, Boxes, Extras (`orderSummary` in ui.js); **Loaded is final** (owner 19 Dec: no Back to
queue in admin; pickup Undo only within 12 s for a wrong tap) — a later dispute (usually the wrong box picked up) is
recorded on the loaded order: **Record a dispute** → box brought back (back in stock), box given, note → `disputes[]`;
records need no other change; "loaded" name = whoever is signed in on the one pickup iPad, NOT who loaded the car), Customers (upload .xlsx/.csv), **Tracker** (tab id `years`; owner 22 Dec: per-year summary with boxes ordered typed in for past years
(`seasons/{year}.manual`), year-on-year line = running share of boxes ORDERED (`seasons/{year}.boxesDue`; none → of collected, said in legend), stopping at the
year's last box with an end label "2026 25%" so this year compares with earlier years at the same time (owner 22 Dec), "Add a previous year" → WhatsApp import,
Each day shows Shop open + cars per open hour, then one 240px chart per Day N with the years' bars side by side per 30 min, `groupChart()`),
WhatsApp import (fallback, can be saved as history), Staff (let in + role), Settings (timings, test mode, owner).
**Not on the list** → check-in can't fix it: name + vehicle → **Alert admin** (`alerts/{id}`); admins get a big red
banner on every screen with a ping (`src/alerts.js`) until "Dealt with"; check-in sees "Waiting for admin / Dealt with".
Check-in can no longer send a typed name to pickup. App text says "check-in", never "the gate" (owner).
**Team chat** (`src/chat.js`): tab on the left edge of every screen (mid-height; 68% down on phones); tap → type → Send → it closes; flashes with a
count on other devices (unseen = newer than this device's `turkey-chat-seen`). Today's messages only, `chat/{id}`
{text ≤300, uid, name, at}; staff post as themselves, admins delete. For "who wants a cuppa", never for cars.
**WhatsApp fallback**: if the boss doesn't use the app on the day, the group chat export (.zip "Without media")
uploaded in Admin → WhatsApp import previews the stats ("to check" rows: edit + Re-read / OK as is / Not a pickup — remembered for later uploads in `seasons/wa-fixes-<year>`, and follow a message edited in WhatsApp (same time + sender, `matchFixes()`); a message with no box/extra is chat — never saved, counted
or charted, and already-saved ones are ignored: `hasItems()`); **Save — count as collected** stores one done order per message
(`source: 'whatsapp'`, `customerIds[]`, `extraOwners[]`, `test` = current mode — rules require it; published by owner
22 Dec, owner's word) so boxes/extras come off live totals, customers are ticked and hidden from check-in search;
**works without a customer list** (owner 22 Dec): saved box numbers/extra words are matched to
whatever list is loaded later at read time (`rematch()` in parse.js; check-in links by box number); dashboard always opens (no list → boxes/cars only, with a note that a WhatsApp preview needs Save to count; with this year's boxes ordered
typed on the Tracker (`watchSeason`) it also shows Boxes due / Remaining + the Boxes pie — Customers pie still needs the list, owner 23 Dec);
a chat from an earlier year is counted by box number only (never matched to this year's list) and only shows on the Tracker;
messages with >4 box numbers are flagged (shop list at close of play, owner 22 Dec);
re-saving the same year (same mode) replaces the earlier import; Finish testing deletes a test-mode import.
**Test mode** (on at first claim): every order carries `test` = current mode; live views show only the current mode's
orders. Settings → **Wipe test data** (stay in test mode) / **Finish testing** (wipe + off), type DELETE: deletes
`test == true` orders, today's chat + alerts, and (ticked by default) the customer list + this year's `seasons` doc —
real check-ins and other years kept. **Turn test mode on** needs typing TEST and warns never during a live day; if real
check-ins exist today it says STOP (owner 19 Dec). Turn on again each year to rehearse.
**Years**: every order carries `season`; Day 1/Day 2… = distinct check-in dates per year; weekday-vs-weekend profile
(owner's idea: weekday pickups bunch after work). Detail in `docs/HANDOVER.md` → Years.
## Stack (copied from Farm Jobs, `LTurkeyFarmer/todolist`)
- Static site, vanilla JS modules bundled with esbuild (`build.mjs`, code-split) → `dist/` → **GitHub Pages**:
  https://lturkeyfarmer.github.io/turkey-collection/ (`.github/workflows/deploy.yml`).
- **Own Firebase project** (NOT Farm Jobs' — rules are per project and would overwrite each other). Free Spark
  plan, Google sign-in + Firestore only. Project **`turkey-collection-5f783`** (number 481172829238).
- `src/parse.js` pure logic (spreadsheet → customers, WhatsApp → pickups, stats) — unit tested in Node.
- `src/data.js` switches between `data-fire.js` (Firestore) and `data-demo.js` (`?demo`: localStorage, tabs synced
  by storage events, made-up customers). Views: `checkin.js`, `pickup.js`, `admin.js`, `dashboard.js`.
- Roles: `settings/app.ownerUid` (first claim; handed over by owner offer → named staff member accepts within 7
  days: `pendingOwnerUid/Name/At`, `previousOwnerUid`, `transferredAt`) + `staff/{uid}.role` = admin | checkin | pickup; hash routes
  `#admin` `#checkin` `#pickup` (admins can open all three).
- Security is all in `firestore.rules` (pickup may only mark done/undo; check-in may only create/cancel orders;
  customer data readable by staff only).
- Branding: Lydiard Turkeys slate blue `#4A6580` (logo/icons copied from Farm Jobs). Status colours only for waits.
- **Look** (19 Dec, unslop by Damir Sokolovsky, CC BY 4.0, credit in `style.css`): slate the one accent, hairlines,
  `--r-*` radii, line icons via `icon()` (no emoji), kraft box-label tags for box numbers; pickup keeps heavy weights
  on purpose; test-mode stripes on purpose.

## Run / test / deploy
- `npm ci` · `npm run build` → `dist/` · `npm run test:unit` (parser/stats + data-layer check, 12 tests).
- `npm run test:rules` — rules against the Firestore emulator (Java). Can't run in Claude's cloud workspace (emulator
  download blocked) — runs in GitHub Actions on every push (rule tests incl. chat + alerts run in CI).
- `node tests/demo-e2e.mjs <outdir> [chrome path]` — builds nothing; serves `dist/`, clicks the full flow in demo mode
  (2 tabs: phone + iPad + admin, sample xlsx upload, sample WhatsApp zip) and saves screenshots. In Claude's
  workspace use `/usr/bin/google-chrome` (Playwright's own download is blocked). 18 checks pass (19 Dec 2026),
  incl. test mode finish and Years. Demo seeds two made-up past years of history.
- Deploy: push to `main` → Action runs unit + rule tests, builds, publishes Pages. Version hash + `version.json`
  self-reload (5 min / on open) — every open screen reloads after a deploy, so avoid deploying during a live day; the reload
  restores the scroll position (`restoreScroll()` in app.js, owner 22 Dec: admin kept jumping to the top).
- Rules are NOT deployed by CI: after changing `firestore.rules`, the owner pastes it into Firebase console →
  Firestore → Rules → Publish. Say so explicitly whenever rules change.

## Current state (22 Dec 2026 — collection day)
- v1 live; setup, owner claim and rules done (owner's word; Claude can't see the console). Setup detail: docs/SETUP.md.
- 22 Dec: only WhatsApp data in use today, so deploys during the day are fine (owner).
- 22 Dec: owner turned test mode OFF and saved the real 2026 WhatsApp export (74 messages) as real data (owner's word).
  Customer list for 2026 not yet uploaded — when it is, the import rematches by box number automatically.
- Boss may not adopt it this year → WhatsApp import (works with or without the list) is the fallback.
- Registered in `LTurkeyFarmer/farm-app-registry` (`APPS.md`).

## Decisions and why
- Firebase + GitHub Pages like Farm Jobs (owner's choice): £0, Spark plan, staff sign in with Google. Own project (rules are per project).
- Customers stored as `customers/meta` + `customers/c0..cN` chunks of 250 (few reads; 1 MB doc limit), not one doc
  per customer. Orders are one doc per car; stats computed in the browser.
- Pickup listens to `status == 'queued'` only (small, no composite index); admin/check-in listen to this year's
  orders (`season == year`, ~600 docs, well inside 50k reads/day).
- Box numbers are matched as text (`boxKey`): numbers are boxes, words in a box column are extras ("Beef").
  "Spare" rows = spare boxes, counted separately (owner: box numbers unique; spares shown separately).
- Pickup shows the name **only when the car has extras** (Beef, Lamb…), as `SURNAME, First` (not for spares, owner); no addresses on pickup
  (owner, 19 Dec). Check-in stores `customerName` as `Surname, First` from 19 Dec (older orders, manual names and
  WhatsApp imports keep `First Surname`; pickup shows names without a comma as typed). Extras in purple. Notes show
  on all 3 cards — check-in uses the note when an extra is under a different name to the order.
- Queue is strictly first-in order; any of the top three can be marked loaded. No reordering (so no drag UI needed).
- Ownership handover by in-app offer + accept (owner's request: he tests/admins, then hands to the real owner,
  repeatable). Chosen over a code/link/email: nothing secret to leak or forward; identity = Google sign-in.
  Recovery if the owner is lost: edit `settings/app.ownerUid` in the Firebase console (docs/SETUP.md).
- Test mode is a reversible switch (unlike Farm Jobs' one-way one) because the owner rehearses every year; finishing
  only ever deletes `test == true` orders, so real data and history are safe. (Replaced "Clear all check-ins".)
- Day 1/Day 2 derived from dates (nothing to set on the day). Live listeners read this year only; Years reads all real orders once.
- Manifest `display: browser` (Google sign-in unreliable in iOS standalone).

## Open items
- Latest rules (incl. WhatsApp import test tag) published by owner 22 Dec (owner's word). Chat + alerts rules 19 Dec; live app + chat confirmed working after `c7be05a`.
  FIXED 19 Dec: people not yet let in hung on "Loading…" (`shownRole` started null) — owner to confirm.
- Check-in, 2nd visit by the same customer row: extras are not re-sent (`pick()` in `checkin.js`) — correct per owner
  (19 Dec: a customer takes the full order in one car; a return is a separate order, or rarely a missed item → "Add a
  spare / extra"). Order check still shows the extra unmarked; a small "already sent" label would avoid confusion.
- Before the day (owner's plan 19 Dec): rehearse on the LIVE app in test mode with the made-up 600-box sample sheet
  (not in the repo) → **Finish testing** (customer list ticked) → upload the REAL list (with Phone/Email/Notes) → then assign spares. Not confirmed. Check iPad ping
  (Start tap, silent switch off) and Wake Lock (iPadOS 16.4+).
- Confirm with owner: should check-in block a second check-in for a fully collected customer (now: warns only)?
- Re-upload of the customer list keeps check-in orders matched by row id (`r<row>`): if rows move, matching breaks —
  warned in the UI. WhatsApp imports already rematch by box number (`rematch()`); extend that to app orders?
- 2027: butchery stage (docs/BUTCHERY-PLAN.md).

## Pitfalls
- Never put the customer spreadsheet (names/addresses) in the repo — it's uploaded into Firestore only.
- Firestore location is permanent (europe-west2). Don't enable Blaze/Storage (owner requires £0).
- `firestore.rules` change ≠ live until published in the console.
- `src/config.js` values are public — fine to commit. Never commit secrets or email addresses (here or registry).
- Motion (owner 21 Dec): `pop()` badge pop on chat badge / Staff dot / admin alert badges; `odometer(key, value)` rolls
  dashboard tile + legend numbers when they change, then settles to plain text after 1 s (tests read textContent). Both off for reduce-motion.
- `h()` in `src/ui.js` sets text only (never innerHTML) — keep it that way: customer data is untrusted.
- Startup Firestore reads must never fail silently: `loadFailed()` in `src/app.js` shows the error code + Try again
  / Sign out; a 20 s watchdog (`step` names where it stuck) catches reads that never answer. Added 19 Dec.
- Check-in inputs (vehicle, name search, add box) have autocorrect/autocomplete/spellcheck off via `noAssist()` as
  attributes (owner, 19 Dec). Never pass `autocorrect` through `h()` props: Safari's property is boolean, 'off' = on.
  iOS may still show the predictive bar on some keyboards; it only inserts if tapped.
- Global `button` has `min-height:44px` (finger size): small controls (the Bars/Line `button.squash`) must set `min-height:0`.
- `.pickup`, `.done`, `.idle` are screen/state classes — never reuse them on small elements (a `.sw.pickup` swatch
  went `position:fixed`). Dashboard chart colours: `--c-stock/--c-pickup/--c-done` (validated for colour blindness),
  separate from the wait colours. `h()` treats a first child of 0 as content (`props != null`; it used to vanish). `h()` has no `#id`
  syntax — pass `{ id }` (`'div.overlay#offer'` made a class, so offers stacked; fixed 19 Dec).
- **Demo tests can't see the real data layer**: a function missing from `data-fire.js` broke the live app on 19 Dec
  (chat). A unit test now checks every `pass()` name exists in both `data-fire.js` and `data-demo.js`. Chat is wrapped
  so a chat failure never stops a screen opening.
- Demo mode state is per browser (localStorage key `turkey-collection-demo`); "Reset demo data" in Settings.
