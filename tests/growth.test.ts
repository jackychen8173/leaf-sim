import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { MECH_DEFAULTS, VleafMechanics, checkTopology, mechParamsFromVleaf } from "../src/core/growth/vleaf";
import { defaultParams, paramsFromVleaf } from "../src/core/params";
import { VLEAF_SOLVER } from "../src/core/rk45";
import { Simulation } from "../src/core/sim";
import { cellArea, cellCentroid, checkTissue, sinkWeights, wallLength } from "../src/core/tissue";
import { parseVleafXml } from "../src/tissues/vleafXml";

const xml = fs.readFileSync(path.join(__dirname, "..", "public", "leaves", "PATPD_size3_0h.xml"), "utf8");
const load = () => parseVleafXml(xml);
const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);

describe("VirtualLeaf division", () => {
  it("keeps area, shares PIN and PD along cut walls, and starts the new wall empty", () => {
    const { tissue: t } = load();
    for (let w = 0; w < t.walls.length; w++) { t.pin1[w] = 2; t.pin2[w] = 3; t.pd[w] = 5; }
    t.cells.forEach((_c, i) => { t.A[i] = 1 + i; t.P[i] = 10 + i; });
    const m = new VleafMechanics(t, MECH_DEFAULTS, 1);
    const ci = 0;
    const areaBefore = cellArea(t, t.cells[ci]);
    const totalBefore = sum(t.cells.map((c) => cellArea(t, c)));
    const target = t.cells[ci].targetArea;
    const [pin1, pin2, pd] = [sum(t.pin1), sum(t.pin2), sum(t.pd)];
    const lengthBefore = sum(t.walls.map((w) => wallLength(t, w)));
    const nCells = t.cells.length, nWalls = t.walls.length;

    expect(m.divide(ci)).toBe(true);

    const di = t.cells.length - 1;
    expect(t.cells.length).toBe(nCells + 1);
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    expect(cellArea(t, t.cells[ci]) + cellArea(t, t.cells[di])).toBeCloseTo(areaBefore, 6);
    expect(sum(t.cells.map((c) => cellArea(t, c)))).toBeCloseTo(totalBefore, 6);
    // Daughters: same concentrations, half the target area each.
    expect(t.A[di]).toBe(t.A[ci]);
    expect(t.P[di]).toBe(t.P[ci]);
    expect(t.cells[ci].targetArea).toBeCloseTo(target / 2, 9);
    expect(t.cells[di].targetArea).toBeCloseTo(target / 2, 9);
    // The new wall is last, joins the daughters and is empty.
    const last = t.walls.length - 1;
    expect([t.walls[last].c1, t.walls[last].c2]).toEqual([ci, di]);
    expect([t.pin1[last], t.pin2[last], t.pd[last]]).toEqual([0, 0, 0]);
    // Split walls share their contents by length, so totals are unchanged.
    expect(t.walls.length).toBeGreaterThan(nWalls);
    expect(sum(t.pin1)).toBeCloseTo(pin1, 9);
    expect(sum(t.pin2)).toBeCloseTo(pin2, 9);
    expect(sum(t.pd)).toBeCloseTo(pd, 9);
    expect(sum(t.walls.slice(0, last).map((w) => wallLength(t, w)))).toBeCloseTo(lengthBefore, 6);
  });

  it("can divide every cell of the leaf and stay consistent", () => {
    const { tissue: t } = load();
    const m = new VleafMechanics(t, MECH_DEFAULTS, 1);
    const sinksBefore = sinkWeights(t).filter((w) => w > 0).length;
    const n = t.cells.length;
    for (let i = 0; i < n; i++) expect(m.divide(i)).toBe(true);
    expect(t.cells.length).toBe(2 * n);
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    // Sink walls stay sink walls when they are split.
    expect(sinkWeights(t).filter((w) => w > 0).length).toBeGreaterThanOrEqual(sinksBefore);
  });
});

describe("VirtualLeaf growth", () => {
  it("grows the 32-cell leaf for one simulated hour without breaking the tissue", () => {
    const parsed = load();
    const t = parsed.tissue;
    const mech = { ...MECH_DEFAULTS, ...mechParamsFromVleaf(parsed.params) };
    const sim = new Simulation(t, { ...defaultParams(), ...paramsFromVleaf(parsed.params) },
      { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true });
    const m = new VleafMechanics(t, mech, 7);
    const area0 = sum(t.cells.map((c) => cellArea(t, c)));
    let sweeps = 0;
    while (t.time < 3600 && sweeps < 5000) {
      const dh = m.sweep();
      sweeps++;
      let changed = m.insertNodes() > 0;
      if (-dh < mech.energy_threshold) {
        if (m.houseKeeping() > 0) changed = true;
        if (changed) sim.rebuild();
        sim.advance(mech.rd_dt);
      } else if (changed) sim.rebuild();
    }
    expect(t.time).toBeGreaterThanOrEqual(3600);
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    const area1 = sum(t.cells.map((c) => cellArea(t, c)));
    // VirtualLeaf's own run reaches 64 cells and 2.6x the area by 2 h 30; at 1 h expect roughly 40 to 50 cells.
    expect(area1).toBeGreaterThan(1.3 * area0);
    expect(area1).toBeLessThan(2.2 * area0);
    expect(t.cells.length).toBeGreaterThan(36);
    expect(t.cells.length).toBeLessThan(56);
    // The tracked areas match the real polygons.
    t.cells.forEach((c, i) => expect(m.area[i]).toBeCloseTo(cellArea(t, c), 6));
    for (const v of [...t.A, ...t.pd, ...t.pin1]) expect(Number.isFinite(v)).toBe(true);
  }, 60000);
});

describe("Growing half-disc leaf", () => {
  it("starts consistent, grows, and keeps a straight base and a half-disc outline", async () => {
    const { makeHalfDisc, HALF_DISC_GROWTH } = await import("../src/tissues/halfdisc");
    const t = makeHalfDisc();
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    expect(sinkWeights(t).filter((w) => w > 0).length).toBeGreaterThan(0);
    expect(t.cells.some((c) => c.type === 1)).toBe(true);
    const sim = new Simulation(t, defaultParams(), { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true });
    const m = new VleafMechanics(t, { ...MECH_DEFAULTS, ...HALF_DISC_GROWTH }, 1);
    const n0 = t.cells.length;
    let sweeps = 0;
    while (t.time < 3600 && sweeps < 5000) {
      const dh = m.sweep();
      sweeps++;
      let changed = m.insertNodes() > 0;
      if (-dh < MECH_DEFAULTS.energy_threshold) {
        if (m.houseKeeping() > 0) changed = true;
        if (changed) sim.rebuild();
        sim.advance(MECH_DEFAULTS.rd_dt);
      } else if (changed) sim.rebuild();
    }
    expect(t.time).toBeGreaterThanOrEqual(3600);
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    // Even growth: about a third more area after one hour (cells first divide at about 2 h 40 min).
    expect(m.area.reduce((s, a) => s + a, 0)).toBeGreaterThan(1.15 * n0 * 293.893);
    const maxY = Math.max(...t.nodeY), minY = Math.min(...t.nodeY);
    const width = Math.max(...t.nodeX) - Math.min(...t.nodeX);
    expect(maxY).toBe(t.pinY);                       // nothing below the base line
    const ratio = (maxY - minY) / width;             // a half-disc is 0.5
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(0.6);
    // Every edge node off the base lies on the half-circle (new nodes may sit a chord's sag inside it).
    for (const w of t.walls) {
      if (w.c2 !== -1) continue;
      for (const n of w.nodes) {
        if (t.nodeY[n] === t.pinY) continue;
        const d = Math.hypot(t.nodeX[n] - t.arcCentreX!, t.nodeY[n] - t.pinY!);
        expect(Math.abs(d - m.arcRadius)).toBeLessThan(0.5);
      }
    }
  }, 60000);
});

describe("Growing corn-style leaf", () => {
  it("lengthens from the base, keeps its width, and leaves the tip cells alone", async () => {
    const { makeGrassLeaf, GRASS_GROWTH } = await import("../src/tissues/grass");
    const t = makeGrassLeaf();
    expect(checkTissue(t)).toEqual([]);
    expect(checkTopology(t)).toEqual([]);
    expect(sinkWeights(t).filter((w) => w > 0).length).toBeGreaterThan(0);
    const mechParams = { ...MECH_DEFAULTS, ...GRASS_GROWTH, growth_scale: 4 };
    const sim = new Simulation(t, defaultParams(), { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true });
    const m = new VleafMechanics(t, mechParams, 1);
    const span = () => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let n = 0; n < t.nodeX.length; n++) {
        x0 = Math.min(x0, t.nodeX[n]); x1 = Math.max(x1, t.nodeX[n]);
        y0 = Math.min(y0, t.nodeY[n]); y1 = Math.max(y1, t.nodeY[n]);
      }
      return { w: x1 - x0, h: y1 - y0 };
    };
    const before = span(), n0 = t.cells.length;
    let sweeps = 0;
    while (t.time < 3600 && sweeps < 5000) {
      const dh = m.sweep();
      sweeps++;
      let changed = m.insertNodes() > 0;
      if (-dh < MECH_DEFAULTS.energy_threshold) {
        if (m.houseKeeping() > 0) changed = true;
        if (changed) sim.rebuild();
        sim.advance(MECH_DEFAULTS.rd_dt);
      } else if (changed) sim.rebuild();
    }
    expect(t.time).toBeGreaterThanOrEqual(3600);
    const after = span();
    expect(t.cells.length).toBeGreaterThan(n0);
    expect(after.h).toBeGreaterThan(1.15 * before.h);
    expect(after.w).toBeLessThan(before.w + 2);
    // Cells stop enlarging at the mature size, and nothing beyond the division zone is still small enough to be dividing tissue only.
    const cap = GRASS_GROWTH.grass_max_area * t.baseArea + 4 * GRASS_GROWTH.grass_growth;
    for (const c of t.cells) expect(c.targetArea).toBeLessThanOrEqual(cap);
    // The cells furthest from the base are larger on average than those at the base.
    const mean = (cells: typeof t.cells) => cells.reduce((s, c) => s + cellArea(t, c), 0) / cells.length;
    const fromBase = (c: (typeof t.cells)[number]) => Math.abs(cellCentroid(t, c)[1] - t.pinY!);
    const near = t.cells.filter((c) => fromBase(c) < GRASS_GROWTH.grass_division_zone);
    const far = t.cells.filter((c) => fromBase(c) > GRASS_GROWTH.grass_division_zone + GRASS_GROWTH.grass_elongation_zone);
    expect(far.length).toBeGreaterThan(0);
    expect(mean(far)).toBeGreaterThan(mean(near));
    expect(checkTopology(t)).toEqual([]);
    for (let n = 0; n < t.nodeX.length; n++) expect(Number.isFinite(t.nodeX[n] + t.nodeY[n])).toBe(true);
  }, 60000);
});
