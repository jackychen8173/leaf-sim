import type { Engine } from "../app/engine";
import { NumberField } from "./NumberField";
import { sig } from "./format";
import type { ViewOptions } from "./types";

interface ViewProps {
  engine: Engine | null;
  view: ViewOptions;
  onChange(view: ViewOptions): void;
}

type ToggleKey = "showAuxin" | "showPin" | "showPd" | "showArrows" | "showZones" | "showStart";

/** Each switch doubles as the legend for what it shows: its colour mark sits beside its name. */
const TOGGLES: { key: ToggleKey; label: string; marks: string[] }[] = [
  { key: "showAuxin", label: "Auxin", marks: ["sw-box"] },
  { key: "showPin", label: "PIN", marks: ["sw-line sw-red"] },
  { key: "showPd", label: "PD", marks: ["sw-line sw-blue"] },
  { key: "showZones", label: "Sources, sink", marks: ["sw-line sw-amber", "sw-line sw-dotted"] },
  { key: "showArrows", label: "Flux arrows", marks: [] },
  { key: "showStart", label: "Starting outline", marks: ["sw-line sw-dotted"] },
];

type Rgb = [number, number, number];

/** Colour scales: the value at the top is drawn at full colour. Colours match draw.ts. */
const SCALES: { key: "auxinMax" | "pinMax" | "pdMax"; label: string; from: Rgb; to: Rgb; gamma: number }[] = [
  { key: "auxinMax", label: "Auxin", from: [15, 26, 18], to: [57, 255, 90], gamma: 0.7 },
  { key: "pinMax", label: "PIN", from: [10, 13, 11], to: [255, 60, 50], gamma: 1 },
  { key: "pdMax", label: "PD", from: [10, 13, 11], to: [60, 120, 255], gamma: 1 },
];

/** Steps along each scale bar, top (full) to bottom (0). */
const RAMP = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1];

function mix(from: Rgb, to: Rgb, t: number): string {
  const c = from.map((v, i) => Math.round(v + (to[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function maxOf(...arrays: Float32Array[]): number {
  let max = 0;
  for (const array of arrays) for (let i = 0; i < array.length; i++) if (array[i] > max) max = array[i];
  return max;
}

/** Largest value, never below 1e-6, to two significant figures. */
function scaleFor(max: number): number {
  return Math.max(1e-6, Number(max.toPrecision(2)));
}

/** The strip under the leaf: what to draw. */
export function ViewToggles({ view, onChange, grows }: ViewProps & { grows?: boolean }) {
  return (
    <div className="view-row" role="group" aria-label="Show">
      <span className="tb-label">Show</span>
      {/* The starting outline only means something on a leaf that grows. */}
      {TOGGLES.filter((t) => t.key !== "showStart" || grows).map((t) => (
        <label key={t.key} className="check" htmlFor={`view-${t.key}`}>
          <input
            id={`view-${t.key}`}
            type="checkbox"
            checked={view[t.key]}
            onChange={(e) => onChange({ ...view, [t.key]: e.target.checked })}
          />
          {t.marks.map((m) => <span key={m} className={`sw ${m}`} aria-hidden="true" />)}
          {t.label}
        </label>
      ))}
    </div>
  );
}

/** Colour bars beside the leaf, with tick values. The top value of each can be typed; Fit sets all three from the data. */
export function ScaleBars({ engine, view, onChange }: ViewProps) {
  function fit() {
    const frame = engine?.frame;
    if (!frame) return;
    onChange({
      ...view,
      auxinMax: scaleFor(maxOf(frame.A)),
      pinMax: scaleFor(maxOf(frame.pin1, frame.pin2)),
      pdMax: scaleFor(maxOf(frame.pd)),
    });
  }

  return (
    <div className="scales" role="group" aria-label="Colour scales">
      {SCALES.map((s) => (
        <div key={s.key} className="scale">
          <label htmlFor={`view-${s.key}`}>{s.label}</label>
          <NumberField
            id={`view-${s.key}`}
            className="num-scale"
            min={1e-6}
            value={view[s.key]}
            onChange={(v) => onChange({ ...view, [s.key]: v })}
          />
          <div className="scale-body" aria-hidden="true">
            <div className="scale-bar">
              {RAMP.map((l) => <span key={l} style={{ backgroundColor: mix(s.from, s.to, Math.pow(l, s.gamma)) }} />)}
            </div>
            <div className="scale-ticks">
              <span>{sig(view[s.key], 3)}</span>
              <span>{sig(view[s.key] / 2, 3)}</span>
              <span>0</span>
            </div>
          </div>
        </div>
      ))}
      <button type="button" className="btn btn-small" title="Set each scale's top to the largest value on the leaf now" onClick={fit}>
        Fit
      </button>
    </div>
  );
}
