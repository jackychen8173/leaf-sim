import { useCallback, useEffect, useRef, useState } from "react";
import { EXPERIMENTS, experimentParams, loadLeaf, type Experiment, type LoadedLeaf } from "../app/experiments";
import { defaultParams, type Params } from "../core/params";
import { ExperimentList } from "./ExperimentList";
import { Inspector } from "./Inspector";
import { LeafCanvas } from "./LeafCanvas";
import { LeafPicker } from "./LeafPicker";
import { ParamPanel } from "./ParamPanel";
import { RunBar } from "./RunBar";
import { ViewPanel } from "./ViewPanel";
import { errorMessage } from "./format";
import { DEFAULT_VIEW, type Picked, type ViewOptions } from "./types";
import { useEngine } from "./useEngine";

const FIRST_EXPERIMENT = "normal";
const DEFAULT_SPEED = 300;

function findExperiment(id: string): Experiment {
  return EXPERIMENTS.find((e) => e.id === id) ?? EXPERIMENTS[0];
}

export function App() {
  const { engine, running, rate, time, error, clearError, cellCount } = useEngine();

  const [experimentId, setExperimentId] = useState(FIRST_EXPERIMENT);
  const [leafId, setLeafId] = useState(() => findExperiment(FIRST_EXPERIMENT).leaf);
  const [fileName, setFileName] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedLeaf | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [params, setParams] = useState<Params>(defaultParams);
  const [baseline, setBaseline] = useState<Params>(defaultParams);
  const [view, setView] = useState<ViewOptions>(DEFAULT_VIEW);
  const [picked, setPicked] = useState<Picked>(null);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [stopAt, setStopAt] = useState<number | null>(findExperiment(FIRST_EXPERIMENT).runFor);

  // Latest values for callbacks that outlive a render (async loads, engine listener).
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const stopAtRef = useRef(stopAt);
  stopAtRef.current = stopAt;
  /** Counts loads; a load that finishes after a newer one started is dropped. */
  const loadCount = useRef(0);

  const experiment = findExperiment(experimentId);

  /** Fetch a leaf. "stale" = a newer load replaced this one; "failed" = the message is already shown. */
  async function fetchLeaf(id: string): Promise<LoadedLeaf | "stale" | "failed"> {
    const mine = ++loadCount.current;
    setLoading(true);
    setLoadError(null);
    try {
      const leaf = await loadLeaf(id);
      if (mine !== loadCount.current) return "stale";
      setLoading(false);
      return leaf;
    } catch (e) {
      if (mine !== loadCount.current) return "stale";
      setLoading(false);
      setLoadError(`Could not load the leaf. ${errorMessage(e)}`);
      return "failed";
    }
  }

  async function chooseExperiment(next: Experiment, target: NonNullable<typeof engine>) {
    const previous = { experimentId, leafId };
    setExperimentId(next.id);
    setLeafId(next.leaf);
    const leaf = await fetchLeaf(next.leaf);
    if (leaf === "stale") return;
    if (leaf === "failed") {
      // Keep showing what was on screen; the message says what went wrong.
      if (loaded) {
        setExperimentId(previous.experimentId);
        setLeafId(previous.leafId);
      }
      return;
    }
    const startValues = experimentParams(next, leaf);
    setLoaded(leaf);
    setFileName(null);
    setParams(startValues);
    setBaseline(startValues);
    setStopAt(next.runFor);
    setPicked(null);
    target.load(leaf.spec, startValues);
  }

  async function chooseLeaf(id: string) {
    if (!engine) return;
    const previousLeafId = leafId;
    setLeafId(id);
    const leaf = await fetchLeaf(id);
    if (leaf === "stale") return;
    if (leaf === "failed") {
      setLeafId(previousLeafId);
      return;
    }
    setLoaded(leaf);
    setFileName(null);
    setPicked(null);
    // The current slider values carry over to the new leaf.
    engine.load(leaf.spec, paramsRef.current);
  }

  function openFile(name: string, leaf: LoadedLeaf) {
    if (!engine) return;
    loadCount.current++; // drop any leaf still being fetched
    setLoading(false);
    setLoadError(null);
    const startValues = leaf.fileParams ?? paramsRef.current;
    setLoaded(leaf);
    setFileName(name);
    setParams(startValues);
    setBaseline(startValues);
    setPicked(null);
    engine.load(leaf.spec, startValues);
  }

  function changeParams(next: Params) {
    setParams(next);
    engine?.setParams(next);
  }

  const restart = useCallback(() => {
    if (engine && loaded) engine.load(loaded.spec, paramsRef.current);
  }, [engine, loaded]);

  const playPause = useCallback(() => {
    if (!engine) return;
    if (engine.running) engine.pause();
    else engine.play();
  }, [engine]);

  // Load the first experiment once the engine exists.
  useEffect(() => {
    if (!engine) return;
    void chooseExperiment(findExperiment(FIRST_EXPERIMENT), engine);
    return () => {
      loadCount.current++;
    };
  }, [engine]);

  useEffect(() => {
    engine?.setSpeed(speed);
  }, [engine, speed]);

  // Pause when the run reaches the stop time (only when it passes it while running).
  useEffect(() => {
    if (!engine) return;
    let previous = -1;
    return engine.listen({
      geometry(geometry) {
        if (geometry.fresh) previous = -1;
      },
      frame(frame) {
        const stop = stopAtRef.current;
        if (stop !== null && engine.running && previous < stop && frame.time >= stop) engine.pause();
        previous = frame.time;
      },
    });
  }, [engine]);

  const ready = engine !== null && loaded !== null;

  return (
    <div className="app">
      <div className="stage">
        <div className="leaf-area">
          {ready ? (
            <LeafCanvas engine={engine} view={view} picked={picked} onPick={setPicked} />
          ) : (
            <p className="leaf-message">{loadError ?? "Loading leaf…"}</p>
          )}
          {ready && loading && <p className="leaf-message leaf-message-over">Loading leaf…</p>}
        </div>
        <RunBar
          running={running}
          time={time}
          rate={rate}
          cellCount={cellCount}
          speed={speed}
          stopAt={stopAt}
          suggestedStop={experiment.runFor}
          disabled={!ready}
          onPlayPause={playPause}
          onStep={() => engine?.step(600)}
          onRestart={restart}
          onSpeed={setSpeed}
          onStopAt={setStopAt}
        />
        <ViewPanel engine={engine} view={view} onChange={setView} />
      </div>

      <aside className="side">
        {error && (
          <div className="notice" role="alert">
            <p>{error}</p>
            <div className="button-row">
              <button type="button" className="btn" onClick={() => { clearError(); restart(); }}>Restart</button>
              <button type="button" className="btn" onClick={clearError}>Dismiss</button>
            </div>
          </div>
        )}
        {loadError && (
          <div className="notice" role="alert">
            <p>{loadError}</p>
            <div className="button-row">
              {engine && !loaded && (
                <button type="button" className="btn" onClick={() => void chooseExperiment(experiment, engine)}>Try again</button>
              )}
              <button type="button" className="btn" onClick={() => setLoadError(null)}>Dismiss</button>
            </div>
          </div>
        )}
        <header className="side-head">
          <h1>Leaf vein simulator</h1>
          <p className="lede">Auxin, PIN and plasmodesmata in a young leaf, after Holloway, Eiriksson and Wenzel (2025).</p>
        </header>
        <ExperimentList
          selectedId={experimentId}
          onSelect={(next) => { if (engine) void chooseExperiment(next, engine); }}
        />
        <LeafPicker
          leafId={leafId}
          fileName={fileName}
          onChooseLeaf={(id) => void chooseLeaf(id)}
          onOpenFile={openFile}
        />
        <ParamPanel params={params} baseline={baseline} onChange={changeParams} />
        <Inspector engine={engine} picked={picked} />
      </aside>
    </div>
  );
}
