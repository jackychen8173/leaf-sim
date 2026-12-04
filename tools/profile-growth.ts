// Where the time goes in a growing run: node sweeps, or chemistry.
//
//   npx tsx tools/profile-growth.ts [hours]
//
// Runs the growing semicircle leaf and prints real seconds spent in each part.

import { MECH_DEFAULTS, VleafMechanics } from "../src/core/growth/vleaf";
import { defaultParams } from "../src/core/params";
import { VLEAF_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { HALF_DISC_GROWTH, makeHalfDisc } from "../src/tissues/halfdisc";

const hours = Number(process.argv[2] ?? 4);
const t = makeHalfDisc();
const mech = { ...MECH_DEFAULTS, ...HALF_DISC_GROWTH };
// Trial switches: tiny=<error-scale floor>  sink=<sink strength>  carry=1 (keep the step size between chunks)
const opt = Object.fromEntries(process.argv.slice(3).map((a) => a.split("=")));
const params = defaultParams();
if (opt.sink) params.sam_auxin_breakdown = Number(opt.sink);
const sim = new Simulation(t, params, {
  solver: { ...VLEAF_SOLVER, tiny: opt.tiny ? Number(opt.tiny) : VLEAF_SOLVER.tiny },
  h0: 0.1, resetStepEachAdvance: !opt.carry,
});
const m = new VleafMechanics(t, mech, 1);

let sweepMs = 0, chemMs = 0, otherMs = 0, sweeps = 0, settled = 0;
const start = performance.now();
let nextReport = 3600;
while (t.time < hours * 3600) {
  let t0 = performance.now();
  const dh = m.sweep();
  sweeps++;
  sweepMs += performance.now() - t0;
  t0 = performance.now();
  let changed = m.insertNodes() > 0;
  if (-dh < mech.energy_threshold) {
    settled++;
    if (m.houseKeeping() > 0) changed = true;
    if (changed) sim.rebuild();
    otherMs += performance.now() - t0;
    t0 = performance.now();
    sim.advance(mech.rd_dt);
    chemMs += performance.now() - t0;
  } else {
    if (changed) sim.rebuild();
    otherMs += performance.now() - t0;
  }
  if (t.time >= nextReport) {
    const s = (v: number) => (v / 1000).toFixed(1);
    console.log(`${nextReport / 3600} h: ${t.cells.length} cells, ${t.nodeX.length} nodes | sweeps ${sweeps} (settled ${settled}) | sweep ${s(sweepMs)} s, chemistry ${s(chemMs)} s, other ${s(otherMs)} s, solver steps ${sim.steps}, total ${s(performance.now() - start)} s`);
    nextReport += 3600;
  }
}
