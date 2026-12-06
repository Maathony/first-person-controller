// The demo's map: a training ground in three parts round a covered start area.
//  - the lane, straight ahead: one wide lane with boards that stand still, slide on rails and pop up, out to 50 metres
//  - the house, to the left: two floors of plywood rooms with stairs, doors that open as you come to them, windows, and
//    WorldClay furniture, with boards in the rooms to clear
//  - the drone yard, to the right: get up to two hovering drones through cover, healing behind it, and shoot them down
// Built from plain boxes, so it's easy to change: every box is box(x, y, z, width, height, depth, colour, options).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Doors } from './doors.js';

const DEG = Math.PI / 180;

// the WorldClay props: file, what bullets find (dust and sound), and the collider (box = its bounds, post = a thin
// column up its middle, drum = an upright cylinder)
const PROPS = {
  sandbags: { file: '1950s-sandbag-wall', surface: 'sand', collider: 'box' },
  drum: { file: '1950s-oil-drum', surface: 'metal', collider: 'drum' },
  barrier: { file: 'jersey-barrier', surface: 'concrete', collider: 'box' },
  cone: { file: 'traffic-cone-plain', surface: 'fabric', collider: 'box' },
  crate: { file: '1950s-supply-crates-medium', surface: 'wood', collider: 'box' },
  floodlight: { file: '1950s-floodlight-tower', surface: 'metal', collider: 'post' },
  sign: { file: '1950s-warning-sign', surface: 'metal', collider: 'post' },
  table: { file: '1950s-dining-table', surface: 'wood', collider: 'box' },
  chair: { file: '1950s-dinette-chair', surface: 'metal', collider: 'box' },
  cupboard: { file: '1950s-kitchen-base-unit', surface: 'metal', collider: 'box' },
  drawers: { file: '1950s-kitchen-drawer-unit', surface: 'metal', collider: 'box' },
  fridge: { file: '1950s-fridge-mint', surface: 'metal', collider: 'box' },
  desk: { file: '1950s-operator-desk', surface: 'metal', collider: 'box' },
  sideTable: { file: '1950s-side-table', surface: 'wood', collider: 'box' },
  rug: { file: '1950s-rug-atomic-c', surface: 'fabric', collider: 'none' },
  runner: { file: '1950s-rug-runner', surface: 'fabric', collider: 'none' },
  lamp: { file: '1950s-floor-lamp-tripod', surface: 'wood', collider: 'post' },
  radio: { file: '1950s-radio-table', surface: 'plaster', collider: 'box' },
  washer: { file: '1950s-washing-machine', surface: 'metal', collider: 'box' },
  bin: { file: '1950s-garbage-can', surface: 'metal', collider: 'drum' },
  clock: { file: '1950s-wall-clock-kitchen', surface: 'metal', collider: 'none' },
  plant: { file: '1950s-potted-snake-plant', surface: 'plaster', collider: 'post' },
  pegboard: { file: '1950s-pegboard-with-tools', surface: 'wood', collider: 'none' },
  armchair: { file: 'tideline_rattan_chair', surface: 'wood', collider: 'box' },
};

const COLOURS = { dirt: '#b39d77', berm: '#a48a62', concrete: '#bdb9b0', plywood: '#c9a877', frame: '#9c7a4f', steel: '#6f767d', door: '#a8865a' };

// soft blotches of a colour, for the dirt and the berms
function noiseTexture() {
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
  t.anisotropy = 8;
  return t;
}

// a one-metre grid, so distances and speed read at a glance (on plywood it reads as sheets)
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

// big painted text: distance boards and signs
function label(text, { w = 256, h = 128, bg = '#26282b', fg = '#f2efe6', size = 0.6 } = {}) {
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

// the yaw a board (or a drone) needs to face a point: its face looks down +Z at yaw 0
const faceTo = (fx, fz, tx, tz) => Math.atan2(tx - fx, tz - fz);

/**
 * Build the map into the scene and the Rapier world.
 * @returns {Promise<object>} spawn (feet) and yaw; dynamic bodies to sync each frame; collider handle -> surface; the
 *   doors; and where targets, pickups and drones go
 */
export async function buildRange({ RAPIER, world, scene, player, base = './' }) {
  const dynamic = [], surfaces = new Map();
  const grid = gridTexture(), dirtMap = noiseTexture();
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

  // An axis-aligned plywood wall from (ax, az) to (bx, bz), standing on y. openings: [centre along the wall, width,
  // bottom, top] (a door is [c, w], from the floor to 2.1 m; a window [c, w, 1, 2])
  function wall(ax, az, bx, bz, openings = [], { y = 0, h = 2.55, t = 0.15, color = COLOURS.plywood } = {}) {
    const alongX = az === bz, a = alongX ? Math.min(ax, bx) : Math.min(az, bz), b = alongX ? Math.max(ax, bx) : Math.max(az, bz);
    const piece = (c0, c1, y0, y1) => {
      if (c1 - c0 < 0.02 || y1 - y0 < 0.02) return;
      const mid = (c0 + c1) / 2, len = c1 - c0;
      if (alongX) box(mid, y + y0, az, len, y1 - y0, t, color, { surface: 'wood' });
      else box(ax, y + y0, mid, len, y1 - y0, t, color, { ry: 90, surface: 'wood' }); // (turned, so its sheets run the right way)
    };
    const cuts = openings.map(([c, w, bottom = 0, top = 2.1]) => ({ c0: c - w / 2, c1: c + w / 2, bottom, top })).sort((p, q) => p.c0 - q.c0);
    // a darker frame round each doorway (the posts and the head), and a sill board under each window
    const trim = (c0, c1, y0, y1, deep) => {
      const mid = (c0 + c1) / 2, len = c1 - c0;
      if (alongX) box(mid, y + y0, az, len, y1 - y0, t + deep, COLOURS.frame, { surface: 'wood' });
      else box(ax, y + y0, mid, len, y1 - y0, t + deep, COLOURS.frame, { ry: 90, surface: 'wood' });
    };
    for (const o of cuts) {
      if (o.bottom === 0) { trim(o.c0 - 0.07, o.c0, 0, o.top + 0.07, 0.05); trim(o.c1, o.c1 + 0.07, 0, o.top + 0.07, 0.05); trim(o.c0, o.c1, o.top, o.top + 0.07, 0.05); }
      else trim(o.c0 - 0.05, o.c1 + 0.05, o.bottom - 0.04, o.bottom, 0.12);
    }
    let from = a;
    for (const o of cuts) {
      piece(from, o.c0, 0, h); // solid up to the opening
      piece(o.c0, o.c1, 0, o.bottom); // under a window
      piece(o.c0, o.c1, o.top, h); // over it
      from = o.c1;
    }
    piece(from, b, 0, h);
  }

  // ---- the ground, the berms round it, and the covered start area ----
  box(1, -1, -27, 90, 1, 82, COLOURS.dirt, { surface: 'dirt', look: 'dirt', shadow: false });
  const berm = (x, z, w, d, h) => box(x, 0, z, w, h, d, COLOURS.berm, { surface: 'dirt', look: 'dirt' });
  berm(1, -66, 90, 4, 6); berm(-43, -27, 2, 82, 3.5); berm(45, -27, 2, 82, 3.5); berm(1, 13, 90, 2, 3);
  box(0, -0.03, -1, 14, 0.05, 14, COLOURS.concrete, { surface: 'concrete', shadow: false }); // the pad: x -7..7, z -8..6
  for (const x of [-6.8, 6.8]) for (const z of [-7.8, 2]) box(x, 0, z, 0.2, 3, 0.2, COLOURS.steel, { surface: 'metal' });
  box(0, 3, -2.9, 14, 0.15, 10.2, '#8d9399', { surface: 'metal' }); // its roof
  box(-4.5, 0, 1.2, 2.4, 0.9, 0.9, COLOURS.frame, { surface: 'wood' }); // the stores table

  // ---- the lane: one wide lane between banks, a counter at the firing line ----
  berm(-9, -36, 2, 56, 3); berm(9, -36, 2, 56, 3);
  box(0, 0, -7, 8, 0.95, 0.5, COLOURS.frame, { surface: 'wood' });
  const rail = (x, z, length) => box(x, 0, z, length + 0.6, 0.06, 0.14, COLOURS.steel, { surface: 'metal', shadow: false });
  const lane = [ // [x, z, { slide, speed, popup }]
    [-3, -17], [0, -17], [3, -17], // 10 m, standing still
    [0, -22, { slide: 6, speed: 1.4 }], // 15 m, walking pace
    [-3.5, -27, { popup: [2, 3] }], [3.5, -27, { popup: [2, 3] }], // 20 m, up for two seconds
    [-2.5, -32], [2.5, -32], // 25 m
    [0, -37, { slide: 8, speed: 3.2 }], // 30 m, a run
    [-2, -47, { popup: [2.5, 3.5] }], [2, -47, { popup: [2.5, 3.5] }], // 40 m
    [0, -57], // 50 m
  ];
  for (const [x, z, o] of lane) if (o?.slide) rail(x, z, o.slide);
  for (const [z, text] of [[-17, '10 m'], [-22, '15 m'], [-27, '20 m'], [-32, '25 m'], [-37, '30 m'], [-47, '40 m'], [-57, '50 m']]) {
    box(-7.4, 0, z, 0.1, 1.2, 0.1, COLOURS.steel, { surface: 'metal' });
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), label(text, { bg: '#f2efe6', fg: '#26282b', size: 0.7 }));
    b.position.set(-7.4, 1.5, z + 0.06); b.castShadow = true;
    scene.add(b);
  }

  // ---- the house: x -36..-20, z -12..0, two floors (the upper floor at 2.7 m, open to the sky) ----
  const UP = 2.7, doorMat = new THREE.MeshStandardMaterial({ color: COLOURS.door, roughness: 0.8 });
  const win = (c, w = 1.2) => [c, w, 1, 2];
  // ground floor: a hall with the stairs and the way in (east), a kitchen (north-west) and an office (south-west) with
  // a back door
  wall(-36, 0, -20, 0, [win(-31, 1.4)]);
  wall(-36, -12, -20, -12, [win(-31, 1.4), win(-23)]);
  wall(-36, 0, -36, -12, [win(-3), [-9, 1]]);
  wall(-20, 0, -20, -12, [[-9, 1]]);
  wall(-26, 0, -26, -12, [[-3, 1], [-9.5, 1]]);
  wall(-36, -6, -26, -6, [[-31, 1.2]]); // an open doorway between kitchen and office
  // the upper floor, with the stairwell left open (x -22..-20, z 0..-5.7) and a rail round it
  box(-29, UP - 0.15, -6, 14, 0.15, 12, COLOURS.plywood, { surface: 'wood' });
  box(-21, UP - 0.15, -8.85, 2, 0.15, 6.3, COLOURS.plywood, { surface: 'wood' });
  box(-22, UP, -2.9, 0.1, 1.0, 5.6, COLOURS.frame, { surface: 'wood' });
  // the stairs: 15 steps of 18 cm from the hall up to the landing
  for (let i = 0; i < 15; i++) box(-21.05, 0, -1.64 - i * 0.28, 1.8, 0.18 * (i + 1), 0.28, COLOURS.frame, { surface: 'wood' });
  // upstairs: the landing over the hall, a bedroom and a back room
  const top = { y: UP, h: 2.5 };
  wall(-36, 0, -20, 0, [win(-31, 1.4)], top);
  wall(-36, -12, -20, -12, [win(-31, 1.4)], top);
  wall(-36, 0, -36, -12, [win(-3), win(-9)], top);
  wall(-20, 0, -20, -12, [win(-9)], top);
  wall(-26, 0, -26, -12, [[-3, 1], [-9.5, 1]], top);
  wall(-36, -6, -26, -6, [], top);
  // doors that open as you come to them
  const doors = new Doors({ RAPIER, world, scene, player });
  for (const d of [
    { x: -20, z: -9, along: 'z', hinge: 1 }, { x: -36, z: -9, along: 'z', hinge: -1 },
    { x: -26, z: -3, along: 'z', hinge: 1 }, { x: -26, z: -9.5, along: 'z', hinge: -1 },
    { x: -26, z: -3, y: UP, along: 'z', hinge: 1 }, { x: -26, z: -9.5, y: UP, along: 'z', hinge: -1 },
  ]) surfaces.set(doors.add({ width: 0.95, material: doorMat, ...d }).collider.handle, 'wood');

  // ---- the drone yard: from the lane's right bank to x 38, from z -7 out to two drones, with cover all the way ----
  berm(39, -36, 2, 56, 3.5);
  const panel = (x, z, w, yaw = 0) => box(x, 0, z, w, 2.4, 0.15, COLOURS.plywood, { ry: yaw, surface: 'wood' });
  panel(25, -7, 6); // you start behind this
  panel(19.5, -24, 3); panel(25, -36, 4); panel(33, -45, 3, 20);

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

  // the start area
  prop('floodlight', -8.2, 4.5, 40); prop('floodlight', 8.2, 4.5, -40);
  prop('crate', -6, 4.6, 10); prop('crate', -6.1, 4.7, -6, { y: 0.48 }); prop('crate', 6, 4.8, -15, { mass: 25 });
  prop('bin', 6.2, -6.8, 0, { mass: 8 });
  for (const z of [-17, -32, -57]) { prop('cone', -6.4, z); prop('cone', 6.4, z); }
  // the house: kitchen, office, and some upstairs
  prop('fridge', -35.4, -0.47, 180);
  prop('cupboard', -34.4, -0.42, 180); prop('drawers', -33.8, -0.42, 180); prop('cupboard', -33.2, -0.42, 180);
  prop('table', -31, -3.4, 0);
  prop('chair', -31.4, -2.4, 180, { mass: 7 }); prop('chair', -30.4, -4.4, 0, { mass: 7 }); prop('chair', -32.4, -4.3, 10, { mass: 7 });
  prop('desk', -33, -11.48, 0); prop('chair', -33, -10.6, 180, { mass: 7 });
  prop('sideTable', -26.5, -6.5, 0); prop('crate', -27, -11.5, 0); prop('crate', -27.1, -11.4, 12, { y: 0.48 });
  prop('washer', -32.5, -0.42, 180); prop('bin', -26.6, -5.4, 0, { mass: 8 }); prop('clock', -34, -0.1, 180, { y: 1.75 });
  prop('rug', -31, -9, 0); prop('lamp', -35.4, -6.6, 0); prop('radio', -26.5, -6.5, -20, { y: 0.56 });
  prop('runner', -23.4, -9.6, 90); prop('plant', -25.6, -0.5, 0);
  prop('sideTable', -35.5, -0.5, 0, { y: UP }); prop('armchair', -33.6, -4.6, 35, { y: UP });
  prop('plant', -35.5, -5.4, 0, { y: UP }); prop('lamp', -26.7, -0.6, 0, { y: UP }); prop('radio', -35.5, -0.5, 30, { y: UP + 0.56 });
  prop('pegboard', -35.9, -8.4, 90, { y: UP + 0.9 });
  prop('crate', -29.5, -0.5, 0, { y: UP }); prop('table', -31, -9.5, 90, { y: UP });
  prop('crate', -35.3, -11.5, 90, { y: UP }); prop('crate', -35.3, -11.5, 80, { y: UP + 0.48 });
  // the drone yard: barriers and sandbags low enough to crouch behind, drums, warning signs at the way in
  prop('sign', 21.5, -5, 180); prop('sign', 28.5, -5, 180);
  prop('barrier', 20, -13, 0); prop('barrier', 31, -15, 10); prop('sandbags', 26, -19, 0);
  prop('barrier', 29, -25, -15); prop('sandbags', 33, -33, 0); prop('barrier', 20, -41, 0);
  prop('sandbags', 30, -43, 0); prop('barrier', 24.5, -48, 0);
  for (const [x, z] of [[22.5, -29], [23.2, -29.4], [22.8, -30.1]]) prop('drum', x, z, Math.random() * 360, { mass: 18 });

  // where the boards, pickups and drones go
  const at = (x, z, yaw, o = {}, y = 0) => ({ at: new THREE.Vector3(x, y, z), yaw, ...o });
  const targets = [
    ...lane.map(([x, z, o]) => at(x, z, 0, o)),
    // the house, each facing the way you come in
    at(-23.5, -11, faceTo(-23.5, -11, -20, -9)), at(-34.5, -4.5, faceTo(-34.5, -4.5, -26, -3)), at(-28, -1, faceTo(-28, -1, -26, -3)),
    at(-34.5, -7, faceTo(-34.5, -7, -26, -9.5)), at(-28.5, -10.8, faceTo(-28.5, -10.8, -26, -9.5)),
    at(-25, -11.3, faceTo(-25, -11.3, -21, -5.7), {}, UP), at(-35, -1.2, faceTo(-35, -1.2, -26, -3), {}, UP),
    at(-30, -5.4, faceTo(-30, -5.4, -26, -3), {}, UP), at(-34.8, -10.8, faceTo(-34.8, -10.8, -26, -9.5), {}, UP),
    at(-28.5, -7, faceTo(-28.5, -7, -26, -9.5), {}, UP),
  ];
  const pickups = [
    ['ammo', -4.6, 2.3], ['ammo', -3.4, 2.3], ['aid', 4, 2.3], // the start area
    ['ammo', -18.5, -10], // outside the house
    ['ammo', 23, -4.5], ['aid', 27, -4.5], ['aid', 19.5, -22.8], ['aid', 25, -34.8], ['ammo', 26.5, -34.8], // the drone yard
  ].map(([kind, x, z]) => ({ kind, at: new THREE.Vector3(x, 0, z) }));
  const drones = [ // the floor below each one's spot, and the way it faces (0 = +Z): towards the way in
    { at: new THREE.Vector3(26, 0, -53), yaw: faceTo(26, -53, 25, -4) },
    { at: new THREE.Vector3(33, 0, -31), yaw: faceTo(33, -31, 25, -4) },
  ];
  return { spawn: new THREE.Vector3(0, 0, 3), yaw: 0, dynamic, surfaces, doors, targets, pickups, drones };
}
