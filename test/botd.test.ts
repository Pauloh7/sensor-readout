import { describe, expect, it } from "vitest";
import { botdClassic, withoutWebdriverCheck } from "../scripts/botd.js";

describe("BotD builds", () => {
  it("turns the export line into a global", () => {
    const out = botdClassic("function load() {}\nexport { BotKind, load };\n");
    expect(out).toContain("globalThis.BotD = {");
    expect(out).not.toContain("export {");
  });

  it("fails loudly when the published build changes shape", () => {
    expect(() => botdClassic("module.exports = {}")).toThrow(/export line not found/);
    expect(() => withoutWebdriverCheck("function other() {}")).toThrow(/getWebDriver not found/);
  });

  it("makes getWebDriver return before reading navigator.webdriver", () => {
    expect(withoutWebdriverCheck("function getWebDriver() { return navigator.webdriver; }")).toBe(
      "function getWebDriver() { return false; return navigator.webdriver; }",
    );
  });
});
