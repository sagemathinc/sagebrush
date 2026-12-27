# transform= in a tight save (bbox_inches="tight"), beside a plain one: for each transform and each kind of artist the
# size of the PNG and the box (x from, to, y from, to) of its red ink, saved plain, tight, tight again (100 dpi) and tight
# at 150 dpi, each figure's first save the one named first.  Matplotlib 3.11.1's output is mpl_tight_transform_cases.out.
import io
import warnings
import matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Rectangle
from matplotlib.transforms import IdentityTransform, blended_transform_factory as blend

SAVES = {"plain": {}, "tight": dict(bbox_inches="tight"), "tight 150": dict(bbox_inches="tight", dpi=150)}


def ink(f, **kw):
    b = io.BytesIO()
    f.savefig(b, format="png", **kw)
    b.seek(0)
    p = np.asarray(plt.imread(b))
    y, x = np.nonzero((p[:, :, 0] > .8) & (p[:, :, 1] < .3) & (p[:, :, 2] < .3))
    box = " ".join(str(int(v)) for v in (x.min(), x.max(), y.min(), y.max())) if len(x) else "none"
    return "%d %d : %s" % (p.shape[1], p.shape[0], box)


def figure(frame=False):
    """an Axes a, its twin t and another Axes o, both of these with an autoscale still pending"""
    f = plt.figure(figsize=(4, 4), dpi=100)
    a = f.add_axes([.3, .2, .5, .5])
    a.set_xlim(0, 4)
    a.set_ylim(0, 4)
    t = a.twinx()
    o = f.add_axes([.15, .75, .3, .15])
    t.plot([1, 3], [10, 30], color="b")
    o.plot([10, 30], [1, 3], color="b")
    if not frame:
        for ax in (a, t, o):
            ax.set_axis_off()
    return f, a, t, o


# (the transform, and the two points an artist goes through or lies between)
DATA, TWIN, OTHER, PART, PIXELS = ([1, 3], [1, 3]), ([1, 3], [15, 25]), ([15, 25], [1.5, 2.5]), ([.2, .6], [.3, .7]), ([90, 180], [60, 150])
TRANSFORMS = {
    "transData": (lambda f, a, t, o: a.transData, DATA),
    "twin transData": (lambda f, a, t, o: t.transData, TWIN),
    "other transData": (lambda f, a, t, o: o.transData, OTHER),
    "transAxes": (lambda f, a, t, o: a.transAxes, PART),
    "other transAxes": (lambda f, a, t, o: o.transAxes, PART),
    "transFigure": (lambda f, a, t, o: f.transFigure, PART),
    "IdentityTransform": (lambda f, a, t, o: IdentityTransform(), PIXELS),
    "None": (lambda f, a, t, o: None, PIXELS),
    "xaxis": (lambda f, a, t, o: a.get_xaxis_transform(), (DATA[0], PART[1])),
    "yaxis": (lambda f, a, t, o: a.get_yaxis_transform(), (PART[0], DATA[1])),
    "data, pixels": (lambda f, a, t, o: blend(a.transData, IdentityTransform()), (DATA[0], PIXELS[1])),
    "pixels, twin data": (lambda f, a, t, o: blend(IdentityTransform(), t.transData), (PIXELS[0], TWIN[1])),
    "figure, axes": (lambda f, a, t, o: blend(f.transFigure, a.transAxes), PART),
    "pixels, figure": (lambda f, a, t, o: blend(IdentityTransform(), f.transFigure), (PIXELS[0], PART[1])),
}
ARTISTS = {
    "plot": lambda a, x, y, **kw: a.plot(x, y, color="r", lw=4, **kw),
    "scatter": lambda a, x, y, **kw: a.scatter(x, y, s=60, color="r", **kw),
    "text": lambda a, x, y, **kw: a.text(x[0], y[0], "HHH", color="r", weight="bold", **kw),
    "patch": lambda a, x, y, **kw: a.add_patch(Rectangle((x[0], y[0]), x[1] - x[0], y[1] - y[0], color="r", **kw)),
}


def case(name, make, saves=("plain", "tight", "tight", "tight 150"), frame=False):
    # (a figure of its own for the plain save: the first save of the other is a tight one)
    out = []
    for group in (saves[:1], saves[1:]):
        try:
            f, a, t, o = figure(frame)
            make(f, a, t, o)
            out += [s + " " + ink(f, **SAVES[s]) for s in group]
        except (AttributeError, NotImplementedError, TypeError) as e:
            out.append(type(e).__name__)
        plt.close("all")
    print(name, "|", " | ".join(out))


for tr, (of, (x, y)) in TRANSFORMS.items():
    for kind, draw in ARTISTS.items():
        case(tr + ", " + kind, lambda f, a, t, o: draw(a, x, y, transform=of(f, a, t, o), clip_on=False))
    case(tr + ", 150 dpi first", lambda f, a, t, o: ARTISTS["plot"](a, x, y, transform=of(f, a, t, o), clip_on=False), ("plain", "tight 150", "tight"))
    case(tr + ", cut at the Axes", lambda f, a, t, o: ARTISTS["plot"](a, x, y, transform=of(f, a, t, o)), ("plain", "tight"))
# annotations, by their own names for the same
for at, (x, y) in {"data": (1, 1), "axes fraction": (.2, .3), "axes pixels": (20, 30), "axes points": (20, 30), "figure fraction": (.3, .1),
                   "figure pixels": (90, 60), "figure points": (90, 60)}.items():
    case("annotate, " + at, lambda f, a, t, o: a.annotate("HHH", (x, y), xycoords=at, color="r", weight="bold", annotation_clip=False))
    case("annotate, offset pixels from " + at, lambda f, a, t, o: a.annotate("HHH", (x, y), xycoords=at, xytext=(-40, 25),
                                                                              textcoords="offset pixels", color="r", weight="bold", annotation_clip=False))
    case("annotate, offset from " + at, lambda f, a, t, o: a.annotate("HHH", (x, y), xycoords=at, xytext=(-40, 25),
                                                                       textcoords="offset points", color="r", weight="bold", annotation_clip=False))
# another figure's data: its pixels
def other_figure(of):
    def make(f, a, t, o):
        g = plt.figure(figsize=(5, 3), dpi=80)
        b = g.add_axes([.2, .2, .5, .5])
        b.set_xlim(0, 4)
        b.set_ylim(0, 4)
        a.plot([1, 3], [1, 3], color="r", lw=4, transform=of(b), clip_on=False)
    return make


case("another figure's transData", other_figure(lambda b: b.transData))
case("another figure's transAxes and data", other_figure(lambda b: b.get_yaxis_transform()))
# the review's: Axes with their frame; a twin's data; pixels
case("frame, twin transData", lambda f, a, t, o: a.plot([1, 3], [25, 15], transform=t.transData, color="r", lw=5), frame=True)
case("frame, IdentityTransform", lambda f, a, t, o: a.plot([180], [180], "rs", ms=10, transform=IdentityTransform(), clip_on=False), frame=True)


def log_contour(a, **scale):
    a.set(**scale)
    a.contourf([[0, 1, 2], [0, 1, 2]], levels=[0, 1, 2], colors=["red", "blue"]).set_clip_on(False)


case("contourf past a log axis", lambda f, a, t, o: log_contour(a, xscale="log", xlim=(.5, 5)))
case("contourf past a log axis, inverted", lambda f, a, t, o: log_contour(a, xscale="log", xlim=(5, .5)))
