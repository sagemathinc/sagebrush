# plot sampling: the grid and the sampling options (audit B1328 P1 items 1-2), against Sage
def t(label, fn):
    try:
        print(label, "|", fn())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
f = lambda x: x*x
def xs(**kw):
    o = dict(plot_points=3, adaptive_tolerance=0, adaptive_recursion=1, randomize=False); o.update(kw)
    return list(plot(f, (0, 1), **o)[0].xdata)
for k, vals in [("adaptive_recursion", [1.5, "1", 1.9, 2.0, QQ(3)/2, -1, 0.5, "x", None]), ("adaptive_tolerance", ["0", "0.5", 0, QQ(1)/2, "x", None]), ("plot_points", ["3", 3.5, 3.0, QQ(7)/2, 2.9, 1, 0, -3, None, "x"])]:
    for v in vals:
        t("%s=%r" % (k, v), lambda: xs(**{k: v}))
t("big", lambda: list(plot(lambda x: x, (float(-1e25), float(1e25)), plot_points=9, adaptive_recursion=0, randomize=False)[0].xdata))
t("01 9", lambda: list(plot(lambda x: x, (0, 1), plot_points=9, adaptive_recursion=0, randomize=False)[0].xdata))
t("0.1 to 0.7 7", lambda: list(plot(lambda x: x, (0.1, 0.7), plot_points=7, adaptive_recursion=0, randomize=False)[0].xdata))
t("-3 to 7 11", lambda: list(plot(lambda x: x, (-3, 7), plot_points=11, adaptive_recursion=0, randomize=False)[0].xdata))
t("param big", lambda: list(parametric_plot((lambda u: u, lambda u: 1), (float(-1e25), float(1e25)), plot_points=5, adaptive_recursion=0, randomize=False)[0].xdata))
# Codex review of #9647, round 1
def xs2(a, b, n, f=lambda x: x):
    return list(plot(f, (a, b), plot_points=n, adaptive_recursion=0, randomize=False)[0].xdata)
t("0.1 0.7 28 len", lambda: len(xs2(0.1, 0.7, 28)))
t("0.1 0.7 28 tail", lambda: xs2(0.1, 0.7, 28)[-3:])
t("0.1 0.7 32 len", lambda: len(xs2(0.1, 0.7, 32)))
t("0 1 50 len", lambda: len(xs2(0.0, 1.0, 50)))
t("0 1 50 tail", lambda: xs2(0.0, 1.0, 50)[-3:])
t("tiny 7", lambda: xs2(1.0, 1.0000000000000009, 7))
t("subnormal 4", lambda: xs2(0.0, 2e-323, 4))
t("subnormal 5 of 5e-324", lambda: xs2(0.0, 5e-324, 5))
t("overflow 3", lambda: plot(lambda x: x, (-1e308, 1e308), plot_points=3, adaptive_recursion=0, randomize=False))
t("pp -inf", lambda: xs2(0, 1, float("-inf")))
def bad(x): raise RuntimeError("no")
t("f raises, recursion bad", lambda: plot(bad, (0, 1), plot_points=3, randomize=False, adaptive_recursion="bad"))
t("pp None, recursion bad", lambda: plot(lambda x: x, (0, 1), plot_points=None, randomize=False, adaptive_recursion="bad"))
t("exclude bad, tol None", lambda: plot(lambda x: x, (0, 1), exclude="bad", randomize=False, adaptive_tolerance=None))
t("tol None", lambda: plot(lambda x: x, (0, 1), randomize=False, adaptive_tolerance=None))
t("rec None", lambda: plot(lambda x: x, (0, 1), randomize=False, adaptive_recursion=None))
t("param tiny 7", lambda: list(parametric_plot((lambda u: u, lambda u: 1), (1.0, 1.0000000000000009), plot_points=7, adaptive_recursion=0, randomize=False)[0].xdata))
t("exclude 0.5 grid", lambda: xs2(0, 1, 5, ) if False else list(plot(lambda x: x, (0, 1), plot_points=5, adaptive_recursion=0, randomize=False, exclude=[0.5])[0].xdata))
class Count(float):
    def __int__(self): return int(0)
t("pp Count(3) with int 0", lambda: xs2(0, 1, Count(3)))
