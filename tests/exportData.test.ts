import { describe, expect, it } from "vitest";
import {
  captionLines, cellsCsv, cellsFileName, changedParamTexts, dataProblem, paramsToToml, pictureFileName,
  timeForFileName, videoFileName, wallsCsv, wallsFileName,
} from "../src/app/exportData";
import type { Frame, Geometry } from "../src/app/protocol";
import { defaultParams } from "../src/core/params";

const geometry: Geometry = {
  version: 3,
  fresh: true,
  nodeX: new Float32Array(0),
  nodeY: new Float32Array(0),
  cells: [
    { nodes: [], type: 0, margin: false, sink: false, cx: 1.5, cy: 2, },
    { nodes: [], type: 2, margin: true, sink: true, cx: 0.123456789, cy: -4 },
  ],
  walls: [
    { c1: 0, c2: 1, nodes: [], mx: 1, my: 3 },
    { c1: 1, c2: -1, nodes: [], mx: 0, my: 0.5 },
  ],
  bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  yUp: true,
  grows: false,
};

const frame: Frame = {
  geometryVersion: 3,
  time: 9000,
  steps: 10,
  A: new Float32Array([0.5, 12]),
  P: new Float32Array([0.25, 0]),
  Z: new Float32Array([0, 1]),
  pin1: new Float32Array([2, 0]),
  pin2: new Float32Array([4, 0]),
  pd: new Float32Array([0.5, 0.75]),
  flux: new Float32Array([-1.5, 0]),
};

describe("file names", () => {
  it("writes the time in a short form", () => {
    expect(timeForFileName(9000)).toBe("2h30");
    expect(timeForFileName(7200)).toBe("2h");
    expect(timeForFileName(3900)).toBe("1h05");
    expect(timeForFileName(2700)).toBe("45min");
    expect(timeForFileName(50)).toBe("50s");
    expect(timeForFileName(-3)).toBe("0s");
  });

  it("builds the names", () => {
    expect(pictureFileName("npa-moderate", 9000)).toBe("leaf-npa-moderate-2h30.png");
    expect(videoFileName("normal")).toBe("leaf-normal.webm");
    expect(cellsFileName("normal")).toBe("leaf-normal-cells.csv");
    expect(wallsFileName("normal")).toBe("leaf-normal-walls.csv");
    expect(pictureFileName("a b/c", 60)).toBe("leaf-a-b-c-1min.png");
  });
});

describe("captions", () => {
  it("lists changed values with the paper's symbol, else the name", () => {
    const base = defaultParams();
    expect(changedParamTexts({ ...base }, base)).toEqual([]);
    expect(changedParamTexts({ ...base, transport: 2, van3sat: 0.0300001, aux_cons: 0.0002 }, base)).toEqual([
      "aux_cons = 0.0002", "T = 2", "β = 0.03",
    ]);
  });

  it("builds two lines", () => {
    expect(captionLines("Moderate NPA", 9000, ["T = 2", "β = 0.03"])).toEqual(["Moderate NPA, 2 h 30 min", "T = 2, β = 0.03"]);
    expect(captionLines("Normal leaf", 0, [])).toEqual(["Normal leaf, 0 s", "paper values"]);
  });
});

describe("params.toml", () => {
  it("has the sections and writes whole numbers with a decimal point", () => {
    const text = paramsToToml(defaultParams());
    expect(text.startsWith("[transport]\nD = 0.8\ntransport = 1.0\n")).toBe(true);
    expect(text).toContain("\n\n[pd]\n");
    expect(text.endsWith("\n")).toBe(true);
  });
});

describe("cell and wall data", () => {
  it("writes one row per cell", () => {
    expect(cellsCsv(geometry, frame).split("\n")).toEqual([
      "cell,zone,on_margin,is_sink,x,y,auxin,pin_in_cell,precursor_z",
      "0,0,0,0,1.5,2,0.5,0.25,0",
      "1,2,1,1,0.123457,-4,12,0,1",
      "",
    ]);
  });

  it("writes one row per wall and leaves cell_2 blank for an outside wall", () => {
    expect(wallsCsv(geometry, frame).split("\n")).toEqual([
      "wall,cell_1,cell_2,x,y,pin_side_1,pin_side_2,plasmodesmata,flux_1_to_2",
      "0,0,1,1,3,2,4,0.5,-1.5",
      "1,1,,0,0.5,0,0,0.75,0",
      "",
    ]);
  });

  it("refuses when the frame is from another geometry", () => {
    expect(dataProblem(geometry, frame)).toBeNull();
    expect(dataProblem(geometry, { ...frame, geometryVersion: 2 })).toMatch(/changed/);
    expect(dataProblem(null, frame)).toMatch(/no leaf/);
    expect(dataProblem(geometry, null)).toMatch(/no leaf/);
  });
});
