// Beeps, vibration and keeping the screen on.
let ctx = null;
let wakeLock = null;
let wantWake = false;
export const soundLog = []; // for tests

export function unlockAudio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* no audio */ }
}

function tone(freq, start, dur, vol = 0.35) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime + start);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur + 0.02);
}

const PATTERNS = {
  pip: [[880, 0, 0.12]],
  go: [[1320, 0, 0.45]],
  warn: [[990, 0, 0.18], [990, 0.28, 0.18]],
  end: [[1320, 0, 0.25], [1320, 0.35, 0.25], [1760, 0.7, 0.6]],
};
const VIBES = { pip: 60, go: 300, warn: [150, 100, 150], end: [300, 120, 300, 120, 500] };

export function play(kind, enabled = true) {
  soundLog.push(kind);
  if (navigator.vibrate) { try { navigator.vibrate(VIBES[kind]); } catch { /* ignore */ } }
  if (!enabled || !ctx) return;
  try { for (const [f, s, d] of PATTERNS[kind]) tone(f, s, d); } catch { /* ignore */ }
}

async function acquire() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch { /* not allowed, e.g. low battery */ }
}

export function keepScreenOn(on) {
  wantWake = on;
  if (on) acquire();
  else if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

document.addEventListener('visibilitychange', () => {
  if (wantWake && document.visibilityState === 'visible') acquire();
});
