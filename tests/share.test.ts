import { describe, expect, it } from "vitest";
import { defaultParams } from "../src/core/params";
import { EXPERIMENTS, LEAVES } from "../src/app/experiments";
import { decodeShare, diffParams, diffView, encodeShare, type SharedState } from "../src/app/share";
import { DEFAULT_VIEW } from "../src/ui/types";

describe("encodeShare / decodeShare", () => {
  it("writes the readable form", () => {
    const text = encodeShare({
      experiment: "npa-moderate",
      leaf: "disc-z1z2",
      changes: { transport: 2, van3sat: 0.03 },
      view: { showArrows: true, auxinMax: 12 },
    });
    expect(text).toBe("e=npa-moderate&l=disc-z1z2&p.transport=2&p.van3sat=0.03&v.arrows=1&v.auxinMax=12");
  });

  it("round-trips", () => {
    const state: SharedState = {
      experiment: EXPERIMENTS[3].id,
      leaf: LEAVES[1].id,
      changes: { transport: 0, aux1decay: 0.123457, e: 5e-5, f: -1.5 },
      view: { showPin: false, showArrows: true, pinMax: 7.5 },
    };
    expect(decodeShare(`#${encodeShare(state)}`)).toEqual(state);
    expect(decodeShare(encodeShare(state))).toEqual(state);
  });

  it("keeps up to 6 significant digits", () => {
    const text = encodeShare({ experiment: "normal", leaf: "", changes: { aux1decay: 0.123456789 }, view: {} });
    expect(text).toBe("e=normal&p.aux1decay=0.123457");
  });

  it("leaves the leaf out when it is empty", () => {
    expect(encodeShare({ experiment: "normal", leaf: "", changes: {}, view: {} })).toBe("e=normal");
    expect(decodeShare("e=normal")).toEqual({ experiment: "normal", leaf: "", changes: {}, view: {} });
  });

  it("ignores unknown leaves, keys and unreadable numbers", () => {
    const got = decodeShare(
      "e=normal&l=nowhere&p.bogus=3&p.transport=abc&p.van3sat=0.05&p.D=&p.k1=-2&p.aux1decay=Infinity&v.bogus=1&v.pinMax=NaN&v.auxinMax=-3&v.arrows=1&x=1",
    );
    expect(got).toEqual({ experiment: "normal", leaf: "", changes: { van3sat: 0.05 }, view: { showArrows: true } });
  });

  it("does not take names from the object prototype", () => {
    const got = decodeShare("e=normal&p.__proto__=1&p.constructor=2&v.toString=1");
    expect(got).toEqual({ experiment: "normal", leaf: "", changes: {}, view: {} });
  });

  it("returns null for an empty hash, an unknown experiment or garbage", () => {
    expect(decodeShare("")).toBeNull();
    expect(decodeShare("#")).toBeNull();
    expect(decodeShare("#   ")).toBeNull();
    expect(decodeShare("e=nope")).toBeNull();
    expect(decodeShare("p.transport=2")).toBeNull();
    expect(decodeShare("&&&===&")).toBeNull();
    expect(decodeShare("%E0%A4%A")).toBeNull();
    expect(decodeShare("section-2")).toBeNull();
  });

  it("never throws on odd input", () => {
    for (const s of ["#e", "#e=", "#=e", "e=normal&&&p.transport", "e=%ZZ", "\u0000", "e=normal&p.transport=1e999"]) {
      expect(() => decodeShare(s)).not.toThrow();
    }
    expect(decodeShare("e=normal&p.transport=1e999")?.changes).toEqual({});
  });
});

describe("diffParams / diffView", () => {
  it("lists only what differs", () => {
    const base = defaultParams();
    expect(diffParams({ ...base }, base)).toEqual({});
    expect(diffParams({ ...base, transport: 2, D: 1 }, base)).toEqual({ transport: 2, D: 1 });
    expect(diffView({ ...DEFAULT_VIEW })).toEqual({});
    expect(diffView({ ...DEFAULT_VIEW, showArrows: true, pdMax: 9 })).toEqual({ showArrows: true, pdMax: 9 });
  });
});
