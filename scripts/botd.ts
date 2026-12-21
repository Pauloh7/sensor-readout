/** Builds of BotD used by the evaluation. */

/** The control build: getWebDriver() returns before it reads navigator.webdriver. */
export function withoutWebdriverCheck(classic: string): string {
  const head = "function getWebDriver() {";
  if (classic.split(head).length !== 2) throw new Error("BotD build changed: getWebDriver not found once");
  return classic.replace(head, head + " return false;");
}

/** BotD's ES module turned into a classic script that sets `globalThis.BotD`. */
export function botdClassic(esm: string): string {
  const exportLine = /^export \{[^}]*\};\s*$/m;
  if (!exportLine.test(esm)) throw new Error("BotD build changed: export line not found");
  return esm.replace(exportLine, "globalThis.BotD = { load, detect, collect, sources, detectors, BotKind };\n");
}
