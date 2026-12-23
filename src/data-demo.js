// DEMO MODE (?demo): the whole app runs with no Firebase, data kept in this browser only (localStorage).
// Tabs in the same browser stay in sync (storage events), so check-in in one tab and pickup in another
// shows the full flow on one computer or iPad. Nothing leaves the device. Not for the real day.
import { sortOrders } from './data-fire.js';
import { spareAssigner } from './parse.js';

const KEY = 'turkey-collection-demo';
const listeners = new Set();
const blank = () => ({ seasons: {}, settings: { ownerUid: 'demo', greenMins: 3, amberMins: 5, testMode: true }, staff: {}, requests: {}, customers: null, orders: {} });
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
      phone: i % 9 === 4 ? '' : `07700 900${String(100 + i).slice(-3)}`, notes: i === 7 ? 'Giblets in a separate bag, please' : '', boxes, extras: i % 7 === 3 ? ['Beef'] : i % 11 === 5 ? ['Lamb'] : [], weightOrdered: 5 + (i % 5), weightBoxed: 5.2 + (i % 5) });
  }
  const spares = [{ box: String(box++), weight: 6.1 }, { box: String(box++), weight: 4.8 }, { box: String(box++), weight: 7.3 }];
  // Two made-up past years (Day 1 and Day 2 on different dates each year) so the Years tab has something to show.
  const orders = {}, seasons = {}, Y = new Date().getFullYear();
  let k = 0, rnd = 7;
  const r = () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280;
  for (const [yr, dates] of [[Y - 2, [20, 23]], [Y - 1, [21, 22]]]) {
    seasons[yr] = { year: yr, customers: 560 + (yr % 3) * 20, boxesDue: 590 + (yr % 3) * 20, spares: 12 };
    dates.forEach((day, di) => {
      const cars = di === 0 ? 230 : 300;
      for (let c = 0; c < cars; c++) {
        // busy late morning on day 1, busy after lunch on day 2
        const peak = di === 0 ? 11 : 13.5, hr = Math.min(16.9, Math.max(9, peak + (r() + r() + r() - 1.5) * 2.6));
        const at = new Date(yr, 11, day, Math.floor(hr), Math.floor((hr % 1) * 60), Math.floor(r() * 60)).getTime();
        orders['h' + k++] = { season: yr, test: false, status: 'done', reg: 'HIS', customerId: null, customerName: '', boxes: [String(c)], spareBoxes: [], extras: [],
          checkinAt: at, doneAt: at + (2 + r() * 6) * 60000 };
      }
    });
  }
  return { ...blank(), orders, seasons, customers: { meta: { chunks: 1, count: customers.length, spares, fileName: 'Demo customers', uploadedAt: now(), uploadedBy: 'Demo' }, rows: customers } };
}
state = load();
export function resetDemo() { state = seed(); save(); }

export const watchSettings = (cb) => on(() => cb(state.settings));
export const saveTimings = async (greenMins, amberMins) => { Object.assign(state.settings, { greenMins, amberMins }); save(); };
export const watchCustomers = (cb) => on(() => cb(state.customers ? { customers: state.customers.rows, spares: state.customers.meta.spares, meta: state.customers.meta } : { customers: [], spares: [], meta: null }));
export const saveCustomers = async ({ customers, spares }, fileName, user) => {
  (state.seasons ||= {})[season()] = { year: season(), customers: customers.length, boxesDue: customers.reduce((a, c) => a + c.boxes.length, 0), spares: spares.length };
  state.customers = { meta: { chunks: 1, count: customers.length, spares, fileName, uploadedAt: now(), uploadedBy: user.displayName }, rows: customers }; save();
};
export const setContacted = async (id, on, user) => {
  const m = state.customers.meta; m.contacted ||= {};
  if (on) m.contacted[id] = { at: now(), by: user.uid, name: user.displayName || '' }; else delete m.contacted[id];
  save();
};
export const assignSpare = async (box, a) => {
  state.customers.meta.spares = state.customers.meta.spares.map(spareAssigner(box, a));
  save();
};
const alertList = () => Object.entries(state.alerts || {}).map(([id, a]) => ({ id, ...a })).sort((a, b) => a.at - b.at);
export const raiseAlert = async (a, user) => { (state.alerts ||= {})[newId()] = { kind: 'notOnList', name: a.name, reg: a.reg || '', by: user.uid, byName: user.displayName || '', at: now(), status: 'open' }; save(); };
export const watchOpenAlerts = (cb) => on(() => cb(alertList().filter((a) => a.status === 'open')));
export const watchMyAlerts = (uid, cb) => on(() => cb(alertList().filter((a) => a.by === uid)));
export const resolveAlert = async (id, user) => { Object.assign(state.alerts[id], { status: 'done', doneBy: user.uid, doneName: user.displayName || '', doneAt: now() }); save(); };
export const watchChat = (cb) => on(() => { const t = new Date().setHours(0, 0, 0, 0); cb((state.chat || []).filter((m) => m.at >= t).slice(-60)); });
export const sendChat = async (text, user) => { (state.chat ||= []).push({ id: newId(), text: String(text).slice(0, 300), uid: user.uid, name: user.displayName || 'Someone', at: now() }); save(); };
const list = () => sortOrders(Object.entries(state.orders).map(([id, o]) => ({ id, ...o })));
export const watchOrders = (cb) => on(() => cb(list().filter((o) => (o.season || season()) === season())));
export const watchQueue = (cb) => on(() => cb(list().filter((o) => o.status === 'queued')));
export const createOrder = async function (o, user) {
  state.orders[newId()] = { season: season(), test: !!arguments[2], reg: o.reg, customerId: o.customerId || null, customerName: o.customerName || '', address: o.address || '',
    boxes: o.boxes, spareBoxes: o.spareBoxes, extras: o.extras, note: o.note || '', status: 'queued', checkinAt: now(), checkinBy: user.uid, checkinName: user.displayName };
  save();
};
const patch = (id, p) => { if (state.orders[id]) { Object.assign(state.orders[id], p); save(); } };
export const completeOrder = async (id, user) => patch(id, { status: 'done', doneAt: now(), doneBy: user.uid, doneName: user.displayName });
export const undoComplete = async (id) => patch(id, { status: 'queued', doneAt: null, doneBy: null, doneName: null });
export const addDispute = async (id, d, user) => { const o = state.orders[id]; if (!o) return;
  patch(id, { disputes: [...(o.disputes || []), { returned: d.returned || '', given: d.given || '', note: d.note || '', at: now(), by: user.uid, name: user.displayName || '' }] }); };
export const cancelOrder = async (id, user) => patch(id, { status: 'cancelled', cancelledAt: now(), cancelledBy: user.uid });
export const restoreOrder = async (id) => patch(id, { status: 'queued', cancelledAt: null, cancelledBy: null });
const season = () => new Date().getFullYear();
export const setTestMode = async (on) => { state.settings.testMode = !!on; save(); };
export const finishTesting = async ({ customers = false, finish = true } = {}) => {
  const ids = Object.keys(state.orders).filter((id) => state.orders[id].test); ids.forEach((id) => delete state.orders[id]);
  const t = new Date().setHours(0, 0, 0, 0);
  const chat = (state.chat || []).filter((m) => m.at >= t).length; state.chat = (state.chat || []).filter((m) => m.at < t);
  const al = Object.entries(state.alerts || {}).filter(([, a]) => a.at >= t); al.forEach(([id]) => delete state.alerts[id]);
  let cust = 0;
  if (customers && state.customers) { cust = 1; state.customers = null; if (state.seasons) delete state.seasons[new Date().getFullYear()]; }
  if (state.seasons) delete state.seasons[waId(new Date().getFullYear(), true)];
  if (finish) state.settings.testMode = false;
  save(); return { orders: ids.length, chat, alerts: al.length, customers: cust };
};
export const watchSeason = (year, cb) => on(() => cb(state.seasons?.[year] || null));
export const watchHours = (cb) => on(() => cb({ ...(state.seasons?.hours?.days || {}) }));
export const saveDayHours = async (date, v) => { const d = (((state.seasons ||= {}).hours ||= { days: {} }).days ||= {}); if (v) d[date] = v; else delete d[date]; save(); };
export const saveSeasonDue = async (year, boxesDue) => { (state.seasons ||= {})[year] = { ...(state.seasons[year] || {}), year, boxesDue, manual: true }; save(); };
const waId = (y, t) => `wa-fixes-${y}${t ? '-test' : ''}`;
export const loadWaFixes = async (year, test) => ({ ...(state.seasons?.[waId(year, test)]?.fixes || {}) });
export const saveWaFix = async (year, test, key, fix) => {
  const d = ((state.seasons ||= {})[waId(year, test)] ||= { fixes: {} });
  if (fix) d.fixes[key] = fix; else delete d.fixes[key];
  save();
};
export const loadHistory = async () => ({ orders: list().filter((o) => !o.test), seasons: state.seasons || {} });
export const saveWhatsAppHistory = async (pickups, customers, user, testMode = false) => {
  const years = [...new Set(pickups.map((p) => p.at.getFullYear()))];
  let replaced = 0;
  for (const [id, o] of Object.entries(state.orders)) if (o.source === 'whatsapp' && years.includes(o.season) && !!o.test === !!testMode) { delete state.orders[id]; replaced++; }
  for (const p of pickups) state.orders[newId()] = { season: p.at.getFullYear(), test: !!testMode, source: 'whatsapp', status: 'done', reg: p.reg || '?',
    customerId: p.customerIds[0] || null, customerIds: p.customerIds, extraOwners: p.extras.map((e) => e.customerId || null),
    customerName: p.customerIds.map((id) => { const c = (customers || []).find((x) => x.id === id); return c ? [c.first, c.surname].filter(Boolean).join(' ') : ''; }).join(' & '), boxes: p.boxes, spareBoxes: p.spareBoxes, extras: p.extras.map((e) => e.item), note: p.text, checkinAt: p.at.getTime(), doneAt: null };
  save(); return { saved: pickups.length, replaced, years };
};
export const watchStaff = (cb) => on(() => cb(Object.entries(state.staff).map(([id, s]) => ({ id, ...s }))));
export const watchRequests = (cb) => on(() => cb(Object.entries(state.requests).map(([id, s]) => ({ id, ...s }))));
export const letIn = async (req, role) => { state.staff[req.id] = { name: req.name, role }; delete state.requests[req.id]; save(); };
export const setRole = async (uid, role) => { state.staff[uid].role = role; save(); };
export const removeStaff = async (uid) => { delete state.staff[uid]; save(); };
export const rejectRequest = async (uid) => { delete state.requests[uid]; save(); };
export const offerOwnership = async () => { throw new Error('Not available in the demo'); };
export const cancelOwnershipOffer = async () => {};
