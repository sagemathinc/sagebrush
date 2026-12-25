# (each legend of a plot whose data are out of sight and whose axes are off: the box of its red handles and that of its
# black text, in pixels)
import io, matplotlib
matplotlib.use("Agg")
import numpy as np, matplotlib.pyplot as plt


def L(a, label="Hxg", **k):
    a.plot([9, 9.1], [9, 9], "r", label=label, **k)


KINDS = {
    "line": lambda f, a: (L(a), a.legend()),
    "line lower left": lambda f, a: (L(a), a.legend(loc="lower left")),
    "size 14": lambda f, a: (L(a), a.legend(fontsize=14,loc="center")),
"size 7": lambda f, a: (L(a), a.legend(fontsize=7,loc="lower right")),
    "three": lambda f, a: (L(a), L(a,"longer label",lw=4), L(a,"c"), a.legend()),
"three, 2 columns": lambda f, a: (L(a), L(a,"longer label"), L(a,"c"), a.legend(ncols=2,loc="upper left")),
    "marker": lambda f, a: (a.plot([9],[9],"rs",ms=10,label="Hxg"), a.legend()),
"scatter": lambda f, a: (a.scatter([9],[9],c="r",s=100,label="Hxg"), a.legend()),
    "bar": lambda f, a: (a.bar([9],[.1],color="r",label="Hxg"), a.legend()),
"errorbar": lambda f, a: (a.errorbar([9],[9],xerr=.1,yerr=.1,color="r",label="Hxg"), a.legend()),
    "title": lambda f, a: (L(a), a.legend(title="A title",loc="upper left")),
"wide title": lambda f, a: (L(a), a.legend(title="A title wider than the entries",loc="upper left")),
    "title size": lambda f, a: (L(a), a.legend(title="A title",title_fontsize=20,loc="upper left")),
"anchor": lambda f, a: (L(a), a.legend(loc="lower left",bbox_to_anchor=(.2,.3))),
    "outside": lambda f, a: (L(a), a.legend(loc="upper left",bbox_to_anchor=(.6,1.1),borderaxespad=0)),
"two lines": lambda f, a: (L(a,"Hxg\nsecond"), L(a), a.legend()),
    "dashed": lambda f, a: (L(a,ls="--"), a.legend()),
    "figure": lambda f, a: (L(a),f.legend(loc="upper right")),
"scatter sizes": lambda f, a: (a.scatter([9,9.1],[9,9],c="r",s=[20,400],label="Hxg"), a.legend()),
    "marker lines": lambda f, a: (L(a,marker="o",ms=12), a.legend()),
    "bold": lambda f, a: (L(a), a.legend(prop={"weight":"bold"})),
    "math": lambda f, a: (L(a,"$x^2$ y"), a.legend())}
for name, draw in KINDS.items():
    f = plt.figure()
    a = f.add_axes([.125, .11, .775, .77])
    draw(f, a)
    a.set_xlim(0, 1)
    a.set_ylim(0, 1)
    a.set_axis_off()
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    p = np.asarray(plt.imread(b))
    out = []
    for m in (p[:, :, 0] > .75) & (p[:, :, 1] < .35) & (p[:, :, 2] < .35), (p[:, :, :3] < .5).all(2):
        y, x = np.nonzero(m)
        out += [int(v) for v in (x.min(), x.max(), y.min(), y.max())]
    print(name, "|", *out)
    plt.close(f)
