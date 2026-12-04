// Shared types between the leaf drawing and the control panels.

import type { Engine } from "../app/engine";

/** What the leaf drawing shows, and the values that map to full colour. */
export interface ViewOptions {
  /** Shade cells green by auxin. */
  showAuxin: boolean;
  /** Draw PIN on each face of each wall, in red. */
  showPin: boolean;
  /** Draw plasmodesmata on each wall, in blue. */
  showPd: boolean;
  /** Draw one arrow per cell for its net auxin outflow. */
  showArrows: boolean;
  /** Mark source-zone cells and sink cells on the margin. */
  showZones: boolean;
  /** On a growing leaf: draw the leaf's outline at t = 0 as a dashed line, with how many times wider it is now. */
  showStart: boolean;
  /** Auxin level drawn as full green. */
  auxinMax: number;
  /** Wall PIN level drawn as full red. */
  pinMax: number;
  /** Plasmodesmata level drawn as full blue. */
  pdMax: number;
}

export const DEFAULT_VIEW: ViewOptions = {
  showAuxin: true, showPin: true, showPd: true, showArrows: false, showZones: true, showStart: false,
  auxinMax: 6, pinMax: 10, pdMax: 4,
};

/** A cell or wall the user clicked, by index into Geometry.cells / Geometry.walls. */
export type Picked = { kind: "cell"; index: number } | { kind: "wall"; index: number } | null;

export interface LeafCanvasProps {
  engine: Engine;
  view: ViewOptions;
  picked: Picked;
  onPick(picked: Picked): void;
}
