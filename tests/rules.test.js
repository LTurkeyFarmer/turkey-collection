import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, addDoc, serverTimestamp, query, where } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-turkey-collection',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'settings/app'), { ownerUid: 'boss', greenMins: 3, amberMins: 5, testMode: true });
    await setDoc(doc(db, 'staff/adm'), { name: 'A', role: 'admin' });
    await setDoc(doc(db, 'staff/chk'), { name: 'C', role: 'checkin' });
    await setDoc(doc(db, 'staff/pik'), { name: 'P', role: 'pickup' });
    await setDoc(doc(db, 'customers/meta'), { chunks: 1, spares: [] });
    await setDoc(doc(db, 'customers/c0'), { rows: [{ id: 'r2', first: 'D', surname: 'S', boxes: ['127'] }] });
    await setDoc(doc(db, 'orders/q1'), { status: 'queued', reg: 'ABC', boxes: ['1'] });
    await setDoc(doc(db, 'orders/d1'), { status: 'done', reg: 'XYZ', boxes: ['2'], doneAt: new Date(), doneBy: 'pik', doneName: 'P' });
  });
});
const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const order = (uid, extra = {}) => ({
  season: 2026, test: true, reg: 'ATC', customerId: 'r2', customerName: 'D S', address: '', boxes: ['127'], spareBoxes: [], extras: [], note: '',
  status: 'queued', checkinAt: serverTimestamp(), checkinBy: uid, checkinName: 'C', ...extra,
});

test('outsiders and strangers cannot read customers or orders', async () => {
  await assertFails(getDoc(doc(anon(), 'customers/c0')));
  await assertFails(getDoc(doc(as('stranger'), 'customers/c0')));
  await assertFails(getDocs(collection(as('stranger'), 'orders')));
});

test('all staff roles can read customers and orders', async () => {
  for (const u of ['boss', 'adm', 'chk', 'pik']) {
    await assertSucceeds(getDoc(doc(as(u), 'customers/c0')));
    await assertSucceeds(getDocs(collection(as(u), 'orders')));
  }
  await assertSucceeds(getDocs(query(collection(as('pik'), 'orders'), where('status', '==', 'queued'))));
});

test('only admins replace the customer list', async () => {
  await assertSucceeds(setDoc(doc(as('adm'), 'customers/c0'), { rows: [] }));
  await assertFails(setDoc(doc(as('chk'), 'customers/c0'), { rows: [] }));
  await assertFails(setDoc(doc(as('pik'), 'customers/c0'), { rows: [] }));
});

test('check-in can send a car; pickup and strangers cannot; no faking who/when', async () => {
  await assertSucceeds(addDoc(collection(as('chk'), 'orders'), order('chk')));
  await assertFails(addDoc(collection(as('pik'), 'orders'), order('pik')));
  await assertFails(addDoc(collection(as('stranger'), 'orders'), order('stranger')));
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('someoneelse')));
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('chk', { status: 'done' })));
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('chk', { checkinAt: new Date(2020, 1, 1) })));
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('chk', { sneaky: 1 })));
});

test('pickup can mark done and undo, nothing else', async () => {
  const db = as('pik');
  await assertSucceeds(updateDoc(doc(db, 'orders/q1'), { status: 'done', doneAt: serverTimestamp(), doneBy: 'pik', doneName: 'P' }));
  await assertSucceeds(updateDoc(doc(db, 'orders/d1'), { status: 'queued', doneAt: null, doneBy: null, doneName: null }));
  await assertFails(updateDoc(doc(db, 'orders/d1'), { boxes: ['9'] }));
  await assertFails(updateDoc(doc(db, 'orders/d1'), { status: 'cancelled' }));
  await assertFails(deleteDoc(doc(db, 'orders/d1')));
});

test('check-in can cancel and restore, but not mark done', async () => {
  const db = as('chk');
  await assertFails(updateDoc(doc(db, 'orders/q1'), { status: 'done', doneAt: serverTimestamp(), doneBy: 'chk', doneName: 'C' }));
  await assertSucceeds(updateDoc(doc(db, 'orders/q1'), { status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: 'chk' }));
});

test('settings: admin changes timings within limits; nobody changes the owner', async () => {
  await assertSucceeds(updateDoc(doc(as('adm'), 'settings/app'), { greenMins: 4, amberMins: 6 }));
  await assertFails(updateDoc(doc(as('adm'), 'settings/app'), { greenMins: 6, amberMins: 4 }));
  await assertFails(updateDoc(doc(as('chk'), 'settings/app'), { greenMins: 4, amberMins: 6 }));
  await assertFails(updateDoc(doc(as('adm'), 'settings/app'), { ownerUid: 'adm' }));
});

test('staff: only admins let people in; requests are private', async () => {
  await assertSucceeds(setDoc(doc(as('newbie'), 'requests/newbie'), { name: 'N', at: serverTimestamp() }));
  await assertFails(getDoc(doc(as('chk'), 'requests/newbie')));
  await assertFails(setDoc(doc(as('newbie'), 'staff/newbie'), { name: 'N', role: 'admin' }));
  await assertFails(setDoc(doc(as('chk'), 'staff/newbie'), { name: 'N', role: 'pickup' }));
  await assertSucceeds(setDoc(doc(as('adm'), 'staff/newbie'), { name: 'N', role: 'pickup' }));
  await assertFails(setDoc(doc(as('adm'), 'staff/x'), { name: 'N', role: 'god' }));
  await assertSucceeds(deleteDoc(doc(as('boss'), 'staff/newbie')));
});

test('settings can be claimed only once', async () => {
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'settings/app')));
  await assertSucceeds(setDoc(doc(as('u1'), 'settings/app'), { ownerUid: 'u1', ownerName: 'U', claimedAt: serverTimestamp(), greenMins: 3, amberMins: 5, testMode: true }));
  await assertFails(setDoc(doc(as('u2'), 'settings/app'), { ownerUid: 'u2', claimedAt: serverTimestamp(), greenMins: 3, amberMins: 5 }));
});

test('ownership handover: owner offers to staff, only that person accepts', async () => {
  // Offer must be to existing staff, not self, not a stranger
  await assertFails(updateDoc(doc(as('boss'), 'settings/app'), { pendingOwnerUid: 'stranger', pendingOwnerName: 'S', pendingAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('adm'), 'settings/app'), { pendingOwnerUid: 'chk', pendingOwnerName: 'C', pendingAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('boss'), 'settings/app'), { pendingOwnerUid: 'chk', pendingOwnerName: 'C', pendingAt: serverTimestamp() }));
  const accept = (uid, prev = 'boss') => ({ ownerUid: uid, ownerName: 'X', previousOwnerUid: prev, transferredAt: serverTimestamp(), pendingOwnerUid: null, pendingOwnerName: null, pendingAt: null });
  await assertFails(updateDoc(doc(as('adm'), 'settings/app'), accept('adm')));
  await assertFails(updateDoc(doc(as('chk'), 'settings/app'), { ...accept('chk'), greenMins: 9 }));
  await assertSucceeds(updateDoc(doc(as('chk'), 'settings/app'), accept('chk')));
  // old owner is now nobody special; new owner can offer it on
  await assertFails(updateDoc(doc(as('boss'), 'settings/app'), { pendingOwnerUid: 'adm', pendingOwnerName: 'A', pendingAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('chk'), 'settings/app'), { pendingOwnerUid: 'adm', pendingOwnerName: 'A', pendingAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('adm'), 'settings/app'), { pendingOwnerUid: null, pendingOwnerName: null, pendingAt: null })); // decline
});

test('ownership offer expires after 7 days', async () => {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'settings/app'),
    { pendingOwnerUid: 'chk', pendingOwnerName: 'C', pendingAt: new Date(Date.now() - 8 * 86400000) }));
  await assertFails(updateDoc(doc(as('chk'), 'settings/app'), { ownerUid: 'chk', ownerName: 'X', previousOwnerUid: 'boss', transferredAt: serverTimestamp(), pendingOwnerUid: null, pendingOwnerName: null, pendingAt: null }));
});

test('test mode: check-ins must carry the current test flag; admins switch it', async () => {
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('chk', { test: false })));
  await assertFails(updateDoc(doc(as('chk'), 'settings/app'), { testMode: false }));
  await assertSucceeds(updateDoc(doc(as('adm'), 'settings/app'), { testMode: false }));
  await assertSucceeds(addDoc(collection(as('chk'), 'orders'), order('chk', { test: false })));
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('chk', { test: true })));
  await assertFails(addDoc(collection(as('chk'), 'orders'), order('chk', { season: '2026', test: false })));
});

test('WhatsApp import: admins only, tagged with the current test mode, past times allowed', async () => {
  const wa = (uid, extra = {}) => ({ season: 2025, test: true, source: 'whatsapp', status: 'done', reg: 'ATC', customerId: null, customerName: '', address: '',
    boxes: ['1'], spareBoxes: [], extras: [], note: 'ATC 1', checkinAt: new Date(2025, 11, 21, 10), doneAt: null, checkinBy: uid, checkinName: 'WhatsApp import', ...extra });
  // seed has test mode ON: an import is test data
  await assertSucceeds(addDoc(collection(as('adm'), 'orders'), wa('adm', { customerIds: ['r2', 'r3'], extraOwners: ['r3'] })));
  await assertFails(addDoc(collection(as('chk'), 'orders'), wa('chk')));
  await assertFails(addDoc(collection(as('adm'), 'orders'), wa('adm', { test: false })));
  // test mode OFF: only real
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'settings/app'), { testMode: false }));
  await assertSucceeds(addDoc(collection(as('adm'), 'orders'), wa('adm', { test: false })));
  await assertFails(addDoc(collection(as('adm'), 'orders'), wa('adm', { test: true })));
  await assertSucceeds(getDocs(query(collection(as('adm'), 'orders'), where('test', '==', false))));
});

test('seasons: staff read, admins write', async () => {
  await assertSucceeds(setDoc(doc(as('adm'), 'seasons/2026'), { year: 2026, boxesDue: 600 }));
  await assertSucceeds(getDoc(doc(as('pik'), 'seasons/2026')));
  await assertFails(setDoc(doc(as('chk'), 'seasons/2026'), { year: 2026 }));
  await assertFails(getDoc(doc(as('stranger'), 'seasons/2026')));
});

test('team chat: staff post as themselves, strangers cannot read or post, only admins delete', async () => {
  const msg = (uid, extra = {}) => ({ text: 'Who wants a cuppa?', uid, name: 'C', at: serverTimestamp(), ...extra });
  for (const u of ['boss', 'adm', 'chk', 'pik']) await assertSucceeds(addDoc(collection(as(u), 'chat'), msg(u)));
  await assertSucceeds(getDocs(collection(as('pik'), 'chat')));
  await assertFails(getDocs(collection(as('stranger'), 'chat')));
  await assertFails(addDoc(collection(as('stranger'), 'chat'), msg('stranger')));
  await assertFails(addDoc(collection(as('chk'), 'chat'), msg('pik'))); // pretending to be someone else
  await assertFails(addDoc(collection(as('chk'), 'chat'), msg('chk', { text: 'x'.repeat(301) })));
  await assertFails(addDoc(collection(as('chk'), 'chat'), msg('chk', { at: new Date(2020, 0, 1) })));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'chat/m1'), msg('chk', { at: new Date() })));
  await assertFails(updateDoc(doc(as('chk'), 'chat/m1'), { text: 'edited' }));
  await assertFails(deleteDoc(doc(as('chk'), 'chat/m1')));
  await assertSucceeds(deleteDoc(doc(as('adm'), 'chat/m1')));
});

test('not-on-the-list alerts: check-in raises, only admins see all and mark dealt with', async () => {
  const al = (uid, extra = {}) => ({ kind: 'notOnList', name: 'Mr Nobody', reg: 'NOL', by: uid, byName: 'C', at: serverTimestamp(), status: 'open', ...extra });
  await assertSucceeds(addDoc(collection(as('chk'), 'alerts'), al('chk')));
  await assertFails(addDoc(collection(as('pik'), 'alerts'), al('pik'))); // pickup can't raise
  await assertFails(addDoc(collection(as('stranger'), 'alerts'), al('stranger')));
  await assertFails(addDoc(collection(as('chk'), 'alerts'), al('adm'))); // pretending to be someone else
  await assertFails(addDoc(collection(as('chk'), 'alerts'), al('chk', { status: 'done' })));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'alerts/a1'), al('chk', { at: new Date() })));
  await assertSucceeds(getDocs(query(collection(as('chk'), 'alerts'), where('by', '==', 'chk'))));
  await assertFails(getDocs(collection(as('pik'), 'alerts')));
  await assertSucceeds(getDocs(query(collection(as('adm'), 'alerts'), where('status', '==', 'open'))));
  await assertFails(updateDoc(doc(as('chk'), 'alerts/a1'), { status: 'done', doneBy: 'chk', doneName: 'C', doneAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('adm'), 'alerts/a1'), { status: 'done', doneBy: 'adm', doneName: 'A', doneAt: serverTimestamp() }));
});
