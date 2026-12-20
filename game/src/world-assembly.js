// Assembles the whole archipelago into the scene and animates everything that moves on its own:
// sea, lava, lighthouse beam, turbines, sailboats, gulls, windsock, PAPI and the weather.
import { MOODS } from './config.js';
import { createSkyDome, createLightRig, applyMoodToWorld, blendMoods, bakeSkyReflections, keepSunShadowOnAircraft } from './sky-and-lighting.js';
import { scatterIslets, buildTerrainMesh, bakeSeaDepthTexture, paintIslandChart } from './terrain-islands.js';
import { createOcean, updateOceanSurface } from './ocean.js';
import { createCloudField, tintCloudsForMood, createRainCurtain, updateRainCurtain } from './clouds-and-weather.js';
import { buildAirfield, buildLighthouse, buildWindTurbines, buildSuspensionBridge, buildVolcanoCrater } from './landmarks.js';
import { plantIslandForests, buildHarbourTown, launchSailboats, sailBoatsAround, releaseGullFlocks, wheelGullFlocks, swingHarbourCranes, flutterFlags } from './vegetation-and-town.js';
import { emitSmokeColumn } from './particles.js';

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
  const fleet = launchSailboats(seed);
  const gulls = releaseGullFlocks(seed);
  scene.add(terrain, ocean, clouds.mesh, rain, airfield.group, lighthouse.group, turbines.group, bridge.group, crater.group, forests, town.group, fleet.group, gulls.mesh);
  return {
    scene, renderer, sky, lights, envMap, terrain, ocean, clouds, rain, airfield, lighthouse, turbines, bridge, crater, town, fleet, gulls,
    chart: paintIslandChart(256),
    pierEnd: town.pierEnd,
    obstacles: [...airfield.obstacles, ...lighthouse.obstacles, ...turbines.obstacles, ...bridge.obstacles],
    moodName: 'golden', storm: 0, lightning: 0,
  };
}

export function setArchipelagoMood(world, moodName, storm = 0) {
  world.moodName = moodName;
  world.storm = storm;
  const mood = storm > 0 ? blendMoods(MOODS[moodName], MOODS.storm, Math.min(1, storm)) : MOODS[moodName];
  applyMoodToWorld(mood, { renderer: world.renderer, scene: world.scene, sky: world.sky, lights: world.lights, overcast: storm });
  tintCloudsForMood(world.clouds, world.lights, world.scene, storm * 0.6);
  world.town.bodyMaterial.emissiveIntensity = mood.windowGlow * 1.4;
  world.lighthouse.beamMaterial.opacity = 0.12 + mood.windowGlow * 0.3 + storm * 0.2;
  world.airfield.towerCab.material.emissiveIntensity = 0.25 + mood.windowGlow * 0.8;
}

export function animateArchipelago(world, { time, dt, focus, camera, wind, particles, aircraftPosition }) {
  world.sky.position.copy(camera.position);
  updateOceanSurface(world.ocean, time, world.lights, world.storm);
  world.crater.lavaMaterial.uniforms.time.value = time;
  world.lighthouse.beamPivot.rotation.y = time * 0.9;
  for (const rotor of world.turbines.rotors) rotor.rotation.z += dt * (1.1 + world.storm * 1.5);
  sailBoatsAround(world.fleet, time);
  wheelGullFlocks(world.gulls, time);
  world.airfield.windsock.pointDownwind(wind);
  swingHarbourCranes(world.town.cranes, time);
  flutterFlags(world.town.flags, wind, time);
  world.airfield.papi.updateForAircraft(aircraftPosition);
  updateRainCurtain(world.rain, camera.position, Math.max(0, world.storm - 0.3) * 1.4, time);
  keepSunShadowOnAircraft(world.lights, focus);
  if (particles) emitSmokeColumn(particles, world.crater.smokeVent, 0x7a6e68, 3.5, dt, 30, 9, 60);
  if (world.storm > 0.55) {
    world.lightning = Math.max(0, world.lightning - dt * 3);
    world.lights.hemisphere.intensity = 0.55 + world.storm * 0.5 + world.lightning * 2.5;
  }
}

export function strikeLightning(world) {
  world.lightning = 1;
}
