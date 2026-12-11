# Status

## Done
- **First-person controller** (5 Dec 2026): taken from the Test Site game and made standalone. Settings are passed in
  (sensitivity, invert Y, field of view, hold or toggle for crouch and sprint, key bindings). It pushes physics objects
  and a gamepad's Start button pauses.  Tested by script in the
  browser: run 4.57 m/s, sprint 7.01, stairs to 1.8 m, kerbs to 30 cm, 50 cm blocks, 30° slope climbs, 60° doesn't,
  the crawl space needs a crouch, crates get pushed, and the camera is smooth at 144 fps.
- **MIT licence** (founder, 5 Dec), for the models and sounds too (founder, 5 Dec: "MIT like the code").

- **Simpler layout** (6 Dec, founder: "hard to find, overly engineered, complex, pretentious ... make the main image
  smaller ... kiss"): one controller, flat: `index.html` is the demo, the code is in `src/` (with what was `shared/`),
  the models and sounds in `assets/`. The README keeps the founder's title and line, the picture at 480 wide, how to
  try it, a short how-to-use and the licence. The demo loads from the new layout with no errors or missing files.

## Done, not yet played by hand
- **The shooter layer**, merged into `main` on 6 Dec (PR #1, founder: "Yes, merge it") (founder, 5 Dec: "need to put the hands and gun
  in to it ... and the pickups, health, etc. Can use our game hud too"). The Test Site's submachine gun and arms
  (gun code written fresh), impacts, holes, tracers, cases, barrel smoke, sounds, its HUD, health that comes back,
  ammo and first-aid pickups and range boards, in `src/shooter.js` and the files beside it. Tested by script
  in a hidden browser pane: firing, a board falling, holes and cases, the empty reload, the sights with the zoom and
  slower mouse, first aid, the damage arc, death, the end card and respawn. Not checked at full frame rate, by hand
  with a mouse, or with a gamepad; the reload and recoil feel are unjudged.
- **First-shot stall fixed** (6 Dec, founder: "FPS drop on first gunshot"): the first shot took 555 ms because the
  graphics card built the flash, spark and smoke shaders then. `shooter.load()` now builds them, and sends up every
  picture in the scene, while loading. Measured in the pane: first shot about 11 ms, later shots 5 to 9 ms.
- **New demo map** (6 Dec; founder: "one lane range with targets static and moving, one mock up house w rooms *use my
  assets* - basic, same wood, like siege game training. stairs. one turret range with barriers", "a few doors as per my
  test site door behaviour", then "change the turret to the drone bots from the test site game. have them hover around
  the same spot, bob ... remove the big signs ... remove the random corridor"), in `src/range.js`:
  - a covered start area with ammo and first aid (no signs, no hint line at the top)
  - the lane: 12 boards from 10 to 50 m, standing, sliding on rails (two speeds) and popping up
  - the house: two plywood floors with stairs, six doors that open as you come (`doors.js`, the Test Site's rule written
    fresh), framed doorways, windows with sills, 10 boards, and 15 kinds of WorldClay furniture (table, chairs, kitchen
    units, fridge, washing machine, desk, rugs, lamps, clock, plants, armchair and more)
  - the drone yard, open to the lane side: two of the Test Site's hover drones at their 1.5 size (`drones.js`), each
    bobbing and drifting about its spot; when it sees you its eye goes red, a laser shows, and after 0.8 s it fires
    bursts of 3 for 7 health each; ten hits drop it to the ground and it comes back after 10 s. Barriers, sandbags,
    plywood walls, drums, first aid and ammo along the way
  - fixes after the founder's first look (6 Dec: "all doors and doorframes jittery / mesh overlap", "drone bullets stay
    in air after i kill drone", "remove that tool board"): the walls now stop where a door frame or window sill starts,
    so no two surfaces sit on top of each other and flicker; bullet holes go only on things that never move (not
    drones, doors or pushable crates); the pegboard and the two radios (tiny white boxes) are gone; the clock sits on
    its wall; the door leaves are 2 cm wider so less light shows round them
  Checked by script in the hidden pane: doors, stairs, sliders and pop-ups as before; a drone took the player from 100
  to 16 health in 7 s standing in the open; drones went down in about 0.9 s of fire, fell and came back after 10 s; the
  house props and frames looked right in screenshots; no console errors; 40 to 48 draw calls. Frame timing in the
  hidden pane isn't reliable; not played by hand; how hard the drones are is unjudged.

- **Front page line** (6 Dec, founder: "instead of worldclay link, add a 'Try the controller in our Test Site Demo on
  Worldclay.com' and use one of the hd demo images", then "post without comment i update later"): the README opens
  with the Test Site gate-at-dusk render (`images/test-site.jpg`, 1920x1080, from the Test Site's 4 Dec renders) and
  that line, with no link yet; the founder adds it once the demo is on worldclay.com.
- **Link to the full demo** (9 Dec, founder: "link to the full demo on our site"): the README line now ends
  "Play the full demo on WorldClay", linking to the live Test Site page,
  https://worldclay.com/projects/ab85e090-0d32-4aea-b2ef-640f084aa829, and the picture links there too. The repo's
  website field points there as well. Beside the link (founder, 9 Dec): "(it runs smoothly on my RTX 3070, but takes a
  while to load)".
- **How it was made, and the assets link** (11 Dec, founder: "git page needs updating", "both", then "Yes, push it"):
  a paragraph under the feature line says the Test Site was made with Blender and AI (Claude for the code and models,
  ElevenLabs for the sound and music) and links the 1950s Test Site collection on WorldClay
  (https://worldclay.com/assets?collection=test-site-1950s), free to use in your own games through the WorldClay
  connector. The licence section adds that the assets on WorldClay itself come under WorldClay's own terms.
- **The test-range props stay MIT** (11 Dec, founder: "i dont realyl care about those, they're shit props"): the 22
  WorldClay props in `assets/models/props` stay in the repo under MIT with everything else.
- **Gameplay video** (11 Dec, founder: "wb the video upload to that page?"): a minute of Test Site play with sound
  (the founder's "Test Site Demo" clip, made 720p and 9.5 MB to fit GitHub's 10 MB video limit) plays on the README,
  above "Try it". It's a GitHub attachment, uploaded through a draft issue that wasn't posted; it isn't in the repo.

## Waiting on the founder
- **Public since 6 Dec** (founder: "make it public"): https://github.com/Maathony/first-person-controller (renamed from worldclay-controllers on 6 Dec, founder: "Yes, rename it"; the local folder is still `GitHub\worldclay-controllers`), with the
  shooter, the demo map and the Test Site picture on `main`.

## Later, only if asked for
- More controllers (third person, vehicle) in their own folders.
- Slide, lean, mantle, ladders, moving platforms, touch controls.
