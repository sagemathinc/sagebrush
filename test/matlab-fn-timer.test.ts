import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// timer objects (lib/_matlab_fn/time_timer.py).  Times are compared with room for a slow machine: a task may be late,
// never early, so only lower bounds and orders are checked, or upper bounds far away.
const CLI = __dirname + "/../src/cli.js";
/** each program in a new session, as a notebook cell; what each prints, errors and warnings too */
function cells(cases: [string, string][]) {
  const py = `import json, sys, _matlab_examples as e\nprint(json.dumps([e.run(c) for c in json.loads(sys.stdin.read())]))`;
  const r = spawnSync(process.execPath, [CLI, "-c", py], { input: JSON.stringify(cases.map((c) => c[0])), encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = JSON.parse(r.stdout);
  cases.forEach(([code, want], k) => assert.equal(got[k], want, code));
}
const T = (s: string) => `t = timer('TimerFcn', @(o, e) fprintf('%s %d\\n', e.Type, o.TasksExecuted)${s});\n`;

test("matlab timer: when callbacks run, their order and arguments", () => cells([
  // (due at once: in start; later: in a pause, and none of it before)
  [T(", 'StartFcn', @(~, e) disp(e.Type), 'StopFcn', @(~, e) disp(e.Type)") + "start(t); disp(t.Running)", "StartFcn\nTimerFcn 1\nStopFcn\noff\n"],
  [T(", 'StartDelay', 0.1") + "start(t); disp('a'); pause(0.3); disp('b')", "a\nTimerFcn 1\nb\n"],
  // (at the end of the cell; two timers in the order of their times)
  [T(", 'StartDelay', 0.4") + "u = timer('TimerFcn', @(~, ~) disp('u'), 'StartDelay', 0.1); start([t u]); disp('end')", "end\nu\nTimerFcn 1\n"],
  // (drawnow: only what is due; the first one loads the graphics, which takes a while)
  [T(", 'StartDelay', 0.4") + "drawnow; start(t); drawnow; disp('a'); s = tic; while toc(s) < 0.5, end, disp('b'); drawnow; disp('c')", "a\nb\nTimerFcn 1\nc\n"],
  // (n tasks, their mean distance, and a second start, which counts from 1)
  [T(", 'Period', 0.1, 'ExecutionMode', 'fixedRate', 'TasksToExecute', 2") + "disp([t.AveragePeriod t.InstantPeriod]); start(t); wait(t); disp(t.InstantPeriod > 0.05 && t.AveragePeriod == t.InstantPeriod); start(t); wait(t)",
    "   NaN   NaN\nTimerFcn 1\nTimerFcn 2\n   1\nTimerFcn 1\nTimerFcn 2\n"],
  ["t = timer('TimerFcn', {@(o, e, a, b) fprintf('%s %d %d %d\\n', o.Name, numel(e.Data.time), a, b), 7, 8}, 'Name', \"mine\"); start(t)", "mine 6 7 8\n"],
  // (stopped by its own callback)
  ["t = timer('TimerFcn', @(o, ~) stop(o), 'Period', 0.05, 'ExecutionMode', 'fixedDelay', 'StopFcn', @(o, ~) disp(o.TasksExecuted)); start(t); disp(t.Running)", "     1\noff\n"],
  // (an error: ErrorFcn, StopFcn, and no further task)
  ["t = timer('TimerFcn', @(~, ~) error('no %d', 4), 'Period', 0.05, 'ExecutionMode', 'fixedRate', 'ErrorFcn', @(~, e) disp(e.Type), 'StopFcn', @(~, e) disp(e.Type)); start(t); disp(t.Running)",
    "The TimerFcn of the timer 'timer-1' stopped with an error:\nno 4\nErrorFcn\nStopFcn\noff\n"],
]));

test("matlab timer: ExecutionMode and BusyMode with a callback longer than the period", () => {
  // (period 0.2, callback 0.3: a task at 0.2 is due while the first runs.  begins: the time each task began, from the
  // start: at least k * 0.3, and with fixedSpacing k * 0.5)
  const run = (mode: string, busy: string) => `s = tic; t = timer('Period', 0.2, 'ExecutionMode', '${mode}', 'BusyMode', '${busy}', 'TasksToExecute', 3, 'TimerFcn', {@slow, s}, 'ErrorFcn', @(~, e) disp(e.Type), 'StopFcn', @(~, e) disp(e.Type));
start(t); wait(t); b = t.UserData; disp(numel(b)); disp(all(diff(b) >= ${mode === "fixedSpacing" ? 0.49 : 0.29}))
function slow(o, ~, s)
o.UserData(end + 1) = toc(s); r = tic; while toc(r) < 0.3, end
end`;
  cells([
    [run("fixedRate", "drop"), "StopFcn\n     3\n   1\n"],
    [run("fixedRate", "queue"), "StopFcn\n     3\n   1\n"],
    [run("fixedRate", "error"), "ErrorFcn\nStopFcn\n     1\n   1\n"],
    [run("fixedDelay", "error"), "StopFcn\n     3\n   1\n"],
    [run("fixedSpacing", "error"), "StopFcn\n     3\n   1\n"],
    // (after a statement of 0.5 s the queue has all of the tasks missed, drop's one)
    ...["queue", "drop"].map((b): [string, string] => [`n = 0; t = timer('Period', 0.1, 'ExecutionMode', 'fixedRate', 'BusyMode', '${b}', 'TasksToExecute', 20, 'TimerFcn', @(~, ~) 0); start(t); s = tic; while toc(s) < 0.75, end, pause(0.01); disp(t.TasksExecuted >= 7); stop(t)`,
      b === "queue" ? "   1\n" : "   0\n"]),
  ]);
});

test("matlab timer: properties, handles, arrays and display", () => cells([
  ["t = timer('Period', int8(3), 'startdelay', 2); u = t; u.Tag = 'q'; disp(t.Tag); disp([t.Period t.StartDelay]); disp(class(t.Period)); disp(class(t)); u.UserData.k = 5; disp(t.UserData.k); disp(t == u)", "q\n     3     2\ndouble\ntimer\n     5\n   1\n"],
  ["t = timer; t(2) = timer; t(3) = timer; disp(size(t)); disp(size([t(1); t(2)])); t(2) = []; disp(t(2).Name); delete(t(1)); disp(isvalid(t)); try, t(1).Name, catch e, disp(e.message), end", "     1     3\n     2     1\ntimer-3\n   0   1\nInvalid or deleted object.\n"],
  ["t = timer; try, t(4) = timer; catch e, disp('gap'), end", "gap\n"],
  ["t = timer('Tag', 'k', 'Period', 4); A = get(t); t.Tag = 'z'; set(t, 'Period', 9); set(t, A); disp(t.Tag); disp(get(t, 'Period'))", "k\n     4\n"],
  ["t = timer('Name', 'one', 'Period', 0.25, 'TimerFcn', @(~, ~) 0)", "\n   Timer Object: one\n\n   Timer Settings\n      ExecutionMode: singleShot\n             Period: 0.25\n           BusyMode: drop\n            Running: off\n\n   Callbacks\n           TimerFcn: 1x1 function_handle array\n           ErrorFcn: ''\n           StartFcn: ''\n            StopFcn: ''\n\n"],
  ["format compact, t = [timer timer('ExecutionMode', 'fixedRate', 'Period', 12)]", "Timer Object Array\n   Index:  ExecutionMode:  Period:  TimerFcn:               Name:\n   1       singleShot      1        ''                      timer-1\n   2       fixedRate       12       ''                      timer-2\n"],
  ["c = {timer}", "\nc =\n\n  1×1 cell array\n\n    {1×1 timer}\n\n"],
  ...([["'Period', 0", "Period"], ["'Period', NaN", "Period"], ["'Period', [1 2]", "Period"], ["'Period', 2i", "Period"], ["'StartDelay', -1", "StartDelay"], ["'TasksToExecute', 0", "TasksToExecute"],
    ["'TasksToExecute', 1.5", "TasksToExecute"], ["'BusyMode', 'wait'", "BusyMode"], ["'Running', 'on'", "Running"], ["'Nope', 1", "Nope"], ["'TimerFcn', 3", "TimerFcn"]] as const)
    .map(([a, w]): [string, string] => [`try, timer(${a}); disp('none'), catch e, disp(contains(e.message, '${w}')), end; disp(isempty(timerfindall))`, "   1\n   1\n"]),
]));

test("matlab timer: timerfind and timerfindall", () => cells([
  ["a = timer('Tag', 'x', 'UserData', 1); b = timer('Tag', 'x', 'UserData', 2); c = timer('Tag', 'y', 'ObjectVisibility', 'off');\n" +
    "disp(timerfind == [a b]); disp(numel(timerfindall)); disp(timerfind('Tag', 'x', 'UserData', 2) == b); disp(timerfindall([b c], 'Tag', \"y\") == c); disp(isempty(timerfind([b c], 'Tag', 'y')));\n" +
    "disp(timerfind(struct('Tag', 'x', 'UserData', 1)) == a); disp(numel(timerfind('TimerFcn', []))); clear a, disp(numel(timerfind)); delete(timerfind); disp(numel(timerfindall)); delete(timerfindall); delete(timerfind); timerfindall",
    "   1   1\n     3\n   1\n   1\n   1\n   1\n     2\n     2\n     1\n\nans =\n\n     []\n\n"],
]));

test("matlab timer: start, startat, stop, wait and delete at their edges", () => cells([
  ["start([]); stop([]); wait([]); t = timer; stop(t); wait(t); try, start(t), catch e, disp(contains(e.message, 'TimerFcn')), end, t.TimerFcn = 'x = 1'; try, start(t), catch e, disp(contains(e.message, 'not supported')), end, try, stop(3), catch e, disp(e.identifier), end", "   1\n   1\nMATLAB:UndefinedFunction\n"],
  [T(", 'StartDelay', 50") + "start(t); try, start(t), catch e, disp(e.message), end, try, t.StartDelay = 1; catch e, disp(e.message), end, t.Period = 3; delete(t); disp(isvalid(t))",
    "start: the timer 'timer-1' is already running.\ntimer: 'StartDelay' can't be set while the timer is running.\nWarning: The timer 'timer-1' was running: it is stopped, then deleted.\n   0\n"],
  // (each form of a time, here a day ahead; the wrong ones)
  [T("") + "for d = {now + 1, datetime + days(1), datevec(now + 1), datestr(now + 1)}, startat(t, d{1}); disp(t.Running); stop(t), end\n[y, m, d] = datevec(now + 1.5); startat(t, y, m, d); stop(t)\n" +
    "for d = {now - 1, datetime + days(26), NaN, '10:30:00', [now now] + 1}, try, startat(t, d{1}); disp('none'), catch e, disp(e.message), end, end",
    "on\non\non\non\nstartat: the firing time is in the past.\nstartat: the firing time must be within 25 days from now.\nstartat: the firing time is in the past.\nstartat: text without a full date (day, month and year) is not supported in Sagebrush.\nstartat: give one firing time, or one for each timer.\n"],
  ["t = timer('TimerFcn', @(o, ~) wait(o)); start(t)", "The TimerFcn of the timer 'timer-1' stopped with an error:\nwait: a callback of the timer 'timer-1' can't wait for that timer to stop.\n"],
]));

test("matlab timer: a program's end waits for the last tasks, and says which timers have none; not after an error", () => {
  const run = (code: string) => spawnSync(process.execPath, [CLI, "--matlab"], { input: code, encoding: "utf8", timeout: 120000 });
  const a = run(T(", 'StartDelay', 0.2") + "u = timer('TimerFcn', @(~, ~) 0, 'ExecutionMode', 'fixedRate'); start([t u]); disp('end')\n");
  assert.equal(a.stdout, "end\nTimerFcn 1\n");
  assert.match(a.stderr, /'timer-2' is still running and has no last task/);
  const b = run(T(", 'StartDelay', 0.2") + "start(t); error('stop here')\n");
  assert.equal(b.stdout, "");
  assert.equal(b.stderr.split("\n")[0], "stop here");
});

test("matlab timer: a pause that is switched off lets no callback run", () => cells([
  [T(", 'StartDelay', 0.1") + "start(t); pause('off'); s = tic; while toc(s) < 0.2, end, pause(0.3); pause; disp('a'); pause('on'); pause(0.01); disp('b')", "a\nTimerFcn 1\nb\n"],
]));
