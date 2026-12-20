// Animated tropical sea: layered wave normals, lagoon colours from the baked depth map,
// surf lines on every beach, sky reflection and a glittering sun path.
import { WORLD } from './config.js';

const oceanVertexShader = /* glsl */`
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const oceanFragmentShader = /* glsl */`
  uniform float time;
  uniform float roughSea;
  uniform vec3 sunDirection;
  uniform vec3 sunColour;
  uniform vec3 zenithColour;
  uniform vec3 horizonColour;
  uniform vec3 shallowColour;
  uniform vec3 deepColour;
  uniform sampler2D depthMap;
  uniform float worldSize;
  varying vec3 vWorld;
  #include <fog_pars_fragment>

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  vec2 waveSlope(vec2 p, vec2 dir, float freq, float speed, float amp) {
    float phase = dot(p, dir) * freq + time * speed;
    return dir * cos(phase) * freq * amp;
  }

  void main() {
    vec3 toEye = cameraPosition - vWorld;
    float dist = length(toEye);
    vec3 view = toEye / dist;
    float detailFade = clamp(1.0 - dist / 6000.0, 0.15, 1.0);
    vec2 p = vWorld.xz;
    vec2 slope = vec2(0.0);
    slope += waveSlope(p, normalize(vec2(0.8, 0.6)), 0.021, 1.1, 0.9);
    slope += waveSlope(p, normalize(vec2(-0.5, 0.9)), 0.037, 1.5, 0.45);
    slope += waveSlope(p, normalize(vec2(0.95, -0.3)), 0.083, 2.3, 0.18) * detailFade;
    slope += waveSlope(p, normalize(vec2(-0.7, -0.7)), 0.17, 3.1, 0.07) * detailFade;
    slope += (vec2(noise(p * 0.35 + time * 0.6), noise(p * 0.35 - time * 0.5)) - 0.5) * 0.12 * detailFade;
    slope *= 0.55 + roughSea * 1.2;
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec2 uv = p / worldSize + 0.5;
    float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec4 depthSample = texture2D(depthMap, clamp(uv, 0.0, 1.0));
    float depth = mix(1.0, depthSample.r, inside);

    vec3 water = mix(shallowColour, deepColour, smoothstep(0.02, 0.75, depth));
    water = mix(water * 1.25 + vec3(0.04, 0.06, 0.02), water, smoothstep(0.0, 0.12, depth));

    vec3 reflected = reflect(-view, normal);
    float skyT = pow(clamp(reflected.y, 0.0, 1.0), 0.5);
    vec3 skyReflection = mix(horizonColour, zenithColour, skyT);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
    vec3 colour = mix(water, skyReflection, clamp(fresnel * 1.1, 0.0, 0.85));

    float sunAlign = max(dot(reflected, sunDirection), 0.0);
    float sparkle = step(0.8, noise(p * 2.7 + time * 3.0)) * detailFade;
    float glitterPath = pow(sunAlign, 14.0);
    colour += sunColour * (pow(sunAlign, 900.0) * 18.0 + pow(sunAlign, 90.0) * 1.2 + glitterPath * sparkle * 2.2 + glitterPath * 0.14);
    colour += sunColour * pow(sunAlign, 6.0) * 0.08;

    float surfLine = smoothstep(0.075, 0.0, depth) * (0.55 + 0.45 * sin(depth * 160.0 - time * 2.2 + noise(p * 0.05) * 6.0));
    float foamNoise = noise(p * 0.22 + vec2(time * 0.3, 0.0));
    colour = mix(colour, vec3(0.95, 0.97, 0.95), clamp(surfLine * foamNoise * 1.6, 0.0, 0.9) * inside);
    float whitecaps = smoothstep(0.78, 0.95, noise(p * 0.06 + time * 0.2)) * roughSea * detailFade;
    colour = mix(colour, vec3(0.85, 0.88, 0.9), whitecaps * 0.6);

    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export function createOcean(depthTexture) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    time: { value: 0 },
    roughSea: { value: 0 },
    sunDirection: { value: new THREE.Vector3(0, 1, 0) },
    sunColour: { value: new THREE.Color(0xffc58a) },
    zenithColour: { value: new THREE.Color(0x2f6fb3) },
    horizonColour: { value: new THREE.Color(0xffc89a) },
    shallowColour: { value: new THREE.Color(0x2fd0c0) },
    deepColour: { value: new THREE.Color(0x0b3d6b) },
    depthMap: { value: null },
    worldSize: { value: WORLD.size },
  }]);
  uniforms.depthMap.value = depthTexture;
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: oceanVertexShader, fragmentShader: oceanFragmentShader, fog: true });
  const geometry = new THREE.PlaneGeometry(WORLD.oceanSize, WORLD.oceanSize, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const ocean = new THREE.Mesh(geometry, material);
  ocean.name = 'ocean';
  ocean.frustumCulled = false;
  return ocean;
}

export function updateOceanSurface(ocean, time, lights, roughSea) {
  const u = ocean.material.uniforms;
  u.time.value = time;
  u.roughSea.value = roughSea;
  u.sunDirection.value.copy(lights.sunDirection);
  u.sunColour.value.setHex(lights.mood.sunColor);
  u.zenithColour.value.setHex(lights.mood.zenith);
  u.horizonColour.value.setHex(lights.mood.horizon);
  u.deepColour.value.setHex(lights.mood.waterDeep ?? (roughSea > 0.3 ? 0x1c3448 : 0x0b3d6b));
  u.shallowColour.value.setHex(lights.mood.waterShallow ?? (roughSea > 0.3 ? 0x3c8a8a : 0x2fd0c0));
}
