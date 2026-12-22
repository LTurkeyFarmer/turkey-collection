// Check-in page (phone or tablet): vehicle marker -> find customer -> tick boxes -> Send to pickup.
import { h, icon, mount, toast, fmtTime, asDate, orderSummary } from './ui.js';
import { watchCustomers, watchOrders, watchSettings, createOrder, cancelOrder, restoreOrder, raiseAlert, watchMyAlerts } from './data.js';
import { searchCustomers, fullName, boxKey, isNumberBox, niceExtra, withReservedSpares } from './parse.js';
import { topbar } from './chrome.js';

export function checkinView(ctx) {
  let customers = [], spares = [], orders = [], sel = null, manual = false, sending = false, testMode = false, showNote = false;
  const st = { reg: '', q: '', boxes: new Set(), extras: new Set(), added: [], note: '', manualName: '' };

  // Vehicle marker: usually the last 3 of the reg; anything can be typed (Bike, Walk, Taxi…).
  const regIn = h('input.reg', { 'aria-label': 'Vehicle', maxLength: 12, autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, enterKeyHint: 'next',
    oninput: () => { st.reg = regIn.value.toUpperCase().trim(); regIn.value = regIn.value.toUpperCase(); renderSend(); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); (sel ? $send() : qIn).focus(); } } });
  // Enter with exactly one match picks it; then Enter again sends.
  const qIn = h('input', { type: 'search', placeholder: 'Surname or first name', autocomplete: 'off', spellcheck: false, enterKeyHint: 'go',
    oninput: () => { st.q = qIn.value; renderResults(); },
    onkeydown: (e) => { if (e.key === 'Enter') { const f = findable(st.q); if (f.length === 1) { e.preventDefault(); pick(f[0]); } } } });
  // No keyboard suggestions / autocorrect on typed lookups: a silently "corrected" reg or surname goes unnoticed.
  // Set as attributes: Safari's autocorrect *property* is a boolean, so el.autocorrect = 'off' would turn it ON.
  const noAssist = (el) => { el.setAttribute('autocorrect', 'off'); el.setAttribute('autocomplete', 'off'); el.setAttribute('spellcheck', 'false'); return el; };
  noAssist(regIn); noAssist(qIn);
  const $send = () => sendBox.querySelector('button.send') || regIn;
  const results = h('div.results'), picked = h('div.picked'), sendBox = h('div.sendbox'), recent = h('div.list');
  const findCard = h('section.card', h('h2', '2. Customer'), qIn, h('button.link', { onclick: () => { manual = true; sel = null; renderPicked(); } }, 'Not on the list?'), results);

  // Per-box status from orders: 'done' | 'queued'
  const boxState = () => {
    const m = new Map();
    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      for (const b of [...(o.boxes || []), ...(o.spareBoxes || [])]) if (m.get(b) !== 'done') m.set(b, o.status);
    }
    return m;
  };
  // Linked by id, or by a box number on the order (WhatsApp imports saved before the list existed carry box numbers only).
  const custOrders = (c) => orders.filter((o) => o.status !== 'cancelled'
    && (o.customerId === c.id || o.customerIds?.includes(c.id) || (o.source === 'whatsapp' && (o.boxes || []).some((b) => c.boxes.includes(b)))));
  // Search hides customers whose whole order has already been through check-in (collected or at pickup): the space
  // is for people still to come (owner, 19 Dec). A returning customer isn't found → "Not on the list?" alerts admin.
  const findable = (q) => { const bs = boxState(); return searchCustomers(customers, q).filter((c) => !(custOrders(c).length && c.boxes.every((b) => bs.has(b)))); };
  const statusBadge = (c) => {
    const os = custOrders(c);
    if (!os.length) return null;
    const done = os.filter((o) => o.status === 'done');
    const bs = boxState();
    const all = c.boxes.every((b) => bs.get(b) === 'done');
    if (done.length && all) return h('span.badge.done', `Collected ${fmtTime(done[done.length - 1].doneAt)}`);
    if (os.some((o) => o.status === 'queued')) return h('span.badge.queued', 'Waiting at pickup');
    return h('span.badge.part', 'Part collected');
  };

  function renderResults() {
    results.replaceChildren();
    if (sel || manual) return;
    if (!customers.length) { results.append(h('p.warn', 'No customer list yet — an admin needs to upload it.')); return; }
    const found = findable(st.q);
    if (st.q && !found.length) results.append(h('p.hint', 'No match. Try fewer letters, or use "Not on the list?".'));
    // Address shows as a check when several results share a name, or when found by the address backup.
    const nameKey = (c) => `${c.first} ${c.surname}`.toLowerCase();
    const count = new Map(); for (const c of found) count.set(nameKey(c), (count.get(nameKey(c)) || 0) + 1);
    for (const c of found) {
      results.append(h('button.result', { onclick: () => pick(c) },
        h('div.rname', h('b', c.surname), ' ', c.first, statusBadge(c)),
        (c.byAddress || count.get(nameKey(c)) > 1) && c.address && h('div.small', c.address),
        h('div.chips', c.boxes.map((b) => h('span.chip.box', b)), c.extras.map((e) => h('span.chip.extra', e)),
          needsPaying(c) ? h('span.badge.pay', 'Pay at shop') : null)));
    }
  }

  // Spares an admin reserved are already ordinary boxes on the customer (withReservedSpares). Some must be paid first.
  const needsPaying = (c) => (c.reserved || []).some((s) => s.needsPaying);

  function pick(c) {
    sel = c; manual = false;
    const bs = boxState();
    st.boxes = new Set(c.boxes.filter((b) => !bs.has(b))); // not already collected / queued
    st.extras = new Set(custOrders(c).length ? [] : c.extras);
    st.added = [];
    renderPicked(); renderResults();
    (st.reg ? $send() : regIn).focus();
  }

  function addBox(v) {
    const raw = String(v || '').trim();
    if (!raw) return;
    if (!isNumberBox(raw)) { st.added.push({ extra: niceExtra(raw) }); renderPicked(); return; }
    const k = boxKey(raw);
    // Spares are assigned by admin only (owner, 19 Dec): check-in can't add one to an order.
    if (spares.some((s) => s.box === k)) { alert(`Box ${k} is a spare turkey. Only admin can assign spares — ask them to assign it to this customer.`); return; }
    {
      const owner = customers.find((c) => c.boxes.includes(k));
      if (owner && owner !== sel && !confirm(`Box ${k} belongs to ${fullName(owner)}. Send it with this car anyway?`)) return;
      if (!owner && !confirm(`Box ${k} is not on the list. Add it anyway?`)) return;
      st.added.push({ box: k });
    }
    renderPicked();
  }

  // Order check for check-in: what the sheet says this customer ordered (weights are per spreadsheet row, so per
  // customer, not per box) plus the boss's notes from the sheet's Notes column.
  const kg = (v) => `${Math.round(v * 10) / 10} kg`;
  function orderCheck(c, bs) {
    const wo = c.weightOrdered, wb = c.weightBoxed;
    let weight = null;
    if (wo != null || wb != null) {
      const diff = wo != null && wb != null ? Math.round((wb - wo) * 10) / 10 : 0;
      weight = h('div.orow', h('span.olabel', 'Turkey'),
        h('span', [wo != null ? `${kg(wo)} ordered` : null, wb != null ? `${kg(wb)} boxed` : null].filter(Boolean).join(' · '),
          diff ? h('span.small', ` (${kg(Math.abs(diff))} ${diff < 0 ? 'under' : 'over'})`) : null));
      weight.lastChild.style.cssText = 'font-variant-numeric:tabular-nums';
    }
    return h('div.order',
      needsPaying(c) && h('div.paywarn', h('b', 'Needs paying'), ' — send them to the shop to pay first, then check them in.'),
      h('div.orow', h('span.olabel', c.boxes.length > 1 ? 'Boxes' : 'Box'),
        h('span.chips', c.boxes.map((b) => [h('span.chip.box', b), bs.get(b) === 'done' ? h('span.small', 'already collected') : bs.get(b) === 'queued' ? h('span.small', 'already at pickup') : null]),
          c.extras.map((e) => h('span.chip.extra', e)))),
      weight,
      (c.reserved || []).length > 0 && h('div.small', (c.newCustomer ? 'New customer: ' : '') + 'box ' + c.reserved.map((s) => s.box + (s.weight != null ? ` (${kg(s.weight)})` : '')).join(', ') + ' assigned by admin from the spares.'),
      c.notes && h('div.note', icon('note'), c.notes));
  }

  function renderPicked() {
    picked.replaceChildren();
    findCard.hidden = !!(sel || manual);
    if (!sel && !manual) { renderSend(); return; }
    const bs = boxState();
    const addIn = h('input', { placeholder: 'Box no. or extra (e.g. Beef)', inputMode: 'text', onkeydown: (e) => { if (e.key === 'Enter') { addBox(addIn.value); } } });
    noAssist(addIn);
    const noteIn = showNote || st.note ? h('input', { placeholder: 'Note for pickup (e.g. Beef is under another name)', value: st.note, maxLength: 300, oninput: () => { st.note = noteIn.value; } }) : null;
    picked.append(h('section.card.selected',
      h('div.row.space', h('h2', '2. Customer'), h('button.link', { onclick: () => { sel = null; manual = false; renderPicked(); renderResults(); qIn.focus(); } }, 'Change')),
      sel ? [h('div.selname', fullName(sel), statusBadge(sel)), sel.address && h('div.small', sel.address), orderCheck(sel, bs)]
        : [h('p', 'Not on the list? Check-in can\'t fix this — alert admin, and ask the customer to wait.'),
          h('input', { placeholder: 'Customer name', value: st.manualName, maxLength: 100, oninput: (e) => { st.manualName = e.target.value; renderSend(); } })],
      // Everything on the order goes (check-in doesn't remove items, owner 19 Dec). Added boxes/extras can be taken off.
      st.added.length > 0 && h('div.chips', h('span.small', 'Added:'),
        st.added.map((a, i) => h('button.toggle.on.added', { onclick: () => { st.added.splice(i, 1); renderPicked(); } }, icon('x'), a.extra || a.box, a.spare ? ' (spare)' : ''))),
      h('details.more', { open: st.added.length > 0 || showNote },
        h('summary', 'Add a box or extra, or a note'),
        h('div.row', addIn, h('button.sm.ghost', { onclick: () => addBox(addIn.value) }, 'Add')),
        noteIn || h('button.link', { onclick: () => { showNote = true; renderPicked(); } }, '+ Note for pickup'))));
    renderSend();
  }

  function itemsNow() {
    const boxes = [...st.boxes, ...st.added.filter((a) => a.box && !a.spare).map((a) => a.box)];
    const spareBoxes = st.added.filter((a) => a.spare).map((a) => a.box);
    const extras = [...st.extras, ...st.added.filter((a) => a.extra).map((a) => a.extra)];
    return { boxes: [...new Set(boxes)], spareBoxes: [...new Set(spareBoxes)], extras: [...new Set(extras)] };
  }

  function renderSend() {
    sendBox.replaceChildren();
    if (!sel && !manual) return;
    if (manual) { // not on the list: only admin can sort it out
      const okA = st.manualName.trim() && st.reg;
      sendBox.append(...[!st.reg && h('p.warn', 'Enter the vehicle marker (1) first.'),
        h('button.send.alertbtn', { disabled: !okA || sending, onclick: alertAdmin }, 'Alert admin — not on the list')].filter(Boolean));
      return;
    }
    const it = itemsNow();
    const n = it.boxes.length + it.spareBoxes.length + it.extras.length;
    const ok = st.reg && n && sel;
    const summary = [it.boxes.join(', '), it.spareBoxes.map((b) => b + ' (spare)').join(', '), it.extras.join(', ')].filter(Boolean).join(' · ');
    sendBox.append(...[
      !st.reg && h('p.warn', 'Enter the vehicle marker (1) first.'),
      h('button.send', { disabled: !ok || sending, onclick: send }, ok ? `Send to pickup → ${st.reg}: ${summary}` : 'Send to pickup')].filter(Boolean));
  }

  // Clear: wipe the vehicle, search and picked customer (e.g. they park up and go to the shop first). Also used after Send.
  function resetForm() {
    Object.assign(st, { reg: '', q: '', boxes: new Set(), extras: new Set(), added: [], note: '', manualName: '' });
    sel = null; manual = false; showNote = false; regIn.value = ''; qIn.value = '';
    renderPicked(); renderResults(); regIn.focus();
  }

  async function send() {
    const it = itemsNow();
    if (!sel) return; // not-on-the-list goes to admin (alertAdmin), never straight to pickup
    if (sel && custOrders(sel).length && !confirm(`${fullName(sel)} has already been checked in. Send another car for them?`)) return;
    if (sel && needsPaying(sel) && !confirm(`${fullName(sel)} needs to pay at the shop first. Have they paid?`)) return;
    sending = true; renderSend();
    try {
      await createOrder({ reg: st.reg, customerId: sel?.id || null, customerName: sel ? [sel.surname, sel.first].filter(Boolean).join(', ') : st.manualName.trim(), address: sel?.address || '', ...it, note: st.note.trim() }, ctx.user, testMode);
      toast(`Sent ${st.reg} to pickup`);
      resetForm();
    } catch (e) { toast('Not sent: ' + e.message, 5000); } finally { sending = false; renderSend(); }
  }

  async function alertAdmin() {
    sending = true; renderSend();
    try { await raiseAlert({ name: st.manualName.trim(), reg: st.reg }, ctx.user); toast('Admin alerted — ask the customer to wait'); resetForm(); }
    catch (e) { toast('Not sent: ' + e.message, 5000); } finally { sending = false; renderSend(); }
  }
  // Alerts this person sent today, so check-in can see when admin has dealt with one.
  let myAlerts = [];
  const alertsBox = h('div.list');
  function renderAlerts() {
    const today = new Date().setHours(0, 0, 0, 0);
    const list = myAlerts.filter((a) => (asDate(a.at)?.getTime() || Date.now()) >= today).slice(-5).reverse();
    alertsBox.replaceChildren(...(list.length ? [h('h2', 'Sent to admin'), ...list.map((a) => h('div.card.mini',
      h('div.row.space', h('b.regtag', a.reg || '–'), h('span', a.name), h('span.small', fmtTime(a.at)),
        a.status === 'open' ? h('span.badge.queued', 'Waiting for admin') : h('span.badge.done', `Dealt with${a.doneName ? ' by ' + a.doneName.split(' ')[0] : ''}`))))] : []));
  }

  function renderRecent() {
    // Loaded cars have gone: show only those still waiting (or cancelled, so they can be put back).
    const last = orders.filter((o) => o.status !== 'done').slice(-12).reverse();
    recent.replaceChildren(...(last.length ? last.map((o) => h('div.card.mini' + (o.status === 'cancelled' ? '.cancelled' : ''),
      h('div.row.space',
        h('b.regtag', o.reg), h('span', o.customerName),
        h('span.small', fmtTime(o.checkinAt)),
        o.status === 'done' ? h('span.badge.done', `Loaded ${fmtTime(o.doneAt)}`) : o.status === 'queued' ? h('span.badge.queued', 'Waiting') : h('span.badge', 'Cancelled')),
      h('div.chips', (o.boxes || []).map((b) => h('span.chip.box', b)), (o.spareBoxes || []).map((b) => h('span.chip.box', b + ' spare')), (o.extras || []).map((e) => h('span.chip.extra', e))),
      o.status === 'queued' && h('button.link', { onclick: () => confirm(`Cancel this check-in?\n\n${orderSummary(o)}\n\nIt disappears from the pickup screen.`) && cancelOrder(o.id, ctx.user) }, 'Cancel — sent by mistake'),
      o.status === 'cancelled' && h('button.link', { onclick: () => restoreOrder(o.id) }, 'Put back in the queue')))
      : [h('p.hint', 'Nothing waiting at pickup')]));
  }

  mount(h('div.app.checkin', topbar(ctx, 'Check-in'),
    h('section.card', h('div.row.space.vhead', h('h2', '1. Vehicle'), h('button.sm.ghost.clear', { onclick: resetForm }, 'Clear')), regIn),
    findCard, picked, sendBox, alertsBox,
    h('h2', 'Recent check-ins'), recent));

  const offs = [
    watchCustomers((d) => { customers = withReservedSpares(d.customers, d.spares); spares = d.spares; renderResults(); }, (e) => toast(e.message)),
    watchOrders((o) => { orders = o; renderRecent(); if (!sel && !manual) renderResults(); }, (e) => toast(e.message)),
    watchSettings((x) => { testMode = !!x?.testMode; }),
    watchMyAlerts(ctx.user.uid, (a) => { myAlerts = a; renderAlerts(); }, () => {}),
  ];
  regIn.focus();
  return () => offs.forEach((f) => f());
}
