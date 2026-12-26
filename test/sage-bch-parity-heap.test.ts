import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A BCH code's parity check matrix is admitted against the heap before its
// rows are built (Codex review of #9431): BCHCode(GF(65537), 16384, 450) has a
// 449 x 16384 one, about 1.15 GB at the admission estimate of 156 bytes an
// entry over GF(65537). In a 512 MiB heap, whose one-matrix budget is a quarter
// of it (128 MiB), that is a catchable SagebrushMemoryError and the process
// goes on, not a V8 heap abort.
//
// (The heap was 64 MiB (#15637): building the code itself keeps up to about
// 64 MB live after a full collection, so whether the refusal or V8's abort came
// first depended on the runner's baseline heap and GC timing. 512 MiB leaves
// that setup several times its peak, and the request stays about 9 times the
// budget, so the refusal is tested whatever the host.)

const CLI = __dirname + "/../src/cli.js";

test("a BCH parity check matrix too large for the heap is refused, not a crash, in 512 MiB", () => {
  // (The refusal must come from the early admission, before any row is built:
  // at 512 MiB, matrix() would refuse the rows too once they were all made
  // (Codex review of #15638). The generator polynomial is the first thing read
  // after the admission, so a sentinel in its place reports rows being built;
  // with the admission removed this prints "rows built before the admission
  // check" instead of the refusal.)
  const src = "C = codes.BCHCode(GF(65537), 16384, 450)\n" +
    "def built(*args):\n raise RuntimeError('rows built before the admission check')\n" +
    "class RowsBuilt:\n __getattr__ = __getitem__ = __iter__ = __len__ = built\n" +
    "assert C._g is not None\nC._g = RowsBuilt()\n" +
    "try:\n C.parity_check_matrix()\n print('built')\nexcept MemoryError as e:\n print('refused', type(e).__name__)\n" +
    "except RuntimeError as e:\n print(e)\n" +
    "print(codes.BCHCode(GF(2), 7, 3).parity_check_matrix().dimensions())\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=512", CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 600000 });
  assert.ifError(r.error);
  assert.equal(r.signal, null, "killed by " + r.signal + ": " + r.stderr.slice(-400));
  assert.equal(r.status, 0, r.stderr.slice(-400));
  assert.equal(r.stdout, "refused SagebrushMemoryError\n(3, 7)\n");
});
