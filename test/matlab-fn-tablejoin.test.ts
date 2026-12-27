import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/tables_join.py: innerjoin, outerjoin and combinations. The expected values follow from the rules on the
// functions' pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
/** each pair is two expressions the program compares with isequaln; the ones that aren't equal */
const same = (setup: string[], pairs: [string, string][]) => {
  const out = run([...setup, ...pairs.map(([a, b], i) => `if ~isequaln(${a}, ${b}), disp('${i}'), end`), "disp('end')"]);
  assert.deepEqual(out.trim().split("\n").filter((l) => l !== "end").map((l) => pairs[+l] ?? l), []);
};
const errors = (setup: string[], cases: [string, RegExp][]) => {
  const out = run([...setup, ...cases.map(([a]) => `try, ${a}; disp('no error'), catch e, disp(strrep(e.message, newline, ' ')), end`)]).trimEnd().split("\n");
  cases.forEach(([a, r], i) => assert.match(out[i] ?? "", r, a));
};
const SHOP = [
  "A = table([30; 10; 10; 40], [\"c\"; \"a\"; \"b\"; \"d\"], VariableNames=[\"id\", \"who\"]);",
  "B = table([10; 30; 50; 10], {'p'; 'q'; 'r'; 's'}, [1 2; 3 4; 5 6; 7 8], VariableNames=[\"id\", \"code\", \"xy\"]);",
];

test("innerjoin: every pair of matching rows, by key or in the left table's order", () => {
  same([...SHOP, "[T, i, j] = innerjoin(A, B); [S, p, q] = innerjoin(A, B, RowOrder=\"stable\");",
    "U = innerjoin(A, B, LeftVariables=\"who\", RightVariables=[3 1]);", "N = innerjoin(A(1:2, :), B(3, :));",
    "C = table([\"p\"; \"s\"], [1; 2], VariableNames=[\"k\", \"id\"]); [V, vi, vj] = innerjoin(B, C, LeftKeys=2, RightKeys=\"k\");"], [
    ["T.Properties.VariableNames", "{'id', 'who', 'code', 'xy'}"], ["T.id", "[10; 10; 10; 10; 30]"], ["T.who", "[\"a\"; \"a\"; \"b\"; \"b\"; \"c\"]"],
    ["T.code", "{'p'; 's'; 'p'; 's'; 'q'}"], ["T.xy", "[1 2; 7 8; 1 2; 7 8; 3 4]"], ["i", "[2; 2; 3; 3; 1]"], ["j", "[1; 4; 1; 4; 2]"],
    ["p", "[1; 2; 2; 3; 3]"], ["q", "[2; 1; 4; 1; 4]"], ["S.id", "[30; 10; 10; 10; 10]"],
    ["U.Properties.VariableNames", "{'who', 'xy', 'id'}"], ["size(N)", "[0 4]"],
    ["V.Properties.VariableNames", "{'id_B', 'code', 'xy', 'id_C'}"], ["[vi vj]", "[1 1; 4 2]"], ["V.id_C", "[1; 2]"],
  ]);
});

test("outerjoin: full, left and right; missing values where there is no match; merged keys", () => {
  same([...SHOP, "[T, i, j] = outerjoin(A, B); [M, mi, mj] = outerjoin(A, B, MergeKeys=true);",
    "[L, li, lj] = outerjoin(A, B, Type=\"left\", RowOrder=\"stable\"); [R, ri, rj] = outerjoin(A, B, Type=\"right\", RowOrder=\"stable\");",
    "[F, fi, fj] = outerjoin(A, B, 'RowOrder', 'stable'); W = outerjoin(A, B, MergeKeys=true, LeftVariables=\"who\", RightVariables=\"code\");"], [
    ["T.Properties.VariableNames", "{'id_A', 'who', 'id_B', 'code', 'xy'}"], ["T.id_A", "[10; 10; 10; 10; 30; 40; NaN]"],
    ["T.id_B", "[10; 10; 10; 10; 30; NaN; 50]"], ["i", "[2; 2; 3; 3; 1; 4; 0]"], ["j", "[1; 4; 1; 4; 2; 0; 3]"],
    ["T.who(end)", "string(missing)"], ["T.code(5:7)", "{'q'; ''; 'r'}"], ["T.xy(5:7, :)", "[3 4; NaN NaN; 5 6]"],
    ["M.Properties.VariableNames", "{'id', 'who', 'code', 'xy'}"], ["M.id", "[10; 10; 10; 10; 30; 40; 50]"], ["[mi mj]", "[i j]"],
    ["[li lj]", "[1 2; 2 1; 2 4; 3 1; 3 4; 4 0]"], ["[ri rj]", "[2 1; 3 1; 1 2; 0 3; 2 4; 3 4]"],
    ["[fi fj]", "[1 2; 2 1; 2 4; 3 1; 3 4; 4 0; 0 3]"], ["W.Properties.VariableNames", "{'who', 'code'}"], ["R.id_B", "[10; 10; 30; 50; 10; 10]"],
  ]);
});

test("joins: keys of several variables, row names, other classes, no rows", () => {
  same(["A = table([1; 1; 2], [\"x\"; \"y\"; \"x\"], int8([7; 8; 9]), VariableNames=[\"a\", \"b\", \"n\"], RowNames=[\"r3\", \"r1\", \"r2\"]);",
    "B = table({'x'; 'y'}, single([2; 1]), seconds([5; 6]), VariableNames=[\"b\", \"a\", \"s\"], RowNames=[\"r2\", \"r9\"]);",
    "[T, i, j] = innerjoin(A, B); R = innerjoin(A(:, 1), B(:, 3), Keys=\"Row\"); O = outerjoin(A(:, 1), B(:, 3), Keys=\"Row\");",
    "X = table([NaN; 1], [3; 4], VariableNames=[\"k\", \"p\"]); Y = table([1; 2], [5; 6], VariableNames=[\"k\", \"q\"]); G = outerjoin(X, Y, MergeKeys=true);",
    "E = outerjoin(Y, X([], :), MergeKeys=true); Y.Properties.VariableUnits = [\"\", \"kg\"]; H = innerjoin(X, Y);",
    "D = table({[1 2]; 3}, [1; 1i], seconds([1; 2]), [1; 9], VariableNames=[\"c\", \"z\", \"s\", \"k\"]); K = outerjoin(Y, D, Keys=\"k\", Type=\"left\");"], [
    ["[i j]", "[2 2; 3 1]"], ["class(T.n)", "'int8'"], ["T.Properties.RowNames", "{}"],
    ["R.Properties.RowNames", "{'r2'}"], ["R.a", "2"], ["O.Properties.RowNames", "{'r1'; 'r2'; 'r3'; 'r9'}"], ["O.a", "[1; 2; 1; NaN]"],
    ["seconds(O.s)", "[NaN; 5; NaN; 6]"], ["G.k", "[1; 2; NaN]"], ["G.p", "[4; NaN; 3]"], ["E.k", "[1; 2]"], ["E.p", "[NaN; NaN]"],
    ["H.Properties.VariableUnits", "{'', '', 'kg'}"], ["K.c", "{[1 2]; []}"], ["isnan(K.z)", "[false; true]"],
  ]);
});

test("joins: what they refuse", () => {
  errors([...SHOP, "N = table([10; NaN], [true; false], VariableNames=[\"id\", \"ok\"]);",
    "P = table({'a'; ''}, [1; 2], VariableNames=[\"t\", \"u\"]); Q = table([\"\"; \"b\"], [3; 4], VariableNames=[\"t\", \"w\"]);"], [
    ["innerjoin(A, 3)", /must be tables/], ["innerjoin(A, A, Keys=\"id\")", /told apart by the names of the tables/], ["outerjoin(A, B(:, 1:2))", /told apart/],
    ["innerjoin(A, B, Keys=\"id\", LeftKeys=1)", /can't be combined/], ["innerjoin(A, B, LeftKeys=1)", /given together/],
    ["innerjoin(A, B, LeftKeys=[1 2], RightKeys=1)", /same number/], ["innerjoin(A, B, Keys=\"zz\")", /Unrecognized table variable name 'zz'/],
    ["innerjoin(A(:, 2), B(:, 3))", /no variable name in common/], ["innerjoin(A, B, Keys=\"Row\")", /only of tables that have them/],
    ["innerjoin(N, N(2, :), RightVariables=[])", /doesn't say whether they match/], ["innerjoin(P, Q)", /doesn't say whether they match/],
    ["outerjoin(B, N, MergeKeys=true)", /'ok' of type logical/], ["innerjoin(A, B, MergeKeys=true)", /not an argument name/],
    ["outerjoin(A, B, Type=\"cross\")", /Type must be/], ["innerjoin(A, B, RowOrder=1)", /RowOrder must be/],
    ["outerjoin(A, B, LeftKeys=1, RightKeys=1, MergeKeys=true, LeftVariables=2, RightVariables=1)", /only RightVariables has/],
    ["outerjoin(A, B, LeftKeys=2, RightKeys=2, MergeKeys=true)", /how a merged key is named/], ["innerjoin(A)", /[Nn]ot enough input/], ["innerjoin(A, B, LeftKeys=1, RightKeys=2)", /string|number|double|cell/],
    ["innerjoin(table(0.1, VariableNames=\"k\"), table(single(0.1), VariableNames=\"k\"))", /don't exist in both classes/],
  ]);
});

test("joins: large tables", () => {
  same(["n = 40000; A = table((n:-1:1)', (1:n)', VariableNames=[\"k\", \"a\"]); B = table((1:2:2*n)', (1:n)', VariableNames=[\"k\", \"b\"]);",
    "T = innerjoin(A, B); F = outerjoin(A, B, MergeKeys=true);"], [
    ["height(T)", "n / 2"], ["T.k", "(1:2:n)'"], ["T.a", "n + 1 - T.k"], ["T.b", "(T.k + 1) / 2"], ["height(F)", "n + n / 2"], ["issorted(F.k)", "true"],
  ]);
});

test("combinations: the last input changes fastest, each of its own class, named after its variable", () => {
  same(["m = [1 3; 2 4]; s = [\"u\", \"v\"]; T = combinations(m, s, int8(5)); C = combinations('ab', {3, 'x'}, struct('f', {1, 2}));",
    "Z = combinations(zeros(0, 3), s); q = combinations(seconds([1 2]), 1i, true); L = combinations(1:300, 1:300);"], [
    ["T.Properties.VariableNames", "{'m', 's', 'Var3'}"], ["T.m", "[1; 1; 2; 2; 3; 3; 4; 4]"], ["T.s", "repmat([\"u\"; \"v\"], 4, 1)"],
    ["T.Var3", "int8(repmat(5, 8, 1))"], ["C.Var1", "['a'; 'a'; 'a'; 'a'; 'b'; 'b'; 'b'; 'b']"], ["C.Var2", "{3; 3; 'x'; 'x'; 3; 3; 'x'; 'x'}"], ["[C.Var3.f]", "[1 2 1 2 1 2 1 2]"],
    ["size(Z)", "[0 2]"], ["class(Z.s)", "'string'"], ["seconds(q.Var1)", "[1; 2]"], ["q.Var2", "[1i; 1i]"], ["q.Var3", "[true; true]"],
    ["height(combinations(7))", "1"], ["L{90000, :}", "[300 300]"], ["L{301, :}", "[2 1]"],
  ]);
  errors(["x = 1;"], [["combinations()", /[Nn]ot enough input/], ["combinations(x, x)", /Duplicate table variable name: 'x'/], ["combinations(table(1), 2)", /type table/],
    ["combinations(sparse(1))", /type sparse/], ["combinations(@sin)", /type function_handle/]]);
});

test("outerjoin: row names as the right key are values of a merged key, and complex keys that a size and angle don't tell apart are different", () => {
  same([
    "z = complex([1; 2], [1e20; 1e20]); P = table(z(1), VariableNames=\"k\"); Q = table(z(2), VariableNames=\"k\");",
  ], [
    ["height(innerjoin(P, Q))", "0"], ["height(innerjoin(P, P))", "1"], ["height(outerjoin(P, Q))", "2"], ["height(unique(table(z)))", "2"],
    ["height(union(P, Q))", "2"], ["ismember(P, Q)", "false"], ["height(unique(table(complex([0; -0], [1; 1]))))", "1"],
    ["height(unique(table(complex([-1; -1], [0; -0]))))", "1"],
    ["sortrows(table([3; 1i; -2])).Var1", "[1i; -2; 3]"],
  ]);
  errors(["A = table([\"a\"; \"b\"], VariableNames=\"x\"); B = table([\"x\"; \"y\"], VariableNames=\"x\", RowNames=[\"a\"; \"c\"]);"], [
    ["outerjoin(A, B, LeftKeys=\"x\", RightKeys=\"Row\", MergeKeys=true)", /how a merged key is named whose variables are 'x' and 'Row'.*the row names as a variable/],
  ]);
});
