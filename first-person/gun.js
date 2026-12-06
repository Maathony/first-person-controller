// The gun and the player's arms, drawn in their own scene over the world so they never poke through a wall.
//
// The gun's place in front of the eye is a base pose (at the hip, at the sights, sprinting) with motion layered on top:
// a slow idle drift and breathing, a bob in step with the footsteps, a trail behind fast turns, recoil on springs, and
// the reload, played from keyed curves. At the sights the gun is turned and moved so its sight line runs down the middle
// of the screen. Each arm is two bones solved every frame, from a shoulder that rides with the camera to a hand held on
// the gun, so the elbows give as the gun kicks and sways. The hand holds come from assets/models/arm-poses.json.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;

// Every number of the gun. Positions are metres and turns radians, in the camera's space: x right, y up, -z ahead.
export const GUN = {
  rpm: 600,
  magSize: 32,
  reserve: 192, // rounds carried besides the magazine
  damage: 24,
  range: 250, // metres
  tracerEvery: 3, // one round in this many draws a tracer
  // how far rounds stray, in degrees: from the hip, at the sights, added per round, the most, how fast it closes back
  // (per second), and extra while moving at run speed or in the air
  spread: { hip: 2.2, ads: 0.25, perShot: 0.32, max: 4.4, decay: 6, move: 1.6, air: 3.5 },
  // the view climbs each round (radians) and most of it comes back after the burst (recover, at recoverSpeed a second);
  // first = the first round climbs this much more; rise = seconds to put a round's climb on; view = the kick seen in the
  // view (pitch, yaw, roll, radians a second); the gun itself kicks back and up on springs (kickBack, kickUp, roll, at freq
  // Hz and damping); push = back and up and muzzle-up added to slow springs every round, so a burst leans the gun back
  recoil: { pitch: 0.0068, yaw: 0.0024, recover: 0.6, recoverSpeed: 7, first: 1.25, rise: 0.022, view: [0.42, 0.1, 0.12],
    kickBack: 0.016, kickUp: 0.0055, roll: 0.03, freq: 10, damping: 0.4, push: [0.43, 0.1, 0.012] },
  adsTime: 0.2, // seconds to the sights
  adsFov: 0.8, // the world's view narrows to this share at the sights
  adsMove: 0.7, // walking speed at the sights
  adsSensitivity: 0.75, // mouse speed at the sights
  viewFov: 54, // the gun's own camera, narrower than the world's so the gun isn't stretched
  eyeRelief: 0.16, // metres from the eye to the rear sight at the sights
  hipPos: [0.14, -0.118, -0.45], hipRot: [-0.04, 0.082, -0.13],
  sprintPos: [0.1, -0.11, -0.38], sprintRot: [-0.18, 0.7, 0.3],
  shoulderFollow: 0.95, // the shoulders go this much of the way with the gun when it leaves the hip
  reload: { tactical: 2.1, empty: 2.6 }, // seconds
  pouch: [-0.17, -0.5, 0.02], // where the left hand fetches a magazine, off screen at the belt
  flash: { light: 45, range: 9, colour: '#ffb66e', size: 0.13 }, // muzzle flash: candela at its peak, metres, metres across
  files: { gun: 'assets/models/smg.glb', arm: 'assets/models/arm.glb', poses: 'assets/models/arm-poses.json' },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (current, target, rate, dt) => target + (current - target) * Math.exp(-rate * dt);
const smoothstep5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rand = () => Math.random() * 2 - 1;

// A spring pulled towards a target, solved implicitly: a stiff one stays steady at any frame rate, and it sheds a little
// energy each step, which keeps the gun's bounce short.
class SoftSpring {
  constructor(freq, damping) { this.freq = freq; this.damping = damping; this.value = 0; this.velocity = 0; }
  impulse(v) { this.velocity += v; }
  step(dt, target = 0) {
    const w = TAU * this.freq;
    this.velocity = (this.velocity + w * w * dt * (target - this.value)) / (1 + 2 * this.damping * w * dt + w * w * dt * dt);
    this.value += this.velocity * dt;
    return this.value;
  }
  reset() { this.value = this.velocity = 0; }
}

// three of them, for x, y and z
class SpringXYZ {
  constructor(freq, damping) { this.s = [0, 1, 2].map(() => new SoftSpring(freq, damping)); }
  tune(freq, damping) { for (const s of this.s) { s.freq = freq; s.damping = damping; } }
  impulse(x, y, z) { this.s[0].impulse(x); this.s[1].impulse(y); this.s[2].impulse(z); }
  step(dt, x = 0, y = 0, z = 0) { this.s[0].step(dt, x); this.s[1].step(dt, y); this.s[2].step(dt, z); }
  reset() { for (const s of this.s) s.reset(); }
  get x() { return this.s[0].value; } get y() { return this.s[1].value; } get z() { return this.s[2].value; }
}

// an idle drift that never visibly repeats: a few sines at rates that don't line up
function drift(t, a, b, c) { return Math.sin(t * a) * 0.5 + Math.sin(t * b + 1.3) * 0.3 + Math.sin(t * c + 0.4) * 0.2; }

// Blender's gun space (bore along -Y, the shooter's right -X, up +Z) to the rig's (bore along -Z, right +X, up +Y). It's
// its own inverse. FROM_GLTF takes a glTF part's own axes back to Blender's. MIRROR_X flips an arm to the left side.
const BLENDER_TO_RIG = new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
const FROM_GLTF = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
const MIRROR_X = new THREE.Matrix4().makeScale(-1, 1, 1);

// a keyed curve [[time, value], ...]: eased between keys; value a number or an array
function curve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t > keys[i][0]) continue;
    const [t0, a] = keys[i - 1], [t1, b] = keys[i], k = smoothstep5((t - t0) / (t1 - t0));
    return Array.isArray(a) ? a.map((v, j) => lerp(v, b[j], k)) : lerp(a, b, k);
  }
  return keys[keys.length - 1][1];
}
// a key that switches rather than eases: the last value at or before t
function held(keys, t) {
  let v = keys[0][1];
  for (const [kt, kv] of keys) if (kt <= t) v = kv;
  return v;
}

// The two reloads, made to match the hand poses. rig = an offset to the gun's pose [x, y, z, turn x, y, z]; places = the
// left hand's stops by name (grip: the fore-end; mag: on the magazine, which slides with the mag key; pouch: at the belt;
// knob: on the charging knob, riding back with pull); hand = a position along those stops; carry = the magazine is in
// the left hand; show = it is drawn; drop = the old one is let go and falls. Tactical: the magazine is swapped at the
// pouch. Empty: the old one is dropped, a fresh one fetched and seated, then the knob pulled.
function reloadClip(empty) {
  const Z = [0, 0, 0, 0, 0, 0], A = [-0.06, 0.065, 0.045, 0.1, 0.2, -0.62]; // the magazine well turned to the left hand
  const add = (o, d) => o.map((v, i) => v + (d[i] || 0));
  const away = add(A, [0.012, -0.014, 0.012, -0.03, -0.02, 0.1]); // lower and level a little while the hand is gone
  if (!empty) {
    const d = GUN.reload.tactical;
    return {
      duration: d, places: ['grip', 'mag', 'pouch', 'mag', 'grip'],
      rig: [[0, Z], [0.3, A], [0.55, add(A, [0, -0.007, 0, -0.035])], [0.95, away], [1.38, A], [1.49, add(A, [0, 0.009, -0.004, 0.04])],
        [1.62, A], [1.95, [-0.012, 0.012, 0.01, 0.03, 0.04, -0.12]], [d, Z]],
      hand: [[0, 0], [0.3, 1], [0.55, 1], [0.9, 2], [1.04, 2], [1.38, 3], [1.58, 3], [1.98, 4]],
      mag: [[0, 0], [0.36, 0], [0.55, 0.45], [1.38, 0.45], [1.49, 0]],
      carry: [[0, 0], [0.55, 1], [1.38, 0]], show: [[0, 1]],
      bolt: [[0, 0]], sounds: [[0.4, 'mag-out'], [1.47, 'mag-in']], refill: 1.49,
    };
  }
  const d = GUN.reload.empty;
  return {
    duration: d, places: ['grip', 'mag', 'pouch', 'mag', 'knob', 'grip'],
    rig: [[0, Z], [0.25, A], [0.4, add(A, [0.004, -0.01, 0, -0.06, 0, 0.03])], [0.85, away], [1.24, A], [1.35, add(A, [0, 0.009, -0.004, 0.04])],
      [1.45, A], [1.62, [-0.01, 0, 0.01, 0.06, 0.05, -0.18]], [1.84, [-0.01, 0, 0.026, 0.085, 0.05, -0.25]],
      [1.94, [-0.008, -0.004, 0.002, 0.045, 0.04, -0.15]], [2.15, [-0.004, -0.004, 0.004, 0.02, 0.02, -0.05]], [d, Z]],
    hand: [[0, 0], [0.25, 1], [0.33, 1], [0.7, 2], [0.86, 2], [1.24, 3], [1.4, 3], [1.62, 4], [1.9, 4], [2.34, 5]],
    mag: [[0, 0], [0.26, 0], [0.33, 0.12], [0.8, 0.5], [1.24, 0.5], [1.35, 0]],
    drop: 0.33, show: [[0, 1], [0.33, 0], [0.8, 1]], carry: [[0, 0], [0.8, 1], [1.24, 0]],
    pull: [[0, 0], [1.66, 0], [1.84, 1]], release: 1.87,
    bolt: [[0, 0], [1.66, 0], [1.84, 1], [1.87, 1], [1.93, 0]],
    sounds: [[0.28, 'mag-out'], [1.33, 'mag-in'], [1.66, 'bolt']], refill: 1.35,
  };
}

// ---- the muzzle flash's pictures, drawn once ---------------------------------------------------------------------

// four soft stars of light side by side, each with four to eight prongs
function starSheet() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  for (let k = 0; k < 4; k++) {
    g.save(); g.translate(k * 128, 0);
    g.beginPath(); g.rect(0, 0, 128, 128); g.clip();
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,240,1)'); r.addColorStop(0.12, 'rgba(255,220,150,0.85)'); r.addColorStop(0.32, 'rgba(255,140,50,0.12)'); r.addColorStop(1, 'rgba(255,100,20,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    g.globalCompositeOperation = 'lighter';
    const prongs = 4 + k + Math.floor(Math.random() * 2);
    for (let i = 0; i < prongs; i++) {
      const a = (i / prongs) * TAU + Math.random() * 0.5, w = 3 + Math.random() * 4;
      g.save(); g.translate(64, 64); g.rotate(a);
      const s = g.createLinearGradient(0, 0, 60, 0);
      s.addColorStop(0, 'rgba(255,230,170,0.8)'); s.addColorStop(1, 'rgba(255,150,60,0)');
      g.fillStyle = s; g.beginPath(); g.moveTo(0, -w); g.lineTo(60 * (0.45 + Math.random() * 0.55), rand() * 3); g.lineTo(0, w); g.fill();
      g.restore();
    }
    g.restore();
  }
  return sheetTexture(c);
}
// four flames seen from the side: bright at the muzzle, ragged towards the tip
function flameSheet() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  for (let k = 0; k < 4; k++) {
    g.save(); g.translate(k * 128, 0);
    g.beginPath(); g.rect(0, 0, 128, 64); g.clip();
    const reach = 80 + Math.random() * 35, spread = 0.1 + Math.random() * 0.14;
    for (let i = 0; i < 26; i++) {
      const x = Math.random() ** 1.6 * reach, y = 32 + rand() * (4 + x * spread), r = 16 - x * 0.11;
      const grad = g.createRadialGradient(x, y, 0, x, y, Math.max(3, r));
      grad.addColorStop(0, `rgba(255,${Math.round(200 - x)},${Math.round(110 - x * 0.6)},${0.55 - x / 260})`); grad.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = grad; g.fillRect(0, 0, 128, 64);
    }
    g.restore();
  }
  return sheetTexture(c);
}
function sheetTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.x = 0.25;
  return t;
}
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
// the flash's three frames: white-hot; bigger, broken up and orange; a dull red ghost
const FLASH_FRAMES = [
  { size: 1.6, length: 1, alpha: 1, colour: [5, 3.3, 1.7], light: 1, glow: 0.6 },
  { size: 1.8, length: 1.35, alpha: 0.75, colour: [4.6, 2.4, 0.9], light: 0.5, glow: 0.38 },
  { size: 1.95, length: 1.5, alpha: 0.3, colour: [3.2, 1.2, 0.4], light: 0.15, glow: 0.12 },
];

// ---- the gun ----------------------------------------------------------------------------------------------------

export class Gun {
  /**
   * @param {object} args
   * @param {THREE.PerspectiveCamera} args.camera  the world camera
   * @param {THREE.Scene} args.scene  the world scene (the muzzle flash lights it; its environment lights the gun)
   * @param {object} args.player  the FirstPersonController
   * @param {THREE.DirectionalLight} [args.sun]  the world's sun, copied onto the gun
   * @param {string} [args.base]  where assets/ is, relative to the page
   */
  constructor({ camera, scene, player, sun = null, base = './' }) {
    Object.assign(this, { camera, worldScene: scene, player, sun, base });
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(GUN.viewFov, camera.aspect, 0.015, 30);
    this.anchor = new THREE.Object3D(); // follows the world camera, so the gun is lit from the world's real directions
    this.rig = new THREE.Object3D(); // the gun's pose in front of the eye: every layer is written here
    this.rig.matrixAutoUpdate = false;
    this.anchor.add(this.rig);
    this.viewScene.add(this.anchor);

    this.sunLight = new THREE.DirectionalLight('#ffffff', 0);
    this.viewScene.add(this.sunLight, this.sunLight.target);
    this.fill = new THREE.HemisphereLight('#dfe9ff', '#5a5040', 0.6);
    this.viewScene.add(this.fill);
    this.flashLight = new THREE.PointLight(GUN.flash.colour, 0, 2.5, 2); // lights the gun and hands
    this.viewScene.add(this.flashLight);
    this.worldFlash = new THREE.PointLight(GUN.flash.colour, 0, GUN.flash.range, 2); // lights the world round you
    scene.add(this.worldFlash);

    // what other code reads or sets
    this.ammo = GUN.magSize;
    this.reserve = GUN.reserve;
    this.trigger = false; // held
    this.aim = false; // held
    this.queued = 0; // a click fires even if the button is up again before the gun can (seconds it's kept)
    this.lowered = false; // dead or in a menu: the gun drops out of sight and can't fire
    this.spread = GUN.spread.hip; // degrees, for the crosshair
    this.ads = 0; // 0 at the hip .. 1 at the sights
    this.sprintT = 0; // 0 .. 1 in the sprint pose
    this.onShot = null; // (origin, direction, tracer, muzzle) => void: you work out what it hit
    this.onSound = null; // (name, options) => void
    this.fx = null; // the Effects, for cases, barrel smoke and sparks

    this.cool = 0;
    this.shotsInBurst = 0;
    this.shotCount = 0;
    this.sinceShot = 10;
    this.clip = null; // the reload playing
    this.clipT = 0;
    this.adsT = 0; this.downT = 0; this.idleT = 0;
    this.lag = new SpringXYZ(5.4, 0.46);
    this.lagTurn = new SpringXYZ(6.2, 0.42);
    this.kickMove = new SpringXYZ(GUN.recoil.freq, GUN.recoil.damping);
    this.kickTurn = new SpringXYZ(GUN.recoil.freq, GUN.recoil.damping);
    this.settle = new SpringXYZ(2.2, 0.7);
    this.push = new SpringXYZ(3, 0.9);
    this.landing = new SoftSpring(7.5, 0.55);
    this.turnRate = { yaw: 0, pitch: 0 };
    this.lastYaw = null; this.lastPitch = 0;
    this.toRecover = { pitch: 0, yaw: 0 }; // view climb still to come back down
    this.toClimb = { pitch: 0, yaw: 0 }; // view climb still to put on (over a few frames: recoil.rise)
    this.viewWas = null; // the view as the gun left it last frame (what changed since is the player's own mouse)
    this.boltCycle = 0;
    this.flashT = 0;
  }

  get reloading() { return !!this.clip; }
  get magSize() { return GUN.magSize; }
  get canReload() { return !this.clip && this.ammo < GUN.magSize && this.reserve > 0 && !this.lowered; }

  async load() {
    const loader = new GLTFLoader(), url = (f) => new URL(f, new URL(this.base, location.href)).href;
    const [gun, arm, poses] = await Promise.all([
      loader.loadAsync(url(GUN.files.gun)),
      loader.loadAsync(url(GUN.files.arm)),
      fetch(url(GUN.files.poses)).then((r) => r.json()),
    ]);
    // the gun, turned round so its bore points down -z
    this.gunRoot = new THREE.Group();
    this.gunRoot.rotation.y = Math.PI;
    this.gunRoot.add(gun.scene);
    this.rig.add(this.gunRoot);
    const part = (name) => gun.scene.getObjectByName(name);
    this.parts = { muzzle: part('muzzle'), eject: part('eject'), magazine: part('magazine'), bolt: part('bolt'), sightRear: part('sight_rear'), sightFront: part('sight_front'), trigger: part('trigger') };
    this.triggerRest = this.parts.trigger ? this.parts.trigger.rotation.x : 0;
    this.squeeze = 0;
    this.magRest = this.parts.magazine.position.clone();
    this.magRestQ = this.parts.magazine.quaternion.clone();
    this.boltRest = this.parts.bolt.position.clone();

    // at the sights: the turn that lays the sight line along -z, and the move that puts the rear sight eyeRelief ahead
    this.gunRoot.updateMatrixWorld(true);
    const rear = this.rig.worldToLocal(this.parts.sightRear.getWorldPosition(new THREE.Vector3()));
    const front = this.rig.worldToLocal(this.parts.sightFront.getWorldPosition(new THREE.Vector3()));
    this.adsQuat = new THREE.Quaternion().setFromUnitVectors(front.clone().sub(rear).normalize(), new THREE.Vector3(0, 0, -1));
    this.adsPos = new THREE.Vector3(0, 0, -GUN.eyeRelief).sub(rear.applyQuaternion(this.adsQuat));

    // the arms
    this.bones = poses.hold.bones_m;
    this.arms = ['right', 'left'].map((side) => this.makeArm(cloneSkinned(arm.scene), side, poses));

    // the gun's fixed parts (about fifty small meshes) become one mesh per material; what moves stays as it is
    mergeFixed(gun.scene, ['magazine', 'bolt', 'muzzle', 'eject', 'rear_sight', 'rear_sight_leaf', 'trigger']);

    // where the magazine sits in the left hand, so it can travel to the pouch and back; and a copy of it, without its
    // rounds, that falls free when the old one is dropped on an empty reload
    this.anchor.updateMatrixWorld(true);
    const mag = this.parts.magazine, rigInv = new THREE.Matrix4().copy(this.rig.matrixWorld).invert();
    this.magInHand = this.arms[1].magHandRig.clone().invert().multiply(rigInv.clone().multiply(mag.matrixWorld));
    this.magParentInv = rigInv.clone().multiply(mag.parent.matrixWorld).invert();
    this.dropMag = mag.clone(true);
    this.dropMag.traverse((o) => { if (/rounds|bullets/.test(o.name)) o.visible = false; });
    this.dropMag.visible = false;
    this.dropV = new THREE.Vector3(); this.dropSpin = new THREE.Vector3(); this.dropT = 0;
    this.viewScene.add(this.dropMag);

    // the muzzle flash: a star facing down the bore, two crossed flames along it, and a glow round it
    const glowing = (map) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(4.5, 3, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const S = GUN.flash.size;
    const star = new THREE.Mesh(new THREE.PlaneGeometry(S, S), glowing(starSheet()));
    const flameGeo = new THREE.PlaneGeometry(S * 1.9, S * 0.9).translate(S * 0.95, 0, 0).rotateY(-Math.PI / 2);
    const flameA = glowing(flameSheet()), flameB = flameA.clone();
    flameB.map = flameA.map.clone();
    this.flash = new THREE.Group();
    this.flash.add(star, new THREE.Mesh(flameGeo, flameA), new THREE.Mesh(flameGeo.clone().rotateZ(Math.PI / 2), flameB));
    this.flashMats = [star.material, flameA, flameB];
    this.flashGlow = glowing(glowTexture());
    this.flash.add(new THREE.Mesh(new THREE.PlaneGeometry(S * 3.4, S * 3.4), this.flashGlow));
    this.flash.visible = false;
    this.parts.muzzle.add(this.flash);

    this.viewScene.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = o.receiveShadow = false; } });
  }

  // one arm: its sleeves and hand become loose parts of the rig, placed by solveArm() every frame
  makeArm(model, side, poses) {
    const left = side === 'left', hold = poses.hold[side], get = (n) => model.getObjectByName(n);
    const arm = { upper: get('upper_sleeve'), fore: get('forearm_sleeve'), hand: get('hand'), left, pole: new THREE.Vector3(...hold.pole) };
    for (const p of [arm.upper, arm.fore, arm.hand]) { p.removeFromParent(); p.matrixAutoUpdate = false; this.rig.add(p); }
    arm.poleReach = new THREE.Vector3(...poses['reload-1-hand-to-magazine'][side].pole); // the elbow while the hand reaches
    const place = (m) => { const o = { p: new THREE.Vector3(), q: new THREE.Quaternion() }; new THREE.Matrix4().set(...m.flat()).decompose(o.p, o.q, new THREE.Vector3()); return o; };
    arm.grip = place(hold.hand);
    arm.shoulderCam = new THREE.Vector3(...poses._notes.shoulders_camera_space[side]);
    arm.handM = new THREE.Matrix4(); arm.upperM = new THREE.Matrix4(); arm.foreM = new THREE.Matrix4();
    if (left) {
      const onMag = place(poses['reload-1-hand-to-magazine'].left.hand), onKnob = place(poses['reload-5-bolt-racked'].left.hand);
      arm.travel = poses._notes.bolt_travel_m ?? 0.085;
      arm.place = { grip: arm.grip, mag: onMag, pouch: onMag, knob: onKnob }; // at the pouch the hand keeps its magazine turn
      const magFingers = poses['reload-1-hand-to-magazine'].left;
      arm.fingersAt = { grip: hold, mag: magFingers, pouch: magFingers, knob: poses['reload-5-bolt-racked'].left };
      // the hand's matrix in the rig while it holds the seated magazine: the magazine rides in the hand from there
      arm.magHandRig = new THREE.Matrix4().copy(BLENDER_TO_RIG).multiply(MIRROR_X)
        .multiply(new THREE.Matrix4().compose(onMag.p, onMag.q, new THREE.Vector3(1, 1, 1))).multiply(FROM_GLTF);
    } else {
      arm.fingerSets = [hold, poses.fire.right, poses['reload-1-hand-to-magazine'].right]; // holding, squeezing, reloading
    }
    this.setFingers(arm, hold, true);
    return arm;
  }

  // the finger curls and thumb of a hold on an arm's hand; the fingers move there over a moment unless snap
  setFingers(arm, pose, snap = false) {
    const get = (n) => arm.hand.getObjectByName(n);
    arm.fingerTo = [];
    for (const [finger, curls] of Object.entries(pose.curls)) {
      curls.forEach((c, k) => arm.fingerTo.push([get(`${finger}_${k + 1}`), c * DEG, k ? 0 : (pose.splay?.[finger] || 0) * DEG]));
    }
    pose.thumb_curls.forEach((c, k) => arm.fingerTo.push([get(`thumb_${k + 1}`), c * DEG, 0]));
    const [w, x, y, z] = pose.thumb_base_quaternion_wxyz;
    arm.thumbBase = get('thumb_base');
    // a bone of the skinned glove keeps Blender's bone axes; a loose part has glTF's (y and z swapped)
    arm.thumbTo = arm.thumbBase.isBone ? new THREE.Quaternion(x, -y, -z, w) : new THREE.Quaternion(x, z, -y, w);
    if (snap) this.moveFingers(arm, 1);
  }

  moveFingers(arm, k) {
    arm.joints ||= new Map();
    for (const [part, x, y] of arm.fingerTo) {
      let j = arm.joints.get(part);
      if (!j) arm.joints.set(part, j = { rest: part.quaternion.clone(), x: 0, y: 0 });
      j.x = lerp(j.x, x, k); j.y = lerp(j.y, y, k);
      if (part.isBone) part.quaternion.copy(j.rest).multiply(_q2.setFromEuler(_e.set(j.x, 0, -j.y, 'XYZ')));
      else part.rotation.set(j.x, j.y, 0);
    }
    arm.thumbBase.quaternion.slerp(arm.thumbTo, k);
  }

  setAspect(aspect) { this.viewCamera.aspect = aspect; this.viewCamera.updateProjectionMatrix(); }

  // Draw the gun over the world's picture (call after rendering the world).
  render(renderer) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.viewScene, this.viewCamera);
    renderer.autoClear = autoClear;
  }

  reload() {
    if (!this.canReload) return false;
    this.clip = reloadClip(this.ammo === 0);
    this.clipT = 0;
    this.clipSound = 0;
    return true;
  }

  reset() {
    this.ammo = GUN.magSize; this.reserve = GUN.reserve; this.clip = null; this.trigger = this.aim = false; this.queued = 0;
    this.cool = 0; this.spread = GUN.spread.hip; this.viewWas = null;
    this.toRecover.pitch = this.toRecover.yaw = this.toClimb.pitch = this.toClimb.yaw = 0;
    for (const s of [this.lag, this.lagTurn, this.kickMove, this.kickTurn, this.settle, this.push]) s.reset();
    this.parts.magazine.position.copy(this.magRest); this.parts.magazine.quaternion.copy(this.magRestQ); this.parts.magazine.visible = true;
    this.dropMag.visible = false; this.dropT = 0;
  }

  // a landing: the gun dips (call from the controller's onLand)
  land(speed) { this.landing.impulse(clamp(speed * 0.45, 0.4, 3.4)); }

  // Every frame, after the controller has placed the camera.
  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    const pl = this.player, cam = this.camera;
    const speed = Math.hypot(pl.velocity.x, pl.velocity.z);
    this.anchor.position.copy(cam.position); this.anchor.quaternion.copy(cam.quaternion);
    this.viewCamera.position.copy(cam.position); this.viewCamera.quaternion.copy(cam.quaternion);

    // how fast the view is turning, for the trail (smoothed and capped, so a teleport can't throw the gun away)
    _e.setFromQuaternion(cam.quaternion, 'YXZ');
    if (this.lastYaw !== null && dt > 1e-5) {
      this.turnRate.yaw = ease(this.turnRate.yaw, clamp(wrapAngle(_e.y - this.lastYaw) / dt, -9, 9), 18, dt);
      this.turnRate.pitch = ease(this.turnRate.pitch, clamp(wrapAngle(_e.x - this.lastPitch) / dt, -9, 9), 18, dt);
    }
    this.lastYaw = _e.y; this.lastPitch = _e.x;

    // blends: the sights are a straight ramp eased at both ends; the sprint and lowered poses ease in
    const wantAds = this.aim && !this.clip && !this.lowered && !pl.sprinting;
    this.adsT = clamp01(this.adsT + (wantAds ? 1 : -1.25) * dt / GUN.adsTime);
    const ads = this.ads = smoothstep5(this.adsT);
    this.sprintT = ease(this.sprintT, pl.sprinting && !this.clip ? 1 : 0, 9, dt);
    this.downT = ease(this.downT, this.lowered ? 1 : 0, 6, dt);

    this.updateFiring(dt, ads);
    this.updateClimb(dt);

    // ---- the pose: the base, then each layer added on ----
    const base = _v.set(...GUN.hipPos), baseQ = _q.setFromEuler(_e.set(...GUN.hipRot, 'XYZ'));
    if (this.sprintT > 1e-3) { base.lerp(_v2.set(...GUN.sprintPos), this.sprintT); baseQ.slerp(_q2.setFromEuler(_e.set(...GUN.sprintRot, 'XYZ')), this.sprintT); }
    if (ads > 1e-4) { base.lerp(this.adsPos, ads); baseQ.slerp(this.adsQuat, ads); }
    if (this.downT > 1e-3) { base.y -= 0.35 * this.downT; base.z += 0.1 * this.downT; baseQ.multiply(_q2.setFromEuler(_e.set(-0.7 * this.downT, 0, 0))); }
    const o = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }; // the layers' sum: position and turn

    // idle: a slow drift and breathing, much less at the sights
    this.idleT += dt;
    const t = this.idleT, idle = lerp(1, 0.22, ads) * lerp(1, 1.5, this.sprintT);
    const dx = drift(t, 0.41, 0.97, 2.03), dy = drift(t, 0.53, 1.11, 2.39), dz = drift(t, 0.37, 0.89, 1.73);
    const breath = Math.sin(t * 1.38) * 0.5 + Math.sin(t * 0.61 + 1.1) * 0.25;
    o.x += dx * 0.0075 * idle; o.y += (dy * 0.006 + breath * 0.0022) * idle; o.z += dz * 0.004 * idle;
    o.rx += (dy * 0.021 + breath * 0.006) * idle; o.ry += dx * 0.028 * idle; o.rz += dz * 0.017 * idle;

    // bob: a figure of eight on the controller's step beat, so the gun and the feet stay in time
    const bob = clamp01(speed / 4.2) * lerp(1, 0.28, ads) * (pl.grounded ? 1 : 0.25), bp = (pl.bobPhase ?? 0) - Math.PI / 4;
    o.x += Math.sin(bp) * 0.0165 * bob; o.y += (Math.abs(Math.cos(bp)) - 0.6) * 0.0125 * bob; o.z += Math.sin(bp * 2) * 0.0055 * bob;
    o.rz += Math.sin(bp) * 0.031 * bob; o.rx += Math.cos(bp * 2) * 0.014 * bob; o.ry += Math.sin(bp + 0.6) * 0.019 * bob;

    // trail: the gun lags a fast turn on a spring, overshoots a little and settles
    const trail = lerp(1, 0.42, ads), tr = this.turnRate;
    this.lag.step(dt, clamp(-tr.yaw * 0.019, -0.05, 0.05) * trail, clamp(tr.pitch * 0.014, -0.04, 0.04) * trail, clamp(-Math.abs(tr.yaw) * 0.006, -0.03, 0.03) * trail);
    this.lagTurn.step(dt, clamp(-tr.pitch * 0.075, -0.24, 0.24) * trail, clamp(tr.yaw * 0.085, -0.3, 0.3) * trail, clamp(-tr.yaw * 0.055, -0.2, 0.2) * trail);
    o.x += this.lag.x; o.y += this.lag.y; o.z += this.lag.z;
    o.rx += this.lagTurn.x; o.ry += this.lagTurn.y; o.rz += this.lagTurn.z;

    // recoil, and the slower lean back over a burst
    this.kickMove.step(dt); this.kickTurn.step(dt); this.settle.step(dt); this.push.step(dt);
    o.x += this.kickMove.x; o.y += this.kickMove.y + this.push.y; o.z += this.kickMove.z + this.push.z;
    o.rx += this.kickTurn.x + this.settle.y; o.ry += this.kickTurn.y + this.settle.x; o.rz += this.kickTurn.z + this.settle.z;

    // landing dip
    this.landing.step(dt);
    o.y -= this.landing.value * 0.014; o.rx -= this.landing.value * 0.05;

    const r = this.updateReload(dt, o);

    this.rig.position.set(base.x + o.x, base.y + o.y, base.z + o.z);
    this.rig.quaternion.copy(baseQ).multiply(_q2.setFromEuler(_e.set(o.rx, o.ry, o.rz, 'XYZ')));
    this.rig.updateMatrix();

    this.updateParts(dt, r);
    this.anchor.updateMatrixWorld(true);
    // the trigger and the finger on it
    const canFire = this.canFire();
    this.squeeze = ease(this.squeeze, this.trigger && canFire && this.ammo > 0 ? 1 : 0, 40, dt);
    if (this.parts.trigger) this.parts.trigger.rotation.x = this.triggerRest + 14 * DEG * this.squeeze;
    const lastPlace = this.clip ? this.clip.places.length - 1 : 3;
    for (const arm of this.arms) {
      const key = arm.left ? r.fingersAt : this.clip ? 2 : this.squeeze > 0.3 ? 1 : 0;
      if (arm.fingerKey !== key) { arm.fingerKey = key; this.setFingers(arm, arm.left ? arm.fingersAt[key] : arm.fingerSets[key]); }
      this.moveFingers(arm, 1 - Math.exp(-(arm.left ? 14 : 26) * dt));
      this.solveArm(arm, arm.left ? r.hand : 0, r.magDrop, r.pull, clamp01(Math.min(r.hand, lastPlace - r.hand)));
    }
    if (r.carry) { // the magazine in the left hand
      _m.multiplyMatrices(this.arms[1].hand.matrix, this.magInHand).premultiply(this.magParentInv);
      _m.decompose(this.parts.magazine.position, this.parts.magazine.quaternion, _s);
    }
    this.anchor.updateMatrixWorld(true);

    this.updateFlash(dt);
    this.fx?.gunSmoke(dt, this.toWorld(this.parts.muzzle.getWorldPosition(_v3)), this.trigger && canFire && this.ammo > 0);
    this.updateLight();
    this.viewWas = { pitch: pl.pitch, yaw: pl.yaw };
  }

  canFire() { return !this.lowered && !this.clip && this.sprintT < 0.35; }

  updateFiring(dt, ads) {
    this.sinceShot += dt;
    this.cool = Math.max(this.cool - dt, this.trigger ? -1 : 0);
    if ((this.trigger || this.queued > 0) && this.canFire()) {
      if (this.ammo <= 0) {
        if (!this.dryClicked) { this.onSound?.('dry-fire'); this.dryClicked = true; setTimeout(() => this.reload(), 250); }
        this.queued = 0;
      } else {
        while (this.cool <= 0 && this.ammo > 0) { this.fire(ads); this.cool += 60 / GUN.rpm; this.queued = 0; if (!this.trigger) break; }
      }
    }
    this.queued = Math.max(0, this.queued - dt);
    if (!this.trigger && !this.queued) { this.shotsInBurst = 0; this.dryClicked = false; }
    // the spread closes back to its resting size: wider moving or in the air, tight at the sights
    const S = GUN.spread, speed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
    const rest = lerp(S.hip, S.ads, ads) + (this.player.grounded ? clamp01(speed / 4.57) * S.move * (1 - ads * 0.7) : S.air);
    this.spread = Math.max(rest, ease(this.spread, rest, S.decay, dt));
  }

  // The view climb goes on over a few frames, and comes back down after the burst. What the player pulled down against
  // it since last frame isn't given back, so fighting the recoil doesn't leave the view at the floor.
  updateClimb(dt) {
    const pl = this.player, back = this.toRecover, todo = this.toClimb, R = GUN.recoil;
    if (this.viewWas) {
      const own = pl.pitch - this.viewWas.pitch, ownYaw = wrapAngle(pl.yaw - this.viewWas.yaw);
      if (own < 0 && back.pitch > 0) back.pitch = Math.max(0, back.pitch + own);
      if (ownYaw * back.yaw < 0) back.yaw = Math.abs(ownYaw) > Math.abs(back.yaw) ? 0 : back.yaw + ownYaw;
    }
    const k = 1 - Math.exp(-dt / R.rise), cp = todo.pitch * k, cy = todo.yaw * k;
    pl.turn(-cy, -cp); todo.pitch -= cp; todo.yaw -= cy;
    if (this.sinceShot > 0.12) {
      const k2 = 1 - Math.exp(-R.recoverSpeed * dt), dp = back.pitch * k2, dy = back.yaw * k2;
      pl.turn(dy, dp); back.pitch -= dp; back.yaw -= dy;
    }
  }

  // the reload: adds its offset to the pose and says where the left hand, the magazine and the bolt are
  updateReload(dt, o) {
    const r = { hand: 0, magDrop: 0, bolt: 0, pull: 0, carry: 0, show: 1, fingersAt: 'grip' };
    const c = this.clip;
    if (!c) return r;
    this.clipT += dt;
    const t = Math.min(this.clipT, c.duration), off = curve(c.rig, t);
    o.x += off[0]; o.y += off[1]; o.z += off[2]; o.rx += off[3]; o.ry += off[4]; o.rz += off[5];
    r.hand = curve(c.hand, t); r.magDrop = curve(c.mag, t); r.bolt = curve(c.bolt, t);
    if (c.pull) r.pull = curve(c.pull, t);
    r.carry = held(c.carry, t); r.show = held(c.show, t);
    r.fingersAt = c.release != null && t >= c.release ? 'grip' : c.places[Math.round(r.hand)];
    if (c.drop != null && !c.dropped && t >= c.drop) { // the old magazine let go: a copy falls out of the bottom of the screen
      c.dropped = true;
      this.parts.magazine.matrixWorld.decompose(this.dropMag.position, this.dropMag.quaternion, this.dropMag.scale);
      this.dropV.set(-0.12, -0.05, 0.04).applyQuaternion(this.camera.quaternion).add(this.player.velocity);
      this.dropSpin.set(rand() * 2.5, rand() * 1.5, -2 - Math.random() * 2);
      this.dropT = 0.9; this.dropMag.visible = true;
    }
    while (this.clipSound < c.sounds.length && c.sounds[this.clipSound][0] <= t) this.onSound?.(c.sounds[this.clipSound++][1]);
    if (!c.refilled && t >= c.refill) {
      c.refilled = true;
      const take = Math.min(GUN.magSize - this.ammo, this.reserve);
      this.ammo += take; this.reserve -= take;
    }
    if (this.clipT >= c.duration) { this.clip = null; return { hand: 0, magDrop: 0, bolt: 0, pull: 0, carry: 0, show: 1, fingersAt: 'grip' }; }
    return r;
  }

  // the magazine, the falling old one, and the bolt
  updateParts(dt, r) {
    const mag = this.parts.magazine;
    mag.position.copy(this.magRest);
    mag.position.y -= 0.22 * r.magDrop;
    mag.quaternion.copy(this.magRestQ);
    mag.visible = r.magDrop < 2.4 && !!r.show;
    if (this.dropT > 0) {
      this.dropT -= dt;
      this.dropV.y -= 6.5 * dt; // a little under real gravity, so the eye catches it
      this.dropMag.position.addScaledVector(this.dropV, dt);
      this.dropMag.rotation.x += this.dropSpin.x * dt; this.dropMag.rotation.y += this.dropSpin.y * dt; this.dropMag.rotation.z += this.dropSpin.z * dt;
      this.dropMag.visible = this.dropT > 0;
    }
    if (this.boltCycle > 0) this.boltCycle = Math.max(0, this.boltCycle - dt / Math.max(0.045, (60 / GUN.rpm) * 0.62));
    const stroke = this.boltCycle > 0.55 ? (1 - this.boltCycle) / 0.45 : this.boltCycle / 0.55;
    this.parts.bolt.position.copy(this.boltRest);
    this.parts.bolt.position.z -= 0.085 * Math.max(stroke * 0.9, r.bolt);
  }

  // Two bones from the shoulder to the hand, the elbow pushed towards the pole. blend: where the left hand is along the
  // reload's stops; pull: how far it has drawn the knob back; reach: 0 on the fore-end, 1 on the magazine or the knob.
  solveArm(arm, blend, magDrop, pull, reach) {
    let p = arm.grip.p, q = arm.grip.q;
    const stops = this.clip?.places;
    if (blend > 1e-3 && arm.place && stops) {
      const i = Math.min(Math.floor(blend), stops.length - 2), k = blend - i;
      const at = (name, out) => {
        if (name === 'pouch') { // a point fixed to the camera, brought into this frame's gun space
          out.set(...GUN.pouch).applyMatrix4(_m.copy(this.rig.matrix).invert()).applyMatrix4(BLENDER_TO_RIG);
          if (arm.left) out.x = -out.x;
          return out;
        }
        out.copy(arm.place[name].p);
        if (name === 'mag') out.z -= 0.22 * magDrop;
        if (name === 'knob') out.y -= arm.travel * (1 - pull);
        return out;
      };
      p = at(stops[i], _a).lerp(at(stops[i + 1], _b), k);
      q = _q3.copy(arm.place[stops[i]].q).slerp(arm.place[stops[i + 1]].q, k);
    }
    arm.handM.compose(p, q, ONE);
    // the shoulder rides with the camera, and goes most of the way with the gun when it leaves the hip
    const sh = _s.copy(arm.shoulderCam).addScaledVector(_c.copy(this.rig.position).sub(_d.set(...GUN.hipPos)), GUN.shoulderFollow);
    sh.applyMatrix4(_m.copy(this.rig.matrix).invert()).applyMatrix4(BLENDER_TO_RIG);
    if (arm.left) sh.x = -sh.x;
    // the elbow: where the two bones meet, on the side the pole points to
    const U = this.bones.upper, F = this.bones.forearm;
    const wrist = _w.setFromMatrixPosition(arm.handM), along = _d.subVectors(wrist, sh);
    const len = along.length(), d = Math.min(len, U + F - 0.002);
    along.divideScalar(len || 1);
    if (len > d) sh.addScaledVector(along, len - d); // out of reach: the shoulder gives, so the hand stays on the gun
    const a = (U * U - F * F + d * d) / (2 * d);
    const pole = reach > 1e-3 ? _c.copy(arm.pole).lerp(arm.poleReach, reach) : arm.pole;
    const out = _o.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
    const elbow = _el.copy(sh).addScaledVector(along, a).addScaledVector(out, Math.sqrt(Math.max(0, U * U - a * a)));
    boneMatrix(arm.foreM, elbow, wrist, _z.setFromMatrixColumn(arm.handM, 2));
    boneMatrix(arm.upperM, sh, elbow, _z.setFromMatrixColumn(arm.foreM, 2));
    for (const [obj, m] of [[arm.upper, arm.upperM], [arm.fore, arm.foreM], [arm.hand, arm.handM]]) {
      obj.matrix.copy(BLENDER_TO_RIG);
      if (arm.left) obj.matrix.multiply(MIRROR_X);
      obj.matrix.multiply(m).multiply(FROM_GLTF);
    }
  }

  fire(ads) {
    const R = GUN.recoil;
    this.ammo--;
    this.sinceShot = 0;
    const first = this.shotsInBurst === 0;
    this.shotsInBurst++;
    this.shotCount++;

    // where it goes: the middle of the screen, strayed inside the spread
    const cam = this.camera, dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const right = _a.set(1, 0, 0).applyQuaternion(cam.quaternion), up = _b.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const off = Math.tan(this.spread * DEG * Math.sqrt(Math.random())), ang = Math.random() * TAU;
    dir.addScaledVector(right, Math.cos(ang) * off).addScaledVector(up, Math.sin(ang) * off).normalize();
    this.spread = Math.min(GUN.spread.max + lerp(GUN.spread.hip, GUN.spread.ads, ads), this.spread + GUN.spread.perShot * lerp(1, 0.5, ads));

    // the view climbs in a pattern you can learn: up every round, drifting right over the first rounds and wandering back
    const n = this.shotsInBurst, wander = 0.35 + 0.65 * Math.sin(n * 0.45 - 0.6);
    const climb = R.pitch * (first ? R.first : 1) * lerp(1, 0.7, ads) * (0.9 + Math.random() * 0.2);
    const side = -R.yaw * (wander + rand() * 0.3) * lerp(1, 0.7, ads);
    this.toClimb.pitch += climb; this.toClimb.yaw += side;
    this.toRecover.pitch += climb * R.recover; this.toRecover.yaw += side * R.recover;
    const vk = lerp(1, 0.6, ads) * (first ? 1.2 : 1) * (0.85 + Math.random() * 0.3);
    this.player.kick?.(R.view[0] * vk, R.view[1] * rand() * vk, R.view[2] * rand() * vk);
    // the gun kicks on its springs
    const scale = lerp(1, 0.54, ads) * (first ? 1.18 : 1), jitter = 0.86 + Math.random() * 0.3;
    const wMove = TAU * R.freq, wTurn = TAU * R.freq * 0.92;
    this.kickMove.tune(R.freq, R.damping); this.kickTurn.tune(R.freq * 0.92, R.damping);
    this.kickMove.impulse(rand() * R.kickBack * 0.2 * scale * wMove, R.kickUp * scale * jitter * wMove, R.kickBack * scale * jitter * wMove);
    this.kickTurn.impulse((climb * 5.5 + R.pitch * 1.4) * scale * jitter * wTurn, (-side * 4.5 - rand() * R.yaw * 0.8) * scale * wTurn, (rand() * 0.4 + 0.6) * R.roll * scale * wTurn);
    const wSettle = TAU * this.settle.s[0].freq, P = R.push;
    this.settle.impulse(rand() * 0.0012 * scale * wSettle, P[2] * scale * wSettle, rand() * 0.003 * scale * wSettle);
    this.push.impulse(0, P[1] * scale, P[0] * scale);
    this.boltCycle = 1;

    // each round its own flash: size, flicker, flame lengths, which star and flames, and how many flames
    this.flashT = 0.05; this.flashFrame = -1;
    this.flashSize = 0.8 + Math.random() * 0.5; this.flashFlicker = 0.8 + Math.random() * 0.4;
    this.flameLen = [0.7 + Math.random() * 0.7, 0.7 + Math.random() * 0.7];
    this.flash.rotation.z = Math.random() * TAU;
    for (const m of this.flashMats) m.map.offset.x = Math.floor(Math.random() * 4) * 0.25;
    const flames = Math.random();
    this.flash.children[1].visible = flames > 0.12; this.flash.children[2].visible = flames > 0.4;
    this.onSound?.('gun-shot', { rate: 0.95 + Math.random() * 0.1 });

    this.anchor.updateMatrixWorld(true);
    if (this.fx) { // a spent case thrown out of the port, into the world
      const p = this.toWorld(this.parts.eject.getWorldPosition(new THREE.Vector3()));
      const eye = cam.position, d = p.distanceTo(eye);
      if (d < 0.42) p.sub(eye).multiplyScalar(0.42 / Math.max(d, 0.01)).add(eye); // at the sights: start further out, not in the face
      this.fx.shell(p, _c.set(1.5 + Math.random() * 0.6 + ads * 1.6, 1.3 + Math.random() * 0.5, 0.3 + Math.random() * 0.3).applyQuaternion(cam.quaternion).add(this.player.velocity));
    }
    const muzzle = this.toWorld(this.parts.muzzle.getWorldPosition(new THREE.Vector3()));
    this.fx?.gunShot(muzzle, dir);
    this.onShot?.(cam.position.clone(), dir, this.shotCount % GUN.tracerEvery === 0, muzzle);
  }

  // A point on the drawn gun moved to where the world camera sees it: the gun's camera is narrower, so its parts sit
  // nearer the middle of the screen than the same point in the world. Tracers, cases and smoke start from here.
  toWorld(p) {
    const cam = this.camera;
    p.applyMatrix4(cam.matrixWorldInverse);
    const k = Math.tan(cam.fov * DEG / 2) / Math.tan(this.viewCamera.fov * DEG / 2);
    p.x *= k; p.y *= k;
    return p.applyMatrix4(cam.matrixWorld);
  }

  // the flash's three frames, lighting the gun, the hands and the world round you
  updateFlash(dt) {
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0;
    let f = 0;
    if (this.flash.visible) {
      const frame = Math.min(2, Math.floor((0.05 - this.flashT) / 0.0167));
      if (frame !== this.flashFrame) {
        this.flashFrame = frame;
        const L = FLASH_FRAMES[frame];
        this.flash.scale.setScalar(this.flashSize * L.size);
        for (let i = 1; i < 3; i++) this.flash.children[i].scale.set(1, 1, L.length * this.flameLen[i - 1]);
        for (const m of this.flashMats) { m.opacity = L.alpha; m.color.setRGB(...L.colour); }
        this.flashGlow.opacity = L.glow; this.flashGlow.color.setRGB(L.colour[0] * 0.4, L.colour[1] * 0.4, L.colour[2] * 0.4);
        if (frame === 1) this.flashMats[0].map.offset.x = (this.flashMats[0].map.offset.x + 0.25 * (1 + Math.floor(Math.random() * 3))) % 1;
      }
      f = FLASH_FRAMES[frame].light * this.flashFlicker;
    }
    this.flashLight.intensity = 2.4 * f;
    this.worldFlash.intensity = GUN.flash.light * f;
    if (f > 0) { this.parts.muzzle.getWorldPosition(this.flashLight.position); this.worldFlash.position.copy(this.flashLight.position); }
  }

  // the gun is lit like the world: its sun from the same side, and the world's environment
  updateLight() {
    this.viewScene.environment = this.worldScene.environment;
    this.viewScene.environmentIntensity = this.worldScene.environmentIntensity ?? 1;
    if (!this.sun) return;
    this.sunLight.color.copy(this.sun.color);
    this.sunLight.intensity = this.sun.intensity;
    _a.subVectors(this.sun.position, this.sun.target.position).normalize();
    this.sunLight.position.copy(this.camera.position).add(_a);
    this.sunLight.target.position.copy(this.camera.position);
    this.sunLight.target.updateMatrixWorld();
  }
}

// Join a model's meshes that share a material into one mesh each, leaving out the parts named in keep (and all below them).
function mergeFixed(root, keep) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert(), groups = new Map();
  const kept = (o) => { for (; o && o !== root; o = o.parent) if (keep.includes(o.name)) return true; return false; };
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.children.length || Array.isArray(o.material) || o.geometry.morphAttributes.position || kept(o)) return;
    const m = new THREE.Matrix4().multiplyMatrices(toRoot, o.matrixWorld);
    if (m.determinant() < 0) return; // a mirrored part: left alone
    const key = `${o.material.uuid}|${Object.keys(o.geometry.attributes).sort()}|${o.geometry.index ? 'indexed' : ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ o, m });
  });
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geometry = mergeGeometries(list.map(({ o, m }) => o.geometry.clone().applyMatrix4(m)), false);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, list[0].o.material);
    for (const { o } of list) o.removeFromParent();
    root.add(mesh);
  }
}

// a part's matrix whose +y points back from `toward` to its origin, with z kept near zLike
function boneMatrix(out, origin, toward, zLike) {
  const y = _y.subVectors(origin, toward).normalize();
  const z = _zz.copy(zLike).addScaledVector(y, -zLike.dot(y)).normalize();
  const x = _x.crossVectors(y, z);
  return out.makeBasis(x, y, z).setPosition(origin);
}

const ONE = new THREE.Vector3(1, 1, 1);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _c = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _w = new THREE.Vector3(), _o = new THREE.Vector3();
const _el = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _zz = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _e = new THREE.Euler(), _m = new THREE.Matrix4();
