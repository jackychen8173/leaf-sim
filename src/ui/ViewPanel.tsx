import type { Engine } from "../app/engine";
import { NumberField } from "./NumberField";
import type { ViewOptions } from "./types";

interface ViewPanelProps {
  engine: Engine | null;
  view: ViewOptions;
  onChange(view: ViewOptions): void;
  /** Show "click a cell" while nothing is picked. */
  showHint: boolean;
}

type ToggleKey = "showAuxin" | "showPin" | "showPd" | "showArrows" | "showZones";

/** Each switch doubles as the legend for what it shows: its colour mark sits beside its name. */
const TOGGLES: { key: ToggleKey; label: string; marks: string[] }[] = [
  { key: "showAuxin", label: "Auxin", marks: ["sw-box"] },
  { key: "showPin", label: "PIN", marks: ["sw-line sw-red"] },
  { key: "showPd", label: "Plasmodesmata", marks: ["sw-line sw-blue"] },
  { key: "showZones", label: "Sources and sink", marks: ["sw-line sw-amber", "sw-line sw-dotted"] },
  { key: "showArrows", label: "Flow arrows", marks: [] },
];

type Rgb = [number, number, number];

/** Colour scales: the value typed at the right end is drawn at full colour. Colours match draw.ts. */
const SCALES: { key: "auxinMax" | "pinMax" | "pdMax"; label: string; from: Rgb; to: Rgb; gamma: number }[] = [
  { key: "auxinMax", label: "Auxin", from: [15, 26, 18], to: [57, 255, 90], gamma: 0.7 },
  { key: "pinMax", label: "PIN", from: [10, 13, 11], to: [255, 60, 50], gamma: 1 },
  { key: "pdMax", label: "Plasmodesmata", from: [10, 13, 11], to: [60, 120, 255], gamma: 1 },
];

/** Six even steps along each scale bar. */
const RAMP = [0, 0.2, 0.4, 0.6, 0.8, 1];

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

/** Under the leaf: what to draw (each switch carries its colour), and the colour limits. */
export function ViewPanel({ engine, view, onChange, showHint }: ViewPanelProps) {
  function fitColours() {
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
    <div className="viewpanel">
      <div className="view-row" role="group" aria-label="What the leaf shows">
        {TOGGLES.map((t) => (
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
      <div className="view-row view-scales">
        {SCALES.map((s) => (
          <div key={s.key} className="inline-field scale">
            <label htmlFor={`view-${s.key}`}>{s.label}</label>
            <span className="scale-end">0</span>
            <span className="scale-bar" aria-hidden="true">
              {RAMP.map((l) => <span key={l} style={{ backgroundColor: mix(s.from, s.to, Math.pow(l, s.gamma)) }} />)}
            </span>
            <NumberField
              id={`view-${s.key}`}
              className="num-narrow"
              min={1e-6}
              value={view[s.key]}
              onChange={(v) => onChange({ ...view, [s.key]: v })}
            />
          </div>
        ))}
        <button type="button" className="btn btn-small" onClick={fitColours}>Fit scales to this moment</button>
        {showHint && <span className="view-hint muted">Click a cell or wall to read its values.</span>}
      </div>
    </div>
  );
}
