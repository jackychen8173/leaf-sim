// Cross-check against tissue-simulator: the 40x12 strip with VirtualLeaf's values, growth off.
//
// tests/fixtures/strip_t600.json was made by tools/vtu-to-fixture.ts from a run of
//   bin/simulator patpd_leaf.model patpd_leaf.init patpd_leaf.solver
// with the input files of tissue-simulator's results/2026-12-03_leafsim_fixture
// (bash run.sh 2026-12-03_leafsim_fixture t_end=600 n_print=31), using a build of tissue-simulator
// (commit 6f0714b) with ONE line fixed: src/rungeKutta.cc line 519 must pass ak3W, not ak2W.
// Without that fix tissue-simulator's wall values (PD, wall PIN) change at about 0.6x the right
// rate (PD at t = 20 comes out 0.270 where the exact answer is 0.6 * (1 - exp(-1)) = 0.379).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultParams } from "../src/core/params";
import { TISSUE_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { OUTSIDE, wallMidpoint } from "../src/core/tissue";
import { makeRectangle } from "../src/tissues/grid";

interface Frame {
  frame: number;
  cells: { type: number[]; Z: number[]; A: number[]; P: number[] };
  faces: { cell: number[]; mx: number[]; my: number[]; pin: number[]; pd: number[] };
}

const file = path.join(__dirname, "fixtures", "strip_t600.json");
const fixture = JSON.parse(fs.readFileSync(file, "utf8")) as { frames: Frame[] };

/** Largest |ours - theirs| / max(|theirs|, floor) over a set of values. */
function worst(ours: number[], theirs: number[], floor: number): number {
  let m = 0;
  for (let i = 0; i < theirs.length; i++) {
    const rel = Math.abs(ours[i] - theirs[i]) / Math.max(Math.abs(theirs[i]), floor);
    if (rel > m) m = rel;
  }
  return m;
}

describe("40x12 strip against tissue-simulator", () => {
  const tissue = makeRectangle();
  const params = defaultParams();
  const sim = new Simulation(tissue, params, { solver: TISSUE_SOLVER, h0: 0.5 });

  // Face lookup: "cell:mx:my" -> wall index and which side that cell is on.
  const faceOf = new Map<string, { wall: number; side: 1 | 2 }>();
  const key = (cell: number, x: number, y: number) => `${cell}:${x.toFixed(3)}:${y.toFixed(3)}`;
  tissue.walls.forEach((w, i) => {
    const [mx, my] = wallMidpoint(tissue, w);
    faceOf.set(key(w.c1, mx, my), { wall: i, side: 1 });
    if (w.c2 !== OUTSIDE) faceOf.set(key(w.c2, mx, my), { wall: i, side: 2 });
  });

  const centreSource = 39 * 12 + 6;   // Z starts at 0 here, so Z / aux_cons is the time

  for (const frame of fixture.frames) {
    it(`frame ${frame.frame} agrees within 0.01%`, () => {
      const time = frame.cells.Z[centreSource] / params.aux_cons;
      expect(time).toBeCloseTo(frame.frame * 20, 3);
      sim.advanceTo(time);

      expect(tissue.cells.map((c) => c.type)).toEqual(frame.cells.type);
      const maxA = Math.max(...frame.cells.A), maxP = Math.max(...frame.cells.P);
      const errA = worst(tissue.A, frame.cells.A, 1e-3 * maxA);
      const errP = worst(tissue.P, frame.cells.P, 1e-3 * maxP);
      const errZ = worst(tissue.Z, frame.cells.Z, 1e-2);

      const pin: number[] = [], pd: number[] = [];
      for (let k = 0; k < frame.faces.cell.length; k++) {
        const hit = faceOf.get(key(frame.faces.cell[k], frame.faces.mx[k], frame.faces.my[k]));
        expect(hit, `face ${k} of cell ${frame.faces.cell[k]}`).toBeDefined();
        pin.push(hit!.side === 1 ? tissue.pin1[hit!.wall] : tissue.pin2[hit!.wall]);
        pd.push(tissue.pd[hit!.wall]);
      }
      const maxPin = Math.max(...frame.faces.pin), maxPd = Math.max(...frame.faces.pd);
      const errPin = worst(pin, frame.faces.pin, 1e-3 * maxPin);
      const errPd = worst(pd, frame.faces.pd, 1e-3 * maxPd);

      console.log(`frame ${frame.frame} (t=${time.toFixed(0)}): worst relative difference  A ${errA.toExponential(2)}  P ${errP.toExponential(2)}  PIN ${errPin.toExponential(2)}  PD ${errPd.toExponential(2)}  | max A ${maxA.toPrecision(4)}, steps ${sim.steps}`);
      expect(errZ).toBeLessThan(1e-5);
      expect(errA).toBeLessThan(1e-4);
      expect(errP).toBeLessThan(1e-4);
      expect(errPin).toBeLessThan(1e-4);
      expect(errPd).toBeLessThan(1e-4);
    });
  }
});
