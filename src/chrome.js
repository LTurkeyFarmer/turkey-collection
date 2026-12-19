// Shared top bar: logo, page title, page links (admins), sign out. Demo mode shows a banner.
import { h } from './ui.js';
import { demo } from './data.js';

export function topbar(ctx, title, ...extra) {
  return h('header.top',
    h('img.logo-sm', { src: 'logo.jpg', alt: '' }),
    h('h1', title),
    ...extra,
    ctx.nav(),
    ctx.signOut ? h('button.link', { onclick: ctx.signOut }, 'Sign out') : null,
    demo ? h('span.demo-tag', 'DEMO') : null);
}
