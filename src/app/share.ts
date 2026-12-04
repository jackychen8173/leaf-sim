// What a shared link carries: the experiment, the leaf, the parameters that were changed and the view.
// Written as a readable query string in the page address, e.g.
//   #e=npa-moderate&l=disc-z1z2&p.transport=2&p.van3sat=0.03&v.arrows=1&v.auxinMax=12

import { PARAM_DEFS, type Params } from "../core/params";
import { DEFAULT_VIEW, type ViewOptions } from "../ui/types";
import { EXPERIMENTS, LEAVES } from "./experiments";

export interface SharedState {
  /** Experiment id. */
  experiment: string;
  /** Leaf id from LEAVES. "" for a leaf the user opened or drew (those can't be shared) or when the experiment's own leaf is meant. */
  leaf: string;
  /** Parameters that differ from the experiment's starting values. */
  changes: Record<string, number>;
  /** Only the fields that differ from DEFAULT_VIEW. */
  view: Partial<ViewOptions>;
}

/** Short names for the view fields, in the order they are written. */
const VIEW_NAMES: Record<keyof ViewOptions, string> = {
  showAuxin: "auxin",
  showPin: "pin",
  showPd: "pd",
  showArrows: "arrows",
  showZones: "zones",
  showStart: "start",
  auxinMax: "auxinMax",
  pinMax: "pinMax",
  pdMax: "pdMax",
};
const VIEW_KEYS = Object.keys(VIEW_NAMES) as (keyof ViewOptions)[];

const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Up to 6 significant digits, shortest text: 0.0300000001 -> "0.03". */
function numberText(value: number): string {
  return String(Number(value.toPrecision(6)));
}

function parseNumber(text: string): number | null {
  const t = text.trim();
  if (!NUMBER_TEXT.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Parameters whose value differs from `base`, by key. */
export function diffParams(params: Params, base: Params): Record<string, number> {
  const out: Record<string, number> = {};
  for (const def of PARAM_DEFS) {
    if (params[def.key] !== base[def.key]) out[def.key] = params[def.key];
  }
  return out;
}

/** View fields that differ from DEFAULT_VIEW. */
export function diffView(view: ViewOptions): Partial<ViewOptions> {
  const out: Record<string, boolean | number> = {};
  for (const key of VIEW_KEYS) {
    if (view[key] !== DEFAULT_VIEW[key]) out[key] = view[key];
  }
  return out as Partial<ViewOptions>;
}

/** Text for location.hash, without the '#'. */
export function encodeShare(s: SharedState): string {
  const parts: string[] = [`e=${encodeURIComponent(s.experiment)}`];
  if (s.leaf) parts.push(`l=${encodeURIComponent(s.leaf)}`);
  for (const def of PARAM_DEFS) {
    const v = s.changes[def.key];
    if (typeof v === "number" && Number.isFinite(v)) parts.push(`p.${def.key}=${numberText(v)}`);
  }
  for (const key of VIEW_KEYS) {
    const v = s.view[key];
    if (typeof v === "boolean") parts.push(`v.${VIEW_NAMES[key]}=${v ? 1 : 0}`);
    else if (typeof v === "number" && Number.isFinite(v)) parts.push(`v.${VIEW_NAMES[key]}=${numberText(v)}`);
  }
  return parts.join("&");
}

/** Read a hash back. Unknown leaves, keys and unreadable numbers are dropped. Never throws. */
export function decodeShare(hash: string): SharedState | null {
  try {
    const text = String(hash ?? "").replace(/^#/, "").trim();
    if (!text) return null;

    const pairs = new Map<string, string>();
    for (const part of text.split("&")) {
      const eq = part.indexOf("=");
      if (eq <= 0) continue;
      pairs.set(safeDecode(part.slice(0, eq)), safeDecode(part.slice(eq + 1)));
    }

    const experiment = pairs.get("e");
    if (!experiment || !EXPERIMENTS.some((e) => e.id === experiment)) return null;

    const leafId = pairs.get("l") ?? "";
    const leaf = LEAVES.some((l) => l.id === leafId) ? leafId : "";

    const changes: Record<string, number> = {};
    for (const def of PARAM_DEFS) {
      const raw = pairs.get(`p.${def.key}`);
      if (raw === undefined) continue;
      const n = parseNumber(raw);
      if (n === null) continue;
      if (def.min >= 0 && n < 0) continue; // only the one parameter whose range starts below 0 may be negative
      changes[def.key] = n;
    }

    const view: Record<string, boolean | number> = {};
    for (const key of VIEW_KEYS) {
      const raw = pairs.get(`v.${VIEW_NAMES[key]}`);
      if (raw === undefined) continue;
      if (typeof DEFAULT_VIEW[key] === "boolean") {
        if (raw === "1" || raw === "true") view[key] = true;
        else if (raw === "0" || raw === "false") view[key] = false;
      } else {
        const n = parseNumber(raw);
        if (n !== null && n > 0) view[key] = n;
      }
    }

    return { experiment, leaf, changes, view: view as Partial<ViewOptions> };
  } catch {
    return null;
  }
}
