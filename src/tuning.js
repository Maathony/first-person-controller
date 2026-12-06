// Every setting of the first-person controller, in metres, seconds and radians.
// Pass any of these to the constructor to change them; nested groups merge, so { move: { runSpeed: 5 } } is enough.

const DEG = Math.PI / 180;

export const defaults = {
  sensitivity: 0.0022, // mouse: radians per pixel
  invertY: false,
  fov: 72, // vertical, degrees
  toggleCrouch: false, // false = hold to crouch
  toggleSprint: false, // false = hold to sprint (a gamepad's stick click always toggles)
  gamepad: true,
  padLookSpeed: [3.25, 2.4], // radians a second at full stick: across, up and down
  pushObjects: true, // walking into dynamic bodies shoves them
  mass: 75, // kg, how hard you push
  stepWorld: true, // update() also steps the Rapier world at 60 Hz; false if you step it yourself
  passThrough: null, // (collider) => true for colliders to walk through, such as an open door

  keys: {
    forward: ['KeyW', 'ArrowUp'],
    back: ['KeyS', 'ArrowDown'],
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    jump: ['Space'],
    crouch: ['KeyC', 'ControlLeft'],
    sprint: ['ShiftLeft', 'ShiftRight'],
  },

  body: {
    radius: 0.32,
    standHeight: 1.78,
    crouchHeight: 1.12,
    eyeStand: 1.66,
    eyeCrouch: 1.02,
    stepUp: 0.35, // kerbs, sills and stairs up to this height are walked up
    maxSlope: 50, // degrees
  },

  move: {
    runSpeed: 4.57,
    sprintSpeed: 7.01,
    crouchSpeed: 2.44,
    strafeScale: 0.92, // a little slower sideways
    backScale: 0.8, // slower still backwards
    groundAccel: 92, // reaches run speed in 50 ms
    groundDecel: 52, // slowing to a lower speed
    stopDecel: 30, // keys let go: a short slide-off instead of a dead stop
    airAccelScale: 0.25, // a quarter of ground control in the air
    airSpeedCap: 3.4, // air control can steer, but can't add speed past this
    gravity: -20.6,
    jumpApex: 0.86, // metres
    terminalSpeed: 55,
    coyoteTime: 0.09, // can still jump this long after walking off an edge
    jumpBuffer: 0.13, // a jump pressed this early still counts on landing
    jumpCooldown: 0.28,
    sprintForwardDot: 0.55, // how far off straight ahead you can push and still sprint
    stride: { stand: 1.48, crouch: 1.05, sprintScale: 1.28 }, // metres per footstep
    stanceTau: { down: 0.062, up: 0.072 }, // crouching and standing: seconds to get 63% of the way
  },

  camera: {
    pitchLimit: 88 * DEG,
    // a figure-eight head bob locked to the footsteps: the eye is at one side exactly when a foot lands
    bob: { ampX: 0.0165, ampY: 0.0115, ampZ: 0.006, roll: 0.42 * DEG, pitch: 0.16 * DEG, speedExp: 0.85, speedCap: 1.55, airFade: 0.11 },
    step: { impulse: 0.085, freq: 5.4, damping: 0.62, sprintScale: 1.7 }, // a small dip on each footfall
    land: { minSpeed: 2.2, fullSpeed: 12.5, dipImpulse: 2.35, freq: 3.05, damping: 0.52 }, // landing dip
    roll: { strafe: 1.05 * DEG, tau: 0.11 }, // lean into a strafe
    punch: { freq: 5.5, damping: 0.6 }, // kick() in the view, for recoil or hits
    sprintFov: 1.055, // the view widens this much while sprinting
    fovTau: 0.13,
  },
};
