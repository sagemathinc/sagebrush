# What the view is when autoscaling is turned off before it is read (the one last shown), contours on reversed log axes and
# of arrays changed afterwards, and what plt.subplot and figure labels find. test/mpl_wrong_5_view_cases.out is what
# Matplotlib 3.11.1 prints.
import io, warnings
import matplotlib; matplotlib.use("agg")
import matplotlib.pyplot as P, numpy as np
r = lambda v: tuple(round(float(x), 4) + 0. for x in v)
def val(n, f):
    try: v = f()
    except Exception as e: v = type(e).__name__ + ": " + str(e)[:120]
    P.close("all"); print(n, v)
sv = lambda a: a.figure.savefig(io.BytesIO()); off = lambda a: a.set(autoscale_on=False); on = lambda a: a.set(autoscale_on=True)
offx = lambda a: a.set(autoscalex_on=False)
p1 = lambda a: a.plot([2, 6], [4, 12]); p2 = lambda a: a.plot([10, 20], [30, 40])
cf = lambda a: a.contourf([[0, 1], [2, 3]], extent=(2, 6, 4, 12)); im = lambda a: a.imshow([[1, 2], [3, 4]]); gx = lambda a: a.get_xlim(); gy = lambda a: a.get_ylim()
sx = lambda a: a.set_xlim(3, 5); sxa = lambda a: a.set_xlim(3, 5, auto=True); sxn = lambda a: a.set_xlim(3, 5, auto=None); iv = lambda a: a.invert_xaxis(); lg = lambda a: a.set_xscale("log"); cl = lambda a: a.cla()
tl = lambda a: a.figure.tight_layout(); mg = lambda a: a.set(xmargin=.3); tk = lambda a: a.set_xticks([0, 30]); br = lambda a: a.bar([1, 2], [3, 4]); at = lambda a: a.axis("tight"); ao = lambda a: a.axis("off"); av = lambda a: a.autoscale(); eq = lambda a: a.set_aspect("equal"); sc = lambda a: a.scatter([1, 5], [2, 9])
T = dict(cf=cf, cf_p=(cf, p2), cf_im=(cf, im), p_cf=(p1, cf), p_sv_p=(p1, sv, p2), p_gx_p=(p1, gx, p2), p_p=(p1, p2), im=im, im_p=(im, p2), sx_p=(sx, p2), sxa_p=(sxa, p2), sxn_p=(sxn, p2), p_sxa_p=(p1, sxa, p2), iv_p=(p1, iv, p2), lg_p=(p1, lg, p2), p_lg_sv=(p1, lg, sv, p2), cl_p=(p1, gx, cl, p2), cl=(p1, gx, cl), sv_cl=(p1, sv, cl, p2), tl_p=(p1, tl, p2), mg_p=(p1, gx, mg), tk_p=(p1, gx, tk), tk_p2=(p1, tk, p2), br_sv=(br, sv, p2), at_p=(p1, at, p2), av_p=(p1, av, p2), av_g=(p1, gx, av), eq_sv=(p1, eq, sv, p2), sc_sv=(sc, sv, p1), cf_mg=(cf, mg), cf_lg=(cf, lg), lg_cf=(lg, cf), sv0=(sv, p1), gy_p=(p1, gy, p2), cf2=(cf, lambda a: a.contourf([[0, 1], [2, 3]], extent=(0, 9, 0, 9))), sx_cf=(sx, cf), off_cf=(off, cf, on), cf_off_on=(cf, off, on, p2), text=(p1, sv, lambda a: a.text(50, 50, "a")), xl=(p1, gx, lambda a: a.axvline(30)), sy=(p1, lambda a: a.set_ylim(0, 1), p2))
for k, st in T.items():
    for w, o in (("xy", off), ("x", offx)):
        def go():
            a = P.gca()
            for s in (st if isinstance(st, tuple) else (st,)): s(a)
            o(a); return r(a.get_xlim()), r(a.get_ylim())
        val("f %s %s" % (k, w), go)
        def go2(): x = go2.a = P.gca(); [s(x) for s in (st if isinstance(st, tuple) else (st,))]; o(x); p2(x); on(x); return r(x.get_xlim()), r(x.get_ylim())
        val("g %s %s" % (k, w), go2)
def sh(*steps):
    f, (a, b) = P.subplots(1, 2, sharex=True)
    for s in steps: s(a, b)
    return r(a.get_xlim()), r(b.get_xlim())
A = lambda g: (lambda a, b: g(a)); B = lambda g: (lambda a, b: g(b))
for i, st in enumerate(((A(cf), A(offx)), (A(cf), B(offx)), (A(p1), B(gx), B(p2), A(offx)), (A(p1), A(gx), A(p2), B(offx)), (A(p1), A(sv), B(p2), A(offx)), (A(p1), B(cf), A(p2), A(offx)), (A(p1), B(sx), A(p2), A(offx)), (A(p1), B(sxa), A(p2), A(offx)), (A(p1), B(sxa), A(p2), B(offx)), (A(im), B(p2), B(offx)), (A(im), B(p2), A(offx)))):
    val("sh %d" % i, lambda: sh(*st))
K = dict(p1=p1, p2=p2, av=av, gx=gx, sc=sc, off=off, offx=offx, ax=lambda a: a.axvline(-4), avf=lambda a: a.autoscale(False))
def two(names):
    f, axs = P.subplots(1, 2, sharex=True, sharey=True)
    for n in names: K[n[1:]](axs[int(n[0])])
    return [r(b.get_xlim()) + r(b.get_ylim()) for b in axs]
for q in ("1sc 0av 0ax 1avf","1sc 0ax 1avf","1sc 0av 0ax 1off","1sc 0av 1p2 1avf","1sc 0ax 1offx","1sc 1gx 0p2 1offx 0gx","1sc 0p2 1off 0gx","1sc 0sc 1off","0sc 0ax 1off","1sc 0av 1off","0p1 0ax 1avf 1p2","0p1 1avf 0p2","1avf 0p1 0gx","0p1 0gx 0av 0ax 1avf","0p1 0gx 0ax 1avf","0p1 0p2 1avf"):
    val("two " + q, lambda: two(q.split()))
avf = K["avf"]
for k, st in dict(pl=(p1, avf), sv=(p1, sv, p2, avf), none=(av, avf, on), lines=(cf, lambda a: a.axhline(50), off, on), tight=(p1, at, p2), inv=(p1, iv, p2, avf)).items():
    val("autoscale False " + k, lambda: (lambda a: ([s(a) for s in st], r(a.get_xlim()), r(a.get_ylim())))(P.gca())[1:])
def px(setup, args, cols=(.05, .3, .7, .95), rows=(.05, .5, .95), mut=None, **k):
    a = P.figure(figsize=(4, 4), dpi=100).add_axes([0, 0, 1, 1]); a.contourf(*args, colors=["red", "blue", "lime"][:len(k["levels"]) - 1], **k); setup(a)
    if mut: mut()
    b = io.BytesIO(); a.figure.savefig(b); b.seek(0); q = P.imread(b)
    return " ".join("%02x%02x%02x" % tuple(int(round(float(c) * 255)) for c in q[min(399, int(400 * y)), int(400 * x)][:3]) for y in rows for x in cols), r(a.get_xlim()), r(a.get_ylim())
z = np.array([np.arange(101.)] * 11); zy = np.array([np.arange(101.)] * 11).T
for n, l1, l2 in (("inv", 100, 1), ("fwd", 1, 100), ("inv part", 60, 5)):
    for e in ((0, 100, 0, 10), (1, 100, 0, 10), (-5, 100, 0, 10), None, (100, 0, 0, 10)):
        val("p x %s %s" % (n, e), lambda: px(lambda a: (a.set_xscale("log"), a.set_xlim(l1, l2)), (z,), levels=[0, 19, 50, 100], extent=e))
    for e in ((0, 10, 0, 100), (0, 10, 1, 100), None):
        val("p y %s %s" % (n, e), lambda: px(lambda a: (a.set_yscale("log"), a.set_ylim(l1, l2)), (zy,), levels=[0, 19, 50, 100], extent=e))
    val("p xy %s" % n, lambda: px(lambda a: (a.set_xscale("log"), a.set_xlim(l1, l2), a.set_yscale("log"), a.set_ylim(l1, l2)), (z[:, :11] * 5 + zy[:11] * 5,), levels=[0, 19, 50, 100], extent=(0, 100, 0, 100)))
val("p back", lambda: px(lambda a: (a.set_xscale("log"), a.set_xlim(100, 1), a.figure.savefig(io.BytesIO()), a.set_xscale("linear"), a.set_xlim(100, 0)), (z,), levels=[0, 19, 50, 100], extent=(0, 100, 0, 10)))
def mut(which, first):
    x, y, zz, lv = np.arange(1., 101.), np.arange(1., 12.), np.array([np.arange(1., 101.)] * 11), np.array([1., 5, 30, 100])
    if which == "x2": x, y = np.meshgrid(x, y)
    def m():
        if which in "x2": x[...] = x * 10
        if which in "yx2": y[...] = y * 10
        if which == "z": zz[...] = zz * 3
        if which == "l": lv[...] = lv * 2
    lx = lambda a: (a.set_xscale("log"), a.set_yscale("log"))
    return px((lambda a: (m(), lx(a))) if first else lx, (x, y, zz), mut=None if first else m, levels=lv)
for w in ("x", "y", "z", "l", "x2"):
    for q in (0, 1): val("mut %s %d" % (w, q), lambda: mut(w, q))
val("lab", lambda: (P.figure(label=3), P.get_figlabels(), P.figure("3").number, P.gcf().get_label())[1:]); val("lab none", lambda: (P.subplots(label=None), P.get_figlabels())[1]); val("lab f", lambda: (P.figure(label=None), P.get_figlabels())[1]); val("lab set", lambda: (P.figure().set_label(5), P.get_figlabels())[1])
val("full", lambda: (lambda f: (lambda a: (a.set_title("c"), (lambda b: (a is b, len(f.axes), b.get_title()))(P.subplot(111, title="A")))[1])(f.add_axes([0, 0, 1, 1], title="A")))(P.figure()))
val("full2", lambda: (lambda f: (lambda a: P.subplot(111) is a)(f.add_axes([0, 0, 1, 1])))(P.figure())); val("proj none", lambda: (lambda a: P.subplot(111, projection=None) is a)(P.subplots()[1])); val("proj none2", lambda: (lambda a: P.subplot(111, projection=None) is a)(P.subplot(111)));  val("proj none3", lambda: (lambda a: P.subplot(111, projection=None) is a)(P.subplot(111, projection=None)))
zv = np.array([np.arange(1., 12.)] * 100).T * 9  # (rows that differ: the Y copied too)
def muty():
    x, y = np.arange(1., 101.), np.arange(1., 12.)
    return px(lambda a: a.set_yscale("log"), (x, y, zv), mut=lambda: y.__setitem__(slice(None), y * 10), levels=[0, 30, 60, 100])
val("mut y rows", muty)
# an Axes that autoscales a shared axis gives it to the others, whose own view is read then, their other axis too
sct = lambda a: a.scatter([2, 6], [4, 12]); fb = lambda a: a.fill_between([2, 6], [4, 12]); qv = lambda a: a.quiver([2, 6], [4, 12], [1, 1], [1, 2])
G = dict(sharex=lambda: P.subplots(2, 1, sharex=True)[1], sharey=lambda: P.subplots(1, 2, sharey=True)[1], twinx=lambda: (lambda a: (a, a.twinx()))(P.gca()), both=lambda: P.subplots(1, 2, sharex=True, sharey=True)[1])
C = dict(sct=sct, fb=fb, qv=qv, cf=cf, gx=gx, gy=gy, sx=sx, sy=lambda a: a.set_ylim(1, 9), lg=lg, lgy=lambda a: a.set_yscale("log"), im=im, at=at, av=lambda a: a.autoscale_view(), iv=iv, p2=p2, sxe=lambda a: a.set_xlim(3, 5, emit=False), avx=lambda a: a.autoscale_view(scaley=False))
def lim(a, b): return [r(q.get_xlim()) + r(q.get_ylim()) for q in (a, b)]
for g, mk in G.items():
    for n, f in C.items():
        for q in (0, 1):
            def go():
                a, b = mk(); p1(a); f(b)
                if q: p2(a)
                a.autoscale(False); return lim(a, b)
            val("read %s %s %d" % (g, n, q), go)
def mar(first, frz):
    f, (a, b) = P.subplots(2, 1, sharex=True, sharey=True); p1(a); a.set(xmargin=.2); [a, b][first].get_xlim(); p2(b); [a, b][frz].set(autoscale_on=False); return r([a, b][frz].get_xlim()), lim(a, b)
for i in (0, 1):
    for j in (0, 1): val("mar %d%d" % (i, j), lambda: mar(i, j))
for k in ("polar", "projection"):
    for v in (False, None): val("reuse %s %s" % (k, v), lambda: (lambda a: (P.subplot(111, **{k: v}) is a, len(P.gcf().axes)))(P.subplots()[1]))
# the view last read, kept by autoscale(False) whatever came since
_, (a, b) = P.subplots(2, sharex=True); b.plot([0, 5], [0, 5]); b.get_xlim(); a.set_xlim(1, 2, emit=False); b.plot([1, 10], [1, 5]); b.autoscale(False, axis='x'); print(r(b.get_xlim()), r(a.get_xlim()))
a = P.subplots()[1]; a.plot([0, 5], [0, 5]); a.autoscale(False); a.plot([1, 10], [1, 20]); print(r(a.get_xlim()), r(a.get_ylim()))
a = P.subplots()[1]; a.plot([0, 5], [0, 5]); a.autoscale(False, axis='x'); a.plot([1, 10], [1, 20]); print(r(a.get_xlim()), r(a.get_ylim()))
a = P.subplots()[1]; a.set_xlim(2, 4, auto=True); a.get_xlim(); a.plot([1, 10], [1, 10]); a.autoscale(False); print(r(a.get_xlim()))
a = P.subplots()[1]; a.set_xticks([-2, 2]); a.get_xlim(); a.plot([1, 10], [1, 10]); a.autoscale(False); print(r(a.get_xlim()))
a = P.subplots()[1]; a.plot([0, 5], [0, 5]); a.get_xlim(); a.autoscale(tight=True); a.plot([1, 10], [1, 10]); a.autoscale(False); print(r(a.get_xlim()))
a = P.subplots()[1]; a.plot([0, 5], [0, 5]); a.imshow([[1, 2], [3, 4]]); a.get_xlim(); a.plot([1, 10], [1, 10]); a.autoscale(False); print(r(a.get_xlim()))
_, (a, b) = P.subplots(2, sharex=True); a.plot([0, 5], [0, 5]); a.get_xlim(); b.plot([1, 10], [1, 10]); a.autoscale(False, 'x'); b.autoscale(False, 'x'); print(r(a.get_xlim()), r(b.get_xlim()))
a = P.subplots()[1]; a.invert_xaxis(); a.set_xscale('log'); a.get_xlim(); a.plot([1, 10], [1, 10]); a.autoscale(False); print(r(a.get_xlim()))
# clearing an Axes that shares an axis: the data limits it had count for the others until it gets data again
def pair(k): f = P.figure(); a = f.add_subplot(121); return a, f.add_subplot(122, **{"share" + c: a for c in k})
cg = lambda a: a.contourf([1, 10, 100], [1, 2, 4], [[1, 5, 3], [4, 2, 9], [7, 8, 0]])
big = lambda a: a.plot([1, 100], [1, 4]); sm = lambda a: a.plot([20, 40], [7, 9]); lt = lambda a: a.plot([0, 2], [0, 2])
gl = lambda a: a.get_xlim()
Z = dict(b=(B(big),), ab=(A(sm), B(big)), rb=(B(big), B(gl)), ra=(A(sm), B(big), A(gl)), lim=(B(big), B(sx)), inv=(B(big), B(iv)), off=(B(big), B(offx)), aoff=(B(big), A(offx)), cg=(B(cg),), log=(B(big), B(lg)), im=(B(im),))
Y = dict(no=(), a=(A(lt),), b=(B(lt),), av=(B(lambda a: a.axvline(30)),), boff=(B(avf), A(lt)))
for k in ("x", "y", "xy"):
    for n, st in Z.items():
        for m, en in Y.items():
            for q in (0, 1):
                # (not here: the Axes the others joined cleared while they are log, and a cleared log one given a single
                # positive value, whose equal limits matplotlib keeps)
                if n == "log" and (q == 0 or m == "b"): continue
                def go():
                    ab = pair(k)
                    for s in st: s(*ab)
                    ab[q].cla()
                    for s in en: s(*ab)
                    return lim(*ab)
                val("cla %s %s %s %d" % (k, n, m, q), go)
def prog(k, *steps):
    ab = pair(k)
    for s in steps: s(*ab)
    return lim(*ab)
val("twin off twice", lambda: (lambda a: (lambda b: (a.errorbar([1, 2], [3, 4], yerr=1), avf(b), avf(b), lim(a, b))[-1])(a.twinx()))(P.gca()))
val("axvline reads", lambda: prog("y", B(at0 := lambda a: a.autoscale()), A(lambda a: a.axvline(30)), B(avf)))
val("axvline reads 2", lambda: prog("y", B(at0), A(lambda a: a.axvline(30)), B(avf), A(lambda a: a.bar([4, 15, 16, 14], [18, 16, 14, 19])), B(cg)))
val("cla frozen", lambda: prog("x", B(lambda a: a.bar([17, 9], [2, 11])), A(lambda a: a.axhline(12)), B(cg), B(lambda a: a.autoscale_view()), B(avf), B(lambda a: a.cla())))
val("on off left", lambda: prog("xy", A(at0), A(avf), B(lambda a: a.set_xlim(left=6))))
val("off fill off", lambda: prog("y", B(lambda a: a.autoscale(False, "y")), B(lambda a: a.fill_between([2, 6], [0, 1], [3, 2])), A(avf)))
val("left bar log", lambda: prog("xy", A(lambda a: a.set_xlim(left=6)), B(lambda a: a.plot([6, 9], [12, 5])), A(lambda a: a.autoscale(False, "y")), A(lambda a: a.bar([3, 4], [3, -3])), A(lambda a: a.set_yscale("log")), B(lambda a: a.set_xlim(left=2))))
val("read on off", lambda: prog("x", B(gl), A(at0), B(offx)))
for v in (False, True): val("3d zorder %s" % v, lambda: P.figure().add_subplot(projection="3d", computed_zorder=v).computed_zorder)
# (both axes' property set at once on one of two Axes sharing x (and y): the other's limits are its own to autoscale)
def two(f, first, y, fixed, step):
    fig, (a, b) = P.subplots(2, sharex=True, sharey=y)
    if fixed:
        (a if step else b).set(xlim=(1, 7), ylim=(-1, 14)); b.plot([30, 60], [10, 90]); f(b)
        if step: b.plot([10, 70], [1, 2])
    else:
        a.plot([2, 6], [1, 2], "ro", ms=10); b.plot([2, 6], [4, 12])
        if step: a.get_xlim()
        f(b)
    return lim(a, b) if first == "a" else lim(b, a)
F0 = {"margins": lambda b: b.set(xmargin=.2, ymargin=.15), "xmargin": lambda b: b.set(xmargin=.2), "cut": lambda b: b.set(xmargin=-.1, ymargin=.15), "yx": lambda b: b.set(ymargin=.15, xmargin=.2), "auto": av, "on margin": lambda b: b.set(autoscale_on=True, xmargin=.3)}
F1 = {"on": on, "onx": lambda b: b.set(autoscalex_on=True), "ony": lambda b: b.set(autoscaley_on=True), "auto": av, "on margins": lambda b: b.set(autoscale_on=True, xmargin=.2, ymargin=.1), "onx ymargin": lambda b: b.set(autoscalex_on=True, ymargin=.2), "x then y": lambda b: (b.autoscale(axis="x"), b.autoscale(axis="y")), "axis": lambda b: b.axis("auto"), "none": lambda b: b.autoscale(None)}
for fixed, fs in enumerate((F0, F1)):
    for n, f in fs.items():
        for first in "ab":
            for y in (False, True):
                for step in (0, 1): val("two %s %s %s%s%s" % ("fixed" if fixed else "free", n, first, " sharey" if y else "", " later" if step else ""), lambda: two(f, first, y, fixed, step))
val("off on on empty", lambda: prog("x", B(offx), A(av), B(av)))
def child(*st):
    fig, (a, b) = P.subplots(2, sharex=True)
    b.plot([2, 6], [4, 12])
    for f in st: f(b)
    return b.plot([2, 3])[0].get_label()
val("label after cla", lambda: (child(cl), child(cl, lambda b: b.axvline(3)), child(cl, p1), child(gx, cl)))
