/// <reference lib="webworker" />
// Runs the simulation off the page's main thread and posts frames back.

import { buildLeaf } from "../app/leaves";
import { CELL_WIDTH, GRASS_ZONES_DEFAULT, type Frame, type FromWorker, type Geometry, type GrassZones, type GrowthShape, type ToWorker } from "../app/protocol";
import { VleafMechanics, type MechParams } from "../core/growth/vleaf";
import type { Params } from "../core/params";
import { Simulation } from "../core/sim";
import { OUTSIDE, boundaryFlags, cellCentroid, sinkWeights, wallMidpoint } from "../core/tissue";

const post = (message: FromWorker, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer);

let sim: Simulation | null = null;
let mech: VleafMechanics | null = null;
let growthScale = 1;
let growthShape: GrowthShape = "round";

let grassZones: GrassZones = GRASS_ZONES_DEFAULT;

/** Put the page's zone choices into a corn-style leaf's growth settings (other leaves are left alone). */
function applyGrassZones(p: MechParams): void {
  if (!(p.grass_division_zone > 0)) return;
  p.grass_division_zone = Math.max(0.5, grassZones.division) * CELL_WIDTH;
  p.grass_elongation_zone = Math.max(0, grassZones.elongation) * CELL_WIDTH;
  p.grass_max_area = Math.max(1, grassZones.matureSize);
}

/** Growth settings for a leaf with the page's growth speed and shape choice applied. */
function withGrowthChoices(base: MechParams): MechParams {
  const p = { ...base, growth_scale: growthScale };
  // The shape choice applies only to leaves built with even growth (the growing semicircle).
  if (base.uniform_growth > 0) {
    p.free_edge = growthShape === "round" ? 0 : 1;
    if (growthShape === "margin") p.uniform_growth = 0;
  }
  applyGrassZones(p);
  return p;
}
let fresh = true;
let slice = 10;
let yUp = false;
let geometryVersion = 0;
let running = false;
let speed = 300;            // simulated seconds per real second
let stepBudget = 0;         // simulated seconds still owed by a "step" request
let owed = 0;               // simulated seconds owed by real time while playing
let lastTick = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let rate = 0;

const WORK_MS = 24;         // computing time per tick before a frame is posted

function makeGeometry(): Geometry {
  const t = sim!.tissue;
  const margin = boundaryFlags(t);
  const sink = sinkWeights(t);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < t.nodeX.length; i++) {
    if (t.nodeX[i] < minX) minX = t.nodeX[i];
    if (t.nodeX[i] > maxX) maxX = t.nodeX[i];
    if (t.nodeY[i] < minY) minY = t.nodeY[i];
    if (t.nodeY[i] > maxY) maxY = t.nodeY[i];
  }
  return {
    version: geometryVersion,
    fresh,
    nodeX: Float32Array.from(t.nodeX),
    nodeY: Float32Array.from(t.nodeY),
    cells: t.cells.map((cell, i) => {
      const [cx, cy] = cellCentroid(t, cell);
      return { nodes: cell.nodes.slice(), type: cell.type, margin: margin[i] === 1, sink: sink[i] > 0, cx, cy };
    }),
    walls: t.walls.map((w) => {
      const [mx, my] = wallMidpoint(t, w);
      return { c1: w.c1, c2: w.c2, nodes: w.nodes.slice(), mx, my };
    }),
    bounds: { minX, minY, maxX, maxY },
    yUp,
    grows: mech !== null,
  };
}

function makeFrame(): Frame {
  const s = sim!, t = s.tissue;
  const flux = new Float32Array(t.walls.length);
  const fl = s.fluxes();
  for (let k = 0; k < fl.wall.length; k++) flux[fl.wall[k]] = fl.phi[k];
  for (let w = 0; w < t.walls.length; w++) if (t.walls[w].c2 === OUTSIDE) flux[w] = 0;
  return {
    geometryVersion,
    time: t.time,
    steps: s.steps,
    A: Float32Array.from(t.A), P: Float32Array.from(t.P), Z: Float32Array.from(t.Z),
    pin1: Float32Array.from(t.pin1), pin2: Float32Array.from(t.pin2), pd: Float32Array.from(t.pd),
    flux,
  };
}

function postFrame(): void {
  const frame = makeFrame();
  post({ type: "frame", frame }, [
    frame.A.buffer, frame.P.buffer, frame.Z.buffer,
    frame.pin1.buffer, frame.pin2.buffer, frame.pd.buffer, frame.flux.buffer,
  ]);
}

/**
 * One step of at most dt simulated seconds. On a growing leaf this is one VirtualLeaf step:
 * a sweep of node moves, wall yielding, then (only when the tissue is near rest) growth,
 * division and rd_dt of chemistry. Returns the simulated time that passed (0 while the tissue settles).
 */
function advanceOnce(dt: number): number {
  const s = sim!;
  if (!mech) { s.advance(dt); return dt; }
  const dh = mech.sweep();
  let changed = mech.insertNodes() > 0;
  const settled = -dh < mech.p.energy_threshold;
  if (settled && mech.houseKeeping() > 0) changed = true;
  if (changed) s.rebuild();
  if (!settled) return 0;
  s.advance(mech.p.rd_dt);
  return mech.p.rd_dt;
}

function postStatus(): void {
  post({ type: "status", running, rate });
}

function stop(): void {
  running = false;
  stepBudget = 0;
  owed = 0;
  if (timer !== null) { clearTimeout(timer); timer = null; }
  rate = 0;
  postStatus();
}

function schedule(): void {
  if (timer === null) timer = setTimeout(tick, 0);
}

function tick(): void {
  timer = null;
  if (!sim) return;
  const now = performance.now();
  const stepping = stepBudget > 0;
  if (!running && !stepping) return;

  if (running && !stepping) {
    const elapsed = Math.min((now - lastTick) / 1000, 0.25);
    owed = speed === Infinity ? Infinity : Math.min(owed + speed * elapsed, speed * 0.5);
  }
  lastTick = now;

  const t0 = sim.time;
  try {
    while (performance.now() - now < WORK_MS) {
      const want = stepping ? stepBudget : owed;
      if (want < 1e-9) break;
      const dt = advanceOnce(Math.min(slice, want));
      if (stepping) stepBudget -= dt; else owed -= dt;
    }
  } catch (err) {
    stop();
    postFrame();
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
    return;
  }
  const advanced = sim.time - t0;
  const spent = (performance.now() - now) / 1000;
  if (advanced > 0 || mech) {
    if (mech) { geometryVersion++; fresh = false; post({ type: "geometry", geometry: makeGeometry() }); }
    if (spent > 0) rate = 0.8 * rate + 0.2 * (advanced / Math.max(spent, 0.016));
    postFrame();
    postStatus();
  }

  if (stepping && stepBudget < 1e-9) { stepBudget = 0; if (!running) { rate = 0; postStatus(); return; } }
  // When the simulation keeps up with the requested speed, wait a little so the page stays cool.
  if (stepBudget > 0 || owed >= slice || speed === Infinity) schedule();
  else timer = setTimeout(tick, 16);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case "load": {
        stop();
        const built = buildLeaf(msg.leaf);
        sim = new Simulation(built.tissue, msg.params, built.simOptions);
        mech = built.mech ? new VleafMechanics(built.tissue, withGrowthChoices(built.mech), 1) : null;
        fresh = true;
        slice = built.slice;
        yUp = built.yUp;
        geometryVersion++;
        post({ type: "geometry", geometry: makeGeometry() });
        postFrame();
        break;
      }
      case "setParams":
        if (sim) sim.setParams(msg.params as Params);
        break;
      case "setGrowth":
        growthScale = msg.scale > 0 ? msg.scale : 1;
        growthShape = msg.shape;   // takes effect at the next load; the page restarts the leaf when it changes
        grassZones = msg.grass;
        if (mech) { mech.p.growth_scale = growthScale; applyGrassZones(mech.p); }
        break;
      case "play":
        if (sim && !running) { running = true; lastTick = performance.now(); owed = 0; postStatus(); schedule(); }
        break;
      case "pause":
        stop();
        break;
      case "step":
        if (sim) { running = false; stepBudget = msg.seconds; lastTick = performance.now(); schedule(); }
        break;
      case "setSpeed":
        speed = msg.secondsPerSecond;
        owed = 0;
        break;
    }
  } catch (err) {
    stop();
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
