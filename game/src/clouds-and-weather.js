// Soft billboard cumulus, rain and wind: the weather the pilot flies through and feels.
import { createSeededRandom, fractalNoise2D, clamp } from './rng.js';
import { ISLANDS } from './config.js';

function paintCloudPuffTexture(seed) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createSeededRandom(seed);
  for (let i = 0; i < 22; i++) {
    const angle = rng.range(0, Math.PI * 2), radius = rng.range(0, 30);
    const x = 64 + Math.cos(angle) * radius, y = 70 + Math.sin(angle) * radius * 0.6 - rng.range(0, 12);
    const r = rng.range(16, 34);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

const cloudVertexShader = /* glsl */`
  attribute vec3 puffCentre;
  attribute vec3 puffShape; // scale, rotation, brightness
  varying vec2 vUv;
  varying float vBrightness;
  varying float vHeightLight;
  varying float vSunFacing;
  varying float vFade;
  varying float vFogDepth;
  varying float vSunSide;
  uniform vec3 sunDirection;
  void main() {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float c = cos(puffShape.y), s = sin(puffShape.y);
    vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
    vec3 world = puffCentre + (right * corner.x + up * corner.y) * puffShape.x;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    vec3 sunView = (viewMatrix * vec4(sunDirection, 0.0)).xyz;
    vSunSide = dot(normalize(corner + vec2(1e-4)), normalize(sunView.xy + vec2(1e-4))) * min(length(corner) * 2.0, 1.0);
    vUv = uv;
    vBrightness = puffShape.z;
    vHeightLight = clamp(position.y + 0.5, 0.0, 1.0);
    vec3 toPuff = normalize(puffCentre - cameraPosition);
    vSunFacing = max(dot(toPuff, sunDirection), 0.0);
    float dist = length(mvPosition.xyz);
    vFade = smoothstep(puffShape.x * 0.35, puffShape.x * 1.1, dist);
    vFogDepth = dist;
  }`;

const cloudFragmentShader = /* glsl */`
  uniform sampler2D puffMap;
  uniform vec3 litColour;
  uniform vec3 shadeColour;
  uniform vec3 sunColour;
  uniform vec3 hazeColour;
  uniform float hazeDensity;
  uniform float opacity;
  varying vec2 vUv;
  varying float vBrightness;
  varying float vHeightLight;
  varying float vSunFacing;
  varying float vFade;
  varying float vFogDepth;
  varying float vSunSide;
  void main() {
    vec4 puff = texture2D(puffMap, vUv);
    float alpha = puff.a * opacity * vFade;
    if (alpha < 0.01) discard;
    float light = clamp(vHeightLight * 0.85 + vBrightness * 0.35, 0.0, 1.0);
    vec3 colour = mix(shadeColour, litColour, light);
    colour += sunColour * pow(vSunFacing, 8.0) * (1.0 - puff.a) * 1.4;
    float rim = smoothstep(0.15, 0.95, vSunSide) * (1.0 - puff.a * 0.6);
    colour = mix(colour, litColour * 1.1 + sunColour * 0.45, rim * 0.7);
    colour += sunColour * 0.08 * (1.0 - light);
    float haze = 1.0 - exp(-pow(vFogDepth * hazeDensity, 2.0));
    colour = mix(colour, hazeColour, clamp(haze, 0.0, 0.92));
    gl_FragColor = vec4(colour, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createCloudField(seed, { clusters = 70, horizonPuffs = 70 } = {}) {
  const rng = createSeededRandom(seed * 31 + 5);
  const centres = [], shapes = [], cells = [];
  const addCluster = (cx, cy, cz, spread, puffs, scale) => {
    cells.push({ x: cx, y: cy, z: cz, radius: spread * 1.1, height: spread * 0.45 });
    for (let i = 0; i < puffs; i++) {
      const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * spread;
      const lift = rng.range(0, spread * 0.45) * (1 - r / spread * 0.6);
      centres.push(cx + Math.cos(a) * r, cy + lift, cz + Math.sin(a) * r * 0.7);
      shapes.push(scale * rng.range(0.7, 1.25), rng.range(0, Math.PI * 2), lift / (spread * 0.45));
    }
  };
  for (let i = 0; i < clusters; i++) {
    const x = rng.range(-8000, 8000), z = rng.range(-8000, 8000);
    if (Math.hypot(x - ISLANDS.gullKey.x, z - ISLANDS.gullKey.z) < 900) continue; // keep the airfield approach clear
    addCluster(x, rng.range(700, 1050), z, rng.range(140, 300), rng.int(8, 16), rng.range(110, 190));
  }
  // A crown of cloud catching the volcano summit.
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2 + 0.4;
    addCluster(ISLANDS.emberPeak.x + Math.cos(a) * 520, 720 + rng.range(0, 80), ISLANDS.emberPeak.z + Math.sin(a) * 520, 170, 9, 140);
  }
  // Hero towers behind Mount Ember and a mid-distance bank give the sky layered depth.
  for (const [x, y, z] of [[-2770, 900, -2000], [-1540, 1020, -3340], [140, 860, -4040], [2300, 940, -3600]]) addCluster(x, y, z, 330, 16, 230);
  for (let i = 0; i < 44; i++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(6000, 10000);
    centres.push(Math.cos(a) * r, rng.range(380, 820), Math.sin(a) * r);
    shapes.push(rng.range(500, 900), rng.range(0, Math.PI * 2), rng.range(0.3, 0.85));
  }
  for (let i = 0; i < horizonPuffs; i++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(14000, 19000);
    centres.push(Math.cos(a) * r, rng.range(500, 1500), Math.sin(a) * r);
    shapes.push(rng.range(1500, 2600), rng.range(0, Math.PI * 2), rng.range(0.2, 0.9));
  }
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  geometry.setAttribute('puffCentre', new THREE.InstancedBufferAttribute(new Float32Array(centres), 3));
  geometry.setAttribute('puffShape', new THREE.InstancedBufferAttribute(new Float32Array(shapes), 3));
  geometry.instanceCount = centres.length / 3;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      puffMap: { value: paintCloudPuffTexture(seed) },
      litColour: { value: new THREE.Color(0xfff0dc) },
      shadeColour: { value: new THREE.Color(0x9a8fa6) },
      sunColour: { value: new THREE.Color(0xffc58a) },
      hazeColour: { value: new THREE.Color(0xf6c49b) },
      hazeDensity: { value: 0.00005 },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) },
      opacity: { value: 1 },
    },
    vertexShader: cloudVertexShader, fragmentShader: cloudFragmentShader,
    transparent: true, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'cloud-field';
  return { mesh, cells };
}

export function tintCloudsForMood(clouds, lights, scene, darkness = 0) {
  const u = clouds.mesh.material.uniforms;
  u.litColour.value.setHex(lights.mood.cloudLit).multiplyScalar(1 - darkness * 0.5);
  u.shadeColour.value.setHex(lights.mood.cloudShade).multiplyScalar(1 - darkness * 0.55);
  u.sunColour.value.setHex(lights.mood.sunColor).multiplyScalar(1 - darkness);
  u.hazeColour.value.copy(scene.fog.color);
  u.hazeDensity.value = scene.fog.density * 0.45;
  u.sunDirection.value.copy(lights.sunDirection);
}

export function cloudDensityAt(clouds, position) {
  let density = 0;
  for (const c of clouds.cells) {
    const dx = (position.x - c.x) / c.radius, dz = (position.z - c.z) / c.radius;
    const dy = (position.y - c.y - c.height * 0.4) / c.height;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < 1) density = Math.max(density, 1 - d2);
  }
  return density;
}

export function createRainCurtain(count = 1800) {
  const positions = new Float32Array(count * 6);
  const rng = createSeededRandom(404);
  for (let i = 0; i < count; i++) {
    const x = rng.range(-90, 90), y = rng.range(-50, 70), z = rng.range(-90, 90);
    positions.set([x, y, z, x + 0.25, y - 3.2, z], i * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({ color: 0xbfd2e6, transparent: true, opacity: 0, depthWrite: false });
  const rain = new THREE.LineSegments(geometry, material);
  rain.frustumCulled = false;
  rain.name = 'rain-curtain';
  return rain;
}

export function updateRainCurtain(rain, focus, intensity, time) {
  rain.visible = intensity > 0.02;
  rain.material.opacity = intensity * 0.55;
  rain.position.set(focus.x, focus.y + 10 - ((time * 38) % 50), focus.z);
}

export function createWindState(seed) {
  const rng = createSeededRandom(seed * 13 + 1);
  const heading = rng.range(0, Math.PI * 2);
  return { baseDirection: heading, baseSpeed: rng.range(3, 6), storm: 0, gustStrength: 0, current: new THREE.Vector3() };
}

// Wind at the aircraft: a steady breeze, slow gust fronts and turbulence that grows with the storm.
export function sampleWindAt(wind, position, time, cloudDensity) {
  const speed = wind.baseSpeed * (1 + wind.storm * 2.8);
  const gustiness = 0.25 + wind.storm * 0.9 + cloudDensity * 0.6;
  const g1 = fractalNoise2D(time * 0.15 + position.x * 0.001, position.z * 0.001, 3, 3);
  const g2 = fractalNoise2D(time * 0.21, 7.7 + position.z * 0.0013, 3, 9);
  const g3 = fractalNoise2D(time * 1.7, 3.3, 2, 21);
  const dir = wind.baseDirection + g2 * 0.4;
  wind.current.set(Math.sin(dir), 0, -Math.cos(dir)).multiplyScalar(speed * (1 + g1 * gustiness));
  wind.current.y = g3 * (1.2 + cloudDensity * 5 + wind.storm * 5);
  // Storm gust fronts: short, sharp crosswind shoves that physically push the aircraft off its line.
  const front = Math.max(0, fractalNoise2D(time * 0.32, 51.7, 2, 33) - 0.15);
  const shove = front * front * wind.storm * 60;
  const side = fractalNoise2D(time * 0.07, 12.9, 2, 44) > 0 ? 1 : -1;
  wind.current.x += Math.cos(dir) * shove * side;
  wind.current.z += Math.sin(dir) * shove * side;
  wind.current.y -= shove * 0.15;
  wind.gustStrength = shove;
  return wind.current;
}

export function describeWind(wind) {
  const fromDeg = (THREE.MathUtils.radToDeg(wind.baseDirection) + 180) % 360;
  return { fromDeg: Math.round(fromDeg), knots: Math.round(clamp(wind.baseSpeed * (1 + wind.storm * 2.8), 0, 99) * 1.944) };
}
