# Titles, axis labels, a figure's title, a colorbar's label and texts: their place, color, alpha, turn, style and box, each
# as the box of the pixels it changes and the color it is strongest in. test/mpl_titles_cases.out is Matplotlib 3.11.1's.
import io
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.cm import ScalarMappable

def png(f):
    b = io.BytesIO(); f.savefig(b, format="png"); b.seek(0); return np.asarray(plt.imread(b))[:, :, :3]
BARE = {}
def ink(make, bare):
    # (bare names the picture without the text: drawn once)
    try:
        a = png(make(True))
        if bare not in BARE:
            BARE[bare] = png(make(False))
        b = BARE[bare]
    except Exception as e:
        plt.close("all"); return type(e).__name__ + ": " + str(e)
    plt.close("all"); m = np.abs(a - b).max(axis=2); d = m > .25
    if not d.any():
        return "nothing"
    ys, xs = np.nonzero(d.any(axis=1))[0].tolist(), np.nonzero(d.any(axis=0))[0].tolist()
    # (the darkest of the colors changed, and the one most of them have, a box's)
    c = np.round(a[d] * 255).astype(int); k = c[:, 0] * 65536 + c[:, 1] * 256 + c[:, 2]
    v, n = np.unique(k, return_counts=True)
    dark, most = int(k[int(np.argmin(c.sum(axis=1)))]), int(n.max())
    return "%s #%06x #%06x" % ([xs[0], ys[0], xs[-1] + 1, ys[-1] + 1], dark, int(v[int(np.argmax(n))]) if 2 * most > len(k) else dark)
def case(name, fn):
    def make(on):
        f, ax = plt.subplots(figsize=(4, 4), dpi=100); ax.set_position([.2, .2, .6, .6])
        if on:
            fn(f, ax)
        return f
    print(name, ink(make, "axes"))

Y = dict(facecolor="yellow")
STYLE = [("color", dict(color="red")), ("c", dict(c="red")), ("alpha", dict(alpha=.5)), ("color and alpha", dict(color=(1, 0, 0, .2), alpha=.5)),
         ("hidden", dict(visible=False)), ("italic", dict(style="italic")), ("backgroundcolor", dict(backgroundcolor="cyan")),
         ("bbox", dict(bbox=Y)), ("bbox and backgroundcolor", dict(bbox=Y, backgroundcolor="cyan")), ("turned", dict(rotation=30)),
         ("size", dict(fontsize=20)), ("ha", dict(ha="left")), ("unknown", dict(foo=1)), ("bad style", dict(style="slanted")),
         ("bad color", dict(color="nope"))]
PLACE = [("plain", {}), ("vertical", dict(rotation="vertical")), ("bold", dict(color="red", weight="bold"))]
TITLE = [("left", dict(loc="left")), ("right", dict(loc="right")), ("pad 0", dict(pad=0)), ("pad 20", dict(pad=20)), ("y", dict(y=.9)),
         ("x", dict(x=.2)), ("va", dict(va="top"))]
for n, k in PLACE + STYLE:
    case("text " + n, lambda f, ax: ax.text(.4, .5, "Hxg", **k))
    if n in ("vertical", "color", "alpha", "hidden", "italic", "bbox and backgroundcolor", "unknown"):
        case("annotate " + n, lambda f, ax: ax.annotate("Hxg", (.4, .5), **k))
TITLE += [("backgroundcolor and bbox", dict(backgroundcolor="cyan", bbox=Y))]
for n, k in [s for s in PLACE + STYLE if s[0] != "size"] + TITLE:
    case("title " + n, lambda f, ax: ax.set_title("Hxg", **k))
for n, k in PLACE + STYLE + [("x", dict(x=.2)), ("y", dict(y=.6)), ("place", dict(x=.1, y=.5, ha="left", va="bottom")), ("va", dict(va="bottom"))]:
    case("suptitle " + n, lambda f, ax: f.suptitle("Hxg", **k))
for a in "xy":
    LABEL = [("pad 4", dict(labelpad=4)), ("pad 20", dict(labelpad=20)), ("level", dict(rotation=0)), ("loc", dict(loc="left" if a == "x" else "top"))]
    for n, k in PLACE + STYLE + LABEL:
        case(a + "label " + n, lambda f, ax: getattr(ax, "set_%slabel" % a)("Hxg", **k))
    case(a + "label without ticks, pad 20", lambda f, ax: (getattr(ax, "set_%sticks" % a)([]), getattr(ax, "set_%slabel" % a)("Hxg", labelpad=20)))

def bar(o, **k):
    def make(on):
        f = plt.figure(figsize=(4, 4), dpi=100); cax = f.add_axes([.5, .2, .05, .6] if o == "vertical" else [.2, .5, .6, .05])
        cb = f.colorbar(ScalarMappable(cmap="gray"), cax=cax, orientation=o)
        if on:
            cb.set_label("Hxg", **k)
        return f
    return make
for o in ("vertical", "horizontal"):
    for n, k in STYLE[:9] + STYLE[12:13] + [("loc", dict(loc="top" if o == "vertical" else "right")), ("turned", dict(rotation=270)),
                                            ("turned, pad 20", dict(rotation=270, labelpad=20)), ("pad 15", dict(labelpad=15)),
                                            ("level", dict(rotation=0)), ("turned, va", dict(rotation=270, va="bottom"))]:
        print(o, "bar", n, ink(bar(o, **k), o))

def cube(a, k):
    def make(on):
        f = plt.figure(figsize=(4, 4), dpi=100); ax = f.add_subplot(projection="3d")
        if on:
            getattr(ax, "set_%slabel" % a)("Hxg", **k)
        return f
    return make
for a in "xz":
    for n, k in STYLE[:9] + STYLE[10:14] + [("pad 15", dict(labelpad=15))]:
        print("3-D", a, n, ink(cube(a, k), "3-D"))

# changed after they are made, read back, and cleared
def change(t, **k):
    for name, v in k.items():
        getattr(t, "set_" + name)(v)
case("title changed", lambda f, ax: change(ax.set_title("Hxg"), color="red", rotation=20))
case("title set again", lambda f, ax: (ax.set_title("Hxg", color="red"), ax.set_title("Hxg")))
case("title, two lines", lambda f, ax: ax.set_title("two\nlines", color="red", loc="left"))
case("titles", lambda f, ax: (ax.set_title("A", loc="left"), ax.set_title("B", loc="right"), ax.set_title("C")))
case("suptitle changed", lambda f, ax: change(f.suptitle("Hxg"), color="red", position=(.5, .5)))
case("text changed", lambda f, ax: change(ax.text(.4, .5, "Hxg"), alpha=.5, color="red", visible=True))
case("label cleared", lambda f, ax: (ax.set_xlabel("Hxg", color="red", rotation=20), ax.cla(), ax.set_xlabel("Hxg")))
case("math", lambda f, ax: (ax.set_xlabel("$x^2$", color="red"), ax.set_title(r"$\alpha$", loc="right")))
case("suptitle, two lines", lambda f, ax: f.suptitle("two\nlines", color="red"))
def rc(name, d, fn):
    def make(on):
        with plt.rc_context(d):
            f = plt.figure(figsize=(4, 4), dpi=100); ax = f.add_axes([.2, .2, .6, .6])
        if on:
            fn(ax)
        return f
    print("rc", name, ink(make, "rc " + name))
rc("labelpad", {"axes.labelpad": 20}, lambda ax: ax.set_xlabel("Hxg"))
rc("labelpad, own", {"axes.labelpad": 20}, lambda ax: ax.set_xlabel("Hxg", labelpad=4))
rc("labelpad, y", {"axes.labelpad": 20}, lambda ax: ax.set_ylabel("Hxg"))
rc("labelpad, cleared", {"axes.labelpad": 20}, lambda ax: (ax.cla(), ax.set_xlabel("Hxg")))
rc("label color", {"axes.labelcolor": "red"}, lambda ax: ax.set_xlabel("Hxg", labelpad=20))
rc("title location", {"axes.titlelocation": "right"}, lambda ax: ax.set_title("Hxg"))
def later(ax):
    with plt.rc_context({"axes.titlecolor": "red", "axes.titlelocation": "left"}):
        ax.set_title("Hxg")
rc("title color set later", {}, later)
with plt.rc_context({"axes.labelpad": 20}):
    print("bar, rc labelpad", ink(bar("horizontal"), "horizontal"))
f, ax = plt.subplots(); t = ax.set_title("A", color="red", loc="left")
print(t.get_color(), t.get_position(), t.get_ha(), t.get_rotation(), t.get_alpha(), t.get_style())
change(t, color="blue", x=.3, style="italic"); print(t.get_position(), t.get_color(), t.get_style())
t = ax.set_ylabel("q", rotation=0); print(t.get_rotation(), t.get_position()); ax.cla(); print(t.get_rotation(), [t.get_text()])
t = ax.text(0, 0, "a", color="red", alpha=.25); print(t.get_color(), t.get_alpha()); change(t, color="C1"); print(t.get_color())
f = plt.figure(); ax = f.add_subplot(projection="3d"); t = ax.set_xlabel("ab", color="red"); print(t.get_text(), t.get_color()); t.set_text("cd"); print(ax.get_xlabel())
