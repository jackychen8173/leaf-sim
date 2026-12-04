// A small half-disc leaf that can grow with VirtualLeaf mechanics.
//
// The flat edge is the leaf base (at the bottom on screen); the arc is the growing margin.
// Base nodes are pinned to the base line (tissue.pinY), so the leaf keeps a straight base
// and stays a half-disc as it enlarges.
//
// Zones follow the pattern of VirtualLeaf's PATPD_size3_0h.xml: zone 1 at the tip switches on
// at once (Z = 0), zones 2 to 4 further round the margin switch on later (Z = -1, -2, -3),
// and the middle of the base is the sink (Z = -10).

import { OUTSIDE, boundaryFlags, cellArea, cellCentroid, type Tissue } from "../core/tissue";
import { makeCustomLeaf, outlineFrame } from "./custom";

/** VirtualLeaf's node target spacing and base cell area in the PATPD leaf files. */
const TARGET_LENGTH = 3.09017;
const BASE_AREA = 293.893;
/** Wall segments longer than this are split so the mechanics have nodes to move. */
const MAX_SEGMENT = 6;

export interface HalfDiscOptions {
  /** Cells at the start (20 to 200). */
  cellCount: number;
  seed: number;
}

/**
 * Growth settings for this leaf. Every cell enlarges at the same rate, and the leaf edge is held on a
 * half-circle sized to the cells' total target area (tissue.arcCentreX), so the leaf stays a semicircle.
 * (VirtualLeaf's PATPD rule grows only the margin cells, which buckles the edge into lobes on this shape.)
 */
export const HALF_DISC_GROWTH = { uniform_growth: 0.3, keep_edge_out: 1 };

export const HALF_DISC_DEFAULTS: HalfDiscOptions = { cellCount: 40, seed: 3 };

export function makeHalfDisc(options: Partial<HalfDiscOptions> = {}): Tissue {
  const o = { ...HALF_DISC_DEFAULTS, ...options };
  const R = 100;
  const outline: Array<[number, number]> = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI * i / steps;
    outline.push([R * Math.cos(a), -R * Math.sin(a)]);   // y down on screen: the arc is above the base
  }
  const t = makeCustomLeaf({ outline, cellCount: o.cellCount, seed: o.seed, marks: [] });
  const frame = outlineFrame(outline, o.cellCount);
  const baseY = (0 - frame.oy) * frame.k;
  const radius = R * frame.k;
  const centreX = (0 - frame.ox) * frame.k;
  const spacing = Math.sqrt(BASE_AREA);

  // Put the base nodes exactly on the base line.
  const outer = new Uint8Array(t.nodeX.length);
  for (const w of t.walls) if (w.c2 === OUTSIDE) for (const n of w.nodes) outer[n] = 1;
  for (let n = 0; n < t.nodeX.length; n++) {
    if (outer[n] && Math.abs(t.nodeY[n] - baseY) < 0.3 * spacing) t.nodeY[n] = baseY;
  }
  t.pinY = baseY;
  t.arcCentreX = centreX;

  subdivide(t, MAX_SEGMENT);

  // Zones round the margin, by angle from the tip; the middle of the base is the sink.
  const margin = boundaryFlags(t);
  t.cells.forEach((cell, i) => {
    cell.type = 0; cell.sinkWeight = 0; cell.sourceWalls = 0;
    cell.targetArea = cellArea(t, cell);
    t.A[i] = 0; t.P[i] = 0; t.Z[i] = 0;
    if (!margin[i]) return;
    const onBase = cell.nodes.some((n) => t.nodeY[n] === baseY);
    const [cx, cy] = cellCentroid(t, cell);
    const dx = cx - centreX, dy = baseY - cy;            // dy > 0 toward the tip
    const fromTip = Math.abs(Math.atan2(dx, dy)) * 180 / Math.PI;   // 0 at the tip, 90 at the base corners
    const onArc = Math.hypot(dx, dy) > radius - 1.2 * spacing;
    if (onBase && !onArc && Math.abs(dx) < 0.4 * radius) { cell.sinkWeight = 1; t.Z[i] = -10; }
    else if (onBase && !onArc) { cell.type = 4; t.Z[i] = -3; }
    else if (fromTip < 20) { cell.type = 1; t.Z[i] = 0; }
    else if (fromTip < 45) { cell.type = 2; t.Z[i] = -1; }
    else if (fromTip < 70) { cell.type = 3; t.Z[i] = -2; }
    else { cell.type = 4; t.Z[i] = -3; }
  });

  t.baseArea = BASE_AREA;
  t.nodeTargetLength = TARGET_LENGTH;
  t.time = 0;
  return t;
}

/** Split every wall segment longer than maxLength into equal pieces, in the wall and in both cells' outlines. */
export function subdivide(t: Tissue, maxLength: number): void {
  for (const w of t.walls) {
    const path: number[] = [w.nodes[0]];
    for (let k = 0; k + 1 < w.nodes.length; k++) {
      const a = w.nodes[k], b = w.nodes[k + 1];
      const len = Math.hypot(t.nodeX[b] - t.nodeX[a], t.nodeY[b] - t.nodeY[a]);
      const pieces = Math.ceil(len / maxLength);
      const added: number[] = [];
      for (let j = 1; j < pieces; j++) {
        const f = j / pieces;
        added.push(t.nodeX.length);
        t.nodeX.push(t.nodeX[a] + f * (t.nodeX[b] - t.nodeX[a]));
        t.nodeY.push(t.nodeY[a] + f * (t.nodeY[b] - t.nodeY[a]));
      }
      if (added.length > 0) {
        for (const c of [w.c1, w.c2]) {
          if (c === OUTSIDE) continue;
          const ring = t.cells[c].nodes, n = ring.length;
          for (let i = 0; i < n; i++) {
            const u = ring[i], v = ring[(i + 1) % n];
            if (u === a && v === b) { ring.splice(i + 1, 0, ...added); break; }
            if (u === b && v === a) { ring.splice(i + 1, 0, ...added.slice().reverse()); break; }
          }
        }
      }
      path.push(...added, b);
    }
    w.nodes = path;
  }
}
