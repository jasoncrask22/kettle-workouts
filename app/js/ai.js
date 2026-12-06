// Workout generation through the Claude API (called straight from the phone
// with the user's own key). Output is forced through a tool schema and then
// validated locally; anything invalid is never shown.
import { EX, KNOWN_MOVES, AVOID_AREAS, allowedExercises } from './exercises.js';
import { normalize, validateWorkout, estimateMinutes } from './logic.js';
import { uid } from './storage.js';

export const API_URL = 'https://api.anthropic.com/v1/messages';

const label = (list, id) => (list.find(x => x.id === id) || {}).label || id;

export function profileText(p) {
  const b = p.benchmarks || {};
  const bm = (x, unit = '') => (x && x.reps ? `${x.reps}${unit}${x.bell ? ` @ ${x.bell} lb` : ''}` : 'not given');
  return [
    `Bells owned (lb): ${p.bells.join(', ') || 'none'}`,
    `Matching pairs (lb): ${(p.pairs || []).join(', ') || 'none, so no double-bell work'}`,
    `Kettlebell experience: ${p.experience}`,
    `Moves done with good form: ${p.knownMoves.map(m => label(KNOWN_MOVES, m)).join(', ') || 'none'}`,
    `Benchmarks (max reps with good form): two-hand swings ${bm(b.swings)}; strict press weaker arm ${bm(b.press)}; goblet squats ${bm(b.squats)}; push-ups ${b.pushups ? b.pushups : 'not given'}; 5-min swing test ${b.swingTest ? `${b.swingTest.reps} swings @ ${b.swingTest.bell} lb` : 'not done'}`,
    `Areas to avoid: ${(p.avoidAreas || []).map(a => label(AVOID_AREAS, a)).join(', ') || 'none'}`,
    `Notes from the user: ${p.avoidNotes || 'none'}`,
  ].join('\n');
}

export function buildPrompt(profile, req) {
  const allowed = allowedExercises(profile);
  const lib = allowed.map(e => {
    const bits = [e.sides === 'each' ? 'each side' : 'both hands/bilateral'];
    if (e.timed) bits.push('timed: use seconds, not reps');
    if (e.bodyweight) bits.push('bodyweight: bell 0');
    bits.push(e.single && e.double ? 'single or double' : e.double ? 'double only' : 'single only');
    return `- ${e.id}: ${e.name} (${bits.join('; ')}; focus ${e.focus.join('/')})`;
  }).join('\n');

  const bellRule = {
    single: 'Single bell only: every item has double=false.',
    double: 'Double bells: every bell item uses double=true with a pair weight (bodyweight items stay single).',
    either: 'Single or double bells are both fine.',
  }[req.bellMode];

  return `You are an experienced kettlebell coach programming one session for one person.

PROFILE
${profileText(profile)}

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
- Give exactly 3 different options. Vary the format where it suits the goal (regular sets, EMOM, AMRAP); strength usually suits regular sets.
- Only use exercise ids from the library above.
- "bell" must be one of the owned weights in lb (0 for bodyweight). Double work needs a matching pair of that weight.
- ${bellRule}
- Standard difficulty: reps per set around 60% of the user's max reps on related benchmarks. Advanced: heavier bells and/or shorter rest.
- Each-side moves: reps are per side, both sides done in the same set (regular) or the same minute (EMOM). Keep EMOM reps low enough that both sides fit in about 35-40 seconds.
- Regular format: each exercise has sets, reps (or seconds for timed moves), and rest in seconds between sets.
- EMOM: "minutes" total and a rotation in "exercises"; minute N does exercise N mod length. No sets or rest.
- AMRAP: "minutes" and one round in "exercises". No sets or rest.
- Estimate time realistically: count both sides and all rest. The session must land within a few minutes of ${req.minutes} minutes.
- "why" is one or two sentences on why it fits the goal.
Call the submit_workouts tool.`;
}

export function toolSchema(profile) {
  const ids = allowedExercises(profile).map(e => e.id);
  const item = {
    type: 'object',
    properties: {
      ex: { type: 'string', enum: ids },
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
      max_tokens: 4000,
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
export async function generateWorkouts(settings, profile, req, fetchImpl = globalThis.fetch.bind(globalThis)) {
  if (!settings.apiKey) throw new Error('Add your Claude API key in Settings first.');
  const prompt = buildPrompt(profile, req);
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
