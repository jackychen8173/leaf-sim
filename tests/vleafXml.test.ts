import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { OUTSIDE, boundaryFlags, checkTissue, sinkWeights, sourceWeights, wallLength } from "../src/core/tissue";
import type { Tissue } from "../src/core/tissue";
import { parseVleafWallLengths, parseVleafXml } from "../src/tissues/vleafXml";

const dir = "C:\\Users\\jchen\\Downloads\\VirtualLeaf2021-main (2)\\VirtualLeaf2021-main\\data\\leaves";

function load(name: string): string {
  return fs.readFileSync(path.join(dir, name), "utf8");
}

/** Worst relative wall-length mismatch, with the wall where it happens. */
function worstLengthMismatch(xml: string) {
  const { tissue } = parseVleafXml(xml);
  const lengths = parseVleafWallLengths(xml);
  expect(lengths.length).toBe(tissue.walls.length);
  let worst = { wall: -1, rel: 0, file: 0, ours: 0 };
  tissue.walls.forEach((w, i) => {
    const ours = wallLength(tissue, w);
    const rel = Math.abs(ours - lengths[i]) / Math.max(lengths[i], 1e-12);
    if (rel > worst.rel) worst = { wall: i, rel, file: lengths[i], ours };
  });
  return worst;
}

/** [n1, n2] of every kept wall (both sides outside dropped), in index order, read straight from the text. */
function rawEnds(xml: string): [number, number][] {
  const found = [...xml.matchAll(/<wall\s[^>]*?\bindex="(\d+)"[^>]*>/g)]
    .filter((m) => /\bn1="/.test(m[0]))
    .map((m) => {
      const attr = (k: string) => Number(new RegExp(`\\b${k}="(-?\\d+)"`).exec(m[0])![1]);
      return { index: Number(m[1]), c1: attr("c1"), c2: attr("c2"), n1: attr("n1"), n2: attr("n2") };
    })
    .filter((w) => !(w.c1 < 0 && w.c2 < 0))
    .sort((a, b) => a.index - b.index);
  return found.map((w) => [w.n1, w.n2]);
}

function expectInteriorOnBothRings(tissue: Tissue): void {
  tissue.walls.forEach((w, i) => {
    if (w.c2 === OUTSIDE) return;
    const r1 = new Set(tissue.cells[w.c1].nodes);
    const r2 = new Set(tissue.cells[w.c2].nodes);
    for (const n of w.nodes.slice(1, -1)) {
      expect(r1.has(n) && r2.has(n), `wall ${i} interior node ${n} on both cells`).toBe(true);
    }
  });
}

describe.skipIf(!fs.existsSync(dir))("VirtualLeaf XML reader", () => {
  describe("PATPD_size3_0h.xml", () => {
    const xml = fs.existsSync(dir) ? load("PATPD_size3_0h.xml") : "";
    const parsed = fs.existsSync(dir) ? parseVleafXml(xml) : (undefined as never);

    it("has the expected sizes and passes checkTissue", () => {
      const { tissue } = parsed;
      expect(tissue.cells.length).toBe(32);
      expect(tissue.nodeX.length).toBe(147);
      expect(tissue.walls.length).toBe(93);
      expect(checkTissue(tissue)).toEqual([]);
    });

    it("reads scalars and parameters", () => {
      const { tissue, params, simtime } = parsed;
      expect(simtime).toBe(0);
      expect(tissue.time).toBe(0);
      expect(tissue.baseArea).toBeCloseTo(293.893, 3);
      expect(tissue.nodeTargetLength).toBeCloseTo(3.09017, 5);
      expect(params.transport).toBe(1);
      expect((params.D as number[])[0]).toBe(0.8);
      expect(params.van3sat).toBe(0.03);
      expect(params.auxin_dependent_growth).toBe("true");
      expect(params.arrowcolor).toBe("white");
    });

    it("reads cells", () => {
      const { tissue } = parsed;
      const weights = sinkWeights(tissue);
      const sinks = tissue.cells.map((_c, i) => (weights[i] > 0 ? i : -1)).filter((i) => i >= 0);
      expect(sinks).toEqual([6, 9]);
      const type1 = tissue.cells.map((c, i) => (c.type === 1 ? i : -1)).filter((i) => i >= 0);
      expect(type1).toEqual([1, 11, 13, 26, 31]);
      expect(tissue.Z[4]).toBe(-1);
      expect(tissue.A[0]).toBeCloseTo(1e-6, 12);
      expect(tissue.cells[0].targetArea).toBeCloseTo(326.157, 3);
    });

    it("flags 17 boundary cells", () => {
      const flags = boundaryFlags(parsed.tissue);
      expect(Array.from(flags).reduce((a, b) => a + b, 0)).toBe(17);
    });

    it("has c1 always a real cell", () => {
      for (const w of parsed.tissue.walls) {
        expect(w.c1).toBeGreaterThanOrEqual(0);
        expect(w.c2 === OUTSIDE || w.c2 >= 0).toBe(true);
      }
    });

    it("wall lengths match the file within 1%", () => {
      const worst = worstLengthMismatch(xml);
      expect(worst.rel, `worst: ${JSON.stringify(worst)}`).toBeLessThan(0.01);
    });

    it("wall paths start and end at n1/n2 and interior nodes lie on both cells", () => {
      const { tissue } = parsed;
      const raw = rawEnds(xml);
      expect(raw.length).toBe(93);
      tissue.walls.forEach((w, i) => {
        expect(w.nodes[0]).toBe(raw[i][0]);
        expect(w.nodes[w.nodes.length - 1]).toBe(raw[i][1]);
      });
      expectInteriorOnBothRings(tissue);
    });
  });

  // The 10h file is a mid-simulation snapshot. Its per-wall length attributes are VirtualLeaf's cached
  // values from before the last node moves: up to 3% off the node geometry (worst: wall 373, file 6.71659
  // vs 6.5176 from the nodes; wall 373 is the direct two-node path 682-551, so the path is right).
  // Its wall paths are still checked strictly below, so that file gets 5% on length, the others 1%.
  for (const [name, tol] of [
    ["PATPD_size3_10h-Z1.xml", 0.05],
    ["PATPD-squaregrid-20x20-Z1AP0_5.xml", 0.01],
    [path.join("Monocots", "size1_v3_PATPD.xml"), 0.01],
  ] as const) {
    describe(name, () => {
      const xml = fs.existsSync(dir) ? load(name) : "";
      it("parses and checks out", () => {
        const { tissue } = parseVleafXml(xml);
        expect(tissue.cells.length).toBeGreaterThan(0);
        expect(checkTissue(tissue)).toEqual([]);
      });
      it(`wall lengths match the file within ${tol * 100}%`, () => {
        const worst = worstLengthMismatch(xml);
        expect(worst.rel, `worst: ${JSON.stringify(worst)}`).toBeLessThan(tol);
      });
      it("wall paths run n1..n2 with interior nodes on both cells", () => {
        const { tissue } = parseVleafXml(xml);
        const raw = rawEnds(xml);
        expect(raw.length).toBe(tissue.walls.length);
        tissue.walls.forEach((w, i) => {
          expect([w.nodes[0], w.nodes[w.nodes.length - 1]], `wall ${i} ends`).toEqual(raw[i]);
        });
        expectInteriorOnBothRings(tissue);
      });
    });
  }

  it("handles single-child cases and 1e-06 numbers", () => {
    const xml = `<leaf simtime="2.5"><parameter><par name="a" val="1e-06"/><par name="b" val="true"/>
      <par name="D"><valarray><val v="0.5"/></valarray></par></parameter>
      <nodes n="3" target_length="2"><node x="0" y="0" boundary="true"/><node x="1" y="0" boundary="true"/><node x="0" y="1" boundary="true"/></nodes>
      <cells base_area="1" n="1" nchem="3"><cell index="0" cell_type="0" target_area="1">
        <node n="0"/><node n="1"/><node n="2"/><wall w="0"/><chem n="3"><val v="1e-06"/><val v="2"/><val v="3"/></chem></cell></cells>
      <walls n="2">
        <wall index="0" c1="0" c2="-1" n1="0" n2="0" length="3.41421" wall_type="aux_source"><transporters1><val v="1"/><val v="2"/></transporters1><transporters2><val v="0"/><val v="3"/></transporters2></wall>
        <wall index="1" c1="-1" c2="-1" n1="0" n2="1" length="1" wall_type="normal"><transporters1><val v="0"/></transporters1><transporters2><val v="0"/></transporters2></wall>
      </walls></leaf>`;
    const { tissue, params, simtime } = parseVleafXml(xml);
    expect(simtime).toBe(2.5);
    expect(params.a).toBe(1e-6);
    expect(params.b).toBe("true");
    expect(params.D).toEqual([0.5]);
    expect(tissue.A[0]).toBe(1e-6);
    expect(tissue.walls.length).toBe(1);
    expect(tissue.walls[0].nodes).toEqual([0, 1, 2, 0]);
    expect(sourceWeights(tissue)[0]).toBe(1);
    expect(tissue.pd[0]).toBe(1);
    expect(tissue.pin1[0]).toBe(2);
    expect(tissue.pin2[0]).toBe(3);
    expect(checkTissue(tissue)).toEqual([]);
  });
});
