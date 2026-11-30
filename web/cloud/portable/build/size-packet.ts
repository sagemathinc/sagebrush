// The SIZE packet for one built download (web/cloud/design selfhost-package-design.md r2 section 7, a reviewer's conditions as
// the coordinator scoped them): bound to the commits, the release, the target, Bun's and zstd's versions, the artifact's
// and its MANIFEST.json's digests and the CI run; the compressed and extracted bytes; group totals; the top files;
// duplicate hashes (listed); the compiled binary beside a same-Bun empty-entry baseline; and the startup figures the
// offline test measured (cold and warm time to ready, idle RSS after 60 s).
//   bun web/cloud/portable/build/size-packet.ts --artifact FILE.tar.zst --extracted DIR --baseline FILE --figures FILE
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (!v) throw new Error(`--${k} is required`);
  return v;
};
const artifact = arg("artifact"), root = arg("extracted"), baseline = arg("baseline"), figuresFile = arg("figures");
const sha = async (f: string) => {
  const h = createHash("sha256");
  for await (const c of Bun.file(f).stream()) h.update(c);
  return h.digest("hex");
};
const manifestFile = join(root, "MANIFEST.json");
const m = JSON.parse(readFileSync(manifestFile, "utf8")) as {
  name: string; assets: Record<string, unknown>; server: Record<string, unknown>; target: string; bun: string; pack: Record<string, string>;
  files: Record<string, { sha256: string; size: number }>;
};
// (MANIFEST.json lists every file but itself (it can't hold its own hash): counted here by its size, once)
const files: [string, { sha256: string | null; size: number }][] = [...Object.entries(m.files), ["MANIFEST.json", { sha256: null, size: statSync(manifestFile).size }]];
const total = files.reduce((n, [, e]) => n + e.size, 0);
// (groups: the binary; the site's assets, by their top-level directory; the site's manifest; the engines bucket; docs)
const groupOf = (p: string) => {
  if (p === "bin/sagebrush-server") return "binary";
  if (p.startsWith("share/site/")) {
    const rest = p.slice("share/site/".length);
    return "site/" + (rest.includes("/") ? rest.split("/")[0] + "/" : "(top-level files)");
  }
  if (p === "share/site-manifest.json") return "site-manifest.json";
  if (p.startsWith("share/engines/")) return "engines (disk bucket)";
  return "docs and MANIFEST";
};
const groups: Record<string, { files: number; bytes: number }> = {};
for (const [p, e] of files) {
  const g = groupOf(p);
  groups[g] ??= { files: 0, bytes: 0 };
  groups[g].files++;
  groups[g].bytes += e.size;
}
const site = Object.entries(groups).filter(([g]) => g.startsWith("site/")).reduce((n, [, v]) => n + v.bytes, 0);
const byHash = new Map<string, string[]>();
for (const [p, e] of files) if (e.sha256) byHash.set(e.sha256, [...(byHash.get(e.sha256) ?? []), p]);
const duplicates = [...byHash.entries()].filter(([, ps]) => ps.length > 1).map(([h, ps]) => ({ sha256: h, size: m.files[ps[0]].size, paths: ps }))
  .sort((a, b) => b.size * (b.paths.length - 1) - a.size * (a.paths.length - 1));
const figures = JSON.parse(readFileSync(figuresFile, "utf8"));
// (the engines by part: the bucket's objects by their keys (engine/<id>/<file>), grouped by kind, plus its index; the
// parts add up to the group's total, the bytes of share/engines/ in MANIFEST.json)
const { PortableDiskBucket } = await import("../r2-disk.ts");
const bucket = new PortableDiskBucket(join(root, "share", "engines"), { readonly: true });
const kindOf = (key: string) => key.endsWith(".wasm") ? "wasm" : key.includes("/lib/") ? "lib" : /\/sagebrush-worker\.js$|\/runner\//.test(key) ? "workers" : "modules (js, json and other)";
const parts: Record<string, { objects: number; bytes: number }> = {};
for (let cursor: string | undefined; ; ) {
  const l = await bucket.list({ cursor } as never);
  for (const o of l.objects) {
    const k = kindOf(o.key);
    parts[k] ??= { objects: 0, bytes: 0 };
    parts[k].objects++;
    parts[k].bytes += o.size;
  }
  if (!l.truncated) break;
  cursor = (l as { cursor?: string }).cursor;
}
const indexBytes = Object.entries(m.files).filter(([p]) => p.startsWith("share/engines/") && !p.startsWith("share/engines/data/")).reduce((n, [, e]) => n + e.size, 0);
parts["index (index.sqlite)"] = { objects: 0, bytes: indexBytes };
const partsTotal = Object.values(parts).reduce((n, p) => n + p.bytes, 0);
const enginesByPart = { parts, total: partsTotal, adds_up_to_group: partsTotal === (groups["engines (disk bucket)"]?.bytes ?? 0) };
const packet = {
  provenance: {
    name: m.name, target: m.target, bun: m.bun, pack: m.pack,
    /** the compiled server's own source and compile options */
    server: m.server,
    /** the release build the site's assets and the engine come from */
    assets: m.assets,
    artifact: { file: artifact.split("/").at(-1), sha256: await sha(artifact) },
    manifest: { sha256: await sha(manifestFile) },
    ci: { run_id: process.env.GITHUB_RUN_ID ?? null, run_attempt: process.env.GITHUB_RUN_ATTEMPT ?? null, runner: process.env.RUNNER_NAME ?? null, os: process.env.ImageOS ?? null },
  },
  sizes: {
    download_bytes: statSync(artifact).size,
    extracted_bytes: total,
    files: files.length,
    binary_bytes: m.files["bin/sagebrush-server"]?.size ?? null,
    empty_entry_compile_baseline_bytes: statSync(baseline).size,
    site_bytes: site,
    engines_bytes: groups["engines (disk bucket)"]?.bytes ?? 0,
    engines_by_part: enginesByPart,
    groups: Object.fromEntries(Object.entries(groups).sort((a, b) => b[1].bytes - a[1].bytes)),
  },
  top_files: files.sort((a, b) => b[1].size - a[1].size).slice(0, 25).map(([p, e]) => ({ path: p, bytes: e.size })),
  duplicates: { groups: duplicates.length, extra_bytes: duplicates.reduce((n, d) => n + d.size * (d.paths.length - 1), 0), list: duplicates },
  startup: figures,
  deferred: ["concurrency p95 benchmarks", "allocated-blocks accounting", "check's timing"],
};
console.log(JSON.stringify(packet, null, 1));
