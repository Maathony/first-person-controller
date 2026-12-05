// First-person controller for three.js, on Rapier's kinematic character controller.
//
// Movement runs at a fixed 60 steps a second, and the camera is placed between the last two steps, so it plays the
// same at any frame rate and stays smooth on fast screens. Mouse look turns the view at once, every frame.
// All the numbers are in tuning.js.
import * as THREE from 'three';
import { Spring, approach, clamp01 } from '../shared/springs.js';
import { trackKeys, isTyping } from '../shared/input.js';
import { pollGamepad, gamepadNeutral } from '../shared/gamepad.js';
import { defaults } from './tuning.js';

const STEP = 1 / 60;
const MAX_STEPS = 5; // after a stall, catch up at most this many steps rather than spiral
const NO_KEYS = new Set();
const DEG = Math.PI / 180;

const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, extra = {}) {
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) out[key] = isPlain(value) && isPlain(base[key]) ? merge(base[key], value) : value;
  return out;
}

export class FirstPersonController {
  /**
   * @param {object} args
   * @param {object} args.RAPIER  the initialised @dimforge/rapier3d-compat module
   * @param {object} args.world   the Rapier world
   * @param {THREE.PerspectiveCamera} args.camera
   * @param {HTMLElement} args.domElement  the canvas: clicking it locks the pointer
   * Any other field overrides a setting in tuning.js.
   */
  constructor({ RAPIER, world, camera, domElement, ...options }) {
    this.options = merge(defaults, options);
    this.world = world;
    this.camera = camera;
    this.dom = domElement;
    camera.rotation.order = 'YXZ';

    // what other code may read or set
    this.enabled = true;
    this.yaw = 0; // radians, 0 looks down -Z
    this.pitch = 0;
    this.position = new THREE.Vector3(); // the feet
    this.velocity = new THREE.Vector3();
    this.grounded = false;
    this.crouching = false;
    this.sprinting = false;
    this.speedScale = 1; // e.g. slower while aiming
    this.canSprint = true; // e.g. false while reloading
    this.zoom = 1; // multiplies the field of view, e.g. 0.8 at the sights
    this.lookScale = 1; // multiplies mouse and stick look speed, e.g. 0.75 at the sights
    this.onFootstep = null; // (sprinting) => void
    this.onLand = null; // (fallSpeed) => void
    this.onPlayChange = null; // (playing) => void: show or hide a "click to play" screen

    // internal state
    this.prevPosition = new THREE.Vector3();
    this.accumulator = 0;
    this.locked = false; // the pointer is locked to the canvas
    this.fallback = false; // the browser refused the lock: plain mouse movement looks instead
    this.padActive = false;
    this.pad = null;
    this.prevPad = null;
    this.jumpQueued = false;
    this.crouchToggled = false;
    this.sprintLatched = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpCooldown = 0;
    this.jumpLock = 0;
    this.moveX = 0;

    // camera feel
    const C = this.options.camera;
    this.eye = this.options.body.eyeStand;
    this.stepSmooth = this.prevStepSmooth = 0; // hides the pop when autostep lifts the body up a kerb
    this.stepPhase = this.prevStepPhase = 0; // pi per footfall
    this.stepDistance = 0;
    this.bobWeight = 0;
    this.strafeRoll = 0;
    this.fovScale = 1;
    this.dip = new Spring(C.land.freq, C.land.damping);
    this.footfall = new Spring(C.step.freq, C.step.damping);
    this.punch = [0, 1, 2].map(() => new Spring(C.punch.freq, C.punch.damping));

    // the body: a capsule moved by Rapier's character controller
    const B = this.options.body;
    this.RAPIER = RAPIER;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(this.halfHeight(B.standHeight), B.radius), this.body);
    this.standShape = new RAPIER.Capsule(this.halfHeight(B.standHeight), B.radius);
    this.controller = world.createCharacterController(0.02);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableAutostep(B.stepUp, 0.15, false);
    this.controller.enableSnapToGround(B.stepUp);
    this.controller.setMaxSlopeClimbAngle(B.maxSlope * DEG);
    this.controller.setMinSlopeSlideAngle((B.maxSlope - 10) * DEG);
    this.controller.setSlideEnabled(true);
    this.controller.setApplyImpulsesToDynamicBodies(this.options.pushObjects);
    this.controller.setCharacterMass(this.options.mass);
    this.solid = (c) => !this.options.passThrough?.(c);

    this.keys = trackKeys();
    this.listen();
  }

  get playing() { return this.enabled && (this.locked || this.fallback || this.padActive); }

  // ---- input -------------------------------------------------------------------------------------------------------

  listen() {
    const has = (name, code) => this.options.keys[name].includes(code);
    this.handlers = {
      click: () => this.lock(),
      mousemove: (e) => {
        if (!this.enabled || !(this.locked || this.fallback)) return;
        // without the lock, skip the jump as the pointer comes back into the window
        if (!this.locked && Math.abs(e.movementX) + Math.abs(e.movementY) > 250) return;
        const s = this.options.sensitivity * this.lookScale;
        this.turn(e.movementX * s, e.movementY * s * (this.options.invertY ? -1 : 1));
      },
      keydown: (e) => {
        if (!this.playing || isTyping()) return;
        if (e.code === 'Escape' && this.fallback) { this.fallback = false; this.changed(); return; }
        if (has('jump', e.code)) { e.preventDefault(); if (!e.repeat) this.jumpQueued = true; }
        if (e.repeat) return;
        if (has('crouch', e.code) && this.options.toggleCrouch) this.crouchToggled = !this.crouchToggled;
        if (has('sprint', e.code) && this.options.toggleSprint) this.sprintLatched = !this.sprintLatched;
      },
      lockchange: () => {
        this.locked = document.pointerLockElement === this.dom;
        if (this.locked) this.fallback = false;
        else this.keys.clear();
        this.changed();
      },
      blur: () => { if (this.padActive) { this.padActive = false; this.changed(); } },
    };
    this.dom.addEventListener('click', this.handlers.click);
    document.addEventListener('mousemove', this.handlers.mousemove);
    addEventListener('keydown', this.handlers.keydown);
    document.addEventListener('pointerlockchange', this.handlers.lockchange);
    addEventListener('blur', this.handlers.blur);
  }

  changed() {
    const playing = this.playing;
    if (playing === this.wasPlaying) return;
    this.wasPlaying = playing;
    if (!playing) this.keys.clear();
    this.onPlayChange?.(playing);
  }

  // Lock the pointer (call it from a click). If the browser refuses, the mouse still looks around without the lock.
  async lock() {
    if (!this.enabled || this.locked || this.locking) return;
    this.locking = true;
    this.padPaused = false;
    this.fallback = true; // playable while the browser decides
    this.changed();
    try {
      try { await this.dom.requestPointerLock({ unadjustedMovement: true }); } // raw mouse, no OS acceleration
      catch { await this.dom.requestPointerLock(); }
    } catch { /* refused: stay in fallback; the next click tries again */ }
    this.locking = false;
    this.fallback = !this.locked;
    this.changed();
  }

  unlock() {
    this.fallback = this.padActive = false;
    if (this.locked) document.exitPointerLock();
    this.changed();
  }

  turn(yaw, pitch) {
    this.yaw -= yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch - pitch, -this.options.camera.pitchLimit, this.options.camera.pitchLimit);
  }

  pollPad(dt) {
    if (!this.options.gamepad || !this.enabled || document.hidden || !document.hasFocus()) { this.pad = this.prevPad = null; return; }
    const pad = pollGamepad(navigator, this.prevPad?.index);
    const prev = this.prevPad;
    this.prevPad = pad;
    this.pad = null;
    if (!pad) return;
    if (pad.menu && !prev?.menu) { // Start / Options pauses and resumes
      this.padPaused = this.playing;
      if (this.padPaused) this.unlock(); else { this.padActive = true; this.changed(); }
      return;
    }
    // the first touch of a stick or button starts play, unless Start paused it
    if (!this.padActive && !this.padPaused && !gamepadNeutral(pad)) { this.padActive = true; this.changed(); }
    if (!this.padActive) return;
    this.pad = pad;
    const t = Math.min(dt, 0.05), [sx, sy] = this.options.padLookSpeed;
    this.turn(pad.lookX * sx * t * this.lookScale, pad.lookY * sy * t * this.lookScale * (this.options.invertY ? -1 : 1));
    if (pad.jump && !prev?.jump) this.jumpQueued = true; // a quick tap between two steps still counts
    if (pad.sprint && !prev?.sprint) this.sprintLatched = !this.sprintLatched;
    if (pad.crouch && !prev?.crouch && this.options.toggleCrouch) this.crouchToggled = !this.crouchToggled;
  }

  // ---- body --------------------------------------------------------------------------------------------------------

  halfHeight(h) { return (h - 2 * this.options.body.radius) / 2; }

  height() { return this.crouching ? this.options.body.crouchHeight : this.options.body.standHeight; }

  center() {
    const p = this.position;
    return { x: p.x, y: p.y + this.halfHeight(this.height()) + this.options.body.radius, z: p.z };
  }

  // Put the feet at a point, facing yaw (radians).
  teleport(feet, yaw = this.yaw, pitch = 0) {
    this.crouching = this.crouchToggled = this.sprintLatched = false;
    this.collider.setHalfHeight(this.halfHeight(this.options.body.standHeight));
    this.position.copy(feet);
    this.prevPosition.copy(feet);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = pitch;
    this.eye = this.options.body.eyeStand;
    this.stepSmooth = this.prevStepSmooth = 0;
    this.prevStepPhase = this.stepPhase;
    this.bobWeight = 0;
    this.dip.reset();
    this.footfall.reset();
    for (const s of this.punch) s.reset();
    this.grounded = false;
    this.body.setTranslation(this.center(), true);
    this.body.setNextKinematicTranslation(this.center());
  }

  // after resizing the capsule, keep its bottom on the feet
  pinToFeet() {
    this.body.setTranslation(this.center(), false);
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  // is there room to stand up here?
  canStand() {
    const B = this.options.body, p = this.position;
    const at = { x: p.x, y: p.y + this.halfHeight(B.standHeight) + B.radius + 0.01, z: p.z };
    return !this.world.intersectionWithShape(at, { x: 0, y: 0, z: 0, w: 1 }, this.standShape, undefined, this.collider.collisionGroups(), this.collider);
  }

  // A kick in the view that springs back: radians a second of pitch (up), yaw and roll. For recoil, hits, blasts.
  kick(pitch, yaw = 0, roll = 0) { this.punch[0].impulse(pitch); this.punch[1].impulse(yaw); this.punch[2].impulse(roll); }

  // ---- every frame -------------------------------------------------------------------------------------------------

  // Call once a frame with the seconds since the last frame.
  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.25);
    this.pollPad(dt);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= STEP && steps < MAX_STEPS) {
      this.step(STEP);
      if (this.options.stepWorld) this.world.step();
      this.accumulator -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.accumulator = 0;
    this.updateCamera(this.accumulator / STEP, dt);
  }

  // one fixed step of movement
  step(dt) {
    const { body: B, move: M, camera: C, keys: K } = this.options;
    const playing = this.playing;
    const down = playing ? this.keys.down : NO_KEYS;
    const pad = playing ? this.pad : null;
    const held = (name) => K[name].some((code) => down.has(code));
    if (!playing) this.jumpQueued = false;

    // crouch and stand up, if there's room
    const wantCrouch = this.options.toggleCrouch ? this.crouchToggled : held('crouch') || !!pad?.crouch;
    if (wantCrouch && !this.crouching) {
      this.crouching = true;
      this.collider.setHalfHeight(this.halfHeight(B.crouchHeight));
      this.pinToFeet();
    } else if (!wantCrouch && this.crouching && this.canStand()) {
      this.crouching = false;
      this.collider.setHalfHeight(this.halfHeight(B.standHeight));
      this.pinToFeet();
    }

    // the wanted direction: keys first, then the left stick
    const keyY = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0);
    const keyX = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
    const usingKeys = keyX || keyY;
    const my = usingKeys ? keyY : pad?.moveY ?? 0;
    const mx = usingKeys ? keyX : pad?.moveX ?? 0;
    this.moveX = mx;
    const raw = Math.hypot(mx, my);
    const sx = mx * M.strafeScale;
    const sz = my >= 0 ? my : my * M.backScale;
    const wishLen = Math.min(1, Math.hypot(sx, sz));
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * sz + cos * sx, wz = -cos * sz - sin * sx;
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-5) { wx /= wl; wz /= wl; }

    // sprint: forwards only, never crouched, and only started on the ground
    const forward = raw > 0 && my / raw > M.sprintForwardDot;
    if (this.sprinting && !forward) this.sprintLatched = false; // a toggled sprint ends when you stop running forwards
    const wantSprint = this.sprintLatched || (!this.options.toggleSprint && held('sprint'));
    this.sprinting = wantSprint && forward && !this.crouching && this.canSprint && (this.grounded || this.sprinting);
    const speed = (this.crouching ? M.crouchSpeed : this.sprinting ? M.sprintSpeed : M.runSpeed) * wishLen * this.speedScale;

    const v = this.velocity;
    if (this.grounded) {
      // close in on the wanted velocity: quick to speed up, a little slower to slow down
      const dx = wx * speed - v.x, dz = wz * speed - v.z;
      const dl = Math.hypot(dx, dz);
      if (dl > 1e-6) {
        const rate = raw < 0.02 ? M.stopDecel : speed < Math.hypot(v.x, v.z) * 0.92 ? M.groundDecel : M.groundAccel;
        const f = Math.min(1, (rate * dt) / dl);
        v.x += dx * f; v.z += dz * f;
      }
    } else if (wishLen > 1e-4) {
      // in the air: steer, but never add speed past the cap
      const add = M.airSpeedCap * wishLen - (v.x * wx + v.z * wz);
      if (add > 0) {
        const gain = Math.min(add, M.groundAccel * M.airAccelScale * wishLen * dt);
        v.x += wx * gain; v.z += wz * gain;
      }
    }

    // jumping: a press is remembered for a moment, and so is the ground
    if (this.jumpQueued) { this.jumpBuffer = M.jumpBuffer; this.jumpQueued = false; }
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.coyote = this.grounded ? M.coyoteTime : Math.max(0, this.coyote - dt);

    if (this.grounded) v.y = -1; // a small push down so snap-to-ground holds
    else v.y = Math.max(-M.terminalSpeed, v.y + M.gravity * dt);
    if (this.jumpBuffer > 0 && this.jumpCooldown <= 0 && (this.grounded || this.coyote > 0) && !this.crouching) {
      v.y = Math.sqrt(2 * Math.abs(M.gravity) * M.jumpApex);
      this.grounded = false;
      this.jumpBuffer = this.coyote = 0;
      this.jumpCooldown = M.jumpCooldown;
      this.jumpLock = 0.15;
    }

    // move the capsule; autostep only on the ground, or it adds a second hop to a jump
    const fallSpeed = -v.y;
    const desired = { x: v.x * dt, y: v.y * dt, z: v.z * dt };
    if (this.grounded !== this.controller.autostepEnabled()) {
      if (this.grounded) this.controller.enableAutostep(B.stepUp, 0.15, false);
      else this.controller.disableAutostep();
    }
    this.controller.computeColliderMovement(this.collider, desired, undefined, this.collider.collisionGroups(),
      this.options.passThrough ? this.solid : undefined);
    const mv = this.controller.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.controller.computedGrounded();
    if (this.jumpLock > 0) { this.jumpLock -= dt; this.grounded = false; } // just jumped: don't re-ground at once
    if (v.y > 0 && mv.y < desired.y * 0.5) v.y = 0; // bumped a ceiling

    this.prevPosition.copy(this.position);
    this.prevStepSmooth = this.stepSmooth;
    this.prevStepPhase = this.stepPhase;
    this.position.x += mv.x; this.position.y += mv.y; this.position.z += mv.z;

    if (!wasGrounded && this.grounded && this.jumpLock <= 0) this.landed(fallSpeed);

    // a step up while walking: let the eye catch up smoothly instead of popping
    const rise = this.position.y - this.prevPosition.y;
    if (wasGrounded && this.grounded && rise > 0.05) this.stepSmooth += rise;
    this.stepSmooth *= Math.exp(-dt * 14);
    if (this.stepSmooth < 0.002) this.stepSmooth = 0;

    // footsteps: one per stride; the head bob reads the same phase, so the two can't drift apart
    const moved = Math.hypot(mv.x, mv.z);
    const stride = (this.crouching ? M.stride.crouch : M.stride.stand) * (this.sprinting ? M.stride.sprintScale : 1);
    if (this.grounded) {
      this.stepDistance += moved;
      this.stepPhase += (moved / stride) * Math.PI;
      if (this.stepDistance >= stride && moved / dt > 0.55) {
        this.stepDistance -= stride;
        this.footfall.impulse(-C.step.impulse * (this.sprinting ? C.step.sprintScale : this.crouching ? 0.55 : 1));
        this.onFootstep?.(this.sprinting);
      }
    } else this.stepDistance = stride * 0.55;

    this.body.setNextKinematicTranslation(this.center());
  }

  landed(speed) {
    const L = this.options.camera.land;
    const t = clamp01((speed - L.minSpeed) / (L.fullSpeed - L.minSpeed));
    if (t > 0) this.dip.impulse(-L.dipImpulse * Math.pow(t, 0.72));
    this.stepDistance = 0;
    this.onLand?.(speed);
  }

  // Place the camera. alpha = how far this frame is between the last two steps.
  updateCamera(alpha, dt) {
    const { body: B, move: M, camera: C } = this.options;
    const lerp = (a, b) => a + (b - a) * alpha;
    const bob = C.bob;

    // crouching moves the eye down smoothly rather than cutting
    const eyeTarget = this.crouching ? B.eyeCrouch : B.eyeStand;
    this.eye = approach(this.eye, eyeTarget, eyeTarget > this.eye ? M.stanceTau.up : M.stanceTau.down, dt);

    // head bob: a figure of eight, bigger when faster, faded out in the air
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const weight = this.grounded ? Math.min(bob.speedCap, Math.pow(speed / M.runSpeed, bob.speedExp)) : 0;
    this.bobWeight = approach(this.bobWeight, weight, bob.airFade, dt);
    const th = lerp(this.prevStepPhase, this.stepPhase) + Math.PI / 2;
    this.bobPhase = th; // for a held item to bob on the same beat
    const w = this.bobWeight;
    const bobX = Math.sin(th) * bob.ampX * w, bobY = Math.sin(th * 2) * bob.ampY * w, bobZ = Math.cos(th * 2) * bob.ampZ * w;

    this.dip.step(dt);
    this.footfall.step(dt);
    const [pp, py, pr] = this.punch.map((s) => s.step(dt));
    this.strafeRoll = approach(this.strafeRoll, -this.moveX * C.roll.strafe * (this.grounded ? 1 : 0.45), C.roll.tau, dt);

    // offsets use the yaw only, so looking up doesn't turn the bob into a lurch
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const x = lerp(this.prevPosition.x, this.position.x) + cos * bobX - sin * bobZ;
    const z = lerp(this.prevPosition.z, this.position.z) - sin * bobX - cos * bobZ;
    const y = lerp(this.prevPosition.y, this.position.y) + this.eye - lerp(this.prevStepSmooth, this.stepSmooth) + bobY + this.dip.value + this.footfall.value;
    this.camera.position.set(x, y, z);
    this.camera.rotation.set(this.pitch + pp + Math.cos(th * 2) * bob.pitch * w, this.yaw + py, this.strafeRoll + pr - Math.sin(th) * bob.roll * w, 'YXZ');

    this.fovScale = approach(this.fovScale, this.sprinting ? C.sprintFov : 1, C.fovTau, dt);
    const fov = this.options.fov * this.fovScale * this.zoom;
    if (Math.abs(this.camera.fov - fov) > 1e-3) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }

  // Remove the listeners and the body from the world.
  dispose() {
    this.dom.removeEventListener('click', this.handlers.click);
    document.removeEventListener('mousemove', this.handlers.mousemove);
    removeEventListener('keydown', this.handlers.keydown);
    document.removeEventListener('pointerlockchange', this.handlers.lockchange);
    removeEventListener('blur', this.handlers.blur);
    this.keys.dispose();
    if (this.locked) document.exitPointerLock();
    this.world.removeCharacterController(this.controller);
    this.world.removeRigidBody(this.body);
  }
}
