// Deterministic photo moments for ?shot=cover|cockpit|mission|landing. Each stages a real
// mission state, flies the aircraft kinematically into position so trails and particles form,
// frames the camera and signals window.__shotReady once the frame is on screen.
import { MOODS } from './config.js';
import { placeAircraft } from './flight-model.js';
import { startMission, refreshCockpit } from './game-session.js';
import { animateAircraftParts } from './aircraft-model.js';
import { updateWingtipVortexTrails, emitExhaustPuff, updateParticleSystem, emitWaterSpray, emitSmokeColumn } from './particles.js';
import { setArchipelagoMood, animateArchipelago } from './world-assembly.js';
import { updateCameraRig } from './camera-rig.js';
import { postHudMessage } from './hud-instruments.js';

const SHOT_PLANS = {
  cover: {
    mission: 0, mood: { ...MOODS.golden, sunAzimuth: 302, sunElevation: 7.5 },
    prepare: (rt, sim, world) => {
      rt.skipTo(1);
      [[347, -134], [549, -124]].forEach(([x, z], i) => Object.assign(world.life.fleet.sailboats[i], { cx: x, cz: z, radius: 2 }));
    },
    pose: { position: [866, 170, 100], headingDeg: 326.3, pitchDeg: 3, bankDeg: -10, speed: 63, gearDown: false, throttle: 0.82 },
    controls: { rollInput: -0.2, pitchInput: 0.1, flaps: 0 },
    camera: { mode: 'chase', back: 12.5, up: 2.3, side: -1.9, lookAhead: 70, lookUp: 2.3, fov: 58, bankFollow: 0.3 },
    time: 41.3,
  },
  cockpit: {
    mission: 0, mood: { ...MOODS.golden, sunAzimuth: 238, sunElevation: 12 },
    prepare: (rt) => rt.skipTo(12),
    pose: { position: [-45, 32, 835], headingDeg: 180, pitchDeg: -1.5, bankDeg: 9, speed: 58, gearDown: false, throttle: 0.7 },
    controls: { rollInput: 0.25, pitchInput: -0.05, flaps: 0 },
    camera: { mode: 'cockpit' },
    time: 218.6,
  },
  mission: {
    mission: 1, mood: { ...MOODS.golden, sunAzimuth: 198, sunElevation: 12 },
    prepare: (rt) => rt.setPhase('toHarbour'),
    pose: { position: [-150, 17, 1305], headingDeg: 272, pitchDeg: 1.5, bankDeg: -6, speed: 37, gearDown: false, throttle: 0.3 },
    controls: { rollInput: -0.08, pitchInput: 0.05, flaps: 2 },
    camera: { mode: 'chase', back: 15, up: 4.6, side: -6.5, lookAhead: 90, lookUp: -3.5, fov: 60, bankFollow: 0.4 },
    trails: 0.2,
    time: 96.4,
  },
  landing: {
    mission: 1, mood: { ...MOODS.dusk },
    prepare: (rt) => rt.setPhase('toRunway'),
    pose: { position: [1000, 29, 2300], headingDeg: 0, pitchDeg: 3.5, bankDeg: 1.5, speed: 34, gearDown: true, throttle: 0.32 },
    controls: { rollInput: 0.02, pitchInput: 0.15, flaps: 2, landingLight: true },
    camera: { mode: 'chase', back: 13.5, up: 5.2, side: -3.6, lookAhead: 120, lookUp: -12, fov: 60, bankFollow: 0.2 },
    trails: 0.15,
    time: 377.2,
  },
};

function frameStagedCamera(camera, sim, plan) {
  const { forward, right } = sim.axes;
  const flatForward = forward.clone().setY(forward.y * 0.5).normalize();
  const up = new THREE.Vector3(0, 1, 0).lerp(sim.axes.up, plan.bankFollow).normalize();
  camera.position.copy(sim.position).addScaledVector(flatForward, -plan.back).addScaledVector(up, plan.up).addScaledVector(right, plan.side);
  camera.up.copy(up);
  camera.lookAt(sim.position.clone().addScaledVector(flatForward, plan.lookAhead).addScaledVector(up, plan.lookUp));
  camera.fov = plan.fov;
  camera.near = 1;
  camera.updateProjectionMatrix();
}

export function readShotRequest() {
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  return { shot: shot && SHOT_PLANS[shot] ? shot : null, seed: Math.max(1, Number.parseInt(params.get('seed') ?? '1', 10) || 1) };
}

export function stageScreenshot(name, { session, world, particles, renderFrame, hud }) {
  const plan = SHOT_PLANS[name];
  startMission(session, plan.mission);
  MOODS.staged = plan.mood;
  setArchipelagoMood(world, 'staged', session.mission.storm);
  plan.prepare(session.runtime, session.sim, world);
  const sim = session.sim;
  const final = new THREE.Vector3(...plan.pose.position);
  const warmup = 2.4, dt = 1 / 60;
  placeAircraft(sim, { ...plan.pose, position: final.clone() });
  const velocity = sim.velocity.clone();
  placeAircraft(sim, { ...plan.pose, position: final.clone().addScaledVector(velocity, -warmup) });
  Object.assign(sim.controls, plan.controls);
  sim.controls.elevatorDeflection = sim.controls.pitchInput;
  sim.controls.aileronDeflection = sim.controls.rollInput;
  sim.engine.rpm = 700 + 2000 * plan.pose.throttle + sim.airspeed * 3;
  sim.frozen = true;
  session.hud.messages.length = 0;
  let time = plan.time - warmup;
  session.runtime.update(plan.time - warmup, sim, time);
  const stagingWind = new THREE.Vector3(8.5, 0, -2.5);
  const plumeTint = name === 'landing' ? 0x8c787c : 0xc4b5aa;
  for (let t = 0; t < 45; t += 0.15) { // let the volcano plume and harbour chimney smoke build up before the moment
    emitSmokeColumn(particles, world.crater.smokeVent, plumeTint, 4.2, 0.15, 30, 10, 62, { alpha: 0.28, lifeMin: 13, lifeMax: 20, growScale: 0.5 });
    if (name === 'mission') {
      for (let i = 0; i < world.town.chimneys.length; i += 2) {
        emitSmokeColumn(particles, world.town.chimneys[i], 0xe2dcd4, 0.65, 0.15, 0.8, 3.2, 2.4, { alpha: 0.24, lifeMin: 5, lifeMax: 8, growScale: 0.55 });
      }
    }
    updateParticleSystem(particles, 0.15, stagingWind, 720, 60);
  }
  const pixelScale = 720 / (2 * Math.tan(THREE.MathUtils.degToRad(plan.camera.fov ?? 60) / 2));
  for (let t = 0; t < warmup; t += dt) {
    time += dt;
    sim.position.addScaledVector(velocity, dt);
    if (plan.releaseLead && Math.abs(warmup - t - plan.releaseLead) < dt / 2) plan.afterWarmup(session.runtime, sim);
    session.runtime.update(dt, sim, time);
    emitExhaustPuff(particles, new THREE.Vector3(0.62, -0.45, -3).applyQuaternion(sim.quaternion).add(sim.position), sim.velocity, 0);
    if (sim.position.y < 9) emitWaterSpray(particles, sim.position.clone().setY(0.3), sim.velocity, 0.6);
    updateWingtipVortexTrails(session.vortex, sim, plan.trails ?? 0.6);
    animateAircraftParts(session.model, sim, dt, time);
    animateArchipelago(world, { time, dt, focus: sim.position, camera: session.camera, wind: stagingWind, particles, aircraftPosition: sim.position, playerVelocity: sim.velocity, pixelScale });
    updateParticleSystem(particles, dt, stagingWind, 720, 60);
  }
  sim.gLoad = 1.0 + Math.abs(plan.pose.bankDeg) / 60;
  session.time = time;
  session.model.root.position.copy(sim.position);
  session.model.root.quaternion.copy(sim.quaternion);
  if (plan.camera.mode === 'cockpit') {
    session.rig.mode = 'cockpit';
    session.rig.initialised = false;
    session.model.pilot.visible = false;
    updateCameraRig(session.rig, sim, 0);
  } else {
    session.rig.mode = 'chase';
  }
  session.stagedCamera = plan.camera.mode === 'cockpit' ? null : (camera) => frameStagedCamera(camera, sim, plan.camera);
  if (name === 'mission') postHudMessage(hud, 'PORT CORAL  ·  WHEELS UP FOR WATER', '#4dd2ff', 60);
  if (name === 'landing') postHudMessage(hud, 'ON GLIDE PATH  ·  2 WHITE · 2 RED', '#7dff9a', 60);
  for (const m of hud.messages) m.life = m.total - 1;
  if (session.rig.mode === 'cockpit') refreshCockpit(session);
  renderFrame(0);
  renderFrame(0);
  requestAnimationFrame(() => {
    renderFrame(0);
    window.__shotReady = true;
  });
}
