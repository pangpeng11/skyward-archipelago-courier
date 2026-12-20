// Mission markers in the world: glowing rings with light pillars, cargo beacons, the drop
// target on Beacon Point and the stranded fishing boat for the storm rescue.
import { createGlowLights } from './glow-lights.js';
import { terrainHeightAt } from './terrain-islands.js';

const rimGlowVertexShader = /* glsl */`
  varying vec3 vNormalView;
  varying vec3 vToEye;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vToEye = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }`;

const rimGlowFragmentShader = /* glsl */`
  uniform vec3 glowColour;
  uniform float intensity;
  varying vec3 vNormalView;
  varying vec3 vToEye;
  void main() {
    float facing = abs(dot(normalize(vNormalView), normalize(vToEye)));
    float glow = pow(facing, 2.2) * 0.9 + pow(1.0 - facing, 3.0) * 0.25;
    gl_FragColor = vec4(glowColour * glow * intensity, 1.0);
  }`;

function createRimGlowMaterial(colour, intensity) {
  return new THREE.ShaderMaterial({
    uniforms: { glowColour: { value: new THREE.Color(colour) }, intensity: { value: intensity } },
    vertexShader: rimGlowVertexShader, fragmentShader: rimGlowFragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

const pillarVertexShader = /* glsl */`
  uniform float height;
  varying float vRise;
  varying float vFacing;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    vFacing = abs(dot(n, normalize(-mvPosition.xyz)));
    vRise = position.y / height;
    gl_Position = projectionMatrix * mvPosition;
  }`;

const pillarFragmentShader = /* glsl */`
  uniform vec3 colour;
  uniform float intensity;
  varying float vRise;
  varying float vFacing;
  void main() {
    float core = pow(vFacing, 3.0);
    float fade = pow(1.0 - clamp(vRise, 0.0, 1.0), 2.2) * smoothstep(0.0, 0.015, vRise);
    gl_FragColor = vec4(colour * core * fade * intensity, 1.0);
  }`;

// A soft column of light rising from a marker so objectives read from kilometres away.
export function createLightPillar(colour, radius, height) {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, 24, 1, true);
  geometry.translate(0, height / 2, 0);
  const pillar = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { colour: { value: new THREE.Color(colour) }, intensity: { value: 0.55 }, height: { value: height } },
    vertexShader: pillarVertexShader, fragmentShader: pillarFragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pillar.renderOrder = 6;
  return pillar;
}

export function createObjectiveRing(position, headingDeg, radius = 26, label = 'RING') {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = -THREE.MathUtils.degToRad(headingDeg);
  const core = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.07, 12, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.78, 0.32).multiplyScalar(1.6) }));
  const glowShell = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.2, 12, 64), createRimGlowMaterial(0xffb84a, 1.1));
  const halo = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.5, 8, 48), createRimGlowMaterial(0xff9a3a, 0.28));
  halo.renderOrder = glowShell.renderOrder = 7;
  const inner = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.93, 48), new THREE.MeshBasicMaterial({ color: 0x9ff4ff, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const sparkles = [];
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2;
    sparkles.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius, z: 0, colour: i % 2 ? 0xfff0c0 : 0x8ff6ff, size: 2.4 });
  }
  const sparkleRing = createGlowLights(sparkles, { minPixels: 1.5 });
  const pillar = createLightPillar(0xffb24a, radius * 0.45, 700);
  group.add(core, glowShell, halo, inner, sparkleRing);
  const root = new THREE.Group();
  root.add(group);
  pillar.position.set(position.x, 0, position.z);
  root.add(pillar);
  return { root, group, core, glowShell, halo, inner, sparkleRing, pillar, radius, position: position.clone(), headingDeg, label, state: 'later', fade: 1 };
}

export function setRingState(ring, state) {
  ring.state = state;
  const isNext = state === 'next';
  ring.core.material.color.setRGB(1.0, 0.78, 0.32).multiplyScalar(isNext ? 1.8 : 0.7);
  ring.glowShell.material.uniforms.intensity.value = isNext ? 1.25 : 0.35;
  ring.halo.material.uniforms.intensity.value = isNext ? 0.35 : 0.08;
  ring.inner.visible = isNext;
  ring.sparkleRing.visible = isNext;
  ring.pillar.visible = isNext;
  ring.root.visible = state !== 'passed';
}

export function pulseRing(ring, time) {
  if (ring.state !== 'next') return;
  const pulse = 1 + Math.sin(time * 4) * 0.12;
  ring.glowShell.material.uniforms.intensity.value = 1.2 * pulse;
  ring.sparkleRing.rotation.z = time * 0.4;
  ring.inner.material.opacity = 0.05 + Math.sin(time * 4) * 0.02;
}

// When the aircraft crossed the ring's plane inside its radius, returns how far off-centre it was
// (0 = dead centre, 1 = brushing the rim); otherwise null.
export function measureRingPass(ring, from, to) {
  const normal = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(ring.headingDeg));
  const d0 = from.clone().sub(ring.position).dot(normal);
  const d1 = to.clone().sub(ring.position).dot(normal);
  if (Math.sign(d0) === Math.sign(d1)) return null;
  const t = d0 / (d0 - d1);
  const offset = from.clone().lerp(to, t).distanceTo(ring.position) / ring.radius;
  return offset < 0.97 ? offset : null;
}

function buildStarGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 === 0 ? 1 : 0.45;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 1 });
  g.center();
  return g;
}

const starAssets = { geometry: null, material: null, glow: null };

// A spinning golden star with a halo, hung over a landmark for Free Flight collectors.
export function createCollectibleStar(position, label) {
  starAssets.geometry ??= buildStarGeometry();
  starAssets.material ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.82, 0.3).multiplyScalar(1.6) });
  starAssets.glow ??= createRimGlowMaterial(0xffc04a, 0.9);
  const root = new THREE.Group();
  root.position.copy(position);
  const star = new THREE.Mesh(starAssets.geometry, starAssets.material);
  star.scale.setScalar(7);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12), starAssets.glow);
  halo.renderOrder = 7;
  const pillar = createLightPillar(0xffd27a, 3, 400);
  pillar.position.y = -position.y;
  root.add(star, halo, pillar);
  return { root, star, position: position.clone(), label, collected: false };
}

export function spinCollectibleStar(entry, time) {
  entry.star.rotation.y = time * 1.6;
  entry.star.position.y = Math.sin(time * 2 + entry.position.x) * 1.2;
}

export function createZoneBeacon(position, colour, radius, label) {
  const root = new THREE.Group();
  const groundY = Math.max(0, terrainHeightAt(position.x, position.z)) + 0.4;
  root.position.set(position.x, groundY, position.z);
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.86, radius, 64), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(radius * 0.38, radius * 0.46, 48), ring.material);
  innerRing.rotation.x = -Math.PI / 2;
  const pillar = createLightPillar(colour, Math.max(8, radius * 0.3), 500);
  root.add(ring, innerRing, pillar);
  const lights = [];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    lights.push({ x: Math.cos(a) * radius, y: 1, z: Math.sin(a) * radius, colour, size: 4, blinkPhase: i / 16 });
  }
  root.add(createGlowLights(lights, { minPixels: 2.5 }));
  return { root, ring, pillar, position: new THREE.Vector3(position.x, groundY, position.z), radius, label };
}

export function createStrandedBoat(position) {
  const root = new THREE.Group();
  root.position.set(position.x, 0, position.z);
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-1.8, 0); hullShape.lineTo(1.8, 0); hullShape.lineTo(1.3, -1.3); hullShape.lineTo(-1.3, -1.3); hullShape.closePath();
  const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(hullShape, { depth: 10, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xd94a2a, roughness: 0.6, flatShading: true }));
  hull.position.set(0, 1.0, -5);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 3.4), new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.7 }));
  cabin.position.set(0, 2.1, 0.5);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6, 5), new THREE.MeshStandardMaterial({ color: 0xcccccc }));
  mast.position.set(0, 4.5, -1.5);
  root.add(hull, cabin, mast);
  root.add(createGlowLights([
    { x: 0, y: 7.6, z: -1.5, colour: 0xffffff, size: 9, blinkPhase: 0 },
    { x: 0, y: 3.4, z: 2.4, colour: 0xff5a20, size: 6 },
  ], { minPixels: 4 }));
  const pillar = createLightPillar(0xff7a3a, 7, 600);
  root.add(pillar);
  root.rotation.y = 0.7;
  return { root, position: new THREE.Vector3(position.x, 0, position.z), flareOrigin: new THREE.Vector3(position.x, 3.5, position.z), pillar };
}
