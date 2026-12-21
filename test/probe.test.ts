/** Runs real Chromium: these are the checks that the instrumentation counts the right thing and stays invisible. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { probe } from "../src/probe.js";

describe("probe", () => {
  it("counts what the script reads, with arguments, and not what the harness reads", async () => {
    const sensor = `
      var w = navigator["web" + "driver"];
      var gl = document.createElement("canvas").getContext("webgl");
      if (gl) gl.getParameter(7936);
      globalThis.probeOut = w;`;
    const { readout } = await probe(sensor, { call: "navigator.userAgent && globalThis.probeOut", waitMs: 0 });
    expect(readout.apis["Navigator.prototype.webdriver"]).toEqual({ kind: "get", count: 1 });
    expect(readout.apis["HTMLCanvasElement.prototype.getContext"]?.args).toEqual({ webgl: 1 });
    expect(readout.apis["Document.prototype.createElement"]?.args).toEqual({ canvas: 1 });
    expect(readout.apis["Navigator.prototype.userAgent"]).toBeUndefined();
    expect(readout.result).toBe(true);
    expect(readout.pageErrors).toEqual([]);
  });

  it("leaves wrapped members looking native", async () => {
    const sensor = `
      var g = Object.getOwnPropertyDescriptor(Navigator.prototype, "webdriver").get;
      var m = HTMLCanvasElement.prototype.toDataURL;
      globalThis.looks = {
        getter: Function.prototype.toString.call(g),
        getterName: g.name,
        method: String(m),
        methodName: m.name,
        methodLength: m.length,
        noPrototype: !("prototype" in g) && !("prototype" in m),
        toStringItself: Function.prototype.toString.toString(),
        hiddenFromNames: Object.getOwnPropertyNames(window).filter(function (n) { return n.indexOf("__sr") === 0; }).length,
        notConstructible: (function () { try { new m(); return false; } catch (e) { return e instanceof TypeError; } })(),
      };`;
    const { readout } = await probe(sensor, { call: "globalThis.looks", waitMs: 0 });
    expect(readout.result).toEqual({
      getter: "function get webdriver() { [native code] }",
      getterName: "get webdriver",
      method: "function toDataURL() { [native code] }",
      methodName: "toDataURL",
      methodLength: 0,
      noPrototype: true,
      toStringItself: "function toString() { [native code] }",
      hiddenFromNames: 0,
      notConstructible: true,
    });
  });

  it("blocks every request outside the local server", async () => {
    let hits = 0;
    const other = createServer((_req, res) => {
      hits++;
      res.end("x");
    });
    await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
    const url = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
    try {
      const sensor = `globalThis.net = fetch(${JSON.stringify(url)}, { mode: "no-cors" })
        .then(function () { return "reached"; }, function () { return "blocked"; });`;
      const { readout } = await probe(sensor, { call: "globalThis.net", waitMs: 0 });
      expect(readout.result).toBe("blocked");
      expect(hits).toBe(0);
    } finally {
      await new Promise((ok) => other.close(ok));
    }
  });

  it("records a call that never settles as a page error", async () => {
    const { readout } = await probe("", { call: "new Promise(function () {})", timeoutMs: 300, waitMs: 0 });
    expect(readout.pageErrors).toEqual(["call failed: timeout after 300 ms"]);
  });
});
