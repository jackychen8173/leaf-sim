// Helpers for the shape editor: start shapes, simplifying a hand-drawn stroke, and checking an outline.

export type Pt = [number, number];

export function polygonArea(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    s += ax * by - bx * ay;
  }
  return Math.abs(s / 2);
}

export type StartShape = "round" | "long" | "heart";

/** A start shape centred on (cx, cy), sized to sit comfortably in a square canvas of the given size. */
export function startShape(kind: StartShape, cx: number, cy: number, size: number): Pt[] {
  const pts: Pt[] = [];
  if (kind === "round") {
    const r = size * 0.3;
    for (let i = 0; i < 48; i++) {
      const a = (2 * Math.PI * i) / 48;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  } else if (kind === "long") {
    const rx = size * 0.4, ry = size * 0.17;
    for (let i = 0; i < 56; i++) {
      const a = (2 * Math.PI * i) / 56;
      pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
  } else {
    // Heart curve; y is flipped because the screen's y runs downward. The curve spans x -16..16, y -17..12.
    const sc = (size * 0.62) / 33;
    for (let i = 0; i < 64; i++) {
      const a = (2 * Math.PI * i) / 64;
      const hx = 16 * Math.sin(a) ** 3;
      const hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
      pts.push([cx + hx * sc, cy - (hy - 2.5) * sc]);
    }
  }
  return pts;
}

function distToChord(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const f = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + f * dx), p[1] - (a[1] + f * dy));
}

/** Ramer-Douglas-Peucker on an open polyline. Keeps both end points. */
function rdp(p: Pt[], tol: number): Pt[] {
  if (p.length < 3) return p.slice();
  const keep = new Uint8Array(p.length);
  keep[0] = 1; keep[p.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, p.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    let worst = -1, at = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = distToChord(p[i], p[lo], p[hi]);
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tol && at >= 0) {
      keep[at] = 1;
      stack.push([lo, at], [at, hi]);
    }
  }
  return p.filter((_pt, i) => keep[i] === 1);
}

/** Reduce a closed loop of points to at most maxPoints, keeping its shape. */
export function simplifyClosed(points: Pt[], maxPoints = 80): Pt[] {
  // Drop repeated points first (including a last point that repeats the first).
  let p = points.filter((pt, i) => i === 0 || pt[0] !== points[i - 1][0] || pt[1] !== points[i - 1][1]);
  while (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p = p.slice(0, -1);
  if (p.length <= 3) return p;
  // Split the loop at the point farthest from the first so each half is an open polyline.
  let far = 0, farD = -1;
  p.forEach((pt, i) => {
    const d = Math.hypot(pt[0] - p[0][0], pt[1] - p[0][1]);
    if (d > farD) { farD = d; far = i; }
  });
  const half1 = p.slice(0, far + 1);
  const half2 = [...p.slice(far), p[0]];
  let tol = 1.5;
  for (let guard = 0; guard < 40; guard++) {
    const a = rdp(half1, tol), b = rdp(half2, tol);
    const out = [...a, ...b.slice(1, -1)];
    if (out.length <= maxPoints) return out;
    tol *= 1.3;
  }
  // Last resort: take evenly spaced points.
  return Array.from({ length: maxPoints }, (_, i) => p[Math.floor((i * p.length) / maxPoints)]);
}

function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** true when two edges of the closed outline that do not share a corner cross each other. */
export function outlineCrossesItself(p: Pt[]): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // these two edges share a corner
      const c = p[j], d = p[(j + 1) % n];
      const d1 = cross(c[0], c[1], d[0], d[1], a[0], a[1]);
      const d2 = cross(c[0], c[1], d[0], d[1], b[0], b[1]);
      const d3 = cross(a[0], a[1], b[0], b[1], c[0], c[1]);
      const d4 = cross(a[0], a[1], b[0], b[1], d[0], d[1]);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    }
  }
  return false;
}
