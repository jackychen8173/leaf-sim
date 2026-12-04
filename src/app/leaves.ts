// Builds a tissue from a LeafSpec. Used by the worker (and by tests).

import { MECH_DEFAULTS, mechParamsFromVleaf, type MechParams } from "../core/growth/vleaf";
import type { Params } from "../core/params";
import { VLEAF_SOLVER, TISSUE_SOLVER } from "../core/rk45";
import type { SimOptions } from "../core/sim";
import type { Tissue } from "../core/tissue";
import { makeCustomLeaf } from "../tissues/custom";
import { GRASS_GROWTH, makeGrassLeaf } from "../tissues/grass";
import { makeRectangle, makeSemicircle } from "../tissues/grid";
import { HALF_DISC_GROWTH, makeHalfDisc } from "../tissues/halfdisc";
import { parseVleafXml } from "../tissues/vleafXml";
import type { LeafSpec } from "./protocol";

export interface BuiltLeaf {
  tissue: Tissue;
  simOptions: SimOptions;
  /** Simulated seconds advanced per solver call (VirtualLeaf advances chemistry 10 at a time). */
  slice: number;
  /** Whether y grows upward in this tissue (see Geometry.yUp). */
  yUp: boolean;
  /** Growth settings, when the leaf grows (VirtualLeaf mechanics). */
  mech?: MechParams;
}

export function buildLeaf(spec: LeafSpec): BuiltLeaf {
  switch (spec.kind) {
    case "vleaf": {
      const parsed = parseVleafXml(spec.xml);
      const tissue = parsed.tissue;
      tissue.time = 0;
      const mech = spec.grow && tissue.nodeTargetLength > 0 && tissue.baseArea > 0
        ? { ...MECH_DEFAULTS, ...mechParamsFromVleaf(parsed.params) } : undefined;
      return { mech, tissue, simOptions: { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true }, slice: 10, yUp: false };
    }
    case "strip":
      return { tissue: makeRectangle(spec.options), simOptions: { solver: TISSUE_SOLVER, h0: 0.5 }, slice: 5, yUp: true };
    case "semicircle":
      return { tissue: makeSemicircle(spec.options), simOptions: { solver: TISSUE_SOLVER, h0: 0.5 }, slice: 5, yUp: true };
    case "custom":
      return { tissue: makeCustomLeaf(spec.options), simOptions: { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true }, slice: 10, yUp: false };
    case "halfDisc":
      return { tissue: makeHalfDisc(), mech: { ...MECH_DEFAULTS, ...HALF_DISC_GROWTH }, simOptions: { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true }, slice: 10, yUp: false };
    case "grass":
      return { tissue: makeGrassLeaf(), mech: { ...MECH_DEFAULTS, ...GRASS_GROWTH }, simOptions: { solver: VLEAF_SOLVER, h0: 0.1, resetStepEachAdvance: true }, slice: 10, yUp: false };
    case "mdxGrid":
      return { tissue: makeMdxGrid(), simOptions: { solver: TISSUE_SOLVER, h0: 0.01 }, slice: 1, yUp: true };
  }
}

/**
 * The 11 x 9 square grid of MDX demo 10 (80-Mitchison1980/ext/10-CanalFacDiffGrowth), without growth:
 * the top row makes auxin (10 per cell, 12 in the middle cell), every other cell makes 0.02,
 * and the bottom row is a sink held at 0. Use with MDX_GRID_PARAMS.
 */
export function makeMdxGrid(cols = 11, rows = 9): Tissue {
  const t = makeRectangle({ rows, cols, nSources: 0, zoneZ: [], zOff: -10, sinkBase: false });
  for (let c = 0; c < cols; c++) {
    t.cells[c].sinkWeight = 1;
    t.cells[c].type = 0;
  }
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const top = r === rows - 1;
      t.cells[r * cols + c].extraProd = top ? (c === Math.floor(cols / 2) ? 12 : 10) : 0.02;
    }
  }
  return t;
}

/** Parameter values that turn the model into MDX demo 10's facilitated-diffusion rule. */
export const MDX_GRID_PARAMS: Partial<Params> = {
  transport: 0,          // no PIN transport: facilitated diffusion only
  D: 1,                  // MDX "Auxin Transport"
  diffusion: 0.1,        // MDX "Auxin Diffusion"
  van3sat: 0.02,         // MDX "PIN Production"
  van3prod: 0.0005,      // MDX "PIN Flux Production"
  k2van3: 0.1,           // MDX "PIN Decay"
  pd_min: 0.1, pd_max: 2,
  flux_scaling: 1, sink_fixed: 1,
  aux1prod: 0, aux1decay: 0, aux1prodmeso: 0, aux_cons: 0,
  pin_prod: 0,
};
