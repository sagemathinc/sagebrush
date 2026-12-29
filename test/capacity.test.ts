import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The memory collector and the guards' figure (lib/_capacity.py, item D0,
// plan-d0-capacity-r2): capacity() is the memory observed free; heap_figure() is the total the guards take their share
// of, pyjs's own figure unchanged; poly_share(), the default budget of a
// polynomial factorization, and room(), a dense polynomial's coefficient list,
// follow free memory.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";

// (made-up /proc and /sys: cgroup v1 and v2, resource limits, Windows, the
// reserve, the snapshots: the same text from python3 and from Sagebrush,
// and the one recorded)
test("the collector on made-up systems: the same from python3 and from Sagebrush, as recorded", () => {
  const want = readFileSync(TEST + "capacity_cases.expected", "utf8");
  for (const [who, cmd, args] of [["python3", "python3", ["-I"]], ["sagebrush", process.execPath, [CLI]]] as [string, string, string[]][]) {
    const dir = mkdtempSync(join(tmpdir(), "sb-capacity-"));
    try {
      const got = execFileSync(cmd, [...args, TEST + "capacity_cases.py", dir], { encoding: "utf8" });
      const w = want.split("\n"), g = got.split("\n");
      for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${who} line ${i + 1}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// (the ctypes sources themselves, against fake system libraries: every call typed, what each reads, a
// failing call said; CPython only, pyjs has no ctypes; the pypi workflow runs it on macOS and Windows too)
test("the macOS and Windows sources through ctypes: typed calls, free + inactive pages, a job without a memory limit, failures named", () => {
  assert.match(execFileSync("python3", ["-I", TEST + "capacity_ctypes_cases.py"], { encoding: "utf8" }), /^ok: the ctypes sources/m);
});

const sage = (code: string, heap = 256) =>
  execFileSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "--sage", "-c", code], { encoding: "utf8", timeout: 120000 });

// pyjs's guards keep their figure exactly (a mutant feeding capacity() into
// heap_figure fails here); each guard's predicate at its exact boundary; and
// where the enforced cap and the observed headroom cross, the refusal is the
// cap's (limit_bytes), with the headroom only recorded (D0-SEM-R1-1)
test("the guards: pyjs's figure unchanged, each predicate at need = cap and cap + 1, the cap enforced where it and the headroom cross", () => {
  const code = String.raw`
import sys, math, _capacity as C, _sage_ffmat as M, sage_all as S
MiB = 1 << 20
print(C.heap_figure() == sys._sagebrush_heap_limit == M._heap_limit(), S._prime_cells() == sys._sagebrush_heap_limit // 16)
real = C.heap_figure
def with_total(t, f):
    C.heap_figure = lambda: t
    try:
        return f()
    except (NotImplementedError, MemoryError) as e:
        return ("refused", e.need_bytes, e.limit_bytes, e.capacity["bytes"])
    finally:
        C.heap_figure = real
F = GF(7)
need = 10 * 10 * M._entry_cost(F)
print(with_total(4 * need, lambda: M._admit_size(F, 10, 10)), with_total(4 * need - 1, lambda: M._admit_size(F, 10, 10))[:3])
vneed = 100 * M._entry_cost(F)
print(with_total(4 * vneed, lambda: M._admit_vector(F, 100)), with_total(4 * vneed - 1, lambda: M._admit_vector(F, 100))[:3])
sneed = 1000 + math.isqrt(999)
print(with_total(16 * sneed, lambda: S._admit_prime_sieve(0, 1000, "primes")), with_total(16 * sneed - 1, lambda: S._admit_prime_sieve(0, 1000, "primes"))[:3])
# cap 256 MiB, need about 303 MiB, headroom 700 MiB: refused at the cap
C._set_sources(root="/nonexistent", rlimits={}, runtime=lambda: [("wasm engine", 700 * MiB, 0)])
print(with_total(1 << 30, lambda: M._admit_size(F, 1450, 1450)))
# need about 732 MiB (RDF, 1600 x 1600), above both: refused at the cap
print(with_total(1 << 30, lambda: M._admit_size(RDF, 1600, 1600))[1:])
# the reverse: cap 1 GiB, headroom 200 MiB, need about 303 MiB: admitted, as
# the guard's predicate says; the headroom is what capacity() reports
C._set_sources(root="/nonexistent", rlimits={}, runtime=lambda: [("wasm engine", 200 * MiB, 0)])
print(with_total(4 << 30, lambda: M._admit_size(F, 1450, 1450)), C.capacity()["bytes"] // MiB)
# capacity unknown: the cap still enforced, the record says so
C._set_sources(root="/nonexistent", rlimits={}, runtime=lambda: [])
print(with_total(1 << 30, lambda: M._admit_size(F, 1450, 1450)))
C._set_sources()
`;
  assert.equal(sage(code), [
    "True True",
    "(10, 10) ('refused', 15100, 15099)",
    "100 ('refused', 15100, 15099)",
    "None ('refused', 1031, 1030)",
    "('refused', 317477500, 268435456, 734003200)",
    "(768000000, 268435456, 734003200)",
    "(1450, 1450) 200",
    "('refused', 317477500, 268435456, None)",
    "",
  ].join("\n"));
});

// room(), what a dense polynomial's coefficient list may take: what is left less the reserve, at least a quarter of
// it; a WebAssembly engine's own row left out; a quarter of the total where nothing can be read
test("room: the memory left less its reserve, or a quarter of it", () => {
  const code = String.raw`
import sys
sys.path.insert(0, sys.argv[1])
import _capacity as C
MiB = 1 << 20
def room(*parts):
    C._set_sources(root="/nonexistent", platform="linux", rlimits={}, runtime=lambda: list(parts))
    return C.room()
print(room(("a row", 4096 * MiB, 0)) == 4096 * MiB - 256 * MiB - -(-4096 * MiB // 10))
print(room(("a row", 4096 * MiB, 3996 * MiB)) == 25 * MiB, room(("a row", MiB, 2 * MiB)))
print(room(("a row", 4096 * MiB, 3996 * MiB), ("wasm engine", 4096 * MiB, 4096 * MiB)) == 25 * MiB)
print(room(("wasm engine", 4096 * MiB, 0)) == C.heap_figure() // 4)
`;
  assert.equal(execFileSync("python3", ["-I", "-c", code, __dirname + "/../../lib"], { encoding: "utf8" }), "True\nTrue 0\nTrue\nTrue\n");
});

// The share reaches the wasm engine before a dispatch, at most 250 ms old:
// applied exactly and said so; a long call (or calls within 250 ms) keeps it;
// none, -1 and anything out of range give the default 512 MiB
test("the poly share: pushed before a dispatch, applied exactly, kept for 250 ms; none or out of range is the default", () => {
  const code = String.raw`
import json, time, _sbengine, _capacity as C
real_share = C.poly_share
c = (1 << 2000) + 7
req = json.dumps({"fn": "factor", "f": [str(-c * c), "0", "1"]})
def factor():
    r = json.loads(_sbengine.call(req))
    return len(r["ok"]["factors"]) if "ok" in r else r["error"]
print(factor())
time.sleep(0.26)
C.poly_share = lambda: 1024
print(factor())
C.poly_share = lambda: None
print(factor())
time.sleep(0.26)
print(factor())
# (1.5 is Sage's RealNumber here)
for bad in (-5, 2 ** 40, 1.5, "x"):
    time.sleep(0.26)
    C.poly_share = lambda bad=bad: 1024 if bad is None else bad
    print(repr(bad), factor())
# the real share, under a small observed headroom (400000 bytes free:
# share_of gives 100000): x^2 - 1 still factors
C.poly_share = real_share
C._set_sources(root="/nonexistent", rlimits={}, runtime=lambda: [("wasm engine", 400000, 0)])
time.sleep(0.26)
print(C.poly_share(), json.loads(_sbengine.call(json.dumps({"fn": "factor", "f": ["-1", "0", "1"]})))["ok"]["factors"])
C._set_sources()
# a Ctrl-C the collector's Python code sees is the program's, not lost
time.sleep(0.26)
def ctrl_c():
    raise KeyboardInterrupt
C.poly_share = ctrl_c
try:
    factor()
    for i in range(10 ** 6):
        pass
    print("not interrupted")
except KeyboardInterrupt:
    print("KeyboardInterrupt")
`;
  const out = sage(code).split("\n");
  assert.equal(out[0], "2");
  assert.match(out[1], /resource limit exceeded \(memory in .*; the limit, 1024 bytes, is this factorization's share of the memory observed free\); not factored/);
  // (within 250 ms of the push: the share is still the one pushed)
  assert.match(out[2], /the limit, 1024 bytes/);
  assert.equal(out[3], "2");
  assert.deepEqual(out.slice(4, 8), ["-5 2", "1099511627776 2", "1.50000000000000 2", "'x' 2"]);
  assert.equal(out[8], "100000 [[['-1', '1'], 1], [['1', '1'], 1]]");
  assert.equal(out[9], "KeyboardInterrupt");
});

// The engine total's certification bit (no-cliffs C r17 section 1.3): a
// Ctrl-C that _capacity.engine_uncertified sees, on the push before a
// dispatch, is the program's: delivered once, not lost (the correctness review's
// CORR-C2A-3) and not delivered again to a later call
test("a Ctrl-C engine_uncertified sees is delivered once, not lost or repeated", () => {
  const code = String.raw`
import json, time, _sbengine, _capacity as C
req = json.dumps({"fn": "factor", "f": ["-1", "0", "1"]})
def ctrl_c():
    raise KeyboardInterrupt
time.sleep(0.26)
C.engine_uncertified = ctrl_c
try:
    _sbengine.call(req)
    for i in range(10 ** 6):
        pass
    print("first: not interrupted")
except KeyboardInterrupt:
    print("first: KeyboardInterrupt")
C.engine_uncertified = lambda: True
time.sleep(0.26)
try:
    _sbengine.call(req)
    for i in range(10 ** 6):
        pass
    print("second: not interrupted")
except KeyboardInterrupt:
    print("second: KeyboardInterrupt")
`;
  const out = sage(code).trim().split("\n");
  assert.deepEqual(out.slice(-2), ["first: KeyboardInterrupt", "second: not interrupted"]);
});

// The push is optional both ways: an engine without the export (one built
// before D0, or another module) is left alone; a share is pushed once per
// 250 ms per instance (just before expiry: not; at it: again), and at once
// to a new instance
test("pushShare: an engine without sb_set_memory_share is left alone; once per 250 ms, at once to a new instance", () => {
  const E = require("../src/runtime/engine");
  const old: any = { memory: null };
  E.pushShare(old);
  const pushed: number[] = [];
  const a: any = { sb_set_memory_share: (v: number) => pushed.push(v) };
  const b: any = { sb_set_memory_share: (v: number) => pushed.push(-v - 10) };
  E.pushShare(a);
  E.pushShare(a);
  E.pushShare(b);
  assert.equal(pushed.length, 2);
  assert.ok(Number.isInteger(pushed[0]) && pushed[0] >= -1 && pushed[0] <= 2 ** 32, String(pushed[0]));
  // the boundary on a monotonic clock (injected): 249.999 ms after a push,
  // none; at 250 ms and after, again
  let t = 1000;
  E.setShareClock(() => t);
  try {
    const at: number[] = [];
    const c: any = { sb_set_memory_share: () => at.push(t) };
    E.pushShare(c);
    t = 1249.999;
    E.pushShare(c);
    t = 1250;
    E.pushShare(c);
    t = 1499.999;
    E.pushShare(c);
    t = 1500.5;
    E.pushShare(c);
    assert.deepEqual(at, [1000, 1250, 1500.5]);
  } finally {
    E.setShareClock(null);
  }
});

// One freshness budget across the two caches (CORR-PR122-3): the
// collector's 250 ms snapshot and the host's 250 ms between pushes.  The
// host's window starts at the observation, not at its push: a replacement
// engine handed a 249 ms old share gets a fresh one at 250 ms, never one
// up to 498 ms old.  Both clocks on one injected timeline.
test("pushShare and poly_share: a share applied is never more than 250 ms old, a replacement engine within the collector's window too", async () => {
  const c = require("../src/compile");
  await (c.initParser && c.initParser());
  const E = require("../src/runtime/engine");
  c.R.importModule("sys").path.push(c.libDir());
  const run = (code: string) => c.execModule(code, "<capacity>", "__capacity__");
  let t = 0;
  E.setShareClock(() => t);
  try {
    run(`import _capacity as C, builtins
builtins._sb_t = [0.0]
builtins._sb_free = [1 << 30]
C._set_sources(root="/nonexistent", platform="linux", rlimits={}, runtime=lambda: [("made-up", builtins._sb_free[0], 0)], clock=lambda: builtins._sb_t[0])`);
    const at = (ms: number, free?: number) => {
      t = ms;
      run(`import builtins\nbuiltins._sb_t[0] = ${ms / 1000}` + (free === undefined ? "" : `\nbuiltins._sb_free[0] = ${free}`));
    };
    const got: [string, number, number][] = [];
    const engine = (name: string): any => ({ sb_set_memory_share: (v: number) => got.push([name, t, v]) });
    const a = engine("a"), b = engine("b");
    at(0);
    E.pushShare(a);
    const full = got[0][2];
    assert.ok(full > 0, String(full));
    at(249, 0); // (free memory gone; the collector's snapshot is 249 ms old)
    E.pushShare(b); // (a replacement engine: pushed at once, the snapshot's share)
    at(249.999);
    E.pushShare(b); // (the observation is 249.999 ms old: kept)
    at(250);
    E.pushShare(b); // (250 ms: a fresh observation, zero)
    at(498);
    E.pushShare(b);
    assert.deepEqual(got, [["a", 0, full], ["b", 249, full], ["b", 250, 0]]);
  } finally {
    E.setShareClock(null);
    run("import _capacity as C\nC._set_sources()");
  }
});

// capacity()["domains"] on each runtime's real basis (plan-d0-domains-r2
// §2.1, the correctness review's check): every row's domains as the source table says, the
// set as the rule gives it, all six on a Linux host whose OS rows are
// readable; in Sagebrush the engine's and the JS heap's rows come from the
// runtime (capacity_parts), not from Python
test("the domains on the real basis: python3 and Sagebrush, each row by the source table, the set by the rule", () => {
  for (const [who, cmd, args] of [["python3", "python3", ["-I"]], ["sagebrush", process.execPath, [CLI]], ["sagebrush --sage", process.execPath, [CLI, "--sage"]]] as [string, string, string[]][]) {
    const out = execFileSync(cmd, [...args, TEST + "capacity_domains_real.py"], { encoding: "utf8" }).trim();
    assert.ok(out.startsWith("domains ok"), `${who}: ${out}`);
    if (who !== "python3") assert.ok(out.includes("'wasm engine', 'js heap'"), `${who}: ${out}`);
  }
});

// (the fact the RLIMIT_DATA row rests on: on Node, an ArrayBuffer's backing
// store and a WebAssembly Memory's pages are in this process's VmData, so
// the row counts js-arraybuffer and wasm-*; Linux only)
test("VmData counts an ArrayBuffer and a wasm Memory's growth (Node, Linux)", { skip: process.platform !== "linux" }, () => {
  const vmData = () => Number(/VmData:\s+(\d+) kB/.exec(readFileSync("/proc/self/status", "utf8"))![1]) * 1024;
  const MiB = 1 << 20;
  const a0 = vmData();
  const buf = new ArrayBuffer(64 * MiB);
  new Uint8Array(buf).fill(1);
  const a1 = vmData();
  const mem = new WebAssembly.Memory({ initial: 1, maximum: 2048 });
  const m0 = vmData();
  mem.grow(1024);
  new Uint8Array(mem.buffer).fill(1);
  const m1 = vmData();
  assert.ok(a1 - a0 >= 60 * MiB, `ArrayBuffer: VmData +${(a1 - a0) / MiB} MiB`);
  assert.ok(m1 - m0 >= 60 * MiB, `wasm Memory: VmData +${(m1 - m0) / MiB} MiB`);
  assert.ok(buf.byteLength > 0 && mem.buffer.byteLength > 0);
});

// /proc/self/limits (C delta plan-c-rlimit-pyjs r1): pyjs has no resource
// module, so on Linux the soft RLIMIT_AS and RLIMIT_DATA come from the
// process's own /proc/self/limits (Node's or Bun's fs: the host's procfs,
// /proc/self the process running pyjs).  The parser, the order and the rows
// are capacity_cases.py's (sections 19-22, both runtimes); here the real
// file, under Node and under Bun: the limits now, and explicit soft limits
// set by the shell that then becomes pyjs (the same process's limits, read
// both ways: magma's N2), each figure exactly x 1024 and its usage measured
// (VmSize, VmData: an address-space figure, never asserted as headroom:
// magma's N1); and a real denied read.  (A runner's own cgroup or finite
// RLIMIT is fine here: the figures are compared, not assumed.)
test("pyjs reads RLIMIT_AS and RLIMIT_DATA from the real /proc/self/limits, under Node and Bun", { skip: process.platform !== "linux" }, () => {
  const probe = String.raw`
import _capacity as C
C._set_sources(platform="linux")
rec = C.capacity()
print("RL", C._rlimit("RLIMIT_AS"), C._rlimit("RLIMIT_DATA"))
print("UNK", sorted(u for u in rec["unknown_parts"] if u.startswith("RLIMIT") and not u.endswith(" usage")))
print("ROWS", sorted((b["source"], b["limit"], b["used"] is not None and b["used"] > 0) for b in rec["basis"] if b["source"].startswith("RLIMIT")))
C._set_sources()
`;
  const bun = execFileSync("sh", ["-c", "command -v bun"], { encoding: "utf8" }).trim();
  assert.ok(bun, "bun is on PATH (CI's pinned bun): the Bun run is required");
  const line = (out: string, tag: string) => out.split("\n").find((l) => l.startsWith(tag + " ")) ?? "";
  const bytes = (k: string) => (k === "unlimited" ? "None" : String(BigInt(k) * 1024n));
  // (64 GiB of address space and 48 GiB of data, or the hard limit where it
  // is lower: a soft limit can't pass it.  Each step fails closed before
  // the exec: a ulimit that fails exits 97, so pyjs never runs on limits
  // other than the ones intended, and execFileSync throws; the intended
  // figure is printed, WANT, and compared too: the correctness review's #231 hardening)
  const soft = (flag: string, kib: number) =>
    `h=$(ulimit -H ${flag}) || exit 97; if [ "$h" = unlimited ] || [ "$h" -gt ${kib} ]; then h=${kib}; fi; ulimit -S ${flag} "$h" || exit 97; echo "WANT ${flag} $h";`;
  for (const [who, runtime] of [["node", process.execPath], ["bun", bun]]) {
    const run = (ulimits: string) =>
      execFileSync("sh", ["-c", `${ulimits} echo "SH $(ulimit -S -v) $(ulimit -S -d)"; exec "$0" "$1" --sage -c "$2"`, runtime, CLI, probe], { encoding: "utf8", timeout: 120000 });
    for (const [label, ulimits] of [["now", ""], ["set", soft("-v", 67108864) + " " + soft("-d", 50331648)]]) {
      const out = run(ulimits);
      const [, v, d] = line(out, "SH").split(" ");
      if (label === "set") {
        assert.ok(v !== "unlimited" && d !== "unlimited", `${who}: both soft limits set: ${line(out, "SH")}`);
        assert.equal(line(out, "WANT -v"), `WANT -v ${v}`, `${who}: the intended RLIMIT_AS is the one in force`);
        assert.equal(line(out, "WANT -d"), `WANT -d ${d}`, `${who}: the intended RLIMIT_DATA is the one in force`);
      }
      assert.equal(line(out, "RL"), `RL ${bytes(v)} ${bytes(d)}`, `${who} ${label}`);
      assert.equal(line(out, "UNK"), "UNK []", `${who} ${label}`);
      const rows = [["RLIMIT_AS", v], ["RLIMIT_DATA", d]].filter(([, k]) => k !== "unlimited").map(([n, k]) => `('${n}', ${bytes(k)}, True)`);
      assert.equal(line(out, "ROWS"), `ROWS [${rows.join(", ")}]`, `${who} ${label}`);
    }
  }
});

// a /proc/self/limits that can't be read (denied: mode 000) is unknown,
// never unlimited (not as root, who reads it anyway)
test("a denied /proc/self/limits is unknown, never unlimited", { skip: process.platform !== "linux" || process.getuid?.() === 0 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-limits-"));
  try {
    mkdirSync(join(dir, "proc", "self"), { recursive: true });
    const p = join(dir, "proc", "self", "limits");
    writeFileSync(p, "Limit                     Soft Limit           Hard Limit           Units     \nMax data size             unlimited            unlimited            bytes     \nMax address space         unlimited            unlimited            bytes     \n");
    chmodSync(p, 0);
    const out = sage(String.raw`
import _capacity as C
C._set_sources(root=${JSON.stringify(dir)}, platform="linux", runtime=lambda: [])
print("DENIED", C._rlimit("RLIMIT_AS"), C._rlimit("RLIMIT_DATA"), sorted(u for u in C.capacity()["unknown_parts"] if u.startswith("RLIMIT")))
C._set_sources()
`);
    assert.match(out, /^DENIED False False \['RLIMIT_AS', 'RLIMIT_DATA'\]$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --max-old-space-size as Node applies it (#6674): NODE_OPTIONS first, then
// the command line, the last flag winning, so the command line's overrides
// NODE_OPTIONS' (before, NODE_OPTIONS' 32 MiB was taken over the command
// line's 256 MiB)
test("the heap figure from --max-old-space-size: the command line's over NODE_OPTIONS', the last one in each", () => {
  const MiB = 2 ** 20;
  const out = execFileSync(process.execPath, ["--max-old-space-size=256", CLI, "-c", "print(__import__('_capacity').heap_figure())"], {
    encoding: "utf8", timeout: 120000, env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=32" },
  });
  assert.equal(Number(out.trim()), 256 * MiB);
  const HEAP = JSON.stringify(require.resolve("../src/runtime/heap"));
  for (const [opts, argv, want] of [
    ["--max-old-space-size=256", ["--max-old-space-size=96"], 96],
    ["--max-old-space-size=64", ["--max-old-space-size=256", "--max_old_space_size=128"], 128],
    ["--max-old-space-size=256 --max_old_space_size=64", [], 64],
    ["--max-old-space-size=128", [], 128],
    ["", ["--max-old-space-size=96"], 96],
  ] as [string, string[], number][]) {
    const got = execFileSync(process.execPath, [...argv, "-e", `console.log(require(${HEAP}).heapLimit())`], {
      encoding: "utf8", env: { ...process.env, NODE_OPTIONS: opts },
    });
    assert.equal(Number(got.trim()), want * MiB, `NODE_OPTIONS=${JSON.stringify(opts)} ${argv.join(" ")}`);
  }
});

// The rest of Node's reading of these flags (Codex review of #11115), each
// case's figure checked against Node 24.21.0's own heap_size_limit: a value
// V8 refuses as out of bounds keeps the one before; 0 (or none) restores
// V8's own sizing; "+128" is 128; NODE_OPTIONS' double quotes group words
// and are dropped, a backslash escaping within them; and
// --max-old-space-size-percentage, wherever it is, takes precedence
test("the heap figure from --max-old-space-size: out-of-bounds values, 0, signs, quotes, the percentage flag", () => {
  const MiB = 2 ** 20;
  const HEAP = JSON.stringify(require.resolve("../src/runtime/heap"));
  const limit = (opts: string, argv: string[]) => {
    const r = spawnSync(process.execPath, [...argv, "-e", `console.log(require(${HEAP}).heapLimit())`], {
      encoding: "utf8", env: { ...process.env, NODE_OPTIONS: opts },
    });
    assert.equal(r.status, 0, r.stderr);
    return Number(r.stdout.trim());
  };
  const auto = limit("", []);
  for (const [opts, argv, want] of [
    ["--max-old-space-size=128", ["--max-old-space-size=18446744073709551615"], 128 * MiB],
    ["--max-old-space-size=128", ["--max-old-space-size=9223372036854775808"], 128 * MiB],
    ["--max-old-space-size=128", ["--max-old-space-size=-1"], 128 * MiB],
    ["--max-old-space-size=256", ["--max-old-space-size=0"], auto],
    ["--max-old-space-size=256 --max-old-space-size=0", [], auto],
    ["--max-old-space-size=256", ["--max-old-space-size="], auto],
    ["--max-old-space-size=256", ["--max-old-space-size=+128"], 128 * MiB],
    ["--max-old-space-size=256 --max-old-space-size=+128", [], 128 * MiB],
    ["--max-old-space-size=256", ["--max-old-space-size=00128"], 128 * MiB],
    ['--max-old-space-size=256 "--max-old-space-size=128"', [], 128 * MiB],
    ['"--max-old-space-size"=128', [], 128 * MiB],
    ['--max-old-space-size=256 --title="app --max-old-space-size=128 worker"', [], 256 * MiB],
    ['--max-old-space-size=256 "--title=a\\" --max-old-space-size=128"', [], 256 * MiB],
    ["--max-old-space-size=256 --title=app\\ --max-old-space-size=128", [], 128 * MiB],
    ["--title=a\tb --max-old-space-size=128", [], 128 * MiB],
  ] as [string, string[], number][]) assert.equal(limit(opts, argv), want, `NODE_OPTIONS=${JSON.stringify(opts)} ${argv.join(" ")}`);
  // (percentages of this machine's memory (or the process's constraint, where there is one) that come to 256 and 384 MiB)
  const os = require("node:os");
  const c = process.constrainedMemory(), mem = c > 0 && c < 2 ** 64 ? c : os.totalmem();
  const [p1, p2] = [256 * MiB, 384 * MiB].map((n) => (100 * n) / mem);
  for (const [opts, argv, p] of [
    ["--max-old-space-size=128", ["--max-old-space-size=256", `--max-old-space-size-percentage=${p2}`], p2],
    [`--max-old-space-size-percentage=${p1}`, ["--max-old-space-size=128"], p1],
    [`--max-old-space-size-percentage=${p1}`, [`--max_old_space_size_percentage=${p2}`], p2],
  ] as [string, string[], number][]) {
    // (as Node figures it (#14031): the memory in whole MiB times P / 100, truncated)
    assert.equal(limit(opts, argv), Math.trunc((Math.floor(mem / MiB) * p) / 100) * MiB, `NODE_OPTIONS=${JSON.stringify(opts)} ${argv.join(" ")}`);
  }
});

// The second Codex review of #11115: a percentage as the next word or in hexadecimal, in whole MiB (rounded down,
// none restoring V8's own sizing); -0; MiB wrapping past 2**64 bytes; NODE_OPTIONS read up to its first word that is
// not an option or an option's value.  Each figure is the old space Node itself took: its heap_size_limit is that of a
// plain --max-old-space-size of the figure.  The percentage is figured as Node 24 does (#14031): the memory in whole MiB
// times P / 100, truncated, so no row depends on how many bytes past a whole MiB this machine's memory is
test("the heap figure from --max-old-space-size: the percentage's forms and rounding, -0, wrapped MiB, a bare word", () => {
  const MiB = 2 ** 20;
  const HEAP = JSON.stringify(require.resolve("../src/runtime/heap"));
  const run = (opts: string, argv: string[]) => {
    const r = spawnSync(process.execPath, [...argv, "-e", `console.log(require(${HEAP}).heapLimit(), require("v8").getHeapStatistics().heap_size_limit)`], {
      encoding: "utf8", env: { ...process.env, NODE_OPTIONS: opts },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split(" ").map(Number);
  };
  const auto = run("", [])[0];
  const os = require("node:os");
  const c = process.constrainedMemory(), mem = c > 0 && c < 2 ** 64 ? c : os.totalmem();
  // (percentages of this machine's memory that come to 300.9 MiB, about 384 MiB as k / 2**20 for the hexadecimal
  // form, and half a MiB)
  const p1 = (100 * 300.9 * MiB) / mem, k = Math.round(((100 * 384 * MiB) / mem) * 2 ** 20), tiny = (100 * 0.5 * MiB) / mem;
  const hex = `0x${k.toString(16)}p-20`, pHex = k / 2 ** 20;
  const nodePct = (p: number) => Math.trunc((Math.floor(mem / MiB) * p) / 100) * MiB;
  for (const [opts, argv, want] of [
    ["--max-old-space-size=128", ["--max-old-space-size=17592186044544"], 128 * MiB],
    ["--max-old-space-size=256", ["--max-old-space-size=-0"], auto],
    ["--max-old-space-size=256 --max-old-space-size=-00", [], auto],
    ['--max-old-space-size=128 filler "--max-old-space-size=256"', [], 128 * MiB],
    ["--max-old-space-size=128 --expose-gc filler --max-old-space-size=256", [], 128 * MiB],
    ["--max-old-space-size=128 --title filler --max-old-space-size=256", [], 256 * MiB],
    ["--max-old-space-size=128 --expose_gc --max-old-space-size=256", [], 256 * MiB],
    ["--max-old-space-size=128", ["--max-old-space-size-percentage=" + p1], 300 * MiB],
    ["--max-old-space-size=128", ["--max-old-space-size=256", "--max-old-space-size-percentage", String(p1)], 300 * MiB],
    [`--max-old-space-size-percentage ${p1} --max-old-space-size=128`, [], 300 * MiB],
    ["--max-old-space-size=128", ["--max-old-space-size-percentage=" + hex], nodePct(pHex)],
    ["--max-old-space-size=128", ["--max-old-space-size-percentage=" + tiny], auto],
  ] as [string, string[], number][]) {
    const [got, hsl] = run(opts, argv), what = `NODE_OPTIONS=${JSON.stringify(opts)} ${argv.join(" ")}`;
    assert.equal(got, want, what);
    if (want !== auto) assert.equal(hsl, run("", [`--max-old-space-size=${want / MiB}`])[1], `${what}: Node's own old space`);
  }
  // (a size V8 takes but past the whole heap is clamped to it: Node's heap_size_limit, not 2**44 - 1 MiB.  On a host
  // of 512 MiB or less Node itself cannot start with that size ("GC during deserialization"), so the row is checked
  // only where a plain Node starts with it)
  const BIG = "--max-old-space-size=9223372036854775807";
  if (spawnSync(process.execPath, [BIG, "-e", "0"], { env: { ...process.env, NODE_OPTIONS: "" } }).status === 0) {
    const [big, bigHsl] = run("", [BIG]);
    assert.equal(big, bigHsl, BIG);
  }
});

// oldSpaceFlag on made-up processes: a process memory constraint, where there is one, is what the percentage is of;
// without an os module the size flag's figure stays
test("oldSpaceFlag: the percentage of the process's memory constraint where there is one, else the machine's memory", () => {
  const { oldSpaceFlag } = require("../src/runtime/heap");
  const GiB = 2 ** 30;
  const proc = (opts: string, execArgv: string[], total: number | null, constrained = 0) => ({
    process: { env: { NODE_OPTIONS: opts }, execArgv, constrainedMemory: () => constrained, getBuiltinModule: (m: string) => (m === "node:os" && total !== null ? { totalmem: () => total } : undefined) },
  });
  assert.equal(oldSpaceFlag(proc("", ["--max-old-space-size-percentage=50"], 16 * GiB)), 8 * GiB);
  assert.equal(oldSpaceFlag(proc("", ["--max-old-space-size-percentage=50"], 16 * GiB, 4 * GiB)), 2 * GiB);
  assert.equal(oldSpaceFlag(proc("", ["--max-old-space-size-percentage=50"], 16 * GiB, 32 * GiB)), 16 * GiB);
  assert.equal(oldSpaceFlag(proc("", ["--max-old-space-size-percentage=50"], 16 * GiB, 2 ** 64 - 1)), 8 * GiB);
  // (Node's rounding: a byte short of 1001 MiB is 1000 whole MiB, and 99.95% of that is 999.5, so 999 MiB, where
  // 99.95% of the bytes would be past 1000 MiB)
  assert.equal(oldSpaceFlag(proc("", ["--max-old-space-size-percentage=99.95"], 1001 * 2 ** 20 - 1)), 999 * 2 ** 20);
  assert.equal(oldSpaceFlag(proc("--max-old-space-size-percentage=25", ["--max-old-space-size=100"], 16 * GiB)), 4 * GiB);
  assert.equal(oldSpaceFlag(proc("", ["--max-old-space-size=100", "--max-old-space-size-percentage=25"], null)), 100 * 2 ** 20);
  assert.equal(oldSpaceFlag(proc("--max-old-space-size=100", ["--max-old-space-size=+"], null)), 100 * 2 ** 20);
  assert.equal(oldSpaceFlag(proc("", [], 16 * GiB)), null);
});

// The heap's free figure is what V8 can still hand out: used_heap_size leaves out the gaps in its pages (350 MB of a
// 4 GB heap full of 45 KB arrays).
// R's guard counts the gaps in V8's pages as used (engine.ts: heap_gaps), and has V8 collect before it refuses for them
// alone: they may be the pages of values that are gone.
test("R's guard: the gaps in V8's heap refuse only what is still in the way after a collection", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-heap-"));
  try {
    // (V8's figures, made up: 4000 MB, 1000 of them in use, and what it can still hand out before and after a collection)
    const stub = join(dir, "stub.js");
    const run = (before: number, after: number, used = "1000 << 20") => {
      writeFileSync(stub, `const v8 = require("node:v8"), real = v8.getHeapStatistics, MB = 2 ** 20;
let collections = 0;
globalThis.gc = () => { collections++; };
process.on("exit", () => console.log("collections", collections));
v8.getHeapStatistics = () => ({ ...real(), heap_size_limit: 4000 * MB, used_heap_size: 1000 * MB, total_available_size: (collections ? ${after} : ${before}) * MB });`);
      const src = "import _capacity, _memguard\nfrom _rill import mem\n" +
        `_capacity._src.runtime = lambda: [('js heap', 4000 << 20, ${used}, ('js-heap',), ('js-heap',), 'shared')]\n` +
        (used === "None" ? "real = _capacity.capacity\n_capacity.capacity = lambda: dict(real(), bytes=None)\n" : "") +
        "for n in (100 << 20, 100 << 20, 4000 << 20):\n" +
        "    try:\n        with mem.Reservation(n, n, 'x'): print('taken')\n" +
        "    except _memguard.SagebrushMemoryError: print('refused')\n";
      const r = spawnSync(process.execPath, ["-r", stub, CLI, "-c", src], { encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim().split("\n").join(" ");
    };
    // (gaps that go with the collection; that stay; none in the way.  4000 MB fit in no case: nothing is collected for them)
    assert.equal(run(300, 2900), "taken taken refused collections 1");
    assert.equal(run(300, 300), "refused refused refused collections 2");
    assert.equal(run(2900, 2900), "taken taken refused collections 0");
    // (a host with no figure: the fixed limit for one operation, 256 MB, as without gaps; nothing is collected)
    assert.equal(run(300, 300, "None"), "taken taken refused collections 0");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (in one session, on a real heap of 2 GB: before the gaps counted, a list of n = 5000 at 4 GB ended the process; when they
// counted without a collection, the 160 KB after the failed list were refused)
for (const n of [5000, 5700]) test(`R: after a list that didn't fit, small vectors do (n = ${n})`, { timeout: 600000 }, () => {
  const src = "import _rill\n" +
    `for p in ['n <- ${n}', 'l <- lapply(1:400000, function(i) numeric(n))', 'print(n + 1)', 'print(length(numeric(20000)))', 'print(length(numeric(20000)))']:\n` +
    "    _rill.run_cell(p)\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=2048", CLI, "-c", src], { encoding: "utf8", timeout: 580000 });
  assert.equal(r.status, 0, r.stderr.slice(-2000));
  assert.match(r.stdout + r.stderr, /cannot allocate vector of size/);
  assert.deepEqual(r.stdout.trim().split("\n").filter((l) => l.startsWith("[1]")), [`[1] ${n + 1}`, "[1] 20000", "[1] 20000"]);
});
