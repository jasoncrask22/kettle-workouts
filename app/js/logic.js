// Pure workout logic: duration estimates, validation of AI output,
// summaries and history stats. No DOM access, so it runs in Node tests too.
import { EX, CARRIES, COMPLEX_ID, allowedExercises, exOf, canChain } from './exercises.js';

export const FORMATS = ['regular', 'emom', 'amrap'];
export const LIMITS = { sets: 20, reps: 50, seconds: 300, failureSeconds: 3600, chainMin: 2, chainMax: 6 };
const SET_SETUP_SEC = 6;      // getting into position each set
const SIDE_SWITCH_SEC = 4;    // switching sides within a set

// 2 for each-side moves, 1 otherwise. Carries to failure are one continuous
// effort (hands switch freely), so they count once.
export const sidesFactor = (it) => {
  if (typeof it === 'string') it = { ex: it };
  if (it.toFailure) return 1;
  const ex = exOf(it);
  return ex && ex.sides === 'each' ? 2 : 1;
};

// Bells available for a request: home (profile.bells/pairs) or gym.
export function equipmentFor(profile, req) {
  if (req && req.location === 'gym' && profile.gym && profile.gym.bells && profile.gym.bells.length) {
    return { where: 'gym', bells: profile.gym.bells, pairs: profile.gym.pairs || [] };
  }
  return { where: 'home', bells: profile.bells || [], pairs: profile.pairs || [] };
}

// Seconds of work for one set / one prescription (both sides counted).
export function workSeconds(item) {
  const ex = exOf(item);
  if (!ex) return 0;
  const f = sidesFactor(item);
  const base = ex.timed ? (item.seconds || 0) : (item.reps || 0) * ex.secPerRep;
  return base * f + (f === 2 ? SIDE_SWITCH_SEC : 0);
}

// Key that groups log entries / records for the same move.
export const itemKey = (it) => (it.ex === COMPLEX_ID ? `complex:${(it.chain || []).join('+')}` : it.ex);
export const recordKey = (it) => `${it.ex}|${it.bell}|${it.double ? 2 : 1}`;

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
function checkItem(it, where, profile, request, errors, { needsSets, needsRest, format }) {
  const allowed = new Set(allowedExercises(profile).map(e => e.id));
  if (it.ex === COMPLEX_ID) {
    const chain = it.chain || [];
    if (chain.length < LIMITS.chainMin || chain.length > LIMITS.chainMax) {
      errors.push(`${where}: a complex needs ${LIMITS.chainMin}-${LIMITS.chainMax} moves in "chain"`);
    }
    for (const id of chain) {
      const m = EX[id];
      if (!m) { errors.push(`${where}: unknown exercise "${id}" in complex`); continue; }
      if (!allowed.has(id)) errors.push(`${where}: ${m.name} is not allowed for this profile (unknown move or on the avoid list)`);
      if (!canChain(m)) errors.push(`${where}: ${m.name} cannot be part of a complex`);
    }
    if (errors.some(e => e.startsWith(`${where}:`))) return;
  }
  const ex = exOf(it);
  if (!ex) { errors.push(`${where}: unknown exercise "${it.ex}"`); return; }
  if (!ex.isComplex && !allowed.has(ex.id)) errors.push(`${where}: ${ex.name} is not allowed for this profile (unknown move or on the avoid list)`);
  if (needsSets && !(isInt(it.sets) && it.sets >= 1 && it.sets <= LIMITS.sets)) errors.push(`${where}: sets must be 1-${LIMITS.sets}`);
  if (needsRest && !(isInt(it.rest) && it.rest >= 0 && it.rest <= 300)) errors.push(`${where}: rest must be 0-300 seconds`);
  if (it.toFailure) {
    if (!CARRIES.includes(it.ex)) errors.push(`${where}: only carries can be done to failure`);
    if (format !== 'regular') errors.push(`${where}: carries to failure only work in regular sets`);
    if (!(isInt(it.seconds) && it.seconds >= 30 && it.seconds <= LIMITS.failureSeconds)) {
      errors.push(`${where}: a carry to failure needs an expected time in seconds (30-${LIMITS.failureSeconds})`);
    }
  } else if (ex.timed) {
    if (!(isInt(it.seconds) && it.seconds >= 10 && it.seconds <= LIMITS.seconds)) errors.push(`${where}: ${ex.name} needs seconds between 10 and ${LIMITS.seconds}`);
  } else if (!(isInt(it.reps) && it.reps >= 1 && it.reps <= LIMITS.reps)) {
    errors.push(`${where}: reps must be 1-${LIMITS.reps}`);
  }
  if (ex.bodyweight) {
    if (it.bell !== 0) errors.push(`${where}: ${ex.name} is bodyweight, bell must be 0`);
    if (it.double) errors.push(`${where}: ${ex.name} is bodyweight and cannot be double`);
    return;
  }
  const eq = equipmentFor(profile, request);
  const place = eq.where === 'gym' ? 'at the gym' : 'at home';
  if (!eq.bells.includes(it.bell)) errors.push(`${where}: no ${it.bell} lb bell ${place}`);
  if (it.double) {
    if (!ex.double) errors.push(`${where}: ${ex.name} cannot be done with two bells`);
    if (!eq.pairs.includes(it.bell)) errors.push(`${where}: no matching pair of ${it.bell} lb bells ${place}`);
    if (request && request.bellMode === 'single') errors.push(`${where}: single bell was requested`);
  } else {
    if (!ex.single) errors.push(`${where}: ${ex.name} needs two bells`);
    if (request && request.bellMode === 'double') errors.push(`${where}: double bells were requested`);
  }
}

// Normalize loose AI output into the stored shape (numbers rounded, defaults filled).
export function normalize(raw) {
  const num = (v) => (v === undefined || v === null || v === '' ? undefined : Math.round(Number(v)));
  const item = (r) => {
    const it = {
      ex: String(r.ex ?? r.exercise_id ?? ''),
      sets: num(r.sets),
      reps: num(r.reps),
      seconds: num(r.seconds),
      bell: num(r.bell ?? r.bell_lb ?? 0),
      double: Boolean(r.double),
      rest: num(r.rest ?? r.rest_seconds),
    };
    if (it.ex === COMPLEX_ID) {
      it.chain = Array.isArray(r.chain) ? r.chain.map(String) : [];
      const n = String(r.name || r.complex_name || '').trim();
      if (n) it.name = n;
    }
    if (r.toFailure || r.to_failure) it.toFailure = true;
    return it;
  };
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
    list.forEach((it, i) => checkItem(it, `exercise ${i + 1}`, profile, request, errors, { needsSets: true, needsRest: true, format: 'regular' }));
  } else {
    const list = (w.format === 'emom' ? w.rotation : w.round) || [];
    const label = w.format === 'emom' ? 'rotation' : 'round';
    if (!(isInt(w.minutes) && w.minutes >= 3 && w.minutes <= 60)) errors.push('minutes must be 3-60');
    if (list.length < 1 || list.length > 6) errors.push(`${label} needs 1-6 exercises`);
    list.forEach((it, i) => {
      checkItem(it, `${label} ${i + 1}`, profile, request, errors, { needsSets: false, needsRest: false, format: w.format });
      // EMOM: both sides must fit inside the minute with time left to breathe.
      const ex = exOf(it);
      if (w.format === 'emom' && ex && workSeconds(it) > 45) {
        errors.push(`${label} ${i + 1}: ${ex.name} takes about ${Math.round(workSeconds(it))} s, too long for one minute`);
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
  const ex = exOf(entry);
  if (!ex || ex.timed) return 0;
  return (entry.reps || 0) * sidesFactor(entry);
}

// Summary of a finished (or ended early) session.
export function summarize(workout, log, durationSec, extra = {}) {
  const byEx = [];
  const idx = {};
  for (const e of log) {
    const k = itemKey(e);
    if (!(k in idx)) {
      idx[k] = byEx.length;
      const row = { ex: e.ex, sets: [], totalReps: 0, totalSeconds: 0 };
      if (e.chain) { row.chain = e.chain; if (e.name) row.name = e.name; }
      if (e.toFailure) row.toFailure = true;
      byEx.push(row);
    }
    const row = byEx[idx[k]];
    const timed = exOf(e)?.timed;
    row.sets.push(timed ? (e.toFailure ? fmtClock(e.seconds || 0) : `${e.seconds}s`) : e.reps);
    row.totalReps += entryReps(e);
    if (timed) row.totalSeconds += (e.seconds || 0) * sidesFactor(e);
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
  const ex = exOf(it);
  if (!ex) return '';
  if (it.toFailure) return `to failure (~${Math.round((it.seconds || 0) / 60)} min)`;
  const amount = ex.timed ? `${it.seconds} s` : `${it.reps}`;
  const each = ex.sides === 'each' ? ' each side' : '';
  return `${amount}${each}`;
}

export function fmtBell(it) {
  if (exOf(it)?.bodyweight) return 'Bodyweight';
  return it.double ? `2 × ${it.bell} lb` : `${it.bell} lb`;
}

// Best carry-to-failure times: { [recordKey]: { seconds, at } }.
export function updateRecords(records, log, at) {
  const beaten = [];
  for (const e of log) {
    if (!e.toFailure || !e.seconds) continue;
    const k = recordKey(e);
    if (!records[k] || e.seconds > records[k].seconds) {
      records[k] = { seconds: e.seconds, at };
      beaten.push(k);
    }
  }
  return beaten;
}

export function recordLabel(key) {
  const [ex, bell, n] = key.split('|');
  return `${EX[ex] ? EX[ex].name : ex} to failure @ ${n === '2' ? `2 × ${bell}` : bell} lb`;
}
