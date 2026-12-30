import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/interp_gridded.py: griddedInterpolant.  The expected values are polynomials that a method reproduces
// exactly, or interp1's and interpn's, which other tests compare with MATLAB's own.
const CLI = __dirname + "/../src/cli.js";
function run(lines: string[]): string {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}
function checks(setup: string[], conditions: string[]) {
  const out = run([...setup, ...conditions.map((c, i) => `fprintf('%d %d\\n', ${i}, ${c});`)]);
  assert.deepEqual(conditions.filter((_, i) => !out.split("\n").includes(`${i} 1`)), [], out);
}
const near = "near = @(a, b) isequal(size(a), size(b)) && isequal(isnan(a), isnan(b)) && all(abs(a(:) - b(:)) < 1e-11 | isnan(a(:)));";

test("griddedInterpolant: how an interpolant is displayed", () => {
  const block = (g: string, v: string, a: string, b: string) => `F = \n\n  griddedInterpolant with properties:\n\n            GridVectors: ${g}\n                 Values: ${v}\n                 Method: '${a}'\n    ExtrapolationMethod: '${b}'\n`;
  const out = run(["x = (1:80)'; F = griddedInterpolant(x, x.^2)", "F = griddedInterpolant([0 2 3 7], [4 -1 6 8], \"makima\", \"none\")"]);
  assert.ok(out.includes(block("{[80×1 double]}", "[80×1 double]", "linear", "linear")), out);
  assert.ok(out.includes(block("{[0 2 3 7]}", "[4 -1 6 8]", "makima", "none")), out);
});

test("griddedInterpolant in one dimension: every method inside and beyond the grid, and each pair of them", () => {
  checks([
    near, "x = [1 2 3 4 5]; v = [7 3 11 20 5]; in = 1:0.25:5; far = [-1 0.5 5.5 8]; ok = true; okx = true; okn = true;",
    "ms = {'linear','nearest','pchip','cubic','makima','spline'};",
    "for a = ms, for b = ms, F = griddedInterpolant(x, v, a{1}, b{1}); ok = ok && near(F(in), interp1(x, v, in, a{1}, 'extrap')); okx = okx && near(F(far), interp1(x, v, far, b{1}, 'extrap')); end, G = griddedInterpolant(x, v, a{1}, 'none'); okn = okn && all(isnan(G(far))) && near(G(in), F(in)); end",
    "N = griddedInterpolant(x, v, 'next'); P = griddedInterpolant(x, v, 'previous'); D = griddedInterpolant(5:-1:1, flip(v));",
    "M = griddedInterpolant(x', [v' 2*v' v'.^2]); L = griddedInterpolant([7 9 20]); Z = griddedInterpolant(x, v + 1i*x);",
  ], [
    "ok", "okx", "okn",
    "isequal(N([0 1 1.5 5]), [7 7 3 5])", "isequal(P([1 1.5 5 9]), [7 7 5 5])",
    "isequal(D(in), interp1(x, v, in))", "isequal(size(M([1.5 2])), [2 3]) && isequal(M(2), [3 6 9])",
    "isequal(L([1.5; 3; 4]), [8; 20; 31])", "isequal(Z(6), -10 + 6i)", "isequal(size(D(ones(2,3))), [2 3]) && isequal(size(D({in})), [17 1])",
    "isnan(D(NaN)) && isempty(D([]))", "strcmp(class(D(single(2))), 'single') && strcmp(class(griddedInterpolant(single(magic(3)), 'spline')(1.5, 2)), 'single')",
  ]);
});

test("griddedInterpolant in more dimensions: exact polynomials inside and beyond the grid, sizes, sets of values", () => {
  checks([
    near, "[X, Y] = ndgrid(1:4, 0:2:8); l = @(x, y) 2*x - 3*y + x.*y + 1; q = @(x, y) x.^2.*y.^2 - 3*x.*y.^2 + y; c = @(x, y) x.^3.*y.^2 - x.*y.^3;",
    "a = [1.5 -2 9 2; 3 7.5 0.5 4]; b = [0.5 3 -4 20; 7 8 1 1.25]; L = griddedInterpolant(X, Y, l(X, Y)); Q = griddedInterpolant({1:4, 0:2:8}, q(X, Y), 'cubic');",
    "S = griddedInterpolant(X, Y, c(X, Y), 'spline'); R = griddedInterpolant({4:-1:1, 8:-2:0}, rot90(c(X, Y), 2), 'spline');",
    "W = griddedInterpolant(X, Y, cat(3, X, Y, X.*Y)); NN = griddedInterpolant(X, Y, l(X, Y), 'linear', 'nearest'); O = griddedInterpolant(X, Y, q(X, Y), 'cubic', 'none');",
    "[A1, A2, A3] = ndgrid(1:3, 1:4, 1:5); t = @(x, y, z) x.*y.*z - 2*z + y; T = griddedInterpolant(A1, A2, A3, t(A1, A2, A3)); SP = griddedInterpolant(A1, A2, A3, t(A1, A2, A3), 'spline');",
  ], [
    "near(L(a, b), l(a, b))", "near(Q(a, b), q(a, b))", "all(abs(S(a(:), b(:)) - c(a(:), b(:))) < 1e-8)", "near(R(a, b), S(a, b))",
    "near(L([a(:) b(:)]), L(a(:), b(:)))", "isequal(size(L([a(:) b(:)])), [8 1])",
    "near(L({1:3, [0.5 9]}), l([1; 2; 3], [0.5 9])) && near(L(1:3, [0.5; 9]), L({1:3, [0.5 9]}))",
    "isequal(size(W(a, b)), [2 4 3]) && near(squeeze(W(1.5, 3)), [1.5; 3; 4.5])",
    "isequal(NN([9 0], [3 -5]), [l(4, 3) l(1, 0)]) || isequal(NN([9 0], [3 -5]), [l(4, 4) l(1, 0)])",
    "isequal(isnan(O(a, b)), a < 1 | a > 4 | b < 0 | b > 8)", "near(T([0 2.5 9], [5 1.5 2], [7 2.25 -1]), t([0 2.5 9], [5 1.5 2], [7 2.25 -1]))",
    "near(SP(0, 5, 7), t(0, 5, 7))", "isequal(size(T(zeros(6, 3))), [6 1])", "isnan(L(NaN, 1))",
  ]);
});

test("griddedInterpolant: properties, copies, and the empty object", () => {
  checks([
    "F = griddedInterpolant([1 2 3], [1 4 9]); G = F; G.Method = 'spline'; G.Values = [2 8 18]; E = griddedInterpolant; E.GridVectors = {1:3, 1:2}; E.Values = [1 2; 3 4; 5 6];",
    "s.f = F; k = {F, G}; D = griddedInterpolant(magic(3));",
  ], [
    "strcmp(F.Method, 'linear') && strcmp(G.Method, 'spline') && strcmp(G.ExtrapolationMethod, 'linear')", "F(2.5) == 6.5 && abs(G(2.5) - 12.5) < 1e-14 && E(1.5, 1.5) == 2.5",
    "isequal(F.GridVectors, {[1 2 3]}) && isequal(D.GridVectors, {1:3, 1:3}) && D.Values(2) == 3", "strcmp(class(F), 'griddedInterpolant') && isa(F, 'griddedInterpolant')",
    "isequal(F, F) && ~isequal(F, G)", "s.f(2) == 4 && k{2}(3) == 18", "abs(integral(@(t) F(t), 1, 3) - 9) < 1e-12",
  ]);
});

test("griddedInterpolant: what it refuses, in words, and the warnings", () => {
  const bad = ["griddedInterpolant([1 1 2], 1:3)", "griddedInterpolant({1:3, [1 3 2]}, magic(3))", "griddedInterpolant(1:2, 1:3)", "griddedInterpolant(1, 1)", "griddedInterpolant(int8([1 2]))", "griddedInterpolant('linear')",
    "griddedInterpolant([1 2 3], 'quintic')", "griddedInterpolant(magic(3), 'makima')", "griddedInterpolant(magic(3), 'next')", "F()", "F(1, 2)", "F('a')", "F(1i)", "F{1}", "F(1) = 2;", "F.Foo", "F.Method = 'x';", "[F F]", "F + 1",
    "D([1 2 3])", "D(1:3, 1:2)", "D(1, single(1))", "P(0)", "N(4)", "E(1)"];
  const out = run(["F = griddedInterpolant([1 2 3], [1 4 9]); D = griddedInterpolant(magic(3)); P = griddedInterpolant(1:3, 1:3, 'previous'); N = griddedInterpolant(1:3, 1:3, 'next'); E = griddedInterpolant;",
    ...bad.map((c) => `try, ${c}; disp('answered'), catch e, disp(['no: ' e.message]), end`)]);
  assert.equal(out.match(/^no: ./gm)?.length, bad.length, out);
  assert.doesNotMatch(out, /answered|Traceback|numpy|attribute|reshape|argument must be/);
  const w = spawnSync(process.execPath, [CLI, "--matlab"], { encoding: "utf8", input: ["A = griddedInterpolant(magic(3), 'pchip'); B = griddedInterpolant({[1 2 4], 1:3}, magic(3), 'cubic'); disp([A.Method ' ' B.Method])"].join("\n") + "\n" });
  assert.match(w.stderr + w.stdout, /'pchip' method is only supported in 1D[^]*'cubic' method requires the grid to have a uniform spacing[^]*linear spline/);
});
