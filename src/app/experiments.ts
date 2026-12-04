// The ready-made experiments on the dashboard: which leaf, which parameter values.

import { defaultParams, paramsFromVleaf, type Params } from "../core/params";
import { parseVleafXml } from "../tissues/vleafXml";
import { MDX_GRID_PARAMS } from "./leaves";
import type { LeafSpec } from "./protocol";

export interface LeafChoice {
  id: string;
  label: string;
  /** One line saying what this leaf is. */
  note: string;
  /** A VirtualLeaf file under public/leaves/, or a generated tissue. */
  /** Run VirtualLeaf growth and division on this leaf. */
  grow?: boolean;
  source: { file: string } | { generated: "strip" | "semicircle" | "mdxGrid" | "halfDisc" | "grass" };
}

export const LEAVES: LeafChoice[] = [
  { id: "disc-z1z2", label: "Disc leaf, two source zones", note: "256 cells. Zone 1 starts at once, zone 2 at 2 h 45 min. The leaf in the paper's Figures 3 and 4.", source: { file: "PATPD_size06_0h_Z1-Z2-AP0_5.xml" } },
  { id: "disc-z1", label: "Disc leaf, one source zone", note: "256 cells, zone 1 only. The leaf in Figures 5 and 6.", source: { file: "PATPD_size06_0h_Z1-5C-Ap0_5.xml" } },
  { id: "disc-z1-iaa", label: "Disc leaf, added auxin", note: "As above with four times the precursor in zone 1 (Figure 7).", source: { file: "PATPD_size06_0h_Z1-5C-Ap2_0.xml" } },
  { id: "square", label: "Square grid, 20 × 20", note: "400 equal square cells, one source zone at the top (Supplementary figures, panel C).", source: { file: "PATPD-squaregrid-20x20-Z1AP0_5.xml" } },
  { id: "hex", label: "Hexagonal grid, 10 × 10", note: "100 hexagonal cells from the VirtualLeaf leaf files.", source: { file: "PATPD-hexagonalgrid-10x10.xml" } },
  { id: "small-128", label: "Young leaf, 128 cells", note: "The smaller starting leaf used for the growth runs, held at fixed size here.", source: { file: "PATPD_size5_0h_allzones.xml" } },
  { id: "small-32", label: "Young leaf, 32 cells", note: "The smallest starting leaf (PATPD_size3_0h), held at fixed size here.", source: { file: "PATPD_size3_0h.xml" } },
  { id: "grow-32", label: "Growing leaf, from 32 cells", grow: true, note: "Starts as the 32-cell leaf (PATPD_size3_0h) and grows as in VirtualLeaf: margin cells enlarge, and a cell divides when it reaches twice its starting size.", source: { file: "PATPD_size3_0h.xml" } },
  { id: "grow-halfdisc", label: "Growing semicircle leaf", note: "Starts as a semicircle of about 40 cells with a straight base. Every cell enlarges at the same rate and divides as in VirtualLeaf, and the edge is held on a half-circle that widens with the cells, so the leaf stays a semicircle.", source: { generated: "halfDisc" } },
  { id: "grow-grass", label: "Growing corn-style leaf", note: "Starts as a short strip of about 44 cells with a rounded tip. Cells divide in a zone at the base and lengthen in the zone above it; the leaf keeps its width and the tip is its oldest part.", source: { generated: "grass" } },
  { id: "strip", label: "Long leaf, 40 × 12", note: "Corn-style strip from the tissue-simulator runs: five sources along the tip, sink at the base.", source: { generated: "strip" } },
  { id: "semicircle", label: "Semicircle leaf, fixed size", note: "500 cells in rings, sources on the arc, sink along the flat base (tissue-simulator).", source: { generated: "semicircle" } },
  { id: "mdx", label: "MDX grid, 11 × 9", note: "The square grid of MDX Mitchison demo 10: source row on top, sink row at the bottom.", source: { generated: "mdxGrid" } },
];

export interface Experiment {
  id: string;
  label: string;
  /** Where it comes from, shown in small print. */
  figure: string;
  /** What to expect, in one or two plain sentences. */
  note: string;
  group: "paper" | "other";
  leaf: string;
  /** "file" = start from the values saved in the leaf file; "default" = the built-in defaults. */
  base: "file" | "default";
  /** Values changed on top of the base. */
  changes: Partial<Params>;
  /** A sensible run length to mention, in simulated seconds. */
  runFor: number;
}

const HOUR = 3600;

export const EXPERIMENTS: Experiment[] = [
  { id: "normal", label: "Normal leaf", figure: "Fig. 4A", group: "paper", leaf: "disc-z1z2", base: "file", changes: {}, runFor: 7 * HOUR,
    note: "PIN and plasmodesmata both working. Expect one convergence point per source zone and a midvein that reaches the sink by about 2 h 30 min." },
  { id: "npa-moderate", label: "Moderate NPA", figure: "Fig. 4C", group: "paper", leaf: "disc-z1z2", base: "file", changes: { transport: 2 }, runFor: 7 * HOUR,
    note: "PIN transport cut to a third (T = 2). Expect extra convergence points and broader, less canalized veins." },
  { id: "npa-strong", label: "Strong NPA", figure: "Fig. 4E", group: "paper", leaf: "disc-z1z2", base: "file", changes: { transport: 1.5 }, runFor: 7 * HOUR,
    note: "PIN transport cut to a quarter (T = 1.5). Expect the midvein to split and veins to extend less far." },
  { id: "pd-only", label: "No PIN transport", figure: "Fig. 3", group: "paper", leaf: "disc-z1z2", base: "file", changes: { transport: 0 }, runFor: 15 * HOUR,
    note: "Plasmodesmata only (T = 0). Expect several narrow strands from each zone, reaching about halfway across the leaf by 15 h." },
  { id: "wt-z1", label: "Wild type, one zone", figure: "Fig. 5C", group: "paper", leaf: "disc-z1", base: "file", changes: {}, runFor: 2.5 * HOUR,
    note: "Normal plasmodesmata (β/γ = 0.6). Expect one canalized strand from the convergence point to the sink." },
  { id: "cals3", label: "cals3, narrow plasmodesmata", figure: "Fig. 5A", group: "paper", leaf: "disc-z1", base: "file", changes: { van3sat: 0.015 }, runFor: 2.5 * HOUR,
    note: "Half the resting plasmodesmata area (β/γ = 0.3). Expect a canalized strand, as in wild type." },
  { id: "gsl8", label: "gsl8, wide plasmodesmata", figure: "Fig. 5E", group: "paper", leaf: "disc-z1", base: "file", changes: { van3sat: 0.06 }, runFor: 2.5 * HOUR,
    note: "Twice the resting plasmodesmata area (β/γ = 1.2). Expect weaker canalization and auxin leaking across the leaf." },
  { id: "gsl8-npa", label: "gsl8 without PIN transport", figure: "Fig. 6E", group: "paper", leaf: "disc-z1", base: "file", changes: { van3sat: 0.06, transport: 0 }, runFor: 15 * HOUR,
    note: "Wide plasmodesmata and no PIN transport. Expect auxin to spread without forming distinct strands." },
  { id: "iaa", label: "Added auxin at the tip", figure: "Fig. 7C", group: "paper", leaf: "disc-z1-iaa", base: "file", changes: {}, runFor: 2.5 * HOUR,
    note: "Four times the precursor in zone 1. Expect the single convergence point to split in two, giving two veins." },
  { id: "square", label: "Square grid", figure: "Supp. Fig. S2C", group: "paper", leaf: "square", base: "file", changes: {}, runFor: 7 * HOUR,
    note: "The same model on equal square cells, to show the pattern does not depend on cell shape." },

  { id: "growing", label: "Growing leaf", figure: "VirtualLeaf growth", group: "other", leaf: "grow-32", base: "file", changes: {}, runFor: 10 * HOUR,
    note: "The 32-cell leaf growing and dividing as in VirtualLeaf, with the values saved in its file (T = 1). Growth is partly random, so two runs differ in detail." },
  { id: "growing-halfdisc", label: "Growing semicircle leaf", figure: "growth test", group: "other", leaf: "grow-halfdisc", base: "default", changes: {}, runFor: 10 * HOUR,
    note: "A semicircle leaf with a straight base. All cells grow evenly (not only the margin, as in VirtualLeaf) and the edge is held on a half-circle that widens with them, so the leaf stays a semicircle; cells divide by VirtualLeaf's rule. Auxin sources switch on in turn from the tip round the margin; the sink is the middle of the base." },
  { id: "growing-grass", label: "Growing corn-style leaf", figure: "growth test", group: "other", leaf: "grow-grass", base: "default", changes: { transport: 6, d: 0.003, e: 0.00001 }, runFor: 10 * HOUR,
    note: "A grass-style leaf that grows from its base (not a VirtualLeaf rule), with the paper's normal-leaf values (T = 6). Expect one strand from the tip to the base. Cells within about three cell widths of the base enlarge and divide; cells in the next four cell widths lengthen without dividing; cells beyond that are mature. The width is held fixed, so the leaf only lengthens. Auxin is made at the tip; the whole base is the sink." },
  { id: "vleaf-defaults", label: "VirtualLeaf file defaults", figure: "PATPD_size3_0h.xml", group: "other", leaf: "small-32", base: "file", changes: {}, runFor: 10 * HOUR,
    note: "The values saved in the smallest leaf file (T = 1), on a fixed-size leaf." },
  { id: "strip", label: "Long corn-style leaf", figure: "tissue-simulator", group: "other", leaf: "strip", base: "default", changes: {}, runFor: 3000,
    note: "The 40 × 12 strip with VirtualLeaf's values, as run in tissue-simulator." },
  { id: "semicircle", label: "Semicircle leaf, fixed size", figure: "tissue-simulator", group: "other", leaf: "semicircle", base: "default", changes: {}, runFor: 3000,
    note: "The 500-cell semicircle leaf with VirtualLeaf's values, as run in tissue-simulator." },
  { id: "mdx", label: "MDX facilitated diffusion", figure: "MDX demo 10", group: "other", leaf: "mdx", base: "default", changes: MDX_GRID_PARAMS, runFor: 2000,
    note: "Mitchison's 1980 rule on a square grid, with MDX's numbers. Expect a few channels from the source row down to the sink row." },
];

export interface LoadedLeaf {
  spec: LeafSpec;
  /** Parameter values saved in the leaf file, when it has them. */
  fileParams: Params | null;
}

const leafCache = new Map<string, Promise<LoadedLeaf>>();

/** Fetch (once) and prepare a leaf by id. */
export function loadLeaf(id: string): Promise<LoadedLeaf> {
  let hit = leafCache.get(id);
  if (!hit) {
    hit = fetchLeaf(id);
    leafCache.set(id, hit);
    hit.catch(() => leafCache.delete(id));
  }
  return hit;
}

async function fetchLeaf(id: string): Promise<LoadedLeaf> {
  const choice = LEAVES.find((l) => l.id === id);
  if (!choice) throw new Error(`Unknown leaf: ${id}`);
  if ("generated" in choice.source) return { spec: { kind: choice.source.generated }, fileParams: null };
  const url = `${import.meta.env.BASE_URL}leaves/${choice.source.file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load the leaf file ${choice.source.file} (${response.status}).`);
  const xml = await response.text();
  return leafFromXml(choice.source.file, xml, choice.grow);
}

/** Prepare a leaf from VirtualLeaf XML text (bundled file or one the user opened). */
export function leafFromXml(name: string, xml: string, grow = false): LoadedLeaf {
  const parsed = parseVleafXml(xml);
  return { spec: grow ? { kind: "vleaf", name, xml, grow: true } : { kind: "vleaf", name, xml }, fileParams: paramsFromVleaf(parsed.params) };
}

/** The parameter values an experiment starts with. */
export function experimentParams(experiment: Experiment, leaf: LoadedLeaf): Params {
  const base = experiment.base === "file" && leaf.fileParams ? leaf.fileParams : defaultParams();
  return { ...base, ...experiment.changes };
}

/** "2 h 30 min", "45 min", "50 s". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
