# Handover — Turkey Collection

## Records (keep in step with `LTurkeyFarmer/farm-app-registry/APPS.md`)
| Field | Value |
|---|---|
| Repo | https://github.com/LTurkeyFarmer/turkey-collection |
| Live address | https://lturkeyfarmer.github.io/turkey-collection/ (demo: add `?demo`) — once Pages is on |
| Hosting | Site: GitHub Pages (Actions). Backend: own Firebase project `turkey-collection-5f783` (number 481172829238), Spark plan, no billing |
| Sign-in | Google (Firebase Authentication); project owned by the farm's Google account |
| Sign-in client ID stored in | `src/config.js` (`firebaseConfig` + `GOOGLE_CLIENT_ID`); OAuth client "Web client (auto created by Google Service)" in the project's Google Cloud project, origin https://lturkeyfarmer.github.io |
| Scopes | openid, email, profile only |
| Expires | Nothing known |
| Data lives in | Firestore (europe-west2, London): customer list (names, addresses, box numbers), check-in log (vehicle marker, customer, times, staff display names) |

## Data model
- `settings/app`: `ownerUid`, `ownerName`, `claimedAt`, `greenMins` (3), `amberMins` (5), `testMode` (bool); handover: `pendingOwnerUid`,
  `pendingOwnerName`, `pendingAt` (offer, 7-day expiry), `previousOwnerUid`, `transferredAt`.
- `requests/{uid}`: `name`, `at` — people who signed in and want letting in.
- `staff/{uid}`: `name`, `role` ('admin' | 'checkin' | 'pickup'), `addedAt`.
- `customers/meta`: `chunks`, `count`, `spares: [{box, weight, row, assignedTo?, assignedName?}]` (assigned = reserved for a customer id), `fileName`, `uploadedAt`, `uploadedBy`, `contacted: {<customer id>: {at, by, name}}` (end-of-day-2 reminder ticks from the dashboard's Not yet collected list; admin-writable, no rule change; a re-upload clears them).
- `customers/c0…cN`: `rows: [{id: 'r<sheet row>', first, surname, address, phone, email (Phone/Tel/Mobile and Email columns), notes, boxes: ['127'], extras: ['Beef'], weightOrdered, weightBoxed}]`.
- `seasons/{year}`: `year`, `customers`, `boxesDue`, `spares`, `extras {Beef: n}`, `fileName`, `uploadedAt` (written on upload).
- `orders/{auto}`: `season` (year, int), `test` (bool), `source` ('whatsapp' for imported history, else absent), `reg`, `customerId`, `customerName`, `address`, `boxes[]`, `spareBoxes[]`, `extras[]`, `note`,
  `status` ('queued' → 'done' | 'cancelled'), `checkinAt`, `checkinBy`, `checkinName`, `doneAt`, `doneBy`,
  `doneName`, `cancelledAt`, `cancelledBy`, WhatsApp imports also `source`, `customerIds[]` (every customer in the message), `extraOwners[]` (customer id per extra), `disputes[]` ({returned, given, note, at, by, name}; admin only, on loaded orders: Loaded is final, a wrong box swapped later is recorded here — the returned box was never marked collected, so stock is already right).
- `alerts/{auto}`: `kind` ('notOnList'), `name`, `reg`, `by`, `byName`, `at`, `status` ('open' → 'done'), `doneBy`, `doneName`, `doneAt`.
- `chat/{auto}`: `text` (≤300), `uid`, `name`, `at` — team chat tab; the app shows today's only (old ones stay until an admin deletes them).

## Spreadsheet format (owner's sample, Dec 2026)
Header row: `Name | Surname | Address | Weight Ordered | Weight Boxed | Box Number | Box Number | Box Number`.
Any column whose header has "box" (not "weight boxed") is a box column. Numbers = boxes, words = extras.
`Name = Spare` rows are spare boxes. Duplicate box numbers and rows without a box are listed as problems on upload.

## WhatsApp format
iPhone export `_chat.txt` inside the zip: `[19/12/2026, 06:35:33] David: ATC 45`. Android
`19/12/2026, 14:05 - Jo: KCF 65` also parsed. First word = vehicle marker; numbers = boxes; Beef/Lamb = extras
(matched to the customer whose box is on the same line, else by a surname word, else flagged "whose?");
`CANCEL 45` removes box 45 from earlier lines. Unknown boxes and unparsed words are listed for checking.
**Fixing messages in the preview** (owner 22 Dec): each "to check" row has the text in a box → **Re-read** (corrected
text, this import only), **OK as is** (count what was found), **Not a pickup** (chatter; Undo in "marked Not a pickup").
Corrections are **remembered** (owner 22 Dec) in `seasons/wa-fixes-<year>[-test]` → `fixes: { <msgKey>: {text|skip|ok} }`,
keyed by `msgKey()` (hash of time + sender + original text), saved the moment they're made and applied to every later
upload of the export (a longer export keeps them; new messages are checked as normal). Finish testing deletes the `-test` doc.
Each fix also stores `at`, `sender`, `orig`: if the sender later **edits the message in WhatsApp** (text, so key, changes),
`matchFixes()` moves the correction onto it when exactly one message has that time + sender (ambiguous → not applied), and
the preview lists those ("Was / Now / Read as", Forget correction). In the preview they become `fixes[n]` for `pickupsFromChat()`. WhatsApp tags like `<This message was edited>` are stripped;
system lines ("created this group", "left") are dropped only when they have no digits. Extra words don't flag a message
that has box numbers; extras-only messages with a sentence ("Peter Gray on his way… beef") are flagged.
Corrections (owner 22 Dec): **Use this text** (or Enter) saves the typed text; if it reads a box/extra it is counted
straight away (no separate OK) and listed under "corrected messages" with Undo. A message starting with a number
("Box 74 …") has no vehicle marker — the number is the box.

**Opening hours** (owner 23 Dec): one doc `seasons/hours` `{ days: { 'YYYY-MM-DD': { open, close } } }` (minutes from
midnight), all years, shared by every admin (`watchHours` / `saveDayHours`; admins may write seasons, no rule change).
Not touched by Finish testing. Unset dates use 10:00–18:00 and say "usual".

**Previous years** (owner 22 Dec): an export whose latest message is from an earlier year is parsed with no customer
list and saved with that year's `season`, so it only appears on the Tracker. Boxes ordered for old years are typed in the
Tracker's "Each year" table → `seasons/{year}` `{boxesDue, manual:true}` (admins may write seasons). A message with more
than 4 box numbers is flagged — usually the list of remaining boxes taken to the shop at close of play on the last day.

Import **without a customer list** (owner 22 Dec): nothing is flagged "not on the list"; saved orders keep the box
numbers and extra words as typed (`customerIds` empty). `rematch()` in `src/parse.js` matches them against whatever list
is loaded when the dashboard is drawn, so a list uploaded (or re-uploaded) later ticks the right customers; check-in links
a WhatsApp order to a customer by box number. Until a list exists the dashboard shows boxes collected, extras, cars,
times and busiest slots only. The Log still shows the name stored at save time (blank for list-less imports).

## Screens
- Check-in: `src/checkin.js`. Boxes already collected/queued are not pre-ticked; second check-in for the same
  customer asks for confirmation. Recent check-ins with Cancel / Put back.
- Pickup: `src/pickup.js`. Top three cards + queue; colours updated every second without re-rendering (taps never
  lost); `Start` overlay unlocks audio + Wake Lock; local "Just loaded" list with Undo.
- Admin: `src/admin.js` + `src/dashboard.js`.

## Spare turkeys (19 Dec 2026)
- Admin → dashboard → Spare turkeys tile "See list" (or "Spare turkeys" in the Extras box): box, weight, status
  (available / reserved / at pickup / gone), CSV.
- **Assign** reserves a spare for a customer on the list or a **new customer** (first + surname), optional **Needs
  paying**. Stored on `customers/meta.spares` (`assignedTo` id|null, `assignedName/First/Surname`, `needsPaying`);
  admins may write customers, so no rule change. **Unassign** undoes it. Only admin assigns; check-in refuses a spare
  number typed into "Add a box or extra".
- Then it's just an order: `withReservedSpares()` (parse.js) makes the spare an ordinary box on the customer and adds
  new customers to check-in search. Pickup shows a normal box, no "spare", no name. Check-in shows "Needs paying —
  send them to the shop" and asks "Have they paid?" on Send. Stats count spare numbers on orders as spares.
- Re-uploading the customer list replaces `meta.spares`, so it wipes reservations: upload first, then assign.

## Test mode wipe (19 Dec 2026)
`finishTesting({ customers, finish })` in both data layers: deletes orders with `test == true`, `chat` and `alerts` with
`at >= today 00:00`, and if `customers` the whole `customers` collection + `seasons/<this year>`; `finish` turns test
mode off. Uses existing admin delete rights — no rule change. The customer list has no test flag, so the checkbox
decides; uploading the real list afterwards is the owner's job (warned in the confirm).

## Years (moved from CLAUDE.md, 21 Dec)
every order carries `season` (year). Pickup days = distinct check-in dates within a year, in order (Day 1,
Day 2…), because the dates move each year; each day is labelled with its weekday and Weekday/Weekend, and a
"Weekday vs weekend" profile (share of the day's cars per 15 min, averaged per day type) tests the owner's idea that
weekday pickups bunch after work while weekend ones spread out. `seasons/{year}` keeps boxes due / customers.

