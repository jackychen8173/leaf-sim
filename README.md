# Leaf vein simulator

A browser dashboard for the auxin / PIN / plasmodesmata model of leaf vein patterning in
Holloway, Eiriksson & Wenzel (2025), *Front. Plant Sci.* 16:1621815. It is one model that covers
what was run in three separate tools before: VirtualLeaf (`PATPD.cpp`), tissue-simulator, and the
MDX Mitchison demos.

## Run it

```powershell
npm install
npm run dev        # then open http://localhost:5199
```

Pick an experiment on the right, press Play, move sliders. Click a cell or wall to read its values.

## Other commands

```powershell
npm test                                   # all checks
npm run build                              # static site in dist/
npm run sim -- --tissue strip --t 600      # chemistry on a fixed leaf, no browser
npx tsx tools/grow.ts <leaf.xml> 2.5       # growth and division, no browser
npx tsx tools/browser-check.ts <outDir>    # screenshots from headless Edge (dev server must be running)
```

## Where things are

| Path | What |
|---|---|
| `docs/model-sheet.md` | The equations, parameter names and rules on one page. Read this first. |
| `src/core/` | The model: tissue, chemistry (`patpd.ts`), solver (`rk45.ts`), growth (`growth/vleaf.ts`). No browser code. |
| `src/tissues/` | Leaf shapes: grids, VirtualLeaf `.xml` import, drawn shapes. |
| `src/worker/` | Runs the simulation off the page's main thread. |
| `src/app/` | Experiments, messages between page and worker. |
| `src/ui/` | The dashboard. |
| `public/leaves/` | Starting leaves from VirtualLeaf's `data/leaves` (Dr. Holloway's files). |
| `tests/` | Checks against tissue-simulator output, VirtualLeaf files and hand-worked values. |

## How it was checked

- Fixed leaves: agrees with tissue-simulator on the 40 × 12 strip to about 3 parts per million
  (against a tissue-simulator build with the `rungeKutta.cc` line 519 fix; see the model sheet).
- Growing leaves: from `PATPD_size3_0h.xml`, 63–64 cells at 2 h 30 against 64 in VirtualLeaf's saved
  leaf, leaf area within 3%. Growth is random, so runs match in size and pattern, not cell for cell.
