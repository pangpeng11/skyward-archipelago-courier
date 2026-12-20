// The 3D cockpit: glareshield, a backlit six-pack and engine gauges painted live onto the
// panel, a GPS moving map, yokes that follow the stick and a throttle lever that moves.
import { UNITS } from './config.js';
import { clamp } from './rng.js';

const PANEL_W = 1024, PANEL_H = 320;
const TAU = Math.PI * 2;

function drawGaugeBezel(ctx, x, y, r, label) {
  const rim = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r * 1.12);
  rim.addColorStop(0, '#5a5f66');
  rim.addColorStop(1, '#16181b');
  ctx.fillStyle = rim;
  ctx.beginPath(); ctx.arc(x, y, r * 1.12, 0, TAU); ctx.fill();
  ctx.fillStyle = '#0d0f12';
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  if (label) {
    ctx.fillStyle = '#9fb3c2';
    ctx.font = `bold ${Math.round(r * 0.16)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + r * 0.42);
  }
}

function drawGaugeGlass(ctx, x, y, r) {
  const shine = ctx.createLinearGradient(x - r, y - r, x + r * 0.2, y + r * 0.2);
  shine.addColorStop(0, 'rgba(255,255,255,0.16)');
  shine.addColorStop(0.5, 'rgba(255,255,255,0.02)');
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = shine;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}

function drawNeedle(ctx, x, y, angle, length, width, colour = '#f4f1e8') {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = colour;
  ctx.shadowColor = 'rgba(255,220,150,0.6)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.moveTo(-width, length * 0.15);
  ctx.lineTo(0, -length);
  ctx.lineTo(width, length * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#2a2d31';
  ctx.beginPath(); ctx.arc(x, y, width * 1.8, 0, TAU); ctx.fill();
}

function drawDialTicks(ctx, x, y, r, start, sweep, majors, minorsPer, labels) {
  ctx.strokeStyle = '#e8e4da';
  ctx.fillStyle = '#e8e4da';
  ctx.font = `bold ${Math.round(r * 0.2)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const total = majors * minorsPer;
  for (let i = 0; i <= total; i++) {
    const a = start + sweep * i / total;
    const major = i % minorsPer === 0;
    ctx.lineWidth = major ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.sin(a) * r * (major ? 0.78 : 0.86), y - Math.cos(a) * r * (major ? 0.78 : 0.86));
    ctx.lineTo(x + Math.sin(a) * r * 0.95, y - Math.cos(a) * r * 0.95);
    ctx.stroke();
    if (major && labels) {
      const label = labels[i / minorsPer];
      if (label !== undefined) ctx.fillText(label, x + Math.sin(a) * r * 0.6, y - Math.cos(a) * r * 0.6);
    }
  }
  ctx.textBaseline = 'alphabetic';
}

function drawArcBand(ctx, x, y, r, fromA, toA, colour, width) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, fromA - Math.PI / 2, toA - Math.PI / 2);
  ctx.stroke();
}

export function drawAirspeedIndicator(ctx, x, y, r, knots) {
  drawGaugeBezel(ctx, x, y, r, 'KNOTS');
  const toAngle = (kt) => -2.6 + clamp(kt, 0, 200) / 200 * 5.2;
  drawArcBand(ctx, x, y, r * 0.9, toAngle(48), toAngle(100), '#e8e8e8', 5);
  drawArcBand(ctx, x, y, r * 0.84, toAngle(55), toAngle(140), '#3bd16f', 5);
  drawArcBand(ctx, x, y, r * 0.84, toAngle(140), toAngle(175), '#f2c230', 5);
  drawArcBand(ctx, x, y, r * 0.84, toAngle(175), toAngle(178), '#ff3b30', 6);
  drawDialTicks(ctx, x, y, r, -2.6, 5.2, 10, 2, ['0', '20', '40', '60', '80', '100', '120', '140', '160', '180', '200']);
  drawNeedle(ctx, x, y, toAngle(knots), r * 0.82, 3.5);
  drawGaugeGlass(ctx, x, y, r);
}

export function drawAttitudeIndicator(ctx, x, y, r, pitchDeg, bankDeg) {
  drawGaugeBezel(ctx, x, y, r);
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r * 0.96, 0, TAU); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-THREE.MathUtils.degToRad(bankDeg));
  const shift = clamp(pitchDeg, -30, 30) * r * 0.028;
  ctx.fillStyle = '#2f7fd0';
  ctx.fillRect(-r * 2, -r * 2 + shift, r * 4, r * 2);
  ctx.fillStyle = '#7a4a26';
  ctx.fillRect(-r * 2, shift, r * 4, r * 2);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r, shift); ctx.lineTo(r, shift); ctx.stroke();
  ctx.lineWidth = 1.5;
  for (const p of [-20, -10, 10, 20]) {
    const py = shift - p * r * 0.028;
    const w = Math.abs(p) === 10 ? r * 0.3 : r * 0.45;
    ctx.beginPath(); ctx.moveTo(-w / 2, py); ctx.lineTo(w / 2, py); ctx.stroke();
  }
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  for (const a of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) {
    const rad = THREE.MathUtils.degToRad(a);
    ctx.beginPath();
    ctx.moveTo(Math.sin(rad) * r * 0.8, -Math.cos(rad) * r * 0.8);
    ctx.lineTo(Math.sin(rad) * r * (a % 30 === 0 ? 0.95 : 0.9), -Math.cos(rad) * r * (a % 30 === 0 ? 0.95 : 0.9));
    ctx.stroke();
  }
  ctx.rotate(-THREE.MathUtils.degToRad(bankDeg));
  ctx.fillStyle = '#ffb000';
  ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.lineTo(-r * 0.07, -r * 0.68); ctx.lineTo(r * 0.07, -r * 0.68); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#ffb000';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.55, y); ctx.lineTo(x - r * 0.18, y); ctx.lineTo(x - r * 0.09, y + r * 0.1);
  ctx.moveTo(x + r * 0.55, y); ctx.lineTo(x + r * 0.18, y); ctx.lineTo(x + r * 0.09, y + r * 0.1);
  ctx.stroke();
  ctx.fillStyle = '#ffb000';
  ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fill();
  drawGaugeGlass(ctx, x, y, r);
}

export function drawAltimeter(ctx, x, y, r, feet) {
  drawGaugeBezel(ctx, x, y, r, 'ALT  FT');
  drawDialTicks(ctx, x, y, r, 0, TAU * 0.999, 10, 5, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  ctx.fillStyle = '#20252a';
  ctx.fillRect(x + r * 0.12, y - r * 0.13, r * 0.42, r * 0.24);
  ctx.fillStyle = '#e8e4da';
  ctx.font = `${Math.round(r * 0.14)}px monospace`;
  ctx.fillText('29.92', x + r * 0.33, y + r * 0.04);
  drawNeedle(ctx, x, y, (feet / 10000) * TAU, r * 0.5, 4.5);
  drawNeedle(ctx, x, y, ((feet % 1000) / 1000) * TAU, r * 0.85, 3);
  drawGaugeGlass(ctx, x, y, r);
}

export function drawTurnCoordinator(ctx, x, y, r, turnRate, slip) {
  drawGaugeBezel(ctx, x, y, r, 'TURN COORD');
  ctx.strokeStyle = '#e8e4da';
  ctx.lineWidth = 3;
  for (const a of [0, 0.35, Math.PI, Math.PI - 0.35]) {
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
    ctx.lineTo(x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y - r * 0.05);
  ctx.rotate(clamp(turnRate, -0.6, 0.6));
  ctx.fillStyle = '#f4f1e8';
  ctx.fillRect(-r * 0.7, -3, r * 1.4, 6);
  ctx.beginPath(); ctx.arc(0, 0, r * 0.12, 0, TAU); ctx.fill();
  ctx.fillRect(-2, -r * 0.25, 4, r * 0.2);
  ctx.restore();
  ctx.fillStyle = '#222';
  ctx.fillRect(x - r * 0.45, y + r * 0.55, r * 0.9, r * 0.18);
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(x + clamp(slip, -1, 1) * r * 0.36, y + r * 0.64, r * 0.08, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#999';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - r * 0.1, y + r * 0.55, r * 0.2, r * 0.18);
  drawGaugeGlass(ctx, x, y, r);
}

export function drawHeadingIndicator(ctx, x, y, r, headingDeg) {
  drawGaugeBezel(ctx, x, y, r);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-THREE.MathUtils.degToRad(headingDeg));
  ctx.fillStyle = '#e8e4da';
  ctx.strokeStyle = '#e8e4da';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.round(r * 0.2)}px sans-serif`;
  for (let d = 0; d < 360; d += 5) {
    const a = THREE.MathUtils.degToRad(d);
    const long = d % 30 === 0;
    ctx.lineWidth = long ? 2.2 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.sin(a) * r * (long ? 0.78 : 0.86), -Math.cos(a) * r * (long ? 0.78 : 0.86));
    ctx.lineTo(Math.sin(a) * r * 0.95, -Math.cos(a) * r * 0.95);
    ctx.stroke();
    if (long) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10);
      ctx.save();
      ctx.translate(Math.sin(a) * r * 0.62, -Math.cos(a) * r * 0.62);
      ctx.rotate(a);
      ctx.fillStyle = label.length === 1 && 'NESW'.includes(label) ? '#ffcf5a' : '#e8e4da';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffb000';
  ctx.beginPath(); ctx.moveTo(x, y - r * 0.45); ctx.lineTo(x - r * 0.12, y + r * 0.2); ctx.lineTo(x, y + r * 0.1); ctx.lineTo(x + r * 0.12, y + r * 0.2); ctx.fill();
  ctx.fillRect(x - 1.5, y - r * 0.98, 3, r * 0.14);
  drawGaugeGlass(ctx, x, y, r);
}

export function drawVerticalSpeedIndicator(ctx, x, y, r, fpm) {
  drawGaugeBezel(ctx, x, y, r, 'VERT SPEED');
  const toAngle = (v) => -Math.PI / 2 + clamp(v, -2000, 2000) / 2000 * Math.PI * 0.86;
  drawDialTicks(ctx, x, y, r, -Math.PI / 2 - Math.PI * 0.86, Math.PI * 1.72, 8, 2, ['2', '1.5', '1', '.5', '0', '.5', '1', '1.5', '2']);
  drawNeedle(ctx, x, y, toAngle(fpm), r * 0.82, 3.5);
  drawGaugeGlass(ctx, x, y, r);
}

export function drawTachometer(ctx, x, y, r, rpm) {
  drawGaugeBezel(ctx, x, y, r, 'RPM x100');
  const toAngle = (v) => -2.4 + clamp(v, 0, 3500) / 3500 * 4.8;
  drawArcBand(ctx, x, y, r * 0.86, toAngle(2100), toAngle(2600), '#3bd16f', 6);
  drawArcBand(ctx, x, y, r * 0.86, toAngle(2700), toAngle(2740), '#ff3b30', 7);
  drawDialTicks(ctx, x, y, r, -2.4, 4.8, 7, 5, ['0', '5', '10', '15', '20', '25', '30', '35']);
  drawNeedle(ctx, x, y, toAngle(rpm), r * 0.82, 3.5);
  ctx.fillStyle = '#7fe8ff';
  ctx.font = `bold ${Math.round(r * 0.2)}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(rpm)).padStart(4, '0'), x, y + r * 0.7);
  drawGaugeGlass(ctx, x, y, r);
}

export function drawFuelAndDamageGauge(ctx, x, y, r, fuel, damage) {
  drawGaugeBezel(ctx, x, y, r);
  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(r * 0.15)}px sans-serif`;
  const half = (cy, value, label, colourLow, flip) => {
    const toAngle = (v) => (flip ? Math.PI : 0) + (-1.2 + v * 2.4) * (flip ? -1 : 1);
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      const a = toAngle(i / 4);
      ctx.beginPath();
      ctx.moveTo(x + Math.sin(a) * r * 0.78, cy - Math.cos(a) * r * 0.78 * 0.6);
      ctx.lineTo(x + Math.sin(a) * r * 0.92, cy - Math.cos(a) * r * 0.92 * 0.6);
      ctx.stroke();
    }
    drawArcBand(ctx, x, cy, r * 0.85, toAngle(flip ? 0.75 : 0), toAngle(flip ? 1 : 0.2), colourLow, 4);
    ctx.fillStyle = '#9fb3c2';
    ctx.fillText(label, x, cy + (flip ? r * 0.32 : -r * 0.18));
    drawNeedle(ctx, x, cy, toAngle(value), r * 0.7, 2.8);
  };
  half(y - r * 0.12, clamp(fuel, 0, 1), 'FUEL', '#ff3b30', false);
  half(y + r * 0.12, clamp(damage / 100, 0, 1), 'AIRFRAME', '#ff3b30', true);
  drawGaugeGlass(ctx, x, y, r);
}

function drawGpsMovingMap(ctx, x, y, w, h, sim, chart, objective) {
  ctx.fillStyle = '#05090d';
  ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = '#0a2a3a';
  ctx.fillRect(x, y, w, h);
  const cx = x + w / 2, cy = y + h * 0.62;
  const metresPerPixel = 22;
  ctx.translate(cx, cy);
  ctx.rotate(-THREE.MathUtils.degToRad(sim.heading));
  const px = (sim.position.x + 4500) / 9000 * chart.width, pz = (sim.position.z + 4500) / 9000 * chart.height;
  const zoom = 1 / (metresPerPixel * chart.width / 9000);
  ctx.drawImage(chart, -px * zoom, -pz * zoom, chart.width * zoom, chart.height * zoom);
  if (objective) {
    const ox = (objective.x - sim.position.x) / metresPerPixel, oz = (objective.z - sim.position.z) / metresPerPixel;
    ctx.strokeStyle = '#ff4fd8';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ox, oz); ctx.stroke();
    ctx.fillStyle = '#ff4fd8';
    ctx.beginPath(); ctx.arc(ox, oz, 6, 0, TAU); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(cx, cy - 10); ctx.lineTo(cx - 7, cy + 8); ctx.lineTo(cx, cy + 4); ctx.lineTo(cx + 7, cy + 8); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x, y, w, 26);
  ctx.fillStyle = '#7fe8ff';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`TRK ${String(Math.round(sim.heading)).padStart(3, '0')}°`, x + 8, y + 19);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ff9ff0';
  ctx.fillText(objective ? `${(objective.distance / 1852).toFixed(1)}NM` : 'FREE', x + w - 8, y + 19);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7fe8ff';
  ctx.fillText(`GS ${Math.round(sim.groundSpeed * UNITS.knots)}KT`, x + 8, y + h - 10);
}

function drawAnnunciators(ctx, x, y, sim) {
  const lights = [
    ['STALL', sim.stallWarning, '#ff3b30'], ['LOW FUEL', sim.fuel < 0.15, '#ffb000'],
    ['ENGINE', !sim.engine.running, '#ff3b30'], ['CARGO', sim.cargo, '#4dd2ff'],
  ];
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  lights.forEach(([label, on, colour], i) => {
    const lx = x + (i % 2) * 64, ly = y + Math.floor(i / 2) * 34;
    ctx.fillStyle = on ? colour : '#1d2125';
    ctx.shadowColor = on ? colour : 'transparent';
    ctx.shadowBlur = on ? 12 : 0;
    ctx.fillRect(lx, ly, 58, 26);
    ctx.shadowBlur = 0;
    ctx.fillStyle = on ? '#140a00' : '#59616a';
    ctx.fillText(label, lx + 29, ly + 17);
  });
  const gearY = y + 80;
  ctx.fillStyle = '#9fb3c2';
  ctx.fillText('GEAR', x + 22, gearY + 6);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = sim.controls.gearDown ? '#3bff6f' : '#2a2f33';
    ctx.shadowColor = '#3bff6f';
    ctx.shadowBlur = sim.controls.gearDown ? 10 : 0;
    ctx.beginPath(); ctx.arc(x + 62 + i * 22, gearY, 7, 0, TAU); ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#9fb3c2';
  ctx.fillText(`FLAPS ${[0, 15, 30][sim.controls.flaps]}°`, x + 60, gearY + 34);
  ctx.fillStyle = '#0b1a12';
  ctx.fillRect(x, gearY + 46, 122, 34);
  ctx.fillStyle = '#7dff9a';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('COM 122.85', x + 61, gearY + 70);
}

function paintPanelBackground(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, PANEL_H);
  g.addColorStop(0, '#30343a');
  g.addColorStop(1, '#1d2024');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, PANEL_W, PANEL_H);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, PANEL_W, 8);
  ctx.fillStyle = '#5c636b';
  for (const [sx, sy] of [[10, 18], [PANEL_W - 14, 18], [10, PANEL_H - 14], [PANEL_W - 14, PANEL_H - 14], [500, 18], [500, PANEL_H - 14]]) {
    ctx.beginPath(); ctx.arc(sx, sy, 4, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = '#c9b48a';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('KITTIWAKE K-2', 22, PANEL_H - 10);
}

// Late sun slanting through the windscreen across the panel face.
function paintRakingSunlight(ctx) {
  const rake = ctx.createLinearGradient(0, 0, PANEL_W * 0.8, PANEL_H);
  rake.addColorStop(0, 'rgba(255,190,120,0)');
  rake.addColorStop(0.32, 'rgba(255,196,128,0.07)');
  rake.addColorStop(0.45, 'rgba(255,214,160,0.2)');
  rake.addColorStop(0.58, 'rgba(255,196,128,0.05)');
  rake.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = rake;
  ctx.fillRect(0, 0, PANEL_W, PANEL_H);
}

export function paintInstrumentPanel(panel, sim, chart, objective) {
  const ctx = panel.ctx;
  paintPanelBackground(ctx);
  const knots = sim.airspeed * UNITS.knots;
  const feet = sim.position.y * UNITS.feet;
  const r = 64;
  drawAirspeedIndicator(ctx, 150, 92, r, knots);
  drawAttitudeIndicator(ctx, 290, 92, r, sim.pitch, sim.bank);
  drawAltimeter(ctx, 430, 92, r, feet);
  drawTurnCoordinator(ctx, 150, 236, r, sim.angularVelocity.y * 1.6 + THREE.MathUtils.degToRad(sim.bank) * 0.3, -sim.sideslip * 4);
  drawHeadingIndicator(ctx, 290, 236, r, sim.heading);
  drawVerticalSpeedIndicator(ctx, 430, 236, r, sim.verticalSpeed * UNITS.fpm);
  drawTachometer(ctx, 568, 92, 56, sim.engine.rpm);
  drawFuelAndDamageGauge(ctx, 568, 236, 56, sim.fuel, sim.damage);
  drawGpsMovingMap(ctx, 650, 26, 200, 262, sim, chart, objective);
  drawAnnunciators(ctx, 880, 30, sim);
  paintRakingSunlight(ctx);
  panel.texture.needsUpdate = true;
}

function buildYoke(material, accent) {
  const yoke = new THREE.Group();
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), material);
  column.rotation.x = Math.PI / 2;
  column.position.z = -0.21;
  const horn = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.02, 8, 20, Math.PI), material);
  horn.rotation.z = Math.PI;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12), accent);
  hub.rotation.x = Math.PI / 2;
  const wheel = new THREE.Group();
  wheel.add(horn, hub);
  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.11, 8), material);
    grip.position.set(side * 0.15, -0.04, 0);
    wheel.add(grip);
  }
  yoke.add(column, wheel);
  return { yoke, wheel };
}

export function buildCockpitInterior() {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  const hemi = new THREE.HemisphereLight(0xdcecff, 0x6a5a4e, 2.2);
  const sun = new THREE.DirectionalLight(0xffc890, 3.2);
  scene.add(hemi, sun, sun.target);
  const matte = new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.9 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x5a616b, roughness: 0.6 });
  const cream = new THREE.MeshStandardMaterial({ color: 0xd9cfbc, roughness: 0.8 });
  const navy = new THREE.MeshStandardMaterial({ color: 0x1a2232, roughness: 0.45, metalness: 0.2 });
  const coral = new THREE.MeshStandardMaterial({ color: 0xd8553a, roughness: 0.45 });

  const canvas = document.createElement('canvas');
  canvas.width = PANEL_W; canvas.height = PANEL_H;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const panelFace = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), new THREE.MeshBasicMaterial({ map: texture }));
  panelFace.position.set(0, 0.42, -1.96);
  const backing = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 0.05), matte);
  backing.position.set(0, 0.42, -1.99);
  const glareshield = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.05, 0.34), matte);
  glareshield.position.set(0, 0.675, -2.08);
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.64, 8), matte);
  lip.rotation.z = Math.PI / 2;
  lip.position.set(0, 0.675, -1.92);
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.48, 2.2, 14, 1, false, -Math.PI / 2, Math.PI), navy);
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1, 1, 0.22);
  nose.position.set(0, 0.56, -3.3);
  const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 2.0), coral);
  noseStripe.position.set(0, 0.7, -3.3);
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 2.3), new THREE.MeshStandardMaterial({ color: 0xefe6d4, emissive: 0xa89a82, roughness: 0.9 }));
  ceiling.position.set(0, 1.2, -0.9);
  const ceilingEdge = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 0.08), trim);
  ceilingEdge.position.set(0, 1.16, -2.0);
  group.add(panelFace, backing, glareshield, lip, nose, noseStripe, ceiling, ceilingEdge);
  const addStrut = (from, to, radius, material) => {
    const dir = new THREE.Vector3().subVectors(to, from);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, dir.length(), 8), material);
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    group.add(mesh);
  };
  addStrut(new THREE.Vector3(0.02, 0.7, -2.2), new THREE.Vector3(0.02, 1.17, -1.98), 0.022, trim);
  for (const side of [-1, 1]) {
    addStrut(new THREE.Vector3(side * 0.76, 0.5, -2.15), new THREE.Vector3(side * 0.77, 1.18, -1.95), 0.04, trim);
    addStrut(new THREE.Vector3(side * 0.78, 0.5, -0.7), new THREE.Vector3(side * 0.78, 1.18, -0.7), 0.035, trim);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 2.2), cream);
    sill.position.set(side * 0.79, 0.32, -1.0);
    group.add(sill);
  }
  const compass = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.08), matte);
  compass.position.set(0.02, 0.735, -2.0);
  group.add(compass);

  const yokes = [-0.33, 0.33].map((x) => {
    const { yoke, wheel } = buildYoke(matte, coral);
    yoke.position.set(x, 0.36, -1.75);
    group.add(yoke);
    return { yoke, wheel, restZ: -1.75 };
  });
  const centreConsole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.32), trim);
  centreConsole.position.set(0, 0.2, -1.78);
  group.add(centreConsole);
  const buildLever = (x, knobMaterial) => {
    const lever = new THREE.Group();
    lever.position.set(x, 0.27, -1.78);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), trim);
    shaft.position.y = 0.06;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), knobMaterial);
    knob.position.y = 0.12;
    lever.add(shaft, knob);
    group.add(lever);
    return lever;
  };
  const throttleLever = buildLever(-0.04, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }));
  buildLever(0.04, coral).rotation.x = -0.5;

  return { scene, group, sun, panel: { ctx: canvas.getContext('2d'), texture }, yokes, throttleLever };
}

export function poseCockpitInterior(cockpit, sim, lights) {
  cockpit.group.position.copy(sim.position);
  cockpit.group.quaternion.copy(sim.quaternion);
  cockpit.sun.position.copy(sim.position).addScaledVector(lights.sunDirection, 50);
  cockpit.sun.target.position.copy(sim.position);
  cockpit.sun.color.setHex(lights.mood.sunColor);
  const c = sim.controls;
  for (const y of cockpit.yokes) {
    y.yoke.position.z = y.restZ + c.elevatorDeflection * 0.07;
    y.wheel.rotation.z = -c.aileronDeflection * 0.7;
  }
  cockpit.throttleLever.rotation.x = -0.6 + c.throttle * 1.1;
}
