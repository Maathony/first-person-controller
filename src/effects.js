// Effects in the world: sparks, grit, chips and dust where bullets land (each surface its own), bullet holes, tracers,
// spent cases, the gun's barrel smoke and a little screen shake. Everything is drawn from a few fixed pools (one draw
// each), so firing never makes new objects. The surfaces' looks are in SURFACES at the bottom.
import * as THREE from 'three';

const signed = () => Math.random() * 2 - 1;

// the numbers: screen shake (trauma 0..1 dies away at `fade` a second; the view turns up to `angle` radians times trauma
// squared), how long spent cases lie and how they bounce, the barrel heating per shot and cooling (it smokes above
// `from`), and the gun's own smoke (each shot's puff, wisps a second after a burst, how opaque, how hard they curl)
export const FX = {
  shake: { angle: 0.028, fade: 1.5, hurt: 0.32 },
  shells: { life: 25, bounce: 0.42 },
  barrelSmoke: { perShot: 0.18, most: 1.6, fade: 0.4, from: 0.2 },
  gunSmoke: { puff: 0.22, wisps: 300, wisp: 0.14, swirl: 0.3 },
  dustLight: 1.9, // the unlit dust's brightness
};

// a pool of soft particles drawn as points; additive = glowing (fire, glows), otherwise see-through (dust, smoke).
// map: the puff sheet (puffTexture): each particle is one of its four puffs, turned and slowly spinning; without it, a
// round soft dot. emit options as below, plus spin (radians a second), colourEnd (the colour it ends as), floor (grit
// bounces off it), tile (which puff, 0..3; random if left out).
class Particles {
  constructor(scene, count, additive, map = null) {
    this.count = count;
    this.n = 0; // live ones are kept packed at the front
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(count * 3); this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count); this.alpha = new Float32Array(count);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.turn = new Float32Array(count * 2); // angle, which puff
    g.setAttribute('turn', new THREE.BufferAttribute(this.turn, 2).setUsage(THREE.DynamicDrawUsage));
    this.geometry = g;
    this.map = map;
    // per particle: velocity, life, age, size from/to, alpha, drag, gravity, colour (from c to c1), turn, spin, puff, floor
    this.p = Array.from({ length: count }, () => ({ v: new THREE.Vector3(), x: new THREE.Vector3(), life: 1, age: 0, s0: 0, s1: 0, a: 1, drag: 0, grav: 0, c: new THREE.Color(), c1: new THREE.Color(), ang: 0, spin: 0, tile: 0, floor: -1e9 }));
    const shape = map
      ? `vec2 c = gl_PointCoord - 0.5; float cs = cos(vT.x), sn = sin(vT.x);
         vec2 q = clamp(vec2(cs * c.x - sn * c.y, sn * c.x + cs * c.y) + 0.5, 0.0, 1.0);
         float a = vA * texture2D(map, (vec2(mod(vT.y, 2.0), floor(vT.y * 0.5)) + q) * 0.5).a;`
      : 'float d = length(gl_PointCoord - 0.5) * 2.0; float a = vA * smoothstep(1.0, 0.25, d);';
    this.material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 500 }, bright: { value: 1 }, map: { value: map }, most: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; attribute vec2 turn; varying float vA; varying vec3 vC; varying vec2 vT; uniform float scale; uniform float most;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(size * scale / -mv.z, 1.5, most); vA = alpha; vC = color; vT = turn; }`,
      fragmentShader: `varying float vA; varying vec3 vC; varying vec2 vT; uniform float bright; uniform sampler2D map;
        void main() { ${shape} if (a < 0.004) discard;
          ${additive ? 'gl_FragColor = vec4(vC * a * bright, 1.0);' : 'gl_FragColor = vec4(vC * bright, a);'} }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }

  emit(x, v, { life = 0.5, size = [0.05, 0.05], alpha = 1, drag = 0, gravity = 0, colour = [1, 1, 1], colourEnd = null, spin = null, tile = -1, floor = -1e9 }) {
    if (this.n >= this.count) return null;
    const p = this.p[this.n++];
    p.x.copy(x); p.v.copy(v); p.life = life; p.age = 0; p.s0 = size[0]; p.s1 = size[1]; p.a = alpha; p.drag = drag; p.grav = gravity;
    p.c.setRGB(colour[0], colour[1], colour[2]);
    if (colourEnd) p.c1.setRGB(colourEnd[0], colourEnd[1], colourEnd[2]); else p.c1.copy(p.c);
    p.ang = Math.random() * Math.PI * 2; p.spin = spin ?? signed() * 1.2; p.tile = tile >= 0 ? tile : Math.floor(Math.random() * 4); p.floor = floor;
    return p;
  }

  update(dt, camera, height) {
    this.material.uniforms.scale.value = height * 0.5 * camera.projectionMatrix.elements[5];
    this.material.uniforms.most.value = height * 0.6; // no puff bigger than this on screen (one passing the camera would fill it, and cost)
    let i = 0;
    while (i < this.n) {
      const p = this.p[i];
      p.age += dt;
      if (p.age >= p.life) { // swap the dead one with the last live one
        this.n--;
        this.p[i] = this.p[this.n]; this.p[this.n] = p;
        continue;
      }
      p.v.y -= p.grav * dt;
      if (p.drag) p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.x.addScaledVector(p.v, dt);
      if (p.x.y < p.floor && p.v.y < 0) { p.x.y = p.floor; p.v.y *= -0.25; p.v.x *= 0.5; p.v.z *= 0.5; }
      const t = p.age / p.life;
      this.pos[i * 3] = p.x.x; this.pos[i * 3 + 1] = p.x.y; this.pos[i * 3 + 2] = p.x.z;
      this.col[i * 3] = p.c.r + (p.c1.r - p.c.r) * t; this.col[i * 3 + 1] = p.c.g + (p.c1.g - p.c.g) * t; this.col[i * 3 + 2] = p.c.b + (p.c1.b - p.c.b) * t;
      this.size[i] = p.s0 + (p.s1 - p.s0) * (this.map ? 1 - (1 - t) * (1 - t) : t); // puffs swell quickly, then slowly
      this.alpha[i] = p.a * (1 - t) * Math.min(1, p.age * 30);
      this.turn[i * 2] = p.ang + p.spin * p.age; this.turn[i * 2 + 1] = p.tile;
      i++;
    }
    this.geometry.setDrawRange(0, this.n);
    for (const k of POINT_ATTRS) { const a = this.geometry.attributes[k]; a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); }
  }

  clear() { this.n = 0; this.geometry.setDrawRange(0, 0); }
}

// Streaks: glowing lines with soft round ends, drawn as one instanced quad each (one draw for all of them). Sparks are
// streaks stretched along their speed (a moving spark blurs into a line, as on film); a still one is a round dot. The
// tracers are written into the same pool every frame. emit() takes the same options as Particles.emit, plus
// stretch (seconds of travel the line shows), cool (0..1: the colour reddens as it ages), floor (y it bounces off).
const STREAK_VS = `
  attribute vec4 aStart; attribute vec4 aEnd; attribute vec3 aColour;
  uniform float uScale;
  varying vec2 vST; varying vec2 vLW; varying vec3 vC; varying float vA;
  void main() {
    vec4 a = modelViewMatrix * vec4(aStart.xyz, 1.0), b = modelViewMatrix * vec4(aEnd.xyz, 1.0);
    const float NEAR = -0.1;
    if (a.z > NEAR && b.z > NEAR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (a.z > NEAR) a = mix(a, b, (a.z - NEAR) / (a.z - b.z)); else if (b.z > NEAR) b = mix(b, a, (b.z - NEAR) / (b.z - a.z));
    vec3 d = b.xyz - a.xyz; float len = length(d);
    vec3 mid = (a.xyz + b.xyz) * 0.5;
    vec3 dir = len > 1e-6 ? d / len : vec3(0.0, 1.0, 0.0);
    vec3 side = cross(dir, normalize(mid)); float sl = length(side);
    side = sl > 1e-4 ? side / sl : vec3(1.0, 0.0, 0.0);
    float w = aStart.w, minW = 1.4 * -mid.z / uScale; // never thinner than 1.4 pixels: a thinner one is drawn fainter instead
    float fade = clamp(w / minW, 0.0, 1.0);
    w = max(w, minW);
    float s = position.y * (len + w) - 0.5 * w, t = (position.x - 0.5) * w; // along (round caps past both ends) and across
    gl_Position = projectionMatrix * vec4(a.xyz + dir * s + side * t, 1.0);
    vST = vec2(s, t); vLW = vec2(len, w); vC = aColour; vA = aEnd.w * fade;
  }`;
const STREAK_FS = `
  varying vec2 vST; varying vec2 vLW; varying vec3 vC; varying float vA;
  void main() {
    float s = vST.x, len = vLW.x, h = vLW.y * 0.5;
    float ds = s < 0.0 ? -s : (s > len ? s - len : 0.0);
    float r = length(vec2(ds, vST.y)) / h; // 0 on the middle line, 1 at the edge
    if (r >= 1.0) discard;
    float core = (1.0 - r) * (1.0 - r);
    float along = len > 1e-4 ? clamp(s / len, 0.0, 1.0) : 1.0; // 0 at the tail, 1 at the head
    float a = vA * core * (0.3 + 0.7 * along);
    gl_FragColor = vec4(vC * (1.0 + 1.6 * core * core) * a, 1.0); // white-hot down the middle
  }`;

class Streaks {
  constructor(scene, count) {
    this.count = count; this.n = 0;
    this.lines = 0; // tracer lines written after the sparks this frame
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (n, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.aStart = attr('aStart', 4); this.aEnd = attr('aEnd', 4); this.aColour = attr('aColour', 3);
    this.attrs = [this.aStart, this.aEnd, this.aColour];
    g.instanceCount = 0;
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 500 } }, vertexShader: STREAK_VS, fragmentShader: STREAK_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); // (the quad faces either way, by how the line lies)
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.p = Array.from({ length: count }, () => ({ x: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), life: 1, age: 0, s0: 0, s1: 0, a: 1, drag: 0, grav: 0, stretch: 0, cool: 0, floor: -1e9 }));
  }

  emit(x, v, { life = 0.3, size = [0.02, 0.01], alpha = 1, drag = 0, gravity = 0, colour = [9, 5, 2], stretch = 0.03, cool = 0, floor = -1e9 } = {}) {
    if (this.n >= this.count) return null;
    const p = this.p[this.n++];
    p.x.copy(x); p.v.copy(v); p.life = life; p.age = 0; p.s0 = size[0]; p.s1 = size[1]; p.a = alpha; p.drag = drag; p.grav = gravity;
    p.c.setRGB(colour[0], colour[1], colour[2]); p.stretch = stretch; p.cool = cool; p.floor = floor;
    return p;
  }

  // a line from a to b this frame only (tracers); written after the sparks
  line(a, b, width, colour, alpha = 1) {
    const i = this.n + this.lines;
    if (i >= this.count) return;
    this.lines++;
    const S = this.aStart.array, E = this.aEnd.array, C = this.aColour.array;
    S[i * 4] = a.x; S[i * 4 + 1] = a.y; S[i * 4 + 2] = a.z; S[i * 4 + 3] = width;
    E[i * 4] = b.x; E[i * 4 + 1] = b.y; E[i * 4 + 2] = b.z; E[i * 4 + 3] = alpha;
    C[i * 3] = colour[0]; C[i * 3 + 1] = colour[1]; C[i * 3 + 2] = colour[2];
  }

  // step the sparks; call before line() for this frame
  update(dt, camera, height) {
    this.material.uniforms.uScale.value = height * 0.5 * camera.projectionMatrix.elements[5];
    this.lines = 0;
    const S = this.aStart.array, E = this.aEnd.array, C = this.aColour.array;
    let i = 0;
    while (i < this.n) {
      const p = this.p[i];
      p.age += dt;
      if (p.age >= p.life) { this.n--; this.p[i] = this.p[this.n]; this.p[this.n] = p; continue; }
      p.v.y -= p.grav * dt;
      if (p.drag) p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.x.addScaledVector(p.v, dt);
      if (p.x.y < p.floor && p.v.y < 0) { p.x.y = p.floor; p.v.y *= -0.35; p.v.x *= 0.6; p.v.z *= 0.6; } // sparks skip off the floor
      const t = p.age / p.life, w = p.s0 + (p.s1 - p.s0) * t;
      let k = Math.min(p.stretch, 0.5 / (p.v.length() + 1e-6)); // never more than half a metre long
      S[i * 4] = p.x.x - p.v.x * k; S[i * 4 + 1] = p.x.y - p.v.y * k; S[i * 4 + 2] = p.x.z - p.v.z * k; S[i * 4 + 3] = w;
      E[i * 4] = p.x.x; E[i * 4 + 1] = p.x.y; E[i * 4 + 2] = p.x.z;
      E[i * 4 + 3] = p.a * (1 - t * t) * Math.min(1, p.age * 60 + 0.5);
      k = p.cool * t; // cooling: white-yellow to orange to dull red
      C[i * 3] = p.c.r * (1 - 0.45 * k); C[i * 3 + 1] = p.c.g * (1 - 0.8 * k); C[i * 3 + 2] = p.c.b * (1 - 0.95 * k);
      i++;
    }
  }

  // after the tracers: hand the live ones to the graphics card
  upload() {
    const n = this.n + this.lines;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    for (const a of this.attrs) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); }
  }

  clear() { this.n = 0; this.lines = 0; this.geometry.instanceCount = 0; }
}

// Debris: small solid pieces (wood splinters, brick and plaster chips, clods, spent cases) that fly, tumble, bounce on
// the floor below where they started and lie there a while, then shrink away. Lit like the world. One draw a shape.
class Debris {
  constructor(scene, geometry, count, material) {
    this.count = count; this.n = 0;
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1)); // makes the colour attribute now, so the shader is built with it
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.attrs = [this.mesh.instanceMatrix, this.mesh.instanceColor];
    scene.add(this.mesh);
    this.p = Array.from({ length: count }, () => ({ x: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), s: new THREE.Vector3(1, 1, 1), c: new THREE.Color(), spin: 0, life: 1, age: 0, floor: -1e9, bounce: 0.3, resting: false, trail: 0 }));
    this.onTrail = null; // (point, dt, strength) => void: smoke behind a burning piece
    this.onBounce = null; // (piece) => void: its first knock on the floor (a case's tinkle)
  }

  emit(x, v, { size = [0.01, 0.01, 0.01], colour = [0.5, 0.5, 0.5], life = 4, spin = 12, floor = -1e9, bounce = 0.3, trail = 0 } = {}) {
    if (this.n >= this.count) { // full: the oldest one goes
      let o = 0;
      for (let i = 1; i < this.n; i++) if (this.p[i].age > this.p[o].age) o = i;
      this.n--; const t = this.p[o]; this.p[o] = this.p[this.n]; this.p[this.n] = t;
    }
    const p = this.p[this.n++];
    p.x.copy(x); p.v.copy(v); p.s.set(size[0], size[1], size[2]); p.c.setRGB(colour[0], colour[1], colour[2]);
    p.q.setFromAxisAngle(_dz.set(signed(), signed(), signed()).normalize(), Math.random() * Math.PI * 2);
    p.axis.set(signed(), signed(), signed()).normalize();
    p.spin = spin * (0.5 + Math.random()); p.life = life * (0.8 + Math.random() * 0.4); p.age = 0; p.floor = floor; p.bounce = bounce; p.resting = false; p.trail = trail; p.knocked = false;
    return p;
  }

  update(dt) {
    let i = 0;
    while (i < this.n) {
      const p = this.p[i];
      p.age += dt;
      if (p.age >= p.life) { this.n--; this.p[i] = this.p[this.n]; this.p[this.n] = p; continue; }
      if (!p.resting) {
        p.v.y -= 9.8 * dt;
        p.x.addScaledVector(p.v, dt);
        p.q.premultiply(_dq.setFromAxisAngle(p.axis, p.spin * dt));
        const low = p.floor + Math.min(p.s.x, p.s.y, p.s.z) * 0.5;
        if (p.x.y < low) {
          p.x.y = low;
          if (!p.knocked) { p.knocked = true; this.onBounce?.(p); }
          if (Math.abs(p.v.y) < 0.9) { p.resting = true; this.layFlat(p); } else { p.v.y *= -p.bounce; p.v.x *= 0.5; p.v.z *= 0.5; p.spin *= 0.5; p.trail *= 0.5; }
        }
        if (p.trail > 0.05 && this.onTrail) this.onTrail(p.x, dt, p.trail);
      }
      const shrink = Math.min(1, (p.life - p.age) / 0.6); // gone over its last 0.6 s
      _dm.compose(p.x, p.q, _ds.copy(p.s).multiplyScalar(shrink));
      this.mesh.setMatrixAt(i, _dm);
      this.mesh.setColorAt(i, p.c);
      i++;
    }
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) {
      for (const a of this.attrs) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); }
    }
  }

  // landed: turned so its thinnest side is down, keeping its heading
  layFlat(p) {
    const s = p.s, k = s.x <= s.y && s.x <= s.z ? 0 : s.y <= s.z ? 1 : 2; // which local axis is the thin one
    _dv.set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(p.q);
    p.q.premultiply(_dq.setFromUnitVectors(_dv, _dz.set(0, Math.sign(_dv.y) || 1, 0)));
    p.v.set(0, 0, 0);
  }

  clear() { this.n = 0; this.mesh.count = 0; }
}

// soft puffs for smoke, dust and fire: four different ones in a 2 x 2 sheet, white, the shape in the alpha
function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * 128 + 64, oy = Math.floor(k / 2) * 128 + 64;
    g.save();
    g.beginPath(); g.rect(ox - 64, oy - 64, 128, 128); g.clip();
    for (let i = 0; i < 22; i++) { // lumps
      const a = Math.random() * Math.PI * 2, d = Math.random() ** 0.7 * 30, r = 14 + Math.random() * 22;
      const x = ox + Math.cos(a) * d, y = oy + Math.sin(a) * d;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const al = 0.1 + Math.random() * 0.16;
      grad.addColorStop(0, `rgba(255,255,255,${al})`); grad.addColorStop(0.6, `rgba(255,255,255,${al * 0.5})`); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad; g.fillRect(ox - 64, oy - 64, 128, 128);
    }
    for (let i = 0; i < 140; i++) { // fine grain
      const a = Math.random() * Math.PI * 2, d = Math.random() * 40;
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.08})`;
      g.fillRect(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    g.globalCompositeOperation = 'destination-in'; // fade to nothing well inside the tile's edge
    const m = g.createRadialGradient(ox, oy, 0, ox, oy, 60);
    m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.55, 'rgba(0,0,0,0.85)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = m; g.fillRect(ox - 64, oy - 64, 128, 128);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// bullet holes and scorch marks: eight in a 4 x 2 sheet, drawn once. Light rims are kept faint (decals are not lit).
// 0 wood (splintered), 1 plaster (white crater), 2 crater (brick, concrete: tinted), 3 metal (bright-rimmed dent),
// 4 ground (dark scuff), 5 glass (star crack), 6 scorch, 7 cloth (frayed)
const DECAL_TILE = { wood: 0, plaster: 1, tile: 1, brick: 2, concrete: 2, metal: 3, dirt: 4, sand: 4, grass: 4, asphalt: 4, glass: 5, scorch: 6, fabric: 7 };
function decalTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const blob = (x, y, r0, r1, col, n = 18, jag = 0.35) => { // an uneven ring-ish shape
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, r = Math.max(r0, r1 * (1 - jag * 0.5 + Math.random() * jag));
      g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.fillStyle = col; g.fill();
  };
  const hole = (x, y, r) => {
    const h = g.createRadialGradient(x, y, 0, x, y, r * 1.6);
    h.addColorStop(0, 'rgba(6,5,4,1)'); h.addColorStop(0.55, 'rgba(10,8,7,0.95)'); h.addColorStop(1, 'rgba(20,16,12,0)');
    g.fillStyle = h; g.beginPath(); g.arc(x, y, r * 1.6, 0, Math.PI * 2); g.fill();
  };
  const rays = (x, y, r0, r1, n, col, w) => {
    g.strokeStyle = col; g.lineWidth = w;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
      g.beginPath(); g.moveTo(x + Math.cos(a) * r0 * 0.8, y + Math.sin(a) * r0 * 0.8);
      g.lineTo(x + Math.cos(a + signed() * 0.15) * r, y + Math.sin(a + signed() * 0.15) * r); g.stroke();
    }
  };
  const tile = (k) => [(k % 4) * 128 + 64, Math.floor(k / 4) * 128 + 64];
  let [x, y] = tile(0); // wood: pale torn fibres round a dark hole
  blob(x, y, 12, 34, 'rgba(205,172,120,0.6)', 14, 0.6); rays(x, y, 10, 40, 11, 'rgba(225,195,140,0.55)', 3); hole(x, y, 13);
  [x, y] = tile(1); // plaster: a white crater, fine cracks
  blob(x, y, 12, 40, 'rgba(240,236,228,0.6)', 20, 0.4); blob(x, y, 9, 24, 'rgba(190,186,178,0.6)', 14, 0.3);
  rays(x, y, 18, 52, 6, 'rgba(60,55,50,0.4)', 1.2); hole(x, y, 12);
  [x, y] = tile(2); // crater: chipped, neutral (tinted per surface)
  blob(x, y, 12, 40, 'rgba(215,215,215,0.32)', 16, 0.55); blob(x, y, 10, 24, 'rgba(120,120,120,0.6)', 12, 0.4); hole(x, y, 13);
  [x, y] = tile(3); // metal: small hole, bright rim, dark dent
  g.fillStyle = 'rgba(30,30,30,0.35)'; g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(235,232,225,0.75)'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.stroke(); hole(x, y, 8);
  [x, y] = tile(4); // ground: a dark scuff and thrown grit
  let r = g.createRadialGradient(x, y, 0, x, y, 30);
  r.addColorStop(0, 'rgba(25,18,12,0.75)'); r.addColorStop(0.5, 'rgba(35,26,18,0.4)'); r.addColorStop(1, 'rgba(40,30,20,0)');
  g.fillStyle = r; g.fillRect(x - 64, y - 64, 128, 128);
  for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 40; g.fillStyle = `rgba(30,22,15,${0.3 + Math.random() * 0.4})`; g.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 2, 2); }
  hole(x, y, 9);
  [x, y] = tile(5); // glass: star crack
  rays(x, y, 5, 46, 11, 'rgba(235,245,245,0.7)', 1.2); g.strokeStyle = 'rgba(235,245,245,0.5)'; g.lineWidth = 1;
  g.beginPath(); g.arc(x, y, 14 + Math.random() * 6, 0, Math.PI * 2); g.stroke(); hole(x, y, 4);
  [x, y] = tile(6); // scorch: soot, streaked outwards
  r = g.createRadialGradient(x, y, 0, x, y, 62);
  r.addColorStop(0, 'rgba(8,7,6,0.9)'); r.addColorStop(0.35, 'rgba(12,10,8,0.75)'); r.addColorStop(0.75, 'rgba(18,15,12,0.3)'); r.addColorStop(1, 'rgba(20,16,12,0)');
  g.fillStyle = r; g.fillRect(x - 64, y - 64, 128, 128);
  rays(x, y, 20, 62, 40, 'rgba(10,8,6,0.25)', 3);
  [x, y] = tile(7); // cloth: a frayed dark hole
  rays(x, y, 8, 18, 16, 'rgba(25,20,18,0.6)', 1.5); hole(x, y, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Effects {
  /**
   * @param {THREE.Scene} scene
   * @param {object} [physics]  { world, ignore }: the Rapier world, so bits bounce on the real floor, and a collider
   *   (the player's) its rays skip
   */
  constructor(scene, { world = null, ignore = undefined, RAPIER = null } = {}) {
    this.scene = scene;
    this.world = world; this.ignore = ignore;
    this.ray = RAPIER && new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    const puffs = puffTexture();
    this.puffTex = puffs;
    this.sparks = new Streaks(scene, 800); // sparks and the tracers
    this.dust = new Particles(scene, 1600, false, puffs); // dust, grit and smoke
    const rough = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    this.chips = new Debris(scene, new THREE.IcosahedronGeometry(0.62, 0), 200, rough);
    this.splinters = new Debris(scene, new THREE.BoxGeometry(1, 1, 1), 160, rough);
    this.cases = new Debris(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, 10), 64, new THREE.MeshStandardMaterial({ color: '#c99a4a', roughness: 0.3, metalness: 1 }));
    this.debris = [this.chips, this.splinters, this.cases];
    this.sound = null; // a Sound, for the cases' tinkle
    this.cases.onBounce = (p) => { if (Math.random() < 0.25) this.sound?.play('shells', { at: p.x, volume: 0.3, rate: 0.85 + Math.random() * 0.3 }); };

    // bullet holes: one instanced quad, each showing one picture of the sheet, the oldest reused
    this.decalMax = 220;
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalTile = new THREE.InstancedBufferAttribute(new Float32Array(this.decalMax * 2), 2);
    decalGeo.setAttribute('tile', this.decalTile);
    const decalMat = new THREE.MeshBasicMaterial({ map: decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    decalMat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 tile;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * vec2(0.25, 0.5) + tile;');
    };
    this.decals = new THREE.InstancedMesh(decalGeo, decalMat, this.decalMax);
    this.decals.count = 0;
    this.decals.frustumCulled = false;
    this.decals.renderOrder = 1;
    this.decals.setColorAt(0, new THREE.Color(1, 1, 1));
    this.decalNext = 0;
    scene.add(this.decals);

    // tracers: a glowing head and a fading tail flying at 320 m/s, drawn as streak lines
    this.tracers = Array.from({ length: 24 }, () => ({ live: false, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, at: 0, len: 3, w: 1, c: TRACER, speed: 320, hit: false, hitAt: new THREE.Vector3(), hitN: new THREE.Vector3(), hitKind: 'dirt', hitDecal: true, hitDist: 0 }));
    this.trauma = 0; this.shakeT = 0; // screen shake
    this.heat = 0; // the gun barrel (smoke after a burst)
  }

  // the floor under a point (one ray down; the point's own height on level ground, or 1.5 m down if there is no world)
  floorBelow(point, n) {
    if (n && n.y > 0.7) return point.y;
    if (!this.world || !this.ray) return point.y - 1.5;
    const o = this.ray.origin;
    o.x = point.x + (n ? n.x * 0.06 : 0); o.y = point.y + 0.02; o.z = point.z + (n ? n.z * 0.06 : 0);
    const hit = this.world.castRay(this.ray, 6, true, undefined, undefined, this.ignore);
    return hit ? o.y - hit.timeOfImpact : point.y - 6;
  }

  // a bullet lands. kind: a surface (SURFACES below: wood, plaster, brick, metal, dirt, sand, grass, asphalt...)
  // or 'ground' (dirt). Sparks, grit, chips or splinters and a puff of the surface's own dust, then the hole.
  impact(point, normal, kind, decal = true) {
    const n = normal;
    if (kind === 'ground') kind = 'dirt';
    const S = SURFACES[kind] || SURFACES.wood, floor = this.floorBelow(point, n);
    if (kind === 'metal') {
      // a fan of hot sparks off the face, some skipping along the floor, a white pop, a wisp of dark smoke
      const count = 12;
      for (let i = 0; i < count; i++) {
        _v.copy(n).multiplyScalar(2 + Math.random() * 5).add(_w.set(signed(), signed() * 0.6 + 0.5, signed()).multiplyScalar(3));
        this.sparks.emit(point, _v, { life: 0.12 + Math.random() * 0.35, size: [0.014, 0.006], gravity: 9.8, drag: 1.2, colour: [10, 6.2, 2.6], stretch: 0.035, cool: 1, floor });
      }
      this.sparks.emit(point, _o.set(0, 0, 0), { life: 0.05, size: [0.22, 0.12], colour: [10, 7.5, 4.5], stretch: 0 });
      this.puff(point, n, 2, [0.2, 0.19, 0.18], 0.4, 0.3);
    } else if (kind === 'glass') {
      for (let i = 0; i < 10; i++) this.dust.emit(point, _v.copy(n).multiplyScalar(0.8 + Math.random() * 2).add(_w.set(signed(), signed(), signed())), { life: 0.3 + Math.random() * 0.3, size: [0.012, 0.008], gravity: 9.8, alpha: 0.9, colour: [1.5, 1.6, 1.6], floor, tile: 0 });
    } else {
      const ground = n.y > 0.6;
      // grit: fast, small, falling (thrown up in a tight spray off level ground: the "dirt kick")
      const grit = Math.round(S.grit * (ground ? 1 + S.kick : 1));
      for (let i = 0; i < grit; i++) {
        const up = ground && i < S.kick * 10;
        _v.copy(n).multiplyScalar(up ? 3.5 + Math.random() * 4 : 1.5 + Math.random() * 3).add(_w.set(signed(), signed(), signed()).multiplyScalar(up ? 0.9 : 1.6));
        this.dust.emit(point, _v, { life: 0.4 + Math.random() * 0.5, size: [S.gritSize, S.gritSize * 0.8], gravity: 9.8, drag: 0.8, alpha: 0.95, colour: S.grits, floor, spin: 0 });
      }
      // solid bits
      for (let i = 0; i < S.chips; i++) {
        const z = S.chipSize * (0.6 + Math.random() * 0.8);
        this.chips.emit(point, _v.copy(n).multiplyScalar(1.5 + Math.random() * 3).add(_w.set(signed(), signed() + 0.6, signed()).multiplyScalar(1.3)), { size: [z, z * (0.5 + Math.random() * 0.5), z * (0.7 + Math.random() * 0.6)], colour: shade(S.chipColour), life: 4, spin: 16, floor, bounce: 0.25 });
      }
      for (let i = 0; i < S.splinters; i++) {
        const raw = Math.random() < 0.8;
        this.splinters.emit(point, _v.copy(n).multiplyScalar(2 + Math.random() * 4).add(_w.set(signed(), signed() + 0.5, signed()).multiplyScalar(1.8)), { size: [0.003 + Math.random() * 0.004, 0.003 + Math.random() * 0.003, S.splinterLength * (0.5 + Math.random())], colour: shade(raw ? S.chipColour : S.paint || S.chipColour), life: 4, spin: 22, floor, bounce: 0.3 });
      }
      // a jet of fine dust spat straight out of the hole in the first moment, then the puff: the surface's dust hanging
      // and drifting (a little column off the ground)
      for (let i = 0; i < 5; i++) this.dust.emit(point, _v.copy(n).multiplyScalar(4 + Math.random() * 4).add(_w.set(signed(), signed(), signed()).multiplyScalar(0.8)), { life: 0.3 + Math.random() * 0.15, size: [0.03, 0.16 + Math.random() * 0.08], drag: 7, alpha: Math.min(0.9, S.puffAlpha * 1.1), colour: S.dust });
      this.puff(point, n, S.puffs, S.dust, S.puffAlpha, S.puffSize, ground ? S.kick : 0);
      // a dim flash where it struck; a spark now and then off stone and tarmac
      this.sparks.emit(point, _o.set(0, 0, 0), { life: 0.035, size: [0.09, 0.04], colour: [4, 3.2, 2.2], stretch: 0 });
      if (Math.random() < S.spark) for (let i = 0; i < 3; i++) this.sparks.emit(point, _v.copy(n).multiplyScalar(2 + Math.random() * 3).add(_w.set(signed(), signed(), signed()).multiplyScalar(2)), { life: 0.1 + Math.random() * 0.15, size: [0.01, 0.005], gravity: 9.8, colour: [10, 6, 2.5], cool: 1, floor });
    }
    if (decal) this.addDecal(point, n, S.decal, kind);
  }

  // dust hanging in the air off a surface. kick: how much of it rises as a column (bullets into the ground)
  puff(point, n, count, colour, alpha, size = 0.45, kick = 0) {
    for (let i = 0; i < count; i++) {
      const col = i < kick * 3;
      _v.copy(n).multiplyScalar(col ? 1.8 + Math.random() * 1.5 : 0.4 + Math.random() * 0.9).add(_w.set(signed(), Math.random() * 0.6, signed()).multiplyScalar(col ? 0.15 : 0.35));
      this.dust.emit(_o.copy(point).addScaledVector(n, 0.04), _v, { life: 1 + Math.random() * 0.9, size: [0.06, size * (0.8 + Math.random() * 0.6)], drag: col ? 2.6 : 2.2, gravity: -0.12, alpha: alpha * (0.7 + Math.random() * 0.4), colour, colourEnd: [colour[0] * 1.06, colour[1] * 1.06, colour[2] * 1.06] });
    }
  }

  // a hole or mark on a surface; kind picks the picture and its tint (DECAL_TILE, SURFACES)
  addDecal(point, normal, size, kind = 'wood') {
    // (its own scratch vectors: callers here pass _w, _o and the like as point and normal)
    _dp.copy(point); _dn.copy(normal);
    _m.lookAt(_dn, _d0.set(0, 0, 0), Math.abs(_dn.y) > 0.9 ? _du.set(1, 0, 0) : _du.set(0, 1, 0));
    _q.setFromRotationMatrix(_m).multiply(_q2.setFromAxisAngle(_du.set(0, 0, 1), Math.random() * Math.PI * 2));
    _m.compose(_dp.addScaledVector(_dn, 0.004), _q, _du.setScalar(size * (0.8 + Math.random() * 0.4)));
    const i = this.decalNext, t = DECAL_TILE[kind] ?? 0, tint = SURFACES[kind]?.tint || WHITE;
    this.decals.setMatrixAt(i, _m);
    this.decalTile.setXY(i, (t % 4) * 0.25, t < 4 ? 0.5 : 0); // the sheet's top row is v 0.5..1
    this.decals.setColorAt(i, _c.setRGB(tint[0], tint[1], tint[2]));
    this.decalNext = (i + 1) % this.decalMax;
    this.decals.count = Math.min(this.decalMax, this.decals.count + 1);
    this.decals.instanceMatrix.needsUpdate = true; this.decals.instanceColor.needsUpdate = true; this.decalTile.needsUpdate = true;
  }

  // a tracer from `from` to `to`; width: how many times thicker than the gun's own; colour: its glow (HDR)
  // speed (m/s) and length (m). hit: { at, n, kind, decal }, what the round strikes: drawn (impact) when the streak gets there, not at once.
  tracer(from, to, width = 1, colour = null, speed = 320, length = 0, hit = null) {
    const t = this.tracers.find((x) => !x.live) || this.tracers[0];
    if (t.live && t.hit) this.impact(t.hitAt, t.hitN, t.hitKind, t.hitDecal); // (the pool was full: the old one's hit is not lost)
    t.w = width;
    t.from.copy(from);
    t.dir.subVectors(to, from);
    t.dist = t.dir.length();
    t.dir.divideScalar(t.dist || 1);
    t.at = 0;
    t.len = length || 2.5 + Math.random();
    t.c = colour || TRACER;
    t.speed = speed;
    t.live = t.dist > 2;
    t.hit = !!hit;
    if (hit) {
      t.hitAt.copy(hit.at); t.hitN.copy(hit.n); t.hitKind = hit.kind; t.hitDecal = hit.decal !== false; t.hitDist = from.distanceTo(hit.at);
      if (!t.live) { t.hit = false; this.impact(t.hitAt, t.hitN, t.hitKind, t.hitDecal); } // too near for a streak: the hit shows at once
    }
  }

  // a shot: the barrel heats, a puff blown out of the muzzle hangs in the gun's own scene, a wisp from the port, now and then a spark
  gunShot(point, dir) {
    const B = FX.barrelSmoke;
    this.heat = Math.min(B.most, this.heat + B.perShot);
    const P = this.gunPuffs;
    if (P) {
      const m = this.gun.parts.muzzle.getWorldPosition(_gm), up = _gu.set(0, 1, 0).applyQuaternion(this.gun.camera.quaternion);
      for (let i = 0; i < 2; i++) P.emit(m, _v.copy(dir).multiplyScalar(1.4 + Math.random() * 2).addScaledVector(up, 0.12).add(_w.set(signed(), signed(), signed()).multiplyScalar(0.25)), oPuff(0.6 + Math.random() * 0.5, 0.015, 0.08 + Math.random() * 0.06, 5.5, FX.gunSmoke.puff));
      if (this.gun.parts.eject && Math.random() < 0.6) P.emit(this.gun.parts.eject.getWorldPosition(_ge), _v.copy(up).multiplyScalar(0.22).add(_w.set(signed(), signed(), signed()).multiplyScalar(0.08)), oPuff(0.6, 0.01, 0.05, 3, FX.gunSmoke.puff * 0.6));
    }
    if (Math.random() < 0.5) this.dust.emit(point, _v.copy(dir).multiplyScalar(1.2 + Math.random()), { life: 0.45, size: [0.03, 0.22], drag: 4, gravity: -0.2, alpha: 0.1, colour: [0.8, 0.79, 0.77] });
    for (let i = Math.random() < 0.4 ? Math.floor(1 + Math.random() * 3) : 0; i > 0; i--) this.sparks.emit(point, _v.copy(dir).multiplyScalar(12 + Math.random() * 10).add(_w.set(signed(), signed(), signed()).multiplyScalar(2.5)), { life: 0.05 + Math.random() * 0.07, size: [0.005, 0.003], colour: [10, 6, 2.2], stretch: 0.02 });
  }

  // The gun's own smoke pool, in the gun's scene. The gun is drawn over the world with a fresh depth, so smoke given out
  // in the world at the muzzle would hide behind it; drawn with the gun it shows in front of the barrel.
  attachGun(gun) {
    this.gun = gun;
    this.gunPuffs = new Particles(gun.viewScene, 900, false, this.puffTex);
    this.smokeT = 0;
    gun.fx = this;
  }

  // every frame: after a burst, thin wisps curl up off the hot barrel (firing: the trigger held)
  gunSmoke(dt, point, firing) {
    const B = FX.barrelSmoke;
    this.heat = Math.max(0, this.heat - B.fade * dt);
    this.smokeT = (this.smokeT || 0) + dt;
    if (firing || this.heat < B.from || !this.gunPuffs) return;
    const k = Math.min(1, (this.heat - B.from) / 0.6), W = FX.gunSmoke, t = this.smokeT;
    const m = this.gun.parts.muzzle.getWorldPosition(_gm), e = this.gun.parts.eject ? this.gun.parts.eject.getWorldPosition(_ge) : m;
    const sx = (Math.sin(t * 2.3) + 0.5 * Math.sin(t * 5.1 + 1)) * 0.03, sz = (Math.cos(t * 1.7) + 0.5 * Math.sin(t * 4.3 + 2)) * 0.03;
    for (let i = Effects.count(W.wisps * k, dt); i > 0; i--) {
      const along = Math.random() < 0.7 ? 0 : Math.random() * 0.55; // most off the muzzle, some along the hot barrel
      const o = oPuff(1.4 + Math.random() * 0.8, 0.004, 0.012 + Math.random() * 0.012, 0.5, W.wisp * k * (along ? 0.5 : 1));
      o.gravity = -0.05; o.spin = signed() * 0.4;
      this.gunPuffs.emit(_w.copy(m).lerp(e, along), _v.set(sx + signed() * 0.004, 0.16 + Math.random() * 0.05, sz + signed() * 0.004), o);
    }
  }

  // how many to emit this frame for a rate a second (the fraction carried by chance)
  static count(rate, dt) { return Math.floor(rate * dt + Math.random()); }

  // a spent case thrown from the ejection port: it tumbles, bounces and lies on the floor a while
  shell(point, v) {
    const floor = this.floorBelow(point, null);
    this.cases.emit(point, v, { size: [0.0114, 0.0228, 0.0114], colour: [1, 1, 1], life: FX.shells.life, spin: 30, floor, bounce: FX.shells.bounce });
  }

  // screen shake: trauma 0..1, squared, so small knocks stay small
  addShake(t) { this.trauma = Math.min(1, this.trauma + t); }
  // call once the camera is placed for the frame
  shakeCamera(cam, dt) {
    const S = FX.shake;
    this.trauma = Math.max(0, this.trauma - S.fade * dt);
    this.shakeT += dt;
    const a = this.trauma * this.trauma * S.angle, t = this.shakeT;
    if (a < 1e-6) return;
    cam.rotation.x += a * (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 21.3 + 1.7) * 0.4);
    cam.rotation.y += a * (Math.sin(t * 31.7 + 0.5) * 0.6 + Math.sin(t * 17.9 + 2.3) * 0.4);
    cam.rotation.z += a * 1.5 * (Math.sin(t * 27.9 + 1.1) * 0.6 + Math.sin(t * 13.3) * 0.4);
    cam.updateMatrixWorld();
  }

  // every frame: camera and the picture's height in pixels
  update(dt, camera, height) {
    this.dust.material.uniforms.bright.value = FX.dustLight;
    this.sparks.update(dt, camera, height);
    this.dust.update(dt, camera, height);
    for (const d of this.debris) d.update(dt);
    if (this.gunPuffs) {
      const P = this.gunPuffs, s = FX.gunSmoke.swirl * dt;
      const t = this.smokeT || 0; // it curls as it rises: one slow swirling flow moves them all, so a thread stays a thread
      for (let i = 0; i < P.n; i++) { const p = P.p[i], x = p.x; p.v.x += (Math.sin(x.y * 9 + t * 1.3) + 0.6 * Math.sin(x.z * 7 + t * 0.7)) * s; p.v.z += (Math.cos(x.y * 8 + t * 1.1) + 0.6 * Math.cos(x.x * 6 - t * 0.9)) * s; }
      P.material.uniforms.bright.value = FX.dustLight;
      P.update(dt, this.gun.viewCamera, height);
    }
    for (const t of this.tracers) {
      if (!t.live) continue;
      t.at += dt * t.speed;
      if (t.hit && t.at >= t.hitDist) { t.hit = false; this.impact(t.hitAt, t.hitN, t.hitKind, t.hitDecal); }
      const head = Math.min(t.at, t.dist), tail = Math.max(0, t.at - t.len);
      if (tail >= t.dist - 0.01) { if (!t.hit) t.live = false; continue; }
      this.sparks.line(_v.copy(t.from).addScaledVector(t.dir, tail), _w.copy(t.from).addScaledVector(t.dir, head), 0.014 * t.w, t.c, 1);
    }
    this.sparks.upload();
  }

  clear() {
    this.sparks.clear(); this.dust.clear(); this.gunPuffs?.clear();
    for (const d of this.debris) d.clear();
    this.decals.count = 0; this.decalNext = 0;
    for (const t of this.tracers) { t.live = false; t.hit = false; }
    this.trauma = this.heat = 0;
  }
}

// What each surface throws up when a bullet hits it: dust (colour, how many puffs, how see-through, how big), grit
// (colour, size, how many), chips (colour, size, how many), splinters (how many, how long; paint = the painted face),
// kick (level ground: how much is thrown up in a spray and a little column), spark (chance of a spark), decal (size of
// the hole) and tint (its colour over the picture). Colours are linear, 0..1; the dust is unlit, dimmed indoors.
const SURFACES = {
  wood: { dust: [0.72, 0.62, 0.48], puffs: 6, puffAlpha: 0.85, puffSize: 0.55, grits: [0.5, 0.38, 0.24], gritSize: 0.012, grit: 6, chipColour: [0.74, 0.6, 0.42], chipSize: 0.013, chips: 0, splinters: 6, splinterLength: 0.05, paint: [0.82, 0.8, 0.74], kick: 0, spark: 0, decal: 0.098 },
  plaster: { dust: [0.9, 0.88, 0.84], puffs: 8, puffAlpha: 0.825, puffSize: 0.675, grits: [0.85, 0.83, 0.78], gritSize: 0.01, grit: 9, chipColour: [0.9, 0.88, 0.84], chipSize: 0.018, chips: 5, splinters: 0, kick: 0, spark: 0, decal: 0.128 },
  tile: { dust: [0.88, 0.88, 0.86], puffs: 5, puffAlpha: 0.6, puffSize: 0.432, grits: [0.85, 0.85, 0.83], gritSize: 0.008, grit: 8, chipColour: [0.85, 0.85, 0.83], chipSize: 0.016, chips: 6, splinters: 0, kick: 0, spark: 0.15, decal: 0.09 },
  brick: { dust: [0.72, 0.5, 0.4], puffs: 8, puffAlpha: 0.825, puffSize: 0.675, grits: [0.5, 0.28, 0.2], gritSize: 0.012, grit: 9, chipColour: [0.55, 0.28, 0.2], chipSize: 0.023, chips: 6, splinters: 0, kick: 0, spark: 0.2, decal: 0.12, tint: [1, 0.72, 0.6] },
  concrete: { dust: [0.78, 0.76, 0.72], puffs: 8, puffAlpha: 0.825, puffSize: 0.675, grits: [0.6, 0.59, 0.56], gritSize: 0.012, grit: 9, chipColour: [0.62, 0.61, 0.58], chipSize: 0.021, chips: 6, splinters: 0, kick: 0.3, spark: 0.3, decal: 0.12, tint: [0.72, 0.72, 0.7] },
  asphalt: { dust: [0.52, 0.5, 0.47], puffs: 6, puffAlpha: 0.75, puffSize: 0.608, grits: [0.2, 0.2, 0.19], gritSize: 0.018, grit: 12, chipColour: [0.13, 0.13, 0.13], chipSize: 0.018, chips: 6, splinters: 0, kick: 0.5, spark: 0.35, decal: 0.12, tint: [0.5, 0.5, 0.5] },
  dirt: { dust: [0.66, 0.55, 0.41], puffs: 7, puffAlpha: 0.825, puffSize: 0.81, grits: [0.38, 0.3, 0.21], gritSize: 0.016, grit: 10, chipColour: [0.4, 0.31, 0.22], chipSize: 0.026, chips: 5, splinters: 0, kick: 1, spark: 0, decal: 0.165, tint: [0.85, 0.75, 0.65] },
  sand: { dust: [0.84, 0.73, 0.57], puffs: 8, puffAlpha: 0.825, puffSize: 0.878, grits: [0.78, 0.66, 0.48], gritSize: 0.012, grit: 16, chipColour: [0.7, 0.58, 0.42], chipSize: 0.016, chips: 0, splinters: 0, kick: 1.3, spark: 0, decal: 0.165, tint: [1, 0.9, 0.78] },
  grass: { dust: [0.6, 0.55, 0.42], puffs: 5, puffAlpha: 0.675, puffSize: 0.608, grits: [0.25, 0.38, 0.12], gritSize: 0.014, grit: 9, chipColour: [0.38, 0.3, 0.21], chipSize: 0.023, chips: 4, splinters: 4, splinterLength: 0.03, paint: [0.24, 0.4, 0.12], kick: 0.8, spark: 0, decal: 0.135, tint: [0.7, 0.75, 0.6] },
  fabric: { dust: [0.85, 0.8, 0.74], puffs: 5, puffAlpha: 0.45, puffSize: 0.297, grits: [0.8, 0.76, 0.7], gritSize: 0.008, grit: 6, chipColour: [0.8, 0.76, 0.7], chipSize: 0.01, chips: 0, splinters: 0, kick: 0, spark: 0, decal: 0.075 },
  glass: { decal: 0.105 },
  metal: { decal: 0.068 },
  scorch: {},
};

// what a material is made of, from its name (house, ground and prop materials are named in words); null if it says nothing

// the sound of a bullet landing on each surface
export const SURFACE_SOUND = { wood: 'hit-wood', plaster: 'hit-wood', fabric: 'hit-wood', metal: 'hit-metal', glass: 'hit-metal', tile: 'hit-ground', brick: 'hit-ground', concrete: 'hit-ground', asphalt: 'hit-ground', dirt: 'hit-ground', sand: 'hit-ground', grass: 'hit-ground' };

const WHITE = [1, 1, 1];
const TRACER = [14, 7, 2.4]; // the tracer's glow
const oGun = { life: 1, size: [0.01, 0.05], drag: 1, gravity: -0.15, alpha: 0.2, colour: [0.4, 0.41, 0.44], colourEnd: [0.52, 0.53, 0.55], spin: 0 };
function oPuff(life, s0, s1, drag, alpha) { oGun.life = life; oGun.size[0] = s0; oGun.size[1] = s1; oGun.drag = drag; oGun.alpha = alpha; oGun.gravity = -0.15; oGun.spin = signed() * 1.2; return oGun; }
const _shade = [0, 0, 0]; // (emit() copies it at once)
const shade = (c) => { const k = 0.82 + Math.random() * 0.36; _shade[0] = c[0] * k; _shade[1] = c[1] * k; _shade[2] = c[2] * k; return _shade; };
const POINT_ATTRS = ['position', 'color', 'size', 'alpha', 'turn'];
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _o = new THREE.Vector3();
const _gm = new THREE.Vector3(), _ge = new THREE.Vector3(), _gu = new THREE.Vector3();
const _c = new THREE.Color();
const _dp = new THREE.Vector3(), _dn = new THREE.Vector3(), _du = new THREE.Vector3(), _d0 = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _dz = new THREE.Vector3(), _dv = new THREE.Vector3(), _ds = new THREE.Vector3(), _dq = new THREE.Quaternion(), _dm = new THREE.Matrix4();
