// Workout player state machine. Time is always passed in (ms timestamps),
// so it survives the phone sleeping the tab and is easy to test.
// tick(now) returns sound events: 'pip' (countdown), 'go' (work starts),
// 'warn' (AMRAP 1 min left), 'end' (workout finished).
import { exOf } from './exercises.js';

// A log entry for one prescription (keeps complex chains and to-failure flags).
function baseEntry(it) {
  const e = { ex: it.ex, bell: it.bell, double: it.double };
  if (it.chain) { e.chain = it.chain; if (it.name) e.name = it.name; }
  if (it.toFailure) e.toFailure = true;
  return e;
}
const amount = (e, it) => { if (exOf(it).timed) e.seconds = it.seconds; else e.reps = it.reps; return e; };

// Seconds on the stopwatch for the current set (carries to failure).
export function setElapsedMs(s, now) {
  if (s.phase !== 'work' || s.setStartMs === undefined) return 0;
  return Math.max(0, elapsedMs(s, now) - s.setStartMs);
}
function startSet(s, at) { s.setStartMs = elapsedMs(s, at); }

export const READY_MS = 5000;

export function createSession(workout, now) {
  const s = {
    workout,
    format: workout.format,
    phase: 'ready',
    readyEndsAt: now + READY_MS,
    t0: null,            // when work actually started (after get-ready)
    pausedAt: null,
    pausedTotal: 0,
    log: [],
    pipped: {},
    events: [],
  };
  if (s.format === 'regular') {
    s.steps = [];
    workout.exercises.forEach((it, exIdx) => {
      for (let set = 1; set <= it.sets; set++) s.steps.push({ exIdx, set });
    });
    s.cursor = 0;
    s.reps = currentItem(s).reps;
    s.restEndsAt = null;
  }
  if (s.format === 'emom') s.minuteDone = 0;
  if (s.format === 'amrap') { s.rounds = 0; s.warned = false; }
  return s;
}

export function currentItem(s) {
  if (s.format !== 'regular') return null;
  const step = s.steps[Math.min(s.cursor, s.steps.length - 1)];
  return s.workout.exercises[step.exIdx];
}

export function nextItem(s) {
  if (s.format !== 'regular' || s.cursor + 1 >= s.steps.length) return null;
  const step = s.steps[s.cursor + 1];
  return { item: s.workout.exercises[step.exIdx], set: step.set, exIdx: step.exIdx };
}

// Active (unpaused) ms since work started.
export function elapsedMs(s, now) {
  if (s.t0 === null) return 0;
  const end = s.endedAt ?? now;
  const pausedNow = s.pausedAt !== null ? end - s.pausedAt : 0;
  return Math.max(0, end - s.t0 - s.pausedTotal - pausedNow);
}

function pipOnce(s, key, out) {
  if (!s.pipped[key]) { s.pipped[key] = true; out.push('pip'); }
}

function logRegularSet(s, now) {
  const it = currentItem(s);
  const entry = { ...baseEntry(it), set: s.steps[s.cursor].set };
  if (it.toFailure) entry.seconds = Math.round(setElapsedMs(s, now) / 1000);
  else if (exOf(it).timed) entry.seconds = it.seconds;
  else entry.reps = s.reps;
  s.log.push(entry);
}

function logRotation(s, minuteIndex) {
  const rot = s.workout.rotation;
  const it = rot[minuteIndex % rot.length];
  s.log.push(amount({ ...baseEntry(it), minute: minuteIndex + 1 }, it));
}

function finish(s, now, out) {
  if (s.phase === 'done') return;
  if (s.pausedAt !== null) { s.pausedTotal += now - s.pausedAt; s.pausedAt = null; }
  if (s.t0 === null) s.t0 = now;
  s.endedAt = now;
  if (s.format === 'amrap') {
    for (let r = 0; r < s.rounds; r++) {
      for (const it of s.workout.round) s.log.push(amount({ ...baseEntry(it), round: r + 1 }, it));
    }
  }
  s.phase = 'done';
  out.push('end');
}

export function tick(s, now) {
  const out = [];
  if (s.phase === 'done' || s.pausedAt !== null) return out;

  if (s.phase === 'ready') {
    const left = Math.ceil((s.readyEndsAt - now) / 1000);
    if (left <= 3 && left >= 1) pipOnce(s, `ready${left}`, out);
    if (now >= s.readyEndsAt) {
      s.t0 = s.readyEndsAt;
      s.phase = s.format === 'regular' ? 'work' : s.format;
      if (s.format === 'regular') s.setStartMs = 0;
      out.push('go');
    } else return out;
  }

  if (s.phase === 'rest') {
    const left = Math.ceil((s.restEndsAt - now) / 1000);
    if (left <= 3 && left >= 1) pipOnce(s, `rest${s.cursor}-${left}`, out);
    if (now >= s.restEndsAt) {
      s.cursor += 1;
      s.reps = currentItem(s).reps;
      s.phase = 'work';
      startSet(s, Math.min(now, s.restEndsAt));
      s.restEndsAt = null;
      out.push('go');
    }
  }

  if (s.phase === 'emom') {
    const total = s.workout.minutes;
    const el = elapsedMs(s, now);
    const minute = Math.floor(el / 60000);
    while (s.minuteDone < Math.min(minute, total)) {
      logRotation(s, s.minuteDone);
      s.minuteDone += 1;
      if (s.minuteDone < total) out.push('go');
    }
    if (minute >= total) { finish(s, now, out); return out; }
    const secLeft = Math.ceil((60000 - (el % 60000)) / 1000);
    if (secLeft <= 3 && secLeft >= 1) pipOnce(s, `emom${minute}-${secLeft}`, out);
  }

  if (s.phase === 'amrap') {
    const left = s.workout.minutes * 60000 - elapsedMs(s, now);
    if (!s.warned && left <= 60000 && s.workout.minutes > 1) { s.warned = true; out.push('warn'); }
    if (left <= 0) finish(s, now, out);
  }
  return out;
}

// ---- user actions ----
export function adjustReps(s, delta) {
  if (s.phase !== 'work') return;
  s.reps = Math.max(0, Math.min(99, s.reps + delta));
}

export function endSet(s, now) {
  if (s.phase !== 'work') return [];
  const out = [];
  logRegularSet(s, now);
  if (s.cursor + 1 >= s.steps.length) { finish(s, now, out); return out; }
  const rest = currentItem(s).rest || 0;
  if (rest <= 0) {
    s.cursor += 1;
    s.reps = currentItem(s).reps;
    startSet(s, now);
    out.push('go');
    return out;
  }
  s.phase = 'rest';
  s.restTotal = rest * 1000;
  s.restEndsAt = now + rest * 1000;
  return out;
}

export function addRest(s, sec) {
  if (s.phase !== 'rest') return;
  s.restEndsAt += sec * 1000;
  s.restTotal += sec * 1000;
}

export function skipRest(s, now) {
  if (s.phase !== 'rest') return [];
  s.restEndsAt = now;
  return tick(s, now);
}

export function roundDone(s) { if (s.phase === 'amrap') s.rounds += 1; }
export function undoRound(s) { if (s.phase === 'amrap' && s.rounds > 0) s.rounds -= 1; }

export function pause(s, now) {
  if (s.phase === 'done' || s.pausedAt !== null) return;
  s.pausedAt = now;
}

export function resume(s, now) {
  if (s.pausedAt === null) return;
  const d = now - s.pausedAt;
  s.pausedAt = null;
  if (s.phase === 'ready') s.readyEndsAt += d;
  else s.pausedTotal += d;
  if (s.phase === 'rest') s.restEndsAt += d;
}

export function endWorkout(s, now) {
  const out = [];
  if (s.format === 'emom' && s.phase === 'emom') {
    // Count the minutes already finished; the current partial minute is not counted.
    tick(s, now);
  }
  finish(s, now, out);
  return out;
}

// Remaining ms in the current timed phase, for display.
export function remainingMs(s, now) {
  const at = s.pausedAt ?? now;
  if (s.phase === 'ready') return s.readyEndsAt - at;
  if (s.phase === 'rest') return s.restEndsAt - at;
  if (s.phase === 'emom') return 60000 - (elapsedMs(s, now) % 60000);
  if (s.phase === 'amrap') return s.workout.minutes * 60000 - elapsedMs(s, now);
  return 0;
}
