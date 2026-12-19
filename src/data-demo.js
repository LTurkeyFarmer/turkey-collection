// DEMO MODE (?demo): the whole app runs with no Firebase, data kept in this browser only (localStorage).
// Tabs in the same browser stay in sync (storage events), so check-in in one tab and pickup in another
// shows the full flow on one computer or iPad. Nothing leaves the device. Not for the real day.
import { sortOrders } from './data-fire.js';

const KEY = 'turkey-collection-demo';
const listeners = new Set();
const blank = () => ({ settings: { ownerUid: 'demo', greenMins: 3, amberMins: 5 }, staff: {}, requests: {}, customers: null, orders: {} });
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { return seed(); } }
function save() { localStorage.setItem(KEY, JSON.stringify(state)); fire(); }
function fire() { for (const l of [...listeners]) try { l(); } catch (e) { console.error(e); } }
// Other tabs: the storage event fires once their write is visible here.
window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); fire(); } });
const on = (fn) => { listeners.add(fn); queueMicrotask(fn); return () => listeners.delete(fn); };
const now = () => Date.now();
let n = 0; let state; const newId = () => `d${now().toString(36)}${(n++).toString(36)}`;

// Made-up customers in the same shape as the real spreadsheet (no real people).
function seed() {
  const firsts = ['Alan', 'Beth', 'Carl', 'Dawn', 'Eric', 'Fran', 'Gary', 'Hana', 'Ian', 'Jill', 'Kev', 'Lucy', 'Mark', 'Nina', 'Owen', 'Pam'];
  const surs = ['Archer', 'Baker', 'Carter', 'Dyer', 'Ellis', 'Fisher', 'Greene', 'Hunt', 'Irving', 'Jarvis', 'Kemp', 'Lowe', 'Mason', 'Baker', 'Carter', 'Smith'];
  const customers = []; let box = 1;
  for (let i = 0; i < 48; i++) {
    const boxes = [String(box++)]; if (i % 9 === 4) boxes.push(String(box++));
    customers.push({ id: 'r' + (i + 2), first: firsts[i % 16], surname: surs[(i * 7) % 16], address: `${i + 3} Demo Lane`,
      phone: '', notes: '', boxes, extras: i % 7 === 3 ? ['Beef'] : i % 11 === 5 ? ['Lamb'] : [], weightOrdered: 5 + (i % 5), weightBoxed: 5.2 + (i % 5) });
  }
  const spares = [{ box: String(box++), weight: 6.1 }, { box: String(box++), weight: 4.8 }, { box: String(box++), weight: 7.3 }];
  return { ...blank(), customers: { meta: { chunks: 1, count: customers.length, spares, fileName: 'Demo customers', uploadedAt: now(), uploadedBy: 'Demo' }, rows: customers } };
}
state = load();
export function resetDemo() { state = seed(); save(); }

export const watchSettings = (cb) => on(() => cb(state.settings));
export const saveTimings = async (greenMins, amberMins) => { Object.assign(state.settings, { greenMins, amberMins }); save(); };
export const watchCustomers = (cb) => on(() => cb(state.customers ? { customers: state.customers.rows, spares: state.customers.meta.spares, meta: state.customers.meta } : { customers: [], spares: [], meta: null }));
export const saveCustomers = async ({ customers, spares }, fileName, user) => {
  state.customers = { meta: { chunks: 1, count: customers.length, spares, fileName, uploadedAt: now(), uploadedBy: user.displayName }, rows: customers }; save();
};
const list = () => sortOrders(Object.entries(state.orders).map(([id, o]) => ({ id, ...o })));
export const watchOrders = (cb) => on(() => cb(list()));
export const watchQueue = (cb) => on(() => cb(list().filter((o) => o.status === 'queued')));
export const createOrder = async (o, user) => {
  state.orders[newId()] = { reg: o.reg, customerId: o.customerId || null, customerName: o.customerName || '', address: o.address || '',
    boxes: o.boxes, spareBoxes: o.spareBoxes, extras: o.extras, note: o.note || '', status: 'queued', checkinAt: now(), checkinBy: user.uid, checkinName: user.displayName };
  save();
};
const patch = (id, p) => { if (state.orders[id]) { Object.assign(state.orders[id], p); save(); } };
export const completeOrder = async (id, user) => patch(id, { status: 'done', doneAt: now(), doneBy: user.uid, doneName: user.displayName });
export const undoComplete = async (id) => patch(id, { status: 'queued', doneAt: null, doneBy: null, doneName: null });
export const cancelOrder = async (id, user) => patch(id, { status: 'cancelled', cancelledAt: now(), cancelledBy: user.uid });
export const restoreOrder = async (id) => patch(id, { status: 'queued', cancelledAt: null, cancelledBy: null });
export const deleteAllOrders = async () => { const k = Object.keys(state.orders).length; state.orders = {}; save(); return k; };
export const watchStaff = (cb) => on(() => cb(Object.entries(state.staff).map(([id, s]) => ({ id, ...s }))));
export const watchRequests = (cb) => on(() => cb(Object.entries(state.requests).map(([id, s]) => ({ id, ...s }))));
export const letIn = async (req, role) => { state.staff[req.id] = { name: req.name, role }; delete state.requests[req.id]; save(); };
export const setRole = async (uid, role) => { state.staff[uid].role = role; save(); };
export const removeStaff = async (uid) => { delete state.staff[uid]; save(); };
export const rejectRequest = async (uid) => { delete state.requests[uid]; save(); };
export const offerOwnership = async () => { throw new Error('Not available in the demo'); };
export const cancelOwnershipOffer = async () => {};
