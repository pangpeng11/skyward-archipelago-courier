# SKYWARD: Archipelago Courier

A golden-hour, low-poly flight game over a hand-made tropical archipelago, playable in any desktop
browser from static files. Fly the **Kittiwake K-2**, an amphibious high-wing floatplane, through
four sorties: a ring race around the islands, a harbour-to-lighthouse cargo run, a storm rescue that
ends with a landing on open water, and free flight.

Everything — terrain, sea, clouds, aircraft, instruments, sound and music — is generated in code.
The only third-party file is the vendored three.js r158 build (`game/vendor/three.min.js`).

## Play

```sh
node serve.ts            # then open http://localhost:8080
```

## Controls

| Keys | Action |
| --- | --- |
| W / S or Shift / Ctrl | Throttle up / down |
| Arrow keys | Pitch and roll (Up = nose down; invert in Settings) |
| A / D (or Q / E) | Rudder |
| F | Flaps 0 / 15 / 30 |
| G | Wheels down (runway) / up (water) |
| B | Wheel brakes |
| I | Engine start / stop |
| Space | Release cargo |
| L | Landing light |
| C | Camera: chase / cockpit / orbit / tower |
| V | Mouse steering |
| M | Mute |
| P / Esc | Pause |
| R | Restart mission |
| H | Help |

## Hand-in

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts   # copies game/ + screenshots/, writes out/dossier.json
npm i && node shots.mjs               # re-captures the four screenshots from ?shot= staging
```

## Layout

- `game/index.html` — page, styles, canvases
- `game/src/main.js` — boot and frame loop
- `game/src/world-assembly.js` — puts the archipelago together and animates it
- `game/src/terrain-islands.js`, `ocean.js`, `sky-and-lighting.js`, `clouds-and-weather.js` — the world
- `game/src/landmarks.js`, `vegetation-and-town.js`, `glow-lights.js` — airfield, lighthouse, bridge, turbines, town, forests, lights
- `game/src/aircraft-model.js`, `flight-model.js`, `camera-rig.js`, `cockpit.js` — the aircraft, its physics and views
- `game/src/hud-instruments.js`, `missions.js`, `rings-and-objectives.js`, `game-session.js`, `ui-screens.js` — the game
- `game/src/particles.js`, `audio-engine.js`, `input-controls.js`, `screenshot-staging.js` — effects, sound, input, store shots

License: MIT.
