// Messages between the page and the simulation worker, and the data the page draws from.

import type { Params } from "../core/params";
import type { CustomLeafOptions } from "../tissues/custom";
import type { GridOptions } from "../tissues/grid";

/** Which leaf to build. File-based leaves are fetched on the page and sent as text. */
export type LeafSpec =
  /** grow = run VirtualLeaf mechanics (the leaf enlarges and its cells divide) with the growth values saved in the file. */
  | { kind: "vleaf"; name: string; xml: string; grow?: boolean }
  | { kind: "strip"; options?: Partial<GridOptions> }
  | { kind: "semicircle"; options?: Partial<GridOptions> }
  | { kind: "mdxGrid" }
  /** A small half-disc leaf that grows and divides (VirtualLeaf mechanics, straight base). */
  | { kind: "halfDisc" }
  /** A young grass (corn-style) leaf that grows from its base: division zone, elongation zone, mature tip. */
  | { kind: "grass" }
  /** A leaf of the user's own outline, filled with cells (see tissues/custom.ts). */
  | { kind: "custom"; options: CustomLeafOptions };

/** Shape of the tissue. Sent when a leaf is loaded and again whenever cells or walls change. */
export interface Geometry {
  /** Goes up by one each time the geometry changes. Frames carry the version they belong to. */
  version: number;
  /** true for a newly loaded leaf, false for the same leaf after growth or division. */
  fresh: boolean;
  nodeX: Float32Array;
  nodeY: Float32Array;
  cells: GeometryCell[];
  walls: GeometryWall[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** true = y grows upward (generated tissues: leaf base at y = 0). false = y grows downward, as on screen (VirtualLeaf files). */
  yUp: boolean;
  /** true when this leaf enlarges and divides as it runs. The drawing then keeps a fixed scale so growth is visible. */
  grows: boolean;
}

export interface GeometryCell {
  /** Node indices around the cell. */
  nodes: number[];
  /** Zone number from the leaf file (0 = ordinary). */
  type: number;
  /** On the leaf margin (has a wall facing the outside). */
  margin: boolean;
  /** Sink cell at the leaf base. */
  sink: boolean;
  cx: number;
  cy: number;
}

export interface GeometryWall {
  c1: number;
  /** -1 = the outside. */
  c2: number;
  /** Node path of the wall. */
  nodes: number[];
  mx: number;
  my: number;
}

/** One snapshot of the chemistry. Arrays are indexed like Geometry.cells / Geometry.walls. */
export interface Frame {
  geometryVersion: number;
  /** Simulated time in seconds (the paper's computational time). */
  time: number;
  /** Solver steps taken since the leaf was loaded. */
  steps: number;
  A: Float32Array;
  P: Float32Array;
  Z: Float32Array;
  /** PIN on the c1 face and the c2 face of each wall. */
  pin1: Float32Array;
  pin2: Float32Array;
  pd: Float32Array;
  /** Net auxin flux through each wall, positive from c1 to c2. 0 for walls facing the outside. */
  flux: Float32Array;
}

/**
 * How the growing semicircle leaf grows (ignored by other leaves):
 * "round"  = every cell enlarges evenly and the edge is held on a half-circle;
 * "free"   = every cell enlarges evenly, the edge takes its own shape;
 * "margin" = VirtualLeaf's rule (only margin cells enlarge), edge free.
 */
export type GrowthShape = "round" | "free" | "margin";

/** The growing corn-style leaf's zones (ignored by other leaves). Lengths are in cell widths. */
export interface GrassZones {
  /** Length of the zone at the base where cells enlarge and divide. */
  division: number;
  /** Length of the zone above it where cells enlarge without dividing. */
  elongation: number;
  /** Size at which a cell stops enlarging, as a multiple of the starting cell size. */
  matureSize: number;
}

export const GRASS_ZONES_DEFAULT: GrassZones = { division: 3, elongation: 4, matureSize: 3 };

/** One cell width in the leaf's own length units (the square root of VirtualLeaf's base cell area). */
export const CELL_WIDTH = Math.sqrt(293.893);

export type ToWorker =
  | { type: "load"; leaf: LeafSpec; params: Params }
  | { type: "setParams"; params: Params }
  /** Growing leaves: multiply the growth rates by this (1 = as in the model). Kept across loads. */
  | { type: "setGrowth"; scale: number; shape: GrowthShape; grass: GrassZones }
  | { type: "play" }
  | { type: "pause" }
  /** Advance by this many simulated seconds, then pause. */
  | { type: "step"; seconds: number }
  /** Simulated seconds per real second while playing. Infinity = as fast as possible. */
  | { type: "setSpeed"; secondsPerSecond: number };

export type FromWorker =
  | { type: "geometry"; geometry: Geometry }
  | { type: "frame"; frame: Frame }
  | { type: "status"; running: boolean; /** simulated seconds per real second actually achieved */ rate: number }
  | { type: "error"; message: string };
