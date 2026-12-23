"""Font weights: what titles, labels, ticks, legends, tables and figure titles keep and read back, and the errors.
Run by Matplotlib 3.11.1 for the expected output (mpl_text_weight_rules.out)."""
import io
import warnings
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
from matplotlib import rcParams as rc

warnings.simplefilter("ignore")


def show(name, f):
    plt.close("all")
    old = dict((k, rc[k]) for k in ("font.weight", "axes.titleweight", "axes.labelweight", "font.size", "figure.titleweight"))
    try:
        print(name, f(plt.figure()))
    except (TypeError, ValueError, AttributeError) as e:
        print(name, type(e).__name__, str(e).split("(")[0].strip())
    for k, v in old.items():
        rc[k] = v


def titles(f):
    a = f.add_subplot()
    out = [a.set_title("T", fontweight="bold", weight="normal").get_weight(), a.set_title("T", weight="normal", fontweight="bold").get_weight()]
    rc["axes.titleweight"] = "bold"
    out += [a.set_title("T").get_weight(), a.set_title("T", fontproperties={"size": 12}).get_weight(),
            a.set_title("T", fontproperties={"weight": 600}).get_weight(), a.set_title("T", fontweight="light", fontproperties={}).get_weight(),
            a.set_title("T", {"weight": "normal"}).get_weight()]
    return out


def labels(f):
    rc["axes.labelweight"] = "bold"
    a = f.add_subplot()
    out = [a.set_xlabel("x").get_weight(), a.set_xlabel("x", fontproperties={"size": 12}).get_weight(), a.set_xlabel("y").get_weight(),
           a.set_ylabel("y", weight="heavy", fontproperties={"size": 12}).get_weight()]
    a.clear()
    return out + [a.set_xlabel("x").get_weight()]


def text(f):
    a = f.add_subplot()
    t = [a.text(0, 0, "A", fontdict={"weight": "bold"}), a.text(0, 0, "A", {"weight": "bold", "size": 7}), a.text(0, 0, "A", {"size": 7}, weight=600),
         a.text(0, 0, "A", fontproperties={"weight": "bold", "size": 8})]
    return [u.get_weight() for u in t]


def suptitles(f):
    out = []
    for kw in ({}, {"fontproperties": {"weight": "bold", "size": 20}}, {"fontproperties": {"weight": "bold"}}, {"fontsize": None},
               {"fontproperties": {"size": 20}, "weight": "bold"}, {"size": "small"}):
        t = f.suptitle("S", **kw)
        out.append((round(t.get_fontsize(), 3), t.get_weight()))
    return out


def detached(f):
    t = f.suptitle("old")
    f.clear()
    t.set_text("alone")
    f.add_subplot()
    f.tight_layout()
    u = f.suptitle("new")
    t.set_text("stale")
    return t.get_text(), u.get_text()


def table(f):
    a = f.add_subplot()
    out = []
    for w in ("normal", "bold"):
        c = a.table(cellText=[["0000000000"]], colWidths=[0.23])[0, 0]
        c.set_text_props(weight=w)
        f.canvas.draw()
        out.append(c.get_fontsize())
    return out


def rcaxes(key, v):
    def g(f):
        rc[key] = v
        return f.add_subplot().get_xlabel()
    return g


for f in (titles, labels, text, suptitles, detached, table):
    show(f.__name__, f)
for k in ("axes.titleweight", "axes.labelweight", "font.weight"):
    show(k, rcaxes(k, 1001))
AX = {
    "xlabel both": lambda a: a.set_xlabel("X", weight="bold", fontweight="normal"),
    "suptitle both": lambda a: a.figure.suptitle("S", fontweight="bold", weight="normal"),
    "suptitle sizes": lambda a: a.figure.suptitle("S", size=3, fontsize=4),
    "text both": lambda a: a.text(0, 0, "A", {"weight": "bold"}, fontweight="normal"),
    "text bad": lambda a: a.text(0, 0, "A", {"weight": "bad"}),
    "title fontdict both": lambda a: a.set_title("T", {"weight": "bold", "fontweight": "bold"}),
    "title fontdict bad": lambda a: a.set_title("T", fontdict={"weight": "bad"}, weight="bold"),
    "title bad first": lambda a: a.set_title("T", fontweight="bad", weight="bold"),
    "legend empty": lambda a: a.legend([], [], prop={"weight": "bad"}),
    "ticks bad": lambda a: a.set_xticks([1], ["a"], weight="bad"),
    "ticks both": lambda a: a.set_xticks([1], ["a"], weight="bold", fontweight="normal"),
    "ticklabels bad": lambda a: (a.set_xticks([1]), a.set_xticklabels(["a"], fontdict={"weight": 1001})),
}
for k, g in AX.items():
    def run(f):
        g(f.add_subplot())
        return "accepted"
    show(k, run)
