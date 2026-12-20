// Glass-cockpit HUD painted on a 2D canvas over the 3D view: heading tape, speed and altitude
// tapes, flight-path marker, engine/fuel/damage cluster, mission banner, minimap, target
// brackets and the warnings that make a sortie tense.
import { UNITS, PALETTE } from './config.js';
import { clamp } from './rng.js';

const MONO = '"DejaVu Sans Mono", "Menlo", "Consolas", monospace';
const SANS = '"Segoe UI", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif';
const TAU = Math.PI * 2;

export function createHudCanvas(canvas) {
  return { canvas, ctx: canvas.getContext('2d'), width: 0, height: 0, scale: 1, messages: [], flash: 0 };
}

export function resizeHudCanvas(hud, width, height, pixelRatio) {
  hud.canvas.width = Math.round(width * pixelRatio);
  hud.canvas.height = Math.round(height * pixelRatio);
  hud.canvas.style.width = width + 'px';
  hud.canvas.style.height = height + 'px';
  hud.width = width;
  hud.height = height;
  hud.pixelRatio = pixelRatio;
  hud.scale = clamp(Math.min(width / 1280, height / 720), 0.6, 1.6);
}

export function postHudMessage(hud, text, colour = PALETTE.hudCyan, seconds = 2.6) {
  hud.messages.push({ text, colour, life: seconds, total: seconds });
  if (hud.messages.length > 3) hud.messages.shift();
}

function glassPanel(ctx, x, y, w, h, radius = 10) {
  ctx.save();
  ctx.fillStyle = PALETTE.hudGlass;
  ctx.strokeStyle = 'rgba(120,230,255,0.35)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function glowText(ctx, text, x, y, font, colour, align = 'center', glow = 8) {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.shadowColor = colour;
  ctx.shadowBlur = glow;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
}

function formatThousands(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function drawHeadingTape(ctx, cx, y, width, heading, targetBearing) {
  const h = 46;
  glassPanel(ctx, cx - width / 2, y, width, h, 9);
  ctx.save();
  ctx.beginPath(); ctx.rect(cx - width / 2 + 4, y, width - 8, h); ctx.clip();
  const pxPerDeg = width / 70;
  ctx.strokeStyle = 'rgba(220,250,255,0.85)';
  ctx.fillStyle = 'rgba(220,250,255,0.92)';
  ctx.textAlign = 'center';
  for (let d = Math.floor((heading - 40) / 5) * 5; d <= heading + 40; d += 5) {
    const x = cx + (d - heading) * pxPerDeg;
    const norm = ((d % 360) + 360) % 360;
    const major = norm % 10 === 0;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x, y + h - 4); ctx.lineTo(x, y + h - (major ? 14 : 8)); ctx.stroke();
    if (norm % 30 === 0) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] ?? String(norm).padStart(3, '0');
      ctx.font = `bold 14px ${MONO}`;
      ctx.fillStyle = label.length === 1 ? PALETTE.hudAmber : 'rgba(220,250,255,0.92)';
      ctx.fillText(label, x, y + 20);
    }
  }
  if (targetBearing !== null) {
    let delta = ((targetBearing - heading + 540) % 360) - 180;
    delta = clamp(delta, -34, 34);
    const tx = cx + delta * pxPerDeg;
    ctx.fillStyle = '#ff6ad5';
    ctx.shadowColor = '#ff6ad5';
    ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(tx, y + h - 2); ctx.lineTo(tx - 7, y + h - 12); ctx.lineTo(tx + 7, y + h - 12); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(4,10,16,0.92)';
  ctx.strokeStyle = PALETTE.hudCyan;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(cx - 34, y + h - 4, 68, 28, 6); ctx.fill(); ctx.stroke();
  glowText(ctx, String(Math.round(heading) % 360).padStart(3, '0') + '°', cx, y + h + 16, `bold 19px ${MONO}`, PALETTE.hudCyan);
}

function drawVerticalTape(ctx, x, cy, w, h, value, step, labelEvery, unit, title, options = {}) {
  glassPanel(ctx, x, cy - h / 2, w, h, 9);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, cy - h / 2 + 3, w, h - 6); ctx.clip();
  const pxPerUnit = h / (step * 12);
  if (options.redBelow !== undefined && value - step * 6 < options.redBelow) {
    const yTop = cy - (options.redBelow - value) * pxPerUnit;
    ctx.fillStyle = 'rgba(255,70,60,0.55)';
    const bandX = options.side === 'left' ? x + w - 7 : x + 2;
    ctx.fillRect(bandX, yTop, 5, cy + h / 2 - yTop);
  }
  ctx.strokeStyle = 'rgba(220,250,255,0.8)';
  ctx.fillStyle = 'rgba(220,250,255,0.9)';
  ctx.font = `bold 14px ${MONO}`;
  ctx.textAlign = options.side === 'left' ? 'right' : 'left';
  const start = Math.floor((value - step * 7) / step) * step;
  for (let v = start; v <= value + step * 7; v += step) {
    if (v < 0 && options.clampZero) continue;
    const ty = cy - (v - value) * pxPerUnit;
    const major = Math.round(v / step) % labelEvery === 0;
    ctx.lineWidth = major ? 2 : 1;
    const tickX = options.side === 'left' ? x + w - 4 : x + 4;
    const dir = options.side === 'left' ? -1 : 1;
    ctx.beginPath(); ctx.moveTo(tickX, ty); ctx.lineTo(tickX + dir * (major ? 12 : 6), ty); ctx.stroke();
    const labelFits = ty > cy - h / 2 + 14 && ty < cy + h / 2 - 8;
    if (major && labelFits) ctx.fillText(formatThousands(v), options.side === 'left' ? x + w - 20 : x + 20, ty + 5);
  }
  ctx.restore();
  const boxW = w + 18, boxX = options.side === 'left' ? x - 6 : x - 12;
  ctx.fillStyle = 'rgba(4,10,16,0.94)';
  ctx.strokeStyle = options.alert ? PALETTE.hudRed : PALETTE.hudCyan;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(boxX, cy - 19, boxW, 38, 7); ctx.fill(); ctx.stroke();
  glowText(ctx, formatThousands(Math.max(options.clampZero ? 0 : -1e9, value)), boxX + boxW / 2, cy + 8, `bold 23px ${MONO}`, options.alert ? PALETTE.hudRed : '#ffffff', 'center', 6);
  glassPanel(ctx, x + w / 2 - 44, cy - h / 2 - 28, 88, 22, 6);
  glowText(ctx, title, x + w / 2, cy - h / 2 - 12, `bold 12px ${SANS}`, PALETTE.hudAmber, 'center', 0);
  glassPanel(ctx, x + w / 2 - 30, cy + h / 2 + 5, 60, 20, 6);
  glowText(ctx, unit, x + w / 2, cy + h / 2 + 19, `bold 11px ${SANS}`, 'rgba(210,240,250,0.95)', 'center', 0);
}

function drawVerticalSpeedBar(ctx, x, cy, h, fpm) {
  glassPanel(ctx, x, cy - h / 2, 16, h, 6);
  const v = clamp(fpm / 2000, -1, 1);
  ctx.fillStyle = v >= 0 ? PALETTE.hudGreen : PALETTE.hudAmber;
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = 8;
  ctx.fillRect(x + 4, v >= 0 ? cy - v * h / 2 : cy, 8, Math.abs(v) * h / 2);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(220,250,255,0.9)';
  ctx.fillRect(x + 1, cy - 1, 14, 2);
  glowText(ctx, (fpm >= 0 ? '+' : '') + formatThousands(Math.round(fpm / 10) * 10), x + 8, cy + h / 2 + 18, `bold 12px ${MONO}`, v >= 0 ? PALETTE.hudGreen : PALETTE.hudAmber, 'center', 0);
}

function drawFlightPathMarker(ctx, point) {
  if (!point) return;
  const { x, y } = point;
  ctx.strokeStyle = PALETTE.hudGreen;
  ctx.shadowColor = PALETTE.hudGreen;
  ctx.shadowBlur = 8;
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 22, y); ctx.lineTo(x - 8, y);
  ctx.moveTo(x + 8, y); ctx.lineTo(x + 22, y);
  ctx.moveTo(x, y - 8); ctx.lineTo(x, y - 16);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function drawArcGauge(ctx, x, y, r, fraction, label, valueText, colour) {
  const start = Math.PI * 0.75, sweep = Math.PI * 1.5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.13)';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(x, y, r, start, start + sweep); ctx.stroke();
  ctx.strokeStyle = colour;
  ctx.shadowColor = colour;
  ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(x, y, r, start, start + sweep * clamp(fraction, 0, 1)); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineCap = 'butt';
  glowText(ctx, valueText, x, y + 6, `bold 17px ${MONO}`, '#ffffff', 'center', 4);
  glowText(ctx, label, x, y + r + 4, `bold 10px ${SANS}`, 'rgba(200,235,245,0.85)', 'center', 0);
}

function drawAttitudeBall(ctx, x, y, r, pitch, bank) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-THREE.MathUtils.degToRad(bank));
  const shift = clamp(pitch, -40, 40) * r / 30;
  ctx.fillStyle = '#2b78c2';
  ctx.fillRect(-r * 2, -r * 2 + shift, r * 4, r * 2);
  ctx.fillStyle = '#8a5a2e';
  ctx.fillRect(-r * 2, shift, r * 4, r * 2);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-r, shift); ctx.lineTo(r, shift); ctx.stroke();
  for (const p of [-10, 10]) {
    ctx.beginPath(); ctx.moveTo(-r * 0.3, shift - p * r / 30); ctx.lineTo(r * 0.3, shift - p * r / 30); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = PALETTE.hudAmber;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x - r * 0.6, y); ctx.lineTo(x - r * 0.2, y); ctx.moveTo(x + r * 0.2, y); ctx.lineTo(x + r * 0.6, y); ctx.stroke();
  ctx.strokeStyle = 'rgba(120,230,255,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
}

function drawStatusBar(ctx, x, y, w, label, fraction, colour, text) {
  glowText(ctx, label, x, y - 4, `bold 10px ${SANS}`, 'rgba(200,235,245,0.85)', 'left', 0);
  glowText(ctx, text, x + w, y - 4, `bold 12px ${MONO}`, colour, 'right', 0);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x, y, w, 7);
  ctx.fillStyle = colour;
  ctx.shadowColor = colour;
  ctx.shadowBlur = 8;
  ctx.fillRect(x, y, w * clamp(fraction, 0, 1), 7);
  ctx.shadowBlur = 0;
}

export function drawEngineCluster(ctx, cx, y, sim) {
  const w = 600, h = 96;
  glassPanel(ctx, cx - w / 2, y, w, h, 12);
  const c = sim.controls;
  drawAttitudeBall(ctx, cx - 248, y + 48, 36, sim.pitch, sim.bank);
  drawArcGauge(ctx, cx - 160, y + 46, 30, c.throttle, 'THROTTLE', `${Math.round(c.throttle * 100)}%`, PALETTE.hudCyan);
  const rpmColour = sim.engine.running ? (sim.engine.rpm > 2650 ? PALETTE.hudAmber : PALETTE.hudGreen) : PALETTE.hudRed;
  drawArcGauge(ctx, cx - 82, y + 46, 30, sim.engine.rpm / 2800, 'RPM', String(Math.round(sim.engine.rpm / 10) * 10), rpmColour);
  const fuelColour = sim.fuel < 0.15 ? PALETTE.hudRed : sim.fuel < 0.3 ? PALETTE.hudAmber : PALETTE.hudCyan;
  drawStatusBar(ctx, cx - 30, y + 32, 150, 'FUEL', sim.fuel, fuelColour, `${Math.round(sim.fuel * 100)}%`);
  const damageColour = sim.damage > 60 ? PALETTE.hudRed : sim.damage > 25 ? PALETTE.hudAmber : PALETTE.hudGreen;
  drawStatusBar(ctx, cx - 30, y + 70, 150, 'AIRFRAME', 1 - sim.damage / 100, damageColour, `${Math.round(100 - sim.damage)}%`);
  const chip = (label, on, x, yy, colour) => {
    ctx.fillStyle = on ? colour : 'rgba(255,255,255,0.08)';
    ctx.shadowColor = colour;
    ctx.shadowBlur = on ? 10 : 0;
    ctx.beginPath(); ctx.roundRect(x, yy, 66, 22, 5); ctx.fill();
    ctx.shadowBlur = 0;
    glowText(ctx, label, x + 33, yy + 15, `bold 11px ${SANS}`, on ? '#04121a' : 'rgba(200,235,245,0.6)', 'center', 0);
  };
  chip(c.gearDown ? 'GEAR DN' : 'GEAR UP', true, cx + 140, y + 14, c.gearDown ? PALETTE.hudGreen : PALETTE.hudCyan);
  chip(`FLAP ${[0, 15, 30][c.flaps]}`, c.flaps > 0, cx + 214, y + 14, PALETTE.hudCyan);
  chip(sim.engine.running ? 'ENG RUN' : sim.engine.starting > 0 ? 'CRANK' : 'ENG OFF', sim.engine.running, cx + 140, y + 42, sim.engine.running ? PALETTE.hudGreen : PALETTE.hudRed);
  chip(c.brake ? 'BRAKE' : 'LIGHT', c.brake || c.landingLight, cx + 214, y + 42, PALETTE.hudAmber);
  glowText(ctx, `G ${sim.gLoad.toFixed(1)}`, cx + 173, y + 84, `bold 13px ${MONO}`, Math.abs(sim.gLoad) > 3 ? PALETTE.hudAmber : 'rgba(200,235,245,0.9)', 'center', 0);
  glowText(ctx, `AGL ${formatThousands(Math.max(0, sim.agl * UNITS.feet))}`, cx + 247, y + 84, `bold 13px ${MONO}`, 'rgba(200,235,245,0.9)', 'center', 0);
}

export function drawMissionBanner(ctx, x, y, banner) {
  if (!banner) return;
  ctx.font = `600 16px ${SANS}`;
  const objectiveWidth = ctx.measureText(banner.objective).width;
  ctx.font = `13px ${SANS}`;
  const detailWidth = banner.detail ? ctx.measureText(banner.detail).width : 0;
  const w = Math.max(330, Math.ceil(Math.max(objectiveWidth, detailWidth)) + 40), h = banner.progress ? 104 : 84;
  glassPanel(ctx, x, y, w, h, 10);
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.fillRect(x, y + 10, 4, h - 20);
  glowText(ctx, banner.title.toUpperCase(), x + 18, y + 24, `bold 13px ${SANS}`, PALETTE.hudAmber, 'left', 0);
  glowText(ctx, banner.objective, x + 18, y + 48, `600 16px ${SANS}`, '#ffffff', 'left', 0);
  if (banner.timer) glowText(ctx, banner.timer, x + w - 16, y + 24, `bold 18px ${MONO}`, PALETTE.hudCyan, 'right', 6);
  if (banner.detail) glowText(ctx, banner.detail, x + 18, y + 72, `13px ${SANS}`, 'rgba(200,235,245,0.9)', 'left', 0);
  if (banner.progress) {
    const { done, total } = banner.progress;
    for (let i = 0; i < total; i++) {
      ctx.fillStyle = i < done ? PALETTE.hudCyan : 'rgba(255,255,255,0.16)';
      ctx.shadowColor = PALETTE.hudCyan;
      ctx.shadowBlur = i < done ? 6 : 0;
      ctx.fillRect(x + 18 + i * ((w - 36) / total), y + 86, (w - 36) / total - 4, 6);
    }
    ctx.shadowBlur = 0;
  }
}

export function drawMinimap(ctx, cx, cy, r, sim, chart, target, wind) {
  ctx.save();
  ctx.fillStyle = 'rgba(4,14,22,0.75)';
  ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
  const metresPerPixel = 3200 / r;
  ctx.translate(cx, cy);
  ctx.rotate(-THREE.MathUtils.degToRad(sim.heading));
  const zoom = 9000 / chart.width / metresPerPixel;
  const px = (sim.position.x + 4500) / 9000 * chart.width, pz = (sim.position.z + 4500) / 9000 * chart.height;
  ctx.globalAlpha = 0.95;
  ctx.drawImage(chart, -px * zoom, -pz * zoom, chart.width * zoom, chart.height * zoom);
  ctx.globalAlpha = 1;
  if (target) {
    const tx = (target.x - sim.position.x) / metresPerPixel, tz = (target.z - sim.position.z) / metresPerPixel;
    const d = Math.hypot(tx, tz);
    const k = d > r - 8 ? (r - 8) / d : 1;
    ctx.strokeStyle = 'rgba(255,106,213,0.7)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(tx * k, tz * k); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff6ad5';
    ctx.shadowColor = '#ff6ad5';
    ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(tx * k, tz * k, 6, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = PALETTE.hudAmber;
  ctx.font = `bold 13px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText('N', 0, -r + 16);
  ctx.restore();
  ctx.strokeStyle = 'rgba(120,230,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = PALETTE.hudCyan;
  ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(cx, cy - 10); ctx.lineTo(cx - 7, cy + 8); ctx.lineTo(cx, cy + 4); ctx.lineTo(cx + 7, cy + 8); ctx.fill();
  ctx.shadowBlur = 0;
  glassPanel(ctx, cx - r - 6, cy + r + 12, (r + 6) * 2, target ? 46 : 26, 8);
  if (wind) glowText(ctx, `WIND ${String(wind.fromDeg).padStart(3, '0')}°/${wind.knots}KT`, cx, cy + r + 30, `bold 12px ${MONO}`, 'rgba(210,240,250,0.95)', 'center', 0);
  if (target) {
    ctx.font = `bold 12px ${MONO}`;
    let label = `${target.label} ${(target.distance / 1000).toFixed(1)}km`;
    while (ctx.measureText(label).width > r * 2 && label.includes(' ')) label = label.replace(/^\S+ /, '');
    glowText(ctx, label, cx, cy + r + 48, `bold 12px ${MONO}`, '#ffaaee', 'center', 3);
  }
}

function drawTargetBrackets(ctx, hud, target) {
  if (!target || !target.screen) return;
  const { x, y, onScreen, angle } = target.screen;
  ctx.strokeStyle = '#ff6ad5';
  ctx.fillStyle = '#ff6ad5';
  ctx.shadowColor = '#ff6ad5';
  ctx.shadowBlur = 10;
  ctx.lineWidth = 2.5;
  if (onScreen) {
    const s = clamp(target.screen.size ?? 26, 18, 70);
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(x + sx * s, y + sy * (s - 10));
      ctx.lineTo(x + sx * s, y + sy * s);
      ctx.lineTo(x + sx * (s - 10), y + sy * s);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    const label = `${target.label} · ${target.distance > 950 ? (target.distance / 1000).toFixed(1) + ' km' : Math.round(target.distance) + ' m'}`;
    ctx.font = `bold 14px ${MONO}`;
    const lw = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(6,12,20,0.7)';
    ctx.beginPath(); ctx.roundRect(x - lw / 2, y - s - 30, lw, 24, 6); ctx.fill();
    glowText(ctx, label, x, y - s - 13, `bold 14px ${MONO}`, '#ffc2f0', 'center', 4);
  } else {
    const margin = 70;
    const ex = clamp(hud.width / 2 + Math.cos(angle) * hud.width, margin, hud.width - margin);
    const ey = clamp(hud.height / 2 + Math.sin(angle) * hud.height, margin + 40, hud.height - margin - 110);
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(angle);
    ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -13); ctx.lineTo(-4, 0); ctx.lineTo(-10, 13); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.shadowBlur = 0;
    glowText(ctx, `${(target.distance / 1000).toFixed(1)} km`, ex, ey + 32, `bold 13px ${MONO}`, '#ffb3ee', 'center', 4);
  }
  ctx.shadowBlur = 0;
}

export function collectCockpitWarnings(sim, terrainAhead) {
  const warnings = [];
  if (sim.crashed) return warnings;
  if (sim.stallWarning) warnings.push(['STALL', PALETTE.hudRed]);
  if (terrainAhead && !sim.onGround) warnings.push(['PULL UP', PALETTE.hudRed]);
  if (!sim.engine.running && !sim.onGround) warnings.push([sim.fuel <= 0 ? 'ENGINE OUT · NO FUEL' : 'ENGINE OFF · PRESS I', PALETTE.hudRed]);
  const lowAndSlow = !sim.onGround && sim.agl < 110 && sim.verticalSpeed < -0.5 && sim.airspeed < 48;
  if (lowAndSlow && sim.surface === 'water' && sim.controls.gearDown) warnings.push(['GEAR DOWN OVER WATER', PALETTE.hudAmber]);
  if (lowAndSlow && sim.surface === 'runway' && !sim.controls.gearDown) warnings.push(['GEAR UP · RUNWAY', PALETTE.hudAmber]);
  if (sim.fuel < 0.15 && sim.fuel > 0) warnings.push(['LOW FUEL', PALETTE.hudAmber]);
  if (sim.airspeed > 88) warnings.push(['OVERSPEED', PALETTE.hudAmber]);
  if (sim.damage > 60) warnings.push(['AIRFRAME DAMAGE', PALETTE.hudRed]);
  return warnings;
}

function drawWarnings(ctx, cx, y, warnings, time) {
  warnings.slice(0, 3).forEach(([text, colour], i) => {
    const on = Math.floor(time * 3) % 2 === 0 || colour !== PALETTE.hudRed;
    ctx.font = `bold 18px ${SANS}`;
    const w = ctx.measureText(text).width + 34;
    ctx.fillStyle = on ? colour : 'rgba(0,0,0,0.55)';
    ctx.globalAlpha = on ? 0.9 : 0.8;
    ctx.beginPath(); ctx.roundRect(cx - w / 2, y + i * 38, w, 30, 6); ctx.fill();
    ctx.globalAlpha = 1;
    glowText(ctx, text, cx, y + i * 38 + 22, `bold 18px ${SANS}`, on ? '#1a0500' : colour, 'center', 0);
  });
}

function drawMessages(ctx, hud, width, height, dt) {
  hud.messages = hud.messages.filter((m) => (m.life -= dt) > 0);
  hud.messages.forEach((m, i) => {
    const alpha = clamp(m.life / 0.5, 0, 1) * clamp((m.total - m.life) / 0.25, 0, 1);
    ctx.globalAlpha = alpha;
    glowText(ctx, m.text, width / 2, height * 0.3 + i * 34, `bold 24px ${SANS}`, m.colour, 'center', 12);
    ctx.globalAlpha = 1;
  });
}

// A coaching card for first-time pilots, under the heading tape.
function drawFirstFlightTip(ctx, cx, y, text) {
  ctx.font = `600 16px ${SANS}`;
  const w = ctx.measureText(text).width + 74;
  glassPanel(ctx, cx - w / 2, y, w, 38, 10);
  ctx.fillStyle = PALETTE.hudCyan;
  ctx.beginPath(); ctx.roundRect(cx - w / 2 + 10, y + 9, 36, 20, 5); ctx.fill();
  glowText(ctx, 'TIP', cx - w / 2 + 28, y + 24, `bold 11px ${SANS}`, '#04121a', 'center', 0);
  glowText(ctx, text, cx - w / 2 + 56, y + 25, `600 16px ${SANS}`, '#ffffff', 'left', 0);
}

// Darkens the frame edges a touch so the eye settles on the aircraft and the horizon.
function drawCinematicVignette(ctx, width, height) {
  const g = ctx.createRadialGradient(width / 2, height * 0.48, Math.min(width, height) * 0.38, width / 2, height * 0.48, Math.hypot(width, height) * 0.62);
  g.addColorStop(0, 'rgba(20,8,16,0)');
  g.addColorStop(1, 'rgba(20,8,16,0.46)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
}

export function drawFlightHud(hud, view, dt) {
  const { ctx } = hud;
  const s = hud.scale;
  ctx.setTransform(hud.pixelRatio, 0, 0, hud.pixelRatio, 0, 0);
  ctx.clearRect(0, 0, hud.width, hud.height);
  if (!view.visible) return;
  drawCinematicVignette(ctx, hud.width, hud.height);
  const { sim } = view;
  const W = hud.width / s, H = hud.height / s;
  ctx.setTransform(hud.pixelRatio * s, 0, 0, hud.pixelRatio * s, 0, 0);
  const scaledHud = { width: W, height: H };
  const knots = sim.airspeed * UNITS.knots;
  const feet = sim.position.y * UNITS.feet;
  drawHeadingTape(ctx, W / 2, 14, 440, sim.heading, view.target ? view.target.bearing : null);
  if (view.cameraMode === 'cockpit') {
    glassPanel(ctx, W / 2 - 196, 66, 128, 40, 8);
    glowText(ctx, `${Math.round(knots)}`, W / 2 - 140, 94, `bold 24px ${MONO}`, '#ffffff', 'center', 6);
    glowText(ctx, 'KT', W / 2 - 76, 93, `bold 12px ${SANS}`, PALETTE.hudAmber, 'right', 0);
    glassPanel(ctx, W / 2 + 68, 66, 128, 40, 8);
    glowText(ctx, formatThousands(feet), W / 2 + 122, 94, `bold 24px ${MONO}`, '#ffffff', 'center', 6);
    glowText(ctx, 'FT', W / 2 + 190, 93, `bold 12px ${SANS}`, PALETTE.hudAmber, 'right', 0);
  } else {
    drawVerticalTape(ctx, 34, H * 0.58, 86, 250, knots, 5, 2, 'KNOTS', 'AIRSPEED', { side: 'left', clampZero: true, redBelow: 52, alert: sim.stallWarning });
    drawVerticalTape(ctx, W - 150, H * 0.58, 94, 250, feet, 50, 2, 'FEET', 'ALTITUDE', { side: 'right', clampZero: true });
    drawVerticalSpeedBar(ctx, W - 44, H * 0.58, 180, sim.verticalSpeed * UNITS.fpm);
    drawFlightPathMarker(ctx, view.flightPathPoint && { x: view.flightPathPoint.x / s, y: view.flightPathPoint.y / s });
    drawEngineCluster(ctx, 320, H - 101, sim); // bottom-left, clear of the aircraft in the chase view
  }
  if (view.target && view.target.screen) {
    const t = { ...view.target, screen: { ...view.target.screen, x: view.target.screen.x / s, y: view.target.screen.y / s } };
    drawTargetBrackets(ctx, scaledHud, t);
  }
  drawMissionBanner(ctx, 20, 16, view.banner);
  drawMinimap(ctx, W - 112, 112, 88, sim, view.chart, view.target, view.wind);
  drawWarnings(ctx, W / 2, view.cameraMode === 'cockpit' ? 118 : 96, view.warnings, view.time);
  drawMessages(ctx, hud, W, H, dt);
  if (view.tip) drawFirstFlightTip(ctx, W / 2, view.cameraMode === 'cockpit' ? 170 : 150, view.tip);
  if (view.hint && view.cameraMode !== 'cockpit') glowText(ctx, view.hint, W - 20, H - 16, `12px ${SANS}`, 'rgba(220,240,250,0.75)', 'right', 0);
}
