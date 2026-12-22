import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// eigs, expint, legendre and the special functions' arguments where the result was silently wrong (audit #2948): the
// expected values are the matrices' known eigenvalues, DLMF chapter 6, or what MathWorks' page of the function states.
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-special-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** rows of statements and a condition that is true after them; prints those that are not */
function checks(rows: [string, string][]) {
  assert.equal(run(rows.map(([s, c], i) =>
    `try, ${s} r = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n")), "");
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const out = run(rows.map(([s]) => `try, ${s} disp('no error'), catch e, disp(e.message), end`).join("\n")).trimEnd().split("\n");
  assert.equal(out.length, rows.length, out.join("\n"));
  rows.forEach(([s, text], i) => assert.ok(out[i].includes(text), `${s}: ${out[i]}`));
}

test("eigs: every copy of a repeated eigenvalue is found", () => {
  checks([
    ["near = @(a, b) isequal(size(a), size(b)) && norm(a - b) < 1e-9;", "near(eigs(diag([1:19 20 20]), 2), [20;20])"],
    ["", "near(eigs(diag([5 5 5 1 2 3 4 0 6 6 6 6 7:13 14 14 14]), 3), [14;14;14])"],
    ["S = sparse(1:30, 1:30, [1:28 30 30]);", "near(eigs(S, 3), [30;30;28]) && near(eigs(S, 2, 'smallestabs'), [1;2])"],
    ["S = sparse(1:30, 1:30, [1 1 1 4:30]);", "near(eigs(S, 4, 1.5), [1;1;1;4]) && near(eigs(S, 2, 'smallestreal'), [1;1])"],
    ["", "near(eigs(diag([1:10 10 10 -1:-1:-12]), 5, 'bothendsreal'), [-12;-11;10;10;10])"],
    ["", "near(eigs(@(x) [30;30;(28:-1:1)'].*x, 30, 3, 'largestabs', 'IsFunctionSymmetric', true), [30;30;28])"],
    ["A = kron(eye(15), [0 1;-1 0]); A(1:2,1:2) = [0 3;-3 0]; A(3:4,3:4) = [0 3;-3 0]; d = eigs(A, 4);", "near(sort(imag(d)), [-3;-3;3;3]) && norm(real(d)) < 1e-9"],
    ["A = diag([1:28 30 30]); [V,D] = eigs(A, 2);", "near(diag(D), [30;30]) && norm(V'*V - eye(2)) < 1e-12 && norm(A*V - V*D) < 1e-10"],
    ["B = diag([2*ones(1,15) ones(1,15)]); [V,D] = eigs(diag([1:28 30 30]), B, 2);", "near(diag(D), [30;30]) && norm(V'*B*V - eye(2)) < 1e-12"],
  ]);
});

test("eigs: matrices far from 1 in size, large shifts, a scalar A with B, and large sparse matrices", () => {
  checks([
    ["", "abs(eigs(diag([1 2 3]*1e170), 1, 'largestabs', 'SubspaceDimension', 2)/3e170 - 1) < 1e-13"],
    ["", "eigs(1e308, 1) == 1e308 && abs(eigs(diag([1 2]), 1, 1e12) - 2) < 1e-14"],
    ["", "abs(eigs([0 -1e-200;1e-200 0], 1, 'largestimag')/1e-200 - 1i) < 1e-14"],
    ["", "abs(eigs(sparse([2 1;0 3])*1e200, 1, 1e200)/2e200 - 1) < 1e-14"],
    ["", "abs(eigs(6, 2, 1) - 3) < 1e-14 && eigs(6, [], 1) == 6"],
    ["", "abs(eigs(sparse(1, 1, 2, 100000, 100000), 1) - 2) < 1e-14"],
  ]);
  errors([
    ["eigs(int32(eye(2)), 1);", "must be of class double or single"],
    ["eigs(@(x) x, 1+2i, 1);", "n must be a positive integer"],
    ["eigs(@(x) double(x), 2, 1, 'largestabs', 'StartVector', single([1;1]));", "must return single values"],
  ]);
});

test("expint beside its cut, legendre of an empty matrix, and arguments that are complex or text", () => {
  checks([
    ["", "imag(expint(complex(-701, 1e-320))) == -pi && imag(expint(complex(-701, -1e-320))) == pi"],
    ["", "abs(real(expint(complex(-701, 1e-320)))/real(expint(-701)) - 1) < 1e-14"],
    ["z = expint(complex(-717, 1e-320));", "real(z) == -Inf && abs(imag(z) + 3.1415926535863763) < 1e-14"],
    ["z = expint(complex(-1200, 1e-201)); w = expint(complex(-1200, -1e-201));", "imag(z) == Inf && imag(w) == -Inf && real(z) == -Inf"],
    ["", "expint(complex(0, -0.0)) == Inf"],
    ["", "isequal(size(legendre(2, zeros(2,0))), [3 2 0]) && isequal(size(legendre(2, zeros(1,0))), [3 0]) && isequal(size(legendre(2, [0.1 0.2])), [3 2])"],
  ]);
  errors([
    ["gamma(1i);", "Input must be real"], ["gammaln([1 2i]);", "Input must be real"], ["erf(1+1i);", "Input must be real"],
    ["gamma('A');", "input arguments of type 'char'"], ["beta('A', 1);", "input arguments of type 'char'"],
    ["besselj(0, 'A');", "input arguments of type 'char'"], ["expint('A');", "input arguments of type 'char'"],
  ]);
});
