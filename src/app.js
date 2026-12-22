import { doc, getDoc, setDoc, onSnapshot, serverTimestamp, disableNetwork, enableNetwork } from 'firebase/firestore';
import { db, configured, signIn, logOut, onUser, emulator, useGoogleButton, renderGoogleButton } from './fb.js';
import { h, icon, mount, toast, $ } from './ui.js';
import { acceptOwnership, declineOwnership } from './data-fire.js';
import { demo, watchSettings } from './data.js';
import { DEFAULT_GREEN_MINS, DEFAULT_AMBER_MINS } from './config.js';
import { checkinView } from './checkin.js';
import { pickupView } from './pickup.js';
import { adminView } from './admin.js';
import { mountChat } from './chat.js';
import { mountAdminAlerts } from './alerts.js';

const VIEWS = { checkin: checkinView, pickup: pickupView, admin: adminView };
const LABEL = { checkin: 'Check-in', pickup: 'Pickup', admin: 'Admin' };
const ROLE_VIEWS = { admin: ['admin', 'checkin', 'pickup'], checkin: ['checkin'], pickup: ['pickup'] };
let cleanup = [], viewCleanup = null;
const reset = () => { cleanup.forEach((f) => f()); cleanup = []; viewCleanup?.(); viewCleanup = null; };
// The browser's harmless "ResizeObserver loop…" notice (charts redraw to their width) is not an error worth a toast.
window.addEventListener('error', (e) => { if (!/ResizeObserver loop/i.test(e.message || '')) toast(e.message); });
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'Something went wrong'));

// iPads/phones pause pages in the background; force a fresh connection on return so the queue catches up.
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!demo && hiddenAt && Date.now() - hiddenAt > 15_000) { try { await disableNetwork(db); await enableNetwork(db); } catch {} }
});
window.addEventListener('online', () => { if (!demo) enableNetwork(db).catch(() => {}); });

// Self-update onto a new deploy (GitHub Pages caches files ~10 min). Never mid-way through using the screen.
const SCROLL_KEY = 'turkey-scroll';
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
async function checkForUpdate() {
  if (BUILD === 'dev' || emulator) return;
  try {
    const { v } = await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    if (!v || v === BUILD || sessionStorage.getItem('reloadedFor') === v) return;
    sessionStorage.setItem('reloadedFor', v);
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ hash: location.hash, y: window.scrollY })); // come back to the same place
    const q = new URLSearchParams(location.search); q.set('v', v);
    location.replace(location.pathname + '?' + q + location.hash);
  } catch {}
}
checkForUpdate();
setInterval(checkForUpdate, 5 * 60_000);

// After a self-update reload, put the page back where it was (owner 22 Dec: admin kept jumping to the top). The screen
// fills in as data arrives, so wait (up to 15 s) until it is tall enough; give up if the user scrolls first.
(function restoreScroll() {
  let saved; try { saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY)); } catch {}
  sessionStorage.removeItem(SCROLL_KEY);
  if (!saved || !saved.y || saved.hash !== location.hash) return;
  const until = Date.now() + 15000;
  const tick = () => {
    if (window.scrollY > 0 && window.scrollY !== saved.y) return; // they've moved: leave it
    if (document.documentElement.scrollHeight - window.innerHeight >= saved.y) { window.scrollTo(0, saved.y); if (Math.abs(window.scrollY - saved.y) < 2 && Date.now() > until - 13000) return; }
    if (Date.now() < until) setTimeout(tick, 200);
  };
  setTimeout(tick, 200);
})();

const screen = (title, ...body) => h('main.center', h('img.logo-img', { src: 'logo.jpg', alt: 'Lydiard Turkeys' }), h('h1', title), ...body);

/** Shows the right page for this person's role; admins can switch with the nav links (#admin/#checkin/#pickup). */
function startRouting(user, role) {
  const allowed = ROLE_VIEWS[role] || [];
  // TEST MODE stripe on every screen while test mode is on (live).
  cleanup.push(watchSettings((s) => document.body.classList.toggle('test-mode', !!s?.testMode), () => {}));
  const show = () => {
    let v = location.hash.replace('#', '').split('/')[0];
    if (!allowed.includes(v)) v = allowed[0];
    viewCleanup?.(); viewCleanup = null;
    document.body.dataset.view = v;
    const ctx = {
      user, role, isAdmin: role === 'admin',
      nav: () => (allowed.length > 1 ? h('nav.views', allowed.map((x) => h('a', { href: '#' + x, className: x === v ? 'on' : '' }, LABEL[x]))) : null),
      signOut: demo ? null : () => logOut(),
    };
    viewCleanup = VIEWS[v](ctx);
  };
  window.addEventListener('hashchange', show);
  cleanup.push(() => window.removeEventListener('hashchange', show));
  show();
  // Team chat tab on every screen. A chat problem must never stop check-in/pickup/admin from opening.
  try { cleanup.push(mountChat(user)); } catch (e) { console.error('chat', e); }
  // Admins: big banner when check-in reports a customer not on the list. Also must never block a screen.
  if (role === 'admin') try { cleanup.push(mountAdminAlerts(user)); } catch (e) { console.error('alerts', e); }
}

if (demo) {
  document.body.classList.add('demo-mode');
  startRouting({ uid: 'demo', displayName: 'Demo user' }, 'admin');
} else if (!configured) {
  mount(screen('Turkey Collection is nearly ready',
    h('p', 'The Firebase settings have not been added yet (src/config.js). See docs/SETUP.md.'),
    h('p', h('a', { href: '?demo' }, 'Try the demo instead'))));
} else {
  onUser(async (user) => {
    reset();
    if (!user) {
      mount(screen('Turkey Collection',
        h('p', 'Sign in with Google to open check-in, pickup or admin.'),
        useGoogleButton ? googleBtn()
          : h('button.big', { onclick: () => signIn().catch((e) => toast(e.code === 'auth/popup-blocked' ? 'Please allow pop-ups and try again' : e.message)) }, 'Sign in with Google'),
        emulator && h('p.small', 'EMULATOR')));
      return;
    }
    let step = 'reading the app settings';
    mount(screen('Loading…', h('p.small', `Version ${BUILD}`)));
    // Watchdog: if no screen has replaced "Loading…" after 20 s, say where it got stuck.
    const watchdog = setTimeout(() => loadFailed({ code: 'timeout', message: `No answer after 20 seconds while ${step}.` }), 20_000);
    cleanup.push(() => clearTimeout(watchdog));
    const ready = () => clearTimeout(watchdog);
    let settings;
    try { settings = await getDoc(doc(db, 'settings/app')); } catch (e) { loadFailed(e); return; }
    if (!settings.exists()) { ready(); return claimScreen(user); }
    const wasOwner = settings.data().ownerUid === user.uid;
    // Live: reload if ownership moves to/from this person; show an ownership offer made to them.
    cleanup.push(onSnapshot(doc(db, 'settings/app'), (s2) => {
      const d = s2.data() || {};
      if ((d.ownerUid === user.uid) !== wasOwner) { location.reload(); return; }
      offerOverlay(user, d);
    }, () => {}));
    const go = (role) => { step = 'opening the ' + (LABEL[role] || role) + ' screen'; try { startRouting(user, role); ready(); } catch (e) { loadFailed(e); } };
    if (wasOwner) { go('admin'); return; }
    step = 'checking your staff access';
    // Staff (live: approval, role change or removal applies straight away) or waiting to be let in.
    // undefined = nothing shown yet. Must not start as null: a person not yet let in has role null, and
    // null === null would skip the join request and leave them on "Loading…" (bug until 19 Dec).
    let shownRole;
    cleanup.push(onSnapshot(doc(db, 'staff', user.uid), async (s) => {
      const role = s.exists() ? s.data().role : null;
      if (role === shownRole) return;
      if (shownRole) { location.reload(); return; }
      shownRole = role;
      if (role) { go(role); return; }
      step = 'sending your request to join';
      try {
        await setDoc(doc(db, 'requests', user.uid), { name: (user.displayName || 'New person').slice(0, 100), at: serverTimestamp() });
      } catch (e) { loadFailed(e); return; }
      ready();
      mount(screen(`Hi ${user.displayName?.split(' ')[0] || 'there'}`,
        h('p', 'An admin needs to let you in and choose your job (check-in or pickup).'),
        h('p', 'Tell them you have signed in. This page changes by itself once they have.'),
        h('button.link', { onclick: logOut }, 'Sign out')));
    }, (e) => { if (shownRole) toast(e.message); else loadFailed(e); }));
  });
}

// Never leave someone stuck on "Loading…": say what went wrong and give a way out.
function loadFailed(e) {
  cleanup.forEach((f) => f()); cleanup = [];
  const code = e?.code || '';
  const why = code === 'timeout'
    ? 'The database did not answer. Try again; if it keeps happening, send the Details line below.'
    : code === 'permission-denied'
    ? 'The database refused access. The owner may need to publish the latest rules (Firebase console → Firestore → Rules → Publish).'
    : code === 'unavailable' || !navigator.onLine
      ? 'No connection to the database. Check signal or Wi-Fi, then try again.'
      : 'Something went wrong while loading.';
  mount(screen('Could not load',
    h('p', why),
    h('p.small', `Details: ${code ? code + ' — ' : ''}${e?.message || e} (version ${BUILD}, ${navigator.onLine ? 'online' : 'offline'})`),
    h('button.big', { onclick: () => location.reload() }, 'Try again'),
    h('button.link', { onclick: logOut }, 'Sign out')));
}

function googleBtn() {
  const el = h('div.gbtn', h('p.small', 'Loading Google sign-in…'));
  renderGoogleButton(el, (e) => toast(e.message)).then(() => el.querySelector('p.small')?.remove()).catch((e) => el.replaceChildren(h('p.warn', e.message)));
  return h('div', el, h('p.small', 'Opened from WhatsApp? If sign-in fails, tap ⋯ / Share and choose "Open in Safari" or "Open in Chrome".'));
}

function claimScreen(user) {
  mount(screen('Set up Turkey Collection',
    h('p', 'Nobody runs this app yet. If you are the owner, press the button. You will be the admin who uploads the customer list and lets staff in.'),
    h('p.warn', 'Staff: do NOT press this. Ask the owner to set it up first.'),
    h('button.big', {
      onclick: async () => {
        if (!confirm(`Make ${user.displayName || 'this account'} the owner of Turkey Collection? This cannot be changed from the app.`)) return;
        await setDoc(doc(db, 'settings/app'), { ownerUid: user.uid, ownerName: (user.displayName || '').slice(0, 100), claimedAt: serverTimestamp(), greenMins: DEFAULT_GREEN_MINS, amberMins: DEFAULT_AMBER_MINS, testMode: true });
        location.reload();
      },
    }, "I'm the owner — set it up"),
    h('button.link', { onclick: logOut }, 'Sign out')));
}

// Someone offered this person ownership (Admin → Settings → Hand over). They must accept, signed in as themselves.
function offerOverlay(user, d) {
  $('#offer')?.remove();
  if (d.pendingOwnerUid !== user.uid) return;
  const at = d.pendingAt?.toDate?.();
  if (at && Date.now() - at.getTime() > 7 * 86400000) return; // expired
  const box = h('div.overlay', { id: 'offer' }, h('div.center',
    h('div.big-icon', icon('key')), h('h1', 'Become the owner?'),
    h('p', `${d.ownerName || 'The current owner'} wants to hand Turkey Collection over to you (${user.displayName || 'this account'}).`),
    h('p.small', 'The owner is the top admin: uploads the customer list, lets staff in, and can hand ownership on later. Only accept if you expected this.'),
    h('button.big', { onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await acceptOwnership(user, d); toast('You are now the owner'); setTimeout(() => location.reload(), 800); }
      catch (err) { toast('Could not accept: ' + err.message, 6000); e.currentTarget.disabled = false; }
    } }, 'Accept — make me the owner'),
    h('button.link', { onclick: () => declineOwnership().then(() => box.remove()) }, 'Decline')));
  document.body.append(box);
}
