import sys, math
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
exec(open(__import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "o_edge2.py")).read().split('dec = lambda')[0])
dec = lambda y, t: [-y[0]]
guard = lambda y, t: [-y[0]] if t <= 1.5 else [float("nan")]
print("--- tcrit layouts")
for t, tc in (([0.0, 1.0, 2.0, 3.0], [0.5, 1.5]), ([0.0, 2.0], [1.5]), ([0.0, 2.0], [2.5]), ([0.0, 2.0], [1.0]),
              ([0.0, 1.0, 2.0], [1.0, 1.5]), ([0.0, 1.0, 2.0], [1.5, 1.7]), ([0.0, 1.6], [1.5])):
    run("guard t=%s tcrit=%s" % (t, tc), guard, [1.0], t, keys=("tcur", "nst"), tcrit=tc)
print("--- tolsf norm and mid-run")
run("2-comp [1,4] rtol=atol=1e-20", lambda y, t: [-y[0], -y[1]], [1.0, 4.0], [0.0, 1.0], keys=("tolsf",), rtol=1e-20, atol=1e-20)
run("3-comp [1,1,1] rtol=0 atol=[1e-20,1,1]", lambda y, t: [-y[0], -y[1], -y[2]], [1.0, 1.0, 1.0], [0.0, 1.0], keys=("tolsf",), rtol=0.0, atol=[1e-20, 1.0, 1.0])
for rt in (1e-14, 2e-14, 4e-14, 1e-13):
    run("decay rtol=%g atol=0" % rt, dec, [1.0], [0.0, 1.0], keys=("tolsf", "nst"), rtol=rt, atol=0.0)
run("growth y'=y atol=1e-10 rtol=0, t 0..40/5", lambda y, t: [y[0]], [1.0], np.arange(0.0, 41.0, 5.0), keys=("tolsf", "tcur", "nst", "imxer", "hu"), rtol=0.0, atol=1e-10)
print("--- error-test / convergence failures")
flip = lambda y, t: [(1e5 if int(y[0] * 1e9) % 2 else -1e5), -y[1]]
for hm in (1e-10, 1e-6):
    run("chattering hmin=%g" % hm, flip, [0.0, 1.0], [0.0, 1.0], keys=KEYS, hmin=hm)
step = lambda y, t: [0.0 if t < 0.5 else 1.0, -y[1]]
run("step at 0.5 hmin=0.01", step, [0.0, 1.0], [0.0, 1.0], keys=KEYS, hmin=0.01)
# stiff + nonsmooth to provoke corrector failures
cf = lambda y, t: [-1e6 * (y[0] - (1.0 if math.sin(1e3 * t) > 0 else -1.0)), -y[1]]
run("stiff square wave", cf, [0.0, 1.0], [0.0, 1.0], keys=KEYS)
run("stiff square wave hmin=1e-6", cf, [0.0, 1.0], [0.0, 1.0], keys=KEYS, hmin=1e-6)
nanrhs = lambda y, t: [-1e4 * (y[0] - math.cos(t)) if t < 0.3 else float("nan"), -y[1]]
run("stiff then nan", nanrhs, [1.0, 1.0], [0.0, 0.2, 1.0], keys=KEYS)
