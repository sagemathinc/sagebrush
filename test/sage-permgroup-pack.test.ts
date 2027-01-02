import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

// The larger questions about permutation groups are answered by a module of their own (engine/algos-groups, called through
// lib/_sage_permgroup_engine.py): what a person sees when it can't be fetched, when memory is short and on Stop.
// Its answers: test/packs/groups_permutations.py and the suites of permutation groups.
const CLI = join(__dirname, "..", "src", "cli.js");
function run(mode: string, code: string): string {
  const r = spawnSync(process.execPath, [CLI, mode, "-c", code], { encoding: "utf8", timeout: 60000 });
  return (r.stdout + r.stderr).trim();
}

test("without the module's file: the reason in words, what needs no module goes on, and a later try works", () => {
  assert.equal(run("--sage", `
import _algos
G, H, call = SymmetricGroup(5), PermutationGroup([[(1,2,3,4,5)], [(1,2,3)]]), _algos.call
def gone(*args): raise RuntimeError("the file isn't here")
_algos.call = gone
print(G.order(), len(G.orbits()), G.stabilizer(1).order(), G.is_solvable())
for f in (lambda: G.sylow_subgroup(2), lambda: G.centralizer(G([(1,2)])), lambda: H.conjugacy_classes_representatives()):
    try: f()
    except RuntimeError as e: print(e)
_algos.call = call
print(G.sylow_subgroup(2).order())
`), ["120 1 24 False",
    ...["Sylow subgroup", "centralizer", "conjugacy classes"].map((w) => `The ${w} of a permutation group needs a part of Sagebrush that is fetched at its first use, and that failed (the file isn't here): once there is a connection, run this again`),
    "8"].join("\n"));
});

test("memory: a computation that needs more is refused as a MemoryError in words, and the next one works", () => {
  const out = run("--sage", `
import _skltree
G = PermutationGroup([[tuple(range(i, i + 6)) for i in range(1, 600, 6)], [(1, 2)], [tuple(range(1, 601, 6))]])
H = SymmetricGroup(6)
print(H.sylow_subgroup(3).order())
_skltree._test_bound(48 * 1024 * 1024)
try: G.sylow_subgroup(2)
except MemoryError as e: print("MemoryError", "permutation group" in str(e))
_skltree._test_bound(None)
print(H.sylow_subgroup(5).order())
`);
  assert.equal(out, "9\nMemoryError True\n5");
});

test("Stop during a Sylow subgroup: KeyboardInterrupt, and the session goes on", async () => {
  const program = `
# (the wreath product of S8 with S8, whose Sylow 2-subgroup takes far longer than this test waits)
G = PermutationGroup([[tuple(range(1, 9))], [(1, 2)], [tuple(range(i, i + 64, 8)) for i in range(1, 9)], [(i, i + 8) for i in range(1, 9)]])
n = G.order()
print("begun", flush=True)
try:
    G.sylow_subgroup(2)
    print("ended")
except KeyboardInterrupt:
    print("stopped", SymmetricGroup(4).sylow_subgroup(2).order())
`;
  const boot = `
const { Worker } = require("node:worker_threads");
let intr = null;
process.on("SIGINT", () => { if (intr) { Atomics.or(intr, 0, 1); Atomics.notify(intr, 0); } });
const w = new Worker(${JSON.stringify(`require(${JSON.stringify(CLI)});`)}, { eval: true, stdout: true, stderr: true,
  workerData: { sagebrushCli: { argv: ${JSON.stringify(["--sage", "-c", program])}, limits: null, entry: ${JSON.stringify(CLI)} } } });
w.on("message", (m) => { if (m && m.interrupt) intr = new Int32Array(m.interrupt); });
w.on("exit", (c) => { process.exitCode = c; });`;
  const p = spawn(process.execPath, ["-e", boot], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", sent = false;
  const guard = setTimeout(() => p.kill("SIGKILL"), 60000);
  p.stdout.on("data", (d) => {
    out += d;
    if (!sent && out.includes("begun\n")) {
      sent = true;
      setTimeout(() => p.kill("SIGINT"), 1000);
    }
  });
  p.stderr.on("data", (d) => (out += d));
  await new Promise((res) => p.on("close", res));
  clearTimeout(guard);
  assert.equal(out, "begun\nstopped 8\n");
});
