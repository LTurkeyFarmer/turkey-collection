import { doc, getDoc, setDoc, onSnapshot, serverTimestamp, disableNetwork, enableNetwork } from 'firebase/firestore';
import { db, configured, signIn, logOut, onUser, emulator, useGoogleButton, renderGoogleButton } from './fb.js';
import { h, mount, toast } from './ui.js';
import { demo } from './data.js';
import { DEFAULT_GREEN_MINS, DEFAULT_AMBER_MINS } from './config.js';
import { checkinView } from './checkin.js';
import { pickupView } from './pickup.js';
import { adminView } from './admin.js';

const VIEWS = { checkin: checkinView, pickup: pickupView, admin: adminView };
const LABEL = { checkin: 'Check-in', pickup: 'Pickup', admin: 'Admin' };
const ROLE_VIEWS = { admin: ['admin', 'checkin', 'pickup'], checkin: ['checkin'], pickup: ['pickup'] };
let cleanup = [], viewCleanup = null;
const reset = () => { cleanup.forEach((f) => f()); cleanup = []; viewCleanup?.(); viewCleanup = null; };
window.addEventListener('error', (e) => toast(e.message));
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'Something went wrong'));

// iPads/phones pause pages in the background; force a fresh connection on return so the queue catches up.
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!demo && hiddenAt && Date.now() - hiddenAt > 15_000) { try { await disableNetwork(db); await enableNetwork(db); } catch {} }
});
window.addEventListener('online', () => { if (!demo) enableNetwork(db).catch(() => {}); });

// Self-update onto a new deploy (GitHub Pages caches files ~10 min). Never mid-way through using the screen.
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
async function checkForUpdate() {
  if (BUILD === 'dev' || emulator) return;
  try {
    const { v } = await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    if (!v || v === BUILD || sessionStorage.getItem('reloadedFor') === v) return;
    sessionStorage.setItem('reloadedFor', v);
    const q = new URLSearchParams(location.search); q.set('v', v);
    location.replace(location.pathname + '?' + q + location.hash);
  } catch {}
}
checkForUpdate();
setInterval(checkForUpdate, 5 * 60_000);

const screen = (title, ...body) => h('main.center', h('img.logo-img', { src: 'logo.jpg', alt: 'Lydiard Turkeys' }), h('h1', title), ...body);

/** Shows the right page for this person's role; admins can switch with the nav links (#admin/#checkin/#pickup). */
function startRouting(user, role) {
  const allowed = ROLE_VIEWS[role] || [];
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
    mount(screen('Loading…'));
    const settings = await getDoc(doc(db, 'settings/app'));
    if (!settings.exists()) return claimScreen(user);
    if (settings.data().ownerUid === user.uid) { startRouting(user, 'admin'); return; }
    // Staff (live: approval, role change or removal applies straight away) or waiting to be let in.
    let shownRole = null;
    cleanup.push(onSnapshot(doc(db, 'staff', user.uid), async (s) => {
      const role = s.exists() ? s.data().role : null;
      if (role === shownRole) return;
      if (shownRole) { location.reload(); return; }
      shownRole = role;
      if (role) { startRouting(user, role); return; }
      await setDoc(doc(db, 'requests', user.uid), { name: (user.displayName || 'New person').slice(0, 100), at: serverTimestamp() });
      mount(screen(`Hi ${user.displayName?.split(' ')[0] || 'there'}`,
        h('p', 'An admin needs to let you in and choose your job (check-in or pickup).'),
        h('p', 'Tell them you have signed in. This page changes by itself once they have.'),
        h('button.link', { onclick: logOut }, 'Sign out')));
    }, (e) => toast(e.message)));
  });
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
        await setDoc(doc(db, 'settings/app'), { ownerUid: user.uid, claimedAt: serverTimestamp(), greenMins: DEFAULT_GREEN_MINS, amberMins: DEFAULT_AMBER_MINS });
        location.reload();
      },
    }, "I'm the owner — set it up"),
    h('button.link', { onclick: logOut }, 'Sign out')));
}
