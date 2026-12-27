# Axes.pie's options as Matplotlib 3.11 reads them: data=, labels of None, wedgeprops, textprops, rotatelabels,
# colors, positional explode, and what a frameless Axes draws.  test/mpl_pie_options.out is Matplotlib 3.11.1's output.
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import to_hex
warnings.simplefilter("ignore")


def case(label, f):
    plt.close("all")
    try:
        out = f(plt.subplots()[1])
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)


def texts(ts):
    return [(t.get_text(), round(float(t.get_position()[0]), 4), round(float(t.get_position()[1]), 4),
             round(float(t.get_fontsize()), 2), to_hex(t.get_color()), round(float(t.get_rotation()), 3),
             t.get_ha(), t.get_va()) for t in ts]


def wedges(r):
    return [(to_hex(w.get_facecolor(), True), to_hex(w.get_edgecolor(), True), w.get_linewidth(), w.width, w.get_alpha(),
             w.get_label()) for w in r.wedges]


case("data", lambda ax: [float(v) for v in ax.pie("amount", data={"amount": [1, 3]}).fracs])
case("data labels", lambda ax: texts(ax.pie("n", labels="who", data={"n": [1, 3], "who": ["a", "b"]}).texts[0]))
case("data missing", lambda ax: ax.pie("n", labels="who", data={"n": [1, 3]}))
case("labels None", lambda ax: texts(ax.pie([1, 1], labels=[None, "x"]).texts[0]))
case("labels numbers", lambda ax: texts(ax.pie([1, 1], labels=[1, 2.5]).texts[0]))
case("explode second", lambda ax: [tuple(round(float(c), 4) for c in w.center) for w in ax.pie([1, 1], [0.1, 0]).wedges])
case("defaults", lambda ax: wedges(ax.pie([1, 1])))
case("wedgeprops", lambda ax: wedges(ax.pie([1, 1], wedgeprops={"width": 0.4, "edgecolor": "w", "linewidth": 3})))
case("wedgeprops alias", lambda ax: wedges(ax.pie([1, 1], wedgeprops=dict(ec="red", lw=2, alpha=0.5))))
case("wedgeprops face", lambda ax: wedges(ax.pie([1, 1], wedgeprops=dict(facecolor="green"))))
case("wedgeprops label", lambda ax: wedges(ax.pie([1, 1], labels=["a", "b"], wedgeprops=dict(label="z"))))
case("wedgeprops unknown", lambda ax: wedges(ax.pie([1, 1], wedgeprops=dict(nonsense=1))))
case("colors", lambda ax: wedges(ax.pie([1, 1, 1], colors=["r", "b"])))
case("one color", lambda ax: wedges(ax.pie([1, 1], colors="rg")))
case("pct", lambda ax: texts(ax.pie([1, 3], autopct="%d%%").texts[-1]))
case("textprops", lambda ax: [texts(t) for t in ax.pie([1, 3], labels=["a", "b"], autopct="%d", textprops=dict(color="w", fontsize=14)).texts])
case("textprops size name", lambda ax: [texts(t) for t in ax.pie([1, 3], labels=["a", "b"], autopct="%d", textprops={"size": "large", "c": "red", "rotation": 30}).texts])
case("textprops ha", lambda ax: texts(ax.pie([1, 3], labels=["a", "b"], textprops={"ha": "center", "va": "top"}).texts[0]))
case("textprops unknown", lambda ax: ax.pie([1, 3], labels=["a", "b"], textprops={"nonsense": 1}))
case("rotatelabels", lambda ax: texts(ax.pie([1, 3, 2], labels=["a", "b", "c"], rotatelabels=True).texts[0]))
case("unknown", lambda ax: ax.pie([1, 3], nonsense=1))
case("limits", lambda ax: (ax.pie([1, 3], center=(1, 2)), [float(v) for v in ax.get_xlim() + ax.get_ylim()])[1:])
case("frame", lambda ax: (ax.pie([1, 3], frame=True), [round(float(v), 4) for v in ax.get_xlim()])[1:])
