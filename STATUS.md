# Status

## Done
- **First-person controller** (5 Dec 2026): taken from the Test Site game and made standalone. Settings are passed in
  (sensitivity, invert Y, field of view, hold or toggle for crouch and sprint, key bindings). It pushes physics objects
  and a gamepad's Start button pauses. A grey-box demo course is in `first-person/index.html`. Tested by script in the
  browser: run 4.57 m/s, sprint 7.01, stairs to 1.8 m, kerbs to 30 cm, 50 cm blocks, 30° slope climbs, 60° doesn't,
  the crawl space needs a crouch, crates get pushed, and the camera is smooth at 144 fps.
- **MIT licence** (founder, 5 Dec), for the models and sounds too (founder, 5 Dec: "MIT like the code").

## In progress
- **The shooter layer**, on branch `first-person-shooter`, not merged (founder, 5 Dec: "need to put the hands and gun
  in to it ... and the pickups, health, etc. Can use our game hud too"). The Test Site's submachine gun and arms
  (gun code written fresh), impacts, holes, tracers, cases, barrel smoke, sounds, its HUD, health that comes back,
  ammo and first-aid pickups and range boards, in `first-person/shooter.js` and the files beside it. The demo has a
  shooting range and a red floor that hurts. Tested by script in a hidden browser pane (about 1 frame a second):
  firing, a board falling, holes and cases, the empty reload refilling to 32 / 160, the sights lining up with the
  zoom and slower mouse, the first-aid kit (+30), the damage arc, death, the end card and respawn. Not checked at
  full frame rate, by hand with a mouse, or with a gamepad; the reload and recoil feel are unjudged.

## Waiting on the founder
- Try the demo by hand (`python -m http.server` in the repo, then open /first-person/). The repo stays private until
  the founder has (founder, 5 Dec: "dont make it live until i test it").
- Then the OK to merge the shooter branch, and later to make the repo public.

## Later, only if asked for
- More controllers (third person, vehicle) in their own folders.
- Slide, lean, mantle, ladders, moving platforms, touch controls.
