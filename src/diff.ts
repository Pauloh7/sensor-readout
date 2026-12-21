/** Compare two readouts of the same kind: what the newer script reads that the older did not, and back. */
import type { ApiAccess, Readout } from "./readout.js";

export interface Change {
  key: string;
  before: ApiAccess;
  after: ApiAccess;
}

export interface Diff {
  before: string;
  after: string;
  added: string[];
  removed: string[];
  /** Same API, different count or different arguments. */
  changed: Change[];
}

function sameArgs(a?: Record<string, number>, b?: Record<string, number>): boolean {
  const ka = Object.keys(a ?? {}).sort();
  const kb = Object.keys(b ?? {}).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a?.[k] === b?.[k]);
}

export function diff(before: Readout, after: Readout): Diff {
  if (before.method !== after.method) {
    throw new Error(`cannot compare a ${before.method} readout with a ${after.method} one`);
  }
  const added = Object.keys(after.apis).filter((k) => !(k in before.apis)).sort();
  const removed = Object.keys(before.apis).filter((k) => !(k in after.apis)).sort();
  const changed: Change[] = [];
  for (const [key, a] of Object.entries(after.apis)) {
    const b = before.apis[key];
    if (b && (b.count !== a.count || !sameArgs(b.args, a.args))) changed.push({ key, before: b, after: a });
  }
  changed.sort((x, y) => x.key.localeCompare(y.key));
  return { before: before.sha256, after: after.sha256, added, removed, changed };
}

function args(a: ApiAccess): string {
  const list = Object.entries(a.args ?? {}).map(([k, n]) => `${k}×${n}`);
  return list.length ? ` (${list.join(", ")})` : "";
}

/** Markdown text of a diff. */
export function diffMarkdown(d: Diff): string {
  const lines = [`# ${d.before.slice(0, 12)} → ${d.after.slice(0, 12)}`, ""];
  if (!d.added.length && !d.removed.length && !d.changed.length) return lines.concat("No change.").join("\n");
  if (d.added.length) lines.push(`## Added (${d.added.length})`, ...d.added.map((k) => `- \`${k}\``), "");
  if (d.removed.length) lines.push(`## Removed (${d.removed.length})`, ...d.removed.map((k) => `- \`${k}\``), "");
  if (d.changed.length) {
    lines.push(`## Changed (${d.changed.length})`);
    for (const c of d.changed) {
      lines.push(`- \`${c.key}\`: ${c.before.count}${args(c.before)} → ${c.after.count}${args(c.after)}`);
    }
  }
  return lines.join("\n").trimEnd();
}

/** Markdown text of a readout, grouped by interface. */
export function readoutMarkdown(r: Readout): string {
  const groups = new Map<string, string[]>();
  for (const [key, a] of Object.entries(r.apis)) {
    const cut = key.lastIndexOf(".");
    const owner = key.slice(0, cut).replace(/\.prototype$/, "");
    const list = groups.get(owner) ?? [];
    list.push(`\`${key.slice(cut + 1)}\` ${a.kind} ×${a.count}${args(a)}`);
    groups.set(owner, list);
  }
  const lines = [
    `# ${r.method} readout`,
    "",
    `sha256 \`${r.sha256}\` · ${r.bytes} bytes${r.browser ? ` · ${r.browser}` : ""} · ${Object.keys(r.apis).length} APIs`,
    "",
  ];
  for (const [owner, list] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`- **${owner}**: ${list.join("; ")}`);
  }
  if (r.pageErrors?.length) lines.push("", "Page errors:", ...r.pageErrors.map((e) => `- ${e}`));
  return lines.join("\n");
}
