# An elliptic curve's plot samples as plot() does, Sage's way (audit B139's P2 items 22 and 23): the grid, adaptive
# refinement against adaptive_tolerance times the step, and a curve with huge coefficients, whose division
# polynomials' values pass the floats' range.  randomize=False throughout (the deviations of test_plot_sampling).
import builtins
def r(v):
    return [builtins.round(float(t), 6) for t in v]

P = EllipticCurve([0, 1]).plot(randomize=False, plot_points=3, adaptive_recursion=2)
print(len(P), [r(p.xdata) for p in P])
print([r(p.ydata) for p in P])
P = EllipticCurve([0, 1]).plot(randomize=False, plot_points=5, adaptive_recursion=0)
print(len(P), [r(p.xdata) for p in P])
P = EllipticCurve([-1, 0]).plot(randomize=False, plot_points=4, adaptive_recursion=1)
print(len(P), [len(p.xdata) for p in P], [r(p.xdata) for p in P])
P = EllipticCurve([0, 2**318]).base_extend(RR).plot(randomize=False, plot_points=10, adaptive_recursion=0)
print(len(P), [len(p.xdata) for p in P], [[float('%.6g' % t) for t in (min(p.xdata), max(p.xdata))] for p in P])
for start in (1.0, -1.0):
    P = EllipticCurve([0, 1]).plot(xmin=start, xmax=start + 1e-13, randomize=False,
                                  plot_points=3, adaptive_recursion=0)
    print("narrow interval", [(list(p.xdata), list(p.ydata)) for p in P])
try:
    EllipticCurve([-1, 0]).plot(xmin=0, xmax=2, randomize=False, plot_points=4, adaptive_recursion=1)
except ValueError as e:
    print("zero-width component", type(e).__name__, e)
