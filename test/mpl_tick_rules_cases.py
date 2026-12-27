# Ticks, their labels and the axis labels beside them, by tick_params, rcParams, set_xticks and a colorbar: the box (x from,
# to, y from, to; pixels) of the ink of one color each.  Matplotlib 3.11.1's output is mpl_tick_rules_cases.out.
import io
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

INK = {"r": (1, 0, 0), "g": (0, 1, 0), "b": (0, 0, 1), "m": (1, 0, 1)}


def ink(f, colors):
    b = io.BytesIO()
    f.savefig(b, format="png", dpi=100)
    b.seek(0)
    p = np.asarray(plt.imread(b)).astype(float)[:, :, :3]
    out = []
    for k in colors:
        y, x = np.nonzero(np.abs(p - np.array(INK[k])).sum(axis=2) < .7)
        out.append(k + " " + (" ".join(str(int(v)) for v in (x.min(), x.max(), y.min(), y.max())) if len(x) else "none"))
    return " | ".join(out)


def case(name, draw, colors):
    try:
        r = draw()
        r = ink(r, colors) if hasattr(r, "savefig") else str(r)
    except Exception as e:
        r = type(e).__name__
    print(name, "|", r)
    plt.close("all")
    matplotlib.rcdefaults()


def axes(names=True):
    f = plt.figure()
    a = f.add_axes([.25, .35, .5, .5])
    a.set_xlim(0, 1)
    a.set_ylim(0, 1)
    if names:
        a.set_xlabel("Axis", color="lime")
        a.set_ylabel("Axis", color="magenta")
    return f, a


def ticks(name, at, minor, *params, colors="gm"):
    def draw():
        f, a = axes()
        for set_ticks in (a.set_xticks, a.set_yticks):
            set_ticks(at)
            if minor:
                set_ticks(*minor, minor=True)
        for p in params:
            a.tick_params(**p)
        return f
    case(name, draw, colors)


HIDDEN = dict(bottom=False, labelbottom=False, left=False, labelleft=False)
for p in (dict(length=15), dict(length=0), dict(pad=10), dict(direction="in"), dict(width=3)):
    ticks("no ticks, %s" % p, [], None, p)
ticks("no major ticks, minor ones", [], ([.5], ["MM"]), dict(which="both", length=12))
ticks("no major ticks, minor ones without labels", [], ([.5],), dict(which="both", length=12))
ticks("no major ticks, a minor one out of view", [], ([2], ["MM"]), dict(which="both", length=12))
ticks("hidden", [.5], None, dict(length=15, **HIDDEN))
ticks("hidden, a minor tick at the major one", [.5], ([.5], ["MM"]), dict(which="minor", length=35), dict(length=15, **HIDDEN))
ticks("marks only", [.5], None, dict(length=15, labelbottom=False, labelleft=False))
ticks("labels only", [.5], None, dict(length=15, bottom=False, left=False))
ticks("hidden, then reset", [.5], None, dict(length=15, **HIDDEN), dict(reset=True), dict(top=False, right=False, labelcolor="blue"), colors="b")
for p in (dict(direction=None), dict(width=None), dict(width="2"), dict(length=-5), dict(length=float("nan")), dict(pad=float("inf")),
          dict(length=None), dict(pad=None), dict(pad="2"), dict(length="3"), dict(direction="up"), dict(color=None)):
    ticks("%s" % p, [.5], None, dict(labelcolor="blue"), p, colors="gbm")


def turned():
    f, a = axes()
    a.set_xticks([.5], ["12345678"])
    a.tick_params(length=15, labelrotation=90, labelcolor="blue")
    return f


case("turned labels", turned, "gbm")


def layout(images, rc={}, **params):
    def draw():
        matplotlib.rcParams.update(rc)
        f, axs = plt.subplots(1, 2, figsize=(6, 3))
        for a in axs:
            a.imshow(np.zeros((4, 4))) if images else a.plot([0, 1], [0, 1])
            a.set_xticks([])
            a.set_yticks([])
            if params:
                a.tick_params(**params)
            a.set_xlabel("xx", color="lime")
        f.tight_layout()
        return f
    return draw


case("tight_layout, no ticks", layout(True, length=0), "g")
# (what seaborn's set_theme() sets)
case("tight_layout, no ticks, by rcParams", layout(False, {"xtick.major.size": 6, "ytick.major.size": 6, "xtick.major.width": 1.25,
                                                           "xtick.minor.size": 4, "axes.axisbelow": True}), "g")


def place(**params):
    def draw():
        f, a = plt.subplots()
        a.set_xticks([.5], ["12345678"])
        a.set_yticks([.5])
        a.set_xlabel("Axis")
        a.set_ylabel("Axis")
        a.tick_params(length=20, **params)
        f.tight_layout()
        return " ".join("%.3f" % v for v in a.get_position().bounds)
    return draw


case("tight_layout, hidden", place(**HIDDEN), "")
case("tight_layout, hidden marks", place(bottom=False, left=False), "")
case("tight_layout, hidden labels", place(labelbottom=False, labelleft=False), "")


def layers(below, z):
    def draw():
        f, a = axes(False)
        a.set_axisbelow(below)
        a.set_xticks([.5])
        a.set_yticks([.5])
        a.bar([.5], [1], width=.5, color="blue", zorder=z)
        a.plot([.5, .5], [0, 1], color="lime", lw=3)
        a.tick_params(direction="in", length=20, width=6, color="red")
        return f
    return draw


for below in (True, "line", False):
    for z in (1, 2.2, 3):
        case("axisbelow %s, bar at %s" % (below, z), layers(below, z), "rgb")


def later(change, rc={"xtick.labelcolor": "blue", "xtick.major.size": 18, "xtick.color": "red", "xtick.major.width": 3}):
    def draw():
        f, a = axes(False)
        a.set_xticks([.5], ["88"])
        a.set_yticks([])
        matplotlib.rcParams.update(rc)
        change(a)
        return f
    return draw


case("rcParams set later, reset", later(lambda a: a.tick_params(axis="x", reset=True, top=False)), "rgb")
case("rcParams set later, clear", later(lambda a: (a.clear(), a.set_xticks([.5], ["88"]), a.set_yticks([]))), "rgb")
case("rcParams set later", later(lambda a: None), "rgb")


def rc(key, value):
    def draw():
        matplotlib.rcParams[key] = value
        f, a = axes(False)
        a.set_xticks([.5], ["88"])
        a.set_yticks([])
        return "%r | %s" % (matplotlib.rcParams[key], ink(f, "rgb"))
    return draw


for key, value in (("xtick.labelcolor", "ff0000"), ("xtick.labelcolor", (0, 0, 1)), ("xtick.labelcolor", "inherit"), ("xtick.labelcolor", "nope"),
                   ("xtick.direction", "in"), ("xtick.direction", "up"), ("ytick.direction", "IN"), ("xtick.major.size", "9"),
                   ("xtick.major.size", "x"), ("ytick.minor.pad", None)):
    case("%s = %r" % (key, value), rc(key, value), "")


def named(**kw):
    def draw():
        f, a = axes(False)
        a.set_xticks([.5], ["88"], **kw)
        return f
    return draw


for kw in (dict(c="blue", color="red"), dict(color="red", c="blue"), dict(fontdict={"color": "blue"}, c="red"),
           dict(fontdict={"c": "blue"}, color="red"), dict(color="nope")):
    case("set_xticks, %s" % kw, named(**kw), "rgb")


def steps(*changes):
    def draw():
        f, a = axes(False)
        a.set_xticks([.5])
        a.set_yticks([])
        for change in changes:
            change(a)
        return f
    return draw


def hide(a):
    a.tick_params(labelbottom=False)


def show(a):
    a.tick_params(labelbottom=True)


def red(a):
    plt.xticks(color="red")


def minor(a):
    a.set_xticks([.25], ["77"], minor=True)


case("plt.xticks(color=)", steps(red), "rb")
case("plt.xticks(color=), labels hidden", steps(hide, red, show), "rb")
case("plt.xticks(color=), then hidden and shown", steps(red, hide, show), "rb")
case("plt.xticks(minor=True, color=), none yet", steps(lambda a: plt.xticks(minor=True, color="blue"), minor), "rb")
case("plt.xticks(minor=True, color=)", steps(minor, lambda a: plt.xticks(minor=True, color="blue")), "rb")


def bar(change, place="right", label="0.5"):
    def draw():
        f = plt.figure()
        across = place in ("top", "bottom")
        a = f.add_axes([.1, .4, .8, .4] if across else [.7, .2, .2, .6])
        im = a.imshow([[0, 1]], cmap="gray")
        a.axis("off")
        b = f.colorbar(im, cax=f.add_axes([.2, .25, .6, .05] if across else [.4, .2, .03, .6]), ticks=[.5], ticklocation=place,
                       orientation="horizontal" if across else "vertical")
        b.set_ticks([.5], labels=[label])
        b.ax.tick_params(labelcolor="blue", color="red", width=4)
        b.set_label("Axis", color="lime")
        change(b, im)
        return f
    return draw


NONE = dict(labelright=False, right=False, labelbottom=False, bottom=False, labeltop=False, top=False)
for side in ("right", "bottom", "top"):
    case("colorbar %s" % side, bar(lambda b, im: None, side), "rgb")
    case("colorbar %s, length=20" % side, bar(lambda b, im: b.ax.tick_params(length=20), side), "rgb")
    case("colorbar %s, hidden, set_clim" % side, bar(lambda b, im: (b.ax.tick_params(**NONE), im.set_clim(0, .9)), side), "rgb")
    case("colorbar %s, hidden, update_normal" % side, bar(lambda b, im: (b.ax.tick_params(**NONE), b.update_normal(im)), side), "rgb")
case("colorbar right, hidden", bar(lambda b, im: b.ax.tick_params(**NONE)), "rgb")
case("colorbar right, hidden, length=20", bar(lambda b, im: b.ax.tick_params(length=20, **NONE)), "rgb")
case("colorbar left, a wide label", bar(lambda b, im: None, "left", "WWWWWWW"), "gb")


def below(name, *steps, colors="gb"):
    def draw():
        f = plt.figure()
        a = f.add_axes([.2, .5, .7, .4])
        a.set_yticks([])
        a.set_xlim(0, 1)
        if "g" in colors:
            a.set_xlabel("HH", color="lime")
        for args, kw, params in steps:
            if args:
                a.set_xticks(*args, **kw)
            a.tick_params(axis="x", **params)
        a.tick_params(axis="x", which="both", labelcolor="blue")
        return f
    case(name, draw, colors)


UP = dict(rotation=90)
MINOR = dict(minor=True, rotation=90)
for turn in (0, 45, 90):
    below("two lines at %d" % turn, (([.5], ["September\nSeptember"]), dict(rotation=turn), {}))
below("three lines at 90", (([.5], ["A\nB\nC"]), UP, {}))
below("two lines above", (([.5], ["May\nJune"]), UP, dict(labeltop=True, labelbottom=False)))
for pad in (25, 60):
    below("turned, a minor tick's pad %d" % pad, (([.5], ["Label"]), UP, {}), (([.2], ["i"]), dict(minor=True), dict(which="minor", pad=pad)))
below("turned, a padded minor tick out of view", (([.5], ["Label"]), UP, {}), (([5], ["i"]), dict(minor=True), dict(which="minor", pad=25)))
below("turned minor labels only", (([],), {}, {}), (([.5], ["minor label"]), MINOR, {}))
below("turned minor labels, the major tick out of view", (([7],), {}, {}), (([.5], ["minor label"]), MINOR, {}))
below("upright minor labels only", (([],), {}, {}), (([.5], ["minor label"]), dict(minor=True), dict(which="minor", length=3)))
for turn in (0, 90):
    below("minor labels above at %d" % turn, (([.5], ["a"]), {}, {}),
          (([.2], ["minor label"]), dict(minor=True, rotation=turn), dict(which="minor", labelbottom=False, labeltop=True)))
below("turned, hidden", (([.5], ["Label"]), UP, dict(labelbottom=False)))
below("turned, empty", (([.5], [""]), UP, {}))


def offset(name, *steps):
    # (the offset text, 1e6, below the labels)
    def draw():
        f = plt.figure()
        a = f.add_axes([.2, .5, .7, .4])
        a.set_yticks([])
        a.set_xticks([1000000.25, 1000000.6])
        a.set_xlim(1000000, 1000001)
        a.set_xticks([1000000.8], ["minor label"], minor=True, rotation=90)
        for params in steps:
            a.tick_params(axis="x", **params)
        a.tick_params(axis="x", which="both", labelcolor="blue")
        return f
    case(name, draw, "b")


offset("offset text", dict(labelrotation=90), dict(which="minor", pad=25))
offset("offset text, major labels above", dict(labelbottom=False, labeltop=True), dict(which="minor", pad=25))


def above(**params):
    def draw():
        f = plt.figure()
        a = f.add_axes([.2, .5, .7, .4])
        a.axis("off")
        cax = f.add_axes([.2, .5, .7, .1])
        b = f.colorbar(a.imshow([[0, 1], [1, 0]], cmap="gray"), cax=cax, location="top")
        b.set_ticks([.5], labels=["another label"])
        cax.tick_params(axis="x", labelrotation=90, labelcolor="blue", **params)
        b.set_label("HH", color="lime")
        return f
    return draw


case("colorbar top, turned", above(), "gb")
case("colorbar top, turned, hidden", above(labeltop=False, labelbottom=False), "gb")


# the axis labels beside ticks that are hidden or have no text
HIDDEN = dict(bottom=False, labelbottom=False, left=False, labelleft=False)


def bare(*steps, tight=False):
    def draw():
        f, a = plt.subplots() if tight else axes(False)
        a.plot([0, 10], color="black")
        a.set_xlabel("Time", color="lime")
        a.set_ylabel("Value", color="blue")
        for step in steps:
            step(a)
        if tight:
            f.tight_layout()
        return f
    return draw


for tight in (False, True):
    end = ", tight" if tight else ""
    case("ticks and labels hidden" + end, bare(lambda a: a.tick_params(**HIDDEN), tight=tight), "gb")
    case("labels hidden" + end, bare(lambda a: a.tick_params(labelbottom=False, labelleft=False), tight=tight), "gb")
    case("labels empty" + end, bare(lambda a: (a.set_xticks([0, 1], ["", ""]), a.set_yticks([0, 5], ["", ""])), tight=tight), "gb")

# a colorbar's ticks reset, whichever side they are on
OFF = dict(left=False, labelleft=False)
for side in ("right", "left"):
    for name, steps in (("reset", [dict(reset=True)]), ("reset, minor", [dict(reset=True, which="minor")]),
                        ("reset, left hidden", [dict(reset=True), OFF]),
                        ("reset, right hidden", [dict(reset=True), dict(right=False)]),
                        ("reset, labels right", [dict(reset=True), dict(labelleft=False, labelright=True)])):
        case("colorbar %s, %s" % (side, name),
             bar(lambda b, im: ([b.ax.tick_params(**kw) for kw in steps], b.ax.tick_params(labelcolor="blue", color="red", width=4)), side), "rgb")


# labels of two lines with math in them
def groups(turn, tight, names=("Control\n$n=100$", "Treatment\n$n=95$")):
    def draw():
        f, a = plt.subplots() if tight else axes(False)
        a.bar([0, 1], [1, 2], color="black")
        a.set_xlim(-.5, 1.5)
        a.set_xticks([0, 1], names, rotation=turn, color="blue")
        a.set_xlabel("Group", color="lime")
        if tight:
            f.tight_layout()
        return f
    return draw


for turn in (0, 45, 90):
    for tight in (False, True):
        case("math on a second line at %d%s" % (turn, ", tight" if tight else ""), groups(turn, tight), "gb")
case("math on both lines", groups(0, True, ("$x_1$\n$x^2$", "$a$\n$b$")), "gb")
