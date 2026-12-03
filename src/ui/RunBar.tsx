import { useEffect, type ChangeEvent, type ReactNode } from "react";
import { formatTime } from "../app/experiments";

const SPEEDS: { value: number; label: string }[] = [
  { value: 60, label: "1 min per second" },
  { value: 300, label: "5 min per second" },
  { value: 900, label: "15 min per second" },
  { value: Infinity, label: "As fast as possible" },
];

interface RunBarProps {
  running: boolean;
  rate: number;
  speed: number;
  /** Where the run stops by itself, in simulated seconds, or null for never. */
  stopAt: number | null;
  /** The stop time the chosen experiment suggests. */
  suggestedStop: number;
  disabled: boolean;
  onPlayPause(): void;
  onStep(): void;
  onRestart(): void;
  onSpeed(speed: number): void;
  onStopAt(stopAt: number | null): void;
  /** Shown under the controls (the "Save and share" part). */
  children?: ReactNode;
}

export function RunBar(props: RunBarProps) {
  const { running, rate, speed, stopAt, suggestedStop, disabled } = props;
  const { onPlayPause } = props;

  // Space plays and pauses, unless the user is typing or on a control that uses Space itself.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.code !== "Space" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "SUMMARY" || target.isContentEditable) return;
      }
      event.preventDefault();
      if (!disabled) onPlayPause();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPlayPause, disabled]);

  const slow = running && (speed === Infinity || rate < 0.8 * speed);

  return (
    <section className="step step-run" aria-labelledby="run-heading">
      <div className="step-head">
        <h2 id="run-heading">3. Watch it run</h2>
        <p className="run-note muted" role="status">
          {slow ? `running at about ${formatTime(rate)} per second` : ""}
        </p>
      </div>
      <div className="run-row">
        <button type="button" className="btn btn-play" onClick={props.onPlayPause} disabled={disabled}>
          {running ? "Pause" : "Play"}
        </button>
        <button type="button" className="btn" onClick={props.onRestart} disabled={disabled}>Start again</button>
        <button type="button" className="btn" onClick={props.onStep} disabled={disabled}>Step 10 min</button>
      </div>
      <div className="run-row run-sub">
        <div className="inline-field">
          <label htmlFor="speed-select">Speed</label>
          <select
            id="speed-select"
            className="select"
            value={String(speed)}
            onChange={(e: ChangeEvent<HTMLSelectElement>) => props.onSpeed(Number(e.target.value))}
          >
            {SPEEDS.map((s) => (
              <option key={s.label} value={String(s.value)}>{s.label}</option>
            ))}
          </select>
        </div>
        <label className="check" htmlFor="stop-at">
          <input
            id="stop-at"
            type="checkbox"
            checked={stopAt !== null}
            onChange={(e) => props.onStopAt(e.target.checked ? suggestedStop : null)}
          />
          Stop at {formatTime(suggestedStop)}
        </label>
      </div>
      {props.children}
    </section>
  );
}
