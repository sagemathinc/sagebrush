import sys
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint, ode, solve_ivp
from fx import course, counted
t = np.linspace(0, 1000, 100001)
TOL = 1.49012e-8
for r in (23.0, 24.0, 25.0):
    sol, info = odeint(course, [1.0, 1.0, 1.0], t, args=(10.0, r, 8 / 3), full_output=True)
    g, c = counted(lambda tt, y, *a: course(y, tt, *a))
    o = ode(g).set_integrator("vode", method="bdf", with_jacobian=True, rtol=TOL, atol=TOL, nsteps=10 ** 9)
    o.set_initial_value([1.0, 1.0, 1.0], 0.0).set_f_params(10.0, r, 8 / 3)
    for tt in t[1:]:
        o.integrate(tt)
    g2, c2 = counted(lambda tt, y, *a: course(y, tt, *a))
    s = solve_ivp(g2, (0, 1000), [1.0, 1.0, 1.0], method="BDF", rtol=TOL, atol=TOL, args=(10.0, r, 8 / 3), t_eval=t)
    print("r=%g LSODA nfe %d nst %d | VODE BDF grid %d | solve_ivp BDF %d" % (r, info["nfe"][-1], info["nst"][-1], c[0], c2[0]))
