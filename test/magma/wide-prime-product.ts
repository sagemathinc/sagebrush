import { test, assert, CLI, WALL } from "./_shared";
import { spawnSync } from "node:child_process";

test("a matrix product over GF(p) for an 89-bit p is the engine's, past the Python loops' 2000000 entry products", () => {
  // (150^3 = 3375000; the values are Magma 2.18-5's, Dec 22 2026)
  const src = "F := GF(2^89-1);\nA := Matrix(F, 150, 150, [F!(i^7+3*i) : i in [1..22500]]);\nB := A*A;\nB[1,1]; B[150,150];\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "234513376683766254120608927\n495773585315958897550426827\n", r.stderr);
});
