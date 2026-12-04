import { useEffect, type ChangeEvent } from "react";
import { formatTime } from "../app/experiments";

const SPEEDS: { value: number; label: string }[] = [
  { value: 60, label: "1 min/s" },
  { value: 300, label: "5 min/s" },
  { value: 900, label: "15 min/s" },
  { value: Infinity, label: "Maximum" },
];

interface RunBarProps {
  running: boolean;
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

const ICON = { width: 12, height: 12, viewBox: "0 0 12 12", "aria-hidden": true, focusable: false } as const;

/** Run controls in the toolbar: play or pause, restart, step, speed, and where to stop. */
export function RunBar(props: RunBarProps) {
  const { running, speed, stopAt, suggestedStop, disabled } = props;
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

  return (
    <div className="tb-group" role="group" aria-label="Run">
      <button type="button" className="btn btn-play" onClick={props.onPlayPause} disabled={disabled} title="Play or pause (Space)">
        {running ? (
          <svg {...ICON}><rect x="2" y="1" width="3" height="10" fill="currentColor" /><rect x="7" y="1" width="3" height="10" fill="currentColor" /></svg>
        ) : (
          <svg {...ICON}><path d="M2.5 1 L10.5 6 L2.5 11 Z" fill="currentColor" /></svg>
        )}
        {running ? "Pause" : "Play"}
      </button>
      <button type="button" className="btn" onClick={props.onRestart} disabled={disabled} title="Back to time 0 with the current values">
        <svg {...ICON}><rect x="1.5" y="1" width="2" height="10" fill="currentColor" /><path d="M10.5 1 L4.5 6 L10.5 11 Z" fill="currentColor" /></svg>
        Restart
      </button>
      <button type="button" className="btn" onClick={props.onStep} disabled={disabled} title="Advance 10 simulated minutes, then pause">
        <svg {...ICON}><path d="M1.5 1 L7.5 6 L1.5 11 Z" fill="currentColor" /><rect x="8.5" y="1" width="2" height="10" fill="currentColor" /></svg>
        Step
      </button>
      <label htmlFor="speed-select" className="tb-label">Speed</label>
      <select
        id="speed-select"
        className="select"
        value={String(speed)}
        title="Simulated time per real second"
        onChange={(e: ChangeEvent<HTMLSelectElement>) => props.onSpeed(Number(e.target.value))}
      >
        {SPEEDS.map((s) => (
          <option key={s.label} value={String(s.value)}>{s.label}</option>
        ))}
      </select>
      <label className="check" htmlFor="stop-at" title="Pause when the run reaches this time">
        <input
          id="stop-at"
          type="checkbox"
          checked={stopAt !== null}
          onChange={(e) => props.onStopAt(e.target.checked ? suggestedStop : null)}
        />
        Stop at {formatTime(suggestedStop)}
      </label>
    </div>
  );
}
