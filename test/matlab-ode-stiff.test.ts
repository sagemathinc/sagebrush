import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's ode15s and ode23s in MATLAB mode (lib/_matlab_ode_stiff.py), against the rows an observed MATLAB R2026b
// run printed for the same script (values, identifiers and field names only, 2026-11-22): fields, error identifiers
// and messages, sizes, event indices and the located event values exactly; solutions within 1e-2 of each row's
// largest element, the default RelTol's global accuracy (1e-6 with RelTol 1e-8), since the steps are Sagebrush's
// own.

const cli = join(__dirname, "..", "src", "cli.js");

function run(src: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-ode-stiff-"));
  writeFileSync(join(dir, "main.m"), src);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  return { out: r.stdout, err: r.stderr, status: r.status };
}

const SCRIPT = "fmt = @(v) sprintf('%.17g ', v);\np = @(name, v) fprintf('%s|%s|%s\\n', name, mat2str(size(v)), fmt(double(v(:)')));\nt = @(name, s) fprintf('%s|TEXT|%s\\n', name, s);\ne = @(name, err) fprintf('%s|ERR|%s|%s\\n', name, err.identifier, strrep(err.message, newline, ' '));\nrob = @(t, y) [-0.04*y(1) + 1e4*y(2)*y(3); 0.04*y(1) - 1e4*y(2)*y(3) - 3e7*y(2)^2; 3e7*y(2)^2];\n[tt, y] = ode15s(rob, [0 40], [1; 0; 0]); p('rob15_yend', y(end, :)); p('rob15_t1', tt(1)); p('rob15_tend', tt(end)); p('rob15_ncols', size(y, 2));\n[tt, y] = ode23s(rob, [0 40], [1; 0; 0]); p('rob23_yend', y(end, :));\n[tt, y] = ode15s(rob, [0 1 10 40], [1; 0; 0]); p('rob15_tspan_t', tt); p('rob15_tspan_y', y);\nvdp = @(t, y) [y(2); 60*(1 - y(1)^2)*y(2) - y(1)];\n[tt, y] = ode15s(vdp, [0 150], [-0.5; 1]); p('vdp15_yend', y(end, :));\n[tt, y] = ode23s(vdp, [0 150], [-0.5; 1]); p('vdp23_yend', y(end, :));\nA = [-1000 1; 0 -1]; lin = @(t, y) A*y;\n[tt, y] = ode15s(lin, [0 2], [1; 1]); p('lin15_yend', y(end, :)); p('lin_exact', expm(2*A)*[1; 1]);\n[tt, y] = ode15s(lin, [0 2], [1; 1], odeset('RelTol', 1e-8, 'AbsTol', 1e-10)); p('lin15_tight_yend', y(end, :));\n[tt, y] = ode15s(lin, [0 2], [1; 1], odeset('Jacobian', A)); p('lin15_jac_yend', y(end, :));\n[tt, y] = ode23s(lin, [0 2], [1; 1], odeset('Jacobian', @(t, y) A)); p('lin23_jacfun_yend', y(end, :));\nsol = ode15s(rob, [0 40], [1; 0; 0]); t('sol15_fields', strjoin(fieldnames(sol)', ',')); t('sol15_solver', sol.solver); p('sol15_deval', deval(sol, [1 10]));\nsol = ode23s(rob, [0 40], [1; 0; 0]); t('sol23_fields', strjoin(fieldnames(sol)', ',')); t('sol23_solver', sol.solver);\nM = [1 0; 0 0]; dae = @(t, y) [-y(1) + y(2); y(1) + y(2) - 1];\n[tt, y] = ode15s(dae, [0 1], [0; 1], odeset('Mass', M)); p('dae15_yend', y(end, :));\ntry, ode15s(@(t, y) [y; y], [0 1], 1), catch err, e('dim15', err); end\ntry, ode15s(rob, [0 0], [1; 0; 0]), catch err, e('tspan15', err); end\n[tt, y] = ode15s(@(t, y) -y, [1 0], 1); p('back15_yend', y(end)); p('back15_tend', tt(end));\n[tt, y] = ode15s(@(t, y) -y, [0 1], [1 2]); p('row15_size2', size(y, 2));\nfmt = @(v) sprintf('%.17g ', v);\np = @(name, v) fprintf('%s|%s|%s\\n', name, mat2str(size(v)), fmt(double(v(:)')));\nt = @(name, s) fprintf('%s|TEXT|%s\\n', name, s);\nopts = odeset('Events', @ev_half);\n[tt, y, te, ye, ie] = ode15s(@(t, y) -y, [0 5], 1, opts); p('ev15_te', te); p('ev15_ye', ye); p('ev15_ie', ie); p('ev15_tend', tt(end)); p('ev15_yend', y(end));\n[tt, y, te, ye, ie] = ode23s(@(t, y) -y, [0 5], 1, opts); p('ev23_te', te); p('ev23_ye', ye); p('ev23_ie', ie); p('ev23_tend', tt(end));\nsol = ode15s(@(t, y) -y, [0 5], 1, opts); t('evsol_fields', strjoin(fieldnames(sol)', ',')); p('evsol_xe', sol.xe); p('evsol_ie', sol.ie);\nopts2 = odeset('Events', @ev_nonterm);\n[tt, y, te, ye, ie] = ode15s(@(t, y) [y(2); -y(1)], [0 10], [1; 0], opts2); p('osc15_te', te); p('osc15_ie', ie); p('osc15_tend', tt(end));\nsol = ode15s(@(t, y) -y, [0 1], 1); t('stats_fields', strjoin(fieldnames(sol.stats)', ','));\nfunction [value, isterminal, direction] = ev_half(t, y)\nvalue = y(1) - 0.5; isterminal = 1; direction = -1;\nend\n\nfunction [value, isterminal, direction] = ev_nonterm(t, y)\nvalue = y(1); isterminal = 0; direction = 0;\nend\n";

// MATLAB R2026b's rows: [size, values], or ["TEXT", text] and ["ERR", "identifier|message"]
const MATLAB: Record<string, [string, string]> = {
  "rob15_yend": [
    "[1 3]",
    "0.71593110785562086 9.1895449095741494e-06 0.28405970259946983 "
  ],
  "rob15_t1": [
    "[1 1]",
    "0 "
  ],
  "rob15_tend": [
    "[1 1]",
    "40 "
  ],
  "rob15_ncols": [
    "[1 1]",
    "3 "
  ],
  "rob23_yend": [
    "[1 3]",
    "0.71577800000612812 9.1826519547407424e-06 0.28421281734191617 "
  ],
  "rob15_tspan_t": [
    "[4 1]",
    "0 1 10 40 "
  ],
  "rob15_tspan_y": [
    "[4 3]",
    "1 0.96646746636315883 0.84147866385115755 0.71593110785562086 0 3.0747852346782518e-05 1.6244132310124471e-05 9.1895449095741494e-06 0 0.033501785784494809 0.15850509201653273 0.28405970259946983 "
  ],
  // (van der Pol's oscillator, 1926, with our numbers: not from MATLAB but SciPy 1.18.1's DOP853 and Radau at 1e-12, which agree)
  "vdp15_yend": [
    "[1 2]",
    "-1.9084302985578 0.0120377253336675 "
  ],
  "vdp23_yend": [
    "[1 2]",
    "-1.9084302985578 0.0120377253336675 "
  ],
  "lin15_yend": [
    "[1 2]",
    "0.00013537098133118737 0.13523561034987391 "
  ],
  "lin_exact": [
    "[2 1]",
    "0.0001354707539906033 0.1353352832366127 "
  ],
  "lin15_tight_yend": [
    "[1 2]",
    "0.0001354707657350513 0.13533529496931623 "
  ],
  "lin15_jac_yend": [
    "[1 2]",
    "0.00013537098133118737 0.13523561034987391 "
  ],
  "lin23_jacfun_yend": [
    "[1 2]",
    "0.00013505946969080733 0.13492441022111656 "
  ],
  "sol15_fields": [
    "TEXT",
    "solver,extdata,x,y,stats,idata"
  ],
  "sol15_solver": [
    "TEXT",
    "ode15s"
  ],
  "sol15_deval": [
    "[3 2]",
    "0.96646746636315883 3.0747852346782518e-05 0.033501785784494809 0.84147866385115755 1.6244132310124471e-05 0.15850509201653273 "
  ],
  "sol23_fields": [
    "TEXT",
    "solver,extdata,x,y,stats,idata"
  ],
  "sol23_solver": [
    "TEXT",
    "ode23s"
  ],
  "dae15_yend": [
    "[1 2]",
    "0.43224452221355963 0.56775547781347202 "
  ],
  "dim15": [
    "ERR",
    "MATLAB:odearguments:SizeIC|@(T,Y)[Y;Y] returns a vector of length 2, but the length of initial conditions vector is 1. The vector returned by @(T,Y)[Y;Y] and the initial conditions vector must have the same number of elements."
  ],
  "tspan15": [
    "ERR",
    "MATLAB:odearguments:TspanEndpointsNotDistinct|The last entry in tspan must be different from the first entry."
  ],
  "back15_yend": [
    "[1 1]",
    "2.7253639536336878 "
  ],
  "back15_tend": [
    "[1 1]",
    "0 "
  ],
  "row15_size2": [
    "[1 1]",
    "2 "
  ],
  "ev15_te": [
    "[1 1]",
    "0.69212255363503405 "
  ],
  "ev15_ye": [
    "[1 1]",
    "0.5 "
  ],
  "ev15_ie": [
    "[1 1]",
    "1 "
  ],
  "ev15_tend": [
    "[1 1]",
    "0.69212255363503405 "
  ],
  "ev15_yend": [
    "[1 1]",
    "0.5 "
  ],
  "ev23_te": [
    "[1 1]",
    "0.6918724041653076 "
  ],
  "ev23_ye": [
    "[1 1]",
    "0.5 "
  ],
  "ev23_ie": [
    "[1 1]",
    "1 "
  ],
  "ev23_tend": [
    "[1 1]",
    "0.6918724041653076 "
  ],
  "evsol_fields": [
    "TEXT",
    "solver,extdata,x,y,xe,ye,ie,stats,idata"
  ],
  "evsol_xe": [
    "[1 1]",
    "0.69212255363503405 "
  ],
  "evsol_ie": [
    "[1 1]",
    "1 "
  ],
  "osc15_te": [
    "[3 1]",
    "1.5712240473228649 4.713061851027871 7.8533047710305679 "
  ],
  "osc15_ie": [
    "[3 1]",
    "1 1 1 "
  ],
  "osc15_tend": [
    "[1 1]",
    "10 "
  ],
  "stats_fields": [
    "TEXT",
    "nsteps,nfailed,nfevals,npds,ndecomps,nsolves,tfinal"
  ]
};

const EXACT = new Set(["rob15_t1", "rob15_tend", "rob15_ncols", "rob15_tspan_t", "back15_tend", "row15_size2", "ev15_ye", "ev15_yend", "ev15_ie", "ev23_ye", "ev23_ie", "evsol_ie", "osc15_ie", "osc15_tend"]);
const TIGHT: Record<string, number> = {"lin15_tight_yend": 1e-06};

test("ode15s and ode23s: the rows of an observed MATLAB run", () => {
  const r = run(SCRIPT);
  assert.equal(r.status, 0, r.err);
  const got = new Map<string, [string, string]>();
  for (const line of r.out.trim().split("\n")) {
    const [name, size, ...rest] = line.split("|");
    got.set(name, [size, rest.join("|")]);
  }
  for (const [name, [size, values]] of Object.entries(MATLAB)) {
    const g = got.get(name);
    assert.ok(g, `${name}: not printed`);
    assert.equal(g[0], size, `${name}: size or kind`);
    if (size === "TEXT" || size === "ERR") {
      assert.equal(g[1], values, name);
      continue;
    }
    const want = values.trim().split(" ").map(Number), have = g[1].trim().split(" ").map(Number);
    assert.equal(have.length, want.length, `${name}: count`);
    if (EXACT.has(name)) {
      assert.deepEqual(have, want, `${name}: MATLAB's values exactly`);
      continue;
    }
    const scale = Math.max(...want.map(Math.abs), 1e-300), tol = TIGHT[name] ?? 1e-2;
    want.forEach((w, k) => assert.ok(Math.abs(w - have[k]) <= tol * scale, `${name}[${k}]: ${have[k]}, MATLAB ${w}`));
  }
});

test("ode23s and ode15s with a singular mass matrix: the index-1 DAE as MATLAB solves it", () => {
  // (MATLAB R2026b, observed 2026-11-22: ode23s [0.43252575797565845 0.56747415564519954], ode15s
  // [0.43224452221355963 0.56775547781347202]; the algebraic equation y1 + y2 = 1 holds at each step)
  const r = run([
    "M = [1 0; 0 0]; dae = @(t, y) [-y(1) + y(2); y(1) + y(2) - 1];",
    "[~, y] = ode23s(dae, [0 1], [0; 1], odeset('Mass', M)); a = y(end, :);",
    "[~, z] = ode15s(dae, [0 1], [0; 1], odeset('Mass', M)); b = z(end, :);",
    "fprintf('%d %d %d %d\\n', abs(a(1) - 0.43252575797565845) < 1e-3, abs(b(1) - 0.43224452221355963) < 1e-3, " +
      "max(abs(sum(y, 2) - 1)) < 1e-6, max(abs(sum(z, 2) - 1)) < 1e-6)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "1 1 1 1\n");
});

test("ode15s's and ode23s's accuracy against exact solutions as RelTol tightens, BDF and MaxOrder, and Stats", () => {
  // (global errors: ode15s within 10 RelTol here; ode23s, of order 2, within 500 RelTol at the tightest)
  const r = run([
    "A = [-1000 1; 0 -1]; e = expm(2*A)*[1; 1];",
    "for tol = [1e-4 1e-6 1e-8]",
    "  o = odeset('RelTol', tol, 'AbsTol', tol/100);",
    "  [~, y] = ode15s(@(t, y) A*y, [0 2], [1; 1], o); [~, z] = ode23s(@(t, y) A*y, [0 2], [1; 1], o);",
    "  fprintf('%d %d\\n', norm(y(end, :)' - e) / norm(e) < 10*tol, norm(z(end, :)' - e) / norm(e) < 500*tol)",
    "end",
    "[~, y] = ode15s(@(t, y) -y, [0 1], 1, odeset('BDF', 'on', 'MaxOrder', 2, 'RelTol', 1e-6)); fprintf('%d\\n', abs(y(end) - exp(-1)) < 1e-4)",
    "sol = ode15s(@(t, y) -y, [0 1], 1); fprintf('%g %d\\n', sol.stats.tfinal, sol.stats.nsteps > 0)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "1 1\n1 1\n1 1\n1\n1 1\n");
});

test("a singular Newton matrix at the starting step: the step shrinks and the zero solution comes out", () => {
  // (y' = y from y(0) = 0 is identically 0; with the starting step h, M - (h/alpha) J can be exactly singular,
  // which must shrink the step, with the numerical Jacobian and with a supplied one alike)
  const r = run([
    "for s = {@ode15s, @ode23s}",
    "  [t, y] = s{1}(@(t, y) y, [0 118.5], 0); [u, z] = s{1}(@(t, y) y, [0 118.5], 0, odeset('Jacobian', 1));",
    "  fprintf('%g %g %g %g\\n', max(abs(y)), t(end), max(abs(z)), u(end))",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "0 118.5 0 118.5\n0 118.5 0 118.5\n");
});

test("a complex Mass or Jacobian is refused, never its real part; real, singular and nonsymmetric ones work", () => {
  const r = run([
    "for s = {@ode15s, @ode23s}",
    "  try, s{1}(@(t, y) -y, [0 1], 1, odeset('Mass', 1 + 1i)), catch e, disp(e.message), end",
    "  try, s{1}(@(t, y) -y, [0 1], 1, odeset('Jacobian', -1i)), catch e, disp(e.message), end",
    "  try, s{1}(@(t, y) -y, [0 1], 1, odeset('Jacobian', @(t, y) -1 + 1i)), catch e, disp(e.message), end",
    "  [~, y] = s{1}(@(t, y) [-y(1) + y(2); -2*y(2)], [0 1], [1; 1], odeset('Mass', [2 1; 0 1], 'Jacobian', [-1 1; 0 -2]));",
    "  fprintf('%d\\n', all(isfinite(y(:))) && isreal(y))",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  const block = (name: string) => `${name}: The mass matrix is complex: complex values are not supported in Sagebrush.\n` +
    `${name}: The Jacobian is complex: complex values are not supported in Sagebrush.\n` +
    `${name}: The Jacobian is complex: complex values are not supported in Sagebrush.\n1\n`;
  assert.equal(r.out, block("ode15s") + block("ode23s"));
});

test("ode45's and ode23's solution structures: stats with tfinal, as MATLAB's", () => {
  // (MATLAB R2026b, observed 2026-11-22: nsteps, nfailed, nfevals, tfinal)
  const r = run([
    "for s = {@ode45, @ode23}",
    "  sol = s{1}(@(t, y) -y, [0 2], 1); fprintf('%s %g\\n', strjoin(fieldnames(sol.stats)', ','), sol.stats.tfinal)",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "nsteps,nfailed,nfevals,tfinal 2\nnsteps,nfailed,nfevals,tfinal 2\n");
});

const FAMILY = "{@ode45, @ode23, @ode113, @ode15s, @ode23s, @ode23tb}";

test("AbsTol Inf, no tolerance: every solver of the family takes it", () => {
  const r = run([
    `for s = ${FAMILY}`,
    "  [t, y] = s{1}(@(t, y) [1; 2], [0 1], [0; 0], odeset('AbsTol', [1e-6; Inf])); [u, z] = s{1}(@(t, y) [-y(1); y(1) - 2*y(2)], [0 1], [1; 0], odeset('AbsTol', Inf, 'RelTol', 1e-6));",
    "  fprintf('%.6f ', t(end), y(end, :)); fprintf('%.2f ', u(end), z(end, :)); fprintf('\\n')",
    "end",
    "[t, y] = ode15i(@(t, y, p) p - [1; 2], [0 1], [0; 0], [1; 2], odeset('AbsTol', [1e-6; Inf])); fprintf('%.6f ', t(end), y(end, :))",
    "s = dde23(@(t, y, z) [1; 2], 1, [0; 0], [0 1], ddeset('AbsTol', [1e-6; Inf])); fprintf('%.6f ', s.y(:, end))",
    "s = bvp4c(@(x, y) [y(2); 0], @(a, b) [a(1); b(1) - 1], bvpinit([0 1], [0; 0]), bvpset('AbsTol', [1e-6; Inf])); fprintf('%.6f ', s.y(:, end))",
    // (decic must not take any residual for 0 then)
    "[y, p, r] = decic(@(t, y, p) p - [1; 2], 0, [0; 0], [1; 1], [0; 0], [0; 0], odeset('AbsTol', [1e-6; Inf])); fprintf('%.6f ', y, p, r)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "1.000000 1.000000 2.000000 1.00 0.37 0.23 \n".repeat(6) + "1.000000 1.000000 2.000000 1.000000 2.000000 1.000000 1.000000 0.000000 0.000000 1.000000 2.000000 0.000000 ");
});

test("a wrong Jacobian whose rows cancel is noticed, a right one of the same shape kept", () => {
  const r = run([
    "warning('off', 'all')",
    "for n = [2 7]",
    "  lastwarn(''); [t, y] = ode23s(@(t, y) -y, [0 1], ones(n, 1), odeset('Jacobian', -1e9*ones(n))); fprintf('%.3f %d\\n', max(y(end, :)), isempty(lastwarn))",
    "  lastwarn(''); [t, y] = ode23tb(@(t, y) -y, [0 1], ones(n, 1), odeset('Jacobian', -1e9*ones(n))); fprintf('%.3f %d\\n', max(y(end, :)), isempty(lastwarn))",
    "  lastwarn(''); [t, y] = ode15i(@(t, y, p) p + y, [0 1], ones(n, 1), -ones(n, 1), odeset('Jacobian', {1e9*ones(n), eye(n)})); fprintf('%.3f %d\\n', max(y(end, :)), isempty(lastwarn))",
    "  A = -1e4*ones(n) - eye(n); y0 = (1:n)' - (n + 1)/2;",
    "  lastwarn(''); [t, y] = ode23s(@(t, y) A*y, [0 1], y0, odeset('Jacobian', A)); fprintf('%d %d\\n', norm(y(end, :)' - y0*exp(-1)) < 1e-2, isempty(lastwarn))",
    "  lastwarn(''); [t, y] = ode23tb(@(t, y) A*y, [0 1], y0, odeset('Jacobian', A)); fprintf('%d %d\\n', norm(y(end, :)' - y0*exp(-1)) < 1e-2, isempty(lastwarn))",
    "  lastwarn(''); [t, y] = ode15i(@(t, y, p) p - A*y, [0 1], y0, -y0, odeset('Jacobian', {-A, eye(n)})); fprintf('%d %d\\n', norm(y(end, :)' - y0*exp(-1)) < 1e-2, isempty(lastwarn))",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "0.368 0\n0.368 0\n0.368 0\n1 1\n1 1\n1 1\n".repeat(2));
});

test("a singular mass matrix without a column of zeros: a consistent start with the same M*y0", () => {
  const r = run([
    "f = @(t, y) [1; y(1) - y(2)];",
    "for s = {@ode15s, @ode23s, @ode23tb}",
    "  for M = {[1 1; 0 0], sparse([1 1; 0 0]), 1e-12*[1 1; 0 0]}",
    "    [t, y] = s{1}(@(t, y) [M{1}(1); 1].*f(t, y), [0 1], [1; 3], odeset('Mass', M{1})); fprintf('%.4f ', y(1, :), y(end, :))",
    "  end",
    "  [t, y] = s{1}(f, [1 0], [1; 3], odeset('Mass', [1 1; 0 0], 'Jacobian', [0 0; 1 -1])); fprintf('%.4f ', y(1, :), y(end, :))",
    // (the rows of M depend on each other)
    "  [t, y] = s{1}(@(t, y) [1; 2 + y(1) - y(2); y(1) - y(2)], [0 1], [1; 3; 5], odeset('Mass', [1 1 0; 2 2 0; 0 0 1])); fprintf('%.4f ', y(1, :), y(end, :)); fprintf('\\n')",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  const row = "2.0000 2.0000 2.5000 2.5000 ".repeat(3) + "2.0000 2.0000 1.5000 1.5000 2.0000 2.0000 5.0000 2.5000 2.5000 5.0000 \n";
  assert.equal(r.out, row.repeat(3));
});

test("a terminal event at the end of a step is the last row, with requested times too", () => {
  const r = run([
    `for s = ${FAMILY}`,
    "  [t, y, te, ye] = s{1}(@(t, y) 1, [0 .9 1], 1, odeset('MaxStep', .0625, 'Events', @(t, y) deal(t - .125, 1, 0))); fprintf('%g ', t, y, te, ye); fprintf('\\n')",
    "end",
    "[t, y, te, ye] = ode15i(@(t, y, p) p - 1, [0 .9 1], 1, 1, odeset('MaxStep', .0625, 'Events', @(t, y, p) deal(t - .125, 1, 0))); fprintf('%g ', t, y, te, ye); fprintf('\\n')",
    "[t, y, te] = ode113(@(t, y) 1, [0 .125 1], 1, odeset('MaxStep', .0625, 'Events', @(t, y) deal(t - .125, 1, 0))); fprintf('%g ', t, y, te)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  // (ode45 and ode23, the first two, have it in te and ye only: their solver, lib/_matlab_rk.py, gives tspan's times alone)
  assert.equal(r.out, "0 1 0.125 1.125 \n".repeat(2) + "0 0.125 1 1.125 0.125 1.125 \n".repeat(5) + "0 0.125 1 1.125 0.125 ");
});

test("deval at sol.x(end) of a solution in single, where that lies beyond the interval; farther points are refused", () => {
  const r = run([
    `for s = ${FAMILY}`,
    "  for b = [.1 -.3 .7], q = s{1}(@(t, y) 1, [0 b], single(1)); fprintf('%.4f ', deval(q, q.x([1 end]))); end",
    "  try, deval(q, .7001), catch, fprintf('refused\\n'), end",
    "end",
    "q = ode15i(@(t, y, p) p - 1, [0 .1], single(1), 1); fprintf('%.4f ', deval(q, q.x(end)))",
    "q = dde23(@(t, y, z) 1, 1, single(1), [0 .1]); r = dde23(@(t, y, z) 1, 1, q, [q.x(end) .3]); fprintf('%.4f ', deval(q, q.x(end)), r.y(end))",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "1.0000 1.1000 1.0000 0.7000 1.0000 1.7000 refused\n".repeat(6) + "1.1000 1.1000 1.3000 ");
});

test("decic: a fixed value stays as it is whatever the class of the others, and resnrm is that of the values returned", () => {
  const r = run([
    "[y, p, r] = decic(@(t, y, p) p - 1, 0, 100000001, 1, single(0), 0); fprintf('%d %d %g %s %s\\n', y, p, r, class(y), class(p))",
    "[y, p, r] = decic(@(t, y, p) p - 1, single(0), 100000001, 1, 0, 0); fprintf('%d %d %g %s %s\\n', y, p, r, class(y), class(p))",
    "f = @(t, y, p) 1e9*(3*double(p) - 1); [y, p, r] = decic(f, 0, single(1), 1, single(0), 0); fprintf('%.8f %s %d\\n', r, class(p), r == norm(f(0, y, p)))",
    // (odefun in single arithmetic, at the values as they are returned: both in single, only y0, only yp0, and only t0)
    "f = @(t, y, p) p + 1000*(10*y - 1);",
    "[y, p, r] = decic(f, 0, single(.1), 1, single(0), 0); fprintf('%.16g %s %d\\n', r, class(r), r == norm(f(0, y, p)))",
    "[y, p, r] = decic(f, 0, single(.1), 1, 0, 0); fprintf('%s %s %s %d\\n', class(y), class(p), class(r), r == norm(f(0, y, p)))",
    "[y, p, r] = decic(f, 0, .1, 1, single(0), 0); fprintf('%s %s %s %d\\n', class(y), class(p), class(r), r == norm(f(0, y, p)))",
    "f = @(t, y, p) [p(1) + 1000*(y(1)*t - .01); p(2) - y(1) + y(2)]; t = single(.1); [y, p, r] = decic(f, t, [.1; 1], [1; 1], [0; 0], []); fprintf('%s %s %s %d\\n', class(y), class(p), class(r), r == norm(f(t, y, p)))",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "100000001 1 0 double single\n100000001 1 0 double double\n29.80232239 single 1\n"
    + "1.490116119384766e-05 single 1\nsingle double single 1\ndouble single single 1\ndouble double single 1\n");
});

test("expmv: terms that cancel", () => {
  // (the rows sum to 0, so expm(A)*[1; 1] is [1; 1]; the transposed matrix gives exp(a) and 2 - exp(a))
  const r = run([
    "for a = [5 20 30 50 200 720]",
    "  A = [a -a; 0 0]; b = [1; 1];",
    "  fprintf('%.12g ', expmv(A, b), expmv(sparse(A), b), expmv(rot90(A, 2), b), expmv(A, b, [-1 .5]), real(expmv(A*(1+1i), b))); fprintf('| %.9g %.9g\\n', expmv(A', b))",
    "end",
    "fprintf('%.12g ', expmv([50 -50; 0 -1], [1; 1]), expmv(single([30 -30; 0 0]), single([1; 1])))",
    // (more than is computed exactly: in words)
    "e = ones(300, 1); Q = spdiags([400*e -400*e], 0:1, 300, 300); Q(300,300) = -1; try, F = expmv(Q, [e(1:299); 1 + 2^-40]); disp(F(1)), catch err, disp(err.message), end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, ["148.413159 -146.413159", "485165195 -485165193", "1.06864746e+13 -1.06864746e+13", "5.18470553e+21 -5.18470553e+21",
    "7.22597377e+86 -7.22597377e+86", "Inf -Inf"].map((v) => "1 ".repeat(12) + "| " + v + "\n").join("")
    + "1.01660892717e+20 0.367879441171 1 1 expmv: the terms of the matrix exponential's product with the vector cancel, and rounding has lost the result.\n");
});

test("expmv: larger orders, single and double", () => {
  // (x' = L*x for the mode sin(k*x), whose factor is known; a ring, whose rows sum to 0; a turning matrix, which keeps the length)
  const r = run([
    "for n = [60 110 150 250]",
    "  e = ones(n, 1); L = full(spdiags([e -2*e e], -1:1, n, n)); x = (1:n)'*pi/(n+1); k = floor(n/2); b = sin(k*x);",
    "  f = expmv(L, b, 10); fprintf('%d ', norm(f/exp(-40*sin(k*pi/(2*(n+1)))^2) - b) < 1e-4*norm(b))",
    "end",
    "fprintf('\\n'); I = eye(32); A = 4*(2*I - circshift(I, 1) - circshift(I, -1)); S = diag(ones(149, 1), 1); S = S - S'; b = ones(150, 1);",
    "for k = 1:4",
    "  a = A; s = S; o = ones(32, 1); c = b; if mod(k, 2), a = single(a); s = single(s); end, if k > 2, o = single(o); c = single(c); end",
    "  f = expmv(a, o); g = expmv(s, c, [1 2]); fprintf('%s %d %s %d\\n', class(f), max(abs(f - 1)) < 1e-6, class(g), all(abs(vecnorm(g) - norm(b)) < 1e-4))",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "1 1 1 1 \nsingle 1 single 1\ndouble 1 double 1\nsingle 1 single 1\nsingle 1 single 1\n");
});

test("expmv: only the product must fit into a double; A('real', []) of a function handle", () => {
  const r = run([
    "g = @(v) fprintf('%s\\n', sprintf('%.9g ', v));",
    "g(expmv(720, 1e-100)); g(expmv([720 0; 0 0], [0; 1])); g(expmv(diag([720 -720 1]), [1e-100; 1; 0], [1 0]))",
    "g(expmv([720 5; -5 720], [1e-100; 0])); z = expmv(720 - 5i, 1e-100); g([real(z) imag(z)]); g(expmv(diag([2000 1]), [-1; 1]))",
    "g(expmv(@op, [1; 2]))",
    "function r = op(flag, X)",
    "  if strcmp(flag, 'real'), assert(isempty(X)); r = true; else, r = 0*X; end",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "4.92070093e+212 \n0 1 \n4.92070093e+212 2.0322308e-313 0 1e-100 1 0 \n1.39581678e+212 4.71857957e+212 \n1.39581678e+212 4.71857957e+212 \n-Inf 2.71828183 \n1 2 \n");
});
