// VirtualLeaf mechanics: how the leaf grows and how cells divide.
//
// Follows VirtualLeaf2021's Mesh::DisplaceNodes / Mesh::InsertNode (src/GUI/mesh.cpp),
// Cell::DivideOverAxis / Cell::DivideWalls (src/GUI/cell.cpp) and PATPD::CellHouseKeeping
// (src/Models/PATPD/PATPD.cpp).
//
// One VirtualLeaf time step is:
//   1. sweep()        every node tries one small random move; moves that lower the energy are kept
//   2. insertNodes()  wall segments stretched past the yielding threshold get a new node (wall yielding)
//   3. if the sweep released less energy than energy_threshold (the tissue is near rest):
//        houseKeeping()  margin cells raise their target area; cells above twice the base area divide
//        then the chemistry advances by rd_dt (done by the caller)
//
// Energy:  sum over cells (area - targetArea)^2  +  lambda_length * sum over cell edges w * (length - L0)^2
// where L0 is the node target spacing and w = rel_perimeter_stiffness on the leaf's outer edge, else 1.
// (Interior edges are counted once from each of their two cells, outer edges once: hence the weight.)

import { OUTSIDE, boundaryFlags, cellCentroid, newCell, signedArea, sizeState, type Tissue, type Wall } from "../tissue";

export interface MechParams {
  /** Metropolis temperature. */
  T: number;
  lambda_length: number;
  /** A segment longer than this many target spacings gets a new node. */
  yielding_threshold: number;
  /** Width of the square a node's trial move is drawn from. */
  mc_stepsize: number;
  energy_threshold: number;
  rel_perimeter_stiffness: number;
  /** A cut closer than this fraction of a segment to an existing node reuses that node. */
  collapse_node_threshold: number;
  // PATPD growth rule: target-area increments per housekeeping call for margin cells
  rho0: number;
  rho1: number;
  c0: number;
  /** Added when rho1 < Z < rho0. Paper Table 5: G2. */
  mu: number;
  /** Added when Z < c0. */
  nu: number;
  /** Added otherwise (auxin-producing cells). Paper Table 5: G1. */
  gamma: number;
  vessel_inh_level: number;
  cell_expansion_rate: number;
  vessel_expansion_rate: number;
  /** Chemistry time per step. */
  rd_dt: number;
  /** 1 = reject moves that push a leaf-edge node into another cell (not in VirtualLeaf; stops the edge folding over). */
  keep_edge_out: number;
  /**
   * Above 0: every cell (not only the margin) raises its target area by this much per step, and the
   * PATPD margin rule is skipped. The leaf then enlarges evenly and keeps its outline. Not in VirtualLeaf.
   */
  uniform_growth: number;
  /** Multiplies every target-area increment (1 = the rates above as they are). The page's "Growth speed". */
  growth_scale: number;
  /** 1 = ignore tissue.arcCentreX: the leaf edge is not held on a half-circle and takes whatever shape the cells give it. */
  free_edge: number;
  /**
   * Grass-style growth (not in VirtualLeaf), on when grass_division_zone > 0 and the leaf has a pinned base.
   * Cells whose centre is within grass_division_zone of the base enlarge and divide. Cells in the next
   * grass_elongation_zone enlarge without dividing, up to grass_max_area times the base area. Cells beyond
   * that are mature and do not change. The PATPD margin rule is skipped. Lengths are in the leaf's own units.
   */
  grass_division_zone: number;
  grass_elongation_zone: number;
  /** Target-area increment per step for cells in the two growing zones. */
  grass_growth: number;
  grass_max_area: number;
}

export const MECH_DEFAULTS: MechParams = {
  T: 1, lambda_length: 100, yielding_threshold: 4, mc_stepsize: 0.4, energy_threshold: 1000,
  rel_perimeter_stiffness: 2, collapse_node_threshold: 0.05,
  rho0: 0, rho1: -1, c0: -1, mu: 1.4, nu: 1, gamma: 0.2,
  vessel_inh_level: 1, cell_expansion_rate: 0.15, vessel_expansion_rate: 0.25,
  rd_dt: 10, keep_edge_out: 0, uniform_growth: 0, growth_scale: 1, free_edge: 0,
  grass_division_zone: 0, grass_elongation_zone: 0, grass_growth: 0, grass_max_area: 3,
};

/** Read the mechanics and growth values from a VirtualLeaf <parameter> block. */
export function mechParamsFromVleaf(raw: Record<string, number | number[] | string>): MechParams {
  const p = { ...MECH_DEFAULTS };
  for (const key of Object.keys(p) as (keyof MechParams)[]) {
    const v = raw[key];
    if (typeof v === "number" && Number.isFinite(v)) p[key] = v;
  }
  return p;
}

/** Small repeatable random number generator (mulberry32). */
export function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Owner { cell: number; prev: number; next: number; }

function segmentsCross(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): boolean {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export class VleafMechanics {
  readonly t: Tissue;
  p: MechParams;
  private rand: () => number;
  /** Cell areas, kept up to date move by move. */
  area: number[] = [];
  /** +1 when a cell's nodes run anticlockwise, -1 when clockwise. */
  private orient: number[] = [];
  private owners: Owner[][] = [];
  private nodeOuter: Uint8Array = new Uint8Array(0);
  private nodeWalls: number[][] = [];
  private queue = new Map<string, [number, number]>();
  /** Totals since construction, for reporting. */
  accepted = 0;
  tried = 0;
  nodesInserted = 0;
  divisions = 0;
  failedDivisions = 0;

  constructor(tissue: Tissue, params: MechParams, seed = 1) {
    if (!(tissue.nodeTargetLength > 0)) throw new Error("This leaf has no node target spacing, so VirtualLeaf mechanics cannot run on it.");
    this.t = tissue;
    this.p = params;
    this.rand = makeRandom(seed);
    this.rebuild();
    this.fitArc();
  }

  /** Radius of the half-circle the leaf edge is held on (0 when the leaf has none). */
  arcRadius = 0;
  private cornerA = -1;
  private cornerB = -1;

  /**
   * For a semicircle leaf (tissue.arcCentreX set): size the half-circle to the cells' total target area
   * and put every edge node that is not on the base onto it. The two base corners sit where it meets the base.
   */
  fitArc(): void {
    const t = this.t, cx = t.arcCentreX, by = t.pinY;
    if (cx === undefined || by === undefined || this.p.free_edge > 0.5) return;
    const X = t.nodeX, Y = t.nodeY;
    let total = 0;
    for (const cell of t.cells) total += cell.targetArea;
    const R = Math.sqrt(2 * total / Math.PI);
    this.arcRadius = R;
    let a = -1, b = -1;
    for (let n = 0; n < X.length; n++) {
      if (!this.nodeOuter[n]) continue;
      if (Y[n] === by) {
        if (a < 0 || X[n] < X[a]) a = n;
        if (b < 0 || X[n] > X[b]) b = n;
        continue;
      }
      const dx = X[n] - cx, dy = Y[n] - by, d = Math.hypot(dx, dy);
      if (d > 0) { X[n] = cx + dx * R / d; Y[n] = by + dy * R / d; }
    }
    this.cornerA = a; this.cornerB = b;
    if (a >= 0) X[a] = cx - R;
    if (b >= 0) X[b] = cx + R;
    t.cells.forEach((cell, ci) => { this.area[ci] = Math.abs(signedArea(t, cell)); });
  }

  /** Recompute the lookup tables after cells, walls or rings change. */
  rebuild(): void {
    const t = this.t;
    const nn = t.nodeX.length;
    this.area = []; this.orient = [];
    this.owners = Array.from({ length: nn }, () => []);
    this.nodeWalls = Array.from({ length: nn }, () => []);
    this.nodeOuter = new Uint8Array(nn);
    t.cells.forEach((cell, ci) => {
      const s = signedArea(t, cell);
      this.area.push(Math.abs(s));
      this.orient.push(s >= 0 ? 1 : -1);
      const ring = cell.nodes, n = ring.length;
      for (let k = 0; k < n; k++) {
        this.owners[ring[k]].push({ cell: ci, prev: ring[(k + n - 1) % n], next: ring[(k + 1) % n] });
      }
    });
    t.walls.forEach((w, wi) => {
      for (const node of w.nodes) {
        this.nodeWalls[node].push(wi);
        if (w.c2 === OUTSIDE) this.nodeOuter[node] = 1;
      }
    });
  }

  private moveSelfIntersects(cell: number, node: number, nx: number, ny: number, prev: number, next: number): boolean {
    const { nodeX: X, nodeY: Y } = this.t;
    const ring = this.t.cells[cell].nodes, n = ring.length;
    for (let j = 0; j < n; j++) {
      const a = ring[j], b = ring[(j + 1) % n];
      if (a === node || b === node) continue;
      if (a !== prev && b !== prev && segmentsCross(X[prev], Y[prev], nx, ny, X[a], Y[a], X[b], Y[b])) return true;
      if (a !== next && b !== next && segmentsCross(nx, ny, X[next], Y[next], X[a], Y[a], X[b], Y[b])) return true;
    }
    return false;
  }

  /** One Monte Carlo sweep over all nodes. Returns the total energy change (negative = energy released). */
  sweep(): number {
    const t = this.t, p = this.p;
    const X = t.nodeX, Y = t.nodeY;
    const L0 = t.nodeTargetLength;
    const yieldAt = p.yielding_threshold * L0;
    const pinY = t.pinY;
    const channel = t.channelX;
    const arcX = pinY === undefined || p.free_edge > 0.5 ? undefined : t.arcCentreX;
    const nn = X.length;
    const order = new Int32Array(nn);
    for (let i = 0; i < nn; i++) order[i] = i;
    for (let i = nn - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    const deltas: number[] = [];
    let sum = 0;
    const guard = p.keep_edge_out > 0.5;
    if (guard) this.updateBoxes();

    for (let q = 0; q < nn; q++) {
      const node = order[q];
      const own = this.owners[node];
      if (own.length === 0) continue;
      let rx = p.mc_stepsize * (this.rand() - 0.5);
      let ry = p.mc_stepsize * (this.rand() - 0.5);
      const ox = X[node], oy = Y[node];
      if (pinY !== undefined && this.nodeOuter[node]) {
        if (oy === pinY) {
          ry = 0;                                            // base nodes slide along the base only
          if (arcX !== undefined) {
            if (node === this.cornerA || node === this.cornerB) continue;      // corners stay put
            if (Math.abs(ox + rx - arcX) >= this.arcRadius) continue;
          }
        } else if (arcX !== undefined) {
          // Edge nodes slide along the half-circle only.
          const dx = ox + rx - arcX, dy = oy + ry - pinY, d = Math.hypot(dx, dy);
          if (d === 0) continue;
          const px = arcX + dx * this.arcRadius / d, py = pinY + dy * this.arcRadius / d;
          if ((py - pinY) * (oy - pinY) <= 0) continue;      // would cross the base line
          rx = px - ox; ry = py - oy;
        }
      }
      const nx = ox + rx, ny = oy + ry;
      if (channel && this.nodeOuter[node] && (nx < channel[0] || nx > channel[1])) continue;   // fixed leaf width
      let areaDh = 0, lengthDh = 0, rejected = false;
      deltas.length = 0;
      this.tried++;

      for (const o of own) {
        if (this.moveSelfIntersects(o.cell, node, nx, ny, o.prev, o.next)) { rejected = true; break; }
        const x1 = X[o.prev], y1 = Y[o.prev], x2 = X[o.next], y2 = Y[o.next];
        const w1 = this.nodeOuter[node] && this.nodeOuter[o.prev] ? p.rel_perimeter_stiffness : 1;
        const w2 = this.nodeOuter[node] && this.nodeOuter[o.next] ? p.rel_perimeter_stiffness : 1;

        const dA = this.orient[o.cell] * 0.5 * (rx * (y2 - y1) + ry * (x1 - x2));
        const gap = this.area[o.cell] - t.cells[o.cell].targetArea;
        areaDh += dA * (2 * gap + dA);
        deltas.push(dA);

        const oldL1 = Math.hypot(ox - x1, oy - y1), oldL2 = Math.hypot(ox - x2, oy - y2);
        const newL1 = Math.hypot(nx - x1, ny - y1), newL2 = Math.hypot(nx - x2, ny - y2);
        if (oldL1 > yieldAt) this.enqueue(o.prev, node);
        if (oldL2 > yieldAt) this.enqueue(node, o.next);
        lengthDh += w1 * ((newL1 - L0) * (newL1 - L0) - (oldL1 - L0) * (oldL1 - L0))
          + w2 * ((newL2 - L0) * (newL2 - L0) - (oldL2 - L0) * (oldL2 - L0));
      }
      if (rejected) continue;
      if (guard && this.nodeOuter[node] && this.insideOtherCell(node, nx, ny)) continue;

      const dh = areaDh + p.lambda_length * lengthDh;
      if (dh < 0 || this.rand() < Math.exp(-dh / p.T)) {
        for (let k = 0; k < own.length; k++) this.area[own[k].cell] += deltas[k];
        X[node] = nx; Y[node] = ny;
        sum += dh;
        this.accepted++;
      }
    }
    return sum;
  }

  private boxes = new Float64Array(0);

  private updateBoxes(): void {
    const t = this.t, nc = t.cells.length;
    if (this.boxes.length !== 4 * nc) this.boxes = new Float64Array(4 * nc);
    for (let c = 0; c < nc; c++) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of t.cells[c].nodes) {
        const x = t.nodeX[n], y = t.nodeY[n];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      this.boxes[4 * c] = x0; this.boxes[4 * c + 1] = y0; this.boxes[4 * c + 2] = x1; this.boxes[4 * c + 3] = y1;
    }
  }

  /** Would this edge node, moved to (x, y), lie inside a cell it does not belong to? (The leaf edge folding into the leaf.) */
  private insideOtherCell(node: number, x: number, y: number): boolean {
    const t = this.t, X = t.nodeX, Y = t.nodeY, b = this.boxes;
    const own = this.owners[node];
    const nc = b.length / 4;
    for (let c = 0; c < nc; c++) {
      if (x < b[4 * c] || x > b[4 * c + 2] || y < b[4 * c + 1] || y > b[4 * c + 3]) continue;
      let mine = false;
      for (const o of own) if (o.cell === c) { mine = true; break; }
      if (mine) continue;
      const ring = t.cells[c].nodes, n = ring.length;
      let inside = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = X[ring[i]], yi = Y[ring[i]], xj = X[ring[j]], yj = Y[ring[j]];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  }

  private enqueue(a: number, b: number): void {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (!this.queue.has(key)) this.queue.set(key, [a, b]);
  }

  /** Put a new node at (x, y) between the adjacent nodes a and b, in every ring and wall path holding that segment. */
  private insertBetween(a: number, b: number, x: number, y: number): number {
    const t = this.t;
    const cells = new Set<number>();
    for (const o of this.owners[a]) cells.add(o.cell);
    const hits: Array<{ ring: number[]; at: number }> = [];
    for (const ci of cells) {
      const ring = t.cells[ci].nodes, n = ring.length;
      for (let k = 0; k < n; k++) {
        const u = ring[k], v = ring[(k + 1) % n];
        if ((u === a && v === b) || (u === b && v === a)) { hits.push({ ring, at: k + 1 }); break; }
      }
    }
    if (hits.length === 0) return -1;
    const m = t.nodeX.length;
    t.nodeX.push(x); t.nodeY.push(y);
    for (const h of hits) h.ring.splice(h.at, 0, m);
    for (const wi of this.nodeWalls[a]) {
      const path = t.walls[wi].nodes;
      for (let k = 0; k + 1 < path.length; k++) {
        const u = path[k], v = path[k + 1];
        if ((u === a && v === b) || (u === b && v === a)) { path.splice(k + 1, 0, m); break; }
      }
    }
    return m;
  }

  /** Wall yielding: add a node in the middle of every segment queued during the sweep. Returns how many were added. */
  insertNodes(): number {
    if (this.queue.size === 0) return 0;
    const t = this.t;
    let added = 0;
    for (const [a, b] of this.queue.values()) {
      const m = this.insertBetween(a, b, (t.nodeX[a] + t.nodeX[b]) / 2, (t.nodeY[a] + t.nodeY[b]) / 2);
      if (m >= 0) added++;
    }
    this.queue.clear();
    if (added > 0) { this.nodesInserted += added; this.rebuild(); }
    return added;
  }

  /**
   * PATPD::CellHouseKeeping for every cell present at the start of the call:
   * margin cells raise their target area, and any cell larger than twice the base area divides.
   * Returns the number of divisions (the caller must rebuild the chemistry if it is above 0).
   */
  houseKeeping(): number {
    const t = this.t, p = this.p;
    const count = t.cells.length;
    let margin = boundaryFlags(t);
    let divided = 0;
    for (let i = 0; i < count; i++) {
      const cell = t.cells[i];
      const g = p.growth_scale;
      let mayDivide = true;
      if (p.grass_division_zone > 0 && t.pinY !== undefined) {
        const fromBase = Math.abs(cellCentroid(t, cell)[1] - t.pinY);
        if (fromBase < p.grass_division_zone) {
          cell.targetArea += g * p.grass_growth;
        } else {
          mayDivide = false;
          if (fromBase < p.grass_division_zone + p.grass_elongation_zone && cell.targetArea < p.grass_max_area * t.baseArea) {
            cell.targetArea += g * p.grass_growth;
          }
        }
      } else if (p.uniform_growth > 0) {
        cell.targetArea += g * p.uniform_growth;
      } else if (margin[i]) {
        const Z = t.Z[i], A = t.A[i];
        if (Z < p.rho0 && Z > p.rho1) cell.targetArea += g * p.mu;
        else if (Z < p.c0) cell.targetArea += g * p.nu;
        else cell.targetArea += g * p.gamma;
        if (A > p.vessel_inh_level && Z > 0) cell.targetArea += g * p.cell_expansion_rate * A / (p.vessel_expansion_rate + A);
      }
      if (mayDivide && t.baseArea > 0 && this.area[i] > 2 * t.baseArea) {
        if (this.divide(i)) { divided++; margin = boundaryFlags(t); }
      }
    }
    this.fitArc();
    return divided;
  }

  /** Direction of the cell's short axis (unit vector) and its centroid. */
  private shortAxis(ci: number): { cx: number; cy: number; ux: number; uy: number } {
    const t = this.t, ring = t.cells[ci].nodes, n = ring.length;
    let a = 0, mx = 0, my = 0, ixx = 0, iyy = 0, ixy = 0;
    for (let k = 0; k < n; k++) {
      const x0 = t.nodeX[ring[k]], y0 = t.nodeY[ring[k]];
      const x1 = t.nodeX[ring[(k + 1) % n]], y1 = t.nodeY[ring[(k + 1) % n]];
      const c = x0 * y1 - x1 * y0;
      a += c;
      mx += (x0 + x1) * c; my += (y0 + y1) * c;
      ixx += (x0 * x0 + x0 * x1 + x1 * x1) * c;
      iyy += (y0 * y0 + y0 * y1 + y1 * y1) * c;
      ixy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * c;
    }
    a /= 2;
    const cx = mx / (6 * a), cy = my / (6 * a);
    // Second moments about the centroid (signs cancel for either winding).
    const sxx = ixx / 12 / a - cx * cx, syy = iyy / 12 / a - cy * cy, sxy = ixy / 24 / a - cx * cy;
    const lambda = (sxx + syy) / 2 + Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy);
    // Long axis = eigenvector of the larger eigenvalue.
    let lx = sxy, ly = lambda - sxx;
    if (Math.hypot(lx, ly) < 1e-12 * (Math.abs(lambda) + 1e-300)) { lx = lambda - syy; ly = sxy; }
    let norm = Math.hypot(lx, ly);
    if (!(norm > 0)) { lx = 1; ly = 0; norm = 1; }   // perfectly round: any axis will do
    lx /= norm; ly /= norm;
    return { cx, cy, ux: -ly, uy: lx };
  }

  /**
   * Divide a cell across its short axis, through its centroid (Cell::Divide).
   * Both daughters keep the parent's concentrations; the target area is halved;
   * a neighbouring wall cut by the division is split, with its PIN and PD shared by length;
   * the new wall starts with no PIN and no PD.
   * Returns false when the cut does not cross the cell outline exactly twice (VirtualLeaf rejects those).
   */
  divide(ci: number): boolean {
    const t = this.t, p = this.p;
    const X = t.nodeX, Y = t.nodeY;
    const parent = t.cells[ci];
    const { cx, cy, ux, uy } = this.shortAxis(ci);

    // VirtualLeaf halves the target area before it checks whether the division can go ahead.
    parent.targetArea /= 2;

    const ring0 = parent.nodes.slice();
    const n0 = ring0.length;
    const side = ring0.map((node) => ux * (cy - Y[node]) - uy * (cx - X[node]));
    const crossings: number[] = [];
    for (let k = 0; k < n0; k++) {
      if (side[k] * side[(k + n0 - 1) % n0] < 0) crossings.push(k);
    }
    if (crossings.length !== 2) { this.failedDivisions++; return false; }

    // The two cut nodes: a new node on each crossed segment, or an existing node when the cut is very close to it.
    const cut: number[] = [];
    for (const k of crossings) {
      const b = ring0[k], a = ring0[(k + n0 - 1) % n0];
      const ex = X[b] - X[a], ey = Y[b] - Y[a];
      const denom = ex * uy - ey * ux;
      const s = denom !== 0 ? ((cx - X[a]) * uy - (cy - Y[a]) * ux) / denom : 0.5;
      const px = X[a] + s * ex, py = Y[a] + s * ey;
      const len = Math.hypot(ex, ey);
      if (Math.hypot(X[b] - px, Y[b] - py) < p.collapse_node_threshold * len) cut.push(b);
      else if (Math.hypot(X[a] - px, Y[a] - py) < p.collapse_node_threshold * len) cut.push(a);
      else cut.push(-1 - crossings.indexOf(k));   // placeholder: create below
      if (cut[cut.length - 1] < 0) {
        const m = this.insertBetween(a, b, px, py);
        if (m < 0) { this.failedDivisions++; return false; }
        cut[cut.length - 1] = m;
        // insertBetween used the owner tables, which are now stale for a and b: refresh.
        this.rebuild();
      }
    }
    const [cut1, cut2] = cut;
    if (cut1 === cut2) { this.failedDivisions++; return false; }

    const ring = parent.nodes;
    const n = ring.length;
    const k1 = ring.indexOf(cut1), k2 = ring.indexOf(cut2);
    const arc = (from: number, to: number) => {
      const out: number[] = [];
      for (let k = from; ; k = (k + 1) % n) { out.push(ring[k]); if (k === to) break; }
      return out;
    };
    const arcA = arc(k1, k2), arcB = arc(k2, k1);
    if (arcA.length < 3 && arcB.length < 3) { this.failedDivisions++; return false; }

    // Extra nodes along the new wall (one per four target spacings, as in VirtualLeaf).
    const dist = Math.hypot(X[cut2] - X[cut1], Y[cut2] - Y[cut1]);
    const extraCount = Math.floor(dist / t.nodeTargetLength / 4 + 0.5);
    const extras: number[] = [];
    for (let i = 1; i <= extraCount; i++) {
      const f = i / (extraCount + 1);
      extras.push(X.length);
      X.push(X[cut1] + f * (X[cut2] - X[cut1]));
      Y.push(Y[cut1] + f * (Y[cut2] - Y[cut1]));
    }
    if (arcA.length + extras.length < 3 || arcB.length + extras.length < 3) { this.failedDivisions++; return false; }

    // Split any wall of the parent that a cut node lands inside.
    const pathLength = (path: number[]) => {
      let s = 0;
      for (let k = 0; k + 1 < path.length; k++) s += Math.hypot(X[path[k + 1]] - X[path[k]], Y[path[k + 1]] - Y[path[k]]);
      return s;
    };
    for (const c of [cut1, cut2]) {
      const wallCount = t.walls.length;
      for (let wi = 0; wi < wallCount; wi++) {
        const w = t.walls[wi];
        if (w.c1 !== ci && w.c2 !== ci) continue;
        const j = w.nodes.indexOf(c);
        if (j <= 0 || j >= w.nodes.length - 1) continue;
        const whole = pathLength(w.nodes);
        const first = w.nodes.slice(0, j + 1), second = w.nodes.slice(j);
        const f1 = whole > 0 ? pathLength(first) / whole : 0.5;
        const f2 = whole > 0 ? pathLength(second) / whole : 0.5;
        const piece: Wall = { c1: w.c1, c2: w.c2, nodes: second };
        if (w.sink) piece.sink = true;
        if (w.source) piece.source = true;
        w.nodes = first;
        t.walls.push(piece);
        t.pin1.push(t.pin1[wi] * f2); t.pin2.push(t.pin2[wi] * f2); t.pd.push(t.pd[wi] * f2);
        t.pin1[wi] *= f1; t.pin2[wi] *= f1; t.pd[wi] *= f1;
        break;   // a cut node sits inside at most one wall of this cell
      }
    }

    // Daughter rings. The parent keeps arc A; the new cell takes arc B.
    const di = t.cells.length;
    const ringA = arcA.concat(extras.slice().reverse());
    const ringB = arcB.concat(extras);
    const edgesB = new Set<string>();
    for (let k = 0; k + 1 < arcB.length; k++) {
      edgesB.add(`${arcB[k]}|${arcB[k + 1]}`);
      edgesB.add(`${arcB[k + 1]}|${arcB[k]}`);
    }
    for (const w of t.walls) {
      if (w.c1 !== ci && w.c2 !== ci) continue;
      if (edgesB.has(`${w.nodes[0]}|${w.nodes[1]}`)) {
        if (w.c1 === ci) w.c1 = di; else w.c2 = di;
      }
    }
    parent.nodes = ringA;
    const daughter = newCell(ringB, parent.type);
    daughter.sinkWeight = parent.sinkWeight;
    if (t.pinY !== undefined && parent.sinkWeight > 0) {
      // On a leaf with a pinned base, only daughters still touching the base stay sink cells.
      const onBase = (ring: number[]) => ring.some((n) => Y[n] === t.pinY);
      if (!onBase(ringA)) parent.sinkWeight = 0;
      if (!onBase(ringB)) daughter.sinkWeight = 0;
    }
    daughter.sourceWalls = parent.sourceWalls;
    daughter.extraProd = parent.extraProd;
    daughter.targetArea = parent.targetArea;
    t.cells.push(daughter);
    t.A.push(t.A[ci]); t.P.push(t.P[ci]); t.Z.push(t.Z[ci]);

    // The new wall between the daughters starts empty.
    t.walls.push({ c1: ci, c2: di, nodes: [cut1, ...extras, cut2] });
    sizeState(t);

    this.divisions++;
    this.rebuild();
    return true;
  }
}

/**
 * Check that rings and walls agree: every wall segment is a segment of both its cells' rings,
 * and every ring segment belongs to exactly one wall of that cell. Returns a list of problems.
 */
export function checkTopology(t: Tissue): string[] {
  const problems: string[] = [];
  const ringEdges = t.cells.map((cell) => {
    const set = new Map<string, number>();
    const n = cell.nodes.length;
    for (let k = 0; k < n; k++) {
      const a = cell.nodes[k], b = cell.nodes[(k + 1) % n];
      set.set(a < b ? `${a}|${b}` : `${b}|${a}`, 0);
    }
    return set;
  });
  t.walls.forEach((w, wi) => {
    for (let k = 0; k + 1 < w.nodes.length; k++) {
      const a = w.nodes[k], b = w.nodes[k + 1];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      for (const c of [w.c1, w.c2]) {
        if (c === OUTSIDE) continue;
        const edges = ringEdges[c];
        if (!edges || !edges.has(key)) problems.push(`wall ${wi} segment ${key} is not on the outline of cell ${c}`);
        else edges.set(key, edges.get(key)! + 1);
      }
    }
  });
  ringEdges.forEach((edges, ci) => {
    for (const [key, count] of edges) {
      if (count !== 1) problems.push(`cell ${ci} segment ${key} belongs to ${count} walls`);
    }
  });
  return problems;
}
