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
  ammo and first-aid pickups and range boards, in `first-person/shooter.js` and the files beside it. Tested by script
  in a hidden browser pane: firing, a board falling, holes and cases, the empty reload, the sights with the zoom and
  slower mouse, first aid, the damage arc, death, the end card and respawn. Not checked at full frame rate, by hand
  with a mouse, or with a gamepad; the reload and recoil feel are unjudged.
- **First-shot stall fixed** (6 Dec, founder: "FPS drop on first gunshot"): the first shot took 555 ms because the
  graphics card built the flash, spark and smoke shaders then. `shooter.load()` now builds them, and sends up every
  picture in the scene, while loading. Measured in the pane: first shot about 11 ms, later shots 5 to 9 ms.
- **New demo map: a training range** (6 Dec, founder: "do it more like a tactical gun training range, obv keep it
  basic, drag in a few worldclay items"), in `first-person/range.js`. A roofed firing line with six bays, 25 boards
  (10, 25 and 50 m down the lanes, six in an open-topped three-room shoot house, four behind a window wall), a
  barricade course with a tower (stairs up, ramp down), low walls, crate steps and a crawl gap, earth berms round
  it, and seven WorldClay props (sandbags, oil drums you can shoot about, a jersey barrier, cones, crates,
  floodlights, warning signs; about 12 MB). Walked by script: the tower route, the 30 cm wall walks up and 50 cm
  blocks, the crawl gap needs a crouch, the shoot house doors are clear. Not walked by hand.

## Waiting on the founder
- Try the demo by hand (`python -m http.server` in the repo, then open /first-person/). The repo stays private until
  the founder has (founder, 5 Dec: "dont make it live until i test it").
- Then the OK to merge the shooter branch, and later to make the repo public.
- Before it goes public: whether the WorldClay range props can be shared under MIT in this repo (WorldClay's own
  terms say library files aren't shared on their own), or swapped for boxes.

## Later, only if asked for
- More controllers (third person, vehicle) in their own folders.
- Slide, lean, mantle, ladders, moving platforms, touch controls.
