// A running simulation: a tissue, a parameter set and the solver state.
// Fixed tissues only for now; growth and division plug in here later.

import type { Params } from "./params";
import { clampPd, compile, makeDerivs, packState, stateSize, unpackState, wallFluxes, type Compiled, type Derivs } from "./patpd";
import { Rk45, TISSUE_SOLVER, type SolverOptions } from "./rk45";
import type { Tissue } from "./tissue";

export interface SimOptions {
  solver?: SolverOptions;
  /** Step size the solver tries first. */
  h0?: number;
  /**
   * true = start every advance() from h0 again (VirtualLeaf restarts at 0.1 for each 10-unit chunk).
   * false = carry the step size over (tissue-simulator).
   */
  resetStepEachAdvance?: boolean;
}

export class Simulation {
  readonly tissue: Tissue;
  params: Params;
  private compiled: Compiled;
  private y: Float64Array;
  private rk: Rk45;
  private derivs: Derivs;
  private solver: SolverOptions;
  private h0: number;
  private h: number;
  private resetStep: boolean;
  /** Solver steps taken so far (accepted). */
  steps = 0;

  constructor(tissue: Tissue, params: Params, options: SimOptions = {}) {
    this.tissue = tissue;
    this.params = params;
    this.solver = options.solver ?? TISSUE_SOLVER;
    this.h0 = options.h0 ?? Math.min(0.5, this.solver.hMax);
    this.h = this.h0;
    this.resetStep = options.resetStepEachAdvance ?? false;
    this.compiled = compile(tissue);
    this.y = packState(tissue, this.compiled);
    this.rk = new Rk45(stateSize(this.compiled));
    this.derivs = makeDerivs(this.compiled, params);
  }

  get time(): number { return this.tissue.time; }

  /** Change parameters mid-run. The state carries on from where it is. */
  setParams(params: Params): void {
    this.params = params;
    this.derivs = makeDerivs(this.compiled, params);
  }

  /** Call after the tissue's cells, walls or geometry change (growth, division, editing). */
  rebuild(): void {
    this.compiled = compile(this.tissue);
    this.y = packState(this.tissue, this.compiled);
    this.rk = new Rk45(stateSize(this.compiled));
    this.derivs = makeDerivs(this.compiled, this.params);
  }

  /** Call after editing the tissue's state arrays (A, P, Z, pin, pd) by hand. */
  reloadState(): void {
    packState(this.tissue, this.compiled, this.y);
  }

  /** Advance the chemistry by dt time units. */
  advance(dt: number): void {
    if (!(dt > 0)) return;
    const t0 = this.tissue.time, t1 = t0 + dt;
    const clamp = this.params.pd_max > 0
      ? (_t: number, y: Float64Array) => clampPd(this.compiled, this.params, y)
      : undefined;
    const res = this.rk.integrate(this.derivs, this.y, t0, t1, this.resetStep ? this.h0 : this.h, this.solver, clamp);
    this.h = res.hNext;
    this.steps += res.steps;
    this.tissue.time = t1;
    unpackState(this.y, this.tissue, this.compiled);
  }

  /** Advance to an absolute time. */
  advanceTo(time: number): void {
    this.advance(time - this.tissue.time);
  }

  /** Net flux through each interior wall, c1 -> c2, with the wall index it belongs to. */
  fluxes(): { wall: Int32Array; phi: Float64Array } {
    return { wall: this.compiled.iw, phi: wallFluxes(this.compiled, this.params, this.y) };
  }

  /** Total auxin in the tissue (sum over cells). */
  totalAuxin(): number {
    let s = 0;
    for (let i = 0; i < this.compiled.nc; i++) s += this.y[i];
    return s;
  }
}
