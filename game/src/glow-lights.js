// Glowing light points: runway edge lights, PAPI, nav lights, windows and beacons.
// One shader draws a soft halo that keeps a minimum on-screen size, so lights read from far away.

const glowVertexShader = /* glsl */`
  attribute vec3 colour;
  attribute float size;
  attribute float phase;
  uniform float time;
  uniform float pixelScale;
  uniform float minPixels;
  varying vec3 vColour;
  varying float vBlink;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float blink = phase < 0.0 ? 1.0 : step(fract(time * 1.1 + phase), 0.12);
    gl_PointSize = clamp(size * pixelScale / -mvPosition.z, minPixels, 90.0) * blink;
    vColour = colour;
    vBlink = blink;
  }`;

const glowFragmentShader = /* glsl */`
  uniform float intensity;
  varying vec3 vColour;
  varying float vBlink;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0 || vBlink < 0.5) discard;
    float core = exp(-r * 14.0);
    float halo = exp(-r * 3.5) * 0.45;
    gl_FragColor = vec4(vColour * (core * 2.2 + halo) * intensity, 1.0);
  }`;

const sharedGlowUniforms = { time: { value: 0 }, pixelScale: { value: 600 } };

export function createGlowLights(lights, { minPixels = 2.5 } = {}) {
  const count = lights.length;
  const positions = new Float32Array(count * 3);
  const colours = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const tmp = new THREE.Color();
  lights.forEach((l, i) => {
    positions.set([l.x, l.y, l.z], i * 3);
    tmp.set(l.colour);
    colours.set([tmp.r, tmp.g, tmp.b], i * 3);
    sizes[i] = l.size ?? 4;
    phases[i] = l.blinkPhase ?? -1;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('colour', new THREE.BufferAttribute(colours, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: sharedGlowUniforms.time, pixelScale: sharedGlowUniforms.pixelScale, minPixels: { value: minPixels }, intensity: { value: 1 } },
    vertexShader: glowVertexShader, fragmentShader: glowFragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 8;
  return points;
}

export function setGlowLightColour(points, index, colour) {
  const attr = points.geometry.getAttribute('colour');
  const c = new THREE.Color(colour);
  attr.setXYZ(index, c.r, c.g, c.b);
  attr.needsUpdate = true;
}

export function tickGlowLights(time, viewportHeight, fovDeg) {
  sharedGlowUniforms.time.value = time;
  sharedGlowUniforms.pixelScale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
}

export function paintSoftGlowTexture(inner = 'rgba(255,240,210,1)', outer = 'rgba(255,170,90,0)') {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function createGlowSprite(texture, colour, scale, opacity = 1) {
  const material = new THREE.SpriteMaterial({ map: texture, color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(scale);
  sprite.renderOrder = 9;
  return sprite;
}
