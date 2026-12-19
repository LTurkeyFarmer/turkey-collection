// Pickup screen (iPad, landscape): front car big at the top, next two below, the full queue down the right.
// Border colour = how long the car has waited: blue idle (no cars), green < greenMins, amber < amberMins, red after.
// Pings when a new car is sent. "Loaded ✓" logs it and the queue moves up. Undo for mistakes.
import { h, mount, toast, fmtTime, fmtDur, asDate } from './ui.js';
import { watchQueue, watchSettings, completeOrder, undoComplete } from './data.js';
import { DEFAULT_GREEN_MINS, DEFAULT_AMBER_MINS } from './config.js';
import { topbar } from './chrome.js';

export function pickupView(ctx) {
  let queue = [], seen = null, green = DEFAULT_GREEN_MINS, amber = DEFAULT_AMBER_MINS, audio = null, wake = null;
  const recentDone = []; // [{id, reg, at}] this device only, for Undo
  const main = h('div.slots'), side = h('aside.queue'), countEl = h('span.qcount'), clock = h('span.clock'), undoBar = h('div.undobar');
  const root = h('div.pickup', topbar(ctx, 'Pickup', countEl, clock), h('div.board', main, side), undoBar);

  const age = (o) => (Date.now() - (asDate(o.checkinAt)?.getTime() || Date.now())) / 1000;
  const level = (o) => { const m = age(o) / 60; return m < green ? 'green' : m < amber ? 'amber' : 'red'; };

  function card(o, size, pos) {
    const extras = o.extras || [];
    return h(`div.pcard.sz-${size}`, { dataset: { id: o.id } },
      h('div.phead', h('span.pos', pos === 1 ? 'NOW' : `#${pos}`), h('span.preg', o.reg), h('span.elapsed', '')),
      h('div.pboxes',
        (o.boxes || []).map((b) => h('span.pbox', b)),
        (o.spareBoxes || []).map((b) => h('span.pbox.spare', b, h('small', 'spare'))),
        extras.map((e) => h('span.pextra', e))),
      h('div.pname', extras.length ? h('b', o.customerName || '') : o.customerName || '', o.address && size === 'large' ? h('span.small', ' · ' + o.address) : null),
      o.note && h('div.pnote', '📝 ', o.note),
      h('div.pfoot', h('span.small', 'In ' + fmtTime(o.checkinAt)),
        h('button.loaded', { onclick: (e) => done(o, e.currentTarget) }, size === 'small' ? '✓' : 'Loaded ✓')));
  }

  function render() {
    countEl.textContent = queue.length ? `${queue.length} waiting` : 'No cars waiting';
    main.replaceChildren(...(queue.length
      ? [card(queue[0], 'large', 1), queue[1] && card(queue[1], 'medium', 2), queue[2] && card(queue[2], 'small', 3)]
      : [h('div.idle', h('div.big-emoji', '🦃'), h('p', 'No cars waiting'), h('p.small', 'New cars appear here with a ping.'))]));
    side.replaceChildren(...[h('h2', 'Queue'),
      ...(queue.length ? queue.map((o, i) => h('div.qrow' + (i < 3 ? '.top' : ''), { dataset: { id: o.id } },
        h('span.qpos', i + 1), h('b.qreg', o.reg),
        h('span.qitems', [...(o.boxes || []), ...(o.spareBoxes || []), ...(o.extras || [])].join(', ')),
        h('span.qage', ''))) : [h('p.hint', 'Empty')]),
      recentDone.length ? h('div.recent', h('h2', 'Just loaded'), recentDone.slice(0, 5).map((r) => h('div.qrow.doneRow',
        h('b.qreg', r.reg), h('span.qitems', fmtTime(r.at)), h('button.sm.ghost', { onclick: () => undo(r) }, 'Undo')))) : null].filter(Boolean));
    tick();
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
  let undoTimer;
  function showUndo(r) {
    clearTimeout(undoTimer);
    undoBar.replaceChildren(h('span', `${r.reg} loaded`), h('button', { onclick: () => undo(r) }, 'Undo'));
    undoBar.classList.add('show');
    undoTimer = setTimeout(() => undoBar.classList.remove('show'), 12000);
  }
  async function undo(r) {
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
    h('div.big-emoji', '🔔'), h('h1', 'Pickup screen'),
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
