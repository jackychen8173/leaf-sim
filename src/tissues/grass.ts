// A young grass (corn-style) leaf that grows from its base.
//
// The leaf is a strip with a rounded tip. The straight base (at the bottom on screen) is pinned
// (tissue.pinY) and the sides are held at a fixed width (tissue.channelX), so the leaf can only
// lengthen. Growth follows the grass pattern (see GRASS_GROWTH): cells divide in a zone at the
// base, lengthen without dividing in the zone above it, and are mature beyond that, so the tip
// is the oldest part of the leaf.
//
// The tip cells make auxin from the start (zone 1, Z = 0), the cells beside them switch on later
// (zone 2, Z = -1), and every cell on the base is a sink.

import { OUTSIDE, boundaryFlags, cellArea, cellCentroid, type Tissue } from "../core/tissue";
import { makeCustomLeaf, outlineFrame } from "./custom";
import { subdivide } from "./halfdisc";

/** VirtualLeaf's node target spacing and base cell area in the PATPD leaf files. */
const TARGET_LENGTH = 3.09017;
const BASE_AREA = 293.893;
const MAX_SEGMENT = 6;

/** Drawn outline, before scaling: half-width, height of the straight part, height of the rounded tip. */
const HALF_WIDTH = 50, BODY = 70, TIP = 55;
const CELLS = 44;

/**
 * Growth settings for this leaf. The zones are three and four cell widths long
 * (a cell is about 17 units across). keep_edge_out stops the edge folding over.
 */
export const GRASS_GROWTH = {
  grass_division_zone: 3 * Math.sqrt(BASE_AREA), grass_elongation_zone: 4 * Math.sqrt(BASE_AREA), grass_growth: 0.6, grass_max_area: 3, keep_edge_out: 1,
};

export function makeGrassLeaf(seed = 5): Tissue {
  const outline: Array<[number, number]> = [[HALF_WIDTH, 0], [HALF_WIDTH, -BODY]];
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    const a = Math.PI * i / steps;
    outline.push([HALF_WIDTH * Math.cos(a), -BODY - TIP * Math.sin(a)]);   // y down on screen: the tip is on top
  }
  outline.push([-HALF_WIDTH, -BODY], [-HALF_WIDTH, 0]);

  const t = makeCustomLeaf({ outline, cellCount: CELLS, seed, marks: [] });
  const frame = outlineFrame(outline, CELLS);
  const baseY = (0 - frame.oy) * frame.k;
  const tipY = (-BODY - TIP - frame.oy) * frame.k;
  const centreX = (0 - frame.ox) * frame.k;
  const half = HALF_WIDTH * frame.k;
  const spacing = Math.sqrt(BASE_AREA);

  // Put the base nodes exactly on the base line.
  const outer = new Uint8Array(t.nodeX.length);
  for (const w of t.walls) if (w.c2 === OUTSIDE) for (const n of w.nodes) outer[n] = 1;
  for (let n = 0; n < t.nodeX.length; n++) {
    if (outer[n] && Math.abs(t.nodeY[n] - baseY) < 0.3 * spacing) t.nodeY[n] = baseY;
  }
  t.pinY = baseY;
  t.channelX = [centreX - half - 0.5, centreX + half + 0.5];

  subdivide(t, MAX_SEGMENT);

  const margin = boundaryFlags(t);
  const length = baseY - tipY;
  t.cells.forEach((cell, i) => {
    cell.type = 0; cell.sinkWeight = 0; cell.sourceWalls = 0;
    cell.targetArea = cellArea(t, cell);
    t.A[i] = 0; t.P[i] = 0; t.Z[i] = 0;
    if (!margin[i]) return;
    const onBase = cell.nodes.some((n) => t.nodeY[n] === baseY);
    const fromTip = (cellCentroid(t, cell)[1] - tipY) / length;   // 0 at the tip, 1 at the base
    if (onBase) { cell.sinkWeight = 1; t.Z[i] = -10; }
    else if (fromTip < 0.14) { cell.type = 1; t.Z[i] = 0; }
    else if (fromTip < 0.3) { cell.type = 2; t.Z[i] = -1; }
    else { cell.type = 4; t.Z[i] = -10; }
  });

  t.baseArea = BASE_AREA;
  t.nodeTargetLength = TARGET_LENGTH;
  t.time = 0;
  return t;
}
