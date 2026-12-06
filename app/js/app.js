import { EX, EXERCISES, KNOWN_MOVES, AVOID_AREAS, FOCUSES, GOALS, BELL_SIZES, demoLink } from './exercises.js';
import * as L from './logic.js';
import * as P from './engine.js';
import * as S from './storage.js';
import { generateWorkouts } from './ai.js';
import { play, unlockAudio, keepScreenOn, soundLog } from './device.js';

// ---------------------------------------------------------------- state
const app = {
  data: S.load(),
  route: { name: 'home' },
  stack: [],
  draft: null,         // setup in progress
  req: null,           // build form
  options: [],
  genError: '',
  generating: false,
  preview: null,       // workout being previewed
  session: null,
  timer: null,
  liveKey: '',
  summary: null,       // { workout, summary, historyId }
  tab: 'history',
  sheet: null,         // { kind, ... } modal
  toast: '',
};
window.__app = app; // handy for debugging and tests
window.__sounds = soundLog;

const $main = document.getElementById('main');
const persist = () => S.save(app.data);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const labelOf = (list, id) => (list.find(x => x.id === id) || {}).label || id;
const FORMAT_LABEL = { regular: 'Regular sets', emom: 'EMOM', amrap: 'AMRAP' };
const now = () => Date.now();

// ---------------------------------------------------------------- navigation
function go(name, params = {}, { replace = false } = {}) {
  if (!replace) { app.stack.push(app.route); history.pushState({ d: app.stack.length }, ''); }
  app.route = { name, params };
  app.sheet = null;
  render();
  window.scrollTo(0, 0);
}
function back() {
  if (app.route.name === 'player') { openSheet({ kind: 'pause' }); return; }
  const prev = app.stack.pop();
  app.route = prev || { name: 'home' };
  app.sheet = null;
  render();
}
window.addEventListener('popstate', () => {
  if (app.route.name === 'player') {
    history.pushState({}, '');
    if (app.session && app.session.phase !== 'done') { P.pause(app.session, now()); openSheet({ kind: 'pause' }); }
    return;
  }
  back();
});
function goHomeFresh() { app.stack = []; app.route = { name: 'home' }; app.sheet = null; render(); window.scrollTo(0, 0); }

function openSheet(s) { app.sheet = s; render(); }
function toast(msg) {
  app.toast = msg; renderToast();
  clearTimeout(toast.t); toast.t = setTimeout(() => { app.toast = ''; renderToast(); }, 2200);
}
function renderToast() {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = app.toast;
  el.className = app.toast ? 'show' : '';
}

// ---------------------------------------------------------------- small UI helpers
const chip = (action, value, label, on, extra = '') =>
  `<button class="chip${on ? ' on' : ''}" data-a="${action}" data-v="${esc(value)}" ${extra}>${esc(label)}</button>`;
const topbar = (title, { backBtn = true, right = '' } = {}) => `
  <header class="top">
    ${backBtn ? '<button class="icon" data-a="back" aria-label="Back">‹</button>' : '<span class="icon-spacer"></span>'}
    <h1>${esc(title)}</h1>
    ${right || '<span class="icon-spacer"></span>'}
  </header>`;
const heart = (on, action, id) =>
  `<button class="heart${on ? ' on' : ''}" data-a="${action}" data-v="${esc(id)}" aria-label="${on ? 'Remove from favorites' : 'Add to favorites'}">${on ? '♥' : '♡'}</button>`;

function workoutTags(w) {
  const t = [`~${w.estMinutes} min`, FORMAT_LABEL[w.format]];
  if (w.goal) t.push(labelOf(GOALS, w.goal));
  if (w.focus) t.push(labelOf(FOCUSES, w.focus));
  if (w.difficulty) t.push(w.difficulty === 'advanced' ? 'Advanced' : 'Standard');
  return t;
}
const itemsOf = (w) => (w.format === 'regular' ? w.exercises : w.format === 'emom' ? w.rotation : w.round);

// ---------------------------------------------------------------- setup (3 steps)
function newDraft() {
  const p = app.data.profile;
  if (p) return { step: 1, ...structuredClone(p), otherBell: '' };
  return {
    step: 1, bells: [], pairs: [], experience: '', knownMoves: [], otherBell: '',
    benchmarks: { swings: { reps: '', bell: '' }, press: { reps: '', bell: '' }, squats: { reps: '', bell: '' }, pushups: '', swingTest: null },
    avoidAreas: [], avoidExercises: [], avoidNotes: '',
  };
}

function screenSetup() {
  const d = app.draft;
  const editing = !!app.data.profile;
  const head = topbar(editing ? 'Edit profile' : 'Set up', { backBtn: editing || d.step > 1 });
  const steps = `<div class="steps">Step ${d.step} of 3</div>`;
  const allBells = [...new Set([...BELL_SIZES, ...d.bells])].sort((a, b) => a - b);
  const bellSelect = (key, val) => `
    <select data-bind="bench.${key}.bell"><option value="">Bell</option>
      ${d.bells.map(b => `<option value="${b}" ${+val === b ? 'selected' : ''}>${b} lb</option>`).join('')}
    </select>`;

  if (d.step === 1) {
    return `${head}<main class="pad">${steps}
      <h2>Bells & experience</h2>
      <section class="card"><h3>Bells you own</h3>
        <div class="chips">${allBells.map(b => chip('toggle-bell', b, `${b} lb`, d.bells.includes(b))).join('')}</div>
        <div class="row gap"><input type="number" inputmode="numeric" placeholder="Other (lb)" data-bind="otherBell" value="${esc(d.otherBell)}"><button class="btn small" data-a="add-bell">+ Add</button></div>
      </section>
      <section class="card"><h3>Matching pair for double work</h3>
        <div class="chips">${d.bells.map(b => chip('toggle-pair', b, `2 × ${b} lb`, d.pairs.includes(b))).join('')}
          ${chip('no-pair', '', 'No pair', d.pairs.length === 0)}</div>
        ${d.bells.length ? '' : '<p class="muted">Pick your bells first.</p>'}
      </section>
      <section class="card"><h3>Kettlebell experience</h3>
        <div class="chips">${['New', 'Under 6 months', '6 mo–2 yr', '2+ years'].map(x => chip('set-exp', x, x, d.experience === x)).join('')}</div>
      </section>
      <section class="card"><h3>Moves you do with good form</h3>
        <p class="muted">Workouts only use moves you check here.</p>
        <div class="checks">${KNOWN_MOVES.map(m => `<label class="check"><input type="checkbox" data-a="toggle-move" data-v="${m.id}" ${d.knownMoves.includes(m.id) ? 'checked' : ''}><span>${m.label}</span></label>`).join('')}</div>
      </section>
      <button class="btn primary block" data-a="setup-next">Next</button>
    </main>`;
  }
  if (d.step === 2) {
    const b = d.benchmarks;
    const st = b.swingTest || { reps: '', bell: '' };
    return `${head}<main class="pad">${steps}
      <h2>Benchmarks</h2>
      <p class="muted">Max reps with good form. Standard workouts use about 60% of these per set.</p>
      ${[['swings', 'Two-hand swings'], ['press', 'Strict press (weaker arm)'], ['squats', 'Goblet squats']].map(([k, t]) => `
        <section class="card bench"><h3>${t}</h3>
          <div class="row gap"><input type="number" inputmode="numeric" placeholder="Reps" data-bind="bench.${k}.reps" value="${esc(b[k].reps)}">${bellSelect(k, b[k].bell)}</div>
        </section>`).join('')}
      <section class="card bench"><h3>Push-ups</h3>
        <input type="number" inputmode="numeric" placeholder="Reps" data-bind="bench.pushups" value="${esc(b.pushups)}">
      </section>
      <section class="card bench"><h3>5-minute swing test <span class="muted">(optional)</span></h3>
        <div class="row gap"><input type="number" inputmode="numeric" placeholder="Swings" data-bind="bench.swingTest.reps" value="${esc(st.reps)}">${bellSelect('swingTest', st.bell)}</div>
      </section>
      <button class="btn primary block" data-a="setup-next">Next</button>
    </main>`;
  }
  return `${head}<main class="pad">${steps}
    <h2>Anything to avoid?</h2>
    <section class="card"><h3>Areas</h3>
      <div class="checks">${AVOID_AREAS.map(a => `<label class="check"><input type="checkbox" data-a="toggle-avoid-area" data-v="${a.id}" ${d.avoidAreas.includes(a.id) ? 'checked' : ''}><span>${a.label}</span></label>`).join('')}</div>
    </section>
    <section class="card"><h3>Specific exercises</h3>
      <details><summary>${d.avoidExercises.length ? `${d.avoidExercises.length} selected` : 'None selected'} · show list</summary>
        <div class="checks">${EXERCISES.map(e => `<label class="check"><input type="checkbox" data-a="toggle-avoid-ex" data-v="${e.id}" ${d.avoidExercises.includes(e.id) ? 'checked' : ''}><span>${e.name}</span></label>`).join('')}</div>
      </details>
    </section>
    <section class="card"><h3>Notes for the coach</h3>
      <textarea rows="3" placeholder="e.g. left shoulder gets cranky with high reps" data-bind="avoidNotes">${esc(d.avoidNotes)}</textarea>
    </section>
    <button class="btn primary block" data-a="setup-finish">${editing ? 'Save profile' : 'Finish setup'}</button>
  </main>`;
}

function setupNext() {
  const d = app.draft;
  if (d.step === 1) {
    if (!d.bells.length) return toast('Pick at least one bell');
    if (!d.experience) return toast('Pick your experience');
  }
  if (d.step === 2) {
    const b = d.benchmarks;
    const bad = ['swings', 'press', 'squats'].find(k => b[k].reps !== '' && !b[k].bell);
    if (bad) return toast('Add the bell you used for each benchmark');
  }
  d.step += 1;
  render(); window.scrollTo(0, 0);
}

function setupFinish() {
  const d = app.draft;
  const n = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
  const bm = (x) => (x && n(x.reps) ? { reps: n(x.reps), bell: n(x.bell) } : null);
  const b = d.benchmarks;
  app.data.profile = {
    bells: [...d.bells].sort((a, b) => a - b),
    pairs: d.pairs.filter(p => d.bells.includes(p)),
    experience: d.experience,
    knownMoves: d.knownMoves,
    benchmarks: { swings: bm(b.swings), press: bm(b.press), squats: bm(b.squats), pushups: n(b.pushups), swingTest: bm(b.swingTest) },
    avoidAreas: d.avoidAreas,
    avoidExercises: d.avoidExercises,
    avoidNotes: d.avoidNotes.trim(),
  };
  if (!app.data.profile.pairs.length && app.data.lastRequest.bellMode === 'double') app.data.lastRequest.bellMode = 'single';
  persist();
  app.draft = null;
  goHomeFresh();
  toast('Profile saved');
}

// ---------------------------------------------------------------- home
function screenHome() {
  const d = app.data;
  const st = L.countStats(d.history, new Date(), d.settings.weekStart);
  const last = [...d.history].sort((a, b) => new Date(b.endedAt) - new Date(a.endedAt))[0];
  return `${topbar('Kettle Workouts', { backBtn: false, right: '<button class="icon" data-a="nav" data-v="settings" aria-label="Settings">⚙</button>' })}
  <main class="pad">
    ${d.settings.apiKey ? '' : '<button class="banner" data-a="nav" data-v="settings">Add your Claude API key in Settings to generate workouts ›</button>'}
    <div class="stats">
      <div class="stat"><b data-test="week-count">${st.week}</b><span>this week</span></div>
      <div class="stat"><b data-test="month-count">${st.month}</b><span>this month</span></div>
    </div>
    <button class="btn primary hero" data-a="nav" data-v="build">Generate workout</button>
    <div class="tiles">
      <button class="tile" data-a="open-tab" data-v="favorites"><b>♥ Favorites</b><span>${d.favorites.length} saved</span></button>
      <button class="tile" data-a="open-tab" data-v="history"><b>History</b><span>${d.history.length} done</span></button>
    </div>
    ${last ? `<section class="card last"><div class="muted small">Last workout · ${fmtDate(last.endedAt)}</div>
      <h3>${esc(last.workout.name)}</h3><div class="muted">${FORMAT_LABEL[last.workout.format]} · ${resultText(last)}</div>
      <button class="btn block" data-a="repeat-history" data-v="${last.id}">Repeat</button></section>` : ''}
  </main>`;
}

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const resultText = (h) => (h.workout.format === 'amrap' ? `${h.summary.rounds} rounds` : L.fmtClock(h.summary.durationSec));

// ---------------------------------------------------------------- build
function screenBuild() {
  const r = app.req;
  const hasPair = (app.data.profile.pairs || []).length > 0;
  const custom = ![10, 20, 30, 45].includes(r.minutes) || r.custom;
  return `${topbar('Build your workout')}
  <main class="pad">
    <section class="card"><h3>Goal</h3><div class="chips">${GOALS.map(g => chip('req', `goal:${g.id}`, g.label, r.goal === g.id)).join('')}</div></section>
    <section class="card"><h3>Duration</h3>
      <div class="chips">${[10, 20, 30, 45].map(m => chip('req', `minutes:${m}`, `${m} min`, !custom && r.minutes === m)).join('')}${chip('req', 'custom:1', 'Custom', custom)}</div>
      ${custom ? `<div class="slider"><input type="range" min="5" max="60" step="1" value="${r.minutes}" data-bind="req.minutes"><b data-test="custom-min">${r.minutes} min</b></div>` : ''}
    </section>
    <section class="card"><h3>Body focus</h3><div class="chips">${FOCUSES.map(f => chip('req', `focus:${f.id}`, f.label, r.focus === f.id)).join('')}</div></section>
    <section class="card"><h3>Difficulty</h3>
      <div class="chips">${chip('req', 'difficulty:standard', 'Standard', r.difficulty === 'standard')}${chip('req', 'difficulty:advanced', 'Advanced', r.difficulty === 'advanced')}</div>
      <p class="muted small">Scaled to your benchmarks. Standard ≈ 60% of max reps per set; advanced is heavier with shorter rest.</p>
    </section>
    <section class="card"><h3>Bells</h3>
      <div class="chips">${chip('req', 'bellMode:single', 'Single', r.bellMode === 'single')}${chip('req', 'bellMode:double', 'Double', r.bellMode === 'double', hasPair ? '' : 'disabled')}${chip('req', 'bellMode:either', 'Either', r.bellMode === 'either')}</div>
      <p class="muted small">${hasPair ? 'Single = one bell, both sides in the same set.' : 'Double needs a matching pair (add one in Settings › Edit profile).'}</p>
    </section>
    <section class="card row between"><div><h3>Warm-up</h3><p class="muted small">About 5 min, not counted in the time.</p></div>
      <label class="switch"><input type="checkbox" data-a="req-warmup" ${r.warmup ? 'checked' : ''}><span></span></label></section>
    <button class="btn primary block" data-a="generate">Generate 3 options</button>
  </main>`;
}

async function generate() {
  if (app.generating) return;
  app.data.lastRequest = { ...app.req };
  delete app.data.lastRequest.custom;
  persist();
  app.generating = true; app.genError = ''; app.options = [];
  if (app.route.name !== 'choose') go('choose'); else render();
  try {
    app.options = await generateWorkouts(app.data.settings, app.data.profile, app.data.lastRequest);
  } catch (e) {
    app.genError = e.message || String(e);
  }
  app.generating = false;
  if (app.route.name === 'choose') render();
}

// ---------------------------------------------------------------- choose
function screenChoose() {
  let body;
  if (app.generating) body = `<div class="loading"><div class="spinner"></div><p>Building three workouts for you…</p></div>`;
  else if (app.genError) body = `<section class="card error"><h3>Couldn't generate workouts</h3><p>${esc(app.genError)}</p>
      ${app.data.settings.apiKey ? '' : '<button class="btn block" data-a="nav" data-v="settings">Open Settings</button>'}</section>`;
  else body = app.options.map((w, i) => `
      <button class="card option" data-a="pick" data-v="${i}">
        <div class="row between"><h3>${esc(w.name)}</h3><span class="pill">${esc(w.difficulty === 'advanced' ? 'Advanced' : 'Standard')}</span></div>
        <div class="muted">~${w.estMinutes} min · ${FORMAT_LABEL[w.format]} · ${itemsOf(w).length} exercises</div>
        <ul class="exlist">${itemsOf(w).map(it => `<li>${esc(EX[it.ex].name)}</li>`).join('')}</ul>
      </button>`).join('');
  return `${topbar('Choose a workout')}<main class="pad">${body}
    <button class="btn block" data-a="generate" ${app.generating ? 'disabled' : ''}>↻ Regenerate</button></main>`;
}

// ---------------------------------------------------------------- preview
function itemCard(w, it, i) {
  const ex = EX[it.ex];
  const lines = [];
  if (w.format === 'regular') lines.push(`<b>${it.sets} × ${esc(L.fmtPrescription(it))}</b>`, `Rest ${L.fmtClock(it.rest)}`);
  else if (w.format === 'emom') lines.push(`<b>Minute ${i + 1}: ${esc(L.fmtPrescription(it))}</b>`);
  else lines.push(`<b>${esc(L.fmtPrescription(it))}</b>`);
  lines.push(esc(L.fmtBell(it)));
  return `<li class="excard"><div class="row between"><h4>${esc(ex.name)}</h4><a class="demo" href="${demoLink(ex)}" target="_blank" rel="noopener">Watch demo</a></div>
    <div class="meta">${lines.join(' · ')}</div><p class="cue">${esc(ex.cue)}</p></li>`;
}

function screenPreview() {
  const w = app.preview;
  const fav = S.isFavorite(app.data, w.id);
  const formatNote = w.format === 'emom'
    ? `<p class="muted">${w.minutes} minutes. A new move starts every minute; rest for whatever is left of the minute. ${w.minutes / itemsOf(w).length} rounds.</p>`
    : w.format === 'amrap' ? `<p class="muted">As many rounds as possible in ${w.minutes} minutes.</p>` : '';
  return `${topbar('Workout preview', { right: heart(fav, 'fav-preview', w.id) })}
  <main class="pad">
    <h2>${esc(w.name)}</h2>
    <div class="tags">${workoutTags(w).map(t => `<span class="pill">${esc(t)}</span>`).join('')}</div>
    <section class="card why"><h3>Why it fits</h3><p>${esc(w.why)}</p></section>
    ${w.warmup && w.warmup.length ? `<section class="card"><h3>Warm-up <span class="muted small">~5 min, not timed</span></h3><ul class="plain">${w.warmup.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
    <h3 class="section">${w.format === 'emom' ? 'Rotation' : w.format === 'amrap' ? 'One round' : 'Exercises'}</h3>
    ${formatNote}
    <ul class="excards">${itemsOf(w).map((it, i) => itemCard(w, it, i)).join('')}</ul>
    <button class="btn primary block sticky" data-a="start">Start workout</button>
  </main>`;
}

// ---------------------------------------------------------------- player
function startWorkout(w) {
  unlockAudio();
  keepScreenOn(true);
  app.session = P.createSession(structuredClone(w), now());
  app.session.startedAtIso = new Date().toISOString();
  app.liveKey = '';
  go('player');
  clearInterval(app.timer);
  app.timer = setInterval(playerTick, 200);
}

function playerTick() {
  const s = app.session;
  if (!s || app.route.name !== 'player') return;
  const events = P.tick(s, now());
  events.forEach(e => play(e, app.data.settings.sound));
  if (s.phase === 'done') return finishWorkout();
  renderPlayer();
}

function playerKey(s) {
  return [s.phase, s.cursor, s.pausedAt !== null, s.rounds, s.minuteDone, app.sheet && app.sheet.kind].join('|');
}

function renderPlayer() {
  const s = app.session;
  const key = playerKey(s);
  if (key !== app.liveKey) { app.liveKey = key; render(); return; }
  // Only update the changing numbers so taps are never lost to a re-render.
  const t = now();
  const set = (sel, v) => { const el = $main.querySelector(sel); if (el && el.textContent !== v) el.textContent = v; };
  set('[data-live=elapsed]', L.fmtClock(P.elapsedMs(s, t) / 1000));
  set('[data-live=remaining]', L.fmtClock(Math.ceil(P.remainingMs(s, t) / 1000)));
  set('[data-live=reps]', String(s.reps));
  const ring = $main.querySelector('[data-live=ring]');
  if (ring) ring.style.strokeDashoffset = ringOffset(s, t);
}

const RING = 2 * Math.PI * 88;
function ringOffset(s, t) {
  const total = s.phase === 'rest' ? s.restTotal : s.phase === 'ready' ? P.READY_MS : s.phase === 'emom' ? 60000 : s.workout.minutes * 60000;
  const frac = Math.max(0, Math.min(1, P.remainingMs(s, t) / total));
  return String(RING * (1 - frac));
}
const ringSvg = (s, cls) => `<svg class="ring ${cls}" viewBox="0 0 200 200"><circle cx="100" cy="100" r="88" class="track"/>
  <circle cx="100" cy="100" r="88" class="bar" data-live="ring" style="stroke-dasharray:${RING};stroke-dashoffset:${ringOffset(s, now())}"/></svg>`;

function playerTop(s) {
  const w = s.workout;
  let progress = '';
  if (w.format === 'regular') {
    const curEx = s.steps[Math.min(s.cursor, s.steps.length - 1)].exIdx;
    progress = `<div class="progress">${w.exercises.map((_, i) => `<span class="${i < curEx ? 'done' : i === curEx ? 'cur' : ''}"></span>`).join('')}</div>`;
  }
  return `<header class="ptop">
      <button class="btn ghost small" data-a="end-ask">End</button>
      <span class="clock" data-live="elapsed">${L.fmtClock(P.elapsedMs(s, now()) / 1000)}</span>
      <button class="btn ghost small" data-a="pause" aria-label="Pause">❚❚</button>
    </header>${progress}`;
}

function screenPlayer() {
  const s = app.session;
  const w = s.workout;
  const t = now();
  let body = '';
  let cls = 'work';

  if (s.phase === 'ready') {
    const first = w.format === 'regular' ? w.exercises[0] : itemsOf(w)[0];
    body = `<div class="center"><div class="label">Get ready</div>
      <div class="ringwrap">${ringSvg(s, 'orange')}<div class="big" data-live="remaining">${L.fmtClock(Math.ceil(P.remainingMs(s, t) / 1000))}</div></div>
      <div class="muted">First up</div><h2>${esc(EX[first.ex].name)}</h2><div class="muted">${esc(L.fmtPrescription(first))} · ${esc(L.fmtBell(first))}</div></div>`;
  } else if (s.phase === 'work') {
    const it = P.currentItem(s);
    const ex = EX[it.ex];
    const step = s.steps[s.cursor];
    const nxt = P.nextItem(s);
    const each = ex.sides === 'each';
    body = `<div class="center">
      <div class="label">Exercise ${step.exIdx + 1} of ${w.exercises.length} · ${esc(L.fmtBell(it))}</div>
      <h2 class="exname">${esc(ex.name)}</h2>
      <div class="setof">Set ${step.set} of ${it.sets}</div>
      <a class="demo" href="${demoLink(ex)}" target="_blank" rel="noopener">Watch demo</a>
      ${ex.timed
        ? `<div class="count"><span class="big">${it.seconds}s</span></div><div class="muted">${each ? 'each side' : ''}</div>`
        : `<div class="count"><button class="round" data-a="reps" data-v="-1" aria-label="One less rep">−</button><span class="big" data-live="reps">${s.reps}</span><button class="round" data-a="reps" data-v="1" aria-label="One more rep">+</button></div>
           <div class="muted">reps${each ? ' each side' : ''}</div>`}
      ${each ? '<div class="note">Left side, then right side</div>' : ''}
      <p class="cue">${esc(ex.cue)}</p>
      <div class="muted">${nxt ? `Then rest ${L.fmtClock(it.rest)}` : 'Last set!'}</div>
    </div>
    <button class="btn primary huge" data-a="end-set">End set</button>`;
  } else if (s.phase === 'rest') {
    cls = 'rest';
    const nxt = { item: P.currentItem({ ...s, cursor: s.cursor + 1 }), step: s.steps[s.cursor + 1] };
    const logged = s.log[s.log.length - 1];
    body = `<div class="center"><div class="label">Rest</div>
      <div class="ringwrap">${ringSvg(s, 'teal')}<div class="big" data-live="remaining">${L.fmtClock(Math.ceil(P.remainingMs(s, t) / 1000))}</div></div>
      <div class="row gap center-row"><button class="btn teal" data-a="add-rest">+30 sec</button><button class="btn teal" data-a="skip-rest">Skip rest</button></div>
      <div class="muted">Set ${logged.set} logged${logged.reps !== undefined ? ` · ${logged.reps} reps` : ''}</div></div>
      <section class="card upnext"><div class="muted small">Up next · starts after the beep</div>
        <h3>${esc(EX[nxt.item.ex].name)}</h3><div>Set ${nxt.step.set} of ${nxt.item.sets} · ${esc(L.fmtPrescription(nxt.item))} · ${esc(L.fmtBell(nxt.item))}</div></section>`;
  } else if (s.phase === 'emom') {
    const rot = w.rotation;
    const minute = Math.min(s.minuteDone, w.minutes - 1);
    const it = rot[minute % rot.length];
    const ex = EX[it.ex];
    body = `<div class="center">
      <div class="label">Minute ${minute + 1} of ${w.minutes} · Round ${Math.floor(minute / rot.length) + 1} of ${Math.ceil(w.minutes / rot.length)}</div>
      <h2 class="exname">${esc(ex.name)}</h2>
      <div class="setof">${esc(L.fmtPrescription(it))} · ${esc(L.fmtBell(it))}</div>
      ${ex.sides === 'each' ? '<div class="note">Both sides this minute</div>' : ''}
      <div class="ringwrap">${ringSvg(s, 'orange')}<div class="big" data-live="remaining">${L.fmtClock(Math.ceil(P.remainingMs(s, t) / 1000))}</div></div>
      <div class="muted small">left in this minute</div>
      <ol class="rotation">${rot.map((r, i) => `<li class="${i === minute % rot.length ? 'cur' : ''}">${esc(EX[r.ex].name)} <span>${esc(L.fmtPrescription(r))}</span></li>`).join('')}</ol>
    </div>`;
  } else if (s.phase === 'amrap') {
    body = `<div class="center">
      <div class="label">AMRAP · ${w.minutes} min</div>
      <div class="big" data-live="remaining">${L.fmtClock(Math.ceil(P.remainingMs(s, t) / 1000))}</div>
      <div class="muted small">time left</div>
      <ol class="rotation">${w.round.map(r => `<li>${esc(EX[r.ex].name)} <span>${esc(L.fmtPrescription(r))} · ${esc(L.fmtBell(r))}</span></li>`).join('')}</ol>
      <div class="rounds"><span class="big" data-test="rounds">${s.rounds}</span> <span>rounds</span>
        <button class="btn ghost small" data-a="undo-round" ${s.rounds ? '' : 'disabled'}>Undo</button></div>
    </div>
    <button class="btn primary huge" data-a="round-done">+ Round done</button>`;
  }
  return `<div class="player ${cls}">${playerTop(s)}${body}</div>`;
}

function finishWorkout() {
  const s = app.session;
  clearInterval(app.timer);
  keepScreenOn(false);
  const durationSec = P.elapsedMs(s, s.endedAt ?? now()) / 1000;
  const summary = L.summarize(s.workout, s.log, durationSec, s.format === 'amrap' ? { rounds: s.rounds } : {});
  let historyId = null;
  const didWork = s.log.length > 0 || (s.format === 'amrap' && durationSec > 0);
  if (didWork) {
    historyId = S.uid();
    app.data.history.push({ id: historyId, workout: s.workout, startedAt: s.startedAtIso, endedAt: new Date().toISOString(), summary });
    persist();
  }
  app.summary = { workout: s.workout, summary, historyId };
  app.session = null;
  app.stack = [];
  go('summary', {}, { replace: true });
}

// ---------------------------------------------------------------- summary
function screenSummary() {
  const { workout: w, summary: sm, historyId } = app.summary;
  const fav = S.isFavorite(app.data, w.id);
  const rows = sm.byExercise.map(r => {
    const ex = EX[r.ex];
    const detail = w.format === 'amrap' ? `${r.sets.length} rounds` : r.sets.join(' · ');
    const total = ex.timed ? `${r.totalSeconds} s` : `${r.totalReps} reps`;
    return `<li><div><b>${esc(ex.name)}</b><div class="muted small">${esc(detail)}${ex.sides === 'each' ? ' (each side)' : ''}</div></div><span>${total}</span></li>`;
  }).join('');
  return `${topbar('Workout complete', { backBtn: false })}
  <main class="pad">
    <h2>${esc(w.name)}</h2>
    <div class="stats three">
      <div class="stat"><b data-test="sum-duration">${L.fmtClock(sm.durationSec)}</b><span>duration</span></div>
      <div class="stat"><b data-test="sum-sets">${w.format === 'amrap' ? sm.rounds : sm.sets}</b><span>${w.format === 'amrap' ? 'rounds' : w.format === 'emom' ? 'minutes' : 'sets'}</span></div>
      <div class="stat"><b data-test="sum-reps">${sm.totalReps}</b><span>total reps</span></div>
    </div>
    <ul class="breakdown">${rows || '<li class="muted">Nothing logged.</li>'}</ul>
    <p class="muted small">${historyId ? 'Saved to History. Each-side moves count both sides.' : 'Nothing was completed, so this was not saved.'}</p>
    <button class="btn block" data-a="fav-summary">${fav ? '♥ In favorites' : '♡ Add to favorites'}</button>
    <button class="btn primary block" data-a="done">Done</button>
  </main>`;
}

// ---------------------------------------------------------------- history & favorites
function screenHistory() {
  const d = app.data;
  const ws = d.settings.weekStart;
  let body = '';
  if (app.tab === 'history') {
    const groups = L.groupByWeek(d.history, ws);
    body = groups.length ? groups.map(g => `<h3 class="section">Week of ${g.start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</h3>
      <ul class="list">${g.items.map(h => `<li class="hrow">
        <button class="grow" data-a="open-history" data-v="${h.id}"><b>${esc(h.workout.name)}</b>
          <span class="muted small">${fmtDate(h.endedAt)} · ${FORMAT_LABEL[h.workout.format]} · ${resultText(h)}</span></button>
        ${heart(S.isFavorite(d, h.workout.id), 'fav-history', h.id)}
        <button class="btn small" data-a="repeat-history" data-v="${h.id}">Repeat</button></li>`).join('')}</ul>`).join('')
      : '<p class="empty">No workouts yet. Your finished sessions show up here.</p>';
  } else {
    body = d.favorites.length ? `<ul class="list">${d.favorites.map(w => `<li class="hrow">
        <button class="grow" data-a="open-fav" data-v="${w.id}"><b>${esc(w.name)}</b>
          <span class="muted small">${FORMAT_LABEL[w.format]} · ~${w.estMinutes} min · ${esc(labelOf(GOALS, w.goal))}</span></button>
        ${heart(true, 'fav-remove', w.id)}
        <button class="btn small" data-a="open-fav" data-v="${w.id}">Repeat</button></li>`).join('')}</ul>`
      : '<p class="empty">No favorites yet. Tap ♡ on a workout to keep it here.</p>';
  }
  return `${topbar('Your workouts')}
  <div class="tabs">${['favorites', 'history'].map(t => `<button class="tab${app.tab === t ? ' on' : ''}" data-a="tab" data-v="${t}">${t === 'favorites' ? 'Favorites' : 'History'}</button>`).join('')}</div>
  <main class="pad">${body}</main>`;
}

// ---------------------------------------------------------------- settings
function screenSettings() {
  const s = app.data.settings;
  return `${topbar('Settings')}
  <main class="pad">
    <section class="card"><h3>Claude API key</h3>
      <input type="password" autocomplete="off" placeholder="sk-ant-..." data-bind="settings.apiKey" value="${esc(s.apiKey)}">
      <p class="muted small">Stored only on this phone and sent only to Anthropic. Get one at console.anthropic.com.</p>
      <h3>Model</h3><input type="text" data-bind="settings.model" value="${esc(s.model)}">
    </section>
    <section class="card"><h3>Week starts on</h3>
      <div class="chips">${chip('week-start', 1, 'Monday', s.weekStart === 1)}${chip('week-start', 0, 'Sunday', s.weekStart === 0)}</div></section>
    <section class="card row between"><div><h3>Beeps</h3><p class="muted small">Vibration always on where supported.</p></div>
      <label class="switch"><input type="checkbox" data-a="toggle-sound" ${s.sound ? 'checked' : ''}><span></span></label></section>
    <section class="card"><h3>Your profile</h3>
      <p class="muted small">${app.data.profile ? `Bells ${app.data.profile.bells.join(', ')} lb · ${esc(app.data.profile.experience)}` : ''}</p>
      <button class="btn block" data-a="edit-profile">Edit profile</button></section>
    <section class="card"><h3>Backup</h3>
      <p class="muted small">History, favorites and profile live only on this phone. Export a copy now and then.</p>
      <div class="row gap"><button class="btn" data-a="export">Export</button><label class="btn">Import<input type="file" accept="application/json" data-a="import" hidden></label></div></section>
    <button class="btn danger block" data-a="reset-ask">Reset all data</button>
  </main>`;
}

// ---------------------------------------------------------------- sheets (modals)
function sheetHtml() {
  const sh = app.sheet;
  if (!sh) return '';
  let inner = '';
  if (sh.kind === 'pause') inner = `<h2>Paused</h2><button class="btn primary block" data-a="resume">Resume</button><button class="btn block" data-a="end-ask">End workout</button>`;
  if (sh.kind === 'end') inner = `<h2>End workout?</h2><p class="muted">Sets you finished are saved.</p><button class="btn danger block" data-a="end-confirm">End workout</button><button class="btn block" data-a="end-cancel">Keep going</button>`;
  if (sh.kind === 'reset') inner = `<h2>Reset everything?</h2><p class="muted">Deletes your profile, history and favorites from this phone. This can't be undone.</p><button class="btn danger block" data-a="reset-confirm">Delete all data</button><button class="btn block" data-a="sheet-close">Cancel</button>`;
  return `<div class="scrim"><div class="sheet">${inner}</div></div>`;
}

// ---------------------------------------------------------------- render
const SCREENS = { setup: screenSetup, home: screenHome, build: screenBuild, choose: screenChoose, preview: screenPreview, player: screenPlayer, summary: screenSummary, history: screenHistory, settings: screenSettings };

function render() {
  if (!app.data.profile && app.route.name !== 'setup') {
    app.draft = app.draft || newDraft();
    app.route = { name: 'setup' };
  }
  $main.innerHTML = SCREENS[app.route.name]() + sheetHtml();
  document.body.dataset.screen = app.route.name;
  if (app.route.name === 'player' && app.session) app.liveKey = playerKey(app.session);
}

// ---------------------------------------------------------------- actions
const actions = {
  back,
  nav: (v) => {
    if (v === 'build') app.req = { ...app.data.lastRequest };
    go(v);
  },
  'open-tab': (v) => { app.tab = v; go('history'); },
  tab: (v) => { app.tab = v; render(); },

  // setup
  'toggle-bell': (v) => { const d = app.draft, b = +v; d.bells = d.bells.includes(b) ? d.bells.filter(x => x !== b) : [...d.bells, b]; d.pairs = d.pairs.filter(p => d.bells.includes(p)); render(); },
  'add-bell': () => { const d = app.draft, b = Math.round(+d.otherBell); if (b > 0 && b < 300 && !d.bells.includes(b)) d.bells.push(b); d.otherBell = ''; render(); },
  'toggle-pair': (v) => { const d = app.draft, b = +v; d.pairs = d.pairs.includes(b) ? d.pairs.filter(x => x !== b) : [...d.pairs, b]; render(); },
  'no-pair': () => { app.draft.pairs = []; render(); },
  'set-exp': (v) => { app.draft.experience = v; render(); },
  'toggle-move': (v) => toggleIn(app.draft.knownMoves, v),
  'toggle-avoid-area': (v) => toggleIn(app.draft.avoidAreas, v),
  'toggle-avoid-ex': (v) => { toggleIn(app.draft.avoidExercises, v); const s = $main.querySelector('details summary'); if (s) s.textContent = `${app.draft.avoidExercises.length ? `${app.draft.avoidExercises.length} selected` : 'None selected'} · show list`; },
  'setup-next': setupNext,
  'setup-finish': setupFinish,
  'edit-profile': () => { app.draft = newDraft(); go('setup'); },

  // build
  req: (v) => {
    const [k, val] = v.split(':');
    if (k === 'custom') { app.req.custom = true; }
    else if (k === 'minutes') { app.req.minutes = +val; app.req.custom = false; }
    else app.req[k] = val;
    render();
  },
  'req-warmup': (_, el) => { app.req.warmup = el.checked; },
  generate: () => { if (!app.req) app.req = { ...app.data.lastRequest }; generate(); },
  pick: (v) => { app.preview = app.options[+v]; go('preview'); },

  // preview & favorites
  'fav-preview': () => { const on = S.toggleFavorite(app.data, app.preview); persist(); render(); toast(on ? 'Added to favorites' : 'Removed from favorites'); },
  'fav-summary': () => { const on = S.toggleFavorite(app.data, app.summary.workout); persist(); render(); toast(on ? 'Added to favorites' : 'Removed from favorites'); },
  'fav-history': (id) => { const h = app.data.history.find(x => x.id === id); S.toggleFavorite(app.data, h.workout); persist(); render(); },
  'fav-remove': (id) => { app.data.favorites = app.data.favorites.filter(f => f.id !== id); persist(); render(); toast('Removed from favorites'); },
  'open-history': (id) => { app.preview = app.data.history.find(x => x.id === id).workout; go('preview'); },
  'repeat-history': (id) => { app.preview = app.data.history.find(x => x.id === id).workout; go('preview'); },
  'open-fav': (id) => { app.preview = app.data.favorites.find(x => x.id === id); go('preview'); },
  start: () => startWorkout(app.preview),

  // player
  reps: (v) => { P.adjustReps(app.session, +v); renderPlayer(); },
  'end-set': () => { P.endSet(app.session, now()).forEach(e => play(e, app.data.settings.sound)); if (app.session.phase === 'done') finishWorkout(); else renderPlayer(); },
  'add-rest': () => { P.addRest(app.session, 30); renderPlayer(); },
  'skip-rest': () => { P.skipRest(app.session, now()).forEach(e => play(e, app.data.settings.sound)); renderPlayer(); },
  'round-done': () => { P.roundDone(app.session); renderPlayer(); },
  'undo-round': () => { P.undoRound(app.session); renderPlayer(); },
  pause: () => { P.pause(app.session, now()); openSheet({ kind: 'pause' }); },
  resume: () => { P.resume(app.session, now()); app.sheet = null; render(); },
  'end-ask': () => { if (app.session.pausedAt === null) P.pause(app.session, now()); openSheet({ kind: 'end' }); },
  'end-cancel': () => { P.resume(app.session, now()); app.sheet = null; render(); },
  'end-confirm': () => { const s = app.session; if (s.pausedAt !== null) P.resume(s, s.pausedAt); P.endWorkout(s, now()); app.sheet = null; finishWorkout(); },
  done: () => goHomeFresh(),

  // settings
  'week-start': (v) => { app.data.settings.weekStart = +v; persist(); render(); },
  'toggle-sound': (_, el) => { app.data.settings.sound = el.checked; persist(); },
  export: () => {
    const blob = new Blob([S.exportBackup(app.data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kettle-workouts-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  'reset-ask': () => openSheet({ kind: 'reset' }),
  'reset-confirm': () => { localStorage.clear(); app.data = S.load(); app.draft = null; goHomeFresh(); },
  'sheet-close': () => { app.sheet = null; render(); },
};

function toggleIn(arr, v) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  if (el.tagName === 'INPUT' && el.type === 'file') return;
  const fn = actions[el.dataset.a];
  if (!fn) return;
  if (el.tagName === 'INPUT' && el.type === 'checkbox') { fn(el.dataset.v, el); return; }
  e.preventDefault();
  fn(el.dataset.v, el);
});

// Text inputs bound to state paths.
document.addEventListener('input', (e) => {
  const el = e.target;
  const path = el.dataset.bind;
  if (!path) return;
  const v = el.value;
  if (path.startsWith('bench.')) {
    const [, k, f] = path.split('.');
    const b = app.draft.benchmarks;
    if (k === 'pushups') b.pushups = v;
    else if (k === 'swingTest') { b.swingTest = b.swingTest || { reps: '', bell: '' }; b.swingTest[f] = v; }
    else b[k][f] = v;
  } else if (path === 'otherBell') app.draft.otherBell = v;
  else if (path === 'avoidNotes') app.draft.avoidNotes = v;
  else if (path === 'req.minutes') { app.req.minutes = +v; const lab = $main.querySelector('[data-test=custom-min]'); if (lab) lab.textContent = `${v} min`; }
  else if (path.startsWith('settings.')) { app.data.settings[path.split('.')[1]] = v.trim(); persist(); }
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.a === 'import' && el.files && el.files[0]) {
    try {
      app.data = S.importBackup(app.data, await el.files[0].text());
      persist(); render(); toast('Backup restored');
    } catch (err) { toast(err.message); }
  }
});
// <select> fires change, route it through the same binding.
document.addEventListener('change', (e) => {
  if (e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true }));
});

// ---------------------------------------------------------------- boot
history.replaceState({ d: 0 }, '');
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
