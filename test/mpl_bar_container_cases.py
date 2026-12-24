"""Bars: what Axes.bar, barh and hist return, matplotlib.container.BarContainer of matplotlib.patches.Rectangle (#4029),
their numbers, colors, labels and legends, set and copied and removed, as matplotlib 3.11.1's: run under CPython with
matplotlib and under Sagebrush (test/mpl-bar-container.test.ts)."""
import re
import warnings
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt, numpy as np, copy, pickle
def show(label, f):
    fig, ax = plt.subplots()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # (hatch is not drawn by Sagebrush yet, it says so)
        try:
            r = repr(f(ax))
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(label, "->", re.sub("0x[0-9a-f]+", "0x", r))
    plt.close("all")
def G(b): return [(p.get_x(), p.get_y(), p.get_width(), p.get_height()) for p in b]
def S(b): return [(tuple(round(float(v),4) for v in p.get_facecolor()), tuple(round(float(v),4) for v in p.get_edgecolor()), p.get_linewidth(), p.get_alpha(), p.get_fill(), p.get_label()) for p in b]
def L(ax): return tuple(round(float(v),6) for v in ax.get_xlim()+ax.get_ylim())
show("basic", lambda ax: (lambda b: (type(b).__name__, type(b).__module__, len(b), isinstance(b, tuple), repr(b), type(b[0]).__name__, type(b[0]).__module__, G(b), S(b), b.get_label(), b.orientation, b.datavalues, b.errorbar, str(b[0])))(ax.bar([1,2,3],[3,5,2])))
show("floats", lambda ax: G(ax.bar([0.5,1.5],[3.5,-5],bottom=[1,2])) + [L(ax)])
show("x0 rounding", lambda ax: G(ax.bar([3,4],[0.1,0.2],bottom=0.3)))
show("widths", lambda ax: G(ax.bar([1,2,3],[1,1,1],width=[0.1,0.2,0.3])) + [L(ax)])
show("width mismatch", lambda ax: ax.bar([1,2,3],[1,1,1],width=[0.1,0.2]))
show("height mismatch", lambda ax: ax.bar([1,2,3],[1,1]))
show("edge", lambda ax: G(ax.bar([1,2],[1,1],align="edge")))
show("edge neg", lambda ax: G(ax.bar([1,2],[1,1],width=-0.4,align="edge"))+[L(ax)])
show("bad align", lambda ax: ax.bar([1,2],[1,1],align="left"))
show("barh", lambda ax: (lambda b: (G(b), S(b), b.orientation, b.datavalues, L(ax)))(ax.barh([1,2],[3,4],height=0.5)))
show("barh edge", lambda ax: G(ax.barh([1,2],[3,4],align="edge"))+[L(ax)])
show("barh bcast", lambda ax: G(ax.barh([1,2,3],[3],left=[2]))+[L(ax)])
show("barh lefts neg", lambda ax: G(ax.barh([1,2],[3,-4],left=[1,0]))+[L(ax)])
show("barh mismatch", lambda ax: ax.barh([1,2,3],[3,4]))
show("barh cats", lambda ax: (G(ax.barh(["a","b","a"],[1,2,3])), L(ax), [t.get_text() for t in ax.get_yticklabels()]))
show("bar cats", lambda ax: (G(ax.bar(["a","b","a"],[1,2,3])), L(ax), [t.get_text() for t in ax.get_xticklabels()]))
show("barh colors", lambda ax: S(ax.barh([1,2],[3,4],color=["red","blue"])))
show("tops", lambda ax: (lambda b: (b.bottoms, b.tops, b.position_centers))(ax.bar([1,2],[3,-4],bottom=1)))
show("htops", lambda ax: (lambda b: (b.bottoms, b.tops, b.position_centers))(ax.barh([1,2],[3,-4],left=1)))
for n,c in [("facecolor",dict(facecolor="red")),("fc",dict(fc="red")),("both",dict(color="red",facecolor="blue")),("list",dict(color=["r","g"])),("one in list",dict(color=["r"])),("rgb",dict(color=(1,0,0))),("rgba",dict(color=(1,0,0,.5))),("pair",dict(color=("blue",.5))),("arr",dict(color=np.array([[1,0,0,1],[0,1,0,.5]]))),("none",dict(color="none")),("empty",dict(color=[])),("bad",dict(color="bogus")),("bad list",dict(color=["r","bogus"])),("gray",dict(color="0.5")),("w none",dict(color=["r","none"])),
  ("alpha",dict(color=(1,0,0,.5),alpha=.3)),("alpha1",dict(alpha=1)),("alpha2",dict(alpha=2)),("alphas",dict(alpha="a")),("alphal",dict(alpha=[.1,.2,.3])),("fill",dict(fill=False)),("fill ec",dict(fill=False,edgecolor="g",lw=2)),("ec list",dict(edgecolor=["red","blue"])),("ec list alpha",dict(edgecolor=["red","blue"],alpha=.5)),("ec none",dict(edgecolor="none")),("ec bad",dict(edgecolor="bogus")),("lw list",dict(linewidth=[2,3,1])),("lw",dict(lw=2)),("lw none",dict(lw=None)),("lws none",dict(lw=[None,2,3])),("both lw",dict(lw=1,linewidth=2)),("unknown",dict(foo=1)),("labels",dict(label=["a","b","c"])),("labels2",dict(label=["a","b"])),("label",dict(label="z")),("label int",dict(label=5)),("ls",dict(ls="--",edgecolor="k")),("cycle",dict(color="C3")),("hatch",dict(hatch="/")),("zorder",dict(zorder=5)),("ec cyc",dict(ec="C1"))]:
    def f(ax, c=c):
        b = ax.bar([1,2,3],[1,2,3],**c)
        return S(b), b.get_label(), b[0].get_zorder()
    show("bar "+n, f)
def bad(name, c):
    def f(ax):
        m=getattr(ax,name); ax.set_xlim(auto=True)
        a = ([1,2],[3,4]) if name!="hist" else ([1,2,3],)
        try: m(*a, label="q", alpha=2, **c)
        except ValueError as e: return str(e), len(ax.patches), len(ax.containers), L(ax)
    show("rejected alpha "+name, f)
for n in ("bar","barh"): bad(n,{})
show("hist", lambda ax: (lambda r: (r[0], r[1], repr(r[2]), G(r[2]), S(r[2]), r[2].get_label(), r[2].datavalues, r[2].orientation))(ax.hist([1,2,2,3],bins=2)))
show("hist3", lambda ax: (lambda r: (len(r[2]), G(r[2])))(ax.hist([1,2,2,3,3,3],bins=3,label="demo",color="green",edgecolor="black",lw=2)))
show("hist3 s", lambda ax: (lambda r: (S(r[2]), r[2].get_label()))(ax.hist([1,2,2,3,3,3],bins=3,label="demo",color="green",edgecolor="black",lw=2,alpha=.5)))
rng = np.random.default_rng(0); D = rng.normal(size=100)
show("hist rng", lambda ax: (lambda r: G(r[2]))(ax.hist(D,bins=7)))
show("hist rng dens", lambda ax: (lambda r: G(r[2]))(ax.hist(D,bins=[-2,-1,0,.5,3],density=True)))
show("hist many", lambda ax: (lambda r: (len(r[2]), repr(r[2]), isinstance(r[2], list), [G(c) for c in r[2]], [S(c)[0] for c in r[2]], [c.get_label() for c in r[2]], r[2][0][0], len(ax.patches), len(ax.containers)))(ax.hist([[1,2,2],[2,3,3,4]],bins=3,label=["a","b"])))
show("hist stacked", lambda ax: (lambda r: ([G(c) for c in r[2]], [c.datavalues for c in r[2]]))(ax.hist([[1,2,2],[2,3,3,4]],bins=3,stacked=True)))
show("hist empty", lambda ax: (lambda r: (len(r[2]), G(r[2])))(ax.hist([],bins=2)))
def edit(ax):
    b = ax.bar([1,2],[1,2]); lim = L(ax); b[1].set_height(10); b[0].set_width(3); b[0].set_x(-2); b[0].set_y(1)
    a = (lim == L(ax), L(ax), G(b)); b[0].set_xy((5,6)); b[1].set_bounds(1,2,3,4); return a, G(b), b[0].xy, b[1].get_center(), str(b[1]), L(ax)
show("edit", edit)
def style(ax):
    b = ax.bar([1,2,3],[1,2,3],color=["r","g","b"]); b[0].set_facecolor("y"); b[1].set_edgecolor("k"); b[1].set_linewidth(3); b[2].set_alpha(.25); b[0].set_color("m"); b[2].set_fill(False); b[1].set_label("w"); return S(b)
show("style", style)
def cp(ax):
    b = ax.bar([1,2],[1,2],color="r"); c = copy.copy(b); d = copy.deepcopy(b); e = pickle.loads(pickle.dumps(b)); r = copy.copy(b[0]); r.set_height(9); r.set_facecolor("b")
    d[0].set_height(7); return [(type(v).__name__, len(v), G(v), v.orientation, v.get_label(), v.datavalues) for v in (b,c,d,e)], c[0] is b[0], d[0] is b[0], r.get_height(), S(b)[0], type(d.patches).__name__
show("copies", cp)
def rem(ax):
    b = ax.bar([1,2,3],[1,2,3],label="t"); c = ax.bar([1],[4]); n = [len(ax.patches), len(ax.containers), [k.get_label() for k in ax.containers]]; b[1].remove(); n += [len(ax.patches), len(b), b[1].axes, b[0].axes is ax, L(ax)]; c.remove(); n += [len(ax.patches), len(ax.containers), L(ax)]
    try: b[1].remove()
    except Exception as e: n += [type(e).__name__]
    b[0].set_visible(False); n += [b[0].get_visible(), b[2].get_visible(), ax.patches[0] is b[0]]; return n
show("remove", rem)
def leg(ax, f):
    f(ax); l = ax.legend(); return [t.get_text() for t in l.get_texts()], [(type(h).__name__, tuple(round(float(v),3) for v in h.get_facecolor()), tuple(round(float(v),3) for v in h.get_edgecolor()), h.get_linewidth()) for h in l.legend_handles]
show("leg1", lambda ax: leg(ax, lambda ax: ax.bar([1,2],[1,2],label="A",color=["r","g"],edgecolor="k")))
show("leg2", lambda ax: leg(ax, lambda ax: ax.bar([1,2],[1,2],label=["A","B"],color=["r","g"])))
show("leg3", lambda ax: leg(ax, lambda ax: ax.hist([1,2,2],bins=2,label="H")))
show("leg4", lambda ax: leg(ax, lambda ax: (ax.bar([1,2],[1,2],label="A"), ax.plot([1,2],label="L"), ax.hist([1,2],bins=2,label="H"))))
def leg5(ax):
    b = ax.bar([1,2],[1,2],color=["r","b"]); l = ax.legend(b, ["one","two"]); m = ax.legend([b],["all"]); b.set_label("late"); n = ax.legend(); return [[t.get_text() for t in q.get_texts()] for q in (l,m,n)], [h.get_facecolor() for h in l.legend_handles]
show("leg5", leg5)
def annot(ax):
    ax.bar(["x","y"],[3,4.5]); return [f"{p.get_height():.1f}" for p in ax.patches], [p.get_x()+p.get_width()/2 for p in ax.patches]
show("annot", annot)
show("yerr", lambda ax: (lambda b: (repr(b.errorbar), L(ax), [repr(c) for c in ax.containers], b.get_label()))(ax.bar([1,2],[3,4],yerr=[.5,1],capsize=4)))
show("xerr h", lambda ax: (lambda b: (repr(b.errorbar), L(ax)))(ax.barh([1,2],[3,4],xerr=.5,ecolor="r")))
show("log", lambda ax: (ax.bar([1,2],[10,1000],log=True), ax.get_yscale(), L(ax)))
show("logh", lambda ax: (ax.barh([1,2],[10,1000],log=True), ax.get_xscale(), L(ax)))
show("empty", lambda ax: (repr(ax.bar([],[])), L(ax)))
show("scalar", lambda ax: (G(ax.bar(1,2)), L(ax)))
show("nan", lambda ax: (G(ax.bar([1,2],[np.nan,2])), L(ax)))
show("ctr user", lambda ax: (lambda c: (repr(c), c.get_label(), c.patches, c.datavalues, c.orientation))(__import__("matplotlib.container").container.BarContainer([1,2], label="u")))
def rc(ax):
    with plt.rc_context({"patch.force_edgecolor":True,"patch.edgecolor":"red","patch.linewidth":3}): return S(ax.bar([1],[1]))
show("rc", rc)
show("axes", lambda ax: (lambda b: (b[0].axes is ax, b[0] in ax.patches, ax.patches[1] is b[1], ax.containers[0] is b))(ax.bar([1,2],[1,2])))
show("cla", lambda ax: (lambda b: (ax.cla(), len(ax.patches), len(ax.containers), b[0].axes))(ax.bar([1,2],[1,2])))
show("stackbar", lambda ax: [G(b) for b in (ax.bar(["a","b"],[1,2]), ax.bar(["a","b"],[3,4],bottom=[1,2]))]+[L(ax)])
# numbers of odd kinds
show("bool", lambda ax: [float(v) for t in G(ax.bar([1,2],[True,False])) for v in t])
show("np scalar", lambda ax: G(ax.bar(np.int64(3), np.float64(2.5))))
show("range", lambda ax: G(ax.bar(range(3), range(3))))
show("gen labels tuple", lambda ax: S(ax.bar((1,2),(1,2),label=("a",None)))[1][5])
show("2 calls same cats", lambda ax: (ax.bar(["a","b"],[1,2]), G(ax.bar(["b","a"],[3,4])), [t.get_text() for t in ax.get_xticklabels()]))
show("numpy strs", lambda ax: G(ax.bar(np.array(["u","v"]),np.array([1,2]))))
show("cat widths", lambda ax: G(ax.bar(["u","v"],[1,2],width=[.1,.2])))
show("none bottom", lambda ax: G(ax.bar([1],[1],bottom=None)))
show("width 0", lambda ax: (G(ax.bar([1,2],[1,2],width=0)), L(ax)))
show("zero heights", lambda ax: (G(ax.bar([1,2],[0,0])), L(ax)))
show("inf", lambda ax: (G(ax.bar([1,2],[np.inf,2]))))
show("legend handles=bars", lambda ax: [t.get_text() for t in ax.legend(handles=ax.bar([1,2],[1,2])).get_texts()])
show("legend handles=[bars]", lambda ax: [t.get_text() for t in ax.legend(handles=[ax.bar([1,2],[1,2],label="k")]).get_texts()])
show("legend labels only", lambda ax: (ax.bar([1,2],[1,2]), ax.hist([1,2],bins=2), [t.get_text() for t in ax.legend(["p","q","r"]).get_texts()])[-1])
show("legend labels only per bar", lambda ax: (ax.bar([1,2],[1,2],label=["a","b"]), [t.get_text() for t in ax.legend(["p","q","r"]).get_texts()])[-1])
def setlab(ax):
    n, e, b = ax.hist([1,2,2],bins=2,label="x"); b.set_label("cont"); b[1].set_label("second"); return [t.get_text() for t in ax.legend().get_texts()]
show("hist labels", setlab)
show("legend patch", lambda ax: (lambda h: (h.get_facecolor(), h.get_edgecolor(), h.get_linewidth(), h.get_alpha(), h.get_fill()))((ax.bar([1],[1],label="z",alpha=.5,edgecolor="g",lw=4,fill=False), ax.legend())[1].legend_handles[0]))
show("setattrs", lambda ax: (lambda b: (b[0].set_label(None), b[0].get_label(), b[0].set_linewidth(None), b[0].get_linewidth(), b[0].set_edgecolor(None), b[0].get_edgecolor(), b[0].set_facecolor(None), b[0].get_facecolor()))(ax.bar([1],[1],color="r",ec="b",lw=4)))
show("bad set", lambda ax: ax.bar([1],[1])[0].set_facecolor("bogus"))
show("bad alpha set", lambda ax: ax.bar([1],[1])[0].set_alpha(3))
def other(ax):
    f2, a2 = plt.subplots(); b = ax.bar([1],[1]); a2.add_patch(b[0])
show("add to other fig", other)
def cpadd(ax):
    b = ax.bar([1,2],[1,2]); c = copy.copy(b[0]); c.set_height(5);
    f2, a2 = plt.subplots(); c.axes = None;
    return len(ax.patches), b[0].get_height()
show("copy", cpadd)
from matplotlib.patches import Rectangle
def addr(ax):
    r = ax.add_patch(Rectangle((0,0),2,1)); ax.autoscale_view(); l = L(ax); r.set_width(9); r.set_xy((1,1)); q=(l==L(ax), r.get_xy(), r.get_width(), str(r), len(ax.patches)); r.remove(); return q + (len(ax.patches), r.axes, l == L(ax))
show("add_patch rect", addr)
show("Rectangle", lambda ax: (lambda r: (r.get_xy(), r.get_width(), r.get_bbox().bounds if hasattr(r,"get_bbox") else None, r.xy, r.get_angle(), r.get_corners().tolist(), r.get_center().tolist()))(Rectangle((0,1),2,3,angle=90)))
show("remove unattached", lambda ax: Rectangle((0,0),1,1).remove())
show("yerr many", lambda ax: (ax.bar([1,2],[3,4],yerr=[[.1,.2],[.3,.4]],error_kw=dict(lw=2,capsize=3,ecolor="r"),label="E"), L(ax), [t.get_text() for t in ax.legend().get_texts()])[1:])
show("yerr bad", lambda ax: ax.bar([1,2],[3,4],yerr=[1,2,3]))
show("yerr neg", lambda ax: ax.bar([1,2],[3,4],yerr=-1))
show("yerr zorder", lambda ax: (lambda b: [round(float(a.get_zorder()),3) for a in b.errorbar[2]])(ax.bar([1,2],[3,4],yerr=1,zorder=3)))
show("empties", lambda ax: (len(ax.bar([],[1])), len(ax.bar([1],[])), len(ax.barh([],[]))))
show("empty mism", lambda ax: ax.bar([],[1,2]))
show("barh pos", lambda ax: G(ax.barh(width=[1,2],y=[1,2])))
show("list set", lambda ax: (lambda b: (b.get_children()[0] is b[0], b.index(b[1]), b[0:1], b+(1,) == tuple(b)+(1,)))(ax.bar([1,2],[1,2])))
show("deep fig", lambda ax: (ax.bar([1,2],[1,2]), (lambda f: (f.axes[0].patches[0].set_height(9), f.axes[0].patches[0].get_height(), ax.patches[0].get_height(), f.axes[0].containers[0][0] is f.axes[0].patches[0]))(copy.deepcopy(ax.figure)))[1])
show("pickled fig", lambda ax: (ax.bar([1,2],[1,2]), (lambda f: (len(f.axes[0].patches), f.axes[0].containers, f.axes[0].patches[1].axes is f.axes[0]))(pickle.loads(pickle.dumps(ax.figure))))[1])
show("color series", lambda ax: S(ax.bar([1,2],[1,2],color=matplotlib.colormaps["viridis"]([0.1,0.9]))))
show("hist color exact", lambda ax: ax.hist([1,2],bins=2,color=(.1,.2,.3),edgecolor=(.4,.5,.6))[2][0].get_facecolor()+ax.hist([1,2],bins=2,color=(.1,.2,.3),edgecolor=(.4,.5,.6))[2][0].get_edgecolor())
show("hist many edges", lambda ax: [(c[0].get_edgecolor(), c[1].get_linewidth(), c[1].get_facecolor()) for c in ax.hist([[1,2],[2,3]],bins=2,color=["r",(.1,.2,.3)],edgecolor=["k","g"],linewidth=[2,3])[2]])
show("hist cumulative", lambda ax: G(ax.hist([1,2,2,5],bins=4,cumulative=True,density=True)[2]))
show("hist ints edges", lambda ax: G(ax.hist([1,2,2,5],bins=[0,2,6])[2]))
show("hist weights", lambda ax: G(ax.hist([[1,2],[3,4]],bins=2,weights=[[1,2],[3,4]],stacked=True,density=True)[2][1]))
show("hist rejected type", lambda ax: ax.hist([1],alpha="x"))
show("bar containers mix", lambda ax: (ax.bar([1],[1]), ax.errorbar([1],[1],yerr=.1), ax.hist([1,2],bins=2), [type(c).__name__ for c in ax.containers])[-1])
