import warnings
import numpy as np
from scipy.integrate import odeint
def run(label, f, y0, t, **kw):
    seen = []; marks = []
    def g(y, tt):
        seen.append(tt); return f(y, tt)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        sol, info = odeint(g, y0, t, full_output=True, **kw)
    print("%-44s msg %-28r tcur %s rows %s max-t-eval %.6g" % (label, info["message"][:26], np.round(info["tcur"], 10).tolist(),
          np.round(sol[:, 0], 8).tolist(), max(seen) if seen else float("nan")))
one = lambda y, t: [1.0]
dec = lambda y, t: [-y[0]]
for t in ([0, 1.2, 1.6], [0, 1.6], [0, 1.0, 1.4], [0, 1.2, 1.4, 1.6], [0, 1, 2, 3]):
    run("y'=1 t=%s no tcrit" % t, one, [0.0], t)
    run("y'=1 t=%s tcrit=[1.5]" % t, one, [0.0], t, tcrit=[1.5])
run("decay t=[0,1.2,1.6] tcrit=[1.5]", dec, [1.0], [0, 1.2, 1.6], tcrit=[1.5])
run("y'=1 t=[0,1,2] tcrit=[0.5,1.5]", one, [0.0], [0, 1, 2], tcrit=[0.5, 1.5])
run("y'=1 t=[0,2] tcrit=[1.5]", one, [0.0], [0, 2], tcrit=[1.5])
run("all-NaN rhs", lambda y, t: [float("nan")], [1.0], [0, .25, .5, .75, 1])
