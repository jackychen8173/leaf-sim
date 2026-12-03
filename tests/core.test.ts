import { describe, expect, it } from "vitest";
import { defaultParams, withParams } from "../src/core/params";
import { compile, makeDerivs, packState, stateSize } from "../src/core/patpd";
import { Rk45, VLEAF_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { OUTSIDE, boundaryFlags, cellArea, checkTissue } from "../src/core/tissue";
import { makeRectangle, makeSemicircle, sourceRanges } from "../src/tissues/grid";

/** Small repeatable random numbers. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

describe("grid tissues", () => {
  it("builds the 40x12 strip like generate_patpd.py", () => {
    const t = makeRectangle();
    expect(checkTissue(t)).toEqual([]);
    expect(t.cells.length).toBe(480);
    expect(t.walls.length).toBe(1012);
    expect(t.nodeX.length).toBe(533);
    expect(sourceRanges(12, 5, 1).map((r) => r[0])).toEqual([1, 3, 6, 8, 10]);
    const sources = t.cells.map((c, i) => (c.type === 1 ? i : -1)).filter((i) => i >= 0);
    expect(sources).toEqual([39 * 12 + 1, 39 * 12 + 3, 39 * 12 + 6, 39 * 12 + 8, 39 * 12 + 10]);
    expect(t.cells.filter((c) => c.sinkWeight > 0).length).toBe(12);
    expect(t.Z[39 * 12 + 6]).toBe(0);
    expect(t.Z[39 * 12 + 1]).toBe(-0.1);
    expect(t.Z[39 * 12 + 2]).toBe(-10);
    expect(t.Z[5 * 12 + 5]).toBe(0);
    expect(cellArea(t, t.cells[100])).toBeCloseTo(1, 12);
    expect(Array.from(boundaryFlags(t)).reduce((a, b) => a + b, 0)).toBe(2 * 12 + 2 * 38);
  });

  it("builds the half-disc leaf like generate_patpd.py", () => {
    const t = makeSemicircle();
    expect(checkTissue(t)).toEqual([]);
    expect(t.cells.length).toBe(500);
    expect(t.walls.length).toBe(1060);
    expect(t.nodeX.length).toBe(561);
    expect(sourceRanges(50, 5, 1).map((r) => r[0])).toEqual([8, 16, 24, 33, 42]);
    expect(t.cells.filter((c) => c.sinkWeight > 0).length).toBe(92);
  });
});

describe("solver", () => {
  it("integrates exponential decay to the requested accuracy", () => {
    const rk = new Rk45(1);
    const y = new Float64Array([1]);
    const res = rk.integrate((_t, yy, dy) => { dy[0] = -yy[0]; }, y, 0, 5, 0.1, VLEAF_SOLVER);
    expect(y[0]).toBeCloseTo(Math.exp(-5), 5);
    expect(res.steps).toBeGreaterThan(3);
  });

  it("lands exactly on the end time across several calls", () => {
    const rk = new Rk45(1);
    const y = new Float64Array([0]);
    let h = 0.5;
    for (let k = 0; k < 10; k++) {
      h = rk.integrate((_t, _y, dy) => { dy[0] = 1; }, y, k * 0.3, (k + 1) * 0.3, h, VLEAF_SOLVER).hNext;
    }
    expect(y[0]).toBeCloseTo(3, 10);
  });
});

describe("PATPD chemistry", () => {
  it("transport moves auxin and PIN without creating or losing any", () => {
    const t = makeRectangle({ rows: 6, cols: 5, nSources: 1, zoneZ: [0], sinkBase: false });
    const rand = rng(7);
    for (let i = 0; i < t.cells.length; i++) { t.A[i] = 5 * rand(); t.P[i] = 2 * rand(); }
    for (let w = 0; w < t.walls.length; w++) {
      if (t.walls[w].c2 === OUTSIDE) continue;
      t.pin1[w] = rand(); t.pin2[w] = rand(); t.pd[w] = rand();
    }
    const p = withParams({ aux1prod: 0, aux1decay: 0, aux1prodmeso: 0, k3: 0.001 });
    const c = compile(t);
    const y = packState(t, c);
    const dy = new Float64Array(stateSize(c));
    makeDerivs(c, p)(0, y, dy);
    const nc = c.nc, nw = c.nw;
    let dA = 0, dPin = 0, expectPin = 0, scale = 0;
    for (let i = 0; i < nc; i++) {
      dA += dy[i]; scale += Math.abs(dy[i]);
      dPin += dy[nc + i];
      expectPin += p.pin_prod * t.A[i] - p.pin_breakdown * t.P[i];
    }
    for (let w = 0; w < nw; w++) dPin += dy[3 * nc + w] + dy[3 * nc + nw + w];
    expect(scale).toBeGreaterThan(1);
    expect(Math.abs(dA)).toBeLessThan(1e-12 * scale);
    expect(dPin).toBeCloseTo(expectPin, 12);
  });

  it("matches PATPD.cpp worked by hand on one margin-to-interior wall", () => {
    // 3x3 grid: cell 4 is the only interior cell; cell 1 (below it) is a margin cell.
    const t = makeRectangle({ rows: 3, cols: 3, nSources: 1, zoneZ: [0], sinkBase: false });
    const w = t.walls.findIndex((x) => (x.c1 === 1 && x.c2 === 4) || (x.c1 === 4 && x.c2 === 1));
    expect(w).toBeGreaterThanOrEqual(0);
    const flip = t.walls[w].c1 === 4;
    const Ai = 3, Aj = 1, Pi = 0.5, Pj = 0.25, Pij = 0.2, Pji = 0.1, Dij = 0.7;   // i = cell 1, j = cell 4
    t.A[1] = Ai; t.A[4] = Aj; t.P[1] = Pi; t.P[4] = Pj;
    t.pd[w] = Dij;
    if (flip) { t.pin1[w] = Pji; t.pin2[w] = Pij; } else { t.pin1[w] = Pij; t.pin2[w] = Pji; }
    const p = defaultParams();
    const c = compile(t);
    const dy = new Float64Array(stateSize(c));
    makeDerivs(c, p)(0, packState(t, c), dy);

    const T = p.transport / p.c;   // one margin cell, one interior cell
    const phi = p.D * Dij * (Ai - Aj) + T * Pij * Ai / (p.ka + Ai) - T * Pji * Aj / (p.ka + Aj);
    const dD = p.van3prod * phi * phi + p.van3sat - p.k2van3 * Dij;
    const utgI = p.k1 * Pi * (Aj * p.r / (p.kr + Aj)) / (p.km + Pi);
    const wtfI = (Pi / (p.kap + Pi)) * (p.e * phi * phi + p.d * phi);
    const dPij = utgI + wtfI - p.k2 * Pij;
    const utgJ = p.k1 * Pj * (Ai * p.r / (p.kr + Ai)) / (p.km + Pj);
    const dPji = utgJ - p.k2 * Pji;   // flux is away from i, so no with-the-flux term for j

    const nc = c.nc, nw = c.nw;
    expect(phi).toBeGreaterThan(0);
    expect(dy[3 * nc + 2 * nw + w]).toBeCloseTo(dD, 14);
    expect(dy[3 * nc + (flip ? nw : 0) + w]).toBeCloseTo(dPij, 14);
    expect(dy[3 * nc + (flip ? 0 : nw) + w]).toBeCloseTo(dPji, 14);
    // Interior cell 4 only exchanges auxin through this wall (its other neighbours hold no auxin and no PD).
    expect(dy[4]).toBeCloseTo(phi - p.aux1decay * Aj, 14);
    expect(dy[nc + 4]).toBeCloseTo(p.pin_prod * Aj - p.pin_breakdown * Pj - dPji
      // cell 4 also places PIN up the gradient toward its other neighbours (they hold no auxin, so 0)
      , 14);
  });

  it("freezes PD and PIN on walls between margin cells of different zones", () => {
    const t = makeRectangle({ rows: 4, cols: 4, nSources: 1, zoneZ: [0.5], sinkBase: false });
    const src = t.cells.findIndex((c) => c.type === 1);
    const sim = new Simulation(t, defaultParams());
    sim.advance(50);
    const flags = boundaryFlags(t);
    let frozen = 0, live = 0;
    t.walls.forEach((w, i) => {
      if (w.c2 === OUTSIDE) return;
      const other = w.c1 === src ? w.c2 : w.c2 === src ? w.c1 : -1;
      if (other < 0) return;
      if (flags[other]) { frozen++; expect(t.pd[i]).toBe(0); expect(t.pin1[i]).toBe(0); expect(t.pin2[i]).toBe(0); }
      else { live++; expect(t.pd[i]).toBeGreaterThan(0); }
    });
    expect(frozen).toBe(2);
    expect(live).toBe(1);
  });

  it("with no auxin, PD settles at beta / gamma", () => {
    const t = makeRectangle({ rows: 5, cols: 5, nSources: 1, zoneZ: [-10], sinkBase: false });
    const p = withParams({ leaf_tip_source: 0 });
    const sim = new Simulation(t, p);
    sim.advance(400);
    const src = t.cells.findIndex((c) => c.type === 1);
    t.walls.forEach((w, i) => {
      if (w.c2 === OUTSIDE) return;
      if (w.c1 === src || w.c2 === src) return;   // source-to-margin walls are frozen
      expect(t.pd[i]).toBeCloseTo(p.van3sat / p.k2van3, 6);
    });
    expect(sim.totalAuxin()).toBe(0);
  });

  it("MDX switches: fixed sink holds its value and PD is clamped", () => {
    const t = makeRectangle({ rows: 5, cols: 3, nSources: 1, zoneZ: [0.5], sinkBase: true });
    const p = withParams({ sink_fixed: 1, pd_min: 0.1, pd_max: 0.3, flux_scaling: 1 });
    const sim = new Simulation(t, p);
    sim.advance(100);
    t.cells.forEach((c, i) => { if (c.sinkWeight > 0) expect(t.A[i]).toBe(0); });
    let maxPd = 0;
    t.walls.forEach((w, i) => { if (w.c2 !== OUTSIDE) maxPd = Math.max(maxPd, t.pd[i]); });
    expect(maxPd).toBeLessThanOrEqual(0.3);
    expect(maxPd).toBeGreaterThan(0.29);
  });
});
