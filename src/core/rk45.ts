// Adaptive Cash-Karp Runge-Kutta (5th order with a 4th-order error estimate).
// The same method VirtualLeaf (Numerical Recipes odeint / rkqs / rkck) and tissue-simulator
// (RK5Adaptive) use, with the same step-size rules.

import type { Derivs } from "./patpd";

export interface SolverOptions {
  /** Error tolerance (VirtualLeaf ode_accuracy, tissue-simulator tolerance). */
  eps: number;
  /** Largest step allowed. Infinity = no limit. */
  hMax: number;
  /** Smallest step before giving up. */
  hMin: number;
  /** Added to the error scale so values near 0 do not force tiny steps. NR uses 1e-30; tissue-simulator 1e-6. */
  tiny: number;
}

export const VLEAF_SOLVER: SolverOptions = { eps: 1e-4, hMax: Infinity, hMin: 1e-10, tiny: 1e-30 };
export const TISSUE_SOLVER: SolverOptions = { eps: 1e-4, hMax: 0.5, hMin: 1e-12, tiny: 1e-6 };

const SAFETY = 0.9, PGROW = -0.2, PSHRNK = -0.25, ERRCON = 1.89e-4;

const A2 = 0.2, A3 = 0.3, A4 = 0.6, A5 = 1.0, A6 = 0.875;
const B21 = 0.2;
const B31 = 3 / 40, B32 = 9 / 40;
const B41 = 0.3, B42 = -0.9, B43 = 1.2;
const B51 = -11 / 54, B52 = 2.5, B53 = -70 / 27, B54 = 35 / 27;
const B61 = 1631 / 55296, B62 = 175 / 512, B63 = 575 / 13824, B64 = 44275 / 110592, B65 = 253 / 4096;
const C1 = 37 / 378, C3 = 250 / 621, C4 = 125 / 594, C6 = 512 / 1771;
const DC1 = C1 - 2825 / 27648, DC3 = C3 - 18575 / 48384, DC4 = C4 - 13525 / 55296, DC5 = -277 / 14336, DC6 = C6 - 0.25;

export interface IntegrateResult {
  /** Step size to start the next call with. */
  hNext: number;
  steps: number;
  rejected: number;
}

export class Rk45 {
  private n: number;
  private k1: Float64Array; private k2: Float64Array; private k3: Float64Array;
  private k4: Float64Array; private k5: Float64Array; private k6: Float64Array;
  private yt: Float64Array; private yo: Float64Array; private ye: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.k1 = new Float64Array(n); this.k2 = new Float64Array(n); this.k3 = new Float64Array(n);
    this.k4 = new Float64Array(n); this.k5 = new Float64Array(n); this.k6 = new Float64Array(n);
    this.yt = new Float64Array(n); this.yo = new Float64Array(n); this.ye = new Float64Array(n);
  }

  /**
   * Advance y from t0 to t1 in place.
   * @param h0 step size to try first
   * @param afterStep called after each accepted step (e.g. to clamp values)
   */
  integrate(
    f: Derivs, y: Float64Array, t0: number, t1: number, h0: number, opt: SolverOptions,
    afterStep?: (t: number, y: Float64Array) => void,
  ): IntegrateResult {
    const n = this.n;
    const { k1, k2, k3, k4, k5, k6, yt, yo, ye } = this;
    let t = t0;
    let h = Math.min(Math.max(h0, opt.hMin), opt.hMax);
    let hNext = h;
    let steps = 0, rejected = 0;
    if (!(t1 > t0)) return { hNext: h, steps, rejected };

    for (;;) {
      f(t, y, k1);
      // A step that would overshoot the end is cut to land on it; remember the uncut size.
      const hFull = h;
      let cut = false;
      if (t + h >= t1 || t1 - (t + h) < 1e-12 * Math.max(1, Math.abs(t1))) { h = t1 - t; cut = true; }

      for (;;) {
        for (let i = 0; i < n; i++) yt[i] = y[i] + h * B21 * k1[i];
        f(t + A2 * h, yt, k2);
        for (let i = 0; i < n; i++) yt[i] = y[i] + h * (B31 * k1[i] + B32 * k2[i]);
        f(t + A3 * h, yt, k3);
        for (let i = 0; i < n; i++) yt[i] = y[i] + h * (B41 * k1[i] + B42 * k2[i] + B43 * k3[i]);
        f(t + A4 * h, yt, k4);
        for (let i = 0; i < n; i++) yt[i] = y[i] + h * (B51 * k1[i] + B52 * k2[i] + B53 * k3[i] + B54 * k4[i]);
        f(t + A5 * h, yt, k5);
        for (let i = 0; i < n; i++) yt[i] = y[i] + h * (B61 * k1[i] + B62 * k2[i] + B63 * k3[i] + B64 * k4[i] + B65 * k5[i]);
        f(t + A6 * h, yt, k6);

        let errMax = 0;
        for (let i = 0; i < n; i++) {
          yo[i] = y[i] + h * (C1 * k1[i] + C3 * k3[i] + C4 * k4[i] + C6 * k6[i]);
          ye[i] = h * (DC1 * k1[i] + DC3 * k3[i] + DC4 * k4[i] + DC5 * k5[i] + DC6 * k6[i]);
          const scale = Math.abs(y[i]) + Math.abs(h * k1[i]) + opt.tiny;
          const err = Math.abs(ye[i] / scale);
          if (err > errMax) errMax = err;
        }
        errMax /= opt.eps;

        if (errMax <= 1 || !Number.isFinite(errMax) && h <= opt.hMin) {
          // Accept.
          const grown = errMax > ERRCON ? SAFETY * h * Math.pow(errMax, PGROW) : 5 * h;
          // If this step was cut short to hit t1, do not let the cut shrink the next step.
          hNext = cut ? Math.max(grown, hFull) : grown;
          if (hNext > opt.hMax) hNext = opt.hMax;
          break;
        }
        // Reject: shrink (by no more than 10x) and retry.
        rejected++;
        const shrunk = Number.isFinite(errMax) ? SAFETY * h * Math.pow(errMax, PSHRNK) : 0.1 * h;
        h = Math.max(shrunk, 0.1 * h);
        cut = false;
        if (h < opt.hMin) {
          throw new Error(`Solver step became too small at t = ${t} (h = ${h}). The model may have blown up.`);
        }
      }

      for (let i = 0; i < n; i++) y[i] = yo[i];
      t += h;
      steps++;
      if (afterStep) afterStep(t, y);
      if (cut || t >= t1) return { hNext, steps, rejected };
      h = hNext;
    }
  }
}
