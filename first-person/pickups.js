// Pickups: ammo boxes and first-aid kits on the ground. Walk over one to take it; it's back a while later, once you've
// stepped away. An ammo box only goes when you're short of rounds, a kit only when you're hurt.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const PICKUPS = {
  reach: 1.05, // metres from the feet
  scale: 1.35, // the models are drawn this much bigger than life, so they read from across a room
  ammo: { file: 'assets/models/ammo-box.glb', mags: 2, back: 40 }, // magazines' worth of rounds; seconds before it's back
  aid: { file: 'assets/models/first-aid.glb', health: 50, back: 45 },
};

export class Pickups {
  /** @param {THREE.Scene} scene  @param {string} [base] where assets/ is, relative to the page */
  constructor(scene, base = './') {
    this.scene = scene;
    this.base = base;
    this.list = [];
    this.receipt = ''; this.until = 0;
    this.time = 0;
  }

  async load() {
    const loader = new GLTFLoader(), url = (f) => new URL(f, new URL(this.base, location.href)).href;
    const [ammo, aid] = await Promise.all([loader.loadAsync(url(PICKUPS.ammo.file)), loader.loadAsync(url(PICKUPS.aid.file))]);
    this.models = { ammo: ammo.scene, aid: aid.scene };
    for (const m of Object.values(this.models)) m.traverse((o) => { if (o.name === 'shadow only') o.visible = false; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  // kind: 'ammo' or 'aid'; ground: the point on the floor it stands on
  add(kind, ground) {
    const mesh = this.models[kind].clone(true), box = new THREE.Box3().setFromObject(this.models[kind]);
    mesh.scale.setScalar(PICKUPS.scale);
    mesh.position.copy(ground);
    mesh.position.y -= box.min.y * PICKUPS.scale;
    this.scene.add(mesh);
    const p = { kind, mesh, readyAt: 0 };
    this.list.push(p);
    return p;
  }

  /**
   * Every frame.
   * @param {number} dt
   * @param {THREE.Vector3} feet  the player's feet
   * @param {object} gun  the Gun (ammo, reserve, reload())
   * @param {object} life  { health, maxHealth }: health is raised in place
   * @param {number} maxReserve  the most rounds that can be carried
   * @param {(pickup) => void} [onTake]
   */
  update(dt, feet, gun, life, maxReserve, onTake) {
    this.time += dt;
    const now = this.time;
    for (const p of this.list) {
      const d = feet.distanceToSquared(p.mesh.position);
      if (!p.mesh.visible && now >= p.readyAt && d > 2.5 ** 2) p.mesh.visible = true;
      if (!p.mesh.visible || d > PICKUPS.reach ** 2) continue;
      if (p.kind === 'ammo') {
        if (gun.reserve >= maxReserve) continue;
        const gain = Math.min(PICKUPS.ammo.mags * gun.magSize, maxReserve - gun.reserve);
        gun.reserve += gain;
        p.readyAt = now + PICKUPS.ammo.back;
        this.receipt = `Ammo box · +${gain} rounds`;
        if (gun.ammo === 0) gun.reload();
      } else {
        if (life.health >= life.maxHealth || life.health <= 0) continue;
        const gain = Math.min(PICKUPS.aid.health, life.maxHealth - life.health);
        life.health += gain;
        p.readyAt = now + PICKUPS.aid.back;
        this.receipt = `First aid · +${Math.ceil(gain)} health`;
      }
      p.mesh.visible = false;
      this.until = now + 2.5;
      onTake?.(p);
    }
  }

  // what was just picked up, for the HUD's news line; empty once it has shown a while
  message() { return this.time < this.until ? this.receipt : ''; }

  reset() { this.receipt = ''; this.until = 0; for (const p of this.list) { p.readyAt = 0; p.mesh.visible = true; } }
}
