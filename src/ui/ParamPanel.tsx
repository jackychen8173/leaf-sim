import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { GROUP_LABELS, PARAM_DEFS, TOML_SECTIONS, type ParamDef, type ParamGroup, type Params } from "../core/params";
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

function tomlNumber(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

function toToml(params: Params): string {
  return Object.entries(TOML_SECTIONS)
    .map(([section, keys]) => `[${section}]\n${keys.map((k) => `${k} = ${tomlNumber(params[k])}`).join("\n")}`)
    .join("\n\n") + "\n";
}

interface ParamPanelProps {
  params: Params;
  /** The values the current experiment started with. */
  baseline: Params;
  onChange(next: Params): void;
}

export function ParamPanel({ params, baseline, onChange }: ParamPanelProps) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const anyChanged = PARAM_DEFS.some((d) => params[d.key] !== baseline[d.key]);

  async function copyToml() {
    let outcome: "yes" | "failed" = "yes";
    try {
      await navigator.clipboard.writeText(toToml(params));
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

  return (
    <section className="section" aria-labelledby="params-heading">
      <h2 id="params-heading">Parameters</h2>
      <div className="button-row">
        <button type="button" className="btn" disabled={!anyChanged} onClick={() => onChange({ ...baseline })}>
          Reset all to this experiment's values
        </button>
        <button type="button" className="btn" onClick={() => void copyToml()}>Copy as params.toml</button>
        <span className="copied small" role="status">
          {copied === "yes" ? "Copied" : copied === "failed" ? "Could not copy" : ""}
        </span>
      </div>

      {MAIN_GROUPS.map((group) => (
        <div key={group} className="param-group">
          <h3 className="group-title">{GROUP_LABELS[group]}</h3>
          {PARAM_DEFS.filter((d) => d.group === group && d.main).map((def) => (
            <ParamRow key={def.key} def={def} value={params[def.key]} baseline={baseline[def.key]} slider onSet={(v) => setOne(def, v)} />
          ))}
          {group === "pd" && (
            <p className="derived">
              Resting plasmodesmata level β/γ = <span className="num-text">{gamma > 0 ? (beta / gamma).toFixed(2) : "n/a"}</span>
            </p>
          )}
        </div>
      ))}

      <details className="all-params">
        <summary>All parameters</summary>
        {ALL_GROUPS.map((group) => {
          const defs = PARAM_DEFS.filter((d) => d.group === group && !d.main);
          if (defs.length === 0) return null;
          return (
            <div key={group} className="param-group">
              <h3 className="group-title">{GROUP_LABELS[group]}</h3>
              {defs.map((def) => (
                <ParamRow key={def.key} def={def} value={params[def.key]} baseline={baseline[def.key]} slider={false} onSet={(v) => setOne(def, v)} />
              ))}
            </div>
          );
        })}
      </details>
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
        <div className="param-changed small muted">
          <span>was {sig(baseline, 4)}</span>
          <button type="button" className="link-btn" onClick={() => onSet(baseline)}>Reset</button>
        </div>
      )}
    </div>
  );
}
