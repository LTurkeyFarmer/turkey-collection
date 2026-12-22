import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCustomerRows, pickupsFromChat, computeStats, searchCustomers, parseWhatsApp, spareAssigner, withReservedSpares , rematch, hasItems, msgKey, matchFixes } from "../src/parse.js";

// Same shape as the owner's sample spreadsheet (Dec 2026), plus test boxes used in the sample chat.
const rows = [
  ['Name', 'Surname', 'Address', 'Weight Ordered', 'Weight Boxed', 'Box Number', 'Box Number', 'Box Number'],
  ['David', 'Smith', '1 Acacia Drive', 6, 6.3, 127, null, null],
  ['John', 'Smith', '26 Bogdan Road', 8, 8.2, 462, 'Beef', null],
  ['Sarah', 'Jones', '118 Fjord Way', 4, 3.9, 25, 16, 8],
  ['Anthony', 'Davies', '26 Saddleback Farm', 5, 5.5, 230, 20, null],
  ['Amy', 'Test', 'x', 5, 5, 45, null, null],
  ['Ken', 'Test', 'x', 5, 5, 65, 'Beef', null],
  ['Bea', 'Test', 'x', 5, 5, 56, 34, null],
  ['Spare', null, null, null, 7.3, 66, null, null],
  ['Spare', null, null, null, 4.8, 178, null, null],
  ['Spare', null, null, null, 3.9, 113, null, null],
  [null, null, null, null, null, null, null, null],
];

test('reads the spreadsheet: customers, extras, spares', () => {
  const { customers, spares, problems } = parseCustomerRows(rows);
  assert.equal(customers.length, 7);
  assert.equal(spares.length, 3);
  assert.deepEqual(customers[1].boxes, ['462']);
  assert.deepEqual(customers[1].extras, ['Beef']);
  assert.deepEqual(customers[2].boxes, ['25', '16', '8']);
  assert.deepEqual(problems, []);
});

test('flags duplicate box numbers', () => {
  const { problems } = parseCustomerRows([...rows, ['Dup', 'Box', '', 1, 1, 127]]);
  assert.match(problems[0], /Box 127/);
});

test('reads the iPhone chat export', () => {
  const msgs = parseWhatsApp(readFileSync(new URL('./fixtures/sample_chat.txt', import.meta.url), 'utf8'));
  assert.equal(msgs.length, 5);
  assert.equal(msgs[0].text, 'ATC 45');
  assert.equal(msgs[0].at.getHours(), 6);
  assert.equal(msgs[0].at.getSeconds(), 33);
});

test('reads an Android chat export line', () => {
  const msgs = parseWhatsApp('19/12/2026, 14:05 - Jo: KCF 65\n19/12/2026, 2:06 pm - Jo: BAD 56');
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].at.getHours(), 14);
});

test('chat -> pickups -> stats; ambiguous Beef is flagged', () => {
  const { customers, spares } = parseCustomerRows(rows);
  const txt = readFileSync(new URL('./fixtures/sample_chat.txt', import.meta.url), 'utf8');
  const p = pickupsFromChat(txt, customers, spares);
  assert.equal(p.length, 5);
  assert.deepEqual(p[2].boxes, ['56', '34']);
  const beef = p.find((x) => x.reg === 'GXD');
  assert.equal(beef.extras[0].customerId, null); // two customers have Beef
  assert.match(beef.issues.join(), /whose/);
  const bike = p.find((x) => x.reg === 'BIKE');
  assert.match(bike.issues.join(), /87/);
  const s = computeStats(customers, spares, p);
  assert.equal(s.due, 11);
  assert.equal(s.collected, 4); // 45, 65, 56, 34
  assert.equal(s.customers.done, 2); // Amy, Bea (Ken still owes Beef)
  assert.deepEqual(s.unknownBoxes, ['87']);
});

test('box number + Beef on one line pins the beef to that customer; CANCEL removes', () => {
  const { customers, spares } = parseCustomerRows(rows);
  const txt = '[19/12/2026, 10:00:00] D: GXD 462 Beef\n[19/12/2026, 10:01:00] D: ABC 66\n[19/12/2026, 10:02:00] D: CANCEL 66';
  const p = pickupsFromChat(txt, customers, spares);
  assert.equal(p[0].extras[0].customerId, 'r3');
  const s = computeStats(customers, spares, p);
  assert.equal(s.extras.Beef.gone, 1);
  assert.equal(s.spares.gone, 0);
  assert.equal(s.customers.done, 1);
});

test('search: surname first, duplicates show both', () => {
  const { customers } = parseCustomerRows(rows);
  const r = searchCustomers(customers, 'smi');
  assert.equal(r.length, 2);
  assert.equal(searchCustomers(customers, 'smith john')[0].first, 'John');
  assert.equal(searchCustomers(customers, '230').length, 0, 'box numbers are not searched');
  const byAddr = searchCustomers(customers, 'saddleback');
  assert.equal(byAddr[0].surname, 'Davies', 'address is the backup when no name matches');
  assert.equal(byAddr[0].byAddress, true);
  assert.ok(!searchCustomers(customers, 'smith')[0].byAddress, 'name matches win');
});

test('a cell can hold several boxes and extras ("35, 36" / "12 & Beef")', () => {
  const { customers } = parseCustomerRows([['Name', 'Surname', 'Box Number', 'Box Number'], ['Pat', 'Lee', '35, 36', '12 & Beef']]);
  assert.deepEqual(customers[0].boxes, ['35', '36', '12']);
  assert.deepEqual(customers[0].extras, ['Beef']);
});

test('reserved spares: ordinary box on the customer, new customers findable, counted as spares not unknown boxes', () => {
  const customers = [{ id: 'r2', first: 'Carl', surname: 'Carter', address: '', boxes: ['3'], extras: [] }];
  let spares = [{ box: '54', weight: 6.1 }, { box: '55', weight: 4.8 }];
  spares = spares.map(spareAssigner('54', { first: 'Jo', surname: 'Bloggs', needsPaying: true }));
  spares = spares.map(spareAssigner('55', { customer: customers[0] }));
  const list = withReservedSpares(customers, spares);
  assert.deepEqual(list[0].boxes, ['3', '55']);
  const jo = searchCustomers(list, 'bloggs')[0];
  assert.deepEqual(jo.boxes, ['54']); assert.equal(jo.reserved[0].needsPaying, true);
  const s = computeStats(customers, spares, [{ at: new Date(), status: 'done', boxes: ['54'], spareBoxes: [], extras: [] }]);
  assert.equal(s.spares.gone, 1); assert.deepEqual(s.unknownBoxes, []);
  assert.equal(s.spares.list.find((x) => x.box === '55').status, 'assigned');
  assert.equal(spares.map(spareAssigner('54', null))[0].assignedName, undefined, 'unassign clears it');
});

test('data layers: every function data.js passes through exists in BOTH Firestore and demo versions', () => {
  // Demo-mode tests can't see a function missing from data-fire.js (that broke the live app on 19 Dec).
  const names = [...readFileSync('src/data.js', 'utf8').matchAll(/pass\('(\w+)'\)/g)].map((m) => m[1]);
  for (const f of ['src/data-fire.js', 'src/data-demo.js']) {
    const src = readFileSync(f, 'utf8');
    for (const n of names) assert.match(src, new RegExp(`export (async )?(function|const) ${n}\\b`), `${n} missing from ${f}`);
  }
});

test('contact columns: phone and email under common header names', () => {
  for (const [ph, em] of [['Phone', 'Email'], ['Phone Number', 'Email Address'], ['Mobile', 'E-mail'], ['Telephone', 'e mail'], ['Contact Number', 'Email']]) {
    const { customers } = parseCustomerRows([['Name', 'Surname', 'Address', ph, em, 'Box Number'], ['Jane', 'Smith', '1 Lane', '07700 900123', 'jane@example.com', 127]]);
    assert.equal(customers[0].phone, '07700 900123', ph);
    assert.equal(customers[0].email, 'jane@example.com', em);
    assert.equal(customers[0].address, '1 Lane', 'Email Address must not be taken as the address');
  }
  const { customers } = parseCustomerRows([['Name', 'Surname', 'Box Number'], ['Jane', 'Smith', 127]]);
  assert.equal(customers[0].phone, ''); assert.equal(customers[0].email, '');
});

test('phone numbers saved by Excel as numbers get their leading 0 back', () => {
  const { customers } = parseCustomerRows([['Name', 'Surname', 'Mobile', 'Box Number'], ['A', 'B', 7700900123, 1], ['C', 'D', 447700900123, 2], ['E', 'F', '01793 123456', 3]]);
  assert.deepEqual(customers.map((c) => c.phone), ['07700900123', '+447700900123', '01793 123456']);
});

test('WhatsApp import without a customer list: counted by box, matched when the list arrives', () => {
  const chat = '22/12/2026, 10:01 - Al: ABC 1\n22/12/2026, 10:05 - Al: XYZ 2 beef\n22/12/2026, 10:09 - Al: KLM 3';
  const picks = pickupsFromChat(chat, [], []);
  assert.equal(picks.length, 3);
  assert.ok(picks.every((p) => !p.issues.some((i) => /not on the customer list/.test(i))), 'no "not on list" noise without a list');
  const bare = computeStats([], [], picks);
  assert.equal(bare.boxesSeen, 3); assert.equal(bare.cars, 3); assert.equal(bare.extrasSeen.Beef, 1);
  const { customers } = parseCustomerRows([['First Name', 'Surname', 'Box Number'], ['Ann', 'Archer', '1'], ['Bob', 'Byrne', '2, Beef'], ['Cy', 'Carr', '4']]);
  const saved = picks.map((p) => ({ ...p, source: 'whatsapp', status: 'done', customerIds: [], extras: p.extras.map((e) => ({ item: e.item, customerId: null })) }));
  const s = computeStats(customers, [], rematch(saved, customers));
  assert.equal(s.collected, 2); assert.equal(s.customers.done, 2); assert.equal(s.extras.Beef.gone, 1);
  assert.deepEqual(s.unknownBoxes, ['3']);
});

test('cars chart: any interval, counted from midnight', () => {
  const at = (hh, mm) => new Date(2026, 11, 22, hh, mm);
  const picks = [at(10, 1), at(10, 8), at(10, 22), at(11, 40)].map((t) => ({ at: t, boxes: [], status: 'done' }));
  const s20 = computeStats([], [], picks, new Date(), 20);
  assert.deepEqual(s20.slots.map((x) => [x.at.getHours(), x.at.getMinutes(), x.cars]), [[10, 0, 2], [10, 20, 1], [10, 40, 0], [11, 0, 0], [11, 20, 0], [11, 40, 1]]);
  const s7 = computeStats([], [], picks, new Date(), 7);
  assert.equal(s7.slots.reduce((a, x) => a + x.cars, 0), 4);
  assert.equal(s7.slots[0].at.getHours() * 60 + s7.slots[0].at.getMinutes(), 595, '7-min bars start at 9:55 (85 × 7)');
});

test('WhatsApp preview fixes: tags stripped, chatter flagged, corrections re-read, skip and OK', () => {
  const chat = ['[20/12/2026, 14:04:03] Group: \u200eChris created this group.', '[22/12/2026, 09:56:45] Al: All done at Aquatic habitat',
    '[22/12/2026, 09:58:27] Al: Walking 178 please bring down to shop', '[22/12/2026, 11:03:35] Al: ZGX 433 \u200e<This message was edited>',
    '[22/12/2026, 11:05:00] Al: KLM 2 3 left at shop', '[22/12/2026, 11:06:00] Al: UHM SAGE 376 CAPLE 496'].join('\n');
  let p = pickupsFromChat(chat, [], []);
  assert.equal(p.length, 5, 'group-created line dropped; "left at shop" with numbers kept');
  assert.deepEqual(p.filter((x) => x.issues.length).map((x) => x.n), [0], 'only "All done" to check');
  assert.equal(p.find((x) => x.reg === 'ZGX').text, 'ZGX 433');
  assert.deepEqual(p.find((x) => x.reg === 'UHM').boxes, ['376', '496']);
  p = pickupsFromChat(chat, [], [], { 0: { text: 'AQU 501' } });
  assert.deepEqual([p[0].boxes, p[0].edited, p[0].issues], [['501'], true, []]);
  assert.equal(pickupsFromChat(chat, [], [], { 0: { skip: true } }).length, 4);
});

test('chat-only WhatsApp messages are not cars', () => {
  const chat = '[21/12/2026, 14:04:03] Al: All done at Aquatic habitat\n[22/12/2026, 10:05:00] Al: GHI 15';
  const p = pickupsFromChat(chat, [], []);
  assert.deepEqual(p.map(hasItems), [false, true]);
  assert.equal(computeStats([], [], p.filter(hasItems)).cars, 1);
});

test('msgKey: same message, same key; any change, new key', () => {
  const m = { at: new Date(2026, 11, 22, 9, 56, 45), sender: 'Al', text: 'All done at Aquatic habitat' };
  assert.equal(msgKey(m), msgKey({ ...m }));
  assert.notEqual(msgKey(m), msgKey({ ...m, text: 'All done' }));
  assert.notEqual(msgKey(m), msgKey({ ...m, at: new Date(+m.at + 1000) }));
  assert.match(msgKey(m), /^m[0-9a-z]+$/);
});

test('matchFixes: a correction follows a message edited in WhatsApp (same time + sender)', () => {
  const at = new Date(2026, 11, 22, 11, 2, 43);
  const before = [{ at, sender: 'Al', text: 'Peter Gray on his way, no turkey just beef' }];
  const saved = { [msgKey(before[0])]: { text: 'GRAY beef', at: +at, sender: 'Al', orig: before[0].text } };
  assert.deepEqual(matchFixes(before, saved), { fixes: { 0: saved[msgKey(before[0])] }, moved: {} });
  const after = [{ at, sender: 'Al', text: 'Peter Gray on his way, beef only' }];
  const m = matchFixes(after, saved);
  assert.equal(m.fixes[0].text, 'GRAY beef'); assert.equal(m.moved[0], before[0].text);
  const two = [...after, { at, sender: 'Al', text: 'another one same second' }];
  assert.deepEqual(matchFixes(two, saved).fixes, {}, 'ambiguous: not applied');
});

test('more than 4 boxes in one message is flagged (shop list at close of play)', () => {
  const p = pickupsFromChat('[23/12/2026, 18:01:00] Al: Shop 401 402 403 404 405\n[23/12/2026, 17:00:00] Al: ABC 1 2 3 4', [], []);
  assert.match(p[0].issues.join(), /5 box numbers in one message/);
  assert.equal(p[1].issues.length, 0);
});

test('corrections: "Box 74" reads box 74; a corrected text with a box is accepted', () => {
  const t = '[20/12/2025, 10:00:00] Al: Box 74 can someone bring it down\n[20/12/2025, 10:01:00] Al: on foot - please bring to shop';
  const p = pickupsFromChat(t, [], [], { 1: { text: 'Walking 113' } });
  assert.deepEqual(p[0].boxes, ['74']); assert.equal(p[0].reg, '');
  assert.deepEqual(p[1].boxes, ['113']); assert.equal(p[1].issues.length, 0, 'accepted without OK as is');
});
