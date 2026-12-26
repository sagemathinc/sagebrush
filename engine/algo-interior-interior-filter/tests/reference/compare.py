"""The problems of examples/compare.rs with SciPy: SLSQP and trust-constr, by values (SLSQP's own forward
differences; three-point ones for trust-constr, with its default Hessian approximation). Calls are counted by wrapping f and c. Each method runs at a
ladder of tolerances; the line printed is the first with |f - best| <= 1e-7 (1 + |best|) and violation <= 1e-7."""
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
warnings.simplefilter("ignore")
import numpy as np, time
from scipy.optimize import minimize, NonlinearConstraint, Bounds
I = np.inf
def c78(x): return [sum(x * x) - 10, x[1] * x[2] - 5 * x[3] * x[4], x[0]**3 + x[1]**3 + 1]
P = {  # start, lower, upper, kinds, best, f, c
 "hs35": ([.5] * 3, [0] * 3, [I] * 3, "g", 1 / 9, lambda x: 9 - 8*x[0] - 6*x[1] - 4*x[2] + 2*x[0]**2 + 2*x[1]**2 + x[2]**2 + 2*x[0]*x[1] + 2*x[0]*x[2], lambda x: [3 - x[0] - x[1] - 2*x[2]]),
 "hs43": ([0] * 4, [-I] * 4, [I] * 4, "ggg", -44, lambda x: x[0]**2 + x[1]**2 + 2*x[2]**2 + x[3]**2 - 5*x[0] - 5*x[1] - 21*x[2] + 7*x[3],
   lambda x: [8 - x[0]**2 - x[1]**2 - x[2]**2 - x[3]**2 - x[0] + x[1] - x[2] + x[3], 10 - x[0]**2 - 2*x[1]**2 - x[2]**2 - 2*x[3]**2 + x[0] + x[3], 5 - 2*x[0]**2 - x[1]**2 - x[2]**2 - 2*x[0] + x[1] + x[3]]),
 "hs65": ([-5, 5, 0], [-4.5, -4.5, -5], [4.5, 4.5, 5], "g", None, lambda x: (x[0] - x[1])**2 + (x[0] + x[1] - 10)**2 / 9 + (x[2] - 5)**2, lambda x: [48 - sum(x * x)]),
 "hs71": ([1, 5, 5, 1], [1] * 4, [5] * 4, "ge", None, lambda x: x[0]*x[3]*(x[0] + x[1] + x[2]) + x[2], lambda x: [x[0]*x[1]*x[2]*x[3] - 25, sum(x * x) - 40]),
 "hs76": ([.5] * 4, [0] * 4, [I] * 4, "ggg", None, lambda x: x[0]**2 + .5*x[1]**2 + x[2]**2 + .5*x[3]**2 - x[0]*x[2] + x[2]*x[3] - x[0] - 3*x[1] + x[2] - x[3],
   lambda x: [5 - x[0] - 2*x[1] - x[2] - x[3], 4 - 3*x[0] - x[1] - 2*x[2] + x[3], x[1] + 4*x[2] - 1.5]),
 "hs80": ([-2, 2, 2, -1, -1], [-2.3, -2.3, -3.2, -3.2, -3.2], [2.3, 2.3, 3.2, 3.2, 3.2], "eee", None, lambda x: np.exp(x[0]*x[1]*x[2]*x[3]*x[4]), c78),
 "hs100": ([1, 2, 0, 4, 0, 1, 1], [-I] * 7, [I] * 7, "gggg", None, lambda x: (x[0] - 10)**2 + 5*(x[1] - 12)**2 + x[2]**4 + 3*(x[3] - 11)**2 + 10*x[4]**6 + 7*x[5]**2 + x[6]**4 - 4*x[5]*x[6] - 10*x[5] - 8*x[6],
   lambda x: [127 - 2*x[0]**2 - 3*x[1]**4 - x[2] - 4*x[3]**2 - 5*x[4], 282 - 7*x[0] - 3*x[1] - 10*x[2]**2 - x[3] + x[4], 196 - 23*x[0] - x[1]**2 - 6*x[5]**2 + 8*x[6], -4*x[0]**2 - x[1]**2 + 3*x[0]*x[1] - 2*x[2]**2 - 5*x[5] + 11*x[6]]),
 "hs113": ([2, 3, 5, 5, 1, 2, 7, 3, 6, 10], [-I] * 10, [I] * 10, "g" * 8, None, lambda x: x[0]**2 + x[1]**2 + x[0]*x[1] - 14*x[0] - 16*x[1] + (x[2] - 10)**2 + 4*(x[3] - 5)**2 + (x[4] - 3)**2 + 2*(x[5] - 1)**2 + 5*x[6]**2 + 7*(x[7] - 11)**2 + 2*(x[8] - 10)**2 + (x[9] - 7)**2 + 45,
   lambda x: [105 - 4*x[0] - 5*x[1] + 3*x[6] - 9*x[7], -10*x[0] + 8*x[1] + 17*x[6] - 2*x[7], 8*x[0] - 2*x[1] - 5*x[8] + 2*x[9] + 12, -3*(x[0] - 2)**2 - 4*(x[1] - 3)**2 - 2*x[2]**2 + 7*x[3] + 120,
     -5*x[0]**2 - 8*x[1] - (x[2] - 6)**2 + 2*x[3] + 40, -.5*(x[0] - 8)**2 - 2*(x[1] - 4)**2 - 3*x[4]**2 + x[5] + 30, -x[0]**2 - 2*(x[1] - 2)**2 + 2*x[0]*x[1] - 14*x[4] + 6*x[5], 3*x[0] - 6*x[1] - 12*(x[8] - 8)**2 + 7*x[9]]),
}
def run(name, method, tol, best=None):
    x0, l, u, kinds, _, f, c = P[name]; n = [0, 0]
    def F(x): n[0] += 1; return f(x)
    def C(x): n[1] += 1; return np.array(c(x), dtype=float)
    g = [i for i, k in enumerate(kinds) if k == "g"]; e = [i for i, k in enumerate(kinds) if k == "e"]
    t = time.perf_counter()
    if method == "SLSQP":
        cons = [{"type": "ineq", "fun": lambda x: C(x)[g]}] * bool(g) + [{"type": "eq", "fun": lambda x: C(x)[e]}] * bool(e)
        r = minimize(F, np.array(x0, float), method="SLSQP", bounds=Bounds(l, u), constraints=cons, options=dict(ftol=tol, maxiter=1000))
    else:
        r = minimize(F, np.array(x0, float), method="trust-constr", jac="3-point", bounds=Bounds(l, u), constraints=[NonlinearConstraint(C, 0, [0 if k == "e" else I for k in kinds], jac="3-point")], options=dict(gtol=tol, xtol=tol, barrier_tol=tol, maxiter=5000))
    t = time.perf_counter() - t; v = np.array(c(r.x)); x = r.x
    viol = max([0] + [-v[i] for i in g] + [abs(v[i]) for i in e] + list(np.array(l) - x) + list(x - np.array(u)))
    return r.fun, viol, n[0], n[1], r.nit, t * 1e3, x
if __name__ == "__main__":
    for name in P:
        best = min(z for m in ("SLSQP", "trust-constr") for z in [run(name, m, 1e-13)] if z[1] < 1e-9 for z in [z[0]])
        for m in ("SLSQP", "trust-constr"):
            for tol in (1e-4, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10, 1e-12, 1e-14):
                r = run(name, m, tol)
                if abs(r[0] - best) <= 1e-7 * (1 + abs(best)) and r[1] <= 1e-7: break
            else: tol = None
            print(f"{m} {name} f {r[0]:.10f} viol {r[1]:.1e} it {r[4]} nf {r[2]} nc {r[3]} ms {r[5]:.2f} tol {tol} best {best:.10f}")
