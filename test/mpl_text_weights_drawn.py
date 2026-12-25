# What a bold text draws (Sagebrush's SVG and layout): each line names a text and whether it is bold.
import io
import re
import warnings
import matplotlib.pyplot as plt
from matplotlib import rcParams as rc


def svg(f):
    b = io.StringIO()
    f.savefig(b, format="svg")
    plt.close("all")
    return b.getvalue()


def bold(f):
    s = svg(f)
    out = {}
    for m in re.finditer(r'<g font-size="[^"]*"([^>]*)>((?:<text.*?</text>)*)</g>|<text([^>]*)>(.*?)</text>', s):
        if m.group(3) is None:
            for own, t in re.findall(r"<text([^>]*)>(.*?)</text>", m.group(2)):
                out[t] = "bold" in (own if "font-weight" in own else m.group(1))
        else:
            out[re.sub(r"<[^>]*>|\u200b", "", m.group(4))] = 'font-weight="bold"' in m.group(3)
    return " ".join("%s:%s" % (k, "B" if v else "-") for k, v in sorted(out.items()))


def every(**kw):
    f, a = plt.subplots()
    a.set_title("title", **kw)
    a.set_xlabel("xlab", **kw)
    a.set_ylabel("ylab", **kw)
    a.text(0.5, 0.5, "one\ntwo", **kw)
    a.annotate("note", (0.1, 0.1), **kw)
    a.set_xticks([0, 1], ["p", "q"], **kw)
    a.set_yticks([0, 1], ["r", "s"])
    f.suptitle("sup", **kw)
    return f


print("plain   ", bold(every()))
print("bold    ", bold(every(fontweight="bold")))
print("semibold", bold(every(weight="semibold")))
print("549, 550", bold(every(weight=549)) == bold(every()), bold(every(weight=550)) == bold(every(weight="bold")))
f, a = plt.subplots()
a.set_title("title", fontdict={"fontweight": "bold"})
a.set_xlabel("xlab").set_fontweight("bold")
t = a.text(0, 0, "text")
t.set_fontweight("bold")
a.set_xticks([0, 1], ["p", "q"])
a.set_yticks([0, 1])
a.set_yticklabels(["r", "s"], fontweight="bold")
print("setters ", bold(f))
for name, kw in (("entries", {"prop": {"weight": "bold"}}), ("title", {"title_fontproperties": {"weight": "bold"}})):
    f, a = plt.subplots()
    a.set_xticks([])
    a.set_yticks([])
    a.plot([1, 2], label="wide entry")
    a.plot([2, 1], label="b")
    a.legend(title="head", **kw)
    print("legend", name, bold(f))
for key in ("font.weight", "axes.titleweight", "axes.labelweight", "figure.titleweight"):
    rc[key] = "bold"
    print("rc", key, bold(every()))
    rc[key] = "normal"
f, a = plt.subplots()
a.set_title("a $x$ b", weight="bold")
print(re.search(r">(a .*?)</text>", svg(f)).group(1))


def box(weight, prop=None):
    # the widths of a text's box and of a legend's frame
    f, a = plt.subplots()
    a.text(0.1, 0.5, "wwwwwwwwww", weight=weight, bbox={"boxstyle": "square,pad=0", "fc": "red"})
    s = svg(f)
    d = re.search(r'<(?:path|rect)[^>]*fill="(?:#ff0000|red)"[^>]*>', s).group(0)
    xs = [float(v) for v in re.findall(r"[ML ](-?[0-9.]+) -?[0-9.]+", re.search(r' d="([^"]*)"', d).group(1))] if " d=" in d else None
    return round(max(xs) - min(xs), 1) if xs else float(re.search(r' width="([^"]*)"', d).group(1))


# (matplotlib's SVG backend: ten w are 10 * 1675 units of DejaVu Sans, 10 * 1892 of DejaVu Sans Bold, of 2048 a font size)
print("box", box("normal"), box("bold"), round(10 * 1675 / 2048 * 1000 / 72, 1), round(10 * 1892 / 2048 * 1000 / 72, 1))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    f, a = plt.subplots()
    a.text(0, 0, "z", weight="light")
    print([str(x.message) for x in w])
f = plt.figure()
a = f.add_subplot(projection="3d")
a.set_xlabel("xlab", fontweight="bold")
a.set_ylabel("ylab")
a.set_zlabel("zlab", {"weight": "bold"})
a.set_title("title", weight="bold")
s = svg(f)
print("3-D     ", [bool(re.search(r'<text[^>]*font-weight="bold"[^>]*>%s<' % t, s)) for t in ("xlab", "ylab", "zlab", "title")])
for where in ("vertical", "horizontal"):
    f, a = plt.subplots()
    f.colorbar(a.imshow([[1, 2]]), orientation=where).set_label("scale", weight="bold")
    print("colorbar", where, "scale:B" in bold(f))
import seaborn as sns
ax = sns.heatmap([[1, 2], [3, 4]], annot=True, annot_kws={"weight": "bold", "size": 14}, cbar=False)
print("heatmap ", len(re.findall(r'<text[^>]*font-size="19.44"[^>]*font-weight="bold"[^>]*>[1-4]<', svg(ax.figure))))
f = plt.figure()
f.suptitle("old")
f.clf()
print("cleared ", "old" in svg(f))
b = {}
for weight in ("normal", "bold"):
    f, a = plt.subplots()
    a.text(0.5, 0.5, "Hello", weight=weight)
    p = io.BytesIO()
    f.savefig(p, format="png")
    b[weight] = p.getvalue()
print("png differs", b["normal"] != b["bold"])


# (one weight for each kind of label: the minor ticks', the colorbar's, the 3-D axes', the legend columns')
def ticks(set_):
    f, a = plt.subplots()
    a.set_xticks([])
    a.set_yticks([])
    set_(f, a)
    return bold(f)


print("minor   ", ticks(lambda f, a: a.set_xticks([.5], ["Only"], minor=True, fontweight="bold")))
print("minor y ", ticks(lambda f, a: (a.set_yticks([.5], ["Only"], minor=True, rotation=30, fontweight="bold"), a.set_yticks([0], ["major"]))))
print("major   ", ticks(lambda f, a: (a.set_xticks([.5], ["Only"], minor=True), a.set_xticks([0], ["major"], weight="bold"))))
print("fontdict", ticks(lambda f, a: (a.set_xticks([0]), a.set_xticklabels(["One"], fontdict={"weight": "bold"}))))
print("math    ", re.search(r">([^>]*<tspan font-weight=\"normal\">.*?</tspan>)", svg((lambda f, a: (a.set_xticks([.5], ["$x$"], weight="bold"), f)[1])(*plt.subplots()))).group(1)[:40])
rc["font.weight"] = "bold"
f, a = plt.subplots()
rc["font.weight"] = "normal"
a.clear()
a.set_xticks([.5], ["Reset"])
a.set_yticks([])
print("cleared ", bold(f))


def low_high(f, a):
    c = f.colorbar(a.imshow([[1, 2]]))
    a.set_xticks([])
    a.set_yticks([])
    c.set_ticks([1, 2])
    c.set_ticklabels(["Low", "High"], fontweight="bold")


print("colorbar", ticks(low_high))
for k in (0, 1):
    def two(f, a):
        a.plot([1, 2], label="p")
        a.plot([2, 1], label="q")
        a.set_xticks([])
        a.set_yticks([])
        a.legend(ncols=2).get_texts()[k].set_fontweight("bold")
    print("columns ", ticks(two))
for kw, w in (({"weight": "bold"}, "normal"), ({}, "bold")):
    rc["font.weight"] = w
    a = plt.figure().add_subplot(projection="3d")
    rc["font.weight"] = "normal"
    a.set_xticks([])
    a.set_yticks([])
    a.set_zticks([0], ["Z"], **kw)
    print("3-D tick", bool(re.search(r'<text[^>]*font-weight="bold"[^>]*>Z<', svg(a.figure))))


# (pyplot's xticks and yticks: the major labels' or the minor ones' weight and rotation, by keyword or fontdict)
def drawn(s):
    return " ".join("%s:%s%g" % (t, "B" if "font-weight=\"bold\"" in p else "-", -float((re.search(r"rotate\((-?[0-9.]+)", p) or [0, 0])[1]))
                    for p, t in sorted(re.findall(r"<text([^>]*)>(Major|Minor|North|East|Up)<", s), key=lambda m: m[1]))


for axis in "xy":
    other, one, ticks_ = "y" if axis == "x" else "x", getattr(plt, axis + "ticks"), "set_%sticks" % axis
    for kw in ({"rotation": 45, "weight": "bold"}, {"fontdict": {"rotation": 30, "fontweight": "bold"}, "rotation": 45, "weight": "normal"}):
        f, a = plt.subplots()
        getattr(a, ticks_)([0], ["Major"])
        one([.5], ["Minor"], minor=True, **kw)
        print("pyplot minor", axis, drawn(svg(f)))
        f, a = plt.subplots()
        one([0], ["Major"], **kw)
        one([.5], ["Minor"], minor=True)
        print("pyplot major", axis, drawn(svg(f)))
    f, a = plt.subplots()
    getattr(a, ticks_)([0], ["Major"])
    getattr(a, ticks_)([.5], ["Minor"], minor=True)
    one(minor=True, rotation=45, weight="bold")
    print("pyplot now  ", axis, drawn(svg(f)))
    f = plt.figure()
    a = f.add_subplot(projection="3d")
    one([0], ["East"], fontweight="bold")
    getattr(a, "set_%sticks" % other)([0], ["North"], fontdict={"weight": "bold"})
    a.set_zticks([0], ["Up"], weight="bold", fontdict={"weight": "normal"})
    print("pyplot 3-D  ", axis, re.sub(r"[-0-9.]*( |$)", r"\1", drawn(svg(f)).replace(":-", ":R")))
f, a = plt.subplots(figsize=(6, 4))
a.set_xticks([.5], ["0" * 30], weight="bold", rotation=90)
f.tight_layout()
s = svg(f)
m = re.search(r'<text x="([^"]*)" y="([^"]*)"[^>]*rotate\(-90[^>]*>0{30}<', s)
# (30 digits of 1425 units of 2048 and 10 points; the label's middle, so its top is below the axes)
half = 30 * 1425 / 2048 * 1000 / 72 / 2
print("turned  ", float(m.group(2)) - half > f.axes[0].get_position().y0 * 0 + 400 * (1 - f.axes[0].get_position().y0) + 3)
for key in ("axes.titleweight", "axes.labelweight", "font.weight"):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        rc[key] = "light"
        f, a = plt.subplots()
        a.set_title("t")
        a.set_xlabel("x")
        rc[key] = "normal"
        print("light", key, len(w) > 0, all("no light font" in str(x.message) for x in w))
