// The sounds are files in client/assets/sounds/: <name>.wav (or .ogg, .mp3), or step_1.wav, step_2.wav ... = several versions, played in turn at random.
// SOUNDS below makes a simple stand-in with WebAudio for a name that has no file (or as long as the files are still loading).
let ctx = null, master = null, noiseBuf = null, volume = 0.6, room = null, drive = null;
const files = {}; // name -> [AudioBuffer, ...]

export function initAudio() { // call from a click / key press (browsers block audio until the user interacts)
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor(); // stops loud overlapping shots from clipping
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // echo of the arena: noise that fades out, used as the "room" for gunshots
    const len = Math.floor(ctx.sampleRate * 1.3), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const q = ir.getChannelData(c); let low = 0; for (let i = 0; i < len; i++) { const t = i / len; low += (Math.random() * 2 - 1 - low) * (0.5 - 0.42 * t); q[i] = low * Math.pow(1 - t, 3.2) * Math.min(1, i / 500); } }
    room = ctx.createConvolver(); room.buffer = ir; room.connect(master);
    drive = new Float32Array(1024); for (let i = 0; i < 1024; i++) drive[i] = Math.tanh((i / 511.5 - 1) * 2.6);
    loadFiles();
  }
  if (ctx.state === 'suspended') ctx.resume();
}
async function loadFiles() {
  try {
    const r = await fetch('./assets/sounds/list.json'); if (!r.ok) return;
    const todo = (await r.json()).sort((a, b) => b.startsWith('shot') - a.startsWith('shot')); // the guns first
    const next = async () => { for (let f; (f = todo.shift());) try { const b = await ctx.decodeAudioData(await (await fetch('./assets/sounds/' + encodeURIComponent(f))).arrayBuffer()); (files[f.replace(/\.\w+$/, '').replace(/_\d+$/, '')] ??= []).push(b); } catch (e) { console.warn('Could not load sound', f, e); } };
    for (let i = 0; i < 8; i++) next(); // 8 at the same time: much quicker over the internet
  } catch {}
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), vary = k => 1 + (Math.random() * 2 - 1) * k;
function dest(opts) { // per-sound output: gain, stereo pan, muffled when far away, a bit of echo
  const g = ctx.createGain(); g.gain.value = opts.gain ?? 1; let end = g;
  if (opts.dist > 6) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = clamp(20000 / (1 + opts.dist * 0.11), 900, 20000); end.connect(f); end = f; }
  if (opts.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(opts.pan, -1, 1); end.connect(p); end = p; }
  end.connect(master);
  if (opts.wet) { const w = ctx.createGain(); w.gain.value = opts.wet; end.connect(w); w.connect(room); }
  return g;
}
function noise(out, t, dur, type, freq, q, gain, sweep = 0) { // filtered noise burst with exponential decay
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q; if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 1.5, dur + 0.02);
}
function tone(out, t, dur, f0, f1, gain, type = 'sine') { // pitch-sweeping oscillator
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
}
const click = (o, t, f = 1800, gain = 0.5) => { noise(o, t, 0.04, 'bandpass', f, 2, gain); tone(o, t, 0.03, f * 0.4, f * 0.2, gain * 0.5, 'square'); };

// A gunshot = sharp crack + body (pushed through distortion) + low punch + the clack of the mechanism. Every shot is slightly different.
function blast(o, t, { crack, body, dur, low, lowDur, clack = 0 }) {
  const v = vary(0.06), w = ctx.createWaveShaper(), out = ctx.createGain(); w.curve = drive; out.gain.value = 0.62; w.connect(out); out.connect(o);
  noise(w, t, 0.018, 'highpass', 3500 * v, 0.7, 1.6);
  noise(w, t, dur * 0.55, 'bandpass', crack * v, 0.6, 1.5, crack * 0.35);
  noise(w, t + 0.004, dur, 'lowpass', body * v, 0.8, 1.5, body * 0.25);
  tone(w, t, lowDur, low * 2.6 * v, low, 1.5);
  if (clack) noise(o, t + clack, 0.03, 'bandpass', 3200 * v, 3, 0.35);
}
const chime = (o, t, notes, gap, len, gain) => notes.forEach((f, i) => tone(o, t + i * gap, len, f, f, gain, 'triangle'));

// A gun without its own sound file uses the file of a similar gun (if there is one), a little higher or lower.
const LIKE = { shot_ak: ['shot', 0.9], shot_burst: ['shot', 1.08], shot_heavy: ['shot_smg', 0.86], shot_sawed: ['shot_shotgun', 0.9], shot_dmr: ['shot_sniper', 1.15], shot_revolver: ['shot_pistol', 0.8] };
const WET = { shot_ak: 0.4, shot_burst: 0.35, shot_heavy: 0.3, shot_sawed: 0.6, shot_dmr: 0.6, shot_revolver: 0.5, boom: 0.9, flash: 0.5, shield: 0.3, scan: 0.5, shot: 0.35, shot_smg: 0.25, shot_shotgun: 0.5, shot_sniper: 0.8, shot_pistol: 0.35, kill: 0.15, death: 0.3 }; // how much echo
const TUNES = new Set(['heal', 'shield', 'scan', 'seen', 'ready', 'ring', 'headshot', 'kill', 'assist', 'medal', 'levelup', 'start', 'minute', 'flag', 'lost', 'win', 'lose', 'beep', 'spawn']); // always the same pitch, the others change a little each time
const SOUNDS = {
  shot: (o, t) => blast(o, t, { crack: 2400, body: 1300, dur: 0.2, low: 52, lowDur: 0.13, clack: 0.045 }),
  shot_smg: (o, t) => blast(o, t, { crack: 3100, body: 1700, dur: 0.11, low: 75, lowDur: 0.08, clack: 0.035 }),
  shot_shotgun: (o, t) => blast(o, t, { crack: 1500, body: 850, dur: 0.42, low: 36, lowDur: 0.26 }),
  shot_sniper: (o, t) => { blast(o, t, { crack: 2900, body: 1000, dur: 0.6, low: 34, lowDur: 0.32 }); noise(o, t + 0.05, 0.9, 'lowpass', 900, 0.7, 0.35, 200); },
  shot_pistol: (o, t) => blast(o, t, { crack: 2700, body: 1500, dur: 0.15, low: 64, lowDur: 0.1, clack: 0.04 }),
  shot_ak: (o, t) => { blast(o, t, { crack: 1900, body: 1000, dur: 0.26, low: 44, lowDur: 0.17, clack: 0.055 }); tone(o, t, 0.07, 190, 90, 0.35, 'triangle'); },
  shot_burst: (o, t) => blast(o, t, { crack: 2900, body: 1500, dur: 0.14, low: 60, lowDur: 0.1, clack: 0.03 }),
  shot_heavy: (o, t) => blast(o, t, { crack: 2100, body: 1150, dur: 0.16, low: 56, lowDur: 0.12, clack: 0.05 }),
  shot_sawed: (o, t) => { blast(o, t, { crack: 1300, body: 720, dur: 0.5, low: 32, lowDur: 0.32 }); noise(o, t + 0.03, 0.5, 'lowpass', 600, 0.7, 0.4, 160); },
  shot_dmr: (o, t) => { blast(o, t, { crack: 3100, body: 1200, dur: 0.36, low: 42, lowDur: 0.2, clack: 0.06 }); noise(o, t + 0.04, 0.5, 'lowpass', 1100, 0.7, 0.25, 250); },
  shot_revolver: (o, t) => { blast(o, t, { crack: 2200, body: 1050, dur: 0.3, low: 46, lowDur: 0.2 }); tone(o, t, 0.05, 900, 300, 0.2, 'square'); },
  swing: (o, t) => { noise(o, t, 0.2, 'bandpass', 700 * vary(0.1), 1.2, 0.8, 2200); noise(o, t + 0.05, 0.12, 'highpass', 2500, 0.7, 0.15); },
  thump: (o, t) => { noise(o, t, 0.09, 'lowpass', 900, 0.8, 1); tone(o, t, 0.16, 190 * vary(0.1), 60, 0.9); click(o, t, 1300, 0.4); },
  flag: (o, t) => chime(o, t, [587, 784, 988], 0.08, 0.3, 0.26),
  lost: (o, t) => chime(o, t, [494, 370], 0.13, 0.3, 0.26),
  beep: (o, t) => tone(o, t, 0.08, 1760, 1760, 0.35, 'square'),
  dash: (o, t) => { noise(o, t, 0.32, 'bandpass', 500, 0.8, 0.9, 3200); tone(o, t, 0.22, 140, 420, 0.25, 'triangle'); },
  heal: (o, t) => chime(o, t, [392, 494, 587, 784], 0.09, 0.5, 0.22),
  kunai: (o, t) => { noise(o, t, 0.13, 'bandpass', 1500 * vary(0.1), 1.5, 0.6, 3800); click(o, t, 3000, 0.15); },
  stick: (o, t) => { click(o, t, 2600, 0.6); tone(o, t, 0.12, 1500 * vary(0.08), 900, 0.25); noise(o, t, 0.05, 'lowpass', 1200, 0.8, 0.6); },
  throw: (o, t) => { noise(o, t, 0.16, 'bandpass', 700, 1, 0.5, 1900); click(o, t, 2100, 0.3); },
  smoke: (o, t) => { noise(o, t, 1.1, 'lowpass', 2600, 0.5, 0.6, 350); tone(o, t, 0.16, 130, 60, 0.6); },
  flash: (o, t) => { noise(o, t, 0.12, 'highpass', 1800, 0.7, 1.4); tone(o, t, 0.12, 300, 60, 1); },
  ring: (o, t) => { tone(o, t, 1.6, 3100, 3050, 0.14); tone(o, t, 1.2, 4650, 4600, 0.05); },
  boom: (o, t) => { blast(o, t, { crack: 900, body: 480, dur: 0.9, low: 26, lowDur: 0.55 }); noise(o, t + 0.05, 1.3, 'lowpass', 520, 0.7, 0.8, 90); noise(o, t + 0.25, 0.7, 'bandpass', 1900, 0.6, 0.12); },
  scan: (o, t) => { tone(o, t, 0.5, 1250, 620, 0.3, 'triangle'); tone(o, t + 0.22, 0.6, 1250, 620, 0.16, 'triangle'); },
  seen: (o, t) => { tone(o, t, 0.1, 740, 740, 0.28, 'square'); tone(o, t + 0.14, 0.16, 988, 988, 0.28, 'square'); },
  shield: (o, t) => { tone(o, t, 0.45, 160, 640, 0.3, 'sawtooth'); noise(o, t, 0.35, 'bandpass', 2400, 2, 0.3, 700); },
  ready: (o, t) => chime(o, t, [880, 1175], 0.05, 0.12, 0.12),
  ui: (o, t) => { tone(o, t, 0.045, 620, 480, 0.16, 'triangle'); },
  whizz: (o, t) => noise(o, t, 0.16, 'bandpass', 3800, 5, 0.9, 1200),
  impact: (o, t) => { noise(o, t, 0.05, 'bandpass', 1500 + Math.random() * 1500, 1.5, 0.5); noise(o, t, 0.09, 'lowpass', 500, 0.8, 0.4); },
  shell: (o, t) => { const f = 3600 * vary(0.15); tone(o, t, 0.05, f, f * 0.98, 0.09, 'triangle'); tone(o, t + 0.09, 0.04, f * 1.1, f, 0.05, 'triangle'); },
  switch: (o, t) => { noise(o, t, 0.12, 'bandpass', 1100, 0.7, 0.25, 2200); click(o, t + 0.12, 1700, 0.35); },
  levelup: (o, t) => chime(o, t, [523, 659, 784, 1047], 0.07, 0.16, 0.32),
  medal: (o, t) => chime(o, t, [784, 988, 1175], 0.06, 0.26, 0.28),
  assist: (o, t) => chime(o, t, [660, 880], 0.08, 0.13, 0.32),
  heart: (o, t) => { tone(o, t, 0.12, 70, 42, 0.8); tone(o, t + 0.17, 0.14, 62, 38, 0.6); },
  fall: (o, t) => { noise(o, t, 0.18, 'lowpass', 260, 0.8, 0.9); tone(o, t, 0.14, 90, 40, 0.6); click(o, t + 0.12, 1300, 0.2); },
  minute: (o, t) => { tone(o, t, 0.18, 587, 587, 0.2, 'square'); tone(o, t + 0.22, 0.3, 587, 587, 0.2, 'square'); },
  start: (o, t) => { tone(o, t, 0.5, 220, 440, 0.3, 'sawtooth'); tone(o, t + 0.1, 0.6, 330, 660, 0.3, 'triangle'); },
  win: (o, t) => chime(o, t, [523, 659, 784, 1047, 1319], 0.11, 0.45, 0.32),
  lose: (o, t) => chime(o, t, [440, 392, 330, 262], 0.16, 0.4, 0.3),
  pad: (o, t) => { tone(o, t, 0.35, 180, 720, 0.5, 'triangle'); noise(o, t, 0.3, 'bandpass', 1200, 0.6, 0.3); },
  dry: (o, t) => click(o, t, 2600, 0.4),
  slide: (o, t) => { noise(o, t, 0.7, 'bandpass', 900, 0.6, 0.55); noise(o, t, 0.5, 'lowpass', 400, 0.7, 0.4); },
  ads: (o, t) => click(o, t, 2400, 0.25),
  magout: (o, t) => { click(o, t, 1500, 0.5); tone(o, t + 0.02, 0.1, 300, 120, 0.2); },
  magin: (o, t) => { tone(o, t, 0.1, 240, 100, 0.5); click(o, t + 0.02, 1100, 0.6); },
  bolt: (o, t) => { click(o, t, 900, 0.6); click(o, t + 0.1, 1700, 0.6); },
  pump: (o, t) => { click(o, t, 900, 0.6); click(o, t + 0.1, 1700, 0.6); }, // shotgun, after each shot
  hit: (o, t) => { tone(o, t, 0.05, 1500, 1400, 0.4, 'triangle'); noise(o, t, 0.03, 'bandpass', 2600, 1.5, 0.35); },
  headshot: (o, t) => { tone(o, t, 0.22, 2350, 2320, 0.38, 'triangle'); tone(o, t, 0.16, 3525, 3500, 0.2); noise(o, t, 0.03, 'highpass', 4000, 1, 0.4); },
  kill: (o, t) => { tone(o, t, 0.1, 880, 860, 0.5, 'triangle'); tone(o, t + 0.09, 0.25, 1320, 1300, 0.5, 'triangle'); tone(o, t, 0.16, 120, 45, 0.6); },
  hurt: (o, t) => { noise(o, t, 0.15, 'lowpass', 500, 0.7, 0.9); tone(o, t, 0.15, 110, 60, 0.7); },
  death: (o, t) => { tone(o, t, 0.7, 320, 50, 0.45, 'sawtooth'); noise(o, t, 0.4, 'lowpass', 400, 0.7, 0.6); },
  spawn: (o, t) => tone(o, t, 0.3, 300, 900, 0.18, 'sine'),
  step: (o, t) => { noise(o, t, 0.07, 'lowpass', 420 * vary(0.25), 0.8, 0.45); noise(o, t + 0.015, 0.045, 'bandpass', 1500 * vary(0.3), 0.8, 0.1); },
  land: (o, t) => { noise(o, t, 0.12, 'lowpass', 300, 0.8, 0.6); tone(o, t, 0.1, 110, 60, 0.4); },
  tick: (o, t) => click(o, t, 2000, 0.3),
};

const lastOne = {}, lastShot = new Map(); // sound name -> the version that was just played, player id -> the output of their last shot
// opts: { gain (0..1), pan (-1..1), delay (seconds), dist (metres), who (player id, for shots: the next shot of the same player fades out the one before, so that rapid fire stays clear) }
export function sfx(name, opts = {}) {
  if (!ctx || !SOUNDS[name]) return;
  const [like, rate] = files[name] ? [name, 1] : LIKE[name] || ['', 1], list = files[like];
  const out = dest({ wet: (WET[name] || 0) * (list ? 0.4 : 1), ...opts }), t = ctx.currentTime + (opts.delay || 0); // the files already have some echo of their own
  if (opts.who !== undefined) { const p = lastShot.get(opts.who); if (p) p.gain.setTargetAtTime(p.gain.value * 0.25, t, 0.025); lastShot.set(opts.who, out); }
  if (list) {
    let i = Math.floor(Math.random() * list.length); if (list.length > 1 && i === lastOne[like]) i = (i + 1) % list.length; lastOne[like] = i; // never the same version twice in a row
    const s = ctx.createBufferSource(); s.buffer = list[i]; s.playbackRate.value = rate * (TUNES.has(name) ? 1 : vary(0.03)); s.connect(out); s.start(t);
  } else SOUNDS[name](out, t);
  return out;
}
// Announcer: the voice built into Windows. Voices that need the internet are never used; without a local voice it stays silent.
export function say(text) {
  if (!window.speechSynthesis || !volume) return;
  const v = speechSynthesis.getVoices().find(x => x.localService && /^en/i.test(x.lang)); if (!v) return;
  const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = v.lang; u.rate = 1.15; u.pitch = 0.8; u.volume = Math.min(1, volume * 1.2);
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
// Reload sound sequence (mag out, mag in, bolt).
const reloading = new Map(); // player id -> the sounds that are still to come
export function reloadSounds(id, dur, opts = {}) {
  stopReloadSounds(id);
  reloading.set(id, [sfx('magout', { ...opts, delay: 0.2 }), sfx('magin', { ...opts, delay: dur * 0.6 }), sfx('bolt', { ...opts, delay: Math.max(0.3, dur - 0.3) })]);
}
export function stopReloadSounds(id) { for (const o of reloading.get(id) || []) if (o) o.gain.value = 0; reloading.delete(id); } // died or changed gun
export function reloadDone(id) { reloading.delete(id); } // finished normally: let the last click ring out
