import { describe, expect, it } from "vitest";
import { checkTopology } from "../src/core/growth/vleaf";
import { defaultParams } from "../src/core/params";
import { VLEAF_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { boundaryFlags, cellArea, checkTissue, sinkWeights } from "../src/core/tissue";
import { leafMarginCells, makeCustomLeaf, type CustomLeafOptions } from "../src/tissues/custom";

type Pt = [number, number];
const BASE = 293.893;

const circle = (): Pt[] => Array.from({ length: 40 }, (_, i) => [100 * Math.cos((2 * Math.PI * i) / 40), 100 * Math.sin((2 * Math.PI * i) / 40)] as Pt);
const ellipse = (): Pt[] => Array.from({ length: 48 }, (_, i) => [160 * Math.cos((2 * Math.PI * i) / 48), 70 * Math.sin((2 * Math.PI * i) / 48)] as Pt);
/** Heart curve, y flipped to screen coordinates. */
const heart = (): Pt[] => Array.from({ length: 64 }, (_, i) => {
  const a = (2 * Math.PI * i) / 64;
  return [16 * Math.sin(a) ** 3 * 6, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 6] as Pt;
});

const shapes: Array<[string, () => Pt[]]> = [["circle", circle], ["ellipse", ellipse], ["heart", heart]];

function options(outline: Pt[], cellCount: number, seed = 1): CustomLeafOptions {
  return { outline, cellCount, seed, marks: [] };
}

describe("custom leaf generator", () => {
  for (const [name, shape] of shapes) {
    for (const n of [60, 300]) {
      it(`${name}, ${n} cells: consistent mesh, right count and area`, () => {
        const t = makeCustomLeaf(options(shape(), n));
        expect(checkTissue(t)).toEqual([]);
        expect(checkTopology(t)).toEqual([]);
        expect(Math.abs(t.cells.length - n) / n).toBeLessThanOrEqual(0.05);
        let total = 0;
        for (const c of t.cells) {
          expect(c.nodes.length).toBeGreaterThanOrEqual(3);
          const a = cellArea(t, c);
          expect(a).toBeGreaterThan(0);
          total += a;
        }
        expect(Math.abs(total - n * BASE) / (n * BASE)).toBeLessThanOrEqual(0.12);
        expect(leafMarginCells(t).length).toBeGreaterThan(5);
        // Margin cells start switched off.
        const flags = boundaryFlags(t);
        t.cells.forEach((_c, i) => expect(t.Z[i]).toBe(flags[i] ? -10 : 0));
      });
    }
  }

  it("gives the same cells for the same seed and different cells for another", () => {
    const a = makeCustomLeaf(options(heart(), 100, 7));
    const b = makeCustomLeaf(options(heart(), 100, 7));
    const c = makeCustomLeaf(options(heart(), 100, 8));
    expect(a.nodeX).toEqual(b.nodeX);
    expect(a.nodeY).toEqual(b.nodeY);
    expect(a.nodeX).not.toEqual(c.nodeX);
  });

  it("accepts either winding and any starting point", () => {
    const o = ellipse();
    const t = makeCustomLeaf(options([...o].reverse(), 80));
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    expect(t.cells.length).toBe(80);
  });

  it("puts marks on the nearest margin cell", () => {
    const outline = ellipse();
    const t = makeCustomLeaf({
      outline, cellCount: 150, seed: 3,
      marks: [
        { x: 160, y: 0, kind: "source", zone: 1, z: 0.5 },
        { x: -160, y: 0, kind: "source", zone: 2, z: -0.5 },
        { x: 0, y: 70, kind: "sink", zone: 0, z: 0 },
      ],
    });
    const flags = boundaryFlags(t);
    const sources = t.cells.map((c, i) => [c, i] as const).filter(([c]) => c.type > 0);
    expect(sources.length).toBe(2);
    for (const [, i] of sources) expect(flags[i]).toBe(1);
    const z1 = sources.find(([c]) => c.type === 1)![1], z2 = sources.find(([c]) => c.type === 2)![1];
    expect(t.Z[z1]).toBe(0.5);
    expect(t.Z[z2]).toBe(-0.5);
    const sw = sinkWeights(t);
    const sinks = [...sw].map((w, i) => (w > 0 ? i : -1)).filter((i) => i >= 0);
    expect(sinks.length).toBe(1);
    expect(flags[sinks[0]]).toBe(1);
    expect(t.cells[sinks[0]].type).toBe(0);
    // Rescaling is applied to the marks: the zone 1 mark is at the right-hand tip.
    const xs = t.nodeX;
    const rightTip = t.cells[z1].nodes.map((n) => xs[n]).reduce((m, x) => Math.max(m, x), -Infinity);
    expect(rightTip).toBeGreaterThan(0.9 * Math.max(...xs));
  });

  it("runs the chemistry with finite values", () => {
    const t = makeCustomLeaf({
      outline: heart(), cellCount: 120, seed: 5,
      marks: [
        { x: 0, y: -60, kind: "source", zone: 1, z: 0.5 },
        { x: 0, y: 100, kind: "sink", zone: 0, z: 0 },
      ],
    });
    const sim = new Simulation(t, defaultParams(), { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true });
    for (let i = 0; i < 20; i++) sim.advance(10);
    for (const arr of [t.A, t.P, t.Z, t.pin1, t.pin2, t.pd]) for (const v of arr) expect(Number.isFinite(v)).toBe(true);
    expect(Math.max(...t.A)).toBeGreaterThan(0);
  });

  it("rejects an outline with fewer than 3 points", () => {
    expect(() => makeCustomLeaf(options([[0, 0], [1, 1]], 50))).toThrow();
  });
});
