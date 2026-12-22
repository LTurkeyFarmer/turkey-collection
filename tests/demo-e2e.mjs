// Clicks through the whole flow in DEMO mode (no Firebase) and saves screenshots. Run `npm run build` first.
// Usage: node tests/demo-e2e.mjs <outdir> [chrome path]   Optional env: XLSX=<sample sheet> ZIP=<sample WhatsApp zip>
// (sample files are NOT in the repo: they may hold customer data).
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
const out = process.argv[2] || 'shots'; mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const srv = createServer((req, res) => {
  let p = join('dist', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p.endsWith('/')) p += 'index.html';
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
}).listen(0);
const base = `http://127.0.0.1:${srv.address().port}/?demo`;
const browser = await chromium.launch({ executablePath: process.argv[3] || undefined });
const ctx = await browser.newContext();
const errors = [];
const check = (cond, msg) => { if (!cond) { errors.push(msg); console.log('FAIL', msg); } else console.log('ok  ', msg); };

const ipad = await ctx.newPage(); await ipad.setViewportSize({ width: 1180, height: 820 });
ipad.on('pageerror', (e) => errors.push('ipad: ' + e.message));
await ipad.goto(base + '#pickup');
await ipad.getByRole('button', { name: 'Start' }).click();
await ipad.screenshot({ path: `${out}/1-pickup-idle.png` });
check(await ipad.locator('.pickup.idle').count() === 1, 'pickup idle = blue');

const phone = await ctx.newPage(); await phone.setViewportSize({ width: 390, height: 844 });
phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
await phone.goto(base + '#checkin');
async function checkIn(reg, q, pickIdx = 0) {
  await phone.fill('input.reg', reg);
  await phone.fill('input[type=search]', q);
  await phone.locator('button.result').nth(pickIdx).click();
  await phone.locator('button.send').click();
  await phone.waitForTimeout(150);
}
await phone.fill('input.reg', 'atc');
await phone.fill('input[type=search]', 'baker');
await phone.screenshot({ path: `${out}/2-checkin-search.png` });
check(await phone.locator('button.result').count() >= 2, 'duplicate surname shows several');
await phone.locator('button.result').first().click();
await phone.screenshot({ path: `${out}/3-checkin-selected.png` });
await phone.locator('button.send').click();
await phone.waitForTimeout(200);
check(await ipad.locator('.slots .pcard:first-child .preg').textContent() === 'ATC', 'pickup shows ATC as NOW');
await checkIn('KCF', 'carter');
await checkIn('BAD', 'dyer');
// one with Beef: find a customer with an extra
await phone.fill('input.reg', 'GXD'); await phone.fill('input[type=search]', 'fisher'); // first Fisher has box 4 + Beef
await phone.locator('button.result').first().click();
await phone.locator('button.send').click(); await phone.waitForTimeout(200);
await checkIn('BIKE', 'ellis');
await ipad.waitForTimeout(500);
check(await ipad.locator('.qrow').count() === 5, 'queue has 5');
await ipad.screenshot({ path: `${out}/4-pickup-queue.png` });
// age the front car so colours show
await ipad.evaluate(() => {
  const k = 'turkey-collection-demo', s = JSON.parse(localStorage.getItem(k));
  const ids = Object.keys(s.orders).filter((id) => s.orders[id].status === 'queued').sort((a, b) => s.orders[a].checkinAt - s.orders[b].checkinAt);
  s.orders[ids[0]].checkinAt -= 6 * 60000; s.orders[ids[1]].checkinAt -= 4 * 60000;
  localStorage.setItem(k, JSON.stringify(s)); location.reload();
});
await ipad.waitForTimeout(800); await ipad.getByRole('button', { name: 'Start' }).click(); await ipad.waitForTimeout(1200);
check(await ipad.locator('.pickup.red').count() === 1, 'front car 6 min = red border');
check(await ipad.locator('.slots .pcard:nth-child(2).amber').count() === 1, 'second car 4 min = amber');
await ipad.screenshot({ path: `${out}/5-pickup-colours.png` });
await ipad.locator('.slots .pcard:first-child button.loaded').click();
await ipad.waitForTimeout(300);
check(await ipad.locator('.slots .pcard:first-child .preg').textContent() === 'KCF', 'after Loaded, queue moves up');
await ipad.screenshot({ path: `${out}/6-pickup-after-loaded.png` });
await ipad.locator('.undobar button').click(); await ipad.waitForTimeout(300);
check(await ipad.locator('.slots .pcard:first-child .preg').textContent() === 'ATC', 'undo puts it back');
await ipad.locator('.slots .pcard:first-child button.loaded').click(); await ipad.waitForTimeout(200);
await ipad.locator('.slots .pcard:first-child button.loaded').click(); await ipad.waitForTimeout(200);
await phone.screenshot({ path: `${out}/7-checkin-recent.png`, fullPage: true });

check(await phone.evaluate(() => document.body.classList.contains('test-mode')), 'test-mode banner shown');
const admin = await ctx.newPage(); await admin.setViewportSize({ width: 1100, height: 900 });
admin.on('pageerror', (e) => errors.push('admin: ' + e.message));
await admin.goto(base + '#admin');
await admin.waitForTimeout(300);
const tv = await admin.locator('.tile').nth(1).locator('.tvalue').textContent();
check(+tv >= 2, 'dashboard collected >= 2 (' + tv + ')');
await admin.screenshot({ path: `${out}/8-admin-dashboard.png`, fullPage: true });
await admin.getByRole('button', { name: 'Log', exact: true }).click();
await admin.screenshot({ path: `${out}/9-admin-log.png`, fullPage: true });
// upload the owner's sample spreadsheet
if (process.env.XLSX && process.env.ZIP) {
await admin.getByRole('button', { name: 'Customers', exact: true }).click();
await admin.setInputFiles('input[type=file]', process.env.XLSX);
await admin.waitForTimeout(500);
await admin.screenshot({ path: `${out}/10-admin-upload-preview.png`, fullPage: true });
check((await admin.locator('.preview').textContent()).includes('4 customers'), 'sample xlsx: 4 customers');
check((await admin.locator('.preview').textContent()).includes('3 spares'), 'sample xlsx: 3 spares');
admin.once('dialog', (d) => d.accept());
await admin.getByRole('button', { name: 'Save this list' }).click(); await admin.waitForTimeout(300);
await admin.getByRole('button', { name: 'WhatsApp import', exact: true }).click();
await admin.setInputFiles('input[type=file]', process.env.ZIP);
await admin.waitForTimeout(600);
check((await admin.locator('.tabbody').textContent()).includes('5 messages read'), 'whatsapp zip: 5 messages');
await admin.screenshot({ path: `${out}/11-admin-whatsapp.png`, fullPage: true });
} else console.log('skip  upload + WhatsApp checks (set XLSX and ZIP)');
await admin.getByRole('button', { name: 'Tracker', exact: true }).click();
await admin.waitForTimeout(500);
check((await admin.locator('.years').textContent()).includes('Day 2'), 'Years tab shows Day 1/Day 2 history');
check((await admin.locator('.years').textContent()).includes('Weekday vs weekend'), 'Years tab compares weekday vs weekend');
await admin.screenshot({ path: `${out}/12-admin-years.png`, fullPage: true });
await admin.getByRole('button', { name: 'Settings', exact: true }).click();
admin.once('dialog', (d) => d.accept('DELETE'));
await admin.getByRole('button', { name: /Finish testing/ }).click();
await admin.waitForTimeout(400);
check(!(await admin.evaluate(() => document.body.classList.contains('test-mode'))), 'finish testing turns test mode off');
const left = await admin.evaluate(() => Object.values(JSON.parse(localStorage.getItem('turkey-collection-demo')).orders).filter((o) => o.test).length);
check(left === 0, 'test check-ins deleted');
const hist = await admin.evaluate(() => Object.values(JSON.parse(localStorage.getItem('turkey-collection-demo')).orders).filter((o) => !o.test).length);
check(hist > 0, 'real history kept (' + hist + ')');
await admin.screenshot({ path: `${out}/13-admin-settings.png`, fullPage: true });
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ALL OK');
await browser.close(); srv.close();
process.exit(errors.length ? 1 : 0);
