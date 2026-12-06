// Shared test data: the mockup's example profile and workouts.
export const profile = {
  bells: [35, 44, 53],
  pairs: [35],
  experience: '6 mo–2 yr',
  knownMoves: ['swing', 'goblet_squat', 'clean', 'press'],
  benchmarks: {
    swings: { reps: 40, bell: 53 },
    press: { reps: 6, bell: 35 },
    squats: { reps: 15, bell: 44 },
    pushups: 25,
    swingTest: null,
  },
  avoidAreas: [],
  avoidExercises: [],
  avoidNotes: '',
};

export const request = { goal: 'strength', minutes: 30, focus: 'full', difficulty: 'standard', bellMode: 'single', warmup: true };

// "Single-Bell Strength A" from the mockup.
export const strengthA = {
  name: 'Single-Bell Strength A',
  format: 'regular',
  why: 'Heavy, low-rep sets on the big lifts build strength; full rest keeps form crisp.',
  warmup: ['Halos x 5 each way', 'Prying goblet squat 30 s', 'Hip hinge drill x 10'],
  exercises: [
    { ex: 'two_hand_swing', sets: 4, reps: 15, bell: 53, double: false, rest: 90 },
    { ex: 'clean_and_press', sets: 4, reps: 5, bell: 35, double: false, rest: 120 },
    { ex: 'goblet_squat', sets: 4, reps: 8, bell: 53, double: false, rest: 120 },
    { ex: 'row', sets: 3, reps: 8, bell: 53, double: false, rest: 90 },
  ],
};

export const emomRaw = {
  name: 'Press & Squat EMOM',
  format: 'emom',
  why: 'Steady minute-by-minute work builds strength endurance with built-in rest.',
  warmup: ['Halos x 5 each way'],
  minutes: 28,
  exercises: [
    { ex: 'clean_and_press', reps: 3, bell: 35, double: false },
    { ex: 'goblet_squat', reps: 8, bell: 44, double: false },
    { ex: 'two_hand_swing', reps: 15, bell: 53, double: false },
    { ex: 'row', reps: 5, bell: 53, double: false },
  ],
};

export const amrapRaw = {
  name: 'Swing Squat Clean AMRAP',
  format: 'amrap',
  why: 'Continuous rounds of hinge, squat and clean for conditioning.',
  warmup: [],
  minutes: 30,
  exercises: [
    { ex: 'two_hand_swing', reps: 10, bell: 53, double: false },
    { ex: 'goblet_squat', reps: 6, bell: 44, double: false },
    { ex: 'clean', reps: 4, bell: 35, double: false },
  ],
};

// A Claude API response wrapping the options in a tool_use block.
export function apiResponse(options) {
  return {
    id: 'msg_test', type: 'message', role: 'assistant', model: 'test',
    content: [{ type: 'tool_use', id: 'tu_1', name: 'submit_workouts', input: { options } }],
    stop_reason: 'tool_use',
  };
}
