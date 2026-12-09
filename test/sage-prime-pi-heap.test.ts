import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// prime_pi's engine route (lib/sage_all.py, engine-bypass audit #3) never refuses what the sieve answered: on a
// small heap, where the engine's tables are not admitted, the sieve answers as before (Codex and TESTS review of
// #6656: prime_pi(1000) raised MemoryError on a 32 MiB heap).
const CLI = join(__dirname, "..", "src", "cli.js");

test("prime_pi with a 32 MiB heap figure: the sieve's answers where the engine's tables are not admitted", () => {
  // (the heap figure from NODE_OPTIONS, 32 MiB; the process itself 256 MiB, so that it loads: Codex's reproduction)
  const out = execFileSync(process.execPath, ["--max-old-space-size=256", CLI, "--sage", "-c", "print([prime_pi(n) for n in (999, 1000, 7919, 10^5)])"], {
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=32" },
  });
  assert.equal(out.trim(), "[168, 168, 1000, 9592]");
});
