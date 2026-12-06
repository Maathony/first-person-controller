// Doors that open by themselves as you walk up to them, as the Test Site's do:
//  - a shut door starts to open when you come within DOORS.openAt of it heading for it (or right in front, looking at it)
//  - it swings away from you, on a springy hinge that bumps off its stop, and only as far as it can before it would hit
//    a wall (so it never swings into a wall, and a side with no room is never used)
//  - it stays open while you're within DOORS.holdAt, and shuts DOORS.closeAfter seconds after you've gone further off
//  - each leaf has a box collider that moves with it, so it pushes things and you can't walk through it
//
//   const doors = new Doors({ RAPIER, world, scene, player });
//   doors.add({ x, z, y, width, height, along: 'x' | 'z', hinge: -1 | 1, material });
//   // every frame, before player.update(dt):
//   doors.update(dt);
import * as THREE from 'three';

export const DOORS = {
  openAt: 1.4, // metres from your middle to the shut door when it starts to open
  heading: 0.5, // ...if you're coming at it at least this fast (metres a second); or looking at it from closer in
  holdAt: 2.0, // it stays open while you're this near, and never shuts onto you
  closeAfter: 1.5, // seconds you've been further away than holdAt before it shuts
  open: 100, // degrees it swings at most
  swing: { hz: 1.4, damping: 0.45, bump: 0.3 }, // opening: a lively spring that meets the stop at speed and bounces back a little
  close: { hz: 0.9, damping: 1 }, // shutting: a gentle one
  thick: 0.04, // the leaf's thickness, metres
};

export class Doors {
  /** @param {{ RAPIER, world, scene: THREE.Scene, player }} args  player: the FirstPersonController */
  constructor({ RAPIER, world, scene, player }) {
    Object.assign(this, { RAPIER, world, scene, player });
    this.list = [];
  }

  /**
   * A door in a gap in a wall.
   * @param {object} d
   * @param {number} d.x  @param {number} d.z  the middle of the doorway on the floor  @param {number} [d.y] the floor's height
   * @param {number} [d.width]  @param {number} [d.height]  the leaf's size, metres
   * @param {'x'|'z'} d.along  which way the wall runs
   * @param {1|-1} [d.hinge]  which end of the doorway the hinge is on (the + or - end along the wall)
   * @param {THREE.Material} d.material
   */
  add({ x, z, y = 0, width = 0.9, height = 2.05, along, hinge = -1, material }) {
    const u = along === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1); // along the wall
    const n = new THREE.Vector3(u.z, 0, -u.x); // across it
    const pivot = new THREE.Group(); // on the hinge line, turning about y
    pivot.position.set(x, y, z).addScaledVector(u, hinge * width / 2);
    pivot.rotation.y = Math.atan2(-u.z, u.x); // so the leaf's +x runs along the wall
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(width - 0.02, height - 0.01, DOORS.thick), material);
    leaf.position.set(-hinge * width / 2, height / 2, 0); // from the hinge across the doorway
    leaf.castShadow = leaf.receiveShadow = true;
    pivot.add(leaf);
    this.scene.add(pivot);
    const { RAPIER, world } = this;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid((width - 0.02) / 2, (height - 0.01) / 2, DOORS.thick / 2), body);
    const door = { pivot, leaf, body, collider, u, n, hinge, width, height, y, mid: new THREE.Vector3(x, y, z), k: 0, v: 0, target: 0, dir: 0, away: 0 };
    door.room = { 1: this.freeSwing(door, 1), '-1': this.freeSwing(door, -1) }; // how far each way it can go
    this.pose(door);
    this.list.push(door);
    return door;
  }

  // the leaf turned `angle` radians from shut (+ swings towards +n)
  leafAt(door, angle) {
    door.pivot.rotation.y = Math.atan2(-door.u.z, door.u.x) - door.hinge * angle;
    door.pivot.updateMatrixWorld(true);
    return door.leaf.matrixWorld;
  }

  // how far it can swing one way before it touches anything fixed, tried every 5 degrees as a slightly smaller board
  freeSwing(door, sign) {
    const { RAPIER, world } = this, shape = new RAPIER.Cuboid((door.width - 0.14) / 2, (door.height - 0.25) / 2, 0.012);
    let free = 0;
    for (let a = 5; a <= DOORS.open; a += 5) {
      const m = this.leafAt(door, sign * a * Math.PI / 180);
      _p.setFromMatrixPosition(m); _q.setFromRotationMatrix(m);
      if (world.intersectionWithShape(_p, _q, shape, RAPIER.QueryFilterFlags.ONLY_FIXED)) break;
      free = a * Math.PI / 180;
    }
    return free;
  }

  pose(door) {
    const m = this.leafAt(door, door.dir * door.room[door.dir] * door.k || 0);
    _p.setFromMatrixPosition(m); _q.setFromRotationMatrix(m);
    door.body.setTranslation(_p, true);
    door.body.setRotation(_q, true);
  }

  // every frame, before the player moves
  update(dt) {
    dt = Math.min(dt, 0.1);
    const pl = this.player, f = pl.position, v = pl.velocity;
    const lookX = -Math.sin(pl.yaw), lookZ = -Math.cos(pl.yaw);
    for (const door of this.list) {
      const { u, n, mid, width } = door;
      let dist = Infinity, side = 0;
      if (f.y > door.y - 1.2 && f.y < door.y + 1) { // on the door's floor, not the one above or below
        const px = f.x - mid.x, pz = f.z - mid.z, t = THREE.MathUtils.clamp(px * u.x + pz * u.z, -width / 2, width / 2);
        dist = Math.hypot(px - u.x * t, pz - u.z * t);
        side = px * n.x + pz * n.z;
      }
      const to = side > 0 ? -1 : 1; // which way across is towards the door
      const heading = (v.x * n.x + v.z * n.z) * to, facing = (lookX * n.x + lookZ * n.z) * to;
      const away = side > 0 ? -1 : 1; // the way it should swing: away from you
      if (door.k === 0 && door.target === 0) {
        if (dist < DOORS.openAt && (heading > DOORS.heading || (facing > 0.7 && dist < DOORS.openAt * 0.6))) {
          door.dir = door.room[away] > 0.5 ? away : door.room[-away] > 0.5 ? -away : 0; // (no room that way: the other)
          if (door.dir) { door.target = 1; door.away = 0; }
        }
      } else if (dist < DOORS.holdAt) door.away = 0;
      else if ((door.away += dt) > DOORS.closeAfter) door.target = 0;

      if (door.k !== door.target || door.v) {
        const S = door.target ? DOORS.swing : DOORS.close, w = 2 * Math.PI * S.hz;
        door.v += (w * w * (door.target - door.k) - 2 * S.damping * w * door.v) * dt;
        door.k += door.v * dt;
        if (door.k > 1) { door.k = 1; if (door.v > 0) door.v *= -(S.bump || 0); } // the stop
        if (door.k < 0) { door.k = 0; door.v = 0; } // the frame
        if (Math.abs(door.v) < 0.01 && Math.abs(door.target - door.k) < 0.002) { door.v = 0; door.k = door.target; }
        if (door.k === 0) door.dir = 0; // shut: free to go either way next time
        this.pose(door);
      }
    }
  }

  reset() { for (const door of this.list) { door.k = door.v = door.target = door.dir = door.away = 0; this.pose(door); } }
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion();
