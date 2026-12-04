// The page's handle on the simulation worker.

import type { Params } from "../core/params";
import type { Frame, FromWorker, Geometry, GrassZones, GrowthShape, LeafSpec, ToWorker } from "./protocol";

export interface EngineListener {
  geometry?(geometry: Geometry): void;
  frame?(frame: Frame): void;
  status?(running: boolean, rate: number): void;
  error?(message: string): void;
}

export class Engine {
  private worker: Worker;
  private listeners = new Set<EngineListener>();
  /** Latest geometry and frame, for components that mount late. */
  geometry: Geometry | null = null;
  frame: Frame | null = null;
  running = false;

  constructor() {
    this.worker = new Worker(new URL("../worker/simWorker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data);
    this.worker.onerror = (event) => {
      for (const l of this.listeners) l.error?.(event.message || "The simulation stopped unexpectedly.");
    };
  }

  private receive(msg: FromWorker): void {
    switch (msg.type) {
      case "geometry":
        this.geometry = msg.geometry;
        this.frame = null;
        for (const l of this.listeners) l.geometry?.(msg.geometry);
        break;
      case "frame":
        // A frame from before the latest geometry arrived is stale.
        if (this.geometry && msg.frame.geometryVersion !== this.geometry.version) break;
        this.frame = msg.frame;
        for (const l of this.listeners) l.frame?.(msg.frame);
        break;
      case "status":
        this.running = msg.running;
        for (const l of this.listeners) l.status?.(msg.running, msg.rate);
        break;
      case "error":
        for (const l of this.listeners) l.error?.(msg.message);
        break;
    }
  }

  private send(msg: ToWorker): void {
    this.worker.postMessage(msg);
  }

  /** Subscribe. Returns a function that unsubscribes. */
  listen(listener: EngineListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Load a leaf and reset time to 0. The simulation is paused afterwards. */
  load(leaf: LeafSpec, params: Params): void { this.send({ type: "load", leaf, params }); }
  setParams(params: Params): void { this.send({ type: "setParams", params }); }
  setGrowth(scale: number, shape: GrowthShape, grass: GrassZones): void { this.send({ type: "setGrowth", scale, shape, grass }); }
  play(): void { this.send({ type: "play" }); }
  pause(): void { this.send({ type: "pause" }); }
  step(seconds: number): void { this.send({ type: "step", seconds }); }
  setSpeed(secondsPerSecond: number): void { this.send({ type: "setSpeed", secondsPerSecond }); }

  dispose(): void {
    this.worker.terminate();
    this.listeners.clear();
  }
}
