// End-to-end: drives the real app in a phone-sized Chromium with a fake
// Claude API and a controlled clock. Run: node tests/e2e.test.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { strengthA, emomRaw, amrapRaw, apiResponse } from './fixtures.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/`;

// ---- tiny test harness ----
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(['ok', name]); console.log(`ok   ${name}`); }
  catch (e) {
    results.push(['FAIL', name, e]); console.log(`FAIL ${name}\n     ${e.message.split('\n')[0]}`);
    try { await page.screenshot({ path: path.join(SHOTS, `fail-${results.length}.png`) }); console.log('     screen=' + await page.evaluate(() => document.body.dataset.screen + ' sheet=' + JSON.stringify(window.__app.sheet) + ' phase=' + (window.__app.session && window.__app.session.phase))); } catch { /* ignore */ }
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', e => consoleErrors.push(String(e)));

// Fake Claude API.
let apiMode = 'good';
const apiCalls = [];
await context.route('https://fonts.googleapis.com/**', r => r.abort());
await context.route('https://fonts.gstatic.com/**', r => r.abort());
await context.route('https://api.anthropic.com/**', async (route) => {
  const req = route.request();
  apiCalls.push({ headers: req.headers(), body: JSON.parse(req.postData()) });
  if (apiMode === 'unauthorized') return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
  let opts = [strengthA, emomRaw, amrapRaw];
  if (apiMode === 'invalid') opts = [{ ...strengthA, exercises: [{ ex: 'burpee', sets: 3, reps: 10, bell: 53, rest: 60 }] }];
  await new Promise(r => setTimeout(r, 150));
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apiResponse(structuredClone(opts))) });
});

await page.clock.install({ time: new Date('2026-12-05T18:00:00') });
await page.clock.pauseAt(new Date('2026-12-05T18:00:01'));
const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const text = async (sel) => (await page.locator(sel).first().textContent()).replace(/\s+/g, ' ').trim();
const click = (sel) => page.locator(sel).first().click();
const run = (ms) => page.clock.runFor(ms);
const screen = () => page.evaluate(() => document.body.dataset.screen);

await page.goto(URL_);

await step('first launch opens setup step 1', async () => {
  eq(await screen(), 'setup', 'screen');
  assert((await text('.steps')).includes('Step 1 of 3'), 'step label');
});

await step('setup requires a bell before continuing', async () => {
  await click('[data-a=setup-next]');
  assert((await text('#toast')).includes('at least one bell'), 'toast shown');
  assert((await text('.steps')).includes('Step 1'), 'still on step 1');
});

await step('setup step 1: bells, pair, experience, moves', async () => {
  for (const b of [35, 44, 53]) await click(`[data-a=toggle-bell][data-v="${b}"]`);
  await page.fill('[data-bind=otherBell]', '80');
  await click('[data-a=add-bell]');
  assert(await page.locator('[data-a=toggle-bell][data-v="80"].on').count(), '80 lb custom bell added');
  await click('[data-a=toggle-bell][data-v="80"]');  // unselect again
  await click('[data-a=toggle-pair][data-v="35"]');
  await click('[data-a=set-exp][data-v="6 mo–2 yr"]');
  for (const m of ['swing', 'goblet_squat', 'clean', 'press']) await click(`[data-a=toggle-move][data-v=${m}]`);
  await shot('01-setup-bells');
  await click('[data-a=setup-next]');
  assert((await text('.steps')).includes('Step 2'), 'moved to step 2');
});

await step('setup step 2: benchmarks', async () => {
  await page.fill('[data-bind="bench.swings.reps"]', '40');
  await page.selectOption('[data-bind="bench.swings.bell"]', '53');
  await page.fill('[data-bind="bench.press.reps"]', '6');
  await page.selectOption('[data-bind="bench.press.bell"]', '35');
  await page.fill('[data-bind="bench.squats.reps"]', '15');
  await page.selectOption('[data-bind="bench.squats.bell"]', '44');
  await page.fill('[data-bind="bench.pushups"]', '25');
  await shot('02-setup-benchmarks');
  await click('[data-a=setup-next]');
  assert((await text('.steps')).includes('Step 3'), 'moved to step 3');
});

await step('setup step 3: avoid list, then finish lands on home', async () => {
  await page.fill('[data-bind=avoidNotes]', 'Left shoulder gets cranky with high-rep overhead work');
  await shot('03-setup-avoid');
  await click('[data-a=setup-finish]');
  eq(await screen(), 'home', 'screen');
  const p = await page.evaluate(() => window.__app.data.profile);
  eq(p.bells.join(), '35,44,53', 'bells saved');
  eq(p.pairs.join(), '35', 'pair saved');
  eq(p.benchmarks.swings.reps, 40, 'swing benchmark');
  eq(p.benchmarks.press.bell, 35, 'press bell');
  assert(await page.locator('.banner').count(), 'API key banner shown');
  eq(await text('[data-test=week-count]'), '0', 'week count');
});

await step('generating without a key explains what to do', async () => {
  await click('.hero');
  await click('[data-a=generate]');
  await run(500);
  assert((await text('.card.error')).includes('API key'), 'missing key message');
  eq(apiCalls.length, 0, 'no API call made');
});

await step('settings: API key saved locally', async () => {
  await click('[data-a=nav][data-v=settings]');
  await page.fill('[data-bind="settings.apiKey"]', 'sk-ant-test-123');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kettle-workouts.v1')).settings.apiKey);
  eq(saved, 'sk-ant-test-123', 'key persisted');
  await shot('04-settings');
  await click('[data-a=back]');
});

await step('build screen: choices and custom duration', async () => {
  await page.evaluate(() => window.__app.route.name === 'home' || null);
  if (await screen() !== 'build') { await page.goto(URL_); await click('.hero'); }
  eq(await screen(), 'build', 'screen');
  assert(await page.locator('[data-a=req][data-v="goal:strength"].on').count(), 'strength default');
  await click('[data-a=req][data-v="custom:1"]');
  await page.locator('[data-bind="req.minutes"]').fill('25');
  eq(await text('[data-test=custom-min]'), '25 min', 'slider label');
  await click('[data-a=req][data-v="minutes:30"]');
  assert(await page.locator('[data-a=req][data-v="minutes:30"].on').count(), '30 min selected');
  await shot('05-build');
});

await step('generate: one API call, three validated options', async () => {
  await click('[data-a=generate]');
  await page.clock.runFor(50);
  assert(await page.locator('.spinner').count(), 'loading state shown');
  await page.waitForSelector('.option', { timeout: 5000 });
  eq(await page.locator('.option').count(), 3, 'option count');
  eq(apiCalls.length, 1, 'API calls');
  const c = apiCalls[0];
  eq(c.headers['x-api-key'], 'sk-ant-test-123', 'key header');
  eq(c.headers['anthropic-dangerous-direct-browser-access'], 'true', 'browser access header');
  eq(c.body.tool_choice.name, 'submit_workouts', 'forced tool');
  assert(c.body.messages[0].content.includes('Left shoulder gets cranky'), 'avoid notes sent to the AI');
  assert(!c.body.messages[0].content.includes('- snatch:'), 'unknown moves not offered');
  assert((await text('.option')).includes('Single-Bell Strength A'), 'first option name');
  await shot('06-choose');
});

await step('preview shows why, warm-up, exercises, demo links', async () => {
  await click('.option');
  eq(await screen(), 'preview', 'screen');
  assert((await text('.why')).includes('Heavy, low-rep'), 'why it fits');
  eq(await page.locator('.excard').count(), 4, 'exercise cards');
  assert((await text('.excard')).includes('4 × 15'), 'sets x reps');
  assert((await page.locator('.excard').nth(1).innerText()).includes('5 each side'), 'each side shown');
  const href = await page.locator('.excard .demo').first().getAttribute('href');
  assert(href.startsWith('https://www.youtube.com/results?search_query=kettlebell'), 'demo link');
  await click('[data-a=fav-preview]');
  eq(await page.evaluate(() => window.__app.data.favorites.length), 1, 'favorited');
  await shot('07-preview');
});

await step('player: get-ready countdown then first set', async () => {
  await click('[data-a=start]');
  eq(await screen(), 'player', 'screen');
  assert((await text('.label')).includes('Get ready'), 'ready phase');
  await run(5200);
  assert((await text('.label')).includes('Exercise 1 of 4'), 'exercise label');
  eq(await text('.setof'), 'Set 1 of 4', 'set label');
  eq(await text('[data-live=reps]'), '15', 'target reps');
  const s = await page.evaluate(() => window.__sounds.slice());
  eq(s.join(), 'pip,pip,pip,go', 'countdown pips then go beep');
  await shot('08-player-set');
});

await step('rep counter and End set lead to rest', async () => {
  await click('[data-a=reps][data-v="-1"]');
  eq(await text('[data-live=reps]'), '14', 'minus works');
  await run(30_000);
  await click('[data-a=end-set]');
  assert(await page.locator('.player.rest').count(), 'rest screen');
  eq(await text('[data-live=remaining]'), '1:30', 'rest length');
  await click('[data-a=add-rest]');
  eq(await text('[data-live=remaining]'), '2:00', '+30 sec');
  await run(16_000);
  eq(await text('[data-live=remaining]'), '1:44', 'counting down');
  assert((await text('.upnext')).includes('Set 2 of 4'), 'up next card');
  await shot('09-player-rest');
});

await step('rest ends with a beep and the next set starts automatically', async () => {
  await run(105_000);
  assert(!(await page.locator('.player.rest').count()), 'left rest');
  eq(await text('.setof'), 'Set 2 of 4', 'next set');
  eq(await text('[data-live=reps]'), '15', 'reps reset');
});

await step('pause freezes the clock; Android back opens pause', async () => {
  const before = await text('[data-live=elapsed]');
  await click('[data-a=pause]');
  assert((await text('.sheet')).includes('Paused'), 'pause sheet');
  await run(60_000);
  eq(await text('[data-live=elapsed]'), before, 'clock frozen');
  await click('[data-a=resume]');
  await page.goBack();
  await page.waitForTimeout(100);
  eq(await screen(), 'player', 'still in player after back');
  assert((await text('.sheet')).includes('Paused'), 'back pauses');
  await click('[data-a=resume]');
});

await step('finish all sets; summary totals are right and saved', async () => {
  for (let i = 0; i < 40 && (await screen()) === 'player'; i++) {
    if (await page.locator('[data-a=end-set]').count()) await click('[data-a=end-set]');
    else if (await page.locator('[data-a=skip-rest]').count()) await click('[data-a=skip-rest]');
    await run(20_000);
  }
  eq(await screen(), 'summary', 'screen');
  eq(await text('[data-test=sum-sets]'), '15', 'sets');
  eq(await text('[data-test=sum-reps]'), '179', 'total reps (one swing dropped, each-side moves doubled)');
  const h = await page.evaluate(() => window.__app.data.history);
  eq(h.length, 1, 'saved to history');
  assert((await page.evaluate(() => window.__sounds)).includes('end'), 'end beep');
  await shot('10-summary');
  await click('[data-a=done]');
  eq(await screen(), 'home', 'home after done');
  eq(await text('[data-test=week-count]'), '1', 'week count updated');
  assert((await text('.last')).includes('Single-Bell Strength A'), 'last workout card');
  await shot('11-home');
});

await step('EMOM: rotates each minute, pause keeps time, end early saves finished minutes', async () => {
  await click('.hero');
  await click('[data-a=generate]');
  await page.waitForSelector('.option', { timeout: 5000 });
  await page.locator('.option').nth(1).click();
  await click('[data-a=start]');
  await run(5200);
  assert((await text('.label')).includes('Minute 1 of 28'), 'minute 1');
  eq(await text('.exname'), 'Clean & press', 'first move');
  await shot('12-player-emom');
  await run(60_000);
  assert((await text('.label')).includes('Minute 2 of 28'), 'minute 2');
  eq(await text('.exname'), 'Goblet squat', 'rotation advanced');
  await run(20_000);
  const left = await text('[data-live=remaining]');
  await click('[data-a=pause]');
  await run(90_000);
  await click('[data-a=resume]');
  eq(await text('[data-live=remaining]'), left, 'pause did not eat the minute');
  await run(45_000);
  assert((await text('.label')).includes('Minute 3 of 28'), 'minute 3');
  await click('[data-a=end-ask]');
  await click('[data-a=end-confirm]');
  eq(await screen(), 'summary', 'summary');
  eq(await text('[data-test=sum-sets]'), '2', 'two finished minutes');
  eq(await text('[data-test=sum-reps]'), '14', 'C&P 3x2 + squat 8');
  await click('[data-a=done]');
});

await step('AMRAP: rounds, undo, warning at 1 minute, ends at time', async () => {
  await click('.hero');
  await click('[data-a=generate]');
  await page.waitForSelector('.option', { timeout: 5000 });
  await page.locator('.option').nth(2).click();
  await click('[data-a=start]');
  await run(5200);
  await page.evaluate(() => window.__sounds.length = 0);
  for (let i = 0; i < 3; i++) { await run(120_000); await click('[data-a=round-done]'); }
  await click('[data-a=undo-round]');
  eq(await text('[data-test=rounds]'), '2', 'rounds after undo');
  await shot('13-player-amrap');
  await run(29 * 60_000 - 360_000 + 1000);
  assert((await page.evaluate(() => window.__sounds)).includes('warn'), '1 minute warning');
  await run(60_000);
  eq(await screen(), 'summary', 'auto-finished at time');
  eq(await text('[data-test=sum-sets]'), '2', 'rounds');
  eq(await text('[data-test=sum-reps]'), String(2 * (10 + 6 + 8)), 'reps');
  await click('[data-a=fav-summary]');
  await click('[data-a=done]');
});

await step('history grouped by week; favorites tab; repeat runs the exact saved workout', async () => {
  await click('[data-a=open-tab][data-v=history]');
  eq(await page.locator('.hrow').count(), 3, 'history rows');
  assert((await text('.section')).includes('Week of'), 'week heading');
  await shot('14-history');
  await click('[data-a=tab][data-v=favorites]');
  eq(await page.locator('.hrow').count(), 2, 'favorite rows');
  await shot('15-favorites');
  const fav = await page.evaluate(() => window.__app.data.favorites.find(f => f.format === 'regular'));
  await page.locator(`[data-a=open-fav][data-v="${fav.id}"].btn`).click();
  eq(await screen(), 'preview', 'preview');
  const shown = await page.evaluate(() => window.__app.preview);
  eq(JSON.stringify(shown.exercises), JSON.stringify(fav.exercises), 'identical exercises');
  eq(apiCalls.length, 3, 'no new AI call for repeat');
});

await step('data survives a reload', async () => {
  await page.reload();
  eq(await screen(), 'home', 'home, not setup');
  eq(await text('[data-test=week-count]'), '3', 'week count');
  eq(await text('[data-test=month-count]'), '3', 'month count');
});

await step('invalid AI output is retried once and never shown', async () => {
  apiMode = 'invalid';
  const n = apiCalls.length;
  await click('.hero');
  await click('[data-a=generate]');
  await page.waitForSelector('.card.error', { timeout: 5000 });
  eq(apiCalls.length - n, 2, 'one retry');
  assert(apiCalls[apiCalls.length - 1].body.messages[0].content.includes('unknown exercise "burpee"'), 'feedback sent');
  assert((await text('.card.error')).includes('no valid workouts'), 'error shown');
  eq(await page.locator('.option').count(), 0, 'nothing shown');
});

await step('API errors are shown plainly', async () => {
  apiMode = 'unauthorized';
  await click('[data-a=generate]');
  await page.waitForSelector('.card.error', { timeout: 5000 });
  assert((await text('.card.error')).includes('401: invalid x-api-key'), 'auth error');
  apiMode = 'good';
});

await step('edit profile and Sunday week start', async () => {
  await page.goto(URL_);
  await click('[data-a=nav][data-v=settings]');
  await click('[data-a=week-start][data-v="0"]');
  eq(await page.evaluate(() => window.__app.data.settings.weekStart), 0, 'saved');
  await click('[data-a=edit-profile]');
  eq(await screen(), 'setup', 'setup opened');
  assert(await page.locator('[data-a=toggle-bell][data-v="53"].on').count(), 'existing bells kept');
  await click('[data-a=setup-next]'); await click('[data-a=setup-next]'); await click('[data-a=setup-finish]');
  eq(await screen(), 'home', 'back home');
});

await step('no console errors', async () => {
  const real = consoleErrors.filter(e => !/fonts\.(googleapis|gstatic)|ERR_FAILED|401/.test(e));
  eq(real.length, 0, `console errors: ${real.join(' | ')}`);
});

await browser.close();
server.close();
const failed = results.filter(r => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} end-to-end checks passed`);
process.exit(failed.length ? 1 : 0);
