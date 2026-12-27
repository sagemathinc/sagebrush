import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/tables_timetable.py and tables_retime.py, with their code in _timetable*.py. The expected values follow from the rules on
// the functions' pages, as web search extracts give them, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
/** each line is an expression whose value the program compares with isequaln; the ones that aren't equal */
const same = (setup: string[], pairs: [string, string][]) => {
  const out = run([...setup, ...pairs.map(([a, b], i) => `try, if ~isequaln(${a}, ${b}), disp('${i}'), end, catch e, disp('${i}'), end`), "disp('end')"]);
  assert.deepEqual(out.trim().split("\n").filter((l) => l !== "end").map((l) => pairs[+l] ?? l), []);
};
const errors = (setup: string[], cases: [string, RegExp][]) => {
  const out = run([...setup, ...cases.map(([a]) => `try, ${a}; disp('no error'), catch e, disp(strrep(e.message, newline, ' ')), end`)]).trimEnd().split("\n");
  cases.forEach(([a, r], i) => assert.match(out[i] ?? "", r, a));
};
const RAIN = [
  "at = hours([1; 2; 4]); mm = [3; 0; 5]; site = [\"N\"; \"S\"; \"N\"];",
  "R = timetable(at, mm, site); D = timetable(datetime(2024, 2, [27 28 29])', [1; 2; 4], VariableNames=\"v\");",
];

test("timetable: the display has the row times to the left under their name", () => {
  assert.equal(run([...RAIN, "R", "R([], :)", "D(datetime(2024, 2, 28), :)"]), [
    "", "R =", "", "  3×2 timetable", "",
    "     at     mm    site", "    ____    __    ____", "",
    "    1 hr    3     \"N\" ", "    2 hr    0     \"S\" ", "    4 hr    5     \"N\" ", "", "",
    "ans =", "", "  0×2 empty timetable", "", "    at    mm    site", "    __    __    ____", "", "",
    "ans =", "", "  timetable", "", "       Time        v", "    ___________    _", "", "    28-Feb-2024    2", "", "",
  ].join("\n"));
});

test("timetable: subscripts by time, position, text, range, tolerance and label; names; properties", () => {
  same([...RAIN, "N = timetable([5; 6; 7], RowTimes=[10; 3; 1]);"], [
    ["R{hours([4 1]), \"mm\"}", "[5; 3]"], ["R{2:3, 1}", "[0; 5]"], ["R{at > hours(1), 1}", "[0; 5]"], ["size(R(hours(3), :))", "[0 2]"],
    ["R{timerange(hours(1), hours(4)), 1}", "[3; 0]"], ["R{timerange(hours(1), hours(4), 'openleft'), 1}", "[0; 5]"],
    ["R{timerange(hours(1), hours(4), 'open'), 1}", "0"], ["R{timerange(hours(2), inf), 1}", "[0; 5]"],
    ["R{withtol(hours([4 1]), minutes(5)), 1}", "[5; 3]"], ["D{\"2024-02-29\", 1}", "4"], ["D{timerange('2024-02-27', '2024-02-28', 'days'), 1}", "[1; 2]"],
    ["D{timerange('2024', 'years'), 1}", "[1; 2; 4]"], ["N{labels(3), 1}", "6"], ["N{3, 1}", "7"], ["N.Time", "[10; 3; 1]"],
    ["R.at", "at"], ["R.Properties.RowTimes", "at"], ["R.Properties.DimensionNames", "{'at', 'Variables'}"], ["R.Properties.VariableNames", "{'mm', 'site'}"],
    ["R.Properties.StartTime", "hours(1)"], ["R.Properties.SampleRate", "NaN"], ["D.Properties.TimeStep", "caldays(1)"],
    ["timetable([1; 2], SampleRate=4).Properties.TimeStep", "seconds(0.25)"], ["class(R)", "'timetable'"], ["istimetable(R)", "true"], ["istable(R)", "false"],
    ["timetable([1; 2; 3], SampleRate=8, StartTime=2).Time", "[2; 2.125; 2.25]"],
    ["timetable([1; 2; 3], TimeStep=calmonths(1), StartTime=datetime(2023, 12, 31)).Time", "datetime([2023 12 31; 2024 1 31; 2024 2 29])"],
    ["timetable(Size=[2 2], VariableTypes=[\"double\" \"logical\"], RowTimes=hours([1 2])).Var2", "[false; false]"],
  ]);
  errors(RAIN, [["R(datetime(2024, 1, 1), :)", /doesn't select/], ["R(9, :)", /exceeds/], ["timetable([1; 2])", /row times/], ["timetable(at, [1; 2])", /must equal/],
    ["timetable([1; 2], SampleRate=-1)", /positive/], ["timetable(mm, SampleRate=1, TimeStep=hours(1))", /only one/], ["timerange(hours(1), datetime(2024, 1, 1))", /both/],
    ["timerange(hours(1), hours(2), 'days')", /not durations/], ["withtol(hours(1), hours(-1))", /negative/], ["R(withtol(hours(3), hours(1)), :)", /exactly the tolerance/]]);
});

test("timetable: assignment, deletion, concatenation and calculations keep the rows and their times together", () => {
  same([...RAIN,
    "A = R; A(hours(3), :) = {7, \"E\"}; A{hours(1), 1} = 9; B = R; B(2, :) = []; C = R; C.at(1) = hours(0); C.x = mm * 2; E = R; E.site = [];",
    "F = R; F(hours([2 8]), :) = {1, \"k\"; 2, \"m\"};"], [
    ["A.at", "hours([1; 2; 4; 3])"], ["A.mm", "[9; 0; 5; 7]"], ["B.at", "hours([1; 4])"], ["B.mm", "[3; 5]"], ["C.at", "hours([0; 2; 4])"], ["C.x", "[6; 0; 10]"],
    ["width(E)", "1"], ["F.at", "hours([1; 2; 4; 8])"], ["F.mm", "[3; 1; 5; 2]"], ["R.mm", "mm"],
    ["[R; R].at", "[at; at]"], ["[E, R(:, 2)]", "R"], ["(E + 1).mm", "mm + 1"], ["(E .^ 2).mm", "mm .^ 2"], ["(E + E).at", "at"], ["abs(-E).mm", "mm"], ["isequal(R, A)", "false"],
  ]);
  errors(RAIN, [["R(6, :) = {1, \"a\"}", /by its number/], ["R.y = [1; 2]", /rows|height/], ["[R(1:2, 1), R(2:3, 2)]", /synchronize/], ["R(:, 1) + R([2 1 3], 1)", /synchronize/],
    ["[R; table(mm, site)]", /not supported/]]);
});

test("table2timetable, timetable2table, eventtable", () => {
  same([...RAIN, "T = table(mm, at);"], [
    ["table2timetable(T).at", "at"], ["table2timetable(T).Properties.VariableNames", "{'mm'}"], ["table2timetable(T(:, 1), SampleRate=2).Time", "seconds([0; 0.5; 1])"],
    ["table2timetable(T, RowTimesVariable=\"mm\").mm", "mm"], ["timetable2table(R)", "table(at, mm, site)"], ["timetable2table(R, ConvertRowTimes=false)", "table(mm, site)"],
    ["eventtable(at).EventLabels", "[\"Event 1\"; \"Event 2\"; \"Event 3\"]"], ["eventtable(at, EventLabels=\"x\", EventLengths=hours(1)).EventLengths", "hours([1; 1; 1])"],
  ]);
  errors(RAIN, [["table2timetable(table(mm))", /no datetime or duration/], ["timetable2table(mm)", /must be a timetable/], ["eventtable(at, EventEnds=at)", /only EventLabels/]]);
});

test("containsrange, overlapsrange, withinrange: the ends of the ranges", () => {
  // (the row times go from 1 h to 4 h)
  same([...RAIN, "[tf, k] = containsrange(R, timerange(hours(2), hours(4)));"], [
    ["tf", "true"], ["k", "[false; true; false]"], ["containsrange(R, timerange(hours(2), hours(5)))", "false"], ["containsrange(R, hours(3))", "true"],
    ["containsrange(R, R(2:3, :))", "true"], ["containsrange(R(2:3, :), R)", "false"],
    ["overlapsrange(R, timerange(hours(2.5), hours(3)))", "true"], ["overlapsrange(R, timerange(hours(0), hours(1)))", "false"],
    ["overlapsrange(R, timerange(hours(0), hours(1), 'closed'))", "true"], ["overlapsrange(R, timerange(hours(4), hours(9), 'openleft'))", "false"],
    ["withinrange(R, timerange(hours(1), hours(4)))", "false"], ["withinrange(R, timerange(hours(1), hours(4), 'closed'))", "true"],
    ["withinrange(R(1, :), hours(1))", "true"], ["withinrange(R, hours(1))", "false"], ["withinrange(R, timerange(-inf, inf))", "true"],
  ]);
});

test("retime: steps, bins and methods", () => {
  same([...RAIN, "Q = R(:, 1); M = timetable(datetime(2024, [1 1 3], [5 20 1])', [1; 2; 4], VariableNames=\"v\"); H = timetable(minutes([60; 90; 120]), [1; 3; 8], VariableNames=\"v\");",
    "U = timetable(hours([1; 1; 2]), [1; 2; NaN], VariableNames=\"v\");"], [
    ["retime(R, 'hourly').mm", "[3; 0; NaN; 5]"], ["retime(R, 'hourly').site", "[\"N\"; \"S\"; missing; \"N\"]"], ["retime(Q, 'hourly', 'linear').mm", "[3; 0; 2.5; 5]"],
    ["retime(Q, 'hourly', 'previous').mm", "[3; 0; 0; 5]"], ["retime(Q, 'hourly', 'next').mm", "[3; 0; 5; 5]"], ["retime(Q, hours([0 9]), 'previous').mm", "[NaN; 5]"],
    ["retime(Q, hours([0 9]), 'previous', EndValues=-2).mm", "[-2; -2]"], ["retime(Q, hours([0 2]), 'fillwithconstant').mm", "[0; 0]"], ["retime(Q, hours([0 2]), 'fillwithconstant', Constant=6).mm", "[6; 0]"],
    ["retime(Q, hours([2.75 1.25] * [0 1; 1 0]), 'nearest').mm", "[3; 0]"],
    // (a bin has its left edge: 120 min is alone in the last; with the right edges, 60 min is alone in the first)
    ["retime(H, 'hourly', 'sum').v", "[4; 8]"], ["retime(H, 'hourly', 'sum', IncludedEdge='right').v", "[1; 11]"], ["retime(H, 'hourly', 'sum').Time", "hours([1; 2])"],
    ["retime(M, 'monthly', 'mean').v", "[1.5; NaN; 4]"], ["retime(M, 'monthly', 'count').v", "[2; 0; 1]"], ["retime(M, 'monthly', 'sum').v", "[3; 0; 4]"], ["retime(M, 'monthly', 'prod').v", "[2; 1; 4]"],
    ["retime(M, 'monthly', 'max').v", "[2; NaN; 4]"], ["retime(M, 'monthly', 'mean').Time", "datetime(2024, 1:3, 1)'"], ["retime(M, 'yearly', 'median').v", "2"],
    ["retime(M, 'quarterly', @(x) x(end)).v", "4"], ["retime(M, 'weekly', 'count').Time(1)", "datetime(2023, 12, 31)"],
    ["retime(U, hours([1 2]), 'firstvalue').v", "[1; NaN]"], ["retime(U, hours([1 2])).v", "[1; NaN]"], ["retime(U, hours([1 2]), 'previous').v", "[2; NaN]"], ["retime(U, hours([1 2]), 'mean').v", "[1.5; NaN]"],
    ["retime(Q, 'regular', 'linear', TimeStep=minutes(30)).at(2)", "minutes(90)"], ["height(retime(Q, 'regular', 'count', SampleRate=1/1800))", "7"],
    ["class(retime(timetable(at, single(mm)), 'hourly', 'sum').Var1)", "'single'"], ["retime(timetable(at, [mm 2 * mm]), 'hourly', 'linear').Var1(3, :)", "[2.5 5]"],
  ]);
  errors([...RAIN, "Q = R(:, 1);", "I = timetable(at, int8(mm));"], [["retime(Q, hours([0 3]), 'mean')", /in no bin/], ["retime(Q, hours([3 0]))", /ascending/], ["retime(R, 'hourly', 'linear')", /not supported/],
    ["retime(Q, 'hourly', 'cubic')", /method must be/], ["retime(Q, 'monthly')", /not supported/], ["retime(I, 'hourly')", /no missing value/], ["retime([Q; Q], 'hourly', 'linear')", /all different/],
    ["retime(Q, 'regular')", /needs a TimeStep/], ["retime(D, 'regular', 'mean', TimeStep=hours(7))", /divide a day/], ["retime(Q, 'hourly', 'nearest')", /as near/]]);
});

test("synchronize: the bases, and names in common", () => {
  same(["A = timetable(hours([1; 2; 5]), [1; 2; 5], VariableNames=\"v\"); B = timetable(hours([2; 3; 9]), [20; 30; 90], VariableNames=\"v\"); S = synchronize(A, B);"], [
    ["S.Properties.VariableNames", "{'v_A', 'v_B'}"], ["S.Time", "hours([1; 2; 3; 5; 9])"], ["S.v_A", "[1; 2; NaN; 5; NaN]"], ["S.v_B", "[NaN; 20; 30; NaN; 90]"],
    ["synchronize(A, B, 'intersection').Time", "hours(2)"], ["synchronize(A, B, 'commonrange').Time", "hours([2; 3; 5])"], ["synchronize(A, B, 'first', 'linear').v_B", "[10; 20; 50]"],
    ["synchronize(A, B, 'last', 'previous').v_A", "[2; 2; 5]"], ["height(synchronize(A, B, 'hourly'))", "9"], ["synchronize(A, B, hours([1 9]), 'max').v_A", "[5; NaN]"],
  ]);
  errors(["A = timetable(hours([1; 2]), [1; 2]); D = timetable(datetime(2024, 1, 1), 1);"], [["synchronize(A, A(1, :))", /must be given as variables|Duplicate/], ["synchronize(A)", /two or more/], ["synchronize(A, D)", /same type/],
    ["synchronize(A, hours(1:2)', 'sum')", /two or more/]]);
});

test("isregular and lag", () => {
  same([...RAIN, "m = datetime(2023, [1 4 7 10], 15); L = timetable([1; 2; 3; 4], TimeStep=minutes(30)); C = timetable(m', [1; 2; 3; 4]); [tf, dt] = isregular(m, 'quarters'); [no, step] = isregular(at);"], [
    ["tf", "true"], ["dt", "calmonths(3)"], ["no", "false"], ["isnan(seconds(step))", "true"], ["isregular(m)", "false"], ["isregular(m, 'years')", "false"], ["isregular(D)", "true"], ["isregular(D, 'weeks')", "false"],
    ["isregular(datetime(2023, [1 2 3], [31 28 31]), 'endofmonth')", "true"], ["isregular(datetime(2023, [3 6 9], [31 30 30]), 'endofquarter')", "true"], ["isregular(seconds([3 2 1]))", "true"], ["isregular(seconds([1 1 1]))", "false"],
    ["lag(L).Var1", "[NaN; 1; 2; 3]"], ["lag(L, -1).Var1", "[2; 3; 4; NaN]"], ["lag(L, hours(1)).Var1", "[NaN; NaN; 1; 2]"], ["lag(L, 0)", "L"], ["lag(L, 9).Var1", "nan(4, 1)"], ["lag(C, calmonths(6)).Var1", "[NaN; NaN; 1; 2]"],
    ["lag(L).Time", "L.Time"],
  ]);
  errors([...RAIN, "L = timetable([1; 2], TimeStep=minutes(30));"], [["lag(R)", /must be regular/], ["lag(L, 0.5)", /whole number/], ["lag(L, minutes(45))", /multiple/], ["isregular(at, 'days')", /datetimes/],
    ["isregular(at, 'fortnights')", /unit must be/], ["isregular(at(1))", /fewer than two/], ["isregular(5)", /must be a timetable/]]);
});

test("timetable: its own versions of functions for tables", () => {
  same([...RAIN, "G = timetable(hours([3; NaN; 1; 2]), [1; 2; NaN; 7], VariableNames=\"v\"); [~, order] = sortrows(R, 'mm'); Q = R(:, 1); K = table([\"S\"; \"N\"], [10; 20], VariableNames=[\"site\" \"code\"]);"], [
    ["sortrows(G).v", "[NaN; 7; 1; 2]"], ["sortrows(R, 'mm').at", "hours([2; 1; 4])"], ["order", "[2; 1; 3]"], ["sortrows(R, -1).mm", "[5; 3; 0]"], ["sortrows(R, 'at', 'descend').at", "hours([4; 2; 1])"],
    ["rmmissing(G).Time", "hours([3; 2])"], ["rmmissing(G, DataVariables={}).v", "[1; NaN; 7]"], ["unique([R; R(2, :)])", "R"],
    // (1 h, 2 h, 4 h: the value at 2 h is a third of the way from 3 to 6)
    ["fillmissing(timetable(at, [3; NaN; 6]), 'linear').Var1", "[3; 4; 6]"], ["normalize(Q, 'center', table(1, VariableNames=\"mm\"), 'scale', table(2, VariableNames=\"mm\")).mm", "[1; -0.5; 2]"],
    ["join(R, K).code", "[20; 10; 20]"], ["join(Q, R(:, 2))", "R"], ["head(R, 1).at", "hours(1)"], ["ismissing(G)", "[false; false; true; false]"],
  ]);
  errors(RAIN, [["sum(R(:, 1))", /not supported/], ["movmean(R(:, 1), 3)", /not supported/], ["join(R(:, 1), R(1, 2))", /must be in the right/], ["table2array(R)", /must be a table/]]);
});

test("retime of a variable that is a cell array of character vectors", () => {
  const out = run(["t = timetable(datetime(2024, 1, 1, [0; 2], 0, 0), {'a'; 'b'}); u = retime(t, 'hourly'); disp(isequal(u.Var1([1 3]), {'a'; 'b'})), disp(height(u))"]);
  assert.match(out, /^\s*1\s+3\s*$/);
});

test("retime, synchronize: a row time that is a multiple of the step but for its rounding is that new row time", () => {
  // (3 * .1 is 0.30000000000000004, the row time .3: each method, by its rule, has the rows at 1, 3 and 7 steps)
  const by: [string, string][] = [["fillwithmissing", "[5; NaN; 6; NaN; NaN; NaN; 7]"], ["fillwithconstant", "[5; 0; 6; 0; 0; 0; 7]"], ["previous", "[5; 5; 6; 6; 6; 6; 7]"],
    ["next", "[5; 6; 6; 7; 7; 7; 7]"], ["sum", "[5; 0; 6; 0; 0; 0; 7]"], ["count", "[1; 0; 1; 0; 0; 0; 1]"], ["prod", "[5; 1; 6; 1; 1; 1; 7]"],
    ...["mean", "median", "mode", "min", "max", "firstvalue", "lastvalue"].map((m): [string, string] => [m, "[5; NaN; 6; NaN; NaN; NaN; 7]"])];
  same(["T = timetable([5; 6; 7], RowTimes=[.1; .3; .7]); U = timetable([1; 2; 3], RowTimes=[.1; .3; .7], VariableNames=\"u\"); S = timetable([5; 6; 7], RowTimes=single([.1; .3; .7]));",
    "D = timetable([5; 6; 7], SampleRate=3, StartTime=datetime(2024, 1, 1)); W = timetable([5; 6], RowTimes=[.3; .4]);"], [
    ["retime(W, 'regular', 'sum', TimeStep=.1).Var1", "[5; 6]"], ["retime(W, 'regular', 'sum', SampleRate=10).Var1", "[5; 6]"],
    ...by.map(([m, want]): [string, string] => [`retime(T, 'regular', '${m}', TimeStep=.1).Var1`, want]),
    ["retime(T, 'regular', 'sum', TimeStep=.1, IncludedEdge='right').Var1", "[5; 0; 6; 0; 0; 0; 7]"], ["retime(T, 'regular', 'previous', TimeStep=.1, EndValues=-1).Var1", "[5; 5; 6; 6; 6; 6; 7]"],
    ["abs(retime(T, 'regular', 'linear', TimeStep=.1).Var1 - [5; 5.5; 6; 6.25; 6.5; 6.75; 7]) < 1e-12", "true(7, 1)"],
    ["retime(T, 'regular', TimeStep=.1).Time([1 3 7])", "[.1; .3; .7]"], ["synchronize(T, U, 'regular', 'sum', TimeStep=.1).u", "[1; 0; 2; 0; 0; 0; 3]"],
    ["retime(S, 'regular', 'sum', TimeStep=.1).Var1", "[5; 0; 6; 0; 0; 0; 7]"], ["class(retime(S, 'regular', 'sum', TimeStep=.1).Time)", "'single'"],
    ["retime(D, 'regular', 'sum', SampleRate=3).Var1", "[5; 6; 7]"], ["retime(D, 'regular', SampleRate=3).Var1", "[5; 6; 7]"],
    // (and one that is not a multiple stays in its bin)
    ["retime(timetable([5; 6], RowTimes=[.1; .2999]), 'regular', 'sum', TimeStep=.1).Var1", "[5; 6]"],
  ]);
});

test("retime, synchronize: fillwithconstant fills the data's own missing values too", () => {
  same(["T = timetable(hours([1; 3]), [NaN; 4], single([2; NaN]), int8([1; 2]), [NaN 1; 2 NaN], [\"a\"; \"b\"]); A = timetable(hours([1; 3]), [NaN; 4], VariableNames=\"a\");",
    "B = timetable(hours([2; 3]), [NaN; NaN], VariableNames=\"b\"); R = retime(T(:, 1:4), 'hourly', 'fillwithconstant', Constant=-1);"], [
    ["R.Var1", "[-1; -1; 4]"], ["R.Var2", "single([2; -1; -1])"], ["class(R.Var2)", "'single'"], ["R.Var3", "int8([1; -1; 2])"], ["R.Var4", "[-1 1; -1 -1; 2 -1]"],
    ["retime(T(:, 1), 'hourly', 'fillwithconstant').Var1", "[0; 0; 4]"], ["retime(T, hours([1; 3]), 'fillwithconstant', Constant=-1).Var5", "[\"a\"; \"b\"]"],
    ["retime(T(:, 1), 'hourly', 'fillwithmissing').Var1", "[NaN; NaN; 4]"], ["T.Var1", "[NaN; 4]"],
    ["synchronize(A, B, 'union', 'fillwithconstant', Constant=7){:, :}", "[7 7; 7 7; 4 7]"], ["synchronize(A, B, 'intersection', 'fillwithconstant', Constant=7){:, :}", "[4 7]"],
    ["synchronize(A, B, 'first', 'fillwithconstant', Constant=7){:, :}", "[7 7; 4 7]"], ["synchronize(A, B, 'hourly', 'fillwithconstant', Constant=7){:, :}", "[7 7; 7 7; 4 7]"],
  ]);
  errors(["T = timetable(hours([1; 3]), [\"a\"; missing]);"], [["retime(T, hours([1; 3]), 'fillwithconstant', Constant=-1)", /type string is not supported/]]);
});

test("retime, synchronize: new row times twice, and unsorted rows for the nearest ones, are refused", () => {
  errors(["T = timetable(hours([1; 2]), [3; 4], VariableNames=\"a\"); B = timetable(hours([1; 1; 2]), [1; 2; 3], VariableNames=\"b\"); U = timetable(hours([2; 1; 3]), [1; 2; 3]);"], [
    ["retime(T, hours([1; 1]))", /all different/], ["retime(T, hours([1; 1]), 'previous')", /all different/], ["retime(T, hours([1; 1; 2]), 'sum')", /all different/], ["retime(T, hours([1; NaN]))", /finite/],
    ["synchronize(T, B, hours([1; 1]))", /all different/], ["synchronize(T, B, 'last')", /all different/], ["synchronize(B, T, 'first', 'previous')", /all different/],
    ["retime(U, 'hourly', 'previous')", /sorted/], ["retime(U, 'hourly', 'next')", /sorted/], ["retime(U, 'hourly', 'nearest')", /sorted/]]);
  same(["B = timetable(hours([1; 1; 2]), [1; 2; 3], VariableNames=\"b\"); U = timetable(hours([2; 1; 3]), [1; 2; 3]);"], [
    ["retime(B, hours([1; 2])).b", "[1; 3]"], ["retime(U, 'hourly').Var1", "[2; 1; 3]"], ["retime(U, 'hourly', 'sum').Var1", "[2; 1; 3]"]]);
});

test("timetable: TimeStep and SampleRate are those of the row times as they are now, however they were changed", () => {
  const T = "timetable([1; 2; 3], TimeStep=seconds(1))", none = (v: string): [string, string][] => [[`isnan(seconds(${v}.Properties.TimeStep))`, "true"], [`${v}.Properties.SampleRate`, "NaN"]];
  same([`A = ${T}; A.Time(2) = seconds(.5); B = A; B.Properties.StartTime = seconds(5); C = ${T}; C.Properties.RowTimes(2) = seconds(.5); D = ${T}; D.Time(1:3) = seconds([0 2 4]); [~, dt] = isregular(D);`,
    `E = ${T}; E.Time = E.Time * 3; F = ${T}; F(2, :) = []; G = ${T}; G(seconds(7), :) = {4}; H = ${T}; H.Time(3) = seconds(NaN); I = ${T}; I = [I; I]; J = ${T}; J.Time.Format = 'hh:mm:ss'; K = ${T}; L = K; L.Time(2) = seconds(9);`,
    "M = timetable([1; 2; 3], TimeStep=calmonths(1), StartTime=datetime(2024, 1, 1)); N = M; N.Time(3) = datetime(2024, 5, 1); M.Properties.StartTime = datetime(2024, 2, 1); O = timetable(zeros(0, 1), SampleRate=3);",
    "P = timetable(datetime(2015, 12, [18 20 21])', [1; 2; 3]); P.Properties.StartTime = datetime(2018, 4, 9); Q = timetable([1; 2; 3], RowTimes=[1; 2; 4]); Q.Properties.StartTime = single(5); X = timetable([1; 2; 3], SampleRate=3);",
    "V = " + T + "; try, V.Time(5) = seconds(9); catch, end"], [
    ...none("A"), ["isregular(A)", "false"], ["B.Time", "seconds([5; 5.5; 7])"], ...none("C"), ["D.Properties.TimeStep", "seconds(2)"], ["D.Properties.SampleRate", "0.5"], ["dt", "seconds(2)"], ["E.Properties.TimeStep", "seconds(3)"],
    ["F.Properties.TimeStep", "seconds(2)"], ...none("G"), ...none("H"), ...none("I"), ["J.Properties.TimeStep", "seconds(1)"], ["K.Properties.TimeStep", "seconds(1)"], ["K.Time", "seconds([0; 1; 2])"],
    ["M.Time", "datetime(2024, [2; 3; 4], 1)"], ["M.Properties.TimeStep", "calmonths(1)"], ...none("N"), ...none("O"), ["P.Time", "datetime(2018, 4, [9; 11; 12])"], ["Q.Time", "single([5; 6; 8])"], ["class(Q.Time)", "'single'"],
    ["abs(X.Properties.SampleRate - 3) < 1e-12", "true"], ["V.Time", "seconds([0; 1; 2])"], ["V.Properties.TimeStep", "seconds(1)"],
  ]);
  // (the calendar's and the elapsed time's ways of moving these differ)
  errors(["T = timetable(datetime(2024, [1 2 3], 1)', [1; 2; 3]); U = timetable(hours([1; 2; 4]), [1; 2; 3]); W = U; W.Time(1) = NaN;"], [
    ["T.Properties.StartTime = datetime(2024, 2, 1)", /Set RowTimes/], ["U.Properties.StartTime = datetime(2024, 2, 1)", /another type/], ["U.Properties.StartTime = hours(NaN)", /not missing/], ["W.Properties.StartTime = hours(1)", /missing/]]);
});

test("single row times: properties set on them are made in double, and none is lost where the other times are double", () => {
  const T = "timetable((1:4)', RowTimes=single((0:3)'))";
  same([`R = ${T}; R.Properties.SampleRate = 10; S = ${T}; S.Properties.TimeStep = .1; A = ${T}; A.Properties.StartTime = .1; B = ${T}; B.Time(4) = 5; B.Properties.StartTime = .1;`,
    "C = timetable((1:4)', RowTimes=(0:3)'); C.Properties.SampleRate = single(10); D = timetable((1:4)', RowTimes=single((0:3)'/10)); D.Properties.StartTime = single(1);",
    "E = timetable((1:4)', SampleRate=10, StartTime=single(0)); E.Properties.StartTime = 0;",
    "F = timetable([1; 2], RowTimes=single([0; 1]), VariableNames=\"a\"); G = timetable([3; 4], RowTimes=[.1; .2], VariableNames=\"b\"); H = synchronize(F, G, [0; .1; .2; 1]);"], [
    ["isregular(R)", "true"], ["R.Properties.SampleRate", "10"], ["class(R.Time)", "'double'"], ["R.Time", "(0:3)'/10"], ["retime(R, (0:3)'/10).Var1", "[1; 2; 3; 4]"],
    ["isregular(S)", "true"], ["S.Properties.TimeStep", ".1"], ["retime(S, (0:3)'*.1).Var1", "[1; 2; 3; 4]"],
    ["A.Time", "(0:3)' + .1"], ["isregular(A)", "true"], ["retime(A, (0:3)' + .1).Var1", "[1; 2; 3; 4]"], ["B.Time", "[0; 1; 2; 5] + .1"],
    ["class(C.Time)", "'single'"], ["C.Time", "single((0:3)'/10)"], ["isregular(C)", "true"], ["class(D.Time)", "'single'"], ["isregular(D)", "true"],
    ["E.Time", "(0:3)'*.1"], ["isregular(E)", "true"], ["retime(E, (0:3)'*.1).Var1", "[1; 2; 3; 4]"],
    [`retime(${T}, [1; 2.5; 3]).Var1`, "[2; NaN; 4]"], ["H.b", "[NaN; 3; 4; NaN]"], ["H.a", "[1; NaN; NaN; 2]"],
  ]);
  errors(["A = timetable([1; 2], RowTimes=single([0; 1]), VariableNames=\"a\"); B = timetable([3; 4], RowTimes=[.1; .2], VariableNames=\"b\"); S = timetable((1:4)', RowTimes=single((0:3)'/10)); D = timetable((1:4)', RowTimes=(0:3)'/10, VariableNames=\"d\");"], [
    ["synchronize(A, B)", /which class/], ["synchronize(B, A)", /which class/], ["synchronize(A, B, 'last')", /which class/], ["synchronize(B, A, 'first')", /which class/], ["synchronize(A, B, 'regular', 'mean', 'TimeStep', .5)", /which class/],
    ["retime(S, (0:3)'/10)", /same only when rounded/], ["retime(D, single((0:3)'/10), 'previous')", /same only when rounded/], ["synchronize(S, D, (0:3)'/10)", /same only when rounded/],
    ["S.Properties.StartTime = 0", /Set RowTimes/]]);
});

test("fillwithconstant with a complex constant keeps its imaginary part", () => {
  same(["T = timetable([1; NaN], RowTimes=[1; 2]);"], [["retime(T, [1; 2; 3], 'fillwithconstant', Constant=2+3i).Var1", "[1; 2+3i; 2+3i]"], ["retime(T, [1; 2], 'fillwithconstant', Constant=2+3i).Var1", "[1; 2+3i]"]]);
});

test("fillmissing of a timetable: gaps are as long as their row times say, which must increase", () => {
  const make = (t: string, f: string) => `${t} = timetable([1; NaN; 4], RowTimes=${f}([0; 1; 20]));`;
  const methods = ["previous", "next", "nearest", "linear", "spline", "pchip", "makima"];
  same([make("N", ""), make("H", "hours"), make("D", "datetime(2024, 1, 1) + hours"), "S = timetable(hours([1; 2]), [\"a\"; missing]);"], [
    ...[...methods, "constant', 9, '"].flatMap((m): [string, string][] => {
      const call = (t: string, gap: string) => m.startsWith("c") ? `fillmissing(${t}, 'constant', 9, MaxGap=${gap}).Var1` : `fillmissing(${t}, '${m}', MaxGap=${gap}).Var1`;
      return [[call("N", "2"), "[1; NaN; 4]"], [call("H", "hours(19.9)"), "[1; NaN; 4]"], [call("D", "hours(2)"), "[1; NaN; 4]"], [`nnz(isnan(${call("N", "20")}))`, "0"], [`nnz(isnan(${call("H", "hours(20)")}))`, "0"]];
    }),
    ["fillmissing(H, 'previous').Var1", "[1; 1; 4]"], ["fillmissing(S, 'constant', \"z\").Var1", "[\"a\"; \"z\"]"],
  ]);
  const bad = ["hours([2; 1; 3])", "hours([1; 1; 3])", "hours([1; NaN; 3])"];
  errors([make("H", "hours"), make("N", "")], [
    ...[...methods, "constant', 9, 'EndValues', 'extrap"].flatMap((m) => bad.map((t): [string, RegExp] => [`fillmissing(timetable(${t}, [1; NaN; 4]), '${m}')`, /row times of the timetable must increase/])),
    ["fillmissing(H, 'previous', MaxGap=2)", /must be a duration/], ["fillmissing(N, 'previous', MaxGap=hours(2))", /numeric/]]);
});

test("eventtable: the lengths' type goes with the event times'", () => {
  same(["E = eventtable(hours([1; 2]), EventLengths=hours(1)); try, E.EventLengths = calmonths([1; 2]); catch, end", "F = eventtable(datetime(2024, 1, [1; 2]), EventLengths=calmonths(1)); try, F.Time = hours([1; 2]); catch, end"], [
    ["E.EventLengths", "hours([1; 1])"], ["F.EventLengths", "calmonths([1; 1])"], ["F.Time", "datetime(2024, 1, [1; 2])"], ["eventtable(datetime(2024, 1, 1), EventLengths=hours(2)).EventLengths", "hours(2)"]]);
  errors(["E = eventtable(hours([1; 2]), EventLengths=hours(1)); F = eventtable(datetime(2024, 1, [1; 2]), EventLengths=calmonths(1));"], [
    ["eventtable(hours([1; 2]), EventLengths=calmonths(1))", /must be durations/], ["eventtable(hours([1; 2]), EventLengths=5)", /must be durations/],
    ["E.EventLengths = calmonths([1; 2])", /must be durations/], ["F.Time = hours([1; 2])", /must be durations/]]);
});
