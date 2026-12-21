// Tiny DOM helper: h('div.card', {onclick}, 'text', child). Text is always set as text (never HTML).
export function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  // props != null (not truthiness): a bare 0 as the first child must show, not vanish.
  if (props != null && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
// Line icons (lucide shapes, 24-unit grid, 1.5 stroke, colour from the text). Built with createElementNS, no innerHTML.
const ICONS = {
  bell: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  key: ['M21 2l-9.6 9.6', 'M15.5 7.5l3 3L22 7l-3-3', { circle: [7.5, 15.5, 5.5] }],
  box: ['M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z', 'M12 22V12', 'M3.3 7l7.7 4.73a2 2 0 0 0 2 0L20.7 7', 'M7.5 4.27l9 5.15'],
  note: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
  chat: ['M7.9 20A9 9 0 1 0 4 16.1L2 22z'],
  check: ['M20 6L9 17l-5-5'],
  x: ['M18 6L6 18', 'M6 6l12 12'],
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' })) svg.setAttribute(k, v);
  for (const part of ICONS[name] || []) {
    const el = document.createElementNS(NS, typeof part === 'string' ? 'path' : 'circle');
    if (typeof part === 'string') el.setAttribute('d', part);
    else { const [cx, cy, r] = part.circle; el.setAttribute('cx', cx); el.setAttribute('cy', cy); el.setAttribute('r', r); }
    svg.append(el);
  }
  return svg;
}
export const $ = (s, r = document) => r.querySelector(s);
export function mount(el) { $('#app').replaceChildren(el); }
export function toast(msg, ms = 2600) {
  const t = h('div.toast', msg); document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}
const asDate = (t) => (t?.toDate ? t.toDate() : t instanceof Date ? t : t ? new Date(t) : null);
export { asDate };
export const fmtTime = (t, secs = false) => { const d = asDate(t); return d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(secs ? { second: '2-digit' } : {}) }) : ''; };
export const fmtDur = (sec) => {
  if (sec == null || isNaN(sec)) return '–';
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(s).padStart(2, '0')}`;
};
// Snapshot docs -> plain objects; pending server timestamps read as "now" so screens update instantly.
export const docsOf = (s) => s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
export function download(name, text, type = 'text/csv') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
export const plural = (n, w, p = w + 's') => `${n} ${n === 1 ? w : p}`;

/** Plain-text lines naming a car for confirm boxes: identifier, customer, boxes, extras. */
export function orderSummary(o) {
  const boxes = [...(o.boxes || []), ...(o.spareBoxes || [])].map(String);
  return [`Identifier: ${o.reg || '–'}`, `Customer: ${o.customerName || '–'}`,
    boxes.length ? `${boxes.length === 1 ? 'Box' : 'Boxes'}: ${boxes.join(', ')}` : '',
    (o.extras || []).length ? `Extras: ${o.extras.join(', ')}` : ''].filter(Boolean).join('\n');
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Badge pop: replay a short scale-up bounce on a badge when its count goes up (CSS .pop). */
export function pop(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}

/** Number odometer: when the value under `key` changes, its digits roll from the old value to the new one.
 * Non-digits (" / ", "left", ":") stay as text. Settles to plain text afterwards so copy/paste and textContent read
 * normally. A re-render during the roll restarts it from the same old value. */
const odoPrev = new Map();
export function odometer(key, value) {
  const text = String(value);
  const now = Date.now(), rec = odoPrev.get(key);
  let from = null;
  if (rec && rec.text !== text) from = rec.text;
  else if (rec && rec.text === text && rec.from != null && now - rec.at < 900) from = rec.from;
  odoPrev.set(key, from != null ? { text, from, at: rec.text !== text ? now : rec.at } : { text, from: null, at: 0 });
  const wrap = h('span.odo', { 'aria-label': text });
  if (from == null || reducedMotion()) { wrap.textContent = text; return wrap; }
  const old = from.padStart(text.length).slice(-text.length);
  const strips = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!/\d/.test(ch)) { wrap.append(document.createTextNode(ch)); continue; }
    const start = /\d/.test(old[i]) ? +old[i] : 0;
    const strip = h('span.odo-strip', ...'0123456789'.split('').map((d) => h('span', d)));
    strip.style.transform = `translateY(${-start * 1.2}em)`;
    wrap.append(h('span.odo-col', { 'aria-hidden': 'true' }, strip));
    strips.push([strip, +ch]);
  }
  requestAnimationFrame(() => requestAnimationFrame(() => strips.forEach(([s, d]) => { s.style.transform = `translateY(${-d * 1.2}em)`; })));
  setTimeout(() => { if (wrap.isConnected) wrap.textContent = text; }, 1000);
  return wrap;
}
