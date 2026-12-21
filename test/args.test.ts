import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";

describe("parseArgs", () => {
  it("separates positional arguments, valued flags and switches", () => {
    expect(parseArgs(["probe", "s.js", "--call", "f()", "--headed", "--out", "o.json"])).toEqual({
      positional: ["probe", "s.js"],
      flags: { call: "f()", headed: true, out: "o.json" },
    });
  });

  it("treats a flag at the end as a switch", () => {
    expect(parseArgs(["catalog", "--out"]).flags).toEqual({ out: true });
  });
});
