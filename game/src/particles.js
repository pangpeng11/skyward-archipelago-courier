// Pooled particles and vapour ribbons: exhaust, water spray, ring bursts, crash fire and smoke,
// the volcano's plume, the rescue flare and the wingtip vortices of a hard turn.
import { createSeededRandom } from './rng.js';

const particleVertexShader = /* glsl */`
  attribute float size;
  attribute vec4 tint;
  uniform float pixelScale;
  varying vec4 vTint;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = min(size * pixelScale / max(-mvPosition.z, 0.1), 420.0);
    vTint = tint;
  }`;

const particleFragmentShader = /* glsl */`
  varying vec4 vTint;
  uniform float softness;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0) discard;
    float a = pow(1.0 - r, softness) * vTint.a;
    gl_FragColor = vec4(vTint.rgb, a);
  }`;

function createParticlePool(capacity, additive) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(capacity * 3);
  const sizes = new Float32Array(capacity);
  const tints = new Float32Array(capacity * 4);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tints, 4).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms: { pixelScale: { value: 600 }, softness: { value: additive ? 2.2 : 1.3 } },
    vertexShader: particleVertexShader, fragmentShader: particleFragmentShader,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = additive ? 11 : 10;
  const particles = [];
  for (let i = 0; i < capacity; i++) particles.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, maxLife: 1, size: 1, grow: 0, colour: new THREE.Color(), alpha: 1, drag: 0, lift: 0 });
  return { points, particles, cursor: 0, capacity };
}

export function createParticleSystem(seed) {
  return { smoke: createParticlePool(2600, false), sparks: createParticlePool(1400, true), rng: createSeededRandom(seed * 101 + 7) };
}

function spawnParticle(pool, init) {
  const part = pool.particles[pool.cursor];
  pool.cursor = (pool.cursor + 1) % pool.capacity;
  part.alive = true;
  part.p.copy(init.position);
  part.v.copy(init.velocity);
  part.life = part.maxLife = init.life;
  part.size = init.size;
  part.grow = init.grow ?? 0;
  part.colour.set(init.colour);
  part.alpha = init.alpha ?? 1;
  part.drag = init.drag ?? 0.5;
  part.lift = init.lift ?? 0;
}

function jitter(rng, scale) {
  return new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(scale);
}

export function emitExhaustPuff(system, position, velocity, damage) {
  const dark = damage > 40;
  spawnParticle(system.smoke, {
    position, velocity: velocity.clone().multiplyScalar(0.3).add(jitter(system.rng, 0.6)),
    life: dark ? 3.2 : 1.1, size: dark ? 2.2 : 0.7, grow: dark ? 2.6 : 1.4, colour: dark ? 0x2a2a2a : 0xd8d8d8, alpha: dark ? 0.55 : 0.22, drag: 1.4, lift: 0.4,
  });
}

export function emitWaterSpray(system, position, velocity, strength) {
  const rng = system.rng;
  for (let i = 0; i < Math.ceil(strength * 3); i++) {
    const side = rng.chance(0.5) ? 1 : -1;
    const v = velocity.clone().multiplyScalar(0.35).add(new THREE.Vector3(side * rng.range(2, 6), rng.range(2, 6) * strength, 0)).add(jitter(rng, 1));
    spawnParticle(system.smoke, { position: position.clone().add(jitter(rng, 0.8)), velocity: v, life: rng.range(0.6, 1.3), size: rng.range(0.8, 1.6), grow: 2.4, colour: 0xf4fbff, alpha: 0.55, drag: 0.8, lift: -9 });
  }
}

export function emitRingBurst(system, position, colour = 0xffd27a) {
  const rng = system.rng;
  for (let i = 0; i < 140; i++) {
    const dir = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
    spawnParticle(system.sparks, { position, velocity: dir.multiplyScalar(rng.range(12, 40)), life: rng.range(0.7, 1.6), size: rng.range(1.2, 2.6), grow: -0.8, colour: rng.chance(0.3) ? 0x9ff6ff : colour, alpha: 1, drag: 1.6 });
  }
}

export function emitCrashExplosion(system, position, onWater) {
  const rng = system.rng;
  for (let i = 0; i < 160; i++) {
    const dir = new THREE.Vector3(rng.range(-1, 1), rng.range(0, 1.4), rng.range(-1, 1)).normalize();
    if (onWater) {
      spawnParticle(system.smoke, { position, velocity: dir.multiplyScalar(rng.range(6, 26)), life: rng.range(1, 2.4), size: rng.range(1.5, 3.5), grow: 3, colour: 0xf2f8ff, alpha: 0.75, drag: 0.6, lift: -9 });
    } else {
      spawnParticle(system.sparks, { position, velocity: dir.multiplyScalar(rng.range(4, 22)), life: rng.range(0.5, 1.4), size: rng.range(2, 5), grow: 2, colour: rng.chance(0.5) ? 0xff8a2a : 0xffd060, alpha: 1, drag: 1.5, lift: 2 });
      spawnParticle(system.smoke, { position, velocity: dir.multiplyScalar(rng.range(2, 8)), life: rng.range(3, 6), size: rng.range(3, 6), grow: 4, colour: 0x2b2725, alpha: 0.6, drag: 0.9, lift: 3 });
    }
  }
}

export function emitSmokeColumn(system, position, colour, rate, dt, spread = 6, rise = 8, size = 14, { alpha = 0.32, lifeMin = 6, lifeMax = 11, growScale = 0.45 } = {}) {
  const rng = system.rng;
  let count = rate * dt;
  while (count > 0) {
    if (count < 1 && !rng.chance(count)) break;
    spawnParticle(system.smoke, {
      position: position.clone().add(jitter(rng, spread)), velocity: new THREE.Vector3(rng.range(-1, 1), rise * rng.range(0.7, 1.2), rng.range(-1, 1)),
      life: rng.range(lifeMin, lifeMax), size: size * rng.range(0.6, 1.1), grow: size * growScale, colour, alpha, drag: 0.15, lift: 0.3,
    });
    count -= 1;
  }
}

function updateParticlePool(pool, dt, wind) {
  const pos = pool.points.geometry.getAttribute('position');
  const size = pool.points.geometry.getAttribute('size');
  const tint = pool.points.geometry.getAttribute('tint');
  for (let i = 0; i < pool.capacity; i++) {
    const part = pool.particles[i];
    if (part.alive) {
      part.life -= dt;
      if (part.life <= 0) part.alive = false;
    }
    if (!part.alive) {
      tint.setW(i, 0);
      size.setX(i, 0);
      continue;
    }
    part.v.multiplyScalar(Math.exp(-part.drag * dt));
    part.v.y += part.lift * dt;
    part.p.addScaledVector(part.v, dt).addScaledVector(wind, dt * 0.6);
    part.size = Math.max(0.05, part.size + part.grow * dt);
    const t = part.life / part.maxLife;
    pos.setXYZ(i, part.p.x, part.p.y, part.p.z);
    size.setX(i, part.size);
    tint.setXYZW(i, part.colour.r, part.colour.g, part.colour.b, part.alpha * Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 8));
  }
  pos.needsUpdate = size.needsUpdate = tint.needsUpdate = true;
}

export function updateParticleSystem(system, dt, wind, viewportHeight, fovDeg) {
  const pixelScale = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  for (const pool of [system.smoke, system.sparks]) {
    pool.points.material.uniforms.pixelScale.value = pixelScale;
    updateParticlePool(pool, dt, wind);
  }
}

export function clearParticles(system) {
  for (const pool of [system.smoke, system.sparks]) for (const p of pool.particles) p.alive = false;
}

// Vapour ribbons streaming from each wingtip; they thicken with g-load and humid air.
export function createWingtipVortexTrails(length = 56) {
  const trails = [];
  for (let k = 0; k < 2; k++) {
    const positions = new Float32Array(length * 2 * 3);
    const colours = new Float32Array(length * 2 * 4);
    const indices = [];
    for (let i = 0; i < length - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;
    trails.push({ mesh, history: [], strength: [] });
  }
  return { trails, length, tips: [new THREE.Vector3(-7.0, 0.85, -1.4), new THREE.Vector3(7.0, 0.85, -1.4)] };
}

export function updateWingtipVortexTrails(vortex, sim, intensity) {
  const up = sim.axes.up;
  vortex.trails.forEach((trail, k) => {
    const tip = vortex.tips[k].clone().applyQuaternion(sim.quaternion).add(sim.position);
    trail.history.unshift(tip);
    trail.strength.unshift(intensity);
    if (trail.history.length > vortex.length) { trail.history.pop(); trail.strength.pop(); }
    const pos = trail.mesh.geometry.getAttribute('position');
    const col = trail.mesh.geometry.getAttribute('color');
    for (let i = 0; i < vortex.length; i++) {
      const p = trail.history[Math.min(i, trail.history.length - 1)];
      const fade = (1 - i / vortex.length) * (trail.strength[Math.min(i, trail.strength.length - 1)] ?? 0);
      const width = 0.05 + i * 0.006;
      pos.setXYZ(i * 2, p.x + up.x * width, p.y + up.y * width, p.z + up.z * width);
      pos.setXYZ(i * 2 + 1, p.x - up.x * width, p.y - up.y * width, p.z - up.z * width);
      col.setXYZW(i * 2, 1, 1, 1, fade * 0.3);
      col.setXYZW(i * 2 + 1, 1, 1, 1, fade * 0.3);
    }
    pos.needsUpdate = col.needsUpdate = true;
  });
}

export function resetWingtipVortexTrails(vortex) {
  for (const trail of vortex.trails) { trail.history.length = 0; trail.strength.length = 0; }
}
