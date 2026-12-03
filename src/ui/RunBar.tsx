import { useEffect, type ChangeEvent } from "react";
import { formatTime } from "../app/experiments";

const SPEEDS: { value: number; label: string }[] = [
  { value: 60, label: "1 min per second" },
  { value: 300, label: "5 min per second" },
  { value: 900, label: "15 min per second" },
  { value: Infinity, label: "As fast as possible" },
];

interface RunBarProps {
  running: boolean;
  time: number;
  rate: number;
  cellCount: number;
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
}

export function RunBar(props: RunBarProps) {
  const { running, time, rate, cellCount, speed, stopAt, suggestedStop, disabled } = props;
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
    <div className="runbar">
      <div className="runbar-row">
        <button type="button" className="btn btn-primary" onClick={props.onPlayPause} disabled={disabled}>
          {running ? (
            <svg className="btn-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <rect x="1.5" y="1" width="3" height="10" fill="currentColor" />
              <rect x="7.5" y="1" width="3" height="10" fill="currentColor" />
            </svg>
          ) : (
            <svg className="btn-icon" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2 1 L11 6 L2 11 Z" fill="currentColor" />
            </svg>
          )}
          {running ? "Pause" : "Play"}
        </button>
        <button type="button" className="btn" onClick={props.onStep} disabled={disabled}>Step 10 min</button>
        <button type="button" className="btn" onClick={props.onRestart} disabled={disabled}>Restart</button>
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
        <div className="time" aria-label="Simulated time">{formatTime(time)}</div>
      </div>
      <div className="runbar-row runbar-sub">
        <span className="muted small">
          {cellCount} cells
          {slow ? ` · running at about ${formatTime(rate)} per second` : ""}
        </span>
        <span className="spacer" />
        <label className="check small" htmlFor="stop-at">
          <input
            id="stop-at"
            type="checkbox"
            checked={stopAt !== null}
            onChange={(e) => props.onStopAt(e.target.checked ? suggestedStop : null)}
          />
          Stop at {formatTime(suggestedStop)}
        </label>
      </div>
    </div>
  );
}
