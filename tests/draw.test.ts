import { describe, expect, it } from "vitest";
import { distanceToPath, fitTransform, percentile, pointInPolygon, toScreen, toWorld } from "../src/ui/draw";

const bounds = { minX: -2, minY: 1, maxX: 8, maxY: 5 }; // 10 wide, 4 tall

describe("fitTransform", () => {
  it("round-trips world and screen points", () => {
    for (const yUp of [true, false]) {
      const t = fitTransform(bounds, 800, 500, yUp, 0.06);
      for (const [x, y] of [[0, 2], [-2, 1], [8, 5], [3.3, 4.1]]) {
        const s = toScreen(t, x, y);
        const w = toWorld(t, s.x, s.y);
        expect(w.x).toBeCloseTo(x, 9);
        expect(w.y).toBeCloseTo(y, 9);
      }
    }
  });

  it("flips y only when yUp is true", () => {
    const up = fitTransform(bounds, 800, 500, true, 0.06);
    const down = fitTransform(bounds, 800, 500, false, 0.06);
    expect(up.flipY).toBe(true);
    expect(down.flipY).toBe(false);
    // Larger world y is higher on screen (smaller sy) when y is up, lower when y grows downward.
    expect(toScreen(up, 3, 5).y).toBeLessThan(toScreen(up, 3, 1).y);
    expect(toScreen(down, 3, 5).y).toBeGreaterThan(toScreen(down, 3, 1).y);
    // x is the same either way.
    expect(toScreen(up, 3, 2).x).toBeCloseTo(toScreen(down, 3, 2).x, 9);
  });

  it("puts the bounds inside the padded box, centred, touching the limiting side", () => {
    const w = 800, h = 500, pad = 0.06;
    for (const yUp of [true, false]) {
      const t = fitTransform(bounds, w, h, yUp, pad);
      const a = toScreen(t, bounds.minX, bounds.minY);
      const b = toScreen(t, bounds.maxX, bounds.maxY);
      const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
      const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
      const eps = 1e-9;
      expect(left).toBeGreaterThanOrEqual(w * pad - eps);
      expect(right).toBeLessThanOrEqual(w * (1 - pad) + eps);
      expect(top).toBeGreaterThanOrEqual(h * pad - eps);
      expect(bottom).toBeLessThanOrEqual(h * (1 - pad) + eps);
      // Wide bounds in a wide canvas: width is the limit (10 units in 704 px).
      expect(t.scale).toBeCloseTo((w * 0.88) / 10, 9);
      expect(left).toBeCloseTo(w * pad, 6);
      expect((left + right) / 2).toBeCloseTo(w / 2, 6);
      expect((top + bottom) / 2).toBeCloseTo(h / 2, 6);
    }
  });

  it("is limited by height for tall bounds", () => {
    const t = fitTransform({ minX: 0, minY: 0, maxX: 1, maxY: 10 }, 800, 500, true, 0.06);
    expect(t.scale).toBeCloseTo((500 * 0.88) / 10, 9);
  });

  it("copes with a single point", () => {
    const t = fitTransform({ minX: 2, minY: 2, maxX: 2, maxY: 2 }, 100, 100, false, 0.06);
    expect(Number.isFinite(t.scale)).toBe(true);
    expect(toScreen(t, 2, 2).x).toBeCloseTo(50, 9);
  });
});

describe("pointInPolygon", () => {
  const xs = [0, 4, 4, 0], ys = [0, 0, 3, 3];
  it("finds points inside and outside a rectangle", () => {
    expect(pointInPolygon(2, 1.5, xs, ys)).toBe(true);
    expect(pointInPolygon(5, 1.5, xs, ys)).toBe(false);
    expect(pointInPolygon(2, -0.1, xs, ys)).toBe(false);
    expect(pointInPolygon(2, 3.1, xs, ys)).toBe(false);
  });
  it("handles a concave polygon", () => {
    // An L shape: the notch at the top right is outside.
    const lx = [0, 4, 4, 2, 2, 0], ly = [0, 0, 2, 2, 4, 4];
    expect(pointInPolygon(1, 3, lx, ly)).toBe(true);
    expect(pointInPolygon(3, 1, lx, ly)).toBe(true);
    expect(pointInPolygon(3, 3, lx, ly)).toBe(false);
  });
  it("gives false for fewer than three vertices", () => {
    expect(pointInPolygon(0, 0, [0, 1], [0, 1])).toBe(false);
    expect(pointInPolygon(0, 0, [], [])).toBe(false);
  });
});

describe("distanceToPath", () => {
  const path = [0, 0, 10, 0, 10, 10]; // along x, then up
  it("measures to the nearest segment", () => {
    expect(distanceToPath(5, 3, path)).toBeCloseTo(3, 9);
    expect(distanceToPath(13, 5, path)).toBeCloseTo(3, 9);
  });
  it("measures to an end point beyond the segment", () => {
    expect(distanceToPath(-3, -4, path)).toBeCloseTo(5, 9);
    expect(distanceToPath(10, 14, path)).toBeCloseTo(4, 9);
  });
  it("is zero on the path", () => {
    expect(distanceToPath(4, 0, path)).toBeCloseTo(0, 9);
  });
  it("handles one point and no points", () => {
    expect(distanceToPath(3, 4, [0, 0])).toBeCloseTo(5, 9);
    expect(distanceToPath(3, 4, [])).toBe(Infinity);
  });
  it("handles a zero-length segment", () => {
    expect(distanceToPath(3, 4, [0, 0, 0, 0])).toBeCloseTo(5, 9);
  });
});

describe("percentile", () => {
  it("returns the extremes and the median", () => {
    const v = [5, 1, 4, 2, 3];
    expect(percentile(v, 0)).toBe(1);
    expect(percentile(v, 1)).toBe(5);
    expect(percentile(v, 0.5)).toBe(3);
  });
  it("interpolates between values", () => {
    expect(percentile([0, 10], 0.25)).toBeCloseTo(2.5, 9);
    const v = Array.from({ length: 101 }, (_, i) => i);
    expect(percentile(v, 0.95)).toBeCloseTo(95, 9);
  });
  it("does not change its input and accepts typed arrays", () => {
    const v = new Float32Array([3, 1, 2]);
    expect(percentile(v, 1)).toBe(3);
    expect(Array.from(v)).toEqual([3, 1, 2]);
  });
  it("gives 0 for no values", () => {
    expect(percentile([], 0.95)).toBe(0);
  });
});
