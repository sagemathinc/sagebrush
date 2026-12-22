import numpy as np
from scipy.integrate import solve_ivp, ode
def f(t, Y, r):
    z, x, y = Y
    return [x * y - 8 / 3 * z, 10.0 * (y - x), r * x - y - z * x]
T = np.linspace(0, 1000, 100001)
tot_s = tot_v = 0
for r in (10, 23, 24, 25):
    c = [0]
    def g(t, Y, r):
        c[0] += 1; return f(t, Y, r)
    solve_ivp(g, (0, 1000), [0.01, 0.1, -6.0], method="BDF", rtol=1e-9, atol=1e-11, args=(r,), t_eval=T)
    cs = c[0]; c[0] = 0
    o = ode(g).set_integrator("vode", method="bdf", with_jacobian=True, rtol=1e-9, atol=1e-11, nsteps=10**9)
    o.set_initial_value([0.01, 0.1, -6.0], 0.0).set_f_params(r)
    for tt in T[1:]:
        o.integrate(tt)
    print("F18 r=%d solve_ivp BDF %d VODE BDF %d" % (r, cs, c[0]), flush=True)
    tot_s += cs; tot_v += c[0]
print("F18 totals: solve_ivp BDF %d, VODE BDF %d (LSODA 521,029)" % (tot_s, tot_v))
