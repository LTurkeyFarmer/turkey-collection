// Dashboard: the same view for live orders and for an imported WhatsApp export (both become "pickups").
import { h, fmtTime, fmtDur, download, plural, asDate, odometer, toast } from './ui.js';
import { fullName, toCSV, searchCustomers } from './parse.js';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
// Tile values roll like an odometer when they change (owner 21 Dec). Keyed by dashboard title + label.
let odoScope = '';
const tile = (label, value, sub, cls = '') => h('div.tile' + cls, h('div.tlabel', label), h('div.tvalue', odometer(`${odoScope}|${label}`, value)), sub ? h('div.tsub', sub) : null);

// Cars-per-interval chart: interval in minutes, any whole number 1–240, remembered per device (owner 22 Dec).
const SLOT_KEY = 'turkey-admin-slot';
export const slotMins = () => { const v = parseInt(localStorage.getItem(SLOT_KEY), 10); return v >= 1 && v <= 240 ? v : 15; };
function slotPicker(onSlot) {
  const inp = h('input.slotmins', { type: 'number', min: 1, max: 240, step: 1, value: slotMins(), 'aria-label': 'Minutes per bar' });
  const set = (v) => { v = parseInt(v, 10); if (!(v >= 1 && v <= 240)) { inp.value = slotMins(); return; } localStorage.setItem(SLOT_KEY, String(v)); onSlot?.(); };
  inp.addEventListener('change', () => set(inp.value));
  return h('span.slotpick', inp, ' minutes ', [5, 10, 15, 30, 60].map((m) => h('button.sm.ghost', { onclick: () => set(m), 'aria-pressed': String(m === slotMins()) }, String(m))));
}

export function dashboard(stats, { title = '', live = true, onSlot = null, hours = {}, onHours = null, boxesDue = 0, onTracker = null, green = 3, amber = 5, onAssignSpare = null, customers = [], contacted = null, onContacted = null } = {}) {
  const s = stats;
  odoScope = title;
  // No customer list yet (WhatsApp import saved first, owner 22 Dec): only what box numbers and cars can say.
  const noList = !s.customers.total && !s.spares.total;
  // With a boxes-ordered total typed on the Tracker (owner 23 Dec: WhatsApp-only year) the box figures and pie still work.
  const due = noList ? boxesDue : 0, left = Math.max(0, due - s.boxesSeen);
  const top = noList
    ? h('div.tiles',
      due ? tile('Boxes due', due, 'typed on the Tracker') : null,
      tile(due ? 'Collected' : 'Boxes collected', s.boxesSeen, due ? `${pct(s.boxesSeen, due)}%` : 'distinct box numbers', '.ok'),
      due ? tile('Remaining', left, `${pct(left, due)}%`, '.big') : null,
      ...Object.entries(s.extrasSeen).map(([k, n]) => tile(k, n, 'collected')))
    : null;
  const noListPies = noList && due ? h('div.donuts',
    donut('Boxes', [
      { label: 'Still to go', value: left, cls: 'k-stock' },
      { label: 'Collected', value: s.boxesSeen, cls: 'k-done' }], 'boxes'),
    h('section.card.donutcard', h('h3', 'Customers'), h('p.small', 'Needs the customer list: who has collected, part or nothing comes from matching box numbers to names. Upload it on Customers and this fills in, with Not yet collected below.'))) : null;
  const noDueNote = noList && !due ? h('p.hint', 'Type this year\'s boxes ordered on the Tracker (2026 row) to see boxes remaining and the pie chart.', onTracker ? [' ', h('button.link.sm', { onclick: onTracker }, 'Go to Tracker')] : null) : null;
  return h('div.dash',
    title && h('h2', title),
    top || h('div.tiles',
      tile('Boxes due', s.due, `${plural(s.customers.total, 'customer')}`),
      tile('Collected', s.collected, `${pct(s.collected, s.due)}%`, '.ok'),
      live && tile('At pickup now', s.inQueue, s.queueNow ? `${plural(s.queueNow, 'car')} waiting` : 'none waiting'),
      tile('Remaining', s.remaining, `${pct(s.remaining, s.due)}%`, '.big'),
      sparesTile(s.spares),
      ...Object.entries(s.extras).map(([k, v]) => tile(k, `${v.gone} / ${v.due}`, `${v.due - v.gone} still to go`))),
    noListPies, noDueNote,
    noList ? null : sparesList(s.spares, live ? onAssignSpare : null, customers),
    noList ? null : h('div.donuts',
      donut('Boxes', [
        { label: 'Still in stock', value: s.remaining, cls: 'k-stock' },
        live && { label: 'At pickup now', value: s.inQueue, cls: 'k-pickup' },
        { label: 'Collected', value: s.collected, cls: 'k-done' }].filter(Boolean), 'boxes'),
      donut('Customers', [
        { label: 'Not yet', value: s.customers.none, cls: 'k-stock' },
        { label: 'Part collected', value: s.customers.part, cls: 'k-pickup' },
        { label: 'All collected', value: s.customers.done, cls: 'k-done' }], 'customers'),
      itemBars(s)),
    h('div.tiles',
      noList ? null : tile('Customers done', s.customers.done, `${s.customers.part} part · ${s.customers.none} not yet`),
      tile('Cars', s.cars, s.firstAt ? `${fmtTime(s.firstAt)}–${fmtTime(s.lastAt)}` : ''),
      tile('Cars per hour', s.carsPerHour ? s.carsPerHour.toFixed(1) : '–', 'average'),
      live && tile('Avg wait', fmtDur(s.avgWaitSec), `longest ${fmtDur(s.maxWaitSec)}`),
      live && waitTile(s.oldestWaitingAt, green, amber)),
    onSlot ? h('h3.slothead', 'Cars checked in per ', slotPicker(onSlot), typeToggle(onSlot)) : h('h3', `Cars checked in per ${s.slotMins} minutes`),
    chart(s.slots, s.slotMins, hours, onHours),
    s.busiest.length ? h('p', 'Busiest: ', s.busiest.map((b, i) => [i ? ' · ' : '', h('b', period(b.at, s.slotMins)), ` (${plural(b.cars, 'car')})`])) : null,
    !noList && s.unknownBoxes.length ? h('p.warn', `Box numbers not on the customer list: ${s.unknownBoxes.join(', ')}`) : null,
    noList ? null : notCollected(s, contacted, onContacted));
}

// Longest current wait: ticks every second and takes the pickup screen's border colours (blue = nobody waiting).
function waitTile(since, green, amber) {
  const el = h('div.tile.waitnow', { dataset: { since: since ? since.getTime() : '', green, amber } },
    h('div.tlabel', 'Longest wait now'), h('div.tvalue', ''), h('div.tsub', `green < ${green} min · amber < ${amber} min`));
  updateWait(el); startTicker();
  return el;
}
function updateWait(el) {
  const since = +el.dataset.since, v = el.querySelector('.tvalue');
  el.classList.remove('idle', 'green', 'amber', 'red');
  if (!since) { v.textContent = 'Nobody'; el.classList.add('idle'); return; }
  const sec = Math.max(0, (Date.now() - since) / 1000), m = sec / 60;
  v.textContent = fmtDur(sec);
  el.classList.add(m < +el.dataset.green ? 'green' : m < +el.dataset.amber ? 'amber' : 'red');
}
let ticker = null;
function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    const els = document.querySelectorAll('.tile.waitnow');
    if (!els.length) { clearInterval(ticker); ticker = null; return; } // left the dashboard
    els.forEach(updateWait);
  }, 1000);
}

const svgEl = (tag, attrs, text) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

// Part-to-whole ring for 2–3 parts. Legend beside it carries the numbers (colour is never the only cue).
function donut(title, parts, unit) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const R = 42, C = 2 * Math.PI * R, GAP = total && parts.filter((p) => p.value).length > 1 ? 2 : 0;
  const svg = svgEl('svg', { viewBox: '0 0 100 100', class: 'donut', role: 'img', 'aria-label': `${title}: ` + parts.map((p) => `${p.label} ${p.value}`).join(', ') });
  svg.append(svgEl('circle', { cx: 50, cy: 50, r: R, class: 'track' }));
  let at = 0;
  for (const p of parts) {
    if (!p.value) continue;
    const len = (p.value / total) * C;
    const seg = svgEl('circle', { cx: 50, cy: 50, r: R, class: 'seg ' + p.cls,
      'stroke-dasharray': `${Math.max(len - GAP, 0.01)} ${C}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 50 50)' });
    seg.append(svgEl('title', {}, `${p.label}: ${p.value} (${pct(p.value, total)}%)`));
    svg.append(seg); at += len;
  }
  svg.append(svgEl('text', { x: 50, y: 49, class: 'dtotal' }, total));
  svg.append(svgEl('text', { x: 50, y: 62, class: 'dunit' }, unit));
  return h('div.donutcard', h('h3', title), h('div.donutrow', svg,
    h('ul.dlegend', parts.map((p) => h('li', h('span.sw.' + p.cls), h('span.dl', p.label), h('b', odometer(`${odoScope}|${title}|${p.label}`, p.value)), h('span.small', ` ${pct(p.value, total)}%`))))));
}

// Extras (Beef, Lamb…) and spare boxes: gone out of due, one bar each.
function itemBars(s) {
  const rows = [...Object.entries(s.extras).map(([k, v]) => [k, v.gone, v.due, 'extra']),
    s.spares.total ? ['Spare turkeys', s.spares.gone, s.spares.total, 'k-done'] : null].filter(Boolean);
  if (!rows.length) return null;
  return h('div.donutcard', h('h3', 'Extras and spares'), h('div.ibars', rows.map(([k, gone, due, cls]) =>
    h('div.ibar', { title: `${k}: ${gone} of ${due} gone` },
      h('div.ihead', cls === 'k-done' ? h('button.link.ilink', { onclick: showSpares }, k) : h('span', k), h('b', `${gone} / ${due}`)),
      h('div.itrack', h('span.' + cls, { style: `width:${pct(gone, due)}%` }))))));
}

// Opening hours for the cars chart (owner 22 Dec: "open 10-6", default 10:00–18:00), per device like the interval.
// Slots outside the hours are hidden unless a car came then; one chart per day (no overnight gap).
// Shop opening hours per DATE, shared (seasons/hours, owner 23 Dec: different each day of each year). A date with none
// set uses the usual 10:00–18:00 and says so. Charts span the opening hours, widened if a car came outside them.
const USUAL = [600, 1080];
export const dayOpen = (hours, key) => { const v = hours?.[key]; return v && v.open < v.close ? [v.open, v.close] : USUAL; };
const toMin = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(v || ''); return m ? +m[1] * 60 + +m[2] : null; };
export function hoursEditor(key, hours, onHours, { compact = false } = {}) {
  const set = hours?.[key], [a, b] = dayOpen(hours, key);
  if (!onHours) return h('span', `open ${hhmm(a)}–${hhmm(b)}${set ? '' : ' (usual)'}`);
  const from = h('input.hrs', { type: 'time', step: 900, value: hhmm(a), 'aria-label': `Opened ${key}` });
  const to = h('input.hrs', { type: 'time', step: 900, value: hhmm(b), 'aria-label': `Closed ${key}` });
  const save = () => { const x = toMin(from.value), y = toMin(to.value); if (x == null || y == null || x >= y) { toast('Opening time must be before closing time'); return; } if (set && set.open === x && set.close === y) return; onHours(key, { open: x, close: y }); };
  from.addEventListener('change', save); to.addEventListener('change', save);
  return h('span.slotpick.hrsedit', compact ? '' : 'open ', from, ' – ', to,
    set ? h('button.link.sm', { onclick: () => onHours(key, null), title: 'Back to the usual hours' }, 'clear') : h('span.small.muted', compact ? ' usual' : ' usual — change to record this day\'s hours'));
}
// A slot is a period, not a moment (owner 22 Dec): "10:00–10:15".
const period = (at, mins) => `${fmtTime(at)}–${fmtTime(new Date(+at + mins * 60000))}`;
function chartDays(slots, slotMins, hours = {}) {
  const days = new Map();
  for (const sl of slots) {
    const d = new Date(sl.at); const key = d.toDateString(), min = d.getHours() * 60 + d.getMinutes();
    if (!days.has(key)) days.set(key, { at: d, all: [] });
    days.get(key).all.push({ ...sl, min });
  }
  return [...days.values()].filter((d) => d.all.some((x) => x.cars)).map((d) => {
    const withCars = d.all.filter((x) => x.cars);
    const [a, b] = dayOpen(hours, dayKey(d.at));
    const lo = Math.min(a, withCars[0].min), hi = Math.max(b, withCars[withCars.length - 1].min + slotMins);
    const mid = new Date(d.at); mid.setHours(0, 0, 0, 0);
    const out = [];
    for (let m = Math.floor(lo / slotMins) * slotMins; m < hi; m += slotMins) {
      const hit = d.all.find((x) => x.min === m);
      out.push({ at: new Date(+mid + m * 60000), cars: hit ? hit.cars : 0 });
    }
    return { at: d.at, key: dayKey(d.at), slots: out };
  });
}
function chart(slots, slotMins = 15, hours = {}, onHours = null) {
  const days = chartDays(slots, slotMins, hours);
  if (!days.length) return h('p.hint', 'No cars yet.');
  // Newest day first (owner 23 Dec: today's chart is the one that matters on the day).
  return h('div', [...days].reverse().map((d) => h('div.daychart', h('div.small.dclabel', h('b', d.at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })), ' · ', hoursEditor(d.key, hours, onHours)), barChart(d.slots, slotMins))));
}
// Sized to its card (owner 22 Dec: "dynamic size"): redrawn at the card's real width whenever it changes (window, zoom).
// Chart height and Bars/Line toggle (owner 22 Dec), the choice kept per device.
const CHART_H = 300;
const TYPE_KEY = 'turkey-admin-charttype';
const chartType = () => (localStorage.getItem(TYPE_KEY) === 'line' ? 'line' : 'bars');
function typeToggle(onSlot) {
  const on = chartType() === 'line';
  const btn = h('button.squash', { role: 'switch', 'aria-checked': String(on), 'aria-label': 'Line chart', onclick: () => {
    localStorage.setItem(TYPE_KEY, on ? 'bars' : 'line');
    btn.classList.add('moving'); btn.setAttribute('aria-checked', String(!on));
    setTimeout(() => onSlot?.(), 260); // let the thumb squash across before redrawing
  } }, h('span.sq-thumb'));
  return h('span.slotpick.sqwrap', ' · ', h(on ? 'span.sq-l' : 'span.sq-l.on', 'Bars'), btn, h(on ? 'span.sq-l.on' : 'span.sq-l', 'Line'));
}
function barChart(slots, mins = 15) {
  const wrap = h('div.chartwrap');
  const draw = () => {
    const W = Math.max(240, Math.floor(wrap.clientWidth - 16) || 640), H = CHART_H, pad = { l: 28, b: 26, t: 12 };
    const line = chartType() === 'line';
    const max = Math.max(...slots.map((x) => x.cars), 1);
    const bw = (W - pad.l) / slots.length;
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img', 'aria-label': 'Cars per time slot' });
    const y = (v) => H - pad.b - (v / max) * (H - pad.b - pad.t);
    // Taller chart (owner 22 Dec) with a grid line per whole step up to ~5 lines, so bar heights read against them.
    const step = Math.max(1, Math.ceil(max / 5));
    for (let v = 0; v <= max; v += step) {
      svg.append(el('line', { x1: pad.l, x2: W, y1: y(v), y2: y(v), class: 'grid' }));
      svg.append(el('text', { x: pad.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'axis' }, v));
    }
    const every = Math.max(1, Math.ceil(46 / bw)); // a time label at least ~46px apart
    slots.forEach((sl, i) => {
      const w = Math.max(2, Math.min(bw - Math.min(4, bw * 0.25), 48)), x = pad.l + i * bw + (bw - w) / 2, top = y(sl.cars), hgt = H - pad.b - top;
      const g = el('g', { class: 'barg' });
      g.append(el('rect', { x: pad.l + i * bw, y: pad.t, width: bw, height: H - pad.b - pad.t, class: 'hit' })); // bigger hover target
      const r = Math.min(4, w / 2);
      if (sl.cars && !line) g.append(el('path', { d: `M${x},${H - pad.b} V${top + r} a${r},${r} 0 0 1 ${r},-${r} h${w - 2 * r} a${r},${r} 0 0 1 ${r},${r} V${H - pad.b} Z`, class: 'bar' }));
      if (line && sl.cars) g.append(el('circle', { cx: pad.l + i * bw + bw / 2, cy: top, r: 3.5, class: 'dot' }));
      g.append(el('title', {}, `${period(sl.at, mins)}: ${sl.cars} car${sl.cars === 1 ? '' : 's'}`));
      svg.append(g);
      if (i % every === 0) { svg.append(el('line', { x1: pad.l + i * bw, x2: pad.l + i * bw, y1: H - pad.b, y2: H - pad.b + 4, class: 'tick' })); svg.append(el('text', { x: pad.l + i * bw, y: H - 8, 'text-anchor': i ? 'middle' : 'start', class: 'axis' }, fmtTime(sl.at))); }
    });
    if (line) {
      const pts = slots.map((sl, i) => `${(pad.l + i * bw + bw / 2).toFixed(1)},${y(sl.cars).toFixed(1)}`);
      const first = pad.l + bw / 2, last = pad.l + (slots.length - 1) * bw + bw / 2;
      svg.insertBefore(el('path', { d: `M${first},${H - pad.b} L${pts.join(' L')} L${last},${H - pad.b} Z`, class: 'area' }), svg.querySelector('.barg'));
      svg.insertBefore(el('polyline', { points: pts.join(' '), class: 'line' }), svg.querySelector('.barg'));
    }
    wrap.replaceChildren(svg);
  };
  let last = 0;
  if ('ResizeObserver' in window) new ResizeObserver(() => requestAnimationFrame(() => { const w = wrap.clientWidth; if (w && Math.abs(w - last) > 2) { last = w; draw(); } })).observe(wrap);
  else requestAnimationFrame(draw);
  return wrap;
}

// Spares tile: tap "See list" to open the spare boxes (box, weight, where it is) just below the tiles.
let openSp = false;
function showSpares() {
  openSp = true; const d = document.getElementById('spares'); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}
function sparesTile(sp) {
  const assigned = sp.list.filter((r) => r.status === 'assigned').length;
  const t = tile('Spare turkeys', `${sp.total - sp.gone} left`, `${sp.gone} of ${sp.total} gone` + (assigned ? ` · ${assigned} reserved` : ''));
  if (sp.total) t.append(h('button.link.sm.seelist', { onclick: showSpares }, 'See list'));
  return t;
}
function sparesList(sp, onAssign, customers) {
  if (!sp.total) return null;
  const order = { left: 0, assigned: 1, queued: 2, gone: 3 };
  const rows = [...sp.list].sort((a, b) => order[a.status] - order[b.status] || (+a.box || 0) - (+b.box || 0) || String(a.box).localeCompare(String(b.box)));
  const left = rows.filter((r) => r.status === 'left');
  const kg = (w) => (w != null ? `${Math.round(w * 10) / 10} kg` : '–');
  const label = (r) => ({ left: 'Available', assigned: `Reserved for ${r.assignedName || 'a customer'}${r.assignedTo ? '' : ' (new)'}${r.needsPaying ? ' · to pay' : ''}`,
    queued: 'At pickup', gone: 'Gone' }[r.status]);
  return h('details', { id: 'spares', open: openSp, ontoggle: (e) => { openSp = e.currentTarget.open; } },
    h('summary', `Spare turkeys (${left.length} available of ${sp.total})`),
    h('button.sm.ghost', { onclick: () => download('spare-turkeys.csv', toCSV([['Box', 'Weight (kg)', 'Status'],
      ...rows.map((r) => [r.box, r.weight ?? '', label(r)])])) }, 'Download list (CSV)'),
    h('table.tbl', h('thead', h('tr', h('th', 'Box'), h('th', 'Weight'), h('th', 'Status'), onAssign && h('th', ''))),
      h('tbody', rows.map((r) => h('tr' + (r.status === 'gone' ? '.spare' : ''),
        h('td', h('span.chip.box', r.box)), h('td.num', kg(r.weight)),
        h('td', label(r)),
        onAssign && h('td.actions',
          r.status === 'left' ? h('button.sm', { onclick: () => assignDialog(r, onAssign, customers) }, 'Assign') : null,
          r.status === 'assigned' ? h('button.sm.ghost', { onclick: () => confirm(`Take spare ${r.box} back from ${r.assignedName}?`) && onAssign(r, null) }, 'Unassign') : null))))));
}

// Assign a spare turkey to a customer on the list, or to a new customer. It is only reserved: from then on it is an
// ordinary box on that customer, and check-in checks them in as usual (a new customer is found by name too).
// "Needs paying" tells check-in to send them to the shop first. Lives on document.body so live refreshes don't wipe it.
function assignDialog(spare, onAssign, customers) {
  document.getElementById('assign')?.remove();
  const err = h('p.warn');
  const close = () => box.remove();
  const pay = h('input', { type: 'checkbox' });
  const save = async (a, btn) => {
    btn.disabled = true;
    try { await onAssign(spare, { ...a, needsPaying: pay.checked }); close(); }
    catch (x) { err.textContent = 'Not saved: ' + (x.message || x); btn.disabled = false; }
  };
  const results = h('div.aresults');
  const q = h('input', { type: 'search', placeholder: 'Surname or first name', autocomplete: 'off', spellcheck: false, oninput: () => render() });
  q.setAttribute('autocorrect', 'off');
  function render() {
    const found = q.value.trim() ? searchCustomers(customers, q.value).slice(0, 8) : [];
    results.replaceChildren(...(q.value.trim() && !found.length ? [h('p.hint', 'Not on the list — add them as a new customer below.')]
      : found.map((c) => h('button.result', { onclick: (e) => save({ customer: c }, e.currentTarget) },
        h('div.rname', h('b', c.surname), ' ', c.first), c.address && h('div.small', c.address),
        h('div.chips', c.boxes.map((b) => h('span.chip.box', b)), c.extras.map((x) => h('span.chip.extra', x)))))));
  }
  const first = h('input', { placeholder: 'First name', maxLength: 60, autocomplete: 'off' });
  const sur = h('input', { placeholder: 'Surname', maxLength: 60, autocomplete: 'off' });
  const addNew = h('button.sm', { onclick: (e) => {
    const f = first.value.trim(), s2 = sur.value.trim();
    if (!s2) { err.textContent = 'Enter at least a surname for the new customer.'; sur.focus(); return; }
    save({ first: f, surname: s2 }, e.currentTarget);
  } }, 'Assign to new customer');
  const box = h('div.overlay', { id: 'assign', onkeydown: (e) => { if (e.key === 'Escape') close(); } },
    h('div.card.assign',
      h('h1', `Assign box ${spare.box}`),
      h('p.small', (spare.weight != null ? `Spare turkey, ${Math.round(spare.weight * 10) / 10} kg. ` : 'Spare turkey. ') +
        'From now on it is an ordinary box on their order; check-in checks them in as usual.'),
      h('label.check', pay, ' Needs paying — check-in sends them to the shop first'),
      h('h3', 'Customer on the list'), q, results,
      h('h3', 'Or a new customer'), h('div.row', first, sur), addNew,
      err, h('button.link', { onclick: close }, 'Cancel')));
  document.body.append(box);
  q.focus();
}

let openNC = false, hideContacted = false; // kept across live refreshes
// End of the last day: admin rings/texts everyone still to collect and ticks them off. Contacted marks live in
// customers/meta.contacted (cleared by a re-upload of the list).
function notCollected(s, contacted, onContacted) {
  if (!s.notCollected.length) return h('p', h('b', 'Every customer has collected.'));
  const all = s.notCollected, marks = contacted || {};
  const when = (m) => (m ? asDate(m.at)?.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) || '' : '');
  const done = all.filter((c) => marks[c.id]).length;
  const rows = hideContacted ? all.filter((c) => !marks[c.id]) : all;
  const csv = () => download('not-collected.csv', toCSV([['First', 'Surname', 'Phone', 'Email', 'Address', 'Boxes', 'Extras', 'Part collected', 'Contacted at', 'Contacted by'],
    ...all.map((c) => { const m = marks[c.id]; return [c.first, c.surname, c.phone, c.email || '', c.address, c.boxes.join(' '), c.extras.join(' '), c.part ? 'yes' : '',
      m ? asDate(m.at)?.toLocaleString('en-GB') || '' : '', m?.name || '']; })]));
  const noContact = all.filter((c) => !c.phone && !c.email).length;
  return h('details', { id: 'nc', open: openNC, ontoggle: (e) => { openNC = e.currentTarget.open; } },
    h('summary', `Not yet collected (${all.length})`, onContacted ? ` · ${done} contacted` : ''),
    h('div.row', h('button.sm.ghost', { onclick: csv }, 'Download list (CSV)'),
      onContacted && h('label.small', h('input', { type: 'checkbox', checked: hideContacted, onchange: (e) => { hideContacted = e.target.checked; e.target.closest('details').replaceWith(notCollected(s, contacted, onContacted)); } }), ' Hide contacted')),
    noContact ? h('p.small', `${noContact} with no phone or email on the list — add a Phone / Email column to the sheet.`) : null,
    h('table.tbl.nc', h('thead', h('tr', h('th', 'Name'), h('th', 'Phone'), h('th', 'Email'), h('th', 'Boxes'), onContacted ? h('th', 'Contacted') : null)),
      h('tbody', rows.map((c) => {
        const m = marks[c.id];
        return h('tr' + (m ? '.contacted' : ''),
          h('td', h('b', fullName(c)), c.part ? h('span.small', ' (part collected)') : null, c.address ? h('div.small', c.address) : null),
          h('td', c.phone ? h('a', { href: 'tel:' + c.phone.replace(/[^\d+]/g, '') }, c.phone) : '–'),
          h('td', c.email ? h('a', { href: 'mailto:' + c.email }, c.email) : '–'),
          h('td', [...c.boxes, ...c.extras].join(', ')),
          onContacted ? h('td', m
            ? h('span', h('span.small', `✓ ${when(m)}${m.name ? ' ' + m.name.split(' ')[0] : ''} `), h('button.link', { onclick: () => onContacted(c, false) }, 'undo'))
            : h('button.sm', { onclick: (e) => { e.target.disabled = true; onContacted(c, true); } }, 'Mark contacted')) : null);
      }))));
}

/* ------------------------------------------------------------------ Years: compare pickup days across years */
// Pickup days are found from the check-in dates themselves: within a year, the 1st date with check-ins is Day 1,
// the 2nd is Day 2 (dates move each year; the days don't). Times are compared by time of day.
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const SLOT = 15;
const minsOf = (d) => d.getHours() * 60 + d.getMinutes();
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function groupDays(orders) {
  const years = new Map();
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    if (o.source === 'whatsapp' && !(o.boxes || []).length && !(o.spareBoxes || []).length && !(o.extras || []).length) continue; // chat, not a car
    const at = o.checkinAt?.toDate ? o.checkinAt.toDate() : o.checkinAt ? new Date(o.checkinAt) : null;
    if (!at) continue;
    const y = o.season || at.getFullYear();
    if (!years.has(y)) years.set(y, new Map());
    const days = years.get(y), k = dayKey(at);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push({ ...o, at, doneAtD: o.doneAt?.toDate ? o.doneAt.toDate() : o.doneAt ? new Date(o.doneAt) : null });
  }
  const out = [];
  for (const [year, days] of [...years].sort((a, b) => a[0] - b[0])) {
    const list = [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([k, os], i) => {
      const slots = new Map();
      const bslots = new Map();
      for (const o of os) { const m = Math.floor(minsOf(o.at) / SLOT) * SLOT; slots.set(m, (slots.get(m) || 0) + 1); bslots.set(m, (bslots.get(m) || 0) + (o.boxes || []).length + (o.spareBoxes || []).length); }
      const peak = [...slots].sort((a, b) => b[1] - a[1])[0];
      const waits = os.filter((o) => o.doneAtD).map((o) => (o.doneAtD - o.at) / 1000);
      const times = os.map((o) => o.at).sort((a, b) => a - b);
      const wd = os[0].at.getDay();
      return { day: i + 1, date: os[0].at, weekday: os[0].at.toLocaleDateString('en-GB', { weekday: 'long' }), weekend: wd === 0 || wd === 6, cars: os.length, boxes: os.reduce((a, o) => a + (o.boxes || []).length + (o.spareBoxes || []).length, 0),
        first: times[0], last: times[times.length - 1], slots, bslots, peak: peak ? { at: peak[0], cars: peak[1] } : null,
        avgWait: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null,
        source: os.some((o) => o.source === 'whatsapp') ? 'WhatsApp' : 'App' };
    });
    out.push({ year, days: list });
  }
  return out;
}

// Tracker (owner 22 Dec: "previous years upload" + "a tracker page to compare annual data").
const YEAR_COLOURS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#4A6580']; // Okabe–Ito, colour-blind safe
function addYearCard(onImport) {
  return h('section.card', h('h3', 'Add a previous year'),
    h('p.small', 'Export that year\'s WhatsApp group (open the group → its name → Export chat → Without media) and import it. A chat from an earlier year is counted by box number only and saved here, never on this year\'s dashboard. Then type that year\'s boxes ordered below, if you know it, for the collected %.'),
    onImport ? h('button', { onclick: onImport }, 'Import a WhatsApp chat') : null);
}
function yearSummary(years, seasons, onSetDue) {
  const thisYear = new Date().getFullYear();
  return h('table.tbl.yearsum', h('thead', h('tr', ['', 'Year', 'Days', 'Cars', 'Boxes collected', 'Boxes ordered', 'Collected', 'Busiest 15 min', 'Half the cars in by', 'Avg wait', 'From'].map((x) => h('th', x)))),
    h('tbody', years.map((y, i) => {
      const s = seasons?.[y.year] || {};
      const cars = y.days.reduce((a, d) => a + d.cars, 0), boxes = y.days.reduce((a, d) => a + d.boxes, 0);
      const slots = y.days.flatMap((d) => [...d.slots].map(([m, v]) => ({ d, m, v }))).sort((a, b) => b.v - a.v);
      let acc = 0, half = null;
      for (const d of y.days) for (const m of [...d.slots.keys()].sort((a, b) => a - b)) { acc += d.slots.get(m); if (half == null && acc >= cars / 2) half = `Day ${d.day} ${hhmm(m + SLOT)}`; }
      const waits = y.days.filter((d) => d.avgWait != null);
      const due = s.boxesDue;
      let dueCell = due ? String(due) : '–';
      if (onSetDue && (y.year < thisYear || !due || s.manual)) {
        const inp = h('input.duein', { type: 'number', min: 1, max: 5000, value: due || '', placeholder: '–', 'aria-label': `Boxes ordered in ${y.year}` });
        inp.addEventListener('change', () => { const n = parseInt(inp.value, 10); if (n > 0 && n !== due) onSetDue(y.year, n); });
        dueCell = inp;
      }
      return h('tr', h('td', h('span.yswatch', { style: `background:${YEAR_COLOURS[i % YEAR_COLOURS.length]}` })), h('td', h('b', y.year)), h('td', y.days.length), h('td', cars), h('td', boxes),
        h('td', dueCell), h('td', due ? `${Math.round((boxes / due) * 100)}%` : '–'),
        h('td', slots[0] ? `Day ${slots[0].d.day} ${hhmm(slots[0].m)}–${hhmm(slots[0].m + SLOT)} (${slots[0].v})` : '–'), h('td', half || '–'),
        h('td', waits.length ? fmtDur(waits.reduce((a, d) => a + d.avgWait, 0) / waits.length) : '–'),
        h('td', [...new Set(y.days.map((d) => d.source))].join(', ')));
    })));
}
// Running share of each year's cars, Day 1 then Day 2… side by side on one time axis: one line per year, so a slow
// start or a late rush shows against other years at a glance.
function cumulativeChart(years, lo, hi, seasons) {
  const nDays = Math.max(...years.map((y) => y.days.length)), perDay = (hi - lo) / SLOT;
  const wrap = h('div.chartwrap');
  const draw = () => {
    const W = Math.max(320, Math.floor(wrap.clientWidth - 16) || 800), H = 320, pad = { l: 36, b: 34, t: 10, r: 8 };
    const n = nDays * perDay, sx = (W - pad.l - pad.r) / n, y = (p) => H - pad.b - (p / 100) * (H - pad.b - pad.t);
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img', 'aria-label': 'Share of each year\'s cars over the collection days' });
    for (const p of [0, 25, 50, 75, 100]) { svg.append(el('line', { x1: pad.l, x2: W - pad.r, y1: y(p), y2: y(p), class: 'grid' })); svg.append(el('text', { x: pad.l - 5, y: y(p) + 4, 'text-anchor': 'end', class: 'axis' }, p + '%')); }
    for (let d = 0; d < nDays; d++) {
      const x0 = pad.l + d * perDay * sx;
      if (d) svg.append(el('line', { x1: x0, x2: x0, y1: pad.t, y2: H - pad.b, class: 'daysep' }));
      svg.append(el('text', { x: x0 + 4, y: H - 4, class: 'axis' }, `Day ${d + 1}`));
      for (let m = lo; m < hi; m += 120) svg.append(el('text', { x: x0 + ((m - lo) / SLOT) * sx, y: H - 18, class: 'axis' }, hhmm(m)));
    }
    years.forEach((yr, i) => {
      // Share of the boxes ORDERED, so a year that is 25% through by 13:00 stops at 25% at 13:00 and compares with
      // earlier years at that time (owner 22 Dec). No ordered figure → share of collected, said in the legend.
      const due = seasons?.[yr.year]?.boxesDue, total = due || yr.days.reduce((a, d) => a + d.boxes, 0) || 1;
      let acc = 0; const pts = [`${pad.l},${y(0)}`];
      const lastDay = yr.days.length - 1, lastM = Math.max(...[...yr.days[lastDay].bslots.keys()]);
      yr.days.forEach((d, di) => { for (let k = 0; k < perDay; k++) { if (di === lastDay && lo + k * SLOT > lastM) break; acc += d.bslots.get(lo + k * SLOT) || 0; pts.push(`${(pad.l + (di * perDay + k + 1) * sx).toFixed(1)},${y((acc / total) * 100).toFixed(1)}`); } });
      const c = YEAR_COLOURS[i % YEAR_COLOURS.length];
      const [ex, ey] = pts[pts.length - 1].split(',').map(Number), pct = Math.round((acc / total) * 100);
      const lbl = el('text', { x: Math.min(ex + 4, W - pad.r - 4), y: ey - 6, 'text-anchor': ex > W - 90 ? 'end' : 'start', class: 'yend', fill: c }, `${yr.year} ${pct}%`);
      svg.append(el('circle', { cx: ex, cy: ey, r: 4, fill: c })); svg.append(lbl);
      const g = el('g', {}); g.append(el('polyline', { points: pts.join(' '), class: 'yline', stroke: c })); g.append(el('title', {}, `${yr.year}`)); svg.append(g);
    });
    wrap.replaceChildren(svg);
  };
  let last = 0;
  if ('ResizeObserver' in window) new ResizeObserver(() => requestAnimationFrame(() => { const w = wrap.clientWidth; if (w && Math.abs(w - last) > 2) { last = w; draw(); } })).observe(wrap);
  else requestAnimationFrame(draw);
  return h('div.daygroup', h('h3', 'Year on year'),
    h('p.small', 'Running share of each year\'s boxes ordered that had gone, through Day 1 then Day 2. Each line stops at that year\'s last box, labelled with how far it got — this year\'s stops at now, so compare it with where earlier years were at the same time. A year with no boxes ordered figure (type it in the table above) is shown as a share of what it collected.'),
    h('div.ylegend', years.map((yr, i) => { const due = seasons?.[yr.year]?.boxesDue, got = yr.days.reduce((a, d) => a + d.boxes, 0);
      return h('span', h('span.yswatch', { style: `background:${YEAR_COLOURS[i % YEAR_COLOURS.length]}` }), ' ', yr.year, h('span.small', due ? ` ${got} of ${due} ordered (${Math.round(got / due * 100)}%)` : ` ${got} boxes — no boxes ordered figure, shown as share of collected`)); })), wrap);
}

function otherDateHours(hours, onHours) {
  const date = h('input', { type: 'date', 'aria-label': 'Date' });
  const from = h('input.hrs', { type: 'time', step: 900, value: '10:00', 'aria-label': 'Opened' }), to = h('input.hrs', { type: 'time', step: 900, value: '18:00', 'aria-label': 'Closed' });
  const listed = Object.entries(hours).sort((a, b) => b[0].localeCompare(a[0]));
  return h('section.card', h('h3', 'Shop opening hours'),
    h('p.small', 'Hours differ each day and each year. Set them on a day\'s row below, on the dashboard chart, or here for any date — including a collection day still to come. Charts and "cars per open hour" use them; a date with none set uses the usual 10:00–18:00.'),
    h('div.row.hrsedit', date, ' open ', from, ' – ', to, h('button.sm', { onclick: () => { const x = toMin(from.value), y = toMin(to.value); if (!date.value) return toast('Pick a date'); if (x == null || y == null || x >= y) return toast('Opening time must be before closing time'); onHours(date.value, { open: x, close: y }); } }, 'Save')),
    listed.length ? h('p.small', 'Set: ', listed.map(([k, v], i) => [i ? ' · ' : '', h('b', new Date(k + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })), ` ${hhmm(v.open)}–${hhmm(v.close)}`])) : null);
}

export function yearsView({ orders, seasons }, { onImport = null, onSetDue = null, hours = {}, onHours = null } = {}) {
  const years = groupDays(orders);
  if (!years.length) return h('div', addYearCard(onImport), h('p.hint', 'No real pickups saved yet. Each year\'s check-ins (outside test mode), or a saved WhatsApp import, appear here.'));
  const all = years.flatMap((y) => y.days);
  // Time axis: every day's opening hours (set ones only) and every car, to the hour.
  const setH = all.map((d) => hours[dayKey(d.date)]).filter(Boolean);
  const lo = Math.floor(Math.min(...all.map((d) => minsOf(d.first)), ...setH.map((v) => v.open)) / 60) * 60, hi = Math.ceil(Math.max(...all.map((d) => minsOf(d.last) + 1), ...setH.map((v) => v.close)) / 60) * 60;
  const dayNums = [...new Set(all.map((d) => d.day))].sort();
  return h('div.years',
    h('h3', 'Each year'), yearSummary(years, seasons, onSetDue),
    cumulativeChart(years, lo, hi, seasons),
    addYearCard(onImport),
    onHours ? otherDateHours(hours, onHours) : null,
    h('h3', 'Each day'),
    h('table.tbl', h('thead', h('tr', ['Year', 'Day', 'Date', 'Type', 'Shop open', 'Cars', 'Cars per open hour', 'Boxes', 'First–last', `Busiest ${SLOT} min`, 'Avg wait', 'From'].map((x) => h('th', x)))),
      h('tbody', years.flatMap((y) => y.days.map((d, i) => h('tr',
        h('td', i === 0 ? h('b', y.year) : ''), h('td', `Day ${d.day}`),
        h('td', d.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })),
        h('td', d.weekend ? 'Weekend' : 'Weekday'), h('td', hoursEditor(dayKey(d.date), hours, onHours, { compact: true })), h('td', d.cars),
        h('td', (() => { const [a, b] = dayOpen(hours, dayKey(d.date)); return (d.cars / ((b - a) / 60)).toFixed(1); })()), h('td', d.boxes), h('td', `${fmtTime(d.first)}–${fmtTime(d.last)}`),
        h('td', d.peak ? `${hhmm(d.peak.at)}–${hhmm(d.peak.at + SLOT)} (${d.peak.cars})` : '–'), h('td', fmtDur(d.avgWait)), h('td', d.source)))))),
    h('div.tiles', years.map((y) => {
      const s = seasons?.[y.year];
      const got = y.days.reduce((a, d) => a + d.boxes, 0);
      return h('div.tile', h('div.tlabel', y.year), h('div.tvalue', got), h('div.tsub', s?.boxesDue ? `of ${s.boxesDue} boxes due · ${plural(s.customers, 'customer')}` : 'boxes collected'));
    })),
    h('h3', 'Day by day'),
    h('p.small', `Cars checked in per ${BLOCK} minutes, the years side by side in each block. Same scale on every day.`),
    (() => { const ser = dayNums.map((n) => years.map((y, i) => y.days[n - 1] && { label: `${y.year} ${y.days[n - 1].date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}${hours[dayKey(y.days[n - 1].date)] ? ` (open ${dayOpen(hours, dayKey(y.days[n - 1].date)).map(hhmm).join('–')})` : ''}`, colour: YEAR_COLOURS[i % YEAR_COLOURS.length], slots: block(y.days[n - 1].slots) }).filter(Boolean));
      const top = Math.max(1, ...ser.flat().flatMap((x) => [...x.slots.values()]));
      return dayNums.map((n, i) => h('div.daygroup', h('h3', `Day ${n}`), groupChart(ser[i], lo, hi, top))); })(),
    dayTypeProfiles(all, lo, hi));
}

// Weekday vs weekend: share of each day's cars per slot, averaged over all such days (so busy and quiet days weigh
// the same). Answers "do weekday pickups bunch after work, weekend ones spread out?".
function dayTypeProfiles(all, lo, hi) {
  const groups = [['Weekday pickups', all.filter((d) => !d.weekend)], ['Weekend pickups', all.filter((d) => d.weekend)]].filter(([, ds]) => ds.length);
  if (!groups.length) return null;
  const prof = groups.map(([label, ds]) => {
    const m = new Map();
    for (const d of ds) for (const [k, v] of d.slots) m.set(k, (m.get(k) || 0) + (v / d.cars) * 100 / ds.length);
    const half = (() => { // time by which half the cars had arrived (average day)
      let acc = 0; for (let t = lo; t < hi; t += SLOT) { acc += m.get(t) || 0; if (acc >= 50) return t + SLOT; } return null;
    })();
    const peak = [...m].sort((a, b) => b[1] - a[1])[0];
    return { label, n: ds.length, m, half, peak };
  });
  return h('div.daygroup', h('h3', 'Weekday vs weekend'),
    h('p.small', `Share of the day's cars per ${BLOCK} minutes (%), averaged over every pickup day of that type, side by side.`),
    prof.map((p) => h('p.small', h('b', p.label), ` · ${plural(p.n, 'day')} · busiest ${p.peak ? `${hhmm(p.peak[0])}–${hhmm(p.peak[0] + SLOT)}` : '–'} · half the cars in by ${p.half != null ? hhmm(p.half) : '–'}`)),
    (() => { const ser = prof.map((p, i) => ({ label: p.label, colour: ['#0072B2', '#E69F00'][i], slots: new Map([...block(p.m)].map(([k, v]) => [k, Math.round(v * 10) / 10])) }));
      return groupChart(ser, lo, hi, Math.ceil(Math.max(1, ...ser.flatMap((x) => [...x.slots.values()]))), '%'); })(),
    groups.length < 2 ? h('p.small', 'Only one kind of day so far — the comparison appears once there is both a weekday and a weekend pickup.') : null);
}

const BLOCK = 30;
const block = (slots) => { const m = new Map(); for (const [k, v] of slots) { const b = Math.floor(k / BLOCK) * BLOCK; m.set(b, (m.get(b) || 0) + v); } return m; };
// Grouped bars: one block per BLOCK minutes, one bar per series (year, or weekday/weekend) side by side. Drawn at the
// card's width; 240px tall so differences show (owner 22 Dec).
function groupChart(series, lo, hi, ymax, unit = '') {
  const wrap = h('div.chartwrap.mid');
  const draw = () => {
    const W = Math.max(320, Math.floor(wrap.clientWidth - 16) || 800), H = 240, pad = { l: 34, b: 22, t: 8, r: 4 };
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img', 'aria-label': 'Side-by-side bars per time block' });
    const nb = (hi - lo) / BLOCK, bw = (W - pad.l - pad.r) / nb, y = (v) => H - pad.b - (v / ymax) * (H - pad.b - pad.t);
    const step = Math.max(1, Math.ceil(ymax / 5));
    for (let v = 0; v <= ymax; v += step) { svg.append(el('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: 'grid' })); svg.append(el('text', { x: pad.l - 5, y: y(v) + 4, 'text-anchor': 'end', class: 'axis' }, v + unit)); }
    const inner = bw * 0.84, sw = Math.max(2, inner / Math.max(1, series.length));
    for (let i = 0, m = lo; m < hi; m += BLOCK, i++) {
      const x0 = pad.l + i * bw + (bw - inner) / 2;
      series.forEach((s, j) => {
        const v = s.slots.get(m) || 0; if (!v) return;
        const g = el('g', {}); g.append(el('rect', { x: x0 + j * sw, y: y(v), width: Math.max(1, sw - 1), height: H - pad.b - y(v), fill: s.colour, rx: 2 }));
        g.append(el('title', {}, `${s.label}, ${hhmm(m)}–${hhmm(m + BLOCK)}: ${v}${unit || (v === 1 ? ' car' : ' cars')}`)); svg.append(g);
      });
      if (m % 60 === 0) { svg.append(el('line', { x1: pad.l + i * bw, x2: pad.l + i * bw, y1: H - pad.b, y2: H - pad.b + 4, class: 'tick' })); svg.append(el('text', { x: pad.l + i * bw, y: H - 5, 'text-anchor': i ? 'middle' : 'start', class: 'axis' }, hhmm(m))); }
    }
    wrap.replaceChildren(svg);
  };
  let last = 0;
  if ('ResizeObserver' in window) new ResizeObserver(() => requestAnimationFrame(() => { const w = wrap.clientWidth; if (w && Math.abs(w - last) > 2) { last = w; draw(); } })).observe(wrap);
  else requestAnimationFrame(draw);
  return h('div', h('div.ylegend', series.map((s) => h('span', h('span.yswatch', { style: `background:${s.colour}` }), ' ', s.label))), wrap);
}

