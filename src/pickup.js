// Pickup screen (iPad, landscape): front car big at the top, next two below (3 on the main area, off-centre to the
// right), the full queue as small cards down the right.
// Border colour = how long the car has waited: blue idle (no cars), green < greenMins, amber < amberMins, red after.
// Pings when a new car is sent. "Loaded ✓" logs it and the queue moves up. Undo for 12 s only (a wrong tap).
import { h, icon, mount, toast, fmtTime, fmtDur, asDate } from './ui.js';
import { watchQueue, watchSettings, completeOrder, undoComplete } from './data.js';
import { DEFAULT_GREEN_MINS, DEFAULT_AMBER_MINS } from './config.js';
import { topbar } from './chrome.js';

// "Baker, Hana" (stored by check-in) -> "BAKER, Hana". Older/manual names without a comma are shown as typed.
const pickupName = (n) => { const i = n.indexOf(','); return i > 0 ? n.slice(0, i).toUpperCase() + n.slice(i) : n; };

export function pickupView(ctx) {
  let queue = [], seen = null, green = DEFAULT_GREEN_MINS, amber = DEFAULT_AMBER_MINS, audio = null, wake = null;
  const recentDone = []; // [{id, reg, at}] this device only, for Undo
  const main = h('div.slots'), side = h('aside.queue'), countEl = h('span.qcount'), clock = h('span.clock'), undoBar = h('div.undobar');
  const root = h('div.pickup', topbar(ctx, 'Pickup', countEl, clock), h('div.board', main, side), undoBar);

  const age = (o) => (Date.now() - (asDate(o.checkinAt)?.getTime() || Date.now())) / 1000;
  const level = (o) => { const m = age(o) / 60; return m < green ? 'green' : m < amber ? 'amber' : 'red'; };

  // Perspective queue: each place back is smaller and narrower, like looking down a lane of cars.
  const SHOW = 3, SHRINK = 0.78;
  const seenMain = new Set(), seenSide = new Set();
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, k) => { e.target.style.setProperty('--d', `${k * 60}ms`); e.target.classList.add('in'); io.unobserve(e.target); });
  }, { root: side, threshold: 0.15 }) : null;
  function card(o, i) {
    const extras = o.extras || [], sc = SHRINK ** i;
    return h('div.pcard', { dataset: { id: o.id }, style: `--s:${sc.toFixed(3)};--w:${(100 - i * 12).toFixed(0)}%;z-index:${SHOW - i}` },
      h('div.pmain',
        h('div.phead', h('span.pos', i === 0 ? 'NOW' : `#${i + 1}`), h('span.preg', o.reg)),
        h('div.pboxes',
          (o.boxes || []).map((b) => h('span.pbox', b)),
          (o.spareBoxes || []).map((b) => h('span.pbox.spare', b, h('small', 'spare'))),
          extras.map((e) => h('span.pextra', e))),
        // Name only matters for extras (Beef, Lamb…), shown as SURNAME, First. No address. Notes on every card.
        extras.length > 0 && o.customerName && h('div.pname', pickupName(o.customerName)),
        o.note && h('div.pnote', icon('note'), o.note)),
      // Right column: timer + Loaded button, always visible however small the card.
      h('div.pside', h('span.elapsed', ''), i < 2 && h('span.small', 'In ' + fmtTime(o.checkinAt)),
        h('button.loaded', { 'aria-label': 'Loaded', onclick: (e) => done(o, e.currentTarget) }, i < 2 ? ['Loaded', icon('check')] : icon('check'))));
  }

  function render() {
    countEl.textContent = queue.length ? `${queue.length} waiting` : 'No cars waiting';
    main.replaceChildren(...(queue.length
      ? [...queue.slice(0, SHOW).map((o, i) => card(o, i)), queue.length > SHOW ? h('div.more-cars', `+${queue.length - SHOW} more`) : null].filter(Boolean)
      : [h('div.empty', h('div.big-icon', icon('box')), h('p', 'No cars waiting'), h('p.small', 'New cars appear here with a ping'))]));
    side.replaceChildren(...[h('h2', 'Queue'),
      ...(queue.length ? queue.map((o, i) => h('div.qrow' + (i < SHOW ? '.top' : ''), { dataset: { id: o.id } },
        h('div.qline', h('span.qpos', i + 1), h('b.qreg', o.reg), h('span.qage', '')),
        h('div.qitems',
          (o.boxes || []).map((b) => h('span.chip.box', b)),
          (o.spareBoxes || []).map((b) => h('span.chip.box.spare', b)),
          (o.extras || []).map((e) => h('span.chip.extra', e))))) : [h('p.hint', 'Empty')]),
      recentDone.length ? h('div.recent', h('h2', 'Just loaded'), recentDone.slice(0, 5).map((r) => h('div.qrow.doneRow',
        h('b.qreg', r.reg), h('span.qitems', fmtTime(r.at))))) : null].filter(Boolean));
    reveal(main.querySelectorAll('.pcard'), seenMain, false);
    reveal(side.querySelectorAll('.qrow[data-id]'), seenSide, true);
    tick();
  }

  // Scroll reveal, staggered (owner 21 Dec): a card fades/slides in the first time it appears — on opening the screen,
  // or when a new car arrives — one after another. Cards already shown never re-animate when the queue moves up.
  // Queue rows below the fold of the side list reveal as they scroll into view. Off for "reduce motion" (CSS).
  function reveal(els, seen, onScroll) {
    const ids = new Set(); let k = 0;
    for (const el of els) {
      const id = el.dataset.id; ids.add(id);
      if (seen.has(id)) continue;
      seen.add(id);
      el.classList.add('reveal');
      if (onScroll && io) { io.observe(el); continue; }
      el.style.setProperty('--d', `${k++ * 90}ms`);
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
    }
    for (const id of seen) if (!ids.has(id)) seen.delete(id);
  }

  // Every second: timers and colours only (no rebuild, so taps are never lost).
  function tick() {
    clock.textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const byId = new Map(queue.map((o) => [o.id, o]));
    for (const el of root.querySelectorAll('[data-id]')) {
      const o = byId.get(el.dataset.id); if (!o) continue;
      const lv = level(o);
      el.classList.remove('green', 'amber', 'red'); el.classList.add(lv);
      const t = el.querySelector('.elapsed, .qage'); if (t) t.textContent = fmtDur(age(o));
    }
    root.classList.remove('idle', 'green', 'amber', 'red');
    root.classList.add(queue.length ? level(queue[0]) : 'idle');
  }

  async function done(o, btn) {
    btn.disabled = true;
    try {
      await completeOrder(o.id, ctx.user);
      recentDone.unshift({ id: o.id, reg: o.reg, at: new Date() });
      recentDone.length = Math.min(recentDone.length, 10);
      showUndo(recentDone[0]);
    } catch (e) { btn.disabled = false; toast('Not saved: ' + e.message, 5000); }
  }
  const UNDO_MS = 12000;
  let undoTimer;
  function showUndo(r) {
    clearTimeout(undoTimer);
    undoBar.replaceChildren(h('span', `${r.reg} loaded`), h('button', { onclick: () => undo(r) }, 'Undo'));
    undoBar.classList.add('show');
    undoTimer = setTimeout(() => undoBar.classList.remove('show'), UNDO_MS);
  }
  // Undo only for a wrong tap while the car is still here (12 s bar). Once loaded and gone, Loaded is final (owner,
  // 19 Dec): disputes are recorded in Admin → Log, never by putting the car back in the queue.
  async function undo(r) {
    if (Date.now() - r.at > UNDO_MS) { undoBar.classList.remove('show'); return toast('Too late to undo — record it in Admin → Log', 5000); }
    try { await undoComplete(r.id); recentDone.splice(recentDone.indexOf(r), 1); undoBar.classList.remove('show'); toast(`${r.reg} back in the queue`); render(); }
    catch (e) { toast('Undo failed: ' + e.message, 5000); }
  }

  // Sound needs one tap first (iPad rule). Same tap keeps the screen awake.
  function ping() {
    if (!audio) return;
    const t0 = audio.currentTime;
    [[880, 0], [1320, 0.18]].forEach(([f, d]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.5, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.16);
      o.start(t0 + d); o.stop(t0 + d + 0.18);
    });
  }
  async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch {} }
  const onVis = () => { if (!document.hidden && audio) keepAwake(); };
  document.addEventListener('visibilitychange', onVis);
  const startOverlay = h('div.overlay', h('div.center',
    h('div.big-icon', icon('bell')), h('h1', 'Pickup screen'),
    h('p', 'Tap Start so this iPad can ping for new cars and stay awake.'),
    h('button.big', { onclick: () => {
      try { audio = new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); ping(); } catch {}
      keepAwake(); startOverlay.remove();
    } }, 'Start')));

  mount(root); root.append(startOverlay);
  render();
  const iv = setInterval(tick, 1000);
  const offs = [
    watchSettings((s) => { if (s) { green = s.greenMins || green; amber = s.amberMins || amber; tick(); } }),
    watchQueue((q) => {
      const ids = new Set(q.map((o) => o.id));
      if (seen && q.some((o) => !seen.has(o.id))) { ping(); setTimeout(ping, 700); }
      seen = ids; queue = q; render();
    }, (e) => toast(e.message, 5000)),
  ];
  return () => { clearInterval(iv); clearTimeout(undoTimer); document.removeEventListener('visibilitychange', onVis); wake?.release?.(); audio?.close?.(); offs.forEach((f) => f()); };
}
