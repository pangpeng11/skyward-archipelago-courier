// The Kittiwake K-2: a high-wing amphibian built from lofted sections and extruded airfoils.
// Ailerons, flaps, elevator and rudder hinge with the controls; wheels drop out of the floats.
import { createGlowLights } from './glow-lights.js';

const CREAM = [0.95, 0.92, 0.85];
const CORAL = [0.86, 0.32, 0.22];
const TEAL = [0.09, 0.34, 0.4];
const NAVY = [0.1, 0.13, 0.19];

// Joins a list of cross-sections (z, half width, half height, centre y) into a smooth skin.
function loftFuselageSections(sections, radial, paint) {
  const positions = [], colours = [], indices = [];
  const squareness = 2.6;
  sections.forEach((sec, si) => {
    for (let r = 0; r < radial; r++) {
      const a = r / radial * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const x = sec.hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / squareness);
      const yn = Math.sign(s) * Math.pow(Math.abs(s), 2 / squareness);
      positions.push(x, sec.cy + sec.hh * yn, sec.z);
      colours.push(...paint(yn, sec.z, si, x));
    }
  });
  for (let si = 0; si < sections.length - 1; si++) {
    for (let r = 0; r < radial; r++) {
      const a = si * radial + r, b = si * radial + (r + 1) % radial;
      const c = a + radial, d = b + radial;
      indices.push(a, b, c, b, d, c);
    }
  }
  const capEnd = (si, flip) => {
    const centre = positions.length / 3;
    const sec = sections[si];
    positions.push(0, sec.cy, sec.z);
    colours.push(...paint(0, sec.z, si, 0));
    for (let r = 0; r < radial; r++) {
      const a = si * radial + r, b = si * radial + (r + 1) % radial;
      if (flip) indices.push(centre, b, a); else indices.push(centre, a, b);
    }
  };
  capEnd(0, false);
  capEnd(sections.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function paintFuselageLivery(yn, z, si, x) {
  if (z < -3.35) return NAVY;                         // engine cowling
  const stripeCentre = 0.02 + Math.max(0, z - 1.5) * 0.09;
  if (Math.abs(yn - stripeCentre) < 0.11) return CORAL;
  if (Math.abs(yn - stripeCentre - 0.16) < 0.03) return NAVY;
  if (yn < -0.42) return TEAL;
  const seam = [-3.3, 0.55, 2.0].some((s) => Math.abs(z - s) < 0.05) ? 0.85 : 1;
  return CREAM.map((v) => v * seam);
}

function extrudeAirfoil(chord, thickness, span, { trailingOnly = false } = {}) {
  const shape = new THREE.Shape();
  const steps = 10;
  const upper = [], lower = [];
  for (let i = 0; i <= steps; i++) {
    const x = i / steps;
    const t = trailingOnly ? (1 - x) * 0.5 + 0.05 : 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    upper.push([-x * chord, t * thickness * chord * (trailingOnly ? 1 : 1.15) + (trailingOnly ? 0 : x * (1 - x) * 0.05 * chord)]);
    lower.push([-x * chord, -t * thickness * chord * 0.6]);
  }
  shape.moveTo(upper[0][0], upper[0][1]);
  upper.slice(1).forEach(([u, v]) => shape.lineTo(u, v));
  lower.reverse().forEach(([u, v]) => shape.lineTo(u, v));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, curveSegments: 2 });
  g.rotateY(Math.PI / 2); // span along +x, chord running aft along +z
  return g;
}

function cylinderBetween(from, to, radius, material) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, dir.length(), 6), material);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function paintPropellerBlurTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  g.addColorStop(0, 'rgba(40,40,46,0.0)');
  g.addColorStop(0.2, 'rgba(40,40,46,0.35)');
  g.addColorStop(0.86, 'rgba(60,60,66,0.22)');
  g.addColorStop(0.9, 'rgba(255,210,60,0.55)');
  g.addColorStop(0.97, 'rgba(255,210,60,0.2)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function paintCabinDoorPanel() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 224;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = 'rgba(30,36,48,0.75)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(18, 12, 220, 200, 22);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(18, 120); ctx.lineTo(238, 120); ctx.stroke();
  ctx.fillStyle = 'rgba(30,36,48,0.8)';
  ctx.fillRect(196, 132, 30, 9);
  ctx.fillStyle = 'rgba(30,36,48,0.45)';
  for (let x = 30; x < 230; x += 16) { ctx.beginPath(); ctx.arc(x, 4, 2.2, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, 220, 2.2, 0, Math.PI * 2); ctx.fill(); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function paintRegistrationDecal(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1a2230';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildFloatPontoon(material) {
  const sections = [];
  for (const [z, hw, hh, cy] of [[-3.7, 0.04, 0.05, -1.5], [-3.4, 0.22, 0.2, -1.62], [-2.8, 0.4, 0.27, -1.72], [-1.2, 0.44, 0.27, -1.74], [0.6, 0.42, 0.26, -1.74], [1.9, 0.3, 0.2, -1.68], [3.0, 0.08, 0.06, -1.6]]) {
    sections.push({ z, hw, hh, cy });
  }
  const g = loftFuselageSections(sections, 10, (yn) => (yn < -0.25 ? NAVY : yn > 0.55 ? CREAM : CORAL));
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true;
  return mesh;
}

// Golden rim light on the paintwork: strongest on edges that face the low sun or sit against it.
function addSunRimGlow(material, rim) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimSunDirection = rim.sunDirection;
    shader.uniforms.rimColour = rim.colour;
    shader.uniforms.rimStrength = rim.strength;
    shader.fragmentShader = 'uniform vec3 rimSunDirection;\nuniform vec3 rimColour;\nuniform float rimStrength;\n' + shader.fragmentShader.replace('#include <tonemapping_fragment>', `
      vec3 rimSunView = normalize((viewMatrix * vec4(rimSunDirection, 0.0)).xyz);
      float rimFresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
      float rimSunSide = clamp(dot(normal, rimSunView) * 0.6 + 0.55, 0.0, 1.0);
      float rimBacklit = 0.35 + clamp(-rimSunView.z, 0.0, 1.0) * 0.65;
      gl_FragColor.rgb += rimColour * rimFresnel * rimSunSide * rimBacklit * rimStrength;
      #include <tonemapping_fragment>`);
  };
  return material;
}

export function buildKittiwakeAircraft(envMap, sunDirection = new THREE.Vector3(0, 1, 0)) {
  const rim = { sunDirection: { value: sunDirection }, colour: { value: new THREE.Color(0xffb26a) }, strength: { value: 0.55 } };
  const root = new THREE.Group();
  root.name = 'kittiwake-k2';
  const paint = addSunRimGlow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.15, envMap, envMapIntensity: 1.0 }), rim);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.5, metalness: 0.4, envMap });
  const coralPaint = addSunRimGlow(new THREE.MeshStandardMaterial({ color: 0xe05a3c, roughness: 0.38, metalness: 0.1, envMap }), rim);
  const creamPaint = addSunRimGlow(new THREE.MeshStandardMaterial({ color: 0xf6efe0, roughness: 0.38, metalness: 0.1, envMap }), rim);
  const glass = new THREE.MeshStandardMaterial({ color: 0x23495a, roughness: 0.04, metalness: 0.9, envMap, envMapIntensity: 1.6, transparent: true, opacity: 0.62 });

  const fuselageSections = [
    { z: -4.25, hw: 0.48, hh: 0.46, cy: 0.0 }, { z: -3.9, hw: 0.62, hh: 0.6, cy: 0.01 }, { z: -3.3, hw: 0.69, hh: 0.64, cy: 0.02 },
    { z: -2.4, hw: 0.74, hh: 0.84, cy: 0.12 }, { z: -1.2, hw: 0.75, hh: 0.92, cy: 0.16 }, { z: 0.4, hw: 0.7, hh: 0.86, cy: 0.16 },
    { z: 1.8, hw: 0.56, hh: 0.66, cy: 0.22 }, { z: 3.3, hw: 0.4, hh: 0.48, cy: 0.33 }, { z: 4.8, hw: 0.24, hh: 0.33, cy: 0.46 },
    { z: 5.95, hw: 0.1, hh: 0.2, cy: 0.56 },
  ];
  const fuselage = new THREE.Mesh(loftFuselageSections(fuselageSections, 16, paintFuselageLivery), paint);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  root.add(fuselage);

  // Cabin glazing: a shell over the cabin top with frame posts.
  const glassSections = [
    { z: -2.95, hw: 0.73, hh: 0.74, cy: 0.06 }, { z: -2.05, hw: 0.775, hh: 0.92, cy: 0.13 }, { z: -0.9, hw: 0.77, hh: 0.95, cy: 0.16 }, { z: 0.15, hw: 0.74, hh: 0.9, cy: 0.16 },
  ];
  const glassGeometry = loftFuselageSections(glassSections, 16, () => [1, 1, 1]);
  const keep = [];
  const index = glassGeometry.getIndex();
  const gpos = glassGeometry.getAttribute('position');
  for (let i = 0; i < index.count; i += 3) {
    const ys = [0, 1, 2].map((k) => gpos.getY(index.getX(i + k)));
    if (Math.min(...ys) > 0.42) keep.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  glassGeometry.setIndex(keep);
  const canopy = new THREE.Mesh(glassGeometry, glass);
  canopy.renderOrder = 2;
  root.add(canopy);
  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.5 });
  for (const [from, to] of [
    [[0, 0.78, -2.72], [0, 1.08, -2.0]], [[0.7, 0.55, -2.4], [0.74, 1.0, -1.95]], [[-0.7, 0.55, -2.4], [-0.74, 1.0, -1.95]],
    [[0.76, 0.5, -0.75], [0.76, 1.06, -0.75]], [[-0.76, 0.5, -0.75], [-0.76, 1.06, -0.75]],
  ]) root.add(cylinderBetween(new THREE.Vector3(...from), new THREE.Vector3(...to), 0.035, frameMaterial));

  const pilot = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc58b62, roughness: 0.8 }));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2c3e66 }));
  const headset = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 6, 12, Math.PI), dark);
  headset.rotation.z = Math.PI / 2;
  headset.rotation.y = Math.PI / 2;
  cap.position.y = 0.03;
  pilot.add(head, cap, headset);
  pilot.position.set(-0.33, 0.62, -1.35);
  root.add(pilot);

  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.75, 14), new THREE.MeshStandardMaterial({ color: 0xd8553a, roughness: 0.3, metalness: 0.3, envMap }));
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.set(0, 0.05, -4.6);
  root.add(spinner);
  const propeller = new THREE.Group();
  propeller.position.set(0, 0.05, -4.45);
  propeller.name = 'propeller';
  const bladeGeometry = new THREE.BoxGeometry(0.2, 1.3, 0.05);
  bladeGeometry.translate(0, 0.72, 0);
  const bladeColours = [];
  const bpos = bladeGeometry.getAttribute('position');
  for (let i = 0; i < bpos.count; i++) bladeColours.push(...(bpos.getY(i) > 1.22 ? [1, 0.8, 0.15] : [0.08, 0.08, 0.1]));
  bladeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(bladeColours, 3));
  const bladeMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  for (let b = 0; b < 3; b++) {
    const blade = new THREE.Mesh(bladeGeometry, bladeMaterial);
    blade.rotation.z = b * Math.PI * 2 / 3;
    blade.rotation.y = 0.35;
    propeller.add(blade);
  }
  root.add(propeller);
  const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(1.42, 40), new THREE.MeshBasicMaterial({ map: paintPropellerBlurTexture(), transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  blurDisc.position.set(0, 0.05, -4.5);
  blurDisc.renderOrder = 3;
  blurDisc.name = 'blur-disc';
  root.add(blurDisc);
  for (const side of [-1, 1]) {
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.35, 6), dark);
    exhaust.rotation.x = Math.PI / 2 + 0.4;
    exhaust.position.set(side * 0.6, -0.35, -3.2);
    root.add(exhaust);
  }

  // High wing with dihedral, flaps inboard and ailerons outboard.
  const wingChord = 1.5, surfaceChord = 0.42, wingY = 1.0, wingLeadZ = -2.05;
  const ailerons = [], flaps = [];
  for (const side of [-1, 1]) {
    const half = new THREE.Group();
    half.position.set(side * 0.2, wingY, wingLeadZ);
    half.rotation.z = side * 0.035;
    const panel = new THREE.Mesh(extrudeAirfoil(wingChord, 0.15, 6.8), creamPaint);
    if (side < 0) panel.scale.x = -1;
    panel.castShadow = true;
    half.add(panel);
    const tipBand = new THREE.Mesh(extrudeAirfoil(wingChord + surfaceChord, 0.13, 0.9), coralPaint);
    tipBand.position.x = side * 5.95;
    if (side < 0) tipBand.scale.x = -1;
    half.add(tipBand);
    const makeSurface = (start, span, list, material) => {
      const hinge = new THREE.Group();
      hinge.position.set(side * start, 0.02, wingChord);
      const surface = new THREE.Mesh(extrudeAirfoil(surfaceChord, 0.18, span, { trailingOnly: true }), material);
      surface.position.z = 0.0;
      if (side < 0) surface.scale.x = -1;
      surface.castShadow = true;
      hinge.add(surface);
      half.add(hinge);
      list.push(hinge);
    };
    makeSurface(0.4, 3.3, flaps, creamPaint);
    makeSurface(3.8, 2.15, ailerons, coralPaint);
    root.add(half);
    const strutFrom = new THREE.Vector3(side * 0.66, -0.42, -1.05);
    root.add(cylinderBetween(strutFrom, new THREE.Vector3(side * 3.0, wingY + side * side * 0.1, -1.55), 0.05, dark));
    root.add(cylinderBetween(strutFrom, new THREE.Vector3(side * 3.0, wingY + 0.1, -0.75), 0.05, dark));
  }
  ailerons.sort((a, b) => a.position.x - b.position.x);
  flaps.sort((a, b) => a.position.x - b.position.x);

  // Tail feathers.
  const stabiliser = new THREE.Group();
  stabiliser.position.set(0, 0.55, 4.75);
  const elevatorHinge = new THREE.Group();
  for (const side of [-1, 1]) {
    const tail = new THREE.Mesh(extrudeAirfoil(0.8, 0.1, 2.3), creamPaint);
    tail.position.x = side > 0 ? 0 : 0;
    if (side < 0) tail.scale.x = -1;
    tail.castShadow = true;
    stabiliser.add(tail);
    const elevatorPart = new THREE.Mesh(extrudeAirfoil(0.42, 0.16, 2.2, { trailingOnly: true }), coralPaint);
    if (side < 0) elevatorPart.scale.x = -1;
    elevatorHinge.add(elevatorPart);
  }
  elevatorHinge.position.z = 0.8;
  stabiliser.add(elevatorHinge);
  root.add(stabiliser);
  const finShape = new THREE.Shape();
  finShape.moveTo(3.7, 0.55); finShape.lineTo(5.65, 0.6); finShape.lineTo(5.55, 2.3); finShape.lineTo(5.0, 2.35); finShape.closePath();
  const finGeometry = new THREE.ExtrudeGeometry(finShape, { depth: 0.12, bevelEnabled: false });
  finGeometry.rotateY(-Math.PI / 2);
  finGeometry.translate(0.06, 0, 0);
  const fin = new THREE.Mesh(finGeometry, coralPaint);
  fin.castShadow = true;
  root.add(fin);
  const rudderHinge = new THREE.Group();
  rudderHinge.position.set(0, 0, 5.62);
  const rudderShape = new THREE.Shape();
  rudderShape.moveTo(0, 0.45); rudderShape.lineTo(0.55, 0.5); rudderShape.lineTo(0.45, 2.3); rudderShape.lineTo(0, 2.3); rudderShape.closePath();
  const rudderGeometry = new THREE.ExtrudeGeometry(rudderShape, { depth: 0.1, bevelEnabled: false });
  rudderGeometry.rotateY(-Math.PI / 2);
  rudderGeometry.translate(0.05, 0, 0);
  const rudder = new THREE.Mesh(rudderGeometry, creamPaint);
  rudderHinge.add(rudder);
  const rudderStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.35, 0.5), new THREE.MeshStandardMaterial({ color: 0x18303e }));
  rudderStripe.position.set(0, 1.55, 0.25);
  rudderHinge.add(rudderStripe);
  root.add(rudderHinge);

  for (const side of [-1, 1]) {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), new THREE.MeshStandardMaterial({ map: paintRegistrationDecal('K2-SKY'), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
    decal.position.set(side * 0.47, 0.58, 2.65);
    decal.rotation.y = side * (Math.PI / 2 - 0.1);
    root.add(decal);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.86), new THREE.MeshStandardMaterial({ map: paintCabinDoorPanel(), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
    door.position.set(side * 0.762, 0.05, -0.95);
    door.rotation.y = side * Math.PI / 2;
    root.add(door);
  }
  const antenna = cylinderBetween(new THREE.Vector3(0, 1.22, -0.6), new THREE.Vector3(0, 1.62, -0.35), 0.02, dark);
  const pitot = cylinderBetween(new THREE.Vector3(-4.6, 0.86, -2.2), new THREE.Vector3(-4.6, 0.86, -2.75), 0.025, dark);
  root.add(antenna, pitot);
  for (const side of [-1, 1]) {
    const waterRudder = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.26), dark);
    waterRudder.position.set(side * 1.4, -1.82, 3.05);
    root.add(waterRudder);
  }

  // Floats with retractable wheels.
  const floatMaterial = addSunRimGlow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, envMap }), rim);
  const wheels = [];
  const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
  const wheelGeometry = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 12);
  wheelGeometry.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const pontoon = buildFloatPontoon(floatMaterial);
    pontoon.position.x = side * 1.4;
    root.add(pontoon);
    for (const [fz, wz] of [[-2.2, -1.3], [0.6, 0.0]]) {
      root.add(cylinderBetween(new THREE.Vector3(side * 1.4, -1.5, fz), new THREE.Vector3(side * 0.55, -0.62, wz), 0.055, dark));
    }
    root.add(cylinderBetween(new THREE.Vector3(side * 1.4, -1.5, -2.2), new THREE.Vector3(side * 1.4, -1.5, 0.6), 0.04, dark));
    for (const wz of [-2.9, 0.15]) {
      const wheel = new THREE.Mesh(wheelGeometry, tyre);
      wheel.position.set(side * 1.4, -1.85, wz);
      wheel.userData.downY = -1.85;
      wheel.name = 'wheel';
      wheel.castShadow = true;
      root.add(wheel);
      wheels.push(wheel);
    }
  }
  root.add(cylinderBetween(new THREE.Vector3(-1.4, -1.5, -2.2), new THREE.Vector3(1.4, -1.5, 0.6), 0.035, dark));
  root.add(cylinderBetween(new THREE.Vector3(1.4, -1.5, -2.2), new THREE.Vector3(-1.4, -1.5, 0.6), 0.035, dark));

  const navLights = createGlowLights([
    { x: -7.05, y: wingY - 0.2, z: wingLeadZ + 0.4, colour: 0xff2a20, size: 0.9 },
    { x: 7.05, y: wingY - 0.2, z: wingLeadZ + 0.4, colour: 0x28ff6a, size: 0.9 },
    { x: 0, y: 0.6, z: 6.05, colour: 0xffffff, size: 0.6 },
    { x: -7.05, y: wingY - 0.2, z: wingLeadZ + 0.9, colour: 0xffffff, size: 1.0, blinkPhase: 0 },
    { x: 7.05, y: wingY - 0.2, z: wingLeadZ + 0.9, colour: 0xffffff, size: 1.0, blinkPhase: 0.06 },
    { x: 0, y: 2.42, z: 5.25, colour: 0xff3020, size: 1.3, blinkPhase: 0.5 },
  ], { minPixels: 3 });
  root.add(navLights);

  const landingLight = new THREE.SpotLight(0xfff2d8, 0, 900, 0.32, 0.5, 1.4);
  landingLight.position.set(-2.4, wingY - 0.1, wingLeadZ);
  landingLight.target.position.set(-2.4, -12, -120);
  landingLight.name = 'landing-light';
  landingLight.target.name = 'landing-light-target';
  root.add(landingLight, landingLight.target);
  const coneGeometry = new THREE.ConeGeometry(9, 70, 20, 1, true);
  coneGeometry.translate(0, -35, 0);
  coneGeometry.rotateX(Math.PI / 2 - 0.1);
  const landingCone = new THREE.Mesh(coneGeometry, new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  landingCone.position.copy(landingLight.position);
  landingCone.visible = false;
  landingCone.name = 'landing-cone';
  root.add(landingCone);

  return {
    root, propeller, blurDisc, ailerons, flaps, elevator: elevatorHinge, rudder: rudderHinge,
    wheels, navLights, landingLight, landingCone, pilot, canopy, gearPosition: 1,
  };
}

// Moves an AI Kittiwake around its elliptical circuit, banked into the turn, prop turning.
export function flyTrafficCircuit(traffic, time) {
  const c = traffic.circuit;
  const meanRadius = (c.rx + c.rz) / 2;
  const angle = c.phase + c.direction * time * c.speed / meanRadius;
  const x = c.cx + Math.cos(angle) * c.rx, z = c.cz + Math.sin(angle) * c.rz;
  const dx = -Math.sin(angle) * c.rx * c.direction, dz = Math.cos(angle) * c.rz * c.direction;
  const heading = Math.atan2(dx, -dz);
  traffic.plane.position.set(x, c.altitude + Math.sin(time * 0.3 + c.phase) * 12, z);
  traffic.plane.rotation.set(0.03, -heading, -c.direction * 0.32, 'YXZ');
  if (traffic.propeller) traffic.propeller.rotation.z = time * 30;
}

export function animateAircraftParts(model, sim, dt, time) {
  const c = sim.controls;
  model.ailerons[0].rotation.x = c.aileronDeflection * 0.42;
  model.ailerons[1].rotation.x = -c.aileronDeflection * 0.42;
  const flapAngle = [0, 0.26, 0.55][c.flaps];
  for (const flap of model.flaps) flap.rotation.x = THREE.MathUtils.lerp(flap.rotation.x, flapAngle, 1 - Math.exp(-dt * 2));
  model.elevator.rotation.x = -c.elevatorDeflection * 0.45;
  model.rudder.rotation.y = c.rudderDeflection * 0.45;
  const rpmFraction = sim.engine.rpm / 2700;
  model.propeller.rotation.z += sim.engine.rpm / 60 * Math.PI * 2 * dt * (rpmFraction > 0.4 ? 0.13 : 1);
  model.blurDisc.material.opacity = THREE.MathUtils.clamp((rpmFraction - 0.25) * 1.4, 0, 0.85);
  model.propeller.visible = rpmFraction < 0.92;
  model.gearPosition = THREE.MathUtils.lerp(model.gearPosition, c.gearDown ? 1 : 0, 1 - Math.exp(-dt * 1.6));
  for (const wheel of model.wheels) wheel.position.y = wheel.userData.downY + (1 - model.gearPosition) * 0.32;
  model.landingLight.intensity = c.landingLight ? 900 : 0;
  model.landingCone.visible = c.landingLight;
  model.navLights.material.uniforms.intensity.value = 1 + Math.sin(time * 0.5) * 0.02;
}
