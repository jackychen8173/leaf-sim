import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./share.css";

export interface Snapshot {
  id: number;
  /** The leaf drawing alone, as an image address. */
  url: string;
  /** Experiment and time; then the changed values. */
  lines: string[];
}

interface SnapshotStripProps {
  snapshots: Snapshot[];
  onRemove(id: number): void;
}

/** Kept pictures of the leaf, side by side under the drawing. Takes no space when there are none. */
export function SnapshotStrip({ snapshots, onRemove }: SnapshotStripProps) {
  const [openId, setOpenId] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const open = snapshots.find((s) => s.id === openId) ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (snapshots.length === 0) return null;

  return (
    <section className="snapshots" aria-labelledby="snapshots-heading">
      <h3 id="snapshots-heading" className="snapshots-title">
        Kept snapshots <span className="muted small">(click one to enlarge)</span>
      </h3>
      <ul className="snapshot-list">
        {snapshots.map((s) => (
          <li key={s.id} className="snapshot">
            <button type="button" className="snapshot-thumb" onClick={() => setOpenId(s.id)}>
              <img src={s.url} alt={s.lines.join(". ")} />
            </button>
            <div className="snapshot-body">
              <p className="snapshot-caption">
                <strong>{s.lines[0]}</strong>
                <br />
                {s.lines.slice(1).join(" ")}
              </p>
              <button type="button" className="link-btn" onClick={() => onRemove(s.id)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>

      {/* Rendered in the page body so it takes the page colours, not the dark leaf area's. */}
      {createPortal(
        <dialog
          ref={dialogRef}
          className="snapshot-dialog"
          aria-label={open ? open.lines[0] : "Snapshot"}
          onClose={() => setOpenId(null)}
        >
          {open && (
            <>
              <img src={open.url} alt={open.lines.join(". ")} />
              <p className="snapshot-caption">
                <strong>{open.lines[0]}</strong>
                <br />
                {open.lines.slice(1).join(" ")}
              </p>
              <button type="button" className="btn" onClick={() => setOpenId(null)}>Close</button>
            </>
          )}
        </dialog>,
        document.body,
      )}
    </section>
  );
}
