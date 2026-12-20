// One sortie from engine start to debrief: routes pilot input into the flight model, runs the
// active mission, turns flight events into sound, particles, camera kicks and HUD call-outs,
// and decides when the flight is over and why.
import { UNITS, PALETTE } from './config.js';
import { MISSIONS, createMissionRuntime, describeTarget, medalForScore, saveBestResult } from './missions.js';
import { createFlightState, placeAircraft, stepFlightModel, toggleEngineIgnition, refuelAndRepairWhenParked } from './flight-model.js';
import { buildKittiwakeAircraft, animateAircraftParts } from './aircraft-model.js';
import { createCameraRig, updateCameraRig, cycleCameraMode, kickCamera } from './camera-rig.js';
import { readPilotControls, takeQueuedActions, takePointerDrag } from './input-controls.js';
import { postHudMessage, collectCockpitWarnings } from './hud-instruments.js';
import { playSplash, playTouchdownChirp, playCrashImpact, playEngineCrank, updateFlightAudio, setAudioMuted, playUiClick, playThunder, playRingChime, playObjectiveFanfare, playCargoRelease } from './audio-engine.js';
import { emitExhaustPuff, emitWaterSpray, emitCrashExplosion, createWingtipVortexTrails, updateWingtipVortexTrails, resetWingtipVortexTrails, clearParticles, emitRingBurst, emitSmokeColumn } from './particles.js';
import { buildCockpitInterior, poseCockpitInterior, paintInstrumentPanel } from './cockpit.js';
import { sampleWindAt, cloudDensityAt, createWindState, describeWind } from './clouds-and-weather.js';
import { setArchipelagoMood, strikeLightning } from './world-assembly.js';
import { terrainHeightAt } from './terrain-islands.js';
import { createSeededRandom } from './rng.js';

export function createFlightSession({ world, scene, camera, audio, hud, input, particles, seed }) {
  const model = buildKittiwakeAircraft(world.envMap, world.lights.sunDirection);
  scene.add(model.root);
  const vortex = createWingtipVortexTrails();
  for (const t of vortex.trails) scene.add(t.mesh);
  scene.add(particles.smoke.points, particles.sparks.points);
  const missionGroup = new THREE.Group();
  scene.add(missionGroup);
  return {
    world, scene, camera, audio, hud, input, particles, seed, model, vortex, missionGroup,
    sim: createFlightState(), rig: createCameraRig(camera), cockpit: buildCockpitInterior(),
    wind: createWindState(seed), rng: createSeededRandom(seed * 5 + 3),
    mission: null, runtime: null, outcome: null, outcomeTimer: 0, paused: false, active: false,
    exhaustTimer: 0, time: 0,
  };
}

export function startMission(session, missionIndex) {
  const mission = MISSIONS[missionIndex];
  const { sim } = session;
  session.missionGroup.clear();
  clearParticles(session.particles);
  resetWingtipVortexTrails(session.vortex);
  Object.assign(sim, createFlightState());
  placeAircraft(sim, { ...mission.start, position: mission.start.position.clone() });
  sim.fuel = mission.fuel;
  sim.controls.flaps = mission.start.onGround ? 1 : 0;
  session.mission = mission;
  session.wind.storm = mission.storm;
  setArchipelagoMood(session.world, mission.mood, mission.storm);
  session.runtime = createMissionRuntime(mission, {
    group: session.missionGroup, particles: session.particles, audio: session.audio, sim, world: session.world, seed: session.seed,
    message: (text, colour) => postHudMessage(session.hud, text, colour),
    effects: {
      ringBurst: (position) => emitRingBurst(session.particles, position),
      flareSmoke: (origin, dt) => emitSmokeColumn(session.particles, origin, 0xff6a2a, 6, dt, 1.5, 6, 5),
      ringChime: () => playRingChime(session.audio),
      fanfare: () => playObjectiveFanfare(session.audio),
      cargoRelease: () => playCargoRelease(session.audio),
    },
    setStorm: (level) => {
      if (Math.abs(level - session.world.storm) > 0.01) setArchipelagoMood(session.world, mission.mood, level);
      session.wind.storm = level;
    },
  });
  session.outcome = null;
  session.outcomeTimer = 0;
  session.paused = false;
  session.active = true;
  session.rig.mode = 'chase';
  session.rig.initialised = false;
  session.model.root.visible = true;
  postHudMessage(session.hud, mission.title.toUpperCase(), PALETTE.hudAmber, 3);
}

function handlePilotActions(session, ui) {
  const { sim } = session;
  for (const action of takeQueuedActions(session.input)) {
    switch (action) {
      case 'flaps': sim.controls.flaps = (sim.controls.flaps + 1) % 3; postHudMessage(session.hud, `FLAPS ${[0, 15, 30][sim.controls.flaps]}°`, PALETTE.hudCyan, 1.2); break;
      case 'gear':
        if (sim.onGround && sim.surface !== 'water' && sim.controls.gearDown) {
          postHudMessage(session.hud, 'GEAR LOCKED · WEIGHT ON WHEELS', PALETTE.hudAmber, 1.4);
          break;
        }
        sim.controls.gearDown = !sim.controls.gearDown;
        postHudMessage(session.hud, sim.controls.gearDown ? 'WHEELS DOWN · RUNWAY' : 'WHEELS UP · WATER', PALETTE.hudCyan, 1.4);
        break;
      case 'engine': toggleEngineIgnition(sim); break;
      case 'camera': cycleCameraMode(session.rig); postHudMessage(session.hud, `${session.rig.mode.toUpperCase()} VIEW`, PALETTE.hudCyan, 1); break;
      case 'mouseSteer':
        session.input.settings.mouseSteer = !session.input.settings.mouseSteer;
        postHudMessage(session.hud, `MOUSE STEERING ${session.input.settings.mouseSteer ? 'ON' : 'OFF'}`, PALETTE.hudCyan, 1.2);
        break;
      case 'mute': setAudioMuted(session.audio, !session.audio.muted); break;
      case 'light': sim.controls.landingLight = !sim.controls.landingLight; break;
      case 'pause': ui.togglePause(); break;
      case 'restart': ui.restartMission(); break;
      case 'help': ui.toggleHelp(); break;
      case 'cargo': session.runtime?.onAction?.('cargo', sim); break;
      default: break;
    }
    if (action !== 'cargo') playUiClick(session.audio);
  }
}

function reactToFlightEvents(session) {
  const { sim, hud, audio, particles, rig } = session;
  for (const event of sim.events) {
    if (event.type === 'touchdown' || event.type === 'splashdown') {
      const fpm = Math.round(event.sinkRate * UNITS.fpm);
      const colour = event.quality >= 2 ? PALETTE.hudGreen : event.quality === 1 ? PALETTE.hudCyan : PALETTE.hudAmber;
      postHudMessage(hud, `${event.rating.toUpperCase()}  ·  ${fpm} FPM`, colour, 3.2);
      kickCamera(rig, Math.min(0.5, event.sinkRate * 0.08));
      if (event.type === 'splashdown') {
        playSplash(audio, Math.min(1.4, 0.5 + event.sinkRate * 0.25));
        emitWaterSpray(particles, sim.position.clone().setY(0.3), sim.velocity, 8);
      } else playTouchdownChirp(audio, Math.min(1, event.sinkRate / 4));
    } else if (event.type === 'crash') {
      playCrashImpact(audio);
      emitCrashExplosion(particles, sim.position.clone(), event.onWater);
      kickCamera(rig, 1.2);
      if (rig.mode === 'cockpit') rig.mode = 'orbit';
    } else if (event.type === 'engine-out') {
      postHudMessage(hud, 'ENGINE OUT — GLIDE TO WATER OR RUNWAY', PALETTE.hudRed, 4);
    } else if (event.type === 'engine-crank') {
      playEngineCrank(audio);
    } else if (event.type === 'engine-catch') {
      postHudMessage(hud, 'ENGINE RUNNING', PALETTE.hudGreen, 1.5);
    } else if (event.type === 'liftoff' && sim.stats.flightTime > 2) {
      postHudMessage(hud, 'AIRBORNE', PALETTE.hudCyan, 1.2);
    }
  }
  sim.events.length = 0;
}

function emitAircraftEffects(session, dt) {
  const { sim, particles, model } = session;
  session.exhaustTimer -= dt;
  if (session.exhaustTimer <= 0 && sim.engine.rpm > 300 && !sim.crashed) {
    session.exhaustTimer = sim.damage > 40 ? 0.03 : 0.06;
    for (const side of [-1, 1]) emitExhaustPuff(particles, new THREE.Vector3(side * 0.62, -0.45, -3.0).applyQuaternion(sim.quaternion).add(sim.position), sim.velocity, sim.damage);
  }
  const lowOverWater = sim.surface === 'water' && sim.position.y < 9 && sim.groundSpeed > 6 && !sim.crashed;
  if (lowOverWater) {
    const strength = sim.onGround ? Math.min(1.5, sim.groundSpeed / 18) : Math.max(0, 1 - sim.position.y / 9) * 0.8;
    for (const side of [-1, 1]) emitWaterSpray(particles, new THREE.Vector3(side * 1.4, -1.9, -0.5).applyQuaternion(sim.quaternion).add(sim.position).setY(0.25), sim.velocity, strength);
  }
  const vortexStrength = Math.min(1, Math.max(0, (sim.gLoad - 1.25) / 1.2)) + (sim.airspeed > 52 ? 0.12 : 0) + session.world.storm * 0.25;
  updateWingtipVortexTrails(session.vortex, sim, sim.crashed || sim.onGround ? 0 : vortexStrength);
  model.root.position.copy(sim.position);
  model.root.quaternion.copy(sim.quaternion);
}

function concludeMission(session, result) {
  const mission = session.mission;
  const sim = session.sim;
  let medal = 'none';
  if (result.success) {
    medal = mission.id === 'free-flight' ? medalForScore(session.runtime.summary().found, mission.medals) : medalForScore(result.score, mission.medals);
    result.newBest = saveBestResult(mission.id, { score: result.score, time: result.time, medal });
  }
  session.outcome = {
    ...result, medal, missionTitle: mission.title,
    stats: [
      ...(result.details ?? []),
      ['Max speed', `${Math.round(sim.stats.maxSpeed * UNITS.knots)} kt`],
      ['Max altitude', `${Math.round(sim.stats.maxAltitude * UNITS.feet).toLocaleString('en-US')} ft`],
      ['Distance', `${(sim.stats.distance / 1852).toFixed(1)} nm`],
      ['Fuel left', `${Math.round(sim.fuel * 100)}%`],
      ['Airframe', `${Math.round(100 - sim.damage)}%`],
    ],
  };
  session.outcomeTimer = result.success ? 2.2 : 2.8;
}

export function updateFlightSession(session, dt, ui) {
  const { sim, input, world } = session;
  session.time += dt;
  if (!session.active) return null;
  handlePilotActions(session, ui);
  if (session.paused) return null;
  if (!sim.crashed && !session.outcome) readPilotControls(input, sim.controls, dt);
  const density = cloudDensityAt(world.clouds, sim.position);
  const wind = sampleWindAt(session.wind, sim.position, session.time, density);
  stepFlightModel(sim, dt, { wind, obstacles: world.obstacles, turbulence: density + session.wind.storm * 0.8 });
  reactToFlightEvents(session);
  if (!session.outcome) {
    const result = sim.crashed
      ? { success: false, headline: 'Crashed', reason: `${sim.crashed.reason} at ${sim.crashed.speedKnots} kt`, score: 0, time: session.runtime.elapsed() }
      : session.runtime.update(dt, sim, session.time);
    if (result) concludeMission(session, result);
    if (session.mission.id !== 'ring-run') refuelAndRepairWhenParked(sim, dt);
  }
  if (session.wind.storm > 0.6 && session.rng.chance(dt * 0.08)) { strikeLightning(world); playThunder(session.audio); }
  emitAircraftEffects(session, dt);
  animateAircraftParts(session.model, sim, dt, session.time);
  updateCameraRig(session.rig, sim, dt, takePointerDrag(input));
  session.model.pilot.visible = session.rig.mode !== 'cockpit';
  if (session.rig.mode === 'cockpit') refreshCockpit(session);
  updateFlightAudio(session.audio, sim, !session.paused);
  if (session.outcome) {
    session.outcomeTimer -= dt;
    if (session.outcomeTimer <= 0 && !session.outcome.shown) {
      session.outcome.shown = true;
      return session.outcome;
    }
  }
  return null;
}

export function refreshCockpit(session) {
  const { sim } = session;
  poseCockpitInterior(session.cockpit, sim, session.world.lights);
  const target = session.runtime?.target();
  const objective = target ? { ...target, distance: Math.hypot(target.x - sim.position.x, target.z - sim.position.z) } : null;
  paintInstrumentPanel(session.cockpit.panel, sim, session.world.chart, objective);
}

function predictTerrainConflict(sim) {
  if (sim.onGround || sim.verticalSpeed > -2) return false;
  for (const t of [3, 6]) {
    const p = sim.position.clone().addScaledVector(sim.velocity, t);
    if (p.y < Math.max(0, terrainHeightAt(p.x, p.z)) + 15 && sim.surface !== 'runway') {
      if (terrainHeightAt(p.x, p.z) > 2) return true;
    }
  }
  return false;
}

// Behind the title screen the Kittiwake circles the islands on a scripted, banked orbit.
export function flyTitleScreenDemo(session, dt) {
  const { sim, rig } = session;
  session.time += dt;
  const radius = 950, speed = 60;
  const angle = session.time * speed / radius + 1.2;
  const position = new THREE.Vector3(700 + Math.cos(angle) * radius, 290 + Math.sin(session.time * 0.21) * 25, -900 + Math.sin(angle) * radius);
  const headingDeg = (THREE.MathUtils.radToDeg(Math.atan2(-Math.sin(angle), -Math.cos(angle))) + 360) % 360;
  placeAircraft(sim, { position, headingDeg, pitchDeg: 2, bankDeg: 18, speed, gearDown: false, throttle: 0.7 });
  sim.controls.rollInput = sim.controls.aileronDeflection = 0.15;
  animateAircraftParts(session.model, sim, dt, session.time);
  updateWingtipVortexTrails(session.vortex, sim, 0.35);
  session.model.root.position.copy(sim.position);
  session.model.root.quaternion.copy(sim.quaternion);
  session.model.root.visible = true;
  rig.mode = 'orbit';
  rig.orbitDistance = 30;
  updateCameraRig(rig, sim, dt);
  updateFlightAudio(session.audio, sim, false);
}

export function composeHudView(session, width, height) {
  const { sim, camera } = session;
  const target = session.runtime ? describeTarget(session.runtime.target(), sim, camera, width, height) : null;
  let flightPathPoint = null;
  if (sim.airspeed > 8 && session.rig.mode !== 'cockpit') {
    const p = sim.position.clone().addScaledVector(sim.velocity.clone().normalize(), 400).project(camera);
    if (p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) flightPathPoint = { x: (p.x + 1) / 2 * width, y: (1 - p.y) / 2 * height };
  }
  return {
    visible: session.active && !session.paused && !session.outcome?.shown, sim, target, flightPathPoint,
    banner: session.runtime?.banner(), chart: session.world.chart, wind: describeWind(session.wind),
    warnings: collectCockpitWarnings(sim, predictTerrainConflict(sim)), time: session.time,
    cameraMode: session.rig.mode,
    hint: 'H help · C camera · F flaps · G wheels · P pause',
  };
}
