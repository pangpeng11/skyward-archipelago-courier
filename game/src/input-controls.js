// Keyboard, mouse and gamepad: held keys become smoothed stick, rudder and throttle inputs; presses
// become discrete actions (flaps, gear, camera...). Optional mouse steering and orbit dragging.
import { clamp, dampTowards } from './rng.js';

const ACTION_KEYS = {
  KeyF: 'flaps', KeyG: 'gear', KeyI: 'engine', KeyC: 'camera', KeyV: 'mouseSteer', KeyM: 'mute',
  KeyP: 'pause', Escape: 'pause', KeyR: 'restart', KeyH: 'help', Space: 'cargo', KeyL: 'light',
};

export function createInputControls(element, settings) {
  const input = {
    held: new Set(), actions: [], settings,
    pointer: { x: 0, y: 0, dragging: false, dx: 0, dy: 0, active: false },
  };
  window.addEventListener('keydown', (e) => {
    if (e.code in ACTION_KEYS && !e.repeat) input.actions.push(ACTION_KEYS[e.code]);
    input.held.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', (e) => input.held.delete(e.code));
  window.addEventListener('blur', () => input.held.clear());
  element.addEventListener('pointermove', (e) => {
    const rect = element.getBoundingClientRect();
    input.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    input.pointer.y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    input.pointer.active = true;
    if (input.pointer.dragging) { input.pointer.dx += e.movementX; input.pointer.dy += e.movementY; }
  });
  element.addEventListener('pointerdown', () => { input.pointer.dragging = true; });
  window.addEventListener('pointerup', () => { input.pointer.dragging = false; });
  return input;
}

// Standard-mapping gamepad: A flaps, B wheels, X camera, Y engine, View help, Menu pause, sticks fly.
const GAMEPAD_BUTTON_ACTIONS = { 0: 'flaps', 1: 'gear', 2: 'camera', 3: 'engine', 8: 'help', 9: 'pause', 12: 'light', 13: 'cargo' };

function connectedGamepad() {
  const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
  for (const pad of pads) if (pad && pad.connected) return pad;
  return null;
}

function pollGamepadButtons(input) {
  const pad = connectedGamepad();
  if (!pad) return;
  input.padButtons ??= [];
  pad.buttons.forEach((button, i) => {
    if (button.pressed && !input.padButtons[i] && GAMEPAD_BUTTON_ACTIONS[i]) input.actions.push(GAMEPAD_BUTTON_ACTIONS[i]);
    input.padButtons[i] = button.pressed;
  });
}

function readGamepadAxes() {
  const pad = connectedGamepad();
  if (!pad) return null;
  const dead = (v) => (Math.abs(v ?? 0) < 0.12 ? 0 : v);
  const value = (i) => pad.buttons[i]?.value ?? 0;
  return {
    roll: dead(pad.axes[0]), pitch: dead(pad.axes[1]),
    yaw: dead(pad.axes[2]) || value(5) - value(4),
    throttle: value(7) - value(6),
  };
}

export function takeQueuedActions(input) {
  pollGamepadButtons(input);
  const list = input.actions;
  input.actions = [];
  return list;
}

export function takePointerDrag(input) {
  const drag = { dx: input.pointer.dx, dy: input.pointer.dy, dragging: input.pointer.dragging };
  input.pointer.dx = input.pointer.dy = 0;
  return drag;
}

function axisFromKeys(held, negative, positive) {
  let v = 0;
  if (negative.some((k) => held.has(k))) v -= 1;
  if (positive.some((k) => held.has(k))) v += 1;
  return v;
}

function shapeMouseAxis(v) {
  const dead = 0.06;
  const a = Math.max(0, Math.abs(v) - dead) / (1 - dead);
  return Math.sign(v) * a * a * 1.4;
}

export function readPilotControls(input, controls, dt) {
  const held = input.held;
  const pad = readGamepadAxes();
  const throttleDir = axisFromKeys(held, ['KeyS', 'ControlLeft', 'ControlRight'], ['KeyW', 'ShiftLeft', 'ShiftRight']) || (pad ? pad.throttle : 0);
  controls.throttle = clamp(controls.throttle + throttleDir * dt * 0.55, 0, 1);
  let pitch = axisFromKeys(held, ['ArrowUp'], ['ArrowDown']);
  if (input.settings.invertY) pitch = -pitch;
  let roll = axisFromKeys(held, ['ArrowLeft'], ['ArrowRight']);
  let yaw = axisFromKeys(held, ['KeyA', 'KeyQ'], ['KeyD', 'KeyE']);
  if (pad) {
    if (pitch === 0) pitch = pad.pitch * (input.settings.invertY ? -1 : 1);
    if (roll === 0) roll = pad.roll;
    if (yaw === 0) yaw = pad.yaw;
  }
  if (input.settings.mouseSteer && input.pointer.active) {
    if (pitch === 0) pitch = clamp(-shapeMouseAxis(input.pointer.y) * (input.settings.invertY ? -1 : 1), -1, 1);
    if (roll === 0) roll = clamp(shapeMouseAxis(input.pointer.x), -1, 1);
  }
  const rate = (target, current) => (Math.abs(target) > Math.abs(current) ? 4.5 : 7);
  controls.pitchInput = dampTowards(controls.pitchInput, pitch, rate(pitch, controls.pitchInput), dt);
  controls.rollInput = dampTowards(controls.rollInput, roll, rate(roll, controls.rollInput), dt);
  controls.yawInput = dampTowards(controls.yawInput, yaw, rate(yaw, controls.yawInput), dt);
  controls.brake = held.has('KeyB');
}
