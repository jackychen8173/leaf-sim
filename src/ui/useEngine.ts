// One simulation engine for the life of the page, plus the few numbers the panels need from it.
// Frames arrive many times a second; they are never kept in React state. Only throttled scalars are.

import { useCallback, useEffect, useState } from "react";
import { Engine } from "../app/engine";
import type { Frame } from "../app/protocol";

/** Panels redraw at most this often (5 times a second). */
const UPDATE_MS = 200;

export interface EngineState {
  /** null for the first moment after mounting, until the engine exists. */
  engine: Engine | null;
  running: boolean;
  /** Simulated seconds per real second actually achieved. */
  rate: number;
  /** Simulated seconds. */
  time: number;
  steps: number;
  error: string | null;
  clearError(): void;
  cellCount: number;
}

/** Calls `flush(latest)` at most once per UPDATE_MS, always delivering the last value. */
function throttled<T>(flush: (value: T) => void): { push(value: T): void; cancel(): void } {
  let latest: T | undefined;
  let has = false;
  let last = 0;
  let timer: number | undefined;
  const run = () => {
    timer = undefined;
    last = performance.now();
    if (has) {
      has = false;
      flush(latest as T);
    }
  };
  return {
    push(value: T) {
      latest = value;
      has = true;
      if (timer !== undefined) return;
      const wait = UPDATE_MS - (performance.now() - last);
      if (wait <= 0) run();
      else timer = window.setTimeout(run, wait);
    },
    cancel() {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
      has = false;
    },
  };
}

export function useEngine(): EngineState {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [running, setRunning] = useState(false);
  const [rate, setRate] = useState(0);
  const [time, setTime] = useState(0);
  const [steps, setSteps] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cellCount, setCellCount] = useState(0);

  useEffect(() => {
    // Created here, not during render, so StrictMode's second mount builds a fresh one
    // after the first has been disposed.
    const created = new Engine();
    setEngine(created);
    const frames = throttled<Frame>((frame) => {
      setTime(frame.time);
      setSteps(frame.steps);
    });
    const off = created.listen({
      geometry(geometry) {
        setCellCount(geometry.cells.length);
        // A growing leaf sends new geometry with every frame; only a newly loaded leaf restarts the clock.
        if (!geometry.fresh) return;
        frames.cancel();
        setTime(0);
        setSteps(0);
      },
      frame: (frame) => frames.push(frame),
      status(isRunning, achieved) {
        setRunning(isRunning);
        setRate(achieved);
      },
      error: (message) => setError(message),
    });
    return () => {
      off();
      frames.cancel();
      created.dispose();
      setEngine(null);
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { engine, running, rate, time, steps, error, clearError, cellCount };
}

/** A counter that goes up at most 5 times a second while frames arrive. Lets a panel re-read engine.frame. */
export function useFrameTick(engine: Engine | null): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!engine) return;
    const bump = throttled<true>(() => setTick((n) => n + 1));
    const off = engine.listen({
      geometry: () => bump.push(true),
      frame: () => bump.push(true),
    });
    return () => {
      off();
      bump.cancel();
    };
  }, [engine]);
  return tick;
}
