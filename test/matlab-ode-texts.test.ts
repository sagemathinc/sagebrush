import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// What the differential equation solvers of the algorithm packs say when something is wrong (bvp4c and its helpers, dde23,
// ddeset, ode113, ode15i, ode23tb, decic, and expmv).  MathWorks' pages show no error, warning or identifier for them, so
// the texts are Sagebrush's own and have no identifier.  The exceptions are the identifiers of odearguments' checks that
// MATLAB printed for ode45, ode23 and ode15s (test/matlab-error-ids.test.ts, test/matlab-ode-stiff.test.ts).

const cli = join(__dirname, "..", "src", "cli.js");

function run(src: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-ode-texts-"));
  writeFileSync(join(dir, "main.m"), src);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd().split("\n");
}

// [statement, "identifier|message" of its error]
const ERRORS: [string, string][] = [
  ["bvp4c(@(x,y) 0, @(a,b) a-b-1, bvpinit([0 1], 1))",
    "|bvp4c: no solution was found: the linear system for the next approximation has no single solution. The boundary conditions may not determine the solution, or another guess may help."],
  ["bvp4c(@(x,y) NaN, @(a,b) a, bvpinit([0 1], 1))",
    "|bvp4c: the ODE function, the boundary conditions or their derivatives are not finite where the collocation equations need them."],
  ["bvpset('Bogus', 1)", "|bvpset: unrecognized property name 'Bogus'."],
  ["bvpget(bvpset(), 'Bogus')", "|bvpget: unrecognized property name 'Bogus'."],
  ["ddeset('RelTol', -1)", "|ddeset: RelTol must be a positive scalar."],
  ["ddeset('AbsTol', -1)", "|ddeset: AbsTol must be a positive scalar or vector."],
  ["dde23(@(t,y,Z) y, 1, 1)", "|Not enough input arguments."],
  ["dde23(@(t,y,Z) y, 1, 1, [0 1], [], 1)", "|Too many input arguments."],
  ["ode113(@(t,y) y, [0 1])", "|Not enough input arguments."],
  ["ode113(@(t,y) y, [0 1], 1, [], 1)", "|Too many input arguments."],
  ["ode113(@(t,y) [1 2], [0 1], [1 2])", "|ode113: the ODE function must return a column vector."],
  ["ode15i(@(t,y,yp) yp, [0 1], 1)", "|Not enough input arguments."],
  ["ode15i(@(t,y,yp) yp, [0 1], 1, 0, [], 1)", "|Too many input arguments."],
  ["ode15i(@(t,y,yp) yp, [0 1 .5], 1, 0)",
    "MATLAB:odearguments:TspanNotMonotonic|ode15i: the entries of tspan must be strictly increasing or strictly decreasing."],
  ["decic(@(t,y,yp) yp, 0, 1, 1, 0)", "|Not enough input arguments."],
  ["decic(@(t,y,yp) yp, 0, 1, 1, 0, 0, [], 1)", "|Too many input arguments."],
  ["ode23tb(@(t,y) [y(2); y(1)-t], [0 1], [0; 1], odeset('Mass', [1 0; 0 0]))",
    "|ode23tb: the algebraic equations do not determine the components without a derivative (an index of 2 or more), which this method can't solve."],
  ["expmv(1)", "|Not enough input arguments."],
  ["expmv(1, 1, 1, 1)", "|Too many input arguments."],
  ["expmv(ones(2,3), [1;1])", "|expmv: A must be a square matrix."],
];

test("the errors of the packs' differential equation solvers are Sagebrush's own words, with no identifier that no page and no run shows", () => {
  const got = run(ERRORS.map(([s]) => `try, r = ${s}; disp('no error'); catch e, fprintf('%s|%s\\n', e.identifier, e.message); end`).join("\n"));
  assert.deepEqual(got, ERRORS.map(([, e]) => e));
});

test("the warnings of bvp4c and ode15i have no identifier", () => {
  const got = run([
    "warning('off', 'all');",
    "lastwarn(''); s = bvp4c(@(x,y) [y(2); 1e4*y(1)], @(a,b) [a(1)-1; b(1)-1], bvpinit(linspace(0,1,5), [1;0]), bvpset('Nmax', 10));",
    "[m, id] = lastwarn; fprintf('%d %d [%s]\\n', startsWith(m, 'bvp4c: the tolerances cannot be met with the 10 mesh points that Nmax allows'), numel(s.x) <= 10, id);",
    "lastwarn(''); [t, y] = ode15i(@(t,y,yp) yp-y^2, [0 2], 1, 1);",
    "[m, id] = lastwarn; fprintf('%d %d [%s]\\n', startsWith(m, 'ode15i: at t = '), abs(t(end)-1) < 1e-2, id);",
  ].join("\n"));
  assert.deepEqual(got, ["1 1 []", "1 1 []"]);
});

test("bvpinit's and bvp4c's structures have the fields the pages name, and bvp4c's report is its page's", () => {
  const got = run([
    "g = bvpinit([0 1], [0 1], 3); disp(strjoin(fieldnames(g)', ',')); disp(strjoin(fieldnames(bvpinit([0 1], 1))', ','));",
    "s = bvp4c(@(x,y) [y(2); 0], @(a,b) [a(1); b(1)-1], bvpinit([0 1], [0 1]), bvpset('Stats', 'on'));",
    "disp(strjoin(fieldnames(s)', ',')); disp(strjoin(fieldnames(s.stats)', ','));",
    "disp(s.stats.meshpoints == numel(s.x))",
  ].join("\n"));
  assert.deepEqual(got.map((l) => l.trimEnd().replace(/\d+ (calls|points)/, "N $1").replace(/is +\S+e\S+\.$/, "is R.")), [
    "x,y,parameters", "x,y",
    "The solution was obtained on a mesh of N points.", "The maximum residual is R.",
    "There were N calls to the ODE function.", "There were N calls to the BC function.",
    "solver,x,y,yp,stats", "meshpoints,maxresidual,odecalls,bccalls", "   1",
  ]);
});
