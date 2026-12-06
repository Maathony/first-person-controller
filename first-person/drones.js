// The Test Site's hover drones, as sentries: each one hovers and bobs about its own spot, drifting a little. When it sees
// you its eye goes red and a laser shows where its gun points; it charges, then fires three-round bursts. Its gun turns
// at a limited speed, so moving across it and breaking line of sight with cover works. Shoot it enough and it drops out
// of the air, then comes back a while later.
//
//   const drones = new Drones({ RAPIER, world, scene, player, shooter });
//   await drones.load();
//   drones.add(new THREE.Vector3(x, 0, z), yaw); // the floor below where it hovers
//   shooter.onHit = (collider) => drones.hit(collider);
//   // every frame, after player.update(dt):
//   drones.update(dt);
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DRONE = {
  file: 'assets/models/drone.glb',
  scale: 1.5, // the Test Site's size
  height: 2.6, // metres up it hovers (its middle)
  drift: 1.4, bob: 0.25, // metres it wanders about its spot, and up and down
  range: 34, // metres it can see and hit you from
  aim: 3.3, pitchRate: 2.3, // how fast its gun turns left-right and up-down (radians a second)
  turn: 1.2, // how fast its body comes round to face you
  charge: 0.8, // seconds of seeing you, laser on, before each burst
  burst: 3, gap: 0.1, rest: 1.6, // rounds a burst, seconds between them, seconds between bursts
  spread: 0.03, // radians of scatter
  damage: 7, // health a round that hits takes off you
  health: 10, // rounds of yours it takes
  back: 10, // seconds before a downed drone is back
  radius: 0.42, // the ball a round has to cross to hit it (times scale)
  tracer: [12, 3.4, 0.8], // its rounds' streak colour (bright, so it glows)
};

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (a, b, step) => a + THREE.MathUtils.clamp(wrap(b - a), -step, step);
const Y = new THREE.Vector3(0, 1, 0);

// Join the meshes that never move into one per material, so a drone is a handful of draws, not two hundred.
function mergeStill(root, moving) {
  root.updateMatrixWorld(true);
  const keep = (o) => o === root || moving.has(o.name);
  const groups = new Map(), meshes = [], m4 = new THREE.Matrix4();
  root.traverse((o) => { if (o.isMesh && !keep(o) && !o.children.length) meshes.push(o); });
  for (const m of meshes) {
    let owner = m.parent;
    while (!keep(owner)) owner = owner.parent;
    m4.copy(owner.matrixWorld).invert().multiply(m.matrixWorld);
    const g = m.geometry.clone().applyMatrix4(m4);
    if (m4.determinant() < 0 && g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } }
    const key = `${owner.uuid}|${m.material.uuid}|${Object.keys(g.attributes).sort()}|${!!g.index}`;
    if (!groups.has(key)) groups.set(key, { owner, material: m.material, parts: [] });
    groups.get(key).parts.push(g);
    m.removeFromParent();
  }
  for (const { owner, material, parts } of groups.values()) {
    const geo = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
    if (geo) owner.add(new THREE.Mesh(geo, material));
  }
}

export class Drones {
  /** @param {{ RAPIER, world, scene: THREE.Scene, player, shooter, base?: string }} args  shooter: the Shooter */
  constructor({ RAPIER, world, scene, player, shooter, base = './' }) {
    Object.assign(this, { RAPIER, world, scene, player, shooter, base });
    this.list = [];
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.laserMat = new THREE.MeshBasicMaterial({ color: '#ff3020', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    this.laserGeo = new THREE.BoxGeometry(0.012, 0.012, 1).translate(0, 0, 0.5);
    this.time = 0;
  }

  async load() {
    const gltf = await new GLTFLoader().loadAsync(new URL(DRONE.file, new URL(this.base, location.href)).href);
    this.clips = gltf.animations;
    const moving = new Set(['turret_yaw', 'gun_pitch', 'muzzle']);
    for (const clip of this.clips) for (const t of clip.tracks) moving.add(t.name.split('.')[0]);
    mergeStill(gltf.scene, moving);
    gltf.scene.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    this.template = gltf.scene;
  }

  // a drone hovering over `at` (the floor below its spot), facing yaw (radians; 0 faces +Z)
  add(at, yaw = 0) {
    const object = new THREE.Group(), model = this.template.clone(true);
    object.scale.setScalar(DRONE.scale);
    object.rotation.order = 'YXZ';
    object.add(model);
    const eyeMat = [];
    model.traverse((o) => { if (o.isMesh && o.material.name === 'robot eye') { o.material = o.material.clone(); eyeMat.push(o.material); } });
    const mixer = new THREE.AnimationMixer(model), clip = (name) => this.clips.find((c) => c.name === name);
    const action = (name, once) => {
      const a = clip(name) && mixer.clipAction(clip(name));
      if (a && once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = name === 'death'; } // (only death holds its last pose)
      return a;
    };
    const turret = model.getObjectByName('turret_yaw'), pitch = model.getObjectByName('gun_pitch'), muzzle = model.getObjectByName('muzzle');
    const laser = new THREE.Mesh(this.laserGeo, this.laserMat);
    laser.visible = false; laser.frustumCulled = false;
    this.scene.add(object, laser);
    const body = this.world.createRigidBody(this.RAPIER.RigidBodyDesc.kinematicPositionBased());
    const collider = this.world.createCollider(this.RAPIER.ColliderDesc.ball(DRONE.radius * DRONE.scale), body);
    const d = {
      object, model, mixer, eyeMat, eyeColour: eyeMat[0]?.emissive.clone(), eyeBase: eyeMat[0]?.emissiveIntensity ?? 1, turret, pitch, muzzle, laser, body, collider,
      turretRest: turret.quaternion.clone(), pitchRest: pitch.quaternion.clone(),
      actions: { bob: action('bob'), idle: action('idle'), alert: action('alert', true), fire: action('fire', true), hit: action('hit', true), death: action('death', true) },
      home: new THREE.Vector3(at.x, at.y + DRONE.height, at.z), homeYaw: yaw, phase: Math.random() * 100,
    };
    d.actions.bob?.play();
    d.actions.idle?.play();
    if (d.actions.idle) d.actions.idle.time = Math.random() * 4;
    this.reset1(d);
    this.list.push(d);
    return d;
  }

  reset1(d) {
    Object.assign(d, { health: DRONE.health, down: 0, falling: false, vy: 0, seen: 0, sees: false, gunYaw: 0, gunPitch: 0.09, yaw: d.homeYaw, charge: 0, left: 0, next: 0, cool: 0 });
    d.actions.death?.stop();
    for (const m of d.eyeMat) m.emissiveIntensity = d.eyeBase;
    d.object.position.copy(d.home);
    d.object.rotation.set(0, d.yaw, 0);
    d.laser.visible = false;
  }

  // a round of yours hit a collider: 'hit' or 'kill' if it was a drone, otherwise nothing
  hit(collider) {
    const d = this.list.find((x) => !x.down && x.collider === collider);
    if (!d) return null;
    const s = this.shooter, at = d.object.position;
    if (--d.health > 0) {
      d.actions.hit?.reset().play();
      s.sound.play('drone-hit', { at, volume: 0.7 });
      d.seen = Math.max(d.seen, DRONE.charge * 0.5); // shot at: it knows where you are
      return 'hit';
    }
    // down: it dies in the air and drops
    d.down = DRONE.back; d.falling = true; d.vy = 0; d.laser.visible = false;
    for (const m of d.eyeMat) m.emissiveIntensity = 0;
    d.actions.death?.reset().play();
    s.sound.play('drone-death', { at });
    s.fx.impact(at, _n.set(0, 1, 0), 'metal', false);
    s.fx.puff(at, _n, 14, [0.16, 0.16, 0.17], 0.7, 0.7);
    return 'kill';
  }

  // the first thing a ray from `from` towards `to` meets, leaving the drone itself out
  cast(d, from, dir, far) {
    const r = this.ray;
    r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z;
    r.dir.x = dir.x; r.dir.y = dir.y; r.dir.z = dir.z;
    return this.world.castRayAndGetNormal(r, far, true, undefined, undefined, undefined, d.body);
  }

  fire(d) {
    const s = this.shooter, from = d.muzzle.getWorldPosition(_a), dir = d.muzzle.getWorldDirection(_d);
    dir.x += (Math.random() - 0.5) * 2 * DRONE.spread; dir.y += (Math.random() - 0.5) * 2 * DRONE.spread; dir.z += (Math.random() - 0.5) * 2 * DRONE.spread;
    dir.normalize();
    const far = DRONE.range + 20, hit = this.cast(d, from, dir, far), end = _b.copy(from).addScaledVector(dir, hit ? hit.timeOfImpact : far);
    const atYou = hit?.collider === this.player.collider;
    d.actions.fire?.reset().play();
    s.sound.play('drone-shot', { at: from, volume: 0.8 });
    // its streak, slower than a bullet so you see it come; one coming at you stops short of your eyes
    s.fx.tracer(from, atYou ? _e.copy(from).addScaledVector(dir, Math.max(0, hit.timeOfImpact - 2)) : end, 1.2, DRONE.tracer, 110, 1.4);
    if (!hit) return;
    if (atYou) { s.hurt(DRONE.damage, d.object.position); return; }
    _n.set(hit.normal.x, hit.normal.y, hit.normal.z);
    if (_n.dot(dir) > 0) _n.negate();
    s.fx.impact(end, _n, s.surfaceOf(hit.collider, end, _n) || 'concrete');
  }

  update(dt) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const pl = this.player, live = pl.playing && !this.shooter.dead;
    const chest = _c.copy(pl.position).setY(pl.position.y + (pl.crouching ? 0.75 : 1.25));
    for (const d of this.list) {
      const p = d.object.position;
      d.mixer.update(dt);
      if (d.down) { // dropping out of the air, then lying where it fell until it's back
        if (d.falling) {
          d.vy -= 9.8 * dt;
          p.y += d.vy * dt;
          const floor = d.home.y - DRONE.height + 0.45;
          if (p.y <= floor) { p.y = floor; d.falling = false; this.shooter.sound.play('hit-metal', { at: p, rate: 0.6 }); }
        }
        if ((d.down -= dt) <= 0) this.reset1(d);
        d.body.setTranslation(p, true);
        continue;
      }
      // hover and drift about its spot
      const t = this.time + d.phase;
      p.set(d.home.x + Math.sin(t * 0.37) * DRONE.drift, d.home.y + Math.sin(t * 1.3) * DRONE.bob, d.home.z + Math.sin(t * 0.29 + 1.7) * DRONE.drift);
      d.body.setTranslation(p, true);

      // can it see your chest from its middle?
      _d.subVectors(chest, p);
      const far = _d.length();
      let sees = false;
      if (live && far < DRONE.range) { const hit = this.cast(d, p, _d.divideScalar(far), far + 0.5); sees = !!hit && hit.collider === pl.collider; }
      if (sees && !d.sees) { d.actions.alert?.reset().play(); this.shooter.sound.play('drone-alert', { at: p, volume: 0.6 }); }
      d.sees = sees;
      d.seen = sees ? d.seen + dt : Math.max(0, d.seen - dt);

      // the body comes round to face you (or back to its own way); the gun aims inside that
      const wantYaw = sees ? Math.atan2(chest.x - p.x, chest.z - p.z) : d.homeYaw + Math.sin(t * 0.2) * 0.8;
      d.yaw = approach(d.yaw, wantYaw, DRONE.turn * dt);
      d.object.rotation.y = d.yaw;
      d.object.updateMatrixWorld(true);
      if (sees) {
        const muzzle = d.muzzle.getWorldPosition(_a);
        // (in the gun mount's own frame, so the bob and the body's tilt are allowed for)
        const local = _b.subVectors(chest, muzzle).applyQuaternion(d.turret.parent.getWorldQuaternion(_q).invert());
        d.gunYaw = approach(d.gunYaw, Math.atan2(local.x, local.z), DRONE.aim * dt);
        d.gunPitch = approach(d.gunPitch, THREE.MathUtils.clamp(-Math.atan2(local.y, Math.hypot(local.x, local.z)), -0.349, 0.873), DRONE.pitchRate * dt);
      } else {
        d.gunYaw = approach(d.gunYaw, 0, DRONE.aim * 0.4 * dt);
        d.gunPitch = approach(d.gunPitch, 0.09, DRONE.pitchRate * dt);
      }
      d.turret.quaternion.copy(d.turretRest).multiply(_y.setFromAxisAngle(Y, d.gunYaw));
      d.pitch.quaternion.copy(d.pitchRest).multiply(_y.setFromAxisAngle(Y, d.gunPitch));
      d.object.updateMatrixWorld(true);
      for (const m of d.eyeMat) { m.emissive.copy(d.eyeColour); if (sees) m.emissive.setRGB(1, 0.07, 0.035); }

      // the laser, from its muzzle along its gun to whatever it meets, while it has you
      d.laser.visible = d.seen > 0;
      if (d.laser.visible) {
        const from = d.muzzle.getWorldPosition(_a), dir = d.muzzle.getWorldDirection(_d);
        const hit = this.cast(d, from, dir, DRONE.range + 20);
        d.laser.position.copy(from);
        d.laser.quaternion.setFromUnitVectors(_z.set(0, 0, 1), dir);
        d.laser.scale.z = hit ? hit.timeOfImpact : DRONE.range + 20;
      }

      // charge, then a burst, when it's had you in sight long enough and its gun is on you
      d.cool -= dt;
      if (d.left > 0) {
        if ((d.next -= dt) <= 0) { this.fire(d); d.next = DRONE.gap; if (--d.left === 0) d.cool = DRONE.rest; }
      } else if (sees && d.seen > DRONE.charge && d.cool <= 0) {
        const dir = d.muzzle.getWorldDirection(_d), to = _b.subVectors(chest, d.muzzle.getWorldPosition(_a)).normalize();
        if (dir.dot(to) > 0.99) { d.left = DRONE.burst; d.next = 0; }
      }
    }
  }

  reset() { for (const d of this.list) this.reset1(d); }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _e = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _y = new THREE.Quaternion();
