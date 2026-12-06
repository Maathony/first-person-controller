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
- **New demo map** (6 Dec; founder: "one lane range with targets static and moving, one mock up house w rooms *use my
  assets* - basic, same wood, like siege game training. stairs. one turret range with barriers", "a few doors as per my
  test site door behaviour", turrets "shoot, kill it"), in `first-person/range.js`:
  - a covered start area with ammo, first aid and signs; the objective line changes with where you are
  - the lane: 12 boards from 10 to 50 m, standing, sliding on rails (two speeds) and popping up
  - the house: two plywood floors with stairs, six doors that open as you come (`doors.js`, the Test Site's rule written
    fresh), windows, 10 boards, and WorldClay furniture (table, chairs, kitchen units, fridge, desk, side table)
  - the turret yard: two turrets (`turret.js`: red laser, wind-up, bursts of 5 for 5 health each, ten hits to put one
    down for 10 s), barriers and sandbags to crouch behind, plywood walls, drums, first aid and ammo along the way
  Checked by script in the hidden pane: walked in the front door, through the office and out the back (all three doors
  opened), up the stairs to the landing and through an upstairs door; standing in the open by both turrets killed the
  player in 5 s at the old 7 damage (now 5); ten rounds dropped a turret and it came back; sliders run their full width;
  pop-ups go up and down; no console errors; first frame 7 ms and first shot 8 ms. Not played by hand; how hard the
  turrets are is unjudged.

## Waiting on the founder
- Try the demo by hand (`python -m http.server` in the repo, then open /first-person/). The repo stays private until
  the founder has (founder, 5 Dec: "dont make it live until i test it").
- Then the OK to merge the shooter branch, and later to make the repo public.
- Before it goes public: whether the WorldClay props (now 14) can be shared under MIT in this repo (WorldClay's own
  terms say library files aren't shared on their own), or swapped for boxes.

## Later, only if asked for
- More controllers (third person, vehicle) in their own folders.
- Slide, lean, mantle, ladders, moving platforms, touch controls.
