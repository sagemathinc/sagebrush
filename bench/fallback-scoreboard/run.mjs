// node bench/fallback-scoreboard/run.mjs --runtime python [--built]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { dir, here, root, rows, hash, pin, json } from "./common.mjs";
import { measure } from "./browser.mjs";
import { score, table } from "./score.mjs";

const { values } = parseArgs({ options: { runtime: { type: "string" }, built: { type: "boolean" }, perf: { type: "boolean" } } });
if (values.runtime !== "python") throw Error("Use --runtime python");
const corpus = rows(), { expected, ...oracle } = json(join(dir, "ORACLE.json"));
if (oracle.integrity !== pin().integrity || hash(JSON.stringify(corpus)) !== oracle.corpus_sha256)
  throw Error("Pin or corpus changed. Regenerate ORACLE.json.");
if (!values.built) {
  for (const [bin, ...args] of [["pnpm", "run", "build"], ["node", "scripts/build-cli.mjs"], ["bun", "web/build.ts"]])
    execFileSync(bin, args, { cwd: root, stdio: "inherit" });
}
const builtPage = readFileSync(join(root, "web/dist/fallback/index.html"));
if (!builtPage.equals(readFileSync(join(root, "web/fallback/index.html"))) || process.env.SB_DIST)
  throw Error("Run against the current web build with SB_DIST unset");
const started = new Date().toISOString(), out = join(here, "results", started.slice(0, 10));
const sagebrush = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const selected = values.perf ? corpus.filter(r => ["perf", "interrupt", "memory"].includes(r.category)) : corpus;
const results = new Map();
const chrome = await measure(selected, (row, actual) => {
  const verdict = score(row, expected[row.id], actual);
  console.error(row.id, verdict.status, verdict.reason ?? "");
  results.set(row.id, { id: row.id, category: row.category, ...verdict, actual });
});
const run = { perf: !!values.perf, started, sagebrush, chrome, oracle, rows: selected.map(r => results.get(r.id)) };
if (values.perf) {
  // Store only timings, aggregate bytes and verdicts for the dedicated perf run.
  for (const { actual } of run.rows) {
    delete actual.cells;
    delete actual.writes;
  }
  if (run.rows.some(r => r.status !== "pass")) process.exitCode = 1;
}
const destination = values.perf ? join(out, "perf") : out;
mkdirSync(destination, { recursive: true });
writeFileSync(join(destination, "python.json"), JSON.stringify(run, null, 2) + "\n");
writeFileSync(join(destination, "table.md"), table(run));
console.log(table(run));
