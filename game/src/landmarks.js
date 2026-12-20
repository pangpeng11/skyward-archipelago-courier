// Hand-built landmarks that make the archipelago readable from the air: the Gull Key airfield,
// Beacon Point lighthouse, the Windrow turbines, the coral suspension bridge and Mount Ember's crater.
import { RUNWAY, LIGHTHOUSE, BRIDGE, ISLANDS } from './config.js';
import { terrainHeightAt } from './terrain-islands.js';
import { createSeededRandom } from './rng.js';
import { createGlowLights, setGlowLightColour, paintSoftGlowTexture, createGlowSprite } from './glow-lights.js';

function paintedMaterial(colour, extra = {}) {
  return new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8, metalness: 0.05, flatShading: true, ...extra });
}

function placeShadowed(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function paintRunwayMarkings() {
  const W = 256, H = 4096;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const mx = (m) => m * W / RUNWAY.width, my = (m) => m * H / RUNWAY.length;
  ctx.fillStyle = '#3b3d41';
  ctx.fillRect(0, 0, W, H);
  const rng = createSeededRandom(36);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(${rng.chance(0.5) ? '255,255,255' : '0,0,0'},${rng.range(0.03, 0.08)})`;
    ctx.fillRect(rng.range(0, W), rng.range(0, H), rng.range(1, 6), rng.range(1, 10));
  }
  for (const end of [0, 1]) { // rubber deposits in both touchdown zones
    for (let i = 0; i < 70; i++) {
      const y = end === 0 ? H - my(rng.range(150, 520)) : my(rng.range(150, 520));
      ctx.fillStyle = `rgba(15,15,15,${rng.range(0.05, 0.15)})`;
      ctx.fillRect(W / 2 + rng.range(-mx(9), mx(6)), y, rng.range(3, 9), rng.range(30, 120));
    }
  }
  ctx.fillStyle = '#f2f0e8';
  ctx.fillRect(mx(1.2), 0, mx(0.9), H);
  ctx.fillRect(W - mx(2.1), 0, mx(0.9), H);
  for (let y = my(90); y < H - my(90); y += my(50)) ctx.fillRect(W / 2 - mx(0.45), y, mx(0.9), my(30));
  const drawEnd = (designator, flip) => {
    ctx.save();
    if (flip) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    for (let k = 0; k < 6; k++) {   // threshold piano keys
      const offset = mx(3.2 + k * 3.3);
      ctx.fillRect(offset, H - my(36), mx(1.8), my(30));
      ctx.fillRect(W - offset - mx(1.8), H - my(36), mx(1.8), my(30));
    }
    ctx.save();
    ctx.translate(W / 2, H - my(72));
    ctx.scale(1, my(1) / mx(1));
    ctx.font = `bold ${mx(16)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(designator, 0, 0);
    ctx.restore();
    for (const d of [150, 450, 600]) {
      ctx.fillRect(mx(7), H - my(d), mx(2.4), my(22));
      ctx.fillRect(W - mx(9.4), H - my(d), mx(2.4), my(22));
    }
    ctx.fillRect(mx(8), H - my(330), mx(5), my(45));
    ctx.fillRect(W - mx(13), H - my(330), mx(5), my(45));
    ctx.restore();
  };
  drawEnd('36', false);
  drawEnd('18', true);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function buildRunwayLights() {
  const lights = [];
  const y = RUNWAY.elevation + 0.7;
  const south = RUNWAY.z + RUNWAY.length / 2, north = RUNWAY.z - RUNWAY.length / 2;
  for (let z = north; z <= south + 0.1; z += 35) {
    for (const side of [-1, 1]) lights.push({ x: RUNWAY.x + side * (RUNWAY.width / 2 + 1.5), y, z, colour: z < north + 600 ? 0xffc46a : 0xfff0c0, size: 2.8 });
    lights.push({ x: RUNWAY.x, y: RUNWAY.elevation + 0.25, z, colour: 0xe8f4ff, size: 1.6 });
  }
  for (let z = south - 30; z > south - 330; z -= 30) {   // touchdown-zone barrettes
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) lights.push({ x: RUNWAY.x + side * (4 + k * 1.6), y: RUNWAY.elevation + 0.25, z, colour: 0xf4f8ff, size: 1.4 });
  }
  for (let x = -RUNWAY.width / 2; x <= RUNWAY.width / 2 + 0.1; x += 4) {
    lights.push({ x: RUNWAY.x + x, y, z: south + 2, colour: 0x4dff88, size: 3 });
    lights.push({ x: RUNWAY.x + x, y, z: north - 2, colour: 0xff3d2e, size: 3 });
  }
  for (let i = 1; i <= 10; i++) {           // approach light bars with a sequenced "rabbit"
    const z = south + i * 30;
    for (let k = -2; k <= 2; k++) lights.push({ x: RUNWAY.x + k * 3.2, y: RUNWAY.elevation + 1.5, z, colour: 0xffe6b0, size: 2.6 });
    lights.push({ x: RUNWAY.x, y: RUNWAY.elevation + 2.2, z, colour: 0xffffff, size: 7, blinkPhase: i * 0.075 });
  }
  return createGlowLights(lights, { minPixels: 2.2 });
}

function buildPapiLights() {
  const thresholdZ = RUNWAY.z + RUNWAY.length / 2;
  const z = thresholdZ - 300;
  const units = [0, 1, 2, 3].map((k) => ({ x: RUNWAY.x - RUNWAY.width / 2 - 14 - k * 9, y: RUNWAY.elevation + 1.2, z, colour: 0xff3020, size: 13 }));
  const angles = [3.5, 3.17, 2.83, 2.5]; // nearest the runway first
  const points = createGlowLights(units, { minPixels: 7 });
  const housings = new THREE.Group();
  for (const u of units) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 1.4), paintedMaterial(0x2a2c30));
    box.position.set(u.x, RUNWAY.elevation + 0.6, u.z + 0.8);
    housings.add(box);
  }
  return {
    points, housings, units, angles,
    updateForAircraft(position) {
      const along = position.z - z;
      const angle = THREE.MathUtils.radToDeg(Math.atan2(position.y - RUNWAY.elevation, Math.max(along, 1)));
      units.forEach((_, i) => setGlowLightColour(points, i, angle > angles[i] ? 0xfff6ea : 0xff2a1a));
      return angle;
    },
  };
}

function buildWindsock(x, z) {
  const group = new THREE.Group();
  const base = terrainHeightAt(x, z);
  group.position.set(x, base, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), paintedMaterial(0xdddddd));
  pole.position.y = 3.5;
  group.add(pole);
  const sockGeometry = new THREE.CylinderGeometry(0.22, 0.55, 4, 10, 5, true);
  sockGeometry.rotateX(Math.PI / 2);
  sockGeometry.translate(0, 0, 2);
  const colours = [];
  const pos = sockGeometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const band = Math.floor(pos.getZ(i) / 0.81) % 2;
    colours.push(...(band === 0 ? [1, 0.35, 0.08] : [0.95, 0.95, 0.95]));
  }
  sockGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const sock = new THREE.Mesh(sockGeometry, paintedMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  const pivot = new THREE.Group();
  pivot.position.y = 6.8;
  pivot.add(sock);
  group.add(pivot);
  return {
    group,
    pointDownwind(windVector) {
      const speed = Math.hypot(windVector.x, windVector.z);
      pivot.rotation.set(0, Math.atan2(windVector.x, windVector.z), 0);
      sock.rotation.x = (1 - Math.min(speed / 10, 1)) * 1.1;
    },
  };
}

function buildArchHangar(x, z, colour) {
  const group = new THREE.Group();
  group.position.set(x, RUNWAY.elevation, z);
  const archGeometry = new THREE.CylinderGeometry(13, 13, 34, 14, 1, true, 0, Math.PI);
  archGeometry.rotateZ(Math.PI / 2); // arch over the floor, its axis pointing at the runway
  group.add(placeShadowed(new THREE.Mesh(archGeometry, paintedMaterial(colour, { side: THREE.DoubleSide }))));
  const front = new THREE.Mesh(new THREE.CircleGeometry(13, 14, 0, Math.PI), paintedMaterial(0xe8e0cc, { side: THREE.DoubleSide }));
  front.rotation.y = -Math.PI / 2;
  front.position.x = -17;
  group.add(front);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshStandardMaterial({ color: 0x302820, emissive: 0xffb060, emissiveIntensity: 0.25 }));
  door.rotation.y = -Math.PI / 2;
  door.position.set(-17.05, 4.5, 0);
  group.add(door);
  return group;
}

function buildControlTower(x, z) {
  const group = new THREE.Group();
  group.position.set(x, RUNWAY.elevation, z);
  const shaft = placeShadowed(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 22, 10), paintedMaterial(0xf0ece2)));
  shaft.position.y = 11;
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 4.4, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x1d3b48, emissive: 0x7fd6e8, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.6, flatShading: true }));
  cab.position.y = 24.1;
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 0.8, 8), paintedMaterial(0xc65a3e));
  roof.position.y = 26.6;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 4), paintedMaterial(0xdddddd));
  mast.position.y = 30;
  const office = placeShadowed(new THREE.Mesh(new THREE.BoxGeometry(18, 6, 12), paintedMaterial(0xe9dfc8)));
  office.position.set(6, 3, 0);
  group.add(shaft, cab, roof, mast, office);
  const beacon = createGlowLights([
    { x, y: RUNWAY.elevation + 33, z, colour: 0x6dff9a, size: 8, blinkPhase: 0 },
    { x, y: RUNWAY.elevation + 33, z, colour: 0xffffff, size: 8, blinkPhase: 0.5 },
  ], { minPixels: 4 });
  return { group, beacon, cab };
}

export function buildAirfield() {
  const group = new THREE.Group();
  group.name = 'gull-key-airfield';
  const runway = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.width, RUNWAY.length), new THREE.MeshStandardMaterial({ map: paintRunwayMarkings(), roughness: 0.9 }));
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(RUNWAY.x, RUNWAY.elevation + 0.08, RUNWAY.z);
  runway.receiveShadow = true;
  group.add(runway);
  const concrete = paintedMaterial(0x9b968c, { flatShading: false });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(200, 460), concrete);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(RUNWAY.x + 175, RUNWAY.elevation + 0.06, RUNWAY.z + 150);
  apron.receiveShadow = true;
  const taxiway = new THREE.Mesh(new THREE.PlaneGeometry(60, 18), concrete);
  taxiway.rotation.x = -Math.PI / 2;
  taxiway.position.set(RUNWAY.x + 52, RUNWAY.elevation + 0.07, RUNWAY.z + 60);
  group.add(apron, taxiway);
  [[0x3f7f86, -40], [0x8a5a44, 30], [0x3f7f86, 100]].forEach(([colour, dz]) => group.add(buildArchHangar(RUNWAY.x + 250, RUNWAY.z + 150 + dz * 1.3, colour)));
  const tower = buildControlTower(RUNWAY.x + 130, RUNWAY.z - 60);
  group.add(tower.group, tower.beacon);
  const edgeLights = buildRunwayLights();
  const papi = buildPapiLights();
  group.add(edgeLights, papi.points, papi.housings);
  const windsock = buildWindsock(RUNWAY.x - RUNWAY.width / 2 - 40, RUNWAY.z + RUNWAY.length / 2 - 120);
  group.add(windsock.group);
  const obstacles = [
    { kind: 'cylinder', label: 'the control tower', x: RUNWAY.x + 130, z: RUNWAY.z - 60, radius: 6, top: RUNWAY.elevation + 27 },
    { kind: 'box', label: 'a hangar roof', min: new THREE.Vector3(RUNWAY.x + 233, 0, RUNWAY.z + 40), max: new THREE.Vector3(RUNWAY.x + 267, RUNWAY.elevation + 13, RUNWAY.z + 300) },
  ];
  return { group, papi, windsock, edgeLights, towerCab: tower.cab, obstacles };
}

function stripedTowerGeometry(height, radiusBottom, radiusTop, bands) {
  const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 14, bands * 2);
  const pos = geometry.getAttribute('position');
  const colours = [];
  for (let i = 0; i < pos.count; i++) {
    const band = Math.floor((pos.getY(i) / height + 0.5) * bands * 0.999);
    colours.push(...(band % 2 === 0 ? [0.96, 0.95, 0.92] : [0.78, 0.16, 0.12]));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return geometry.toNonIndexed();
}

function paintBeamFadeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgb(255,255,255)');
  g.addColorStop(0.3, 'rgb(90,90,90)');
  g.addColorStop(1, 'rgb(0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(canvas);
}

export function buildLighthouse() {
  const group = new THREE.Group();
  group.name = 'beacon-point-lighthouse';
  const base = terrainHeightAt(LIGHTHOUSE.x, LIGHTHOUSE.z);
  group.position.set(LIGHTHOUSE.x, base - 1, LIGHTHOUSE.z);
  const tower = placeShadowed(new THREE.Mesh(stripedTowerGeometry(30, 4.2, 2.8, 5), paintedMaterial(0xffffff, { vertexColors: true })));
  tower.position.y = 15;
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.1, 0.7, 16), paintedMaterial(0x2b2b2b));
  gallery.position.y = 30.3;
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 3.4, 12), new THREE.MeshStandardMaterial({ color: 0xffe6a8, emissive: 0xffd27a, emissiveIntensity: 2.2, roughness: 0.2 }));
  lantern.position.y = 32.3;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.9, 2.6, 12), paintedMaterial(0xb22a1f));
  cap.position.y = 35.3;
  const cottage = placeShadowed(new THREE.Mesh(new THREE.BoxGeometry(10, 5, 7), paintedMaterial(0xf3eee4)));
  cottage.position.set(-9, 2.5, 4);
  const cottageRoof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 3.4, 4), paintedMaterial(0xb24a32));
  cottageRoof.rotation.y = Math.PI / 4;
  cottageRoof.scale.set(1, 1, 0.75);
  cottageRoof.position.set(-9, 6.6, 4);
  group.add(tower, gallery, lantern, cap, cottage, cottageRoof);
  const beamMaterial = new THREE.MeshBasicMaterial({ color: 0xfff0c8, alphaMap: paintBeamFadeTexture(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beamGeometry = new THREE.ConeGeometry(26, 520, 20, 1, true);
  beamGeometry.translate(0, -260, 0);
  beamGeometry.rotateZ(Math.PI / 2);
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 32.3;
  for (const angle of [0, Math.PI]) {
    const beam = new THREE.Mesh(beamGeometry, beamMaterial);
    beam.rotation.set(0, angle, -0.025);
    beam.renderOrder = 7;
    beamPivot.add(beam);
  }
  group.add(beamPivot);
  const glow = createGlowSprite(paintSoftGlowTexture(), 0xffe0a0, 34, 0.9);
  glow.position.y = 32.3;
  group.add(glow);
  return {
    group, beamPivot, beamMaterial, top: base + 36,
    obstacles: [{ kind: 'cylinder', label: 'the Beacon Point lighthouse', x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, radius: 5, top: base + 37 }],
  };
}

export function buildWindTurbines() {
  const w = ISLANDS.windrow;
  const group = new THREE.Group();
  group.name = 'windrow-turbines';
  const rotors = [];
  const obstacles = [];
  const lights = [];
  const white = paintedMaterial(0xf4f4f0);
  const bladeGeometry = new THREE.BoxGeometry(1.8, 27, 0.35);
  bladeGeometry.translate(0, 14, 0);
  const pos = bladeGeometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 20) pos.setX(i, pos.getX(i) * 0.35);
  bladeGeometry.computeVertexNormals();
  for (let k = 0; k < 7; k++) {
    const u = (k - 3) * 230;
    const x = w.x + Math.cos(w.angle) * u, z = w.z + Math.sin(w.angle) * u;
    const ground = terrainHeightAt(x, z);
    const turbine = new THREE.Group();
    turbine.position.set(x, ground - 1, z);
    const tower = placeShadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.3, 62, 10), white));
    tower.position.y = 31;
    const head = new THREE.Group();
    head.position.y = 62;
    head.rotation.y = 0.9;
    const nacelle = placeShadowed(new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 9), white));
    const rotor = new THREE.Group();
    rotor.position.z = -5;
    const hub = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), white);
    rotor.add(hub);
    for (let b = 0; b < 3; b++) {
      const blade = placeShadowed(new THREE.Mesh(bladeGeometry, white));
      blade.rotation.z = b * Math.PI * 2 / 3;
      blade.rotation.y = 0.12;
      rotor.add(blade);
    }
    rotor.rotation.z = k * 0.7;
    head.add(nacelle, rotor);
    turbine.add(tower, head);
    group.add(turbine);
    rotors.push(rotor);
    obstacles.push({ kind: 'cylinder', label: 'a Windrow wind turbine', x, z, radius: 3, top: ground + 62 });
    lights.push({ x, y: ground + 64, z, colour: 0xff2a20, size: 5, blinkPhase: k * 0.13 });
  }
  group.add(createGlowLights(lights, { minPixels: 3 }));
  return { group, rotors, obstacles };
}

export function buildSuspensionBridge() {
  const group = new THREE.Group();
  group.name = 'coral-strait-bridge';
  const { fromX, toX, z, deckHeight, towerHeight } = BRIDGE;
  const length = toX - fromX;
  const midX = (fromX + toX) / 2;
  const coral = paintedMaterial(0xece4d2, { roughness: 0.6 });
  const teal = paintedMaterial(0x2f6f78, { roughness: 0.6 });
  const deck = placeShadowed(new THREE.Mesh(new THREE.BoxGeometry(length + 80, 2.6, 22), paintedMaterial(0x5a5550)));
  deck.position.set(midX, deckHeight, z);
  const truss = new THREE.Mesh(new THREE.BoxGeometry(length + 80, 3.2, 20), teal);
  truss.position.set(midX, deckHeight - 2.8, z);
  group.add(deck, truss);
  const towerXs = [fromX + length * 0.24, toX - length * 0.24];
  const obstacles = [{ kind: 'box', label: 'the bridge deck', min: new THREE.Vector3(fromX - 40, deckHeight - 5, z - 12), max: new THREE.Vector3(toX + 40, deckHeight + 2, z + 12) }];
  for (const tx of towerXs) {
    for (const side of [-1, 1]) {
      const leg = placeShadowed(new THREE.Mesh(new THREE.BoxGeometry(5, towerHeight + 10, 5), coral));
      leg.position.set(tx, (towerHeight - 10) / 2, z + side * 12);
      group.add(leg);
      obstacles.push({ kind: 'cylinder', label: 'a bridge tower', x: tx, z: z + side * 12, radius: 4.5, top: towerHeight });
    }
    for (const h of [deckHeight - 6, 92, towerHeight - 4]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(4, 5, 24), teal);
      beam.position.set(tx, h, z);
      group.add(beam);
    }
    obstacles.push({ kind: 'box', label: 'a bridge tower', min: new THREE.Vector3(tx - 3, towerHeight - 8, z - 14), max: new THREE.Vector3(tx + 3, towerHeight + 2, z + 14) });
  }
  const cableMaterial = paintedMaterial(0x2a5a63, { flatShading: false });
  const hangerPositions = [];
  const lights = [];
  const cableHeightAt = (x) => {
    if (x < towerXs[0]) return THREE.MathUtils.lerp(deckHeight + 3, towerHeight, (x - fromX) / (towerXs[0] - fromX));
    if (x > towerXs[1]) return THREE.MathUtils.lerp(towerHeight, deckHeight + 3, (x - towerXs[1]) / (toX - towerXs[1]));
    const t = (x - towerXs[0]) / (towerXs[1] - towerXs[0]) * 2 - 1;
    return deckHeight + 6 + (towerHeight - deckHeight - 6) * t * t;
  };
  for (const side of [-1, 1]) {
    const points = [];
    for (let x = fromX; x <= toX + 0.1; x += length / 60) points.push(new THREE.Vector3(x, cableHeightAt(x), z + side * 11));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 120, 0.55, 6), cableMaterial));
    for (let x = fromX + 12; x < toX; x += 14) hangerPositions.push(x, cableHeightAt(x), z + side * 11, x, deckHeight + 1, z + side * 11);
    for (let x = fromX; x <= toX; x += 45) lights.push({ x, y: deckHeight + 3, z: z + side * 10, colour: 0xffd9a0, size: 3 });
  }
  for (const tx of towerXs) for (const side of [-1, 1]) lights.push({ x: tx, y: towerHeight + 6, z: z + side * 12, colour: 0xff3020, size: 6, blinkPhase: 0.2 });
  const hangerGeometry = new THREE.BufferGeometry();
  hangerGeometry.setAttribute('position', new THREE.Float32BufferAttribute(hangerPositions, 3));
  group.add(new THREE.LineSegments(hangerGeometry, new THREE.LineBasicMaterial({ color: 0x3c6a72 })));
  group.add(createGlowLights(lights, { minPixels: 2 }));
  return { group, obstacles, towerXs };
}

const lavaFragmentShader = /* glsl */`
  uniform float time;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 17351.37); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    vec2 p = vUv * 9.0;
    float n = noise(p + time * 0.15) * 0.6 + noise(p * 2.3 - time * 0.22) * 0.4;
    float cracks = smoothstep(0.42, 0.5, n) * (1.0 - smoothstep(0.5, 0.62, n));
    vec3 crust = vec3(0.18, 0.05, 0.03);
    vec3 molten = mix(vec3(1.0, 0.25, 0.04), vec3(1.0, 0.75, 0.25), noise(p * 3.0 + time));
    vec3 colour = mix(crust, molten * 3.0, max(cracks, smoothstep(0.62, 0.8, n)));
    gl_FragColor = vec4(colour, 1.0);
  }`;

export function buildVolcanoCrater() {
  const v = ISLANDS.emberPeak;
  const floor = terrainHeightAt(v.x, v.z);
  const group = new THREE.Group();
  group.name = 'mount-ember-crater';
  const lavaMaterial = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: lavaFragmentShader,
  });
  const lava = new THREE.Mesh(new THREE.CircleGeometry(v.craterRadius * 0.62, 40), lavaMaterial);
  lava.rotation.x = -Math.PI / 2;
  lava.position.set(v.x, floor + 3, v.z);
  const heat = new THREE.PointLight(0xff5a1e, 900, 900, 1.2);
  heat.position.set(v.x, floor + 40, v.z);
  const glow = createGlowSprite(paintSoftGlowTexture('rgba(255,150,60,1)', 'rgba(255,60,10,0)'), 0xff8040, 520, 0.55);
  glow.position.set(v.x, floor + 60, v.z);
  group.add(lava, heat, glow);
  return { group, lavaMaterial, smokeVent: new THREE.Vector3(v.x, floor + 20, v.z) };
}
