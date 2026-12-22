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
  checks([["warning('off','all'); lastwarn(''); [t,y] = ode45(@(t,y) NaN, [0 1], 1);", "isequal(y, 1) && contains(lastwarn, 'step size fell below')"]]);
});

test("quadgk's error bound covers the rounding of a single result", () => {
  checks([["[q,e] = quadgk(@(x) x.^2, single(0), 1, 'AbsTol', 1e-12, 'RelTol', 0);", "isa(q,'single') && e >= 9.9341e-9 && e < 1e-8"]]);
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
