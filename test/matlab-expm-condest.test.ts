import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// expm's class and refusals (#16581), condest's block estimator (#12265) and moving variances of infinite values (#2241).
function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-condest-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").map((x) => x.trim()).filter((x) => x);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("expm: a single result for single input, Inf and NaN, non-square input refused", () => {
  assert.deepEqual(run([
    "E = expm(single([1 1; 0 1])); disp(class(E)), disp(isequal(E, single(exp(1)*[1 1; 0 1])))",
    "E = expm(single([0 -1; 1 0])); disp(max(abs(E(:) - single([cos(1); sin(1); -sin(1); cos(1)]))) < 1e-7)",
    "disp(mat2str(expm([Inf 0; 0 0]))), disp(mat2str(expm([-Inf 0; 0 0]))), disp(all(isnan(expm([1 Inf; 1 1])), 'all'))",
    "try, expm([1 2 3]), catch e, disp(e.message), end",
    "disp(size(expm(zeros(0)))), disp(class(expm(zeros(0, 'single'))))",
  ]), ["single", "1", "1", "[Inf 0;0 1]", "[0 0;0 1]", "1", "Input must be a square matrix.", "0     0", "single"]);
});

test("condest: exact for small matrices, a close lower bound for others, and the vector it gives", () => {
  assert.deepEqual(run([
    "disp(condest(sparse([1 1; 0 1]))), disp(cond(sparse([1 1; 0 1])))",
    "rng(1); ok = true; good = 0;",
    "for k = 1:40, n = 5 + k; A = randn(n); if mod(k, 2), A = sparse(A .* (rand(n) < 0.4) + 3*eye(n)); end",
    "c = cond(full(A), 1); [e, v] = condest(A); ok = ok && e <= c*(1 + 1e-10) && e >= c/3 && abs(norm(A*v, 1) - norm(A, 1)*norm(v, 1)/e) <= 1e-10*norm(A, 1); good = good + (e >= c*(1 - 1e-10)); end",
    "disp([ok good >= 30])",
    "disp(abs(condest(magic(5), 5) / cond(magic(5), 1) - 1) < 1e-12)",
    "[c, v] = condest([1 2; 2 4]); disp([c norm([1 2; 2 4]*v, 1) < 1e-14 abs(norm(v, 1) - 1) < 1e-14])",
    "x = rand; rng(1); rand; condest(magic(8)); y = rand; rng(1); rand; disp(isequal(y, rand))",
    "try, condest(magic(4), 0), catch e, disp(e.message), end",
  ]), ["4", "4", "1   1", "1", "Inf     1     1", "1", "condest: t must be a positive integer."]);
});

test("movvar and movstd: a window of one infinite value is NaN, of one finite value 0", () => {
  assert.deepEqual(run([
    "disp(mat2str(movstd([Inf Inf], 2))), disp(mat2str(movvar([Inf Inf Inf NaN], 3, 'omitnan'))), disp(mat2str(movvar([5 5 7], 2)))",
  ]), ["[NaN NaN]", "[NaN NaN NaN NaN]", "[0 0 2]"]);
});
