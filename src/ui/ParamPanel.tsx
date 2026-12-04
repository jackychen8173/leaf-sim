import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { paramsToToml } from "../app/exportData";
import { GRASS_ZONES_DEFAULT, type GrassZones, type GrowthShape } from "../app/protocol";
import { GROUP_LABELS, PARAM_DEFS, type ParamDef, type ParamGroup, type Params } from "../core/params";
import { Dialog } from "./Dialog";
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
  growth?: {
    value: number;
    onChange(value: number): void;
    /** The growing semicircle only: how its outline is formed. Changing it restarts the leaf. */
    shape?: { value: GrowthShape; onChange(value: GrowthShape): void };
    /** The growing corn-style leaf only: its zones. Changes apply while it runs. */
    grass?: { value: GrassZones; onChange(value: GrassZones): void };
  };
}

function growthDef(key: string, def: number, label: string, help: string, min: number, max: number): ParamDef {
  return { key: key as ParamDef["key"], def, symbol: "", label, help, group: "options", min, max, main: true, log: false };
}

const GRASS_DEFS: { field: keyof GrassZones; def: ParamDef }[] = [
  { field: "division", def: growthDef("grass_division", GRASS_ZONES_DEFAULT.division, "Division zone length",
    "How far from the leaf base cells keep enlarging and dividing, in cell widths.", 0.5, 12) },
  { field: "elongation", def: growthDef("grass_elongation", GRASS_ZONES_DEFAULT.elongation, "Elongation zone length",
    "Length of the zone above the division zone where cells enlarge without dividing, in cell widths.", 0, 16) },
  { field: "matureSize", def: growthDef("grass_mature", GRASS_ZONES_DEFAULT.matureSize, "Mature cell size",
    "A cell stops enlarging at this many times the starting cell size.", 1, 8) },
];

const SHAPES: { value: GrowthShape; label: string; help: string }[] = [
  { value: "round", label: "Held round", help: "Every cell enlarges evenly and the edge is kept on a half-circle." },
  { value: "free", label: "Free edge", help: "Every cell enlarges evenly; the edge takes whatever shape the cells give it." },
  { value: "margin", label: "Margin growth", help: "Only cells on the margin enlarge, as in VirtualLeaf's PATPD model; the edge is free and tends to form lobes." },
];

const GROWTH_DEF: ParamDef = {
  key: "growth_scale" as ParamDef["key"],
  def: 1,
  symbol: "×",
  label: "Growth speed",
  help: "Multiplies how fast cells enlarge. 1 = the model's own rates.",
  group: "options",
  min: 0.25,
  max: 8,
  main: true,
  log: true,
};

/** The parameter table: the main values, with every value in the "All values" window. */
export function ParamPanel({ params, baseline, onChange, growth }: ParamPanelProps) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const changedCount = PARAM_DEFS.filter((d) => params[d.key] !== baseline[d.key]).length;
  const grassChanged = growth?.grass !== undefined && GRASS_DEFS.some(({ field, def }) => growth.grass!.value[field] !== def.def);
  const anyChanged = changedCount > 0 || (growth !== undefined && growth.value !== 1) || grassChanged;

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

  function resetAll() {
    onChange({ ...baseline });
    growth?.onChange(1);
    growth?.grass?.onChange(GRASS_ZONES_DEFAULT);
  }

  const beta = params.van3sat;
  const gamma = params.k2van3;
  const resting = gamma > 0 ? (beta / gamma).toFixed(2) : "n/a";

  return (
    <section className="params" aria-labelledby="params-heading">
      <div className="panel-head">
        <h2 id="params-heading">Parameters</h2>
        <span className="spacer" />
        <button type="button" className="btn btn-small" onClick={() => setShowAll(true)}>All values…</button>
        <button type="button" className="btn btn-small" disabled={!anyChanged} onClick={resetAll}>Reset</button>
      </div>

      <div className="ptable">
        <div className="prow phead" aria-hidden="true">
          <span>Symbol</span><span>Parameter</span><span className="pnum">Value</span><span className="pnum">Start</span>
        </div>

        {growth && (
          <>
            <h3 className="pgroup">Growth</h3>
            <ParamRow def={GROWTH_DEF} value={growth.value} baseline={1} onSet={(v) => growth.onChange(v > 0 ? v : 1)} />
            {growth.grass && GRASS_DEFS.map(({ field, def }) => (
              <ParamRow
                key={field}
                def={def}
                value={growth.grass!.value[field]}
                baseline={def.def}
                onSet={(v) => growth.grass!.onChange({ ...growth.grass!.value, [field]: Math.min(Math.max(v, def.min), 50) })}
              />
            ))}
            {growth.shape && (
              <div className="pitem">
                <div className="prow prow-select">
                  <span className="psym" />
                  <label className="pname" htmlFor="growth-shape" title="Changing this starts the leaf again from time 0.">Outline</label>
                  <select
                    id="growth-shape"
                    className="select"
                    value={growth.shape.value}
                    onChange={(e) => growth.shape?.onChange(e.target.value as GrowthShape)}
                  >
                    {SHAPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>
                <div className="pmore">
                  <p>{SHAPES.find((s) => s.value === growth.shape?.value)?.help} Changing it starts the leaf again.</p>
                </div>
              </div>
            )}
          </>
        )}

        {MAIN_GROUPS.map((group) => (
          <div key={group}>
            <h3 className="pgroup">
              {GROUP_LABELS[group]}
              {group === "pd" && <span className="pderived">β/γ = {resting}</span>}
            </h3>
            {PARAM_DEFS.filter((d) => d.group === group && d.main).map((def) => (
              <ParamRow key={def.key} def={def} value={params[def.key]} baseline={baseline[def.key]} onSet={(v) => setOne(def, v)} />
            ))}
          </div>
        ))}
      </div>

      {/* Every parameter in one window, laid out like VirtualLeaf's parameter dialog. Changes apply at once. */}
      <Dialog
        open={showAll}
        onClose={() => setShowAll(false)}
        title={changedCount === 0 ? "All values" : `All values (${changedCount} changed)`}
        size="wide"
        actions={
          <>
            <button type="button" className="btn" disabled={!anyChanged} onClick={resetAll}>Reset all</button>
            <button type="button" className="btn" onClick={() => void copyToml()}>Copy as params.toml</button>
            <span className="copied small" role="status">
              {copied === "yes" ? "Copied" : copied === "failed" ? "Could not copy" : ""}
            </span>
          </>
        }
      >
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
                    <div key={def.key} className={changed ? "values-row changed" : "values-row"}>
                      <label htmlFor={id} title={def.help}>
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
      </Dialog>
    </section>
  );
}

interface ParamRowProps {
  def: ParamDef;
  value: number;
  baseline: number;
  onSet(value: number): void;
}

/** One table row: symbol, name, value, starting value. A slider and the explanation open under the row in use. */
function ParamRow({ def, value, baseline, onSet }: ParamRowProps) {
  const changed = value !== baseline;
  const numberId = `param-${def.key}`;
  const sliderId = `param-${def.key}-slider`;

  return (
    <div className={changed ? "pitem changed" : "pitem"}>
      <div className="prow">
        <span className="psym">{def.symbol ?? ""}</span>
        <label className="pname" htmlFor={numberId} title={PARAM_DEFS.includes(def) ? `${def.help} (${def.key})` : def.help}>{def.label}</label>
        {/* Any finite number >= 0; the one parameter whose range starts below 0 accepts negatives too. */}
        <NumberField id={numberId} value={value} onChange={onSet} min={def.min < 0 ? -Infinity : 0} />
        {changed ? (
          <button type="button" className="pstart" title="Put the starting value back" onClick={() => onSet(baseline)}>
            {sig(baseline, 4)}
          </button>
        ) : (
          <span className="pstart">{sig(baseline, 4)}</span>
        )}
      </div>
      {/* Shown only for the row being worked on (see .pitem:focus-within). */}
      <div className="pmore">
        <label className="sr-only" htmlFor={sliderId}>{def.label}, slider</label>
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
        <p>{def.help} <span className="code">{PARAM_DEFS.includes(def) ? def.key : ""}</span></p>
      </div>
    </div>
  );
}
