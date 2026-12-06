// Everything is stored on the phone in localStorage under one key.
const KEY = 'kettle-workouts.v1';

export function defaultData() {
  return {
    version: 1,
    profile: null, // set by first-run setup
    settings: { apiKey: '', model: 'claude-haiku-5-5', weekStart: 1, sound: true },
    lastRequest: { goal: 'strength', minutes: 30, focus: 'full', difficulty: 'standard', bellMode: 'single', warmup: true, location: 'home' },
    history: [],   // { id, workout, startedAt, endedAt, summary } or a run: { id, kind: 'run', endedAt, run: { minutes, miles, note } }
    favorites: [], // full workout objects, run exactly as saved
    records: {},   // best carry-to-failure times, see logic.updateRecords
  };
}

export function load(store = globalThis.localStorage) {
  try {
    const raw = store.getItem(KEY);
    if (!raw) return defaultData();
    const d = JSON.parse(raw);
    const def = defaultData();
    return { ...def, ...d, records: d.records || {}, settings: { ...def.settings, ...(d.settings || {}) }, lastRequest: { ...def.lastRequest, ...(d.lastRequest || {}) } };
  } catch {
    return defaultData();
  }
}

export function save(data, store = globalThis.localStorage) {
  store.setItem(KEY, JSON.stringify(data));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function isFavorite(data, workoutId) {
  return data.favorites.some(f => f.id === workoutId);
}

export function toggleFavorite(data, workout) {
  const i = data.favorites.findIndex(f => f.id === workout.id);
  if (i >= 0) data.favorites.splice(i, 1);
  else data.favorites.unshift(structuredClone(workout));
  return i < 0;
}

// Backup without the API key.
export function exportBackup(data) {
  const copy = structuredClone(data);
  copy.settings.apiKey = '';
  return JSON.stringify(copy, null, 2);
}

export function importBackup(data, text) {
  const d = JSON.parse(text);
  if (!d || d.version !== 1 || !Array.isArray(d.history)) throw new Error('Not a Kettle Workouts backup');
  const key = data.settings.apiKey;
  const merged = { ...defaultData(), ...d };
  merged.settings = { ...defaultData().settings, ...d.settings, apiKey: key };
  return merged;
}
