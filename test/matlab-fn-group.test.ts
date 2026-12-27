import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/data_group.py: groupcounts, groupsummary, grouptransform, groupfilter and pivot. The expected values follow
// from the rules on the functions' pages, worked out by hand.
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
const T = ["T = table([\"x\"; \"y\"; \"x\"; \"y\"], [1; 2; 3; 4], [5; 6; 7; 9], categorical([\"m\"; \"n\"; \"n\"; \"m\"]), VariableNames=[\"g\" \"a\" \"b\" \"c\"]);"];
const DAYS = ["d = datetime([2019 12 31 23 30 0; 2020 1 1 0 0 0; 2020 5 6 7 8 9]);"];

test("groupcounts: vectors, missing and empty groups, percentages", () => {
  same(["[b, bg, bp] = groupcounts([7; 2; 7; NaN; NaN]);", "[c, cg, cp] = groupcounts({[\"b\"; \"a\"; \"b\"; \"b\"], [true; true; true; false]}, IncludeEmptyGroups=true);",
    "[e, eg] = groupcounts(categorical([\"q\"; \"q\"], [\"z\" \"q\"]), IncludeEmptyGroups=true);", "[k, kg] = groupcounts({'pq'; 'a'; 'pq'});",
    "[s, sg] = groupcounts([\"u\"; missing; \"\"]);"], [
    ["b", "[1; 2; 2]"], ["bg", "[2; 7; NaN]"], ["bp", "[20; 40; 40]"],
    ["c", "[0; 1; 1; 2]"], ["cg{1}", "[\"a\"; \"a\"; \"b\"; \"b\"]"], ["cg{2}", "[false; true; false; true]"], ["cp", "[0; 25; 25; 50]"],
    ["e", "[0; 2]"], ["string(eg)", "[\"z\"; \"q\"]"], ["k", "[1; 2]"], ["kg", "{'a'; 'pq'}"], ["s", "[1; 1; 1]"], ["ismissing(sg)", "[false; false; true]"],
    ["groupcounts([7; 2; NaN], IncludeMissingGroups=false)", "[1; 1]"], ["groupcounts([1 5; 1 6; 1 5])", "[2; 1]"], ["size(groupcounts(zeros(0, 1)))", "[0 1]"],
  ]);
});

test("groupcounts: bins by edges and by time", () => {
  same([...DAYS, "[b, bg] = groupcounts([1; 5; 9; 10; 77], [0 5 10]);", "[r, rg] = groupcounts([0; 5; 9], [0 5 10], IncludedEdge=\"right\");",
    "[m, mg] = groupcounts(d, 'month');", "[q, qg] = groupcounts(d, 'quarter');", "[n, ng] = groupcounts(d, 'monthname', IncludeEmptyGroups=true);",
    "[y, yg] = groupcounts(d, \"day\");", "[h, hg] = groupcounts(hours([0.5; 1.5; 1.7; 3.2]), 'hour', IncludeEmptyGroups=true);"], [
    ["b", "[1; 3; 1]"], ["string(bg(1:2))", "[\"[0, 5)\"; \"[5, 10]\"]"], ["isundefined(bg)", "[false; false; true]"], ["isordinal(bg)", "true"],
    ["r", "[2; 1]"], ["string(rg)", "[\"[0, 5]\"; \"(5, 10]\"]"], ["string(mg)", "[\"Dec-2019\"; \"Jan-2020\"; \"May-2020\"]"],
    ["string(qg)", "[\"Q4 2019\"; \"Q1 2020\"; \"Q2 2020\"]"], ["n'", "[1 0 0 0 1 0 0 0 0 0 0 1]"], ["string(ng(5))", "\"May\""],
    ["string(yg(1))", "\"31-Dec-2019\""], ["h", "[1; 2; 0; 1]"], ["string(hg)", "[\"[0 hr, 1 hr)\"; \"[1 hr, 2 hr)\"; \"[2 hr, 3 hr)\"; \"[3 hr, 4 hr]\"]"],
    // (31 December 2019 was a Tuesday, and 1 January 2020 is in the same week)
    ["groupcounts(d, 'week')", "[2; 1]"], ["groupcounts(d, 'dayofweek')", "[1; 2]"],
  ]);
});

test("groupsummary: the methods leave out missing values, a function gets them", () => {
  same(["x = [4; -2; 7; NaN; 0.5; 0.25; NaN; 3; 3]; g = [1; 1; 1; 1; 2; 2; 3; 4; 4];", "s = @(m) groupsummary(x, g, m);",
    "[b, bg, bc] = groupsummary([1; 2; 3], [9; 8; 9], {@max, 'sum'});", ...DAYS], [
    ["s('sum')", "[9; 0.75; 0; 6]"], ["s('mean')", "[3; 0.375; NaN; 3]"], ["s('median')", "[4; 0.375; NaN; 3]"], ["s('mode')", "[-2; 0.25; NaN; 3]"],
    ["s('var')", "[21; 0.03125; NaN; 0]"], ["s('std')", "[sqrt(21); sqrt(0.03125); NaN; 0]"], ["s('min')", "[-2; 0.25; NaN; 3]"],
    ["s('max')", "[7; 0.5; NaN; 3]"], ["s('range')", "[9; 0.25; NaN; 0]"], ["s('nummissing')", "[1; 0; 1; 0]"], ["s('numunique')", "[3; 2; 0; 1]"],
    ["s('nnz')", "[3; 2; 0; 2]"], ["s(@(v) sum(v))", "[NaN; 0.75; NaN; 6]"],
    ["b", "[2 2; 3 4]"], ["bg", "[8; 9]"], ["bc", "[1; 2]"],
    ["groupsummary([1 2; 3 4; 5 6], [1; 1; 2], 'mean')", "[2 3; 5 6]"], ["groupsummary({[1 2; 3 4], [1 0; 2 2]}, [1; 1], @(p, q) p' * q)", "[7 8]"],
    ["groupsummary([-Inf; Inf; 1], [1; 1; 2], 'range')", "[Inf; 0]"], ["groupsummary([Inf; Inf], [1; 1], 'range')", "NaN"],
    ["class(groupsummary(single([1; 2]), [1; 1], 'mean'))", "'single'"], ["groupsummary(int8([100; 100]), [1; 1], 'sum')", "200"],
    ["groupsummary([true; true; false], [1; 1; 1], 'sum')", "2"], ["groupsummary([1 + 2i; 3], [1; 1], 'sum')", "4 + 2i"],
    ["groupsummary([\"a\"; missing; \"a\"], [1; 1; 1], 'numunique')", "1"], ["groupsummary(d, [1; 1; 2], 'max')", "d(2:3)"],
    ["groupsummary(d, [1; 1; 2], 'range')", "minutes([30; 0])"], ["groupsummary([1; 2; 3; 4], [0; 4; 5; 9], [0 4 9], 'sum', IncludedEdge='right')", "[3; 7]"],
  ]);
});

test("groupsummary and groupcounts of a table", () => {
  assert.equal(run(["format compact", ...T, "groupsummary(T, \"g\", \"mean\", [\"b\" \"a\"])", "groupcounts(T, \"b\", [5 7 9])"]), [
    "ans =", "  2×4 table",
    "     g     GroupCount    mean_b    mean_a",
    "    ___    __________    ______    ______",
    "    \"x\"        2            6        2   ",
    "    \"y\"        2          7.5        3   ",
    "ans =", "  2×3 table",
    "    disc_b    GroupCount    Percent",
    "    ______    __________    _______",
    "    [5, 7)        2           50   ",
    "    [7, 9]        2           50   ", "",
  ].join("\n"));
  same([...T, "names = @(t) t.Properties.VariableNames;", "G = groupsummary(T, \"g\", @(p, q) p' * q, {[\"a\" \"b\"], [\"b\" \"a\"]});",
    "C = groupsummary(T, [\"c\" \"g\"], \"max\", \"a\", IncludeEmptyGroups=true);"], [
    ["names(G)", "{'g', 'GroupCount', 'fun1_a_b', 'fun1_b_a'}"], ["G.fun1_a_b", "[26; 48]"], ["C.max_a", "[1; 4; 3; 2]"], ["C.g", "[\"x\"; \"y\"; \"x\"; \"y\"]"],
    ["names(groupsummary(T, \"g\"))", "{'g', 'GroupCount'}"], ["names(groupsummary(T, \"g\", {@max, \"min\"}, \"a\"))", "{'g', 'GroupCount', 'fun1_a', 'min_a'}"],
    ["names(groupsummary(T, \"g\", {\"min\", @max}, \"a\", VariableNamingRule=\"methodname\"))", "{'g', 'GroupCount', 'min_a', 'max_a'}"],
    ["names(groupsummary(T, \"g\", \"min\", @isnumeric, VariableNamingRule=\"noprefix\"))", "{'g', 'GroupCount', 'a', 'b'}"],
  ]);
});

test("grouptransform", () => {
  same([...T, ...DAYS, "[b, bg] = grouptransform([3; 1; 4; 8], [2; 1; 2; 1], 'norm');", "G = grouptransform(T, \"g\", \"meancenter\", \"a\", ReplaceValues=false);",
    "D = table(d, [1; 2; 3], VariableNames=[\"when\" \"v\"]);", "E = grouptransform(D, \"when\", \"year\", @(x) x - x(1));"], [
    ["b", "[0.6; 1/norm([1 8]); 0.8; 8/norm([1 8])]"], ["bg", "[2; 1; 2; 1]"],
    ["grouptransform([1; 3; 5], [1; 1; 1], 'zscore')", "[-1; 0; 1]"], ["grouptransform([1; 3; 9], [1; 1; 1], 'rescale')", "[0; 0.25; 1]"],
    ["grouptransform([1; NaN; 5; 7], [1; 1; 1; 2], 'meanfill')", "[1; 3; 5; 7]"], ["grouptransform([1; 0; NaN; NaN; 10], [1; 2; 1; 1; 1], 'linearfill')", "[1; 0; 4; 7; 10]"],
    ["grouptransform([1 2; 3 4; 5 6], [1; 1; 2], @mean)", "[2 3; 2 3; 5 6]"], ["grouptransform([1; NaN; 4], [1; 1; 1], 'meancenter')", "[-1.5; NaN; 1.5]"],
    ["G.meancenter_a", "[-1; -1; 1; 1]"], ["G.a", "T.a"], ["E.v", "[0; 0; 1]"], ["string(E.year_when)", "[\"2019\"; \"2020\"; \"2020\"]"],
  ]);
});

test("groupfilter", () => {
  same([...T, ...DAYS, "[b, bg] = groupfilter([1; 2; 3; 9], [1; 1; 2; 2], @(x) sum(x) > 3);", "D = table(d, [1; 2; 3], VariableNames=[\"when\" \"v\"]);",
    "G = groupfilter(D, \"when\", \"year\", @(x) x == min(x));", "F = groupfilter(T, \"g\", @(x) x > min(x), [\"a\" \"b\"]);"], [
    ["b", "[3; 9]"], ["bg", "[2; 2]"], ["G.v", "[1; 2]"], ["string(G.year_when)", "[\"2019\"; \"2020\"]"], ["F", "T(3:4, :)"],
    ["groupfilter([1 9; 2 8; 3 7], [1; 1; 1], @(x) x > min(x))", "[2 8]"], ["size(groupfilter([1; 2], [1; 1], @(x) false))", "[0 1]"],
  ]);
});

test("pivot", () => {
  same([...T, "names = @(t) t.Properties.VariableNames;", "P = pivot(T, Columns=\"c\", Rows=\"g\", DataVariable=\"a\");",
    "Q = pivot(T, Columns=\"c\", Rows=\"g\", DataVariable=\"a\", Method=\"max\", IncludeTotals=true, RowLabelPlacement=\"rownames\");",
    "N = pivot(T, Columns=[\"c\" \"g\"], Rows=\"b\");", "F = pivot(T, Columns=[\"c\" \"g\"], OutputFormat=\"flat\", IncludeTotals=true);",
    "B = pivot(T, Columns=\"a\", ColumnsBinMethod=[0 2 5], Rows=\"g\", DataVariable=\"b\", Method=\"mean\");",
    "R = pivot(T, Columns=\"c\", Rows=\"g\", DataVariable=\"b\", Method=\"none\");",
    "M = pivot(table([1; NaN], [2; 2], VariableNames=[\"p\" \"q\"]), Columns=\"p\", Rows=\"q\");"], [
    ["names(P)", "{'g', 'm', 'n'}"], ["P.m", "[1; 4]"], ["P.n", "[3; 2]"],
    ["Q{:, :}", "[1 3 3; 4 2 4; 4 3 4]"], ["names(Q)", "{'m', 'n', 'Overall_max'}"], ["Q.Properties.RowNames", "{'x'; 'y'; 'Overall_max'}"],
    ["N.m.y", "[0; 0; 0; 1]"], ["names(N.n)", "{'x', 'y'}"], ["names(F)", "{'m_x', 'm_y', 'n_x', 'n_y', 'Overall_count'}"], ["F{1, :}", "[1 1 1 1 4]"],
    ["names(B)", "{'g', '[0, 2)', '[2, 5]'}"], ["B{:, 2:3}", "[5 7; NaN 7.5]"], ["R{:, 2:3}", "[5 7; 9 6]"], ["names(M)", "{'q', '1', '<missing_p>'}"],
  ]);
});

test("grouped calculations: what the pages leave open is refused", () => {
  errors([...T, ...DAYS, "v = [1; 2; 3];"], [
    ["groupcounts([1 2 3])", /must be a column/], ["groupcounts(v, 2)", /number of bins/], ["groupcounts(v, [3 1])", /must increase/], ["groupcounts(v, 'month')", /datetime or duration/],
    ["groupcounts({'a'; ''})", /empty text/], ["groupcounts(v, IncludedEdge='left')", /needs bins/], ["groupcounts(v, IncludeEmptyGroups=2)", /true or false/],
    ["[b, g] = groupcounts(d, 'week')", /names of 'week' bins/], ["groupcounts(hours(v), 'hour')", /whole number/], ["[a, b, c, e] = groupcounts(v)", /Too many output/],
    ["[a, b, c] = groupcounts([v; NaN], IncludeMissingGroups=false)", /percentages/], ["groupsummary(v, v)", /method is needed/], ["groupsummary(v, v, 'all')", /'all'/],
    ["groupsummary(v, v, 'nope')", /one of sum/], ["groupsummary(v, [1; 2], 'sum')", /same number of rows/], ["groupsummary([v v], v, {'sum', 'max'})", /several methods/],
    ["groupsummary(v, v, @(x) [x; x])", /one row/], ["groupsummary([\"a\"; \"b\"; \"c\"], v, 'mean')", /class string/],
    ["groupsummary(T, \"g\", [\"min\" \"max\"], [\"a\" \"b\"])", /several methods/], ["groupsummary(T, \"g\", {\"min\", @max}, \"a\")", /which number/],
    ["groupsummary(T, \"zz\")", /Unrecognized table variable name 'zz'/], ["grouptransform(v, [1; 1; NaN], 'zscore')", /missing value/],
    ["grouptransform([NaN; 1; 2], [1; 1; 1], 'linearfill')", /begins or ends/], ["grouptransform(v, v, 'sum')", /one of zscore/],
    ["groupfilter(v, v, @(x) x)", /logical scalar/], ["groupfilter(v, v, 'max')", /function handle/], ["pivot(v, Rows=1)", /must be a table/],
    ["pivot(T, Rows=\"g\")", /without Columns/], ["pivot(T, Columns=\"g\", Method=\"sum\")", /needs a DataVariable/], ["pivot(T, Columns=\"g\", DataVariable=\"a\", Method=\"percentage\")", /percentage/],
  ]);
});
