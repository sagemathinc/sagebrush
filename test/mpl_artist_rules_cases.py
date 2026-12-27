"""Bars, histograms, texts, titles, subplots, grids, figures, anchors and shared norms, as matplotlib's: what each call
returns, sets or refuses (test/mpl-artist-rules.test.ts; the reference in test/mpl-oracle.json is matplotlib 3.11.1's)."""
import copy
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.gridspec import GridSpec


def r(v):
    if isinstance(v, (tuple, list, np.ndarray)): return "(" + ", ".join(r(x) for x in v) + ")"
    if isinstance(v, (float, np.floating)): return "%.4g" % float(v)
    if isinstance(v, np.integer): return repr(int(v))
    return repr(v)


def T(n, f):
    plt.close("all"); fig, ax = plt.subplots()
    try: print(n, r(f(fig, ax)))
    except Exception as e: print(n, type(e).__name__, str(e)[:110])


def w(a): return [round(float(v), 4) for v in a.get_position().bounds]


def c1(f, a):
    a.text(.25,.25,"Hello",fontdict={"fontsize":8,"color":"red","rotation":30},fontsize=18,color="blue",rotation=60)
T("r01", c1)
T("r02", lambda f,a: (len(a.bar([1],[2],data={})), len(a.barh([1],[2],data={}))))
T("r02b", lambda f,a: [p.get_height() for p in a.bar("x","y",data={"x":[1,2],"y":[3,4]})])
T("r03", lambda f,a: (len(a.bar([1],[2],angle=0)), a.get_xlim(), a.get_ylim()))
T("r03b", lambda f,a: (len(a.bar([1],[2],angle=30)), a.get_xlim(), a.get_ylim()))
T("r04", lambda f,a: (len(a.bar([1],[2],yerr=1,capsize=4,zorder=3)), a.get_ylim()))
T("r04b", lambda f,a: (len(a.barh([1],[2],xerr=1,zorder=3,error_kw={"zorder":3})), a.get_xlim()))
def c5(f,a):
    p=a.bar([1],[2],visible=False,color="#af13cc")[0]; v=p.get_visible(); p.set_visible(True); return v, p.get_visible()
T("r05", c5)
T("r05b", lambda f,a: a.bar([1],[2],visible=False,color="#af13cc")[0].get_visible())
def c6(f,a):
    p=a.hist([1],bins=1,facecolor="red",fill=False,log=True,zorder=7)[2][0]
    return p.get_facecolor(), p.get_fill(), p.get_zorder(), a.get_yscale()
T("r06", c6)
T("r06b", lambda f,a: a.hist([1],bins=1,visible=False)[2][0].get_visible())
T("r07", lambda f,a: a.hist([1],bins=1,typo=5))
T("r08", lambda f,a: (type(a.hist([1],bins=[1])[2]).__name__, len(a.containers)))
def c9(f,a):
    a.bar([1],[1]); v=a.containers; a.bar([2],[1]); return len(v), len(a.containers), v is a.containers
T("r09", c9)
T("r10", lambda f,a: (a.errorbar([1],[2],fmt="none") and None, len(a.containers)))
T("r11", lambda f,a: (a.bar([1],[1],yerr=.2,label="_container0").get_label(), [c.get_label() for c in a.containers]))
def c12(f,a):
    p=a.bar([1],[2],label="A",ls="--",ec="red")[0]; a.legend(); s=p.get_linestyle(); p.set_linestyle(":"); p.set_zorder(5); t=p.get_linestyle(), p.get_zorder(); p.set_linestyle("--"); return s, t
T("r12", c12)
def c13(f,a):
    a.bar(["a","b"],[2,3],tick_label=["Apple","Banana"]); a.bar(["b","a"],[2,3]); f.canvas.draw(); return [t.get_text() for t in a.get_xticklabels()]
T("r13", c13)
def c14(f,a):
    f=plt.figure(); f.subplots(1,2,width_ratios=[3,1]); b=f.subplots(1,2); return [w(x) for x in b]
T("r14", c14)
def c15(f,a):
    f=plt.figure(); x=plt.subplot(223); plt.subplot(2,2,(1,2)); return plt.subplot(223) is x, len(f.axes)
T("r15", c15)
def c16(f,a):
    try: f.add_subplot(122,not_a_prop=1)
    except AttributeError: e=1
    return e, len(f.axes), plt.gca() is a
T("r16", c16)
def c17(f,a):
    f.add_subplot(122); f.add_subplot(a); return plt.gca() is a, len(f.axes)
T("r17", c17)
T("r18", lambda f,a: f.add_subplot(GridSpec(2,2)[1.5]) and 1)
T("r18b", lambda f,a: f.add_subplot(GridSpec(2,2)[0.5,1]) and 1)
def c19(f,a):
    g=f.add_gridspec(1,2); b=f.add_subplot(g[0]); g.set_width_ratios([3,1]); return w(b), w(f.add_subplot(g[1]))
T("r19", c19)
def c20(f,a):
    a.plot([1,2]); plt.figure(3); g=plt.figure(f,clear=True); return g is f, len(f.axes)
T("r20", c20)
def c21(f,a):
    g=plt.figure(2); f.set_label("same"); g.set_label("same"); plt.figure(1); n=plt.figure("same").number; plt.close("same"); return n, plt.get_fignums()
T("r21", c21)
def c22(f,a):
    a.set_aspect("equal",anchor="E"); a.cla(); f.canvas.draw(); return a.get_anchor(), w(a)
T("r22", c22)
for i, v in enumerate((2, ".5", -1, None, .5)):
    T("r23%s" % "abcde"[i], lambda f,a: a.text(0,0,"t",alpha=v).get_alpha())
    T("r23%s" % "fghij"[i], lambda f,a: a.annotate("t",(0,0),alpha=v).get_alpha())
    T("r23%s" % "klmno"[i], lambda f,a: a.text(0,0,"t").set_alpha(v))
def c24(f,a):
    a.set_title("middle",alpha=.4); t=a.set_title("left",loc="left",fontweight="bold"); return t.get_text(), a.get_title(), a.get_title("left")
T("r24", c24)
def c25(f,a):
    plt.close("all"); f,(a,b)=plt.subplots(1,2); n=matplotlib.colors.Normalize(); i=a.imshow([[5.]],norm=n,cmap="gray"); j=b.imshow([[5.]],norm=n,cmap="gray"); f.colorbar(i,ax=a); f.canvas.draw(); return i.get_clim(), j.get_clim()
T("r25", c25)
def c26(f,a):
    p=a.bar([1],[2],color="#af13cc")[0]; p.set_visible(False); p.remove(); a.add_patch(p); return p.get_visible()
T("r26", c26)
# text
T("t3", lambda f,a: a.text(0,0,"t",fontdict={"size":7}).get_fontsize())
T("t4", lambda f,a: a.text(0,0,"t",{"size":7},size=12).get_fontsize())
T("t5", lambda f,a: a.annotate("t",(0,0),size=8,fontsize=9))
T("t6", lambda f,a: a.set_title("t",fontdict={"fontsize":7},fontsize=11).get_fontsize())
T("t7", lambda f,a: a.set_title("t",alpha=3))
T("t8", lambda f,a: a.text(0,0,"t",alpha=float("nan")))
T("t10", lambda f,a: a.text(0,0,"t",alpha=np.float32(.5)).get_alpha())
T("t11", lambda f,a: a.text(0,0,"t",alpha=[.5]))
# bars
T("b1", lambda f,a: a.bar([1],[2],zorder=9)[0].get_zorder())
T("b2", lambda f,a: a.bar([1],[2],zorder=9,yerr=1).errorbar.lines[2][0].get_zorder())
T("b3", lambda f,a: a.bar([1],[2],typo=1))
T("b5", lambda f,a: [p.get_width() for p in a.barh("y","w",data={"y":[1,2],"w":[3,4]})])
T("b6", lambda f,a: a.bar("x","y",data={"x":[1,2],"y":[3,4]},label="y").get_label())
T("b7", lambda f,a: [t.get_text() for t in (a.bar(["a","b"],[1,2]) and a.legend().get_texts())])
T("b8", lambda f,a: [p.get_angle() for p in a.bar([1,2],[1,2],angle=45)])
T("b9", lambda f,a: (len(a.bar([1],[2],angle=90)), a.get_xlim(), a.get_ylim()))
T("b10", lambda f,a: (len(a.barh([1],[2],angle=-30)), a.get_xlim(), a.get_ylim()))
T("b11", lambda f,a: (a.bar([1],[2],visible=False) and a.get_xlim(), a.get_ylim()))
def b12(f,a):
    c=a.bar([1,2],[2,3]); c.remove(); return len(a.containers), len(a.patches)
T("b12", b12)
def b13(f,a):
    v=a.containers; a.bar([1],[2]); a.cla(); return len(v), len(a.containers)
T("b13", b13)
def b14(f,a):
    p=a.bar([1],[2])[0]; o=[]
    for s in ("--","dashed",":","dotted","-.","dashdot","-","solid","None"," ","",(0,(1,2)),"bad",3):
        try: p.set_linestyle(s); o.append(p.get_linestyle())
        except Exception as e: o.append(type(e).__name__)
    return o
T("b14", b14)
T("b15", lambda f,a: [p.get_linestyle() for p in a.bar([1,2],[1,2],linestyle=":")])
T("b16", lambda f,a: a.bar([1],[2],ls="--",linestyle=":"))
T("b17", lambda f,a: (a.bar(["a","b","c"],[1,2,3],tick_label=["x","y","z"]) and a.bar(["c","d"],[1,1]) and None, [t.get_text() for t in a.get_xticklabels()]))
T("b19", lambda f,a: (a.barh(["a","b"],[1,2],tick_label=["x","y"]) and a.barh(["b","a"],[1,2]) and None, [t.get_text() for t in a.get_yticklabels()]))
T("b20", lambda f,a: a.bar([1],[2],yerr=1,error_kw={"zorder":5,"label":"e"}).errorbar.get_label())
T("b21", lambda f,a: [c.get_label() for c in (a.errorbar([1],[2],yerr=1),a.errorbar([1],[2],label="q"),a.errorbar([1],[2]))])
def b22(f,a):
    p=a.bar([1],[2])[0]; q=copy.copy(p); q.set_visible(False); q.set_zorder(4); return p.get_visible(), p.get_zorder(), q.get_visible(), q.get_zorder()
T("b22", b22)
T("b23", lambda f,a: a.bar([1,2],[1,2],data={"x":1}) and len(a.patches))
# hist
T("h1", lambda f,a: a.hist([1,2,2],bins=2,zorder=4)[2][1].get_zorder())
T("h2", lambda f,a: a.hist("q",bins=2,data={"q":[1,2,2]})[0])
T("h3", lambda f,a: (a.hist([1,2,2],bins=2,log=True) and None, a.get_yscale(), a.get_ylim()))
T("h4", lambda f,a: a.hist([1,2],bins=2,histtype="step",typo=1))
T("h5", lambda f,a: a.hist([1,2],bins=2,color="g",facecolor="r")[2][0].get_facecolor())
T("h6", lambda f,a: a.hist([1,2],bins=2,fc="r",ec="k")[2][0].get_edgecolor())
T("h7", lambda f,a: [p.get_label() for p in a.hist([[1,2],[2,3]],bins=2,label=["a","b"])[2]])
T("h8", lambda f,a: type(a.hist([],bins=3)[2]).__name__)
# figures, grids
T("g1", lambda f,a: f.add_subplot(224,typo=1))
T("g2", lambda f,a: (f.add_subplot(5)))
T("g3", lambda f,a: f.add_subplot(2,2,5))
T("g4", lambda f,a: f.add_subplot(2,2,0))
T("g5", lambda f,a: f.add_subplot(2,2,(3,1)))
T("g6", lambda f,a: f.add_subplot(2.0,2,1))
T("g7", lambda f,a: f.add_subplot(GridSpec(2,2)["a"]))
T("g8", lambda f,a: f.add_subplot(GridSpec(2,2)[4]))
T("g9", lambda f,a: f.add_subplot(GridSpec(2,2)[2,0]))
T("g10", lambda f,a: w(f.add_subplot(GridSpec(2,2)[-1])))
T("g11", lambda f,a: w(f.add_subplot(GridSpec(3,3)[1:,:2])))
T("g12", lambda f,a: w(f.add_subplot(GridSpec(3,3)[::2,0])))
T("g13", lambda f,a: w(f.add_subplot(GridSpec(2,2)[np.int64(1),True])))
T("g14", lambda f,a: w(f.add_subplot(GridSpec(2,2,width_ratios=[1,3],wspace=.5)[0,1])))
T("g15", lambda f,a: GridSpec(2,2,width_ratios=[1]))
T("g16", lambda f,a: GridSpec(0,2))
T("g17", lambda f,a: GridSpec(2,1.5))
def g18(f,a):
    f.clf(); b=[f.add_subplot(2,2,i) for i in (1,2,3,4)]; f.subplots_adjust(wspace=.6,left=.2); return [w(x) for x in b]
T("g18", g18)
def g19(f,a):
    f.clf(); g=f.add_gridspec(2,2); x=f.add_subplot(g[0,:]); y=f.add_subplot(g[1,0]); f.subplots_adjust(hspace=.7,right=.8); return w(x), w(y)
T("g19", g19)
def g20(f,a):
    f.clf(); g=f.add_gridspec(1,2); s=g[0].subgridspec(2,1,hspace=0); return [w(f.add_subplot(q)) for q in (s[0],s[1],g[1])]
T("g20", g20)
def g21(f,a):
    f.clf(); g=f.add_gridspec(2,2); b=g.subplots(sharex=True); return b.shape, [w(x) for x in b.flat]
T("g21", g21)
def g22(f,a):
    f.clf(); x=plt.subplot(1,2,1); y=plt.subplot(2,2,1); z=plt.subplot(1,2,1); return z is x, len(f.axes)
T("g22", g22)
def g23(f,a):
    f.clf(); x=plt.subplot(121); x.set_position([.1,.1,.2,.2]); f.subplots_adjust(left=.3); return w(x), plt.subplot(121) is x
T("g23", g23)
def g26(f,a):
    x=f.add_axes([.1,.1,.2,.2]); plt.sca(a); f.add_axes(x); return plt.gca() is x, len(f.axes)
T("g26", g26)
# figure()
T("f1", lambda f,a: (plt.figure("n").number, plt.figure("n").number, plt.get_figlabels()))
T("f2", lambda f,a: (plt.figure(1,clear=True) is f, len(f.axes)))
T("f3", lambda f,a: plt.figure("1").number)
T("f4", lambda f,a: (f.set_label("z"), plt.close("z"), plt.get_fignums()))
T("f5", lambda f,a: (plt.figure(4) and None, plt.close(f), plt.get_fignums(), plt.fignum_exists(1)))
T("f6", lambda f,a: plt.figure(-3).number)
T("f7", lambda f,a: plt.close(1.5))
# anchors
def an1(f,a):
    a.set_anchor("NW"); a.set_aspect("equal"); f.canvas.draw(); return a.get_anchor(), w(a)
T("a1", an1)
T("a2", lambda f,a: a.set_anchor("Q"))
def an5(f,a):
    f.clf(); a,b=f.subplots(1,2,sharey=True); a.set_aspect("equal",anchor="S"); f.canvas.draw(); return a.get_anchor(), b.get_anchor(), w(a)
T("a5", an5)
# titles
def ti(f,a):
    for l in ("left","center","right"): a.set_title(l,loc=l,fontsize=8,color="r",alpha=.3)
    a.set_title("",loc="left"); return [a.get_title(l) for l in ("left","center","right")]
T("i1", ti)
# norms
def n1(f,a):
    n=matplotlib.colors.Normalize(); i=a.imshow([[1.,2.]],norm=n); j=a.imshow([[5.,9.]],norm=n); return i.get_clim(), j.get_clim(), (n.vmin,n.vmax)
T("n1", n1)
def n2(f,a):
    i=a.imshow([[3.]]); c=f.colorbar(i); return i.get_clim(), c.vmin if hasattr(c,"vmin") else None
T("n2", n2)
def n3(f,a):
    n=matplotlib.colors.Normalize(0,1); i=a.imshow([[3.]],norm=n); n.vmax=6; return i.get_clim()
T("n3", n3)
# error bars alone take no color of the cycle; a bar removed no longer holds the margins, unless the view was made
T("e1", lambda f,a: (a.errorbar([1],[1],yerr=[.1],fmt="none") and None, a.plot([1],[1])[0].get_color(), a.plot([1],[1])[0].get_color()))
T("e2", lambda f,a: (a.bar([1],[2],yerr=[.1])[0].get_facecolor(), a.plot([1],[1])[0].get_color(), a.bar([1],[2])[0].get_facecolor()))
def rm(read, back):
    def g(f, a):
        c = a.bar([1,2],[1,2],bottom=[0,3])
        if read: read(a)
        c[0].remove()
        if back: a.plot([1],[1])
        return a.get_xlim(), a.get_ylim()
    return g
for i, rd in enumerate((None, lambda a: a.get_ylim(), lambda a: a.get_xlim(), lambda a: a.get_xticks())):
    T("m%d" % i, rm(rd, False)); T("M%d" % i, rm(rd, True))
T("m5", lambda f,a: (a.bar([1],[2],tick_label=["q"])[0].remove(), a.get_ylim()))
def hr(k, **kw):
    def g(f, a):
        c = a.hist([[8,2,9,8],[0]], bins=1, **kw)[2]; c[k].patches[0].remove(); return a.get_ylim()
    return g
T("m6", hr(0)); T("m7", hr(1)); T("m8", hr(0, density=True))
# a histogram's linestyle read back as its dashes; one color a dataset
for i, ls in enumerate(("-","--",":","-.","dashed","None",(0,(1,2)))): T("d%d" % i, lambda f,a: a.hist([1,2],bins=1,ls=ls)[2][0].get_linestyle())
def dl(f,a): p = a.hist([1,2],bins=1,ls=":")[2][0]; p.set_linestyle("--"); return p.get_linestyle(), a.hist([1],bins=1)[2][0].get_linestyle()
T("d8", dl)
def hc(*x, **kw):
    def g(f, a):
        c = a.hist(*x, bins=2, **kw)[2]; return [d.get_facecolor() for d in (c if len(c) == 1 else [q[0] for q in c] if hasattr(c[0], "patches") else c)]
    return g
for i, kw in enumerate(({"color":["r"]},{"color":("r",)},{"color":[(1,0,0)]},{"color":["r","g"]},{"color":"none"},{"facecolor":"none","alpha":.4},{"color":"none","facecolor":"b","alpha":.4})):
    T("k%d" % i, hc([1,2,2], **kw))
for i, kw in enumerate(({"color":["b","r"],"alpha":.4},{"facecolor":"none","alpha":.4},{"facecolor":["b","r"],"alpha":.4})): T("K%d" % i, hc([[1,2,2],[1,1]], **kw))
T("k9", lambda f,a: a.bar([1],[2],alpha=.4,color="none")[0].get_facecolor())
# (cleared, shared, added back and pickled after a removal)
def lim(*ax): return [(a.get_xlim(), a.get_ylim()) for a in ax]
def z1(f,a):
    c=a.bar([1,2],[1,2]); a.get_ylim(); c[0].remove(); a.cla(); a.bar([1],[2]); return lim(a)
T("z1", z1)
def z2(f,a):
    b=f.add_subplot(122,sharey=a); c=a.bar([1],[2]); b.get_ylim(); c[0].remove(); b.plot([1],[1]); return lim(a,b)
T("z2", z2)
def z3(f,a):
    c=a.bar([1,2],[1,2]); a.get_ylim(); p=c[0]; p.remove(); a.add_patch(p); a.plot([1],[1]); return lim(a)
T("z3", z3)
def z4(f,a):
    import pickle
    c=a.bar([1,2],[1,2]); a.get_ylim(); c[0].remove(); b=pickle.loads(pickle.dumps(f)).axes[0]; b.plot([1],[1]); return lim(a,b)
T("z4", z4)
def z5(f,a): c=a.bar([1],[2]); a.get_ylim(); c[0].remove(); a.autoscale_view(); return lim(a)
T("z5", z5)
