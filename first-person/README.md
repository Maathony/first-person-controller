# First-person controller

A first-person controller for [three.js](https://threejs.org) on [Rapier](https://rapier.rs)'s kinematic character
controller. [Try the demo](./index.html).

- Plays the same at any frame rate: movement runs at a fixed 60 steps a second and the camera is smoothed between them.
- Walk, sprint, crouch (it won't stand up under a ceiling) and jump, with a short grace period after walking off an
  edge and a jump pressed just before landing still counting.
- Walks up kerbs and stairs up to 35 cm, with the eye easing up rather than popping. Slopes up to 50° climb; steeper
  ones slide.
- Head bob locked to the footsteps, a dip on landing, a lean into strafes, and the view widening a little at a sprint.
- Pushes physics objects.
- Mouse (raw input where the browser allows it), keyboard on any layout, and gamepads. If the browser refuses to lock
  the pointer, mouse movement still looks around.

## Use

Copy this folder and `shared/` into your project. It needs `three` and `@dimforge/rapier3d-compat`.

```js
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { FirstPersonController } from './first-person/controller.js';

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
// ... add your level's colliders to the world ...

const player = new FirstPersonController({ RAPIER, world, camera, domElement: renderer.domElement });
player.teleport(new THREE.Vector3(0, 0, 0)); // the feet
player.onPlayChange = (playing) => overlay.hidden = playing; // a "click to play" screen

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  player.update(clock.getDelta()); // moves the player, steps the world and places the camera
  renderer.render(scene, camera);
});
```

Clicking the canvas locks the pointer. `update()` steps the Rapier world too; pass `stepWorld: false` if you step it
yourself, at 60 Hz.

## Settings

Pass any of them to the constructor; nested groups merge. Every default, with what it does, is in
[tuning.js](./tuning.js). Change them later through `player.options`.

```js
new FirstPersonController({
  RAPIER, world, camera, domElement,
  sensitivity: 0.003,
  invertY: true,
  fov: 80,
  toggleCrouch: true,
  move: { runSpeed: 5, jumpApex: 1.2 },
  keys: { crouch: ['KeyC'] },
  passThrough: (collider) => openDoors.has(collider.handle), // walk through these
});
```

## What you can read and set

| | |
|---|---|
| `position` | the feet (`THREE.Vector3`) |
| `velocity`, `grounded`, `crouching`, `sprinting` | the body's state |
| `yaw`, `pitch` | where it looks, in radians |
| `playing` | the pointer is locked, or a gamepad is in use |
| `enabled` | `false` freezes input |
| `speedScale` | multiplies the speed, e.g. 0.6 while aiming |
| `canSprint` | `false` stops sprinting, e.g. while reloading |
| `onFootstep(sprinting)`, `onLand(fallSpeed)` | for sounds |
| `onPlayChange(playing)` | for a pause screen |
| `bobPhase` | the head bob's beat, for a held item to bob in step |
| `teleport(feet, yaw, pitch)` | move there at once |
| `kick(pitch, yaw, roll)` | a kick in the view that springs back, for recoil or hits |
| `lock()`, `unlock()` | start and stop play |
| `dispose()` | remove listeners and the body |

## Not in it yet

Slide, lean, mantle, ladders, moving platforms and touch controls.
