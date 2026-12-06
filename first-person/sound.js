// Sound: short effects played through WebAudio, placed in the world when they have a position.
// Files are assets/audio/<name>.mp3. A name with no file gets a rough sound made here instead, so it never goes silent.
// The browser only lets sound start after a click or a key: call unlock() from one (the demo does on its first click).
import * as THREE from 'three';

// name: [volume, placed in the world?, seconds played from its first sound (0 = all of it), made in code?]
// Files are levelled by their loudness when they load, and any silence at their start is skipped. The footstep takes
// hold several steps each, so one slice of them is played at a time.
export const SOUNDS = {
  'gun-shot': [0.6, false, 0], 'dry-fire': [0.5, false, 0.35], 'mag-out': [0.55, false, 0.8], 'mag-in': [0.6, false, 0.8], bolt: [0.6, false, 0.9],
  shells: [0.3, false, 1.2], 'hit-wood': [0.4, true, 0.6], 'hit-metal': [0.35, true, 0.7], 'hit-ground': [0.4, true, 0.6],
  'player-hurt': [0.6, false, 0.7], 'step-pavement': [0.18, false, 0.35], 'step-grass': [0.2, false, 0.35],
  // the drones (drones.js)
  'drone-shot': [0.6, true, 0], 'drone-hit': [0.55, true, 0.8], 'drone-death': [0.85, true, 0], 'drone-alert': [0.55, true, 0],
  // a dry tick when a shot lands on a target, a heavier double knock when it goes down; a soft chime picking something up
  'hit-tick': [0.32, false, 0, true], 'kill-tick': [0.5, false, 0, true], pickup: [0.4, false, 0, true],
};
// extra takes: <name>-2.mp3, <name>-3.mp3 beside <name>.mp3, so a sound heard often isn't the same every time. Each play
// picks one, never the same one twice running.
const TAKES = { 'hit-wood': 3, 'hit-metal': 3, 'hit-ground': 3, 'dry-fire': 3, shells: 3 };
// the loud ones get a soft outdoor echo
const ECHO = new Set(['gun-shot', 'gun-crack', 'gun-tail', 'drone-shot', 'drone-death']);
// the gun is played in layers (makeGunLayers): [layer, volume, delay in seconds, pitch wobble either way]
const GUN_LAYERS = [['gun-crack', 0.62, 0, 0.03], ['gun-thump', 0.36, 0, 0.04], ['gun-clack', 0.16, 0.011, 0.05], ['gun-tail', 0.3, 0.004, 0.03]];

export class Sound {
  /** @param {string} [base] where assets/ is, relative to the page */
  constructor(base = './') {
    this.base = base;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    // a limiter last, so a burst of shots and hits stacked together never clips
    this.limiter = ctx.createDynamicsCompressor();
    for (const [k, v] of Object.entries({ threshold: -8, knee: 6, ratio: 12, attack: 0.003, release: 0.2 })) this.limiter[k].value = v;
    this.master.connect(this.limiter).connect(ctx.destination);
    // a soft echo for the loud sounds: a slow repeat that loses its top each time
    this.echoIn = ctx.createGain(); this.echoIn.gain.value = 0.2;
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.37;
    const dull = ctx.createBiquadFilter(); dull.type = 'lowpass'; dull.frequency.value = 1400;
    const back = ctx.createGain(); back.gain.value = 0.38;
    this.echoIn.connect(delay).connect(dull).connect(this.master);
    dull.connect(back).connect(delay);
    this.ear = new THREE.Vector3();
    this.buffers = new Map();
    this.meta = new Map(); // name -> { gain (levelling), start (seconds of silence to skip), steps (footstep slices) }
    this.lastTake = new Map();
    this.lastStep = new Map();
    this.missing = [];
  }

  unlock() {
    if (this.ctx.state === 'running') return;
    this.ctx.resume();
    if (this.warmed) return;
    // a moment of silence through a 3D panner: the browser loads its 3D sound data now, not on the first bullet hit
    this.warmed = true;
    const src = this.ctx.createBufferSource(), panner = this.ctx.createPanner();
    src.buffer = this.ctx.createBuffer(1, 128, this.ctx.sampleRate);
    panner.panningModel = 'HRTF';
    src.connect(panner).connect(this.master);
    src.start();
    src.onended = () => { src.disconnect(); panner.disconnect(); };
  }
  set volume(v) { this.master.gain.value = v; }

  async load() {
    const names = Object.keys(SOUNDS).flatMap((n) => [n, ...Array.from({ length: (TAKES[n] || 1) - 1 }, (_, i) => `${n}-${i + 2}`)]);
    await Promise.all(names.map(async (name) => {
      const extra = !SOUNDS[name];
      try {
        if (!extra && SOUNDS[name][3]) { this.buffers.set(name, this.synth(name)); return; }
        const r = await fetch(new URL(`assets/audio/${name}.mp3`, new URL(this.base, location.href)));
        if (!r.ok) throw new Error(r.status);
        const b = await this.ctx.decodeAudioData(await r.arrayBuffer());
        this.buffers.set(name, b);
        // level it: match its loudness while it sounds, and keep its peak under a ceiling
        let peak = 0;
        for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; } }
        const d0 = b.getChannelData(0);
        let start = 0;
        while (start < d0.length && Math.abs(d0[start]) < peak * 0.06) start++;
        let energy = 0, samples = 0;
        for (let c = 0; c < b.numberOfChannels; c++) for (const v of b.getChannelData(c)) if (Math.abs(v) > peak * 0.015) { energy += v * v; samples++; }
        const rms = Math.sqrt(energy / Math.max(1, samples));
        this.meta.set(name, { gain: Math.min(30, 0.12 / Math.max(rms, 1e-4), 1.2 / Math.max(peak, 1e-4)), start: Math.max(0, start / b.sampleRate - 0.004), steps: name.startsWith('step-') && !extra ? onsets(d0, b.sampleRate, SOUNDS[name][2]) : null });
      } catch {
        if (extra) return; // a missing extra take is just left out
        this.missing.push(name);
        this.buffers.set(name, this.synth(name));
      }
    }));
    this.makeGunLayers();
  }

  // The gun in layers: the recorded take's first crack only, a low thump made here, a short mechanical clack, and a tail.
  // The tail is cut when the next round goes, so only the last round of a burst rings out.
  makeGunLayers() {
    const take = this.buffers.get('gun-shot'), m = this.meta.get('gun-shot');
    if (!take || !m || this.missing.includes('gun-shot')) return;
    const sr = this.ctx.sampleRate, buf = (s) => this.ctx.createBuffer(1, Math.ceil(sr * s), sr);
    const env = (t, a, d) => Math.min(1, t / a) * Math.exp(-t / d);
    const level = (b) => { const d = b.getChannelData(0); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] *= 0.9 / (p || 1); return b; };
    // crack: the take's first report (to 36 ms, faded out from 26 ms) with a sharp click on top
    const crack = buf(0.036), c = crack.getChannelData(0), src = take.getChannelData(0), s0 = Math.floor(m.start * take.sampleRate), k = take.sampleRate / sr;
    for (let i = 0; i < c.length; i++) { const t = i / sr; c[i] = (src[s0 + Math.floor(i * k)] || 0) * Math.min(1, (0.036 - t) / 0.01) + (Math.random() * 2 - 1) * 0.6 * env(t, 0.0002, 0.0012); }
    // thump: the punch you feel, a low tone falling 150 to 48 Hz and a dull burst of air
    const thump = buf(0.25), th = thump.getChannelData(0);
    let ph = 0, lp = 0;
    for (let i = 0; i < th.length; i++) { const t = i / sr; ph += 2 * Math.PI * (48 + 102 * Math.exp(-t / 0.025)) / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.05; th[i] = Math.sin(ph) * env(t, 0.001, 0.04) + lp * 2.2 * env(t, 0.0005, 0.02); }
    // clack: the bolt slamming, two ringing metal notes and a tick
    const clack = buf(0.05), cl = clack.getChannelData(0);
    for (let i = 0; i < cl.length; i++) { const t = i / sr; cl[i] = (Math.sin(2 * Math.PI * 1870 * t) * 0.6 + Math.sin(2 * Math.PI * 3130 * t) * 0.4) * env(t, 0.0003, 0.006) + (Math.random() * 2 - 1) * 0.5 * env(t, 0.0002, 0.0015); }
    // tail: the report rolling away, dull noise dying over about a second
    const tail = buf(1.1), tl = tail.getChannelData(0);
    lp = 0;
    let lp2 = 0;
    for (let i = 0; i < tl.length; i++) { const t = i / sr; lp += ((Math.random() * 2 - 1) - lp) * 0.09; lp2 += (lp - lp2) * 0.2; tl[i] = lp2 * env(t, 0.012, 0.24) * Math.min(1, (1.1 - t) / 0.1); }
    for (const [name, b] of [['gun-crack', crack], ['gun-thump', thump], ['gun-clack', clack], ['gun-tail', tail]]) { this.buffers.set(name, level(b)); this.meta.set(name, { gain: 1, start: 0 }); }
    this.gunLayers = true;
  }

  gunShot({ rate = 1, volume = 1 } = {}) {
    this.lastTail?.fade(0.03); // the round before stops ringing
    let tail = null;
    for (const [name, v, d, wobble] of GUN_LAYERS) {
      const h = this.play(name, { volume: volume * 1.4 * v, delay: d, rate: rate * (1 + (Math.random() * 2 - 1) * wobble) });
      if (name === 'gun-tail') tail = h;
    }
    this.lastTail = tail;
    return tail;
  }

  // the listener follows the camera (every frame)
  update(camera) {
    const L = this.ctx.listener, p = camera.position;
    this.ear.copy(p);
    _f.set(0, 0, -1).applyQuaternion(camera.quaternion); _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (L.positionX) {
      const t = this.ctx.currentTime;
      L.positionX.setValueAtTime(p.x, t); L.positionY.setValueAtTime(p.y, t); L.positionZ.setValueAtTime(p.z, t);
      L.forwardX.setValueAtTime(_f.x, t); L.forwardY.setValueAtTime(_f.y, t); L.forwardZ.setValueAtTime(_f.z, t);
      L.upX.setValueAtTime(_u.x, t); L.upY.setValueAtTime(_u.y, t); L.upZ.setValueAtTime(_u.z, t);
    } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(_f.x, _f.y, _f.z, _u.x, _u.y, _u.z); }
  }

  // Play a sound. at = a world position for sounds in the world; ref = metres within which it is at full volume. Far
  // sounds lose their top (the air). Every one-shot is pitched a little up or down, so repeats don't sound the same.
  play(name, { volume = 1, rate = 1, delay = 0, at = null, ref = 3 } = {}) {
    if (name === 'gun-shot' && this.gunLayers) return this.gunShot({ rate, volume });
    let key = name;
    if (TAKES[name]) {
      const have = [name, ...Array.from({ length: TAKES[name] - 1 }, (_, i) => `${name}-${i + 2}`)].filter((k) => this.buffers.has(k));
      const fresh = have.length > 1 ? have.filter((k) => k !== this.lastTake.get(name)) : have;
      key = fresh[Math.floor(Math.random() * fresh.length)] || name;
      this.lastTake.set(name, key);
    }
    const buffer = this.buffers.get(key);
    if (!buffer || this.ctx.state !== 'running') return null;
    const ctx = this.ctx;
    const [base, positional, slice] = SOUNDS[name] || [1, false, 0];
    const meta = this.meta.get(key) || { gain: 1, start: 0 };
    let start = meta.start;
    if (meta.steps?.length > 1) { // a take of several footsteps: a different one each time
      let i = Math.floor(Math.random() * meta.steps.length);
      if (i === this.lastStep.get(name)) i = (i + 1) % meta.steps.length;
      this.lastStep.set(name, i);
      start = meta.steps[i];
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 0.08);
    const gain = ctx.createGain(), level = base * volume * meta.gain;
    gain.gain.value = level;
    let tail = src.connect(gain), panner = null;
    if (positional && at) {
      const far = at.distanceTo(this.ear);
      if (far > 15) { const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(1800, 20000 * (15 / far) ** 1.3); tail = tail.connect(air); }
      panner = ctx.createPanner();
      Object.assign(panner, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: ref, rolloffFactor: 1.1, maxDistance: 120 });
      setPos(panner, at, ctx.currentTime);
      tail = tail.connect(panner);
    }
    tail.connect(this.master);
    if (ECHO.has(name)) tail.connect(this.echoIn);
    const when = ctx.currentTime + delay;
    if (slice) { // a slice, faded out at its end so it doesn't click
      src.start(when, start, slice + 0.02);
      gain.gain.setValueAtTime(level, when + slice * 0.7);
      gain.gain.linearRampToValueAtTime(0, when + slice / rate);
    } else src.start(when, start);
    src.onended = () => { src.disconnect(); gain.disconnect(); panner?.disconnect(); };
    return {
      src, gain,
      stop: () => { try { src.stop(); } catch { /* already stopped */ } },
      fade: (s = 0.4) => { const t = ctx.currentTime; gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + s); try { src.stop(t + s + 0.02); } catch { /* already stopped */ } },
    };
  }

  // a stand-in sound made from noise and tones, for names that have no file
  synth(name) {
    const sr = this.ctx.sampleRate;
    const make = (seconds, fn) => {
      const b = this.ctx.createBuffer(1, Math.ceil(sr * seconds), sr), d = b.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < d.length; i++) { const t = i / sr; const n = Math.random() * 2 - 1; lp += (n - lp) * 0.2; d[i] = fn(t, n, lp); }
      return b;
    };
    const env = (t, a, d) => Math.min(1, t / a) * Math.exp(-t / d);
    switch (name) {
      case 'gun-shot': return make(0.9, (t, n, lp) => (n * 0.6 + lp) * env(t, 0.001, 0.05) + lp * 0.35 * env(t, 0.02, 0.3));
      case 'dry-fire': return make(0.08, (t, n) => n * env(t, 0.0005, 0.006));
      case 'mag-out': case 'mag-in': case 'bolt': return make(0.25, (t, n) => n * (env(t, 0.001, 0.01) + 0.6 * env(Math.max(0, t - 0.08), 0.001, 0.015)));
      case 'shells': return make(0.5, (t) => Math.sin(t * 2 * Math.PI * 4200) * 0.3 * (env(t, 0.001, 0.03) + env(Math.max(0, t - 0.15), 0.001, 0.03) * 0.6));
      case 'hit-metal': return make(0.35, (t, n) => (Math.sin(t * 2 * Math.PI * 2100) * 0.5 + n * 0.4) * env(t, 0.001, 0.05));
      case 'hit-wood': case 'hit-ground': return make(0.25, (t, n, lp) => lp * 1.5 * env(t, 0.001, 0.04));
      case 'player-hurt': return make(0.3, (t, n, lp) => (lp * 1.6 + Math.sin(t * 2 * Math.PI * 70) * 0.5) * env(t, 0.002, 0.06));
      case 'step-pavement': case 'step-grass': return make(0.15, (t, n, lp) => (name === 'step-grass' ? n * 0.4 : lp) * env(t, 0.003, 0.025));
      case 'hit-tick': return make(0.05, (t, n) => (Math.sin(t * 2 * Math.PI * 2600) * 0.7 + n * 0.3) * env(t, 0.0004, 0.009));
      case 'kill-tick': return make(0.16, (t, n) => (Math.sin(t * 2 * Math.PI * 1500) * 0.6 + Math.sin(t * 2 * Math.PI * 520) * 0.5 + n * 0.2) * (env(t, 0.0005, 0.014) + 0.8 * env(Math.max(0, t - 0.065), 0.0005, 0.02) * (t > 0.065 ? 1 : 0)));
      case 'pickup': return make(0.35, (t) => (Math.sin(t * 2 * Math.PI * 880) * env(t, 0.003, 0.08) + Math.sin(t * 2 * Math.PI * 1320) * env(Math.max(0, t - 0.07), 0.003, 0.1) * (t > 0.07 ? 1 : 0)) * 0.45);
      default: return make(0.1, (t, n) => n * env(t, 0.001, 0.02));
    }
  }
}

// where each sound starts in a take of several (footsteps): seconds, at least a quarter second apart, each with room for a
// whole slice after it
function onsets(d, sr, slice) {
  const hop = 256, env = [];
  for (let i = 0; i + hop <= d.length; i += hop) { let s = 0; for (let k = i; k < i + hop; k++) s += d[k] * d[k]; env.push(Math.sqrt(s / hop)); }
  const top = Math.max(...env), out = [];
  let armed = true;
  for (let i = 0; i < env.length; i++) {
    const t = (i * hop) / sr;
    if (armed && env[i] > top * 0.3) {
      if ((!out.length || t - out[out.length - 1] > 0.25) && t + slice <= d.length / sr) out.push(Math.max(0, t - 0.006));
      armed = false;
    } else if (env[i] < top * 0.12) armed = true;
  }
  return out;
}

function setPos(panner, p, t) {
  if (panner.positionX) { panner.positionX.setValueAtTime(p.x, t); panner.positionY.setValueAtTime(p.y, t); panner.positionZ.setValueAtTime(p.z, t); }
  else panner.setPosition(p.x, p.y, p.z);
}
const _f = new THREE.Vector3(), _u = new THREE.Vector3();
