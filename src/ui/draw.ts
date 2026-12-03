// Drawing and hit-testing for the leaf view. No React in here.
//
// World coordinates come from Geometry (nodeX, nodeY). Screen coordinates are CSS pixels measured
// from the top-left corner of the canvas. The caller sets the canvas context up so that one unit
// is one CSS pixel (ctx.setTransform(dpr, 0, 0, dpr, 0, 0)).

import type { Frame, Geometry } from "../app/protocol";
import type { Picked, ViewOptions } from "./types";

// ---------------------------------------------------------------------------------------------
// Pure geometry helpers (unit-tested)
// ---------------------------------------------------------------------------------------------

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

/**
 * World to screen: sx = x * scale + tx, and sy = y * scale + ty when flipY is false,
 * sy = ty - y * scale when flipY is true (larger world y is higher on screen).
 */
export interface Transform { scale: number; tx: number; ty: number; flipY: boolean }

export interface Size { width: number; height: number }

export function toScreen(t: Transform, x: number, y: number): { x: number; y: number } {
  return { x: x * t.scale + t.tx, y: t.flipY ? t.ty - y * t.scale : y * t.scale + t.ty };
}

export function toWorld(t: Transform, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - t.tx) / t.scale, y: t.flipY ? (t.ty - sy) / t.scale : (sy - t.ty) / t.scale };
}

/**
 * Scale and offset that fit `bounds` into a widthCss x heightCss canvas, centred, keeping the aspect
 * ratio and leaving `padFraction` of each dimension empty on every side (0.06 = 6%).
 * yUp = true flips y so that larger world y is higher on screen.
 */
export function fitTransform(
  bounds: Bounds, widthCss: number, heightCss: number, yUp: boolean, padFraction: number,
): Transform {
  const bw = bounds.maxX - bounds.minX;
  const bh = bounds.maxY - bounds.minY;
  const availW = widthCss * (1 - 2 * padFraction);
  const availH = heightCss * (1 - 2 * padFraction);
  const sx = bw > 1e-12 ? availW / bw : Infinity;
  const sy = bh > 1e-12 ? availH / bh : Infinity;
  let scale = Math.min(sx, sy);
  if (!Number.isFinite(scale) || scale <= 0) scale = 1;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const tx = widthCss / 2 - cx * scale;
  const ty = yUp ? heightCss / 2 + cy * scale : heightCss / 2 - cy * scale;
  return { scale, tx, ty, flipY: yUp };
}

/** Even-odd ray test. Polygon vertices are (xs[i], ys[i]); the polygon closes itself. */
export function pointInPolygon(x: number, y: number, xs: ArrayLike<number>, ys: ArrayLike<number>): boolean {
  const n = Math.min(xs.length, ys.length);
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = xs[i], yi = ys[i], xj = xs[j], yj = ys[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Squared distance from (px, py) to the segment (ax, ay)-(bx, by). */
function segmentDistance2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + t * dx - px, ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/**
 * Shortest distance from (px, py) to an open polyline. `pathPoints` is flat: [x0, y0, x1, y1, ...].
 * One point gives the distance to that point; no points gives Infinity.
 */
export function distanceToPath(px: number, py: number, pathPoints: ArrayLike<number>): number {
  const n = Math.floor(pathPoints.length / 2);
  if (n === 0) return Infinity;
  if (n === 1) return Math.hypot(px - pathPoints[0], py - pathPoints[1]);
  let best = Infinity;
  for (let i = 0; i < n - 1; i++) {
    const d2 = segmentDistance2(px, py, pathPoints[2 * i], pathPoints[2 * i + 1], pathPoints[2 * i + 2], pathPoints[2 * i + 3]);
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

function percentileSorted(sorted: ArrayLike<number>, n: number, p: number): number {
  if (n === 0) return 0;
  const q = p < 0 ? 0 : p > 1 ? 1 : p;
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** p-th percentile (p from 0 to 1, so 0.95 is the 95th percentile) with linear interpolation. Empty input gives 0. */
export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values as ArrayLike<number>);
  sorted.sort();
  return percentileSorted(sorted, sorted.length, p);
}

function clamp01(x: number): number {
  return x > 0 ? (x < 1 ? x : 1) : 0; // NaN gives 0
}

/** value / max clamped to 0..1. A max of zero or less means "any positive value is full". */
function level(value: number, max: number): number {
  if (max > 0) return clamp01(value / max);
  return value > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// Caches
// ---------------------------------------------------------------------------------------------

/** Things that depend on the geometry only. */
interface GeometryCache {
  version: number;
  /** Polygon area of each cell, in world units squared. */
  areas: Float64Array;
  /** For each cell, the walls shared with another cell: entries cwStart[i] .. cwStart[i + 1] - 1. */
  cwStart: Int32Array;
  cwWall: Int32Array;
  /** +1 if the cell is c1 of that wall, -1 if it is c2. */
  cwSign: Int8Array;
  /** World-space unit vector from the cell centroid to the wall midpoint. */
  cwUx: Float64Array;
  cwUy: Float64Array;
  /** Scratch space for arrows. */
  vx: Float64Array;
  vy: Float64Array;
  vmag: Float64Array;
  sorted: Float64Array;
  screen: ScreenCache | null;
}

/** Things that depend on the geometry and the view transform. Rebuilt when the view moves. */
interface ScreenCache {
  scale: number;
  tx: number;
  ty: number;
  flipY: boolean;
  nodeSx: Float64Array;
  nodeSy: Float64Array;
  wallMx: Float64Array;
  wallMy: Float64Array;
  cellCx: Float64Array;
  cellCy: Float64Array;
  cellPaths: (Path2D | undefined)[];
  wallPaths: (Path2D | undefined)[];
  allWalls: Path2D | undefined;
}

const geometryCaches = new WeakMap<Geometry, GeometryCache>();

function buildGeometryCache(g: Geometry): GeometryCache {
  const nc = g.cells.length;
  const areas = new Float64Array(nc);
  for (let i = 0; i < nc; i++) {
    const nodes = g.cells[i].nodes;
    const m = nodes.length;
    if (m < 3) continue;
    let a = 0;
    for (let k = 0, j = m - 1; k < m; j = k++) {
      a += g.nodeX[nodes[j]] * g.nodeY[nodes[k]] - g.nodeX[nodes[k]] * g.nodeY[nodes[j]];
    }
    areas[i] = Math.abs(a) / 2;
  }

  const counts = new Int32Array(nc + 1);
  for (const w of g.walls) {
    if (w.c2 === -1) continue;
    counts[w.c1 + 1]++;
    counts[w.c2 + 1]++;
  }
  for (let i = 0; i < nc; i++) counts[i + 1] += counts[i];
  const total = counts[nc];
  const cwStart = counts;
  const fill = Int32Array.from(cwStart.subarray(0, nc));
  const cwWall = new Int32Array(total);
  const cwSign = new Int8Array(total);
  const cwUx = new Float64Array(total);
  const cwUy = new Float64Array(total);
  for (let w = 0; w < g.walls.length; w++) {
    const wall = g.walls[w];
    if (wall.c2 === -1) continue;
    for (let side = 0; side < 2; side++) {
      const c = side === 0 ? wall.c1 : wall.c2;
      const k = fill[c]++;
      cwWall[k] = w;
      cwSign[k] = side === 0 ? 1 : -1;
      const dx = wall.mx - g.cells[c].cx, dy = wall.my - g.cells[c].cy;
      const d = Math.hypot(dx, dy);
      cwUx[k] = d > 0 ? dx / d : 0;
      cwUy[k] = d > 0 ? dy / d : 0;
    }
  }

  return {
    version: g.version, areas, cwStart, cwWall, cwSign, cwUx, cwUy,
    vx: new Float64Array(nc), vy: new Float64Array(nc), vmag: new Float64Array(nc), sorted: new Float64Array(nc),
    screen: null,
  };
}

function geometryCache(g: Geometry): GeometryCache {
  let c = geometryCaches.get(g);
  if (!c || c.version !== g.version || c.areas.length !== g.cells.length) {
    c = buildGeometryCache(g);
    geometryCaches.set(g, c);
  }
  return c;
}

function screenCache(g: Geometry, gc: GeometryCache, t: Transform): ScreenCache {
  const s = gc.screen;
  if (s && s.scale === t.scale && s.tx === t.tx && s.ty === t.ty && s.flipY === t.flipY) return s;

  const nn = g.nodeX.length;
  const nodeSx = new Float64Array(nn), nodeSy = new Float64Array(nn);
  const sign = t.flipY ? -1 : 1;
  for (let i = 0; i < nn; i++) {
    nodeSx[i] = g.nodeX[i] * t.scale + t.tx;
    nodeSy[i] = t.ty + sign * g.nodeY[i] * t.scale;
  }
  const nw = g.walls.length, nc = g.cells.length;
  const wallMx = new Float64Array(nw), wallMy = new Float64Array(nw);
  for (let w = 0; w < nw; w++) {
    wallMx[w] = g.walls[w].mx * t.scale + t.tx;
    wallMy[w] = t.ty + sign * g.walls[w].my * t.scale;
  }
  const cellCx = new Float64Array(nc), cellCy = new Float64Array(nc);
  for (let i = 0; i < nc; i++) {
    cellCx[i] = g.cells[i].cx * t.scale + t.tx;
    cellCy[i] = t.ty + sign * g.cells[i].cy * t.scale;
  }
  const built: ScreenCache = {
    scale: t.scale, tx: t.tx, ty: t.ty, flipY: t.flipY,
    nodeSx, nodeSy, wallMx, wallMy, cellCx, cellCy,
    cellPaths: new Array<Path2D | undefined>(nc),
    wallPaths: new Array<Path2D | undefined>(nw),
    allWalls: undefined,
  };
  gc.screen = built;
  return built;
}

function addPolyline(path: Path2D, nodes: number[], sx: Float64Array, sy: Float64Array): void {
  for (let k = 0; k < nodes.length; k++) {
    if (k === 0) path.moveTo(sx[nodes[0]], sy[nodes[0]]);
    else path.lineTo(sx[nodes[k]], sy[nodes[k]]);
  }
}

function cellPath(g: Geometry, sc: ScreenCache, i: number): Path2D {
  let p = sc.cellPaths[i];
  if (!p) {
    p = new Path2D();
    const nodes = g.cells[i].nodes;
    addPolyline(p, nodes, sc.nodeSx, sc.nodeSy);
    if (nodes.length > 0) p.closePath();
    sc.cellPaths[i] = p;
  }
  return p;
}

function wallPath(g: Geometry, sc: ScreenCache, w: number): Path2D {
  let p = sc.wallPaths[w];
  if (!p) {
    p = new Path2D();
    addPolyline(p, g.walls[w].nodes, sc.nodeSx, sc.nodeSy);
    sc.wallPaths[w] = p;
  }
  return p;
}

function allWallsPath(g: Geometry, sc: ScreenCache): Path2D {
  if (!sc.allWalls) {
    const p = new Path2D();
    for (const wall of g.walls) addPolyline(p, wall.nodes, sc.nodeSx, sc.nodeSy);
    sc.allWalls = p;
  }
  return sc.allWalls;
}

// ---------------------------------------------------------------------------------------------
// Hit testing
// ---------------------------------------------------------------------------------------------

/**
 * What is at screen point (sx, sy)? The nearest wall path within `wallTolerancePx`, else the cell
 * containing the point, else null.
 */
export function pickAt(
  geometry: Geometry, transform: Transform, sx: number, sy: number, wallTolerancePx = 5,
): Picked {
  const gc = geometryCache(geometry);
  const sc = screenCache(geometry, gc, transform);

  let bestWall = -1;
  let bestD2 = wallTolerancePx * wallTolerancePx;
  const walls = geometry.walls;
  for (let w = 0; w < walls.length; w++) {
    const nodes = walls[w].nodes;
    if (nodes.length === 0) continue;
    let d2 = Infinity;
    if (nodes.length === 1) {
      const dx = sx - sc.nodeSx[nodes[0]], dy = sy - sc.nodeSy[nodes[0]];
      d2 = dx * dx + dy * dy;
    } else {
      for (let k = 0; k < nodes.length - 1; k++) {
        const a = nodes[k], b = nodes[k + 1];
        const e = segmentDistance2(sx, sy, sc.nodeSx[a], sc.nodeSy[a], sc.nodeSx[b], sc.nodeSy[b]);
        if (e < d2) d2 = e;
      }
    }
    if (d2 <= bestD2) { bestD2 = d2; bestWall = w; }
  }
  if (bestWall >= 0) return { kind: "wall", index: bestWall };

  const cells = geometry.cells;
  for (let i = 0; i < cells.length; i++) {
    const nodes = cells[i].nodes;
    if (nodes.length < 3) continue;
    const xs = new Array<number>(nodes.length), ys = new Array<number>(nodes.length);
    for (let k = 0; k < nodes.length; k++) { xs[k] = sc.nodeSx[nodes[k]]; ys[k] = sc.nodeSy[nodes[k]]; }
    if (pointInPolygon(sx, sy, xs, ys)) return { kind: "cell", index: i };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------

const BACKGROUND = "#0a0d0b";
const CELL_EMPTY = "#0f1a12";
const OUTLINE = "#27332b";
const PICKED = "#ffe45c";

/** Cell colour for auxin level 0..1, 256 steps from #0f1a12 to #39ff5a using g^0.7. */
const AUXIN_LUT: string[] = (() => {
  const lut: string[] = [];
  const from = [0x0f, 0x1a, 0x12], to = [0x39, 0xff, 0x5a];
  for (let i = 0; i < 256; i++) {
    const g = Math.pow(i / 255, 0.7);
    const c = from.map((a, k) => Math.round(a + (to[k] - a) * g));
    lut.push(`rgb(${c[0]},${c[1]},${c[2]})`);
  }
  return lut;
})();

function auxinColour(g: number): string {
  return AUXIN_LUT[Math.round(clamp01(g) * 255)];
}

export function drawLeaf(
  ctx: CanvasRenderingContext2D,
  geometry: Geometry | null,
  frame: Frame | null,
  view: ViewOptions,
  picked: Picked,
  transform: Transform,
  sizeCss: Size,
): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, sizeCss.width, sizeCss.height);

  if (!geometry) {
    ctx.fillStyle = "#8a968d";
    ctx.font = "15px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Loading leaf…", sizeCss.width / 2, sizeCss.height / 2);
    ctx.restore();
    return;
  }

  // A frame from another geometry would index the wrong cells and walls.
  const f = frame && frame.geometryVersion === geometry.version ? frame : null;
  const gc = geometryCache(geometry);
  const sc = screenCache(geometry, gc, transform);
  const cells = geometry.cells, walls = geometry.walls;
  const nc = cells.length, nw = walls.length;

  ctx.lineJoin = "round";
  ctx.lineCap = "butt";

  // 2. Cells
  if (view.showAuxin && f) {
    for (let i = 0; i < nc; i++) {
      ctx.fillStyle = auxinColour(level(f.A[i], view.auxinMax));
      ctx.fill(cellPath(geometry, sc, i));
    }
  } else {
    ctx.fillStyle = CELL_EMPTY;
    for (let i = 0; i < nc; i++) ctx.fill(cellPath(geometry, sc, i));
  }

  // 3. Cell outlines
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1;
  ctx.stroke(allWallsPath(geometry, sc));

  // 4. Plasmodesmata
  if (view.showPd && f) {
    ctx.strokeStyle = "rgb(60,120,255)";
    for (let w = 0; w < nw; w++) {
      if (walls[w].c2 === -1) continue;
      const b = level(f.pd[w], view.pdMax);
      if (b < 0.02) continue;
      ctx.globalAlpha = 0.25 + 0.75 * b;
      ctx.lineWidth = 1 + 3 * b;
      ctx.stroke(wallPath(geometry, sc, w));
    }
    ctx.globalAlpha = 1;
  }

  // 5. PIN, one line on each side of the wall, nudged toward the cell that holds it
  if (view.showPin && f) {
    ctx.strokeStyle = "rgb(255,60,50)";
    for (let w = 0; w < nw; w++) {
      const wall = walls[w];
      if (wall.c2 === -1) continue;
      const nodes = wall.nodes;
      if (nodes.length < 2) continue;
      for (let face = 0; face < 2; face++) {
        const c = face === 0 ? wall.c1 : wall.c2;
        const r = level(face === 0 ? f.pin1[w] : f.pin2[w], view.pinMax);
        if (r < 0.02) continue;
        const dx = sc.cellCx[c] - sc.wallMx[w], dy = sc.cellCy[c] - sc.wallMy[w];
        const d = Math.hypot(dx, dy);
        const shift = d > 1e-9 ? Math.min(3, 0.12 * d) : 0;
        const ox = d > 1e-9 ? (dx / d) * shift : 0, oy = d > 1e-9 ? (dy / d) * shift : 0;
        ctx.globalAlpha = 0.3 + 0.7 * r;
        ctx.lineWidth = 1 + 2.5 * r;
        ctx.beginPath();
        ctx.moveTo(sc.nodeSx[nodes[0]] + ox, sc.nodeSy[nodes[0]] + oy);
        for (let k = 1; k < nodes.length; k++) ctx.lineTo(sc.nodeSx[nodes[k]] + ox, sc.nodeSy[nodes[k]] + oy);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // 6. Zones: source cells (solid amber) and sink cells (dashed white), drawn 2 px outside the wall
  if (view.showZones) {
    const sink = new Path2D(), source = new Path2D();
    let haveSink = false, haveSource = false;
    for (let w = 0; w < nw; w++) {
      const wall = walls[w];
      if (wall.c2 !== -1 || wall.nodes.length < 2) continue;
      const cell = cells[wall.c1];
      const isSink = cell.sink;
      if (!isSink && !(cell.type > 0)) continue;
      const dx = sc.wallMx[w] - sc.cellCx[wall.c1], dy = sc.wallMy[w] - sc.cellCy[wall.c1];
      const d = Math.hypot(dx, dy);
      const ox = d > 1e-9 ? (dx / d) * 2 : 0, oy = d > 1e-9 ? (dy / d) * 2 : 0;
      const target = isSink ? sink : source;
      const nodes = wall.nodes;
      target.moveTo(sc.nodeSx[nodes[0]] + ox, sc.nodeSy[nodes[0]] + oy);
      for (let k = 1; k < nodes.length; k++) target.lineTo(sc.nodeSx[nodes[k]] + ox, sc.nodeSy[nodes[k]] + oy);
      if (isSink) haveSink = true; else haveSource = true;
    }
    ctx.lineWidth = 2.5;
    if (haveSource) {
      ctx.strokeStyle = "#f0b340";
      ctx.stroke(source);
    }
    if (haveSink) {
      ctx.strokeStyle = "#e8ece9";
      ctx.setLineDash([4, 3]);
      ctx.stroke(sink);
      ctx.setLineDash([]);
    }
  }

  // 7. Flux arrows
  if (view.showArrows && f) drawArrows(ctx, geometry, gc, f, transform);

  // 8. Picked
  if (picked) {
    ctx.strokeStyle = PICKED;
    ctx.setLineDash([]);
    if (picked.kind === "cell" && picked.index >= 0 && picked.index < nc) {
      ctx.lineWidth = 2;
      ctx.stroke(cellPath(geometry, sc, picked.index));
    } else if (picked.kind === "wall" && picked.index >= 0 && picked.index < nw) {
      ctx.lineWidth = 3;
      ctx.stroke(wallPath(geometry, sc, picked.index));
    }
  }

  ctx.restore();
}

function drawArrows(
  ctx: CanvasRenderingContext2D, g: Geometry, gc: GeometryCache, f: Frame, t: Transform,
): void {
  const nc = g.cells.length;
  const { vx, vy, vmag, sorted, cwStart, cwWall, cwSign, cwUx, cwUy, areas } = gc;
  for (let i = 0; i < nc; i++) {
    let sx = 0, sy = 0;
    for (let k = cwStart[i]; k < cwStart[i + 1]; k++) {
      const out = cwSign[k] * f.flux[cwWall[k]];
      if (out > 0) { sx += out * cwUx[k]; sy += out * cwUy[k]; }
    }
    vx[i] = sx; vy[i] = sy; vmag[i] = Math.hypot(sx, sy);
  }
  sorted.set(vmag);
  sorted.sort();
  const ref = percentileSorted(sorted, nc, 0.95);
  if (!(ref > 0)) return;

  const sign = t.flipY ? -1 : 1;
  const path = new Path2D(); // shafts
  const heads = new Path2D();
  for (let i = 0; i < nc; i++) {
    const m = vmag[i];
    if (m < 0.03 * ref) continue;
    const cell = g.cells[i];
    const half = 0.5 * 0.42 * Math.sqrt(areas[i]) * Math.min(1, m / ref); // half the length, world units
    const dx = (vx[i] / m) * half, dy = (vy[i] / m) * half;
    const x0 = (cell.cx - dx) * t.scale + t.tx, y0 = t.ty + sign * (cell.cy - dy) * t.scale;
    const x1 = (cell.cx + dx) * t.scale + t.tx, y1 = t.ty + sign * (cell.cy + dy) * t.scale;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) continue;
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    const headLen = Math.min(len, Math.max(3, 0.3 * len));
    const hw = headLen * 0.4;
    const bx = x1 - ux * headLen, by = y1 - uy * headLen;
    path.moveTo(x0, y0);
    path.lineTo(bx, by);
    heads.moveTo(x1, y1);
    heads.lineTo(bx - uy * hw, by + ux * hw);
    heads.lineTo(bx + uy * hw, by - ux * hw);
    heads.closePath();
  }
  ctx.strokeStyle = "#f4f6f4";
  ctx.fillStyle = "#f4f6f4";
  ctx.lineWidth = 1.25;
  ctx.stroke(path);
  ctx.fill(heads);
}
