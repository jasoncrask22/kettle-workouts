// Pure workout logic: duration estimates, validation of AI output,
// summaries and history stats. No DOM access, so it runs in Node tests too.
import { EX, allowedExercises } from './exercises.js';

export const FORMATS = ['regular', 'emom', 'amrap'];
const SET_SETUP_SEC = 6;      // getting into position each set
const SIDE_SWITCH_SEC = 4;    // switching sides within a set

export const sidesFactor = (exId) => (EX[exId] && EX[exId].sides === 'each' ? 2 : 1);

// Seconds of work for one set / one prescription (both sides counted).
export function workSeconds(item) {
  const ex = EX[item.ex];
  if (!ex) return 0;
  const f = sidesFactor(item.ex);
  const base = ex.timed ? (item.seconds || 0) : (item.reps || 0) * ex.secPerRep;
  return base * f + (f === 2 ? SIDE_SWITCH_SEC : 0);
}

// Estimated duration in seconds, warm-up excluded.
export function estimateSeconds(w) {
  if (w.format === 'emom' || w.format === 'amrap') return (w.minutes || 0) * 60;
  const items = w.exercises || [];
  let total = 0;
  let restCount = 0;
  items.forEach((it, i) => {
    total += it.sets * (workSeconds(it) + SET_SETUP_SEC);
    // Rest after every set except the very last set of the workout.
    const rests = i === items.length - 1 ? it.sets - 1 : it.sets;
    total += rests * (it.rest || 0);
    restCount += rests;
  });
  return Math.round(total);
}

export const estimateMinutes = (w) => Math.round(estimateSeconds(w) / 60);

const isInt = (n) => Number.isInteger(n);

// Check one prescription against the library and profile.
function checkItem(it, where, profile, request, errors, { needsSets, needsRest }) {
  const ex = EX[it.ex];
  if (!ex) { errors.push(`${where}: unknown exercise "${it.ex}"`); return; }
  const allowed = new Set(allowedExercises(profile).map(e => e.id));
  if (!allowed.has(ex.id)) errors.push(`${where}: ${ex.name} is not allowed for this profile (unknown move or on the avoid list)`);
  if (needsSets && !(isInt(it.sets) && it.sets >= 1 && it.sets <= 10)) errors.push(`${where}: sets must be 1-10`);
  if (needsRest && !(isInt(it.rest) && it.rest >= 0 && it.rest <= 300)) errors.push(`${where}: rest must be 0-300 seconds`);
  if (ex.timed) {
    if (!(isInt(it.seconds) && it.seconds >= 10 && it.seconds <= 180)) errors.push(`${where}: ${ex.name} needs seconds between 10 and 180`);
  } else if (!(isInt(it.reps) && it.reps >= 1 && it.reps <= 50)) {
    errors.push(`${where}: reps must be 1-50`);
  }
  if (ex.bodyweight) {
    if (it.bell !== 0) errors.push(`${where}: ${ex.name} is bodyweight, bell must be 0`);
    if (it.double) errors.push(`${where}: ${ex.name} is bodyweight and cannot be double`);
    return;
  }
  const owned = profile.bells || [];
  if (!owned.includes(it.bell)) errors.push(`${where}: ${it.bell} lb bell is not owned`);
  if (it.double) {
    if (!ex.double) errors.push(`${where}: ${ex.name} cannot be done with two bells`);
    if (!(profile.pairs || []).includes(it.bell)) errors.push(`${where}: no matching pair of ${it.bell} lb bells`);
    if (request && request.bellMode === 'single') errors.push(`${where}: single bell was requested`);
  } else {
    if (!ex.single) errors.push(`${where}: ${ex.name} needs two bells`);
    if (request && request.bellMode === 'double') errors.push(`${where}: double bells were requested`);
  }
}

// Normalize loose AI output into the stored shape (numbers rounded, defaults filled).
export function normalize(raw) {
  const num = (v) => (v === undefined || v === null || v === '' ? undefined : Math.round(Number(v)));
  const item = (r) => ({
    ex: String(r.ex ?? r.exercise_id ?? ''),
    sets: num(r.sets),
    reps: num(r.reps),
    seconds: num(r.seconds),
    bell: num(r.bell ?? r.bell_lb ?? 0),
    double: Boolean(r.double),
    rest: num(r.rest ?? r.rest_seconds),
  });
  const w = {
    name: String(raw.name || '').trim(),
    format: String(raw.format || '').toLowerCase(),
    why: String(raw.why || '').trim(),
    warmup: Array.isArray(raw.warmup) ? raw.warmup.map(String).filter(Boolean) : [],
  };
  if (w.format === 'regular') w.exercises = (raw.exercises || []).map(item);
  if (w.format === 'emom') { w.minutes = num(raw.minutes); w.rotation = (raw.rotation || raw.exercises || []).map(item); }
  if (w.format === 'amrap') { w.minutes = num(raw.minutes); w.round = (raw.round || raw.exercises || []).map(item); }
  return w;
}

// Validate a normalized workout. Returns { ok, errors }.
export function validateWorkout(w, profile, request) {
  const errors = [];
  if (!w.name) errors.push('missing name');
  if (!w.why) errors.push('missing "why it fits"');
  if (!FORMATS.includes(w.format)) { errors.push(`unknown format "${w.format}"`); return { ok: false, errors }; }

  if (w.format === 'regular') {
    const list = w.exercises || [];
    if (list.length < 1 || list.length > 8) errors.push('regular workouts need 1-8 exercises');
    list.forEach((it, i) => checkItem(it, `exercise ${i + 1}`, profile, request, errors, { needsSets: true, needsRest: true }));
  } else {
    const list = (w.format === 'emom' ? w.rotation : w.round) || [];
    const label = w.format === 'emom' ? 'rotation' : 'round';
    if (!(isInt(w.minutes) && w.minutes >= 3 && w.minutes <= 60)) errors.push('minutes must be 3-60');
    if (list.length < 1 || list.length > 6) errors.push(`${label} needs 1-6 exercises`);
    list.forEach((it, i) => {
      checkItem(it, `${label} ${i + 1}`, profile, request, errors, { needsSets: false, needsRest: false });
      // EMOM: both sides must fit inside the minute with time left to breathe.
      if (w.format === 'emom' && EX[it.ex] && workSeconds(it) > 45) {
        errors.push(`${label} ${i + 1}: ${EX[it.ex].name} takes about ${Math.round(workSeconds(it))} s, too long for one minute`);
      }
    });
  }

  if (errors.length === 0 && request && request.minutes) {
    const est = estimateSeconds(w) / 60;
    const tol = Math.max(5, request.minutes * 0.25);
    if (Math.abs(est - request.minutes) > tol) {
      errors.push(`estimated ${Math.round(est)} min is too far from the requested ${request.minutes} min`);
    }
  }
  return { ok: errors.length === 0, errors };
}

// Reps actually done for one log entry, counting both sides for each-side moves.
export function entryReps(entry) {
  const ex = EX[entry.ex];
  if (!ex || ex.timed) return 0;
  return (entry.reps || 0) * sidesFactor(entry.ex);
}

// Summary of a finished (or ended early) session.
export function summarize(workout, log, durationSec, extra = {}) {
  const byEx = [];
  const idx = {};
  for (const e of log) {
    if (!(e.ex in idx)) { idx[e.ex] = byEx.length; byEx.push({ ex: e.ex, sets: [], totalReps: 0, totalSeconds: 0 }); }
    const row = byEx[idx[e.ex]];
    row.sets.push(EX[e.ex]?.timed ? `${e.seconds}s` : e.reps);
    row.totalReps += entryReps(e);
    if (EX[e.ex]?.timed) row.totalSeconds += (e.seconds || 0) * sidesFactor(e.ex);
  }
  return {
    durationSec: Math.round(durationSec),
    sets: log.length,
    totalReps: byEx.reduce((s, r) => s + r.totalReps, 0),
    byExercise: byEx,
    ...extra,
  };
}

// Start of the week containing `date`. weekStart: 0 = Sunday, 1 = Monday.
export function startOfWeek(date, weekStart = 1) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() - weekStart + 7) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

export function countStats(history, now = new Date(), weekStart = 1) {
  const wk = startOfWeek(now, weekStart).getTime();
  const mo = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let week = 0, month = 0;
  for (const h of history) {
    const t = new Date(h.endedAt).getTime();
    if (t >= wk && t <= now.getTime()) week++;
    if (t >= mo && t <= now.getTime()) month++;
  }
  return { week, month };
}

// Group history entries (newest first) by week label.
export function groupByWeek(history, weekStart = 1) {
  const groups = [];
  const sorted = [...history].sort((a, b) => new Date(b.endedAt) - new Date(a.endedAt));
  for (const h of sorted) {
    const key = startOfWeek(new Date(h.endedAt), weekStart).toISOString();
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, start: new Date(key), items: [] }; groups.push(g); }
    g.items.push(h);
  }
  return groups;
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtPrescription(it) {
  const ex = EX[it.ex];
  if (!ex) return '';
  const amount = ex.timed ? `${it.seconds} s` : `${it.reps}`;
  const each = ex.sides === 'each' ? ' each side' : '';
  return `${amount}${each}`;
}

export function fmtBell(it) {
  if (EX[it.ex]?.bodyweight) return 'Bodyweight';
  return it.double ? `2 × ${it.bell} lb` : `${it.bell} lb`;
}
