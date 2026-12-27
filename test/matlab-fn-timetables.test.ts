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
