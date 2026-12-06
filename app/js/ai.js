// Workout generation through the Claude API (called straight from the phone
// with the user's own key). Output is forced through a tool schema and then
// validated locally; anything invalid is never shown.
import { EX, KNOWN_MOVES, AVOID_AREAS, CARRIES, COMPLEX_ID, allowedExercises, canChain, exOf } from './exercises.js';
import { normalize, validateWorkout, estimateMinutes, equipmentFor, recordLabel, fmtClock, LIMITS } from './logic.js';
import { uid } from './storage.js';

export const API_URL = 'https://api.anthropic.com/v1/messages';

const label = (list, id) => (list.find(x => x.id === id) || {}).label || id;

export function profileText(p, req) {
  const b = p.benchmarks || {};
  const bm = (x, unit = '') => (x && x.reps ? `${x.reps}${unit}${x.bell ? ` @ ${x.bell} lb` : ''}` : 'not given');
  const eq = equipmentFor(p, req);
  const lines = [
    `Training today at: ${eq.where === 'gym' ? 'the gym' : 'home'}`,
    `Bells available today (lb): ${eq.bells.join(', ') || 'none'}`,
    `Matching pairs available today (lb): ${eq.pairs.join(', ') || 'none, so no double-bell work'}`,
  ];
  if (p.gym && eq.where === 'gym') lines.push(`(At home they only have: ${p.bells.join(', ')} lb.)`);
  if (p.gym && eq.where === 'home') lines.push(`(At the gym they also have: ${p.gym.bells.join(', ')} lb.)`);
  lines.push(
    `Kettlebell experience: ${p.experience}`,
    `Moves done with good form: ${p.knownMoves.map(m => label(KNOWN_MOVES, m)).join(', ') || 'none'}`,
    `Benchmarks (max reps with good form): two-hand swings ${bm(b.swings)}; strict press weaker arm ${bm(b.press)}; goblet squats ${bm(b.squats)}; push-ups ${b.pushups ? b.pushups : 'not given'}; 5-min swing test ${b.swingTest ? `${b.swingTest.reps} swings @ ${b.swingTest.bell} lb` : 'not done'}`,
    `Areas to avoid: ${(p.avoidAreas || []).map(a => label(AVOID_AREAS, a)).join(', ') || 'none'}`,
    `Injury / limitation notes: ${p.avoidNotes || 'none'}`,
  );
  return lines.join('\n');
}

const DAY = 86400000;
const shortDate = (d) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function itemText(it) {
  const ex = exOf(it);
  if (!ex) return it.ex;
  const name = ex.isComplex ? `Complex [${ex.parts.map(p => p.name).join(' > ')}]` : ex.name;
  const amount = it.toFailure ? 'to failure' : ex.timed ? `${it.seconds}s` : `${it.reps}${ex.sides === 'each' ? '/side' : ''}`;
  const sets = it.sets && !it.toFailure ? `${it.sets}x` : '';
  const bell = ex.bodyweight ? 'bodyweight' : `${it.double ? '2x' : ''}${it.bell} lb`;
  return `${name} ${sets}${amount} @ ${bell}`;
}

// What they did recently, newest first, so the coach can balance the week.
export function recentText(history = [], now = new Date(), days = 10) {
  const cutoff = now.getTime() - days * DAY;
  const recent = history
    .filter(h => new Date(h.endedAt).getTime() >= cutoff && new Date(h.endedAt).getTime() <= now.getTime())
    .sort((a, b) => new Date(b.endedAt) - new Date(a.endedAt));
  if (!recent.length) return `Nothing logged in the last ${days} days.`;
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  return recent.map(h => {
    const d = new Date(h.endedAt); d.setHours(0, 0, 0, 0);
    const ago = Math.round((today - d) / DAY);
    const when = `${shortDate(h.endedAt)} (${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`})`;
    if (h.kind === 'run') {
      const r = h.run || {};
      return `- ${when}: RUN ${r.minutes || '?'} min${r.miles ? `, ${r.miles} mi` : ''}${r.note ? ` (${r.note})` : ''}`;
    }
    const w = h.workout;
    const items = (w.format === 'regular' ? w.exercises : w.format === 'emom' ? w.rotation : w.round) || [];
    const head = [w.goal, w.difficulty, w.format, `${Math.round((h.summary?.durationSec || 0) / 60)} min`].filter(Boolean).join(', ');
    return `- ${when}: "${w.name}" (${head}): ${items.map(itemText).join('; ')}`;
  }).join('\n');
}

export function recordsText(records = {}) {
  const keys = Object.keys(records);
  if (!keys.length) return 'none logged yet';
  return keys.map(k => `${recordLabel(k)}: ${fmtClock(records[k].seconds)}`).join('; ');
}

const DIFFICULTY_RULE = {
  light: 'LIGHT: an easier, conditioning-style day. Use the lighter bells available, moderate-to-high reps at an easy, steady pace (about 6/10 effort), short rest, EMOM or AMRAP formats welcome. If only heavy bells are available, keep reps low, pace easy, and lean on carries and bodyweight moves.',
  standard: 'STANDARD: reps per set around 60% of the user\'s max reps on related benchmarks; solid but repeatable effort.',
  advanced: 'ADVANCED: heavier bells, more total sets, and/or shorter rest. Still stop every set with good form.',
};

const GOAL_RULE = {
  strength: 'Strength: the heaviest bells they can move well, low reps (2-5 per side), lots of sets (8-15 on the main lift or complex), full rest (90-180 s).',
  power: 'Power: explosive moves (swings, cleans, push presses, snatches if allowed) and complexes built around them. Crisp low-rep sets (2-5 per side), end each set before speed drops, 60-120 s rest, high set counts.',
  conditioning: 'Conditioning: keep moving, lighter-to-moderate bells, EMOM/AMRAP or short-rest circuits; carries are great here.',
  muscle: 'Muscle: moderate bells, 6-12 reps, 3-5 sets, 60-90 s rest, controlled tempo.',
  general: 'General fitness: a balanced mix of hinge, squat, press, pull and carry.',
};

export function buildPrompt(profile, req, context = {}) {
  const allowed = allowedExercises(profile);
  const lib = allowed.map(e => {
    const bits = [e.sides === 'each' ? 'each side' : 'both hands/bilateral'];
    if (e.timed) bits.push('timed: use seconds, not reps');
    if (CARRIES.includes(e.id)) bits.push('can be to_failure');
    if (e.bodyweight) bits.push('bodyweight: bell 0');
    bits.push(e.single && e.double ? 'single or double' : e.double ? 'double only' : 'single only');
    return `- ${e.id}: ${e.name} (${bits.join('; ')}; focus ${e.focus.join('/')})`;
  }).join('\n');
  const chainable = allowed.filter(canChain).map(e => e.id);

  const bellRule = {
    single: 'Single bell only: every item has double=false.',
    double: 'Double bells: every bell item uses double=true with a pair weight (bodyweight items stay single).',
    either: 'Single or double bells are both fine.',
  }[req.bellMode];

  const notes = (profile.trainingNotes || '').trim();
  return `You are an experienced kettlebell and strength coach programming one session for one athlete.

${notes ? `HOW THIS ATHLETE TRAINS (their own words; follow it closely)
${notes}

` : ''}PROFILE
${profileText(profile, req)}

RECENT TRAINING (last 10 days, newest first)
${recentText(context.history, context.now || new Date())}

BEST CARRY-TO-FAILURE TIMES
${recordsText(context.records)}

REQUEST
Goal: ${req.goal}
Target duration: ${req.minutes} minutes (warm-up not counted)
Body focus: ${req.focus}
Difficulty: ${req.difficulty}
Bells: ${req.bellMode}
Warm-up: ${req.warmup ? 'include 3-5 short warm-up items (about 5 minutes total)' : 'none, return an empty warmup list'}

EXERCISE LIBRARY (use only these ids)
${lib}

RULES
- Give exactly 3 different options. Vary the format where it suits the goal (regular sets, EMOM, AMRAP); strength and power usually suit regular sets.
- Only use exercise ids from the library above, or "complex" (see below).
- "bell" must be one of the weights available today in lb (0 for bodyweight). Double work needs a matching pair of that weight available today.
- ${bellRule}
- Goal: ${GOAL_RULE[req.goal] || GOAL_RULE.general}
- Difficulty: ${DIFFICULTY_RULE[req.difficulty] || DIFFICULTY_RULE.standard}
- Use the recent training: don't repeat yesterday's main lifts heavy, balance hinge/squat/press/pull/carry across the week, and progress gradually from loads they have handled recently (a bit more weight, reps or sets than last time, not a big jump). If they ran or did a hard session yesterday, go easier on the legs.
- Work the core in almost everything: prefer single-arm and offset loading, racked and overhead positions, carries and anti-rotation work when they fit.
- Each-side moves: reps are per side, both sides done in the same set (regular) or the same minute (EMOM). Keep EMOM reps low enough that both sides fit in about 35-40 seconds.
- Regular format: each exercise has sets (1-${LIMITS.sets}), reps (or seconds for timed moves), and rest in seconds between sets.
- EMOM: "minutes" total and a rotation in "exercises"; minute N does exercise N mod length. No sets or rest.
- AMRAP: "minutes" and one round in "exercises". No sets or rest.
${chainable.length >= 2 ? `- COMPLEXES: set ex="complex", "chain" = ${LIMITS.chainMin}-${LIMITS.chainMax} ids done back to back without setting the bell down (one rep = every move in order), and a short "name". "reps" is reps per side if any move is one-sided. Chain ids allowed: ${chainable.join(', ')}. Use single-arm versions for single-bell complexes, double versions for double-bell ones. Complexes are ideal for strength and power days.\n` : ''}- CARRIES TO FAILURE: for ${CARRIES.join(', ')} you may set to_failure=true (regular format only, usually 1 set, near the end). The athlete carries until grip fails, switching hands freely; "seconds" is your expected time based on their best time. Otherwise timed moves use 10-${LIMITS.seconds} seconds.
- Estimate time realistically: count both sides, all rest, and expected carry-to-failure time. The session must land within a few minutes of ${req.minutes} minutes.
- "why" is one or two sentences on why it fits the goal and this week's training.
Call the submit_workouts tool.`;
}

export function toolSchema(profile) {
  const allowed = allowedExercises(profile);
  const ids = allowed.map(e => e.id);
  const chainIds = allowed.filter(canChain).map(e => e.id);
  const item = {
    type: 'object',
    properties: {
      ex: { type: 'string', enum: chainIds.length >= 2 ? [...ids, COMPLEX_ID] : ids },
      chain: { type: 'array', items: { type: 'string', enum: chainIds }, description: 'complex only: moves in order, one rep = all of them' },
      name: { type: 'string', description: 'complex only: short name' },
      to_failure: { type: 'boolean', description: 'carries only: go until grip fails; seconds = expected time' },
      sets: { type: 'integer', description: 'regular format only' },
      reps: { type: 'integer', description: 'per side for each-side moves; omit for timed moves' },
      seconds: { type: 'integer', description: 'timed moves only, per side' },
      bell: { type: 'integer', description: 'lb, one of the owned bells; 0 for bodyweight' },
      double: { type: 'boolean' },
      rest: { type: 'integer', description: 'seconds between sets, regular format only' },
    },
    required: ['ex', 'bell', 'double'],
  };
  return {
    name: 'submit_workouts',
    description: 'Submit exactly three workout options.',
    input_schema: {
      type: 'object',
      properties: {
        options: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              format: { type: 'string', enum: ['regular', 'emom', 'amrap'] },
              why: { type: 'string' },
              warmup: { type: 'array', items: { type: 'string' } },
              minutes: { type: 'integer', description: 'EMOM/AMRAP total minutes' },
              exercises: { type: 'array', items: item },
            },
            required: ['name', 'format', 'why', 'warmup', 'exercises'],
          },
        },
      },
      required: ['options'],
    },
  };
}

async function callClaude(settings, profile, prompt, fetchImpl) {
  const res = await fetchImpl(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': settings.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: 6000,
      tools: [toolSchema(profile)],
      tool_choice: { type: 'tool', name: 'submit_workouts' },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); if (j.error?.message) msg += `: ${j.error.message}`; } catch { /* ignore */ }
    throw new Error(msg);
  }
  const data = await res.json();
  const block = (data.content || []).find(c => c.type === 'tool_use');
  if (!block) throw new Error('The AI did not return workouts');
  return block.input.options || [];
}

// Turn raw options into validated, display-ready workouts.
export function processOptions(rawOptions, profile, req) {
  const valid = [], rejected = [];
  for (const raw of rawOptions) {
    const w = normalize(raw);
    const v = validateWorkout(w, profile, req);
    if (v.ok) {
      valid.push({
        ...w,
        id: uid(),
        goal: req.goal, focus: req.focus, difficulty: req.difficulty, bellMode: req.bellMode,
        location: equipmentFor(profile, req).where,
        requestedMinutes: req.minutes,
        warmup: req.warmup ? w.warmup : [],
        estMinutes: estimateMinutes(w),
        createdAt: new Date().toISOString(),
      });
    } else rejected.push({ name: w.name || '(unnamed)', errors: v.errors });
  }
  return { valid, rejected };
}

// Up to two API calls; the second one gets the validation errors as feedback.
// context: { history, records, now } so the coach sees the recent week.
export async function generateWorkouts(settings, profile, req, fetchImpl = globalThis.fetch.bind(globalThis), context = {}) {
  if (!settings.apiKey) throw new Error('Add your Claude API key in Settings first.');
  const prompt = buildPrompt(profile, req, context);
  let { valid, rejected } = processOptions(await callClaude(settings, profile, prompt, fetchImpl), profile, req);
  if (valid.length < 3 && rejected.length) {
    const feedback = rejected.map(r => `"${r.name}": ${r.errors.join('; ')}`).join('\n');
    const retry = `${prompt}\n\nA previous attempt had invalid options:\n${feedback}\nFix these problems. Return 3 new valid options.`;
    try {
      const second = processOptions(await callClaude(settings, profile, retry, fetchImpl), profile, req);
      valid = valid.concat(second.valid).slice(0, 3);
      rejected = second.rejected;
    } catch (e) {
      if (!valid.length) throw e;
    }
  }
  if (!valid.length) {
    throw new Error('The AI returned no valid workouts. ' + rejected.map(r => r.errors[0]).join(' / '));
  }
  return valid;
}

export { EX };
