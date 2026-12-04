import type { ChangeEvent, ReactNode } from "react";
import { EXPERIMENTS, formatTime, type Experiment } from "../app/experiments";

interface ExperimentListProps {
  selectedId: string;
  onSelect(experiment: Experiment): void;
  /** Shown inside "Another leaf, or draw one" (the leaf picker). */
  children?: ReactNode;
}

const GROUPS: { key: Experiment["group"]; label: string }[] = [
  { key: "paper", label: "From the paper" },
  { key: "other", label: "Growth and other tools" },
];

/** One list of every experiment, then what the chosen one is expected to show. */
export function ExperimentList({ selectedId, onSelect, children }: ExperimentListProps) {
  const chosen = EXPERIMENTS.find((e) => e.id === selectedId);

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = EXPERIMENTS.find((e) => e.id === event.target.value);
    if (next) onSelect(next);
  }

  return (
    <section className="step" aria-labelledby="experiments-heading">
      <h2 id="experiments-heading"><label htmlFor="experiment-select">Experiment</label></h2>
      <select id="experiment-select" className="select select-wide" value={selectedId} onChange={handleChange}>
        {GROUPS.map((g) => (
          <optgroup key={g.key} label={g.label}>
            {EXPERIMENTS.filter((e) => e.group === g.key).map((e) => (
              <option key={e.id} value={e.id}>{e.label}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {chosen && (
        <div className="exp-note" aria-live="polite">
          <p className="exp-source">{chosen.figure} · suggested run {formatTime(chosen.runFor)}</p>
          <p>{chosen.note}</p>
        </div>
      )}
      <details className="more">
        <summary>Another leaf, or draw one</summary>
        <div className="more-body">{children}</div>
      </details>
    </section>
  );
}
