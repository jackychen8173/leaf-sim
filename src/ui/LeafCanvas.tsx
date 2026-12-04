// The leaf drawing: a canvas that fills its parent, redrawn from the engine's latest geometry and frame.
//
// Geometry, frames and the view transform live in refs, not React state, so a new frame costs one
// canvas redraw and no React render. The parent must give this element a size (for example
// position: relative with a fixed or flex-given height) and a background.

import { useEffect, useRef } from "react";
import { formatTime } from "../app/experiments";
import type { Frame, Geometry } from "../app/protocol";
import { drawLeaf, fitTransform, pickAt, type Transform } from "./draw";
import type { LeafCanvasProps, Picked, ViewOptions } from "./types";

const PAD = 0.06;
/** A growing leaf is first drawn in a box this many times its own size, and again each time it fills the box. */
const GROW_ROOM = 2;
const GROW_ROOM_LATER = 1.5;
/** How long a zoom-out takes, in milliseconds. */
const GLIDE_MS = 700;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 40;
const CLICK_SLOP_PX = 4;
const KEY_PAN_PX = 60;
const KEY_ZOOM = 1.25;

export function LeafCanvas({ engine, view, picked, onPick }: LeafCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<ViewOptions>(view);
  const pickedRef = useRef<Picked>(picked);
  const onPickRef = useRef(onPick);
  const requestDrawRef = useRef<() => void>(() => {});

  // Props change: remember them and redraw.
  useEffect(() => {
    viewRef.current = view;
    pickedRef.current = picked;
    onPickRef.current = onPick;
    requestDrawRef.current();
  }, [view, picked, onPick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let geometry = null as Geometry | null;
    let frame = null as Frame | null;
    let transform: Transform = { scale: 1, tx: 0, ty: 0, flipY: false };
    let fitScale = 1;
    let cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    let userMoved = false; // the user zoomed or panned since the last fit
    let needsFit = false; // geometry arrived while the canvas had no size
    let raf = 0;
    let disposed = false;
    let lastLabel = "";

    // ---- view transform -------------------------------------------------------------------
    /** The box the view was last fitted to. For a growing leaf it is larger than the leaf, so growth shows. */
    let fitBox: Geometry["bounds"] | null = null;

    let room = GROW_ROOM;
    /** Outline of a growing leaf when it was loaded (one point list per edge wall), and its width then. */
    let startOutline: Array<Array<[number, number]>> | null = null;
    let startWidth = 0;
    /** A zoom-out in progress: the view moves from `from` to `to` over GLIDE_MS. */
    let glide: { from: Transform; to: Transform; start: number } | null = null;

    const glideFrom = (from: Transform): void => {
      glide = { from, to: transform, start: performance.now() };
      transform = from;
    };

    /** Advance a zoom-out in progress. Returns true while it is still moving. */
    const stepGlide = (): boolean => {
      if (!glide) return false;
      const u = Math.min(1, (performance.now() - glide.start) / GLIDE_MS);
      const e = u * u * (3 - 2 * u);
      const { from, to } = glide;
      transform = {
        scale: from.scale + (to.scale - from.scale) * e,
        tx: from.tx + (to.tx - from.tx) * e,
        ty: from.ty + (to.ty - from.ty) * e,
        flipY: to.flipY,
      };
      if (u >= 1) { glide = null; return false; }
      return true;
    };

    /** The dashed outline of the leaf at the start, and how many times wider it is now. */
    const drawStartOutline = (): void => {
      if (!startOutline || !geometry || !viewRef.current.showStart) return;
      const t = transform;
      const sy = (y: number): number => (t.flipY ? t.ty - y * t.scale : y * t.scale + t.ty);
      ctx.save();
      ctx.strokeStyle = "rgba(236, 238, 234, 0.75)";
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let labelX = Infinity, labelY = -Infinity;
      for (const path of startOutline) {
        path.forEach(([x, y], k) => {
          const px = x * t.scale + t.tx, py = sy(y);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          if (px < labelX) labelX = px;
          if (py > labelY) labelY = py;
        });
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const ratio = startWidth > 0 ? (geometry.bounds.maxX - geometry.bounds.minX) / startWidth : 1;
      ctx.fillStyle = "rgba(236, 238, 234, 0.85)";
      ctx.font = '12px "Segoe UI", system-ui, sans-serif';
      ctx.textBaseline = "top";
      ctx.fillText(`dashed: leaf at t = 0   now ${ratio.toFixed(2)}× as wide`, labelX, labelY + 8);
      ctx.restore();
    };

    const fit = (): void => {
      if (!geometry) return;
      const b = geometry.bounds;
      if (geometry.grows) {
        // Leave room to grow into: the scale then stays fixed until the leaf reaches the edge of this box.
        const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
        const hw = room * (b.maxX - b.minX) / 2, hh = room * (b.maxY - b.minY) / 2;
        fitBox = { minX: cx - hw, maxX: cx + hw, minY: cy - hh, maxY: cy + hh };
      } else {
        fitBox = b;
      }
      refit();
    };

    /** Fit the current box to the canvas again (after a resize, or a new box). */
    const refit = (): void => {
      if (!geometry || !fitBox) return;
      if (cssW <= 0 || cssH <= 0) { needsFit = true; return; }
      transform = fitTransform(fitBox, cssW, cssH, geometry.yUp, PAD);
      fitScale = transform.scale;
      needsFit = false;
    };

    const outgrown = (b: Geometry["bounds"]): boolean =>
      !fitBox || b.minX < fitBox.minX || b.maxX > fitBox.maxX || b.minY < fitBox.minY || b.maxY > fitBox.maxY;

    /** Zoom by `factor` keeping the world point under screen (sx, sy) fixed, within the zoom limits. */
    const zoomAbout = (sx: number, sy: number, factor: number): void => {
      const target = Math.min(fitScale * MAX_ZOOM, Math.max(fitScale * MIN_ZOOM, transform.scale * factor));
      const r = target / transform.scale;
      transform = {
        scale: target,
        tx: sx - (sx - transform.tx) * r,
        ty: sy - (sy - transform.ty) * r,
        flipY: transform.flipY,
      };
    };

    const panBy = (dx: number, dy: number): void => {
      transform = { ...transform, tx: transform.tx + dx, ty: transform.ty + dy };
    };

    // ---- drawing --------------------------------------------------------------------------
    const syncBuffer = (): void => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const updateLabel = (): void => {
      const label = geometry
        ? `Leaf with ${geometry.cells.length} cells` + (frame ? ` at ${formatTime(frame.time)}` : "")
        : "Leaf, loading";
      if (label !== lastLabel) {
        lastLabel = label;
        canvas.setAttribute("aria-label", label);
      }
    };

    const render = (): void => {
      raf = 0;
      if (disposed) return;
      syncBuffer();
      const moving = stepGlide();
      drawLeaf(ctx, geometry, frame, viewRef.current, pickedRef.current, transform, { width: cssW, height: cssH });
      drawStartOutline();
      updateLabel();
      if (moving) requestDraw();
    };

    const requestDraw = (): void => {
      if (raf === 0 && !disposed) raf = requestAnimationFrame(render);
    };
    requestDrawRef.current = requestDraw;

    // ---- engine ---------------------------------------------------------------------------
    const acceptGeometry = (g: Geometry): void => {
      geometry = g;
      if (frame && frame.geometryVersion !== g.version) frame = null;
      if (g.fresh) userMoved = false;
      // A growing leaf sends new geometry all the time. The scale stays put so the leaf is seen to enlarge;
      // the view zooms out a step only when the leaf reaches the edge (unless the user has zoomed or panned).
      if (g.fresh) {
        room = GROW_ROOM;
        fit();
        // Remember the outline of a growing leaf at the start, to draw as a size reference.
        startOutline = g.grows
          ? g.walls.filter((w) => w.c2 < 0).map((w) => w.nodes.map((n) => [g.nodeX[n], g.nodeY[n]] as [number, number]))
          : null;
        startWidth = g.bounds.maxX - g.bounds.minX;
      } else if (!userMoved && outgrown(g.bounds)) {
        // The leaf has reached the edge: pull the view back smoothly, by less than the first time.
        const from = transform;
        room = GROW_ROOM_LATER;
        fit();
        glideFrom(from);
      }
    };
    if (engine.geometry) acceptGeometry(engine.geometry);
    if (engine.frame && geometry && engine.frame.geometryVersion === geometry.version) frame = engine.frame;

    const unlisten = engine.listen({
      geometry: (g) => { acceptGeometry(g); requestDraw(); },
      frame: (f) => {
        if (!geometry || f.geometryVersion !== geometry.version) return;
        frame = f;
        requestDraw();
      },
    });

    // ---- size -----------------------------------------------------------------------------
    const onResize = (w: number, h: number): void => {
      const dw = w - cssW, dh = h - cssH;
      cssW = w; cssH = h;
      if (needsFit || (geometry && !userMoved)) {
        if (fitBox) refit(); else fit();
      } else if (geometry) {
        // Keep whatever is at the centre of the view at the centre.
        panBy(dw / 2, dh / 2);
      }
      requestDraw();
    };
    const observer = new ResizeObserver((entries) => {
      const e = entries[entries.length - 1];
      if (e) onResize(e.contentRect.width, e.contentRect.height);
    });
    observer.observe(canvas);

    // ---- pointer, wheel, keyboard ---------------------------------------------------------
    const pointers = new Map<number, { x: number; y: number }>();
    let downX = 0, downY = 0; // where a single-pointer gesture started
    let lastX = 0, lastY = 0; // previous position while panning
    let dragging = false;
    let clickable = false; // false once a second finger joined, or the pointer moved too far
    let pinchDist = 0, pinchX = 0, pinchY = 0;

    const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const pinchState = (): { dist: number; x: number; y: number } => {
      const [a, b] = Array.from(pointers.values());
      return { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };

    const onPointerDown = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (pointers.size === 0) { dragging = false; clickable = true; }
      const p = local(e);
      pointers.set(e.pointerId, p);
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      if (pointers.size === 1) {
        downX = lastX = p.x; downY = lastY = p.y;
      } else if (pointers.size === 2) {
        clickable = false;
        const s = pinchState();
        pinchDist = s.dist; pinchX = s.x; pinchY = s.y;
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size >= 2) {
        const s = pinchState();
        if (pinchDist > 0 && s.dist > 0) zoomAbout(s.x, s.y, s.dist / pinchDist);
        panBy(s.x - pinchX, s.y - pinchY);
        pinchDist = s.dist; pinchX = s.x; pinchY = s.y;
        userMoved = true;
        requestDraw();
        return;
      }
      if (!dragging && Math.hypot(p.x - downX, p.y - downY) >= CLICK_SLOP_PX) {
        dragging = true;
        clickable = false;
        canvas.style.cursor = "grabbing";
      }
      if (dragging) {
        panBy(p.x - lastX, p.y - lastY);
        lastX = p.x; lastY = p.y;
        userMoved = true;
        requestDraw();
      }
    };

    const endPointer = (e: PointerEvent, allowPick: boolean): void => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      const wasSingle = pointers.size === 1;
      pointers.delete(e.pointerId);
      if (pointers.size === 1) {
        // Pinch ended with one finger still down: let it keep panning, never click.
        const [rest] = Array.from(pointers.values());
        lastX = rest.x; lastY = rest.y;
        dragging = true;
        clickable = false;
      }
      if (pointers.size === 0) {
        canvas.style.cursor = "grab";
        if (allowPick && wasSingle && clickable && !dragging && geometry) {
          const hit = pickAt(geometry, transform, p.x, p.y, 5);
          onPickRef.current(hit);
        }
        dragging = false;
        clickable = false;
      }
    };
    const onPointerUp = (e: PointerEvent): void => endPointer(e, true);
    const onPointerCancel = (e: PointerEvent): void => endPointer(e, false);

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (!geometry) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const k = e.ctrlKey ? 0.01 : 0.0015; // ctrl + wheel is a trackpad pinch
      const p = local(e);
      zoomAbout(p.x, p.y, Math.exp(-e.deltaY * unit * k));
      userMoved = true;
      requestDraw();
    };

    const onDoubleClick = (): void => {
      userMoved = false;
      fit();
      requestDraw();
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || !geometry) return;
      let handled = true;
      switch (e.key) {
        case "+": case "=": zoomAbout(cssW / 2, cssH / 2, KEY_ZOOM); break;
        case "-": case "_": zoomAbout(cssW / 2, cssH / 2, 1 / KEY_ZOOM); break;
        // Arrow keys move the view, as in a map: the content slides the other way.
        case "ArrowLeft": panBy(KEY_PAN_PX, 0); break;
        case "ArrowRight": panBy(-KEY_PAN_PX, 0); break;
        case "ArrowUp": panBy(0, KEY_PAN_PX); break;
        case "ArrowDown": panBy(0, -KEY_PAN_PX); break;
        case "0": userMoved = false; fit(); break;
        default: handled = false;
      }
      if (!handled) return;
      e.preventDefault();
      if (e.key !== "0") userMoved = true;
      requestDraw();
    };

    const onFocus = (): void => {
      let visible = true;
      try { visible = canvas.matches(":focus-visible"); } catch { /* old browser: always show */ }
      if (visible) {
        canvas.style.outline = "2px solid #e2a23b";
        canvas.style.outlineOffset = "-2px";
      }
    };
    const onBlur = (): void => { canvas.style.outline = ""; canvas.style.outlineOffset = ""; };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);
    canvas.addEventListener("keydown", onKeyDown);
    canvas.addEventListener("focus", onFocus);
    canvas.addEventListener("blur", onBlur);

    requestDraw();

    return () => {
      disposed = true;
      requestDrawRef.current = () => {};
      unlisten();
      observer.disconnect();
      if (raf !== 0) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("focus", onFocus);
      canvas.removeEventListener("blur", onBlur);
    };
  }, [engine]);

  return (
    <canvas
      ref={canvasRef}
      tabIndex={0}
      role="img"
      aria-label="Leaf, loading"
      style={{ display: "block", width: "100%", height: "100%", touchAction: "none", cursor: "grab" }}
    />
  );
}

export default LeafCanvas;
