# Model sheet

One page of rules for anyone (person or agent) changing the model code. Update it in the same commit as any change to the equations, parameters or switches.

Reference sources, in order of authority:
1. `VirtualLeaf2021-main/src/Models/PATPD/PATPD.cpp` (Dr. Holloway's model) and the VirtualLeaf core (`src/GUI/mesh.cpp`, `cell.cpp`, `rungekutta.cpp`).
2. Holloway, Eiriksson & Wenzel 2025, *Front. Plant Sci.* 16:1621815, Eq. 1–4 and Tables 2, 3, 5.
3. `tissue-simulator/src/patpd.cc` (line-by-line port of 1).

## State

| Where | Name | Meaning | VirtualLeaf |
|---|---|---|---|
| cell | `A` | auxin | `Chemical(0)` |
| cell | `P` | PIN inside the cell | `Chemical(1)` |
| cell | `Z` | precursor, also the zone clock | `Chemical(2)` |
| wall | `pin1`, `pin2` | PIN on the c1 face / c2 face | `Transporters1(1)`, `Transporters2(1)` |
| wall | `pd` | plasmodesmata, one shared value | `Transporters1(0)` = `Transporters2(0)` |

A **margin cell** is any cell with a wall facing the outside (`AtBoundaryP()`). It is recomputed from the walls, never stored.

## Equations (`src/core/patpd.ts`)

For a wall between cells i and j (walls facing the outside carry no chemistry):

```
T_w  = transport / c   if exactly one of i, j is a margin cell, else transport
phi  = D * pd * (A_i - A_j) + T_w * pin_ij * A_i / (ka + A_i) - T_w * pin_ji * A_j / (ka + A_j)     net flux i -> j
dA_i -= phi,  dA_j += phi                                    no wall-length or cell-area factor

frozen wall: both cells are margin cells with different type  ->  d(pd) = 0 and d(pin) = 0
d(pd)     = van3prod * |phi|^2 + van3autokat * |phi| + van3sat + sam_auxin * (A_i + A_j) / 2 - k2van3 * pd     only while pd < k2_ceiling
d(pin_ij) = k1 * P_i * [r * A_j / (kr + A_j)] / (km + P_i)                 up the gradient (UTG)
          + [phi > 0] * P_i / (kap + P_i) * (e * phi^2 + d * phi)          with the flux (WTF)
          + k3                                                             dropped when both cells are margin cells
          - k2 * pin_ij
dP_i     -= d(pin_ij)                                        wall PIN is paid from the cell's pool
```

Per cell:

```
margin cell:    dA += aux1prod * Z - aux1decay * A   if Z > f,   else  dA -= aux1decay * A
                dZ += aux_cons
interior cell:  dA += aux1prodmeso - aux1decay * A
every cell:     dP += pin_prod * A - pin_breakdown * P
sink cell:      dA += sinkWeight * (leaf_tip_source - sam_auxin_breakdown * A)
                dP -= sinkWeight * pin_breakdown_internal * P
```

`sinkWeight` is the number of `aux_sink` walls the cell has in a VirtualLeaf file (VirtualLeaf applies the sink once per sink wall), and 1 for sink cells in the generated tissues.

## Paper symbol ↔ code name

| Paper | Code | Paper value | Leaf-file value |
|---|---|---|---|
| auxpr | `aux1prod` | 30 | 30 |
| auxdec | `aux1decay` | 0.5 | 0.5 |
| T | `transport` | 6 (2 and 1.5 for NPA) | 1 in `PATPD_size3_0h.xml` |
| D | `D` | 0.8 | 0.8 |
| α | `van3prod` | 1e-4 | 1e-4 |
| β | `van3sat` | 3e-2 | 0.03 |
| γ | `k2van3` | 5e-2 | 0.05 |
| k_U | `k1` | 4e-3 | 0.004 |
| k_Wl | `d` | 3e-3 | 0.004 |
| k_Wq | `e` | 1e-5 | 5e-5 |
| k_off | `k2` | 4e-3 | 0.004 |
| pinpr | `pin_prod` | 5e-3 | 0.005 |
| pindec | `pin_breakdown` | 1e-2 | 0.01 |
| C | `1 / c` | 0.833 | c = 1.2 |
| f(A) = 100A/(100+A) | `r`, `kr` | 100, 100 | 100, 100 |
| A_prec | `Z` | Z1 starts at 0.5, rises 1e-4/s | Z starts near 0, rises `aux_cons` = 1e-4 |

Where the paper and the leaf files differ (T, k_Wl, k_Wq), the code default is the leaf file and the paper values are a preset.

## Solver (`src/core/rk45.ts`)

Adaptive Cash–Karp RK5, tolerance 1e-4, error scale `|y| + |h·dy| + tiny`.
- VirtualLeaf settings: chemistry advances in chunks of 10 time units, each starting from h = 0.1, `tiny` = 1e-30, no step limit.
- tissue-simulator settings: h carried over, capped at 0.5, `tiny` = 1e-6.

The sink's rate of 100 keeps steps near 0.03 whatever the tolerance.

## Switches for the MDX Mitchison demos (off by default)

| Switch | Effect |
|---|---|
| `flux_scaling = 1` | flux × wall length / cell area |
| `sink_fixed = 1` | sink cells keep their starting auxin |
| `pd_min`, `pd_max` | PD clamped after every solver step (when `pd_max` > 0) |
| `diffusion` | extra cell-to-cell diffusion that ignores PD |
| cell `extraProd` | constant auxin production in that cell (MDX source cells) |

With `transport = 0` the MDX facilitated-diffusion demos are this model: MDX "Auxin Transport" × wall value = our `D × pd`.

## Growth and division (`src/core/growth/vleaf.ts`)

From VirtualLeaf's `mesh.cpp` (DisplaceNodes, InsertNode), `cell.cpp` (DivideOverAxis, DivideWalls) and `PATPD.cpp` (CellHouseKeeping). One step:

1. **Sweep.** Every node, in random order, tries a move drawn from a square of width `mc_stepsize` (0.4). Energy = Σ cells (area − target area)² + `lambda_length` (100) × Σ cell edges w·(length − L0)², with L0 the node target spacing and w = `rel_perimeter_stiffness` (2) on the leaf's outer edge, else 1. A move is rejected if it makes a cell cross itself, kept if the energy drops, and otherwise kept with chance exp(−ΔE / T), T = 1.
2. **Wall yielding.** An edge longer than `yielding_threshold` (4) × L0 gets a node at its midpoint.
3. **Only if the sweep released less than `energy_threshold` (1000):** growth and division, then `rd_dt` (10) of chemistry. Time does not pass while the tissue is still settling.

Growth: only margin cells raise their target area, per step: `mu` (1.4) if `rho1` < Z < `rho0`; `nu` (1) if Z < `c0`; else `gamma` (0.2). Plus `cell_expansion_rate`·A / (`vessel_expansion_rate` + A) when A > `vessel_inh_level` and Z > 0.

Division: a cell divides when its area exceeds 2 × base area, across its short axis through the centroid.
- Both daughters keep the parent's A, P and Z and its zone; the target area is halved.
- A neighbour's wall cut by the division is split; its PIN (both faces) and PD are shared by length.
- The new wall starts with PIN = PD = 0 and gets one extra node per 4·L0 of length.
- A cut within `collapse_node_threshold` (0.05) of an existing node reuses that node.
- Sink and source marks live on walls (`wall.sink`, `wall.source`), so they survive splitting.

Check: from `PATPD_size3_0h.xml`, 2 h 30 gives 63–64 cells (VirtualLeaf's saved leaf: 64) and leaf area within 3%. Run `npx tsx tools/grow.ts`.

## Rules for changes

- After any change to cells, walls or rings: `VleafMechanics.rebuild()` and `Simulation.rebuild()`; `checkTissue` and `checkTopology` must return nothing.

- Do not add a wall-length factor to the flux in VirtualLeaf mode. It was removed from `PATPD.cpp` on purpose (4/14/22).
- `pd` is one value per wall. Never let the two sides differ.
- Wall PIN changes must be mirrored in the cell pool (`dP -= d(pin)`), or PIN is created from nothing.
- A changed equation needs a hand-worked check in `tests/core.test.ts`.
- Known reference bug: tissue-simulator `src/rungeKutta.cc` line 519 writes the third Runge–Kutta stage's wall derivatives into `ak2W`, so its wall values change at about 0.6× the right rate. Compare only against a build with that line fixed.
