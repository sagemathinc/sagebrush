import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/data_timeseries.py: timeseries, tscollection and tsdata.event.  The expected values follow by hand from
// the rules on the functions' documentation pages; what the pages leave open must be refused.
const CLI = __dirname + "/../src/cli.js";
function check(name: string, cases: [string, string][]) {
  test("matlab timeseries: " + name, () => {
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: cases.map(([c]) => c + "\ndisp('--')").join("\n") + "\n", encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const got = r.stdout.split("--\n").map((s) => s.trim().split(/\s+/).join(" "));
    cases.forEach(([code, want], k) => assert.equal(got[k], want, code));
  });
}
const refused = (code: string) => `try, ${code}; disp('answered'), catch e, disp(contains(e.message, 'not supported in Sagebrush')), end`;
const fails = (code: string) => `try, ${code}; disp('answered'), catch e, disp('error'), end`;

check("construction, properties and copies", [
  ["a = timeseries([4 1; 2 8; 6 3], [3 1 2]); disp([a.Time a.Data])", "1 2 8 2 6 3 3 4 1"],
  ["disp([a.Length a.IsTimeFirst a.TimeInfo.Start a.TimeInfo.End a.TimeInfo.Increment]); disp(a.TimeInfo.Units); disp(a.Name)", "3 1 1 3 1 seconds unnamed"],
  ["b = a; b.Data(2, 1) = 50; disp([a.Data(2, 1) b.Data(2, 1)]); disp([isequal(a, a) isequal(a, b)])", "6 50 1 0"],
  ["p = timeseries(reshape(1:24, 2, 3, 4)); disp(p.IsTimeFirst); disp(p.Time'); disp(getdatasamples(p, 2)); disp(getdatasamplesize(p)); disp(sum(p))", "0 0 1 2 3 7 9 11 8 10 12 2 3 40 48 56 44 52 60"],
  ["disp(class(getfield(struct('d', timeseries(int8([1; 2])).Data), 'd'))); c = {a}; disp(class(c{1}))", "int8 timeseries"],
  ["r = timeseries([5 7 9]); disp(r.Time'); disp(sum(r))", "0 1 2 21"],
  ["u = timeseries([1; 2; 4], [0 1 5]); disp(u.TimeInfo.Increment)", "NaN"],
  [fails("timeseries([1 2; 3 4], 1:3)") + "\n" + fails("timeseries([1; 2], [0 NaN])") + "\n" + fails("timeseries([1; 2], [0 1], [300 0])") + "\n" + fails("timeseries({1})"), "error error error error"],
  [refused("r.Data") + "\n" + refused("a + 1") + "\n" + refused("a(1)") + "\n" + refused("[a a]") + "\n" + refused("size(a)"), "1 1 1 1 1"],
]);

check("samples", [
  ["u = timeseries([10; 20; 30; 40], 0:3); x = addsample(u, 'time', [1 2.5], 'data', [7; 8]); disp([x.Time'; x.Data'])", "0 1.0000 1.0000 2.0000 2.5000 3.0000 10.0000 20.0000 7.0000 30.0000 8.0000 40.0000"],
  ["x = addsample(u, 'Data', [1 2], 'Time', [1 9], 'OverwriteFlag', true); disp([x.Time'; x.Data'])", "0 1 2 3 9 10 1 30 40 2"],
  ["s.data = 5; s.time = -1; x = addsample(u, s); disp(x.Data')", "5 10 20 30 40"],
  ["x = delsample(u, 'Value', [1 3]); disp(x.Time'); x = delsample(u, 'Index', [1 4]); disp(x.Time')", "0 2 1 2"],
  ["x = u.getsamples(2:3); disp(x.Data'); x = getsampleusingtime(u, 1, 2.5); disp(x.Time'); x = getsampleusingtime(u, 3); disp(x.Data)", "20 30 1 2 40"],
  ["q = timeseries([8; 6; 7], 0:2, [5; 5; 9]); q.QualityInfo.Code = [5 9]; q.QualityInfo.Description = {'ok' 'late'}; d = getqualitydesc(q); disp(d{3}); x = addsample(q, 'Data', 1, 'Time', 3, 'Quality', 9); disp(x.Quality')", "late 5 5 9 9"],
  [fails("getsamples(u, 5)") + "\n" + fails("getsamples(u, 0)") + "\n" + fails("delsample(u, 'Value', 7)") + "\n" + refused("getsampleusingtime(u, 0.5)") + "\n" + refused("addsample(q, 'Data', 1, 'Time', 3)"), "error error error 1 1"],
]);

check("times", [
  ["u = timeseries([10; 20; 30; 40]); for o = {{'StartTime', 5}, {'Interval', 2}, {'EndTime', 6}, {'Interval', 2, 'EndTime', 7}, {'StartTime', 1, 'EndTime', 2.5}}, x = setuniformtime(u, o{1}{:}); fprintf('%g ', x.Time), end", "5 6 7 8 0 2 4 6 0 2 4 6 1 3 5 7 1 1.5 2 2.5"],
  ["x = resample(u, [0 0.25 2.5 3]); disp(x.Data'); x = resample(u, [0 0.25 2.5 3], 'zoh'); disp(x.Data')", "10.0000 12.5000 35.0000 40.0000 10 10 30 40"],
  ["u.DataInfo.Interpolation = tsdata.interpolation('zoh'); x = resample(u, 1.5); disp(x.Data); x = resample(u, 1.5, 'linear'); disp(x.Data)", "20 25"],
  ["w = timeseries([1; 2]); w.TimeInfo.StartDate = '02/28/2024'; w.TimeInfo.Units = 'hours'; w.TimeInfo.Format = 'yyyy-mm-dd HH:MM'; d = getabstime(w); disp(d{2})", "2024-02-28 01:00"],
  ["w = timeseries([1; 2; 3], {'01-Jan-2021', '03-Jan-2021', '02-Jan-2021'}); d = getabstime(w); disp(d{2}); disp(w.Data'); x = getsampleusingtime(w, '03-Jan-2021'); disp(x.Data)", "02-Jan-2021 00:00:00 1 3 2 2"],
  [refused("resample(u, 5)") + "\n" + refused("w.Time") + "\n" + refused("resample([1 2 3], 1, 2)") + "\n" + fails("getabstime(u)") + "\n" + refused("resample(timeseries([1; NaN]), 0.5)"), "1 1 1 error 1"],
]);

check("statistics and detrend", [
  ["q = timeseries([1 10; 2 20; 9 90; 4 40], 0:3, [0; 0; 1; 0]); disp(sum(q, 'Quality', 1)); disp(sum(q, 'Quality', 1, 'MissingData', 'interpolate')); disp(max(q)); disp(min(q)); disp(median(q))", "7 70 10 100 9 90 1 10 3 30"],
  ["disp(sum(timeseries([1 10; 2 20], 0:1, [0 1; 0 0]), 'Quality', 1))", "3 20"],
  // (weights 1, (1+3)/2, 3: divided by their mean 1/2, 1, 3/2, so the mean is (0.5*2 + 1*4 + 1.5*6)/3)
  ["w = timeseries([2; 4; 6], [0 1 4]); fprintf('%.4f', mean(w, 'Weighting', 'time'))", "4.6667"],
  ["w = timeseries([1; NaN; 3]); w.TreatNaNasMissing = false; disp([mean(w) max(w) median(w)])", "NaN NaN NaN"],
  ["m = detrend(timeseries([1 5; 3 5; 8 8]), 'constant', 1); disp(m.Data); m = detrend(timeseries([1; 3; 5]), 'linear'); disp(max(abs(m.Data)) < 1e-14)", "-3 5 -1 5 4 8 1"],
  [refused("mean(timeseries([1; NaN]))") + "\n" + refused("std(timeseries([2; 4; 6], [0 1 4]), 'Weighting', 'time')") + "\n" + fails("mean(q, 1)") + "\n" + fails("mean(timeseries())"), "1 1 error error"],
  ["disp([mean([1 2 3]) max([4 9]) sum([1 2])])", "2 9 3"],
]);

check("events", [
  ["u = addevent(timeseries([10; 20; 30; 40]), {'p', 'q', 'p'}, {1, 2, 3}); disp(numel(u.Events)); disp(u.Events(3).Time); [e, k] = findEvent(u.Events, 'p', 2); disp(k)", "3 3 3"],
  ["x = gettsafterevent(u, 'p'); disp(x.Time'); x = gettsafteratevent(u, 'q'); disp(x.Time'); x = gettsbeforeevent(u, 'p', 2); disp(x.Time'); x = gettsbeforeatevent(u, 'p'); disp(x.Time')", "2 3 2 3 0 1 2 0 1"],
  ["x = gettsatevent(u, 'q'); disp(x.Data); x = gettsbetweenevents(u, 'p', 'p', 1, 2); disp(x.Time')", "30 1 2 3"],
  ["e = tsdata.event('m', 1); e.Units = 'minutes'; x = gettsafterevent(timeseries([1; 2; 3], [30 60 90]), e); disp(x.Time); disp(getTimeStr([e e], 'seconds'))", "90 {'60.000'} {'60.000'}"],
  ["x = delevent(u, 'p', 1); x.Events", "1×2 event array with properties: EventData Name Time Units StartDate"],
  ["x = delevent(u, 'q'); disp([numel(x.Events) numel(u.Events)])", "2 3"],
  [refused("delevent(u, 'p')") + "\n" + fails("delevent(u, 'z')") + "\n" + fails("findEvent(u.Events, 'p', 3)") + "\n" + refused("gettsatevent(u, tsdata.event('h', 0.5))"), "1 error error 1"],
]);

check("collections", [
  ["c = tscollection({timeseries([1; 2], 'Name', 'a1'), timeseries([true; false], 'Name', 'b')}, 'Name', 'cc'); d = c; c.a1.Data = [5; 6]; disp([c.a1.Data' d.a1.Data'])", "5 6 1 2"],
  ["x = addsampletocollection(c, 'Time', 0.5, 'a1', 9); disp(x.a1.Data'); disp(x.b.Data'); x = addsampletocollection(c, 'Time', 3); disp(x.a1.Data')", "5 9 6 1 0 0 5 6 NaN"],
  ["g = timeseries([1; 2], 0:1, [4; 4], 'Name', 'g'); g = tscollection(g); x = addsampletocollection(g, 'Time', 2, 'g', 3); disp(x.g.Quality'); x = addsampletocollection(g, 'Time', 2, 'g', {3, 7}); disp(x.g.Quality')", "4 4 0 4 4 7"],
  ["c.TimeInfo.Units = 'days'; disp(c.a1.TimeInfo.Units); c = settimeseriesnames(c, 'a1', 'z'); disp(gettimeseriesnames(c)); disp(c.z.Name)", "days {'z'} {'b'} z"],
  ["c", "Time Series Collection Object: cc Time vector characteristics Start time 0 days End time 1 days Member Time Series Objects: z b"],
  ["k = addts(tscollection(0:2), (1:3)', 'k'); x = resample(k, [0.5 1]); disp(x.k.Data'); x = getsampleusingtime(k, 1, 2); disp(x.k.Data'); x = delsamplefromcollection(k, 'Value', 1); disp(x.k.Data')", "1.5000 2.0000 2 3 1 3"],
  [fails("addts(k, timeseries([1; 2; 3], [0 1 3], 'Name', 'm'))") + "\n" + fails("addts(k, (1:3)', 'k')") + "\n" + fails("removets(k, 'q')") + "\n" + refused("tscollection(timeseries([1; 2]))") + "\n" + refused("addsampletocollection(k, 'Time', 1, 'k', 3)"), "error error error 1 1"],
]);

test("matlab timeseries: the display has no line with the variable's name, and disp shows the same", () => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: "t = timeseries([1 2; 3 4], 'Name', 'xy')\ndisp(t)\n", encoding: "utf8", timeout: 120000 });
  const want = "  timeseries\n\n  Common Properties:\n            Name: 'xy'\n            Time: [2x1 double]\n        TimeInfo: [1x1 tsdata.timemetadata]\n            Data: [2x2 double]\n        DataInfo: [1x1 tsdata.datametadata]\n\n  More properties, Methods\n";
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.startsWith(want), true, r.stdout);
  assert.deepEqual(r.stdout.split("\n").filter(Boolean), (want + want).split("\n").filter(Boolean));
});

check("a refused change leaves the value as it was; dates to the millisecond; quality codes below 0", [
  ["t = timeseries([1 2; 3 4], 0:1, [0 1; 1 0]); try, t.Data = [9; 8]; disp('taken'), catch, end; disp(t.Data)", "1 2 3 4"],
  ["e = tsdata.event('m', 1); try, e.StartDate = 'bad-date'; disp('taken'), catch, end; disp(isempty(e.StartDate)); e.StartDate = '01-Jan-2024'; disp(e.StartDate)", "1 01-Jan-2024"],
  ["d = timeseries([10; 20]); d.TimeInfo.StartDate = '01-Jan-2024'; s = addsample(d, 'Time', {'01-Jan-2024 00:00:01'}, 'Data', 99, 'OverwriteFlag', true); disp(s.Data')", "10 99"],
  ["d.TimeInfo.Units = 'days'; s = addsample(d, 'Time', {'02-Jan-2024'}, 'Data', 99, 'OverwriteFlag', true); disp(s.Data'); s = addsample(d, 'Time', {'01-Jan-2024 12:00:00'}, 'Data', 5); disp(s.Data')", "10 99 10 5 20"],
  ["q = timeseries([10; 20], 0:1, uint8([0; 1])); s = addsample(q, 'Time', 2, 'Data', 99, 'Quality', -1); disp(s.Quality'); disp(sum(s, 'Quality', -1))", "0 1 -1 30"],
  ["e = findEvent([tsdata.event('p', 2) tsdata.event('q', 3)], 'q'); disp(class(e)); disp(e.Time)", "tsdata.event 3"],
  ["a = tscollection(0:1); b = a; b.TimeInfo.UserData = 42; disp([isequal(a.TimeInfo, b.TimeInfo) isequal(a, b) isequal(a, a)])", "0 0 1"],
  [fails("addts(a, [1; 2], 'for')"), "error"],
]);
