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

const SCALES: { key: "auxinMax" | "pinMax" | "pdMax"; label: string }[] = [
  { key: "auxinMax", label: "Full green at auxin" },
  { key: "pinMax", label: "Full red at PIN" },
  { key: "pdMax", label: "Full blue at plasmodesmata" },
];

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
        <span className="muted">Colour limits</span>
        {SCALES.map((s) => (
          <div key={s.key} className="inline-field">
            <label htmlFor={`view-${s.key}`}>{s.label}</label>
            <NumberField
              id={`view-${s.key}`}
              className="num-narrow"
              min={1e-6}
              value={view[s.key]}
              onChange={(v) => onChange({ ...view, [s.key]: v })}
            />
          </div>
        ))}
        <button type="button" className="btn btn-small" onClick={fitColours}>Fit to this moment</button>
        {showHint && <span className="view-hint muted">Click a cell or wall to read its values.</span>}
      </div>
    </div>
  );
}
