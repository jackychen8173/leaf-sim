// Text and file names for the "Save and share" panel. Pure functions, so they can be tested.

import { PARAM_DEFS, TOML_SECTIONS, type Params } from "../core/params";
import { formatTime } from "./experiments";
import type { Frame, Geometry } from "./protocol";

// ---- parameters ----------------------------------------------------------------------------

function tomlNumber(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

/** The params.toml text (the same file tissue-simulator reads). */
export function paramsToToml(params: Params): string {
  return Object.entries(TOML_SECTIONS)
    .map(([section, keys]) => `[${section}]\n${keys.map((k) => `${k} = ${tomlNumber(params[k])}`).join("\n")}`)
    .join("\n\n") + "\n";
}

// ---- captions ------------------------------------------------------------------------------

function shortNumber(value: number): string {
  if (!Number.isFinite(value)) return "n/a";
  return String(Number(value.toPrecision(4)));
}

/** The parameters that differ from `base`, as "T = 2" (the paper's symbol when there is one, else the name). */
export function changedParamTexts(params: Params, base: Params): string[] {
  const out: string[] = [];
  for (const def of PARAM_DEFS) {
    if (params[def.key] !== base[def.key]) out.push(`${def.symbol ?? def.key} = ${shortNumber(params[def.key])}`);
  }
  return out;
}

/** Two caption lines: experiment and time; then the changed values (or "paper values"). */
export function captionLines(experimentLabel: string, seconds: number, changed: string[]): [string, string] {
  return [
    `${experimentLabel}, ${formatTime(seconds)}`,
    changed.length > 0 ? changed.join(", ") : "paper values",
  ];
}

// ---- file names ----------------------------------------------------------------------------

/** "2h30", "2h", "45min", "50s": time for a file name. */
export function timeForFileName(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

function safeId(id: string): string {
  const cleaned = id.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "leaf";
}

export const pictureFileName = (experimentId: string, seconds: number): string =>
  `leaf-${safeId(experimentId)}-${timeForFileName(seconds)}.png`;
export const videoFileName = (experimentId: string): string => `leaf-${safeId(experimentId)}.webm`;
export const cellsFileName = (experimentId: string): string => `leaf-${safeId(experimentId)}-cells.csv`;
export const wallsFileName = (experimentId: string): string => `leaf-${safeId(experimentId)}-walls.csv`;
export const paramsFileName = (): string => "params.toml";

// ---- cell and wall data --------------------------------------------------------------------

export const CELLS_HEADER = "cell,zone,on_margin,is_sink,x,y,auxin,pin_in_cell,precursor_z";
export const WALLS_HEADER = "wall,cell_1,cell_2,x,y,pin_side_1,pin_side_2,plasmodesmata,flux_1_to_2";

/** null when the frame belongs to the geometry; otherwise a plain sentence saying why nothing can be saved. */
export function dataProblem(geometry: Geometry | null, frame: Frame | null): string | null {
  if (!geometry || !frame) return "There is no leaf to save yet.";
  if (frame.geometryVersion !== geometry.version) {
    return "The leaf changed a moment ago and the values have not caught up. Try again in a second.";
  }
  return null;
}

/** Up to 6 significant digits, shortest text. */
function num(value: number): string {
  if (!Number.isFinite(value)) return "";
  return String(Number(value.toPrecision(6)));
}

/** One row per cell. Cells are numbered from 0, as in the selection panel. */
export function cellsCsv(geometry: Geometry, frame: Frame): string {
  const rows = [CELLS_HEADER];
  geometry.cells.forEach((c, i) => {
    rows.push([
      i, c.type, c.margin ? 1 : 0, c.sink ? 1 : 0, num(c.cx), num(c.cy), num(frame.A[i]), num(frame.P[i]), num(frame.Z[i]),
    ].join(","));
  });
  return rows.join("\n") + "\n";
}

/** One row per wall. cell_2 is blank for a wall facing the outside. */
export function wallsCsv(geometry: Geometry, frame: Frame): string {
  const rows = [WALLS_HEADER];
  geometry.walls.forEach((w, i) => {
    rows.push([
      i, w.c1, w.c2 < 0 ? "" : w.c2, num(w.mx), num(w.my), num(frame.pin1[i]), num(frame.pin2[i]), num(frame.pd[i]), num(frame.flux[i]),
    ].join(","));
  });
  return rows.join("\n") + "\n";
}
