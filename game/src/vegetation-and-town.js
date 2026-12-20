// Living islands: instanced palms and rainforest, the Port Coral harbour town with lit windows,
// its pier and church, sailboats on the lagoons and gull flocks wheeling over the cliffs.
import { HARBOUR, ISLANDS, LIGHTHOUSE, BRIDGE } from './config.js';
import { terrainHeightAt, terrainSlopeAt, isOnRunwayPlateau } from './terrain-islands.js';
import { createSeededRandom } from './rng.js';
import { createGlowLights } from './glow-lights.js';

function buildPalmTrunkGeometry() {
  const g = new THREE.CylinderGeometry(0.22, 0.42, 9, 5, 5);
  g.translate(0, 4.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + Math.pow(pos.getY(i) / 9, 2) * 1.6);
  g.computeVertexNormals();
  return g;
}

function buildPalmCrownGeometry() {
  const positions = [];
  const fronds = 8, steps = 4, length = 5.2;
  for (let f = 0; f < fronds; f++) {
    const a = f / fronds * Math.PI * 2 + (f % 2) * 0.2;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const point = (s, w) => {
      const along = s / steps * length;
      return new THREE.Vector3(1.6 + dir.x * along + side.x * w, 9 + along * 0.55 - along * along * 0.16, dir.z * along + side.z * w);
    };
    for (let s = 0; s < steps; s++) {
      const w0 = 0.9 * (1 - s / steps) + 0.15, w1 = 0.9 * (1 - (s + 1) / steps) + 0.05;
      const a0 = point(s, -w0), b0 = point(s, w0), a1 = point(s + 1, -w1), b1 = point(s + 1, w1);
      const centreDip = new THREE.Vector3(0, -0.25, 0);
      a0.add(centreDip); b0.add(centreDip);
      positions.push(...a0.toArray(), ...a1.toArray(), ...b0.toArray(), ...b0.toArray(), ...a1.toArray(), ...b1.toArray());
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

function buildBroadleafGeometry() {
  const crown = new THREE.IcosahedronGeometry(3.2, 0);
  crown.scale(1, 0.85, 1);
  crown.translate(0, 6.5, 0);
  const trunk = new THREE.CylinderGeometry(0.3, 0.5, 4, 5);
  trunk.translate(0, 2, 0);
  return { crown, trunk };
}

function isClearOfLandmarks(x, z) {
  if (isOnRunwayPlateau(x, z) || Math.abs(x - (1175)) < 140 && Math.abs(z - 1600) < 300) return false;
  if (Math.hypot(x - HARBOUR.x, z - HARBOUR.z) < 330) return false;
  if (Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) < 40) return false;
  if (Math.abs(z - BRIDGE.z) < 30 && x > BRIDGE.fromX - 150 && x < BRIDGE.toX + 150) return false;
  return true;
}

export function plantIslandForests(seed) {
  const rng = createSeededRandom(seed * 7 + 3);
  const palms = [], trees = [];
  let attempts = 0;
  while ((palms.length < 1700 || trees.length < 2600) && attempts++ < 90000) {
    const x = rng.range(-4300, 4300), z = rng.range(-4300, 4300);
    const h = terrainHeightAt(x, z);
    if (h < 2.2 || h > 340 || !isClearOfLandmarks(x, z)) continue;
    const slope = terrainSlopeAt(x, z);
    if (h < 45 && slope < 0.45 && palms.length < 1700) palms.push({ x, y: h - 0.3, z, s: rng.range(0.75, 1.3), r: rng.range(0, Math.PI * 2) });
    else if (h >= 18 && slope < 0.8 && trees.length < 2600) trees.push({ x, y: h - 0.5, z, s: rng.range(0.7, 1.6) * (h > 220 ? 0.7 : 1), r: rng.range(0, Math.PI * 2), tint: rng.range(0, 1) });
  }
  const group = new THREE.Group();
  group.name = 'island-forests';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const trunkMesh = new THREE.InstancedMesh(buildPalmTrunkGeometry(), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 1, flatShading: true }), palms.length);
  const crownMesh = new THREE.InstancedMesh(buildPalmCrownGeometry(), new THREE.MeshStandardMaterial({ color: 0x4f9a35, roughness: 0.9, side: THREE.DoubleSide, flatShading: true }), palms.length);
  palms.forEach((t, i) => {
    m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.r), s.setScalar(t.s));
    trunkMesh.setMatrixAt(i, m);
    crownMesh.setMatrixAt(i, m);
  });
  const { crown, trunk } = buildBroadleafGeometry();
  const treeCrowns = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), trees.length);
  const treeTrunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x5a4532, roughness: 1, flatShading: true }), trees.length);
  const tint = new THREE.Color();
  trees.forEach((t, i) => {
    m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.r), s.set(t.s, t.s * (0.9 + t.tint * 0.3), t.s));
    treeCrowns.setMatrixAt(i, m);
    treeTrunks.setMatrixAt(i, m);
    treeCrowns.setColorAt(i, tint.setHSL(0.26 + t.tint * 0.08, 0.5, 0.2 + t.tint * 0.1));
  });
  for (const mesh of [trunkMesh, crownMesh, treeCrowns, treeTrunks]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function paintHouseFacade(emissive) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = emissive ? '#000' : '#f4efe6';
  ctx.fillRect(0, 0, 64, 64);
  const rng = createSeededRandom(emissive ? 5 : 6);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 8 + col * 18, y = 12 + row * 26;
      if (emissive) {
        ctx.fillStyle = createSeededRandom(row * 3 + col + 1).next() > 0.35 ? '#ffc56a' : '#000';
      } else ctx.fillStyle = rng.chance(0.5) ? '#3a4d5c' : '#2e3f4c';
      ctx.fillRect(x, y, 10, 13);
    }
  }
  if (!emissive) { ctx.fillStyle = '#5a3d2a'; ctx.fillRect(27, 46, 10, 18); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildGableRoofGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.58, 0);
  shape.lineTo(0.58, 0);
  shape.lineTo(0, 0.55);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1.1, bevelEnabled: false });
  g.translate(0, 0, -0.55);
  return g;
}

function findShorelineEastOf(x, z) {
  for (let sx = x; sx < x + 900; sx += 4) if (terrainHeightAt(sx, z) < -0.5) return sx;
  return x + 400;
}

export function buildHarbourTown(seed) {
  const rng = createSeededRandom(seed * 19 + 2);
  const group = new THREE.Group();
  group.name = 'port-coral-town';
  const houses = [];
  for (let gx = -360; gx <= 360; gx += 15.5) {
    for (let gz = -340; gz <= 340; gz += 15.5) {
      const x = HARBOUR.x - 140 + gx + rng.range(-4, 4), z = HARBOUR.z + gz + rng.range(-4, 4);
      if (Math.hypot(gx * 0.9, gz) > 350) continue;
      const h = terrainHeightAt(x, z);
      if (h < 1.6 || h > 70 || terrainSlopeAt(x, z) > 0.45 || rng.chance(0.1)) continue;
      houses.push({ x, z, y: h, w: rng.range(5.5, 9.5), d: rng.range(5.5, 8.5), hgt: rng.chance(0.15) ? rng.range(9, 13) : rng.range(4.5, 8.5), r: rng.range(-0.25, 0.25) + (rng.chance(0.5) ? 0 : Math.PI / 2) });
    }
  }
  const facade = paintHouseFacade(false), windows = paintHouseFacade(true);
  const bodyMaterial = new THREE.MeshStandardMaterial({ map: facade, emissiveMap: windows, emissive: 0xffb050, emissiveIntensity: 0.3, roughness: 0.85 });
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), bodyMaterial, houses.length);
  const roofs = new THREE.InstancedMesh(buildGableRoofGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.75, flatShading: true }), houses.length);
  const pastel = [0xfff6e8, 0xf6d8b8, 0xd8eef0, 0xf3c6b6, 0xfbe9a8, 0xcfe6c4, 0xffffff];
  const roofColours = [0xb6492f, 0xc45a35, 0x9e3d2b, 0x3f7f86, 0xc06a3e];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  houses.forEach((hs, i) => {
    q.setFromAxisAngle(up, hs.r);
    m.compose(p.set(hs.x, hs.y - 1, hs.z), q, s.set(hs.w, hs.hgt + 1, hs.d));
    bodies.setMatrixAt(i, m);
    bodies.setColorAt(i, c.setHex(rng.pick(pastel)));
    m.compose(p.set(hs.x, hs.y + hs.hgt, hs.z), q, s.set(hs.w, hs.w * 0.9, hs.d));
    roofs.setMatrixAt(i, m);
    roofs.setColorAt(i, c.setHex(rng.pick(roofColours)));
  });
  bodies.castShadow = roofs.castShadow = true;
  bodies.receiveShadow = roofs.receiveShadow = true;
  group.add(bodies, roofs);
  const church = buildChurch(HARBOUR.x - 120, HARBOUR.z - 40);
  group.add(church);
  const pier = buildPierAndCargo();
  group.add(pier.group);
  return { group, bodyMaterial, pierEnd: pier.pierEnd, cranes: pier.cranes, flags: pier.flags, houseCount: houses.length };
}

function buildChurch(x, z) {
  const group = new THREE.Group();
  const y = terrainHeightAt(x, z);
  group.position.set(x, y - 1, z);
  const white = new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.8, flatShading: true });
  const terracotta = new THREE.MeshStandardMaterial({ color: 0xb4452c, roughness: 0.7, flatShading: true });
  const nave = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 22), white);
  nave.position.y = 4.5;
  const naveRoof = new THREE.Mesh(buildGableRoofGeometry(), terracotta);
  naveRoof.scale.set(10, 8, 20);
  naveRoof.position.y = 9;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(6, 26, 6), white);
  tower.position.set(0, 13, -13);
  const belfry = new THREE.Mesh(new THREE.BoxGeometry(6.4, 4, 6.4), new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc070, emissiveIntensity: 0.6 }));
  belfry.position.set(0, 24, -13);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(4.4, 11, 4), terracotta);
  spire.rotation.y = Math.PI / 4;
  spire.position.set(0, 31.5, -13);
  for (const mesh of [nave, naveRoof, tower, spire]) { mesh.castShadow = true; mesh.receiveShadow = true; }
  group.add(nave, naveRoof, tower, belfry, spire);
  return group;
}

function buildPierAndCargo() {
  const group = new THREE.Group();
  const z = HARBOUR.z;
  const shore = findShorelineEastOf(HARBOUR.x - 200, z);
  const length = 150;
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6b4c, roughness: 1, flatShading: true });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(length + 30, 1, 8), wood);
  deck.position.set(shore + length / 2 - 15, 1.8, z);
  deck.receiveShadow = deck.castShadow = true;
  group.add(deck);
  const pileGeometry = new THREE.CylinderGeometry(0.35, 0.35, 6, 5);
  for (let x = shore - 10; x < shore + length; x += 12) {
    for (const side of [-3.5, 3.5]) {
      const pile = new THREE.Mesh(pileGeometry, wood);
      pile.position.set(x, -1, z + side);
      group.add(pile);
    }
  }
  const crateColours = [0xd2583c, 0x3f7f86, 0xe3b04b, 0x5c8a4a];
  const crateGeometry = new THREE.BoxGeometry(2.4, 2.4, 2.4);
  const rng = createSeededRandom(77);
  for (let i = 0; i < 14; i++) {
    const crate = new THREE.Mesh(crateGeometry, new THREE.MeshStandardMaterial({ color: crateColours[i % 4], roughness: 0.8 }));
    crate.position.set(shore + length - 20 + (i % 4) * 2.6, 3.5 + Math.floor(i / 8) * 2.4, z - 2.5 + Math.floor((i % 8) / 4) * 2.6);
    crate.rotation.y = rng.range(-0.1, 0.1);
    crate.castShadow = true;
    group.add(crate);
  }
  const cranes = [[shore + length - 6, z + 3, 0.2], [shore + 40, z - 6, 2.6], [shore - 30, z + 14, -0.6]].map(([cx, cz, turn]) => buildDockCrane(cx, cz, turn));
  const flags = [[shore - 6, z + 4.5], [shore + 60, z + 4.5], [shore + length + 2, z - 4]].map(([fx, fz], i) => buildWindFlag(fx, 1.8, fz, [0xd2583c, 0x2f6f78, 0xe3b04b][i]));
  group.add(...cranes, ...flags.map((f) => f.group));
  group.add(buildWaterfrontSheds(shore, z), buildMooredBoats(shore, length, z), buildPierheadLight(shore + length + 8, z));
  const lamps = [];
  for (let x = shore - 160; x < shore + length; x += 22) lamps.push({ x, y: x < shore ? terrainHeightAt(x, z + 9) + 5 : 6, z: z + 9, colour: 0xffcf80, size: 3.5 });
  group.add(createGlowLights(lamps, { minPixels: 1.6 }));
  return { group, cranes, flags, pierEnd: new THREE.Vector3(shore + length, 0, z) };
}

function buildWindFlag(x, y, z, colour) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 9, 5), new THREE.MeshStandardMaterial({ color: 0xe8e8e8 }));
  pole.position.y = 4.5;
  const pivot = new THREE.Group();
  pivot.position.y = 8.4;
  const clothGeometry = new THREE.PlaneGeometry(2.6, 1.5, 6, 1);
  clothGeometry.translate(1.3, -0.75, 0);
  const cloth = new THREE.Mesh(clothGeometry, new THREE.MeshStandardMaterial({ color: colour, side: THREE.DoubleSide, roughness: 0.8 }));
  pivot.add(cloth);
  group.add(pole, pivot);
  return { group, pivot, cloth, rest: clothGeometry.getAttribute('position').array.slice() };
}

// Flags stream downwind and ripple faster as the wind picks up.
export function flutterFlags(flags, wind, time) {
  const speed = Math.hypot(wind.x, wind.z);
  for (const f of flags) {
    f.pivot.rotation.y = Math.atan2(wind.x, wind.z) - Math.PI / 2;
    const pos = f.cloth.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const along = f.rest[i * 3];
      pos.setZ(i, Math.sin(along * 2.4 - time * (3 + speed)) * along * 0.12 * Math.min(1.5, 0.4 + speed / 8));
      pos.setY(i, f.rest[i * 3 + 1] - along * 0.25 * Math.max(0, 1 - speed / 6));
    }
    pos.needsUpdate = true;
  }
}

export function swingHarbourCranes(cranes, time) {
  cranes.forEach((crane, i) => { crane.rotation.y = crane.userData.restTurn + Math.sin(time * 0.12 + i * 2.1) * 0.7; });
}

function buildDockCrane(x, z, turn) {
  const crane = new THREE.Group();
  crane.position.set(x, 2, z);
  crane.rotation.y = turn;
  crane.userData.restTurn = turn;
  const steel = new THREE.MeshStandardMaterial({ color: 0xe8a93a, roughness: 0.6, flatShading: true });
  for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 22, 0.7), steel);
    leg.position.set(lx, 11, lz);
    crane.add(leg);
  }
  const cab = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 5), new THREE.MeshStandardMaterial({ color: 0xd2583c, roughness: 0.6 }));
  cab.position.y = 23.5;
  const jib = new THREE.Mesh(new THREE.BoxGeometry(30, 1.4, 1.4), steel);
  jib.position.set(9, 25.5, 0);
  const cable = new THREE.Mesh(new THREE.BoxGeometry(0.12, 14, 0.12), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  cable.position.set(20, 18.5, 0);
  for (const part of [cab, jib]) part.castShadow = true;
  crane.add(cab, jib, cable);
  return crane;
}

function buildWaterfrontSheds(shore, z) {
  const group = new THREE.Group();
  const rng = createSeededRandom(404);
  const walls = [0xd9cfbd, 0x9fb7b9, 0xc98d6a];
  for (let i = 0; i < 4; i++) {
    const sx = shore - 60 - (i % 2) * 34, sz = z - 70 + i * 46;
    const ground = Math.max(terrainHeightAt(sx, sz), 1.5);
    const shed = new THREE.Mesh(new THREE.BoxGeometry(26, 9, 18), new THREE.MeshStandardMaterial({ color: walls[i % 3], roughness: 0.85, flatShading: true }));
    shed.position.set(sx, ground + 4, sz);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 27, 10, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0x6f7f86, roughness: 0.5, metalness: 0.3, flatShading: true }));
    roof.rotation.set(0, 0, Math.PI / 2);
    roof.scale.set(1, 1, 0.5);
    roof.position.set(sx, ground + 8.5, sz);
    shed.castShadow = roof.castShadow = shed.receiveShadow = true;
    group.add(shed, roof);
  }
  const containerColours = [0xd2583c, 0x2f6f78, 0xe3b04b, 0x4a6fa8, 0xf2efe6];
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 2.6, 2.5), new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true }), 30);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < 30; i++) {
    const cx = shore - 16 - Math.floor(i / 10) * 7, cz = z - 40 + (i % 5) * 3, layer = Math.floor((i % 10) / 5);
    m.makeTranslation(cx, Math.max(terrainHeightAt(cx, cz), 1.5) + 1.3 + layer * 2.6, cz + rng.range(-0.2, 0.2));
    boxes.setMatrixAt(i, m);
    boxes.setColorAt(i, c.setHex(containerColours[(i * 7) % containerColours.length]));
  }
  boxes.castShadow = true;
  group.add(boxes);
  return group;
}

function buildMooredBoats(shore, length, z) {
  const count = 12;
  const hulls = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 1.4, 8).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.6, flatShading: true }), count);
  const cabins = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1.8, 2.6).translate(0, 2, 0.8), new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.7 }), count);
  const hullColours = [0x2a4d6e, 0xd2583c, 0x2f6f78, 0xf2efe6, 0xe3b04b];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), c = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    p.set(shore + 10 + Math.floor(i / 2) * 20, 0, z + side * 9.5);
    q.setFromAxisAngle(up, Math.PI / 2 + (i % 3) * 0.06);
    m.compose(p, q, s);
    hulls.setMatrixAt(i, m);
    cabins.setMatrixAt(i, m);
    hulls.setColorAt(i, c.setHex(hullColours[i % hullColours.length]));
  }
  hulls.castShadow = cabins.castShadow = true;
  const group = new THREE.Group();
  group.add(hulls, cabins);
  return group;
}

function buildPierheadLight(x, z) {
  const group = new THREE.Group();
  group.position.set(x, 1.5, z);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 9, 10), new THREE.MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.6 }));
  tower.position.y = 4.5;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 2, 10), new THREE.MeshStandardMaterial({ color: 0x2f9a4a, roughness: 0.6 }));
  band.position.y = 6;
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.2, 8), new THREE.MeshStandardMaterial({ color: 0xbfffd0, emissive: 0x6dff9a, emissiveIntensity: 2 }));
  lamp.position.y = 9.6;
  group.add(tower, band, lamp, createGlowLights([{ x: 0, y: 9.8, z: 0, colour: 0x6dff9a, size: 9 }], { minPixels: 4 }));
  return group;
}

function paintWakeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 64, 256);
  for (const side of [-1, 1]) {
    const g = ctx.createLinearGradient(0, 256, 0, 0); // apex at the stern, fading behind the boat
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(32, 256); ctx.lineTo(32 + side * 30, 0); ctx.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

const wakeAssets = { geometry: null, material: null };

// A V-shaped wake trailing behind the stern (+Z); geometry and material shared by the whole fleet.
function createBoatWake() {
  wakeAssets.geometry ??= new THREE.PlaneGeometry(9, 34).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.3, 21);
  wakeAssets.material ??= new THREE.MeshBasicMaterial({ color: 0xffffff, alphaMap: paintWakeTexture(), transparent: true, opacity: 0.55, depthWrite: false });
  const wake = new THREE.Mesh(wakeAssets.geometry, wakeAssets.material);
  wake.renderOrder = 4;
  return wake;
}

function buildSailboat(rng) {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-1.4, 0); shape.lineTo(1.4, 0); shape.lineTo(1.0, -1.1); shape.lineTo(-1.0, -1.1); shape.closePath();
  const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 9, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: rng.pick([0xffffff, 0x2a4d6e, 0xd2583c]), roughness: 0.6, flatShading: true }));
  hull.position.set(0, 0.9, -4.5);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 12, 4), new THREE.MeshStandardMaterial({ color: 0xdddddd }));
  mast.position.y = 6.8;
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0); sailShape.lineTo(0, 10.5); sailShape.lineTo(4.6, 0); sailShape.closePath();
  const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), new THREE.MeshStandardMaterial({ color: 0xfffaf0, side: THREE.DoubleSide, roughness: 0.9 }));
  sail.rotation.y = Math.PI / 2 + 0.3;
  sail.position.set(0, 1.6, 0.4);
  group.add(hull, mast, sail);
  group.traverse((o) => { o.castShadow = true; });
  group.add(createBoatWake());
  return group;
}

export function launchSailboats(seed) {
  const rng = createSeededRandom(seed * 23 + 9);
  const boats = [];
  const group = new THREE.Group();
  group.name = 'sailboats';
  const anchors = [[700, -60], [560, -260], [720, 260], [1180, 60], [HARBOUR.x + 350, HARBOUR.z + 150], [HARBOUR.x + 420, HARBOUR.z - 260], [-60, 1350], [2300, 300], [1900, -1100], [-1400, -100], [2400, 2200], [-200, 2300], [3300, 400]];
  for (const [ax, az] of anchors) {
    const x = ax + rng.range(-80, 80), z = az + rng.range(-80, 80);
    if (terrainHeightAt(x, z) > -2) continue;
    const boat = buildSailboat(rng);
    boat.position.set(x, 0, z);
    boat.rotation.y = rng.range(0, Math.PI * 2);
    group.add(boat);
    boats.push({ mesh: boat, cx: x, cz: z, radius: rng.range(60, 140), speed: rng.range(0.02, 0.05) * (rng.chance(0.5) ? 1 : -1), phase: rng.range(0, 6.28) });
  }
  return { group, boats };
}

export function sailBoatsAround(fleet, time) {
  for (const b of fleet.boats) {
    const a = b.phase + time * b.speed;
    b.mesh.position.set(b.cx + Math.cos(a) * b.radius, Math.sin(time * 1.3 + b.phase) * 0.25, b.cz + Math.sin(a) * b.radius);
    b.mesh.rotation.set(Math.sin(time * 0.9 + b.phase) * 0.05, -a + (b.speed > 0 ? Math.PI : 0), 0.12 * Math.sign(b.speed));
  }
}

export function releaseGullFlocks(seed) {
  const rng = createSeededRandom(seed * 3 + 1);
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, -0.5, -1.6, 0.1, 0.1, 0, 0, 0.4,
    0, 0, -0.5, 0, 0, 0.4, 1.6, 0.1, 0.1,
  ], 3));
  wing.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, side: THREE.DoubleSide, roughness: 0.8 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.flapTime = { value: 0 };
    material.userData.shader = shader;
    shader.vertexShader = 'uniform float flapTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n transformed.y += abs(transformed.x) * sin(flapTime * 9.0 + float(gl_InstanceID) * 1.7) * 0.7;');
  };
  const centres = [[790, 196, -150], [HARBOUR.x + 80, 55, HARBOUR.z], [LIGHTHOUSE.x - 40, 95, LIGHTHOUSE.z + 30], [ISLANDS.beaconPoint.x - 200, 70, ISLANDS.beaconPoint.z + 250], [-300, 70, 1250]];
  const birds = [];
  for (const [cx, cy, cz] of centres) {
    for (let i = 0; i < 9; i++) birds.push({ cx, cy: cy + rng.range(-12, 12), cz, radius: rng.range(30, 80), speed: rng.range(0.25, 0.45), phase: rng.range(0, 6.28) });
  }
  const mesh = new THREE.InstancedMesh(wing, material, birds.length);
  mesh.frustumCulled = false;
  mesh.name = 'gull-flocks';
  return { mesh, birds, material, matrix: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler() };
}

export function wheelGullFlocks(flocks, time) {
  if (flocks.material.userData.shader) flocks.material.userData.shader.uniforms.flapTime.value = time;
  const p = new THREE.Vector3(), s = new THREE.Vector3(2.1, 2.1, 2.1);
  flocks.birds.forEach((b, i) => {
    const a = b.phase + time * b.speed;
    p.set(b.cx + Math.cos(a) * b.radius, b.cy + Math.sin(a * 2) * 4, b.cz + Math.sin(a) * b.radius);
    flocks.e.set(0, Math.PI - a, 0.35);
    flocks.q.setFromEuler(flocks.e);
    flocks.mesh.setMatrixAt(i, flocks.matrix.compose(p, flocks.q, s));
  });
  flocks.mesh.instanceMatrix.needsUpdate = true;
}
