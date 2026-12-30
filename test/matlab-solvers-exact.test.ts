import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// fzero, the ODE solvers, deval, quadgk and discretize where the result was silently wrong or the call never ended
// (audits #2947, #2976): the expected values are exact solutions, or what MathWorks' page of the function states.
const cli = join(__dirname, "..", "src", "cli.js");

function run(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-solvers-"));
  try {
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** rows of statements and a condition that is true after them; prints those that are not */
function checks(rows: [string, string][]) {
  assert.equal(run(rows.map(([s, c], i) =>
    `try, ${s} r = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n")), "");
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const out = run(rows.map(([s]) => `try, ${s} disp('no error'), catch e, disp(e.message), end`).join("\n")).trimEnd().split("\n");
  assert.equal(out.length, rows.length, out.join("\n"));
  rows.forEach(([s, text], i) => assert.ok(out[i].includes(text), `${s}: ${out[i]}`));
}

test("fzero: a pole is exit flag -5, and the widest brackets and smallest starts end", () => {
  checks([
    ["o = optimset('Display','off'); [x,f,k] = fzero(@tan, [1 2], o);", "k == -5 && abs(x - pi/2) < 1e-15"],
    ["[x,f,k] = fzero(@(x) 1./(x-1), [0 3], o);", "k == -5"],
    ["[x,f,k] = fzero(@cos, [1 2]);", "k == 1 && abs(x - pi/2) < 1e-15"],
    ["[x,f,k] = fzero(@(x) sign(x), [-1 2]);", "k == 1"],
    ["[x,f,k] = fzero(@(x) x, [-1e308 1e308]);", "isequal([x f k], [0 0 1])"],
    ["[x,f,k] = fzero(@(x) x/4 - 1e307, [-1.7e308 1.7e308]);", "k == 1 && abs(x/4e307 - 1) < 1e-15"],
    ["[x,f,k] = fzero(@(x) x - 1, realmin*eps);", "isequal([x f k], [1 0 1])"],
    ["[x,f,k] = fzero(@(x) x - 1, single(1e-45));", "isequal([x f k], single([1 0 1]))"],
  ]);
});

test("ode23: the first step on a fast decay is within the tolerance (#23445)", () => {
  // (h = 1/L, where the pair's own error estimate is 0, gave 1/3 for exp(-1), 100 tolerances off; the later steps of
  // the slow problem are off by up to 21, those of the fast ones must not be worse)
  const fast = "[t,y] = ode23(@(t,y) -L*y, [0 15/L], 1, o); e = abs(y - exp(-L*t))./max(1e-3*exp(-L*t), 1e-6);";
  checks([
    ...["1e5", "1e6", "1e8"].flatMap((L): [string, string][] => ["odeset()", "odeset('NormControl','on')"].map((o) =>
      [`L = ${L}; o = ${o}; ${fast}`, "e(2) < 1 && max(e) < 25"])),
    ["[t,y] = ode23(@(t,y) 1e6*y, [0 -15e-6], 1); e = abs(y(2) - exp(1e6*t(2)));", "e < 1e-3"],
    // (with InitialStep, tried first, too: the step's error, not its length. The value 1/3 that stood here came from
    // our own old code)
    ["[t,y] = ode23(@(t,y) -1e6*y, [0 15e-6], 1, odeset('InitialStep',1e-6)); w = exp(-1e6*t(2));", "t(2) <= 1e-6 && abs(y(2) - w) < max(1e-3*w, 1e-6)"],
    ["[t,y] = ode23(@(t,y) -1e6*y, [0 15e-6], 4e-5);", "abs(y(2) - 4e-5*exp(-1e6*t(2))) < 1e-6"],
    // (two equations made to be exact at the step where the pair's own estimate is 0. The second estimate refuses that
    // step, so the first, which allows no smaller one, stops with the warning, and the second takes smaller steps. The
    // exact values that stood here came from our own old code. The tolerance, AbsTol = 1e-6 here, is for each step, not
    // a bound on the total error)
    ["warning('off','all'); lastwarn(''); [t,y] = ode23(@(t,y) 2*t-(y-t^2)/(4*t+1), [0 10], 0, odeset('MinStep',.999));", "isequal(t, 0) && isequal(y, 0) && contains(lastwarn, 'the tolerances cannot be met there')"],
    ["[t,y] = ode23(@(t,y) 2e8*t-12e6*(1-1e6*t)^2*(y-1e8*t^2), [0 2e-7 1e-6], 0, odeset('MaxStep',1e-6));", "abs(y(2) - 4e-6) < 3e-6"],
    // (the smallest step allowed is tried before a refused one is taken after all)
    ["[t,y] = ode23(@(t,y) -3e5*y, [0 5e-5], 1, odeset('MinStep',1e-6));", "abs(t(2) - 1e-6) < 1e-18 && abs(y(2) - exp(-0.3)) < 1e-3 && t(end) == 5e-5"],
    ["[t,y] = ode23(@(t,y) -1e6*y, [0 1e-6], 1, odeset('MaxStep',1e-6,'MinStep',1.7e-7,'RelTol',1e-4));", "t(end) == 1e-6 && abs(y(2) - exp(-1e6*t(2))) < 1e-4"],
    // (where the smallest step allowed misses the tolerances, the run stops with the warning. The value 1/3 for exp(-1)
    // that stood here twice came from our own old code)
    ["lastwarn(''); [t,y] = ode23(@(t,y) -1e6*y, [0 1e-5], 1, odeset('MinStep',7e-7));", "isequal(t, 0) && isequal(y, 1) && contains(lastwarn, 'the tolerances cannot be met there')"],
    ["lastwarn(''); [t,y] = ode23(@(t,y) -y, [0 15], 1, odeset('MinStep',1));", "isequal(t, 0) && isequal(y, 1) && contains(lastwarn, 'the tolerances cannot be met there')"],
    // (a problem whose first step is good keeps it)
    ["[t,y] = ode23(@(t,y) -1e3*y, [0 15e-3], 1);", "abs(t(2)*1e3 - 0.2155) < 1e-4"],
  ]);
});

test("the ODE solvers: tiny states under NormControl, times far from 0, and events at one time", () => {
  checks([
    ["o = odeset('NormControl','on','RelTol',1e-9,'AbsTol',1e-220); [t,y] = ode23(@(t,y) -y, [0 1], 1e-200, o);", "abs(y(end)/1e-200 - exp(-1)) < 1e-8"],
    ["[t,y] = ode45(@(t,y) -y, [0 1], 1e-200, o);", "abs(y(end)/1e-200 - exp(-1)) < 1e-8"],
    ["o = odeset('InitialStep',.00390625,'MaxStep',.0078125); [t,y] = ode45(@(t,y) 1, 1e12+[0 .125 .25], 0, o);", "numel(y) == 3 && norm(y - [0;.125;.25]) < 1e-12"],
    ["o = odeset('Events', @(t,y) deal([t-.5;t-.5],[1;0],[1;1])); [t,y,te,ye,ie] = ode45(@(t,y) 0, [0 1], 1, o);", "isequal(ie, [1;2]) && abs(t(end) - .5) < 1e-12"],
    ["[t,y,te,ye,ie] = ode15s(@(t,y) 0, [0 1], 1, o);", "isequal(ie, [1;2]) && abs(t(end) - .5) < 1e-12"],
    ["o = odeset('Events', @(t,y) deal([t-.5;t-.6],[1;0],[1;1])); [t,y,te,ye,ie] = ode45(@(t,y) 0, [0 1], 1, o);", "isequal(ie, 1)"],
    ["ode45(@(t,y) 1, [0 1], 0, odeset('OutputFcn', @(t,y,f) false));", "isempty(findobj(groot,'Type','figure'))"],
    ["s = ode45(@(t,y) 1, 1e12+[0 4], 0);", "abs(deval(s, 1e12+4) - 4) < 1e-12"],
    ["s = ode45(@(t,y) 1, [0 0.3], 0);", "abs(deval(s, 0.1+0.2) - 0.3) < 1e-12"],
  ]);
  errors([
    ["ode45(@(t,y) 1, [0 1], NaN);", "initial conditions must be finite"],
    ["ode15s(@(t,y) 1, [0 1], Inf);", "initial conditions must be finite"],
    ["o = odeset(); o.RelTol = -1; ode45(@(t,y) 1, [0 1], 0, o);", "RelTol must be a positive scalar"],
    ["ode45(@(t,y) 1, [0 1], 0, odeset('MinStep',.2,'MaxStep',.1));", "MinStep must not be greater than MaxStep"],
    ["[t,y] = ode45(@(t,y) reshape(y,2,2), [0 1], ones(4,1));", "column vector"],
    ["[t,y] = ode23(@(t,y) [y(2) -y(1)], [0 1], [1;0]);", "column vector"],
    ["s = ode45(@(t,y) 1, 1e12+[0 4], 0); deval(s, 1e12+5);", "in the interval of integration"],
    ["s = ode45(@(t,y) [0;0], [0 1], [1;2]); deval(s, .5, 1.5);", "idx must index"],
  ]);
  checks([["warning('off','all'); lastwarn(''); [t,y] = ode45(@(t,y) NaN, [0 1], 1);", "isequal(y, 1) && contains(lastwarn, 'Inf or NaN')"]]);
});

test("quadgk's error bound covers the rounding of a single result", () => {
  checks([["[q,e] = quadgk(@(x) x.^2, single(0), 1, 'AbsTol', 1e-12, 'RelTol', 0);", "isa(q,'single') && e >= 9.9341e-9 && e < 3e-8"]]);
});

test("discretize: values of any class, the edges as given, empty sizes, and what is refused", () => {
  checks([
    ["y = discretize([-1 0], [0 1], uint8(7));", "isa(y,'uint8') && isequal(y, uint8([0 7]))"],
    ["y = discretize([1 5 20], [0 5 10], single([7 8]));", "isa(y,'single') && isequaln(y, single([7 8 NaN]))"],
    ["y = discretize([1;5], [0 5 10], {'low','high'});", "isequal(y, {'low';'high'})"],
    ["y = discretize([1 9;5 0], [0 5 10], [\"a\" \"b\"]);", "isequal(y, [\"a\" \"b\";\"b\" \"a\"])"],
    ["[y,E] = discretize(0, [0;1]);", "isequal(E, [0;1])"],
    ["[y,E] = discretize(0, [0 1]);", "isequal(E, [0 1])"],
    ["", "isequal(size(discretize(zeros(0,1),[0 1])), [0 1]) && isequal(size(discretize(zeros(2,0,3),[0 1])), [2 0 3])"],
    ["", "isequaln(discretize([1 5 20 NaN], [0 5 10], 'IncludedEdge', 'right'), [1 1 NaN NaN])"],
  ]);
  errors([
    ["discretize(0, [0 1], 'categorical', {'low'});", "categorical arrays are not in Sagebrush"],
    ["discretize([1 20], [0 5 10], {'low','high'});", "must be in a bin"],
    ["discretize(1, [0 5 10], [1 2 3]);", "one value for each of the 2 bins"],
    ["discretize(1, [5 0 10]);", "increasing values"],
  ]);
});

test("quadgk: intervals between waypoints of any length, tails beside waypoints, and limits near realmax (#16670)", () => {
  checks([
    ["[q,e] = quadgk(@(x)((x>0)&(x<1e-18))./1e-18, 0, 1, Waypoints=1e-18);", "abs(q - 1) < 1e-14 && e < 1e-6"],
    ["[q,e] = quadgk(@(x)1./sqrt(x), 0, 1, Waypoints=1e-18);", "abs(q - 2) < 1e-9 && abs(q - 2) <= e && e < 2e-6"],
    ["[q,e] = quadgk(@(x)log(x), 1, 0, Waypoints=[1e-12 1e-3]);", "abs(q - 1) < 1e-9 && abs(q - 1) <= e && e < 1e-6"],
    // (e covers the true error, in the whole line, half of it and a wide interval)
    ["g = @(x)exp(-(x-100).^2); W = [97 100 103]; [q,e] = quadgk(g, -Inf, Inf, Waypoints=W);", "abs(q - sqrt(pi)) <= max(e, 1e-14) && e < 2e-6"],
    ["[q,e] = quadgk(g, -Inf, Inf, Waypoints=100);", "abs(q - sqrt(pi)) <= max(e, 1e-14) && e < 2e-6"],
    ["[q,e] = quadgk(g, 0, Inf, Waypoints=W);", "abs(q - sqrt(pi)) <= max(e, 1e-14) && e < 2e-6"],
    ["[q,e] = quadgk(g, -1e5, 1e6, Waypoints=W);", "abs(q - sqrt(pi)) <= max(e, 1e-14) && e < 2e-6"],
    ["h = @(x)exp(-x.^2); q = quadgk(h, -Inf, Inf, Waypoints=100);", "abs(q - sqrt(pi)) < 2e-6"],
    ["q = quadgk(h, -Inf, Inf, Waypoints=[-1e4 1e4]);", "abs(q - sqrt(pi)) < 2e-6"],
    ["q = quadgk(@(x)exp(-x), 0, Inf, Waypoints=1e8);", "abs(q - 1) < 1e-6"],
    ["[q,e] = quadgk(@(x)ones(size(x))./1e308, -1.3e308, 1.3e308);", "abs(q - 2.6) < 1e-14 && e < 1e-6"],
    ["[q,e] = quadgk(@(x)ones(size(x)), -7e307, 7e307);", "abs(q/1.4e308 - 1) < 1e-14 && isfinite(e)"],
    // (a waypoint within rounding of a limit: no doubles between them. Left out when it cannot matter)
    ["a = .005; q = quadgk(@(x)x, a, 1, Waypoints=a+1e-18);", "abs(q - (1-a^2)/2) < 1e-15"],
    // (where it matters: the integral, 1, or a warning and a bound that covers the error. Our earlier code refused the call)
    ["warning('off','all'); lastwarn(''); w = a + 1e-18; [q,e] = quadgk(@(x)(x<w)./(w-a), a, 1, Waypoints=w);", "(abs(q - 1) < 1e-10 || ~isempty(lastwarn)) && abs(q - 1) <= e"],
  ]);
});

test("integral2 and integral3 share the tolerance among the nested integrals (#16674)", () => {
  checks([
    ["q = integral2(@(x,y)(abs(x./10-.45)+abs(y-.45))./10, 0, 10, 0, 1, Method=\"iterated\", AbsTol=2.5e-5, RelTol=0);", "abs(q - 0.505) <= 2.5e-5"],
    ["q = integral3(@(x,y,z)abs(x-.3)+abs(y-.3)+abs(z-.3), 0, 1, 0, 1, 0, 1, AbsTol=1e-4, RelTol=0);", "abs(q - 0.87) <= 1e-4"],
  ]);
});

test("fzero: a function that is single only at some points keeps the double zero, and fval is fun at x (#16695)", () => {
  assert.equal(run([
    "[x,v,k] = fzero(@g,[16777214 16777220]); fprintf('%s %d %d %d\\n', class(x), x, v, k);",
    "[x,v,k] = fzero(@g,16777217); fprintf('%s %d %d %d\\n', class(x), x, v, k);",
    "[x,v,k] = fzero(@g,[16777217 16777220]); fprintf('%s %d %d %d\\n', class(x), x, v, k);",
    "[x,v,k] = fzero(@f,[0 1]); fprintf('%s %d %d\\n', class(x), k, v == f(x));",
    // (single throughout: x is single)
    "h = @(x) single(x)^2 - 2; [x,v] = fzero(h,[1 2]); fprintf('%s %d\\n', class(x), v == h(x));",
    "x = fzero(@(x) x^2 - 2, single(1)); fprintf('%s\\n', class(x));",
    "function y = g(x), y = double(x) - 16777217; if y == 0, y = single(y); end, end",
    "function y = f(x), y = (double(x) - double(single(1/3)))*(double(x) + 1); if x > 0 && x < 1, y = single(y); end, end",
  ].join("\n")), "double 16777217 0 1\ndouble 16777217 0 1\ndouble 16777217 0 1\ndouble 1 1\nsingle 1\nsingle\n");
});

test("the ODE solvers: an event value that is exactly 0 is an event at the first time it is 0", () => {
  // (a value of 0 at a step's end lost the bracket: 9.1585 for the first row's 10; the odeset page: an event occurs
  // when value(i) is equal to zero)
  const ev = (v: string, term = 1) => `odeset('Events', @(t,y) deal(${v}, ${term}, 0))`;
  checks([
    [`[t,y,te] = ode45(@(t,y) -1, [0 10], 10, ${ev("10-t")});`, "isequal(te, 10) && t(end) == 10"],
    ...["ode45", "ode23", "ode15s", "ode23s"].flatMap((s): [string, string][] => [
      [`[t,y,te] = ${s}(@(t,y) -1, [0 10], 3, ${ev("double(y>0)")});`, "numel(te) == 1 && abs(te - 3) < 1e-13 && t(end) == te"],
      [`[t,y,te] = ${s}(@(t,y) [y(2);-9.8], [0 5], [10;0], ${ev("max(y(1),0)")});`, "numel(te) == 1 && abs(te - sqrt(20/9.8)) < 1e-3"],
      [`[t,y,te] = ${s}(@(t,y) 1, [10 0], 0, ${ev("double(t>4)", 0)});`, "numel(te) == 1 && abs(te - 4) < 1e-13"],
      [`[t,y,te] = ${s}(@(t,y) 1, [0 10], 0, ${ev("t-10")});`, "numel(te) == 1 && abs(te - 10) < 1e-13"],
      // (positive, 0 from t = 4, negative from t = 6)
      [`[t,y,te] = ${s}(@(t,y) 1, [0 10], 0, ${ev("max(4-t,0)-3*max(t-6,0)", 0)});`, "numel(te) == 1 && abs(te - 4) < 1e-12"],
      [`[t,y,te,ye,ie] = ${s}(@(t,y) cos(t), [0 7], 0, ${ev("sign(sin(t)-0.5)", 0)});`, "numel(te) == 3 && max(abs(te' - [pi/6 5*pi/6 13*pi/6])) < 1e-13"],
    ]),
  ]);
});

test("ode23s: a fast transient of thousands of tiny steps is followed to its end", () => {
  // (a series RLC circuit switched on at t = 1: it rings at 1e8 rad/s, the ringing falling by e every 4e-5 s, then the
  // steps grow again, and the capacitor has the source's voltage)
  checks([
    ["C=1e-13; L=1e-3; R=50; lastwarn(''); [t,y] = ode23s(@(t,y) [y(2)/C; ((t>=1)-y(1)-R*y(2))/L], [0 1 2], [0;0]);",
      "isempty(lastwarn) && isequal(t, [0;1;2]) && abs(y(end,1) - 1) < 1e-3"],
  ]);
});

test("ode15s and ode23s: the last requested time is reached when the steps before it end just short", () => {
  checks(["ode15s", "ode23s"].flatMap((s) => ["1", "2", "8", "11", "16", "0.7"].map((T): [string, string] =>
    [`T = ${T}; lastwarn(''); [t,y] = ${s}(@(t,y) 1e-9*y, [0 T/2 T], 1);`,
      "isequal(t, [0; T/2; T]) && max(abs(y - exp(1e-9*t))) < 1e-14 && isempty(lastwarn)"])));
  // (an interval far shorter than 1, and one of a few of the smallest steps at 1: no step is longer than MaxStep)
  checks(["ode15s", "ode23s"].flatMap((s): [string, string][] => [
    [`lastwarn(''); [t, y] = ${s}(@(t,y) 1e-9*y, [0 5e-14], 1, odeset('MaxStep',4e-15));`, "t(end) == 5e-14 && max(diff(t)) <= 4e-15*(1+1e-9) && isempty(lastwarn)"],
    [`[t, y] = ${s}(@(t,y) 1e-9*y, [0 2.55e-14 5.1e-14], 1);`, "isequal(t, [0; 2.55e-14; 5.1e-14]) && isempty(lastwarn)"],
    [`[t, y] = ${s}(@(t,y) 1e-9*y, [1 1+5e-14], 1, odeset('MaxStep',4e-15));`, "t(end) == 1+5e-14 && max(diff(t)) <= 4e-15*(1+1e-9) && isempty(lastwarn)"],
  ]));
});

const OFF = "o = optimset('Display','off');";

test("linprog: from 20 variables and constraints on, by the kernels' dual simplex method", () => {
  // (an assignment problem of 36 variables, whose optimum 6 * 1 is on the diagonal; a chain of rows; the same without a feasible point,
  // without a lower end, and stopped)
  const P = "n = 6; f = 5*ones(n) + magic(n); f(1:n+1:end) = 1; E = [kron(eye(n), ones(1,n)); kron(ones(1,n), eye(n))];";
  const Q = "n = 30; A = [eye(n); -eye(n)]; b = [(1:n)'; zeros(n,1)]; c = -ones(n,1);";
  checks([
    [`${OFF} ${P} [x,f,k,u,l] = linprog(f(:), [], [], E, ones(2*n,1), zeros(n^2,1), [], o);`,
      "k == 1 && f == 6 && isequal(reshape(x,n,n), eye(n)) && u.constrviolation == 0 && abs(sum(l.eqlin) + 6) < 1e-9 && all(l.lower >= 0)"],
    [`${OFF} ${Q} [x,f,k,u,l] = linprog(c, A, b, [], [], [], [], o);`, "k == 1 && isequal(x, (1:n)') && f == -465 && isequal(l.ineqlin, [ones(n,1); zeros(n,1)])"],
    [`${OFF} ${Q} b(1) = -1; [x,f,k] = linprog(c, A, b, [], [], [], [], o);`, "k == -2 && isempty(x)"],
    [`${OFF} ${Q} [x,f,k] = linprog(c, A(2:end,:), b(2:end), [], [], [], [], o);`, "k == -3 && isempty(x)"],
    [`${OFF} ${Q} [x,f,k] = linprog(c, A, b, [], [], [], [], optimset(o,'MaxIter',3));`, "k == 0"],
  ]);
});

test("linprog: each constraint is checked by itself, the bounds are part of constrviolation", () => {
  checks([
    // (x(1) <= 1 and x(1) = 2: a bound of 1e9 on x(2) excused it)
    [`${OFF} [x,f,k] = linprog([1 0], [], [], [1 0], 2, [0 0], [1 1e9], o);`, "k == -2 && isempty(x)"],
    ["[x,f,k] = linprog(1, [1;-1;1], [0;-5;1e10], [], [], [], [], o);", "k == -2"],
    ["[x,f,k] = linprog([1 1], [1 0;1e6 1e6], [.99;1e7], [1 1], 1, [0 0], [1 .005], o);", "k == -2"],
    ["[x,f,k] = linprog([-1 4], [10 30;2e-4 -2e-4;-3e5 5e5], [150;-0.0012;-3e5], [], [], [3 -7], [5 Inf], o);", "k == -2"],
    // (x(2) is at most 1e9 - 2 and x(1) at most 1: their sum is 1 short)
    ["[x,f,k] = linprog([1 0], [], [], [1 1], 1e9, [0 0], [1 1e9-2], o);", "k == -2"],
    // (feasible with the same sizes)
    ["[x,f,k,u] = linprog([1 0], [], [], [1 0], 1, [0 0], [1 1e9], o);", "k == 1 && x(1) == 1 && u.constrviolation == 0"],
    ["[x,f,k,u] = linprog([-1 -1], [1 1], 3e9, [], [], [0 0], [1e9 1e9], o);", "k == 1 && isequal(x, [1e9;1e9]) && u.constrviolation == 0"],
    ["[x,f,k] = linprog([4 2 1], [-1e8 -3e8 -3e8;1e-6 5e-6 -3e-6;-3e8 1e8 3e8;-5e-7 2e-7 5e-7;-2e4 -5e4 2e4;0 4e3 -2e3], [-1.5e9;3.1e-5;-5e8;-1e-6;-2.8e5;2.2e4], [4 1 2;-1 -5 5], [21;-29], [3 3 0], [], o);",
      "k == 1 && max(abs(x - [4;5;0])) < 1e-7"],
    // (the second attempt, with scaled rows, found [0;2], off by 1 in the row as given)
    ["[x,f,k] = linprog([1 1], [1e10 1], 1, [], [], [0 2], [], o);", "k == -2"],
    ["[x,f,k] = linprog(1, [1e6;-1e6], [1e6;-1e6-5e-4], [], [], [], [], o);", "k == -2"],
    // (a limit the user sets is for both attempts; the first alone does not show that there is no feasible point)
    ["P = @(m) linprog([1 1 1], [], [], diag([1 1 1e-11]), [1;1;1e-5], [0 0 0], [], optimset(o,'MaxIter',m)); [x,f,k,u] = P(3);", "k == 0 && u.iterations == 3"],
    ["[x,f,k,u] = P(4);", "k == 0 && u.iterations == 4"],
    ["[x,f,k,u] = P(50);", "k == 1 && max(abs(x - [1;1;1e6])) < 1e-3"],
    // (x = 2 against x <= 1: a far bound of x itself excused it)
    ...["1e12", "1e14", "1e300"].flatMap((B): [string, string][] => [
      [`[x,f,k] = linprog(1, 1, 1, 1, 2, -${B}, [], o);`, "k == -2"],
      [`[x,f,k] = linprog(-1, -1, -1, 1, 0, [], ${B}, o);`, "k == -2"],
      [`[x,f,k,u,l] = linprog(1, -1, 3, [], [], -${B}, ${B}, o);`, "isequal([x k l.ineqlin l.lower l.upper], [-3 1 1 0 0])"],
      [`[x,f,k,u,l] = linprog([1 -1], [], [], [], [], [-${B} -${B}], [${B} ${B}], o);`, `isequal(x, [-${B};${B}]) && k == 1 && isequal(l.lower, [1;0]) && isequal(l.upper, [0;1])`],
    ]),
    // (3e-9 outside the bounds, within ConstraintTolerance)
    ["[x,f,k,u] = linprog([1 1 1], [], [], [1 1 1], 3, [1 1 1]+1e-9, [], o);", "k == 1 && abs(u.constrviolation - max([1+1e-9-x; abs(sum(x)-3)])) < 1e-15 && u.constrviolation > 1e-9"],
    // (rows of very different sizes, tried again divided by their sizes: that answer must keep the bounds, 2 for x(2), and
    // not take a step of 5e-13 past one, times 2e23, for 1e11)
    ["[x,f,k] = linprog([4 -5 5 -2], [-3e-10 -4e-16 4e-14 -5e-10;0 3e5 0 4e15], [6e-10;-2e5], [], [], [0 2 0 0], [], o);", "k == -2"],
    ["[x,f,k] = linprog([-4 2 -3 -2], [2e23 5e11 2e23 1e11], 6e11, [], [], [0 2 0 -3], [], o);", "k == -2"],
    // (the row alone is more than its right side at the lower bounds; solved with x(1) = 2.997 and x(4) = -5.003, and
    // unbounded, before)
    ["[x,f,k] = linprog([-1 1 1], [300 1e-5 3e9], 899.1, [], [], [3 1 0], [], o);", "k == -2"],
    ["[x,f,k] = linprog([-1 2 -2 -2], [.5 2e-6 1e7 5e-10], 3.9974985e-6, [], [], [0 2 0 3], [], o);", "k == -2"],
    ["[x,f,k] = linprog([0 0 -1], [1e10 1 0], 1, [], [], [0 2 0], [], o);", "k == -2"],
    ["[x,f,k] = linprog([1 1 -1], [1e10 1 0], 1, [], [], [0 2 0], [], o);", "k == -2"],
  ]);
});

test("linprog: Inf in b is no constraint, -Inf holds nowhere, and NaN and complex inputs are refused", () => {
  checks([
    [`${OFF} [x,f,k,u,l] = linprog(-1, [1;-1], [3;Inf], [], [], [], [], o);`, "isequal([x f k u.constrviolation], [3 -3 1 0]) && isequal(l.ineqlin, [1;0])"],
    ["[x,f,k] = linprog(1, 1, -Inf, [], [], [], [], o);", "k == -2"],
    ["[x,f,k] = linprog(1, [], [], [], [], Inf, [], o);", "k == -2"],
  ]);
  errors([
    ["linprog([NaN 1], [], [], [], [], [0 0], [1 1]);", "f must not contain NaN"],
    ["linprog(1, 1, NaN);", "b must not contain NaN"],
    ["linprog(1, [], [], [], [], NaN);", "lb must not contain NaN"],
    ["linprog(1, Inf, 1);", "A must not contain Inf"],
    ["linprog([1 2i], [], [], [], [], [0 0], [1 1]);", "f must be real"],
    ["linprog(1, 1, 1i);", "b must be real"],
  ]);
});

test("quad: equally spaced points that miss the integrand are not the answer", () => {
  // (the values are the integrals in closed form, 2*pi*I0(1) the second; 3e-31, 17.08, -0.26 and 45.50002 before)
  checks([
    ["q = quad(@(x) sin(pi*x).^2, 0, 4);", "abs(q - 2) < 1e-5"],
    ["q = quad(@(x) exp(cos(4*x)), 0, 2*pi);", "abs(q - 7.95492652101284) < 1e-5"],
    ["q = quad(@(x) sin(100*x), 0, 1);", "abs(q - (1-cos(100))/100) < 1e-5"],
    ["q = quad(@(x) floor(x), 0, 10);", "abs(q - 45) < 1e-4"],
    // (the halves' samples miss the fast wave too, down to 1/64: 1 after 147 evaluations)
    ["q = quad(@(x) cos(256*pi*x)-cos(8*pi*x), 0, 1);", "abs(q) < 1e-5"],
    // (with a large tolerance too, whose errors in the many parts would add up: -.42)
    ["q = quad(@(x) cos(512*pi*x)-cos(8*pi*x), 0, 1, 1e-3);", "abs(q) < .05"],
    ["[q,n] = quad(@(x) x.^3, 0, 2);", "q == 4 && n == 19"],
  ]);
});

test("lsqcurvefit: large data are fitted, not returned as the start", () => {
  checks([
    [`${OFF} X = [1 2 3]*1e5; [x,rn] = lsqcurvefit(@(b,x) b*x, 1, X, 5*X, [], [], o);`, "abs(x - 5) < 1e-6 && rn < 1"],
    ["[x,rn] = lsqcurvefit(@(b,t) b(1)*exp(b(2)*t), [1e6 .1], 0:10, 3e6*exp(.05*(0:10)), [], [], o);", "abs(x(1)/3e6 - 1) < 1e-6 && abs(x(2) - .05) < 1e-7"],
    ["T = [300 320 350]*1000; x = lsqcurvefit(@(R,T) R*T, 8, T, 8.314*T, [], [], o);", "abs(x - 8.314) < 1e-6"],
    // (from ones: the first needs two fits)
    ["X = 1:9; [x,rn,r,k,u] = lsqcurvefit(@(b,x) b(1)*x.^b(2), [1 1], X, 1e3*X.^1.7, [], [], o);", "max(abs(x./[1e3 1.7] - 1)) < 1e-6 && k == 1 && u.funcCount <= 402"],
    ["F = @(b,t) b(1)*exp(b(2)*t); Y = 3e6*exp(.05*(0:10)); [x,rn,r,k] = lsqcurvefit(F, [1 1], 0:10, Y, [], [], o);", "max(abs(x./[3e6 .05] - 1)) < 1e-6 && k == 1"],
    // (a limit the user sets is for all the fits together, and the first one gets it first)
    ["[x,rn,r,k,u] = lsqcurvefit(F, [1 1], 0:10, Y, [], [], optimset(o,'MaxFunEvals',100));", "k == 0 && u.funcCount <= 102"],
    ["X = [1 2 3]*1e5; [x,rn,r,k,u] = lsqcurvefit(@(b,x) b*x, 1, X, 5*X, [], [], optimset(o,'MaxIter',2));", "k == 0 && u.iterations == 2"],
    // (fun has no real value past the bound 4: no difference step goes there, and a later fit keeps what it reached)
    ["[x,rn,r,k] = lsqcurvefit(@(b,t) t*sqrt(4-b), 1, 1e6, 1e5, 0, 4, o);", "abs(x - 3.99) < 1e-7 && rn < 1 && k == 1"],
    // (a step that ends on the upper bound of b(1), 54389, is not the end: the line through the data is inside the bounds)
    ["X = [1e5 1.05e6 2e6]; [x,rn,r,k] = lsqcurvefit(@(b,x) b(1)+b(2)*x, [36259.8 1.42], X, 26080+1.941*X, [21755 .85], [54389 2.13], o);", "abs(x(1) - 26080) < 1e-3 && abs(x(2) - 1.941) < 1e-9 && rn < 1e-6 && k == 1"],
  ]);
});

test("lsqcurvefit: an S-curve and a decay on a baseline are fitted, not replaced by a constant", () => {
  checks([
    // ([.. 550], a constant, with exit flag 1 before)
    [`${OFF} T = 0:10; f = @(b,t) b(1)./(1+exp(-b(2)*(t-b(3))))+b(4); [x,rn,r,k] = lsqcurvefit(f, [100 1 4 0], T, f([100 2 5 500],T), [], [], o);`,
      "max(abs(x - [100 2 5 500])) < 1e-5 && k == 1"],
    ["[x,rn] = lsqcurvefit(f, [1000 2 7 0], T, f([1000 1 4 5000],T), [], [], o);", "max(abs(x - [1000 1 4 5000])) < 1e-3"],
    ["g = @(b,t) b(1)*exp(-b(2)*t)+b(3); [x,rn] = lsqcurvefit(g, [1000 .5 7500], T, g([1000 .5 5000],T), [], [], o);", "max(abs(x - [1000 .5 5000])) < 1e-3"],
    // (every output is of the point returned, here with a bound that holds b(4) = 400; firstorderopt has each derivative times
    // the distance to the bound it points to, so that one, -4.4, counts 0)
    ["[x,rn,r,k,u,l,J] = lsqcurvefit(f, [100 1 4 0], T, f([100 2 5 500],T), [0 0 0 0], [1e3 9 9 400], o); G = 2*J'*r(:); V = (G>0).*x' + (G<0).*([1e3 9 9 400]-x)';",
      "x(4) == 400 && isequal(r, f(x,T)-f([100 2 5 500],T)) && abs(rn - sum(r.^2)) <= 1e-12*rn && l.upper(4) > 0 && all(l.lower == 0) && abs(l.upper(4) + 2*J(:,4)'*r(:)) <= 1e-9*l.upper(4) && max(abs(J(:,1) - (f(x+[1 0 0 0],T)-f(x,T))')) < 1e-5 && u.firstorderopt < 1 && abs(u.firstorderopt - max(abs(G.*V))) <= 1e-12"],
  ]);
});

test("fminunc: a steep start, a region of NaN and a tiny scale reach the minimum", () => {
  checks([
    // (139.56 with exit flag 1, 2.8 and 0 before)
    [`${OFF} [x,f,k] = fminunc(@(r) 4*(r^-12-r^-6), .9, o);`, "abs(x - 2^(1/6)) < 1e-5 && abs(f + 1) < 1e-9 && k == 1"],
    ["x = fminunc(@(x) x-log(max(x,0))+0/(x>0), 10, o);", "abs(x - 1) < 1e-5"],
    // (forward differences of width sqrt(eps) move this minimum, 3e-8, by half of it)
    ["[x,f] = fminunc(@(x) (1e8*x-3)^2, 0, o);", "abs(x - 3e-8) < 1e-8 && f < 1"],
    // (a function that gives its own gradient is always asked for both)
    ["g = optimoptions('fminunc','SpecifyObjectiveGradient',true,'Display','off'); [x,f,k] = fminunc(@(x) deal((x-3)^2/2,x-3), 0, g);", "isequal([x f k], [3 0 1])"],
  ]);
});
