# decic, and ode15s and ode23s from an inconsistent start, over the kernel of engine/algo-implicit-consistent-ic.  Under CPython
# this program prints implicit_consistent_ic.expected: the numbers of MATLAB's documentation page, exact values, and SciPy's
# (scipy 1.18.1, optimize.root and numpy.linalg.lstsq).
import numpy as np

try:
    import _matlab_examples
    from _packs import implicit_consistent_ic as side
except ImportError:
    side = None


rng = np.random.default_rng(1)
# what a call says it needs is enough: under a bound of that and no more, none is refused once it has begun
ran = refused = 0
if side is not None:
    import _skltree
    # (what src/runtime/algos.ts asks for at n = 190, over 0.9, skltree.ts' share: the module at its start, the arrays twice,
    # `work` and the results.  The shape that takes all of it comes first: a later call finds the room of the ones before)
    n = 190
    _skltree._test_bound(int((72 * n * n + 2000 * n + 8 * n * n + 52 * n + 23 * 65536) / 0.9))
    for n, kind in [(n, kind) for n in (190, 100, 30) for kind in (1, 3, 0, 2)]:
        A, B = rng.normal(size=(n, n)), rng.normal(size=(n, n))
        if kind == 1:
            B = np.outer(B[0], B[1])  # (n - 1 vectors in each kernel, and an S of n - 1 rows)
        elif kind == 2:
            B = np.diag(np.arange(n) % 2 * 1.0)
        elif kind == 3:
            A, B = np.outer(A[0], A[1]), np.outer(A[0], B[1])  # (rank 1)
        begun, c, keep = [], A[:, 0], np.zeros(n, bool)
        def F(y, yp):
            begun.append(1)
            return A @ y + B @ yp + c
        try:
            side.consistent(F, 0.0, np.ones(n), keep, np.zeros(n), keep, 1e-6, np.full(n, 1e-9), lambda y, yp: A, lambda y, yp: B)
            ran += 1
        except MemoryError:
            refused += len(begun) > 0
    _skltree._test_bound(None)
else:
    ran = 12
print("ran", ran, "refused after the start", refused)


def matlab(code, expected):
    print(expected if side is None else _matlab_examples.run(code).strip())


# the two examples of decic's page, and the start of its Robertson problem
matlab("f = @(t,y,yp) [2*yp(1)-y(2); y(1)+y(2)]; [y, yp] = decic(f, 0, [1 0], [1 0], [0 0], []); fprintf('%.4f ', y, yp); fprintf('%d ', size(y), size(yp))",
       "1.0000 -1.0000 -0.5000 0.0000 2 1 2 1")
matlab("w = @(t,y,yp) t*y^2*yp^3 - y^3*yp^2 + t*(t^2+1)*yp - t^2*y; [y, yp] = decic(w, 1, sqrt(3/2), 1, 0, 0); fprintf('%.4f %.4f %d', y, yp, y == sqrt(3/2))",
       "1.2247 0.8165 1")
ROB = """rob = @(t,y,yp) [yp(1)+0.04*y(1)-1e4*y(2)*y(3); yp(2)-0.04*y(1)+1e4*y(2)*y(3)+3e7*y(2)^2; y(1)+y(2)+y(3)-1];
o = odeset('RelTol', 1e-4, 'AbsTol', [1e-6 1e-10 1e-6], 'Jacobian', JAC);
[y, yp, r] = decic(rob, 0, [1; 0; 1e-3], [1 1 0], [0; 0; 0], [], o); fprintf('%.12f ', y, yp, r); disp(class(y))"""
for jac in ("{[],[1 0 0; 0 1 0; 0 0 0]}", "@(t,y,yp) deal([-0.04 1e4*y(3) 1e4*y(2); 0.04 -1e4*y(3)-6e7*y(2) -1e4*y(2); 1 1 1].*[-1; -1; 1], diag([1 1 0]))"):
    matlab(ROB.replace("JAC", jac), "1.000000000000 0.000000000000 0.000000000000 -0.040000000000 0.040000000000 0.000000000000 0.000000000000 double")


# as many components kept as there are equations: SciPy's root; fewer, F linear: the least change in units of max(|guess|, 1)
def solve(F, y0, yp0, keep, A=None, jac=(None, None)):
    n, keep, z0 = len(y0), np.asarray(keep) == 1, np.concatenate([y0, yp0])
    if side is not None:
        r = side.consistent(F, 0.0, y0, keep[:n], yp0, keep[n:], 1e-9, np.full(n, 1e-12), *jac)
        z = np.concatenate([r.y, r.yp])
        assert r.problem is None and (z[keep] == z0[keep]).all() and abs(r.resnorm - np.linalg.norm(F(r.y, r.yp))) < 1e-14
        return z
    z = z0.copy()
    if A is not None:
        w = np.maximum(np.abs(z0), 1)[~keep]
        z[~keep] += w * np.linalg.lstsq(A[:, ~keep] * w, -F(y0, yp0), rcond=None)[0]
        return z
    from scipy.optimize import root

    def rest(x):
        z[~keep] = x
        return F(z[:n], z[n:])
    r = root(rest, z0[~keep], tol=1e-13)
    assert np.linalg.norm(rest(r.x)) < 1e-12
    return z


def show(tag, z):
    print(tag, *["%.8f" % (x + 0.0 if abs(x) > 1e-12 else 0.0) for x in z])


rng = np.random.default_rng(5)
for n in (1, 2, 3, 5, 8):
    A, B, c = rng.normal(size=(n, n)) + 2 * np.eye(n), rng.normal(size=(n, n)) + 2 * np.eye(n), rng.normal(size=n)
    y0, yp0 = rng.normal(size=n), np.zeros(n)
    def quad(y, yp): return A @ y + B @ yp + c + 0.1 * y * yp
    show(f"yp {n}", solve(quad, y0, yp0, [1] * n + [0] * n))
    show(f"yp {n} J", solve(quad, y0, yp0, [1] * n + [0] * n, jac=(lambda y, yp: A + np.diag(0.1 * yp), lambda y, yp: B + np.diag(0.1 * y))))
    show(f"y {n}", solve(lambda y, yp: A @ np.arctan(y) + 0.1 * A @ y + B @ yp - A @ np.arctan(y0 + 0.2) - 0.1 * A @ (y0 + 0.2), y0, yp0, [0] * n + [1] * n))
    show(f"least {n}", solve(lambda y, yp: A @ y + B @ yp + c, 5 * y0, yp0, [1] * (n // 2) + [0] * (2 * n - n // 2), np.hstack([A, B])))

# more than 50 steps are taken while the residual falls; what has no solution, and what may hide a constraint, is said
matlab("[y, yp] = decic(@(t,y,yp) (y-1)^9, 0, 1e6, 0, 0, 1, odeset('RelTol', 1e-6)); fprintf('%.3f %g', y, yp)", "1.000 0")
NONE = "decic: no consistent initial conditions were found: the norm of the residual is still 1. Try other guesses, or fix other components."
matlab("try, [y, yp] = decic(@(t,y,yp) y^2+1, 0, 1, 0, 0, 1); catch e, disp(e.message), end", NONE)
matlab("[y, yp, r] = decic(@(t,y,yp) [y(1)+y(2)-1; y(1)+y(2)-3]/sqrt(2), 0, [0 0], [], [0 0], []); fprintf('%.4f', r)", "Warning: " + NONE + "\n1.0000")
matlab("[y, yp] = decic(@(t,y,p) [p(1)-y(2); p(2)-y(3); y(1)-1], 0, [0 0 0], [], [0 0 0], []); disp(y(1)); [~, id] = lastwarn; disp(id)",
       "Warning: decic: odefun is zero at these values, but the problem seems to be of index 2 or more there: its hidden constraints "
       "were not looked for, and the values may violate them.\n     1\nSagebrush:decic:index")
matlab("f = @(t,y,yp) yp-y; try, decic(f, 0, [1 2], [1 1], [0 0], [0 1]), catch e, disp(e.message), end, try, decic(f, 0, [1 2], [2 1], [0 0], []), catch e, disp(e.message), end, "
       "try, decic(@(t,y,yp) error('my:id', 'mine'), 0, 1, 1, 0, 0), catch e, disp(e.identifier), end",
       "decic: you cannot fix more than length(y0) = 2 components of y0 and yp0 together.\n"
       "decic: fixed_y0 must be [] or a vector of 1s and 0s of the length of y0.\nmy:id")

# y1' = -y1 + y2, 0 = y1 + y2 - 1 from a wrong y2: y1 = (1 - exp(-2 t))/2; and M with a column of zeros that isn't diagonal
for solver in ("ode15s", "ode23s"):
    for jac in ("", ", 'Jacobian', [-1 1; 1 1]"):
        matlab(f"[t, y] = {solver}(@(t,y) [-y(1)+y(2); y(1)+y(2)-1], [0 1], [0; 5], odeset('Mass', [1 0; 0 0], 'RelTol', 1e-6{jac})); "
               "fprintf('%g %g %.4f %.4f', y(1,:), y(end,:))", "0 1 %.4f %.4f" % ((1 - np.exp(-2)) / 2, (1 + np.exp(-2)) / 2))
    matlab(f"[t, y] = {solver}(@(t,y) [-y(1); -y(2); y(1)+y(2)-y(3)^3], [0 1], [1 2 9], odeset('Mass', [1 1 0; 0 1 0; 0 0 0], 'RelTol', 1e-5)); fprintf('%.4f ', y(1,:))",
           "1.0000 2.0000 1.4422")
