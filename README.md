# skyward-archipelago-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/pangpeng11/skyward-archipelago-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/pangpeng11/skyward-archipelago-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

SKYWARD: Archipelago Courier is a golden-hour, low-poly 3D flight game: fly the Kittiwake K-2 amphibious floatplane over a hand-made tropical archipelago through ring races, cargo runs, a storm rescue and free flight. Terrain, sea, sky, aircraft, instruments, sound and music are all generated in code and run in the browser from static files.

## Run it

```sh
node serve.ts  # then open http://localhost:8080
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
| I | Engine start / stop (shut down on runway or water to refuel) |
| Space | Release cargo |
| L | Landing light |
| C | Camera: chase / cockpit / orbit / tower |
| V | Mouse steering |
| M | Mute |
| P / Esc | Pause |
| R | Restart mission |
| H | Help |
| Gamepad | Sticks fly · triggers throttle · bumpers rudder · A flaps · B wheels · X camera · Y engine · Menu pause |

## Missions

- **Ring Run** — fourteen glowing rings around the islands against the clock, one of them under the bridge; fuel is tight at full throttle.
- **Cargo Courier** — land on the water at Port Coral pier to load a crate, air-drop it onto Beacon Point, then land on runway 36.
- **Storm Rescue** — the weather worsens as you search; find the boat by its flare, land on the swell beside it and fly the crew home.
- **Free Flight** — log the five sights of the archipelago and practise water and runway landings.

Wheels down for the runway, wheels up for the sea. The PAPI lights show two white and two red on a perfect approach. Touchdowns are rated by sink rate; hard impacts cost airframe health and thrust.

## Hand-in

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts   # copies game/ + screenshots/, writes out/dossier.json
npm i && node shots.mjs               # re-captures the four screenshots from ?shot= staging
```

License: MIT.

---

<sub>Entered on [make.fun](https://make.fun/?ref=7k4kqf94&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
