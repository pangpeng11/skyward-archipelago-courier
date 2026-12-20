// Procedural archipelago: one analytic height field sculpts every island, the airfield
// plateau and the volcano crater; the same function answers collision and minimap queries.
import { ISLANDS, RUNWAY, WORLD, BRIDGE, PALETTE } from './config.js';
import { fractalNoise2D, valueNoise2D, smoothstep, clamp, createSeededRandom } from './rng.js';

const islets = [];

export function scatterIslets(seed) {
  const rng = createSeededRandom(seed * 977 + 11);
  islets.length = 0;
  // Hand-placed outer islets that layer the horizon behind the airfield and the volcano.
  islets.push({ x: -1350, z: -700, radius: 240, height: 58 }, { x: 1700, z: -2650, radius: 270, height: 72 }, { x: -2150, z: -3300, radius: 300, height: 90 });
  const avoid = [
    [ISLANDS.emberPeak.x, ISLANDS.emberPeak.z, 1900], [ISLANDS.gullKey.x, ISLANDS.gullKey.z, 1300],
    [ISLANDS.portCoral.x, ISLANDS.portCoral.z, 1250], [ISLANDS.beaconPoint.x, ISLANDS.beaconPoint.z, 600],
    [ISLANDS.windrow.x, ISLANDS.windrow.z, 1100],
  ];
  let guard = 0;
  while (islets.length < 14 && guard++ < 400) {
    const x = rng.range(-3900, 3900), z = rng.range(-3900, 3900);
    if (avoid.some(([ax, az, r]) => Math.hypot(x - ax, z - az) < r)) continue;
    if (islets.some((i) => Math.hypot(x - i.x, z - i.z) < 700)) continue;
    islets.push({ x, z, radius: rng.range(110, 260), height: rng.range(14, 70) });
  }
  return islets;
}

function islandProfile(t, height, sharpness) {
  if (t < 1) return height * Math.pow(1 - t, sharpness);
  return WORLD.seaFloor * smoothstep(1, 1.35, t);
}

function sculptVolcano(x, z) {
  const v = ISLANDS.emberPeak;
  const dx = x - v.x, dz = z - v.z;
  const d = Math.hypot(dx, dz);
  if (d > v.radius * 1.6) return WORLD.seaFloor;
  const wobble = 1 + 0.17 * fractalNoise2D(x * 0.0011, z * 0.0011, 3, 41);
  const t = d / (v.radius * wobble);
  let h = islandProfile(t, v.height, 1.55);
  if (t < 1) {
    const angle = Math.atan2(dz, dx);
    const gullies = Math.abs(Math.sin(angle * 9 + fractalNoise2D(x * 0.003, z * 0.003, 2, 5) * 3));
    h += (1 - t) * (1 - t) * 34 * (gullies - 0.5);
    const rimHeight = v.height * Math.pow(1 - v.craterRadius / v.radius, 1.55);
    if (d < v.craterRadius) h = rimHeight + 6 - v.craterDepth * (1 - (d / v.craterRadius) ** 2);
    else if (d < v.craterRadius * 1.5) h = Math.max(h, rimHeight + 6 * (1 - (d - v.craterRadius) / (v.craterRadius * 0.5)));
  }
  return h;
}

function sculptAirfieldKey(x, z) {
  const g = ISLANDS.gullKey;
  const dx = x - g.x, dz = z - g.z;
  if (Math.abs(dx) > g.halfWidth * 1.6 || Math.abs(dz) > g.halfLength * 1.5) return WORLD.seaFloor;
  const wobble = 1 + 0.14 * fractalNoise2D(x * 0.0016, z * 0.0016, 3, 77);
  const t = Math.hypot(dx / g.halfWidth, dz / g.halfLength) / wobble;
  let h = islandProfile(t, g.height, 0.8);
  if (t < 1) h += Math.max(0, fractalNoise2D(x * 0.004, z * 0.004, 3, 9)) * 26 * (1 - t);
  return flattenRunwayPlateau(x, z, h);
}

function distanceOutsideRect(x, z, cx, cz, halfX, halfZ) {
  return Math.hypot(Math.max(Math.abs(x - cx) - halfX, 0), Math.max(Math.abs(z - cz) - halfZ, 0));
}

function flattenRunwayPlateau(x, z, h) {
  const runwayOut = distanceOutsideRect(x, z, RUNWAY.x, RUNWAY.z, RUNWAY.width / 2 + 70, RUNWAY.length / 2 + 90);
  const apronOut = distanceOutsideRect(x, z, RUNWAY.x + 175, RUNWAY.z + 150, 120, 240);
  const blend = smoothstep(0, 140, Math.min(runwayOut, apronOut));
  return RUNWAY.elevation + (h - RUNWAY.elevation) * blend;
}

function sculptHarbourIsland(x, z) {
  const p = ISLANDS.portCoral;
  const dx = x - p.x, dz = z - p.z;
  const d = Math.hypot(dx, dz);
  if (d > p.radius * 1.6) return WORLD.seaFloor;
  const wobble = 1 + 0.2 * fractalNoise2D(x * 0.0014, z * 0.0014, 3, 23);
  const t = d / (p.radius * wobble);
  let h = islandProfile(t, p.height, 1.25);
  if (t < 1) {
    const secondPeak = Math.exp(-((x - (p.x - 380)) ** 2 + (z - (p.z - 300)) ** 2) / 90000) * 110;
    h += secondPeak * (1 - t) + fractalNoise2D(x * 0.005, z * 0.005, 3, 13) * 16 * (1 - t);
    // A gentle shelf on the east shore for the harbour town.
    const shelf = smoothstep(560, 220, Math.hypot(x - (p.x + 760), z - (p.z + 140)));
    h = h + (Math.min(h, 3 + Math.max(0, 0.92 - t) * 110) - h) * shelf;
  }
  return h;
}

function sculptLighthouseCliffs(x, z) {
  const b = ISLANDS.beaconPoint;
  const dx = x - b.x, dz = z - b.z;
  const d = Math.hypot(dx * 0.8, dz * 1.15);
  if (d > b.radius * 1.7) return WORLD.seaFloor;
  const wobble = 1 + 0.16 * fractalNoise2D(x * 0.006, z * 0.006, 3, 61);
  const t = d / (b.radius * wobble);
  if (t < 0.78) return b.height * (0.82 + 0.18 * fractalNoise2D(x * 0.012, z * 0.012, 2, 3)) - t * 14;
  if (t < 1) return b.height * smoothstep(1, 0.8, t) * 0.85;
  return WORLD.seaFloor * smoothstep(1, 1.25, t);
}

function sculptTurbineRidge(x, z) {
  const w = ISLANDS.windrow;
  const dx = x - w.x, dz = z - w.z;
  const c = Math.cos(w.angle), s = Math.sin(w.angle);
  const u = dx * c + dz * s, v = -dx * s + dz * c;
  const t = Math.hypot(u / (w.length / 2), v / w.width) / (1 + 0.15 * fractalNoise2D(x * 0.002, z * 0.002, 3, 88));
  if (t > 1.6) return WORLD.seaFloor;
  return islandProfile(t, w.height, 1.05) + (t < 1 ? fractalNoise2D(x * 0.006, z * 0.006, 2, 17) * 12 * (1 - t) : 0);
}

function sculptBridgeHeadlands(x, z) {
  let h = WORLD.seaFloor;
  for (const [hx, hz, r, height] of [[BRIDGE.fromX - 40, BRIDGE.z, 170, 34], [BRIDGE.toX + 50, BRIDGE.z, 170, 30]]) {
    const t = Math.hypot(x - hx, z - hz) / r;
    if (t < 1.4) h = Math.max(h, islandProfile(t, height, 0.9));
  }
  return h;
}

function sculptIslets(x, z) {
  let h = WORLD.seaFloor;
  for (const i of islets) {
    const d = Math.hypot(x - i.x, z - i.z);
    if (d > i.radius * 1.4) continue;
    const t = d / (i.radius * (1 + 0.25 * valueNoise2D(x * 0.02, z * 0.02, 5)));
    h = Math.max(h, islandProfile(t, i.height, 1.3));
  }
  return h;
}

export function terrainHeightAt(x, z) {
  let h = Math.max(
    sculptVolcano(x, z), sculptAirfieldKey(x, z), sculptHarbourIsland(x, z),
    sculptLighthouseCliffs(x, z), sculptTurbineRidge(x, z), sculptBridgeHeadlands(x, z), sculptIslets(x, z),
  );
  if (h > 2 && !isOnRunwayPlateau(x, z)) h += fractalNoise2D(x * 0.02, z * 0.02, 2, 99) * 2.2 * smoothstep(2, 12, h);
  return h;
}

export function isOnRunwayPlateau(x, z) {
  return Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 60 && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 80;
}

export function isOnRunwaySurface(x, z) {
  return Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 2 && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 4;
}

export function surfaceTypeAt(x, z) {
  if (isOnRunwaySurface(x, z)) return 'runway';
  const h = terrainHeightAt(x, z);
  return h < 0.4 ? 'water' : 'land';
}

export function terrainSlopeAt(x, z, step = 6) {
  const hx = terrainHeightAt(x + step, z) - terrainHeightAt(x - step, z);
  const hz = terrainHeightAt(x, z + step) - terrainHeightAt(x, z - step);
  return Math.hypot(hx, hz) / (2 * step);
}

const terrainTint = new THREE.Color();

function paintTerrainColour(colour, x, z, h, slope) {
  const n = fractalNoise2D(x * 0.004, z * 0.004, 3, 321);
  const fine = valueNoise2D(x * 0.05, z * 0.05, 4) * 0.5 + 0.5;
  const set = (hex) => colour.setHex(hex);
  if (isOnRunwayPlateau(x, z) || (h > 4 && h < 6 && Math.abs(x - RUNWAY.x - 175) < 140 && Math.abs(z - RUNWAY.z - 150) < 280)) set(fine > 0.5 ? PALETTE.grassLight : PALETTE.grassMid);
  else if (h < 1.2) set(PALETTE.wetSand);
  else if (h < 3 + n * 1.5 && slope < 0.45) set(PALETTE.sand);
  else {
    const volcanoDist = Math.hypot(x - ISLANDS.emberPeak.x, z - ISLANDS.emberPeak.z);
    if (h > 330 + n * 60) {
      set(volcanoDist < ISLANDS.emberPeak.craterRadius * 1.6 ? PALETTE.scorch : PALETTE.ash);
    } else if (slope > 0.85) set(PALETTE.cliff);
    else {
      // Blend meadow, grass, rainforest and sun-dried slopes so hillsides read as varied, not banded.
      const m = fractalNoise2D(x * 0.0021 + 7.3, z * 0.0021, 3, 777);
      colour.setHex(PALETTE.grassLight).lerp(terrainTint.setHex(PALETTE.grassMid), smoothstep(-0.32, 0.0, n));
      colour.lerp(terrainTint.setHex(PALETTE.jungle), smoothstep(0.08, 0.32, n));
      colour.lerp(terrainTint.setHex(PALETTE.dryGrass), smoothstep(0.12, 0.45, m) * 0.65 * (1 - smoothstep(0.1, 0.3, n)));
      colour.lerp(terrainTint.setHex(PALETTE.meadow), smoothstep(-0.25, -0.5, m) * 0.6);
      colour.lerp(terrainTint.setHex(PALETTE.rock), smoothstep(0.5, 0.8, slope));
    }
    if (h > 250 && h <= 330 + n * 60) colour.lerp(new THREE.Color(PALETTE.rock), smoothstep(250, 340, h));
  }
  colour.multiplyScalar(0.88 + fine * 0.24);
}

export function buildTerrainMesh() {
  const { size, segments } = WORLD;
  const verts = segments + 1;
  const positions = new Float32Array(verts * verts * 3);
  const colours = new Float32Array(verts * verts * 3);
  const heights = new Float32Array(verts * verts);
  const cell = size / segments;
  for (let j = 0; j < verts; j++) {
    for (let i = 0; i < verts; i++) {
      const k = j * verts + i;
      const x = -size / 2 + i * cell, z = -size / 2 + j * cell;
      heights[k] = terrainHeightAt(x, z);
      positions.set([x, heights[k], z], k * 3);
    }
  }
  const colour = new THREE.Color();
  for (let j = 0; j < verts; j++) {
    for (let i = 0; i < verts; i++) {
      const k = j * verts + i;
      const hL = heights[j * verts + Math.max(0, i - 1)], hR = heights[j * verts + Math.min(segments, i + 1)];
      const hU = heights[Math.max(0, j - 1) * verts + i], hD = heights[Math.min(segments, j + 1) * verts + i];
      const slope = Math.hypot(hR - hL, hD - hU) / (2 * cell);
      paintTerrainColour(colour, positions[k * 3], positions[k * 3 + 2], heights[k], slope);
      colours.set([colour.r, colour.g, colour.b], k * 3);
    }
  }
  const indices = [];
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * verts + i, b = a + 1, c = a + verts, d = c + 1;
      if (Math.max(heights[a], heights[b], heights[c], heights[d]) < -7) continue; // hidden under the sea
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'archipelago-terrain';
  return mesh;
}

// Sea depth baked into a texture so the ocean shader can paint lagoons, reefs and surf.
export function bakeSeaDepthTexture(resolution = 256) {
  const data = new Uint8Array(resolution * resolution * 4);
  const extent = WORLD.size;
  for (let j = 0; j < resolution; j++) {
    for (let i = 0; i < resolution; i++) {
      const x = -extent / 2 + (i + 0.5) / resolution * extent;
      const z = -extent / 2 + (j + 0.5) / resolution * extent;
      const h = terrainHeightAt(x, z);
      const depth = clamp(-h / 40, 0, 1);
      const k = (j * resolution + i) * 4;
      data[k] = Math.round(depth * 255);
      data[k + 1] = h > 0 ? 255 : 0;
      data[k + 2] = 0;
      data[k + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Painted top-down chart of the islands for the HUD minimap and mission briefings.
export function paintIslandChart(resolution = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(resolution, resolution);
  for (let j = 0; j < resolution; j++) {
    for (let i = 0; i < resolution; i++) {
      const x = -WORLD.size / 2 + (i + 0.5) / resolution * WORLD.size;
      const z = -WORLD.size / 2 + (j + 0.5) / resolution * WORLD.size;
      const h = terrainHeightAt(x, z);
      const k = (j * resolution + i) * 4;
      let r, g, b, a = 235;
      if (h < -10) { r = 10; g = 40; b = 70; a = 150; }
      else if (h < 0.4) { r = 30; g = 120; b = 140; a = 190; }
      else if (h < 5) { r = 220; g = 205; b = 150; }
      else if (h < 300) { const s = 1 - h / 400; r = 60 * s + 40; g = 140 * s + 50; b = 70 * s + 30; }
      else { r = 120; g = 100; b = 90; }
      if (isOnRunwaySurface(x, z)) { r = g = b = 40; }
      image.data.set([r, g, b, a], k);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
