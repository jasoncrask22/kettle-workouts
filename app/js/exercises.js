// Exercise library. The AI may only program exercises from this list.
// requires: moves the user must have checked as "done with good form".
// sides: "both" = one bell/two hands or bilateral; "each" = done per side.
// single/double: whether it can be done with one bell / a matching pair.
// tags: body areas stressed, matched against the avoid list.
// secPerRep: rough time per rep (per side) for duration estimates.
// timed: work is prescribed in seconds instead of reps.

export const KNOWN_MOVES = [
  { id: 'swing', label: 'Swing' },
  { id: 'goblet_squat', label: 'Goblet squat' },
  { id: 'clean', label: 'Clean' },
  { id: 'press', label: 'Press' },
  { id: 'snatch', label: 'Snatch' },
  { id: 'tgu', label: 'Turkish get-up' },
  { id: 'windmill', label: 'Windmill' },
];

export const AVOID_AREAS = [
  { id: 'overhead', label: 'Overhead work (shoulders)' },
  { id: 'knees', label: 'Deep knee bending' },
  { id: 'lowerback', label: 'Hinging / lower back' },
  { id: 'wrists', label: 'Wrist-heavy (racked / snatch)' },
  { id: 'floor', label: 'Getting down to the floor' },
];

export const FOCUSES = [
  { id: 'full', label: 'Full body' },
  { id: 'upper', label: 'Upper' },
  { id: 'lower', label: 'Lower' },
  { id: 'core', label: 'Core' },
];

export const GOALS = [
  { id: 'strength', label: 'Strength' },
  { id: 'conditioning', label: 'Conditioning' },
  { id: 'power', label: 'Power' },
  { id: 'muscle', label: 'Muscle' },
  { id: 'general', label: 'General fitness' },
];

export const BELL_SIZES = [18, 26, 35, 44, 53, 62, 70];

const E = (id, name, o) => ({
  id, name,
  requires: [], focus: ['full'], sides: 'both', single: true, double: false,
  tags: [], secPerRep: 2.5, timed: false, bodyweight: false, cue: '',
  ...o,
});

export const EXERCISES = [
  E('two_hand_swing', 'Two-hand swing', { requires: ['swing'], focus: ['lower', 'full'], tags: ['lowerback'], secPerRep: 1.5, cue: 'Hike it back, snap the hips, let the bell float to chest height.' }),
  E('one_arm_swing', 'One-arm swing', { requires: ['swing'], focus: ['lower', 'full', 'core'], sides: 'each', tags: ['lowerback'], secPerRep: 1.5, cue: 'Square shoulders, resist the twist, same hip snap as two-hand.' }),
  E('double_swing', 'Double swing', { requires: ['swing'], focus: ['lower', 'full'], single: false, double: true, tags: ['lowerback'], secPerRep: 1.7, cue: 'Wide stance, bells between the thighs, crisp lockout.' }),
  E('high_pull', 'Swing high pull', { requires: ['swing'], focus: ['upper', 'full'], sides: 'each', tags: ['lowerback'], secPerRep: 1.7, cue: 'Hip snap first, then pull the elbow back and high.' }),
  E('goblet_squat', 'Goblet squat', { requires: ['goblet_squat'], focus: ['lower', 'full'], tags: ['knees'], secPerRep: 3, cue: 'Bell on the chest, elbows inside the knees, sit between the heels.' }),
  E('double_front_squat', 'Double front squat', { requires: ['goblet_squat', 'clean'], focus: ['lower', 'full'], single: false, double: true, tags: ['knees', 'wrists'], secPerRep: 3, cue: 'Clean both bells to the rack, brace hard, drive up through the mid-foot.' }),
  E('rack_squat', 'Single-arm front rack squat', { requires: ['clean', 'goblet_squat'], focus: ['lower', 'core', 'full'], sides: 'each', tags: ['knees', 'wrists'], secPerRep: 3, cue: 'Bell racked on one side, ribs down, fight the lean and squat straight down and up.' }),
  E('thruster', 'Single-arm thruster', { requires: ['clean', 'goblet_squat', 'press'], focus: ['full', 'core'], sides: 'each', tags: ['knees', 'wrists', 'overhead'], secPerRep: 3.5, cue: 'Squat from the rack, drive out of the hole and ride the momentum into the press.' }),
  E('suitcase_deadlift', 'Suitcase deadlift', { focus: ['lower', 'core'], sides: 'each', tags: ['lowerback'], secPerRep: 3, cue: 'Bell beside the foot, hips back, stand up without leaning toward the bell.' }),
  E('rack_reverse_lunge', 'Rack reverse lunge', { requires: ['clean'], focus: ['lower'], sides: 'each', tags: ['knees'], secPerRep: 3, cue: 'Step back softly, back knee kisses the floor, push through the front heel.' }),
  E('goblet_reverse_lunge', 'Goblet reverse lunge', { focus: ['lower'], sides: 'each', tags: ['knees'], secPerRep: 3, cue: 'Hold the bell by the horns, tall torso, step back and drive up.' }),
  E('deadlift', 'Kettlebell deadlift', { focus: ['lower', 'full'], double: true, tags: ['lowerback'], secPerRep: 2.5, cue: 'Hips back, flat back, stand tall and squeeze the glutes.' }),
  E('single_leg_deadlift', 'Single-leg deadlift', { focus: ['lower', 'core'], sides: 'each', tags: ['lowerback'], secPerRep: 3, cue: 'Reach the free leg back, hips square, bell close to the shin.' }),
  E('clean', 'Single-arm clean', { requires: ['clean'], focus: ['full'], sides: 'each', tags: ['wrists'], secPerRep: 2, cue: 'Zip the jacket, hand around the bell, land softly in the rack.' }),
  E('double_clean', 'Double clean', { requires: ['clean'], focus: ['full'], single: false, double: true, tags: ['wrists'], secPerRep: 2.2, cue: 'Keep the bells close, elbows tight, absorb in the rack.' }),
  E('press', 'Strict press', { requires: ['press'], focus: ['upper'], sides: 'each', tags: ['overhead'], secPerRep: 3, cue: 'Squeeze glutes and grip, press up and slightly back, biceps by the ear.' }),
  E('double_press', 'Double press', { requires: ['press', 'clean'], focus: ['upper'], single: false, double: true, tags: ['overhead'], secPerRep: 3, cue: 'Ribs down, press both bells together, lock out overhead.' }),
  E('clean_and_press', 'Clean & press', { requires: ['clean', 'press'], focus: ['full', 'upper'], sides: 'each', tags: ['overhead', 'wrists'], secPerRep: 3.5, cue: 'Clean, pause in the rack, then press. Reset each rep.' }),
  E('push_press', 'Push press', { requires: ['press', 'clean'], focus: ['upper', 'full'], sides: 'each', tags: ['overhead'], secPerRep: 2.5, cue: 'Quick dip, drive with the legs, lock out with the arm.' }),
  E('snatch', 'Snatch', { requires: ['snatch'], focus: ['full'], sides: 'each', tags: ['overhead', 'wrists', 'lowerback'], secPerRep: 2, cue: 'Hike, high pull, punch through at the top. No banging the forearm.' }),
  E('tgu', 'Turkish get-up', { requires: ['tgu'], focus: ['full', 'core'], sides: 'each', tags: ['overhead', 'floor'], secPerRep: 30, cue: 'Eyes on the bell, slow and controlled through every position.' }),
  E('windmill', 'Windmill', { requires: ['windmill'], focus: ['core'], sides: 'each', tags: ['overhead', 'lowerback'], secPerRep: 5, cue: 'Bell locked overhead, push the hip out, slide the hand down the leg.' }),
  E('row', 'Single-arm row', { focus: ['upper'], sides: 'each', tags: ['lowerback'], secPerRep: 2.5, cue: 'Flat back, pull the elbow to the hip, pause at the top.' }),
  E('double_row', 'Double bent-over row', { focus: ['upper'], single: false, double: true, tags: ['lowerback'], secPerRep: 2.5, cue: 'Hinge to 45 degrees, row both bells to the ribs.' }),
  E('floor_press', 'Floor press', { focus: ['upper'], sides: 'each', double: true, tags: ['floor'], secPerRep: 2.5, cue: 'Upper arm touches the floor, pause, press to lockout.' }),
  E('halo', 'Halo', { focus: ['upper', 'core'], tags: ['overhead'], secPerRep: 3, cue: 'Hold by the horns, circle close around the head, ribs down. Alternate directions.' }),
  E('pushup', 'Push-up', { focus: ['upper', 'core'], bodyweight: true, double: true, tags: ['wrists', 'floor'], secPerRep: 2, cue: 'Body in one line, chest to fist height, elbows at 45 degrees.' }),
  E('plank_pull_through', 'Plank pull-through', { focus: ['core'], sides: 'each', tags: ['floor'], secPerRep: 2.5, cue: 'High plank, drag the bell across without twisting the hips.' }),
  E('suitcase_carry', 'Suitcase carry', { focus: ['core', 'full'], sides: 'each', timed: true, cue: 'Walk tall, do not lean toward or away from the bell.' }),
  E('farmer_carry', 'Farmer carry', { focus: ['full', 'core'], single: false, double: true, timed: true, cue: 'Crush the handles, shoulders packed, short quick steps.' }),
  E('rack_carry', 'Rack carry', { requires: ['clean'], focus: ['core', 'full'], sides: 'each', timed: true, tags: ['wrists'], cue: 'Bell in the rack, ribs down, breathe behind the brace.' }),
];

export const EX = Object.fromEntries(EXERCISES.map(e => [e.id, e]));

// Timed moves that may be prescribed "to failure" (stopwatch counts up).
export const CARRIES = ['suitcase_carry', 'farmer_carry', 'rack_carry'];

// A complex chains several moves; one rep = every move in order.
// It is described by an item { ex: 'complex', chain: [ids], name }.
export const COMPLEX_ID = 'complex';
const uniq = (a) => [...new Set(a)];
export function complexInfo(chain, name) {
  const parts = (chain || []).map(id => EX[id]).filter(Boolean);
  return {
    id: COMPLEX_ID,
    isComplex: true,
    name: name || parts.map(p => p.name).join(' → ') || 'Complex',
    parts,
    requires: uniq(parts.flatMap(p => p.requires)),
    focus: uniq(parts.flatMap(p => p.focus)),
    sides: parts.some(p => p.sides === 'each') ? 'each' : 'both',
    single: parts.length > 0 && parts.every(p => p.single),
    double: parts.length > 0 && parts.every(p => p.double),
    tags: uniq(parts.flatMap(p => p.tags)),
    // every move plus a short transition between moves
    secPerRep: parts.reduce((s, p) => s + p.secPerRep, 0) + Math.max(0, parts.length - 1),
    timed: false,
    bodyweight: false,
    cue: 'One rep = every move below, in order, without setting the bell down.',
  };
}

// Exercise info for a prescription or log entry (handles complexes).
export const exOf = (it) => (it && it.ex === COMPLEX_ID ? complexInfo(it.chain, it.name) : EX[it && it.ex]);

// Exercises that can be links in a complex.
export const canChain = (e) => !e.timed && !e.bodyweight && e.secPerRep < 10;

export function demoLink(ex) {
  const q = `kettlebell ${ex.name} technique`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

// Exercises this profile is allowed to do (known moves, avoid list).
export function allowedExercises(profile) {
  const known = new Set(profile.knownMoves || []);
  const avoidAreas = new Set(profile.avoidAreas || []);
  const avoidEx = new Set(profile.avoidExercises || []);
  return EXERCISES.filter(e =>
    e.requires.every(m => known.has(m)) &&
    !e.tags.some(t => avoidAreas.has(t)) &&
    !avoidEx.has(e.id));
}
