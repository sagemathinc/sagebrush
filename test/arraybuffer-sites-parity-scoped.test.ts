import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The census parity, scoped to a pull request's changed files (coordinator's ruling, Dec 18 2026): the
// long tier's full check (test/arraybuffer-sites-parity.test.ts) runs nightly only, so a site a pull
// request adds was first checked after it merged. This one wraps and checks only the census-tracked files
// the PR touches, in the whole census program (the same types), in seconds.
//   SAGEBRUSH_PARITY_FILES_FROM=<file>: the changed files, one a line (CI writes it: git diff --name-only
//   against the merge base). Unset: skipped. Set but unreadable: an error (fails closed). Empty, or no
//   census-tracked file in it: nothing to check, a pass.
const ROOT = join(__dirname, "..", "..");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const P = require(join(ROOT, "scripts/arraybuffer-sites-parity.mjs"));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const G = require(join(ROOT, "scripts/arraybuffer-sites-check.mjs"));

const FROM = process.env.SAGEBRUSH_PARITY_FILES_FROM;

test("the scoped parity check: tsc 7 agrees with every kind in the changed census files, and their reviewed entries are exact", { timeout: 180_000, skip: FROM === undefined ? "SAGEBRUSH_PARITY_FILES_FROM is unset (CI's pull-request tier sets it)" : false }, async (t) => {
  // (fails closed: a list that can't be read is an error, never an empty scope)
  const text = readFileSync(FROM as string, "utf8");
  const files = P.scopedFiles(text);
  t.diagnostic(`scoped parity files: ${JSON.stringify(files)}`);
  if (!files.length) return;
  const r = await P.checkParity(ROOT, { files });
  // (in scope: the changed files the census program has; the others are reported, never checked by a guess)
  const tracked = new Set<string>(r.censusFiles);
  const inScope = files.filter((f: string) => tracked.has(f));
  t.diagnostic(`scoped parity: census files ${JSON.stringify(inScope)}, not in the census ${JSON.stringify(files.filter((f: string) => !tracked.has(f)))}`);
  t.diagnostic(`scoped parity timing (ms): ${JSON.stringify(r.timing)}, wrapped ${r.p1.wrapped}`);
  assert.deepEqual(r.disagree, [], "a disagreement between TypeScript 5.9's walk and tsc 7 in a changed file");
  assert.deepEqual(r.unplaced.map((e: any) => e.line), [], "an error the wrapping caused away from any site");
  const entries = P.parityEntriesFor(G.readTable(ROOT), inScope);
  const want = entries.map(([k, v]: [string, any]) => `${k} ${v.kind59} ${v.tsc7}`).sort();
  const got = r.unresolved.map((u: any) => `${u.key} ${u.kind59} ${u.tsc7}`).sort();
  assert.deepEqual(got, want, "the changed files' sites tsc 7 can't finish are exactly their reviewed parity entries (add, rekey or drop them in test/arraybuffer-sites.json)");
  // (each in-scope entry's reason is the reviewed one, as the full check requires)
  for (const [k, v] of entries as [string, any][]) assert.ok(P.PARITY_REASONS[v.tsc7] && v.reason === P.parityReason(k, v.tsc7), k);
});

test("scopedFiles: every TypeScript or JavaScript source, git's quoted names decoded; declaration files, blank lines, comments, CRLF and duplicates dropped", () => {
  assert.deepEqual(P.scopedFiles(""), []);
  assert.deepEqual(P.scopedFiles("\n\r\n  \n"), []);
  assert.deepEqual(P.scopedFiles("README.md\nlib/_sage_expr.py\nsrc/runtime/types.d.ts\nweb/x.d.mts\n"), []);
  assert.deepEqual(P.scopedFiles("src/runtime/b.ts\r\nweb/worker.ts\n# a comment\nsrc/compile.ts\nsrc/runtime/b.ts\nweb/lib-chunks.mts\nweb/x.mjs\nscripts/y.cjs\n"),
    ["scripts/y.cjs", "src/compile.ts", "src/runtime/b.ts", "web/lib-chunks.mts", "web/worker.ts", "web/x.mjs"]);
  // (git's default core.quotePath: a non-ASCII name is C-quoted, octal bytes)
  assert.deepEqual(P.scopedFiles('"src/runtime/caf\\303\\251.ts"\n'), ["src/runtime/café.ts"]);
  assert.equal(P.unquoteGitPath('"a\\tb\\"c.ts"'), 'a\tb"c.ts');
});

test("the scope is the census's own file list: src/compile.ts and web/lib-chunks.mts are census files, wrapped and checked (Codex on #18510)", async () => {
  const r = await P.checkParity(ROOT, { files: ["src/compile.ts", "web/lib-chunks.mts", "README.md"] });
  const tracked = new Set<string>(r.censusFiles);
  assert.ok(tracked.has("src/compile.ts") && tracked.has("web/lib-chunks.mts"), "both are census program files");
  assert.ok(!tracked.has("README.md"));
  assert.ok(r.p1.wrapped > 100, `their sites are wrapped (${r.p1.wrapped})`);
  assert.deepEqual([...new Set(r.p1.wrappedSites.map((w: any) => w.file))].sort(), ["src/compile.ts", "web/lib-chunks.mts"], "exactly these files' sites");
});

test("parityEntriesFor: the reviewed entries whose key's file is in scope", () => {
  const table = { parity: { "src/runtime/a.ts :: f :: g ( ) #0": { kind59: "clean", tsc7: "deferred" }, "src/runtime/b.ts :: h :: k ( ) #0": { kind59: "opaque", tsc7: "deferred" } } };
  assert.deepEqual(P.parityEntriesFor(table, ["src/runtime/a.ts"]).map(([k]: [string]) => k), ["src/runtime/a.ts :: f :: g ( ) #0"]);
  assert.deepEqual(P.parityEntriesFor(table, []), []);
  assert.deepEqual(P.parityEntriesFor({}, ["src/runtime/a.ts"]), []);
});
