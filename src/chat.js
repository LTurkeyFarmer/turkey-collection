// Team chat: a small tab on the left edge of every screen (check-in, pickup, admin). Tap to open, type, send; it
// closes again after sending. The tab flashes on other screens when someone else has posted. Today's messages only.
// For casual messages ("who wants a cuppa?") — cars still go through check-in, never through chat.
import { h, icon, toast, fmtTime, asDate, pop } from './ui.js';
import { demo, watchChat, sendChat } from './data.js';

const SEEN = 'turkey-chat-seen'; // per device: time of the newest message this person has looked at

export function mountChat(user) {
  // Demo: every tab is the same "user", so give each tab its own id so the flash can be tried with two tabs.
  if (demo) {
    let id = sessionStorage.getItem('demo-chat-id');
    if (!id) { id = 'demo-' + Math.random().toString(36).slice(2, 7); sessionStorage.setItem('demo-chat-id', id); }
    user = { uid: id, displayName: 'Demo ' + (document.body.dataset.view || 'user') };
  }
  let msgs = [], open = false;
  const seenAt = () => +localStorage.getItem(SEEN) || 0;
  const time = (m) => asDate(m.at)?.getTime() || Date.now();
  const unread = () => msgs.filter((m) => m.uid !== user.uid && time(m) > seenAt()).length;

  const badge = h('span.chat-badge');
  let lastN = 0;
  const tab = h('button.chat-tab', { 'aria-label': 'Team chat', onclick: () => toggle() }, icon('chat'), h('span.chat-tablabel', 'Chat'), badge);
  const list = h('div.chat-list');
  const input = h('input.chat-input', { placeholder: 'Message the team', maxLength: 300, autocomplete: 'off', enterKeyHint: 'send',
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } else if (e.key === 'Escape') toggle(false); } });
  const sendBtn = h('button.chat-send', { onclick: () => send() }, 'Send');
  const panel = h('aside.chat-panel', { hidden: true },
    h('div.chat-head', h('b', 'Team chat'), h('span.small', 'today'), h('button.link.chat-close', { onclick: () => toggle(false), 'aria-label': 'Close chat' }, icon('x'))),
    list, h('div.chat-form', input, sendBtn));
  const root = h('div.chat', tab, panel);
  document.body.append(root);

  function markSeen() { if (msgs.length) localStorage.setItem(SEEN, String(Math.max(seenAt(), ...msgs.map(time)))); }
  function render() {
    list.replaceChildren(...(msgs.length ? msgs.map((m) => h('div.chat-msg' + (m.uid === user.uid ? '.mine' : ''),
      h('div.chat-meta', m.uid === user.uid ? 'You' : (m.name || 'Someone').split(' ')[0], ' · ', fmtTime(asDate(m.at) || new Date())),
      h('div.chat-text', m.text)))
      : [h('p.hint', 'No messages today.')]));
    if (open) list.scrollTop = list.scrollHeight;
    if (open) markSeen();
    const n = unread();
    if (n > lastN) pop(badge);
    lastN = n;
    badge.textContent = n ? String(n) : '';
    tab.classList.toggle('flash', n > 0 && !open);
  }
  function toggle(to = !open) {
    open = to; panel.hidden = !open; root.classList.toggle('open', open);
    if (open) { render(); setTimeout(() => input.focus(), 0); } else { input.blur(); render(); }
  }
  async function send() {
    const text = input.value.trim();
    if (!text) return;
    sendBtn.disabled = true;
    try { await sendChat(text, user); input.value = ''; toggle(false); toast('Sent'); }
    catch (e) { toast('Not sent: ' + e.message, 5000); }
    finally { sendBtn.disabled = false; }
  }
  // If the chat rules haven't been published yet, the listener is refused: hide the tab rather than nag.
  let off = () => {};
  try { off = watchChat((m) => { msgs = m; root.hidden = false; render(); }, () => { root.hidden = true; }); } catch (e) { root.hidden = true; console.error('chat', e); }
  const onKey = (e) => { if (open && !root.contains(e.target)) toggle(false); }; // tap elsewhere closes it
  document.addEventListener('pointerdown', onKey);
  return () => { off(); document.removeEventListener('pointerdown', onKey); root.remove(); };
}
