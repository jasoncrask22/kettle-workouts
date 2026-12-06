import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedExercises, EX } from '../app/js/exercises.js';
import * as L from '../app/js/logic.js';
import * as P from '../app/js/engine.js';
import { processOptions, generateWorkouts, buildPrompt, toolSchema } from '../app/js/ai.js';
import * as S from '../app/js/storage.js';
import { profile, request, strengthA, emomRaw, amrapRaw, apiResponse } from './fixtures.js';

const clone = (x) => structuredClone(x);
const W = (raw) => L.normalize(clone(raw));

// ---------- exercise library ----------
test('library: every exercise is well formed', () => {
  for (const e of Object.values(EX)) {
    assert.ok(e.single || e.double, `${e.id} usable with some bell setup`);
    assert.ok(e.cue.length > 10, `${e.id} has a cue`);
    assert.ok(e.timed || e.secPerRep > 0, `${e.id} has a rep time`);
  }
});

test('allowed exercises follow known moves and the avoid list', () => {
  const ids = allowedExercises(profile).map(e => e.id);
  assert.ok(ids.includes('clean_and_press'));
  assert.ok(!ids.includes('snatch'), 'snatch not checked as known');
  assert.ok(!ids.includes('tgu'));
  const noOverhead = allowedExercises({ ...profile, avoidAreas: ['overhead'] }).map(e => e.id);
  assert.ok(!noOverhead.includes('press') && !noOverhead.includes('clean_and_press') && !noOverhead.includes('halo'));
  const noRow = allowedExercises({ ...profile, avoidExercises: ['row'] }).map(e => e.id);
  assert.ok(!noRow.includes('row'));
});

// ---------- estimates ----------
test('estimate counts both sides and rest, excludes final rest', () => {
  const one = { format: 'regular', exercises: [{ ex: 'press', sets: 2, reps: 5, bell: 35, rest: 60 }] };
  // per set: 5 reps * 3 s * 2 sides + 4 s switch + 6 s setup = 40 s; 2 sets + 1 rest
  assert.equal(L.estimateSeconds(one), 2 * 40 + 60);
  const est = L.estimateMinutes(W(strengthA));
  assert.ok(est >= 28 && est <= 37, `strength A estimate ${est} min near 30`);
  assert.equal(L.estimateMinutes(W(emomRaw)), 28);
});

// ---------- validation ----------
test('mockup workouts validate', () => {
  assert.deepEqual(L.validateWorkout(W(strengthA), profile, request), { ok: true, errors: [] });
  assert.ok(L.validateWorkout(W(emomRaw), profile, { ...request, minutes: 28 }).ok);
  assert.ok(L.validateWorkout(W(amrapRaw), profile, request).ok);
});

test('validator rejects bad AI output', () => {
  const bad = (mut, req = request) => { const w = W(strengthA); mut(w); return L.validateWorkout(w, profile, req); };
  assert.match(bad(w => { w.exercises[0].ex = 'burpee'; }).errors.join(), /unknown exercise/);
  assert.match(bad(w => { w.exercises[0].ex = 'snatch'; }).errors.join(), /not allowed/);
  assert.match(bad(w => { w.exercises[0].bell = 62; }).errors.join(), /not owned/);
  assert.match(bad(w => { w.exercises[2].double = true; }).errors.join(), /cannot be done with two bells|no matching pair|single bell was requested/);
  assert.match(bad(w => { w.exercises[0].reps = 0; }).errors.join(), /reps must be/);
  assert.match(bad(w => { w.exercises[0].rest = undefined; }).errors.join(), /rest must be/);
  assert.match(bad(w => { w.why = ''; }).errors.join(), /why/);
  assert.match(bad(w => { w.format = 'tabata'; }).errors.join(), /unknown format/);
  assert.match(bad(() => {}, { ...request, minutes: 60 }).errors.join(), /too far from the requested/);
  const av = L.validateWorkout(W(strengthA), { ...profile, avoidAreas: ['overhead'] }, request);
  assert.match(av.errors.join(), /Clean & press is not allowed/);
});

test('double work needs a pair and double mode allows it', () => {
  const w = { name: 'D', why: 'x', format: 'regular', exercises: [{ ex: 'double_press', sets: 5, reps: 5, bell: 35, double: true, rest: 90 }] };
  assert.ok(L.validateWorkout(w, profile, { ...request, bellMode: 'double', minutes: 10 }).ok);
  assert.match(L.validateWorkout(w, profile, { ...request, minutes: 10 }).errors.join(), /single bell was requested/);
  w.exercises[0].bell = 44;
  assert.match(L.validateWorkout(w, profile, { ...request, bellMode: 'double', minutes: 10 }).errors.join(), /no matching pair of 44/);
});

test('EMOM rejects minutes that cannot fit both sides', () => {
  const w = W(emomRaw);
  w.rotation[0].reps = 8; // 8 clean & press each side ~ 60 s
  assert.match(L.validateWorkout(w, profile, { ...request, minutes: 28 }).errors.join(), /too long for one minute/);
});

test('timed and bodyweight prescriptions', () => {
  const w = { name: 'C', why: 'x', format: 'regular', exercises: [
    { ex: 'suitcase_carry', sets: 3, seconds: 40, bell: 53, double: false, rest: 60 },
    { ex: 'pushup', sets: 3, reps: 15, bell: 0, double: false, rest: 60 },
  ] };
  assert.ok(L.validateWorkout(w, profile, { ...request, minutes: 10 }).ok);
  w.exercises[0].seconds = undefined; w.exercises[0].reps = 10;
  assert.match(L.validateWorkout(w, profile, { ...request, minutes: 10 }).errors.join(), /needs seconds/);
  assert.equal(L.fmtPrescription({ ex: 'suitcase_carry', seconds: 40 }), '40 s each side');
  assert.equal(L.fmtBell({ ex: 'pushup', bell: 0 }), 'Bodyweight');
  assert.equal(L.fmtBell({ ex: 'double_press', bell: 35, double: true }), '2 × 35 lb');
});

// ---------- player: regular sets ----------
test('regular player: ready, sets, rest, auto-start, summary', () => {
  const w = W(strengthA);
  let t = 1_000_000;
  const s = P.createSession(w, t);
  assert.equal(s.phase, 'ready');
  assert.deepEqual(P.tick(s, t + 2100), ['pip']);          // 3 s left
  assert.deepEqual(P.tick(s, t + 5000), ['go']);
  assert.equal(s.phase, 'work');
  assert.equal(s.reps, 15);
  t += 5000;
  P.adjustReps(s, -2);                                      // did 13 swings
  P.endSet(s, t + 40_000);
  assert.equal(s.phase, 'rest');
  assert.equal(P.remainingMs(s, t + 40_000), 90_000);
  P.addRest(s, 30);
  assert.equal(P.remainingMs(s, t + 40_000), 120_000);
  assert.deepEqual(P.tick(s, t + 40_000 + 119_000), ['pip']);
  assert.deepEqual(P.tick(s, t + 40_000 + 120_000), ['go']); // starts automatically
  assert.equal(s.phase, 'work');
  assert.equal(s.reps, 15, 'reps reset to target for the next set');
  // finish all remaining sets with skip rest
  let now = t + 200_000;
  while (s.phase !== 'done') {
    P.endSet(s, now);
    if (s.phase === 'rest') P.skipRest(s, now);
    now += 10_000;
  }
  assert.equal(s.log.length, 15);
  const sum = L.summarize(w, s.log, P.elapsedMs(s, now) / 1000);
  assert.equal(sum.sets, 15);
  // swings 13+15*3=58, C&P 4*5*2=40, squats 32, rows 3*8*2=48 => 178
  assert.equal(sum.totalReps, 178);
  assert.deepEqual(sum.byExercise[0].sets, [13, 15, 15, 15]);
});

test('summary total: 179 reps when one swing is dropped (180 planned)', () => {
  const w = W(strengthA);
  const log = [];
  w.exercises.forEach(it => { for (let i = 0; i < it.sets; i++) log.push({ ex: it.ex, reps: it.reps }); });
  log[0].reps = 14;
  assert.equal(L.summarize(w, log, 1900).totalReps, 179);
});

test('pause freezes rest and elapsed time', () => {
  const w = W(strengthA);
  const s = P.createSession(w, 0);
  P.tick(s, 5000);
  P.endSet(s, 35_000);
  P.pause(s, 40_000);
  assert.deepEqual(P.tick(s, 200_000), []);
  assert.equal(s.phase, 'rest');
  P.resume(s, 100_000);                                     // paused 60 s
  assert.equal(P.remainingMs(s, 100_000), 85_000);
  assert.equal(P.elapsedMs(s, 100_000), 35_000);
  P.tick(s, 185_000);
  assert.equal(s.phase, 'work');
});

test('ending early keeps only completed sets', () => {
  const s = P.createSession(W(strengthA), 0);
  P.tick(s, 5000);
  P.endSet(s, 30_000);
  P.skipRest(s, 31_000);
  P.endWorkout(s, 60_000);
  assert.equal(s.phase, 'done');
  assert.equal(s.log.length, 1);
});

// ---------- player: EMOM ----------
test('EMOM: rotates each minute, beeps, logs, ends on time', () => {
  const w = W(emomRaw);
  const s = P.createSession(w, 0);
  P.tick(s, 5000);
  assert.equal(s.phase, 'emom');
  assert.deepEqual(P.tick(s, 5000 + 57_500), ['pip']);
  assert.deepEqual(P.tick(s, 5000 + 60_000), ['go']);
  assert.equal(s.minuteDone, 1);
  assert.equal(s.log[0].ex, 'clean_and_press');
  P.tick(s, 5000 + 8 * 60_000 + 1000);                      // minute 9
  assert.equal(s.minuteDone, 8);
  assert.equal(s.log[4].ex, 'clean_and_press', 'rotation wraps after 4 minutes');
  const ev = P.tick(s, 5000 + 28 * 60_000);
  assert.ok(ev.includes('end'));
  assert.equal(s.log.length, 28);
  const sum = L.summarize(w, s.log, 28 * 60);
  // per 4-minute round: 3*2 + 8 + 15 + 5*2 = 39 reps, 7 rounds
  assert.equal(sum.totalReps, 273);
});

test('EMOM ended early counts finished minutes only', () => {
  const s = P.createSession(W(emomRaw), 0);
  P.tick(s, 5000);
  P.endWorkout(s, 5000 + 150_000);                          // 2.5 minutes in
  assert.equal(s.log.length, 2);
});

// ---------- player: AMRAP ----------
test('AMRAP: rounds, undo, 1-minute warning, time up', () => {
  const w = W(amrapRaw);
  const s = P.createSession(w, 0);
  P.tick(s, 5000);
  P.roundDone(s); P.roundDone(s); P.roundDone(s); P.undoRound(s);
  assert.equal(s.rounds, 2);
  assert.deepEqual(P.tick(s, 5000 + 29 * 60_000), ['warn']);
  assert.deepEqual(P.tick(s, 5000 + 29 * 60_000 + 1000), []);
  assert.ok(P.tick(s, 5000 + 30 * 60_000).includes('end'));
  const sum = L.summarize(w, s.log, 1800, { rounds: s.rounds });
  assert.equal(sum.totalReps, 2 * (10 + 6 + 8));
  assert.equal(sum.rounds, 2);
});

// ---------- stats ----------
test('weekly and monthly counts use a Monday week start', () => {
  const now = new Date(2026, 11, 5, 19, 0);                 // Sat 5 Dec 2026
  const at = (d, h = 9) => ({ endedAt: new Date(2026, 11, d, h).toISOString() });
  const hist = [
    at(5, 8), at(3),
    { endedAt: new Date(2026, 10, 30, 9).toISOString() },  // Mon 30 Nov: this week, last month
    { endedAt: new Date(2026, 10, 29, 9).toISOString() },  // Sun 29 Nov: last week
  ];
  const c = L.countStats(hist, now, 1);
  assert.equal(c.week, 3);
  assert.equal(c.month, 2);
  assert.equal(L.startOfWeek(now, 1).getDate(), 30);
  assert.equal(L.countStats(hist, now, 0).week, 4, 'Sunday start also includes Sun 29 Nov');
  assert.equal(L.groupByWeek(hist, 1).length, 2);
});

// ---------- AI ----------
test('prompt and schema only offer allowed exercises', () => {
  const p = buildPrompt(profile, request);
  assert.match(p, /53/);
  assert.match(p, /Single bell only/);
  assert.ok(!p.includes('- snatch:'));
  const ids = toolSchema(profile).input_schema.properties.options.items.properties.exercises.items.properties.ex.enum;
  assert.ok(ids.includes('goblet_squat') && !ids.includes('tgu'));
});

test('processOptions keeps valid options and reports invalid ones', () => {
  const bad = clone(strengthA); bad.name = 'Bad'; bad.exercises[0].bell = 70;
  const { valid, rejected } = processOptions([clone(strengthA), bad], profile, request);
  assert.equal(valid.length, 1);
  assert.ok(valid[0].id && valid[0].estMinutes > 0 && valid[0].goal === 'strength');
  assert.equal(rejected[0].name, 'Bad');
});

test('generateWorkouts retries once with feedback when options are invalid', async () => {
  const bad = clone(strengthA); bad.exercises[0].ex = 'burpee';
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const opts = calls.length === 1 ? [clone(strengthA), bad, clone(amrapRaw)] : [clone(strengthA)];
    return { ok: true, json: async () => apiResponse(opts) };
  };
  const out = await generateWorkouts({ apiKey: 'k', model: 'm' }, profile, request, fakeFetch);
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[0].content, /unknown exercise "burpee"/);
  assert.equal(out.length, 3);
  assert.equal(calls[0].tool_choice.name, 'submit_workouts');
});

test('generateWorkouts surfaces API errors and a missing key', async () => {
  await assert.rejects(generateWorkouts({ apiKey: '' }, profile, request, async () => ({})), /API key/);
  const f = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) });
  await assert.rejects(generateWorkouts({ apiKey: 'k', model: 'm' }, profile, request, f), /401: invalid x-api-key/);
});

// ---------- storage ----------
test('storage round trip, favorites, backup without the key', () => {
  const mem = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, x) { this.v[k] = x; } };
  const d = S.load(mem);
  assert.equal(d.settings.weekStart, 1);
  d.settings.apiKey = 'secret';
  const w = { id: 'w1', name: 'X' };
  assert.equal(S.toggleFavorite(d, w), true);
  assert.ok(S.isFavorite(d, 'w1'));
  S.save(d, mem);
  assert.equal(S.load(mem).favorites[0].name, 'X');
  const backup = S.exportBackup(d);
  assert.ok(!backup.includes('secret'));
  const restored = S.importBackup({ settings: { apiKey: 'mine' } }, backup);
  assert.equal(restored.settings.apiKey, 'mine');
  assert.equal(S.toggleFavorite(d, w), false);
  assert.throws(() => S.importBackup(d, '{"foo":1}'), /Not a Kettle Workouts backup/);
});
