// Range targets: plywood boards on a post that fall back when shot and stand up again a few seconds later. A board can
// also slide to and fro on a rail, or pop up for a moment and drop again.
import * as THREE from 'three';

const BOARD = { w: 0.56, h: 1.0, at: 0.5, back: 3.5 }; // metres; the board's foot is `at` high on its post; seconds down

// pale plywood with a dark figure and rings painted on
function boardTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#c9a877'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(120,80,40,${0.05 + Math.random() * 0.08})`; g.lineWidth = 1 + Math.random() * 3; g.beginPath(); const y = Math.random() * 512; g.moveTo(0, y); g.bezierCurveTo(80, y + 10, 170, y - 10, 256, y + 4); g.stroke(); }
  g.fillStyle = '#2b2622';
  g.beginPath(); g.arc(128, 120, 46, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(40, 512); g.lineTo(52, 250); g.quadraticCurveTo(128, 175, 204, 250); g.lineTo(216, 512); g.fill();
  g.strokeStyle = '#f2e6cc'; g.lineWidth = 5;
  for (const r of [22, 48, 74]) { g.beginPath(); g.arc(128, 330, r, 0, Math.PI * 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Targets {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.boardGeo = new THREE.BoxGeometry(BOARD.w, BOARD.h, 0.02).translate(0, BOARD.h / 2, 0);
    // three draws a board: the four edges, the painted face, the back
    this.boardGeo.clearGroups();
    this.boardGeo.addGroup(0, 24, 0); this.boardGeo.addGroup(24, 6, 1); this.boardGeo.addGroup(30, 6, 0);
    this.boardMats = [new THREE.MeshStandardMaterial({ color: '#b08d5f', roughness: 0.9 }), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.85 })];
    this.postGeo = new THREE.BoxGeometry(0.07, BOARD.at + 0.05, 0.07).translate(0, (BOARD.at + 0.05) / 2, 0);
    this.postMat = new THREE.MeshStandardMaterial({ color: '#8a6a45', roughness: 0.9 });
    this.box = new THREE.Box3(new THREE.Vector3(-BOARD.w / 2, 0, -0.03), new THREE.Vector3(BOARD.w / 2, BOARD.h, 0.03));
  }

  get down() { return this.list.filter((t) => t.down).length; }

  /**
   * A board standing at position (its foot), facing +z turned by yaw (radians).
   * @param {object} [options]
   * @param {number} [options.slide]  metres it runs to and fro, side to side across its face (0 = stands still)
   * @param {number} [options.speed]  metres a second at the middle of its run
   * @param {number[]} [options.popup]  [seconds up, seconds down]: it lies flat and stands up for a moment, out of time
   *   with the others
   */
  add(position, yaw = 0, { slide = 0, speed = 1.5, popup = null } = {}) {
    const root = new THREE.Group();
    root.position.copy(position);
    root.rotation.y = yaw;
    const post = new THREE.Mesh(this.postGeo, this.postMat);
    const hinge = new THREE.Group();
    hinge.position.y = BOARD.at;
    const board = new THREE.Mesh(this.boardGeo, this.boardMats);
    hinge.add(board);
    root.add(post, hinge);
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(root);
    const t = { root, hinge, board, down: 0, angle: 0, vel: 0, timer: 0, home: position.clone(), yaw, slide, speed, phase: Math.random() * 6.28,
      popup, hidden: !!popup, popTimer: popup ? Math.random() * popup[1] : 0 };
    if (popup) t.angle = -Math.PI / 2;
    this.list.push(t);
    return t;
  }

  // the nearest standing board a bullet crosses: { target, point, distance } or null
  raycast(origin, dir, maxDist) {
    let best = null;
    for (const t of this.list) {
      if (t.down || t.hidden) continue;
      t.board.updateMatrixWorld(true);
      _inv.copy(t.board.matrixWorld).invert();
      _ray.origin.copy(origin).applyMatrix4(_inv);
      _ray.direction.copy(dir).transformDirection(_inv);
      if (!_ray.intersectBox(this.box, _p)) continue;
      _p.applyMatrix4(t.board.matrixWorld);
      const d = _p.distanceTo(origin);
      if (d <= maxDist && (!best || d < best.distance)) best = { target: t, point: _p.clone(), distance: d };
    }
    return best;
  }

  // knocked flat; up again after BOARD.back seconds
  hit(h) {
    const t = h.target;
    t.down = 1; t.vel = -9; t.timer = BOARD.back;
  }

  update(dt) {
    for (const t of this.list) {
      if (t.slide) { // to and fro, easing at each end
        t.phase += dt * t.speed / (t.slide / 2);
        const off = Math.sin(t.phase) * t.slide / 2;
        t.root.position.set(t.home.x + Math.cos(t.yaw) * off, t.home.y, t.home.z - Math.sin(t.yaw) * off);
      }
      if (t.popup && !t.down && (t.popTimer -= dt) <= 0) { // up for a moment, then flat again
        t.hidden = !t.hidden;
        t.popTimer = t.hidden ? t.popup[1] * (0.7 + Math.random() * 0.6) : t.popup[0];
      }
      if (t.down) {
        t.vel -= 30 * dt;
        t.angle += t.vel * dt;
        if (t.angle < -Math.PI / 2) { t.angle = -Math.PI / 2; t.vel = -t.vel * 0.25; }
        if ((t.timer -= dt) <= 0) { t.down = 0; t.vel = 0; if (t.popup) { t.hidden = true; t.popTimer = t.popup[1]; } }
      } else t.angle += ((t.hidden ? -Math.PI / 2 : 0) - t.angle) * (1 - Math.exp(-(t.hidden ? 6 : 14) * dt));
      t.hinge.rotation.x = t.angle;
    }
  }

  reset() {
    for (const t of this.list) {
      t.down = 0; t.vel = 0; t.hidden = !!t.popup; t.angle = t.hidden ? -Math.PI / 2 : 0; t.hinge.rotation.x = t.angle;
      if (t.popup) t.popTimer = Math.random() * t.popup[1];
    }
  }
}

const _inv = new THREE.Matrix4(), _ray = new THREE.Ray(), _p = new THREE.Vector3();
