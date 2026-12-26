// ci: web-runner order=166 runner=bun
// The page against the sagebrush-agent release people run: the one engine/py/fixtures/sagebrush-agent.json names, from
// the reviewed package beside it, its SHA-256 checked before anything is read from it.  Its lib/page-verbs.json holds
// exactly 8 of the page's verbs, each the page's own entry (schema.json); and its permissionDigest and the page's agree
// on the same cards, so an answer given on the page is the one the agent takes.  (test-agent-canon.mjs holds the page
// to fixtures of an older release; this one follows the release.)
//   bun web/workspace/test-agent-release.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { permissionDigest } from "./agent-canon.ts";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const here = dirname(fileURLToPath(import.meta.url)), fixtures = join(here, "../../engine/py/fixtures");
const same = (a, b) => { // (key order aside)
  const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
};

const { version, sha256 } = JSON.parse(readFileSync(join(fixtures, "sagebrush-agent.json"), "utf8"));
const tgz = join(fixtures, `sagebrush-agent-${version}.tgz`);
if (createHash("sha256").update(readFileSync(tgz)).digest("hex") !== sha256) throw new Error("the package isn't the reviewed one");
const dir = mkdtempSync(join(tmpdir(), "sb-agent-release-"));
try {
  execFileSync("tar", ["-xzf", tgz, "-C", dir], { timeout: 30_000 });
  const pkg = join(dir, "package"), json = (f) => JSON.parse(readFileSync(f, "utf8"));
  ok(json(join(pkg, "package.json")).version === version, `the package is sagebrush-agent ${version}`);

  const VERBS = ["git_branch", "git_commit", "git_status", "git_wait", "run_notebook", "run_file", "run_stop", "latex_build"].map((v) => "workspace." + v);
  const theirs = json(join(pkg, "lib/page-verbs.json")).verbs, ours = json(join(here, "schema.json")).verbs;
  ok(same(Object.keys(theirs).sort(), [...VERBS].sort()), `the agent's page verbs are these 8 (${Object.keys(theirs).join(", ")})`);
  for (const v of VERBS) ok(ours[v] !== undefined && same(theirs[v], ours[v]), `${v}: the agent's copy is schema.json's entry`);

  const cards = [
    { child: "ch-1", conversation: "conv-é", request: "perm-1", tool: "WebFetch", input: { url: "https://e/x" } },
    { child: "ch-1", conversation: "c", request: "perm-2", tool: "WebSearch", input: { query: "Größe € 😀 ü", b: 1, a: [true, null, 0] } },
    { child: "ch-1", conversation: "c", request: "perm-3", tool: "WebFetch", input: { z: 'quote " back \\ nl \n tab \t nul \u0000 del \u007f ls \u2028 \u2029', "é": { y: 1, x: 2 }, "": 3 } },
    { child: "ch-1", conversation: "c", request: "perm-4", tool: "WebFetch", input: { high: "x\ud800y", low: "\udfff", end: "ab\udbff" } },
  ];
  // (the agent's own module in Node, as people run it)
  const probe = `const { permissionDigest } = await import(${JSON.stringify(pathToFileURL(join(pkg, "lib/canon.mjs")).href)});
    console.log(JSON.stringify(JSON.parse(process.argv.at(-1)).map((c) => permissionDigest(c))));`;
  const agent = JSON.parse(execFileSync("node", ["--input-type=module", "-e", probe, JSON.stringify(cards)], { encoding: "utf8", timeout: 30_000 }));
  for (const [i, c] of cards.entries()) {
    const page = await permissionDigest(c);
    ok(typeof page === "string" && page.length === 43 && page === agent[i], `${c.request}: the page's digest is the agent's (${page}, ${agent[i]})`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `test-agent-release: ${failures} failed` : "test-agent-release: all passed");
process.exit(failures ? 1 : 0);
