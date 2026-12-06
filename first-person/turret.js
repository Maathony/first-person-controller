// A sentry turret for practising an approach under fire. It sweeps until it sees you, then shows a red laser where it's
// aiming, winds up and fires bursts. It turns at a limited speed, so moving across it and breaking line of sight with
// cover works. Shoot it enough and it goes down, then comes back a while later.
//
//   const turrets = new Turrets({ RAPIER, world, scene, player, shooter });
//   turrets.add(new THREE.Vector3(x, 0, z), yaw);
//   shooter.onHit = (collider, point) => turrets.hit(collider, point);
//   // every frame, after player.update(dt):
//   turrets.update(dt);
import * as THREE from 'three';

export const TURRET = {
  range: 38, // metres it can see and hit you from
  arc: 100, // degrees either side of the way it faces that it can turn to
  turn: 75, // degrees a second it turns at most, so strafing across it helps
  windUp: 0.9, // seconds of seeing you, laser on, before it first fires
  burst: 5, rpm: 480, rest: 1.3, // rounds a burst, how fast, and seconds between bursts
  spread: 0.035, // radians of scatter; at 20 m about half its rounds hit you standing still
  damage: 5, // health a round that hits takes off you
  health: 10, // rounds of yours it takes
  back: 10, // seconds down before it's up again
  sweep: 0.5, // how fast it looks round while it hasn't seen you (radians of phase a second)
};

const DEG = Math.PI / 180;

export class Turrets {
  /** @param {{ RAPIER, world, scene: THREE.Scene, player, shooter }} args  shooter: the Shooter (for hurt, sounds, effects) */
  constructor({ RAPIER, world, scene, player, shooter }) {
    Object.assign(this, { RAPIER, world, scene, player, shooter });
    this.list = [];
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.mats = {
      body: new THREE.MeshStandardMaterial({ color: '#4a5058', roughness: 0.55, metalness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: '#25282c', roughness: 0.5, metalness: 0.7 }),
      warn: new THREE.MeshStandardMaterial({ color: '#d8a830', roughness: 0.6 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff2a1a', emissiveIntensity: 0 }),
      laser: new THREE.MeshBasicMaterial({ color: '#ff3020', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    };
  }

  // a turret standing at `at` (its foot), facing yaw (0 looks down -Z, as the player does)
  add(at, yaw = 0) {
    const M = this.mats, root = new THREE.Group();
    root.position.copy(at);
    const mesh = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; };
    root.add(mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.25, 16), M.warn, 0, 0.125, 0));
    root.add(mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.9, 12), M.body, 0, 0.7, 0));
    const head = new THREE.Group(); // turns left and right
    head.position.y = 1.25;
    const tilt = new THREE.Group(); // and up and down
    head.add(tilt);
    tilt.add(mesh(new THREE.BoxGeometry(0.55, 0.38, 0.7), M.body, 0, 0, 0));
    tilt.add(mesh(new THREE.BoxGeometry(0.6, 0.08, 0.6), M.dark, 0, 0.22, 0.02));
    const barrel = mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.75, 10), M.dark, 0, -0.03, -0.7);
    barrel.rotation.x = Math.PI / 2;
    tilt.add(barrel);
    const lamp = mesh(new THREE.SphereGeometry(0.06, 12, 8), M.lamp.clone(), 0, 0.08, -0.36);
    tilt.add(lamp);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -0.03, -1.1);
    tilt.add(muzzle);
    const laser = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 1).translate(0, 0, -0.5), M.laser);
    laser.position.copy(muzzle.position);
    laser.visible = false;
    tilt.add(laser);
    root.add(head);
    this.scene.add(root);
    const body = this.world.createRigidBody(this.RAPIER.RigidBodyDesc.fixed().setTranslation(at.x, at.y, at.z));
    const colliders = [
      this.world.createCollider(this.RAPIER.ColliderDesc.cylinder(0.65, 0.3).setTranslation(0, 0.65, 0), body),
      this.world.createCollider(this.RAPIER.ColliderDesc.cuboid(0.4, 0.25, 0.45).setTranslation(0, 1.25, 0), body),
    ];
    const t = { root, head, tilt, lamp, laser, muzzle, body, colliders, home: yaw, yaw, pitch: 0, health: TURRET.health, down: 0,
      seen: 0, shots: 0, cool: 0, phase: Math.random() * 6, fall: 0 };
    this.list.push(t);
    return t;
  }

  // a round of yours hit a collider: 'hit' or 'kill' if it was a turret, otherwise nothing
  hit(collider) {
    const t = this.list.find((x) => !x.down && x.colliders.includes(collider));
    if (!t) return null;
    if (--t.health > 0) return 'hit';
    t.down = TURRET.back;
    t.laser.visible = false;
    t.lamp.material.emissiveIntensity = 0;
    const fx = this.shooter.fx, at = _v.copy(t.root.position).setY(t.root.position.y + 1.35); // sparks and a puff of smoke
    fx.impact(at, _n.set(0, 1, 0), 'metal', false);
    fx.puff(at, _n, 14, [0.16, 0.16, 0.17], 0.7, 0.7);
    this.shooter.sound.play('hit-metal', { at, rate: 0.7 });
    return 'kill';
  }

  // can it see the player's chest from its head? (the first thing a ray finds is the player)
  sees(t, chest) {
    const from = _a.copy(t.root.position).setY(t.root.position.y + 1.25);
    _d.subVectors(chest, from);
    const far = _d.length();
    if (far > TURRET.range) return false;
    _d.divideScalar(far);
    const r = this.ray;
    r.origin.x = from.x; r.origin.y = from.y; r.origin.z = from.z;
    r.dir.x = _d.x; r.dir.y = _d.y; r.dir.z = _d.z;
    const hit = this.world.castRay(r, far + 0.5, true, undefined, undefined, undefined, t.body);
    return !!hit && hit.collider === this.player.collider;
  }

  fire(t) {
    t.muzzle.getWorldPosition(_a);
    _d.set(0, 0, -1).applyQuaternion(t.tilt.getWorldQuaternion(_q));
    _d.x += (Math.random() - 0.5) * 2 * TURRET.spread; _d.y += (Math.random() - 0.5) * 2 * TURRET.spread; _d.z += (Math.random() - 0.5) * 2 * TURRET.spread;
    _d.normalize();
    const r = this.ray;
    r.origin.x = _a.x; r.origin.y = _a.y; r.origin.z = _a.z;
    r.dir.x = _d.x; r.dir.y = _d.y; r.dir.z = _d.z;
    const hit = this.world.castRayAndGetNormal(r, TURRET.range + 20, true, undefined, undefined, undefined, t.body);
    const s = this.shooter, end = _b.copy(_a).addScaledVector(_d, hit ? hit.timeOfImpact : TURRET.range + 20);
    s.sound.play('gun-crack', { volume: 0.45, rate: 1.25 + Math.random() * 0.1 });
    s.fx.tracer(_a, end);
    if (!hit) return;
    if (hit.collider === this.player.collider) { s.hurt(TURRET.damage, t.root.position); return; }
    _n.set(hit.normal.x, hit.normal.y, hit.normal.z);
    if (_n.dot(_d) > 0) _n.negate();
    s.fx.impact(end, _n, s.surfaceOf(hit.collider, end, _n) || 'concrete');
  }

  update(dt) {
    dt = Math.min(dt, 0.1);
    const pl = this.player, live = pl.playing && !this.shooter.dead;
    const chest = _c.copy(pl.position).setY(pl.position.y + (pl.crouching ? 0.75 : 1.25));
    for (const t of this.list) {
      if (t.down) { // slumped and dark until it's back
        t.fall = Math.min(1, t.fall + dt * 3);
        t.tilt.rotation.x = -0.6 * t.fall;
        if ((t.down -= dt) <= 0) { t.down = 0; t.health = TURRET.health; t.seen = 0; }
        continue;
      }
      t.fall = Math.max(0, t.fall - dt * 2);
      const sees = live && this.sees(t, chest);
      let wantYaw, wantPitch = 0;
      if (sees) {
        const from = _a.copy(t.root.position).setY(t.root.position.y + 1.25);
        _d.subVectors(chest, from);
        wantYaw = Math.atan2(-_d.x, -_d.z);
        wantPitch = Math.atan2(_d.y, Math.hypot(_d.x, _d.z));
        let off = wrap(wantYaw - t.home);
        if (Math.abs(off) > TURRET.arc * DEG) off = Math.sign(off) * TURRET.arc * DEG; // as far round as it goes
        wantYaw = t.home + off;
        t.seen += dt;
      } else {
        t.phase += dt * TURRET.sweep;
        wantYaw = t.home + Math.sin(t.phase) * TURRET.arc * DEG * 0.6;
        t.seen = Math.max(0, t.seen - dt * 2);
        t.shots = 0;
      }
      const step = TURRET.turn * DEG * dt;
      t.yaw += THREE.MathUtils.clamp(wrap(wantYaw - t.yaw), -step, step);
      t.pitch += THREE.MathUtils.clamp(wantPitch - t.pitch, -step, step);
      t.head.rotation.y = t.yaw;
      t.tilt.rotation.x = t.pitch - 0.6 * t.fall;

      // the laser shows where it's aiming, out to whatever it meets
      t.laser.visible = sees || t.seen > 0;
      t.lamp.material.emissiveIntensity = t.laser.visible ? 3 : 0.4;
      if (t.laser.visible) {
        t.muzzle.getWorldPosition(_a);
        _d.set(0, 0, -1).applyQuaternion(t.tilt.getWorldQuaternion(_q));
        const r = this.ray;
        r.origin.x = _a.x; r.origin.y = _a.y; r.origin.z = _a.z;
        r.dir.x = _d.x; r.dir.y = _d.y; r.dir.z = _d.z;
        const hit = this.world.castRay(r, TURRET.range + 20, true, undefined, undefined, undefined, t.body);
        t.laser.scale.z = hit ? hit.timeOfImpact : TURRET.range + 20;
      }

      // wound up and looking your way: bursts
      t.cool -= dt;
      if (sees && t.seen > TURRET.windUp && t.cool <= 0 && Math.abs(wrap(wantYaw - t.yaw)) < 6 * DEG) {
        this.fire(t);
        t.shots++;
        t.cool = 60 / TURRET.rpm;
        if (t.shots >= TURRET.burst) { t.shots = 0; t.cool = TURRET.rest; }
      }
    }
  }

  reset() {
    for (const t of this.list) { Object.assign(t, { health: TURRET.health, down: 0, seen: 0, shots: 0, cool: 0, fall: 0, yaw: t.home, pitch: 0 }); t.laser.visible = false; }
  }
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
