import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A sparse matrix indexed, assigned into, deleted from, concatenated and reduced as the full matrix it stands for (value,
// size, class and refusals), and which results are sparse: MathWorks' page "Sparse Matrix Operations" (a function of a
// matrix keeps its operand's storage; a binary one is sparse for two sparse operands, full for a mixed pair unless the
// operation preserves sparsity) and the functions' own pages.
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string, ...flags: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-sparse-full-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, ...flags, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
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

test("deleting nothing from a sparse matrix leaves it as it is", () => {
  checks([
    ["S = sparse([1 2;0 3]); T = S; T([]) = [];", "issparse(T) && isequal(T, S)"],
    ["S = sparse([1 2;0 3]); T = S; T(S > 5) = [];", "isequal(size(T), [2 2]) && isequal(T, S)"],
    ["S = sparse([1 2;0 3]); T = S; T(1:0) = []; T(false(2)) = []; T(zeros(0,1)) = []; T(:, []) = []; T([], :) = [];", "isequal(T, S)"],
    ["S = sparse([1 2;0 3]); T = S; T(:, :, []) = [];", "isequal(size(T), [2 2]) && isequal(T, S)"],
    ["T = sparse([1 2;0 3]); T(T > 2) = [];", "isequal(T, [1 0 2])"],
    ["T = sparse([1;0;3]); T(2) = [];", "isequal(T, [1;3])"],
  ]);
  errors([
    ["S = sparse(eye(2)); S(:, :, 1) = [];", "N-dimensional sparse arrays are not supported"],
    ["S = sparse(eye(2)); S(9) = [];", "out of range for deletion"],
  ]);
});

test("assignment into a sparse matrix: a right side of another shape is an error, not values out of place", () => {
  checks([
    ["S = sparse(2, 3); S(:, :) = [1 2 3;4 5 6];", "issparse(S) && isequal(S, [1 2 3;4 5 6])"],
    ["S = sparse(2, 3); S(1, :) = [7;8;9];", "isequal(S, [7 8 9;0 0 0])"],
    ["S = sparse(2, 3); S(:) = [1 2 3;4 5 6]; S(:, 2) = 0;", "isequal(S, [1 0 3;4 0 6])"],
    ["S = sparse(2, 3); S(:) = 1:6;", "isequal(S, [1 3 5;2 4 6])"],
    ["S = sparse(2, 3); S(:, :) = 4;", "isequal(S, 4*ones(2, 3))"],
    ["S = sparse([1 2]); S(:, :, []) = 5;", "isequal(S, [1 2])"],
    ["S = sparse([1 2]); S(1, 2, 1) = 5;", "issparse(S) && isequal(S, [1 5])"],
    // (without a warning of Python's on stderr, which checks refuses)
    ["S = sparse([2i 0]); S(1) = 3;", "isreal(S) && isequal(S, [3 0])"],
    ["S = sparse([]); S(:, 1) = [1;0;2];", "issparse(S) && isequal(S, [1;0;2])"],
    ["S = sparse(eye(2)); try, S(:, :) = [1;2;3;4]; catch e, end;", "strcmp(e.identifier, 'MATLAB:subsassigndimmismatch') && isequal(S, eye(2))"],
  ]);
  errors([
    ["S = sparse(2, 3); S(:, :) = [1 2;3 4;5 6];", "the left side is 2-by-3 and the size of the right side is 3-by-2"],
    ["S = sparse(2, 3); S(:, :) = sparse([1 2;3 4;5 6]);", "the left side is 2-by-3 and the size of the right side is 3-by-2"],
    ["S = sparse(4, 4); S(1:2, 1:3) = ones(3, 2);", "the left side is 2-by-3 and the size of the right side is 3-by-2"],
    ["S = sparse(4, 4); S(:, 1:2) = ones(1, 8);", "the left side is 4-by-2 and the size of the right side is 1-by-8"],
    ["S = sparse([false true]); S(1) = 2i;", "Complex values cannot be converted to logicals"],
    ["S = sparse([false true]); S(:) = sparse([1 1i]);", "Complex values cannot be converted to logicals"],
    ["S = sparse(2, 2); S(1, 1, [1 1]);", "N-dimensional sparse arrays are not supported"],
  ]);
});

test("empty sparse blocks add up their sizes, and count for the class", () => {
  checks([
    ["", "isequal(size([sparse(0,3) sparse(0,3)]), [0 6]) && isequal(size([sparse(3,0);sparse(2,0)]), [5 0])"],
    ["", "isequal(size(cat(2, sparse(0,3), zeros(0,2))), [0 5]) && isequal(size([sparse([]) sparse(0,2)]), [0 2])"],
    ["", "isequal(size([sparse([]) sparse([])]), [0 0]) && issparse([sparse([]) sparse([])])"],
    ["", "isequal(size([sparse(0,3);sparse(0,2)]), size([zeros(0,3);zeros(0,2)]))"],
    ["", "strcmp(class([sparse(logical([])) sparse([])]), 'double') && islogical([sparse(logical([])) sparse(logical([]))])"],
    ["", "isequal([sparse(0,3);sparse([1 2])], [1 2]) && isequal([sparse(2,0) sparse([1;2])], [1;2])"],
    ["", "strcmp(class([sparse(false(0,2));sparse(0,2)]), 'double') && islogical([sparse(false(0,2));sparse(false(0,2))])"],
    ["", "strcmp(class([sparse(0,3) single([])]), 'single') && strcmp(class([sparse(true) sparse([])]), 'double')"],
  ]);
});

test("any and all of a 0-by-0 sparse matrix, and S(false)", () => {
  checks([
    ["a = any(sparse([])); b = all(sparse([]));", "issparse(a) && isequal(size(a), [1 1]) && isequal(full(a), false) && issparse(b) && isequal(full(b), true)"],
    ["", "isequal(size(any(sparse([]), 1)), [1 0]) && isequal(size(all(sparse([]), 2)), [0 1]) && isequal(size(any(sparse(0,3))), [1 3])"],
    ["S = sparse(0);", "isequal(size(S(S > 1)), [0 0])"],
    ["", "isequal(xor(sparse([0 1 2]), sparse([1 0 3])), [true true false])"],
  ]);
});

test("classes: a sum along a third dimension, a norm of single values, and a complex matrix's zero part", () => {
  checks([
    ["s = sum(sparse([true false]), 3);", "issparse(s) && strcmp(class(s), 'double') && isequal(s, [1 0])"],
    ["", "strcmp(class(sum(sparse(single(2)), 3)), 'single')"],
    ["S = sparse(single([0 1;0 -1]));", "strcmp(class(norm(S, 1)), 'single') && strcmp(class(norm(S, Inf)), 'single') && strcmp(class(norm(S, 'fro')), 'single') && norm(S, 1) == 2 && norm(S, 'fro') == sqrt(single(2))"],
    ["", "strcmp(class(norm(sparse([0 1;0 -1]), 1)), 'double')"],
    ["S = sparse([1i 0;0 0]);", "isreal(S(2, :)) && isreal(S(:, 2)) && ~isreal(S(1, :)) && isreal([S(2, :); 1 0])"],
  ]);
});

test("functions that keep a sparse matrix sparse, and a sparse size, order or dimension that does not make the result so", () => {
  const S = "S = sparse([1 0 -2;0 0 3;4 5 0]); F = full(S);";
  checks([
    ...["diff(X)", "diff(X, 1, 2)", "sortrows(X)", "sortrows(X, -2)", "mode(X)", "trapz(X)", "trapz([1 2 4], X)", "trapz(X, 2)", "cumtrapz(X)",
      "cumtrapz(X, 2)", "cumtrapz([1 2 4], X)", "bounds(X)", "cross(X, X')", "hypot(X, X)", "hypot(X, 2*X')",
      "bsxfun(@plus, X, X)", "bsxfun(@times, X, X(1, :))", "cummax(X)", "cummin(X, 2)", "gammaln(abs(X))"].map((f): [string, string] =>
      [`${S} s = ${f.replace(/X/g, "S")}; f = ${f.replace(/X/g, "F")};`, "issparse(s) && ~issparse(f) && isequaln(full(s), f) && strcmp(class(s), class(f))"]),
    [`${S} [b, i] = sortrows(S); [lo, hi] = bounds(S); [m, k] = mode(S);`, "~issparse(i) && issparse(lo) && issparse(hi) && isequal(hi, max(F)) && isequal(m, mode(F)) && isequal(k, [1 2 1])"],
    [`${S}`, "~issparse(hypot(S, 1)) && ~issparse(hypot(F, S)) && isequal(hypot(S, F), hypot(F, F))"],
    ["S = sparse(single([3 0 0])); h = hypot(S, sparse([4 0 1]));", "strcmp(class(h), 'single') && isequal(h, [5 0 1]) && nnz(h) == 2"],
    ["r = repmat(1, sparse(2), 2);", "~issparse(r) && isequal(r, ones(2)) && issparse(repmat(sparse(1), 2, 2))"],
    ["", "~issparse(circshift([1 2], sparse(1))) && ~issparse(sum([1 2], sparse(2))) && ~issparse(max([1 2], [], sparse(2))) && issparse(max([1 2], sparse([0 3])))"],
    // (many values, most of them zero, half of them and none: each way of making them sparse)
    ["F = mod(reshape(1:12000, 100, 120), 7) .* (mod(reshape(1:12000, 100, 120), 2) == 0); S = sparse(F);", "nnz(S) == nnz(F) && isequal(full(S), F) && isequal(cumsum(S), cumsum(F)) && isequal(full(S'), F')"],
    ["F = zeros(90, 100); F(5:97:end) = NaN; F(7, 100) = 2i; S = sparse(F);", "nnz(S) == nnz(F) && isequaln(full(S), F) && isequal(isfinite(S), isfinite(F)) && nnz(cos(sparse(90, 100))) == 9000"],
    ["S = sparse(100000, 100000); S(3, 5) = 2; D = diff(S, 2, 2);", "isequal(size(D), [100000 99998]) && nnz(D) == 3 && isequal(full(D(3, 2:6)), [0 2 -4 2 0])"],
    ["S = sparse([true false true;false true true]); F = full(S);", "isequal(diff(S), diff(F)) && isequal(diff(S, 2, 2), diff(F, 2, 2)) && isequal(size(diff(S, 3, 2)), size(diff(F, 3, 2))) && strcmp(class(diff(S)), 'double')"],
    ["", "~issparse(trapz(sparse([1 2 3]), [1 2 3])) && ~issparse(diff([1 2 4], sparse(1)))"],
  ]);
  // (hypot's page: single and double values; of few nonzeros and of many)
  errors(["sparse(3, 4) > 0, sparse(3, 4)", "sparse(3, 4), sparse(ones(3, 4)) > 0", "sparse(ones(9)) > 0, sparse(ones(9)) > 0"].map((a): [string, string] => [`hypot(${a});`, "Undefined function 'hypot' for input arguments of type 'logical'"]));
  // ("x cannot be sparse", the page of each)
  errors(["erf", "erfc", "erfcx", "erfinv", "erfcinv"].map((f): [string, string] => [`${f}(sparse([0 1]));`, `${f}: the input cannot be sparse`]));
});

test("diff, hypot, ~, all, any and sum of sparse matrices of few and of many nonzeros, computed in different ways, are the full ones", () => {
  // (diff turns from the nonzeros to blocks of full columns at 1/12 nonzero for order 1, 1/36 for 2, 1/72 for 3; hypot
  // at 1/10; a block has 2^20 elements, so that the last matrix has more than one)
  const same = "isequaln(full(s), f) && issparse(s) && nnz(s) == nnz(f) && strcmp(class(s), class(f)) && isreal(s) == isreal(f)";
  const rows: [string, string][] = [];
  for (const [m, n] of [[90, 100], [1, 9000], [9000, 1], [1500, 1000]]) for (const step of [997, 61, 29, 13, 11, 7, 2, 1]) {
    if (m === 1500 && step !== 997 && step !== 7) continue;
    const F = `F = zeros(${m}, ${n}); F(1:${step}:end) = mod(1:numel(1:${step}:numel(F)), 9) + 1; F([5 77]) = [NaN Inf]; F([1 end]) = [-Inf Inf];`;
    for (const cls of m === 90 ? ["F", "single(F)", "F > 3", "complex(F, F .* (F > 5))"] : ["F"]) rows.push([
      `${F} F = ${cls}; S = sparse(F); ok = true; for d = 1:2, for o = 1:3, s = diff(S, o, d); f = diff(F, o, d); ok = ok && ${same}; end, end,`
      + (/complex|>/.test(cls) ? "" : ` G = F(end:-1:1, end:-1:1); s = hypot(S, sparse(G)); f = hypot(F, G); ok = ok && ${same};`)
      + ` s = isnan(S); f = isnan(F); ok = ok && ${same}; s = ~s; f = ~f; ok = ok && ${same}; ok = ok && isequal(all(s), all(f)) && isequal(all(s, 2), all(f, 2)) && isequal(sum(s), sum(f)) && isequal(sum(s, 2), sum(f, 2)) && isequal(all(s(:)), all(f(:))) && isequal(any(~s), any(~f));`
      + ` ok = ok && isequal(all(isfinite(S(:))), all(isfinite(F(:)))) && isequal(all(S), all(F)) && isequal(any(S, 2), any(F, 2)) && isequal(all(S, 2), all(F, 2)) && isequaln(reshape(S, [], 10), reshape(F, [], 10));`, "ok"]);
  }
  checks(rows);
  checks([
    ["x = ~isnan(sparse(3, 4));", "issparse(x) && islogical(x) && isequal(x, true(3, 4)) && all(x(:)) && ~any(~x(:))"],
    ["x = ~isnan(sparse(0, 4)); y = ~isnan(sparse(4, 0));", "issparse(x) && isequal(size(x), [0 4]) && isequal(size(y), [4 0]) && all(~isnan(sparse([])))"],
    // (full, as matlab-tests/test_sparse_matlab.matlab.out expects)
    ["x = isfinite(sparse([1 0 Inf]));", "~issparse(x) && isequal(x, [true true false])"],
    // (magnitudes far apart, and operands of two classes: to the last bit)
    ["F = zeros(90, 100); F(1:7:end) = 1e308; F(3:7:end) = 1e-308; F(4:11:end) = -1/3; S = sparse(F); G = single(mod(F', 7)); T = sparse(G); R = reshape(G, 90, 100);",
      "isequal(diff(S), diff(F)) && isequal(diff(S, 2, 2), diff(F, 2, 2)) && isequal(hypot(S, reshape(T, 90, 100)), hypot(F, R)) && strcmp(class(hypot(S, reshape(T, 90, 100))), 'single')"],
    ["F = zeros(90, 100); F([3 7 8]) = [1e308 1e-308 -1/3]; F(5000) = 5e-324; S = sparse(F); L = F > 0;",
      "isequal(diff(S), diff(F)) && isequal(diff(S, 3, 2), diff(F, 3, 2)) && isequal(full(sum(sparse(L))), sum(L))"],
    ["S = sparse([NaN 0;0 0]);", "isequal(any(S), [false false]) && isequal(all(sparse([NaN;1])), true) && isequal(any(S(:)), false)"],
  ]);
});

test("a function of a lazily loaded file takes a sparse matrix the same way on each call, whichever came first", () => {
  const S = "S = sparse([1 0 -2;0 0 3;4 5 0]); F = full(S);";
  checks([
    [S, "isequal(rms(S), rms(F)) && isequal(rms(S), rms(F))"],
    [S, "isequal(topkrows(S, 1), topkrows(F, 1)) && isequal(topkrows(S, 1), topkrows(F, 1))"],
    [S, "isequal(rref(S), rref(F)) && isequal(isoutlier(S), isoutlier(F)) && isequal(isoutlier(S), isoutlier(F))"],
    [S, "issparse(cumtrapz(S)) && issparse(cumtrapz(S)) && allfinite(S) && allfinite(S)"],
  ]);
  // (each in a session of its own: the first call loads the file)
  for (const f of ["ipermute(X, [2 1])", "ipermute(X, sparse([1 2]))", "shiftdim(X, 1)", "shiftdim(X, sparse(-0))", "shiftdim(X(1, :))", "pagetranspose(X)", "pagectranspose(X)"]) {
    const both = [1, 2].map((): [string, string] => [`S = sparse([1 2i -2;0 0 3-1i;4 5 0]); F = full(S); s = ${f.replace(/X/g, "S")}; f = ${f.replace(/X/g, "F")};`,
      "issparse(s) && ~issparse(f) && isequal(full(s), f) && isequal(size(s), size(f))"]);
    checks(both);
  }
  checks([
    ["L = sparse([true false;true true]); x = pagetranspose(L); y = pagectranspose(L); z = shiftdim(L, 1);", "islogical(x) && isequal(x, L') && islogical(y) && isequal(y, L') && islogical(z) && isequal(z, L')"],
    ["x = shiftdim([1 2;3 4], sparse(1)); y = ipermute([1 2;3 4], sparse([2 1]));", "~issparse(x) && ~issparse(y) && isequal(x, [1 3;2 4]) && isequal(y, x)"],
  ]);
});
