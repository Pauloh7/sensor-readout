#!/usr/bin/env node
/** Command line: probe, static, catalog, diff. */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "./args.js";
import { diff, diffMarkdown, readoutMarkdown } from "./diff.js";
import { probe, type CatalogEntry } from "./probe.js";
import type { Readout } from "./readout.js";
import { scan } from "./static.js";

const USAGE = `usage:
  sensor-readout probe <script.js> [--call <expr>] [--wait <ms>] [--out <file.json>] [--headed]
  sensor-readout static <script.js> --catalog <catalog.json> [--out <file.json>]
  sensor-readout catalog --out <catalog.json>
  sensor-readout diff <before.json> <after.json>`;

function flag(flags: Record<string, string | true>, name: string): string | undefined {
  const v = flags[name];
  if (v === true) throw new Error(`--${name} needs a value`);
  return v;
}

function save(path: string | undefined, data: unknown): void {
  if (path) writeFileSync(path, JSON.stringify(data, null, 1) + "\n", "utf8");
}

async function main(argv: string[]): Promise<number> {
  const { positional, flags } = parseArgs(argv);
  const [command, a, b] = positional;
  if (command === "probe" && a) {
    const wait = flag(flags, "wait");
    const { readout } = await probe(readFileSync(a, "utf8"), {
      call: flag(flags, "call"),
      waitMs: wait === undefined ? undefined : Number(wait),
      headed: flags.headed === true,
    });
    save(flag(flags, "out"), readout);
    console.log(readoutMarkdown(readout));
    return 0;
  }
  if (command === "static" && a) {
    const catalogPath = flag(flags, "catalog");
    if (!catalogPath) throw new Error("static needs --catalog (make one with: sensor-readout catalog --out <file>)");
    const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as { entries: CatalogEntry[] };
    const readout = scan(readFileSync(a, "utf8"), catalog.entries);
    save(flag(flags, "out"), readout);
    console.log(readoutMarkdown(readout));
    return 0;
  }
  if (command === "catalog") {
    const out = flag(flags, "out");
    if (!out) throw new Error("catalog needs --out");
    const { readout, catalog } = await probe("", {});
    save(out, { browser: readout.browser, createdAt: readout.createdAt, entries: catalog });
    console.log(`${catalog.length} APIs from ${readout.browser} → ${out}`);
    return 0;
  }
  if (command === "diff" && a && b) {
    const read = (p: string): Readout => JSON.parse(readFileSync(p, "utf8")) as Readout;
    console.log(diffMarkdown(diff(read(a), read(b))));
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
