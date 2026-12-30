import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// lsqlin with linear constraints (lib/_matlab_optim.py, lib/_packs/linmod_constrained_ls.py).  The data are made up; each answer is held to the conditions of the
// minimum, or to the solution of the linear system that they are, computed beside it.
const cli = join(__dirname, "..", "src", "cli.js");

function run(...lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-lsqlin-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout.trimEnd().split("\n").map((l) => l.trim().replace(/\s+/g, " ")), err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const p = (...values: string[]) => values.map((v) => `fprintf('%.6g ', ${v}), fprintf('\\n')`).join(", ");

test("lsqlin with inequalities, equalities and bounds: the conditions of the minimum, and what can't be met", () => {
  const { out } = run("o = optimoptions('lsqlin', 'Display', 'off'); C = [1 2 0; 0 1 3; 2 1 1; 1 0 1; 4 1 2]; d = [1; 2; 3; 4; 5]; A = [1 1 1; -1 0 0]; b = [1; 0.5]; E = [1 2 3]; l = [-1 -1 -1]'; u = [2 2 2]';",
    "[x, rn, r, flag, ~, m] = lsqlin(C, d, A, b, E, 2, l, u, [], o); " + p("x", "rn"),
    "g = C' * (C * x - d) + A' * m.ineqlin + E' * m.eqlin - m.lower + m.upper; disp([flag, max(abs(g)) < 1e-12, all(A * x - b < 1e-14), abs(E * x - 2) < 1e-14, min([m.ineqlin; m.lower; m.upper]) >= 0, max(abs(m.ineqlin .* (A * x - b))) < 1e-13, norm(r - C * x + d) < 1e-14])",
    "[x, ~, ~, flag] = lsqlin(C, d, [1 0 0; -1 0 0], [0; -1], [], [], [], [], [], o); disp([isempty(x) flag])",
    "x = lsqlin(C, d, [], [], [1 1 1], 1, [], [], [], o); k = [C' * C, [1; 1; 1]; 1 1 1 0] \\ [C' * d; 1]; disp(max(abs(x - k(1:3))) < 1e-12)");
  assert.deepEqual(out, ["0.967742 -0.935484 0.967742", "8.96774", "1 1 1 1 1 1 1", "1 -2", "1"]);
});
