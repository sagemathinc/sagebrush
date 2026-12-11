import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A BCH code's parity check matrix is admitted against the heap before its
// rows are built (Codex review of #9431): BCHCode(GF(65537), 16384, 450) has a
// 449 x 16384 one, which in a 64 MiB heap is a catchable SagebrushMemoryError
// and the process goes on, not a V8 heap abort.

const CLI = __dirname + "/../src/cli.js";

test("a BCH parity check matrix too large for the heap is refused, not a crash, in 64 MiB", () => {
  const src = "C = codes.BCHCode(GF(65537), 16384, 450)\n" +
    "try:\n C.parity_check_matrix()\n print('built')\nexcept MemoryError as e:\n print('refused', type(e).__name__)\n" +
    "print(codes.BCHCode(GF(2), 7, 3).parity_check_matrix().dimensions())\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=64", CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 600000 });
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr.slice(-400));
  assert.equal(r.stdout, "refused SagebrushMemoryError\n(3, 7)\n");
});
