import type { ReactNode } from "react";
import type { Engine } from "../app/engine";
import { sig } from "./format";
import { useFrameTick } from "./useEngine";
import type { Picked } from "./types";

interface InspectorProps {
  engine: Engine | null;
  picked: Picked;
  onClose(): void;
}

export function Inspector({ engine, picked, onClose }: InspectorProps) {
  useFrameTick(engine); // re-read the engine's latest frame at most 5 times a second
  const geometry = engine?.geometry ?? null;
  const frame = engine?.frame ?? null;

  if (!picked) return null; // nothing picked: nothing shown

  let body: ReactNode;
  if (!geometry || !frame || frame.geometryVersion !== geometry.version) {
    body = <p className="muted">Waiting for the leaf to load.</p>;
  } else if (picked.kind === "cell" && picked.index < geometry.cells.length) {
    const i = picked.index;
    const cell = geometry.cells[i];
    body = (
      <>
        <h3 className="inspector-title">Cell {i}</h3>
        <dl className="facts">
          <dt>Auxin</dt><dd>{sig(frame.A[i])}</dd>
          <dt>PIN inside the cell</dt><dd>{sig(frame.P[i])}</dd>
          <dt>Precursor (Z)</dt><dd>{sig(frame.Z[i])}</dd>
          <dt>Zone</dt><dd>{cell.type > 0 ? `source zone ${cell.type}` : "none"}</dd>
          <dt>On the margin</dt><dd>{cell.margin ? "yes" : "no"}</dd>
          <dt>Sink</dt><dd>{cell.sink ? "yes" : "no"}</dd>
        </dl>
      </>
    );
  } else if (picked.kind === "wall" && picked.index < geometry.walls.length) {
    const i = picked.index;
    const wall = geometry.walls[i];
    const outer = wall.c2 < 0;
    const flux = frame.flux[i];
    let flow: string;
    if (outer) flow = "none (outer wall)";
    else if (flux > 0) flow = `${sig(flux)} from cell ${wall.c1} to cell ${wall.c2}`;
    else if (flux < 0) flow = `${sig(-flux)} from cell ${wall.c2} to cell ${wall.c1}`;
    else flow = "0";
    body = (
      <>
        <h3 className="inspector-title">
          {outer ? `Outer wall of cell ${wall.c1}` : `Wall between cell ${wall.c1} and cell ${wall.c2}`}
        </h3>
        <dl className="facts">
          <dt>Plasmodesmata</dt><dd>{sig(frame.pd[i])}</dd>
          <dt>PIN on cell {wall.c1}'s side</dt><dd>{sig(frame.pin1[i])}</dd>
          {!outer && (<><dt>PIN on cell {wall.c2}'s side</dt><dd>{sig(frame.pin2[i])}</dd></>)}
          <dt>Auxin flow</dt><dd>{flow}</dd>
        </dl>
      </>
    );
  } else {
    body = <p className="muted">That part of the leaf is no longer there. Click another.</p>;
  }

  return (
    <section className="inspector" aria-label="Selection">
      <div className="inspector-head">
        <span className="inspector-kicker">Selection</span>
        <button type="button" className="btn btn-small" onClick={onClose}>Close</button>
      </div>
      <div aria-live="off">{body}</div>
    </section>
  );
}
