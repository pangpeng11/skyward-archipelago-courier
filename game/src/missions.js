// The four sorties. Each mission sets the weather, places the aircraft, drives its own phases
// and reports its target, banner and outcome to the game session. Best results persist.
import { RUNWAY, LIGHTHOUSE, AIRCRAFT_SPEC } from './config.js';
import { createObjectiveRing, setRingState, pulseRing, didFlyThroughRing, createZoneBeacon, createStrandedBoat } from './rings-and-objectives.js';
import { terrainHeightAt } from './terrain-islands.js';
import { clamp } from './rng.js';

const RING_COURSE = [
  [1000, 140, 300], [700, 185, -150], [1900, 120, -1000], [2850, 110, -1150], [2500, 220, -2300], [1100, 340, -3200],
  [-500, 420, -3700], [-1900, 380, -3000], [-2750, 300, -1900], [-2300, 240, -500], [-1300, 160, 300], [-300, 60, 600],
  [-45, 24, 1050, 180, 14], [700, 60, 2350],
];
const RING_START = { x: 1000, y: 150, z: 2500 };

function formatClock(seconds) {
  const m = Math.floor(seconds / 60), s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function bearingBetween(ax, az, bx, bz) {
  return (THREE.MathUtils.radToDeg(Math.atan2(bx - ax, -(bz - az))) + 360) % 360;
}

function runwayThreshold36() {
  return new THREE.Vector3(RUNWAY.x, RUNWAY.elevation + AIRCRAFT_SPEC.gearHeight, RUNWAY.z + RUNWAY.length / 2 - 30);
}

function isStoppedOnRunway(sim) {
  return sim.onGround && sim.surface === 'runway' && sim.groundSpeed < 3;
}

function landingBonus(sim) {
  return sim.lastTouchdown ? [0, 300, 700, 1200][sim.lastTouchdown.quality] : 0;
}

export function medalForScore(score, thresholds) {
  if (score >= thresholds[0]) return 'gold';
  if (score >= thresholds[1]) return 'silver';
  if (score >= thresholds[2]) return 'bronze';
  return 'none';
}

export function loadBestResult(id) {
  try { return JSON.parse(localStorage.getItem(`skyward.best.${id}`) || 'null'); } catch { return null; }
}

export function saveBestResult(id, result) {
  const best = loadBestResult(id);
  if (best && best.score >= result.score) return false;
  try { localStorage.setItem(`skyward.best.${id}`, JSON.stringify(result)); } catch { return false; }
  return true;
}

function buildRingRun(ctx) {
  const rings = RING_COURSE.map(([x, y, z, heading, radius], i) => {
    const prev = i === 0 ? RING_START : { x: RING_COURSE[i - 1][0], z: RING_COURSE[i - 1][2] };
    const ring = createObjectiveRing(new THREE.Vector3(x, y, z), heading ?? bearingBetween(prev.x, prev.z, x, z), radius ?? 26, `RING ${i + 1}`);
    ctx.group.add(ring.root);
    setRingState(ring, i === 0 ? 'next' : 'later');
    return ring;
  });
  let next = 0, elapsed = 0;
  const last = new THREE.Vector3().copy(ctx.sim.position);
  return {
    rings,
    get nextIndex() { return next; },
    skipTo(index) { next = index; rings.forEach((r, i) => setRingState(r, i < index ? 'passed' : i === index ? 'next' : 'later')); },
    update(dt, sim, time) {
      elapsed += dt;
      rings.forEach((r) => pulseRing(r, time));
      if (next < rings.length && didFlyThroughRing(rings[next], last, sim.position)) {
        ctx.effects.ringBurst(rings[next].position);
        ctx.effects.ringChime();
        setRingState(rings[next], 'passed');
        next++;
        if (next < rings.length) {
          setRingState(rings[next], 'next');
          ctx.message(`RING ${next}/${rings.length}  ·  ${formatClock(elapsed)}`, '#ffd27a');
        }
      }
      last.copy(sim.position);
      if (next >= rings.length) {
        const score = Math.round(Math.max(0, 12000 - elapsed * 22) + sim.fuel * 1500 + (100 - sim.damage) * 15);
        return { success: true, headline: 'Course complete', score, time: elapsed, details: [['Course time', formatClock(elapsed)], ['Rings', `${rings.length}/${rings.length}`]] };
      }
      return null;
    },
    target() {
      const r = rings[Math.min(next, rings.length - 1)];
      return { x: r.position.x, y: r.position.y, z: r.position.z, label: r.label };
    },
    banner() {
      return { title: 'Ring Run', objective: next === 12 ? 'Thread ring 13 under the bridge' : `Fly through ring ${next + 1} of ${rings.length}`, timer: formatClock(elapsed), detail: 'Hold your line — throttle for the climbs', progress: { done: next, total: rings.length } };
    },
    elapsed: () => elapsed,
  };
}

function buildCargoCourier(ctx) {
  const pickupPos = ctx.world.pierEnd.clone().add(new THREE.Vector3(70, 0, 0));
  const pickup = createZoneBeacon(pickupPos, 0x4dd2ff, 70, 'HARBOUR PICKUP');
  const dropPos = new THREE.Vector3(LIGHTHOUSE.x - 70, 0, LIGHTHOUSE.z + 30);
  const drop = createZoneBeacon(dropPos, 0xffb347, 40, 'DROP ZONE');
  const runway = createZoneBeacon(runwayThreshold36().setY(0).add(new THREE.Vector3(0, 0, -300)), 0x7dff9a, 30, 'GULL KEY 36');
  ctx.group.add(pickup.root, drop.root, runway.root);
  drop.root.visible = runway.root.visible = false;
  let phase = 'toHarbour', elapsed = 0, loadTimer = 0, accuracy = null;
  const crate = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ color: 0xd2583c, roughness: 0.8 }));
  const chute = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffd27a, side: THREE.DoubleSide }));
  chute.position.y = 6;
  crate.add(box, chute);
  crate.visible = false;
  ctx.group.add(crate);
  const crateVelocity = new THREE.Vector3();
  return {
    pickup, drop, runway, crate,
    get phase() { return phase; },
    setPhase(p) { phase = p; pickup.root.visible = p === 'toHarbour' || p === 'loading'; drop.root.visible = p === 'toDrop'; runway.root.visible = p === 'toRunway'; },
    onAction(name, sim) {
      if (name !== 'cargo' || phase !== 'toDrop' || !sim.cargo) return;
      sim.cargo = false;
      crate.visible = true;
      crate.position.copy(sim.position).add(new THREE.Vector3(0, -2.5, 0));
      crateVelocity.copy(sim.velocity);
      ctx.effects.cargoRelease();
      phase = 'falling';
    },
    update(dt, sim) {
      elapsed += dt;
      if (phase === 'toHarbour' && sim.onGround && sim.surface === 'water' && sim.groundSpeed < 6 && sim.position.distanceTo(pickup.position) < pickup.radius + 10) {
        phase = 'loading';
        loadTimer = 3;
      }
      if (phase === 'loading') {
        loadTimer -= dt;
        if (sim.groundSpeed > 8) phase = 'toHarbour';
        else if (loadTimer <= 0) {
          sim.cargo = true;
          ctx.effects.fanfare();
          ctx.message('CARGO LOADED  ·  +420 kg', '#4dd2ff');
          this.setPhase('toDrop');
        }
      }
      if (phase === 'falling') {
        crateVelocity.multiplyScalar(Math.exp(-dt * 0.9));
        crateVelocity.y = Math.max(crateVelocity.y - 9.81 * dt, -9);
        crate.position.addScaledVector(crateVelocity, dt);
        const ground = Math.max(0, terrainHeightAt(crate.position.x, crate.position.z));
        if (crate.position.y < ground + 0.8) {
          crate.position.y = ground + 0.8;
          accuracy = Math.hypot(crate.position.x - dropPos.x, crate.position.z - dropPos.z);
          if (accuracy > drop.radius * 1.6) return { success: false, headline: 'Cargo lost', reason: `The crate landed ${Math.round(accuracy)} m from the drop zone`, score: 0, time: elapsed };
          ctx.message(accuracy < 10 ? 'BULLSEYE DROP!' : `DELIVERED  ·  ${Math.round(accuracy)} m from centre`, '#ffd27a');
          ctx.effects.fanfare();
          this.setPhase('toRunway');
        }
      }
      if (phase === 'toRunway' && isStoppedOnRunway(sim)) {
        const score = Math.round(Math.max(0, 9000 - elapsed * 15) + Math.max(0, 40 - accuracy) * 60 + landingBonus(sim) + (100 - sim.damage) * 10);
        return { success: true, headline: 'Delivery complete', score, time: elapsed, details: [['Sortie time', formatClock(elapsed)], ['Drop accuracy', `${Math.round(accuracy)} m`], ['Landing', sim.lastTouchdown?.rating ?? '—']] };
      }
      return null;
    },
    target() {
      const zone = phase === 'toHarbour' || phase === 'loading' ? pickup : phase === 'toRunway' ? runway : drop;
      return { x: zone.position.x, y: zone.position.y + 10, z: zone.position.z, label: zone.label };
    },
    banner() {
      const objective = {
        toHarbour: 'Land on the water at Port Coral pier', loading: `Loading cargo… ${Math.max(0, loadTimer).toFixed(1)}s`,
        toDrop: 'Drop the crate on Beacon Point (Space)', falling: 'Cargo away…', toRunway: 'Return and land on runway 36',
      }[phase];
      const detail = { toHarbour: 'Wheels UP for water · slow to under 12 kt', toDrop: 'Low and slow: under 150 ft, steady wings', toRunway: 'Wheels DOWN · follow the PAPI lights' }[phase] ?? '';
      return { title: 'Cargo Courier', objective, timer: formatClock(elapsed), detail, progress: { done: { toHarbour: 0, loading: 0, toDrop: 1, falling: 1, toRunway: 2 }[phase], total: 3 } };
    },
    elapsed: () => elapsed,
  };
}

const RESCUE_SITES = [[3350, 2450], [-3350, 2700], [2650, -3350]];

function buildStormRescue(ctx) {
  const [bx, bz] = RESCUE_SITES[(ctx.seed - 1) % RESCUE_SITES.length];
  const boat = createStrandedBoat(new THREE.Vector3(bx, 0, bz));
  const runway = createZoneBeacon(runwayThreshold36().setY(0).add(new THREE.Vector3(0, 0, -300)), 0x7dff9a, 30, 'GULL KEY 36');
  ctx.group.add(boat.root, runway.root);
  runway.root.visible = false;
  let phase = 'search', elapsed = 0, boardTimer = 0;
  const timeLimit = 480;
  return {
    boat,
    get phase() { return phase; },
    update(dt, sim) {
      elapsed += dt;
      ctx.setStorm(clamp(0.35 + elapsed / 300, 0.35, 1));
      ctx.effects.flareSmoke(boat.flareOrigin, dt);
      const near = Math.hypot(sim.position.x - bx, sim.position.z - bz);
      if (phase === 'search' && sim.onGround && sim.surface === 'water' && near < 160 && sim.groundSpeed < 5) { phase = 'boarding'; boardTimer = 4; }
      if (phase === 'boarding') {
        boardTimer -= dt;
        if (sim.groundSpeed > 8) phase = 'search';
        else if (boardTimer <= 0) {
          sim.cargo = true;
          phase = 'return';
          runway.root.visible = true;
          ctx.effects.fanfare();
          ctx.message('3 SURVIVORS ABOARD  ·  HEAD FOR GULL KEY', '#7dff9a');
        }
      }
      if (phase === 'return' && isStoppedOnRunway(sim)) {
        const score = Math.round(Math.max(0, 11000 - elapsed * 14) + landingBonus(sim) + (100 - sim.damage) * 12 + sim.fuel * 800);
        return { success: true, headline: 'Crew rescued', score, time: elapsed, details: [['Rescue time', formatClock(elapsed)], ['Landing', sim.lastTouchdown?.rating ?? '—']] };
      }
      if (elapsed > timeLimit) return { success: false, headline: 'The storm closed in', reason: 'The rescue window passed before the crew reached Gull Key', score: 0, time: elapsed };
      return null;
    },
    target() {
      if (phase === 'return') return { x: runway.position.x, y: runway.position.y + 10, z: runway.position.z, label: runway.label };
      const near = Math.hypot(ctx.sim.position.x - bx, ctx.sim.position.z - bz) < 2400;
      return near ? { x: bx, y: 6, z: bz, label: 'FISHING BOAT' } : { x: bx + 420, y: 6, z: bz - 300, label: 'LAST KNOWN POS' };
    },
    banner() {
      const objective = { search: 'Find the boat and land beside it', boarding: `Taking survivors aboard… ${Math.max(0, boardTimer).toFixed(1)}s`, return: 'Fly the survivors home to runway 36' }[phase];
      return { title: 'Storm Rescue', objective, timer: formatClock(Math.max(0, timeLimit - elapsed)), detail: phase === 'search' ? 'Follow the orange flare · wheels UP for water' : 'Gusts building — keep your speed up', progress: { done: phase === 'search' ? 0 : phase === 'boarding' ? 1 : 2, total: 3 } };
    },
    elapsed: () => elapsed,
  };
}

function buildFreeFlight(ctx) {
  const sights = [
    { label: 'Beacon Point lighthouse', test: (p) => Math.hypot(p.x - LIGHTHOUSE.x, p.z - LIGHTHOUSE.z) < 260 && p.y < 260, x: LIGHTHOUSE.x, z: LIGHTHOUSE.z },
    { label: 'Mount Ember crater', test: (p) => Math.hypot(p.x + 150, p.z + 1900) < 260 && p.y < 950, x: -150, z: -1900 },
    { label: 'Under the Coral Strait bridge', test: (p) => Math.abs(p.z - 1050) < 15 && p.x > -560 && p.x < 470 && p.y < 44, x: -45, z: 1050 },
    { label: 'Port Coral harbour', test: (p) => Math.hypot(p.x - ctx.world.pierEnd.x, p.z - ctx.world.pierEnd.z) < 320 && p.y < 160, x: ctx.world.pierEnd.x, z: ctx.world.pierEnd.z },
    { label: 'Windrow turbines', test: (p) => Math.hypot(p.x + 2650, p.z + 1050) < 650 && p.y < 380, x: -2650, z: -1050 },
  ];
  const found = new Set();
  let elapsed = 0;
  return {
    update(dt, sim) {
      elapsed += dt;
      sights.forEach((s, i) => {
        if (!found.has(i) && s.test(sim.position)) {
          found.add(i);
          ctx.effects.fanfare();
          ctx.message(`SIGHT LOGGED  ·  ${s.label.toUpperCase()}`, '#7dff9a');
        }
      });
      return null;
    },
    target() {
      const next = sights.find((_, i) => !found.has(i));
      return next ? { x: next.x, y: 120, z: next.z, label: next.label.split(' ')[0].toUpperCase() } : null;
    },
    banner() {
      const next = sights.find((_, i) => !found.has(i));
      return { title: 'Free Flight', objective: next ? `Sightseeing: ${next.label}` : 'Every sight logged — enjoy the sky', timer: formatClock(elapsed), detail: 'Shut down (I) on runway or water to refuel', progress: { done: found.size, total: sights.length } };
    },
    summary: () => ({ found: found.size, total: sights.length }),
    elapsed: () => elapsed,
  };
}

export const MISSIONS = [
  {
    id: 'ring-run', title: 'Ring Run', tagline: 'Fourteen rings, one clock',
    briefing: 'A racing line around the whole archipelago: past the lighthouse, over Mount Ember\'s shoulder, along the turbines and under the bridge. Fuel is tight at full throttle.',
    mood: 'golden', storm: 0, fuel: 0.85, medals: [7400, 5800, 3400],
    start: { position: new THREE.Vector3(RING_START.x, RING_START.y, RING_START.z), headingDeg: 0, speed: 58, gearDown: false, throttle: 0.75 },
    build: buildRingRun,
  },
  {
    id: 'cargo-courier', title: 'Cargo Courier', tagline: 'Harbour pickup, cliff-top drop',
    briefing: 'Take off from Gull Key, land on the water at Port Coral pier to load a crate, air-drop it onto Beacon Point, then bring the Kittiwake home to runway 36.',
    mood: 'golden', storm: 0, fuel: 0.7, medals: [9000, 7000, 4500],
    start: { position: runwayThreshold36(), headingDeg: 0, speed: 0, onGround: true, gearDown: true, throttle: 0 },
    build: buildCargoCourier,
  },
  {
    id: 'storm-rescue', title: 'Storm Rescue', tagline: 'Find the boat before the squall',
    briefing: 'A fishing boat is drifting with a failed engine. The squall line is moving in: find the orange flare, land on the swell beside the boat, and fly the crew home.',
    mood: 'golden', storm: 0.35, fuel: 0.8, medals: [9500, 7500, 5000],
    start: { position: new THREE.Vector3(RUNWAY.x + 200, 260, RUNWAY.z - 900), headingDeg: 60, speed: 55, gearDown: false, throttle: 0.7 },
    build: buildStormRescue,
  },
  {
    id: 'free-flight', title: 'Free Flight', tagline: 'Golden hour, no clock',
    briefing: 'The sky is yours. Log the five sights of the archipelago, practise water landings, or just watch the sun go down over Mount Ember.',
    mood: 'golden', storm: 0, fuel: 1, medals: [5, 3, 1],
    start: { position: runwayThreshold36(), headingDeg: 0, speed: 0, onGround: true, gearDown: true, throttle: 0 },
    build: buildFreeFlight,
  },
];

export function createMissionRuntime(mission, ctx) {
  const runtime = mission.build(ctx);
  runtime.mission = mission;
  return runtime;
}

export function describeTarget(target, sim, camera, width, height) {
  if (!target) return null;
  const p = new THREE.Vector3(target.x, target.y, target.z);
  const distance = p.distanceTo(sim.position);
  const bearing = bearingBetween(sim.position.x, sim.position.z, target.x, target.z);
  const projected = p.clone().project(camera);
  const inFront = p.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3())) > 0;
  const onScreen = inFront && Math.abs(projected.x) < 0.92 && Math.abs(projected.y) < 0.85;
  let angle = Math.atan2(-projected.y, projected.x);
  if (!inFront) angle = Math.atan2(projected.y, -projected.x);
  return {
    ...target, distance, bearing,
    screen: { x: (projected.x + 1) / 2 * width, y: (1 - projected.y) / 2 * height, onScreen, angle, size: clamp(24000 / Math.max(distance, 1), 18, 70) },
  };
}
