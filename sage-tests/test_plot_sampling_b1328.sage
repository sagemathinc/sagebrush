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
