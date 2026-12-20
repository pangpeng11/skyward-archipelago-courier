// Arcade-realistic flight dynamics for the Kittiwake: lift and drag from angle of attack,
// stalls that drop the nose, ground effect, gusts, wheels on tarmac and floats on water,
// fuel burn, engine start/stop and touchdowns that are judged by how they happened.
import { AIRCRAFT_SPEC as SPEC, RUNWAY } from './config.js';
import { terrainHeightAt, surfaceTypeAt, terrainSlopeAt } from './terrain-islands.js';
import { clamp, dampTowards } from './rng.js';

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

export function createFlightState() {
  return {
    position: new THREE.Vector3(RUNWAY.x, RUNWAY.elevation + SPEC.gearHeight, RUNWAY.z + RUNWAY.length / 2 - 40),
    velocity: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    angularVelocity: new THREE.Vector3(), // pitch, yaw, roll rates (rad/s), pilot convention
    controls: {
      throttle: 0, pitchInput: 0, rollInput: 0, yawInput: 0,
      elevatorDeflection: 0, aileronDeflection: 0, rudderDeflection: 0,
      flaps: 0, gearDown: true, brake: false, landingLight: false,
    },
    engine: { running: true, rpm: SPEC.idleRpm, power: 0, starting: 0 },
    fuel: 1, damage: 0, cargo: false,
    onGround: true, surface: 'runway', groundHeight: RUNWAY.elevation,
    airspeed: 0, groundSpeed: 0, verticalSpeed: 0, altitude: 0, agl: 0,
    angleOfAttack: 0, sideslip: 0, gLoad: 1, buffet: 0, stalled: false, stallWarning: false,
    heading: 0, pitch: 0, bank: 0,
    crashed: null, lastTouchdown: null, frozen: false,
    stats: { maxSpeed: 0, maxAltitude: 0, distance: 0, flightTime: 0, landings: 0, splashdowns: 0, stallTime: 0, peakG: 1, roughTime: 0 },
    cargoCondition: 1,
    events: [],
    axes: { forward: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3() },
  };
}

export function placeAircraft(sim, { position, headingDeg, pitchDeg = 0, bankDeg = 0, speed = 0, onGround = false, gearDown = true, throttle = 0.6 }) {
  sim.position.copy(position);
  const e = new THREE.Euler(THREE.MathUtils.degToRad(pitchDeg), -THREE.MathUtils.degToRad(headingDeg), -THREE.MathUtils.degToRad(bankDeg), 'YXZ');
  sim.quaternion.setFromEuler(e);
  updateBodyAxes(sim);
  sim.velocity.copy(sim.axes.forward).multiplyScalar(speed);
  sim.angularVelocity.set(0, 0, 0);
  sim.onGround = onGround;
  sim.controls.gearDown = gearDown;
  sim.controls.throttle = throttle;
  sim.engine.running = true;
  sim.engine.power = throttle;
  sim.engine.rpm = SPEC.idleRpm + (SPEC.maxRpm - SPEC.idleRpm) * throttle;
  sim.crashed = null;
  sim.events.length = 0;
  sim.lastTouchdown = null;
  updateDerivedReadouts(sim, new THREE.Vector3());
}

function updateBodyAxes(sim) {
  sim.axes.forward.set(0, 0, -1).applyQuaternion(sim.quaternion);
  sim.axes.up.set(0, 1, 0).applyQuaternion(sim.quaternion);
  sim.axes.right.set(1, 0, 0).applyQuaternion(sim.quaternion);
}

export function aircraftMass(sim) {
  return SPEC.emptyMass + (sim.cargo ? SPEC.cargoMass : 0) + sim.fuel * 180;
}

function liftCoefficient(alpha, flaps) {
  const stall = SPEC.stallAngle - flaps * 0.015;
  const base = SPEC.liftAtZero + SPEC.flapLift[flaps];
  const a = Math.abs(alpha);
  if (alpha > -stall && alpha < stall) return base + SPEC.liftSlope * alpha;
  const peak = base + SPEC.liftSlope * stall * Math.sign(alpha);
  return peak * Math.max(0.42, 1 - (a - stall) * 3.2);
}

// Expo response: small inputs give fine corrections, full deflection still reaches full authority.
export function shapeStickResponse(input) {
  return input * (0.35 + 0.65 * input * input);
}

function steerControlSurfaces(sim, dt) {
  const c = sim.controls;
  c.elevatorDeflection = dampTowards(c.elevatorDeflection, shapeStickResponse(c.pitchInput), 9, dt);
  c.aileronDeflection = dampTowards(c.aileronDeflection, shapeStickResponse(c.rollInput), 9, dt);
  c.rudderDeflection = dampTowards(c.rudderDeflection, shapeStickResponse(c.yawInput), 7, dt);
}

function runEngine(sim, dt) {
  const e = sim.engine;
  if (e.starting > 0) {
    e.starting -= dt;
    e.rpm = dampTowards(e.rpm, 380, 3, dt);
    if (e.starting <= 0 && sim.fuel > 0) {
      e.running = true;
      sim.events.push({ type: 'engine-catch' });
    }
  } else if (e.running) {
    e.power = dampTowards(e.power, sim.controls.throttle, 1.6, dt);
    const target = SPEC.idleRpm + (SPEC.maxRpm - SPEC.idleRpm) * e.power + sim.airspeed * 2.5;
    e.rpm = dampTowards(e.rpm, Math.min(target, SPEC.maxRpm * 1.04), 3, dt);
    sim.fuel = Math.max(0, sim.fuel - SPEC.fuelBurnPerSecond * (0.22 + 0.78 * sim.controls.throttle) * (sim.cargo ? 1.15 : 1) * dt);
    if (sim.fuel <= 0) {
      e.running = false;
      sim.events.push({ type: 'engine-out', reason: 'Fuel exhausted' });
    }
  } else {
    e.power = dampTowards(e.power, 0, 2.5, dt);
    e.rpm = dampTowards(e.rpm, Math.min(sim.airspeed * 9, 900), 0.8, dt);
  }
}

export function toggleEngineIgnition(sim) {
  const e = sim.engine;
  if (e.running || e.starting > 0) {
    e.running = false;
    e.starting = 0;
    sim.events.push({ type: 'engine-stop' });
  } else if (sim.fuel > 0) {
    e.starting = 1.6;
    sim.events.push({ type: 'engine-crank' });
  }
}

function contactOffsetFor(sim, surface) {
  if (sim.controls.gearDown) return SPEC.gearHeight;
  return surface === 'water' ? SPEC.floatHeight : SPEC.gearHeight - 0.15;
}

// Rates the moment of touchdown and returns either a landing or the reason it became a crash.
function judgeTouchdown(sim, surface, sinkRate) {
  const bank = Math.abs(sim.bank), pitch = sim.pitch, speed = sim.groundSpeed;
  const gear = sim.controls.gearDown;
  if (bank > 14) return { crash: 'Wingtip struck the ' + (surface === 'water' ? 'water' : 'ground') + ` at ${Math.round(bank)}° of bank` };
  if (pitch < -6 && sinkRate > 2) return { crash: 'Nose-first impact' };
  if (surface === 'land') {
    if (terrainSlopeAt(sim.position.x, sim.position.z) > 0.22 || speed > 34 || !gear) return { crash: 'Flew into terrain' };
    return { rating: 'Rough field landing', damage: 15 + sinkRate * 6 };
  }
  if (surface === 'water' && gear) {
    if (speed > 14) return { crash: 'Wheels dug into the sea - nose-over' };
    return { rating: 'Wheels-down splash', damage: 20 };
  }
  if (surface === 'runway' && !gear) {
    if (sinkRate > 3) return { crash: 'Belly impact on the runway' };
    return { rating: 'Belly landing on floats', damage: 55 };
  }
  const limitScale = surface === 'water' ? 1.15 : 1;
  if (sinkRate < 1.2 * limitScale) return { rating: 'Butter-smooth', damage: 0, quality: 3 };
  if (sinkRate < 2.4 * limitScale) return { rating: 'Smooth', damage: 0, quality: 2 };
  if (sinkRate < 3.6 * limitScale) return { rating: 'Firm', damage: 6, quality: 1 };
  if (sinkRate < 5.2 * limitScale) return { rating: 'Hard', damage: 30, quality: 0 };
  return { crash: surface === 'water' ? 'Floats collapsed on impact' : 'Undercarriage collapsed' };
}

export function crashAircraft(sim, reason) {
  if (sim.crashed) return;
  sim.crashed = { reason, speedKnots: Math.round(sim.airspeed * 1.944), position: sim.position.clone() };
  sim.engine.running = false;
  sim.events.push({ type: 'crash', reason, onWater: sim.position.y < 6 && surfaceTypeAt(sim.position.x, sim.position.z) === 'water' });
}

function checkObstacleStrikes(sim, obstacles) {
  const p = sim.position;
  for (const o of obstacles) {
    if (o.kind === 'cylinder') {
      if (p.y < o.top + 1.5 && Math.hypot(p.x - o.x, p.z - o.z) < o.radius + 4) return crashAircraft(sim, `Collided with ${o.label}`);
    } else if (p.x > o.min.x - 3 && p.x < o.max.x + 3 && p.y > o.min.y - 1.5 && p.y < o.max.y + 1.5 && p.z > o.min.z - 3 && p.z < o.max.z + 3) {
      return crashAircraft(sim, `Collided with ${o.label}`);
    }
  }
  return null;
}

function applyGroundRoll(sim, surface, dt) {
  const { forward } = sim.axes;
  const flatForward = new THREE.Vector3(forward.x, 0, forward.z).normalize();
  const flatRight = new THREE.Vector3(-flatForward.z, 0, flatForward.x);
  let along = sim.velocity.dot(flatForward);
  const lateral = sim.velocity.dot(flatRight);
  const speed = Math.abs(along);
  let decel;
  if (surface === 'water') {
    const hump = Math.exp(-(((speed - 11) / 6) ** 2));
    decel = GRAVITY * (0.03 + 0.1 * hump) + 0.0025 * speed * speed;
  } else {
    decel = GRAVITY * ((surface === 'runway' ? 0.018 : 0.07) + (sim.controls.brake ? 0.55 : 0)) + (sim.controls.gearDown ? 0 : GRAVITY * 0.5);
  }
  along = Math.sign(along) * Math.max(0, speed - decel * dt);
  const lateralKept = lateral * Math.exp(-dt * (surface === 'water' ? 2.5 : 9));
  sim.velocity.set(flatForward.x * along + flatRight.x * lateralKept, Math.max(0, sim.velocity.y), flatForward.z * along + flatRight.z * lateralKept);
}

function levelOnSurface(sim, dt) {
  const euler = new THREE.Euler().setFromQuaternion(sim.quaternion, 'YXZ');
  euler.z = dampTowards(euler.z, 0, 10, dt);
  euler.x = clamp(euler.x, THREE.MathUtils.degToRad(-1.5), THREE.MathUtils.degToRad(13));
  if (sim.airspeed < 22) euler.x = dampTowards(euler.x, 0.02, 2.5, dt);
  sim.quaternion.setFromEuler(euler);
  sim.angularVelocity.z = 0;
}

function updateDerivedReadouts(sim, wind) {
  updateBodyAxes(sim);
  const { forward, up, right } = sim.axes;
  sim.heading = (THREE.MathUtils.radToDeg(Math.atan2(forward.x, -forward.z)) + 360) % 360;
  sim.pitch = THREE.MathUtils.radToDeg(Math.asin(clamp(forward.y, -1, 1)));
  sim.bank = THREE.MathUtils.radToDeg(Math.atan2(-right.y, up.y));
  const air = sim.velocity.clone().sub(wind);
  sim.airspeed = air.length();
  sim.groundSpeed = Math.hypot(sim.velocity.x, sim.velocity.z);
  sim.verticalSpeed = sim.velocity.y;
  sim.altitude = sim.position.y;
  sim.surface = surfaceTypeAt(sim.position.x, sim.position.z);
  sim.groundHeight = sim.surface === 'water' ? 0 : Math.max(0, terrainHeightAt(sim.position.x, sim.position.z));
  sim.agl = sim.position.y - sim.groundHeight - SPEC.gearHeight;
}

function integrateFlightStep(sim, dt, env) {
  const c = sim.controls;
  const mass = aircraftMass(sim);
  const { forward, up, right } = sim.axes;
  const air = sim.velocity.clone().sub(env.wind);
  const V = air.length();
  const airDir = V > 0.5 ? air.clone().divideScalar(V) : forward.clone();
  const u = air.dot(forward), w = air.dot(up), v = air.dot(right);
  const alpha = V > 3 ? Math.atan2(-w, Math.max(u, 0.1)) : 0;
  const beta = V > 3 ? Math.atan2(v, Math.max(u, 0.1)) : 0;
  const qbar = 0.5 * AIR_DENSITY * V * V;
  const span = SPEC.wingSpan;
  const groundEffect = sim.agl < span ? (1 - Math.max(sim.agl, 0) / span) ** 2 : 0;
  const stall = SPEC.stallAngle - c.flaps * 0.015;
  const CL = liftCoefficient(alpha, c.flaps) * (1 + groundEffect * 0.22);
  const stalled = Math.abs(alpha) > stall && V > 6 && !sim.onGround;
  const CD = SPEC.dragParasitic + SPEC.flapDrag[c.flaps] + (c.gearDown ? SPEC.gearDrag : 0)
    + SPEC.dragInduced * CL * CL * (1 - groundEffect * 0.45) + (stalled ? (Math.abs(alpha) - stall) * 0.9 : 0) + sim.damage * 0.0003;
  const liftDir = new THREE.Vector3().crossVectors(right, airDir).normalize();
  const force = new THREE.Vector3();
  force.addScaledVector(liftDir, qbar * SPEC.wingArea * CL);
  force.addScaledVector(airDir, -qbar * SPEC.wingArea * CD);
  force.addScaledVector(right, -qbar * SPEC.wingArea * 0.5 * Math.sin(beta));
  const aeroUp = force.dot(up);
  const thrust = sim.engine.running ? SPEC.maxThrust * (0.03 + sim.engine.power) * (1 - Math.min(V, 110) / 110 * 0.5) * (1 - sim.damage * 0.004) : 0;
  force.addScaledVector(forward, thrust);
  force.y -= mass * GRAVITY;
  sim.velocity.addScaledVector(force, dt / mass);

  // Rotational response: pilot commands rates, aerodynamics add stability and the stall break.
  const authority = clamp(V / 40, sim.onGround ? 0.3 : 0.24, 1.1);
  const weight = mass * GRAVITY;
  const trimAlpha = qbar > 50 ? clamp((weight / (qbar * SPEC.wingArea) - SPEC.liftAtZero - SPEC.flapLift[c.flaps]) / SPEC.liftSlope, -0.06, stall * 0.92) : 0;
  let pitchTarget = c.elevatorDeflection * SPEC.maxPitchRate * authority;
  let yawTarget = c.rudderDeflection * SPEC.maxYawRate * authority;
  let rollTarget = c.aileronDeflection * SPEC.maxRollRate * authority;
  if (!sim.onGround && V > 8) {
    // Neutral stick flies the equilibrium path for the current power: throttle climbs, idle descends.
    const dragNow = qbar * SPEC.wingArea * CD;
    const desiredPath = clamp((thrust - dragNow) / weight, -0.2, 0.22);
    const currentPath = Math.asin(clamp(sim.velocity.y / Math.max(sim.velocity.length(), 1), -1, 1));
    const stickFree = 1 - Math.min(1, Math.abs(c.pitchInput) * 2);
    pitchTarget += -(alpha - trimAlpha) * 2.4 * authority + (desiredPath - currentPath) * 1.1 * authority * stickFree;
    yawTarget += beta * 2.6 * authority;
    const bankRad = THREE.MathUtils.degToRad(sim.bank);
    yawTarget += 0.5 * GRAVITY * Math.sin(bankRad) / Math.max(V, 15);
    if (Math.abs(c.rollInput) < 0.05 && Math.abs(bankRad) < 1.05) rollTarget += -bankRad * 0.1;
    if (stalled) {
      pitchTarget -= 0.55;
      rollTarget += Math.sin(sim.stats.flightTime * 2.3) * 0.8;
    }
    if (env.turbulence > 0) {
      const t = sim.stats.flightTime;
      pitchTarget += Math.sin(t * 5.1) * Math.sin(t * 1.7) * 0.2 * env.turbulence;
      rollTarget += Math.sin(t * 4.3 + 1) * Math.sin(t * 1.3) * 0.45 * env.turbulence;
    }
    rollTarget += sim.damage > 35 ? (sim.damage - 35) * 0.002 : 0;
  }
  if (sim.onGround) {
    yawTarget = c.rudderDeflection * (0.35 + Math.min(sim.groundSpeed / 20, 1) * 0.25) * (sim.groundSpeed > 0.5 || sim.engine.running ? 1 : 0);
    rollTarget = 0;
  }
  const av = sim.angularVelocity;
  av.x = dampTowards(av.x, pitchTarget, 5, dt);
  av.y = dampTowards(av.y, yawTarget, 4, dt);
  av.z = dampTowards(av.z, rollTarget, 6, dt);
  const spin = new THREE.Vector3(av.x, -av.y, -av.z);
  const angle = spin.length() * dt;
  if (angle > 0) sim.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(spin.normalize(), angle)).normalize();

  sim.position.addScaledVector(sim.velocity, dt);
  sim.angleOfAttack = alpha;
  sim.sideslip = beta;
  sim.stalled = stalled;
  sim.stallWarning = !sim.onGround && V > 6 && alpha > stall - 0.045;
  sim.buffet = sim.onGround ? clamp(sim.groundSpeed / 80, 0, 0.15) * (sim.surface === 'runway' ? 0.4 : 1) : clamp((alpha - (stall - 0.05)) / 0.08, 0, 1);
  sim.gLoad = aeroUp / weight;
}

function resolveSurfaceContact(sim, dt, env) {
  const surface = surfaceTypeAt(sim.position.x, sim.position.z);
  const groundY = surface === 'water' ? 0 : terrainHeightAt(sim.position.x, sim.position.z);
  const surfaceY = surface === 'runway' ? RUNWAY.elevation : Math.max(groundY, 0);
  const offset = contactOffsetFor(sim, surface);
  const wingtipDrop = Math.sin(Math.abs(THREE.MathUtils.degToRad(sim.bank))) * 7 - 0.9;
  if (!sim.onGround && sim.position.y - wingtipDrop < surfaceY && wingtipDrop > offset) {
    return crashAircraft(sim, `Wingtip struck the ${surface === 'water' ? 'water' : 'ground'}`);
  }
  if (sim.position.y - offset > surfaceY) {
    if (sim.onGround) sim.events.push({ type: 'liftoff' });
    sim.onGround = false;
    return null;
  }
  if (!sim.onGround) {
    const sinkRate = -sim.velocity.y;
    const verdict = judgeTouchdown(sim, surface, sinkRate);
    if (verdict.crash) return crashAircraft(sim, verdict.crash);
    sim.damage = clamp(sim.damage + (verdict.damage ?? 0), 0, 100);
    sim.lastTouchdown = { rating: verdict.rating, sinkRate, surface, quality: verdict.quality ?? 0, speedKnots: Math.round(sim.groundSpeed * 1.944) };
    if (surface === 'water') sim.stats.splashdowns++; else sim.stats.landings++;
    sim.events.push({ type: surface === 'water' ? 'splashdown' : 'touchdown', ...sim.lastTouchdown });
    if (sim.damage >= 100) return crashAircraft(sim, 'Airframe failed after a hard landing');
  }
  sim.onGround = true;
  sim.position.y = surfaceY + offset + (surface === 'water' ? Math.sin(sim.stats.flightTime * 1.7) * 0.05 : 0);
  if (sim.velocity.y < 0) sim.velocity.y = 0;
  if (surface === 'land' && sim.groundSpeed > 34) return crashAircraft(sim, 'Ran off into rough ground');
  if (surface === 'water' && sim.controls.gearDown && sim.groundSpeed > 14) return crashAircraft(sim, 'Wheels dug into the sea - nose-over');
  applyGroundRoll(sim, surface, dt);
  levelOnSurface(sim, dt);
  return null;
}

export function stepFlightModel(sim, frameDt, env) {
  if (sim.crashed || sim.frozen) return;
  const steps = Math.max(1, Math.ceil(frameDt / (1 / 120)));
  const dt = frameDt / steps;
  for (let i = 0; i < steps && !sim.crashed; i++) {
    steerControlSurfaces(sim, dt);
    runEngine(sim, dt);
    integrateFlightStep(sim, dt, env);
    updateDerivedReadouts(sim, env.wind);
    resolveSurfaceContact(sim, dt, env);
    if (!sim.crashed) checkObstacleStrikes(sim, env.obstacles);
    if (!sim.crashed && sim.position.y < terrainHeightAt(sim.position.x, sim.position.z) + 0.5 && sim.surface === 'land' && !sim.onGround) crashAircraft(sim, 'Flew into terrain');
    if (!sim.crashed && sim.airspeed > 98) {
      sim.damage = Math.min(100, sim.damage + dt * 6);
      if (sim.damage >= 100) crashAircraft(sim, 'Overstressed the airframe in a dive');
    }
  }
  updateDerivedReadouts(sim, env.wind);
  const s = sim.stats;
  s.flightTime += frameDt;
  s.maxSpeed = Math.max(s.maxSpeed, sim.airspeed);
  if (sim.stalled) s.stallTime += frameDt;
  if (!sim.onGround) s.peakG = Math.max(s.peakG, Math.abs(sim.gLoad));
  if (!sim.onGround && Math.abs(sim.gLoad) > 2.6) s.roughTime += frameDt;
  s.maxAltitude = Math.max(s.maxAltitude, sim.position.y);
  s.distance += sim.groundSpeed * frameDt;
}

export function refuelAndRepairWhenParked(sim, dt) {
  if (!sim.onGround || sim.groundSpeed > 1.5 || sim.crashed || sim.engine.running) return false;
  sim.fuel = Math.min(1, sim.fuel + dt * 0.08);
  sim.damage = Math.max(0, sim.damage - dt * 6);
  return true;
}
