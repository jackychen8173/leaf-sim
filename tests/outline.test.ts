import { describe, expect, it } from "vitest";
import { outlineCrossesItself, polygonArea, simplifyClosed, startShape, type Pt } from "../src/ui/outlineTools";
import { checkTissue } from "../src/core/tissue";
import { checkTopology } from "../src/core/growth/vleaf";
import { makeCustomLeaf } from "../src/tissues/custom";

describe("outline tools", () => {
  it("start shapes do not cross themselves, fit the canvas and fill cleanly", () => {
    for (const kind of ["round", "long", "heart"] as const) {
      const p = startShape(kind, 260, 260, 520);
      expect(outlineCrossesItself(p)).toBe(false);
      for (const [x, y] of p) { expect(x).toBeGreaterThan(10); expect(x).toBeLessThan(510); expect(y).toBeGreaterThan(10); expect(y).toBeLessThan(510); }
      const t = makeCustomLeaf({ outline: p, cellCount: 200, seed: 1, marks: [] });
      expect(checkTissue(t)).toEqual([]);
      expect(checkTopology(t)).toEqual([]);
    }
  });

  it("finds a figure of eight", () => {
    const eight: Pt[] = [[0, 0], [10, 10], [10, 0], [0, 10]];
    expect(outlineCrossesItself(eight)).toBe(true);
    expect(outlineCrossesItself([[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(false);
  });

  it("simplifies a dense stroke to at most 80 points and keeps its area", () => {
    const dense: Pt[] = Array.from({ length: 900 }, (_, i) => {
      const a = (2 * Math.PI * i) / 900;
      return [200 * Math.cos(a) + 5 * Math.sin(9 * a), 120 * Math.sin(a)] as Pt;
    });
    const s = simplifyClosed(dense, 80);
    expect(s.length).toBeLessThanOrEqual(80);
    expect(s.length).toBeGreaterThan(10);
    expect(Math.abs(polygonArea(s) - polygonArea(dense)) / polygonArea(dense)).toBeLessThan(0.03);
    expect(outlineCrossesItself(s)).toBe(false);
  });
});
