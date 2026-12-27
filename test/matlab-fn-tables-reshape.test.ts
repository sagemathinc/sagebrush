import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/tables_reshape.py, _table_reshape.py and _table_custom.py: functions that make a table of a table. The expected values follow
// from the rules on the functions' pages, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[], args = ["--matlab"]) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
/** each pair is an expression and its value, compared with isequaln; the ones that aren't equal */
const same = (setup: string[], pairs: [string, string][], functions: string[] = []) => {
  const out = run([...setup, ...pairs.map(([a, b], i) => `if ~isequaln(${a}, ${b}), disp('${i}'), end`), "disp('end')", ...functions]);
  assert.deepEqual(out.trim().split("\n").filter((l) => l !== "end").map((l) => pairs[+l] ?? l), []);
};
const errors = (setup: string[], cases: [string, RegExp][]) => {
  const out = run([...setup, ...cases.map(([a]) => `try, ${a}; disp('no error'), catch e, disp(strrep(e.message, newline, ' ')), end`)]).trimEnd().split("\n");
  cases.forEach(([a, r], i) => assert.match(out[i] ?? "", r, a));
};
const T = [
  "T = table([4; 2; 9; 2], [\"b\"; \"a\"; \"b\"; missing], [1.5; NaN; 3; 4], int8([1; 2; 3; 4]), {'u'; 'v'; 'w'; 'x'}, VariableNames=[\"n\", \"g\", \"x\", \"k\", \"c\"]);",
];

test("varfun: names, groups in ascending order without missing ones, formats and the error handler", () => {
  same(T, [
    ["varfun(@max, T, InputVariables=[\"n\", \"x\"])", "table(9, 4, VariableNames=[\"max_n\", \"max_x\"])"],
    ["varfun(@(v) 2 * v, T, InputVariables=@isnumeric).Properties.VariableNames", "{'Fun_n', 'Fun_x', 'Fun_k'}"],
    ["class(varfun(@(v) 2 * v, T, InputVariables=\"k\").Fun_k)", "'int8'"],
    ["varfun(@sum, T, InputVariables=[1 3], GroupingVariables=\"g\")",
      "table([\"a\"; \"b\"], [1; 2], [2; 13], [NaN; 4.5], VariableNames=[\"g\", \"GroupCount\", \"sum_n\", \"sum_x\"])"],
    ["varfun(@sum, T, InputVariables=[1 3], GroupingVariables=\"g\", OutputFormat=\"uniform\")", "[2 NaN; 13 4.5]"],
    ["varfun(@(v) v(v > 2), T, InputVariables=[1 3], OutputFormat=\"cell\")", "{[4; 9], [3; 4]}"],
    ["varfun(@(v) [min(v); max(v)], T, InputVariables=\"n\", GroupingVariables=\"g\").Fun_n", "[2; 2; 4; 9]"],
    ["varfun(@fails, T, InputVariables=\"x\", OutputFormat=\"uniform\", ErrorHandler=@handler)", "4"],
    ["varfun(@(v) v, table([1; 2], RowNames=[\"p\", \"q\"])).Properties.RowNames", "cell(0, 0)"],
  ], ["function r = fails(v), error('my:id', 'no'), end",
    "function r = handler(s, v), assert(isequal({s.index, s.name, s.cause.identifier}, {3, 'x', 'my:id'})), r = numel(v); end"]);
  errors(T, [["varfun(\"max\", T)", /function handle/], ["varfun(@sum, 3)", /must be a table/], ["varfun(@(v) v(v > 3), T, InputVariables=[1 3 4])", /same number of rows/],
    ["varfun(@(v) v, T, OutputFormat=\"uniform\")", /return a scalar/], ["varfun(@sum, T, InputVariables=1, GroupingVariables=1)", /input variable too/],
    ["varfun(@sum, T([], :), InputVariables=1, GroupingVariables=2)", /without groups is not supported/]]);
});

test("rowfun: rows, one array of a row, several outputs, cells' contents and groups", () => {
  same(T, [
    ["rowfun(@minus, T(:, [\"n\", \"x\"]))", "table([2.5; NaN; 6; -2], VariableNames=\"Var1\")"],
    ["rowfun(@bounds, T, InputVariables=[1 3], SeparateInputs=false, OutputVariableNames=[\"lo\", \"hi\"])", "table([1.5; 2; 3; 2], [4; 2; 9; 4], VariableNames=[\"lo\", \"hi\"])"],
    ["rowfun(@(c) class(c), T, InputVariables=\"c\", OutputFormat=\"cell\")", "repmat({'cell'}, 4, 1)"],
    ["rowfun(@(c) [c 'z'], T, InputVariables=\"c\", ExtractCellContents=true, OutputFormat=\"cell\")", "{'uz'; 'vz'; 'wz'; 'xz'}"],
    ["rowfun(@(n, x) sum(n .* x), T, InputVariables=[1 3], GroupingVariables=\"g\", OutputVariableNames=\"s\")",
      "table([\"a\"; \"b\"], [1; 2], [NaN; 33], VariableNames=[\"g\", \"GroupCount\", \"s\"])"],
    ["rowfun(@fails, T, InputVariables=[1 3], OutputFormat=\"uniform\", ErrorHandler=@handler)", "[12; 22; 32; 42]"],
  ], ["function r = fails(a, b), error('no'), end", "function r = handler(s, varargin), r = 10 * s.index + numel(varargin); end"]);
  errors(T, [["rowfun(@(n) n, T, InputVariables=1, GroupingVariables=2)", /give OutputVariableNames/], ["rowfun(@(n) [n; n], T, InputVariables=1)", /one row/],
    ["rowfun(@(n) n, table([1; 2], RowNames=[\"p\", \"q\"]))", /row names is not supported/], ["rowfun(@(n) n, T, InputVariables=1, NumOutputs=1.5)", /nonnegative integer/]]);
});

test("unstack: groups in the order of their first rows, new variables in ascending order, gaps", () => {
  same(["S = table([3; 3; 1; 1; 2; 3], [\"q\"; \"p\"; \"p\"; \"q\"; \"p\"; \"q\"], [1; 2; 3; 4; 5; 10], VariableNames=[\"s\", \"k\", \"v\"]);", "[U, is] = unstack(S, \"v\", \"k\");"], [
    ["U", "table([3; 1; 2], [2; 3; 5], [11; 4; NaN], VariableNames=[\"s\", \"p\", \"q\"])"], ["is", "[1; 3; 5]"],
    ["unstack(S, 3, 2, AggregationFunction=@numel).q", "[2; 1; 0]"], ["unstack(S, 3, 2, AggregationFunction=@max).q", "[10; 4; NaN]"],
    ["unstack(S, \"v\", \"k\", NewDataVariableNames=[\"a b\", \"c\"]).Properties.VariableNames", "{'s', 'a b', 'c'}"],
    ["unstack(table([1; NaN], [\"a\"; \"a\"], [5; 6]), 3, 2)", "table(1, 5, VariableNames=[\"Var1\", \"a\"])"],
    ["unstack(table([1; 2], [10; 20], [\"x\"; \"y\"]), 3, 2, VariableNamingRule=\"preserve\")", "table([1; 2], [\"x\"; missing], [missing; \"y\"], VariableNames=[\"Var1\", \"10\", \"20\"])"],
    ["unstack(table([1; 2], [10; 20], {'x'; 'y'}), 3, 2).x20", "{''; 'y'}"],
  ]);
  errors(T, [["unstack(T, [1 3], \"g\")", /several variables at once are not supported/], ["unstack(T, \"n\", \"g\")", /missing values in the indicator/],
    ["unstack(table([1; 1], [\"a\"; \"a\"], [\"p\"; \"q\"]), 3, 2)", /one value for each place/], ["unstack(table([1; 2], [1; 2], int8([1; 2])), 3, 2)", /integer variable/],
    ["unstack(table([1; 2], [\"a b\"; \"aB\"], [1; 2]), 3, 2)", /become the same variable name/], ["unstack(table([1; 2], [1; 2], int8([1; 2])), 3, 2, AggregationFunction=@max)", /no missing value/]]);
});

test("an empty text in a cell array that makes the groups is refused; in a string array it is a value", () => {
  const T = ["T = table({''; 'p'; 'p'}, [\"a\"; \"a\"; \"b\"], [1; 2; 3], [\"\"; \"p\"; \"p\"]);"];
  const no = /an empty text in the cell array 'Var1', whose values make the groups, is not supported/;
  errors(T, [["unstack(T, 3, 2, GroupingVariables=1)", no], ["unstack(T(:, 1:3), 3, 1)", no], ["varfun(@sum, T, InputVariables=3, GroupingVariables=1)", no],
    ["rowfun(@sum, T, InputVariables=3, GroupingVariables=1, OutputVariableNames=\"s\")", no]]);
  same(T, [["height(unstack(T, 3, 2, GroupingVariables=4))", "2"], ["varfun(@sum, T, InputVariables=3, GroupingVariables=4).sum_Var3", "[1; 5]"],
    ["unstack(T(2:3, 1:3), 3, 2).b", "3"]]);
});

test("rows2vars: arrays where the classes allow it, else cells; names from the rows or a variable", () => {
  same(["T = table([1; 2], [3; 4], {'u'; 'v'}, VariableNames=[\"a\", \"b\", \"c\"], RowNames=[\"r1\", \"r 2\"]);"], [
    ["rows2vars(T(:, 1:2), VariableNamingRule=\"preserve\")", "table({'a'; 'b'}, [1; 3], [2; 4], VariableNames=[\"OriginalVariableNames\", \"r1\", \"r 2\"])"],
    ["rows2vars(T(:, 1:2)).Properties.VariableNames", "{'OriginalVariableNames', 'r1', 'r2'}"],
    ["rows2vars(T, VariableNamesSource=\"c\").v", "[2; 4]"], ["rows2vars(T, DataVariables=[\"b\", \"c\"]).r1", "{3; 'u'}"],
    ["rows2vars(table([1; 2])).Properties.VariableNames", "{'OriginalVariableNames', 'Var1', 'Var2'}"],
  ]);
  errors(["T = table([1; 2], [\"p\"; \"q\"]);"], [["rows2vars(T)", /together are not supported/], ["rows2vars(T, VariableNamesSource=2, DataVariables=2)", /can't have/], ["rows2vars(1)", /must be a table/]]);
});

test("stack: the values interleaved by rows, a categorical indicator, and the row names replicated", () => {
  same(["t = table([1; 2], [3; 4], [5; 6], VariableNames=[\"p\", \"q\", \"r\"]); [u, iu] = stack(t, [\"p\", \"q\"]); g = stack(t, {[\"p\", \"q\"]});",
    "n = table([1; 2], [3; 4], RowNames=[\"r1\"; \"r2\"]);"], [
    ["u.Properties.VariableNames", "{'r', 'p_q_Indicator', 'p_q'}"], ["u.r", "[5; 5; 6; 6]"], ["u.p_q", "[1; 3; 2; 4]"], ["iu", "[1; 1; 2; 2]"],
    ["u.p_q_Indicator", "categorical([\"p\"; \"q\"; \"p\"; \"q\"])"], ["g.Properties.VariableNames", "{'r', 'Indicator', 'p_q'}"],
    ["string(g.Indicator)", "[\"1\"; \"2\"; \"1\"; \"2\"]"], ["u.Properties.RowNames", "cell(0, 0)"],
    ["stack(n, 1).Properties.RowNames", "{'r1'; 'r2'}"], ["stack(n, 1).Var1", "[1; 2]"],
    // (names that repeat are made different, as T([1 1 2 2], :) does)
    ["stack(n, [1 2]).Properties.RowNames", "n([1 1 2 2], :).Properties.RowNames"],
  ]);
});

test("vartype: variables by class, in subscripts and in options", () => {
  same(T, [
    ["T(:, vartype(\"numeric\")).Properties.VariableNames", "{'n', 'x', 'k'}"], ["T(:, vartype(\"float\")).Properties.VariableNames", "{'n', 'x'}"],
    ["T(:, vartype('int8')).k", "T.k"], ["T(:, vartype(\"cellstr\")).c", "T.c"], ["T{2, vartype(\"string\")}", "\"a\""], ["width(T(:, vartype(\"logical\")))", "0"],
    ["varfun(@max, T, InputVariables=vartype(\"float\"), OutputFormat=\"uniform\")", "[9 4]"],
  ]);
  errors(T, [["vartype(3)", /string scalar/], ["T(vartype(\"numeric\"), 1)", /row subscript/]]);
});

test("addprop, rmprop: values for the variables follow them; the display", () => {
  const P = ["P = addprop(table([1; 2], [3; 4], [5; 6], VariableNames=[\"a\", \"b\", \"c\"]), [\"Scale\", \"Src\", \"Tag\"], [\"variable\", \"table\", \"variable\"]);",
    "P.Properties.CustomProperties.Scale = [10 20 30]; P.Properties.CustomProperties.Src = \"x.csv\";"];
  same([...P, "D = P; D.b = []; N = P; N.d = [7; 8]; M = mergevars(P, [1 2]); S = P(:, [3 1]); H = [table([0; 0]) P(:, 2)];"], [
    ["P.Properties.CustomProperties.Src", "\"x.csv\""], ["P.Properties.CustomProperties.Tag", "[]"], ["D.Properties.CustomProperties.Scale", "[10 30]"],
    ["N.Properties.CustomProperties.Scale", "[10 20 30 0]"], ["S.Properties.CustomProperties.Scale", "[30 10]"], ["M.Properties.CustomProperties.Scale", "[0 30]"],
    ["H.Properties.CustomProperties.Scale", "[0 20]"], ["sortrows(P, 1, 'descend').Properties.CustomProperties.Scale", "[10 20 30]"],
    ["[P; P].Properties.CustomProperties.Scale", "[10 20 30]"], ["rmprop(P, \"Src\").Properties.CustomProperties.Scale", "[10 20 30]"], ["P", "P"],
  ]);
  assert.match(run([...P, "P.Properties"]), /\n\n {3}Custom Properties \(access using t\.Properties\.CustomProperties\.<name>\):\n {21}Src: "x\.csv"\n {19}Scale: \[10 20 30\]\n {21}Tag: \[\]\n/);
  assert.match(run([...P, "P.Properties.CustomProperties.Tag = {'u', '', 'w'}; P.Properties"]), / {21}Tag: \{'u' {2}'' {2}'w'\}\n/);
  assert.match(run([...P, "Q = rmprop(P, [\"Src\", \"Scale\", \"Tag\"]); Q.Properties"]), /CustomProperties: No custom properties are set\./);
  errors(P, [["P.Properties.CustomProperties.Scale = [1 2]", /one value for each of the 3 variables/], ["P.Properties.CustomProperties.Zip = 1", /addprop first/],
    ["addprop(P, \"Src\", \"table\")", /already/], ["addprop(P, \"Description\", \"table\")", /already/], ["addprop(P, [\"u\", \"v\"], \"table\")", /number of property types/],
    ["addprop(P, \"u\", \"row\")", /"table" or "variable"/], ["rmprop(P, \"Zip\")", /not a custom property/], ["[table([1; 2], [3; 4], [5; 6], VariableNames=[\"a\", \"b\", \"c\"]); P]", /not supported/]]);
});

test("summary: a table's display, an array's by columns and by rows, and the structure", () => {
  const S = ["ht = [1.5; NaN; 3; 3]; ok = [true; false; true; true]; id = [\"p\"; \"q\"; missing; \"r\"]; xy = [1 10; 2 20; 3 30; 4 40];", "T = table(id, ht, ok, xy); T.Properties.VariableUnits = [\"\" \"m\" \"\" \"\"];",
    "T.Properties.VariableDescriptions = [\"\" \"Height\" \"\" \"\"];"];
  // median and mean of 1.5, 3, 3: 3 and 2.5, their standard deviation sqrt(0.75); of 1:4: 2.5, 2.5, sqrt(5/3)
  assert.equal(run([...S, "summary(T)"]), [
    "", "T: 4×4 table", "", "Variables:", "", "    id: string", "    ht: double (m, Height)", "    ok: logical (3 true)", "    xy: 2-column double", "",
    "Statistics for applicable variables:", "",
    "               NumMissing       Min          Median       Max         Mean           Std    ", "",
    "    id             1                                                                        ",
    "    ht             1           1.5000             3         3        2.5000         0.8660  ",
    "    xy(:,1)        0                1        2.5000         4        2.5000         1.2910  ",
    "    xy(:,2)        0               10            25        40            25        12.9099  ", "", "",
  ].join("\n"));
  same([...S, "s = summary(T(:, [\"id\", \"ht\", \"xy\"])); A = [1 2 6; NaN 4 5]; a = summary(A); b = summary(A, 2, Statistics=[\"sum\", \"range\"]);"], [
    ["fieldnames(s.ht)'", "{'Size', 'Type', 'Description', 'Units', 'Continuity', 'NumMissing', 'Min', 'Median', 'Max', 'Mean', 'Std'}"],
    ["s.ht.Units", "'m'"], ["s.xy.Size", "[4 2]"], ["s.xy.Max", "[4 40]"], ["s.id.NumMissing", "1"], ["a.NumMissing", "[1 0 0]"], ["a.Mean", "[1 3 5.5]"], ["b.Sum", "[9; 9]"], ["b.Range", "[5; 1]"],
    ["summary(int8([1; 2; 6])).Mean", "3"], ["class(summary(int8([1; 2; 6])).Max)", "'int8'"], ["summary([4 8], Statistics=\"mean\").Mean", "6"], ["summary([\"a\" \"b\" \"a\"], Statistics=[\"default\" \"numunique\"]).NumUnique", "2"],
    ["fieldnames(summary(3, Statistics=\"none\"))'", "{'Size', 'Type'}"],
  ]);
  const N = "A = [0.5; 2];";
  assert.equal(run([N, "summary(A)"]), ["", "A: 2×1 double", "", "    NumMissing           0  ", "    Min             0.5000  ", "    Median          1.2500  ", "    Max                  2  ", "    Mean            1.2500  ", "    Std             1.0607  ", "", ""].join("\n"));
  errors(S, [["s = summary(T)", /structure for the variable 'ok'/], ["summary(T, 1)", /can't be given for a table/], ["summary(1i)", /complex/], ["summary(T, Detail=\"high\")", /not supported/],
    ["summary(3, Statistics=@sum)", /function handle/], ["summary([])", /empty/], ["summary(3, Statistics=\"zz\")", /not a statistic/]]);
});
