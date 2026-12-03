import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { LoadedLeaf } from "../app/experiments";
import { cellCentroid, boundaryFlags, type Tissue } from "../core/tissue";
import { makeCustomLeaf, nearestMarginCell, outlineFrame, type CustomLeafOptions, type OutlineFrame } from "../tissues/custom";
import "./shape-editor.css";
import { errorMessage } from "./format";
import { outlineCrossesItself, polygonArea, simplifyClosed, startShape, type Pt, type StartShape } from "./outlineTools";

/** Name the leaf picker shows for a leaf drawn in this editor. */
export const CUSTOM_LEAF_NAME = "Your own shape";

const SIZE = 520;
const MAX_OUTLINE_POINTS = 80;
const MIN_STROKE_AREA = 2500; // square pixels; smaller strokes are rejected as too small
const GRAB = 11; // how close (canvas pixels) a press must be to an outline dot to pick it up

const FONT = '"Atkinson Hyperlegible", system-ui, sans-serif';
const INK_ON_DARK = "#d5ddd7";
const AMBER = "#e2a23b";
const WALL = "#5d675f";
const MARGIN_FILL = "#171d19";

type ToolId = "source1" | "source2" | "sink" | "erase";

const TOOLS: Array<{ id: ToolId; label: string }> = [
  { id: "source1", label: "Auxin source, zone 1 (starts at once)" },
  { id: "source2", label: "Auxin source, zone 2 (starts later)" },
  { id: "sink", label: "Sink (leaf base)" },
  { id: "erase", label: "Erase" },
];

type Mark = CustomLeafOptions["marks"][number];

interface Filled {
  tissue: Tissue;
  frame: OutlineFrame;
  count: number;
  seed: number;
}

interface Message { text: string; problem: boolean }

interface ShapeEditorProps {
  onUse(leaf: LoadedLeaf): void;
  onCancel(): void;
}

export function ShapeEditor({ onUse, onCancel }: ShapeEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef<number | null>(null);

  const [outline, setOutline] = useState<Pt[] | null>(null);
  const [freehand, setFreehand] = useState(false);
  const [stroke, setStroke] = useState<Pt[] | null>(null);
  const [countText, setCountText] = useState("200");
  const [seed, setSeed] = useState(1);
  const [filled, setFilled] = useState<Filled | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [tool, setTool] = useState<ToolId>("source1");
  const [message, setMessage] = useState<Message | null>(null);
  const [cursor, setCursor] = useState(0);
  const [canvasFocused, setCanvasFocused] = useState(false);

  // Show as a modal dialog while mounted.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // ---- derived values -------------------------------------------------------------------------

  /** Margin cells in order round the leaf, for keyboard use. */
  const ringOrder = useMemo(() => {
    if (!filled) return [] as number[];
    const t = filled.tissue;
    const flags = boundaryFlags(t);
    const cents = t.cells.map((c) => cellCentroid(t, c));
    const idx: number[] = [];
    let mx = 0, my = 0;
    flags.forEach((f, i) => { if (f) { idx.push(i); mx += cents[i][0]; my += cents[i][1]; } });
    mx /= idx.length || 1; my /= idx.length || 1;
    return idx.sort((a, b) => Math.atan2(cents[a][1] - my, cents[a][0] - mx) - Math.atan2(cents[b][1] - my, cents[b][0] - mx));
  }, [filled]);

  /** Which margin cell each mark lands on (a later mark on the same cell replaces an earlier one). */
  const marked = useMemo(() => {
    const out = new Map<number, Mark>();
    if (!filled) return out;
    for (const m of marks) {
      const ci = nearestMarginCell(filled.tissue, filled.frame, m.x, m.y);
      if (ci >= 0) out.set(ci, m);
    }
    return out;
  }, [filled, marks]);

  const nSources = [...marked.values()].filter((m) => m.kind === "source").length;
  const nSinks = [...marked.values()].filter((m) => m.kind === "sink").length;
  const reason = !outline
    ? "Draw an outline first."
    : !filled
      ? "Fill the outline with cells first."
      : nSources === 0 && nSinks === 0
        ? "Mark at least one auxin source and one sink."
        : nSources === 0
          ? "Mark at least one auxin source."
          : nSinks === 0
            ? "Mark at least one sink."
            : "";

  // ---- drawing --------------------------------------------------------------------------------

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== SIZE * dpr) { canvas.width = SIZE * dpr; canvas.height = SIZE * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    const path = (pts: Pt[], close: boolean) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      if (close) ctx.closePath();
    };

    if (filled) {
      const { tissue: t, frame } = filled;
      const toCanvas = (cell: number): Pt[] => t.cells[cell].nodes.map((n) => [t.nodeX[n] / frame.k + frame.ox, t.nodeY[n] / frame.k + frame.oy] as Pt);
      const flags = boundaryFlags(t);
      ctx.lineJoin = "round";
      t.cells.forEach((_c, i) => {
        path(toCanvas(i), true);
        if (flags[i]) { ctx.fillStyle = MARGIN_FILL; ctx.fill(); }
        ctx.strokeStyle = WALL;
        ctx.lineWidth = 1;
        ctx.stroke();
      });
      for (const [ci, m] of marked) {
        const ring = toCanvas(ci);
        path(ring, true);
        if (m.kind === "source") {
          ctx.setLineDash([]);
          ctx.strokeStyle = AMBER;
          ctx.lineWidth = 2.5;
        } else {
          ctx.setLineDash([5, 3]);
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (m.kind === "source") {
          const [cx, cy] = cellCentroid(t, t.cells[ci]);
          ctx.fillStyle = AMBER;
          ctx.font = `700 12px ${FONT}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(m.zone), cx / frame.k + frame.ox, cy / frame.k + frame.oy);
        }
      }
      if (canvasFocused && ringOrder.length > 0) {
        const ci = ringOrder[Math.min(cursor, ringOrder.length - 1)];
        path(toCanvas(ci), true);
        ctx.fillStyle = "rgba(213, 221, 215, 0.28)";
        ctx.fill();
        ctx.strokeStyle = INK_ON_DARK;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (stroke) {
      path(stroke, false);
      ctx.strokeStyle = INK_ON_DARK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (outline) {
      path(outline, true);
      ctx.strokeStyle = INK_ON_DARK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = INK_ON_DARK;
      for (const [x, y] of outline) ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
    } else {
      ctx.fillStyle = "#8a948d";
      ctx.font = `15px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(freehand ? "Press here and drag round the shape." : "Choose a start shape, or draw freehand.", SIZE / 2, SIZE / 2);
    }
  }, [outline, stroke, filled, marked, freehand, canvasFocused, cursor, ringOrder]);

  // ---- changing the outline -------------------------------------------------------------------

  function setNewOutline(next: Pt[]) {
    setOutline(next);
    setFilled(null);
    setMarks([]);
    setFreehand(false);
    setStroke(null);
    setMessage(null);
  }

  function chooseStart(kind: StartShape) {
    setNewOutline(startShape(kind, SIZE / 2, SIZE / 2, SIZE));
  }

  function toggleFreehand() {
    setFreehand((on) => !on);
    setStroke(null);
    setMessage(null);
  }

  function backToOutline() {
    setFilled(null);
    setMessage(null);
  }

  function canvasPoint(event: PointerEvent<HTMLCanvasElement>): Pt {
    const rect = event.currentTarget.getBoundingClientRect();
    return [((event.clientX - rect.left) * SIZE) / rect.width, ((event.clientY - rect.top) * SIZE) / rect.height];
  }

  function applyTool(ci: number) {
    if (!filled) return;
    const [cx, cy] = cellCentroid(filled.tissue, filled.tissue.cells[ci]);
    const x = cx / filled.frame.k + filled.frame.ox, y = cy / filled.frame.k + filled.frame.oy;
    const rest = marks.filter((m) => nearestMarginCell(filled.tissue, filled.frame, m.x, m.y) !== ci);
    if (tool === "erase") setMarks(rest);
    else if (tool === "sink") setMarks([...rest, { x, y, kind: "sink", zone: 0, z: 0 }]);
    else if (tool === "source1") setMarks([...rest, { x, y, kind: "source", zone: 1, z: 0.5 }]);
    else setMarks([...rest, { x, y, kind: "source", zone: 2, z: -0.5 }]);
    setMessage(null);
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const [x, y] = canvasPoint(event);
    if (freehand && !filled) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setStroke([[x, y]]);
      setMessage(null);
    } else if (filled) {
      const t = filled.tissue;
      const flags = boundaryFlags(t);
      const mx = (x - filled.frame.ox) * filled.frame.k, my = (y - filled.frame.oy) * filled.frame.k;
      const hit = t.cells.findIndex((c) => pointInCell(t, c.nodes, mx, my));
      if (hit < 0) return;
      if (!flags[hit]) { setMessage({ text: "Only cells on the edge of the leaf can be marked.", problem: false }); return; }
      const at = ringOrder.indexOf(hit);
      if (at >= 0) setCursor(at);
      applyTool(hit);
    } else if (outline) {
      let best = -1, bestD = GRAB;
      outline.forEach(([px, py], i) => {
        const d = Math.hypot(px - x, py - y);
        if (d <= bestD) { bestD = d; best = i; }
      });
      if (best >= 0) {
        dragging.current = best;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const [x, y] = canvasPoint(event);
    if (stroke) {
      const last = stroke[stroke.length - 1];
      if (Math.hypot(last[0] - x, last[1] - y) >= 3) setStroke([...stroke, [x, y]]);
    } else if (dragging.current !== null && outline) {
      const px = Math.min(SIZE - 4, Math.max(4, x)), py = Math.min(SIZE - 4, Math.max(4, y));
      const next = outline.map((p, i) => (i === dragging.current ? ([px, py] as Pt) : p));
      if (!outlineCrossesItself(next)) setOutline(next);
    }
  }

  function onPointerUp() {
    dragging.current = null;
    if (!stroke) return;
    const raw = stroke;
    setStroke(null);
    if (raw.length < 8 || polygonArea(raw) < MIN_STROKE_AREA) {
      setMessage({ text: "That shape is too small. Draw a larger one.", problem: true });
      return;
    }
    const simple = simplifyClosed(raw, MAX_OUTLINE_POINTS);
    if (simple.length < 3 || polygonArea(simple) < MIN_STROKE_AREA) {
      setMessage({ text: "That shape is too small. Draw a larger one.", problem: true });
      return;
    }
    if (outlineCrossesItself(simple)) {
      setMessage({ text: "The line crosses itself. Draw the shape again without crossing the line.", problem: true });
      return;
    }
    setNewOutline(simple);
  }

  function onCanvasKey(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!filled || ringOrder.length === 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      setCursor((c) => (c + 1) % ringOrder.length);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((c) => (c + ringOrder.length - 1) % ringOrder.length);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      applyTool(ringOrder[Math.min(cursor, ringOrder.length - 1)]);
    }
  }

  // ---- filling --------------------------------------------------------------------------------

  function fill(nextSeed: number) {
    if (!outline) return;
    const count = Number(countText);
    if (!Number.isInteger(count) || count < 20 || count > 800) {
      setMessage({ text: "Enter a whole number of cells from 20 to 800.", problem: true });
      return;
    }
    try {
      const tissue = makeCustomLeaf({ outline, cellCount: count, seed: nextSeed, marks: [] });
      setFilled({ tissue, frame: outlineFrame(outline, count), count, seed: nextSeed });
      setSeed(nextSeed);
      setCursor(0);
      setMessage({ text: `The outline is filled with ${tissue.cells.length} cells.`, problem: false });
    } catch (e) {
      setMessage({ text: `The outline could not be filled: ${errorMessage(e)}`, problem: true });
    }
  }

  function useLeaf() {
    if (!outline || !filled || reason) return;
    onUse({
      spec: { kind: "custom", options: { outline, cellCount: filled.count, seed: filled.seed, marks } },
      fileParams: null,
    });
  }

  // ---- layout ---------------------------------------------------------------------------------

  return (
    <dialog
      ref={dialogRef}
      className="se-dialog"
      aria-labelledby="se-title"
      onCancel={(e) => { e.preventDefault(); onCancel(); }}
    >
      <div className="se-head">
        <h2 id="se-title">Draw your own leaf</h2>
      </div>
      <div className="se-body">
        <div className="se-canvas-col">
          <canvas
            ref={canvasRef}
            className={`se-canvas${freehand && !filled ? " is-drawing" : ""}`}
            width={SIZE}
            height={SIZE}
            tabIndex={filled ? 0 : -1}
            aria-label={filled ? "The leaf's cells. Use the arrow keys to move round the edge and Enter to mark the highlighted cell." : "Drawing area for the leaf outline"}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onCanvasKey}
            onFocus={() => setCanvasFocused(true)}
            onBlur={() => setCanvasFocused(false)}
          />
          <ul className="se-legend small muted">
            <li><span className="se-key se-key-source" aria-hidden="true" />Amber outline: auxin source (the number is its zone)</li>
            <li><span className="se-key se-key-sink" aria-hidden="true" />Dashed white outline: sink</li>
          </ul>
        </div>

        <div className="se-steps">
          <section className="se-step" aria-labelledby="se-step1">
            <h3 id="se-step1">1. Draw the outline</h3>
            <div className="button-row">
              <button type="button" className="btn btn-small" onClick={() => chooseStart("round")}>Round</button>
              <button type="button" className="btn btn-small" onClick={() => chooseStart("long")}>Long</button>
              <button type="button" className="btn btn-small" onClick={() => chooseStart("heart")}>Heart-shaped</button>
              <button type="button" className="btn btn-small se-toggle" aria-pressed={freehand} onClick={toggleFreehand} disabled={filled !== null}>
                Draw freehand
              </button>
            </div>
            <p className="help">
              {filled
                ? "The outline is locked while the leaf is filled."
                : freehand
                  ? "Press on the picture, drag round the shape and let go. The shape closes by itself."
                  : outline
                    ? "Drag the square dots to change the shape."
                    : "Pick a start shape, or draw your own with the mouse or a pen."}
            </p>
            {filled && (
              <button type="button" className="btn btn-small" onClick={backToOutline}>Change the outline</button>
            )}
          </section>

          <section className="se-step" aria-labelledby="se-step2">
            <h3 id="se-step2">2. Fill with cells</h3>
            <div className="button-row">
              <label htmlFor="se-count" className="inline-field">Number of cells</label>
              <input
                id="se-count"
                className="num"
                type="number"
                inputMode="numeric"
                min={20}
                max={800}
                step={1}
                value={countText}
                onChange={(e) => setCountText(e.target.value)}
              />
              <button type="button" className="btn btn-small" onClick={() => fill(seed)} disabled={!outline}>Fill</button>
              <button type="button" className="btn btn-small" onClick={() => fill(seed + 1)} disabled={!outline}>Different arrangement</button>
            </div>
            <p className="help">From 20 to 800. A leaf is easier to read with a few hundred.</p>
          </section>

          <section className="se-step" aria-labelledby="se-step3">
            <h3 id="se-step3">3. Mark the margin</h3>
            <fieldset className="se-tools" disabled={!filled}>
              <legend className="sr-only">Marking tool</legend>
              {TOOLS.map((t) => (
                <label key={t.id} className="check">
                  <input type="radio" name="se-tool" value={t.id} checked={tool === t.id} onChange={() => setTool(t.id)} />
                  {t.label}
                </label>
              ))}
            </fieldset>
            <p className="help">
              {filled
                ? "Click a cell on the edge of the leaf to mark it. With the keyboard, Tab to the picture, move round the edge with the arrow keys and press Enter."
                : "Fill the outline with cells first."}
            </p>
          </section>

          <p
            className={`se-message${message?.problem ? " problem" : ""}`}
            role={message?.problem ? "alert" : "status"}
          >
            {message?.text ?? ""}
          </p>
        </div>
      </div>
      <div className="se-foot">
        <p id="se-why" className="se-why small muted">{reason}</p>
        <button type="button" className="btn btn-primary" onClick={useLeaf} disabled={reason !== ""} aria-describedby="se-why">
          Use this leaf
        </button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </dialog>
  );
}

function pointInCell(t: Tissue, nodes: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = nodes.length - 1; i < nodes.length; j = i++) {
    const xi = t.nodeX[nodes[i]], yi = t.nodeY[nodes[i]], xj = t.nodeX[nodes[j]], yj = t.nodeY[nodes[j]];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
