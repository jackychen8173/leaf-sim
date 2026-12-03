// Convert tissue-simulator VTU result frames into a JSON test fixture.
//
// Usage: npx tsx tools/vtu-to-fixture.ts <resultsDir> <outJson> <frame> [<frame> ...]
//
// Reads VTK_cells%06d.vtu and VTK_walls%06d.vtu for each requested frame
// (ASCII VTK UnstructuredGrid XML) and writes one fixture with, per frame:
//   cells: type, Z, A, P indexed by cell index (row*COLS + col)
//   faces: one record per (cell, side): owning cell, wall midpoint, PIN, PD
//
// The tissue is a fixed ROWS x COLS grid of unit squares, x in [-6, 6], y in [0, 40].

import * as fs from "node:fs";
import * as path from "node:path";

const ROWS = 40;
const COLS = 12;
const NCELLS = ROWS * COLS;
const X0 = -6; // left edge of column 0
const SOURCE = "tissue-simulator 2026-12-03_leafsim_fixture, t_end=600, n_print=31";

interface DataArray {
  name: string | null;
  comps: number;
  values: number[];
}

interface Vtu {
  arrays: DataArray[];
  points: number[]; // flat xyz
  connectivity: number[];
  offsets: number[];
}

function parseVtu(file: string): Vtu {
  const text = fs.readFileSync(file, "utf8");
  const arrays: DataArray[] = [];
  const re = /<DataArray([^>]*)>([\s\S]*?)<\/DataArray>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const attrs = m[1];
    const name = /Name="([^"]*)"/.exec(attrs)?.[1] ?? null;
    const comps = Number(/NumberOfComponents="(\d+)"/.exec(attrs)?.[1] ?? "1");
    const body = m[2].trim();
    const values = body === "" ? [] : body.split(/\s+/).map(Number);
    arrays.push({ name, comps, values });
  }
  if (arrays.length === 0 || arrays[0].name !== null || arrays[0].comps !== 3) {
    throw new Error(`${file}: first DataArray is not the unnamed 3-component Points array`);
  }
  const get = (name: string): number[] => {
    const a = arrays.find((x) => x.name === name);
    if (!a) throw new Error(`${file}: missing DataArray "${name}"`);
    return a.values;
  };
  return {
    arrays,
    points: arrays[0].values,
    connectivity: get("connectivity"),
    offsets: get("offsets"),
  };
}

function array(v: Vtu, name: string, file: string, expectLen: number): number[] {
  const a = v.arrays.find((x) => x.name === name);
  if (!a) throw new Error(`${file}: missing DataArray "${name}"`);
  if (a.values.length !== expectLen) {
    throw new Error(`${file}: "${name}" has ${a.values.length} values, expected ${expectLen}`);
  }
  return a.values;
}

/** Mean of the polygon's vertices for each VTK cell (polygon). */
function centroids(v: Vtu): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = 0;
  for (const end of v.offsets) {
    let sx = 0;
    let sy = 0;
    for (let k = start; k < end; k++) {
      const p = v.connectivity[k];
      sx += v.points[3 * p];
      sy += v.points[3 * p + 1];
    }
    const n = end - start;
    out.push([sx / n, sy / n]);
    start = end;
  }
  return out;
}

const r10 = (x: number): number => Number(x.toPrecision(10));

// Side order: bottom, top, left, right.
function sideMidpoints(row: number, col: number): Array<[number, number]> {
  return [
    [col + X0 + 0.5, row],
    [col + X0 + 0.5, row + 1],
    [col + X0, row + 0.5],
    [col + X0 + 1, row + 0.5],
  ];
}

interface FrameOut {
  frame: number;
  cells: { type: number[]; Z: number[]; A: number[]; P: number[] };
  faces: { cell: number[]; mx: number[]; my: number[]; pin: number[]; pd: number[] };
}

let reordered = false;

function convertFrame(dir: string, frame: number): FrameOut {
  const tag = String(frame).padStart(6, "0");
  const cellsFile = path.join(dir, `VTK_cells${tag}.vtu`);
  const wallsFile = path.join(dir, `VTK_walls${tag}.vtu`);

  // ---- cells ----
  const cv = parseVtu(cellsFile);
  const cc = centroids(cv);
  if (cc.length !== NCELLS) throw new Error(`${cellsFile}: ${cc.length} cells, expected ${NCELLS}`);
  const vec = array(cv, "cell vector", cellsFile, NCELLS * 3);
  const aRaw = array(cv, "cell vector length", cellsFile, NCELLS);
  const pRaw = array(cv, "cell variable 4", cellsFile, NCELLS);

  // file position -> grid index, from the centroid (verify, reorder if needed)
  const gridOf: number[] = new Array(NCELLS);
  const seen = new Array<boolean>(NCELLS).fill(false);
  for (let i = 0; i < NCELLS; i++) {
    const col = Math.round(cc[i][0] - X0 - 0.5);
    const row = Math.round(cc[i][1] - 0.5);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) {
      throw new Error(`${cellsFile}: cell ${i} centroid (${cc[i]}) outside the grid`);
    }
    if (Math.abs(cc[i][0] - (col + X0 + 0.5)) > 0.1 || Math.abs(cc[i][1] - (row + 0.5)) > 0.1) {
      throw new Error(`${cellsFile}: cell ${i} centroid (${cc[i]}) is not within 0.1 of a square centre`);
    }
    const g = row * COLS + col;
    if (seen[g]) throw new Error(`${cellsFile}: two cells map to grid index ${g}`);
    seen[g] = true;
    gridOf[i] = g;
    if (g !== i) reordered = true;
  }
  const type = new Array<number>(NCELLS);
  const Z = new Array<number>(NCELLS);
  const A = new Array<number>(NCELLS);
  const P = new Array<number>(NCELLS);
  for (let i = 0; i < NCELLS; i++) {
    const g = gridOf[i];
    type[g] = r10(vec[3 * i + 1]);
    Z[g] = r10(vec[3 * i + 2]);
    A[g] = r10(aRaw[i]);
    P[g] = r10(pRaw[i]);
  }

  // ---- faces ----
  const wv = parseVtu(wallsFile);
  const wc = centroids(wv);
  const nrec = NCELLS * 4;
  if (wc.length !== nrec) throw new Error(`${wallsFile}: ${wc.length} wall records, expected ${nrec}`);
  const pinRaw = array(wv, "wall variable 0", wallsFile, nrec);
  const pdRaw = array(wv, "wall variable 1", wallsFile, nrec);
  array(wv, "wall length", wallsFile, nrec);

  const owner = new Array<number>(nrec);
  const side = new Array<number>(nrec);
  const mx = new Array<number>(nrec);
  const my = new Array<number>(nrec);
  const perCellSides: number[][] = Array.from({ length: NCELLS }, () => [0, 0, 0, 0]);
  for (let r = 0; r < nrec; r++) {
    const [cx, cy] = wc[r];
    const col = Math.floor(cx - X0);
    const row = Math.floor(cy);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) {
      throw new Error(`${wallsFile}: record ${r} centroid (${cx}, ${cy}) outside the grid`);
    }
    const mids = sideMidpoints(row, col);
    let best = 0;
    let bestD = Infinity;
    for (let s = 0; s < 4; s++) {
      const d = Math.hypot(cx - mids[s][0], cy - mids[s][1]);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    const cell = row * COLS + col;
    owner[r] = cell;
    side[r] = best;
    mx[r] = mids[best][0];
    my[r] = mids[best][1];
    perCellSides[cell][best]++;
  }
  for (let c = 0; c < NCELLS; c++) {
    if (perCellSides[c].some((n) => n !== 1)) {
      throw new Error(
        `${wallsFile}: cell ${c} (row ${Math.floor(c / COLS)}, col ${c % COLS}) has side counts ` +
          `[bottom, top, left, right] = [${perCellSides[c].join(", ")}], expected one each`,
      );
    }
  }

  return {
    frame,
    cells: { type, Z, A, P },
    faces: {
      cell: owner,
      mx,
      my,
      pin: pinRaw.map(r10),
      pd: pdRaw.map(r10),
    },
  };
}

function sanity(f: FrameOut): void {
  const { type, A } = f.cells;
  let maxA = -Infinity;
  let maxAcell = -1;
  for (let i = 0; i < NCELLS; i++) {
    if (A[i] > maxA) {
      maxA = A[i];
      maxAcell = i;
    }
  }
  const idx = (t: number) => type.map((v, i) => (v === t ? i : -1)).filter((i) => i >= 0);
  const t1 = idx(1);
  const t2 = idx(2);
  const rc = (i: number) => `(r${Math.floor(i / COLS)},c${i % COLS})`;
  console.log(`frame ${f.frame}:`);
  console.log(`  max A = ${maxA} at cell ${maxAcell} ${rc(maxAcell)}`);
  console.log(`  type 1: ${t1.length} cells ${t1.map(rc).join(" ")}`);
  console.log(`  type 2: ${t2.length} cells ${t2.length ? "rows " + [...new Set(t2.map((i) => Math.floor(i / COLS)))].join(",") : ""}`);
  console.log(`  max PD = ${Math.max(...f.faces.pd)}, max PIN = ${Math.max(...f.faces.pin)}`);

  // Interior walls: two records (one per neighbouring cell) share a midpoint.
  const byMid = new Map<string, number[]>();
  for (let r = 0; r < f.faces.cell.length; r++) {
    const key = `${f.faces.mx[r]},${f.faces.my[r]}`;
    const list = byMid.get(key);
    if (list) list.push(r);
    else byMid.set(key, [r]);
  }
  let pairs = 0;
  let singles = 0;
  let maxDiff = 0;
  for (const list of byMid.values()) {
    if (list.length === 2) {
      pairs++;
      maxDiff = Math.max(maxDiff, Math.abs(f.faces.pd[list[0]] - f.faces.pd[list[1]]));
    } else if (list.length === 1) {
      singles++;
    } else {
      throw new Error(`midpoint shared by ${list.length} records`);
    }
  }
  console.log(`  interior walls: ${pairs} pairs, ${singles} boundary faces, max |pd diff| = ${maxDiff}`);
}

function main(): void {
  const [dir, outPath, ...frameArgs] = process.argv.slice(2);
  if (!dir || !outPath || frameArgs.length === 0) {
    console.error("Usage: npx tsx tools/vtu-to-fixture.ts <resultsDir> <outJson> <frame> [<frame> ...]");
    process.exit(2);
  }
  const frames = frameArgs.map((s) => {
    const n = Number(s);
    if (!Number.isInteger(n) || n < 0) throw new Error(`bad frame number: ${s}`);
    return n;
  });

  const outFrames: FrameOut[] = [];
  for (const fr of frames) {
    const f = convertFrame(dir, fr);
    sanity(f);
    outFrames.push(f);
  }

  const lines = [
    "{",
    `"source": ${JSON.stringify(SOURCE)},`,
    `"rows": ${ROWS}, "cols": ${COLS},`,
    `"frames": [`,
    outFrames.map((f) => JSON.stringify(f)).join(",\n"),
    "]",
    "}",
  ];
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, lines.join("\n") + "\n", { encoding: "utf8" });
  console.log(`cells reordered: ${reordered ? "yes" : "no"}`);
  console.log(`wrote ${outPath} (${frames.length} frames)`);
}

main();
