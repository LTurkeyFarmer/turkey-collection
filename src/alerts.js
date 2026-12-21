// Admin alert banner: "Customer not on the list" raised by check-in (which can't fix it). Shown across the top of
// every screen an admin has open, with a ping, until an admin taps "Dealt with". Deliberately big — not the chat.
import { h, toast, fmtTime, pop } from './ui.js';
import { watchOpenAlerts, resolveAlert } from './data.js';

export function mountAdminAlerts(user) {
  let alerts = [], seen = new Set(), audio = null, first = true;
  const bar = h('div.alertbar', { hidden: true, role: 'alert' });
  document.body.prepend(bar);
  // Browsers only allow sound after the person has touched the page: unlock on the first tap anywhere.
  const unlock = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} };
  document.addEventListener('pointerdown', unlock, { once: true });
  function ping() {
    if (!audio) return;
    const t0 = audio.currentTime;
    [[660, 0], [880, 0.2], [660, 0.4], [880, 0.6]].forEach(([f, d]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.5, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.17);
      o.start(t0 + d); o.stop(t0 + d + 0.18);
    });
  }
  const baseTitle = document.title;
  const seenAlerts = new Set();
  function render() {
    bar.hidden = !alerts.length;
    document.body.classList.toggle('has-alerts', alerts.length > 0);
    document.title = alerts.length ? `(${alerts.length}) Not on the list — ${baseTitle}` : baseTitle;
    const fresh = [];
    bar.replaceChildren(...alerts.map((a, i) => h('div.alertrow',
      (() => { const b = h('span.abadge', String(i + 1)); if (!seenAlerts.has(a.id)) { seenAlerts.add(a.id); fresh.push(b); } return b; })(),
      h('div.alerttext',
        h('b', 'Customer not on the list: '), h('span.alertname', a.name), a.reg ? [' · vehicle ', h('b.regtag', a.reg)] : null,
        h('div.small', `From check-in${a.byName ? ' (' + a.byName.split(' ')[0] + ')' : ''} at ${fmtTime(a.at)}. Assign them a spare, or tell check-in what to do.`)),
      h('button.alertdone', { onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await resolveAlert(a.id, user); } catch (x) { toast('Not saved: ' + x.message, 5000); e.currentTarget.disabled = false; }
      } }, 'Dealt with'))));
    fresh.forEach(pop);
    document.body.style.setProperty('--alertbar-h', alerts.length ? bar.offsetHeight + 'px' : '0px');
  }
  let off = () => {};
  try {
    off = watchOpenAlerts((list) => {
      const fresh = list.some((a) => !seen.has(a.id));
      list.forEach((a) => seen.add(a.id));
      alerts = list; render();
      if (fresh && (!first || list.length)) ping();
      first = false;
    }, () => { bar.hidden = true; }); // rules not published yet: stay quiet
  } catch (e) { console.error('alerts', e); }
  return () => { off(); bar.remove(); document.removeEventListener('pointerdown', unlock); document.title = baseTitle; document.body.classList.remove('has-alerts'); };
}
