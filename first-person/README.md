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
- An optional shooter layer (`shooter.js`): a submachine gun held in two arms, with recoil, aiming down the sights,
  reloads, impacts, bullet holes, tracers, spent cases, sound, a HUD, health, pickups and range targets. See
  [The shooter](#the-shooter).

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

const timer = new THREE.Timer();
renderer.setAnimationLoop(() => {
  timer.update();
  player.update(timer.getDelta()); // moves the player, steps the world and places the camera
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
| `zoom` | multiplies the field of view, e.g. 0.8 at the sights |
| `lookScale` | multiplies mouse and stick look speed, e.g. 0.75 at the sights |
| `onFootstep(sprinting)`, `onLand(fallSpeed)` | for sounds |
| `onPlayChange(playing)` | for a pause screen |
| `bobPhase` | the head bob's beat, for a held item to bob in step |
| `teleport(feet, yaw, pitch)` | move there at once |
| `kick(pitch, yaw, roll)` | a kick in the view that springs back, for recoil or hits |
| `lock()`, `unlock()` | start and stop play |
| `dispose()` | remove listeners and the body |

## The shooter

`shooter.js` puts a gun in the player's hands. It needs `three/addons/` in your import map as well (the demo's
`index.html` shows one) and the page must link `hud.css`.

```js
import { Shooter } from './first-person/shooter.js';

const shooter = new Shooter({ RAPIER, world, scene, camera, renderer, player, sun,
  surfaceOf: (collider) => mySurfaces.get(collider.handle) }); // 'wood', 'metal', 'concrete', 'dirt'... for the dust and sound
await shooter.load();
shooter.targets.add(new THREE.Vector3(0, 0, -15), Math.PI); // a range board
shooter.pickups.add('ammo', new THREE.Vector3(2, 0, -3));   // or 'aid'
shooter.onRespawn = () => player.teleport(start);

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = timer.getDelta();
  player.update(dt);
  shooter.update(dt);
  shooter.render(); // the world, then the gun over it
});
```

Left mouse fires, right mouse aims, R reloads; on a gamepad RT, LT and X. `shooter.hurt(damage, fromPoint)` takes
health off, with a red arc showing where it came from; health comes back on its own after 4 seconds. Shots push
physics objects. It sets the controller's `onFootstep` and `onLand` for its sounds. `shooter.onHit = (collider, point) =>
'hit' | 'kill' | null` lets something of yours take rounds that strike the world (the demo's drones do), with the hit
marker and tick.
While loading, it builds the shaders and sends up the pictures for everything in the scene and every shot effect, so
the first frame and the first shot don't stall. Call `shooter.load()` after your level is in the scene.

| File | |
|---|---|
| `gun.js` | the gun and arms, drawn in their own scene so they never go through walls. Every number is in `GUN` at the top |
| `effects.js` | impacts per surface, bullet holes, tracers, spent cases, barrel smoke, screen shake |
| `sound.js` | the sounds, placed in the world, with several takes of the common ones |
| `hud.js`, `hud.css` | the corners, crosshair, hit marker, damage arc, red edge when hurt, end card |
| `pickups.js` | ammo boxes and first-aid kits that come back after a while |
| `targets.js` | plywood range boards that fall back when shot and stand up again; `add(at, yaw, { slide, speed, popup })` makes one run to and fro or pop up |
| `doors.js` | doors that open by themselves as you walk up, swing away from you without hitting walls, and shut once you've gone |
| `drones.js` | hovering gun drones (the Test Site's model): they bob about one spot, turn to face you, show a laser, wind up and fire bursts; ten hits drop one and it comes back after 10 seconds. Hook it up with `shooter.onHit` |
| `range.js` | the demo's map: a start area, a lane, a two-storey house and a drone yard, built from boxes with WorldClay props. Not needed in your own game |

The models and sounds in `assets/` are WorldClay's own and come under the same MIT licence as the code.
The props in `assets/models/props/` (sandbags, oil drums, a jersey barrier, cones, crates, floodlights, warning signs,
and the house's table, chairs, kitchen units, fridge, desk, side table, rugs, lamp, radio, washing machine, bin, clock,
plant, pegboard and armchair) are from the
[WorldClay library](https://worldclay.com).

## Not in it yet

Slide, lean, mantle, ladders, moving platforms and touch controls.
