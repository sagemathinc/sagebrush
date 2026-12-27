import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/tables_table.py: MATLAB's table, its functions, and its versions of the functions for arrays. The expected
// values follow from the rules on the functions' pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
/** each line is an expression whose value the program compares with isequaln; the ones that aren't equal */
const same = (setup: string[], pairs: [string, string][]) => {
  const out = run([...setup, ...pairs.map(([a, b], i) => `if ~isequaln(${a}, ${b}), disp('${i}'), end`), "disp('end')"]);
  assert.deepEqual(out.trim().split("\n").filter((l) => l !== "end").map((l) => pairs[+l] ?? l), []);
};
const errors = (setup: string[], cases: [string, RegExp][]) => {
  const out = run([...setup, ...cases.map(([a]) => `try, ${a}; disp('no error'), catch e, disp(strrep(e.message, newline, ' ')), end`)]).trimEnd().split("\n");
  cases.forEach(([a, r], i) => assert.match(out[i] ?? "", r, a));
};
const PETS = [
  "kg = [4.25; 31; 0.5]; name = [\"Mo\"; \"Rex\"; missing]; ok = [true; true; true];",
  "T = table(name, kg, ok, RowNames=[\"r1\", \"r2\", \"r30\"]);",
];

test("table: the display centers each block under its name, numbers to the right, text to the left", () => {
  assert.equal(run([...PETS, "T", "T(1,2)", "T([],:)", "table()"]), [
    "", "T =", "", "  3×3 table", "",
    "             name        kg      ok  ",
    "           _________    ____    _____", "",
    "    r1     \"Mo\"         4.25    true ",
    "    r2     \"Rex\"          31    true ",
    "    r30    <missing>     0.5    true ", "", "",
    "ans =", "", "  table", "",
    "           kg ", "          ____", "",
    "    r1    4.25", "", "",
    "ans =", "", "  0×3 empty table", "", "    name    kg    ok", "    ____    __    __", "", "",
    "ans =", "", "  0×0 empty table", "", "",
  ].join("\n"));
  assert.equal(run(["format compact", "A = table([1 20; 3 4], {'a'; 7}, single([0.1; 1000000]), int8([5; -5]))"]), [
    "A =", "  2×4 table",
    "     Var1      Var2     Var3     Var4",
    "    _______    _____    _____    ____",
    "    1    20    {'a'}      0.1      5 ",
    "    3     4    {[7]}    1e+06     -5 ", "",
  ].join("\n"));
});

test("table: subscripts with parentheses, braces and dots", () => {
  same(PETS, [
    ["size(T)", "[3 3]"], ["class(T)", "'table'"], ["T.kg", "kg"], ["T.(2)", "kg"], ["T.(\"kg\")(2)", "31"], ["T{2, 2}", "31"],
    ["T{\"r30\", \"kg\"}", "0.5"], ["T{[true false true], 'kg'}", "[4.25; 0.5]"], ["T{:, [\"kg\" \"ok\"]}", "[4.25 1; 31 1; 0.5 1]"],
    ["T([3 1], 2).Properties.RowNames", "{'r30'; 'r1'}"], ["T(:, [3 2]).Properties.VariableNames", "{'ok', 'kg'}"],
    ["T(T.kg > 1, :).name", "[\"Mo\"; \"Rex\"]"], ["T{end, 2}", "0.5"], ["height(T) + 10 * width(T)", "33"], ["T(:, :)", "T"],
    ["T.Properties.DimensionNames", "{'Row', 'Variables'}"], ["T.Row", "{'r1'; 'r2'; 'r30'}"],
  ]);
  errors(PETS, [["T.foo", /Unrecognized table variable name 'foo'/], ["T(4, 1)", /Row index exceeds/], ["T(1, 4)", /Variable index exceeds/],
    ["T(\"zz\", :)", /Unrecognized row name 'zz'/], ["T(1)", /two subscripts/], ["T{1}", /two subscripts/], ["T(0, 1)", /positive integer/],
    ["T(1.5, 1)", /positive integer/]]);
});

test("table: assignment changes, adds, grows and deletes; a copy is another table", () => {
  same([...PETS, "A = T; A.kg(2) = 7; A.age = [1; 2; 3]; B = T; B.kg = []; C = T; C(2, :) = []; D = table([1; 2], {'a'; 'b'});",
    "D(end + 1, :) = {5, 'c'}; E = D; E.Properties.VariableNames{1} = 'n'; F = D; F{2, 1} = 9; G = table([1; 2]); G.Var1(1) = NaN;",
    "H = table([1; 2]); H{4, 1} = 8;"], [
    ["T.kg(2)", "31"], ["A.kg", "[4.25; 7; 0.5]"], ["A.Properties.VariableNames", "{'name', 'kg', 'ok', 'age'}"], ["width(B)", "2"],
    ["C.Properties.RowNames", "{'r1'; 'r30'}"], ["D.Var1", "[1; 2; 5]"], ["D.Var2", "{'a'; 'b'; 'c'}"], ["E.n", "[1; 2; 5]"], ["F.Var1", "[1; 9; 5]"],
    ["G.Var1", "[NaN; 2]"], ["H.Var1", "[1; 2; 0; 8]"],
  ]);
  errors(PETS, [["T.x = [1; 2]", /must match the height/], ["T.Properties.VariableNames = {'a', 'a', 'b'}", /Duplicate/],
    ["T.Properties.Nope = 1", /Unrecognized table property/]]);
});

test("table: concatenation by variable names", () => {
  same(["A = table([1; 2], [3; 4], VariableNames=[\"p\", \"q\"]); B = table(5, 6, VariableNames=[\"q\", \"p\"]);"], [["table2array([A; B])", "[1 3; 2 4; 6 5]"]]);
  same(["A = table([1; 2]); C = [A, table([7; 8], VariableNames=\"r\")];"], [["C.Properties.VariableNames", "{'Var1', 'r'}"], ["C.r", "[7; 8]"]]);
  errors(["A = table([1; 2]);"], [["[A; table(1, VariableNames=\"z\")]", /same variable names/], ["[A, A]", /Duplicate table variable name/],
    ["[A, table(1, VariableNames=\"z\")]", /same number of rows/]]);
});

test("table, array2table, cell2table, struct2table: names, options and errors", () => {
  same(["x = [1; 2]; M = [1 2 3; 4 5 6]; s = struct('a', {1, 2}, 'b', {'u', 'vw'});"], [
    ["table(x, x + 1).Properties.VariableNames", "{'x', 'Var2'}"], ["array2table(M).Properties.VariableNames", "{'M1', 'M2', 'M3'}"],
    ["array2table(M(1, :)).Properties.VariableNames", "{'Var1', 'Var2', 'Var3'}"], ["array2table(M).M3", "[3; 6]"],
    ["size(array2table(zeros(0, 3)))", "[0 3]"], ["class(array2table(int8(M)).Var2)", "'int8'"],
    ["cell2table({1 'a'; 2 'bc'}).Var1", "[1; 2]"], ["cell2table({1 'a'; 2 'bc'}).Var2", "{'a'; 'bc'}"], ["cell2table({[1 2]; [3 4]}).Var1", "[1 2; 3 4]"],
    ["struct2table(s).b", "{'u'; 'vw'}"], ["struct2table(struct('a', [5; 6])).a", "[5; 6]"], ["height(struct2table(struct('a', [5; 6]), AsArray=true))", "1"],
    ["table('Size', [2 2], 'VariableTypes', {'double', 'string'}).Var1", "[0; 0]"],
  ]);
  errors([], [["table([1; 2], 3)", /same number of rows/], ["table(1, VariableNames=[\"a\", \"b\"])", /number of variable names/],
    ["array2table(ones(2, 2, 2))", /must be a matrix/], ["cell2table(3)", /cell array/], ["struct2table(3)", /structure/],
    ["struct2table(struct('a', [1; 2], 'b', 1))", /same number of rows/], ["array2table()", /Not enough input/]]);
});

test("table2array, table2cell, table2struct, istable, head, tail, mergevars, splitvars", () => {
  same(["T = table([1; 2; 3], [4; 5; 6], VariableNames=[\"a\", \"b\"]); s = table2struct(T); w = table2struct(T, ToScalar=true);",
    "m = mergevars(T, [1 2], NewVariableName=\"m\"); v = splitvars(m); u = splitvars(m, \"m\", NewVariableNames=[\"p\", \"q\"]);"], [
    ["table2array(T)", "[1 4; 2 5; 3 6]"], ["class(table2array(table(single(1), 2)))", "'single'"], ["table2cell(T)", "{1 4; 2 5; 3 6}"],
    ["size(s)", "[3 1]"], ["s(2)", "struct('a', 2, 'b', 5)"], ["w.b", "[4; 5; 6]"], ["[istable(T), istable(5), istable({T})]", "[true false false]"],
    ["head(T, 2).a", "[1; 2]"], ["tail(T, 1).b", "6"], ["head((1:20)')", "(1:8)'"], ["tail((1:20)', 3)", "[18; 19; 20]"], ["height(head(T, Inf))", "3"],
    ["m.m", "[1 4; 2 5; 3 6]"], ["v.Properties.VariableNames", "{'m_1', 'm_2'}"], ["u.q", "[4; 5; 6]"],
  ]);
  errors(["T = table([1; 2], [\"a\"; \"b\"]);"], [["table2array(5)", /must be a table/], ["head(T, 1.5)", /positive integer/], ["mergevars(T, 7)", /exceeds/],
    ["splitvars(T, \"no\")", /Unrecognized/], ["istable()", /Not enough input/]]);
});

test("a table in calculations: each variable, matched by name", () => {
  same(["A = table([1; 2], [3; 4], VariableNames=[\"p\", \"q\"]); B = table([10; 20], [30; 40], VariableNames=[\"q\", \"p\"]);",
    "N = table([1; NaN; 3]);"], [
    ["table2array(A + 1)", "[2 4; 3 5]"], ["table2array(A + B)", "[31 13; 42 24]"], ["table2array(2 .\\ A)", "[0.5 1.5; 1 2]"], ["table2array(A .^ 2)", "[1 9; 4 16]"],
    ["table2array(A > 2)", "logical([0 1; 0 1])"], ["table2array(-A)", "[-1 -3; -2 -4]"], ["table2array(sum(A))", "[3 7]"], ["table2array(mean(A, 2))", "[2; 3]"],
    ["table2array(max(A))", "[2 4]"], ["sum(N).Var1", "NaN"], ["sum(N, \"omitnan\").Var1", "4"], ["table2array(cumsum(A))", "[1 3; 3 7]"],
    ["class(sum(table(int8([100; 100]))).Var1)", "'int8'"], ["sum(table(int8([100; 100]))).Var1", "int8(127)"],
  ]);
  errors(["A = table([1; 2]);"], [["A + table([\"a\"; \"b\"])", /not supported for the table variable/], ["A + table([1; 2; 3])", /same size/], ["A * A", /Matrix operations/],
    ["sum(table(\"a\"))", /not supported for the table variable/]]);
});

test("rows of a table: sortrows, unique, sets, ismember, repmat", () => {
  same(["T = table([2; 1; NaN; 1], [\"b\"; \"z\"; \"a\"; \"c\"], VariableNames=[\"n\", \"s\"]); [~, i] = sortrows(T, \"n\"); [~, j] = sortrows(T, \"n\", \"descend\");",
    "[~, k] = sortrows(T, [\"n\", \"s\"], {'ascend', 'descend'}); [~, m] = sortrows(T, -1, MissingPlacement=\"last\"); R = table([3; 1], RowNames=[\"z\", \"a\"]);",
    "A = table([5; 1; 5; 2]); B = table([7; 2; 5; 7]); [u, ia, ic] = unique(A); [c, p, q] = intersect(A, B); [d, e] = setdiff(A, B); [f, g] = ismember(A, B);",
    "[h, x, y] = union(A, B); z = setxor(A, B, \"stable\");"], [
    ["i", "[2; 4; 1; 3]"], ["j", "[3; 1; 2; 4]"], ["k", "[2; 4; 1; 3]"], ["m", "[1; 2; 4; 3]"], ["sortrows(R, \"RowNames\").Var1", "[1; 3]"],
    ["u.Var1", "[1; 2; 5]"], ["ia", "[2; 4; 1]"], ["ic", "[3; 1; 3; 2]"], ["c.Var1", "[2; 5]"], ["p", "[4; 1]"], ["q", "[2; 3]"], ["d.Var1", "1"], ["e", "2"],
    ["f", "logical([1; 0; 1; 1])"], ["g", "[3; 0; 3; 2]"], ["h.Var1", "[1; 2; 5; 7]"], ["x", "[2; 4; 1]"], ["y", "1"], ["z.Var1", "[1; 7]"],
    ["height(unique(table([NaN; NaN])))", "2"], ["height(unique(table([NaN; NaN]), TreatMissingAsDistinct=false))", "1"],
    ["repmat(A, 1, 2).Properties.VariableNames", "{'Var1', 'Var1_1'}"], ["height(repmat(A, 3, 1))", "12"],
  ]);
  errors(["A = table(1); B = table(1, VariableNames=\"b\");"], [["union(A, B)", /same variable names/], ["ismember(A, 1)", /must be tables/], ["sortrows(A, \"Row\")", /no row names|Unrecognized/]]);
});

test("missing values, moving windows and scaling in a table", () => {
  same(["T = table([1; NaN; 3], [\"a\"; \"b\"; missing]); [R, w] = rmmissing(T); D = table([2; 4; 9], VariableNames=\"d\");"], [
    ["ismissing(T)", "logical([0 0; 1 0; 0 1])"], ["ismissing(T, {3, \"b\"})", "logical([0 0; 0 1; 1 0])"], ["ismissing(T, OutputFormat=\"tabular\").Var1", "[false; true; false]"],
    ["R.Var1", "1"], ["w", "[false; true; true]"], ["height(rmmissing(T, DataVariables=1))", "2"],
    ["fillmissing(T, \"previous\", DataVariables=\"Var1\").Var1", "[1; 1; 3]"], ["fillmissing(T, \"constant\", \"q\", DataVariables=2).Var2", "[\"a\"; \"b\"; \"q\"]"],
    ["standardizeMissing(T, 3).Var1", "[1; NaN; NaN]"], ["movsum(D, 2).d", "[2; 6; 13]"], ["movmax(D, 2, ReplaceValues=false).Properties.VariableNames", "{'d', 'd_movmax'}"],
    ["normalize(D, \"norm\", Inf).d", "[2; 4; 9] / 9"], ["isbetween(D, 3, 9)", "[false; true; true]"], ["table2array(isbetween(D, 4, 9, \"open\", OutputFormat=\"tabular\"))", "false(3, 1)"],
    ["rmoutliers(D, OutlierLocations=D > 8).d", "[2; 4]"],
  ]);
  errors(["T = table([1; 2]);"], [["movsum(T, 2, 1)", /dimension/], ["fillmissing(T, \"linear\", ReplaceValues=false)", /not supported/],
    ["standardizeMissing(table([\"a\"; \"b\"]), {'b', 1})", /give a string/]]);
});

test("plots of a table's variables: coordinates, axis labels, legend names", () => {
  assert.equal(run(["T = table([1; 2; 3], [4; 5; 7], [9; 8; 6], VariableNames=[\"t\", \"u_1\", \"v\"]);",
    "h = plot(T, \"t\", [\"u_1\", \"v\"]); ax = gca; fprintf('%s|%s|%s|%s|', h(1).DisplayName, h(2).DisplayName, ax.XLabel.String, ax.YLabel.String); fprintf('%g ', h(2).YData);",
    "figure; b = plot(T, \"v\"); ax = gca; fprintf('|%s|', ax.YLabel.String); fprintf('%g ', b.XData);",
    "try, plot(T), catch e, fprintf('|%s\\n', e.message), end"]).split("\n")[0], "u_1|v|t||9 8 6 |v|1 2 3 |plot: after the table come the variables to plot, and then names and values.");
});

test("cell arrays of character vectors: sorted, distinct and grouped as text", () => {
  same(["C = table({'b'; 'a'; 'b'}, [1; 2; 3], VariableNames=[\"k\", \"v\"]);"], [
    ["sortrows(C).k", "{'a'; 'b'; 'b'}"], ["sortrows(C, \"k\", \"descend\").v", "[1; 3; 2]"], ["unique(C(:, 1)).k", "{'a'; 'b'}"],
    ["varfun(@sum, C, GroupingVariables=\"k\").sum_v", "[2; 4]"], ["varfun(@sum, C, GroupingVariables=\"k\").k", "{'a'; 'b'}"],
    ["ismember(C(:, 1), table({'a'}, VariableNames=\"k\"))", "[false; true; false]"],
  ]);
});

test("tables without rows: calculations, the largest of none, missing data", () => {
  same(["T = table(zeros(0, 1)); S = table(zeros(0, 1), strings(0, 1)); C = T + table(1); D = table(1) - T; M = max(T); W = table(zeros(0, 2));"], [
    ["[height(C) height(C.Var1) height(D) height(D.Var1)]", "[0 0 0 0]"], ["isequal(size(M.Var1, 1), height(M))", "true"], ["sum(T)", "table(0)"],
    ["height(table([1; 2]) + table(1))", "2"], ["height(table(1) + table([1; 2]))", "2"],
    ["size(ismissing(T))", "[0 1]"], ["size(rmmissing(T))", "[0 1]"], ["size(ismissing(S))", "[0 2]"], ["size(rmmissing(S))", "[0 2]"],
    ["size(rmmissing(W, MinNumMissing=2))", "[0 1]"], ["size(standardizeMissing(T, 1))", "[0 1]"],
  ]);
  assert.match(run(["T = table(zeros(0, 1)); C = T + table(1), M = max(T)"]), /0×1 empty table[^]*0×1 empty table/);
});

test("variables that a calculation appends extend the custom properties of the variables", () => {
  same(["T = addprop(table([1; 2]), 'price', 'variable'); T.Properties.CustomProperties.price = 5; U = movsum(T, 2, ReplaceValues=false); V = U(:, 2);"], [
    ["U.Properties.CustomProperties.price", "[5 0]"], ["V.Properties.CustomProperties.price", "0"], ["V.Var1_movsum", "[1; 3]"],
    ["movsum(T, 2).Properties.CustomProperties.price", "5"],
  ]);
});

// (a key that looks through the whole column for each row takes most of a minute here)
test("sortrows of a table with many rows takes a time that grows with their number", () => {
  assert.equal(run(["n = 40000; a = (1:n)'; b = mod(a*7919, 1000)/8; T = table(a, b); tic; S = sortrows(T, {'b', 'a'}); t = toc;",
    "disp(all(diff(S.b) > 0 | (diff(S.b) == 0 & diff(S.a) > 0)) && isequal(sort(S.a), a)); disp(t < 15)"]).replace(/\s+/g, " ").trim(), "1 1");
});
