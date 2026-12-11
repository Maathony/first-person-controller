# First-person controller

A solid first-person controller for three.js and Rapier, built for my Test Site level demo.
**[Play the full demo on WorldClay](https://worldclay.com/projects/ab85e090-0d32-4aea-b2ef-640f084aa829)** 
(it runs smoothly on my RTX 3070, but takes a while to load. Uses about 5GB memory so may crash on smaller PCs)

Walk, sprint, crouch, jump, stairs, slopes, mouse and gamepad, and it pushes things about. Add the optional gun for
two arms holding a submachine gun, with recoil, aiming, reloads, bullet holes, sound, a HUD, health and pickups.

The Test Site was made with Blender and AI: Claude for the code and models, ElevenLabs for the sound and music. Its
1950s assets are free to use in your own games, even paid ones: see the
[1950s Test Site collection](https://worldclay.com/assets?collection=test-site-1950s) on WorldClay, Claude downloads
them for you through the WorldClay connector.

https://github.com/user-attachments/assets/f0bb94ee-5edd-45cf-b879-5a847f48a796

## Try it

No build step. Serve the folder and open it in a browser:

```
python -m http.server 8000
```

then go to http://localhost:8000. The demo has a shooting lane, a two-storey house and a yard with two drones.

## Use it

Copy `src/` into your project. It needs `three` and `@dimforge/rapier3d-compat`.

```js
import { FirstPersonController } from './src/controller.js';

const player = new FirstPersonController({ RAPIER, world, camera, domElement: renderer.domElement });
player.teleport(new THREE.Vector3(0, 0, 0)); // the feet

renderer.setAnimationLoop(() => {
  timer.update();
  player.update(timer.getDelta()); // moves the player, steps the world, places the camera
  renderer.render(scene, camera);
});
```

Every setting (speed, jump, mouse, keys, field of view) is in `src/tuning.js`; pass any of them to the constructor.

For the gun, also link `src/hud.css` and add:

```js
import { Shooter } from './src/shooter.js';

const shooter = new Shooter({ RAPIER, world, scene, camera, renderer, player });
await shooter.load();
// in the loop, after player.update(dt):
shooter.update(dt);
shooter.render(); // use this instead of renderer.render
```

`index.html` shows it all working together.

## Licence

MIT: use it in anything, free or paid, and keep the licence notice. That covers the models and sounds in `assets`
too. See [LICENSE](./LICENSE). The assets on WorldClay itself come under WorldClay's own terms.

<a href="https://worldclay.com/projects/ab85e090-0d32-4aea-b2ef-640f084aa829"><img src="images/test-site.jpg" width="480" alt="The Test Site at dusk: a robot at the gate"></a>
