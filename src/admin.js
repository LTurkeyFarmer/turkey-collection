// Admin: live dashboard, full log, customer list upload, staff, settings, WhatsApp export import.
import { h, icon, mount, toast, fmtTime, fmtDur, asDate, download, plural, orderSummary, pop } from './ui.js';
import {
  demo, resetDemo, assignSpare, setContacted, watchCustomers, saveCustomers, watchOrders, watchSettings, saveTimings, setTestMode, finishTesting, loadHistory, saveWhatsAppHistory, loadWaFixes, saveWaFix, saveSeasonDue, watchHours, saveDayHours, watchSeason, orderToPickup,
  completeOrder, addDispute, cancelOrder, restoreOrder, offerOwnership, cancelOwnershipOffer, watchStaff, watchRequests, letIn, setRole, removeStaff, rejectRequest,
} from './data.js';
import { parseCustomerRows, computeStats, pickupsFromChat, parseWhatsApp, rematch, hasItems, msgKey, matchFixes, toCSV, fullName } from './parse.js';
const parseWhatsAppText = (txt, n) => parseWhatsApp(txt)[n]?.text || '';
import { dashboard, yearsView, slotMins } from './dashboard.js';
import { topbar } from './chrome.js';
import { DEFAULT_GREEN_MINS, DEFAULT_AMBER_MINS } from './config.js';

const TABS = [['dash', 'Dashboard'], ['log', 'Log'], ['customers', 'Customers'], ['years', 'Tracker'], ['whatsapp', 'WhatsApp import'], ['staff', 'Staff'], ['settings', 'Settings']];
const ROLE_NAMES = { checkin: 'Check-in', pickup: 'Pickup', admin: 'Admin' };

export function adminView(ctx) {
  let tab = sessionStorage.getItem('adminTab') || 'dash';
  let customers = [], spares = [], meta = null, orders = [], settings = null, staff = [], requests = [], hours = {}, thisSeason = null;
  // Shop opening hours per date, shared by every admin (owner 23 Dec).
  const onHours = async (date, v) => { try { await saveDayHours(date, v); hours = { ...hours }; if (v) hours[date] = v; else delete hours[date]; render(); toast(v ? `${date}: open ${fmtMins(v.open)}–${fmtMins(v.close)}` : `${date}: opening hours cleared`); } catch (e) { toast('Not saved: ' + e.message, 6000); } };
  const fmtMins = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  let waResult = null, preview = null, history = null, historyLoading = false;
  // Live views show this year's data for the current mode: test check-ins while testing, real ones after.
  const shown = () => orders.filter((o) => !!o.test === !!settings?.testMode);
  const body = h('div.tabbody');
  const tabs = h('nav.tabs');
  // Laptop screen: full width, and a zoom the admin picks (kept per device). CSS zoom scales everything at once.
  const ZOOMS = [70, 80, 90, 100, 110, 125];
  const zoomNow = () => { const z = +localStorage.getItem('turkey-admin-zoom'); return ZOOMS.includes(z) ? z : 100; };
  const zoomSel = h('select.zoom', { title: 'Zoom', 'aria-label': 'Zoom', onchange: (e) => { localStorage.setItem('turkey-admin-zoom', e.target.value); applyZoom(); } },
    ZOOMS.map((z) => h('option', { value: z, selected: z === zoomNow() }, z + '%')));
  const root = h('div.app.admin', topbar(ctx, 'Admin', h('label.zoomlbl', 'Zoom ', zoomSel)), tabs, body);
  const applyZoom = () => { root.style.zoom = zoomNow() === 100 ? '' : String(zoomNow() / 100); };
  applyZoom();

  let lastReqs = 0;
  function renderTabs() {
    tabs.replaceChildren(...TABS.map(([k, label]) => h('button' + (k === tab ? '.on' : ''), { onclick: () => { tab = k; sessionStorage.setItem('adminTab', k); render(); } },
      label, k === 'staff' && requests.length ? h('span.dot', requests.length) : null)));
    if (requests.length > lastReqs) pop(tabs.querySelector('.dot'));
    lastReqs = requests.length;
  }
  function render() {
    renderTabs();
    // Keep the reader's place (owner 22 Dec: it kept jumping to the top). Live updates rebuild the tab; hold its old height
    // until the new content (charts draw a frame later) has laid out, then restore the scroll position.
    const scrollY = window.scrollY, keep = body.offsetHeight;
    body.style.minHeight = keep + 'px';
    body.replaceChildren(({ dash, log, customers: custTab, years, whatsapp, staff: staffTab, settings: settingsTab })[tab]());
    window.scrollTo(0, scrollY);
    requestAnimationFrame(() => requestAnimationFrame(() => { window.scrollTo(0, scrollY); body.style.minHeight = ''; }));
  }

  const dash = () => {
    const picks = rematch(shown().map(orderToPickup), customers, spares).filter((p) => p.source !== 'whatsapp' || hasItems(p));
    return h('div', settings?.testMode ? h('p.warnbox', 'Test mode: showing test check-ins only.') : null,
      !customers.length ? h('p.warnbox', picks.length
        ? 'No customer list yet: only cars, times and box numbers can be counted. Upload the list (Customers tab) and these pickups are matched to customers automatically.'
        : 'No customer list and no pickups yet. Either upload the list (Customers tab), or import the WhatsApp chat (WhatsApp import tab) and press "Save — count as collected" — a preview alone doesn\'t show here.') : null,
      dashboard(computeStats(customers, spares, picks, new Date(), slotMins()), { live: true, onSlot: () => render(), hours, onHours, boxesDue: thisSeason?.boxesDue || 0, onTracker: () => { tab = 'years'; sessionStorage.setItem('adminTab', tab); render(); window.scrollTo(0, 0); },
        green: settings?.greenMins || DEFAULT_GREEN_MINS, amber: settings?.amberMins || DEFAULT_AMBER_MINS,
        customers, contacted: meta?.contacted || {},
        onContacted: async (c, on) => { try { await setContacted(c.id, on, ctx.user); } catch (e) { toast('Not saved: ' + e.message, 5000); } },
        onAssignSpare: async (spare, a) => {
          await assignSpare(spare.box, a);
          toast(a ? `Box ${spare.box} reserved for ${a.customer ? fullName(a.customer) : [a.first, a.surname].filter(Boolean).join(' ')}` : `Box ${spare.box} is available again`);
        } }),
      h('div.row', h('button.ghost', { onclick: exportLog }, 'Download full log (CSV)')));
  };

  // Box detail for disputes: what each box on an order was, from the customer list (weights are per customer row;
  // spare turkeys have their own weight). Looked up from the current list — re-uploading the list changes it.
  function boxDetails(o) {
    const cust = customers.find((c) => c.id === o.customerId);
    const spare = new Map(spares.map((s) => [s.box, s]));
    return [...(o.boxes || []), ...(o.spareBoxes || [])].map((b) => {
      const s = spare.get(b);
      if (s) return { box: b, what: 'Spare turkey', boxed: s.weight ?? null, ordered: null };
      const owner = cust?.boxes.includes(b) ? cust : customers.find((c) => c.boxes.includes(b));
      return { box: b, what: owner ? (owner === cust ? 'Turkey' : `Turkey (on ${fullName(owner)}'s order)`) : 'Not on the list',
        boxed: owner?.weightBoxed ?? null, ordered: owner?.weightOrdered ?? null, shared: owner ? owner.boxes.length > 1 : false };
    });
  }
  const kgs = (v) => (v != null ? `${Math.round(v * 10) / 10} kg` : '–');

  function exportLog() {
    const rows = [['Checked in', 'Vehicle', 'Customer', 'Address', 'Boxes', 'Box weights (boxed / ordered)', 'Spare boxes', 'Extras', 'Note', 'Status',
      'Marked loaded at', 'Wait (min)', 'Checked in by', 'Pickup screen signed in as', 'Cancelled at', 'Disputes']];
    for (const o of shown()) {
      const a = asDate(o.checkinAt), d = asDate(o.doneAt), x = asDate(o.cancelledAt);
      const w = boxDetails(o).map((b) => `${b.box}: ${kgs(b.boxed)}${b.ordered != null ? ' / ' + kgs(b.ordered) : ''}${b.what !== 'Turkey' ? ' (' + b.what + ')' : ''}`).join('; ');
      rows.push([a?.toLocaleString('en-GB'), o.reg, o.customerName, o.address, (o.boxes || []).join(' '), w, (o.spareBoxes || []).join(' '), (o.extras || []).join(' '),
        o.note, o.status, d?.toLocaleString('en-GB') || '', a && d ? ((d - a) / 60000).toFixed(1) : '', o.checkinName, o.doneName || '', x?.toLocaleString('en-GB') || '',
        (o.disputes || []).map((t) => [t.returned && 'brought back ' + t.returned, t.given && 'given ' + t.given, t.note].filter(Boolean).join(', ')).join('; ')]);
    }
    download(`collection-log-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows));
  }

  const log = () => {
    const mine = shown();
    if (!mine.length) return h('p.hint', settings?.testMode ? 'No test check-ins yet.' : 'No cars checked in yet.');
    const list = [...mine].reverse();
    return h('div', h('div.row', h('button.ghost.sm', { onclick: exportLog }, 'Download (CSV)'), h('span.small', plural(mine.length, 'car'), settings?.testMode ? ' (test)' : ''),
      h('span.small', ' · tap a row for box weights and who did what')),
      h('table.tbl.log', h('thead', h('tr', ['In', 'Vehicle', 'Customer', 'Items', 'Status', 'Wait', ''].map((x) => h('th', x)))),
        h('tbody', list.flatMap((o) => {
          const a = asDate(o.checkinAt), d = asDate(o.doneAt);
          const open = openLog.has(o.id);
          const toggle = (e) => { if (e.target.closest('button')) return; open ? openLog.delete(o.id) : openLog.add(o.id); render(); };
          return [h('tr.logrow' + (o.status === 'cancelled' ? '.cancelled' : '') + (open ? '.open' : ''), { onclick: toggle },
            h('td', fmtTime(a, true)), h('td', h('b', o.reg)), h('td', o.customerName, o.note ? h('div.small.noteline', icon('note'), o.note) : null),
            h('td', [...(o.boxes || []), ...(o.spareBoxes || []).map((b) => b + ' (spare)'), ...(o.extras || [])].join(', ')),
            h('td', o.status === 'done' ? `Loaded ${fmtTime(d)}` : o.status === 'queued' ? 'Waiting' : 'Cancelled'),
            h('td', d ? fmtDur((d - a) / 1000) : o.status === 'queued' ? fmtDur((Date.now() - a) / 1000) : ''),
            h('td.actions',
              o.status === 'queued' && [h('button.sm', { onclick: () => completeOrder(o.id, ctx.user) }, 'Loaded'), h('button.sm.ghost', { onclick: () => confirm(`Cancel this check-in? The car is still waiting to be loaded.\n\n${carLabel(o)}\n\nIt disappears from the pickup screen. You can restore it from here.`) && cancelOrder(o.id, ctx.user) }, 'Cancel')],
              o.status === 'done' && (o.disputes || []).length ? h('span.badge.pay', 'Dispute') : null,
              o.status === 'cancelled' && h('button.sm.ghost', { onclick: () => restoreOrder(o.id) }, 'Restore'))),
            open && logDetail(o)];
        }))));
  };
  // Confirm boxes spell out the car: the identifier typed at check-in (e.g. "HDC") means nothing on its own.
  const carLabel = (o) => orderSummary(o);
  // Loaded is final: the car has gone with what it was given. A later dispute (usually the wrong box picked up) is
  // recorded here: the box brought back goes back to stock (it was never marked collected), the box they should have
  // had is the one on the order, already counted as collected — so the record needs no change, only this note.
  function disputeBox(o) {
    const list = (o.disputes || []).map((d) => h('li', `${asDate(d.at)?.toLocaleString('en-GB') || ''}: `,
      d.returned ? `brought back box ${d.returned} (back in stock)` : '', d.returned && d.given ? ', ' : '', d.given ? `given box ${d.given}` : '',
      d.note ? ` — ${d.note}` : '', d.name ? ` (${d.name})` : ''));
    const ret = h('input', { placeholder: 'Box brought back', maxLength: 12 }), giv = h('input', { placeholder: 'Box given now', maxLength: 12 });
    const note = h('input', { placeholder: 'What happened', maxLength: 300 });
    const form = h('div.dispute', h('b', 'Record a dispute'),
      h('p.small', 'For a car that left with the wrong box and came back. The box brought back goes back in stock; the box given should be the one on their order.'),
      h('div.row', ret, giv), note,
      h('button.sm', { onclick: async () => {
        if (!ret.value.trim() && !giv.value.trim() && !note.value.trim()) return toast('Fill in at least one box or what happened');
        try { await addDispute(o.id, { returned: ret.value.trim(), given: giv.value.trim(), note: note.value.trim() }, ctx.user); toast('Dispute recorded'); }
        catch (e) { toast('Not saved: ' + e.message, 5000); }
      } }, 'Save'));
    return h('div', list.length ? h('div', h('b', 'Disputes'), h('ul', list)) : null, form);
  }
  const openLog = new Set(); // expanded rows survive live refreshes
  function logDetail(o) {
    const a = asDate(o.checkinAt), d = asDate(o.doneAt), x = asDate(o.cancelledAt);
    const when = (t) => (t ? t.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
    const bd = boxDetails(o);
    return h('tr.logdetail', h('td', { colSpan: 7 },
      h('table.tbl.inner', h('thead', h('tr', h('th', 'Box'), h('th', 'What'), h('th', 'Boxed'), h('th', 'Ordered'))),
        h('tbody', bd.length ? bd.map((b) => h('tr', h('td', h('span.chip.box', b.box)), h('td', b.what), h('td.num', kgs(b.boxed)), h('td.num', kgs(b.ordered))))
          : [h('tr', h('td', { colSpan: 4 }, 'No boxes'))])),
      bd.some((b) => b.shared) ? h('p.small', 'Weights come from the customer list, one weight per customer, so a customer with several boxes shows the same weight on each.') : null,
      (o.extras || []).length ? h('p', h('b', 'Extras: '), o.extras.join(', ')) : null,
      o.address ? h('p', h('b', 'Address: '), o.address) : null,
      o.note ? h('p', h('b', 'Note: '), o.note) : null,
      h('p.small',
        `Checked in ${when(a)}${o.checkinName ? ' by ' + o.checkinName : ''}.`,
        d ? ` Marked loaded on the pickup screen ${when(d)}${o.doneName ? ' (signed in there: ' + o.doneName + ')' : ''}, wait ${fmtDur((d - a) / 1000)}.` : '',
        x ? ` Cancelled ${when(x)}.` : ''),
      o.status === 'done' ? disputeBox(o) : null,
      h('p.small', 'Box details are read from the customer list as it is now; re-uploading the list changes them. The pickup screen name is whoever is signed in on the iPad, not necessarily who loaded the car.')));
  }

  async function readSheet(file) {
    if (/\.csv$/i.test(file.name)) {
      const text = await file.text();
      return text.replace(/\r/g, '').split('\n').map((line) => {
        const out = []; let cur = '', q = false;
        for (let i = 0; i < line.length; i++) {
          const c = line[i];
          if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
          else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
        }
        out.push(cur); return out;
      });
    }
    const { default: readXlsx } = await import('read-excel-file');
    return readXlsx(file);
  }

  const custTab = () => {
    const input = h('input', { type: 'file', accept: '.xlsx,.csv', onchange: async () => {
      const f = input.files[0]; if (!f) return;
      try { preview = { ...parseCustomerRows(await readSheet(f)), fileName: f.name }; } catch (e) { preview = null; toast(e.message, 6000); }
      render();
    } });
    const live = orders.filter((o) => o.status !== 'cancelled').length;
    return h('div',
      meta ? h('p', h('b', plural(meta.count, 'customer')), `, ${plural(customers.reduce((a, c) => a + c.boxes.length, 0), 'box', 'boxes')}, ${plural(spares.length, 'spare')} — from "${meta.fileName}", uploaded ${fmtTime(meta.uploadedAt)}${meta.uploadedBy ? ' by ' + meta.uploadedBy : ''}.`)
        : h('p.warn', 'No customer list uploaded yet.'),
      h('section.card', h('h3', 'Upload / replace the customer list'),
        h('p.small', 'Excel (.xlsx) or CSV. Needs columns Name, Surname, Address and one or more "Box Number" columns. Numbers are boxes; words like Beef or Lamb are extras. Rows named "Spare" are spare boxes.'),
        input,
        preview && h('div.preview',
          h('p', h('b', `${plural(preview.customers.length, 'customer')}, ${plural(preview.customers.reduce((a, c) => a + c.boxes.length, 0), 'box', 'boxes')}, ${plural(preview.spares.length, 'spare')}`)),
          preview.problems.length ? h('div.warnbox', h('b', `${plural(preview.problems.length, 'problem')} — fix in the spreadsheet if they matter:`), h('ul', preview.problems.slice(0, 30).map((p) => h('li', p)))) : h('p', '✓ No problems found.'),
          live ? h('p.warn', `${plural(live, 'car')} already checked in. Replacing the list keeps them, matched by spreadsheet row — only replace if rows have not moved.`) : null,
          h('div.row', h('button', { onclick: async () => {
            if (!confirm(`Replace the customer list with ${preview.customers.length} customers from "${preview.fileName}"?`)) return;
            try { await saveCustomers(preview, preview.fileName, ctx.user); toast('Customer list saved'); preview = null; render(); } catch (e) { toast('Not saved: ' + e.message, 6000); }
          } }, 'Save this list'), h('button.ghost', { onclick: () => { preview = null; render(); } }, 'Cancel')))),
      customers.length ? h('details', h('summary', 'Show the list'),
        h('table.tbl', h('thead', h('tr', ['Name', 'Address', 'Boxes', 'Extras'].map((x) => h('th', x)))),
          h('tbody', customers.map((c) => h('tr', h('td', fullName(c)), h('td', c.address), h('td', c.boxes.join(', ')), h('td', c.extras.join(', ')))),
            spares.map((s) => h('tr.spare', h('td', 'Spare'), h('td', s.weight ? s.weight + ' kg' : ''), h('td', s.box), h('td', '')))))) : null);
  };

  const years = () => {
    if (!history && !historyLoading) {
      historyLoading = true;
      loadHistory().then((h2) => { history = h2; historyLoading = false; render(); }).catch((e) => { historyLoading = false; toast(e.message, 6000); });
    }
    if (!history) return h('p.hint', 'Loading every year…');
    return h('div', h('div.row', h('button.ghost.sm', { onclick: () => { history = null; render(); } }, 'Refresh')),
      yearsView(history, { hours, onHours,
        onImport: () => { tab = 'whatsapp'; sessionStorage.setItem('adminTab', tab); render(); window.scrollTo(0, 0); },
        onSetDue: async (year, n) => {
          try { await saveSeasonDue(year, n); history.seasons = { ...history.seasons, [year]: { ...(history.seasons[year] || {}), year, boxesDue: n, manual: true } }; render(); toast(`${year}: ${n} boxes ordered`); }
          catch (e) { toast('Not saved: ' + e.message, 6000); }
        },
      }));
  };

  const whatsapp = () => {
    const input = h('input', { type: 'file', accept: '.zip,.txt', onchange: async () => {
      const f = input.files[0]; if (!f) return;
      try {
        let txt;
        if (/\.zip$/i.test(f.name)) {
          const { unzipSync, strFromU8 } = await import('fflate');
          const files = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (x) => /\.txt$/i.test(x.name) });
          const name = Object.keys(files)[0];
          if (!name) throw new Error('No chat text file in that zip. Export with "Without media".');
          txt = strFromU8(files[name]);
        } else txt = await f.text();
        // Corrections are remembered per message (time + sender + original text), so re-uploading the export — or a
        // longer one later in the day — keeps them (owner 22 Dec).
        const msgs = parseWhatsApp(txt);
        const years = msgs.map((m) => m.at.getFullYear());
        const year = years.length ? Math.max(...years) : new Date().getFullYear(), test = !!settings?.testMode;
        const saved = await loadWaFixes(year, test);
        const keys = msgs.map(msgKey);
        waResult = { name: f.name, txt, msgs, keys, year, test, saved };
      } catch (e) { toast(e.message, 6000); }
      render();
    } });
    // A previous year's chat (owner 22 Dec: "previous years upload") is never matched to this year's list — box numbers
    // change every year. It's saved by box number only, for the Tracker; this year's dashboard ignores other years.
    const pastYear = !!waResult && waResult.year < new Date().getFullYear();
    const waCust = pastYear ? [] : customers, waSpares = pastYear ? [] : spares;
    const matched = waResult ? matchFixes(waResult.msgs, waResult.saved) : { fixes: {}, moved: {} };
    const fixesByN = matched.fixes;
    const r = waResult && { ...waResult, fixes: fixesByN, remembered: Object.keys(fixesByN).length, moved: Object.keys(matched.moved).length,
      pickups: pickupsFromChat(waResult.txt, waCust, waSpares, fixesByN) };
    const issues = r ? r.pickups.filter((p) => p.issues.length) : [];
    const corrected = r ? r.pickups.filter((p) => p.edited && !p.issues.length) : [];
    const skipped = r ? Object.entries(r.fixes).filter(([, f]) => f.skip).map(([n]) => +n) : [];
    const fix = (n, f) => {
      const k = waResult.keys[n], m = waResult.msgs[n];
      if (f) f = { ...f, at: +m.at, sender: m.sender || '', orig: m.text.slice(0, 300) }; // lets it follow a later WhatsApp edit
      for (const [k2, f2] of Object.entries(waResult.saved)) if (k2 !== k && f2.at === +m.at && (f2.sender || '') === (m.sender || '')) { delete waResult.saved[k2]; saveWaFix(waResult.year, waResult.test, k2, null).catch(() => {}); }
      if (f) waResult.saved[k] = f; else delete waResult.saved[k];
      render();
      saveWaFix(waResult.year, waResult.test, k, f || null).catch((e) => toast('Correction not remembered: ' + e.message, 6000));
    };
    // A message to check: correct the text and Re-read, accept it as it is, or mark it Not a pickup (owner 22 Dec).
    const issueRow = (p) => {
      const inp = h('input.wafix', { value: p.text, 'aria-label': 'Message text' });
      const use = () => fix(p.n, { text: inp.value.trim() });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') use(); });
      return h('tr', h('td', fmtTime(p.at, true)),
        h('td', inp, p.edited ? h('div.small', `Was: ${p.original}`) : null),
        h('td', p.issues.join('; ')),
        h('td.wabtns', h('button.sm', { onclick: use }, 'Use this text'),
          (p.boxes.length || p.spareBoxes.length || p.extras.length) ? h('button.sm.ghost', { onclick: () => fix(p.n, { ...(fixesByN[p.n] || {}), ok: true }) }, 'OK as is') : null,
          h('button.sm.ghost', { onclick: () => fix(p.n, { skip: true }) }, 'Not a pickup')));
    };
    return h('div',
      h('section.card', h('h3', 'Import a WhatsApp chat export'),
        h('p.small', 'The fallback if the group chat was used instead of this app. In WhatsApp on a phone: open the group → tap its name → Export chat → Without media. Send the .zip here. First it only shows the stats below; nothing changes until you press Save.'),
        input),
      r && h('div',
        h('p', h('b', r.name), `: ${plural(r.pickups.length, 'message')} read.`, r.remembered ? ` ${plural(r.remembered, 'correction')} remembered from earlier uploads${r.moved ? ` (${r.moved} on messages edited in WhatsApp since)` : ''}.` : ''),
        pastYear ? h('p.warnbox', `A ${waResult.year} chat: counted by box number only (this year's customer list is not used), saved to the Tracker for comparing years. It does not change this year's dashboard.`) : null,
        !pastYear && !customers.length ? h('p.warnbox', 'No customer list loaded: cars, times and box numbers are counted now. Save, then upload the list later — the saved box numbers are matched to customers then.') : null,
        issues.length ? h('details.warnbox', { open: true }, h('summary', `${plural(issues.length, 'message')} to check`),
          h('p.small', 'Type the corrected text (e.g. "ABC 376 496") and press Use this text (or Enter): if it reads a box number or extra it is counted and leaves this list. OK as is counts what was found; Not a pickup leaves it out. Corrections are remembered for later uploads and never change WhatsApp.'),
          h('table.tbl.watable', h('tbody', issues.map(issueRow)))) : h('p', '✓ Every message understood.'),
        corrected.length ? h('details', h('summary', `${plural(corrected.length, 'corrected message')} — counted as corrected`),
          h('table.tbl', h('tbody', corrected.map((p) => h('tr', h('td', fmtTime(p.at, true)), h('td', h('div.small', `Was: ${p.original}`), h('div', `Now: ${p.text}`)),
            h('td', [...p.boxes, ...p.spareBoxes].map((b) => 'Box ' + b).concat(p.extras.map((e) => e.item)).join(', ')),
            h('td', h('button.sm.ghost', { onclick: () => fix(p.n, null) }, 'Undo'))))))) : null,
        r.moved ? h('details.warnbox', h('summary', `${plural(r.moved, 'message')} edited in WhatsApp after you corrected ${r.moved === 1 ? 'it' : 'them'} — correction kept`),
          h('table.tbl', h('tbody', Object.entries(matched.moved).map(([n, old]) => { const f = fixesByN[n]; return h('tr',
            h('td', fmtTime(waResult.msgs[n].at, true)), h('td', h('div.small', `Was: ${old}`), h('div', `Now: ${waResult.msgs[n].text}`)),
            h('td', f.skip ? 'Not a pickup' : f.text != null ? `Read as: ${f.text}` : 'OK as is'),
            h('td', h('button.sm.ghost', { onclick: () => fix(+n, null) }, 'Forget correction'))); })))) : null,
        skipped.length ? h('details', h('summary', `${plural(skipped.length, 'message')} marked Not a pickup`),
          h('div', skipped.map((n) => h('div.row', h('span.small', parseWhatsAppText(waResult.txt, n)),
            h('button.sm.ghost', { onclick: () => fix(n, null) }, 'Undo'))))) : null,
        dashboard(computeStats(waCust, waSpares, r.pickups.filter(hasItems), new Date(), slotMins()), { live: false, title: 'From the WhatsApp export', onSlot: () => render(), hours, onHours }),
        h('section.card', h('h3', 'Count these as collected'),
          h('p.small', `Saves these ${r.pickups.filter(hasItems).length} pickups as collected (messages with no box or extra are chat and are left out): their boxes and extras come off the live dashboard totals, their customers are ticked off (and drop out of check-in search and the Not yet collected list), and the Years tab can compare them with other years. Saving again for the same year replaces the earlier import. Check the "to check" list first.`),
          settings?.testMode ? h('p.warnbox', 'Test mode is on: this is saved as test data, so Finish testing deletes it.') : null,
          h('button', { onclick: async () => {
            if (!confirm(`Count ${r.pickups.filter(hasItems).length} pickups as collected${settings?.testMode ? ' (test data)' : ''}?${issues.length ? `\n\n${plural(issues.length, 'message')} still to check will be saved as read (only the box numbers found count).` : ''}`)) return;
            try { const x = await saveWhatsAppHistory(r.pickups.filter(hasItems), waCust, ctx.user, !!settings?.testMode); history = null; toast(`Saved ${x.saved}${x.replaced ? `, replaced ${x.replaced}` : ''} — see the ${pastYear ? 'Tracker' : 'Dashboard'}`, 5000); }
            catch (e) { toast('Not saved: ' + e.message, 6000); }
          } }, 'Save — count as collected')),
        h('button.ghost', { onclick: () => download('whatsapp-pickups.csv', toCSV([['Time', 'Vehicle', 'Boxes', 'Spare boxes', 'Extras', 'Customers', 'Message', 'Problems'],
          ...r.pickups.map((p) => [p.at.toLocaleString('en-GB'), p.reg, p.boxes.join(' '), p.spareBoxes.join(' '), p.extras.map((e) => e.item).join(' '),
            p.customerIds.map((id) => fullName(waCust.find((c) => c.id === id) || {})).join('; '), p.text, p.issues.join('; ')])])) }, 'Download as CSV')));
  };

  const staffTab = () => h('div',
    h('h3', 'Waiting to be let in'),
    requests.length ? requests.map((r) => {
      const sel = h('select', ['checkin', 'pickup', 'admin'].map((x) => h('option', { value: x }, ROLE_NAMES[x])));
      return h('div.card.row.space', h('b', r.name), sel,
        h('button.sm', { onclick: () => letIn(r, sel.value).then(() => toast(`${r.name} let in`)) }, 'Let in'),
        h('button.sm.ghost', { onclick: () => rejectRequest(r.id) }, 'No'));
    }) : h('p.hint', 'Nobody waiting. Staff open the app link, sign in with Google, and appear here.'),
    h('h3', 'Staff'),
    staff.length ? staff.map((s) => {
      const sel = h('select', { onchange: () => setRole(s.id, sel.value) }, ['checkin', 'pickup', 'admin'].map((x) => h('option', { value: x, selected: s.role === x }, ROLE_NAMES[x])));
      return h('div.card.row.space', h('b', s.name), sel, h('button.sm.ghost', { onclick: () => confirm(`Remove ${s.name}?`) && removeStaff(s.id) }, 'Remove'));
    }) : h('p.hint', 'No staff yet.'),
    h('p.small', 'Check-in: send cars to pickup. Pickup: the iPad queue. Admin: everything, including this page. Tip: sign the pickup iPad in with one farm Google account set to Pickup.'));

  const settingsTab = () => {
    const g = h('input', { type: 'number', min: 1, max: 59, value: settings?.greenMins || DEFAULT_GREEN_MINS });
    const a = h('input', { type: 'number', min: 2, max: 60, value: settings?.amberMins || DEFAULT_AMBER_MINS });
    return h('div',
      h('section.card', h('h3', 'Pickup screen colours'),
        h('p', 'Green until ', g, ' minutes, amber until ', a, ' minutes, then red. Blue = no cars waiting.'),
        h('button', { onclick: async () => {
          const gv = parseInt(g.value, 10), av = parseInt(a.value, 10);
          if (!(gv >= 1 && av > gv && av <= 60)) { toast('Amber must be more minutes than green (1–60)'); return; }
          try { await saveTimings(gv, av); toast('Saved'); } catch (e) { toast(e.message); }
        } }, 'Save')),
      testCard(),
      ownerCard(),
      demo && h('section.card', h('h3', 'Demo'), h('button.ghost', { onclick: () => confirm('Reset the demo data?') && resetDemo() }, 'Reset demo data')));
  };

  function testCard() {
    const on = !!settings?.testMode;
    const nTest = orders.filter((o) => o.test).length;
    const today = new Date().setHours(0, 0, 0, 0);
    const realToday = orders.filter((o) => !o.test && (asDate(o.checkinAt)?.getTime() || 0) >= today).length;
    if (!on) return h('section.card', h('h3', 'Test mode: off'),
      h('p.small', 'Turn on to rehearse with real phones and the iPad. Real check-ins (this year and past years) are kept.'),
      h('p.warnbox', h('b', 'Never turn test mode on during a live collection day. '), 'Real cars waiting would vanish from the dashboard and log until testing finished, and test cars would mix into the real pickup queue.'),
      h('button.ghost', { onclick: () => {
        const msg = realToday
          ? `STOP: ${plural(realToday, 'real check-in')} today. This looks like a live collection day.\n\nTurning test mode on now hides real cars from the dashboard and log, and test cars would go into the real pickup queue.\n\nType TEST to turn it on anyway.`
          : 'Turn test mode on?\n\nOnly do this when no real collection is happening today. New check-ins are marked as test until you finish testing.\n\nType TEST to confirm.';
        if (prompt(msg)?.trim().toUpperCase() === 'TEST') setTestMode(true);
      } }, 'Turn test mode on'));
    const alsoCust = h('input', { type: 'checkbox', checked: true });
    const wipe = async (finish) => {
      const c = alsoCust.checked;
      const what = [plural(nTest, 'test check-in'), "today's chat and alerts", c ? 'the customer list (incl. spare reservations and contacted ticks)' : null].filter(Boolean).join(', ');
      if (prompt(`${finish ? 'Finish testing' : 'Wipe test data'}? This deletes ${what} for good.\nReal check-ins and other years are kept.${c ? '\n\nUpload the real customer list again afterwards.' : ''}\n\nType DELETE to confirm.`) !== 'DELETE') return;
      try {
        const r = await finishTesting({ customers: c, finish });
        toast(`${finish ? 'Test mode off — deleted' : 'Wiped'} ${plural(r.orders, 'test check-in')}${c ? ' and the customer list' : ''}`, 5000);
      } catch (e) { toast('Not finished: ' + e.message, 6000); }
    };
    return h('section.card.danger-zone', h('h3', 'Test mode: ON'),
      h('p', 'Check-ins are marked as test and show with a striped banner. Use it to rehearse with real phones and the iPad.'),
      realToday ? h('p.warnbox', h('b', `${plural(realToday, 'real check-in')} today. `), 'Test mode should not be on during a live collection day — finish testing now.') : null,
      h('p.small', `Wiping deletes the ${plural(nTest, 'test check-in')} (queue and pickups), today's chat and alerts, and — if ticked — the customer list. Real check-ins and other years are never touched.`),
      h('label.chk', alsoCust, ' Also delete the customer list (then upload the real one)'),
      h('div.row', h('button.ghost', { onclick: () => wipe(false) }, 'Wipe test data, stay in test mode'),
        h('button.danger', { onclick: () => wipe(true) }, 'Finish testing (wipe and turn off)')));
  }

  function ownerCard() {
    const iAmOwner = demo || settings?.ownerUid === ctx.user.uid;
    const card = h('section.card', h('h3', 'Owner'), h('p', 'Owner: ', h('b', iAmOwner ? 'you' : settings?.ownerName || 'someone else')));
    if (!iAmOwner) return card;
    const pend = settings?.pendingOwnerUid;
    if (pend) {
      const at = asDate(settings.pendingAt);
      const expired = at && Date.now() - at.getTime() > 7 * 86400000;
      card.append(h('p', expired ? 'Offer to ' : 'Waiting for ', h('b', settings.pendingOwnerName || 'them'),
        expired ? ' has expired.' : ` to accept (offered ${at ? at.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}, expires after 7 days). They see the offer when they open the app.`),
        h('button.ghost', { onclick: () => cancelOwnershipOffer().then(() => toast('Offer cancelled')) }, expired ? 'Clear' : 'Cancel offer'));
      return card;
    }
    const others = staff.filter((p) => p.id !== ctx.user.uid);
    if (!others.length) { card.append(h('p.small', 'To hand over: ask the new owner to open the app and sign in, let them in on the Staff tab (any job), then come back here.')); return card; }
    const sel = h('select', others.map((p) => h('option', { value: p.id }, `${p.name} (${ROLE_NAMES[p.role] || p.role})`)));
    const keep = h('input', { type: 'checkbox', checked: true });
    card.append(h('p.small', 'Hands the app to someone already on the Staff list. They must accept, signed in with their own Google account, within 7 days. Until they accept, nothing changes and you can cancel.'),
      h('div.row', h('span', 'New owner:'), sel),
      h('label.check', keep, ' Keep me as an admin afterwards (the new owner can remove me)'),
      h('button.danger', { onclick: async () => {
        const p = others.find((x) => x.id === sel.value);
        if (!confirm(`Offer ownership of Turkey Collection to ${p.name}? Once they accept, only they can hand it on.`)) return;
        try { await offerOwnership(p, keep.checked, ctx.user); toast(`Offer sent — ${p.name} accepts when they next open the app`); } catch (e) { toast(e.message, 6000); }
      } }, 'Offer ownership'));
    return card;
  }

  mount(root); render();
  const typing = () => body.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
  const rerender = () => { if (!typing()) render(); else renderTabs(); };
  const offs = [
    watchCustomers((d) => { customers = d.customers; spares = d.spares; meta = d.meta; rerender(); }, (e) => toast(e.message)),
    watchOrders((o) => { orders = o; rerender(); }, (e) => toast(e.message)),
    watchSettings((s) => { settings = s; rerender(); }),
    watchHours((m) => { hours = m; rerender(); }, () => {}),
    watchSeason(new Date().getFullYear(), (d) => { thisSeason = d; rerender(); }, () => {}),
  ];
  if (!demo) offs.push(watchStaff((s) => { staff = s; if (tab === 'staff') rerender(); }), watchRequests((r) => { requests = r; rerender(); }));
  else offs.push(watchStaff((s) => { staff = s; }), watchRequests((r) => { requests = r; }));
  // Live timers on the dashboard/log (only when nobody is typing).
  const iv = setInterval(() => { if (tab === 'dash' || tab === 'log') rerender(); }, 15000);
  return () => { clearInterval(iv); offs.forEach((f) => f()); };
}
