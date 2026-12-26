# (each drawn past the edges of its Axes, cut there and with clip_on=False: the box of its red ink in pixels)
import io, matplotlib
matplotlib.use("Agg")
import numpy as np, matplotlib.pyplot as plt
R = dict(color="r", lw=6)
KINDS = {
    "plot": lambda a,k:a.plot([-.5,.5],[.2,.8],**R,**k),
    "markers": lambda a,k:a.plot([0,1],[1,0],"rs",ms=20,**k),
    "scatter": lambda a,k:a.scatter([0,1],[1,0],c="r",s=300,**k),
    "step": lambda a,k:a.step([-.5,.5],[.2,.8],**R,**k),
    "loglog": lambda a,k:a.semilogx([.1,.5],[.2,.8],**R,**k),
    "errorbar": lambda a,k:a.errorbar([0,1],[.2,1],yerr=.3,**R,**k),
    "fill_between": lambda a,k:a.fill_between([-.5,.5],[.3,.5],color="r",**k),
    "fill": lambda a,k:a.fill([-.5,.5,.5],[.3,.5,.2],"r",**k),
    "bar": lambda a,k:a.bar([0],[.5],color="r",**k),
    "barh": lambda a,k:a.barh([0],[.5],color="r",**k),
    "hlines": lambda a,k:a.hlines([.4],-.5,.6,**R,**k),
    "vlines": lambda a,k:a.vlines([.4],-.05,.6,**R,**k),
    "contourf": lambda a,k:a.contourf([-.5,.5],[.3,.5],[[0,1],[1,2]],colors="r",**k),
    "hist": lambda a,k:a.hist([-.2,.1,.3],color="r",**k),
    "imshow": lambda a,k:a.imshow([[1]],cmap="autumn",vmin=1,vmax=2,**k),
    "line set": lambda a,k:a.plot([-.5,.5],[.2,.8],**R)[0].set_clip_on(k.get("clip_on",True)),
    "scatter set": lambda a,k:a.scatter([0,1],[1,0],c="r",s=300).set_clip_on(k.get("clip_on",True))}


def ink(f):
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    p = np.asarray(plt.imread(b))
    y, x = np.nonzero((p[:, :, 0] > .8) & (p[:, :, 1] < .3) & (p[:, :, 2] < .3))
    plt.close(f)
    return [int(v) for v in (x.min(), x.max(), y.min(), y.max())] if len(x) else ["none"]


for name, draw in KINDS.items():
    for k in {}, {"clip_on": False}:
        f = plt.figure()
        a = f.add_axes([.3, .3, .4, .4])
        draw(a, k)
        a.set_xlim(.2 if name == "loglog" else 0, 1)
        a.set_ylim(0, 1)
        print(name, "past" if k else "cut", "|", *ink(f))
# (what is not cut keeps its place among the others: covered by the later line)
f, a = plt.subplots()
a.plot([0, 1], [.5, .5], "r", lw=6, clip_on=False)
a.plot([0, 1], [.5, .5], "b", lw=12)
print("covered |", *ink(f))
