// MATLAB mode: pinv's tolerance, matrix functions near the ends of the double range, complex matrices, norms of
// nonfinite and widely scaled values, conv's shapes, and the input checks of the linear algebra pages. Expected
// values: MathWorks' pages, or exact algebra.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");

/** runs one program that checks each condition, and reports those that are false or stop with an error */
function checks(conds: string[]): void {
  const dir = mkdtempSync(join(tmpdir(), "sb-linalg-"));
  try {
    writeFileSync(join(dir, "main.m"), conds.map((c, k) =>
      `try, if ~(${c}), disp('false ${k + 1}'), end, catch e, disp(['error ${k + 1}: ' e.message]), end`).join("\n") + "\ndisp('end')\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    const bad = r.stdout.split("\n").filter((l) => /^(false|error) \d+/.test(l)).map((l) => `${l}   ${conds[Number(l.split(" ")[1].replace(":", "")) - 1]}`);
    assert.deepEqual(bad, []);
    assert.match(r.stdout, /^end$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function refused(codes: string[], pattern: RegExp): void {
  const dir = mkdtempSync(join(tmpdir(), "sb-linalg-"));
  try {
    writeFileSync(join(dir, "main.m"), codes.map((c) => `try, ${c}; disp('ran'), catch e, disp(e.message), end`).join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    const got = r.stdout.trimEnd().split("\n");
    assert.equal(got.length, codes.length, r.stdout);
    got.forEach((l, k) => assert.match(l, pattern, codes[k]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("pinv: max(size(A))*eps(norm(A)) in A's precision, a given tolerance, complex matrices", () => {
  checks([
    "isequal(pinv(diag([1 2^-50])), diag([1 2^50])) && isequal(pinv(diag([1 2^-52])), diag([1 0]))",
    "isequal(pinv(single(diag([1 2^-24]))), single(diag([1 0]))) && isequal(class(pinv(single(2))), 'single')",
    "pinv(1, 2) == 0 && pinv(2, 2) == 0 && pinv(4, 2) == 0.25 && isequal(pinv(diag([3 1]), 1), diag([1/3 0]))",
    "pinv(1i) == -1i && norm(pinv([1 1i; 0 2; 1 1]) * [1 1i; 0 2; 1 1] - eye(2)) < 1e-14",
    "isequal(size(pinv([1i 2 3; 4 5 6])), [3 2]) && isequal(pinv(zeros(2, 3)), zeros(3, 2))",
    "norm(pinv(2^1000 * [1 1; 1 1]) * 2^1000 - [1 1; 1 1]/4) < 1e-15",
  ]);
});

test("solves, inverses, determinants and eigenvalues near the ends of the double range", () => {
  checks([
    "abs(([1; 1] \\ [1e308; 1e308]) / 1e308 - 1) < 1e-14 && abs(([1e308 1e308] / [1 1]) / 1e308 - 1) < 1e-14",
    "isequal([2^1023 2^1023; 2^1023 -2^1023] \\ [2^1023; 0], [0.5; 0.5])",
    "isequal(inv([2^1023 2^1023; 2^1023 -2^1023]), [2^-1024 2^-1024; 2^-1024 -2^-1024])",
    "isequal(inv(2^-1060 * [1 1; 1 -1]), [Inf Inf; Inf -Inf]) && isequal(inv(2^-1000 * [1 1; 1 -1]), 2^999 * [1 1; 1 -1])",
    "isequal(diag([2^1023 2^-1060]) \\ [2^1023; 2^-1060], [1; 1])",
    "isequal(det(diag([2^600 2^600 2^-600 2^-600])), 1) && isequal(det(diag([2^-600 2^-600 2^600 2^600])), 1)",
    "det(diag([2^-1025 2^1023])) == 0.25 && isinf(det(2^600 * eye(2))) && det(2^-600 * eye(2)) == 0",
    "det([2^1023 2^1023; 2^1022 -2^1023]) == -Inf && det([2^1000*[1 1 0; 1 -1 0]; 0 0 2^-1040]) == -2^961",
    "det(diag([2^600*ones(1, 20) 2^-600*ones(1, 20)])) == 1 && det([0 1; 1 0]) == -1 && det(magic(3)) == -360",
    // (LAPACK's dlanv2 takes sqrt(2^520)*sqrt(2^520) for these, one unit in the last place above 2^520, as NumPy's do.)
    "max(abs(eig([0 2^520; -2^520 0]) / 2^520 - [1i; -1i])) <= 2*eps && max(abs(eig([0 2^-540; -2^-540 0]) / 2^-540 - [1i; -1i])) <= 2*eps",
    "norm(eig(2^-540 * [2 1; 1 2]) * 2^540 - [1; 3]) < 1e-14",
  ]);
});

test("complex matrices: inv, det, svd, norm, rank, cond", () => {
  checks([
    "isequal(inv([1i 0; 0 1]), [-1i 0; 0 1]) && norm(inv([1 2i; 3 4]) * [1 2i; 3 4] - eye(2)) < 1e-14",
    "det([1i 0; 0 1]) == 1i && abs(det([1 2i; 3 4]) - (4 - 6i)) < 1e-14 && det([1i 1; 1 -1i]) == 0",
    "svd(1i) == 1 && isequal(svd([3i 0; 0 4]), [4; 3]) && abs(norm([3 4i]) - 5) < 1e-14 && norm([3i 0; 0 4]) == 4",
    "rank([1i 1; 1 -1i]) == 1 && rank([1i 1; 1 1]) == 2 && cond([1i 0; 0 2]) == 2",
  ]);
});

test("norms and polynomial fits of nonfinite and widely scaled values", () => {
  checks([
    "isnan(norm([NaN 1; 1 0])) && norm([Inf 1; 1 0]) == Inf && isnan(norm([NaN Inf; 1 0]))",
    "abs(norm([1e200 1e200], 3) / 1e200 - 2^(1/3)) < 1e-15 && abs(norm([1e-200 1e-200], 3) / 1e-200 - 2^(1/3)) < 1e-15",
    "abs(norm(2^1022 * [1 1; 1 0]) / 2^1022 - (1 + sqrt(5))/2) < 1e-15",
    "isnan(eig(NaN)) && all(isnan(eig([1 Inf; 0 1])))",
  ]);
  const dir = mkdtempSync(join(tmpdir(), "sb-linalg-"));
  try {
    writeFileSync(join(dir, "main.m"), [
      "[~, S] = polyfit([-1 0 1], [2^600 -2*2^600 2^600], 1); disp(abs(S.normr/2^600 - sqrt(6)) < 1e-14)",
      "[p, ~, mu] = polyfit([-2^-600 0 2^-600], [-1 0 1], 1); disp(norm(p - [1 0]) < 1e-14 && isequal(mu, [0; 2^-600]))",
    ].join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.stdout.replace(/\s+/g, " ").trim(), "1 1", r.stdout + r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("conv: a full convolution is a column only for two columns; an empty kernel; a sparse right division", () => {
  checks([
    "isequal(conv([1; 2], [1 2]), [1 4 4]) && isequal(conv([1 2], [1; 2]), [1 4 4]) && isequal(conv([1; 2], [1; 2]), [1; 4; 4])",
    "isequal(conv([1; 2], 3), [3; 6]) && isequal(conv(3, [1; 2]), [3; 6]) && isequal(conv(3, [1 2]), [3 6])",
    "isequal(conv([1; 2; 3], [1 1], 'same'), [3; 5; 3]) && isequal(conv([1 2 3], [1; 1], 'valid'), [3 5])",
    "isequal(conv([1 2], zeros(1, 0), 'same'), [0 0]) && isequal(conv([1; 2], [], 'valid'), [0; 0])",
    "isequal(ones(1, 16385) / (2*speye(16385)), 0.5*ones(1, 16385))",
  ]);
});

test("inputs outside the pages' classes and shapes are refused", () => {
  refused(["pinv(true)", "det(int8(2))", "svd(int8(2))", "roots(int8([1 -1]))", "roots('ab')", "deconv(int8([2 4]), 1)"],
    /the input must be of class double or single/);
  refused(["roots([1 -1; 0 0])", "conv([1 2; 3 4], 1)", "conv(1, [1 2; 3 4])", "deconv([1 2; 3 4], 1)"], /the input must be a vector/);
  refused(["trace([1 2 3])", "inv([1 2 3])", "det([1 2])"], /Matrix must be square/);
  refused(["pinv(1, [1 2])", "pinv(1, 1i)"], /the tolerance must be a real scalar/);
});
