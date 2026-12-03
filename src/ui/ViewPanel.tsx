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
        <span className="view-break" aria-hidden="true" />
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
    </div>
  );
}

/** What the colours in the leaf mean, in one row, with a hint at the end while nothing is picked. */
export function Legend({ showHint }: { showHint: boolean }) {
  return (
    <ul className="legend">
      <li><span className="sw sw-box" aria-hidden="true" />green: auxin</li>
      <li><span className="sw sw-line sw-red" aria-hidden="true" />red: PIN</li>
      <li><span className="sw sw-line sw-blue" aria-hidden="true" />blue: plasmodesmata</li>
      <li><span className="sw sw-line sw-amber" aria-hidden="true" />amber edge: auxin source</li>
      <li><span className="sw sw-line sw-dotted" aria-hidden="true" />dotted: sink</li>
      {showHint && <li className="legend-hint">Click a cell or wall to read its values</li>}
    </ul>
  );
}
