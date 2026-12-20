// The four sorties. Each mission sets the weather, places the aircraft, drives its own phases
// and reports its target, banner and outcome to the game session. Best results persist.
import { RUNWAY, LIGHTHOUSE, AIRCRAFT_SPEC } from './config.js';
import { createObjectiveRing, setRingState, pulseRing, measureRingPass, createZoneBeacon, createStrandedBoat, createCollectibleStar, spinCollectibleStar } from './rings-and-objectives.js';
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

// Flying quality from the flight log: damage, time spent stalled or over-g, and the last touchdown.
function smoothnessFromFlight(sim) {
  const landingPenalty = sim.lastTouchdown ? (3 - sim.lastTouchdown.quality) * 7 : 0;
  return clamp(100 - sim.damage * 0.8 - sim.stats.stallTime * 9 - sim.stats.roughTime * 6 - landingPenalty, 0, 100);
}

function timeComponent(seconds, perfect, slowest) {
  return clamp((slowest - seconds) / (slowest - perfect), 0, 1) * 100;
}

// Blends time, smoothness and accuracy (0-100 each) into an S/A/B/C grade for the debrief.
export function gradeSortie(parts) {
  const total = parts.time * 0.4 + parts.smoothness * 0.3 + parts.accuracy * 0.3;
  const grade = total >= 88 ? 'S' : total >= 72 ? 'A' : total >= 55 ? 'B' : 'C';
  return { grade, total: Math.round(total), parts: { time: Math.round(parts.time), smoothness: Math.round(parts.smoothness), accuracy: Math.round(parts.accuracy) } };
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
  let next = 0, elapsed = 0, combo = 0, bestCombo = 0, ringPoints = 0, offsetSum = 0;
  const last = new THREE.Vector3().copy(ctx.sim.position);
  const comboMultiplier = () => Math.min(3, 1 + combo * 0.25);
  return {
    rings,
    get nextIndex() { return next; },
    skipTo(index) { next = index; rings.forEach((r, i) => setRingState(r, i < index ? 'passed' : i === index ? 'next' : 'later')); },
    update(dt, sim, time) {
      elapsed += dt;
      rings.forEach((r) => pulseRing(r, time));
      const offset = next < rings.length ? measureRingPass(rings[next], last, sim.position) : null;
      if (offset !== null) {
        // Clean passes near the centre build a combo; a rim-brushing pass breaks it.
        combo = offset < 0.55 ? combo + 1 : 0;
        bestCombo = Math.max(bestCombo, combo);
        offsetSum += offset;
        ringPoints += Math.round(150 * comboMultiplier());
        ctx.effects.ringBurst(rings[next].position);
        ctx.effects.ringChime(combo);
        setRingState(rings[next], 'passed');
        next++;
        if (next < rings.length) {
          setRingState(rings[next], 'next');
          ctx.message(combo > 1 ? `CLEAN ×${comboMultiplier().toFixed(2)}  ·  RING ${next}/${rings.length}` : combo === 0 ? `OFF CENTRE · COMBO LOST  ·  ${formatClock(elapsed)}` : `RING ${next}/${rings.length}  ·  ${formatClock(elapsed)}`, combo === 0 ? '#ffbf47' : '#ffd27a');
        }
      }
      last.copy(sim.position);
      if (next >= rings.length) {
        const score = Math.round(Math.max(0, 12000 - elapsed * 22) + sim.fuel * 1500 + (100 - sim.damage) * 15 + ringPoints + ctx.bonusPoints());
        const grading = gradeSortie({ time: timeComponent(elapsed, 240, 420), smoothness: smoothnessFromFlight(sim), accuracy: 100 * (1 - offsetSum / rings.length) });
        return { success: true, headline: 'Course complete', score, time: elapsed, grading, details: [['Course time', formatClock(elapsed)], ['Ring points', `${ringPoints} (best combo ×${(1 + Math.min(8, bestCombo) * 0.25).toFixed(2)})`]] };
      }
      return null;
    },
    target() {
      const r = rings[Math.min(next, rings.length - 1)];
      return { x: r.position.x, y: r.position.y, z: r.position.z, label: r.label };
    },
    banner() {
      const detail = combo > 0 ? `Combo ×${comboMultiplier().toFixed(2)} · ${combo} clean in a row` : 'Thread the centre to build a combo';
      return { title: 'Ring Run', objective: next === 12 ? 'Thread ring 13 under the bridge' : `Fly through ring ${next + 1} of ${rings.length}`, timer: formatClock(elapsed), detail, progress: { done: next, total: rings.length } };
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
  let phase = 'toHarbour', elapsed = 0, loadTimer = 0, accuracy = null, deliveredCondition = 1;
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
          sim.cargoCondition = 1;
          ctx.effects.fanfare();
          ctx.message('CARGO LOADED  ·  +420 kg · FLY GENTLY', '#4dd2ff');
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
          deliveredCondition = sim.cargoCondition;
          ctx.message(accuracy < 10 ? `BULLSEYE DROP!  ·  CARGO ${Math.round(deliveredCondition * 100)}%` : `DELIVERED  ·  ${Math.round(accuracy)} m  ·  CARGO ${Math.round(deliveredCondition * 100)}%`, '#ffd27a');
          ctx.effects.fanfare();
          this.setPhase('toRunway');
        }
      }
      if (phase === 'toRunway' && isStoppedOnRunway(sim)) {
        const score = Math.round(Math.max(0, 9000 - elapsed * 15) + Math.max(0, 40 - accuracy) * 60 + landingBonus(sim) + (100 - sim.damage) * 10 + deliveredCondition * 2000 + ctx.bonusPoints());
        const grading = gradeSortie({ time: timeComponent(elapsed, 240, 600), smoothness: smoothnessFromFlight(sim) * 0.5 + deliveredCondition * 50, accuracy: clamp(1 - accuracy / 40, 0, 1) * 100 });
        return { success: true, headline: 'Delivery complete', score, time: elapsed, grading, details: [['Sortie time', formatClock(elapsed)], ['Drop accuracy', `${Math.round(accuracy)} m`], ['Cargo condition', `${Math.round(deliveredCondition * 100)}%`], ['Landing', sim.lastTouchdown?.rating ?? '—']] };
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
      const detail = { toHarbour: 'Wheels UP for water · slow to under 12 kt', toDrop: `Cargo ${Math.round(ctx.sim.cargoCondition * 100)}% · under 150 ft, steady wings`, toRunway: 'Wheels DOWN · follow the PAPI lights' }[phase] ?? '';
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
  let phase = 'search', elapsed = 0, boardTimer = 0, landingDistance = 160;
  const timeLimit = 480;
  return {
    boat,
    get phase() { return phase; },
    update(dt, sim) {
      elapsed += dt;
      ctx.setStorm(clamp(0.35 + elapsed / 300, 0.35, 1));
      ctx.effects.flareSmoke(boat.flareOrigin, dt);
      const near = Math.hypot(sim.position.x - bx, sim.position.z - bz);
      if (phase === 'search' && sim.onGround && sim.surface === 'water' && near < 160 && sim.groundSpeed < 5) { phase = 'boarding'; boardTimer = 4; landingDistance = near; }
      if (phase === 'boarding') {
        boardTimer -= dt;
        if (sim.groundSpeed > 8) phase = 'search';
        else if (boardTimer <= 0) {
          sim.cargo = true;
          sim.cargoCondition = 1;
          phase = 'return';
          runway.root.visible = true;
          ctx.effects.fanfare();
          ctx.message('3 SURVIVORS ABOARD  ·  HEAD FOR GULL KEY', '#7dff9a');
        }
      }
      if (phase === 'return' && isStoppedOnRunway(sim)) {
        const score = Math.round(Math.max(0, 11000 - elapsed * 14) + landingBonus(sim) + (100 - sim.damage) * 12 + sim.fuel * 800 + sim.cargoCondition * 1500 + ctx.bonusPoints());
        const grading = gradeSortie({ time: timeComponent(elapsed, 200, 480), smoothness: smoothnessFromFlight(sim) * 0.6 + sim.cargoCondition * 40, accuracy: clamp(1 - landingDistance / 160, 0, 1) * 100 });
        return { success: true, headline: 'Crew rescued', score, time: elapsed, grading, details: [['Rescue time', formatClock(elapsed)], ['Splashdown', `${Math.round(landingDistance)} m from the boat`], ['Survivor comfort', `${Math.round(sim.cargoCondition * 100)}%`], ['Landing', sim.lastTouchdown?.rating ?? '—']] };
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
      return { title: 'Storm Rescue', objective, timer: formatClock(Math.max(0, timeLimit - elapsed)), detail: phase === 'search' ? 'Follow the orange flare · wheels UP for water' : `Survivors ${Math.round(ctx.sim.cargoCondition * 100)}% · gusts will shove you — keep speed up`, progress: { done: phase === 'search' ? 0 : phase === 'boarding' ? 1 : 2, total: 3 } };
    },
    elapsed: () => elapsed,
  };
}

const STAR_POSITIONS = [
  [3180, 120, -760, 'LIGHTHOUSE'], [-150, 780, -1900, 'CRATER'], [-45, 24, 1050, 'BRIDGE GAP'], [-560, 70, 1330, 'HARBOUR'],
  [-2650, 330, -1050, 'TURBINES'], [1000, 45, 1500, 'RUNWAY'], [1700, 140, -2650, 'OUTER ISLET'], [-313, 165, 1050, 'BRIDGE TOWER'],
];

function buildFreeFlight(ctx) {
  const stars = STAR_POSITIONS.map(([x, y, z, label]) => {
    const star = createCollectibleStar(new THREE.Vector3(x, y, z), label);
    ctx.group.add(star.root);
    return star;
  });
  let elapsed = 0, collected = 0;
  const nextStar = (from) => stars.filter((s) => !s.collected).sort((a, b) => a.position.distanceTo(from) - b.position.distanceTo(from))[0];
  return {
    stars,
    update(dt, sim, time) {
      elapsed += dt;
      for (const star of stars) {
        spinCollectibleStar(star, time);
        if (!star.collected && star.position.distanceTo(sim.position) < 24) {
          star.collected = true;
          star.root.visible = false;
          collected++;
          ctx.effects.ringBurst(star.position);
          ctx.effects.ringChime(collected);
          ctx.message(`STAR ${collected}/${stars.length}  ·  ${star.label}`, '#ffd27a');
        }
      }
      if (collected === stars.length) {
        const score = Math.round(Math.max(0, 14000 - elapsed * 10) + (100 - sim.damage) * 15 + ctx.bonusPoints());
        const grading = gradeSortie({ time: timeComponent(elapsed, 420, 1200), smoothness: smoothnessFromFlight(sim), accuracy: 100 });
        return { success: true, headline: 'Every star collected', score, time: elapsed, grading, details: [['Tour time', formatClock(elapsed)], ['Stars', `${collected}/${stars.length}`]] };
      }
      return null;
    },
    target() {
      const next = nextStar(ctx.sim.position);
      return next ? { x: next.position.x, y: next.position.y, z: next.position.z, label: `STAR · ${next.label}` } : null;
    },
    banner() {
      const next = nextStar(ctx.sim.position);
      return { title: 'Free Flight', objective: next ? `Collect the star over the ${next.label.toLowerCase()}` : 'Every star collected', timer: formatClock(elapsed), detail: `${collected}/${stars.length} stars · shut down (I) on runway or water to refuel`, progress: { done: collected, total: stars.length } };
    },
    summary: () => ({ found: collected, total: stars.length }),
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
    briefing: 'The sky is yours. Eight glowing stars hang over the landmarks — collect them all, practise water landings, or just watch the sun go down over Mount Ember.',
    mood: 'golden', storm: 0, fuel: 1, medals: [8, 5, 2],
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
