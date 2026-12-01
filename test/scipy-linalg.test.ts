import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// scipy-tests/test_linalg.py's output under Sagebrush, pinned to the bit (scipy-tests/run.py compares the same
// program with SciPy itself: its values within the check() lines' tolerances, everything else exactly)
test("scipy.linalg's dense direct solvers: Sagebrush's pinned output of scipy-tests/test_linalg.py", () => {
  const cli = join(__dirname, "../src/cli.js");
  const dir = join(__dirname, "../../scipy-tests");
  const got = execFileSync(process.execPath, [cli, "test_linalg.py"], { cwd: dir, encoding: "utf8" });
  assert.equal(got, readFileSync(join(dir, "linalg.out"), "utf8"));
});

// The runtime function itself (_nplinalg is importable): cho_solve's optional source, the matrix the factor came
// from, must be exactly n x n and real, whatever its dtype or layout; anything else is a ValueError
test("_nplinalg.cho_solve: a source that is not the factor's n x n real matrix is a ValueError", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({
    id: 1,
    code: [
      "import numpy as np, _nplinalg as L",
      "C = np.array([[2.0, 1.0], [0.0, 2.0]]); B = np.array([[6.0], [7.0]]); A = C.T @ C",
      "x, rc = L.cho_solve(C, B, False, A)",
      "assert L.cho_solve(C, B, False, None).shape == (2, 1)",
      "bad = [('3x3', np.eye(3)), ('2x3', np.ones((2, 3))), ('3x2', np.ones((3, 2))), ('3-D', np.ones((2, 2, 2))),",
      "       ('1-D', np.ones(2)), ('complex', A + 0j), ('list', A.tolist()), ('float', 1.0)]",
      "for name, src in bad:",
      "    try:",
      "        L.cho_solve(C, B, False, src)",
      "    except ValueError as e:",
      "        assert \"source must be the real n x n matrix\" in str(e), (name, str(e))",
      "    else:",
      "        raise AssertionError(name + ': accepted')",
      // (an int64 transposed view, as scipy.linalg.solve passes a slice of an integer matrix: the same answer)
      "xi, rci = L.cho_solve(C, B, False, A.astype(np.int64).T)",
      "assert rci == rc and (xi == x).all(), (rci, rc)",
    ].join("\n"),
  });
  const done = msgs.find((m) => m.id === 1 && m.done);
  assert.ok(done && !done.error, JSON.stringify(msgs.filter((m) => m.id === 1)));
});
