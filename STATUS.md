# Status

## Done
- **First-person controller** (5 Dec 2026): taken from the Test Site game and made standalone. Settings are passed in
  (sensitivity, invert Y, field of view, hold or toggle for crouch and sprint, key bindings). It pushes physics objects
  and a gamepad's Start button pauses. A grey-box demo course is in `first-person/index.html`. Tested by script in the
  browser: run 4.57 m/s, sprint 7.01, stairs to 1.8 m, kerbs to 30 cm, 50 cm blocks, 30° slope climbs, 60° doesn't,
  the crawl space needs a crouch, crates get pushed, and the camera is smooth at 144 fps. Not tried by hand with a real
  mouse lock or a gamepad yet.
- **MIT licence** (founder, 5 Dec).

## Waiting on the founder
- Try the demo by hand. The repo stays private until the founder has (founder, 5 Dec: "dont make it live until i test it").
- Then the founder's OK to make it public.

## Later, only if asked for
- More controllers (third person, vehicle) in their own folders.
- WorldClay models in the demo. WorldClay's terms don't allow model files to be put where others can download them,
  so a public repo can't hold them as they stand.
- Slide, lean, mantle, ladders, moving platforms, touch controls.
