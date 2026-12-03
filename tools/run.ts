// Command-line run, for quick checks and sweeps without the dashboard.
//
//   npm run sim -- --tissue strip --t 600 --every 100
//   npm run sim -- --tissue semicircle --t 3000 --every 500 aux1decay=0.05
//   npm run sim -- --tissue "C:/path/PATPD_size3_0h.xml" --t 9000 --every 1000 transport=6
//
// Any name=value pair changes a model parameter (VirtualLeaf names).

import fs from "node:fs";
import { PARAM_DEFS, defaultParams, paramsFromVleaf, type ParamKey, type Params } from "../src/core/params";
import { TISSUE_SOLVER, VLEAF_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { OUTSIDE, type Tissue } from "../src/core/tissue";
import { makeRectangle, makeSemicircle } from "../src/tissues/grid";
import { parseVleafXml } from "../src/tissues/vleafXml";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
let tissueArg = "strip", tEnd = 600, every = 100;
const changes: Array<[string, string]> = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--tissue") tissueArg = args[++i];
  else if (a === "--t") tEnd = Number(args[++i]);
  else if (a === "--every") every = Number(args[++i]);
  else if (a.includes("=")) { const [k, v] = a.split("=", 2); changes.push([k, v]); }
  else fail(`Unknown argument: ${a}`);
}
if (!(tEnd > 0) || !(every > 0)) fail("--t and --every must be positive numbers.");

let tissue: Tissue;
let params: Params = defaultParams();
let vleaf = false;
if (tissueArg === "strip") tissue = makeRectangle();
else if (tissueArg === "semicircle") tissue = makeSemicircle();
else if (tissueArg === "grid") tissue = makeRectangle({ rows: 20, cols: 20 });
else {
  if (!fs.existsSync(tissueArg)) fail(`No such tissue: ${tissueArg} (use strip, semicircle, grid or a VirtualLeaf .xml path).`);
  const file = parseVleafXml(fs.readFileSync(tissueArg, "utf8"));
  tissue = file.tissue;
  params = paramsFromVleaf(file.params);
  vleaf = true;
}

const known = new Set(PARAM_DEFS.map((d) => d.key as string));
for (const [k, v] of changes) {
  if (!known.has(k)) fail(`Unknown parameter: ${k}. Known: ${[...known].join(", ")}`);
  const value = Number(v);
  if (!Number.isFinite(value)) fail(`${k}=${v} is not a number.`);
  params[k as ParamKey] = value;
}

const sim = vleaf
  ? new Simulation(tissue, params, { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true })
  : new Simulation(tissue, params, { solver: TISSUE_SOLVER, h0: 0.5 });

console.log(`${tissue.cells.length} cells, ${tissue.walls.length} walls, start time ${tissue.time}`);
console.log("time      maxA      totalA    maxPD     maxPIN    steps");
const started = Date.now();
const t0 = tissue.time;
for (let t = t0 + every; t <= t0 + tEnd + 1e-9; t += every) {
  sim.advanceTo(t);
  let maxA = 0, maxPd = 0, maxPin = 0;
  for (const a of tissue.A) if (a > maxA) maxA = a;
  tissue.walls.forEach((w, i) => {
    if (w.c2 === OUTSIDE) return;
    if (tissue.pd[i] > maxPd) maxPd = tissue.pd[i];
    if (tissue.pin1[i] > maxPin) maxPin = tissue.pin1[i];
    if (tissue.pin2[i] > maxPin) maxPin = tissue.pin2[i];
  });
  const f = (x: number) => x.toPrecision(4).padEnd(10);
  console.log(`${f(t)}${f(maxA)}${f(sim.totalAuxin())}${f(maxPd)}${f(maxPin)}${sim.steps}`);
}
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
