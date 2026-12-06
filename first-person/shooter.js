// The shooter layer on top of the first-person controller: the gun and arms, what bullets hit, effects, sound, the HUD,
// health, pickups and range targets. The controller works without any of this; add it when you want a gun.
//
//   const shooter = new Shooter({ RAPIER, world, scene, camera, renderer, player, sun });
//   await shooter.load();
//   // every frame, after player.update(dt):
//   shooter.update(dt);
//   shooter.render(); // draws the world, then the gun over it
import * as THREE from 'three';
import { Gun, GUN } from './gun.js';
import { Effects, FX, SURFACE_SOUND } from './effects.js';
import { Sound } from './sound.js';
import { Hud } from './hud.js';
import { Targets } from './targets.js';
import { Pickups } from './pickups.js';
import { isTyping } from '../shared/input.js';

// health: the most, how long after the last hit it starts to come back (seconds), and how fast (a second); push = the
// shove a round gives a physics object (newton-seconds)
export const LIFE = { health: 100, regenDelay: 4, regenRate: 30, push: 1.5 };

const lerp = (a, b, t) => a + (b - a) * t;

export class Shooter {
  /**
   * @param {object} args
   * @param {object} args.RAPIER  @param {object} args.world  the Rapier module and world
   * @param {THREE.Scene} args.scene  @param {THREE.PerspectiveCamera} args.camera  @param {THREE.WebGLRenderer} args.renderer
   * @param {object} args.player  the FirstPersonController
   * @param {THREE.DirectionalLight} [args.sun]  lights the gun from the same side as the world
   * @param {string} [args.base]  where assets/ is, relative to the page
   * @param {(collider, point, normal) => string} [args.surfaceOf]  what a collider is made of, for the right dust and
   *   sound: wood, plaster, brick, concrete, asphalt, metal, dirt, sand, grass, tile, glass or fabric
   */
  constructor({ RAPIER, world, scene, camera, renderer, player, sun = null, base = './', surfaceOf = () => 'concrete' }) {
    Object.assign(this, { RAPIER, world, scene, camera, renderer, player, surfaceOf });
    this.gun = new Gun({ camera, scene, player, sun, base });
    this.fx = new Effects(scene, { world, ignore: player.collider, RAPIER });
    this.sound = new Sound(base);
    this.fx.sound = this.sound;
    this.hud = new Hud();
    this.targets = new Targets(scene);
    this.pickups = new Pickups(scene, base);
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });

    this.health = LIFE.health;
    this.maxHealth = LIFE.health;
    this.sinceHurt = 10;
    this.dead = false;
    this.time = 0; // seconds played, for the HUD's clock
    this.onRespawn = null; // () => void: put the player back at the start
    this.onHit = null; // (collider, point) => 'hit' | 'kill' | null: a round struck the world; say so if it hit something that counts
    this.mouse = { fire: false, aim: false };
    this.padReload = false;

    this.gun.onShot = (origin, dir, tracer, muzzle) => this.shot(origin, dir, tracer, muzzle);
    this.gun.onSound = (name, options) => this.sound.play(name, options);
    player.onFootstep = (sprinting) => this.sound.play('step-pavement', { volume: sprinting ? 1.25 : 1 });
    player.onLand = (speed) => { this.gun.land(speed); if (speed > 2) this.sound.play('step-pavement', { volume: Math.min(1.6, speed / 3) }); };
    this.hud.onEnd = () => this.respawn();
    this.listen();
  }

  async load() {
    await Promise.all([this.gun.load(), this.sound.load(), this.pickups.load()]);
    this.fx.attachGun(this.gun);
    this.warm();
  }

  // Build the shaders and upload the pictures of everything that first shows on a shot (the muzzle flash, sparks, smoke,
  // holes, cases) now, while loading. Left to the first shot, the graphics card stalled for half a second.
  warm() {
    const g = this.gun, fx = this.fx, r = this.renderer;
    const hidden = [g.flash, ...g.flash.children, fx.sparks.mesh, ...fx.debris.map((d) => d.mesh)].filter((o) => !o.visible);
    for (const o of hidden) o.visible = true;
    // everything is drawn, not just what the camera can see, and every picture in the scene is sent up (the map's too)
    const culled = [];
    for (const root of [this.scene, g.viewScene]) root.traverse((o) => {
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      for (const m of [o.material].flat()) for (const v of Object.values(m || {})) if (v?.isTexture) r.initTexture(v);
    });
    for (const m of [...g.flashMats, g.flashGlow, fx.decals.material, fx.dust.material]) {
      const t = m.map || m.uniforms?.map?.value;
      if (t) r.initTexture(t);
    }
    r.compile(this.scene, this.camera);
    r.compile(g.viewScene, g.viewCamera);
    this.render(); // one frame drawn with them all showing (under the loading screen), so their buffers are made too
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  // the floor below a point, by a ray down through the world (null if there is none within `depth` metres)
  groundBelow(x, y, z, depth = 10) {
    const o = this.ray.origin, d = this.ray.dir;
    o.x = x; o.y = y; o.z = z; d.x = 0; d.y = -1; d.z = 0;
    const hit = this.world.castRay(this.ray, depth, true, undefined, undefined, this.player.collider);
    return hit ? new THREE.Vector3(x, y - hit.timeOfImpact, z) : null;
  }

  listen() {
    const live = () => !this.dead && (this.player.locked || this.player.fallback);
    addEventListener('mousedown', (e) => {
      this.sound.unlock();
      if (!live()) return;
      if (e.button === 0) { this.mouse.fire = true; this.gun.queued = 0.15; } // a quick click fires even if let go before the next frame
      if (e.button === 2) this.mouse.aim = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.fire = false;
      if (e.button === 2) this.mouse.aim = false;
    });
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      this.sound.unlock();
      if (e.code !== 'KeyR' || e.repeat || isTyping()) return;
      if (this.dead) this.respawn();
      else if (this.player.playing) this.gun.reload();
    });
  }

  // a round leaves the gun: the nearest of a range board and the world takes it
  shot(origin, dir, tracer, muzzle) {
    const r = this.ray;
    r.origin.x = origin.x; r.origin.y = origin.y; r.origin.z = origin.z;
    r.dir.x = dir.x; r.dir.y = dir.y; r.dir.z = dir.z;
    const hit = this.world.castRayAndGetNormal(r, GUN.range, true, undefined, undefined, this.player.collider);
    const far = hit ? hit.timeOfImpact : GUN.range;
    const board = this.targets.raycast(origin, dir, far);
    let end;
    if (board) {
      end = board.point;
      this.targets.hit(board);
      this.fx.impact(end, _n.copy(dir).negate(), 'wood', false);
      this.sound.play('hit-wood', { at: end, rate: 1.1 });
      this.hud.hit(false);
      this.sound.play('hit-tick', { rate: 0.96 + Math.random() * 0.08 });
    } else if (hit) {
      end = origin.clone().addScaledVector(dir, hit.timeOfImpact);
      _n.set(hit.normal.x, hit.normal.y, hit.normal.z);
      if (_n.dot(dir) > 0) _n.negate();
      const kind = this.surfaceOf(hit.collider, end, _n) || 'concrete';
      const body = hit.collider.parent();
      this.fx.impact(end, _n, kind, !body || body.isFixed()); // a bullet hole only on things that never move, or it would hang in the air
      if (Math.random() < 0.75) this.sound.play(SURFACE_SOUND[kind] || 'hit-wood', { at: end, rate: 0.9 + Math.random() * 0.25, volume: 0.8 + Math.random() * 0.2 });
      const took = this.onHit?.(hit.collider, end);
      if (took) { this.hud.hit(took === 'kill'); this.sound.play(took === 'kill' ? 'kill-tick' : 'hit-tick', { rate: 0.96 + Math.random() * 0.08 }); }
      if (body?.isDynamic()) body.applyImpulseAtPoint({ x: dir.x * LIFE.push, y: dir.y * LIFE.push, z: dir.z * LIFE.push }, end, true);
    } else end = origin.clone().addScaledVector(dir, GUN.range);
    if (tracer) this.fx.tracer(muzzle, end);
  }

  /** Damage the player. from: where it came from (a world point), for the red arc; leave it out for none. */
  hurt(damage, from = null) {
    if (this.dead || !this.player.playing) return;
    this.health -= damage;
    this.sinceHurt = 0;
    this.fx.addShake(FX.shake.hurt * Math.min(1, damage / 10) + damage / 100); // (scaled, so a steady drain doesn't rattle the view)
    if (!this.lastHurtSound || performance.now() - this.lastHurtSound > 350) { // (a steady drain doesn't groan every frame)
      this.lastHurtSound = performance.now();
      this.sound.play('player-hurt', { rate: 0.95 + Math.random() * 0.1 });
    }
    this.player.turn((Math.random() - 0.5) * 0.02 * Math.min(1, damage / 10), -0.012 * Math.min(1, damage / 10));
    let angle = null;
    if (from) { // which side it came from
      _a.subVectors(from, this.camera.position).setY(0).normalize();
      const fwd = _b.set(0, 0, -1).applyQuaternion(this.camera.quaternion).setY(0).normalize();
      angle = Math.atan2(fwd.x * _a.z - fwd.z * _a.x, fwd.dot(_a));
    }
    this.hud.hurt(angle, Math.min(1, damage / 25));
    if (this.health <= 0) this.die();
  }

  die() {
    this.health = 0;
    this.dead = true;
    this.gun.lowered = true;
    this.mouse.fire = this.mouse.aim = false;
    this.player.unlock();
    this.player.enabled = false;
    this.hud.end('You went down', '', 'Click or press R to try again');
  }

  respawn() {
    if (!this.dead) return;
    this.dead = false;
    this.health = this.maxHealth;
    this.sinceHurt = 10;
    this.time = 0;
    this.gun.reset();
    this.gun.lowered = false;
    this.targets.reset();
    this.pickups.reset();
    this.fx.clear();
    this.hud.hideEnd();
    this.player.enabled = true;
    this.onRespawn?.();
    this.player.lock();
  }

  // Every frame, after player.update(dt) has placed the camera.
  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    const pl = this.player, g = this.gun;
    const live = !this.dead && pl.playing;
    if (!live) this.mouse.fire = this.mouse.aim = false;
    const pad = live && pl.padActive ? pl.pad : null;
    g.trigger = live && (this.mouse.fire || !!pad?.fire);
    g.aim = live && (this.mouse.aim || !!pad?.aim);
    if (pad?.reload && !this.padReload) g.reload();
    this.padReload = !!pad?.reload;
    // at the sights: slower, a finer mouse, a narrower view; no sprinting while firing, aiming or reloading
    pl.speedScale = lerp(1, GUN.adsMove, g.ads);
    pl.lookScale = lerp(1, GUN.adsSensitivity, g.ads);
    pl.zoom = lerp(1, GUN.adsFov, g.ads);
    pl.canSprint = !g.trigger && !g.aim && !g.reloading;

    this.fx.shakeCamera(this.camera, dt);
    this.camera.updateMatrixWorld();
    g.update(dt);
    this.targets.update(dt);
    this.pickups.update(dt, pl.position, g, this, GUN.reserve, () => this.sound.play('pickup'));
    this.sinceHurt += dt;
    if (!this.dead && this.sinceHurt > LIFE.regenDelay) this.health = Math.min(this.maxHealth, this.health + LIFE.regenRate * dt);
    if (live) this.time += dt;
    this.fx.update(dt, this.camera, this.renderer.domElement.height);
    this.sound.update(this.camera);

    const H = this.hud;
    H.hidden = !live && !this.dead;
    if (this.targets.list.length) H.tally(this.targets.down, this.targets.list.length, 'Boards down');
    H.message(this.pickups.message() || (g.ammo + g.reserve === 0 ? 'Out of ammo · find an ammo box' : ''));
    H.update(dt, { gun: g, magSize: GUN.magSize, health: this.health, maxHealth: this.maxHealth, fov: this.camera.fov, time: this.time, live });
  }

  setSize(width, height) { this.gun.setAspect(width / height); }

  // the world, then the gun drawn over it
  render() {
    this.renderer.render(this.scene, this.camera);
    this.gun.render(this.renderer);
  }
}

const _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
