import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "../src/probe.js";
import { namesIn, scan } from "../src/static.js";

const CATALOG: CatalogEntry[] = [
  ["Navigator.prototype.webdriver", "get"],
  ["Navigator.prototype.plugins", "get"],
  ["WebGLRenderingContext.prototype.getParameter", "call"],
  ["WebGL2RenderingContext.prototype.getParameter", "call"],
  ["Element.prototype.getAttribute", "call"],
  ["Plugin.prototype.length", "get"],
];

describe("namesIn", () => {
  it("reads dotted members, computed strings, optional chains and template text", () => {
    const names = namesIn('a.webdriver; b["plugins"]; c?.getParameter(1); `getAttribute`; "webdriver" in d;');
    expect(Object.fromEntries(names)).toEqual({ webdriver: 2, plugins: 1, getParameter: 1, getAttribute: 1 });
  });

  it("does not read identifiers that are not members", () => {
    expect(namesIn("var webdriver = 1; webdriver++;").size).toBe(0);
  });
});

describe("scan", () => {
  it("maps names to every catalog entry with that member", () => {
    const r = scan("gl.getParameter(37446); navigator.webdriver", CATALOG);
    expect(Object.keys(r.apis)).toEqual([
      "Navigator.prototype.webdriver",
      "WebGL2RenderingContext.prototype.getParameter",
      "WebGLRenderingContext.prototype.getParameter",
    ]);
    expect(r.method).toBe("static");
  });

  it("skips generic names", () => {
    expect(scan("x.length", CATALOG).apis).toEqual({});
  });

  it("misses names built at run time (what the dynamic probe is for)", () => {
    expect(scan('navigator[atob("d2ViZHJpdmVy")]; navigator["web" + "driver"]', CATALOG).apis).toEqual({});
  });
});
