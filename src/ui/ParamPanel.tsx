import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { paramsToToml } from "../app/exportData";
import { GROUP_LABELS, PARAM_DEFS, type ParamDef, type ParamGroup, type ParamKey, type Params } from "../core/params";
import { NumberField } from "./NumberField";
import { sig } from "./format";

const SLIDER_STEPS = 200;

const MAIN_GROUPS: ParamGroup[] = ["auxin", "pin_transport", "pin_allocation", "pd", "sink"];
const ALL_GROUPS: ParamGroup[] = [...MAIN_GROUPS, "options", "mdx"];

/** The few values shown up front, in plain words. Everything else is under "all values". */
const FEATURED: { key: ParamKey; label: string; ends?: [string, string] }[] = [
  { key: "transport", label: "How strongly PIN moves auxin", ends: ["none", "strong"] },
  { key: "van3sat", label: "How open plasmodesmata are at rest", ends: ["closed", "wide"] },
  { key: "aux1prod", label: "How much auxin the leaf edge makes" },
];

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

function defFor(key: ParamKey): ParamDef {
  const def = PARAM_DEFS.find((d) => d.key === key);
  if (!def) throw new Error(`Unknown parameter: ${key}`);
  return def;
}

interface ParamPanelProps {
  params: Params;
  /** The values the current experiment started with. */
  baseline: Params;
  onChange(next: Params): void;
}

export function ParamPanel({ params, baseline, onChange }: ParamPanelProps) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const anyChanged = PARAM_DEFS.some((d) => params[d.key] !== baseline[d.key]);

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
        <h2 id="params-heading">2. Change something, if you like</h2>
        <button
          type="button"
          className="link-btn"
          aria-expanded={showAll}
          aria-controls="all-values"
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "hide the full list" : `all ${PARAM_DEFS.length} values`}
        </button>
      </div>

      {FEATURED.map((f) => {
        const def = defFor(f.key);
        let middle: ReactNode = null;
        if (f.key === "van3sat") {
          middle = <span>β/γ now {resting} · <i>cals3</i> 0.3 · <i>gsl8</i> 1.2</span>;
        }
        return (
          <FeaturedParam
            key={f.key}
            def={def}
            label={f.label}
            ends={f.ends}
            middle={middle}
            value={params[def.key]}
            baseline={baseline[def.key]}
            onSet={(v) => setOne(def, v)}
          />
        );
      })}

      {showAll && (
        <div id="all-values" className="all-values">
          <div className="button-row">
            <button type="button" className="btn" disabled={!anyChanged} onClick={() => onChange({ ...baseline })}>
              Reset all to this experiment's values
            </button>
            <button type="button" className="btn" onClick={() => void copyToml()}>Copy as params.toml</button>
            <span className="copied small" role="status">
              {copied === "yes" ? "Copied" : copied === "failed" ? "Could not copy" : ""}
            </span>
          </div>

          {ALL_GROUPS.map((group) => {
            const defs = PARAM_DEFS.filter((d) => d.group === group);
            if (defs.length === 0) return null;
            return (
              <div key={group} className="param-group">
                <h3 className="group-title">{GROUP_LABELS[group]}</h3>
                {defs.map((def) => (
                  <ParamRow
                    key={def.key}
                    def={def}
                    value={params[def.key]}
                    baseline={baseline[def.key]}
                    slider={def.main}
                    onSet={(v) => setOne(def, v)}
                  />
                ))}
                {group === "pd" && (
                  <p className="derived">
                    Resting plasmodesmata level β/γ = <span className="num-text">{resting}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface FeaturedParamProps {
  def: ParamDef;
  label: string;
  ends?: [string, string];
  middle?: ReactNode;
  value: number;
  baseline: number;
  onSet(value: number): void;
}

/** One of the few values shown up front: label, typed value, slider, then a "was X / Reset" line when changed. */
function FeaturedParam({ def, label, ends, middle, value, baseline, onSet }: FeaturedParamProps) {
  const changed = value !== baseline;
  const sliderId = `feat-${def.key}-slider`;
  const numberId = `feat-${def.key}`;
  const helpId = `feat-${def.key}-help`;
  return (
    <div className="fp">
      <div className="fp-head">
        <label className="fp-label" htmlFor={sliderId}>{label}</label>
        <label className="sr-only" htmlFor={numberId}>{label}, value</label>
        <NumberField id={numberId} className="num-fp" value={value} onChange={onSet} min={def.min < 0 ? -Infinity : 0} />
      </div>
      <input
        id={sliderId}
        className="slider"
        type="range"
        min={0}
        max={SLIDER_STEPS}
        step={1}
        aria-describedby={helpId}
        value={valueToPosition(def, value)}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onSet(positionToValue(def, Number(e.target.value)))}
      />
      <span id={helpId} className="sr-only">{def.help}</span>
      {(ends || middle) && (
        <div className="fp-ends">
          <span>{ends?.[0]}</span>
          {middle ? <span>{middle}</span> : null}
          <span>{ends?.[1]}</span>
        </div>
      )}
      {changed && (
        <div className="fp-changed">
          <span className="muted">was {sig(baseline, 4)}</span>
          <button type="button" className="link-btn" onClick={() => onSet(baseline)}>Reset</button>
        </div>
      )}
    </div>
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
    <div className="param">
      <div className="param-head">
        {changed && <span className="changed-mark" title="Changed from the experiment's value" />}
        <label className="param-label" htmlFor={slider ? sliderId : numberId}>{def.label}</label>
        <span className="code">
          {def.symbol ? `${def.symbol} · ` : ""}{def.key}
        </span>
      </div>
      <p className="help">{def.help}</p>
      <div className={slider ? "param-control" : "param-control no-slider"}>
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
      </div>
      {changed && (
        <div className="fp-changed">
          <span className="muted">was {sig(baseline, 4)}</span>
          <button type="button" className="link-btn" onClick={() => onSet(baseline)}>Reset</button>
        </div>
      )}
    </div>
  );
}
