import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's optimoptions, fsolve, fminunc, lsqcurvefit and linprog in MATLAB mode (lib/_matlab_optim.py), against
// the rows an observed MATLAB R2026b run printed for the same script (values, identifiers and display text only,
// 2026-11-22): exit flags, sizes, field names, error identifiers and messages and the default display texts
// exactly; solutions within 1e-5 (relative, or absolute below 1), the solvers' tolerances, since the iterates are
// Sagebrush's own.

const cli = join(__dirname, "..", "src", "cli.js");

function run(src: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-optim-"));
  writeFileSync(join(dir, "main.m"), src);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  return { out: r.stdout, err: r.stderr, status: r.status };
}

// (the probe without its evalc rows: MATLAB mode has no evalc; the displays are checked below as printed)
const SCRIPT = [
  "fmt = @(v) sprintf('%.17g ', v);",
  "p = @(name, v) fprintf('%s|%s|%s\\n', name, mat2str(size(v)), fmt(double(v(:)')));",
  "t = @(name, s) fprintf('%s|TEXT|%s\\n', name, strrep(strrep(s, newline, '\\n'), '|', '/'));",
  "e = @(name, err) fprintf('%s|ERR|%s|%s\\n', name, err.identifier, strrep(err.message, newline, ' '));",
  "f1 = @(x) [x(1)^2 + x(2)^2 - 4; x(1) - x(2)];",
  "try, [x, fval, flag] = fsolve(f1, [1; 1], optimoptions('fsolve', 'Display', 'off')); catch err_, fprintf('line8|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, p('fs1_x', x); p('fs1_fval', fval); p('fs1_flag', flag); catch err_, fprintf('line9|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag, out] = fsolve(@(x) exp(x) - 2, 0, optimoptions('fsolve', 'Display', 'off')); p('fs2_x', x); p('fs2_flag', flag); t('fs2_out_fields', strjoin(fieldnames(out)', ',')); catch err_, fprintf('line11|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, ~, flag] = fsolve(@(x) x.^2 + 1, 1, optimoptions('fsolve', 'Display', 'off')); p('fs3_noroot_flag', flag); catch err_, fprintf('line12|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, ~, flag] = fsolve(@(x) [x(1) + x(2) - 3; x(1) - x(2) - 1], [0 0], optimset('Display', 'off')); p('fs4_row_x', x); p('fs4_flag', flag); catch err_, fprintf('line13|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, fsolve(@(x) x, 'a'), catch err, e('fs_badx0', err); end",
  "try, fsolve(1, 0), catch err, e('fs_badfun', err); end",
  "rosen = @(x) 100*(x(2) - x(1)^2)^2 + (1 - x(1))^2;",
  "try, [x, fval, flag] = fminunc(rosen, [-1.2; 1], optimoptions('fminunc', 'Display', 'off')); p('fu1_x', x); p('fu1_fval', fval); p('fu1_flag', flag); catch err_, fprintf('line18|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag, out, g] = fminunc(@(x) sum((x - [1 2 3]).^2), [0 0 0], optimoptions('fminunc', 'Display', 'off')); p('fu2_x', x); p('fu2_g', g); p('fu2_flag', flag); t('fu2_out_fields', strjoin(fieldnames(out)', ',')); catch err_, fprintf('line20|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag, out, g, H] = fminunc(@(x) x'*[2 1; 1 3]*x/2 - [1 1]*x, [0; 0], optimoptions('fminunc', 'Display', 'off')); p('fu3_x', x); p('fu3_H', H); catch err_, fprintf('line21|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "fg = @(x) deal(sum(x.^2), 2*x);",
  "try, [x, ~, flag] = fminunc(fg, [3; -4], optimoptions('fminunc', 'Display', 'off', 'SpecifyObjectiveGradient', true)); p('fu4_grad_x', x); p('fu4_flag', flag); catch err_, fprintf('line23|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, fminunc(@(x) [x; x], 1, optimoptions('fminunc', 'Display', 'off')), catch err, e('fu_vecobj', err); end",
  "xd = (0:0.5:4)'; yd = 3*exp(-0.7*xd) + 0.5;",
  "model = @(c, x) c(1)*exp(-c(2)*x) + c(3);",
  "try, [c, resnorm, residual, flag] = lsqcurvefit(model, [1 1 0], xd, yd, [], [], optimoptions('lsqcurvefit', 'Display', 'off')); catch err_, fprintf('line28|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, p('lc1_c', c); p('lc1_resnorm', resnorm); p('lc1_residual_size', size(residual)); p('lc1_flag', flag); catch err_, fprintf('line29|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [c, resnorm, ~, flag] = lsqcurvefit(model, [1 1 0], xd, yd, [0 0 0], [2 2 2], optimoptions('lsqcurvefit', 'Display', 'off')); p('lc2_bounded_c', c); p('lc2_flag', flag); catch err_, fprintf('line31|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [c, ~, ~, ~, out] = lsqcurvefit(@(c, x) c(1) + c(2)*x, [0; 0], [1; 2; 3], [2; 4; 6], [], [], optimoptions('lsqcurvefit', 'Display', 'off')); p('lc3_lin_c', c); t('lc3_out_fields', strjoin(fieldnames(out)', ',')); catch err_, fprintf('line32|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, lsqcurvefit(model, [1 1 0], xd, yd(1:3)), catch err, e('lc_sizes', err); end",
  "f = [-1; -2]; A = [1 1; 1 -1; -1 2]; b = [4; 2; 4];",
  "try, [x, fval, flag] = linprog(f, A, b, [], [], [0; 0], [], optimoptions('linprog', 'Display', 'off')); p('lp1_x', x); p('lp1_fval', fval); p('lp1_flag', flag); catch err_, fprintf('line36|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag, out, lambda] = linprog(f, A, b, [], [], [0; 0], [], optimoptions('linprog', 'Display', 'off')); p('lp2_ineqlin', lambda.ineqlin); p('lp2_lower', lambda.lower); t('lp2_out_fields', strjoin(fieldnames(out)', ',')); t('lp2_lambda_fields', strjoin(fieldnames(lambda)', ',')); catch err_, fprintf('line38|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag] = linprog([1 1], [], [], [1 2], 4, [0 0], [], optimoptions('linprog', 'Display', 'off')); p('lp3_eq_x', x); p('lp3_flag', flag); catch err_, fprintf('line39|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag] = linprog([-1; -1], [1 -1], 1, [], [], [0; 0], [], optimoptions('linprog', 'Display', 'off')); p('lp4_unbounded_flag', flag); p('lp4_x_size', size(x)); catch err_, fprintf('line40|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag] = linprog([1; 1], [1 1; -1 -1], [1; -3], [], [], [], [], optimoptions('linprog', 'Display', 'off')); p('lp5_infeasible_flag', flag); p('lp5_x_size', size(x)); catch err_, fprintf('line41|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, [x, fval, flag] = linprog([1; 2; 3], [], [], [1 1 1], 1, [0; 0; 0], [1; 1; 1], optimoptions('linprog', 'Display', 'off')); p('lp6_box_x', x); catch err_, fprintf('line42|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, linprog([1; 2], [1 2 3], 1), catch err, e('lp_sizes', err); end",
  "try, o = optimoptions('fsolve', 'TolFun', 1e-10); t('opt_fsolve_class', class(o)); p('opt_fsolve_ftol', o.FunctionTolerance); catch err_, fprintf('line45|ERR|%s|%s\\n', err_.identifier, strrep(err_.message, newline, ' ')); end",
  "try, optimoptions('fsolve', 'NoSuchOption', 1), catch err, e('opt_bad', err); end"
].join("\n");

// MATLAB R2026b's rows: [size, values], or ["TEXT", text] and ["ERR", "identifier|message"]
const MATLAB: Record<string, [string, string]> = {
  "fs1_x": [
    "[2 1]",
    "1.4142135623747034 1.4142135623747034 "
  ],
  "fs1_fval": [
    "[2 1]",
    "9.0984997314080829e-12 0 "
  ],
  "fs1_flag": [
    "[1 1]",
    "1 "
  ],
  "fs2_x": [
    "[1 1]",
    "0.69314718056002622 "
  ],
  "fs2_flag": [
    "[1 1]",
    "1 "
  ],
  "fs2_out_fields": [
    "TEXT",
    "iterations,funcCount,algorithm,firstorderopt,message"
  ],
  "fs3_noroot_flag": [
    "[1 1]",
    "-2 "
  ],
  "fs4_row_x": [
    "[1 2]",
    "1.9999999999999996 0.99999999999999978 "
  ],
  "fs4_flag": [
    "[1 1]",
    "1 "
  ],
  "fs_badx0": [
    "ERR",
    "optim:fsolve:NonDoubleInput|FSOLVE requires the following inputs to be of data type double: 'X0'."
  ],
  "fs_badfun": [
    "ERR",
    "MATLAB:fcnchk:invalidFunctionSpecifier|FUN must be a function, a valid character vector expression, or an inline function object."
  ],
  "fu1_x": [
    "[2 1]",
    "0.99999468915391021 0.9999894144697562 "
  ],
  "fu1_fval": [
    "[1 1]",
    "2.8335650838680855e-11 "
  ],
  "fu1_flag": [
    "[1 1]",
    "1 "
  ],
  "fu2_x": [
    "[1 3]",
    "1.0000000596046461 2.0000000298023233 3.0000000000000009 "
  ],
  "fu2_g": [
    "[3 1]",
    "1.341104542973424e-07 8.9406969383531921e-08 4.4703485357899795e-08 "
  ],
  "fu2_flag": [
    "[1 1]",
    "1 "
  ],
  "fu2_out_fields": [
    "TEXT",
    "iterations,funcCount,stepsize,lssteplength,firstorderopt,algorithm,message"
  ],
  "fu3_x": [
    "[2 1]",
    "0.4000000007523572 0.1999999896549447 "
  ],
  "fu3_H": [
    "[2 2]",
    "1.9999999962747097 1 1 3 "
  ],
  "fu4_grad_x": [
    "[2 1]",
    "0 8.8817841970012523e-16 "
  ],
  "fu4_flag": [
    "[1 1]",
    "1 "
  ],
  "fu_vecobj": [
    "ERR",
    "optimlib:fmincon:NonScalarObj|Supplied objective function must return a scalar value."
  ],
  "lc1_c": [
    "[1 3]",
    "2.9999999999988129 0.69999999999968099 0.50000000000110423 "
  ],
  "lc1_resnorm": [
    "[1 1]",
    "1.1128580770766117e-23 "
  ],
  "lc1_residual_size": [
    "[1 2]",
    "9 1 "
  ],
  "lc1_flag": [
    "[1 1]",
    "1 "
  ],
  "lc2_bounded_c": [
    "[1 3]",
    "1.9999999913948252 0.87831699833261201 0.96713595664363261 "
  ],
  "lc2_flag": [
    "[1 1]",
    "3 "
  ],
  "lc3_lin_c": [
    "[2 1]",
    "-1.7166135419079635e-14 2.000000000000008 "
  ],
  "lc3_out_fields": [
    "TEXT",
    "firstorderopt,iterations,funcCount,cgiterations,algorithm,stepsize,message,bestfeasible,constrviolation"
  ],
  "lc_sizes": [
    "ERR",
    "optimlib:lsqcurvefit:YdataSizeMismatchFunVal|Function value and YDATA sizes are not equal."
  ],
  "lp1_x": [
    "[2 1]",
    "1.3333333333333333 2.666666666666667 "
  ],
  "lp1_fval": [
    "[1 1]",
    "-6.666666666666667 "
  ],
  "lp1_flag": [
    "[1 1]",
    "1 "
  ],
  "lp2_ineqlin": [
    "[3 1]",
    "1.3333333333333335 0 0.33333333333333331 "
  ],
  "lp2_lower": [
    "[2 1]",
    "0 0 "
  ],
  "lp2_out_fields": [
    "TEXT",
    "iterations,constrviolation,message,algorithm,firstorderopt"
  ],
  "lp2_lambda_fields": [
    "TEXT",
    "lower,upper,eqlin,ineqlinLower,ineqlin"
  ],
  "lp3_eq_x": [
    "[2 1]",
    "0 2 "
  ],
  "lp3_flag": [
    "[1 1]",
    "1 "
  ],
  "lp4_unbounded_flag": [
    "[1 1]",
    "-3 "
  ],
  "lp4_x_size": [
    "[1 2]",
    "0 0 "
  ],
  "lp5_infeasible_flag": [
    "[1 1]",
    "-2 "
  ],
  "lp5_x_size": [
    "[1 2]",
    "0 0 "
  ],
  "lp6_box_x": [
    "[3 1]",
    "1 0 0 "
  ],
  "lp_sizes": [
    "ERR",
    "optim:linprog:SizeMismatchColsOfA|The number of columns in A must be the same as the number of elements of f."
  ],
  "opt_fsolve_class": [
    "TEXT",
    "optim.options.Fsolve"
  ],
  "opt_fsolve_ftol": [
    "[1 1]",
    "1e-10 "
  ],
  "opt_bad": [
    "ERR",
    "optimlib:optimoptions:UnmatchedParameter|'NoSuchOption' is not an option for FSOLVE. A list of options can be found on the FSOLVE documentation page."
  ]
};

// (rows compared otherwise: the bounded fit, where MATLAB stops on FunctionTolerance in a flat valley, checked as
// exitflag 3, c(1) held at its bound and a sum of squares no larger than MATLAB's; the quasi-Newton Hessian, an
// approximation, within 1e-6)
const SPECIAL = new Set(["lc2_bounded_c"]);
const LOOSE: Record<string, number> = { fu3_H: 1e-6 };

test("fsolve, fminunc, lsqcurvefit, linprog and optimoptions: the rows of an observed MATLAB run", () => {
  const r = run(SCRIPT);
  assert.equal(r.status, 0, r.err);
  const got = new Map<string, [string, string]>();
  for (const line of r.out.trim().split("\n")) {
    const [name, size, ...rest] = line.split("|");
    got.set(name, [size, rest.join("|")]);
  }
  for (const [name, [size, values]] of Object.entries(MATLAB)) {
    if (SPECIAL.has(name)) continue;
    const g = got.get(name);
    assert.ok(g, `${name}: not printed`);
    assert.equal(g[0], size, `${name}: size or kind`);
    if (size === "TEXT" || size === "ERR") {
      assert.equal(g[1], values, `${name}`);
      continue;
    }
    const want = values.trim().split(" ").map(Number), have = g[1].trim().split(" ").map(Number);
    assert.equal(have.length, want.length, `${name}: count`);
    const tol = LOOSE[name] ?? 1e-5;
    want.forEach((w, k) => assert.ok(Math.abs(w - have[k]) <= tol * Math.max(1, Math.abs(w)), `${name}[${k}]: ${have[k]}, MATLAB ${w}`));
  }
});

test("lsqcurvefit with bounds: exitflag 3, the bound held, a sum of squares no larger than MATLAB's", () => {
  const r = run([
    "xd = (0:0.5:4)'; yd = 3*exp(-0.7*xd) + 0.5; model = @(c, x) c(1)*exp(-c(2)*x) + c(3);",
    "[c, rn, ~, flag] = lsqcurvefit(model, [1 1 0], xd, yd, [0 0 0], [2 2 2], optimoptions('lsqcurvefit', 'Display', 'off'));",
    "cm = [1.9999999913948252 0.87831699833261201 0.96713595664363261];  % (MATLAB R2026b's)",
    "fprintf('%d %d %d %d\\n', flag, c(1) == 2, rn <= sum((model(cm, xd) - yd).^2), max(abs(c - cm)) < 1e-3)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "3 1 1 1\n");
});

test("the default Display 'final' texts, as MATLAB prints them", () => {
  const r = run([
    "x = fsolve(@(x) [x(1)^2 + x(2)^2 - 4; x(1) - x(2)], [1; 1]); disp('==')",
    "x = fminunc(@(x) 100*(x(2) - x(1)^2)^2 + (1 - x(1))^2, [-1.2; 1]); disp('==')",
    "xd = (0:0.5:4)'; yd = 3*exp(-0.7*xd) + 0.5;",
    "c = lsqcurvefit(@(c, x) c(1)*exp(-c(2)*x) + c(3), [1 1 0], xd, yd); disp('==')",
    "x = linprog([-1; -2], [1 1; 1 -1; -1 2], [4; 2; 4]); disp('==')",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.deepEqual(r.out.split("==\n").slice(0, 4), [
  "\nEquation solved.\n\nfsolve completed because the vector of function values is near zero\nas measured by the value of the function tolerance, and\nthe problem appears regular as measured by the gradient.\n\n<stopping criteria details>\n",
  "\nLocal minimum found.\n\nOptimization completed because the size of the gradient is less than\nthe value of the optimality tolerance.\n\n<stopping criteria details>\n",
  "\nLocal minimum found.\n\nOptimization completed because the size of the gradient is less than\nthe value of the optimality tolerance.\n\n<stopping criteria details>\n",
  "\nOptimal solution found.\n\n"
]);
});

test("optimoptions is a value: copies, struct fields and cell elements don't share it", () => {
  const r = run([
    "o = optimoptions('fsolve'); o2 = o; o2.Display = 'off'; disp(o.Display), disp(o2.Display)",
    "o3 = optimoptions(o2, 'MaxIterations', 50); fprintf('%g %g\\n', o3.MaxIterations, o2.MaxIterations)",
    "s.o = o; s.o.Display = 'iter'; disp(o.Display)",
    "c = {o}; c{1}.FunctionTolerance = 1; fprintf('%g\\n', o.FunctionTolerance)",
    "o4 = optimoptions(@fminunc, 'GradObj', 'on'); fprintf('%d %s\\n', o4.SpecifyObjectiveGradient, class(o4))",
    "x = fsolve(@(x) x - 2, 0, optimset('Display', 'off')); fprintf('%g\\n', x)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "final\noff\n50 400\nfinal\n1e-06\n1 optim.options.Fminunc\n2\n");
});

test("linprog with bounds only, no constraint rows: upper-only, lower-only, free (unbounded) and a box", () => {
  // (the optima are unique here: min -x with x <= 2 is x = 2; min x with x >= 0 is 0; min x free is unbounded,
  // exitflag -3 with empty x and fval; the box's multipliers satisfy f - lower + upper = 0)
  const r = run([
    "o = optimoptions('linprog', 'Display', 'off');",
    "[x, f, flag] = linprog(-1, [], [], [], [], [], 2, o); fprintf('%g %g %g\\n', x, f, flag)",
    "[x, f, flag] = linprog(1, [], [], [], [], 0, [], o); fprintf('%g %g %g\\n', x, f, flag)",
    "[x, f, flag] = linprog(1, [], [], [], [], [], [], o); fprintf('%s %s %g\\n', mat2str(size(x)), mat2str(size(f)), flag)",
    "[x, f, flag, ~, lam] = linprog([1; -1], [], [], [], [], [0; -1], [3; 2], o); fprintf('%g ', x, f, flag, lam.lower, lam.upper); fprintf('\\n')",
    // (and MATLAB R2026b's own answers, observed 2026-11-22: upper bounds only with x2 unbounded below is -3 with
    // x = []; a zero objective with no bounds is x = 0; an equality row with free variables can be unbounded.
    // The last row differs from MATLAB on purpose: -1e-13*x <= -1e-13 says x >= 1, and x = 1 is the answer here;
    // MATLAB printed x = 0, which is off by less than its absolute ConstraintTolerance; design/matlab.md)
    "[x, f, flag] = linprog([-1; 1], [], [], [], [], [], [3; 4], o); fprintf('%s %g\\n', mat2str(size(x)), flag)",
    "[x, f, flag] = linprog(0, [], [], [], [], [], [], o); fprintf('%g %g %g\\n', x, f, flag)",
    "[x, f, flag] = linprog([2; -3], [], [], [], [], [-1; -1], [4; 5], o); fprintf('%g %g %g %g\\n', x, f, flag)",
    "[x, f, flag] = linprog([1; 1], [], [], [1 -1], 0, [], [], o); fprintf('%s %g\\n', mat2str(size(x)), flag)",
    "[x, f, flag] = linprog(1, -1e-13, -1e-13, [], [], 0, 2, o); fprintf('%g %g %g\\n', x, f, flag)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "2 -2 1\n0 0 1\n[0 0] [0 0] -3\n0 2 -2 1 1 0 0 1 \n[0 0] -3\n0 0 1\n-1 5 -17 1\n[0 0] -3\n1 1 1\n");
});

test("fmincon: bounds, linear and nonlinear constraints, own gradients, multipliers and exit flags", () => {
  // (no MATLAB run was observed: test/optim_examples.py builds the first three from their answers, the others are
  // worked out by hand; the multipliers satisfy grad f + A'*ineqlin + Aeq'*eqlin + J'*ineqnonlin - lower + upper = 0)
  const r = run([
    "o = optimoptions('fmincon', 'Display', 'off'); bowl = @(x) (2*x(1) + x(2))^4 + (-3*x(1) - 2*x(2))^2;",
    "x = fmincon(@(x) bowl(x) - 63.875*x(1) - 55.4375*x(2), [-1 -8], [1 4], 0, [], [], [], [], [], o); fprintf('%.4f ', x); disp(size(x))",
    "x = fmincon(@(x) bowl(x) + 18.125*x(1) + 27.8125*x(2), [-7 -8], [-2 -3], 1.75, [1 -3], -5, [], [], [], o); fprintf('%.4f %.4f\\n', x)",
    "disc = @(x) deal((x(1) + 0.2)^2 + (x(2) - 1)^2 - 4, []);",
    "[x, f, k] = fmincon(@(x) bowl(x) - 42.352*x(1) - 5.376*x(2), [-0.2 1], [], [], [], [], [0.5 -1.1], [1.9 -0.1], disc, o); fprintf('%.4f %.4f %.4f %d\\n', x, f, k)",
    // min x1^2 + x2^2 with x1 + x2 >= 2, x1 <= 0.5: (0.5, 1.5), multipliers 3 and 2
    "[x, f, k, out, l, g, H] = fmincon(@(x) x(1)^2 + x(2)^2, [0; 0], [-1 -1], -2, [], [], [], [0.5; Inf], [], o);",
    "fprintf('%.4f ', x, f, k, l.ineqlin, l.upper, l.lower, g, H, out.constrviolation); fprintf('\\n%s\\n', strjoin(fieldnames(l)', ','))",
    "fprintf('%s\\n', strjoin(fieldnames(out)', ','))",
    // min x1 + x2 on x1^2 + x2^2 = 2 with x1 = x2, gradients given: (-1, -1), eqnonlin 1/2
    "o2 = optimoptions(o, 'SpecifyObjectiveGradient', true, 'SpecifyConstraintGradient', true);",
    "[x, f, k, ~, l] = fmincon(@total, [-2 -1], [], [], [1 -1], 0, [], [], @ring, o2); fprintf('%.4f ', x, f, k, l.eqnonlin, l.eqlin); disp(' ')",
    "[~, ~, k] = fmincon(@(x) x(1), [0; 0], [1 0; -1 0], [1; -2], [], [], [], [], [], o); disp(k)",
    "[~, ~, k] = fmincon(@(x) -x, 1, [], [], [], [], [], [], [], o); disp(k)",
    "[~, ~, k] = fmincon(bowl, [-7 9], [], [], [], [], [], [], [], optimset('Display', 'off', 'MaxIter', 2)); disp(k)",
    "[x, f, k] = fmincon(@(x) x, 1, [], [], [], [], 2, 1, [], o); fprintf('%g %s %g\\n', x, mat2str(size(f)), k)",
    // (nothing is asked outside the bounds, by the differences neither)
    "[x, f] = fmincon(@(x) x*log(x) + 0/(x > 0), 1, [], [], [], [], 1e-3, 5, [], o); fprintf('%.4f %.4f\\n', x, f)",
    "try, fmincon(@(x) [x; x], 1, 1, 2), catch e, disp([e.identifier e.message]), end",
    // (a function with too few outputs is an error, and not a constraint less)
    "own = optimoptions(o, 'SpecifyObjectiveGradient', true);",
    "for t = {@() fmincon(@(x) sum(x.^2), [0 0], [], [], [], [], [], [], @(x) x - 1, o), @() fmincon(@(x) norm(x), [1; 1], [], [], [], [], [], [], [], own)}",
    "  try, t{1}(), catch e, disp([e.identifier ' ' e.message]), end",
    "end",
    // 3 variables and 10000 constraints: the least-norm quadratic above sin(5 t) (as SciPy 1.18.1's SLSQP finds it)
    "t = linspace(0, 1, 10000)'; [~, f, k] = fmincon(@(x) sum(x.^2), [3; 0; 0], [], [], [], [], [], [], @(x) deal(sin(5*t) - x(1) - x(2)*t - x(3)*t.^2, []), o); fprintf('%.4f %d\\n', f, k)",
    "fmincon(@(x) (x - 1)^2, 0, 1, 2);",
    "function [f, g] = total(x)",
    "f = x(1) + x(2); if nargout > 1, g = [1; 1]; end",
    "end",
    "function [c, ceq, gc, gceq] = ring(x)",
    "c = []; ceq = x(1)^2 + x(2)^2 - 2; if nargout > 2, gc = []; gceq = 2*x(:); end",
    "end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out.replaceAll("-0.0000", "0.0000"), [
    "1.0000 -0.2500      1     2", "-1.2500 1.2500", "1.0000 -0.6000 -32.0448 1",
    "0.5000 1.5000 2.5000 1.0000 3.0000 2.0000 0.0000 0.0000 0.0000 1.0000 3.0000 2.0000 0.0000 0.0000 2.0000 0.0000 ",
    "eqlin,eqnonlin,ineqlin,lower,upper,ineqnonlin",
    "iterations,funcCount,constrviolation,stepsize,algorithm,firstorderopt,cgiterations,message,bestfeasible",
    "-1.0000 -1.0000 -2.0000 1.0000 0.5000 0.0000  ", "    -2", "    -3", "     0", "1 [0 0] -2", "0.3679 -0.3679",
    "fmincon: the objective function must return one real number.", " Too many output arguments.", " Too many output arguments.", "0.9061 1",
    "", "Local minimum found that satisfies the constraints.", "",
    "Optimization completed because the objective function is non-decreasing in ",
    "feasible directions, to within the value of the optimality tolerance,",
    "and constraints are satisfied to within the value of the constraint tolerance.", "", "<stopping criteria details>", "",
  ].join("\n"));
});

test("bounds: short ones are filled up with a warning, long ones refused, and contradictory ones give x0 back", () => {
  // (by the pages: "Bound Constraints", https://www.mathworks.com/help/optim/ug/bound-constraints.html, says for every solver that fewer
  // bounds than variables may be given, with a warning; lsqcurvefit's, lsqlin's, quadprog's and fmincon's say that x is x0 for
  // inconsistent bounds. No page says what more bounds than variables mean. The warning's and the error's words are Sagebrush's)
  const r = run([
    "q = @(s) optimoptions(s, 'Display', 'off'); n = @(varargin) numel(varargin); C = eye(3); d = [5; 5; 5]; E = [];",
    "g = {@(u) quadprog(C, -d, E, E, E, E, E, u, E, q('quadprog')), @(u) quadprog(sparse(1:100, 1:100, 1), -5*ones(100, 1), E, E, E, E, E, u, E, q('quadprog')), ...",
    "  @(u) lsqlin(C, d, E, E, E, E, E, u, E, q('lsqlin')), @(u) fmincon(@(x) sum((x - d).^2), d, E, E, E, E, E, u, E, q('fmincon')), ...",
    "  @(u) lsqcurvefit(@(x, t) x, d, d, d, E, u, q('lsqcurvefit')), @(u) linprog(-ones(3, 1), [0 0 1], 5, E, E, E, u, q('linprog')), ...",
    "  @(u) intlinprog(-ones(3, 1), 1:3, [0 0 1], 5, E, E, E, u, E, q('intlinprog')), @(u) coneprog(-ones(3, 1), secondordercone(C, zeros(3, 1), zeros(3, 1), -9), E, E, E, E, E, u, q('coneprog'))};",
    "for k = 1:numel(g)",
    "  lastwarn(''); x = g{k}([1; 2]); [w, id] = lastwarn; fprintf('%.3f %.3f %d | %s | %s\\n', x(1), x(2), x(3) > 2.5, w, id)",
    "  try, g{k}(ones(101, 1)), catch e, disp([e.identifier e.message]), end",
    "end",
    "warning('off', 'Sagebrush:optim:shortBounds'); x = g{1}(1);",
    "[x, a, b, k] = lsqcurvefit(@(x, t) x, [3 4], [1 1], [1 1], [1 1], [0 2], q('lsqcurvefit')); disp([x numel(a) numel(b) k])",
    "[x, a, b, k] = lsqlin(eye(2), [1; 1], E, E, E, E, [1 1], [0 2], [3 4], q('lsqlin')); disp([x' numel(a) numel(b) k])",
    "[x, a, k] = quadprog(eye(2), [1; 1], E, E, E, E, [1 1], [0 2], [3 4], q('quadprog')); disp([x' numel(a) k])",
    "[x, a, k] = fmincon(@(x) sum(x), [3 4], E, E, E, E, [1 1], [0 2], E, q('fmincon')); disp([x numel(a) k])",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  const rows = [3, 100, 3, 3, 3, 3, 3, 3].flatMap(n => [
    `1.000 2.000 1 | ub has 2 elements, but there are ${n} variables: the last ${n === 3 ? "one has" : "98 have"} no upper bound. | Sagebrush:optim:shortBounds`,
    `ub has 101 elements, but there are ${n} variables: MATLAB's documentation doesn't say what extra bounds mean.`]);
  assert.equal(r.out, [...rows, "     3     4     0     0    -2", "     3     4     0     0    -2", "     3     4     0    -2", "     3     4     0    -2", ""].join("\n"));
  assert.equal(r.err.split("\n").filter(Boolean).length, 8, r.err);
});

test("lsqnonneg: a large problem, by the kernel: its conditions and outputs; with MaxIter, the method in Python", () => {
  const r = run([
    "[j, i] = meshgrid(1:120, 1:200); C = cos(i.*j.^1.5); d = sin(3*(1:200)') + 1;",
    "[x, rn, r, f, o, l] = lsqnonneg(C, d);",
    "disp([all(x >= 0), any(x == 0), any(x > 0), norm(r - (d - C*x)) < 1e-12, abs(rn - r'*r) < 1e-12, max(l) < 1e-11, max(abs(l(x > 0))) < 1e-11, f])",
    "fprintf('%s %s %d\\n', o.algorithm, o.message, o.iterations >= sum(x > 0))",
    "[x, rn, r, f, o] = lsqnonneg(C, d, optimset('MaxIter', 3, 'Display', 'off')); disp([f, o.iterations, sum(x > 0) <= 3])",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "     1     1     1     1     1     1     1     1\nactive-set lsqnonneg: the optimality conditions hold. 1\n     0     3     1\n");
});

test("linprog: Algorithm, two-sided inequalities, a problem structure, and large sparse and full problems by both methods", () => {
  // (the forms are those of https://www.mathworks.com/help/optim/ug/linprog.html; every answer is judged by the conditions of the
  // optimum, primal and dual, not by numbers of another program)
  const r = run([
    "o = optimoptions('linprog', 'Display', 'none', 'Algorithm', 'interior-point'); E = [];",
    "f = [-3; -4; -2]; A = [2 1 1; 1 3 2; 1 0 2]; b = [14; 22; 10];  % x = (4, 6, 0), and (35, 51, 5)/9 with a lower limit on the third row",
    "[x, fv, g, out, l] = linprog(f, A, b, E, E, zeros(3, 1), E, o); fprintf('%.4f ', x, fv, g, l.ineqlin, l.lower); disp(out.algorithm)",
    "[x, fv, g, out, l] = linprog(f, A, {[-10; -Inf; 5], b}, E, E, zeros(3, 1), E, optimoptions(o, 'Algorithm', 'dual-simplex-highs')); fprintf('%.4f ', x, fv, l.ineqlin, l.ineqlinLower); disp(out.algorithm)",
    "[x, fv, g, out, l] = linprog([1; 1], [1 1], {2, 5}, E, E, [0; 0], E, o); fprintf('%.4f ', sum(x), fv, l.ineqlin, l.ineqlinLower); disp(g)",
    "p = struct('f', f, 'Aineq', A, 'bineq', b, 'lb', zeros(3, 1), 'solver', 'linprog', 'options', o); [x, fv] = linprog(p); disp(fv)",
    "try, linprog(f, A, b, E, E, E, E, optimoptions('linprog', 'Algorithm', 'best')), catch e, disp('no such algorithm'), end",
    "rng(1); n = 1200; m = 500; S = sprand(m, n, 0.006) + [speye(m) sparse(m, n - m)]; x0 = rand(n, 1) .* (rand(n, 1) < .4); c = rand(n, 1); b = S * x0; z = zeros(n, 1); v = [];",
    "for alg = {'dual-simplex-highs', 'interior-point'}",
    "  o.Algorithm = alg{1};",
    "  for M = {S, full(S)}",
    "    [x, fv, g, out, l] = linprog(c, E, E, M{1}, b, z, E, o); v(end + 1) = fv;",
    "    fprintf('%d ', g, norm(S*x - b, inf) < 1e-8, min(x) >= 0, norm(c + S'*l.eqlin - l.lower + l.upper, inf) < 1e-8, min(l.lower) > -1e-8, abs(b'*l.eqlin + fv) < 1e-7, nnz(x) <= m); disp(out.algorithm)",
    "  end",
    "  [x, fv, g, out, l] = linprog(c, -S, {-b - 1, -b}, E, E, z, E, o);",
    "  fprintf('%d ', g, norm(c - S'*(l.ineqlin - l.ineqlinLower) - l.lower, inf) < 1e-8, min([l.ineqlin; l.ineqlinLower; l.lower]) > -1e-8, max(b - S*x) < 1e-7, max(S*x - b) < 1 + 1e-7, abs(b'*l.ineqlin - (b + 1)'*l.ineqlinLower - fv) < 1e-7);",
    "  [x, ~, g] = linprog(c, E, E, S, -b - 1, z, E, o); fprintf('%d %d ', isempty(x), g); [x, ~, g] = linprog(-c, -S, b, E, E, z, E, o); fprintf('%d %d\\n', isempty(x), g);",
    "end",
    "disp(max(v) - min(v) < 1e-8)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  const large = (a: string) => [`1 1 1 1 1 1 1 ${a}`, `1 1 1 1 1 1 1 ${a}`, "1 1 1 1 1 1 1 -2 1 -3"];
  assert.equal(r.out.replaceAll("-0.0000", "0.0000"), [
    "4.0000 6.0000 0.0000 -36.0000 1.0000 1.0000 1.0000 0.0000 0.0000 0.0000 1.0000 interior-point",
    "3.8889 5.6667 0.5556 -35.4444 1.3333 0.8889 0.0000 0.0000 0.0000 0.5556 dual-simplex-highs",
    "2.0000 2.0000 0.0000 1.0000      1", "   -36", "no such algorithm",
    ...large("dual-simplex-highs"), ...large("interior-point"), "   1", "",
  ].join("\n"));
});

test("quadprog: larger problems by the quicker methods, the conditions of the optimum; H as a function", () => {
  // (https://www.mathworks.com/help/optim/ug/quadprog.html for the options; judged by the conditions of the optimum)
  const r = run([
    "o = optimoptions('quadprog', 'Display', 'none'); E = []; rng(2);",
    "for n = [150 300]",
    "  M = randn(n); H = M'*M/n + .05*eye(n); f = 2*randn(n, 1); A = randn(2*n, n); b = ones(2*n, 1); u = ones(n, 1);",
    "  [x, fv, g, out, l] = quadprog(H, f, A, b, E, E, E, E, E, o);",
    "  fprintf('%d ', g, norm(H*x + f + A'*l.ineqlin, inf) < 1e-7, min(l.ineqlin) >= 0, max(A*x - b) < 1e-7, norm(l.ineqlin .* (b - A*x), inf) < 1e-7, abs(fv - x'*(H*x)/2 - f'*x) < 1e-8);",
    "  [x, fv, g, out, l] = quadprog(H, f, E, E, E, E, -u, u, E, o);",
    "  fprintf('%d ', g, norm(H*x + f - l.lower + l.upper, inf) < 1e-6, min([l.lower; l.upper]) >= 0, max(abs(x)) <= 1, max(l.lower .* (x + 1) + l.upper .* (1 - x)) < 1e-6);",
    "  [x, fv, g, out, l] = quadprog(H, f, E, E, u', 1, 0*u, E, E, o);",
    "  fprintf('%d ', g, norm(H*x + f + l.eqlin - l.lower, inf) < 1e-6, abs(sum(x) - 1) < 1e-9, min(x) >= 0);",
    "  [~, ~, g] = quadprog(H - .2*eye(n), f, E, E, E, E, -u, u, E, o); fprintf('%d ', g); [~, ~, g] = quadprog(H, f, [eye(n); -eye(n)], [u; -2*u], E, E, E, E, E, o); fprintf('%d\\n', g);",
    "end",
    "k = 40; T = spdiags(ones(k, 1)*[-1 2 -1], -1:1, k, k); H = kron(T, speye(k)) + kron(speye(k), T); n = k^2; f = -ones(n, 1)/50; w = .5*ones(n, 1); t = optimoptions(o, 'Algorithm', 'trust-region-reflective');",
    "x = quadprog(H, f, E, E, E, E, 0*w, w, E, o); y = quadprog(H, f, E, E, E, E, 0*w, w, E, t); t.HessianMultiplyFcn = @(H, Y) H*Y; [q, ~, g, out] = quadprog(H, f, E, E, E, E, 0*w, w, E, t);",
    "r = H*x + f; disp([norm(x - min(max(x - r, 0), w), inf) < 1e-6, norm(x - y, inf) < 1e-5, norm(x - q, inf) < 1e-5, g > 0, any(x == .5)]), disp(out.algorithm)",
    "V = ones(n, 2)/n; t = struct('Algorithm', 'trust-region-reflective', 'Display', 'off', 'HessMult', @(H, Y) H*Y + V*(V'*Y)); [x, ~, g] = quadprog(H, f, E, E, E, E, E, E, 0*w, t); disp([g > 0, norm(H*x + V*(V'*x) + f, inf) < 1e-6])",
    "t = optimoptions(o, 'Algorithm', 'trust-region-reflective', 'HessianMultiplyFcn', @(H, Y) H*Y); [x, ~, g] = quadprog([1 0; 0 -1], [0; 0], E, E, E, E, [-1; -1], [1; 1], [0; 0], t); disp([abs(x') g])  % from a saddle point",
    // (x1 = x2 = R by their bounds, so x3 >= 1; with R = 1e8 the row's terms are 1e16 and hide a miss of 1: no x then, not a wrong one)
    "for R = [1e6 1e8], [x, ~, g] = quadprog(eye(3), [-R/2; -R/2; 0], repmat([-R R -1], 997, 1), -ones(997, 1), E, E, [R; R; -Inf], [R; R; Inf], E, o); disp([g x']), end",
    // (the same with 256 x1 added to the row, where the tolerance is 1e-12; and with 0 x3 >= 1, which no x satisfies)
    "R = 2^26; t = optimoptions(o, 'ConstraintTolerance', 1e-12, 'OptimalityTolerance', 1e-12); for k = [1 0], [x, ~, g] = quadprog(eye(3), [-R/2; -R/2; 0], repmat([-R-256 R -k], 997, 1), -(256*R + 1)*ones(997, 1), E, E, [R; R; -Inf], [R; R; Inf], E, t); disp([g x']), end",
    "try, quadprog(H, f, E, E, E, E, E, E, E, struct('Display', 'off', 'HessMult', @(H, Y) H*Y)), catch e, disp(e.message), end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  const row = "1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 -6 -2";
  const [last, ...head] = r.out.trimEnd().split("\n").reverse();
  assert.deepEqual(head.reverse(), [row, row, "   1   1   1   1   1", "trust-region-reflective", "   1   1", "     0     1     3", "           1     1000000     1000000           1", "    -8", "    -8", "    -8"]);
  assert.match(last, /HessianMultiplyFcn/);
});
