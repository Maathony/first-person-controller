// The shooter's HUD, drawn in the page over the canvas: what to do (top left), a count and the clock (top right), the
// crosshair, a hit marker, which way damage came from, health (bottom left), ammo (bottom right), a red edge when hurt,
// a line of news, and an end card. Styled by hud.css, which the page links. Each part is written to the page only when
// what it shows has changed, not every frame.
const DEG = Math.PI / 180;
const GUN_ICON = '<svg viewBox="0 0 120 40" aria-hidden="true"><path d="M0 13 26 11v10L8 27H0zM26 10h44v11H26zM70 11.5h22v8H70zM92 13.5h22v4H92zM108 8h2.5v6H108zM30 6h3v4.5h-3zM58 21h9l-2 18h-9zM36 21h9l-4 13h-8zM45 26h12v1.5H45zM49 21h1.5v4H49z"/></svg>';

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export class Hud {
  constructor(parent = document.body) {
    const el = document.createElement('div');
    el.id = 'hud';
    el.innerHTML = `
      <div class="hud-obj" hidden><b></b></div>
      <div class="hud-count" hidden><div class="hud-tally"><b class="hud-left"></b><span class="hud-of"></span></div><em class="hud-what"></em><div class="hud-pips"><i></i></div><div class="hud-time"></div></div>
      <div class="hud-cross"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i></div>
      <div class="hud-hit"><i></i><i></i><i></i><i></i></div>
      <div class="hud-dir"><i></i></div>
      <div class="hud-ammo"><em>Reload (R)</em><div class="hud-rounds"><b></b><span></span></div><div class="hud-gun">${GUN_ICON}</div></div>
      <div class="hud-vital"><span class="hud-plus"></span><b class="hud-hp"></b><div class="hud-health"><i></i></div></div>
      <div class="hud-hurt"></div>
      <div class="hud-message" role="status"></div>
      <div class="hud-end" hidden><div class="card"><h1></h1><p class="what"></p><p class="next"></p></div></div>`;
    parent.appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, {
      el, obj: q('.hud-obj'), count: q('.hud-count'), left: q('.hud-left'), of: q('.hud-of'), what: q('.hud-what'), pips: q('.hud-pips'),
      time: q('.hud-time'), cross: q('.hud-cross'), hitEl: q('.hud-hit'), dir: q('.hud-dir'), ammo: q('.hud-ammo b'), reserve: q('.hud-ammo span'),
      reload: q('.hud-ammo em'), hp: q('.hud-hp'), bar: q('.hud-health i'), vital: q('.hud-vital'), hurtEl: q('.hud-hurt'),
      messageEl: q('.hud-message'), endEl: q('.hud-end'),
    });
    this.shown = {};
    this.hitT = 0; this.hitLen = 0.25; this.hurtT = 0; this.dirT = 0;
    this.onEnd = null; // the end card was clicked
    this.endEl.addEventListener('click', () => this.onEnd?.());
  }

  // write only on a change
  set(key, value, write) { if (this.shown[key] !== value) { this.shown[key] = value; write(value); } }

  objective(text) { this.set('obj', text, (v) => { this.obj.hidden = !v; this.obj.firstChild.textContent = v || ''; }); }
  // the top right corner: left of / of, with a label; hidden until first set
  tally(left, of, label) {
    this.count.hidden = false;
    this.set('left', left, (v) => { this.left.textContent = v; this.pips.style.setProperty('--n', v); });
    this.set('of', of, (v) => { this.of.textContent = `/ ${v}`; this.pips.style.setProperty('--of', v); });
    this.set('what', label, (v) => { this.what.textContent = v; });
  }
  message(text) { this.set('msg', text, (v) => { this.messageEl.textContent = v || ''; }); }
  // hidden: put away (a pause screen is up)
  set hidden(on) { this.el.classList.toggle('away', on); }

  // a hit answers at once: the marker pops and fades (0.25 s, a kill 0.45 s)
  hit(kill = false) {
    this.hitT = this.hitLen = kill ? 0.45 : 0.25;
    this.hitEl.classList.toggle('kill', kill);
  }

  // hurt: angle = where it came from, radians round from straight ahead (positive to the right); null for no arc
  hurt(angle = null, amount = 0.6) {
    this.hurtT = Math.min(1, this.hurtT + amount);
    if (angle === null) return;
    this.dir.style.transform = `rotate(${angle}rad)`;
    this.dirT = 1;
  }

  end(title, what, next) {
    this.endEl.querySelector('h1').textContent = title;
    this.endEl.querySelector('.what').textContent = what;
    this.endEl.querySelector('.next').textContent = next;
    this.endEl.hidden = false;
  }
  hideEnd() { this.endEl.hidden = true; }

  /**
   * Every frame.
   * @param {number} dt
   * @param {object} s  gun (the Gun: ammo, reserve, reloading, spread, ads, sprintT), magSize, health, maxHealth,
   *   fov (the world camera's, degrees), time (seconds, for the clock), live (false hides the crosshair)
   */
  update(dt, { gun, magSize, health, maxHealth = 100, fov, time = 0, live = true }) {
    const lowAmmo = gun.ammo <= magSize * 0.25, hp = Math.max(0, Math.ceil(health));
    this.set('time', Math.floor(time), (v) => { this.time.textContent = clock(v); });
    this.set('ammo', gun.ammo, (v) => { this.ammo.textContent = v; });
    this.set('reserve', gun.reserve, (v) => { this.reserve.textContent = `/ ${v}`; });
    this.set('reload', lowAmmo && !gun.reloading && gun.reserve > 0, (on) => { this.reload.style.opacity = on ? 1 : 0; });
    this.set('lowAmmo', lowAmmo, (on) => { this.ammo.classList.toggle('low', on); });
    this.set('hp', hp, (v) => { this.hp.textContent = v; this.bar.style.width = `${(v / maxHealth) * 100}%`; });
    this.set('lowHp', health < maxHealth * 0.35, (on) => { this.vital.classList.toggle('low', on); });
    // crosshair: the gap shows the spread; gone at the sights, and faint while sprinting or reloading
    const gap = Math.tan(gun.spread * DEG) / Math.tan((fov * DEG) / 2) * (innerHeight / 2);
    this.cross.style.setProperty('--gap', `${Math.max(4, gap).toFixed(1)}px`);
    this.cross.style.opacity = live ? Math.max(0, 1 - gun.ads * 2.5) * (1 - gun.sprintT) * (gun.reloading ? 0.35 : 1) : 0;
    this.hitT -= dt;
    const hk = Math.max(0, this.hitT / this.hitLen);
    this.hitEl.style.opacity = hk > 0 ? Math.min(1, hk * 1.6).toFixed(2) : 0;
    this.hitEl.style.transform = `scale(${(1 + 0.4 * hk * hk).toFixed(3)})`;
    this.hurtT = Math.max(0, this.hurtT - dt * 1.6);
    const low = health > 0 ? Math.max(0, 1 - health / (maxHealth * 0.35)) * 0.45 : 0.8;
    this.hurtEl.style.opacity = Math.min(1, Math.max(this.hurtT, low)).toFixed(2);
    this.dirT = Math.max(0, this.dirT - dt * 1.2);
    this.dir.style.opacity = this.dirT.toFixed(2);
  }
}
