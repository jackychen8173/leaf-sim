import type { ReactNode } from "react";
import { EXPERIMENTS, type Experiment } from "../app/experiments";

interface ExperimentListProps {
  selectedId: string;
  onSelect(experiment: Experiment): void;
  /** Shown inside "More experiments and leaves", under the extra experiments (the leaf picker). */
  children?: ReactNode;
}

/** The six experiments shown first, with the short names used on the buttons. */
const FIRST_SIX: { id: string; name: ReactNode }[] = [
  { id: "normal", name: "Normal leaf" },
  { id: "npa-moderate", name: "With NPA" },
  { id: "pd-only", name: "No PIN transport" },
  { id: "cals3", name: <i>cals3</i> },
  { id: "gsl8", name: <i>gsl8</i> },
  { id: "growing", name: "Growing leaf" },
  { id: "growing-halfdisc", name: "Growing semicircle" },
  { id: "iaa", name: "Added auxin at the tip" },
];

const FIRST_IDS = new Set(FIRST_SIX.map((e) => e.id));

export function ExperimentList({ selectedId, onSelect, children }: ExperimentListProps) {
  const chosen = EXPERIMENTS.find((e) => e.id === selectedId);
  const first = FIRST_SIX.flatMap((f) => {
    const experiment = EXPERIMENTS.find((e) => e.id === f.id);
    return experiment ? [{ experiment, name: f.name }] : [];
  });
  const others = EXPERIMENTS.filter((e) => !FIRST_IDS.has(e.id));

  function button(experiment: Experiment, name: ReactNode) {
    const selected = experiment.id === selectedId;
    return (
      <button
        key={experiment.id}
        type="button"
        className="btn choice"
        aria-pressed={selected}
        onClick={() => onSelect(experiment)}
      >
        {name}
      </button>
    );
  }

  return (
    <section className="step" aria-labelledby="experiments-heading">
      <h2 id="experiments-heading">1. Choose a leaf experiment</h2>
      <div className="choices" role="group" aria-labelledby="experiments-heading">
        {first.map(({ experiment, name }) => button(experiment, name))}
      </div>
      {chosen && <p className="exp-note" aria-live="polite">{chosen.figure}. {chosen.note}</p>}
      <details className="more">
        <summary>More experiments and leaves</summary>
        <div className="more-body">
          <div className="choices" role="group" aria-label="More experiments">
            {others.map((e) => button(e, e.label))}
          </div>
          {children}
        </div>
      </details>
    </section>
  );
}
