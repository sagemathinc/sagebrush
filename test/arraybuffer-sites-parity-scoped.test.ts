import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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

// The check's own budget: past it every tsc run is killed (its whole process group) and the test fails at once,
// never leaving a compiler running for node --test to wait on (#18188's shard waited 36 minutes after a timeout).
// 360 s, not 180: with src/emit.ts and src/frontend.ts both changed it takes 104 to 136 s alone on a machine, and it
// ran past 180 s twice in CI, where three more of the shard's test files run beside it on 4 CPUs. Both files stay
// checked; #21608 is to make the walk cheaper.
const BUDGET_MS = 360_000;

test("the scoped parity check: tsc 7 agrees with every kind in the changed census files, and their reviewed entries are exact", { timeout: BUDGET_MS + 30_000, skip: FROM === undefined ? "SAGEBRUSH_PARITY_FILES_FROM is unset (CI's pull-request tier sets it)" : false }, async (t) => {
  t.after(() => P.stopParity());
  // (fails closed: a list that can't be read is an error, never an empty scope)
  const text = readFileSync(FROM as string, "utf8");
  const { check: files, tooSlow } = P.scopedSplit(P.scopedFiles(text));
  t.diagnostic(`scoped parity files: ${JSON.stringify(files)}`);
  if (tooSlow.length) t.diagnostic(`census kinds kept, tsc 7 cross-check deferred (WALK_TOO_SLOW, #21608): ${JSON.stringify(tooSlow)}`);
  if (!files.length) return;
  const r: any = await withBudget<any>(() => P.checkParity(ROOT, { files }), BUDGET_MS, () => P.stopParity());
  // (in scope: the changed files the census program has; the others are reported, never checked by a guess)
  const tracked = new Set<string>(r.censusFiles);
  const inScope = files.filter((f: string) => tracked.has(f));
  t.diagnostic(`scoped parity: census files ${JSON.stringify(inScope)}, not in the census ${JSON.stringify(files.filter((f: string) => !tracked.has(f)))}`);
  t.diagnostic(`scoped parity timing (ms): ${JSON.stringify(r.timing)}, wrapped ${r.p1.wrapped}`);
  assert.deepEqual(r.disagree, [], "a disagreement between TypeScript 5.9's walk and tsc 7 in a changed file");
  assert.deepEqual(r.unplaced.map((e: any) => e.line), [], "an error the wrapping caused away from any site");
  const entries = P.parityEntriesFor(G.readTable(ROOT), inScope);
  const got = r.unresolved.map((u: any) => `${u.key} ${u.kind59} ${u.tsc7}`).sort();
  const want = scopedWant(entries, got);
  assert.deepEqual(got, want, "the changed files' sites tsc 7 can't finish are exactly their reviewed parity entries (add, rekey or drop them in test/arraybuffer-sites.json)");
  // (each in-scope entry's reason is the reviewed one, as the full check requires)
  for (const [k, v] of entries as [string, any][]) assert.ok(P.PARITY_REASONS[v.tsc7] && v.reason === P.parityReason(k, v.tsc7), k);
  for (const [k, v] of entries as [string, any][]) assert.ok(v.scope === undefined || v.scope === "alone", `${k}: scope is "alone" or absent`);
});

// run()'s value, or a failure once ms have passed since run() was called: its synchronous part (the census) counts
// too, so the timer gets only what is left, and a run that ends late still fails. onTimeout stops the work run waits on.
async function withBudget<T>(run: () => Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  const t0 = Date.now();
  const p = run();
  const over = () => new Error(`the scoped parity check ran past its budget of ${ms / 1000} s; its tsc runs were stopped`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(over());
    }, Math.max(0, ms - (Date.now() - t0)));
  });
  try {
    const v = await Promise.race([p, late]);
    if (Date.now() - t0 > ms) {
      onTimeout();
      throw over();
    }
    return v;
  } finally {
    clearTimeout(timer);
  }
}

test("withBudget: a run past the budget fails and calls onTimeout, its synchronous start counted; a run within it returns its value", async () => {
  let stopped = 0;
  await assert.rejects(withBudget(() => new Promise(() => {}), 20, () => stopped++), /past its budget/);
  assert.equal(stopped, 1);
  // (a run whose synchronous part alone outlasts the budget, as the census can, still fails: Codex on #21638)
  const busy = () => { const t = Date.now(); while (Date.now() - t < 60) { /* (sync work) */ } return Promise.resolve(1); };
  await assert.rejects(withBudget(busy, 30, () => stopped++), /past its budget/);
  assert.equal(stopped, 2);
  assert.equal(await withBudget(() => Promise.resolve(7), 1000, () => stopped++), 7);
  assert.equal(stopped, 2);
});

// Polled, up to 10 s (a fixed wait failed on a busy machine: master, Dec 22 2026)
async function within10s<T>(f: () => T | null | false): Promise<T | null> {
  for (const end = Date.now() + 10_000; ; await new Promise((r) => setTimeout(r, 25))) {
    const v = f();
    if (v || Date.now() > end) return v || null;
  }
}
// The pid a stand-in's shell wrote: the file exists, empty, before the number is in it (and 0 would be this process's group)
async function writtenPid(file: string): Promise<number> {
  const pid = await within10s(() => existsSync(file) && Number(/^(\d+)\n$/.exec(readFileSync(file, "utf8"))?.[1]));
  assert.ok(pid, `a pid in ${file}`);
  return pid;
}
// Whether a process is gone: a killed one that nobody has reaped yet (a zombie) still answers signal 0, but is dead
function gone(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return true;
  }
  if (!existsSync("/proc/self/stat")) return false;
  try {
    return /^[ZX]/.test(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1)!);
  } catch {
    return true;
  }
}

test("stopParity kills a running tsc's whole process group (a shell script's grandchild too), and the run ends", async () => {
  const { mkdtempSync, writeFileSync, chmodSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "parity-stop-"));
  try {
    // (a stand-in for .bin/tsc: a shell script that starts a long-running child and waits, as the script starts
    // node and node the compiler; the child's pid is written out so the test can see it gone)
    const bin = join(dir, "fake-tsc");
    writeFileSync(bin, `#!/bin/sh\nsleep 300 &\necho $! > "${dir}/child.pid"\nwait\n`);
    chmodSync(bin, 0o755);
    const t0 = Date.now();
    const run = P.runTscAsync(bin, dir).then(() => null, (e: Error) => e);
    const child = await writtenPid(join(dir, "child.pid"));
    P.stopParity();
    const r = await run;
    assert.ok(Date.now() - t0 < 10_000, "the run ended soon after stopParity");
    assert.ok(r instanceof Error, "a killed run is an error, never a pass");
    assert.ok(await within10s(() => gone(child)), "the script's own child (the compiler's stand-in) is gone too");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a runner killed from outside (SIGKILL to its process group) takes its tsc runs with it: they are not detached (Codex on #21638)", async () => {
  const { mkdtempSync, writeFileSync, chmodSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { spawn } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "parity-runner-"));
  try {
    const bin = join(dir, "fake-tsc");
    writeFileSync(bin, `#!/bin/sh\nsleep 300 &\necho $! > "${dir}/child.pid"\nwait\n`);
    chmodSync(bin, 0o755);
    const script = join(ROOT, "scripts/arraybuffer-sites-parity.mjs");
    // (a runner in its own group, as node --test's child is in CI's shell)
    const runner = spawn(process.execPath, ["-e", `import(${JSON.stringify(script)}).then((P) => P.runTscAsync(${JSON.stringify(bin)}, ${JSON.stringify(dir)}))`], { detached: true, stdio: "ignore" });
    const child = await writtenPid(join(dir, "child.pid"));
    process.kill(-(runner.pid as number), "SIGKILL");
    assert.ok(await within10s(() => gone(child)), "the compiler's stand-in died with its runner");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The reviewed entries the scoped check expects, given what tsc 7 flagged (got).  An entry marked "scope":"alone"
// is a site tsc 7 can't finish only when its file is checked on its own (its TS2589 instantiation limit depends on
// what else is in the program: src/emit.ts alone hits it at Emitter.introspectionCall's keywords map, the whole tree
// doesn't): required when this run flags it, tolerated when it doesn't.  Every other entry is required.
function scopedWant(entries: [string, any][], got: string[]): string[] {
  const flagged = new Set(got);
  const line = ([k, v]: [string, any]) => `${k} ${v.kind59} ${v.tsc7}`;
  return entries.filter((e) => e[1].scope !== "alone" || flagged.has(line(e))).map(line).sort();
}

test("scopedWant: a \"scope\":\"alone\" entry is required when flagged and tolerated when not; any other entry is required", () => {
  const plain: [string, any] = ["src/a.ts :: f :: g ( ) #0", { kind59: "clean", tsc7: "too-deep" }];
  const alone: [string, any] = ["src/a.ts :: f :: h ( ) #0", { kind59: "clean", tsc7: "too-deep", scope: "alone" }];
  const p = "src/a.ts :: f :: g ( ) #0 clean too-deep", a = "src/a.ts :: f :: h ( ) #0 clean too-deep";
  assert.deepEqual(scopedWant([plain, alone], [p, a]), [p, a], "flagged: required, so an exact match");
  assert.deepEqual(scopedWant([plain, alone], [p]), [p], "not flagged: tolerated");
  assert.deepEqual(scopedWant([plain, alone], [a]), [p, a], "a plain entry not flagged is still missing");
  assert.deepEqual(scopedWant([plain], [p, a]), [p], "a flagged site with no entry still fails the comparison");
});

test("scopedSplit: the too-slow list is exact file names (no wildcard), each with a reason; a new file beside them stays in scope", () => {
  for (const [f, why] of Object.entries(P.WALK_TOO_SLOW)) {
    assert.ok(/^[\w./-]+\.ts$/.test(f) && !/[*?]/.test(f), `${f}: a plain file name`);
    assert.ok(typeof why === "string" && why.length > 20, `${f}: a reason`);
  }
  assert.deepEqual(P.scopedSplit(["src/jit/ir.ts", "src/jit/new-pass.ts", "src/compile.ts"]),
    { check: ["src/jit/new-pass.ts", "src/compile.ts"], tooSlow: ["src/jit/ir.ts"] });
});

test("a file on the too-slow list is left unwrapped while a census file not on it is still wrapped and cross-checked (coordinator's condition, #18188)", async () => {
  // (a stand-in list naming web/lib-chunks.mts, so the real tree shows both sides in one run)
  const list = { "web/lib-chunks.mts": "a stand-in for a file tsc 7's walk can't finish" };
  const r = await P.checkParity(ROOT, { files: ["src/compile.ts", "web/lib-chunks.mts"], walkTooSlow: list });
  const files = new Set(r.p1.wrappedSites.map((w: any) => w.file));
  assert.ok(files.has("src/compile.ts"), "src/compile.ts, not on the list, is wrapped");
  assert.ok(!files.has("web/lib-chunks.mts"), "web/lib-chunks.mts, on the list, is left unwrapped");
  assert.ok((r.p1.skipped["walk-too-slow"] ?? 0) > 0, "its sites are counted as left out");
  assert.deepEqual(r.disagree, [], "src/compile.ts is cross-checked (and agrees)");
  // (its sites keep TypeScript 5.9's census kinds: the census itself is not filtered)
  assert.ok(r.censusFiles.includes("web/lib-chunks.mts"), "still a census file");
  // (the long tier's own check: every skip reason is a known one, walk-too-slow included; Codex on #21638)
  for (const k of Object.keys(r.p1.skipped)) assert.ok(P.SKIPS.includes(k), `skip reason ${k} is in SKIPS`);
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
