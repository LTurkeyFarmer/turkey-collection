// Dashboard: the same view for live orders and for an imported WhatsApp export (both become "pickups").
import { h, fmtTime, fmtDur, download, plural } from './ui.js';
import { fullName, toCSV } from './parse.js';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const tile = (label, value, sub, cls = '') => h('div.tile' + cls, h('div.tlabel', label), h('div.tvalue', value), sub ? h('div.tsub', sub) : null);

export function dashboard(stats, { title = '', live = true } = {}) {
  const s = stats;
  const bar = h('div.progress', h('span.done', { style: `width:${pct(s.collected, s.due)}%` }), h('span.queued', { style: `width:${pct(s.inQueue, s.due)}%` }));
  return h('div.dash',
    title && h('h2', title),
    h('div.tiles',
      tile('Boxes due', s.due, `${plural(s.customers.total, 'customer')}`),
      tile('Collected', s.collected, `${pct(s.collected, s.due)}%`, '.ok'),
      live && tile('At pickup now', s.inQueue, s.queueNow ? `${plural(s.queueNow, 'car')} waiting` : 'none waiting'),
      tile('Remaining', s.remaining, `${pct(s.remaining, s.due)}%`, '.big'),
      tile('Spares', `${s.spares.total - s.spares.gone} left`, `${s.spares.gone} of ${s.spares.total} gone`),
      ...Object.entries(s.extras).map(([k, v]) => tile(k, `${v.gone} / ${v.due}`, `${v.due - v.gone} still to go`))),
    bar,
    h('p.small', h('span.key.done'), ' collected  ', live ? [h('span.key.queued'), ' at pickup  '] : null, h('span.key.left'), ' remaining'),
    h('div.tiles',
      tile('Customers done', s.customers.done, `${s.customers.part} part · ${s.customers.none} not yet`),
      tile('Cars', s.cars, s.firstAt ? `${fmtTime(s.firstAt)}–${fmtTime(s.lastAt)}` : ''),
      tile('Cars per hour', s.carsPerHour ? s.carsPerHour.toFixed(1) : '–', 'average'),
      live && tile('Avg wait', fmtDur(s.avgWaitSec), `longest ${fmtDur(s.maxWaitSec)}`),
      live && tile('Waiting now', fmtDur(s.longestWaitingSec), 'longest current wait')),
    h('h3', `Cars checked in per ${s.slotMins} minutes`),
    chart(s.slots),
    s.busiest.length ? h('p', 'Busiest: ', s.busiest.map((b, i) => [i ? ' · ' : '', h('b', fmtTime(b.at)), ` (${plural(b.cars, 'car')})`])) : null,
    s.unknownBoxes.length ? h('p.warn', `Box numbers not on the customer list: ${s.unknownBoxes.join(', ')}`) : null,
    notCollected(s));
}

function chart(slots) {
  if (!slots.length) return h('p.hint', 'No cars yet.');
  const W = Math.max(320, slots.length * 28), H = 180, pad = { l: 28, b: 26, t: 10 };
  const max = Math.max(...slots.map((x) => x.cars), 1);
  const bw = (W - pad.l) / slots.length;
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Cars per time slot' });
  const y = (v) => H - pad.b - (v / max) * (H - pad.b - pad.t);
  for (const v of [0, Math.ceil(max / 2), max]) {
    svg.append(el('line', { x1: pad.l, x2: W, y1: y(v), y2: y(v), class: 'grid' }));
    svg.append(el('text', { x: pad.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'axis' }, v));
  }
  slots.forEach((sl, i) => {
    const w = Math.max(4, Math.min(bw - 4, 48)), x = pad.l + i * bw + (bw - w) / 2, top = y(sl.cars), hgt = H - pad.b - top;
    const g = el('g', { class: 'barg' });
    g.append(el('rect', { x: x - 1, y: pad.t, width: w + 2, height: H - pad.b - pad.t, class: 'hit' })); // bigger hover target
    if (sl.cars) g.append(el('path', { d: `M${x},${H - pad.b} V${top + 4} a4,4 0 0 1 4,-4 h${w - 8} a4,4 0 0 1 4,4 V${H - pad.b} Z`, class: 'bar' }));
    g.append(el('title', {}, `${fmtTime(sl.at)}: ${sl.cars} car${sl.cars === 1 ? '' : 's'}`));
    svg.append(g);
    if (i % Math.ceil(slots.length / 8) === 0) svg.append(el('text', { x: x + w / 2, y: H - 8, 'text-anchor': 'middle', class: 'axis' }, fmtTime(sl.at)));
  });
  return h('div.chartwrap', svg);
}

let openNC = false; // keep open across live refreshes
function notCollected(s) {
  if (!s.notCollected.length) return h('p', h('b', 'Every customer has collected.'));
  const rows = s.notCollected;
  const details = h('details', { open: openNC, ontoggle: (e) => { openNC = e.currentTarget.open; } }, h('summary', `Not yet collected (${rows.length})`),
    h('button.sm.ghost', { onclick: () => download('not-collected.csv', toCSV([['First', 'Surname', 'Address', 'Phone', 'Boxes', 'Extras', 'Part collected'],
      ...rows.map((c) => [c.first, c.surname, c.address, c.phone, c.boxes.join(' '), c.extras.join(' '), c.part ? 'yes' : ''])])) }, 'Download list (CSV)'),
    h('table.tbl', h('thead', h('tr', h('th', 'Name'), h('th', 'Address'), h('th', 'Boxes'), h('th', ''))),
      h('tbody', rows.map((c) => h('tr', h('td', fullName(c)), h('td', c.address), h('td', [...c.boxes, ...c.extras].join(', ')), h('td', c.part ? 'part' : ''))))));
  return details;
}
