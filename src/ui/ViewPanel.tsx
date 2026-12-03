import type { Engine } from "../app/engine";
import { NumberField } from "./NumberField";
import type { ViewOptions } from "./types";

interface ViewPanelProps {
  engine: Engine | null;
  view: ViewOptions;
  onChange(view: ViewOptions): void;
}

const TOGGLES: { key: "showAuxin" | "showPin" | "showPd" | "showArrows" | "showZones"; label: string }[] = [
  { key: "showAuxin", label: "Auxin" },
  { key: "showPin", label: "PIN on walls" },
  { key: "showPd", label: "Plasmodesmata" },
  { key: "showArrows", label: "Flow arrows" },
  { key: "showZones", label: "Zones and sink" },
];

const SCALES: { key: "auxinMax" | "pinMax" | "pdMax"; label: string }[] = [
  { key: "auxinMax", label: "Full green at auxin =" },
  { key: "pinMax", label: "Full red at PIN =" },
  { key: "pdMax", label: "Full blue at plasmodesmata =" },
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

export function ViewPanel({ engine, view, onChange }: ViewPanelProps) {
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
      <div className="view-row">
        <span className="view-title">Show</span>
        {TOGGLES.map((t) => (
          <label key={t.key} className="check" htmlFor={`view-${t.key}`}>
            <input
              id={`view-${t.key}`}
              type="checkbox"
              checked={view[t.key]}
              onChange={(e) => onChange({ ...view, [t.key]: e.target.checked })}
            />
            {t.label}
          </label>
        ))}
      </div>
      <div className="view-row">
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
        <button type="button" className="btn btn-small" onClick={fitColours}>Fit colours to this moment</button>
      </div>
      <ul className="legend">
        <li><span className="swatch swatch-ramp" aria-hidden="true" />auxin in each cell</li>
        <li><span className="swatch swatch-line swatch-red" aria-hidden="true" />PIN on a wall (drawn on the side of the cell that owns it)</li>
        <li><span className="swatch swatch-line swatch-blue" aria-hidden="true" />plasmodesmata</li>
        <li><span className="swatch swatch-line swatch-amber" aria-hidden="true" />auxin source zone</li>
        <li><span className="swatch swatch-chip" aria-hidden="true"><span className="swatch-dash" /></span>sink</li>
      </ul>
    </div>
  );
}
