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
  t.diagnostic(`scoped parity timing (ms): ${JSON.stringify(r.timing)}, wrapped ${r.p1.wrapped}`);
  assert.deepEqual(r.disagree, [], "a disagreement between TypeScript 5.9's walk and tsc 7 in a changed file");
  assert.deepEqual(r.unplaced.map((e: any) => e.line), [], "an error the wrapping caused away from any site");
  const want = P.parityEntriesFor(G.readTable(ROOT), files).map(([k, v]: [string, any]) => `${k} ${v.kind59} ${v.tsc7}`).sort();
  const got = r.unresolved.map((u: any) => `${u.key} ${u.kind59} ${u.tsc7}`).sort();
  assert.deepEqual(got, want, "the changed files' sites tsc 7 can't finish are exactly their reviewed parity entries (add, rekey or drop them in test/arraybuffer-sites.json)");
});

test("scopedFiles: census-tracked TypeScript and JavaScript under src/runtime/ and web/, deduplicated and sorted; anything else, blank lines and comments dropped", () => {
  assert.deepEqual(P.scopedFiles(""), []);
  assert.deepEqual(P.scopedFiles("\n\n  \n"), []);
  assert.deepEqual(P.scopedFiles("README.md\nlib/_sage_expr.py\nsrc/compile.ts\ntest/x.test.ts\n"), []);
  assert.deepEqual(P.scopedFiles("src/runtime/b.ts\nweb/worker.ts\n# a comment\nsrc/runtime/a.ts\nsrc/runtime/b.ts\nsrc/runtime/types.d.ts\nweb/x.mjs\n"), ["src/runtime/a.ts", "src/runtime/b.ts", "web/worker.ts", "web/x.mjs"]);
});

test("parityEntriesFor: the reviewed entries whose key's file is in scope", () => {
  const table = { parity: { "src/runtime/a.ts :: f :: g ( ) #0": { kind59: "clean", tsc7: "deferred" }, "src/runtime/b.ts :: h :: k ( ) #0": { kind59: "opaque", tsc7: "deferred" } } };
  assert.deepEqual(P.parityEntriesFor(table, ["src/runtime/a.ts"]).map(([k]: [string]) => k), ["src/runtime/a.ts :: f :: g ( ) #0"]);
  assert.deepEqual(P.parityEntriesFor(table, []), []);
  assert.deepEqual(P.parityEntriesFor({}, ["src/runtime/a.ts"]), []);
});
