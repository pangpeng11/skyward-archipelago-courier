// Shared tuning: world layout, aircraft numbers, palette and mission data in one place.

export const GAME_TITLE = 'SKYWARD';
export const GAME_SUBTITLE = 'Archipelago Courier';
export const AIRCRAFT_NAME = 'Kittiwake K-2 amphibian';

export const WORLD = {
  size: 9000,               // terrain square edge, metres
  segments: 360,            // terrain grid resolution
  seaFloor: -38,
  oceanSize: 90000,
};

// Islands: every landmass the terrain generator sculpts. Coordinates in metres; -z is north.
export const ISLANDS = {
  emberPeak:   { name: 'Mount Ember', x: -150, z: -1900, radius: 1550, height: 640, craterRadius: 135, craterDepth: 70 },
  gullKey:     { name: 'Gull Key Airfield', x: 1000, z: 1450, halfLength: 1050, halfWidth: 470, height: 26 },
  portCoral:   { name: 'Port Coral', x: -1650, z: 1250, radius: 980, height: 190 },
  beaconPoint: { name: 'Beacon Point', x: 2950, z: -700, radius: 380, height: 58 },
  windrow:     { name: 'Windrow Ridge', x: -2650, z: -1050, length: 1700, width: 360, height: 230, angle: 0.75 },
};

export const RUNWAY = {
  x: 1000, z: 1450, length: 1400, width: 46, elevation: 5, headingDeg: 0, // runway 36/18 runs north-south
  glideSlopeDeg: 3,
};

export const HARBOUR = { x: -760, z: 1330, dockX: -640, dockZ: 1330 };
export const LIGHTHOUSE = { x: 3180, z: -760 };
export const BRIDGE = { fromX: -560, toX: 470, z: 1050, deckHeight: 46, towerHeight: 135 };

export const AIRCRAFT_SPEC = {
  emptyMass: 1550,
  cargoMass: 420,
  wingArea: 22,
  wingSpan: 14,
  maxThrust: 6200,
  liftSlope: 5.4,
  liftAtZero: 0.28,
  flapLift: [0, 0.32, 0.6],
  flapDrag: [0, 0.012, 0.03],
  stallAngle: 0.27,
  dragParasitic: 0.042,
  dragInduced: 0.05,
  gearDrag: 0.006,
  maxRollRate: 1.25,
  maxPitchRate: 0.95,
  maxYawRate: 0.45,
  gearHeight: 2.15,
  floatHeight: 1.72,
  fuelBurnPerSecond: 0.0024,
  maxRpm: 2700,
  idleRpm: 700,
};

export const UNITS = { knots: 1.94384, feet: 3.28084, fpm: 196.85 };

export const PALETTE = {
  sand: 0xe9d3a1, wetSand: 0xc8ae7c, grassLight: 0x8fbf4c, grassMid: 0x5f9a3a, jungle: 0x2f6b2e,
  rock: 0x8b7865, cliff: 0x6d5d50, ash: 0x5b4a44, scorch: 0x352a27, dryGrass: 0xa8a352, meadow: 0x9cc65a,
  hudCyan: '#5ff4ff', hudAmber: '#ffbf47', hudRed: '#ff5a4f', hudGreen: '#7dff9a', hudGlass: 'rgba(8,16,26,0.62)',
};

// Time-of-day moods used by the sky, lights and fog.
export const MOODS = {
  golden: {
    sunElevation: 13, sunAzimuth: 238, sunColor: 0xffc58a, sunIntensity: 2.6,
    zenith: 0x2a63b0, skyMid: 0x86b2e2, horizon: 0xffc08a, haze: 0xf6c49b, ground: 0x7a6650, hemiSky: 0x9cc4ff,
    fogDensity: 0.000085, exposure: 0.95, windowGlow: 0.25, cloudLit: 0xfff2de, cloudShade: 0xa48e98,
  },
  dusk: {
    sunElevation: 3.2, sunAzimuth: 196, sunColor: 0xff9a5c, sunIntensity: 2.0,
    zenith: 0x1f2c5c, skyMid: 0x8a6fa8, horizon: 0xff9d6b, haze: 0xe7a07f, ground: 0x4d3f45, hemiSky: 0x7f8fcc,
    fogDensity: 0.00014, exposure: 1.05, windowGlow: 1.0, cloudLit: 0xffc8a0, cloudShade: 0x6a5f80,
  },
  storm: {
    sunElevation: 22, sunAzimuth: 250, sunColor: 0xb8c4d6, sunIntensity: 0.9,
    zenith: 0x3d4a5c, skyMid: 0x6f7c8c, horizon: 0x8e9aa6, haze: 0x8a96a2, ground: 0x3a3f42, hemiSky: 0x8a98aa,
    fogDensity: 0.00042, exposure: 1.0, windowGlow: 0.7, cloudLit: 0xb9c0c9, cloudShade: 0x4c5560,
  },
};

export const KEY_BINDINGS = [
  ['W / S  or  Shift / Ctrl', 'Throttle up / down'],
  ['Arrow keys', 'Pitch and roll (Up = nose down)'],
  ['A / D', 'Rudder left / right'],
  ['F', 'Flaps 0 / 15 / 30'],
  ['G', 'Wheels down / up (up for water)'],
  ['B', 'Wheel brakes (hold)'],
  ['I', 'Engine start / stop'],
  ['Space', 'Release cargo'],
  ['L', 'Landing light'],
  ['C', 'Camera: chase / cockpit / orbit / tower'],
  ['V', 'Mouse steering on / off'],
  ['M', 'Mute sound'],
  ['P / Esc', 'Pause'],
  ['R', 'Restart mission'],
  ['H', 'This help'],
  ['Gamepad', 'Sticks fly · triggers throttle · A flaps · B wheels · X camera · Y engine'],
];
