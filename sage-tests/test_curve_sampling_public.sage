import math
import sys
sys.tracebacklimit = 0
K = dict(randomize=False, adaptive_recursion=0, plot_points=5)
def check(fn):
    try:
        p = fn()
        print(len(p), p.aspect_ratio(), [len(q.xdata) for q in p])
        print([(k,round(float(v),6)) for k,v in sorted(p.get_minmax_data().items())])
    except Exception as e:
        print(type(e).__name__, str(e))
check(lambda: plot(lambda t:t*t, (-1,1), **K))
check(lambda: plot(3, (0,2), plot_points=1, adaptive_recursion=0))
check(lambda: plot(lambda t:t, (1,0), **K))
check(lambda: plot(lambda t:t, (1,1), **K))
check(lambda: plot(lambda t:t, (1,100), scale='semilogx', **K))
check(lambda: plot(lambda t:t, (-1,1), exclude=0.5, **K))
check(lambda: plot(lambda t:t*t, (0,2), plot_points=3, adaptive_recursion=1, adaptive_tolerance=0.1, randomize=False))
check(lambda: plot(lambda t:t, xmin=0, xmax=2, fill='axis', **K))
check(lambda: parametric_plot((lambda t:t*t,lambda t:t), (-1,1), fill=True, **K))
check(lambda: parametric_plot((1,), (0,1)))
check(lambda: polar_plot(1, (-1,1), fill=True, **K))
try:
    print([len(q.xdata) for q in polar_plot([1,2], (-1,1), **K)])
except Exception as e:
    print(type(e).__name__, str(e))
try:
    print(len(plot(lambda t: t, (-1,1), exclude=[0], **K)))
    print(len(plot(lambda t: t, (0,1), adaptive_recursion=0)[0].xdata))
    print(list(plot(lambda t: t, (0,1), **K)[0].xdata))
except Exception as e:
    print(type(e).__name__, str(e))
# (fill= a number: the base is that height, also for 1, which equals True in Python)
for fill in (1, 1.0, 0, 2, -1, True, 'axis', 'min', 'max'):
    G = plot(x^2, (x, 0, 3), fill=fill, randomize=False, plot_points=3, adaptive_recursion=0)
    print(fill, [type(p).__name__ for p in G], float(G[0].ydata[0]))
# (a pole two units in the last place from a sample: cut there also without
# detect_poles; Sage draws one line, 1.6e14 high, see design/sage-deviations/plotting.md)
print([len(plot(lambda t: 1/(t-1), (-4,4), detect_poles=d, randomize=False)) for d in (False, True, 'show')])
