import { describe, expect, it } from "vitest";
import { diff, diffMarkdown, readoutMarkdown } from "../src/diff.js";
import type { Readout } from "../src/readout.js";

function readout(apis: Readout["apis"], method: Readout["method"] = "dynamic"): Readout {
  return { method, sha256: "a".repeat(64), bytes: 1, createdAt: "2026-12-21T00:00:00.000Z", apis };
}

describe("diff", () => {
  it("reports added, removed and changed APIs", () => {
    const before = readout({
      "Navigator.prototype.webdriver": { kind: "get", count: 1 },
      "Navigator.prototype.plugins": { kind: "get", count: 2 },
      "WebGLRenderingContext.prototype.getParameter": { kind: "call", count: 1, args: { "37445": 1 } },
    });
    const after = readout({
      "Navigator.prototype.plugins": { kind: "get", count: 2 },
      "WebGLRenderingContext.prototype.getParameter": { kind: "call", count: 1, args: { "37446": 1 } },
      "Navigator.prototype.languages": { kind: "get", count: 1 },
    });
    const d = diff(before, after);
    expect(d.added).toEqual(["Navigator.prototype.languages"]);
    expect(d.removed).toEqual(["Navigator.prototype.webdriver"]);
    expect(d.changed.map((c) => c.key)).toEqual(["WebGLRenderingContext.prototype.getParameter"]);
    expect(diffMarkdown(d)).toContain("1 (37445×1) → 1 (37446×1)");
  });

  it("says no change for identical readouts", () => {
    const r = readout({ "Navigator.prototype.webdriver": { kind: "get", count: 1 } });
    expect(diffMarkdown(diff(r, r))).toContain("No change.");
  });

  it("refuses to compare a static readout with a dynamic one", () => {
    expect(() => diff(readout({}, "static"), readout({}))).toThrow(/cannot compare/);
  });
});

describe("readoutMarkdown", () => {
  it("groups by interface", () => {
    const md = readoutMarkdown(readout({ "Navigator.prototype.webdriver": { kind: "get", count: 3 } }));
    expect(md).toContain("- **Navigator**: `webdriver` get ×3");
  });
});
