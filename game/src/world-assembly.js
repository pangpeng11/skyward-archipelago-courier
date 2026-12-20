// Assembles the whole archipelago into the scene and animates everything that moves on its own:
// sea, lava, lighthouse beam, turbines, wind-swaying palms, flags, chimney/volcano plumes,
// living-world fauna & traffic, windsock, PAPI and one unified time-of-day scalar.
import { MOODS } from './config.js';
import { createSkyDome, createLightRig, applyMoodToWorld, blendMoods, sampleTimeOfDayMood, bakeSkyReflections, keepSunShadowOnAircraft } from './sky-and-lighting.js';
import { scatterIslets, buildTerrainMesh, bakeSeaDepthTexture, paintIslandChart } from './terrain-islands.js';
import { createOcean, updateOceanSurface } from './ocean.js';
import { createCloudField, tintCloudsForMood, createRainCurtain, updateRainCurtain } from './clouds-and-weather.js';
import { buildAirfield, buildLighthouse, buildWindTurbines, buildSuspensionBridge, buildVolcanoCrater } from './landmarks.js';
import { plantIslandForests, swayIslandPalms, buildHarbourTown, swingHarbourCranes, flutterFlags } from './vegetation-and-town.js';
import { createLivingWorld, updateLivingWorld } from './life.js';
import { emitSmokeColumn } from './particles.js';

const MOOD_TIME_OF_DAY = { golden: 0.35, dusk: 1.0 };

export function assembleArchipelago(renderer, scene, seed) {
  scatterIslets(seed);
  const sky = createSkyDome();
  scene.add(sky);
  const lights = createLightRig(scene);
  applyMoodToWorld(MOODS.golden, { renderer, scene, sky, lights });
  const envMap = bakeSkyReflections(renderer, sky);
  const terrain = buildTerrainMesh();
  const ocean = createOcean(bakeSeaDepthTexture());
  const clouds = createCloudField(seed);
  const rain = createRainCurtain();
  const airfield = buildAirfield();
  const lighthouse = buildLighthouse();
  const turbines = buildWindTurbines();
  const bridge = buildSuspensionBridge();
  const crater = buildVolcanoCrater();
  const forests = plantIslandForests(seed);
  const town = buildHarbourTown(seed);
  const life = createLivingWorld(seed, town);
  scene.add(terrain, ocean, clouds.mesh, rain, airfield.group, lighthouse.group, turbines.group, bridge.group, crater.group, forests, town.group, life.group);
  return {
    scene, renderer, sky, lights, envMap, terrain, ocean, clouds, rain, airfield, lighthouse, turbines, bridge, crater, forests, town, life,
    chart: paintIslandChart(256),
    pierEnd: town.pierEnd,
    obstacles: [...airfield.obstacles, ...lighthouse.obstacles, ...turbines.obstacles, ...bridge.obstacles],
    moodName: 'golden', timeOfDay: 0.35, storm: 0, lightning: 0,
  };
}

function applyResolvedMood(world, mood, storm) {
  applyMoodToWorld(mood, { renderer: world.renderer, scene: world.scene, sky: world.sky, lights: world.lights, overcast: storm });
  tintCloudsForMood(world.clouds, world.lights, world.scene, storm * 0.6);
  const glow = mood.windowGlow ?? 0.25;
  world.town.bodyMaterial.emissiveIntensity = glow * 1.5;
  world.town.churchBelfry.emissiveIntensity = 0.25 + glow * 1.1;
  world.lighthouse.beamMaterial.opacity = 0.1 + glow * 0.34 + storm * 0.2;
  world.airfield.towerCab.material.emissiveIntensity = 0.22 + glow * 0.85;
}

// Drives sky, sun, fog, ocean colours, clouds, town windows and lighthouse beam from one scalar t in [0, 1].
export function setArchipelagoTimeOfDay(world, t, storm = world.storm) {
  world.timeOfDay = Math.max(0, Math.min(1, t));
  world.storm = storm;
  const base = sampleTimeOfDayMood(world.timeOfDay);
  const mood = storm > 0 ? blendMoods(base, MOODS.storm, Math.min(1, storm)) : base;
  applyResolvedMood(world, mood, storm);
}

export function setArchipelagoMood(world, moodName, storm = 0) {
  world.moodName = moodName;
  if (moodName in MOOD_TIME_OF_DAY) {
    setArchipelagoTimeOfDay(world, MOOD_TIME_OF_DAY[moodName], storm);
    return;
  }
  world.storm = storm;
  const base = MOODS[moodName] ?? MOODS.golden;
  const mood = storm > 0 ? blendMoods(base, MOODS.storm, Math.min(1, storm)) : base;
  applyResolvedMood(world, mood, storm);
}

export function animateArchipelago(world, { time, dt, focus, camera, wind, particles, aircraftPosition, playerVelocity, pixelScale = 600 }) {
  world.sky.position.copy(camera.position);
  updateOceanSurface(world.ocean, time, world.lights, world.storm);
  world.crater.lavaMaterial.uniforms.time.value = time;
  world.lighthouse.beamPivot.rotation.y = time * 0.9;
  for (const rotor of world.turbines.rotors) rotor.rotation.z += dt * (1.1 + world.storm * 1.5);
  swayIslandPalms(world.forests, wind, time);
  world.airfield.windsock.pointDownwind(wind);
  swingHarbourCranes(world.town.cranes, time);
  flutterFlags(world.town.flags, wind, time);
  updateLivingWorld(world.life, {
    time, dt, wind,
    playerPosition: aircraftPosition,
    playerVelocity,
    windowGlow: world.lights.mood.windowGlow ?? 0.3,
    sunColour: world.lights.mood.sunColor,
    storm: world.storm,
    pixelScale,
  });
  world.airfield.papi.updateForAircraft(aircraftPosition);
  updateRainCurtain(world.rain, camera.position, Math.max(0, world.storm - 0.3) * 1.4, time);
  keepSunShadowOnAircraft(world.lights, focus);
  if (particles) {
    const plumeTint = world.timeOfDay > 0.65 ? 0x8c787c : 0xc4b5aa;
    emitSmokeColumn(particles, world.crater.smokeVent, plumeTint, 4.2, dt, 30, 10, 62, { alpha: 0.28, lifeMin: 13, lifeMax: 20, growScale: 0.5 });
    const chimneyCount = Math.max(2, Math.round(world.town.chimneys.length * world.life.density));
    for (let i = 0; i < chimneyCount; i++) {
      emitSmokeColumn(particles, world.town.chimneys[i], 0xe2dcd4, 0.55, dt, 0.8, 3.2, 2.2, { alpha: 0.22, lifeMin: 5, lifeMax: 8, growScale: 0.55 });
    }
  }
  if (world.storm > 0.55) {
    world.lightning = Math.max(0, world.lightning - dt * 3);
    world.lights.hemisphere.intensity = 0.55 + world.storm * 0.5 + world.lightning * 2.5;
  }
}

export function strikeLightning(world) {
  world.lightning = 1;
}
