// Boot: renderer, world, session, menus and the frame loop of SKYWARD: Archipelago Courier.
import { createFlightSession, startMission, updateFlightSession, flyTitleScreenDemo, composeHudView } from './game-session.js';
import { assembleArchipelago, animateArchipelago, setArchipelagoMood } from './world-assembly.js';
import { setLivingWorldDensity } from './life.js';
import { createParticleSystem, updateParticleSystem } from './particles.js';
import { createAudioEngine, startAudioEngine, scheduleIslandMusic, setAudioMuted, playUiClick } from './audio-engine.js';
import { createInputControls } from './input-controls.js';
import { createHudCanvas, resizeHudCanvas, drawFlightHud } from './hud-instruments.js';
import { tickGlowLights } from './glow-lights.js';
import { createScreens, fadeOutLoadingVeil } from './ui-screens.js';
import { readShotRequest, stageScreenshot } from './screenshot-staging.js';

const QUALITY_PRESETS = [
  { pixelRatio: 0.85, shadows: false, lifeDensity: 0.35 },
  { pixelRatio: 1.25, shadows: true, lifeDensity: 0.7 },
  { pixelRatio: 1.75, shadows: true, lifeDensity: 1.0 },
];

function loadPilotSettings() {
  const defaults = { quality: 1, invertY: false, mouseSteer: false, sound: true };
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('skyward.settings') || '{}') }; } catch { return defaults; }
}

function savePilotSettings(settings) {
  try { localStorage.setItem('skyward.settings', JSON.stringify(settings)); } catch { /* storage may be unavailable */ }
}

function createRenderer(canvas, forScreenshot) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: forScreenshot });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;
  return renderer;
}

// Quality presets really change the cost: resolution scale, sun shadows and living-world density.
function applyQuality(renderer, settings, forScreenshot, world) {
  const preset = QUALITY_PRESETS[settings.quality] ?? QUALITY_PRESETS[1];
  const shadows = forScreenshot || preset.shadows;
  renderer.setPixelRatio(forScreenshot ? 1 : Math.min(window.devicePixelRatio || 1, preset.pixelRatio));
  if (renderer.shadowMap.enabled !== shadows || world.lights.sun.castShadow !== shadows) {
    renderer.shadowMap.enabled = shadows;
    world.lights.sun.castShadow = shadows;
    world.scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }
  setLivingWorldDensity(world.life, forScreenshot ? 1.0 : preset.lifeDensity);
  return renderer.getPixelRatio();
}

function bootSkyward() {
  const request = readShotRequest();
  const forScreenshot = request.shot !== null;
  const canvas = document.getElementById('world-canvas');
  const settings = loadPilotSettings();
  const renderer = createRenderer(canvas, forScreenshot);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 60000);
  const world = assembleArchipelago(renderer, scene, request.seed);
  const particles = createParticleSystem(request.seed);
  const audio = createAudioEngine();
  audio.muted = !settings.sound;
  const hud = createHudCanvas(document.getElementById('hud-canvas'));
  const input = createInputControls(canvas, settings);
  const session = createFlightSession({ world, scene, camera, audio, hud, input, particles, seed: request.seed });
  const cockpitCamera = camera.clone();
  let missionIndex = 0;
  let mode = 'title';

  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    const pixelRatio = applyQuality(renderer, settings, forScreenshot, world);
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    resizeHudCanvas(hud, w, h, Math.min(pixelRatio, 2));
  };
  window.addEventListener('resize', resize);
  resize();

  const ui = createScreens(document.getElementById('ui-root'), {
    click: () => playUiClick(audio),
    startMission: (index) => {
      missionIndex = index;
      mode = 'flying';
      startMission(session, index);
      session.tips.enabled = true;
      ui.hideAll();
    },
    restart: () => { mode = 'flying'; startMission(session, missionIndex); },
    quitToMenu: () => {
      mode = 'title';
      session.active = false;
      ui.paused = false;
      session.paused = false;
      setArchipelagoMood(world, 'golden', 0);
      session.wind.storm = 0;
      session.missionGroup.clear();
      ui.show('missions');
    },
    isFlying: () => mode === 'flying',
    pauseChanged: (paused) => { session.paused = paused; },
    settingsChanged: (s) => { savePilotSettings(s); setAudioMuted(audio, !s.sound); resize(); },
  }, settings);

  const unlockAudio = () => startAudioEngine(audio);
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  const renderFrame = (dt) => {
    const view = session.stagedCamera ?? null;
    if (view) view(camera);
    const pixelScale = (hud.height * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    animateArchipelago(world, { time: session.time, dt, focus: session.sim.position, camera, wind: session.wind.current, particles: dt > 0 ? particles : null, aircraftPosition: session.sim.position, playerVelocity: session.sim.velocity, pixelScale });
    if (dt > 0) updateParticleSystem(particles, dt, session.wind.current, hud.height, camera.fov);
    tickGlowLights(session.time, hud.height * renderer.getPixelRatio(), camera.fov);
    renderer.clear();
    renderer.render(scene, camera);
    if (session.rig.mode === 'cockpit' && session.active) {
      cockpitCamera.position.copy(camera.position);
      cockpitCamera.quaternion.copy(camera.quaternion);
      cockpitCamera.fov = camera.fov;
      cockpitCamera.aspect = camera.aspect;
      cockpitCamera.near = 0.05;
      cockpitCamera.far = 20;
      cockpitCamera.updateProjectionMatrix();
      renderer.clearDepth();
      renderer.render(session.cockpit.scene, cockpitCamera);
    }
    drawFlightHud(hud, composeHudView(session, hud.width, hud.height), dt);
  };

  if (forScreenshot) {
    document.getElementById('loading-veil').remove();
    ui.hideAll();
    mode = 'flying';
    stageScreenshot(request.shot, { session, world, particles, renderFrame, hud });
    return;
  }
  fadeOutLoadingVeil(document.getElementById('loading-veil'));
  ui.show('title');
  window.skywardInspector = { session, ui }; // read-only handle for automated play-testing

  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (mode === 'flying') {
      const outcome = updateFlightSession(session, dt, ui);
      if (outcome) ui.showDebrief(outcome);
    } else {
      flyTitleScreenDemo(session, dt);
    }
    scheduleIslandMusic(audio);
    renderFrame(session.paused ? 0 : dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

bootSkyward();
