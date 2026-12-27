"""Data, colours, limits, categories and bins of plots: printed the same way by
Matplotlib 3.11.1 (python3 test/mpl_audit_1227_cases.py > test/mpl_audit_1227_cases.out) and by Sagebrush (test/mpl-audit-1227.test.ts).
"""
import io
import warnings
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def show(name, f):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            r = f()
        except Exception as e:
            r = type(e).__name__ + ": " + str(e)[:80]
    print(name, r)
    plt.close("all")


def L(v):
    return np.round(np.asarray(v, float), 5).tolist()


def ax(**kw):
    return plt.subplots(**kw)[1]


def d3(**kw):
    return plt.figure().add_subplot(projection="3d", **kw)


def lines(ls):
    return [(L(l.get_xdata()), L(l.get_ydata()), l.get_label(), l.get_color(), l.get_marker()) for l in ls]


def cats(f, x="x"):
    def g():
        a = ax()
        f(a)
        return [t.get_text() for t in getattr(a, "get_%sticklabels" % x)()], L(getattr(a, "get_%slim" % x)())
    return g


TWO = matplotlib.colors.TwoSlopeNorm
Z = [[1, 2], [3, 4]]
D = {"a": [1, 2, 3], "b": [4, 5, 7], "r": [3, 4], "g": [7, 8, 9]}

# plot(data=), the labels of a table's lines, visible=
for args in (("a", "b"), ("a",), ("a", "b", "g"), ("a", "b", "ro"), ([1, 2], "r"), ("a", "g"), ("b", "x"), ("zz",)):
    show("data %s" % (args,), lambda: lines(ax().plot(*args, data=D)))
for lab in (["A", "B"], ("A", "B"), "A", [1, None], ["A", "B", "C"]):
    show("labels %s" % (lab,), lambda: [l.get_label() for l in ax().plot(Z, label=lab)])
    show("labels steps %s" % (lab,), lambda: [l.get_label() for l in ax().plot(Z, label=lab, ds="steps-post")])
show("labels one", lambda: ax().plot([1, 2], label=["A", "B"])[0].get_label())
for ds in ("default", "steps-post"):
    show("visible " + ds, lambda: [ax().plot([0, 1], visible=v, ds=ds)[0].get_visible() for v in (True, False)])
for ds in ("steps-mid", "steps-pre", "steps-post", "default"):
    def gap():
        a = ax()
        a.plot([1, None, 2], ds=ds)
        plt.gcf().canvas.draw()
        return L(a.get_ylim())
    show("None " + ds, gap)

# clim=, norms, contourf's colours
show("imshow clim", lambda: ax().imshow(Z, clim=(0, 10)).get_clim())
show("imshow clim vmin", lambda: ax().imshow(Z, clim=(0, 10), vmin=2).get_clim())
show("scatter clim", lambda: ax().scatter([1, 2], [1, 2], c=[1, 2], clim=(0, 10)).get_clim())
show("contourf clim", lambda: ax().contourf(Z, clim=(0, 10)).get_clim())
show("imshow visible", lambda: ax().imshow(Z, visible=False).get_visible())
show("imshow origin", lambda: ax().imshow(Z, origin="bad"))
for norm in ("symlog", "asinh"):
    def scaled():
        c = ax().contourf([[0, 100]] * 2, levels=[0, 10, 100], norm=norm, cmap="gray")
        return [np.round(q, 2).tolist() for q in c.get_facecolor()], L(c.get_clim())
    show("contourf " + norm, scaled)


def two(*clim):
    f, a = plt.subplots()
    i = a.imshow([[-1, 3]], norm=TWO(0))
    c = f.colorbar(i)
    first = L(c.ax.get_ylim())
    i.set_clim(*clim)
    return first, L(i.get_clim()), L(c.ax.get_ylim())


show("two slopes", lambda: two(1, 5))
show("two slopes 2", lambda: two(-9, 1))

# the current image is each Axes' own
def current():
    f, (a, b) = plt.subplots(1, 2)
    plt.sca(a)
    i = plt.imshow(Z)
    plt.sca(b)
    j = plt.imshow(Z)
    plt.sca(a)
    r = plt.gci() is i, plt.colorbar().mappable is i
    plt.sca(b)
    return r + (plt.gci() is j,)


def later():
    f, (a, b) = plt.subplots(1, 2)
    s = a.scatter([1], [1])
    s.set_array(np.array([1.0]))
    return L(f.colorbar(s).ax.get_position().bounds)


show("current image", current)
show("colorbar beside its own", later)
for kw in ({"c": "red"}, {"color": "red"}, {}, {"c": "red", "edgecolors": "k"}):
    def edges():
        s = ax().scatter([1, 2], [1, 2], **kw)
        s.set_array(np.array([1.0, 2]))
        plt.gcf().canvas.draw()
        return [np.round(q, 2).tolist() for q in (s.get_edgecolor(), s.get_facecolor())]
    show("edges %s" % kw, edges)


def moved():
    s = ax().scatter([0], [0])
    s.set_offsets((1, 2))
    return L(s.get_offsets())


show("offsets", moved)

# bins by rule
for b in ("auto", "sturges", "fd", "scott", "rice", "sqrt", "doane", "bad"):
    for x in ([0, 1], [0, 1, 1, 2, 5, 9, 3], [.5, .25, 3, 8.5, 2, 2.5], [3, 3], [0, 0, 0, 0, 0, 9]):
        show("hist %s %s" % (b, x), lambda: [L(v) for v in ax().hist(x, bins=b)[:2]])
show("hist range", lambda: [L(v) for v in ax().hist([0, 1, 1, 2, 5, 9, 3], bins="auto", range=(0, 5))[:2]])
show("hist weights", lambda: ax().hist([1], bins="auto", weights=[1]))

# strings are categories
show("hist strings", cats(lambda a: a.hist(["3", "1", "3"], bins=[0, 1, 2])))
show("hist strings n", lambda: L(ax().hist(["2"], bins=[0, 1])[0]))
show("bar heights", lambda: L(ax().bar([0, 1], ["5", "2"]).datavalues))
show("bar heights y", cats(lambda a: a.bar(["p", "q"], ["5", "3"]), "y"))
show("bar mixed", lambda: len(ax().bar(["A", 1], [1, 2])))
show("plot", cats(lambda a: (a.plot(["b", "a"], [1, 2]), a.plot(["a", "c"], [1, 2]))))
show("plot digits", cats(lambda a: a.plot(["5", "3"], [1, 2], "ro--")))
show("plot y", cats(lambda a: a.plot([1, 2], ["5", "3"]), "y"))
show("plot steps", cats(lambda a: a.plot(["5", "3"], [1, 2], ds="steps-mid")))
show("scatter", cats(lambda a: a.scatter(["3", "2"], [1, 2])))
show("bar, scatter", cats(lambda a: (a.bar(["b", "a"], [1, 2]), a.scatter(["a", "c"], [1, 2]))))
show("bar, ticks, bar", cats(lambda a: (a.bar(["A"], [1]), a.set_xticks([0, 1]), a.bar(["B"], [1]))))
show("bar, labels, scatter", cats(lambda a: (a.bar(["b", "a"], [1, 2]), a.set_xticks([0, 1], ["p", "q"]), a.scatter(["a", "c"], [1, 2]))))
show("bar, cla, bar", cats(lambda a: (a.bar(["b", "a"], [1, 2]), a.cla(), a.bar(["z"], [1]))))

# limits
for s in ("symlog", "asinh"):
    for d in ([-100, 100], [0, 5], [3, 3], [.1, 1000]):
        def limits():
            a = ax()
            a.set_yscale(s)
            a.plot(d, d)
            return ["%.6g" % v for v in a.get_ylim()]
        show("%s %s" % (s, d), limits)


def nan_bar():
    a = ax()
    a.bar([0, 1], [1, np.nan], angle=90, width=1)
    return L(a.get_xlim())


def shared():
    f, (a, b) = plt.subplots(1, 2, sharex=True)
    a.set_aspect(1, share=True)
    a.set_adjustable("datalim", share=True)
    return b.get_aspect(), b.get_adjustable()


def both():
    a = ax()
    a.set_xticks([1])
    a.tick_params(labeltop=True)
    return len(a.get_xticklabels())


def order(kind):
    a = d3(computed_zorder=False)
    X, Y = np.meshgrid([0.0, 1], [0.0, 1])
    s = getattr(a, kind)(X, Y, X) if "_" in kind else getattr(a, kind)([0, 1], [0, 1], [0, 1])
    s = s[0] if kind == "plot" else s
    s.set_zorder(9)
    plt.gcf().canvas.draw()
    return s.get_zorder()


def turned():
    a = d3()
    a.set_xlim(1, 0)
    return bool(a.xaxis_inverted()), bool(a.yaxis_inverted())


show("bar nan", nan_bar)
show("share", shared)
show("labels both sides", both)
show("3-D inverted", turned)
for kind in ("scatter", "plot", "plot_surface", "plot_wireframe"):
    show("3-D zorder " + kind, lambda: order(kind))


# what the review of PR #25667 found: shared category axes, redrawn lines, datasets of strings, clim= of one number, ...
X, Y = ['A', 'B'], [1, 2]


def t(n, f):
    show("review %s" % (n,), f)


def R(v):
    return np.round(np.asarray(v, float), 5).tolist()


def L(a):
    return [x.get_text() for x in a.get_xticklabels()]


def img(f):
    b = io.BytesIO()
    f.savefig(b, dpi=f.dpi, format="png")
    b.seek(0)
    return (np.asarray(plt.imread(b))[:, :, :3] * 255).round().astype(int)


def h(*a, **k):
    r = ax().hist(*a, **k)
    return np.asarray(r[0]).tolist(), np.asarray(r[1]).tolist()


t(1,lambda:ax().scatter([1,'2'],Y).get_offsets().tolist())
t(2,lambda:len(ax().plot([0,1],(1,2),data={}))); t(2,lambda:len(ax().step([0,1],(1,2),data={})))
def f3():
    a,b=ax(ncols=2); a.bar(X,Y); b.sharex(a); b.set_xticks([1,0]); return L(a),L(b)
t(3,f3)
def f4(k,k2):
    a,b=ax(ncols=2,sharex=True); getattr(b,k)(*((X,Y) if k!='hist' else (X,))); a.clear(); r=getattr(b,k2)(*((['C','D'],Y) if k2!='hist' else (['C','D'],)))
    if k2=='bar': return [p.get_x()+.4 for p in r]
    if k2=='plot': return R(r[0].get_xdata(orig=False))
    if k2=='scatter': return r.get_offsets().tolist()
    return r[1].tolist()
for k in ('bar','plot','scatter','hist'):
    for k2 in ('bar','plot','scatter','hist'): t((4,k,k2),lambda:f4(k,k2))
def f4b(n):
    a,b=ax(ncols=2,sharex=True); q=[]; G=lambda l:q.append(R(l.get_xdata(orig=False)) if hasattr(l,'get_xdata') else R([p.get_x() for p in l])); G(b.bar(X,Y))
    if n==0: a.clear(); G(a.bar(['C','D'],Y))
    if n==1: b.clear(); G(a.plot(['C','D'],Y)[0])
    if n==2: a.clear(); G(a.plot(['C'],[1])[0]); G(b.plot(['D'],[1])[0])
    return q,L(a),L(b)
# (n 0 and 2, 4c with bars: a deviation, test/python-deviations.test.ts)
t(('4b',1),lambda:f4b(1))
def f4c():
    a,b=ax(ncols=2); a.plot(X,Y); b.sharex(a); l=b.plot(['C','B'],Y)[0]; return R(l.get_xdata(orig=False)),L(a),L(b)
t('4c',f4c)
def f5(x):
    a=ax(); l=a.plot(x,Y,color='red',lw=3)[0]; l.set_drawstyle('steps-post'); p=img(a.figure); return bool(((p[:,:,0]>200)&(p[:,:,1]<60)).sum()>200), R(l.get_xdata(orig=False)), list(l.get_xdata()), l.get_drawstyle()
t(5,lambda:f5(['10','20'])); t(5,lambda:f5(X))
t(7,lambda:h(np.array([['A','B'],['A','B'],['B','B']]),bins=[0,1,2]))
t(8,lambda:h([np.array(X),np.array(['B','B'])],bins=[0,1,2]))
t('8b',lambda:h([X,['B','B','C']])); t('8c',lambda:h(np.array(X))); t('8d',lambda:h(np.array([['A'],['B']]))); t('8e',lambda:h(np.array([['A','B']])))
t(9,lambda:R(ax().plot([1,'2'],Y)[0].get_xdata(orig=False))); t(9,lambda:R(ax().step([1,'2'],Y)[0].get_xdata(orig=False))); t(9,lambda:h([1,'2'],bins=[0,1,2,3]))
t('9b',lambda:R(ax().plot(['1',2.5,'2',1],[1,2,3,4])[0].get_xdata(orig=False))); t('9c',lambda:(lambda a:(a.plot([1,'2'],Y),L(a))[1])(ax())); 
t('9e',lambda:R(ax().plot([1,'A'],Y)[0].get_xdata(orig=False))); 
t(10,lambda:list(ax().plot(X,[[1,2],[3,4]])[0].get_xdata())); t(10,lambda:list(ax().plot([[1,2],[3,4]],X)[0].get_ydata()));
def f11():
    x=['A','B']; l=ax().plot(x,Y)[0]; x.append('C'); return list(l.get_xdata()),type(l.get_xdata()).__name__
t(11,f11)
def f12():
    a=ax(); a.plot(X,Y); a.set_xticklabels(['one','two']); a.plot(['B','C'],Y); return L(a),R(a.get_xticks())
t(12,f12)
t(13,lambda:[l.get_label() for l in ax().step(Y,Y,Y,label=['abc'])]); t('13b',lambda:[l.get_label() for l in ax().plot(Y,Y,Y,label=['abc'])]); t('13c',lambda:[l.get_label() for l in ax().step(Y,Y,label=['abc'])]);t('13d',lambda:[l.get_label() for l in ax().step(Y,Y,label=['abc','d'])]);t('13e',lambda:[l.get_label() for l in ax().step(Y,Y,Y,[3,4],label=['abc','d'])])
for b in ('sqrt','doane','sturges','rice','scott','fd','auto'): t((14,b),lambda:h([True,True,False],bins=b))
Z=[[-3,-1],[1,4]]
for c in (2,(0,1),None,[1],[1,2,3],'ab',np.array([0,2]),(None,2)):
    t((15,str(c)),lambda:[R(q.get_clim()) for q in (ax().imshow(Z,clim=c),ax().contourf(Z,clim=c),ax().scatter(Y,Y,c=[-3,4],clim=c))])
def f18():
    a=ax(); a.set_xscale('symlog',linthresh=10); b=a.twinx(); b.plot([-100,100],Y); return R(a.get_xlim())
t(18,f18)
for s in ('symlog','asinh','log','linear'):
    def f19():
        with plt.rc_context({'axes.autolimit_mode':'round_numbers'}):
            a=ax(); a.set_yscale(s); a.plot([-100,100] if s!='log' else [2,300]); return R(a.get_ylim())
    t((19,s),f19)
t(20,lambda:[(q.get_text(),q.get_visible()) for q in (lambda a:(a.set_xticks([.5],['A'],visible=True),a.get_xticklabels())[1])(ax())]);
t(20,lambda:[(q.get_text(),q.get_visible()) for q in (lambda a:(a.set_yticks([.5],['A'],visible=True),a.get_yticklabels())[1])(ax())])

def f21():
    a=plt.figure().add_subplot(projection='3d',computed_zorder=False); g=np.arange(4.).reshape(2,2); r=[a.scatter(Y,Y,Y),a.plot_surface(g,g.T,g),a.plot_wireframe(g,g.T,g)]
    o=[q.get_zorder() for q in r]
    for q in r: q.set_zorder(7)
    o+=[q.get_zorder() for q in r]
    for q in r: q.set_zorder(None)
    return o+[q.get_zorder() for q in r]
t(21,f21)
def f22():
    a=plt.figure().add_subplot(projection='3d'); r=[bool(a.zaxis_inverted())]; a.set_zlim(1,0); a.set_xlim(2,1); return r+[bool(v()) for v in (a.zaxis_inverted,a.xaxis_inverted,a.yaxis_inverted)]
t(22,f22)
def given(l):
    a=ax(); a.bar(X,Y); a.set_xticklabels(l); o=L(a); a.bar(['C','D'],Y); return o,L(a)
for l in (['x','y'],['x'],['x','y','z']): t(('labels',len(l)),lambda:given(l))
# (round 2: what was drawn before an axis is shared stays over its own categories)
def at(l): return R(l.get_xdata(orig=False)) if hasattr(l,'get_xdata') else [p.get_x()+p.get_width()/2 for p in l] if hasattr(l,'patches') else l.get_offsets()[:,0].tolist()
def draw(a,k,s): r=getattr(a,k)(s,range(1,len(s)+1)); return r[0] if isinstance(r,list) else r
def shared(how,k,k2):
    if how=='sharex=': f=plt.figure(); a=f.add_subplot(121)
    else: a=ax(ncols=2)[0]; f=a.figure; b=f.axes[1]
    ls=[draw(a,k,X),draw(a,k,['E'])]
    if how=='sharex=': b=f.add_subplot(122,sharex=a)
    elif how=='twinx': b=a.twinx()
    else: b.sharex(a)
    ls.append(draw(b,k2,['B','C']))
    if how=='three': c=f.add_subplot(133,sharex=b); ls.append(draw(c,k2,['D','A']))
    f.canvas.draw(); return [at(l) for l in ls],L(a),L(b),[round(float(v),3) for v in a.get_xlim()]
K=('plot','step','bar','scatter')
for k in K:
    for k2 in K: t(('twinx',k,k2),lambda:shared('twinx',k,k2))
for how in ('sharex','sharex=','three'):
    for k in K[:2]:
        for k2 in K if how!='three' else K[:2]: t((how,k,k2),lambda:shared(how,k,k2))
def set_after():
    a,b=ax(ncols=2); l=a.plot(X,Y)[0]; l.set_xdata(['B','F']); b.sharex(a); m=b.plot(['C','B'],Y)[0]; a.figure.canvas.draw(); return at(l),at(m),L(a),[round(float(v),3) for v in a.get_xlim()]
t('set, then shared',set_after)
def ys():
    a,b=ax(ncols=2); l=a.plot(Y,X,'o')[0]; b.sharey(a); m=b.plot(Y,['B','C'],'--')[0]; return R(l.get_ydata(orig=False)),R(m.get_ydata(orig=False)),[i.get_text() for i in a.get_yticklabels()]
t('sharey',ys)
for d in ([False,False],[True],np.array([True]*3),[True,False]):
    for b in ('sqrt','auto','fd'): t(('bool',b),lambda:(lambda r:(r[0].tolist(),r[1].tolist()))(ax().hist(d,bins=b)))
for c in (np.array([2]),np.array([1,2]),np.array([1,2,3]),[2]): t('clim',lambda:tuple(map(float,plt.imshow([[-3,-1],[1,4]],clim=c).get_clim())))
