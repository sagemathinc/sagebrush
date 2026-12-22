import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// prime_pi's engine route (lib/sage_all.py, engine-bypass audit #3) never refuses what the sieve answered: on a
// small heap, where the engine's tables are not admitted, the sieve answers as before (Codex and TESTS review of
// #6656: prime_pi(1000) raised MemoryError on a 32 MiB heap).
const CLI = join(__dirname, "..", "src", "cli.js");

test("prime_pi with a 32 MiB heap figure: the sieve's answers where the engine's tables are not admitted", () => {
  // (the heap figure patched to 32 MiB, as test/combinat-stack-guard.test.ts does; the process itself 256 MiB, so
  // that it loads: Codex's reproduction)
  // (and the engine's prime_pi is never called: its calls recorded, Codex review of #11115)
  const src = "import _capacity, _sagebrush_lib._engine as E\n_capacity.heap_figure = lambda: 32 * 2^20\n" +
    "seen = []\nreal = E.call\nE.call = lambda name, **kw: (seen.append(name), real(name, **kw))[1]\n" +
    "print([prime_pi(n) for n in (999, 1000, 7919, 10^5)], seen.count('prime_pi'))";
  const out = execFileSync(process.execPath, ["--max-old-space-size=256", CLI, "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out.trim(), "[168, 168, 1000, 9592] 0");
});
