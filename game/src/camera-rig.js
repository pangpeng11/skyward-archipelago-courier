// Camera rig: a lagging chase view that leans with the aircraft, a cockpit seat, a free orbit
// and a tower/flyby view. The chase view smooths orientation rather than position so it never
// swings out from behind the pilot, and widens its field of view with speed.
import { RUNWAY } from './config.js';
import { terrainHeightAt } from './terrain-islands.js';
import { clamp, dampTowards } from './rng.js';

export const CAMERA_MODES = ['chase', 'cockpit', 'orbit', 'tower'];
const PILOT_EYE = new THREE.Vector3(-0.3, 0.9, -1.02);

export function createCameraRig(camera) {
  return {
    camera, mode: 'chase',
    smoothQuat: new THREE.Quaternion(), initialised: false,
    orbitYaw: 2.4, orbitPitch: 0.18, orbitDistance: 26,
    towerSpot: new THREE.Vector3(), shakeTime: 0, impulse: 0, fov: 60,
    chaseDistance: 15.5, chaseHeight: 3.3, turbulence: 0,
  };
}

export function cycleCameraMode(rig) {
  rig.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(rig.mode) + 1) % CAMERA_MODES.length];
  rig.initialised = false;
  return rig.mode;
}

export function kickCamera(rig, strength) {
  rig.impulse = Math.max(rig.impulse, strength);
}

function chooseTowerSpot(rig, sim) {
  const nearAirfield = Math.hypot(sim.position.x - RUNWAY.x, sim.position.z - RUNWAY.z) < 2600;
  if (nearAirfield) {
    rig.towerSpot.set(RUNWAY.x + 130, RUNWAY.elevation + 25, RUNWAY.z - 60);
  } else {
    const ahead = sim.axes.forward.clone().setY(0).normalize();
    const side = new THREE.Vector3(-ahead.z, 0, ahead.x);
    rig.towerSpot.copy(sim.position).addScaledVector(ahead, 260).addScaledVector(side, 40);
    rig.towerSpot.y = Math.max(sim.position.y - 12, terrainHeightAt(rig.towerSpot.x, rig.towerSpot.z) + 6, 4);
  }
}

function applyShake(rig, sim, dt) {
  rig.shakeTime += dt;
  rig.impulse = dampTowards(rig.impulse, 0, 3.5, dt);
  const strength = sim.buffet * 0.12 + rig.impulse + Math.min(rig.turbulence, 1.5) * 0.05 + Math.max(0, (sim.airspeed - 65) / 40) * 0.04;
  if (strength < 0.001) return;
  const t = rig.shakeTime;
  rig.camera.position.x += Math.sin(t * 41) * Math.sin(t * 13) * strength;
  rig.camera.position.y += Math.sin(t * 37 + 1) * Math.sin(t * 11) * strength;
  rig.camera.rotateZ(Math.sin(t * 29) * strength * 0.02);
}

function placeChaseCamera(rig, sim, dt) {
  const cam = rig.camera;
  if (!rig.initialised) { rig.smoothQuat.copy(sim.quaternion); rig.initialised = true; }
  rig.smoothQuat.slerp(sim.quaternion, 1 - Math.exp(-dt * 4.2));
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(rig.smoothQuat);
  const smoothUp = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.smoothQuat);
  const up = new THREE.Vector3(0, 1, 0).lerp(smoothUp, 0.3).normalize();
  cam.position.copy(sim.position).addScaledVector(forward, -rig.chaseDistance).addScaledVector(up, rig.chaseHeight);
  const floor = Math.max(terrainHeightAt(cam.position.x, cam.position.z), 0) + 1.5;
  if (cam.position.y < floor) cam.position.y = floor;
  cam.up.copy(up);
  cam.lookAt(sim.position.clone().addScaledVector(forward, 10).addScaledVector(up, 1.1));
  const speedFactor = clamp((sim.airspeed - 25) / 60, 0, 1);
  rig.fov = dampTowards(rig.fov, 58 + speedFactor * 13, 3, dt);
}

function placeCockpitCamera(rig, sim) {
  const cam = rig.camera;
  cam.position.copy(PILOT_EYE).applyQuaternion(sim.quaternion).add(sim.position);
  cam.quaternion.copy(sim.quaternion);
  cam.rotateX(-0.1);
  cam.up.set(0, 1, 0).applyQuaternion(sim.quaternion);
  rig.fov = 70;
}

function placeOrbitCamera(rig, sim, dt, look) {
  const cam = rig.camera;
  rig.orbitYaw += look.dx * 0.005 + (look.dragging ? 0 : dt * 0.08);
  rig.orbitPitch = clamp(rig.orbitPitch + look.dy * 0.004, -0.4, 1.3);
  const d = rig.orbitDistance;
  cam.position.set(
    sim.position.x + Math.sin(rig.orbitYaw) * Math.cos(rig.orbitPitch) * d,
    sim.position.y + Math.sin(rig.orbitPitch) * d,
    sim.position.z + Math.cos(rig.orbitYaw) * Math.cos(rig.orbitPitch) * d,
  );
  const floor = Math.max(terrainHeightAt(cam.position.x, cam.position.z), 0) + 1.5;
  if (cam.position.y < floor) cam.position.y = floor;
  cam.up.set(0, 1, 0);
  cam.lookAt(sim.position);
  rig.fov = 55;
}

function placeTowerCamera(rig, sim) {
  const cam = rig.camera;
  if (!rig.initialised || cam.position.distanceTo(sim.position) > 1800) { chooseTowerSpot(rig, sim); rig.initialised = true; }
  const toAircraft = sim.position.distanceTo(rig.towerSpot);
  if (toAircraft > 700 && Math.hypot(rig.towerSpot.x - RUNWAY.x - 130, rig.towerSpot.z - RUNWAY.z + 60) > 1) chooseTowerSpot(rig, sim);
  cam.position.copy(rig.towerSpot);
  cam.up.set(0, 1, 0);
  cam.lookAt(sim.position);
  rig.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(16 / Math.max(toAircraft, 1))), 6, 60);
}

export function updateCameraRig(rig, sim, dt, look = { dx: 0, dy: 0, dragging: false }) {
  const cam = rig.camera;
  if (sim.crashed && rig.mode === 'cockpit') rig.mode = 'orbit';
  switch (rig.mode) {
    case 'cockpit': placeCockpitCamera(rig, sim); break;
    case 'orbit': placeOrbitCamera(rig, sim, dt, look); break;
    case 'tower': placeTowerCamera(rig, sim); break;
    default: placeChaseCamera(rig, sim, dt);
  }
  applyShake(rig, sim, dt);
  const near = rig.mode === 'cockpit' ? 0.5 : 1;
  if (Math.abs(cam.fov - rig.fov) > 0.01 || cam.near !== near) {
    cam.fov = rig.fov;
    cam.near = near;
    cam.updateProjectionMatrix();
  }
}
