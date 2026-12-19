// All Firestore reads/writes in one place.
// Collections: settings/app, staff/{uid}, requests/{uid}, customers/{meta|c0..cN}, orders/{id}. See docs/HANDOVER.md.
import {
  doc, collection, query, where, onSnapshot, setDoc, updateDoc, deleteDoc, addDoc, serverTimestamp, writeBatch, getDocs, deleteField,
} from 'firebase/firestore';
import { db } from './fb.js';
import { docsOf, asDate } from './ui.js';

const CHUNK = 250; // customers per document (a Firestore document holds at most 1 MB)

export const watchSettings = (cb, err) => onSnapshot(doc(db, 'settings/app'), (s) => cb(s.exists() ? s.data() : null), err);
export const saveTimings = (greenMins, amberMins) => updateDoc(doc(db, 'settings/app'), { greenMins, amberMins });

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
export async function saveCustomers({ customers, spares }, fileName, user) {
  const old = await getDocs(collection(db, 'customers'));
  const batch = writeBatch(db);
  const chunks = Math.ceil(customers.length / CHUNK);
  for (let i = 0; i < chunks; i++) batch.set(doc(db, 'customers', 'c' + i), { rows: customers.slice(i * CHUNK, (i + 1) * CHUNK) });
  old.docs.forEach((d) => { if (/^c\d+$/.test(d.id) && +d.id.slice(1) >= chunks) batch.delete(d.ref); });
  batch.set(doc(db, 'customers', 'meta'), {
    chunks, count: customers.length, spares, fileName: String(fileName || '').slice(0, 200),
    uploadedAt: serverTimestamp(), uploadedBy: user.displayName || '',
  });
  await batch.commit();
}

/** Orders: one per car. status 'queued' (sent to pickup) -> 'done' (loaded) | 'cancelled'. */
export const watchOrders = (cb, err) => onSnapshot(collection(db, 'orders'), (s) => cb(sortOrders(docsOf(s))), err);
export const watchQueue = (cb, err) => onSnapshot(query(collection(db, 'orders'), where('status', '==', 'queued')), (s) => cb(sortOrders(docsOf(s))), err);
const t = (o) => asDate(o.checkinAt)?.getTime() || 0;
export const sortOrders = (list) => list.sort((a, b) => t(a) - t(b) || a.id.localeCompare(b.id));

export function createOrder(o, user) {
  return addDoc(collection(db, 'orders'), {
    reg: o.reg, customerId: o.customerId || null, customerName: o.customerName || '', address: o.address || '',
    boxes: o.boxes, spareBoxes: o.spareBoxes, extras: o.extras, note: o.note || '',
    status: 'queued', checkinAt: serverTimestamp(), checkinBy: user.uid, checkinName: (user.displayName || '').slice(0, 100),
  });
}
export const completeOrder = (id, user) => updateDoc(doc(db, 'orders', id), {
  status: 'done', doneAt: serverTimestamp(), doneBy: user.uid, doneName: (user.displayName || '').slice(0, 100),
});
export const undoComplete = (id) => updateDoc(doc(db, 'orders', id), { status: 'queued', doneAt: null, doneBy: null, doneName: null });
export const cancelOrder = (id, user) => updateDoc(doc(db, 'orders', id), { status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: user.uid });
export const restoreOrder = (id) => updateDoc(doc(db, 'orders', id), { status: 'queued', cancelledAt: deleteField(), cancelledBy: deleteField() });
export async function deleteAllOrders() {
  const all = await getDocs(collection(db, 'orders'));
  for (let i = 0; i < all.docs.length; i += 400) {
    const b = writeBatch(db);
    all.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  return all.size;
}

/** Order -> the shape computeStats() uses (same as a WhatsApp pickup). */
export const orderToPickup = (o) => ({
  at: asDate(o.checkinAt), doneAt: asDate(o.doneAt), status: o.status, reg: o.reg,
  boxes: o.boxes || [], spareBoxes: o.spareBoxes || [],
  extras: (o.extras || []).map((item) => ({ item, customerId: o.customerId })),
  customerIds: o.customerId ? [o.customerId] : [],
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
