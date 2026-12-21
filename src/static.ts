/**
 * Static readout: read the source without running it and list the browser APIs it names.
 *
 * Every property name (`navigator.webdriver`, `x["webdriver"]`) and every string literal
 * (`"webdriver" in navigator`) is matched against the catalog of APIs the dynamic probe can
 * see. Nothing is executed, so names that obfuscation hides (encoded string arrays, names
 * built at run time) are missed: the evaluation measures how many.
 */
import { parse } from "@babel/parser";
import traverse from "@babel/traverse";
import type { CatalogEntry } from "./probe.js";
import { sha256 } from "./probe.js";
import type { Readout } from "./readout.js";

/** Names too common to say anything about what the script inspects. */
export const GENERIC_NAMES = new Set([
  "length", "name", "prototype", "constructor", "toString", "valueOf", "call", "apply", "bind", "then",
  "get", "set", "has", "keys", "values", "entries", "forEach", "item", "add", "remove", "type", "value",
  "id", "src", "style", "width", "height", "data", "start", "stop", "close", "open", "append", "replace",
]);

/** Property names and string literals of a source, with how often each appears. */
export function namesIn(source: string): Map<string, number> {
  const ast = parse(source, {
    sourceType: "unambiguous",
    errorRecovery: true,
    allowReturnOutsideFunction: true,
  });
  const names = new Map<string, number>();
  const add = (n: string): void => {
    names.set(n, (names.get(n) ?? 0) + 1);
  };
  traverse(ast, {
    MemberExpression(path) {
      const p = path.node.property;
      if (!path.node.computed && p.type === "Identifier") add(p.name);
    },
    OptionalMemberExpression(path) {
      const p = path.node.property;
      if (!path.node.computed && p.type === "Identifier") add(p.name);
    },
    StringLiteral(path) {
      add(path.node.value);
    },
    TemplateElement(path) {
      if (path.node.value.cooked) add(path.node.value.cooked);
    },
  });
  return names;
}

/** List the catalog APIs whose member name appears in `source`. */
export function scan(source: string, catalog: CatalogEntry[]): Readout {
  const byName = new Map<string, CatalogEntry[]>();
  for (const entry of catalog) {
    const member = entry[0].slice(entry[0].lastIndexOf(".") + 1);
    if (GENERIC_NAMES.has(member)) continue;
    const list = byName.get(member) ?? [];
    list.push(entry);
    byName.set(member, list);
  }
  const apis: Readout["apis"] = {};
  for (const [name, count] of namesIn(source)) {
    for (const [key, kind] of byName.get(name) ?? []) apis[key] = { kind, count };
  }
  return {
    method: "static",
    sha256: sha256(source),
    bytes: Buffer.byteLength(source, "utf8"),
    createdAt: new Date().toISOString(),
    apis: Object.fromEntries(Object.entries(apis).sort(([a], [b]) => a.localeCompare(b))),
  };
}
