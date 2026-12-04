// Tissue: nodes, cells (polygons) and walls, plus the chemical state.
//
// A wall is the shared boundary between two cells (or a cell and the outside, c2 = -1).
// It can run through several nodes (VirtualLeaf walls do), so it stores its node path.
// Each wall has PIN on each face (pin1 = on the c1 side, pin2 = on the c2 side) and one
// shared plasmodesmata value (pd).

export const OUTSIDE = -1;

export interface Cell {
  /** Node indices around the cell, in order (either direction). */
  nodes: number[];
  /** Zone / type number. 0 = ordinary; other values mark source zones or the sink (see sinkWeight). */
  type: number;
  /** Sink strength set on the cell itself (generated tissues: 1 for sink cells). Sink walls add to it; see sinkWeights(). */
  sinkWeight: number;
  /** Source strength set on the cell itself. Source walls add to it; see sourceWeights(). Usually 0. */
  sourceWalls: number;
  /** Constant auxin production in this cell (MDX-style source cells). Usually 0. */
  extraProd: number;
  /** Target area for VirtualLeaf mechanics (unused on fixed tissues). */
  targetArea: number;
}

export interface Wall {
  c1: number;
  /** Second cell, or OUTSIDE. */
  c2: number;
  /** Node path from one end of the wall to the other (at least 2 nodes). */
  nodes: number[];
  /** VirtualLeaf wall_type="aux_sink": the sink formula applies once to each cell on this wall. */
  sink?: boolean;
  /** VirtualLeaf wall_type="aux_source": each cell on this wall gains leaf_tip_source. */
  source?: boolean;
}

export interface Tissue {
  nodeX: number[];
  nodeY: number[];
  cells: Cell[];
  walls: Wall[];
  /** Per cell: auxin, cytoplasmic PIN, precursor / clock Z. */
  A: number[];
  P: number[];
  Z: number[];
  /** Per wall: PIN on the c1 face, PIN on the c2 face, plasmodesmata. */
  pin1: number[];
  pin2: number[];
  pd: number[];
  /** Simulated time, in model time units (seconds in the paper's computational units). */
  time: number;
  /** VirtualLeaf base area (cells divide above 2x this). 0 when not used. */
  baseArea: number;
  /** VirtualLeaf node target spacing (Node::target_length). 0 when not used. */
  nodeTargetLength: number;
  /** When set, outer nodes lying exactly on this y stay on it during growth (a straight leaf base). */
  pinY?: number;
  /**
   * With pinY: the rest of the leaf edge stays on a half-circle centred at (arcCentreX, pinY).
   * Its radius follows the cells' total target area, so the leaf grows as a semicircle.
   */
  arcCentreX?: number;
  /** When set, leaf-edge nodes cannot move outside this x range during growth (a leaf of fixed width). */
  channelX?: [number, number];
}

export function emptyTissue(): Tissue {
  return {
    nodeX: [], nodeY: [], cells: [], walls: [],
    A: [], P: [], Z: [], pin1: [], pin2: [], pd: [],
    time: 0, baseArea: 0, nodeTargetLength: 0,
  };
}

export function newCell(nodes: number[], type = 0): Cell {
  return { nodes, type, sinkWeight: 0, sourceWalls: 0, extraProd: 0, targetArea: 0 };
}

/** Signed polygon area (positive when the nodes run anticlockwise). */
export function signedArea(t: Tissue, cell: Cell): number {
  const n = cell.nodes;
  let s = 0;
  for (let k = 0; k < n.length; k++) {
    const a = n[k], b = n[(k + 1) % n.length];
    s += t.nodeX[a] * t.nodeY[b] - t.nodeX[b] * t.nodeY[a];
  }
  return s / 2;
}

export function cellArea(t: Tissue, cell: Cell): number {
  return Math.abs(signedArea(t, cell));
}

export function cellCentroid(t: Tissue, cell: Cell): [number, number] {
  const n = cell.nodes;
  let cx = 0, cy = 0, s = 0;
  for (let k = 0; k < n.length; k++) {
    const a = n[k], b = n[(k + 1) % n.length];
    const cross = t.nodeX[a] * t.nodeY[b] - t.nodeX[b] * t.nodeY[a];
    s += cross;
    cx += (t.nodeX[a] + t.nodeX[b]) * cross;
    cy += (t.nodeY[a] + t.nodeY[b]) * cross;
  }
  if (Math.abs(s) < 1e-300) {
    // Degenerate polygon: fall back to the mean of the nodes.
    let mx = 0, my = 0;
    for (const a of n) { mx += t.nodeX[a]; my += t.nodeY[a]; }
    return [mx / n.length, my / n.length];
  }
  return [cx / (3 * s), cy / (3 * s)];
}

export function wallLength(t: Tissue, wall: Wall): number {
  let len = 0;
  for (let k = 0; k + 1 < wall.nodes.length; k++) {
    const a = wall.nodes[k], b = wall.nodes[k + 1];
    len += Math.hypot(t.nodeX[b] - t.nodeX[a], t.nodeY[b] - t.nodeY[a]);
  }
  return len;
}

/** Point halfway along the wall's path (used for drawing and for matching walls between tools). */
export function wallMidpoint(t: Tissue, wall: Wall): [number, number] {
  const half = wallLength(t, wall) / 2;
  let run = 0;
  for (let k = 0; k + 1 < wall.nodes.length; k++) {
    const a = wall.nodes[k], b = wall.nodes[k + 1];
    const seg = Math.hypot(t.nodeX[b] - t.nodeX[a], t.nodeY[b] - t.nodeY[a]);
    if (run + seg >= half && seg > 0) {
      const f = (half - run) / seg;
      return [t.nodeX[a] + f * (t.nodeX[b] - t.nodeX[a]), t.nodeY[a] + f * (t.nodeY[b] - t.nodeY[a])];
    }
    run += seg;
  }
  const last = wall.nodes[wall.nodes.length - 1];
  return [t.nodeX[last], t.nodeY[last]];
}

/** A cell is a boundary (margin) cell if any of its walls faces the outside. VirtualLeaf: AtBoundaryP(). */
export function boundaryFlags(t: Tissue): Uint8Array {
  const flags = new Uint8Array(t.cells.length);
  for (const w of t.walls) {
    if (w.c2 === OUTSIDE && w.c1 !== OUTSIDE) flags[w.c1] = 1;
    else if (w.c1 === OUTSIDE && w.c2 !== OUTSIDE) flags[w.c2] = 1;
  }
  return flags;
}

/**
 * How many times the sink formula applies to each cell: the cell's own sinkWeight plus one per sink wall
 * (VirtualLeaf applies the sink once per aux_sink wall).
 */
export function sinkWeights(t: Tissue): Float64Array {
  const out = new Float64Array(t.cells.length);
  t.cells.forEach((c, i) => { out[i] = c.sinkWeight; });
  for (const w of t.walls) {
    if (!w.sink) continue;
    out[w.c1] += 1;
    if (w.c2 !== OUTSIDE) out[w.c2] += 1;
  }
  return out;
}

/** The same count for source walls. */
export function sourceWeights(t: Tissue): Float64Array {
  const out = new Float64Array(t.cells.length);
  t.cells.forEach((c, i) => { out[i] = c.sourceWalls; });
  for (const w of t.walls) {
    if (!w.source) continue;
    out[w.c1] += 1;
    if (w.c2 !== OUTSIDE) out[w.c2] += 1;
  }
  return out;
}

/** Make the state arrays the right length, filling new entries with 0. */
export function sizeState(t: Tissue): void {
  const nc = t.cells.length, nw = t.walls.length;
  for (const arr of [t.A, t.P, t.Z]) { while (arr.length < nc) arr.push(0); arr.length = nc; }
  for (const arr of [t.pin1, t.pin2, t.pd]) { while (arr.length < nw) arr.push(0); arr.length = nw; }
}

/** Basic consistency checks. Returns a list of problems (empty = fine). */
export function checkTissue(t: Tissue): string[] {
  const problems: string[] = [];
  const nn = t.nodeX.length, nc = t.cells.length, nw = t.walls.length;
  if (t.nodeY.length !== nn) problems.push("nodeX and nodeY differ in length");
  for (const [name, arr] of [["A", t.A], ["P", t.P], ["Z", t.Z]] as const)
    if (arr.length !== nc) problems.push(`${name} has ${arr.length} values for ${nc} cells`);
  for (const [name, arr] of [["pin1", t.pin1], ["pin2", t.pin2], ["pd", t.pd]] as const)
    if (arr.length !== nw) problems.push(`${name} has ${arr.length} values for ${nw} walls`);
  t.cells.forEach((c, i) => {
    if (c.nodes.length < 3) problems.push(`cell ${i} has fewer than 3 nodes`);
    for (const n of c.nodes) if (n < 0 || n >= nn) problems.push(`cell ${i} uses missing node ${n}`);
  });
  t.walls.forEach((w, i) => {
    if (w.c1 < 0 || w.c1 >= nc) problems.push(`wall ${i} has bad c1 ${w.c1}`);
    if (w.c2 !== OUTSIDE && (w.c2 < 0 || w.c2 >= nc)) problems.push(`wall ${i} has bad c2 ${w.c2}`);
    if (w.c1 === w.c2) problems.push(`wall ${i} joins cell ${w.c1} to itself`);
    if (w.nodes.length < 2) problems.push(`wall ${i} has fewer than 2 nodes`);
    for (const n of w.nodes) if (n < 0 || n >= nn) problems.push(`wall ${i} uses missing node ${n}`);
  });
  return problems;
}
