// Reader for VirtualLeaf leaf files (.xml). Works in the browser and in Node: it takes the
// XML text, never touches the file system.

import { XMLParser } from "fast-xml-parser";
import { OUTSIDE, emptyTissue, newCell, sizeState } from "../core/tissue";
import type { Tissue } from "../core/tissue";

export interface VleafFile {
  tissue: Tissue;
  /** Every <par>: number where the text parses as a number, number[] for valarrays, otherwise the string ("true"/"false" stay strings). */
  params: Record<string, number | number[] | string>;
  simtime: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type XmlNode = any;

const ARRAY_TAGS = new Set(["node", "cell", "wall", "val", "par"]);

const NUMBER_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function parseNumber(text: unknown): number {
  const s = String(text ?? "").trim();
  if (!NUMBER_RE.test(s)) throw new Error(`vleaf: expected a number, got "${s}"`);
  return Number(s);
}

function numOr(text: unknown, fallback: number): number {
  const s = String(text ?? "").trim();
  return NUMBER_RE.test(s) ? Number(s) : fallback;
}

function asArray(x: XmlNode): XmlNode[] {
  if (x === undefined || x === null || x === "") return [];
  return Array.isArray(x) ? x : [x];
}

function vals(container: XmlNode): number[] {
  return asArray(container?.val).map((v) => parseNumber(v["@_v"]));
}

function makeParser(): XMLParser {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    parseAttributeValue: false,
    parseTagValue: false,
    isArray: (name) => ARRAY_TAGS.has(name),
  });
}

interface RawWall {
  index: number;
  c1: number;
  c2: number;
  n1: number;
  n2: number;
  length: number;
  type: string;
  t1: number[];
  t2: number[];
}

function readLeaf(xmlText: string): XmlNode {
  const doc = makeParser().parse(xmlText);
  const leaf = doc?.leaf;
  if (!leaf) throw new Error("vleaf: no <leaf> element");
  return leaf;
}

/** Walls in file order, with outside sides normalised (c1 always real) and double-outside walls dropped. */
function readWalls(leaf: XmlNode, nCells: number): RawWall[] {
  const out: RawWall[] = [];
  const raw = asArray(leaf.walls?.wall).slice().sort(
    (a, b) => parseNumber(a["@_index"]) - parseNumber(b["@_index"]),
  );
  for (const w of raw) {
    let c1 = parseNumber(w["@_c1"]);
    let c2 = parseNumber(w["@_c2"]);
    if (c1 < 0) c1 = OUTSIDE;
    if (c2 < 0) c2 = OUTSIDE;
    if (c1 === OUTSIDE && c2 === OUTSIDE) continue;
    let t1 = vals(w.transporters1);
    let t2 = vals(w.transporters2);
    if (c1 === OUTSIDE) {
      [c1, c2] = [c2, c1];
      [t1, t2] = [t2, t1];
    }
    if (c1 >= nCells || c2 >= nCells) throw new Error(`vleaf: wall ${w["@_index"]} refers to a missing cell`);
    out.push({
      index: parseNumber(w["@_index"]),
      c1, c2,
      n1: parseNumber(w["@_n1"]),
      n2: parseNumber(w["@_n2"]),
      length: numOr(w["@_length"], NaN),
      type: String(w["@_wall_type"] ?? ""),
      t1, t2,
    });
  }
  return out;
}

/** The wall length attributes of the walls that parseVleafXml keeps, in the same order as tissue.walls. */
export function parseVleafWallLengths(xmlText: string): number[] {
  const leaf = readLeaf(xmlText);
  const nCells = asArray(leaf.cells?.cell).length;
  return readWalls(leaf, nCells).map((w) => w.length);
}

/** Interior nodes (strictly between the ends) walking the ring from index i to index j in direction dir. */
function walk(ring: number[], i: number, j: number, dir: 1 | -1, closed: boolean): number[] {
  const m = ring.length;
  const path = [ring[i]];
  let k = i;
  if (closed) {
    for (let s = 0; s < m; s++) {
      k = (k + dir + m) % m;
      path.push(ring[k]);
    }
    return path;
  }
  for (let s = 0; s < m; s++) {
    k = (k + dir + m) % m;
    path.push(ring[k]);
    if (k === j) break;
  }
  return path;
}

function pathLength(t: Tissue, path: number[]): number {
  let len = 0;
  for (let k = 0; k + 1 < path.length; k++) {
    len += Math.hypot(t.nodeX[path[k + 1]] - t.nodeX[path[k]], t.nodeY[path[k + 1]] - t.nodeY[path[k]]);
  }
  return len;
}

export function parseVleafXml(xmlText: string): VleafFile {
  const leaf = readLeaf(xmlText);
  const tissue = emptyTissue();

  // Parameters
  const params: Record<string, number | number[] | string> = {};
  for (const p of asArray(leaf.parameter?.par)) {
    const name = p["@_name"];
    if (name === undefined) continue;
    if (p.valarray !== undefined) {
      params[name] = vals(p.valarray);
    } else {
      const text = String(p["@_val"] ?? "").trim();
      params[name] = NUMBER_RE.test(text) ? Number(text) : text;
    }
  }

  // Nodes
  const nodesEl = leaf.nodes ?? {};
  const boundaryNode: boolean[] = [];
  for (const n of asArray(nodesEl.node)) {
    tissue.nodeX.push(parseNumber(n["@_x"]));
    tissue.nodeY.push(parseNumber(n["@_y"]));
    boundaryNode.push(String(n["@_boundary"]) === "true");
  }
  tissue.nodeTargetLength = numOr(nodesEl["@_target_length"], 0);
  const nn = tissue.nodeX.length;

  // Cells
  const cellsEl = leaf.cells ?? {};
  const rawCells = asArray(cellsEl.cell).slice().sort(
    (a, b) => parseNumber(a["@_index"]) - parseNumber(b["@_index"]),
  );
  rawCells.forEach((c, pos) => {
    const index = parseNumber(c["@_index"]);
    if (index !== pos) throw new Error(`vleaf: cell indices are not 0..n-1 (found ${index} at position ${pos})`);
    const nodes = asArray(c.node).map((n) => parseNumber(n["@_n"]));
    for (const n of nodes) if (n < 0 || n >= nn) throw new Error(`vleaf: cell ${index} uses missing node ${n}`);
    const cell = newCell(nodes, parseNumber(c["@_cell_type"] ?? 0));
    cell.targetArea = numOr(c["@_target_area"], 0);
    tissue.cells.push(cell);
    const chem = vals(asArray(c.chem)[0]);
    tissue.A.push(chem[0] ?? 0);
    tissue.P.push(chem[1] ?? 0);
    tissue.Z.push(chem[2] ?? 0);
  });
  tissue.baseArea = numOr(cellsEl["@_base_area"], 0);
  const nCells = tissue.cells.length;

  // Walls
  const walls = readWalls(leaf, nCells);
  const wallsOfCell: number[][] = tissue.cells.map(() => []);
  walls.forEach((w, i) => {
    wallsOfCell[w.c1].push(i);
    if (w.c2 !== OUTSIDE) wallsOfCell[w.c2].push(i);
  });
  const ringSets = tissue.cells.map((c) => new Set(c.nodes));

  for (const w of walls) {
    const ring = tissue.cells[w.c1].nodes;
    for (const n of [w.n1, w.n2]) if (n < 0 || n >= nn) throw new Error(`vleaf: wall ${w.index} uses missing node ${n}`);
    let path: number[];
    if (w.n1 === w.n2) {
      const i = ring.indexOf(w.n1);
      if (i < 0) throw new Error(`vleaf: wall ${w.index} end node ${w.n1} is not on cell ${w.c1}`);
      // Whole ring, closed back to n1; direction does not matter for a loop.
      path = walk(ring, i, i, 1, true);
    } else {
      const i = ring.indexOf(w.n1);
      const j = ring.indexOf(w.n2);
      if (i < 0 || j < 0) throw new Error(`vleaf: wall ${w.index} end nodes are not on cell ${w.c1}`);
      // End nodes of every other wall of c1.
      const others = new Set<number>();
      for (const k of wallsOfCell[w.c1]) {
        if (walls[k] === w) continue;
        others.add(walls[k].n1);
        others.add(walls[k].n2);
      }
      const cands = ([1, -1] as const).map((dir) => {
        const p = walk(ring, i, j, dir, false);
        const interior = p.slice(1, -1);
        const hits = interior.filter((n) => others.has(n)).length;
        return { p, interior, hits };
      });
      let pool = cands.filter((c) => c.hits === 0);
      if (pool.length === 0) {
        const best = Math.min(...cands.map((c) => c.hits));
        pool = cands.filter((c) => c.hits === best);
      }
      if (pool.length > 1) {
        const shared = (interior: number[]) =>
          w.c2 === OUTSIDE
            ? interior.every((n) => boundaryNode[n])
            : interior.every((n) => ringSets[w.c2].has(n));
        const good = pool.filter((c) => shared(c.interior));
        if (good.length > 0) pool = good;
      }
      if (pool.length > 1) {
        pool.sort((a, b) => pathLength(tissue, a.p) - pathLength(tissue, b.p) || a.p.length - b.p.length);
      }
      path = pool[0].p;
    }
    tissue.walls.push({ c1: w.c1, c2: w.c2, nodes: path });
    tissue.pd.push(w.t1[0] ?? 0);
    tissue.pin1.push(w.t1[1] ?? 0);
    tissue.pin2.push(w.t2[1] ?? 0);
    if (w.type === "aux_sink") {
      tissue.cells[w.c1].sinkWeight += 1;
      if (w.c2 !== OUTSIDE) tissue.cells[w.c2].sinkWeight += 1;
    } else if (w.type === "aux_source") {
      tissue.cells[w.c1].sourceWalls += 1;
      if (w.c2 !== OUTSIDE) tissue.cells[w.c2].sourceWalls += 1;
    }
  }
  sizeState(tissue);

  const simtime = numOr(leaf["@_simtime"], 0);
  tissue.time = simtime;
  return { tissue, params, simtime };
}
