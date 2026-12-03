// Regular tissues: the rectangular strip / square grid and the half-disc ("semicircle") leaf.
// Ported from tissue-simulator's examples/tutorials/patpd_virtualleaf/generate_patpd.py so the
// same settings give the same cells, in the same order (cell index = row * cols + col).

import { emptyTissue, newCell, sizeState, type Tissue } from "../core/tissue";

export interface GridOptions {
  /** Rows of cells; row 0 is the leaf base. For the semicircle: rings from the base out to the arc. */
  rows: number;
  /** Columns of cells. For the semicircle: cells around the arc. */
  cols: number;
  /** Source clusters spread evenly along the top row (or outer ring). */
  nSources: number;
  /** Columns per source cluster. */
  sourceWidth: number;
  /** Starting Z of each source cluster, left to right. With aux_cons = 1e-4: 0 = on at once, -0.05 = on at t = 500. */
  zoneZ: number[];
  /** Starting Z of every other margin cell (-10 = never switches on in a normal run). */
  zOff: number;
  /** Whether the base is a sink. */
  sinkBase: boolean;
}

export const STRIP_DEFAULTS: GridOptions = {
  rows: 40, cols: 12, nSources: 5, sourceWidth: 1,
  zoneZ: [-0.1, -0.05, 0, -0.05, -0.1], zOff: -10, sinkBase: true,
};

export const SEMICIRCLE_DEFAULTS: GridOptions = {
  rows: 10, cols: 50, nSources: 5, sourceWidth: 1,
  zoneZ: [-0.1, -0.05, 0, -0.05, -0.1], zOff: -10, sinkBase: true,
};

/** Evenly spaced [startCol, endCol] source clusters (generate_patpd.py source_ranges). */
export function sourceRanges(cols: number, nSources: number, width: number): Array<[number, number]> {
  const gap = (cols - nSources * width) / (nSources + 1);
  const ranges: Array<[number, number]> = [];
  for (let k = 0; k < nSources; k++) {
    const start = pyRound((k + 1) * gap + k * width);
    ranges.push([start, start + width - 1]);
  }
  return ranges;
}

/** Python's round(): halves go to the nearest even whole number. */
function pyRound(x: number): number {
  const fl = Math.floor(x);
  const diff = x - fl;
  if (diff < 0.5) return fl;
  if (diff > 0.5) return fl + 1;
  return fl % 2 === 0 ? fl : fl + 1;
}

function checkOptions(o: GridOptions): void {
  if (o.rows < 2 || o.cols < 2) throw new Error("The tissue needs at least 2 rows and 2 columns.");
  if (o.zoneZ.length !== o.nSources) throw new Error(`zoneZ has ${o.zoneZ.length} values but there are ${o.nSources} source clusters.`);
  if (o.nSources * o.sourceWidth > o.cols) throw new Error("The source clusters do not fit along the top row.");
}

function fillCells(
  t: Tissue, o: GridOptions,
  isBoundary: (r: number, c: number) => boolean,
  isSink: (r: number, c: number) => boolean,
): void {
  const ranges = sourceRanges(o.cols, o.nSources, o.sourceWidth);
  const cluster = new Map<number, number>();
  ranges.forEach(([s, e], k) => { for (let col = s; col <= e; col++) cluster.set(col, k); });
  sizeState(t);
  for (let r = 0; r < o.rows; r++) {
    for (let c = 0; c < o.cols; c++) {
      const i = r * o.cols + c;
      const cell = t.cells[i];
      const isSource = r === o.rows - 1 && cluster.has(c);
      const sink = o.sinkBase && isSink(r, c);
      cell.type = isSource ? 1 : sink ? 2 : 0;
      cell.sinkWeight = sink && !isSource ? 1 : 0;
      t.Z[i] = isSource ? o.zoneZ[cluster.get(c)!] : isBoundary(r, c) ? o.zOff : 0;
    }
  }
}

/** rows x cols grid of unit squares. x runs from -cols/2 to cols/2, y from 0 (base) to rows. */
export function makeRectangle(options: Partial<GridOptions> = {}, dx = 1, dy = 1): Tissue {
  const o = { ...STRIP_DEFAULTS, ...options };
  checkOptions(o);
  const { rows, cols } = o;
  const t = emptyTissue();
  const x0 = -cols * dx / 2;
  const vert = (i: number, j: number) => j * (cols + 1) + i;
  const cellIdx = (r: number, c: number) => r * cols + c;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { t.nodeX.push(x0 + i * dx); t.nodeY.push(j * dy); }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      t.cells.push(newCell([vert(c, r), vert(c + 1, r), vert(c + 1, r + 1), vert(c, r + 1)]));

  const wall = (c1: number, c2: number, v1: number, v2: number) => {
    // Keep a real cell in c1; the outside (if any) goes in c2.
    if (c1 < 0) t.walls.push({ c1: c2, c2: -1, nodes: [v1, v2] });
    else t.walls.push({ c1, c2, nodes: [v1, v2] });
  };
  for (let c = 0; c < cols; c++) wall(-1, cellIdx(0, c), vert(c, 0), vert(c + 1, 0));
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols; c++) wall(cellIdx(r, c), cellIdx(r + 1, c), vert(c, r + 1), vert(c + 1, r + 1));
  for (let c = 0; c < cols; c++) wall(-1, cellIdx(rows - 1, c), vert(c, rows), vert(c + 1, rows));
  for (let r = 0; r < rows; r++) wall(-1, cellIdx(r, 0), vert(0, r), vert(0, r + 1));
  for (let r = 0; r < rows; r++)
    for (let c = 1; c < cols; c++) wall(cellIdx(r, c - 1), cellIdx(r, c), vert(c, r), vert(c, r + 1));
  for (let r = 0; r < rows; r++) wall(-1, cellIdx(r, cols - 1), vert(cols, r), vert(cols, r + 1));

  fillCells(t, o,
    (r, c) => r === 0 || r === rows - 1 || c === 0 || c === cols - 1,
    (r) => r === 0);
  return t;
}

/**
 * Half-disc leaf: `rows` rings from a short flat base out to the arc, `cols` cells around.
 * Sources sit on the outer ring; the sink is every cell whose centre is within half a ring of the base.
 */
export function makeSemicircle(options: Partial<GridOptions> = {}, rMax = 10): Tissue {
  const o = { ...SEMICIRCLE_DEFAULTS, ...options };
  checkOptions(o);
  const { rows: nRings, cols: nCols } = o;
  const t = emptyTissue();
  const radii: number[] = [];
  for (let r = 0; r < nRings; r++) radii.push(rMax * (r + 1) / nRings);
  const angles: number[] = [];
  for (let i = 0; i <= nCols; i++) angles.push(i * Math.PI / nCols);

  for (let i = 0; i <= nCols; i++) { t.nodeX.push(-(radii[0] * 0.1) + i * (2 * radii[0] * 0.1 / nCols)); t.nodeY.push(0); }
  for (const R of radii) for (const a of angles) { t.nodeX.push(-R * Math.cos(a)); t.nodeY.push(R * Math.sin(a)); }

  const baseVert = (i: number) => i;
  const arcVert = (r: number, i: number) => (r + 1) * (nCols + 1) + i;
  const innerVert = (r: number, i: number) => (r === 0 ? baseVert(i) : arcVert(r - 1, i));
  const cellIdx = (r: number, c: number) => r * nCols + c;

  for (let r = 0; r < nRings; r++)
    for (let c = 0; c < nCols; c++)
      t.cells.push(newCell([innerVert(r, c), innerVert(r, c + 1), arcVert(r, c + 1), arcVert(r, c)]));

  const wall = (c1: number, c2: number, v1: number, v2: number) => {
    if (c1 < 0) t.walls.push({ c1: c2, c2: -1, nodes: [v1, v2] });
    else t.walls.push({ c1, c2, nodes: [v1, v2] });
  };
  for (let c = 0; c < nCols; c++) wall(-1, cellIdx(0, c), baseVert(c), baseVert(c + 1));
  for (let r = 0; r < nRings - 1; r++)
    for (let c = 0; c < nCols; c++) wall(cellIdx(r, c), cellIdx(r + 1, c), arcVert(r, c), arcVert(r, c + 1));
  for (let c = 0; c < nCols; c++) wall(-1, cellIdx(nRings - 1, c), arcVert(nRings - 1, c), arcVert(nRings - 1, c + 1));
  for (let r = 0; r < nRings; r++) wall(-1, cellIdx(r, 0), innerVert(r, 0), arcVert(r, 0));
  for (let r = 0; r < nRings; r++)
    for (let c = 1; c < nCols; c++) wall(cellIdx(r, c - 1), cellIdx(r, c), innerVert(r, c), arcVert(r, c));
  for (let r = 0; r < nRings; r++) wall(-1, cellIdx(r, nCols - 1), innerVert(r, nCols), arcVert(r, nCols));

  const sinkY = radii[0] / 2 + 0.05;
  const centreY = (r: number, c: number) => {
    const midR = r === 0 ? radii[r] / 2 : (radii[r - 1] + radii[r]) / 2;
    return midR * Math.sin((c + 0.5) * Math.PI / nCols);
  };
  fillCells(t, o,
    (r, c) => r === 0 || r === nRings - 1 || c === 0 || c === nCols - 1,
    (r, c) => centreY(r, c) <= sinkY);
  return t;
}
