import { useRef, type KeyboardEvent, type PointerEvent } from "react";

export const SIDE_MIN = 300;
export const SIDE_MAX = 760;
const STORE_KEY = "leafsim.sideWidth";

/** The width the user last dragged the controls column to, or null for the automatic width. */
export function loadSideWidth(): number | null {
  try {
    const v = Number(window.localStorage.getItem(STORE_KEY));
    return v >= SIDE_MIN && v <= SIDE_MAX ? v : null;
  } catch {
    return null;
  }
}

function saveSideWidth(width: number | null): void {
  try {
    if (width === null) window.localStorage.removeItem(STORE_KEY);
    else window.localStorage.setItem(STORE_KEY, String(Math.round(width)));
  } catch {
    // Storage can be switched off; the width then just lasts until the page is closed.
  }
}

function clampWidth(width: number): number {
  // Always leave the leaf at least 40% of the window.
  const most = Math.min(SIDE_MAX, 0.6 * window.innerWidth);
  return Math.round(Math.max(SIDE_MIN, Math.min(most, width)));
}

interface SideResizerProps {
  /** Current width of the column in pixels, measured when a drag or key press starts. */
  measure(): number;
  onChange(width: number | null): void;
  /** Which side of the window the column is on. On the right, dragging left makes it wider. */
  side?: "left" | "right";
}

/** The line between the controls and the leaf. Drag it, or use the arrow keys, to make the column wider or narrower. */
export function SideResizer({ measure, onChange, side = "left" }: SideResizerProps) {
  const sign = side === "right" ? -1 : 1;
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  function set(width: number | null) {
    const next = width === null ? null : clampWidth(width);
    onChange(next);
    saveSideWidth(next);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    drag.current = { startX: e.clientX, startWidth: measure() };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    set(drag.current.startWidth + sign * (e.clientX - drag.current.startX));
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowLeft") { set(measure() - sign * 24); e.preventDefault(); }
    else if (e.key === "ArrowRight") { set(measure() + sign * 24); e.preventDefault(); }
    else if (e.key === "Home") { set(null); e.preventDefault(); }
  }

  return (
    <div
      className="side-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the controls column. Arrow keys change it; Home resets it."
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => set(null)}
      onKeyDown={onKeyDown}
    />
  );
}
