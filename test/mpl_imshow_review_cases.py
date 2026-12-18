# imshow review cases: log extents as set_xlim sets them, round_numbers (linear, log, tight), first-reader shared views and what refreshes them, both-shared datalim, as Matplotlib 3.11.1 (expected output: test/mpl-imshow-geometry.test.ts).
import matplotlib, warnings, io
try:
    matplotlib.use("agg")
except Exception:
    pass
import matplotlib.pyplot as plt
import numpy as np
def r(v):
    return tuple(round(float(x), 6) for x in v)
def case(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            out = f()
        except Exception as e:
            out = "!! %s %s" % (type(e).__name__, str(e)[:50])
    print(name, out, sorted(set(str(x.message)[:40] for x in w)))
    plt.close("all"); matplotlib.rcdefaults()
A = [[1]]
def logx(ext, pre=None):
    fig, ax = plt.subplots(); ax.set_xscale("log")
    if pre: ax.plot(*pre)
    ax.imshow(A, extent=ext); return r(ax.get_xlim())
case("1a", lambda: logx((100, 1, 0, 1)))
case("1b", lambda: logx((1, 100, 0, 1), pre=([.01, 1000], [0, 1])))
case("1c", lambda: logx((2, 2, 0, 1)))
def c2():
    fig, ax = plt.subplots(); ax.imshow(A, extent=(-1, 2, 0, 1)); ax.set_xscale("log"); return r(ax.get_xlim())
case("2", c2)
case("3a", lambda: logx((-1, 2, 0, 1)))
case("3b", lambda: logx((0, 2, 0, 1)))
case("3c", lambda: logx((2, -1, 0, 1)))
def logy():
    fig, ax = plt.subplots(); ax.set_yscale("log"); ax.imshow(A, extent=(0, 1, 0, 10)); return r(ax.get_ylim())
case("t6", logy)
def c6():
    fig, ax = plt.subplots(); e = [0, 2, 0, 1]; im = ax.imshow(A, extent=e); e[1] = 10; return [float(v) for v in im.get_extent()], r(ax.get_xlim())
case("6", c6)
def c8():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    fig, ax = plt.subplots(); ax.imshow(A, extent=(0, 2, 0, 1)); ax.plot([.13, 2.07], [.12, 1.07]); ax.autoscale(tight=True); return r(ax.get_xlim()), r(ax.get_ylim())
case("8", c8)
def c9():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
    fig, ax = plt.subplots(); ax.set_xscale("log"); ax.imshow(A, extent=(2, 8, 0, 1)); ax.plot([3, 12], [0, 1]); return r(ax.get_xlim())
case("9", c9)
def c10(op):
    def f():
        fig, (a, b) = plt.subplots(1, 2, sharex=True); a.imshow(A, extent=(1, 4, 0, 1)); a.set_xlim(10, 20); b.autoscale(axis="x")
        if op == "ylim": a.get_ylim()
        if op == "draw": fig.canvas.draw() if hasattr(fig, "canvas") and hasattr(fig.canvas, "draw") else fig._svg()
        if op == "invert": a.invert_xaxis()
        return r(b.get_xlim())
    return f
for op in ("ylim", "draw", "invert"):
    case("10 " + op, c10(op))
def c11(op):
    def f():
        matplotlib.rcParams["axes.xmargin"] = .05; fig = plt.figure(); a = fig.add_subplot(121)
        matplotlib.rcParams["axes.xmargin"] = .25; b = fig.add_subplot(122, sharex=a); matplotlib.rcParams["axes.xmargin"] = .05
        im = a.imshow(A, extent=(1, 4, 0, 1)); a.plot([0, 3], [0, 1]); a.get_xlim()
        if op == "autoscale": b.autoscale(axis="x")
        if op == "plot": b.plot([], [])
        if op == "hide": im.set_visible(False)
        if op == "ticks": b.set_xticks([1, 2])
        if op == "rc": matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
        if op == "tighty": b.autoscale(axis="y", tight=True)
        return r(b.get_xlim())
    return f
for op in ("autoscale", "plot", "hide", "ticks", "rc", "tighty"):
    case("11 " + op, c11(op))
def c11join(how):
    def f():
        matplotlib.rcParams["axes.xmargin"] = .05; fig = plt.figure(); a = fig.add_subplot(131)
        matplotlib.rcParams["axes.xmargin"] = .25; b = fig.add_subplot(132, sharex=a); matplotlib.rcParams["axes.xmargin"] = .05
        a.imshow(A, extent=(1, 4, 0, 1)); a.plot([0, 3], [0, 1]); a.get_xlim()
        if how == "sharex":
            fig.add_subplot(133).sharex(a)
        else:
            fig.add_subplot(133, sharex=a)
        return r(b.get_xlim())
    return f
for how in ("sharex", "add_subplot"):
    case("11 join " + how, c11join(how))
def c12():
    fig = plt.figure(figsize=(4, 4)); a = fig.add_axes([.1, .1, .35, .35]); b = fig.add_axes([.55, .55, .35, .35], sharex=a, sharey=a)
    a.set_xlim(0, 2); a.set_ylim(0, 1); a.set_aspect("equal", adjustable="datalim"); a.get_position(); return r(a.get_xlim())
case("12", c12)
def rnd(xs, ys):
    def f():
        matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
        fig, ax = plt.subplots(); ax.plot(xs, ys); return r(ax.get_xlim()), r(ax.get_ylim())
    return f
for xs, ys in (([0, 2.05], [0, 1.05]), ([0.13, 9.7], [-3.3, 41]), ([0, 7.7], [0, 0.73]), ([-0.4, 0.61], [100, 233])):
    case("round %s" % (xs,), rnd(xs, ys))
# (a get_xlim settles a pending shared y view too, as matplotlib's get_xlim applies the pending autoscale of both)
def c10y():
    fig, (a, b) = plt.subplots(1, 2, sharey=True); a.imshow(A, extent=(0, 1, 1, 4)); a.set_ylim(10, 20); b.autoscale(axis="y")
    a.get_xlim()
    return r(b.get_ylim())
case("10 xlim settles y", c10y)
# (a scale set asks for an autoscale only when the locator's default limits change: not linear again, nor symlog)
def noop_scale(s):
    def f():
        fig, (a, b) = plt.subplots(1, 2, sharex=True); a.plot([1, 3], [0, 1]); b.autoscale(tight=True); first = r(a.get_xlim())
        b.set_xscale(s)
        return first, r(a.get_xlim())
    return f
for s in ("linear", "symlog"):
    case("scale set again " + s, noop_scale(s))
# (axvline asks for the x autoscale only, axhline for the y: a sharer with other margins leaves the other view)
def ref_line(kind):
    def f():
        k = "axes.ymargin" if kind == "axvline" else "axes.xmargin"
        share = {"sharey": None} if kind == "axvline" else {"sharex": None}
        matplotlib.rcParams[k] = .05; fig = plt.figure(); a = fig.add_subplot(121)
        matplotlib.rcParams[k] = .25; b = fig.add_subplot(122, **{list(share)[0]: a}); matplotlib.rcParams[k] = .05
        a.plot([1, 3], [1, 3])
        get = (lambda ax: ax.get_ylim()) if kind == "axvline" else (lambda ax: ax.get_xlim())
        first = r(get(a))
        (b.axvline(2) if kind == "axvline" else b.axhline(2))
        return first, r(get(b))
    return f
for kind in ("axvline", "axhline"):
    case("reference line on a sharer " + kind, ref_line(kind))
# ---- round 2
# (both-shared datalim: no error when the limits already have the aspect)
def r2_datalim(lim):
    def f():
        fig = plt.figure(figsize=(4, 4)); a = fig.add_axes([.1, .1, .35, .35]); b = fig.add_axes([.55, .55, .35, .35], sharex=a, sharey=a)
        a.set_xlim(0, 2); a.set_ylim(*lim); a.set_aspect("equal", adjustable="datalim"); a.get_position(); return r(a.get_xlim()), r(a.get_ylim())
    return f
case("r2 datalim satisfied", r2_datalim((0, 2)))
case("r2 datalim to move", r2_datalim((0, 1)))
# (an empty Axes made with other margins joining, or a scale set again, keeps the shared view read)
def r2_keep(op):
    def f():
        matplotlib.rcParams["axes.xmargin"] = .05; fig = plt.figure(); a = fig.add_subplot(131)
        matplotlib.rcParams["axes.xmargin"] = .25; b = fig.add_subplot(132, sharex=a)
        matplotlib.rcParams["axes.xmargin"] = .4
        a.imshow(A, extent=(1, 4, 0, 1)); a.plot([0, 3], [0, 1]); a.get_xlim()
        if op == "join sharex": fig.add_subplot(133).sharex(a)
        if op == "join add_subplot": fig.add_subplot(133, sharex=a)
        if op == "set_xscale linear b": b.set_xscale("linear")
        if op == "set_xscale linear a": a.set_xscale("linear")
        if op == "set_xscale log b": b.set_xscale("log")
        return r(b.get_xlim())
    return f
for op in ("join sharex", "join add_subplot", "set_xscale linear b", "set_xscale linear a", "set_xscale log b"):
    case("r2 kept " + op, r2_keep(op))
def r2_tight_scale(s, axis):
    def f():
        fig, (a, b) = plt.subplots(1, 2, **{"share" + axis: True})
        if axis == "x":
            a.plot([1, 3], [0, 1]); b.autoscale(tight=True); a.get_xlim(); b.set_xscale(s); return r(b.get_xlim())
        a.bar([1, 2], [1, 3]); b.autoscale(tight=True); a.get_ylim(); b.set_yscale(s); return r(b.get_ylim())
    return f
for s in ("linear", "symlog", "log"):
    case("r2 tight then scale x " + s, r2_tight_scale(s, "x"))
case("r2 tight then scale y linear", r2_tight_scale("linear", "y"))
# (inverting the other axis settles the pending shared view)
def r2_invert_other():
    fig, (a, b) = plt.subplots(1, 2, sharex=True); a.imshow(A, extent=(1, 4, 2, 5)); a.set_xlim(10, 20); b.autoscale(axis="x"); a.invert_yaxis()
    return r(b.get_xlim())
case("r2 invert the other axis", r2_invert_other)
# (round_numbers decades past the doubles: matplotlib's ValueError; not when tight; just inside)
g10 = lambda v: tuple(float("%.10g" % float(x)) for x in v)
def r2_loground(data, tight):
    def f():
        matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
        fig, ax = plt.subplots(); ax.set_xscale("log"); ax.plot(list(data), [0, 1])
        if tight: ax.autoscale(tight=True)
        return g10(ax.get_xlim())
    return f
for data, tight in (((1e307, 1e308), True), ((1e307, 1e308), False), ((5e-324, 1e-321), True), ((1e-320, 1e-300), False), ((1e300, 1e306), False), ((1, 1000), False)):
    case("r2 log round %r tight=%s" % (data, tight), r2_loground(data, tight))
# (a smooth image whose log extent crosses 0 is drawn: its positive part)
def r2_bilinear_cross():
    fig = plt.figure(figsize=(3, 3)); ax = fig.add_axes([0, 0, 1, 1]); ax.set_xscale("log")
    ax.imshow(np.array([[[1., 0, 0], [0, 0, 1.]]]), extent=(-1, 2, 0, 1), interpolation="bilinear", aspect="auto")
    buf = io.BytesIO(); fig.savefig(buf, format="png", dpi=100); buf.seek(0); im = plt.imread(buf); h, w = im.shape[:2]
    return tuple(int(round(255 * c)) for c in im[h // 2, w // 2][:3])
case("r2 bilinear crossing 0, centre", r2_bilinear_cross)
# ---- round 3: the Axes joining reads the view settled by the other's margins (matplotlib's sharex sets
# other.get_xlim() on it); data added after still autoscales it
def r3_join(how, after=False):
    def f():
        fig = plt.figure(); a = fig.add_subplot(131); a.plot([0, 3], [0, 1])
        if how != "pending": a.get_xlim()
        matplotlib.rcParams["axes.xmargin"] = .3
        if how == "add_subplot":
            c = fig.add_subplot(133, sharex=a)
        else:
            c = fig.add_subplot(133); c.sharex(a)
        if after: c.plot([0, 10], [0, 1])
        return r(c.get_xlim()), r(a.get_xlim())
    return f
for how in ("add_subplot", "sharex", "pending"):
    case("r3 joiner reads " + how, r3_join(how))
case("r3 joiner, data after", r3_join("sharex", True))
def r3_join_y():
    fig = plt.figure(); a = fig.add_subplot(131); a.bar([1, 2], [1, 3]); a.get_ylim()
    matplotlib.rcParams["axes.ymargin"] = .3; c = fig.add_subplot(133, sharey=a); return r(c.get_ylim())
case("r3 joiner reads y", r3_join_y)
case("r3 log round (1000, 1e5)", r2_loground((1000, 1e5), False))
def r3_exact_decades():
    matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"; matplotlib.rcParams["axes.xmargin"] = 0
    fig, ax = plt.subplots(); ax.set_xscale("log"); ax.plot([1000, 1e5], [0, 1]); return g10(ax.get_xlim())
case("r3 log round exact decades, no margin", r3_exact_decades)
# ---- round 4: populated Axes joining one after another: a joiner with data never read is a pending autoscale, so the
# view autoscales again over all of them (one read before joining keeps the view settled)
def r4_three(axis, between=None):
    def f():
        fig, (a, b, c) = plt.subplots(3, 1)
        if axis == "x":
            a.plot([1, 2], [0, 1]); b.plot([3, 4], [1, 0]); c.plot([5, 6], [0, 1]); b.sharex(a)
            if between == "a": a.get_xlim()
            if between == "a and c": a.get_xlim(); c.get_xlim()
            c.sharex(a); return r(a.get_xlim()), r(b.get_xlim()), r(c.get_xlim())
        a.plot([0, 1], [1, 2]); b.plot([1, 0], [3, 4]); c.plot([0, 1], [5, 6]); b.sharey(a); c.sharey(a)
        return r(a.get_ylim()), r(b.get_ylim()), r(c.get_ylim())
    return f
case("r4 three populated joining, x", r4_three("x"))
case("r4 three populated joining, y", r4_three("y"))
case("r4 three populated joining, a read between", r4_three("x", "a"))
case("r4 three populated joining, c read before", r4_three("x", "a and c"))
# ---- round 5: an empty Axes joining after an image on a sharer keeps the image's view (a view set since a join settled
# one is not dropped as settled)
def r5_image_then_empty(axis, ext):
    def f():
        fig = plt.figure(); a = fig.add_subplot(3, 1, 1); a.plot([0, 1, 2, 3], [0, 1, 2, 3])
        kw = {"share" + axis: a}
        b = fig.add_subplot(3, 1, 2, **kw)
        if ext:
            b.imshow([[0, 1], [1, 0]], extent=ext)
        else:
            b.imshow([[0, 1], [1, 0]])
        c = fig.add_subplot(3, 1, 3, **kw)
        g = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
        return r(g(a)), r(g(b)), r(g(c))
    return f
for axis in ("x", "y"):
    for ext in (None, (0, 2, 0, 2)):
        case("r5 image then an empty sharer, %s %s" % (axis, ext), r5_image_then_empty(axis, ext))
# ---- round 6: a limit set (an image's set_xlim(auto=None), set_xlim(auto=True/None)) answers the axis's requests, so
# an empty Axes joining keeps that view; a joiner with data never read is a pending autoscale over them all
def r6_join_after_set(axis, how, joiner):
    def f():
        fig = plt.figure(); a = fig.add_subplot(3, 1, 1); a.plot([0, 1, 2, 3], [0, 1, 2, 3])
        kw = {"share" + axis: a}
        b = fig.add_subplot(3, 1, 2, **kw)
        if how == "image":
            b.imshow([[0, 1], [1, 0]])
        elif how == "image extent":
            b.imshow([[0, 1], [1, 0]], extent=(0, 2, 0, 2))
        else:
            (b.set_xlim if axis == "x" else b.set_ylim)(0, 2, auto=True)
        if joiner == "empty":
            c = fig.add_subplot(3, 1, 3, **kw)
        else:
            c = fig.add_subplot(3, 1, 3); c.plot([5, 6], [5, 6]); (c.sharex if axis == "x" else c.sharey)(a)
        g = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
        return r(g(a)), r(g(c))
    return f
for axis in ("x", "y"):
    for how in ("image", "image extent", "set_lim auto"):
        for joiner in ("empty", "populated"):
            case("r6 %s then a %s joiner, %s" % (how, joiner, axis), r6_join_after_set(axis, how, joiner))
def r7_image_then_populated(axis):
    # (the image's own Axes joined by a sharer with data: the view autoscaled over both, the issue's case)
    def f():
        fig, (a, b) = plt.subplots(2, 1)
        a.imshow(np.arange(12).reshape(3, 4))
        b.plot([0, 10], [0, 1]) if axis == "x" else b.plot([0, 1], [0, 10])
        (b.sharex if axis == "x" else b.sharey)(a)
        g = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
        return r(g(a)), r(g(b))
    return f
for axis in ("x", "y"):
    case("r7 image then a populated sharer, %s" % axis, r7_image_then_populated(axis))
def r8_reference_line_in_range(axis):
    # (item 9: a reference line inside the joiner's bounds asks no autoscale (its bounds read when it is added), so
    # the image's view stays through the join, as matplotlib's)
    def f():
        fig, (a, b) = plt.subplots(2, 1)
        a.imshow([[0, 1], [1, 0]])
        b.plot([0, 1, 2, 3], [0, 1, 2, 3])
        (b.axvline if axis == "x" else b.axhline)(1)
        (b.sharex if axis == "x" else b.sharey)(a)
        g = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
        return r(g(a)), r(g(b))
    return f
for axis in ("x", "y"):
    case("r8 an in-range reference line on the joiner, %s" % axis, r8_reference_line_in_range(axis))
def r9_set_lim_then_join(auto, emit):
    # (#13450: set_xlim reads the view first, so the autoscale pending in the group is taken then, even with
    # emit=False; a later join with nothing pending leaves each sharer the view it shows, the joiner's data outside it)
    def f():
        fig, (a, b, c) = plt.subplots(3, 1)
        a.plot([1, 2], [0, 1]); b.plot([3, 4], [1, 0]); c.plot([15, 16], [0, 1])
        b.sharex(a); a.get_xlim(); b.plot([10, 11], [0, 1])
        a.set_xlim(0, 20, emit=emit, auto=auto)
        c.get_xlim(); c.sharex(a)
        return tuple(r(x.get_xlim()) for x in (a, b, c))
    return f
for auto in (False, True):
    for emit in (False, True):
        case("r9 set_xlim(emit=%s, auto=%s), then a join" % (emit, auto), r9_set_lim_then_join(auto, emit))
def r10_autoscale_keeps_pending(axis, how):
    # (Codex on #16267: autoscale(axis=...) or autoscale(False) reads no limits, so the joiner's data still pending
    # makes the join autoscale over both, as matplotlib's)
    def f():
        fig, (a, b) = plt.subplots(2)
        b.plot([2, 6], [2, 6])
        if how == "other axis":
            b.autoscale(axis="y" if axis == "x" else "x")
        else:
            b.autoscale(False)
        (b.sharex if axis == "x" else b.sharey)(a)
        g = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
        return r(g(b)), r(g(a))
    return f
for axis in ("x", "y"):
    for how in ("other axis", "off"):
        case("r10 autoscale %s, then a join, %s" % (how, axis), r10_autoscale_keeps_pending(axis, how))
def r11_decreasing_target():
    # (a target's decreasing view taken by the joiner in its direction)
    fig, (c, a, b) = plt.subplots(3)
    a.sharex(c); c.set_xscale("log"); c.set_xlim(2, 50); c.clear(); b.imshow([[1]]); a.get_xlim(); b.get_xlim()
    b.sharex(a)
    return r(a.get_xlim()), r(b.get_xlim())
case("r11 a decreasing target view, joined", r11_decreasing_target)
def r12_log_joiner():
    # (a log joiner takes the target's limits as set_xlim does before the scale: a nonpositive one ignored, warned)
    fig, (a, b) = plt.subplots(2)
    b.set_xscale("log"); b.plot([2, 6], [2, 6]); b.get_xlim()
    b.sharex(a)
    return r(b.get_xlim())
case("r12 a log joiner of a linear target", r12_log_joiner)
def r13_scale_change_then_join(axis, how):
    # (Codex on #16267: a scale change that changes the default limits reads the view (matplotlib's autoscale_view on
    # set_yscale), so nothing is pending at the join: the target keeps its view)
    def f():
        fig, (a, b) = plt.subplots(2)
        a.plot([0, 10], [1, 3]) if axis == "x" else a.plot([1, 3], [0, 10])
        (a.set_xlim if axis == "x" else a.set_ylim)(1, 10, auto=True)
        b.plot([2, 6], [1, 3]) if axis == "x" else b.plot([1, 3], [2, 6])
        (b.set_yscale if axis == "x" else b.set_xscale)("log")
        if how == "off":
            b.autoscale(False)
        else:
            b.autoscale(axis="y" if axis == "x" else "x", tight=True)
        (b.sharex if axis == "x" else b.sharey)(a)
        g = (lambda ax: ax.get_xlim()) if axis == "x" else (lambda ax: ax.get_ylim())
        return r(g(a)), r(g(b))
    return f
for axis in ("x", "y"):
    for how in ("tight", "off"):
        case("r13 a scale change, autoscale %s, then a join, %s" % (how, axis), r13_scale_change_then_join(axis, how))
def r14_empty_joiner():
    # (a pending autoscale over no data keeps the view, as matplotlib's autoscale_view)
    fig, (a, b) = plt.subplots(2)
    a.set_xlim(10, 20, auto=True); b.plot([], []); b.autoscale(axis="y"); b.sharex(a)
    return r(a.get_xlim()), r(b.get_xlim())
case("r14 an empty joiner, autoscale of the other axis, then a join", r14_empty_joiner)
