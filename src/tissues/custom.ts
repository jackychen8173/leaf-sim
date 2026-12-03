// A leaf of any outline the user draws, filled with roughly equal cells.
//
// Method (no polygon clipping): scatter cell centres inside the outline, add "ghost" centres just
// outside it, relax the interior centres towards the middle of their cells (Lloyd), then read the final
// cells off the Delaunay triangulation. Each triangle gives one node (its circumcentre); the cell of an
// interior centre is the ring of circumcentres of the triangles around it. Every triangulation edge
// between two interior centres is one wall; every edge between an interior centre and a ghost is a wall
// facing the outside. The outline ends up on the boundary between the interior cells and the ghosts.

import { Delaunay } from "d3-delaunay";
import { makeRandom } from "../core/growth/vleaf";
import { OUTSIDE, boundaryFlags, cellArea, cellCentroid, emptyTissue, newCell, sizeState, type Tissue, type Wall } from "../core/tissue";

/** VirtualLeaf's base cell area. */
const BASE_AREA = 293.893;

export interface CustomLeafOptions {
  /** Closed outline, screen coordinates (y down), any winding, at least 3 points, not self-crossing. */
  outline: Array<[number, number]>;
  /** Roughly how many cells to fill it with (20 to 800). */
  cellCount: number;
  seed: number;
  /** Margin marks, placed by position: the margin cell whose centroid is nearest each point gets the mark. */
  marks: Array<{ x: number; y: number; kind: "source" | "sink"; zone: number; /** precursor Z at start; 0.5 = starts at once, negative = starts later */ z: number }>;
}

type Pt = [number, number];

function polygonArea(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    s += ax * by - bx * ay;
  }
  return s / 2;
}

function polygonCentroid(p: Pt[]): Pt {
  let cx = 0, cy = 0, s = 0;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    const cross = ax * by - bx * ay;
    s += cross; cx += (ax + bx) * cross; cy += (ay + by) * cross;
  }
  if (Math.abs(s) < 1e-12) {
    let mx = 0, my = 0;
    for (const [x, y] of p) { mx += x; my += y; }
    return [mx / p.length, my / p.length];
  }
  return [cx / (3 * s), cy / (3 * s)];
}

function pointInPolygon(x: number, y: number, p: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToOutline(x: number, y: number, p: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let f = len2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
    f = Math.max(0, Math.min(1, f));
    const d = Math.hypot(x - (ax + f * dx), y - (ay + f * dy));
    if (d < best) best = d;
  }
  return best;
}

/** Circumcentre of triangle (a, b, c). Falls back to the centroid for a flat triangle. */
function circumcentre(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): Pt {
  const dx = bx - ax, dy = by - ay, ex = cx - ax, ey = cy - ay;
  const bl = dx * dx + dy * dy, cl = ex * ex + ey * ey;
  const d = 0.5 / (dx * ey - dy * ex);
  if (!Number.isFinite(d)) return [(ax + bx + cx) / 3, (ay + by + cy) / 3];
  return [ax + (ey * bl - dy * cl) * d, ay + (dx * cl - ex * bl) * d];
}

/** Indices of the leaf's margin cells (cells with a wall facing the outside). */
export function leafMarginCells(t: Tissue): number[] {
  const flags = boundaryFlags(t);
  const out: number[] = [];
  flags.forEach((f, i) => { if (f) out.push(i); });
  return out;
}

/** How the drawn outline maps onto the generated leaf: leaf = (drawn - origin) * scale. */
export interface OutlineFrame { ox: number; oy: number; k: number }

export function outlineFrame(outline: Array<[number, number]>, cellCount: number): OutlineFrame {
  const n = Math.round(Math.min(800, Math.max(20, cellCount)));
  const area = Math.abs(polygonArea(outline));
  if (outline.length < 3 || !(area > 0)) throw new Error("The outline encloses no area.");
  const [ox, oy] = polygonCentroid(outline);
  return { ox, oy, k: Math.sqrt((n * BASE_AREA) / area) };
}

/** The margin cell whose centroid is nearest the point (given in drawn-outline coordinates), or -1. */
export function nearestMarginCell(t: Tissue, frame: OutlineFrame, x: number, y: number): number {
  const mx = (x - frame.ox) * frame.k, my = (y - frame.oy) * frame.k;
  let best = -1, bestD = Infinity;
  for (const i of leafMarginCells(t)) {
    const [cx, cy] = cellCentroid(t, t.cells[i]);
    const d = (cx - mx) ** 2 + (cy - my) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

export function makeCustomLeaf(o: CustomLeafOptions): Tissue {
  if (o.outline.length < 3) throw new Error("The outline needs at least 3 points.");
  const n = Math.round(Math.min(800, Math.max(20, o.cellCount)));

  // 1. Rescale so the area is n cells of the base size. Centre on the outline's centroid.
  const s = Math.sqrt(BASE_AREA);
  const { ox, oy, k } = outlineFrame(o.outline, n);
  const outline: Pt[] = o.outline.map(([x, y]) => [(x - ox) * k, (y - oy) * k] as Pt);
  const winding = polygonArea(outline) > 0 ? 1 : -1;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of outline) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }

  const rand = makeRandom(o.seed);
  const minInside = 0.35 * s;

  // 2. Interior centres: random, kept apart from each other and from the outline.
  const seeds: Pt[] = [];
  let spacing = 0.7 * s;
  let grid = new Map<string, number[]>();
  const gkey = (x: number, y: number) => `${Math.floor(x / spacing)},${Math.floor(y / spacing)}`;
  const farFromOthers = (x: number, y: number): boolean => {
    const gx = Math.floor(x / spacing), gy = Math.floor(y / spacing);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(`${gx + i},${gy + j}`);
      if (!list) continue;
      for (const q of list) if (Math.hypot(seeds[q][0] - x, seeds[q][1] - y) < spacing) return false;
    }
    return true;
  };
  let failures = 0;
  while (seeds.length < n) {
    const x = minX + rand() * (maxX - minX), y = minY + rand() * (maxY - minY);
    if (pointInPolygon(x, y, outline) && farFromOthers(x, y) && distToOutline(x, y, outline) >= minInside) {
      const key = gkey(x, y);
      const list = grid.get(key);
      if (list) list.push(seeds.length); else grid.set(key, [seeds.length]);
      seeds.push([x, y]);
      failures = 0;
    } else if (++failures > 4000) {
      // Crowded: allow closer centres and rebuild the lookup for the new spacing.
      spacing *= 0.9;
      failures = 0;
      grid = new Map();
      seeds.forEach(([sx, sy], i) => {
        const key = gkey(sx, sy);
        const list = grid.get(key);
        if (list) list.push(i); else grid.set(key, [i]);
      });
    }
  }

  // 3. Ghost centres: just outside the outline, plus a ring around the whole thing.
  const ghosts: Pt[] = [];
  const addGhost = (x: number, y: number): void => {
    if (pointInPolygon(x, y, outline)) return;
    if (distToOutline(x, y, outline) < 0.35 * s) return;
    for (const [gx, gy] of ghosts) if (Math.hypot(gx - x, gy - y) < 0.35 * s) return;
    ghosts.push([x, y]);
  };
  const step = 0.8 * s, offset = 0.5 * s;
  const normalOf = (ax: number, ay: number, bx: number, by: number): Pt => {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    return [(winding * dy) / len, (-winding * dx) / len];
  };
  let pos = 0; // perimeter length walked up to the start of this edge
  let nextAt = step / 2; // perimeter position of the next ghost
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
    const [px, py] = outline[(i + outline.length - 1) % outline.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    const [nx, ny] = normalOf(ax, ay, bx, by);
    // A ghost at the corner itself, along the average of the two edge normals, so sharp tips are covered.
    const [mx, my] = normalOf(px, py, ax, ay);
    const avx = nx + mx, avy = ny + my, al = Math.hypot(avx, avy);
    if (al > 1e-9) addGhost(ax + (avx / al) * offset, ay + (avy / al) * offset);
    for (; nextAt < pos + len; nextAt += step) {
      const f = (nextAt - pos) / len;
      addGhost(ax + f * (bx - ax) + nx * offset, ay + f * (by - ay) + ny * offset);
    }
    pos += len;
  }
  const ring = 3 * s;
  const rx0 = minX - ring, ry0 = minY - ring, rx1 = maxX + ring, ry1 = maxY + ring;
  const outerStep = 2 * s;
  const gridNx = Math.max(1, Math.ceil((rx1 - rx0) / outerStep)), gridNy = Math.max(1, Math.ceil((ry1 - ry0) / outerStep));
  for (let i = 0; i <= gridNx; i++) {
    const x = rx0 + ((rx1 - rx0) * i) / gridNx;
    ghosts.push([x, ry0], [x, ry1]);
  }
  for (let j = 1; j < gridNy; j++) {
    const y = ry0 + ((ry1 - ry0) * j) / gridNy;
    ghosts.push([rx0, y], [rx1, y]);
  }

  // 4. Lloyd relaxation of the interior centres.
  const nIn = seeds.length;
  const coords = new Float64Array(2 * (nIn + ghosts.length));
  seeds.forEach(([x, y], i) => { coords[2 * i] = x; coords[2 * i + 1] = y; });
  ghosts.forEach(([x, y], i) => { coords[2 * (nIn + i)] = x; coords[2 * (nIn + i) + 1] = y; });
  const bounds: [number, number, number, number] = [rx0 - s, ry0 - s, rx1 + s, ry1 + s];
  for (let round = 0; round < 8; round++) {
    const voronoi = new Delaunay(coords).voronoi(bounds);
    const next = coords.slice();
    for (let i = 0; i < nIn; i++) {
      const poly = voronoi.cellPolygon(i) as unknown as Pt[] | null;
      if (!poly || poly.length < 4) continue;
      const [cx, cy] = polygonCentroid(poly.slice(0, -1));
      if (pointInPolygon(cx, cy, outline) && distToOutline(cx, cy, outline) >= minInside) {
        next[2 * i] = cx; next[2 * i + 1] = cy;
      }
    }
    coords.set(next);
  }

  // 5. Final mesh from the triangulation.
  const delaunay = new Delaunay(coords);
  const { triangles, halfedges, inedges } = delaunay;
  const nTri = triangles.length / 3;
  const circ: Pt[] = new Array(nTri);
  for (let tIdx = 0; tIdx < nTri; tIdx++) {
    const a = triangles[3 * tIdx], b = triangles[3 * tIdx + 1], c = triangles[3 * tIdx + 2];
    circ[tIdx] = circumcentre(coords[2 * a], coords[2 * a + 1], coords[2 * b], coords[2 * b + 1], coords[2 * c], coords[2 * c + 1]);
  }

  const t = emptyTissue();
  const tol = 1e-6;
  const nodeGrid = new Map<string, number[]>();
  const nodeOfTri = new Map<number, number>();
  const getNode = (tri: number): number => {
    const hit = nodeOfTri.get(tri);
    if (hit !== undefined) return hit;
    const [x, y] = circ[tri];
    const gx = Math.floor(x / tol), gy = Math.floor(y / tol);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const id of nodeGrid.get(`${gx + i},${gy + j}`) ?? []) {
        if (Math.hypot(t.nodeX[id] - x, t.nodeY[id] - y) < tol) { nodeOfTri.set(tri, id); return id; }
      }
    }
    const id = t.nodeX.length;
    t.nodeX.push(x); t.nodeY.push(y);
    const key = `${gx},${gy}`;
    const list = nodeGrid.get(key);
    if (list) list.push(id); else nodeGrid.set(key, [id]);
    nodeOfTri.set(tri, id);
    return id;
  };
  const next = (e: number) => (e % 3 === 2 ? e - 2 : e + 1);

  for (let i = 0; i < nIn; i++) {
    const start = inedges[i];
    const triRing: number[] = [], neighbours: number[] = [];
    let incoming = start;
    do {
      triRing.push(Math.floor(incoming / 3));
      const outgoing = next(incoming);
      neighbours.push(triangles[next(outgoing)]);
      incoming = halfedges[outgoing];
    } while (incoming !== -1 && incoming !== start);
    if (incoming === -1) throw new Error("A cell reached the edge of the triangulation.");

    // Ring segment m runs from node m to node m+1 and is the edge shared with neighbours[m].
    const nodes: number[] = [];
    const segs: Array<{ a: number; b: number; q: number }> = [];
    const m = triRing.length;
    for (let j = 0; j < m; j++) {
      const a = getNode(triRing[j]), b = getNode(triRing[(j + 1) % m]);
      if (a === b) continue; // merged nodes: the segment vanishes
      segs.push({ a, b, q: neighbours[j] });
      nodes.push(a);
    }
    t.cells.push(newCell(nodes));
    for (const { a, b, q } of segs) {
      if (q >= nIn) t.walls.push({ c1: i, c2: OUTSIDE, nodes: [a, b] } as Wall);
      else if (q > i) t.walls.push({ c1: i, c2: q, nodes: [a, b] } as Wall);
    }
  }

  // 6. Sizes, targets and starting values.
  t.baseArea = BASE_AREA;
  t.nodeTargetLength = 0;
  t.time = 0;
  sizeState(t);
  const margin = boundaryFlags(t);
  t.cells.forEach((cell, i) => {
    cell.targetArea = cellArea(t, cell);
    t.Z[i] = margin[i] ? -10 : 0;
  });

  // 7. Marks.
  const frame = { ox, oy, k };
  for (const mark of o.marks) {
    const ci = nearestMarginCell(t, frame, mark.x, mark.y);
    if (ci < 0) break;
    const cell = t.cells[ci];
    if (mark.kind === "source") {
      cell.type = mark.zone; cell.sinkWeight = 0; t.Z[ci] = mark.z;
    } else {
      cell.type = 0; cell.sinkWeight = 1; t.Z[ci] = -10;
    }
  }
  return t;
}
