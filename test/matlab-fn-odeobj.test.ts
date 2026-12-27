import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// ode, solve, solutionFcn, odeEvent, odeMassMatrix, odeJacobian, odeSensitivity and consistentInitialConditions
// (lib/_matlab_fn/numeric_odeobj.py): the solutions against closed forms, the rules against the public pages.
const cli = join(__dirname, "..", "src", "cli.js");
const run = (src: string) => {
  const dir = mkdtempSync(join(tmpdir(), "sb-odeobj-"));
  writeFileSync(join(dir, "main.m"), src);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const TIGHT = "RelativeTolerance=1e-8, AbsoluteTolerance=1e-10";

test("ode object: properties, defaults, value semantics, display and the solver in use", () => {
  assert.equal(run(`format compact
F = ode(ODEFcn=@(t, y) -7*y, InitialValue=[1 2 5])
G = F; G.InitialTime = 4; fprintf('%g %g\\n', F.InitialTime, G.InitialTime);
fprintf('%d %d %s\\n', isequal(F, G), isequal(F, F), class(F));
G.Jacobian = @(t, y) -7*eye(3); disp(class(G.Jacobian)); disp(G.SelectedSolver == "ode15s");
G.Jacobian = []; disp(string(G.SelectedSolver));
G.MassMatrix = diag([1 1 0]); disp(string(G.SelectedSolver)); disp(string(G.MassMatrix.Singular));
G.MassMatrix = []; G.Solver = "ode23"; G.SolverOptions.MaxStep = 0.5; disp(G.SolverOptions.MaxStep);
G.Solver = "ode15i"; disp(string(G.EquationType));
`), `F = ${""}
  ode with properties:
   Problem definition
               ODEFcn: @(t,y)-7*y
          InitialTime: 0
         InitialValue: [1 2 5]
         EquationType: standard
   Solver properties
    AbsoluteTolerance: 1.0000e-06
    RelativeTolerance: 1.0000e-03
               Solver: auto
       SelectedSolver: ode45
  Show all properties
0 4
0 1 ode
odeJacobian
   1
ode45
ode15s
maybe
    0.5000
fullyimplicit
`);
});

test("solve and solutionFcn: both sides of InitialTime, given times, Refine, single, complex, the slope, Extension", () => {
  assert.equal(run(`w = 3;
F = ode(ODEFcn=@(t, y) [y(2); -w^2*y(1)], InitialValue=[1; 0], ${TIGHT});
ok = @(S) max(abs(S.Solution(1, :) - cos(w*S.Time))) < 1e-6;
S = solve(F, -1, 2); fprintf('%d %d %d %g %g\\n', ok(S), issorted(S.Time), sum(S.Time == 0), S.Time([1 end]));
S = solve(F, 1, 2); fprintf('%d %g %g\\n', ok(S), S.Time([1 end]));
S = solve(F, 2, 0); fprintf('%d %g %g\\n', ok(S), S.Time([1 end]));
S = F.solve([-1 0 0.25 3]); fprintf('%d %s\\n', ok(S), mat2str(S.Time));
S = solve(F, 0); disp(S.Solution');
a = numel(solve(F, 0, 1, Refine=1).Time); b = numel(solve(F, 0, 1, Refine=5).Time); c = numel(solve(F, 0, 1).Time); disp([b - 1, c - 1] / (a - 1));
fh = solutionFcn(F, 0, 1); [y, d] = fh([0.5 1.5]); fprintf('%d %d %s\\n', abs(d(1) - y(2, 1)) < 1e-4, isnan(y(1, 2)), mat2str(size(y)));
[fh, S] = solutionFcn(F, 0, 1, OutputVariables=1, Extension="on"); disp(abs(fh([-1 0.5 3]) - cos(w*[-1 0.5 3])) < 1e-5); disp(size(S.Solution, 1)); disp(S.Time(end));
F = ode(ODEFcn=@(t, y) -y, InitialValue=single(1)); S = solve(F, 0, 1); disp(class(S.Solution));
F = ode(ODEFcn=@(t, y) 2i*y, InitialValue=1, ${TIGHT}); S = solve(F, 0, 1); disp(abs(S.Solution(end) - exp(2i)) < 1e-6);
F.Jacobian = 2i; S = solve(F, 0, 1); disp(abs(S.Solution(end) - exp(2i)) < 1e-5);
F = ode(ODEFcn=@(t, y) double(t >= 0.7), InitialValue=0, Waypoints=0.7); S = solve(F, 0, 1); fprintf('%d %d\\n', any(S.Time == 0.7), abs(S.Solution(end) - 0.3) < 1e-4);
`), `1 1 1 -1 2
1 1 2
1 2 0
1 [-1 0 0.25 3]
     1     0
     5     4
1 1 [2 2]
   1   1   1
     2
     1
single
   1
   1
1 1
`);
});

test("odeEvent: stop, proceed, vectors, callbacks with a new solution or parameters", () => {
  assert.equal(run(`E = odeEvent(EventFcn=@(t, y) y - 0.25, Response="stop");
F = ode(ODEFcn=@(t, y) -y, InitialValue=1, EventDefinition=E, ${TIGHT});
S = solve(F, 0, 9); fprintf('%.6f %.6f %d %s\\n', S.EventTime, S.Time(end), S.EventIndex, string(S.StopReason));
F.EventDefinition.Response = "proceed"; S = solve(F, 0, 9); fprintf('%g %.6f %s\\n', S.Time(end), S.EventSolution, string(S.StopReason));
F.EventDefinition.Direction = "ascending"; S = solve(F, 0, 9); disp(size(S.EventSolution));
F = ode(ODEFcn=@(t, y) 1, InitialValue=0, EventDefinition=odeEvent(EventFcn=@(t, y) [y - 1; y - 3; y - 3], Response=["proceed" "stop" "stop"]));
S = solve(F, 0, 5); fprintf('%.6f ', S.EventTime); disp(S.EventIndex);
F.EventDefinition = odeEvent(EventFcn=@(t, y) y - 1e-7, Response="stop"); S = solve(F, 0, 5); fprintf('%.3g\\n', S.Time(end));
F = ode(ODEFcn=@(t, y) [y(2); -8], InitialValue=[0 16], EventDefinition=odeEvent(EventFcn=@(t, y) y(1), Direction="descending", Response="callback", CallbackFcn=@back));
S = solve(F, 0, 6.5); fprintf('%.6f ', S.EventTime); fprintf('%s\\n', string(S.StopReason)); disp(abs(S.Solution(1, end) - (4*0.5 - 4*0.25)) < 1e-6);
try, S.EventSolution, catch e, disp(e.message(1:13)), end
F.EventDefinition.CallbackFcn = @(t) t > 1; S = solve(F, 0, 6.5); fprintf('%.6f %s\\n', S.EventTime, string(S.StopReason));
F = ode(ODEFcn=@(t, y, p) p, InitialValue=0, Parameters=2, EventDefinition=odeEvent(EventFcn=@(t, y, p) t - 1, Response="callback", CallbackFcn=@turn));
S = solve(F, 0, 3); fprintf('%.6f %d\\n', S.Solution(end), F.Parameters);
function [stop, y] = back(t, y)
  stop = false; y = [0; -y(2)/2];
end
function [stop, y, p] = turn(t, y, k, p)
  stop = false; p = -3*p*k;
end
`), `1.386294 1.386294 1 event
9 0.250000 complete
     1     0
1.000000 3.000000 3.000000      1     2     3
1e-07
4.000000 6.000000 complete
   1
EventSolution
4.000000 event
-10.000000 2
`);
});

test("odeSensitivity and mass matrices, against closed forms", () => {
  assert.equal(run(`t = [0 1 2];
F = ode(ODEFcn=@(t, y, p) p(1)*y + p(2), InitialValue=3, Parameters=[-0.4 0], Sensitivity=odeSensitivity, ${TIGHT});
want = [3*t.*exp(-0.4*t); (1 - exp(-0.4*t))/0.4];
disp(string(F.SelectedSolver)); S = solve(F, t); disp(size(S.Sensitivity)); disp(max(abs(squeeze(S.Sensitivity) - want), [], 'all') < 1e-6);
F.Solver = "cvodesstiff"; S = solve(F, t); disp(max(abs(squeeze(S.Sensitivity) - want), [], 'all') < 1e-4);
F.Sensitivity = odeSensitivity(ParameterIndices=2, InitialValue=1, Jacobian=@(t, y, p) 1); S = solve(F, t); disp(max(abs(squeeze(S.Sensitivity)' - want(2, :) - exp(-0.4*t))) < 1e-4);
F = ode(ODEFcn=@(t, y) -y, InitialValue=1, ${TIGHT}, MassMatrix=odeMassMatrix(MassMatrix=@(t) 1 + t, StateDependence="none"));
for s = ["ode45" "ode15s"], F.Solver = s; S = solve(F, [0 1]); disp(abs(S.Solution(end) - 1/2) < 1e-5); end
F = ode(ODEFcn=@(t, y) [y(2); 2 - y(1) - y(2)], InitialValue=[0 2], MassMatrix=sparse([1 0; 0 0]), ${TIGHT});
S = solve(F, [0 1]); disp(abs(S.Solution(1, end) - 2*(1 - exp(-1))) < 1e-5);
`), "cvodesnonstiff\n     1     2     3\n   1\n   1\n   1\n   1\n   1\n   1\n");
});

test("consistentInitialConditions: free slopes first, fixed components, and an error where there is nothing", () => {
  assert.equal(run(`F = ode(ODEFcn=@(t, y, yp) yp^3 + yp - 30, InitialValue=7, Solver="ode15i");
[G, r] = consistentInitialConditions(F); fprintf('%.6f %g %d\\n', G.InitialSlope, G.InitialValue, r < 1e-6);
F = ode(ODEFcn=@(t, y, yp) [3*yp(1) - y(2); y(1) - 2*y(2)], InitialValue=[4 0], Solver="ode15i");
G = consistentInitialConditions(F, FixedValueVariables=[1 0]); fprintf('%.6f ', G.InitialValue, G.InitialSlope); disp(' ');
F = ode(ODEFcn=@(t, y, yp) yp^2 + 1, InitialValue=1, InitialSlope=1, Solver="ode15i");
try, consistentInitialConditions(F), catch e, disp(e.message(1:58)), end
`), "3.000000 7 1\n4.000000 2.000000 0.666667 0.000000  \nconsistentInitialConditions: no consistent values were fou\n");
});

test("odeEvent: crossings right after a callback, back at the start, and events that come without end", () => {
  assert.equal(run(`E = odeEvent(EventFcn=@(t, y) y - 1, Response="callback", CallbackFcn=@reset);
for s = ["ode45" "ode23" "ode15s" "ode23s"]
  S = solve(ode(ODEFcn=@(t, y) 1, InitialValue=0, EventDefinition=E, Solver=s), 0, 1.0035); fprintf('%.9g ', S.EventTime, S.Solution(end));
end
S = solve(ode(ODEFcn=@(t, y) 1e12, InitialValue=0, EventDefinition=E), 0, 1.0035e-12); fprintf('\\n'); fprintf('%.9g ', S.EventTime, S.Solution(end));
S = solve(ode(ODEFcn=@(t, y) -1, InitialValue=0, EventDefinition=E), 0, -1.0035); fprintf('%.9g ', S.EventTime, S.Solution(end));
% a callback that leaves the event at its zero, whatever the rounding there, isn't called for it again
F = ode(ODEFcn=@(t, y, p) p, Parameters=1, InitialValue=1000, EventDefinition=odeEvent(EventFcn=@(t, y, p) p*(y - 1001.1), Response="callback", CallbackFcn=@slower));
S = solve(F, 0, 5); fprintf('\\n'); fprintf('%.9g ', S.EventTime, S.Solution(end));
F = ode(ODEFcn=@(t, y) [y(2); -9.8], InitialValue=[10 0], EventDefinition=odeEvent(EventFcn=@(t, y) y(1), Response="callback", CallbackFcn=@bounce));
S = solve(F, 0, 20); fprintf('%d %d\\n', numel(S.EventTime), min(S.Solution(1, :)) > -1e-9);
F.EventDefinition.CallbackFcn = @soft; try, solve(F, 0, 20), catch e, disp(e.message(1:49)), end
S = solve(ode(ODEFcn=@(t, y) [y(2); -2], InitialValue=[0 1], EventDefinition=odeEvent(EventFcn=@(t, y) y(1), Response="stop")), 0, 100); fprintf('%.6g %.6g\\n', S.EventTime, S.Time(end));
S = solve(ode(ODEFcn=@(t, y) 1, InitialValue=0, EventDefinition=odeEvent(EventFcn=@(t, y) y - 1, Response="callback", CallbackFcn=@last)), 0, 2);
disp([S.Time(end-1:end); S.Solution(end-1:end)]);
function [stop, y] = reset(t, y), stop = false; y = .999; end
function [stop, y, p] = slower(t, y, k, p), stop = false; p = p/3; end
function [stop, y] = bounce(t, y), stop = false; y(2) = -0.9*y(2); end
function [stop, y] = soft(t, y), stop = false; y = [0; -0.3*y(2)]; end
function [stop, y] = last(t, y), stop = true; y = 7; end
`), `${"1 1.001 1.002 1.003 0.9995 ".repeat(4)}
1e-12 1.001e-12 1.002e-12 1.003e-12 0.9995 -1 -1.001 -1.002 -1.003 0.9995 ${""}
1.1 1002.4 13 1
solve: event 1 comes again and again at t = 2.653
1 1
     1     1
     1     7
`);
});

test("odeSensitivity: parameters whose effect a small step loses in rounding", () => {
  // (y' = 1 + p: 1; 1 + p*y: 1/2 for p near 0; 1 + 1e12*p; [1 + p; y1]: 1, 1/2; 1e10 + p; in single)
  assert.equal(run(`f = {@(t, y, p) 1 + p, @(t, y, p) 1 + p*y, @(t, y, p) 1 + 1e12*p, @(t, y, p) [1 + p; y(1)], @(t, y, p) 1e10 + p, @(t, y, p) single(1 + p), @(t, y, p) 1 + 0*p};
want = {1, 1/2, 1e12, [1; 1/2], 1, 1, 0};
for i = 1:numel(f)
  for p = [0 1e-300 1e-12 -1e-9]
    for s = ["cvodesnonstiff" "cvodesstiff"]
      F = ode(ODEFcn=f{i}, InitialValue=zeros(numel(want{i}), 1), Parameters=p, Sensitivity=odeSensitivity, Solver=s);
      S = solve(F, [0 1]); d = max(abs(S.Sensitivity(:, 1, 2) - want{i}));
      if ~(d <= 2e-3*max(want{i})), fprintf('%d %g %s %g\\n', i, p, s, d), end
    end
  end
end
F = ode(ODEFcn=@(t, y, p) 1 + p, InitialValue=0, Parameters=1e-12, Sensitivity=odeSensitivity); S = solve(F, [0 1]); fprintf('%.6f\\n', S.Sensitivity(1, 1, 2));
F.ODEFcn = @(t, y, p) 1 + sqrt(p); F.Parameters = 1e-300; try, solve(F, [0 1]), catch e, disp(e.message), end
F.Sensitivity = odeSensitivity(Jacobian=@(t, y, p) 1/(2*sqrt(p))); S = solve(F, [0 1]); fprintf('%.4g\\n', S.Sensitivity(1, 1, 2));
`), `1.000000
solve: the derivative of ODEFcn with respect to parameter 1 is lost in its rounding errors: give the function's derivative, the Jacobian of odeSensitivity.
5e+149
`);
});

test("odeSensitivity: a derivative that changes with the time, one that is 0 at the start among them", () => {
  // (y' = exp(-p*t): ((1 + p*T)*exp(-p*T) - 1)/p^2, and the same beside a constant; 5 + t^2*p: T^3/3;
  // t/(1 + p*t) near p = 0: -T^3/3; 1 from t = 1 on 1 + p*(t - 1): (T - 1)^2/2; two components, one of them independent of p at first)
  assert.equal(run(`d = @(p, T) ((1 + p*T)*exp(-p*T) - 1)/p^2;
C = {@(t, y, p) exp(-p*t), .01, 100, d(.01, 100); @(t, y, p) exp(-p*t), 1, 100, d(1, 100); @(t, y, p) exp(-p*t), -.01, 100, d(-.01, 100)
  @(t, y, p) 1e6 + exp(-p*t), .01, 30, d(.01, 30); @(t, y, p) 5 + t^2*p, 0, 3, 9; @(t, y, p) 5 + t^2*p, 1e-12, 3, 9
  @(t, y, p) t/(1 + p*t), 1e-9, 3, -9; @(t, y, p) 1 + (t > 1)*p*(t - 1), 1e-12, 3, 2; @(t, y, p) [exp(-p*t); 1 + p], .01, 100, [d(.01, 100); 100]};
for i = 1:size(C, 1)
  for s = ["cvodesnonstiff" "cvodesstiff"]
    S = solve(ode(ODEFcn=C{i, 1}, InitialValue=0*C{i, 4}, Parameters=C{i, 2}, Sensitivity=odeSensitivity, Solver=s), [0 C{i, 3}]);
    e = max(abs(S.Sensitivity(:, 1, 2)./C{i, 4} - 1)); if ~(e < 5e-3), fprintf('%d %s %g\\n', i, s, e), end
  end
end
disp('done')
`), "done\n");
});

test("consistentInitialConditions: the residual is that of the values as they are stored", () => {
  assert.equal(run(`F = ode(ODEFcn=@(t, y, s) 3e6*double(s) - 1e6, InitialValue=1, InitialSlope=single(0), Solver="ode15i");
[G, r] = consistentInitialConditions(F); fprintf('%.15g %d %s\\n', r, r == abs(G.ODEFcn(0, G.InitialValue, G.InitialSlope)), class(G.InitialSlope));
F.InitialSlope = 0; [G, r] = consistentInitialConditions(F); fprintf('%d %s\\n', r < 1e-9, class(G.InitialSlope));
F = ode(ODEFcn=@(t, y, s) [3e6*double(s(1)) - 1e6; double(y(2)) - s(1)], InitialValue=single([1 0]), InitialSlope=single([0 0]), Solver="ode15i");
[G, r] = consistentInitialConditions(F); fprintf('%d\\n', r == norm(double(G.ODEFcn(0, G.InitialValue, G.InitialSlope))));
F = ode(ODEFcn=@(t, y, s) 7e23*s - 1e23, InitialValue=1, Solver="ode15i"); G = consistentInitialConditions(F); disp(abs(G.InitialSlope - 1/7) < 1e-15);
F = ode(ODEFcn=@(t, y, s) 1e9*(s^2 + 1), InitialValue=1, InitialSlope=1, Solver="ode15i"); try, consistentInitialConditions(F), catch e, disp(e.message(1:58)), end
`), "0.0298023223876953 1 single\n1 double\n1\n   1\nconsistentInitialConditions: no consistent values were fou\n");
});

test("solve: no step at all is the initial solution and minstepfailure", () => {
  assert.equal(run(`warning off
for s = ["ode45" "ode23"], for b = [1 -1]
  F = ode(ODEFcn=@(t, y) -1000*b*y, InitialValue=[1 2], Solver=s); F.SolverOptions.MinStep = .05;
  S = solve(F, 0, b); fprintf('%g %s %s\\n', S.Time, mat2str(S.Solution), string(S.StopReason));
end, end
S = solve(F, [0 -0.5 -1]); fprintf('%g %s %s\\n', S.Time, mat2str(S.Solution), string(S.StopReason));
S = solve(F, [-0.5 -1]); fprintf('%d %s\\n', numel(S.Time), string(S.StopReason));
fh = solutionFcn(F, -1, 0); [y, d] = fh([0 -0.5]); disp(mat2str([y d]));
for s = ["ode45" "ode15s"], S = solve(ode(ODEFcn=@(t, y) NaN, InitialValue=3, Solver=s, EventDefinition=odeEvent(EventFcn=@(t, y) y)), 0, 1); fprintf('%g %g %d %s\\n', S.Time, S.Solution, numel(S.EventTime), string(S.StopReason)); end
`), `${"0 [1;2] minstepfailure\n".repeat(5)}0 minstepfailure
[1 NaN 1000 NaN;2 NaN 2000 NaN]
${"0 3 0 minstepfailure\n".repeat(2)}`);
});

test("complex mass matrices, and real ones of complex problems, against closed forms", () => {
  // (2.0538270936984655: the norm of expm(M\\A)*[1; 2] from SciPy)
  assert.equal(run(`S = solve(ode(ODEFcn=@(t, y) 1, InitialValue=0, MassMatrix=1i), [0 1]); disp(max(abs(S.Solution - [0 -1i])) < 1e-15);
M = [2 1i; -1i 3]; A = [-1 2i; 1 -1];
for s = ["ode45" "ode23" "ode15s" "ode23s"]
  S = solve(ode(ODEFcn=@(t, y) 2i*y, InitialValue=1, MassMatrix=2, Solver=s, RelativeTolerance=1e-7), [0 1]);
  T = solve(ode(ODEFcn=@(t, y) A*y, InitialValue=[1 2], MassMatrix=M, Jacobian=A, Solver=s, RelativeTolerance=1e-7), [0 1]);
  fprintf('%d %d\\n', abs(S.Solution(end) - exp(1i)) < 1e-4, abs(norm(T.Solution(:, end)) - 2.0538270936984655) < 1e-4);
end
F = ode(ODEFcn=@(t, y) 1, InitialValue=0, MassMatrix=odeMassMatrix(MassMatrix=@(t, y) 1i*(1 + t))); S = solve(F, [0 1]); disp(abs(S.Solution(end) + 1i*log(2)) < 1e-5);
F = ode(ODEFcn=@(t, y) [-y(1); y(1) - y(2)], InitialValue=[1 1], MassMatrix=sparse([1i 0; 0 0]), RelativeTolerance=1e-7); disp(string(F.SelectedSolver));
S = solve(F, [0 1]); disp(max(abs(S.Solution(:, end) - exp(1i))) < 1e-4);
F.InitialValue = [1 2]; try, solve(F, [0 1]), catch e, disp(e.message(1:49)), end
F = ode(ODEFcn=@(t, y) y, InitialValue=[1 1], MassMatrix=[1 1i; -1i 1], Solver="ode45"); try, solve(F, [0 1]), catch e, disp(e.message(1:33)), end
`), `   1
${"1 1\n".repeat(4)}   1
ode15s
   1
solve: InitialValue doesn't satisfy the algebraic
solve: the mass matrix is singula
`);
});

test("isequal and isequaln: options, enumerations and their names, results with and without events", () => {
  assert.equal(run(`F = ode(Solver="ode45"); G = F; G.SolverOptions.MaxStep = .1; fprintf('%d', isequal(F, G), isequal(G, F), isequal(G, G), isequaln(F, G));
G.SolverOptions.MaxStep = []; fprintf('%d', isequal(F, G)); fprintf(' %d\\n', isequal(F.SolverOptions, ode(Solver="ode23").SolverOptions));
F = ode; s = F.Solver; fprintf('%d', isequal(s, F.EquationType), isequal(s, s), isequal(s, "auto"), isequal('auto', s), isequal(s, "stiff"), isequal(s, 1), isequal(s, F.SelectedSolver));
E = odeEvent(Response=["stop" "proceed"]); fprintf(' %d', isequal(E.Response, ["stop" "proceed"]), isequal(E.Response, {'stop', 'proceed'}), isequal(E.Response, "stop"), isequal(E, odeEvent), isequal(E, F), isequal(odeSensitivity, odeJacobian));
F.Parameters = NaN; fprintf(' %d%d\\n', isequal(F, F), isequaln(F, F));
F = ode(ODEFcn=@(t, y) 1, InitialValue=0); A = solve(F, [0 1]); F.EventDefinition = odeEvent(EventFcn=@(t, y) t - .5); B = solve(F, [0 1]);
fprintf('%d', isequal(A, B), isequal(B, A), isequaln(B, A), isequal(A, A), isequal(B, solve(F, [0 1])), isequal(A, 1), isequal({A}, {B}));
`), "00101 0\n0111000 1 1 0 0 0 0 01\n0001100");
});

test("ode object: what is wrong or not supported is an error in words", () => {
  const out = run(`f = @(t, y) -y;
t = {@() solve(1), @() solve(ode, 0, 1), @() solve(ode(ODEFcn=f, InitialValue=1), []), @() solve(ode(ODEFcn=f, InitialValue=1), 0, NaN), ...
  @() solve(ode(ODEFcn=f, InitialValue=[1 Inf]), 0, 1), @() solve(ode(ODEFcn=@(t, y) y', InitialValue=[1 2]), 0, 1), @() ode(Nope=1), ...
  @() ode(Solver="ode46"), @() solve(ode(ODEFcn=f, InitialValue=1, Solver="ode89"), 0, 1), @() ode(InitialValue=int8(1)), @() [ode ode], ...
  @() solve(ode(ODEFcn=f, InitialValue=1, NonNegativeVariables=1), 0, 1), @() ode(DelayDefinition=1), ...
  @() solve(ode(ODEFcn=@(t, y) [y(2); y(1) - 1], InitialValue=[0 0], MassMatrix=[1 0; 0 0]), 0, 1), @() solutionFcn(ode(ODEFcn=f, InitialValue=1), 1, 2)};
for k = 1:numel(t), try, t{k}(); disp('no error'), catch e, disp(e.message), end, end
F = ode; try, F.SelectedSolver = "ode45"; catch e, disp(e.identifier), end
try, F.SolverOptions.MaxStep = 1; catch e, disp(e.identifier), end
`).trim().split("\n");
  const want = [/only the solve of an ode object/, /ODEFcn is not set/, /t must be a vector/, /tf must be a finite/, /InitialValue must be finite/,
    /column vector of length 2/, /Unrecognized property 'Nope'/, /Solver must be one of/, /ode89 is not in Sagebrush/, /class double or single/,
    /Arrays of ode objects/, /NonNegativeVariables is not supported/, /delay differential equations/, /doesn't satisfy the algebraic/,
    /InitialTime must lie in/, /^MATLAB:class:SetProhibited$/, /^MATLAB:class:SetProhibited$/];
  assert.equal(out.length, want.length, out.join("\n"));
  want.forEach((w, i) => assert.match(out[i], w));
});
