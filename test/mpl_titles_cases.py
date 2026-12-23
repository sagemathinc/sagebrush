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

# ---- what the review of the titles found, and its neighbours: a text as the pixels that go when it is hidden, and values
def box(a, b):
    d = np.abs(a - b).max(axis=2) > .25
    if not d.any():
        return "nothing"
    ys, xs = np.nonzero(d.any(axis=1))[0].tolist(), np.nonzero(d.any(axis=0))[0].tolist()
    c = np.round(a[d] * 255).astype(int); k = c[:, 0] * 65536 + c[:, 1] * 256 + c[:, 2]; v, n = np.unique(k, return_counts=True)
    dark, most = int(k[int(np.argmin(c.sum(axis=1)))]), int(n.max())
    return "%s #%06x #%06x" % ([xs[0], ys[0], xs[-1] + 1, ys[-1] + 1], dark, int(v[int(np.argmax(n))]) if 2 * most > len(k) else dark)
def tog(name, mk):
    try:
        f, ax = plt.subplots(figsize=(4, 4), dpi=100); ax.set_position([.2, .2, .6, .6])
        t = mk(f, ax); a = png(f); t.set_visible(False); r = box(a, png(f))
    except Exception as e:
        r = type(e).__name__ + ": " + str(e)[:150]
    plt.close("all"); print(name, r)
def val(name, fn):
    try:
        r = fn()
    except Exception as e:
        r = type(e).__name__ + ": " + str(e)[:200]
    plt.close("all"); print(name, r)
A = lambda: plt.subplots()[1]
case("2a", lambda f, ax: ax.set_title("Hxg", color="C10"))
case("2b", lambda f, ax: ax.set_xlabel("Hxg", color=("red", .5)))
case("2c", lambda f, ax: ax.set_title("Hxg", color=np.array([1., 0, 0])))
case("2d", lambda f, ax: ax.text(.5, .5, "Hxg", color=("red", .5)))
case("2e", lambda f, ax: ax.text(.5, .5, "Hxg", color="C10"))
case("2f", lambda f, ax: ax.annotate("Hxg", (.5, .5), color=("red", .5)))
def st(f, ax, **k): f.suptitle("A", **k); return f.suptitle("Hxg")
case("3", lambda f, ax: st(f, ax, x=.12, y=.42, rotation=90))
val("3g", lambda: (lambda t: (t.get_position(), t.get_rotation(), t.get_color(), t.get_ha(), t.get_va(), t.get_fontsize(), t.get_weight(), t.get_visible(), t.get_alpha(), t.get_style()))(st(plt.figure(), None, x=.12, y=.42, rotation=90, color="red", ha="left", va="bottom", fontsize=20, weight="bold", visible=False, alpha=.5, style="italic")))
case("3c", lambda f, ax: st(f, ax, color="red", backgroundcolor="yellow"))
case("4", lambda f, ax: (ax.set_xlabel("A", backgroundcolor="red"), ax.cla(), ax.set_xlabel("Hxg")))
val("4g", lambda: (lambda ax: (ax.set_xlabel("A", alpha=.5, visible=False, position=(.2, .1)), ax.cla(), (lambda t: (t.get_alpha(), t.get_visible(), t.get_position(), t.get_va()))(ax.set_xlabel("b"))))(A())[-1])
case("5a", lambda f, ax: ax.set_title("Hxg", style="italic", fontstyle="normal"))
case("5b", lambda f, ax: ax.set_title("Hxg", color="red", c="black"))
case("5c", lambda f, ax: ax.set_title("Hxg", c="black", color="red"))
case("5d", lambda f, ax: ax.set_title("Hxg", ha="left", horizontalalignment="right"))
val("5e", lambda: A().set_title("Hxg", size=20, fontsize=8).get_size())
val("5f", lambda: A().set_title("Hxg", {"c": "red", "color": "blue"}).get_color())
val("5g", lambda: A().set_title("Hxg", weight="bold", fontweight="normal").get_weight())
for bs in ("circle", "round", "square", "round4", "sawtooth", "larrow", "rarrow", "darrow", "ellipse", "roundtooth", "round,pad=1"):
    case("6 " + bs, lambda f, ax: ax.set_title("Hxg", bbox=dict(boxstyle=bs, fc="lime")))
case("6 text circle", lambda f, ax: ax.text(.5, .5, "Hxg", bbox=dict(boxstyle="circle", fc="lime")))
case("7", lambda f, ax: ax.set_xlabel("Hxg", position=(.2, .4)))
val("7g", lambda: [t.get_position() for ax in [A()] for t in (ax.set_xlabel("Hxg", position=(.2, .4)), ax.set_ylabel("Hxg", position=(.2, .4)))])
val("7h", lambda: [t.get_position() for ax in [A()] for t in (ax.set_xlabel("Hxg", x=.2, y=.4), ax.set_ylabel("Hxg", x=.2, y=.4))])
val("7i", lambda: [t.get_position() for ax in [A()] for t in (ax.set_title("Hxg", position=(.2, .4)), ax.set_title("H", loc="left", position=(.2, .4)))])
def bad(f, ax, how):
    try: how(ax)
    except ValueError: pass
case("8a", lambda f, ax: bad(f, ax, lambda ax: ax.text(.5, .5, "Hxg", style="slanted")))
case("8b", lambda f, ax: bad(f, ax, lambda ax: ax.annotate("Hxg", (.5, .5), style="slanted")))
RA = (1, 0, 0, .5)
case("9a", lambda f, ax: ax.set_title("Hxg", color=RA)); case("9b", lambda f, ax: ax.set_xlabel("Hxg", color=RA))
case("9c", lambda f, ax: f.suptitle("Hxg", color=RA)); case("9d", lambda f, ax: ax.text(.5, .5, "Hxg", color=RA))
case("9e", lambda f, ax: ax.set_title("Hxg", color="#ff000080"))
Y = dict(alpha=0, backgroundcolor="yellow")
def tl(fn):
    def g():
        f, ax = plt.subplots(figsize=(4, 4), dpi=100); fn(f, ax); f.tight_layout(); p = ax.get_position(); return [round(float(v), 2) for v in (p.x0, p.y0, p.x1, p.y1)]
    return g
LT = "long text"
val("12 plain", tl(lambda f, ax: ax.set_xlabel(LT)))
val("12 x90", tl(lambda f, ax: ax.set_xlabel(LT, rotation=90, color="red"))); val("12 x30", tl(lambda f, ax: ax.set_xlabel(LT, rotation=30)))
val("12 y0", tl(lambda f, ax: ax.set_ylabel(LT, rotation=0))); val("12 y270", tl(lambda f, ax: ax.set_ylabel(LT, rotation=270)))
val("12 y0 right", tl(lambda f, ax: ax.set_ylabel(LT, rotation=0, ha="right")))
val("12 t90", tl(lambda f, ax: ax.set_title(LT, rotation=90))); val("12 t45", tl(lambda f, ax: ax.set_title(LT, rotation=45)))
val("12 tleft", tl(lambda f, ax: ax.set_title(LT, loc="left", fontsize=20))); val("12 t2", tl(lambda f, ax: ax.set_title("a\nb")))
val("12 hidden", tl(lambda f, ax: ax.set_xlabel(LT, visible=False))); val("12 hidden t", tl(lambda f, ax: ax.set_title(LT, visible=False)))
val("12 x va", tl(lambda f, ax: ax.set_xlabel(LT, va="bottom"))); val("12 bbox", tl(lambda f, ax: ax.set_xlabel(LT, bbox=dict(fc="red", pad=20))))
val("12 ty", tl(lambda f, ax: ax.set_title(LT, y=1.2)))
def shared(f, ax, fn): d = {"facecolor": "yellow"}; fn(ax)("Hxg", bbox=d); d["facecolor"] = "red"
def cbar(fn, o="vertical"):
    def make(on):
        f = plt.figure(figsize=(4, 4), dpi=100); cax = f.add_axes([.5, .2, .05, .6] if o == "vertical" else [.2, .5, .6, .05])
        cb = f.colorbar(matplotlib.cm.ScalarMappable(cmap="gray"), cax=cax, orientation=o)
        if on: fn(cb)
        return f
    return make
print("14a", ink(cbar(lambda cb: cb.ax.set_ylabel("Hxg").set_va("bottom")), "vertical"))
print("14b", ink(cbar(lambda cb: cb.ax.set_ylabel("Hxg", va="bottom")), "vertical"))
print("14c", ink(cbar(lambda cb: cb.ax.set_ylabel("Hxg")), "vertical"))
print("14d", ink(cbar(lambda cb: cb.set_label("Hxg", color=RA)), "vertical"))
print("14e", ink(cbar(lambda cb: cb.set_label("Hxg", **Y)), "vertical"))
def cb0(): f, ax = plt.subplots(); return f.colorbar(matplotlib.cm.ScalarMappable(), ax=ax)
val("14g", lambda: (lambda t: (t.get_va(), t.get_ha(), t.get_position(), t.get_rotation()))(cb0().ax.set_ylabel("Hxg")))
val("14h", lambda: A().set_xlabel("a").get_va()); val("14i", lambda: A().set_ylabel("a").get_va())
D3 = lambda: plt.figure().add_subplot(projection="3d")
G = lambda t: (t.get_position(), t.get_ha(), t.get_va(), t.get_weight(), t.get_rotation(), t.get_fontsize(), t.get_color())
for a in "xyz":
    val("15 " + a, lambda: G(getattr(D3(), "set_%slabel" % a)("ABC")))
    val("15b " + a, lambda: G(getattr(D3(), "set_%slabel" % a)("ABC", loc="right" if a == "x" else "top", weight="bold")))
    for l in ("top", "left", "center", "bottom", "right"): val("15 %s %s" % (a, l), lambda: G(getattr(D3(), "set_%slabel" % a)("ABC", loc=l)))
val("16a", lambda: A().text(.5, .5, "A", visible=False).get_visible()); val("16b", lambda: A().text(.5, .5, "A").get_visible())
for nm, mk in (("text", lambda: A().text(.5, .5, "A")), ("ann", lambda: A().annotate("A", (.5, .5))), ("title", lambda: A().set_title("A")), ("xl", lambda: A().set_xlabel("A")), ("sup", lambda: plt.figure().suptitle("A"))):
    val("16 bg " + nm, lambda: (lambda t: (t.get_bbox_patch(), t.set_backgroundcolor("red"), t.get_bbox_patch().get_facecolor(), t.set_bbox(dict(fc="blue")), t.get_bbox_patch().get_facecolor(), t.get_bbox_patch().get_edgecolor(), t.set_bbox(None), t.get_bbox_patch()))(mk()))
    val("16 props " + nm, lambda: (lambda t: [getattr(t, "set_" + k)(v) for k, v in dict(alpha=.5, color="red", fontsize=9, rotation=30, ha="right", va="top", style="italic", weight="bold", visible=False, zorder=7).items()] + [getattr(t, "get_" + k)() for k in "alpha color fontsize rotation ha va style weight visible zorder".split()])(mk())[10:])
val("17a", lambda: A().annotate("A", (.5, .5), c="C1").get_color()); val("17b", lambda: A().text(.5, .5, "A", color=(1, 0, 0, .2)).get_color()); val("17c", lambda: A().text(.5, .5, "A").get_color())
val("17d", lambda: A().text(.5, .5, "A", color=("red", .5)).get_color())
def rcv(d, fn):
    with plt.rc_context(d): return fn()
val("18a", lambda: rcv({"axes.titlecolor": "red", "axes.labelcolor": "blue"}, lambda: (lambda ax: (ax.set_title("a").get_color(), ax.set_xlabel("b").get_color(), ax.set_ylabel("b").get_color()))(A())))
def regreen():
    ax = A(); ax.set_title("a", color="green")
    with plt.rc_context({"axes.titlecolor": "red"}): return ax.set_title("b").get_color()
val("18b", regreen); val("18c", lambda: (lambda ax: (ax.set_title("a", color="green"), ax.set_title("b").get_color()))(A())[1])
val("18d", lambda: rcv({"text.color": "orange"}, lambda: (lambda ax: (ax.set_title("a").get_color(), ax.set_xlabel("b").get_color(), ax.text(0, 0, "c").get_color(), ax.figure.suptitle("a").get_color()))(A())))
val("18e", lambda: (lambda ax: (ax.set_xlabel("a", color="green"), ax.set_xlabel("b").get_color()))(A())[1])
val("19a", lambda: A().set_title("A", font={"style": "italic"}).get_style()); val("19b", lambda: rcv({"font.style": "italic"}, lambda: (lambda ax: [t.get_style() for t in (ax.set_title("a"), ax.set_xlabel("b"), ax.text(0, 0, "c"), ax.annotate("d", (0, 0)), ax.figure.suptitle("a"))])(A())))
val("19c", lambda: A().set_xlabel("A", fontproperties={"style": "italic"}).get_style()); val("19d", lambda: A().text(0, 0, "A", font={"style": "italic", "size": 20}).get_style())
for nm in ("set_title", "set_xlabel", "set_ylabel"):
    for k in (dict(color=None), dict(backgroundcolor="badcolor"), dict(bbox={"fc": "badcolor"}), dict(rotation="45"), dict(rotation=None), dict(arrowprops={}), dict(alpha=2), dict(rotation_mode="wrong"), dict(bbox={"boxstyle": "nope"}), dict(bbox={"foo": 1}), dict(color="bad")):
        val("20 %s %s" % (nm, k), lambda: getattr(A(), nm)("A", **k).get_text())
for k in (dict(color=None), dict(backgroundcolor="badcolor"), dict(bbox={"fc": "badcolor"}), dict(rotation="45"), dict(rotation=None), dict(arrowprops={}), dict(alpha=2), dict(rotation_mode="wrong"), dict(bbox={"boxstyle": "nope"}), dict(bbox={"foo": 1}), dict(foo=1)):
    val("21 text %s" % k, lambda: A().text(.5, .5, "A", **k).get_text())
    val("21 sup %s" % k, lambda: plt.figure().suptitle("A", **k).get_text())
    if "arrowprops" not in k: val("21 ann %s" % k, lambda: A().annotate("A", (.5, .5), **k).get_text())

B = dict(boxstyle="round", fc="yellow", ec="red", lw=3)
for r in (0, 30, 90, 180): tog("turn box %d" % r, lambda f, ax: ax.set_title("Hxg", bbox=B, rotation=r)); tog("turn circle %d" % r, lambda f, ax: ax.text(.5, .5, "Hxg", bbox=dict(boxstyle="circle", fc="lime"), rotation=r))
for bs in ("rarrow,head_width=2", "rarrow,head_angle=60", "rarrow,head_angle=-60", "darrow,head_angle=-90", "larrow,head_width=0.5", "round4,rounding_size=.5,pad=.8", "sawtooth,tooth_size=.4", "round,rounding_size=0", "circle,pad=1", "ellipse,pad=0", "larrow,foo=1", "rarrow,head_angle=360", "rarrow,head_width=-1", "Circle"):
    tog("style " + bs, lambda f, ax: ax.text(.5, .5, "Hxg", bbox=dict(boxstyle=bs, fc="lime", ec="none")))
tog("title left size", lambda f, ax: ax.set_title("Hxg", loc="left", fontsize=8, pad=-9)); tog("title va top", lambda f, ax: ax.set_title("Hxg", va="top")); tog("title 30", lambda f, ax: ax.set_title("Hxg", rotation=30)); tog("title 90 top", lambda f, ax: ax.set_title("Hxg", rotation=90, va="center"))
def both(f, ax): ax.set_title("L", loc="left"); return ax.set_title("Hxg", y=.5)
def both2(f, ax): t = ax.set_title("L", loc="left"); ax.set_title("Hxg", y=.5); return t
def both3(f, ax): t = ax.set_title("Hxg", y=.5); ax.set_title("L", loc="left"); return t
tog("both", both); tog("both2", both2); tog("both3", both3)
for n, f0 in (("set_ha", lambda t: t.set_ha("right")), ("set_va", lambda t: t.set_va("top")), ("set_fontsize", lambda t: t.set_fontsize(20)), ("set_rotation", lambda t: t.set_rotation(45)), ("set_color", lambda t: t.set_color(("red", .5))), ("set_bbox", lambda t: t.set_bbox(dict(fc="cyan"))), ("bg", lambda t: t.set_backgroundcolor("cyan")), ("patch", lambda t: (t.set_backgroundcolor("cyan"), t.get_bbox_patch().set_facecolor("lime"))), ("bold", lambda t: t.set_weight("bold")), ("alpha", lambda t: t.set_alpha(.3)), ("bbox off", lambda t: (t.set_bbox(B), t.set_bbox(None)))):
    for m, mk in (("text", lambda f, ax: ax.text(.5, .5, "Hxg")), ("ann", lambda f, ax: ax.annotate("Hxg", (.5, .5))), ("title", lambda f, ax: ax.set_title("Hxg")), ("xlabel", lambda f, ax: ax.set_xlabel("Hxg")), ("ylabel", lambda f, ax: ax.set_ylabel("Hxg")), ("sup", lambda f, ax: f.suptitle("Hxg"))):
        def go(f, ax): t = mk(f, ax); f0(t); return t
        tog(m + " " + n, go)
def twin(f, ax): return ax.twinx().set_ylabel("Hxg", color="red")
tog("twin", twin); tog("twin va", lambda f, ax: ax.twinx().set_ylabel("Hxg", va="bottom"))
val("twin va get", lambda: A().twinx().set_ylabel("a").get_va())
tog("bg twice", lambda f, ax: ax.set_xlabel("Hxg", bbox=dict(fc="yellow", ec="red"), backgroundcolor="cyan")); tog("bg title", lambda f, ax: ax.set_title("Hxg", bbox=dict(fc="yellow", ec="red"), backgroundcolor="cyan"))
val("loc bad", lambda: A().set_xlabel("a", loc="top")); val("loc and x", lambda: A().set_xlabel("a", loc="left", x=.3)); val("loc bad y", lambda: A().set_ylabel("a", loc="left"))
val("sup none twice", lambda: (lambda f: (f.suptitle("a", color=None), f.suptitle("b", color=None)))(plt.figure())); val("fontdict pos", lambda: A().set_title("a", {"y": .3, "x": .2}).get_position())
val("fontdict bad", lambda: A().set_title("a", {"foo": 3})); val("title font", lambda: (lambda t: (t.get_style(), t.get_size(), t.get_weight()))(A().set_title("a", font={"style": "italic", "size": 7, "weight": "bold"})))
val("color kept", lambda: (lambda c: (lambda t: (c.__setitem__(0, 0.), t.get_color()))(A().text(0, 0, "a", color=c)))([1., 0, 0])[1])
val("patch get", lambda: (lambda p: (p.get_facecolor(), p.get_edgecolor(), p.get_linewidth(), p.get_alpha()))(A().text(0, 0, "a", bbox=dict(fc="red", ec=(0, 1, 0, .5), lw=2, alpha=.5)).get_bbox_patch()))
val("patch def", lambda: (lambda p: (p.get_facecolor(), p.get_edgecolor(), p.get_linewidth(), p.get_alpha()))(A().text(0, 0, "a", bbox={}).get_bbox_patch()))
def arrow(f, ax, **k): return ax.annotate("Hxg", (.1, .1), (.6, .6), **k)
for bs in ("round", "circle", "darrow"): tog("arrow " + bs, lambda f, ax: arrow(f, ax, arrowprops=dict(arrowstyle="->"), bbox=dict(boxstyle=bs, fc="lime")))
tog("arrow bad color", lambda f, ax: arrow(f, ax, arrowprops=dict(arrowstyle="->", color="nope"))); tog("arrow C10", lambda f, ax: arrow(f, ax, arrowprops=dict(arrowstyle="->", color="C13"))); tog("arrow pair", lambda f, ax: arrow(f, ax, arrowprops=dict(arrowstyle="->", color=("red", .5))))
def d3(name, k, a="x"):
    try:
        f = plt.figure(figsize=(4, 4), dpi=100); ax = f.add_subplot(projection="3d"); t = getattr(ax, "set_%slabel" % a)("Hxg", **k); p = png(f); t.set_visible(False); r = box(p, png(f))
    except Exception as e: r = type(e).__name__ + ": " + str(e)[:150]
    plt.close("all"); print("3d", name, a, r)
for a in "xyz": d3("plain", {}, a); d3("bold red", dict(weight="bold", color="red"), a); d3("alpha box", dict(alpha=0, backgroundcolor="yellow", labelpad=12), a); d3("circle", dict(bbox=dict(boxstyle="circle", fc="lime")), a)
# (a label far off stays on the page where the page lays the plot out itself: Matplotlib's here, too)
def far(a):
    f, ax = plt.subplots(figsize=(7, 6), dpi=100); t = getattr(ax, "set_%slabel" % a)("Hxg", labelpad=20, color="red"); p = png(f)
    plt.close("all"); return bool(((p[:, :, 0] > .9) & (p[:, :, 1] < .5)).sum() > 40)
val("far", lambda: (far("x"), far("y")))
import warnings
def hatched(mk):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore"); return ink(lambda on: mk(on), "hatched").split(" #")[0]
def title_hatch(on):
    f, ax = plt.subplots(figsize=(4, 4), dpi=100); ax.set_position([.2, .2, .6, .6])
    if on:
        ax.set_title("Hxg", bbox=dict(fc="lime", hatch="//"))
    return f
# (its place only: the hatch is not drawn here, with a warning)
print("hatched box", hatched(title_hatch), "#000000 #000000")
