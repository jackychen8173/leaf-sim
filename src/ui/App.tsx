import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SideResizer, loadSideWidth } from "./SideResizer";
import { EXPERIMENTS, LEAVES, experimentParams, loadLeaf, type Experiment, type LoadedLeaf } from "../app/experiments";
import { decodeShare, diffParams, diffView, encodeShare, type SharedState } from "../app/share";
import { defaultParams, type Params } from "../core/params";
import { ExperimentList } from "./ExperimentList";
import { Inspector } from "./Inspector";
import { LeafCanvas } from "./LeafCanvas";
import { LeafPicker } from "./LeafPicker";
import { ParamPanel } from "./ParamPanel";
import { RunBar } from "./RunBar";
import { SavePanel, type SnapshotDraft } from "./SavePanel";
import { SnapshotStrip, type Snapshot } from "./SnapshotStrip";
import { ViewPanel } from "./ViewPanel";
import { clockText, errorMessage } from "./format";
import { DEFAULT_VIEW, type Picked, type ViewOptions } from "./types";
import { useEngine } from "./useEngine";

const FIRST_EXPERIMENT = "normal";
const DEFAULT_SPEED = 300;
const MAX_SNAPSHOTS = 4;
/** The page address is rewritten this long after the last change. */
const HASH_DELAY_MS = 300;

function findExperiment(id: string): Experiment {
  return EXPERIMENTS.find((e) => e.id === id) ?? EXPERIMENTS[0];
}

export function App() {
  const { engine, running, rate, time, error, clearError, cellCount } = useEngine();

  // A shared link in the page address, read once at the start.
  const [initialShare] = useState<SharedState | null>(() => decodeShare(window.location.hash));
  const firstExperimentId = initialShare?.experiment ?? FIRST_EXPERIMENT;

  const [experimentId, setExperimentId] = useState(firstExperimentId);
  const [leafId, setLeafId] = useState(() => initialShare?.leaf || findExperiment(firstExperimentId).leaf);
  const [fileName, setFileName] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<LoadedLeaf | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [params, setParams] = useState<Params>(defaultParams);
  const [baseline, setBaseline] = useState<Params>(defaultParams);
  /** The values the chosen experiment starts with (unlike `baseline`, not replaced by a leaf file the user opens). */
  const [experimentStart, setExperimentStart] = useState<Params>(defaultParams);
  const [view, setView] = useState<ViewOptions>(() => ({ ...DEFAULT_VIEW, ...initialShare?.view }));
  const [picked, setPicked] = useState<Picked>(null);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  /** Growing leaves: how many times faster than the model's own rates the cells enlarge. */
  const [growthScale, setGrowthScale] = useState(1);
  const [stopAt, setStopAt] = useState<number | null>(findExperiment(firstExperimentId).runFor);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const nextSnapshotId = useRef(1);
  /** Width the user dragged the controls column to; null = the automatic width for the window. */
  const [sideWidth, setSideWidth] = useState<number | null>(loadSideWidth);
  const sideRef = useRef<HTMLElement>(null);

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

  /** `shared` (from a link) picks the leaf and changed values; without it the experiment's own leaf and values are used. */
  async function chooseExperiment(next: Experiment, target: NonNullable<typeof engine>, shared?: SharedState | null) {
    const previous = { experimentId, leafId };
    const wantedLeaf = shared?.leaf || next.leaf;
    setExperimentId(next.id);
    setLeafId(wantedLeaf);
    const leaf = await fetchLeaf(wantedLeaf);
    if (leaf === "stale") return;
    if (leaf === "failed") {
      // Keep showing what was on screen; the message says what went wrong.
      if (loaded) {
        setExperimentId(previous.experimentId);
        setLeafId(previous.leafId);
      }
      return;
    }
    // The experiment's starting values come from its own leaf, even when a link shows it on another leaf.
    let startLeaf = leaf;
    if (wantedLeaf !== next.leaf) {
      const token = loadCount.current;
      try {
        startLeaf = await loadLeaf(next.leaf);
      } catch {
        // Fall back to the values of the leaf being shown.
      }
      if (loadCount.current !== token) return;
    }
    const startValues = experimentParams(next, startLeaf);
    const shownValues: Params = shared ? { ...startValues, ...shared.changes } : startValues;
    setLoaded(leaf);
    setFileName(null);
    setParams(shownValues);
    setBaseline(startValues);
    setExperimentStart(startValues);
    setStopAt(next.runFor);
    setGrowthScale(1);
    setPicked(null);
    target.load(leaf.spec, shownValues);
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
    void chooseExperiment(findExperiment(firstExperimentId), engine, initialShare);
    return () => {
      loadCount.current++;
    };
  }, [engine]);

  useEffect(() => {
    engine?.setSpeed(speed);
  }, [engine, speed]);

  useEffect(() => {
    engine?.setGrowth(growthScale);
  }, [engine, growthScale]);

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

  // The page address always describes what is on screen, so it can be copied or bookmarked.
  // A leaf the user opened or drew can't be put in a link; experiment and values still are.
  const leafShareable = fileName === null && LEAVES.some((l) => l.id === leafId);
  const shareText = useMemo(
    () => encodeShare({
      experiment: experimentId,
      leaf: leafShareable ? leafId : "",
      changes: diffParams(params, experimentStart),
      view: diffView(view),
    }),
    [experimentId, leafId, leafShareable, params, experimentStart, view],
  );

  useEffect(() => {
    if (!loaded) return; // until the first leaf is up, params are not the real values yet
    const timer = window.setTimeout(() => {
      try {
        window.history.replaceState(null, "", `#${shareText}`);
      } catch {
        // Some embedded pages do not allow changing the address; the link is just not kept up to date.
      }
    }, HASH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [loaded, shareText]);

  function keepSnapshot(draft: SnapshotDraft) {
    const id = nextSnapshotId.current++;
    setSnapshots((list) => (list.length >= MAX_SNAPSHOTS ? list : [...list, { id, ...draft }]));
  }

  const ready = engine !== null && loaded !== null;
  const spec = loaded?.spec;
  const grows = spec !== undefined && (spec.kind === "halfDisc" || (spec.kind === "vleaf" && spec.grow === true));

  return (
    <div className="app" style={sideWidth === null ? undefined : ({ "--side-w": `${sideWidth}px` } as CSSProperties)}>
      <section className="side" aria-label="Controls" ref={sideRef}>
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
          <p className="lede">Choose, change, then press Play under the leaf. Nothing here can break anything.</p>
        </header>
        <div className="side-scroll">
        <ExperimentList
          selectedId={experimentId}
          onSelect={(next) => { if (engine) void chooseExperiment(next, engine); }}
        >
          <LeafPicker
            leafId={leafId}
            fileName={fileName}
            onChooseLeaf={(id) => void chooseLeaf(id)}
            onOpenFile={openFile}
          />
        </ExperimentList>
        <ParamPanel
          params={params}
          baseline={baseline}
          onChange={changeParams}
          growth={grows ? { value: growthScale, onChange: setGrowthScale } : undefined}
        />
        <SavePanel
          engine={engine}
          experiment={experiment}
          fileName={fileName}
          params={params}
          baseline={baseline}
          shareText={shareText}
          leafShareable={leafShareable}
          ready={ready}
          snapshotCount={snapshots.length}
          maxSnapshots={MAX_SNAPSHOTS}
          onKeepSnapshot={keepSnapshot}
        />
        </div>
      </section>

      <SideResizer measure={() => sideRef.current?.getBoundingClientRect().width ?? 480} onChange={setSideWidth} />

      <section className="stage" aria-label="Leaf">
        <div className="stage-head">
          <p>{fileName ? `${fileName} · ${cellCount} cells` : `${experiment.label} · ${cellCount} cells`}</p>
          <p className="clock"><span className="sr-only">Simulated time: </span>{clockText(time)}</p>
        </div>
        <div className="leaf-area">
          {ready ? (
            <LeafCanvas engine={engine} view={view} picked={picked} onPick={setPicked} />
          ) : (
            <p className="leaf-message">{loadError ?? "Loading leaf…"}</p>
          )}
          {ready && loading && <p className="leaf-message leaf-message-over">Loading leaf…</p>}
          <Inspector engine={engine} picked={picked} onClose={() => setPicked(null)} />
        </div>
        <div className="stage-foot">
          <RunBar
            running={running}
            rate={rate}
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
          <ViewPanel engine={engine} view={view} onChange={setView} showHint={picked === null} />
          <SnapshotStrip
            snapshots={snapshots}
            onRemove={(id) => setSnapshots((list) => list.filter((s) => s.id !== id))}
          />
        </div>
      </section>
    </div>
  );
}
