// Model parameters. Names are VirtualLeaf's (PATPD.cpp / the leaf .xml files), so values can be
// copied between this simulator, VirtualLeaf and tissue-simulator's params.toml without renaming.
// Defaults are the values in Dr. Holloway's leaf files (PATPD_size3_0h.xml).

export interface Params {
  // --- transport
  D: number;
  transport: number;
  c: number;
  ka: number;
  // --- sink cells
  leaf_tip_source: number;
  sam_auxin_breakdown: number;
  pin_breakdown_internal: number;
  // --- plasmodesmata
  van3prod: number;
  van3autokat: number;
  van3sat: number;
  sam_auxin: number;
  k2van3: number;
  k2_ceiling: number;
  // --- auxin
  aux1prod: number;
  aux1prodmeso: number;
  aux1decay: number;
  aux_cons: number;
  f: number;
  // --- PIN
  pin_prod: number;
  pin_breakdown: number;
  k1: number;
  r: number;
  kr: number;
  km: number;
  kap: number;
  e: number;
  d: number;
  k2: number;
  k3: number;
  // --- options
  /** 1 = whole-number |phi| in the PD equation (what C's integer abs() would do). 0 = real |phi|. */
  abs_mode: number;
  // --- switches for matching the MDX Mitchison demos (all off by default)
  /** 1 = flux across a wall is multiplied by wall length / cell area (MDX). 0 = no geometry factor (VirtualLeaf). */
  flux_scaling: number;
  /** 1 = sink cells are held at their starting auxin (MDX "fixed concentration"). 0 = VirtualLeaf's decay sink. */
  sink_fixed: number;
  /** PD is clamped to [pd_min, pd_max] after every solver step when pd_max > 0 (MDX "PIN Min / Max"). */
  pd_min: number;
  pd_max: number;
  /** Plain cell-to-cell diffusion that does not depend on PD (MDX "Auxin Diffusion"). */
  diffusion: number;
}

export type ParamKey = keyof Params;

export type ParamGroup = "auxin" | "pin_transport" | "pin_allocation" | "pd" | "sink" | "options" | "mdx";

export interface ParamDef {
  key: ParamKey;
  def: number;
  /** Symbol used in Holloway et al. 2025, where there is one. */
  symbol?: string;
  /** Plain-language label for the dashboard. */
  label: string;
  /** One-sentence explanation. */
  help: string;
  group: ParamGroup;
  min: number;
  max: number;
  /** true = shown on the main panel; false = only under "all parameters". */
  main: boolean;
  /** Slider moves in equal ratios (for rate constants spanning decades). */
  log?: boolean;
}

export const PARAM_DEFS: ParamDef[] = [
  // auxin
  { key: "aux1prod", def: 30, symbol: "auxpr", label: "Auxin production", help: "How fast margin source cells make auxin, per unit of precursor.", group: "auxin", min: 0, max: 120, main: true },
  { key: "aux1decay", def: 0.5, symbol: "auxdec", label: "Auxin breakdown", help: "How fast auxin is broken down in every cell.", group: "auxin", min: 0.005, max: 5, main: true, log: true },
  { key: "aux_cons", def: 1e-4, label: "Precursor rise", help: "How fast the precursor (and the zone clock) rises in margin cells.", group: "auxin", min: 0, max: 1e-3, main: false },
  { key: "aux1prodmeso", def: 0, label: "Interior auxin production", help: "Auxin made in cells that are not on the margin.", group: "auxin", min: 0, max: 5, main: false },
  { key: "f", def: 0, label: "Precursor threshold", help: "A margin cell makes auxin only while its precursor is above this.", group: "auxin", min: -5, max: 5, main: false },
  // PIN transport
  { key: "transport", def: 1, symbol: "T", label: "PIN transport strength", help: "How strongly PIN pumps auxin out of a cell. Lower it to mimic NPA; 0 = no PIN transport.", group: "pin_transport", min: 0, max: 12, main: true },
  { key: "c", def: 1.2, symbol: "1/C", label: "Margin PIN handicap", help: "PIN transport is divided by this on walls between a margin cell and an interior cell.", group: "pin_transport", min: 0.5, max: 3, main: false },
  { key: "ka", def: 1, label: "Pump saturation", help: "Auxin level at which the PIN pump is half saturated.", group: "pin_transport", min: 0.01, max: 100, main: false, log: true },
  // PIN allocation
  { key: "pin_prod", def: 0.005, symbol: "pinpr", label: "PIN production", help: "PIN made in a cell per unit auxin.", group: "pin_allocation", min: 0, max: 0.05, main: false },
  { key: "pin_breakdown", def: 0.01, symbol: "pindec", label: "PIN breakdown", help: "How fast PIN inside the cell is broken down.", group: "pin_allocation", min: 0, max: 0.1, main: false },
  { key: "k1", def: 0.004, symbol: "kU", label: "PIN toward high auxin", help: "Rate of placing PIN on the wall facing a neighbour with more auxin (up the gradient).", group: "pin_allocation", min: 0, max: 0.04, main: true },
  { key: "d", def: 0.004, symbol: "kWl", label: "PIN along the flow", help: "Rate of placing PIN on walls that auxin is flowing out through (with the flux, linear part).", group: "pin_allocation", min: 0, max: 0.04, main: true },
  { key: "e", def: 5e-5, symbol: "kWq", label: "PIN along strong flow", help: "Extra PIN placement that rises with the square of the flow (sharpens veins).", group: "pin_allocation", min: 0, max: 5e-4, main: true },
  { key: "k2", def: 0.004, symbol: "koff", label: "PIN leaving the wall", help: "How fast PIN comes off a wall.", group: "pin_allocation", min: 0, max: 0.04, main: false },
  { key: "r", def: 100, label: "Auxin sensing maximum", help: "Upper limit of the neighbour-auxin signal for up-the-gradient placement.", group: "pin_allocation", min: 1, max: 1000, main: false, log: true },
  { key: "kr", def: 100, label: "Auxin sensing half-point", help: "Neighbour auxin level giving half of the maximum signal.", group: "pin_allocation", min: 1, max: 1000, main: false, log: true },
  { key: "km", def: 1, label: "PIN saturation (gradient)", help: "Cell PIN level at which up-the-gradient placement is half saturated.", group: "pin_allocation", min: 0.01, max: 100, main: false, log: true },
  { key: "kap", def: 1, label: "PIN saturation (flow)", help: "Cell PIN level at which with-the-flux placement is half saturated.", group: "pin_allocation", min: 0.01, max: 100, main: false, log: true },
  { key: "k3", def: 0, label: "Background PIN placement", help: "Constant PIN placement on every wall.", group: "pin_allocation", min: 0, max: 0.01, main: false },
  // plasmodesmata
  { key: "D", def: 0.8, symbol: "D", label: "Plasmodesmata permeability", help: "How easily auxin passes through one unit of plasmodesmata.", group: "pd", min: 0, max: 4, main: true },
  { key: "van3sat", def: 0.03, symbol: "β", label: "Background PD opening", help: "PD made on every wall regardless of flow. β/γ sets the resting PD level (0.6 normal, 0.3 cals3, 1.2 gsl8).", group: "pd", min: 0, max: 0.2, main: true },
  { key: "k2van3", def: 0.05, symbol: "γ", label: "PD closing", help: "How fast PD on a wall is lost.", group: "pd", min: 0.005, max: 0.5, main: true, log: true },
  { key: "van3prod", def: 1e-4, symbol: "α", label: "PD opening by flow", help: "PD added in proportion to the square of the auxin flow through the wall (canalization).", group: "pd", min: 0, max: 2e-3, main: true },
  { key: "van3autokat", def: 0, label: "PD opening by flow (linear)", help: "PD added in proportion to the flow itself.", group: "pd", min: 0, max: 0.01, main: false },
  { key: "sam_auxin", def: 0, label: "PD opening by auxin", help: "PD added in proportion to the mean auxin of the two cells.", group: "pd", min: 0, max: 0.01, main: false },
  { key: "k2_ceiling", def: 100, label: "PD ceiling", help: "PD stops changing once it reaches this.", group: "pd", min: 1, max: 1000, main: false, log: true },
  // sink
  { key: "sam_auxin_breakdown", def: 100, label: "Sink strength", help: "How fast the sink cells at the leaf base remove auxin.", group: "sink", min: 0, max: 200, main: true },
  { key: "leaf_tip_source", def: 0.01, label: "Sink background auxin", help: "Small constant auxin supply in sink cells.", group: "sink", min: 0, max: 1, main: false },
  { key: "pin_breakdown_internal", def: 100, label: "Sink PIN removal", help: "How fast the sink cells remove their own PIN.", group: "sink", min: 0, max: 200, main: false },
  // options
  { key: "abs_mode", def: 0, label: "Whole-number flow in PD", help: "1 = flows smaller than 1 count as 0 in the PD equation.", group: "options", min: 0, max: 1, main: false },
  // MDX switches
  { key: "flux_scaling", def: 0, label: "Scale flow by wall length / cell area", help: "1 = MDX convention. 0 = VirtualLeaf convention.", group: "mdx", min: 0, max: 1, main: false },
  { key: "sink_fixed", def: 0, label: "Hold sink cells fixed", help: "1 = sink cells keep their starting auxin (MDX).", group: "mdx", min: 0, max: 1, main: false },
  { key: "pd_min", def: 0, label: "PD lower clamp", help: "Lowest PD allowed (used when the upper clamp is above 0).", group: "mdx", min: 0, max: 1, main: false },
  { key: "pd_max", def: 0, label: "PD upper clamp", help: "Highest PD allowed; 0 = no clamp.", group: "mdx", min: 0, max: 10, main: false },
  { key: "diffusion", def: 0, label: "Plain diffusion", help: "Cell-to-cell auxin diffusion that does not depend on PD.", group: "mdx", min: 0, max: 1, main: false },
];

export const GROUP_LABELS: Record<ParamGroup, string> = {
  auxin: "Auxin supply",
  pin_transport: "PIN transport",
  pin_allocation: "Where PIN goes",
  pd: "Plasmodesmata",
  sink: "Sink at the leaf base",
  options: "Options",
  mdx: "MDX-compatibility switches",
};

export function defaultParams(): Params {
  const p: Partial<Params> = {};
  for (const def of PARAM_DEFS) p[def.key] = def.def;
  return p as Params;
}

export function withParams(changes: Partial<Params>, base: Params = defaultParams()): Params {
  return { ...base, ...changes };
}

/** Parameter names in the order tissue-simulator's VirtualLeaf::PATPD reaction expects (minus sink_type). */
export const TOML_SECTIONS: Record<string, ParamKey[]> = {
  transport: ["D", "transport", "c", "ka", "leaf_tip_source", "sam_auxin_breakdown", "pin_breakdown_internal"],
  pd: ["van3prod", "van3autokat", "van3sat", "sam_auxin", "k2van3", "k2_ceiling"],
  auxin: ["aux1prod", "aux1prodmeso", "aux1decay", "aux_cons", "f"],
  pin: ["pin_prod", "pin_breakdown", "k1", "r", "kr", "km", "kap", "e", "d", "k2", "k3"],
  options: ["abs_mode"],
};

/**
 * Read model parameters from a VirtualLeaf <parameter> block (as returned by parseVleafXml).
 * VirtualLeaf stores D and k as arrays: D[0] = PD permeability, k[2] = PD ceiling, k[3] = background PIN placement.
 */
export function paramsFromVleaf(raw: Record<string, number | number[] | string>): Params {
  const p = defaultParams();
  const num = (name: string): number | undefined => {
    const v = raw[name];
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };
  const arr = (name: string, i: number): number | undefined => {
    const v = raw[name];
    return Array.isArray(v) && typeof v[i] === "number" && Number.isFinite(v[i]) ? v[i] : undefined;
  };
  const direct: ParamKey[] = [
    "transport", "c", "ka", "leaf_tip_source", "sam_auxin_breakdown", "pin_breakdown_internal",
    "van3prod", "van3autokat", "van3sat", "sam_auxin", "k2van3",
    "aux1prod", "aux1prodmeso", "aux1decay", "aux_cons", "f",
    "pin_prod", "pin_breakdown", "k1", "r", "kr", "km", "kap", "e", "d", "k2",
  ];
  for (const key of direct) {
    const v = num(key);
    if (v !== undefined) p[key] = v;
  }
  p.D = arr("D", 0) ?? p.D;
  p.k2_ceiling = arr("k", 2) ?? p.k2_ceiling;
  p.k3 = arr("k", 3) ?? p.k3;
  return p;
}
