import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { X86_64 } from "./x86-golden";

// Shared by test/conformance-numeric.test.ts and test/conformance-numpy-{1,2}.test.ts (test/conformance-numeric.md)
export const root = join(__dirname, "../..");
export const numeric = join(root, "scripts/numeric-corpus.mjs");
export const { addGains, expectedPass, gainsFile, numpyParts, partOf } = require(numeric);

export function node(args: string[]): string {
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return run.stdout.trim();
}

// Part k of NumPy's expected-pass ratchet: its programs only, each a regression or a gain by name. (The whole corpus
// took 246 s of a node test's 300 s on a 4-vCPU CI runner; each test file is its own process, run in parallel.)
export function numpyPart(k: number) {
  // (x86-64 only: the corpus's expectations are the pinned oracle's, NumPy 2.5.1 with scipy-openblas on X86_V3, #2801;
  //  the numeric review's decision, Dec 4 2026)
  test(`numpy corpus expected-pass ratchet, part ${k}/${numpyParts}`, { skip: !X86_64 && "x86-64 only: the pinned NumPy oracle's bits" }, t => {
    t.diagnostic(node([numeric, "numpy", "--part", `${k}/${numpyParts}`]).split("\n").at(-1)!);
  });
}
