import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Emitter } from "../src/emit";
import { parse } from "../src/parse";
import { analyze } from "../src/scope";

// The interrupt matrix's census (plan-interrupt-harness r4 §5): every exported engine entry
// point (engineCall, symCall, mpCall) and every WebAssembly module that doesn't read the
// interrupt flag has an entry in the matrix web/interrupt-matrix-gen.py makes from the census.
// The matrix is a generated record, never committed: scripts/records.mjs builds it, here into a
// temporary directory, and CI compares a pull request's with its base's (a name newly without a
// case, a case lost, fewer poll sites: a reviewer's sign-off).
const root = join(__dirname, "..", "..");
const r = spawnSync(process.execPath, [join(root, "web", "interrupt-census.mjs"), "--names"], { encoding: "utf8" });
const census = JSON.parse(r.stdout);
const built = mkdtempSync(join(tmpdir(), "intr-matrix-"));
const b = spawnSync(process.execPath, [join(root, "scripts", "records.mjs"), "build", "--only", "interrupt-matrix.json", "--out", built], { encoding: "utf8" });
if (b.status !== 0) throw new Error("scripts/records.mjs build failed: " + b.stderr);
const matrix = JSON.parse(readFileSync(join(built, "interrupt-matrix.json"), "utf8"));
rmSync(built, { recursive: true, force: true });
const listed = new Set<string>();
for (const e of matrix.entries) {
  listed.add(e.transport);
  for (const t of e.covers ?? []) listed.add(t);
}

test("every exported engine entry point and every non-polling wasm module has a matrix entry", () => {
  const missing: string[] = [];
  for (const tr of ["engineCall", "symCall", "mpCall", "binCall"]) for (const n of census.transports[tr]) if (!listed.has(`${tr}:${n}`)) missing.push(`${tr}:${n}`);
  for (const m of census.transports.wasmModules) if (!m.reads_interrupt && !listed.has(`wasm:${m.module}`)) missing.push(`wasm:${m.module}`);
  assert.deepEqual(missing, [], "new entry points without a matrix entry (classify them in web/interrupt-matrix-gen.py): " + missing.join(", "));
});

test("no matrix entry names an engine entry point that no longer exists", () => {
  const known = new Set<string>();
  for (const tr of ["engineCall", "symCall", "mpCall", "binCall"]) for (const n of census.transports[tr]) known.add(`${tr}:${n}`);
  for (const m of census.transports.wasmModules) known.add(`wasm:${m.module}`);
  const stale = matrix.entries.map((e: any) => e.transport).filter((t: string) => /^(engineCall|symCall|mpCall|binCall|wasm):/.test(t) && !known.has(t));
  assert.deepEqual(stale, []);
});

test("the matrix carries the census's fingerprints", () => {
  assert.deepEqual(matrix.fingerprints, census.fingerprints);
});

test("a cheap exclusion is only an exclusion with its evidence; the counts are reported", () => {
  const by: Record<string, number> = {};
  for (const e of matrix.entries) by[e.status] = (by[e.status] ?? 0) + 1;
  console.log("interrupt matrix:", JSON.stringify(by));
  for (const e of matrix.entries) {
    if (e.status === "cheap") assert.ok(e.evidence && (e.evidence.bound || e.evidence.max_gap_ms !== undefined), `${e.id}: a cheap exclusion needs its evidence`);
  }
  // (strict: every name a case or an evidenced exclusion, as the PR must have it at merge)
  if (process.env.INTERRUPT_CENSUS_STRICT) assert.equal((by.planned ?? 0) + (by["cheap-candidate"] ?? 0), 0, "names still planned or without evidence");
});

test("the compiler's back-edge check is in the census: valid now, and a mutation of it changes the census", () => {
  assert.equal(census.fingerprints.backedges.valid, true, "a loop check in src/emit.ts no longer tests Ctrl-C's bit and calls interrupted()");
  assert.ok(census.fingerprints.backedges.sites >= 1);
  // (a copy of the tree with src/emit.ts mutated: everything else symlinked, the census pointed at it)
  const emit = readFileSync(join(root, "src", "emit.ts"), "utf8");
  const mutated = (text: string) => {
    const t = mkdtempSync(join(tmpdir(), "intr-census-"));
    try {
      for (const d of ["engine", "lib"]) symlinkSync(join(root, d), join(t, d));
      mkdirSync(join(t, "src"));
      symlinkSync(join(root, "src", "runtime"), join(t, "src", "runtime"));
      writeFileSync(join(t, "src", "emit.ts"), text);
      const r = spawnSync(process.execPath, [join(root, "web", "interrupt-census.mjs")], { encoding: "utf8", env: { ...process.env, INTERRUPT_CENSUS_ROOT: t } });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout).fingerprints.backedges;
    } finally {
      rmSync(t, { recursive: true, force: true });
    }
  };
  // the emitted check emptied (the correctness review's isolated mutation, PR #168 review): no longer valid
  const emptied = mutated(emit.replace(/^const INTR_CHECK = "[^"]*";/m, 'const INTR_CHECK = "";'));
  assert.equal(emptied.valid, false);
  assert.notDeepEqual(emptied, census.fingerprints.backedges);
  const noCtrlC = mutated(emit.replace(/^const POLL_CHECK = "[^"]*";/m, 'const POLL_CHECK = "if (POLL() & 16) interrupted();";'));
  assert.equal(noCtrlC.valid, false);
  const noAtomic = mutated(emit.replace(/^const ATOMIC_CHECK = "[^"]*";/m, 'const ATOMIC_CHECK = "if (INTR[0] & 17) interrupted();";'));
  assert.equal(noAtomic.valid, false);
  // one emitting site dropped (a loop form that no longer polls): the sites change
  const lines = emit.split("\n");
  const k = lines.findIndex((l) => /\bthis\.intrCheck\b/.test(l));
  assert.ok(k >= 0);
  const dropped = mutated(lines.filter((_, i) => i !== k).join("\n"));
  assert.equal(dropped.sites, census.fingerprints.backedges.sites - 1);
  assert.notEqual(dropped.sha, census.fingerprints.backedges.sha);
});

test("a shared Firefox loop reads the word atomically, only recorded code calls POLL", () => {
  for (const [poll, read] of [["atomic", "Atomics.load(INTR, 0)"], ["plain", "INTR[0]"], ["portable", "POLL()"]] as const) {
    const mod = parse("while True: pass\n", "<cell>");
    const emitter = new Emitter(analyze(mod), new Set<string>(), "__main__", false, false, false, poll);
    const { code } = emitter.module(mod.body, false, mod.future);
    assert.ok(code.includes(`if (${read} & 17) interrupted();`), poll);
    assert.ok(code.includes(`, ${poll === "portable" ? "POLL" : "INTR"}, interrupted} = R;`), poll);
  }
});
