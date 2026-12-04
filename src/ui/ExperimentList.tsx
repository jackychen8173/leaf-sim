import type { ChangeEvent } from "react";
import { EXPERIMENTS, type Experiment } from "../app/experiments";

interface ExperimentListProps {
  selectedId: string;
  onSelect(experiment: Experiment): void;
}

const GROUPS: { key: Experiment["group"]; label: string }[] = [
  { key: "paper", label: "From the paper" },
  { key: "other", label: "Growth and other tools" },
];

/** The experiment list in the toolbar. What each one shows is in the About window and the list's tooltip. */
export function ExperimentList({ selectedId, onSelect }: ExperimentListProps) {
  const chosen = EXPERIMENTS.find((e) => e.id === selectedId);

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = EXPERIMENTS.find((e) => e.id === event.target.value);
    if (next) onSelect(next);
  }

  return (
    <div className="tb-group" role="group" aria-label="Experiment">
      <label htmlFor="experiment-select" className="tb-label">Experiment</label>
      <select
        id="experiment-select"
        className="select"
        value={selectedId}
        onChange={handleChange}
        title={chosen ? `${chosen.figure}. ${chosen.note}` : undefined}
      >
        {GROUPS.map((g) => (
          <optgroup key={g.key} label={g.label}>
            {EXPERIMENTS.filter((e) => e.group === g.key).map((e) => (
              <option key={e.id} value={e.id}>{e.label} ({e.figure})</option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
