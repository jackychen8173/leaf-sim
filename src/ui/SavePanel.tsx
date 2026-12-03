import { useEffect, useRef, useState } from "react";
import type { Engine } from "../app/engine";
import {
  captionLines, cellsCsv, cellsFileName, changedParamTexts, dataProblem, paramsFileName, paramsToToml,
  pictureFileName, videoFileName, wallsCsv, wallsFileName,
} from "../app/exportData";
import type { Experiment } from "../app/experiments";
import type { Params } from "../core/params";
import { canvasToBlob, captionedCanvas, downloadBlob, downloadText, findLeafCanvas } from "./picture";
import "./share.css";

export interface SnapshotDraft {
  /** The leaf drawing alone, as an image address. */
  url: string;
  /** Experiment and time; then the changed values. */
  lines: string[];
}

interface SavePanelProps {
  engine: Engine | null;
  experiment: Experiment;
  /** Name of a leaf file the user opened, if any. */
  fileName: string | null;
  params: Params;
  /** The values the experiment started with. */
  baseline: Params;
  /** The text after the # in the page address for the current state. */
  shareText: string;
  /** false when the leaf is one the user opened or drew (a link can't carry it). */
  leafShareable: boolean;
  /** false until a leaf is drawn. */
  ready: boolean;
  snapshotCount: number;
  maxSnapshots: number;
  onKeepSnapshot(draft: SnapshotDraft): void;
}

const VIDEO_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined"
    && typeof HTMLCanvasElement !== "undefined"
    && typeof HTMLCanvasElement.prototype.captureStream === "function";
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

interface Recording {
  recorder: MediaRecorder;
  timer: number;
  discard: boolean;
}

export function SavePanel(props: SavePanelProps) {
  const { engine, experiment, fileName, params, baseline, shareText, leafShareable, ready } = props;
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const copyTimer = useRef<number | undefined>(undefined);
  const recordingRef = useRef<Recording | null>(null);
  const recordable = canRecord();

  // Leaving the page (or this panel) while recording: stop and throw the clip away.
  useEffect(() => () => {
    window.clearTimeout(copyTimer.current);
    const current = recordingRef.current;
    if (current) {
      current.discard = true;
      window.clearInterval(current.timer);
      if (current.recorder.state !== "inactive") current.recorder.stop();
    }
  }, []);

  /** The caption for a picture or snapshot: [experiment and time, changed values]. */
  function lines(): string[] {
    const seconds = engine?.frame?.time ?? 0;
    const label = fileName ? `${experiment.label} (leaf file ${fileName})` : experiment.label;
    return captionLines(label, seconds, changedParamTexts(params, baseline));
  }

  async function copyLink() {
    let outcome: "yes" | "failed" = "yes";
    try {
      await navigator.clipboard.writeText(`${location.origin}${location.pathname}${location.search}#${shareText}`);
    } catch {
      outcome = "failed";
    }
    setCopied(outcome);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 2000);
  }

  async function savePicture() {
    setMessage(null);
    const canvas = findLeafCanvas();
    if (!canvas) { setMessage("There is no leaf drawing to save yet."); return; }
    const blob = await canvasToBlob(captionedCanvas(canvas, lines()));
    if (!blob) { setMessage("The picture could not be made."); return; }
    downloadBlob(blob, pictureFileName(experiment.id, engine?.frame?.time ?? 0));
  }

  function keepSnapshot() {
    setMessage(null);
    const canvas = findLeafCanvas();
    if (!canvas) { setMessage("There is no leaf drawing to keep yet."); return; }
    props.onKeepSnapshot({ url: canvas.toDataURL("image/png"), lines: lines() });
  }

  function startRecording() {
    setMessage(null);
    const canvas = findLeafCanvas();
    if (!canvas || !canRecord()) { setMessage("This browser cannot record the leaf."); return; }
    try {
      const stream = canvas.captureStream(30);
      const type = VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      const fileNameForClip = videoFileName(experiment.id);
      const started = performance.now();
      const state: Recording = {
        recorder,
        discard: false,
        timer: window.setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 500),
      };
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onerror = () => {
        setMessage("The recording stopped because of an error.");
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.onstop = () => {
        window.clearInterval(state.timer);
        stream.getTracks().forEach((t) => t.stop());
        if (recordingRef.current === state) recordingRef.current = null;
        if (!state.discard) {
          setRecording(false);
          if (chunks.length > 0) downloadBlob(new Blob(chunks, { type: recorder.mimeType || "video/webm" }), fileNameForClip);
          else setMessage("Nothing was recorded.");
        }
      };
      recordingRef.current = state;
      setElapsed(0);
      setRecording(true);
      recorder.start(1000);
    } catch {
      recordingRef.current = null;
      setRecording(false);
      setMessage("This browser could not start recording.");
    }
  }

  function stopRecording() {
    const current = recordingRef.current;
    if (current && current.recorder.state !== "inactive") current.recorder.stop();
  }

  function saveTable(kind: "cells" | "walls") {
    setMessage(null);
    const geometry = engine?.geometry ?? null;
    const frame = engine?.frame ?? null;
    const problem = dataProblem(geometry, frame);
    if (problem || !geometry || !frame) { setMessage(problem ?? "There is no leaf to save yet."); return; }
    if (kind === "cells") downloadText(cellsCsv(geometry, frame), cellsFileName(experiment.id), "text/csv");
    else downloadText(wallsCsv(geometry, frame), wallsFileName(experiment.id), "text/csv");
  }

  const full = props.snapshotCount >= props.maxSnapshots;

  return (
    <details className="more">
      <summary>Save and share</summary>
      <div className="more-body">

      <div className="save-item">
        <div className="button-row">
          <button type="button" className="btn" onClick={() => void copyLink()}>Copy link</button>
          <span className="copied small" role="status">
            {copied === "yes" ? "Copied" : copied === "failed" ? "Could not copy" : ""}
          </span>
        </div>
        <p className="help">
          A link that reopens this experiment with your changed values and view.
          {!leafShareable && " Links can't carry a leaf you opened or drew yourself."}
        </p>
      </div>

      <div className="save-item">
        <button type="button" className="btn" disabled={!ready} onClick={() => void savePicture()}>Save picture</button>
        <p className="help">The leaf as shown now, with the time and any changed values written underneath (.png file).</p>
      </div>

      <div className="save-item">
        <button type="button" className="btn" disabled={!ready} onClick={keepSnapshot}>Keep a snapshot</button>
        <p className="help">
          {full
            ? `You are keeping ${props.maxSnapshots} snapshots. Remove one under the leaf to keep another.`
            : `A small copy of the leaf as shown now, kept under the drawing to compare with later runs. Up to ${props.maxSnapshots}.`}
        </p>
      </div>

      {recordable && (
        <div className="save-item">
          <div className="button-row">
            {recording ? (
              <button type="button" className="btn" onClick={stopRecording}>Stop recording</button>
            ) : (
              <button type="button" className="btn" disabled={!ready} onClick={startRecording}>Record video</button>
            )}
            <span className="small" role="status">{recording ? `Recording, ${clock(elapsed)}` : ""}</span>
          </div>
          <p className="help">Films the leaf drawing while it runs and saves a video when you stop (.webm file). Press Play first.</p>
        </div>
      )}

      <div className="save-item">
        <button type="button" className="btn" disabled={!ready} onClick={() => saveTable("cells")}>Save cell data</button>
        <p className="help">One row per cell: zone, position, auxin, PIN and precursor, for a spreadsheet (.csv file).</p>
      </div>

      <div className="save-item">
        <button type="button" className="btn" disabled={!ready} onClick={() => saveTable("walls")}>Save wall data</button>
        <p className="help">One row per wall: PIN on each side, plasmodesmata and the auxin flow between the two cells (.csv file).</p>
      </div>

      <div className="save-item">
        <button
          type="button"
          className="btn"
          onClick={() => downloadText(paramsToToml(params), paramsFileName(), "text/plain")}
        >
          Save parameters
        </button>
        <p className="help">Every parameter value as a params.toml file, to reuse in tissue-simulator.</p>
      </div>

      <p className="problem" role="status">{message ?? ""}</p>
      </div>
    </details>
  );
}
