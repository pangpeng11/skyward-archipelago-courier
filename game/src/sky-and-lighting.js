// Sky dome, sun, fog and light rig. A single time-of-day scalar drives sky, fog, water and town lights.
import { MOODS, DAY_CYCLE } from './config.js';
import { clamp, lerp } from './rng.js';

export function sunDirectionFromMood(mood, target = new THREE.Vector3()) {
  const el = THREE.MathUtils.degToRad(mood.sunElevation);
  const az = THREE.MathUtils.degToRad(mood.sunAzimuth);
  return target.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

const moodColourKeys = new Set([
  'sunColor', 'zenith', 'skyMid', 'horizon', 'haze', 'ground', 'hemiSky', 'cloudLit', 'cloudShade', 'waterShallow', 'waterDeep',
]);

export function blendMoods(a, b, t) {
  const out = {};
  for (const key of Object.keys(a)) {
    if (typeof a[key] !== 'number') { out[key] = a[key]; continue; }
    out[key] = moodColourKeys.has(key) ? new THREE.Color(a[key]).lerp(new THREE.Color(b[key]), t).getHex() : lerp(a[key], b[key], t);
  }
  return out;
}

// Samples the authored keyframe table from one time-of-day scalar t in [0, 1].
export function sampleTimeOfDayMood(t) {
  const s = clamp(t, 0, 1);
  for (let i = 0; i < DAY_CYCLE.length - 1; i++) {
    const a = DAY_CYCLE[i], b = DAY_CYCLE[i + 1];
    if (s <= b.t || i === DAY_CYCLE.length - 2) {
      return blendMoods(a.mood, b.mood, clamp((s - a.t) / (b.t - a.t), 0, 1));
    }
  }
  return DAY_CYCLE[DAY_CYCLE.length - 1].mood;
}

const skyVertexShader = /* glsl */`
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip.xyww;
  }`;

const skyFragmentShader = /* glsl */`
  uniform vec3 zenithColour;
  uniform vec3 skyMidColour;
  uniform vec3 horizonColour;
  uniform vec3 hazeColour;
  uniform vec3 groundColour;
  uniform vec3 sunColour;
  uniform vec3 sunDirection;
  uniform float overcast;
  varying vec3 vDirection;
  void main() {
    vec3 dir = normalize(vDirection);
    float h = dir.y;
    float sunDot = max(dot(dir, sunDirection), 0.0);
    float rise = pow(smoothstep(-0.02, 0.8, h), 0.6);
    vec3 colour = mix(horizonColour, skyMidColour, smoothstep(0.0, 0.42, rise));
    colour = mix(colour, zenithColour, smoothstep(0.35, 1.0, rise));
    colour = mix(colour, hazeColour, exp(-max(h, 0.0) * 16.0) * 0.45);
    float glow = pow(sunDot, 5.0) * 0.45 + pow(sunDot, 48.0) * 0.8 + pow(sunDot, 600.0) * 2.5;
    vec3 sideways = normalize(dir - sunDirection * dot(dir, sunDirection) + vec3(1e-4));
    vec3 tangent = normalize(cross(sunDirection, vec3(0.0, 1.0, 0.0)));
    float angle = atan(dot(sideways, cross(sunDirection, tangent)), dot(sideways, tangent));
    float rays = pow(0.5 + 0.5 * sin(angle * 21.0 + sin(angle * 5.0) * 2.5), 4.0) * pow(sunDot, 10.0);
    colour += sunColour * (glow + rays * 0.35) * (1.0 - overcast * 0.85);
    colour += sunColour * smoothstep(0.99955, 0.99975, sunDot) * 14.0 * (1.0 - overcast);
    colour = mix(colour, groundColour, smoothstep(0.0, -0.25, h));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createSkyDome() {
  const uniforms = {
    zenithColour: { value: new THREE.Color() },
    skyMidColour: { value: new THREE.Color() },
    horizonColour: { value: new THREE.Color() },
    hazeColour: { value: new THREE.Color() },
    groundColour: { value: new THREE.Color() },
    sunColour: { value: new THREE.Color() },
    sunDirection: { value: new THREE.Vector3(0, 1, 0) },
    overcast: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: skyVertexShader, fragmentShader: skyFragmentShader,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  dome.name = 'sky-dome';
  return dome;
}

export function createLightRig(scene) {
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = -70; cam.right = 70; cam.top = 70; cam.bottom = -70; cam.near = 10; cam.far = 1400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const hemisphere = new THREE.HemisphereLight(0x9cc4ff, 0x7a6650, 0.75);
  scene.add(hemisphere);
  const fill = new THREE.AmbientLight(0xffffff, 0.12);
  scene.add(fill);
  return { sun, hemisphere, fill, sunDirection: new THREE.Vector3(0, 1, 0), mood: MOODS.golden };
}

export function applyMoodToWorld(mood, { renderer, scene, sky, lights, overcast = 0 }) {
  sunDirectionFromMood(mood, lights.sunDirection);
  lights.mood = mood;
  lights.sun.color.setHex(mood.sunColor);
  lights.sun.intensity = mood.sunIntensity;
  lights.hemisphere.color.setHex(mood.hemiSky);
  lights.hemisphere.groundColor.setHex(mood.ground);
  lights.hemisphere.intensity = 0.55 + overcast * 0.5;
  const u = sky.material.uniforms;
  u.zenithColour.value.setHex(mood.zenith);
  u.skyMidColour.value.setHex(mood.skyMid);
  u.horizonColour.value.setHex(mood.horizon);
  u.hazeColour.value.setHex(mood.haze);
  u.groundColour.value.setHex(mood.ground);
  u.sunColour.value.setHex(mood.sunColor);
  u.sunDirection.value.copy(lights.sunDirection);
  u.overcast.value = overcast;
  if (!scene.fog) scene.fog = new THREE.FogExp2(mood.haze, mood.fogDensity);
  scene.fog.color.setHex(mood.haze);
  scene.fog.density = mood.fogDensity;
  renderer.toneMappingExposure = mood.exposure;
}

export function keepSunShadowOnAircraft(lights, focus) {
  lights.sun.target.position.copy(focus);
  lights.sun.position.copy(focus).addScaledVector(lights.sunDirection, 600);
  lights.sun.target.updateMatrixWorld();
}

// Bakes the sky into a prefiltered environment so canopy glass and paint pick up the sunset.
export function bakeSkyReflections(renderer, sky) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const domeCopy = new THREE.Mesh(sky.geometry, sky.material);
  envScene.add(domeCopy);
  const target = pmrem.fromScene(envScene, 0, 0.1, 2000);
  pmrem.dispose();
  return target.texture;
}
