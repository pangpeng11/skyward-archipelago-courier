// Living world: instanced gull flocks that scatter from the aircraft, sailboats and an
// inter-island ferry with trailing wakes, AI floatplanes on harbour/runway circuits with
// strobing nav lights, a distant airliner with sunlit contrails, harbour and airfield service
// vehicles with amber beacons, and tiny people strolling Port Coral pier.
import { HARBOUR, ISLANDS, LIGHTHOUSE, RUNWAY } from './config.js';
import { terrainHeightAt } from './terrain-islands.js';
import { createSeededRandom, clamp } from './rng.js';

const SCRATCH_M = new THREE.Matrix4();
const SCRATCH_Q = new THREE.Quaternion();
const SCRATCH_E = new THREE.Euler();
const SCRATCH_P = new THREE.Vector3();
const SCRATCH_S = new THREE.Vector3();
const SCRATCH_V = new THREE.Vector3();
const SCRATCH_C = new THREE.Color();
const WHITE_COLOUR = new THREE.Color(0xffffff);
const FERRY_POS = new THREE.Vector3();
const FERRY_TAN = new THREE.Vector3();

// Merges simple primitive parts into one vertex-coloured non-indexed BufferGeometry for InstancedMesh.
function mergeColouredParts(parts) {
  let totalVerts = 0;
  const prepared = parts.map(({ geometry, colour }) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    totalVerts += g.getAttribute('position').count;
    return { g, col: new THREE.Color(colour) };
  });
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colours = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const { g, col } of prepared) {
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    positions.set(pos.array, offset * 3);
    normals.set(nrm.array, offset * 3);
    for (let i = 0; i < pos.count; i++) {
      const k = (offset + i) * 3;
      colours[k] = col.r; colours[k + 1] = col.g; colours[k + 2] = col.b;
    }
    offset += pos.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return merged;
}

// Distance from a point to the player's short forward flight-path segment (for scatter & shrink-away).
function distanceToFlightPath(point, playerPos, playerVel) {
  if (!playerPos) return 9999;
  const vx = playerVel ? playerVel.x * 2.4 : 0;
  const vy = playerVel ? playerVel.y * 2.4 : 0;
  const vz = playerVel ? playerVel.z * 2.4 : 0;
  const lenSq = vx * vx + vy * vy + vz * vz;
  const px = point.x - playerPos.x, py = point.y - playerPos.y, pz = point.z - playerPos.z;
  const t = lenSq > 1 ? clamp((px * vx + py * vy + pz * vz) / lenSq, 0, 1) : 0;
  return Math.hypot(px - vx * t, py - vy * t, pz - vz * t);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function paintWakeAlphaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 64, 256);
  for (const side of [-1, 1]) {
    const g = ctx.createLinearGradient(0, 256, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(32, 256); ctx.lineTo(32 + side * 30, 0); ctx.stroke();
  }
  const foam = ctx.createLinearGradient(0, 256, 0, 48);
  foam.addColorStop(0, 'rgba(255,255,255,0.55)');
  foam.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = foam;
  ctx.fillRect(26, 48, 12, 208);
  return new THREE.CanvasTexture(canvas);
}

// One shared Points cloud for every moving strobe, nav light, headlight and amber roof beacon.
const beaconVertexShader = /* glsl */`
  attribute vec3 colour;
  attribute float size;
  attribute float phase;
  uniform float time;
  uniform float pixelScale;
  varying vec3 vColour;
  varying float vAlpha;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float pulse = phase < 0.0 ? 1.0 : (phase < 10.0 ? step(fract(time * 1.15 + phase), 0.14) : 0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * 7.5 + phase), 3.0));
    float vis = step(0.01, size);
    gl_PointSize = clamp(size * pixelScale / max(-mvPosition.z, 1.0), 2.5, 42.0) * pulse * vis;
    vColour = colour;
    vAlpha = pulse * vis;
  }`;

const beaconFragmentShader = /* glsl */`
  varying vec3 vColour;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0 || vAlpha < 0.05) discard;
    float core = exp(-r * 13.0);
    float halo = exp(-r * 3.2) * 0.45;
    gl_FragColor = vec4(vColour * (core * 2.1 + halo), vAlpha);
  }`;

function buildAmbientBeaconCloud(capacity) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(capacity * 3);
  const colours = new Float32Array(capacity * 3);
  const sizes = new Float32Array(capacity);
  const phases = new Float32Array(capacity);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('colour', new THREE.BufferAttribute(colours, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, pixelScale: { value: 600 } },
    vertexShader: beaconVertexShader, fragmentShader: beaconFragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 8;
  points.name = 'ambient-beacons';
  return { points, positions, colours, sizes, phases, capacity, cursor: 0 };
}

function resetBeaconCursor(cloud) {
  cloud.cursor = 0;
  cloud.sizes.fill(0);
}

function pushBeacon(cloud, x, y, z, hex, size, phase = -1) {
  if (cloud.cursor >= cloud.capacity || size <= 0) return;
  const i = cloud.cursor++;
  const k = i * 3;
  cloud.positions[k] = x; cloud.positions[k + 1] = y; cloud.positions[k + 2] = z;
  SCRATCH_C.setHex(hex);
  cloud.colours[k] = SCRATCH_C.r; cloud.colours[k + 1] = SCRATCH_C.g; cloud.colours[k + 2] = SCRATCH_C.b;
  cloud.sizes[i] = size;
  cloud.phases[i] = phase;
}

function commitBeaconCloud(cloud, time, pixelScale) {
  cloud.points.material.uniforms.time.value = time;
  cloud.points.material.uniforms.pixelScale.value = pixelScale;
  const g = cloud.points.geometry;
  g.getAttribute('position').needsUpdate = true;
  g.getAttribute('colour').needsUpdate = true;
  g.getAttribute('size').needsUpdate = true;
  g.getAttribute('phase').needsUpdate = true;
}

// 1. Gull flocks: flapping instanced wings that scatter away when the player flies close.
function buildGullFlocks(seed) {
  const rng = createSeededRandom(seed * 3 + 1);
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, -0.55, -1.65, 0.1, 0.12, 0, 0, 0.42,
    0, 0, -0.55, 0, 0, 0.42, 1.65, 0.1, 0.12,
  ], 3));
  wing.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, side: THREE.DoubleSide, roughness: 0.8 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.flapTime = { value: 0 };
    material.userData.shader = shader;
    shader.vertexShader = 'uniform float flapTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n transformed.y += abs(transformed.x) * sin(flapTime * 9.5 + float(gl_InstanceID) * 1.7) * 0.72;');
  };
  const centres = [
    [790, 196, -150], [HARBOUR.x + 110, 58, HARBOUR.z - 20], [LIGHTHOUSE.x - 40, 95, LIGHTHOUSE.z + 30],
    [ISLANDS.beaconPoint.x - 200, 72, ISLANDS.beaconPoint.z + 250], [-320, 62, 1280], [1080, 78, 1780], [210, 115, 420],
  ];
  const birds = [];
  for (const [cx, cy, cz] of centres) {
    for (let i = 0; i < 8; i++) {
      birds.push({
        cx, cy: cy + rng.range(-12, 12), cz,
        radius: rng.range(28, 78), speed: rng.range(0.24, 0.46), phase: rng.range(0, 6.28),
        ox: 0, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, panic: 0,
      });
    }
  }
  const mesh = new THREE.InstancedMesh(wing, material, birds.length);
  mesh.frustumCulled = false;
  mesh.name = 'gull-flocks';
  return { mesh, birds, material };
}

function updateGullFlocks(flocks, time, dt, playerPos, playerVel) {
  if (flocks.material.userData.shader) flocks.material.userData.shader.uniforms.flapTime.value = time;
  const count = flocks.mesh.count;
  const damp = dt > 0 ? Math.exp(-dt * 1.45) : 1;
  const returnPull = dt > 0 ? Math.exp(-dt * 0.65) : 1;
  for (let i = 0; i < count; i++) {
    const b = flocks.birds[i];
    const a = b.phase + time * b.speed;
    const baseX = b.cx + Math.cos(a) * b.radius;
    const baseY = b.cy + Math.sin(a * 2) * 4.5;
    const baseZ = b.cz + Math.sin(a) * b.radius;
    if (dt > 0) {
      SCRATCH_P.set(baseX + b.ox, baseY + b.oy, baseZ + b.oz);
      const dist = distanceToFlightPath(SCRATCH_P, playerPos, playerVel);
      if (dist < 165 && playerPos) {
        const dx = SCRATCH_P.x - playerPos.x;
        const dy = SCRATCH_P.y - playerPos.y;
        const dz = SCRATCH_P.z - playerPos.z;
        const len = Math.max(1, Math.hypot(dx, dy, dz));
        const push = (1 - dist / 165) * 46;
        b.vx += (dx / len) * push * dt;
        b.vy += (Math.max(0.35, dy / len) * push + 10) * dt;
        b.vz += (dz / len) * push * dt;
        b.panic = Math.min(1, b.panic + dt * 3);
      } else {
        b.panic = Math.max(0, b.panic - dt * 0.8);
      }
      b.vx *= damp; b.vy *= damp; b.vz *= damp;
      b.ox = (b.ox + b.vx * dt) * returnPull;
      b.oy = (b.oy + b.vy * dt) * returnPull;
      b.oz = (b.oz + b.vz * dt) * returnPull;
    }
    SCRATCH_P.set(baseX + b.ox, Math.max(6, baseY + b.oy), baseZ + b.oz);
    const close = distanceToFlightPath(SCRATCH_P, playerPos, playerVel);
    const scale = 2.15 * smoothstep(14, 38, close);
    const yaw = b.panic > 0.25 && Math.hypot(b.vx, b.vz) > 1 ? Math.atan2(-b.vx, -b.vz) : Math.PI - a;
    SCRATCH_E.set(b.panic * 0.28, yaw, 0.35 + b.panic * 0.4, 'YXZ');
    SCRATCH_Q.setFromEuler(SCRATCH_E);
    SCRATCH_S.setScalar(scale);
    flocks.mesh.setMatrixAt(i, SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S));
  }
  flocks.mesh.instanceMatrix.needsUpdate = true;
}

// 2. Sailboats (3 InstancedMeshes: hulls, sails, wakes) + Inter-Island Ferry with foaming wake.
function buildInstancedFleet(seed, wakeMaterial) {
  const rng = createSeededRandom(seed * 23 + 9);
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-1.4, 0); hullShape.lineTo(1.4, 0); hullShape.lineTo(1.0, -1.1); hullShape.lineTo(-1.0, -1.1); hullShape.closePath();
  const hullGeom = new THREE.ExtrudeGeometry(hullShape, { depth: 9, bevelEnabled: false }).translate(0, 0.9, -4.5);
  const mastGeom = new THREE.CylinderGeometry(0.08, 0.1, 12, 4).translate(0, 6.8, 0);
  const boatBodyGeom = mergeColouredParts([{ geometry: hullGeom, colour: 0xffffff }, { geometry: mastGeom, colour: 0xdddddd }]);
  hullGeom.dispose(); mastGeom.dispose();

  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0); sailShape.lineTo(0, 10.5); sailShape.lineTo(4.6, 0); sailShape.closePath();
  const sailGeom = new THREE.ShapeGeometry(sailShape).rotateY(Math.PI / 2 + 0.3).translate(0, 1.6, 0.4);
  const wakeGeom = new THREE.PlaneGeometry(9, 34).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.32, 21);

  const anchors = [
    [680, -70], [540, -250], [720, 260], [1180, 60], [HARBOUR.x + 350, HARBOUR.z + 150],
    [HARBOUR.x + 420, HARBOUR.z - 260], [-60, 1350], [2300, 300], [1900, -1100], [-1400, -100],
    [2400, 2200], [-200, 2300], [3300, 400], [150, 720], [1550, -450], [-920, 420],
  ];
  const sailboats = [];
  const palette = [0xffffff, 0x2a4d6e, 0xd2583c, 0x3b7a80, 0xe8d5b5];
  for (const [ax, az] of anchors) {
    const x = ax + rng.range(-70, 70), z = az + rng.range(-70, 70);
    if (terrainHeightAt(x, z) > -3) continue;
    sailboats.push({
      cx: x, cz: z, radius: rng.range(55, 135),
      speed: rng.range(0.022, 0.048) * (rng.chance(0.5) ? 1 : -1),
      phase: rng.range(0, 6.28),
      colour: rng.pick(palette),
    });
  }
  const hullMesh = new THREE.InstancedMesh(boatBodyGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, flatShading: true }), sailboats.length);
  const sailMesh = new THREE.InstancedMesh(sailGeom, new THREE.MeshStandardMaterial({ color: 0xfffaf0, side: THREE.DoubleSide, roughness: 0.9 }), sailboats.length);
  const wakeMesh = new THREE.InstancedMesh(wakeGeom, wakeMaterial, sailboats.length);
  hullMesh.castShadow = sailMesh.castShadow = true;
  hullMesh.frustumCulled = sailMesh.frustumCulled = wakeMesh.frustumCulled = false;
  wakeMesh.renderOrder = 4;
  sailboats.forEach((b, i) => hullMesh.setColorAt(i, SCRATCH_C.setHex(b.colour)));
  hullMesh.instanceColor.needsUpdate = true;

  // Inter-island Ferry cruising the deep-water channel between Port Coral, the bridge and Beacon Point.
  const ferryGeom = mergeColouredParts([
    { geometry: new THREE.BoxGeometry(9.5, 3.2, 32).translate(0, 1.4, 0), colour: 0x224c66 },
    { geometry: new THREE.BoxGeometry(9.9, 0.7, 32.4).translate(0, 3.1, 0), colour: 0xd8553a },
    { geometry: new THREE.BoxGeometry(8.2, 3.6, 22).translate(0, 5.1, 1.5), colour: 0xf7f2e8 },
    { geometry: new THREE.BoxGeometry(6.8, 2.5, 11).translate(0, 8.0, -3.5), colour: 0xf4eee2 },
    { geometry: new THREE.CylinderGeometry(0.9, 1.1, 4.2, 8).translate(0, 10.6, 4.5), colour: 0xd8553a },
    { geometry: new THREE.CylinderGeometry(0.95, 0.95, 0.9, 8).translate(0, 12.2, 4.5), colour: 0x1d2b36 },
  ]);
  const ferryMesh = new THREE.InstancedMesh(ferryGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, flatShading: true }), 1);
  ferryMesh.castShadow = true;
  ferryMesh.frustumCulled = false;
  const ferryWinMat = new THREE.MeshStandardMaterial({ color: 0x2a4555, emissive: 0xffc670, emissiveIntensity: 0.4, roughness: 0.25 });
  const ferryWinGeom = new THREE.BoxGeometry(8.45, 1.3, 18.5).translate(0, 5.4, 1.5);
  const ferryWinMesh = new THREE.InstancedMesh(ferryWinGeom, ferryWinMat, 1);
  ferryWinMesh.frustumCulled = false;
  const ferryWakeGeom = new THREE.PlaneGeometry(24, 95).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.36, 63);
  const ferryWakeMesh = new THREE.InstancedMesh(ferryWakeGeom, wakeMaterial, 1);
  ferryWakeMesh.frustumCulled = false;
  ferryWakeMesh.renderOrder = 4;

  const ferryCurve = new THREE.CatmullRomCurve3([
    [-360, 1340], [-190, 1220], [-45, 960], [110, 440], [220, -155], [760, -290],
    [2100, -480], [2250, -180], [1500, 180], [650, 220], [120, 760], [-140, 1280],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z)), true);

  const group = new THREE.Group();
  group.name = 'living-fleet';
  group.add(hullMesh, sailMesh, wakeMesh, ferryMesh, ferryWinMesh, ferryWakeMesh);
  return { group, sailboats, hullMesh, sailMesh, wakeMesh, ferry: { mesh: ferryMesh, winMesh: ferryWinMesh, winMat: ferryWinMat, wakeMesh: ferryWakeMesh, curve: ferryCurve, speed: 12.5, phase: 0.178 } };
}

function updateInstancedFleet(fleet, time, beacons, windowGlow) {
  const n = fleet.hullMesh.count;
  for (let i = 0; i < n; i++) {
    const b = fleet.sailboats[i];
    const a = b.phase + time * b.speed;
    SCRATCH_P.set(b.cx + Math.cos(a) * b.radius, Math.sin(time * 1.3 + b.phase) * 0.22, b.cz + Math.sin(a) * b.radius);
    SCRATCH_E.set(Math.sin(time * 0.9 + b.phase) * 0.04, -a + (b.speed > 0 ? Math.PI : 0), 0.11 * Math.sign(b.speed), 'YXZ');
    SCRATCH_Q.setFromEuler(SCRATCH_E);
    SCRATCH_S.set(1, 1, 1);
    SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S);
    fleet.hullMesh.setMatrixAt(i, SCRATCH_M);
    fleet.sailMesh.setMatrixAt(i, SCRATCH_M);
    fleet.wakeMesh.setMatrixAt(i, SCRATCH_M);
  }
  fleet.hullMesh.instanceMatrix.needsUpdate = true;
  fleet.sailMesh.instanceMatrix.needsUpdate = true;
  fleet.wakeMesh.instanceMatrix.needsUpdate = true;

  // Ferry along its channel loop with bow pointing along tangent (-Z).
  const f = fleet.ferry;
  const u = (f.phase + (time * f.speed) / f.curve.getLength()) % 1;
  const pos = f.curve.getPointAt(u, FERRY_POS);
  const tan = f.curve.getTangentAt(u, FERRY_TAN);
  const yaw = Math.atan2(-tan.x, -tan.z);
  SCRATCH_P.set(pos.x, Math.sin(time * 0.9) * 0.18, pos.z);
  SCRATCH_E.set(Math.sin(time * 0.7) * 0.015, yaw, Math.cos(time * 0.8) * 0.02, 'YXZ');
  SCRATCH_Q.setFromEuler(SCRATCH_E);
  SCRATCH_S.set(1, 1, 1);
  SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S);
  f.mesh.setMatrixAt(0, SCRATCH_M);
  f.winMesh.setMatrixAt(0, SCRATCH_M);
  f.wakeMesh.setMatrixAt(0, SCRATCH_M);
  f.mesh.instanceMatrix.needsUpdate = true;
  f.winMesh.instanceMatrix.needsUpdate = true;
  f.wakeMesh.instanceMatrix.needsUpdate = true;
  f.winMat.emissiveIntensity = 0.25 + windowGlow * 1.45;
  // Ferry navigation beacons: port red, starboard green, masthead white.
  const rightX = -tan.z, rightZ = tan.x;
  pushBeacon(beacons, pos.x - rightX * 4.8, 7.6, pos.z - rightZ * 4.8, 0xff2a20, 2.2, -1);
  pushBeacon(beacons, pos.x + rightX * 4.8, 7.6, pos.z + rightZ * 4.8, 0x28ff6a, 2.2, -1);
  pushBeacon(beacons, pos.x, 13.4, pos.z, 0xfff5dc, 3.0, -1);
}

// 3. Two AI Kittiwake floatplanes on harbour/runway & volcano circuits (one InstancedMesh + prop discs + strobes).
const AI_FLOATPLANE_CIRCUITS = [
  { cx: 520, cz: 1080, rx: 980, rz: 1060, altitude: 215, speed: 50, phase: 4.55, direction: 1 },
  { cx: 450, cz: -1050, rx: 1050, rz: 900, altitude: 260, speed: 54, phase: 3.53, direction: -1 },
];

function buildAiFloatplanes() {
  const airframeGeom = mergeColouredParts([
    { geometry: new THREE.BoxGeometry(1.5, 1.5, 5.4).translate(0, 0.1, -1.3), colour: 0xf7f1e3 },
    { geometry: new THREE.CylinderGeometry(0.28, 0.72, 5.6, 6).rotateX(Math.PI / 2).translate(0, 0.2, 3.1), colour: 0xf7f1e3 },
    { geometry: new THREE.BoxGeometry(1.35, 0.65, 2.1).translate(0, 0.75, -1.6), colour: 0x25485c },
    { geometry: new THREE.BoxGeometry(14.0, 0.24, 1.85).translate(0, 1.05, -1.2), colour: 0xf7f1e3 },
    { geometry: new THREE.BoxGeometry(1.4, 0.26, 1.88).translate(-6.3, 1.05, -1.2), colour: 0xd8553a },
    { geometry: new THREE.BoxGeometry(1.4, 0.26, 1.88).translate(6.3, 1.05, -1.2), colour: 0xd8553a },
    { geometry: new THREE.BoxGeometry(4.6, 0.16, 1.15).translate(0, 0.55, 5.1), colour: 0xf7f1e3 },
    { geometry: new THREE.BoxGeometry(0.18, 2.0, 1.6).translate(0, 1.45, 5.1), colour: 0xd8553a },
    { geometry: new THREE.BoxGeometry(0.68, 0.65, 6.2).translate(-1.4, -1.45, -0.5), colour: 0xf2ece0 },
    { geometry: new THREE.BoxGeometry(0.68, 0.65, 6.2).translate(1.4, -1.45, -0.5), colour: 0xf2ece0 },
    { geometry: new THREE.ConeGeometry(0.32, 0.85, 8).rotateX(-Math.PI / 2).translate(0, 0.05, -4.4), colour: 0xd8553a },
  ]);
  const mesh = new THREE.InstancedMesh(airframeGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, flatShading: true }), AI_FLOATPLANE_CIRCUITS.length);
  mesh.frustumCulled = false;
  mesh.name = 'ai-floatplanes';

  const discGeom = new THREE.CircleGeometry(1.35, 18).translate(0, 0.05, -4.35);
  const propMesh = new THREE.InstancedMesh(discGeom, new THREE.MeshBasicMaterial({ color: 0xffe4b8, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }), AI_FLOATPLANE_CIRCUITS.length);
  propMesh.frustumCulled = false;
  propMesh.renderOrder = 3;

  const group = new THREE.Group();
  group.add(mesh, propMesh);
  return { group, mesh, propMesh, circuits: AI_FLOATPLANE_CIRCUITS };
}

function updateAiFloatplanes(ai, time, playerPos, playerVel, beacons) {
  const n = ai.mesh.count;
  for (let i = 0; i < n; i++) {
    const c = ai.circuits[i];
    const meanR = (c.rx + c.rz) / 2;
    const angle = c.phase + c.direction * (time * c.speed) / meanR;
    const x = c.cx + Math.cos(angle) * c.rx;
    const y = c.altitude + Math.sin(time * 0.28 + c.phase) * 14;
    const z = c.cz + Math.sin(angle) * c.rz;
    const dx = -Math.sin(angle) * c.rx * c.direction;
    const dz = Math.cos(angle) * c.rz * c.direction;
    const heading = Math.atan2(dx, -dz);
    SCRATCH_P.set(x, y, z);
    const dist = distanceToFlightPath(SCRATCH_P, playerPos, playerVel);
    const safeScale = smoothstep(55, 150, dist);
    SCRATCH_E.set(0.03, -heading, -c.direction * 0.3, 'YXZ');
    SCRATCH_Q.setFromEuler(SCRATCH_E);
    SCRATCH_S.setScalar(safeScale);
    SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S);
    ai.mesh.setMatrixAt(i, SCRATCH_M);
    ai.propMesh.setMatrixAt(i, SCRATCH_M);

    if (safeScale > 0.35) {
      const addLight = (lx, ly, lz, hex, size, phase) => {
        SCRATCH_V.set(lx, ly, lz).multiplyScalar(safeScale).applyQuaternion(SCRATCH_Q).add(SCRATCH_P);
        pushBeacon(beacons, SCRATCH_V.x, SCRATCH_V.y, SCRATCH_V.z, hex, size * safeScale, phase);
      };
      addLight(-7.0, 1.0, -1.2, 0xff2a20, 2.2, -1);
      addLight(7.0, 1.0, -1.2, 0x28ff6a, 2.2, -1);
      addLight(-7.0, 1.0, -0.7, 0xffffff, 3.0, i * 0.4);
      addLight(7.0, 1.0, -0.7, 0xffffff, 3.0, i * 0.4 + 0.06);
      addLight(0, 2.45, 5.1, 0xff3020, 2.8, i * 0.4 + 0.5);
    }
  }
  ai.mesh.instanceMatrix.needsUpdate = true;
  ai.propMesh.instanceMatrix.needsUpdate = true;
}

// 4. Distant high-altitude twin-jet airliner with sunlit fading twin contrails.
function buildHighAirliner() {
  const jetGeom = mergeColouredParts([
    { geometry: new THREE.CylinderGeometry(1.7, 1.7, 34, 8).rotateX(Math.PI / 2), colour: 0xf7f5f0 },
    { geometry: new THREE.ConeGeometry(1.7, 5, 8).rotateX(-Math.PI / 2).translate(0, 0, -19.5), colour: 0xf7f5f0 },
    { geometry: new THREE.BoxGeometry(36, 0.7, 5.2).translate(0, -0.2, -1), colour: 0xe8e4dc },
    { geometry: new THREE.BoxGeometry(13, 0.5, 3.2).translate(0, 0.6, 15.5), colour: 0xe8e4dc },
    { geometry: new THREE.BoxGeometry(0.7, 7.8, 5.4).translate(0, 4.2, 14.5), colour: 0xd8553a },
    { geometry: new THREE.CylinderGeometry(0.95, 0.85, 4.4, 7).rotateX(Math.PI / 2).translate(-7.2, -1.4, -2.5), colour: 0xd9d5cd },
    { geometry: new THREE.CylinderGeometry(0.95, 0.85, 4.4, 7).rotateX(Math.PI / 2).translate(7.2, -1.4, -2.5), colour: 0xd9d5cd },
  ]);
  const mesh = new THREE.InstancedMesh(jetGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, flatShading: true }), 1);
  mesh.frustumCulled = false;
  mesh.name = 'high-airliner';

  const segments = 28;
  const positions = new Float32Array(segments * 2 * 2 * 3);
  const colours = new Float32Array(segments * 2 * 2 * 4);
  const indices = [];
  for (let side = 0; side < 2; side++) {
    const base = side * segments * 2;
    for (let i = 0; i < segments - 1; i++) {
      const a = base + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const trailGeom = new THREE.BufferGeometry();
  trailGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeom.setAttribute('color', new THREE.BufferAttribute(colours, 4).setUsage(THREE.DynamicDrawUsage));
  trailGeom.setIndex(indices);
  const contrail = new THREE.Mesh(trailGeom, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  contrail.frustumCulled = false;
  contrail.renderOrder = 6;

  const group = new THREE.Group();
  group.add(mesh, contrail);
  return {
    group, mesh, contrail, segments,
    origin: new THREE.Vector3(-4200, 1450, -4100),
    dir: new THREE.Vector3(0.95, 0, 0.31).normalize(),
    legLength: 10630, speed: 95, phaseOffset: 600,
  };
}

function updateHighAirliner(liner, time, wind, sunColour, storm, beacons) {
  const along = (liner.phaseOffset + time * liner.speed) % liner.legLength;
  const px = liner.origin.x + liner.dir.x * along;
  const py = liner.origin.y;
  const pz = liner.origin.z + liner.dir.z * along;
  const yaw = Math.atan2(-liner.dir.x, -liner.dir.z);
  SCRATCH_P.set(px, py, pz);
  SCRATCH_E.set(0, yaw, 0, 'YXZ');
  SCRATCH_Q.setFromEuler(SCRATCH_E);
  SCRATCH_S.set(1, 1, 1);
  liner.mesh.setMatrixAt(0, SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S));
  liner.mesh.instanceMatrix.needsUpdate = true;

  // Sunlit contrail ribbons extending behind both engines and drifting gently with high-altitude wind.
  const rightX = -liner.dir.z, rightZ = liner.dir.x;
  const pos = liner.contrail.geometry.getAttribute('position');
  const col = liner.contrail.geometry.getAttribute('color');
  SCRATCH_C.setHex(sunColour ?? 0xffd5aa).lerp(WHITE_COLOUR, 0.58);
  const maxAlpha = 0.56 * (1 - storm * 0.8);
  const trailLen = Math.min(3600, along);
  for (let s = 0; s < 2; s++) {
    const engineOff = (s === 0 ? -1 : 1) * 7.2;
    const base = s * liner.segments * 2;
    for (let i = 0; i < liner.segments; i++) {
      const f = i / (liner.segments - 1);
      const back = 18 + f * trailLen;
      const age = back / liner.speed;
      const cx = px - liner.dir.x * back + rightX * engineOff + wind.x * age * 0.45;
      const cy = py - 1.2 + Math.sin(f * 5 + time * 0.2) * f * 8;
      const cz = pz - liner.dir.z * back + rightZ * engineOff + wind.z * age * 0.45;
      const halfW = 2.8 + f * 30;
      const alpha = maxAlpha * Math.sin(Math.min(1, f * 10) * Math.PI * 0.5) * Math.pow(1 - f, 1.4);
      const idx = base + i * 2;
      pos.setXYZ(idx, cx - rightX * halfW, cy, cz - rightZ * halfW);
      pos.setXYZ(idx + 1, cx + rightX * halfW, cy, cz + rightZ * halfW);
      col.setXYZW(idx, SCRATCH_C.r, SCRATCH_C.g, SCRATCH_C.b, alpha);
      col.setXYZW(idx + 1, SCRATCH_C.r, SCRATCH_C.g, SCRATCH_C.b, alpha);
    }
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  pushBeacon(beacons, px, py - 2.2, pz, 0xff3020, 4.5, 0.25);
}

// 5. Harbour & airfield service vehicles on pier/waterfront/apron loops with blinking amber beacons.
function buildHarbourVehicles(town) {
  const truckGeom = mergeColouredParts([
    { geometry: new THREE.BoxGeometry(2.3, 1.3, 3.6).translate(0, 1.15, 1.1), colour: 0xf4eee0 },
    { geometry: new THREE.BoxGeometry(2.2, 1.8, 2.0).translate(0, 1.4, -1.7), colour: 0xffffff },
    { geometry: new THREE.BoxGeometry(2.24, 0.65, 1.1).translate(0, 1.75, -2.05), colour: 0x1e3848 },
    { geometry: new THREE.BoxGeometry(0.45, 0.28, 0.45).translate(0, 2.42, -1.6), colour: 0xffa820 },
    { geometry: new THREE.BoxGeometry(2.45, 0.72, 0.72).translate(0, 0.36, -1.7), colour: 0x1a1c20 },
    { geometry: new THREE.BoxGeometry(2.45, 0.72, 0.72).translate(0, 0.36, 1.5), colour: 0x1a1c20 },
  ]);
  const shore = town.pierShore;
  const pz = HARBOUR.z;
  const apronY = RUNWAY.elevation + 0.08;
  const routes = [
    // Port Coral pier & waterfront trucks (keep clear of cargo splash zone)
    { points: [[shore - 26, pz], [shore + 115, pz], [shore + 115, pz + 2.2], [shore - 26, pz + 2.2]], speed: 4.8, phase: 0.15, onPier: true, colour: 0xf0b238 },
    { points: [[shore - 120, pz + 16], [shore - 36, pz + 12], [shore - 36, pz + 32], [shore - 120, pz + 28]], speed: 5.4, phase: 0.55, onPier: false, colour: 0x3f8892 },
    // Gull Key airfield apron service trucks (closed loops on the concrete apron, clear of runway)
    { points: [[1102, 1455], [1205, 1455], [1205, 1785], [1102, 1785]], speed: 7.2, phase: 0.08, y: apronY, colour: 0xf0b238 },
    { points: [[1102, 1455], [1205, 1455], [1205, 1785], [1102, 1785]], speed: 6.5, phase: 0.58, y: apronY, colour: 0xd8553a },
    { points: [[1128, 1495], [1188, 1495], [1188, 1745], [1128, 1745]], speed: 5.8, phase: 0.32, y: apronY, colour: 0xf5f0e2 },
    { points: [[1128, 1495], [1188, 1495], [1188, 1745], [1128, 1745]], speed: 6.1, phase: 0.81, y: apronY, colour: 0x4b8792 },
  ].map((r) => {
    const segs = [];
    let total = 0;
    for (let i = 0; i < r.points.length; i++) {
      const a = r.points[i], b = r.points[(i + 1) % r.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], len, start: total });
      total += len;
    }
    return { ...r, segs, total };
  });

  const mesh = new THREE.InstancedMesh(truckGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, flatShading: true }), routes.length);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'harbour-vehicles';
  routes.forEach((r, i) => mesh.setColorAt(i, SCRATCH_C.setHex(r.colour)));
  mesh.instanceColor.needsUpdate = true;
  return { mesh, routes };
}

function sampleLoopRoute(route, dist) {
  const d = ((dist % route.total) + route.total) % route.total;
  for (const s of route.segs) {
    if (d <= s.start + s.len || s === route.segs[route.segs.length - 1]) {
      const t = s.len > 0 ? (d - s.start) / s.len : 0;
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      return { x: s.ax + dx * t, z: s.az + dz * t, yaw: Math.atan2(-dx, -dz) };
    }
  }
  return { x: 0, z: 0, yaw: 0 };
}

function updateHarbourVehicles(vehicles, time, playerPos, playerVel, beacons, windowGlow) {
  const n = vehicles.mesh.count;
  for (let i = 0; i < n; i++) {
    const r = vehicles.routes[i];
    const spot = sampleLoopRoute(r, r.phase * r.total + time * r.speed);
    const y = r.y !== undefined ? r.y : (r.onPier ? Math.max(2.3, terrainHeightAt(spot.x, spot.z)) : terrainHeightAt(spot.x, spot.z));
    SCRATCH_P.set(spot.x, y, spot.z);
    const safeScale = smoothstep(20, 60, distanceToFlightPath(SCRATCH_P, playerPos, playerVel));
    SCRATCH_E.set(0, spot.yaw, 0, 'YXZ');
    SCRATCH_Q.setFromEuler(SCRATCH_E);
    SCRATCH_S.setScalar(safeScale);
    vehicles.mesh.setMatrixAt(i, SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S));
    if (safeScale > 0.35) {
      // Flashing amber roof beacon (phase >= 10 triggers smooth rotating pulse in shader).
      SCRATCH_V.set(0, 2.65, -1.6).multiplyScalar(safeScale).applyQuaternion(SCRATCH_Q).add(SCRATCH_P);
      pushBeacon(beacons, SCRATCH_V.x, SCRATCH_V.y, SCRATCH_V.z, 0xffaa22, 4.4 * safeScale, 10 + i * 1.3);
      if (windowGlow > 0.35) {
        SCRATCH_V.set(0, 1.0, -2.85).multiplyScalar(safeScale).applyQuaternion(SCRATCH_Q).add(SCRATCH_P);
        pushBeacon(beacons, SCRATCH_V.x, SCRATCH_V.y, SCRATCH_V.z, 0xfff0c8, 1.8 * windowGlow * safeScale, -1);
      }
    }
  }
  vehicles.mesh.instanceMatrix.needsUpdate = true;
}

// 6. Tiny people strolling along Port Coral pier.
function buildPierPeople(town, seed) {
  const rng = createSeededRandom(seed * 41 + 5);
  const personGeom = mergeColouredParts([
    { geometry: new THREE.CylinderGeometry(0.18, 0.2, 0.72, 5).translate(0, 0.36, 0), colour: 0x26384a },
    { geometry: new THREE.CylinderGeometry(0.24, 0.2, 0.72, 6).translate(0, 1.06, 0), colour: 0xffffff },
    { geometry: new THREE.SphereGeometry(0.21, 6, 5).translate(0, 1.62, 0), colour: 0xe6b996 },
  ]);
  const shore = town.pierShore;
  const pz = HARBOUR.z;
  const shirts = [0xd8553a, 0x3b8ea5, 0xf2c14e, 0xf7f4ea, 0x5aa469, 0xe88d67, 0x3d5a80];
  const people = [];
  for (let i = 0; i < 22; i++) {
    const startX = shore - 18 + rng.range(0, 152);
    const span = rng.chance(0.35) ? 0 : rng.range(8, 28);
    people.push({
      x: startX, z: pz + rng.range(-3.1, 3.1),
      span, speed: rng.range(0.5, 1.15), phase: rng.range(0, 6.28),
      colour: rng.pick(shirts),
    });
  }
  const mesh = new THREE.InstancedMesh(personGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }), people.length);
  mesh.frustumCulled = false;
  mesh.name = 'pier-people';
  people.forEach((p, i) => mesh.setColorAt(i, SCRATCH_C.setHex(p.colour)));
  mesh.instanceColor.needsUpdate = true;
  return { mesh, people };
}

function updatePierPeople(crowd, time) {
  const n = crowd.mesh.count;
  for (let i = 0; i < n; i++) {
    const p = crowd.people[i];
    const wave = Math.sin(time * (p.speed / Math.max(4, p.span)) + p.phase);
    const dir = Math.cos(time * (p.speed / Math.max(4, p.span)) + p.phase);
    const x = p.x + wave * p.span * 0.5;
    const bob = p.span > 0 ? Math.abs(Math.sin(time * p.speed * 5 + p.phase)) * 0.08 : 0;
    SCRATCH_P.set(x, 2.3 + bob, p.z);
    SCRATCH_E.set(0, p.span > 0 ? (dir >= 0 ? -Math.PI / 2 : Math.PI / 2) : p.phase, 0, 'YXZ');
    SCRATCH_Q.setFromEuler(SCRATCH_E);
    SCRATCH_S.set(1, 1, 1);
    crowd.mesh.setMatrixAt(i, SCRATCH_M.compose(SCRATCH_P, SCRATCH_Q, SCRATCH_S));
  }
  crowd.mesh.instanceMatrix.needsUpdate = true;
}

export function createLivingWorld(seed, town) {
  const group = new THREE.Group();
  group.name = 'living-world';
  const wakeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff, alphaMap: paintWakeAlphaTexture(), transparent: true, opacity: 0.56, depthWrite: false,
  });
  const gulls = buildGullFlocks(seed);
  const fleet = buildInstancedFleet(seed, wakeMaterial);
  const aiPlanes = buildAiFloatplanes();
  const airliner = buildHighAirliner();
  const vehicles = buildHarbourVehicles(town);
  const people = buildPierPeople(town, seed);
  const beacons = buildAmbientBeaconCloud(48);
  group.add(gulls.mesh, fleet.group, aiPlanes.group, airliner.group, vehicles.mesh, people.mesh, beacons.points);
  const life = { group, gulls, fleet, aiPlanes, airliner, vehicles, people, beacons, density: 1 };
  setLivingWorldDensity(life, 1);
  return life;
}

// Scales active instanced counts with the graphics quality preset while keeping >= 1 of every kind.
export function setLivingWorldDensity(life, density) {
  life.density = clamp(density, 0.1, 1);
  const pick = (total) => Math.max(1, Math.round(total * life.density));
  life.gulls.mesh.count = pick(life.gulls.birds.length);
  const boats = pick(life.fleet.sailboats.length);
  life.fleet.hullMesh.count = boats;
  life.fleet.sailMesh.count = boats;
  life.fleet.wakeMesh.count = boats;
  const planes = pick(life.aiPlanes.circuits.length);
  life.aiPlanes.mesh.count = planes;
  life.aiPlanes.propMesh.count = planes;
  life.vehicles.mesh.count = pick(life.vehicles.routes.length);
  life.people.mesh.count = pick(life.people.people.length);
}

export function updateLivingWorld(life, { time, dt, wind, playerPosition, playerVelocity, windowGlow = 0.3, sunColour = 0xffc58a, storm = 0, pixelScale = 600 }) {
  resetBeaconCursor(life.beacons);
  updateGullFlocks(life.gulls, time, dt, playerPosition, playerVelocity);
  updateInstancedFleet(life.fleet, time, life.beacons, windowGlow);
  updateAiFloatplanes(life.aiPlanes, time, playerPosition, playerVelocity, life.beacons);
  updateHighAirliner(life.airliner, time, wind, sunColour, storm, life.beacons);
  updateHarbourVehicles(life.vehicles, time, playerPosition, playerVelocity, life.beacons, windowGlow);
  updatePierPeople(life.people, time);
  commitBeaconCloud(life.beacons, time, pixelScale);
}
