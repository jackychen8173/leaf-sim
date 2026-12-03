// The PATPD chemistry: auxin, PIN and plasmodesmata (Holloway et al. 2025, Eq. 1-4).
// A port of VirtualLeaf's PATPD.cpp (CellDynamics, CelltoCellTransport, WallDynamics, PINflux),
// checked against tissue-simulator's src/patpd.cc.
//
// State vector layout (nc cells, nw walls):
//   [0, nc)            A    auxin per cell
//   [nc, 2nc)          P    cytoplasmic PIN per cell
//   [2nc, 3nc)         Z    precursor / zone clock per cell
//   [3nc, 3nc+nw)      PIN on the c1 face of each wall
//   [3nc+nw, 3nc+2nw)  PIN on the c2 face of each wall
//   [3nc+2nw, 3nc+3nw) PD of each wall

import type { Params } from "./params";
import { OUTSIDE, boundaryFlags, cellArea, wallLength, type Tissue } from "./tissue";

/** Topology and geometry of a tissue, flattened into arrays for the solver. */
export interface Compiled {
  nc: number;
  nw: number;
  /** Interior walls only (both sides are cells). */
  ni: number;
  iw: Int32Array;   // wall index
  ic1: Int32Array;
  ic2: Int32Array;
  /** Geometry factors for flux_scaling: wall length / cell area, per interior wall, for each side. */
  s1: Float64Array;
  s2: Float64Array;
  boundary: Uint8Array;
  type: Int32Array;
  sinkWeight: Float64Array;
  sourceWalls: Float64Array;
  extraProd: Float64Array;
}

export function stateSize(c: Compiled): number {
  return 3 * c.nc + 3 * c.nw;
}

export function compile(t: Tissue): Compiled {
  const nc = t.cells.length, nw = t.walls.length;
  const interior: number[] = [];
  t.walls.forEach((w, i) => { if (w.c1 !== OUTSIDE && w.c2 !== OUTSIDE) interior.push(i); });
  const ni = interior.length;
  const areas = t.cells.map((cell) => cellArea(t, cell));
  const c: Compiled = {
    nc, nw, ni,
    iw: new Int32Array(ni), ic1: new Int32Array(ni), ic2: new Int32Array(ni),
    s1: new Float64Array(ni), s2: new Float64Array(ni),
    boundary: boundaryFlags(t),
    type: new Int32Array(nc),
    sinkWeight: new Float64Array(nc),
    sourceWalls: new Float64Array(nc),
    extraProd: new Float64Array(nc),
  };
  interior.forEach((wi, k) => {
    const w = t.walls[wi];
    const len = wallLength(t, w);
    c.iw[k] = wi; c.ic1[k] = w.c1; c.ic2[k] = w.c2;
    c.s1[k] = areas[w.c1] > 0 ? len / areas[w.c1] : 0;
    c.s2[k] = areas[w.c2] > 0 ? len / areas[w.c2] : 0;
  });
  t.cells.forEach((cell, i) => {
    c.type[i] = cell.type;
    c.sinkWeight[i] = cell.sinkWeight;
    c.sourceWalls[i] = cell.sourceWalls;
    c.extraProd[i] = cell.extraProd;
  });
  return c;
}

export function packState(t: Tissue, c: Compiled, y: Float64Array = new Float64Array(stateSize(c))): Float64Array {
  const { nc, nw } = c;
  for (let i = 0; i < nc; i++) { y[i] = t.A[i]; y[nc + i] = t.P[i]; y[2 * nc + i] = t.Z[i]; }
  const o = 3 * nc;
  for (let w = 0; w < nw; w++) { y[o + w] = t.pin1[w]; y[o + nw + w] = t.pin2[w]; y[o + 2 * nw + w] = t.pd[w]; }
  return y;
}

export function unpackState(y: Float64Array, t: Tissue, c: Compiled): void {
  const { nc, nw } = c;
  for (let i = 0; i < nc; i++) { t.A[i] = y[i]; t.P[i] = y[nc + i]; t.Z[i] = y[2 * nc + i]; }
  const o = 3 * nc;
  for (let w = 0; w < nw; w++) { t.pin1[w] = y[o + w]; t.pin2[w] = y[o + nw + w]; t.pd[w] = y[o + 2 * nw + w]; }
}

export type Derivs = (time: number, y: Float64Array, dy: Float64Array) => void;

/**
 * Net auxin flux through each interior wall, from c1 to c2 (positive = toward c2).
 * Same formula the derivatives use; exposed for drawing arrows and for tests.
 */
export function wallFluxes(c: Compiled, p: Params, y: Float64Array, out: Float64Array = new Float64Array(c.ni)): Float64Array {
  const { nc, nw } = c;
  const o1 = 3 * nc, o2 = o1 + nw, oD = o2 + nw;
  for (let k = 0; k < c.ni; k++) {
    const w = c.iw[k], i = c.ic1[k], j = c.ic2[k];
    const Ai = y[i], Aj = y[j];
    const Tw = c.boundary[i] !== c.boundary[j] ? p.transport / p.c : p.transport;
    out[k] = (p.D * y[oD + w] + p.diffusion) * (Ai - Aj)
      + Tw * y[o1 + w] * Ai / (p.ka + Ai)
      - Tw * y[o2 + w] * Aj / (p.ka + Aj);
  }
  return out;
}

export function makeDerivs(c: Compiled, p: Params): Derivs {
  const { nc, nw, ni, iw, ic1, ic2, s1, s2, boundary, type, sinkWeight, sourceWalls, extraProd } = c;
  const oP = nc, oZ = 2 * nc, o1 = 3 * nc, o2 = o1 + nw, oD = o2 + nw;
  const {
    D, transport, ka, leaf_tip_source, sam_auxin_breakdown, pin_breakdown_internal,
    van3prod, van3autokat, van3sat, sam_auxin, k2van3, k2_ceiling,
    aux1prod, aux1prodmeso, aux1decay, aux_cons, f,
    pin_prod, pin_breakdown, k1, r, kr, km, kap, e, d, k2, k3, diffusion,
  } = p;
  const Tmargin = transport / p.c;
  const intAbs = p.abs_mode > 0.5;
  const scaled = p.flux_scaling > 0.5;
  const sinkFixed = p.sink_fixed > 0.5;

  return (_time, y, dy) => {
    dy.fill(0);

    // --- CellDynamics, plus the per-cell sink / source terms of CelltoCellTransport
    for (let i = 0; i < nc; i++) {
      const A = y[i], P = y[oP + i];
      if (boundary[i]) {
        const Z = y[oZ + i];
        dy[i] += Z > f ? aux1prod * Z - aux1decay * A : -aux1decay * A;
        dy[oZ + i] += aux_cons;
      } else {
        dy[i] += aux1prodmeso - aux1decay * A;
      }
      dy[i] += extraProd[i] + sourceWalls[i] * leaf_tip_source;
      dy[oP + i] += pin_prod * A - pin_breakdown * P;
      const sw = sinkWeight[i];
      if (sw > 0 && !sinkFixed) {
        dy[i] += sw * (leaf_tip_source - sam_auxin_breakdown * A);
        dy[oP + i] -= sw * pin_breakdown_internal * P;
      }
    }

    // --- CelltoCellTransport + WallDynamics, interior walls only
    for (let k = 0; k < ni; k++) {
      const w = iw[k], i = ic1[k], j = ic2[k];
      const Ai = y[i], Aj = y[j];
      const Pi = y[oP + i], Pj = y[oP + j];
      const Pij = y[o1 + w], Pji = y[o2 + w];
      const Dij = y[oD + w];
      const bi = boundary[i], bj = boundary[j];
      const bothBoundary = bi === 1 && bj === 1;
      const sameType = type[i] === type[j];
      const Tw = bi !== bj ? Tmargin : transport;

      // Net flux i -> j: through PD (plus any plain diffusion) and through PIN each way.
      const phi = (D * Dij + diffusion) * (Ai - Aj) + Tw * Pij * Ai / (ka + Ai) - Tw * Pji * Aj / (ka + Aj);
      if (scaled) { dy[i] -= phi * s1[k]; dy[j] += phi * s2[k]; }
      else { dy[i] -= phi; dy[j] += phi; }

      // Plasmodesmata (one shared value per wall).
      if (Dij < k2_ceiling && !(bothBoundary && !sameType)) {
        let a = Math.abs(phi);
        if (intAbs) a = Math.floor(a);
        dy[oD + w] += van3prod * a * a + van3autokat * a + van3sat + sam_auxin * 0.5 * (Ai + Aj) - k2van3 * Dij;
      }

      // Membrane PIN on each face, taken from that cell's cytoplasmic pool.
      if (!(bothBoundary && !sameType)) {
        const base = bothBoundary ? 0 : k3;
        let pin12 = k1 * Pi * (Aj * r / (kr + Aj)) / (km + Pi) + base - k2 * Pij;
        if (phi > 0) pin12 += (Pi / (kap + Pi)) * (e * phi * phi + d * phi);
        let pin21 = k1 * Pj * (Ai * r / (kr + Ai)) / (km + Pj) + base - k2 * Pji;
        if (phi < 0) pin21 += (Pj / (kap + Pj)) * (e * phi * phi - d * phi);
        dy[o1 + w] += pin12; dy[o2 + w] += pin21;
        dy[oP + i] -= pin12; dy[oP + j] -= pin21;
      }
    }

    if (sinkFixed) {
      for (let i = 0; i < nc; i++) if (sinkWeight[i] > 0) dy[i] = 0;
    }
  };
}

/** Clamp PD after a solver step (MDX "PIN Min / Max"). No-op unless pd_max > 0. */
export function clampPd(c: Compiled, p: Params, y: Float64Array): void {
  if (!(p.pd_max > 0)) return;
  const oD = 3 * c.nc + 2 * c.nw;
  for (let k = 0; k < c.ni; k++) {
    const idx = oD + c.iw[k];
    if (y[idx] < p.pd_min) y[idx] = p.pd_min;
    else if (y[idx] > p.pd_max) y[idx] = p.pd_max;
  }
}
