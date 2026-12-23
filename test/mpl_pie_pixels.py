# Pixels of pies drawn as PNG, at fixed points of the figure. test/mpl_pie_pixels.out is Matplotlib 3.11.1's output.
import sys, io, warnings
warnings.simplefilter("ignore")
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt, numpy as np
def px(f, pts):
    f.subplots_adjust(left=.125,right=.9,bottom=.11,top=.88); b=io.BytesIO(); f.savefig(b,format="png",dpi=100); b.seek(0); a=plt.imread(b); plt.close("all")
    H,W=a.shape[:2]
    return ["#%02x%02x%02x"%tuple(int(round(float(v)*255)) for v in a[int((1-y)*(H-1)),int(x*(W-1))][:3]) for x,y in pts]
# inside the Axes, beside the pie; the figure's corner; the pie's center; right and left of the center
P=[(0.27,0.15),(0.02,0.02),(0.51,0.5),(0.62,0.6),(0.41,0.38),(0.697,0.54),(0.3457,0.2725),(0.36,0.60)]
def t(name, g):
    try: print(name, px(g(), P))
    except Exception as e: print(name, type(e).__name__, e)
def pie(style=None, after=None, **kw):
    def g():
        with plt.style.context(style or "default"):
            f,a=plt.subplots(); a.pie([1,2],**kw)
            if after: after(a)
            return f
    return g
t("plain",pie()); t("ggplot",pie("ggplot")); t("ggplot ticks",pie("ggplot",lambda a:a.set_xticks([0],["m"]))); t("ggplot frame",pie("ggplot",frame=True))
t("cla", pie("ggplot",lambda a:(a.cla(),a.set_xticks([0],["m"]))))
t("donut",pie(wedgeprops=dict(width=.4))); t("whole donut", lambda: (lambda f:(f.gca().pie([1],wedgeprops=dict(width=.4,edgecolor="w")),f)[1])(plt.figure()))
t("shadow",pie(shadow=True,explode=[0.1,0])); t("alpha",pie(wedgeprops=dict(alpha=.5)))
def off():
    with plt.style.context("ggplot"):
        f,a=plt.subplots(); a.plot([0,1]); a.axis("off"); return f
t("axis off",off)
def edge(): f,a=plt.subplots(); a.pie([1,1],startangle=0); return f
t("no edge",edge)
# (a z-order set, then taken back: under a line again, a wedge, a rectangle and an ellipse; the line crosses the center)
def reset(make, z=(4, None)):
    def g():
        f=plt.figure(); a=f.add_axes([0,0,1,1]); a.plot([-1,1],[0,0],color="blue",lw=8); w=make(a); a.set(xlim=(-1,1),ylim=(-1,1))
        for v in z: w.set_zorder(v)
        f.subplots_adjust=lambda **k: None
        return f
    return g
from matplotlib.patches import Rectangle, Ellipse
for z in ((4,), (4, None), (None,), (1,)):
    t("wedge z %s"%(z,), reset(lambda a: a.pie([1],colors=["red"]).wedges[0], z))
    t("rectangle z %s"%(z,), reset(lambda a: a.add_patch(Rectangle((-.5,-.5),1,1,color="red")), z))
    t("ellipse z %s"%(z,), reset(lambda a: a.add_patch(Ellipse((0,0),1,1,color="red")), z))
