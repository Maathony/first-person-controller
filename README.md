# WorldClay controllers

Player controllers for three.js and Rapier.

![The Test Site at dusk: a robot at the gate](./images/test-site.jpg)

Try the controller in our Test Site Demo on Worldclay.com

| Controller | |
|---|---|
| [First person](./first-person/) | walk, sprint, crouch, jump, stairs, slopes, gamepad, pushing objects; optional gun and arms, HUD, health, pickups |

Each controller is a folder with its code, a README and a demo page. `shared/` holds what they all use: springs and
smoothing, keyboard and gamepad input. To use one, copy its folder and `shared/` into your project.

## Run the demos

They load three.js and Rapier from a CDN, so there's no build step. Serve the folder over http, for example:

```
python -m http.server 8000
```

then open http://localhost:8000.

## Licence

MIT: use it in anything, free or paid, and keep the licence notice. That covers the models and sounds in the demos'
`assets` folders too. See [LICENSE](./LICENSE).
