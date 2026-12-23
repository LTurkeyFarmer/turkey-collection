// All Firestore reads/writes in one place.
// Collections: settings/app, staff/{uid}, requests/{uid}, customers/{meta|c0..cN}, orders/{id}, seasons/{year}.
// See docs/HANDOVER.md. Every order carries season (year) and test (made in test mode) so years can be compared.
import {
  doc, getDoc, collection, query, where, orderBy, limitToLast, onSnapshot, setDoc, updateDoc, deleteDoc, addDoc, serverTimestamp, writeBatch, getDocs, deleteField, Timestamp, runTransaction, arrayUnion, FieldPath,
} from 'firebase/firestore';
import { db } from './fb.js';
import { docsOf, asDate } from './ui.js';
import { spareAssigner } from './parse.js';

const CHUNK = 250; // customers per document (a Firestore document holds at most 1 MB)

export const watchSettings = (cb, err) => onSnapshot(doc(db, 'settings/app'), (s) => cb(s.exists() ? s.data() : null), err);
export const saveTimings = (greenMins, amberMins) => updateDoc(doc(db, 'settings/app'), { greenMins, amberMins });
export const season = (d = new Date()) => d.getFullYear();
export const setTestMode = (on) => updateDoc(doc(db, 'settings/app'), { testMode: !!on });
/** Wipe test data: every order made in test mode, today's chat and alerts, and (optionally) the customer list with
 * this year's season summary. Real (non-test) check-ins and other years are never touched. `finish` also turns test
 * mode off. Returns counts. */
export async function finishTesting({ customers = false, finish = true } = {}) {
  const today = Timestamp.fromDate(new Date(new Date().setHours(0, 0, 0, 0)));
  const orders = await deleteWhere(query(collection(db, 'orders'), where('test', '==', true)));
  const chat = await deleteWhere(query(collection(db, 'chat'), where('at', '>=', today)));
  const alerts = await deleteWhere(query(collection(db, 'alerts'), where('at', '>=', today)));
  let cust = 0;
  if (customers) {
    cust = await deleteWhere(collection(db, 'customers'));
    await deleteDoc(doc(db, 'seasons', String(new Date().getFullYear())));
  }
  await deleteDoc(doc(db, 'seasons', waFixesId(new Date().getFullYear(), true))); // test-mode import corrections
  if (finish) await setTestMode(false);
  return { orders, chat, alerts, customers: cust };
}
async function deleteWhere(q) {
  const all = await getDocs(q);
  for (let i = 0; i < all.docs.length; i += 400) {
    const b = writeBatch(db); all.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit();
  }
  return all.size;
}

/* Ownership handover: owner offers to someone already in Staff; they accept within 7 days (enforced by rules). */
export async function offerOwnership(person, keepMeAsAdmin, user) {
  if (keepMeAsAdmin) await setDoc(doc(db, 'staff', user.uid), { name: (user.displayName || 'Previous owner').slice(0, 100), role: 'admin', addedAt: serverTimestamp() });
  else await deleteDoc(doc(db, 'staff', user.uid)).catch(() => {});
  await updateDoc(doc(db, 'settings/app'), { pendingOwnerUid: person.id, pendingOwnerName: (person.name || '').slice(0, 100), pendingAt: serverTimestamp() });
}
export const cancelOwnershipOffer = () => updateDoc(doc(db, 'settings/app'), { pendingOwnerUid: null, pendingOwnerName: null, pendingAt: null });
export const declineOwnership = cancelOwnershipOffer;
export const acceptOwnership = (user, current) => updateDoc(doc(db, 'settings/app'), {
  ownerUid: user.uid, ownerName: (user.displayName || '').slice(0, 100), previousOwnerUid: current.ownerUid,
  transferredAt: serverTimestamp(), pendingOwnerUid: null, pendingOwnerName: null, pendingAt: null,
});

/** Customer list lives in customers/meta + customers/c0, c1… (few documents = few reads). */
export function watchCustomers(cb, err) {
  return onSnapshot(collection(db, 'customers'), (s) => {
    const docs = Object.fromEntries(s.docs.map((d) => [d.id, d.data()]));
    const meta = docs.meta;
    if (!meta) return cb({ customers: [], spares: [], meta: null });
    const customers = [];
    for (let i = 0; i < meta.chunks; i++) customers.push(...(docs['c' + i]?.rows || []));
    cb({ customers, spares: meta.spares || [], meta });
  }, err);
}
/** Admin: mark a not-yet-collected customer as contacted (reminder call/text), or clear it. Kept in customers/meta
 * (admins may write it, so no rule change); re-uploading the customer list clears it, like spare reservations. */
export const setContacted = (customerId, on, user) => updateDoc(doc(db, 'customers', 'meta'), new FieldPath('contacted', customerId),
  on ? { at: Timestamp.now(), by: user.uid, name: user.displayName || '' } : deleteField());
export async function saveCustomers({ customers, spares }, fileName, user) {
  const old = await getDocs(collection(db, 'customers'));
  const batch = writeBatch(db);
  // Year summary kept for history (the list itself is replaced each year).
  const extras = {};
  for (const c of customers) for (const e of c.extras) extras[e] = (extras[e] || 0) + 1;
  batch.set(doc(db, 'seasons', String(season())), {
    year: season(), customers: customers.length, boxesDue: customers.reduce((a, c) => a + c.boxes.length, 0),
    spares: spares.length, extras, fileName: String(fileName || '').slice(0, 200), uploadedAt: serverTimestamp(),
  });
  const chunks = Math.ceil(customers.length / CHUNK);
  for (let i = 0; i < chunks; i++) batch.set(doc(db, 'customers', 'c' + i), { rows: customers.slice(i * CHUNK, (i + 1) * CHUNK) });
  old.docs.forEach((d) => { if (/^c\d+$/.test(d.id) && +d.id.slice(1) >= chunks) batch.delete(d.ref); });
  batch.set(doc(db, 'customers', 'meta'), {
    chunks, count: customers.length, spares, fileName: String(fileName || '').slice(0, 200),
    uploadedAt: serverTimestamp(), uploadedBy: user.displayName || '',
  });
  await batch.commit();
}

/** Reserve a spare turkey for a customer on the list or a new customer (null = unreserve). Check-in then adds it to
 * that customer's order as an ordinary box. Stored on customers/meta.spares (admins may write customers). */
export function assignSpare(box, a) {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, 'customers', 'meta'), snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No customer list');
    tx.update(ref, { spares: (snap.data().spares || []).map(spareAssigner(box, a)) });
  });
}
/** Team chat: today's messages only (the tab is for "who wants a cuppa", not a record). */
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
export const watchChat = (cb, err) => onSnapshot(query(collection(db, 'chat'), where('at', '>=', Timestamp.fromDate(startOfToday())), orderBy('at'), limitToLast(60)),
  (s) => cb(docsOf(s)), err);
export const sendChat = (text, user) => addDoc(collection(db, 'chat'), {
  text: String(text).slice(0, 300), uid: user.uid, name: (user.displayName || 'Someone').slice(0, 100), at: serverTimestamp(),
});

/** "Customer not on the list" alerts from check-in to admin. */
const byAt = (a, b) => (asDate(a.at)?.getTime() || 0) - (asDate(b.at)?.getTime() || 0);
export const raiseAlert = (a, user) => addDoc(collection(db, 'alerts'), {
  kind: 'notOnList', name: String(a.name).slice(0, 100), reg: String(a.reg || '').slice(0, 12), by: user.uid,
  byName: (user.displayName || '').slice(0, 100), at: serverTimestamp(), status: 'open',
});
export const watchOpenAlerts = (cb, err) => onSnapshot(query(collection(db, 'alerts'), where('status', '==', 'open')), (s) => cb(docsOf(s).sort(byAt)), err);
export const watchMyAlerts = (uid, cb, err) => onSnapshot(query(collection(db, 'alerts'), where('by', '==', uid)), (s) => cb(docsOf(s).sort(byAt)), err);
export const resolveAlert = (id, user) => updateDoc(doc(db, 'alerts', id), {
  status: 'done', doneBy: user.uid, doneName: (user.displayName || '').slice(0, 100), doneAt: serverTimestamp(),
});

/** Orders: one per car. status 'queued' (sent to pickup) -> 'done' (loaded) | 'cancelled'. */
// This year's orders only (history is loaded on demand by loadHistory).
export const watchOrders = (cb, err) => onSnapshot(query(collection(db, 'orders'), where('season', '==', season())), (s) => cb(sortOrders(docsOf(s))), err);
export const watchQueue = (cb, err) => onSnapshot(query(collection(db, 'orders'), where('status', '==', 'queued')), (s) => cb(sortOrders(docsOf(s))), err);
const t = (o) => asDate(o.checkinAt)?.getTime() || 0;
export const sortOrders = (list) => list.sort((a, b) => t(a) - t(b) || a.id.localeCompare(b.id));

export function createOrder(o, user, testMode) {
  return addDoc(collection(db, 'orders'), {
    season: season(), test: !!testMode,
    reg: o.reg, customerId: o.customerId || null, customerName: o.customerName || '', address: o.address || '',
    boxes: o.boxes, spareBoxes: o.spareBoxes, extras: o.extras, note: o.note || '',
    status: 'queued', checkinAt: serverTimestamp(), checkinBy: user.uid, checkinName: (user.displayName || '').slice(0, 100),
  });
}
export const completeOrder = (id, user) => updateDoc(doc(db, 'orders', id), {
  status: 'done', doneAt: serverTimestamp(), doneBy: user.uid, doneName: (user.displayName || '').slice(0, 100),
});
export const undoComplete = (id) => updateDoc(doc(db, 'orders', id), { status: 'queued', doneAt: null, doneBy: null, doneName: null });
/** Admin: record a dispute on a loaded car (wrong box handed out, swapped later). Kept on the order for the record. */
export const addDispute = (id, d, user) => updateDoc(doc(db, 'orders', id),
  { disputes: arrayUnion({ returned: d.returned || '', given: d.given || '', note: d.note || '', at: Timestamp.now(), by: user.uid, name: user.displayName || '' }) });
export const cancelOrder = (id, user) => updateDoc(doc(db, 'orders', id), { status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: user.uid });
export const restoreOrder = (id) => updateDoc(doc(db, 'orders', id), { status: 'queued', cancelledAt: deleteField(), cancelledBy: deleteField() });
/** All real (non-test) orders of every year + year summaries, for the Years tab. Read once, not live. */
export async function loadHistory() {
  const [o, se] = await Promise.all([getDocs(query(collection(db, 'orders'), where('test', '==', false))), getDocs(collection(db, 'seasons'))]);
  return { orders: sortOrders(docsOf(o)), seasons: Object.fromEntries(se.docs.map((d) => [d.id, d.data()])) };
}
/** Save a WhatsApp export as that year's history (replaces an earlier import for the same year). */
// Saved as collected orders, so they count on the live dashboard (boxes off the totals, customers ticked, hidden from
// check-in search). Tagged with the current test mode: an import saved while testing is wiped by Finish testing.
// One order per message (= per car); every customer and extra owner is kept (customerIds, extraOwners).
export async function saveWhatsAppHistory(pickups, customers, user, testMode = false) {
  const years = [...new Set(pickups.map((p) => p.at.getFullYear()))];
  const old = await getDocs(query(collection(db, 'orders'), where('source', '==', 'whatsapp')));
  const gone = old.docs.filter((d) => years.includes(d.data().season) && !!d.data().test === !!testMode);
  for (let i = 0; i < gone.length; i += 400) { const b = writeBatch(db); gone.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
  const name = (id) => { const c = customers.find((x) => x.id === id); return c ? [c.first, c.surname].filter(Boolean).join(' ') : ''; };
  for (let i = 0; i < pickups.length; i += 400) {
    const b = writeBatch(db);
    for (const p of pickups.slice(i, i + 400)) {
      b.set(doc(collection(db, 'orders')), {
        season: p.at.getFullYear(), test: !!testMode, source: 'whatsapp', status: 'done',
        reg: (p.reg || '?').slice(0, 12), customerId: p.customerIds[0] || null, customerIds: p.customerIds.slice(0, 30),
        extraOwners: p.extras.map((e) => e.customerId || null).slice(0, 10),
        customerName: p.customerIds.map(name).join(' & ').slice(0, 200), address: '',
        boxes: p.boxes.slice(0, 30), spareBoxes: p.spareBoxes.slice(0, 30), extras: p.extras.map((e) => e.item).slice(0, 10),
        note: p.text.slice(0, 300), checkinAt: Timestamp.fromDate(p.at), doneAt: null,
        checkinBy: user.uid, checkinName: 'WhatsApp import',
      });
    }
    await b.commit();
  }
  return { saved: pickups.length, replaced: gone.length, years };
}

/** Shop opening hours per date, every year in one doc (owner 23 Dec: hours differ each day of each year).
 *  seasons/hours { days: { 'YYYY-MM-DD': { open, close } } } — minutes from midnight. Admins write seasons/*. */
/** This year's seasons doc (boxes ordered typed on the Tracker, or from the customer list). */
export const watchSeason = (year, cb, err) => onSnapshot(doc(db, 'seasons', String(year)), (s) => cb(s.data() || null), err);
export const watchHours = (cb, err) => onSnapshot(doc(db, 'seasons', 'hours'), (s) => cb(s.data()?.days || {}), err);
export const saveDayHours = (date, v) => setDoc(doc(db, 'seasons', 'hours'), { days: { [date]: v || deleteField() } }, { merge: true });

/** A previous year's boxes ordered, typed in on the Tracker (no customer list for old years). Never this year's doc. */
export const saveSeasonDue = (year, boxesDue) =>
  setDoc(doc(db, 'seasons', String(year)), { year, boxesDue, manual: true }, { merge: true });

/** WhatsApp import corrections (Re-read text / Not a pickup / OK as is), kept per year and mode so the next upload of
 * the export remembers them (owner 22 Dec). Stored in seasons/wa-fixes-<year>[-test] (admins may write seasons). */
const waFixesId = (year, test) => `wa-fixes-${year}${test ? '-test' : ''}`;
export const loadWaFixes = async (year, test) => (await getDoc(doc(db, 'seasons', waFixesId(year, test)))).data()?.fixes || {};
export const saveWaFix = (year, test, key, fix) =>
  setDoc(doc(db, 'seasons', waFixesId(year, test)), { fixes: { [key]: fix || deleteField() } }, { merge: true });

/** Order -> the shape computeStats() uses (same as a WhatsApp pickup). */
export const orderToPickup = (o) => ({
  at: asDate(o.checkinAt), doneAt: asDate(o.doneAt), status: o.status, reg: o.reg, source: o.source,
  boxes: o.boxes || [], spareBoxes: o.spareBoxes || [],
  extras: (o.extras || []).map((item, i) => ({ item, customerId: o.extraOwners?.[i] ?? o.customerId })),
  customerIds: o.customerIds?.length ? o.customerIds : o.customerId ? [o.customerId] : [],
});

/* People */
export const watchStaff = (cb) => onSnapshot(collection(db, 'staff'), (s) => cb(docsOf(s)));
export const watchRequests = (cb) => onSnapshot(collection(db, 'requests'), (s) => cb(docsOf(s)));
export async function letIn(req, role) {
  await setDoc(doc(db, 'staff', req.id), { name: req.name || 'Staff', role, addedAt: serverTimestamp() });
  await deleteDoc(doc(db, 'requests', req.id));
}
export const setRole = (uid, role) => updateDoc(doc(db, 'staff', uid), { role });
export const removeStaff = (uid) => deleteDoc(doc(db, 'staff', uid));
export const rejectRequest = (uid) => deleteDoc(doc(db, 'requests', uid));
