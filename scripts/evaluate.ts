/**
 * Ground truth: does the readout survive obfuscation?
 *
 * Target: Fingerprint's open-source bot detector, BotD (MIT), as published on npm. It is run
 * clean and after javascript-obfuscator (BSD-2) at each of its presets, with a fixed seed. The
 * clean dynamic readout is the truth: an obfuscated build does the same work, so it should touch
 * the same APIs. For the static scan, the truth is the static scan of the clean source.
 *
 * Control: the same build with one check removed (getWebDriver returns before reading
 * navigator.webdriver), clean and obfuscated. Diffing it against the clean readout must report
 * exactly that API as removed: a readout that cannot see a real change proves nothing.
 *
 * Usage: npx tsx scripts/evaluate.ts [runs per variant, default 3]
 * Writes results/evaluation.json and results/evaluation.md; exits 1 if the dynamic readout loses an
 * API under obfuscation or the control change is not reported exactly.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import JavaScriptObfuscator from "javascript-obfuscator";
import { diff, diffMarkdown, readoutMarkdown } from "../src/diff.js";
import { mergeApis, probe, sha256, type CatalogEntry } from "../src/probe.js";
import type { Readout } from "../src/readout.js";
import { scan } from "../src/static.js";
import { botdClassic, withoutWebdriverCheck } from "./botd.js";

const require = createRequire(import.meta.url);
const RUNS = Number(process.argv[2] ?? 3);
const SEED = 20261221;
const PRESETS = ["low-obfuscation", "medium-obfuscation", "high-obfuscation"] as const;
const CALL = "BotD.load({ monitoring: false }).then(function (d) { return d.detect(); })";

interface Variant {
  name: string;
  source: string;
}

function keys(r: Readout): Set<string> {
  return new Set(Object.keys(r.apis));
}

function intersect(sets: Set<string>[]): Set<string> {
  const [first, ...rest] = sets;
  return new Set([...(first ?? [])].filter((k) => rest.every((s) => s.has(k))));
}

function union(sets: Set<string>[]): Set<string> {
  return new Set(sets.flatMap((s) => [...s]));
}

function ratio(n: number, d: number): number {
  return d === 0 ? 1 : Math.round((n / d) * 1000) / 1000;
}

const pkg = (name: string): string => (require(`${name}/package.json`) as { version: string }).version;
const botdEsm = readFileSync(require.resolve("@fingerprintjs/botd/dist/botd.esm.js"), "utf8");
const clean = botdClassic(botdEsm);
const variants: Variant[] = [{ name: "clean", source: clean }];
for (const preset of PRESETS) {
  const code = JavaScriptObfuscator.obfuscate(clean, { optionsPreset: preset, seed: SEED }).getObfuscatedCode();
  variants.push({ name: preset, source: code });
}

const control = withoutWebdriverCheck(clean);
const controls: Variant[] = [
  { name: "control", source: control },
  {
    name: "control + high-obfuscation",
    source: JavaScriptObfuscator.obfuscate(control, { optionsPreset: "high-obfuscation", seed: SEED }).getObfuscatedCode(),
  },
];

const catalogRun = await probe("", {});
const catalog: CatalogEntry[] = catalogRun.catalog;

const rows = [];
let truthDynamic: Set<string> | undefined;
let cleanUnion: Set<string> | undefined;
let truthStatic: Set<string> | undefined;
let truthResult: string | undefined;
let cleanRuns: Readout[] = [];
for (const v of variants) {
  const runs: Readout[] = [];
  for (let i = 0; i < RUNS; i++) runs.push((await probe(v.source, { call: CALL })).readout);
  const stable = intersect(runs.map(keys));
  const seen = union(runs.map(keys));
  const st = keys(scan(v.source, catalog));
  const results = [...new Set(runs.map((r) => JSON.stringify(r.result)))];
  if (v.name === "clean") {
    cleanRuns = runs;
    truthDynamic = stable;
    cleanUnion = seen;
    truthStatic = st;
    truthResult = results.length === 1 ? results[0] : undefined;
  }
  const td = truthDynamic!;
  const ts = truthStatic!;
  rows.push({
    variant: v.name,
    bytes: Buffer.byteLength(v.source, "utf8"),
    sha256: sha256(v.source),
    runs: RUNS,
    dynamic: {
      apisStable: stable.size,
      apisAnyRun: seen.size,
      recall: ratio([...td].filter((k) => stable.has(k)).length, td.size),
      missed: [...td].filter((k) => !stable.has(k)).sort(),
      extra: [...seen].filter((k) => !cleanUnion!.has(k)).sort(),
    },
    static: {
      apis: st.size,
      recall: ratio([...ts].filter((k) => st.has(k)).length, ts.size),
      missedCount: [...ts].filter((k) => !st.has(k)).length,
    },
    detect: results.length === 1 ? JSON.parse(results[0]!) : results.map((r) => JSON.parse(r)),
    detectSameAsClean: results.length === 1 && results[0] === truthResult,
    pageErrors: [...new Set(runs.flatMap((r) => r.pageErrors ?? []))],
  });
  console.error(`${v.name}: dynamic ${stable.size} APIs, static ${st.size}`);
}

/** One readout whose APIs are those seen in every run (counts summed), for diffing. */
function stableReadout(runs: Readout[]): Readout {
  const stable = intersect(runs.map(keys));
  const apis = Object.fromEntries(Object.entries(mergeApis(runs.map((r) => r.apis))).filter(([k]) => stable.has(k)));
  return { ...runs[0]!, apis };
}

mkdirSync("results", { recursive: true });
const changeDetection = [];
for (const c of controls) {
  const runs: Readout[] = [];
  for (let i = 0; i < RUNS; i++) runs.push((await probe(c.source, { call: CALL })).readout);
  const d = diff(stableReadout(cleanRuns), stableReadout(runs));
  if (c.name === "control + high-obfuscation") writeFileSync("results/diff-control-high.md", diffMarkdown(d) + `\n\nCounts are summed over ${RUNS} runs of each build.\n`, "utf8");
  changeDetection.push({
    variant: c.name,
    sha256: sha256(c.source),
    removed: d.removed,
    added: d.added,
    exact: d.removed.length === 1 && d.removed[0] === "Navigator.prototype.webdriver" && d.added.length === 0,
    detect: runs[0]?.result,
  });
  console.error(`${c.name}: removed ${d.removed.join(", ") || "nothing"}, added ${d.added.join(", ") || "nothing"}`);
}

const report = {
  createdAt: new Date().toISOString(),
  browser: catalogRun.readout.browser,
  catalogSize: catalog.length,
  target: `@fingerprintjs/botd ${pkg("@fingerprintjs/botd")}`,
  obfuscator: `javascript-obfuscator ${pkg("javascript-obfuscator")}`,
  seed: SEED,
  call: CALL,
  variants: rows,
  changeDetection,
};
mkdirSync("results", { recursive: true });
writeFileSync("results/evaluation.json", JSON.stringify(report, null, 1) + "\n", "utf8");

const md = [
  `# Evaluation: ${report.target}, clean vs. ${report.obfuscator}`,
  "",
  `${report.createdAt.slice(0, 10)} · ${report.browser} · seed ${SEED} · ${RUNS} runs per variant · catalog of ${catalog.length} APIs`,
  "",
  "| Variant | Bytes | Dynamic APIs | Dynamic recall | Extra APIs | Static APIs | Static recall | `detect()` same as clean |",
  "|---|---:|---:|---:|---:|---:|---:|---|",
  ...rows.map(
    (r) =>
      `| ${r.variant} | ${r.bytes} | ${r.dynamic.apisStable} | ${r.dynamic.recall} | ${r.dynamic.extra.length} | ${r.static.apis} | ${r.static.recall} | ${r.detectSameAsClean ? "yes" : "no"} |`,
  ),
  "",
  "Dynamic recall: share of the APIs seen in every clean run that are also seen in every run of the variant.",
  "Static recall: share of the APIs the static scan finds in the clean source that it still finds in the variant.",
  "Extra APIs: seen in some run of the variant and in no clean run (code the obfuscator adds).",
  "",
  "## Change detection",
  "",
  "Control: `getWebDriver()` returns before reading `navigator.webdriver`. Expected diff against clean: that one API removed, nothing added.",
  "",
  "| Control | Removed | Added | Exactly the expected change |",
  "|---|---|---|---|",
  ...changeDetection.map(
    (c) =>
      `| ${c.variant} | ${c.removed.map((k) => `\`${k}\``).join(", ") || "none"} | ${c.added.map((k) => `\`${k}\``).join(", ") || "none"} | ${c.exact ? "yes" : "no"} |`,
  ),
  "",
  ...rows.flatMap((r) => [
    `## ${r.variant}`,
    "",
    `- missed by the dynamic readout: ${r.dynamic.missed.length ? r.dynamic.missed.map((k) => `\`${k}\``).join(", ") : "none"}`,
    `- extra: ${r.dynamic.extra.length ? r.dynamic.extra.map((k) => `\`${k}\``).join(", ") : "none"}`,
    `- page errors: ${r.pageErrors.length ? r.pageErrors.join("; ") : "none"}`,
    "",
  ]),
].join("\n");
writeFileSync("results/evaluation.md", md, "utf8");
writeFileSync("results/botd-clean.md", readoutMarkdown(stableReadout(cleanRuns)) + `\n\nCounts are summed over ${RUNS} runs.\n`, "utf8");
console.log(md);

const failures = [
  ...rows.filter((r) => r.dynamic.recall !== 1 || !r.detectSameAsClean).map((r) => `${r.variant}: dynamic readout lost APIs or detect() changed`),
  ...changeDetection.filter((c) => !c.exact).map((c) => `${c.variant}: diff did not report exactly the removed check`),
];
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
