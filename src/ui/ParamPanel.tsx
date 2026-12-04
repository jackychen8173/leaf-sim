import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { paramsToToml } from "../app/exportData";
import { GROUP_LABELS, PARAM_DEFS, type ParamDef, type ParamGroup, type Params } from "../core/params";
import { NumberField } from "./NumberField";
import { sig } from "./format";

const SLIDER_STEPS = 200;

const MAIN_GROUPS: ParamGroup[] = ["auxin", "pin_transport", "pin_allocation", "pd", "sink"];
const ALL_GROUPS: ParamGroup[] = [...MAIN_GROUPS, "options", "mdx"];

function valueToPosition(def: ParamDef, value: number): number {
  const { min, max } = def;
  if (!(value > min)) return 0;
  if (value >= max) return SLIDER_STEPS;
  const t = def.log && min > 0 ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
  return Math.round(t * SLIDER_STEPS);
}

function positionToValue(def: ParamDef, position: number): number {
  const { min, max } = def;
  const t = position / SLIDER_STEPS;
  const value = def.log && min > 0 ? min * Math.pow(max / min, t) : min + (max - min) * t;
  return Number(value.toPrecision(4));
}

interface ParamPanelProps {
  params: Params;
  /** The values the current experiment started with. */
  baseline: Params;
  onChange(next: Params): void;
  /** Set when the leaf on screen grows: the growth-speed multiplier (1 = the model's own rates). */
  growth?: { value: number; onChange(value: number): void };
}

/** The groups shown open when the page loads: the ones the paper's experiments change. */
const OPEN_AT_START: ParamGroup[] = ["pin_transport", "pd"];

const GROWTH_DEF: ParamDef = {
  key: "growth_scale" as ParamDef["key"],
  def: 1,
  symbol: "×",
  label: "Growth speed",
  help: "Multiplies how fast cells enlarge. 1 = the model's own rates; 4 = four times faster, so cells divide four times as often.",
  group: "options",
  min: 0.25,
  max: 8,
  main: true,
  log: true,
};

export function ParamPanel({ params, baseline, onChange, growth }: ParamPanelProps) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (showAll && !dialog.open) dialog.showModal();
    else if (!showAll && dialog.open) dialog.close();
  }, [showAll]);

  const changedCount = PARAM_DEFS.filter((d) => params[d.key] !== baseline[d.key]).length;
  const anyChanged =PARAM_DEFS.some((d) => params[d.key] !== baseline[d.key]) || (growth !== undefined && growth.value !== 1);

  async function copyToml() {
    let outcome: "yes" | "failed" = "yes";
    try {
      await navigator.clipboard.writeText(paramsToToml(params));
    } catch {
      outcome = "failed";
    }
    setCopied(outcome);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 2000);
  }

  function setOne(def: ParamDef, value: number) {
    onChange({ ...params, [def.key]: value });
  }

  const beta = params.van3sat;
  const gamma = params.k2van3;
  const resting = gamma > 0 ? (beta / gamma).toFixed(2) : "n/a";

  return (
    <section className="step" aria-labelledby="params-heading">
      <div className="step-head">
        <h2 id="params-heading">Parameters</h2>
        <button type="button" className="link-btn" disabled={!anyChanged} onClick={() => { onChange({ ...baseline }); growth?.onChange(1); }}>
          undo all changes
        </button>
      </div>

      {growth && (
        <details className="group" open>
          <summary><h3>Growth</h3></summary>
          <ParamRow
            def={GROWTH_DEF}
            value={growth.value}
            baseline={1}
            slider
            onSet={(v) => growth.onChange(v > 0 ? v : 1)}
          />
        </details>
      )}

      {MAIN_GROUPS.map((group) => {
        const defs = PARAM_DEFS.filter((d) => d.group === group && d.main);
        const changed = defs.filter((d) => params[d.key] !== baseline[d.key]).length;
        return (
          <details key={group} className="group" open={OPEN_AT_START.includes(group) || undefined}>
            <summary>
              <h3>{GROUP_LABELS[group]}</h3>
              {changed > 0 && <span className="group-count">{changed} changed</span>}
            </summary>
            {defs.map((def) => (
              <ParamRow key={def.key} def={def} value={params[def.key]} baseline={baseline[def.key]} slider onSet={(v) => setOne(def, v)} />
            ))}
            {group === "pd" && (
              <p className="derived">
                Resting plasmodesmata level β/γ = <span className="num-text">{resting}</span> (<i>cals3</i> 0.3, normal 0.6, <i>gsl8</i> 1.2)
              </p>
            )}
          </details>
        );
      })}

      <button type="button" className="btn show-all" onClick={() => setShowAll(true)}>Show all values</button>

      {/* Every parameter in one window, laid out like VirtualLeaf's parameter dialog. Changes apply at once. */}
      <dialog
        ref={dialogRef}
        className="values-dialog"
        aria-labelledby="values-heading"
        onClose={() => setShowAll(false)}
        onClick={(e) => { if (e.target === dialogRef.current) setShowAll(false); }}
      >
        {showAll && (
          <div className="values-box">
            <div className="values-head">
              <h2 id="values-heading">All values</h2>
              <p className="muted">
                {changedCount === 0 ? "Nothing changed from the experiment's values." : `${changedCount} changed from the experiment's values.`}
                {" "}Changes apply straight away.
              </p>
            </div>
            <div className="values-body">
              {ALL_GROUPS.map((group) => {
                const defs = PARAM_DEFS.filter((d) => d.group === group);
                if (defs.length === 0) return null;
                return (
                  <section key={group} className="values-group">
                    <h3>{GROUP_LABELS[group]}</h3>
                    {defs.map((def) => {
                      const changed = params[def.key] !== baseline[def.key];
                      const id = `all-${def.key}`;
                      return (
                        <div key={def.key} className="values-row">
                          <label htmlFor={id} title={def.help}>
                            {changed && <span className="changed-mark" title={`Was ${sig(baseline[def.key], 4)}`} />}
                            {def.label}
                            <span className="values-code">{def.symbol && def.symbol !== def.key ? `${def.symbol} · ` : ""}{def.key}</span>
                          </label>
                          <NumberField id={id} value={params[def.key]} onChange={(v) => setOne(def, v)} min={def.min < 0 ? -Infinity : 0} />
                        </div>
                      );
                    })}
                  </section>
                );
              })}
            </div>
            <div className="values-foot">
              <button type="button" className="btn" disabled={!anyChanged} onClick={() => { onChange({ ...baseline }); growth?.onChange(1); }}>
                Undo all changes
              </button>
              <button type="button" className="btn" onClick={() => void copyToml()}>Copy as params.toml</button>
              <span className="copied small" role="status">
                {copied === "yes" ? "Copied" : copied === "failed" ? "Could not copy" : ""}
              </span>
              <span className="spacer" />
              <button type="button" className="btn btn-primary" onClick={() => setShowAll(false)}>Close</button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}

interface ParamRowProps {
  def: ParamDef;
  value: number;
  baseline: number;
  slider: boolean;
  onSet(value: number): void;
}

/** A row in the full list: label, symbol, help, slider (main values) and a number box. */
function ParamRow({ def, value, baseline, slider, onSet }: ParamRowProps) {
  const changed = value !== baseline;
  const numberId = `param-${def.key}`;
  const sliderId = `param-${def.key}-slider`;

  return (
    <div className={slider ? "param" : "param no-slider"}>
      <label className="param-label" htmlFor={slider ? sliderId : numberId} title={def.help}>
        {changed && <span className="changed-mark" title="Changed from the experiment's value" />}
        {def.label}
        {def !== GROWTH_DEF && def.symbol && <span className="param-symbol">{def.symbol}</span>}
      </label>
      {slider && (
        <input
          id={sliderId}
          className="slider"
          type="range"
          min={0}
          max={SLIDER_STEPS}
          step={1}
          value={valueToPosition(def, value)}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onSet(positionToValue(def, Number(e.target.value)))}
        />
      )}
      {slider && <label className="sr-only" htmlFor={numberId}>{def.label}, value</label>}
      {/* Any finite number >= 0; the one parameter whose range starts below 0 accepts negatives too. */}
      <NumberField id={numberId} value={value} onChange={onSet} min={def.min < 0 ? -Infinity : 0} />
      {changed && (
        <div className="param-was">
          <span className="muted">was {sig(baseline, 4)}</span>
          <button type="button" className="link-btn" onClick={() => onSet(baseline)}>Reset</button>
        </div>
      )}
      {/* Shown only for the row being worked on (see .param:focus-within). */}
      <p className="param-more">
        {def.help}{" "}
        <span className="code">
          {def === GROWTH_DEF ? "" : `${def.symbol && def.symbol !== def.key ? `${def.symbol} · ` : ""}${def.key}`}
        </span>
      </p>
    </div>
  );
}
