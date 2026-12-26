import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Built-ins and subscripts of a sparse matrix that would take terabytes as a full one, computed on its stored elements;
// and, for small random matrices, the same answers as from the full matrix (value, size, class, order).
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-sparse-large-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** rows of statements and a condition that is true after them; prints those that are not */
function checks(first: string, rows: [string, string][]) {
  assert.equal(run(first + "\n" + rows.map(([s, c], i) =>
    `try, ${s} r = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n")), "");
}

const big = "n = 1e6; S = sparse([1 5 9 n], [2 5 7 n], [-3 2.5 4 7], n, n);";
const at = (i: string, j: string, v: string) => `isequal(T, sparse(${i}, ${j}, ${v}, n, n))`;

test("a large sparse matrix takes a sparse logical subscript", () => {
  checks(big, [
    ["T = S; T(T < 0) = 0;", at("[5 9 n]", "[5 7 n]", "[2.5 4 7]")],
    ["T = S; T(T > 3) = 9;", at("[1 5 9 n]", "[2 5 7 n]", "[-3 2.5 9 9]")],
    ["T = S; T(S ~= 0) = [1 2 3 4];", at("[1 5 9 n]", "[2 5 7 n]", "[1 2 3 4]")],
    ["T = S(S > 3);", "issparse(T) && isequal(T, [4;7])"],
    ["T = S; T(S > 99) = [];", "isequal(T, S)"],
    ["T = S(any(S, 2), any(S));", "isequal(T, diag([-3 2.5 4 7]))"],
    ["T = S; T(any(S, 2), :) = [];", "isequal(size(T), [n-4 n]) && nnz(T) == 0"],
    ["T = sparse(2^40, 1); T(1) = 3; T(T > 5) = [];", "isequal(size(T), [2^40 1]) && nnz(T) == 1"],
    ["T = sparse(1, 3); T(sparse([false false false false true])) = 2;", "isequal(T, [0 0 0 0 2])"],
  ]);
  assert.equal(run("S = sparse(1, 3); try, S(sparse(1, 9, true)), catch e, disp(e.identifier), end"), "MATLAB:badsubscript\n");
});

test("reductions of a large sparse matrix", () => {
  checks(big, [
    ["[a, i] = max(S);", "issparse(a) && ~issparse(i) && isequal(find(a), [5 7 n]) && isequal(i([1 2 5 7 n]), [1 2 5 9 n])"],
    ["[a, i] = min(S, [], 2);", "isequal(a, sparse(1, 1, -3, n, 1)) && isequal(i([1 2 5 n]), [2;1;1;1])"],
    ["[a, i] = max(S, [], 'all');", "a == 7 && i == n^2"],
    ["", "max(S(:)) == 7 && min(S(:)) == -3 && trace(S) == 9.5"],
    ["", "nnz(prod(S)) == 0 && nnz(prod(S, 2)) == 0 && isequal(size(prod(S)), [1 n])"],
    ["T = S; T(2, 5) = NaN;", "isequal(sum(T, 'omitnan'), sum(S)) && isnan(max(T(2, 5))) && isequal(max(T), max(S))"],
    ["T = S; T(2, 5) = NaN;", "~isequal(T, T) && isequaln(T, T) && ~isequaln(S, T) && isequal(S, S, S)"],
    ["", "isequal({S}, {S}) && ~isequal(S, S.')"],
    ["", "isequal(unique(S), [-3;0;2.5;4;7])"],
    ["", "dot(S(:, n), S(:, n)) == 49 && full(sum(dot(S, S))) == 9+6.25+16+49"],
    ["T = sort(S);", at("[1 n n n]", "[2 5 7 n]", "[-3 2.5 4 7]")],
    ["T = sort(S, 2, 'descend');", at("[1 5 9 n]", "[n 1 1 1]", "[-3 2.5 4 7]")],
  ]);
});

test("elementwise functions and moved elements of a large sparse matrix", () => {
  checks(big, [
    ["T = mod(S, 3);", at("[5 9 n]", "[5 7 n]", "[2.5 1 1]")],
    ["T = rem(S, 2);", at("[1 5 n]", "[2 5 n]", "[-1 .5 1]")],
    ["T = round(S * 1.01, 1);", at("[1 5 9 n]", "[2 5 7 n]", "[-3 2.5 4 7.1]")],
    ["T = max(S, 0);", at("[5 9 n]", "[5 7 n]", "[2.5 4 7]")],
    ["T = min(S, S.');", at("[1 2 5 n]", "[2 1 5 n]", "[-3 -3 2.5 7]")],
    ["T = max(S, S.');", at("[5 9 7 n]", "[5 7 9 n]", "[2.5 4 4 7]")],
    ["T = hypot(S, sparse(0));", "issparse(T) && isequal(T, abs(S))"],
    ["T = single(S);", "issparse(T) && isa(T, 'single') && isequal(T, S)"],
    ["T = logical(S);", "islogical(T) && isequal(T, S ~= 0) && isequal(double(T), S ~= 0)"],
    ["T = circshift(S, 1);", at("[2 6 10 1]", "[2 5 7 n]", "[-3 2.5 4 7]")],
    ["T = circshift(S, [0 -2]);", at("[1 5 9 n]", "[n 3 5 n-2]", "[-3 2.5 4 7]")],
    ["T = rot90(S);", at("[n-1 n-4 n-6 1]", "[1 5 9 n]", "[-3 2.5 4 7]")],
    ["", "isequal(rot90(S, 2), rot90(rot90(S))) && isequal(rot90(S, 3), rot90(S, -1))"],
    ["", "isequal(permute(S, [2 1]), S.') && isequal(squeeze(S), S)"],
    ["T = accumarray([1 1;n n;1 1], [1;2;5], [n n], [], 0, true);", at("[1 n]", "[1 n]", "[6 2]")],
    ["T = accumarray([1 1;n n;1 1], [1;2;5], [n n], @max, 0, true);", at("[1 n]", "[1 n]", "[5 2]")],
  ]);
});

test("a sum of Inf and -Inf is NaN, and nothing else is printed", () => {
  checks("x = [Inf -Inf];", [
    ["", "isnan(sum(x)) && isnan(sum(x, 'omitnan')) && isnan(sum(sparse(x))) && isnan(sum(sparse(x), 'omitnan'))"],
    ["", "isnan(mean(x)) && isnan(mean(x, 'omitnan')) && isnan(dot(x, [1 1])) && isnan(dot(sparse(x), sparse([1 1]))) && isnan(cov(x))"],
    ["", "isnan(prod([x 0])) && sum([1e308 1e308]) == Inf"],
  ]);
});

test("on small random matrices the stored elements give the full matrix's answers", () => {
  // (a linear congruential generator of its own: the same matrices on every run)
  let seed = 7;
  const next = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
  const pools = {
    real: ["1", "-2", "3", ".5", "NaN", "Inf", "-Inf", "-7.5", "2", "3", "-1"],
    single: ["single(1)", "-2", "2.5", "-1", "3"],
    logical: ["true"],
    complex: ["1+2i", "-3i", "2-1i", "-2", "3+4i", "5", "NaN"],
  };
  const unary = ["max(S)", "min(S)", "max(S,[],2)", "min(S,[],2)", "max(S,[],'all')", "prod(S)", "prod(S,2)", "sort(S)", "sort(S,2)",
    "sort(S,'descend')", "sort(S,2,'descend')", "unique(S)", "mod(S,3)", "rem(S,-2)", "mod(S,0)", "max(S,0)", "min(S,1)", "max(S,NaN)",
    "double(S)", "single(S)", "round(S,1)", "circshift(S,1)", "circshift(S,[1 -2])", "circshift(S,1,2)", "rot90(S)", "rot90(S,2)",
    "rot90(S,3)", "permute(S,[2 1])", "sum(S,'omitnan')", "sum(S,2,'omitnan')", "S(S~=0)", "S(S==0)", "nthroot(S,3)", "atan2(S,1)", "atan2(S,-1)"];
  const lines = ["function main"];
  for (let k = 0; k < 60; k++) {
    const kind = (["real", "real", "single", "logical", "complex"] as const)[next(5)];
    const m = 1 + next(4), n = 1 + next(4), dense = 1 + next(4);
    const row = () => Array.from({ length: n }, () => (next(4) < dense ? pools[kind][next(pools[kind].length)] : kind === "logical" ? "false" : "0")).join(" ");
    const text = `[${Array.from({ length: m }, row).join(";")}]`;
    lines.push(`S = sparse(${text}); F = full(S);`);
    for (const e of unary) lines.push(`same(@(S) ${e}, S, F, '${e.replace(/'/g, "''")} ${text}');`);
    for (const e of ["max(S)", "min(S)", "max(S,[],2)", "min(S,[],2)", "max(S,[],'all')"]) {
      lines.push(`[a, i] = ${e}; S0 = S; S = F; [b, j] = ${e}; S = S0; if ~isequaln(full(a), b) || ~isequal(i, j), disp('[a,i] = ${e.replace(/'/g, "''")} ${text}'), end`);
    }
  }
  lines.push("end", "function same(f, S, F, what)",
    "try, a = f(S); catch e, a = e.message; end", "try, b = f(F); catch e, b = e.message; end",
    "if ischar(a) || ischar(b), ok = isequal(a, b); else, ok = issparse(a) && isequaln(full(a), b) && isequal(class(a), class(b)) && isequal(size(a), size(b)); end",
    "if ~ok, disp(what), end", "end");
  assert.equal(run(lines.join("\n")), "");
});
