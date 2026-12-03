import { EXPERIMENTS, type Experiment } from "../app/experiments";

interface ExperimentListProps {
  selectedId: string;
  onSelect(experiment: Experiment): void;
}

const GROUPS: { group: Experiment["group"]; title: string }[] = [
  { group: "paper", title: "From the paper" },
  { group: "other", title: "Other set-ups" },
];

export function ExperimentList({ selectedId, onSelect }: ExperimentListProps) {
  return (
    <section className="section" aria-labelledby="experiments-heading">
      <h2 id="experiments-heading">Experiment</h2>
      <div role="radiogroup" aria-labelledby="experiments-heading">
        {GROUPS.map(({ group, title }) => (
          <div key={group} className="exp-group">
            <h3 className="group-title">{title}</h3>
            <ul className="exp-list">
              {EXPERIMENTS.filter((e) => e.group === group).map((e) => {
                const selected = e.id === selectedId;
                return (
                  <li key={e.id} className={selected ? "exp-row is-selected" : "exp-row"}>
                    <input
                      className="exp-radio"
                      type="radio"
                      name="experiment"
                      id={`experiment-${e.id}`}
                      checked={selected}
                      onChange={() => onSelect(e)}
                    />
                    <label className="exp-label" htmlFor={`experiment-${e.id}`}>
                      <span className="exp-name">{e.label}</span>
                      <span className="exp-figure">{e.figure}</span>
                    </label>
                    {selected && <p className="exp-note">{e.note}</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
