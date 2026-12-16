import sys, math
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint
from fx import counted, lorenz

# analytic problems
A = {
    "EXP": (lambda y, t: [-y[0]], [1.0], np.linspace(0, 10, 101), lambda t: np.exp(-t)[:, None]),
    "HO": (lambda y, t: [y[1], -y[0]], [0.0, 1.0], np.linspace(0, 20, 201), lambda t: np.stack([np.sin(t), np.cos(t)], 1)),
    "PR": (lambda y, t: [-1e4 * (y[0] - math.cos(t)) - math.sin(t)], [1.0], np.linspace(0, 10, 101), lambda t: np.cos(t)[:, None]),
    "ST": (lambda y, t: [-(10.0 ** t) * (y[0] - math.cos(t)) - math.sin(t)], [1.0], np.linspace(0, 6, 601), lambda t: np.cos(t)[:, None]),
}
for name, (f, y0, t, exact) in A.items():
    errs = []
    for tol in (1e-4, 1e-6, 1.49012e-8, 1e-10):
        g, c = counted(f)
        sol, info = odeint(g, y0, t, rtol=tol, atol=tol, full_output=True, mxstep=10 ** 6)
        e = float(np.max(np.abs(sol - exact(t))))
        m = info["mused"]
        idx = [0] + [i for i in range(1, len(m)) if m[i] != m[i - 1]]
        errs.append(e)
        print("%-3s tol %.3g maxerr %.3e err/tol %.2f nfe %5d nst %4d nje %3d mused %s" % (
            name, tol, e, e / tol, info["nfe"][-1], info["nst"][-1], info["nje"][-1],
            [(round(float(t[i + 1]), 4), int(m[i])) for i in idx]))
    sl = np.polyfit(np.log10([1e-4, 1e-6, 1.49012e-8, 1e-10]), np.log10(errs), 1)[0]
    print("%-3s log-log slope of max error vs tol: %.3f" % (name, sl))

# attractor statistics of chaotic Lorenz, z over t in [100, 1000] on linspace(0,1000,100001)
t = np.linspace(0, 1000, 100001)
k = t >= 100
st = []
for tol in (1e-4, 1e-6, 1.49012e-8, 1e-10):
    for y0 in ([1.0, 1.0, 1.0], [0.0, 1.0, 20.0], [-5.0, 3.0, 30.0]):
        if tol != 1.49012e-8 and y0 != [1.0, 1.0, 1.0]:
            continue
        sol = odeint(lorenz, y0, t, args=(10.0, 28.0, 8 / 3), rtol=tol, atol=tol, mxstep=10 ** 6)
        z = sol[k, 2]
        st.append((tol, y0, z.mean(), z.var()))
        print("LZ stats tol %.3g y0 %s mean z %.5f var z %.4f" % (tol, y0, z.mean(), z.var()))
mm = np.array([s[2] for s in st]); vv = np.array([s[3] for s in st])
print("LZ stats spread: mean %.5f (rel spread %.2f%%), var %.4f (rel spread %.2f%%)" % (
    mm.mean(), 100 * (mm.max() - mm.min()) / mm.mean(), vv.mean(), 100 * (vv.max() - vv.min()) / vv.mean()))
