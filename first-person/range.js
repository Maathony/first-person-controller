// The demo's map: a basic tactical training range. Six firing lanes with boards at 10, 25 and 50 metres; an open-topped
// shoot house on the left; a barricade course on the right with a tower (stairs up, a ramp down), low walls, crate steps
// and a crawl gap; earth berms all round. Dressed with WorldClay props (assets/models/props). Built from plain boxes,
// so it's easy to change: every box is box(x, y, z, width, height, depth, colour, options).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DEG = Math.PI / 180;

// the WorldClay props: file, what bullets find (dust and sound), and the collider (box = its bounds, post = a thin
// column up its middle, none)
const PROPS = {
  sandbags: { file: '1950s-sandbag-wall', surface: 'sand', collider: 'box' },
  drum: { file: '1950s-oil-drum', surface: 'metal', collider: 'drum' },
  barrier: { file: 'jersey-barrier', surface: 'concrete', collider: 'box' },
  cone: { file: 'traffic-cone-plain', surface: 'fabric', collider: 'box' },
  crate: { file: '1950s-supply-crates-medium', surface: 'wood', collider: 'box' },
  floodlight: { file: '1950s-floodlight-tower', surface: 'metal', collider: 'post' },
  sign: { file: '1950s-warning-sign', surface: 'metal', collider: 'post' },
};

const COLOURS = { dirt: '#b39d77', berm: '#a48a62', concrete: '#bdb9b0', plywood: '#c9a877', frame: '#9c7a4f', steel: '#6f767d' };

// soft blotches of a colour, for the dirt and the berms
function noiseTexture(repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const v = 200 + Math.floor(Math.random() * 55), r = 2 + Math.random() * 10;
    g.fillStyle = `rgba(${v},${v},${v},0.35)`;
    g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

// a one-metre grid, so distances and speed read at a glance
function gridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, 128, 3); g.fillRect(0, 0, 3, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// big painted text: lane numbers and distance boards
function label(text, { w = 256, h = 128, bg = '#26282b', fg = '#f2efe6', size = 0.7 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = `700 ${Math.round(h * size)}px Bahnschrift, "Segoe UI", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + h * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
}

/**
 * Build the range into the scene and the Rapier world.
 * @returns {Promise<{ spawn, yaw, dynamic, surfaces, targets, pickups, hazard }>} where the player starts (feet) and
 *   faces, the pushable bodies to sync each frame, collider handle -> surface, and where to put targets and pickups
 */
export async function buildRange({ RAPIER, world, scene, base = './' }) {
  const dynamic = [], surfaces = new Map();
  const grid = gridTexture(), dirtMap = noiseTexture(1);
  const materials = new Map();
  const material = (color, w, d, kind) => {
    const key = `${color} ${w} ${d} ${kind}`;
    if (!materials.has(key)) {
      const map = (kind === 'dirt' ? dirtMap : grid).clone();
      map.repeat.set(kind === 'dirt' ? w / 6 : w, kind === 'dirt' ? d / 6 : d);
      materials.set(key, new THREE.MeshStandardMaterial({ color, map, roughness: 0.92 }));
    }
    return materials.get(key);
  };

  // a box at (x, y, z) = the middle of its base; rx / ry / rz turn it (degrees); mass = can be pushed; surface = what
  // bullets find it's made of; look = 'dirt' for the noisy earth texture instead of the grid
  function box(x, y, z, w, h, d, color = COLOURS.concrete, { rx = 0, ry = 0, rz = 0, mass = 0, surface = 'concrete', look = 'grid', shadow = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material(color, Math.max(w, 1), Math.max(d, 1), look));
    mesh.castShadow = shadow; mesh.receiveShadow = true;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx * DEG, ry * DEG, rz * DEG));
    const centre = new THREE.Vector3(0, h / 2, 0).applyQuaternion(q).add(new THREE.Vector3(x, y, z));
    mesh.position.copy(centre);
    mesh.quaternion.copy(q);
    scene.add(mesh);
    const desc = mass ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed();
    const body = world.createRigidBody(desc.setTranslation(centre.x, centre.y, centre.z).setRotation(q));
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setDensity(mass ? mass / (w * h * d) : 1), body);
    surfaces.set(collider.handle, surface);
    if (mass) dynamic.push({ mesh, body });
    return mesh;
  }

  // an axis-aligned plywood wall from (ax, az) to (bx, bz), with door gaps: [centre along the wall, width]
  function wall(ax, az, bx, bz, doors = [], { h = 2.4, t = 0.15, color = COLOURS.plywood } = {}) {
    const alongX = az === bz, a = alongX ? Math.min(ax, bx) : Math.min(az, bz), b = alongX ? Math.max(ax, bx) : Math.max(az, bz);
    const cuts = doors.map(([c, w]) => [c - w / 2, c + w / 2]).sort((p, q) => p[0] - q[0]);
    let from = a;
    for (const [c0, c1] of [...cuts, [b, b]]) {
      if (c0 - from > 0.05) {
        const mid = (from + c0) / 2, len = c0 - from;
        if (alongX) box(mid, 0, az, len, h, t, color, { surface: 'wood' }); else box(ax, 0, mid, t, h, len, color, { surface: 'wood' });
      }
      from = c1;
    }
  }

  // ---- the ground, the concrete firing pad and the berms ----
  box(0, -1, -10, 100, 1, 112, COLOURS.dirt, { surface: 'dirt', look: 'dirt', shadow: false });
  box(0, -0.03, 24, 36, 0.05, 14, COLOURS.concrete, { surface: 'concrete', shadow: false });
  const berm = (x, z, w, d, h) => box(x, 0, z, w, h, d, COLOURS.berm, { surface: 'dirt', look: 'dirt' });
  berm(0, -61, 104, 8, 6); // the backstop behind the targets
  berm(-50, -10, 6, 112, 3.5); berm(50, -10, 6, 112, 3.5); berm(0, 44, 104, 4, 3);
  // its sloped face, so it reads as an earth bank
  box(0, 0, -55.4, 100, 0.3, 7.5, COLOURS.berm, { rx: 52, surface: 'dirt', look: 'dirt' });

  // ---- the firing line: six bays with dividers, a waist-high counter in each, numbers on the floor ----
  const lanes = [-10, -6, -2, 2, 6, 10];
  for (const x of [-12, -8, -4, 0, 4, 8, 12]) box(x, 0, 18, 0.1, 1.5, 2.6, COLOURS.plywood, { surface: 'wood' });
  lanes.forEach((x, i) => {
    box(x, 0, 17.1, 3.6, 0.95, 0.5, COLOURS.frame, { surface: 'wood' });
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), label(String(i + 1), { w: 128, h: 128, size: 0.75 }));
    n.rotation.x = -Math.PI / 2; n.position.set(x, 0.025, 19.6); n.receiveShadow = true;
    scene.add(n);
  });
  // a roof over the firing line, on steel posts
  for (const x of [-13, 0, 13]) for (const z of [16.6, 23]) box(x, 0, z, 0.2, 3, 0.2, COLOURS.steel, { surface: 'metal' });
  box(0, 3, 19.8, 27, 0.15, 7.4, '#8d9399', { surface: 'metal' });
  // distance boards down the left side of the lanes
  const ranges = [[7, '10 m'], [-8, '25 m'], [-33, '50 m']];
  for (const [z, text] of ranges) {
    box(-13.6, 0, z, 0.1, 1.4, 0.1, COLOURS.steel, { surface: 'metal' });
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), label(text, { bg: '#f2efe6', fg: '#26282b' }));
    b.position.set(-13.6, 1.7, z + 0.06); b.castShadow = true;
    scene.add(b);
  }

  // ---- the shoot house: three rooms, open to the sky ----
  wall(-42, 0, -26, 0, [[-34, 1.3]]); // front, with the way in
  wall(-42, -20, -26, -20);
  wall(-42, 0, -42, -20);
  wall(-26, 0, -26, -20, [[-5, 1.2]]); // a side door
  wall(-42, -10, -26, -10, [[-38, 1.2], [-30, 1.2]]);
  wall(-34, -10, -34, -20, [[-15, 1.2]]);

  // ---- the barricade course and the tower ----
  // tower: 10 steps of 18 cm up to a deck 1.8 m high, and a 15 degree ramp down the far side
  for (let i = 0; i < 10; i++) box(30, 0, 10 - i * 0.28, 3, 0.18 * (i + 1), 0.28, COLOURS.plywood, { surface: 'wood' });
  box(30, 0, 5.34, 3, 1.8, 4, COLOURS.frame, { surface: 'wood' });
  {
    const a = 15 * DEG, length = 1.8 / Math.sin(a), mid = 3.34 - Math.cos(a) * length / 2;
    box(30, 0.9 - 0.2 * Math.cos(a), mid + 0.2 * Math.sin(a), 3, 0.2, length, COLOURS.plywood, { rx: -15, surface: 'wood' });
  }
  // a window wall to shoot through
  for (const x of [20, 25, 30, 35, 40]) box(x, 0, -18, 0.3, 2.4, 0.3, COLOURS.frame, { surface: 'wood' });
  for (const x of [22.5, 27.5, 32.5, 37.5]) {
    box(x, 0, -18, 4.7, 1.0, 0.15, COLOURS.plywood, { surface: 'wood' });
    box(x, 1.9, -18, 4.7, 0.5, 0.15, COLOURS.plywood, { surface: 'wood' });
  }
  // low walls (30 cm walks up, 50 cm needs a jump) and crate steps to climb
  box(21, 0, 4, 3, 0.3, 0.6, COLOURS.concrete);
  box(21, 0, 0, 3, 0.5, 0.6, COLOURS.concrete);
  let px = 36;
  for (const [gap, h] of [[0, 0.6], [1.6, 1.0], [1.8, 1.4]]) { px += gap; box(px, 0, -4, 1.6, h, 1.6, COLOURS.frame, { surface: 'wood' }); px += 1.6; }
  // a crawl gap with a 1.3 m roof: crouch to get through
  box(40, 0, 10, 0.3, 1.3, 5, COLOURS.plywood, { surface: 'wood' });
  box(42.6, 0, 10, 0.3, 1.3, 5, COLOURS.plywood, { surface: 'wood' });
  box(41.3, 1.3, 10, 2.9, 0.2, 5, COLOURS.plywood, { surface: 'wood' });

  // ---- WorldClay props ----
  const loader = new GLTFLoader(), url = (f) => new URL(`assets/models/props/${f}.glb`, new URL(base, location.href)).href;
  const models = {};
  await Promise.all(Object.entries(PROPS).map(async ([name, p]) => {
    const m = (await loader.loadAsync(url(p.file))).scene;
    m.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    models[name] = { scene: m, bounds: new THREE.Box3().setFromObject(m) };
  }));
  // place one on the floor at (x, y, z) turned by yaw (degrees); mass = can be pushed (shoved by shots, too)
  function prop(name, x, z, yaw = 0, { y = 0, mass = 0 } = {}) {
    const P = PROPS[name], { scene: model, bounds } = models[name];
    const size = bounds.getSize(new THREE.Vector3()), mid = bounds.getCenter(new THREE.Vector3());
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw * DEG);
    // the body sits at the model's middle; the model hangs off it
    const centre = new THREE.Vector3(mid.x, mid.y - bounds.min.y, mid.z).applyQuaternion(q).add(new THREE.Vector3(x, y, z));
    const holder = new THREE.Group();
    holder.position.copy(centre); holder.quaternion.copy(q);
    const copy = model.clone(true);
    copy.position.set(-mid.x, -mid.y, -mid.z);
    holder.add(copy);
    scene.add(holder);
    if (P.collider === 'none') return holder;
    const body = world.createRigidBody((mass ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed()).setTranslation(centre.x, centre.y, centre.z).setRotation(q));
    const desc = P.collider === 'post' ? RAPIER.ColliderDesc.cuboid(0.1, size.y / 2, 0.1)
      : P.collider === 'drum' ? RAPIER.ColliderDesc.cylinder(size.y / 2, size.x / 2)
      : RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2);
    if (mass) desc.setMass(mass);
    surfaces.set(world.createCollider(desc, body).handle, P.surface);
    if (mass) dynamic.push({ mesh: holder, body });
    return holder;
  }

  // the firing line: floodlights either side, cones at each distance, warning signs at the backstop
  prop('floodlight', -16.5, 21, 30);
  prop('floodlight', 16.5, 21, -30);
  for (const [z] of ranges) { prop('cone', -12.6, z); prop('cone', 12.6, z); }
  prop('sign', -10, -50, 0); prop('sign', 10, -50, 0);
  // stores behind the firing line
  box(-4, 0, 30, 3, 0.9, 1, COLOURS.frame, { surface: 'wood' }); // a table
  prop('crate', -8, 31, 10); prop('crate', -8.2, 31.1, -5, { y: 0.48 }); prop('crate', 0.5, 31, 80);
  prop('crate', 3, 33, 0, { mass: 25 }); prop('crate', 4.2, 32, 30, { mass: 25 });
  // the barricade course: barriers, sandbags, drums
  prop('barrier', 22, -7, 0); prop('barrier', 36, -11, 18); prop('barrier', 26, -26, -10);
  prop('sandbags', 27.9, -12, 0); prop('sandbags', 30, -12, 0);
  prop('sandbags', 28.9, 5.3, 90, { y: 1.8 }); // on the tower deck, as cover (along one side, clear of the way down)
  for (const [x, z] of [[40, 1], [40.7, 1.3], [40.3, 1.9], [41.2, 0.6], [39.6, 1.8]]) prop('drum', x, z, Math.random() * 360, { mass: 18 });
  prop('crate', 24, -15, 15); prop('crate', 23.6, -15.2, -10, { y: 0.48 });
  prop('sign', 17, 15, 200); // by the hazard pad
  // the shoot house's entrance
  prop('sandbags', -38.5, 3.5, 0); prop('sandbags', -29.5, 3.5, 0);
  prop('drum', -27.5, -2, 0); prop('drum', -40.8, -18.8, 0);

  // where the shooter puts targets (feet, yaw) and pickups, and the hazard pad
  const targets = [
    // (staggered across each lane, so a near board doesn't hide the far one)
    ...lanes.map((x) => [x - 0.9, 7, 0]), ...lanes.map((x) => [x + 0.9, -8, 0]), [-10, -33, 0], [-2, -33, 0], [6, -33, 0],
    [-38, -4, 45], [-29, -7, -35], [-39, -17, 8], [-36.5, -14, -20], [-28, -17, -16], [-30.5, -12.5, -125], // in the shoot house, facing its doors
    [27, -24, 0], [33, -30, 0], [38, -22, 0], [23, -32, 0], // behind the window wall
  ].map(([x, z, yaw]) => ({ at: new THREE.Vector3(x, 0, z), yaw: yaw * DEG }));
  const pickups = [
    ['ammo', -5, 29.2], ['ammo', -3, 29.2], ['aid', -6.3, 28.6],
    ['ammo', -32.5, 2.6], ['ammo', 27, 12.5], ['aid', 20, 12.5],
  ].map(([kind, x, z]) => ({ kind, at: new THREE.Vector3(x, 0, z) }));
  const hazard = { x: 20, z: 16, half: 1.5, perSecond: 25 };
  {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#b8352a'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#f0c94a'; g.lineWidth = 14;
    for (let i = -128; i < 256; i += 40) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(hazard.half * 2, hazard.half * 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(hazard.x, 0.01, hazard.z);
    pad.receiveShadow = true;
    scene.add(pad);
  }

  return { spawn: new THREE.Vector3(-2, 0, 21), yaw: 0, dynamic, surfaces, targets, pickups, hazard };
}
