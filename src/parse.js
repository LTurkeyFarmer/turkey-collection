// Pure functions (no Firebase, no DOM) so they can be unit tested in Node.
// 1. Customer spreadsheet rows -> customers.  2. WhatsApp export text -> pickups.  3. Pickups -> dashboard stats.

const norm = (v) => String(v ?? '').trim();
const lc = (v) => norm(v).toLowerCase();
// Box ids are compared as text: "127", "Beef". Numbers like 127.0 from Excel become "127".
export const boxKey = (v) => {
  const s = norm(v);
  return /^\d+(\.0+)?$/.test(s) ? String(parseInt(s, 10)) : s.toLowerCase();
};
export const isNumberBox = (v) => /^\d+$/.test(boxKey(v));
// "Beef" -> "Beef" (nice casing for screens)
export const niceExtra = (v) => { const s = norm(v); return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s; };

/**
 * rows: array of arrays (first non-empty row with "Name"/"Surname" is the header).
 * Columns whose header contains "box" hold box numbers (numbers) or extras ("Beef", "Lamb").
 * A row whose Name is "Spare" is a spare box. Returns { customers, spares, problems }.
 */
// Excel stores 07700 900123 typed as a number as 7700900123 (leading 0 lost): put it back for UK numbers.
const ukPhone = (p) => (/^[1-9]\d{9}$/.test(p) ? '0' + p : /^44\d{10}$/.test(p) ? '+' + p : p);
export function parseCustomerRows(rows) {
  const problems = [];
  const hi = rows.findIndex((r) => r && r.some((c) => /^(name|first ?name|surname)$/i.test(norm(c))));
  if (hi < 0) throw new Error('Could not find a header row with "Name" / "Surname" in it.');
  const head = rows[hi].map(lc);
  const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
  const cFirst = col('name', 'first name', 'firstname', 'forename');
  const cSur = col('surname', 'last name', 'lastname');
  const cAddr = col('address');
  const cWO = col('weight ordered');
  const cWB = col('weight boxed');
  const cPhone = col('phone', 'tel', 'mobile', 'contact number');
  const cEmail = col('email', 'e-mail', 'e mail');
  const cNotes = col('notes', 'note', 'comments');
  const boxCols = head.map((h, i) => (/\bbox\b|box ?(no|num)/.test(h) && !h.includes('weight') ? i : -1)).filter((i) => i >= 0);
  if (!boxCols.length) throw new Error('No "Box Number" column found.');
  const customers = [], spares = [], seen = new Map();
  rows.slice(hi + 1).forEach((r, k) => {
    if (!r || r.every((c) => norm(c) === '')) return;
    const rowNo = hi + k + 2; // spreadsheet row number, 1-based
    const first = norm(r[cFirst]), surname = cSur >= 0 ? norm(r[cSur]) : '';
    // A cell may hold several items ("35, 36" or "12 & Beef"): split on commas, & and /.
    const items = boxCols.flatMap((i) => String(r[i] ?? '').split(/[,&/]+/)).filter((v) => norm(v) !== '');
    const boxes = items.filter(isNumberBox).map(boxKey);
    const extras = items.filter((v) => !isNumberBox(v)).map(niceExtra);
    const w = (c) => (c >= 0 && r[c] !== '' && r[c] != null && !isNaN(+r[c]) ? +r[c] : null);
    for (const b of boxes) {
      if (seen.has(b)) problems.push(`Box ${b} is on row ${seen.get(b)} and row ${rowNo}.`);
      else seen.set(b, rowNo);
    }
    if (/^spare$/i.test(first)) {
      for (const b of boxes) spares.push({ box: b, weight: w(cWB), row: rowNo });
      if (!boxes.length) problems.push(`Row ${rowNo}: "Spare" with no box number.`);
      return;
    }
    if (!first && !surname) { problems.push(`Row ${rowNo}: no name, skipped.`); return; }
    if (!boxes.length && !extras.length) problems.push(`Row ${rowNo} (${first} ${surname}): no box number.`);
    customers.push({
      id: 'r' + rowNo, first, surname, address: cAddr >= 0 ? norm(r[cAddr]) : '',
      phone: cPhone >= 0 ? ukPhone(norm(r[cPhone])) : '', email: cEmail >= 0 ? norm(r[cEmail]) : '', notes: cNotes >= 0 ? norm(r[cNotes]) : '',
      boxes, extras, weightOrdered: w(cWO), weightBoxed: w(cWB),
    });
  });
  return { customers, spares, problems };
}

/* ---- Spare turkeys reserved by an admin ---- */
// Returns a map function for meta.spares that (un)assigns spare BOX. a = null (unassign) | { customer } (on the list)
// | { first, surname } (new customer); a.needsPaying = pay at the shop before pickup.
export const spareAssigner = (BOX, a) => (spare) => {
    // a = null (unassign) | { customer } (on the list) | { first, surname } (new customer); a.needsPaying (pay at shop first)
    if (spare.box !== BOX) return spare;
    const { assignedTo, assignedName, assignedFirst, assignedSurname, needsPaying, ...rest } = spare;
    if (!a) return rest;
    const c = a.customer;
    return { ...rest, assignedTo: c ? c.id : null, assignedFirst: c ? c.first || '' : a.first, assignedSurname: c ? c.surname || '' : a.surname,
      assignedName: [c ? c.surname : a.surname, c ? c.first : a.first].filter(Boolean).join(', '), needsPaying: !!a.needsPaying };
  };

/** Check-in's customer list: the sheet's customers plus one entry per spare reserved for a NEW customer, so check-in
 * finds them by name like anyone else. Reserved spares become ordinary boxes on that customer (no "spare" label). */
export function withReservedSpares(customers, spares) {
  const forId = new Map();
  for (const s of spares) if (s.assignedName && s.assignedTo) (forId.get(s.assignedTo) || forId.set(s.assignedTo, []).get(s.assignedTo)).push(s);
  const out = customers.map((c) => (forId.has(c.id) ? { ...c, boxes: [...c.boxes, ...forId.get(c.id).map((s) => s.box)], reserved: forId.get(c.id) } : c));
  for (const s of spares) if (s.assignedName && !s.assignedTo) {
    out.push({ id: 'spare-' + s.box, first: s.assignedFirst || '', surname: s.assignedSurname || '', address: '', phone: '', notes: '',
      boxes: [s.box], extras: [], weightOrdered: null, weightBoxed: s.weight ?? null, reserved: [s], newCustomer: true });
  }
  return out;
}

export const fullName = (c) => [c.first, c.surname].filter(Boolean).join(' ');

/** Search for check-in: names first (surname, first name; surname-starts-with ranks first). Only if no name matches,
 * falls back to the address (owner, 19 Dec). Box numbers are not searched. Results carry `byAddress` when found that way. */
export function searchCustomers(customers, q) {
  const s = lc(q);
  if (!s) return [];
  const words = s.split(/\s+/);
  const scored = [];
  for (const c of customers) {
    const hay = lc(`${c.first} ${c.surname}`);
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 3;
    if (lc(c.surname).startsWith(words[0])) score = 0;
    else if (lc(c.first).startsWith(words[0])) score = 1;
    scored.push([score, c]);
  }
  if (!scored.length) { // backup: address
    for (const c of customers) if (c.address && words.every((w) => lc(c.address).includes(w))) scored.push([2, c]);
    return scored.slice(0, 30).map((x) => ({ ...x[1], byAddress: true }));
  }
  return scored.sort((a, b) => a[0] - b[0] || lc(a[1].surname).localeCompare(lc(b[1].surname)) || lc(a[1].first).localeCompare(lc(b[1].first)))
    .slice(0, 30).map((x) => x[1]);
}

/* ------------------------------------------------------------------ WhatsApp export */

// iPhone: [19/12/2026, 06:35:33] David: ATC 45      Android: 19/12/2026, 06:35 - David: ATC 45
const IOS = /^\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?\] ([^:]+): ([\s\S]*)$/i;
const AND = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?\s+-\s+([^:]+): ([\s\S]*)$/i;
const SYSTEM = /(created group|created (the|this) group|end-to-end encrypted|added|left|joined using|changed the|message was deleted|<Media omitted>|image omitted|deleted this message)/i;
// WhatsApp's own tags inside a message (owner's export, 22 Dec): removed before reading.
const TAGS = /<\s*this message was edited\s*>|<\s*media omitted\s*>/gi;

/** Text of _chat.txt -> [{at: Date, sender, text}]; continuation lines are joined to the previous message. */
export function parseWhatsApp(txt) {
  const out = [];
  for (const raw of txt.replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/[\u200e\u200f\u202a-\u202e]/g, '');
    const m = line.match(IOS) || line.match(AND);
    if (m) {
      let [, d, mo, y, hh, mm, ss, ap, sender, text] = m;
      y = +y < 100 ? 2000 + +y : +y; hh = +hh;
      if (ap) { const pm = /p/i.test(ap); if (pm && hh < 12) hh += 12; if (!pm && hh === 12) hh = 0; }
      out.push({ at: new Date(y, +mo - 1, +d, hh, +mm, +(ss || 0)), sender: sender.trim(), text: text.replace(TAGS, '').trim() });
    } else if (out.length && line.trim()) {
      out[out.length - 1].text = (out[out.length - 1].text + '\n' + line.replace(TAGS, '').trim()).trim();
    }
  }
  return out.filter((m) => m.text && !(SYSTEM.test(m.text) && !/\d/.test(m.text)));
}

/**
 * One chat message -> pickup. First word = vehicle marker (last 3 of reg, "Bike", "Walk"...).
 * Then numbers = boxes; words = extras (Beef/Lamb) or a name (to say whose beef). "CANCEL 45" cancels box 45.
 * index = buildIndex(customers, spares). Returns {at, reg, boxes, extras, customerIds, issues[], cancel, text}.
 */
export function buildIndex(customers, spares = []) {
  const box = new Map(), extraOwners = new Map(), names = new Map();
  for (const c of customers) {
    for (const b of c.boxes) box.set(b, { customer: c });
    for (const e of c.extras) { const k = lc(e); if (!extraOwners.has(k)) extraOwners.set(k, []); extraOwners.get(k).push(c); }
    for (const n of [c.surname, c.first]) if (n) { const k = lc(n); if (!names.has(k)) names.set(k, []); names.get(k).push(c); }
  }
  for (const s of spares) box.set(s.box, { spare: s });
  return { box, extraOwners, names };
}

export function messageToPickup(msg, index) {
  const tokens = msg.text.replace(/[,&+/]/g, ' ').replace(/\b(box(es)?|and|no\.?)\b/gi, ' ').split(/\s+/).filter(Boolean);
  const res = { at: msg.at, sender: msg.sender, text: msg.text, reg: '', boxes: [], spareBoxes: [], extras: [], customerIds: [], issues: [], words: [], cancel: false };
  if (!tokens.length) { res.issues.push('Empty message'); return res; }
  if (/^cancel$/i.test(tokens[0])) { res.cancel = true; tokens.shift(); }
  else if (!isNumberBox(tokens[0])) res.reg = tokens.shift().toUpperCase(); // "Box 74 …" → no vehicle, box 74 (owner 22 Dec)
  const ids = new Set(), extraWords = [], nameWords = [];
  for (const t of tokens) {
    if (isNumberBox(t)) {
      const k = boxKey(t), hit = index.box.get(k);
      if (!hit) { if (index.box.size) res.issues.push(`Box ${k} is not on the customer list`); res.boxes.push(k); }
      else if (hit.spare) res.spareBoxes.push(k);
      else { res.boxes.push(k); ids.add(hit.customer.id); }
    } else if (index.extraOwners.has(lc(t))) extraWords.push(niceExtra(t));
    else if (index.names.has(lc(t))) nameWords.push(lc(t));
    else if (/^(beef|lamb|pork|ham|gammon|chicken|duck|goose)$/i.test(t)) extraWords.push(niceExtra(t));
    else res.words.push(t);
  }
  for (const e of extraWords) {
    let owners = index.extraOwners.get(lc(e)) || [];
    if (ids.size) owners = owners.filter((c) => ids.has(c.id));
    if (owners.length > 1 && nameWords.length) owners = owners.filter((c) => nameWords.some((n) => lc(c.surname) === n || lc(c.first) === n));
    if (owners.length === 1) { ids.add(owners[0].id); res.extras.push({ item: e, customerId: owners[0].id }); }
    else { res.extras.push({ item: e, customerId: null }); if (index.box.size) res.issues.push(owners.length ? `${e}: ${owners.length} customers have ${e} — whose?` : `${e}: no customer has ${e} on the list`); }
  }
  res.customerIds = [...ids];
  if (!res.cancel && !res.boxes.length && !res.spareBoxes.length && !res.extras.length) res.issues.push('No box numbers — fix the text, or mark it Not a pickup');
  // A long list of boxes in one message is usually what's left, taken down to the shop at close of play on the last day
  // (owner 22 Dec) — not one car. Flag it so admin decides (Not a pickup, or OK as is).
  const nBoxes = res.boxes.length + res.spareBoxes.length;
  if (!res.cancel && nBoxes > 4) res.issues.push(`${nBoxes} box numbers in one message — a list taken to the shop at close of play, not a car?`);
  // Extras with no box and a sentence round them ("Peter Gray on his way… beef") may be news, not a pickup.
  if (!res.cancel && !res.boxes.length && !res.spareBoxes.length && res.extras.length && res.words.length > 2) res.issues.push('Extras only, no box number — a pickup, or just news?');
  // Other words ("please bring down to shop", names without a list) don't stop a message with boxes counting.
  if (res.words.length && res.issues.length) res.issues.push(`Didn't understand: ${res.words.join(' ')}`);
  return res;
}

/**
 * WhatsApp imports can be saved before the customer list exists (owner, 22 Dec). Their box numbers and extra words are
 * stored as typed; this matches them to whatever list is loaded NOW, so a list uploaded later (or re-uploaded with rows
 * moved) still ticks the right customers. Other pickups pass through unchanged.
 */
export function rematch(pickups, customers, spares = []) {
  if (!customers.length) return pickups;
  const index = buildIndex(customers, spares);
  return pickups.map((p) => {
    if (p.source !== 'whatsapp') return p;
    const ids = new Set(); // computeStats sorts spare numbers out of boxes itself
    for (const b of p.boxes || []) { const hit = index.box.get(b); if (hit?.customer) ids.add(hit.customer.id); }
    for (const c of customers) if (c.boxes.some((b) => (p.spareBoxes || []).includes(b))) ids.add(c.id); // reserved spares
    const extras = (p.extras || []).map((e) => {
      let owners = index.extraOwners.get(lc(e.item)) || [];
      if (ids.size) owners = owners.filter((c) => ids.has(c.id));
      const id = owners.length === 1 ? owners[0].id : null;
      if (id) ids.add(id);
      return { item: e.item, customerId: id };
    });
    return { ...p, extras, customerIds: [...ids] };
  });
}

/** Stable id for a chat message, so admin's corrections survive re-uploading the export (owner 22 Dec): its time,
 * sender and original text, hashed (FNV-1a) to a short safe key. */
export function msgKey(m) {
  const s = `${+m.at}|${m.sender || ''}|${m.text || ''}`;
  let h1 = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h1 ^= s.charCodeAt(i); h1 = Math.imul(h1, 0x01000193); }
  return 'm' + (h1 >>> 0).toString(36) + s.length.toString(36);
}

/**
 * Saved corrections -> message numbers in this export. Exact match on msgKey first. If the sender edited the message in
 * WhatsApp since (owner 22 Dec: don't make me fix it twice), its text — and so its key — changed: the correction still
 * follows it when exactly one message in the export has the same time and sender. Returns { fixes: {n: fix}, moved: {n: oldText} }.
 */
export function matchFixes(msgs, saved) {
  const fixes = {}, moved = {}, used = new Set();
  const keys = msgs.map(msgKey);
  keys.forEach((k, n) => { if (saved[k]) { fixes[n] = saved[k]; used.add(k); } });
  const byWho = new Map();
  msgs.forEach((m, n) => { const w = `${+m.at}|${m.sender || ''}`; byWho.set(w, [...(byWho.get(w) || []), n]); });
  for (const [k, f] of Object.entries(saved)) {
    if (used.has(k) || f.at == null) continue;
    const ns = byWho.get(`${f.at}|${f.sender || ''}`) || [];
    if (ns.length === 1 && fixes[ns[0]] == null) { fixes[ns[0]] = f; moved[ns[0]] = f.orig || ''; }
  }
  return { fixes, moved };
}

/** A WhatsApp message with no box, spare or extra ("All done", "created this group") is chat, not a car (owner 22 Dec):
 * never counted, saved or charted. */
export const hasItems = (p) => !!((p.boxes || []).length || (p.spareBoxes || []).length || (p.extras || []).length);

/** Whole chat -> pickups, with CANCEL lines removing earlier boxes.
 * fixes (admin's corrections in the preview, owner 22 Dec): { [message no.]: { text } (re-read as typed) | { skip } (not a
 * pickup) | { ok } (count as read, problems accepted) }. Each pickup carries its message number `n`. */
export function pickupsFromChat(txt, customers, spares, fixes = {}) {
  const index = buildIndex(customers, spares);
  const list = [];
  for (const [n, m0] of parseWhatsApp(txt).entries()) {
    const fx = fixes[n] || {};
    if (fx.skip) continue;
    const m = fx.text != null ? { ...m0, text: fx.text } : m0;
    const p = messageToPickup(m, index);
    p.n = n; p.original = m0.text; p.edited = fx.text != null && fx.text !== m0.text;
    // A corrected text that reads box numbers/extras is accepted as it is (owner 22 Dec: "no way to accept the changes").
    if (fx.ok || (p.edited && hasItems(p))) p.issues = [];
    if (p.cancel) {
      const gone = new Set([...p.boxes, ...p.spareBoxes]);
      for (const q of list) { q.boxes = q.boxes.filter((b) => !gone.has(b)); q.spareBoxes = q.spareBoxes.filter((b) => !gone.has(b)); }
      continue;
    }
    list.push(p);
  }
  return list;
}

/* ------------------------------------------------------------------ Stats */

/**
 * pickups: [{at: Date, doneAt?: Date|null, boxes:[], spareBoxes:[], extras:[{item, customerId}], customerIds:[], status}]
 * status: 'queued' (sent, not yet loaded) | 'done' | undefined (WhatsApp = treated as done).
 */
export function computeStats(customers, spares, pickups, now = new Date(), slotMins = 15) {
  const gone = new Set(), queued = new Set(), spareGone = new Set(), spareQueued = new Set(), extraGone = new Map(), custHas = new Map();
  const live = pickups.filter((p) => p.status !== 'cancelled');
  const spareSet = new Set(spares.map((s) => s.box)); // reserved spares go on orders as ordinary boxes
  for (const p of live) {
    const done = p.status === undefined || p.status === 'done';
    for (const b of p.boxes) (spareSet.has(b) ? (done ? spareGone : spareQueued) : (done ? gone : queued)).add(b);
    for (const b of p.spareBoxes || []) (done ? spareGone : spareQueued).add(b);
    for (const e of p.extras || []) if (done && e.customerId) extraGone.set(`${e.customerId}|${lc(e.item)}`, true);
  }
  const allBoxes = customers.flatMap((c) => c.boxes);
  const due = allBoxes.length;
  const collected = allBoxes.filter((b) => gone.has(b)).length;
  const inQueue = allBoxes.filter((b) => queued.has(b) && !gone.has(b)).length;
  // extras by type
  const extras = {};
  for (const c of customers) for (const e of c.extras) {
    const k = niceExtra(e); extras[k] ||= { due: 0, gone: 0 };
    extras[k].due++; if (extraGone.get(`${c.id}|${lc(e)}`)) extras[k].gone++;
  }
  // customers
  let custDone = 0, custPart = 0, custNone = 0;
  const notCollected = [];
  for (const c of customers) {
    const items = c.boxes.length + c.extras.length;
    const got = c.boxes.filter((b) => gone.has(b)).length + c.extras.filter((e) => extraGone.get(`${c.id}|${lc(e)}`)).length;
    if (items && got >= items) custDone++;
    else if (got > 0) { custPart++; notCollected.push({ ...c, part: true }); }
    else { custNone++; notCollected.push(c); }
  }
  // timings
  const times = live.map((p) => p.at).filter(Boolean).sort((a, b) => a - b);
  const slots = new Map();
  for (const t of times) {
    // Any interval (7, 20, 90 min…): bars counted from local midnight, so 15 still lands on :00/:15/:30/:45.
    const mid = new Date(t); mid.setHours(0, 0, 0, 0);
    const k = +mid + Math.floor((t - mid) / (slotMins * 60000)) * slotMins * 60000; slots.set(k, (slots.get(k) || 0) + 1);
  }
  let slotList = [];
  if (times.length) {
    const start = Math.min(...slots.keys()), end = Math.max(...slots.keys());
    for (let k = start; k <= end; k += slotMins * 60000) slotList.push({ at: new Date(k), cars: slots.get(k) || 0 });
  }
  const waits = live.filter((p) => p.status === 'done' && p.doneAt && p.at).map((p) => (p.doneAt - p.at) / 1000);
  const waiting = live.filter((p) => p.status === 'queued');
  const busiest = [...slotList].sort((a, b) => b.cars - a.cars).slice(0, 3).filter((s) => s.cars);
  const hours = (times.length > 1 ? (times[times.length - 1] - times[0]) / 3600000 : 0);
  return {
    due, collected, inQueue, remaining: due - collected - inQueue,
    spares: { total: spares.length, gone: spares.filter((s) => spareGone.has(s.box)).length,
      list: spares.map((s) => ({ ...s, status: spareGone.has(s.box) ? 'gone' : spareQueued.has(s.box) ? 'queued' : s.assignedName ? 'assigned' : 'left' })) },
    extras, customers: { total: customers.length, done: custDone, part: custPart, none: custNone },
    notCollected,
    cars: live.length, firstAt: times[0] || null, lastAt: times[times.length - 1] || null,
    carsPerHour: hours > 0.25 ? live.length / hours : null,
    slots: slotList, slotMins, busiest,
    avgWaitSec: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null,
    maxWaitSec: waits.length ? Math.max(...waits) : null,
    queueNow: waiting.length,
    longestWaitingSec: waiting.length ? Math.max(...waiting.map((p) => (now - p.at) / 1000)) : null,
    oldestWaitingAt: waiting.length ? new Date(Math.min(...waiting.map((p) => +p.at))) : null,
    boxesSeen: new Set([...gone, ...queued, ...spareGone, ...spareQueued]).size,
    extrasSeen: live.flatMap((p) => (p.extras || []).map((e) => niceExtra(e.item))).reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {}),
    unknownBoxes: [...new Set(live.flatMap((p) => p.boxes).filter((b) => !allBoxes.includes(b) && !spareSet.has(b)))],
  };
}

export function toCSV(rows) {
  const esc = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+@\t]/.test(s)) s = "'" + s; // stop spreadsheets treating text as a formula
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(',')).join('\r\n');
}
