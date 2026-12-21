/**
 * Dynamic readout: run the script in headless Chromium with the instrumentation loaded first,
 * then collect every browser API it touched.
 *
 * What the page needs to hand data back is kept under `Symbol.for` keys, so a script that lists
 * the names of `window` (as BotD does) does not see them.
 *
 * The script is served from a local HTTP server, so its URL appears in every stack frame it
 * owns. All other network requests are aborted: the script under test never reaches the internet.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { ARG_METHODS, INSTRUMENT_SOURCE, INTERFACES, STATICS, type InstrumentConfig } from "./instrument.js";
import type { AccessKind, ApiAccess, Readout } from "./readout.js";

export interface ProbeOptions {
  /** JavaScript expression evaluated after the script loads, e.g. `BotD.load().then(b => b.detect())`. */
  call?: string;
  /** Milliseconds to wait after the call settles, for timers the script schedules. Default 500. */
  waitMs?: number;
  /** Milliseconds before the call is abandoned. Default 30000. */
  timeoutMs?: number;
  /** Show the browser window. */
  headed?: boolean;
}

/** One entry of the catalog: an API the instrumentation could see, and how. */
export type CatalogEntry = [key: string, kind: AccessKind];

export interface ProbeResult {
  readout: Readout;
  /** Every API the instrumentation wrapped in this browser (what a dynamic readout can see). */
  catalog: CatalogEntry[];
}

interface Dump {
  apis: Record<string, ApiAccess>;
  catalog: CatalogEntry[];
}

/** SHA-256 of a source, hex. */
export function sha256(source: string): string {
  return createHash("sha256").update(source, "utf8").digest("hex");
}

function serve(routes: Record<string, [string, string]>): Promise<Server> {
  const server = createServer((req, res) => {
    const route = routes[(req.url ?? "/").split("?")[0] ?? "/"];
    if (!route) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": route[0], "cache-control": "no-store" }).end(route[1]);
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => ok(server));
  });
}

/** Merge the counts of several frames into one map. */
export function mergeApis(parts: Record<string, ApiAccess>[]): Record<string, ApiAccess> {
  const out: Record<string, ApiAccess> = {};
  for (const part of parts) {
    for (const [key, access] of Object.entries(part)) {
      const into = (out[key] ??= { kind: access.kind, count: 0 });
      into.count += access.count;
      for (const [arg, n] of Object.entries(access.args ?? {})) {
        into.args ??= {};
        into.args[arg] = (into.args[arg] ?? 0) + n;
      }
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** Run `source` in Chromium and report the browser APIs it touched. */
export async function probe(source: string, options: ProbeOptions = {}): Promise<ProbeResult> {
  const resultName = `__sr_result_${randomBytes(6).toString("hex")}`;
  const dumpName = `__sr_dump_${randomBytes(6).toString("hex")}`;
  const harness = `self[Symbol.for(${JSON.stringify(resultName)})] = Promise.resolve()
  .then(function () { return (${options.call ?? "undefined"}); })
  .then(function (v) { return { ok: true, value: v }; },
        function (e) { return { ok: false, error: String(e && e.stack || e) }; });`;
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>sensor-readout</title></head>
<body><script src="/sensor.js"></script><script src="/harness.js"></script></body></html>`;
  const server = await serve({
    "/": ["text/html; charset=utf-8", page],
    "/sensor.js": ["text/javascript; charset=utf-8", source],
    "/harness.js": ["text/javascript; charset=utf-8", harness],
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({ headless: !options.headed });
  try {
    const context = await browser.newContext();
    await context.route("**/*", (route) =>
      route.request().url().startsWith(origin + "/") ? route.continue() : route.abort("blockedbyclient"),
    );
    const config: InstrumentConfig = {
      sensorUrl: `${origin}/sensor.js`,
      dumpName,
      interfaces: INTERFACES,
      statics: STATICS,
      argMethods: ARG_METHODS,
    };
    await context.addInitScript({ content: `${INSTRUMENT_SOURCE}(${JSON.stringify(config)});` });
    const tab = await context.newPage();
    const pageErrors: string[] = [];
    tab.on("pageerror", (e) => pageErrors.push(e.message));
    await tab.goto(`${origin}/`, { waitUntil: "load" });
    const settled = await tab.evaluate(
      ([name, ms]) =>
        Promise.race([
          (self as unknown as Record<symbol, Promise<unknown>>)[Symbol.for(name)],
          new Promise((ok) => setTimeout(() => ok({ ok: false, error: `timeout after ${ms} ms` }), ms)),
        ]),
      [resultName, options.timeoutMs ?? 30_000] as const,
    );
    await tab.waitForTimeout(options.waitMs ?? 500);
    const dumps: Dump[] = [];
    for (const frame of tab.frames()) {
      const dump = await frame
        .evaluate((name) => {
          const fn = (self as unknown as Record<symbol, (() => unknown) | undefined>)[Symbol.for(name)];
          return fn ? fn() : null;
        }, dumpName)
        .catch(() => null);
      if (dump) dumps.push(dump as Dump);
    }
    const main = dumps[0];
    if (!main) throw new Error("instrumentation did not load in the page");
    const outcome = settled as { ok: boolean; value?: unknown; error?: string };
    if (!outcome.ok) pageErrors.push(`call failed: ${outcome.error}`);
    const readout: Readout = {
      method: "dynamic",
      sha256: sha256(source),
      bytes: Buffer.byteLength(source, "utf8"),
      browser: `chromium ${browser.version()}`,
      createdAt: new Date().toISOString(),
      apis: mergeApis(dumps.map((d) => d.apis)),
      ...(options.call ? { result: outcome.value } : {}),
      pageErrors,
    };
    return { readout, catalog: main.catalog };
  } finally {
    await browser.close();
    await new Promise((ok) => server.close(ok));
  }
}
