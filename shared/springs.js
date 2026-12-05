// Smoothing and spring helpers for the camera feel. Both are exact solutions, so the motion is the
// same at any frame rate and a slow frame can't make a stiff spring blow up.

// Ease towards a target; tau = seconds to cover 63% of the gap.
export function approach(current, target, tau, dt) {
  return tau > 0 ? target + (current - target) * Math.exp(-dt / tau) : target;
}

export const clamp01 = (v) => Math.min(1, Math.max(0, v));

// A damped spring resting at 0, for kicks that wobble back (landing dip, footfalls, recoil in the view).
// freq in Hz; damping 1 settles with no overshoot, lower values bounce. impulse() adds speed.
export class Spring {
  constructor(freq, damping) {
    this.freq = freq;
    this.damping = damping;
    this.value = 0;
    this.velocity = 0;
  }

  reset() { this.value = this.velocity = 0; }

  impulse(v) { this.velocity += v; }

  // Advance by dt seconds with the closed-form solution of x'' + 2*damping*w*x' + w*w*x = 0.
  step(dt) {
    const x = this.value, v = this.velocity;
    if (x === 0 && v === 0) return 0;
    const w = 2 * Math.PI * this.freq, z = this.damping;
    let nx, nv;
    if (z < 0.999) { // bouncy
      const wd = w * Math.sqrt(1 - z * z), decay = Math.exp(-z * w * dt);
      const c = Math.cos(wd * dt), s = Math.sin(wd * dt), b = (v + z * w * x) / wd;
      nx = decay * (x * c + b * s);
      nv = decay * (v * c - (z * w * b + wd * x) * s);
    } else if (z <= 1.001) { // just settles
      const decay = Math.exp(-w * dt), b = v + w * x;
      nx = (x + b * dt) * decay;
      nv = (v - w * b * dt) * decay;
    } else { // slow and sluggish
      const r = w * Math.sqrt(z * z - 1), r1 = -z * w + r, r2 = -z * w - r;
      const c2 = (v - r1 * x) / (r2 - r1), c1 = x - c2;
      const e1 = Math.exp(r1 * dt), e2 = Math.exp(r2 * dt);
      nx = c1 * e1 + c2 * e2;
      nv = r1 * c1 * e1 + r2 * c2 * e2;
    }
    if (Math.abs(nx) < 1e-7 && Math.abs(nv) < 1e-6) nx = nv = 0;
    this.value = nx;
    this.velocity = nv;
    return nx;
  }
}
