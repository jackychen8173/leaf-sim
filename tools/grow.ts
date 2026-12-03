// Grow a VirtualLeaf leaf from the command line and report its size as it goes.
//
//   npx tsx tools/grow.ts <start.xml> <hours> [seed] [compare1.xml compare2.xml ...]
//
// The compare files (VirtualLeaf's own saved leaves) are summarised the same way for comparison.

import fs from "node:fs";
import { MECH_DEFAULTS, VleafMechanics, checkTopology, mechParamsFromVleaf } from "../src/core/growth/vleaf";
import { defaultParams, paramsFromVleaf } from "../src/core/params";
import { VLEAF_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { cellArea, checkTissue, type Tissue } from "../src/core/tissue";
import { parseVleafXml } from "../src/tissues/vleafXml";

const raw = process.argv.slice(2);
// name=value pairs change a model parameter (VirtualLeaf names).
const overrides = raw.filter((x) => /^[A-Za-z_0-9]+=/.test(x)).map((x) => x.split("=", 2) as [string, string]);
const [startFile, hoursArg, seedArg, ...compare] = raw.filter((x) => !/^[A-Za-z_0-9]+=/.test(x));
if (!startFile || !hoursArg) { console.error("Usage: tsx tools/grow.ts <start.xml> <hours> [seed] [compare.xml ...]"); process.exit(1); }

function summary(t: Tissue): string {
  let area = 0, maxA = 0, maxPd = 0;
  for (const c of t.cells) area += cellArea(t, c);
  for (const a of t.A) maxA = Math.max(maxA, a);
  for (const d of t.pd) maxPd = Math.max(maxPd, d);
  return `t=${(t.time / 3600).toFixed(2)} h  cells=${t.cells.length}  nodes=${t.nodeX.length}  walls=${t.walls.length}  area=${area.toFixed(0)}  maxA=${maxA.toFixed(2)}  maxPD=${maxPd.toFixed(2)}`;
}

for (const f of compare) {
  const { tissue } = parseVleafXml(fs.readFileSync(f, "utf8"));
  console.log(`VirtualLeaf saved  ${summary(tissue)}  (${f.split(/[\\/]/).pop()})`);
}

const parsed = parseVleafXml(fs.readFileSync(startFile, "utf8"));
const tissue = parsed.tissue;
const params = { ...defaultParams(), ...paramsFromVleaf(parsed.params) };
const mech = { ...MECH_DEFAULTS, ...mechParamsFromVleaf(parsed.params) };
for (const [k, v] of overrides) {
  if (k in params) (params as unknown as Record<string, number>)[k] = Number(v);
  else if (k in mech) (mech as unknown as Record<string, number>)[k] = Number(v);
  else { console.error(`Unknown parameter: ${k}`); process.exit(1); }
}
const sim = new Simulation(tissue, params, { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true });
const m = new VleafMechanics(tissue, mech, Number(seedArg ?? 1));
const tEnd = tissue.time + Number(hoursArg) * 3600;
console.log(`start              ${summary(tissue)}`);

const started = Date.now();
let sweeps = 0, nextReport = tissue.time + 1800;
while (tissue.time < tEnd) {
  const dh = m.sweep();
  sweeps++;
  const inserted = m.insertNodes();
  let changed = inserted > 0;
  if (-dh < mech.energy_threshold) {
    if (m.houseKeeping() > 0) changed = true;
    if (changed) sim.rebuild();
    sim.advance(mech.rd_dt);
  } else if (changed) sim.rebuild();
  if (tissue.time >= nextReport) {
    nextReport += 1800;
    console.log(`ours               ${summary(tissue)}  sweeps=${sweeps}  divisions=${m.divisions}  failed=${m.failedDivisions}`);
  }
  if (sweeps > 5e6) { console.log("stopped: too many sweeps"); break; }
}
console.log(`done in ${((Date.now() - started) / 1000).toFixed(1)} s, ${sweeps} sweeps, accepted ${(100 * m.accepted / m.tried).toFixed(0)}% of moves`);
const problems = [...checkTissue(tissue), ...checkTopology(tissue)];
console.log(problems.length ? `PROBLEMS (${problems.length}):\n${problems.slice(0, 10).join("\n")}` : "tissue checks: ok");
